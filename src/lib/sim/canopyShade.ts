import { parseKey, planCols, planRows } from '@/lib/plan';
import { contiguousSlugRegions } from '@/lib/structurePortals';
import type { PlanState } from '@/types';

export interface CanopyTree {
  id: string;
  /** Plan metres from the northwest corner, positive east and south. */
  xM: number;
  yM: number;
  radiusM: number;
  /** Crown top relative to the same elevation datum as the receiver. */
  heightM: number;
  crownDensity01: number;
}

type ElevationAt = (wx: number, wz: number) => number;
interface SolarOptions {
  latDeg?: number;
  dayOfYear?: number;
  sunElevationDeg?: number;
  /** As in crossWorldPhysics, zero is east and PI/2 is south. */
  sunAzimuthRad?: number;
  receiverHeightM?: number;
}

const rad = Math.PI / 180;
const finite = (n: number | undefined, fallback = 0) => Number.isFinite(n) ? n! : fallback;
const unit = (n: number) => Math.max(0, Math.min(1, n));

function terrain(plan: PlanState, elevationAt: ElevationAt | undefined, x: number, y: number) {
  return finite(elevationAt?.(x - plan.widthM / 2, y - plan.heightM / 2));
}

export function extractCanopyTreesFromPlan(plan: PlanState, elevationAt?: ElevationAt): CanopyTree[] {
  const cell = finite(plan.cellM);
  if (cell <= 0) return [];
  const keys = Object.keys(plan.ground).filter((key) => plan.ground[key] === 'fruit-tree' && /^\d+,\d+$/.test(key));
  return contiguousSlugRegions(keys).map((region) => {
    let left = Infinity, top = Infinity, right = 0, bottom = 0;
    for (const key of region) {
      const [x, y] = parseKey(key);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x + 1);
      bottom = Math.max(bottom, y + 1);
    }
    const xM = (left + right) * cell / 2;
    const yM = (top + bottom) * cell / 2;
    const radiusM = Math.max(1, Math.max(right - left, bottom - top) * cell / 2);
    return {
      id: `fruit-tree@${left},${top}`, xM, yM, radiusM, crownDensity01: 0.8,
      heightM: terrain(plan, elevationAt, xM, yM) + 1 + 2 * radiusM,
    };
  });
}

// Solar unit vector in east, south and vertical components.
function sun(opts: SolarOptions, hourAngle: number) {
  const lat = Math.max(-90, Math.min(90, finite(opts.latDeg, 45))) * rad;
  const day = Math.max(1, Math.min(366, finite(opts.dayOfYear, 172)));
  const dec = 23.44 * rad * Math.sin(2 * Math.PI * (day - 81) / 365);
  const east = -Math.cos(dec) * Math.sin(hourAngle);
  const south = Math.sin(lat) * Math.cos(dec) * Math.cos(hourAngle) - Math.cos(lat) * Math.sin(dec);
  const up = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(hourAngle);
  return { sunElevationDeg: Math.atan2(up, Math.hypot(east, south)) / rad, sunAzimuthRad: Math.atan2(south, east) };
}

export function computeUnderstoryShadeAt(
  xM: number, yM: number, trees: readonly CanopyTree[], opts: SolarOptions = {},
) {
  const noon = opts.sunElevationDeg == null || opts.sunAzimuthRad == null ? sun(opts, 0) : undefined;
  const elevation = Math.min(90, finite(opts.sunElevationDeg, noon?.sunElevationDeg)) * rad;
  const azimuth = finite(opts.sunAzimuthRad, noon?.sunAzimuthRad);
  const dx = Math.cos(azimuth) * Math.cos(elevation);
  const dy = Math.sin(azimuth) * Math.cos(elevation);
  const dz = Math.sin(elevation);
  let light = 1;
  const shadingTreeIds: string[] = [];
  for (const tree of trees) {
    const radius = tree.radiusM;
    const height = tree.heightM - finite(opts.receiverHeightM);
    if (!(radius > 0 && height > 0) || !Number.isFinite(radius + height)) continue;
    const x = tree.xM - xM;
    const y = tree.yM - yM;
    if (!Number.isFinite(x + y)) continue;
    // Intersect the sun ray with a spherical crown. The normalized chord
    // tapers at the silhouette. Overlapping layers transmit multiplicatively.
    const z = height - radius;
    const along = Math.max(0, x * dx + y * dy + z * dz);
    const miss = Math.hypot(x - along * dx, y - along * dy, z - along * dz) / radius;
    const direct = elevation > 0 ? Math.sqrt(unit(1 - miss * miss)) : 0;
    const diffuse = unit(1 - Math.hypot(x, y) / radius);
    const blocked = unit(finite(tree.crownDensity01)) * (0.8 * direct + 0.2 * diffuse);
    if (blocked <= 0) continue;
    light *= 1 - blocked;
    shadingTreeIds.push(tree.id);
  }
  const shadeFraction01 = 1 - light;
  return { shadeFraction01, effectiveDliFactor: light, etFactor: 1 - 0.65 * shadeFraction01, shadingTreeIds };
}

export function computeOrchardShadeGrid(
  plan: PlanState, opts: { latDeg?: number; dayOfYear?: number; elevationAt?: ElevationAt } = {},
): Record<string, { shadeFraction01: number; effectiveDliFactor: number }> {
  const grid: Record<string, { shadeFraction01: number; effectiveDliFactor: number }> = {};
  const cols = planCols(plan);
  const rows = planRows(plan);
  if (!Number.isSafeInteger(cols * rows) || cols <= 0 || rows <= 0) return grid;
  const trees = extractCanopyTreesFromPlan(plan, opts.elevationAt);
  // 09:00, noon and 15:00 solar time, weighted by horizontal irradiance.
  const samples = [-45, 0, 45].map((angle) => sun(opts, angle * rad))
    .filter((sample) => sample.sunElevationDeg > 0)
    .map((sample) => ({ ...sample, weight: Math.sin(sample.sunElevationDeg * rad) }));
  const total = samples.reduce((sum, sample) => sum + sample.weight, 0);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const xM = (x + 0.5) * plan.cellM;
      const yM = (y + 0.5) * plan.cellM;
      const receiverHeightM = terrain(plan, opts.elevationAt, xM, yM);
      let shade = 0;
      for (const sample of samples) {
        shade += sample.weight * computeUnderstoryShadeAt(xM, yM, trees, { ...sample, receiverHeightM }).shadeFraction01;
      }
      const shadeFraction01 = total ? unit(shade / total) : 0;
      grid[`${x},${y}`] = { shadeFraction01, effectiveDliFactor: 1 - shadeFraction01 };
    }
  }
  return grid;
}
