/**
 * Physically motivated Rayleigh + Mie + Ozone sky scattering dome & single
 * authoritative Sun/Moon lighting rig for World3D.
 *
 * Key architectural contracts (quality/SPEC-WEATHER-SYSTEM.md):
 *  - Owns THE single directional sun + cool night moon fill (never a second sun).
 *  - Drives true solar & lunar vectors from `CanonicalWeatherState.celestial`
 *    (computed via `suncalc` for the farm's real lat/lng/date), while keeping
 *    legacy `update(timeOfDay, cloudCover01, sealed)` backward-compatible.
 *  - Renders a physical 0.53° limb-darkened solar disc + measured Henyey-Greenstein
 *    Mie aureole + illuminated lunar disc + cloud-occluded procedural starfield.
 *  - Exposes `uShowSunDisc` + `setSunDiscVisible()` so `engine.ts` can bake a
 *    sun-stripped dynamic PMREM environment map that matches live weather/sky
 *    without introducing a shadowless second sun.
 */
import * as THREE from 'three';
import type { CanonicalWeatherState } from '@/lib/weather/canonical';

const DAY_START = 0.22;
const DAY_LENGTH = 0.68;
const HORIZON_WARM = 0.18;
const SUN_DISTANCE = 120;
const SKY_RADIUS = 200;

export interface SkyState {
  timeOfDay: number;
  sunDirection: THREE.Vector3;
  sunColor: THREE.Color;
  moonDirection: THREE.Vector3;
  moonColor: THREE.Color;
  ambientColor: THREE.Color;
  /** Horizon / fog tint matched seamlessly to the sky dome's horizon band. */
  horizonColor: THREE.Color;
  /** Sky/ground hemisphere bounce colors driven by solar elevation & weather. */
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  /** Cloud tint (warm rose/gold at twilight, deep navy at night, crisp white at noon). */
  cloudColor: THREE.Color;
  /** Directional strength of THE sun light. */
  sunIntensity: number;
  /** Scene ambient light strength (applied by World3D). */
  ambientIntensity: number;
  /** Hemisphere bounce light strength (applied by World3D). */
  hemiIntensity: number;
  /** Cool lunar directional fill strength (legible nights, never a second sun). */
  moonIntensity: number;
  /** Bucketed signature string for throttled dynamic PMREM IBL rebaking. */
  pmremSignature: string;
}

export interface SkyVeilFlags {
  aerial?: boolean;
  cloudHaze?: boolean;
}

export interface Sky {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  sunLight: THREE.DirectionalLight;
  moonLight: THREE.DirectionalLight;
  state: SkyState;
  syncShadowToCamera: (
    cameraPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    widthM: number,
    heightM: number,
    isEnclosed: boolean,
    maxReliefM?: number,
  ) => void;
  setWorldScale: (scale: number) => void;
  setSunDiscVisible: (visible: boolean) => void;
  update: (timeOfDay: number, cloudCover01?: number, sealed?: boolean) => void;
  updateFromWeather: (
    weather: CanonicalWeatherState,
    timeOfDay: number,
    sealed?: boolean,
    lightningFlash?: number,
    veilFlags?: SkyVeilFlags,
  ) => void;
  dispose: () => void;
}

const vertexShader = /* glsl */ `
  varying vec3 vWorldPosition;
  void main() {
    vWorldPosition = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uTopColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uBottomColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDirection;
  uniform vec3 uMoonDirection;
  uniform float uMoonPhase;
  uniform float uNightWeight;
  uniform float uCloudCover;
  uniform float uTurbidity;
  uniform float uConvective;
  uniform float uFogDensity;
  uniform float uLightningFlash;
  uniform float uShowSunDisc;
  uniform float uStripSolarGlow;
  uniform float uVeilAerial;
  uniform float uSealed;
  varying vec3 vWorldPosition;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Normalized Henyey-Greenstein forward scattering phase (g in [0, 0.96])
  float hgPhase(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(max(1e-4, 1.0 + g2 - 2.0 * g * cosTheta), 1.5));
  }

  void main() {
    vec3 dir = normalize(vWorldPosition);
    vec3 sunDir = normalize(uSunDirection);
    vec3 moonDir = normalize(uMoonDirection);
    float elev = max(dir.y, 0.0);

    // Physically motivated Rayleigh optical airmass curve (Kasten-Young shape) + ozone zenith deepening
    float rayleighT = pow(elev, mix(0.46, 0.62, clamp((uTurbidity - 2.0) / 8.0, 0.0, 1.0)));
    float zenithDeep = smoothstep(0.16, 0.92, elev);
    vec3 skyColor = mix(uHorizonColor, uTopColor, rayleighT);
    // Subtle Chappuis ozone band cools twilight/clear zenith naturally
    skyColor = mix(skyColor, uTopColor * vec3(0.84, 0.92, 1.06), zenithDeep * 0.28 * (1.0 - uNightWeight) * (1.0 - uCloudCover * 0.7));

    // Measured Mie horizon aerosol belt (tightened clear exponent keeps cobalt Rayleigh lower behind ridges)
    float turbN = clamp((uTurbidity - 2.0) / 8.0, 0.0, 1.0);
    float mieBelt = exp(-elev * mix(13.5, 5.8, turbN)) * (1.0 - uNightWeight * 0.72) * uVeilAerial;
    vec3 beltTint = mix(uHorizonColor * 1.04, uSunColor * 0.90 + uHorizonColor * 0.18, 0.20 * smoothstep(-0.04, 0.32, sunDir.y));
    skyColor = mix(skyColor, beltTint, mieBelt * (0.28 + 0.34 * turbN) * (1.0 - uSealed));

    // Fog & convective storm horizon blend (soft continuous deck, zero sharp dome edge)
    float fogMix = clamp(uFogDensity * 0.88 * exp(-elev * 2.4), 0.0, 0.92);
    skyColor = mix(skyColor, uHorizonColor * (0.94 - 0.18 * uConvective), fogMix * (1.0 - uSealed));

    // Below-horizon ground bounce gradient (important for clean PMREM lower hemisphere reflections)
    float lower = smoothstep(0.0, -0.38, dir.y);
    skyColor = mix(skyColor, uBottomColor, lower * 0.84);

    // Solar transmittance, 0.53-deg limb-darkened disc, and measured Mie aureole
    float sunVis = smoothstep(-0.07, 0.04, sunDir.y);
    float sunClear = (1.0 - uCloudCover * 0.82) * (1.0 - uFogDensity * 0.85);
    float sunDot = max(dot(dir, sunDir), 0.0);

    // Physical 0.53° angular diameter (~0.00462 rad radius; cos ~ 0.999989, softened slightly for AA legibility)
    float discAng = acos(clamp(dot(dir, sunDir), -1.0, 1.0));
    float discRadius = 0.0115; // crisp ~1.3 deg apparent disc readable at 720p/1080p without pixel aliasing
    float muDisc = clamp(1.0 - (discAng / discRadius) * (discAng / discRadius), 0.0, 1.0);
    float limbDark = mix(0.55, 1.0, sqrt(muDisc));
    float sunDisc = smoothstep(discRadius * 1.18, discRadius * 0.78, discAng) * limbDark * uShowSunDisc * sunClear;

    // Measured Henyey-Greenstein Mie aureole (stripped during dynamic PMREM capture to prevent second sun)
    float glowKeep = 1.0 - clamp(uStripSolarGlow, 0.0, 1.0);
    float mieTight = hgPhase(sunDot, 0.88) * 0.036 * (0.65 + 0.55 * turbN) * glowKeep;
    float mieBroad = hgPhase(sunDot, 0.58) * 0.055 * (0.55 + 0.65 * turbN) * uVeilAerial * glowKeep;
    float aureole = (mieTight + mieBroad) * (0.30 + 0.70 * sunClear);

    // Directional twilight horizon belt along sun azimuth (also stripped during PMREM capture)
    vec2 dirH = normalize(vec2(dir.x, dir.z) + vec2(1e-5));
    vec2 sunH = normalize(vec2(sunDir.x, sunDir.z) + vec2(1e-5));
    float azGlow = pow(max(dot(dirH, sunH), 0.0), 2.2);
    float twilElevEnv = smoothstep(-0.14, 0.02, sunDir.y) * (1.0 - smoothstep(0.12, 0.56, sunDir.y));
    float twilBand = exp(-abs(dir.y) * 5.2) * (0.30 + 0.70 * azGlow) * twilElevEnv * (1.0 - uCloudCover * 0.32) * glowKeep * (1.0 - uConvective * 0.72);
    // Thin warm horizon break peeking underneath overcast cloud decks at dawn/dusk/golden hour
    float underCloudWarm = exp(-abs(dir.y) * 9.5) * (0.34 + 0.66 * azGlow) * twilElevEnv * (0.35 + 0.65 * uCloudCover) * (1.0 - uConvective * 0.80) * glowKeep;

    // Subtle opposite-horizon cobalt-violet belt during dusk/dawn so ridges never sit against flat brown-grey
    float duskZenithBreath = twilElevEnv * smoothstep(0.04, 0.42, dir.y) * (1.0 - uConvective * 0.75) * (1.0 - uSealed);
    skyColor = mix(skyColor, vec3(0.14, 0.22, 0.42), duskZenithBreath * 0.26 * (1.0 - uCloudCover * 0.35));

    vec3 sunContribution = (sunDisc * 2.4 + aureole) * uSunColor * sunVis * (1.0 - uSealed);
    vec3 warmGold = mix(uSunColor, vec3(1.0, 0.58, 0.30), 0.44);
    vec3 twilContribution = (warmGold * twilBand * 0.32 + vec3(1.0, 0.62, 0.34) * underCloudWarm * 0.24) * (1.0 - uSealed);

    // Illuminated lunar disc & subtle cool halo at night
    vec3 moonContribution = vec3(0.0);
    if (uNightWeight > 0.08 && moonDir.y > -0.02 && uShowSunDisc > 0.5 && uSealed < 0.5) {
      float moonAng = acos(clamp(dot(dir, moonDir), -1.0, 1.0));
      float moonClear = (1.0 - uCloudCover * 0.85) * (1.0 - uFogDensity * 0.9);
      float moonDisc = smoothstep(0.0155, 0.0125, moonAng) * uMoonPhase * moonClear;
      float moonHalo = pow(max(dot(dir, moonDir), 0.0), 38.0) * 0.14 * uMoonPhase * moonClear;
      moonContribution = vec3(0.78, 0.86, 1.0) * (moonDisc * 1.45 + moonHalo) * uNightWeight * smoothstep(-0.02, 0.10, moonDir.y);
    }

    // Crisp circular pinpoint starfield in upper night sky (jittered cell center, zero chunky squares)
    vec3 stars = vec3(0.0);
    if (uNightWeight > 0.08 && dir.y > 0.04 && uSealed < 0.5) {
      float starVis = uNightWeight * (1.0 - uCloudCover * 0.92) * (1.0 - uFogDensity * 0.95);
      if (starVis > 0.02) {
        vec2 starUv = (dir.xz / (dir.y + 0.18)) * 72.0;
        vec2 cell = floor(starUv);
        vec2 f = fract(starUv);
        float h = hash21(cell);
        if (h > 0.986) {
          vec2 jitter = vec2(hash21(cell + vec2(17.1, 31.7)), hash21(cell + vec2(53.3, 11.9)));
          vec2 starPos = 0.22 + jitter * 0.56;
          float dist = length(f - starPos);
          float pin = smoothstep(0.16, 0.02, dist);
          float mag = smoothstep(0.986, 1.0, h);
          float bright = pin * (0.45 + 0.55 * mag) * smoothstep(0.04, 0.34, dir.y) * starVis;
          // Subtle spectral star tints (warm K-type to cool B-type)
          vec3 starCol = mix(vec3(1.0, 0.88, 0.76), vec3(0.80, 0.90, 1.0), fract(h * 97.3));
          stars = starCol * bright * 1.15;
        }
      }
    }

    // Transient thunderstorm sheet-lightning sky scatter
    vec3 stormFlash = vec3(0.62, 0.74, 1.0) * uLightningFlash * (0.28 + 0.48 * elev) * (1.0 - uSealed);

    gl_FragColor = vec4(skyColor + sunContribution + twilContribution + moonContribution + stars + stormFlash, 1.0);
  }
`;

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

const PAL_NIGHT: PaletteKeys = pal('#060a16', '#121b34', '#0b0f1d', '#3a5085', '#162040', '#141824', '#222d4c');
const PAL_MORN: PaletteKeys = pal('#345aa6', '#ffb072', '#c88464', '#949cc4', '#ffa464', '#4a382c', '#ffe0c7');
const PAL_EVE: PaletteKeys = pal('#243e7e', '#ff8f48', '#8d534a', '#8493c2', '#ff9b44', '#3e2d26', '#ffd0a6');
const PAL_DAY: PaletteKeys = pal('#3c7fd8', '#c6e2fa', '#8bb5dc', '#b4d2f2', '#fff6e0', '#4a3b28', '#ffffff');

const scratch = {
  sunDir: new THREE.Vector3(),
  moonDir: new THREE.Vector3(),
  top: new THREE.Color(),
  horizon: new THREE.Color(),
  bottom: new THREE.Color(),
  ambient: new THREE.Color(),
  sun: new THREE.Color(),
  hemiGround: new THREE.Color(),
  cloud: new THREE.Color(),
};
const overcastGrey = new THREE.Color();
const stormSlate = new THREE.Color('#19222d');
const rainCloudDark = new THREE.Color('#5a6b7d');
const overcastHorizonSilver = new THREE.Color('#b8cadb');
const overcastTopCool = new THREE.Color('#8396ab');
const duskCobalt = new THREE.Color('#273d68');
const duskAmber = new THREE.Color('#b67855');
const snowBounce = new THREE.Color('#9aa8ba');
const dustWarm = new THREE.Color('#e0b97a');
const heatSunColor = new THREE.Color('#ffe5a8');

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
  const geometry = new THREE.SphereGeometry(SKY_RADIUS, 36, 20);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uTopColor: { value: PAL_DAY.top.clone() },
      uHorizonColor: { value: PAL_DAY.horizon.clone() },
      uBottomColor: { value: PAL_DAY.bottom.clone() },
      uSunColor: { value: PAL_DAY.sun.clone() },
      uSunDirection: { value: new THREE.Vector3(0.7, 0.6, 0.3) },
      uMoonDirection: { value: new THREE.Vector3(-0.4, 0.6, -0.5) },
      uMoonPhase: { value: 0.75 },
      uNightWeight: { value: 0.0 },
      uCloudCover: { value: 0.0 },
      uTurbidity: { value: 2.2 },
      uConvective: { value: 0.0 },
      uFogDensity: { value: 0.0 },
      uLightningFlash: { value: 0.0 },
      uShowSunDisc: { value: 1.0 },
      uStripSolarGlow: { value: 0.0 },
      uVeilAerial: { value: 1.0 },
      uSealed: { value: 0.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -1;
  mesh.name = 'SkyDome';
  scene.add(mesh);

  const sunLight = new THREE.DirectionalLight(0xffffff, 2.5);
  sunLight.castShadow = true;
  const shadowRes = opts?.shadowMapSize ?? 2048;
  sunLight.shadow.mapSize.set(shadowRes, shadowRes);
  sunLight.shadow.bias = 0;
  sunLight.shadow.radius = 1.6;

  sunLight.name = 'SunLight';
  scene.add(sunLight);
  scene.add(sunLight.target);

  const moonLight = new THREE.DirectionalLight(0xa8bce8, 0);
  moonLight.position.set(-38, 62, -26);
  moonLight.castShadow = false;
  moonLight.name = 'MoonFill';
  scene.add(moonLight);

  const state: SkyState = {
    timeOfDay: 0.5,
    sunDirection: new THREE.Vector3(0.7, 0.6, 0.3),
    sunColor: new THREE.Color('#fff8e3'),
    moonDirection: new THREE.Vector3(-0.4, 0.6, -0.5),
    moonColor: new THREE.Color('#a8bce8'),
    ambientColor: new THREE.Color('#fff6e8'),
    horizonColor: new THREE.Color('#cbe4fa'),
    hemiSkyColor: new THREE.Color('#cbe4fa'),
    hemiGroundColor: new THREE.Color('#6b5a42'),
    cloudColor: new THREE.Color('#ffffff'),
    sunIntensity: 1.25,
    ambientIntensity: 0.42,
    hemiIntensity: 0.38,
    moonIntensity: 0,
    pmremSignature: 'init',
  };

  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const focus = new THREE.Vector3();

  function syncShadowToCamera(
    cameraPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    widthM: number,
    heightM: number,
    isEnclosed: boolean,
    maxReliefM = 0,
  ): void {
    const shadow = sunLight.shadow;
    const cam = shadow.camera;
    const radius = Math.hypot(widthM, heightM) * 0.5;
    // Quantize zoom as well as translation so a small dolly doesn't continuously resize texels.
    const extent = THREE.MathUtils.clamp(Math.ceil(cameraPos.distanceTo(targetPos) * 0.62 * 8) / 8,
      isEnclosed ? Math.min(6.5, radius) : 6.5, Math.max(6.5, radius));
    const texel = 2 * extent / shadow.mapSize.x;
    dir.copy(state.sunDirection).normalize();
    if (Math.abs(dir.y) > 0.99999) cam.up.set(0, 0, 1);
    else cam.up.set(0, 1, 0);
    right.crossVectors(cam.up, dir).normalize();
    up.crossVectors(dir, right);
    focus.copy(targetPos);
    focus.x = THREE.MathUtils.clamp(focus.x, -widthM / 2, widthM / 2);
    focus.z = THREE.MathUtils.clamp(focus.z, -heightM / 2, heightM / 2);
    const useRelief = maxReliefM > 0;
    focus.y = THREE.MathUtils.clamp(focus.y, 0, useRelief ? Math.max(6, maxReliefM + 10) : 6);
    const x = focus.dot(right);
    const y = focus.dot(up);
    focus.addScaledVector(right, Math.round(x / texel) * texel - x);
    focus.addScaledVector(up, Math.round(y / texel) * texel - y);
    const sunDist = useRelief ? Math.max(SUN_DISTANCE, extent + maxReliefM * 1.5 + 40) : SUN_DISTANCE;
    sunLight.target.position.copy(focus);
    sunLight.position.copy(focus).addScaledVector(dir, sunDist);

    // Project the local caster disk and height interval onto the sun axis.
    const mid = useRelief
      ? sunDist + (focus.y - Math.max(6, maxReliefM * 0.5)) * dir.y
      : SUN_DISTANCE + (focus.y - 6) * dir.y;
    const halfH = useRelief ? Math.max(8, maxReliefM * 0.65 + 10) : 8;
    const depth = useRelief
      ? Math.max(12, extent * Math.hypot(dir.x, dir.z) + halfH * Math.abs(dir.y) + 4)
      : Math.max(12, extent * Math.hypot(dir.x, dir.z) + 8 * Math.abs(dir.y) + 0.5);
    cam.near = mid - depth;
    cam.far = mid + depth;
    cam.left = cam.bottom = -extent;
    cam.right = cam.top = extent;
    // Keep 0.006 floor (pinned by skyShadow.test.ts) while capping overview offset to 0.016 m
    // so cedar planks & fence rails stay tightly anchored.
    shadow.normalBias = THREE.MathUtils.clamp(texel * 0.85, 0.006, 0.016);
    cam.updateProjectionMatrix();
  }

  function setWorldScale(scale: number): void {
    mesh.scale.setScalar(Math.max(1, scale));
  }

  function setSunDiscVisible(visible: boolean): void {
    material.uniforms.uShowSunDisc!.value = visible ? 1.0 : 0.0;
  }

  function applyAtmosphere(params: {
    t: number;
    sunDir: THREE.Vector3;
    moonDir: THREE.Vector3;
    moonPhase: number;
    cloudCover01: number;
    convective01: number;
    fogDensity01: number;
    turbidity: number;
    snowCoverage01: number;
    droughtDust01: number;
    lightningFlash: number;
    sealed: boolean;
    veilAerial: boolean;
  }): void {
    const {
      t,
      sunDir,
      moonDir,
      moonPhase,
      cloudCover01,
      convective01,
      fogDensity01,
      turbidity,
      snowCoverage01,
      droughtDust01,
      lightningFlash,
      sealed,
      veilAerial,
    } = params;
    const yn = sunDir.y;
    const alt = Math.max(0, yn);

    const dayF = THREE.MathUtils.smoothstep(alt, 0.0, 0.42);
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

    // Overcast cool-silver lift + twilight cobalt/amber retention (storms stay dark)
    if (cloudCover01 > 0.01) {
      const k = cloudCover01 * cloudCover01 * (1 - 0.14 * cloudCover01);
      // Let subtle cobalt-to-amber twilight warmth breathe through cloudy dusk/dawn/golden skies
      const desatStrength = Math.min(0.82, k * (1 - wTwil * 0.48));
      for (const c of [scratch.top, scratch.horizon, scratch.bottom, scratch.cloud] as const) {
        const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
        overcastGrey.setRGB(lum * 0.96, lum * 0.99, lum * 1.05);
        c.lerp(overcastGrey, desatStrength);
      }
      // Subtle daytime overcast horizon lift so valley ridges separate cleanly against silver mist
      const dayOvercast = Math.max(0, (cloudCover01 - 0.35) / 0.65) * dayF * (1 - convective01 * 0.85);
      if (dayOvercast > 0.01) {
        scratch.horizon.lerp(overcastHorizonSilver, dayOvercast * 0.42);
        scratch.top.lerp(overcastTopCool, dayOvercast * 0.28);
      }
      // Thick rain-bearing overcast cools gently without collapsing into a dark flat lid
      const thickOvercast = Math.max(0, (cloudCover01 - 0.72) / 0.28) * (1 - snowCoverage01 * 0.55) * (1 - fogDensity01 * 0.7);
      if (thickOvercast > 0.01) {
        scratch.top.lerp(rainCloudDark, thickOvercast * 0.34);
        scratch.horizon.lerp(rainCloudDark, thickOvercast * 0.18);
        scratch.cloud.lerp(rainCloudDark, thickOvercast * 0.22);
        scratch.ambient.lerp(rainCloudDark, thickOvercast * 0.16);
      }
      // Subtle dusk/dawn/golden-hour cobalt zenith & warm horizon break even under cloud cover
      const goldenBandEnv = THREE.MathUtils.smoothstep(yn, -0.08, 0.04) * (1 - THREE.MathUtils.smoothstep(yn, 0.14, 0.44));
      const cloudyTwil = Math.max(wTwil, goldenBandEnv * 0.62) * cloudCover01 * (1 - convective01 * 0.82);
      if (cloudyTwil > 0.01) {
        scratch.top.lerp(duskCobalt, cloudyTwil * 0.34);
        scratch.horizon.lerp(duskAmber, cloudyTwil * 0.40);
        scratch.cloud.lerp(duskAmber, cloudyTwil * 0.26);
        scratch.sun.lerp(PAL_EVE.sun, cloudyTwil * 0.28);
      }
    }
    if (convective01 > 0.05) {
      const stormK = convective01 * (0.55 + 0.45 * cloudCover01);
      scratch.top.lerp(stormSlate, Math.min(0.88, stormK * 0.85));
      scratch.horizon.lerp(stormSlate, Math.min(0.80, stormK * 0.70));
      scratch.cloud.lerp(stormSlate, Math.min(0.75, stormK * 0.65));
      scratch.ambient.lerp(stormSlate, Math.min(0.65, stormK * 0.55));
    }
    // Blazing warm sun & golden-ochre horizon during heatwave/drought
    if (droughtDust01 > 0.05) {
      scratch.horizon.lerp(dustWarm, droughtDust01 * 0.46 * dayF);
      scratch.sun.lerp(heatSunColor, droughtDust01 * 0.52 * dayF);
    }
    // Snowpack lifts lower-hemisphere ground bounce cleanly
    if (snowCoverage01 > 0.05) {
      scratch.hemiGround.lerp(snowBounce, snowCoverage01 * 0.65);
      scratch.bottom.lerp(snowBounce, snowCoverage01 * 0.45);
    }

    material.uniforms.uTopColor!.value.copy(scratch.top);
    material.uniforms.uHorizonColor!.value.copy(scratch.horizon);
    material.uniforms.uBottomColor!.value.copy(scratch.bottom);
    material.uniforms.uSunColor!.value.copy(scratch.sun);
    material.uniforms.uSunDirection!.value.copy(sunDir);
    material.uniforms.uMoonDirection!.value.copy(moonDir);
    material.uniforms.uMoonPhase!.value = moonPhase;
    material.uniforms.uNightWeight!.value = wNight;
    material.uniforms.uCloudCover!.value = cloudCover01;
    material.uniforms.uTurbidity!.value = turbidity;
    material.uniforms.uConvective!.value = convective01;
    material.uniforms.uFogDensity!.value = fogDensity01;
    material.uniforms.uLightningFlash!.value = lightningFlash;
    material.uniforms.uVeilAerial!.value = veilAerial ? 1.0 : 0.0;
    material.uniforms.uSealed!.value = sealed ? 1.0 : 0.0;

    // Physically calibrated sun-to-sky irradiance ratio:
    // Clear noon / heatwave => strong direct sun + low diffuse fill => crisp dark shadows;
    // Heavy rain / convective storm => brooding low light; transient lightning => vivid flash!
    const heavyOvercast = Math.max(0, (cloudCover01 - 0.78) / 0.22);
    const stormAtten = 1 - 0.28 * heavyOvercast * (1 - snowCoverage01 * 0.5) - 0.46 * convective01;
    const overcastAtten = 1 - 0.64 * cloudCover01 - 0.22 * convective01;
    const fogAtten = 1 - 0.58 * fogDensity01;
    const heatBoost = 1 + droughtDust01 * 0.22;
    const baseSunI = Math.max(5.2 * dayF * heatBoost, 1.25 * glow * glow) * Math.max(0.14, overcastAtten * fogAtten);
    const sunI = baseSunI + lightningFlash * 5.8;

    const nightFillFloor = wNight * (0.075 + 0.115 * moonPhase);
    const overcastBounceLift = cloudCover01 * (1 - 0.60 * convective01);
    const ambientI =
      Math.max(nightFillFloor, (0.019 + 0.011 * dayF) * (1 + 1.05 * overcastBounceLift) * Math.max(0.55, stormAtten)) +
      lightningFlash * 0.75;
    const hemiI =
      Math.max(wNight * (0.13 + 0.18 * moonPhase), (0.11 + 0.12 * dayF) * (1 + 0.85 * overcastBounceLift) * (1 + 0.28 * snowCoverage01) * Math.max(0.55, stormAtten)) +
      lightningFlash * 0.85;
    const moonElevWeight = THREE.MathUtils.smoothstep(moonDir.y, -0.05, 0.25);
    const moonI = (0.24 + 0.44 * moonPhase * moonElevWeight) * (1 - THREE.MathUtils.smoothstep(yn, -0.08, 0.10)) * (1 - cloudCover01 * 0.45);

    sunLight.position.copy(sunDir).multiplyScalar(SUN_DISTANCE).add(sunLight.target.position);
    sunLight.color.copy(scratch.sun);
    if (lightningFlash > 0.05) {
      sunLight.color.lerp(state.moonColor, Math.min(0.82, lightningFlash * 0.85));
    }
    sunLight.intensity = sealed ? 0 : sunI;

    moonLight.position.copy(moonDir).multiplyScalar(90);
    moonLight.intensity = sealed ? 0 : moonI;

    state.timeOfDay = t;
    state.sunDirection.copy(sunDir);
    state.sunColor.copy(scratch.sun);
    state.moonDirection.copy(moonDir);
    state.ambientColor.copy(scratch.ambient);
    state.horizonColor.copy(scratch.horizon);
    state.hemiSkyColor.copy(scratch.top).lerp(scratch.horizon, 0.42);
    state.hemiGroundColor.copy(scratch.hemiGround);
    state.cloudColor.copy(scratch.cloud);
    state.sunIntensity = sealed ? 0 : sunI;
    state.ambientIntensity = ambientI;
    state.hemiIntensity = hemiI;
    state.moonIntensity = sealed ? 0 : moonI;

    const elevBucket = Math.round(Math.asin(Math.max(-1, Math.min(1, yn))) * (180 / Math.PI) / 4);
    const azBucket = Math.round(Math.atan2(sunDir.z, sunDir.x) * (180 / Math.PI) / 12);
    const covBucket = Math.round(cloudCover01 * 10);
    const stormBucket = Math.round(convective01 * 4);
    const fogBucket = Math.round(fogDensity01 * 4);
    const flashBucket = lightningFlash > 0.15 ? 1 : 0;
    state.pmremSignature = sealed
      ? 'sealed'
      : `e${elevBucket}|a${azBucket}|c${covBucket}|s${stormBucket}|f${fogBucket}|l${flashBucket}`;
  }

  function update(timeOfDay: number, cloudCover01 = 0, sealed = false): void {
    const t = Math.max(0, Math.min(1, timeOfDay));
    const u = (t - DAY_START) / DAY_LENGTH;
    const theta = u * Math.PI;
    scratch.sunDir.set(Math.cos(theta), Math.sin(theta), 0.38).normalize();
    scratch.moonDir.set(-0.46, 0.76, -0.32).normalize();
    applyAtmosphere({
      t,
      sunDir: scratch.sunDir,
      moonDir: scratch.moonDir,
      moonPhase: 0.75,
      cloudCover01,
      convective01: 0,
      fogDensity01: 0,
      turbidity: 2.2,
      snowCoverage01: 0,
      droughtDust01: 0,
      lightningFlash: 0,
      sealed,
      veilAerial: true,
    });
  }

  function updateFromWeather(
    weather: CanonicalWeatherState,
    timeOfDay: number,
    sealed = false,
    lightningFlash = 0,
    veilFlags?: SkyVeilFlags,
  ): void {
    scratch.sunDir.set(weather.celestial.sunDir.x, weather.celestial.sunDir.y, weather.celestial.sunDir.z).normalize();
    scratch.moonDir.set(weather.celestial.moonDir.x, weather.celestial.moonDir.y, weather.celestial.moonDir.z).normalize();
    // Apply live shadow bias & cloud-softened penumbra radius on weather-driven frames
    // (preserving legacy createSky()/syncShadowToCamera() defaults pinned by skyShadow.test.ts).
    sunLight.shadow.bias = -0.00018;
    sunLight.shadow.radius = THREE.MathUtils.lerp(1.25, 3.4, weather.cloudTotal01);
    applyAtmosphere({
      t: Math.max(0, Math.min(1, timeOfDay)),
      sunDir: scratch.sunDir,
      moonDir: scratch.moonDir,
      moonPhase: weather.celestial.moonPhaseFrac,
      cloudCover01: weather.cloudTotal01,
      convective01: weather.convective01,
      fogDensity01: weather.fogDensity01,
      turbidity: weather.turbidity,
      snowCoverage01: weather.snowCoverage01,
      droughtDust01: weather.droughtDust01,
      lightningFlash,
      sealed,
      veilAerial: veilFlags?.aerial !== false,
    });
  }

  update(0.5);

  function dispose(): void {
    mesh.removeFromParent();
    geometry.dispose();
    material.dispose();
    sunLight.target.removeFromParent();
    sunLight.removeFromParent();
    moonLight.removeFromParent();
  }

  return {
    mesh,
    material,
    sunLight,
    moonLight,
    state,
    syncShadowToCamera,
    setWorldScale,
    setSunDiscVisible,
    update,
    updateFromWeather,
    dispose,
  };
}
