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

  void main() {
    // Perturbed normal from analytic ripple slope for crisp specular & Fresnel
    float gx = cos(vWorldPos.x * 5.2 + uTime * 1.45) * 0.09 + cos((vWorldPos.x - vWorldPos.z) * 7.8 - uTime * 2.0) * 0.06;
    float gz = -sin(vWorldPos.z * 4.6 + uTime * 1.15) * 0.08 - cos((vWorldPos.x - vWorldPos.z) * 7.8 - uTime * 2.0) * 0.06;
    vec3 N = normalize(vec3(-gx, 1.0, -gz));
    vec3 V = normalize(cameraPosition - vWorldPos);

    // Rich teal-blue pond depth + subtle caustic ripple brightness
    vec3 deep = vec3(0.08, 0.30, 0.50);
    vec3 shallow = vec3(0.18, 0.56, 0.72);
    float crest = smoothstep(-0.75, 0.85, vWave);
    float caustic = pow(0.5 + 0.5 * sin(vWorldPos.x * 13.0 + uTime * 1.8) * cos(vWorldPos.z * 11.5 - uTime * 1.5), 3.0);
    vec3 waterCol = mix(deep, shallow, crest * 0.65 + 0.20) + vec3(0.06, 0.14, 0.16) * caustic;

    // Fresnel sky mirror reflection
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.2);
    vec3 col = mix(waterCol, uSkyColor * 0.95, clamp(fresnel * 0.78 + 0.08, 0.0, 0.85));

    // HDR sun specular glint (peaks >1.0 trigger delicate UnrealBloom sparkles)
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 96.0) * max(uSunIntensity, 0.0) * smoothstep(0.02, 0.25, L.y);
    float microGlint = smoothstep(0.93, 0.995, sin(vWorldPos.x * 14.0 + vWorldPos.z * 11.0 + uTime * 2.4)) * max(uSunIntensity, 0.0) * 0.55;
    col += uSunColor * (spec * 1.85 + microGlint);

    // Soft animated shoreline foam ONLY along exposed outer pond borders
    float wobble = sin(vWorldPos.x * 9.0 + vWorldPos.z * 9.0 + uTime * 2.1) * 0.035;
    float edgeL = vEdgeMask.x * (1.0 - smoothstep(0.0, 0.17 + wobble, vUv.x));
    float edgeR = vEdgeMask.y * (1.0 - smoothstep(0.0, 0.17 - wobble, 1.0 - vUv.x));
    float edgeB = vEdgeMask.z * (1.0 - smoothstep(0.0, 0.17 + wobble, vUv.y));
    float edgeT = vEdgeMask.w * (1.0 - smoothstep(0.0, 0.17 - wobble, 1.0 - vUv.y));
    float foam = clamp(max(max(edgeL, edgeR), max(edgeB, edgeT)), 0.0, 1.0);
    col = mix(col, vec3(0.82, 0.93, 0.98) * (0.45 + 0.55 * max(uSunIntensity, 0.2)), foam * 0.65);

    float alpha = clamp(0.68 + fresnel * 0.24 + foam * 0.22, 0.68, 0.96);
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

  const geo = new THREE.PlaneGeometry(plan.cellM * 0.99, plan.cellM * 0.99, 3, 3);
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
