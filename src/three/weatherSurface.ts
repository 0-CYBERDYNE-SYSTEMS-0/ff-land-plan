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
  float drift = ffWFbm3(xz * 0.44 + vec2(-7.2, 4.9));
  float ripple = ffWNoise2(xz * 1.45 + vec2(1.3, 6.4));
  return depthM * m * (0.48 + 0.42 * drift + 0.10 * ripple);
}

vec3 ffSnowNormalAt(vec2 xz, float cov, float depthM) {
  float e = 0.08;
  float h0 = ffSnowHeightAt(xz, cov, depthM);
  float hx = ffSnowHeightAt(xz + vec2(e, 0.0), cov, depthM);
  float hz = ffSnowHeightAt(xz + vec2(0.0, e), cov, depthM);
  vec2 grad = vec2(hx - h0, hz - h0) / e;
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
  const key = `ff-struct-weather-v1:${opts.cacheId}:${mat.map ? 'm' : 'n'}:${mat.normalMap ? 'N' : 'f'}`;
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.uniforms.uPorosity = { value: opts.porosity };
    shader.uniforms.uSnowCapScale = { value: opts.snowCapScale };

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `varying vec3 vWPosS;
varying vec3 vWNormS;
varying vec3 vLocalPosS;
varying vec2 vCloudXZ;
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vLocalPosS = transformed;
  vec4 ffSWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffSWPos = instanceMatrix * ffSWPos;
  #endif
  ffSWPos = modelMatrix * ffSWPos;
  vWPosS = ffSWPos.xyz;
  vCloudXZ = ffSWPos.xz;
  mat3 ffSNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffSNMat = ffSNMat * mat3(instanceMatrix);
  #endif
  vWNormS = normalize(ffSNMat * objectNormal);`,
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
  // Model-locked coverage pattern (uses vLocalPosS so rotating/moving objects never slide snow!)
  float ffCapNoise = ffWFbm3(vLocalPosS.xz * 1.45 + vLocalPosS.y * 0.35 + vec2(2.3, -4.1));
  float ffSnowTop = smoothstep(0.46, 0.84, ffUpS);
  float ffSnowCap = ffSnowTop * smoothstep(1.0 - uSnowCoverage - 0.16, 1.0 - uSnowCoverage + 0.16, ffCapNoise) * uSnowCapScale * ffOutS;
  float ffFrostS = smoothstep(0.38, 0.88, ffUpS) * (0.45 + 0.55 * ffWNoise2(vLocalPosS.xz * 6.0)) * uFrostRime * ffOutS;
  // Porous rain wetness darkens timber, stone, soil & bark; minimal darken on painted/galvanized metal
  float ffWetDark = (0.30 * uPorosity + 0.05) * uWetness * (0.35 + 0.65 * ffUpS) * ffOutS;
  diffuseColor.rgb *= (1.0 - ffWetDark);
  // Subtle drought dust settling on upward horizontal ledges
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 1.06, 0.94) + vec3(0.025, 0.02, 0.012), uDroughtDust * ffUpS * ffOutS * 0.42);
  // Crisp white hoarfrost rim + accumulated snow cap
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 0.98), ffFrostS * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.99), ffSnowCap * 0.95);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffOutSR = ffOutsideExcl(vWPosS.xz, uExclusionRect, uHasExclusion);
  float ffUpSR = clamp(vWNormS.y, 0.0, 1.0);
  float ffCapNR = ffWFbm3(vLocalPosS.xz * 1.45 + vLocalPosS.y * 0.35 + vec2(2.3, -4.1));
  float ffSnowCapR = smoothstep(0.46, 0.84, ffUpSR) * smoothstep(1.0 - uSnowCoverage - 0.16, 1.0 - uSnowCoverage + 0.16, ffCapNR) * uSnowCapScale * ffOutSR;
  // Wet sheen + freezing-rain clearcoat black-ice glaze + matte granular snow
  roughnessFactor = clamp(roughnessFactor * (1.0 - (0.42 + 0.16 * uPorosity) * uWetness * (0.4 + 0.6 * ffUpSR) * ffOutSR), 0.08, 0.98);
  roughnessFactor = mix(roughnessFactor, 0.06, uIceGlaze * (0.35 + 0.65 * ffUpSR) * ffOutSR * 0.88);
  roughnessFactor = mix(roughnessFactor, 0.82, ffSnowCapR);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  float ffCloudS = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudS;
  reflectedLight.directSpecular *= ffCloudS;
  if (ffSnowCapR > 0.15) {
    vec3 ffViewS = normalize(cameraPosition - vWPosS);
    float ffSpk = ffSnowSparkle(vWPosS, normalize(vWNormS), ffViewS, normalize(uSunDir));
    reflectedLight.directSpecular += uSunColor * ffSpk * ffSnowCapR * 0.95;
  }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(vec3(uWetness * ffOutSR * (0.35 + 0.65 * ffUpSR)), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowCapR, ffSnowCapR * 0.92, ffSnowCapR), 1.0);
  } else if (uWeatherDebugMode == 5) {
    float ffDbgF = smoothstep(0.38, 0.88, ffUpSR) * uFrostRime * ffOutSR;
    gl_FragColor = vec4(vec3(0.2, 0.75, 1.0) * ffDbgF, 1.0);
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
uniform float uIsPoly;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
varying vec3 vWPosG;
varying vec3 vWNormG;
${WEATHER_SNOW_FIELD_GLSL}

// Clean-room analytical sliding raindrop + vertical trail field on glazing panes
vec3 ffGlassDropletField(vec2 paneUV, float time, float intensity) {
  if (intensity <= 0.01) return vec3(0.0);
  vec2 st = paneUV * vec2(7.5, 4.2);
  float t = time * 0.55;
  vec2 cellId = floor(st);
  float colSeed = ffWHash2(vec2(cellId.x, 3.7));
  float dropSpeed = 0.65 + colSeed * 0.75;
  vec2 shifted = vec2(st.x, st.y + t * dropSpeed + colSeed * 11.0);
  vec2 id = floor(shifted);
  vec2 gv = fract(shifted) - 0.5;
  vec2 rnd = ffWHash22(id);

  // Sinusoidal gravity wiggle as droplet slides down glass
  float wiggle = sin(shifted.y * 4.2 + rnd.x * 6.2831) * 0.16;
  float dropX = (rnd.x - 0.5) * 0.48 + wiggle;
  float dropY = -sin(fract(t * 0.45 + rnd.y) * 3.14159) * 0.34;
  vec2 dVec = gv - vec2(dropX, dropY);
  dVec.y *= 1.45;
  float head = smoothstep(0.19, 0.05, length(dVec));

  // Fine trailing micro-beads left above the descending drop head
  vec2 trailPos = vec2(gv.x - dropX, fract(gv.y * 4.0) - 0.5);
  float aboveHead = smoothstep(dropY, dropY + 0.08, gv.y) * smoothstep(0.50, 0.15, gv.y);
  float trail = smoothstep(0.09, 0.02, length(trailPos * vec2(1.4, 0.9))) * aboveHead * 0.55;

  float mask = clamp((head + trail) * intensity, 0.0, 1.0);
  vec2 refractSlope = (dVec * head * 3.2 + trailPos * trail * 1.4) * intensity;
  return vec3(refractSlope, mask);
}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec3 ffAbsN = abs(vWNormG);
  // Triplanar pane coordinate aligned with gravity (-Y) so drops ALWAYS slide downward
  vec2 ffPaneUV = ffAbsN.x > ffAbsN.z ? vec2(vWPosG.z, vWPosG.y) : vec2(vWPosG.x, vWPosG.y);
  if (ffAbsN.y > 0.75) ffPaneUV = vWPosG.xz * 0.85;
  float ffDropLevel = max(uGlassRaindrops, 0.0);
  vec3 ffDrops = ffGlassDropletField(ffPaneUV, uWorldTime, ffDropLevel);

  // Dew-point condensation haze stronger near cooler lower glazing edges
  float ffCondNoise = ffWFbm3(vWPosG.xz * 1.8 + vWPosG.y * 1.4);
  float ffLowCool = 1.0 - smoothstep(0.35, 2.8, vWPosG.y);
  float ffCond = clamp(uGlassCondensation * (0.45 + 0.55 * ffLowCool) * (0.65 + 0.35 * ffCondNoise) * (1.0 - ffDrops.z * 0.45), 0.0, 0.85);

  // Crystalline frost along cold glazing edges/corners
  float ffFrostG = clamp(uGlassFrost * smoothstep(0.30, 0.80, ffWNoise2(vWPosG.xz * 3.6 + vWPosG.y * 4.2)), 0.0, 0.85);

  // Exterior pitched-roof snow accumulation (strictly on upward-facing roof slopes, zero on vertical glass walls!)
  float ffRoofUp = smoothstep(0.36, 0.76, vWNormG.y);
  float ffSnowG = ffRoofUp * max(uRoofSnowCap, uSnowCoverage * 0.65) * smoothstep(0.28, 0.78, ffWFbm3(vWPosG.xz * 0.65 + vec2(4.2, -1.9)));

  // Brighten & lift alpha where rain droplets, condensation, frost, or roof snow occupy the pane
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.93, 0.98), ffCond * 0.58 + ffFrostG * 0.62);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.95, 0.99), ffSnowG * 0.94);
  diffuseColor.rgb += vec3(0.18, 0.22, 0.28) * ffDrops.z * (1.0 - uIsPoly * 0.35);
  diffuseColor.a = clamp(diffuseColor.a + ffCond * 0.24 + ffFrostG * 0.26 + ffDrops.z * 0.16 + ffSnowG * 0.68, 0.12, 0.96);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffCondR = clamp(uGlassCondensation * (0.55 + 0.45 * (1.0 - smoothstep(0.35, 2.8, vWPosG.y))), 0.0, 0.85);
  float ffRoofUpR = smoothstep(0.36, 0.76, vWNormG.y);
  float ffSnowGR = ffRoofUpR * max(uRoofSnowCap, uSnowCoverage * 0.65) * smoothstep(0.28, 0.78, ffWFbm3(vWPosG.xz * 0.65 + vec2(4.2, -1.9)));
  roughnessFactor = clamp(roughnessFactor + ffCondR * 0.46 + uGlassFrost * 0.32, 0.04, 0.92);
  roughnessFactor = mix(roughnessFactor, 0.04, clamp(uGlassRaindrops + uIceGlaze, 0.0, 1.0) * 0.65);
  roughnessFactor = mix(roughnessFactor, 0.82, ffSnowGR);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
  if (uGlassRaindrops > 0.01) {
    vec3 ffAbsNN = abs(vWNormG);
    vec2 ffPUV = ffAbsNN.x > ffAbsNN.z ? vec2(vWPosG.z, vWPosG.y) : vec2(vWPosG.x, vWPosG.y);
    if (ffAbsNN.y > 0.75) ffPUV = vWPosG.xz * 0.85;
    vec3 ffD = ffGlassDropletField(ffPUV, uWorldTime, uGlassRaindrops);
    normal = normalize(normal + vec3(ffD.x, ffD.y, 0.0) * (0.28 * (1.0 - uIsPoly * 0.35)));
  }`,
      );
  };
  return mat;
}
