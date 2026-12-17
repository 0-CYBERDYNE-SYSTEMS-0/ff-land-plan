import { fetchFarmWeather, type FarmWeather } from '@/lib/weather';
import type { NwsAlert } from '@/lib/weather/providers';
import { ApiError } from './store';

export interface WeatherOptions {
  openMeteoBaseUrl?: string;
  openMeteoApiKey?: string;
  nwsBaseUrl?: string;
  fetchImpl?: typeof fetch;
  ttlMs?: number;
}

function cached<T>(load: (lat: number, lng: number) => Promise<T>, ttl: number, stale: (value: T) => T) {
  const entries = new Map<string, { until: number; value: T }>();
  const pending = new Map<string, Promise<T>>();
  return async (lat: number, lng: number) => {
    const key = lat.toFixed(3) + ',' + lng.toFixed(3);
    const hit = entries.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    const active = pending.get(key);
    if (active) return active;
    const request = load(lat, lng).then(value => {
      if (!hit && entries.size >= 512) entries.delete(entries.keys().next().value!);
      entries.set(key, { until: Date.now() + ttl, value });
      return value;
    }).catch(() => {
      if (hit) return stale(hit.value);
      throw new ApiError(500, 'Weather provider unavailable');
    }).finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  };
}

export function createWeatherProxy(options: WeatherOptions = {}) {
  const base = options.openMeteoBaseUrl || process.env.FF_OPEN_METEO_BASE_URL || 'https://api.open-meteo.com/v1/forecast';
  const apiKey = options.openMeteoApiKey ?? process.env.FF_OPEN_METEO_API_KEY;
  const nws = options.nwsBaseUrl || 'https://api.weather.gov';
  const request = options.fetchImpl ?? fetch;
  const ttl = options.ttlMs ?? 900_000;

  // Only the configured forecast host receives the commercial key. Never follow redirects with it.
  const fetchImpl: typeof fetch = async input => {
    const source = new URL(String(input));
    const archive = source.hostname === 'archive-api.open-meteo.com';
    const url = archive ? source : new URL(base);
    source.searchParams.forEach((value, key) => url.searchParams.set(key, value));
    if (!archive && apiKey) url.searchParams.set('apikey', apiKey);
    const res = await request(url.toString(), { signal: AbortSignal.timeout(12_000), redirect: 'error' });
    if (!res.ok) throw new Error('Open-Meteo unavailable');
    const text = await res.text();
    if (apiKey && text.includes(apiKey)) throw new Error('Invalid provider response');
    return new Response(text);
  };

  const getFarmWeather = cached<FarmWeather>(
    (lat, lng) => fetchFarmWeather.call({ fetchImpl }, lat, lng), ttl,
    value => ({ ...value, weather: { ...value.weather, cached: true } }),
  );
  const getSevereAlerts = cached<NwsAlert[]>(async (lat, lng) => {
    const url = new URL(nws.replace(/\/$/, '') + '/alerts/active');
    url.searchParams.set('point', lat + ',' + lng);
    const res = await request(url.toString(), {
      headers: { 'User-Agent': 'FarmFriend/1.0 (https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan)', Accept: 'application/geo+json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) throw new Error('NWS unavailable');
    const json = await res.json() as { features?: { id?: string; properties?: Partial<NwsAlert> }[] };
    return (json.features ?? []).flatMap(({ id, properties: p }) => {
      const key = p?.id ?? id;
      if (!key || !p?.event || (p.severity !== 'Severe' && p.severity !== 'Extreme')) return [];
      return [{ id: key, event: p.event, severity: p.severity, headline: p.headline ?? p.event, expires: p.expires ?? '' }];
    });
  }, ttl, value => value);
  return { getFarmWeather, getSevereAlerts, fetchImpl };
}
