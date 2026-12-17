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
import type { PlanState } from '@/types';
import type { SkyState } from '@/three/sky';
import { parseKey } from '@/lib/plan';
import { WORLD_SHADER_UNIFORMS } from '@/three/materials';
import { WEATHER_RIPPLE_SPARKLE_GLSL, WEATHER_SNOW_FIELD_GLSL } from '@/three/weatherSurface';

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
  uniform float uSunIntensity;
  uniform vec2 uWindVec;
  uniform float uRainRate;
  uniform float uPondIce;
  uniform float uSnowCoverage;
  uniform vec3 uCloudCover3;
  uniform float uLightningFlash;
  varying vec2 vUv;
  varying float vWave;
  varying vec3 vWorldPos;
  varying vec4 vEdgeMask;

  ${WEATHER_SNOW_FIELD_GLSL}
  ${WEATHER_RIPPLE_SPARKLE_GLSL}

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
      (windDir * 5.4 + wPerp * 1.8) * (cos(ph1) * 0.0115) +
      (-windDir * 3.8 + wPerp * 6.4) * (cos(ph2) * 0.0085) +
      (windDir * 11.2 - wPerp * 8.6) * (cos(ph3) * 0.0042) +
      (-windDir * 16.4 - wPerp * 13.8) * (cos(ph4) * 0.0022)
    ) * chop;

    // Coupled raindrop impact ripples directly on the open water surface
    vec2 ringGrad = vec2(0.0);
    if (uRainRate > 0.01 && uPondIce < 0.85) {
      ringGrad = ffRainRippleGrad(p, uTime, uRainRate) * (1.0 - uPondIce);
      grad += ringGrad * 1.85;
    }

    vec3 N = normalize(vec3(-grad.x, 1.0, -grad.y));
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    float sunVis = smoothstep(0.02, 0.24, L.y);
    float dayPower = max(uSunIntensity, 0.08);
    float cloudCov = clamp(max(uCloudCover3.x, uCloudCover3.y * 0.75), 0.0, 1.0);

    // Soft organic shoreline proximity along exposed outer pond banks
    float edgeNoise = (ffWNoise2(p * 4.5 + vec2(uTime * 0.12, -uTime * 0.10)) - 0.5) * 0.08;
    float edgeL = vEdgeMask.x * (1.0 - smoothstep(0.0, 0.24 + edgeNoise, vUv.x));
    float edgeR = vEdgeMask.y * (1.0 - smoothstep(0.0, 0.24 - edgeNoise, 1.0 - vUv.x));
    float edgeB = vEdgeMask.z * (1.0 - smoothstep(0.0, 0.24 + edgeNoise, vUv.y));
    float edgeT = vEdgeMask.w * (1.0 - smoothstep(0.0, 0.24 - edgeNoise, 1.0 - vUv.y));
    float shore = clamp(max(max(edgeL, edgeR), max(edgeB, edgeT)), 0.0, 1.0);

    // Beer-Lambert shallow garden-pond absorption
    float depth01 = clamp(1.0 - shore * 0.85, 0.0, 1.0);
    vec3 shallowTint = vec3(0.09, 0.22, 0.18);
    vec3 deepTint = vec3(0.035, 0.145, 0.195);
    vec3 waterBody = mix(shallowTint, deepTint, smoothstep(0.05, 0.95, depth01));

    // Refracted underwater caustic filaments (attenuated by overcast clouds & ice crust)
    float cA = sin(p.x * 13.5 + p.y * 8.2 + uTime * 1.9);
    float cB = cos(p.x * 9.8 - p.y * 14.1 - uTime * 1.6);
    float caustic = pow(clamp(0.5 + 0.5 * cA * cB, 0.0, 1.0), 4.0);
    waterBody *= (0.35 + 0.72 * clamp(dayPower * 0.55, 0.18, 1.15));
    waterBody += uSunColor * vec3(0.55, 0.82, 0.72) * caustic * 0.12 * sunVis * (1.0 - cloudCov * 0.8) * (1.0 - uPondIce);

    // Physically-motivated Schlick Fresnel
    float cosTheta = max(dot(N, V), 0.0);
    float fresnel = 0.10 + 0.90 * pow(1.0 - cosTheta, 4.2);

    // Reflected sky zenith-to-horizon gradient + live cloud cover + storm flash reflection
    vec3 R = reflect(-V, N);
    float refElev = clamp(R.y, 0.0, 1.0);
    vec3 zenithRef = uSkyColor * mix(vec3(0.46, 0.68, 1.06), vec3(0.72, 0.78, 0.84), cloudCov * 0.8);
    vec3 skyRef = mix(uSkyColor * 0.96, zenithRef, pow(refElev, 0.58));
    vec2 cloudUv = (R.xz / (refElev + 0.28)) * 0.65 + windDir * uTime * 0.018;
    float cloudMask = smoothstep(mix(0.68, 0.26, cloudCov), mix(0.88, 0.58, cloudCov), ffWNoise2(cloudUv) * 0.65 + ffWNoise2(cloudUv * 2.2 + 3.1) * 0.35);
    vec3 cloudCol = mix(uSkyColor * 1.08, vec3(1.0, 0.98, 0.94), sunVis * (1.0 - cloudCov * 0.55) * 0.72);
    skyRef = mix(skyRef, cloudCol, cloudMask * (0.28 + 0.48 * cloudCov) * smoothstep(0.06, 0.35, refElev));
    skyRef += vec3(0.75, 0.86, 1.15) * uLightningFlash * 0.65;

    vec3 col = mix(waterBody, skyRef, clamp(fresnel * 0.92 + 0.05, 0.0, 0.94));

    // Dual-lobe GGX-like sun specular glints (attenuated by overcast clouds)
    vec3 H = normalize(L + V);
    float ndh = max(dot(N, H), 0.0);
    col += skyRef * min(0.32, length(ringGrad) * 1.8);
    float specSharp = pow(ndh, mix(280.0, 90.0, uPondIce)) * 1.95;
    float specBroad = pow(ndh, 36.0) * 0.16;
    col += uSunColor * (specSharp + specBroad) * max(uSunIntensity, 0.0) * sunVis * (1.0 - cloudCov * 0.75);

    // Translucent frosted winter pond-ice crust & bank snow rim
    if (uPondIce > 0.01) {
      float iceNoise = ffWFbm3(p * 2.4 + vec2(3.1, -5.2));
      float crack = 1.0 - smoothstep(0.004, 0.026, abs(ffWNoise2(p * 1.8 + iceNoise * 0.45) - 0.5));
      float iceMask = clamp(uPondIce * (0.65 + 0.35 * shore + 0.25 * iceNoise), 0.0, 1.0);
      vec3 iceCol = mix(vec3(0.58, 0.72, 0.84), vec3(0.86, 0.92, 0.98), clamp(iceNoise * 0.6 + (1.0 - crack) * 0.35 + uSnowCoverage * shore * 0.65, 0.0, 1.0));
      iceCol *= (0.42 + 0.68 * clamp(dayPower * 0.52, 0.22, 1.0));
      col = mix(col, iceCol, iceMask * (0.85 - 0.21 * crack));
    }

    // Subtle bank contact shadow & capillary meniscus
    float bankShadow = smoothstep(0.32, 0.98, shore);
    col *= (1.0 - bankShadow * 0.42);
    float meniscus = smoothstep(0.74, 0.92, shore) * (1.0 - smoothstep(0.92, 1.0, shore));
    col += uSkyColor * meniscus * 0.10 * (0.35 + 0.65 * sunVis);

    float alpha = clamp(0.48 + depth01 * 0.14 + fresnel * 0.38 - shore * 0.10 + uPondIce * 0.26, 0.36, 0.96);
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
      uWindVec: WORLD_SHADER_UNIFORMS.uWindVec,
      uRainRate: WORLD_SHADER_UNIFORMS.uRainRate,
      uPondIce: WORLD_SHADER_UNIFORMS.uPondIce,
      uSnowCoverage: WORLD_SHADER_UNIFORMS.uSnowCoverage,
      uCloudCover3: WORLD_SHADER_UNIFORMS.uCloudCover3,
      uLightningFlash: WORLD_SHADER_UNIFORMS.uLightningFlash,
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
