import type { EvidenceOrigin, Observation, ObservationMetric } from '@/types';

export interface ParsedObservationCsv {
  headers: string[];
  rows: string[][];
}

export interface ObservationCsvMetricColumn {
  column: number;
  metric: ObservationMetric;
  unit: string;
}

export interface ObservationCsvMapping {
  dateColumn: number;
  timeColumn?: number;
  dateOrder?: 'auto' | 'mdy' | 'dmy';
  environmentId?: string;
  metricColumns: ObservationCsvMetricColumn[];
}

export interface ObservationCsvResult {
  observations: Omit<Observation, 'id'>[];
  errors: string[];
  skippedValues: number;
}

const METRIC_LABELS: Record<ObservationMetric, string> = {
  airTempC: 'Air temperature',
  rhPct: 'Relative humidity',
  vpdKPa: 'VPD',
  co2Ppm: 'CO₂',
  dliMol: 'DLI',
  soilMoistureFrac: 'Soil moisture',
  soilTempC: 'Soil temperature',
  yieldKg: 'Yield',
  ndvi: 'NDVI',
  stage: 'Stage / biomass fraction',
  precipMm: 'Precipitation',
  windSpeedKmh: 'Wind speed',
  windDirDeg: 'Wind direction',
  leafWetness01: 'Leaf wetness',
  snowDepthCm: 'Snow depth',
};

export const OBSERVATION_METRICS = Object.keys(METRIC_LABELS) as ObservationMetric[];

export function observationMetricLabel(metric: ObservationMetric): string {
  return METRIC_LABELS[metric];
}

export function observationUnits(metric: ObservationMetric): string[] {
  switch (metric) {
    case 'airTempC':
    case 'soilTempC': return ['°C', '°F'];
    case 'rhPct': return ['%', 'fraction'];
    case 'vpdKPa': return ['kPa', 'hPa', 'Pa'];
    case 'co2Ppm': return ['ppm'];
    case 'dliMol': return ['mol/m²/day'];
    case 'ndvi': return ['fraction', 'index'];
    case 'soilMoistureFrac':
    case 'stage':
    case 'leafWetness01': return ['fraction', '%'];
    case 'yieldKg': return ['kg', 'g', 'tonne', 'lb', 'oz'];
    case 'precipMm': return ['mm', 'in'];
    case 'windSpeedKmh': return ['km/h', 'mph', 'm/s'];
    case 'windDirDeg': return ['°'];
    case 'snowDepthCm': return ['cm', 'in', 'm'];
  }
}

function splitCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let afterQuote = false;

  const finishField = () => {
    row.push(field);
    field = '';
    afterQuote = false;
  };
  const finishRow = () => {
    finishField();
    if (row.some((cell) => cell.trim() !== '')) rows.push(row);
    row = [];
  };

  for (let index = 0; index < input.length; index += 1) {
    const char = input[index]!;
    if (inQuotes) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          afterQuote = true;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (afterQuote && char !== ',' && char !== '\r' && char !== '\n' && char !== ' ' && char !== '\t') {
      throw new Error(`Unexpected text after a quoted CSV value near character ${index + 1}.`);
    }
    if (char === '"') {
      if (field.trim() !== '' || afterQuote) throw new Error(`Unexpected quote near character ${index + 1}.`);
      field = '';
      inQuotes = true;
    } else if (char === ',') {
      finishField();
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[index + 1] === '\n') index += 1;
      finishRow();
    } else if (!afterQuote) {
      field += char;
    }
  }

  if (inQuotes) throw new Error('The CSV ends inside a quoted value.');
  if (field !== '' || row.length > 0 || afterQuote) finishRow();
  return rows;
}

/** Parse a wide, header-first CSV while honoring RFC 4180 quoted cells and line breaks. */
export function parseObservationCsv(text: string): ParsedObservationCsv {
  const rows = splitCsv(text);
  if (rows.length === 0) throw new Error('The CSV has no header row.');
  const headers = rows[0]!.map((value) => value.trim());
  if (headers.length === 0 || headers.every((header) => header === '')) throw new Error('The CSV header row is empty.');

  const dataRows = rows.slice(1).map((values, rowIndex) => {
    if (values.length > headers.length) throw new Error(`CSV row ${rowIndex + 2} has more cells than the header row.`);
    return [...values, ...Array.from({ length: headers.length - values.length }, () => '')];
  });
  return { headers, rows: dataRows };
}

function normalizedHeader(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function guessObservationMetric(header: string): ObservationMetric | null {
  const value = normalizedHeader(header);
  if (/\bndvi\b/.test(value)) return 'ndvi';
  if (/soil.*(moisture|water)|moisture.*soil/.test(value)) return 'soilMoistureFrac';
  if (/vpd|vapor pressure deficit|vapour pressure deficit/.test(value)) return 'vpdKPa';
  if (/\bco2\b|carbon dioxide/.test(value)) return 'co2Ppm';
  if (/\bdli\b|daily light integral/.test(value)) return 'dliMol';
  if (/soil.*(temp|temperature)|ground.*(temp|temperature)/.test(value)) return 'soilTempC';
  if (/\b(rh|humidity)\b|relative humidity/.test(value)) return 'rhPct';
  if (/\b(yield|harvest weight)\b/.test(value)) return 'yieldKg';
  if (/\b(stage|biomass fraction|growth fraction)\b/.test(value)) return 'stage';
  if (/\b(temp|temperature)\b/.test(value)) return 'airTempC';
  return null;
}

export function guessObservationUnit(header: string, metric: ObservationMetric): string {
  if (/°\s*f(?![a-z])|fahrenheit|\u2109/i.test(header)) return metric === 'airTempC' || metric === 'soilTempC' ? '°F' : observationUnits(metric)[0]!;
  if (/°\s*c(?![a-z])|celsius|\u2103/i.test(header)) return metric === 'airTempC' || metric === 'soilTempC' ? '°C' : observationUnits(metric)[0]!;
  if (/\b(?:hpa|mbar)\b/i.test(header)) return metric === 'vpdKPa' ? 'hPa' : observationUnits(metric)[0]!;
  if (/\bpa\b/i.test(header) && metric === 'vpdKPa') return 'Pa';
  if (/(?:^|[^a-z])(?:lbs?|pounds?)(?:[^a-z]|$)/i.test(header) && metric === 'yieldKg') return 'lb';
  if (/(?:^|[^a-z])(?:oz|ounces?)(?:[^a-z]|$)/i.test(header) && metric === 'yieldKg') return 'oz';
  if (/\b(?:grams?|g)\b/i.test(header) && metric === 'yieldKg') return 'g';
  if (/\btonnes?\b/i.test(header) && metric === 'yieldKg') return 'tonne';
  if (/\b(?:fraction|0\s*[-–]\s*1)\b/i.test(header) && (metric === 'soilMoistureFrac' || metric === 'stage' || metric === 'rhPct')) return 'fraction';
  if (/%|percent/i.test(header) && (metric === 'soilMoistureFrac' || metric === 'stage' || metric === 'rhPct')) return metric === 'rhPct' ? '%' : '%';
  if (metric === 'soilMoistureFrac') return '%';
  return observationUnits(metric)[0]!;
}

function validIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
}

function parseTimeParts(rawTime: string): { hour24: number; minute: number; second: number; frac: string; tz: string } | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,3})?)?(?:\s*([AaPp][Mm]))?(Z|[+-]\d{2}:?\d{2})?$/i.exec(rawTime.trim());
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;
  const frac = match[4] ?? '';
  const meridiem = match[5]?.toUpperCase();
  const tz = match[6] ?? '';
  if (minute > 59 || second > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    if (meridiem === 'AM') hour = hour === 12 ? 0 : hour;
    else hour = hour === 12 ? 12 : hour + 12;
  } else if (hour > 23) {
    return null;
  }
  return { hour24: hour, minute, second, frac, tz };
}

function attachOptionalTime(date: string, rawTime?: string): { date: string; at?: string } | null {
  if (!rawTime || !rawTime.trim()) return { date };
  const parts = parseTimeParts(rawTime);
  if (!parts) return null;
  if (!parts.tz) return { date };
  const hh = String(parts.hour24).padStart(2, '0');
  const mm = String(parts.minute).padStart(2, '0');
  const ss = String(parts.second).padStart(2, '0');
  const timestamp = `${date}T${hh}:${mm}:${ss}${parts.frac}${parts.tz}`;
  return Number.isFinite(Date.parse(timestamp)) ? { date, at: new Date(timestamp).toISOString() } : null;
}

function parseDate(value: string, dateOrder: 'auto' | 'mdy' | 'dmy' = 'auto'): { date: string; at?: string } | null {
  const raw = value.trim();
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T ](.+))?$/.exec(raw);
  if (iso) {
    const date = `${iso[1]}-${iso[2]!.padStart(2, '0')}-${iso[3]!.padStart(2, '0')}`;
    if (!validIsoDate(date)) return null;
    if (!iso[4]) return { date };
    const withTime = attachOptionalTime(date, iso[4]);
    if (withTime) return withTime;
    const timestamp = `${date}T${iso[4]}`;
    const at = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(timestamp) && Number.isFinite(Date.parse(timestamp))
      ? new Date(timestamp).toISOString()
      : undefined;
    return { date, ...(at ? { at } : {}) };
  }

  const slash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(.+))?$/.exec(raw);
  if (slash) {
    const first = Number(slash[1]);
    const second = Number(slash[2]);
    const rawYear = slash[3]!;
    if (dateOrder === 'auto' && rawYear.length !== 4) return null;
    const yearNum = rawYear.length === 2 ? (Number(rawYear) < 70 ? 2000 + Number(rawYear) : 1900 + Number(rawYear)) : Number(rawYear);
    let month: number;
    let day: number;
    if (dateOrder === 'mdy') {
      month = first;
      day = second;
    } else if (dateOrder === 'dmy') {
      day = first;
      month = second;
    } else {
      if (first <= 12 && second <= 12) return null;
      month = first > 12 ? second : first;
      day = first > 12 ? first : second;
    }
    const date = `${String(yearNum).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (!validIsoDate(date)) return null;
    return attachOptionalTime(date, slash[4]);
  }

  return null;
}

function combineTime(date: { date: string; at?: string }, rawTime: string): { date: string; at?: string } | null {
  const time = rawTime.trim();
  if (!time) return date;
  const parts = parseTimeParts(time);
  if (!parts) return null;
  if (date.at || !parts.tz) return date;
  const hh = String(parts.hour24).padStart(2, '0');
  const mm = String(parts.minute).padStart(2, '0');
  const ss = String(parts.second).padStart(2, '0');
  const timestamp = `${date.date}T${hh}:${mm}:${ss}${parts.frac}${parts.tz}`;
  return Number.isFinite(Date.parse(timestamp)) ? { date: date.date, at: new Date(timestamp).toISOString() } : null;
}

function parseNumber(value: string): number | null {
  const raw = value.trim().replace(/,(?=\d{3}(?:\D|$))/g, '');
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?:\s*[A-Za-z°\u2103\u2109%/·²_-]+)?$/.exec(raw);
  if (!match) return null;
  const number = Number(match[1]);
  return Number.isFinite(number) ? number : null;
}

function normalizeValue(value: number, metric: ObservationMetric, unit: string): { value: number; unit: string } | null {
  let normalized = value;
  let canonicalUnit: string;
  switch (metric) {
    case 'airTempC':
    case 'soilTempC':
      normalized = unit === '°F' ? (value - 32) * 5 / 9 : value;
      canonicalUnit = '°C';
      break;
    case 'rhPct':
      normalized = unit === 'fraction' ? value * 100 : value;
      canonicalUnit = '%';
      break;
    case 'vpdKPa':
      normalized = unit === 'Pa' ? value / 1000 : unit === 'hPa' ? value / 10 : value;
      canonicalUnit = 'kPa';
      break;
    case 'co2Ppm':
      canonicalUnit = 'ppm';
      break;
    case 'dliMol':
      canonicalUnit = 'mol/m²/day';
      break;
    case 'ndvi':
      normalized = Math.max(0, Math.min(1, value));
      canonicalUnit = unit;
      break;
    case 'soilMoistureFrac':
    case 'stage':
    case 'leafWetness01':
      normalized = unit === '%' ? value / 100 : value;
      if (normalized < 0 || normalized > 1) return null;
      canonicalUnit = 'fraction';
      break;
    case 'yieldKg':
      normalized = unit === 'g'
        ? value / 1000
        : unit === 'tonne'
          ? value * 1000
          : unit === 'lb'
            ? value * 0.45359237
            : unit === 'oz'
              ? value * 0.0283495231
              : value;
      canonicalUnit = 'kg';
      break;
    case 'precipMm':
      normalized = unit === 'in' ? value * 25.4 : value;
      canonicalUnit = 'mm';
      break;
    case 'windSpeedKmh':
      normalized = unit === 'mph' ? value * 1.609344 : unit === 'm/s' ? value * 3.6 : value;
      canonicalUnit = 'km/h';
      break;
    case 'windDirDeg':
      normalized = ((value % 360) + 360) % 360;
      canonicalUnit = '°';
      break;
    case 'snowDepthCm':
      normalized = unit === 'in' ? value * 2.54 : unit === 'm' ? value * 100 : value;
      canonicalUnit = 'cm';
      break;
  }
  if ((metric === 'rhPct' && (normalized < 0 || normalized > 100))
    || (metric === 'vpdKPa' && normalized < 0)
    || (metric === 'dliMol' && normalized < 0)
    || (metric === 'yieldKg' && normalized < 0)
    || (metric === 'precipMm' && normalized < 0)
    || (metric === 'windSpeedKmh' && normalized < 0)
    || (metric === 'snowDepthCm' && normalized < 0)) return null;
  return { value: normalized, unit: canonicalUnit };
}

/** Convert mapped columns into canonical observations; invalid rows are reported, never guessed. */
export function mapObservationCsv(
  csv: ParsedObservationCsv,
  farmId: number,
  mapping: ObservationCsvMapping,
): ObservationCsvResult {
  if (!csv.headers[mapping.dateColumn]) throw new Error('Choose a date column.');
  if (mapping.metricColumns.length === 0) throw new Error('Map at least one measurement column.');
  const usedColumns = new Set<number>([mapping.dateColumn]);
  if (mapping.timeColumn !== undefined) {
    if (!csv.headers[mapping.timeColumn]) throw new Error('Choose a valid time column.');
    if (usedColumns.has(mapping.timeColumn)) throw new Error('Date and time columns must be different.');
    usedColumns.add(mapping.timeColumn);
  }
  for (const column of mapping.metricColumns) {
    if (!csv.headers[column.column]) throw new Error('A mapped measurement column is missing.');
    if (usedColumns.has(column.column)) throw new Error('The date column and measurement columns must be different.');
    usedColumns.add(column.column);
    if (!observationUnits(column.metric).includes(column.unit)) throw new Error(`Unsupported unit ${column.unit} for ${column.metric}.`);
  }

  const observations: Omit<Observation, 'id'>[] = [];
  const errors: string[] = [];
  let skippedValues = 0;
  const dateOrder = mapping.dateOrder ?? 'auto';
  csv.rows.forEach((row, rowIndex) => {
    const parsedDate = parseDate(row[mapping.dateColumn] ?? '', dateOrder);
    const date = parsedDate && mapping.timeColumn !== undefined
      ? combineTime(parsedDate, row[mapping.timeColumn] ?? '')
      : parsedDate;
    if (!date) {
      errors.push(`Row ${rowIndex + 2}: date is missing, invalid, or ambiguous; use YYYY-MM-DD or an unambiguous date.`);
      return;
    }
    for (const column of mapping.metricColumns) {
      const raw = row[column.column] ?? '';
      if (raw.trim() === '') {
        skippedValues += 1;
        continue;
      }
      const parsed = parseNumber(raw);
      const normalized = parsed === null ? null : normalizeValue(parsed, column.metric, column.unit);
      if (!normalized) {
        errors.push(`Row ${rowIndex + 2}, ${csv.headers[column.column]}: value is invalid for ${observationMetricLabel(column.metric)} (${column.unit}).`);
        continue;
      }
      observations.push({
        farmId,
        ...(mapping.environmentId ? { environmentId: mapping.environmentId } : {}),
        metric: column.metric,
        value: normalized.value,
        unit: normalized.unit,
        date: date.date,
        ...(date.at ? { at: date.at } : {}),
        source: 'csv',
      });
    }
  });
  return { observations, errors, skippedValues };
}

export interface ObservationCsvPreviewOptions extends ObservationCsvMapping {
  idColumn?: number;
  qualityColumn?: number;
  environmentIdColumn?: number;
  growingSpaceIdColumn?: number;
  levelIdColumn?: number;
  evidenceOriginColumn?: number;
  /** Optional allowlist of valid `environmentId|floor` or `environmentId|space/level` keys. */
  validTargetKeys?: ReadonlySet<string>;
  /** Caller-declared evidence origin from the explicit import path (never inferred from filename). */
  declaredOrigin?: EvidenceOrigin;
  /** Only true when imported through a verified/attributed measured-dataset workflow (T-08). */
  verifiedMeasuredPath?: boolean;
  datasetId?: string;
  manifestDigest?: string;
  existing?: readonly Observation[];
  policy?: 'append-dedup' | 'replace';
  /** When true (default), any row-level error or conflict blocks applying the batch. */
  atomic?: boolean;
}

export interface ObservationCsvPreview {
  policy: 'append-dedup' | 'replace';
  atomic: boolean;
  effectiveOrigin: EvidenceOrigin;
  canApply: boolean;
  parsedCount: number;
  toInsert: Observation[];
  duplicatesSkipped: number;
  skippedValues: number;
  conflicts: string[];
  errors: string[];
  warnings: string[];
}

const VALID_ORIGINS = new Set<EvidenceOrigin>(['synthetic', 'measured', 'reference-model', 'unknown']);

function canonicalTargetScope(envId: string | undefined, spaceId: string | undefined, levelId: string | undefined): string {
  const target = spaceId && levelId ? `${spaceId}/${levelId}` : 'floor';
  return `${envId ?? ''}|${target}`;
}

function samePayload(a: Observation, b: Observation): boolean {
  return a.farmId === b.farmId
    && (a.environmentId ?? '') === (b.environmentId ?? '')
    && (a.growingSpaceId ?? '') === (b.growingSpaceId ?? '')
    && (a.levelId ?? '') === (b.levelId ?? '')
    && a.metric === b.metric
    && Math.abs(a.value - b.value) <= 1e-12
    && a.unit === b.unit
    && a.date === b.date
    && (a.at ?? '') === (b.at ?? '')
    && (a.quality ?? 'ok') === (b.quality ?? 'ok')
    && (a.evidenceOrigin ?? 'unknown') === (b.evidenceOrigin ?? 'unknown');
}

/**
 * Preview a structured observation CSV import with durable provenance, target
 * validation, stable IDs, idempotent deduplication, and atomic/conflict checks.
 * Never infers provenance from filenames; arbitrary CSV rows claiming `measured`
 * outside a verified measured path stay `unknown` with an explicit warning.
 */
export function previewObservationCsvImport(
  csv: ParsedObservationCsv,
  farmId: number,
  options: ObservationCsvPreviewOptions,
): ObservationCsvPreview {
  const policy = options.policy ?? 'append-dedup';
  const atomic = options.atomic !== false;
  const warnings: string[] = [];
  let effectiveOrigin: EvidenceOrigin = options.declaredOrigin ?? 'unknown';
  if (effectiveOrigin === 'measured' && !options.verifiedMeasuredPath) {
    effectiveOrigin = 'unknown';
    warnings.push('Unverified CSV import cannot self-certify as measured; origin stored as unknown.');
  }

  const errors: string[] = [];
  const conflicts: string[] = [];
  let skippedValues = 0;
  let duplicatesSkipped = 0;
  let parsedCount = 0;
  const dateOrder = options.dateOrder ?? 'auto';
  const existingById = new Map<string, Observation>();
  if (policy === 'append-dedup') {
    for (const item of options.existing ?? []) existingById.set(item.id, item);
  }
  const seenInBatch = new Map<string, Observation>();
  const toInsert: Observation[] = [];
  let warnedSelfClaim = false;

  csv.rows.forEach((row, rowIndex) => {
    const lineNo = rowIndex + 2;
    const parsedDate = parseDate(row[options.dateColumn] ?? '', dateOrder);
    const date = parsedDate && options.timeColumn !== undefined
      ? combineTime(parsedDate, row[options.timeColumn] ?? '')
      : parsedDate;
    if (!date) {
      errors.push(`Row ${lineNo}: date is missing, invalid, or ambiguous; use YYYY-MM-DD.`);
      return;
    }

    const rowEnv = options.environmentIdColumn !== undefined
      ? (row[options.environmentIdColumn] ?? '').trim() || undefined
      : options.environmentId;
    const spaceId = options.growingSpaceIdColumn !== undefined
      ? (row[options.growingSpaceIdColumn] ?? '').trim() || undefined
      : undefined;
    const levelId = options.levelIdColumn !== undefined
      ? (row[options.levelIdColumn] ?? '').trim() || undefined
      : undefined;
    if ((spaceId !== undefined) !== (levelId !== undefined)) {
      errors.push(`Row ${lineNo}: growingSpaceId and levelId must both be set or both empty.`);
      return;
    }
    if (options.validTargetKeys && !options.validTargetKeys.has(canonicalTargetScope(rowEnv, spaceId, levelId))) {
      errors.push(`Row ${lineNo}: unknown target ${canonicalTargetScope(rowEnv, spaceId, levelId)}.`);
      return;
    }

    let quality: 'ok' | 'suspect' | undefined;
    if (options.qualityColumn !== undefined) {
      const rawQ = (row[options.qualityColumn] ?? '').trim().toLowerCase();
      if (rawQ === 'ok' || rawQ === 'suspect') quality = rawQ;
      else if (rawQ !== '') {
        errors.push(`Row ${lineNo}: unsupported quality "${rawQ}".`);
        return;
      }
    }

    let rowOrigin: EvidenceOrigin = effectiveOrigin;
    if (options.evidenceOriginColumn !== undefined) {
      const rawO = (row[options.evidenceOriginColumn] ?? '').trim().toLowerCase() as EvidenceOrigin;
      if (rawO) {
        if (!VALID_ORIGINS.has(rawO)) {
          errors.push(`Row ${lineNo}: unsupported evidenceOrigin "${rawO}".`);
          return;
        }
        if (rawO === 'measured' && !options.verifiedMeasuredPath) {
          if (!warnedSelfClaim) {
            warnings.push('CSV column claimed "measured" outside a verified measured import path; downgraded to "unknown".');
            warnedSelfClaim = true;
          }
          rowOrigin = 'unknown';
        } else if (options.declaredOrigin && rawO !== options.declaredOrigin) {
          // Synthetic always wins conservatively over unknown/declared measured.
          rowOrigin = rawO === 'synthetic' || options.declaredOrigin === 'synthetic' ? 'synthetic' : effectiveOrigin;
        } else {
          rowOrigin = rawO;
        }
      }
    }

    const rowIdRaw = options.idColumn !== undefined ? (row[options.idColumn] ?? '').trim() : '';

    for (const column of options.metricColumns) {
      const raw = row[column.column] ?? '';
      if (raw.trim() === '') {
        skippedValues += 1;
        continue;
      }
      const parsed = parseNumber(raw);
      const normalized = parsed === null ? null : normalizeValue(parsed, column.metric, column.unit);
      if (!normalized) {
        errors.push(`Row ${lineNo}, ${csv.headers[column.column]}: invalid value for ${observationMetricLabel(column.metric)} (${column.unit}).`);
        continue;
      }
      parsedCount += 1;
      const id = rowIdRaw
        ? `${rowIdRaw}:${column.metric}`
        : `obs:${farmId}|${canonicalTargetScope(rowEnv, spaceId, levelId)}|${date.date}|${column.metric}`;
      const record: Observation = {
        id,
        farmId,
        ...(rowEnv ? { environmentId: rowEnv } : {}),
        ...(spaceId && levelId ? { growingSpaceId: spaceId, levelId } : {}),
        metric: column.metric,
        value: normalized.value,
        unit: normalized.unit,
        date: date.date,
        ...(date.at ? { at: date.at } : {}),
        source: 'csv',
        evidenceOrigin: rowOrigin,
        ...(options.datasetId ? { datasetId: options.datasetId } : {}),
        ...(options.manifestDigest ? { manifestDigest: options.manifestDigest } : {}),
        ...(quality ? { quality } : {}),
      };

      const prevBatch = seenInBatch.get(id);
      if (prevBatch) {
        if (samePayload(prevBatch, record)) {
          duplicatesSkipped += 1;
          continue;
        }
        conflicts.push(`Row ${lineNo}: conflicting duplicate id "${id}".`);
        continue;
      }
      const prevExisting = existingById.get(id);
      if (prevExisting) {
        if (samePayload(prevExisting, record)) {
          duplicatesSkipped += 1;
          seenInBatch.set(id, prevExisting);
          continue;
        }
        conflicts.push(`Row ${lineNo}: conflicts with existing saved observation "${id}".`);
        continue;
      }
      seenInBatch.set(id, record);
      toInsert.push(record);
    }
  });

  const hasFailure = errors.length > 0 || conflicts.length > 0;
  return {
    policy,
    atomic,
    effectiveOrigin,
    canApply: !atomic || !hasFailure,
    parsedCount,
    toInsert: atomic && hasFailure ? [] : toInsert,
    duplicatesSkipped,
    skippedValues,
    conflicts,
    errors,
    warnings,
  };
}

export interface SplitBiasResult {
  status: 'fitted' | 'insufficient-data';
  evidenceOrigin: EvidenceOrigin;
  canClaimMeasuredValidation: boolean;
  minimumPairs: number;
  trainPairs: number;
  holdoutPairs: number;
  fittedBias: number | null;
  holdoutRawBias: number | null;
  holdoutRawMae: number | null;
  holdoutCorrectedBias: number | null;
  holdoutCorrectedMae: number | null;
}

/**
 * Fit an additive scalar bias on qualified `train` pairs (excluding `suspect`),
 * then evaluate on separate `holdout` pairs. Synthetic datasets can never earn
 * `canClaimMeasuredValidation: true`.
 */
export function fitAndScoreSplitBias(
  pairs: ReadonlyArray<{ split: 'train' | 'holdout'; observed: number; predicted: number; quality?: 'ok' | 'suspect' }>,
  evidenceOrigin: EvidenceOrigin,
  minimumPairs = 14,
): SplitBiasResult {
  const clean = pairs.filter((p) => p.quality !== 'suspect' && Number.isFinite(p.observed) && Number.isFinite(p.predicted));
  const train = clean.filter((p) => p.split === 'train');
  const holdout = clean.filter((p) => p.split === 'holdout');
  const canClaimMeasuredValidation = evidenceOrigin === 'measured' && holdout.length > 0;
  if (train.length < minimumPairs) {
    return {
      status: 'insufficient-data',
      evidenceOrigin,
      canClaimMeasuredValidation: false,
      minimumPairs,
      trainPairs: train.length,
      holdoutPairs: holdout.length,
      fittedBias: null,
      holdoutRawBias: null,
      holdoutRawMae: null,
      holdoutCorrectedBias: null,
      holdoutCorrectedMae: null,
    };
  }
  const fittedBias = train.reduce((s, p) => s + (p.observed - p.predicted), 0) / train.length;
  const holdoutRawBias = holdout.length ? holdout.reduce((s, p) => s + (p.observed - p.predicted), 0) / holdout.length : null;
  const holdoutRawMae = holdout.length ? holdout.reduce((s, p) => s + Math.abs(p.observed - p.predicted), 0) / holdout.length : null;
  const holdoutCorrectedBias = holdout.length
    ? holdout.reduce((s, p) => s + (p.observed - (p.predicted + fittedBias)), 0) / holdout.length
    : null;
  const holdoutCorrectedMae = holdout.length
    ? holdout.reduce((s, p) => s + Math.abs(p.observed - (p.predicted + fittedBias)), 0) / holdout.length
    : null;
  return {
    status: 'fitted',
    evidenceOrigin,
    canClaimMeasuredValidation,
    minimumPairs,
    trainPairs: train.length,
    holdoutPairs: holdout.length,
    fittedBias,
    holdoutRawBias,
    holdoutRawMae,
    holdoutCorrectedBias,
    holdoutCorrectedMae,
  };
}
