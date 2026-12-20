import type { UnderlayMeta } from '../underlayStore';
import { sampleGridBilinear } from './hydrology';
import { detectLandscapeFeatures } from './landscapeDetect';
import { stitchEsriAerialBlob } from './satelliteTiles';
import { computeHydrologyAsync } from './hydrologyClient';
import type { StoredTerrain } from './terrainStore';
import { decodeSingleBandTiff } from './tiff';
import { buildFootprintGridSpec } from './utm';

const DEM = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage';
const NAIP = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage';

interface SiteParams {
  farmId: number;
  lat: number;
  lng: number;
  widthM: number;
  heightM: number;
  restrictionDepthCm?: number | null;
}

interface FetchOptions {
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  computeHydrologyImpl?: typeof computeHydrologyAsync;
  retryBaseMs?: number;
  allowGlobalFallback?: boolean;
  stitchImpl?: typeof stitchEsriAerialBlob;
}

interface SiteResult {
  status: 'ok' | 'partial' | 'outside-coverage' | 'error';
  terrain?: StoredTerrain;
  aerial?: { blob: Blob; meta: UnderlayMeta };
  errors: string[];
}

function backoff(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal?.throwIfAborted();
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    function cancel() {
      clearTimeout(timer);
      reject(signal?.reason);
    }
    signal?.addEventListener('abort', cancel, { once: true });
  });
}

async function download(url: string, timeout: number, opts: FetchOptions) {
  const { signal, fetchImpl = fetch, retryBaseMs = 1500 } = opts;
  // Reserve time for global providers inside the farm creation deadline.
  // A transient HTTP retry shares the primary provider's budget.
  const budget = opts.allowGlobalFallback !== false ? AbortSignal.timeout(8000) : undefined;
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const deadline = budget ?? AbortSignal.timeout(timeout);
    const requestSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let response: Response | undefined;
    try {
      response = await fetchImpl(url, { signal: requestSignal });
      if (response.ok) return await response.blob();
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      signal?.throwIfAborted();
      if (response && !response.ok && response.status !== 429 && response.status < 500) throw error;
      if (budget?.aborted || attempt === 1) throw deadline.aborted ? new Error('Request timed out') : error;
      await backoff(retryBaseMs, budget ? requestSignal : signal);
    }
  }
}

// Sample the four footprint corners and eight intermediate rows/columns.
// Reproject cell centers into this 10×10 point lattice, not a 10×10 cell raster.
async function globalHeights(site: SiteParams, width: number, height: number, opts: FetchOptions) {
  const { lat, lng, widthM, heightM } = site;
  const latitudes: string[] = [], longitudes: string[] = [];
  const metersPerDegree = 111320;
  const eastScale = metersPerDegree * Math.max(0.00001, Math.cos(lat * Math.PI / 180));
  for (let row = 0; row < 10; row++) {
    for (let col = 0; col < 10; col++) {
      const y = lat + (0.5 - row / 9) * heightM / metersPerDegree;
      const x = lng + (col / 9 - 0.5) * widthM / eastScale;
      latitudes.push(Math.min(90, Math.max(-90, y)).toFixed(6));
      longitudes.push(((x + 540) % 360 - 180).toFixed(6));
    }
  }
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${latitudes.join(',')}&longitude=${longitudes.join(',')}`;
  const deadline = AbortSignal.timeout(14000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline;
  const res = await (opts.fetchImpl ?? fetch)(url, { signal });
  if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
  const { elevation } = await res.json();
  if (!Array.isArray(elevation) || elevation.length !== 100) throw new Error('Invalid Open-Meteo elevation grid');
  const samples = Float32Array.from(elevation, z => Number.isFinite(z) && z >= -500 && z <= 9000 ? z : NaN);
  const heights = new Float32Array(width * height);
  for (let i = 0; i < heights.length; i++) {
    const u = (i % width + 0.5) / width;
    const v = (Math.floor(i / width) + 0.5) / height;
    heights[i] = sampleGridBilinear(samples, 10, 10, 0.05 + u * 0.9, 0.05 + v * 0.9);
  }
  return heights;
}

export async function fetchUsTerrainAndAerial(params: SiteParams, opts: FetchOptions = {}): Promise<SiteResult> {
  const { lat, lng, widthM, heightM, farmId, restrictionDepthCm } = params;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) {
    return { status: 'error', errors: ['Invalid site coordinates.'] };
  }
  const us = lat >= 17 && lat <= 72 && lng >= -180 && lng <= -64;
  const fallback = opts.allowGlobalFallback ?? true;
  if (!us && !fallback) {
    return { status: 'outside-coverage', errors: ['USGS site data is available only within US coverage.'] };
  }
  if (![widthM, heightM].every(m => Number.isFinite(m) && m > 0)) {
    return { status: 'error', errors: ['Invalid plot dimensions.'] };
  }
  opts.signal?.throwIfAborted();
  // Outside the UTM helper's latitude range retain a geographic origin (zone 0).
  const grid = buildFootprintGridSpec(Math.max(-80, Math.min(80, lat)), lng, widthM, heightM);
  if (Math.abs(lat) > 80) {
    Object.assign(grid, { epsg: 4326, utmZone: 0, originLat: lat, originEasting: lng, originNorthing: lat });
  }
  const { width, height, xStepM, yStepM, originEasting, originNorthing, epsg } = grid;
  const bbox = [
    originEasting + grid.outerMinX, originNorthing + grid.outerMinY,
    originEasting + grid.outerMaxX, originNorthing + grid.outerMaxY,
  ].join(',');
  // Keep the exact footprint even when integer pixel dimensions round the aspect ratio.
  const common = {
    f: 'image', bbox, bboxSR: String(epsg), imageSR: String(epsg), adjustAspectRatio: 'false',
  };
  const fetchedAt = new Date().toISOString();
  const { signal, computeHydrologyImpl = computeHydrologyAsync } = opts;

  async function usHeights() {
    const query = new URLSearchParams({
      ...common, size: `${width},${height}`, format: 'tiff', pixelType: 'F32', compression: 'NONE',
    });
    const blob = await download(`${DEM}?${query}`, 18000, opts);
    const raster = await decodeSingleBandTiff(await blob.arrayBuffer());
    if (raster.width !== width || raster.height !== height) throw new Error('Unexpected DEM dimensions');
    if (!raster.values.some(z => z >= -500 && z <= 9000)) throw new Error('No 3DEP data at this site');
    return raster.values;
  }

  async function terrainRequest(): Promise<StoredTerrain> {
    let heights: Float32Array | undefined;
    if (us) {
      try {
        heights = await usHeights();
      } catch (error) {
        signal?.throwIfAborted();
        if (!fallback) throw error;
      }
    }
    const source = heights ? 'usgs-3dep' : 'open-meteo-dem';
    heights ??= await globalHeights(params, width, height, opts);
    let minElevationM = Infinity;
    let maxElevationM = -Infinity;
    let nodataCount = 0;
    for (let i = 0; i < heights.length; i++) {
      const z = heights[i];
      if (!Number.isFinite(z) || z < -500 || z > 9000) {
        heights[i] = NaN;
        nodataCount++;
      } else {
        minElevationM = Math.min(minElevationM, z);
        maxElevationM = Math.max(maxElevationM, z);
      }
    }
    if (nodataCount === heights.length) throw new Error('No elevation data at this site');
    const hydrology = await computeHydrologyImpl(heights, width, height, xStepM, yStepM, { signal, restrictionDepthCm });
    return {
      version: 1, farmId, source, fetchedAt, width, height, heights, hydrology,
      georef: {
        epsg, utmZone: grid.utmZone, hemisphere: grid.hemisphere, originLat: lat, originLng: lng,
        originEasting, originNorthing, widthM, heightM, xStepM, yStepM,
      },
      minElevationM, maxElevationM, nodataCount,
      resolutionWarning: Math.max(widthM, heightM) < 40 || Math.max(xStepM, yStepM) >= Math.min(widthM, heightM) / 10
        ? 'small-plot' : null,
    };
  }

  async function naipRequest() {
    const scale = 1024 / Math.max(widthM, heightM);
    const naturalWidth = Math.round(widthM * scale);
    const naturalHeight = Math.round(heightM * scale);
    if (Math.min(naturalWidth, naturalHeight) < 64) throw new Error('Plot aspect ratio exceeds 16:1');
    const query = new URLSearchParams({ ...common, size: `${naturalWidth},${naturalHeight}`, format: 'jpgpng' });
    const blob = await download(`${NAIP}?${query}`, 14000, opts);
    if (!blob.size || !/^image\/(jpeg|png)/i.test(blob.type)) throw new Error('No aerial image at this site');
    const meta: UnderlayMeta = {
      filename: 'USGS NAIP Plus', source: 'usgs-naip', georefEpsg: epsg, fetchedAt,
      naturalWidth, naturalHeight, scaleMetersPerPx: widthM / naturalWidth,
      opacity: 0.55, offsetXM: 0, offsetYM: 0, rotationDeg: 0, locked: true,
    };
    return { blob, meta };
  }

  async function aerialRequest() {
    if (us) {
      try {
        return await naipRequest();
      } catch (error) {
        signal?.throwIfAborted();
        if (!fallback) throw error;
      }
    }
    return (opts.stitchImpl ?? stitchEsriAerialBlob)(params, { signal });
  }

  const [dem, photo] = await Promise.allSettled([terrainRequest(), aerialRequest()]);
  signal?.throwIfAborted();
  const errors: string[] = [];
  const terrain = dem.status === 'fulfilled' ? dem.value : undefined;
  const aerial = photo.status === 'fulfilled' ? photo.value : undefined;
  if (dem.status === 'rejected') errors.push(`${fallback ? 'Terrain' : '3DEP terrain'}: ${dem.reason?.message ?? 'Download failed'}`);
  if (photo.status === 'rejected') errors.push(`${fallback ? 'Aerial' : 'NAIP aerial'}: ${photo.reason?.message ?? 'Download failed'}`);
  if (terrain) {
    const { georef, heights, hydrology } = terrain;
    if (aerial?.meta.source === 'usgs-naip' || aerial?.meta.source === 'esri-world-imagery') {
      terrain.aerialSource = aerial.meta.source;
    }
    terrain.features = await detectLandscapeFeatures({
      lat, lng, widthM, heightM, georef, heights, width, height, hydrology, aerialBlob: aerial?.blob,
    }, opts);
    signal?.throwIfAborted();
  }
  return {
    status: errors.length === 0 ? 'ok' : errors.length === 1 ? 'partial' : 'error',
    terrain, aerial, errors,
  };
}

export { fetchUsTerrainAndAerial as fetchSiteTerrainAndAerial };
