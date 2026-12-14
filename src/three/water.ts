/**
 * GPU-animated water surface for pond cells.
 *
 * ONE instanced GPU shader mesh for all pond cells (1 draw call, 0 ms CPU/frame):
 * - Animated multi-wave ripples & shimmering caustics
 * - Physically motivated Fresnel sky reflection tracking live time-of-day sky
 * - HDR sun specular glints (catch selective UnrealBloom at golden hour)
 * - Neighbor-aware shoreline foam only along exposed outer pond edges
 */
import * as THREE from 'three';
import type { PlanState } from '@/types';
import type { SkyState } from '@/three/sky';
import { parseKey } from '@/lib/plan';

export interface WaterPlane {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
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
    worldPos.y += waveNorm * uWaveAmp;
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
  uniform float uSunIntensity;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;
  varying vec4 vEdgeMask;

  float wHash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float wNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
      mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  void main() {
    vec2 p = vWorldPos.xz;

    // 4-octave analytic capillary ripple slope field (non-commensurate directions)
    float ph1 = dot(p, vec2(5.4, 2.1)) + uTime * 1.45;
    float ph2 = dot(p, vec2(-4.2, 6.8)) - uTime * 1.85;
    float ph3 = dot(p, vec2(11.6, -9.4)) + uTime * 2.55;
    float ph4 = dot(p, vec2(-17.8, -14.2)) - uTime * 3.30;

    vec2 grad =
      vec2(5.4, 2.1) * (cos(ph1) * 0.0115) +
      vec2(-4.2, 6.8) * (cos(ph2) * 0.0085) +
      vec2(11.6, -9.4) * (cos(ph3) * 0.0042) +
      vec2(-17.8, -14.2) * (cos(ph4) * 0.0022);

    vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    float sunVis = smoothstep(0.02, 0.24, L.y);
    float dayPower = max(uSunIntensity, 0.08);

    // Soft organic shoreline proximity along exposed outer pond banks
    float edgeNoise = (wNoise(p * 4.5 + vec2(uTime * 0.15, -uTime * 0.12)) - 0.5) * 0.08;
    float edgeL = vEdgeMask.x * (1.0 - smoothstep(0.0, 0.24 + edgeNoise, vUv.x));
    float edgeR = vEdgeMask.y * (1.0 - smoothstep(0.0, 0.24 - edgeNoise, 1.0 - vUv.x));
    float edgeB = vEdgeMask.z * (1.0 - smoothstep(0.0, 0.24 + edgeNoise, vUv.y));
    float edgeT = vEdgeMask.w * (1.0 - smoothstep(0.0, 0.24 - edgeNoise, 1.0 - vUv.y));
    float shore = clamp(max(max(edgeL, edgeR), max(edgeB, edgeT)), 0.0, 1.0);

    // Beer-Lambert shallow garden-pond absorption (clear olive-teal rim -> rich reflective cerulean-teal center)
    float depth01 = clamp(1.0 - shore * 0.85, 0.0, 1.0);
    vec3 shallowTint = vec3(0.09, 0.22, 0.18);
    vec3 deepTint = vec3(0.035, 0.145, 0.195);
    vec3 waterBody = mix(shallowTint, deepTint, smoothstep(0.05, 0.95, depth01));

    // Delicate refracted underwater caustic filaments dancing on the pebble basin
    float cA = sin(p.x * 13.5 + p.y * 8.2 + uTime * 1.9);
    float cB = cos(p.x * 9.8 - p.y * 14.1 - uTime * 1.6);
    float caustic = pow(clamp(0.5 + 0.5 * cA * cB, 0.0, 1.0), 4.0);
    waterBody *= (0.35 + 0.72 * clamp(dayPower * 0.55, 0.18, 1.15));
    waterBody += uSunColor * vec3(0.55, 0.82, 0.72) * caustic * 0.12 * sunVis * clamp(uSunIntensity * 0.5, 0.0, 1.0);

    // Physically-motivated Schlick Fresnel boosted mildly for clear sky mirror readability from high angles
    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.10 + 0.90 * pow(1.0 - cosTheta, 4.2);

    // Reflected sky zenith-to-horizon gradient + drifting soft clouds
    vec3 R = reflect(-V, N);
    float refElev = clamp(R.y, 0.0, 1.0);
    vec3 zenithRef = uSkyColor * vec3(0.46, 0.68, 1.06);
    vec3 skyRef = mix(uSkyColor * 0.96, zenithRef, pow(refElev, 0.58));
    vec2 cloudUv = (R.xz / (refElev + 0.28)) * 0.65 + vec2(uTime * 0.018, uTime * 0.009);
    float cloudMask = smoothstep(0.48, 0.78, wNoise(cloudUv) * 0.65 + wNoise(cloudUv * 2.2 + 3.1) * 0.35);
    vec3 cloudCol = mix(uSkyColor * 1.12, vec3(1.0, 0.98, 0.94), sunVis * 0.72);
    skyRef = mix(skyRef, cloudCol, cloudMask * 0.34 * smoothstep(0.06, 0.35, refElev));

    // Blend clear water transmission with Fresnel sky mirror
    vec3 col = mix(waterBody, skyRef, clamp(fresnel * 0.92 + 0.05, 0.0, 0.94));

    // Refined dual-lobe GGX-like sun specular glints on capillary crests
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    float specSharp = pow(ndh, 280.0) * 1.95;
    float specBroad = pow(ndh, 36.0) * 0.16;
    col += uSunColor * (specSharp + specBroad) * max(uSunIntensity, 0.0) * sunVis;

    // Subtle organic bank contact shadow & capillary meniscus (no bright cartoon foam)
    float bankShadow = smoothstep(0.32, 0.98, shore);
    col *= (1.0 - bankShadow * 0.42);
    float meniscus = smoothstep(0.74, 0.92, shore) * (1.0 - smoothstep(0.92, 1.0, shore));
    col += uSkyColor * meniscus * 0.10 * (0.35 + 0.65 * sunVis);

    // Clearer overhead so recessed river pebbles show through; opaque reflective at grazing angles
    float alpha = clamp(0.48 + depth01 * 0.14 + fresnel * 0.38 - shore * 0.10, 0.36, 0.93);
    gl_FragColor = vec4(col, alpha);
  }
`;

/** Create ONE instanced animated water layer covering all pond cells. */
export function buildWaterPlanes(plan: PlanState, scene: THREE.Scene): WaterPlane[] {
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

  // Per-instance shore mask: [left(-X), right(+X), south(+Z/uv.y=0), north(-Z/uv.y=1)]
  const edgeData = new Float32Array(coords.length * 4);
  for (let i = 0; i < coords.length; i++) {
    const [cx, cz] = coords[i]!;
    const o = i * 4;
    edgeData[o + 0] = waterSet.has(`${cx - 1},${cz}`) ? 0 : 1;
    edgeData[o + 1] = waterSet.has(`${cx + 1},${cz}`) ? 0 : 1;
    // After rotateX(-PI/2): local y=+0.5 (uv.y=1) maps to -Z (cz-1), local y=-0.5 (uv.y=0) maps to +Z (cz+1)
    edgeData[o + 2] = waterSet.has(`${cx},${cz + 1}`) ? 0 : 1;
    edgeData[o + 3] = waterSet.has(`${cx},${cz - 1}`) ? 0 : 1;
  }
  geo.setAttribute('aEdgeMask', new THREE.InstancedBufferAttribute(edgeData, 4));

  const { baseY, maxWaveAmp } = waterSurfaceLayout(plan.cellM);
  const mat = new THREE.ShaderMaterial({
    vertexShader: waterVertexShader,
    fragmentShader: waterFragmentShader,
    uniforms: {
      uTime: { value: 0 },
      uWaveAmp: { value: maxWaveAmp },
      uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
      uSunColor: { value: new THREE.Color('#fff8e3') },
      uSkyColor: { value: new THREE.Color('#8bc4f2') },
      uSunIntensity: { value: 1.2 },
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
  return [{ mesh, material: mat }];
}

/** Update GPU wave & live sky-reflection uniforms — zero CPU vertex mutation, zero allocations. */
export function updateWaterPlanes(planes: WaterPlane[], time: number, sky?: SkyState): void {
  for (const plane of planes) {
    const u = plane.material.uniforms;
    u.uTime!.value = time;
    if (sky) {
      (u.uSunDir!.value as THREE.Vector3).copy(sky.sunDirection);
      (u.uSunColor!.value as THREE.Color).copy(sky.sunColor);
      (u.uSkyColor!.value as THREE.Color).copy(sky.horizonColor);
      u.uSunIntensity!.value = sky.sunIntensity;
    }
  }
}

export function disposeWaterPlanes(planes: WaterPlane[]): void {
  for (const plane of planes) {
    plane.mesh.removeFromParent();
    plane.mesh.geometry.dispose();
    plane.material.dispose();
    plane.mesh.dispose();
  }
}
