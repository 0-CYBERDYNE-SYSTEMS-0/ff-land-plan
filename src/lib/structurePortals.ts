import type {
  ArchetypeId,
  CreateEnvironmentInput,
  Environment,
  EnvironmentParentAnchor,
  PlanState,
} from '@/types';
import { parseKey } from '@/lib/plan';

export interface EnterableStructureSpec {
  archetype: ArchetypeId;
  labelPrefix: string;
  defaultUsableHeightM: number;
  approxExteriorHeightM: number;
}

/**
 * Outdoor/parent structure slugs that act as clickable 3D portals into a
 * proportionate child `Environment` whose interior footprint matches the
 * painted structure 1:1.
 */
export const ENTERABLE_STRUCTURE_SPECS: Readonly<Record<string, EnterableStructureSpec>> = {
  greenhouse: {
    archetype: 'greenhouse-glass',
    labelPrefix: 'Greenhouse',
    defaultUsableHeightM: 3.0,
    approxExteriorHeightM: 2.9,
  },
  polytunnel: {
    archetype: 'hoophouse',
    labelPrefix: 'Polytunnel',
    defaultUsableHeightM: 2.8,
    approxExteriorHeightM: 2.65,
  },
  'cold-frame': {
    archetype: 'cold-frame',
    labelPrefix: 'Cold Frame',
    defaultUsableHeightM: 0.65,
    approxExteriorHeightM: 0.65,
  },
  'grow-tent': {
    archetype: 'grow-tent',
    labelPrefix: 'Grow Tent',
    defaultUsableHeightM: 2.0,
    approxExteriorHeightM: 2.05,
  },
  shed: {
    archetype: 'grow-room',
    labelPrefix: 'Shed Interior',
    defaultUsableHeightM: 2.6,
    approxExteriorHeightM: 2.65,
  },
  barn: {
    archetype: 'warehouse-vertical',
    labelPrefix: 'Barn Interior',
    defaultUsableHeightM: 4.2,
    approxExteriorHeightM: 4.4,
  },
  'container-farm': {
    archetype: 'container-farm',
    labelPrefix: 'Container Farm',
    defaultUsableHeightM: 2.6,
    approxExteriorHeightM: 2.65,
  },
};

export interface StructurePortalCandidate {
  regionKey: string;
  slug: string;
  archetype: ArchetypeId;
  label: string;
  minCx: number;
  minCz: number;
  maxCx: number;
  maxCz: number;
  xM: number;
  yM: number;
  widthM: number;
  heightM: number;
  worldCenterX: number;
  worldCenterZ: number;
  approxHeightM: number;
  cells: string[];
  linkedEnvironmentId: string | null;
  linkedPlantedCount: number;
}

export function isEnterableStructureSlug(slug: string): boolean {
  return Object.prototype.hasOwnProperty.call(ENTERABLE_STRUCTURE_SPECS, slug);
}

/** Deterministic 4-connected BFS matching `src/three/structures.ts`. */
export function contiguousSlugRegions(keys: string[]): string[][] {
  const remaining = new Set(keys);
  const regions: string[][] = [];
  const sorted = [...keys].sort();
  for (const start of sorted) {
    if (!remaining.has(start)) continue;
    const region: string[] = [];
    const queue = [start];
    remaining.delete(start);
    while (queue.length > 0) {
      const key = queue.shift()!;
      region.push(key);
      const [cx, cz] = parseKey(key);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nk = `${cx + dx},${cz + dz}`;
        if (remaining.has(nk)) {
          remaining.delete(nk);
          queue.push(nk);
        }
      }
    }
    region.sort();
    regions.push(region);
  }
  return regions;
}

function rectOverlapArea(
  a: { xM: number; yM: number; widthM: number; heightM: number },
  b: { xM: number; yM: number; widthM: number; heightM: number },
): number {
  const ox = Math.min(a.xM + a.widthM, b.xM + b.widthM) - Math.max(a.xM, b.xM);
  const oy = Math.min(a.yM + a.heightM, b.yM + b.heightM) - Math.max(a.yM, b.yM);
  return ox > 1e-6 && oy > 1e-6 ? ox * oy : 0;
}

export function countEnvironmentPlantedCells(environment: Environment): number {
  let total = Object.keys(environment.plan.planting).length;
  for (const target of Object.values(environment.plan.targets ?? {})) {
    total += Object.keys(target.planting).length;
  }
  return total;
}

/**
 * Find an existing child `Environment` bound to this structure portal on
 * `parentEnvironmentId`: prefers exact `regionKey` match, then falls back to
 * same-slug overlapping anchor so moving or resizing a building preserves its
 * interior plan.
 */
export function findLinkedPortalEnvironment(
  parentEnvironmentId: string | null | undefined,
  candidate: Pick<StructurePortalCandidate, 'regionKey' | 'slug' | 'xM' | 'yM' | 'widthM' | 'heightM'>,
  environments: readonly Environment[] = [],
): Environment | null {
  if (!parentEnvironmentId) return null;
  const children = environments.filter(
    (env) => env.parentEnvironmentId === parentEnvironmentId && env.parentAnchor,
  );
  const exact = children.find((env) => env.parentAnchor?.regionKey === candidate.regionKey);
  if (exact) return exact;

  let best: Environment | null = null;
  let bestArea = 0;
  for (const env of children) {
    const anchor = env.parentAnchor;
    if (!anchor || anchor.slug !== candidate.slug) continue;
    const area = rectOverlapArea(anchor, candidate);
    if (area > bestArea || (area > 0 && area === bestArea && best && env.id < best.id)) {
      best = env;
      bestArea = area;
    }
  }
  return best;
}

function formatMetersCompact(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0$/, '');
}

/**
 * Extract all clickable enterable structure portals from `plan.ground` and
 * attach any already-linked child `Environment` metadata.
 */
export function extractStructurePortals(
  plan: PlanState,
  parentEnvironmentId?: string | null,
  allEnvironments: readonly Environment[] = [],
): StructurePortalCandidate[] {
  const bySlug = new Map<string, string[]>();
  for (const [key, slug] of Object.entries(plan.ground)) {
    if (!isEnterableStructureSlug(slug)) continue;
    const list = bySlug.get(slug);
    if (list) list.push(key);
    else bySlug.set(slug, [key]);
  }

  const portals: StructurePortalCandidate[] = [];
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const cellM = plan.cellM > 0 ? plan.cellM : 0.25;

  for (const [slug, keys] of [...bySlug.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const spec = ENTERABLE_STRUCTURE_SPECS[slug]!;
    for (const region of contiguousSlugRegions(keys)) {
      let minCx = Infinity;
      let maxCx = -Infinity;
      let minCz = Infinity;
      let maxCz = -Infinity;
      for (const key of region) {
        const [cx, cz] = parseKey(key);
        if (cx < minCx) minCx = cx;
        if (cx > maxCx) maxCx = cx;
        if (cz < minCz) minCz = cz;
        if (cz > maxCz) maxCz = cz;
      }
      const xM = Math.round(minCx * cellM * 1000) / 1000;
      const yM = Math.round(minCz * cellM * 1000) / 1000;
      const widthM = Math.round((maxCx - minCx + 1) * cellM * 1000) / 1000;
      const heightM = Math.round((maxCz - minCz + 1) * cellM * 1000) / 1000;
      const worldCenterX = xM + widthM / 2 + offsetX;
      const worldCenterZ = yM + heightM / 2 + offsetZ;
      const regionKey = `${slug}@${minCx},${minCz}`;

      const linked = findLinkedPortalEnvironment(
        parentEnvironmentId,
        { regionKey, slug, xM, yM, widthM, heightM },
        allEnvironments,
      );

      portals.push({
        regionKey,
        slug,
        archetype: linked?.archetype ?? spec.archetype,
        label: linked?.label ?? `${spec.labelPrefix} (${formatMetersCompact(widthM)}×${formatMetersCompact(heightM)} m)`,
        minCx,
        minCz,
        maxCx,
        maxCz,
        xM,
        yM,
        widthM,
        heightM,
        worldCenterX,
        worldCenterZ,
        approxHeightM: spec.approxExteriorHeightM,
        cells: region,
        linkedEnvironmentId: linked?.id ?? null,
        linkedPlantedCount: linked ? countEnvironmentPlantedCells(linked) : 0,
      });
    }
  }

  return portals;
}

export function portalDimensionsForEnvironment(widthM: number, heightM: number, cellM: number): {
  widthM: number;
  heightM: number;
} {
  const step = cellM > 0 ? cellM : 0.25;
  const minDim = Math.max(0.5, step);
  const clampSnap = (v: number) =>
    Math.min(60, Math.max(minDim, Math.round(v / step) * step));
  return {
    widthM: Math.round(clampSnap(widthM) * 1000) / 1000,
    heightM: Math.round(clampSnap(heightM) * 1000) / 1000,
  };
}

export function buildPortalAnchor(candidate: Pick<
  StructurePortalCandidate,
  'slug' | 'xM' | 'yM' | 'widthM' | 'heightM' | 'regionKey'
>): EnvironmentParentAnchor {
  return {
    slug: candidate.slug,
    xM: candidate.xM,
    yM: candidate.yM,
    widthM: candidate.widthM,
    heightM: candidate.heightM,
    regionKey: candidate.regionKey,
  };
}

/**
 * Construct a `CreateEnvironmentInput` whose interior dimensions match the
 * exterior structure's painted footprint 1:1 (minimum 0.5 m per axis).
 */
export function buildPortalEnvironmentInput(
  parent: Environment,
  candidate: StructurePortalCandidate,
): CreateEnvironmentInput {
  const spec = ENTERABLE_STRUCTURE_SPECS[candidate.slug];
  const dims = portalDimensionsForEnvironment(candidate.widthM, candidate.heightM, parent.cellM);
  const labelPrefix = spec?.labelPrefix ?? candidate.slug;
  return {
    archetype: spec?.archetype ?? candidate.archetype,
    label: `${labelPrefix} · ${formatMetersCompact(dims.widthM)}×${formatMetersCompact(dims.heightM)} m`,
    widthM: dims.widthM,
    heightM: dims.heightM,
    usableHeightM: spec?.defaultUsableHeightM,
    cellM: parent.cellM,
    parentEnvironmentId: parent.id,
    parentAnchor: buildPortalAnchor(candidate),
  };
}

/**
 * Resolve the ancestor chain `[root, ..., activeEnv]` for spatial breadcrumbs.
 * Guarded against malformed cycles in persisted records.
 */
export function resolveEnvironmentAncestry(
  activeEnvironment: Environment | null | undefined,
  allEnvironments: readonly Environment[],
): Environment[] {
  if (!activeEnvironment) return [];
  const byId = new Map<string, Environment>();
  for (const env of allEnvironments) byId.set(env.id, env);

  const chain: Environment[] = [];
  const visited = new Set<string>();
  let cursor: Environment | undefined = activeEnvironment;
  while (cursor && !visited.has(cursor.id)) {
    visited.add(cursor.id);
    chain.push(cursor);
    cursor = cursor.parentEnvironmentId ? byId.get(cursor.parentEnvironmentId) : undefined;
  }
  chain.reverse();
  return chain;
}
