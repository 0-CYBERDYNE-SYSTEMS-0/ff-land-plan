import { randomUUID } from 'node:crypto';
import { ARCHETYPE_FOR_SURFACE, archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { cloneEnvironmentWithNewIds, type Api } from '@/lib/localApi';
import { legacyPlanForEnvironment, makeEnvironment, normalizeEnvironment, siteForEnvironments } from '@/lib/environment-model';
import { canonicalizeObservations } from '@/lib/sim/observations';
import { deriveAlerts } from '@/lib/weather';
import { sanitizeLocationLabel } from '@/lib/geolocation';
import type { Environment, Farm, PlanState, SitePlan } from '@/types';
import { addObservations } from './iot';
import { createRun } from './runs';
import { check, environmentFor, farmFor, type FarmStore, type ServerState } from './store';
import type { createWeatherProxy } from './weatherProxy';

type Methods = { [K in keyof Api]: (...args: Parameters<Api[K]>) => ReturnType<Api[K]> | Awaited<ReturnType<Api[K]>> };
const now = () => new Date().toISOString();

function validateFarm(f: Omit<Farm, 'id' | 'createdAt'>) {
  check(f.name?.trim() && Number.isFinite(f.lat) && Math.abs(f.lat) <= 90
    && Number.isFinite(f.lng) && Math.abs(f.lng) <= 180 && Number.isFinite(f.areHa)
    && (f.locationLabel === undefined || f.locationLabel === null || (typeof f.locationLabel === 'string' && f.locationLabel.length <= 160)), 'Invalid farm');
}

function validatePlan(plan: PlanState, farmId: number) {
  check(plan.farmId === farmId && [plan.widthM, plan.heightM, plan.cellM].every(n => Number.isFinite(n) && n > 0)
    && (plan.surface === undefined || (typeof plan.surface === 'string' && Object.hasOwn(ARCHETYPE_FOR_SURFACE, plan.surface)))
    && plan.ground && plan.planting && typeof plan.ground === 'object' && typeof plan.planting === 'object', 'Invalid plan');
}

function setWorlds(s: ServerState, id: number, worlds: Environment[], previous?: SitePlan) {
  farmFor(s, id);
  const site = siteForEnvironments(id, worlds, previous ?? s.sites[id]);
  s.sites[id] = site;
  if (worlds.length === 1) s.plans[id] = legacyPlanForEnvironment(worlds[0]);
  else delete s.plans[id];
  if (!worlds.some(w => w.id === s.selectedEnvironmentIds[id])) delete s.selectedEnvironmentIds[id];
  return site;
}

function sensorFor(s: ServerState, id: number) {
  const sensor = s.sensors.find(x => x.id === id);
  check(sensor, 'Sensor not found', 404);
  return sensor;
}

function remove<T extends { id: string | number }>(rows: T[], id: T['id']) {
  const index = rows.findIndex(row => row.id === id);
  check(index >= 0, 'Record not found', 404);
  rows.splice(index, 1);
}

function upsert<T extends { id: string; farmId: number }>(s: ServerState, rows: T[], row: T) {
  farmFor(s, row.farmId);
  check(row.id?.trim());
  const i = rows.findIndex(r => r.id === row.id);
  if (i < 0) rows.unshift(row);
  else {
    check(rows[i].farmId === row.farmId, 'Record belongs to another farm', 409);
    rows[i] = row;
  }
  return row;
}

export function createMethods(store: FarmStore, proxy: ReturnType<typeof createWeatherProxy>): Methods {
  const { write } = store;
  const weather = (id: number) => {
    const farm = farmFor(store.state, id);
    return proxy.getFarmWeather(farm.lat, farm.lng);
  };
  const alerts = async (id: number) => {
    const { weather: live, forecast } = await weather(id);
    return deriveAlerts(id, forecast, key => !!store.state.alertReads[key], live.current.soilMoisture);
  };
  return {
    listFarms: () => store.state.farms,
    getFarm: id => farmFor(store.state, id),
    createFarm: input => write(s => {
      validateFarm(input);
      const farm: Farm = {
        ...input,
        ...(input.locationLabel !== undefined ? { locationLabel: sanitizeLocationLabel(input.locationLabel) } : {}),
        id: s.counters.farm++,
        createdAt: now(),
      };
      s.farms.unshift(farm);
      return farm;
    }),
    updateFarm: (id, patch) => write(s => {
      const farm = farmFor(s, id);
      if (patch.name !== undefined) farm.name = patch.name;
      if (patch.description !== undefined) farm.description = patch.description;
      if (patch.lat !== undefined) farm.lat = patch.lat;
      if (patch.lng !== undefined) farm.lng = patch.lng;
      if (patch.areHa !== undefined) farm.areHa = patch.areHa;
      if (patch.soilType !== undefined) farm.soilType = patch.soilType;
      if (patch.locationLabel !== undefined) {
        check(patch.locationLabel === null || (typeof patch.locationLabel === 'string' && patch.locationLabel.length <= 160), 'Invalid farm');
        farm.locationLabel = sanitizeLocationLabel(patch.locationLabel);
      }
      if (patch.elevationM !== undefined) farm.elevationM = patch.elevationM;
      if (patch.lastFrost !== undefined) farm.lastFrost = patch.lastFrost;
      if (patch.firstFrost !== undefined) farm.firstFrost = patch.firstFrost;
      validateFarm(farm);
      return farm;
    }),
    deleteFarm: id => write(s => {
      remove(s.farms, id);
      for (const sensor of s.sensors) if (sensor.farmId === id) delete s.readings[sensor.id];
      for (const rows of [s.cells, s.sensors, s.observations, s.calibrations, s.simulations, s.simRuns, s.seasons]) {
        for (let i = rows.length - 1; i >= 0; i--) if (rows[i].farmId === id) rows.splice(i, 1);
      }
      for (const index of [s.plans, s.sites, s.selectedEnvironmentIds, s.ndvi, s.siteWeatherBiasByFarm]) delete index[id];
    }),
    getWeather: async id => (await weather(id)).weather,
    getForecast: async id => (await weather(id)).forecast,
    getWeatherHistory: async (id, limit = 24) => (await weather(id)).history.slice(-limit),
    getSiteWeatherBias: id => store.state.siteWeatherBiasByFarm[id] ?? null,
    saveSiteWeatherBias: (farmId, input) => write(s => {
      farmFor(s, farmId);
      const { deltaTMinC, deltaTMaxC, deltaRhPct, windShelterFactor, pairedDays = 0, source = 'manual' } = input;
      check([deltaTMinC, deltaTMaxC, deltaRhPct, windShelterFactor].every(Number.isFinite)
        && windShelterFactor >= 0 && Number.isInteger(pairedDays) && pairedDays >= 0
        && ['tempest', 'ecowitt', 'csv', 'manual'].includes(source), 'Invalid calibration');
      return s.siteWeatherBiasByFarm[farmId] = { farmId, deltaTMinC, deltaTMaxC, deltaRhPct, windShelterFactor,
        pairedDays, source, updatedAt: now() };
    }),
    deleteSiteWeatherBias: id => write(s => { delete s.siteWeatherBiasByFarm[id]; }),
    listAlerts: alerts,
    markAlertRead: id => write(s => {
      s.alertReads[id] = true;
      return { id, farmId: 0, alertType: 'frost' as const, severity: 'info' as const, message: '', isRead: true, createdAt: now() };
    }),
    markAllAlertsRead: async id => {
      const list = await alerts(id);
      return write(s => {
        farmFor(s, id);
        let updated = 0;
        for (const a of list) if (!s.alertReads[a.id]) {
          s.alertReads[a.id] = true;
          updated++;
        }
        return { updated };
      });
    },
    listSensors: id => store.state.sensors.filter(x => x.farmId === id),
    createSensor: (farmId, input) => write(s => {
      farmFor(s, farmId);
      check(input.name?.trim() && ['soil_moisture', 'temperature', 'humidity', 'ndvi_proxy', 'rainfall'].includes(input.sensorType));
      if (input.environmentId !== undefined) environmentFor(s, farmId, input.environmentId);
      const sensor = { ...input, farmId, id: s.counters.sensor++, isActive: true, lastUnit: null, lastValue: null, lastReadingAt: null };
      s.sensors.push(sensor);
      return sensor;
    }),
    updateSensor: (id, patch) => write(s => {
      const sensor = sensorFor(s, id);
      if (patch.environmentId === null) delete sensor.environmentId;
      else sensor.environmentId = environmentFor(s, sensor.farmId, patch.environmentId).id;
      return sensor;
    }),
    deleteSensor: id => write(s => { remove(s.sensors, id); delete s.readings[id]; }),
    listReadings: (id, limit = 20) => {
      sensorFor(store.state, id);
      return (store.state.readings[id] ?? []).slice(-limit);
    },
    addReading: (sensorId, value, unit) => write(s => {
      const sensor = sensorFor(s, sensorId);
      check(Number.isFinite(value) && unit?.trim());
      const reading = { id: s.counters.reading++, sensorId, value, recordedAt: now() };
      s.readings[sensorId] = [...(s.readings[sensorId] ?? []), reading].slice(-500);
      Object.assign(sensor, { lastValue: value, lastReadingAt: reading.recordedAt, lastUnit: unit });
      return reading;
    }),
    listObservations: (id, env) => canonicalizeObservations(store.state.observations.filter(o =>
      o.farmId === id && (!env || env === o.environmentId))),
    addObservation: input => write(s => addObservations(s, input.farmId, [input]).observations[0]),
    updateObservation: (id, patch) => write(s => {
      const old = s.observations.find(o => o.id === id);
      check(old, 'Observation not found', 404);
      const { environmentId, growingSpaceId, levelId, ...values } = patch;
      const next = { ...old, ...values, id, farmId: old.farmId };
      if (environmentId !== undefined) next.environmentId = environmentId ?? undefined;
      if (next.environmentId !== undefined) environmentFor(s, old.farmId, next.environmentId);
      if (growingSpaceId === null || levelId === null) {
        delete next.growingSpaceId;
        delete next.levelId;
      } else {
        next.growingSpaceId = growingSpaceId ?? old.growingSpaceId;
        next.levelId = levelId ?? old.levelId;
      }
      return upsert(s, s.observations, canonicalizeObservations([next])[0]);
    }),
    deleteObservation: id => write(s => remove(s.observations, id)),
    listFarmCalibrations: id => store.state.calibrations.filter(c => c.farmId === id),
    saveFarmCalibration: c => write(s => {
      environmentFor(s, c.farmId, c.environmentId);
      check(c.version === 'farm-calibration-v1' && Number.isInteger(c.revision) && c.revision > 0
        && c.parameters && Object.values(c.parameters).every(Number.isFinite));
      const i = s.calibrations.findIndex(a => a.environmentId === c.environmentId && a.farmId === c.farmId);
      check(c.revision === (s.calibrations[i]?.revision ?? 0) + 1, 'Stale calibration revision', 409);
      if (i < 0) s.calibrations.push(c);
      else s.calibrations[i] = c;
      return c;
    }),
    listCells: id => store.state.cells.filter(c => c.farmId === id),
    setCellCrop: (farmId, id, cropId) => write(s => {
      const cell = s.cells.find(c => c.id === id && c.farmId === farmId);
      check(cell, 'Cell not found', 404);
      check(cropId === null || Number.isInteger(cropId));
      cell.cropId = cropId;
      return cell;
    }),
    getNdvi: farmId => store.state.ndvi[farmId] ?? { farmId, timestamp: now(), ndviGrid: [] },
    getSitePlan: id => store.state.sites[id] ?? null,
    saveSitePlan: site => write(s => {
      const worlds = site.environments.map(w => {
        check(w.farmId === site.farmId && w.id.trim() && Object.hasOwn(archetypes, w.archetype));
        validatePlan(w.plan, site.farmId);
        return normalizeEnvironment(w, true);
      });
      check(new Set(worlds.map(w => w.id)).size === worlds.length, 'Duplicate environment', 409);
      return setWorlds(s, site.farmId, worlds, site);
    }),
    getEnvironment: (id, key) => environmentFor(store.state, id, key),
    createEnvironment: (id, input) => write(s => {
      check(Object.hasOwn(archetypes, input.archetype), 'Unknown archetype');
      const worlds = s.sites[id]?.environments ?? [];
      const x = input.x ?? Math.max(0, ...worlds.map(w => w.x + w.widthM));
      const env = makeEnvironment(id, { ...input, x }, 'env:' + randomUUID());
      setWorlds(s, id, [...worlds, env]);
      s.selectedEnvironmentIds[id] = env.id;
      return env;
    }),
    saveEnvironment: env => write(s => {
      const old = environmentFor(s, env.farmId, env.id);
      check(Object.hasOwn(archetypes, env.archetype));
      validatePlan(env.plan, env.farmId);
      const saved = normalizeEnvironment(env, true);
      setWorlds(s, env.farmId, s.sites[env.farmId].environments.map(w => w === old ? saved : w));
      return saved;
    }),
    duplicateEnvironment: (id, key) => write(s => {
      const env = cloneEnvironmentWithNewIds(environmentFor(s, id, key), 'env:' + randomUUID());
      const worlds = s.sites[id].environments;
      env.x = Math.max(...worlds.map(w => w.x + w.widthM));
      env.plan.updatedAt = now();
      setWorlds(s, id, [...worlds, env]);
      s.selectedEnvironmentIds[id] = env.id;
      return env;
    }),
    deleteEnvironment: (id, key) => write(s => {
      environmentFor(s, id, key);
      setWorlds(s, id, s.sites[id].environments.filter(w => w.id !== key));
      for (const sensor of s.sensors) if (sensor.farmId === id && sensor.environmentId === key) delete sensor.environmentId;
      s.calibrations = s.calibrations.filter(c => c.farmId !== id || c.environmentId !== key);
    }),
    getSelectedEnvironmentId: id => store.state.selectedEnvironmentIds[id] ?? null,
    setSelectedEnvironmentId: (id, key) => write(s => {
      if (key === null) delete s.selectedEnvironmentIds[id];
      else s.selectedEnvironmentIds[id] = environmentFor(s, id, key).id;
    }),
    getPlan: (id, key) => {
      const worlds = store.state.sites[id]?.environments ?? [];
      const env = key ? environmentFor(store.state, id, key) : worlds.length === 1 ? worlds[0] : undefined;
      return env ? legacyPlanForEnvironment(env) : null;
    },
    savePlan: (plan, key) => write(s => {
      const id = plan.farmId;
      validatePlan(plan, id);
      const worlds = s.sites[id]?.environments ?? [];
      check(key || worlds.length <= 1, 'Choose a growing world', 409);
      let env = key ? environmentFor(s, id, key) : worlds[0];
      if (!env) {
        const archetype = ARCHETYPE_FOR_SURFACE[plan.surface ?? 'outdoor'];
        env = makeEnvironment(id, { ...plan, archetype }, 'env:' + randomUUID());
        worlds.push(env);
        s.selectedEnvironmentIds[id] = env.id;
      }
      const saved = normalizeEnvironment({ ...env, plan: { ...plan, updatedAt: now() } });
      setWorlds(s, id, worlds.map(w => w.id === env.id ? saved : w));
      return saved.plan;
    }),
    listSimulations: id => store.state.simulations.filter(x => x.farmId === id),
    deleteSimulation: id => write(s => remove(s.simulations, id)),
    listSimRuns: id => store.state.simRuns.filter(r => r.farmId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    createSimRun: input => createRun(store, input, proxy.fetchImpl),
    saveSimRun: run => write(s => {
      check(run.config?.farmId === run.farmId && run.summary && Array.isArray(run.envSeries) && typeof run.createdAt === 'string');
      return upsert(s, s.simRuns, run);
    }),
    deleteSimRun: id => write(s => remove(s.simRuns, id)),
    listSeasons: id => store.state.seasons.filter(x => x.farmId === id),
    saveSeason: season => write(s => {
      check(Number.isInteger(season.year) && season.label?.trim());
      return upsert(s, s.seasons, season);
    }),
    deleteSeason: id => write(s => remove(s.seasons, id)),
    listCrops: () => [...cropLibrary, ...extendedCropLibrary, ...store.state.customCrops],
    createCrop: input => write(s => {
      check(input.name?.trim());
      const crop = { ...input, id: s.counters.crop++, isCustom: true };
      s.customCrops.unshift(crop);
      return crop;
    }),
  };
}
