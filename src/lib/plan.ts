// Plot plan model + intelligence. Sparse string-keyed cell maps ("x,y") keep
// empty plans free and big plans cheap. Plant counts use per-crop summed area
// (regions are invisible to the math); companion checks compare crop-pair cell
// sets within a 1 m radius.

import type { Crop, GardenAsset, PlanState, PlanSurface } from '@/types';
import { assetBySlug } from '@/data/assets';
// Catalog import is intentional and pure data: companionSetsFor has a fixed
// two-argument signature, so slug->id resolution mirrors findPairings using the
// shipped catalog (custom crops carry no companion metadata by definition).
import { cropLibrary } from '@/data/crops';

export const CELL_M = 0.25;
export const CELL_AREA_M2 = CELL_M * CELL_M;
export const MAX_DIM_M = 60;
export const MAX_OUTDOOR_DIM_M = 400;
export const MAX_ENCLOSED_DIM_M = 100;

export function maxDimForSurface(surface?: PlanSurface | null): number {
  return !surface || surface === 'outdoor' ? MAX_OUTDOOR_DIM_M : MAX_ENCLOSED_DIM_M;
}

/**
 * Recommended cell size (m) keeping outdoor parcel grids at or below 240×240
 * cells for smooth 2D/3D frame rates across up to 400×400 m (~40 acre) plots.
 */
export function recommendedCellM(
  widthM: number,
  heightM: number,
  surface?: PlanSurface | null,
): number {
  if (surface && surface !== 'outdoor') return CELL_M;
  const maxDim = Math.max(widthM, heightM);
  if (maxDim <= 60) return 0.25;
  if (maxDim <= 120) return 0.5;
  if (maxDim <= 240) return 1.0;
  return 2.0;
}

export const cellKey = (x: number, y: number) => `${x},${y}`;
export const parseKey = (key: string): [number, number] => {
  const i = key.indexOf(',');
  return [Number(key.slice(0, i)), Number(key.slice(i + 1))];
};

export const planCols = (plan: PlanState) => Math.round(plan.widthM / plan.cellM);
export const planRows = (plan: PlanState) => Math.round(plan.heightM / plan.cellM);

export function createDefaultPlan(farmId: number): PlanState {
  return {
    farmId,
    widthM: 20,
    heightM: 12,
    cellM: CELL_M,
    allowOutsideBeds: true,
    planting: {},
    ground: {},
    updatedAt: new Date().toISOString(),
  };
}

export function canPlantAt(plan: PlanState, key: string): boolean {
  const slug = plan.ground[key];
  if (slug) {
    const asset = assetBySlug(slug);
    return asset ? asset.plantable : false;
  }
  return plan.allowOutsideBeds;
}

// Drop cells that fall outside new dimensions (after a resize).
export function clampPlan(plan: PlanState): PlanState {
  const cols = planCols(plan);
  const rows = planRows(plan);
  const inBounds = (key: string) => {
    const [x, y] = parseKey(key);
    return x >= 0 && y >= 0 && x < cols && y < rows;
  };
  const planting: Record<string, number> = {};
  const ground: Record<string, string> = {};
  for (const k of Object.keys(plan.planting)) if (inBounds(k)) planting[k] = plan.planting[k];
  for (const k of Object.keys(plan.ground)) if (inBounds(k)) ground[k] = plan.ground[k];
  return { ...plan, planting, ground };
}

// --- Stats -------------------------------------------------------------------

export interface CropStat {
  crop: Crop;
  cells: number;
  areaM2: number;
  plants: number;
  yieldKg: number;
  waterLDay: number;
}

export interface PlanStats {
  perCrop: CropStat[];
  plantedAreaM2: number;
  bedAreaM2: number;
  infrastructureAreaM2: number;
  totalYieldKg: number;
  totalWaterLDay: number;
  families: string[];
}

const DEFAULT_SPACING_CM = 30;

export interface PlantingAreaPart {
  cells: number;
  cellM: number;
  /** Targets with distinct growing systems are floored independently. */
  system?: string;
}

/** Single plant-count seam. Equivalent targets aggregate before spacing is floored. */
export function effectivePlantingArea(crop: Crop, cells: number, tiers?: number): number;
export function effectivePlantingArea(crop: Crop, areas: PlantingAreaPart[], tiers?: number): number;
export function effectivePlantingArea(crop: Crop, input: number | PlantingAreaPart[], tiers = 1): number {
  const spacing = (crop.spacingCm ?? DEFAULT_SPACING_CM) / 100;
  const rowSpacing = (crop.rowSpacingCm ?? crop.spacingCm ?? DEFAULT_SPACING_CM) / 100;
  const spacingArea = spacing * rowSpacing;
  if (typeof input === 'number') {
    // Legacy uniform-rack adapter: tiers are included before the single floor.
    return Math.floor((input * CELL_AREA_M2 * tiers) / spacingArea);
  }
  const areasBySystem = new Map<string, number>();
  for (const area of input) {
    const system = area.system ?? 'default';
    areasBySystem.set(system, (areasBySystem.get(system) ?? 0) + area.cells * area.cellM * area.cellM);
  }
  let plants = 0;
  for (const areaM2 of areasBySystem.values()) plants += Math.floor((areaM2 * tiers) / spacingArea);
  return plants;
}

/** @deprecated Use effectivePlantingArea so level groups and tiers share one floor. */
export function plantsForArea(crop: Crop, cells: number): number {
  return effectivePlantingArea(crop, cells);
}

export function computeStats(plan: PlanState, crops: Crop[]): PlanStats {
  const byId = new Map(crops.map((c) => [c.id, c]));
  // Historic seed data wrote a few out-of-grid keys (OPS-002's 153% coverage);
  // stats only ever count cells the canvas can actually show.
  const cols = planCols(plan);
  const rows = planRows(plan);
  const cellAreaM2 = plan.cellM > 0 ? plan.cellM * plan.cellM : CELL_AREA_M2;
  const inBounds = (key: string) => {
    const [x, y] = parseKey(key);
    return x >= 0 && y >= 0 && x < cols && y < rows;
  };
  let plantedCells = 0;
  const cellCounts = new Map<number, number>();
  for (const key of Object.keys(plan.planting)) {
    if (!inBounds(key)) continue;
    plantedCells += 1;
    const id = plan.planting[key];
    cellCounts.set(id, (cellCounts.get(id) ?? 0) + 1);
  }

  const perCrop: CropStat[] = [];
  for (const [id, cells] of cellCounts) {
    const crop = byId.get(id);
    if (!crop) continue;
    const areaM2 = cells * cellAreaM2;
    const plants = effectivePlantingArea(crop, [{ cells, cellM: plan.cellM }]);
    perCrop.push({
      crop,
      cells,
      areaM2,
      plants,
      yieldKg: plants * (crop.yieldKgPerPlant ?? 0),
      waterLDay: areaM2 * crop.waterNeedMmDay, // 1 mm over 1 m² = 1 L
    });
  }
  perCrop.sort((a, b) => b.cells - a.cells);

  let bedAreaM2 = 0;
  let infrastructureAreaM2 = 0;
  for (const key of Object.keys(plan.ground)) {
    if (!inBounds(key)) continue;
    const asset = assetBySlug(plan.ground[key]);
    if (!asset) continue;
    if (asset.plantable) bedAreaM2 += cellAreaM2;
    else infrastructureAreaM2 += cellAreaM2;
  }

  const families = [...new Set(perCrop.map((s) => s.crop.family).filter((f): f is string => !!f))];

  return {
    perCrop,
    plantedAreaM2: plantedCells * cellAreaM2,
    bedAreaM2,
    infrastructureAreaM2,
    totalYieldKg: perCrop.reduce((s, c) => s + c.yieldKg, 0),
    totalWaterLDay: perCrop.reduce((s, c) => s + c.waterLDay, 0),
    families,
  };
}

// --- Companion / antagonist adjacency ----------------------------------------

export interface PlanPairing {
  a: Crop;
  b: Crop;
  kind: 'antagonist' | 'companion';
  cells: string[]; // offending/benefiting cells (for canvas highlight)
}

const ADJ_RADIUS_CELLS = 4; // 1 m at 0.25 m cells

function slugsToIds(slugs: string[] | undefined, crops: Crop[]): Set<number> {
  if (!slugs?.length) return new Set();
  const ids = new Set<number>();
  for (const s of slugs) {
    const m = crops.find((c) => c.slug === s);
    if (m) ids.add(m.id);
  }
  return ids;
}

export function findPairings(plan: PlanState, crops: Crop[]): PlanPairing[] {
  const byId = new Map(crops.map((c) => [c.id, c]));
  const cellsByCrop = new Map<number, string[]>();
  for (const key of Object.keys(plan.planting)) {
    const id = plan.planting[key];
    const arr = cellsByCrop.get(id);
    if (arr) arr.push(key);
    else cellsByCrop.set(id, [key]);
  }
  const present = [...cellsByCrop.keys()];
  const keySets = new Map<number, Set<string>>(
    present.map((id) => [id, new Set(cellsByCrop.get(id))]),
  );

  const pairings: PlanPairing[] = [];
  const seen = new Set<string>();

  for (const aId of present) {
    const a = byId.get(aId);
    if (!a) continue;
    const antagonistIds = slugsToIds(a.antagonists, crops);
    const companionIds = slugsToIds(a.companions, crops);

    for (const bId of present) {
      if (aId === bId) continue;
      const kind: PlanPairing['kind'] | null = antagonistIds.has(bId)
        ? 'antagonist'
        : companionIds.has(bId)
          ? 'companion'
          : null;
      if (!kind) continue;
      const pairKey = `${Math.min(aId, bId)}:${Math.max(aId, bId)}:${kind}`;
      if (seen.has(pairKey)) continue;

      // Scan the smaller crop's cells against the other's cell set.
      const [scanId, againstId] =
        (cellsByCrop.get(aId)?.length ?? 0) <= (cellsByCrop.get(bId)?.length ?? 0)
          ? [aId, bId]
          : [bId, aId];
      const against = keySets.get(againstId);
      if (!against) continue;

      const touching: string[] = [];
      outer: for (const key of cellsByCrop.get(scanId) ?? []) {
        const [x, y] = parseKey(key);
        for (let dy = -ADJ_RADIUS_CELLS; dy <= ADJ_RADIUS_CELLS; dy++) {
          for (let dx = -ADJ_RADIUS_CELLS; dx <= ADJ_RADIUS_CELLS; dx++) {
            if (against.has(cellKey(x + dx, y + dy))) {
              touching.push(key);
              if (touching.length > 400) break outer; // highlight cap
              break;
            }
          }
        }
      }

      if (touching.length > 0) {
        seen.add(pairKey);
        const b = byId.get(bId);
        if (b) pairings.push({ a, b, kind, cells: touching });
      }
    }
  }

  // Antagonists first, then alphabetical — stable display order.
  return pairings.sort((p, q) =>
    p.kind !== q.kind ? (p.kind === 'antagonist' ? -1 : 1) : p.a.name.localeCompare(q.a.name),
  );
}

export function conflictCellSet(pairings: PlanPairing[]): Set<string> {
  const set = new Set<string>();
  for (const p of pairings) if (p.kind === 'antagonist') for (const c of p.cells) set.add(c);
  return set;
}

// --- Spacing violations -------------------------------------------------------
//
// Consumers: BlueprintCanvas spacing toggle passes this Set as
// RenderOptions.spacingViolations (red tint under plants). PNG export and
// the 3D ground-tile path never pass it — the layer is opt-in only.

// Deterministic output cap so huge plans stay cheap to render.
export const MAX_SPACING_VIOLATIONS = 400;

// A crop participates in spacing checks only with a real positive spacingCm.
// Unlike plantsForArea there is NO default fallback here: flagging a violation
// against an invented 30 cm default would produce false reds for custom crops.
function usableSpacingCm(crop: Crop | undefined): number | null {
  const v = crop?.spacingCm;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Keys ('x,y') of planted cells that sit closer than the average of the two
 * crops' spacingCm values. Threshold in metres is (a + b) / 200 because cell
 * distance is measured centre-to-centre; same-species pairs count too.
 * Scan window matches the pairing engine (±4 cells); distances are Euclidean.
 */
export function spacingViolationSet(plan: PlanState, cropById: Map<number, Crop>): Set<string> {
  const violations = new Set<string>();
  const cellM = Number.isFinite(plan.cellM) && plan.cellM > 0 ? plan.cellM : CELL_M;
  const cells = Object.keys(plan.planting)
    .map((key) => {
      const [x, y] = parseKey(key);
      return { key, x, y };
    })
    .sort((p, q) => p.x - q.x || p.y - q.y); // deterministic regardless of insertion order
  if (cells.length < 2) return violations;

  for (let i = 0; i < cells.length; i++) {
    const a = cells[i];
    const spacingA = usableSpacingCm(cropById.get(plan.planting[a.key]));
    if (spacingA === null) continue;
    for (let j = i + 1; j < cells.length; j++) {
      const b = cells[j];
      const dx = b.x - a.x;
      if (dx > ADJ_RADIUS_CELLS) break; // x-sorted: no further cell can be in window
      const dy = b.y - a.y;
      if (Math.abs(dy) > ADJ_RADIUS_CELLS) continue;
      const spacingB = usableSpacingCm(cropById.get(plan.planting[b.key]));
      if (spacingB === null) continue;
      if (Math.hypot(dx, dy) * cellM < (spacingA + spacingB) / 200) {
        violations.add(a.key);
        violations.add(b.key);
        if (violations.size >= MAX_SPACING_VIOLATIONS) return violations;
      }
    }
  }
  return violations;
}

// --- Per-crop companion / antagonist halos ------------------------------------
//
// Consumer: BlueprintCanvas companions toggle passes the result as
// RenderOptions.companionHalos ({ good, bad } corner triangles). Same one-sided
// semantics as findPairings: the ACTIVE crop's own companions/antagonists lists
// decide what counts as good/bad; antagonists win if a slug appears in both.

/**
 * Planted neighbour cells (within the ±4-cell adjacency window of any cell of
 * `cropId`) whose crop is listed as a companion or antagonist OF `cropId`.
 */
export function companionSetsFor(
  cropId: number,
  plan: PlanState,
): { good: Set<string>; bad: Set<string> } {
  const good = new Set<string>();
  const bad = new Set<string>();
  const active = cropLibrary.find((c) => c.id === cropId);
  if (!active) return { good, bad };
  const goodIds = slugsToIds(active.companions, cropLibrary);
  const badIds = slugsToIds(active.antagonists, cropLibrary);
  if (goodIds.size === 0 && badIds.size === 0) return { good, bad };

  // Union of the ±4 neighbourhoods of every cell planted with cropId.
  const nearActive = new Set<string>();
  for (const key of Object.keys(plan.planting)) {
    if (plan.planting[key] !== cropId) continue;
    const [x, y] = parseKey(key);
    for (let dy = -ADJ_RADIUS_CELLS; dy <= ADJ_RADIUS_CELLS; dy++) {
      for (let dx = -ADJ_RADIUS_CELLS; dx <= ADJ_RADIUS_CELLS; dx++) {
        nearActive.add(cellKey(x + dx, y + dy));
      }
    }
  }

  for (const key of Object.keys(plan.planting)) {
    const otherId = plan.planting[key];
    if (otherId === cropId || !nearActive.has(key)) continue;
    if (badIds.has(otherId)) bad.add(key);
    else if (goodIds.has(otherId)) good.add(key);
  }
  return { good, bad };
}

export const assetForCell = (plan: PlanState, key: string): GardenAsset | undefined => {
  const slug = plan.ground[key];
  return slug ? assetBySlug(slug) : undefined;
};
