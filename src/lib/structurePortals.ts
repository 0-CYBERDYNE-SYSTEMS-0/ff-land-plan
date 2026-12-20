import type {
  ArchetypeId,
  CreateEnvironmentInput,
  Environment,
  EnvironmentParentAnchor,
  EnvironmentTreeNode,
  PlanState,
} from '@/types';
import { archetypes } from '@/creative/archetypes';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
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
  'garage-building': {
    archetype: 'garage',
    labelPrefix: 'Garage Lung Room',
    defaultUsableHeightM: 2.8,
    approxExteriorHeightM: 2.9,
  },
  'mushroom-chamber': {
    archetype: 'mushroom-house',
    labelPrefix: 'Mushroom House',
    defaultUsableHeightM: 3.0,
    approxExteriorHeightM: 3.0,
  },
  'shade-house': {
    archetype: 'shade-house',
    labelPrefix: 'Shade House',
    defaultUsableHeightM: 2.8,
    approxExteriorHeightM: 2.8,
  },
  'houseplant-cabinet': {
    archetype: 'houseplant-zone',
    labelPrefix: 'Houseplant Cabinet',
    defaultUsableHeightM: 2.0,
    approxExteriorHeightM: 1.9,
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
  sourceKind?: 'ground' | 'instance';
  instanceId?: string;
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
  candidate: Pick<StructurePortalCandidate, 'instanceId' | 'regionKey' | 'slug' | 'xM' | 'yM' | 'widthM' | 'heightM'>,
  environments: readonly Environment[] = [],
): Environment | null {
  if (!parentEnvironmentId) return null;
  const children = environments.filter(
    (env) => env.parentEnvironmentId === parentEnvironmentId && env.parentAnchor,
  );
  if (candidate.instanceId) {
    const instance = children.find((env) => env.parentAnchor?.instanceId === candidate.instanceId);
    if (instance) return instance;
  }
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
  parentEnvironment?: Environment | null,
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

  for (const inst of parentEnvironment?.instances ?? []) {
    const { slug, id: instanceId, x: xM, y: yM, widthM, depthM: heightM } = inst;
    if (!isEnterableStructureSlug(slug)) continue;
    const spec = ENTERABLE_STRUCTURE_SPECS[slug]!;
    const regionKey = `instance:${instanceId}`;
    const bounds = { regionKey, instanceId, slug, xM, yM, widthM, heightM };
    const linked = findLinkedPortalEnvironment(parentEnvironmentId ?? parentEnvironment?.id, bounds, allEnvironments);
    const minCx = Math.max(0, Math.round(xM / cellM));
    const minCz = Math.max(0, Math.round(yM / cellM));
    portals.push({
      ...bounds,
      sourceKind: 'instance',
      archetype: linked?.archetype ?? spec.archetype,
      label: linked?.label ?? `${spec.labelPrefix} (${formatMetersCompact(widthM)}×${formatMetersCompact(heightM)} m)`,
      minCx,
      minCz,
      maxCx: minCx + Math.max(1, Math.round(widthM / cellM)) - 1,
      maxCz: minCz + Math.max(1, Math.round(heightM / cellM)) - 1,
      worldCenterX: xM + widthM / 2 + offsetX,
      worldCenterZ: yM + heightM / 2 + offsetZ,
      approxHeightM: spec.approxExteriorHeightM,
      cells: [],
      linkedEnvironmentId: linked?.id ?? null,
      linkedPlantedCount: linked ? countEnvironmentPlantedCells(linked) : 0,
    });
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
  'slug' | 'xM' | 'yM' | 'widthM' | 'heightM' | 'regionKey' | 'sourceKind' | 'instanceId'
>): EnvironmentParentAnchor {
  return {
    slug: candidate.slug,
    xM: candidate.xM,
    yM: candidate.yM,
    widthM: candidate.widthM,
    heightM: candidate.heightM,
    regionKey: candidate.regionKey,
    ...(candidate.sourceKind && { sourceKind: candidate.sourceKind }),
    ...(candidate.instanceId && { instanceId: candidate.instanceId }),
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

export const MAX_ENVIRONMENT_NESTING_DEPTH = 4;

export function environmentNestingDepth(env: Environment, allEnvironments: readonly Environment[]): number {
  return resolveEnvironmentAncestry(env, allEnvironments).length;
}

export function canNestInEnvironment(env: Environment, allEnvironments: readonly Environment[]): boolean {
  return environmentNestingDepth(env, allEnvironments) < MAX_ENVIRONMENT_NESTING_DEPTH;
}

const CLIMATE_SLUGS = new Set(['hvac-unit', 'heater-unit', 'humidifier', 'dehumidifier', 'clip-fan', 'exhaust-fan']);

export function buildEnvironmentTree(environments: readonly Environment[]): EnvironmentTreeNode[] {
  const ordered = [...environments].sort((a, b) => a.id.localeCompare(b.id));
  const nodes = new Map<string, EnvironmentTreeNode>();
  for (const environment of ordered) {
    const instances = environment.instances ?? [];
    const alerts: EnvironmentTreeNode['alerts'] = [];
    const errors = auditEnvironmentGeometry(environment).filter((issue) => issue.severity === 'error');
    if (errors.length) alerts.push({ severity: 'error', label: `Layout errors: ${errors.length}` });
    if (archetypes[environment.archetype].kind === 'sealed') {
      if (!instances.some((i) => i.slug === 'grow-light')) alerts.push({ severity: 'warning', label: 'No grow lights' });
      if (!instances.some((i) => CLIMATE_SLUGS.has(i.slug))) alerts.push({ severity: 'warning', label: 'No climate equipment' });
    }
    nodes.set(environment.id, {
      environment, depth: 1, plantedCount: countEnvironmentPlantedCells(environment),
      equipmentCount: instances.length, alerts, children: [],
    });
  }

  const roots: EnvironmentTreeNode[] = [];
  for (const node of nodes.values()) {
    const parentId = node.environment.parentEnvironmentId;
    const parent = parentId ? nodes.get(parentId) : undefined;
    const chain = resolveEnvironmentAncestry(node.environment, ordered);
    // Break only the smallest ID's parent edge in each cycle.
    const cycleRoot = chain[0]?.parentEnvironmentId === node.environment.id &&
      chain.every((env) => env.id.localeCompare(node.environment.id) >= 0);
    if (parent && !cycleRoot) parent.children.push(node);
    else roots.push(node);
  }
  const queue = [...roots];
  for (const node of queue) {
    for (const child of node.children) {
      child.depth = node.depth + 1;
      queue.push(child);
    }
  }
  return roots;
}
