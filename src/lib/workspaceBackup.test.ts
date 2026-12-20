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

function setupBrowserGlobals() {
  const idb = new IDBFactory();
  const storage = new MemoryStorage();
  const windowTarget = new EventTarget();
  vi.stubGlobal('indexedDB', idb);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  vi.stubGlobal('window', windowTarget);
  return { idb, storage, windowTarget };
}

function makeBaseLocalState(overrides: Record<string, unknown> = {}) {
  return {
    sampleDataInitialized: true,
    demoSeedsVersion: 1,
    deletedSampleFarmIds: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    farms: [
      {
        id: 10,
        name: 'Cedar Patch',
        lat: 45.5,
        lng: -122.6,
        areHa: 0.01,
        soilType: 'loam',
        createdAt: '2026-01-01',
        description: null,
      },
    ],
    customCrops: [
      {
        id: 1001,
        name: 'Heirloom Pea',
        category: 'vegetable',
        spacingCm: 15,
        daysToMaturity: 60,
        sun: 'full',
        water: 'medium',
        minTempC: 4,
        maxTempC: 24,
        yieldKgPerPlant: 0.25,
        isCustom: true,
      },
    ],
    plans: {
      10: {
        farmId: 10,
        widthM: 6,
        heightM: 4,
        cellM: 0.25,
        allowOutsideBeds: true,
        planting: { '1,1': 1001 },
        ground: {},
        updatedAt: '2026-06-01',
      },
    },
    sites: {},
    selectedEnvironmentIds: {},
    simRuns: [],
    counters: { farm: 11, crop: 1002, sensor: 1, reading: 100, sim: 1 },
    ...overrides,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('workspaceBackup protocol (B-01..B-10, synthetic/fault tests)', () => {
  it('B-01: round-trips personal garden, custom crop, and metadata with semantic equality', async () => {
    const { storage } = setupBrowserGlobals();
    storage.setItem('ff-pro:v1', JSON.stringify(makeBaseLocalState()));
    storage.setItem('ff-pro:idb-runs-authoritative:v1', '1');
    storage.setItem('unrelated-origin-key', 'keep-me');

    const db = await import('./db');
    await db.putRecord('runs', 'run:10:a', { id: 'run:10:a', farmId: 10, mode: 'independent', label: 'Base' });
    await db.putRecord('observations', 'obs:10:1', {
      id: 'obs:10:1',
      farmId: 10,
      metric: 'airTempC',
      value: 21.5,
      date: '2026-06-02',
      source: 'csv',
      evidenceOrigin: 'measured',
      datasetId: 'site-log-1',
    });
    await db.putRecord('observations', 'obs:10:syn', {
      id: 'obs:10:syn',
      farmId: 10,
      metric: 'airTempC',
      value: 20,
      date: '2026-06-03',
      source: 'csv',
      evidenceOrigin: 'synthetic',
    });

    const wb = await import('./workspaceBackup');
    const exported1 = await wb.exportWorkspaceBundle();
    expect(exported1.bundle.format).toBe('farmfriend-workspace');
    expect(exported1.bundle.version).toBe(2);
    expect(exported1.bundle.containsUnsavedChanges).toBe(false);
    expect(exported1.bundle.mediaExcludedNote).toMatch(/ff-pro-media/);
    expect(exported1.json).not.toContain('unrelated-origin-key');

    // Fresh profile
    vi.resetModules();
    const fresh = setupBrowserGlobals();
    fresh.storage.setItem('unrelated-origin-key', 'fresh-keep');
    const wbFresh = await import('./workspaceBackup');
    const dbFresh = await import('./db');

    const preview = wbFresh.previewWorkspaceBackup(exported1.json);
    expect(preview.ok).toBe(true);
    if (preview.ok) {
      expect(preview.summary.farms).toBe(1);
      expect(preview.summary.runs).toBe(1);
      expect(preview.summary.observations).toBe(2);
      expect(preview.summary.observationOrigins).toEqual({
        measured: 1,
        synthetic: 1,
        'reference-model': 0,
        unknown: 0,
      });
      expect(preview.summary.evidenceReferences).toBe(1);
    }

    await wbFresh.restoreWorkspaceBackup(exported1.json);
    expect(fresh.storage.getItem('unrelated-origin-key')).toBe('fresh-keep');
    expect(await dbFresh.getRecord('runs', 'run:10:a')).toMatchObject({ mode: 'independent', label: 'Base' });
    const exported2 = await wbFresh.exportWorkspaceBundle();
    expect(wbFresh.canonicalizeBackupForComparison(exported2.json)).toBe(
      wbFresh.canonicalizeBackupForComparison(exported1.json),
    );
  });

  it('B-02: preserves all 9 worlds, all 5 stores, non-id IDB keys, and rejects unknown required stores', async () => {
    const { storage } = setupBrowserGlobals();
    const db = await import('./db');
    // Default seeded state contains 9 worlds; add non-id keys across all 5 stores.
    await db.putRecord('runs', 'custom-key-run-alpha', { id: 'run:1:1', farmId: 1, mode: 'site-context' });
    await db.putRecord('seasons', 'custom-key-season', { id: 'season:1:2026', farmId: 1 });
    await db.putRecord('ensembles', 'ens:45.5:-122.6', { id: 'ens:1', farmId: 1, members: 10 });
    await db.putRecord('observations', 'obs-key-99', { id: 'obs:1', farmId: 1, evidenceOrigin: 'reference-model' });
    await db.putRecord('calibrations', 'cal-key-env1', { environmentId: 'env:1', farmId: 1 });
    storage.setItem('ff-pro:idb-runs-authoritative:v1', '1');

    const wb = await import('./workspaceBackup');
    const exported = await wb.exportWorkspaceBundle();
    expect(exported.bundle.authoritativeStoresManifest.map((m) => m.store)).toEqual([
      'runs', 'seasons', 'ensembles', 'observations', 'calibrations',
    ]);
    const { seedFarms } = await import('@/data/seed');
    expect(exported.bundle.appState.farms.length).toBe(seedFarms.length);
    expect(exported.bundle.stores.runs[0]!.key).toBe('custom-key-run-alpha');
    expect(exported.bundle.stores.ensembles[0]!.key).toBe('ens:45.5:-122.6');

    // Tamper with an unknown required store -> must fail closed before mutation.
    const tampered = structuredClone(exported.bundle) as unknown as Record<string, unknown>;
    (tampered.authoritativeStoresManifest as Array<Record<string, unknown>>).push({
      store: 'futureStore',
      keyspace: 'ff-pro-data',
      schemaVersion: 5,
      count: 0,
    });
    const bad = wb.previewWorkspaceBackup(JSON.stringify(tampered));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/Unsupported required authoritative store/i);

    // Restore valid into fresh profile and confirm exact non-id keys survived.
    vi.resetModules();
    setupBrowserGlobals();
    const wb2 = await import('./workspaceBackup');
    const db2 = await import('./db');
    await wb2.restoreWorkspaceBackup(exported.json);
    expect(await db2.getRecord('runs', 'custom-key-run-alpha')).toMatchObject({ id: 'run:1:1' });
    expect(await db2.getRecord('ensembles', 'ens:45.5:-122.6')).toMatchObject({ members: 10 });
    expect(await db2.getRecord('observations', 'obs-key-99')).toMatchObject({ evidenceOrigin: 'reference-model' });
  });

  it('B-03: captures pending plan & pending sim work under failed persistence without marking async run complete', async () => {
    const { storage } = setupBrowserGlobals();
    storage.setItem('ff-pro:v1', JSON.stringify(makeBaseLocalState()));
    const queue = await import('./planSaveQueue');
    const pending = await import('./sim/pendingWork');
    const wb = await import('./workspaceBackup');

    const draftPlan = {
      farmId: 10,
      widthM: 6,
      heightM: 4,
      cellM: 0.25,
      allowOutsideBeds: true,
      planting: { '1,1': 1001, '2,2': 1001 },
      ground: {},
      updatedAt: '2026-06-05',
    };
    queue.stagePlanSave({ farmId: 10, environmentId: null }, draftPlan);
    const unregister = pending.registerPendingSimWorkProvider(() => ({
      revision: 3,
      durableRevision: 2,
      containsUnsavedChanges: true,
      pendingForks: [{ label: 'Unsaved fork' }],
      pendingEvents: [],
      pendingDrafts: [{ kind: 'rack-move' }],
      targetIdentities: ['10:floor'],
      modelVersions: ['crop-model-v2'],
      activeWorkerGeneration: 7,
      hasIncompleteAsyncRun: true,
    }));

    // Simulate storage write denial during export (export must still succeed from memory).
    const setSpy = vi.spyOn(storage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const exported = await wb.exportWorkspaceBundle();
    unregister();
    setSpy.mockRestore();

    expect(exported.bundle.containsUnsavedChanges).toBe(true);
    expect(exported.bundle.pendingWork.plans).toHaveLength(1);
    expect(exported.bundle.pendingWork.sim.hasIncompleteAsyncRun).toBe(true);
    expect(exported.bundle.stores.runs).toHaveLength(0);
    expect(exported.summary.warnings.some((w) => /in progress/i.test(w))).toBe(true);

    const restored = await wb.restoreWorkspaceBackup(exported.json);
    expect(restored.restoredPendingWork.sim.hasIncompleteAsyncRun).toBe(true);
    const restoredLocal = JSON.parse(storage.getItem('ff-pro:v1')!);
    expect(restoredLocal.plans['10'].planting['2,2']).toBe(1001);
  }, 15_000);

  it('B-04 & B-05: rejects invalid/duplicate/dangling/NaN/future/over-limit backups and leaves state untouched on preview', async () => {
    const { storage } = setupBrowserGlobals();
    const initialRaw = JSON.stringify(makeBaseLocalState());
    storage.setItem('ff-pro:v1', initialRaw);
    const wb = await import('./workspaceBackup');
    const valid = await wb.exportWorkspaceBundle();

    expect(wb.previewWorkspaceBackup('{bad').ok).toBe(false);
    expect(wb.previewWorkspaceBackup('{"format":"unknown","version":1}').ok).toBe(false);

    const future = structuredClone(valid.bundle);
    future.version = 99;
    expect(wb.previewWorkspaceBackup(JSON.stringify(future)).ok).toBe(false);

    const dupFarm = structuredClone(valid.bundle);
    dupFarm.appState.farms.push(structuredClone(dupFarm.appState.farms[0]!));
    expect(wb.previewWorkspaceBackup(JSON.stringify(dupFarm)).ok).toBe(false);

    const danglingPlan = structuredClone(valid.bundle);
    danglingPlan.appState.plans[999] = structuredClone(danglingPlan.appState.plans[10]!);
    expect(wb.previewWorkspaceBackup(JSON.stringify(danglingPlan)).ok).toBe(false);

    const nanField = structuredClone(valid.bundle) as unknown as { appState: { farms: Array<{ lat: unknown }> } };
    nanField.appState.farms[0]!.lat = 'NaN';
    expect(wb.previewWorkspaceBackup(JSON.stringify(nanField)).ok).toBe(false);

    // Over-limit file check without allocating huge JSON: check guard message via 25 MB+ string.
    const huge = ' '.repeat(wb.MAX_BACKUP_BYTES + 16);
    const hugeRes = wb.previewWorkspaceBackup(huge);
    expect(hugeRes.ok).toBe(false);
    if (!hugeRes.ok) expect(hugeRes.errors[0]).toMatch(/too large/i);

    // B-05: preview (cancel without calling restore) makes zero mutation.
    const modified = structuredClone(valid.bundle);
    modified.appState.farms[0]!.name = 'Cancelled Name';
    const preview = wb.previewWorkspaceBackup(JSON.stringify(modified));
    expect(preview.ok).toBe(true);
    expect(storage.getItem('ff-pro:v1')).toBe(initialRaw);
  });

  it('B-06: keeps previous workspace intact on pre-stage failure, IDB tx abort, and localStorage commit failure', async () => {
    const { storage } = setupBrowserGlobals();
    storage.setItem('ff-pro:v1', JSON.stringify(makeBaseLocalState()));
    const db = await import('./db');
    await db.putRecord('runs', 'run:old', { id: 'run:old', farmId: 10, label: 'OLD' });
    storage.setItem('ff-pro:idb-runs-authoritative:v1', '1');
    const wb = await import('./workspaceBackup');

    const incomingState = makeBaseLocalState();
    incomingState.farms[0]!.name = 'NEW';
    const incomingJson = JSON.stringify({
      format: 'farmfriend-workspace',
      version: 2,
      exportedAt: '2026-06-10T00:00:00.000Z',
      appVersion: '1.0.0',
      sourceSha: 'abc',
      profile: 'beta',
      storeSchemaVersion: 1,
      idbSchemaVersion: 4,
      idbRunsAuthoritative: true,
      containsUnsavedChanges: false,
      mediaExcludedNote: wb.MEDIA_EXCLUDED_NOTE,
      authoritativeStoresManifest: [
        { store: 'runs', keyspace: 'ff-pro-data', schemaVersion: 4, count: 1 },
        { store: 'seasons', keyspace: 'ff-pro-data', schemaVersion: 4, count: 0 },
        { store: 'ensembles', keyspace: 'ff-pro-data', schemaVersion: 4, count: 0 },
        { store: 'observations', keyspace: 'ff-pro-data', schemaVersion: 4, count: 0 },
        { store: 'calibrations', keyspace: 'ff-pro-data', schemaVersion: 4, count: 0 },
      ],
      appState: incomingState,
      stores: {
        runs: [{ key: 'run:new', value: { id: 'run:new', farmId: 10, label: 'NEW' } }],
        seasons: [],
        ensembles: [],
        observations: [],
        calibrations: [],
      },
      pendingWork: { plans: [], sim: { revision: 0, durableRevision: 0, containsUnsavedChanges: false, pendingForks: [], pendingEvents: [], pendingDrafts: [], targetIdentities: [], modelVersions: [], activeWorkerGeneration: 0, hasIncompleteAsyncRun: false } },
    });

    // 1. Pre-stage failure
    await expect(
      wb.restoreWorkspaceBackup(incomingJson, { hooks: { beforeStage: () => { throw new Error('disk full'); } } }),
    ).rejects.toThrow(/disk full/i);
    expect(await db.getRecord('runs', 'run:old')).toMatchObject({ label: 'OLD' });
    expect(await wb.inspectPendingRestoreJournal()).toBeNull();

    // 2. IDB transaction abort inside single tx
    await expect(
      wb.restoreWorkspaceBackup(incomingJson, { hooks: { insideIdbTx: (tx) => tx.abort() } }),
    ).rejects.toThrow(/abort/i);
    expect(await db.getRecord('runs', 'run:old')).toMatchObject({ label: 'OLD' });
    expect(await db.getRecord('runs', 'run:new')).toBeUndefined();
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('Cedar Patch');

    // 3. localStorage commit failure -> automatic atomic IDB rollback to OLD
    const origSetItem = storage.setItem.bind(storage);
    vi.spyOn(storage, 'setItem').mockImplementation((key, value) => {
      if (key === 'ff-pro:v1') throw new Error('QuotaExceededError');
      origSetItem(key, value);
    });
    await expect(wb.restoreWorkspaceBackup(incomingJson)).rejects.toThrow(/Previous workspace was restored/i);
    expect(await db.getRecord('runs', 'run:old')).toMatchObject({ label: 'OLD' });
    expect(await db.getRecord('runs', 'run:new')).toBeUndefined();
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('Cedar Patch');
    expect(await wb.inspectPendingRestoreJournal()).toBeNull();
  });

  it('B-07: deterministically recovers at staging, idb-committed, and local-committed crash boundaries', async () => {
    const { storage } = setupBrowserGlobals();
    storage.setItem('ff-pro:v1', JSON.stringify(makeBaseLocalState()));
    const db = await import('./db');
    await db.putRecord('runs', 'run:old', { id: 'run:old', farmId: 10, label: 'OLD' });
    storage.setItem('ff-pro:idb-runs-authoritative:v1', '1');
    const wb = await import('./workspaceBackup');
    const exported = await wb.exportWorkspaceBundle();
    const incoming = structuredClone(exported.bundle);
    incoming.appState.farms[0]!.name = 'COMMITTED';
    incoming.stores.runs = [{ key: 'run:new', value: { id: 'run:new', farmId: 10, label: 'NEW' } }];
    const incomingJson = JSON.stringify(incoming);

    // Crash at `staging` -> rolls back to OLD
    await db.putRestoreJournal({
      id: 'j-stage',
      state: 'staging',
      startedAt: '2026-06-10T00:00:00.000Z',
      incomingDigest: 'x',
      incoming: { serializedLocal: '{}', runMigrationMarker: '1', stores: incoming.stores },
      previous: { serializedLocal: storage.getItem('ff-pro:v1'), runMigrationMarker: '1', stores: exported.bundle.stores },
      summary: exported.summary,
    });
    const rStage = await wb.recoverInterruptedRestore();
    expect(rStage.action).toBe('rolled-back');
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('Cedar Patch');
    expect(await db.getRecord('runs', 'run:old')).toMatchObject({ label: 'OLD' });

    // Crash right after `idb-committed` -> rolls forward to NEW
    await expect(
      wb.restoreWorkspaceBackup(incomingJson, { hooks: { afterIdbCommit: () => { throw new Error('CRASH_AFTER_IDB'); } } }),
    ).rejects.toThrow('CRASH_AFTER_IDB');
    expect((await wb.inspectPendingRestoreJournal())?.state).toBe('idb-committed');
    const rIdb = await wb.recoverInterruptedRestore();
    expect(rIdb.action).toBe('rolled-forward');
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('COMMITTED');
    expect(await db.getRecord('runs', 'run:new')).toMatchObject({ label: 'NEW' });
    expect(await wb.inspectPendingRestoreJournal()).toBeNull();

    // Crash right after `local-committed` -> verifies and clears
    const incoming2 = structuredClone(incoming);
    incoming2.appState.farms[0]!.name = 'VERIFIED_FINAL';
    await expect(
      wb.restoreWorkspaceBackup(JSON.stringify(incoming2), { hooks: { afterLocalCommit: () => { throw new Error('CRASH_AFTER_LOCAL'); } } }),
    ).rejects.toThrow('CRASH_AFTER_LOCAL');
    expect((await wb.inspectPendingRestoreJournal())?.state).toBe('local-committed');
    const rLocal = await wb.recoverInterruptedRestore();
    expect(rLocal.action).toBe('verified');
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('VERIFIED_FINAL');
    expect(await wb.inspectPendingRestoreJournal()).toBeNull();
  });

  it('B-08: detects conflicting legacy vs IDB runs and exposes distinct raw recovery bundle', async () => {
    const { storage } = setupBrowserGlobals();
    const stateWithLegacy = makeBaseLocalState({
      simRuns: [{ id: 'run:conflict', farmId: 10, label: 'LEGACY_COPY' }],
    });
    storage.setItem('ff-pro:v1', JSON.stringify(stateWithLegacy));
    const db = await import('./db');
    await db.putRecord('runs', 'run:conflict', { id: 'run:conflict', farmId: 10, label: 'IDB_COPY' });
    const wb = await import('./workspaceBackup');

    await expect(wb.exportWorkspaceBundle()).rejects.toThrow(/disagree/i);

    const raw = await wb.exportRawRecoveryBundle('conflict');
    const parsed = JSON.parse(raw.json);
    expect(parsed.format).toBe('farmfriend-raw-recovery');
    expect(parsed.rawLocalStorage).toContain('LEGACY_COPY');
    expect(parsed.idbStores.runs[0].value.label).toBe('IDB_COPY');
    // Normal restore must reject raw recovery bundles.
    expect(wb.previewWorkspaceBackup(raw.json).ok).toBe(false);
  });

  it('B-09 & B-10: blocks restore on foreign tab lock or conflict and cancels stale worker/autosave', async () => {
    const { storage } = setupBrowserGlobals();
    storage.setItem('ff-pro:v1', JSON.stringify(makeBaseLocalState()));
    const wb = await import('./workspaceBackup');
    const pending = await import('./sim/pendingWork');
    const queue = await import('./planSaveQueue');

    const exported = await wb.exportWorkspaceBundle();
    storage.setItem(wb.RESTORE_LOCK_KEY, JSON.stringify({ tabId: 'other-tab', expiresAt: Date.now() + 30_000 }));
    await expect(wb.restoreWorkspaceBackup(exported.json, { tabId: 'my-tab' })).rejects.toThrow(/another browser tab/i);

    // Export still succeeds while lock is held.
    const stillExported = await wb.exportWorkspaceBundle();
    expect(stillExported.bundle.appState.farms.length).toBe(1);

    storage.removeItem(wb.RESTORE_LOCK_KEY);

    // B-10: stale worker generation invalidated & queued autosave cancelled by restore.
    const oldGen = pending.simWorkerGeneration.nextGeneration();
    expect(pending.simWorkerGeneration.isCurrent(oldGen)).toBe(true);
    queue.stagePlanSave({ farmId: 10, environmentId: null }, {
      farmId: 10,
      widthM: 6,
      heightM: 4,
      cellM: 0.25,
      allowOutsideBeds: true,
      planting: { '9,9': 1001 },
      ground: {},
      updatedAt: '2026-06-09',
    });
    await wb.restoreWorkspaceBackup(exported.json, { tabId: 'my-tab' });
    expect(pending.simWorkerGeneration.isCurrent(oldGen)).toBe(false);
    expect(queue.getPendingPlanWorkSnapshot()).toHaveLength(0);
    // Confirm restored plan does not contain the stale cancelled cell.
    const afterRestore = JSON.parse(storage.getItem('ff-pro:v1')!);
    expect(afterRestore.plans['10'].planting['9,9']).toBeUndefined();
  }, 15_000);
});
