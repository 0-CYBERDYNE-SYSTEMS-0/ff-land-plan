import { mkdirSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { seedCells, seedFarms, seedNdvi, seedPlans, seedReadings, seedSensors, seedSimulations } from '@/data/seed';
import { seedDemoSites } from '@/data/demoWorlds';
import type { AppState } from '@/lib/store';
import type { FarmCalibration } from '@/lib/sim/types';
import type { Observation, SeasonRecord } from '@/types';

export type ServerState = Omit<AppState, 'version' | 'sampleDataInitialized' | 'demoSeedsVersion' | 'deletedSampleFarmIds'> & {
  observations: Observation[];
  calibrations: FarmCalibration[];
  seasons: SeasonRecord[];
};

export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function check(condition: unknown, message = 'Invalid request', status = 400): asserts condition {
  if (!condition) throw new ApiError(status, message);
}

export function farmFor(state: ServerState, id: number) {
  const farm = state.farms.find(f => f.id === id);
  check(farm, 'Farm not found', 404);
  return farm;
}

export function environmentFor(state: ServerState, farmId: number, id: string) {
  const env = state.sites[farmId]?.environments.find(e => e.id === id);
  check(env, 'Environment not found', 404);
  return env;
}

function seed(): ServerState {
  const sites = seedDemoSites();
  return structuredClone({
    farms: seedFarms, plans: seedPlans, sites,
    selectedEnvironmentIds: Object.fromEntries(Object.values(sites).map(s => [s.farmId, s.environments[0]?.id])),
    cells: seedCells, ndvi: seedNdvi, sensors: seedSensors, readings: seedReadings, simulations: seedSimulations,
    siteWeatherBiasByFarm: {}, observations: [], calibrations: [], seasons: [], simRuns: [], customCrops: [], alertReads: {},
    counters: {
      farm: 1 + Math.max(0, ...seedFarms.map(f => f.id)), crop: 1000,
      sim: 1 + Math.max(0, ...seedSimulations.map(s => s.id)),
      sensor: 1 + Math.max(0, ...seedSensors.map(s => s.id)),
      reading: 1 + Math.max(99, ...Object.values(seedReadings).flat().map(r => r.id)),
    },
  });
}

export interface StoreOptions { dataDir?: string; inMemory?: boolean }

export function createStore(options: StoreOptions = {}) {
  const dir = options.dataDir || process.env.FF_SERVER_DATA_DIR || '.farmfriend-data';
  const file = join(dir, 'farmfriend.json');
  function persist(state: ServerState) {
    if (options.inMemory) return;
    const temp = file + '.' + randomUUID();
    try {
      writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
      renameSync(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  }

  if (!options.inMemory) mkdirSync(dir, { recursive: true, mode: 0o700 });
  let state: ServerState;
  if (!options.inMemory && existsSync(file)) {
    state = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(state.farms) || !state.counters || !state.sites) throw new Error('Invalid FarmFriend data file');
  } else {
    state = seed();
    persist(state);
  }
  return {
    get state() { return state; },
    // Synchronous copy-on-write. No other request sees a partial or failed write.
    write<T>(mutate: (draft: ServerState) => T): T {
      const draft = structuredClone(state);
      const result = mutate(draft);
      if (result instanceof Promise) throw new TypeError('Transactions must be synchronous');
      persist(draft);
      state = draft;
      return result;
    },
  };
}

export type FarmStore = ReturnType<typeof createStore>;
