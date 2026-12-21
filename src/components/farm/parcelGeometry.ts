import { latLngToWorldPx, worldPxToLatLng } from '@/lib/geo/satelliteTiles';

export type ResizeHandleKind = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
export type ParcelHandleKind = 'pan' | 'move' | ResizeHandleKind;

export const TILE_SIZE = 256;
export const MIN_ZOOM = 4;
export const MAX_ZOOM = 19;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 6378137;
const DEG_TO_RAD = Math.PI / 180;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clampLat(lat: number): number {
  return clamp(lat, -85.05112878, 85.05112878);
}

export function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

export function roundCoord(deg: number): number {
  return Number(deg.toFixed(6));
}

export function pxPerMeterAt(lat: number, zoom: number): number {
  const cosLat = Math.max(0.05, Math.cos(clampLat(lat) * DEG_TO_RAD));
  return (TILE_SIZE * 2 ** zoom) / (EARTH_CIRCUMFERENCE_M * cosLat);
}

export function computeParcelMove(args: {
  startLat: number;
  startLng: number;
  zoom: number;
  dxPx: number;
  dyPx: number;
}): { lat: number; lng: number } {
  const startPx = latLngToWorldPx(args.startLat, args.startLng, args.zoom);
  const next = worldPxToLatLng(startPx.x + args.dxPx, startPx.y + args.dyPx, args.zoom);
  return {
    lat: roundCoord(clampLat(next.lat)),
    lng: roundCoord(wrapLng(next.lng)),
  };
}

function roundDim(valueM: number, minDimM: number): number {
  if (minDimM < 4) {
    return Math.round(valueM * 4) / 4;
  }
  return Math.round(valueM);
}

/**
 * Opposite-edge-anchored parcel resize.
 *
 * When dragging East, the West edge stays pinned in world coordinates; when
 * dragging North, the South edge stays pinned; corners anchor the opposite
 * corner. Center shifts by half the clamped size delta so clamping against
 * minDimM or maxDimM never causes opposite-edge drift.
 */
export function computeParcelResize(args: {
  kind: ResizeHandleKind;
  startLat: number;
  startLng: number;
  startWidthM: number;
  startHeightM: number;
  zoom: number;
  dxPx: number;
  dyPx: number;
  minDimM: number;
  maxDimM: number;
}): { lat: number; lng: number; widthM: number; heightM: number } {
  const { kind, startLat, startLng, startWidthM, startHeightM, zoom, dxPx, dyPx, minDimM, maxDimM } = args;
  const pxPerM = Math.max(1e-4, pxPerMeterAt(startLat, zoom));
  const startPx = latLngToWorldPx(startLat, startLng, zoom);
  const startWpx = startWidthM * pxPerM;
  const startHpx = startHeightM * pxPerM;

  const movesEast = kind === 'e' || kind === 'ne' || kind === 'se';
  const movesWest = kind === 'w' || kind === 'nw' || kind === 'sw';
  const movesSouth = kind === 's' || kind === 'se' || kind === 'sw';
  const movesNorth = kind === 'n' || kind === 'ne' || kind === 'nw';

  let nextWidthM = startWidthM;
  let nextCenterX = startPx.x;
  if (movesEast) {
    nextWidthM = clamp(roundDim(startWidthM + dxPx / pxPerM, minDimM), minDimM, maxDimM);
    const nextWpx = nextWidthM * pxPerM;
    nextCenterX = startPx.x + (nextWpx - startWpx) * 0.5;
  } else if (movesWest) {
    nextWidthM = clamp(roundDim(startWidthM - dxPx / pxPerM, minDimM), minDimM, maxDimM);
    const nextWpx = nextWidthM * pxPerM;
    nextCenterX = startPx.x - (nextWpx - startWpx) * 0.5;
  }

  let nextHeightM = startHeightM;
  let nextCenterY = startPx.y;
  if (movesSouth) {
    nextHeightM = clamp(roundDim(startHeightM + dyPx / pxPerM, minDimM), minDimM, maxDimM);
    const nextHpx = nextHeightM * pxPerM;
    nextCenterY = startPx.y + (nextHpx - startHpx) * 0.5;
  } else if (movesNorth) {
    nextHeightM = clamp(roundDim(startHeightM - dyPx / pxPerM, minDimM), minDimM, maxDimM);
    const nextHpx = nextHeightM * pxPerM;
    nextCenterY = startPx.y - (nextHpx - startHpx) * 0.5;
  }

  const nextLatLng = worldPxToLatLng(nextCenterX, nextCenterY, zoom);
  return {
    lat: roundCoord(clampLat(nextLatLng.lat)),
    lng: roundCoord(wrapLng(nextLatLng.lng)),
    widthM: nextWidthM,
    heightM: nextHeightM,
  };
}

/**
 * Zoom around a specific screen point (cursorX, cursorY) inside the map viewport
 * so the geographic coordinate under the cursor stays stationary on screen.
 */
export function computeCursorAnchoredZoom(args: {
  viewCenter: { lat: number; lng: number };
  zoom: number;
  nextZoom: number;
  cursorX: number;
  cursorY: number;
  viewportW: number;
  viewportH: number;
}): { zoom: number; viewCenter: { lat: number; lng: number } } {
  const clampedNext = clamp(args.nextZoom, MIN_ZOOM, MAX_ZOOM);
  if (clampedNext === args.zoom) {
    return { zoom: args.zoom, viewCenter: args.viewCenter };
  }
  const offsetX = args.cursorX - args.viewportW * 0.5;
  const offsetY = args.cursorY - args.viewportH * 0.5;
  const centerPx = latLngToWorldPx(args.viewCenter.lat, args.viewCenter.lng, args.zoom);
  const anchorLatLng = worldPxToLatLng(centerPx.x + offsetX, centerPx.y + offsetY, args.zoom);
  const anchorAfterPx = latLngToWorldPx(anchorLatLng.lat, anchorLatLng.lng, clampedNext);
  const nextCenter = worldPxToLatLng(anchorAfterPx.x - offsetX, anchorAfterPx.y - offsetY, clampedNext);
  return {
    zoom: clampedNext,
    viewCenter: {
      lat: clampLat(nextCenter.lat),
      lng: wrapLng(nextCenter.lng),
    },
  };
}

export type DimensionPillPlacement = 'above' | 'inside-top' | 'below';

/**
 * Choose a collision-free placement for the parcel dimension pill so it never
 * clips off the top edge or overlaps the top-left basemap / top-right zoom controls.
 */
export function computeDimensionPillPlacement(args: {
  screenX: number;
  screenY: number;
  boxW: number;
  boxH: number;
  viewportW: number;
  viewportH: number;
}): DimensionPillPlacement {
  const topEdge = args.screenY - args.boxH * 0.5;
  const bottomEdge = args.screenY + args.boxH * 0.5;
  // Top controls occupy ~44px vertically; leave 48px clearance plus 28px for the pill.
  const clearAbove = topEdge >= 76;
  if (clearAbove) return 'above';
  if (args.boxH >= 56 && topEdge >= 42) return 'inside-top';
  if (bottomEdge + 34 <= args.viewportH - 28) return 'below';
  return 'inside-top';
}
