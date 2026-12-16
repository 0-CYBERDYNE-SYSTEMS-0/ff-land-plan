import type { ObservationInput } from '@/types';
import { fetchFarmWeather, type FarmWeather } from '../weather';

export interface WeatherProvider {
  id: string;
  fetchFarmWeather(lat: number, lng: number): Promise<FarmWeather>;
}

export const openMeteoProvider: WeatherProvider = { id: 'open-meteo', fetchFarmWeather };

export interface StationFeedAdapter {
  id: string;
  parse(input: unknown, farmId: number): ObservationInput[];
}

export interface NwsAlert {
  id: string;
  event: string;
  headline: string;
  severity: string;
  expires: string;
}

interface Band {
  p10: number;
  p50: number;
  p90: number;
}

export interface EnsembleDay {
  date: string;
  tempC: Band;
  precipMm: Band;
}

// Keep optional network layers out of the persistent farm store.
function cachedFeed<T>(minutes: number, load: (lat: number, lng: number) => Promise<T[]>) {
  const cache = new Map<string, { until: number; rows: T[] }>();
  return async (lat: number, lng: number): Promise<T[]> => {
    const key = `${lat},${lng}`;
    const hit = cache.get(key);
    if (hit && hit.until > Date.now()) return hit.rows;
    try {
      const rows = await load(lat, lng);
      for (const [k, entry] of cache) if (entry.until <= Date.now()) cache.delete(k);
      cache.set(key, { until: Date.now() + minutes * 60_000, rows });
      return rows;
    } catch {
      return [];
    }
  };
}

export const fetchNwsAlerts = cachedFeed<NwsAlert>(30, async (lat, lng) => {
  // Broad envelope including Alaska, Hawaii and US island territories.
  if (lat < -15 || lat > 72 || (lng > -64 && lng < 144)) return [];
  const res = await fetch(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lng.toFixed(4)}`);
  if (!res.ok) throw new Error(res.statusText);
  const { features } = await res.json() as {
    features: { id?: string; properties?: Partial<NwsAlert> }[];
  };
  return features.flatMap(({ id, properties: p }) => {
    const key = p?.id ?? id;
    if (!key || !p?.event || (p.severity !== 'Severe' && p.severity !== 'Extreme')) return [];
    return [{ id: key, event: p.event, severity: p.severity, headline: p.headline ?? p.event, expires: p.expires ?? '' }];
  });
});

function percentiles(members: (number | null)[][], i: number): Band | null {
  const values = members.map(m => m[i]).filter((v): v is number => Number.isFinite(v)).sort((a, b) => a - b);
  if (!values.length) return null;
  const at = (p: number) => {
    const index = p * (values.length - 1);
    const lo = Math.floor(index);
    return values[lo] + (values[Math.ceil(index)] - values[lo]) * (index - lo);
  };
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

export const fetchEnsembleForecast = cachedFeed<EnsembleDay>(120, async (lat, lng) => {
  const res = await fetch(
    `https://ensemble-api.open-meteo.com/v1/ensemble?latitude=${lat}&longitude=${lng}` +
    '&models=gfs_seamless&forecast_days=16&timezone=auto&daily=temperature_2m_mean,precipitation_sum',
  );
  if (!res.ok) throw new Error(res.statusText);
  const { daily } = await res.json() as { daily: Record<string, unknown> };
  if (!Array.isArray(daily.time)) return [];
  const members = (name: string) => Object.keys(daily)
    .filter(k => k === name || k.startsWith(name + '_member'))
    .map(k => daily[k])
    .filter((values): values is (number | null)[] => Array.isArray(values));
  const temperatures = members('temperature_2m_mean');
  const rain = members('precipitation_sum');
  return daily.time.slice(0, 16).flatMap((date, i) => {
    if (typeof date !== 'string') return [];
    const tempC = percentiles(temperatures, i);
    const precipMm = percentiles(rain, i);
    return tempC && precipMm ? [{ date, tempC, precipMm }] : [];
  });
});
