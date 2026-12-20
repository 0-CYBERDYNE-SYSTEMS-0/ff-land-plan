/**
 * 3-Layer Meteorological Sky Cloud Canopy for World3D.
 *
 * Concentric oblate sky domes driven deterministically by Open-Meteo / canonical
 * `cloudLow01`, `cloudMid01`, `cloudHigh01`, `convective01`, and `uCloudOffset`
 * (integrated 1:1 from `WORLD_SHADER_UNIFORMS.uWindVec` so sky clouds and ground
 * cloud shadows always drift in exact lockstep):
 *  - Layer 0 (`Clouds-Cirrus`, r=184): high-altitude wind-sheared ice filaments.
 *  - Layer 1 (`Clouds-Altostratus`, r=179): mid-altitude altocumulus/altostratus sheet.
 *  - Layer 2 (`Clouds-Cumulus`, r=174): low fair-weather cumulus -> dense stratus
 *    overcast -> towering dark storm cumulonimbus with 2-step Beer-Lambert optical
 *    self-shadowing, Beer-Powder edge lift, Henyey-Greenstein solar silver-lining,
 *    and internal thunderstorm sheet-lightning scatter (`uLightningFlash`).
 *
 * 100% deterministic (zero Math.random, zero canvas textures, Node/Vitest-safe).
 */
import * as THREE from 'three';
import type { CanonicalWeatherState } from '@/lib/weather/canonical';
import type { SkyState } from '@/three/sky';
import { WORLD_SHADER_UNIFORMS } from '@/three/materials';

export interface CloudLayer {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  speed: number;
  altitude: number;
  initialOffset: number;
}

export interface Clouds {
  layers: CloudLayer[];
  update: (dt: number, windSpeed: number, cloudCover: number, tint?: THREE.Color, visible?: boolean) => void;
  updateFromWeather: (
    weather: CanonicalWeatherState,
    sky: SkyState,
    visible: boolean,
    lightningFlash?: number,
    veilCloudHaze?: boolean,
  ) => void;
  setWorldScale: (scale: number) => void;
  dispose: () => void;
}

const CUMULUS_RADIUS = 174;
const ALTO_RADIUS = 179;
const CIRRUS_RADIUS = 184;

const DEFAULT_SUN_DIR = new THREE.Vector3(0.62, 0.58, 0.52).normalize();
const DEFAULT_TINT = new THREE.Color('#ffffff');

const cloudVertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vWorldPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NOISE_GLSL = /* glsl */ `
  const mat2 OCT_ROT = mat2(0.80, -0.60, 0.60, 0.80);

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
`;

const cirrusFragmentShader = /* glsl */ `
  uniform vec2 uOffset;
  uniform vec2 uSharedOffset;
  uniform float uCloudCover;
  uniform vec3 uTint;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;

  ${NOISE_GLSL}

  float fbmCirrus(vec2 p, float detailFade) {
    float sum = 0.0;
    float amp = 0.54;
    for (int i = 0; i < 4; i++) {
      float oct = vnoise(p);
      float filtered = i >= 2 ? mix(0.5, oct, detailFade) : oct;
      sum += filtered * amp;
      p = OCT_ROT * p * 2.08 + vec2(7.3, 4.1);
      amp *= 0.48;
    }
    return sum;
  }

  void main() {
    vec3 dir = normalize(vWorldPos);
    float horizonFade = smoothstep(0.012, 0.12, dir.y);
    if (horizonFade <= 0.001) discard;

    float cov = clamp(uCloudCover, 0.0, 1.0);
    if (cov <= 0.01) discard;

    float detailFade = smoothstep(0.03, 0.28, dir.y);
    float proj = 1.0 / (dir.y + 0.28);
    vec2 adv = uOffset + uSharedOffset * 0.45;
    vec2 base = dir.xz * proj * 1.15 + adv;

    vec2 sheared = vec2(base.x * 0.72 + base.y * 0.42, -base.x * 0.35 + base.y * 1.95);
    float warp = vnoise(sheared * 0.85 + vec2(11.2, 3.7));
    float n = fbmCirrus(sheared + vec2(warp * 0.65, -warp * 0.35), detailFade);

    float thresh = mix(0.66, 0.40, cov);
    float wisp = smoothstep(thresh, thresh + 0.24, n);
    float alpha = wisp * horizonFade * mix(0.14, 0.40, cov) * smoothstep(0.01, 0.14, cov);
    if (alpha <= 0.002) discard;

    vec3 sunDir = normalize(uSunDir);
    float sunUp = smoothstep(-0.08, 0.12, sunDir.y);
    float cosTheta = max(dot(dir, sunDir), 0.0);
    float warmth = clamp((uTint.r - uTint.b) * 1.9, 0.0, 1.0);
    float tintLum = dot(uTint, vec3(0.2126, 0.7152, 0.0722));
    float nightF = 1.0 - smoothstep(0.06, 0.28, tintLum);

    vec3 dayCol = uTint * vec3(1.04, 1.03, 1.00);
    vec3 goldenCol = mix(dayCol, vec3(1.18, 0.75, 0.55), warmth * 0.68);
    vec3 col = mix(goldenCol, uTint * vec3(0.70, 0.78, 0.96), nightF * 0.75);
    col += mix(vec3(1.05, 0.99, 0.88), vec3(1.18, 0.74, 0.45), warmth) * pow(cosTheta, 8.0) * 0.22 * sunUp;

    gl_FragColor = vec4(min(col, vec3(1.28)), clamp(alpha, 0.0, 0.56));
  }
`;

const altostratusFragmentShader = /* glsl */ `
  uniform vec2 uOffset;
  uniform vec2 uSharedOffset;
  uniform float uCloudCover;
  uniform float uConvective;
  uniform vec3 uTint;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;

  ${NOISE_GLSL}

  float fbmMid(vec2 p, float detailFade) {
    float sum = 0.0;
    float amp = 0.53;
    for (int i = 0; i < 4; i++) {
      float oct = vnoise(p);
      float filtered = i >= 2 ? mix(0.5, oct, detailFade) : oct;
      sum += filtered * amp;
      p = OCT_ROT * p * 2.02 + vec2(4.9, 8.6);
      amp *= 0.49;
    }
    return sum;
  }

  void main() {
    vec3 dir = normalize(vWorldPos);
    float horizonFade = smoothstep(0.010, 0.11, dir.y);
    if (horizonFade <= 0.001) discard;

    float cov = clamp(uCloudCover, 0.0, 1.0);
    if (cov <= 0.02) discard;

    float detailFade = smoothstep(0.02, 0.26, dir.y);
    float proj = 1.0 / (dir.y + 0.26);
    vec2 p = dir.xz * proj * 1.32 + uOffset + uSharedOffset * 0.74;
    float n = fbmMid(p, detailFade);

    float thresh = mix(0.72, 0.30, pow(cov, 0.85));
    float density = smoothstep(thresh, thresh + 0.24, n);
    float alpha = density * horizonFade * mix(0.32, 0.68, cov) * smoothstep(0.02, 0.14, cov);
    if (alpha <= 0.003) discard;

    vec3 sunDir = normalize(uSunDir);
    float tintLum = dot(uTint, vec3(0.2126, 0.7152, 0.0722));
    float warmth = clamp((uTint.r - uTint.b) * 1.85, 0.0, 1.0);
    float nightF = 1.0 - smoothstep(0.06, 0.28, tintLum);
    float sunUp = smoothstep(-0.08, 0.10, sunDir.y) * (1.0 - nightF);

    vec3 topCol = mix(uTint * vec3(1.02, 1.01, 0.99), vec3(1.16, 0.76, 0.56), warmth * 0.65);
    vec3 baseCol = mix(uTint * vec3(0.64, 0.72, 0.84), vec3(0.44, 0.40, 0.52), warmth * 0.65);
    baseCol = mix(baseCol, vec3(0.30, 0.36, 0.44) * max(tintLum, 0.22), uConvective * 0.65);
    vec3 col = mix(baseCol, topCol, smoothstep(0.22, 0.82, n));
    col = mix(col, uTint * vec3(0.55, 0.62, 0.78), nightF * 0.82);

    float cosTheta = max(dot(dir, sunDir), 0.0);
    col += mix(vec3(1.06, 1.00, 0.90), vec3(1.22, 0.76, 0.48), warmth) * pow(cosTheta, 10.0) * 0.20 * sunUp * (1.0 - uConvective * 0.6);

    gl_FragColor = vec4(min(col, vec3(1.28)), clamp(alpha, 0.0, 0.72));
  }
`;

const cumulusFragmentShader = /* glsl */ `
  uniform vec2 uOffset;
  uniform vec2 uSharedOffset;
  uniform float uCloudCover;
  uniform float uConvective;
  uniform float uLightningFlash;
  uniform vec3 uLightningDir;
  uniform float uVeilCloudHaze;
  uniform vec3 uTint;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyBottom;
  uniform vec3 uSunDir;
  varying vec3 vWorldPos;

  ${NOISE_GLSL}

  float fbmMacro(vec2 p) {
    float sum = 0.0;
    float amp = 0.57;
    for (int i = 0; i < 3; i++) {
      sum += vnoise(p) * amp;
      p = OCT_ROT * p * 2.04 + vec2(5.2, 9.7);
      amp *= 0.49;
    }
    return sum * 1.015;
  }

  float cumulusField(vec2 p, float detailFade) {
    vec2 q = vec2(
      vnoise(p * 0.92 + vec2(1.7, 9.2)),
      vnoise(p * 0.92 + vec2(8.3, 2.8))
    );
    vec2 wp = p + (q - 0.5) * mix(0.58, 0.82, uConvective);

    float n = 0.0;
    float amp = 0.525;
    vec2 sp = wp;
    for (int i = 0; i < 5; i++) {
      float oct = vnoise(sp);
      float shaped = i >= 1 ? mix(oct, 1.0 - abs(oct * 2.0 - 1.0), mix(0.26, 0.42, uConvective)) : oct;
      float filtered = i >= 3 ? mix(0.5, shaped, detailFade) : shaped;
      n += filtered * amp;
      sp = OCT_ROT * sp * 2.06 + vec2(13.1, 7.4);
      amp *= 0.49;
    }
    return n;
  }

  float shapeDensity(float n, float cov) {
    float thresh = mix(0.75, 0.24, pow(cov, 0.82));
    float softness = mix(0.20, 0.28, cov);
    return smoothstep(thresh, thresh + softness, n);
  }

  void main() {
    vec3 dir = normalize(vWorldPos);
    float horizonFade = smoothstep(0.008, 0.10, dir.y);
    if (horizonFade <= 0.001) discard;

    float cov = clamp(uCloudCover, 0.0, 1.0);
    if (cov <= 0.005) discard;

    float detailFade = smoothstep(0.015, 0.20, dir.y);
    float domeProj = 1.0 / (dir.y + 0.22);
    vec2 p = dir.xz * domeProj * 1.38 + uOffset + uSharedOffset;

    float n0 = cumulusField(p, detailFade);
    float density0 = shapeDensity(n0, cov);
    // 2-step parallax thickness sampling gives clouds dimensional volume with 0 extra draw calls
    vec2 viewPar = (dir.xz / (dir.y + 0.32)) * 0.14;
    float nHigh = fbmMacro(p + viewPar * 0.85);
    float densityHigh = shapeDensity(nHigh, cov);
    float density = max(density0, densityHigh * 0.58);
    float alpha = density * horizonFade * mix(0.76, 0.96, cov) * smoothstep(0.0, 0.08, cov);
    if (alpha <= 0.003) discard;

    vec3 sunDir = normalize(uSunDir);
    vec2 sunXZ = sunDir.xz / (max(sunDir.y, 0.16) + 0.36);
    float sunLen = max(length(sunXZ), 1e-4);
    vec2 sunStep = (sunXZ / max(1.0, sunLen)) * 0.22;

    float d1 = shapeDensity(fbmMacro(p + sunStep * 0.50), cov);
    float d2 = shapeDensity(fbmMacro(p + sunStep * 1.25), cov);
    float thickBias = clamp((densityHigh - density0) * 0.55 + 0.5, 0.0, 1.0);
    float opticalDepth = max(0.0, d1 * 0.62 + d2 * 0.56 - density0 * 0.20) * (1.0 + uConvective * 0.65);
    float beer = exp(-opticalDepth * 2.65);
    float powder = 1.0 - exp(-density * 3.8);
    float crownBias = smoothstep(0.30, 0.82, max(n0, nHigh)) * 0.38;

    float overcast = smoothstep(0.58, 0.98, cov);
    float litFactor = clamp(beer * 0.70 + crownBias + (1.0 - opticalDepth * 0.55) * 0.14 + thickBias * 0.10, 0.0, 1.0);
    litFactor = mix(litFactor, litFactor * (0.72 + 0.28 * powder), 0.45);
    litFactor = mix(litFactor, 0.34 + litFactor * 0.46, overcast * 0.65);
    litFactor *= (1.0 - uConvective * 0.38);

    float tintLum = dot(uTint, vec3(0.2126, 0.7152, 0.0722));
    float warmth = clamp((uTint.r - uTint.b) * 1.85, 0.0, 1.0);
    float nightF = 1.0 - smoothstep(0.06, 0.28, tintLum);
    float sunUp = smoothstep(-0.08, 0.10, sunDir.y) * (1.0 - nightF);

    vec3 topDay = uTint * vec3(1.06, 1.04, 1.00);
    vec3 topGolden = mix(topDay, vec3(1.22, 0.80, 0.56), warmth * 0.68);
    vec3 topCol = mix(topGolden, vec3(0.76, 0.81, 0.88) * max(tintLum, 0.24), overcast * 0.48);
    topCol = mix(topCol, vec3(0.36, 0.42, 0.50) * max(tintLum, 0.20), uConvective * 0.62);
    topCol = mix(topCol, uTint * vec3(0.80, 0.86, 1.02), nightF * 0.82);

    // Sky + ground/snow bounce on shaded cloud undersides (winters lift cloud bases naturally!)
    vec3 envBounce = mix(uSkyTop * 0.62, uSkyBottom * 0.78, 0.52);
    vec3 baseDay = mix(uTint * vec3(0.56, 0.66, 0.80), envBounce * 1.15, 0.42);
    vec3 baseGolden = mix(baseDay, vec3(0.46, 0.38, 0.50), warmth * 0.72);
    vec3 baseCol = mix(baseGolden, vec3(0.40, 0.48, 0.58) * max(tintLum, 0.24), overcast * 0.55);
    // Deep brooding slate-indigo storm bases in cumulonimbus
    baseCol = mix(baseCol, vec3(0.08, 0.11, 0.16) * max(tintLum, 0.22), uConvective * 0.86);
    baseCol = mix(baseCol, uTint * vec3(0.42, 0.48, 0.62), nightF * 0.85);

    vec3 col = mix(baseCol, topCol, smoothstep(0.08, 0.92, litFactor));

    // Dual-lobe solar silver-lining along thin backlit cumulus rims (reaches ~1.45 HDR for gentle bloom)
    float cosTheta = max(dot(dir, sunDir), 0.0);
    float thinRim = (1.0 - smoothstep(0.28, 0.86, density)) * 0.65 + 0.35;
    float silverPhase = (pow(cosTheta, 7.0) * 0.46 + pow(cosTheta, 26.0) * 0.68) * thinRim * sunUp * (1.0 - overcast * 0.62) * (1.0 - uConvective * 0.7);
    vec3 silverTint = mix(vec3(1.22, 1.16, 1.04), vec3(1.42, 0.90, 0.58), warmth);
    col += silverTint * silverPhase * 0.56;

    // Internal thunderstorm sheet-lightning scatter radiating from uLightningDir
    if (uLightningFlash > 0.005) {
      float boltDot = max(dot(dir, normalize(uLightningDir)), 0.0);
      float sheetGlow = (0.28 + 0.72 * pow(boltDot, 4.0)) * (0.45 + 0.55 * density);
      col += vec3(0.76, 0.88, 1.18) * uLightningFlash * sheetGlow * 1.15;
    }

    // Controlled horizon aerial soften (gated by uVeilCloudHaze for 5-term veil audit)
    float nearHoriz = (1.0 - smoothstep(0.02, 0.26, dir.y)) * uVeilCloudHaze;
    vec3 hazeRef = mix(topCol * 0.88, baseCol * 1.08, 0.45);
    col = mix(col, hazeRef, nearHoriz * 0.34);

    // Allow backlit silver-linings up to ~1.45 HDR to catch subtle bloom; lightning higher
    float peakCap = mix(1.46, 1.72, uLightningFlash);
    col = min(col, vec3(peakCap));

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
  }
`;

function createCloudDomeGeometry(radius: number, segW: number, segH: number, flattenY: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, segW, segH, 0, Math.PI * 2, 0, Math.PI * 0.53);
  geo.scale(1, flattenY, 1);
  return geo;
}

export function createClouds(scene: THREE.Scene): Clouds {
  const layers: CloudLayer[] = [];

  // Layer 0: High wind-sheared ice cirrus
  const cirrusGeo = createCloudDomeGeometry(CIRRUS_RADIUS, 48, 18, 0.57);
  const cirrusMat = new THREE.ShaderMaterial({
    vertexShader: cloudVertexShader,
    fragmentShader: cirrusFragmentShader,
    uniforms: {
      uOffset: { value: new THREE.Vector2(14.2, 7.6) },
      uSharedOffset: WORLD_SHADER_UNIFORMS.uCloudOffset,
      uCloudCover: { value: 0.20 },
      uTint: { value: DEFAULT_TINT.clone() },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const cirrusMesh = new THREE.Mesh(cirrusGeo, cirrusMat);
  cirrusMesh.name = 'Clouds-Cirrus';
  cirrusMesh.renderOrder = 1;
  cirrusMesh.frustumCulled = false;
  scene.add(cirrusMesh);
  layers.push({ mesh: cirrusMesh, material: cirrusMat, speed: 0.26, altitude: 105, initialOffset: 14.2 });

  // Layer 1: Mid-altitude altostratus / altocumulus
  const altoGeo = createCloudDomeGeometry(ALTO_RADIUS, 52, 20, 0.54);
  const altoMat = new THREE.ShaderMaterial({
    vertexShader: cloudVertexShader,
    fragmentShader: altostratusFragmentShader,
    uniforms: {
      uOffset: { value: new THREE.Vector2(-6.4, 9.1) },
      uSharedOffset: WORLD_SHADER_UNIFORMS.uCloudOffset,
      uCloudCover: { value: 0.14 },
      uConvective: WORLD_SHADER_UNIFORMS.uConvective01,
      uTint: { value: DEFAULT_TINT.clone() },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const altoMesh = new THREE.Mesh(altoGeo, altoMat);
  altoMesh.name = 'Clouds-Altostratus';
  altoMesh.renderOrder = 2;
  altoMesh.frustumCulled = false;
  scene.add(altoMesh);
  layers.push({ mesh: altoMesh, material: altoMat, speed: 0.42, altitude: 97, initialOffset: -6.4 });

  // Layer 2: Low cumulus / stratus / storm cumulonimbus
  const cumulusGeo = createCloudDomeGeometry(CUMULUS_RADIUS, 56, 24, 0.51);
  const cumulusMat = new THREE.ShaderMaterial({
    vertexShader: cloudVertexShader,
    fragmentShader: cumulusFragmentShader,
    uniforms: {
      uOffset: { value: new THREE.Vector2(0.0, 0.0) },
      uSharedOffset: WORLD_SHADER_UNIFORMS.uCloudOffset,
      uCloudCover: { value: 0.28 },
      uConvective: WORLD_SHADER_UNIFORMS.uConvective01,
      uLightningFlash: WORLD_SHADER_UNIFORMS.uLightningFlash,
      uLightningDir: WORLD_SHADER_UNIFORMS.uLightningDir,
      uVeilCloudHaze: { value: 1.0 },
      uTint: { value: DEFAULT_TINT.clone() },
      uSkyTop: { value: new THREE.Color('#3c7fd8') },
      uSkyBottom: { value: new THREE.Color('#4a3b28') },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const cumulusMesh = new THREE.Mesh(cumulusGeo, cumulusMat);
  cumulusMesh.name = 'Clouds-Cumulus';
  cumulusMesh.renderOrder = 3;
  cumulusMesh.frustumCulled = false;
  scene.add(cumulusMesh);
  layers.push({ mesh: cumulusMesh, material: cumulusMat, speed: 0.58, altitude: 89, initialOffset: 0.0 });

  let cachedSunLight: THREE.Object3D | null | undefined = undefined;
  const tmpSunDir = new THREE.Vector3();

  function update(
    dt: number,
    windSpeed: number,
    cloudCover: number,
    tint?: THREE.Color,
    visible = true,
  ): void {
    const safeDt = Math.max(0, Math.min(0.5, Number.isFinite(dt) ? dt : 0));
    const safeWind = Math.max(0, Number.isFinite(windSpeed) ? windSpeed : 0);
    const cover01 = Math.max(0, Math.min(1, (Number.isFinite(cloudCover) ? cloudCover : 0) / 100));

    if (cachedSunLight === undefined) {
      cachedSunLight = scene.getObjectByName('SunLight') ?? null;
    }
    if (cachedSunLight && cachedSunLight.position.lengthSq() > 1e-4) {
      tmpSunDir.copy(cachedSunLight.position).normalize();
    } else {
      tmpSunDir.copy(DEFAULT_SUN_DIR);
    }

    const driftScale = safeDt * (0.65 + safeWind * 0.085) * 0.022;
    const covers = [cover01 * 0.65, cover01 * 0.55, cover01];

    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]!;
      layer.mesh.visible = visible;
      if (!visible) continue;

      const uniforms = layer.material.uniforms;
      const offset = uniforms.uOffset!.value as THREE.Vector2;
      offset.x += driftScale * layer.speed * 0.88;
      offset.y += driftScale * layer.speed * 0.47;

      uniforms.uCloudCover!.value = covers[i]!;
      (uniforms.uTint!.value as THREE.Color).copy(tint ?? DEFAULT_TINT);
      (uniforms.uSunDir!.value as THREE.Vector3).copy(tmpSunDir);
    }
  }

  function updateFromWeather(
    weather: CanonicalWeatherState,
    sky: SkyState,
    visible: boolean,
    _lightningFlash = 0,
    veilCloudHaze = true,
  ): void {
    const covers = [weather.cloudHigh01, weather.cloudMid01, Math.max(weather.cloudLow01, weather.convective01 * 0.85)];
    // Differential wind-shear drift per layer keeps cirrus/alto/cumulus shearing independently
    const shearMult = [0.22, 0.48, 0.82];
    const tWorld = WORLD_SHADER_UNIFORMS.uWorldTime.value;
    const wx = WORLD_SHADER_UNIFORMS.uWindVec.value.x;
    const wz = WORLD_SHADER_UNIFORMS.uWindVec.value.y;
    const wMag = Math.max(0.1, Math.hypot(wx, wz));
    const dirX = wx / wMag;
    const dirZ = wz / wMag;
    const windFactor = 0.0028 * (0.45 + Math.min(18, wMag) * 0.14);

    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]!;
      layer.mesh.visible = visible && covers[i]! > 0.008;
      if (!layer.mesh.visible) continue;
      const u = layer.material.uniforms;
      u.uCloudCover!.value = covers[i]!;
      (u.uTint!.value as THREE.Color).copy(sky.cloudColor);
      (u.uSunDir!.value as THREE.Vector3).copy(sky.sunDirection);
      const off = u.uOffset!.value as THREE.Vector2;
      const baseSeed = layer.initialOffset;
      off.set(
        baseSeed + dirX * tWorld * windFactor * shearMult[i]!,
        baseSeed * 0.55 + dirZ * tWorld * windFactor * shearMult[i]!,
      );
      if (u.uSkyTop) (u.uSkyTop.value as THREE.Color).copy(sky.hemiSkyColor);
      if (u.uSkyBottom) (u.uSkyBottom.value as THREE.Color).copy(sky.hemiGroundColor);
      if (u.uVeilCloudHaze) u.uVeilCloudHaze.value = veilCloudHaze ? 1.0 : 0.0;
    }
  }

  function setWorldScale(scale: number): void {
    const s = Math.max(1, scale);
    for (const layer of layers) {
      layer.mesh.scale.setScalar(s);
    }
  }

  function dispose(): void {
    cachedSunLight = null;
    for (const layer of layers) {
      layer.mesh.removeFromParent();
      layer.mesh.geometry.dispose();
      layer.material.dispose();
    }
  }

  return { layers, update, updateFromWeather, setWorldScale, dispose };
}
