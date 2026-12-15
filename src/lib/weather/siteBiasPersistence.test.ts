import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildEnvSeries, etoProxyMm } from '../sim/environment';

vi.mock('@/lib/climate', () => ({ fetchClimateNormals: async () => null }));
vi.mock('@/lib/soil', () => ({ fetchSoilProfile: async () => null }));

const bias = { deltaTMinC: 1, deltaTMaxC: 3, deltaRhPct: 5, windShelterFactor: 0.5 };
const date = '2099-06-01';
const stored = () => JSON.parse(localStorage.getItem('ff-pro:v1')!);

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_FF_TWIN', 'true');
  vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
  vi.stubGlobal('indexedDB', new IDBFactory());
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('round trips calibration, rejects invalid fields and omits the empty map after clear or farm deletion', async () => {
  const { localApi } = await import('../localApi');
  expect(await localApi.getSiteWeatherBias(1)).toBeNull();
  for (const patch of [{ windShelterFactor: -1 }, { deltaTMinC: NaN }, { pairedDays: Infinity }]) {
    await expect(localApi.saveSiteWeatherBias(1, { ...bias, ...patch })).rejects.toThrow();
  }
  const saved = await localApi.saveSiteWeatherBias(1, { ...bias, pairedDays: 2, source: 'csv' });
  expect(stored().siteWeatherBiasByFarm[1]).toEqual(saved);
  vi.resetModules();
  const api = (await import('../localApi')).localApi;
  expect(await api.getSiteWeatherBias(1)).toEqual(saved);
  await api.deleteSiteWeatherBias(1);
  expect(await api.getSiteWeatherBias(1)).toBeNull();
  expect(stored()).not.toHaveProperty('siteWeatherBiasByFarm');
  await api.saveSiteWeatherBias(1, bias);
  await api.deleteFarm(1);
  expect(stored()).not.toHaveProperty('siteWeatherBiasByFarm');
});

it('restores the prior calibration if persistence fails', async () => {
  const store = await import('../store');
  const { localApi } = await import('../localApi');
  const saved = await localApi.saveSiteWeatherBias(1, bias);
  vi.spyOn(store, 'persistWithAck').mockRejectedValue(new Error('quota'));
  await expect(localApi.deleteSiteWeatherBias(1)).rejects.toThrow('quota');
  await expect(localApi.saveSiteWeatherBias(1, { ...bias, deltaRhPct: 10 })).rejects.toThrow('quota');
  expect(await localApi.getSiteWeatherBias(1)).toEqual(saved);
});

it('applies calibration before scenario perturbations and refreshes estimated ET and GDD', async () => {
  const opts = { lat: 40, lng: -80, climateNormals: null, tempDeltaC: 0, precipMultiplier: 1 };
  const [base] = await buildEnvSeries(date, 1, opts);
  const neutral = { deltaTMinC: 0, deltaTMaxC: 0, deltaRhPct: 0, windShelterFactor: 1 };
  expect(await buildEnvSeries(date, 1, { ...opts, siteBias: neutral })).toEqual([base]);
  const [day] = await buildEnvSeries(date, 1, { ...opts, siteBias: bias, tempDeltaC: 2 });
  expect(day.raw?.tMinC).toBe(base.tMinC);
  expect(day.tMinC).toBeCloseTo(base.tMinC + 3);
  expect(day.tMaxC).toBeCloseTo(base.tMaxC + 5);
  expect(day.etoMm).toBeCloseTo(etoProxyMm(day.tMinC, day.tMaxC), 1);
  expect(day.gddBase10C).toBeCloseTo(base.gddBase10C + 4);
});

it('freezes only matching readings and site bias, scores replay and honors opt-out', async () => {
  const { localApi } = await import('../localApi');
  const environmentId = (await localApi.getSitePlan(1))!.environments[0].id;
  const input = { farmId: 1, environmentId, startDate: date, dayCount: 2 };
  const reading = { farmId: 1, environmentId, date, metric: 'soilMoistureFrac', value: 0.1, unit: 'fraction', source: 'manual' } as const;
  await localApi.addObservation({ ...reading, date: '2099-06-03' });
  await localApi.addObservation({ ...reading, environmentId: undefined });
  const baseline = await localApi.createSimRun(input);
  expect(baseline.observations).toBeUndefined();
  expect(baseline.summary.twinScorecards).toBeUndefined();
  expect(baseline.config.siteWeatherBias).toBeUndefined();
  await localApi.saveSiteWeatherBias(1, bias);
  const saved = await localApi.addObservation(reading);
  const run = await localApi.createSimRun(input);
  expect(run.config.siteWeatherBias).toEqual(bias);
  expect(run.envSeries[0].tMinC).toBeCloseTo(baseline.envSeries[0].tMinC + 1);
  expect(run.observations).toEqual([saved]);
  expect(run.summary.twinScorecards).toMatchObject([{ metric: reading.metric, n: 1 }]);
  const off = await localApi.createSimRun({ ...input, assimilateObservations: false });
  expect(off.observations).toBeUndefined();
  expect(off.summary.twinScorecards).toBeUndefined();
  await localApi.deleteObservation(saved.id);
  await localApi.deleteSiteWeatherBias(1);
  expect((await localApi.listSimRuns(1)).find(r => r.id === run.id)).toMatchObject({ observations: [saved], config: { siteWeatherBias: bias } });
});

it('rejects a calibration source that only coerces to a valid string', async () => {
  const raw = JSON.stringify({ siteWeatherBiasByFarm: {
    1: { ...bias, farmId: 1, updatedAt: date, pairedDays: 1, source: ['manual'] },
  } });
  localStorage.setItem('ff-pro:v1', raw);
  const { storeRecovery } = await import('../store');
  expect(storeRecovery).toMatchObject({ raw });
});

it('keeps absent humidity and wind fields omitted on calibrated archive days', async () => {
  const past = '2020-01-01';
  vi.stubGlobal('fetch', async () => Response.json({ daily: {
    time: [past], temperature_2m_min: [10], temperature_2m_max: [20], precipitation_sum: [0],
  } }));
  const [adjusted] = await buildEnvSeries(past, 1, {
    lat: 40, lng: -80, climateNormals: null, tempDeltaC: 0, precipMultiplier: 1, siteBias: bias,
  });
  expect(adjusted.tMinC).toBe(11);
  expect(adjusted).not.toHaveProperty('rhMeanPct');
  expect(adjusted).not.toHaveProperty('windSpeedMaxKmh');
});
