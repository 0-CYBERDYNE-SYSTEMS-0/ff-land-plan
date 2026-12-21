/**
 * Living world atmosphere layer for World3D.
 *
 * Adds four low-cost, high-impact visual layers (all deterministic, zero rAF
 * allocations, cleanly disposed on teardown):
 *
 * 1. Stylized rolling countryside valley + distant voxel trees framing open
 *    and glazed worlds so farms sit inside a living landscape instead of a void.
 * 2. Dramatic interior lighting for sealed rooms/warehouses/tents: view-faded
 *    volumetric LED light shafts, soft floor glow pools, and PBR aisle fill lights.
 * 3. Warm amber dusk/night lantern accents on barns, sheds, coops & greenhouses
 *    that wake automatically at golden hour and glow under starry skies.
 * 4. One GPU-animated particle system (sunlit pollen by day, glowing HDR
 *    fireflies at twilight/night, whisper-light dust motes inside indoor bays).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ArchetypeId, PlanState, PlanSurface } from '@/types';
import type { SkyState } from '@/three/sky';
import type { CanonicalWeatherState } from '@/lib/weather/canonical';
import { parseKey } from '@/lib/plan';
import { CLOUD_SHADOW_GLSL_PARS, WORLD_SHADER_UNIFORMS, attachCloudShadows } from '@/three/materials';
import {
  WEATHER_RIPPLE_SPARKLE_GLSL,
  WEATHER_SNOW_FIELD_GLSL,
  attachCanopyWeatherShader,
  attachStructureWeatherShader,
  bindWeatherSurfaceUniforms,
} from '@/three/weatherSurface';
import { getLeafCardTexture, getPbrTextureSet, outdoorGradeY } from '@/three/pbrAssets';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';

export interface WorldAtmosphere {
  root: THREE.Group;
  update: (time: number, sky: SkyState, surface: PlanSurface, weather?: CanonicalWeatherState | null) => void;
  dispose: () => void;
}

const SEALED_SURFACES: ReadonlySet<PlanSurface> = new Set(['tent', 'indoor', 'warehouse']);
const LANTERN_SLUGS = new Set(['barn', 'shed', 'coop', 'greenhouse', 'polytunnel']);

/** Deterministic Mulberry32 PRNG (no Math.random anywhere in 3D builders). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function smoothNoise2(x: number, z: number): number {
  return (
    Math.sin(x * 0.043 + 1.2) * Math.cos(z * 0.039 - 0.7) * 0.55 +
    Math.sin((x + z) * 0.024 + 2.4) * 0.35 +
    Math.cos((x * 0.078 - z * 0.066) + 0.5) * 0.18
  );
}

/** Find contiguous regions of a structure slug so each barn/shed gets one lantern. */
function structureCentroids(plan: PlanState): Array<{ slug: string; x: number; z: number; area: number }> {
  const bySlug = new Map<string, string[]>();
  for (const [k, slug] of Object.entries(plan.ground)) {
    if (!LANTERN_SLUGS.has(slug)) continue;
    let arr = bySlug.get(slug);
    if (!arr) {
      arr = [];
      bySlug.set(slug, arr);
    }
    arr.push(k);
  }

  const out: Array<{ slug: string; x: number; z: number; area: number }> = [];
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);

  for (const [slug, keys] of bySlug) {
    const remaining = new Set(keys);
    while (remaining.size > 0) {
      const start = remaining.values().next().value!;
      remaining.delete(start);
      const queue = [start];
      let sumX = 0;
      let sumZ = 0;
      let count = 0;
      while (queue.length > 0) {
        const cur = queue.pop()!;
        const [cx, cz] = parseKey(cur);
        sumX += cx;
        sumZ += cz;
        count++;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const nk = `${cx + dx},${cz + dz}`;
          if (remaining.has(nk)) {
            remaining.delete(nk);
            queue.push(nk);
          }
        }
      }
      out.push({
        slug,
        x: (sumX / count + 0.5) * plan.cellM + offsetX,
        z: (sumZ / count + 0.5) * plan.cellM + offsetZ,
        area: count * plan.cellM * plan.cellM,
      });
    }
  }
  out.sort((a, b) => b.area - a.area);
  return out;
}

function smooth01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

/** Shared deterministic valley height function so terrain and hillside trees sit flush. */
function valleyElevation(
  x: number,
  z: number,
  halfW: number,
  halfH: number,
  gradeY: number,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
): number {
  const tOff = terrainField.isSloped ? terrainField.borderOffsetAt(x, z) : 0;
  const dx = Math.max(0, Math.abs(x) - halfW);
  const dz = Math.max(0, Math.abs(z) - halfH);
  const edgeDist = Math.hypot(dx, dz);
  const seamY = gradeY - 0.01;
  if (edgeDist <= 0.30) return seamY + tOff;

  // Immediate farm apron (< 10 m) stays flat & natural (seamY -> +0.35..0.55 m)
  const n = smoothNoise2(x, z);
  const apronT = smooth01((edgeDist - 0.30) / 11.7);
  const apronLift = apronT * (0.30 + (0.5 + 0.5 * n) * 0.20);

  // Broad, gentle rolling pastoral hills & distant ridge silhouettes (15-175 m)
  const r = Math.max(1e-4, Math.hypot(x, z));
  const ux = x / r;
  const uz = z / r;

  // Multi-scale long-wavelength swells keep slopes silky-smooth (avgNy > 0.96)
  const broad1 = 0.5 + 0.5 * Math.sin(x * 0.021 + z * 0.015 + 0.85);
  const broad2 = 0.5 + 0.5 * Math.cos(x * 0.016 - z * 0.023 - 1.05);
  const roll = 0.5 + 0.5 * Math.sin(x * 0.036 - z * 0.029 + 2.15);

  // Sculpt majestic twin rolling ridges framing back-left and back-right horizons
  // behind the farm (default camera sits in +X,+Z looking toward -X,-Z)
  const backWeight = Math.max(0, -(ux * 0.707 + uz * 0.707));
  const backLeftRidge = Math.pow(Math.max(0, -ux * 0.92 + uz * 0.38), 2.0);
  const backRightRidge = Math.pow(Math.max(0, -uz * 0.92 + ux * 0.38), 2.0);
  const farBackdrop = Math.pow(backWeight, 1.45);

  const isSloped = terrainField.isSloped;
  const hillT = isSloped
    ? Math.min(1, Math.max(0, (edgeDist - 22.0) / Math.max(145.0, Math.max(halfW, halfH) * 1.5)))
    : Math.min(1, Math.max(0, (edgeDist - 8.0) / 145.0));
  const hillCurve = Math.pow(hillT, 1.32);
  const ridgeScale = isSloped ? 0.42 : 1.0;
  const ridgePeak =
    (9.4 +
      broad1 * 4.3 +
      broad2 * 2.9 +
      (backLeftRidge * 5.6 + backRightRidge * 5.2 + farBackdrop * 2.6) * (0.72 + 0.28 * roll)) *
    ridgeScale;

  // Soft mid-ground rolling pasture knolls (25-95 m)
  const knollFade = smooth01((edgeDist - 12.0) / 34.0) * (1 - 0.35 * hillT);
  const knoll = (roll - 0.38) * 1.45 * knollFade;

  return seamY + apronLift + hillCurve * ridgePeak + knoll + tOff;
}

/**
 * Build a rolling pastoral valley landscape meeting the farm border seamlessly
 * at `outdoorGradeY - 0.01` (zero floating island drop) and flowing outward into
 * sun-dappled meadows, hay pastures, hedgerows, and distant wooded hills with
 * world-space CC0 grass PBR micro-detail.
 */
function buildCountrysideTerrain(
  halfW: number,
  halfH: number,
  gradeY: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
  terrainField: TerrainElevationField,
): THREE.Mesh {
  const isSloped = terrainField.isSloped;
  const segsAround = isSloped ? 256 : 96;
  const maxFarmHalf = Math.max(halfW, halfH);
  // Keep outer horizon ridge sweeping to the horizon inside the scaled volumetric cloud canopy
  const outerOffset = isSloped
    ? Math.max(220, maxFarmHalf * 3.0)
    : Math.max(136, 166 - maxFarmHalf);
  // Ring 0 tucks cleanly beneath the farm's beveled apron; Ring 1 meets farm grade smoothly
  const nearOffsets = isSloped
    ? [-1.5, 0.0, 2.5, 7.5, 16.0, 28.0]
    : [-0.22, 0.25, 1.8, 4.8, 9.2, 15.0];
  const outerRingStart = nearOffsets[nearOffsets.length - 1]!;
  const outerRingCount = 12;
  const ringOffsets: number[] = [...nearOffsets];
  for (let i = 1; i <= outerRingCount; i++) {
    const u = i / outerRingCount;
    ringOffsets.push(outerRingStart + (outerOffset - outerRingStart) * Math.pow(u, 1.42));
  }
  const rings = ringOffsets.length;

  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const grassTex = getPbrTextureSet('grass', 1, 1);
  const hasGrassMap = Boolean(grassTex.map);

  // Linear-space colors calibrated to match realGround.ts's spring meadow border
  // seamlessly, drifting into sunlit hay-meadow patches, lush clover pastures,
  // softer hedgerow strips, and cool blue-sage misty woodland hills in the distance.
  const meadowNear = new THREE.Color('#6a9646');
  const meadowMid = new THREE.Color('#5c8640');
  const cloverLush = new THREE.Color('#699c46');
  const hayGold = new THREE.Color('#a2b358');
  const hedgerowDark = new THREE.Color('#466a38');
  const woodlandMist = new THREE.Color('#5c8176');
  const tmpColor = new THREE.Color();

  for (let r = 0; r < rings; r++) {
    const dist = ringOffsets[r]!;
    const tRing = Math.max(0, (r - 1) / (rings - 2));
    // Morph cleanly from exact farm rectangle out to a wide circular horizon
    const roundness = r <= 1 ? 0 : Math.min(1, tRing * 1.72);
    const baseRadius = maxFarmHalf + Math.max(0, dist);

    for (let s = 0; s < segsAround; s++) {
      const a = (s / segsAround) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const padW = Math.max(0.5, halfW + dist);
      const padH = Math.max(0.5, halfH + dist);
      const scaleRect = Math.min(
        Math.abs(ca) > 1e-5 ? padW / Math.abs(ca) : 1e9,
        Math.abs(sa) > 1e-5 ? padH / Math.abs(sa) : 1e9,
      );
      const rx = ca * scaleRect;
      const rz = sa * scaleRect;
      const cx = ca * baseRadius;
      const cz = sa * baseRadius;

      const x = rx * (1 - roundness) + cx * roundness;
      const z = rz * (1 - roundness) + cz * roundness;
      const borderOff = terrainField.isSloped ? terrainField.borderOffsetAt(x, z) : 0;
      const y = r === 0
        ? gradeY + borderOff - (isSloped ? 1.8 : 0.055)
        : r === 1
          ? gradeY + borderOff - (isSloped ? 0.015 : 0.01)
          : valleyElevation(x, z, halfW, halfH, gradeY, terrainField);

      positions.push(x, y, z);
      uvs.push(x / 2.2, z / 2.2);

      // Gentle pastoral meadow patchwork seamless with the plot border
      if (r <= 1) {
        tmpColor.copy(meadowNear);
      } else {
        const edgeDist = Math.hypot(Math.max(0, Math.abs(x) - halfW), Math.max(0, Math.abs(z) - halfH));
        const patchFade = smooth01((edgeDist - 8.0) / 22.0);
        const n = smoothNoise2(x, z);
        // Rotated, organically warped field parcel coordinates (~24 deg tilt)
        const px = x * 0.9135 - z * 0.4067 + n * 7.5;
        const pz = x * 0.4067 + z * 0.9135 - n * 6.8;
        const waveA = Math.sin(px * 0.052 + 0.6);
        const waveB = Math.cos(pz * 0.044 - 0.9);
        const fieldA = 0.5 + 0.5 * waveA;
        const fieldB = 0.5 + 0.5 * waveB;

        const hayMask = smooth01((fieldA * 0.62 + fieldB * 0.38 - 0.50) / 0.30);
        const cloverMask = smooth01(((1 - fieldA) * 0.55 + fieldB * 0.45 - 0.46) / 0.32);

        // Subtle hedgerow / fenceline boundary strips dividing mid-distant pastures
        const hedgeA = 1 - smooth01(Math.abs(waveA) / 0.14);
        const hedgeB = 1 - smooth01(Math.abs(Math.sin(pz * 0.044 - 0.9)) / 0.12);
        const hedgeFade = smooth01((edgeDist - 18.0) / 26.0) * (1 - smooth01((edgeDist - 95.0) / 45.0));
        const hedgeMask = Math.max(hedgeA, hedgeB) * hedgeFade;

        const elev01 = Math.max(0, Math.min(1, (y - gradeY) / 20.0));

        tmpColor.copy(meadowNear).lerp(meadowMid, tRing * 0.48);
        tmpColor.lerp(hayGold, hayMask * patchFade * 0.40 * (1 - tRing * 0.36));
        tmpColor.lerp(cloverLush, cloverMask * patchFade * 0.30 * (1 - tRing * 0.42));
        tmpColor.lerp(hedgerowDark, hedgeMask * 0.22);
        // Subtle cool-sage distance blend complementing live sky-matched aerial haze below
        tmpColor.lerp(woodlandMist, Math.min(0.46, Math.pow(tRing, 1.35) * 0.34 + elev01 * 0.12));
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
    }
  }

  // CCW upward-facing winding (+Y normals): as `a` increases clockwise in XZ,
  // (i0 -> i1 -> i2) crosses (+tangent) x (+radial) = +Y upward!
  for (let r = 0; r < rings - 1; r++) {
    for (let s = 0; s < segsAround; s++) {
      const sNext = (s + 1) % segsAround;
      const i0 = r * segsAround + s;
      const i1 = r * segsAround + sNext;
      const i2 = (r + 1) * segsAround + s;
      const i3 = (r + 1) * segsAround + sNext;
      indices.push(i0, i1, i2, i1, i3, i2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: grassTex.map,
    normalMap: grassTex.normalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.30,
  });
  if (hasGrassMap) {
    // Use photographed grass_ground purely as micro-luminance detail over our
    // lush spring pasture vertex colors AND couple seamlessly with ALL weather
    // channels (wetness, puddles, ripples, snow drifts/normals, frost, ice glaze,
    // drought sun-baking, and Gauntlet debug masks) so the farm plot NEVER looks
    // like a rectangular weather island inside green valley hills!
    mat.customProgramCacheKey = () => 'ff-countryside-pasture-v3';
    mat.onBeforeCompile = (shader) => {
      bindWeatherSurfaceUniforms(shader);
      shader.uniforms.uCloudCover3 = WORLD_SHADER_UNIFORMS.uCloudCover3;
      shader.uniforms.uConvective01 = WORLD_SHADER_UNIFORMS.uConvective01;
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `uniform float uSnowCoverage;
uniform float uSnowDepthM;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
varying vec2 vCloudXZ;
varying vec3 vWPosV;
varying vec3 vWNormV;
${WEATHER_SNOW_FIELD_GLSL}
void main() {`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vec4 ffCWPos0 = modelMatrix * vec4(transformed, 1.0);
  float ffOutVV = ffOutsideExcl(ffCWPos0.xz, uExclusionRect, uHasExclusion);
  transformed.y += ffSnowHeightAt(ffCWPos0.xz, uSnowCoverage, uSnowDepthM) * ffOutVV;
  vec4 ffCWPos = modelMatrix * vec4(transformed, 1.0);
  vCloudXZ = ffCWPos.xz;
  vWPosV = ffCWPos.xyz;
  vWNormV = normalize(mat3(modelMatrix) * objectNormal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform float uWorldTime;
uniform float uWetness;
uniform float uPuddleFill;
uniform float uRainRate;
uniform float uSnowCoverage;
uniform float uSnowDepthM;
uniform float uFrostRime;
uniform float uDewSheen;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudCover3;
uniform float uConvective01;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
uniform int uWeatherDebugMode;
varying vec3 vWPosV;
varying vec3 vWNormV;
${CLOUD_SHADOW_GLSL_PARS}
${WEATHER_SNOW_FIELD_GLSL}
${WEATHER_RIPPLE_SPARKLE_GLSL}
void main() {`,
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
  vec3 rawP = texture2D(map, vMapUv).rgb;
  float pLum = dot(rawP, vec3(0.30, 0.58, 0.12));
  // Matches realGround.ts grassDetail curve verbatim for an invisible farm-border seam
  float pDet = clamp(0.60 + pLum * 3.8, 0.45, 1.42);
  diffuseColor.rgb *= pDet;
#endif`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  float ffOutV = ffOutsideExcl(vCloudXZ, uExclusionRect, uHasExclusion);
  float ffUpV = clamp(vWNormV.y, 0.0, 1.0);
  // Standing valley puddles only in slight depressions (suppressed on slopes & open pasture)
  float ffPudNoiseV = ffWFbm3(vCloudXZ * 0.22 + vec2(4.1, -3.7));
  float ffFlatMaskV = smoothstep(0.994, 0.9996, ffUpV);
  float ffPuddleV = smoothstep(0.64, 0.72, ffPudNoiseV) * ffFlatMaskV * uPuddleFill * ffOutV;
  float ffPuddleRimV = smoothstep(0.58, 0.65, ffPudNoiseV) * (1.0 - ffPuddleV) * ffFlatMaskV * uPuddleFill * ffOutV;
  // Parched golden-ochre summer drought meadow matching Farm 4 heatwave cleanly
  vec3 ffDryV = mix(diffuseColor.rgb * vec3(1.38, 1.08, 0.58) + vec3(0.05, 0.032, 0.008), vec3(0.46, 0.36, 0.18), 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, ffDryV, uDroughtDust * ffOutV * 0.78);
  // Porous rain darkening + deep wet puddle absorption + clearcoat black-ice darkening
  diffuseColor.rgb *= (1.0 - min(0.70, (0.36 * uWetness + 0.52 * ffPuddleV + 0.20 * ffPuddleRimV + 0.34 * uIceGlaze) * ffUpV * ffOutV));
  // Crisp dawn hoarfrost & seamless single-source drifted snow blanket
  float ffFrostMicroV = ffWNoise2(vCloudXZ * 7.5 + 3.1);
  float ffFrostMaskV = smoothstep(0.42, 0.88, ffUpV) * (0.42 + 0.58 * ffFrostMicroV) * uFrostRime * ffOutV;
  float ffSnowMaskV = ffSnowMaskAt(vCloudXZ, uSnowCoverage) * smoothstep(0.45, 0.84, ffUpV) * ffOutV;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.91, 0.97), ffFrostMaskV * 0.62);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), ffSnowMaskV * 0.96);`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + uDroughtDust * 0.06 - (0.38 * uWetness + 0.08 * uDewSheen) * ffUpV * ffOutV, 0.14, 0.98);
  roughnessFactor = mix(roughnessFactor, 0.04, ffPuddleV * 0.96);
  roughnessFactor = mix(roughnessFactor, 0.055, uIceGlaze * ffUpV * ffOutV * 0.90);
  roughnessFactor = mix(roughnessFactor, 0.80, ffSnowMaskV);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
  vec2 ffRipGradV = vec2(0.0);
  if (ffPuddleV > 0.02) {
    ffRipGradV = ffRainRippleGrad(vCloudXZ, uWorldTime, uRainRate);
    vec3 ffPudWV = normalize(vec3(-ffRipGradV.x, 1.0, -ffRipGradV.y));
    vec3 ffPudVV = normalize((viewMatrix * vec4(ffPudWV, 0.0)).xyz);
    normal = normalize(mix(normal, ffPudVV, ffPuddleV * 0.90));
  }
  vec3 ffSnowWV = vec3(0.0, 1.0, 0.0);
  if (ffSnowMaskV > 0.02) {
    ffSnowWV = ffSnowNormalAt(vCloudXZ, uSnowCoverage, uSnowDepthM);
    vec3 ffSnowVV = normalize((viewMatrix * vec4(ffSnowWV, 0.0)).xyz);
    normal = normalize(mix(normal, ffSnowVV, ffSnowMaskV * 0.92));
  }`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  float ffCloudV = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudV;
  reflectedLight.directSpecular *= ffCloudV;
  vec3 ffViewV = normalize(cameraPosition - vWPosV);
  float ffSunVisV = smoothstep(0.02, 0.25, uSunDir.y) * max(0.0, 1.0 - max(uCloudCover3.x, uCloudCover3.y * 0.8) * 0.85) * (1.0 - uConvective01 * 0.85);
  float ffSunGateV = ffCloudV * ffSunVisV;
  // Energy-conserving puddle optics (single dynamic PMREM sky reflection via roughness 0.04)
  if (ffPuddleV > 0.02 && ffSnowMaskV < 0.5) {
    reflectedLight.indirectDiffuse *= (1.0 - ffPuddleV * 0.58);
    float ffRipGlintV = min(0.24, length(ffRipGradV) * 1.0) * ffSunGateV;
    reflectedLight.directSpecular += uSunColor * ffRipGlintV * ffPuddleV * (1.0 - ffSnowMaskV);
  }
  float ffIceMaskV = uIceGlaze * ffUpV * ffOutV;
  if (ffIceMaskV > 0.02 && ffSnowMaskV < 0.5) {
    float ffIceM1V = ffWNoise2(vCloudXZ * 3.8 + vec2(1.4, -2.7));
    float ffIceM2V = ffWNoise2(vCloudXZ * 11.5 - vec2(4.2, 3.1));
    vec3 ffIceNV = normalize(vec3((ffIceM1V - 0.5) * 0.22 + (ffIceM2V - 0.5) * 0.12, 1.0, (ffIceM2V - 0.5) * 0.22));
    vec3 ffHalfIV = normalize(normalize(uSunDir) + ffViewV);
    float ffSpecGlintV = pow(clamp(dot(ffIceNV, ffHalfIV), 0.0, 1.0), 92.0) * smoothstep(0.28, 0.78, ffIceM1V);
    reflectedLight.directSpecular += uSunColor * ffSpecGlintV * 1.25 * ffIceMaskV * ffSunGateV;
  }
  if (ffSnowMaskV > 0.15) {
    float ffSpkV = ffSnowSparkle(vWPosV, ffSnowWV, ffViewV, normalize(uSunDir));
    reflectedLight.directSpecular += uSunColor * ffSpkV * ffSnowMaskV * 0.85 * ffSunGateV;
  }`,
        )
        .replace(
          '#include <opaque_fragment>',
          `// Gentle live sky-matched aerial perspective separates distant valley ridges cleanly
  // across overcast, sunny, dusk, and night skies while keeping the farm border razor-crisp.
  if (uWeatherDebugMode == 0) {
    float ffDistV = length(cameraPosition - vWPosV);
    float ffHazeRampV = smoothstep(26.0, 152.0, ffDistV);
    float ffElevEaseV = 1.0 - smoothstep(0.0, 18.0, max(0.0, vWPosV.y)) * 0.12;
    float ffCovV = clamp(max(uCloudCover3.x, uCloudCover3.y * 0.72), 0.0, 1.0);
    float ffHazePeakV = mix(0.42, 0.62, ffCovV) * (1.0 - uConvective01 * 0.20);
    vec3 ffAerialColV = mix(uSkyHorizonColor, uSkyTopColor, 0.18 * (1.0 - ffCovV * 0.45));
    outgoingLight = mix(outgoingLight, ffAerialColV, ffHazeRampV * ffHazePeakV * ffElevEaseV);
  }
  #include <opaque_fragment>`,
        )
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(uWetness * ffOutV, ffPuddleV, 0.0, 1.0);
  } else if (uWeatherDebugMode == 2) {
    vec3 ffRipVisV = vec3(0.5 + ffRipGradV.x * 4.0, 0.5 + ffRipGradV.y * 4.0, 1.0);
    gl_FragColor = vec4(mix(vec3(0.08), ffRipVisV, clamp(ffPuddleV * 1.4, 0.0, 1.0)), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowMaskV), 1.0);
  } else if (uWeatherDebugMode == 4) {
    gl_FragColor = vec4(mix(vec3(0.1), ffSnowWV * 0.5 + 0.5, ffSnowMaskV), 1.0);
  } else if (uWeatherDebugMode == 5) {
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * ffFrostMaskV, 1.0);
  } else if (uWeatherDebugMode == 6) {
    gl_FragColor = vec4(vec3(ffCloudV), 1.0);
  }`,
        );
    };
  } else {
    attachCloudShadows(mat);
  }

  disposables.geos.push(geo);
  disposables.mats.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'CountrysideTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Build a tapered organic bark trunk + 4 forked primary boughs for distant deciduous trees. */
function buildTreeTrunkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Root-flared base collar
  const base = new THREE.CylinderGeometry(0.18, 0.30, 0.55, 7, 1);
  base.translate(0, 0.275, 0);
  parts.push(base);

  // Main tapered trunk
  const main = new THREE.CylinderGeometry(0.11, 0.18, 1.55, 7, 1);
  main.translate(0, 1.28, 0);
  parts.push(main);

  // 4 forked primary limbs reaching naturally into the canopy lobes
  const limbs: ReadonlyArray<{ yaw: number; pitch: number; len: number; y0: number }> = [
    { yaw: 0.35, pitch: 0.56, len: 1.30, y0: 1.72 },
    { yaw: 1.92, pitch: 0.62, len: 1.22, y0: 1.82 },
    { yaw: 3.48, pitch: 0.52, len: 1.34, y0: 1.76 },
    { yaw: 5.05, pitch: 0.66, len: 1.16, y0: 1.86 },
  ];
  for (const lb of limbs) {
    const bough = new THREE.CylinderGeometry(0.036, 0.088, lb.len, 5, 1);
    bough.translate(0, lb.len * 0.5, 0);
    bough.rotateZ(lb.pitch);
    bough.rotateY(lb.yaw);
    bough.translate(0, lb.y0, 0);
    parts.push(bough);
  }

  const normalized = parts.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g;
    if (!ni.getAttribute('normal')) ni.computeVertexNormals();
    if (ni !== g) g.dispose();
    return ni;
  });
  const merged = mergeGeometries(normalized, false) ?? normalized[0]!;
  for (const g of normalized) {
    if (g !== merged) g.dispose();
  }
  return merged;
}

/**
 * Build a lush deciduous/orchard tree crown geometry. Uses 28 crossed, curved,
 * alpha-cutout orchard foliage cards arranged in 5 organic canopy lobes with
 * outward spherical canopy normals and interior-to-sunlit AO vertex shading
 * (falling back to soft multi-lobe geometry in DOM-less Node/Vitest runs).
 */
function buildTreeCrownGeometry(hasLeafCard: boolean): THREE.BufferGeometry {
  const crownCenter = new THREE.Vector3(0, 3.05, 0);
  const innerCol = new THREE.Color('#435c36');
  const midCol = new THREE.Color('#7ca05d');
  const outerCol = new THREE.Color('#c4d9a2');
  const tmpCol = new THREE.Color();
  const tmpPos = new THREE.Vector3();
  const tmpNorm = new THREE.Vector3();

  const lobes: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 3.15, 0.0, 1.42],
    [1.18, 2.58, 0.56, 1.24],
    [-1.14, 2.66, 0.62, 1.22],
    [0.36, 2.60, -1.16, 1.20],
    [-0.64, 2.52, -0.96, 1.14],
  ];

  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(0x7c31b5);

  if (hasLeafCard) {
    for (let li = 0; li < lobes.length; li++) {
      const [lx, ly, lz, lr] = lobes[li]!;
      const cardsInLobe = li === 0 ? 10 : 7;
      for (let c = 0; c < cardsInLobe; c++) {
        const theta = (c / cardsInLobe) * Math.PI * 2 + li * 0.9 + (rand() - 0.5) * 0.45;
        const elev = (rand() - 0.38) * 0.85;
        const r = lr * (0.24 + rand() * 0.62);
        const cx = lx + Math.cos(theta) * Math.cos(elev) * r;
        const cy = ly + Math.sin(elev) * r * 0.62;
        const cz = lz + Math.sin(theta) * Math.cos(elev) * r;

        const cardSize = lr * (0.96 + rand() * 0.34);
        // Slightly cupped 2x2 plane card tilted outward in all axes so silhouettes read as airy natural oaks/maples
        const rawCard = new THREE.PlaneGeometry(cardSize, cardSize * 0.86, 2, 2);
        const card = rawCard.index ? rawCard.toNonIndexed() : rawCard;
        if (card !== rawCard) rawCard.dispose();
        const pos = card.getAttribute('position');
        for (let v = 0; v < pos.count; v++) {
          const px = pos.getX(v);
          const py = pos.getY(v);
          const d2 = (px * px + py * py) / Math.max(0.01, cardSize * cardSize);
          pos.setZ(v, -d2 * cardSize * 0.22);
        }
        card.rotateX((rand() - 0.5) * 2.1);
        card.rotateY(theta + (rand() - 0.5) * 1.4);
        card.rotateZ((rand() - 0.5) * 1.5);
        card.translate(cx, cy, cz);

        // Spherical outward crown normals + radial/vertical canopy AO
        const pAttr = card.getAttribute('position');
        const nAttr = card.getAttribute('normal');
        const colArr = new Float32Array(pAttr.count * 3);
        for (let v = 0; v < pAttr.count; v++) {
          tmpPos.set(pAttr.getX(v), pAttr.getY(v), pAttr.getZ(v));
          tmpNorm.subVectors(tmpPos, crownCenter);
          const dist = tmpNorm.length();
          if (dist > 1e-4) tmpNorm.divideScalar(dist);
          else tmpNorm.set(0, 1, 0);
          tmpNorm.y = tmpNorm.y * 0.75 + 0.35;
          tmpNorm.normalize();
          nAttr.setXYZ(v, tmpNorm.x, tmpNorm.y, tmpNorm.z);

          const h01 = Math.max(0, Math.min(1, (tmpPos.y - 1.75) / 2.75));
          const rad01 = Math.max(0, Math.min(1, dist / 2.15));
          const lit = Math.max(0, Math.min(1, h01 * 0.62 + rad01 * 0.38));
          if (lit < 0.5) tmpCol.copy(innerCol).lerp(midCol, lit * 2);
          else tmpCol.copy(midCol).lerp(outerCol, (lit - 0.5) * 2);
          colArr[v * 3 + 0] = tmpCol.r;
          colArr[v * 3 + 1] = tmpCol.g;
          colArr[v * 3 + 2] = tmpCol.b;
        }
        card.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
        parts.push(card);
      }
    }
  } else {
    // Node/Vitest fallback: organic multi-lobe deciduous silhouette
    for (const [lx, ly, lz, lr] of lobes) {
      const rawLobe = new THREE.IcosahedronGeometry(lr * 0.85, 1);
      const lobe = rawLobe.index ? rawLobe.toNonIndexed() : rawLobe;
      if (lobe !== rawLobe) rawLobe.dispose();
      lobe.scale(1.0, 0.82, 1.0);
      lobe.translate(lx, ly, lz);
      const pAttr = lobe.getAttribute('position');
      const colArr = new Float32Array(pAttr.count * 3);
      for (let v = 0; v < pAttr.count; v++) {
        const h01 = Math.max(0, Math.min(1, (pAttr.getY(v) - 1.75) / 2.75));
        tmpCol.copy(innerCol).lerp(outerCol, h01);
        colArr[v * 3 + 0] = tmpCol.r;
        colArr[v * 3 + 1] = tmpCol.g;
        colArr[v * 3 + 2] = tmpCol.b;
      }
      lobe.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
      lobe.computeVertexNormals();
      parts.push(lobe);
    }
  }

  const merged = mergeGeometries(parts, false) ?? parts[0]!;
  for (const g of parts) {
    if (g !== merged) g.dispose();
  }
  return merged;
}

/**
 * Place ~150-170 deciduous & orchard hillside trees clustered naturally into
 * organic pastoral groves, curved agricultural hedgerow windbreaks, and
 * distant wooded ridge silhouettes (2 InstancedMeshes + contact shadows),
 * keeping the near farm apron and front-right camera sightline cleanly open.
 */
function buildCountrysideTrees(
  halfW: number,
  halfH: number,
  gradeY: number,
  seed: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
  terrainField: TerrainElevationField,
): { group: THREE.Group; shadowMat: THREE.MeshBasicMaterial | null } {
  const rand = mulberry32(seed ^ 0x51a7f3);
  interface TreePlacement {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rotY: number;
    tiltX: number;
    tiltZ: number;
    tint: THREE.Color;
  }
  interface ShrubPlacement {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rotY: number;
    tint: THREE.Color;
  }
  const placements: TreePlacement[] = [];
  const shrubs: ShrubPlacement[] = [];
  const leafTex = getLeafCardTexture('orchard');
  const hasLeafCard = Boolean(leafTex);

  // Richer, muted multi-tone deciduous woodland palette (deep spruce-olive to warm meadow sage)
  const palette = hasLeafCard
    ? [
        new THREE.Color('#80ab66'),
        new THREE.Color('#6f9859'),
        new THREE.Color('#92b26a'),
        new THREE.Color('#5d8550'),
        new THREE.Color('#779e60'),
        new THREE.Color('#8ba762'),
        new THREE.Color('#64834b'),
        new THREE.Color('#9aa96a'),
      ]
    : [
        new THREE.Color('#426939'),
        new THREE.Color('#385a32'),
        new THREE.Color('#52743e'),
        new THREE.Color('#647e42'),
        new THREE.Color('#335030'),
        new THREE.Color('#4b6d3f'),
        new THREE.Color('#5c7240'),
      ];
  const shrubPalette = hasLeafCard
    ? [
        new THREE.Color('#6a8f52'),
        new THREE.Color('#5a7e48'),
        new THREE.Color('#769657'),
        new THREE.Color('#638149'),
      ]
    : [
        new THREE.Color('#375a31'),
        new THREE.Color('#2f4e2a'),
        new THREE.Color('#466737'),
      ];
  const distantMistTint = new THREE.Color(hasLeafCard ? '#96afa8' : '#58756e');

  const outerMin = Math.max(halfW, halfH) + 10;
  const maxTreeRadius = 152;

  const tryPlaceTree = (x: number, z: number, sx: number, sy: number, minGap = 2.6): boolean => {
    const dist = Math.hypot(x, z);
    if (dist > maxTreeRadius) return false;
    // Leave a generous open grassy apron around the farm border
    if (Math.abs(x) < halfW + 8 && Math.abs(z) < halfH + 8) return false;
    // Keep front-right (+X, +Z) default camera sightline completely clean & uncluttered
    if (x > -2 && z > -2 && dist < outerMin + 34) return false;
    const ux = x / Math.max(1e-4, dist);
    const uz = z / Math.max(1e-4, dist);
    if (ux > 0.34 && uz > 0.34 && dist < outerMin + 56) return false;

    const minGapSq = minGap * minGap;
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]!;
      const ddx = p.x - x;
      const ddz = p.z - z;
      if (ddx * ddx + ddz * ddz < minGapSq) return false;
    }

    const groundY = valleyElevation(x, z, halfW, halfH, gradeY, terrainField);
    const clampedSx = Math.max(0.75, Math.min(1.68, sx));
    const clampedSy = Math.max(0.72, Math.min(1.75, sy));
    const clampedSz = Math.max(0.72, Math.min(1.70, clampedSx * (0.86 + rand() * 0.28)));
    const tint = palette[Math.floor(rand() * palette.length)]!.clone();
    // Subtle organic hue/value shift breaks repetitive canopy uniformity
    tint.offsetHSL((rand() - 0.5) * 0.035, (rand() - 0.5) * 0.06, (rand() - 0.5) * 0.045);
    // Subtle cool atmospheric blending on far ridge trees so they sit softly in aerial mist
    const farBlend = smooth01((dist - 48) / 86) * 0.52;
    if (farBlend > 0.01) tint.lerp(distantMistTint, farBlend);

    // Gentle organic wind/slope lean softens uniform straight-trunk lollipop silhouettes
    const leanMag = 0.015 + rand() * 0.055;
    const leanAng = rand() * Math.PI * 2;
    placements.push({
      x,
      y: groundY - 0.18,
      z,
      sx: clampedSx,
      sy: clampedSy,
      sz: clampedSz,
      rotY: rand() * Math.PI * 2,
      tiltX: Math.cos(leanAng) * leanMag,
      tiltZ: Math.sin(leanAng) * leanMag,
      tint,
    });

    // Soft multi-stem understory shrub skirting selected grove/hedgerow trees (same crown InstancedMesh!)
    if (shrubs.length < 44 && dist < 118 && rand() < 0.34) {
      const sa = rand() * Math.PI * 2;
      const sr = 1.15 + rand() * 1.45;
      const bx = x + Math.cos(sa) * sr;
      const bz = z + Math.sin(sa) * sr;
      if (Math.abs(bx) >= halfW + 7.5 || Math.abs(bz) >= halfH + 7.5) {
        const sGroundY = valleyElevation(bx, bz, halfW, halfH, gradeY, terrainField);
        const sTint = shrubPalette[Math.floor(rand() * shrubPalette.length)]!.clone();
        const sFar = smooth01((Math.hypot(bx, bz) - 48) / 86) * 0.52;
        if (sFar > 0.01) sTint.lerp(distantMistTint, sFar);
        const shSx = 0.78 + rand() * 0.72;
        shrubs.push({
          x: bx,
          y: sGroundY - 0.68,
          z: bz,
          sx: shSx,
          sy: 0.34 + rand() * 0.18,
          sz: shSx * (0.82 + rand() * 0.36),
          rotY: rand() * Math.PI * 2,
          tint: sTint,
        });
      }
    }
    return true;
  };

  // 1. Organic pastoral hillside groves (9 clusters distributed across scenic hills,
  //    concentrated along back-left, back-center, and back-right slopes)
  const groveAngles = [
    -Math.PI * 0.94,
    -Math.PI * 0.78,
    -Math.PI * 0.61,
    -Math.PI * 0.44,
    -Math.PI * 0.22,
    Math.PI * 0.86,
    Math.PI * 0.68,
    Math.PI * 0.50,
    -Math.PI * 0.04,
  ];
  for (let g = 0; g < groveAngles.length; g++) {
    const baseAngle = groveAngles[g]! + (rand() - 0.5) * 0.16;
    const baseDist = outerMin + 14 + (g % 3) * 24 + rand() * 22;
    const gx = Math.cos(baseAngle) * baseDist;
    const gz = Math.sin(baseAngle) * baseDist;
    const groveCount = 9 + Math.floor(rand() * 5);
    const groveSpread = 8.5 + rand() * 5.5;

    for (let t = 0; t < groveCount * 2 && placements.length < 102; t++) {
      // Soft Gaussian-like core concentration via average of two uniform draws
      const rNorm = (rand() + rand()) * 0.5;
      const theta = rand() * Math.PI * 2;
      const tx = gx + Math.cos(theta) * rNorm * groveSpread;
      const tz = gz + Math.sin(theta) * rNorm * groveSpread;
      // Modulate density subtly with smooth landscape noise so groves hug terrain folds
      const fold = smoothNoise2(tx * 1.15, tz * 1.15);
      if (fold < -0.52 && rand() > 0.35) continue;

      // Taller mature canopy oaks/maples near grove cores, smaller saplings at fringes
      const coreFactor = 1 - rNorm;
      const sx = 0.80 + coreFactor * 0.58 + rand() * 0.28;
      const sy = sx * (0.86 + rand() * 0.28);
      if (tryPlaceTree(tx, tz, sx, sy, 2.7)) {
        if (t >= groveCount) break;
      }
    }
  }

  // 2. Curved agricultural hedgerow windbreaks dividing mid-distant pastures
  const hedgerows: ReadonlyArray<{ angleStart: number; angleSpan: number; dist: number; trees: number }> = [
    { angleStart: -Math.PI * 0.96, angleSpan: 0.34, dist: outerMin + 24, trees: 11 },
    { angleStart: -Math.PI * 0.56, angleSpan: 0.32, dist: outerMin + 28, trees: 10 },
    { angleStart: Math.PI * 0.62, angleSpan: 0.32, dist: outerMin + 32, trees: 10 },
    { angleStart: -Math.PI * 0.78, angleSpan: 0.28, dist: outerMin + 56, trees: 11 },
  ];
  for (const hr of hedgerows) {
    for (let i = 0; i < hr.trees; i++) {
      const f = hr.trees > 1 ? i / (hr.trees - 1) : 0.5;
      const ang = hr.angleStart + f * hr.angleSpan + (rand() - 0.5) * 0.025;
      const curveOffset = Math.sin(f * Math.PI) * 5.5 + (rand() - 0.5) * 2.4;
      const dist = hr.dist + curveOffset;
      const tx = Math.cos(ang) * dist;
      const tz = Math.sin(ang) * dist;
      const sx = 0.78 + rand() * 0.58;
      const sy = sx * (0.85 + rand() * 0.32);
      tryPlaceTree(tx, tz, sx, sy, 2.8);
    }
  }

  // 3. Distant wooded ridge silhouettes crowning the back-left & back-right horizons
  for (let attempt = 0; attempt < 95 && placements.length < 168; attempt++) {
    // Arc spanning back-left (+0.62 PI -> PI) through back-center (-PI -> -0.15 PI)
    const u = rand();
    const ang = u < 0.32
      ? Math.PI * (0.58 + rand() * 0.42)
      : -Math.PI * (0.14 + rand() * 0.86);
    const dist = Math.min(maxTreeRadius - 4, outerMin + 64 + rand() * 52);
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    // Cluster ridge trees into wooded patches rather than even speckles
    if (smoothNoise2(tx * 0.9, tz * 0.9) < -0.18) continue;
    const sx = 1.12 + rand() * 0.53;
    const sy = sx * (0.90 + rand() * 0.24);
    tryPlaceTree(tx, tz, sx, sy, 3.2);
  }

  const group = new THREE.Group();
  group.name = 'CountrysideTrees';
  if (placements.length === 0) return { group, shadowMat: null };

  const barkTex = getPbrTextureSet('bark', 1, 2);
  const trunkGeo = buildTreeTrunkGeometry();
  const trunkMat = new THREE.MeshStandardMaterial({
    color: barkTex.map ? '#d6ccc0' : '#5b402c',
    map: barkTex.map,
    normalMap: barkTex.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.94,
    metalness: 0,
    envMapIntensity: 0.25,
  });

  const crownGeo = buildTreeCrownGeometry(hasLeafCard);
  const crownMat = attachCanopyWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#ffffff',
      map: leafTex,
      alphaTest: hasLeafCard ? 0.42 : 0,
      vertexColors: true,
      roughness: 0.82,
      metalness: 0,
      side: hasLeafCard ? THREE.DoubleSide : THREE.FrontSide,
      envMapIntensity: 0.28,
    }),
    { cacheId: 'valley-crown', windFlutter: false },
  );
  attachStructureWeatherShader(trunkMat, { porosity: 0.88, snowCapScale: 0.65, cacheId: 'valley-trunk' });

  // Inject matching sky-colored aerial perspective haze on distant valley trees & trunks
  // without affecting foreground orchard trees (which share attachCanopyWeatherShader).
  const attachTreeAerialHaze = (mat: THREE.MeshStandardMaterial, posVarying: string, keySuffix: string) => {
    const baseCompile = mat.onBeforeCompile;
    const baseKey = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => `${baseKey}:haze-${keySuffix}`;
    mat.onBeforeCompile = (shader, renderer) => {
      baseCompile.call(mat, shader, renderer);
      shader.uniforms.uCloudCover3 = WORLD_SHADER_UNIFORMS.uCloudCover3;
      shader.uniforms.uConvective01 = WORLD_SHADER_UNIFORMS.uConvective01;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform vec3 uCloudCover3;
uniform float uConvective01;
void main() {`,
        )
        .replace(
          '#include <opaque_fragment>',
          `if (uWeatherDebugMode == 0) {
  float ffTreeDist = length(cameraPosition - ${posVarying});
  float ffTreeHaze = smoothstep(32.0, 148.0, ffTreeDist);
  float ffTreeCov = clamp(max(uCloudCover3.x, uCloudCover3.y * 0.72), 0.0, 1.0);
  float ffTreePeak = mix(0.46, 0.66, ffTreeCov) * (1.0 - uConvective01 * 0.20);
  vec3 ffTreeAerial = mix(uSkyHorizonColor, uSkyTopColor, 0.20 * (1.0 - ffTreeCov * 0.45));
  outgoingLight = mix(outgoingLight, ffTreeAerial, ffTreeHaze * ffTreePeak);
}
#include <opaque_fragment>`,
        );
    };
  };
  attachTreeAerialHaze(crownMat, 'vWPosC', 'crown');
  attachTreeAerialHaze(trunkMat, 'vWPosS', 'trunk');

  disposables.geos.push(trunkGeo, crownGeo);
  disposables.mats.push(trunkMat, crownMat);

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, placements.length);
  const crowns = new THREE.InstancedMesh(crownGeo, crownMat, placements.length + shrubs.length);
  trunks.castShadow = false;
  trunks.receiveShadow = true;
  crowns.castShadow = false;
  crowns.receiveShadow = true;
  trunks.frustumCulled = false;
  crowns.frustumCulled = false;

  // Soft contact-shadow disc beneath each hillside tree so distant trees look rooted
  const shadowGeo = new THREE.CircleGeometry(1.55, 12);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x152311,
    transparent: true,
    opacity: 0.26,
    depthWrite: false,
  });
  disposables.geos.push(shadowGeo);
  disposables.mats.push(shadowMat);
  const shadows = new THREE.InstancedMesh(shadowGeo, shadowMat, placements.length);
  shadows.frustumCulled = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i]!;
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(p.tiltX, p.rotY, p.tiltZ);
    dummy.scale.set(p.sx, p.sy, p.sz);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    crowns.setColorAt(i, p.tint);

    dummy.position.set(p.x, p.y + 0.19, p.z);
    dummy.rotation.set(0, p.rotY, 0);
    dummy.scale.set(p.sx, 1, p.sz);
    dummy.updateMatrix();
    shadows.setMatrixAt(i, dummy.matrix);
  }
  // Low understory hedgerow shrubs piggyback on the same crown InstancedMesh (0 extra draw calls)
  for (let j = 0; j < shrubs.length; j++) {
    const s = shrubs[j]!;
    dummy.position.set(s.x, s.y, s.z);
    dummy.rotation.set(0, s.rotY, 0);
    dummy.scale.set(s.sx, s.sy, s.sz);
    dummy.updateMatrix();
    const idx = placements.length + j;
    crowns.setMatrixAt(idx, dummy.matrix);
    crowns.setColorAt(idx, s.tint);
  }
  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  shadows.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

  group.add(shadows, trunks, crowns);
  return { group, shadowMat };
}

/**
 * Physically-grounded overhead PBR LED lighting for sealed indoor growing
 * facilities (tent, cleanroom grow room, vertical-farm warehouse):
 * - Tent: crisp high-CRI 4000K warm-daylight SpotLight + warm canopy Mylar bounce.
 * - Indoor grow room: dual 5000K commercial cleanroom shadow-casting LED SpotLights
 *   + cool-clean aisle fill along the central corridor.
 * - Warehouse: overhead high-bay aisle PointLights, warm full-spectrum rose-ivory
 *   horticultural rack-face bounce lights at mid-height, and subtle high-bay
 *   Fresnel light shafts + soft floor bounce pools.
 */
function buildInteriorLighting(
  plan: PlanState,
  surface: PlanSurface,
  ceilingM: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'InteriorLighting';

  const alongX = plan.widthM >= plan.heightM;
  const runM = alongX ? plan.widthM : plan.heightM;
  const spanM = alongX ? plan.heightM : plan.widthM;
  const aisleCoord = (frac: number): [number, number] =>
    alongX ? [frac * runM, 0] : [0, frac * runM];

  if (surface === 'tent') {
    // High-CRI 4000K full-spectrum warm-daylight grow LED SpotLight calibrated to tent span
    // so 4×4 tents and 8×6.5 walk-in tents both read lush without blowing out Mylar walls.
    const tentScale = Math.max(0.45, Math.min(1.0, Math.min(plan.widthM, plan.heightM) / 2.0));
    const lightY = Math.max(0.95, ceilingM - 0.48);
    const lightDist = Math.max(4.0, Math.max(plan.widthM, plan.heightM) * 2.4);
    const spot = new THREE.SpotLight(
      '#fff6ea',
      11.5 * (0.68 + 0.32 * tentScale),
      lightDist,
      Math.PI * 0.47,
      0.88,
      1.35,
    );
    spot.position.set(0, lightY, 0.04);
    spot.target.position.set(0, 0, -0.04);
    spot.castShadow = true;
    spot.shadow.mapSize.set(1024, 1024);
    spot.shadow.camera.near = 0.25;
    spot.shadow.camera.far = Math.max(4, ceilingM + 2.5);
    spot.shadow.bias = -0.00035;
    spot.shadow.normalBias = 0.016;
    spot.shadow.radius = 3.2;
    group.add(spot, spot.target);

    // Soft centered canopy fill bounce kept subtle so diamond Mylar keeps crisp texture
    const bounce = new THREE.PointLight(
      '#fff2dc',
      0.42 * (0.65 + 0.35 * tentScale),
      Math.max(3.2, Math.max(plan.widthM, plan.heightM) * 1.65),
      1.65,
    );
    bounce.position.set(0, Math.min(lightY * 0.50, 0.82), 0.28);
    bounce.castShadow = false;
    group.add(bounce);

    return group;
  }

  if (surface === 'indoor') {
    // Commercial cleanroom 5000K LED worklights scaled physically to room cross-section
    // so compact garages (5×4 m) & mushroom houses (8×5 m) never blow out drywall/FRP walls.
    const roomGain = Math.max(0.28, Math.min(1.0, Math.pow(spanM / 12, 1.15)));
    const spotY = Math.max(1.5, ceilingM - 0.36);
    const spotDist = Math.max(8, runM * 0.88);
    const spotIntensity = Math.max(4.8, Math.min(22.0, runM * 0.85 * roomGain));
    const spotSpecs: ReadonlyArray<{ frac: number; color: string }> = [
      { frac: -0.24, color: '#f7fbff' },
      { frac: 0.24, color: '#fff8f0' },
    ];
    for (const spec of spotSpecs) {
      const [fx, fz] = aisleCoord(spec.frac);
      const spot = new THREE.SpotLight(
        spec.color,
        spotIntensity,
        spotDist,
        Math.PI * 0.46,
        0.78,
        1.25,
      );
      spot.position.set(fx, spotY, fz);
      spot.target.position.set(fx, 0, fz);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 0.3;
      spot.shadow.camera.far = Math.max(8, runM * 0.65);
      spot.shadow.bias = -0.00035;
      spot.shadow.normalBias = 0.02;
      spot.shadow.radius = 2.8;
      group.add(spot, spot.target);
    }

    // Crisp cool-clean ceiling bounce fill along the central aisle scaled to span
    const fillY = Math.max(1.3, ceilingM - 0.52);
    const fillDist = Math.max(6, Math.max(runM * 0.48, spanM * 0.85));
    const fillIntensity = Math.max(0.85, Math.min(2.6, 2.6 * roomGain));
    const fillFracs = runM <= 6 ? [0] : [-0.34, 0, 0.34];
    for (const frac of fillFracs) {
      const [fx, fz] = aisleCoord(frac);
      const fill = new THREE.PointLight('#eef6ff', fillIntensity, fillDist, 1.35);
      fill.position.set(fx, fillY, fz);
      fill.castShadow = false;
      group.add(fill);
    }

    return group;
  }

  // Narrow enclosed vertical spaces (e.g. 40 ft ISO shipping container farm, spanM ~2.25 m)
  // need crisp, calibrated corridor lighting without 4.2 m wide additive warehouse light-shaft
  // cones or high-bay point lights that white-out close white FRP walls.
  if (spanM < 5.0) {
    const narrowGain = Math.max(0.32, Math.min(0.85, spanM / 4.2));
    const ceilY = Math.max(1.45, ceilingM - 0.42);
    const fracs = runM >= 8 ? [-0.36, -0.12, 0.12, 0.36] : [-0.24, 0.24];
    for (const frac of fracs) {
      const [fx, fz] = aisleCoord(frac);
      const aisleLight = new THREE.PointLight('#f5f8ff', 1.45 * narrowGain, Math.max(5.5, spanM * 2.6), 1.55);
      aisleLight.position.set(fx, ceilY, fz);
      aisleLight.castShadow = false;
      group.add(aisleLight);
    }
    const midY = Math.min(1.15, Math.max(0.75, ceilingM * 0.46));
    for (const frac of [-0.28, 0.28]) {
      const [fx, fz] = aisleCoord(frac);
      const canopyBounce = new THREE.PointLight('#ffe8d8', 0.95 * narrowGain, Math.max(4.5, spanM * 2.2), 1.65);
      canopyBounce.position.set(fx, midY, fz);
      canopyBounce.castShadow = false;
      group.add(canopyBounce);
    }
    return group;
  }

  // Commercial vertical-farm warehouse hall:
  // 1. Subtle high-bay Fresnel light shafts + warm-tinted floor bounce pools
  const cols = Math.max(1, Math.min(3, Math.round(plan.widthM / 10)));
  const rows = Math.max(1, Math.min(4, Math.round(plan.heightM / 7)));
  const positions: Array<[number, number]> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const fx = ((c + 0.5) / cols - 0.5) * plan.widthM * 0.72;
      const fz = ((r + 0.5) / rows - 0.5) * plan.heightM * 0.72;
      positions.push([fx, fz]);
    }
  }

  const shaftColor = new THREE.Color('#eef6ff');
  const poolColor = new THREE.Color('#ffe8dc');

  const shaftH = Math.max(1.6, Math.min(ceilingM * 0.82, 3.8));
  const coneGeo = new THREE.CylinderGeometry(0.45, 2.1, shaftH, 16, 1, true);
  coneGeo.translate(0, -shaftH / 2, 0);

  const coneMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: shaftColor },
      uOpacity: { value: 0.022 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        mat3 nMat = mat3(modelViewMatrix * instanceMatrix);
        vNormalV = normalize(nMat * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      void main() {
        vec3 V = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormalV), V)), 1.85);
        float vert = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
        gl_FragColor = vec4(uColor, edge * vert * uOpacity);
      }
    `,
  });

  const poolGeo = new THREE.PlaneGeometry(5.2, 5.2);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: poolColor },
      uOpacity: { value: 0.125 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length((vUv - 0.5) * 2.0);
        float glow = exp(-d * d * 2.8) * smoothstep(1.0, 0.2, d);
        gl_FragColor = vec4(uColor, glow * uOpacity);
      }
    `,
  });

  disposables.geos.push(coneGeo, poolGeo);
  disposables.mats.push(coneMat, poolMat);

  const shafts = new THREE.InstancedMesh(coneGeo, coneMat, positions.length);
  shafts.name = 'InteriorLightShafts';
  shafts.frustumCulled = false;
  shafts.renderOrder = 3;

  const pools = new THREE.InstancedMesh(poolGeo, poolMat, positions.length);
  pools.name = 'InteriorFloorPools';
  pools.frustumCulled = false;
  pools.renderOrder = 1;

  const dummy = new THREE.Object3D();
  const topY = Math.max(1.8, ceilingM - 0.36);
  for (let i = 0; i < positions.length; i++) {
    const [fx, fz] = positions[i]!;
    dummy.position.set(fx, topY, fz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    shafts.setMatrixAt(i, dummy.matrix);

    dummy.position.set(fx, 0.018, fz);
    dummy.updateMatrix();
    pools.setMatrixAt(i, dummy.matrix);
  }
  shafts.instanceMatrix.needsUpdate = true;
  pools.instanceMatrix.needsUpdate = true;
  group.add(shafts, pools);

  // 2. Clean overhead high-bay aisle PointLights positioned cleanly below the
  //    roof purlins so they light the corridor & ducts without ceiling glare streaks
  const highBayY = Math.max(2.0, ceilingM - 1.05);
  const highBayDist = Math.max(14, runM * 0.58);
  for (const frac of [-0.30, 0, 0.30]) {
    const [fx, fz] = aisleCoord(frac);
    const highBay = new THREE.PointLight('#f4f8ff', 4.4, highBayDist, 1.25);
    highBay.position.set(fx, highBayY, fz);
    highBay.castShadow = false;
    group.add(highBay);
  }

  // 3. Warm full-spectrum horticultural rack-face bounce lights (rose-ivory
  //    at rack mid-height y = 1.6 m) radiating believable vertical-farm LED glow
  //    across the stainless rack tiers and satin concrete aisle floor
  const rackMidY = Math.min(1.6, Math.max(0.9, ceilingM * 0.45));
  for (const frac of [-0.32, 0, 0.32]) {
    const [fx, fz] = aisleCoord(frac);
    const rackGlow = new THREE.PointLight('#ffdfd0', 3.9, 11.5, 1.25);
    rackGlow.position.set(fx, rackMidY, fz);
    rackGlow.castShadow = false;
    group.add(rackGlow);
  }

  return group;
}

/**
 * Warm amber dusk/night lantern accents on outdoor barns, sheds, coops, and
 * greenhouses — zero cost during daylight, cozy HDR glow at golden hour & night.
 */
interface DuskLanternRig {
  group: THREE.Group;
  haloMat: THREE.ShaderMaterial;
  lights: THREE.PointLight[];
}

function buildDuskLanterns(
  plan: PlanState,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
  terrainField: TerrainElevationField,
): DuskLanternRig | null {
  const centroids = structureCentroids(plan);
  if (centroids.length === 0) return null;

  const group = new THREE.Group();
  group.name = 'DuskLanterns';

  const haloGeo = new THREE.PlaneGeometry(1.5, 1.5);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uIntensity: { value: 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        // Camera-facing billboard per instance
        vec4 worldCenter = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec4 mvCenter = viewMatrix * worldCenter;
        mvCenter.xy += position.xy;
        gl_Position = projectionMatrix * mvCenter;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        if (uIntensity <= 0.01) discard;
        float d = length((vUv - 0.5) * 2.0);
        float core = exp(-d * d * 7.5);
        float halo = exp(-d * d * 2.2) * 0.42;
        float flicker = 0.94 + 0.06 * sin(uTime * 4.7);
        // HDR amber core (>1.3) triggers soft UnrealBloom lantern glow at dusk/night
        vec3 col = mix(vec3(1.0, 0.52, 0.14), vec3(1.65, 1.25, 0.65), core) * flicker;
        float alpha = clamp((core + halo) * uIntensity, 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  disposables.geos.push(haloGeo);
  disposables.mats.push(haloMat);

  const halos = new THREE.InstancedMesh(haloGeo, haloMat, centroids.length);
  halos.frustumCulled = false;
  halos.renderOrder = 4;

  const dummy = new THREE.Object3D();
  const lights: THREE.PointLight[] = [];

  const gradeY = outdoorGradeY(plan.cellM);
  for (let i = 0; i < centroids.length; i++) {
    const c = centroids[i]!;
    const tOff = terrainField.isSloped ? terrainField.borderOffsetAt(c.x, c.z) : 0;
    const y = gradeY + tOff + (c.slug === 'barn' ? 1.55 : c.slug === 'greenhouse' || c.slug === 'polytunnel' ? 1.05 : 0.95);
    dummy.position.set(c.x, y, c.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    halos.setMatrixAt(i, dummy.matrix);

    if (lights.length < 3) {
      const pl = new THREE.PointLight(0xffa042, 0, 11, 1.6);
      pl.position.set(c.x, y + 0.35, c.z);
      pl.castShadow = false;
      group.add(pl);
      lights.push(pl);
    }
  }
  halos.instanceMatrix.needsUpdate = true;
  group.add(halos);

  return { group, haloMat, lights };
}

/**
 * One GPU-animated atmospheric particle cloud (140 particles, 1 draw call,
 * 0 ms CPU): sunlit golden pollen by day, glowing HDR fireflies at twilight/night,
 * whisper-light mist/dust motes inside indoor lighting bays.
 */
function buildAtmosphereParticles(
  plan: PlanState,
  sealed: boolean,
  ceilingM: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): { points: THREE.Points; mat: THREE.ShaderMaterial } {
  const count = sealed ? 90 : 130;
  const rand = mulberry32((plan.farmId * 2654435761) ^ (sealed ? 911 : 313));
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count * 3); // [phase, speed, size]

  const spanX = plan.widthM * (sealed ? 0.88 : 1.15);
  const spanZ = plan.heightM * (sealed ? 0.88 : 1.15);
  const maxY = sealed ? Math.max(1.4, ceilingM - 0.35) : 3.2;

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    positions[o + 0] = (rand() - 0.5) * spanX;
    positions[o + 1] = 0.25 + rand() * (maxY - 0.25);
    positions[o + 2] = (rand() - 0.5) * spanZ;
    phases[o + 0] = rand() * Math.PI * 2;
    phases[o + 1] = 0.45 + rand() * 0.85;
    phases[o + 2] = 0.7 + rand() * 0.9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uNightWeight: { value: 0 },
      uIndoor: { value: sealed ? 1 : 0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aPhase;
      uniform float uTime;
      uniform float uNightWeight;
      uniform float uIndoor;
      varying float vPulse;
      void main() {
        vec3 p = position;
        float t = uTime * aPhase.y + aPhase.x;
        p.x += sin(t * 0.72) * (uIndoor > 0.5 ? 0.22 : 0.45);
        p.y += sin(t * 1.15 + aPhase.x) * (uIndoor > 0.5 ? 0.14 : 0.26);
        p.z += cos(t * 0.64) * (uIndoor > 0.5 ? 0.22 : 0.45);
        vPulse = 0.45 + 0.55 * sin(t * (uNightWeight > 0.3 ? 2.4 : 1.1) + aPhase.x * 2.0);
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        float baseSize = mix(18.0, 32.0, uNightWeight) * aPhase.z * (uIndoor > 0.5 ? 0.72 : 1.0);
        gl_PointSize = clamp(baseSize / max(1.0, -mvPos.z), 1.5, 9.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNightWeight;
      uniform float uIndoor;
      varying float vPulse;
      void main() {
        float d = length((gl_PointCoord - 0.5) * 2.0);
        if (d > 1.0) discard;
        float glow = exp(-d * d * 4.5);
        // Day: delicate warm sunlit pollen; Dusk/Night: HDR glowing golden fireflies; Indoor: soft mist motes
        vec3 dayCol = vec3(1.0, 0.96, 0.80);
        vec3 fireflyCol = vec3(1.65, 1.30, 0.42);
        vec3 indoorCol = vec3(1.0, 0.96, 0.88);
        vec3 col = uIndoor > 0.5 ? indoorCol : mix(dayCol, fireflyCol, uNightWeight);
        float alpha = glow * vPulse * (uIndoor > 0.5 ? 0.14 : mix(0.28, 0.85, uNightWeight));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  disposables.geos.push(geo);
  disposables.mats.push(mat);

  const points = new THREE.Points(geo, mat);
  points.name = 'AtmosphereParticles';
  points.frustumCulled = false;
  points.renderOrder = 4;
  return { points, mat };
}

interface RooftopBackdropRig {
  group: THREE.Group;
  streetMat: THREE.ShaderMaterial;
  windowPoints: THREE.Points;
  windowMat: THREE.ShaderMaterial;
}

/**
 * Deterministic architectural rooftop city backdrop for `urban-terrace` worlds.
 * Leaves the `y = 0.001` concrete terrace pavers completely unobstructed while
 * dropping a concrete building plinth & dark fascia cornice down to a recessed
 * street plane (`y = -36 m`), surrounded by a sky-hazed skyline ring (~82 towers)
 * and night-gated warm lit window dots (3 daytime draw calls + 1 night-only layer).
 */
function buildRooftopCityBackdrop(
  halfW: number,
  halfH: number,
  seed: number,
  disposables: { geos: THREE.BufferGeometry[]; mats: THREE.Material[] },
): RooftopBackdropRig {
  const group = new THREE.Group();
  group.name = 'RooftopCityBackdrop';
  const rand = mulberry32(seed ^ 0x3b8c9d);
  const concreteTex = getPbrTextureSet('concrete', 3, 2);

  // 1. Building plinth + dark fascia cornice merged into ONE draw call tucked below y = -0.02
  const plinthW = halfW * 2 + 1.2;
  const plinthD = halfH * 2 + 1.2;
  const dropH = 36.0;
  const fasciaH = 0.28;
  const rawShaft = new THREE.BoxGeometry(plinthW, dropH - fasciaH - 0.02, plinthD);
  rawShaft.translate(0, -0.02 - fasciaH - (dropH - fasciaH - 0.02) * 0.5, 0);
  const shaft = rawShaft.index ? rawShaft.toNonIndexed() : rawShaft;
  if (shaft !== rawShaft) rawShaft.dispose();
  const shaftCol = new THREE.Color('#7c828a');
  const sArr = new Float32Array(shaft.getAttribute('position').count * 3);
  for (let i = 0; i < sArr.length; i += 3) {
    sArr[i + 0] = shaftCol.r;
    sArr[i + 1] = shaftCol.g;
    sArr[i + 2] = shaftCol.b;
  }
  shaft.setAttribute('color', new THREE.Float32BufferAttribute(sArr, 3));

  const rawFascia = new THREE.BoxGeometry(plinthW + 0.18, fasciaH, plinthD + 0.18);
  rawFascia.translate(0, -0.02 - fasciaH * 0.5, 0);
  const fascia = rawFascia.index ? rawFascia.toNonIndexed() : rawFascia;
  if (fascia !== rawFascia) rawFascia.dispose();
  const fasciaCol = new THREE.Color('#30363e');
  const fArr = new Float32Array(fascia.getAttribute('position').count * 3);
  for (let i = 0; i < fArr.length; i += 3) {
    fArr[i + 0] = fasciaCol.r;
    fArr[i + 1] = fasciaCol.g;
    fArr[i + 2] = fasciaCol.b;
  }
  fascia.setAttribute('color', new THREE.Float32BufferAttribute(fArr, 3));

  const plinthGeo = mergeGeometries([shaft, fascia], false) ?? shaft;
  if (plinthGeo !== shaft) shaft.dispose();
  fascia.dispose();
  const plinthMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    normalMap: concreteTex.normalMap,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.88,
    metalness: 0.06,
    envMapIntensity: 0.36,
  });
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.name = 'RooftopBuildingPlinth';
  plinthMesh.receiveShadow = true;
  plinthMesh.castShadow = false;
  group.add(plinthMesh);
  disposables.geos.push(plinthGeo);
  disposables.mats.push(plinthMat);

  // 2. Recessed dark asphalt-slate city street plane at y = -36 m fading into sky horizon haze
  const streetGeo = new THREE.PlaneGeometry(360, 360);
  streetGeo.rotateX(-Math.PI / 2);
  const streetMat = new THREE.ShaderMaterial({
    uniforms: {
      uSkyHorizonColor: WORLD_SHADER_UNIFORMS.uSkyHorizonColor,
      uSkyTopColor: WORLD_SHADER_UNIFORMS.uSkyTopColor,
      uNightWeight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSkyHorizonColor;
      uniform vec3 uSkyTopColor;
      uniform float uNightWeight;
      varying vec3 vWorldPos;
      void main() {
        float dist = length(vWorldPos.xz);
        // Subtle muted avenue grid visible from steep parapet look-downs
        vec2 grid = abs(fract(vWorldPos.xz / 24.0 + 0.5) - 0.5) * 24.0;
        float roadLine = 1.0 - smoothstep(0.4, 2.2, min(grid.x, grid.y));
        vec3 asphalt = mix(vec3(0.095, 0.102, 0.118), vec3(0.028, 0.032, 0.044), uNightWeight);
        vec3 blockTint = mix(vec3(0.145, 0.150, 0.162), vec3(0.040, 0.045, 0.056), uNightWeight);
        vec3 base = mix(blockTint, asphalt, roadLine);
        float haze = smoothstep(42.0, 152.0, dist);
        vec3 horizon = mix(uSkyHorizonColor, uSkyTopColor, 0.14);
        gl_FragColor = vec4(mix(base, horizon, haze * 0.94), 1.0);
      }
    `,
  });
  const streetMesh = new THREE.Mesh(streetGeo, streetMat);
  streetMesh.name = 'CityStreetPlane';
  streetMesh.position.y = -dropH;
  streetMesh.receiveShadow = false;
  group.add(streetMesh);
  disposables.geos.push(streetGeo);
  disposables.mats.push(streetMat);

  // 3. Instanced distant skyline ring (~82 towers with stepped roof penthouses + aerial haze)
  const rawBody = new THREE.BoxGeometry(1, 1, 1);
  rawBody.translate(0, 0.5, 0);
  const body = rawBody.index ? rawBody.toNonIndexed() : rawBody;
  if (body !== rawBody) rawBody.dispose();
  const rawPent = new THREE.BoxGeometry(0.56, 0.085, 0.54);
  rawPent.translate(0.04, 1.0425, -0.04);
  const pent = rawPent.index ? rawPent.toNonIndexed() : rawPent;
  if (pent !== rawPent) rawPent.dispose();
  const towerGeo = mergeGeometries([body, pent], false) ?? body;
  if (towerGeo !== body) body.dispose();
  pent.dispose();

  const towerMat = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: 0.72,
    metalness: 0.18,
    envMapIntensity: 0.42,
  });
  towerMat.customProgramCacheKey = () => 'ff-rooftop-skyline-v1';
  towerMat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyHorizonColor = WORLD_SHADER_UNIFORMS.uSkyHorizonColor;
    shader.uniforms.uSkyTopColor = WORLD_SHADER_UNIFORMS.uSkyTopColor;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vTowerWPos;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 ffTWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffTWPos = instanceMatrix * ffTWPos;
  #endif
  vTowerWPos = (modelMatrix * ffTWPos).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
varying vec3 vTowerWPos;
void main() {`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float ffTDist = length(cameraPosition - vTowerWPos);
  float ffTHaze = smoothstep(38.0, 148.0, ffTDist);
  float ffTElev = 1.0 - smoothstep(-28.0, 26.0, vTowerWPos.y) * 0.24;
  vec3 ffTAerial = mix(uSkyHorizonColor, uSkyTopColor, 0.16);
  // Subtle indigo city-glow floor so towers stay crisp silhouettes instead of pure black at night
  float ffTLuma = dot(ffTAerial, vec3(0.2126, 0.7152, 0.0722));
  vec3 ffTNightRim = vec3(0.052, 0.068, 0.105) * (1.0 - smoothstep(0.03, 0.18, ffTLuma));
  outgoingLight = mix(outgoingLight, max(ffTAerial, ffTNightRim), ffTHaze * 0.74 * ffTElev) + ffTNightRim * 0.22;
  #include <opaque_fragment>`,
      );
  };

  const towerPalette = [
    new THREE.Color('#7a828d'),
    new THREE.Color('#68717e'),
    new THREE.Color('#8a8c8a'),
    new THREE.Color('#5a6776'),
    new THREE.Color('#928b82'),
    new THREE.Color('#616a73'),
  ];
  const towerCount = 82;
  const towers = new THREE.InstancedMesh(towerGeo, towerMat, towerCount);
  towers.name = 'CitySkylineTowers';
  towers.castShadow = false;
  towers.receiveShadow = false;
  towers.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const minRing = Math.max(halfW, halfH) + 24;
  const windowPos: number[] = [];
  const windowSeed: number[] = [];

  for (let i = 0; i < towerCount; i++) {
    const band = i < 34 ? 0 : i < 64 ? 1 : 2;
    const ang = ((i + (rand() - 0.5) * 0.65) / (band === 0 ? 34 : band === 1 ? 30 : 18)) * Math.PI * 2 + band * 0.7;
    const dist = minRing + band * 26 + rand() * (band === 2 ? 32 : 20);
    const tx = Math.cos(ang) * dist;
    const tz = Math.sin(ang) * dist;
    const ux = Math.cos(ang);
    const uz = Math.sin(ang);

    // Keep towers lower along the +X,+Z default camera sightline so the terrace stays clearly framed
    const sightline = ux > 0.20 && uz > 0.20;
    const sx = 8.5 + rand() * (band === 2 ? 11.5 : 8.5);
    const sz = 8.5 + rand() * (band === 2 ? 11.5 : 8.5);
    const sy = sightline
      ? 14 + rand() * 14
      : band === 0
        ? 26 + rand() * 22
        : band === 1
          ? 34 + rand() * 28
          : 44 + rand() * 34;

    const rotY = Math.round(rand() * 3) * (Math.PI / 2) + (rand() - 0.5) * 0.14;
    dummy.position.set(tx, -dropH, tz);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    towers.setMatrixAt(i, dummy.matrix);

    const tint = towerPalette[Math.floor(rand() * towerPalette.length)]!.clone();
    tint.offsetHSL((rand() - 0.5) * 0.02, 0, (rand() - 0.5) * 0.06);
    towers.setColorAt(i, tint);

    // Crisp night-lit office window dots anchored onto actual rotated inner tower faces
    const cosR = Math.cos(rotY);
    const sinR = Math.sin(rotY);
    const faceZDot = (-ux) * sinR + (-uz) * cosR;
    const faceXDot = (-ux) * cosR - (-uz) * sinR;
    const faceCols = 3 + Math.floor(rand() * 3);
    const faceRows = 4 + Math.floor(rand() * 5);
    for (let r = 0; r < faceRows; r++) {
      const ly = (0.14 + (r / Math.max(1, faceRows)) * 0.76) * sy;
      for (let c = 0; c < faceCols; c++) {
        if (rand() > 0.56) continue;
        const t = (c + 0.5) / faceCols - 0.5;
        let lx = 0;
        let lz = 0;
        if (Math.abs(faceZDot) >= Math.abs(faceXDot)) {
          lz = (faceZDot >= 0 ? 0.506 : -0.506) * sz;
          lx = t * sx * 0.72;
        } else {
          lx = (faceXDot >= 0 ? 0.506 : -0.506) * sx;
          lz = t * sz * 0.72;
        }
        const wx = tx + lx * cosR + lz * sinR;
        const wz = tz - lx * sinR + lz * cosR;
        windowPos.push(wx, -dropH + ly, wz);
        windowSeed.push(rand());
      }
    }
  }
  towers.instanceMatrix.needsUpdate = true;
  if (towers.instanceColor) towers.instanceColor.needsUpdate = true;
  group.add(towers);
  disposables.geos.push(towerGeo);
  disposables.mats.push(towerMat);

  // 4. Night-gated warm lit distant window dots (invisible during daytime!)
  const winGeo = new THREE.BufferGeometry();
  winGeo.setAttribute('position', new THREE.Float32BufferAttribute(windowPos, 3));
  winGeo.setAttribute('aSeed', new THREE.Float32BufferAttribute(windowSeed, 1));
  const windowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uNightWeight: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      varying float vSeed;
      void main() {
        vSeed = aSeed;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(260.0 / max(10.0, -mvPos.z), 2.2, 5.2);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uNightWeight;
      varying float vSeed;
      void main() {
        vec2 uv = abs(gl_PointCoord - 0.5);
        if (uv.x > 0.42 || uv.y > 0.30) discard;
        vec3 warm = mix(vec3(1.0, 0.76, 0.42), vec3(0.95, 0.88, 0.72), vSeed);
        gl_FragColor = vec4(warm, uNightWeight * (0.45 + 0.45 * vSeed));
      }
    `,
  });
  const windowPoints = new THREE.Points(winGeo, windowMat);
  windowPoints.name = 'CityNightWindows';
  windowPoints.visible = false;
  windowPoints.frustumCulled = false;
  group.add(windowPoints);
  disposables.geos.push(winGeo);
  disposables.mats.push(windowMat);

  return { group, streetMat, windowPoints, windowMat };
}

export function buildAtmosphere(
  plan: PlanState,
  scene: THREE.Scene,
  ceilingM = 3.2,
  surfaceOverride?: PlanSurface,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
  archetypeId?: ArchetypeId | null,
): WorldAtmosphere {
  const surface = surfaceOverride ?? plan.surface ?? 'outdoor';
  const sealed = SEALED_SURFACES.has(surface);
  const root = new THREE.Group();
  root.name = 'WorldAtmosphere';

  const disposables = { geos: [] as THREE.BufferGeometry[], mats: [] as THREE.Material[] };
  const halfW = Math.max(1, plan.widthM / 2);
  const halfH = Math.max(1, plan.heightM / 2);

  let lanternRig: DuskLanternRig | null = null;
  let rooftopRig: RooftopBackdropRig | null = null;
  let treeShadowMat: THREE.MeshBasicMaterial | null = null;
  const summerShadowCol = new THREE.Color('#152311');
  const winterShadowCol = new THREE.Color('#6f8099');

  if (!sealed && archetypeId === 'urban-terrace') {
    rooftopRig = buildRooftopCityBackdrop(halfW, halfH, plan.farmId * 7919 + Math.round(plan.widthM * 17), disposables);
    root.add(rooftopRig.group);
  } else if (!sealed) {
    // Living pastoral valley + deciduous/orchard hillside trees for open & glazed worlds
    const gradeY = surface === 'outdoor' ? outdoorGradeY(plan.cellM) : outdoorGradeY(0.25);
    const valley = buildCountrysideTerrain(halfW, halfH, gradeY, disposables, terrainField);
    const builtTrees = buildCountrysideTrees(halfW, halfH, gradeY, plan.farmId * 9973 + Math.round(plan.widthM * 31), disposables, terrainField);
    treeShadowMat = builtTrees.shadowMat;
    root.add(valley, builtTrees.group);

    if (surface === 'outdoor') {
      lanternRig = buildDuskLanterns(plan, disposables, terrainField);
      if (lanternRig) root.add(lanternRig.group);
    }
  } else {
    // Clean overhead full-spectrum PBR point lights (plus subtle high-bay shafts in warehouses)
    const interior = buildInteriorLighting(plan, surface, ceilingM, disposables);
    root.add(interior);
  }

  const particles = buildAtmosphereParticles(plan, sealed, ceilingM, disposables);
  root.add(particles.points);

  scene.add(root);

  function update(time: number, sky: SkyState, currentSurface: PlanSurface, weather?: CanonicalWeatherState | null): void {
    const isSealed = SEALED_SURFACES.has(currentSurface);
    const sunY = sky.sunDirection.y;
    // Smooth dusk/night factor: 0 in full day, ramps through golden hour -> 1 at night
    const nightWeight = isSealed ? 0 : Math.max(0, Math.min(1, (0.18 - sunY) / 0.22));
    // Wake dusk lanterns earlier on overcast/dim twilight so barns/coops glow warmly at golden hour
    const dimBoost = sky.sunIntensity < 1.25 ? Math.max(0, Math.min(1, (1.25 - sky.sunIntensity) / 0.95)) : 0;
    const lanternWeight = isSealed
      ? 0
      : Math.max(Math.max(0, Math.min(1, (0.25 - sunY) / 0.26)), sunY < 0.38 ? dimBoost * 0.80 : 0);

    if (rooftopRig) {
      rooftopRig.streetMat.uniforms.uNightWeight!.value = nightWeight;
      rooftopRig.windowMat.uniforms.uNightWeight!.value = nightWeight;
      rooftopRig.windowPoints.visible = nightWeight > 0.02;
    }

    if (treeShadowMat) {
      const snow01 = weather?.snowCoverage01 ?? 0;
      const cloud01 = weather?.cloudTotal01 ?? 0;
      const dayVis = Math.max(0, Math.min(1, (sunY + 0.04) / 0.30));
      treeShadowMat.opacity = 0.26 * (1 - snow01 * 0.82) * (1 - cloud01 * 0.45) * dayVis;
      treeShadowMat.color.copy(summerShadowCol).lerp(winterShadowCol, Math.min(1, snow01 * 1.1));
    }

    // Gate outdoor fireflies/pollen off in cold (<10°C), frost, snow, rain, dense fog, or strong wind!
    const outdoorParticlesSuppressed =
      !isSealed &&
      weather != null &&
      (weather.tempC < 10 ||
        weather.precipIntensity01 > 0.05 ||
        weather.snowCoverage01 > 0.05 ||
        weather.frostRime01 > 0.10 ||
        weather.fogDensity01 > 0.30 ||
        weather.windSpeedKmh > 28);
    particles.points.visible = !outdoorParticlesSuppressed;

    particles.mat.uniforms.uTime!.value = time;
    particles.mat.uniforms.uNightWeight!.value = nightWeight;
    particles.mat.uniforms.uIndoor!.value = isSealed ? 1 : 0;

    if (lanternRig) {
      lanternRig.haloMat.uniforms.uTime!.value = time;
      lanternRig.haloMat.uniforms.uIntensity!.value = lanternWeight;
      const lightPower = lanternWeight * 6.2;
      for (let i = 0; i < lanternRig.lights.length; i++) {
        lanternRig.lights[i]!.intensity = lightPower;
      }
    }
  }

  function dispose(): void {
    root.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
    });
    root.removeFromParent();
    for (const g of disposables.geos) g.dispose();
    for (const m of disposables.mats) m.dispose();
    disposables.geos.length = 0;
    disposables.mats.length = 0;
  }

  return { root, update, dispose };
}
