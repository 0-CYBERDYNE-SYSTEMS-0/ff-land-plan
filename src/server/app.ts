import { createServer, type IncomingMessage } from 'node:http';
import { createMethods } from './api';
import { ApiError, check, createStore, farmFor, type StoreOptions } from './store';
import { createWeatherProxy, type WeatherOptions } from './weatherProxy';
import { authorizeWebhook, ingestEcowittWebhook, ingestMqttPayload, ingestTempestWebhook } from './iot';
import { ingestNdviSnapshot } from './ndvi';

export interface ServerOptions extends StoreOptions, WeatherOptions {
  webhookToken?: string;
  corsOrigin?: string;
}

async function readBody(req: IncomingMessage) {
  const max = 2 * 1024 * 1024;
  const contentLength = Number(req.headers['content-length'] ?? 0);
  check(!Number.isFinite(contentLength) || contentLength <= max, 'Body exceeds 2 MiB', 413);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    check(size <= max, 'Body exceeds 2 MiB', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function numeric(key: string) {
  check(/^\d+$/.test(key) && Number.isSafeInteger(Number(key)), 'Invalid numeric id');
  return Number(key);
}

export function createFarmFriendServer(options: ServerOptions = {}) {
  const store = createStore(options);
  const weatherProxy = createWeatherProxy(options);
  const api = createMethods(store, weatherProxy);
  const origin = options.corsOrigin ?? process.env.FF_CORS_ORIGIN ?? '*';

  async function route(req: IncomingMessage) {
    const url = new URL(req.url!, 'http://localhost');
    const [prefix, resource, key, action, sub, tail, ...more] = url.pathname.slice(1).split('/').map(decodeURIComponent);
    check(prefix === 'api' && !more.length, 'Unknown endpoint', 404);
    const method = req.method;
    const webhook = resource === 'farms' && (action === 'webhooks' || action === 'ndvi');
    if (webhook) authorizeWebhook(req.headers, options.webhookToken);
    const raw = await readBody(req);
    const type = req.headers['content-type']?.toLowerCase() ?? '';
    const json = raw && !(action === 'webhooks' && (type.includes('form-urlencoded') || type.includes('csv')))
      ? JSON.parse(raw) as unknown : undefined;
    function body<T extends object>(): T {
      check(json && typeof json === 'object' && !Array.isArray(json), 'Expected a JSON object');
      return json as T;
    }
    const limit = () => {
      const n = url.searchParams.get('limit');
      if (n === null) return undefined;
      check(numeric(n) > 0, 'Invalid limit');
      return Number(n);
    };
    const missing = new ApiError(404, 'Unknown endpoint');
    if (key === undefined) {
      switch (method + ' ' + resource) {
        case 'GET health': return { ok: true };
        case 'GET farms': return api.listFarms();
        case 'POST farms': return api.createFarm(body());
        case 'GET crops': return api.listCrops();
        case 'POST crops': return api.createCrop(body());
        case 'POST observations': return api.addObservation(body());
        default: throw missing;
      }
    }
    check(key, 'Missing id', 404);
    if (resource !== 'farms') {
      if (sub !== undefined) throw missing;
      function matching<T extends { id: string }>() {
        const value = body<T>();
        check(value.id === key, 'Record id mismatch');
        return value;
      }
      switch (method + ' ' + resource + (action === undefined ? '' : '/' + action)) {
        case 'PATCH alerts/read': return api.markAlertRead(numeric(key));
        case 'PATCH sensors': return api.updateSensor(numeric(key), body());
        case 'DELETE sensors': return api.deleteSensor(numeric(key));
        case 'GET sensors/readings': return api.listReadings(numeric(key), limit());
        case 'POST sensors/readings': {
          const { value, unit } = body<{ value: number; unit: string }>();
          return api.addReading(numeric(key), value, unit);
        }
        case 'PATCH observations': return api.updateObservation(key, body());
        case 'DELETE observations': return api.deleteObservation(key);
        case 'PUT calibrations':
          check(body<{ environmentId: string }>().environmentId === key, 'Environment id mismatch');
          return api.saveFarmCalibration(body());
        case 'DELETE simulations': return api.deleteSimulation(numeric(key));
        case 'PUT sim-runs': return api.saveSimRun(matching());
        case 'DELETE sim-runs': return api.deleteSimRun(key);
        case 'PUT seasons': return api.saveSeason(matching());
        case 'DELETE seasons': return api.deleteSeason(key);
        default: throw missing;
      }
    }
    const id = numeric(key);
    const farm = farmFor(store.state, id);
    function owned<T extends { farmId: number }>() {
      const value = body<T>();
      check(value.farmId === id, 'Farm id mismatch');
      return value;
    }
    if (action === 'environments' && sub !== undefined) {
      check(sub, 'Missing environment', 404);
      switch (method + ' ' + (tail ?? '')) {
        case 'GET ': return api.getEnvironment(id, sub);
        case 'PATCH ':
          check(owned<{ farmId: number; id: string }>().id === sub, 'Environment id mismatch');
          return api.saveEnvironment(body());
        case 'DELETE ': return api.deleteEnvironment(id, sub);
        case 'POST duplicate': return api.duplicateEnvironment(id, sub);
        case 'GET plan': return api.getPlan(id, sub);
        case 'POST plan': return api.savePlan(owned(), sub);
        default: throw missing;
      }
    }
    if (tail !== undefined) throw missing;
    const opts = { store, environmentId: url.searchParams.get('environmentId') ?? undefined };
    switch (method + ' ' + (action ?? '') + (sub === undefined ? '' : '/' + sub)) {
      case 'GET ': return api.getFarm(id);
      case 'PATCH ': return api.updateFarm(id, body());
      case 'DELETE ': return api.deleteFarm(id);
      case 'GET weather': return api.getWeather(id);
      case 'GET forecast': return api.getForecast(id);
      case 'GET weather/history': return api.getWeatherHistory(id, limit());
      case 'GET weather/alerts': return weatherProxy.getSevereAlerts(farm.lat, farm.lng);
      case 'GET weather-bias': {
        const bias = await api.getSiteWeatherBias(id);
        check(bias, 'No saved calibration', 404);
        return bias;
      }
      case 'PUT weather-bias': return api.saveSiteWeatherBias(id, body());
      case 'DELETE weather-bias': return api.deleteSiteWeatherBias(id);
      case 'GET alerts': return api.listAlerts(id);
      case 'POST alerts/read-all': return api.markAllAlertsRead(id);
      case 'GET sensors': return api.listSensors(id);
      case 'POST sensors': return api.createSensor(id, body());
      case 'GET observations': return api.listObservations(id, opts.environmentId);
      case 'GET calibrations': return api.listFarmCalibrations(id);
      case 'GET cells': return api.listCells(id);
      case 'POST cells': {
        const { id: cell, cropId } = body<{ id: number; cropId: number | null }>();
        return api.setCellCrop(id, cell, cropId);
      }
      case 'GET ndvi-estimate': return api.getNdvi(id);
      case 'POST ndvi/ingest': return ingestNdviSnapshot(store, id, body());
      case 'GET simulations': return api.listSimulations(id);
      case 'GET plan': return api.getPlan(id);
      case 'POST plan': return api.savePlan(owned());
      case 'GET site-plan': return api.getSitePlan(id);
      case 'POST site-plan': return api.saveSitePlan(owned());
      case 'GET environments': return store.state.sites[id]?.environments ?? [];
      case 'POST environments': return api.createEnvironment(id, body());
      case 'GET selected-environment': return { environmentId: await api.getSelectedEnvironmentId(id) };
      case 'PATCH selected-environment': return api.setSelectedEnvironmentId(id, body<{ environmentId: string | null }>().environmentId);
      case 'GET sim-runs': return api.listSimRuns(id);
      case 'POST sim-runs': return api.createSimRun(owned());
      case 'GET seasons': return api.listSeasons(id);
      case 'POST webhooks/tempest': return ingestTempestWebhook(id, json ?? raw, opts);
      case 'POST webhooks/ecowitt': return ingestEcowittWebhook(id, json ?? raw, type, opts);
      case 'POST webhooks/mqtt': return ingestMqttPayload(id, body(), opts);
      default: throw missing;
    }
  }

  const server = createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-FF-Webhook-Token');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    try {
      const result = req.method === 'OPTIONS' ? undefined : await route(req);
      res.statusCode = result === undefined ? 204 : 200;
      res.end(result === undefined ? undefined : JSON.stringify(result));
    } catch (err) {
      const invalid = err instanceof TypeError || err instanceof SyntaxError || err instanceof URIError || err instanceof RangeError;
      res.statusCode = err instanceof ApiError ? err.status : invalid ? 400 : 500;
      res.end(JSON.stringify({ error: err instanceof ApiError ? err.message : invalid ? 'Invalid request' : 'Internal server error' }));
    }
  });
  return {
    server, store, weatherProxy,
    listen(port = 8787, host = '127.0.0.1') {
      return new Promise<string>((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const address = server.address();
          if (!address || typeof address === 'string') return reject(new Error('Missing TCP address'));
          resolve('http://' + (host.includes(':') ? '[' + host + ']' : host) + ':' + address.port + '/api');
        });
      });
    },
    close() {
      return new Promise<void>((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
    },
  };
}
