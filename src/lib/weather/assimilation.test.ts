import { expect, it } from 'vitest';
import type { DailyEnvironment } from '../sim/types';
import { applySiteWeatherBiasToLive, isNeutralSiteWeatherBias, applySiteWeatherBias, fitSiteWeatherBias, parseEcowitt, parseTempest } from './assimilation';

const tag = 'open-meteo-forecast';
const day: DailyEnvironment = {
  date: '2026-06-01', tMinC: 10, tMaxC: 20, gddBase10C: 5, rhMeanPct: 40, windSpeedMaxKmh: 20,
  precipMm: 1, etoMm: 2, provenance: { tMinC: tag, tMaxC: tag, precipMm: tag, etoMm: tag },
};

it('pairs daily extrema, mean RH and peak wind and preserves original readings', () => {
  const observations = parseTempest('timestamp,air_temperature,relative_humidity,wind_avg\n2026-06-01,11,40,1\n2026-06-01,23,60,2\n2026-06-02,90,10,5', 4);
  const bias = fitSiteWeatherBias([day], observations);
  expect(bias).toMatchObject({ deltaTMinC: 1, deltaTMaxC: 3, deltaRhPct: 10 });
  expect(bias.windShelterFactor).toBeCloseTo(0.36);
  const result = applySiteWeatherBias(day, bias);
  expect(result).toMatchObject({ tMinC: 11, tMaxC: 23, rhMeanPct: 50, gddBase10C: 7,
    provenance: { tMinC: 'pws-assimilated', tMaxC: 'pws-assimilated', precipMm: tag },
    raw: { tMinC: 10, tMaxC: 20, precipMm: 1, source: tag } });
  expect(result.windSpeedMaxKmh).toBeCloseTo(7.2);
  expect(applySiteWeatherBias(day, bias)).toEqual(result);
  expect(day.provenance.tMinC).toBe(tag);
  expect(day.raw).toBeUndefined();
});

it('ignores suspect samples and leaves unmatched days unchanged', () => {
  const readings = parseEcowitt([{ date: day.date, tempf: 32, humidity: 90 }], 1);
  const bias = fitSiteWeatherBias([day], readings.map(o => ({ ...o, quality: 'suspect' })));
  expect(applySiteWeatherBias(day, bias)).toEqual(day);
});

it('reads Tempest positional JSON, including epoch seconds and zero rain', () => {
  const rows = parseTempest(JSON.stringify({ obs: [[1704067200, 1, 5, 6, 370, 0, 990, 14, 66, 0, 0, 0, 0]] }), 9);
  expect(rows[0]).toMatchObject({ farmId: 9, date: '2024-01-01', at: '2024-01-01T00:00:00.000Z', source: 'sensor' });
  expect(rows.map(o => o.value)).toEqual([18, 10, 14, 66, 0]);
});

it('normalizes Ambient JSON and Ecowitt CSV units and rejects bad readings', () => {
  const readings = parseEcowitt({ dateutc: 1704067200000, tempf: 68, humidity: 101, windspeedmph: 10, dailyrainin: 1 }, 2);
  expect(readings.map(o => o.unit)).toEqual(['°C', 'km/h', 'mm']);
  expect(readings[0].value).toBe(20);
  expect(readings[1].value).toBeCloseTo(16.09344);
  expect(readings[2].value).toBe(25.4);
  expect(parseEcowitt('Date,"Outdoor Temperature (°C)",Wind Speed (km/h)\n2026-06-01,18,0', 2)
    .map(o => o.value)).toEqual([18, 0]);
  expect(parseTempest('{bad', 2)).toEqual([]);
  expect(parseEcowitt('date,tempf\ninvalid,10', 2)).toEqual([]);
});

it('preserves identity without calibration and recalculates optional live fields immutably', () => {
  const live = Object.freeze({
    tempC: 20, feelsLikeC: 19, windSpeedKmh: 12, windGustsKmh: 16, humidity: 90,
    precipMm: 1, uvIndex: 0, cloudCover: 30, soilTempC: 11, soilMoisture: 0.3,
    weatherCode: 0, weatherDesc: 'Clear', dewPointC: 12, vpdKPa: 1,
  });
  for (const bias of [null, undefined, fitSiteWeatherBias([], [])]) {
    expect(isNeutralSiteWeatherBias(bias)).toBe(true);
    expect(applySiteWeatherBiasToLive(live, bias)).toBe(live);
  }
  const bias = { deltaTMinC: 1, deltaTMaxC: 3, deltaRhPct: 20, windShelterFactor: 0.5 };
  expect(isNeutralSiteWeatherBias(bias)).toBe(false);
  const result = applySiteWeatherBiasToLive(live, bias);
  expect(result).toMatchObject({ tempC: 22, feelsLikeC: 21, humidity: 100, windSpeedKmh: 6, windGustsKmh: 8, vpdKPa: 0 });
  expect(result.dewPointC).toBeCloseTo(22);
  expect(applySiteWeatherBiasToLive(live, { ...bias, deltaRhPct: -100, windShelterFactor: -2 }))
    .toMatchObject({ humidity: 1, windSpeedKmh: 0, windGustsKmh: 0 });
});
