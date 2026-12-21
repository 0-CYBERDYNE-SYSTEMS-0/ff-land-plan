import { archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { seedFarms } from '@/data/seed';
import type { Environment, Farm, Observation, SeasonRecord } from '@/types';
import { buildSeasonPreview, makeSeasonRecord } from './campaign';
import { getAllRecords, putRecordIfAbsent } from './db';
import { environmentSnapshot } from './environment-model';
import { CAMPAIGN_ENABLED, TIMELINE_ENABLED, TWIN_ENABLED } from './featureFlags';
import { climateEquipment, runAssetPhysicsSnapshot } from './localApi';
import { observationUnits } from './observationCsv';
import { createRun, simulateRun, stepDay } from './sim/engine';
import { etoProxyMm, isoDayNumber, isoFromDayNumber } from './sim/environment';
import { freezeRunModelInputs } from './sim/model-inputs';
import { canonicalizeObservations } from './sim/observations';
import { uniform01 } from './sim/rng';
import { collectRunPredictionPairs, computeTwinScorecards } from './sim/scorecard';
import { resolveSoilDefaults } from './sim/soil-water';
import type { DailyEnvironment, RunConfig, RunRecord } from './sim/types';
import { ensureLegacySimRunsMigrated, getStoreConflict, isStoreMutationsPaused, state, storeRecovery } from './store';

export const DEMO_HISTORY_HYDRATED_KEY = 'ff-pro:demo-history-hydrated:v1';
export const DEMO_SYNTHETIC_DATASET_ID = 'farmfriend-demo-synthetic-v1';
export const DEMO_RUN_ID_PREFIX = 'demo:2026:';
const ALL_CROPS = [...cropLibrary, ...extendedCropLibrary];
const createdAt = '2026-11-15T12:00:00.000Z';
const inFlight = new Map<number, Promise<void>>();
// Serialize the count-and-insert across different farms near the 35-run cap.
let queue = Promise.resolve();
type Options = { force?: boolean; allowFarm1?: boolean };
type Marker = { farms: number[]; restored?: true };

export function drainDemoHistoryHydration(): Promise<void> {
  return queue;
}

function marker(): Marker {
  const value = JSON.parse(localStorage.getItem(DEMO_HISTORY_HYDRATED_KEY) ?? '{"farms":[]}');
  if (!Array.isArray(value?.farms)) throw new Error('Invalid demo history marker');
  return value;
}

export function markDemoHistoryRestored(): void {
  try {
    localStorage.setItem(DEMO_HISTORY_HYDRATED_KEY, JSON.stringify({ farms: seedFarms.map(f => f.id), restored: true }));
  } catch {
    // Atomic suppression is already persisted via AppState.demoHistoryRestored; never fail post-commit.
  }
}

function eligible(id: number, options: Options) {
  if (isStoreMutationsPaused() || storeRecovery || getStoreConflict() || state.deletedSampleFarmIds.includes(id)) return false;
  if (!options.force && state.demoHistoryRestored === true) return false;
  if (!seedFarms.some(f => f.id === id) || !state.farms.some(f => f.id === id)) return false;
  if (id === 1 && !options.allowFarm1 && import.meta.env.MODE !== 'demo'
    && !(typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ffdemo') === '1')) return false;
  const saved = marker();
  return options.force || (!saved.restored && !saved.farms.includes(id));
}

// Daily mean air temperature, RH and light integral in the monitored space.
// Outdoor observations follow the same weather front as the model forcing.
const climateMeans: Record<number, [number, number, number]> = {
  5: [21.9, 67, 14.8], 6: [17, 92, 1.2], 7: [20, 70, 18], 8: [19, 68, 26],
  9: [21, 67, 16], 102: [22.8, 56, 32], 103: [29, 76, 4.8], 104: [24, 72, 19],
  106: [16.4, 94, 1.1], 107: [21, 73, 15], 108: [14, 72, 13],
  111: [22, 68, 8], 112: [20, 63, 15],
};

function weather(farm: Farm, first: number, index: number): DailyEnvironment {
  const day = first + index;
  const seasonal = Math.cos((day - isoDayNumber('2026-07-18')) * Math.PI * 2 / 365);
  const front = Math.sin(index * 0.57) + uniform01(farm.id, index, 'front') - 0.5;
  const wet = uniform01(farm.id, index, 'rain') < (farm.id === 104 ? 0.06 : 0.22);
  const mean = 33 - Math.abs(farm.lat) * 0.54 + 10 * seasonal + front * 2 - (wet ? 2 : 0);
  const range = wet ? 3.4 : 6.7;
  return {
    date: isoFromDayNumber(day), tMinC: mean - range, tMaxC: mean + range,
    precipMm: wet ? 2 + 9 * uniform01(farm.id, index, 'amount') : 0,
    etoMm: etoProxyMm(mean - range, mean + range), gddBase10C: Math.max(0, mean - 10),
    rhMeanPct: (wet ? 79 : 57) - front * 4, dliNaturalMol: (26 + 13 * seasonal) * (wet ? 0.52 : 1),
    provenance: { tMinC: 'model-estimate', tMaxC: 'model-estimate', precipMm: 'model-estimate',
      etoMm: 'model-estimate', dliNaturalMol: 'model-estimate' },
  };
}

type PredictedDay = {
  date: string;
  airTempC: number;
  rhPct: number;
  dliMol: number;
  co2Ppm?: number;
  precipMm: number;
  soilMoistureFrac?: number;
  enclosed: boolean;
};

function history(
  farmId: number,
  environmentId: string,
  days: DailyEnvironment[],
  predicted?: PredictedDay[],
): Observation[] {
  const rows: Observation[] = [];
  const tail = days.slice(-14);
  for (const [i, day] of tail.entries()) {
    const add = (metric: Observation['metric'], value: number) => rows.push({
      id: `sample:${farmId}:${day.date}:${metric}`, farmId, environmentId, date: day.date,
      metric, unit: observationUnits(metric)[0]!, value: Number(value.toFixed(2)),
      evidenceOrigin: 'synthetic', datasetId: DEMO_SYNTHETIC_DATASET_ID, source: 'sensor', quality: 'ok',
    });
    const pred = predicted?.[i];
    const [fallbackTemp, fallbackRh, fallbackDli] = climateMeans[farmId]
      ?? [(day.tMinC + day.tMaxC) / 2, day.rhMeanPct!, day.dliNaturalMol!];
    const temp = pred ? pred.airTempC : fallbackTemp;
    const rh = pred ? pred.rhPct : fallbackRh;
    const dli = pred ? pred.dliMol : fallbackDli;
    const isEnclosed = pred ? pred.enclosed : Boolean(climateMeans[farmId]);
    const drift = Math.sin(i * 0.8 + farmId * 0.63);
    const scale = 0.78 + ((farmId * 7) % 5) * 0.13;
    const air = temp + (drift * 0.44 + 0.07) * scale;
    const humidity = Math.min(99, Math.max(12, rh - (drift * 1.85 + 0.2) * scale));
    add('airTempC', air);
    add('rhPct', humidity);
    if (isEnclosed) {
      add('vpdKPa', 0.6108 * Math.exp(17.27 * air / (air + 237.3)) * (1 - humidity / 100));
      if (farmId === 103 || pred?.co2Ppm !== undefined) {
        const baseCo2 = pred?.co2Ppm ?? 510;
        add('co2Ppm', Math.max(360, baseCo2 + (22 * Math.sin(i * 0.65 + farmId * 0.4) - 5 * drift) * scale));
      }
    } else {
      const bank = farmId === 105;
      const baseMoisture = pred?.soilMoistureFrac ?? ((bank ? 0.62 : 0.45) + day.precipMm * 0.012);
      add('soilMoistureFrac', Math.min(0.98, Math.max(0.05, baseMoisture + (drift * 0.032 - 0.006) * scale)));
      add('soilTempC', temp - 1.5 + drift * scale);
    }
    add('dliMol', Math.max(0.2, dli * (1 + 0.052 * drift * scale)));
    if (!isEnclosed || farmId === 107) add('precipMm', pred ? pred.precipMm : day.precipMm);
  }
  return canonicalizeObservations(rows);
}

// Each history is a sentinel plot, not a whole-farm yield projection. Keep
// the original cell coordinates and a representative of each planted crop.
// A bounded plot keeps three v1 passes (simulation, scoring, campaign) cheap.
function trialPlot(world: Environment): Environment {
  const targets = Object.values(world.plan.targets ?? {});
  const count = targets.reduce((n, t) => n + Object.keys(t.planting).length, Object.keys(world.plan.planting).length);
  if (count <= 28) return { ...world, plan: { ...world.plan, updatedAt: createdAt } };
  const plan: Environment['plan'] = { ...world.plan, updatedAt: createdAt, planting: {}, targets: {}, plantedAt: {} };
  const seen = new Set<number>();
  const levels = new Set<string>();
  const sample = (planting: Record<string, number>) => {
    const selected: Record<string, number> = {};
    for (const [key, crop] of Object.entries(planting)) {
      if (seen.has(crop)) continue;
      seen.add(crop);
      selected[key] = crop;
    }
    return selected;
  };
  plan.planting = sample(world.plan.planting);
  for (const [key, target] of Object.entries(world.plan.targets ?? {})) {
    const planting = sample(target.planting);
    if (!Object.keys(planting).length) continue;
    plan.targets![key] = { ...target, planting, plantedAt: {} };
    levels.add(target.levelId);
  }
  // Exclude unused paths and empty beds from large field trials. Retain
  // irrigation and all other physical assets used by the equipment solver.
  if (world.plan.surface === 'outdoor' || !world.plan.surface) {
    plan.ground = {};
    for (const key of Object.keys(world.plan.ground)) {
      const slug = world.plan.ground[key]!;
      if (!plan.planting[key] && (slug.startsWith('path-') || slug === 'fence'
        || slug === 'raised-bed' || slug === 'inground-bed')) continue;
      plan.ground[key] = slug;
    }
  }
  const layout = world.layout && {
    ...world.layout,
    growingSpaces: world.layout.growingSpaces.filter(space => space.levels.some(level => levels.has(level.id))),
  };
  const instances = world.instances?.filter(i => i.mount.kind !== 'growing-level' || levels.has(i.mount.levelId));
  return { ...world, plan, layout, instances };
}

function buildRun(
  farm: Farm,
  world: Environment,
  envSeries: DailyEnvironment[],
  includeObservations: boolean,
): { run: RunRecord; observations: Observation[] } {
  const env = trialPlot(world);
  const basePlan = structuredClone(env.plan);
  let offset = 0;
  for (const layer of [basePlan, ...Object.values(basePlan.targets ?? {})]) {
    layer.plantedAt = Object.fromEntries(Object.keys(layer.planting).map(key => [key, envSeries[offset++ % 6]!.date]));
  }
  const assetPhysics = runAssetPhysicsSnapshot(env, basePlan);
  const enclosed = archetypes[env.archetype].kind !== 'open';
  const config: RunConfig = {
    farmId: farm.id, basePlan, environment: environmentSnapshot(env), assetPhysics,
    cropModelVersion: 'crop-model-v1', startDate: envSeries[0]!.date, dayCount: envSeries.length,
    seed: farm.id, scenario: 'baseline', tempDeltaC: 0, precipMultiplier: 1, interventions: [],
    lat: farm.lat, lng: farm.lng,
    autoIrrigate: enclosed || Object.values(basePlan.ground).includes('irrigation-line') ? 'smart' : 'off',
    ...(enclosed ? {
      climateModel: 'environment-v1', climateEquipment: climateEquipment(assetPhysics.room),
      climateTargetEquipment: Object.fromEntries(Object.entries(assetPhysics.targets).map(([k, terms]) => [k, climateEquipment(terms!)])),
    } : {}),
  };
  const ctx = { crops: ALL_CROPS, soil: resolveSoilDefaults(null, farm.soilType) };
  config.modelInputs = freezeRunModelInputs(config, ctx);

  let observations: Observation[] = [];
  if (includeObservations) {
    let sim = createRun(config, ctx);
    const predicted: PredictedDay[] = [];
    const obsStart = Math.max(0, envSeries.length - 14);
    for (let i = 0; i < envSeries.length; i += 1) {
      const before = sim;
      const step = stepDay(before, envSeries[i]!, config, ctx);
      sim = step.state;
      if (i >= obsStart) {
        const eff = step.effectiveEnv;
        const floorCells = Object.entries(before.cells)
          .filter(([k]) => !k.includes('|'))
          .map(([, c]) => c.moistureFrac);
        const soilMoistureFrac = floorCells.length
          ? floorCells.reduce((a, b) => a + b, 0) / floorCells.length
          : undefined;
        predicted.push({
          date: eff.date,
          airTempC: (eff.tMinC + eff.tMaxC) / 2,
          rhPct: eff.climate?.rhPct ?? eff.rhMeanPct ?? 60,
          dliMol: eff.climate?.dliMol ?? eff.dliNaturalMol ?? 16,
          co2Ppm: eff.climate?.co2Ppm,
          precipMm: eff.precipMm,
          soilMoistureFrac,
          enclosed,
        });
      }
    }
    observations = history(farm.id, env.id, envSeries, predicted);
  }

  const { summary } = simulateRun(config, envSeries, ctx, observations);
  const run: RunRecord = {
    id: `${DEMO_RUN_ID_PREFIX}${farm.id}`, farmId: farm.id, label: `${env.label} · synthetic trial plot`,
    createdAt, config, envSeries, summary, status: 'complete',
  };
  if (observations.length) {
    run.observations = observations;
    summary.twinScorecards = computeTwinScorecards(collectRunPredictionPairs(run, ctx), envSeries.at(-1)!.date, config.dayCount);
  }
  return { run, observations };
}

async function hydrate(farmId: number, options: Options) {
  if (!eligible(farmId, options)) return;
  if (await ensureLegacySimRunsMigrated() !== 'indexeddb') return;
  const farm = state.farms.find(f => f.id === farmId);
  const worlds = state.sites[farmId]?.environments;
  // The garage is a host, so replay its planted tenant.
  const env = worlds?.find(e => farmId === 102 && e.id === 'demo:v5:102:tent') ?? worlds?.[0];
  if (!farm || !env) return;
  const [runs, existing, seasons] = await Promise.all([
    getAllRecords<RunRecord>('runs'),
    TWIN_ENABLED ? getAllRecords<Observation>('observations') : [],
    CAMPAIGN_ENABLED ? getAllRecords<SeasonRecord>('seasons') : [],
  ]);
  if (!eligible(farmId, options)) return;
  const belongs = (row: { farmId: number }) => row.farmId === farmId;
  const demoRunId = `${DEMO_RUN_ID_PREFIX}${farmId}`;
  const existingDemoRun = runs.find(r => r.id === demoRunId && belongs(r));
  const hasUserRuns = runs.some(r => belongs(r) && r.id !== demoRunId);
  const hasUserObs = existing.some(o => belongs(o) && o.datasetId !== DEMO_SYNTHETIC_DATASET_ID);
  const hasUserHistory = hasUserRuns || hasUserObs;
  const addRun = TIMELINE_ENABLED && runs.length < 35 && !hasUserHistory && !existingDemoRun;
  const addObs = TWIN_ENABLED && !hasUserHistory;
  const startIso = farmId === 108 ? '2026-02-01' : farmId === 104 ? '2026-03-01' : '2026-05-08';
  const first = isoDayNumber(startIso);
  const days = Array.from({ length: 95 }, (_, i) => weather(farm, first, i));
  const built = addRun ? buildRun(farm, env, days, TWIN_ENABLED) : undefined;
  const run = built?.run ?? existingDemoRun;
  const observations = built?.observations
    ?? existingDemoRun?.observations
    ?? (TWIN_ENABLED ? history(farmId, env.id, days) : []);
  if (run && addRun && !await putRecordIfAbsent('runs', run.id, run)) return;
  if (!eligible(farmId, options)) return;
  if (addObs && observations.length) {
    await Promise.all(observations.map(o => putRecordIfAbsent('observations', o.id, o)));
  }
  if (!eligible(farmId, options)) return;
  if (CAMPAIGN_ENABLED && run && !hasUserHistory && !seasons.some(belongs)) {
    let season: SeasonRecord | undefined;
    try {
      season = makeSeasonRecord({
        farmId, year: 2026, label: '2026 · synthetic trial plot', startDate: run.config.startDate,
        endDate: run.envSeries.at(-1)!.date, updatedAt: createdAt,
      }, buildSeasonPreview([run]));
    } catch (error) {
      // A water-only run still has a valid climate replay and Twin history.
      const plan = run.config.basePlan;
      if (Object.keys(plan.planting).length || Object.values(plan.targets ?? {}).some(t => Object.keys(t.planting).length)) throw error;
    }
    if (season && eligible(farmId, options)) await putRecordIfAbsent('seasons', season.id, season);
  }
  try {
    const saved = marker();
    if (!saved.farms.includes(farmId)) {
      saved.farms.push(farmId);
      localStorage.setItem(DEMO_HISTORY_HYDRATED_KEY, JSON.stringify(saved));
    }
  } catch {
    // Quota or privacy-mode storage errors must not block normal reads; IDB writes remain idempotent.
  }
}

export async function ensureDemoHistoryHydrated(farmId: number, options: Options = {}): Promise<void> {
  if (!options.force && (import.meta.env.VITEST || import.meta.env.MODE === 'test')) return;
  // Storage getters may throw in privacy mode. Fail closed on unreadable
  // markers so a restored workspace never acquires new sample records.
  try {
    if (typeof indexedDB === 'undefined' || typeof localStorage === 'undefined') return;
    if (!eligible(farmId, options)) return;
  } catch {
    return;
  }
  const pending = inFlight.get(farmId);
  if (pending) return pending;
  const task = queue
    .then(() => hydrate(farmId, options))
    .catch(() => undefined)
    .finally(() => inFlight.delete(farmId));
  queue = task;
  inFlight.set(farmId, task);
  return task;
}
