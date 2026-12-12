import type { Observation } from '@/types';
import {
  guessObservationMetric,
  guessObservationUnit,
  type ObservationCsvMetricColumn,
  type ParsedObservationCsv,
} from '@/lib/observationCsv';

export type SensorCsvPresetId =
  | 'ac-infinity'
  | 'govee'
  | 'sensorpush'
  | 'inkbird'
  | 'ecowitt'
  | 'soil-lab';

export interface SoilLabSnapshot {
  ph?: number;
  organicMatterPct?: number;
  cecCmolKg?: number;
  sandPct?: number;
  siltPct?: number;
  clayPct?: number;
  pPpm?: number;
  kPpm?: number;
  caPpm?: number;
  mgPpm?: number;
  labLabel: string;
}

export interface DetectedSensorCsvPreset {
  id: SensorCsvPresetId;
  label: string;
  kind: 'timeseries' | 'soil-lab';
  dateColumn: number;
  timeColumn?: number;
  dateOrder: 'auto' | 'mdy' | 'dmy';
  metricColumns: ObservationCsvMetricColumn[];
  inferredFahrenheit: boolean;
  soilLabSnapshot?: SoilLabSnapshot;
}

/**
 * Saturation vapor pressure deficit via Tetens' formula (kPa).
 * `tempC` is air temperature in °C; `rhPct` is relative humidity 0–100%.
 */
export function computeVpdKPa(tempC: number, rhPct: number): number {
  const rh = Math.min(100, Math.max(0, rhPct));
  const esKPa = 0.61078 * Math.exp((17.27 * tempC) / (tempC + 237.3));
  const vpd = esKPa * (1 - rh / 100);
  return Math.max(0, Math.round(vpd * 1000) / 1000);
}

/**
 * Append derived `vpdKPa` observations whenever matching `airTempC` and `rhPct`
 * readings share the same scope/timestamp and no `vpdKPa` observation exists for
 * that slot. Input array is never mutated.
 */
export function enrichObservationsWithVpd(
  observations: readonly Omit<Observation, 'id'>[],
): Omit<Observation, 'id'>[] {
  const scopeKey = (obs: Omit<Observation, 'id'>) => [
    obs.farmId,
    obs.environmentId ?? '',
    obs.growingSpaceId ?? '',
    obs.levelId ?? '',
    obs.date,
    obs.at ?? '',
  ].join('|');

  const tempsBySlot = new Map<string, Omit<Observation, 'id'>[]>();
  const rhsBySlot = new Map<string, Omit<Observation, 'id'>[]>();
  const vpdCountBySlot = new Map<string, number>();

  for (const obs of observations) {
    const key = scopeKey(obs);
    if (obs.metric === 'airTempC') {
      const list = tempsBySlot.get(key) ?? [];
      list.push(obs);
      tempsBySlot.set(key, list);
    } else if (obs.metric === 'rhPct') {
      const list = rhsBySlot.get(key) ?? [];
      list.push(obs);
      rhsBySlot.set(key, list);
    } else if (obs.metric === 'vpdKPa') {
      vpdCountBySlot.set(key, (vpdCountBySlot.get(key) ?? 0) + 1);
    }
  }

  const derived: Omit<Observation, 'id'>[] = [];
  for (const [key, temps] of tempsBySlot) {
    const rhs = rhsBySlot.get(key);
    if (!rhs || rhs.length === 0) continue;
    const existingVpds = vpdCountBySlot.get(key) ?? 0;
    const pairCount = Math.min(temps.length, rhs.length);
    if (existingVpds >= pairCount) continue;
    for (let index = existingVpds; index < pairCount; index += 1) {
      const t = temps[index]!;
      const h = rhs[index]!;
      derived.push({
        farmId: t.farmId,
        ...(t.environmentId ? { environmentId: t.environmentId } : {}),
        ...(t.growingSpaceId && t.levelId ? { growingSpaceId: t.growingSpaceId, levelId: t.levelId } : {}),
        metric: 'vpdKPa',
        value: computeVpdKPa(t.value, h.value),
        unit: 'kPa',
        date: t.date,
        ...(t.at ? { at: t.at } : {}),
        source: t.source,
      });
    }
  }

  return [...observations, ...derived];
}

function parseLooseNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/,(?=\d{3}(?:\D|$))/g, '');
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))/.exec(cleaned);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) ? value : null;
}

function medianColumnValue(rows: string[][], column: number): number | null {
  const values: number[] = [];
  const limit = Math.min(rows.length, 200);
  for (let i = 0; i < limit; i += 1) {
    const num = parseLooseNumber(rows[i]?.[column]);
    if (num !== null) values.push(num);
  }
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  return values.length % 2 === 1 ? values[mid]! : (values[mid - 1]! + values[mid]!) / 2;
}

function hasExplicitTempUnit(header: string): boolean {
  return /°\s*[cf](?![a-z])|fahrenheit|celsius|\u2103|\u2109|\(\s*[cf]\s*\)/i.test(header);
}

function resolveTempUnit(
  header: string,
  rows: string[][],
  column: number,
  metric: 'airTempC' | 'soilTempC',
): { unit: string; inferredFahrenheit: boolean } {
  if (/°\s*f(?![a-z])|fahrenheit|\u2109|\(\s*f\s*\)/i.test(header)) {
    return { unit: '°F', inferredFahrenheit: false };
  }
  if (/°\s*c(?![a-z])|celsius|\u2103|\(\s*c\s*\)/i.test(header)) {
    return { unit: '°C', inferredFahrenheit: false };
  }
  const guessed = guessObservationUnit(header, metric);
  if (hasExplicitTempUnit(header)) {
    return { unit: guessed, inferredFahrenheit: false };
  }
  const median = medianColumnValue(rows, column);
  if (median !== null && median > 45) {
    return { unit: '°F', inferredFahrenheit: true };
  }
  return { unit: guessed, inferredFahrenheit: false };
}

function inferDateOrder(
  rows: string[][],
  dateColumn: number,
  defaultSlashOrder: 'auto' | 'mdy' | 'dmy' = 'mdy',
): 'auto' | 'mdy' | 'dmy' {
  let sawSlash = false;
  let sawFirstOver12 = false;
  let sawSecondOver12 = false;
  const limit = Math.min(rows.length, 100);
  for (let i = 0; i < limit; i += 1) {
    const raw = (rows[i]?.[dateColumn] ?? '').trim();
    if (!raw) continue;
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(raw)) return 'auto';
    const slash = /^(\d{1,2})\/(\d{1,2})\/\d{2,4}/.exec(raw);
    if (slash) {
      sawSlash = true;
      const first = Number(slash[1]);
      const second = Number(slash[2]);
      if (first > 12) sawFirstOver12 = true;
      if (second > 12) sawSecondOver12 = true;
    }
  }
  if (!sawSlash) return 'auto';
  if (sawFirstOver12 && !sawSecondOver12) return 'dmy';
  if (sawSecondOver12 && !sawFirstOver12) return 'mdy';
  return defaultSlashOrder;
}

function isLbsPerAcre(text: string): boolean {
  return /\b(?:lbs?|pounds?)\s*(?:\/|per)\s*(?:ac(?:re)?|a)\b/i.test(text);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

type SoilFieldKey =
  | 'ph'
  | 'organicMatterPct'
  | 'cecCmolKg'
  | 'sandPct'
  | 'siltPct'
  | 'clayPct'
  | 'pPpm'
  | 'kPpm'
  | 'caPpm'
  | 'mgPpm';

function classifySoilLabField(label: string): SoilFieldKey | null {
  const clean = label.trim().toLowerCase();
  if (!clean) return null;
  if (/^(?:soil\s*)?ph\b|\bsoil\s*ph\b|\bwater\s*ph\b/.test(clean) && !/phosph/.test(clean)) return 'ph';
  if (/\borganic\s*matter\b|^(?:om|som)\b|\bom\s*(?:\(|%)/.test(clean)) return 'organicMatterPct';
  if (/\b(?:cec|t\.?e\.?c\.?|cation\s*exchange(?:\s*capacity)?)\b/.test(clean)) return 'cecCmolKg';
  if (/\bsand\b/.test(clean)) return 'sandPct';
  if (/\bsilt\b/.test(clean)) return 'siltPct';
  if (/\bclay\b/.test(clean)) return 'clayPct';
  if (/\bphosphorus\b|\bp2o5\b|\b(?:bray|mehlich|olsen)\s*p\b|^p(?:\s*[\(\[-]|$|\s+ppm|\s+lbs?|\s+mg\/kg)/.test(clean)) return 'pPpm';
  if (/\bpotassium\b|\bk2o\b|^k(?:\s*[\(\[-]|$|\s+ppm|\s+lbs?|\s+mg\/kg)/.test(clean)) return 'kPpm';
  if (/\bcalcium\b|^ca(?:\s*[\(\[-]|$|\s+ppm|\s+lbs?|\s+mg\/kg)/.test(clean)) return 'caPpm';
  if (/\bmagnesium\b|^mg(?:\s*[\(\[-]|$|\s+ppm|\s+lbs?|\s+mg\/kg)/.test(clean) && !/mg\/kg|mg\/l/.test(clean.replace(/^mg\b/, ''))) return 'mgPpm';
  return null;
}

function detectLabLabel(parsed: ParsedObservationCsv): string {
  const sample = [
    ...parsed.headers,
    ...parsed.rows.slice(0, 10).flat(),
  ].join(' ');
  if (/logan\s*labs?/i.test(sample)) return 'Logan Labs Soil Test';
  if (/waypoint/i.test(sample)) return 'Waypoint Analytical Soil Test';
  if (/mysoil/i.test(sample)) return 'MySoil Test Report';
  return 'Soil Lab Test Report';
}

function detectSoilLabPreset(parsed: ParsedObservationCsv): DetectedSensorCsvPreset | null {
  const { headers, rows } = parsed;
  if (rows.length === 0) return null;

  // Reject multi-row sensor timeseries (e.g. >3 distinct timestamps with weather metrics).
  const hasWeatherMetrics = headers.some((h) => /\b(rh|humidity|vpd|dew\s*point)\b/i.test(h));
  if (hasWeatherMetrics) return null;

  const dateCol = headers.findIndex((h) => /^(?:date|time|timestamp)\b/i.test(h.trim()));
  if (dateCol >= 0) {
    const distinctDates = new Set(rows.map((r) => (r[dateCol] ?? '').trim()).filter(Boolean));
    if (distinctDates.size >= 4) return null;
  }

  // Case 1: Wide soil-lab table (one row per sample, columns for pH / OM / CEC / P / K / Ca / Mg).
  const fieldCols = new Map<SoilFieldKey, { col: number; header: string }>();
  headers.forEach((header, col) => {
    const field = classifySoilLabField(header);
    if (field && !fieldCols.has(field)) {
      fieldCols.set(field, { col, header });
    }
  });

  const coreChemistry: SoilFieldKey[] = ['organicMatterPct', 'cecCmolKg', 'pPpm', 'kPpm', 'caPpm', 'mgPpm'];
  if (fieldCols.has('ph') && coreChemistry.filter((k) => fieldCols.has(k)).length >= 2) {
    const firstRow = rows.find((row) => row.some((cell) => parseLooseNumber(cell) !== null)) ?? rows[0]!;
    const snapshot: SoilLabSnapshot = { labLabel: detectLabLabel(parsed) };
    for (const [field, { col, header }] of fieldCols) {
      const rawCell = firstRow[col] ?? '';
      const num = parseLooseNumber(rawCell);
      if (num === null) continue;
      const isNutrient = field === 'pPpm' || field === 'kPpm' || field === 'caPpm' || field === 'mgPpm';
      const converted = isNutrient && (isLbsPerAcre(header) || isLbsPerAcre(rawCell)) ? round2(num / 2) : round2(num);
      snapshot[field] = converted;
    }
    return {
      id: 'soil-lab',
      label: snapshot.labLabel,
      kind: 'soil-lab',
      dateColumn: -1,
      dateOrder: 'auto',
      metricColumns: [],
      inferredFahrenheit: false,
      soilLabSnapshot: snapshot,
    };
  }

  // Case 2: Vertical key-value report (e.g. Parameter, Result, Unit).
  const paramCol = headers.findIndex((h) => /\b(parameter|analyte|nutrient|test|property|metric|element)\b/i.test(h));
  const valueCol = headers.findIndex((h, idx) => idx !== paramCol && /\b(value|result|level|reading|amount|measured)\b/i.test(h));
  const unitCol = headers.findIndex((h, idx) => idx !== paramCol && idx !== valueCol && /\bunit/i.test(h));

  if (paramCol >= 0 && valueCol >= 0) {
    const found = new Map<SoilFieldKey, number>();
    for (const row of rows) {
      const paramName = row[paramCol] ?? '';
      const field = classifySoilLabField(paramName);
      if (!field || found.has(field)) continue;
      const rawValue = row[valueCol] ?? '';
      const num = parseLooseNumber(rawValue);
      if (num === null) continue;
      const unitText = `${paramName} ${rawValue} ${unitCol >= 0 ? row[unitCol] ?? '' : ''}`;
      const isNutrient = field === 'pPpm' || field === 'kPpm' || field === 'caPpm' || field === 'mgPpm';
      found.set(field, isNutrient && isLbsPerAcre(unitText) ? round2(num / 2) : round2(num));
    }
    if (found.has('ph') && coreChemistry.filter((k) => found.has(k)).length >= 2) {
      const snapshot: SoilLabSnapshot = { labLabel: detectLabLabel(parsed) };
      for (const [field, value] of found) {
        snapshot[field] = value;
      }
      return {
        id: 'soil-lab',
        label: snapshot.labLabel,
        kind: 'soil-lab',
        dateColumn: -1,
        dateOrder: 'auto',
        metricColumns: [],
        inferredFahrenheit: false,
        soilLabSnapshot: snapshot,
      };
    }
  }

  return null;
}

function buildTimeseriesMetrics(
  headers: string[],
  rows: string[][],
  skipColumns: Set<number>,
): { metricColumns: ObservationCsvMetricColumn[]; inferredFahrenheit: boolean } {
  const metricColumns: ObservationCsvMetricColumn[] = [];
  let inferredFahrenheit = false;

  headers.forEach((header, column) => {
    if (skipColumns.has(column)) return;
    if (/dew\s*point/i.test(header)) return;
    const metric = guessObservationMetric(header);
    if (!metric) return;
    if (metric === 'airTempC' || metric === 'soilTempC') {
      const resolved = resolveTempUnit(header, rows, column, metric);
      if (resolved.inferredFahrenheit) inferredFahrenheit = true;
      metricColumns.push({ column, metric, unit: resolved.unit });
      return;
    }
    metricColumns.push({ column, metric, unit: guessObservationUnit(header, metric) });
  });

  return { metricColumns, inferredFahrenheit };
}

/**
 * Inspect parsed CSV headers & sample rows to auto-detect common smart-sensor
 * logger formats (AC Infinity, Govee, SensorPush, Inkbird, Ecowitt) or a
 * soil-lab chemistry report (Logan Labs, Waypoint, MySoil, generic).
 */
export function detectSensorCsvPreset(parsed: ParsedObservationCsv): DetectedSensorCsvPreset | null {
  const { headers, rows } = parsed;
  if (headers.length < 2) return null;

  // 1. Soil Test Lab report (check before timeseries).
  const soilLab = detectSoilLabPreset(parsed);
  if (soilLab) return soilLab;

  const dateColumn = headers.findIndex((h) => /\b(time|date|timestamp)\b/i.test(h.replace(/[_-]+/g, ' ')));
  if (dateColumn < 0) return null;

  const timeColumnIndex = headers.findIndex(
    (h, idx) => idx !== dateColumn && /^time(?:\s*\(|$|\s)/i.test(h.trim()),
  );
  const hasSeparateDateAndTime =
    /^date(?:\s*\(|$|\s)/i.test(headers[dateColumn]!.trim()) && timeColumnIndex >= 0;

  const hasTemp = headers.some((h, idx) => idx !== dateColumn && idx !== timeColumnIndex && /\b(temp|temperature)\b/i.test(h.replace(/[_-]+/g, ' ')) && !/soil/i.test(h));
  const hasHumidity = headers.some((h, idx) => idx !== dateColumn && idx !== timeColumnIndex && /\b(rh|humidity)\b|relative.?humidity/i.test(h.replace(/[_-]+/g, ' ')));
  const hasVpd = headers.some((h, idx) => idx !== dateColumn && idx !== timeColumnIndex && /\bvpd\b|vapou?r\s*pressure\s*deficit/i.test(h.replace(/[_-]+/g, ' ')));
  const hasDewpoint = headers.some((h, idx) => idx !== dateColumn && idx !== timeColumnIndex && /dew\s*point/i.test(h.replace(/[_-]+/g, ' ')));
  const hasUnicodeTemp = headers.some((h) => /[\u2103\u2109]/.test(h));
  const soilMoistureCols = headers.filter((h) => /soil\s*moisture|soilmoisture/i.test(h));

  // 2. SensorPush: Timestamp + Temperature + Humidity + Dewpoint (+ optional VPD).
  if (hasTemp && hasHumidity && hasDewpoint) {
    const skip = new Set<number>([dateColumn]);
    const { metricColumns, inferredFahrenheit } = buildTimeseriesMetrics(headers, rows, skip);
    if (metricColumns.length > 0) {
      return {
        id: 'sensorpush',
        label: 'SensorPush',
        kind: 'timeseries',
        dateColumn,
        dateOrder: inferDateOrder(rows, dateColumn, 'mdy'),
        metricColumns,
        inferredFahrenheit,
      };
    }
  }

  // 3. Govee (H5075 / H5179): `Timestamp for sample frequency...` or `Temperature_Fahrenheit`/`Temperature_Celsius` + `Relative_Humidity`.
  const isGoveeHeader =
    headers.some((h) => /timestamp\s+for\s+sample\s+frequency/i.test(h)) ||
    (headers.some((h) => /temperature_(?:fahrenheit|celsius)/i.test(h)) &&
      headers.some((h) => /relative_humidity/i.test(h)));
  if (isGoveeHeader) {
    const skip = new Set<number>([dateColumn]);
    const { metricColumns, inferredFahrenheit } = buildTimeseriesMetrics(headers, rows, skip);
    if (metricColumns.length > 0) {
      return {
        id: 'govee',
        label: 'Govee Hygrometer',
        kind: 'timeseries',
        dateColumn,
        dateOrder: inferDateOrder(rows, dateColumn, 'mdy'),
        metricColumns,
        inferredFahrenheit,
      };
    }
  }

  // 4. Ecowitt: Soil Moisture / Soilmoisture multi-channel columns + optional Outdoor Temp / Humidity / Soil Temp.
  const isEcowitt =
    headers.some((h) => /soilmoisture/i.test(h)) ||
    soilMoistureCols.length >= 2 ||
    (soilMoistureCols.length >= 1 && headers.some((h) => /\b(outdoor|soil\s*temp|ch\s*\d)\b/i.test(h)));
  if (isEcowitt) {
    const skip = new Set<number>([dateColumn, ...(hasSeparateDateAndTime ? [timeColumnIndex] : [])]);
    const { metricColumns, inferredFahrenheit } = buildTimeseriesMetrics(headers, rows, skip);
    if (metricColumns.length > 0) {
      return {
        id: 'ecowitt',
        label: 'Ecowitt Weather & Soil',
        kind: 'timeseries',
        dateColumn,
        ...(hasSeparateDateAndTime ? { timeColumn: timeColumnIndex } : {}),
        dateOrder: inferDateOrder(rows, dateColumn, 'mdy'),
        metricColumns,
        inferredFahrenheit,
      };
    }
  }

  // 5. AC Infinity (Controller 69 / UIS): Time/Date + Temp + Humidity + VPD (without Dewpoint).
  if (hasTemp && hasHumidity && hasVpd && !hasDewpoint) {
    const skip = new Set<number>([dateColumn, ...(hasSeparateDateAndTime ? [timeColumnIndex] : [])]);
    const { metricColumns, inferredFahrenheit } = buildTimeseriesMetrics(headers, rows, skip);
    if (metricColumns.length > 0) {
      return {
        id: 'ac-infinity',
        label: 'AC Infinity Controller 69',
        kind: 'timeseries',
        dateColumn,
        ...(hasSeparateDateAndTime ? { timeColumn: timeColumnIndex } : {}),
        dateOrder: inferDateOrder(rows, dateColumn, 'mdy'),
        metricColumns,
        inferredFahrenheit,
      };
    }
  }

  // 6. Inkbird: split Date + Time columns or Unicode ℃/℉.
  if ((hasSeparateDateAndTime && (hasTemp || hasHumidity)) || (hasUnicodeTemp && hasTemp)) {
    const skip = new Set<number>([dateColumn, ...(hasSeparateDateAndTime ? [timeColumnIndex] : [])]);
    const { metricColumns, inferredFahrenheit } = buildTimeseriesMetrics(headers, rows, skip);
    if (metricColumns.length > 0) {
      return {
        id: 'inkbird',
        label: 'Inkbird Sensor',
        kind: 'timeseries',
        dateColumn,
        ...(hasSeparateDateAndTime ? { timeColumn: timeColumnIndex } : {}),
        dateOrder: inferDateOrder(rows, dateColumn, 'mdy'),
        metricColumns,
        inferredFahrenheit,
      };
    }
  }

  return null;
}
