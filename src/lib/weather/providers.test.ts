import { afterEach, expect, it, vi } from 'vitest';
import { fetchEnsembleForecast, fetchNwsAlerts } from './providers';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('filters NWS severity, skips distant points and expires after 30 minutes', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn(async () => Response.json({ features: ['Moderate', 'Severe', 'Extreme'].map(severity =>
    ({ id: severity, properties: { event: 'Storm', severity } })) }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await fetchNwsAlerts(48, 2)).toEqual([]);
  expect(fetchMock).not.toHaveBeenCalled();
  expect((await fetchNwsAlerts(45, -122)).map(a => a.id)).toEqual(['Severe', 'Extreme']);
  vi.advanceTimersByTime(1799999);
  await fetchNwsAlerts(45, -122);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await fetchNwsAlerts(45, -122);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('interpolates control and member percentiles, ignoring gaps, for two hours', async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn(async () => Response.json({ daily: {
    time: ['2026-06-01', '2026-06-02'], temperature_2m_mean: [10, null],
    temperature_2m_mean_member01: [20, null], temperature_2m_mean_member02: [0, null],
    precipitation_sum: [0, 2], precipitation_sum_member01: [10, 5], precipitation_sum_member02: [null, 3],
  } }));
  vi.stubGlobal('fetch', fetchMock);
  expect(await fetchEnsembleForecast(44, -120)).toEqual([{ date: '2026-06-01',
    tempC: { p10: 2, p50: 10, p90: 18 }, precipMm: { p10: 1, p50: 5, p90: 9 } }]);
  vi.advanceTimersByTime(7199999);
  await fetchEnsembleForecast(44, -120);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  await fetchEnsembleForecast(44, -120);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('degrades to empty results on network, HTTP and schema failures', async () => {
  for (const provider of [fetchNwsAlerts, fetchEnsembleForecast]) {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 429 })).mockResolvedValueOnce(Response.json({})));
    for (let i = 0; i < 3; i++) expect(await provider(41, -110)).toEqual([]);
  }
});
