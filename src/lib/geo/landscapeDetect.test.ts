import { expect, it, vi } from 'vitest';
import { detectFeaturesFromRgba, detectLandscapeFeatures, fetchOsmLandscapeFeatures } from './landscapeDetect';
import { buildFootprintGridSpec } from './utm';

const site = { lat: 40, lng: -105, widthM: 100, heightM: 80, georef: buildFootprintGridSpec(40, -105, 100, 80) };

it('detects bounded, deterministic dark canopy and a bright road with scene-local waypoints', () => {
  const pixels = new Uint8ClampedArray(100 * 100 * 4);
  for (let i = 0; i < 10000; i++) {
    const rgb = i >= 7000 && i < 7300 ? [220, 220, 220] : i % 100 < 50 ? [25, 75, 36] : [150, 135, 90];
    pixels.set([...rgb, 255], i * 4);
  }
  const scan = () => detectFeaturesFromRgba(pixels, 100, 100, 400, 400);
  const result = scan();
  expect(result.treeClusters).toHaveLength(60);
  expect(result.treeClusters).toEqual(scan().treeClusters);
  expect(result.treeClusters.every(t => t.xM < 0)).toBe(true);
  expect(result.hasForestEdge).toBe(true);
  expect(result.roads[0].points[0][1]).toBeGreaterThan(0);
  expect(result.waypoints.map(w => w.kind)).toEqual(['forest-edge', 'road-access']);
});

it('ignores uniform bright fields', () => {
  const result = detectFeaturesFromRgba(new Uint8ClampedArray(400).fill(255), 10, 10, 10, 10);
  expect(result.roads).toHaveLength(0);
  expect(result.treeClusters).toHaveLength(0);
});

it('rejects HTML, retries the second Overpass host and combines mapped features with DEM extrema', async () => {
  const geometry = [{ lat: 40.0001, lon: -105.0001 }, { lat: 39.9999, lon: -104.9999 }];
  const elements = [{ natural: 'wood' }, { highway: 'track' }, { waterway: 'stream' }, { building: 'yes' }]
    .map((tags, id) => ({ type: 'way', tags, geometry, id }));
  const fetchImpl = vi.fn(async (url: RequestInfo | URL) => String(url).includes('api.de')
    ? new Response('<html>busy</html>') : Response.json({ elements }));
  const result = await detectLandscapeFeatures({
    ...site, width: 2, height: 2, heights: new Float32Array([NaN, 8, 1, 4]),
  }, { fetchImpl });
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  expect(result.treeClusters[0].zM).toBeLessThan(0);
  expect(result.waterways).toHaveLength(1);
  expect(result.buildings).toHaveLength(1);
  expect(result.waypoints).toMatchObject([
    { kind: 'forest-edge' }, { kind: 'road-access' },
    { kind: 'high-point', xM: 25, zM: -20 }, { kind: 'low-spot', xM: -25, zM: 20 },
  ]);
});

it('degrades to an empty set offline without fabricating provenance', async () => {
  const result = await fetchOsmLandscapeFeatures(site, { fetchImpl: async () => { throw new Error('offline'); } });
  expect(result.provenance).toEqual([]);
  expect(result.waypoints).toEqual([]);
});
