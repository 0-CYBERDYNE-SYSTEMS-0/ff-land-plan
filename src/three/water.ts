/**
 * GPU-animated water surface for pond cells.
 *
 * Replaces per-cell CPU-mutated meshes (`computeVertexNormals()` every frame)
 * with ONE instanced GPU shader mesh: 1 draw call for any number of pond cells,
 * 0.00 ms CPU per frame, with gentle animated ripples and sun glint shimmer.
 */
import * as THREE from 'three';
import type { PlanState } from '@/types';
import { parseKey } from '@/lib/plan';

export interface WaterPlane {
  mesh: THREE.InstancedMesh;
  material: THREE.ShaderMaterial;
}

const WATER_SLUGS = new Set(['pond']);

const waterVertexShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;

  void main() {
    vUv = uv;
    vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
    float w1 = sin(worldPos.x * 5.0 + uTime * 1.4) * cos(worldPos.z * 4.5 + uTime * 1.1);
    float w2 = sin((worldPos.x - worldPos.z) * 7.5 - uTime * 1.9) * 0.5;
    float wave = (w1 + w2) * 0.012;
    worldPos.y += wave;
    vWave = wave;
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const waterFragmentShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;

  void main() {
    // Layered stylized voxel-water shimmer: deeper center, brighter ripple crests
    vec3 deep = vec3(0.18, 0.45, 0.72);
    vec3 shallow = vec3(0.38, 0.70, 0.90);
    float crest = smoothstep(-0.012, 0.015, vWave);
    vec3 col = mix(deep, shallow, crest * 0.75 + 0.15);

    // Subtle crisp sparkle band moving diagonally across pond cells
    float glint = sin(vWorldPos.x * 11.0 + vWorldPos.z * 9.0 + uTime * 2.2);
    float sparkle = smoothstep(0.92, 0.99, glint) * 0.35;
    col += vec3(sparkle);

    gl_FragColor = vec4(col, 0.56);
  }
`;

/** Create ONE instanced animated water layer covering all pond cells. */
export function buildWaterPlanes(plan: PlanState, scene: THREE.Scene): WaterPlane[] {
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const coords: Array<[number, number]> = [];

  for (const [key, slug] of Object.entries(plan.ground)) {
    if (!WATER_SLUGS.has(slug)) continue;
    coords.push(parseKey(key));
  }
  if (coords.length === 0) return [];

  const geo = new THREE.PlaneGeometry(plan.cellM * 0.96, plan.cellM * 0.96, 3, 3);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    vertexShader: waterVertexShader,
    fragmentShader: waterFragmentShader,
    uniforms: {
      uTime: { value: 0 },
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
    dummy.position.set(x, plan.cellM * 0.36, z);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;

  scene.add(mesh);
  return [{ mesh, material: mat }];
}

/** Update GPU wave uniform — zero CPU vertex mutation, zero allocations. */
export function updateWaterPlanes(planes: WaterPlane[], time: number): void {
  for (const plane of planes) {
    plane.material.uniforms.uTime!.value = time;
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
