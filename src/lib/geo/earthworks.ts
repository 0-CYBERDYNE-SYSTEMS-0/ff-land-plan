// Pure deterministic non-destructive earthwork engine on top of base DEM heights.
// Row-major Float32Array (row 0 = north, col 0 = west), scene-local meters
// relative to plot center (+x east, +z south). Zero Math.random(), zero three imports.

import { computeHydrology, sampleGridBilinear, type HydrologyResult } from './hydrology';
import type {
  DetectedTreeCluster,
  EarthworkPlanState,
  EarthworkStroke,
} from './landTypes';
import type { StoredTerrain } from './terrainStore';

export interface AppliedEarthworks {
  effectiveHeights: Float32Array;
  deltaM: Float32Array;
  cutVolumeM3: number;
  fillVolumeM3: number;
  netVolumeM3: number;
  affectedAreaM2: number;
  maxCutM: number;
  maxFillM: number;
  plantedTrees: DetectedTreeCluster[];
  clearedZones: Array<{ xM: number; zM: number; radiusM: number }>;
}

export interface EffectiveTerrainState extends AppliedEarthworks {
  hydrology: HydrologyResult;
  baselineHydrology: HydrologyResult;
  deltaMaxPondingM: number;
  deltaMaxFlowAreaM2: number;
  deltaMaxSlopeDeg: number;
}

const AFFECTED_EPS_M = 1e-4;
const CLEAR_TREE_OVERLAP_FACTOR = 0.35;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function cellCenterXM(col: number, widthM: number, xStepM: number): number {
  return -widthM * 0.5 + (col + 0.5) * xStepM;
}

function cellCenterZM(row: number, heightM: number, yStepM: number): number {
  return -heightM * 0.5 + (row + 0.5) * yStepM;
}

function distToSegmentSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-12) {
    const ex = px - ax;
    const ez = pz - az;
    return ex * ex + ez * ez;
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1);
  const projX = ax + t * dx;
  const projZ = az + t * dz;
  const ex = px - projX;
  const ez = pz - projZ;
  return ex * ex + ez * ez;
}

function distToPolyline(px: number, pz: number, points: ReadonlyArray<[number, number]>): number {
  if (points.length === 0) return Number.POSITIVE_INFINITY;
  if (points.length === 1) {
    const [ax, az] = points[0]!;
    return Math.hypot(px - ax, pz - az);
  }
  let bestSq = Number.POSITIVE_INFINITY;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const dSq = distToSegmentSq(px, pz, ax, az, bx, bz);
    if (dSq < bestSq) bestSq = dSq;
  }
  return Math.sqrt(bestSq);
}

function polylineSamples(
  points: ReadonlyArray<[number, number]>,
  spacingM: number,
): Array<[number, number]> {
  if (points.length === 0) return [];
  if (points.length === 1) return [[points[0]![0], points[0]![1]]];
  const step = Math.max(0.5, spacingM);
  const out: Array<[number, number]> = [[points[0]![0], points[0]![1]]];
  let carry = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!;
    const [bx, bz] = points[i + 1]!;
    const segLen = Math.hypot(bx - ax, bz - az);
    if (segLen <= 1e-6) continue;
    let dist = step - carry;
    while (dist <= segLen) {
      const t = dist / segLen;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t]);
      dist += step;
    }
    carry = segLen - (dist - step);
  }
  return out;
}

function raisedCosineFalloff(d: number, radiusM: number): number {
  if (d >= radiusM || radiusM <= 1e-6) return 0;
  const t = clamp(d / radiusM, 0, 1);
  return 0.5 * (1 + Math.cos(Math.PI * t));
}

function resolvePadTargetElevation(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  xStepM: number,
  yStepM: number,
  stroke: EarthworkStroke,
): number | null {
  if (stroke.targetElevationM !== undefined && Number.isFinite(stroke.targetElevationM)) {
    return stroke.targetElevationM;
  }
  // Prefer centroid of stroke points sampled bilinearly, then mean inside radius.
  let cx = 0;
  let cz = 0;
  for (const [px, pz] of stroke.points) {
    cx += px;
    cz += pz;
  }
  cx /= stroke.points.length;
  cz /= stroke.points.length;
  const u = (cx + widthM * 0.5) / widthM;
  const v = (cz + heightM * 0.5) / heightM;
  const sampled = sampleGridBilinear(heights, width, height, u, v);
  if (Number.isFinite(sampled)) return sampled;

  let sum = 0;
  let count = 0;
  const radius = Math.max(0.5, stroke.radiusM);
  for (let y = 0; y < height; y++) {
    const zM = cellCenterZM(y, heightM, yStepM);
    for (let x = 0; x < width; x++) {
      const zVal = heights[y * width + x]!;
      if (!Number.isFinite(zVal)) continue;
      const xM = cellCenterXM(x, widthM, xStepM);
      if (distToPolyline(xM, zM, stroke.points) <= radius) {
        sum += zVal;
        count += 1;
      }
    }
  }
  return count > 0 ? sum / count : null;
}

export function emptyEarthworks(): EarthworkPlanState {
  return {
    version: 1,
    strokes: [],
    redoStack: [],
    updatedAt: new Date().toISOString(),
  };
}

export function pushEarthworkStroke(
  state: EarthworkPlanState,
  stroke: EarthworkStroke,
): EarthworkPlanState {
  return {
    version: 1,
    strokes: [...state.strokes, stroke],
    redoStack: [],
    updatedAt: new Date().toISOString(),
  };
}

export function undoEarthwork(state: EarthworkPlanState): EarthworkPlanState {
  if (state.strokes.length === 0) return state;
  const strokes = state.strokes.slice(0, -1);
  const popped = state.strokes[state.strokes.length - 1]!;
  return {
    version: 1,
    strokes,
    redoStack: [...state.redoStack, popped],
    updatedAt: new Date().toISOString(),
  };
}

export function redoEarthwork(state: EarthworkPlanState): EarthworkPlanState {
  if (state.redoStack.length === 0) return state;
  const redoStack = state.redoStack.slice(0, -1);
  const restored = state.redoStack[state.redoStack.length - 1]!;
  return {
    version: 1,
    strokes: [...state.strokes, restored],
    redoStack,
    updatedAt: new Date().toISOString(),
  };
}

export function applyEarthworks(
  baseHeights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  strokes: readonly EarthworkStroke[],
): AppliedEarthworks {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`Invalid earthworks grid dimensions: ${width}x${height}`);
  }
  const n = width * height;
  if (baseHeights.length < n) {
    throw new RangeError(`baseHeights length ${baseHeights.length} < ${n}`);
  }
  if (!Number.isFinite(widthM) || !Number.isFinite(heightM) || widthM <= 0 || heightM <= 0) {
    throw new RangeError(`Invalid earthworks footprint: ${widthM}x${heightM} m`);
  }

  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const cellAreaM2 = xStepM * yStepM;
  const effectiveHeights = new Float32Array(baseHeights.subarray(0, n));
  let plantedTrees: DetectedTreeCluster[] = [];
  const clearedZones: Array<{ xM: number; zM: number; radiusM: number }> = [];

  for (const stroke of strokes) {
    if (!stroke.points || stroke.points.length === 0) continue;
    const radiusM = Math.max(0.5, Number.isFinite(stroke.radiusM) ? stroke.radiusM : 2);

    if (stroke.tool === 'plant-trees') {
      const spacingM = Math.max(3.5, radiusM);
      const pts = polylineSamples(stroke.points, spacingM);
      for (let idx = 0; idx < pts.length; idx++) {
        const [xM, zM] = pts[idx]!;
        const seed = hashString(`${stroke.id}:${idx}`);
        const jitterA = (seed & 0xff) / 255;
        const jitterB = ((seed >> 8) & 0xff) / 255;
        const treeRadius = clamp(radiusM * (0.48 + jitterA * 0.22), 1.8, 6.5);
        plantedTrees.push({
          id: `planted-${stroke.id}-${idx}`,
          xM,
          zM,
          radiusM: treeRadius,
          heightM: clamp(5.5 + jitterB * 6.0, 4.0, 14.0),
          canopyDensity: 0.72 + jitterA * 0.2,
          kind: 'mixed',
          source: 'earthwork-planted',
        });
      }
      continue;
    }

    if (stroke.tool === 'clear-trees') {
      const pts = polylineSamples(stroke.points, Math.max(0.5, radiusM * 0.5));
      for (const [xM, zM] of pts) {
        clearedZones.push({ xM, zM, radiusM });
      }
      // Also remove previously planted trees that fall under this clear stroke.
      plantedTrees = plantedTrees.filter(
        (tree) => !pts.some(([cx, cz]) => Math.hypot(tree.xM - cx, tree.zM - cz) <= radiusM + tree.radiusM * CLEAR_TREE_OVERLAP_FACTOR),
      );
      continue;
    }

    const mag = Number.isFinite(stroke.depthOrHeightM) ? Math.max(0, stroke.depthOrHeightM) : 0;

    if (stroke.tool === 'swale' || stroke.tool === 'pond') {
      if (mag <= 0) continue;
      for (let y = 0; y < height; y++) {
        const zM = cellCenterZM(y, heightM, yStepM);
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const h = effectiveHeights[i]!;
          if (!Number.isFinite(h)) continue;
          const xM = cellCenterXM(x, widthM, xStepM);
          const d = distToPolyline(xM, zM, stroke.points);
          if (d >= radiusM) continue;
          effectiveHeights[i] = h - mag * raisedCosineFalloff(d, radiusM);
        }
      }
    } else if (stroke.tool === 'berm') {
      if (mag <= 0) continue;
      for (let y = 0; y < height; y++) {
        const zM = cellCenterZM(y, heightM, yStepM);
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const h = effectiveHeights[i]!;
          if (!Number.isFinite(h)) continue;
          const xM = cellCenterXM(x, widthM, xStepM);
          const d = distToPolyline(xM, zM, stroke.points);
          if (d >= radiusM) continue;
          effectiveHeights[i] = h + mag * raisedCosineFalloff(d, radiusM);
        }
      }
    } else if (stroke.tool === 'pad') {
      const targetElev = resolvePadTargetElevation(
        effectiveHeights,
        width,
        height,
        widthM,
        heightM,
        xStepM,
        yStepM,
        stroke,
      );
      if (targetElev === null) continue;
      const flatR = radiusM * 0.72;
      const outerR = radiusM * 1.25;
      const batterW = Math.max(1e-6, outerR - flatR);
      for (let y = 0; y < height; y++) {
        const zM = cellCenterZM(y, heightM, yStepM);
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const h = effectiveHeights[i]!;
          if (!Number.isFinite(h)) continue;
          const xM = cellCenterXM(x, widthM, xStepM);
          const d = distToPolyline(xM, zM, stroke.points);
          if (d >= outerR) continue;
          const w = d <= flatR ? 1 : 0.5 * (1 + Math.cos(Math.PI * ((d - flatR) / batterW)));
          effectiveHeights[i] = h * (1 - w) + targetElev * w;
        }
      }
    } else if (stroke.tool === 'smooth') {
      const prev = new Float32Array(effectiveHeights);
      const minStep = Math.min(xStepM, yStepM);
      const sigmaCells = clamp((radiusM / minStep) * 0.35, 1, 3);
      const kRadius = Math.max(1, Math.min(4, Math.ceil(sigmaCells * 2)));
      const invTwoSigSq = 1 / (2 * sigmaCells * sigmaCells);
      const strength = clamp(mag > 0 ? mag : 0.8, 0.1, 1);
      for (let y = 0; y < height; y++) {
        const zM = cellCenterZM(y, heightM, yStepM);
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const h = prev[i]!;
          if (!Number.isFinite(h)) continue;
          const xM = cellCenterXM(x, widthM, xStepM);
          const d = distToPolyline(xM, zM, stroke.points);
          if (d >= radiusM) continue;
          const blend = raisedCosineFalloff(d, radiusM) * strength;
          let sum = 0;
          let wSum = 0;
          const yMin = Math.max(0, y - kRadius);
          const yMax = Math.min(height - 1, y + kRadius);
          const xMin = Math.max(0, x - kRadius);
          const xMax = Math.min(width - 1, x + kRadius);
          for (let ny = yMin; ny <= yMax; ny++) {
            for (let nx = xMin; nx <= xMax; nx++) {
              const nv = prev[ny * width + nx]!;
              if (!Number.isFinite(nv)) continue;
              const dx = nx - x;
              const dy = ny - y;
              const gw = Math.exp(-(dx * dx + dy * dy) * invTwoSigSq);
              sum += nv * gw;
              wSum += gw;
            }
          }
          if (wSum > 0) {
            effectiveHeights[i] = h * (1 - blend) + (sum / wSum) * blend;
          }
        }
      }
    }
  }

  const deltaM = new Float32Array(n);
  let cutVolumeM3 = 0;
  let fillVolumeM3 = 0;
  let affectedAreaM2 = 0;
  let maxCutM = 0;
  let maxFillM = 0;

  for (let i = 0; i < n; i++) {
    const b = baseHeights[i]!;
    const e = effectiveHeights[i]!;
    if (!Number.isFinite(b) || !Number.isFinite(e)) {
      deltaM[i] = Number.NaN;
      continue;
    }
    const d = e - b;
    deltaM[i] = d;
    if (d < 0) {
      const cut = -d;
      cutVolumeM3 += cut * cellAreaM2;
      if (cut > maxCutM) maxCutM = cut;
    } else if (d > 0) {
      fillVolumeM3 += d * cellAreaM2;
      if (d > maxFillM) maxFillM = d;
    }
    if (Math.abs(d) > AFFECTED_EPS_M) {
      affectedAreaM2 += cellAreaM2;
    }
  }

  return {
    effectiveHeights,
    deltaM,
    cutVolumeM3,
    fillVolumeM3,
    netVolumeM3: fillVolumeM3 - cutVolumeM3,
    affectedAreaM2,
    maxCutM,
    maxFillM,
    plantedTrees,
    clearedZones,
  };
}

/** Combine detected base trees (minus cleared zones) with earthwork-planted trees. */
export function filterEffectiveTrees(
  baseTrees: readonly DetectedTreeCluster[],
  applied: Pick<AppliedEarthworks, 'plantedTrees' | 'clearedZones'>,
): DetectedTreeCluster[] {
  const kept = baseTrees.filter(
    (tree) =>
      !applied.clearedZones.some(
        (zone) => Math.hypot(tree.xM - zone.xM, tree.zM - zone.zM) <= zone.radiusM + tree.radiusM * CLEAR_TREE_OVERLAP_FACTOR,
      ),
  );
  return [...kept, ...applied.plantedTrees];
}

function sampleElevationAtXMZM(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  xM: number,
  zM: number,
): number {
  const u = (xM + widthM * 0.5) / widthM;
  const v = (zM + heightM * 0.5) / heightM;
  return sampleGridBilinear(heights, width, height, u, v);
}

function sampleGradient(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  xM: number,
  zM: number,
): [number, number] {
  const h = Math.max(widthM / width, heightM / height) * 0.75;
  const zp = sampleElevationAtXMZM(heights, width, height, widthM, heightM, xM + h, zM);
  const zm = sampleElevationAtXMZM(heights, width, height, widthM, heightM, xM - h, zM);
  const wp = sampleElevationAtXMZM(heights, width, height, widthM, heightM, xM, zM + h);
  const wm = sampleElevationAtXMZM(heights, width, height, widthM, heightM, xM, zM - h);
  const gx = Number.isFinite(zp) && Number.isFinite(zm) ? (zp - zm) / (2 * h) : 0;
  const gz = Number.isFinite(wp) && Number.isFinite(wm) ? (wp - wm) / (2 * h) : 0;
  return [gx, gz];
}

/**
 * Trace a smooth level contour swale perpendicular to local slope gradient
 * across the hillside from `(startXM, startZM)`.
 */
export function draftContourSwale(
  baseHeights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  startXM: number,
  startZM: number,
  lengthM = Math.min(widthM * 0.45, 40),
  depthM = 0.45,
  radiusM = 2.0,
): EarthworkStroke {
  const margin = Math.min(Math.min(widthM, heightM) * 0.25, radiusM * 0.75);
  const minX = -widthM * 0.5 + margin;
  const maxX = widthM * 0.5 - margin;
  const minZ = -heightM * 0.5 + margin;
  const maxZ = heightM * 0.5 - margin;

  const sx = clamp(startXM, minX, maxX);
  const sz = clamp(startZM, minZ, maxZ);
  const targetElev = sampleElevationAtXMZM(baseHeights, width, height, widthM, heightM, sx, sz);
  const totalLen = Math.max(4, lengthM);
  const halfLen = totalLen * 0.5;
  const stepM = clamp(totalLen / 16, 0.75, 2.5);
  const maxSteps = Math.max(2, Math.ceil(halfLen / stepM));

  const trace = (sign: 1 | -1): Array<[number, number]> => {
    const pts: Array<[number, number]> = [];
    let x = sx;
    let z = sz;
    let prevTx = 1;
    let prevTz = 0;
    for (let s = 0; s < maxSteps; s++) {
      const [gx, gz] = sampleGradient(baseHeights, width, height, widthM, heightM, x, z);
      const gMag = Math.hypot(gx, gz);
      let tx: number;
      let tz: number;
      if (gMag < 1e-5) {
        tx = prevTx;
        tz = prevTz;
      } else {
        tx = -gz / gMag;
        tz = gx / gMag;
        if (s > 0 && tx * prevTx + tz * prevTz < 0) {
          tx = -tx;
          tz = -tz;
        }
      }
      prevTx = tx;
      prevTz = tz;

      let nx = x + sign * tx * stepM;
      let nz = z + sign * tz * stepM;
      if (nx < minX || nx > maxX || nz < minZ || nz > maxZ) break;

      // Single Newton step along local gradient to hug the exact starting elevation.
      if (Number.isFinite(targetElev)) {
        const [ngx, ngz] = sampleGradient(baseHeights, width, height, widthM, heightM, nx, nz);
        const ngMagSq = ngx * ngx + ngz * ngz;
        const currElev = sampleElevationAtXMZM(baseHeights, width, height, widthM, heightM, nx, nz);
        if (Number.isFinite(currElev) && ngMagSq > 1e-6) {
          const err = currElev - targetElev;
          const corr = clamp(err / ngMagSq, -stepM * 0.65, stepM * 0.65);
          const cx = clamp(nx - ngx * corr, minX, maxX);
          const cz = clamp(nz - ngz * corr, minZ, maxZ);
          nx = cx;
          nz = cz;
        }
      }

      pts.push([nx, nz]);
      x = nx;
      z = nz;
    }
    return pts;
  };

  const back = trace(-1).reverse();
  const fwd = trace(1);
  const points: Array<[number, number]> = [...back, [sx, sz], ...fwd];

  return {
    id: `contour-swale-${Math.round(sx * 10)}_${Math.round(sz * 10)}_${Math.round(totalLen)}`,
    tool: 'swale',
    points,
    radiusM: Math.max(0.5, radiusM),
    depthOrHeightM: Math.max(0.1, depthM),
    createdAt: new Date().toISOString(),
    label: 'Contour Swale',
  };
}

export function computeEffectiveTerrainState(
  terrain: StoredTerrain,
  strokes: readonly EarthworkStroke[],
  restrictionDepthCm?: number | null,
): EffectiveTerrainState {
  const applied = applyEarthworks(
    terrain.heights,
    terrain.width,
    terrain.height,
    terrain.georef.widthM,
    terrain.georef.heightM,
    strokes,
  );
  const hydrology = strokes.length === 0 && restrictionDepthCm === undefined
    ? terrain.hydrology
    : computeHydrology(
        applied.effectiveHeights,
        terrain.width,
        terrain.height,
        terrain.georef.xStepM,
        terrain.georef.yStepM,
        { restrictionDepthCm },
      );
  const baselineHydrology = terrain.hydrology;
  return {
    ...applied,
    hydrology,
    baselineHydrology,
    deltaMaxPondingM: hydrology.maxPondingM - baselineHydrology.maxPondingM,
    deltaMaxFlowAreaM2: hydrology.maxFlowAreaM2 - baselineHydrology.maxFlowAreaM2,
    deltaMaxSlopeDeg: hydrology.maxSlopeDeg - baselineHydrology.maxSlopeDeg,
  };
}
