/**
 * GPU-animated water surface for pond cells with coupled weather optics.
 *
 * ONE instanced GPU shader mesh for all pond cells (1 draw call, 0 ms CPU/frame):
 * - Animated multi-wave ripples & wind-driven chop coupled to `WORLD_SHADER_UNIFORMS.uWindVec`
 * - Concentric raindrop impact ripple rings coupled to `uRainRate`
 * - Physically motivated Schlick Fresnel sky reflection tracking live weather sky,
 *   overcast cloud deck, and transient thunderstorm lightning flashes
 * - Frosted translucent winter pond-ice crust transition (`uPondIce`) with shoreline snow
 * - Preserves `waterSurfaceLayout(cellM)` exact math (pinned by `voxelOptimize.test.ts`).
 */
import * as THREE from 'three';
import type { ArchetypeId, PlanState } from '@/types';
import type { SkyState } from '@/three/sky';
import { parseKey, planCols, planRows } from '@/lib/plan';
import { WORLD_SHADER_UNIFORMS } from '@/three/materials';
import { WEATHER_RIPPLE_SPARKLE_GLSL, WEATHER_SNOW_FIELD_GLSL } from '@/three/weatherSurface';

export interface WaterPlane {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
  ownedTextures?: THREE.Texture[];
}

const WATER_SLUGS = new Set(['pond']);
/** Opaque pond voxel body top sits at 0.35 * cellM (glints at 0.355 * cellM);
 * surrounding grass sits at 0.45 * cellM. Keep the lowest wave trough at
 * 0.36 * cellM and the highest crest below 0.41 * cellM for every cell size. */
const WATER_TROUGH_CLEARANCE_RATIO = 0.36;
const MAX_WAVE_AMP_M = 0.007;
const MAX_WAVE_AMP_CELL_RATIO = 0.025;

export function waterSurfaceLayout(cellM: number): { baseY: number; maxWaveAmp: number } {
  const maxWaveAmp = Math.min(MAX_WAVE_AMP_M, cellM * MAX_WAVE_AMP_CELL_RATIO);
  return {
    baseY: cellM * WATER_TROUGH_CLEARANCE_RATIO + maxWaveAmp,
    maxWaveAmp,
  };
}

const waterVertexShader = /* glsl */ `
  attribute vec4 aEdgeMask;
  uniform float uTime;
  uniform float uWaveAmp;
  uniform float uPondIce;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;
  varying vec4 vEdgeMask;

  void main() {
    vUv = uv;
    vEdgeMask = aEdgeMask;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
    float w1 = sin(worldPos.x * 5.2 + uTime * 1.45) * cos(worldPos.z * 4.6 + uTime * 1.15);
    float w2 = sin((worldPos.x - worldPos.z) * 7.8 - uTime * 2.0) * 0.48;
    float waveNorm = (w1 + w2) / 1.48;
    worldPos.y += waveNorm * uWaveAmp * (1.0 - uPondIce * 0.92);
    vWave = waveNorm;
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyColor;
  uniform vec3 uSkyTopColor;
  uniform float uSunIntensity;
  uniform vec2 uWindVec;
  uniform vec2 uCloudOffset;
  uniform float uRainRate;
  uniform float uPondIce;
  uniform float uSnowCoverage;
  uniform vec3 uCloudCover3;
  uniform float uLightningFlash;
  uniform float uFogDensity;
  uniform sampler2D uPondSdf;
  uniform vec2 uPlanSize;
  uniform float uAquaPond;
  uniform float uHasAerator;
  uniform vec2 uAeratorPos;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;
  varying vec4 vEdgeMask;

  ${WEATHER_SNOW_FIELD_GLSL}
  ${WEATHER_RIPPLE_SPARKLE_GLSL}

  // Animated cellular Voronoi caustic network (organic web filaments, zero sin*cos checkerboard)
  float ffVoronoiCaustic(vec2 p, float t) {
    vec2 n = floor(p);
    vec2 f = fract(p);
    float d1 = 8.0;
    float d2 = 8.0;
    for (int j = -1; j <= 1; j++) {
      for (int i = -1; i <= 1; i++) {
        vec2 g = vec2(float(i), float(j));
        vec2 rnd = ffWHash22(n + g);
        vec2 pt = g + 0.5 + 0.42 * sin(t * (0.9 + 0.5 * rnd.x) + rnd * 6.2831853) - f;
        float d = length(pt);
        if (d < d1) {
          d2 = d1;
          d1 = d;
        } else if (d < d2) {
          d2 = d;
        }
      }
    }
    return pow(clamp(1.0 - (d2 - d1) * 1.45, 0.0, 1.0), 3.4);
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float windSpeed = length(uWindVec);
    vec2 windDir = windSpeed > 0.05 ? uWindVec / windSpeed : vec2(0.84, 0.54);
    float chop = clamp(0.85 + windSpeed * 0.14, 0.85, 2.2) * (1.0 - uPondIce * 0.92);

    // 4-octave wind-oriented analytic capillary ripple slope field
    vec2 wPerp = vec2(-windDir.y, windDir.x);
    float ph1 = dot(p, windDir * 5.4 + wPerp * 1.8) - uTime * (1.45 + windSpeed * 0.18);
    float ph2 = dot(p, -windDir * 3.8 + wPerp * 6.4) - uTime * (1.85 + windSpeed * 0.14);
    float ph3 = dot(p, windDir * 11.2 - wPerp * 8.6) - uTime * 2.55;
    float ph4 = dot(p, -windDir * 16.4 - wPerp * 13.8) + uTime * 3.30;

    vec2 grad = (
      (windDir * 5.4 + wPerp * 1.8) * (cos(ph1) * 0.0110) +
      (-windDir * 3.8 + wPerp * 6.4) * (cos(ph2) * 0.0082) +
      (windDir * 11.2 - wPerp * 8.6) * (cos(ph3) * 0.0040) +
      (-windDir * 16.4 - wPerp * 13.8) * (cos(ph4) * 0.0020)
    ) * chop;

    // Coupled raindrop impact ripples directly on the open water surface
    vec2 ringGrad = vec2(0.0);
    if (uRainRate > 0.01 && uPondIce < 0.85) {
      ringGrad = ffRainRippleGrad(p, uTime, uRainRate) * (1.0 - uPondIce);
      grad += ringGrad * 1.65;
    }

    vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    float sunVis = smoothstep(0.02, 0.24, L.y);
    float dayPower = max(uSunIntensity, 0.08);
    float cloudCov = clamp(max(uCloudCover3.x, uCloudCover3.y * 0.75), 0.0, 1.0);

    // Smooth organic per-pond SDF/depth lookup (replaces boxy 25 cm per-cell border bands!)
    vec2 sdfUv = clamp((p + uPlanSize * 0.5) / max(uPlanSize, vec2(0.01)), 0.0, 1.0);
    float sdfNorm = texture2D(uPondSdf, sdfUv).r;
    float edgeWobble = (ffWNoise2(p * 3.8 + vec2(1.7, -2.9)) - 0.5) * 0.14;
    float depth01 = clamp(smoothstep(0.0, 0.92, sdfNorm + edgeWobble), 0.0, 1.0);
    float shore = 1.0 - depth01;

    // Beer-Lambert shallow emerald-olive -> deep garden-pond teal absorption
    // Commercial aquaculture ponds carry richer phytoplankton chlorophyll turbidity (deep slate-emerald)
    vec3 shallowTint = mix(vec3(0.055, 0.195, 0.145), vec3(0.036, 0.165, 0.108), uAquaPond);
    vec3 deepTint = mix(vec3(0.016, 0.095, 0.140), vec3(0.010, 0.068, 0.062), uAquaPond);
    vec3 waterBody = mix(shallowTint, deepTint, smoothstep(0.08, 0.92, depth01));

    // Dual-layer refracted Voronoi caustics glowing in sunlit shallow margins (subdued in turbid aqua ponds)
    vec2 cUv = p * 2.9 + grad * 0.45;
    float causticA = ffVoronoiCaustic(cUv, uTime * 0.85);
    float causticB = ffVoronoiCaustic(cUv * 1.45 + vec2(3.7, -2.1), -uTime * 0.65);
    float caustic = min(1.0, causticA * 0.68 + causticB * 0.52);
    float shallowGlow = smoothstep(0.0, 0.22, depth01) * (1.0 - smoothstep(0.55, 1.0, depth01) * 0.55);
    // Keep water body richly luminous under overcast sky light while darkening properly at night
    float dayAmbientKeep = smoothstep(-0.08, 0.14, L.y);
    float bodyLight = max(dayAmbientKeep * 0.56, 0.36 + 0.70 * clamp(dayPower * 0.48, 0.18, 1.12));
    waterBody *= bodyLight * mix(1.0, 0.88, cloudCov * uAquaPond);
    waterBody += uSunColor * vec3(0.58, 0.88, 0.76) * caustic * shallowGlow * mix(0.20, 0.06, uAquaPond) * sunVis * (1.0 - cloudCov * 0.82) * (1.0 - uPondIce);

    // Subtle concentric paddlewheel aeration current plume anchored to placed aerator
    if (uAquaPond > 0.5 && uHasAerator > 0.5 && uPondIce < 0.5) {
      float aeroDist = length((p - uAeratorPos) * vec2(0.8, 1.25));
      float aeroWave = sin(aeroDist * 10.5 - uTime * 4.4) * 0.5 + 0.5;
      float aeroPlume = exp(-aeroDist * 0.62) * smoothstep(0.45, 0.92, aeroWave) * (1.0 - uPondIce);
      waterBody = mix(waterBody, vec3(0.68, 0.80, 0.74) * (0.45 + 0.55 * sunVis), aeroPlume * 0.24);
    }

    // Physical dielectric water Schlick Fresnel (F0 = 0.02 — crystal clear when viewed from above!)
    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);

    // Directional golden-hour horizon warmth matching sky.ts under-cloud amber belt
    vec2 viewXZ = vWorldPos.xz - cameraPosition.xz;
    vec2 vDirH = length(viewXZ) > 1e-4 ? normalize(viewXZ) : vec2(0.0, -1.0);
    vec2 sunDirH = length(L.xz) > 1e-4 ? normalize(L.xz) : vec2(1.0, 0.0);
    float sunAzAlign = pow(max(dot(vDirH, sunDirH), 0.0), 2.0);
    float twilEnv = smoothstep(-0.12, 0.03, L.y) * (1.0 - smoothstep(0.12, 0.48, L.y));
    vec3 horizonGlow = mix(uSkyColor, mix(uSunColor, vec3(1.0, 0.60, 0.34), 0.42), twilEnv * (0.20 + 0.46 * sunAzAlign) * (1.0 - cloudCov * 0.42));

    // Live zenith-to-horizon reflection synced with clouds.ts uCloudOffset,
    // calmed under heavy overcast so water reads deep slate-blue/emerald instead of pale grey.
    vec3 R = reflect(-V, N);
    float refElev = clamp(R.y, 0.0, 1.0);
    vec3 skyRef = mix(horizonGlow, uSkyTopColor, pow(refElev, 0.52));
    vec2 cloudUv = (R.xz / (refElev + 0.26)) * 0.82 + uCloudOffset * 0.62;
    float cloudMask = smoothstep(mix(0.68, 0.26, cloudCov), mix(0.88, 0.58, cloudCov), ffWNoise2(cloudUv) * 0.65 + ffWNoise2(cloudUv * 2.15 + 3.1) * 0.35);
    vec3 cloudCol = mix(horizonGlow * 0.96, vec3(0.92, 0.93, 0.92), sunVis * (1.0 - cloudCov * 0.72) * 0.72);
    skyRef = mix(skyRef, cloudCol, cloudMask * (0.24 + 0.36 * cloudCov) * smoothstep(0.05, 0.32, refElev));
    // Cool overcast slate tint on aquaculture pond sky reflections preserves depth contrast
    skyRef *= mix(vec3(1.0), mix(vec3(0.64), vec3(0.56, 0.66, 0.74), uAquaPond), cloudCov);
    skyRef += vec3(0.75, 0.86, 1.15) * uLightningFlash * 0.65;

    float maxRefl = mix(0.86, 0.50, cloudCov);
    float aquaRefl = mix(0.32, 0.42, cloudCov);
    float reflAmt = clamp(mix(fresnel * 0.78, fresnel * aquaRefl, uAquaPond), 0.02, maxRefl);
    vec3 col = mix(waterBody, skyRef, reflAmt);

    // Energy-conserving GGX solar microfacet sparkle (attenuated by overcast clouds)
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float ndl = max(dot(N, L), 0.0);
    float rough = mix(0.048, 0.30, uPondIce);
    float a = rough * rough;
    float a2 = a * a;
    float denom = ndh * ndh * (a2 - 1.0) + 1.0;
    float ggxD = a2 / max(1e-5, 3.14159265 * denom * denom);
    float specAmt = min(4.2, ggxD * 0.026 * ndl);
    col += skyRef * min(0.24, length(ringGrad) * 1.1) * (1.0 - uPondIce);
    col += uSunColor * specAmt * max(uSunIntensity * 0.35, 0.0) * sunVis * (1.0 - cloudCov * 0.82);

    // Organic translucent winter pond-ice sheet feathered away from banks (zero stark white square bezel!)
    if (uPondIce > 0.01) {
      float iceNoise = ffWFbm3(p * 2.2 + vec2(3.1, -5.2));
      float icePatch = ffWFbm3(p * 0.85 - vec2(1.7, 2.4));
      float crack = 1.0 - smoothstep(0.005, 0.032, abs(ffWNoise2(p * 1.8 + iceNoise * 0.45) - 0.5));
      float edgeFeather = smoothstep(0.0, 0.24, depth01);
      float iceMask = clamp(uPondIce * (0.38 + 0.46 * icePatch + 0.22 * iceNoise) * (0.48 + 0.52 * edgeFeather), 0.0, 0.92);
      vec3 clearIceCol = vec3(0.28, 0.41, 0.47);
      vec3 frostIceCol = vec3(0.60, 0.70, 0.78);
      float snowDust = smoothstep(0.08, 0.55, uSnowCoverage) * smoothstep(0.32, 0.76, icePatch) * edgeFeather;
      vec3 iceCol = mix(clearIceCol, frostIceCol, clamp(iceNoise * 0.65 + (1.0 - crack) * 0.22, 0.0, 1.0));
      iceCol = mix(iceCol, vec3(0.84, 0.89, 0.94), snowDust * 0.68);
      iceCol *= (0.48 + 0.58 * clamp(dayPower * 0.46, 0.26, 1.0));
      col = mix(col, iceCol, iceMask * (0.72 - 0.20 * crack));
    }

    // Soft organic wet bank contact shadow & gentle capillary meniscus
    float bankShadow = smoothstep(0.48, 0.99, shore);
    col *= (1.0 - bankShadow * 0.42);
    float meniscus = smoothstep(0.82, 0.92, shore) * (1.0 - smoothstep(0.92, 1.0, shore));
    col += uSkyColor * meniscus * 0.03 * (0.35 + 0.65 * sunVis) * (1.0 - uPondIce * 0.85);

    // Blend cleanly with scene exponential aerial fog matched to golden-hour horizon warmth
    if (uFogDensity > 0.0001) {
      float dist = length(cameraPosition - vWorldPos);
      float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
      col = mix(col, horizonGlow, clamp(fogFactor, 0.0, 1.0));
    }

    // Steep-angle alpha 0.24..0.52 reveals submerged river cobbles on ornamental ponds;
    // rich chlorophyll-turbid opacity (0.78..0.96) keeps aquaculture ponds deep emerald-teal.
    float baseAlpha = mix(0.24 + depth01 * 0.28, 0.78 + depth01 * 0.14, uAquaPond);
    float alpha = clamp(baseAlpha + fresnel * 0.42 + uPondIce * 0.24 * smoothstep(0.0, 0.20, depth01), 0.22, 0.96);
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Build a smooth bilinear-sampled 2D pond SDF/depth DataTexture (Node-safe). */
function buildPondSdfTexture(plan: PlanState, waterSet: Set<string>): THREE.DataTexture {
  const cols = Math.max(1, planCols(plan));
  const rows = Math.max(1, planRows(plan));
  const total = cols * rows;
  const BIG = 999;
  const dist = new Float32Array(total);
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      const idx = z * cols + x;
      dist[idx] = waterSet.has(`${x},${z}`) ? BIG : 0;
    }
  }
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      const idx = z * cols + x;
      let v = dist[idx]!;
      if (x > 0) v = Math.min(v, dist[idx - 1]! + 1);
      if (z > 0) v = Math.min(v, dist[idx - cols]! + 1);
      if (x > 0 && z > 0) v = Math.min(v, dist[idx - cols - 1]! + 1.414);
      if (x + 1 < cols && z > 0) v = Math.min(v, dist[idx - cols + 1]! + 1.414);
      dist[idx] = v;
    }
  }
  for (let z = rows - 1; z >= 0; z--) {
    for (let x = cols - 1; x >= 0; x--) {
      const idx = z * cols + x;
      let v = dist[idx]!;
      if (x + 1 < cols) v = Math.min(v, dist[idx + 1]! + 1);
      if (z + 1 < rows) v = Math.min(v, dist[idx + cols]! + 1);
      if (x + 1 < cols && z + 1 < rows) v = Math.min(v, dist[idx + cols + 1]! + 1.414);
      if (x > 0 && z + 1 < rows) v = Math.min(v, dist[idx + cols - 1]! + 1.414);
      dist[idx] = v;
    }
  }

  const bytes = new Uint8Array(total * 4);
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      const idx = z * cols + x;
      const edgeMargin = Math.min(x + 1, z + 1, cols - x, rows - z);
      const d = waterSet.has(`${x},${z}`) ? Math.max(0, Math.min(dist[idx]!, edgeMargin) - 0.35) : 0;
      const v = Math.round(Math.max(0, Math.min(1, d / 2.2)) * 255);
      const o = idx * 4;
      bytes[o + 0] = v;
      bytes[o + 1] = v;
      bytes[o + 2] = v;
      bytes[o + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(bytes, cols, rows, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Create ONE instanced animated water layer covering all pond cells. */
export function buildWaterPlanes(
  plan: PlanState,
  scene: THREE.Scene,
  archetypeId?: ArchetypeId | null,
  aeratorPosXZ?: readonly [number, number] | null,
): WaterPlane[] {
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const coords: Array<[number, number]> = [];
  const waterSet = new Set<string>();

  for (const [key, slug] of Object.entries(plan.ground)) {
    if (!WATER_SLUGS.has(slug)) continue;
    waterSet.add(key);
    coords.push(parseKey(key));
  }
  if (coords.length === 0) return [];

  const geo = new THREE.PlaneGeometry(plan.cellM * 1.003, plan.cellM * 1.003, 3, 3);
  geo.rotateX(-Math.PI / 2);

  const edgeData = new Float32Array(coords.length * 4);
  for (let i = 0; i < coords.length; i++) {
    const [cx, cz] = coords[i]!;
    const o = i * 4;
    edgeData[o + 0] = waterSet.has(`${cx - 1},${cz}`) ? 0 : 1;
    edgeData[o + 1] = waterSet.has(`${cx + 1},${cz}`) ? 0 : 1;
    edgeData[o + 2] = waterSet.has(`${cx},${cz + 1}`) ? 0 : 1;
    edgeData[o + 3] = waterSet.has(`${cx},${cz - 1}`) ? 0 : 1;
  }
  geo.setAttribute('aEdgeMask', new THREE.InstancedBufferAttribute(edgeData, 4));

  const { baseY, maxWaveAmp } = waterSurfaceLayout(plan.cellM);
  const sdfTex = buildPondSdfTexture(plan, waterSet);
  const mat = new THREE.ShaderMaterial({
    vertexShader: waterVertexShader,
    fragmentShader: waterFragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uWaveAmp: { value: maxWaveAmp },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      uSunColor: { value: new THREE.Color('#fff8e3') },
      uSkyColor: { value: new THREE.Color('#c6e2fa') },
      uSkyTopColor: { value: new THREE.Color('#3c7fd8') },
      uSunIntensity: { value: 1.2 },
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uCloudOffset: WORLD_SHADER_UNIFORMS.uCloudOffset,
      uRainRate: WORLD_SHADER_UNIFORMS.uRainRate,
      uPondIce: WORLD_SHADER_UNIFORMS.uPondIce,
      uSnowCoverage: WORLD_SHADER_UNIFORMS.uSnowCoverage,
      uCloudCover3: WORLD_SHADER_UNIFORMS.uCloudCover3,
      uLightningFlash: WORLD_SHADER_UNIFORMS.uLightningFlash,
      uFogDensity: { value: 0.0014 },
      uPondSdf: { value: sdfTex },
      uPlanSize: { value: new THREE.Vector2(plan.widthM, plan.heightM) },
      uAquaPond: { value: archetypeId === 'aquaculture-pond' ? 1.0 : 0.0 },
      uHasAerator: { value: aeratorPosXZ ? 1.0 : 0.0 },
      uAeratorPos: { value: new THREE.Vector2(aeratorPosXZ?.[0] ?? 0, aeratorPosXZ?.[1] ?? 0) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, coords.length);
  mesh.name = 'Water';
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < coords.length; i++) {
    const [cellX, cellY] = coords[i]!;
    const x = cellX * plan.cellM + plan.cellM / 2 + offsetX;
    const z = cellY * plan.cellM + plan.cellM / 2 + offsetZ;
    dummy.position.set(x, baseY, z);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  scene.add(mesh);
  return [{ mesh, material: mat, ownedTextures: [sdfTex] }];
}

/** Update GPU wave & live sky-reflection uniforms — zero CPU vertex mutation, zero allocations. */
export function updateWaterPlanes(planes: WaterPlane[], time: number, sky?: SkyState, fogDensity = 0): void {
  for (const plane of planes) {
    const u = plane.material.uniforms;
    u.uTime!.value = time;
    if (sky) {
      (u.uSunDir!.value as THREE.Vector3).copy(sky.sunDirection);
      (u.uSunColor!.value as THREE.Color).copy(sky.sunColor);
      (u.uSkyColor!.value as THREE.Color).copy(sky.horizonColor);
      (u.uSkyTopColor!.value as THREE.Color).copy(sky.hemiSkyColor);
      u.uSunIntensity!.value = sky.sunIntensity;
    }
    if (u.uFogDensity) u.uFogDensity.value = fogDensity;
  }
}

export function disposeWaterPlanes(planes: WaterPlane[]): void {
  for (const plane of planes) {
    plane.mesh.removeFromParent();
    plane.mesh.geometry.dispose();
    plane.material.dispose();
    if (plane.ownedTextures) {
      for (const tex of plane.ownedTextures) tex.dispose();
    }
    plane.mesh.dispose();
  }
}
