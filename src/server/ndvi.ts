import type { NdviEstimate } from '@/types';
import { addObservations } from './iot';
import { check, environmentFor, farmFor, type FarmStore } from './store';

export interface NdviInput {
  ndviGrid: NdviEstimate['ndviGrid'];
  timestamp?: string;
  meanNdvi?: number;
  environmentId?: string;
}

export interface NdviOptions {
  sentinelStacUrl?: string;
  fetchImpl?: typeof fetch;
  intervalMs?: number;
}

export async function fetchSentinel2Ndvi(lat: number, lng: number, opts: NdviOptions = {}) {
  const endpoint = opts.sentinelStacUrl ?? process.env.FF_SENTINEL_STAC_URL;
  if (!endpoint) return { status: 'unconfigured' } as const;
  const url = new URL(endpoint);
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lng', String(lng));
  const res = await (opts.fetchImpl ?? fetch)(url.toString(), { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error('Sentinel-2 fetch failed');
  // A STAC processing endpoint can return a grid directly or in the newest feature.
  const data = await res.json() as NdviInput & { features?: { properties: NdviInput & { datetime?: string } }[] };
  const props = data.features?.[0]?.properties;
  const snapshot = props ? { ...props, timestamp: props.timestamp ?? props.datetime } : data;
  if (!snapshot.ndviGrid || !snapshot.timestamp) return { status: 'unavailable' } as const;
  return { status: 'ok', snapshot } as const;
}

export function ingestNdviSnapshot(store: FarmStore, farmId: number, input: NdviInput) {
  return store.write(state => {
    farmFor(state, farmId);
    const timestamp = input.timestamp ?? new Date().toISOString();
    const environmentId = input.environmentId ?? state.selectedEnvironmentIds[farmId];
    if (environmentId !== undefined) environmentFor(state, farmId, environmentId);
    check(typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)));
    check(Array.isArray(input.ndviGrid) && input.ndviGrid.every(c =>
      c && typeof c === 'object' && Number.isInteger(c.x) && Number.isInteger(c.y) && Number.isFinite(c.ndvi) && c.ndvi >= -1 && c.ndvi <= 1), 'Invalid NDVI grid');
    const estimate: NdviEstimate = { farmId, timestamp, ndviGrid: input.ndviGrid };
    const value = input.meanNdvi;
    if (value !== undefined) {
      check(Number.isFinite(value) && value >= 0 && value <= 1, 'Invalid mean NDVI');
      addObservations(state, farmId, [{ farmId, environmentId, date: new Date(timestamp).toISOString().slice(0, 10), at: timestamp,
        metric: 'ndvi', value, source: 'sensor', unit: 'index' }]);
    }
    state.ndvi[farmId] = estimate;
    return estimate;
  });
}

export function startNdviScheduler(opts: NdviOptions & { store: FarmStore }) {
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  async function poll() {
    for (const farm of opts.store.state.farms) {
      if (stopped) return;
      try {
        const result = await fetchSentinel2Ndvi(farm.lat, farm.lng, opts);
        if (stopped) return;
        if (result.status === 'ok' && result.snapshot.timestamp !== opts.store.state.ndvi[farm.id]?.timestamp) {
          ingestNdviSnapshot(opts.store, farm.id, result.snapshot);
        }
      } catch {
        console.warn('NDVI refresh failed for farm', farm.id);
      }
    }
    if (!stopped) timer = setTimeout(poll, opts.intervalMs ?? 86_400_000).unref();
  }
  if (opts.sentinelStacUrl ?? process.env.FF_SENTINEL_STAC_URL) void poll();
  return { stop() { stopped = true; clearTimeout(timer); } };
}
