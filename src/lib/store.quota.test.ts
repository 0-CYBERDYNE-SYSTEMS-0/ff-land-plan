import { afterEach, describe, expect, it, vi } from 'vitest';

class QuotaMemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  maxTotalChars = Number.POSITIVE_INFINITY;

  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }

  totalChars(): number {
    let total = 0;
    for (const [k, v] of this.values) total += k.length + v.length;
    return total;
  }

  setItem(key: string, value: string) {
    const str = String(value);
    const prev = this.values.get(key);
    const prevSize = prev === undefined ? 0 : key.length + prev.length;
    const nextTotal = this.totalChars() - prevSize + key.length + str.length;
    if (nextTotal > this.maxTotalChars) {
      throw new DOMException(
        `Setting the value of '${key}' exceeded the quota.`,
        'QuotaExceededError',
      );
    }
    this.values.set(key, str);
  }
}

function installStorage(storage = new QuotaMemoryStorage()): QuotaMemoryStorage {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  vi.stubGlobal('window', new EventTarget());
  return storage;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

function stripUpdatedAt<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, v) => (key === 'updatedAt' ? '<normalized>' : v))) as T;
}

describe('localStorage compaction and quota resilience', () => {
  it('compacts an untouched v2 store below 100 KB and round-trips every demo farm across flag-on and flag-off reloads', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();

    const first = await import('@/lib/store');
    const snapshotPlans = structuredClone(first.state.plans);
    const snapshotSites = structuredClone(first.state.sites);
    first.persist();
    expect(first.persistNow()).toBe(true);

    const raw = storage.getItem('ff-pro:v1')!;
    expect(raw.length).toBeLessThan(100_000);
    const parsed = JSON.parse(raw);
    expect(Object.keys(parsed.plans)).toEqual([]);
    expect(Object.keys(parsed.sites)).toEqual([]);

    // Reload with ENV_RECORDS enabled
    vi.resetModules();
    const reloadedOn = await import('@/lib/store');
    expect(stripUpdatedAt(reloadedOn.state.sites)).toEqual(stripUpdatedAt(snapshotSites));
    expect(stripUpdatedAt(reloadedOn.state.plans)).toEqual(stripUpdatedAt(snapshotPlans));

    // Reload with ENV_RECORDS disabled — sites and legacy plans stay intact
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'false');
    vi.resetModules();
    const reloadedOff = await import('@/lib/store');
    expect(stripUpdatedAt(reloadedOff.state.sites)).toEqual(stripUpdatedAt(snapshotSites));
    expect(stripUpdatedAt(reloadedOff.state.plans)).toEqual(stripUpdatedAt(snapshotPlans));
  });

  it('deduplicates legacy plans mirrors on edited v2 farms while keeping flag-off reloads intact', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();
    const [{ state, persistNow }, { localApi }] = await Promise.all([
      import('@/lib/store'),
      import('@/lib/localApi'),
    ]);

    const farm1Env = structuredClone(state.sites[1]!.environments[0]!);
    farm1Env.plan.planting['0,0'] = 1;
    farm1Env.plan.plantedAt = { ...(farm1Env.plan.plantedAt ?? {}), '0,0': '2026-04-15' };
    await localApi.saveEnvironment(farm1Env);
    expect(persistNow()).toBe(true);

    const raw = storage.getItem('ff-pro:v1')!;
    expect(raw.length).toBeLessThan(140_000);
    const parsed = JSON.parse(raw);
    expect(parsed.sites['1']).toBeDefined();
    expect(parsed.plans['1']).toBeUndefined();
    expect(parsed.dedupedPlanIds).toContain(1);

    // Verify exact reload with flag OFF still reconstructs plans[1]
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'false');
    vi.resetModules();
    const reloadedOff = await import('@/lib/store');
    expect(reloadedOff.state.plans[1]?.planting['0,0']).toBe(1);
    expect(reloadedOff.state.plans[1]?.plantedAt?.['0,0']).toBe('2026-04-15');
  });

  it('upgrades a legacy pre-fix v1 store with older timestamps without duplicating demo plans or losing edits', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();
    const { seedFarms, seedPlans } = await import('@/data/seed');

    // Simulate a v1 store saved days ago with older ISO updatedAt & 24-char plantedAt
    const legacyPlans = structuredClone(seedPlans);
    for (const plan of Object.values(legacyPlans)) {
      plan.updatedAt = '2026-10-01T08:30:00.000Z';
      if (plan.plantedAt) {
        const oldDates: Record<string, string> = {};
        for (const [cellKey, cropId] of Object.entries(plan.planting)) {
          oldDates[cellKey] = `2026-09-${String((cropId % 28) + 1).padStart(2, '0')}T08:30:00.000Z`;
        }
        plan.plantedAt = oldDates;
      }
    }
    // User customized one cell's plantedAt on Farm 1 (non-uniform)
    const farm1PlantKey = Object.keys(legacyPlans[1]!.planting)[0]!;
    legacyPlans[1]!.plantedAt = { ...(legacyPlans[1]!.plantedAt ?? {}), [farm1PlantKey]: '2026-08-19' };

    // User also customized one single cell's plantedAt on Farm 3 (breaks crop uniformity)
    const farm3PlantKey = Object.keys(legacyPlans[3]!.planting)[0]!;
    legacyPlans[3]!.plantedAt![farm3PlantKey] = '2026-07-04';

    const legacyBlob = {
      sampleDataInitialized: true,
      demoSeedsVersion: 1,
      deletedSampleFarmIds: [],
      farms: seedFarms.map((f) => ({ ...f })),
      plans: legacyPlans,
    };
    const legacySize = JSON.stringify(legacyBlob).length;
    storage.setItem('ff-pro:v1', JSON.stringify(legacyBlob));

    vi.resetModules();
    const upgraded = await import('@/lib/store');
    upgraded.persist();
    expect(upgraded.persistNow()).toBe(true);

    const upgradedRaw = storage.getItem('ff-pro:v1')!;
    // Upgraded v2 store must NOT double — it should be dramatically smaller than the old v1 blob
    expect(upgradedRaw.length).toBeLessThan(legacySize * 0.5);

    // Reload and verify the exact legacy updatedAt and custom single-cell plantedAt survived losslessly
    vi.resetModules();
    const reloaded = await import('@/lib/store');
    expect(reloaded.state.plans[1]?.plantedAt?.[farm1PlantKey]).toBe('2026-08-19');
    expect(reloaded.state.sites[3]?.environments[0]?.plan.plantedAt?.[farm3PlantKey]).toBe('2026-07-04');
    expect(reloaded.state.sites[2]?.environments[0]?.plan.updatedAt).toBe('2026-10-01T08:30:00.000Z');
    const farm2FirstCell = Object.keys(legacyPlans[2]!.planting)[0]!;
    expect(reloaded.state.sites[2]?.environments[0]?.plan.plantedAt?.[farm2FirstCell])
      .toBe(legacyPlans[2]!.plantedAt![farm2FirstCell]);
  });

  it('evicts disposable API caches on QuotaExceededError while preserving user settings and committing the save', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();

    // Seed disposable API caches plus protected user settings
    storage.setItem('ff-pro:weather:45.52,-122.68', 'w'.repeat(120_000));
    storage.setItem('ff-pro:climate:45.52,-122.68', 'c'.repeat(120_000));
    storage.setItem('ff-pro:simenv:45.52,-122.68:2026-01-01:2026-04-01', 's'.repeat(120_000));
    storage.setItem('ff-pro:byok-ai:v1', '{"provider":"ollama"}');
    storage.setItem('ff-pro:v1-achievements', '{"unlocked":["first-plant"]}');
    storage.setItem('ff-pro:units', 'imperial');

    // Cap total storage so the save only fits once disposable caches are evicted
    storage.maxTotalChars = 400_000;

    const [{ state, persist, persistNow }] = await Promise.all([import('@/lib/store')]);
    state.farms[0]!.name = 'Quota Survivor';
    persist();
    expect(persistNow()).toBe(true);

    // Disposable API caches were evicted
    expect(storage.getItem('ff-pro:weather:45.52,-122.68')).toBeNull();
    expect(storage.getItem('ff-pro:climate:45.52,-122.68')).toBeNull();
    expect(storage.getItem('ff-pro:simenv:45.52,-122.68:2026-01-01:2026-04-01')).toBeNull();

    // Protected user settings and committed farm edit remain intact
    expect(storage.getItem('ff-pro:byok-ai:v1')).toBe('{"provider":"ollama"}');
    expect(storage.getItem('ff-pro:v1-achievements')).toBe('{"unlocked":["first-plant"]}');
    expect(storage.getItem('ff-pro:units')).toBe('imperial');
    expect(JSON.parse(storage.getItem('ff-pro:v1')!).farms[0].name).toBe('Quota Survivor');
  });

  it('preserves vesselConfigs-only edits across compaction and reload losslessly', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    installStorage();
    const [{ state, persistNow }, { localApi }] = await Promise.all([
      import('@/lib/store'),
      import('@/lib/localApi'),
    ]);

    const farm1Env = structuredClone(state.sites[1]!.environments[0]!);
    farm1Env.plan.vesselConfigs = {
      'raised-bed@3,5': { medium: 'living-soil', volumeL: 45, training: 'trellis', drybackPct: 8 },
    };
    await localApi.saveEnvironment(farm1Env);
    expect(persistNow()).toBe(true);

    vi.resetModules();
    const reloaded = await import('@/lib/store');
    expect(reloaded.state.sites[1]?.environments[0]?.plan.vesselConfigs?.['raised-bed@3,5']).toEqual({
      medium: 'living-soil',
      volumeL: 45,
      training: 'trellis',
      drybackPct: 8,
    });
    expect(reloaded.state.plans[1]?.vesselConfigs?.['raised-bed@3,5']).toEqual({
      medium: 'living-soil',
      volumeL: 45,
      training: 'trellis',
      drybackPct: 8,
    });
  });
});
