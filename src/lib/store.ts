// Persistent app store. Plans, settings and small records live in one
// localStorage blob (`ff-pro:v1`), loaded synchronously at boot and written
// debounced. Large sim runs migrate to IndexedDB before their local copies are
// removed.

import type {
  Crop,
  Environment,
  Farm,
  FarmCell,
  NdviEstimate,
  PlanState,
  Sensor,
  SensorReading,
  SitePlan,
  Simulation,
} from '@/types';
import type { SiteWeatherBiasRecord } from './weather/assimilation';
import type { RunRecord } from '@/lib/sim/types';
import {
  dispatchStorageConflict,
  dispatchStorageFailed,
  dispatchStorageSaved,
  getAllRecords,
  getRecord,
  putRecordIfAbsent,
} from '@/lib/db';
import { legacyPlanForEnvironment, migrateEnvironmentStore, siteFromLegacyPlans } from '@/lib/environment-model';
import { CAMPAIGN_ENABLED, ENV_RECORDS_ENABLED, TIMELINE_ENABLED, TWIN_ENABLED } from '@/lib/featureFlags';
import {
  seedCells,
  seedFarms,
  seedNdvi,
  seedPlans,
  seedReadings,
  seedSensors,
  seedSimulations,
} from '@/data/seed';
import { seedDemoSites } from '@/data/demoWorlds';
import { estimateFrostDates } from '@/lib/frost';
import { clearApiCaches } from '@/lib/storageCaches';

export { clearApiCaches };

const STORAGE_KEY = 'ff-pro:v1';
const RUN_MIGRATION_KEY = 'ff-pro:idb-runs-authoritative:v1';
export const STORE_STORAGE_KEY = STORAGE_KEY;
export const STORE_RUN_MIGRATION_KEY = RUN_MIGRATION_KEY;
export const RESTORE_MARKER_KEY = 'ff-pro:restore-journal:v1';
const LOCAL_STORAGE_OPERATION = 'localStorage persist';
const DEMO_SEEDS_VERSION = 2;
const V1_DEMO_SEED_MAX_ID = 9;

export interface StoreRecoveryState {
  message: string;
  raw: string | null;
  quarantineFailed: boolean;
}

export let storeRecovery: StoreRecoveryState | null = null;
let needsInitializationPersist = false;
let storageConflict = false;
let restorePaused = false;
let editorHasPendingWork = false;
let saveRevision = 0;
let durableSaveRevision = 0;
let retryHandler: (() => Promise<boolean | null>) | null = null;

function indexedDbRunsAreAuthoritative(): boolean {
  try {
    return localStorage.getItem(RUN_MIGRATION_KEY) === '1';
  } catch {
    return false;
  }
}

export interface AppState {
  siteWeatherBiasByFarm: Record<number, SiteWeatherBiasRecord>;
  version?: 2;
  /** True after legacy profiles have received their missing sample records. */
  sampleDataInitialized: true;
  /** Version of the one-time demo farm/plan seed migration applied to this store. */
  demoSeedsVersion: number;
  /** Seed farm IDs explicitly removed by the user. */
  deletedSampleFarmIds: number[];
  farms: Farm[];
  customCrops: Crop[];
  cells: FarmCell[]; // legacy voxel cells (Monitoring still reads them)
  sensors: Sensor[];
  readings: Record<number, SensorReading[]>;
  simulations: Simulation[];
  ndvi: Record<number, NdviEstimate>;
  plans: Record<number, PlanState>;
  sites: Record<number, SitePlan>;
  selectedEnvironmentIds: Record<number, string>;
  alertReads: Record<number, true>;
  /** Deterministic sim engine runs (SPEC-SIM-ECOSYSTEM). Each RunRecord holds
   * config + frozen envSeries + summary only — state is rebuilt by replay,
   * never stored per-tick. Not seeded, not re-seeded with demo content. */
  simRuns: RunRecord[];
  counters: { farm: number; crop: number; sensor: number; reading: number; sim: number };
}

interface CompactSeedPlanOverride {
  updatedAt?: string;
  plantedAtByCrop?: Record<number, string>;
  targetPlantedAtByCrop?: Record<string, Record<number, string>>;
}

interface CompactSeedPlanRef extends CompactSeedPlanOverride {
  id: number;
}

interface CompactSeedSiteRef {
  id: number;
  source?: 'legacy';
  updatedAt?: string;
  environments?: CompactSeedPlanOverride[];
}

interface StoredAppState extends Omit<AppState, 'siteWeatherBiasByFarm'> {
  siteWeatherBiasByFarm?: AppState['siteWeatherBiasByFarm'];
  omittedSeedPlans?: CompactSeedPlanRef[];
  omittedSeedSites?: CompactSeedSiteRef[];
  dedupedPlanIds?: number[];
}

const KNOWN_PLAN_KEYS = new Set([
  'farmId',
  'widthM',
  'heightM',
  'cellM',
  'allowOutsideBeds',
  'surface',
  'ground',
  'planting',
  'plantedAt',
  'targets',
  'vesselConfigs',
  'updatedAt',
]);

const KNOWN_TARGET_KEYS = new Set([
  'growingSpaceId',
  'levelId',
  'planting',
  'plantedAt',
]);

const SEED_FARM_IDS = new Set(seedFarms.map((farm) => farm.id));

function clonePlain<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clonePlain) as unknown as T;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) out[k] = clonePlain(v);
  }
  return out as T;
}

function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqualJson(a[i], b[i])) return false;
    }
    return true;
  }
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter((k) => objA[k] !== undefined);
  const keysB = Object.keys(objB).filter((k) => objB[k] !== undefined);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key) || !deepEqualJson(objA[key], objB[key])) {
      return false;
    }
  }
  return true;
}

let canonicalPlanCache: {
  plans: Record<number, PlanState>;
  json: Map<number, string>;
} | null = null;

let canonicalSiteCache: {
  sites: Record<number, SitePlan>;
  json: Map<number, string>;
  envMetaJson: Map<number, string[]>;
  legacySites: Record<number, SitePlan> | null;
  legacyJson: Map<number, string>;
  legacyEnvMetaJson: Map<number, string[]>;
} | null = null;

function envMetaJson(environment: Environment): string {
  const { plan: _ignored, ...metadata } = environment;
  void _ignored;
  return JSON.stringify(metadata);
}

function getCanonicalSeedPlans() {
  if (!canonicalPlanCache) {
    canonicalPlanCache = { plans: seedPlans, json: new Map() };
  }
  return canonicalPlanCache;
}

function getCanonicalPlanJson(farmId: number): string | undefined {
  const cache = getCanonicalSeedPlans();
  let cached = cache.json.get(farmId);
  if (cached === undefined) {
    const plan = cache.plans[farmId];
    if (!plan) return undefined;
    cached = JSON.stringify(plan);
    cache.json.set(farmId, cached);
  }
  return cached;
}

function getCanonicalSeedSites() {
  if (!canonicalSiteCache) {
    canonicalSiteCache = {
      sites: seedDemoSites(),
      json: new Map(),
      envMetaJson: new Map(),
      legacySites: null,
      legacyJson: new Map(),
      legacyEnvMetaJson: new Map(),
    };
  }
  return canonicalSiteCache;
}

function getCanonicalLegacySites(): Record<number, SitePlan> {
  const cache = getCanonicalSeedSites();
  cache.legacySites ??= siteFromLegacyPlans(seedPlans);
  return cache.legacySites;
}

function getCanonicalSiteJson(farmId: number, legacy: boolean): string | undefined {
  const cache = getCanonicalSeedSites();
  const map = legacy ? cache.legacyJson : cache.json;
  let cached = map.get(farmId);
  if (cached === undefined) {
    const site = legacy ? getCanonicalLegacySites()[farmId] : cache.sites[farmId];
    if (!site) return undefined;
    cached = JSON.stringify(site);
    map.set(farmId, cached);
  }
  return cached;
}

function getCanonicalSiteEnvMeta(farmId: number, legacy: boolean): string[] | undefined {
  const cache = getCanonicalSeedSites();
  const map = legacy ? cache.legacyEnvMetaJson : cache.envMetaJson;
  let cached = map.get(farmId);
  if (cached === undefined) {
    const site = legacy ? getCanonicalLegacySites()[farmId] : cache.sites[farmId];
    if (!site) return undefined;
    cached = site.environments.map(envMetaJson);
    map.set(farmId, cached);
  }
  return cached;
}

function flatRecordsEqual<T extends string | number>(
  a: Record<string, T>,
  b: Record<string, T>,
): boolean {
  const keysA = Object.keys(a);
  if (keysA.length !== Object.keys(b).length) return false;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(b, key) || a[key] !== b[key]) return false;
  }
  return true;
}

function extractUniformPlantedAtByCrop(
  planting: Record<string, number>,
  plantedAt: Record<string, string> | undefined,
  seedPlantedAt: Record<string, string> | undefined,
): { sameAsSeed: true } | { sameAsSeed: false; byCrop: Record<number, string> } | null {
  const hasCurrent = plantedAt !== undefined;
  const hasSeed = seedPlantedAt !== undefined;
  if (hasCurrent === hasSeed && flatRecordsEqual(plantedAt ?? {}, seedPlantedAt ?? {})) {
    return { sameAsSeed: true };
  }
  if (!plantedAt) return null;
  const plantingKeys = Object.keys(planting);
  if (Object.keys(plantedAt).length !== plantingKeys.length) return null;
  const byCrop: Record<number, string> = {};
  for (const cellKey of plantingKeys) {
    const date = plantedAt[cellKey];
    if (typeof date !== 'string') return null;
    const cropId = planting[cellKey]!;
    const prev = byCrop[cropId];
    if (prev === undefined) byCrop[cropId] = date;
    else if (prev !== date) return null;
  }
  return { sameAsSeed: false, byCrop };
}

function matchSeedPlanContent(plan: PlanState, seedPlan: PlanState): CompactSeedPlanOverride | null {
  for (const key of Object.keys(plan)) {
    if (!KNOWN_PLAN_KEYS.has(key)) return null;
  }
  if (
    plan.farmId !== seedPlan.farmId ||
    plan.widthM !== seedPlan.widthM ||
    plan.heightM !== seedPlan.heightM ||
    plan.cellM !== seedPlan.cellM ||
    plan.allowOutsideBeds !== seedPlan.allowOutsideBeds ||
    plan.surface !== seedPlan.surface ||
    Boolean(plan.targets) !== Boolean(seedPlan.targets)
  ) {
    return null;
  }
  if (!flatRecordsEqual(plan.ground, seedPlan.ground)) return null;
  if (!flatRecordsEqual(plan.planting, seedPlan.planting)) return null;
  if (!deepEqualJson(plan.vesselConfigs, seedPlan.vesselConfigs)) return null;

  const plantedMatch = extractUniformPlantedAtByCrop(plan.planting, plan.plantedAt, seedPlan.plantedAt);
  if (!plantedMatch) return null;

  let targetPlantedAtByCrop: Record<string, Record<number, string>> | undefined;
  if (plan.targets && seedPlan.targets) {
    const targetKeys = Object.keys(plan.targets);
    if (targetKeys.length !== Object.keys(seedPlan.targets).length) return null;
    for (const targetKey of targetKeys) {
      const target = plan.targets[targetKey];
      const seedTarget = seedPlan.targets[targetKey];
      if (!target || !seedTarget) return null;
      for (const k of Object.keys(target)) {
        if (!KNOWN_TARGET_KEYS.has(k)) return null;
      }
      if (target.growingSpaceId !== seedTarget.growingSpaceId || target.levelId !== seedTarget.levelId) {
        return null;
      }
      if (!flatRecordsEqual(target.planting, seedTarget.planting)) return null;
      const targetPlanted = extractUniformPlantedAtByCrop(target.planting, target.plantedAt, seedTarget.plantedAt);
      if (!targetPlanted) return null;
      if (!targetPlanted.sameAsSeed) {
        targetPlantedAtByCrop ??= {};
        targetPlantedAtByCrop[targetKey] = targetPlanted.byCrop;
      }
    }
  }

  const override: CompactSeedPlanOverride = {};
  if (plan.updatedAt !== seedPlan.updatedAt) override.updatedAt = plan.updatedAt;
  if (!plantedMatch.sameAsSeed) override.plantedAtByCrop = plantedMatch.byCrop;
  if (targetPlantedAtByCrop) override.targetPlantedAtByCrop = targetPlantedAtByCrop;
  return override;
}

function applySeedPlanOverrides(seedPlan: PlanState, override: CompactSeedPlanOverride): PlanState {
  const plan = clonePlain(seedPlan);
  if (override.updatedAt !== undefined) plan.updatedAt = override.updatedAt;
  if (override.plantedAtByCrop) {
    const nextPlantedAt: Record<string, string> = {};
    for (const [cellKey, cropId] of Object.entries(plan.planting)) {
      const date = override.plantedAtByCrop[cropId];
      if (date !== undefined) nextPlantedAt[cellKey] = date;
    }
    plan.plantedAt = nextPlantedAt;
  }
  if (override.targetPlantedAtByCrop && plan.targets) {
    for (const [targetKey, byCrop] of Object.entries(override.targetPlantedAtByCrop)) {
      const target = plan.targets[targetKey];
      if (!target) continue;
      const nextPlantedAt: Record<string, string> = {};
      for (const [cellKey, cropId] of Object.entries(target.planting)) {
        const date = byCrop[cropId];
        if (date !== undefined) nextPlantedAt[cellKey] = date;
      }
      target.plantedAt = nextPlantedAt;
    }
  }
  return plan;
}

function matchSeedPlan(farmId: number, plan: PlanState): CompactSeedPlanRef | null {
  if (!SEED_FARM_IDS.has(farmId)) return null;
  const canonical = getCanonicalSeedPlans();
  const seedPlan = canonical.plans[farmId];
  if (!seedPlan) return null;
  const override = matchSeedPlanContent(plan, seedPlan);
  if (override) return { id: farmId, ...override };
  if (JSON.stringify(plan) === getCanonicalPlanJson(farmId)) return { id: farmId };
  return null;
}

function matchSiteAgainstBaseline(
  farmId: number,
  site: SitePlan,
  seedSite: SitePlan | undefined,
  legacy: boolean,
  source?: 'legacy',
): CompactSeedSiteRef | null {
  if (!seedSite) return null;
  if (
    site.farmId !== seedSite.farmId ||
    site.widthM !== seedSite.widthM ||
    site.heightM !== seedSite.heightM ||
    site.cellM !== seedSite.cellM ||
    site.environments.length !== seedSite.environments.length
  ) {
    return null;
  }
  const canonicalMeta = getCanonicalSiteEnvMeta(farmId, legacy);
  if (!canonicalMeta) return null;
  const envOverrides: CompactSeedPlanOverride[] = [];
  let hasEnvOverride = false;
  for (let i = 0; i < site.environments.length; i += 1) {
    const env = site.environments[i]!;
    const seedEnv = seedSite.environments[i]!;
    if (envMetaJson(env) !== canonicalMeta[i]) {
      if (JSON.stringify(site) === getCanonicalSiteJson(farmId, legacy)) {
        return source ? { id: farmId, source } : { id: farmId };
      }
      return null;
    }
    const planOverride = matchSeedPlanContent(env.plan, seedEnv.plan);
    if (!planOverride) {
      if (JSON.stringify(site) === getCanonicalSiteJson(farmId, legacy)) {
        return source ? { id: farmId, source } : { id: farmId };
      }
      return null;
    }
    if (Object.keys(planOverride).length > 0) hasEnvOverride = true;
    envOverrides.push(planOverride);
  }
  const ref: CompactSeedSiteRef = source ? { id: farmId, source } : { id: farmId };
  if (site.updatedAt !== seedSite.updatedAt) ref.updatedAt = site.updatedAt;
  if (hasEnvOverride) ref.environments = envOverrides;
  return ref;
}

function matchSeedSite(farmId: number, site: SitePlan): CompactSeedSiteRef | null {
  if (!SEED_FARM_IDS.has(farmId)) return null;
  const canonical = getCanonicalSeedSites();
  return (
    matchSiteAgainstBaseline(
      farmId,
      site,
      canonical.sites[farmId],
      false,
    ) ??
    matchSiteAgainstBaseline(
      farmId,
      site,
      getCanonicalLegacySites()[farmId],
      true,
      'legacy',
    )
  );
}

function applySeedSiteOverrides(seedSite: SitePlan, ref: CompactSeedSiteRef): SitePlan {
  const site = clonePlain(seedSite);
  if (ref.updatedAt !== undefined) site.updatedAt = ref.updatedAt;
  if (ref.environments) {
    for (let i = 0; i < Math.min(site.environments.length, ref.environments.length); i += 1) {
      const override = ref.environments[i];
      if (override && Object.keys(override).length > 0) {
        site.environments[i]!.plan = applySeedPlanOverrides(site.environments[i]!.plan, override);
      }
    }
  }
  return site;
}

function serializeStateForStorage(current: AppState): StoredAppState {
  const compactSites: Record<number, SitePlan> = {};
  const omittedSeedSites: CompactSeedSiteRef[] = [];
  for (const [key, site] of Object.entries(current.sites)) {
    const farmId = Number(key);
    const seedRef = matchSeedSite(farmId, site);
    if (seedRef) omittedSeedSites.push(seedRef);
    else compactSites[farmId] = site;
  }

  const compactPlans: Record<number, PlanState> = {};
  const omittedSeedPlans: CompactSeedPlanRef[] = [];
  const dedupedPlanIds: number[] = [];
  for (const [key, plan] of Object.entries(current.plans)) {
    const farmId = Number(key);
    const primaryEnv = current.version === 2 ? current.sites[farmId]?.environments[0] : undefined;
    if (primaryEnv) {
      const mirror = legacyPlanForEnvironment(primaryEnv);
      const diff = matchSeedPlanContent(plan, mirror);
      if (diff !== null && Object.keys(diff).length === 0) {
        dedupedPlanIds.push(farmId);
        continue;
      }
    }
    const seedRef = matchSeedPlan(farmId, plan);
    if (seedRef) omittedSeedPlans.push(seedRef);
    else compactPlans[farmId] = plan;
  }

  return {
    ...current,
    siteWeatherBiasByFarm: Object.keys(current.siteWeatherBiasByFarm).length ? current.siteWeatherBiasByFarm : undefined,
    plans: compactPlans,
    sites: compactSites,
    ...(omittedSeedPlans.length > 0 ? { omittedSeedPlans } : {}),
    ...(omittedSeedSites.length > 0 ? { omittedSeedSites } : {}),
    ...(dedupedPlanIds.length > 0 ? { dedupedPlanIds } : {}),
  };
}

function rehydrateCompactState(raw: Partial<StoredAppState>): Partial<AppState> {
  if (!raw.omittedSeedPlans && !raw.omittedSeedSites && !raw.dedupedPlanIds) {
    return raw;
  }
  const presentFarmIds = Array.isArray(raw.farms)
    ? new Set(raw.farms.map((farm) => farm.id))
    : null;
  const deletedSamples = new Set(
    Array.isArray(raw.deletedSampleFarmIds)
      ? raw.deletedSampleFarmIds.filter((id): id is number => Number.isInteger(id))
      : [],
  );
  const canRehydrateFarm = (farmId: number) =>
    !deletedSamples.has(farmId) && (presentFarmIds === null || presentFarmIds.has(farmId));

  const sites: Record<number, SitePlan> = { ...(raw.sites ?? {}) };
  if (Array.isArray(raw.omittedSeedSites) && raw.omittedSeedSites.length > 0) {
    const canonicalSites = getCanonicalSeedSites();
    for (const ref of raw.omittedSeedSites) {
      if (sites[ref.id] !== undefined || !canRehydrateFarm(ref.id)) continue;
      const seedSite = ref.source === 'legacy'
        ? getCanonicalLegacySites()[ref.id]
        : canonicalSites.sites[ref.id];
      if (seedSite) sites[ref.id] = applySeedSiteOverrides(seedSite, ref);
    }
  }

  const plans: Record<number, PlanState> = { ...(raw.plans ?? {}) };
  if (Array.isArray(raw.omittedSeedPlans) && raw.omittedSeedPlans.length > 0) {
    const canonicalPlans = getCanonicalSeedPlans().plans;
    for (const ref of raw.omittedSeedPlans) {
      if (plans[ref.id] !== undefined || !canRehydrateFarm(ref.id)) continue;
      const seedPlan = canonicalPlans[ref.id];
      if (seedPlan) plans[ref.id] = applySeedPlanOverrides(seedPlan, ref);
    }
  }

  if (Array.isArray(raw.dedupedPlanIds) && raw.dedupedPlanIds.length > 0) {
    for (const farmId of raw.dedupedPlanIds) {
      if (plans[farmId] !== undefined || !canRehydrateFarm(farmId)) continue;
      const primaryEnv = sites[farmId]?.environments[0];
      if (primaryEnv) plans[farmId] = legacyPlanForEnvironment(primaryEnv);
    }
  }

  const { omittedSeedPlans: _p, omittedSeedSites: _s, dedupedPlanIds: _d, ...rest } = raw;
  void _p;
  void _s;
  void _d;
  return {
    ...rest,
    plans,
    sites,
  };
}

function seedBaseState(): Omit<AppState, 'plans' | 'sites' | 'selectedEnvironmentIds'> {
  const farms = seedFarms.map((f) => ({
    ...f,
    elevationM: null,
    ...estimateFrostDates(f.lat),
  }));
  return {
    ...(ENV_RECORDS_ENABLED ? { version: 2 as const } : {}),
    sampleDataInitialized: true,
    demoSeedsVersion: DEMO_SEEDS_VERSION,
    deletedSampleFarmIds: [],
    siteWeatherBiasByFarm: {},
    farms,
    customCrops: [],
    cells: [...seedCells],
    sensors: [...seedSensors],
    readings: { ...seedReadings },
    simulations: [...seedSimulations],
    ndvi: { ...seedNdvi },
    alertReads: {},
    simRuns: [],
    counters: {
      farm: Math.max(0, ...farms.map((f) => f.id)) + 1,
      crop: 1000, // custom crops start above the static library range
      sensor: seedSensors.length + 1,
      reading: 100,
      sim: seedSimulations.length + 1,
    },
  };
}

function seedState(): AppState {
  const base = seedBaseState();
  const sites = ENV_RECORDS_ENABLED ? clonePlain(getCanonicalSeedSites().sites) : {};
  const selectedEnvironmentIds = ENV_RECORDS_ENABLED
    ? Object.fromEntries(Object.entries(sites).map(([farmId, site]) => [farmId, site.environments[0]!.id]))
    : {};
  return {
    ...base,
    plans: clonePlain(getCanonicalSeedPlans().plans),
    sites,
    selectedEnvironmentIds,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertStoredBlob(value: unknown): asserts value is Partial<StoredAppState> {
  if (!isRecord(value)) throw new Error('Stored app data must be a JSON object.');
  const arrayKeys = [
    'farms', 'customCrops', 'cells', 'sensors', 'simulations', 'simRuns', 'deletedSampleFarmIds',
    'omittedSeedPlans', 'omittedSeedSites', 'dedupedPlanIds',
  ] as const;
  for (const key of arrayKeys) {
    if (value[key] !== undefined && !Array.isArray(value[key])) {
      throw new Error(`Stored app data field "${key}" is invalid.`);
    }
  }
  const recordKeys = ['siteWeatherBiasByFarm', 'readings', 'ndvi', 'plans', 'sites', 'selectedEnvironmentIds', 'alertReads', 'counters'] as const;
  for (const key of recordKeys) {
    if (value[key] !== undefined && !isRecord(value[key])) {
      throw new Error(`Stored app data field "${key}" is invalid.`);
    }
  }
  if (isRecord(value.siteWeatherBiasByFarm)) {
    for (const [key, bias] of Object.entries(value.siteWeatherBiasByFarm)) {
      if (!isRecord(bias) || !Number.isInteger(bias.farmId) || String(bias.farmId) !== key
        || ![bias.deltaTMinC, bias.deltaTMaxC, bias.deltaRhPct, bias.windShelterFactor, bias.pairedDays].every(Number.isFinite)
        || Number(bias.windShelterFactor) < 0 || !Number.isInteger(bias.pairedDays) || Number(bias.pairedDays) < 0
        || typeof bias.updatedAt !== 'string' || !Number.isFinite(Date.parse(bias.updatedAt))
        || typeof bias.source !== 'string' || !['tempest', 'ecowitt', 'csv', 'manual'].includes(bias.source)) {
        throw new Error('Stored site weather calibration is invalid.');
      }
    }
  }
  if (Array.isArray(value.deletedSampleFarmIds) && value.deletedSampleFarmIds.some((id) => !Number.isInteger(id))) {
    throw new Error('Stored sample deletion markers are invalid.');
  }
  if (Array.isArray(value.dedupedPlanIds) && value.dedupedPlanIds.some((id) => !Number.isInteger(id))) {
    throw new Error('Stored deduped plan markers are invalid.');
  }
  if (Array.isArray(value.omittedSeedPlans) && value.omittedSeedPlans.some((ref) => !isRecord(ref) || !Number.isInteger(ref.id))) {
    throw new Error('Stored seed plan markers are invalid.');
  }
  if (
    Array.isArray(value.omittedSeedSites) &&
    value.omittedSeedSites.some((ref) => !isRecord(ref) || !Number.isInteger(ref.id) || (ref.source !== undefined && ref.source !== 'legacy'))
  ) {
    throw new Error('Stored seed site markers are invalid.');
  }
  if (isRecord(value.plans) && Object.values(value.plans).some((plan) => !isRecord(plan))) {
    throw new Error('Stored plan data is invalid.');
  }
  if (isRecord(value.sites) && Object.values(value.sites).some((site) => !isRecord(site) || !Array.isArray(site.environments))) {
    throw new Error('Stored site data is invalid.');
  }
}

function load(): AppState {
  if (typeof localStorage === 'undefined') return seedState();

  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return seedState();
    const rawParsed: unknown = JSON.parse(raw);
    assertStoredBlob(rawParsed);
    const rehydrated = rehydrateCompactState(rawParsed);
    const migrated = ENV_RECORDS_ENABLED
      ? migrateEnvironmentStore(rehydrated)
      : {
          ...rehydrated,
          sites: rehydrated.sites ?? {},
          selectedEnvironmentIds: rehydrated.selectedEnvironmentIds ?? {},
        };
    const parsed = { ...rehydrated, ...migrated } as AppState;
    const base = seedBaseState();
    const deletedSampleFarmIds = Array.isArray(parsed.deletedSampleFarmIds)
      ? parsed.deletedSampleFarmIds.filter((id): id is number => Number.isInteger(id))
      : [];
    const deletedSamples = new Set(deletedSampleFarmIds);
    const allV1SamplesDeleted = Array.from({ length: V1_DEMO_SEED_MAX_ID }, (_, idx) => idx + 1)
      .every((id) => deletedSamples.has(id));
    const storedDemoSeedsVersion = typeof parsed.demoSeedsVersion === 'number' && Number.isInteger(parsed.demoSeedsVersion)
      ? parsed.demoSeedsVersion
      : 0;
    const demoSeedMigrationPending = typeof parsed.demoSeedsVersion === 'number'
      && storedDemoSeedsVersion < DEMO_SEEDS_VERSION
      && !allV1SamplesDeleted;
    const seedMissingSamples = demoSeedMigrationPending ||
      (parsed.sampleDataInitialized !== true && storedDemoSeedsVersion < DEMO_SEEDS_VERSION && !allV1SamplesDeleted);
    const shouldSeedMissingFarm = (seedFarmId: number): boolean => {
      if (!seedMissingSamples) return false;
      // Existing v1 profiles (that still keep sample demos) receive newly introduced
      // v2 showcase demos (>9) without resurrecting any v1 sample farms (1..9) removed earlier.
      if (storedDemoSeedsVersion >= 1) return seedFarmId > V1_DEMO_SEED_MAX_ID;
      return true;
    };
    const seedFarmIds = new Set(base.farms.map((farm) => farm.id));
    const storedFarms = Array.isArray(parsed.farms) ? parsed.farms : [];
    const storedFarmById = new Map(storedFarms.map((farm) => [farm.id, farm]));

    // Legacy profiles without the marker receive any genuinely absent sample
    // records once. Existing sample rows always overlay their seed defaults;
    // subsequent deletions are represented by deletedSampleFarmIds.
    const farms = base.farms.flatMap((seedFarm) => {
      if (deletedSamples.has(seedFarm.id)) return [];
      const stored = storedFarmById.get(seedFarm.id);
      if (stored) return [{ ...seedFarm, ...stored }];
      return shouldSeedMissingFarm(seedFarm.id) ? [seedFarm] : [];
    });
    for (const stored of storedFarms) {
      if (!seedFarmIds.has(stored.id)) farms.push(stored);
    }

    const plans: Record<number, PlanState> = { ...(parsed.plans ?? {}) };
    const sites: Record<number, SitePlan> = { ...(parsed.sites ?? {}) };
    const selectedEnvironmentIds: Record<number, string> = { ...(parsed.selectedEnvironmentIds ?? {}) };
    for (const seedFarm of base.farms) {
      const id = seedFarm.id;
      if (deletedSamples.has(id) || !shouldSeedMissingFarm(id)) continue;
      if (plans[id] === undefined) {
        const seedPlan = getCanonicalSeedPlans().plans[id];
        if (seedPlan) plans[id] = clonePlain(seedPlan);
      }
      if (ENV_RECORDS_ENABLED && sites[id] === undefined) {
        const seedSite = getCanonicalSeedSites().sites[id];
        if (seedSite) {
          sites[id] = clonePlain(seedSite);
          if (selectedEnvironmentIds[id] === undefined && seedSite.environments[0]) {
            selectedEnvironmentIds[id] = seedSite.environments[0].id;
          }
        }
      }
    }
    for (const [key, site] of Object.entries(parsed.sites ?? {})) {
      if (parsed.selectedEnvironmentIds?.[Number(key)] === undefined) {
        delete selectedEnvironmentIds[Number(key)];
      }
      if (site.environments.length === 0) delete selectedEnvironmentIds[Number(key)];
    }
    for (const farmId of deletedSamples) {
      delete plans[farmId];
      delete sites[farmId];
      delete selectedEnvironmentIds[farmId];
    }

    // Forward-compat: merge over a fresh shape, while the sample-specific maps
    // above preserve stored plans and canonical v2 site records exactly.
    const merged: AppState = { ...base, ...parsed, plans, sites, selectedEnvironmentIds };
    merged.farms = farms;
    merged.plans = plans;
    merged.sites = sites;
    merged.selectedEnvironmentIds = selectedEnvironmentIds;
    merged.sampleDataInitialized = true;
    merged.demoSeedsVersion = Math.max(DEMO_SEEDS_VERSION, storedDemoSeedsVersion);
    merged.deletedSampleFarmIds = deletedSampleFarmIds;
    merged.siteWeatherBiasByFarm = parsed.siteWeatherBiasByFarm ?? {};
    for (const id of deletedSamples) delete merged.siteWeatherBiasByFarm[id];

    // Sim runs are additive user data (never seeded): keep the stored list
    // as-is; missing/corrupt key degrades to empty.
    merged.simRuns = indexedDbRunsAreAuthoritative() ? [] : (parsed.simRuns ?? base.simRuns)
      .filter((run) => !deletedSamples.has(run.farmId));

    if (deletedSamples.size > 0) {
      const deletedSensorIds = new Set(merged.sensors.filter((sensor) => deletedSamples.has(sensor.farmId)).map((sensor) => sensor.id));
      merged.cells = merged.cells.filter((cell) => !deletedSamples.has(cell.farmId));
      merged.sensors = merged.sensors.filter((sensor) => !deletedSamples.has(sensor.farmId));
      merged.simulations = merged.simulations.filter((simulation) => !deletedSamples.has(simulation.farmId));
      merged.readings = Object.fromEntries(Object.entries(merged.readings).filter(([id]) => !deletedSensorIds.has(Number(id))));
      for (const farmId of deletedSamples) delete merged.ndvi[farmId];
    }

    // Keep the farm-id counter ahead of every present farm so it can never
    // collide with the seed range or itself.
    const maxFarmId = merged.farms.reduce((m, f) => Math.max(m, f.id), 0);
    merged.counters.farm = Math.max(merged.counters.farm, maxFarmId + 1);
    if (seedMissingSamples) needsInitializationPersist = true;
    return ENV_RECORDS_ENABLED ? { ...merged, version: 2 } : merged;
  } catch (err) {
    // Quarantine is best-effort, but the original raw value remains untouched.
    let quarantineFailed = raw === null;
    try {
      if (raw !== null) localStorage.setItem(`${STORAGE_KEY}:corrupt`, raw);
    } catch {
      quarantineFailed = true;
    }
    storeRecovery = {
      message: err instanceof Error ? err.message : String(err),
      raw,
      quarantineFailed,
    };
    console.error('FarmFriend: stored data could not be loaded; original data was preserved.', err);
    return seedState();
  }
}

export const state: AppState = load();

export type SimRunStorageMode = 'indexeddb' | 'localstorage';

let simRunMigration: Promise<SimRunStorageMode> | null = null;

function sameRecord(a: RunRecord, b: RunRecord): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function migrateLegacySimRuns(): Promise<SimRunStorageMode> {
  assertStoreWritable();
  if (indexedDbRunsAreAuthoritative()) {
    state.simRuns = [];
    return 'indexeddb';
  }

  const migrationEnabled = TIMELINE_ENABLED || CAMPAIGN_ENABLED || TWIN_ENABLED;
  let existingRuns: RunRecord[];
  try {
    existingRuns = await getAllRecords<RunRecord>('runs');
  } catch (error) {
    if (!migrationEnabled) return 'localstorage';
    throw error;
  }
  if (!migrationEnabled && existingRuns.length === 0) return 'localstorage';

  assertStoreWritable();

  const legacyRuns = structuredClone(state.simRuns);

  const uniqueRuns = new Map<string, RunRecord>();
  for (const run of legacyRuns) {
    const existing = uniqueRuns.get(run.id);
    if (existing && !sameRecord(existing, run)) {
      const error = new Error(`Legacy sim runs contain conflicting records for ${run.id}.`);
      dispatchStorageFailed('IndexedDB legacy run migration', error);
      throw error;
    }
    uniqueRuns.set(run.id, run);
  }

  for (const run of uniqueRuns.values()) {
    assertStoreWritable();
    await putRecordIfAbsent('runs', run.id, run);
  }

  for (const [id, expected] of uniqueRuns) {
    const stored = await getRecord<RunRecord>('runs', id);
    if (!stored || !sameRecord(stored, expected)) {
      const error = new Error(`Could not verify migrated sim run ${id}; the local copy was kept.`);
      dispatchStorageFailed('IndexedDB legacy run migration', error);
      throw error;
    }
  }

  assertStoreWritable();
  try {
    localStorage.setItem(RUN_MIGRATION_KEY, '1');
  } catch (error) {
    dispatchStorageFailed('localStorage run-migration marker', error);
    throw error;
  }

  assertStoreWritable();
  state.simRuns = [];
  persist();
  persistNow();
  return 'indexeddb';
}

/** Select one durable run store, migrating before IndexedDB becomes authoritative. */
export function ensureLegacySimRunsMigrated(): Promise<SimRunStorageMode> {
  assertStoreWritable();
  simRunMigration ??= migrateLegacySimRuns();
  return simRunMigration;
}

let writeTimer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
let storageConflictMessage: string | null = null;

export interface StorePersistAck {
  revision: number;
  durableRevision: number;
}

const persistAcknowledgements = new Map<number, {
  resolve: (ack: StorePersistAck) => void;
  reject: (error: Error) => void;
}>();

export function getStoreSaveRevisions(): { requested: number; durable: number } {
  return { requested: saveRevision, durable: durableSaveRevision };
}

export function hasUnsavedStoreChanges(): boolean {
  return dirty || saveRevision > durableSaveRevision || editorHasPendingWork;
}

export function getCanonicalAppStateSnapshot(): AppState {
  return structuredClone(state);
}

export function serializeAppStateForStorage(snapshot: AppState = state): StoredAppState {
  return serializeStateForStorage(snapshot);
}

/** Validate, rehydrate, and idempotently migrate a parsed backup appState in memory. */
export function normalizeImportedAppState(rawValue: unknown): AppState {
  assertStoredBlob(rawValue);
  const rehydrated = rehydrateCompactState(rawValue);
  const migrated = ENV_RECORDS_ENABLED
    ? migrateEnvironmentStore(rehydrated)
    : {
        ...rehydrated,
        sites: rehydrated.sites ?? {},
        selectedEnvironmentIds: rehydrated.selectedEnvironmentIds ?? {},
      };
  const parsed = { ...rehydrated, ...migrated } as Partial<AppState>;
  const fresh = seedState();
  const deletedSampleFarmIds = Array.isArray(parsed.deletedSampleFarmIds)
    ? parsed.deletedSampleFarmIds.filter((id): id is number => Number.isInteger(id))
    : [];
  const farms = Array.isArray(parsed.farms) ? structuredClone(parsed.farms) : [];
  const maxFarmId = farms.reduce((m, f) => Math.max(m, f.id), 0);
  const counters = {
    ...fresh.counters,
    ...(parsed.counters ?? {}),
    farm: Math.max(parsed.counters?.farm ?? fresh.counters.farm, maxFarmId + 1),
  };
  const merged: AppState = {
    ...fresh,
    ...structuredClone(parsed),
    farms,
    customCrops: Array.isArray(parsed.customCrops) ? structuredClone(parsed.customCrops) : [],
    cells: Array.isArray(parsed.cells) ? structuredClone(parsed.cells) : [],
    sensors: Array.isArray(parsed.sensors) ? structuredClone(parsed.sensors) : [],
    readings: isRecord(parsed.readings) ? structuredClone(parsed.readings) : {},
    simulations: Array.isArray(parsed.simulations) ? structuredClone(parsed.simulations) : [],
    ndvi: isRecord(parsed.ndvi) ? structuredClone(parsed.ndvi) : {},
    plans: isRecord(parsed.plans) ? structuredClone(parsed.plans) : {},
    sites: isRecord(parsed.sites) ? structuredClone(parsed.sites) : {},
    selectedEnvironmentIds: isRecord(parsed.selectedEnvironmentIds) ? structuredClone(parsed.selectedEnvironmentIds) : {},
    alertReads: isRecord(parsed.alertReads) ? structuredClone(parsed.alertReads) : {},
    simRuns: Array.isArray(parsed.simRuns) ? structuredClone(parsed.simRuns) : [],
    siteWeatherBiasByFarm: isRecord(parsed.siteWeatherBiasByFarm) ? structuredClone(parsed.siteWeatherBiasByFarm) : {},
    sampleDataInitialized: true,
    demoSeedsVersion: typeof parsed.demoSeedsVersion === 'number' && Number.isInteger(parsed.demoSeedsVersion)
      ? Math.max(DEMO_SEEDS_VERSION, parsed.demoSeedsVersion)
      : DEMO_SEEDS_VERSION,
    deletedSampleFarmIds,
    counters,
  };
  return ENV_RECORDS_ENABLED ? { ...merged, version: 2 } : merged;
}

export function pauseStoreMutations(): void {
  restorePaused = true;
}

export function resumeStoreMutations(): void {
  restorePaused = false;
}

export function cancelPendingStorePersist(): void {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  dirty = false;
  rejectPersistAcknowledgements(new Error('Pending save cancelled by workspace restore.'));
}

export function applyRestoredAppState(next: AppState): void {
  cancelPendingStorePersist();
  storeRecovery = null;
  storageConflict = false;
  storageConflictMessage = null;
  simRunMigration = null;
  const cloned = structuredClone(next);
  for (const key of Object.keys(state) as Array<keyof AppState>) {
    if (!(key in cloned)) delete state[key];
  }
  Object.assign(state, cloned);
  saveRevision += 1;
  durableSaveRevision = saveRevision;
}

export function getStoreConflict(): string | null {
  return storageConflictMessage;
}

export function setEditorPendingWork(pending: boolean): void {
  editorHasPendingWork = pending;
  if (!pending && !dirty && !storageConflict && !storeRecovery && durableSaveRevision > 0) {
    dispatchStorageSaved(LOCAL_STORAGE_OPERATION, durableSaveRevision);
  }
}

export function registerStorageRetryHandler(handler: () => Promise<boolean | null>): () => void {
  retryHandler = handler;
  return () => {
    if (retryHandler === handler) retryHandler = null;
  };
}

export async function retryStorageWrite(): Promise<boolean> {
  if (storeRecovery || storageConflict) return false;
  if (retryHandler) {
    const handled = await retryHandler();
    if (handled !== null) return handled;
  }
  const saved = persistNow();
  if (saved && !retryHandler) setEditorPendingWork(false);
  return saved;
}

export function assertStoreWritable(): void {
  if (restorePaused) {
    throw new Error('Workspace backup or restore is currently in progress.');
  }
  if (storeRecovery) {
    const error = new Error('Stored FarmFriend data needs recovery before it can be edited. Download the original data and reload after recovery.');
    dispatchStorageFailed('stored data recovery', error);
    throw error;
  }
  if (storageConflict) {
    const error = new Error(storageConflictMessage ?? 'Another tab changed FarmFriend data. Preserve pending work in each tab, then reopen the app.');
    dispatchStorageFailed('localStorage conflict', error);
    throw error;
  }
}

function flush(): boolean {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (!dirty) return true; // nothing changed since the last committed write
  if (restorePaused) return false;
  if (storeRecovery || storageConflict) {
    rejectPersistAcknowledgements(new Error(storageConflictMessage
      ?? 'Stored FarmFriend data needs recovery before it can be saved.'));
    return false;
  }
  try {
    // ONE atomic setItem of ONE snapshot key — never clear+write or split
    // across keys: a partially-applied commit is how storage ends up
    // re-seeding over user data (dogfood CRIT-001 evidence).
    const payload = JSON.stringify(serializeStateForStorage(state));
    try {
      localStorage.setItem(STORAGE_KEY, payload);
    } catch (firstErr) {
      // Disposable API caches (weather/climate/soil/light/seasons/cmip6/simenv)
      // are refetchable; evict them once before surfacing a quota failure.
      if (clearApiCaches() > 0) {
        localStorage.setItem(STORAGE_KEY, payload);
      } else {
        throw firstErr;
      }
    }
    dirty = false;
    durableSaveRevision = saveRevision;
    resolvePersistAcknowledgements();
    if (!editorHasPendingWork) dispatchStorageSaved(LOCAL_STORAGE_OPERATION, durableSaveRevision);
    return true;
  } catch (err) {
    // Leave `dirty` set: a transient quota failure (e.g. a same-origin tab
    // momentarily filling storage) gets retried on the next flush.
    dispatchStorageFailed('localStorage persist', err);
    rejectPersistAcknowledgements(err instanceof Error ? err : new Error(String(err)));
    return false;
  }
}

function resolvePersistAcknowledgements(): void {
  for (const [revision, acknowledgement] of persistAcknowledgements) {
    if (revision > durableSaveRevision) continue;
    persistAcknowledgements.delete(revision);
    acknowledgement.resolve({ revision, durableRevision: durableSaveRevision });
  }
}

function rejectPersistAcknowledgements(error: Error): void {
  for (const [revision, acknowledgement] of persistAcknowledgements) {
    persistAcknowledgements.delete(revision);
    acknowledgement.reject(error);
  }
}

export function persist(): number {
  assertStoreWritable();
  saveRevision += 1;
  dirty = true;
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(flush, 500);
  return saveRevision;
}

export function persistNow(): boolean {
  if (storeRecovery || storageConflict) return false;
  return flush();
}

/** Resolve only after the debounced localStorage snapshot has committed atomically. */
export async function persistWithAck(): Promise<StorePersistAck> {
  const revision = persist();
  return new Promise<StorePersistAck>((resolve, reject) => {
    persistAcknowledgements.set(revision, { resolve, reject });
  });
}

function hasPendingRestoreMarker(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(RESTORE_MARKER_KEY) !== null;
  } catch {
    return false;
  }
}

if (needsInitializationPersist && !hasPendingRestoreMarker()) {
  try {
    persist();
    persistNow();
  } catch {
    // The loaded legacy blob remains intact; the next launch can retry migration.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY || event.newValue === event.oldValue) return;
    storageConflict = true;
    storageConflictMessage = 'FarmFriend data changed in another tab. Keep both tabs open, preserve any pending work, then reopen each tab. Changes are not merged.';
    dispatchStorageConflict(storageConflictMessage);
  });
}

// Flush pending writes when the tab is hidden or closing. pagehide/beforeunload
// cover actual document unloads, which visibilitychange alone misses.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistNow();
  });
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', persistNow);
  window.addEventListener('beforeunload', persistNow);
}
