import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDemoCells, buildDemoNdvi, buildDemoReadings, buildDemoSensors, buildDemoSimulations } from '@/data/demoTelemetryPack';
import { seedFarms } from '@/data/seed';
import { seedDemoSites } from '@/data/demoWorlds';
import type { Observation, SeasonRecord } from '@/types';
import type { RunRecord } from './sim/types';
import { observationUnits } from './observationCsv';

const anchor = Date.parse('2026-11-15T12:00:00Z');

describe('offline demo telemetry', () => {
  it('covers the catalog with linked sensors, bounded cells and unique hourly readings', () => {
    const sites = seedDemoSites();
    const sensors = buildDemoSensors(anchor);
    const readings = buildDemoReadings(sensors, anchor);
    const cells = buildDemoCells();
    const sims = buildDemoSimulations(anchor);
    const ndvi = buildDemoNdvi(new Date(anchor).toISOString());
    expect(seedFarms).toHaveLength(21);
    expect(sims.map(s => s.id)).toEqual(Array.from({ length: 83 }, (_, i) => i + 1));
    expect(sims[0]).toMatchObject({ id: 1, farmId: 1, name: 'Spring Baseline', scenarioType: 'baseline' });
    expect(sensors.slice(0, 3).map(s => s.name)).toEqual(['North Probe', 'Greenhouse Temp', 'Field A LoRa']);
    expect(sensors.map(s => s.id)).toEqual(sensors.map((_, i) => i + 1));
    const flat = Object.values(readings).flat();
    expect(new Set(flat.map(r => r.id)).size).toBe(flat.length);
    expect(flat.every(r => Number.isInteger(r.id) && Number.isFinite(r.value))).toBe(true);
    for (const { id } of seedFarms) {
      const grid = cells.filter(c => c.farmId === id);
      expect(grid).toHaveLength(128);
      expect(grid.every((c, i) => c.id === id * 1000 + i && c.x === i % 16 && c.y === Math.floor(i / 16)
        && [c.soilMoisture, c.nitrogenLevel].every(v => v >= 0 && v <= 100))).toBe(true);
      if (id <= 2) expect(grid.every((c, i) => c.cropId === (i % 3 ? null : i % 2 ? 2 : 1)
        && c.soilMoisture === 30 + (i * 7) % 40 && c.nitrogenLevel === 40 + (i * 11) % 50)).toBe(true);
      if (id > 2) {
        const crops = new Set(sites[id]!.environments.flatMap(e =>
          [e.plan, ...Object.values(e.plan.targets ?? {})].flatMap(layer => Object.values(layer.planting))));
        expect(grid.every(c => c.cropId === null || crops.has(c.cropId)), 'Farm ' + id).toBe(true);
      }
      const stations = sensors.filter(s => s.farmId === id);
      expect(stations.length).toBeGreaterThan(0);
      for (const s of stations) {
        expect(sites[id]!.environments.map(e => e.id)).toContain(s.environmentId);
        const age = (anchor - Date.parse(s.lastReadingAt!)) / 60000;
        expect(age >= 5 && age <= 45).toBe(true);
        const series = readings[s.id]!;
        const endMs = Date.parse(s.lastReadingAt!);
        expect(series).toHaveLength(24);
        expect(series.every((r, i) => r.sensorId === s.id && Date.parse(r.recordedAt) === endMs - (23 - i) * 3600000)).toBe(true);
        expect(series.at(-1)!.recordedAt).toBe(s.lastReadingAt);
        expect(series.at(-1)!.value).toBe(s.lastValue);
      }
      expect(sims.filter(s => s.farmId === id)).toHaveLength(id === 1 ? 3 : 4);
      if ([6, 103, 106].includes(id)) expect(ndvi[id]).toBeUndefined();
      else {
        expect(ndvi[id]!.ndviGrid).toHaveLength(128);
        expect(ndvi[id]!.ndviGrid.every(c => c.ndvi >= 0 && c.ndvi <= 1)).toBe(true);
      }
    }
    for (const sim of sims) {
      const result = JSON.parse(sim.results!);
      expect(result.summary).toBeTruthy();
      expect([result.yieldTonHa, result.waterUseMm, result.carbonKgHa, result.profitUsdHa, result.stressScore,
        sim.durationDays, sim.tempDeltaC, sim.precipMultiplier, sim.fertilizerBoost].every(Number.isFinite)).toBe(true);
    }
  });
});

describe('lazy sample history', () => {
  beforeEach(() => {
    vi.resetModules();
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
      key: (i: number) => [...data.keys()][i] ?? null,
      get length() { return data.size; },
    });
    vi.stubGlobal('indexedDB', new IDBFactory());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('does not hydrate under Vitest, on an unapproved Farm 1, or on deleted or unknown farms', async () => {
    const { ensureDemoHistoryHydrated } = await import('./demoHistoryHydration');
    const { state } = await import('./store');
    state.deletedSampleFarmIds.push(7);
    await ensureDemoHistoryHydrated(104);
    for (const id of [1, 7, 999]) await ensureDemoHistoryHydrated(id, { force: true });
    expect(await indexedDB.databases()).toEqual([]);
  });

  it('respects a restored workspace outside test mode', async () => {
    vi.stubEnv('VITEST', '');
    vi.stubEnv('MODE', 'production');
    const { markDemoHistoryRestored, ensureDemoHistoryHydrated, DEMO_HISTORY_HYDRATED_KEY } = await import('./demoHistoryHydration');
    markDemoHistoryRestored();
    expect(JSON.parse(localStorage.getItem(DEMO_HISTORY_HYDRATED_KEY)!).restored).toBe(true);
    await ensureDemoHistoryHydrated(104);
    expect(await indexedDB.databases()).toEqual([]);
    localStorage.removeItem(DEMO_HISTORY_HYDRATED_KEY);
    await ensureDemoHistoryHydrated(104);
    const { getAllRecords } = await import('./db');
    expect(await getAllRecords('runs')).toHaveLength(1);
  });

  it('isolates user records and leaves room for new runs at the cap', async () => {
    const { ensureDemoHistoryHydrated } = await import('./demoHistoryHydration');
    const { getAllRecords, putRecord } = await import('./db');
    const { state } = await import('./store');
    const envId = state.sites[7]!.environments[0]!.id;
    const prior = { farmId: 7, id: 'user', environmentId: envId };
    await putRecord('calibrations', envId, prior);
    await putRecord('observations', prior.id, prior);
    await putRecord('seasons', prior.id, prior);
    await Promise.all(Array.from({ length: 34 }, (_, i) => putRecord('runs', i, { ...prior, id: String(i) })));
    await ensureDemoHistoryHydrated(7, { force: true });
    for (const key of ['calibrations', 'observations', 'seasons'] as const) {
      expect(await getAllRecords(key)).toEqual([prior]);
    }
    await Promise.all([103, 104].map(id => ensureDemoHistoryHydrated(id, { force: true })));
    expect(await getAllRecords('runs')).toHaveLength(35);
    expect((await getAllRecords<Observation>('observations')).some(o => o.farmId === 104)).toBe(true);
  });

  it('does not install synthetic calibrations on active farms and isolates storage errors from reads', async () => {
    const { ensureDemoHistoryHydrated } = await import('./demoHistoryHydration');
    const { getAllRecords, putRecord } = await import('./db');
    const { state } = await import('./store');
    const envId = state.sites[8]!.environments[0]!.id;
    await putRecord('observations', 'user-obs', { farmId: 8, id: 'user-obs', environmentId: envId });
    await ensureDemoHistoryHydrated(8, { force: true });
    expect(await getAllRecords('calibrations')).toEqual([]);
    expect((await getAllRecords<RunRecord>('runs')).some(r => r.farmId === 8)).toBe(false);
    expect((await getAllRecords<SeasonRecord>('seasons')).some(s => s.farmId === 8)).toBe(false);

    // Active farm with a user-created run but no observations must not acquire synthetic observations
    await putRecord('runs', 'user-run-107', { farmId: 107, id: 'user-run-107' });
    await ensureDemoHistoryHydrated(107, { force: true });
    expect((await getAllRecords<Observation>('observations')).some(o => o.farmId === 107)).toBe(false);
    expect((await getAllRecords('calibrations')).some((c: any) => c.farmId === 107)).toBe(false);

    // Simulate interrupted hydration: demo run + partial synthetic observations exist, marker unset;
    // retry must complete all missing synthetic observations from the persisted demo run.
    await ensureDemoHistoryHydrated(104, { force: true });
    const fullObs = (await getAllRecords<Observation>('observations')).filter(o => o.farmId === 104);
    expect(fullObs.length).toBeGreaterThan(10);
    const { deleteRecord } = await import('./db');
    await deleteRecord('observations', fullObs[0]!.id);
    localStorage.removeItem('ff-pro:demo-history-hydrated:v1');
    await ensureDemoHistoryHydrated(104, { force: true });
    const resumedObs = (await getAllRecords<Observation>('observations')).filter(o => o.farmId === 104);
    expect(resumedObs).toHaveLength(fullObs.length);
    expect(await getAllRecords('calibrations')).toEqual([]);

    // Simulate localStorage quota failure on marker write — hydration must resolve cleanly without throwing
    const throwingStorage = {
      getItem: () => null,
      setItem: () => { throw new DOMException('QuotaExceededError', 'QuotaExceededError'); },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    };
    vi.stubGlobal('localStorage', throwingStorage);
    await expect(ensureDemoHistoryHydrated(9, { force: true })).resolves.toBeUndefined();
  });

  it('replays every seed farm offline when explicitly enabled', async () => {
    const { ensureDemoHistoryHydrated } = await import('./demoHistoryHydration');
    const { getAllRecords } = await import('./db');
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const farm of seedFarms) await ensureDemoHistoryHydrated(farm.id, { force: true, allowFarm1: true });
    expect(fetch).not.toHaveBeenCalled();
    const runs = await getAllRecords<RunRecord>('runs');
    expect(runs).toHaveLength(21);
    for (const { config, summary } of runs) {
      expect(Number.isFinite(summary.totalYieldKg)).toBe(true);
      const dates = [config.basePlan, ...Object.values(config.basePlan.targets ?? {})]
        .flatMap(layer => Object.values(layer.plantedAt ?? {}));
      expect(dates.every(d => d >= config.startDate && Date.parse(d) - Date.parse(config.startDate) <= 7 * 86400000)).toBe(true);
    }
  });

  it.each([7, 102, 103, 104, 110])('hydrates farm %i once, with a replayable season and 14 synthetic days', async farmId => {
    const { ensureDemoHistoryHydrated } = await import('./demoHistoryHydration');
    const { getAllRecords } = await import('./db');
    const { state } = await import('./store');
    const before = JSON.stringify(state.sites[farmId]);
    const hydrate = () => ensureDemoHistoryHydrated(farmId, { force: true });
    await Promise.all([hydrate(), hydrate()]);
    const runs = await getAllRecords<RunRecord>('runs');
    expect(runs).toHaveLength(1);
    const run = runs[0]!;
    expect(run).toMatchObject({ farmId, status: 'complete', config: { cropModelVersion: 'crop-model-v1' } });
    expect(run.config.modelInputs).toBeDefined();
    expect(run.summary.daysSimulated).toBe(run.config.dayCount);
    expect(run.summary.twinScorecards?.length).toBeGreaterThan(0);
    expect(run.envSeries.every(d => [d.tMinC, d.tMaxC, d.precipMm, d.etoMm, d.gddBase10C].every(Number.isFinite))).toBe(true);
    const obs = await getAllRecords<Observation>('observations');
    expect(new Set(obs.map(o => o.date))).toEqual(new Set(run.envSeries.slice(-14).map(d => d.date)));
    expect(obs.every(o => o.farmId === farmId && o.environmentId === run.config.environment!.id
      && o.evidenceOrigin === 'synthetic' && o.datasetId === 'farmfriend-demo-synthetic-v1'
      && o.source === 'sensor' && o.quality === 'ok' && o.unit === observationUnits(o.metric)[0] && Number.isFinite(o.value))).toBe(true);
    expect(run.observations).toHaveLength(obs.length);
    const seasons = await getAllRecords<SeasonRecord>('seasons');
    expect(seasons).toMatchObject([{ farmId, year: 2026, runIds: [run.id] }]);
    expect(await getAllRecords('calibrations')).toEqual([]);
    await hydrate();
    expect(await getAllRecords('runs')).toEqual(runs);
    expect(await getAllRecords('observations')).toEqual(obs);
    expect(await getAllRecords('seasons')).toEqual(seasons);
    expect(JSON.stringify(state.sites[farmId])).toBe(before);
  });
});
