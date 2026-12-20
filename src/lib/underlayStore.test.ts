import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory, IDBObjectStore as FakeIDBObjectStore } from 'fake-indexeddb';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('underlayStore media persistence and workspace backup/restore', () => {
  it('saves, updates metadata, loads, and deletes 2D blueprint underlays in IndexedDB', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = await import('./underlayStore');

    const blob = new Blob(['fake-png-bytes'], { type: 'image/png' });
    const meta = {
      filename: 'backyard-aerial.png',
      opacity: 0.55,
      scaleMetersPerPx: 0.02,
      offsetXM: 0.5,
      offsetYM: 0.25,
      rotationDeg: 0,
      locked: false,
      naturalWidth: 800,
      naturalHeight: 600,
    };

    await store.saveUnderlayBlob(7, blob, meta);
    const loaded = await store.loadUnderlayBlob(7);
    expect(loaded).not.toBeNull();
    expect(loaded!.farmId).toBe(7);
    expect(loaded!.meta).toEqual(meta);
    expect(loaded!.blob.size).toBe(blob.size);

    const updated = await store.updateUnderlayMeta(7, { opacity: 0.8, locked: true });
    expect(updated?.opacity).toBe(0.8);
    expect(updated?.locked).toBe(true);

    const reloaded = await store.loadUnderlayBlob(7);
    expect(reloaded?.meta.opacity).toBe(0.8);
    expect(reloaded?.meta.locked).toBe(true);

    await store.deleteUnderlayBlob(7);
    expect(await store.loadUnderlayBlob(7)).toBeNull();
  });

  it('falls back gracefully to in-memory storage when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = await import('./underlayStore');

    await store.saveVoiceNote(3, {
      id: 'vn-1',
      createdAt: '2026-06-01T10:00:00.000Z',
      transcript: 'Watered tomatoes 20 mm',
      parsedSummary: 'irrigate 20 mm',
    });
    await store.saveVoiceNote(3, {
      id: 'vn-2',
      createdAt: '2026-06-02T10:00:00.000Z',
      transcript: 'Harvested 2 lbs basil',
    });

    const notes = await store.listVoiceNotes(3);
    expect(notes.map((n) => n.id)).toEqual(['vn-2', 'vn-1']);

    await store.deleteVoiceNote('vn-2');
    expect((await store.listVoiceNotes(3)).map((n) => n.id)).toEqual(['vn-1']);
  });

  it('exports and restores a full workspace backup across localStorage and ff-pro-data IndexedDB stores', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    vi.stubGlobal('window', new EventTarget());

    const db = await import('./db');
    const store = await import('./underlayStore');

    storage.setItem('ff-pro:v1', JSON.stringify({
      sampleDataInitialized: true,
      farms: [{ id: 10, name: 'Oak Ridge', lat: 45.5, lng: -122.6, areHa: 0.1, soilType: 'loam', createdAt: '2026-01-01T00:00:00.000Z', description: null }],
      plans: { 10: { farmId: 10, widthM: 8, heightM: 6, cellM: 0.25, allowOutsideBeds: true, planting: { '1,1': 1 }, ground: {}, updatedAt: '2026-06-01T00:00:00.000Z' } },
      simRuns: [],
    }));
    storage.setItem('ff-pro:idb-runs-authoritative:v1', '1');

    await db.putRecord('runs', 'run:10:a', { id: 'run:10:a', farmId: 10, label: 'Spring baseline' });
    await db.putRecord('observations', 'obs:1', { id: 'obs:1', farmId: 10, metric: 'airTempC', value: 22, unit: '°C', date: '2026-06-01', source: 'csv' });
    await db.putRecord('seasons', 'season:10:2026', { id: 'season:10:2026', farmId: 10, year: 2026 });
    await db.putRecord('calibrations', 'env:10:1', { environmentId: 'env:10:1', farmId: 10, revision: 1 });

    const backupJson = await store.exportWorkspaceBackup();

    // Wipe storage + IndexedDB, then restore cleanly.
    storage.clear();
    await db.clearRecords('runs');
    await db.clearRecords('observations');
    await db.clearRecords('seasons');
    await db.clearRecords('calibrations');

    const summary = await store.importWorkspaceBackup(backupJson);
    expect(summary).toEqual({ farms: 1, runs: 1, observations: 1 });

    const restoredApp = JSON.parse(storage.getItem('ff-pro:v1')!);
    expect(restoredApp.farms[0].name).toBe('Oak Ridge');
    expect(storage.getItem('ff-pro:idb-runs-authoritative:v1')).toBe('1');
    expect(await db.getRecord('runs', 'run:10:a')).toMatchObject({ label: 'Spring baseline' });
    expect(await db.getRecord('observations', 'obs:1')).toMatchObject({ value: 22 });
    expect(await db.getRecord('seasons', 'season:10:2026')).toMatchObject({ year: 2026 });
    expect(await db.getRecord('calibrations', 'env:10:1')).toMatchObject({ revision: 1 });
  });

  it('rejects invalid backup JSON without mutating existing data', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
    storage.setItem('ff-pro:v1', JSON.stringify({ farms: [], plans: {} }));

    const store = await import('./underlayStore');
    await expect(store.importWorkspaceBackup('not json')).rejects.toThrow(/valid JSON/i);
    await expect(store.importWorkspaceBackup('{"foo":"bar"}')).rejects.toThrow(/Unrecognized backup/i);
    expect(storage.getItem('ff-pro:v1')).toBe(JSON.stringify({ farms: [], plans: {} }));
  });

  it('saves, lists, counts, and deletes captured photos and cleans up farm media on delete', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = await import('./underlayStore');

    const p1 = await store.saveCapturedPhoto(5, {
      id: 'photo:1',
      createdAt: '2026-06-01T08:00:00.000Z',
      filename: 'bed-a.png',
      blob: new Blob(['a'], { type: 'image/png' }),
      latitude: 45.5,
      longitude: -122.6,
    });
    const p2 = await store.saveCapturedPhoto(5, {
      id: 'photo:2',
      createdAt: '2026-06-02T08:00:00.000Z',
      filename: 'bed-b.png',
      blob: new Blob(['bb'], { type: 'image/png' }),
    });
    const other = await store.saveCapturedPhoto(6, {
      id: 'photo:other',
      createdAt: '2026-06-02T08:00:00.000Z',
      filename: 'other.png',
      blob: new Blob(['c'], { type: 'image/png' }),
    });
    expect(p1.persisted).toBe(true);
    expect(p2.storage).toBe('indexeddb');
    expect(other.persisted).toBe(true);

    await store.saveVoiceNote(5, { id: 'note:5', createdAt: '2026-06-02T09:00:00.000Z', transcript: 'Checked soil' });
    await store.saveUnderlayBlob(5, new Blob(['u'], { type: 'image/png' }), {
      filename: 'map.png',
      opacity: 0.5,
      scaleMetersPerPx: 0.01,
      offsetXM: 0,
      offsetYM: 0,
      rotationDeg: 0,
      locked: false,
      naturalWidth: 100,
      naturalHeight: 100,
    });

    expect((await store.listCapturedPhotos(5)).map((p) => p.id)).toEqual(['photo:2', 'photo:1']);
    const { saveTerrain, loadTerrain } = await import('./geo/terrainStore');
    const { computeHydrology } = await import('./geo/hydrology');
    const { buildFootprintGridSpec } = await import('./geo/utm');
    const heights = new Float32Array(4);
    await saveTerrain({
      version: 1, farmId: 5, source: 'usgs-3dep', fetchedAt: '2026-06-02T09:00:00.000Z',
      georef: buildFootprintGridSpec(40, -105, 2, 2), width: 2, height: 2, heights,
      minElevationM: 0, maxElevationM: 0, nodataCount: 0, resolutionWarning: 'small-plot',
      hydrology: computeHydrology(heights, 2, 2, 1, 1),
    });
    expect(await loadTerrain(5)).not.toBeNull();
    expect(await store.countLocalMedia()).toEqual({ underlays: 1, voiceNotes: 1, photos: 3, total: 5 });

    await store.deleteCapturedPhoto('photo:1');
    expect((await store.listCapturedPhotos(5)).map((p) => p.id)).toEqual(['photo:2']);

    await store.deleteFarmMedia(5);
    expect(await loadTerrain(5)).toBeNull();
    expect(await store.listCapturedPhotos(5)).toEqual([]);
    expect(await store.listVoiceNotes(5)).toEqual([]);
    expect(await store.loadUnderlayBlob(5)).toBeNull();
    // Other farm's photo stays intact.
    expect((await store.listCapturedPhotos(6)).map((p) => p.id)).toEqual(['photo:other']);
  });

  it('reports persisted: false when falling back to in-memory media storage', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const store = await import('./underlayStore');

    const saved = await store.saveCapturedPhoto(9, {
      id: 'photo:mem',
      createdAt: '2026-06-03T08:00:00.000Z',
      filename: 'volatile.png',
      blob: new Blob(['x'], { type: 'image/png' }),
    });
    expect(saved.persisted).toBe(false);
    expect(saved.storage).toBe('memory');

    const underlayStatus = await store.saveUnderlayBlobWithStatus(9, new Blob(['y'], { type: 'image/png' }), {
      filename: 'volatile-map.png',
      opacity: 0.5,
      scaleMetersPerPx: 0.01,
      offsetXM: 0,
      offsetYM: 0,
      rotationDeg: 0,
      locked: false,
      naturalWidth: 10,
      naturalHeight: 10,
    });
    expect(underlayStatus).toEqual({ persisted: false, storage: 'memory' });
  });

  it('keeps open-DB put-failure fallback records readable until deleted', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = await import('./underlayStore');
    const persisted = await store.saveCapturedPhoto(12, {
      id: 'photo:idb',
      createdAt: '2026-06-01T08:00:00.000Z',
      filename: 'ok.png',
      blob: new Blob(['ok'], { type: 'image/png' }),
    });
    expect(persisted.persisted).toBe(true);

    const origPut = FakeIDBObjectStore.prototype.put;
    vi.spyOn(FakeIDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (this.name === 'photos') throw new DOMException('Quota exceeded', 'QuotaExceededError');
      return origPut.call(this, value, key);
    });

    const fallback = await store.saveCapturedPhoto(12, {
      id: 'photo:quota',
      createdAt: '2026-06-02T08:00:00.000Z',
      filename: 'full.png',
      blob: new Blob(['full'], { type: 'image/png' }),
    });
    expect(fallback.persisted).toBe(false);
    expect(fallback.storage).toBe('memory');
    expect((await store.listCapturedPhotos(12)).map((p) => p.id)).toEqual(['photo:quota', 'photo:idb']);
    expect((await store.countLocalMedia()).photos).toBe(2);

    await store.deleteCapturedPhoto('photo:quota');
    expect((await store.listCapturedPhotos(12)).map((p) => p.id)).toEqual(['photo:idb']);
  });
});
