/**
 * Shared PBR material upgrades and world-space atmospheric/weather shader hub.
 *
 * Owns `WORLD_SHADER_UNIFORMS`, the single zero-allocation uniform table shared
 * across outdoor terrain (`realGround.ts`), enclosed ground, architectural
 * structures (`realStructures.ts`), botanical crops (`plants.ts`), pond water
 * (`water.ts`), countryside/valley (`atmosphere.ts`), clouds (`clouds.ts`),
 * glazing shells (`shells/*.ts`), and GPU precipitation (`weather-fx.ts`).
 */
import * as THREE from 'three';
import type { CanonicalWeatherState, WeatherDebugMode } from '@/lib/weather/canonical';
import { WEATHER_DEBUG_MODE_ID } from '@/lib/weather/canonical';
import type { PartitionedEnclosureWeather } from '@/lib/weather/enclosure';

export type VoxelMaterialRole = 'wood' | 'metal' | 'glass' | 'concrete' | 'mylar' | 'shell' | 'equipment';

/** Shared GPU uniforms driving cohesive clouds, wind, wetness, puddles, ripples,
 *  snow accumulation, frost, ice glaze, lightning, glazing droplets, and debug views. */
export const WORLD_SHADER_UNIFORMS = {
  // Legacy & core timing
  uCloudTime: { value: 0 },
  /** Real (or frozen) elapsed seconds for smooth GPU grass/foliage/ripple animation. */
  uWorldTime: { value: 0 },
  /** Wind intensity scalar (0.06 indoors .. 1.80 severe squall) derived from live weather. */
  uWindStrength: { value: 0.45 },
  /** 0 indoors or at night; ~0.18..0.38 on sunlit outdoor days. */
  uCloudShadowStrength: { value: 0.22 },
  /** 0 dry; up to 1 during rain/showers (darkens outdoor soil/wood & lowers roughness). */
  uWetness: { value: 0 },

  // Wave 2/3/4 coupled meteorological uniforms (mutated in place — zero per-frame allocs)
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
  uSunColor: { value: new THREE.Color('#fff5de') },
  uSkyHorizonColor: { value: new THREE.Color('#c6e2fa') },
  uSkyTopColor: { value: new THREE.Color('#3c7fd8') },
  uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, -0.5) },
  uMoonIntensity: { value: 0 },
  /** World-space horizontal advection velocity (m/s: +X East, +Z South). */
  uWindVec: { value: new THREE.Vector2(1.8, 0.9) },
  /** Smooth animated gust envelope scalar (0.65..1.65). */
  uGustPhase: { value: 1.0 },
  /** Integrated cloud advection offset shared 1:1 between clouds.ts & ground shadows. */
  uCloudOffset: { value: new THREE.Vector2(3.8, -5.4) },
  /** Low, mid, high cloud layer cover fractions (0..1 each). */
  uCloudCover3: { value: new THREE.Vector3(0.22, 0.14, 0.20) },
  /** Convective storm development 0..1 (cumulonimbus anvil & darkening). */
  uConvective01: { value: 0 },

  // Staggered surface weather response channels (0..1 unless dimensioned)
  uPuddleFill: { value: 0 },
  uRainRate: { value: 0 },
  uSnowCoverage: { value: 0 },
  uSnowDepthM: { value: 0 },
  uFrostRime: { value: 0 },
  uDewSheen: { value: 0 },
  uIceGlaze: { value: 0 },
  uPondIce: { value: 0 },
  uDroughtDust: { value: 0 },

  // Transient storm electrical flash
  uLightningFlash: { value: 0 },
  uLightningDir: { value: new THREE.Vector3(0.3, 0.85, -0.4) },

  // Glazed shell boundary response (greenhouse / hoophouse / cold-frame)
  uGlassRaindrops: { value: 0 },
  uGlassCondensation: { value: 0 },
  uGlassFrost: { value: 0 },
  uRoofSnowCap: { value: 0 },

  // Enclosure footprint exclusion rect (minX, minZ, maxX, maxZ) — blocks indoor precip/puddles
  uExclusionRect: { value: new THREE.Vector4(0, 0, 0, 0) },
  uHasExclusion: { value: 0 },

  // Diagnostic view mode (0 = final, 1..7 = mask/normal/veil debug views)
  uWeatherDebugMode: { value: 0 },
};

/** Legacy uniform updater kept backward-compatible for any simple caller. */
export function updateWorldShaderUniforms(
  time: number,
  windSpeedKmh: number,
  cloudCoverPct: number,
  sunElevation: number,
  outdoor: boolean,
  wetness01 = 0,
): void {
  const driftRate = 0.012 + Math.min(0.03, windSpeedKmh * 0.0008);
  WORLD_SHADER_UNIFORMS.uCloudTime.value = time * driftRate;
  WORLD_SHADER_UNIFORMS.uWorldTime.value = time;
  WORLD_SHADER_UNIFORMS.uWindStrength.value = outdoor
    ? Math.max(0.22, Math.min(1.65, 0.26 + windSpeedKmh / 22))
    : 0.06;
  const targetWet = outdoor ? Math.max(0, Math.min(1, wetness01)) : 0;
  WORLD_SHADER_UNIFORMS.uWetness.value += (targetWet - WORLD_SHADER_UNIFORMS.uWetness.value) * 0.08;
  if (!outdoor || sunElevation <= 0.04) {
    WORLD_SHADER_UNIFORMS.uCloudShadowStrength.value = 0;
    return;
  }
  const sunWeight = Math.min(1, (sunElevation - 0.04) / 0.35);
  const cover01 = Math.max(0, Math.min(1, cloudCoverPct / 100));
  const cloudMod = cover01 < 0.7 ? 0.16 + cover01 * 0.28 : Math.max(0.12, 0.36 - (cover01 - 0.7) * 0.65);
  WORLD_SHADER_UNIFORMS.uCloudShadowStrength.value = sunWeight * cloudMod;
}

function dampVal(current: number, target: number, lambda: number, dt: number, snap: boolean): number {
  if (snap || dt <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-lambda * Math.min(dt, 0.25)));
}

/**
 * Advance ALL shared weather GPU uniforms cleanly in place (zero per-frame allocations).
 * When `freezeClock` is true (`?fffreeze=1`), transitions snap directly to the
 * canonical target values so headless Gauntlet captures are 100% deterministic.
 */
export function updateWeatherShaderUniforms(args: {
  dt: number;
  time: number;
  weather: CanonicalWeatherState;
  partitioned: PartitionedEnclosureWeather;
  sunColor: THREE.Color;
  skyHorizonColor?: THREE.Color;
  skyTopColor?: THREE.Color;
  moonIntensity: number;
  lightningFlash: number;
  lightningDir?: THREE.Vector3;
  exclusionRect?: { minX: number; minZ: number; maxX: number; maxZ: number } | null;
  debugMode?: WeatherDebugMode;
  freezeClock?: boolean;
}): void {
  const { dt, time, weather, partitioned, sunColor, skyHorizonColor, skyTopColor, moonIntensity, lightningFlash, freezeClock = false } = args;
  const u = WORLD_SHADER_UNIFORMS;
  const { interior, boundary } = partitioned;
  const outdoor = interior.precipAllowed;
  const safeDt = freezeClock ? 0 : Math.max(0, Math.min(0.25, dt));

  u.uWorldTime.value = time;
  u.uSunDir.value.set(weather.celestial.sunDir.x, weather.celestial.sunDir.y, weather.celestial.sunDir.z);
  u.uSunColor.value.copy(sunColor);
  if (skyHorizonColor) u.uSkyHorizonColor.value.copy(skyHorizonColor);
  if (skyTopColor) u.uSkyTopColor.value.copy(skyTopColor);
  u.uMoonDir.value.set(weather.celestial.moonDir.x, weather.celestial.moonDir.y, weather.celestial.moonDir.z);
  u.uMoonIntensity.value = moonIntensity;

  // True 2D wind velocity & gust modulation (shared by clouds, rain, snow, grass, crops, water)
  const wx = weather.windVecX;
  const wz = weather.windVecZ;
  const windMag = Math.hypot(wx, wz);
  // Guarantee a subtle nonzero advection direction even in calm air so shader normalizations never divide by zero
  const dirX = windMag > 0.05 ? wx : 0.85;
  const dirZ = windMag > 0.05 ? wz : 0.52;
  u.uWindVec.value.set(dirX, dirZ);

  const gustWave =
    1.0 +
    weather.gustiness01 *
      (0.32 * Math.sin(time * 0.62) + 0.22 * Math.sin(time * 1.47 + 1.3) + 0.14 * Math.cos(time * 2.31));
  u.uGustPhase.value = Math.max(0.55, Math.min(1.85, gustWave));

  const targetWindStr = outdoor
    ? Math.max(0.18, Math.min(1.85, (0.20 + weather.windSpeedKmh / 20) * u.uGustPhase.value))
    : Math.max(0.03, Math.min(0.30, (0.20 + weather.windSpeedKmh / 20) * interior.interiorWindScale));
  u.uWindStrength.value = dampVal(u.uWindStrength.value, targetWindStr, 3.0, safeDt, freezeClock);

  // Unified cloud advection offset integrated from uWindVec (1:1 synced between clouds & ground shadows)
  if (freezeClock) {
    u.uCloudOffset.value.set(3.8 + dirX * 0.24, -5.4 + dirZ * 0.24);
    u.uCloudTime.value = time * 0.018;
  } else {
    const cloudAdvect = safeDt * 0.0085 * (0.45 + Math.min(18, windMag) * 0.28);
    const nx = dirX / Math.max(0.2, Math.hypot(dirX, dirZ));
    const nz = dirZ / Math.max(0.2, Math.hypot(dirX, dirZ));
    u.uCloudOffset.value.x += nx * cloudAdvect;
    u.uCloudOffset.value.y += nz * cloudAdvect;
    u.uCloudTime.value += safeDt * (0.012 + Math.min(0.035, weather.windSpeedKmh * 0.0008));
  }

  u.uCloudCover3.value.set(weather.cloudLow01, weather.cloudMid01, weather.cloudHigh01);
  u.uConvective01.value = dampVal(u.uConvective01.value, weather.convective01, 2.5, safeDt, freezeClock);

  // Coupled surface channels (strictly gated outdoors for ground/puddles/snow, always active for exterior roofs/glazing)
  u.uWetness.value = dampVal(u.uWetness.value, outdoor ? weather.surfaceWetness01 : 0, 2.2, safeDt, freezeClock);
  u.uPuddleFill.value = dampVal(u.uPuddleFill.value, interior.puddlesAllowed ? weather.puddleFill01 : 0, 1.8, safeDt, freezeClock);
  u.uRainRate.value = dampVal(u.uRainRate.value, outdoor ? weather.rainImpact01 : 0, 3.0, safeDt, freezeClock);
  u.uSnowCoverage.value = dampVal(u.uSnowCoverage.value, weather.snowCoverage01, 1.5, safeDt, freezeClock);
  u.uSnowDepthM.value = dampVal(u.uSnowDepthM.value, Math.min(0.32, weather.snowDepthM), 1.5, safeDt, freezeClock);
  u.uFrostRime.value = dampVal(u.uFrostRime.value, outdoor ? weather.frostRime01 : 0, 2.0, safeDt, freezeClock);
  u.uDewSheen.value = dampVal(u.uDewSheen.value, outdoor ? weather.dewSheen01 : 0, 2.0, safeDt, freezeClock);
  u.uIceGlaze.value = dampVal(u.uIceGlaze.value, outdoor ? weather.iceGlaze01 : 0, 2.0, safeDt, freezeClock);
  u.uPondIce.value = dampVal(u.uPondIce.value, outdoor ? weather.pondIce01 : 0, 1.5, safeDt, freezeClock);
  u.uDroughtDust.value = dampVal(u.uDroughtDust.value, outdoor ? weather.droughtDust01 : 0, 1.5, safeDt, freezeClock);

  // Glazed enclosure boundary channels
  u.uGlassRaindrops.value = dampVal(u.uGlassRaindrops.value, boundary.glassRaindrops01, 3.0, safeDt, freezeClock);
  u.uGlassCondensation.value = dampVal(u.uGlassCondensation.value, boundary.glassCondensation01, 2.0, safeDt, freezeClock);
  u.uGlassFrost.value = dampVal(u.uGlassFrost.value, boundary.glassFrost01, 2.0, safeDt, freezeClock);
  u.uRoofSnowCap.value = dampVal(u.uRoofSnowCap.value, boundary.roofSnowCap01, 1.5, safeDt, freezeClock);

  // Lightning flash
  u.uLightningFlash.value = Math.max(0, Math.min(1, lightningFlash));
  if (args.lightningDir) u.uLightningDir.value.copy(args.lightningDir);

  // Enclosure exclusion rect (used by precipitation & ground/splash exclusion)
  if (args.exclusionRect) {
    u.uExclusionRect.value.set(
      args.exclusionRect.minX,
      args.exclusionRect.minZ,
      args.exclusionRect.maxX,
      args.exclusionRect.maxZ,
    );
    u.uHasExclusion.value = 1;
  } else {
    u.uHasExclusion.value = 0;
  }

  // Diagnostic shader mode
  u.uWeatherDebugMode.value = WEATHER_DEBUG_MODE_ID[args.debugMode ?? 'final'];

  // Cloud shadow strength on sunlit terrain & foliage
  const sunElev = weather.celestial.sunDir.y;
  if (!outdoor || sunElev <= 0.04 || weather.fogDensity01 > 0.7) {
    u.uCloudShadowStrength.value = 0;
  } else {
    const sunWeight = Math.min(1, (sunElev - 0.04) / 0.32);
    const cov = weather.cloudLow01 * 0.72 + weather.cloudMid01 * 0.28;
    const cloudMod = cov < 0.68 ? 0.12 + cov * 0.34 : Math.max(0.08, 0.35 - (cov - 0.68) * 0.72);
    u.uCloudShadowStrength.value = sunWeight * cloudMod * (1 - weather.fogDensity01 * 0.8);
  }
}

const METAL_SLUGS = new Set([
  'plant-rack',
  'hvac-unit',
  'clip-fan',
  'co2-tank',
  'ibc-tote',
  'water-tap',
  'rain-barrel',
  'irrigation-line',
  'grow-light',
  'hydro-channel',
]);

export function materialRoleForSlug(slug: string): VoxelMaterialRole {
  if (METAL_SLUGS.has(slug)) return 'metal';
  if (slug === 'greenhouse' || slug === 'polytunnel' || slug === 'cold-frame') return 'glass';
  if (slug === 'grow-tent') return 'mylar';
  return 'wood';
}

const ROLE_PBR: Record<
  Exclude<VoxelMaterialRole, 'shell' | 'equipment'>,
  { roughness: number; metalness: number; envMapIntensity: number }
> = {
  wood: { roughness: 0.86, metalness: 0.02, envMapIntensity: 0.45 },
  metal: { roughness: 0.46, metalness: 0.36, envMapIntensity: 0.55 },
  glass: { roughness: 0.10, metalness: 0.14, envMapIntensity: 1.55 },
  concrete: { roughness: 0.66, metalness: 0.06, envMapIntensity: 0.48 },
  mylar: { roughness: 0.40, metalness: 0.46, envMapIntensity: 0.55 },
};

/**
 * Upgrade a creative voxel material (usually MeshLambertMaterial or
 * MeshBasicMaterial) to calibrated PBR contrast + HDR glow for light fixtures.
 * Returns a NEW material (caller disposes or keeps original per ownership rules).
 */
export function upgradeVoxelMaterial(
  src: THREE.Material,
  role: VoxelMaterialRole = 'wood',
): THREE.Material {
  if (src instanceof THREE.MeshBasicMaterial) {
    const basic = src.clone();
    if (!basic.transparent && (role === 'shell' || role === 'equipment' || role === 'metal' || role === 'mylar')) {
      basic.color.multiplyScalar(1.14);
      basic.toneMapped = false;
    }
    return basic;
  }

  if (src.transparent) {
    const lam = src as THREE.MeshLambertMaterial;
    const pbr = ROLE_PBR.glass;
    return new THREE.MeshStandardMaterial({
      color: lam.color ? lam.color.clone() : new THREE.Color(0xffffff),
      vertexColors: Boolean(lam.vertexColors),
      transparent: true,
      opacity: lam.opacity,
      depthWrite: lam.depthWrite,
      side: lam.side,
      roughness: pbr.roughness,
      metalness: pbr.metalness,
      envMapIntensity: pbr.envMapIntensity,
    });
  }

  if (src instanceof THREE.MeshLambertMaterial) {
    const resolved: Exclude<VoxelMaterialRole, 'shell' | 'equipment'> =
      role === 'shell' ? 'concrete' : role === 'equipment' ? 'metal' : role;
    const pbr = ROLE_PBR[resolved];
    return new THREE.MeshStandardMaterial({
      color: src.color.clone(),
      map: src.map ?? null,
      vertexColors: src.vertexColors,
      side: src.side,
      roughness: pbr.roughness,
      metalness: pbr.metalness,
      envMapIntensity: pbr.envMapIntensity,
    });
  }

  return src;
}

/**
 * GLSL snippet computing soft animated world-space cloud shadows (0..1)
 * locked to `uCloudOffset` (integrated from `uWindVec`), falling back cleanly
 * to `uCloudTime` when a legacy material does not bind `uCloudOffset`.
 */
export const CLOUD_SHADOW_GLSL_PARS = /* glsl */ `
uniform float uCloudTime;
uniform vec2 uCloudOffset;
uniform float uCloudShadowStrength;
varying vec2 vCloudXZ;

float ffHash2(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float ffNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(ffHash2(i), ffHash2(i + vec2(1.0, 0.0)), u.x),
    mix(ffHash2(i + vec2(0.0, 1.0)), ffHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float ffCloudFactor(vec2 xz) {
  if (uCloudShadowStrength <= 0.001) return 1.0;
  vec2 drift = dot(uCloudOffset, uCloudOffset) > 1e-6
    ? uCloudOffset * 0.55
    : vec2(uCloudTime * 1.15, uCloudTime * 0.52);
  vec2 p = xz * 0.044 + drift;
  float n = ffNoise2(p) * 0.66 + ffNoise2(p * 2.15 - drift * 0.35) * 0.34;
  float shade = smoothstep(0.45, 0.78, n);
  return 1.0 - shade * uCloudShadowStrength;
}
`;

/**
 * Attach world-space drifting cloud shadows, multi-scale organic surface grain,
 * specular AA, coupled porous rain wetness, puddle reflections, snow blanket,
 * frost rime, and freezing-rain glaze to a MeshStandardMaterial.
 */
export function attachCloudShadows(mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  mat.customProgramCacheKey = () => `ff-ground-cloud-std-v3:${mat.map ? 'm' : 'v'}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
    shader.uniforms.uCloudOffset = WORLD_SHADER_UNIFORMS.uCloudOffset;
    shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;
    shader.uniforms.uWetness = WORLD_SHADER_UNIFORMS.uWetness;
    shader.uniforms.uPuddleFill = WORLD_SHADER_UNIFORMS.uPuddleFill;
    shader.uniforms.uSnowCoverage = WORLD_SHADER_UNIFORMS.uSnowCoverage;
    shader.uniforms.uFrostRime = WORLD_SHADER_UNIFORMS.uFrostRime;
    shader.uniforms.uIceGlaze = WORLD_SHADER_UNIFORMS.uIceGlaze;
    shader.uniforms.uDroughtDust = WORLD_SHADER_UNIFORMS.uDroughtDust;
    shader.uniforms.uExclusionRect = WORLD_SHADER_UNIFORMS.uExclusionRect;
    shader.uniforms.uHasExclusion = WORLD_SHADER_UNIFORMS.uHasExclusion;

    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec2 vCloudXZ;\nvarying vec3 vWorldNormalG;\nvoid main() {')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 ffGroundWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffGroundWPos = instanceMatrix * ffGroundWPos;
  #endif
  ffGroundWPos = modelMatrix * ffGroundWPos;
  vCloudXZ = ffGroundWPos.xz;
  mat3 ffNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffNMat = ffNMat * mat3(instanceMatrix);
  #endif
  vWorldNormalG = normalize(ffNMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWetness;
uniform float uPuddleFill;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
varying vec3 vWorldNormalG;
${CLOUD_SHADOW_GLSL_PARS}
float ffOutsideExcl(vec2 xz) {
  if (uHasExclusion < 0.5) return 1.0;
  float inX = step(uExclusionRect.x, xz.x) * step(xz.x, uExclusionRect.z);
  float inZ = step(uExclusionRect.y, xz.y) * step(xz.y, uExclusionRect.w);
  return 1.0 - inX * inZ;
}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float ffMacro = ffNoise2(vCloudXZ * 0.22) * 0.65 + ffNoise2(vCloudXZ * 0.68 + 17.3) * 0.35;
  float ffMicro = ffNoise2(vCloudXZ * 5.8 + 4.1);
  float ffVar = (ffMacro - 0.5) * 0.15 + (ffMicro - 0.5) * 0.07;
  diffuseColor.rgb *= (1.0 + ffVar);
  float ffOut = ffOutsideExcl(vCloudXZ);
  float ffUp = clamp(vWorldNormalG.y, 0.0, 1.0);
  float ffPuddle = smoothstep(0.56, 0.80, ffMacro) * smoothstep(0.84, 0.98, ffUp) * uPuddleFill * ffOut;
  // Drought dust lightening + porous rain wetness darkening
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.16, 1.09, 0.94) + vec3(0.03, 0.025, 0.015), uDroughtDust * ffUp * ffOut * 0.55);
  diffuseColor.rgb *= (1.0 - (0.26 * uWetness + 0.16 * ffPuddle) * ffUp * ffOut);
  // Hoarfrost rim + snow blanket (upward faces only!)
  float ffSnowNoise = ffNoise2(vCloudXZ * 0.14 + 3.1) * 0.65 + ffNoise2(vCloudXZ * 0.55 - 8.2) * 0.35;
  float ffSnowThresh = 1.0 - uSnowCoverage;
  float ffSnow = smoothstep(ffSnowThresh - 0.18, ffSnowThresh + 0.18, ffSnowNoise) * smoothstep(0.48, 0.86, ffUp) * ffOut;
  float ffFrost = smoothstep(0.40, 0.88, ffUp) * (0.45 + 0.55 * ffMicro) * uFrostRime * ffOut;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.90, 0.96), ffFrost * 0.58);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.92, 0.97), ffSnow * 0.94);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffRoughVar = (ffNoise2(vCloudXZ * 3.4 + 9.2) - 0.5) * 0.10;
  float ffOutR = ffOutsideExcl(vCloudXZ);
  float ffUpR = clamp(vWorldNormalG.y, 0.0, 1.0);
  float ffMacroR = ffNoise2(vCloudXZ * 0.22) * 0.65 + ffNoise2(vCloudXZ * 0.68 + 17.3) * 0.35;
  float ffPuddleR = smoothstep(0.56, 0.80, ffMacroR) * smoothstep(0.84, 0.98, ffUpR) * uPuddleFill * ffOutR;
  float ffSnowN = ffNoise2(vCloudXZ * 0.14 + 3.1) * 0.65 + ffNoise2(vCloudXZ * 0.55 - 8.2) * 0.35;
  float ffSnowR = smoothstep(1.0 - uSnowCoverage - 0.18, 1.0 - uSnowCoverage + 0.18, ffSnowN) * smoothstep(0.48, 0.86, ffUpR) * ffOutR;
  roughnessFactor = clamp(roughnessFactor + ffRoughVar + uDroughtDust * 0.08 - (0.34 * uWetness + 0.42 * ffPuddleR) * ffUpR * ffOutR, 0.06, 0.98);
  roughnessFactor = mix(roughnessFactor, 0.07, uIceGlaze * smoothstep(0.25, 0.80, ffUpR) * ffOutR * 0.85);
  roughnessFactor = mix(roughnessFactor, 0.80, ffSnowR);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.06, 0.98);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= ffCloudFactor(vCloudXZ);`,
      );
  };
  return mat;
}
