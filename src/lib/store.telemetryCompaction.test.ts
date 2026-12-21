import { afterEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

function installStorage() {
  const storage = new MemoryStorage();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  vi.stubGlobal('window', new EventTarget());
  return storage;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('21-farm telemetry compaction and non-destructive upgrade', () => {
  it('compacts all 21 farms of telemetry below 100 KB and round-trips edits losslessly', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();

    const first = await import('@/lib/store');
    expect(first.state.farms).toHaveLength(21);
    expect(first.state.cells.length).toBeGreaterThanOrEqual(21 * 128);
    expect(first.state.sensors.length).toBeGreaterThanOrEqual(60);
    expect(first.state.simulations.length).toBeGreaterThanOrEqual(80);
    expect(first.state.counters.sensor).toBeGreaterThan(Math.max(...first.state.sensors.map((s) => s.id)));
    expect(first.state.counters.sim).toBeGreaterThan(Math.max(...first.state.simulations.map((s) => s.id)));
    const maxReadingId = Math.max(...Object.values(first.state.readings).flat().map((r) => r.id));
    expect(first.state.counters.reading).toBeGreaterThan(maxReadingId);

    const beforeSensors = structuredClone(first.state.sensors);
    const beforeReadings = structuredClone(first.state.readings);
    const beforeNdvi = structuredClone(first.state.ndvi);
    const beforeSims = structuredClone(first.state.simulations);
    const beforeCellsCount = first.state.cells.length;
    const beforeNdviKeys = Object.keys(first.state.ndvi).sort();

    // Edit one expanded sensor and one expanded simulation
    const targetSensor = first.state.sensors.find((s) => s.farmId === 103)!;
    targetSensor.name = 'Custom Shrimp DO Probe';
    const targetSim = first.state.simulations.find((s) => s.farmId === 110)!;
    targetSim.name = 'Custom Foothills Stress Run';

    first.persist();
    expect(first.persistNow()).toBe(true);

    const raw = storage.getItem('ff-pro:v1')!;
    expect(raw.length).toBeLessThan(100_000);
    const parsed = JSON.parse(raw);
    expect(parsed.omittedSeedData).toBeDefined();
    expect(parsed.omittedSeedData.cellFarmIds.length).toBe(19);
    // Farm 1 simulations always stay inline in raw JSON
    expect(parsed.simulations.some((s: { id: number; farmId: number }) => s.id === 1 && s.farmId === 1)).toBe(true);

    // Advance Date.now() by 2 hours before reloading so module-level seed anchor shifts;
    // compacted telemetry must still rehydrate with its exact saved timestamps.
    const futureNow = Date.now() + 2 * 3_600_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(futureNow);
    try {
      vi.resetModules();
      const reloaded = await import('@/lib/store');
      expect(reloaded.state.cells).toHaveLength(beforeCellsCount);
      expect(reloaded.state.sensors).toHaveLength(beforeSensors.length);
      expect(reloaded.state.simulations).toHaveLength(beforeSims.length);
      expect(Object.keys(reloaded.state.ndvi).sort()).toEqual(beforeNdviKeys);
      expect(reloaded.state.sensors.find((s) => s.id === targetSensor.id)?.name).toBe('Custom Shrimp DO Probe');
      expect(reloaded.state.simulations.find((s) => s.id === targetSim.id)?.name).toBe('Custom Foothills Stress Run');
      // Timestamps stay bit-identical across reloads even when Date.now() advances
      const untouchedSensor = beforeSensors.find((s) => s.farmId === 104)!;
      expect(reloaded.state.sensors.find((s) => s.id === untouchedSensor.id)?.lastReadingAt).toBe(untouchedSensor.lastReadingAt);
      expect(reloaded.state.readings[untouchedSensor.id]).toEqual(beforeReadings[untouchedSensor.id]);
      expect(reloaded.state.ndvi[104]?.timestamp).toBe(beforeNdvi[104]?.timestamp);
      const untouchedSim = beforeSims.find((s) => s.farmId === 104)!;
      expect(reloaded.state.simulations.find((s) => s.id === untouchedSim.id)?.createdAt).toBe(untouchedSim.createdAt);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it('preserves telemetrySeedsVersion across backup normalization so deleted records do not backfill on reload', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    installStorage();
    const { normalizeImportedAppState, persist, persistNow, applyRestoredAppState } = await import('@/lib/store');
    const { seedFarms } = await import('@/data/seed');

    const imported = normalizeImportedAppState({
      version: 2,
      sampleDataInitialized: true,
      demoSeedsVersion: 2,
      farms: seedFarms,
      cells: [],
      sensors: [],
      readings: {},
      simulations: [],
      ndvi: {},
      plans: {},
      sites: {},
    });
    expect(imported.telemetrySeedsVersion).toBe(1);
    applyRestoredAppState(imported);
    persist();
    expect(persistNow()).toBe(true);

    vi.resetModules();
    const reloaded = await import('@/lib/store');
    expect(reloaded.state.telemetrySeedsVersion).toBe(1);
    expect(reloaded.state.sensors).toEqual([]);
    expect(reloaded.state.simulations).toEqual([]);
  });

  it('non-destructively backfills expanded telemetry on initialized v2 stores without bumping demoSeedsVersion', async () => {
    vi.stubEnv('VITE_FF_ENV_RECORDS', 'true');
    const storage = installStorage();
    const { seedFarms } = await import('@/data/seed');

    const olderV2 = {
      version: 2,
      sampleDataInitialized: true,
      demoSeedsVersion: 2,
      deletedSampleFarmIds: [106],
      farms: seedFarms.filter((f) => f.id !== 106),
      cells: [],
      sensors: [],
      readings: {},
      simulations: [],
      ndvi: {},
      plans: {},
      sites: {},
    };
    storage.setItem('ff-pro:v1', JSON.stringify(olderV2));

    vi.resetModules();
    const upgraded = await import('@/lib/store');
    expect(upgraded.state.demoSeedsVersion).toBe(2);
    expect(upgraded.state.telemetrySeedsVersion).toBe(1);
    expect(upgraded.state.sensors.some((s) => s.farmId === 103)).toBe(true);
    expect(upgraded.state.simulations.some((s) => s.farmId === 110)).toBe(true);
    // Intentionally deleted legacy telemetry on Farms 1..2 (sensors) and Farm 1 (simulations) stays deleted
    expect(upgraded.state.sensors.some((s) => s.farmId === 1 || s.farmId === 2)).toBe(false);
    expect(upgraded.state.simulations.some((s) => s.farmId === 1)).toBe(false);
    // Deleted demo farm 106 stays absent
    expect(upgraded.state.sensors.some((s) => s.farmId === 106)).toBe(false);
    expect(upgraded.state.simulations.some((s) => s.farmId === 106)).toBe(false);
  });
});
