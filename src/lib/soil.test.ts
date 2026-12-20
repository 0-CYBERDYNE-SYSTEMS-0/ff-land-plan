import { afterEach, expect, it, vi } from 'vitest';
import { fetchSoilProfile, integrateRootZoneAwcMm } from './soil';

afterEach(() => vi.unstubAllGlobals());

it('replaces v1 with the top component, sorted by depth, without changing surface inputs', async () => {
  const cache = new Map([['ff-pro:soil:45.51,-122.69', JSON.stringify({ v: 1, p: { name: 'old' } })]]);
  vi.stubGlobal('localStorage', { getItem: cache.get.bind(cache), setItem: cache.set.bind(cache) });
  const request = vi.fn(async (_url: string, init: RequestInit) => {
    expect(String(init.body)).toContain('format=JSON%2BCOLUMNNAME');
    return Response.json({ Table: [
      ['mukey', 'muname', 'cokey', 'comppct_r', 'hzdept_r', 'hzdepb_r', 'awc_r', 'om_r', 'ksat_r', 'hydclprs'],
      ['8', 'Loam', '1', '10', '0', '60', '.8', '9', null, '0'],
      ['8', 'Loam', '10', '45', '0', '30', '.7', '8', null, '0'],
      ['8', 'Loam', '2', '45', '10', '40', '.1', '2', null, '0'],
      ['8', 'Loam', '2', '45', '0', '10', '.15', '4', '2', '0'],
    ] });
  });
  vi.stubGlobal('fetch', request);
  const p = await fetchSoilProfile(45.51, -122.69);
  expect(p).toMatchObject({ awcMmPerCm: 1.5, organicMatterPct: 4, ksatUmPerS: 2, hydricPct: 0 });
  const layers = p!.horizons!;
  expect(layers.map(h => h.topCm)).toEqual([0, 10]);
  expect(integrateRootZoneAwcMm(layers, 25)).toBe(30);
  expect(integrateRootZoneAwcMm(layers, 0)).toBeNull();
  expect(integrateRootZoneAwcMm([{ ...layers[0], awcMmPerCm: null }], 5)).toBeNull();
  expect(JSON.parse([...cache.values()][0])).toEqual({ v: 2, p });
  expect(await fetchSoilProfile(45.51, -122.69)).toEqual(p);
  expect(request).toHaveBeenCalledTimes(1);
});

it('handles XML SDA failures and unavailable global services', async () => {
  vi.stubGlobal('fetch', async () => new Response('<ServiceExceptionReport/>'));
  expect(await fetchSoilProfile(40, -105)).toBeNull();
});

// Single signed 16-bit sample, inline SHORT fields and one uncompressed strip.
function tile(sample: number) {
  const buf = new ArrayBuffer(92);
  const words = new Uint16Array(buf);
  words.set([0x4949, 42, 8, 0, 6]);
  [[256, 1], [257, 1], [258, 16], [273, 90], [279, 2], [339, 2]].forEach(([id, value], i) => {
    words.set([id, 3, 1, 0, value, 0], 5 + 6 * i);
  });
  words[45] = sample;
  return new Response(buf);
}

it('merges WCS units with classification while leaving replay inputs null', async () => {
  const samples: Record<string, number> = { phh2o: 53, sand: 400, silt: 350, clay: 250, soc: 124 };
  const request = vi.fn(async (url: string) => {
    if (url.includes('classification')) return Response.json({ wrb_class_name: 'Cambisols' });
    const params = new URL(url).searchParams;
    expect(params.getAll('SUBSET')).toHaveLength(2);
    const id = params.get('COVERAGEID')!;
    expect(id).toMatch(/_0-5cm_mean$/);
    return tile(samples[id.split('_')[0]]);
  });
  vi.stubGlobal('fetch', request);
  expect(await fetchSoilProfile(48.4, 2.6)).toMatchObject({
    name: 'Cambisols', propertiesSource: 'soilgrids-wcs', ph: 5.3, organicCarbonGkg: 12.4,
    texture: { sandPct: 40, siltPct: 35, clayPct: 25 }, organicMatterPct: null, awcMmPerCm: null,
  });
  expect(request).toHaveBeenCalledTimes(6);
});

it.each([false, true])('keeps the class when WCS fails or has empty texture (offline=%s)', async offline => {
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.includes('classification')) return Response.json({ usda_class_name: 'Alfisols' });
    if (offline || url.includes('soc_')) throw new Error('unavailable');
    return tile(0);
  });
  expect(await fetchSoilProfile(-33, 151)).toMatchObject({
    name: 'Alfisols', propertiesSource: 'soilgrids-class-only', texture: null, ph: null,
  });
});

it('preserves surface inputs even when the layer lacks a bottom depth for integration', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ Table: [
    ['muname', 'mukey', 'cokey', 'hzdept_r', 'hzdepb_r', 'awc_r', 'om_r'],
    ['Loam', '3', '8', 0, null, 0.23, 6],
    ['Loam', '3', '8', 10, 45, 0.1, 1],
  ] }));
  expect(await fetchSoilProfile(40, -105)).toMatchObject({
    awcMmPerCm: 2.3, organicMatterPct: 6, horizons: [{ topCm: 10, bottomCm: 45 }],
  });
});
