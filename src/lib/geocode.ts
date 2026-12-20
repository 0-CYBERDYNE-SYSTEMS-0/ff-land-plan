// Explicit searches only. Open-Meteo places and OpenStreetMap addresses via Nominatim.

export interface GeocodeResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation: number | null;
  country: string | null;
  admin1: string | null; // state/region
}

async function places(query: string): Promise<GeocodeResult[]> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search');
  url.searchParams.set('name', query.trim());
  url.searchParams.set('count', '6');
  url.searchParams.set('language', 'en');
  url.searchParams.set('format', 'json');
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Geocoding failed: ${res.status}`);
  const json = (await res.json()) as { results?: GeocodeResult[] };
  return (json.results ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    latitude: r.latitude,
    longitude: r.longitude,
    elevation: r.elevation ?? null,
    country: r.country ?? null,
    admin1: r.admin1 ?? null,
  }));
}

interface AddressHit {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: { state?: string; country?: string };
}

async function addresses(query: string): Promise<GeocodeResult[]> {
  const params = new URLSearchParams({ format: 'json', limit: '5', addressdetails: '1', q: query });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return [];
  const hits: AddressHit[] = await res.json();
  return hits.map(hit => ({
    id: -Number(hit.place_id), name: hit.display_name,
    latitude: Number(hit.lat), longitude: Number(hit.lon), elevation: null,
    country: hit.address?.country ?? null, admin1: hit.address?.state ?? null,
  }));
}

export async function searchPlaces(query: string): Promise<GeocodeResult[]> {
  const text = query.trim();
  if (text.length < 2) return [];
  const pair = /^([+-]?\d+(?:\.\d+)?)(?:\s*,\s*|\s+)([+-]?\d+(?:\.\d+)?)$/.exec(text);
  if (pair) {
    const latitude = Number(pair[1]);
    const longitude = Number(pair[2]);
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return [];
    return [{ id: 0, name: `${latitude}, ${longitude}`, latitude, longitude, elevation: null, country: null, admin1: null }];
  }
  const [cities, streets] = await Promise.all([places(text).catch(() => []), addresses(text).catch(() => [])]);
  const results: GeocodeResult[] = [];
  for (const hit of [...cities, ...streets]) {
    if (!hit.name || !(Math.abs(hit.latitude) <= 90 && Math.abs(hit.longitude) <= 180)) continue;
    if (results.some(r => Math.abs(r.latitude - hit.latitude) < 0.0001 && Math.abs(r.longitude - hit.longitude) < 0.0001)) continue;
    results.push(hit);
  }
  return results;
}
