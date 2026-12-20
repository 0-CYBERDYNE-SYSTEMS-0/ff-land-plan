import { expect, it, vi } from 'vitest';
import { fetchSiteTerrainAndAerial, fetchUsTerrainAndAerial } from './terrainFetch';
import { buildFootprintGridSpec } from './utm';

const site = { farmId: 4, lat: 45.5101, lng: -122.6901, widthM: 64, heightM: 40 };
const image = () => new Response(new Blob(['aerial'], { type: 'image/jpeg' }));

// One little-endian F32 strip, with the IFD followed by aligned pixel data.
function dem(width: number, height: number) {
  const buf = new ArrayBuffer(100 + width * height * 4);
  const d = new DataView(buf);
  d.setUint16(0, 0x4949);
  d.setUint16(2, 42, true);
  d.setUint32(4, 8, true);
  const fields = [[256, width], [257, height], [258, 32], [273, 100], [279, width * height * 4], [339, 3]];
  d.setUint16(8, fields.length, true);
  fields.forEach(([tag, value], i) => {
    const at = 10 + i * 12;
    d.setUint16(at, tag, true);
    d.setUint16(at + 2, 4, true);
    d.setUint32(at + 4, 1, true);
    d.setUint32(at + 8, value, true);
  });
  const pixels = new Float32Array(buf, 100);
  pixels.fill(120);
  pixels.set([-501, 9001, NaN, 119]);
  return new Response(buf, { headers: { 'Content-Type': 'image/tiff' } });
}

it('avoids requests outside US coverage when fallback is disabled', async () => {
  const fetchImpl = vi.fn();
  expect(await fetchUsTerrainAndAerial({ ...site, lng: 2 }, { fetchImpl, allowGlobalFallback: false })).toMatchObject({ status: 'outside-coverage' });
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('uses identical UTM cell edges and derives sanitized terrain and a locked aerial', async () => {
  const urls: URL[] = [];
  const result = await fetchUsTerrainAndAerial({ ...site, restrictionDepthCm: 80 }, {
    fetchImpl: async input => {
      const url = new URL(String(input));
      if (url.hostname.startsWith('overpass')) return Response.json({ elements: [] });
      urls.push(url);
      return url.hostname.startsWith('elevation.') ? dem(64, 40) : image();
    },
  });
  expect(result.status).toBe('ok');
  expect(urls).toHaveLength(2);
  const g = buildFootprintGridSpec(site.lat, site.lng, 64, 40);
  for (const { searchParams: q } of urls) {
    expect(q.get('bboxSR')).toBe('32610');
    expect(q.get('imageSR')).toBe('32610');
    expect(q.get('bbox')?.split(',').map(Number)).toEqual([
      g.originEasting - 32, g.originNorthing - 20, g.originEasting + 32, g.originNorthing + 20,
    ]);
  }
  expect(urls[0].searchParams.get('size')).toBe('64,40');
  expect(urls[1].searchParams.get('size')).toBe('1024,640');
  expect(result.aerial?.meta).toMatchObject({
    source: 'usgs-naip', georefEpsg: 32610, scaleMetersPerPx: 0.0625, locked: true,
    opacity: 0.55, offsetXM: 0, offsetYM: 0, rotationDeg: 0,
  });
  expect(result.terrain).toMatchObject({
    minElevationM: 119, maxElevationM: 120, nodataCount: 3, resolutionWarning: null,
  });
  expect([...result.terrain!.heights.slice(0, 3)]).toEqual([NaN, NaN, NaN]);
  expect(result.terrain!.hydrology.seepScore).toHaveLength(64 * 40);
});

it('retains terrain on an aerial 404 without retrying', async () => {
  const fetchImpl = vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).includes('overpass')) return Response.json({ elements: [] });
    return String(url).includes('3DEP') ? dem(64, 40) : new Response(null, { status: 404 });
  });
  const result = await fetchUsTerrainAndAerial(site, { fetchImpl, retryBaseMs: 0, allowGlobalFallback: false });
  expect(result.status).toBe('partial');
  expect(result.terrain).toBeDefined();
  expect(result.aerial).toBeUndefined();
  expect(result.errors[0]).toMatch(/NAIP.*404/);
  expect(fetchImpl.mock.calls.filter(([url]) => String(url).includes('NAIP'))).toHaveLength(1);
});

it.each([503, 429])('retries %i once, retaining the aerial if the DEM is malformed', async status => {
  let attempts = 0;
  const result = await fetchUsTerrainAndAerial(site, {
    retryBaseMs: 0, allowGlobalFallback: false,
    fetchImpl: async url => {
      if (String(url).includes('3DEP')) return new Response('invalid');
      attempts++;
      return attempts === 2 ? image() : new Response(null, { status });
    },
  });
  expect(attempts).toBe(2);
  expect(result.status).toBe('partial');
  expect(result.aerial?.blob.size).toBe(6);
  expect(result.errors[0]).toMatch(/3DEP/);
});

it('limits network failures to two attempts per US source', async () => {
  const fetchImpl = vi.fn(async () => { throw new TypeError('offline'); });
  const result = await fetchUsTerrainAndAerial(site, { fetchImpl, retryBaseMs: 0, allowGlobalFallback: false });
  expect(fetchImpl).toHaveBeenCalledTimes(4);
  expect(result.status).toBe('error');
  expect(result.errors).toHaveLength(2);
});

it('aborts both in-flight requests without retries', async () => {
  const controller = new AbortController();
  const fetchImpl = vi.fn((_url: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_, reject) => {
    init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
  }));
  const pending = fetchUsTerrainAndAerial(site, { signal: controller.signal, fetchImpl });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it.each([
  [39, 20, 'small-plot'], [40, 20, null], [40, 10, 'small-plot'], [512, 50, null],
] as const)('checks resolution at %s × %s m', async (widthM, heightM, warning) => {
  const result = await fetchUsTerrainAndAerial({ ...site, widthM, heightM }, {
    fetchImpl: async url => String(url).includes('3DEP') ? dem(Math.min(widthM, 256), heightM) : image(),
  });
  expect(result.terrain?.resolutionWarning).toBe(warning);
});

it.each([2.6, -122.69])('uses the global grid and Esri at longitude %s when needed', async lng => {
  const urls: URL[] = [];
  const result = await fetchSiteTerrainAndAerial({ ...site, lng }, {
    fetchImpl: async input => {
      const url = new URL(String(input));
      urls.push(url);
      if (url.host.includes('overpass')) return Response.json({ elements: [] });
      if (url.host.includes('nationalmap')) return new Response(null, { status: 404 });
      return Response.json({ elevation: Array.from({ length: 100 }, (_, i) => i) });
    },
    stitchImpl: async () => ({
      blob: await image().blob(),
      meta: {
        source: 'esri-world-imagery', filename: 'Esri', naturalWidth: 640, naturalHeight: 400,
        scaleMetersPerPx: 0.1, opacity: 0.55, locked: true, offsetXM: 0, offsetYM: 0, rotationDeg: 0,
      },
    }),
  });
  expect(urls.filter(u => u.host.includes('nationalmap'))).toHaveLength(lng < 0 ? 2 : 0);
  const elevation = urls.filter(u => u.host === 'api.open-meteo.com');
  expect(elevation).toHaveLength(1);
  const lat = elevation[0].searchParams.get('latitude')!.split(',').map(Number);
  expect(lat).toHaveLength(100);
  expect(lat[0]).toBeGreaterThan(lat[99]);
  expect(result.status).toBe('ok');
  expect(result.terrain).toMatchObject({ source: 'open-meteo-dem', aerialSource: 'esri-world-imagery' });
  expect(result.terrain!.heights[0]).toBeCloseTo(90 * 0.5 / 40 + 9 * 0.5 / 64);
  expect(result.terrain!.heights[1] - result.terrain!.heights[0]).toBeCloseTo(9 / 64);
  expect(result.terrain!.features!.waypoints.map(w => w.kind)).toEqual(['high-point', 'low-spot']);
});

it('preserves a successful US aerial when only elevation needs fallback', async () => {
  const stitchImpl = vi.fn();
  const result = await fetchSiteTerrainAndAerial(site, {
    stitchImpl,
    fetchImpl: async url => {
      if (String(url).includes('NAIP')) return image();
      if (String(url).includes('3DEP')) return new Response('malformed');
      if (String(url).includes('overpass')) return Response.json({ elements: [] });
      return Response.json({ elevation: Array(100).fill(123) });
    },
  });
  expect(result.terrain).toMatchObject({ source: 'open-meteo-dem', aerialSource: 'usgs-naip' });
  expect(stitchImpl).not.toHaveBeenCalled();
  expect(result.terrain!.features!.waypoints).toEqual([]);
});

it('falls back after one 8 s 3DEP deadline while retaining NAIP', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce(() =>
    AbortSignal.abort(new DOMException('Deadline expired', 'TimeoutError')));
  try {
    const requests: string[] = [];
    const result = await fetchSiteTerrainAndAerial(site, {
      retryBaseMs: 0,
      fetchImpl: async (url, init) => {
        const host = new URL(String(url)).hostname;
        requests.push(host);
        init?.signal?.throwIfAborted();
        if (host.startsWith('elevation.')) return dem(64, 40);
        if (host.startsWith('imagery.')) return image();
        if (host.includes('overpass')) return Response.json({ elements: [] });
        return Response.json({ elevation: Array(100).fill(123) });
      },
    });
    expect(requests.filter(host => host.startsWith('elevation.'))).toHaveLength(1);
    expect(requests).toContain('api.open-meteo.com');
    expect(timeout.mock.calls.slice(0, 2)).toEqual([[8000], [8000]]);
    expect(result.terrain).toMatchObject({ source: 'open-meteo-dem', aerialSource: 'usgs-naip' });
  } finally {
    timeout.mockRestore();
  }
});
