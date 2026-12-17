import { expect, it } from 'vitest';
import type { ForecastDay, Weather } from '@/types';
import { buildForecastTimeline, resolveForecastCanonical } from './forecastPlayback';

const weather: Weather = {
  timestamp: '2026-01-01T12:00:00Z', cached: false,
  current: { tempC: -4, feelsLikeC: -6, humidity: 80, soilMoisture: 30, cloudCover: 50,
    soilTempC: 0, uvIndex: 1, weatherCode: 0, weatherDesc: 'Clear sky', precipMm: 0, windSpeedKmh: 8 },
  nowcast15m: Array.from({ length: 26 }, (_, i) => ({
    time: new Date(Date.UTC(2026, 0, 1, 22, 15 * i)).toISOString().slice(0, 16),
    windSpeedKmh: 14, windGustsKmh: 28, visibilityM: 1000, shortwaveWm2: 0, weatherCode: 73,
    precipMm: 0.5, rainMm: 0, snowfallCm: 0.5,
  })),
};
const days: ForecastDay[] = Array.from({ length: 7 }, (_, i) => ({
  date: '2026-01-0' + (i + 1), minTempC: -5, maxTempC: 9, precipMm: 0, weatherCode: 1,
}));
const coords = { lat: 45, lng: -122 };

it('caps quarter-hours, keeps the remaining phases after a local midnight crossing', () => {
  const frames = buildForecastTimeline(weather, days);
  expect(frames).toHaveLength(24 + 6 * 3);
  expect(frames[1]).toMatchObject({ horizon: 'nowcast15m', dateISO: '2026-01-01', timeOfDay01: 22.25 / 24,
    current: { precipMm: 2, snowfallCm: 2, weatherDesc: 'Snow', windSpeedKmh: 14,
      windGustsKmh: 28, visibilityM: 1000, shortwaveWm2: 0 } });
  expect(frames[8].timeOfDay01).toBe(0);
  expect(frames[23].current.snowDepthM).toBeCloseTo(0.12);
  expect(frames.slice(23, 27).map(f => f.subLabel)).toEqual([
    '2026-01-02 03:45', '2026-01-02 06:00', '2026-01-02 13:00', '2026-01-02 19:00',
  ]);
  expect(frames.map(f => f.subLabel)).toEqual(frames.map(f => f.subLabel).sort());
  expect(new Set(frames.map(f => f.id)).size).toBe(frames.length);
  expect(buildForecastTimeline(weather, days)).toEqual(frames);
  expect(buildForecastTimeline(undefined, null)).toEqual([]);
});

it.each([
  ['11:45', ['Peak', 'Dusk']],
  ['13:00', ['Dusk']],
  ['19:00', []],
] as const)('only adds phases strictly after %s with one third of the daily snow per phase', (clock, labels) => {
  const point = { ...weather.nowcast15m![0], time: '2026-01-02T' + clock };
  const daily = { ...days[1], minTempC: -8, maxTempC: -2, snowfallCm: 9, precipMm: 9 };
  const frames = buildForecastTimeline({ ...weather, nowcast15m: [point] }, [daily]);
  expect(frames.slice(1).map(f => f.label)).toEqual(labels);
  expect(frames.at(-1)!.current.snowDepthM).toBeCloseTo(0.005 + labels.length * 0.03);
});

it('falls back to finite cloud and humidity estimates for unknown WMO codes', () => {
  const nowcast15m = weather.nowcast15m!.slice(0, 2).map((point, i) => ({ ...point, weatherCode: i ? 1.5 : -1 }));
  const frames = buildForecastTimeline({ ...weather, nowcast15m }, [{ ...days[1], weatherCode: -3 }]);
  for (const { current } of frames) {
    expect(Number.isFinite(current.cloudCover)).toBe(true);
    expect(Number.isFinite(current.humidity)).toBe(true);
  }
  expect(frames[1].current.cloudCover).toBe(96);
  expect(frames[2].current.cloudCover).toBe(96);
});

it('builds seven diurnal triplets without nowcast data and applies site bias once', () => {
  const frames = buildForecastTimeline({ ...weather, nowcast15m: [] }, days);
  expect(frames).toHaveLength(21);
  expect(frames.slice(0, 3).map(f => [f.label, f.timeOfDay01, f.current.tempC])).toEqual([
    ['Dawn', 6 / 24, -5], ['Peak', 13 / 24, 9], ['Dusk', 19 / 24, 2],
  ]);
  const siteBias = { deltaTMinC: 1, deltaTMaxC: 3, deltaRhPct: 5, windShelterFactor: 0.5 };
  const calibrated = resolveForecastCanonical(frames[1], { ...coords, siteBias });
  expect(calibrated).toMatchObject({ tempC: 11, windSpeedKmh: 4, source: 'forecast' });
  expect(resolveForecastCanonical(frames[1], coords).tempC).toBe(9);
  expect(resolveForecastCanonical(frames[1], { ...coords, siteBias })).toEqual(calibrated);
});

it('integrates actual rainfall once and carries drainage and snowmelt through dry frames', () => {
  const rain = { ...weather.nowcast15m![0], precipMm: 5, rainMm: 5, snowfallCm: 0, weatherCode: 65 };
  const dry = { ...rain, time: '2026-01-01T22:15', precipMm: 0, rainMm: 0, weatherCode: 0 };
  const frames = buildForecastTimeline({ ...weather, nowcast15m: [rain, dry] }, days);
  expect(frames[0].current.precipMm).toBe(20);
  expect(frames[0].current.soilMoisture).toBeCloseTo(39, 0);
  expect(frames[1].current.soilMoisture).toBeLessThan(frames[0].current.soilMoisture);
  const damp = resolveForecastCanonical(frames[1], coords);
  expect(damp.puddleFill01).toBeGreaterThan(0);
  expect(resolveForecastCanonical(frames.at(-1)!, coords).puddleFill01).toBeLessThan(damp.puddleFill01);
  const snow = buildForecastTimeline(weather, days);
  expect(snow[25].current.snowDepthM).toBeLessThan(snow[24].current.snowDepthM!);
  expect(snow[25].current.soilMoisture).toBeGreaterThan(snow[24].current.soilMoisture);
});
