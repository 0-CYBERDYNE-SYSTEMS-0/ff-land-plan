/**
 * Photoreal world-space PBR enclosed ground builder for World3D.
 *
 * Replaces repeating voxel floor tiles on enclosed surfaces (`greenhouse`,
 * `hoophouse`, `tent`, `indoor`, `warehouse`, `cold-frame`, `container-farm`)
 * with ONE `InstancedMesh` of crisp 2-triangle quads (`count === cols * rows`,
 * preserving `ground.test.ts` contracts 1:1 while cutting Farm 8 from ~2.78M
 * triangles down to ~15k in 1 draw call).
 *
 * Every floor material evaluates continuous world-space coordinates (`vWorldXZ`)
 * in its `onBeforeCompile` shader so CC0 Poly Haven PBR textures (`concrete`,
 * `soil`, `fabric`) and architectural details (expansion joints, stainless
 * trench drains, masked safety aisle stripes, quilted diamond Mylar spill
 * trays, high-tunnel raised soil beds + drip-wet rootlines + black woven
 * polypropylene weed-mat aisles) flow continuously with ZERO cell seams.
 *
 * Strictly deterministic (zero Math.random) and 100% Node/Vitest-safe when
 * browser textures are null. Disposes ONLY its own geometry, material, and
 * per-plan DataTextures — never cached `pbrAssets` textures.
 */
import * as THREE from 'three';
import type { ArchetypeId, PlanState, PlanSurface } from '@/types';
import { CLOUD_SHADOW_GLSL_PARS, WORLD_SHADER_UNIFORMS } from '@/three/materials';
import { getPbrTextureSet } from '@/three/pbrAssets';
import type { GroundBatch } from '@/three/ground';

export type EnclosedFloorKind =
  | 'floor-greenhouse'
  | 'floor-concrete'
  | 'floor-mylar'
  | 'soil-tilled-dry';

const SURFACE_ENCLOSED_FLOOR: Partial<Record<PlanSurface, EnclosedFloorKind>> = {
  greenhouse: 'floor-greenhouse',
  hoophouse: 'soil-tilled-dry',
  tent: 'floor-mylar',
  indoor: 'floor-concrete',
  warehouse: 'floor-concrete',
};

const ENCLOSED_FLOOR_OVERRIDES: ReadonlySet<string> = new Set<EnclosedFloorKind>([
  'floor-greenhouse',
  'floor-concrete',
  'floor-mylar',
  'soil-tilled-dry',
]);

/** Resolve whether a surface/override uses the photoreal enclosed floor path. */
export function resolveEnclosedFloorKind(
  surface: PlanSurface,
  floorOverride?: string | null,
): EnclosedFloorKind | null {
  if (typeof floorOverride === 'string' && ENCLOSED_FLOOR_OVERRIDES.has(floorOverride)) {
    return floorOverride as EnclosedFloorKind;
  }
  if (floorOverride === null) return null;
  return SURFACE_ENCLOSED_FLOOR[surface] ?? null;
}

// ---------------------------------------------------------------------------
// Deterministic occupancy & hoophouse bed/aisle mask builders (Node-safe)
// ---------------------------------------------------------------------------

const BED_SLUGS = new Set(['inground-bed', 'raised-bed', 'trellis', 'irrigation-line']);

function hash2f(x: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2f(ix, iz);
  const b = hash2f(ix + 1, iz);
  const c = hash2f(ix, iz + 1);
  const d = hash2f(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function separableBlur(src: Float32Array, w: number, h: number, radius: 1 | 2): Float32Array {
  const total = w * h;
  const tmp = new Float32Array(total);
  const dst = new Float32Array(total);
  const wts = radius === 2 ? [0.12, 0.22, 0.32, 0.22, 0.12] : [0.24, 0.52, 0.24];

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sx = Math.max(0, Math.min(w - 1, x + k));
        sum += src[rowOff + sx]! * wts[k + radius]!;
      }
      tmp[rowOff + x] = sum;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -radius; k <= radius; k++) {
        const sy = Math.max(0, Math.min(h - 1, y + k));
        sum += tmp[sy * w + x]! * wts[k + radius]!;
      }
      dst[y * w + x] = sum;
    }
  }
  return dst;
}

/**
 * Open-floor occupancy mask for warehouse / grow-room concrete floors so
 * painted safety aisle stripes and stainless floor drains stay strictly clear
 * of racks, crates, totes, and hydro rafts.
 *  - R = 1.0 on unobstructed open walkway cells, 0.0 under any placed structure.
 */
function buildOpenFloorMask(plan: PlanState, cols: number, rows: number): THREE.DataTexture {
  const w = Math.max(4, Math.min(256, cols * 2));
  const h = Math.max(4, Math.min(256, rows * 2));
  const total = w * h;
  const open = new Float32Array(total);
  const occupiedCells = new Set<string>();

  for (const [key, slug] of Object.entries(plan.ground)) {
    if (slug && slug !== 'grow-light' && slug !== 'clip-fan') {
      occupiedCells.add(key);
    }
  }
  // Canonical enclosed environments move rack/bench plantings into `plan.targets`
  // and clear their cells from `plan.ground`; mark every target footprint too.
  if (plan.targets) {
    for (const target of Object.values(plan.targets)) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const key of Object.keys(target.planting)) {
        const comma = key.indexOf(',');
        if (comma < 0) continue;
        const cx = Number(key.slice(0, comma));
        const cz = Number(key.slice(comma + 1));
        if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;
      }
      if (minX <= maxX && minZ <= maxZ) {
        const x0 = Math.max(0, Math.floor(minX));
        const x1 = Math.min(cols - 1, Math.floor(maxX));
        const z0 = Math.max(0, Math.floor(minZ));
        const z1 = Math.min(rows - 1, Math.floor(maxZ));
        for (let cz = z0; cz <= z1; cz++) {
          for (let cx = x0; cx <= x1; cx++) {
            occupiedCells.add(`${cx},${cz}`);
          }
        }
      }
    }
  }

  for (let ty = 0; ty < h; ty++) {
    const cz = Math.min(rows - 1, Math.floor(((ty + 0.5) / h) * rows));
    for (let tx = 0; tx < w; tx++) {
      const cx = Math.min(cols - 1, Math.floor(((tx + 0.5) / w) * cols));
      open[ty * w + tx] = occupiedCells.has(`${cx},${cz}`) ? 0 : 1;
    }
  }

  const feathered = separableBlur(open, w, h, 1);
  const bytes = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const v = Math.round(Math.max(0, Math.min(1, feathered[i]!)) * 255);
    const o = i * 4;
    bytes[o + 0] = v;
    bytes[o + 1] = v;
    bytes[o + 2] = v;
    bytes[o + 3] = 255;
  }

  const tex = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Feathered RGBA mask for high-tunnel / hoophouse soil & weed-mat floors:
 *  - R = cultivated growing-bed soil (inground-bed / raised-bed / planted cells)
 *  - G = damp drip-irrigation rootline zone along planted crop rows
 *  - B = crisp unblurred bed interior (for bed edge contact bevel & soil dust)
 *  - A = 255
 *
 * When a freshly created hoophouse/cold-frame has zero beds & zero plantings
 * yet, defaults R = 1 across the interior bed area so empty tunnels read as
 * warm tilled loam ready to plant.
 */
function buildHoophouseMask(
  plan: PlanState,
  cols: number,
  rows: number,
  archetypeId?: ArchetypeId | null,
): THREE.DataTexture {
  const w = Math.max(8, Math.min(512, cols * 4));
  const h = Math.max(8, Math.min(512, rows * 4));
  const total = w * h;

  // Collect bed footprints & planted rootline cells from BOTH legacy `plan.ground`/
  // `plan.planting` AND canonical `plan.targets` (demoWorlds.ts lifts `inground-bed`
  // cells into `GrowingSpace` + `plan.targets[...].planting`).
  // On elevated-bench nursery shade houses (`shade-house`), raised wire benches sit
  // cleanly over full black woven polypropylene weed-mat — only paint ground soil
  // for explicit ground beds, never under elevated bench targets!
  const bedCells = new Set<string>();
  const plantedCells = new Set<string>();
  const weedMatOnlyTargets = archetypeId === 'shade-house';

  for (const [key, slug] of Object.entries(plan.ground)) {
    if (BED_SLUGS.has(slug)) bedCells.add(key);
  }
  for (const key of Object.keys(plan.planting)) {
    bedCells.add(key);
    plantedCells.add(key);
  }
  if (plan.targets && !weedMatOnlyTargets) {
    for (const target of Object.values(plan.targets)) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const key of Object.keys(target.planting)) {
        plantedCells.add(key);
        bedCells.add(key);
        const comma = key.indexOf(',');
        if (comma < 0) continue;
        const cx = Number(key.slice(0, comma));
        const cz = Number(key.slice(comma + 1));
        if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cz < minZ) minZ = cz;
        if (cz > maxZ) maxZ = cz;
      }
      // Reconstruct the full contiguous soil bed rectangle (including bare loam
      // shoulders 1 cell around planted rows — exact match to the 38×7 beds!).
      if (minX <= maxX && minZ <= maxZ) {
        const x0 = Math.max(0, Math.floor(minX) - 1);
        const x1 = Math.min(cols - 1, Math.floor(maxX) + 1);
        const z0 = Math.max(0, Math.floor(minZ) - 1);
        const z1 = Math.min(rows - 1, Math.floor(maxZ) + 1);
        for (let cz = z0; cz <= z1; cz++) {
          for (let cx = x0; cx <= x1; cx++) {
            bedCells.add(`${cx},${cz}`);
          }
        }
      }
    }
  }

  const hasAnyBedOrCrop = bedCells.size > 0 || weedMatOnlyTargets;

  const chBed = new Float32Array(total);
  const chDrip = new Float32Array(total);
  const chCrisp = new Float32Array(total);

  for (let ty = 0; ty < h; ty++) {
    const fz = ((ty + 0.5) / h) * rows;
    for (let tx = 0; tx < w; tx++) {
      const fx = ((tx + 0.5) / w) * cols;
      const idx = ty * w + tx;

      if (!hasAnyBedOrCrop) {
        // Fresh unplanted cold-frame or hoophouse: soil across the interior
        const inMargin = fx > 0.4 && fx < cols - 0.4 && fz > 0.4 && fz < rows - 0.4;
        chBed[idx] = inMargin ? 1 : 0;
        chCrisp[idx] = inMargin ? 1 : 0;
        continue;
      }

      // Subtle organic edge wobble (~3 cm) where soil meets woven weed barrier
      const jx = (valueNoise2(fx * 1.4 + 2.3, fz * 1.4 - 4.1) - 0.5) * 0.14;
      const jz = (valueNoise2(fx * 1.4 - 6.7, fz * 1.4 + 3.9) - 0.5) * 0.14;
      const cx = Math.max(0, Math.min(cols - 1, Math.floor(fx + jx)));
      const cz = Math.max(0, Math.min(rows - 1, Math.floor(fz + jz)));
      const cxRaw = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const czRaw = Math.max(0, Math.min(rows - 1, Math.floor(fz)));

      const key = `${cx},${cz}`;
      const rawKey = `${cxRaw},${czRaw}`;
      const isBed = bedCells.has(key);
      const isRawBed = bedCells.has(rawKey);
      const planted = plantedCells.has(rawKey);

      chBed[idx] = isBed ? 1 : 0;
      chCrisp[idx] = isRawBed ? 1 : 0;
      chDrip[idx] = planted ? 1 : 0;
    }
  }

  const blurBed = separableBlur(chBed, w, h, 1);
  const blurDrip = separableBlur(chDrip, w, h, 2);
  const blurCrisp = separableBlur(chCrisp, w, h, 2);

  const bytes = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    bytes[o + 0] = Math.round(Math.max(0, Math.min(1, blurBed[i]!)) * 255);
    bytes[o + 1] = Math.round(Math.max(0, Math.min(1, blurDrip[i]!)) * 255);
    bytes[o + 2] = Math.round(Math.max(0, Math.min(1, blurCrisp[i]!)) * 255);
    bytes[o + 3] = 255;
  }

  const tex = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Shared vertex world-coordinate injection for InstancedMesh flat floor quads
// ---------------------------------------------------------------------------

const ENCLOSED_VERTEX_PARS = /* glsl */ `
varying vec2 vCloudXZ;
varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
`;

const ENCLOSED_VERTEX_BODY = /* glsl */ `
#include <begin_vertex>
  vec4 ffFloorWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffFloorWPos = instanceMatrix * ffFloorWPos;
  #endif
  ffFloorWPos = modelMatrix * ffFloorWPos;
  vCloudXZ = ffFloorWPos.xz;
  mat3 ffViewRot = mat3(viewMatrix);
  vWorldTanX = normalize(ffViewRot * vec3(1.0, 0.0, 0.0));
  vWorldTanZ = normalize(ffViewRot * vec3(0.0, 0.0, 1.0));
`;

// ---------------------------------------------------------------------------
// 1. Dutch Venlo Greenhouse Floor (`floor-greenhouse`)
// ---------------------------------------------------------------------------

function createGreenhouseFloorMaterial(plan: PlanState): THREE.MeshStandardMaterial {
  const concrete = getPbrTextureSet('concrete', 1, 1);
  const hasPbr = Boolean(concrete.map && concrete.normalMap && concrete.roughnessMap);
  const alongX = plan.widthM >= plan.heightM ? 1.0 : 0.0;
  const halfRun = Math.max(plan.widthM, plan.heightM) * 0.5;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concrete.map,
    normalMap: concrete.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: concrete.roughnessMap,
    roughness: 0.56,
    metalness: 0.05,
    envMapIntensity: 0.72,
  });

  if (!hasPbr) {
    mat.color.set('#dcdad2');
    return mat;
  }

  mat.customProgramCacheKey = () => 'ff-enclosed-greenhouse-pbr-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uAlongX = { value: alongX };
    shader.uniforms.uHalfRun = { value: halfRun };
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uAlongX;
uniform float uHalfRun;
varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `
  // Dual-octave rotated CC0 Poly Haven concrete scan (2.4 m & 4.9 m) — zero cell seams
  vec2 ffUvA = vCloudXZ / 2.4;
  vec2 ffUvB = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 4.9 + vec2(0.31, 0.67);
  float ffMix = ffNoise2(vCloudXZ * 0.28 + 3.7);
  vec3 ffRawConc = mix(texture2D(map, ffUvA).rgb, texture2D(map, ffUvB).rgb, ffMix * 0.45);
  float ffConcLum = dot(ffRawConc, vec3(0.30, 0.58, 0.12));

  // Crisp architectural greenhouse concrete preserving photographed pores & sheen contrast
  vec3 ffBaseConc = vec3(0.60, 0.585, 0.545);
  vec3 ffConcrete = mix(ffRawConc * 1.48, ffBaseConc * clamp(0.72 + ffConcLum * 1.52, 0.68, 1.20), 0.74);

  // Subtle trowel / broom mineral micro-texture + crisper 1.5 m saw-cut concrete expansion joints
  vec2 ffSlabUv = fract(vCloudXZ / 1.5);
  vec2 ffSlabId = floor(vCloudXZ / 1.5);
  float ffSeamX = smoothstep(0.0, 0.012, ffSlabUv.x) * smoothstep(0.0, 0.012, 1.0 - ffSlabUv.x);
  float ffSeamZ = smoothstep(0.0, 0.012, ffSlabUv.y) * smoothstep(0.0, 0.012, 1.0 - ffSlabUv.y);
  float ffJointMask = ffSeamX * ffSeamZ;
  float ffSlabTone = 0.955 + ffHash2(ffSlabId) * 0.09;
  float ffTrowel = 0.968 + ffNoise2(vCloudXZ * 14.0 + vec2(vCloudXZ.y * 3.0, 0.0)) * 0.064;
  ffConcrete *= mix(0.62, 1.0, ffJointMask) * ffSlabTone * ffTrowel;

  // Dappled mist / irrigation wetness patches darken concrete & add soft specular sheen
  float ffMist = smoothstep(0.42, 0.76, ffNoise2(vCloudXZ * 0.52 - 2.4) * 0.65 + ffNoise2(vCloudXZ * 1.35 + 8.1) * 0.35);
  ffConcrete *= (1.0 - ffMist * 0.18);

  // Central aisle brushed-stainless linear trench drain running along the long axis
  float ffCross = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRun = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffInRun = step(abs(ffRun), max(0.2, uHalfRun - 0.55));
  float ffAbsC = abs(ffCross);
  float ffDrainTotal = (1.0 - smoothstep(0.082, 0.090, ffAbsC)) * ffInRun;
  float ffDrainSlotZone = (1.0 - smoothstep(0.058, 0.064, ffAbsC)) * ffInRun;
  float ffSlotWave = fract(ffRun / 0.036);
  float ffSlotCut = step(0.32, ffSlotWave) * step(ffSlotWave, 0.68) * ffDrainSlotZone;
  float ffBrush = 0.92 + ffNoise2(vec2(ffRun * 45.0, ffCross * 4.0)) * 0.16;
  vec3 ffStainless = vec3(0.54, 0.58, 0.62) * ffBrush;
  vec3 ffDrainCol = mix(ffStainless, vec3(0.055, 0.060, 0.068), ffSlotCut * 0.90);

  vec3 ffOutCol = mix(ffConcrete, ffDrainCol, ffDrainTotal);
  diffuseColor.rgb *= ffOutCol;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
  float ffRoughTex = texture2D(roughnessMap, vCloudXZ / 2.4).g;
  float ffMistR = smoothstep(0.42, 0.76, ffNoise2(vCloudXZ * 0.52 - 2.4) * 0.65 + ffNoise2(vCloudXZ * 1.35 + 8.1) * 0.35);
  float ffBaseRough = clamp(0.42 + ffRoughTex * 0.28 - ffMistR * 0.30, 0.22, 0.72);
  float ffCrossR = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRunR = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffDrainR = (1.0 - smoothstep(0.082, 0.090, abs(ffCrossR))) * step(abs(ffRunR), max(0.2, uHalfRun - 0.55));
  float roughnessFactor = mix(ffBaseRough, 0.26, ffDrainR);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.18, 0.95);
`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
  float ffCrossM = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRunM = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffInRunM = step(abs(ffRunM), max(0.2, uHalfRun - 0.55));
  float ffDrainM = (1.0 - smoothstep(0.082, 0.090, abs(ffCrossM))) * ffInRunM;
  float ffSlotCutM = step(0.32, fract(ffRunM / 0.036)) * step(fract(ffRunM / 0.036), 0.68) * (1.0 - smoothstep(0.058, 0.064, abs(ffCrossM))) * ffInRunM;
  float metalnessFactor = mix(metalness, 0.84 * (1.0 - ffSlotCutM * 0.85), ffDrainM);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 ffN1 = texture2D(normalMap, vCloudXZ / 2.4).xyz * 2.0 - 1.0;
  vec3 ffN2 = texture2D(normalMap, (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 4.9 + vec2(0.31, 0.67)).xyz * 2.0 - 1.0;
  vec3 mapN = normalize(mix(ffN1, ffN2, 0.35));
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
#endif
`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  // Subtle diffused cloud dapple through overhead glass panes
  reflectedLight.directDiffuse *= mix(1.0, ffCloudFactor(vCloudXZ), 0.45);`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 2. Industrial Satin-Epoxy Concrete Floor (`floor-concrete` — Farms 6 & 9)
// ---------------------------------------------------------------------------

function createConcreteFloorMaterial(
  plan: PlanState,
  openMaskTex: THREE.DataTexture,
): THREE.MeshStandardMaterial {
  const concrete = getPbrTextureSet('concrete', 1, 1);
  const hasPbr = Boolean(concrete.map && concrete.normalMap && concrete.roughnessMap);
  const alongX = plan.widthM >= plan.heightM ? 1.0 : 0.0;
  const halfRun = Math.max(plan.widthM, plan.heightM) * 0.5;
  const showStripes = plan.widthM >= 5 && plan.heightM >= 4 ? 1.0 : 0.0;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concrete.map,
    normalMap: concrete.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: concrete.roughnessMap,
    roughness: 0.42,
    metalness: 0.08,
    envMapIntensity: 0.88,
  });

  if (!hasPbr) {
    mat.color.set('#a2aab3');
    return mat;
  }

  mat.customProgramCacheKey = () => 'ff-enclosed-concrete-pbr-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uOpenMask = { value: openMaskTex };
    shader.uniforms.uPlanSize = { value: new THREE.Vector2(plan.widthM, plan.heightM) };
    shader.uniforms.uAlongX = { value: alongX };
    shader.uniforms.uHalfRun = { value: halfRun };
    shader.uniforms.uShowStripes = { value: showStripes };
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform sampler2D uOpenMask;
uniform vec2 uPlanSize;
uniform float uAlongX;
uniform float uHalfRun;
uniform float uShowStripes;
varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `
  // Dual-octave rotated CC0 Poly Haven concrete scan (2.8 m & 5.6 m)
  vec2 ffUvA = vCloudXZ / 2.8;
  vec2 ffUvB = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 5.6 + vec2(0.19, 0.53);
  float ffMix = ffNoise2(vCloudXZ * 0.24 + 1.9);
  vec3 ffRawConc = mix(texture2D(map, ffUvA).rgb, texture2D(map, ffUvB).rgb, ffMix * 0.45);
  float ffConcLum = dot(ffRawConc, vec3(0.30, 0.58, 0.12));

  // Richer sealed satin industrial epoxy concrete catches crisp rack LED reflections
  vec3 ffEpoxyBase = vec3(0.28, 0.305, 0.335);
  vec3 ffConcrete = mix(ffRawConc * 0.92, ffEpoxyBase * clamp(0.70 + ffConcLum * 1.54, 0.64, 1.24), 0.76);

  // 2.0 m saw-cut industrial slab expansion joints + subtle troweled sheen variation
  vec2 ffSlabUv = fract(vCloudXZ / 2.0);
  vec2 ffSlabId = floor(vCloudXZ / 2.0);
  float ffSeamX = smoothstep(0.0, 0.009, ffSlabUv.x) * smoothstep(0.0, 0.009, 1.0 - ffSlabUv.x);
  float ffSeamZ = smoothstep(0.0, 0.009, ffSlabUv.y) * smoothstep(0.0, 0.009, 1.0 - ffSlabUv.y);
  float ffJoint = mix(0.62, 1.0, ffSeamX * ffSeamZ);
  float ffSlabTone = 0.96 + ffHash2(ffSlabId) * 0.08;
  ffConcrete *= ffJoint * ffSlabTone;

  // Occupancy mask: 1 on clear open walkway cells, 0 under racks/crates/totes
  vec2 ffPlanUv = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  float ffOpen = texture2D(uOpenMask, ffPlanUv).r;
  float ffClearAisle = smoothstep(0.78, 0.95, ffOpen);

  float ffCross = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRun = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffAbsC = abs(ffCross);
  float ffInRun = step(abs(ffRun), max(0.2, uHalfRun - 0.65));

  // Muted industrial safety-amber/yellow painted walkway edge stripes flanking the central corridor
  float ffStripeBand = smoothstep(0.375, 0.382, ffAbsC) * (1.0 - smoothstep(0.440, 0.447, ffAbsC));
  float ffPaintWear = 0.90 + ffNoise2(vCloudXZ * 8.5) * 0.16;
  float ffStripeMask = ffStripeBand * ffClearAisle * ffInRun * uShowStripes;
  vec3 ffSafetyYellow = vec3(0.68, 0.44, 0.055) * ffPaintWear;
  vec3 ffFloorCol = mix(ffConcrete, ffSafetyYellow, ffStripeMask * 0.88);

  // Central corridor brushed-stainless floor trench drain (masked strictly to open walkway)
  float ffDrainTotal = (1.0 - smoothstep(0.068, 0.075, ffAbsC)) * ffInRun * smoothstep(0.55, 0.82, ffOpen);
  float ffDrainSlots = (1.0 - smoothstep(0.046, 0.052, ffAbsC)) * ffDrainTotal;
  float ffSlotPhase = fract(ffRun / 0.034);
  float ffSlotCut = step(0.32, ffSlotPhase) * step(ffSlotPhase, 0.68) * ffDrainSlots;
  float ffBrush = 0.90 + ffNoise2(vec2(ffRun * 48.0, ffCross * 6.0)) * 0.16;
  vec3 ffDrainCol = mix(vec3(0.28, 0.31, 0.35) * ffBrush, vec3(0.025, 0.028, 0.034), ffSlotCut * 0.92);

  diffuseColor.rgb *= mix(ffFloorCol, ffDrainCol, ffDrainTotal);
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
  float ffRoughTex = texture2D(roughnessMap, vCloudXZ / 2.8).g;
  float ffSheenPatch = ffNoise2(vCloudXZ * 0.42 + 6.4);
  vec2 ffPlanUvR = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  float ffOpenR = texture2D(uOpenMask, ffPlanUvR).r;
  float ffCrossR = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRunR = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  // Glossy polished central aisle (0.16..0.34) reflects vertical LED racks vs matte slab edges (0.48)
  float ffAislePolish = (1.0 - smoothstep(0.0, 1.15, abs(ffCrossR))) * smoothstep(0.55, 0.90, ffOpenR);
  float ffBaseRough = clamp(0.32 + ffRoughTex * 0.16 + (ffSheenPatch - 0.5) * 0.12 - ffAislePolish * 0.18, 0.16, 0.48);
  float ffDrainR = (1.0 - smoothstep(0.068, 0.075, abs(ffCrossR))) * step(abs(ffRunR), max(0.2, uHalfRun - 0.65)) * smoothstep(0.55, 0.82, ffOpenR);
  float roughnessFactor = mix(ffBaseRough, 0.34, ffDrainR);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.14, 0.92);
`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
  vec2 ffPlanUvM = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  float ffOpenM = texture2D(uOpenMask, ffPlanUvM).r;
  float ffCrossM = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRunM = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffInRunM = step(abs(ffRunM), max(0.2, uHalfRun - 0.65));
  float ffDrainM = (1.0 - smoothstep(0.068, 0.075, abs(ffCrossM))) * ffInRunM * smoothstep(0.55, 0.82, ffOpenM);
  float ffSlotM = step(0.32, fract(ffRunM / 0.034)) * step(fract(ffRunM / 0.034), 0.68) * (1.0 - smoothstep(0.046, 0.052, abs(ffCrossM))) * ffDrainM;
  float metalnessFactor = mix(metalness, 0.68 * (1.0 - ffSlotM * 0.88), ffDrainM);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 ffN1 = texture2D(normalMap, vCloudXZ / 2.8).xyz * 2.0 - 1.0;
  vec3 ffN2 = texture2D(normalMap, (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 5.6 + vec2(0.19, 0.53)).xyz * 2.0 - 1.0;
  vec3 mapN = normalize(mix(ffN1, ffN2, 0.35));
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
#endif
`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 3. Grow-Tent Diamond-Embossed Mylar Spill Tray Liner (`floor-mylar` — Farm 5)
// ---------------------------------------------------------------------------

function createMylarFloorMaterial(plan: PlanState): THREE.MeshStandardMaterial {
  const halfW = plan.widthM * 0.5;
  const halfD = plan.heightM * 0.5;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.55,
    envMapIntensity: 0.92,
  });

  mat.customProgramCacheKey = () => 'ff-enclosed-mylar-tray-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uHalfBounds = { value: new THREE.Vector2(halfW, halfD) };
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec2 uHalfBounds;
varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}

// Continuous world-space quilted diamond-embossed Mylar height & slope (pitch 3.4 cm)
vec3 ffMylarDiamond(vec2 xz) {
  vec2 g = xz / 0.034;
  vec2 f = fract(g) * 2.0 - 1.0; // -1..1
  float manh = abs(f.x) + abs(f.y);
  float inner = step(manh, 1.0);
  float d = inner > 0.5 ? (1.0 - manh) : (manh - 1.0);
  float h = pow(clamp(d, 0.0, 1.0), 0.72);
  // Analytical pyramid facet slopes in world X & Z
  vec2 sgn = sign(f);
  vec2 grad = inner > 0.5 ? -sgn : sgn;
  float crease = smoothstep(0.16, 0.0, d);
  return vec3(grad * (1.0 - crease * 0.7), h);
}

void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec3 ffDia = ffMylarDiamond(vCloudXZ);
  float ffH = ffDia.z;
  float ffCrease = smoothstep(0.24, 0.02, ffH);
  float ffCellRand = ffHash2(floor(vCloudXZ / 0.034));
  float ffMicro = ffNoise2(vCloudXZ * 64.0);

  // Subtle folded liner tension crease across the center of the removable tray
  float ffFold = 1.0 - smoothstep(0.0, 0.04, abs(vCloudXZ.x)) * 0.04 - smoothstep(0.0, 0.04, abs(vCloudXZ.y)) * 0.04;

  // Crisp reflective silver-pewter Mylar spill tray catching overhead LED light
  float ffBevel = (ffDia.x + ffDia.y) * 0.055;
  vec3 ffSilver = vec3(0.62, 0.66, 0.72) * (0.90 + ffH * 0.16 + ffBevel - ffCrease * 0.18 + (ffCellRand - 0.5) * 0.04 + (ffMicro - 0.5) * 0.03) * ffFold;

  // Neat matte-black stitched 1680D Oxford waterproof perimeter lip (5.8 cm inset)
  float ffEdgeDist = min(uHalfBounds.x - abs(vCloudXZ.x), uHalfBounds.y - abs(vCloudXZ.y));
  float ffLipMask = 1.0 - smoothstep(0.052, 0.062, ffEdgeDist);
  float ffStitchLine = smoothstep(0.004, 0.001, abs(ffEdgeDist - 0.046));
  float ffStitchDash = step(0.45, fract((vCloudXZ.x + vCloudXZ.y) * 38.0));
  vec3 ffOxfordLip = vec3(0.028, 0.031, 0.038) * (0.85 + ffNoise2(vCloudXZ * 90.0) * 0.30);
  ffOxfordLip = mix(ffOxfordLip, vec3(0.18, 0.21, 0.24), ffStitchLine * ffStitchDash * 0.65);

  diffuseColor.rgb *= mix(ffSilver, ffOxfordLip, ffLipMask);
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  vec3 ffDiaR = ffMylarDiamond(vCloudXZ);
  float ffCreaseR = smoothstep(0.24, 0.02, ffDiaR.z);
  float ffEdgeDistR = min(uHalfBounds.x - abs(vCloudXZ.x), uHalfBounds.y - abs(vCloudXZ.y));
  float ffLipR = 1.0 - smoothstep(0.052, 0.062, ffEdgeDistR);
  // Gleaming satin Mylar facets (0.28..0.46) vs matte Oxford fabric lip (0.88)
  roughnessFactor = mix(clamp(0.28 + ffCreaseR * 0.20, 0.24, 0.52), 0.88, ffLipR);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.45), 0.20, 0.94);
`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
  float ffEdgeDistM = min(uHalfBounds.x - abs(vCloudXZ.x), uHalfBounds.y - abs(vCloudXZ.y));
  float ffLipM = 1.0 - smoothstep(0.052, 0.062, ffEdgeDistM);
  metalnessFactor = mix(0.56, 0.04, ffLipM);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  // Perturb surface normal along exact view-space world X/Z tangents for crisp diamond sparkle
  vec3 ffDiaN = ffMylarDiamond(vCloudXZ);
  float ffEdgeDistN = min(uHalfBounds.x - abs(vCloudXZ.x), uHalfBounds.y - abs(vCloudXZ.y));
  float ffLipN = 1.0 - smoothstep(0.052, 0.062, ffEdgeDistN);
  // Distance-aware fade via fwidth prevents aliasing / moire at grazing angles
  float ffFilter = clamp(1.0 - length(fwidth(vCloudXZ / 0.034)) * 0.85, 0.0, 1.0);
  float ffBumpAmt = 0.20 * (1.0 - ffLipN) * ffFilter;
  normal = normalize(normal - normalize(vWorldTanX) * (ffDiaN.x * ffBumpAmt) - normalize(vWorldTanZ) * (ffDiaN.y * ffBumpAmt));
`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 4. Commercial High-Tunnel Soil Beds + Woven Weed-Mat Aisles (`soil-tilled-dry`)
// ---------------------------------------------------------------------------

function createHoophouseFloorMaterial(
  plan: PlanState,
  maskTex: THREE.DataTexture,
): THREE.MeshStandardMaterial {
  const soil = getPbrTextureSet('soil', 1, 1);
  const fabric = getPbrTextureSet('fabric', 1, 1);
  const hasPbr = Boolean(
    soil.map && soil.normalMap && soil.roughnessMap && fabric.map && fabric.normalMap,
  );
  const alongX = plan.widthM >= plan.heightM ? 1.0 : 0.0;

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: soil.map,
    normalMap: soil.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: soil.roughnessMap,
    roughness: 0.90,
    metalness: 0.0,
    envMapIntensity: 0.36,
  });

  if (!hasPbr) {
    mat.color.set('#5a422d');
    return mat;
  }

  mat.customProgramCacheKey = () => 'ff-enclosed-hoophouse-pbr-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uMaskMap = { value: maskTex };
    shader.uniforms.uFabricMap = { value: fabric.map };
    shader.uniforms.uFabricNor = { value: fabric.normalMap };
    shader.uniforms.uPlanSize = { value: new THREE.Vector2(plan.widthM, plan.heightM) };
    shader.uniforms.uAlongX = { value: alongX };
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform sampler2D uMaskMap;
uniform sampler2D uFabricMap;
uniform sampler2D uFabricNor;
uniform vec2 uPlanSize;
uniform float uAlongX;
varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `
  vec2 ffPlanUv = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  vec4 ffMask = texture2D(uMaskMap, ffPlanUv);
  float wSoil = smoothstep(0.24, 0.72, ffMask.r);
  float wDrip = smoothstep(0.18, 0.82, ffMask.g) * wSoil;
  float ffEdgeCrease = smoothstep(0.12, 0.45, ffMask.r) * (1.0 - smoothstep(0.55, 0.88, ffMask.r));

  // --- Rich dark organic CC0 farm_soil PBR on growing beds (dual-octave breakup) ---
  vec2 ffSoilUvA = vCloudXZ / 1.15;
  vec2 ffSoilUvB = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 2.6 + vec2(0.41, 0.23);
  float ffSoilMix = ffNoise2(vCloudXZ * 0.38 + 5.1);
  vec3 ffRawSoil = mix(texture2D(map, ffSoilUvA).rgb, texture2D(map, ffSoilUvB).rgb, ffSoilMix * 0.48);

  // Subtle longitudinal tilled-bed micro-furrow shading running along the rows (zero voxel stripes!)
  float ffCross = uAlongX > 0.5 ? vCloudXZ.y : vCloudXZ.x;
  float ffRun = uAlongX > 0.5 ? vCloudXZ.x : vCloudXZ.y;
  float ffFurrow = sin(ffCross * 22.0 + ffNoise2(vCloudXZ * 2.2) * 1.4) * 0.075;
  float ffSoilMacro = 0.88 + ffNoise2(vCloudXZ * 0.55 - 3.2) * 0.24;
  vec3 ffSoilCol = ffRawSoil * vec3(0.94, 0.82, 0.68) * (1.0 + ffFurrow) * ffSoilMacro;

  // Damp dark drip-irrigation wet bands right along planted crop rootlines (emitter pools every 30 cm)
  float ffEmitterPool = 0.78 + 0.22 * smoothstep(-0.2, 0.7, cos(ffRun * 20.94));
  float ffDripPatch = (0.72 + ffNoise2(vCloudXZ * 3.1 + 1.7) * 0.28) * ffEmitterPool;
  ffSoilCol *= (1.0 - wDrip * 0.38 * ffDripPatch);

  // Subtle black polyethylene drip-tape ribbon along center of planted rows
  float ffRowCenter = abs(fract(ffCross / 0.25) - 0.5);
  float ffDripTape = (1.0 - smoothstep(0.032, 0.052, ffRowCenter)) * smoothstep(0.68, 0.90, ffMask.g) * wSoil;
  ffSoilCol = mix(ffSoilCol, vec3(0.022, 0.025, 0.028), ffDripTape * 0.78);

  // --- Weathered dark-charcoal woven polypropylene landscape fabric / weed barrier ---
  vec2 ffFabUv = vCloudXZ / 0.22;
  vec3 ffRawFab = texture2D(uFabricMap, ffFabUv).rgb;
  float ffFabLum = dot(ffRawFab, vec3(0.30, 0.58, 0.12));
  // Crisp warp/weft ribbon modulation + subtle 1.8 m roll overlap seam variation
  float ffWeaveX = 0.5 + 0.5 * sin(vCloudXZ.x * 165.0);
  float ffWeaveZ = 0.5 + 0.5 * sin(vCloudXZ.y * 165.0);
  float ffBasket = mix(0.84, 1.16, (ffWeaveX + ffWeaveZ) * 0.5);
  float ffRollSeam = 1.0 - smoothstep(0.018, 0.0, abs(fract(vCloudXZ.x / 1.8) - 0.5)) * 0.14;
  float ffWovenMacro = (0.86 + ffNoise2(vCloudXZ * 0.72 + 7.4) * 0.24) * ffRollSeam;
  vec3 ffWeedMat = vec3(0.068, 0.072, 0.078) * clamp(0.68 + ffFabLum * 1.15, 0.62, 1.38) * ffBasket * ffWovenMacro;

  // Commercial 30 cm woven alignment guideline stripes (muted horticultural green & pale grey)
  vec2 ffGuideUv = fract(vCloudXZ / 0.30);
  float ffLineX = 1.0 - smoothstep(0.008, 0.018, min(ffGuideUv.x, 1.0 - ffGuideUv.x));
  float ffLineZ = 1.0 - smoothstep(0.008, 0.018, min(ffGuideUv.y, 1.0 - ffGuideUv.y));
  vec3 ffGreenGuide = vec3(0.088, 0.195, 0.095);
  vec3 ffPaleGuide = vec3(0.185, 0.195, 0.200);
  ffWeedMat = mix(ffWeedMat, ffGreenGuide, ffLineZ * 0.48);
  ffWeedMat = mix(ffWeedMat, ffPaleGuide, ffLineX * 0.30);

  // Light tracked soil dust dusting the weed-mat right beside soil bed borders
  float ffDust = smoothstep(0.02, 0.32, ffMask.b) * (1.0 - wSoil) * (0.35 + ffNoise2(vCloudXZ * 4.5) * 0.45);
  ffWeedMat = mix(ffWeedMat, ffSoilCol * 0.78, ffDust * 0.42);

  vec3 ffOut = mix(ffWeedMat, ffSoilCol, wSoil);
  // Subtle contact shadow right where the raised loam bed edge meets the weed barrier
  ffOut *= (1.0 - ffEdgeCrease * 0.24);
  diffuseColor.rgb *= ffOut;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
  vec2 ffPlanUvR = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  vec4 ffMaskR = texture2D(uMaskMap, ffPlanUvR);
  float wSoilR = smoothstep(0.24, 0.72, ffMaskR.r);
  float wDripR = smoothstep(0.18, 0.82, ffMaskR.g) * wSoilR;
  float ffSoilR = texture2D(roughnessMap, vCloudXZ / 1.15).g;
  // Dry loam ~0.92, drip-moistened rootline ~0.46, weathered woven polypropylene ~0.64..0.78
  float ffBedRough = clamp(0.84 + ffSoilR * 0.14 - wDripR * 0.40, 0.42, 0.96);
  float ffMatRough = 0.64 + ffNoise2(vCloudXZ * 3.8) * 0.14;
  float roughnessFactor = mix(ffMatRough, ffBedRough, wSoilR);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.25, 0.98);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 ffPlanUvN = clamp((vCloudXZ + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
  float wSoilN = smoothstep(0.24, 0.72, texture2D(uMaskMap, ffPlanUvN).r);
  vec3 ffNSoil = texture2D(normalMap, vCloudXZ / 1.15).xyz * 2.0 - 1.0;
  vec3 ffNFab = texture2D(uFabricNor, vCloudXZ / 0.26).xyz * 2.0 - 1.0;
  vec3 mapN = normalize(mix(ffNFab * vec3(0.55, 0.55, 1.0), ffNSoil, wSoilN));
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
#endif
`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  // Soft diffused daylight through double-poly high tunnel skin
  reflectedLight.directDiffuse *= mix(1.0, ffCloudFactor(vCloudXZ), 0.35);`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 5. Urban Rooftop Pedestal Terrace Pavers (`urban-terrace`)
// ---------------------------------------------------------------------------

function createTerracePaverMaterial(): THREE.MeshStandardMaterial {
  const concrete = getPbrTextureSet('concrete', 1, 1);
  const hasPbr = Boolean(concrete.map && concrete.normalMap && concrete.roughnessMap);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concrete.map,
    normalMap: concrete.normalMap,
    normalScale: new THREE.Vector2(0.82, 0.82),
    roughnessMap: concrete.roughnessMap,
    roughness: 0.72,
    metalness: 0.02,
    envMapIntensity: 0.56,
  });

  if (!hasPbr) {
    mat.color.set('#b9b4aa');
    return mat;
  }

  mat.customProgramCacheKey = () => 'ff-enclosed-terrace-paver-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `
  // Architectural 60 × 60 cm pedestal-mounted porcelain/cast-stone rooftop deck pavers
  vec2 ffUvA = vCloudXZ / 1.8;
  vec2 ffUvB = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 3.7 + vec2(0.27, 0.61);
  vec3 ffRaw = mix(texture2D(map, ffUvA).rgb, texture2D(map, ffUvB).rgb, 0.42);
  float ffLum = dot(ffRaw, vec3(0.30, 0.58, 0.12));

  vec2 ffPaverUv = fract(vCloudXZ / 0.60);
  vec2 ffPaverId = floor(vCloudXZ / 0.60);
  float ffEdgeX = min(ffPaverUv.x, 1.0 - ffPaverUv.x);
  float ffEdgeZ = min(ffPaverUv.y, 1.0 - ffPaverUv.y);
  float ffGapX = smoothstep(0.004, 0.022, ffEdgeX);
  float ffGapZ = smoothstep(0.004, 0.022, ffEdgeZ);
  float ffGapMask = ffGapX * ffGapZ;
  // Subtle chamfer highlight lip right along open pedestal slab edges
  float ffBevelLip = (smoothstep(0.018, 0.032, ffEdgeX) * (1.0 - smoothstep(0.032, 0.060, ffEdgeX))
    + smoothstep(0.018, 0.032, ffEdgeZ) * (1.0 - smoothstep(0.032, 0.060, ffEdgeZ))) * 0.06;
  float ffTileTone = 0.85 + ffHash2(ffPaverId) * 0.28;
  vec3 ffSlabTint = mix(vec3(0.94, 0.95, 0.99), vec3(1.05, 1.00, 0.94), ffHash2(ffPaverId + vec2(17.3, 9.1)));
  float ffMineral = 0.94 + ffNoise2(vCloudXZ * 38.0) * 0.12;
  float ffWeather = 0.92 + ffNoise2(vCloudXZ * 1.15 + 4.2) * 0.14;

  vec3 ffStoneBase = vec3(0.45, 0.43, 0.395);
  vec3 ffPaver = mix(ffRaw * 1.18, ffStoneBase * clamp(0.74 + ffLum * 1.38, 0.68, 1.22), 0.72) * ffTileTone * ffSlabTint * ffMineral * ffWeather;
  ffPaver *= (1.0 + ffBevelLip);
  // Dark waterproof EPDM membrane shows inside open pedestal drainage joints
  vec3 ffOut = mix(vec3(0.042, 0.046, 0.050), ffPaver, ffGapMask);
  diffuseColor.rgb *= ffOut;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
  float ffRoughTex = texture2D(roughnessMap, vCloudXZ / 1.8).g;
  float roughnessFactor = clamp(0.58 + ffRoughTex * 0.26, 0.45, 0.86);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.35, 0.95);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 ffN1 = texture2D(normalMap, vCloudXZ / 1.8).xyz * 2.0 - 1.0;
  vec3 mapN = normalize(ffN1);
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
#endif
`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= mix(1.0, ffCloudFactor(vCloudXZ), 0.65);`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// 6. Living-Room Natural White-Oak Hardwood Floor (`houseplant-zone`)
// ---------------------------------------------------------------------------

function createHouseplantFloorMaterial(): THREE.MeshStandardMaterial {
  const cedar = getPbrTextureSet('cedar', 1, 1);
  const hasPbr = Boolean(cedar.map && cedar.normalMap && cedar.roughnessMap);

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: cedar.map,
    normalMap: cedar.normalMap,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughnessMap: cedar.roughnessMap,
    roughness: 0.46,
    metalness: 0.02,
    envMapIntensity: 0.62,
  });

  if (!hasPbr) {
    mat.color.set('#bfa07a');
    return mat;
  }

  mat.customProgramCacheKey = () => 'ff-enclosed-houseplant-oak-v1';
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `${ENCLOSED_VERTEX_PARS}\nvoid main() {`)
      .replace('#include <begin_vertex>', ENCLOSED_VERTEX_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `varying vec3 vWorldTanX;
varying vec3 vWorldTanZ;
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <map_fragment>',
        `
  // Staggered wide-plank satin natural white oak (18 cm wide × 1.15 m length)
  float ffRowId = floor(vCloudXZ.y / 0.18);
  float ffStagger = fract(sin(ffRowId * 78.233) * 43758.5453) * 1.15;
  vec2 ffPlankPos = vec2(vCloudXZ.x + ffStagger, vCloudXZ.y);
  vec2 ffPlankId = vec2(floor(ffPlankPos.x / 1.15), ffRowId);
  vec2 ffPlankUv = vec2(fract(ffPlankPos.x / 1.15), fract(vCloudXZ.y / 0.18));

  float ffSeamX = smoothstep(0.0, 0.008, ffPlankUv.x) * smoothstep(0.0, 0.008, 1.0 - ffPlankUv.x);
  float ffSeamZ = smoothstep(0.0, 0.022, ffPlankUv.y) * smoothstep(0.0, 0.022, 1.0 - ffPlankUv.y);
  float ffSeam = mix(0.60, 1.0, ffSeamX * ffSeamZ);

  vec2 ffWoodUv = vec2(ffPlankPos.x * 0.85 + ffHash2(ffPlankId) * 0.4, ffPlankPos.y * 2.2 + ffRowId * 0.19);
  vec3 ffRawWood = texture2D(map, ffWoodUv).rgb;
  float ffWoodLum = dot(ffRawWood, vec3(0.30, 0.58, 0.12));
  float ffBoardTone = 0.91 + ffHash2(ffPlankId) * 0.18;
  vec3 ffOakTint = vec3(0.68, 0.56, 0.42);
  vec3 ffOut = mix(ffRawWood * vec3(1.15, 1.02, 0.86), ffOakTint * clamp(0.75 + ffWoodLum * 1.25, 0.68, 1.20), 0.62) * ffBoardTone * ffSeam;
  diffuseColor.rgb *= ffOut;
`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
  float ffRoughTex = texture2D(roughnessMap, vec2(vCloudXZ.x * 0.85, vCloudXZ.y * 2.2)).g;
  float roughnessFactor = clamp(0.36 + ffRoughTex * 0.24, 0.28, 0.62);
`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mapN = texture2D(normalMap, vec2(vCloudXZ.x * 0.85, vCloudXZ.y * 2.2)).xyz * 2.0 - 1.0;
  mapN.xy *= normalScale;
  normal = normalize(tbn * normalize(mapN));
#endif
`,
      );
  };
  return mat;
}

// ---------------------------------------------------------------------------
// Public enclosed ground entry point
// ---------------------------------------------------------------------------

/**
 * Build ONE seamless world-space PBR `InstancedMesh` floor covering every cell
 * of an enclosed plan (`batch.count === cols * rows`, 2 triangles per cell).
 */
export function buildPhotorealEnclosedGround(
  plan: PlanState,
  scene: THREE.Scene,
  floorKind: EnclosedFloorKind,
  archetypeId?: ArchetypeId | null,
): GroundBatch[] {
  const cols = Math.max(1, Math.round(plan.widthM / plan.cellM));
  const rows = Math.max(1, Math.round(plan.heightM / plan.cellM));
  const count = cols * rows;
  const cellM = plan.cellM;
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);

  // Crisp 2-triangle flat unit quad at y = 0.001 m (cleanly below shell curbs/plants/highlights)
  const geometry = new THREE.PlaneGeometry(cellM, cellM);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, 0.001, 0);

  const ownedTextures: THREE.DataTexture[] = [];
  let material: THREE.MeshStandardMaterial;

  if (archetypeId === 'urban-terrace') {
    material = createTerracePaverMaterial();
  } else if (archetypeId === 'houseplant-zone') {
    material = createHouseplantFloorMaterial();
  } else if (floorKind === 'floor-greenhouse') {
    material = createGreenhouseFloorMaterial(plan);
  } else if (floorKind === 'floor-concrete') {
    const openMask = buildOpenFloorMask(plan, cols, rows);
    ownedTextures.push(openMask);
    material = createConcreteFloorMaterial(plan, openMask);
  } else if (floorKind === 'floor-mylar') {
    material = createMylarFloorMaterial(plan);
  } else {
    const hoopMask = buildHoophouseMask(plan, cols, rows, archetypeId);
    ownedTextures.push(hoopMask);
    material = createHoophouseFloorMaterial(plan, hoopMask);
  }

  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.name = `PhotorealEnclosedFloor:${floorKind}`;
  mesh.castShadow = false;
  mesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let idx = 0;
  for (let cz = 0; cz < rows; cz++) {
    const wz = cz * cellM + cellM / 2 + offsetZ;
    for (let cx = 0; cx < cols; cx++) {
      const wx = cx * cellM + cellM / 2 + offsetX;
      dummy.position.set(wx, 0, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx++, dummy.matrix);
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  return [
    {
      kind: 'instanced',
      mesh,
      count,
      dispose: () => {
        for (const tex of ownedTextures) tex.dispose();
      },
    },
  ];
}
