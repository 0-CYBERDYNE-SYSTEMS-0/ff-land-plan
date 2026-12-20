import { afterEach, expect, it, vi } from 'vitest';
import { searchPlaces } from './geocode';

afterEach(() => vi.unstubAllGlobals());

it('parses coordinate pairs locally and rejects impossible coordinates', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const text of ['45.5101, -122.6901', '45.5101 -122.6901']) {
    expect(await searchPlaces(text)).toMatchObject([{ latitude: 45.5101, longitude: -122.6901 }]);
  }
  expect(await searchPlaces('91,0')).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(['both', 'city', 'address'])('merges results with %s available', async mode => {
  const hit = { place_id: 3, display_name: 'Boulder, Colorado', lat: '40', lon: '-105' };
  const fetch = vi.fn(async (url: URL | string) => {
    if (String(url).includes('nominatim')) {
      if (mode === 'city') throw new Error('offline');
      return Response.json([hit, { ...hit, place_id: 4, lat: '40.1', display_name: 'Main Street' }]);
    }
    if (mode === 'address') return new Response(null, { status: 503 });
    return Response.json({ results: [{ id: 3, name: 'Boulder', latitude: 40, longitude: -105 }] });
  });
  vi.stubGlobal('fetch', fetch);
  const results = await searchPlaces('Boulder');
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(results.map(r => r.id)).toEqual(mode === 'city' ? [3] : mode === 'address' ? [-3, -4] : [3, -4]);
});
