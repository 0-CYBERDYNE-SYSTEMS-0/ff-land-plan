/**
 * Clean-room Coupled Weather Surface Shader Library for photoreal World3D.
 *
 * Implements physically coupled weather-to-surface responses sharing ONE clock,
 * ONE wind vector, and ONE progress state (`WORLD_SHADER_UNIFORMS`):
 *  - Porous wetness darkening & staggered roughness collapse (drizzle vs rain)
 *  - Analytic multi-ring expanding raindrop ripple normals inside puddle masks
 *  - Single-source world-space snow height field + exact finite-difference normals
 *    so terrain snow silhouettes and lighting normals always agree
 *  - Model-locked upward-facing snow capping (`worldNormal.y > threshold`, zero
 *    snow on vertical faces) + view-dependent micro-crystal sparkle inside snow
 *  - Hoarfrost / rime crystallization & freezing-rain clearcoat black-ice glaze
 *  - Sliding raindrops + gravity trails + dew-point condensation fogging + roof
 *    snow accumulation on glazed greenhouse, hoophouse, and cold-frame panels
 *  - Diagnostic shader views (`?ffweatherDbg=wetnessMask|puddleRipples|snowMask|
 *    snowNormals|frostMask|cloudShadow|veilAudit`) for the Weather Gauntlet.
 *
 * 100% clean-room AGPLv3/MIT-safe GLSL; 100% Node/Vitest-safe.
 */
import * as THREE from 'three';
import { CLOUD_SHADOW_GLSL_PARS, WORLD_SHADER_UNIFORMS } from '@/three/materials';

/** Bind ALL shared weather uniforms to an `onBeforeCompile` shader object. */
export function bindWeatherSurfaceUniforms(shader: { uniforms: Record<string, THREE.IUniform> }): void {
  shader.uniforms.uCloudTime = WORLD_SHADER_UNIFORMS.uCloudTime;
  shader.uniforms.uWorldTime = WORLD_SHADER_UNIFORMS.uWorldTime;
  shader.uniforms.uWindStrength = WORLD_SHADER_UNIFORMS.uWindStrength;
  shader.uniforms.uCloudShadowStrength = WORLD_SHADER_UNIFORMS.uCloudShadowStrength;
  shader.uniforms.uWetness = WORLD_SHADER_UNIFORMS.uWetness;
  shader.uniforms.uSunDir = WORLD_SHADER_UNIFORMS.uSunDir;
  shader.uniforms.uSunColor = WORLD_SHADER_UNIFORMS.uSunColor;
  shader.uniforms.uSkyHorizonColor = WORLD_SHADER_UNIFORMS.uSkyHorizonColor;
  shader.uniforms.uSkyTopColor = WORLD_SHADER_UNIFORMS.uSkyTopColor;
  shader.uniforms.uWindVec = WORLD_SHADER_UNIFORMS.uWindVec;
  shader.uniforms.uGustPhase = WORLD_SHADER_UNIFORMS.uGustPhase;
  shader.uniforms.uCloudOffset = WORLD_SHADER_UNIFORMS.uCloudOffset;
  shader.uniforms.uPuddleFill = WORLD_SHADER_UNIFORMS.uPuddleFill;
  shader.uniforms.uRainRate = WORLD_SHADER_UNIFORMS.uRainRate;
  shader.uniforms.uSnowCoverage = WORLD_SHADER_UNIFORMS.uSnowCoverage;
  shader.uniforms.uSnowDepthM = WORLD_SHADER_UNIFORMS.uSnowDepthM;
  shader.uniforms.uFrostRime = WORLD_SHADER_UNIFORMS.uFrostRime;
  shader.uniforms.uDewSheen = WORLD_SHADER_UNIFORMS.uDewSheen;
  shader.uniforms.uIceGlaze = WORLD_SHADER_UNIFORMS.uIceGlaze;
  shader.uniforms.uDroughtDust = WORLD_SHADER_UNIFORMS.uDroughtDust;
  shader.uniforms.uLightningFlash = WORLD_SHADER_UNIFORMS.uLightningFlash;
  shader.uniforms.uGlassRaindrops = WORLD_SHADER_UNIFORMS.uGlassRaindrops;
  shader.uniforms.uGlassCondensation = WORLD_SHADER_UNIFORMS.uGlassCondensation;
  shader.uniforms.uGlassFrost = WORLD_SHADER_UNIFORMS.uGlassFrost;
  shader.uniforms.uRoofSnowCap = WORLD_SHADER_UNIFORMS.uRoofSnowCap;
  shader.uniforms.uExclusionRect = WORLD_SHADER_UNIFORMS.uExclusionRect;
  shader.uniforms.uHasExclusion = WORLD_SHADER_UNIFORMS.uHasExclusion;
  shader.uniforms.uWeatherDebugMode = WORLD_SHADER_UNIFORMS.uWeatherDebugMode;
}

/**
 * Shared vertex+fragment snow height function (single source of truth!).
 * Identical hash/noise math guarantees vertex snow displacement and fragment
 * finite-difference snow normals agree everywhere on the terrain.
 */
export const WEATHER_SNOW_FIELD_GLSL = /* glsl */ `
float ffWHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 ffWHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float ffWNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(ffWHash2(i), ffWHash2(i + vec2(1.0, 0.0)), u.x),
    mix(ffWHash2(i + vec2(0.0, 1.0)), ffWHash2(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float ffWFbm3(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 r = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * ffWNoise2(p);
    p = r * p * 2.07 + vec2(5.1, 8.7);
    a *= 0.48;
  }
  return v;
}

float ffOutsideExcl(vec2 xz, vec4 rect, float hasExcl) {
  if (hasExcl < 0.5) return 1.0;
  float inX = step(rect.x, xz.x) * step(xz.x, rect.z);
  float inZ = step(rect.y, xz.y) * step(xz.y, rect.w);
  return 1.0 - inX * inZ;
}

float ffSnowMaskAt(vec2 xz, float cov) {
  if (cov <= 0.004) return 0.0;
  float n = ffWFbm3(xz * 0.16 + vec2(3.4, -2.1));
  float thresh = 1.0 - cov;
  return smoothstep(thresh - 0.18, thresh + 0.18, n);
}

float ffSnowHeightAt(vec2 xz, float cov, float depthM) {
  if (cov <= 0.004 || depthM <= 0.001) return 0.0;
  float m = ffSnowMaskAt(xz, cov);
  // Wind-carved macro snowdrifts + medium billowing dunes + crisp sastrugi ripples
  float dune = ffWFbm3(xz * 0.24 + vec2(-7.2, 4.9));
  float drift = ffWFbm3(xz * 0.62 + vec2(3.8, -5.4));
  float sastrugi = sin(xz.x * 0.92 + xz.y * 0.58 + dune * 5.2) * 0.5 + 0.5;
  float microRipple = ffWNoise2(xz * 1.85 + vec2(1.3, 6.4));
  return depthM * m * (0.24 + 0.36 * dune + 0.22 * drift + 0.14 * sastrugi + 0.04 * microRipple);
}

vec3 ffSnowNormalAt(vec2 xz, float cov, float depthM) {
  float e = 0.09;
  // Physically sculpted drift relief scale so low winter sun and snowNormals debug view read rich 3D curvature
  float reliefScale = 11.0;
  float h0 = ffSnowHeightAt(xz, cov, depthM);
  float hx = ffSnowHeightAt(xz + vec2(e, 0.0), cov, depthM);
  float hz = ffSnowHeightAt(xz + vec2(0.0, e), cov, depthM);
  vec2 grad = (vec2(hx - h0, hz - h0) / e) * reliefScale;
  return normalize(vec3(-grad.x, 1.0, -grad.y));
}
`;

/**
 * Clean-room analytic raindrop ripple gradient (3x3 Voronoi cell expanding gravity-capillary rings)
 * + view-dependent crystalline snow sparkle.
 */
export const WEATHER_RIPPLE_SPARKLE_GLSL = /* glsl */ `
// Returns horizontal height gradient (dH/dx, dH/dz) of active concentric raindrop rings
vec2 ffRainRippleGrad(vec2 worldXZ, float time, float rate) {
  if (rate <= 0.01) return vec2(0.0);
  vec2 uv = worldXZ * 2.65;
  vec2 cell0 = floor(uv);
  vec2 gradSum = vec2(0.0);
  float tClock = time * (1.25 + rate * 0.85);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cell = cell0 + vec2(float(i), float(j));
      vec2 jitter = ffWHash22(cell);
      float phaseOff = ffWHash2(cell + vec2(19.3, 7.1));
      float age = fract(tClock * 0.48 + phaseOff);
      vec2 center = cell + 0.18 + jitter * 0.64;
      vec2 delta = uv - center;
      float r = length(delta);
      float radius = age * 1.35;
      float ringDist = r - radius;
      float env = exp(-ringDist * ringDist * 38.0) * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.06, age);
      float slope = cos(ringDist * 28.0) * env;
      vec2 dir = delta / max(r, 1e-4);
      gradSum += dir * slope;
    }
  }
  return gradSum * (0.14 * rate);
}

// Sparse micro-crystal snow glint response (pure material specular shimmer, zero particles)
float ffSnowSparkle(vec3 worldPos, vec3 N, vec3 V, vec3 L) {
  vec3 grid = floor(worldPos * 62.0);
  float h1 = ffWHash2(grid.xz + grid.y * 17.3);
  float h2 = ffWHash2(grid.zy + grid.x * 29.1 + 4.7);
  if (h1 < 0.91) return 0.0;
  vec3 facetN = normalize(N + vec3(h1 - 0.5, 0.35, h2 - 0.5) * 0.72);
  vec3 H = normalize(L + V);
  float glint = pow(max(dot(facetN, H), 0.0), 96.0);
  return glint * smoothstep(0.02, 0.25, L.y);
}
`;

export interface StructureWeatherOpts {
  /** Porosity 0..1: 0.85 cedar/stone/bark (darkens noticeably when wet), 0.20 metal/painted. */
  porosity: number;
  /** Upward-facing snow cap strength 0..1 (e.g. 1.0 roofs/cedar rails, 0.5 metal, 0.0 fruit). */
  snowCapScale: number;
  /** Unique suffix for Three.js shader cache key. */
  cacheId: string;
  worldSpaceNoise?: boolean;
}

/**
 * Attach clean-room coupled weather response (porous wetness, model-locked
 * upward-facing snow caps with crystal sparkle, hoarfrost rim, freezing-rain
 * ice glaze, drifting cloud shadows, and Gauntlet debug modes) to any outdoor
 * architectural `MeshStandardMaterial`.
 */
export function attachStructureWeatherShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: StructureWeatherOpts,
): T {
  const key = `ff-struct-weather-v2:${opts.worldSpaceNoise ? 'world' : 'local'}:${opts.cacheId}:${mat.map ? 'm' : 'n'}:${mat.normalMap ? 'N' : 'f'}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.uniforms.uPorosity = { value: opts.porosity };
    shader.uniforms.uSnowCapScale = { value: opts.snowCapScale };

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform float uSnowCoverage;
uniform float uSnowCapScale;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
varying vec3 vWPosS;
varying vec3 vWNormS;
varying vec3 vLocalPosS;
varying vec2 vCloudXZ;
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vLocalPosS = transformed;
  mat3 ffSNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffSNMat = ffSNMat * mat3(instanceMatrix);
  #endif
  mat3 ffWorldToLocal = inverse(ffSNMat);
  vWNormS = normalize(objectNormal * ffWorldToLocal);
  // Physical upward snow pillow lift on flat/sloped roofs & cap rails (strictly zero on vertical walls!)
  float ffVertUp = smoothstep(0.55, 0.88, vWNormS.y);
  vec4 ffSWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffSWPos = instanceMatrix * ffSWPos;
  #endif
  ffSWPos = modelMatrix * ffSWPos;
  if (uSnowCoverage > 0.0 && ffVertUp > 0.0) {
    bool sheltered = uHasExclusion > 0.5 && all(greaterThanEqual(ffSWPos.xz, uExclusionRect.xy))
      && all(lessThanEqual(ffSWPos.xz, uExclusionRect.zw));
    if (!sheltered) {
      float lift = 0.068 * ffVertUp * uSnowCoverage * uSnowCapScale;
      transformed += ffWorldToLocal[1] * lift;
      ffSWPos.y += lift;
    }
  }
  vWPosS = ffSWPos.xyz;
  vCloudXZ = ffSWPos.xz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWetness;
uniform float uPuddleFill;
uniform float uRainRate;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
uniform int uWeatherDebugMode;
uniform float uPorosity;
uniform float uSnowCapScale;
varying vec3 vWPosS;
varying vec3 vWNormS;
varying vec3 vLocalPosS;
${CLOUD_SHADOW_GLSL_PARS}
${WEATHER_SNOW_FIELD_GLSL}
${WEATHER_RIPPLE_SPARKLE_GLSL}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float ffOutS = ffOutsideExcl(vWPosS.xz, uExclusionRect, uHasExclusion);
  float ffUpS = clamp(vWNormS.y, 0.0, 1.0);
  ${opts.cacheId === 'cedar' ? `
  // Local board courses stay fixed to the timber as the building moves.
  float ffBoard = vLocalPosS.y / 0.155;
  float ffEdge = min(fract(ffBoard), 1.0 - fract(ffBoard));
  float ffSeam = 1.0 - smoothstep(0.0, 0.056, ffEdge);
  float ffGrain = ffWHash2(vec2(floor(ffBoard), 3.0));
  float ffWall = (1.0 - abs(vWNormS.y)) * (1.0 - smoothstep(0.12, 0.55, fwidth(ffBoard)));
  diffuseColor.rgb *= mix(1.0, 0.94 + 0.12 * ffGrain - 0.16 * ffSeam, ffWall);` : ''}
  // Shared ground coordinates bridge neighboring soil instances without moving prop textures.
  vec3 ffNoisePos = ${opts.worldSpaceNoise ? 'vec3(vWPosS.x, 0.0, vWPosS.z)' : 'vLocalPosS'};
  float ffCapNoise = ffWFbm3(ffNoisePos.xz * 1.45 + ffNoisePos.y * 0.35 + vec2(2.3, -4.1));
  float ffSnowTop = smoothstep(0.35, 0.68, ffUpS);
  float ffSnowCap = step(0.0001, uSnowCoverage) * ffSnowTop * smoothstep(1.0 - uSnowCoverage - 0.22, 1.0 - uSnowCoverage + 0.14, ffCapNoise) * uSnowCapScale * ffOutS;
  float ffFrostS = smoothstep(0.26, 0.72, ffUpS) * (0.50 + 0.50 * ffWNoise2(ffNoisePos.xz * 6.0)) * uFrostRime * ffOutS;
  // Porous rain wetness & clearcoat black-ice darken timber, stone, soil & bark deeply (saturated glossy wet!)
  float ffWetDark = ((0.38 * uPorosity + 0.08) * uWetness + (0.28 * uPorosity + 0.08) * uIceGlaze) * (0.40 + 0.60 * ffUpS) * ffOutS;
  diffuseColor.rgb *= (1.0 - min(0.55, ffWetDark));
  // Subtle drought dust settling on upward horizontal ledges
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.08, 0.88) + vec3(0.032, 0.024, 0.012), uDroughtDust * ffUpS * ffOutS * 0.52);
  // Crisp white hoarfrost rim + accumulated snow cap
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 0.98), ffFrostS * 0.68);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), ffSnowCap * 0.97);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffOutSR = ffOutsideExcl(vWPosS.xz, uExclusionRect, uHasExclusion);
  float ffUpSR = clamp(vWNormS.y, 0.0, 1.0);
  float ffSnowCapR = ffSnowCap;
  // Wet sheen + freezing-rain clearcoat black-ice glaze + matte granular snow
  roughnessFactor = clamp(roughnessFactor * (1.0 - (0.48 + 0.18 * uPorosity) * uWetness * (0.45 + 0.55 * ffUpSR) * ffOutSR), 0.05, 0.98);
  roughnessFactor = mix(roughnessFactor, 0.03, uIceGlaze * (0.45 + 0.55 * ffUpSR) * ffOutSR * 0.95);
  roughnessFactor = mix(roughnessFactor, 0.82, ffSnowCapR);`,
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
  metalnessFactor *= 1.0 - ffSnowCap;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  float ffCloudS = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudS;
  reflectedLight.directSpecular *= ffCloudS;
  vec3 ffViewS = normalize(cameraPosition - vWPosS);
  vec3 ffNormWS = normalize(vWNormS);
  // Crisp normal-perturbed dielectric specular glint on rain-slick roofs & freezing-rain clearcoat ice
  float ffSunVisibilityS = ffCloudS * smoothstep(0.02, 0.25, uSunDir.y);
  float ffGlazeSheen = max(uIceGlaze * (0.55 + 0.45 * ffUpSR), uWetness * ffUpSR * 0.42) * (1.0 - ffSnowCapR) * ffOutSR * ffSunVisibilityS;
  if (ffGlazeSheen > 0.02) {
    float ffIceBump = ffWNoise2(ffNoisePos.xz * 9.5 + ffNoisePos.y * 6.0) - 0.5;
    vec3 ffIceN = normalize(ffNormWS + vec3(ffIceBump * 0.18, 0.0, -ffIceBump * 0.14));
    float ffNdotVS = clamp(dot(ffIceN, ffViewS), 0.0, 1.0);
    float ffFresS = 0.03 + 0.97 * pow(1.0 - ffNdotVS, 4.2);
    vec3 ffH = normalize(normalize(uSunDir) + ffViewS);
    float ffSpecIce = pow(clamp(dot(ffIceN, ffH), 0.0, 1.0), 72.0) * uIceGlaze * ffSunVisibilityS;
    vec3 ffSkyReflS = mix(uSkyHorizonColor, uSkyTopColor, 0.48);
    reflectedLight.indirectSpecular += ffSkyReflS * ffFresS * ffGlazeSheen * (0.35 + 0.95 * uIceGlaze) + uSunColor * ffSpecIce * 1.4;
  }
  if (ffSnowCapR > 0.15) {
    float ffSpk = ffSnowSparkle(vWPosS, ffNormWS, ffViewS, normalize(uSunDir));
    reflectedLight.directSpecular += uSunColor * ffSpk * ffSnowCapR * 0.95 * ffSunVisibilityS;
  }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(vec3(uWetness * ffOutSR * (0.35 + 0.65 * ffUpSR)), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowCapR, ffSnowCapR * 0.94, ffSnowCapR), 1.0);
  } else if (uWeatherDebugMode == 4) {
    gl_FragColor = vec4(mix(vec3(0.08), normalize(vWNormS) * 0.5 + 0.5, ffSnowCapR), 1.0);
  } else if (uWeatherDebugMode == 5) {
    float ffDbgF = ffFrostS;
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * ffDbgF, 1.0);
  } else if (uWeatherDebugMode == 6) {
    gl_FragColor = vec4(vec3(ffCloudS), 1.0);
  }`,
      );
  };
  return mat;
}

/**
 * Attach clean-room animated sliding raindrops + condensation fogging + frost
 * crystals + pitched-roof snow accumulation onto transparent glass or poly
 * glazing materials (`shells/greenhouse.ts`, `shells/hoophouse.ts`,
 * `shells/coldframe.ts`, and `realStructures.ts` glass/poly).
 */
export function attachGlazingWeatherShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: { isPoly?: boolean; cacheId: string },
): T {
  const key = `ff-glaze-weather-v1:${opts.cacheId}:${opts.isPoly ? 'poly' : 'glass'}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.uniforms.uIsPoly = { value: opts.isPoly ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `varying vec3 vWPosG;
varying vec3 vWNormG;
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 ffGWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffGWPos = instanceMatrix * ffGWPos;
  #endif
  ffGWPos = modelMatrix * ffGWPos;
  vWPosG = ffGWPos.xyz;
  mat3 ffGNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffGNMat = ffGNMat * mat3(instanceMatrix);
  #endif
  vWNormG = normalize(ffGNMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWorldTime;
uniform float uGlassRaindrops;
uniform float uGlassCondensation;
uniform float uGlassFrost;
uniform float uRoofSnowCap;
uniform float uIceGlaze;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uIsPoly;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform int uWeatherDebugMode;
varying vec3 vWPosG;
varying vec3 vWNormG;
${WEATHER_SNOW_FIELD_GLSL}

// Clean-room non-periodic organic sliding rain rivulets + fine refractive beads on glazing panes.
// Uses high-frequency domain-warped columns with random sparse drop-out (ZERO polka-dot grid!).
vec4 ffGlassDropletField(vec2 paneUV, float time, float intensity, float roof) {
  if (intensity <= 0.01) return vec4(0.0);
  // Subtle organic domain warp breaks any periodic grid alignment
  float warp = (ffWNoise2(paneUV * 1.45 + vec2(2.1, -3.4)) - 0.5) * 0.24;
  vec2 wUV = vec2(paneUV.x + warp, paneUV.y);

  // Layer 1: slender irregular vertical rain rivulets sliding down glass
  vec2 st1 = wUV * vec2(11.5, mix(2.1, 1.15, roof));
  vec2 cid1 = floor(st1);
  float colSeed = ffWHash2(vec2(cid1.x, 4.31));
  float colActive = step(0.46, colSeed); // sparse organic rivulets, not every column
  float spd1 = 0.55 + ffWHash2(vec2(cid1.x, 9.7)) * 0.85;
  vec2 sh1 = vec2(st1.x, st1.y + time * spd1 + colSeed * 19.0);
  vec2 id1 = floor(sh1);
  vec2 gv1 = fract(sh1) - 0.5;
  vec2 rnd1 = ffWHash22(id1 + vec2(3.1, 7.7));
  float cellOn = colActive * step(0.38, rnd1.x);

  float wig = sin(sh1.y * 5.5 + rnd1.y * 6.2831) * 0.12 + sin(sh1.y * 13.0 + rnd1.x * 6.2831) * 0.04;
  float dropX = (rnd1.x - 0.5) * 0.52 + wig;
  float dropY = -0.34 + 0.62 * fract(rnd1.y + time * 0.22 * spd1);
  vec2 dv1 = vec2((gv1.x - dropX) * 1.9, (gv1.y - dropY) * 3.8);
  float rHead = length(dv1);
  float head1 = smoothstep(0.24, 0.04, rHead) * cellOn;
  // Crisp bright top crescent highlight + dark bottom meniscus refraction
  float glint1 = smoothstep(0.22, 0.06, length(dv1 - vec2(-0.04, 0.08))) * cellOn;
  float darkRim1 = smoothstep(0.26, 0.08, length(dv1 - vec2(0.03, -0.07))) * cellOn;

  // Slender meandering vertical water streak left behind the sliding head
  float above1 = smoothstep(dropY, dropY + 0.05, gv1.y) * smoothstep(0.49, 0.04, gv1.y);
  float streakDist = abs(gv1.x - dropX) / (1.0 + 0.65 * roof);
  float rivulet = smoothstep(0.065, 0.012, streakDist) * above1 * cellOn * 0.72;
  float streakEdge = smoothstep(0.095, 0.045, streakDist) * (1.0 - smoothstep(0.045, 0.015, streakDist)) * above1 * cellOn;

  // Layer 2: fine irregular stationary mist/rain micro-beads scattered randomly across panes
  vec2 st2 = paneUV * vec2(22.0, 14.0);
  vec2 id2 = floor(st2);
  vec2 gv2 = fract(st2) - 0.5;
  vec2 rnd2 = ffWHash22(id2 + vec2(31.4, 11.9));
  float beadOn = step(0.58, rnd2.x);
  vec2 dv2 = (gv2 - (rnd2 - 0.5) * 0.62) * vec2(1.4, 1.8);
  float head2 = smoothstep(0.22, 0.05, length(dv2)) * beadOn;
  float glint2 = smoothstep(0.16, 0.03, length(dv2 - vec2(-0.03, 0.05))) * beadOn;

  float darkMask = clamp((darkRim1 * 0.85 + rivulet * 0.75 + streakEdge * 0.55 + head2 * 0.45) * intensity, 0.0, 1.0);
  float specGlint = clamp((glint1 * 1.15 + streakEdge * (0.48 + 0.65 * roof) + glint2 * 0.65) * intensity, 0.0, 1.0);
  vec2 refractSlope = (dv1 * head1 * 2.8 + vec2(gv1.x - dropX, 0.0) * rivulet * 3.5 + dv2 * head2 * 1.8) * intensity;
  return vec4(refractSlope, darkMask, specGlint);
}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec3 ffAbsN = abs(vWNormG);
  float ffIsRoof = smoothstep(0.45, 0.78, abs(vWNormG.y));
  // Sidewalls slide down -Y; pitched greenhouse roofs run down the slope along local run axis!
  vec2 ffPaneUV = ffAbsN.y > 0.65
    ? vec2((ffAbsN.x > ffAbsN.z ? vWPosG.z : vWPosG.x) * 1.15, vWPosG.y * 2.6)
    : (ffAbsN.x > ffAbsN.z ? vec2(vWPosG.z, vWPosG.y) : vec2(vWPosG.x, vWPosG.y));
  float ffDropLevel = max(uGlassRaindrops, 0.0);
  vec4 ffDrops = ffGlassDropletField(ffPaneUV, uWorldTime, ffDropLevel, ffIsRoof);
  if (ffIsRoof * ffDropLevel > 0.01) {
    // Longer runoff threads remain legible on foreshortened panes. The two
    // sides of each thread bend the dark sky and catch a narrow silver rim.
    vec2 flow = ffPaneUV * vec2(3.2, 0.72);
    flow.y += uWorldTime * 0.45;
    float thread = ffWNoise2(flow + ffWNoise2(flow * 2.4) * 0.22) - 0.5;
    float strength = ffIsRoof * ffDropLevel * smoothstep(0.32, 0.72, ffWNoise2(flow * 0.53));
    ffDrops.z += strength * (1.0 - smoothstep(0.01, 0.065, abs(thread)));
    ffDrops.w += strength * (1.0 - smoothstep(0.004, 0.035, abs(thread - 0.044)));
    ffDrops.zw = min(vec2(1.0), ffDrops.zw);
  }

  // Soft wispy dew-point condensation hugging lower cool glazing while keeping upper glass transparent to exterior storm!
  float ffCondNoise = ffWFbm3(vWPosG.xz * 0.95 + vWPosG.y * 1.15);
  float ffLowCool = 1.0 - smoothstep(0.45, 2.35, vWPosG.y);
  float ffCond = clamp(uGlassCondensation * (1.0 - 0.55 * ffIsRoof) * (0.28 + 0.72 * ffLowCool) * smoothstep(0.18, 0.78, ffCondNoise) * (1.0 - ffDrops.z * 0.65), 0.0, 0.75);

  // Crystalline frost along cold glazing edges/corners
  float ffFrostG = clamp(max(uGlassFrost, uFrostRime * 0.85 * smoothstep(0.18, 0.65, vWNormG.y)) * smoothstep(0.28, 0.78, ffWNoise2(vWPosG.xz * 3.6 + vWPosG.y * 4.2)), 0.0, 0.88);

  // Exterior pitched-roof snow accumulation (covers gently pitched 16°+ glass/poly roofs, strictly 0 on vertical walls!)
  float ffRoofUp = smoothstep(0.35, 0.56, vWNormG.y);
  float ffSnowG = ffRoofUp * max(uRoofSnowCap, uSnowCoverage * 0.92) * smoothstep(0.14, 0.58, ffWFbm3(vWPosG.xz * 0.58 + vec2(4.2, -1.9)));

  // Photographic rain-on-glass: subtle dark refractive rivulets + crisp sparkling meniscus glints + soft lower condensation
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.82, 0.88), ffCond * 0.56 + ffFrostG * 0.66);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), ffSnowG * 0.96);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.24, 0.30), ffDrops.z * 0.52 * (1.0 - uIsPoly * 0.35));
  diffuseColor.rgb += vec3(0.68, 0.78, 0.90) * ffDrops.w * (1.0 - uIsPoly * 0.30);
  diffuseColor.a = clamp(diffuseColor.a * (1.0 - 0.32 * ffIsRoof * ffDropLevel) + ffCond * 0.24 + ffFrostG * 0.32 + ffDrops.z * 0.28 + ffDrops.w * (0.26 + 0.28 * ffIsRoof) + ffSnowG * 0.82, 0.14, 0.96);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffCondR = clamp(uGlassCondensation * (1.0 - 0.55 * ffIsRoof) * (0.28 + 0.72 * (1.0 - smoothstep(0.45, 2.35, vWPosG.y))), 0.0, 0.75);
  float ffRoofUpR = smoothstep(0.35, 0.56, vWNormG.y);
  float ffSnowGR = ffRoofUpR * max(uRoofSnowCap, uSnowCoverage * 0.92) * smoothstep(0.14, 0.58, ffWFbm3(vWPosG.xz * 0.58 + vec2(4.2, -1.9)));
  roughnessFactor = clamp(roughnessFactor + ffCondR * 0.45 + uGlassFrost * 0.35, 0.02, 0.92);
  roughnessFactor = mix(roughnessFactor, 0.02, clamp(uGlassRaindrops + uIceGlaze, 0.0, 1.0) * 0.78);
  roughnessFactor = mix(roughnessFactor, 0.82, ffSnowGR);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  if (uGlassRaindrops > 0.01) {
    normal = normalize(normal + vec3(ffDrops.xy, 0.0) * ((0.48 + 0.18 * ffIsRoof) * (1.0 - uIsPoly * 0.32)));
  }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// A wet pane catches the sky even when the underside is in shadow.
  outgoingLight += vec3(0.70, 0.82, 0.96) * ffDrops.w * ffIsRoof * (1.0 - uIsPoly * 0.35);
  // Preserve the environment's reflected detail through the alpha blend at grazing angles.
  float ffGrazing = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 5.0);
  diffuseColor.a = mix(diffuseColor.a, 0.94, ffGrazing * (1.0 - uIsPoly) * (1.0 - ffSnowG));
  #include <opaque_fragment>`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowGR), ffSnowGR > 0.05 ? 0.96 : 0.08);
  } else if (uWeatherDebugMode == 4) {
    gl_FragColor = vec4(mix(vec3(0.08), normalize(vWNormG) * 0.5 + 0.5, ffSnowGR), ffSnowGR > 0.05 ? 0.96 : 0.08);
  } else if (uWeatherDebugMode == 5) {
    float ffDbgFG = clamp(max(uGlassFrost, uFrostRime * 0.85 * ffRoofUpR), 0.0, 1.0);
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * ffDbgFG, ffDbgFG > 0.05 ? 0.92 : 0.08);
  }`,
      );
  };
  return mat;
}

/**
 * Attach coupled weather response (upward snow dusting, frost rim, rain darkening,
 * clearcoat ice sheen, heatwave golden desiccation, and Gauntlet debug modes) onto
 * outdoor deciduous/orchard tree canopy materials (preserving alphaTest cutouts).
 */
export function attachCanopyWeatherShader<T extends THREE.MeshStandardMaterial>(
  mat: T,
  opts: { cacheId: string; windFlutter?: boolean },
): T {
  const key = `ff-canopy-weather-v1:${opts.cacheId}:${opts.windFlutter ? 'w' : 's'}:${mat.map ? 'm' : 'n'}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform float uWorldTime;
uniform float uWindStrength;
varying vec3 vWPosC;
varying vec3 vWNormC;
varying vec2 vCloudXZ;
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vec4 ffCWPos0 = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffCWPos0 = instanceMatrix * ffCWPos0;
  #endif
  ffCWPos0 = modelMatrix * ffCWPos0;
  ${opts.windFlutter ? `
  {
    float ffTip = uv.y * uv.y;
    float ffPhase = ffCWPos0.x * 2.1 + ffCWPos0.z * 1.7 + ffCWPos0.y * 1.3;
    float ffGust = sin(uWorldTime * 2.1 + ffPhase) * 0.65 + sin(uWorldTime * 4.7 + ffPhase * 1.9) * 0.35;
    float ffAmp = 0.026 * uWindStrength * ffTip;
    transformed.x += ffGust * ffAmp;
    transformed.z += cos(uWorldTime * 1.85 + ffPhase * 1.1) * ffAmp * 0.7;
    transformed.y += sin(uWorldTime * 3.1 + ffPhase * 0.8) * ffAmp * 0.35;
  }` : ''}
  vWPosC = ffCWPos0.xyz;
  vCloudXZ = ffCWPos0.xz;
  mat3 ffCNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffCNMat = ffCNMat * mat3(instanceMatrix);
  #endif
  vWNormC = normalize(ffCNMat * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWetness;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform int uWeatherDebugMode;
varying vec3 vWPosC;
varying vec3 vWNormC;
${CLOUD_SHADOW_GLSL_PARS}
${WEATHER_SNOW_FIELD_GLSL}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  // Leaf-card planes have varied normals; combine upward normal + crown height gradient
  float ffCanopyUp = clamp(vWNormC.y * 0.65 + 0.35, 0.0, 1.0);
  float ffCanopyNoise = ffWFbm3(vWPosC.xz * 3.7 + vWPosC.y * 2.3);
  float ffCanopySnow = smoothstep(0.28, 0.76, ffCanopyUp) * smoothstep(1.0 - uSnowCoverage - 0.20, 1.0 - uSnowCoverage + 0.16, ffCanopyNoise) * uSnowCoverage * smoothstep(0.18, 0.8, ffCanopyNoise);
  float ffCanopyFrost = smoothstep(0.24, 0.78, ffCanopyUp) * (0.45 + 0.55 * ffCanopyNoise) * uFrostRime;
  // Wet rain darkening & glossy black-ice saturation
  diffuseColor.rgb *= (1.0 - 0.12 * uWetness - 0.16 * uIceGlaze);
  // Heatwave/drought olive-ochre summer stress on tree canopies
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.22, 1.02, 0.64) + vec3(0.03, 0.02, 0.0), uDroughtDust * 0.58);
  // Dawn frost rim & winter snow dusting on upper tree boughs
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.91, 0.98), ffCanopyFrost * 0.64);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.99), ffCanopySnow * 0.68);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffCanopyUpR = clamp(vWNormC.y * 0.65 + 0.35, 0.0, 1.0);
  float ffCanopySnowR = ffCanopySnow;
  roughnessFactor = clamp(roughnessFactor * (1.0 - 0.12 * uWetness), 0.50, 0.96);
  roughnessFactor = mix(roughnessFactor, 0.43, uIceGlaze * 0.7);
  roughnessFactor = mix(roughnessFactor, 0.84, ffCanopySnowR * 0.85);`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
  // Leaf-card canopies author outward spherical crown normals; keep them unflipped
  // on backfaces so DoubleSide cards shade smoothly as a volumetric crown at low sun.
  normal = normalize((viewMatrix * vec4(normalize(vWNormC), 0.0)).xyz);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  float ffCloudC = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudC;
  reflectedLight.directSpecular *= ffCloudC;
  vec3 ffViewC = normalize(cameraPosition - vWPosC);
  vec3 ffNormalC = normalize(vWNormC);
  float ffBackC = max(dot(-ffNormalC, uSunDir), 0.0);
  float ffScatterC = pow(max(dot(-ffViewC, uSunDir), 0.0), 3.0);
  float ffTransmissionC = ffBackC * (0.12 + 0.28 * ffScatterC) * ffCloudC
    * smoothstep(0.01, 0.22, uSunDir.y) * (1.0 - ffCanopySnowR);
  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.95, 1.08, 0.48) * uSunColor * ffTransmissionC;
  // Break up grazing highlights without painting a sky-colored quad over the leaves.
  float ffFilmC = max(uWetness, uIceGlaze);
  reflectedLight.directSpecular *= mix(1.0, 0.22 + ffCanopyNoise * 0.28, ffFilmC);
  reflectedLight.indirectSpecular *= mix(1.0, 0.36, ffFilmC);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(vec3(uWetness * (0.4 + 0.6 * ffCanopyUpR)), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffCanopySnowR), 1.0);
  } else if (uWeatherDebugMode == 5) {
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * smoothstep(0.24, 0.78, ffCanopyUpR) * uFrostRime, 1.0);
  } else if (uWeatherDebugMode == 6) {
    gl_FragColor = vec4(vec3(ffCloudC), 1.0);
  }`,
      );
  };
  return mat;
}
