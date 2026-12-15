// Reference REST client for the `Api` seam, mirroring the logical endpoint
// table in README.md ("Data" section). Selected via VITE_API_BASE_URL in
// src/lib/api.ts; when unset, the app stays local-first on localApi.
//
// Honesty note: this client is type-conformance-verified against `Api` at
// compile time only — it ships unexercised against a live server. Endpoint
// shapes follow the README contract; assumptions are called out inline where
// the table left room for interpretation.
//
// Dependency-free: plain fetch, JSON in/out. Non-ok responses throw
// `new Error("<status>: <body text>")` (body best-effort). `baseUrl` should
// include any API prefix, e.g. `http://localhost:8787/api`.

import type {
  Alert,
  Crop,
  Environment,
  Farm,
  FarmCell,
  ForecastDay,
  NdviEstimate,
  Observation,
  ObservationInput,
  ObservationPatch,
  PlanState,
  SitePlan,
  Sensor,
  SensorReading,
  SeasonRecord,
  Simulation,
  Weather,
  WeatherHistoryPoint,
} from '@/types';
import type { Api } from '@/lib/localApi';
import type { RunRecord } from '@/lib/sim/types';
import type { FarmCalibration } from '@/lib/sim/calibration';

export function createRestApi(baseUrl: string): Api {
  const base = baseUrl.replace(/\/+$/, '');

  async function requestRaw(path: string, init?: RequestInit): Promise<Response> {
    const headers = new Headers(init?.headers);
    if (init?.body != null && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(`${base}${path}`, { ...init, headers });
  }

  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await requestRaw(path, init);
    let bodyText = '';
    try {
      bodyText = await res.text();
    } catch {
      // body text is best-effort for error reporting only
    }
    if (!res.ok) throw new Error(`${res.status}: ${bodyText}`);
    if (!bodyText.trim()) return undefined as T; // e.g. 204 No Content
    try {
      return JSON.parse(bodyText) as T;
    } catch {
      throw new Error(`Invalid JSON from ${path}: ${bodyText.slice(0, 200)}`);
    }
  }

  // Local defaults mirror localApi (history 24h, readings 20) so parity holds
  // even if a caller omits the limit.
  function limitQuery(limit: number | undefined, fallback: number): string {
    return `?limit=${limit ?? fallback}`;
  }

  return {
    // Farms -------------------------------------------------------------------
    listFarms: () => request<Farm[]>('/farms'),
    getFarm: (id) => request<Farm>(`/farms/${id}`),
    createFarm: (input) =>
      request<Farm>('/farms', { method: 'POST', body: JSON.stringify(input) }),
    updateFarm: (id, patch) =>
      request<Farm>(`/farms/${id}`, { method: 'PATCH', body: JSON.stringify(patch) }),
    deleteFarm: async (id) => {
      await request<void>(`/farms/${id}`, { method: 'DELETE' });
    },

    // Weather -----------------------------------------------------------------
    getSiteWeatherBias: async (farmId) => {
      try {
        return await request<import('./weather/assimilation').SiteWeatherBiasRecord>(`/farms/${farmId}/weather-bias`);
      } catch (err) {
        if (err instanceof Error && err.message.startsWith('404:')) return null;
        throw err;
      }
    },
    saveSiteWeatherBias: (farmId, bias) =>
      request(`/farms/${farmId}/weather-bias`, { method: 'PUT', body: JSON.stringify(bias) }),
    deleteSiteWeatherBias: (farmId) => request<void>(`/farms/${farmId}/weather-bias`, { method: 'DELETE' }),
    getWeather: (farmId) => request<Weather>(`/farms/${farmId}/weather`),
    getForecast: (farmId) => request<ForecastDay[]>(`/farms/${farmId}/forecast`),
    getWeatherHistory: (farmId, limit) =>
      request<WeatherHistoryPoint[]>(
        `/farms/${farmId}/weather/history${limitQuery(limit, 24)}`,
      ),

    // Alerts ------------------------------------------------------------------
    listAlerts: (farmId) => request<Alert[]>(`/farms/${farmId}/alerts`),
    markAlertRead: (id) =>
      request<Alert>(`/alerts/${id}/read`, { method: 'PATCH' }),
    markAllAlertsRead: (farmId) =>
      request<{ updated: number }>(`/farms/${farmId}/alerts/read-all`, {
        method: 'POST',
      }),

    // Sensors + readings ------------------------------------------------------
    listSensors: (farmId) => request<Sensor[]>(`/farms/${farmId}/sensors`),
    createSensor: (farmId, input) =>
      request<Sensor>(`/farms/${farmId}/sensors`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    updateSensor: (id, patch) =>
      request<Sensor>(`/sensors/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    deleteSensor: async (id) => {
      await request<void>(`/sensors/${id}`, { method: 'DELETE' });
    },
    listReadings: (sensorId, limit) =>
      request<SensorReading[]>(`/sensors/${sensorId}/readings${limitQuery(limit, 20)}`),
    addReading: (sensorId, value, unit) =>
      request<SensorReading>(`/sensors/${sensorId}/readings`, {
        method: 'POST',
        body: JSON.stringify({ value, unit }),
      }),

    // Twin observations ------------------------------------------------------
    listObservations: (farmId, environmentId) => request<Observation[]>(
      `/farms/${farmId}/observations${environmentId ? `?environmentId=${encodeURIComponent(environmentId)}` : ''}`,
    ),
    addObservation: (input: ObservationInput) => request<Observation>('/observations', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
    updateObservation: (id, patch: ObservationPatch) => request<Observation>(`/observations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
    deleteObservation: async (id) => {
      await request<void>(`/observations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },
    listFarmCalibrations: (farmId) => request<FarmCalibration[]>(`/farms/${farmId}/calibrations`),
    saveFarmCalibration: (calibration) => request<FarmCalibration>(`/calibrations/${encodeURIComponent(calibration.environmentId)}`, {
      method: 'PUT',
      body: JSON.stringify(calibration),
    }),

    // Legacy voxel cells / NDVI -------------------------------------------------
    listCells: (farmId) => request<FarmCell[]>(`/farms/${farmId}/cells`),
    setCellCrop: (farmId, cellId, cropId) =>
      // Assumption: the README endpoint table defines only GET/POST on
      // `/farms/:id/cells`, so the crop assignment posts to that collection
      // with the cell id in the body (`{ id, cropId }`) — POST-with-existing-id
      // acts as an upsert of the cell's crop. A dedicated PATCH route would be
      // more RESTful but would invent an undocumented endpoint.
      request<FarmCell>(`/farms/${farmId}/cells`, {
        method: 'POST',
        body: JSON.stringify({ id: cellId, cropId }),
      }),
    getNdvi: (farmId) => request<NdviEstimate>(`/farms/${farmId}/ndvi-estimate`),

    // Plot plans ----------------------------------------------------------------
    getPlan: (farmId, environmentId) =>
      request<PlanState | null>(environmentId
        ? `/farms/${farmId}/environments/${encodeURIComponent(environmentId)}/plan`
        : `/farms/${farmId}/plan`).catch((err: unknown) => {
        // No plan yet is a normal state (the interface allows null), so map a
        // 404 from our own error format to null instead of surfacing an error.
        if (err instanceof Error && err.message.startsWith('404:')) return null;
        throw err;
      }),
    savePlan: (plan, environmentId) =>
      request<PlanState>(environmentId
        ? `/farms/${plan.farmId}/environments/${encodeURIComponent(environmentId)}/plan`
        : `/farms/${plan.farmId}/plan`, {
        method: 'POST',
        body: JSON.stringify(plan),
      }),
    getSitePlan: (farmId) =>
      request<SitePlan | null>(`/farms/${farmId}/site-plan`).catch((err: unknown) => {
        if (err instanceof Error && err.message.startsWith('404:')) return null;
        throw err;
      }),
    saveSitePlan: (site) =>
      request<SitePlan>(`/farms/${site.farmId}/site-plan`, {
        method: 'POST',
        body: JSON.stringify(site),
      }),
    createEnvironment: (farmId, input) =>
      request<Environment>(`/farms/${farmId}/environments`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    getEnvironment: (farmId, environmentId) =>
      request<Environment | null>(`/farms/${farmId}/environments/${encodeURIComponent(environmentId)}`).catch((err: unknown) => {
        if (err instanceof Error && err.message.startsWith('404:')) return null;
        throw err;
      }),
    saveEnvironment: (environment) =>
      request<Environment>(`/farms/${environment.farmId}/environments/${encodeURIComponent(environment.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(environment),
      }),
    duplicateEnvironment: (farmId, environmentId) =>
      request<Environment>(`/farms/${farmId}/environments/${encodeURIComponent(environmentId)}/duplicate`, {
        method: 'POST',
      }),
    deleteEnvironment: async (farmId, environmentId) => {
      await request<void>(`/farms/${farmId}/environments/${encodeURIComponent(environmentId)}`, { method: 'DELETE' });
    },
    getSelectedEnvironmentId: async (farmId) => {
      const result = await request<{ environmentId: string | null }>(`/farms/${farmId}/selected-environment`);
      return result.environmentId;
    },
    setSelectedEnvironmentId: async (farmId, environmentId) => {
      await request<void>(`/farms/${farmId}/selected-environment`, {
        method: 'PATCH',
        body: JSON.stringify({ environmentId }),
      });
    },

    // Simulations (legacy records only — creation was deleted with the
    // farm-blind slider arithmetic; the run manager owns new simulations) ---
    listSimulations: (farmId) => request<Simulation[]>(`/farms/${farmId}/simulations`),
    deleteSimulation: async (id) => {
      await request<void>(`/simulations/${id}`, { method: 'DELETE' });
    },

    // Sim runs (deterministic engine runs — README contract) --------------------
    listSimRuns: (farmId) => request<RunRecord[]>(`/farms/${farmId}/sim-runs`),
    createSimRun: (input) =>
      request<RunRecord>(`/farms/${input.farmId}/sim-runs`, {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    saveSimRun: (run) =>
      request<RunRecord>(`/sim-runs/${encodeURIComponent(run.id)}`, {
        method: 'PUT',
        body: JSON.stringify(run),
      }),
    deleteSimRun: async (id) => {
      await request<void>(`/sim-runs/${id}`, { method: 'DELETE' });
    },

    // Campaign seasons (small summaries; detailed run replay stays with runs) --
    listSeasons: (farmId) => request<SeasonRecord[]>(`/farms/${farmId}/seasons`),
    saveSeason: (season) => request<SeasonRecord>(`/seasons/${encodeURIComponent(season.id)}`, {
      method: 'PUT',
      body: JSON.stringify(season),
    }),
    deleteSeason: async (id) => {
      await request<void>(`/seasons/${encodeURIComponent(id)}`, { method: 'DELETE' });
    },

    // Crops ---------------------------------------------------------------------
    listCrops: () => request<Crop[]>('/crops'),
    createCrop: (input) =>
      request<Crop>('/crops', { method: 'POST', body: JSON.stringify(input) }),
  };
}
