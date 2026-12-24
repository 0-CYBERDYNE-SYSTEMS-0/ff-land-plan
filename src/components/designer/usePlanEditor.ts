import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { assetBySlug, assetLibrary } from '@/data/assets';
import { missingUpdatedDemoWorlds } from '@/data/demoWorlds';
import { apiFetch } from '@/lib/api';
import {
  deleteWorldAfterPlanSave,
  flushPlanSaveRevision,
  flushPendingPlanSaves,
  getPendingPlanWorkSnapshot,
  getPlanSaveStatus,
  siteWithPendingPlanSnapshots,
  siteWithPlanSnapshot,
  stagePlanSave,
} from '@/lib/planSaveQueue';
import type { PlanSaveEventDetail } from '@/lib/planSaveQueue';
import { archetypes, LEGACY_SURFACE_FOR_ARCHETYPE, planningProfiles } from '@/creative/archetypes';
import type { GardenTemplate } from '@/data/templates';
import { environmentForTemplate, planForTemplate } from '@/lib/template-plan';
import { ASSET_PHYSICS_ENABLED, CAMPAIGN_ENABLED, ENV_CLIMATE_ENABLED, ENV_RECORDS_ENABLED } from '@/lib/featureFlags';
import { clearEnvironmentPlanting } from '@/lib/campaign';
import { layoutWithinBounds } from './layoutEditing';
import {
  canPlantAt,
  cellKey,
  clampPlan,
  companionSetsFor,
  computeStats,
  conflictCellSet,
  createDefaultPlan,
  findPairings,
  MAX_DIM_M,
  MAX_OUTDOOR_DIM_M,
  maxDimForSurface,
  recommendedCellM,
  parseKey,
  planCols,
  planRows,
  spacingViolationSet,
  type PlanPairing,
  type PlanStats,
} from '@/lib/plan';
import { growingTargetKey, planForTarget, planWithTarget } from '@/lib/growingTargets';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { emptyBrainstorm, hasBrainstormContent, type GhostArchitectProposal } from '@/lib/brainstorm';
import {
  buildEnvironmentTree,
  buildPortalAnchor,
  buildPortalEnvironmentInput,
  canNestInEnvironment,
  extractStructurePortals,
  findLinkedPortalEnvironment,
  MAX_ENVIRONMENT_NESTING_DEPTH,
  portalDimensionsForEnvironment,
  resolveEnvironmentAncestry,
  type StructurePortalCandidate,
} from '@/lib/structurePortals';
import {
  deleteGroundRegionInPlan,
  extractMovableStructures,
  moveGroundRegionInPlan,
  moveOrResizeEquipmentInstance,
  resizeGroundRegionInPlan,
  rotateGroundRegionInPlan,
  updateEquipmentInstanceConfigInEnv,
  updateGrowingSpaceVesselInEnv,
  updateVesselConfigInPlan,
  type GridBounds,
} from '@/lib/spatialMutations';
import { fetchSiteTerrainAndAerial as fetchLandData } from '@/lib/geo/terrainFetch';
import { deleteTerrain, isTerrainStale, loadTerrain, saveTerrain, TERRAIN_UPDATED_EVENT, type StoredTerrain } from '@/lib/geo/terrainStore';
import type { SoilProfile } from '@/lib/soil';
import { drawPlanInteractive, drawPlanStatic, renderPlanToPng, type RenderOptions, type SimOverlayChannels, type UnderlayRenderOptions } from '@/lib/renderPlan';
import { useCropArt } from '@/lib/cropArt';
import {
  deleteUnderlayBlob,
  loadUnderlayBlob,
  saveUnderlayBlobWithStatus,
  updateUnderlayMeta as persistUnderlayMeta,
  type UnderlayMeta,
} from '@/lib/underlayStore';
import { parsePlanJson, serializePlanJson } from '@/lib/planTransfer';
import { isInputCaptured, isStudioNavActive } from '@/lib/inputArbiter';
import { useFarm } from '@/hooks/useFarms';
import { useTheme } from '@/hooks/useTheme';
import type {
  CreateEnvironmentInput,
  Crop,
  Environment,
  EquipmentInstanceConfig,
  GardenAsset,
  GrowingTargetKey,
  GrowingTargetRef,
  PlanState,
  PlanSurface,
  SitePlan,
  VesselConfig,
} from '@/types';

export type Tool = 'select' | 'brush' | 'rect' | 'asset' | 'erase' | 'pick' | 'fill' | 'line';
export type BrushSize = 1 | 3 | 5;
export type EraseLayer = 'plants' | 'ground' | 'equipment';
export type RectMode = 'plants' | 'asset' | 'erase';
export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export type EditorScope = { kind: 'legacy' } | { kind: 'site' } | { kind: 'env'; id: string };

type HistoryEntry =
  | { kind: 'environment'; id: string; snapshot: Environment; target?: GrowingTargetRef }
  | { kind: 'site'; snapshot: SitePlan; selectedEnvironmentId: string | null }
  | { kind: 'legacy'; snapshot: PlanState };

function cloneEnvironment(environment: Environment): Environment {
  return structuredClone(environment);
}

function cloneSite(site: SitePlan): SitePlan {
  return structuredClone(site);
}

// The Weather query can expire while the v2 soil profile remains cached locally.
function cachedBedrockDepth(lat: number, lng: number): number | null {
  try {
    const raw = localStorage.getItem(`ff-pro:soil:${lat.toFixed(2)},${lng.toFixed(2)}`);
    const cache = raw && JSON.parse(raw);
    return cache?.v === 2 && Number.isFinite(cache.p?.bedrockDepthMinCm) ? cache.p.bedrockDepthMinCm : null;
  } catch {
    return null;
  }
}

function emptySite(farmId: number): SitePlan {
  return { farmId, widthM: 12, heightM: 8, cellM: 0.25, environments: [], updatedAt: new Date().toISOString() };
}

function assetAllowedOnEnvironment(asset: GardenAsset, environment: Environment): boolean {
  const archetype = archetypes[environment.archetype];
  if (asset.physics && !ASSET_PHYSICS_ENABLED) return false;
  if (asset.slug === 'plant-rack' && !archetype.tierPlanningAvailable) return false;
  if (!archetype.palette.includes(asset.category)) return false;
  return !asset.surfaces || asset.surfaces.includes(LEGACY_SURFACE_FOR_ARCHETYPE[environment.archetype]);
}

function cellOverlapsReservedArea(environment: Environment, key: string): boolean {
  const layout = environment.layout;
  if (!layout) return false;
  const [x, y] = parseKey(key);
  const x0 = x * environment.cellM;
  const y0 = y * environment.cellM;
  const x1 = x0 + environment.cellM;
  const y1 = y0 + environment.cellM;
  for (const reservation of layout.reservations) {
    if (x0 < reservation.x + reservation.widthM && x1 > reservation.x &&
        y0 < reservation.y + reservation.depthM && y1 > reservation.y) return true;
  }
  const strip = environment.cellM;
  for (const access of layout.access) {
    if (access.edge === 'north' && y0 < strip && x0 < access.offsetM + access.widthM && x1 > access.offsetM) return true;
    if (access.edge === 'south' && y1 > environment.heightM - strip && x0 < access.offsetM + access.widthM && x1 > access.offsetM) return true;
    if (access.edge === 'west' && x0 < strip && y0 < access.offsetM + access.widthM && y1 > access.offsetM) return true;
    if (access.edge === 'east' && x1 > environment.widthM - strip && y0 < access.offsetM + access.widthM && y1 > access.offsetM) return true;
  }
  return false;
}

function cellOverlapsRack(environment: Environment, key: string): boolean {
  const [x, y] = parseKey(key);
  const cell = { x: x * environment.cellM, y: y * environment.cellM, widthM: environment.cellM, depthM: environment.cellM };
  return (environment.layout?.growingSpaces ?? []).some((space) =>
    space.kind === 'rack' && rectangleOverlaps(cell, space),
  );
}

function instanceAtTargetCell(environment: Environment, key: string, target: GrowingTargetRef) {
  const [column, row] = parseKey(key);
  const x = column * environment.cellM;
  const y = row * environment.cellM;
  const cell = { x, y, widthM: environment.cellM, depthM: environment.cellM };
  for (let index = (environment.instances?.length ?? 0) - 1; index >= 0; index--) {
    const instance = environment.instances![index]!;
    const mount = instance.mount;
    const visible = mount.kind === 'environment' ||
      (target.kind === 'floor' && mount.kind === 'floor') ||
      (target.kind === 'growing-level' && mount.kind === 'growing-level' &&
        mount.growingSpaceId === target.growingSpaceId && mount.levelId === target.levelId);
    if (visible && rectangleOverlaps(cell, instance)) return instance;
  }
  return null;
}

function rectangleOverlaps(a: { x: number; y: number; widthM: number; depthM: number }, b: { x: number; y: number; widthM: number; depthM: number }): boolean {
  return a.x < b.x + b.widthM && a.x + a.widthM > b.x &&
    a.y < b.y + b.depthM && a.y + a.depthM > b.y;
}

function instanceOverlapsReservedArea(environment: Environment, item: NonNullable<Environment['instances']>[number]): boolean {
  return item.mount.kind === 'floor' && rectangleOverlapsReservedArea(environment, item);
}

function rectangleOverlapsReservedArea(environment: Environment, item: { x: number; y: number; widthM: number; depthM: number }): boolean {
  if (!environment.layout) return false;
  const x0 = item.x;
  const y0 = item.y;
  const x1 = x0 + item.widthM;
  const y1 = y0 + item.depthM;
  if (environment.layout.reservations.some((r) => x0 < r.x + r.widthM && x1 > r.x && y0 < r.y + r.depthM && y1 > r.y)) return true;
  return environment.layout.access.some((a) => {
    const strip = environment.cellM;
    if (a.edge === 'north') return y0 < strip && x0 < a.offsetM + a.widthM && x1 > a.offsetM;
    if (a.edge === 'south') return y1 > environment.heightM - strip && x0 < a.offsetM + a.widthM && x1 > a.offsetM;
    if (a.edge === 'west') return x0 < strip && y0 < a.offsetM + a.widthM && y1 > a.offsetM;
    return x1 > environment.widthM - strip && y0 < a.offsetM + a.widthM && y1 > a.offsetM;
  });
}

export function canPlantInEnvironment(
  environment: Environment,
  key: string,
  plan = environment.plan,
  target: GrowingTargetRef = { kind: 'floor' },
): boolean {
  if (target.kind === 'floor') {
    if (cellOverlapsReservedArea(environment, key)) return false;
    if (cellOverlapsRack(environment, key)) return false;
    if (canPlantAt(plan, key)) return true;
    const [x, y] = parseKey(key);
    const x0 = x * environment.cellM;
    const y0 = y * environment.cellM;
    return (environment.instances ?? []).some((instance) => {
      if (instance.mount.kind !== 'floor' || assetBySlug(instance.slug)?.physics?.kind !== 'soilless') return false;
      return x0 >= instance.x && y0 >= instance.y &&
        x0 + environment.cellM <= instance.x + instance.widthM &&
        y0 + environment.cellM <= instance.y + instance.depthM;
    });
  }
  const space = environment.layout?.growingSpaces.find((entry) => entry.id === target.growingSpaceId);
  const level = space?.levels.find((entry) => entry.id === target.levelId);
  if (!space || !level) return false;
  const [x, y] = parseKey(key);
  const x0 = x * environment.cellM;
  const y0 = y * environment.cellM;
  return x0 >= space.x && y0 >= space.y &&
    x0 + environment.cellM <= space.x + space.widthM &&
    y0 + environment.cellM <= space.y + space.depthM;
}

export interface Viewport {
  cellPx: number;
  offsetX: number;
  offsetY: number;
  viewW: number;
  viewH: number;
}

// Ghost preview payload for rect drags; `kind`/`cells` are additive for the
// line-tool variant (Bresenham cells precomputed at set time).
export interface RectPreview {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  color: string;
  kind?: 'rect' | 'line';
  cells?: Array<[number, number]>;
}

interface DragState {
  kind: 'paint' | 'rect' | 'line' | 'pan' | 'gesture' | null;
  before: PlanState | null;
  beforeEnvironment?: Environment;
  targetBefore?: GrowingTargetRef;
  environmentChanged?: boolean;
  changed: boolean;
  startX: number;
  startY: number;
  panClientX: number;
  panClientY: number;
  panOffsetX: number;
  panOffsetY: number;
}

const ZOOM_LEVELS = [4, 8, 12, 18, 26, 36];
const ZOOM_BASE_PX = 12; // reference for the zoom-percentage display
const MIN_FIT_PX = 6; // P0-3: fit-to-view never drops below legible mobile floor
const MIN_DIM_M = 2;
export { MAX_OUTDOOR_DIM_M, maxDimForSurface };
const HISTORY_LIMIT = 50;
const FLOOD_CAP = 5000; // P1-2: fill tool safety ceiling
let assetInstanceSequence = 0;
/** Audit DES-009: fills larger than this ask for confirmation — replacing
 * hundreds of cells on one unconfirmed click is more destructive than a
 * template apply, which already confirms. */
export const FILL_CONFIRM_THRESHOLD = 100;
const BRUSH_SIZES: BrushSize[] = [1, 3, 5];
const ERASE_GHOST_COLOR = '#ef4444';

function editorId(prefix: string): string {
  const uuid = globalThis.crypto?.randomUUID?.();
  return `${prefix}:${uuid ?? `${Date.now().toString(36)}-${++assetInstanceSequence}`}`;
}

const PREF_KEYS = {
  overlaySpacing: 'ff-pro:overlay-spacing',
  overlayCompanions: 'ff-pro:overlay-companions',
  layerPlants: 'ff-pro:layer-plants',
  layerGround: 'ff-pro:layer-ground',
} as const;

function readPref(key: string, fallback: boolean): boolean {
  try {
    const value = window.localStorage.getItem(key);
    if (value === null) return fallback;
    return value === '1';
  } catch {
    return fallback;
  }
}

function writePref(key: string, value: boolean) {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Storage unavailable (private mode etc.) — preference stays session-local.
  }
}

// -------------------------------------------------------------------------------

const clonePlan = (plan: PlanState): PlanState => ({
  ...plan,
  planting: { ...plan.planting },
  ground: { ...plan.ground },
  ...(plan.targets ? { targets: Object.fromEntries(Object.entries(plan.targets).map(([key, target]) => [key, {
    ...target,
    planting: { ...target.planting },
    ...(target.plantedAt ? { plantedAt: { ...target.plantedAt } } : {}),
  }])) } : {}),
  ...(plan.plantedAt ? { plantedAt: { ...plan.plantedAt } } : {}),
});

const stampPlantedAt = (plan: PlanState, key: string) => {
  if (!plan.plantedAt) plan.plantedAt = {};
  plan.plantedAt[key] = new Date().toISOString();
};

const clearPlantedAt = (plan: PlanState, key: string) => {
  if (plan.plantedAt) delete plan.plantedAt[key];
};

function resizeGrid(plan: PlanState, width: number, height: number, surface: PlanSurface) {
  const max = maxDimForSurface(surface);
  const w = Number.isFinite(width) ? Math.min(width, max) : plan.widthM;
  const h = Number.isFinite(height) ? Math.min(height, max) : plan.heightM;
  // Only coarsen an existing grid. Refining would multiply individual assets.
  const cellM = Math.max(plan.cellM, recommendedCellM(w, h, surface));
  const snap = (m: number) => Math.max(cellM, Math.round(m / cellM) * cellM);
  const widthM = snap(w);
  const heightM = snap(h);
  const next = { ...plan, widthM, heightM, cellM };
  if (cellM !== plan.cellM) {
    // Keep the northwest origin fixed. When cells merge, keep the first
    // occupied sample, including its planting date.
    const remap = <T,>(cells: Record<string, T>, dates?: Record<string, string>) => {
      const values: Record<string, T> = {};
      const plantedAt: Record<string, string> = {};
      for (const [key, value] of Object.entries(cells)) {
        const [x, y] = parseKey(key);
        const col = Math.floor((x + 0.5) * plan.cellM / cellM);
        const row = Math.floor((y + 0.5) * plan.cellM / cellM);
        const dest = cellKey(col, row);
        if (dest in values) continue;
        values[dest] = value;
        if (dates?.[key]) plantedAt[dest] = dates[key];
      }
      return { values, plantedAt };
    };
    next.ground = remap(plan.ground).values;
    const crops = remap(plan.planting, plan.plantedAt);
    next.planting = crops.values;
    if (plan.plantedAt) next.plantedAt = crops.plantedAt;
    if (plan.targets) {
      next.targets = { ...plan.targets };
      for (const [key, target] of Object.entries(plan.targets)) {
        const mapped = remap(target.planting, target.plantedAt);
        next.targets[key] = { ...target, planting: mapped.values, plantedAt: mapped.plantedAt };
      }
    }
  }
  const resized = clampPlan(next);
  if (resized.plantedAt) {
    resized.plantedAt = Object.fromEntries(Object.entries(resized.plantedAt).filter(([key]) => key in resized.planting));
  }
  return resized;
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
}

function footprintCells(asset: GardenAsset, plan: PlanState) {
  return {
    cols: Math.max(1, Math.round(asset.defaultWM / plan.cellM)),
    rows: Math.max(1, Math.round(asset.defaultHM / plan.cellM)),
  };
}

function stripInvalidPlants(plan: PlanState): PlanState {
  const planting = { ...plan.planting };
  const plantedAt = plan.plantedAt ? { ...plan.plantedAt } : undefined;
  for (const key of Object.keys(planting)) {
    if (!canPlantAt({ ...plan, planting }, key)) {
      delete planting[key];
      if (plantedAt) delete plantedAt[key];
    }
  }
  return { ...plan, planting, ...(plantedAt ? { plantedAt } : {}) };
}

function pruneTargetsForLayout(plan: PlanState, layout: Environment['layout']): PlanState {
  if (!plan.targets) return plan;
  const cols = planCols(plan);
  const rows = planRows(plan);
  const targets: NonNullable<PlanState['targets']> = {};
  for (const [key, targetPlan] of Object.entries(plan.targets)) {
    const space = layout?.growingSpaces.find((entry) => entry.id === targetPlan.growingSpaceId);
    if (!space || !space.levels.some((level) => level.id === targetPlan.levelId)) continue;
    const planting: Record<string, number> = {};
    const plantedAt: Record<string, string> = {};
    for (const [cell, cropId] of Object.entries(targetPlan.planting)) {
      const [x, y] = parseKey(cell);
      const x0 = x * plan.cellM;
      const y0 = y * plan.cellM;
      if (x < 0 || y < 0 || x >= cols || y >= rows ||
          x0 < space.x || y0 < space.y || x0 + plan.cellM > space.x + space.widthM || y0 + plan.cellM > space.y + space.depthM) continue;
      planting[cell] = cropId;
      if (targetPlan.plantedAt?.[cell]) plantedAt[cell] = targetPlan.plantedAt[cell]!;
    }
    if (Object.keys(planting).length > 0) {
      targets[key] = {
        ...targetPlan,
        planting,
        ...(Object.keys(plantedAt).length > 0 ? { plantedAt } : {}),
      };
    }
  }
  return { ...plan, ...(Object.keys(targets).length > 0 ? { targets } : { targets: undefined }) };
}

function cropCellCount(plan: PlanState): number {
  return Object.keys(plan.planting).length + Object.values(plan.targets ?? {}).reduce((total, target) => total + Object.keys(target.planting).length, 0);
}

function sameCell(a: string | null, b: string | null) {
  return a === b;
}

// P1-3: integer Bresenham walk, inclusive of both endpoints.
let nextBrainstormSeq = 1;

function nextBrainstormId(prefix: 'pin' | 'stroke' | 'var', suffix: string): string {
  return `${prefix}:${Date.now().toString(36)}:${(nextBrainstormSeq++).toString(36)}:${suffix}`;
}

export function bresenhamCells(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const cells: Array<[number, number]> = [];
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dy = -Math.abs(y1 - y0);
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([cx, cy]);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      cx += sx;
    }
    if (e2 <= dx) {
      err += dx;
      cy += sy;
    }
  }
  return cells;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Fall direct-sow window relative to FIRST frost, as a category-level
 * heuristic over existing catalog fields (no per-crop data): only
 * cool-tolerant crops that can mature within a single fall season qualify.
 * Formula: sow ceil(growthDays/7)+2 weeks before first frost so harvest
 * lands just ahead of the freeze. Warm-season (tender) crops, heat-lovers,
 * and slow overwinter/perennial crops return null.
 */
export function fallSowWeeksBeforeFirstFrost(crop: Crop): number | null {
  // Catalog minTempC values jump from 7 (hardy greens/roots) to 10 (tender
  // warm-season); 8 sits in the gap.
  if (crop.minTempC > 8) return null;
  // Heat-lovers (ceiling > 30°C) stress or bolt in fall beds.
  if (crop.maxTempC > 30) return null;
  // Must mature before frost — overwinter/perennial crops (garlic, rye,
  // wheat, fruit) are out of scope for this formula.
  if (crop.growthDays > 120) return null;
  return Math.ceil(crop.growthDays / 7) + 2;
}

/** Human-readable sow window for a crop (CSV export + SelectionPanel inspector). */
export function sowWindow(crop: Crop): string {
  const parts: string[] = [];
  if (crop.sowIndoorsWeeksBeforeLastFrost !== null && crop.sowIndoorsWeeksBeforeLastFrost !== undefined) {
    parts.push(`${crop.sowIndoorsWeeksBeforeLastFrost}w before frost indoors`);
  }
  if (crop.transplantWeeksAfterLastFrost !== null && crop.transplantWeeksAfterLastFrost !== undefined) {
    parts.push(`${crop.transplantWeeksAfterLastFrost}w after frost transplant`);
  }
  if (crop.directSowStartWeeks !== null && crop.directSowStartWeeks !== undefined) {
    parts.push(`${crop.directSowStartWeeks}-${crop.directSowEndWeeks ?? crop.directSowStartWeeks}w after frost direct`);
  }
  const fallWeeks = fallSowWeeksBeforeFirstFrost(crop);
  if (fallWeeks !== null) {
    parts.push(`fall: sow ${fallWeeks}w before first frost`);
  }
  return parts.join('; ') || 'Not specified';
}

export const DESIGNER_CONSTANTS = {
  ZOOM_LEVELS,
  MIN_DIM_M,
  MAX_DIM_M,
  MAX_OUTDOOR_DIM_M,
  maxDimForSurface,
};

export function usePlanEditor(farmId: number) {
  const queryClient = useQueryClient();
  const { theme } = useTheme();
  const cropArt = useCropArt();
  const { data: farm, isLoading: farmLoading } = useFarm(farmId);
  const { data: crops = [], isLoading: cropsLoading } = useQuery<Crop[]>({
    queryKey: ['crops'],
    queryFn: () => apiFetch.listCrops(),
  });
  const { data: storedPlan, isLoading: planLoading } = useQuery<PlanState | null>({
    queryKey: ['plan', farmId],
    queryFn: () => apiFetch.getPlan(farmId),
    enabled: !ENV_RECORDS_ENABLED,
  });
  const { data: storedSite, isLoading: siteLoading } = useQuery<SitePlan | null>({
    queryKey: ['site-plan', farmId],
    queryFn: () => apiFetch.getSitePlan(farmId),
    enabled: ENV_RECORDS_ENABLED,
  });
  const { data: storedSelection, isLoading: selectionLoading } = useQuery<string | null>({
    queryKey: ['selected-environment', farmId],
    queryFn: () => apiFetch.getSelectedEnvironmentId(farmId),
    enabled: ENV_RECORDS_ENABLED,
  });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  /** Selected target adapter consumed by the 2D editor; its plan maps remain canonical in canonicalPlanRef. */
  const planRef = useRef<PlanState | null>(null);
  const canonicalPlanRef = useRef<PlanState | null>(null);
  const siteRef = useRef<SitePlan | null>(null);
  const environmentRef = useRef<Environment | null>(null);
  const activeTargetRef = useRef<GrowingTargetRef>({ kind: 'floor' });
  const scopeRef = useRef<EditorScope>(ENV_RECORDS_ENABLED ? { kind: 'site' } : { kind: 'legacy' });
  const viewportRef = useRef<Viewport>({ cellPx: 12, offsetX: 24, offsetY: 24, viewW: 800, viewH: 520 });
  const dragRef = useRef<DragState>({
    kind: null,
    before: null,
    changed: false,
    startX: 0,
    startY: 0,
    panClientX: 0,
    panClientY: 0,
    panOffsetX: 0,
    panOffsetY: 0,
  });
  const didInitialFitRef = useRef(false);
  // Last cell a paint gesture stamped (audit DES-002): pointermove samples can
  // skip cells at high zoom, so strokes interpolate between samples.
  const lastPaintRef = useRef<{ x: number; y: number } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ distance: number; midX: number; midY: number } | null>(null);
  const environmentMutationRef = useRef<Promise<Environment> | null>(null);
  const undoRef = useRef<HistoryEntry[]>([]);
  const redoRef = useRef<HistoryEntry[]>([]);
  const spaceHeldRef = useRef(false);
  const canvasFocusedRef = useRef(false);
  const initializedFarmRef = useRef<number | null>(null);

  const [tool, setTool] = useState<Tool>('brush');
  const [activeCropId, setActiveCropId] = useState<number | null>(null);
  const [activeAssetSlug, setActiveAssetSlug] = useState(assetLibrary[0]?.slug ?? '');
  const [brushSize, setBrushSize] = useState<BrushSize>(1);
  const [eraseLayer, setEraseLayer] = useState<EraseLayer>('plants');
  const [rectMode, setRectMode] = useState<RectMode>('plants');
  const [cropSearch, setCropSearch] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [rectPreview, setRectPreview] = useState<RectPreview | null>(null);
  const [lineDraft, setLineDraft] = useState<{ x: number; y: number } | null>(null);
  // DES-009: oversized fills wait here for the PlotDesigner confirm dialog.
  const [pendingFill, setPendingFill] = useState<{ region: Array<[number, number]> } | null>(null);
  const [initialSaveStatus] = useState(() => getPlanSaveStatus(farmId));
  const [saveState, setSaveState] = useState<SaveState>(initialSaveStatus.state);
  const [saveError, setSaveError] = useState<string | null>(initialSaveStatus.error);
  const [savedAt, setSavedAt] = useState<string | null>(initialSaveStatus.savedAt);
  const [scope, setScope] = useState<EditorScope>(ENV_RECORDS_ENABLED ? { kind: 'site' } : { kind: 'legacy' });
  const [sitePlan, setSitePlan] = useState<SitePlan | null>(null);
  const [environment, setEnvironment] = useState<Environment | null>(null);
  const [activeTarget, setActiveTarget] = useState<GrowingTargetRef>({ kind: 'floor' });
  const [rackTierCount, setRackTierCount] = useState(4);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(null);
  const [staleSelectionId, setStaleSelectionId] = useState<string | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [pendingResize, setPendingResize] = useState<{ widthM: number; heightM: number; crops: number; ground: number; equipment: number } | null>(null);
  const [stats, setStats] = useState<PlanStats | null>(null);
  const [pairings, setPairings] = useState<PlanPairing[]>([]);
  const [planVersion, setPlanVersion] = useState(0);
  const [viewportVersion, setViewportVersion] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draftWidth, setDraftWidth] = useState(20);
  const [draftHeight, setDraftHeight] = useState(12);
  const [draftAllowOutsideBeds, setDraftAllowOutsideBeds] = useState(true);
  const [draftSurface, setDraftSurface] = useState<PlanSurface>('outdoor');
  // P0-4: interaction cursors derive from STATE so re-renders track them live.
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  // P0-5 / P1-7 / P1-8: overlay + layer visibility preferences (localStorage-backed).
  const [showSpacing, setShowSpacing] = useState(() => readPref(PREF_KEYS.overlaySpacing, true));
  const [showCompanions, setShowCompanions] = useState(() => readPref(PREF_KEYS.overlayCompanions, false));
  const [showPlants, setShowPlants] = useState(() => readPref(PREF_KEYS.layerPlants, true));
  const [showGround, setShowGround] = useState(() => readPref(PREF_KEYS.layerGround, true));
  // Sim-run 2D overlays (SPEC-GROWTH-VISUAL wave 5): transient (not pref-
  // backed — they only mean something while a run is active). The channel
  // data is pushed in by PlotDesigner (which owns the run controller) via
  // setSimChannels; toggles gate which channels reach the canvas.
  const [showSimMoisture, setShowSimMoisture] = useState(false);
  const [showSimStress, setShowSimStress] = useState(false);
  const [showSimReady, setShowSimReady] = useState(false);
  const [simChannels, setSimChannels] = useState<SimOverlayChannels | undefined>(undefined);
  // 2D photo / aerial sketch tracing underlay (stored locally in IndexedDB per farm).
  const [underlayMeta, setUnderlayMetaState] = useState<UnderlayMeta | null>(null);
  const [underlayImage, setUnderlayImage] = useState<HTMLImageElement | null>(null);
  const [underlayVisible, setUnderlayVisible] = useState(true);
  const [calibratingUnderlay, setCalibratingUnderlay] = useState<{
    p1?: { xM: number; yM: number };
    p2?: { xM: number; yM: number };
  } | null>(null);
  const [terrain, setTerrain] = useState<StoredTerrain | null>(null);
  const [terrainLoading, setTerrainLoading] = useState(false);
  const [terrainError, setTerrainError] = useState<string | null>(null);
  const terrainRequest = useRef<AbortController | null>(null);
  const underlayObjectUrlRef = useRef<string | null>(null);

  scopeRef.current = scope;
  siteRef.current = sitePlan;
  environmentRef.current = environment;
  activeTargetRef.current = activeTarget;

  const syncCanonicalPlan = useCallback((viewPlan: PlanState) => {
    if (ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && environmentRef.current) {
      const current = environmentRef.current;
      const canonical = planWithTarget(current.plan, activeTargetRef.current, viewPlan);
      canonicalPlanRef.current = canonical;
      const updated = { ...current, plan: canonical };
      environmentRef.current = updated;
      if (siteRef.current) {
        const nextSite = siteWithPlanSnapshot(siteRef.current, current.id, canonical);
        siteRef.current = nextSite;
        setSitePlan(nextSite);
      }
      setEnvironment(updated);
      return canonical;
    }
    canonicalPlanRef.current = viewPlan;
    return viewPlan;
  }, []);

  const canPaintCrop = useCallback((key: string, plan = planRef.current) => {
    if (!plan) return false;
    if (!ENV_RECORDS_ENABLED || scopeRef.current.kind === 'legacy') return canPlantAt(plan, key);
    const activeEnvironment = environmentRef.current;
    if (activeTargetRef.current.kind === 'growing-level' && !ASSET_PHYSICS_ENABLED) return false;
    return !!activeEnvironment && canPlantInEnvironment(activeEnvironment, key, plan, activeTargetRef.current);
  }, []);

  const assetAllowed = useCallback((asset: GardenAsset, plan = planRef.current) => {
    if (!plan) return false;
    if (!ENV_RECORDS_ENABLED || scopeRef.current.kind === 'legacy') {
      return !asset.surfaces || asset.surfaces.includes(plan.surface ?? 'outdoor');
    }
    const activeEnvironment = environmentRef.current;
    return !!activeEnvironment && assetAllowedOnEnvironment(asset, activeEnvironment);
  }, []);

  const usableHeightM = environment?.layout?.usableHeightM ?? (environment ? archetypes[environment.archetype].defaultUsableHeightM ?? 2.4 : 2.4);
  const maxRackTiers = Math.max(1, Math.min(8, Math.floor((usableHeightM - 0.7) / 0.45) + 1));
  const assetValidAt = useCallback((asset: GardenAsset, x: number, y: number, plan = planRef.current) => {
    if (!plan || !assetAllowed(asset, plan)) return false;
    if (!ENV_RECORDS_ENABLED || scopeRef.current.kind !== 'env') return true;
    const activeEnvironment = environmentRef.current;
    if (!activeEnvironment) return false;
    if (asset.physics && !ASSET_PHYSICS_ENABLED) return false;
    const fp = footprintCells(asset, plan);
    if (x < 0 || y < 0 || x + fp.cols > planCols(plan) || y + fp.rows > planRows(plan)) return false;
    const target = activeTargetRef.current;
    if (asset.physics?.kind === 'rack' && (target.kind !== 'floor' || rackTierCount > maxRackTiers)) return false;
    if (target.kind === 'growing-level') {
      const space = activeEnvironment.layout?.growingSpaces.find((entry) => entry.id === target.growingSpaceId);
      if (!space) return false;
      const x0 = x * plan.cellM;
      const y0 = y * plan.cellM;
      if (x0 < space.x || y0 < space.y || x0 + fp.cols * plan.cellM > space.x + space.widthM || y0 + fp.rows * plan.cellM > space.y + space.depthM) return false;
    } else {
      const footprint = { x: x * plan.cellM, y: y * plan.cellM, widthM: fp.cols * plan.cellM, depthM: fp.rows * plan.cellM };
      if (asset.physics?.kind !== 'light' && (activeEnvironment.layout?.growingSpaces ?? []).some((space) =>
        space.kind === 'rack' && rectangleOverlaps(footprint, space),
      )) return false;
      for (let yy = y; yy < y + fp.rows; yy++) {
        for (let xx = x; xx < x + fp.cols; xx++) {
          if (cellOverlapsReservedArea(activeEnvironment, cellKey(xx, yy))) return false;
          if ((asset.physics?.kind === 'rack' || asset.physics?.kind === 'soilless') &&
              (plan.planting[cellKey(xx, yy)] !== undefined || plan.ground[cellKey(xx, yy)] !== undefined)) return false;
        }
      }
      if (asset.physics?.kind === 'rack') {
        const footprint = { x: x * plan.cellM, y: y * plan.cellM, widthM: asset.defaultWM, depthM: asset.defaultHM };
        if ((activeEnvironment.instances ?? []).some((instance) => instance.mount.kind === 'floor' && rectangleOverlaps(footprint, instance))) return false;
      }
    }
    return true;
  }, [assetAllowed, maxRackTiers, rackTierCount, usableHeightM]);

  const cropById = useMemo(() => new Map(crops.map((crop) => [crop.id, crop])), [crops]);
  const activeCrop = activeCropId ? cropById.get(activeCropId) ?? null : null;
  const activeAsset = assetBySlug(activeAssetSlug) ?? assetLibrary[0];
  const conflictCells = useMemo(() => conflictCellSet(pairings), [pairings]);
  const targetOptions = useMemo(() => [
    { key: growingTargetKey({ kind: 'floor' }), target: { kind: 'floor' } as GrowingTargetRef, label: 'Floor' },
    ...(environment?.layout?.growingSpaces.flatMap((space) => space.levels.map((level) => ({
      key: growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: level.id }),
      target: { kind: 'growing-level', growingSpaceId: space.id, levelId: level.id } as GrowingTargetRef,
      label: `${space.label} · ${level.label}`,
    }))) ?? []),
  ], [environment]);
  const activeTargetKey = growingTargetKey(activeTarget);
  const activeTargetLabel = targetOptions.find((option) => option.key === activeTargetKey)?.label ?? 'Floor';
  const placementMessage = useMemo(() => {
    if (!ENV_RECORDS_ENABLED || scope.kind !== 'env' || !environment || !hoverKey) return null;
    if (tool === 'brush' && activeCrop && !canPaintCrop(hoverKey)) {
      if (activeTarget.kind === 'growing-level' && !ASSET_PHYSICS_ENABLED) return 'Tier planting is unavailable while asset physics is off.';
      if (cellOverlapsReservedArea(environment, hoverKey)) return 'This cell is reserved for access, an aisle or service space.';
      if (cellOverlapsRack(environment, hoverKey)) return 'This floor cell is occupied by a rack. Choose one of its growing tiers to plant.';
      const groundSlug = planRef.current?.ground[hoverKey];
      const groundAsset = groundSlug ? assetBySlug(groundSlug) : undefined;
      if (groundSlug && !groundAsset?.plantable) return `${groundAsset?.label ?? 'This floor asset'} cannot accept crops.`;
      return 'Place a compatible bed, bench or hydro surface, or enable planting outside beds in Settings.';
    }
    if (tool === 'asset' && activeAsset) {
      const [x, y] = parseKey(hoverKey);
      if (activeAsset.physics && !ASSET_PHYSICS_ENABLED) return 'Physics-enabled equipment editing is off.';
      if (activeAsset.slug === 'plant-rack' && environment.archetype && !archetypes[environment.archetype].tierPlanningAvailable) {
        return 'Rack and tier editing is not available in this world yet.';
      }
      if (!assetAllowed(activeAsset)) return `${activeAsset.label} is not available for this world type.`;
      if (!assetValidAt(activeAsset, x, y)) {
        const footprint = footprintCells(activeAsset, planRef.current!);
        const rectangle = { x: x * environment.cellM, y: y * environment.cellM, widthM: footprint.cols * environment.cellM, depthM: footprint.rows * environment.cellM };
        if (activeTarget.kind === 'floor' && activeAsset.physics?.kind !== 'light' && (environment.layout?.growingSpaces ?? []).some((space) =>
          space.kind === 'rack' && rectangleOverlaps(rectangle, space),
        )) return 'This floor footprint is occupied by a rack; choose a tier to place level-mounted equipment.';
        return 'The full equipment footprint must fit outside reserved areas.';
      }
    }
    if (tool === 'erase' && eraseLayer === 'equipment' && ASSET_PHYSICS_ENABLED) {
      const instance = instanceAtTargetCell(environment, hoverKey, activeTarget);
      if (instance?.slug === 'plant-rack') return 'Remove this rack from Growing systems so its crop loss is previewed first.';
      if (!instance) return 'Point at an installed equipment item to erase it.';
    }
    return null;
  }, [activeAsset, activeCrop, activeTarget, assetAllowed, assetValidAt, canPaintCrop, environment, eraseLayer, hoverKey, scope.kind, tool]);

  const filteredCrops = useMemo(() => {
    const q = cropSearch.trim().toLowerCase();
    if (!q) return crops;
    return crops.filter((crop) =>
      crop.name.toLowerCase().includes(q) ||
      crop.category.toLowerCase().includes(q) ||
      (crop.family ?? '').toLowerCase().includes(q),
    );
  }, [cropSearch, crops]);

  const selectedInfo = useMemo(() => {
    const plan = planRef.current;
    if (!plan || !selectedKey) return null;
    const crop = plan.planting[selectedKey] ? cropById.get(plan.planting[selectedKey]) ?? null : null;
    const asset = plan.ground[selectedKey] ? assetBySlug(plan.ground[selectedKey]) ?? null : null;
    const instance = ENV_RECORDS_ENABLED && environmentRef.current
      ? instanceAtTargetCell(environmentRef.current, selectedKey, activeTargetRef.current)
      : null;
    const [x, y] = parseKey(selectedKey);
    const nearby = new Map<number, Crop>();
    if (crop) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nearbyId = plan.planting[cellKey(x + dx, y + dy)];
          const nearbyCrop = nearbyId ? cropById.get(nearbyId) : null;
          if (nearbyCrop && nearbyCrop.id !== crop.id) nearby.set(nearbyCrop.id, nearbyCrop);
        }
      }
    }
    const nearbyCrops = [...nearby.values()];
    const companions = nearbyCrops.filter((nearbyCrop) => nearbyCrop.slug && crop?.companions?.includes(nearbyCrop.slug));
    const antagonists = nearbyCrops.filter((nearbyCrop) => nearbyCrop.slug && crop?.antagonists?.includes(nearbyCrop.slug));
    const sameCropCells = crop
      ? Object.values(plan.planting).filter((id) => id === crop.id).length
      : 0;
    return {
      x,
      y,
      crop,
      plantedAt: plan.plantedAt?.[selectedKey] ?? null,
      sameCropCells,
      asset,
      instance,
      instanceAsset: instance ? assetBySlug(instance.slug) ?? null : null,
      plantable: canPaintCrop(selectedKey, plan),
      companions,
      antagonists,
    };
  }, [activeTarget, canPaintCrop, cropById, environment, planVersion, selectedKey]);

  // P0-5: spacing-violation overlay source set, recomputed only when the plan,
  // the catalog map, or the toggle changes.
  const spacingViolations = useMemo(() => {
    if (!showSpacing) return null;
    const plan = planRef.current;
    if (!plan) return null;
    return spacingViolationSet(plan, cropById);
  }, [cropById, planVersion, showSpacing]);

  // P1-7: companion halos for the active crop, falling back to the selected
  // cell's crop when no palette crop is active.
  const companionHalos = useMemo(() => {
    if (!showCompanions) return null;
    const plan = planRef.current;
    if (!plan) return null;
    const fallbackCropId = selectedKey ? plan.planting[selectedKey] : undefined;
    const cropId = activeCropId ?? fallbackCropId;
    if (cropId === undefined || cropId === null) return null;
    return companionSetsFor(cropId, plan);
  }, [activeCropId, planVersion, selectedKey, showCompanions]);

  // P0-1 / P1-3: ghost preview cells — brush square, asset footprint, erase
  // targets, or the in-flight Bresenham line draft.
  const ghost = useMemo(() => {
    if (isPanning || spaceHeld) return null;
    const plan = planRef.current;
    if (!plan) return null;
    const cols = planCols(plan);
    const rows = planRows(plan);
    const inBounds = (x: number, y: number) => x >= 0 && y >= 0 && x < cols && y < rows;

    if (lineDraft && hoverKey) {
      const [hx, hy] = parseKey(hoverKey);
      const cells = bresenhamCells(lineDraft.x, lineDraft.y, hx, hy)
        .filter(([x, y]) => inBounds(x, y));
      if (cells.length > 0) {
        const color = rectMode === 'erase'
          ? ERASE_GHOST_COLOR
          : rectMode === 'asset'
            ? activeAsset?.colorHex ?? ERASE_GHOST_COLOR
            : activeCrop?.colorHex ?? '#22c55e';
        return { cells, colorHex: color };
      }
    }

    if (!hoverKey) return null;
    const [hx, hy] = parseKey(hoverKey);
    const squareCells = (size: BrushSize) => {
      const half = Math.floor(size / 2);
      const cells: Array<[number, number]> = [];
      for (let dy = -half; dy <= half; dy++) {
        for (let dx = -half; dx <= half; dx++) {
          if (inBounds(hx + dx, hy + dy)) cells.push([hx + dx, hy + dy]);
        }
      }
      return cells;
    };

    if (tool === 'brush' && activeCrop) {
      // Truthful preview (audit DES-001): the mutation path silently rejects
      // non-plantable cells (canPlantAt), so the ghost must not promise paint
      // there — an empty ghost renders nothing and the no-op click is
      // self-explanatory instead of a silent failure.
      const cells = squareCells(brushSize).filter(([x, y]) => canPaintCrop(cellKey(x, y), plan));
      return { cells, colorHex: activeCrop.colorHex };
    }
    if (tool === 'asset' && activeAsset) {
      const fp = footprintCells(activeAsset, plan);
      const cells: Array<[number, number]> = [];
      for (let y = hy; y < hy + fp.rows; y++) {
        for (let x = hx; x < hx + fp.cols; x++) {
          if (inBounds(x, y)) cells.push([x, y]);
        }
      }
      return { cells, colorHex: assetValidAt(activeAsset, hx, hy, plan) ? activeAsset.colorHex : ERASE_GHOST_COLOR };
    }
    if (tool === 'erase') {
      return { cells: squareCells(brushSize), colorHex: ERASE_GHOST_COLOR };
    }
    return null;
  }, [activeAsset, activeCrop, assetValidAt, brushSize, canPaintCrop, hoverKey, isPanning, lineDraft, planVersion, rectMode, spaceHeld, tool]);

  const updateStats = useCallback((plan: PlanState) => {
    setStats(computeStats(plan, crops));
    setPairings(findPairings(plan, crops));
  }, [crops]);

  const underlayOption = useMemo<UnderlayRenderOptions | null>(() => {
    if (!underlayVisible || !underlayImage || !underlayMeta) return null;
    return {
      image: underlayImage,
      opacity: underlayMeta.opacity,
      widthM: underlayMeta.naturalWidth * underlayMeta.scaleMetersPerPx,
      heightM: underlayMeta.naturalHeight * underlayMeta.scaleMetersPerPx,
      offsetXM: underlayMeta.offsetXM,
      offsetYM: underlayMeta.offsetYM,
      rotationDeg: underlayMeta.rotationDeg,
    };
  }, [underlayImage, underlayMeta, underlayVisible]);

  const underlayCacheKey = underlayOption && underlayMeta
    ? `${underlayMeta.fetchedAt ?? ''}|${underlayMeta.filename}|${underlayMeta.opacity}|${underlayMeta.scaleMetersPerPx}|${underlayMeta.offsetXM}|${underlayMeta.offsetYM}|${underlayMeta.rotationDeg}|${underlayMeta.naturalWidth}x${underlayMeta.naturalHeight}`
    : '';

  const cropArtCacheKey = cropArt.cacheKey;

  const overlayOpts = useMemo(
    () => ({
      ghost,
      spacingViolations,
      companionHalos,
      layers: { plants: showPlants, ground: showGround },
      // Sim overlays stay OFF unless toggled AND channels were pushed in.
      simMoisture: showSimMoisture ? simChannels?.moisture ?? null : null,
      simStress: showSimStress ? simChannels?.stress ?? null : null,
      simReady: showSimReady ? simChannels?.ready ?? null : null,
      underlay: underlayOption,
      cropArt: cropArt.decodedAtlas,
    }),
    [companionHalos, cropArt.decodedAtlas, ghost, showGround, showPlants, spacingViolations, showSimMoisture, showSimStress, showSimReady, simChannels, underlayOption],
  );

  const staticLayerRef = useRef<{
    canvas: HTMLCanvasElement;
    planRef: PlanState | null;
    planVersion: number;
    viewportKey: string;
    theme: 'light' | 'dark';
    surface: PlanSurface;
    archetype: string;
    cropById: Map<number, Crop>;
    conflictCells: Set<string>;
    spacingViolations: Set<string> | null;
    companionHalos: { good?: Set<string>; bad?: Set<string> } | null;
    showGround: boolean;
    showPlants: boolean;
    simMoisture: Map<string, number> | null;
    simStress: Map<string, number> | null;
    simReady: Set<string> | null;
    underlayCacheKey: string;
    cropArtCacheKey: string;
  } | null>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const plan = planRef.current;
    if (!canvas || !plan) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const viewport = viewportRef.current;
    const surface = environment?.archetype ? LEGACY_SURFACE_FOR_ARCHETYPE[environment.archetype] : plan.surface ?? 'outdoor';
    const archetypeKey = environment?.archetype ?? '';
    const opts: RenderOptions = {
      ...viewport,
      cropById,
      conflictCells,
      hoverKey,
      rectPreview,
      theme,
      surface,
      ...(environment ? { background: archetypes[environment.archetype].bg } : {}),
      ...overlayOpts,
    };

    const viewportKey = `${viewport.cellPx}|${viewport.offsetX}|${viewport.offsetY}|${viewport.viewW}|${viewport.viewH}|${canvas.width}|${canvas.height}`;
    let cache = staticLayerRef.current;
    const cacheValid = cache !== null
      && cache.planRef === plan
      && cache.planVersion === planVersion
      && cache.viewportKey === viewportKey
      && cache.theme === theme
      && cache.surface === surface
      && cache.archetype === archetypeKey
      && cache.cropById === cropById
      && cache.conflictCells === conflictCells
      && cache.spacingViolations === (overlayOpts.spacingViolations ?? null)
      && cache.companionHalos === (overlayOpts.companionHalos ?? null)
      && cache.showGround === (overlayOpts.layers?.ground !== false)
      && cache.showPlants === (overlayOpts.layers?.plants !== false)
      && cache.simMoisture === (overlayOpts.simMoisture ?? null)
      && cache.simStress === (overlayOpts.simStress ?? null)
      && cache.simReady === (overlayOpts.simReady ?? null)
      && cache.underlayCacheKey === underlayCacheKey
      && cache.cropArtCacheKey === cropArtCacheKey;

    if (!cacheValid) {
      const offscreen = cache?.canvas ?? document.createElement('canvas');
      if (offscreen.width !== canvas.width || offscreen.height !== canvas.height) {
        offscreen.width = canvas.width;
        offscreen.height = canvas.height;
      }
      const octx = offscreen.getContext('2d');
      if (octx) {
        const dpr = viewport.viewW > 0 ? canvas.width / viewport.viewW : 1;
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawPlanStatic(octx, plan, opts);
        cache = {
          canvas: offscreen,
          planRef: plan,
          planVersion,
          viewportKey,
          theme,
          surface,
          archetype: archetypeKey,
          cropById,
          conflictCells,
          spacingViolations: overlayOpts.spacingViolations ?? null,
          companionHalos: overlayOpts.companionHalos ?? null,
          showGround: overlayOpts.layers?.ground !== false,
          showPlants: overlayOpts.layers?.plants !== false,
          simMoisture: overlayOpts.simMoisture ?? null,
          simStress: overlayOpts.simStress ?? null,
          simReady: overlayOpts.simReady ?? null,
          underlayCacheKey,
          cropArtCacheKey,
        };
        staticLayerRef.current = cache;
      }
    }

    if (cache) {
      // Blit cached static plan at native backing resolution (0.1ms GPU copy),
      // then draw only transient hover/rect/ghost overlays in CSS pixel space.
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(cache.canvas, 0, 0);
      ctx.restore();
      drawPlanInteractive(ctx, plan, opts);
    } else {
      drawPlanStatic(ctx, plan, opts);
      drawPlanInteractive(ctx, plan, opts);
    }
  }, [conflictCells, cropArtCacheKey, cropById, environment, hoverKey, overlayOpts, planVersion, rectPreview, theme, underlayCacheKey]);

  const fitToView = useCallback(() => {
    const plan = planRef.current;
    if (!plan) return;
    const viewport = viewportRef.current;
    const rect = shellRef.current?.getBoundingClientRect();
    const hasLiveRect = Boolean(rect && rect.width > 0 && rect.height > 0);
    const viewW = hasLiveRect ? Math.max(320, Math.floor(rect!.width)) : viewport.viewW;
    const viewH = hasLiveRect ? Math.max(320, Math.floor(rect!.height)) : viewport.viewH;
    const canvas = canvasRef.current;
    if (hasLiveRect && canvas && (canvas.width !== viewW || canvas.height !== viewH)) {
      canvas.width = viewW;
      canvas.height = viewH;
    }
    const cols = Math.max(1, planCols(plan));
    const rows = Math.max(1, planRows(plan));
    // On narrow portrait viewports, the bottom status/zoom bar wraps onto two
    // rows (~80px tall). Optically center inside the unobstructed height when
    // the plan fits comfortably above it; keep overflow centered symmetrically.
    const bottomInset = viewW < 640 ? 80 : 0;
    const usableH = Math.max(120, viewH - bottomInset);
    const fitPx = Math.max(MIN_FIT_PX, Math.min((viewW - 48) / cols, (usableH - 48) / rows));
    const level = ZOOM_LEVELS.reduce((best, levelPx) =>
      Math.abs(levelPx - fitPx) < Math.abs(best - fitPx) ? levelPx : best,
    ZOOM_LEVELS[0]);
    const cellPx = Math.max(MIN_FIT_PX, Math.min(36, Math.min(level, fitPx)));
    const planH = rows * cellPx;
    const centerH = bottomInset > 0 && planH <= usableH - 16 ? usableH : viewH;
    viewportRef.current = {
      ...viewport,
      viewW,
      viewH,
      cellPx,
      // Centered offsets: when the floored zoom makes the plan overflow the
      // viewport, offsets go negative symmetrically so overflow is centered.
      offsetX: Math.round((viewW - cols * cellPx) / 2),
      offsetY: Math.round((centerH - planH) / 2),
    };
    setViewportVersion((v) => v + 1);
  }, []);

  // P0-2: single zoom primitive — every entry point (wheel, buttons, reset)
  // anchors through this so the math is identical by construction.
  const applyZoom = useCallback((nextCellPx: number, anchorX?: number, anchorY?: number) => {
    const viewport = viewportRef.current;
    const oldCellPx = viewport.cellPx;
    if (nextCellPx === oldCellPx || nextCellPx <= 0) return;
    const canvas = canvasRef.current;
    const px = anchorX ?? (canvas ? canvas.width / 2 : viewport.viewW / 2);
    const py = anchorY ?? (canvas ? canvas.height / 2 : viewport.viewH / 2);
    const worldX = (px - viewport.offsetX) / oldCellPx;
    const worldY = (py - viewport.offsetY) / oldCellPx;
    viewportRef.current = {
      ...viewport,
      cellPx: nextCellPx,
      offsetX: px - worldX * nextCellPx,
      offsetY: py - worldY * nextCellPx,
    };
    setViewportVersion((v) => v + 1);
  }, []);

  const stepZoomLadder = useCallback((direction: 1 | -1, anchorX?: number, anchorY?: number) => {
    const oldCellPx = viewportRef.current.cellPx;
    let oldIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    ZOOM_LEVELS.forEach((levelPx, index) => {
      const distance = Math.abs(levelPx - oldCellPx);
      if (distance < bestDistance) {
        bestDistance = distance;
        oldIndex = index;
      }
    });
    const nextIndex = Math.min(ZOOM_LEVELS.length - 1, Math.max(0, oldIndex + direction));
    const nextCellPx = ZOOM_LEVELS[nextIndex];
    if (nextCellPx === oldCellPx) return;
    applyZoom(nextCellPx, anchorX, anchorY);
  }, [applyZoom]);

  const zoomIn = useCallback(() => stepZoomLadder(1), [stepZoomLadder]);
  const zoomOut = useCallback(() => stepZoomLadder(-1), [stepZoomLadder]);
  const zoomReset = useCallback(() => applyZoom(ZOOM_BASE_PX), [applyZoom]);
  const zoomFit = fitToView;

  const updateSiteCache = useCallback((nextSite: SitePlan | null) => {
    const copy = nextSite ? cloneSite(nextSite) : null;
    siteRef.current = copy;
    setSitePlan(copy);
    queryClient.setQueryData(['site-plan', farmId], copy);
  }, [farmId, queryClient]);

  const applySavedPlan = useCallback((environmentId: string | null, saved: PlanState) => {
    if (environmentId === null) {
      canonicalPlanRef.current = saved;
      queryClient.setQueryData(['plan', farmId], saved);
      if (scopeRef.current.kind === 'legacy' && !dragRef.current.kind) planRef.current = clonePlan(saved);
      return;
    }
    queryClient.setQueryData(['plan', farmId, environmentId], saved);
    const site = siteRef.current;
    if (!site) return;
    const source = site.environments.find((entry) => entry.id === environmentId);
    if (!source) return;
    const updated = { ...source, plan: clonePlan(saved) };
    const nextSite = { ...site, environments: site.environments.map((entry) => entry.id === environmentId ? updated : entry) };
    updateSiteCache(nextSite);
    if (environmentRef.current?.id === environmentId) {
      environmentRef.current = cloneEnvironment(updated);
      setEnvironment(cloneEnvironment(updated));
      canonicalPlanRef.current = clonePlan(saved);
      if (!dragRef.current.kind) planRef.current = clonePlan(planForTarget(saved, activeTargetRef.current));
    }
  }, [farmId, queryClient, updateSiteCache]);

  useEffect(() => {
    const syncSaveState = (detail: Pick<PlanSaveEventDetail, 'state' | 'savedAt' | 'error'>) => {
      setSaveState(detail.state);
      setSavedAt(detail.savedAt);
      setSaveError(detail.error);
    };
    const onPlanSaveState = (event: Event) => {
      const detail = (event as CustomEvent<PlanSaveEventDetail>).detail;
      if (detail.farmId !== farmId) return;
      syncSaveState(detail);
      if (detail.acknowledgement?.current) {
        applySavedPlan(detail.acknowledgement.target.environmentId, detail.acknowledgement.saved);
      }
      if (detail.state === 'error' && detail.error) toast.error(detail.error);
    };
    syncSaveState(getPlanSaveStatus(farmId));
    window.addEventListener('plan-save-state', onPlanSaveState);
    return () => window.removeEventListener('plan-save-state', onPlanSaveState);
  }, [applySavedPlan, farmId]);

  useEffect(() => () => { void flushPendingPlanSaves(); }, []);

  const flushAutosave = useCallback(() => flushPendingPlanSaves(), []);

  const scheduleAutosave = useCallback((nextPlan: PlanState) => {
    const target = {
      farmId: nextPlan.farmId,
      environmentId: scopeRef.current.kind === 'env' ? scopeRef.current.id : null,
    };
    return stagePlanSave(target, clonePlan(syncCanonicalPlan(nextPlan)));
  }, [syncCanonicalPlan]);

  const getPendingWorkSnapshot = useCallback(
    () => getPendingPlanWorkSnapshot(farmId),
    [farmId],
  );

  const snapshotPlanHistory = useCallback((plan: PlanState): HistoryEntry | null => {
    const activeEnvironment = environmentRef.current;
    if (scopeRef.current.kind === 'env' && activeEnvironment) {
      const canonical = planWithTarget(activeEnvironment.plan, activeTargetRef.current, plan);
      return { kind: 'environment', id: activeEnvironment.id, snapshot: { ...cloneEnvironment(activeEnvironment), plan: clonePlan(canonical) }, target: activeTargetRef.current };
    }
    if (scopeRef.current.kind === 'legacy') return { kind: 'legacy', snapshot: clonePlan(plan) };
    return null;
  }, []);

  const pushUndo = useCallback((entry: HistoryEntry | null) => {
    if (!entry) return;
    undoRef.current = [...undoRef.current, entry].slice(-HISTORY_LIMIT);
    redoRef.current = [];
    setHistoryVersion((version) => version + 1);
  }, []);

  const commitEnvironment = useCallback(async (
    nextEnvironment: Environment,
    recordHistory = true,
    beforeOverride?: Environment,
    historyTarget: GrowingTargetRef = activeTargetRef.current,
  ) => {
    if (!await flushAutosave()) throw new Error('The pending plan save failed. Retry it before saving growing-world settings.');
    const currentSite = siteRef.current;
    const before = beforeOverride ?? currentSite?.environments.find((entry) => entry.id === nextEnvironment.id) ?? environmentRef.current;
    const beforeSnapshot = before ? cloneEnvironment(before) : null;
    const proposed = cloneEnvironment(nextEnvironment);
    if (recordHistory) proposed.plan.updatedAt = new Date().toISOString();
    const saved = await apiFetch.saveEnvironment(proposed);
    if (recordHistory && beforeSnapshot) pushUndo({ kind: 'environment', id: beforeSnapshot.id, snapshot: beforeSnapshot, target: historyTarget });
    const sourceSite = siteRef.current ?? emptySite(farmId);
    const nextSite = {
      ...sourceSite,
      environments: sourceSite.environments.map((entry) => entry.id === saved.id ? saved : entry),
    };
    updateSiteCache(nextSite);
    if (environmentRef.current?.id === saved.id) {
      environmentRef.current = cloneEnvironment(saved);
      setEnvironment(cloneEnvironment(saved));
      canonicalPlanRef.current = clonePlan(saved.plan);
      const view = planForTarget(saved.plan, activeTargetRef.current);
      planRef.current = clonePlan(view);
      updateStats(view);
      setPlanVersion((version) => version + 1);
    }
    return saved;
  }, [farmId, flushAutosave, pushUndo, updateSiteCache, updateStats]);

  const commitSite = useCallback(async (nextSite: SitePlan, recordHistory = true) => {
    if (!await flushAutosave()) throw new Error('The pending plan save failed. Retry it before saving site changes.');
    const before = recordHistory ? cloneSite(siteRef.current ?? emptySite(farmId)) : null;
    const saved = await apiFetch.saveSitePlan(cloneSite(nextSite));
    if (before) pushUndo({ kind: 'site', snapshot: before, selectedEnvironmentId });
    updateSiteCache(saved);
    return saved;
  }, [farmId, flushAutosave, pushUndo, selectedEnvironmentId, updateSiteCache]);

  const replacePlan = useCallback((nextPlan: PlanState, options: { save?: boolean; recordHistory?: PlanState } = {}) => {
    planRef.current = nextPlan;
    if (environmentRef.current && scopeRef.current.kind === 'env') {
      syncCanonicalPlan(nextPlan);
    }
    // The plan under a pending fill confirm just changed (undo/redo/template)
    // — a stale region must never commit onto it.
    setPendingFill(null);
    updateStats(nextPlan);
    setPlanVersion((v) => v + 1);
    if (options.recordHistory) pushUndo(snapshotPlanHistory(options.recordHistory));
    return options.save ? scheduleAutosave(nextPlan) : null;
  }, [pushUndo, scheduleAutosave, snapshotPlanHistory, syncCanonicalPlan, updateStats]);

  const applyTemplate = useCallback(async (tpl: GardenTemplate, recordHistory = true) => {
    const plan = planRef.current;
    if (!plan) return false;
    const activeEnvironment = environmentRef.current;
    const isEnvironmentScope = ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && activeEnvironment;
    if (isEnvironmentScope) {
      const profile = planningProfiles[archetypes[activeEnvironment.archetype].planningProfile];
      if (!profile.compatibleTemplates.includes(tpl.id) || !tpl.archetypes.includes(activeEnvironment.archetype)) {
        toast.error(`“${tpl.name}” is not compatible with ${archetypes[activeEnvironment.archetype].label}.`);
        return false;
      }
      if (!archetypes[activeEnvironment.archetype].tierPlanningAvailable &&
          (tpl.growingSpaces ?? []).some((space) => space.kind === 'rack' && space.levels.length > 1)) {
        toast.error('This layout contains rack planting. Tier planning is unavailable for this world yet.');
        return false;
      }
      const floorKeys = [...Object.keys(tpl.ground), ...Object.keys(tpl.planting)];
      const requiredWidth = Math.max(tpl.widthM ?? 0,
        ...floorKeys.map((key) => (parseKey(key)[0] + 1) * plan.cellM),
        ...(tpl.growingSpaces ?? []).map((space) => space.x + space.widthM),
        ...(tpl.instances ?? []).map((instance) => instance.x + instance.widthM));
      const requiredHeight = Math.max(tpl.heightM ?? 0,
        ...floorKeys.map((key) => (parseKey(key)[1] + 1) * plan.cellM),
        ...(tpl.growingSpaces ?? []).map((space) => space.y + space.depthM),
        ...(tpl.instances ?? []).map((instance) => instance.y + instance.depthM));
      if (requiredWidth > plan.widthM || requiredHeight > plan.heightM) {
        toast.error(`“${tpl.name}” needs at least ${requiredWidth.toFixed(2)} m × ${requiredHeight.toFixed(2)} m. Resize the world before applying it.`);
        return false;
      }
      const withinBounds = (rect: { x: number; y: number; widthM: number; depthM: number }) =>
        rect.x >= 0 && rect.y >= 0 && rect.x + rect.widthM <= plan.widthM && rect.y + rect.depthM <= plan.heightM;
      const spaces = tpl.growingSpaces ?? [];
      const invalidTarget = (tpl.targets ?? []).some((target) => {
        const space = spaces.find((entry) => entry.id === target.growingSpaceId);
        if (!space || !space.levels.some((level) => level.id === target.levelId)) return true;
        return Object.keys(target.planting).some((key) => {
          const [x, y] = parseKey(key);
          const x0 = x * plan.cellM;
          const y0 = y * plan.cellM;
          return !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 ||
            x0 < space.x || y0 < space.y || x0 + plan.cellM > space.x + space.widthM || y0 + plan.cellM > space.y + space.depthM;
        });
      });
      const invalidMount = (tpl.instances ?? []).some((instance) => {
        const mount = instance.mount;
        if (mount.kind !== 'growing-level') return false;
        const space = spaces.find((entry) => entry.id === mount.growingSpaceId);
        return !space || !space.levels.some((level) => level.id === mount.levelId);
      });
      const invalidFootprint = spaces.some((space) => !withinBounds(space)) ||
        (tpl.instances ?? []).some((instance) => !withinBounds(instance));
      const invalidFloorCell = floorKeys.some((key) => {
        const [x, y] = parseKey(key);
        return !Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= planCols(plan) || y >= planRows(plan);
      });
      if (invalidFootprint || invalidFloorCell) {
        toast.error(`“${tpl.name}” does not fit inside this world. Resize the world before applying it.`);
        return false;
      }
      if (invalidTarget || invalidMount) {
        toast.error(`“${tpl.name}” has an invalid growing-space target or equipment mount.`);
        return false;
      }
      if (spaces.some((space) => rectangleOverlapsReservedArea(activeEnvironment, space)) ||
          floorKeys.some((key) => cellOverlapsReservedArea(activeEnvironment, key)) ||
          (tpl.instances ?? []).some((instance) => instance.mount.kind === 'floor' && instanceOverlapsReservedArea(activeEnvironment, instance))) {
        toast.error(`“${tpl.name}” uses a reserved aisle, service area or access opening in this world.`);
        return false;
      }
      const materialized = environmentForTemplate(activeEnvironment, tpl, crops);
      await commitEnvironment(materialized.environment, recordHistory, cloneEnvironment(activeEnvironment), activeTargetRef.current);
      fitToView();
      toast.success(materialized.skippedCrops > 0
        ? `Applied “${tpl.name}” · ${materialized.skippedCrops} unknown crop${materialized.skippedCrops === 1 ? '' : 's'} skipped`
        : `Applied “${tpl.name}”`);
      return true;
    }
    if ((tpl.growingSpaces?.length ?? 0) > 0 || (tpl.instances?.length ?? 0) > 0 || (tpl.targets?.length ?? 0) > 0) {
      toast.error('This starter needs a growing-world record to save its equipment and growing levels.');
      return false;
    }
    const planIsEmpty = Object.keys(plan.planting).length === 0 && Object.keys(plan.ground).length === 0;
    // An empty canvas adopts the template's declared size so the starter opens
    // at a comfortable scale; an existing canvas never shrinks below its own size.
    const widthM = planIsEmpty && tpl.widthM ? tpl.widthM : Math.max(plan.widthM, tpl.widthM ?? 0);
    const heightM = planIsEmpty && tpl.heightM ? tpl.heightM : Math.max(plan.heightM, tpl.heightM ?? 0);
    const cols = planCols({ ...plan, widthM });
    const rows = planRows({ ...plan, heightM });
    const inBounds = (key: string) => {
      const [x, y] = parseKey(key);
      return x >= 0 && y >= 0 && x < cols && y < rows;
    };
    const { plan: templatedPlan, skippedCrops } = planForTemplate(plan, tpl, crops);
    // Center the template bounding box so a starter lands front-and-centre
    // instead of pinned to the top-left corner of a larger canvas.
    const templateKeys = [...Object.keys(tpl.ground), ...Object.keys(tpl.planting)];
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const key of templateKeys) {
      const [x, y] = parseKey(key);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    const spanCols = templateKeys.length > 0 ? maxX - minX + 1 : 0;
    const spanRows = templateKeys.length > 0 ? maxY - minY + 1 : 0;
    const dx = spanCols > 0 && spanCols < cols ? Math.floor((cols - spanCols) / 2) - minX : 0;
    const dy = spanRows > 0 && spanRows < rows ? Math.floor((rows - spanRows) / 2) - minY : 0;
    if (dx !== 0 || dy !== 0) {
      const shift = (key: string) => {
        const [x, y] = parseKey(key);
        return cellKey(x + dx, y + dy);
      };
      templatedPlan.ground = Object.fromEntries(Object.entries(templatedPlan.ground).map(([key, slug]) => [shift(key), slug]));
      templatedPlan.planting = Object.fromEntries(Object.entries(templatedPlan.planting).map(([key, id]) => [shift(key), id]));
      templatedPlan.plantedAt = Object.fromEntries(Object.entries(templatedPlan.plantedAt ?? {}).map(([key, stamp]) => [shift(key), stamp]));
    }
    for (const key of Object.keys(templatedPlan.ground)) if (!inBounds(key)) delete templatedPlan.ground[key];
    for (const key of Object.keys(templatedPlan.planting)) if (!inBounds(key)) {
      delete templatedPlan.planting[key];
      delete templatedPlan.plantedAt?.[key];
    }
    const next = { ...templatedPlan, widthM, heightM, ...(!isEnvironmentScope && tpl.surface ? { surface: tpl.surface } : {}) };
    replacePlan(next, { save: true, recordHistory: clonePlan(plan) });
    // Frame the applied starter immediately — the user should see the garden,
    // not a small cluster off in a corner of the canvas.
    fitToView();
    toast.success(skippedCrops > 0
      ? `Applied “${tpl.name}” · ${skippedCrops} unknown crop${skippedCrops === 1 ? '' : 's'} skipped`
      : `Applied “${tpl.name}”`);
    return true;
  }, [commitEnvironment, crops, fitToView, replacePlan]);

  const getCellFromEvent = useCallback((event: Pick<ReactPointerEvent<HTMLCanvasElement>, 'clientX' | 'clientY'>) => {
    const canvas = canvasRef.current;
    const plan = planRef.current;
    if (!canvas || !plan) return null;
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const px = (event.clientX - rect.left) * scaleX;
    const py = (event.clientY - rect.top) * scaleY;
    const viewport = viewportRef.current;
    const x = Math.floor((px - viewport.offsetX) / viewport.cellPx);
    const y = Math.floor((py - viewport.offsetY) / viewport.cellPx);
    if (x < 0 || y < 0 || x >= planCols(plan) || y >= planRows(plan)) return null;
    return { x, y, key: cellKey(x, y), px, py };
  }, []);

  // `mode` lets the line tool reuse the exact same payload writers (brush /
  // asset footprint / erase-layer) without touching tool state.
  const mutateCell = useCallback((x: number, y: number, mode: Tool = tool): boolean => {
    const plan = planRef.current;
    if (!plan || x < 0 || y < 0 || x >= planCols(plan) || y >= planRows(plan)) return false;
    const key = cellKey(x, y);
    if (mode === 'brush') {
      if (!activeCropId || !canPaintCrop(key, plan) || plan.planting[key] === activeCropId) return false;
      plan.planting[key] = activeCropId;
      stampPlantedAt(plan, key);
      return true;
    }
    if (mode === 'erase') {
      if (eraseLayer === 'equipment') {
        const current = environmentRef.current;
        if (!ASSET_PHYSICS_ENABLED || !current || scopeRef.current.kind !== 'env') return false;
        const instance = instanceAtTargetCell(current, key, activeTargetRef.current);
        if (!instance || instance.slug === 'plant-rack') return false;
        const updated: Environment = {
          ...current,
          instances: (current.instances ?? []).filter((item) => item.id !== instance.id),
        };
        environmentRef.current = updated;
        setEnvironment(updated);
        dragRef.current.environmentChanged = true;
        return true;
      }
      if (eraseLayer === 'plants') {
        if (!plan.planting[key]) return false;
        delete plan.planting[key];
        clearPlantedAt(plan, key);
        return true;
      }
      if (!plan.ground[key]) return false;
      delete plan.ground[key];
      if (!canPaintCrop(key, plan)) {
        delete plan.planting[key];
        clearPlantedAt(plan, key);
      }
      return true;
    }
    if (mode === 'asset' && activeAsset && assetValidAt(activeAsset, x, y, plan)) {
      if (ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && activeAsset.physics) {
        const current = environmentRef.current;
        if (!current) return false;
        const footprint = footprintCells(activeAsset, plan);
        const widthM = footprint.cols * plan.cellM;
        const depthM = footprint.rows * plan.cellM;
        const instanceId = editorId('instance');
        const target = activeTargetRef.current;
        const mount = activeAsset.physics.kind === 'rack'
          ? { kind: 'floor' as const }
          : target.kind === 'growing-level'
            ? target
            : activeAsset.physics.kind === 'soilless'
              ? { kind: 'floor' as const }
              : { kind: 'environment' as const };
        const instance = {
          id: instanceId,
          slug: activeAsset.slug,
          x: x * plan.cellM,
          y: y * plan.cellM,
          widthM,
          depthM,
          mount,
        };
        let layout = current.layout ?? { access: [], reservations: [], growingSpaces: [] };
        if (activeAsset.physics.kind === 'rack') {
          const spaceId = instanceId;
          const label = `Rack ${layout.growingSpaces.filter((space) => space.kind === 'rack').length + 1}`;
          layout = {
            ...layout,
            growingSpaces: [...layout.growingSpaces, {
              id: spaceId,
              label,
              kind: 'rack',
              x: instance.x,
              y: instance.y,
              widthM,
              depthM,
              levels: Array.from({ length: rackTierCount }, (_, index) => ({
                id: `${spaceId}:level:${index + 1}`,
                label: `Tier ${index + 1}`,
                elevationM: 0.25 + index * 0.45,
                clearanceM: 0.45,
              })),
            }],
          };
        }
        const updated: Environment = {
          ...current,
          layout,
          instances: [...(current.instances ?? []), instance],
        };
        environmentRef.current = updated;
        setEnvironment(updated);
        dragRef.current.environmentChanged = true;
        return true;
      }
      let changed = false;
      const fp = footprintCells(activeAsset, plan);
      for (let yy = y; yy < y + fp.rows; yy++) {
        for (let xx = x; xx < x + fp.cols; xx++) {
          if (xx < 0 || yy < 0 || xx >= planCols(plan) || yy >= planRows(plan)) continue;
          const k = cellKey(xx, yy);
          if (plan.ground[k] !== activeAsset.slug) {
            plan.ground[k] = activeAsset.slug;
            changed = true;
          }
          if (!activeAsset.plantable && plan.planting[k]) {
            delete plan.planting[k];
            clearPlantedAt(plan, k);
            changed = true;
          }
        }
      }
      return changed;
    }
    return false;
  }, [activeAsset, activeCropId, assetValidAt, canPaintCrop, eraseLayer, rackTierCount, setEnvironment, tool]);

  const applyBrushAt = useCallback((x: number, y: number) => {
    const radius = tool === 'brush' || tool === 'erase' ? Math.floor(brushSize / 2) : 0;
    let changed = false;
    for (let yy = y - radius; yy <= y + radius; yy++) {
      for (let xx = x - radius; xx <= x + radius; xx++) {
        changed = mutateCell(xx, yy) || changed;
      }
    }
    if (changed && planRef.current) {
      dragRef.current.changed = true;
      syncCanonicalPlan(planRef.current);
      updateStats(planRef.current);
      setPlanVersion((v) => v + 1);
    }
  }, [brushSize, mutateCell, syncCanonicalPlan, tool, updateStats]);

  const applyRect = useCallback((x0: number, y0: number, x1: number, y1: number): boolean => {
    const plan = planRef.current;
    if (!plan) return false;
    const left = Math.max(0, Math.min(x0, x1));
    const right = Math.min(planCols(plan) - 1, Math.max(x0, x1));
    const top = Math.max(0, Math.min(y0, y1));
    const bottom = Math.min(planRows(plan) - 1, Math.max(y0, y1));
    let changed = false;
    if (rectMode === 'asset' && activeAsset?.physics) {
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) changed = mutateCell(x, y, 'asset') || changed;
      }
      return changed;
    }
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const key = cellKey(x, y);
        if (rectMode === 'plants') {
          if (!activeCropId || !canPaintCrop(key, plan) || plan.planting[key] === activeCropId) continue;
          plan.planting[key] = activeCropId;
          stampPlantedAt(plan, key);
          changed = true;
        } else if (rectMode === 'asset' && activeAsset && assetAllowed(activeAsset, plan)) {
          if (plan.ground[key] !== activeAsset.slug) {
            if (!ENV_RECORDS_ENABLED || scopeRef.current.kind !== 'env' || !environmentRef.current ||
                (!cellOverlapsReservedArea(environmentRef.current, key) && !cellOverlapsRack(environmentRef.current, key))) {
              plan.ground[key] = activeAsset.slug;
              changed = true;
            }
          }
          if (!activeAsset.plantable && plan.planting[key]) {
            delete plan.planting[key];
            clearPlantedAt(plan, key);
            changed = true;
          }
        }
      }
    }
    return changed;
  }, [activeAsset, activeCropId, assetAllowed, canPaintCrop, mutateCell, rectMode]);

  // P1-3: commit the line stroke — payload applied along the Bresenham cells.
  const applyLineCells = useCallback((x0: number, y0: number, x1: number, y1: number): boolean => {
    const plan = planRef.current;
    if (!plan) return false;
    const cols = planCols(plan);
    const rows = planRows(plan);
    const clampX = (x: number) => Math.min(cols - 1, Math.max(0, x));
    const clampY = (y: number) => Math.min(rows - 1, Math.max(0, y));
    const mode: Tool = rectMode === 'erase' ? 'erase' : rectMode === 'asset' ? 'asset' : 'brush';
    let changed = false;
    for (const [x, y] of bresenhamCells(clampX(x0), clampY(y0), clampX(x1), clampY(y1))) {
      changed = mutateCell(x, y, mode) || changed;
    }
    return changed;
  }, [mutateCell, rectMode]);

  // P1-1: eyedropper — copies the cell's content to the palette payloads and
  // switches to the matching paint tool. Purely UI state: NO history entry.
  const pickAt = useCallback((key: string) => {
    const plan = planRef.current;
    if (!plan) return;
    const cropId = plan.planting[key];
    if (cropId !== undefined) {
      setActiveCropId(cropId);
      setTool('brush');
      return;
    }
    const slug = plan.ground[key];
    if (slug) {
      setActiveAssetSlug(slug);
      setTool('asset');
    }
  }, []);

  // P1-2: flood fill — BFS over cells with an identical value WITHIN THE SAME
  // layer (planting id for plants mode, ground slug for asset mode), capped,
  // committed as ONE history snapshot + one debounced autosave.
  const applyFillRegion = useCallback((region: Array<[number, number]>) => {
    const plan = planRef.current;
    if (!plan || region.length === 0) return;
    if (rectMode === 'asset' && activeAsset?.physics) {
      toast.error('Place equipment by clicking or dragging; equipment cannot be flood-filled.');
      return;
    }
    const before = clonePlan(plan); // ONE undo snapshot for the whole fill
    let changed = false;
    for (const [x, y] of region) {
      if (rectMode === 'asset') {
        // Asset fill assigns the slug per cell (rect-style) instead of
        // stamping a full footprint per region cell.
        const key = cellKey(x, y);
        if (activeAsset && assetAllowed(activeAsset, plan) &&
            (!ENV_RECORDS_ENABLED || scopeRef.current.kind !== 'env' || !environmentRef.current ||
              (!cellOverlapsReservedArea(environmentRef.current, key) && !cellOverlapsRack(environmentRef.current, key)))) {
          if (plan.ground[key] !== activeAsset.slug) {
            plan.ground[key] = activeAsset.slug;
            changed = true;
          }
          if (!activeAsset.plantable && plan.planting[key]) {
            delete plan.planting[key];
            clearPlantedAt(plan, key);
            changed = true;
          }
        }
      } else {
        changed = mutateCell(x, y, 'brush') || changed;
      }
    }
    if (!changed) return;
    pushUndo(snapshotPlanHistory(before));
    if (planRef.current) updateStats(planRef.current);
    setPlanVersion((v) => v + 1);
    scheduleAutosave(clonePlan(plan)); // one autosave through the 600 ms debounce
  }, [activeAsset, assetAllowed, mutateCell, pushUndo, rectMode, scheduleAutosave, snapshotPlanHistory, updateStats]);

  const applyFillAt = useCallback((sx: number, sy: number) => {
    const plan = planRef.current;
    if (!plan) return;
    const cols = planCols(plan);
    const rows = planRows(plan);
    if (sx < 0 || sy < 0 || sx >= cols || sy >= rows) return;
    const layerValue = (x: number, y: number): string =>
      rectMode === 'asset'
        ? plan.ground[cellKey(x, y)] ?? ''
        : String(plan.planting[cellKey(x, y)] ?? '');
    const target = layerValue(sx, sy);
    const seen = new Set<string>([cellKey(sx, sy)]);
    const queue: Array<[number, number]> = [[sx, sy]];
    const region: Array<[number, number]> = [];
    let head = 0;
    while (head < queue.length && region.length < FLOOD_CAP) {
      const [cx, cy] = queue[head++];
      region.push([cx, cy]);
      const neighbors: Array<[number, number]> = [[cx - 1, cy], [cx + 1, cy], [cx, cy - 1], [cx, cy + 1]];
      for (const [nx, ny] of neighbors) {
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const nk = cellKey(nx, ny);
        if (seen.has(nk)) continue;
        if (layerValue(nx, ny) !== target) continue;
        seen.add(nk);
        queue.push([nx, ny]);
      }
    }

    // DES-009: an oversized fill waits for the confirm dialog (rendered by
    // PlotDesigner) — a single unconfirmed click must not silently replace
    // hundreds of cells.
    if (region.length > FILL_CONFIRM_THRESHOLD) {
      setPendingFill({ region });
      return;
    }
    applyFillRegion(region);
  }, [applyFillRegion, rectMode]);

  const confirmFill = useCallback(() => {
    if (pendingFill) applyFillRegion(pendingFill.region);
    setPendingFill(null);
  }, [applyFillRegion, pendingFill]);

  const cancelFill = useCallback(() => setPendingFill(null), []);

  // P0-4: Escape cancels any in-flight stroke (restoring its before-snapshot
  // without a history entry), clears the rect/line previews and the selection.
  const cancelStroke = useCallback(() => {
    const drag = dragRef.current;
    if ((drag.kind === 'paint' || drag.kind === 'rect' || drag.kind === 'line') && drag.before) {
      if (drag.environmentChanged && drag.beforeEnvironment) {
        const restored = cloneEnvironment(drag.beforeEnvironment);
        environmentRef.current = restored;
        setEnvironment(restored);
        canonicalPlanRef.current = clonePlan(restored.plan);
        planRef.current = clonePlan(planForTarget(restored.plan, drag.targetBefore ?? { kind: 'floor' }));
        activeTargetRef.current = drag.targetBefore ?? { kind: 'floor' };
        setActiveTarget(activeTargetRef.current);
        updateStats(planRef.current);
      } else {
        planRef.current = drag.before;
        syncCanonicalPlan(drag.before);
        updateStats(drag.before);
      }
      setPlanVersion((v) => v + 1);
    }
    setRectPreview(null);
    setLineDraft(null);
    setSelectedKey(null);
    setCalibratingUnderlay(null);
    setIsPanning(false);
    dragRef.current = {
      kind: null,
      before: null,
      changed: false,
      startX: 0,
      startY: 0,
      panClientX: 0,
      panClientY: 0,
      panOffsetX: 0,
      panOffsetY: 0,
    };
  }, [syncCanonicalPlan, updateStats]);

  const finishStroke = useCallback((event?: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const plan = planRef.current;
    if (event) pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (drag.kind === 'gesture') {
      if (pointersRef.current.size < 2) {
        dragRef.current = {
          kind: null,
          before: null,
          changed: false,
          startX: 0,
          startY: 0,
          panClientX: 0,
          panClientY: 0,
          panOffsetX: 0,
          panOffsetY: 0,
        };
      }
      return;
    }
    if (drag.kind === 'pan') setIsPanning(false);
    const endCell = event ? getCellFromEvent(event) : null;
    const endKey = endCell?.key ?? hoverKey;
    if (drag.kind === 'rect' || drag.kind === 'line') {
      if (plan && endKey) {
        const [endX, endY] = parseKey(endKey);
        if (drag.kind === 'rect') {
          drag.changed = applyRect(drag.startX, drag.startY, endX, endY) || drag.changed;
        } else {
          drag.changed = applyLineCells(drag.startX, drag.startY, endX, endY) || drag.changed;
        }
        if (drag.changed) updateStats(plan);
      }
      // Previews die with the gesture even when the release lands off-plan.
      setRectPreview(null);
      setLineDraft(null);
    }
    if (drag.changed && drag.before && plan && drag.environmentChanged) {
      const nextEnvironment = environmentRef.current;
      if (nextEnvironment) {
        const pending = commitEnvironment(nextEnvironment, true, drag.beforeEnvironment, drag.targetBefore);
        environmentMutationRef.current = pending;
        void pending.catch((error) => {
          if (drag.beforeEnvironment) {
            const restored = cloneEnvironment(drag.beforeEnvironment);
            environmentRef.current = restored;
            setEnvironment(restored);
            canonicalPlanRef.current = clonePlan(restored.plan);
            planRef.current = clonePlan(planForTarget(restored.plan, drag.targetBefore ?? { kind: 'floor' }));
            updateStats(planRef.current);
            setPlanVersion((version) => version + 1);
          }
          toast.error((error as Error).message);
        }).finally(() => {
          if (environmentMutationRef.current === pending) environmentMutationRef.current = null;
        });
      }
    } else if (drag.changed && drag.before && plan) {
      // History push FIRST, then the version bump — the very render triggered
      // by this bump already sees the enabled Undo button (P0-4).
      pushUndo(snapshotPlanHistory(drag.before));
      syncCanonicalPlan(plan);
      setPlanVersion((v) => v + 1);
      scheduleAutosave(clonePlan(plan));
    }
    dragRef.current = {
      kind: null,
      before: null,
      changed: false,
      startX: 0,
      startY: 0,
      panClientX: 0,
      panClientY: 0,
      panOffsetX: 0,
      panOffsetY: 0,
    };
  }, [applyLineCells, applyRect, commitEnvironment, getCellFromEvent, hoverKey, pushUndo, scheduleAutosave, snapshotPlanHistory, syncCanonicalPlan, updateStats]);

  const activateEnvironment = useCallback((nextEnvironment: Environment) => {
    const copy = cloneEnvironment(nextEnvironment);
    environmentRef.current = copy;
    setEnvironment(copy);
    canonicalPlanRef.current = clonePlan(copy.plan);
    activeTargetRef.current = { kind: 'floor' };
    setActiveTarget({ kind: 'floor' });
    planRef.current = clonePlan(planForTarget(copy.plan, { kind: 'floor' }));
    scopeRef.current = { kind: 'env', id: copy.id };
    setScope({ kind: 'env', id: copy.id });
    setDraftWidth(copy.widthM);
    setDraftHeight(copy.heightM);
    setDraftAllowOutsideBeds(copy.plan.allowOutsideBeds);
    setDraftSurface(LEGACY_SURFACE_FOR_ARCHETYPE[copy.archetype]);
    setSelectedKey(null);
    setHoverKey(null);
    setRectPreview(null);
    setLineDraft(null);
    setPendingFill(null);
    setPendingResize(null);
    updateStats(planRef.current);
    setPlanVersion((version) => version + 1);
    didInitialFitRef.current = false;
    if (canvasRef.current && shellRef.current) {
      const rect = shellRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        fitToView();
        didInitialFitRef.current = true;
      }
    }
  }, [fitToView, updateStats]);

  const selectTarget = useCallback((targetKey: GrowingTargetKey) => {
    const option = targetOptions.find((entry) => entry.key === targetKey);
    if (!option || growingTargetKey(activeTargetRef.current) === targetKey) return;
    finishStroke();
    void (async () => {
      await environmentMutationRef.current?.catch(() => undefined);
      await flushAutosave();
      const environment = environmentRef.current;
      const canonical = canonicalPlanRef.current ?? environment?.plan;
      if (!environment || !canonical) return;
      activeTargetRef.current = option.target;
      setActiveTarget(option.target);
      planRef.current = clonePlan(planForTarget(canonical, option.target));
      setSelectedKey(null);
      setHoverKey(null);
      setRectPreview(null);
      setLineDraft(null);
      updateStats(planRef.current);
      setPlanVersion((version) => version + 1);
    })().catch((error) => toast.error((error as Error).message));
  }, [finishStroke, flushAutosave, targetOptions, updateStats]);

  const growingSpaceRemovalPreview = useCallback((spaceId: string) => {
    const active = environmentRef.current;
    const space = active?.layout?.growingSpaces.find((entry) => entry.id === spaceId);
    if (!active || !space) return { cropCells: 0, equipment: 0 };
    const targetKeys = space.levels.map((level) => growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: level.id }));
    const cropCells = targetKeys.reduce((total, key) => total + Object.keys(canonicalPlanRef.current?.targets?.[key]?.planting ?? {}).length, 0);
    const equipment = (active.instances ?? []).filter((instance) =>
      instance.id === spaceId || (instance.mount.kind === 'growing-level' && instance.mount.growingSpaceId === spaceId),
    ).length;
    return { cropCells, equipment };
  }, []);

  const removeGrowingSpace = useCallback(async (spaceId: string) => {
    if (!ASSET_PHYSICS_ENABLED) return;
    const current = environmentRef.current;
    const space = current?.layout?.growingSpaces.find((entry) => entry.id === spaceId);
    if (!current || !space) return;
    const targets = { ...current.plan.targets };
    for (const level of space.levels) {
      delete targets[growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: level.id })];
    }
    const targetWasRemoved = activeTargetRef.current.kind === 'growing-level' && activeTargetRef.current.growingSpaceId === spaceId;
    const saved = await commitEnvironment({
      ...current,
      layout: { ...current.layout!, growingSpaces: current.layout!.growingSpaces.filter((entry) => entry.id !== spaceId) },
      instances: (current.instances ?? []).filter((instance) =>
        instance.id !== spaceId && !(instance.mount.kind === 'growing-level' && instance.mount.growingSpaceId === spaceId),
      ),
      plan: { ...current.plan, ...(Object.keys(targets).length ? { targets } : { targets: undefined }) },
    });
    if (targetWasRemoved) {
      activeTargetRef.current = { kind: 'floor' };
      setActiveTarget({ kind: 'floor' });
      canonicalPlanRef.current = clonePlan(saved.plan);
      planRef.current = clonePlan(planForTarget(saved.plan, { kind: 'floor' }));
      updateStats(planRef.current);
      setPlanVersion((version) => version + 1);
    }
  }, [commitEnvironment, updateStats]);

  const removeEquipmentInstance = useCallback(async (instanceId: string) => {
    if (!ASSET_PHYSICS_ENABLED) return;
    const current = environmentRef.current;
    const instance = current?.instances?.find((item) => item.id === instanceId);
    if (!current || !instance || instance.slug === 'plant-rack') return;
    await commitEnvironment({
      ...current,
      instances: (current.instances ?? []).filter((item) => item.id !== instanceId),
    });
    setSelectedKey(null);
  }, [commitEnvironment]);

  const updateEnvironmentSetpoints = useCallback(async (setpoints: NonNullable<Environment['setpoints']>) => {
    if (!ENV_RECORDS_ENABLED || !ENV_CLIMATE_ENABLED || scopeRef.current.kind !== 'env') return;
    await flushAutosave();
    const current = environmentRef.current;
    if (!current) return;
    await commitEnvironment({
      ...current,
      setpoints: Object.keys(setpoints).length > 0 ? { ...setpoints } : undefined,
    });
  }, [commitEnvironment, flushAutosave]);

  const startNextPlan = useCallback(async (environmentIds: string[]) => {
    if (!CAMPAIGN_ENABLED) throw new Error('Campaign features are disabled.');
    finishStroke();
    await environmentMutationRef.current?.catch(() => undefined);
    await flushAutosave();

    if (scopeRef.current.kind === 'legacy' && environmentIds.length === 0) {
      const current = planRef.current;
      if (!current) throw new Error('There is no plan to clear.');
      const next = { ...clonePlan(current), planting: {} };
      delete next.plantedAt;
      delete next.targets;
      replacePlan(next, { save: true, recordHistory: clonePlan(current) });
      await flushAutosave();
      return;
    }

    const site = siteRef.current;
    const selectedIds = new Set(environmentIds);
    if (!site || selectedIds.size === 0) throw new Error('This season has no saved growing-world plans to clear.');
    if ([...selectedIds].some((id) => !site.environments.some((environment) => environment.id === id))) {
      throw new Error('A growing world from this season is no longer on the site.');
    }

    const activeEnvironmentId = environmentRef.current?.id;
    const cleared = await commitSite({
      ...site,
      environments: site.environments.map((environment) => selectedIds.has(environment.id)
        ? clearEnvironmentPlanting(environment)
        : environment),
    });
    const active = activeEnvironmentId
      ? cleared.environments.find((environment) => environment.id === activeEnvironmentId)
      : undefined;
    if (active) {
      environmentRef.current = cloneEnvironment(active);
      setEnvironment(cloneEnvironment(active));
      canonicalPlanRef.current = clonePlan(active.plan);
      planRef.current = clonePlan(planForTarget(active.plan, activeTargetRef.current));
      updateStats(planRef.current);
      setPlanVersion((version) => version + 1);
    }
    setSelectedKey(null);
    setPendingFill(null);
  }, [commitSite, finishStroke, flushAutosave, replacePlan, updateStats]);

  const commitExternalEnvironmentMutation = useCallback(async (before: Environment, target: GrowingTargetRef) => {
    const current = environmentRef.current;
    if (!current || current.id !== before.id || JSON.stringify(current) === JSON.stringify(before)) return;
    const pending = commitEnvironment(cloneEnvironment(current), true, before, target);
    environmentMutationRef.current = pending;
    try {
      await pending;
    } catch (error) {
      const restored = cloneEnvironment(before);
      environmentRef.current = restored;
      setEnvironment(restored);
      canonicalPlanRef.current = clonePlan(restored.plan);
      activeTargetRef.current = target;
      setActiveTarget(target);
      planRef.current = clonePlan(planForTarget(restored.plan, target));
      updateStats(planRef.current);
      setPlanVersion((version) => version + 1);
      toast.error((error as Error).message);
      throw error;
    } finally {
      if (environmentMutationRef.current === pending) environmentMutationRef.current = null;
    }
  }, [commitEnvironment, updateStats]);

  const showSite = useCallback(() => {
    if (!ENV_RECORDS_ENABLED) return;
    finishStroke();
    void (async () => {
      await flushAutosave();
      scopeRef.current = { kind: 'site' };
      setScope({ kind: 'site' });
      environmentRef.current = null;
      setEnvironment(null);
      planRef.current = null;
      canonicalPlanRef.current = null;
      activeTargetRef.current = { kind: 'floor' };
      setActiveTarget({ kind: 'floor' });
      setSelectedKey(null);
      setHoverKey(null);
      setPendingFill(null);
      setPendingResize(null);
      setPlanVersion((version) => version + 1);
    })();
  }, [finishStroke, flushAutosave]);

  const selectEnvironment = useCallback((environmentId: string) => {
    if (!ENV_RECORDS_ENABLED) return;
    finishStroke();
    void (async () => {
      await flushAutosave();
      const environment = siteRef.current?.environments.find((entry) => entry.id === environmentId)
        ?? await apiFetch.getEnvironment(farmId, environmentId);
      if (!environment) {
        setStaleSelectionId(environmentId);
        scopeRef.current = { kind: 'site' };
        setScope({ kind: 'site' });
        environmentRef.current = null;
        setEnvironment(null);
        planRef.current = null;
        canonicalPlanRef.current = null;
        activeTargetRef.current = { kind: 'floor' };
        setActiveTarget({ kind: 'floor' });
        setPlanVersion((version) => version + 1);
        return;
      }
      await apiFetch.setSelectedEnvironmentId(farmId, environment.id);
      setSelectedEnvironmentId(environment.id);
      setStaleSelectionId(null);
      queryClient.setQueryData(['selected-environment', farmId], environment.id);
      activateEnvironment(environment);
    })().catch((error) => toast.error((error as Error).message));
  }, [activateEnvironment, farmId, finishStroke, flushAutosave, queryClient]);

  const createWorld = useCallback(async (input: CreateEnvironmentInput, starter?: GardenTemplate) => {
    if (!ENV_RECORDS_ENABLED) throw new Error('Growing worlds are disabled.');
    finishStroke();
    await flushAutosave();
    const before = cloneSite(siteRef.current ?? emptySite(farmId));
    const beforeSelection = selectedEnvironmentId;
    const created = await apiFetch.createEnvironment(farmId, input);
    pushUndo({ kind: 'site', snapshot: before, selectedEnvironmentId: beforeSelection });
    const site = await apiFetch.getSitePlan(farmId);
    updateSiteCache(site);
    setSelectedEnvironmentId(created.id);
    queryClient.setQueryData(['selected-environment', farmId], created.id);
    setStaleSelectionId(null);
    activateEnvironment(created);
    if (starter) await applyTemplate(starter, false);
    return created;
  }, [activateEnvironment, applyTemplate, farmId, finishStroke, flushAutosave, pushUndo, queryClient, selectedEnvironmentId, updateSiteCache]);

  const loadUpdatedDemoWorlds = useCallback(async () => {
    const site = siteRef.current;
    if (!site) return 0;
    const additions = missingUpdatedDemoWorlds(farmId, site);
    if (additions.length === 0) return 0;
    await commitSite({ ...site, environments: [...site.environments, ...additions] });
    toast.success(`Loaded ${additions.length} updated demo world${additions.length === 1 ? '' : 's'}. Existing worlds were kept.`);
    return additions.length;
  }, [commitSite, farmId]);

  const loadSitePreset = useCallback(async (
    siteOrBuilder: SitePlan | ((farmId: number) => SitePlan),
    label = 'Master Homestead & CEA Compound',
  ) => {
    if (!ENV_RECORDS_ENABLED) return null;
    try {
      const nextSite = typeof siteOrBuilder === 'function' ? siteOrBuilder(farmId) : siteOrBuilder;
      const saved = await commitSite({ ...nextSite, farmId }, true);
      const rootId = saved.environments[0]?.id ?? null;
      if (rootId) selectEnvironment(rootId);
      toast.success(`Loaded ${label} (${saved.environments.length} linked worlds).`);
      return saved;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load compound preset.');
      return null;
    }
  }, [commitSite, farmId, selectEnvironment]);

  const moveWorld = useCallback(async (environmentId: string, x: number, y: number) => {
    const site = siteRef.current;
    if (!site) return;
    const before = site.environments.find((entry) => entry.id === environmentId);
    if (!before) return;
    const nextSite = {
      ...site,
      environments: site.environments.map((entry) => entry.id === environmentId
        ? { ...entry, x: Math.max(0, Math.round(x * 4) / 4), y: Math.max(0, Math.round(y * 4) / 4) }
        : entry),
    };
    await commitSite(nextSite);
  }, [commitSite]);

  const saveWorld = useCallback(async (proposed: Environment) => {
    const current = siteRef.current?.environments.find((entry) => entry.id === proposed.id) ?? environmentRef.current;
    if (!current) return;
    const surface = LEGACY_SURFACE_FOR_ARCHETYPE[current.archetype];
    let plan = resizeGrid(current.plan, proposed.widthM, proposed.heightM, surface);
    const { widthM, heightM, cellM } = plan;
    const layout = layoutWithinBounds(proposed.layout ?? current.layout, widthM, heightM);
    const candidate = { ...current, widthM, heightM, cellM, layout };
    if (cellM !== current.cellM) plan = stripInvalidPlants(plan);
    const layoutChanged = cellM !== current.cellM || JSON.stringify(layout) !== JSON.stringify(current.layout);
    if (layoutChanged) {
      const ground = { ...plan.ground };
      for (const key of Object.keys(ground)) {
        if (cellOverlapsReservedArea(candidate, key)) delete ground[key];
      }
      const planting = { ...plan.planting };
      const plantedAt = plan.plantedAt ? { ...plan.plantedAt } : undefined;
      for (const key of Object.keys(planting)) {
        if (cellOverlapsReservedArea(candidate, key)) {
          delete planting[key];
          if (plantedAt) delete plantedAt[key];
        }
      }
      plan = { ...plan, ground, planting, ...(plantedAt ? { plantedAt } : {}) };
    }
    plan = pruneTargetsForLayout(plan, layout);
    const saved = await commitEnvironment({
      ...current,
      label: proposed.label.trim() || archetypes[current.archetype].label,
      widthM,
      heightM,
      cellM,
      plan,
      layout,
      ...(proposed.parentAnchor
        ? { parentAnchor: { ...proposed.parentAnchor } }
        : current.parentAnchor
          ? { parentAnchor: { ...current.parentAnchor } }
          : {}),
      ...(proposed.parentEnvironmentId
        ? { parentEnvironmentId: proposed.parentEnvironmentId }
        : current.parentEnvironmentId
          ? { parentEnvironmentId: current.parentEnvironmentId }
          : {}),
      ...(proposed.brainstorm
        ? { brainstorm: structuredClone(proposed.brainstorm) }
        : current.brainstorm
          ? { brainstorm: structuredClone(current.brainstorm) }
          : {}),
      ...(current.instances ? { instances: current.instances.filter((item) => {
        const mount = item.mount;
        return item.x + item.widthM <= widthM && item.y + item.depthM <= heightM &&
          (mount.kind !== 'growing-level' || !!layout?.growingSpaces.some((space) =>
            space.id === mount.growingSpaceId && space.levels.some((level) => level.id === mount.levelId),
          )) && (!layoutChanged || !instanceOverlapsReservedArea(candidate, item));
      }) } : {}),
    });
    setDraftWidth(saved.widthM);
    setDraftHeight(saved.heightM);
  }, [commitEnvironment]);

  const duplicateWorld = useCallback(async (environmentId: string) => {
    await flushAutosave();
    const before = cloneSite(siteRef.current ?? emptySite(farmId));
    const beforeSelection = selectedEnvironmentId;
    const duplicate = await apiFetch.duplicateEnvironment(farmId, environmentId);
    pushUndo({ kind: 'site', snapshot: before, selectedEnvironmentId: beforeSelection });
    updateSiteCache(await apiFetch.getSitePlan(farmId));
    setSelectedEnvironmentId(duplicate.id);
    queryClient.setQueryData(['selected-environment', farmId], duplicate.id);
    activateEnvironment(duplicate);
  }, [activateEnvironment, farmId, flushAutosave, pushUndo, queryClient, selectedEnvironmentId, updateSiteCache]);

  const deleteWorld = useCallback(async (environmentId: string) => {
    await deleteWorldAfterPlanSave(async () => {
      const before = cloneSite(siteRef.current ?? emptySite(farmId));
      const beforeSelection = selectedEnvironmentId;
      await apiFetch.deleteEnvironment(farmId, environmentId);
      pushUndo({ kind: 'site', snapshot: before, selectedEnvironmentId: beforeSelection });
      const nextSite = await apiFetch.getSitePlan(farmId);
      updateSiteCache(nextSite);
      const selected = await apiFetch.getSelectedEnvironmentId(farmId);
      setSelectedEnvironmentId(selected);
      queryClient.setQueryData(['selected-environment', farmId], selected);
      if (environmentRef.current?.id === environmentId) {
        environmentRef.current = null;
        setEnvironment(null);
        planRef.current = null;
        canonicalPlanRef.current = null;
        activeTargetRef.current = { kind: 'floor' };
        setActiveTarget({ kind: 'floor' });
        scopeRef.current = { kind: 'site' };
        setScope({ kind: 'site' });
        setSelectedKey(null);
        setPlanVersion((version) => version + 1);
      }
    });
  }, [farmId, pushUndo, queryClient, selectedEnvironmentId, updateSiteCache]);

  const currentEntryFor = useCallback((target: HistoryEntry): HistoryEntry | null => {
    if (target.kind === 'legacy') {
      const plan = planRef.current;
      return plan && scopeRef.current.kind === 'legacy' ? { kind: 'legacy', snapshot: clonePlan(plan) } : null;
    }
    if (target.kind === 'site') return { kind: 'site', snapshot: cloneSite(siteRef.current ?? emptySite(farmId)), selectedEnvironmentId };
    const site = siteRef.current;
    const saved = site?.environments.find((entry) => entry.id === target.id);
    if (!saved) return null;
    const current = environmentRef.current?.id === target.id ? environmentRef.current : saved;
    const plan = planRef.current && environmentRef.current?.id === target.id
      ? planWithTarget(current.plan, activeTargetRef.current, planRef.current)
      : current.plan;
    return { kind: 'environment', id: target.id, snapshot: { ...cloneEnvironment(current), plan: clonePlan(plan) }, target: activeTargetRef.current };
  }, [farmId, selectedEnvironmentId]);

  const restoreEntry = useCallback(async (entry: HistoryEntry) => {
    if (entry.kind === 'legacy') {
      const plan = clonePlan(entry.snapshot);
      planRef.current = plan;
      updateStats(plan);
      setPlanVersion((version) => version + 1);
      scheduleAutosave(plan);
      return;
    }
    if (entry.kind === 'site') {
      const saved = await apiFetch.saveSitePlan(cloneSite(entry.snapshot));
      const selected = saved.environments.some((environment) => environment.id === entry.selectedEnvironmentId)
        ? entry.selectedEnvironmentId
        : null;
      await apiFetch.setSelectedEnvironmentId(farmId, selected);
      setSelectedEnvironmentId(selected);
      setStaleSelectionId(null);
      queryClient.setQueryData(['selected-environment', farmId], selected);
      updateSiteCache(saved);
      const activeId = scopeRef.current.kind === 'env' ? scopeRef.current.id : null;
      const active = activeId ? saved.environments.find((environment) => environment.id === activeId) ?? null : null;
      if (activeId && !active) {
        environmentRef.current = null;
        planRef.current = null;
        setEnvironment(null);
        scopeRef.current = { kind: 'site' };
        setScope({ kind: 'site' });
        setSelectedKey(null);
      } else if (active) {
        environmentRef.current = cloneEnvironment(active);
        canonicalPlanRef.current = clonePlan(active.plan);
        const selectedTarget = activeTargetRef.current;
        const targetStillExists = selectedTarget.kind === 'floor' || active.layout?.growingSpaces.some((space) =>
          space.id === selectedTarget.growingSpaceId && space.levels.some((level) => level.id === selectedTarget.levelId),
        );
        const target = targetStillExists ? selectedTarget : { kind: 'floor' as const };
        activeTargetRef.current = target;
        setActiveTarget(target);
        planRef.current = clonePlan(planForTarget(active.plan, target));
        setEnvironment(cloneEnvironment(active));
        updateStats(planRef.current);
      }
      setPlanVersion((version) => version + 1);
      return;
    }
    const saved = await apiFetch.saveEnvironment(cloneEnvironment(entry.snapshot));
    const site = siteRef.current ?? emptySite(farmId);
    const nextSite = {
      ...site,
      environments: site.environments.map((environment) => environment.id === saved.id ? saved : environment),
    };
    updateSiteCache(nextSite);
    if (environmentRef.current?.id === saved.id) {
      environmentRef.current = cloneEnvironment(saved);
      canonicalPlanRef.current = clonePlan(saved.plan);
      const requestedTarget = entry.target;
      const targetExists = requestedTarget?.kind === 'floor' || (requestedTarget?.kind === 'growing-level' &&
        saved.layout?.growingSpaces.some((space) =>
          space.id === requestedTarget.growingSpaceId && space.levels.some((level) => level.id === requestedTarget.levelId),
        ));
      const target = targetExists && requestedTarget ? requestedTarget : { kind: 'floor' as const };
      activeTargetRef.current = target;
      setActiveTarget(target);
      planRef.current = clonePlan(planForTarget(saved.plan, target));
      setEnvironment(cloneEnvironment(saved));
      updateStats(planRef.current);
    }
    setPlanVersion((version) => version + 1);
  }, [farmId, queryClient, scheduleAutosave, updateSiteCache, updateStats]);

  const undo = useCallback(() => {
    void (async () => {
      await flushAutosave();
      const entry = undoRef.current.pop();
      if (!entry) return;
      const current = currentEntryFor(entry);
      if (current) redoRef.current = [...redoRef.current, current].slice(-HISTORY_LIMIT);
      try {
        await restoreEntry(entry);
        setHistoryVersion((version) => version + 1);
      } catch (error) {
        undoRef.current = [...undoRef.current, entry];
        setHistoryVersion((version) => version + 1);
        toast.error((error as Error).message);
      }
    })();
  }, [currentEntryFor, flushAutosave, restoreEntry]);

  const redo = useCallback(() => {
    void (async () => {
      await flushAutosave();
      const entry = redoRef.current.pop();
      if (!entry) return;
      const current = currentEntryFor(entry);
      if (current) undoRef.current = [...undoRef.current, current].slice(-HISTORY_LIMIT);
      try {
        await restoreEntry(entry);
        setHistoryVersion((version) => version + 1);
      } catch (error) {
        redoRef.current = [...redoRef.current, entry];
        setHistoryVersion((version) => version + 1);
        toast.error((error as Error).message);
      }
    })();
  }, [currentEntryFor, flushAutosave, restoreEntry]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    const plan = planRef.current;
    if (!plan) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointersRef.current.size >= 2) {
      const drag = dragRef.current;
      if (drag.kind === 'paint' || drag.kind === 'rect' || drag.kind === 'line') {
        if (drag.before) {
          if (drag.environmentChanged && drag.beforeEnvironment) {
            const restored = cloneEnvironment(drag.beforeEnvironment);
            environmentRef.current = restored;
            setEnvironment(restored);
            canonicalPlanRef.current = clonePlan(restored.plan);
            activeTargetRef.current = drag.targetBefore ?? { kind: 'floor' };
            setActiveTarget(activeTargetRef.current);
            planRef.current = clonePlan(planForTarget(restored.plan, activeTargetRef.current));
            updateStats(planRef.current);
          } else {
            planRef.current = drag.before;
            updateStats(drag.before);
          }
          setPlanVersion((v) => v + 1);
        }
        setRectPreview(null);
        setLineDraft(null);
      }
      setIsPanning(false);
      const points = [...pointersRef.current.values()];
      const [p1, p2] = points;
      pinchRef.current = {
        distance: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
      };
      dragRef.current = {
        kind: 'gesture',
        before: null,
        changed: false,
        startX: 0,
        startY: 0,
        panClientX: 0,
        panClientY: 0,
        panOffsetX: 0,
        panOffsetY: 0,
      };
      return;
    }
    const cell = getCellFromEvent(event);
    if (event.button === 1 || spaceHeldRef.current) {
      dragRef.current = {
        kind: 'pan',
        before: null,
        changed: false,
        startX: 0,
        startY: 0,
        panClientX: event.clientX,
        panClientY: event.clientY,
        panOffsetX: viewportRef.current.offsetX,
        panOffsetY: viewportRef.current.offsetY,
      };
      setIsPanning(true);
      return;
    }
    if (calibratingUnderlay !== null) {
      const canvas = canvasRef.current;
      if (canvas) {
        const rect = canvas.getBoundingClientRect();
        const px = (event.clientX - rect.left) * (canvas.width / rect.width);
        const py = (event.clientY - rect.top) * (canvas.height / rect.height);
        const viewport = viewportRef.current;
        const xM = ((px - viewport.offsetX) / viewport.cellPx) * plan.cellM;
        const yM = ((py - viewport.offsetY) / viewport.cellPx) * plan.cellM;
        setCalibratingUnderlay((current) => {
          if (!current || !current.p1 || current.p2) return { p1: { xM, yM } };
          return { p1: current.p1, p2: { xM, yM } };
        });
      }
      return;
    }
    if (!cell) return;
    // P1-1: Alt-click eyedropper works from ANY tool.
    if (event.altKey) {
      event.preventDefault();
      pickAt(cell.key);
      return;
    }
    if (tool === 'select') {
      setSelectedKey(cell.key);
      return;
    }
    if (tool === 'pick') {
      pickAt(cell.key);
      return;
    }
    if (tool === 'fill') {
      applyFillAt(cell.x, cell.y);
      return;
    }
    const before = clonePlan(plan);
    dragRef.current = {
      kind: tool === 'rect' ? 'rect' : tool === 'line' ? 'line' : 'paint',
      before,
      beforeEnvironment: environmentRef.current ? cloneEnvironment(environmentRef.current) : undefined,
      targetBefore: activeTargetRef.current,
      environmentChanged: false,
      changed: false,
      startX: cell.x,
      startY: cell.y,
      panClientX: 0,
      panClientY: 0,
      panOffsetX: 0,
      panOffsetY: 0,
    };
    if (tool === 'rect') {
      const color = rectMode === 'asset' && activeAsset ? activeAsset.colorHex : activeCrop?.colorHex ?? '#22c55e';
      setRectPreview({ x0: cell.x, y0: cell.y, x1: cell.x, y1: cell.y, color });
    } else if (tool === 'line') {
      setLineDraft({ x: cell.x, y: cell.y });
    } else {
      lastPaintRef.current = { x: cell.x, y: cell.y };
      applyBrushAt(cell.x, cell.y);
    }
  }, [activeAsset, activeCrop, applyBrushAt, applyFillAt, calibratingUnderlay, getCellFromEvent, pickAt, rectMode, tool, updateStats]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const drag = dragRef.current;
    if (drag.kind === 'gesture' && pointersRef.current.size >= 2) {
      const canvas = canvasRef.current;
      const plan = planRef.current;
      if (!canvas || !plan || !pinchRef.current) return;
      const points = [...pointersRef.current.values()];
      const [p1, p2] = points;
      const distance = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const px = (midX - rect.left) * scaleX;
      const py = (midY - rect.top) * scaleY;
      const viewport = viewportRef.current;
      const oldCellPx = viewport.cellPx;
      const prevDistance = pinchRef.current.distance || distance;
      const scale = distance / prevDistance;
      const nextCellPx = Math.max(4, Math.min(36, oldCellPx * scale));
      const worldX = (px - viewport.offsetX) / oldCellPx;
      const worldY = (py - viewport.offsetY) / oldCellPx;
      const panDX = (midX - pinchRef.current.midX) * scaleX;
      const panDY = (midY - pinchRef.current.midY) * scaleY;
      viewportRef.current = {
        ...viewport,
        cellPx: nextCellPx,
        offsetX: px - worldX * nextCellPx + panDX,
        offsetY: py - worldY * nextCellPx + panDY,
      };
      pinchRef.current = { distance, midX, midY };
      setViewportVersion((v) => v + 1);
      return;
    }
    const cell = getCellFromEvent(event);
    setHoverKey((current) => sameCell(current, cell?.key ?? null) ? current : cell?.key ?? null);
    if (drag.kind === 'pan') {
      viewportRef.current = {
        ...viewportRef.current,
        offsetX: drag.panOffsetX + event.clientX - drag.panClientX,
        offsetY: drag.panOffsetY + event.clientY - drag.panClientY,
      };
      setViewportVersion((v) => v + 1);
      return;
    }
    if (!cell) return;
    if (drag.kind === 'paint') {
      // Interpolate between move samples (audit DES-002): sparse pointermove
      // events at high zoom must still paint the swept path, not just the
      // final stamp.
      const last = lastPaintRef.current;
      const segment = last ? bresenhamCells(last.x, last.y, cell.x, cell.y) : [[cell.x, cell.y] as [number, number]];
      for (const [sx, sy] of last ? segment.slice(1) : segment) applyBrushAt(sx, sy);
      lastPaintRef.current = { x: cell.x, y: cell.y };
    }
    if (drag.kind === 'rect') {
      const color = rectMode === 'asset' && activeAsset ? activeAsset.colorHex : activeCrop?.colorHex ?? '#22c55e';
      setRectPreview({ x0: drag.startX, y0: drag.startY, x1: cell.x, y1: cell.y, color });
    }
    // Line drags need no explicit preview state here: hover updates drive the
    // ghost memo, which renders the dashed Bresenham preview via RenderOptions.ghost.
  }, [activeAsset, activeCrop, applyBrushAt, getCellFromEvent, rectMode]);

  const handleWheel = useCallback((event: WheelEvent) => {
    const plan = planRef.current;
    const canvas = canvasRef.current;
    if (!plan || !canvas) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const px = (event.clientX - rect.left) * (canvas.width / rect.width);
    const py = (event.clientY - rect.top) * (canvas.height / rect.height);
    // Same ladder + cursor-anchored math as the zoom buttons: both funnel
    // through stepZoomLadder/applyZoom.
    stepZoomLadder(event.deltaY < 0 ? 1 : -1, px, py);
  }, [stepZoomLadder]);

  const applySettings = useCallback((confirmResize = false) => {
    const current = planRef.current;
    if (!current) return;
    if (!ENV_RECORDS_ENABLED || scopeRef.current.kind === 'legacy') {
      const before = clonePlan(current);
      const next = stripInvalidPlants({
        ...resizeGrid(current, Math.max(MIN_DIM_M, draftWidth), Math.max(MIN_DIM_M, draftHeight), draftSurface),
        allowOutsideBeds: draftAllowOutsideBeds,
        surface: draftSurface,
      });
      const crops = cropCellCount(current) - cropCellCount(next);
      const ground = Object.keys(current.ground).length - Object.keys(next.ground).length;
      if ((crops || ground) && !confirmResize) {
        setPendingResize({ widthM: next.widthM, heightM: next.heightM, crops, ground, equipment: 0 });
        return;
      }
      setPendingResize(null);
      setDraftWidth(next.widthM);
      setDraftHeight(next.heightM);
      replacePlan(next, { save: true, recordHistory: before });
      setSettingsOpen(false);
      fitToView();
      return;
    }
    const active = environmentRef.current;
    if (!active) return;
    const beforePlan = canonicalPlanRef.current ?? active.plan;
    const surface = LEGACY_SURFACE_FOR_ARCHETYPE[active.archetype];
    const resized = resizeGrid(beforePlan, draftWidth, draftHeight, surface);
    const { widthM, heightM, cellM } = resized;
    const layout = layoutWithinBounds(active.layout, widthM, heightM);
    const candidate = { ...active, widthM, heightM, cellM, layout };
    let nextPlan = stripInvalidPlants({ ...resized, allowOutsideBeds: draftAllowOutsideBeds });
    const groundMap = { ...nextPlan.ground };
    const plantingMap = { ...nextPlan.planting };
    const plantedAtMap = nextPlan.plantedAt ? { ...nextPlan.plantedAt } : undefined;
    for (const key of Object.keys(groundMap)) {
      if (cellOverlapsReservedArea(candidate, key)) delete groundMap[key];
    }
    for (const key of Object.keys(plantingMap)) {
      if (cellOverlapsReservedArea(candidate, key)) {
        delete plantingMap[key];
        if (plantedAtMap) delete plantedAtMap[key];
      }
    }
    nextPlan = pruneTargetsForLayout({
      ...nextPlan,
      ground: groundMap,
      planting: plantingMap,
      ...(plantedAtMap ? { plantedAt: plantedAtMap } : {}),
    }, layout);
    const crops = cropCellCount(beforePlan) - cropCellCount(nextPlan);
    const ground = Object.keys(beforePlan.ground).length - Object.keys(nextPlan.ground).length;
    const equipment = (active.instances ?? []).filter((item) => {
      const mount = item.mount;
      return item.x + item.widthM > widthM || item.y + item.depthM > heightM ||
        (mount.kind === 'growing-level' && !layout?.growingSpaces.some((space) =>
          space.id === mount.growingSpaceId && space.levels.some((level) => level.id === mount.levelId),
        )) || instanceOverlapsReservedArea(candidate, item);
    }).length;
    if ((crops + ground + equipment > 0) && !confirmResize) {
      setPendingResize({ widthM, heightM, crops, ground, equipment });
      return;
    }
    const nextEnvironment: Environment = {
      ...active,
      widthM,
      heightM,
      cellM,
      plan: nextPlan,
      layout,
      ...(active.instances ? { instances: active.instances.filter((item) => {
        const mount = item.mount;
        return item.x + item.widthM <= widthM && item.y + item.depthM <= heightM &&
          (mount.kind !== 'growing-level' || !!layout?.growingSpaces.some((space) =>
            space.id === mount.growingSpaceId && space.levels.some((level) => level.id === mount.levelId),
          )) && !instanceOverlapsReservedArea(candidate, item);
      }) } : {}),
    };
    setPendingResize(null);
    void commitEnvironment(nextEnvironment).then((saved) => {
      setDraftWidth(saved.widthM);
      setDraftHeight(saved.heightM);
      setSettingsOpen(false);
      fitToView();
    }).catch((error) => toast.error((error as Error).message));
  }, [commitEnvironment, draftAllowOutsideBeds, draftHeight, draftSurface, draftWidth, fitToView, replacePlan]);

  const cancelResize = useCallback(() => setPendingResize(null), []);

  const exportPng = useCallback(async () => {
    const plan = planRef.current;
    if (!plan) return;
    try {
      const background = environment ? archetypes[environment.archetype].bg : undefined;
      const worldLabel = environment?.label ?? 'Plot';
      const title = environment
        ? `${farm?.name ?? 'Farm'} · ${worldLabel} · ${activeTargetLabel}`
        : `${farm?.name ?? 'Farm'} Plot Plan`;
      const context = environment && ENV_RECORDS_ENABLED ? { environment, target: activeTarget } : undefined;
      const blob = await renderPlanToPng(plan, crops, title, background, context);
      const fileScope = environment ? `${worldLabel}-${activeTargetLabel}` : 'plot';
      const filename = `${(farm?.name ?? 'farm').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${fileScope.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      downloadBlob(blob, filename);
      // DES-006: the export used to give no feedback at all.
      toast.success(`Exported ${filename}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [activeTarget, activeTargetLabel, crops, environment, farm?.name]);

  const exportCsv = useCallback(() => {
    if (!stats) return;
    const worldLabel = environment?.label ?? 'Legacy plan';
    const rows = [
      ['growing_world', 'growing_target', 'crop', 'variety', 'plants_needed', 'spacing_cm', 'row_spacing_cm', 'seeds_est', 'sow_window'],
      ...stats.perCrop.map((stat) => [
        worldLabel,
        activeTargetLabel,
        stat.crop.name,
        stat.crop.isCustom ? 'Custom' : '',
        stat.plants,
        stat.crop.spacingCm ?? 30,
        stat.crop.rowSpacingCm ?? stat.crop.spacingCm ?? 30,
        Math.ceil(stat.plants * 1.5),
        sowWindow(stat.crop),
      ]),
    ];
    const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n');
    const fileBase = (farm?.name ?? 'farm').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const scope = `${worldLabel}-${activeTargetLabel}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${fileBase}-${scope}-shopping-list.csv`);
  }, [activeTargetLabel, environment?.label, farm?.name, stats]);

  const exportJson = useCallback(() => {
    const plan = planRef.current;
    if (!plan) return;
    const fileBase = (farm?.name ?? 'farm').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const fileScope = environment
      ? `${environment.label}-${activeTargetLabel}`.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      : 'plan';
    const filename = `${fileBase}-${fileScope}.json`;
    downloadBlob(
      new Blob([serializePlanJson(plan)], { type: 'application/json;charset=utf-8' }),
      filename,
    );
    toast.success(`Exported ${filename}`);
  }, [activeTargetLabel, environment, farm?.name]);

  const importJson = useCallback(async (file: File) => {
    try {
      const imported = parsePlanJson(await file.text(), farmId);
      const previous = planRef.current;
      if (!previous) throw new Error('Select a saved plan before importing.');
      const environmentScope = ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && environmentRef.current;
      const next = environmentScope
        ? stripInvalidPlants(clampPlan({
            ...imported,
            widthM: previous.widthM,
            heightM: previous.heightM,
            cellM: previous.cellM,
            allowOutsideBeds: previous.allowOutsideBeds,
            ...(previous.surface ? { surface: previous.surface } : {}),
          }))
        : imported;
      const saveSnapshot = replacePlan(next, { save: true, recordHistory: clonePlan(previous) });
      if (!environmentScope) {
        setDraftWidth(imported.widthM);
        setDraftHeight(imported.heightM);
        setDraftAllowOutsideBeds(imported.allowOutsideBeds);
        setDraftSurface(imported.surface ?? 'outdoor');
      }
      setSettingsOpen(false);
      fitToView();
      if (saveSnapshot && await flushPlanSaveRevision(saveSnapshot)) toast.success('Plan imported and saved locally.');
      else toast.error('Plan imported, but could not be saved locally. Retry the save before leaving.');
    } catch (err) {
      toast.error((err as Error).message);
    }
  }, [farmId, fitToView, flushPlanSaveRevision, replacePlan]);

  const recordLoading = ENV_RECORDS_ENABLED ? siteLoading || selectionLoading : planLoading;
  const isLoading = farmLoading || cropsLoading || recordLoading || initializedFarmRef.current !== farmId;

  useEffect(() => {
    if (recordLoading || cropsLoading) return;
    if (initializedFarmRef.current === farmId) return;
    initializedFarmRef.current = farmId;
    undoRef.current = [];
    redoRef.current = [];
    setHistoryVersion((version) => version + 1);
    setPendingFill(null);
    setPendingResize(null);
    setSelectedKey(null);
    setHoverKey(null);
    const pendingPlans = getPendingPlanWorkSnapshot(farmId);
    if (ENV_RECORDS_ENABLED) {
      const site = storedSite ? siteWithPendingPlanSnapshots(cloneSite(storedSite)) : null;
      if (site) {
        queryClient.setQueryData(['site-plan', farmId], site);
        for (const pending of pendingPlans) {
          if (pending.target.environmentId !== null) {
            queryClient.setQueryData(['plan', farmId, pending.target.environmentId], clonePlan(pending.plan));
          }
        }
      }
      siteRef.current = site;
      setSitePlan(site);
      const selected = storedSelection ?? null;
      const active = site?.environments.find((entry) => entry.id === selected) ?? null;
      setSelectedEnvironmentId(active?.id ?? null);
      setStaleSelectionId(selected && !active ? selected : null);
      if (active) {
        activateEnvironment(active);
      } else {
        scopeRef.current = { kind: 'site' };
        setScope({ kind: 'site' });
        environmentRef.current = null;
        setEnvironment(null);
        planRef.current = null;
        canonicalPlanRef.current = null;
        activeTargetRef.current = { kind: 'floor' };
        setActiveTarget({ kind: 'floor' });
        setStats(null);
        setPairings([]);
        setPlanVersion((version) => version + 1);
      }
      return;
    }
    const pendingLegacyPlan = pendingPlans.find((entry) => entry.target.environmentId === null)?.plan;
    const plan = pendingLegacyPlan
      ? clonePlan(pendingLegacyPlan)
      : storedPlan ? clonePlan(storedPlan) : createDefaultPlan(farmId);
    if (pendingLegacyPlan) queryClient.setQueryData(['plan', farmId], clonePlan(pendingLegacyPlan));
    scopeRef.current = { kind: 'legacy' };
    setScope({ kind: 'legacy' });
    siteRef.current = null;
    setSitePlan(null);
    environmentRef.current = null;
    setEnvironment(null);
    planRef.current = plan;
    canonicalPlanRef.current = plan;
    setDraftWidth(plan.widthM);
    setDraftHeight(plan.heightM);
    setDraftAllowOutsideBeds(plan.allowOutsideBeds);
    setDraftSurface(plan.surface ?? 'outdoor');
    updateStats(plan);
    setPlanVersion((version) => version + 1);
    didInitialFitRef.current = false;
    if (canvasRef.current && shellRef.current) {
      const rect = shellRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        fitToView();
        didInitialFitRef.current = true;
      }
    }
  }, [activateEnvironment, cropsLoading, farmId, fitToView, queryClient, recordLoading, storedPlan, storedSelection, storedSite, updateStats]);

  useEffect(() => {
    if (!activeCropId && crops.length > 0) setActiveCropId(crops[0].id);
  }, [activeCropId, crops]);

  // ?crop=<id> before the hash (Crop Library → "Plant in garden") preselects
  // the crop and arms the brush so the user lands ready to paint.
  const cropParamAppliedRef = useRef(false);
  useEffect(() => {
    if (cropParamAppliedRef.current || crops.length === 0) return;
    const raw = new URLSearchParams(window.location.search).get('crop');
    if (!raw) return;
    cropParamAppliedRef.current = true;
    const cropId = Number(raw);
    if (!Number.isInteger(cropId) || !crops.some((crop) => crop.id === cropId)) return;
    setActiveCropId(cropId);
    setTool('brush');
  }, [crops]);

  // Rect/fill tools have no erase payload; keep the shared mode picker sane.
  useEffect(() => {
    if ((tool === 'rect' || tool === 'fill') && rectMode === 'erase') setRectMode('plants');
  }, [rectMode, tool]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const shell = shellRef.current;
    if (!canvas || !shell) return;
    const resize = () => {
      const rect = shell.getBoundingClientRect();
      canvas.width = Math.max(320, Math.floor(rect.width));
      canvas.height = Math.max(320, Math.floor(rect.height));
      viewportRef.current = { ...viewportRef.current, viewW: canvas.width, viewH: canvas.height };
      if (!didInitialFitRef.current) {
        fitToView();
        didInitialFitRef.current = true;
      } else {
        setViewportVersion((v) => v + 1);
      }
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [isLoading, fitToView]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheelHandler = (event: WheelEvent) => handleWheel(event);
    canvas.addEventListener('wheel', wheelHandler, { passive: false });
    return () => canvas.removeEventListener('wheel', wheelHandler);
  }, [isLoading, handleWheel]);

  // P0-4: track canvas-area focus so Space is only ever hijacked while the
  // canvas itself holds focus (focused buttons keep native Space activation).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onFocus = () => { canvasFocusedRef.current = true; };
    const onBlur = () => { canvasFocusedRef.current = false; };
    canvas.addEventListener('focus', onFocus);
    canvas.addEventListener('blur', onBlur);
    return () => {
      canvas.removeEventListener('focus', onFocus);
      canvas.removeEventListener('blur', onBlur);
    };
  }, [isLoading]);

  useEffect(() => {
    redraw();
  }, [hoverKey, planVersion, rectPreview, redraw, viewportVersion]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      // Flight owns the keyboard (including Escape) while it has input captured.
      if (isInputCaptured()) return;
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelStroke();
        return;
      }
      if (event.code === 'Space') {
        // Only capture Space while the canvas area holds focus; otherwise the
        // browser's default activates the focused button (a11y fix).
        if (!canvasFocusedRef.current) return;
        event.preventDefault();
        spaceHeldRef.current = true;
        setSpaceHeld(true);
        return;
      }
      if (mod || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === '[' || key === ']') {
        const currentIndex = BRUSH_SIZES.indexOf(brushSize);
        const direction = key === ']' ? 1 : -1;
        const nextIndex = (currentIndex + direction + BRUSH_SIZES.length) % BRUSH_SIZES.length;
        setBrushSize(BRUSH_SIZES[nextIndex]);
        return;
      }
      if (key === 'v') setTool('select');
      else if (key === 'b') setTool('brush');
      else if (key === 'r') setTool('rect');
      else if (key === 'l') setTool('line');
      else if (key === 'g') setTool('fill');
      else if (key === 'i') setTool('pick');
      else if (key === 'a' && !isStudioNavActive()) setTool('asset');
      else if (key === 'e' && !isStudioNavActive()) setTool('erase');
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'Space') {
        spaceHeldRef.current = false;
        setSpaceHeld(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [brushSize, cancelStroke, redo, undo]);

  // Preference persistence: single writer effect per flag keeps localStorage
  // in lockstep no matter how many UI surfaces flip the toggle.
  useEffect(() => { writePref(PREF_KEYS.overlaySpacing, showSpacing); }, [showSpacing]);
  useEffect(() => { writePref(PREF_KEYS.overlayCompanions, showCompanions); }, [showCompanions]);
  useEffect(() => { writePref(PREF_KEYS.layerPlants, showPlants); }, [showPlants]);
  useEffect(() => { writePref(PREF_KEYS.layerGround, showGround); }, [showGround]);

  // Load per-farm 2D photo trace underlay from local IndexedDB.
  useEffect(() => {
    let cancelled = false;
    const revokeCurrentUrl = () => {
      if (underlayObjectUrlRef.current) {
        URL.revokeObjectURL(underlayObjectUrlRef.current);
        underlayObjectUrlRef.current = null;
      }
    };
    setUnderlayMetaState(null);
    setUnderlayImage(null);
    setCalibratingUnderlay(null);
    revokeCurrentUrl();

    void loadUnderlayBlob(farmId).then((stored) => {
      if (cancelled || !stored) return;
      const url = URL.createObjectURL(stored.blob);
      const img = new Image();
      img.onload = () => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        revokeCurrentUrl();
        underlayObjectUrlRef.current = url;
        setUnderlayMetaState(stored.meta);
        setUnderlayImage(img);
        setUnderlayVisible(true);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
      };
      img.src = url;
    }).catch(() => {
      // Underlay is strictly optional.
    });

    return () => {
      cancelled = true;
      revokeCurrentUrl();
    };
  }, [farmId]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const record = await loadTerrain(farmId);
      if (active) setTerrain(record);
    };
    const onUpdate = (event: Event) => {
      if ((event as CustomEvent<{ farmId: number }>).detail?.farmId === farmId) void refresh();
    };
    setTerrain(null);
    setTerrainError(null);
    setTerrainLoading(false);
    void refresh();
    window.addEventListener(TERRAIN_UPDATED_EVENT, onUpdate);
    return () => {
      active = false;
      terrainRequest.current?.abort();
      terrainRequest.current = null;
      window.removeEventListener(TERRAIN_UPDATED_EVENT, onUpdate);
    };
  }, [farmId]);

  const terrainStale = !!(terrain && farm && planRef.current &&
    isTerrainStale(terrain, farm.lat, farm.lng, planRef.current.widthM, planRef.current.heightM));

  const applyUnderlayBlob = useCallback(async (
    blob: Blob, input: UnderlayMeta | { source: 'upload'; filename: string }, toastMessage?: string,
    signal?: AbortSignal,
  ) => {
    const plan = planRef.current;
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image file.'));
        el.src = url;
      });
      signal?.throwIfAborted();
      const naturalWidth = Math.max(1, img.naturalWidth || img.width || 1);
      const naturalHeight = Math.max(1, img.naturalHeight || img.height || 1);
      const planW = plan?.widthM ?? 10;
      const planH = plan?.heightM ?? 8;
      const scaleMetersPerPx = Math.min(planW / naturalWidth, planH / naturalHeight);
      const meta: UnderlayMeta = 'naturalWidth' in input ? {
        ...input, naturalWidth, naturalHeight,
        scaleMetersPerPx: input.scaleMetersPerPx * input.naturalWidth / naturalWidth,
      } : {
        ...input, opacity: 0.5, scaleMetersPerPx,
        offsetXM: (planW - naturalWidth * scaleMetersPerPx) / 2,
        offsetYM: (planH - naturalHeight * scaleMetersPerPx) / 2,
        rotationDeg: 0, locked: false, naturalWidth, naturalHeight,
      };
      const writeStatus = await saveUnderlayBlobWithStatus(farmId, blob, meta);
      signal?.throwIfAborted();
      if (underlayObjectUrlRef.current) URL.revokeObjectURL(underlayObjectUrlRef.current);
      underlayObjectUrlRef.current = url;
      setUnderlayMetaState(meta);
      setUnderlayImage(img);
      setUnderlayVisible(true);
      setCalibratingUnderlay(null);
      if (writeStatus.persisted) {
        toast.success(toastMessage ?? `Loaded trace photo “${meta.filename}” (saved in this browser only; excluded from JSON backups).`);
      } else {
        toast.warning(`Loaded trace photo “${meta.filename}” for this session only — browser media storage is full or unavailable.`);
      }
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }, [farmId]);

  const uploadUnderlay = useCallback(async (file: File) => {
    try {
      await applyUnderlayBlob(file, { source: 'upload', filename: file.name });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not load trace photo.');
    }
  }, [applyUnderlayBlob]);

  const cancelSiteTerrainFetch = useCallback(() => {
    terrainRequest.current?.abort();
  }, []);

  const fetchSiteTerrainAndAerial = useCallback(async () => {
    const plan = planRef.current;
    if (!farm || !plan || terrainRequest.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    terrainRequest.current = controller;
    setTerrainLoading(true);
    setTerrainError(null);
    try {
      const { lat, lng } = farm;
      const soil = queryClient.getQueryData<SoilProfile>(['soil-profile', lat, lng]);
      const result = await fetchLandData({
        farmId, lat, lng, widthM: plan.widthM, heightM: plan.heightM,
        restrictionDepthCm: soil ? soil.bedrockDepthMinCm ?? null : cachedBedrockDepth(lat, lng),
      }, { signal });
      signal.throwIfAborted();
      if (result.terrain) await saveTerrain(result.terrain);
      signal.throwIfAborted();
      if (result.aerial) {
        await applyUnderlayBlob(result.aerial.blob, result.aerial.meta, `Loaded ${result.aerial.meta.filename}.`, signal);
      }
      signal.throwIfAborted();
      const prefix = result.terrain ? 'Terrain loaded. ' : result.aerial ? 'Aerial loaded. ' : '';
      if (result.errors.length) setTerrainError(prefix + result.errors.join(' '));
    } catch (error) {
      if (!signal.aborted) setTerrainError(error instanceof Error ? error.message : 'Could not load land data.');
    } finally {
      if (terrainRequest.current === controller) {
        terrainRequest.current = null;
        setTerrainLoading(false);
      }
    }
  }, [applyUnderlayBlob, farm, farmId, queryClient]);

  const importDetectedFeaturesToBlueprint = useCallback(() => {
    const counts = { trees: 0, paths: 0 };
    const plan = planRef.current;
    const active = environmentRef.current;
    const surface = active ? LEGACY_SURFACE_FOR_ARCHETYPE[active.archetype] : plan?.surface;
    if (!plan || !terrain?.features || terrain.farmId !== farmId || terrainStale ||
        (surface && surface !== 'outdoor') || activeTargetRef.current.kind !== 'floor') return counts;

    const next = clonePlan(plan);
    const { cellM, widthM, heightM } = plan;
    const cols = planCols(plan), rows = planRows(plan);
    const stamp = (x: number, y: number, slug: 'fruit-tree' | 'path-gravel') => {
      if (!(x >= 0 && x < cols && y >= 0 && y < rows)) return;
      const key = cellKey(x, y);
      if (key in next.ground || key in next.planting) return;
      if (active) {
        const cell = { x: x * cellM, y: y * cellM, widthM: cellM, depthM: cellM };
        if (cellOverlapsReservedArea(active, key) || instanceAtTargetCell(active, key, { kind: 'floor' }) ||
            active.layout?.growingSpaces.some(space => rectangleOverlaps(cell, space))) return;
      }
      next.ground[key] = slug;
      if (slug === 'fruit-tree') counts.trees++;
      else counts.paths++;
    };

    // Clip before rasterizing. Overpass ways can have endpoints far outside the parcel.
    for (const { points } of terrain.features.roads) {
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1];
        const dx = points[i][0] - x, dz = points[i][1] - z;
        if (![x, z, dx, dz].every(Number.isFinite)) continue;
        let start = 0, end = 1;
        for (const [origin, delta, span] of [[x, dx, widthM], [z, dz, heightM]]) {
          if (delta === 0) {
            if (origin < -span / 2 || origin >= span / 2) end = -1;
            continue;
          }
          const a = (-span / 2 - origin) / delta;
          const b = (span / 2 - origin) / delta;
          start = Math.max(start, Math.min(a, b));
          end = Math.min(end, Math.max(a, b));
        }
        if (!(start <= end)) continue;
        const col = (t: number) => Math.floor((x + t * dx + widthM / 2) / cellM);
        const row = (t: number) => Math.floor((z + t * dz + heightM / 2) / cellM);
        for (const [cx, cy] of bresenhamCells(col(start), row(start), col(end), row(end))) {
          stamp(cx, cy, 'path-gravel');
        }
      }
    }
    for (const { xM, zM } of terrain.features.treeClusters) {
      stamp(Math.floor((xM + widthM / 2) / cellM), Math.floor((zM + heightM / 2) / cellM), 'fruit-tree');
    }
    if (counts.trees + counts.paths) {
      replacePlan(next, { save: true, recordHistory: plan });
      toast.success(`Added ${counts.trees} tree${counts.trees === 1 ? '' : 's'} and ${counts.paths} gravel path cell${counts.paths === 1 ? '' : 's'}. Undo once to remove them.`);
    } else {
      toast.info('No empty cells matched the detected trees or paths.');
    }
    return counts;
  }, [farmId, replacePlan, terrain, terrainStale]);

  const clearSiteTerrain = useCallback(async () => {
    cancelSiteTerrainFetch();
    setTerrainError(null);
    await deleteTerrain(farmId);
  }, [cancelSiteTerrainFetch, farmId]);

  const setUnderlayMeta = useCallback((patch: Partial<UnderlayMeta>) => {
    setUnderlayMetaState((current) => {
      if (!current) return current;
      const next = { ...current, ...patch };
      void persistUnderlayMeta(farmId, patch);
      return next;
    });
  }, [farmId]);

  const clearUnderlay = useCallback(async () => {
    await deleteUnderlayBlob(farmId);
    if (underlayObjectUrlRef.current) {
      URL.revokeObjectURL(underlayObjectUrlRef.current);
      underlayObjectUrlRef.current = null;
    }
    setUnderlayMetaState(null);
    setUnderlayImage(null);
    setCalibratingUnderlay(null);
    toast.success('Trace photo removed');
  }, [farmId]);

  const startUnderlayCalibration = useCallback(() => {
    if (!underlayMeta) return;
    setCalibratingUnderlay({});
  }, [underlayMeta]);

  const cancelUnderlayCalibration = useCallback(() => {
    setCalibratingUnderlay(null);
  }, []);

  const applyUnderlayCalibration = useCallback((realDistanceM: number) => {
    if (!calibratingUnderlay?.p1 || !calibratingUnderlay.p2 || !underlayMeta) return;
    const { p1, p2 } = calibratingUnderlay;
    const measuredM = Math.hypot(p2.xM - p1.xM, p2.yM - p1.yM);
    if (!Number.isFinite(realDistanceM) || realDistanceM <= 0.05 || measuredM <= 0.01) {
      toast.error('Pick two distinct points and enter a valid positive distance.');
      return;
    }
    const ratio = realDistanceM / measuredM;
    const nextScale = underlayMeta.scaleMetersPerPx * ratio;
    const nextOffsetXM = p1.xM + (underlayMeta.offsetXM - p1.xM) * ratio;
    const nextOffsetYM = p1.yM + (underlayMeta.offsetYM - p1.yM) * ratio;
    setUnderlayMeta({
      scaleMetersPerPx: nextScale,
      offsetXM: nextOffsetXM,
      offsetYM: nextOffsetYM,
    });
    setCalibratingUnderlay(null);
    toast.success('Trace photo calibrated to real-world scale');
  }, [calibratingUnderlay, setUnderlayMeta, underlayMeta]);

  const setSelectedPlantedAt = useCallback((isoDate: string, scopeMode: 'cell' | 'crop' = 'cell') => {
    const plan = planRef.current;
    if (!plan || !selectedKey) return;
    const cropId = plan.planting[selectedKey];
    if (cropId === undefined) return;
    const trimmed = isoDate.trim();
    if (trimmed !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return;

    const before = clonePlan(plan);
    const next = clonePlan(plan);
    const plantedAt = { ...(next.plantedAt ?? {}) };
    const targetKeys = scopeMode === 'crop'
      ? Object.entries(next.planting)
          .filter(([, id]) => id === cropId)
          .map(([key]) => key)
      : [selectedKey];

    for (const key of targetKeys) {
      if (trimmed) plantedAt[key] = trimmed;
      else delete plantedAt[key];
    }
    if (Object.keys(plantedAt).length > 0) next.plantedAt = plantedAt;
    else delete next.plantedAt;
    replacePlan(next, { save: true, recordHistory: before });
  }, [replacePlan, selectedKey]);

  const toggleSpacing = useCallback(() => setShowSpacing((v) => !v), []);
  const toggleCompanions = useCallback(() => setShowCompanions((v) => !v), []);
  const toggleSimMoisture = useCallback(() => setShowSimMoisture((v) => !v), []);
  const toggleSimStress = useCallback(() => setShowSimStress((v) => !v), []);
  const toggleSimReady = useCallback(() => setShowSimReady((v) => !v), []);
  const togglePlantsLayer = useCallback(() => setShowPlants((v) => !v), []);
  const toggleGroundLayer = useCallback(() => setShowGround((v) => !v), []);

  const zoomPct = useMemo(
    () => Math.round((viewportRef.current.cellPx / ZOOM_BASE_PX) * 100),
    [viewportVersion],
  );
  const zoomLabel = `${Math.round(viewportRef.current.cellPx)} px/cell`;
  const antagonists = pairings.filter((p) => p.kind === 'antagonist');
  const companions = pairings.filter((p) => p.kind === 'companion');

  // --- Nested Structure Portals (Slice 01) & 3D Studio Spatial Ops (Slice 02) ---
  const environmentAncestry = useMemo(
    () => resolveEnvironmentAncestry(environment, sitePlan?.environments ?? []),
    [environment, sitePlan?.environments],
  );

  const environmentTree = useMemo(
    () => buildEnvironmentTree(sitePlan?.environments ?? []),
    [sitePlan?.environments],
  );

  const structurePortals = useMemo(() => {
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan) return [];
    return extractStructurePortals(basePlan, environment?.id, sitePlan?.environments ?? [], environment);
  }, [environment, sitePlan?.environments, planVersion]);

  const movableStructures = useMemo(() => {
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan) return [];
    return extractMovableStructures(basePlan, environment);
  }, [environment, planVersion]);

  const environmentIssues = useMemo(
    () => (environment ? auditEnvironmentGeometry(environment) : []),
    [environment],
  );

  const syncPortalChildAfterAnchorEdit = useCallback(async (
    parentEnv: Environment,
    slug: string,
    oldBounds: GridBounds,
    newBounds: GridBounds,
  ) => {
    const site = siteRef.current;
    if (!site) return;
    const cellM = parentEnv.cellM > 0 ? parentEnv.cellM : 0.25;
    const oldAnchorCandidate = {
      regionKey: `${slug}@${oldBounds.minCx},${oldBounds.minCz}`,
      slug,
      xM: Math.round(oldBounds.minCx * cellM * 1000) / 1000,
      yM: Math.round(oldBounds.minCz * cellM * 1000) / 1000,
      widthM: Math.round((oldBounds.maxCx - oldBounds.minCx + 1) * cellM * 1000) / 1000,
      heightM: Math.round((oldBounds.maxCz - oldBounds.minCz + 1) * cellM * 1000) / 1000,
    };
    const linked = findLinkedPortalEnvironment(parentEnv.id, oldAnchorCandidate, site.environments);
    if (!linked) return;

    const nextXM = Math.round(newBounds.minCx * cellM * 1000) / 1000;
    const nextYM = Math.round(newBounds.minCz * cellM * 1000) / 1000;
    const nextWidthM = Math.round((newBounds.maxCx - newBounds.minCx + 1) * cellM * 1000) / 1000;
    const nextHeightM = Math.round((newBounds.maxCz - newBounds.minCz + 1) * cellM * 1000) / 1000;
    const dims = portalDimensionsForEnvironment(nextWidthM, nextHeightM, linked.cellM);
    const nextAnchor = buildPortalAnchor({
      slug,
      xM: nextXM,
      yM: nextYM,
      widthM: nextWidthM,
      heightM: nextHeightM,
      regionKey: `${slug}@${newBounds.minCx},${newBounds.minCz}`,
    });

    const layout = layoutWithinBounds(linked.layout, dims.widthM, dims.heightM);
    const plan = pruneTargetsForLayout(clampPlan({ ...linked.plan, widthM: dims.widthM, heightM: dims.heightM }), layout);
    const updatedChild: Environment = {
      ...linked,
      widthM: dims.widthM,
      heightM: dims.heightM,
      plan,
      layout,
      parentAnchor: nextAnchor,
    };
    try {
      const saved = await apiFetch.saveEnvironment(updatedChild);
      const currentSite = siteRef.current;
      if (currentSite) {
        updateSiteCache({
          ...currentSite,
          environments: currentSite.environments.map((e) => (e.id === saved.id ? saved : e)),
        });
      }
    } catch {
      // Non-fatal: child portal will re-sync on next entry.
    }
  }, [updateSiteCache]);

  const enterStructurePortal = useCallback(async (candidate: StructurePortalCandidate): Promise<Environment | null> => {
    if (!ENV_RECORDS_ENABLED) {
      toast.info('Enable growing-world environments to enter structures.');
      return null;
    }
    const parent = environmentRef.current;
    if (!parent) return null;
    finishStroke();
    await environmentMutationRef.current?.catch(() => undefined);
    await flushAutosave();

    const site = siteRef.current;
    const existing = findLinkedPortalEnvironment(parent.id, candidate, site?.environments ?? []);
    if (existing) {
      const dims = portalDimensionsForEnvironment(candidate.widthM, candidate.heightM, existing.cellM);
      const anchor = buildPortalAnchor(candidate);
      const needsSync =
        Math.abs(existing.widthM - dims.widthM) > 1e-4 ||
        Math.abs(existing.heightM - dims.heightM) > 1e-4 ||
        existing.parentAnchor?.regionKey !== anchor.regionKey ||
        existing.parentAnchor?.xM !== anchor.xM ||
        existing.parentAnchor?.yM !== anchor.yM;
      if (needsSync) {
        await saveWorld({
          ...existing,
          widthM: dims.widthM,
          heightM: dims.heightM,
          parentAnchor: anchor,
        });
      }
      selectEnvironment(existing.id);
      return existing;
    }

    if (!canNestInEnvironment(parent, site?.environments ?? [])) {
      toast.warning(`Maximum environment nesting depth (${MAX_ENVIRONMENT_NESTING_DEPTH}) reached.`);
      return null;
    }

    const input = buildPortalEnvironmentInput(parent, candidate);
    const created = await createWorld(input);
    toast.success(`Entered ${created.label} (${created.widthM}×${created.heightM} m)`);
    return created;
  }, [createWorld, finishStroke, flushAutosave, saveWorld, selectEnvironment]);

  const exitToParentEnvironment = useCallback(() => {
    const parentId = environmentRef.current?.parentEnvironmentId;
    if (!parentId) return;
    const exists = siteRef.current?.environments.some((entry) => entry.id === parentId);
    if (!exists) return;
    selectEnvironment(parentId);
  }, [selectEnvironment]);

  const commitFloorStructurePlan = useCallback(async (
    nextPlan: PlanState,
    beforePlan: PlanState,
    portalSync?: { slug: string; oldBounds: GridBounds; newBounds: GridBounds },
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const current = environmentRef.current;
    if (ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && current) {
      await commitEnvironment({ ...current, plan: nextPlan });
      if (portalSync) {
        await syncPortalChildAfterAnchorEdit(current, portalSync.slug, portalSync.oldBounds, portalSync.newBounds);
      }
      return;
    }
    replacePlan(nextPlan, { save: true, recordHistory: beforePlan });
  }, [commitEnvironment, replacePlan, syncPortalChildAfterAnchorEdit]);

  const detachPortalChildAfterAnchorDelete = useCallback(async (
    parentEnv: Environment,
    slug: string,
    oldBounds: GridBounds,
  ) => {
    const site = siteRef.current;
    if (!site) return;
    const cellM = parentEnv.cellM > 0 ? parentEnv.cellM : 0.25;
    const oldAnchorCandidate = {
      regionKey: `${slug}@${oldBounds.minCx},${oldBounds.minCz}`,
      slug,
      xM: Math.round(oldBounds.minCx * cellM * 1000) / 1000,
      yM: Math.round(oldBounds.minCz * cellM * 1000) / 1000,
      widthM: Math.round((oldBounds.maxCx - oldBounds.minCx + 1) * cellM * 1000) / 1000,
      heightM: Math.round((oldBounds.maxCz - oldBounds.minCz + 1) * cellM * 1000) / 1000,
    };
    const linked = findLinkedPortalEnvironment(parentEnv.id, oldAnchorCandidate, site.environments);
    if (!linked) return;
    const detached: Environment = { ...linked };
    delete detached.parentEnvironmentId;
    delete detached.parentAnchor;
    try {
      const saved = await apiFetch.saveEnvironment(detached);
      const currentSite = siteRef.current;
      if (currentSite) {
        updateSiteCache({
          ...currentSite,
          environments: currentSite.environments.map((e) => (e.id === saved.id ? saved : e)),
        });
      }
    } catch {
      // Non-fatal: child environment remains preserved on the site.
    }
  }, [updateSiteCache]);

  const moveStructureRegion = useCallback(async (
    cells: readonly string[],
    dxCells: number,
    dyCells: number,
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan || cells.length === 0) return null;
    const firstSlug = basePlan.ground[cells[0]!];
    const before = clonePlan(basePlan);
    const result = moveGroundRegionInPlan(basePlan, cells, dxCells, dyCells);
    if (!result.changed) return result;
    const oldBounds: GridBounds = {
      minCx: result.bounds.minCx - result.appliedDx,
      minCz: result.bounds.minCz - result.appliedDy,
      maxCx: result.bounds.maxCx - result.appliedDx,
      maxCz: result.bounds.maxCz - result.appliedDy,
    };
    await commitFloorStructurePlan(
      result.plan,
      before,
      firstSlug ? { slug: firstSlug, oldBounds, newBounds: result.bounds } : undefined,
    );
    return result;
  }, [commitFloorStructurePlan]);

  const resizeStructureRegion = useCallback(async (
    slug: string,
    oldBounds: GridBounds,
    newBounds: GridBounds,
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan) return null;
    const before = clonePlan(basePlan);
    const result = resizeGroundRegionInPlan(basePlan, slug, oldBounds, newBounds);
    if (result.blockedCells > 0) {
      toast.warning(`Resize blocked: ${result.blockedCells} cell${result.blockedCells === 1 ? '' : 's'} occupied by another structure.`);
      return result;
    }
    if (!result.changed) return result;
    await commitFloorStructurePlan(
      result.plan,
      before,
      { slug, oldBounds, newBounds: result.bounds },
    );
    return result;
  }, [commitFloorStructurePlan]);

  const rotateStructureRegion = useCallback(async (cells: readonly string[]) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan || cells.length === 0) return null;
    const firstSlug = basePlan.ground[cells[0]!];
    let minCx = Infinity, maxCx = -Infinity, minCz = Infinity, maxCz = -Infinity;
    for (const k of cells) {
      const [cx, cz] = parseKey(k);
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
      if (cz < minCz) minCz = cz;
      if (cz > maxCz) maxCz = cz;
    }
    const oldBounds: GridBounds = { minCx, minCz, maxCx, maxCz };
    const before = clonePlan(basePlan);
    const result = rotateGroundRegionInPlan(basePlan, cells);
    if (!result.changed) return result;
    await commitFloorStructurePlan(
      result.plan,
      before,
      firstSlug ? { slug: firstSlug, oldBounds, newBounds: result.bounds } : undefined,
    );
    return result;
  }, [commitFloorStructurePlan]);

  const deleteStructureRegion = useCallback(async (cells: readonly string[]) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan || cells.length === 0) return;
    const firstSlug = basePlan.ground[cells[0]!];
    let minCx = Infinity, maxCx = -Infinity, minCz = Infinity, maxCz = -Infinity;
    for (const k of cells) {
      const [cx, cz] = parseKey(k);
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
      if (cz < minCz) minCz = cz;
      if (cz > maxCz) maxCz = cz;
    }
    const oldBounds: GridBounds = { minCx, minCz, maxCx, maxCz };
    const currentEnv = environmentRef.current;
    const before = clonePlan(basePlan);
    const next = deleteGroundRegionInPlan(basePlan, cells);
    await commitFloorStructurePlan(next, before);
    if (currentEnv && firstSlug) {
      await detachPortalChildAfterAnchorDelete(currentEnv, firstSlug, oldBounds);
    }
    setSelectedKey(null);
  }, [commitFloorStructurePlan, detachPortalChildAfterAnchorDelete]);

  const moveEquipmentInstance = useCallback(async (
    instanceId: string,
    nextRect: { x: number; y: number; widthM: number; depthM: number },
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const current = environmentRef.current;
    if (!ENV_RECORDS_ENABLED || !current) return null;
    const result = moveOrResizeEquipmentInstance(current, instanceId, nextRect);
    if (!result.changed) return result;
    await commitEnvironment(result.environment);
    return result;
  }, [commitEnvironment]);

  const updateEquipmentInstanceConfig = useCallback(async (
    instanceId: string,
    patch: Partial<EquipmentInstanceConfig>,
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const current = environmentRef.current;
    if (!ENV_RECORDS_ENABLED || !current) return;
    await commitEnvironment(updateEquipmentInstanceConfigInEnv(current, instanceId, patch));
  }, [commitEnvironment]);

  const updateVesselConfig = useCallback(async (
    target: { spaceId?: string | null; vesselKey?: string | null },
    patch: Partial<VesselConfig>,
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const current = environmentRef.current;
    if (ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && current) {
      if (target.spaceId) {
        await commitEnvironment(updateGrowingSpaceVesselInEnv(current, target.spaceId, patch));
        return;
      }
      if (target.vesselKey) {
        await commitEnvironment({ ...current, plan: updateVesselConfigInPlan(current.plan, target.vesselKey, patch) });
        return;
      }
    }
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan || !target.vesselKey) return;
    replacePlan(updateVesselConfigInPlan(basePlan, target.vesselKey, patch), { save: true, recordHistory: clonePlan(basePlan) });
  }, [commitEnvironment, replacePlan]);

  const plantCropAtCell = useCallback(async (
    cellKeyStr: string,
    cropId: number | null,
    targetRef: GrowingTargetRef = { kind: 'floor' },
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan) return;
    const before = clonePlan(basePlan);
    const next = clonePlan(basePlan);
    const todayIso = new Date().toISOString().slice(0, 10);
    if (targetRef.kind === 'growing-level') {
      const tKey = growingTargetKey(targetRef);
      const plane = (next.targets ??= {})[tKey] ?? (next.targets[tKey] = {
        growingSpaceId: targetRef.growingSpaceId,
        levelId: targetRef.levelId,
        planting: {},
      });
      if (cropId === null) {
        delete plane.planting[cellKeyStr];
        if (plane.plantedAt) delete plane.plantedAt[cellKeyStr];
      } else {
        plane.planting[cellKeyStr] = cropId;
        (plane.plantedAt ??= {})[cellKeyStr] = todayIso;
      }
    } else if (cropId === null) {
      delete next.planting[cellKeyStr];
      if (next.plantedAt) delete next.plantedAt[cellKeyStr];
    } else {
      next.planting[cellKeyStr] = cropId;
      (next.plantedAt ??= {})[cellKeyStr] = todayIso;
    }
    await commitFloorStructurePlan(next, before);
  }, [commitFloorStructurePlan]);

  // --- Non-Destructive Brainstorming Layer (Phase 3 / Slice 03) ---
  const [legacyBrainstorm, setLegacyBrainstorm] = useState(emptyBrainstorm);
  const brainstorm = useMemo(
    () => (ENV_RECORDS_ENABLED && environment ? (environment.brainstorm ?? emptyBrainstorm()) : legacyBrainstorm),
    [environment, legacyBrainstorm],
  );

  const updateBrainstorm = useCallback(async (
    updater: (prev: ReturnType<typeof emptyBrainstorm>) => ReturnType<typeof emptyBrainstorm>,
  ) => {
    await environmentMutationRef.current?.catch(() => undefined);
    const current = environmentRef.current;
    if (ENV_RECORDS_ENABLED && scopeRef.current.kind === 'env' && current) {
      const nextB = updater(structuredClone(current.brainstorm ?? emptyBrainstorm()));
      const nextEnv: Environment = {
        ...current,
        ...(hasBrainstormContent(nextB) ? { brainstorm: nextB } : { brainstorm: undefined }),
      };
      if (!hasBrainstormContent(nextB)) delete nextEnv.brainstorm;
      await commitEnvironment(nextEnv);
      return;
    }
    setLegacyBrainstorm((prev) => updater(structuredClone(prev)));
  }, [commitEnvironment]);

  const addBrainstormPin = useCallback(async (input: {
    xM: number;
    yM: number;
    elevationM?: number;
    text: string;
    color?: 'amber' | 'sky' | 'emerald' | 'rose';
  }) => {
    const id = nextBrainstormId('pin', `${Math.round(input.xM * 100)}_${Math.round(input.yM * 100)}`);
    await updateBrainstorm((prev) => ({
      ...prev,
      pins: [
        ...prev.pins,
        {
          id,
          xM: Math.round(input.xM * 100) / 100,
          yM: Math.round(input.yM * 100) / 100,
          ...(input.elevationM !== undefined ? { elevationM: input.elevationM } : {}),
          text: input.text.trim() || 'Note',
          color: input.color ?? 'amber',
          createdAt: new Date().toISOString(),
        },
      ],
    }));
  }, [updateBrainstorm]);

  const removeBrainstormPin = useCallback(async (pinId: string) => {
    await updateBrainstorm((prev) => ({
      ...prev,
      pins: prev.pins.filter((p) => p.id !== pinId),
    }));
  }, [updateBrainstorm]);

  const clearBrainstormPins = useCallback(async () => {
    await updateBrainstorm((prev) => ({ ...prev, pins: [] }));
  }, [updateBrainstorm]);

  const addBrainstormStroke = useCallback(async (
    points: Array<{ xM: number; yM: number }>,
    opts?: { label?: string; color?: 'amber' | 'sky' | 'emerald' | 'rose'; elevationM?: number },
  ) => {
    if (points.length < 2) return;
    const id = nextBrainstormId('stroke', String(points.length));
    await updateBrainstorm((prev) => ({
      ...prev,
      strokes: [
        ...prev.strokes,
        {
          id,
          label: opts?.label,
          color: opts?.color ?? 'sky',
          ...(opts?.elevationM !== undefined && opts.elevationM > 0 ? { elevationM: opts.elevationM } : {}),
          points: points.map((p) => ({
            xM: Math.round(p.xM * 100) / 100,
            yM: Math.round(p.yM * 100) / 100,
          })),
        },
      ],
    }));
  }, [updateBrainstorm]);

  const clearBrainstormStrokes = useCallback(async () => {
    await updateBrainstorm((prev) => ({ ...prev, strokes: [] }));
  }, [updateBrainstorm]);

  const saveBrainstormVariant = useCallback(async (label: string, planOverride?: PlanState) => {
    const source = planOverride ?? canonicalPlanRef.current ?? planRef.current;
    if (!source) return null;
    const id = nextBrainstormId('var', String(brainstorm.variants.length + 1));
    const trimmed = label.trim() || `Variant ${brainstorm.variants.length + 1}`;
    await updateBrainstorm((prev) => ({
      ...prev,
      variants: [
        ...prev.variants.slice(-4),
        { id, label: trimmed, plan: clonePlan(source), createdAt: new Date().toISOString() },
      ],
      activeVariantId: id,
    }));
    toast.success(`Saved design variant "${trimmed}"`);
    return id;
  }, [brainstorm.variants.length, updateBrainstorm]);

  const deleteBrainstormVariant = useCallback(async (variantId: string) => {
    await updateBrainstorm((prev) => ({
      ...prev,
      variants: prev.variants.filter((v) => v.id !== variantId),
      activeVariantId: prev.activeVariantId === variantId ? null : prev.activeVariantId,
    }));
  }, [updateBrainstorm]);

  const reconcileOrphanedPortalChildren = useCallback(async (parentEnv: Environment, nextPlan: PlanState) => {
    const site = siteRef.current;
    if (!site) return;
    const nextPortals = extractStructurePortals(nextPlan, parentEnv.id, site.environments, parentEnv);
    const children = site.environments.filter(
      (e) => e.parentEnvironmentId === parentEnv.id && Boolean(e.parentAnchor),
    );
    for (const child of children) {
      const anchor = child.parentAnchor!;
      const stillExists = nextPortals.some(
        (p) => p.regionKey === anchor.regionKey || (
          p.slug === anchor.slug &&
          Math.abs(p.xM - anchor.xM) <= parentEnv.cellM &&
          Math.abs(p.yM - anchor.yM) <= parentEnv.cellM
        ),
      );
      if (!stillExists) {
        const detached: Environment = { ...child };
        delete detached.parentEnvironmentId;
        delete detached.parentAnchor;
        try {
          const saved = await apiFetch.saveEnvironment(detached);
          const currentSite = siteRef.current;
          if (currentSite) {
            updateSiteCache({
              ...currentSite,
              environments: currentSite.environments.map((e) => (e.id === saved.id ? saved : e)),
            });
          }
        } catch {
          // non-fatal; child environment remains accessible from Site Overview
        }
      }
    }
  }, [updateSiteCache]);

  const commitBrainstormVariant = useCallback(async (variantId: string) => {
    const variant = brainstorm.variants.find((v) => v.id === variantId);
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!variant || !basePlan) return;
    const nextPlan = clonePlan(variant.plan);
    await commitFloorStructurePlan(nextPlan, clonePlan(basePlan));
    const current = environmentRef.current;
    if (ENV_RECORDS_ENABLED && current) {
      await reconcileOrphanedPortalChildren(current, nextPlan);
    }
    toast.success(`Applied "${variant.label}" to active plan (Undo restores prior layout)`);
  }, [brainstorm.variants, commitFloorStructurePlan, reconcileOrphanedPortalChildren]);

  const applyGhostProposal = useCallback(async (proposal: GhostArchitectProposal) => {
    const basePlan = canonicalPlanRef.current ?? planRef.current;
    if (!basePlan) return;
    const nextPlan = clonePlan(proposal.nextPlan);
    await commitFloorStructurePlan(nextPlan, clonePlan(basePlan));
    const current = environmentRef.current;
    if (ENV_RECORDS_ENABLED && current) {
      await reconcileOrphanedPortalChildren(current, nextPlan);
    }
    toast.success(`Applied proposal: ${proposal.summary}`);
  }, [commitFloorStructurePlan, reconcileOrphanedPortalChildren]);

  return {
    // data
    farm,
    crops,
    isLoading,
    featureEnabled: ENV_RECORDS_ENABLED,
    scope,
    sitePlan,
    environments: sitePlan?.environments ?? [],
    environment,
    selectedEnvironmentId,
    staleSelectionId,
    activeTarget,
    activeTargetKey,
    activeTargetLabel,
    targetOptions,
    rackTierCount,
    setRackTierCount,
    maxRackTiers,

    // refs
    canvasRef,
    shellRef,
    planRef,
    canonicalPlanRef,
    viewportRef,
    dragRef,
    spaceHeldRef,
    undoRef,
    redoRef,

    // tool/state
    tool,
    setTool,
    activeCropId,
    setActiveCropId,
    activeAssetSlug,
    setActiveAssetSlug,
    brushSize,
    setBrushSize,
    eraseLayer,
    setEraseLayer,
    rectMode,
    setRectMode,
    cropSearch,
    setCropSearch,
    filteredCrops,
    selectedKey,
    setSelectedKey,
    hoverKey,
    setHoverKey,
    rectPreview,
    setRectPreview,
    lineDraft,
    setLineDraft,
    saveState,
    saveError,
    savedAt,
    getPendingWorkSnapshot,
    stats,
    pairings,
    planVersion,
    viewportVersion,
    settingsOpen,
    setSettingsOpen,
    pendingResize,
    cancelResize,
    confirmResize: () => applySettings(true),
    draftWidth,
    setDraftWidth,
    draftHeight,
    setDraftHeight,
    draftAllowOutsideBeds,
    setDraftAllowOutsideBeds,
    draftSurface,
    setDraftSurface,
    /** Legacy renderer surface adapter; archetype is the saved source of truth when enabled. */
    surface: (environment?.archetype ? LEGACY_SURFACE_FOR_ARCHETYPE[environment.archetype] : planRef.current?.surface ?? 'outdoor') as PlanSurface,
    archetype: environment?.archetype ?? null,
    paletteCategories: environment ? archetypes[environment.archetype].palette : null,
    planningProfile: environment ? planningProfiles[archetypes[environment.archetype].planningProfile] : null,
    historyVersion,
    spaceHeld,
    isPanning,

    // overlays & layers (P0-5 / P1-7 / P1-8)
    showSpacing,
    toggleSpacing,
    showCompanions,
    toggleCompanions,
    showPlants,
    togglePlantsLayer,
    showGround,
    toggleGroundLayer,

    // sim-run overlays (SPEC-GROWTH-VISUAL wave 5) — channels present ⇒ run active
    simChannels,
    setSimChannels,
    showSimMoisture,
    toggleSimMoisture,
    showSimStress,
    toggleSimStress,
    showSimReady,
    toggleSimReady,

    terrain,
    terrainLoading,
    terrainError,
    terrainStale,
    fetchSiteTerrainAndAerial,
    cancelSiteTerrainFetch,
    clearSiteTerrain,
    importDetectedFeaturesToBlueprint,
    // 2D photo / sketch tracing underlay
    underlayMeta,
    underlayVisible,
    setUnderlayVisible,
    calibratingUnderlay,
    uploadUnderlay,
    setUnderlayMeta,
    clearUnderlay,
    startUnderlayCalibration,
    cancelUnderlayCalibration,
    applyUnderlayCalibration,
    setSelectedPlantedAt,

    // derived
    cropById,
    activeCrop,
    activeAsset,
    conflictCells,
    selectedInfo,
    placementMessage,
    zoomLabel,
    zoomPct,
    antagonists,
    companions,
    environmentAncestry,
    environmentTree,
    structurePortals,
    movableStructures,
    environmentIssues,
    brainstorm,

    // operations
    mutateCell,
    applyBrushAt,
    applyRect,
    applyLineCells,
    applyFillAt,
    pendingFill,
    confirmFill,
    cancelFill,
    pickAt,
    cancelStroke,
    finishStroke,
    handlePointerDown,
    handlePointerMove,
    handleWheel,
    zoomIn,
    zoomOut,
    zoomReset,
    zoomFit,
    undo,
    redo,
    fitToView,
    applySettings,
    replacePlan,
    scheduleAutosave,
    flushAutosave,
    applyTemplate,
    showSite,
    selectEnvironment,
    selectTarget,
    enterStructurePortal,
    exitToParentEnvironment,
    moveStructureRegion,
    resizeStructureRegion,
    rotateStructureRegion,
    deleteStructureRegion,
    moveEquipmentInstance,
    addBrainstormPin,
    removeBrainstormPin,
    clearBrainstormPins,
    addBrainstormStroke,
    clearBrainstormStrokes,
    saveBrainstormVariant,
    deleteBrainstormVariant,
    commitBrainstormVariant,
    applyGhostProposal,
    growingSpaceRemovalPreview,
    removeGrowingSpace,
    removeEquipmentInstance,
    updateEquipmentInstanceConfig,
    updateVesselConfig,
    plantCropAtCell,
    updateEnvironmentSetpoints,
    startNextPlan,
    commitExternalEnvironmentMutation,
    createWorld,
    loadUpdatedDemoWorlds,
    loadSitePreset,
    moveWorld,
    saveWorld,
    duplicateWorld,
    deleteWorld,
    getCellFromEvent,
    exportPng,
    exportCsv,
    exportJson,
    importJson,
    updateStats,
  };
}

export type PlanEditor = ReturnType<typeof usePlanEditor>;
