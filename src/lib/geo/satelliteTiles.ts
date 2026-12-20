import type { UnderlayMeta } from '../underlayStore';

const tileSize = 256;
const circumference = 2 * Math.PI * 6378137;
const radians = Math.PI / 180;
const clampLat = (lat: number) => Math.max(-85.05112878, Math.min(85.05112878, lat));

export function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const size = tileSize * 2 ** zoom;
  return {
    x: (lng + 180) / 360 * size,
    y: (1 - Math.asinh(Math.tan(clampLat(lat) * radians)) / Math.PI) * size / 2,
  };
}

export function worldPxToLatLng(x: number, y: number, zoom: number) {
  const size = tileSize * 2 ** zoom;
  return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) / radians, lng: x / size * 360 - 180 };
}

const wrap = (x: number, n: number) => ((x % n) + n) % n;

export function latLngToTile(lat: number, lng: number, zoom: number) {
  const { x, y } = latLngToWorldPx(lat, lng, zoom);
  const n = 2 ** zoom;
  return { x: wrap(Math.floor(x / tileSize), n), y: Math.max(0, Math.min(n - 1, Math.floor(y / tileSize))) };
}

export function zoomForExtentM(lat: number, widthM: number, heightM: number, maxDimPx = 768) {
  const worldM = circumference * Math.cos(clampLat(lat) * radians);
  const zoom = Math.log2(worldM * maxDimPx / (tileSize * Math.max(widthM, heightM)));
  return Math.max(0, Math.min(19, Math.floor(zoom)));
}

export function esriImageryTileUrl(z: number, x: number, y: number) {
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${wrap(x, 2 ** z)}`;
}

export function osmStreetTileUrl(z: number, x: number, y: number) {
  return `https://tile.openstreetmap.org/${z}/${wrap(x, 2 ** z)}/${y}.png`;
}

function loadTile(url: string, signal: AbortSignal) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    signal.throwIfAborted();
    const image = new Image();
    image.crossOrigin = 'anonymous';
    const cancel = () => {
      image.src = '';
      reject(signal.reason);
    };
    signal.addEventListener('abort', cancel, { once: true });
    image.onload = () => {
      signal.removeEventListener('abort', cancel);
      resolve(image);
    };
    image.onerror = () => {
      signal.removeEventListener('abort', cancel);
      reject(new Error('Esri image tile unavailable'));
    };
    image.src = url;
  });
}

export async function stitchEsriAerialBlob(
  { lat, lng, widthM, heightM, maxDimPx = 768 }: {
    lat: number; lng: number; widthM: number; heightM: number; maxDimPx?: number;
  },
  opts: { signal?: AbortSignal } = {},
) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') throw new Error('Satellite imagery requires a browser canvas');
  if (![widthM, heightM, maxDimPx].every(v => Number.isFinite(v) && v > 0) || Math.abs(lat) > 85.05112878) {
    throw new Error('Footprint outside Web Mercator coverage');
  }
  const deadline = AbortSignal.timeout(14000);
  const signal = opts.signal ? AbortSignal.any([opts.signal, deadline]) : deadline;
  const z = zoomForExtentM(lat, widthM, heightM, maxDimPx);
  const center = latLngToWorldPx(lat, lng, z);
  const pxPerM = tileSize * 2 ** z / (circumference * Math.cos(lat * radians));
  const w = widthM * pxPerM;
  const h = heightM * pxPerM;
  const left = center.x - w / 2;
  const top = center.y - h / 2;
  const canvas = document.createElement('canvas');
  const scale = maxDimPx / Math.max(widthM, heightM);
  const naturalWidth = canvas.width = Math.max(1, Math.round(widthM * scale));
  const naturalHeight = canvas.height = Math.max(1, Math.round(heightM * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  const jobs: Promise<void>[] = [];
  for (let y = Math.floor(top / tileSize); y < (top + h) / tileSize; y++) {
    for (let x = Math.floor(left / tileSize); x < (left + w) / tileSize; x++) {
      // Snap adjacent destination edges together to avoid transparent seams.
      const xAt = (col: number) => Math.round((col * tileSize - left) * naturalWidth / w);
      const yAt = (row: number) => Math.round((row * tileSize - top) * naturalHeight / h);
      jobs.push(loadTile(esriImageryTileUrl(z, x, y), signal).then(image => {
        ctx.drawImage(image, xAt(x), yAt(y), xAt(x + 1) - xAt(x), yAt(y + 1) - yAt(y));
      }));
    }
  }
  await Promise.all(jobs);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(b => b ? resolve(b) : reject(new Error('Satellite image encoding failed')), 'image/jpeg', 0.92);
  });
  signal.throwIfAborted();
  const meta: UnderlayMeta = {
    filename: 'Esri World Imagery', source: 'esri-world-imagery', georefEpsg: 3857,
    fetchedAt: new Date().toISOString(), naturalWidth, naturalHeight, scaleMetersPerPx: widthM / naturalWidth,
    offsetXM: 0, offsetYM: 0, rotationDeg: 0, opacity: 0.55, locked: true,
  };
  return { blob, meta };
}
