import { dewPointMagnusC, vaporPressureDeficitKPa } from './canonical';
import type { ObservationInput, WeatherCurrent } from '@/types';
import { mapObservationCsv, parseObservationCsv, type ObservationCsvMetricColumn } from '../observationCsv';
import type { DailyEnvironment } from '../sim/types';
import type { StationFeedAdapter } from './providers';

export interface SiteWeatherBias {
  deltaTMinC: number;
  deltaTMaxC: number;
  deltaRhPct: number;
  windShelterFactor: number;
}

export interface SiteWeatherBiasRecord extends SiteWeatherBias {
  farmId: number;
  updatedAt: string;
  pairedDays: number;
  source: 'tempest' | 'ecowitt' | 'csv' | 'manual';
}

export function isNeutralSiteWeatherBias(bias: SiteWeatherBias | null | undefined): boolean {
  return !bias || (bias.deltaTMinC === 0 && bias.deltaTMaxC === 0
    && bias.deltaRhPct === 0 && bias.windShelterFactor === 1);
}

export function applySiteWeatherBiasToLive(current: WeatherCurrent, bias: SiteWeatherBias | null | undefined): WeatherCurrent {
  if (!bias || isNeutralSiteWeatherBias(bias)) return current;
  const shift = (bias.deltaTMinC + bias.deltaTMaxC) / 2;
  const tempC = current.tempC + shift;
  const humidity = Math.min(100, Math.max(1, current.humidity + bias.deltaRhPct));
  const wind = Math.max(0, bias.windShelterFactor);
  return {
    ...current, tempC, feelsLikeC: current.feelsLikeC + shift, humidity,
    windSpeedKmh: current.windSpeedKmh * wind,
    ...(current.windGustsKmh !== undefined ? { windGustsKmh: current.windGustsKmh * wind } : {}),
    ...(current.dewPointC !== undefined ? { dewPointC: dewPointMagnusC(tempC, humidity) } : {}),
    ...(current.vpdKPa !== undefined ? { vpdKPa: vaporPressureDeficitKPa(tempC, humidity) } : {}),
  };
}

const mean = (values: number[], fallback = 0) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : fallback;

/** Pass observations for one site. Each paired date has equal weight regardless of sampling rate. */
export function fitSiteWeatherBias(days: readonly DailyEnvironment[], observations: readonly ObservationInput[]): SiteWeatherBias {
  const samples = new Map<string, number[]>();
  for (const o of observations) {
    if (o.quality === 'suspect' || !Number.isFinite(o.value)) continue;
    const key = o.date + o.metric;
    const values = samples.get(key) ?? [];
    values.push(o.value);
    samples.set(key, values);
  }
  const lows: number[] = [];
  const highs: number[] = [];
  const humidity: number[] = [];
  const wind: number[] = [];
  for (const day of days) {
    const temps = samples.get(day.date + 'airTempC');
    const rh = samples.get(day.date + 'rhPct');
    const speeds = samples.get(day.date + 'windSpeedKmh');
    // A lone reading cannot represent both daily extrema.
    if (temps && temps.length >= 2) {
      lows.push(Math.min(...temps) - day.tMinC);
      highs.push(Math.max(...temps) - day.tMaxC);
    }
    if (rh && day.rhMeanPct !== undefined) humidity.push(mean(rh) - day.rhMeanPct);
    if (speeds && day.windSpeedMaxKmh && day.windSpeedMaxKmh > 0) {
      wind.push(Math.max(...speeds) / day.windSpeedMaxKmh);
    }
  }
  return {
    deltaTMinC: mean(lows), deltaTMaxC: mean(highs),
    deltaRhPct: mean(humidity), windShelterFactor: mean(wind, 1),
  };
}

export function applySiteWeatherBias(day: DailyEnvironment, bias: SiteWeatherBias): DailyEnvironment {
  const result = { ...day, provenance: { ...day.provenance } };
  const { tMinC, tMaxC, precipMm } = day;
  if (bias.deltaTMinC || bias.deltaTMaxC) {
    result.tMinC = tMinC + bias.deltaTMinC;
    result.tMaxC = Math.max(result.tMinC, tMaxC + bias.deltaTMaxC);
    result.raw ??= { tMinC, tMaxC, precipMm, source: day.provenance.tMinC };
    if (result.tMinC !== tMinC) result.provenance.tMinC = 'pws-assimilated';
    if (result.tMaxC !== tMaxC) result.provenance.tMaxC = 'pws-assimilated';
    result.gddBase10C = Math.max(0, (result.tMinC + result.tMaxC) / 2 - 10);
  }
  if (day.rhMeanPct !== undefined) result.rhMeanPct = Math.max(0, Math.min(100, day.rhMeanPct + bias.deltaRhPct));
  if (day.windSpeedMaxKmh !== undefined) result.windSpeedMaxKmh = Math.max(0, day.windSpeedMaxKmh * bias.windShelterFactor);
  return result;
}

type Measurement = [ObservationInput['metric'], string];
const measurements: Record<string, Measurement> = {
  airtemperature: ['airTempC', '°C'], airtemperaturec: ['airTempC', '°C'],
  temp: ['airTempC', '°C'], temperature: ['airTempC', '°C'], airtemperaturef: ['airTempC', '°F'],
  tempc: ['airTempC', '°C'], temperaturec: ['airTempC', '°C'], outdoortemperaturec: ['airTempC', '°C'],
  tempf: ['airTempC', '°F'], temperaturef: ['airTempC', '°F'], outdoortemperaturef: ['airTempC', '°F'],
  rh: ['rhPct', '%'], humidity: ['rhPct', '%'], relativehumidity: ['rhPct', '%'], outdoorhumidity: ['rhPct', '%'],
  windavgms: ['windSpeedKmh', 'm/s'], windaverage: ['windSpeedKmh', 'm/s'],
  windavg: ['windSpeedKmh', 'm/s'], windspeedms: ['windSpeedKmh', 'm/s'],
  windspeedmph: ['windSpeedKmh', 'mph'], windspeedkmh: ['windSpeedKmh', 'km/h'],
  winddirectiondeg: ['windDirDeg', '°'], winddirection: ['windDirDeg', '°'], winddir: ['windDirDeg', '°'],
  precipitationmm: ['precipMm', 'mm'], rainaccumulated: ['precipMm', 'mm'], precip: ['precipMm', 'mm'],
  rainmm: ['precipMm', 'mm'], dailyrainin: ['precipMm', 'in'], dailyrainmm: ['precipMm', 'mm'],
};

function timestamp(value: string) {
  if (!/^\d{10}(\d{3})?$/.test(value)) return value;
  return new Date(Number(value) * (value.length === 10 ? 1000 : 1)).toISOString();
}

function parseStation(input: unknown, farmId: number, tempest: boolean): ObservationInput[] {
  try {
    const csv = typeof input === 'string' && !/^\s*[\[{]/.test(input);
    const data = typeof input === 'string' && !csv ? JSON.parse(input) : input;
    let headers: string[];
    let rows: string[][];
    if (csv) {
      ({ headers, rows } = parseObservationCsv(String(input)));
    } else {
      const records: Record<string, unknown>[] = data?.obs ?? data?.observations ?? data?.data ?? (Array.isArray(data) ? data : [data]);
      if (tempest && Array.isArray(records[0])) {
        // WeatherFlow obs_st positional fields, through the interval rain total.
        headers = ['timestamp', '', 'wind_avg', '', 'wind_direction', '', '', 'air_temperature',
          'relative_humidity', '', '', '', 'rain_accumulated'];
        rows = records.map(record => headers.map((_, i) => String(record[i] ?? '')));
      } else {
        headers = [...new Set(records.flatMap(record => Object.keys(record)))];
        rows = records.map(record => headers.map(key => String(record[key] ?? '')));
      }
    }
    const keys = headers.map(h => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    const dateColumn = keys.findIndex(k => ['timestamp', 'timestampunix', 'timeepoch', 'timeutc', 'epoch', 'dateutc', 'date', 'datetime', 'time', 'localtime'].includes(k));
    if (dateColumn < 0) return [];
    for (const row of rows) row[dateColumn] = timestamp(row[dateColumn]);
    const metricColumns: ObservationCsvMetricColumn[] = [];
    keys.forEach((key, column) => {
      const measurement = measurements[key] ?? (key === 'windspeed' ? ['windSpeedKmh', tempest ? 'm/s' : 'km/h'] : undefined);
      if (measurement) metricColumns.push({ column, metric: measurement[0], unit: measurement[1] });
    });
    if (!metricColumns.length) return [];
    const { observations } = mapObservationCsv({ headers, rows }, farmId, { dateColumn, metricColumns });
    return csv ? observations : observations.map(o => ({ ...o, source: 'sensor' }));
  } catch {
    return [];
  }
}

export const parseTempest = (input: unknown, farmId: number) => parseStation(input, farmId, true);
export const parseEcowitt = (input: unknown, farmId: number) => parseStation(input, farmId, false);

export const tempestAdapter: StationFeedAdapter = { id: 'tempest', parse: parseTempest };
export const ecowittAdapter: StationFeedAdapter = { id: 'ecowitt-ambient', parse: parseEcowitt };
