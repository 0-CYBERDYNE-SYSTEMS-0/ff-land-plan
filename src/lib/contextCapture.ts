// Zero-key farmer context ingestion:
// - Photo EXIF (JPEG & iPhone HEIC via exifr lite) + keyless location hydration
//   (BigDataCloud reverse geocode, PHZM USDA hardiness zone, ERA5 10-yr frost
//   normals, USDA SSURGO / SoilGrids soil profile, SunCalc solar geometry).
// - Deterministic offline NLP parser (`parseFarmerNote`) turning plain-English
//   or voice-dictated notes into structured garden dimensions, surface, crops,
//   observations, watering/fertilizing interventions, and soil hints.
// - Optional BYOK multimodal AI upgrade (Gemini / OpenRouter / Anthropic /
//   OpenAI / local Ollama) stored strictly in browser localStorage.

// @ts-expect-error exifr ships root types only; dist/lite.esm.mjs is the tree-shaken JPEG+HEIC ESM build.
import exifr from 'exifr/dist/lite.esm.mjs';
import * as SunCalc from 'suncalc';

import { fetchClimateNormals, type ClimateNormals } from '@/lib/climate';
import { fetchSoilProfile, type SoilProfile } from '@/lib/soil';
import type { Crop, ObservationMetric, PlanSurface, SoilType } from '@/types';

const FETCH_TIMEOUT_MS = 12_000;
const BYOK_STORAGE_KEY = 'ff-pro:byok-ai:v1';

// --- Photo EXIF + Keyless Location Auto-Hydration ----------------------------

export interface ReverseGeocodeInfo {
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  postcode: string | null;
  displayLabel: string | null;
}

export interface DaylightSummary {
  daylightHours: number | null;
  solarNoonAltitudeDeg: number | null;
  sunriseIso: string | null;
  sunsetIso: string | null;
}

export interface LocationHydration {
  place: ReverseGeocodeInfo | null;
  hardinessZone: string | null;
  hardinessZoneSource: 'usda-phzm' | 'era5-approx' | null;
  climateNormals: ClimateNormals | null;
  soilProfile: SoilProfile | null;
  daylight: DaylightSummary;
}

export interface PhotoContextResult {
  hasExif: boolean;
  hasGps: boolean;
  latitude: number | null;
  longitude: number | null;
  altitudeM: number | null;
  capturedAt: string | null;
  camera: string | null;
  location: LocationHydration | null;
}

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Approximate USDA Hardiness Zone from ERA5 coldest monthly mean tmin (°C). */
export function estimateUsdaZoneFromMonthlyTmin(
  monthly: ClimateNormals['monthly'] | undefined,
): string | null {
  if (!monthly || monthly.length === 0) return null;
  const coldestTminC = Math.min(...monthly.map((m) => m.tminC));
  if (!Number.isFinite(coldestTminC)) return null;
  // Mean monthly minimum is typically ~6 °C warmer than the annual extreme minimum.
  const approxExtremeMinC = coldestTminC - 6;
  const approxExtremeMinF = (approxExtremeMinC * 9) / 5 + 32;
  const index = Math.min(25, Math.max(0, Math.floor((approxExtremeMinF + 60) / 5)));
  const zoneNumber = Math.floor(index / 2) + 1;
  const subZone = index % 2 === 0 ? 'a' : 'b';
  return `${zoneNumber}${subZone}`;
}

export function computeDaylightSummary(lat: number, lng: number, date = new Date()): DaylightSummary {
  try {
    const times = SunCalc.getTimes(date, lat, lng);
    const noon = times.solarNoon;
    const noonPos = noon && Number.isFinite(noon.getTime())
      ? SunCalc.getPosition(noon, lat, lng)
      : null;
    // SunCalc v2 returns altitude in degrees; handle any v1-style radian fallback defensively.
    const rawAlt = noonPos?.altitude;
    const solarNoonAltitudeDeg = typeof rawAlt === 'number' && Number.isFinite(rawAlt)
      ? Math.round(rawAlt * 10) / 10
      : null;

    let daylightHours: number | null = null;
    if (times.alwaysUp) {
      daylightHours = 24;
    } else if (times.alwaysDown) {
      daylightHours = 0;
    } else if (
      times.sunrise &&
      times.sunset &&
      Number.isFinite(times.sunrise.getTime()) &&
      Number.isFinite(times.sunset.getTime())
    ) {
      const diffH = (times.sunset.getTime() - times.sunrise.getTime()) / 3_600_000;
      if (diffH >= 0 && diffH <= 24) daylightHours = Math.round(diffH * 10) / 10;
    }

    return {
      daylightHours,
      solarNoonAltitudeDeg,
      sunriseIso: times.sunrise && Number.isFinite(times.sunrise.getTime()) ? times.sunrise.toISOString() : null,
      sunsetIso: times.sunset && Number.isFinite(times.sunset.getTime()) ? times.sunset.toISOString() : null,
    };
  } catch {
    return { daylightHours: null, solarNoonAltitudeDeg: null, sunriseIso: null, sunsetIso: null };
  }
}

async function fetchReverseGeocode(lat: number, lng: number): Promise<ReverseGeocodeInfo | null> {
  const data = await fetchJsonWithTimeout<{
    city?: string;
    locality?: string;
    principalSubdivision?: string;
    countryName?: string;
    countryCode?: string;
    postcode?: string;
  }>(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lng)}&localityLanguage=en`,
  );
  if (!data) return null;
  const city = (data.city || data.locality || '').trim() || null;
  const region = (data.principalSubdivision || '').trim() || null;
  const country = (data.countryName || '').trim() || null;
  const countryCode = (data.countryCode || '').trim().toUpperCase() || null;
  const postcode = (data.postcode || '').trim() || null;
  const parts = [city, region, country].filter((part): part is string => !!part);
  return {
    city,
    region,
    country,
    countryCode,
    postcode,
    displayLabel: parts.length > 0 ? parts.join(', ') : null,
  };
}

async function fetchUsdaHardinessZone(postcode: string | null, countryCode: string | null): Promise<string | null> {
  if (!postcode) return null;
  if (countryCode && countryCode !== 'US') return null;
  const zipMatch = /^(\d{5})/.exec(postcode.trim());
  if (!zipMatch) return null;
  const data = await fetchJsonWithTimeout<{ zone?: string }>(`https://phzmapi.org/${zipMatch[1]}.json`);
  const zone = typeof data?.zone === 'string' ? data.zone.trim().toLowerCase() : '';
  return /^\d{1,2}[ab]$/.test(zone) ? zone : null;
}

/** Hydrate coordinates with place name, USDA hardiness zone, ERA5 frost, soil, and daylight. */
export async function hydrateLocationContext(
  lat: number,
  lng: number,
  date = new Date(),
): Promise<LocationHydration> {
  const daylight = computeDaylightSummary(lat, lng, date);
  const [place, climateNormals, soilProfile] = await Promise.all([
    fetchReverseGeocode(lat, lng),
    fetchClimateNormals(lat, lng).catch(() => null),
    fetchSoilProfile(lat, lng).catch(() => null),
  ]);

  let hardinessZone = await fetchUsdaHardinessZone(place?.postcode ?? null, place?.countryCode ?? null);
  let hardinessZoneSource: LocationHydration['hardinessZoneSource'] = hardinessZone ? 'usda-phzm' : null;
  if (!hardinessZone && climateNormals) {
    hardinessZone = estimateUsdaZoneFromMonthlyTmin(climateNormals.monthly);
    if (hardinessZone) hardinessZoneSource = 'era5-approx';
  }

  return {
    place,
    hardinessZone,
    hardinessZoneSource,
    climateNormals,
    soilProfile,
    daylight,
  };
}

function parseExifDate(raw: unknown): string | null {
  if (raw instanceof Date && Number.isFinite(raw.getTime())) return raw.toISOString();
  if (typeof raw === 'string' && raw.trim()) {
    const normalized = raw.trim().replace(/^(\d{4}):(\d{2}):(\d{2})/, '$1-$2-$3');
    const ms = Date.parse(normalized);
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  return null;
}

function formatCameraName(make: unknown, model: unknown): string | null {
  const makeStr = typeof make === 'string' ? make.trim() : '';
  const modelStr = typeof model === 'string' ? model.trim() : '';
  if (!makeStr && !modelStr) return null;
  if (!makeStr) return modelStr;
  if (!modelStr) return makeStr;
  if (modelStr.toLowerCase().startsWith(makeStr.toLowerCase())) return modelStr;
  return `${makeStr} ${modelStr}`;
}

/**
 * Extract EXIF GPS, altitude, capture timestamp, and camera from a JPEG/HEIC photo,
 * then hydrate real-world climate, soil, zone, and daylight in parallel when GPS is present.
 * Never throws when EXIF is missing, stripped, or unsupported.
 */
export async function extractPhotoContext(file: File): Promise<PhotoContextResult> {
  let raw: Record<string, unknown> | null = null;
  try {
    const parsed = await (exifr as { parse: (input: File, opts?: Record<string, unknown>) => Promise<Record<string, unknown> | null | undefined> }).parse(
      file,
      { gps: true, tiff: true, exif: true },
    );
    if (parsed && typeof parsed === 'object') raw = parsed;
  } catch {
    raw = null;
  }

  if (!raw) {
    return {
      hasExif: false,
      hasGps: false,
      latitude: null,
      longitude: null,
      altitudeM: null,
      capturedAt: null,
      camera: null,
      location: null,
    };
  }

  const lat = typeof raw.latitude === 'number' && Number.isFinite(raw.latitude) && Math.abs(raw.latitude) <= 90
    ? raw.latitude
    : null;
  const lng = typeof raw.longitude === 'number' && Number.isFinite(raw.longitude) && Math.abs(raw.longitude) <= 180
    ? raw.longitude
    : null;
  const rawAlt = typeof raw.GPSAltitude === 'number' && Number.isFinite(raw.GPSAltitude) ? raw.GPSAltitude : null;
  const altRef = raw.GPSAltitudeRef;
  const altitudeM = rawAlt !== null
    ? Math.round((altRef === 1 || altRef === '1' ? -Math.abs(rawAlt) : rawAlt) * 10) / 10
    : null;
  const capturedAt = parseExifDate(raw.DateTimeOriginal ?? raw.CreateDate ?? raw.ModifyDate);
  const camera = formatCameraName(raw.Make, raw.Model);

  const hasGps = lat !== null && lng !== null;
  const location = hasGps ? await hydrateLocationContext(lat, lng) : null;

  return {
    hasExif: true,
    hasGps,
    latitude: lat,
    longitude: lng,
    altitudeM,
    capturedAt,
    camera,
    location,
  };
}

// --- Deterministic Offline Farmer Note / Voice Parser ------------------------

export interface ParsedGardenObservation {
  metric: ObservationMetric;
  value: number;
  unit: string;
  date: string;
  rawText: string;
}

export interface ParsedGardenIntervention {
  kind: 'irrigate' | 'fertilize';
  amount: number;
  unit: string;
  date: string;
  rawText: string;
}

export interface ParsedGardenContext {
  surface?: PlanSurface;
  dimensionsM?: { widthM: number; heightM: number };
  locationHint?: string;
  mentionedCrops: Array<{ cropId: number; name: string }>;
  observations: ParsedGardenObservation[];
  interventions: ParsedGardenIntervention[];
  soilHints?: { soilType?: SoilType; ph?: number; organicMatterPct?: number };
  dateIso: string;
  summary?: string;
}

const MONTHS_BY_NAME: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

const LOCATION_STOPWORDS = new Set([
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december', 'jan', 'feb', 'mar', 'apr',
  'jun', 'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec',
  'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
  'spring', 'summer', 'fall', 'autumn', 'winter', 'zone', 'soil', 'beds', 'bed',
  'tent', 'greenhouse', 'hoophouse', 'warehouse', 'garden', 'yard', 'backyard',
  'raised', 'containers', 'pots', 'today', 'yesterday', 'tomorrow', 'the', 'my', 'our',
]);

const CROP_SLUG_ALIASES: Record<string, string[]> = {
  tomato: ['cherry tomato', 'cherry tomatoes', 'heirloom tomato', 'heirloom tomatoes', 'roma tomato', 'roma tomatoes'],
  lettuce: ['greens', 'salad greens', 'salad', 'romaine', 'butterhead', 'leaf lettuce'],
  basil: ['herbs', 'sweet basil', 'genovese basil'],
  pepper: ['bell pepper', 'bell peppers', 'jalapeno', 'jalapenos', 'jalapeño', 'jalapeños', 'chili', 'chilis', 'chiles', 'hot pepper', 'hot peppers'],
  'bush-bean': ['beans', 'green beans', 'bush beans', 'snap beans'],
  'pole-bean': ['pole beans', 'climbing beans', 'runner beans'],
  corn: ['corn', 'sweet corn'],
  chard: ['chard', 'swiss chard'],
  zucchini: ['courgette', 'courgettes', 'summer squash'],
  eggplant: ['aubergine', 'aubergines'],
  cilantro: ['coriander'],
  arugula: ['rocket'],
  'oyster-mushroom': ['oyster mushrooms', 'oysters'],
  'button-mushroom': ['button mushrooms', 'cremini', 'white mushrooms'],
  shiitake: ['shiitakes', 'shiitake mushrooms'],
};

function isoDateOf(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function validCalendarDate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = new Date(`${iso}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso;
}

function extractDateIso(text: string, referenceDate: Date): string {
  const isoMatch = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch && validCalendarDate(isoMatch[1]!)) return isoMatch[1]!;

  if (/\byesterday\b/i.test(text)) {
    const yesterday = new Date(referenceDate.getTime() - 86_400_000);
    return isoDateOf(yesterday);
  }
  if (/\btoday\b/i.test(text)) {
    return isoDateOf(referenceDate);
  }

  const monthNames = Object.keys(MONTHS_BY_NAME).join('|');
  const mdRegex = new RegExp(`\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(\\d{4}))?\\b`, 'i');
  const mdMatch = mdRegex.exec(text);
  if (mdMatch) {
    const month = MONTHS_BY_NAME[mdMatch[1]!.toLowerCase()];
    const day = Number(mdMatch[2]);
    const year = mdMatch[3] ? Number(mdMatch[3]) : referenceDate.getUTCFullYear();
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (validCalendarDate(candidate)) return candidate;
  }

  const dmRegex = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthNames})\\.?(?:,?\\s*(\\d{4}))?\\b`, 'i');
  const dmMatch = dmRegex.exec(text);
  if (dmMatch) {
    const day = Number(dmMatch[1]);
    const month = MONTHS_BY_NAME[dmMatch[2]!.toLowerCase()];
    const year = dmMatch[3] ? Number(dmMatch[3]) : referenceDate.getUTCFullYear();
    const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (validCalendarDate(candidate)) return candidate;
  }

  return isoDateOf(referenceDate);
}

function extractSurface(text: string): PlanSurface | undefined {
  if (/\b(?:grow\s*tent|tent)\b/i.test(text)) return 'tent';
  if (/\b(?:hoop\s*house|poly\s*tunnel|high\s*tunnel)\b/i.test(text)) return 'hoophouse';
  if (/\b(?:green\s*house|glass\s*house)\b/i.test(text)) return 'greenhouse';
  if (/\b(?:warehouse|vertical\s*farm)\b/i.test(text)) return 'warehouse';
  if (/\b(?:grow\s*room|indoor(?:\s+(?:grow|garden|room|setup))?)\b/i.test(text)) return 'indoor';
  if (/\b(?:back\s*yard|front\s*yard|garden|yard|outdoor|field|homestead|plot)\b/i.test(text)) return 'outdoor';
  return undefined;
}

function snapQuarterMeter(meters: number): number {
  const snapped = Math.round(meters * 4) / 4;
  return Math.min(60, Math.max(1, snapped));
}

function extractDimensionsM(text: string, surface?: PlanSurface): { widthM: number; heightM: number } | undefined {
  const dimRegex = /(\d+(?:\.\d+)?)\s*(ft|feet|foot|'|m|meters?|metres?|in|inch(?:es)?|")?\s*(?:x|×|by)\s*(\d+(?:\.\d+)?)\s*(ft|feet|foot|'|m|meters?|metres?|in|inch(?:es)?|")?(?![a-z])/i;
  const match = dimRegex.exec(text);
  if (!match) return undefined;

  const wRaw = Number(match[1]);
  const hRaw = Number(match[3]);
  if (!Number.isFinite(wRaw) || !Number.isFinite(hRaw) || wRaw <= 0 || hRaw <= 0) return undefined;

  const unitToken = (match[4] || match[2] || '').toLowerCase();
  let factor = 1;
  if (/^(?:m|meters?|metres?)$/.test(unitToken)) {
    factor = 1;
  } else if (/^(?:ft|feet|foot|')$/.test(unitToken)) {
    factor = 0.3048;
  } else if (/^(?:in|inch(?:es)?|")$/.test(unitToken)) {
    factor = 0.0254;
  } else {
    // Unitless dimensions like "4x4 tent" or "4x8 raised bed" default to feet in
    // consumer gardening shorthand unless the text explicitly uses metric context.
    const metricContext = /\b(?:meters?|metres?|cm|℃|°c)\b/i.test(text);
    const feetContext = surface === 'tent' || !metricContext;
    factor = feetContext ? 0.3048 : 1;
  }

  return {
    widthM: snapQuarterMeter(wRaw * factor),
    heightM: snapQuarterMeter(hRaw * factor),
  };
}

function extractLocationHint(text: string, crops: readonly Crop[]): string | undefined {
  const cropWords = new Set(crops.map((c) => c.name.toLowerCase()));
  const regex = /\b(?:in|near|around|from|outside(?:\s+of)?)\s+([A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,2}(?:,\s*(?:[A-Z]{2}|[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+)?))?)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const candidate = match[1]!.trim();
    const firstWord = candidate.split(/[\s,]+/)[0]!.toLowerCase();
    if (LOCATION_STOPWORDS.has(firstWord) || cropWords.has(candidate.toLowerCase())) continue;
    return candidate;
  }
  return undefined;
}

function pluralVariants(term: string): string[] {
  const lower = term.toLowerCase();
  const variants = new Set<string>([lower]);
  if (lower.endsWith('y') && !/[aeiou]y$/.test(lower)) {
    variants.add(`${lower.slice(0, -1)}ies`);
  } else if (/(?:o|ch|sh|s|x)$/.test(lower)) {
    variants.add(`${lower}es`);
    variants.add(`${lower}s`);
  } else {
    variants.add(`${lower}s`);
  }
  return [...variants];
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractMentionedCrops(text: string, crops: readonly Crop[]): Array<{ cropId: number; name: string }> {
  const hits: Array<{ index: number; cropId: number; name: string }> = [];
  const seen = new Set<number>();

  for (const crop of crops) {
    const terms = new Set<string>(pluralVariants(crop.name));
    if (crop.slug) {
      const slugWords = crop.slug.replace(/-/g, ' ');
      for (const variant of pluralVariants(slugWords)) terms.add(variant);
      for (const alias of CROP_SLUG_ALIASES[crop.slug] ?? []) terms.add(alias.toLowerCase());
    }

    let earliest = Number.POSITIVE_INFINITY;
    for (const term of terms) {
      if (term.length < 3) continue;
      const pattern = new RegExp(`(?<![a-z])${escapeRegex(term)}(?![a-z])`, 'i');
      const m = pattern.exec(text);
      if (m && m.index < earliest) earliest = m.index;
    }

    if (Number.isFinite(earliest) && !seen.has(crop.id)) {
      seen.add(crop.id);
      hits.push({ index: earliest, cropId: crop.id, name: crop.name });
    }
  }

  hits.sort((a, b) => a.index - b.index);
  return hits.map(({ cropId, name }) => ({ cropId, name }));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function extractObservations(text: string, dateIso: string): ParsedGardenObservation[] {
  const observations: ParsedGardenObservation[] = [];
  const consumedSpans: Array<[number, number]> = [];

  const overlapsConsumed = (start: number, end: number) =>
    consumedSpans.some(([s, e]) => start < e && end > s);

  // 1. Soil temperature (before air temp so it isn't double-counted).
  const soilTempRe = /\bsoil\s*temp(?:erature)?\s*(?:is|at|was|:|=|~)?\s*(-?\d+(?:\.\d+)?)\s*(?:°|deg(?:rees?)?\s*)?([FC\u2103\u2109])(?![a-z])/gi;
  let m: RegExpExecArray | null;
  while ((m = soilTempRe.exec(text)) !== null) {
    const rawVal = Number(m[1]);
    const unitChar = (m[2] ?? '').toUpperCase();
    const isF = unitChar === 'F' || unitChar === '\u2109';
    const valC = isF ? round(((rawVal - 32) * 5) / 9, 2) : round(rawVal, 2);
    observations.push({ metric: 'soilTempC', value: valC, unit: '°C', date: dateIso, rawText: m[0] });
    consumedSpans.push([m.index, m.index + m[0].length]);
  }

  // 2. Air temperature (explicit unit like 76F, 76°F, 24C, 24 °C, 76℉, 24℃).
  const airTempRe = /(-?\d+(?:\.\d+)?)\s*(?:°\s*|deg(?:rees?)?\s*)?([FC\u2103\u2109])(?![a-z])/gi;
  while ((m = airTempRe.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    // Skip ambiguous single-letter C/F preceded by a letter (e.g. "pH 6.4" won't match, "zone 8b" won't match, "100c" in hex-like code).
    if (start > 0 && /[a-z0-9]/i.test(text[start - 1]!)) continue;
    const rawVal = Number(m[1]);
    const unitChar = m[2]!.toUpperCase();
    const isF = unitChar === 'F' || unitChar === '\u2109';
    if (isF && (rawVal < -60 || rawVal > 150)) continue;
    if (!isF && (rawVal < -50 || rawVal > 65)) continue;
    const valC = isF ? round(((rawVal - 32) * 5) / 9, 2) : round(rawVal, 2);
    observations.push({ metric: 'airTempC', value: valC, unit: '°C', date: dateIso, rawText: m[0] });
    consumedSpans.push([start, end]);
  }

  // 3. Soil moisture (before relative humidity).
  const soilMoistureRe = /(?:(\d+(?:\.\d+)?)\s*%\s*soil\s*moisture|\bsoil\s*moisture\s*(?:is|at|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*%?)/gi;
  while ((m = soilMoistureRe.exec(text)) !== null) {
    const rawVal = Number(m[1] ?? m[2]);
    if (!Number.isFinite(rawVal)) continue;
    const frac = rawVal > 1 ? rawVal / 100 : rawVal;
    if (frac >= 0 && frac <= 1) {
      observations.push({ metric: 'soilMoistureFrac', value: round(frac, 3), unit: 'fraction', date: dateIso, rawText: m[0] });
      consumedSpans.push([m.index, m.index + m[0].length]);
    }
  }

  // 4. Relative humidity.
  const rhRe = /(?:(\d+(?:\.\d+)?)\s*%\s*(?:rh|relative\s*humidity|humidity)\b|\b(?:rh|relative\s*humidity|humidity)\s*(?:is|at|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*%?)/gi;
  while ((m = rhRe.exec(text)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (overlapsConsumed(start, end)) continue;
    const val = Number(m[1] ?? m[2]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) {
      observations.push({ metric: 'rhPct', value: round(val, 2), unit: '%', date: dateIso, rawText: m[0] });
      consumedSpans.push([start, end]);
    }
  }

  // 5. VPD (kPa).
  const vpdRe = /(?:(\d+(?:\.\d+)?)\s*kpa\b|\bvpd\s*(?:is|at|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*(?:kpa)?\b)/gi;
  while ((m = vpdRe.exec(text)) !== null) {
    const val = Number(m[1] ?? m[2]);
    if (Number.isFinite(val) && val >= 0 && val <= 10) {
      observations.push({ metric: 'vpdKPa', value: round(val, 3), unit: 'kPa', date: dateIso, rawText: m[0] });
    }
  }

  // 6. CO2 (ppm).
  const co2Re = /(?:\bco2\s*(?:is|at|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*(?:ppm)?\b|(\d+(?:\.\d+)?)\s*ppm\s*(?:co2\b)?)/gi;
  while ((m = co2Re.exec(text)) !== null) {
    const val = Number(m[1] ?? m[2]);
    // Guard against mistaking soil nutrient ppm (e.g. "P 60 ppm") for CO2 when "co2" isn't mentioned.
    if (!m[1] && val < 250) continue;
    if (Number.isFinite(val) && val >= 150 && val <= 5000) {
      observations.push({ metric: 'co2Ppm', value: round(val, 1), unit: 'ppm', date: dateIso, rawText: m[0] });
    }
  }

  // 7. DLI (mol/m²/day).
  const dliRe = /(?:\bdli\s*(?:is|at|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*(?:mol(?:\/m[²2](?:\/d(?:ay)?)?)?)?\b|(\d+(?:\.\d+)?)\s*mol(?:\/m[²2](?:\/d(?:ay)?)?)?\b)/gi;
  while ((m = dliRe.exec(text)) !== null) {
    const val = Number(m[1] ?? m[2]);
    if (Number.isFinite(val) && val >= 0 && val <= 100) {
      observations.push({ metric: 'dliMol', value: round(val, 2), unit: 'mol/m²/day', date: dateIso, rawText: m[0] });
    }
  }

  // 8. Harvest yields (lb, oz, kg, g -> canonical kg).
  const yieldRe = /\b(?:harvested|picked|yielded|yield|got)\s+(?:about\s+|approx\.?\s+|~\s*)?(\d+(?:\.\d+)?)\s*(lbs?|pounds?|oz|ounces?|kg|kilograms?|kilos?|g|grams?)\b/gi;
  while ((m = yieldRe.exec(text)) !== null) {
    const rawVal = Number(m[1]);
    const unit = m[2]!.toLowerCase();
    let kg = rawVal;
    if (/^(?:lbs?|pounds?)$/.test(unit)) kg = rawVal * 0.45359237;
    else if (/^(?:oz|ounces?)$/.test(unit)) kg = rawVal * 0.0283495231;
    else if (/^(?:g|grams?)$/.test(unit)) kg = rawVal / 1000;
    if (Number.isFinite(kg) && kg >= 0) {
      observations.push({ metric: 'yieldKg', value: round(kg, 3), unit: 'kg', date: dateIso, rawText: m[0] });
    }
  }

  return observations;
}

function extractInterventions(text: string, dateIso: string): ParsedGardenIntervention[] {
  const interventions: ParsedGardenIntervention[] = [];

  // Irrigation: "watered 20 mm", "watered 1 inch", "irrigated 0.5 in".
  const irrigateRe = /\b(?:watered|irrigated|gave\s+water|applied\s+water)\s*(?:about\s+|~\s*)?(\d+(?:\.\d+)?)\s*(mm|millimeters?|millimetres?|cm|in(?:ch(?:es)?)?|"|l|liters?|litres?|gal(?:lons?)?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = irrigateRe.exec(text)) !== null) {
    const rawVal = Number(m[1]);
    const unit = m[2]!.toLowerCase();
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;
    if (/^(?:mm|millimeters?|millimetres?)$/.test(unit)) {
      interventions.push({ kind: 'irrigate', amount: round(rawVal, 2), unit: 'mm', date: dateIso, rawText: m[0] });
    } else if (unit === 'cm') {
      interventions.push({ kind: 'irrigate', amount: round(rawVal * 10, 2), unit: 'mm', date: dateIso, rawText: m[0] });
    } else if (/^(?:in|inch|inches|")$/.test(unit)) {
      interventions.push({ kind: 'irrigate', amount: round(rawVal * 25.4, 2), unit: 'mm', date: dateIso, rawText: m[0] });
    } else if (/^gal/.test(unit)) {
      interventions.push({ kind: 'irrigate', amount: round(rawVal * 3.78541, 2), unit: 'L', date: dateIso, rawText: m[0] });
    } else {
      interventions.push({ kind: 'irrigate', amount: round(rawVal, 2), unit: 'L', date: dateIso, rawText: m[0] });
    }
  }

  // Fertilization with rate: "fertilized 80 kg/ha", "fed 40 lbs/acre".
  const fertRe = /\b(?:fertilized|fertilised|fed|side-?dressed|applied\s+(?:nitrogen|fertilizer|fertiliser))\s*(?:with\s+)?(?:about\s+|~\s*)?(\d+(?:\.\d+)?)\s*(kg\/ha|lbs?\/ac(?:re)?|g\/m[²2])?\b/gi;
  let sawFert = false;
  while ((m = fertRe.exec(text)) !== null) {
    const rawVal = Number(m[1]);
    const unit = (m[2] ?? 'kg/ha').toLowerCase();
    if (!Number.isFinite(rawVal) || rawVal <= 0) continue;
    let amount = rawVal;
    if (/^lbs?\/ac/.test(unit)) amount = rawVal * 1.12085;
    else if (/^g\/m/.test(unit)) amount = rawVal * 10;
    interventions.push({ kind: 'fertilize', amount: round(amount, 2), unit: 'kg/ha', date: dateIso, rawText: m[0] });
    sawFert = true;
  }

  // Compost top-dressing shorthand: "added compost", "spread compost", "top-dressed compost".
  const compostRe = /\b(?:added|spread|applied|top-?dressed|mixed\s+in)\s+(?:some\s+)?(?:aged\s+|fresh\s+)?compost\b/gi;
  while ((m = compostRe.exec(text)) !== null) {
    if (!sawFert) {
      interventions.push({ kind: 'fertilize', amount: 40, unit: 'kg/ha', date: dateIso, rawText: m[0] });
    }
  }

  return interventions;
}

function extractSoilHints(text: string): ParsedGardenContext['soilHints'] {
  let soilType: SoilType | undefined;
  if (/\b(?:sandy\s+loam|silty\s+loam|clay\s+loam|loamy|loam(?:\s+soil)?)\b/i.test(text)) {
    soilType = 'loam';
  } else if (/\b(?:heavy\s+clay|clay\s+soil|clayey|\bclay\b)\b/i.test(text)) {
    soilType = 'clay';
  } else if (/\b(?:sandy\s+soil|very\s+sandy|\bsandy\b)\b/i.test(text)) {
    soilType = 'sandy';
  } else if (/\b(?:silty\s+soil|silt\s+soil|\bsilty\b|\bsilt\b)\b/i.test(text)) {
    soilType = 'silt';
  } else if (/\b(?:peat\s+soil|peaty|\bpeat\b)\b/i.test(text)) {
    soilType = 'peat';
  } else if (/\b(?:chalky\s+soil|chalky|calcareous)\b/i.test(text)) {
    soilType = 'chalky';
  }

  let ph: number | undefined;
  const phMatch = /\bph\s*(?:of|is|was|:|=|~)?\s*(\d+(?:\.\d+)?)\b/i.exec(text);
  if (phMatch) {
    const parsedPh = Number(phMatch[1]);
    if (Number.isFinite(parsedPh) && parsedPh >= 3 && parsedPh <= 10.5) {
      ph = round(parsedPh, 2);
    }
  }

  let organicMatterPct: number | undefined;
  const omMatch = /(?:(\d+(?:\.\d+)?)\s*%\s*(?:organic\s*matter|\bom\b)|\b(?:organic\s*matter|\bom\b)\s*(?:of|is|was|:|=|~)?\s*(\d+(?:\.\d+)?)\s*%)/i.exec(text);
  if (omMatch) {
    const parsedOm = Number(omMatch[1] ?? omMatch[2]);
    if (Number.isFinite(parsedOm) && parsedOm >= 0 && parsedOm <= 100) {
      organicMatterPct = round(parsedOm, 2);
    }
  }

  if (soilType === undefined && ph === undefined && organicMatterPct === undefined) return undefined;
  return {
    ...(soilType !== undefined ? { soilType } : {}),
    ...(ph !== undefined ? { ph } : {}),
    ...(organicMatterPct !== undefined ? { organicMatterPct } : {}),
  };
}

/**
 * Pure deterministic offline parser turning a plain-English or voice-dictated
 * farmer note into structured FarmFriend garden context, with zero API keys.
 */
export function parseFarmerNote(
  text: string,
  crops: readonly Crop[],
  referenceDate = new Date(),
): ParsedGardenContext {
  const dateIso = extractDateIso(text, referenceDate);
  const surface = extractSurface(text);
  const dimensionsM = extractDimensionsM(text, surface);
  const locationHint = extractLocationHint(text, crops);
  const mentionedCrops = extractMentionedCrops(text, crops);
  const observations = extractObservations(text, dateIso);
  const interventions = extractInterventions(text, dateIso);
  const soilHints = extractSoilHints(text);

  return {
    ...(surface ? { surface } : {}),
    ...(dimensionsM ? { dimensionsM } : {}),
    ...(locationHint ? { locationHint } : {}),
    mentionedCrops,
    observations,
    interventions,
    ...(soilHints ? { soilHints } : {}),
    dateIso,
  };
}

// --- Optional BYOK Multimodal AI Adapter -------------------------------------

export type ByokProvider = 'gemini' | 'openrouter' | 'anthropic' | 'openai' | 'ollama';

export interface ByokAiConfig {
  provider: ByokProvider;
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export const DEFAULT_BYOK_MODELS: Record<ByokProvider, string> = {
  gemini: 'gemini-2.5-flash',
  openrouter: 'google/gemini-2.5-flash',
  anthropic: 'claude-sonnet-4-20250514',
  openai: 'gpt-4o-mini',
  ollama: 'llama3.2-vision',
};

export function getByokConfig(): ByokAiConfig | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ByokAiConfig>;
    if (
      parsed.provider !== 'gemini' &&
      parsed.provider !== 'openrouter' &&
      parsed.provider !== 'anthropic' &&
      parsed.provider !== 'openai' &&
      parsed.provider !== 'ollama'
    ) {
      return null;
    }
    return {
      provider: parsed.provider,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      model: typeof parsed.model === 'string' && parsed.model.trim()
        ? parsed.model.trim()
        : DEFAULT_BYOK_MODELS[parsed.provider],
      ...(typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? { baseUrl: parsed.baseUrl.trim() } : {}),
    };
  } catch {
    return null;
  }
}

export function saveByokConfig(config: ByokAiConfig): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(config));
}

export function clearByokConfig(): void {
  if (typeof localStorage === 'undefined') return;
  localStorage.removeItem(BYOK_STORAGE_KEY);
}

async function fileToResizedBase64(file: File, maxEdge = 1024): Promise<{ mimeType: string; data: string }> {
  // Prefer canvas resize in browser environments to keep payload compact.
  if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bitmap, 0, 0, width, height);
        bitmap.close();
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        const comma = dataUrl.indexOf(',');
        if (comma >= 0) {
          return { mimeType: 'image/jpeg', data: dataUrl.slice(comma + 1) };
        }
      }
      bitmap.close();
    } catch {
      // Fall back to raw file bytes below.
    }
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const base64 = btoa(binary);
  return { mimeType: file.type || 'image/jpeg', data: base64 };
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (fence) return fence[1]!.trim();
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

const VALID_SURFACES = new Set<PlanSurface>(['outdoor', 'greenhouse', 'hoophouse', 'tent', 'indoor', 'warehouse']);
const VALID_SOILS = new Set<SoilType>(['loam', 'clay', 'sandy', 'silt', 'peat', 'chalky']);
const VALID_METRICS = new Set<ObservationMetric>([
  'airTempC', 'rhPct', 'vpdKPa', 'co2Ppm', 'dliMol', 'soilMoistureFrac', 'soilTempC', 'yieldKg', 'stage',
]);

function mergeAiPayload(
  base: ParsedGardenContext,
  aiRaw: Record<string, unknown>,
  crops: readonly Crop[],
): ParsedGardenContext {
  const next: ParsedGardenContext = {
    ...base,
    mentionedCrops: [...base.mentionedCrops],
    observations: [...base.observations],
    interventions: [...base.interventions],
    ...(base.soilHints ? { soilHints: { ...base.soilHints } } : {}),
  };

  if (typeof aiRaw.surface === 'string' && VALID_SURFACES.has(aiRaw.surface as PlanSurface)) {
    next.surface = aiRaw.surface as PlanSurface;
  }

  if (aiRaw.dimensionsM && typeof aiRaw.dimensionsM === 'object') {
    const dims = aiRaw.dimensionsM as { widthM?: unknown; heightM?: unknown };
    if (typeof dims.widthM === 'number' && typeof dims.heightM === 'number' && dims.widthM > 0 && dims.heightM > 0) {
      next.dimensionsM = {
        widthM: snapQuarterMeter(dims.widthM),
        heightM: snapQuarterMeter(dims.heightM),
      };
    }
  }

  if (typeof aiRaw.locationHint === 'string' && aiRaw.locationHint.trim()) {
    next.locationHint = aiRaw.locationHint.trim();
  }

  if (typeof aiRaw.summary === 'string' && aiRaw.summary.trim()) {
    next.summary = aiRaw.summary.trim();
  }

  if (Array.isArray(aiRaw.crops)) {
    const seenIds = new Set(next.mentionedCrops.map((c) => c.cropId));
    for (const entry of aiRaw.crops) {
      const term = typeof entry === 'string' ? entry : typeof (entry as { name?: unknown })?.name === 'string' ? (entry as { name: string }).name : '';
      if (!term) continue;
      for (const matched of extractMentionedCrops(term, crops)) {
        if (!seenIds.has(matched.cropId)) {
          seenIds.add(matched.cropId);
          next.mentionedCrops.push(matched);
        }
      }
    }
  }

  if (Array.isArray(aiRaw.observations)) {
    const seenMetrics = new Set(next.observations.map((o) => `${o.metric}:${o.date}`));
    for (const entry of aiRaw.observations) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as { metric?: unknown; value?: unknown; unit?: unknown; date?: unknown };
      if (typeof item.metric !== 'string' || !VALID_METRICS.has(item.metric as ObservationMetric)) continue;
      if (typeof item.value !== 'number' || !Number.isFinite(item.value)) continue;
      const date = typeof item.date === 'string' && validCalendarDate(item.date) ? item.date : next.dateIso;
      const key = `${item.metric}:${date}`;
      if (seenMetrics.has(key)) continue;
      seenMetrics.add(key);
      next.observations.push({
        metric: item.metric as ObservationMetric,
        value: round(item.value, 3),
        unit: typeof item.unit === 'string' && item.unit.trim() ? item.unit.trim() : '',
        date,
        rawText: 'AI extracted',
      });
    }
  }

  if (aiRaw.soilHints && typeof aiRaw.soilHints === 'object') {
    const hints = aiRaw.soilHints as { soilType?: unknown; ph?: unknown; organicMatterPct?: unknown };
    const mergedSoil: NonNullable<ParsedGardenContext['soilHints']> = { ...(next.soilHints ?? {}) };
    if (typeof hints.soilType === 'string' && VALID_SOILS.has(hints.soilType as SoilType)) {
      mergedSoil.soilType = hints.soilType as SoilType;
    }
    if (typeof hints.ph === 'number' && hints.ph >= 3 && hints.ph <= 10.5) {
      mergedSoil.ph = round(hints.ph, 2);
    }
    if (typeof hints.organicMatterPct === 'number' && hints.organicMatterPct >= 0 && hints.organicMatterPct <= 100) {
      mergedSoil.organicMatterPct = round(hints.organicMatterPct, 2);
    }
    if (Object.keys(mergedSoil).length > 0) next.soilHints = mergedSoil;
  }

  return next;
}

/**
 * Optional BYOK multimodal extraction calling the user's configured provider
 * directly from the browser (zero FarmFriend backend or default keys).
 */
export async function extractContextWithAi(input: {
  text?: string;
  photo?: File | null;
  crops: readonly Crop[];
  config?: ByokAiConfig | null;
}): Promise<ParsedGardenContext> {
  const config = input.config ?? getByokConfig();
  if (!config) {
    throw new Error('Configure an optional AI provider (or local Ollama) first.');
  }
  if (config.provider !== 'ollama' && !config.apiKey.trim()) {
    throw new Error(`Enter your ${config.provider} API key to use AI assist.`);
  }

  const noteText = (input.text ?? '').trim();
  const base = parseFarmerNote(noteText, input.crops);
  const imagePayload = input.photo ? await fileToResizedBase64(input.photo) : null;

  const prompt = [
    'Extract structured garden/farm context from the user note and/or photo. Return ONLY valid JSON matching:',
    '{"surface":"outdoor|greenhouse|hoophouse|tent|indoor|warehouse|null","dimensionsM":{"widthM":number,"heightM":number}|null,"locationHint":"string|null","crops":["crop name"],"observations":[{"metric":"airTempC|rhPct|vpdKPa|co2Ppm|dliMol|soilMoistureFrac|soilTempC|yieldKg|stage","value":number,"unit":"°C|%|kPa|ppm|mol/m²/day|fraction|kg","date":"YYYY-MM-DD"}],"soilHints":{"soilType":"loam|clay|sandy|silt|peat|chalky|null","ph":number|null,"organicMatterPct":number|null},"summary":"brief 1-sentence summary"}',
    'Convert °F to °C, lb/oz to kg, feet to meters, soil moisture % to 0..1 fraction. Omit fields you cannot observe.',
    noteText ? `Farmer note: ${noteText}` : 'Analyze the attached garden/plant/sensor photo.',
  ].join('\n');

  let rawResponseText = '';

  if (config.provider === 'gemini') {
    const model = config.model || DEFAULT_BYOK_MODELS.gemini;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const parts: Array<Record<string, unknown>> = [{ text: prompt }];
    if (imagePayload) {
      parts.push({ inline_data: { mime_type: imagePayload.mimeType, data: imagePayload.data } });
    }
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': config.apiKey.trim(),
      },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) throw new Error(`Gemini request failed (${res.status}).`);
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    rawResponseText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  } else if (config.provider === 'anthropic') {
    const content: Array<Record<string, unknown>> = [];
    if (imagePayload) {
      content.push({
        type: 'image',
        source: { type: 'base64', media_type: imagePayload.mimeType, data: imagePayload.data },
      });
    }
    content.push({ type: 'text', text: prompt });
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: config.model || DEFAULT_BYOK_MODELS.anthropic,
        max_tokens: 1024,
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic request failed (${res.status}).`);
    const json = (await res.json()) as { content?: Array<{ text?: string }> };
    rawResponseText = json.content?.map((part) => part.text ?? '').join('') ?? '';
  } else {
    const endpoint = config.provider === 'openrouter'
      ? 'https://openrouter.ai/api/v1/chat/completions'
      : config.provider === 'ollama'
        ? `${(config.baseUrl || 'http://localhost:11434').replace(/\/+$/, '')}/v1/chat/completions`
        : `${(config.baseUrl || 'https://api.openai.com').replace(/\/+$/, '')}/v1/chat/completions`;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    const userContent: string | Array<Record<string, unknown>> = imagePayload
      ? [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${imagePayload.mimeType};base64,${imagePayload.data}` } },
        ]
      : prompt;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model || DEFAULT_BYOK_MODELS[config.provider],
        messages: [{ role: 'user', content: userContent }],
      }),
    });
    if (!res.ok) throw new Error(`${config.provider} request failed (${res.status}).`);
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    rawResponseText = json.choices?.[0]?.message?.content ?? '';
  }

  let parsedAi: Record<string, unknown>;
  try {
    parsedAi = JSON.parse(stripJsonFences(rawResponseText)) as Record<string, unknown>;
  } catch {
    throw new Error('AI provider returned non-JSON output.');
  }

  return mergeAiPayload(base, parsedAi, input.crops);
}
