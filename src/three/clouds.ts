/**
 * Volumetric-shaded procedural FBM sky cloud canopy for World3D.
 *
 * Uses two concentric oblate sky-dome meshes (`Clouds-Cirrus` + `Clouds-Cumulus`)
 * curving smoothly down toward the horizon at radius 175-182 m behind the
 * distant hills, driven by deterministic GPU GLSL shaders (zero Math.random,
 * zero canvas textures, 100% Node/Vitest-safe):
 *  - High-altitude wind-sheared wispy cirrus streaks.
 *  - Multi-octave rotated quintic-Hermite FBM cumulus clouds with domain warp,
 *    2-step directional self-shadowing (Beer-Lambert optical thickness),
 *    Beer-Powder cloud-edge scatter, and solar silver-lining forward scattering.
 *  - Adaptive time-of-day & weather shading driven by sky cloud tint (crisp
 *    ivory-white afternoons, warm rose-gold golden hour, cool slate-blue
 *    overcast, muted indigo night) and seamless smoothstep horizon dissolve.
 */
import * as THREE from 'three';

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
  dispose: () => void;
}

const CUMULUS_RADIUS = 175;
const CIRRUS_RADIUS = 182;

const DEFAULT_SUN_DIR = new THREE.Vector3(0.62, 0.58, 0.52).normalize();
const DEFAULT_TINT = new THREE.Color('#ffffff');

const cloudVertexShader = /* glsl */ `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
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
    // Quintic Hermite interpolation removes C2 kinks on cloud silhouettes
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
    float horizonFade = smoothstep(0.03, 0.25, dir.y);
    if (horizonFade <= 0.001) discard;

    float detailFade = smoothstep(0.03, 0.28, dir.y);
    float proj = 1.0 / (dir.y + 0.28);
    vec2 base = dir.xz * proj * 1.15 + uOffset;

    // Anisotropic wind-sheared high-altitude cirrus filaments
    vec2 sheared = vec2(base.x * 0.72 + base.y * 0.42, -base.x * 0.35 + base.y * 1.95);
    float warp = vnoise(sheared * 0.85 + vec2(11.2, 3.7));
    float n = fbmCirrus(sheared + vec2(warp * 0.65, -warp * 0.35), detailFade);

    float cov = clamp(uCloudCover, 0.0, 1.0);
    float thresh = mix(0.64, 0.42, cov);
    float wisp = smoothstep(thresh, thresh + 0.24, n);
    float alpha = wisp * horizonFade * mix(0.14, 0.36, cov) * smoothstep(0.02, 0.14, cov + 0.08);
    if (alpha <= 0.002) discard;

    vec3 sunDir = normalize(uSunDir);
    float sunUp = smoothstep(-0.08, 0.12, sunDir.y);
    float cosTheta = max(dot(dir, sunDir), 0.0);
    float warmth = clamp((uTint.r - uTint.b) * 1.9, 0.0, 1.0);
    float tintLum = dot(uTint, vec3(0.2126, 0.7152, 0.0722));
    float nightF = 1.0 - smoothstep(0.06, 0.28, tintLum);

    vec3 dayCol = uTint * vec3(1.04, 1.03, 1.00);
    vec3 goldenCol = mix(dayCol, vec3(1.16, 0.76, 0.56), warmth * 0.65);
    vec3 col = mix(goldenCol, uTint * vec3(0.70, 0.78, 0.96), nightF * 0.75);
    // Delicate solar silver glint along high ice-crystal cirrus
    col += mix(vec3(1.05, 0.99, 0.88), vec3(1.18, 0.74, 0.45), warmth) * pow(cosTheta, 8.0) * 0.22 * sunUp;

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.55));
  }
`;

const cumulusFragmentShader = /* glsl */ `
  uniform vec2 uOffset;
  uniform float uCloudCover;
  uniform vec3 uTint;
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
    // Soft convective domain warp produces billowy cauliflower edges
    vec2 q = vec2(
      vnoise(p * 0.92 + vec2(1.7, 9.2)),
      vnoise(p * 0.92 + vec2(8.3, 2.8))
    );
    vec2 wp = p + (q - 0.5) * 0.58;

    float n = 0.0;
    float amp = 0.525;
    vec2 sp = wp;
    for (int i = 0; i < 5; i++) {
      float oct = vnoise(sp);
      // Slight billowy puff shaping on mid/high octaves
      float shaped = i >= 1 ? mix(oct, 1.0 - abs(oct * 2.0 - 1.0), 0.26) : oct;
      // Low-pass filter high octaves near horizon while preserving mean density
      float filtered = i >= 3 ? mix(0.5, shaped, detailFade) : shaped;
      n += filtered * amp;
      sp = OCT_ROT * sp * 2.06 + vec2(13.1, 7.4);
      amp *= 0.49;
    }
    return n;
  }

  float shapeDensity(float n, float cov) {
    // Responsive across 0..100%: clear (0) -> idyllic fair-weather puffs (0.3) -> overcast deck (1.0)
    float thresh = mix(0.75, 0.27, pow(cov, 0.82));
    float softness = mix(0.20, 0.30, cov);
    return smoothstep(thresh, thresh + softness, n);
  }

  void main() {
    vec3 dir = normalize(vWorldPos);
    // Smooth radial horizon dissolve so clouds melt into Mie haze with zero dome rim
    float horizonFade = smoothstep(0.015, 0.22, dir.y);
    if (horizonFade <= 0.001) discard;

    float cov = clamp(uCloudCover, 0.0, 1.0);
    if (cov <= 0.005) discard;

    float detailFade = smoothstep(0.02, 0.26, dir.y);
    // Curved atmospheric deck projection wraps naturally around the 360-deg horizon
    float domeProj = 1.0 / (dir.y + 0.24);
    vec2 p = dir.xz * domeProj * 1.48 + uOffset;

    float n0 = cumulusField(p, detailFade);
    float density = shapeDensity(n0, cov);
    float alpha = density * horizonFade * mix(0.68, 0.90, cov) * smoothstep(0.0, 0.08, cov);
    if (alpha <= 0.003) discard;

    // 2-step directional self-shadowing march toward the sun in cloud-deck space
    vec3 sunDir = normalize(uSunDir);
    vec2 sunXZ = sunDir.xz / (max(sunDir.y, 0.16) + 0.36);
    float sunLen = max(length(sunXZ), 1e-4);
    vec2 sunStep = (sunXZ / max(1.0, sunLen)) * 0.22;

    float d1 = shapeDensity(fbmMacro(p + sunStep * 0.50), cov);
    float d2 = shapeDensity(fbmMacro(p + sunStep * 1.25), cov);
    float opticalDepth = max(0.0, d1 * 0.62 + d2 * 0.56 - density * 0.20);
    float beer = exp(-opticalDepth * 2.55);
    float powder = 1.0 - exp(-density * 3.6);
    float crownBias = smoothstep(0.32, 0.84, n0) * 0.36;

    // Combine Beer-Lambert transmittance, crown-top lift, and overcast diffusion
    float overcast = smoothstep(0.58, 0.98, cov);
    float litFactor = clamp(beer * 0.72 + crownBias + (1.0 - opticalDepth * 0.55) * 0.16, 0.0, 1.0);
    litFactor = mix(litFactor, litFactor * (0.72 + 0.28 * powder), 0.45);
    litFactor = mix(litFactor, 0.36 + litFactor * 0.48, overcast * 0.65);

    // Derive sunlit top, shadow base, and silver-lining colors from sky tint
    float tintLum = dot(uTint, vec3(0.2126, 0.7152, 0.0722));
    float warmth = clamp((uTint.r - uTint.b) * 1.85, 0.0, 1.0);
    float nightF = 1.0 - smoothstep(0.06, 0.28, tintLum);
    float sunUp = smoothstep(-0.08, 0.10, sunDir.y) * (1.0 - nightF);

    // Crisp ivory-white afternoons, luminous rose-gold golden hour, soft slate overcast
    vec3 topDay = uTint * vec3(1.06, 1.04, 1.00);
    vec3 topGolden = mix(topDay, vec3(1.18, 0.78, 0.56), warmth * 0.68);
    vec3 topCol = mix(topGolden, vec3(0.76, 0.81, 0.87) * max(tintLum, 0.25), overcast * 0.48);
    topCol = mix(topCol, uTint * vec3(0.82, 0.88, 1.04), nightF * 0.82);

    vec3 baseDay = uTint * vec3(0.56, 0.66, 0.80);
    vec3 baseGolden = mix(baseDay, vec3(0.46, 0.38, 0.50), warmth * 0.72);
    vec3 baseCol = mix(baseGolden, vec3(0.42, 0.50, 0.60) * max(tintLum, 0.25), overcast * 0.55);
    baseCol = mix(baseCol, uTint * vec3(0.46, 0.52, 0.66), nightF * 0.85);

    vec3 col = mix(baseCol, topCol, smoothstep(0.08, 0.92, litFactor));

    // Forward-scattering solar silver-lining along thin backlit cumulus rims
    float cosTheta = max(dot(dir, sunDir), 0.0);
    float thinRim = (1.0 - smoothstep(0.28, 0.86, density)) * 0.65 + 0.35;
    float silverPhase = (pow(cosTheta, 7.0) * 0.44 + pow(cosTheta, 26.0) * 0.58) * thinRim * sunUp * (1.0 - overcast * 0.65);
    vec3 silverTint = mix(vec3(1.12, 1.07, 0.96), vec3(1.26, 0.80, 0.52), warmth);
    col += silverTint * silverPhase * 0.46;

    // Gentle aerial haze softening close to the horizon
    float nearHoriz = 1.0 - smoothstep(0.02, 0.26, dir.y);
    vec3 hazeRef = mix(topCol * 0.88, baseCol * 1.08, 0.45);
    col = mix(col, hazeRef, nearHoriz * 0.38);

    // Keep linear peak cleanly below the outdoor UnrealBloom threshold (1.38)
    col = min(col, vec3(1.30));

    gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.94));
  }
`;

function createCloudDomeGeometry(radius: number, segW: number, segH: number, flattenY: number): THREE.BufferGeometry {
  // Spherical sky cap extending slightly below equator so clouds wrap smoothly behind distant hills
  const geo = new THREE.SphereGeometry(radius, segW, segH, 0, Math.PI * 2, 0, Math.PI * 0.53);
  geo.scale(1, flattenY, 1);
  return geo;
}

export function createClouds(scene: THREE.Scene): Clouds {
  const layers: CloudLayer[] = [];

  // Layer 0: High wispy cirrus canopy
  const cirrusGeo = createCloudDomeGeometry(CIRRUS_RADIUS, 48, 18, 0.56);
  const cirrusMat = new THREE.ShaderMaterial({
    vertexShader: cloudVertexShader,
    fragmentShader: cirrusFragmentShader,
    uniforms: {
      uOffset: { value: new THREE.Vector2(14.2, 7.6) },
      uCloudCover: { value: 0.30 },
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
  layers.push({
    mesh: cirrusMesh,
    material: cirrusMat,
    speed: 0.26,
    altitude: 102,
    initialOffset: 14.2,
  });

  // Layer 1: Volumetric shaded FBM cumulus canopy
  const cumulusGeo = createCloudDomeGeometry(CUMULUS_RADIUS, 56, 24, 0.52);
  const cumulusMat = new THREE.ShaderMaterial({
    vertexShader: cloudVertexShader,
    fragmentShader: cumulusFragmentShader,
    uniforms: {
      uOffset: { value: new THREE.Vector2(3.8, -5.4) },
      uCloudCover: { value: 0.30 },
      uTint: { value: DEFAULT_TINT.clone() },
      uSunDir: { value: DEFAULT_SUN_DIR.clone() },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });
  const cumulusMesh = new THREE.Mesh(cumulusGeo, cumulusMat);
  cumulusMesh.name = 'Clouds-Cumulus';
  cumulusMesh.renderOrder = 2;
  cumulusMesh.frustumCulled = false;
  scene.add(cumulusMesh);
  layers.push({
    mesh: cumulusMesh,
    material: cumulusMat,
    speed: 0.58,
    altitude: 91,
    initialOffset: 3.8,
  });

  // Cached scene sun reference + scratch vector for zero per-frame allocations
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

    for (let i = 0; i < layers.length; i++) {
      const layer = layers[i]!;
      layer.mesh.visible = visible;
      if (!visible) continue;

      const uniforms = layer.material.uniforms;
      const offset = uniforms.uOffset!.value as THREE.Vector2;
      offset.x += driftScale * layer.speed * 0.88;
      offset.y += driftScale * layer.speed * 0.47;

      uniforms.uCloudCover!.value = cover01;
      (uniforms.uTint!.value as THREE.Color).copy(tint ?? DEFAULT_TINT);
      (uniforms.uSunDir!.value as THREE.Vector3).copy(tmpSunDir);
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

  return { layers, update, dispose };
}
