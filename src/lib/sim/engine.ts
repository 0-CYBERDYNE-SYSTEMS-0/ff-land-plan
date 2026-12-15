// Deterministic daily-tick sim engine (SPEC-SIM-ECOSYSTEM §3.1 engine.ts).
//
//   createRun(config, ctx) → initial SimState (from the forked basePlan)
//   stepDay(state, env, config, ctx) → { state, events }   — PURE reducer
//   simulateRun(config, envSeries, ctx) → { finalState, events, summary }
//
// Invariants:
//   - NO Math.random: every outcome is a function of (config, envSeries);
//     same inputs replay byte-identically (replay is the storage).
//   - Copy-on-write with structural sharing: untouched cells keep their
//     object identity; the cells Record is cloned at most once per day.
//   - Interventions mutate SimState inside the run — never PlanState.
//   - Water bucket + GDD are the living memory: droughts and heat carry over.

import { cropLibrary } from '@/data/crops';
import { ARCHETYPE_FOR_SURFACE, LEGACY_SURFACE_FOR_ARCHETYPE, archetypes } from '@/creative/archetypes';
import { effectivePlantingArea } from '@/lib/plan';
import { growingTargetKey, parseTargetCellKey, targetCellKey } from '@/lib/growingTargets';
import { effectivePhotoperiodH, environmentDay, NO_CLIMATE_EQUIPMENT, withEnvironmentClimate } from './environment-climate';
import type { SoilProfile } from '@/lib/soil';
import type { ArchetypeId, Crop, CropStartEvent, GrowingTargetRef, SoilCarry } from '@/types';
import type { Observation } from '@/types';
import type {
  CellState,
  CellStress,
  CropCanopyEstablishmentInput,
  CropEstablishmentInput,
  DailyEnvironment,
  DayStats,
  FrozenCropModelParametersV2,
  FrozenCropModelParametersV3,
  FrozenCropModelParametersV4,
  Intervention,
  RunConfig,
  RunSummary,
  SimEvent,
  SimState,
} from './types';
import {
  hailDamageFrac, hasWindSupport, nextSnowpackDepthM, snowInsulatedMinTempC,
  vpdMeanKPa, windEtMultiplier, windLodgingStress,
} from './weatherBiology';
import { assimilateObservations, canonicalizeObservations } from './observations';
import {
  bucketCapacityMm,
  kcForBiomass,
  soilWaterParams,
  stepBucketMoisture,
  waterStressFromMoisture,
} from './soil-water';
import {
  DEAD_CHRONIC_DAYS,
  DEAD_CHRONIC_STRESS,
  DEAD_FROST_COLD,
  STRESS_ONSET,
  STRESS_RELIEF,
  antagonistStressAdd,
  biomassFromGdd,
  companionRateBonus,
  dailyGddForCrop,
  effectiveEnvironmentForSurface,
  floweringForBiomass,
  gddGain,
  gddRequiredC,
  lightAvailabilityFromDli,
  lightStressFromDli,
  meanStress,
  stageForBiomass,
  thermalStress,
} from './drivers';
import {
  BEES_PER_FLOWERING_CELL,
  BUTTERFLIES_PER_FLOWERING_CELL,
  N_LEACH_FRACTION,
  N_LEACH_MM,
  NEIGHBOR_WINDOW,
  PEST_OUTBREAK,
  PEST_OUTBREAK_END,
  PESTS_PER_MEAN_PRESSURE,
  buildNeighborCache,
  creaturesFromCells,
  initialNitrogenKgHa,
  isInsectPollinated,
  mineralizationKgHa,
  nitrogenNeedKgHa,
  nitrogenStress,
  type PestDayInput,
  stepPestPressure,
  soilborneGrowthFactor,
  uptakeDemandKgHa,
} from './ecosystem';
import { isoDayNumber } from './environment';
import { inspectRunModelSupport } from './model-inputs';
import { ohayouSpringControlDailyProduction } from './ohayou-production';
import {
  dailyDryMatterProduction,
  dailyThermalUnits,
  effectiveRootDepthCmAtThermalTime,
  fao56AdjustedDepletionFraction,
  fractionalParInterceptionFromLai,
  leafAreaIndexFromCanopyDryMatter,
  stepFao56RootZone,
  thermalDevelopmentRange,
} from './crop-model-v2';

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Shared no-intervention array — keeps the hot stepDay path allocation-free
 * when the run has no interventions at all. */
const EMPTY_TODAY: Intervention[] = [];
const FLOOR_TARGET: GrowingTargetRef = { kind: 'floor' };
const NO_HYDRO: Readonly<{ required: boolean; covered: boolean }> = { required: false, covered: false };

/** Static library crop map built once and reused across every tick. */
const STATIC_CROP_MAP: Map<number, Crop> = new Map(cropLibrary.map((c) => [c.id, c]));

interface CellKeyMeta {
  target: GrowingTargetRef;
  targetKey: string;
  localCellKey: string;
  system: string;
  hydro: Readonly<{ required: boolean; covered: boolean }>;
}

interface ConfigAccel {
  modelCropMap?: Map<number, Crop>;
  paramsByCropId?: Map<number, FrozenCropModelParametersV2 | FrozenCropModelParametersV3 | FrozenCropModelParametersV4>;
  cellMeta: Map<string, CellKeyMeta>;
  soillessSets?: Map<string, Set<string>>;
  hydroRequiredSets?: Map<string, Set<string>>;
  spaceById?: Map<string, NonNullable<NonNullable<RunConfig['environment']>['layout']>['growingSpaces'][number]>;
  floorCarryKey?: string;
}

const configAccelCache = new WeakMap<RunConfig, ConfigAccel>();

function accelForConfig(config: RunConfig): ConfigAccel {
  let accel = configAccelCache.get(config);
  if (accel) return accel;
  accel = { cellMeta: new Map() };
  if (config.modelInputs?.crops) {
    const map = new Map<number, Crop>();
    for (const c of config.modelInputs.crops) map.set(c.id, c);
    accel.modelCropMap = map;
  }
  if (
    config.modelInputs?.model === 'run-inputs-v2'
    || config.modelInputs?.model === 'run-inputs-v3'
    || config.modelInputs?.model === 'run-inputs-v4'
  ) {
    const map = new Map<number, FrozenCropModelParametersV2 | FrozenCropModelParametersV3 | FrozenCropModelParametersV4>();
    for (const p of config.modelInputs.cropParameters) map.set(p.cropId, p);
    accel.paramsByCropId = map;
  }
  if (config.assetPhysics) {
    const soillessSets = new Map<string, Set<string>>();
    for (const [tk, list] of Object.entries(config.assetPhysics.soillessCells)) {
      if (list) soillessSets.set(tk, new Set(list));
    }
    const hydroRequiredSets = new Map<string, Set<string>>();
    for (const [tk, list] of Object.entries(config.assetPhysics.hydroRequiredCells)) {
      if (list) hydroRequiredSets.set(tk, new Set(list));
    }
    accel.soillessSets = soillessSets;
    accel.hydroRequiredSets = hydroRequiredSets;
  }
  const spaces = config.environment?.layout?.growingSpaces;
  if (spaces && spaces.length > 0) {
    const map = new Map<string, typeof spaces[number]>();
    for (const s of spaces) map.set(s.id, s);
    accel.spaceById = map;
  }
  configAccelCache.set(config, accel);
  return accel;
}

function cellMetaFor(config: RunConfig, key: string, accel = accelForConfig(config)): CellKeyMeta {
  let meta = accel.cellMeta.get(key);
  if (meta) return meta;
  // Fast path: plain "x,y" floor key (no '|' target separator) avoids parseTargetCellKey overhead.
  let target: GrowingTargetRef;
  let localCellKey: string;
  let targetKey: string;
  if (!key.includes('|')) {
    target = FLOOR_TARGET;
    localCellKey = key;
    targetKey = 'floor';
  } else {
    const parsed = parseTargetCellKey(key);
    target = parsed.target;
    localCellKey = parsed.localCellKey;
    targetKey = growingTargetKey(target);
  }
  let hydro: Readonly<{ required: boolean; covered: boolean }> = NO_HYDRO;
  if (accel.soillessSets || accel.hydroRequiredSets) {
    const covered = accel.soillessSets?.get(targetKey)?.has(localCellKey) ?? false;
    const required = covered || (accel.hydroRequiredSets?.get(targetKey)?.has(localCellKey) ?? false);
    if (covered || required) hydro = { required, covered };
  }
  let system: string;
  if (target.kind === 'floor') {
    if (accel.soillessSets?.get('floor')?.has(localCellKey)) {
      system = 'hydro';
    } else {
      const ground = config.basePlan.ground[localCellKey] ?? '';
      if (ground.includes('hydro')) system = 'hydro';
      else if (ground.includes('pot') || ground.includes('container')) system = 'containers';
      else system = 'soil-beds';
    }
  } else {
    const space = accel.spaceById?.get(target.growingSpaceId);
    switch (space?.kind) {
      case 'hydro': system = 'hydro'; break;
      case 'rack': system = 'racks'; break;
      case 'bench': system = 'containers'; break;
      default: system = 'soil-beds'; break;
    }
  }
  meta = { target, targetKey, localCellKey, system, hydro };
  accel.cellMeta.set(key, meta);
  return meta;
}

export interface SimRunCtx {
  /** Farm soil (only AWC + OM are read; both optional). */
  soil?: Pick<SoilProfile, 'awcMmPerCm' | 'organicMatterPct'> | null;
  /** Crop lookup incl. custom crops; defaults to the static library. */
  crops?: Crop[];
  /** Legacy floor-only campaign adapter; new runs freeze soilCarryByTarget in RunConfig. */
  carry?: SoilCarry;
}

const MOISTURE_INIT = 0.7; // documented v1 start: a wet-but-not-saturated bucket

/** Auto-harvest fires this many days after biomass first crosses 1.0. */
export const HARVEST_GRACE_DAYS = 3;
/** Manual 'harvest' interventions pay out only from this biomass on. */
export const MIN_MANUAL_HARVEST_BIOMASS = 0.8;

function eventTarget(key: string): { target?: GrowingTargetRef } {
  const target = parseTargetCellKey(key).target;
  return target.kind === 'floor' ? {} : { target };
}

function displayCell(key: string): string {
  return parseTargetCellKey(key).localCellKey;
}

function isDryMatterModel(config: RunConfig): boolean {
  return config.cropModelVersion === 'crop-model-v2'
    || config.cropModelVersion === 'crop-model-v3'
    || config.cropModelVersion === 'crop-model-v4';
}

function isEstablishmentModel(config: RunConfig): boolean {
  return config.cropModelVersion === 'crop-model-v3' || config.cropModelVersion === 'crop-model-v4';
}

function isDynamicCanopyModel(config: RunConfig): boolean {
  return config.cropModelVersion === 'crop-model-v4';
}

function isCanopyEstablishmentInput(
  establishment: CropEstablishmentInput | CropCanopyEstablishmentInput | undefined,
): establishment is CropCanopyEstablishmentInput {
  return !!establishment && 'initialCanopyDryMatterGPerM2' in establishment;
}

function interceptionFromCanopyGPerM2(
  canopyDryMatterGPerM2: number,
  parameter: FrozenCropModelParametersV4['production']['canopy'],
): number | undefined {
  if (!('kPar' in parameter)) return undefined;
  const lai = leafAreaIndexFromCanopyDryMatter(
    canopyDryMatterGPerM2 / 1000,
    parameter.specificLeafAreaM2PerKg ?? 0,
    parameter.leafStemPartitionParameterM2PerKg ?? 0,
  );
  return fractionalParInterceptionFromLai(lai, parameter.kPar ?? 0);
}

function interceptionForModelCell(
  config: RunConfig,
  canopyDryMatterGPerM2: number,
  parameters: FrozenCropModelParametersV2 | FrozenCropModelParametersV3 | FrozenCropModelParametersV4,
): number | undefined {
  if (isDynamicCanopyModel(config) && 'canopy' in parameters.production) {
    return interceptionFromCanopyGPerM2(canopyDryMatterGPerM2, parameters.production.canopy);
  }
  return 'interceptedParFraction' in parameters.production
    ? parameters.production.interceptedParFraction ?? undefined
    : undefined;
}

function initialCell(
  cropId: number,
  plantedAtDay: number,
  soil: SimRunCtx['soil'],
  target?: GrowingTargetRef,
  carry?: SoilCarry,
  modelParameters?: FrozenCropModelParametersV2 | FrozenCropModelParametersV3 | FrozenCropModelParametersV4,
  startEvent?: CropStartEvent,
  establishment?: CropEstablishmentInput | CropCanopyEstablishmentInput,
  physiologyStartDay?: number,
  establishmentModel = false,
  dynamicCanopyModel = false,
): CellState {
  const rootZone = modelParameters?.rootZone;
  const awc = soil?.awcMmPerCm;
  const initialRootDepthCm = rootZone?.rootDevelopment?.initialRootDepthCm
    ?? rootZone?.effectiveRootDepthCm;
  const rootZoneWaterMm = rootZone
    && typeof initialRootDepthCm === 'number'
    && typeof rootZone.initialStorageFraction === 'number'
    && typeof awc === 'number' && Number.isFinite(awc) && awc > 0
    ? awc * initialRootDepthCm * rootZone.initialStorageFraction
    : undefined;
  const establishmentApplied = establishmentModel && physiologyStartDay === 0;
  const initialDryMatter = modelParameters && 'initialDryMatterGPerM2' in modelParameters.production
    ? modelParameters.production.initialDryMatterGPerM2 ?? 0
    : 0;
  const canopyEstablishment = isCanopyEstablishmentInput(establishment) ? establishment : undefined;
  const canopyDryMatter = dynamicCanopyModel && establishmentApplied
    ? canopyEstablishment?.initialCanopyDryMatterGPerM2 ?? 0
    : 0;
  const harvestableDryMatter = dynamicCanopyModel && establishmentApplied
    ? canopyEstablishment?.initialHarvestableDryMatterGPerM2 ?? 0
    : 0;
  return {
    cropId,
    plantedAtDay,
    ...(target && target.kind !== 'floor' ? { target } : {}),
    moistureFrac: MOISTURE_INIT,
    nitrogenKgHa: initialNitrogenKgHa(carry?.organicMatterPct ?? soil?.organicMatterPct, carry?.nPoolKgHa),
    gddAccumC: 0,
    biomassFrac: 0,
    ...(modelParameters ? {
      dryMatterGPerM2: establishmentModel
        ? dynamicCanopyModel
          ? canopyDryMatter + harvestableDryMatter
          : establishmentApplied && establishment && 'initialAboveGroundDryMatterGPerM2' in establishment
            ? establishment.initialAboveGroundDryMatterGPerM2
            : 0
        : initialDryMatter,
    } : {}),
    ...(dynamicCanopyModel ? {
      canopyDryMatterGPerM2: canopyDryMatter,
      harvestableDryMatterGPerM2: harvestableDryMatter,
    } : {}),
    ...(rootZoneWaterMm !== undefined ? { rootZoneWaterMm } : {}),
    ...(startEvent ? { startEvent } : {}),
    ...(establishmentModel && physiologyStartDay !== undefined
      ? {
          physiologyStartDay,
          ...(!dynamicCanopyModel && establishment && 'initialAboveGroundDryMatterGPerM2' in establishment
            ? { establishmentDryMatterGPerM2: establishment.initialAboveGroundDryMatterGPerM2 }
            : {}),
          establishmentApplied,
          sourceThermalCdays: 0,
          stageEstimateAvailable: false,
        }
      : {}),
    ...(rootZone?.rootDevelopment ? {
      rootThermalCdays: 0,
      rootZoneDepthCm: rootZone.rootDevelopment.initialRootDepthCm,
      rootZoneExpansionInflowMm: 0,
    } : {}),
    stage: 0,
    floweringFrac: 0,
    pestPressure: 0,
    peakPestPressure: 0,
    stressSum: 0,
    stressDaysCount: 0,
    stress: { water: 0, heat: 0, cold: 0, nitrogen: 0 },
  };
}

function cropModelParametersFor(config: RunConfig, cropId: number): FrozenCropModelParametersV2 | FrozenCropModelParametersV3 | FrozenCropModelParametersV4 | undefined {
  return accelForConfig(config).paramsByCropId?.get(cropId);
}

function establishmentForCell(config: RunConfig, key: string): CropEstablishmentInput | CropCanopyEstablishmentInput | undefined {
  if (config.modelInputs?.model === 'run-inputs-v4') return config.modelInputs.establishmentByCell[key];
  return config.modelInputs?.model === 'run-inputs-v3'
    ? config.modelInputs.establishmentByCell[key]
    : undefined;
}

function v2HarvestDryMatterKg(cell: CellState, config: RunConfig): number {
  const production = cropModelParametersFor(config, cell.cropId)?.production;
  const harvestIndex = production && 'harvestIndex' in production ? production.harvestIndex ?? 0 : 0;
  const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
  return (cell.dryMatterGPerM2 ?? 0) * cellM * cellM * harvestIndex / 1000;
}

function v4HarvestableDryMatterKg(cell: CellState, config: RunConfig): number {
  const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
  return (cell.harvestableDryMatterGPerM2 ?? 0) * cellM * cellM / 1000;
}

function soilFor(config: RunConfig, ctx: SimRunCtx): SimRunCtx['soil'] {
  const base = config.modelInputs ? config.modelInputs.soil : ctx.soil;
  const ov = config.soilOverride;
  if (!ov) return base;
  return {
    awcMmPerCm:
      typeof ov.awcMmPerCm === 'number' && Number.isFinite(ov.awcMmPerCm) && ov.awcMmPerCm > 0
        ? ov.awcMmPerCm
        : base?.awcMmPerCm ?? null,
    organicMatterPct:
      typeof ov.organicMatterPct === 'number' && Number.isFinite(ov.organicMatterPct) && ov.organicMatterPct >= 0
        ? ov.organicMatterPct
        : base?.organicMatterPct ?? null,
  };
}

function carryForTarget(
  config: RunConfig,
  ctx: SimRunCtx,
  target: GrowingTargetRef = FLOOR_TARGET,
): SoilCarry | undefined {
  if (target.kind === 'growing-level') {
    const space = config.environment?.layout?.growingSpaces.find((entry) => entry.id === target.growingSpaceId);
    if (!space || space.kind === 'hydro') return undefined;
  }
  return config.soilCarryByTarget?.[growingTargetKey(target)]
    ?? (target.kind === 'floor' ? ctx.carry : undefined);
}

function cropMapOf(config: RunConfig, ctx: SimRunCtx): Map<number, Crop> {
  const accel = accelForConfig(config);
  if (accel.modelCropMap) return accel.modelCropMap;
  if (!ctx.crops || ctx.crops === cropLibrary) return STATIC_CROP_MAP;
  const map = new Map<number, Crop>();
  for (const c of ctx.crops) map.set(c.id, c);
  return map;
}

interface HarvestPlantGroup {
  cropId: number;
  system: string;
  cells: number;
}

function harvestGroupKey(cropId: number, system: string): string {
  return `${cropId}\0${system}`;
}

function climateEnabledFor(config: RunConfig, archetype: ArchetypeId): boolean {
  if (!config.environment || config.environment.archetype !== archetype) return false;
  if (config.climateModel === 'environment-v1') {
    return archetypes[config.environment.archetype]?.kind !== 'open';
  }
  return config.climateModel === 'environment-v2'
    && config.environmentModelInputs?.archetypeId === config.environment.archetype
    && config.environmentModelInputs.archetype.kind !== 'open';
}

interface PreparedEnvironmentV2RootStep {
  result: ReturnType<typeof stepFao56RootZone>;
  rootThermalCdays?: number;
  rootZoneDepthCm?: number;
  rootZoneExpansionInflowMm?: number;
}

function prepareEnvironmentV2RootSteps(
  config: RunConfig,
  state: SimState,
  outdoor: DailyEnvironment,
  cells: Record<string, CellState>,
  crops: Map<number, Crop>,
  soil: SimRunCtx['soil'],
  irrigationByCell: Map<string, number>,
): { steps: Map<string, PreparedEnvironmentV2RootStep>; qualifications: string[] } {
  const steps = new Map<string, PreparedEnvironmentV2RootStep>();
  const qualifications: string[] = [];
  const inputs = config.environmentModelInputs!;
  const awc = soil?.awcMmPerCm;
  if (typeof awc !== 'number' || !Number.isFinite(awc) || awc <= 0) {
    throw new Error('Environment-v2 frozen soil available-water capacity is unavailable.');
  }
  const previousEtFactor = state.climate?.etFactor
    ?? inputs.initialClimateState?.etFactor
    ?? inputs.archetype.etFactor;
  const rootTemperature = state.dayIndex > 0 && state.climate
    ? state.climate
    : outdoor;
  for (const [key, prev] of Object.entries(cells)) {
    const crop = crops.get(prev.cropId);
    const inGround = crop !== undefined && state.dayIndex >= prev.plantedAtDay;
    const establishmentDue = isEstablishmentModel(config) && inGround && !prev.establishmentApplied
      && state.dayIndex >= (prev.physiologyStartDay ?? Number.POSITIVE_INFINITY);
    const established = inGround && (!isEstablishmentModel(config)
      || ((prev.establishmentApplied || establishmentDue) && !prev.dead));
    const growing = established && (!isDryMatterModel(config) || (prev.biomassFrac < 1 && !prev.harvested));
    const parameters = cropModelParametersFor(config, prev.cropId);
    if (!parameters || prev.rootZoneWaterMm === undefined) {
      throw new Error(`Environment-v2 root-zone storage is unavailable for crop ${prev.cropId}.`);
    }
    const root = parameters.rootZone;
    let rootThermalCdays = prev.rootThermalCdays;
    let rootZoneDepthCm = prev.rootZoneDepthCm;
    let rootZoneExpansionInflowMm = prev.rootZoneExpansionInflowMm;
    let rootGrowthStorageMm = 0;
    if (root.rootDevelopment && growing) {
      const development = root.rootDevelopment;
      const rootThermalToday = dailyThermalUnits(rootTemperature.tMinC, rootTemperature.tMaxC, {
        tBaseC: development.thermalBaseC,
        tUpperC: development.thermalUpperC,
        accumulationMethod: development.thermalAccumulationMethod,
      });
      if (rootThermalToday === null) {
        qualifications.push(dailyModelQualification(prev.cropId, 'Frozen root-development thermal method could not be evaluated.'));
      } else {
        rootThermalCdays = (prev.rootThermalCdays ?? 0) + rootThermalToday;
        const previousDepthCm = prev.rootZoneDepthCm ?? development.initialRootDepthCm;
        rootZoneDepthCm = effectiveRootDepthCmAtThermalTime(rootThermalCdays, {
          initialRootDepthCm: development.initialRootDepthCm,
          maximumRootDepthCm: root.effectiveRootDepthCm!,
          growthStartsAfterCdays: development.growthStartsAfterCdays,
          growthMmPerCday: development.growthMmPerCday,
        });
        rootGrowthStorageMm = awc * Math.max(0, rootZoneDepthCm - previousDepthCm)
          * root.initialStorageFraction!;
        rootZoneExpansionInflowMm = (prev.rootZoneExpansionInflowMm ?? 0) + rootGrowthStorageMm;
      }
    }
    const effectiveRootDepthCm = rootZoneDepthCm
      ?? root.rootDevelopment?.initialRootDepthCm
      ?? root.effectiveRootDepthCm!;
    const potentialTranspirationMm = growing
      ? outdoor.etoMm * previousEtFactor * root.cropCoefficient!
      : 0;
    const result = stepFao56RootZone(
      { waterMm: prev.rootZoneWaterMm, residualAccumulatedMm: prev.rootZoneResidualAccumulatedMm },
      {
        awcMmPerCm: awc,
        effectiveRootDepthCm,
        depletionFraction: fao56AdjustedDepletionFraction(root.depletionFraction!, potentialTranspirationMm),
      },
      {
        precipMm: 0,
        irrigationMm: irrigationByCell.get(key) ?? 0,
        runoffMm: 0,
        rootGrowthStorageMm,
        potentialTranspirationMm,
      },
    );
    steps.set(key, {
      result,
      ...(rootThermalCdays !== undefined ? { rootThermalCdays } : {}),
      ...(rootZoneDepthCm !== undefined ? { rootZoneDepthCm } : {}),
      ...(rootZoneExpansionInflowMm !== undefined ? { rootZoneExpansionInflowMm } : {}),
    });
  }
  return { steps, qualifications: [...new Set(qualifications)] };
}

function climateInputsFor(
  config: RunConfig,
  state: SimState,
  env: DailyEnvironment,
  crops: Map<number, Crop>,
  archetype: ArchetypeId,
  surface: SimState['surface'],
  cells: Record<string, CellState>,
  environmentV2RootSteps?: Map<string, PreparedEnvironmentV2RootStep>,
): { env: DailyEnvironment; climate?: ReturnType<typeof environmentDay> } {
  if (!climateEnabledFor(config, archetype)) return { env: effectiveEnvironmentForSurface(env, surface) };
  const environment = config.environment!;
  const environmentInputs = config.climateModel === 'environment-v2'
    ? config.environmentModelInputs!
    : undefined;
  const modelArchetype = environmentInputs?.archetype ?? archetypes[environment.archetype]!;
  const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
  const cellArea = cellM * cellM;
  const floorArea = Math.max(0.01, environment.widthM * environment.heightM);
  const previousEtFactor = state.climate?.etFactor
    ?? environmentInputs?.initialClimateState?.etFactor
    ?? modelArchetype.etFactor;
  let transpirationKgDay = 0;
  let leafAreaM2 = 0;
  for (const [key, cell] of Object.entries(cells)) {
    if (isDryMatterModel(config)
      && (state.dayIndex < cell.plantedAtDay
        || (isEstablishmentModel(config) && state.dayIndex < (cell.physiologyStartDay ?? cell.plantedAtDay))
        || cell.biomassFrac >= 1 || cell.harvested || (isEstablishmentModel(config) && cell.dead))) continue;
    const crop = crops.get(cell.cropId);
    if (!crop) continue;
    if (isDryMatterModel(config)) {
      const parameters = cropModelParametersFor(config, cell.cropId);
      if (!parameters) continue;
      const progress = isEstablishmentModel(config)
        ? cell.establishmentApplied ? 1 : 0
        : Math.max(0, Math.min(1, cell.biomassFrac));
      const interception = interceptionForModelCell(config, cell.canopyDryMatterGPerM2 ?? 0, parameters) ?? 0;
      const cropCoefficient = parameters.rootZone.cropCoefficient ?? 0;
      if (environmentInputs) {
        transpirationKgDay += (environmentV2RootSteps?.get(key)?.result.actualTranspirationMm ?? 0) * cellArea;
      } else {
        // The crop coefficient drives this lagged potential ET. Interception is
        // only a cover proxy for enclosure exchange; it does not reduce ET.
        transpirationKgDay += env.etoMm * previousEtFactor * cropCoefficient * cellArea;
      }
      leafAreaM2 += (isDynamicCanopyModel(config) ? interception : progress * interception) * cellArea;
      continue;
    }
    const cover = Math.max(0, Math.min(1, cell.biomassFrac));
    const kc = crop.category === 'fungus' ? 0 : kcForBiomass(cell.biomassFrac);
    transpirationKgDay += env.etoMm * previousEtFactor * kc * cellArea;
    leafAreaM2 += cover * cellArea;
  }
  const roomEquipment = environmentInputs?.climateEquipment ?? config.climateEquipment ?? NO_CLIMATE_EQUIPMENT;
  const calibration = !environmentInputs && config.calibration?.farmId === config.farmId
    && config.calibration.environmentId === environment.id
    ? config.calibration.parameters
    : undefined;
  const climate = environmentDay(
    environment,
    {
      tMinC: env.tMinC,
      tMaxC: env.tMaxC,
      precipMm: env.precipMm,
      ...(env.dliNaturalMol !== undefined ? { dliNaturalMol: env.dliNaturalMol } : {}),
    },
    roomEquipment,
    state.climate ?? environmentInputs?.initialClimateState ?? undefined,
    {
      transpirationKgDay,
      leafAreaIndex: leafAreaM2 / floorArea,
      ...(calibration ? { modelOverrides: calibration } : {}),
      ...(environmentInputs ? { environmentModelInputs: environmentInputs } : {}),
    },
  );
  return { env: withEnvironmentClimate(env, climate, modelArchetype), climate };
}

function hydroCellsForRun(config: RunConfig, key: string): Readonly<{ required: boolean; covered: boolean }> {
  if (!config.assetPhysics) return NO_HYDRO;
  return cellMetaFor(config, key).hydro;
}

function carryForCell(
  config: RunConfig,
  ctx: SimRunCtx,
  target: GrowingTargetRef,
  localCellKey: string,
): SoilCarry | undefined {
  if (hydroCellsForRun(config, targetCellKey(target, localCellKey)).required) return undefined;
  return carryForTarget(config, ctx, target);
}

function targetDliForCell(
  key: string,
  config: RunConfig,
  outdoor: DailyEnvironment,
): number | undefined {
  const environment = config.environment;
  if (!environment || (config.climateModel !== 'environment-v1' && !isDryMatterModel(config))) return undefined;
  const parsed = parseTargetCellKey(key);
  const target = parsed.target;
  const environmentInputs = config.climateModel === 'environment-v2'
    ? config.environmentModelInputs
    : undefined;
  const archetype = environmentInputs?.archetype ?? archetypes[environment.archetype];
  if (!archetype || archetype.kind === 'open') return undefined;
  const equipment = environmentInputs
    ? environmentInputs.climateTargetEquipment[growingTargetKey(target)] ?? environmentInputs.noEquipment
    : config.climateTargetEquipment?.[growingTargetKey(target)] ?? NO_CLIMATE_EQUIPMENT;
  const naturalAvailable = outdoor.dliNaturalMol !== undefined;
  const photoperiodH = effectivePhotoperiodH(environment, equipment.photoperiodH, environmentInputs?.archetype);
  const space = target.kind === 'growing-level'
    ? environment.layout?.growingSpaces.find((entry) => entry.id === target.growingSpaceId)
    : undefined;
  const targetLevel = target.kind === 'growing-level'
    ? space?.levels.find((entry) => entry.id === target.levelId)
    : undefined;
  const topLevel = space?.levels
    .slice()
    .sort((a, b) => b.elevationM - a.elevationM || a.id.localeCompare(b.id))[0];
  const levelGetsNaturalLight = target.kind === 'floor' || targetLevel?.id === topLevel?.id;
  const fittedCoverTransmission = environmentInputs
    ? environmentInputs.modelOverrides.coverTransmission ?? undefined
    : config.calibration?.farmId === config.farmId
      && config.calibration.environmentId === environment.id
      ? config.calibration.parameters.coverTransmission
      : undefined;
  const coverTransmission = fittedCoverTransmission !== undefined && Number.isFinite(fittedCoverTransmission)
    ? Math.min(1, Math.max(0, fittedCoverTransmission))
    : archetype.coverTransmission;
  const naturalDli = naturalAvailable && levelGetsNaturalLight && archetype.dliMode !== 'supplement-only'
    ? outdoor.dliNaturalMol! * coverTransmission
    : 0;
  const installedLight = equipment.ppfdUmol > 0 && photoperiodH > 0;
  if (!naturalAvailable && archetype.dliMode !== 'supplement-only' && !installedLight) return undefined;
  const supplementalDli = equipment.ppfdUmol * photoperiodH * 3600 / 1e6;
  return Math.min(archetype.maxDliMol, naturalDli + supplementalDli);
}

/** Initial state at dayIndex 0: one cell per basePlan planting key. Cells
 * planted (per plan plantedAt) after startDate carry that offset and only
 * start accumulating GDD once dayIndex reaches it. The neighbor context is
 * built once here and rebuilt only on 'plant' interventions. */
export function createRun(config: RunConfig, ctx: SimRunCtx = {}): SimState {
  if (config.climateModel === 'environment-v2') {
    const support = inspectRunModelSupport(config, false);
    if (!support.canReplay) throw new Error(support.reasons.join(' ') || 'This environment-v2 run has unsupported frozen inputs.');
  }
  const start = isoDayNumber(config.startDate);
  const planting = config.basePlan.planting ?? {};
  const plantedAt = config.basePlan.plantedAt ?? {};
  const cropMap = cropMapOf(config, ctx);
  const soil = soilFor(config, ctx);
  const parametersFor = (cropId: number) => cropModelParametersFor(config, cropId);
  const cropGet = (id: number) => cropMap.get(id);
  const cells: Record<string, CellState> = {};
  for (const key of Object.keys(planting)) {
    const iso = plantedAt[key];
    const offset = iso !== undefined ? isoDayNumber(iso) - start : 0;
    const cellKey = targetCellKey(FLOOR_TARGET, key);
    const event = isDryMatterModel(config) ? config.cropStartEvents?.[cellKey] : undefined;
    const establishment = establishmentForCell(config, cellKey);
    cells[key] = initialCell(
      planting[key],
      Math.max(0, offset),
      soil,
      FLOOR_TARGET,
      carryForCell(config, ctx, FLOOR_TARGET, key),
      parametersFor(planting[key]),
      event,
      establishment,
      establishment ? isoDayNumber(establishment.establishedAtDate) - start : undefined,
      isEstablishmentModel(config),
      isDynamicCanopyModel(config),
    );
  }
  for (const targetPlan of Object.values(config.basePlan.targets ?? {})) {
    const target: GrowingTargetRef = {
      kind: 'growing-level',
      growingSpaceId: targetPlan.growingSpaceId,
      levelId: targetPlan.levelId,
    };
    for (const key of Object.keys(targetPlan.planting)) {
      const iso = targetPlan.plantedAt?.[key];
      const offset = iso !== undefined ? isoDayNumber(iso) - start : 0;
      const cellKey = targetCellKey(target, key);
      const event = isDryMatterModel(config) ? config.cropStartEvents?.[cellKey] : undefined;
      const establishment = establishmentForCell(config, cellKey);
      cells[cellKey] = initialCell(
        targetPlan.planting[key]!,
        Math.max(0, offset),
        soil,
        target,
        carryForCell(config, ctx, target, key),
        parametersFor(targetPlan.planting[key]!),
        event,
        establishment,
        establishment ? isoDayNumber(establishment.establishedAtDate) - start : undefined,
        isEstablishmentModel(config),
        isDynamicCanopyModel(config),
      );
    }
  }
  const archetype = config.environment?.archetype
    ?? ARCHETYPE_FOR_SURFACE[config.basePlan.surface ?? 'outdoor'];
  const surface = config.environment
    ? config.climateModel === 'environment-v2'
      ? config.environmentModelInputs!.legacySurface
      : LEGACY_SURFACE_FOR_ARCHETYPE[archetype]
    : config.basePlan.surface ?? 'outdoor';
  return {
    dayIndex: 0,
    archetype,
    surface,
    cells,
    ...(config.assetPhysics ? { waterStoreL: Math.max(0, config.assetPhysics.room.waterStoreL) } : {}),
    neighbors: buildNeighborCache(cells, cropGet),
    creatures: creaturesFromCells(cells, cropGet),
    events: [],
  };
}

// Irrigation/fertilization targets: explicit `cells` when listed (unknown keys
// ignored), else every cell in the run. `zone` is reserved — a run is one
// zone in v1.
function targetCells(
  cellList: string[] | undefined,
  cells: Record<string, CellState>,
  target: GrowingTargetRef = FLOOR_TARGET,
  allTargets = false,
): string[] {
  if (allTargets) {
    return cellList?.length
      ? cellList.filter((key) => key in cells)
      : Object.keys(cells);
  }
  if (cellList && cellList.length > 0) {
    return cellList.map((cell) => targetCellKey(target, cell)).filter((key) => key in cells);
  }
  const targetKey = growingTargetKey(target);
  return Object.keys(cells).filter((key) => growingTargetKey(parseTargetCellKey(key).target) === targetKey);
}

const STRESS_TERMS = ['water', 'heat', 'cold', 'nitrogen', 'light'] as const;

/** Onset/relief events for one stress term (STRESS_ONSET/STRESS_RELIEF
 * hysteresis). Module-level so the hot per-cell loop stays allocation-lean. */
function pushStressTermEvents(
  out: SimEvent[],
  prevStress: CellStress,
  nextStress: CellStress,
  dayIndex: number,
  date: string,
  key: string,
  cropId: number,
  name: string,
): void {
  for (const term of STRESS_TERMS) {
    const prevRaw = prevStress[term];
    const nextRaw = nextStress[term];
    if (prevRaw === undefined && nextRaw === undefined) continue;
    const prevV = prevRaw ?? 0;
    const nextV = nextRaw ?? 0;
    if (prevV < STRESS_ONSET && nextV >= STRESS_ONSET) {
      out.push({
        dayIndex,
        date,
        kind: 'stress-onset',
        cell: key,
        ...eventTarget(key),
        cropId,
        message: `${term} stress onset for ${name} at ${displayCell(key)}`,
        data: { value: r2(nextV) },
      });
    } else if (prevV >= STRESS_ONSET && nextV < STRESS_RELIEF) {
      out.push({
        dayIndex,
        date,
        kind: 'stress-end',
        cell: key,
        ...eventTarget(key),
        cropId,
        message: `${term} stress relieved for ${name} at ${displayCell(key)}`,
        data: { value: r2(nextV) },
      });
    }
  }
}

function sameCell(a: CellState, b: CellState): boolean {
  return (
    a === b ||
    (a.cropId === b.cropId &&
      a.plantedAtDay === b.plantedAtDay &&
      a.moistureFrac === b.moistureFrac &&
      a.nitrogenKgHa === b.nitrogenKgHa &&
      a.canopyDamageFrac === b.canopyDamageFrac &&
      a.gddAccumC === b.gddAccumC &&
      a.biomassFrac === b.biomassFrac &&
      a.dryMatterGPerM2 === b.dryMatterGPerM2 &&
      a.canopyDryMatterGPerM2 === b.canopyDryMatterGPerM2 &&
      a.harvestableDryMatterGPerM2 === b.harvestableDryMatterGPerM2 &&
      a.rootZoneWaterMm === b.rootZoneWaterMm &&
      a.startEvent === b.startEvent &&
      a.rootThermalCdays === b.rootThermalCdays &&
      a.rootZoneDepthCm === b.rootZoneDepthCm &&
      a.rootZoneExpansionInflowMm === b.rootZoneExpansionInflowMm &&
      a.rootZoneResidualAccumulatedMm === b.rootZoneResidualAccumulatedMm &&
      a.rootZoneResidualMaxAbsMm === b.rootZoneResidualMaxAbsMm &&
      a.rootZoneReplantDrainageMm === b.rootZoneReplantDrainageMm &&
      a.physiologyStartDay === b.physiologyStartDay &&
      a.establishmentDryMatterGPerM2 === b.establishmentDryMatterGPerM2 &&
      a.establishmentApplied === b.establishmentApplied &&
      a.sourceThermalCdays === b.sourceThermalCdays &&
      a.stageEstimateAvailable === b.stageEstimateAvailable &&
      a.dead === b.dead &&
      a.stage === b.stage &&
      a.floweringFrac === b.floweringFrac &&
      a.pestPressure === b.pestPressure &&
      a.peakPestPressure === b.peakPestPressure &&
      a.readyAtDay === b.readyAtDay &&
      a.harvested === b.harvested &&
      a.stressSum === b.stressSum &&
      a.stressDaysCount === b.stressDaysCount &&
      (a.target === b.target || growingTargetKey(a.target ?? FLOOR_TARGET) === growingTargetKey(b.target ?? FLOOR_TARGET)) &&
      a.stress.water === b.stress.water &&
      a.stress.heat === b.stress.heat &&
      a.stress.cold === b.stress.cold &&
      a.stress.nitrogen === b.stress.nitrogen &&
      a.stress.light === b.stress.light)
  );
}

function maxCellStress(stress: CellStress): number {
  return Math.max(stress.water, stress.heat, stress.cold, stress.nitrogen, stress.light ?? 0);
}

function dailyModelQualification(cropId: number, reason: string): string {
  const detail = reason.replace(/[.]+$/, '');
  return `Crop ${cropId}: ${detail} on one or more simulated days.`;
}

/** Advance one day. `env` is that day's composed environment (the run's
 * frozen series entry); 'weather' interventions are NOT applied here — they
 * are baked into the series by buildEnvSeries. Returns the new state
 * (structural sharing), the day's events, and the day's summary aggregates
 * (computed inside the single per-cell pass — callers fold them into
 * RunSummary instead of rescanning the grid). */
export function stepDay(
  state: SimState,
  env: DailyEnvironment,
  config: RunConfig,
  ctx: SimRunCtx = {},
  observations: readonly Observation[] = [],
  internalOpts?: { skipCumulativeEvents?: boolean; skipSupportCheck?: boolean; mutateInPlace?: boolean },
): { state: SimState; events: SimEvent[]; dayStats: DayStats; effectiveEnv: DailyEnvironment } {
  if (!internalOpts?.skipSupportCheck && (isDryMatterModel(config)
    || (config.climateModel !== undefined && config.climateModel !== 'environment-v1'))) {
    const support = inspectRunModelSupport(config, false);
    if (!support.canReplay) throw new Error(support.reasons.join(' ') || 'This dry-matter run has unsupported frozen model inputs.');
  }
  const dayIndex = state.dayIndex;
  const date = env.date;
  const accel = accelForConfig(config);
  const crops = cropMapOf(config, ctx);
  let events: SimEvent[];
  if (observations.length > 0) {
    const assimilation = assimilateObservations(state, config, observations, date, [...crops.values()]);
    state = assimilation.state;
    events = [...assimilation.events];
  } else {
    events = [];
  }
  const soil = soilFor(config, ctx);
  const isDryMatter = isDryMatterModel(config);
  const isEstablishedModel = isEstablishmentModel(config);
  const isV4 = isDynamicCanopyModel(config);
  const modelQualificationReasons = new Set(state.modelQualificationReasons ?? []);
  const params = soilWaterParams(soil?.awcMmPerCm);
  const capacity = bucketCapacityMm(params);
  const defaultOmRef = initialNitrogenKgHa(soil?.organicMatterPct);
  const hasSoilCarry = Boolean(config.soilCarryByTarget || ctx.carry);
  const floorCarry = hasSoilCarry ? carryForTarget(config, ctx, FLOOR_TARGET) : undefined;
  const floorOmRef = floorCarry ? initialNitrogenKgHa(floorCarry.organicMatterPct ?? soil?.organicMatterPct) : defaultOmRef;

  const todays = config.interventions.length
    ? config.interventions.filter((iv) => iv.kind !== 'weather' && iv.date === date)
    : EMPTY_TODAY;
  const storeCapacityL = Math.max(0, config.assetPhysics?.room.waterStoreL ?? 0);
  let waterStoreL = config.assetPhysics
    ? Math.min(storeCapacityL, Math.max(0, state.waterStoreL ?? storeCapacityL))
    : undefined;
  const irrigationByCell = new Map<string, number>();
  const waterSuppliedToday = new Set<string>();
  const climateArchetype = config.climateModel === 'environment-v2'
    ? config.environmentModelInputs?.archetype
    : config.environment ? archetypes[config.environment.archetype] : undefined;
  const catchmentArchetype = climateArchetype ?? archetypes[state.archetype];
  // Outdoor rain fills a placed water store on protected roofs (greenhouse /
  // hoophouse / cold-frame) and open outdoor plots (rain barrel / IBC tote with
  // capped catchment area), never inside sealed rooms/tents/warehouses.
  if (config.assetPhysics && storeCapacityL > 0 && catchmentArchetype && catchmentArchetype.kind !== 'sealed') {
    const rawAreaM2 = Math.max(
      0,
      (config.environment?.widthM ?? config.basePlan.widthM) * (config.environment?.heightM ?? config.basePlan.heightM),
    );
    const catchmentAreaM2 = catchmentArchetype.kind === 'open' ? Math.min(rawAreaM2, 40) : rawAreaM2;
    const rainL = Math.max(0, Number.isFinite(env.precipMm) ? env.precipMm : 0) * catchmentAreaM2;
    waterStoreL = Math.min(storeCapacityL, waterStoreL! + rainL);
  }

  let cells = state.cells;
  // Lazy harvest-group cache: built ONLY if a harvest actually fires today.
  // On non-harvest days (typically >95% of days), this saves scanning every
  // cell in the grid and parsing thousands of keys.
  let harvestGroups: Map<string, HarvestPlantGroup> | null = null;
  const ensureHarvestGroups = (): Map<string, HarvestPlantGroup> => {
    if (harvestGroups) return harvestGroups;
    harvestGroups = new Map();
    for (const key in cells) {
      const cell = cells[key]!;
      const system = cellMetaFor(config, key, accel).system;
      const gk = harvestGroupKey(cell.cropId, system);
      let g = harvestGroups.get(gk);
      if (!g) {
        g = { cropId: cell.cropId, system, cells: 0 };
        harvestGroups.set(gk, g);
      }
      g.cells += 1;
    }
    return harvestGroups;
  };
  const updateHarvestGroup = (cropId: number, key: string, delta: number) => {
    if (!harvestGroups) return;
    const system = cellMetaFor(config, key, accel).system;
    const groupKey = harvestGroupKey(cropId, system);
    const group = harvestGroups.get(groupKey) ?? { cropId, system, cells: 0 };
    group.cells += delta;
    if (group.cells <= 0) harvestGroups.delete(groupKey);
    else harvestGroups.set(groupKey, group);
  };
  const plantsPerCellCache = new Map<string, number>();
  const plantsPerCell = (cropId: number, key: string): number => {
    const system = cellMetaFor(config, key, accel).system;
    const gk = harvestGroupKey(cropId, system);
    const hit = plantsPerCellCache.get(gk);
    if (hit !== undefined) return hit;
    const group = ensureHarvestGroups().get(gk);
    const crop = crops.get(cropId);
    if (!crop || !group || group.cells <= 0) return 0;
    const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
    const totalPlants = effectivePlantingArea(crop, [{ cells: group.cells, cellM, system: group.system }]);
    const val = totalPlants / group.cells;
    plantsPerCellCache.set(gk, val);
    return val;
  };
  let cellsOwned = Boolean(internalOpts?.mutateInPlace);
  const ownCells = () => {
    if (!cellsOwned) {
      cells = { ...cells };
      cellsOwned = true;
    }
  };
  let surface = state.surface;
  let archetype = state.archetype;
  // Neighbor cache: built at createRun; rebuilt here only when a 'plant'
  // intervention adds a cell (O(cells × 24), rare).
  let neighbors = state.neighbors;
  const cropGet = (id: number) => crops.get(id);
  // Interventions first: plants/harvests/fertilizer/irrigation targets resolve
  // against the post-plant cell set.
  for (const iv of todays) {
    switch (iv.kind) {
      case 'plant': {
        const cellKey = targetCellKey(iv.target ?? FLOOR_TARGET, iv.cell);
        const existing = cells[cellKey];
        if (existing) updateHarvestGroup(existing.cropId, cellKey, -1);
        ownCells();
        const target = iv.target ?? FLOOR_TARGET;
        const nextParameters = cropModelParametersFor(config, iv.cropId);
        const establishment = isEstablishedModel ? iv.establishment : undefined;
        const physiologyStartDay = establishment
          ? isoDayNumber(establishment.establishedAtDate) - isoDayNumber(config.startDate)
          : undefined;
        let nextCell = initialCell(
          iv.cropId,
          dayIndex,
          soil,
          target,
          carryForCell(config, ctx, target, iv.cell),
          nextParameters,
          isDryMatter ? iv.startEvent : undefined,
          establishment,
          physiologyStartDay,
          isEstablishedModel,
          isV4,
        );
        if (isDryMatter && existing?.rootZoneWaterMm !== undefined && nextParameters) {
          const awc = soil?.awcMmPerCm;
          const previousRoot = cropModelParametersFor(config, existing.cropId)?.rootZone;
          const previousDepthCm = existing.rootZoneDepthCm
            ?? previousRoot?.rootDevelopment?.initialRootDepthCm
            ?? previousRoot?.effectiveRootDepthCm;
          const nextDepthCm = nextParameters.rootZone.rootDevelopment?.initialRootDepthCm
            ?? nextParameters.rootZone.effectiveRootDepthCm;
          if (typeof awc === 'number' && Number.isFinite(awc) && awc > 0
            && typeof previousDepthCm === 'number' && typeof nextDepthCm === 'number') {
            const previousCapacityMm = awc * previousDepthCm;
            const nextCapacityMm = awc * nextDepthCm;
            const replantDrainageMm = Math.max(0, existing.rootZoneWaterMm - nextCapacityMm);
            nextCell = {
              ...nextCell,
              rootZoneWaterMm: Math.min(existing.rootZoneWaterMm, nextCapacityMm),
              ...(existing.rootZoneResidualAccumulatedMm !== undefined
                ? { rootZoneResidualAccumulatedMm: existing.rootZoneResidualAccumulatedMm }
                : {}),
              ...(existing.rootZoneResidualMaxAbsMm !== undefined
                ? { rootZoneResidualMaxAbsMm: existing.rootZoneResidualMaxAbsMm }
                : {}),
              rootZoneReplantDrainageMm: (existing.rootZoneReplantDrainageMm ?? 0) + replantDrainageMm,
              ...(existing.rootZoneExpansionInflowMm !== undefined
                ? { rootZoneExpansionInflowMm: existing.rootZoneExpansionInflowMm }
                : {}),
            };
            if (previousCapacityMm !== nextCapacityMm) {
              modelQualificationReasons.add(
                `Crop ${iv.cropId}: replanting changed effective root-zone capacity from ${r4(previousCapacityMm)} mm to ${r4(nextCapacityMm)} mm; existing storage was retained up to the new capacity and any excess was counted as transition drainage.`,
              );
            }
          }
        }
        cells[cellKey] = nextCell;
        updateHarvestGroup(iv.cropId, cellKey, 1);
        plantsPerCellCache.clear();
        neighbors = buildNeighborCache(cells, cropGet);
        events.push({
          dayIndex,
          date,
          kind: 'planted',
          cell: cellKey,
          ...eventTarget(cellKey),
          cropId: iv.cropId,
          message: `Planted ${crops.get(iv.cropId)?.name ?? `crop ${iv.cropId}`} at ${displayCell(cellKey)}`,
        });
        break;
      }
      case 'harvest': {
        // Legacy harvest uses its biomass threshold and pest penalty. V3/v4
        // require the frozen source maturity endpoint because biomassFrac is
        // only an endpoint latch for those models.
        const cellKey = targetCellKey(iv.target ?? FLOOR_TARGET, iv.cell);
        const c = cells[cellKey];
        if (c && !c.harvested && !c.dead && (!isEstablishedModel || c.establishmentApplied)) {
          const crop = crops.get(c.cropId);
          const name = crop?.name ?? `crop ${c.cropId}`;
          const harvestThreshold = isEstablishedModel ? 1 : MIN_MANUAL_HARVEST_BIOMASS;
          if (c.biomassFrac >= harvestThreshold && (!isEstablishedModel || c.establishmentApplied)) {
            const seasonMean =
              (c.stressDaysCount ?? 0) > 0 ? (c.stressSum ?? 0) / c.stressDaysCount! : meanStress(c.stress);
            const kg = isDryMatter
              ? isV4 ? v4HarvestableDryMatterKg(c, config) : v2HarvestDryMatterKg(c, config)
              : (crop?.yieldKgPerPlant ?? 0) *
                plantsPerCell(c.cropId, cellKey) *
                (1 - 0.5 * seasonMean) *
                (1 - 0.3 * (c.peakPestPressure ?? c.pestPressure)) *
                (1 - 0.8 * (c.canopyDamageFrac ?? 0));
            ownCells();
            cells[cellKey] = { ...c, harvested: true };
            events.push({
              dayIndex,
              date,
              kind: 'harvested',
              cell: cellKey,
              ...eventTarget(cellKey),
              cropId: c.cropId,
              message: `Harvested ${name}${isDryMatter ? ' (dry matter)' : ''} at ${displayCell(cellKey)}`,
              data: { yieldKg: kg },
            });
          } else {
            events.push({
              dayIndex,
              date,
              kind: 'harvest-too-early',
              cell: cellKey,
              ...eventTarget(cellKey),
              cropId: c.cropId,
              message: isEstablishedModel
                ? `${name} at ${displayCell(cellKey)} has not reached the frozen source maturity endpoint.`
                : `${name} at ${displayCell(cellKey)} is not ready to harvest (biomass ${r2(c.biomassFrac)} < ${harvestThreshold})`,
              data: { biomass: c.biomassFrac, minimum: harvestThreshold },
            });
          }
        }
        break;
      }
      case 'fertilize': {
        const targets = targetCells(iv.cells, cells, iv.target ?? FLOOR_TARGET, iv.allTargets);
        if (targets.length > 0) {
          ownCells();
          for (const k of targets) {
            const c = cells[k]!;
            cells[k] = { ...c, nitrogenKgHa: r2(c.nitrogenKgHa + iv.nKgHa) };
          }
          events.push({
            dayIndex,
            date,
            kind: 'fertilized',
            ...(iv.target && iv.target.kind !== 'floor' ? { target: iv.target } : {}),
            message: `Fertilized ${targets.length} cell(s) with ${iv.nKgHa} kg/ha N`,
            data: { nKgHa: iv.nKgHa, cellCount: targets.length },
          });
        }
        break;
      }
      case 'irrigate': {
        // Resolved after planting interventions so same-day planted cells are
        // included, preserving the legacy order-independent watering pass.
        break;
      }
      case 'refill-water': {
        const requestedL = Math.max(0, Number.isFinite(iv.litres) ? iv.litres : 0);
        const acceptedL = config.assetPhysics
          ? Math.min(requestedL, Math.max(0, storeCapacityL - (waterStoreL ?? 0)))
          : 0;
        if (waterStoreL !== undefined) waterStoreL += acceptedL;
        if (acceptedL > 0) {
          events.push({
            dayIndex,
            date,
            kind: 'water-refilled',
            message: `Refilled the shared water store with ${r2(acceptedL)} L`,
            data: { requestedL, acceptedL, remainingL: waterStoreL ?? 0 },
          });
        }
        if (acceptedL < requestedL) {
          events.push({
            dayIndex,
            date,
            kind: 'water-short',
            message: 'The shared water store could not accept the full refill',
            data: { requestedL, acceptedL, remainingL: waterStoreL ?? 0, capacityL: storeCapacityL },
          });
        }
        break;
      }
      case 'surface': {
        surface = iv.surface;
        archetype = ARCHETYPE_FOR_SURFACE[iv.surface];
        break;
      }
      case 'weather':
        // Deltas are baked into the composed env series; nothing to do here.
        break;
    }
  }

  // Per-cell water + growth pass. Water applied to cells (incl. same-day
  // plants); multiple irrigations sum. ONE pass per day: day stats and the
  // creature populations accumulate inside this loop.
  for (const iv of todays) {
    if (iv.kind !== 'irrigate') continue;
    const targets = targetCells(iv.cells, cells, iv.target ?? FLOOR_TARGET, iv.allTargets)
      .sort((a, b) => {
        const ta = growingTargetKey(parseTargetCellKey(a).target);
        const tb = growingTargetKey(parseTargetCellKey(b).target);
        return ta.localeCompare(tb) || displayCell(a).localeCompare(displayCell(b));
      });
    const requestedMm = Math.max(0, Number.isFinite(iv.mm) ? iv.mm : 0);
    const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
    const cellAreaM2 = cellM * cellM;
    let totalDeliveredMm = 0;
    let unmetCells = 0;
    for (const key of targets) {
      const hydro = hydroCellsForRun(config, key);
      let deliveredMm = requestedMm;
      if (hydro.required && !hydro.covered) {
        deliveredMm = 0;
      } else if (hydro.required || storeCapacityL > 0) {
        const availableL = waterStoreL ?? 0;
        deliveredMm = Math.min(requestedMm, availableL / cellAreaM2);
        waterStoreL = Math.max(0, availableL - deliveredMm * cellAreaM2);
      }
      irrigationByCell.set(key, (irrigationByCell.get(key) ?? 0) + deliveredMm);
      if (deliveredMm > 0) waterSuppliedToday.add(key);
      totalDeliveredMm += deliveredMm;
      if (deliveredMm < requestedMm) unmetCells += 1;
    }
    if (targets.length > 0) {
      events.push({
        dayIndex,
        date,
        kind: 'irrigated',
        ...(iv.target && iv.target.kind !== 'floor' ? { target: iv.target } : {}),
        message: `Irrigated ${targets.length} cell(s) with up to ${requestedMm} mm`,
        data: { mmPerCell: targets.length ? r2(totalDeliveredMm / targets.length) : 0, cellCount: targets.length, totalMm: r2(totalDeliveredMm) },
      });
    }
    if (unmetCells > 0) {
      events.push({
        dayIndex,
        date,
        kind: 'water-short',
        ...(iv.target && iv.target.kind !== 'floor' ? { target: iv.target } : {}),
        message: `Water was short for ${unmetCells} of ${targets.length} cell(s)`,
        data: {
          requestedMm,
          unmetCells,
          cellCount: targets.length,
          remainingL: waterStoreL ?? 0,
        },
      });
    }
  }

  // Optional smart auto-irrigation: apply a 12 mm drip pulse whenever a live
  // soil cell's moisture drops below 0.45, respecting any finite waterStoreL.
  if (config.autoIrrigate === 'smart' && !isDryMatter) {
    const autoTargets = Object.keys(cells)
      .filter((key) => {
        const cell = cells[key]!;
        if (cell.dead) return false;
        if (dayIndex < cell.plantedAtDay) return false;
        const crop = crops.get(cell.cropId);
        if (crop?.category === 'fungus') return false;
        const hydro = hydroCellsForRun(config, key);
        if (hydro.required) return false;
        const alreadyIrrigatedMm = irrigationByCell.get(key) ?? 0;
        const projectedFrac = (cell.moistureFrac * capacity + alreadyIrrigatedMm) / capacity;
        return projectedFrac < 0.45;
      })
      .sort((a, b) => {
        const ta = growingTargetKey(parseTargetCellKey(a).target);
        const tb = growingTargetKey(parseTargetCellKey(b).target);
        return ta.localeCompare(tb) || displayCell(a).localeCompare(displayCell(b));
      });
    if (autoTargets.length > 0) {
      const pulseMm = 12;
      const cellM = Number.isFinite(config.basePlan.cellM) && config.basePlan.cellM > 0 ? config.basePlan.cellM : 0.25;
      const cellAreaM2 = cellM * cellM;
      let totalDeliveredMm = 0;
      let unmetCells = 0;
      for (const key of autoTargets) {
        let deliveredMm = pulseMm;
        if (storeCapacityL > 0) {
          const availableL = waterStoreL ?? 0;
          deliveredMm = Math.min(pulseMm, availableL / cellAreaM2);
          waterStoreL = Math.max(0, availableL - deliveredMm * cellAreaM2);
        }
        if (deliveredMm > 0) {
          irrigationByCell.set(key, (irrigationByCell.get(key) ?? 0) + deliveredMm);
          waterSuppliedToday.add(key);
          totalDeliveredMm += deliveredMm;
        }
        if (deliveredMm < pulseMm) unmetCells += 1;
      }
      if (totalDeliveredMm > 0) {
        events.push({
          dayIndex,
          date,
          kind: 'irrigated',
          message: `Auto-irrigated ${autoTargets.length} dry cell(s) with up to ${pulseMm} mm`,
          data: {
            mmPerCell: autoTargets.length ? r2(totalDeliveredMm / autoTargets.length) : 0,
            cellCount: autoTargets.length,
            totalMm: r2(totalDeliveredMm),
          },
        });
      }
      if (unmetCells > 0) {
        events.push({
          dayIndex,
          date,
          kind: 'water-short',
          message: `Water was short for ${unmetCells} of ${autoTargets.length} auto-irrigated cell(s)`,
          data: {
            requestedMm: pulseMm,
            unmetCells,
            cellCount: autoTargets.length,
            remainingL: waterStoreL ?? 0,
          },
        });
      }
    }
  }

  let liveCells = 0;
  let etcMmSum = 0;
  let actualTranspirationSumMm = 0;
  let statsStressCellDays = 0;
  let outbreakCellDays = 0;
  const statsStressDays: DayStats['stressDays'] = { water: 0, heat: 0, cold: 0, nitrogen: 0 };
  let lightStressObserved = false;
  let beeCapacity = 0;
  let butterflyCapacity = 0;
  let pestSum = 0;

  // One effective environment per day feeds every consumer in the pass below.
  const environmentV2RootSteps = config.climateModel === 'environment-v2'
    ? prepareEnvironmentV2RootSteps(config, state, env, cells, crops, soil, irrigationByCell)
    : undefined;
  environmentV2RootSteps?.qualifications.forEach((reason) => modelQualificationReasons.add(reason));
  const climateResult = climateInputsFor(
    config, state, env, crops, archetype, surface, cells, environmentV2RootSteps?.steps,
  );
  const sheltered = surface !== 'outdoor' || archetypes[archetype].kind !== 'open';
  const snowpackDepthM = sheltered ? 0 : nextSnowpackDepthM(state.snowpackDepthM ?? 0, env);
  // Keep the frozen dry-matter models' FAO-56 inputs and production equations intact.
  const weather = climateResult.env;
  const wind = weather.windSpeedMaxKmh;
  const etFactor = isDryMatter ? 1 : windEtMultiplier(wind, weather.provenance.etoMm, sheltered);
  const env2 = etFactor === 1 ? weather : { ...weather, etoMm: weather.etoMm * etFactor };
  const rhMeanPct = isDryMatter ? undefined : env2.climate?.rhPct ?? env2.rhMeanPct;
  const vpd = archetypes[archetype].kind === 'sealed' ? undefined : vpdMeanKPa(env2.tMinC, env2.tMaxC, rhMeanPct);
  // The drought preset includes a +2 °C scenario delta. Without a guard, that
  // extra warmth can accelerate crops past their harvest threshold before the
  // rainfall deficit becomes limiting. Keep drought growth's thermal pace no
  // faster than the same day's raw climate while retaining water/heat stress.
  const growthEnv =
    config.scenario === 'drought' && surface === 'outdoor' && !climateResult.climate && env.raw
      ? {
          ...env2,
          tMinC: Math.min(env2.tMinC, env.raw.tMinC),
          tMaxC: Math.min(env2.tMaxC, env.raw.tMaxC),
          gddBase10C: Math.min(
            env2.gddBase10C,
            Math.max(0, (env.raw.tMinC + env.raw.tMaxC) / 2 - 10),
          ),
        }
      : env2;

  const tMeanC = (env2.tMinC + env2.tMaxC) / 2;
  const hasIrrigationToday = irrigationByCell.size > 0;
  const hasAssetPhysics = Boolean(config.assetPhysics);
  const defaultMinKgHa = mineralizationKgHa(floorOmRef, tMeanC);
  const pestEnvScratch: PestDayInput = {
    rhMeanPct,
    leafWetHours: isDryMatter ? undefined : env2.climate?.leafWetHours,
    tMeanC,
    tMinShelteredC: env2.tMinC,
    precipMm: env2.precipMm,
    moistureFrac: 0,
    hostRatio: 0,
  };
  const cellKeys = Object.keys(cells);
  for (let ki = 0; ki < cellKeys.length; ki++) {
    const key = cellKeys[ki]!;
    const prev = cells[key]!;
    const crop = crops.get(prev.cropId);
    const inGround = crop !== undefined && dayIndex >= prev.plantedAtDay;
    const establishmentDue = isEstablishedModel && inGround && !prev.establishmentApplied
      && dayIndex >= (prev.physiologyStartDay ?? Number.POSITIVE_INFINITY);
    const established = inGround && !prev.dead && (!isEstablishedModel || (prev.establishmentApplied || establishmentDue));
    const growing = established && (!isDryMatter || (prev.biomassFrac < 1 && !prev.harvested));
    const meta = (hasAssetPhysics || hasSoilCarry || prev.target !== undefined)
      ? cellMetaFor(config, key, accel)
      : null;
    const hydro = meta ? meta.hydro : NO_HYDRO;
    const target = meta ? meta.target : FLOOR_TARGET;
    const carry = !hasSoilCarry
      ? undefined
      : hydro.required
        ? undefined
        : target.kind === 'floor'
          ? floorCarry
          : carryForTarget(config, ctx, target);
    const hydroAvailable = hydro.required && hydro.covered
      && ((waterStoreL ?? 0) > 0 || waterSuppliedToday.has(key));
    const kc = crop?.category === 'fungus' ? 0 : kcForBiomass(prev.biomassFrac);
    const modelParameters = isDryMatter ? accel.paramsByCropId?.get(prev.cropId) : undefined;
    let rootZoneWaterMm = prev.rootZoneWaterMm;
    let rootThermalCdays = prev.rootThermalCdays;
    let rootZoneDepthCm = prev.rootZoneDepthCm;
    let rootZoneExpansionInflowMm = prev.rootZoneExpansionInflowMm;
    let rootZoneResidualAccumulatedMm = prev.rootZoneResidualAccumulatedMm;
    let rootZoneResidualMaxAbsMm = prev.rootZoneResidualMaxAbsMm;
    const rootZoneReplantDrainageMm = prev.rootZoneReplantDrainageMm;
    let actualTranspirationMm = 0;
    let moistureFrac: number;
    let water: number;
    if (isDryMatter && modelParameters) {
      let result: ReturnType<typeof stepFao56RootZone>;
      if (environmentV2RootSteps) {
        const prepared = environmentV2RootSteps.steps.get(key);
        if (!prepared) throw new Error(`Environment-v2 root-zone step is unavailable for crop ${prev.cropId}.`);
        result = prepared.result;
        rootThermalCdays = prepared.rootThermalCdays;
        rootZoneDepthCm = prepared.rootZoneDepthCm;
        rootZoneExpansionInflowMm = prepared.rootZoneExpansionInflowMm;
      } else {
        const awc = soil?.awcMmPerCm;
        if (typeof awc !== 'number' || !Number.isFinite(awc) || awc <= 0 || rootZoneWaterMm === undefined) {
          throw new Error(`Crop-model-v2 root-zone storage is unavailable for crop ${prev.cropId}.`);
        }
        const root = modelParameters.rootZone;
        let rootGrowthStorageMm = 0;
        if (root.rootDevelopment && growing) {
          const development = root.rootDevelopment;
          const rootThermalToday = dailyThermalUnits(env2.tMinC, env2.tMaxC, {
            tBaseC: development.thermalBaseC,
            tUpperC: development.thermalUpperC,
            accumulationMethod: development.thermalAccumulationMethod,
          });
          if (rootThermalToday === null) {
            modelQualificationReasons.add(dailyModelQualification(prev.cropId, 'Frozen root-development thermal method could not be evaluated.'));
          } else {
            rootThermalCdays = (prev.rootThermalCdays ?? 0) + rootThermalToday;
            const previousDepthCm = prev.rootZoneDepthCm ?? development.initialRootDepthCm;
            rootZoneDepthCm = effectiveRootDepthCmAtThermalTime(rootThermalCdays, {
              initialRootDepthCm: development.initialRootDepthCm,
              maximumRootDepthCm: root.effectiveRootDepthCm!,
              growthStartsAfterCdays: development.growthStartsAfterCdays,
              growthMmPerCday: development.growthMmPerCday,
            });
            rootGrowthStorageMm = awc * Math.max(0, rootZoneDepthCm - previousDepthCm)
              * root.initialStorageFraction!;
            rootZoneExpansionInflowMm = (prev.rootZoneExpansionInflowMm ?? 0) + rootGrowthStorageMm;
          }
        }
        const effectiveRootDepthCm = rootZoneDepthCm
          ?? root.rootDevelopment?.initialRootDepthCm
          ?? root.effectiveRootDepthCm!;
        const potentialTranspirationMm = growing ? env2.etoMm * root.cropCoefficient! : 0;
        result = stepFao56RootZone(
          { waterMm: rootZoneWaterMm!, residualAccumulatedMm: rootZoneResidualAccumulatedMm },
          {
            awcMmPerCm: awc,
            effectiveRootDepthCm,
            depletionFraction: fao56AdjustedDepletionFraction(root.depletionFraction!, potentialTranspirationMm),
          },
          {
            precipMm: env2.precipMm,
            irrigationMm: irrigationByCell.get(key) ?? 0,
            runoffMm: 0,
            rootGrowthStorageMm,
            potentialTranspirationMm,
          },
        );
      }
      rootZoneWaterMm = result.state.waterMm;
      rootZoneResidualAccumulatedMm = result.state.residualAccumulatedMm;
      rootZoneResidualMaxAbsMm = Math.max(rootZoneResidualMaxAbsMm ?? 0, Math.abs(result.residualMm));
      moistureFrac = r4(result.state.waterMm / result.capacityMm);
      water = growing ? 1 - result.stressCoefficient : 0;
      actualTranspirationMm = result.actualTranspirationMm;
    } else {
      const bucket = stepBucketMoisture(
        prev.moistureFrac * capacity,
        env2,
        kc,
        irrigationByCell.get(key) ?? 0,
        params,
      );
      moistureFrac = r4(bucket.moistureFrac);
      water = hydro.required
        ? (hydroAvailable ? 0 : 1)
        : waterStressFromMoisture(moistureFrac);
    }

    let canopyDamageFrac = prev.canopyDamageFrac ?? 0;
    let gddAccumC = prev.gddAccumC;
    let biomassFrac = prev.biomassFrac;
    let dryMatterGPerM2 = prev.dryMatterGPerM2;
    let canopyDryMatterGPerM2 = prev.canopyDryMatterGPerM2;
    let harvestableDryMatterGPerM2 = prev.harvestableDryMatterGPerM2;
    let establishmentApplied = prev.establishmentApplied;
    let stageEstimateAvailable = prev.stageEstimateAvailable;
    if (establishmentDue) {
      if (isV4) {
        const input = establishmentForCell(config, key);
        if (isCanopyEstablishmentInput(input)) {
          canopyDryMatterGPerM2 = input.initialCanopyDryMatterGPerM2;
          harvestableDryMatterGPerM2 = input.initialHarvestableDryMatterGPerM2;
          dryMatterGPerM2 = canopyDryMatterGPerM2 + harvestableDryMatterGPerM2;
        }
      } else {
        dryMatterGPerM2 = prev.establishmentDryMatterGPerM2 ?? 0;
      }
      establishmentApplied = true;
    }
    let stage = prev.stage;
    let floweringFrac = prev.floweringFrac;
    let heat = 0;
    let cold = 0;
    let frost = false;
    let diedFromFrost = false;
    let pestPressure = prev.pestPressure;
    let light: number | undefined;

    // --- Nitrogen pool (Phase 3): mineralize always, uptake + stress while
    // the crop is growing, leach on heavy water-input days (rain + irrigation).
    const minGain = carry === floorCarry
      ? defaultMinKgHa
      : mineralizationKgHa(initialNitrogenKgHa(carry?.organicMatterPct ?? soil?.organicMatterPct), tMeanC);
    const cellDli = climateResult.climate
      ? targetDliForCell(key, config, env)
      : (!isDryMatter && env2.dliNaturalMol !== undefined ? env2.dliNaturalMol : undefined);
    const lightAvailability = crop ? lightAvailabilityFromDli(crop, cellDli) : 1;

    let nitrogenKgHa = r2(prev.nitrogenKgHa + minGain);
    let nitrogen = 0;
    let required = 0;
    if (growing && crop) {
      required = isDryMatter && modelParameters?.thermal
        ? modelParameters.thermal.gddToMaturityCdays[1]
        : gddRequiredC(crop, config.meanDailyGddC);
      const seasonalNeed = nitrogenNeedKgHa(crop);
      // Stress reads the pool available going into today vs the remaining
      // seasonal need at the current biomass.
      if (hydro.required) {
        nitrogen = hydroAvailable ? 0 : 1;
      } else {
        nitrogen = nitrogenStress(nitrogenKgHa, seasonalNeed, prev.biomassFrac);
        const potentialBiomassGain = isDryMatter
          ? env2.gddBase10C / required
          : (dailyGddForCrop(env2, crop) * lightAvailability) / required;
        const demand = uptakeDemandKgHa(
          seasonalNeed,
          potentialBiomassGain, // potential (unstressed) biomass gain
          prev.biomassFrac,
        );
        nitrogenKgHa = r2(nitrogenKgHa - Math.min(nitrogenKgHa, demand));
      }
    }
    const waterInMm = env2.precipMm + (hasIrrigationToday ? (irrigationByCell.get(key) ?? 0) : 0);
    if (waterInMm > N_LEACH_MM) {
      nitrogenKgHa = r2(nitrogenKgHa * (1 - N_LEACH_FRACTION));
    }

    let sourceThermalCdays = prev.sourceThermalCdays;
    let sourceThermalToday: number | null | undefined;
    if (isEstablishedModel && inGround && !prev.dead && prev.biomassFrac < 1 && modelParameters?.thermal) {
      sourceThermalToday = dailyThermalUnits(env2.tMinC, env2.tMaxC, modelParameters.thermal);
      if (sourceThermalToday === null) {
        modelQualificationReasons.add(dailyModelQualification(prev.cropId, 'Frozen source-event thermal method could not be evaluated.'));
      } else {
        sourceThermalCdays = Math.min(
          modelParameters.thermal.gddToMaturityCdays[1],
          (prev.sourceThermalCdays ?? 0) + sourceThermalToday,
        );
      }
    }

    // Growth only once the crop is actually in the ground (plantedAtDay);
    // water dynamics run from the day the cell exists. Nitrogen is now a
    // real term in the stress max; neighbors bend rate (companions) and
    // stress (antagonists).
    if (growing && crop) {
      // env2 already carries the sheltered temps (idempotent with
      // shelteredTemps: raw handling reads env.raw, preserved by the spread).
      const crownMinC = snowInsulatedMinTempC(env2.tMinC, snowpackDepthM, crop, sheltered);
      const th = thermalStress(crop, crownMinC, env2.tMaxC);
      heat = th.heat;
      cold = th.cold;
      frost = th.frost;
      const v1FrostKill = !isDryMatter && frost && crownMinC <= -2 && crop.frostTolerance === 'tender';
      diedFromFrost = (isEstablishedModel && cold >= DEAD_FROST_COLD) || v1FrostKill;
      if (cellDli !== undefined) {
        light = lightStressFromDli(crop, cellDli);
      }
      let lodging = 0;
      if (!isDryMatter && !prev.harvested && !diedFromFrost) {
        if (vpd !== undefined && vpd > 2.4 && moistureFrac < 0.55 && !hydro.required && crop.category !== 'fungus') {
          water = Math.min(1, water + Math.min(0.18, (vpd - 2.4) * 0.1) * Math.min(1, (0.55 - moistureFrac) / 0.25));
        }
        const damageFrac = Math.min(0.75 - canopyDamageFrac, hailDamageFrac(crop, env2.weatherCode, env2.precipMm, sheltered));
        if (damageFrac > 0) {
          canopyDamageFrac += damageFrac;
          if (prev.biomassFrac < 1) gddAccumC *= 1 - Math.min(0.08, damageFrac * 0.25);
          events.push({
            dayIndex, date, kind: 'hail-damage', cell: key, ...eventTarget(key), cropId: prev.cropId,
            message: `Hail damaged ${crop.name} at ${displayCell(key)}`,
            data: { damageFrac, weatherCode: env2.weatherCode! },
          });
        }
        if (!sheltered && wind !== undefined && wind >= 42 && prev.biomassFrac >= 0.45) {
          const supported = hasWindSupport(config.basePlan.ground, displayCell(key));
          lodging = windLodgingStress(crop, prev.biomassFrac, wind, supported, sheltered);
          if (wind >= 65) canopyDamageFrac = Math.min(0.75, canopyDamageFrac + 0.06 * lodging);
          if (lodging >= 0.25) events.push({
            dayIndex, date, kind: 'wind-lodging', cell: key, ...eventTarget(key), cropId: prev.cropId,
            message: `Wind lodged ${crop.name} at ${displayCell(key)}`,
            data: { windSpeedMaxKmh: wind, stress: lodging },
          });
        }
      }
      const nb = neighbors?.[key];
      const maxStress = Math.min(
        1,
        Math.max(water, heat, cold, nitrogen, light ?? 0, lodging) + antagonistStressAdd(nb),
      );
      if (isDryMatter && modelParameters?.thermal) {
        const dailyThermal = isEstablishedModel
          ? sourceThermalToday ?? null
          : dailyThermalUnits(env2.tMinC, env2.tMaxC, modelParameters.thermal);
        if (dailyThermal === null) {
          modelQualificationReasons.add(dailyModelQualification(prev.cropId, 'Source thermal method could not be evaluated.'));
        } else if (isEstablishedModel) {
          // The source-event thermal clock determines the source maturity
          // endpoint. This second accumulator begins only at observed
          // establishment and is not mapped to intermediate crop stages.
          gddAccumC = r2(prev.gddAccumC + dailyThermal);
          const maturityTarget = modelParameters.thermal.gddToMaturityCdays[1];
          if (sourceThermalCdays !== undefined && sourceThermalCdays >= maturityTarget) {
            biomassFrac = 1;
            stage = 0;
            stageEstimateAvailable = false;
          } else {
            biomassFrac = 0;
            stage = 0;
            stageEstimateAvailable = false;
          }
        } else {
          gddAccumC = Math.min(
            modelParameters.thermal.gddToMaturityCdays[1],
            prev.gddAccumC + dailyThermal,
          );
          const [progressMin, progressMax] = thermalDevelopmentRange(
            gddAccumC,
            modelParameters.thermal.gddToMaturityCdays,
          );
          biomassFrac = progressMin;
          if (progressMin !== progressMax) {
            modelQualificationReasons.add(`Crop ${prev.cropId}: maturity is a source target range; stage uses the conservative upper target.`);
          }
        }
        const cropEnvironmentArchetype = config.climateModel === 'environment-v2'
          ? config.environmentModelInputs!.archetype
          : archetypes[archetype];
        const enclosed = cropEnvironmentArchetype?.kind !== 'open';
        const dli = enclosed ? targetDliForCell(key, config, env) : env2.dliNaturalMol;
        if (enclosed && dli !== undefined && env.dliNaturalMol === undefined
          && config.environment
          && cropEnvironmentArchetype?.dliMode !== 'supplement-only') {
          modelQualificationReasons.add(dailyModelQualification(
            prev.cropId,
            'Known supplemental DLI is used as a lower bound because natural DLI is unknown.',
          ));
        }
        if (prev.biomassFrac < 1 && !prev.harvested && !diedFromFrost) {
          let dryMatterGainGPerM2Day: number | null = null;
          let unavailableReason: string | undefined;
          const frozenProduction = modelParameters.production;
          if (isV4 && 'equationFamily' in frozenProduction
            && frozenProduction.equationFamily === 'OHAYOU-SPRING-CONTROL-TOTAL-SOLAR-RUE-V1') {
            const lai = leafAreaIndexFromCanopyDryMatter(
              (canopyDryMatterGPerM2 ?? 0) / 1000,
              frozenProduction.canopy.specificLeafAreaM2PerKg ?? 0,
              frozenProduction.canopy.leafStemPartitionParameterM2PerKg ?? 0,
            );
            const production = ohayouSpringControlDailyProduction({
              solarRadiationMJm2Day: env2.solarRadiationMJm2Day,
              leafAreaIndexM2PerM2: lai,
              extinctionCoefficientK: frozenProduction.canopy.kTotalSolar ?? 0,
              rueGPerMjInterceptedTotalSolar: frozenProduction.rueGPerMjInterceptedTotalSolar ?? 0,
              stressFactor: frozenProduction.stressFactor ?? 0,
            });
            if (production.status === 'calculated') {
              dryMatterGainGPerM2Day = production.dryMatterGainGPerM2Day;
            } else {
              unavailableReason = production.reason;
            }
          } else if ('rueGPerMjInterceptedPar' in frozenProduction) {
            const production = dailyDryMatterProduction({
              dliMolParM2: dli,
              interceptedParFraction: interceptionForModelCell(
                config,
                canopyDryMatterGPerM2 ?? 0,
                modelParameters,
              ),
              rueGPerMjInterceptedPar: frozenProduction.rueGPerMjInterceptedPar,
              stressFactor: Math.max(0, 1 - (isEstablishedModel
                ? Math.max(maxStress, Math.min(1, pestPressure * 0.8))
                : water)),
            });
            if (production.status === 'supported') {
              dryMatterGainGPerM2Day = production.dryMatterGainGM2;
            } else {
              unavailableReason = production.reason;
            }
          } else {
            unavailableReason = 'Frozen production equation family is unsupported.';
          }

          if (dryMatterGainGPerM2Day !== null) {
            if (isV4) {
              const allocation = 'allocation' in modelParameters.production
                ? modelParameters.production.allocation
                : { canopyShare: 1, harvestableShare: 0 };
              canopyDryMatterGPerM2 = (canopyDryMatterGPerM2 ?? 0)
                + dryMatterGainGPerM2Day * (allocation.canopyShare ?? 0);
              harvestableDryMatterGPerM2 = (harvestableDryMatterGPerM2 ?? 0)
                + dryMatterGainGPerM2Day * (allocation.harvestableShare ?? 0);
              dryMatterGPerM2 = canopyDryMatterGPerM2 + harvestableDryMatterGPerM2;
            } else {
              dryMatterGPerM2 = (dryMatterGPerM2 ?? 0) + dryMatterGainGPerM2Day;
            }
          } else if (unavailableReason) {
            modelQualificationReasons.add(isV4
              && 'equationFamily' in frozenProduction
              && frozenProduction.equationFamily === 'OHAYOU-SPRING-CONTROL-TOTAL-SOLAR-RUE-V1'
              ? `Crop ${prev.cropId}: ${unavailableReason}`
              : dailyModelQualification(prev.cropId, unavailableReason));
          }
        }
        stage = stageForBiomass(biomassFrac);
        floweringFrac = r4(floweringForBiomass(biomassFrac));
      } else if (!diedFromFrost) {
        const dailyGdd = gddGain(growthEnv, maxStress, companionRateBonus(nb), crop, lightAvailability);
        const soilborneFactor = carry
          ? soilborneGrowthFactor(crop.family, carry.inoculum, dayIndex - prev.plantedAtDay, prev.biomassFrac)
          : 1;
        gddAccumC = r2(gddAccumC + dailyGdd * soilborneFactor);
        biomassFrac = r4(biomassFromGdd(gddAccumC, required));
        stage = stageForBiomass(biomassFrac);
        floweringFrac = r4(floweringForBiomass(biomassFrac));
      }
      pestEnvScratch.cropFamily = crop.family;
      pestEnvScratch.moistureFrac = moistureFrac;
      pestEnvScratch.hostRatio = (nb?.sameCrop ?? 0) / NEIGHBOR_WINDOW;
      pestPressure = stepPestPressure(
        prev.pestPressure,
        pestEnvScratch,
        config.seed,
        dayIndex,
        key,
      );
    }

    const nextStress: CellStress = light !== undefined
      ? { water, heat, cold, nitrogen, light }
      : { water, heat, cold, nitrogen };
    const peakPestPressure = Math.max(prev.peakPestPressure ?? 0, pestPressure);

    // Season stress accumulation — the yield penalty reads this mean.
    let stressSum = prev.stressSum ?? 0;
    let stressDaysCount = prev.stressDaysCount ?? 0;
    if (growing) {
      stressSum = r4(stressSum + meanStress(nextStress));
      stressDaysCount++;
    }
    const seasonMeanStress = stressDaysCount > 0 ? stressSum / stressDaysCount : 0;

    const v3MortalityStress = Math.max(water, heat, cold, nitrogen, (light ?? 0), pestPressure * 0.8);
    const dead = isEstablishedModel
      ? !!prev.dead || diedFromFrost || (stressDaysCount >= DEAD_CHRONIC_DAYS && v3MortalityStress >= DEAD_CHRONIC_STRESS)
      : !!prev.dead || diedFromFrost;

    // Auto-harvest: biomass crossing 1.0 schedules payout HARVEST_GRACE_DAYS
    // later; the crop keeps standing, `harvested` keeps yield counting once.
    let readyAtDay = prev.readyAtDay;
    let harvested = prev.harvested;
    if (config.autoHarvest !== false && !harvested && !dead) {
      if (readyAtDay === undefined && prev.biomassFrac < 1 && biomassFrac >= 1) {
        readyAtDay = isDryMatter ? dayIndex : dayIndex + HARVEST_GRACE_DAYS;
      }
      if (readyAtDay !== undefined && dayIndex >= readyAtDay) {
        harvested = true;
        const kg = isDryMatter
          ? isV4
            ? v4HarvestableDryMatterKg({ ...prev, harvestableDryMatterGPerM2 }, config)
            : v2HarvestDryMatterKg({ ...prev, dryMatterGPerM2 }, config)
          : (crop?.yieldKgPerPlant ?? 0) *
            plantsPerCell(prev.cropId, key) *
            (1 - 0.5 * seasonMeanStress) *
            (1 - 0.3 * peakPestPressure) *
            (1 - 0.8 * canopyDamageFrac);
        events.push({
          dayIndex,
          date,
          kind: 'harvested',
          cell: key,
          ...eventTarget(key),
          cropId: prev.cropId,
          message: `Harvested ${crop?.name ?? `crop ${prev.cropId}`}${isDryMatter ? ' (dry matter)' : ''} at ${displayCell(key)}`,
          data: { yieldKg: kg, seasonMeanStress: r2(seasonMeanStress), peakPest: r2(peakPestPressure) },
        });
      }
    }

    const next: CellState = {
      cropId: prev.cropId,
      plantedAtDay: prev.plantedAtDay,
      moistureFrac,
      nitrogenKgHa,
      gddAccumC,
      biomassFrac,
      stage,
      floweringFrac,
      pestPressure,
      peakPestPressure: r4(peakPestPressure),
      readyAtDay,
      harvested,
      stressSum: r4(stressSum),
      stressDaysCount,
      stress: nextStress,
    };
    if (canopyDamageFrac > 0) next.canopyDamageFrac = canopyDamageFrac;
    if (prev.target) next.target = prev.target;
    if (dead) next.dead = true;
    if (isDryMatter) {
      if (dryMatterGPerM2 !== undefined) next.dryMatterGPerM2 = dryMatterGPerM2;
      if (isV4) {
        next.canopyDryMatterGPerM2 = canopyDryMatterGPerM2 ?? 0;
        next.harvestableDryMatterGPerM2 = harvestableDryMatterGPerM2 ?? 0;
      }
      if (rootZoneWaterMm !== undefined) next.rootZoneWaterMm = rootZoneWaterMm;
      if (prev.startEvent) next.startEvent = prev.startEvent;
      if (prev.physiologyStartDay !== undefined) next.physiologyStartDay = prev.physiologyStartDay;
      if (prev.establishmentDryMatterGPerM2 !== undefined) {
        next.establishmentDryMatterGPerM2 = prev.establishmentDryMatterGPerM2;
      }
      if (isEstablishedModel) {
        next.establishmentApplied = !!establishmentApplied;
        next.sourceThermalCdays = sourceThermalCdays ?? 0;
        next.stageEstimateAvailable = !!stageEstimateAvailable;
      }
      if (rootThermalCdays !== undefined) next.rootThermalCdays = rootThermalCdays;
      if (rootZoneDepthCm !== undefined) next.rootZoneDepthCm = rootZoneDepthCm;
      if (rootZoneExpansionInflowMm !== undefined) next.rootZoneExpansionInflowMm = rootZoneExpansionInflowMm;
      if (rootZoneResidualAccumulatedMm !== undefined) next.rootZoneResidualAccumulatedMm = rootZoneResidualAccumulatedMm;
      if (rootZoneResidualMaxAbsMm !== undefined) next.rootZoneResidualMaxAbsMm = rootZoneResidualMaxAbsMm;
      if (rootZoneReplantDrainageMm !== undefined) next.rootZoneReplantDrainageMm = rootZoneReplantDrainageMm;
    }

    const name = crop?.name ?? `crop ${prev.cropId}`;
    if (stage > prev.stage) {
      events.push({
        dayIndex,
        date,
        kind: 'stage',
        cell: key,
        ...eventTarget(key),
        cropId: prev.cropId,
        message: `${name} at ${displayCell(key)} reached stage ${stage}`,
        data: { stage, biomass: biomassFrac },
      });
    }
    if (prev.biomassFrac < 1 && biomassFrac >= 1) {
      events.push({
        dayIndex,
        date,
        kind: 'harvest-ready',
        cell: key,
        ...eventTarget(key),
        cropId: prev.cropId,
        message: `${name} at ${displayCell(key)} is harvest-ready`,
        data: { gddAccumC: isEstablishedModel ? sourceThermalCdays ?? gddAccumC : gddAccumC },
      });
    }
    if (frost) {
      events.push({
        dayIndex,
        date,
        kind: 'frost',
        cell: key,
        ...eventTarget(key),
        cropId: prev.cropId,
        message: `Frost hit ${name} at ${displayCell(key)} (low ${r1(env2.tMinC)} °C)`,
        data: { tMinC: r1(env2.tMinC) },
      });
    }
    if (prev.pestPressure < PEST_OUTBREAK && pestPressure >= PEST_OUTBREAK) {
      events.push({
        dayIndex,
        date,
        kind: 'outbreak',
        cell: key,
        ...eventTarget(key),
        cropId: prev.cropId,
        message: `Pest outbreak on ${name} at ${displayCell(key)} (pressure ${r2(pestPressure)})`,
        data: { pressure: r2(pestPressure) },
      });
    } else if (prev.pestPressure >= PEST_OUTBREAK && pestPressure < PEST_OUTBREAK_END) {
      events.push({
        dayIndex,
        date,
        kind: 'outbreak-end',
        cell: key,
        ...eventTarget(key),
        cropId: prev.cropId,
        message: `Pest pressure eased on ${name} at ${displayCell(key)} (pressure ${r2(pestPressure)})`,
        data: { pressure: r2(pestPressure) },
      });
    }
    // Stress onset/relief events — skipped entirely on the common no-stress
    // day (prev below onset AND next below relief threshold).
    const prevStress = prev.stress;
    const prevMax = maxCellStress(prevStress);
    const nextMax = maxCellStress(nextStress);
    if (prevMax >= STRESS_ONSET || nextMax >= STRESS_RELIEF) {
      pushStressTermEvents(events, prevStress, nextStress, dayIndex, date, key, prev.cropId, name);
    }

    if (internalOpts?.mutateInPlace) {
      cells[key] = next;
    } else if (!sameCell(prev, next)) {
      ownCells();
      cells[key] = next;
    }

    // Day aggregates + creature capacities, folded into this same pass.
    if (!isDryMatter || growing) liveCells++;
    etcMmSum += env2.etoMm * (crop?.category === 'fungus' ? 0 : kcForBiomass(biomassFrac));
    actualTranspirationSumMm += actualTranspirationMm;
    if (nextMax >= STRESS_ONSET) statsStressCellDays++;
    if (nextStress.water >= STRESS_ONSET) statsStressDays.water++;
    if (nextStress.heat >= STRESS_ONSET) statsStressDays.heat++;
    if (nextStress.cold >= STRESS_ONSET) statsStressDays.cold++;
    if (nextStress.nitrogen >= STRESS_ONSET) statsStressDays.nitrogen++;
    if (nextStress.light !== undefined) {
      lightStressObserved = true;
      if (nextStress.light >= STRESS_ONSET) statsStressDays.light = (statsStressDays.light ?? 0) + 1;
    }
    if (pestPressure >= PEST_OUTBREAK) outbreakCellDays++;
    butterflyCapacity += floweringFrac;
    if (crop && isInsectPollinated(crop)) beeCapacity += floweringFrac;
    pestSum += pestPressure;
  }

  if (lightStressObserved) statsStressDays.light ??= 0;
  const dayStats: DayStats = {
    liveCells,
    waterUseMm: liveCells > 0 ? (isDryMatter ? actualTranspirationSumMm : etcMmSum) / liveCells : 0,
    stressCellDays: statsStressCellDays,
    stressDays: statsStressDays,
    outbreakDays: outbreakCellDays,
  };

  // Run-wide creature populations (bees/butterflies/pests) for display
  // wiring — identity preserved when nothing moved.
  const nextCreatures: Record<string, number> = {
    bees: Math.round(beeCapacity * BEES_PER_FLOWERING_CELL),
    butterflies: Math.round(butterflyCapacity * BUTTERFLIES_PER_FLOWERING_CELL),
    pests: Math.round(liveCells > 0 ? (pestSum / liveCells) * PESTS_PER_MEAN_PRESSURE : 0),
  };
  const creaturesEqual =
    state.creatures.bees === nextCreatures.bees &&
    state.creatures.butterflies === nextCreatures.butterflies &&
    state.creatures.pests === nextCreatures.pests;

  const nextState: SimState = {
    dayIndex: dayIndex + 1,
    surface,
    archetype,
    ...(snowpackDepthM > 0 ? { snowpackDepthM } : {}),
    ...(climateResult.climate ? { climate: climateResult.climate } : {}),
    ...(config.assetPhysics ? { waterStoreL: waterStoreL ?? 0 } : {}),
    cells, // previous ref when nothing changed; owned copy otherwise
    ...(modelQualificationReasons.size > 0 ? { modelQualificationReasons: [...modelQualificationReasons] } : {}),
    neighbors,
    creatures: creaturesEqual ? state.creatures : nextCreatures,
    events: internalOpts?.skipCumulativeEvents
      ? state.events
      : events.length > 0 ? [...state.events, ...events] : state.events,
  };
  return { state: nextState, events, dayStats, effectiveEnv: env2 };
}

export interface SimulateResult {
  finalState: SimState;
  events: SimEvent[];
  summary: RunSummary;
}

/** Fold stepDay across the frozen series. A season is milliseconds of
 * arithmetic — persistence calls this once at create time to compute the
 * RunSummary synchronously. */
export function simulateRun(
  config: RunConfig,
  envSeries: readonly DailyEnvironment[],
  ctx: SimRunCtx = {},
  observations: readonly Observation[] = [],
): SimulateResult {
  const modelSupport = isDryMatterModel(config)
    ? inspectRunModelSupport(config, false)
    : undefined;
  if (modelSupport && !modelSupport.canReplay) {
    const finalState = createRun(config, ctx);
    return {
      finalState,
      events: [],
      summary: {
        daysSimulated: 0,
        rainMm: 0,
        irrigatedMm: 0,
        etoMmTotal: 0,
        totalYieldKg: 0,
        yieldKgByCrop: {},
        stressCellDays: 0,
        waterUseMm: 0,
        stressDays: { water: 0, heat: 0, cold: 0, nitrogen: 0 },
        outbreakDays: 0,
        meanNitrogenKgHa: 0,
        harvestReadyDay: null,
        matureCells: 0,
        cellCount: Object.keys(finalState.cells).length,
        eventCounts: {},
        modelQualification: {
          status: 'unsupported',
          reasons: modelSupport.reasons,
        },
      },
    };
  }
  const frozenObservations = canonicalizeObservations(observations);
  let st = createRun(config, ctx);
  let rainMm = 0;
  let etoMm = 0;
  let irrigatedMm = 0;
  let stressCellDays = 0;
  let waterUseMm = 0;
  let outbreakDays = 0;
  const stressDays = { water: 0, heat: 0, cold: 0, nitrogen: 0 };
  let lightStressDays = 0;
  let hasLightStressData = false;
  let harvestReadyDay: number | null = null;
  const yieldByCrop = new Map<number, number>();
  const eventCounts = new Map<string, number>();

  const allEvents: SimEvent[] = [];
  const stepOpts = { skipCumulativeEvents: true, skipSupportCheck: true, mutateInPlace: true } as const;

  for (const env of envSeries) {
    const res = stepDay(st, env, config, ctx, frozenObservations, stepOpts);
    st = res.state;
    // Summary rain/ET reflect the world the run lives in: the effective env
    // (an enclosed run reports 0 rain, attenuated ET0).
    const eff = res.effectiveEnv;
    rainMm += eff.precipMm;
    etoMm += eff.etoMm;
    const ds = res.dayStats;
    if (ds) {
      stressCellDays += ds.stressCellDays;
      waterUseMm += ds.waterUseMm;
      outbreakDays += ds.outbreakDays;
      stressDays.water += ds.stressDays.water;
      stressDays.heat += ds.stressDays.heat;
      stressDays.cold += ds.stressDays.cold;
      stressDays.nitrogen += ds.stressDays.nitrogen;
      if (ds.stressDays.light !== undefined) {
        hasLightStressData = true;
        lightStressDays += ds.stressDays.light;
      }
    }
    for (const ev of res.events) {
      allEvents.push(ev);
      eventCounts.set(ev.kind, (eventCounts.get(ev.kind) ?? 0) + 1);
      if (ev.kind === 'harvest-ready' && harvestReadyDay === null) harvestReadyDay = ev.dayIndex;
      if (ev.kind === 'harvested' && ev.cropId !== undefined && ev.data) {
        yieldByCrop.set(ev.cropId, (yieldByCrop.get(ev.cropId) ?? 0) + (ev.data.yieldKg ?? 0));
      }
      if (ev.kind === 'irrigated' && ev.data) irrigatedMm += ev.data.totalMm ?? 0;
    }
  }
  st = { ...st, events: allEvents };

  const yieldKgByCrop: Record<string, number> = {};
  let totalYieldKg = 0;
  for (const [id, kg] of yieldByCrop) {
    yieldKgByCrop[String(id)] = r2(kg);
    totalYieldKg += kg;
  }
  const counts: Record<string, number> = {};
  for (const [k, v] of eventCounts) counts[k] = v;
  let matureCells = 0;
  let nSum = 0;
  const finalKeys = Object.keys(st.cells);
  for (const key of finalKeys) {
    const c = st.cells[key]!;
    if (c.biomassFrac >= 1) matureCells++;
    nSum += c.nitrogenKgHa;
  }

  const summary: RunSummary = {
    daysSimulated: envSeries.length,
    rainMm: r1(rainMm),
    irrigatedMm: r1(irrigatedMm),
    etoMmTotal: r1(etoMm),
    totalYieldKg: r2(totalYieldKg),
    yieldKgByCrop,
    stressCellDays,
    waterUseMm: r1(waterUseMm),
    stressDays: { ...stressDays, ...(hasLightStressData ? { light: lightStressDays } : {}) },
    outbreakDays,
    meanNitrogenKgHa: finalKeys.length > 0 ? r1(nSum / finalKeys.length) : 0,
    harvestReadyDay,
    matureCells,
    cellCount: finalKeys.length,
    eventCounts: counts,
    ...(isDryMatterModel(config)
      ? {
          yieldBasis: 'dry-matter' as const,
          modelQualification: {
            status: 'qualified' as const,
            reasons: [...new Set([
              ...(modelSupport?.reasons ?? []),
              ...(st.modelQualificationReasons ?? []),
            ])],
          },
          rootZoneBalanceResidualAccumulatedMm: finalKeys.reduce(
            (sum, key) => sum + (st.cells[key]?.rootZoneResidualAccumulatedMm ?? 0),
            0,
          ),
          rootZoneBalanceResidualMaxAbsMm: finalKeys.reduce(
            (max, key) => Math.max(max, st.cells[key]?.rootZoneResidualMaxAbsMm ?? 0),
            0,
          ),
          rootZoneReplantDrainageMm: finalKeys.reduce(
            (sum, key) => sum + (st.cells[key]?.rootZoneReplantDrainageMm ?? 0),
            0,
          ),
          rootZoneExpansionInflowMm: finalKeys.reduce(
            (sum, key) => sum + (st.cells[key]?.rootZoneExpansionInflowMm ?? 0),
            0,
          ),
        }
      : {}),
  };
  return { finalState: st, events: st.events, summary };
}
