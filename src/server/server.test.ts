import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createRestApi } from '@/lib/restApi';
import { createFarmFriendServer } from './app';
import { fetchSentinel2Ndvi, startNdviScheduler } from './ndvi';

const date = '2099-06-01';
const token = 'fixture-webhook';
const key = 'fixture-commercial';
const bias = { deltaTMinC: 1, deltaTMaxC: 3, deltaRhPct: 4, windShelterFactor: 0.8 };
const times = [date + 'T10:00', date + 'T11:00'];
const weather = {
  current: { time: times[1], temperature_2m: 16, apparent_temperature: 18, relative_humidity_2m: 51,
    wind_speed_10m: 20, precipitation: 3, cloud_cover: 90, weather_code: 95, wind_gusts_10m: 43 },
  hourly: { time: times, temperature_2m: [15, 16], relative_humidity_2m: [50, 51],
    soil_temperature_0cm: [13, 14], soil_moisture_0_to_1cm: [0.22, 0.23], uv_index: [2, 3],
    vapour_pressure_deficit: [1, 2], visibility: [400, 500] },
  daily: { time: ['2099-05-31', date], temperature_2m_max: [18, 20], temperature_2m_min: [5, -3],
    precipitation_sum: [0, 5], weather_code: [0, 95], wind_speed_10m_max: [5, 85] },
  minutely_15: { time: [times[1]], precipitation: [1], rain: [1], snowfall: [0], weather_code: [95], wind_speed_10m: [20] },
};

const upstream = vi.fn(async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
  const url = new URL(String(input));
  if (url.hostname === 'nws.test') {
    expect(new Headers(init?.headers).get('User-Agent')).toContain('FarmFriend');
    return Response.json({ features: ['Moderate', 'Severe'].map(severity => ({ id: severity, properties: { event: 'Wind', severity } })) });
  }
  return Response.json(weather);
});
let dir: string;
let app: ReturnType<typeof createFarmFriendServer>;
let api: ReturnType<typeof createRestApi>;
let base: string;

async function boot(ttlMs = 900_000) {
  app = createFarmFriendServer({ dataDir: dir, webhookToken: token, fetchImpl: upstream,
    openMeteoBaseUrl: 'https://weather.test/forecast', openMeteoApiKey: key,
    nwsBaseUrl: 'https://nws.test', corsOrigin: 'https://farm.test', ttlMs });
  base = await app.listen(0);
  api = createRestApi(base);
}

beforeEach(async () => {
  upstream.mockClear();
  dir = mkdtempSync(join(tmpdir(), 'farmfriend-'));
  await boot();
});

afterEach(async () => {
  try {
    if (app.server.listening) await app.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it('serves health, CORS and bounded JSON errors', async () => {
  const res = await fetch(base + '/health');
  expect(await res.json()).toEqual({ ok: true });
  expect(res.headers.get('access-control-allow-origin')).toBe('https://farm.test');
  expect((await fetch(base + '/farms', { method: 'OPTIONS' })).status).toBe(204);
  for (const body of ['{', '{}']) {
    const bad = await fetch(base + '/farms', { method: 'POST', body });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toHaveProperty('error');
  }
  const tooLarge = await fetch(base + '/farms', { method: 'POST', body: 'x'.repeat(2 ** 21 + 1) });
  expect(tooLarge.status).toBe(413);
  expect(await tooLarge.json()).toHaveProperty('error');
  expect((await fetch(base + '/missing')).status).toBe(404);
  upstream.mockRejectedValueOnce(new Error(key));
  const error = await fetch(base + '/farms/1/weather');
  expect(error.status).toBe(500);
  expect(await error.text()).not.toContain(key);
});

it('persists farm, plan, environment and selection edits across restarts and deletes cleanly', async () => {
  expect((await api.listFarms()).length).toBeGreaterThanOrEqual(9);
  const farm = await api.createFarm({ ...await api.getFarm(1), name: 'West', locationLabel: '  Portland, Oregon  ' });
  const id = farm.id;
  expect(farm.locationLabel).toBe('Portland, Oregon');
  await api.updateFarm(id, { name: 'East', locationLabel: 'Bend, Oregon' });
  expect((await fetch(base + '/farms/' + id, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locationLabel: 42 }),
  })).status).toBe(400);
  expect(await api.getPlan(id)).toBeNull();
  const env = await api.createEnvironment(id, { archetype: 'open-field', widthM: 4, heightM: 3 });
  await api.saveEnvironment({ ...env, label: 'Edited' });
  const site = (await api.getSitePlan(id))!;
  expect(site.environments[0].label).toBe('Edited');
  await api.saveSitePlan(site);
  const plan = (await api.getPlan(id))!;
  await api.savePlan({ ...plan, ground: { '1,1': 'mulch' } });
  const explicit = (await api.getPlan(id, env.id))!;
  expect(explicit.ground['1,1']).toBe('mulch');
  await api.savePlan({ ...explicit, planting: { '1,1': 1 } }, env.id);
  const copy = await api.duplicateEnvironment(id, env.id);
  expect(copy.plan.planting['1,1']).toBe(1);
  expect(await api.getPlan(id)).toBeNull();
  await expect(api.savePlan(plan)).rejects.toThrow('409');
  await api.setSelectedEnvironmentId(id, env.id);
  await app.close();
  await boot();
  expect((await api.getFarm(id)).name).toBe('East');
  expect((await api.getFarm(id)).locationLabel).toBe('Bend, Oregon');
  expect(await api.getSelectedEnvironmentId(id)).toBe(env.id);
  expect(await api.getEnvironment(id, copy.id)).toEqual(copy);
  await api.deleteEnvironment(id, copy.id);
  expect(await api.getEnvironment(id, copy.id)).toBeNull();
  await api.deleteFarm(id);
  await expect(api.getFarm(id)).rejects.toThrow('404');
});

it('maps live, hourly, daily and nowcast records once, caches NWS and persists alert reads', async () => {
  const [live, forecast, history] = await Promise.all([api.getWeather(1), api.getForecast(1), api.getWeatherHistory(1)]);
  expect(live.current).toMatchObject({ tempC: 16, vpdKPa: 2, visibilityM: 500 });
  expect(live.nowcast15m?.[0].precipMm).toBe(1);
  expect(history[0].soilMoisture).toBe(44);
  expect(forecast[0]).toMatchObject({ minTempC: -3, windSpeedMaxKmh: 85 });
  const url = new URL(String(upstream.mock.calls[0][0]));
  expect(url.hostname).toBe('weather.test');
  expect(url.searchParams.get('apikey')).toBe(key);
  expect(url.searchParams.get('minutely_15')).toContain('rain');
  expect(JSON.stringify(live)).not.toContain(key);
  const alerts = await api.listAlerts(1);
  expect((await api.markAlertRead(alerts[0].id)).isRead).toBe(true);
  expect((await api.markAllAlertsRead(1)).updated).toBe(alerts.length - 1);
  expect((await api.listAlerts(1)).every(a => a.isRead)).toBe(true);
  expect(upstream).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 2; i++) {
    expect(await (await fetch(base + '/farms/1/weather/alerts')).json()).toEqual([expect.objectContaining({ severity: 'Severe' })]);
  }
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(String(upstream.mock.calls[1][0])).not.toContain(key);
});

it('serves stale weather only after expiry and upstream failure', async () => {
  await app.close();
  await boot(0);
  const first = await api.getWeather(1);
  expect(first.cached).toBe(false);
  upstream.mockResolvedValueOnce(new Response(null, { status: 503 }));
  expect(await api.getWeather(1)).toEqual({ ...first, cached: true });
  expect((await api.getWeather(1)).cached).toBe(false);
  expect(upstream).toHaveBeenCalledTimes(3);
});

it('handles sensors, readings, cells, crops, legacy simulations and seasons', async () => {
  const environmentId = (await api.getSelectedEnvironmentId(1))!;
  const sensor = await api.createSensor(1, { name: 'Bed', sensorType: 'temperature' });
  await api.updateSensor(sensor.id, { environmentId });
  const reading = await api.addReading(sensor.id, 24, '°C');
  expect(await api.listReadings(sensor.id, 1)).toEqual([reading]);
  expect(await api.listSensors(1)).toContainEqual(expect.objectContaining({ environmentId, lastValue: 24 }));
  await api.deleteSensor(sensor.id);
  expect((await api.listSensors(1)).some(s => s.id === sensor.id)).toBe(false);
  const crop = await api.createCrop({ ...(await api.listCrops())[0], name: 'Custom' });
  expect(await api.listCrops()).toContainEqual(crop);
  const cell = (await api.listCells(1))[0];
  expect((await api.setCellCrop(1, cell.id, crop.id)).cropId).toBe(crop.id);
  const sim = (await api.listSimulations(1))[0];
  await api.deleteSimulation(sim.id);
  expect(await api.listSimulations(1)).not.toContainEqual(sim);
  const season = await api.saveSeason({ id: 'season/a', farmId: 1, year: 2099, startDate: date, endDate: date,
    updatedAt: date, label: 'Spring', environmentIds: [environmentId], runIds: [], soil: [], harvests: [] });
  expect(await api.listSeasons(1)).toEqual([season]);
  await api.deleteSeason(season.id);
  expect(await api.listSeasons(1)).toEqual([]);
});

it('serializes calibration revisions and freezes matching Twin data into real run scorecards', async () => {
  const environmentId = (await api.getSelectedEnvironmentId(1))!;
  const calibration = { version: 'farm-calibration-v1', farmId: 1, environmentId, revision: 1,
    parameters: { coverTransmission: 0.85 }, fittedAt: date, pairedDays: 20 } as const;
  const attempts = await Promise.allSettled([api.saveFarmCalibration(calibration), api.saveFarmCalibration(calibration)]);
  expect(attempts.filter(r => r.status === 'fulfilled')).toHaveLength(1);
  await expect(api.saveFarmCalibration(calibration)).rejects.toThrow('409');
  expect(await api.listFarmCalibrations(1)).toEqual([calibration]);
  expect(await api.getSiteWeatherBias(1)).toBeNull();
  await expect(api.saveSiteWeatherBias(1, { ...bias, windShelterFactor: -1 })).rejects.toThrow('400');
  const saved = await api.saveSiteWeatherBias(1, bias);
  expect(await api.getSiteWeatherBias(1)).toEqual(saved);
  const o = await api.addObservation({ farmId: 1, environmentId, metric: 'soilMoistureFrac', unit: 'fraction', source: 'manual', date, value: 0.1 });
  const edited = await api.updateObservation(o.id, { value: 0.3 });
  await api.addObservation({ ...o, date: '2099-06-06' });
  await api.addObservation({ ...o, environmentId: undefined });
  expect(await api.listObservations(1, environmentId)).toHaveLength(2);
  const input = { farmId: 1, environmentId, startDate: date, dayCount: 2 };
  const run = await api.createSimRun(input);
  expect(run.config.siteWeatherBias).toEqual(bias);
  expect(run.config.calibration).toEqual(calibration);
  expect(run.observations).toEqual([edited]);
  expect(run.summary.twinScorecards).toMatchObject([{ metric: o.metric, n: 1 }]);
  expect((await api.createSimRun({ ...input, assimilateObservations: false })).observations).toBeUndefined();
  const renamed = await api.saveSimRun({ ...run, label: 'Replayed' });
  await api.deleteObservation(o.id);
  await api.deleteSiteWeatherBias(1);
  await app.close();
  await boot();
  expect(await api.getSiteWeatherBias(1)).toBeNull();
  expect(await api.listSimRuns(1)).toContainEqual(renamed);
  await api.deleteSimRun(run.id);
  expect(await api.listSimRuns(1)).not.toContainEqual(renamed);
});

it('authenticates telemetry, canonicalizes station records, and persists the satellite grid and Twin data', async () => {
  const post = (path: string, value: unknown, type = 'application/json', auth: Record<string, string> = { 'x-ff-webhook-token': token }) =>
    fetch(base + '/farms/1/' + path, { method: 'POST', headers: { 'Content-Type': type, ...auth },
      body: typeof value === 'string' ? value : JSON.stringify(value) });
  for (const path of ['webhooks/tempest', 'webhooks/ecowitt', 'webhooks/mqtt', 'ndvi/ingest']) {
    expect((await post(path, {}, 'application/json', {})).status).toBe(401);
    expect((await post(path, {}, 'application/json', { 'x-ff-webhook-token': 'wrong-token' })).status).toBe(401);
  }
  const tempest = await post('webhooks/tempest', { obs: [[1700000000, 0, 2, 0, 90, 0, 0, 21, 60]] });
  expect(tempest.status).toBe(200);
  expect(await tempest.json()).toMatchObject({ ingestedCount: 4 });
  expect((await post('webhooks/ecowitt', { dateutc: date, humidity: 70 })).status).toBe(200);
  expect((await post('webhooks/ecowitt', 'dateutc=' + date + '&tempf=68', 'application/x-www-form-urlencoded')).status).toBe(200);
  expect((await post('webhooks/ecowitt', 'dateutc,humidity\n' + date + ',80', 'text/csv')).status).toBe(200);
  const mqtt = await post('webhooks/mqtt', { topic: 'farm/1', date, payload: { co2Ppm: 415, rhPct: 64, soilMoistureFrac: 0.3 } },
    'application/json', { Authorization: 'Bearer ' + token });
  expect(mqtt.status).toBe(200);
  expect(await mqtt.json()).toMatchObject({ ingestedCount: 3 });
  const snapshot = { timestamp: date + 'T10:00:00Z', ndviGrid: [{ x: 0, y: 0, ndvi: 0.68 }], meanNdvi: 0.68 };
  expect((await post('ndvi/ingest', { ...snapshot, meanNdvi: 2 })).status).toBe(400);
  expect((await post('ndvi/ingest', snapshot)).status).toBe(200);
  await app.close();
  await boot();
  expect((await api.getNdvi(1)).ndviGrid).toEqual(snapshot.ndviGrid);
  const obs = await api.listObservations(1);
  expect(obs).toHaveLength(11);
  expect(obs).toContainEqual(expect.objectContaining({ metric: 'airTempC', value: 20 }));
  expect(obs).toContainEqual(expect.objectContaining({ metric: 'ndvi', source: 'sensor', value: 0.68 }));
  expect(await fetchSentinel2Ndvi(0, 0, { sentinelStacUrl: '' })).toEqual({ status: 'unconfigured' });
  const opts = { sentinelStacUrl: 'https://satellite.test', fetchImpl: async () => Response.json(snapshot) };
  expect(await fetchSentinel2Ndvi(1, 2, opts)).toEqual({ status: 'ok', snapshot });
  const poll = startNdviScheduler({ store: app.store, ...opts });
  try {
    await vi.waitFor(() => expect(app.store.state.ndvi[2].timestamp).toBe(snapshot.timestamp));
  } finally { poll.stop(); }
  expect(await api.listObservations(1)).toHaveLength(11);
});
