import { afterEach, describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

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
});
