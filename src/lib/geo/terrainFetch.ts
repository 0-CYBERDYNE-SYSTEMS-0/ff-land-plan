import type { UnderlayMeta } from '../underlayStore';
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
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const deadline = AbortSignal.timeout(timeout);
    let response: Response | undefined;
    try {
      response = await fetchImpl(url, { signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
      if (response.ok) return await response.blob();
      throw new Error(`HTTP ${response.status}`);
    } catch (error) {
      signal?.throwIfAborted();
      if (response && !response.ok && response.status !== 429 && response.status < 500) throw error;
      if (attempt === 2) throw deadline.aborted ? new Error('Request timed out') : error;
      await backoff(retryBaseMs * 2 ** attempt, signal);
    }
  }
}

export async function fetchUsTerrainAndAerial(params: SiteParams, opts: FetchOptions = {}): Promise<SiteResult> {
  const { lat, lng, widthM, heightM, farmId, restrictionDepthCm } = params;
  if (!(lat >= 17 && lat <= 72 && lng >= -180 && lng <= -64)) {
    return { status: 'outside-coverage', errors: ['USGS site data is available only within US coverage.'] };
  }
  if (![widthM, heightM].every(m => Number.isFinite(m) && m > 0)) {
    return { status: 'error', errors: ['Invalid plot dimensions.'] };
  }
  const grid = buildFootprintGridSpec(lat, lng, widthM, heightM);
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

  async function terrainRequest(): Promise<StoredTerrain> {
    const query = new URLSearchParams({
      ...common, size: `${width},${height}`, format: 'tiff', pixelType: 'F32', compression: 'NONE',
    });
    const blob = await download(`${DEM}?${query}`, 25000, opts);
    const raster = await decodeSingleBandTiff(await blob.arrayBuffer());
    if (raster.width !== width || raster.height !== height) throw new Error('Unexpected DEM dimensions');
    const heights = raster.values;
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
      version: 1, farmId, source: 'usgs-3dep', fetchedAt, width, height, heights, hydrology,
      georef: {
        epsg, utmZone: grid.utmZone, hemisphere: grid.hemisphere, originLat: lat, originLng: lng,
        originEasting, originNorthing, widthM, heightM, xStepM, yStepM,
      },
      minElevationM, maxElevationM, nodataCount,
      resolutionWarning: Math.max(widthM, heightM) < 40 || Math.max(xStepM, yStepM) >= Math.min(widthM, heightM) / 10
        ? 'small-plot' : null,
    };
  }

  async function aerialRequest() {
    const scale = 1024 / Math.max(widthM, heightM);
    const naturalWidth = Math.round(widthM * scale);
    const naturalHeight = Math.round(heightM * scale);
    if (Math.min(naturalWidth, naturalHeight) < 64) throw new Error('Plot aspect ratio exceeds 16:1');
    const query = new URLSearchParams({ ...common, size: `${naturalWidth},${naturalHeight}`, format: 'jpgpng' });
    const blob = await download(`${NAIP}?${query}`, 30000, opts);
    if (!blob.size || !/^image\/(jpeg|png)/i.test(blob.type)) throw new Error('No aerial image at this site');
    const meta: UnderlayMeta = {
      filename: 'USGS NAIP Plus', source: 'usgs-naip', georefEpsg: epsg, fetchedAt,
      naturalWidth, naturalHeight, scaleMetersPerPx: widthM / naturalWidth,
      opacity: 0.55, offsetXM: 0, offsetYM: 0, rotationDeg: 0, locked: true,
    };
    return { blob, meta };
  }

  const [dem, photo] = await Promise.allSettled([terrainRequest(), aerialRequest()]);
  signal?.throwIfAborted();
  const errors: string[] = [];
  if (dem.status === 'rejected') errors.push(`3DEP terrain: ${dem.reason?.message ?? 'Download failed'}`);
  if (photo.status === 'rejected') errors.push(`NAIP aerial: ${photo.reason?.message ?? 'Download failed'}`);
  return {
    status: errors.length === 0 ? 'ok' : errors.length === 1 ? 'partial' : 'error',
    terrain: dem.status === 'fulfilled' ? dem.value : undefined,
    aerial: photo.status === 'fulfilled' ? photo.value : undefined,
    errors,
  };
}
