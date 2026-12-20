import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { StoredTerrain } from './terrainStore';

function makeSampleTerrain(farmId = 4, overrides?: Partial<StoredTerrain>): StoredTerrain {
  const n = 4;
  return {
    version: 1,
    farmId,
    source: 'usgs-3dep',
    fetchedAt: '2026-12-18T12:00:00.000Z',
    georef: {
      epsg: 32610,
      utmZone: 10,
      hemisphere: 'N',
      originLat: 45.5101,
      originLng: -122.6901,
      originEasting: 524180,
      originNorthing: 5039660,
      widthM: 40,
      heightM: 24,
      xStepM: 20,
      yStepM: 12,
    },
    width: 2,
    height: 2,
    heights: new Float32Array([100.5, 100.2, 99.8, 99.5]),
    minElevationM: 99.5,
    maxElevationM: 100.5,
    nodataCount: 0,
    resolutionWarning: null,
    hydrology: {
      slopeDeg: new Float32Array(n).fill(2.5),
      aspectDeg: new Float32Array(n).fill(135),
      flowAreaM2: new Float32Array([240, 480, 480, 960]),
      twi: new Float32Array(n).fill(6.2),
      twiPct: new Float32Array([0, 0.33, 0.66, 1]),
      pondingDepthM: new Float32Array([0, 0.1, 0, 0]),
      relElev01: new Float32Array([1, 0.7, 0.3, 0]),
      seepScore: null,
      maxSlopeDeg: 2.5,
      maxPondingM: 0.1,
      maxFlowAreaM2: 960,
    },
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('terrainStore', () => {
  it('saves, loads, deletes, and clears terrain records in IndexedDB', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = await import('./terrainStore');

    const record = makeSampleTerrain(4);
    await store.saveTerrain(record);

    const loaded = await store.loadTerrain(4);
    expect(loaded).not.toBeNull();
    expect(loaded!.farmId).toBe(4);
    expect(loaded!.source).toBe('usgs-3dep');
    expect(loaded!.georef).toEqual(record.georef);
    expect(Array.from(loaded!.heights)).toEqual(Array.from(record.heights));
    expect(Array.from(loaded!.hydrology.flowAreaM2)).toEqual([240, 480, 480, 960]);
    expect(loaded!.hydrology.seepScore).toBeNull();

    const other = makeSampleTerrain(7, {
      hydrology: {
        ...record.hydrology,
        seepScore: new Float32Array([0.1, 0.2, 0.3, 0.4]),
      },
    });
    await store.saveTerrain(other);
    expect((await store.loadTerrain(7))?.hydrology.seepScore).toHaveLength(4);

    await store.deleteTerrain(4);
    expect(await store.loadTerrain(4)).toBeNull();
    expect(await store.loadTerrain(7)).not.toBeNull();

    await store.clearTerrainCache();
    expect(await store.loadTerrain(7)).toBeNull();
  });

  it('falls back cleanly to an in-memory Map when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = await import('./terrainStore');

    const record = makeSampleTerrain(2);
    await store.saveTerrain(record);
    const loaded = await store.loadTerrain(2);
    expect(loaded?.farmId).toBe(2);
    expect(Array.from(loaded!.heights)).toEqual(Array.from(record.heights));

    await store.deleteTerrain(2);
    expect(await store.loadTerrain(2)).toBeNull();

    await store.saveTerrain(makeSampleTerrain(3));
    await store.clearTerrainCache();
    expect(await store.loadTerrain(3)).toBeNull();
  });

  it('dispatches ff-terrain-updated CustomEvent on window when saved or deleted', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    const events: number[] = [];
    win.addEventListener('ff-terrain-updated', (event) => {
      events.push((event as CustomEvent<{ farmId: number }>).detail.farmId);
    });

    const store = await import('./terrainStore');
    await store.saveTerrain(makeSampleTerrain(9));
    await store.deleteTerrain(9);

    expect(events).toEqual([9, 9]);
  });

  it('evaluates isTerrainStale thresholds for origin and footprint changes', async () => {
    const store = await import('./terrainStore');
    const record = makeSampleTerrain(1);
    const { originLat, originLng, widthM, heightM } = record.georef;

    // Exact match and within tolerance are not stale.
    expect(store.isTerrainStale(record, originLat, originLng, widthM, heightM)).toBe(false);
    expect(store.isTerrainStale(record, originLat + 0.00009, originLng, widthM, heightM)).toBe(false);
    expect(store.isTerrainStale(record, originLat, originLng - 0.00009, widthM + 0.5, heightM - 0.5)).toBe(false);

    // Exceeding any tolerance marks stale.
    expect(store.isTerrainStale(record, originLat + 0.00011, originLng, widthM, heightM)).toBe(true);
    expect(store.isTerrainStale(record, originLat, originLng - 0.00011, widthM, heightM)).toBe(true);
    expect(store.isTerrainStale(record, originLat, originLng, widthM + 0.51, heightM)).toBe(true);
    expect(store.isTerrainStale(record, originLat, originLng, widthM, heightM - 0.51)).toBe(true);

    // Non-finite inputs are stale.
    expect(store.isTerrainStale(record, Number.NaN, originLng, widthM, heightM)).toBe(true);
    expect(store.isTerrainStale(record, originLat, originLng, Number.POSITIVE_INFINITY, heightM)).toBe(true);
  });

  it('updates earthworks and features on an existing terrain record and dispatches events', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const win = new EventTarget();
    vi.stubGlobal('window', win);
    const events: number[] = [];
    win.addEventListener('ff-terrain-updated', (event) => {
      events.push((event as CustomEvent<{ farmId: number }>).detail.farmId);
    });

    const store = await import('./terrainStore');
    expect(await store.saveTerrainEarthworks(42, null)).toBeNull();
    expect(await store.saveTerrainFeatures(42, null)).toBeNull();

    await store.saveTerrain(makeSampleTerrain(42));
    const ew = {
      version: 1 as const,
      strokes: [{ id: 's1', tool: 'pond' as const, points: [[0, 0]] as Array<[number, number]>, radiusM: 4, depthOrHeightM: 1, createdAt: '2026-12-20T00:00:00Z' }],
      redoStack: [],
      updatedAt: '2026-12-20T00:00:00Z',
    };
    const updatedEw = await store.saveTerrainEarthworks(42, ew);
    expect(updatedEw?.earthworks?.strokes).toHaveLength(1);

    const features = {
      version: 1 as const,
      detectedAt: '2026-12-20T00:00:00Z',
      provenance: ['satellite-canopy' as const],
      treeClusters: [],
      roads: [],
      waterways: [],
      buildings: [],
      waypoints: [],
      hasForestEdge: false,
    };
    const updatedFt = await store.saveTerrainFeatures(42, features);
    expect(updatedFt?.features?.provenance).toEqual(['satellite-canopy']);
    expect((await store.loadTerrain(42))?.earthworks?.strokes[0]?.id).toBe('s1');
    expect((await store.loadTerrain(42))?.features?.version).toBe(1);
    expect(events).toEqual([42, 42, 42]);
  });
});
