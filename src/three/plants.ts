import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlanState, Crop, ScenarioType } from '@/types';
import { parseKey } from '@/lib/plan';
import { growthProgress, scenarioGrowthMod, stageForScale, SURFACE_PLANT_SCALE, type GrowthModCtx } from '@/lib/scenario-params';
import { cropAssetMap, hasVoxelPathFor } from '@/creative/crops/map';
import { variationForCell, type PlantViewParams } from '@/lib/sim/view';
import type { PlantStateVisual } from '@/creative/crops/shared';
import { hasStateBuilder } from '@/creative/crops/states';
import { CLOUD_SHADOW_GLSL_PARS } from '@/three/materials';
import { attachStructureWeatherShader, bindWeatherSurfaceUniforms, WEATHER_SNOW_FIELD_GLSL } from '@/three/weatherSurface';
import { outdoorCellSurfaceY } from '@/three/pbrAssets';
import { buildOrganicSoilPadGeometry, buildPhotorealCrop, getPhotorealPlantHeight } from '@/three/realPlants';
import type { TerrainElevationField } from '@/three/terrainField';
import { bindWorldArtDetail, classifyLeafDetailPattern } from '@/three/worldArt';

/**
 * Plant rendering — one THREE.InstancedMesh per (crop, stage) template.
 *
 * The creative voxel assets are vertex-colored with position/normal/color
 * attributes (same layout ground.ts relies on), so each template's meshes can
 * be merged into ONE BufferGeometry and every planted cell of that template is
 * a single instance. A 200-cell wheat field at one stage costs 1 draw call
 * instead of hundreds.
 *
 * Templates are cached at MODULE level (the structures.ts treatment): merged
 * geometry + material survive every rebuild and unmount, so the per-tick
 * update path is a RECONCILE — diff per-cell (crop, stage, placement)
 * assignments and rewrite only changed instance matrices. Disposal on plan
 * edits only frees the InstancedMesh instance buffers; the cached template is
 * never disposed during the session (engine context loss frees GPU copies).
 *
 * MEMORY BOUND: the cache holds at most (crops ≈ 50) × (stages 6) × distinct
 * normalized template heights — a few hundred small merged geometries worst
 * case, typically ≈ crops × 6. Templates persist for the session lifetime BY
 * DESIGN; this is the price of tick-rebuild-free sim playback (a multi-tick
 * sim would otherwise re-merge voxel geometry every tick and fall off the
 * 4,000-cell = 8 FPS perf cliff, see HANDOFF.md perf ceiling).
 *
 * Trade-off: the old per-cell 'sway' child-group wind animation does not
 * survive instancing (instances share one geometry; per-cell group transforms
 * are gone). Per-cell sway is DROPPED for beta; swayPlants keeps its signature
 * and applies a gentle whole-batch tilt to the batch group instead so wind
 * still reads at a glance.
 *
 * Smooth growth: template geometry is base-anchored at y=0 and normalized to
 * its stage's canonical height, so per-instance Y scale grows a plant from the
 * ground with zero rebuilds. advancePlantGrowth (called per frame from
 * World3D's rAF closure) eases each cell's visual progress toward its target
 * and rewrites the instance matrix — no scene rebuilds, no allocations.
 *
 * The procedural fallback path (no voxel asset for a crop name) keeps the old
 * clone-per-cell approach; its per-stage resources are batch-owned (not
 * module-cached) and rebuild per update — unmapped crops are rare and small.
 */

// ---------------------------------------------------------------------------
// Module-level template cache (persistent for the session — see header note)
// ---------------------------------------------------------------------------

/** Batches exceeding this instance count use the crisp chunky voxel LOD
 *  (e.g. 4,000-cell Market Field / 2,400-cell Vertical Warehouse) for distant
 *  instances while promoting nearby plants within NEAR_HERO_RADIUS_M to full
 *  handcrafted hero geometry + shadows. */
const HIGH_DENSITY_LOD_THRESHOLD = 300;
// Bound the simplified shadow pass to one Market Field per stage.
const MAX_SHADOW_INSTANCES = 4096;
const NEAR_HERO_RADIUS_M = 11;
const NEAR_HERO_RADIUS_SQ = NEAR_HERO_RADIUS_M * NEAR_HERO_RADIUS_M;
const NEAR_HERO_BUDGET = 120;
const LOD_MOVE_THRESHOLD_SQ = 0.75 * 0.75;

/** Shared GPU uniforms driving per-instance vertex-shader foliage wind waves
 *  and backlit leaf translucency across every voxel crop material. */
const FOLIAGE_UNIFORMS = {
  uFoliageTime: { value: 0 },
  uFoliageWind: { value: 0.45 },
  uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.3) },
  uSunColor: { value: new THREE.Color('#fff8e3') },
  uSunTranslucency: { value: 0.35 },
};

/** Create a calibrated PBR vertex-colored foliage material enhanced with GPU
 *  per-instance traveling wind sway, procedural botanical leaf venation,
 *  multi-finish roughness (waxy leaves / glossy fruits / matte bamboo stakes /
 *  velvety petals), canopy-depth self-AO, drifting cloud shadows, rain wetness,
 *  specular AA, and golden-hour backlit subsurface translucency. */
function createFoliageMaterial(swayAmp: number, templateHeight: number, leafPattern: 'broad' | 'narrow' | null): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    roughness: 0.54,
    metalness: 0.0,
    envMapIntensity: 0.52,
  });
  const normH = Math.max(0.18, templateHeight);
  const leafDetail = bindWorldArtDetail(mat, leafPattern ? `leaf-${leafPattern}` : null);
  mat.customProgramCacheKey = () => 'ff-foliage-std-v6';
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.uniforms.uFoliageTime = FOLIAGE_UNIFORMS.uFoliageTime;
    shader.uniforms.uFoliageWind = FOLIAGE_UNIFORMS.uFoliageWind;
    shader.uniforms.uSunDir = FOLIAGE_UNIFORMS.uSunDir;
    shader.uniforms.uSunColor = FOLIAGE_UNIFORMS.uSunColor;
    shader.uniforms.uSunTranslucency = FOLIAGE_UNIFORMS.uSunTranslucency;
    shader.uniforms.uSwayAmp = { value: swayAmp };
    shader.uniforms.uTemplateH = { value: normH };
    shader.uniforms.uLeafDetailMap = leafDetail.map;
    shader.uniforms.uLeafDetailStrength = leafDetail.strength;

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform float uFoliageTime;
uniform float uFoliageWind;
uniform vec2 uWindVec;
uniform float uGustPhase;
uniform float uSnowCoverage;
uniform float uSwayAmp;
uniform float uTemplateH;
varying vec3 vFoliageWorldPos;
varying vec3 vFoliageWorldNormal;
varying float vCanopyHeight;
varying vec2 vCloudXZ;
varying vec2 vBotanicalUv;
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  vBotanicalUv = uv;
  vec2 ffInstXZ = vec2(0.0);
  #ifdef USE_INSTANCING
    ffInstXZ = instanceMatrix[3].xz;
  #else
    ffInstXZ = vec2(modelMatrix[3].x, modelMatrix[3].z);
  #endif
  float ffH = clamp(transformed.y, 0.0, 2.5);
  // Stakes and woody stems flex less; heavy snow load slightly stiffens stems
  float ffWoodStiff = (uv.x >= 2.5 && uv.x < 3.5) ? 0.35 : 1.0;
  float ffFreezeStiff = 1.0 - uSnowCoverage * 0.35;
  float ffWLen = max(length(uWindVec), 0.05);
  vec2 ffWDir = uWindVec / ffWLen;
  vec2 ffWPerp = vec2(-ffWDir.y, ffWDir.x);
  float ffBend = ffH * ffH * uSwayAmp * uFoliageWind * uGustPhase * ffWoodStiff * ffFreezeStiff;
  float ffPhase = uFoliageTime * (1.7 + ffWLen * 0.14) - dot(ffInstXZ, ffWDir * 0.56);
  float ffGust = sin(ffPhase) + 0.42 * sin(ffPhase * 2.13 + dot(ffInstXZ, ffWPerp * 0.78));
  vec2 ffDisplaceXZ = ffWDir * (ffGust * 0.72 + 0.28) * ffBend + ffWPerp * cos(ffPhase * 0.87 + ffInstXZ.x * 0.41) * ffBend * 0.38;

  transformed.y -= abs(ffBend) * 0.14;
  vec4 ffWPos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffWPos = instanceMatrix * ffWPos;
    // Move in plot space after yaw, preserving growth scale and hidden zero slots.
    ffDisplaceXZ *= length(instanceMatrix[0].xyz);
  #endif
  ffWPos.xz += ffDisplaceXZ;
  ffWPos = modelMatrix * ffWPos;
  vFoliageWorldPos = ffWPos.xyz;
  vCloudXZ = ffWPos.xz;
  mat3 ffFNMat = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    ffFNMat = ffFNMat * mat3(instanceMatrix);
  #endif
  vFoliageWorldNormal = normalize(ffFNMat * objectNormal);
  vCanopyHeight = clamp(transformed.y / uTemplateH, 0.0, 1.0);`,
      );

    shader.vertexShader = shader.vertexShader
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = ffWPos;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = viewMatrix * ffWPos;
  gl_Position = projectionMatrix * mvPosition;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `#include <shadowmask_pars_fragment>
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uSunTranslucency;
uniform sampler2D uLeafDetailMap;
uniform float uLeafDetailStrength;
uniform float uWetness;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uDewSheen;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
uniform int uWeatherDebugMode;
varying vec3 vFoliageWorldPos;
varying vec3 vFoliageWorldNormal;
varying float vCanopyHeight;
varying vec2 vBotanicalUv;
${CLOUD_SHADOW_GLSL_PARS}
${WEATHER_SNOW_FIELD_GLSL}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float ffLeafGrain = ffNoise2(vFoliageWorldPos.xz * 14.0 + vFoliageWorldPos.y * 9.5) * 0.65
    + ffNoise2(vFoliageWorldPos.xz * 34.0 - vFoliageWorldPos.y * 22.0) * 0.35;
  float ffCanopyAO = mix(0.76, 1.07, smoothstep(0.0, 0.78, vCanopyHeight));
  float ffDetailMod = 0.92 + ffLeafGrain * 0.16;
  float ffLeafDetail = 0.0;
  float ffLeafBlend = 0.0;
  if (vBotanicalUv.x < 1.5) {
    float ffLat = abs(vBotanicalUv.x - 0.5) * 2.0;
    float ffMidrib = exp(-ffLat * ffLat * 58.0) * (1.0 - vBotanicalUv.y * 0.55);
    float ffChevron = pow(max(0.0, cos((vBotanicalUv.y * 7.5 - ffLat * 2.6) * 6.28318)), 10.0) * (1.0 - ffLat * 0.65);
    ffLeafBlend = uLeafDetailStrength * (1.0 - smoothstep(4.5, 12.0, length(cameraPosition - vFoliageWorldPos)));
    if (ffLeafBlend > 0.0) {
      vec2 ffDetailUv = clamp(vBotanicalUv, 0.03, 0.97);
      ffLeafDetail = (texture2D(uLeafDetailMap, ffDetailUv).r - 128.0 / 255.0) * ffLeafBlend;
    }
    float ffProcVein = clamp(ffMidrib * 0.9 + ffChevron * 0.38, 0.0, 1.0);
    float ffVein = mix(ffProcVein, 0.16, ffLeafBlend);
    ffDetailMod *= mix(0.97, 1.09, ffVein);
    if (ffLeafBlend > 0.0) {
      float ffPosVein = smoothstep(0.02, 0.36, ffLeafDetail) * ffLeafBlend;
      float ffNegCell = smoothstep(0.02, 0.38, -ffLeafDetail) * ffLeafBlend;
      diffuseColor.rgb *= mix(1.0, 0.68, ffNegCell);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.55, 1.62, 0.86) + vec3(0.052, 0.076, 0.016), ffPosVein * 0.86);
    }
  } else if (vBotanicalUv.x >= 2.5 && vBotanicalUv.x < 3.5) {
    float ffFiber = ffNoise2(vec2(vFoliageWorldPos.x * 28.0 + vFoliageWorldPos.z * 28.0, vBotanicalUv.y * 5.0));
    ffDetailMod *= (0.91 + ffFiber * 0.18);
  }
  float ffOutF = ffOutsideExcl(vFoliageWorldPos.xz, uExclusionRect, uHasExclusion);
  float ffUpF = clamp(vFoliageWorldNormal.y, 0.0, 1.0);
  diffuseColor.rgb *= ffCanopyAO * ffDetailMod * (1.0 - 0.11 * uWetness * ffOutF);
  // Drought dust mute on arid hot days
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.06, 0.98, 0.84) + vec3(0.02, 0.018, 0.01), uDroughtDust * ffUpF * ffOutF * 0.35);
  // Upward-facing leaf hoarfrost rim + light snow dusting on canopy crown
  float ffFrostF = smoothstep(0.32, 0.85, ffUpF) * (0.45 + 0.55 * vCanopyHeight) * uFrostRime * ffOutF;
  float ffSnowF = smoothstep(0.50, 0.88, ffUpF) * smoothstep(0.25, 0.85, vCanopyHeight) * smoothstep(0.25, 0.80, ffLeafGrain) * uSnowCoverage * ffOutF;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84, 0.91, 0.97), ffFrostF * 0.58);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.95, 0.99), ffSnowF * 0.88);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  float ffRNoise = (ffNoise2(vFoliageWorldPos.xz * 18.0 + vFoliageWorldPos.y * 12.0) - 0.5) * 0.08;
  if (vBotanicalUv.x < 1.5) {
    float ffLatR = abs(vBotanicalUv.x - 0.5) * 2.0;
    float ffMidR = exp(-ffLatR * ffLatR * 48.0);
    float ffRBlend = uLeafDetailStrength * (1.0 - smoothstep(4.5, 12.0, length(cameraPosition - vFoliageWorldPos)));
    float ffRVein = ffRBlend > 0.0 ? (texture2D(uLeafDetailMap, clamp(vBotanicalUv, 0.03, 0.97)).r - 128.0 / 255.0) * ffRBlend : 0.0;
    roughnessFactor = clamp(0.50 + ffMidR * 0.12 - ffRVein * 0.16 + ffRNoise, mix(0.28, 0.24, ffRBlend), mix(0.85, 0.86, ffRBlend));
  } else if (vBotanicalUv.x < 2.5) {
    roughnessFactor = clamp(0.22 + ffRNoise * 0.5, 0.14, 0.36);
  } else if (vBotanicalUv.x < 3.5) {
    roughnessFactor = clamp(0.88 + ffRNoise, 0.76, 0.96);
  } else {
    roughnessFactor = clamp(0.66 + ffRNoise, 0.52, 0.82);
  }
  float ffOutFR = ffOutsideExcl(vFoliageWorldPos.xz, uExclusionRect, uHasExclusion);
  float ffUpFR = clamp(vFoliageWorldNormal.y, 0.0, 1.0);
  // Coupled rain sheen, morning dew micro-gloss, freezing-rain glaze & snowy matte lift
  float ffSheen = clamp(uWetness * 0.36 + uDewSheen * 0.28 * ffUpFR, 0.0, 0.65) * ffOutFR;
  roughnessFactor = clamp(roughnessFactor * (1.0 - ffSheen), 0.10, 0.96);
  roughnessFactor = mix(roughnessFactor, 0.07, uIceGlaze * ffUpFR * ffOutFR * 0.85);
  float ffSnowFR = smoothstep(0.50, 0.88, ffUpFR) * smoothstep(0.25, 0.85, vCanopyHeight) * uSnowCoverage * ffOutFR;
  roughnessFactor = mix(roughnessFactor, 0.82, ffSnowFR * 0.85);
  #ifndef FLAT_SHADED
    vec3 ffDNx = dFdx(vNormal);
    vec3 ffDNy = dFdy(vNormal);
    float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
    roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.32), 0.10, 0.96);
  #endif`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  float ffCloudMod = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudMod;
  reflectedLight.directSpecular *= ffCloudMod;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `vec3 ffViewDir = normalize(cameraPosition - vFoliageWorldPos);
  float ffBack = pow(clamp(dot(ffViewDir, -uSunDir), 0.0, 1.0), 3.0);
  float ffTop = smoothstep(0.08, 0.92, vCanopyHeight);
  float ffSunUp = smoothstep(-0.02, 0.25, uSunDir.y);
  float ffSssWeight = vBotanicalUv.x < 1.5 ? 1.0 : (vBotanicalUv.x < 2.5 ? 0.30 : (vBotanicalUv.x < 3.5 ? 0.0 : 1.35));
  vec3 ffFacing = normalize(vFoliageWorldNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  float ffThrough = max(dot(-ffFacing, uSunDir), 0.0) * ffTop * ffSunUp * ffSssWeight;
  if (ffThrough > 0.0) {
    vec3 ffBaseSss = diffuseColor.rgb * vec3(1.12, 1.08, 0.72) * uSunColor
      * (0.24 + 0.65 * ffBack) * ffThrough * uSunTranslucency * ffCloudMod * getShadowMask();
    if (ffLeafBlend > 0.0) {
      float ffVeinSss = clamp(1.0 + ffLeafDetail * 3.8, 0.18, 4.0);
      vec3 ffSssTint = mix(vec3(1.12, 1.08, 0.72), vec3(1.75, 1.58, 0.52), clamp(ffLeafDetail * 3.0 + 0.18, 0.0, 1.0));
      vec3 ffEnhSss = (diffuseColor.rgb + vec3(0.038, 0.056, 0.012) * clamp(ffLeafDetail * 2.8, 0.0, 1.0)) * ffSssTint * uSunColor
        * (0.30 + 0.70 * ffBack) * ffThrough * ffVeinSss * uSunTranslucency * ffCloudMod * getShadowMask();
      outgoingLight += mix(ffBaseSss, ffEnhSss, ffLeafBlend);
    } else {
      outgoingLight += ffBaseSss;
    }
  } else if (ffLeafBlend > 0.0 && abs(ffLeafDetail) > 0.001) {
    float ffGrazingTrans = smoothstep(-0.38, 0.10, dot(-ffFacing, uSunDir)) * ffTop * ffSunUp;
    outgoingLight += vec3(0.075, 0.095, 0.024) * ffLeafDetail * ffGrazingTrans * uSunColor * uSunTranslucency * ffCloudMod * getShadowMask();
  }
  #include <opaque_fragment>`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(vec3(uWetness * ffOutFR), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowFR), 1.0);
  } else if (uWeatherDebugMode == 5) {
    float ffDbgFF = smoothstep(0.32, 0.85, ffUpFR) * uFrostRime * ffOutFR;
    gl_FragColor = vec4(vec3(0.25, 0.80, 1.0) * ffDbgFF, 1.0);
  }`,
      );
  };
  return mat;
}

interface VoxelTemplate {
  /** Sculpted 3D photoreal botanical hero geometry. */
  geometry: THREE.BufferGeometry;
  /** Lightweight silhouette botanical LOD for high-density (>300 inst) fields. */
  lodGeometry: THREE.BufferGeometry;
  /** Per-template PBR material; stress tint is applied in place per update. */
  material: THREE.MeshStandardMaterial;
  /** World-space pad radii split out of the template (wave 4): re-instanced per
   *  cell by reconcilePads so pads darken with per-cell moisture. */
  padRx?: number;
  padRz?: number;
  padHilled?: boolean;
}

// Height keys the geometry across surfaces, and leaf pattern keys the material.
// Identical templates are shared, so the last-updated batch's stress tint wins
// if a custom crop duplicates a catalog crop's name and template settings.
const voxelTemplateCache = new Map<string, VoxelTemplate>();

/** Owns the GPU instance buffers for one (crop, stage) of one batch. */
interface StageMesh {
  mesh: THREE.InstancedMesh;
  capacity: number;
  /** Instances actually used (mesh.count is synced after reconcile). */
  count: number;
  /** Reverse index slot → cellKey, for swap-with-last removal. */
  slotKeys: (string | undefined)[];
  /** True when the geometry is batch-owned (procedural fallback instances)
   * and must be freed with the batch rather than living in the cache. */
  ownsGeometry?: boolean;
  /** Hero template geometry kept for camera-distance near-ring promotion on
   *  high-density chunky-LOD stages (undefined on non-LOD stages). */
  heroGeometry?: THREE.BufferGeometry;
  lodGeometry?: THREE.BufferGeometry;
  /** Lazily allocated InstancedMesh holding up to NEAR_HERO_BUDGET close-up
   *  hero plants with full detail + shadows when camera approaches the field. */
  nearMesh?: THREE.InstancedMesh;
  /** Live cellKeys currently promoted into nearMesh[0..nearCount-1]. */
  nearKeys?: string[];
  /** True after reconcile adds/removes/grows instances so updatePlantLOD refreshes. */
  lodDirty?: boolean;
  /** Last camera position evaluated for this stage's near-hero ring. */
  lodLastCamX?: number;
  lodLastCamY?: number;
  lodLastCamZ?: number;
}

/** Per-cell reconcile record (assigned slot + placement + growth progress). */
interface CellSlot {
  stage: number;
  /** Lifecycle state template axis (undefined = alive stage geometry). */
  state?: PlantStateVisual;
  /** Instance index inside the stage's primary InstancedMesh. */
  slot: number;
  /** Instance index inside `sm.nearMesh` when promoted to near hero ring (-1/undefined = bulk mesh). */
  nearSlot?: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  /** Deterministic per-cell jitter scale (multiplies the growth scale). */
  baseScale: number;
  /** Progress 0..1 the cell should display (already clamp-applied). */
  targetProgress: number;
  /** Progress 0..1 currently displayed (eased per frame; starts at target). */
  visualProgress: number;
  /** Wilt channel 0..1 (droop lean + canopy squash); 0 ⇒ pre-channel matrix. */
  wilt01: number;
  /** Final per-instance color (condition tint × genetic variation). */
  tintR: number;
  tintG: number;
  tintB: number;
}

/** Fallback (procedural clone) resources — owned by the batch, never cached. */
interface FallbackStage {
  root: THREE.Object3D;
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

interface FallbackBatch {
  stages: Map<number, FallbackStage>;
  /** cellKey → live clone + its stage. */
  instances: Map<string, { stage: number; obj: THREE.Object3D }>;
}

export interface PlantBatch {
  group: THREE.Group;
  count: number;
  cropId: number;
  /** Sway amplitude multiplier by crop category (cached for the frame loop). */
  swayAmount: number;
  /** fullHeight this batch was built for (surface × crop table). */
  fullHeight: number;
  /** Voxel-instanced path: stageKey → instanced mesh bookkeeping. */
  stages: Map<string, StageMesh>;
  /** Voxel-instanced path: cellKey → placement/progress record. */
  cells: Map<string, CellSlot>;
  /** Set when the crop has no voxel asset (procedural clone path). */
  fallback?: FallbackBatch;
}

export interface PlantUpdateOptions {
  /** Archetype-specific ceiling scale; omitted keeps the legacy surface map. */
  plantScale?: number;
  /** Saved growing-level elevation; floor remains at zero. */
  elevationM?: number;
  /** Optional sloped outdoor terrain elevation offset field. */
  terrainField?: TerrainElevationField;
  /** Elevated batches share floor pad rendering, so they do not reconcile it. */
  skipPadReconcile?: boolean;
  /**
   * Per-cell growth-progress override ("x,y" → 0..1). When present for a cell
   * it is clamped against the computed progress (max of both) — World3D uses
   * this to keep playback monotonic when a scenario/ambient change re-rates
   * the elapsed period (legacy-path stopgap until the stateful sim engine).
   */
  progressByCell?: Map<string, number>;
  /**
   * Run-mode per-cell tint stress ("x,y" → effective stress 0..1) — LEGACY
   * run coupling, superseded by viewByCell (which carries the tint per
   * instance). Kept as the batch-MAX fallback: when present without
   * viewByCell, the batch tint is the MAX effective stress across the batch's
   * live cells. When absent, the legacy scenarioGrowthMod().stress tint path
   * applies unchanged.
   */
  stressByCell?: Map<string, number>;
  /**
   * Run-mode per-cell view projection ("x,y" → PlantViewParams from
   * src/lib/sim/view.ts — the pure seam per SPEC-GROWTH-VISUAL §2.1). When
   * present, per-cell growth (view.growth clamps against computed exactly
   * like progressByCell), stage, the wilt matrix channel, and the per-instance
   * tint (view.tint × seeded genetic variation) all come from the projection,
   * and the batch material tint resets to white (per-instance color carries
   * stress; applying both would compound). When absent, behavior is unchanged
   * except the universal per-instance genetic variation (de-clone), which
   * applies in every mode.
   */
  viewByCell?: Map<string, PlantViewParams>;
}

/**
 * Canonical height fraction per growth stage: stage k's template is normalized
 * to `fullHeight * templateScaleT(k)`. Growth interpolation assumes this exact
 * curve (see advancePlantGrowth).
 */
function templateScaleT(stage: number): number {
  return 0.15 + 0.85 * (stage / 5);
}

/**
 * Minimum displayed growth fraction for alive cells: a freshly painted Day-0
 * cell sits at fraction 0.15 of full height, which for low crops is a few
 * centimetres and reads as "nothing was planted". Flooring the displayed
 * fraction keeps new sprouts clearly visible. Continuous — the raw ramp and
 * the floor agree at fraction 0.35 (visualProgress ≈ 0.235).
 */
const MIN_SPROUT_FRACTION = 0.35;

/** Stage-mesh key: stage number + lifecycle-state axis (SPEC-GROWTH-VISUAL
 * §2.2 — state variants are separate templates, drawn only where present). */
const stageKey = (stage: number, state?: PlantStateVisual): string =>
  state ? `${stage}|${state}` : `${stage}`;

/**
 * Vertical-growing ground slugs lift planted crops onto shelf decks (y in
 * metres). A deterministic per-cell pick spreads instances across the levels
 * so a painted rack reads as a full vertical wall of crops.
 */
const SHELF_LIFTS: Record<string, [number, number, number]> = {
  'plant-rack': [0.28, 0.68, 1.08],
  // NFT channels are single-tier: the sloped top band sits 0.26-0.33 m
  // (makeHydroChannel yTop). Higher picks floated lettuce mid-air above the
  // channel, so every cell rests on the top band.
  'hydro-channel': [0.33, 0.33, 0.33],
  'grow-bench': [0.58, 0.58, 0.58],
  // Floating raft boards sit ~0.25 m above the pond floor (makeDwcRaft).
  'hydro-raft': [0.26, 0.26, 0.26],
};

/** Deterministic shelf pick (0..2) for a cell. */
function shelfForCell(cellX: number, cellY: number): number {
  return Math.abs((cellX * 73856093 ^ cellY * 19349663) | 0) % 3;
}

/** Honest physical mature botanical height in metres for a crop. */
function getPlantHeight(crop: Crop): number {
  return getPhotorealPlantHeight(crop);
}

/**
 * Resolve effective batch fullHeight for a surface/archetype plantScale.
 * Since `getPhotorealPlantHeight` already returns honest physical botanical
 * heights (e.g. 0.26–0.30 m lettuce/spinach/mushrooms vs. 1.25 m tomatoes),
 * blindly multiplying short greens by `0.35` shrinks them to 8 cm specks inside
 * warehouse racks. Treat `plantScale < 0.99` as a physical tier ceiling cap so
 * low greens/herbs/mushrooms stay lush at true scale while tall vines cap
 * cleanly underneath overhead LED bars.
 */
function resolvePhotorealBatchHeight(crop: Crop, rawScale: number, elevationM = 0): number {
  const naturalH = getPlantHeight(crop);
  if (rawScale >= 0.99) return naturalH;
  if (elevationM > 0) {
    // Elevated rack/bench tiers need tight vertical clearance under tier LED bars.
    const tierCeilingM = rawScale <= 0.45 ? 0.34 : 0.48;
    return Math.min(naturalH, tierCeilingM);
  }
  const ceilingM = rawScale <= 0.40 ? 0.38 : rawScale <= 0.78 ? 0.92 : 1.35;
  return Math.min(naturalH, ceilingM);
}

/** Measure the contiguous ground-slug footprint around `(cellX, cellY)` so
 *  scaled vessels (`living-soil-bed`, `fabric-pot`, `rdwc-bucket`) seat crops
 *  right into their visible soil / hydroton top surface at any painted size. */
function resolveVesselLiftM(plan: PlanState, slug: string, cellX: number, cellY: number): number | null {
  if (slug === 'rdwc-bucket') {
    // 5-gal RDWC bucket template: width 5.1u, net-pot clay-pebble surface at y = 3.98u.
    // structures.ts Path D scales defaultWM 0.5m against tpl.sizeM 5.1, clamped by MIN_FIT_SCALE 0.5.
    const cellSpanM = plan.cellM;
    const scaleBase = 0.5 / 5.1;
    const fit = Math.max(0.5, Math.min(1, cellSpanM / 0.5));
    return 3.98 * scaleBase * fit - 0.012;
  }
  if (slug !== 'living-soil-bed' && slug !== 'fabric-pot') return null;
  let minX = cellX;
  let maxX = cellX;
  let minY = cellY;
  let maxY = cellY;
  while (plan.ground[`${minX - 1},${cellY}`] === slug && cellX - minX < 12) minX--;
  while (plan.ground[`${maxX + 1},${cellY}`] === slug && maxX - cellX < 12) maxX++;
  while (plan.ground[`${cellX},${minY - 1}`] === slug && cellY - minY < 12) minY--;
  while (plan.ground[`${cellX},${maxY + 1}`] === slug && maxY - cellY < 12) maxY++;
  const regionW = (maxX - minX + 1) * plan.cellM;
  const regionH = (maxY - minY + 1) * plan.cellM;
  if (slug === 'living-soil-bed') {
    // Living-soil bed template: 12.2u wide, humus soil surface at y = 4.08u, defaultWM = 1.25m.
    const scaleBase = 1.25 / 12.2;
    const fit = Math.max(0.5, Math.min(1, regionW / 1.25, regionH / 1.25));
    return 4.08 * scaleBase * fit - 0.012;
  }
  // Fabric grow pot template: ~4.96u wide, humus soil surface at y = 3.28u, defaultWM = 0.5m.
  const scaleBase = 0.5 / 4.96;
  const fit = Math.max(0.5, Math.min(1, regionW / 0.5, regionH / 0.5));
  return 3.28 * scaleBase * fit - 0.012;
}

/**
 * Resolve world Y base elevation for a planted cell:
 *  - On outdoor ground cells (no saved rack elevation or vertical shelf slug),
 *    root the plant 8 mm below the exact physical soil surface (`outdoorCellSurfaceY`)
 *    so crops grow cleanly out of sculpted cedar raised-bed loam (0.40 m),
 *    in-ground mounds (0.195 m), or outdoor grade / greenhouse soil (0.11 m).
 *  - On plantable vessels (`living-soil-bed`, `rdwc-bucket`, `fabric-pot`),
 *    seat crops directly into the vessel's humus or clay-pebble surface.
 *  - On enclosed surfaces or elevated rack/bench levels, preserve exact deck math.
 */
function resolveCellWorldY(
  plan: PlanState,
  key: string,
  cellX: number,
  cellY: number,
  opts: PlantUpdateOptions | undefined,
  wx?: number,
  wz?: number,
): number {
  const elevationM = opts?.elevationM ?? 0;
  const groundSlug = plan.ground[key] ?? '';
  const liftSlugs = elevationM > 0 ? undefined : SHELF_LIFTS[groundSlug];
  const vesselLift = elevationM > 0 ? null : resolveVesselLiftM(plan, groundSlug, cellX, cellY);
  const lift = liftSlugs ? liftSlugs[shelfForCell(cellX, cellY)]! : (vesselLift ?? 0);
  if ((plan.surface ?? 'outdoor') === 'outdoor' && elevationM === 0 && !liftSlugs) {
    const tf = opts?.terrainField;
    let tOff = 0;
    if (tf?.isSloped) {
      const sampleX = wx ?? (cellX * plan.cellM + plan.cellM / 2 - plan.widthM / 2);
      const sampleZ = wz ?? (cellY * plan.cellM + plan.cellM / 2 - plan.heightM / 2);
      tOff = tf.offsetAt(sampleX, sampleZ);
    }
    return outdoorCellSurfaceY(groundSlug, plan.cellM) + tOff + (vesselLift ?? 0) - 0.008;
  }
  return 0.01 + elevationM + lift;
}

/** Deterministic pseudo-random jitter seeded by cell coordinates. */
function jitterForCell(cellX: number, cellY: number, cellM: number): {
  rotY: number;
  scaleY: number;
  offsetX: number;
  offsetZ: number;
} {
  const seed = cellX * 73856093 ^ cellY * 19349663;
  const random = ((seed * 9301 + 49297) % 233280) / 233280;
  return {
    rotY: (random - 0.5) * 0.5,
    scaleY: 0.85 + random * 0.3,
    offsetX: (random - 0.5) * cellM * 0.3,
    offsetZ: (((random * 1.618) % 1) - 0.5) * cellM * 0.3,
  };
}

// ---------------------------------------------------------------------------
// Procedural geometry builders per category (fallback when no voxel asset)
// ---------------------------------------------------------------------------

function buildVegetableGeometry(crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Stem
  const stem = new THREE.CylinderGeometry(0.06, 0.09, height, 5);
  stem.translate(0, height / 2, 0);
  parts.push(stem);

  // 2-3 leaves
  const leafCount = 2 + (Math.round(crop.growthDays) % 2); // 2 or 3
  for (let i = 0; i < leafCount; i++) {
    const leaf = new THREE.SphereGeometry(0.25, 4, 4);
    leaf.scale(1, 0.3, 1);
    const angle = (i / leafCount) * Math.PI * 2;
    const y = height * 0.5 + (i / leafCount) * height * 0.4;
    leaf.translate(Math.cos(angle) * 0.18, y, Math.sin(angle) * 0.18);
    parts.push(leaf);
  }

  // Fruit near top
  const fruit = new THREE.SphereGeometry(0.15, 4, 4);
  fruit.translate(0, height * 0.85, 0);
  parts.push(fruit);

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildHerbGeometry(crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const clusterCount = 3 + (Math.round(crop.growthDays) % 3); // 3-5
  for (let i = 0; i < clusterCount; i++) {
    const sphere = new THREE.SphereGeometry(0.18, 4, 4);
    const angle = (i / clusterCount) * Math.PI * 2;
    const r = 0.12 + (i % 2) * 0.12;
    const y = height * 0.4 + (i % 2) * height * 0.3;
    sphere.translate(Math.cos(angle) * r, y, Math.sin(angle) * r);
    parts.push(sphere);
  }

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildFruitGeometry(_crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Woody stem
  const stemH = height * 0.6;
  const stem = new THREE.CylinderGeometry(0.05, 0.07, stemH, 4);
  stem.translate(0, stemH / 2, 0);
  parts.push(stem);

  // Leaf canopy
  const canopy = new THREE.SphereGeometry(0.35, 5, 5);
  canopy.scale(1, 0.4, 1);
  canopy.translate(0, height * 0.8, 0);
  parts.push(canopy);

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildGrainGeometry(_crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Stalk
  const stalk = new THREE.CylinderGeometry(0.05, 0.06, height, 4);
  stalk.translate(0, height / 2, 0);
  parts.push(stalk);

  // Tassel
  const tassel = new THREE.ConeGeometry(0.12, 0.3, 4);
  tassel.translate(0, height + 0.15, 0);
  parts.push(tassel);

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildFlowerGeometry(_crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Stem
  const stemH = height * 0.7;
  const stem = new THREE.CylinderGeometry(0.03, 0.05, stemH, 4);
  stem.translate(0, stemH / 2, 0);
  parts.push(stem);

  // Flower head
  const head = new THREE.SphereGeometry(0.2, 5, 5);
  head.translate(0, height, 0);
  parts.push(head);

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildCoverCropGeometry(_crop: Crop, height: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  const patch = new THREE.SphereGeometry(0.3, 4, 4);
  patch.scale(1, 0.15, 1);
  patch.translate(0, height / 2, 0);
  parts.push(patch);

  return mergeGeometries(parts) ?? new THREE.BufferGeometry();
}

function buildPlantGeometry(crop: Crop, height: number): THREE.BufferGeometry {
  switch (crop.category) {
    case 'vegetable':
      return buildVegetableGeometry(crop, height);
    case 'herb':
      return buildHerbGeometry(crop, height);
    case 'fruit':
      return buildFruitGeometry(crop, height);
    case 'grain':
      return buildGrainGeometry(crop, height);
    case 'flower':
      return buildFlowerGeometry(crop, height);
    case 'cover_crop':
      return buildCoverCropGeometry(crop, height);
    default:
      return buildVegetableGeometry(crop, height);
  }
}

// ---------------------------------------------------------------------------
// Photoreal botanical templates → single-draw-call InstancedMesh batching
// ---------------------------------------------------------------------------

/**
 * Module-cached template for a (crop, stage, templateHeight): sculpted hero
 * botanical geometry + fast silhouette LOD + PBR foliage material, built once
 * and reused across every rebuild for the session (never disposed with batches
 * — see header memory-bound note).
 */
function getVoxelTemplate(
  crop: Crop,
  stage: number,
  templateHeight: number,
  state?: PlantStateVisual,
): VoxelTemplate | null {
  const leafPattern = crop.category === 'fungus' ? null : classifyLeafDetailPattern(crop.slug ?? crop.name);
  const key = `${crop.name}|${stage}|${state ?? 'alive'}|${templateHeight.toFixed(3)}|${leafPattern ?? ''}`;
  const cached = voxelTemplateCache.get(key);
  if (cached) return cached;

  const built = buildPhotorealCrop(
    crop.name,
    crop.category,
    crop.colorHex,
    stage,
    templateHeight,
    state,
  );
  const material = createFoliageMaterial(swayAmountFor(crop) * 1.6, templateHeight, leafPattern);
  const tpl: VoxelTemplate = {
    geometry: built.geometry,
    lodGeometry: built.lodGeometry,
    material,
    padRx: built.padRx,
    padRz: built.padRz,
    padHilled: built.padHilled,
  };
  voxelTemplateCache.set(key, tpl);
  return tpl;
}

/** Apply the stress tint to a batch's cached template materials IN PLACE —
 * persistent materials must never be recreated per update. ≤0.2 = untinted.
 * Batch-owned procedural geometry keeps its plain crop color (as before). */
function applyStressTint(batch: PlantBatch, stress: number): void {
  if (batch.fallback) return;
  const r = 1;
  const g = 1 - stress * 0.35;
  const b = 1 - stress * 0.55;
  for (const stageMesh of batch.stages.values()) {
    if (stageMesh.ownsGeometry) continue;
    const mat = stageMesh.mesh.material as THREE.MeshStandardMaterial;
    mat.color.setRGB(r, g, b);
  }
}

/**
 * Batch tint stress: run mode (opts.stressByCell present) → MAX per-cell
 * effective stress across the batch's live cells, so a suffering crop LOOKS
 * suffering (max matches the RunInspector row aggregation — one stressed
 * sowing yellows the crop's field); legacy mode → scenarioGrowthMod().stress,
 * byte-identical to the pre-run behavior. Run mode passes scenario undefined,
 * so the two sources never fight over the same material.
 */
function batchTintStress(
  batch: PlantBatch,
  crop: Crop,
  plan: PlanState,
  scenario: ScenarioType | undefined,
  growthCtx: GrowthModCtx | undefined,
  opts: PlantUpdateOptions | undefined,
): number {
  const byCell = opts?.stressByCell;
  if (byCell) {
    let max = 0;
    for (const key of batch.cells.keys()) {
      const s = byCell.get(key);
      if (s !== undefined && s > max) max = s;
    }
    return max;
  }
  return scenario ? scenarioGrowthMod(crop, scenario, plan.surface ?? 'outdoor', growthCtx).stress : 0;
}

// --- Scratch objects (module-level: the per-frame path must not allocate) ---

const scratchObj = new THREE.Object3D();
const scratchMatrix = new THREE.Matrix4();
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Compose one cell's instance matrix. Growth interpolation: the template is
 * normalized to `fullHeight × templateScaleT(stage)` at unit scale, so
 * displaying progress p inside stage k means scaling by
 * `templateScaleT-of-p / templateScaleT(k)` — continuous across stage swaps
 * (both sides resolve to the same world height at the boundary) and exactly
 * the pre-interpolation look when p sits on the stage center (scale 1).
 */
function writeCellMatrix(stageMesh: StageMesh, cell: CellSlot): void {
  // Alive cells floor their displayed growth fraction so Day-0 sprouts are
  // visible; authored state poses keep their exact stage-center scale.
  const rawFrac = 0.15 + 0.85 * cell.visualProgress;
  const shownFrac = cell.state === undefined ? Math.max(rawFrac, MIN_SPROUT_FRACTION) : rawFrac;
  const growthScale = shownFrac / templateScaleT(cell.stage);
  // Wilt channel (SPEC-GROWTH-VISUAL §2.2 Tier 1): base-anchored lean + canopy
  // squash folded into the same matrix write. wilt01 = 0 ⇒ bit-identical to
  // the pre-channel matrix (rotation.set(0, rotY, 0), no Y squash).
  const wilt = cell.wilt01;
  const growthBase = growthScale * cell.baseScale;
  scratchObj.position.set(cell.x, cell.y, cell.z);
  scratchObj.rotation.set(wilt * 0.1, cell.rotY, wilt * 0.3);
  scratchObj.scale.set(growthBase, growthBase * (1 - wilt * 0.18), growthBase);
  scratchObj.updateMatrix();
  if (cell.nearSlot !== undefined && cell.nearSlot >= 0 && stageMesh.nearMesh) {
    stageMesh.nearMesh.setMatrixAt(cell.nearSlot, scratchObj.matrix);
    stageMesh.nearMesh.instanceMatrix.needsUpdate = true;
    stageMesh.mesh.setMatrixAt(cell.slot, ZERO_MATRIX);
  } else {
    stageMesh.mesh.setMatrixAt(cell.slot, scratchObj.matrix);
  }
}

const scratchColor = new THREE.Color();

/**
 * Per-instance color = condition tint × seeded genetic variation
 * (SPEC-GROWTH-VISUAL §2.2 Tier 1 — instanceColor multiplies the vertex
 * colors in three r184; zero extra draw calls). Variation applies in every
 * mode (de-clone); the tint multiplies in only when the projection provides
 * one.
 */
function cellInstanceColor(key: string, view: PlantViewParams | undefined): { r: number; g: number; b: number } {
  const v = variationForCell(key);
  if (view?.tint) {
    return { r: v.r * view.tint.r, g: v.g * view.tint.g, b: v.b * view.tint.b };
  }
  return v;
}

/** Write one cell's instance color buffer entry (lazily creates instanceColor). */
function writeCellColor(stageMesh: StageMesh, cell: CellSlot): void {
  scratchColor.setRGB(cell.tintR, cell.tintG, cell.tintB);
  stageMesh.mesh.setColorAt(cell.slot, scratchColor);
  if (stageMesh.mesh.instanceColor) stageMesh.mesh.instanceColor.needsUpdate = true;
  if (cell.nearSlot !== undefined && cell.nearSlot >= 0 && stageMesh.nearMesh) {
    stageMesh.nearMesh.setColorAt(cell.nearSlot, scratchColor);
    if (stageMesh.nearMesh.instanceColor) stageMesh.nearMesh.instanceColor.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Batch lifecycle + reconcile
// ---------------------------------------------------------------------------

function swayAmountFor(crop: Crop): number {
  switch (crop.category) {
    case 'grain':
    case 'flower':
      return 0.04;
    case 'vegetable':
    case 'fruit':
      return 0.015;
    default:
      return 0.005;
  }
}

/** Create an empty batch (voxel or fallback) for a crop and add it to the scene. */
function createBatch(
  cropId: number,
  crop: Crop,
  _plan: PlanState,
  fullHeight: number,
  scene: THREE.Scene,
): PlantBatch {
  const group = new THREE.Group();
  group.name = `plants:${crop.name}`;
  group.castShadow = false;
  group.receiveShadow = false;
  scene.add(group);

  const batch: PlantBatch = {
    group,
    count: 0,
    cropId,
    swayAmount: swayAmountFor(crop),
    fullHeight,
    stages: new Map<string, StageMesh>(),
    cells: new Map<string, CellSlot>(),
  };

  // Fallback probe: the creative library is keyed by NAME (cropAssetMap);
  // unmapped names with a category fallback archetype (wave 5) still take
  // the VOXEL template path via makeCropForCustom — only categories with no
  // representative at all keep the procedural clone path.
  if (!hasVoxelPathFor(crop)) {
    batch.fallback = { stages: new Map<number, FallbackStage>(), instances: new Map() };
  }
  return batch;
}

function restoreStageInstances(batch: PlantBatch, smKey: string, sm: StageMesh): void {
  if (sm.nearMesh && sm.nearKeys && sm.nearKeys.length > 0) {
    for (let i = 0; i < sm.nearKeys.length; i++) {
      const key = sm.nearKeys[i];
      if (!key) continue;
      const cell = batch.cells.get(key);
      if (cell && stageKey(cell.stage, cell.state) === smKey && cell.nearSlot !== undefined && cell.nearSlot >= 0) {
        cell.nearSlot = -1;
        writeCellMatrix(sm, cell);
      }
    }
    sm.nearKeys.length = 0;
    sm.nearMesh.count = 0;
    sm.nearMesh.visible = false;
    sm.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Allocate (or grow) the InstancedMesh for a stage, instancing a cached template. */
function ensureStageMesh(
  batch: PlantBatch,
  crop: Crop,
  stage: number,
  needed: number,
  state?: PlantStateVisual,
): StageMesh {
  let sm = batch.stages.get(stageKey(stage, state));
  const capacity = Math.max(needed, 8);

  if (!sm) {
    // State templates pass the FULL batch height as the base; the per-state
    // factor (builder override aware) is applied inside buildNormalizedVoxelRoot.
    const templateHeight = state ? batch.fullHeight : batch.fullHeight * templateScaleT(stage);
    const tpl = getVoxelTemplate(crop, stage, templateHeight, state);
    let geometry: THREE.BufferGeometry;
    let material: THREE.Material;
    let ownsGeometry = false;
    if (tpl) {
      geometry = tpl.geometry;
      material = tpl.material;
    } else {
      // Rare: the asset exists but produced no mergeable static geometry for
      // this stage (merge failed) — instance the procedural geometry instead
      // of dropping the plants. Batch-owned resources, freed with the batch.
      geometry = buildPlantGeometry(crop, templateHeight);
      material = new THREE.MeshBasicMaterial({ color: crop.colorHex });
      ownsGeometry = true;
    }
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.name = `plants-inst:${crop.name}:s${stage}`;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.frustumCulled = false; // instances span the whole plan
    batch.group.add(mesh);
    sm = {
      mesh,
      capacity,
      count: 0,
      slotKeys: new Array<string | undefined>(capacity),
      ...(ownsGeometry ? { ownsGeometry } : {}),
      ...(tpl && tpl.lodGeometry !== geometry ? { lodGeometry: tpl.lodGeometry } : {}),
    };
    batch.stages.set(stageKey(stage, state), sm);
    return sm;
  }

  if (sm.capacity < needed) {
    const newCap = Math.max(needed, Math.ceil(sm.capacity * 1.5));
    const mesh = new THREE.InstancedMesh(sm.mesh.geometry, sm.mesh.material, newCap);
    mesh.name = sm.mesh.name;
    mesh.receiveShadow = true;
    mesh.count = sm.count;
    mesh.frustumCulled = false;
    (mesh.instanceMatrix.array as Float32Array).set(
      (sm.mesh.instanceMatrix.array as Float32Array).subarray(0, sm.count * 16),
    );
    mesh.instanceMatrix.needsUpdate = true;
    if (sm.mesh.instanceColor) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(newCap * 3).fill(1), 3);
      (mesh.instanceColor.array as Float32Array).set(
        (sm.mesh.instanceColor.array as Float32Array).subarray(0, sm.count * 3),
      );
      mesh.instanceColor.needsUpdate = true;
    }
    sm.mesh.removeFromParent();
    sm.mesh.dispose(); // instance buffers only — geometry/material are cached
    batch.group.add(mesh);
    const slotKeys = sm.slotKeys.slice();
    slotKeys.length = newCap;
    sm.mesh = mesh;
    sm.capacity = newCap;
    sm.slotKeys = slotKeys;
  }
  return sm;
}

/**
 * Remove one cell's instance from its stage mesh (swap-with-last so no
 * compaction is needed). Updates the moved occupant's slot in `batch.cells`.
 */
function removeInstance(batch: PlantBatch, cell: CellSlot): void {
  const sm = batch.stages.get(stageKey(cell.stage, cell.state));
  if (!sm) return;
  if (cell.nearSlot !== undefined && cell.nearSlot >= 0 && sm.nearMesh) {
    sm.nearMesh.setMatrixAt(cell.nearSlot, ZERO_MATRIX);
    sm.nearMesh.instanceMatrix.needsUpdate = true;
    if (sm.nearKeys && cell.nearSlot < sm.nearKeys.length) {
      sm.nearKeys[cell.nearSlot] = '';
    }
    cell.nearSlot = -1;
    sm.lodDirty = true;
  }
  const last = sm.count - 1;
  if (cell.slot < 0 || cell.slot > last) return;
  if (cell.slot !== last) {
    sm.mesh.getMatrixAt(last, scratchMatrix);
    sm.mesh.setMatrixAt(cell.slot, scratchMatrix);
    const movedColor = sm.mesh.instanceColor;
    if (movedColor) {
      const from = last * 3;
      const to = cell.slot * 3;
      movedColor.array[to] = movedColor.array[from];
      movedColor.array[to + 1] = movedColor.array[from + 1];
      movedColor.array[to + 2] = movedColor.array[from + 2];
      movedColor.needsUpdate = true;
    }
    const movedKey = sm.slotKeys[last];
    sm.slotKeys[cell.slot] = movedKey;
    if (movedKey !== undefined) {
      const moved = batch.cells.get(movedKey);
      if (moved && moved.stage === cell.stage) moved.slot = cell.slot;
    }
  }
  sm.slotKeys[last] = undefined;
  sm.count--;
}

/** Build the per-stage clone prototype for the procedural fallback path. */
function ensureFallbackStage(batch: PlantBatch, crop: Crop, stage: number, fullHeight: number): FallbackStage {
  const existing = batch.fallback?.stages.get(stage);
  if (existing) return existing;
  const fb = batch.fallback!;
  const targetHeight = fullHeight * templateScaleT(stage);
  const geometry = buildPlantGeometry(crop, targetHeight);
  const material = new THREE.MeshBasicMaterial({ color: crop.colorHex });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const holder = new THREE.Group();
  holder.add(mesh);
  const stageTpl: FallbackStage = { root: holder, geometry, material };
  fb.stages.set(stage, stageTpl);
  return stageTpl;
}

/** Rebuild a fallback batch's clones from the given cell keys. */
function reconcileFallbackBatch(
  batch: PlantBatch,
  crop: Crop,
  plan: PlanState,
  keys: string[],
  currentDate: Date | undefined,
  scenario: ScenarioType | undefined,
  growthCtx: GrowthModCtx | undefined,
  opts: PlantUpdateOptions | undefined,
): void {
  const fb = batch.fallback!;
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const now = currentDate ?? new Date();
  const plantedAtMap = plan.plantedAt ?? {};
  const mod = scenario ? scenarioGrowthMod(crop, scenario, plan.surface ?? 'outdoor', growthCtx) : null;

  const wanted = new Map<string, number>(); // key → stage
  for (const key of keys) {
    const computed = currentDate ? growthProgress(crop, plantedAtMap[key], now, mod?.rate ?? 1) : 1;
    const override = opts?.viewByCell?.get(key)?.growth ?? opts?.progressByCell?.get(key);
    const progress = override !== undefined ? Math.max(computed, override) : computed;
    wanted.set(key, stageForScale(progress));
  }

  // Remove clones that vanished or changed stage (clone = per-stage geometry).
  for (const [key, inst] of fb.instances) {
    const stage = wanted.get(key);
    if (stage !== inst.stage) {
      inst.obj.removeFromParent();
      fb.instances.delete(key);
    }
  }

  // Add missing clones.
  for (const [key, stage] of wanted) {
    if (fb.instances.has(key)) continue;
    const stageTpl = ensureFallbackStage(batch, crop, stage, batch.fullHeight);
    const [cellX, cellY] = parseKey(key);
    const jitter = jitterForCell(cellX, cellY, plan.cellM);
    const inst = stageTpl.root.clone(true);
    inst.name = `plant:${crop.name}:${key}`;
    inst.rotation.y = jitter.rotY;
    // Same Day-0 floor as writeCellMatrix: low early stages must stay visible.
    inst.scale.setScalar(
      jitter.scaleY * Math.max(1, MIN_SPROUT_FRACTION / templateScaleT(stage)),
    );
    const px = cellX * plan.cellM + plan.cellM / 2 + offsetX + jitter.offsetX;
    const pz = cellY * plan.cellM + plan.cellM / 2 + offsetZ + jitter.offsetZ;
    inst.position.set(
      px,
      resolveCellWorldY(plan, key, cellX, cellY, opts, px, pz),
      pz,
    );
    batch.group.add(inst);
    fb.instances.set(key, { stage, obj: inst });
  }

  batch.count = keys.length;
}

/**
 * Diff-and-patch one voxel-instanced batch against the desired per-cell
 * assignment. Only changed cells touch GPU buffers; templates never rebuild.
 */
function reconcileVoxelBatch(
  batch: PlantBatch,
  crop: Crop,
  plan: PlanState,
  keys: string[],
  currentDate: Date | undefined,
  scenario: ScenarioType | undefined,
  growthCtx: GrowthModCtx | undefined,
  opts: PlantUpdateOptions | undefined,
): void {
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const now = currentDate ?? new Date();
  const plantedAtMap = plan.plantedAt ?? {};
  const mod = scenario ? scenarioGrowthMod(crop, scenario, plan.surface ?? 'outdoor', growthCtx) : null;

  // Pass 1 — desired assignment per cell (plain records; update-time
  // allocation is fine, only the per-frame path must be allocation-free).
  interface Desired {
    stage: number;
    state?: PlantStateVisual;
    progress: number;
    x: number;
    y: number;
    z: number;
    rotY: number;
    baseScale: number;
    wilt01: number;
    tintR: number;
    tintG: number;
    tintB: number;
  }
  const viewByCell = opts?.viewByCell;
  const archOfCrop = cropAssetMap[crop.name]?.archetype;
  const desired = new Map<string, Desired>();
  for (const key of keys) {
    const [cellX, cellY] = parseKey(key);
    const view = viewByCell?.get(key);
    // Lifecycle state: dedicated geometry when the archetype authored it
    // (SPEC §2.2 Tier 2); otherwise the Tier-1 tint+wilt channels carry it.
    const lifecycle = view?.lifecycle;
    const state =
      lifecycle !== undefined && lifecycle !== 'alive' && hasStateBuilder(archOfCrop, lifecycle)
        ? lifecycle
        : undefined;
    const computed = currentDate ? growthProgress(crop, plantedAtMap[key], now, mod?.rate ?? 1) : 1;
    const override = view?.growth ?? opts?.progressByCell?.get(key);
    const progress = override !== undefined ? Math.max(computed, override) : computed;
    const stage = view ? view.stage : stageForScale(progress);
    // State geometry is a single authored pose: pin progress to the stage's
    // ramp point so the instance scale resolves to exactly 1 (authored
    // height), and suppress the Tier-1 tint/wilt channels — the pose and
    // baked state palette carry the read.
    const shownProgress = state ? stage / 5 : progress;
    const jitter = jitterForCell(cellX, cellY, plan.cellM);
    const tint = cellInstanceColor(key, state ? undefined : view);
    const px = cellX * plan.cellM + plan.cellM / 2 + offsetX + jitter.offsetX;
    const pz = cellY * plan.cellM + plan.cellM / 2 + offsetZ + jitter.offsetZ;
    desired.set(key, {
      stage,
      state,
      progress: shownProgress,
      x: px,
      y: resolveCellWorldY(plan, key, cellX, cellY, opts, px, pz),
      z: pz,
      rotY: jitter.rotY,
      baseScale: jitter.scaleY,
      wilt01: state ? 0 : (view?.wilt ?? 0),
      tintR: tint.r,
      tintG: tint.g,
      tintB: tint.b,
    });
  }

  // Pass 2 — remove instances for cells that vanished or changed stage.
  // visualProgress of stage-changing cells is carried over so the eased size
  // is continuous across the template move (no pop at stage swaps).
  const carriedVisual = new Map<string, number>();
  for (const [key, cell] of batch.cells) {
    const want = desired.get(key);
    if (!want || want.stage !== cell.stage || want.state !== cell.state) {
      carriedVisual.set(key, cell.visualProgress);
      removeInstance(batch, cell);
      batch.cells.delete(key);
    }
  }

  // Pass 3 — patch survivors in place and add new cells.
  for (const [key, want] of desired) {
    const prev = batch.cells.get(key);
    if (prev) {
      const sm = batch.stages.get(stageKey(prev.stage, prev.state))!;
      prev.targetProgress = want.progress;
      if (
        prev.x !== want.x || prev.y !== want.y || prev.z !== want.z ||
        prev.rotY !== want.rotY || prev.baseScale !== want.baseScale ||
        prev.wilt01 !== want.wilt01
      ) {
        prev.x = want.x;
        prev.y = want.y;
        prev.z = want.z;
        prev.rotY = want.rotY;
        prev.baseScale = want.baseScale;
        prev.wilt01 = want.wilt01;
        writeCellMatrix(sm, prev);
        sm.mesh.instanceMatrix.needsUpdate = true;
      }
      if (prev.tintR !== want.tintR || prev.tintG !== want.tintG || prev.tintB !== want.tintB) {
        prev.tintR = want.tintR;
        prev.tintG = want.tintG;
        prev.tintB = want.tintB;
        writeCellColor(sm, prev);
      }
      continue;
    }
    const sm = ensureStageMesh(batch, crop, want.stage, (batch.stages.get(stageKey(want.stage, want.state))?.count ?? 0) + 1, want.state);
    const carried = carriedVisual.get(key);
    const cell: CellSlot = {
      stage: want.stage,
      state: want.state,
      slot: sm.count,
      x: want.x,
      y: want.y,
      z: want.z,
      rotY: want.rotY,
      baseScale: want.baseScale,
      targetProgress: want.progress,
      // Brand-new plants start AT their target (no grow-in); stage-changing
      // plants continue from their eased visual size.
      visualProgress: carried ?? want.progress,
      wilt01: want.wilt01,
      tintR: want.tintR,
      tintG: want.tintG,
      tintB: want.tintB,
    };
    writeCellMatrix(sm, cell);
    writeCellColor(sm, cell);
    sm.slotKeys[sm.count] = key;
    sm.count++;
    sm.mesh.instanceMatrix.needsUpdate = true;
    batch.cells.set(key, cell);
  }

  // Pass 4 — sync draw counts. needsUpdate unconditionally: removals swap
  // matrices (removeInstance) without touching flags themselves.
  for (const [smKey, sm] of batch.stages) {
    // Only final occupancy matters, including crossings within spare capacity.
    if (sm.count > HIGH_DENSITY_LOD_THRESHOLD && sm.lodGeometry && !sm.heroGeometry) {
      sm.heroGeometry = sm.mesh.geometry;
      sm.mesh.geometry = sm.lodGeometry;
    } else if (sm.count <= HIGH_DENSITY_LOD_THRESHOLD && sm.heroGeometry) {
      restoreStageInstances(batch, smKey, sm);
      sm.mesh.geometry = sm.heroGeometry;
      sm.heroGeometry = undefined;
    }
    sm.mesh.castShadow = sm.count <= MAX_SHADOW_INSTANCES;
    sm.mesh.count = sm.count;
    sm.mesh.instanceMatrix.needsUpdate = true;
    if (sm.heroGeometry) sm.lodDirty = true;
  }
  batch.count = keys.length;
}

// ---------------------------------------------------------------------------
// Soil pads (SPEC-GROWTH-VISUAL wave 4)
// ---------------------------------------------------------------------------

/** Radius of the shared unit pad geometry, in geometry units (unitPadGeometry). */
const PAD_UNIT_R = 3;

interface PadMesh {
  mesh: THREE.InstancedMesh;
  capacity: number;
  count: number;
  /** Reverse index slot → cellKey, for swap-with-last removal. */
  keys: (string | undefined)[];
}

interface PadState {
  flat: PadMesh;
  hilled: PadMesh;
  /** cellKey → which mesh + slot. */
  index: Map<string, { kind: 'flat' | 'hilled'; slot: number }>;
  material: THREE.MeshStandardMaterial;
}

let padState: PadState | null = null;

/** Unit pad geometries live for the session (mirrors voxelTemplateCache
 *  semantics — built once, shared by every pad-state rebuild). */
let padGeoCache: { flat: THREE.BufferGeometry; hilled: THREE.BufferGeometry } | null = null;
function padGeometries(): { flat: THREE.BufferGeometry; hilled: THREE.BufferGeometry } {
  if (!padGeoCache) {
    padGeoCache = {
      flat: buildOrganicSoilPadGeometry(false),
      hilled: buildOrganicSoilPadGeometry(true),
    };
  }
  return padGeoCache;
}

/** Moisture → pad tint multiplier (instanceColor × baked soil vertex colors).
 *  Bone-dry (m=0) lifts the pad toward pale dust, saturated (m=1) sinks it to
 *  wet-dark — the range is wide enough to read at game-camera distance (the
 *  first cut's ±20% was invisible under Lambert lighting; critic round 2).
 *  Null moisture = untinted (baked colors). */
function padMoistureTint(m: number | null | undefined): { r: number; g: number; b: number } {
  if (m === null || m === undefined) return { r: 1, g: 1, b: 1 };
  // Dusty-pale at m=0, wet-dark (slightly cool) at m=1 — ~2.9× end-to-end.
  return { r: 1.45 - 0.95 * m, g: 1.42 - 0.96 * m, b: 1.38 - 0.94 * m };
}

function newPadMesh(geo: THREE.BufferGeometry, material: THREE.Material, name: string): PadMesh {
  const mesh = new THREE.InstancedMesh(geo, material, 64);
  mesh.name = name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.count = 0;
  mesh.frustumCulled = false; // instances span the whole plan
  return { mesh, capacity: 64, count: 0, keys: new Array<string | undefined>(64) };
}

function ensurePadState(scene: THREE.Scene): PadState {
  if (padState) return padState;
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
    envMapIntensity: 0.22,
  });
  attachStructureWeatherShader(material, {
    porosity: 0.96, snowCapScale: 1.0, cacheId: 'soil-pads', worldSpaceNoise: true,
  });
  const geo = padGeometries();
  padState = {
    flat: newPadMesh(geo.flat, material, 'soil-pads:flat'),
    hilled: newPadMesh(geo.hilled, material, 'soil-pads:hilled'),
    index: new Map(),
    material,
  };
  scene.add(padState.flat.mesh, padState.hilled.mesh);
  return padState;
}

function growPadMesh(pm: PadMesh): void {
  const parent = pm.mesh.parent;
  const newCap = Math.ceil(pm.capacity * 1.5);
  const mesh = new THREE.InstancedMesh(pm.mesh.geometry, pm.mesh.material, newCap);
  mesh.name = pm.mesh.name;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.count = pm.count;
  mesh.frustumCulled = false;
  (mesh.instanceMatrix.array as Float32Array).set(
    (pm.mesh.instanceMatrix.array as Float32Array).subarray(0, pm.count * 16),
  );
  mesh.instanceMatrix.needsUpdate = true;
  if (pm.mesh.instanceColor) {
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(newCap * 3).fill(1), 3);
    (mesh.instanceColor.array as Float32Array).set(
      (pm.mesh.instanceColor.array as Float32Array).subarray(0, pm.count * 3),
    );
    mesh.instanceColor.needsUpdate = true;
  }
  pm.mesh.removeFromParent();
  pm.mesh.dispose(); // instance buffers only — shared geometry/material survive
  parent?.add(mesh);
  pm.mesh = mesh;
  pm.capacity = newCap;
  pm.keys = pm.keys.slice();
  pm.keys.length = newCap;
}

function writePadInstance(pm: PadMesh, slot: number, x: number, y: number, z: number, rx: number, rz: number, tint: { r: number; g: number; b: number }): void {
  scratchObj.position.set(x, y, z);
  scratchObj.rotation.set(0, 0, 0);
  // Uniform Y scale by the SAME factor as X — geometry units are voxels, so a
  // y-scale of 1 would leave the pad ~1 m tall (the wave-4 critic catch).
  const sxz = rx / PAD_UNIT_R;
  scratchObj.scale.set(sxz, sxz, rz / PAD_UNIT_R);
  scratchObj.updateMatrix();
  pm.mesh.setMatrixAt(slot, scratchObj.matrix);
  scratchColor.setRGB(tint.r, tint.g, tint.b);
  pm.mesh.setColorAt(slot, scratchColor);
  pm.mesh.instanceMatrix.needsUpdate = true;
  if (pm.mesh.instanceColor) pm.mesh.instanceColor.needsUpdate = true;
}

function removePadInstance(key: string): void {
  const ps = padState;
  if (!ps) return;
  const entry = ps.index.get(key);
  if (!entry) return;
  const pm = ps[entry.kind];
  const last = pm.count - 1;
  if (entry.slot >= 0 && entry.slot <= last) {
    if (entry.slot !== last) {
      pm.mesh.getMatrixAt(last, scratchMatrix);
      pm.mesh.setMatrixAt(entry.slot, scratchMatrix);
      if (pm.mesh.instanceColor) {
        const from = last * 3;
        const to = entry.slot * 3;
        pm.mesh.instanceColor.array[to] = pm.mesh.instanceColor.array[from];
        pm.mesh.instanceColor.array[to + 1] = pm.mesh.instanceColor.array[from + 1];
        pm.mesh.instanceColor.array[to + 2] = pm.mesh.instanceColor.array[from + 2];
        pm.mesh.instanceColor.needsUpdate = true;
      }
      const movedKey = pm.keys[last];
      pm.keys[entry.slot] = movedKey;
      if (movedKey !== undefined) {
        const moved = ps.index.get(movedKey);
        if (moved) moved.slot = entry.slot;
      }
      pm.mesh.instanceMatrix.needsUpdate = true;
    }
    pm.keys[last] = undefined;
    pm.count--;
    pm.mesh.count = pm.count;
  }
  ps.index.delete(key);
}

/**
 * Day-keyed reconcile of the shared pad instances against the live plan:
 * one flat + one hilled InstancedMesh carry every template-path cell's pad
 * (two extra draw calls worst case), tinted per cell by the projection's
 * moisture passthrough. Fallback (procedural) cells never had baked pads and
 * keep that behavior. Runs at updatePlants cadence — never per frame.
 */
function reconcilePads(
  batches: PlantBatch[],
  plan: PlanState,
  cropById: Map<number, Crop>,
  scene: THREE.Scene,
  viewByCell: Map<string, PlantViewParams> | undefined,
): void {
  const ps = ensurePadState(scene);
  const batchByCrop = new Map<number, PlantBatch>();
  for (const batch of batches) batchByCrop.set(batch.cropId, batch);

  interface DesiredPad { x: number; z: number; y: number; rx: number; rz: number; hilled: boolean; tint: { r: number; g: number; b: number } }
  const desired = new Map<string, DesiredPad>();
  let dbgNoBatch = 0; let dbgNoCell = 0; let dbgNoTpl = 0; let dbgNoPad = 0; let dbgOk = 0; let dbgMoist = 0;
  for (const key of Object.keys(plan.planting)) {
    const crop = cropById.get(plan.planting[key]!);
    if (!crop) continue;
    const batch = batchByCrop.get(crop.id);
    if (!batch || batch.fallback) { dbgNoBatch++; continue; }
    const cell = batch.cells.get(key);
    if (!cell) { dbgNoCell++; continue; }
    const templateHeight = cell.state ? batch.fullHeight : batch.fullHeight * templateScaleT(cell.stage);
    const tpl = getVoxelTemplate(crop, cell.stage, templateHeight, cell.state);
    if (!tpl) { dbgNoTpl++; continue; }
    if (!tpl.padRx || !tpl.padRz) { dbgNoPad++; continue; }
    dbgOk++;
    if (viewByCell?.get(key)?.moisture != null) dbgMoist++;
    desired.set(key, {
      x: cell.x,
      y: cell.y,
      z: cell.z,
      rx: tpl.padRx,
      rz: tpl.padRz,
      hilled: tpl.padHilled ?? false,
      tint: padMoistureTint(viewByCell?.get(key)?.moisture),
    });
  }

  // Remove pads whose cell vanished (or fell back / lost its template).
  for (const key of [...ps.index.keys()]) {
    if (!desired.has(key)) removePadInstance(key);
  }

  for (const [key, want] of desired) {
    const prev = ps.index.get(key);
    const kind: 'flat' | 'hilled' = want.hilled ? 'hilled' : 'flat';
    if (prev && prev.kind === kind) {
      writePadInstance(ps[prev.kind], prev.slot, want.x, want.y, want.z, want.rx, want.rz, want.tint);
      continue;
    }
    if (prev) removePadInstance(key); // kind changed (e.g. stage move to a hilled state)
    const pm = ps[kind];
    if (pm.count >= pm.capacity) growPadMesh(pm); // mutates pm.mesh in place
    const slot = pm.count;
    writePadInstance(pm, slot, want.x, want.y, want.z, want.rx, want.rz, want.tint);
    pm.keys[slot] = key;
    pm.count++;
    pm.mesh.count = pm.count;
    ps.index.set(key, { kind, slot });
  }

  ps.flat.mesh.count = ps.flat.count;
  ps.hilled.mesh.count = ps.hilled.count;
  padDebugCounts = { ok: dbgOk, noBatch: dbgNoBatch, noCell: dbgNoCell, noTpl: dbgNoTpl, noPad: dbgNoPad, moist: dbgMoist };
}

let padDebugCounts = { ok: 0, noBatch: 0, noCell: 0, noTpl: 0, noPad: 0, moist: 0 };

/** DEV-only introspection for the #ff-env-bridge probe (wave 4). */
export function __padProbe(): { flat: number; hilled: number; sample: string; dbg: string } | null {
  if (!padState) return null;
  const sample: string[] = [];
  padState.flat.mesh.instanceColor?.array?.slice?.(0, 9).forEach((v) => sample.push(v.toFixed(2)));
  const c = padDebugCounts;
  return {
    flat: padState.flat.count,
    hilled: padState.hilled.count,
    sample: sample.join(','),
    dbg: `ok=${c.ok} noBatch=${c.noBatch} noCell=${c.noCell} noTpl=${c.noTpl} noPad=${c.noPad} moist=${c.moist}`,
  };
}

/**
 * Build InstancedMesh batches: one draw call per (crop, stage) template.
 * Templates come from the module-level persistent cache; this is only
 * expensive the first time each (crop, stage) is seen.
 */
export function buildPlants(
  plan: PlanState,
  cropById: Map<number, Crop>,
  scene: THREE.Scene,
  currentDate?: Date,
  scenario?: ScenarioType,
  growthCtx?: GrowthModCtx,
  opts?: PlantUpdateOptions,
): PlantBatch[] {
  const batches: PlantBatch[] = [];
  const cellsByCropId = new Map<number, string[]>();
  for (const key of Object.keys(plan.planting)) {
    const cropId = plan.planting[key]!;
    const arr = cellsByCropId.get(cropId);
    if (arr) arr.push(key);
    else cellsByCropId.set(cropId, [key]);
  }

  for (const [cropId, keys] of cellsByCropId) {
    const crop = cropById.get(cropId);
    if (!crop) continue;
    const rawScale = opts?.plantScale ?? SURFACE_PLANT_SCALE[plan.surface ?? 'outdoor'];
    const fullHeight = resolvePhotorealBatchHeight(crop, rawScale, opts?.elevationM ?? 0);
    const batch = createBatch(cropId, crop, plan, fullHeight, scene);
    if (batch.fallback) {
      reconcileFallbackBatch(batch, crop, plan, keys, currentDate, scenario, growthCtx, opts);
    } else {
      reconcileVoxelBatch(batch, crop, plan, keys, currentDate, scenario, growthCtx, opts);
      // Run mode (viewByCell): per-instance color carries stress — reset the
      // shared template material to white so batch + instance tints don't
      // compound. Legacy paths keep the scenario / MAX-stress batch tint.
      applyStressTint(batch, opts?.viewByCell ? 0 : batchTintStress(batch, crop, plan, scenario, growthCtx, opts));
    }
    batches.push(batch);
  }

  reconcilePads(batches, plan, cropById, scene, opts?.viewByCell);
  return batches;
}

/**
 * Reconcile plant batches with the plan: keep per-cell→template assignments,
 * diff them, and rewrite only what changed (moved stages, moved cells, new /
 * removed plants, stress tint). Geometry is NEVER re-merged on this path —
 * batches whose template height changed (surface switch, crop edit) are
 * re-instanced from the persistent template cache; a crop leaving the plan
 * disposes its batch (instance buffers) but NOT the cached templates.
 */
export function updatePlants(
  batches: PlantBatch[],
  plan: PlanState,
  cropById: Map<number, Crop>,
  scene: THREE.Scene,
  currentDate?: Date,
  scenario?: ScenarioType,
  growthCtx?: GrowthModCtx,
  opts?: PlantUpdateOptions,
): PlantBatch[] {
  const cellsByCropId = new Map<number, string[]>();
  for (const key of Object.keys(plan.planting)) {
    const cropId = plan.planting[key]!;
    const arr = cellsByCropId.get(cropId);
    if (arr) arr.push(key);
    else cellsByCropId.set(cropId, [key]);
  }

  const reusable = new Map<number, PlantBatch>();
  for (const batch of batches) reusable.set(batch.cropId, batch);

  const next: PlantBatch[] = [];
  for (const [cropId, keys] of cellsByCropId) {
    const crop = cropById.get(cropId);
    if (!crop) continue;

    const rawScale = opts?.plantScale ?? SURFACE_PLANT_SCALE[plan.surface ?? 'outdoor'];
    const fullHeight = resolvePhotorealBatchHeight(crop, rawScale, opts?.elevationM ?? 0);
    let batch = reusable.get(cropId);
    reusable.delete(cropId);

    if (batch && (batch.fullHeight !== fullHeight || batch.fallback)) {
      // Template height changed (surface / crop-definition edit) — or the
      // fallback clone path, which rebuilds per update. Re-instance from the
      // persistent template cache (cheap; no geometry re-merge for voxels).
      disposeBatch(batch);
      batch = undefined;
    }

    if (!batch) {
      batch = createBatch(cropId, crop, plan, fullHeight, scene);
    }

    if (batch.fallback) {
      reconcileFallbackBatch(batch, crop, plan, keys, currentDate, scenario, growthCtx, opts);
    } else {
      reconcileVoxelBatch(batch, crop, plan, keys, currentDate, scenario, growthCtx, opts);
      // Run mode (viewByCell): per-instance color carries stress — reset the
      // shared template material to white so batch + instance tints don't
      // compound. Legacy paths keep the scenario / MAX-stress batch tint.
      applyStressTint(batch, opts?.viewByCell ? 0 : batchTintStress(batch, crop, plan, scenario, growthCtx, opts));
    }
    next.push(batch);
  }

  // Crops that left the plan entirely: free their instance buffers. The
  // module-level template cache survives by design.
  for (const batch of reusable.values()) disposeBatch(batch);

  batches.length = 0;
  batches.push(...next);
  if (!opts?.skipPadReconcile) reconcilePads(next, plan, cropById, scene, opts?.viewByCell);
  return batches;
}

/**
 * Per-frame growth interpolation. Eases every planted cell's visual progress
 * toward the target captured by the last updatePlants call, rewriting only
 * instance matrices of still-moving cells. Zero allocations (module scratch
 * objects), no scene rebuilds, reads only what the batches already hold —
 * safe to call from the rAF update closure every frame.
 */
export function advancePlantGrowth(batches: PlantBatch[], dt: number, easeRate = 4): void {
  const step = Math.min(1, dt * easeRate);
  if (step <= 0) return;
  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!;
    if (batch.fallback || batch.cells.size === 0) continue;
    for (const cell of batch.cells.values()) {
      const diff = cell.targetProgress - cell.visualProgress;
      if (diff > 1e-4 || diff < -1e-4) {
        cell.visualProgress += diff * step;
        if (Math.abs(cell.targetProgress - cell.visualProgress) < 1e-4) {
          cell.visualProgress = cell.targetProgress;
        }
        const sm = batch.stages.get(stageKey(cell.stage, cell.state));
        if (!sm) continue;
        writeCellMatrix(sm, cell);
        sm.mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

export interface FoliageEnvParams {
  sunDirection?: THREE.Vector3;
  sunColor?: THREE.Color;
  sunIntensity?: number;
  indoor?: boolean;
}

/**
 * Drive per-instance GPU foliage wind waves and backlit leaf translucency
 * across every voxel plant batch (zero CPU per-cell cost). Procedural fallback
 * batches retain gentle whole-group tilt.
 */
export function swayPlants(
  batches: PlantBatch[],
  _crops: Map<number, Crop>,
  time: number,
  windStrength: number,
  env?: FoliageEnvParams,
): void {
  const indoor = env?.indoor === true;
  FOLIAGE_UNIFORMS.uFoliageTime.value = time;
  FOLIAGE_UNIFORMS.uFoliageWind.value = indoor ? 0 : Math.min(2.2, Math.max(0, windStrength));
  if (env?.sunDirection) FOLIAGE_UNIFORMS.uSunDir.value.copy(env.sunDirection);
  if (env?.sunColor) FOLIAGE_UNIFORMS.uSunColor.value.copy(env.sunColor);
  if (env?.sunIntensity !== undefined) {
    FOLIAGE_UNIFORMS.uSunTranslucency.value = Math.min(1, Math.max(0, env.sunIntensity * 0.72));
  }

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!;
    if (!batch.fallback) continue;
    const amp = batch.swayAmount * (indoor ? 0 : windStrength);
    if (amp <= 0) {
      batch.group.rotation.set(0, 0, 0);
      continue;
    }
    const phase = time * 1.5 + batch.cropId;
    batch.group.rotation.z = Math.sin(phase) * amp;
    batch.group.rotation.x = Math.cos(time * 1.3 + batch.cropId * 0.7) * amp * 0.6;
  }
}

// Reusable scratch collections for zero-allocation camera-distance LOD updates.
const lodCandidates: Array<{ key: string; cell: CellSlot; distSq: number }> = [];
const lodChosen = new Set<string>();

/**
 * Camera-distance Hero ↔ Chunky Voxel LOD ring for high-density plant batches.
 * Promotes up to NEAR_HERO_BUDGET closest instances within NEAR_HERO_RADIUS_M
 * into full handcrafted hero geometry + cast shadows, while keeping distant
 * instances on ultra-fast chunky voxel LOD. At overview distance (>11 m) the
 * near ring holds 0 instances (0 extra draw calls / 0 extra triangles).
 */
export function updatePlantLOD(
  batches: PlantBatch[],
  cameraPos: THREE.Vector3,
  force = false,
): void {
  const cx = cameraPos.x;
  const cy = cameraPos.y;
  const cz = cameraPos.z;

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b]!;
    if (batch.fallback || batch.cells.size === 0) continue;

    for (const [smKey, sm] of batch.stages) {
      if (!sm.heroGeometry) continue;
      if (!force && !sm.lodDirty && sm.lodLastCamX !== undefined) {
        const mdx = cx - sm.lodLastCamX;
        const mdy = cy - sm.lodLastCamY!;
        const mdz = cz - sm.lodLastCamZ!;
        if (mdx * mdx + mdy * mdy + mdz * mdz < LOD_MOVE_THRESHOLD_SQ) continue;
      }
      sm.lodDirty = false;
      sm.lodLastCamX = cx;
      sm.lodLastCamY = cy;
      sm.lodLastCamZ = cz;

      // Gather live cells inside the hero detail radius.
      lodCandidates.length = 0;
      for (let i = 0; i < sm.count; i++) {
        const key = sm.slotKeys[i];
        if (!key) continue;
        const cell = batch.cells.get(key);
        if (!cell) continue;
        const dx = cell.x - cx;
        const dy = cell.y - cy;
        const dz = cell.z - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 <= NEAR_HERO_RADIUS_SQ) {
          lodCandidates.push({ key, cell, distSq: d2 });
        }
      }

      // Overview fast path: nothing close enough for hero promotion.
      if (lodCandidates.length === 0) {
        restoreStageInstances(batch, smKey, sm);
        continue;
      }

      if (lodCandidates.length > NEAR_HERO_BUDGET) {
        lodCandidates.sort((a, z) => a.distSq - z.distSq);
        lodCandidates.length = NEAR_HERO_BUDGET;
      }

      // Lazily allocate the near hero InstancedMesh on first close-up visit.
      if (!sm.nearMesh) {
        const nearMesh = new THREE.InstancedMesh(sm.heroGeometry, sm.mesh.material, NEAR_HERO_BUDGET);
        nearMesh.name = `${sm.mesh.name}:hero`;
        nearMesh.castShadow = true;
        nearMesh.receiveShadow = true;
        nearMesh.count = 0;
        nearMesh.frustumCulled = false;
        batch.group.add(nearMesh);
        sm.nearMesh = nearMesh;
        sm.nearKeys = [];
      }

      lodChosen.clear();
      for (let i = 0; i < lodCandidates.length; i++) lodChosen.add(lodCandidates[i]!.key);

      // Demote previously promoted cells that moved out of the near ring.
      const prevKeys = sm.nearKeys!;
      for (let i = 0; i < prevKeys.length; i++) {
        const key = prevKeys[i];
        if (!key || lodChosen.has(key)) continue;
        const cell = batch.cells.get(key);
        if (cell && stageKey(cell.stage, cell.state) === smKey && cell.nearSlot !== undefined && cell.nearSlot >= 0) {
          cell.nearSlot = -1;
          writeCellMatrix(sm, cell);
        }
      }

      // Pack active near-ring cells into nearMesh[0..nearCount-1].
      prevKeys.length = 0;
      for (let i = 0; i < lodCandidates.length; i++) {
        const { key, cell } = lodCandidates[i]!;
        cell.nearSlot = i;
        prevKeys.push(key);
        writeCellMatrix(sm, cell);
        writeCellColor(sm, cell);
      }

      sm.nearMesh.count = lodCandidates.length;
      sm.nearMesh.visible = true;
      sm.nearMesh.instanceMatrix.needsUpdate = true;
      if (sm.nearMesh.instanceColor) sm.nearMesh.instanceColor.needsUpdate = true;
      sm.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/** Free one batch's GPU instance buffers / batch-owned resources. The
 * module-level template cache is NEVER touched here (session-lifetime). */
function disposeBatch(batch: PlantBatch): void {
  batch.group.removeFromParent();

  for (const sm of batch.stages.values()) {
    // Frees the instanceMatrix/instanceColor buffers only; shared geometry +
    // material live in voxelTemplateCache and persist. Batch-owned procedural
    // geometry (ownsGeometry) is freed here too.
    sm.mesh.dispose();
    if (sm.nearMesh) sm.nearMesh.dispose();
    if (sm.ownsGeometry) {
      sm.mesh.geometry.dispose();
      (sm.mesh.material as THREE.Material).dispose();
    }
  }
  batch.stages.clear();
  batch.cells.clear();

  const fb = batch.fallback;
  if (fb) {
    for (const stage of fb.stages.values()) {
      stage.geometry.dispose();
      stage.material.dispose();
    }
    fb.stages.clear();
    fb.instances.clear();
    batch.fallback = undefined;
  }
}

/**
 * Dispose plant batches (on scene teardown or when a crop leaves the plan).
 * Only instance buffers and fallback resources are freed — cached template
 * geometry/materials persist for the session (structures.ts treatment).
 */
export function disposePlants(batches: PlantBatch[]): void {
  for (const batch of batches) disposeBatch(batch);
  batches.length = 0;
  if (padState) {
    padState.flat.mesh.removeFromParent();
    padState.hilled.mesh.removeFromParent();
    padState.flat.mesh.dispose();
    padState.hilled.mesh.dispose();
    padState.material.dispose();
    padState = null; // unit geometry cache survives; instances rebuild on demand
  }
}
