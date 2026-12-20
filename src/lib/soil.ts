import { decodeSingleBandTiff } from './geo/tiff';

export interface SoilHorizon {
  topCm: number;
  bottomCm: number;
  awcMmPerCm: number | null; // awc_r (cm/cm) * 10
  ksatUmPerS: number | null;
  sandPct: number | null;
  siltPct: number | null;
  clayPct: number | null;
  ph: number | null;
  organicMatterPct: number | null;
  cecCmolKg: number | null;
}

export interface SoilProfile {
  propertiesSource?: 'usda-sda' | 'soilgrids-wcs' | 'soilgrids-class-only';
  mukey?: string;
  horizons?: SoilHorizon[];
  rootZoneAwcMmPerCm?: number | null;
  hydrologicGroup?: string | null;
  drainageClass?: string | null;
  floodingFrequency?: string | null;
  hydricPct?: number | null;
  aws0150Cm?: number | null;
  bedrockDepthMinCm?: number | null;
  waterTableDepthAnnMinCm?: number | null;
  waterTableDepthAprJunMinCm?: number | null;
  ksatUmPerS?: number | null;
  organicCarbonGkg?: number | null;
  source: 'usda-sda' | 'soilgrids';
  name: string; // SDA map unit name, or best SoilGrids class (USDA class when present, else WRB)
  texture: { sandPct: number; siltPct: number; clayPct: number } | null; // SDA sandtotal_r/silttotal_r/claytotal_r (%)
  ph: number | null; // SDA ph1to1h2o_r (1:1 water pH)
  organicMatterPct: number | null; // SDA om_r (% by weight)
  cecCmolKg: number | null; // SDA cec7_r — CEC in cmol(+)/kg, used as-is
  awcMmPerCm: number | null; // SDA awc_r is cm/cm; ×10 → mm of water held per cm of soil
  soilType: 'loam' | 'clay' | 'sandy' | 'silt' | null; // simplified USDA triangle from texture; null when texture unknown
}

const SDA_URL = 'https://sdmdataaccess.nrcs.usda.gov/Tabular/SDMTabularService/post.rest';
const SOILGRIDS_URL = 'https://rest.isric.org/soilgrids/v2.0/classification/query';
const TIMEOUT_MS = 20_000;

const cacheKey = (lat: number, lng: number) => `ff-pro:soil:${lat.toFixed(2)},${lng.toFixed(2)}`;

// Dedupe concurrent lookups per coordinate (same pattern as weatherMemo in
// localApi.ts); no TTL — successful results go to localStorage forever.
const inflight = new Map<string, Promise<SoilProfile | null>>();

async function fetchText(url: string, init?: RequestInit): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

// One SDA round-trip. Errors come back as XML (`ServiceExceptionReport`) even
// with format=JSON — any body not starting with `{` is a failure, and JSON
// parse failures are caught by the caller.
async function sdaQuery(sql: string): Promise<unknown[][] | null> {
  const text = await fetchText(SDA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ format: 'JSON+COLUMNNAME', query: sql }),
  });
  if (!text.startsWith('{')) return null;
  const data = JSON.parse(text) as { Table?: unknown };
  if (!Array.isArray(data.Table)) return null;
  return data.Table as unknown[][];
}

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

// Simplified USDA texture triangle (documented simplification, applied in
// order): clay ≥ 40 → 'clay'; sand ≥ 70 → 'sandy'; silt ≥ 80, or sand < 20
// with silt ≥ 60 → 'silt'; everything else → 'loam'.
export function deriveSoilType(t: SoilProfile['texture']): SoilProfile['soilType'] {
  if (!t) return null;
  if (t.clayPct >= 40) return 'clay';
  if (t.sandPct >= 70) return 'sandy';
  if (t.siltPct >= 80 || (t.sandPct < 20 && t.siltPct >= 60)) return 'silt';
  return 'loam';
}

export function integrateRootZoneAwcMm(horizons: readonly SoilHorizon[], rootDepthCm: number) {
  let total: number | null = null;
  for (const { topCm, bottomCm, awcMmPerCm } of horizons) {
    const depth = Math.min(bottomCm, rootDepthCm) - topCm;
    if (depth > 0 && Number.isFinite(depth) && awcMmPerCm !== null && Number.isFinite(awcMmPerCm)) {
      total = (total ?? 0) + depth * awcMmPerCm;
    }
  }
  return total;
}

async function fetchSda(lat: number, lng: number): Promise<SoilProfile | null> {
  const table = await sdaQuery(`
    SELECT m.mukey, m.muname, c.cokey, c.comppct_r, c.hydgrp, c.drainagecl,
      a.hydgrpdcd, a.drclassdcd, a.flodfreqdcd, a.hydclprs, a.aws0150wta,
      a.brockdepmin, a.wtdepannmin, a.wtdepaprjunmin,
      h.hzdept_r, h.hzdepb_r, h.awc_r, h.ksat_r, h.sandtotal_r, h.silttotal_r,
      h.claytotal_r, h.ph1to1h2o_r, h.om_r, h.cec7_r
    FROM mapunit m
    LEFT JOIN muaggatt a ON a.mukey = m.mukey
    JOIN component c ON c.mukey = m.mukey AND c.majcompflag = 'Yes'
    JOIN chorizon h ON h.cokey = c.cokey
    WHERE h.hzdept_r IS NOT NULL AND m.mukey IN
      (SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('point(${lng} ${lat})'))`);
  if (!table || table.length < 2) return null;
  const [columns, ...data] = table;
  const rows = data.map(row => Object.fromEntries(columns.map((key, i) => [String(key).toLowerCase(), row[i]])));
  rows.sort((a, b) => (num(b.comppct_r) ?? -1) - (num(a.comppct_r) ?? -1)
    || Number(a.cokey) - Number(b.cokey) || Number(a.hzdept_r) - Number(b.hzdept_r));
  const unit = rows[0];
  const label = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
  if (typeof unit.muname !== 'string' || !unit.muname || !unit.cokey) return null;
  function properties(row: Record<string, unknown>) {
    const awc = num(row.awc_r);
    return {
      awcMmPerCm: awc === null ? null : Math.round(awc * 1000) / 100,
      ksatUmPerS: num(row.ksat_r), sandPct: num(row.sandtotal_r), siltPct: num(row.silttotal_r),
      clayPct: num(row.claytotal_r), ph: num(row.ph1to1h2o_r), organicMatterPct: num(row.om_r),
      cecCmolKg: num(row.cec7_r),
    };
  }
  const horizons: SoilHorizon[] = [];
  for (const row of rows) {
    if (row.cokey !== unit.cokey) continue;
    const topCm = num(row.hzdept_r);
    const bottomCm = num(row.hzdepb_r);
    if (topCm === null || bottomCm === null || bottomCm <= topCm) continue;
    horizons.push({ topCm, bottomCm, ...properties(row) });
  }
  // Average only the measured thickness. The replay inputs below remain surface-only.
  const measured = horizons.reduce((sum, h) => sum + (h.awcMmPerCm === null ? 0 : h.bottomCm - h.topCm), 0);
  const total = integrateRootZoneAwcMm(horizons, Infinity);
  const { sandPct, siltPct, clayPct, awcMmPerCm, organicMatterPct, ph, cecCmolKg, ksatUmPerS } = properties(unit);
  const texture = sandPct !== null && siltPct !== null && clayPct !== null ? { sandPct, siltPct, clayPct } : null;
  return {
    source: 'usda-sda', propertiesSource: 'usda-sda', name: unit.muname, mukey: String(unit.mukey),
    horizons, texture, soilType: deriveSoilType(texture), awcMmPerCm, organicMatterPct, ph, cecCmolKg, ksatUmPerS,
    rootZoneAwcMmPerCm: total === null ? null : total / measured,
    hydrologicGroup: label(unit.hydgrp) ?? label(unit.hydgrpdcd),
    drainageClass: label(unit.drainagecl) ?? label(unit.drclassdcd),
    floodingFrequency: label(unit.flodfreqdcd), hydricPct: num(unit.hydclprs),
    aws0150Cm: num(unit.aws0150wta), bedrockDepthMinCm: num(unit.brockdepmin),
    waterTableDepthAnnMinCm: num(unit.wtdepannmin), waterTableDepthAprJunMinCm: num(unit.wtdepaprjunmin),
  };
}

async function fetchClassification(lat: number, lng: number) {
  const text = await fetchText(`${SOILGRIDS_URL}?lat=${lat}&lon=${lng}&number=5`);
  const data = JSON.parse(text) as { usda_class_name?: unknown; wrb_class_name?: unknown };
  const name =
    typeof data.usda_class_name === 'string' && data.usda_class_name
      ? data.usda_class_name
      : typeof data.wrb_class_name === 'string'
        ? data.wrb_class_name
        : '';
  return name;
}

async function fetchSoilgridsWcs(property: string, lat: number, lng: number) {
  const crs = 'http://www.opengis.net/def/crs/EPSG/0/4326';
  const params = new URLSearchParams({
    map: `/map/${property}.map`, SERVICE: 'WCS', VERSION: '2.0.1', REQUEST: 'GetCoverage',
    COVERAGEID: `${property}_0-5cm_mean`, FORMAT: 'image/tiff', SUBSETTINGCRS: crs, OUTPUTCRS: crs,
  });
  params.append('SUBSET', `Long(${lng - 0.0025},${lng + 0.0025})`);
  params.append('SUBSET', `Lat(${lat - 0.0025},${lat + 0.0025})`);
  const res = await fetch(`https://maps.isric.org/mapserv?${params}`, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return null;
  const { values } = await decodeSingleBandTiff(await res.arrayBuffer());
  let count = 0;
  let sum = 0;
  for (const value of values) {
    if (!Number.isFinite(value) || value < 0 || (property === 'phh2o' && value === 0)) continue;
    sum += value;
    count++;
  }
  return count ? sum / count / 10 : null;
}

async function fetchSoilgrids(lat: number, lng: number): Promise<SoilProfile | null> {
  const [name, ph, sandPct, siltPct, clayPct, organicCarbonGkg] = await Promise.all([
    fetchClassification(lat, lng).catch(() => ''),
    ...['phh2o', 'sand', 'silt', 'clay', 'soc'].map(prop => fetchSoilgridsWcs(prop, lat, lng).catch(() => null)),
  ] as const);
  const texture = sandPct !== null && siltPct !== null && clayPct !== null && sandPct + siltPct + clayPct > 0
    ? { sandPct, siltPct, clayPct } : null;
  const modeled = texture !== null || ph !== null || organicCarbonGkg !== null;
  if (!name && !modeled) return null;
  return {
    source: 'soilgrids', name: name || 'Modeled surface soil',
    propertiesSource: modeled ? 'soilgrids-wcs' : 'soilgrids-class-only',
    texture, ph, organicCarbonGkg, soilType: deriveSoilType(texture),
    organicMatterPct: null, cecCmolKg: null, awcMmPerCm: null,
  };
}

interface CacheBlob {
  v: 2;
  p: SoilProfile;
}

function readCache(key: string): SoilProfile | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const blob = JSON.parse(raw) as CacheBlob;
    if (blob.v !== 2 || !blob.p || typeof blob.p.name !== 'string') return null;
    return blob.p;
  } catch {
    return null;
  }
}

function writeCache(key: string, profile: SoilProfile): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify({ v: 2, p: profile } satisfies CacheBlob));
  } catch {
    // quota / private mode — cache is best-effort
  }
}

// Try SDA → SoilGrids → null. Resolves null on any failure, never rejects.
export function fetchSoilProfile(lat: number, lng: number): Promise<SoilProfile | null> {
  const key = cacheKey(lat, lng);
  const cached = readCache(key);
  if (cached) return Promise.resolve(cached);
  const hit = inflight.get(key);
  if (hit) return hit;
  const promise = (async () => {
    let profile: SoilProfile | null = null;
    try {
      if (lat >= 17 && lat <= 72 && lng >= -180 && lng <= -64) {
        profile = await fetchSda(lat, lng).catch(() => null);
      }
      profile ??= await fetchSoilgrids(lat, lng);
    } catch {
      profile = null; // never throw past the module
    }
    if (profile) writeCache(key, profile);
    // Settled: drop the entry so Refresh can actually refetch (the map exists
    // only to dedupe concurrent requests, not to memoize resolved ones).
    inflight.delete(key);
    return profile;
  })();
  inflight.set(key, promise);
  return promise;
}

export function clearSoilCache(lat: number, lng: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(cacheKey(lat, lng));
  } catch {
    // best-effort
  }
}
