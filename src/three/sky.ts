import * as THREE from 'three';

/**
 * Stylized day length: sunrise at t≈0.22, sunset at t≈0.90. Stretching the
 * afternoon/evening puts `?fftime=0.9` inside a real amber-blue dusk and keeps
 * `?fftime=0.05` in true darkness (verification lighting matrix).
 */
const DAY_START = 0.22;
const DAY_LENGTH = 0.68;

/** Width of the warm band around the horizon (dawn/dusk glow falloff). */
const HORIZON_WARM = 0.18;

/** Distance at which the sun directional light is parked (inside the dome). */
const SUN_DISTANCE = 120;

export interface SkyState {
  timeOfDay: number; // 0-1 stylized clock (0=midnight, 0.25=dawn, 0.5=noon, 0.9=dusk)
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  ambientColor: THREE.Color;
  /** Horizon / fog tint matched seamlessly to the sky dome's horizon band. */
  horizonColor: THREE.Color;
  /** Sky/ground hemisphere bounce colors driven by time-of-day. */
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  /** Cloud tint (warm rose/gold at twilight, deep navy at night, crisp white at noon). */
  cloudColor: THREE.Color;
  /** Directional strength of THE sun light: ≈0 at night, warm rim at dawn/dusk, ~1.35 noon. */
  sunIntensity: number;
  /** Strength the scene ambient light should use (applied by World3D). */
  ambientIntensity: number;
  /** Strength the hemisphere bounce light should use (applied by World3D). */
  hemiIntensity: number;
  /** Faint cool moon-fill strength so nights stay legible (QUALITY_BAR). */
  moonIntensity: number;
}

export interface Sky {
  mesh: THREE.Mesh;
  /** THE single sun directional light for the whole scene. */
  sunLight: THREE.DirectionalLight;
  /** Fixed, very dim bluish night fill (NOT a competing sun: ≤0.13, cool, shadowless). */
  moonLight: THREE.DirectionalLight;
  state: SkyState;
  /** Tightly fit the sun's orthographic shadow frustum to the active plot footprint. */
  fitShadowToPlot: (widthM: number, heightM: number) => void;
  /** cloudCover01 (0..1) dims the sun/ambient like an overcast sky. `sealed`
   * (tent/indoor/warehouse) kills every outdoor sky signal: sun disc + halo,
   * horizon band, stars and the directional lights that would otherwise leak
   * through the shell roof — interiors are lit by ambient/hemi + fixtures. */
  update: (timeOfDay: number, cloudCover01?: number, sealed?: boolean) => void;
  dispose: () => void;
}

const vertexShader = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vec4 worldPosition = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPosition.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDirection;
  uniform float uSunSize;
  uniform float uSunGlow;
  uniform float uNightWeight;
  uniform float uSealed;
  varying vec3 vWorldPosition;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  void main() {
    vec3 dir = normalize(vWorldPosition);
    vec3 sunDir = normalize(uSunDirection);
    float elev = max(dir.y, 0.0);

    // Physically motivated Rayleigh zenith-to-horizon scattering curve
    float rayleighT = pow(elev, 0.48);
    float zenithDeep = smoothstep(0.18, 0.92, elev);
    vec3 skyColor = mix(uHorizonColor, uTopColor, rayleighT);
    skyColor = mix(skyColor, uTopColor * vec3(0.86, 0.93, 1.04), zenithDeep * 0.28 * (1.0 - uNightWeight));

    // Soft Mie atmospheric horizon haze (seamless match to daylight HDRI + horizon fog)
    float mieHaze = exp(-elev * 7.8) * (1.0 - uNightWeight * 0.65);
    vec3 hazeTint = mix(uHorizonColor * 1.06, uSunColor * 0.92 + uHorizonColor * 0.16, 0.22 * smoothstep(-0.04, 0.35, sunDir.y));
    skyColor = mix(skyColor, hazeTint, mieHaze * 0.42 * (1.0 - uSealed));

    // Soft ground-haze gradient below horizon so low angles never hit a harsh cut
    float lower = smoothstep(0.0, -0.36, dir.y);
    skyColor = mix(skyColor, uBottomColor, lower * 0.78);

    float sunVis = smoothstep(-0.08, 0.05, sunDir.y);
    float sunDot = max(dot(dir, sunDir), 0.0);

    // Crisp limb-darkened solar disc + tight solar corona + Mie forward-scattering aureole
    float discEdge = max(uSunSize, 0.9990);
    float sunDisc = smoothstep(discEdge - 0.00055, discEdge + 0.00025, sunDot);
    float sunCorona = pow(sunDot, 220.0) * 0.48;
    float sunHalo = pow(sunDot, uSunGlow) * 0.20 + pow(sunDot, 5.0) * 0.11;

    // Warm horizon Mie scatter concentrated along the sun azimuth near dawn/dusk
    vec2 dirH = normalize(vec2(dir.x, dir.z) + vec2(1e-5));
    vec2 sunH = normalize(vec2(sunDir.x, sunDir.z) + vec2(1e-5));
    float azGlow = pow(max(dot(dirH, sunH), 0.0), 3.0);
    float horizonBand = exp(-abs(dir.y) * 6.8) * azGlow * (1.0 - smoothstep(0.06, 0.58, sunDir.y));

    vec3 sunContribution = (sunDisc * 2.1 + sunCorona + sunHalo + horizonBand * 0.28) * uSunColor * sunVis;
    // Sealed interiors never see the outdoor sun, its halo, or the horizon band.
    sunContribution *= (1.0 - uSealed);

    // Subtle procedural starfield in the upper dome during night
    vec3 stars = vec3(0.0);
    if (uNightWeight > 0.05 && dir.y > 0.04) {
      vec2 grid = floor(dir.xz / (dir.y + 0.18) * 68.0);
      float h = hash21(grid);
      if (h > 0.993) {
        float bright = smoothstep(0.993, 1.0, h) * smoothstep(0.04, 0.35, dir.y) * uNightWeight * (1.0 - uSealed);
        stars = vec3(0.86, 0.92, 1.0) * bright * 0.95;
      }
    }

    gl_FragColor = vec4(skyColor + sunContribution + stars, 1.0);
  }
`;

const SKY_RADIUS = 200;

interface PaletteKeys {
  top: THREE.Color;
  horizon: THREE.Color;
  bottom: THREE.Color;
  ambient: THREE.Color;
  sun: THREE.Color;
  hemiGround: THREE.Color;
  cloud: THREE.Color;
}

function pal(
  top: string,
  horizon: string,
  bottom: string,
  ambient: string,
  sun: string,
  hemiGround: string,
  cloud: string,
): PaletteKeys {
  return {
    top: new THREE.Color(top),
    horizon: new THREE.Color(horizon),
    bottom: new THREE.Color(bottom),
    ambient: new THREE.Color(ambient),
    sun: new THREE.Color(sun),
    hemiGround: new THREE.Color(hemiGround),
    cloud: new THREE.Color(cloud),
  };
}

// Key palettes blended continuously by update() weights.
// Ambient stays cool sky-tinted so shadow pockets separate naturally from warm sunlight.
const PAL_NIGHT: PaletteKeys = pal('#070b18', '#141d38', '#0c1020', '#3d548c', '#162040', '#141824', '#232e4f');
const PAL_MORN: PaletteKeys = pal('#385da8', '#ffb175', '#d48d6c', '#979dc4', '#ffa466', '#4a382c', '#ffe0c7');
const PAL_EVE: PaletteKeys = pal('#284182', '#ff944d', '#94564e', '#8695c4', '#ff9e48', '#3e2d26', '#ffd0a6');
const PAL_DAY: PaletteKeys = pal('#4485de', '#c8e3fa', '#99c4ea', '#b8d4f4', '#fff5de', '#4a3b28', '#ffffff');

// Module-scratch objects: update() mutates these in place — zero per-frame allocations.
const scratch = {
  sunDir: new THREE.Vector3(),
  top: new THREE.Color(),
  horizon: new THREE.Color(),
  bottom: new THREE.Color(),
  ambient: new THREE.Color(),
  sun: new THREE.Color(),
  hemiGround: new THREE.Color(),
  cloud: new THREE.Color(),
};
const overcastGrey = new THREE.Color();

function blendInto(
  out: THREE.Color,
  a: THREE.Color, wa: number,
  b: THREE.Color, wb: number,
  c: THREE.Color, wc: number,
  d: THREE.Color, wd: number,
): void {
  out.setRGB(
    a.r * wa + b.r * wb + c.r * wc + d.r * wd,
    a.g * wa + b.g * wb + c.g * wc + d.g * wd,
    a.b * wa + b.b * wb + c.b * wc + d.b * wd,
  );
}

export function createSky(scene: THREE.Scene, opts?: { shadowMapSize?: number }): Sky {
  const geometry = new THREE.SphereGeometry(SKY_RADIUS, 32, 18);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTopColor: { value: PAL_DAY.top.clone() },
      uHorizonColor: { value: PAL_DAY.horizon.clone() },
      uBottomColor: { value: PAL_DAY.bottom.clone() },
      uSunColor: { value: PAL_DAY.sun.clone() },
      uSunDirection: { value: new THREE.Vector3(0.7, 0.6, 0.3) },
      uSunSize: { value: 0.996 },
      uSunGlow: { value: 18.0 },
      uNightWeight: { value: 0.0 },
      uSealed: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1;
  mesh.name = 'SkyDome';
  scene.add(mesh);

  // THE sun — the only directional that tracks the sky (engine creates none).
  const sunLight = new THREE.DirectionalLight(0xffffff, 2.5);
  sunLight.castShadow = true;
  const shadowRes = opts?.shadowMapSize ?? 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 220;
  sunLight.shadow.camera.left = -24;
  sunLight.shadow.camera.right = 24;
  sunLight.shadow.camera.top = 24;
  sunLight.shadow.camera.bottom = -24;
  sunLight.shadow.bias = -0.00018;
  sunLight.shadow.normalBias = 0.025;
  sunLight.shadow.radius = 2.4;
  sunLight.name = 'SunLight';
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Moon fill: fixed dim bluish directional so night scenes stay readable
  // without faking daylight.
  const moonLight = new THREE.DirectionalLight(0xa9bce8, 0);
  moonLight.position.set(-38, 62, -26);
  moonLight.castShadow = false;
  moonLight.name = 'MoonFill';
  scene.add(moonLight);

  const state: SkyState = {
    timeOfDay: 0.5,
    sunDirection: new THREE.Vector3(0.7, 0.6, 0.3),
    sunColor: new THREE.Color('#fff8e3'),
    ambientColor: new THREE.Color('#fff6e8'),
    horizonColor: new THREE.Color('#cbe4fa'),
    hemiSkyColor: new THREE.Color('#cbe4fa'),
    hemiGroundColor: new THREE.Color('#6b5a42'),
    cloudColor: new THREE.Color('#ffffff'),
    sunIntensity: 1.25,
    ambientIntensity: 0.42,
    hemiIntensity: 0.38,
    moonIntensity: 0,
  };

  function fitShadowToPlot(widthM: number, heightM: number): void {
    // Tightly bound the directional shadow frustum to the plot's bounding radius
    // + structure height margin, scaling normalBias to world texel width so
    // shadows anchor cleanly to posts/beds with zero peter-panning or acne.
    const radius = Math.max(7, Math.hypot(widthM * 0.5, heightM * 0.5) + 3.5);
    const cam = sunLight.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = Math.max(10, SUN_DISTANCE - radius * 2.0);
    cam.far = SUN_DISTANCE + radius * 2.0;
    const texelW = (radius * 2) / Math.max(512, sunLight.shadow.mapSize.x);
    sunLight.shadow.bias = -0.00018;
    sunLight.shadow.normalBias = Math.max(0.014, Math.min(0.048, texelW * 1.15));
    cam.updateProjectionMatrix();
  }

  function update(timeOfDay: number, cloudCover01 = 0, sealed = false) {
    const t = Math.max(0, Math.min(1, timeOfDay));

    // Warped clock: sun elevation follows sin(u·π) so the daylight window is
    // [DAY_START, DAY_START + DAY_LENGTH] with a long golden-hour tail.
    const u = (t - DAY_START) / DAY_LENGTH;
    const theta = u * Math.PI;
    scratch.sunDir.set(Math.cos(theta), Math.sin(theta), 0.38).normalize();
    const yn = scratch.sunDir.y;
    const alt = Math.max(0, yn);

    const dayF = THREE.MathUtils.smoothstep(alt, 0.0, 0.45);
    const glow = Math.exp(-(yn * yn) / (HORIZON_WARM * HORIZON_WARM));
    const wDay = dayF;
    const wTwil = (1 - dayF) * glow;
    const wMorn = t < 0.5 ? wTwil : 0;
    const wEve = t < 0.5 ? 0 : wTwil;
    const wNight = Math.max(0, 1 - wDay - wTwil);

    blendInto(scratch.top, PAL_NIGHT.top, wNight, PAL_MORN.top, wMorn, PAL_EVE.top, wEve, PAL_DAY.top, wDay);
    blendInto(scratch.horizon, PAL_NIGHT.horizon, wNight, PAL_MORN.horizon, wMorn, PAL_EVE.horizon, wEve, PAL_DAY.horizon, wDay);
    blendInto(scratch.bottom, PAL_NIGHT.bottom, wNight, PAL_MORN.bottom, wMorn, PAL_EVE.bottom, wEve, PAL_DAY.bottom, wDay);
    blendInto(scratch.ambient, PAL_NIGHT.ambient, wNight, PAL_MORN.ambient, wMorn, PAL_EVE.ambient, wEve, PAL_DAY.ambient, wDay);
    blendInto(scratch.sun, PAL_NIGHT.sun, wNight, PAL_MORN.sun, wMorn, PAL_EVE.sun, wEve, PAL_DAY.sun, wDay);
    blendInto(scratch.hemiGround, PAL_NIGHT.hemiGround, wNight, PAL_MORN.hemiGround, wMorn, PAL_EVE.hemiGround, wEve, PAL_DAY.hemiGround, wDay);
    blendInto(scratch.cloud, PAL_NIGHT.cloud, wNight, PAL_MORN.cloud, wMorn, PAL_EVE.cloud, wEve, PAL_DAY.cloud, wDay);

    if (cloudCover01 > 0.01) {
      const k = cloudCover01 * cloudCover01 * (1 - 0.15 * cloudCover01);
      for (const c of [scratch.top, scratch.horizon, scratch.bottom, scratch.cloud] as const) {
        const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        overcastGrey.setRGB(lum, lum, lum);
        c.lerp(overcastGrey, Math.min(0.92, k * 1.1));
      }
    }

    material.uniforms.uTopColor!.value.copy(scratch.top);
    material.uniforms.uHorizonColor!.value.copy(scratch.horizon);
    material.uniforms.uBottomColor!.value.copy(scratch.bottom);
    material.uniforms.uSunColor!.value.copy(scratch.sun);
    material.uniforms.uSunDirection!.value.copy(scratch.sunDir);
    material.uniforms.uNightWeight!.value = wNight * (1 - cloudCover01 * 0.85);
    material.uniforms.uSealed!.value = sealed ? 1 : 0;

    // Physically calibrated clear-sky sun-to-sky irradiance ratio (diffuse/direct
    // ~0.12-0.16 under AgX): strong warm directional sunlight casting readable
    // shadows against cool sky-blue hemisphere fill; overcast smoothly shifts
    // energy from direct sun into diffuse sky fill.
    const sunI = Math.max(2.95 * dayF, 0.78 * glow * glow) * (1 - 0.62 * cloudCover01);
    const ambientI = (0.09 + 0.04 * dayF) * (1 + 0.45 * cloudCover01);
    const hemiI = (0.19 + 0.27 * dayF) * (1 + 0.18 * cloudCover01);
    const moonI = 0.16 * (1 - THREE.MathUtils.smoothstep(yn, -0.12, 0.1));

    sunLight.position.copy(scratch.sunDir).multiplyScalar(SUN_DISTANCE);
    sunLight.color.copy(scratch.sun);
    // A sealed roof must not glow with leaked directional sunlight or moonlight:
    // zero both so interiors read as lit by ambient/hemisphere + fixtures only.
    sunLight.intensity = sealed ? 0 : sunI;
    moonLight.intensity = sealed ? 0 : moonI;

    state.timeOfDay = t;
    state.sunDirection.copy(scratch.sunDir);
    state.sunColor.copy(scratch.sun);
    state.ambientColor.copy(scratch.ambient);
    state.horizonColor.copy(scratch.horizon);
    // Use sky dome top-to-horizon blend for cool overhead sky bounce (not white horizon)
    state.hemiSkyColor.copy(scratch.top).lerp(scratch.horizon, 0.42);
    state.hemiGroundColor.copy(scratch.hemiGround);
    state.cloudColor.copy(scratch.cloud);
    state.sunIntensity = sealed ? 0 : sunI;
    state.ambientIntensity = ambientI;
    state.hemiIntensity = hemiI;
    state.moonIntensity = sealed ? 0 : moonI;
  }

  update(0.5);

  function dispose() {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
    sunLight.target.removeFromParent();
    sunLight.removeFromParent();
    moonLight.removeFromParent();
  }

  return { mesh, sunLight, moonLight, state, fitShadowToPlot, update, dispose };
}
