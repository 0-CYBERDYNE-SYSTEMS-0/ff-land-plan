import { expect, it, vi } from 'vitest';
import { fetchUsTerrainAndAerial } from './terrainFetch';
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

it('avoids both requests outside US coverage', async () => {
  const fetchImpl = vi.fn();
  expect(await fetchUsTerrainAndAerial({ ...site, lng: 2 }, { fetchImpl })).toMatchObject({ status: 'outside-coverage' });
  expect(fetchImpl).not.toHaveBeenCalled();
});

it('uses identical UTM cell edges and derives sanitized terrain and a locked aerial', async () => {
  const urls: URL[] = [];
  const result = await fetchUsTerrainAndAerial({ ...site, restrictionDepthCm: 80 }, {
    fetchImpl: async input => {
      const url = new URL(String(input));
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
  const fetchImpl = vi.fn(async (url: RequestInfo | URL) =>
    String(url).includes('3DEP') ? dem(64, 40) : new Response(null, { status: 404 }));
  const result = await fetchUsTerrainAndAerial(site, { fetchImpl, retryBaseMs: 0 });
  expect(result.status).toBe('partial');
  expect(result.terrain).toBeDefined();
  expect(result.aerial).toBeUndefined();
  expect(result.errors[0]).toMatch(/NAIP.*404/);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});

it('retries 503 and 429, retaining the aerial if the DEM is malformed', async () => {
  let attempts = 0;
  const result = await fetchUsTerrainAndAerial(site, {
    retryBaseMs: 0,
    fetchImpl: async url => {
      if (String(url).includes('3DEP')) return new Response('invalid');
      attempts++;
      return attempts === 3 ? image() : new Response(null, { status: attempts === 1 ? 503 : 429 });
    },
  });
  expect(attempts).toBe(3);
  expect(result.status).toBe('partial');
  expect(result.aerial?.blob.size).toBe(6);
  expect(result.errors[0]).toMatch(/3DEP/);
});

it('limits network failures to three attempts per source', async () => {
  const fetchImpl = vi.fn(async () => { throw new TypeError('offline'); });
  const result = await fetchUsTerrainAndAerial(site, { fetchImpl, retryBaseMs: 0 });
  expect(fetchImpl).toHaveBeenCalledTimes(6);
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
