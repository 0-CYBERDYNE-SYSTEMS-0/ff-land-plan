import type {
  Environment,
  EnvironmentAssetInstance,
  EquipmentInstanceConfig,
  VesselConfig,
  GrowingSpace,
  PlanState,
} from '@/types';
import { assetBySlug } from '@/data/assets';
import { auditEnvironmentGeometry, type EnvironmentIssue } from '@/lib/environmentPhysics';
import { growingTargetKey } from '@/lib/growingTargets';
import { canPlantAt, cellKey, parseKey, planCols, planRows } from '@/lib/plan';
import { contiguousSlugRegions, ENTERABLE_STRUCTURE_SPECS, isEnterableStructureSlug } from '@/lib/structurePortals';

export interface GridBounds {
  minCx: number;
  minCz: number;
  maxCx: number;
  maxCz: number;
}

export interface MovableStructure {
  id: string;
  kind: 'ground-region' | 'equipment-instance';
  slug: string;
  label: string;
  bounds: GridBounds;
  xM: number;
  yM: number;
  widthM: number;
  heightM: number;
  worldCenterX: number;
  worldCenterZ: number;
  elevationM: number;
  approxHeightM: number;
  cells: string[];
  regionKey?: string;
  instanceId?: string;
  enterable: boolean;
  resizable: boolean;
}

/** Non-linear ground slugs that can be selected, moved, rotated, or resized in 3D Studio mode. */
const LINEAR_OR_PATH_SLUGS = new Set([
  'fence',
  'picket-fence',
  'gate',
  'trellis',
  'irrigation-line',
  'path-gravel',
  'path-woodchip',
  'path-stone',
]);

const FIXED_DIMENSION_SLUGS = new Set([
  'rain-barrel',
  'ibc-tote',
  'water-tap',
  'beehive',
  'hay-bale',
  'crate-stack',
  'signpost',
  'scarecrow',
  'fruit-tree',
  'clip-fan',
  'dehumidifier',
  'humidifier',
  'heater-unit',
  'exhaust-fan',
  'nutrient-reservoir',
  'sensor-node',
  'co2-tank',
  'seedling-tray',
  'fish-tank',
]);

const APPROX_HEIGHT_BY_SLUG: Record<string, number> = {
  'raised-bed': 0.45,
  'inground-bed': 0.22,
  pond: 0.25,
  'compost-bin': 1.05,
  'chicken-coop': 1.8,
  'rain-barrel': 1.0,
  'ibc-tote': 1.25,
  'water-tap': 0.9,
  beehive: 1.05,
  'hay-bale': 0.55,
  'crate-stack': 0.9,
  signpost: 1.5,
  scarecrow: 1.75,
  'fruit-tree': 3.2,
  'plant-rack': 1.95,
  'grow-bench': 0.85,
  'hydro-channel': 0.55,
  'hydro-raft': 0.5,
  'grow-light': 0.25,
  'clip-fan': 0.4,
  'hvac-unit': 0.65,
  dehumidifier: 0.75,
  humidifier: 0.85,
  'heater-unit': 0.65,
  'exhaust-fan': 0.55,
  'nutrient-reservoir': 0.82,
  'sensor-node': 1.25,
  'co2-tank': 1.15,
  'fish-tank': 1.05,
  'seedling-tray': 0.35,
};

export function approxStructureHeightM(slug: string): number {
  const portal = ENTERABLE_STRUCTURE_SPECS[slug];
  if (portal) return portal.approxExteriorHeightM;
  return APPROX_HEIGHT_BY_SLUG[slug] ?? 1.1;
}

export function isMovableGroundSlug(slug: string): boolean {
  return !LINEAR_OR_PATH_SLUGS.has(slug);
}

function prettySlugLabel(slug: string): string {
  const asset = assetBySlug(slug);
  if (asset) return asset.label;
  return slug
    .split('-')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function regionBounds(cells: readonly string[]): GridBounds {
  let minCx = Infinity;
  let maxCx = -Infinity;
  let minCz = Infinity;
  let maxCz = -Infinity;
  for (const key of cells) {
    const [cx, cz] = parseKey(key);
    if (cx < minCx) minCx = cx;
    if (cx > maxCx) maxCx = cx;
    if (cz < minCz) minCz = cz;
    if (cz > maxCz) maxCz = cz;
  }
  return { minCx, minCz, maxCx, maxCz };
}

function instanceElevationM(instance: EnvironmentAssetInstance, environment: Environment): number {
  const mount = instance.mount;
  if (mount.kind === 'growing-level') {
    const space = environment.layout?.growingSpaces.find((s) => s.id === mount.growingSpaceId);
    const level = space?.levels.find((l) => l.id === mount.levelId);
    return level?.elevationM ?? 0;
  }
  if (mount.kind === 'environment') {
    if (typeof mount.elevationM === 'number' && Number.isFinite(mount.elevationM)) return mount.elevationM;
    if (instance.slug === 'clip-fan' || instance.slug === 'grow-light') return 1.2;
    if (instance.slug === 'hvac-unit') return 1.8;
  }
  return 0;
}

/**
 * Extract all selectable/movable structures in the active environment:
 * both contiguous `plan.ground` regions and saved `environment.instances`.
 */
export function extractMovableStructures(
  plan: PlanState,
  environment?: Environment | null,
): MovableStructure[] {
  const results: MovableStructure[] = [];
  const cellM = plan.cellM > 0 ? plan.cellM : 0.25;
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);

  // 1. Saved equipment instances (enclosed CEA fixtures)
  for (const inst of environment?.instances ?? []) {
    const minCx = Math.max(0, Math.round(inst.x / cellM));
    const minCz = Math.max(0, Math.round(inst.y / cellM));
    const spanX = Math.max(1, Math.round(inst.widthM / cellM));
    const spanZ = Math.max(1, Math.round(inst.depthM / cellM));
    const elev = instanceElevationM(inst, environment!);
    const space = inst.slug === 'plant-rack'
      ? environment?.layout?.growingSpaces.find(
          (s) => s.kind === 'rack' && Math.abs(s.x - inst.x) < 0.05 && Math.abs(s.y - inst.y) < 0.05,
        )
      : undefined;
    const rackHeight = space && space.levels.length > 0
      ? Math.max(...space.levels.map((l) => l.elevationM)) + 0.45
      : approxStructureHeightM(inst.slug);

    results.push({
      id: `instance:${inst.id}`,
      kind: 'equipment-instance',
      slug: inst.slug,
      label: prettySlugLabel(inst.slug),
      bounds: { minCx, minCz, maxCx: minCx + spanX - 1, maxCz: minCz + spanZ - 1 },
      xM: inst.x,
      yM: inst.y,
      widthM: inst.widthM,
      heightM: inst.depthM,
      worldCenterX: inst.x + inst.widthM / 2 + offsetX,
      worldCenterZ: inst.y + inst.depthM / 2 + offsetZ,
      elevationM: elev,
      approxHeightM: inst.slug === 'plant-rack' ? rackHeight : approxStructureHeightM(inst.slug),
      cells: [],
      instanceId: inst.id,
      enterable: isEnterableStructureSlug(inst.slug),
      resizable: !FIXED_DIMENSION_SLUGS.has(inst.slug),
    });
  }

  // 2. Non-linear ground structure regions
  const bySlug = new Map<string, string[]>();
  for (const [key, slug] of Object.entries(plan.ground)) {
    if (!isMovableGroundSlug(slug)) continue;
    const list = bySlug.get(slug);
    if (list) list.push(key);
    else bySlug.set(slug, [key]);
  }

  for (const [slug, keys] of [...bySlug.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    for (const cells of contiguousSlugRegions(keys)) {
      const bounds = regionBounds(cells);
      const xM = Math.round(bounds.minCx * cellM * 1000) / 1000;
      const yM = Math.round(bounds.minCz * cellM * 1000) / 1000;
      const widthM = Math.round((bounds.maxCx - bounds.minCx + 1) * cellM * 1000) / 1000;
      const heightM = Math.round((bounds.maxCz - bounds.minCz + 1) * cellM * 1000) / 1000;
      const regionKey = `${slug}@${bounds.minCx},${bounds.minCz}`;

      results.push({
        id: `ground:${regionKey}`,
        kind: 'ground-region',
        slug,
        label: prettySlugLabel(slug),
        bounds,
        xM,
        yM,
        widthM,
        heightM,
        worldCenterX: xM + widthM / 2 + offsetX,
        worldCenterZ: yM + heightM / 2 + offsetZ,
        elevationM: 0,
        approxHeightM: approxStructureHeightM(slug),
        cells,
        regionKey,
        enterable: isEnterableStructureSlug(slug),
        resizable: !FIXED_DIMENSION_SLUGS.has(slug),
      });
    }
  }

  return results;
}

/**
 * Shift a contiguous ground structure region (plus any crops/planting dates
 * seated on it) by `(dxCells, dyCells)`, clamped safely within the plan grid.
 */
export function moveGroundRegionInPlan(
  plan: PlanState,
  cells: readonly string[],
  dxCells: number,
  dyCells: number,
): {
  plan: PlanState;
  appliedDx: number;
  appliedDy: number;
  newCells: string[];
  bounds: GridBounds;
  changed: boolean;
} {
  if (cells.length === 0) {
    return {
      plan,
      appliedDx: 0,
      appliedDy: 0,
      newCells: [],
      bounds: { minCx: 0, minCz: 0, maxCx: 0, maxCz: 0 },
      changed: false,
    };
  }

  const cols = planCols(plan);
  const rows = planRows(plan);
  const oldBounds = regionBounds(cells);
  const appliedDx = Math.max(-oldBounds.minCx, Math.min(cols - 1 - oldBounds.maxCx, Math.round(dxCells))) || 0;
  const appliedDy = Math.max(-oldBounds.minCz, Math.min(rows - 1 - oldBounds.maxCz, Math.round(dyCells))) || 0;

  if (appliedDx === 0 && appliedDy === 0) {
    return { plan, appliedDx: 0, appliedDy: 0, newCells: [...cells], bounds: oldBounds, changed: false };
  }

  const next = structuredClone(plan);
  const carriedGround = new Map<string, string>();
  const carriedPlanting = new Map<string, number>();
  const carriedPlantedAt = new Map<string, string>();

  for (const key of cells) {
    const slug = next.ground[key];
    if (slug !== undefined) {
      carriedGround.set(key, slug);
      delete next.ground[key];
    }
    const cropId = next.planting[key];
    if (cropId !== undefined) {
      carriedPlanting.set(key, cropId);
      delete next.planting[key];
    }
    const date = next.plantedAt?.[key];
    if (date !== undefined && next.plantedAt) {
      carriedPlantedAt.set(key, date);
      delete next.plantedAt[key];
    }
  }

  const newCells: string[] = [];
  for (const key of cells) {
    const [cx, cz] = parseKey(key);
    const nk = cellKey(cx + appliedDx, cz + appliedDy);
    newCells.push(nk);
    const slug = carriedGround.get(key);
    if (slug !== undefined) next.ground[nk] = slug;
    const cropId = carriedPlanting.get(key);
    if (cropId !== undefined) next.planting[nk] = cropId;
    const date = carriedPlantedAt.get(key);
    if (date !== undefined) {
      if (!next.plantedAt) next.plantedAt = {};
      next.plantedAt[nk] = date;
    }
  }
  newCells.sort();
  if (next.plantedAt && Object.keys(next.plantedAt).length === 0) {
    delete next.plantedAt;
  }

  return {
    plan: next,
    appliedDx,
    appliedDy,
    newCells,
    bounds: {
      minCx: oldBounds.minCx + appliedDx,
      minCz: oldBounds.minCz + appliedDy,
      maxCx: oldBounds.maxCx + appliedDx,
      maxCz: oldBounds.maxCz + appliedDy,
    },
    changed: true,
  };
}

/**
 * Parametrically resize a rectangular ground structure region on the grid.
 * Preserves existing crops in cells that remain inside the new bounds.
 */
export function resizeGroundRegionInPlan(
  plan: PlanState,
  slug: string,
  oldBounds: GridBounds,
  requestedBounds: GridBounds,
): {
  plan: PlanState;
  bounds: GridBounds;
  widthM: number;
  heightM: number;
  regionKey: string;
  blockedCells: number;
  changed: boolean;
} {
  const cols = planCols(plan);
  const rows = planRows(plan);
  const minCx = Math.max(0, Math.min(cols - 1, Math.round(Math.min(requestedBounds.minCx, requestedBounds.maxCx))));
  const maxCx = Math.max(minCx, Math.min(cols - 1, Math.round(Math.max(requestedBounds.minCx, requestedBounds.maxCx))));
  const minCz = Math.max(0, Math.min(rows - 1, Math.round(Math.min(requestedBounds.minCz, requestedBounds.maxCz))));
  const maxCz = Math.max(minCz, Math.min(rows - 1, Math.round(Math.max(requestedBounds.minCz, requestedBounds.maxCz))));
  const bounds: GridBounds = { minCx, minCz, maxCx, maxCz };

  const sameBounds =
    bounds.minCx === oldBounds.minCx &&
    bounds.maxCx === oldBounds.maxCx &&
    bounds.minCz === oldBounds.minCz &&
    bounds.maxCz === oldBounds.maxCz;

  const cellM = plan.cellM > 0 ? plan.cellM : 0.25;
  const widthM = Math.round((maxCx - minCx + 1) * cellM * 1000) / 1000;
  const heightM = Math.round((maxCz - minCz + 1) * cellM * 1000) / 1000;
  const regionKey = `${slug}@${minCx},${minCz}`;

  if (sameBounds) {
    return { plan, bounds, widthM, heightM, regionKey, blockedCells: 0, changed: false };
  }

  // Reject overlapping foreign ground structures rather than silently destroying them.
  let blockedCells = 0;
  for (let x = minCx; x <= maxCx; x++) {
    for (let z = minCz; z <= maxCz; z++) {
      const k = cellKey(x, z);
      const existing = plan.ground[k];
      if (existing !== undefined && existing !== slug) {
        blockedCells += 1;
      }
    }
  }
  if (blockedCells > 0) {
    const oldW = Math.round((oldBounds.maxCx - oldBounds.minCx + 1) * cellM * 1000) / 1000;
    const oldH = Math.round((oldBounds.maxCz - oldBounds.minCz + 1) * cellM * 1000) / 1000;
    return {
      plan,
      bounds: oldBounds,
      widthM: oldW,
      heightM: oldH,
      regionKey: `${slug}@${oldBounds.minCx},${oldBounds.minCz}`,
      blockedCells,
      changed: false,
    };
  }

  const next = structuredClone(plan);

  // Clear vacated cells belonging to `slug`
  for (let x = oldBounds.minCx; x <= oldBounds.maxCx; x++) {
    for (let z = oldBounds.minCz; z <= oldBounds.maxCz; z++) {
      if (x >= minCx && x <= maxCx && z >= minCz && z <= maxCz) continue;
      const k = cellKey(x, z);
      if (next.ground[k] === slug) {
        delete next.ground[k];
        if (!canPlantAt(next, k)) {
          delete next.planting[k];
          if (next.plantedAt) delete next.plantedAt[k];
        }
      }
    }
  }

  // Fill new bounds with `slug`
  for (let x = minCx; x <= maxCx; x++) {
    for (let z = minCz; z <= maxCz; z++) {
      const k = cellKey(x, z);
      next.ground[k] = slug;
      if (!canPlantAt(next, k)) {
        delete next.planting[k];
        if (next.plantedAt) delete next.plantedAt[k];
      }
    }
  }

  if (next.plantedAt && Object.keys(next.plantedAt).length === 0) {
    delete next.plantedAt;
  }

  return { plan: next, bounds, widthM, heightM, regionKey, blockedCells: 0, changed: true };
}

/**
 * Rotate a ground structure region 90° clockwise around its bounding-box center,
 * clamping cleanly inside grid bounds and carrying any planted crops along.
 */
export function rotateGroundRegionInPlan(
  plan: PlanState,
  cells: readonly string[],
): {
  plan: PlanState;
  newCells: string[];
  bounds: GridBounds;
  changed: boolean;
} {
  if (cells.length === 0) {
    return { plan, newCells: [], bounds: { minCx: 0, minCz: 0, maxCx: 0, maxCz: 0 }, changed: false };
  }
  const cols = planCols(plan);
  const rows = planRows(plan);
  const oldBounds = regionBounds(cells);
  const oldW = oldBounds.maxCx - oldBounds.minCx + 1;
  const oldH = oldBounds.maxCz - oldBounds.minCz + 1;

  // Map each local (lx, lz) in [0..oldW-1, 0..oldH-1] -> rotated (oldH - 1 - lz, lx)
  const centerX = (oldBounds.minCx + oldBounds.maxCx) / 2;
  const centerZ = (oldBounds.minCz + oldBounds.maxCz) / 2;
  let targetOriginX = Math.round(centerX - (oldH - 1) / 2);
  let targetOriginZ = Math.round(centerZ - (oldW - 1) / 2);
  targetOriginX = Math.max(0, Math.min(cols - oldH, targetOriginX));
  targetOriginZ = Math.max(0, Math.min(rows - oldW, targetOriginZ));

  // If the rotated span cannot fit in the grid, leave untouched.
  if (oldH > cols || oldW > rows) {
    return { plan, newCells: [...cells], bounds: oldBounds, changed: false };
  }

  const next = structuredClone(plan);
  const carriedGround = new Map<string, string>();
  const carriedPlanting = new Map<string, number>();
  const carriedPlantedAt = new Map<string, string>();

  for (const key of cells) {
    if (next.ground[key] !== undefined) {
      carriedGround.set(key, next.ground[key]!);
      delete next.ground[key];
    }
    if (next.planting[key] !== undefined) {
      carriedPlanting.set(key, next.planting[key]!);
      delete next.planting[key];
    }
    if (next.plantedAt?.[key] !== undefined) {
      carriedPlantedAt.set(key, next.plantedAt[key]!);
      delete next.plantedAt[key];
    }
  }

  const newCells: string[] = [];
  for (const key of cells) {
    const [cx, cz] = parseKey(key);
    const lx = cx - oldBounds.minCx;
    const lz = cz - oldBounds.minCz;
    const nx = targetOriginX + (oldH - 1 - lz);
    const nz = targetOriginZ + lx;
    const nk = cellKey(nx, nz);
    newCells.push(nk);
    const slug = carriedGround.get(key);
    if (slug !== undefined) next.ground[nk] = slug;
    const cropId = carriedPlanting.get(key);
    if (cropId !== undefined) next.planting[nk] = cropId;
    const date = carriedPlantedAt.get(key);
    if (date !== undefined) {
      if (!next.plantedAt) next.plantedAt = {};
      next.plantedAt[nk] = date;
    }
  }

  newCells.sort();
  if (next.plantedAt && Object.keys(next.plantedAt).length === 0) {
    delete next.plantedAt;
  }

  const nextBounds = regionBounds(newCells);
  const unchanged = newCells.length === cells.length && newCells.every((k, i) => k === [...cells].sort()[i]);
  return {
    plan: unchanged ? plan : next,
    newCells,
    bounds: nextBounds,
    changed: !unchanged,
  };
}

export function deleteGroundRegionInPlan(plan: PlanState, cells: readonly string[]): PlanState {
  if (cells.length === 0) return plan;
  const next = structuredClone(plan);
  for (const key of cells) {
    delete next.ground[key];
    if (!canPlantAt(next, key)) {
      delete next.planting[key];
      if (next.plantedAt) delete next.plantedAt[key];
    }
  }
  if (next.plantedAt && Object.keys(next.plantedAt).length === 0) {
    delete next.plantedAt;
  }
  return next;
}

function spaceKindForSlug(slug: string): GrowingSpace['kind'] | null {
  if (slug === 'plant-rack') return 'rack';
  if (slug === 'grow-bench') return 'bench';
  if (slug === 'hydro-channel' || slug === 'hydro-raft') return 'hydro';
  return null;
}

/**
 * Move or resize an `EnvironmentAssetInstance` (and any coupled `GrowingSpace`,
 * level-mounted fixtures, and per-level crop targets), then run
 * `auditEnvironmentGeometry` so the 3D Studio gizmo displays live readiness.
 */
export function moveOrResizeEquipmentInstance(
  environment: Environment,
  instanceId: string,
  requestedRect: { x: number; y: number; widthM: number; depthM: number },
): {
  environment: Environment;
  issues: EnvironmentIssue[];
  changed: boolean;
} {
  const existing = (environment.instances ?? []).find((item) => item.id === instanceId);
  if (!existing) {
    return { environment, issues: auditEnvironmentGeometry(environment), changed: false };
  }

  const step = environment.cellM > 0 ? environment.cellM : 0.25;
  const snap = (v: number) => Math.round(v / step) * step;
  const widthM = Math.min(environment.widthM, Math.max(step, snap(requestedRect.widthM)));
  const depthM = Math.min(environment.heightM, Math.max(step, snap(requestedRect.depthM)));
  const x = Math.max(0, Math.min(environment.widthM - widthM, snap(requestedRect.x)));
  const y = Math.max(0, Math.min(environment.heightM - depthM, snap(requestedRect.y)));

  const same =
    Math.abs(x - existing.x) < 1e-6 &&
    Math.abs(y - existing.y) < 1e-6 &&
    Math.abs(widthM - existing.widthM) < 1e-6 &&
    Math.abs(depthM - existing.depthM) < 1e-6;
  if (same) {
    return { environment, issues: auditEnvironmentGeometry(environment), changed: false };
  }

  const next = structuredClone(environment);
  const dxM = x - existing.x;
  const dyM = y - existing.y;
  const dxCells = Math.round(dxM / step);
  const dyCells = Math.round(dyM / step);

  // Locate coupled GrowingSpace (if this instance backs a rack/bench/hydro fixture)
  const expectedKind = spaceKindForSlug(existing.slug);
  const coupledSpace = expectedKind
    ? next.layout?.growingSpaces.find(
        (space) =>
          space.kind === expectedKind &&
          Math.abs(space.x - existing.x) < 0.05 &&
          Math.abs(space.y - existing.y) < 0.05 &&
          Math.abs(space.widthM - existing.widthM) < 0.05 &&
          Math.abs(space.depthM - existing.depthM) < 0.05,
      )
    : undefined;

  for (const inst of next.instances ?? []) {
    if (inst.id === instanceId) {
      inst.x = Math.round(x * 1000) / 1000;
      inst.y = Math.round(y * 1000) / 1000;
      inst.widthM = Math.round(widthM * 1000) / 1000;
      inst.depthM = Math.round(depthM * 1000) / 1000;
    } else if (
      coupledSpace &&
      inst.mount.kind === 'growing-level' &&
      inst.mount.growingSpaceId === coupledSpace.id
    ) {
      // Shift level-mounted fixtures (e.g. tier LED bars) together with their parent rack
      inst.x = Math.round(Math.max(x, Math.min(x + widthM - inst.widthM, inst.x + dxM)) * 1000) / 1000;
      inst.y = Math.round(Math.max(y, Math.min(y + depthM - inst.depthM, inst.y + dyM)) * 1000) / 1000;
    }
  }

  if (coupledSpace) {
    coupledSpace.x = Math.round(x * 1000) / 1000;
    coupledSpace.y = Math.round(y * 1000) / 1000;
    coupledSpace.widthM = Math.round(widthM * 1000) / 1000;
    coupledSpace.depthM = Math.round(depthM * 1000) / 1000;

    // Shift & clamp target cell keys belonging to this GrowingSpace
    const cols = planCols(next.plan);
    const rows = planRows(next.plan);
    const minCx = Math.round(coupledSpace.x / step);
    const minCz = Math.round(coupledSpace.y / step);
    const maxCx = minCx + Math.max(1, Math.round(coupledSpace.widthM / step)) - 1;
    const maxCz = minCz + Math.max(1, Math.round(coupledSpace.depthM / step)) - 1;

    for (const level of coupledSpace.levels) {
      const tKey = growingTargetKey({ kind: 'growing-level', growingSpaceId: coupledSpace.id, levelId: level.id });
      const targetPlan = next.plan.targets?.[tKey];
      if (!targetPlan) continue;
      const shiftedPlanting: Record<string, number> = {};
      const shiftedPlantedAt: Record<string, string> = {};
      for (const [k, cropId] of Object.entries(targetPlan.planting)) {
        const [cx, cz] = parseKey(k);
        const nx = cx + dxCells;
        const nz = cz + dyCells;
        if (nx >= minCx && nx <= maxCx && nz >= minCz && nz <= maxCz && nx >= 0 && nx < cols && nz >= 0 && nz < rows) {
          const nk = cellKey(nx, nz);
          shiftedPlanting[nk] = cropId;
          if (targetPlan.plantedAt?.[k]) shiftedPlantedAt[nk] = targetPlan.plantedAt[k]!;
        }
      }
      targetPlan.planting = shiftedPlanting;
      if (Object.keys(shiftedPlantedAt).length > 0) targetPlan.plantedAt = shiftedPlantedAt;
      else delete targetPlan.plantedAt;
    }
  }

  return {
    environment: next,
    issues: auditEnvironmentGeometry(next),
    changed: true,
  };
}

function compactConfig<T extends EquipmentInstanceConfig | VesselConfig>(current: T | undefined, patch: Partial<T>): T | undefined {
  const next = { ...current, ...patch };
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (next[key] === undefined || next[key] === '') delete next[key];
  }
  return Object.keys(next).length ? next as T : undefined;
}

export function updateEquipmentInstanceConfigInEnv(
  env: Environment, instanceId: string, patch: Partial<EquipmentInstanceConfig>,
): Environment {
  if (!env.instances?.some((inst) => inst.id === instanceId)) return env;
  const instances = env.instances.map((inst) => {
    if (inst.id !== instanceId) return inst;
    const next = { ...inst };
    const config = compactConfig(inst.config, patch);
    if (config) next.config = config;
    else delete next.config;
    return next;
  });
  return { ...env, instances };
}

export function updateVesselConfigInPlan(plan: PlanState, vesselKey: string, patch: Partial<VesselConfig>): PlanState {
  const vesselConfigs = { ...plan.vesselConfigs };
  const config = compactConfig(vesselConfigs[vesselKey], patch);
  if (config) vesselConfigs[vesselKey] = config;
  else delete vesselConfigs[vesselKey];
  const next = { ...plan };
  if (Object.keys(vesselConfigs).length) next.vesselConfigs = vesselConfigs;
  else delete next.vesselConfigs;
  return next;
}

export function updateGrowingSpaceVesselInEnv(env: Environment, spaceId: string, patch: Partial<VesselConfig>): Environment {
  if (!env.layout?.growingSpaces.some((space) => space.id === spaceId)) return env;
  const growingSpaces = env.layout.growingSpaces.map((space) => {
    if (space.id !== spaceId) return space;
    const next = { ...space };
    const vessel = compactConfig(space.vessel, patch);
    if (vessel) next.vessel = vessel;
    else delete next.vessel;
    return next;
  });
  return { ...env, layout: { ...env.layout, growingSpaces } };
}
