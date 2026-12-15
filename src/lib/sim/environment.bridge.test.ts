import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WeatherCurrent } from '@/types';
import { buildEnvSeries, isoDayNumber, isoFromDayNumber } from './environment';
import { envToWeatherCurrent } from './runWeather';

const opts = { lat: 45, lng: -122, climateNormals: null, tempDeltaC: 0, precipMultiplier: 1 };
const today = '2026-06-15';
const date = (offset: number) => isoFromDayNumber(isoDayNumber(today) + offset);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(today + 'T12:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function response(offsets: number[]) {
  const column = (v: number) => offsets.map(() => v);
  return Response.json({ daily: {
    time: offsets.map(date), temperature_2m_max: column(22), temperature_2m_min: column(8),
    precipitation_sum: column(3), shortwave_radiation_sum: column(17), wind_speed_10m_max: column(12),
    wind_direction_10m_dominant: column(0), snowfall_sum: column(0), relative_humidity_2m_mean: column(78),
    cloud_cover_mean: column(99), weather_code: column(95), snow_depth_max: column(0.2),
  } });
}

it('prefers ERA5 at the overlap, bridges through +15 and then falls back', async () => {
  const fetchMock = vi.fn(async (url: string) => url.includes('archive-api')
    ? response([-7, -6]) : response(Array.from({ length: 24 }, (_, i) => i - 7)));
  vi.stubGlobal('fetch', fetchMock);
  const series = await buildEnvSeries(date(-7), 24, opts);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fetchMock.mock.calls[1][0]).toContain('past_days=7&forecast_days=16');
  expect(series.map(d => d.provenance.tMinC)).toEqual([
    'open-meteo-archive', 'open-meteo-archive', ...Array(5).fill('open-meteo-historical-forecast'),
    ...Array(16).fill('open-meteo-forecast'), 'default',
  ]);
  expect(series[7]).toMatchObject({ solarRadiationMJm2Day: 17,
    provenance: { solarRadiationMJm2Day: 'open-meteo-forecast', etoMm: 'model-estimate' } });
  expect(envToWeatherCurrent(series[7], { windDirDeg: 180, snowfallCm: 3 } as WeatherCurrent)).toMatchObject({
    windDirDeg: 0, snowfallCm: 0, humidity: 78, windSpeedKmh: 12, cloudCover: 99,
    weatherCode: 95, weatherDesc: 'Thunderstorm (sim)', snowDepthM: 0.2,
  });
});

it('fills a missing archive boundary and keeps the source under scenario overrides', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response([-7, -6])));
  const series = await buildEnvSeries(date(-7), 2, { ...opts, tempDeltaC: 2 });
  expect(series[0].raw?.source).toBe('default');
  expect(series[1]).toMatchObject({ tMinC: 10, raw: { tMinC: 8, source: 'open-meteo-historical-forecast' },
    provenance: { tMinC: 'scenario-delta', precipMm: 'open-meteo-historical-forecast' } });
});

it('keeps offline fallback deterministic and avoids out-of-window requests', async () => {
  const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
  vi.stubGlobal('fetch', fetchMock);
  await buildEnvSeries(date(16), 2, opts);
  expect(fetchMock).not.toHaveBeenCalled();
  const series = await buildEnvSeries(today, 3, opts);
  expect(series.every(d => d.provenance.tMinC === 'default')).toBe(true);
  expect(await buildEnvSeries(today, 3, opts)).toEqual(series);
});
