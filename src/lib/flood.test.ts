import { afterEach, describe, expect, it, vi } from 'vitest';

function mockFloodResponse(series: (number | null)[]) {
  return vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      daily: {
        time: series.map((_, i) => `2026-05-${String(i + 1).padStart(2, '0')}`),
        river_discharge: series,
      },
    }),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('fetchFloodRisk', () => {
  it('sorts discharge history before computing p75 and p95 percentiles', async () => {
    // Unsorted history: high values early, tiny values at the tail.
    // Without sorting, index floor(0.95 * 19) = 18 would read 5 instead of true p95 = 95,
    // falsely classifying a modest forecast (30 m³/s) as "high".
    const history = [
      100, 95, 90, 85, 80, 75, 70, 65, 60, 55,
      50, 45, 40, 35, 30, 25, 20, 15, 5, 1,
    ];
    // Sorted: [1, 5, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100]
    // n = 20 ⇒ p75 idx = floor(0.75 * 19) = 14 (value 75); p95 idx = floor(0.95 * 19) = 18 (value 95).
    vi.stubGlobal('fetch', mockFloodResponse([...history, 10, 20, 30, 15, 10, 10, 10]));
    const { fetchFloodRisk } = await import('./flood');
    const low = await fetchFloodRisk(45.1, -122.1);
    expect(low?.dischargeM3s).toBe(30);
    expect(low?.riskLevel).toBe('low');

    vi.resetModules();
    vi.stubGlobal('fetch', mockFloodResponse([...history, 10, 80, 40, 20, 10, 10, 10]));
    const { fetchFloodRisk: fetchElevated } = await import('./flood');
    const elevated = await fetchElevated(45.2, -122.2);
    expect(elevated?.dischargeM3s).toBe(80);
    expect(elevated?.riskLevel).toBe('elevated');

    vi.resetModules();
    vi.stubGlobal('fetch', mockFloodResponse([...history, 10, 96, 40, 20, 10, 10, 10]));
    const { fetchFloodRisk: fetchHigh } = await import('./flood');
    const high = await fetchHigh(45.3, -122.3);
    expect(high?.dischargeM3s).toBe(96);
    expect(high?.riskLevel).toBe('high');
  });

  it('returns null for coastal/null-discharge series', async () => {
    vi.stubGlobal('fetch', mockFloodResponse(Array(15).fill(null)));
    const { fetchFloodRisk } = await import('./flood');
    expect(await fetchFloodRisk(21.3, -157.8)).toBeNull();
  });
});
