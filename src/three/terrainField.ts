/**
 * Pure deterministic TerrainElevationField contract & factory for World3D.
 *
 * Bridges row-major DEM height rasters (row 0 = north -> -heightM/2,
 * col 0 = west -> -widthM/2) to Three.js world-space Y offsets, smooth
 * outward valley border decay, surface normals, and high-precision sloped
 * terrain raycasting.
 *
 * 100% Node/Vitest-safe and zero Math.random().
 */
import * as THREE from 'three';
import { sampleGridBilinear } from '@/lib/geo/hydrology';

export interface TerrainElevationField {
  isSloped: boolean;
  key: string;
  widthM: number;
  heightM: number;
  minRelM: number;
  maxRelM: number;
  exaggeration: number;
  offsetAt(wx: number, wz: number): number;
  borderOffsetAt(wx: number, wz: number): number;
  normalAt(wx: number, wz: number): [number, number, number];
  raycastTerrain(ray: THREE.Ray, baseGradeY: number): { wx: number; wz: number; wy: number } | null;
}

export interface CreateTerrainElevationFieldOptions {
  heights: Float32Array;
  width: number;
  height: number;
  widthM: number;
  heightM: number;
  baseElevationM?: number;
  exaggeration?: number;
  key?: string;
}

const FLAT_NORMAL: [number, number, number] = [0, 1, 0];
const RAY_EPS = 1e-8;
const SLOPE_EPS_M = 1e-4;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function intersectFlatPlane(
  ray: THREE.Ray,
  baseGradeY: number,
): { wx: number; wz: number; wy: number } | null {
  const dy = ray.direction.y;
  if (Math.abs(dy) < RAY_EPS) return null;
  const t = (baseGradeY - ray.origin.y) / dy;
  if (!Number.isFinite(t) || t < 0) return null;
  return {
    wx: ray.origin.x + ray.direction.x * t,
    wz: ray.origin.z + ray.direction.z * t,
    wy: baseGradeY,
  };
}

/**
 * Default flat field (0 m offset everywhere). Preserves byte-identical
 * behavior for flat and enclosed worlds and all existing unit tests.
 */
export const FLAT_TERRAIN_FIELD: TerrainElevationField = {
  isSloped: false,
  key: 'flat',
  widthM: 0,
  heightM: 0,
  minRelM: 0,
  maxRelM: 0,
  exaggeration: 1,
  offsetAt: () => 0,
  borderOffsetAt: () => 0,
  normalAt: () => FLAT_NORMAL,
  raycastTerrain: (ray, baseGradeY) => intersectFlatPlane(ray, baseGradeY),
};

/**
 * Build a deterministic `TerrainElevationField` from a row-major DEM grid.
 * Row 0 = north (`-heightM / 2`), col 0 = west (`-widthM / 2`).
 * Non-finite cells are skipped gracefully via `sampleGridBilinear`.
 */
export function createTerrainElevationField(
  options: CreateTerrainElevationFieldOptions,
): TerrainElevationField {
  const { heights, width, height, widthM, heightM } = options;
  const exaggeration = Number.isFinite(options.exaggeration) && (options.exaggeration ?? 1) > 0
    ? (options.exaggeration ?? 1)
    : 1;

  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    !Number.isFinite(widthM) ||
    !Number.isFinite(heightM) ||
    widthM <= 0 ||
    heightM <= 0 ||
    heights.length < width * height
  ) {
    return FLAT_TERRAIN_FIELD;
  }

  const total = width * height;
  let minFinite = Number.POSITIVE_INFINITY;
  let maxFinite = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < total; i++) {
    const h = heights[i]!;
    if (!Number.isFinite(h)) continue;
    if (h < minFinite) minFinite = h;
    if (h > maxFinite) maxFinite = h;
  }

  if (!Number.isFinite(minFinite) || !Number.isFinite(maxFinite)) {
    return FLAT_TERRAIN_FIELD;
  }

  const baseElevationM =
    options.baseElevationM !== undefined && Number.isFinite(options.baseElevationM)
      ? options.baseElevationM
      : minFinite;

  const minRelM = (minFinite - baseElevationM) * exaggeration;
  const maxRelM = (maxFinite - baseElevationM) * exaggeration;
  const isSloped = Math.abs(maxRelM - minRelM) > SLOPE_EPS_M;
  const halfW = widthM * 0.5;
  const halfH = heightM * 0.5;
  const decayScaleM = Math.max(24, Math.max(widthM, heightM) * 0.45);
  const key = options.key ?? `dem:${width}x${height}:${widthM.toFixed(1)}x${heightM.toFixed(1)}:${minRelM.toFixed(2)}..${maxRelM.toFixed(2)}:x${exaggeration.toFixed(2)}`;

  const offsetAt = (wx: number, wz: number): number => {
    const u = clamp((wx + halfW) / widthM, 0, 1);
    const v = clamp((wz + halfH) / heightM, 0, 1);
    const sampled = sampleGridBilinear(heights, width, height, u, v);
    if (!Number.isFinite(sampled)) return 0;
    return (sampled - baseElevationM) * exaggeration;
  };

  const borderOffsetAt = (wx: number, wz: number): number => {
    const cx = clamp(wx, -halfW, halfW);
    const cz = clamp(wz, -halfH, halfH);
    const edgeDist = Math.hypot(wx - cx, wz - cz);
    const edgeOffset = offsetAt(cx, cz);
    if (edgeDist <= 0) return edgeOffset;
    return edgeOffset * Math.exp(-edgeDist / decayScaleM);
  };

  const stepM = Math.max(0.05, Math.min(widthM / width, heightM / height) * 0.25);

  const normalAt = (wx: number, wz: number): [number, number, number] => {
    if (!isSloped) return FLAT_NORMAL;
    const x0 = clamp(wx - stepM, -halfW, halfW);
    const x1 = clamp(wx + stepM, -halfW, halfW);
    const z0 = clamp(wz - stepM, -halfH, halfH);
    const z1 = clamp(wz + stepM, -halfH, halfH);
    const dx = Math.max(RAY_EPS, x1 - x0);
    const dz = Math.max(RAY_EPS, z1 - z0);
    const dhdx = (offsetAt(x1, wz) - offsetAt(x0, wz)) / dx;
    const dhdz = (offsetAt(wx, z1) - offsetAt(wx, z0)) / dz;
    const nx = -dhdx;
    const ny = 1;
    const nz = -dhdz;
    const invLen = 1 / (Math.hypot(nx, ny, nz) || 1);
    return [nx * invLen, ny * invLen, nz * invLen];
  };

  const raycastTerrain = (
    ray: THREE.Ray,
    baseGradeY: number,
  ): { wx: number; wz: number; wy: number } | null => {
    if (!isSloped) return intersectFlatPlane(ray, baseGradeY);

    // Slab intersection against padded plot AABB so sloped hills never miss.
    const boxMinX = -halfW;
    const boxMaxX = halfW;
    const boxMinY = baseGradeY + minRelM - 0.5;
    const boxMaxY = baseGradeY + maxRelM + 0.5;
    const boxMinZ = -halfH;
    const boxMaxZ = halfH;

    let tMin = 0;
    let tMax = Number.POSITIVE_INFINITY;

    const clipAxis = (origin: number, dir: number, minB: number, maxB: number): boolean => {
      if (Math.abs(dir) < RAY_EPS) {
        return origin >= minB && origin <= maxB;
      }
      const inv = 1 / dir;
      let t1 = (minB - origin) * inv;
      let t2 = (maxB - origin) * inv;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      if (t1 > tMin) tMin = t1;
      if (t2 < tMax) tMax = t2;
      return tMin <= tMax;
    };

    if (
      !clipAxis(ray.origin.x, ray.direction.x, boxMinX, boxMaxX) ||
      !clipAxis(ray.origin.y, ray.direction.y, boxMinY, boxMaxY) ||
      !clipAxis(ray.origin.z, ray.direction.z, boxMinZ, boxMaxZ) ||
      tMax < 0
    ) {
      return null;
    }

    const dirLen = ray.direction.length();
    if (!Number.isFinite(dirLen) || dirLen < RAY_EPS) return null;

    const spanWorldM = (tMax - tMin) * dirLen;
    const minCellM = Math.min(widthM / width, heightM / height);
    const desiredStepM = Math.max(0.1, minCellM * 0.35);
    const steps = Math.max(48, Math.min(256, Math.ceil(spanWorldM / desiredStepM)));
    const dt = (tMax - tMin) / steps;

    const heightDiff = (t: number): number => {
      const wx = ray.origin.x + ray.direction.x * t;
      const wy = ray.origin.y + ray.direction.y * t;
      const wz = ray.origin.z + ray.direction.z * t;
      return wy - (baseGradeY + offsetAt(wx, wz));
    };

    let tPrev = tMin;
    let dPrev = heightDiff(tPrev);
    if (Math.abs(dPrev) < 0.002) {
      const wx = ray.origin.x + ray.direction.x * tPrev;
      const wz = ray.origin.z + ray.direction.z * tPrev;
      return { wx, wz, wy: baseGradeY + offsetAt(wx, wz) };
    }

    for (let i = 1; i <= steps; i++) {
      const tCurr = tMin + i * dt;
      const dCurr = heightDiff(tCurr);
      // Crossing from above surface into/below surface (or exact touch)
      if ((dPrev > 0 && dCurr <= 0) || (dPrev < 0 && dCurr >= 0)) {
        let lo = tPrev;
        let hi = tCurr;
        let dLo = dPrev;
        for (let iter = 0; iter < 18; iter++) {
          const mid = (lo + hi) * 0.5;
          const dMid = heightDiff(mid);
          if (Math.abs(dMid) < 0.001 || (hi - lo) * dirLen < 0.002) {
            const wx = ray.origin.x + ray.direction.x * mid;
            const wz = ray.origin.z + ray.direction.z * mid;
            return { wx, wz, wy: baseGradeY + offsetAt(wx, wz) };
          }
          if ((dLo > 0 && dMid > 0) || (dLo < 0 && dMid < 0)) {
            lo = mid;
            dLo = dMid;
          } else {
            hi = mid;
          }
        }
        const tHit = (lo + hi) * 0.5;
        const wx = ray.origin.x + ray.direction.x * tHit;
        const wz = ray.origin.z + ray.direction.z * tHit;
        return { wx, wz, wy: baseGradeY + offsetAt(wx, wz) };
      }
      tPrev = tCurr;
      dPrev = dCurr;
    }

    return null;
  };

  return {
    isSloped,
    key,
    widthM,
    heightM,
    minRelM,
    maxRelM,
    exaggeration,
    offsetAt,
    borderOffsetAt,
    normalAt,
    raycastTerrain,
  };
}
