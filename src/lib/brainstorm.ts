import { assetBySlug } from '@/data/assets';
import {
  canPlantAt,
  cellKey,
  computeStats,
  findPairings,
  planCols,
  planRows,
  spacingViolationSet,
} from '@/lib/plan';
import type {
  Crop,
  EnvironmentBrainstorm,
  PlanState,
  PlanSurface,
} from '@/types';

export function emptyBrainstorm(): EnvironmentBrainstorm {
  return { pins: [], strokes: [], variants: [], activeVariantId: null };
}

export function hasBrainstormContent(b: EnvironmentBrainstorm | null | undefined): boolean {
  if (!b) return false;
  return b.pins.length > 0 || b.strokes.length > 0 || b.variants.length > 0;
}

export interface PlanMetricsSnapshot {
  plantedCells: number;
  plantedAreaM2: number;
  structureCells: number;
  structureAreaM2: number;
  uniqueCrops: number;
  estYieldKg: number;
  companionLinks: number;
  antagonistLinks: number;
  spacingViolations: number;
}

export interface VariantComparison {
  base: PlanMetricsSnapshot;
  candidate: PlanMetricsSnapshot;
  deltaYieldKg: number;
  deltaPlantedAreaM2: number;
  deltaStructureAreaM2: number;
  deltaCompanions: number;
  deltaAntagonists: number;
  deltaSpacingViolations: number;
  changedGroundCells: number;
  changedPlantCells: number;
}

export function computePlanMetrics(plan: PlanState, crops: readonly Crop[]): PlanMetricsSnapshot {
  const cropList = [...crops];
  const cropById = new Map<number, Crop>(cropList.map((c) => [c.id, c]));
  const stats = computeStats(plan, cropList);
  const pairings = findPairings(plan, cropList);
  const spacingViolations = spacingViolationSet(plan, cropById).size;
  const cellArea = plan.cellM * plan.cellM;
  const plantedCells = Object.keys(plan.planting).length;
  const structureCells = Object.keys(plan.ground).length;
  return {
    plantedCells,
    plantedAreaM2: Math.round(stats.plantedAreaM2 * 100) / 100,
    structureCells,
    structureAreaM2: Math.round(structureCells * cellArea * 100) / 100,
    uniqueCrops: stats.perCrop.length,
    estYieldKg: Math.round(stats.totalYieldKg * 10) / 10,
    companionLinks: pairings.filter((p) => p.kind === 'companion').length,
    antagonistLinks: pairings.filter((p) => p.kind === 'antagonist').length,
    spacingViolations,
  };
}

export function computeVariantComparison(
  basePlan: PlanState,
  candidatePlan: PlanState,
  crops: readonly Crop[],
): VariantComparison {
  const base = computePlanMetrics(basePlan, crops);
  const candidate = computePlanMetrics(candidatePlan, crops);

  const groundKeys = new Set([...Object.keys(basePlan.ground), ...Object.keys(candidatePlan.ground)]);
  let changedGroundCells = 0;
  for (const k of groundKeys) {
    if (basePlan.ground[k] !== candidatePlan.ground[k]) changedGroundCells++;
  }

  const plantKeys = new Set([...Object.keys(basePlan.planting), ...Object.keys(candidatePlan.planting)]);
  let changedPlantCells = 0;
  for (const k of plantKeys) {
    if (basePlan.planting[k] !== candidatePlan.planting[k]) changedPlantCells++;
  }

  return {
    base,
    candidate,
    deltaYieldKg: Math.round((candidate.estYieldKg - base.estYieldKg) * 10) / 10,
    deltaPlantedAreaM2: Math.round((candidate.plantedAreaM2 - base.plantedAreaM2) * 100) / 100,
    deltaStructureAreaM2: Math.round((candidate.structureAreaM2 - base.structureAreaM2) * 100) / 100,
    deltaCompanions: candidate.companionLinks - base.companionLinks,
    deltaAntagonists: candidate.antagonistLinks - base.antagonistLinks,
    deltaSpacingViolations: candidate.spacingViolations - base.spacingViolations,
    changedGroundCells,
    changedPlantCells,
  };
}

export interface GhostArchitectProposal {
  id: string;
  prompt: string;
  summary: string;
  nextPlan: PlanState;
  addedGround: Array<{ key: string; slug: string }>;
  addedPlanting: Array<{ key: string; cropId: number }>;
  comparison: VariantComparison;
  warnings: string[];
}

interface ParsedDimensions {
  widthM: number;
  heightM: number;
}

function parsePromptDimensions(text: string): ParsedDimensions | null {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:m|ft|')?\s*[x×by]+\s*(\d+(?:\.\d+)?)\s*(m|ft|')?/i);
  if (!m) return null;
  const rawW = Number.parseFloat(m[1]!);
  const rawH = Number.parseFloat(m[2]!);
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH) || rawW <= 0 || rawH <= 0) return null;
  const isFeet = m[3] === 'ft' || m[3] === '\'' || /\bft\b/i.test(m[0]);
  const scale = isFeet ? 0.3048 : 1;
  return { widthM: rawW * scale, heightM: rawH * scale };
}

function pickQuadrantOrigin(
  text: string,
  cols: number,
  rows: number,
  spanX: number,
  spanZ: number,
  occupied: ReadonlySet<string>,
): { startX: number; startZ: number } {
  const lower = text.toLowerCase();
  const north = /\b(north|nw|ne|top)\b/.test(lower);
  const south = /\b(south|sw|se|bottom)\b/.test(lower);
  const west = /\b(west|nw|sw|left)\b/.test(lower);
  const east = /\b(east|ne|se|right)\b/.test(lower);

  const margin = 1;
  const maxStartX = Math.max(0, cols - spanX);
  const maxStartZ = Math.max(0, rows - spanZ);

  const preferredX = west
    ? Math.min(margin, maxStartX)
    : east
      ? Math.max(0, cols - spanX - margin)
      : Math.floor(maxStartX / 2);
  const preferredZ = north
    ? Math.min(margin, maxStartZ)
    : south
      ? Math.max(0, rows - spanZ - margin)
      : Math.floor(maxStartZ / 2);

  // Deterministic spiral search around preferred origin to find a non-overlapping spot first.
  const fitsFree = (sx: number, sz: number) => {
    for (let x = sx; x < sx + spanX; x++) {
      for (let z = sz; z < sz + spanZ; z++) {
        if (occupied.has(cellKey(x, z))) return false;
      }
    }
    return true;
  };

  if (fitsFree(preferredX, preferredZ)) return { startX: preferredX, startZ: preferredZ };

  let bestX = preferredX;
  let bestZ = preferredZ;
  let bestScore = Infinity;
  for (let sz = 0; sz <= maxStartZ; sz += 1) {
    for (let sx = 0; sx <= maxStartX; sx += 1) {
      if (!fitsFree(sx, sz)) continue;
      const dist = Math.hypot(sx - preferredX, sz - preferredZ);
      if (dist < bestScore) {
        bestScore = dist;
        bestX = sx;
        bestZ = sz;
      }
    }
  }
  return { startX: bestX, startZ: bestZ };
}

function matchPromptCrop(text: string, crops: readonly Crop[]): Crop | null {
  const lower = text.toLowerCase();
  // Prefer longest matching crop name so "cherry tomato" / "sweet basil" matches specifically
  const sorted = [...crops].sort((a, b) => b.name.length - a.name.length);
  for (const crop of sorted) {
    const name = crop.name.toLowerCase();
    if (lower.includes(name)) return crop;
    const singular = name.endsWith('s') ? name.slice(0, -1) : name;
    if (singular.length >= 4 && lower.includes(singular)) return crop;
  }
  if (/pollinat|flower|bee\b/.test(lower)) {
    return crops.find((c) => c.category === 'flower') ?? null;
  }
  if (/herb/.test(lower)) {
    return crops.find((c) => c.category === 'herb') ?? null;
  }
  if (/salad|greens|leafy/.test(lower)) {
    return crops.find((c) => /lettuce|spinach|kale|arugula/i.test(c.name)) ?? null;
  }
  return null;
}

function matchPromptAssetSlug(text: string, surface: PlanSurface): string | null {
  const lower = text.toLowerCase();
  const candidates: Array<[RegExp, string]> = [
    [/greenhouse|glasshouse/, 'greenhouse'],
    [/polytunnel|hoop\s*house|high\s*tunnel/, 'polytunnel'],
    [/cold\s*frame/, 'cold-frame'],
    [/grow\s*tent/, 'grow-tent'],
    [/container\s*farm|shipping\s*container/, 'container-farm'],
    [/vertical\s*rack|grow\s*rack|plant\s*rack|rack/, 'plant-rack'],
    [/hydro.*raft|dwc|raft/, 'hydro-raft'],
    [/hydro.*channel|nft/, 'hydro-channel'],
    [/nutrient\s*reservoir|sump|dosing/, 'nutrient-reservoir'],
    [/humidifier|fogger/, 'humidifier'],
    [/heater|furnace/, 'heater-unit'],
    [/exhaust\s*fan|vent\s*fan/, 'exhaust-fan'],
    [/sensor|probe|telemetry/, 'sensor-node'],
    [/bench|potting/, 'grow-bench'],
    [/grow\s*light|led\s*bar|light/, 'grow-light'],
    [/raised\s*bed|timber\s*bed|planter/, 'raised-bed'],
    [/in-?ground\s*bed|row\s*bed|furrow/, 'inground-bed'],
    [/drip|irrigat/, 'irrigation-line'],
    [/rain\s*barrel|barrel/, 'rain-barrel'],
    [/cistern|ibc|tote/, 'ibc-tote'],
    [/compost/, 'compost-bin'],
    [/pond|water\s*feature/, 'pond'],
    [/chicken|coop/, 'chicken-coop'],
    [/beehive|hive/, 'beehive'],
    [/barn/, 'barn'],
    [/shed/, 'shed'],
    [/trellis/, 'trellis'],
    [/fruit\s*tree|orchard|apple\s*tree/, 'fruit-tree'],
    [/gravel\s*path|path/, 'path-gravel'],
  ];
  for (const [pattern, slug] of candidates) {
    if (!pattern.test(lower)) continue;
    const asset = assetBySlug(slug);
    if (!asset) continue;
    if (asset.surfaces && !asset.surfaces.includes(surface)) continue;
    return slug;
  }
  return null;
}

/**
 * Deterministic offline Ghost Architect: converts a natural-language layout
 * request into a previewable, non-destructive PlanState delta + live agronomic
 * comparison (zero API keys, zero Math.random).
 */
export function generateGhostProposal(
  rawPrompt: string,
  basePlan: PlanState,
  crops: readonly Crop[],
  surface: PlanSurface = 'outdoor',
): GhostArchitectProposal {
  const prompt = rawPrompt.trim();
  const nextPlan = structuredClone(basePlan);
  const cols = planCols(basePlan);
  const rows = planRows(basePlan);
  const cellM = basePlan.cellM > 0 ? basePlan.cellM : 0.25;
  const occupied = new Set(Object.keys(basePlan.ground));
  const addedGround: Array<{ key: string; slug: string }> = [];
  const addedPlanting: Array<{ key: string; cropId: number }> = [];
  const warnings: string[] = [];

  const lower = prompt.toLowerCase();
  const dims = parsePromptDimensions(prompt);
  const crop = matchPromptCrop(prompt, crops);
  const explicitSlug = matchPromptAssetSlug(prompt, surface);
  const isBorderStrip = /\b(border|strip|perimeter|edge)\b/.test(lower);
  const isDrip = explicitSlug === 'irrigation-line';
  const countMatch = lower.match(/\b([2-6])\s+(?:raised\s+beds?|beds?|benches?|racks?|rows?)\b/);
  const repeatCount = countMatch ? Number.parseInt(countMatch[1]!, 10) : 1;
  const isoToday = new Date().toISOString().slice(0, 10);
  let replacedGroundCells = 0;

  const stampGround = (x: number, z: number, slug: string) => {
    if (x < 0 || z < 0 || x >= cols || z >= rows) return;
    const k = cellKey(x, z);
    const existing = nextPlan.ground[k];
    if (existing !== slug) {
      if (existing !== undefined) replacedGroundCells += 1;
      nextPlan.ground[k] = slug;
      addedGround.push({ key: k, slug });
    }
    if (!canPlantAt(nextPlan, k)) {
      delete nextPlan.planting[k];
      if (nextPlan.plantedAt) delete nextPlan.plantedAt[k];
    }
  };

  const stampPlant = (x: number, z: number, cropId: number) => {
    if (x < 0 || z < 0 || x >= cols || z >= rows) return;
    const k = cellKey(x, z);
    if (!canPlantAt(nextPlan, k)) return;
    if (nextPlan.planting[k] !== cropId) {
      nextPlan.planting[k] = cropId;
      if (!nextPlan.plantedAt) nextPlan.plantedAt = {};
      nextPlan.plantedAt[k] = isoToday;
      addedPlanting.push({ key: k, cropId });
    }
  };

  let summary = '';

  if (isBorderStrip && crop) {
    // Plant a 2-cell (0.5 m) border strip along the requested edge (default south).
    const north = /\bnorth\b/.test(lower);
    const east = /\beast\b/.test(lower);
    const west = /\bwest\b/.test(lower);
    const bedSlug = surface === 'outdoor' ? 'inground-bed' : 'raised-bed';
    if (east || west) {
      const x0 = west ? 0 : Math.max(0, cols - 2);
      for (let z = 1; z < rows - 1; z++) {
        for (let dx = 0; dx < 2; dx++) {
          const k = cellKey(x0 + dx, z);
          if (occupied.has(k)) continue;
          stampGround(x0 + dx, z, bedSlug);
          stampPlant(x0 + dx, z, crop.id);
        }
      }
      summary = `${west ? 'West' : 'East'} ${crop.name} border strip`;
    } else {
      const z0 = north ? 0 : Math.max(0, rows - 2);
      for (let x = 1; x < cols - 1; x++) {
        for (let dz = 0; dz < 2; dz++) {
          const k = cellKey(x, z0 + dz);
          if (occupied.has(k)) continue;
          stampGround(x, z0 + dz, bedSlug);
          stampPlant(x, z0 + dz, crop.id);
        }
      }
      summary = `${north ? 'North' : 'South'} ${crop.name} border strip`;
    }
  } else if (isDrip) {
    // Route an orthogonal drip irrigation trunk across the middle of the plot.
    const zMid = Math.floor(rows / 2);
    for (let x = 1; x < cols - 1; x++) {
      if (!occupied.has(cellKey(x, zMid))) stampGround(x, zMid, 'irrigation-line');
    }
    summary = `Orthogonal drip irrigation trunk across row ${zMid}`;
  } else {
    const slug = explicitSlug ?? (crop ? (surface === 'outdoor' ? 'raised-bed' : 'grow-bench') : 'raised-bed');
    const asset = assetBySlug(slug);
    const wM = dims?.widthM ?? asset?.defaultWM ?? 1.25;
    const hM = dims?.heightM ?? asset?.defaultHM ?? 2.5;
    const spanX = Math.max(1, Math.min(cols, Math.round(wM / cellM)));
    const spanZ = Math.max(1, Math.min(rows, Math.round(hM / cellM)));

    const placedBlocks: string[] = [];
    for (let i = 0; i < repeatCount; i++) {
      const { startX, startZ } = pickQuadrantOrigin(prompt, cols, rows, spanX, spanZ, occupied);
      for (let x = startX; x < startX + spanX; x++) {
        for (let z = startZ; z < startZ + spanZ; z++) {
          stampGround(x, z, slug);
          occupied.add(cellKey(x, z));
          if (crop && asset?.plantable) {
            stampPlant(x, z, crop.id);
          }
        }
      }
      // Leave a 2-cell (0.5 m) aisle buffer in the occupied mask between multi-bed stamps
      for (let x = Math.max(0, startX - 2); x < Math.min(cols, startX + spanX + 2); x++) {
        for (let z = Math.max(0, startZ - 2); z < Math.min(rows, startZ + spanZ + 2); z++) {
          occupied.add(cellKey(x, z));
        }
      }
      placedBlocks.push(`${Math.round(spanX * cellM * 10) / 10}×${Math.round(spanZ * cellM * 10) / 10}m`);
    }
    const label = asset?.label ?? slug;
    summary = `${repeatCount > 1 ? `${repeatCount}× ` : ''}${label} (${placedBlocks[0]})${crop && asset?.plantable ? ` planted with ${crop.name}` : ''}`;
  }

  if (replacedGroundCells > 0) {
    warnings.push(`Replaces ${replacedGroundCells} existing ground cell${replacedGroundCells === 1 ? '' : 's'} — Undo restores prior layout.`);
  }
  if (addedGround.length === 0 && addedPlanting.length === 0) {
    warnings.push('No free space matched this proposal on the current plot.');
  }

  const comparison = computeVariantComparison(basePlan, nextPlan, crops);
  return {
    id: `ghost:${prompt.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28)}:${addedGround.length}:${addedPlanting.length}`,
    prompt,
    summary,
    nextPlan,
    addedGround,
    addedPlanting,
    comparison,
    warnings,
  };
}
