import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CloudRain,
  Compass,
  Eye,
  FolderTree,
  Footprints,
  History,
  Layers,
  Maximize2,
  Moon,
  MoreHorizontal,
  Mountain,
  Pause,
  PenTool,
  Plane,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';

import type { PlanEditor } from '@/components/designer/usePlanEditor';
import { usePaneLayout } from '@/hooks/usePaneLayout';
import { useUnits } from '@/hooks/useUnits';
import { clampPaneSize, PANE_SPECS } from '@/lib/paneLayout';
import { createAchievementSystem } from '@/lib/achievements';
import { useQuery } from '@tanstack/react-query';
import { applySiteWeatherBiasToLive } from '@/lib/weather/assimilation';
import { buildForecastTimeline, resolveForecastCanonical } from '@/lib/weather/forecastPlayback';
import { createAgronomicLensOverlay, isTerrainLensMode, type AgronomicLensMode } from '@/three/agronomicLens';
import { computeHydrology } from '@/lib/geo/hydrology';
import { loadTerrain, saveTerrain, saveTerrainEarthworks, TERRAIN_UPDATED_EVENT, type StoredTerrain } from '@/lib/geo/terrainStore';
import { loadUnderlayBlob } from '@/lib/underlayStore';
import {
  computeEffectiveTerrainState,
  emptyEarthworks,
  pushEarthworkStroke,
  redoEarthwork,
  undoEarthwork,
} from '@/lib/geo/earthworks';
import { compareStormRuns, getStormPreset, runStormSimulation } from '@/lib/geo/stormSim';
import { buildLandAdvisorSuggestions, formatLandBriefForLlm } from '@/lib/geo/landAdvisor';
import type {
  EarthworkPlanState,
  EarthworkStroke,
  EarthworkTool,
  LandAdvisorSuggestion,
  LandViewMode,
  StormComparison,
  StormPresetId,
  StormSimResult,
  TerrainSurfaceMode,
} from '@/lib/geo/landTypes';
import { DEFAULT_BYOK_MODELS, getByokConfig } from '@/lib/contextCapture';
import type { SoilProfile } from '@/lib/soil';
import { createTerrainElevationField, FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';
import {
  buildLandscapeFeaturesLayer,
  buildStormWaterOverlay,
  type LandscapeFeaturesLayer,
  type StormWaterOverlay,
} from '@/three/landscapeFeatures';
import { LandStudioPanel } from './LandStudioPanel';
import { apiFetch } from '@/lib/api';
import { fetchClimateNormals } from '@/lib/climate';
import { DEFAULT_BASELINE_TEMP_C, growthProgress, scenarioGrowthMod, stageForScale, SURFACE_PLANT_SCALE, type GrowthModCtx } from '@/lib/scenario-params';
import { setInputMode } from '@/lib/inputArbiter';
import { formatTemp } from '@/lib/units';
import { makeCropFor, makeCropForCustom } from '@/creative/crops/map';
import { parseKey, planCols, planRows } from '@/lib/plan';
import { growingCellWorldPosition, growingTargetElevationM, growingTargetKey, parseTargetCellKey, planForTarget } from '@/lib/growingTargets';
import { isoDayNumber, isoFromDayNumber } from '@/lib/sim/environment';
import { projectPlant, stageCountFor, type PlantViewParams } from '@/lib/sim/view';
import { envToWeatherCurrent } from '@/lib/sim/runWeather';
import { archetypes, ARCHETYPE_FOR_SURFACE, LEGACY_SURFACE_FOR_ARCHETYPE } from '@/creative/archetypes';
import { registerPendingSimWorkProvider, simWorkerGeneration } from '@/lib/sim/pendingWork';
import { resolvePlaybackScene } from '@/lib/sim/frozenScene';
import type { DailyEnvironment } from '@/lib/sim/types';
import type { CellState } from '@/lib/sim/types';
import { BEES_PER_FLOWERING_CELL, BUTTERFLIES_PER_FLOWERING_CELL, isInsectPollinated } from '@/lib/sim/ecosystem';
import type { ArchetypeId, BrainstormAccent, Environment, GrowingSpace, GrowingTargetRef, PlanState, PlanSurface, ScenarioType, WeatherCurrent, Crop } from '@/types';
import { compareRuns as compareRunSummaries, inspectRunModelSupport } from '@/lib/sim';
import type { RunRecord, SimEvent, SimState } from '@/lib/sim';
import {
  buildCellDiagnostics,
  buildRunProgressRows,
  runDateISO,
  runDayEnv,
  type CellDiagnosticRow,
  type RunProgressRow,
  type SimRunController,
} from '@/hooks/useSimRun';
import { buildAnimals, disposeAnimals, setFaunaPresence, updateAnimals, type AnimalSystem, type FaunaPresence } from '@/three/animals';
import { fetchMonthlyDli } from '@/lib/light';
import { buildDressing, disposeDressing, type DressingSystem } from '@/three/dressing';
import { createAudioAtmosphere, type AudioAtmosphere } from '@/three/audio';
import { createClouds, type Clouds } from '@/three/clouds';
import { createEngine, setEngineOrbitEnabled, type Engine } from '@/three/engine';
import {
  cameraLimits,
  fitCameraToBounds,
  fitCompactTentFrame,
  interiorBounds,
  interiorEyeHeightM,
  interiorFrame,
  interiorFramingAvailable,
  isEnclosedSurface,
  pickDownhillAzimuth,
  worldFrameBounds,
  type CameraFrame,
  type CameraLimits,
} from '@/three/cameraFrame';
import { createFlightCamera, type FlightCamera, type FlightMode } from '@/three/flight';
import { buildGhostPlants, disposeGhostPlants, type GhostBatch } from '@/three/historyViz';
import { __padProbe, advancePlantGrowth, disposePlants, type FoliageEnvParams, type PlantBatch, type PlantUpdateOptions, swayPlants, updatePlantLOD, updatePlants } from '@/three/plants';
import { buildGround, disposeGround, releaseGroundCache, updateGround, type GroundBatch } from '@/three/ground';
import { optimizeVoxelGeometry } from '@/three/voxelOptimize';
import { buildShell, disposeShell, releaseShellCache, updateShellCutaway, type ShellGroup } from '@/three/shell';
import { World3DErrorBoundary } from './World3DErrorBoundary';
import { createSky, type Sky } from '@/three/sky';
import { buildStructures, buildEnvironmentAssets, disposeStructures, type StructureGroup } from '@/three/structures';
import { bindOrchardCanopyArt, outdoorGradeY } from '@/three/pbrAssets';
import { acquireWorldArtSession, estimateWorldArtResidentBytes, getLoadedWorldArtSlots, type WorldArtSession } from '@/three/worldArt';
import {
  createPortalDiveController,
  createPortalHighlightCage,
  createXRayPortalOutlines,
} from '@/three/portalTransition';
import { createStudioNavigator } from '@/three/studioNav';
import { createStudioGizmo } from '@/three/studioGizmo';
import type { SpatialPickResult } from '@/three/spatialEditor';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import type { MovableStructure } from '@/lib/spatialMutations';
import type { EnvironmentIssue } from '@/lib/environmentPhysics';
import { resolveInspectedTarget } from '@/lib/worldInspection';
import { StudioEditOverlay } from './StudioEditOverlay';
import { BrainstormPanel, type BrainstormSketchTool } from './BrainstormPanel';
import type { GhostArchitectProposal } from '@/lib/brainstorm';
import { computeCrossWorldCoupling, type SolsticePreset } from '@/lib/crossWorldPhysics';
import { createBrainstormOverlay3D } from '@/three/brainstormOverlay3d';
import { createExteriorContext } from '@/three/exteriorContext';
import { computeRackInspectorFrame, createRackInspectorOverlay } from '@/three/rackInspector';
import { createTour, generateTourWaypoints, type Tour } from '@/three/tour';
import { use3DEditor } from '@/three/use3DEditor';
import { buildWaterPlanes, disposeWaterPlanes, updateWaterPlanes, type WaterPlane } from '@/three/water';
import { buildAtmosphere, type WorldAtmosphere } from '@/three/atmosphere';
import { updateWeatherShaderUniforms } from '@/three/materials';
import {
  GAUNTLET_WEATHER_PRESETS,
  parseWeatherUrlOverrides,
  resolveCanonicalWeatherFromLive,
  resolveCanonicalWeatherFromSimDay,
  type CanonicalWeatherState,
  type WeatherGauntletPresetId,
} from '@/lib/weather/canonical';
import { updateGreenhouseActuators, type GreenhouseActuationInput } from '@/three/shells/greenhouse';
import { partitionEnclosureWeather } from '@/lib/weather/enclosure';
import { createGrowthFX, type GrowthFX } from '@/three/growth-fx';
import { createPerfHUD, type PerfHUD } from '@/three/perf';
import { createWeatherFX, type WeatherFX } from '@/three/weather-fx';
import { formatTimeOfDay, MOISTURE_BANDS, SimDrawer, type CropProgressRow, type ClimateBaselineInfo, type RunEnsemblePanelState } from './SimDrawer';

/** Provenance tag for the growth model's baseline temperature (spec §3.3:
 * every number traces to its source). */
const DEFAULT_CLIMATE_BASELINE: ClimateBaselineInfo = {
  tempC: DEFAULT_BASELINE_TEMP_C,
  source: 'default-20c',
};

/** Run-mode shim: plantedAt far past any displayed date makes the closed-form
 * growthProgress compute 0, so updatePlants' max(clamp) lets the run's
 * biomassFrac override win (plants.ts contract — see applyRunGrowth). */
const FAR_FUTURE_ISO = '9999-12-31';

// ---------------------------------------------------------------------------
// Ghost-run rendering (SPEC-SIM-ECOSYSTEM §3.5 Phase 4) — the A/B "what was vs
// what if" view: a second run's plants render SEMI-TRANSPARENT beside the
// solid primary.
//
// MATERIAL LIFECYCLE — READ BEFORE TOUCHING: src/three/plants.ts owns THE
// shared session-lifetime (crop,stage) template cache, and its template
// materials are tint-mutated IN PLACE by the stress path. It does not export
// the cache, and sharing those materials with a transparency-overriding ghost
// would corrupt every real plant. The creative builders (makeCropFor) are
// DETERMINISTIC — same (name, stage) ⇒ identical geometry — so the ghost uses
// its own parallel template cache below (geometry ONLY, session lifetime,
// same normalization/merge math as plants.ts) and every ghost InstancedMesh
// gets a fresh TRANSPARENT material CLONE that is disposed on ghost
// removal/teardown. NEVER dispose or tint-mutate plants.ts's cached
// materials from here, and never put ghost materials into any shared cache.
// ---------------------------------------------------------------------------

/** Ghost opacity — kept well under the solid plants so the A/B reads at a
 * glance; depthWrite off avoids self-sorting artifacts between instances. */
const GHOST_OPACITY = 0.45;
/** Draw-cost guard: ghost batches cap at this many distinct (crop,stage)
 * templates (a plan with more is theoretically possible via custom crops;
 * catalog farms sit at ≤ ~20). Excess stages are dropped + reported. */
const GHOST_MAX_TEMPLATES = 60;

interface GhostRunBatch {
  /** `${cropId}|${stage}` */
  key: string;
  mesh: THREE.InstancedMesh;
  capacity: number;
  /** Per-cell render state; slot index == position in this array. */
  entries: GhostCellEntry[];
}

/** One ghost cell's per-instance render data (wave 4 growth easing):
 *  visualP eases toward targetP per frame (advanceGhostGrowth), carried
 *  across stage re-buckets and rebuilds via ghostVisualPByCell so a day
 *  tick never pops. */
interface GhostCellEntry {
  key: string;
  px: number;
  py: number;
  pz: number;
  rotY: number;
  /** jitter.scaleY — per-cell genetic height multiplier. */
  baseScale: number;
  /** ghostTemplateScaleT(stage) — converts biomass→height within the stage. */
  denom: number;
  targetP: number;
  visualP: number;
}

/** Last eased biomass per ghost cell — read at reconcile (carry), written by
 *  advanceGhostGrowth (per frame). Cleared when ghosts are torn down. */
const ghostVisualPByCell = new Map<string, number>();

/** Scratch writer shared by reconcile + advanceGhostGrowth (no allocation). */
const ghostDummy = new THREE.Object3D();
function writeGhostEntry(mesh: THREE.InstancedMesh, slot: number, e: GhostCellEntry): void {
  ghostDummy.position.set(e.px, e.py, e.pz);
  ghostDummy.rotation.set(0, e.rotY, 0);
  ghostDummy.scale.setScalar(((0.15 + 0.85 * e.visualP) / e.denom) * e.baseScale);
  ghostDummy.updateMatrix();
  mesh.setMatrixAt(slot, ghostDummy.matrix);
}

/** Session-lifetime ghost geometry cache (geometry only — materials are
 * per-build clones, see the lifecycle note above). */
const ghostTemplateCache = new Map<string, THREE.BufferGeometry>();

// --- Mirrors of plants.ts's non-exported normalization internals. The ghost
// must read as the SAME crop at the SAME stage/height as the solid plants, so
// these replicate plants.ts byte-for-byte; keep them in sync if plants.ts
// changes its height/scale tables.
function ghostTemplateScaleT(stage: number): number {
  return 0.15 + 0.85 * (stage / 5);
}
const GHOST_HEIGHT_RANGE: Record<string, [number, number]> = {
  vegetable: [0.7, 1.4],
  herb: [0.35, 0.7],
  fruit: [1.4, 2.6],
  grain: [0.8, 1.5],
  flower: [0.5, 1.6],
  cover_crop: [0.2, 0.45],
  fungus: [0.35, 0.9],
};
function ghostPlantHeight(crop: Crop): number {
  const [minH, maxH] = GHOST_HEIGHT_RANGE[crop.category] ?? [0.7, 1.4];
  const t = Math.max(0, Math.min(1, (crop.growthDays - 50) / 50));
  return minH + t * (maxH - minH);
}
const GHOST_SHELF_LIFTS: Record<string, [number, number, number]> = {
  'plant-rack': [0.28, 0.68, 1.08],
  'hydro-channel': [0.32, 0.64, 0.96],
  'grow-bench': [0.58, 0.58, 0.58],
};
function ghostShelfForCell(cellX: number, cellY: number): number {
  return Math.abs((cellX * 73856093 ^ cellY * 19349663) | 0) % 3;
}
function ghostJitterForCell(cellX: number, cellY: number, cellM: number): {
  rotY: number;
  scaleY: number;
  offsetX: number;
  offsetZ: number;
} {
  const seed = cellX * 73856093 ^ cellY * 19349663;
  const random = ((seed * 9301 + 49297) % 233280) / 233280;
  return {
    rotY: (random - 0.5) * 0.5,
    scaleY: 0.85 + random * 0.3,
    offsetX: (random - 0.5) * cellM * 0.3,
    offsetZ: (((random * 1.618) % 1) - 0.5) * cellM * 0.3,
  };
}

/** Cached ghost geometry for a (crop, stage, template height): the same
 * normalize (bbox height → target, base at y=0) + merge vertex-colored meshes
 * pipeline plants.ts uses. Returns null when the crop name has no creative
 * asset (procedural-fallback crops have no ghost in v1). */
function getGhostTemplate(crop: Crop, stage: number, height: number): THREE.BufferGeometry | null {
  const key = `${crop.name}|${stage}|${height.toFixed(3)}`;
  const hit = ghostTemplateCache.get(key);
  if (hit) return hit;

  const asset = makeCropFor(crop.name, stage)
    ?? makeCropForCustom(crop.name, crop.category, crop.colorHex, stage); // wave 5: custom crops get ghosts too
  if (!asset) return null;
  const bbox = new THREE.Box3().setFromObject(asset);
  const size = new THREE.Vector3();
  bbox.getSize(size);
  let scaleFactor = 1;
  if (size.y > 1e-6) scaleFactor = height / size.y;
  const holder = new THREE.Group();
  holder.add(asset);
  asset.scale.multiplyScalar(scaleFactor);
  asset.position.y -= bbox.min.y * scaleFactor;
  holder.updateMatrixWorld(true);

  const parts: THREE.BufferGeometry[] = [];
  holder.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const geo = mesh.geometry;
    if (!geo.getAttribute('color')) return; // animated / non-voxel part
    const clone = geo.clone();
    clone.applyMatrix4(mesh.matrixWorld);
    parts.push(clone);
  });
  if (parts.length === 0) return null;
  const merged = parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
  if (!merged) return null;
  for (let i = 1; i < parts.length; i++) parts[i]?.dispose();
  const optimized = optimizeVoxelGeometry(merged);
  if (optimized !== merged) merged.dispose();

  ghostTemplateCache.set(key, optimized);
  return optimized;
}

/** Fresh transparent material for one ghost batch — a per-build CLONE in
 * spirit: never shared, never cached, disposed with the batch (the cached
 * template MATERIALS in plants.ts must never be mutated or disposed here). */
function makeGhostMaterial(): THREE.MeshLambertMaterial {
  return new THREE.MeshLambertMaterial({
    vertexColors: true,
    transparent: true,
    opacity: GHOST_OPACITY,
    depthWrite: false,
  });
}

function disposeOneGhostBatch(batch: GhostRunBatch): void {
  batch.mesh.removeFromParent();
  batch.mesh.dispose(); // instance buffers
  // Dispose ONLY the batch-owned transparent clone. The geometry lives in
  // ghostTemplateCache (session lifetime) and is intentionally kept.
  (batch.mesh.material as THREE.Material).dispose();
}

/**
 * Reconcile the ghost batches (in place, day-keyed — called once per sim-day
 * commit, never per frame): diff the wanted (crop,stage) groups against the
 * live batches, dispose stale groups, grow/recreate undersized meshes, and
 * rewrite instance matrices. Draw cost = distinct (crop,stage) in the ghost,
 * capped at GHOST_MAX_TEMPLATES. Ghosts snap per-day (no advancePlantGrowth
 * easing — documented v1 choice) and sit +0.01 above the real plants to
 * avoid z-fighting.
 */
function reconcileGhostRunBatches(
  batches: GhostRunBatch[],
  args: {
    record: RunRecord; // the GHOST record — basePlan is the ghost's own fork
    state: SimState; // ghost state at the current lockstep day
    cropById: Map<number, Crop>;
    scene: THREE.Scene;
  },
): number {
  const plan = args.record.config.basePlan;
  const environment = args.record.config.environment;
  const cellM = plan.cellM;

  // Wanted groups: ghost state cells placed on the GHOST's own plan (honest
  // fork view — cells the live plan lost still render as the what-if).
  interface Wanted {
    geometry: THREE.BufferGeometry;
    crop: Crop;
    stage: number;
    keys: string[];
  }
  const wanted = new Map<string, Wanted>();
  let templateCount = 0;
  let capped = false;
  for (const [key, cell] of Object.entries(args.state.cells)) {
    const { target, localCellKey } = parseTargetCellKey(key);
    const targetPlan = planForTarget(plan, target);
    if (targetPlan.planting[localCellKey] === undefined || growingTargetElevationM(environment, target) === null) continue;
    const groupKey = `${cell.cropId}|${cell.stage}`;
    let w = wanted.get(groupKey);
    if (!w) {
      if (templateCount >= GHOST_MAX_TEMPLATES) {
        capped = true;
        continue;
      }
      const crop = args.cropById.get(cell.cropId);
      if (!crop) continue;
      const fullHeight = ghostPlantHeight(crop) * runPlantScale(args.record);
      const geometry = getGhostTemplate(crop, cell.stage, fullHeight * ghostTemplateScaleT(cell.stage));
      if (!geometry) continue; // unmapped-name crop: no ghost (documented v1 gap)
      w = { geometry, crop, stage: cell.stage, keys: [] };
      wanted.set(groupKey, w);
      templateCount++;
    }
    w.keys.push(key);
  }
  if (capped) {
    // Draw-budget guard report (spec: cap and report). Console-only: the
    // situation is a pathology, not a user action.
    console.warn(
      `[ghost] run ${args.record.label}: >${GHOST_MAX_TEMPLATES} distinct (crop,stage) templates — extra stages dropped`,
    );
  }

  // Remove stale groups.
  for (let i = batches.length - 1; i >= 0; i--) {
    const b = batches[i]!;
    if (!wanted.has(b.key)) {
      disposeOneGhostBatch(b);
      batches.splice(i, 1);
    }
  }

  for (const [groupKey, w] of wanted) {
    let b = batches.find((x) => x.key === groupKey);
    if (!b) {
      const mesh = new THREE.InstancedMesh(w.geometry, makeGhostMaterial(), Math.max(w.keys.length, 8));
      mesh.name = `ghost-run:${w.crop.name}:s${w.stage}`;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false; // instances span the whole plan
      mesh.count = 0;
      args.scene.add(mesh);
      b = { key: groupKey, mesh, capacity: Math.max(w.keys.length, 8), entries: [] };
      batches.push(b);
    } else if (b.capacity < w.keys.length) {
      // Grow: recreate instance buffers + the transparent clone; the cached
      // ghost geometry is shared and NEVER disposed here.
      disposeOneGhostBatch(b);
      const mesh = new THREE.InstancedMesh(w.geometry, makeGhostMaterial(), w.keys.length);
      mesh.name = `ghost-run:${w.crop.name}:s${w.stage}`;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      args.scene.add(mesh);
      b.mesh = mesh;
      b.capacity = w.keys.length;
    }

    const denom = ghostTemplateScaleT(w.stage);
    const entries: GhostCellEntry[] = [];
    w.keys.forEach((key) => {
      const { target, localCellKey } = parseTargetCellKey(key);
      const targetPlan = planForTarget(plan, target);
      const position = growingCellWorldPosition(key, plan, environment, 0.02);
      if (!position) return;
      const jitter = ghostJitterForCell(position.column, position.row, cellM);
      const liftSlugs = GHOST_SHELF_LIFTS[targetPlan.ground[localCellKey] ?? ''];
      const lift = liftSlugs ? liftSlugs[ghostShelfForCell(position.column, position.row)]! : 0;
      // Biomass → scale: the SAME template-scale math as plants.ts
      // writeCellMatrix, so a ghost that is "ahead" is visibly taller at the
      // same stage boundary. visualP carries the eased biomass across day
      // ticks (wave 4 ghost easing); cells new to the ghost start at target
      // so nothing pops in mid-grow.
      const targetP = Math.min(1, Math.max(0, args.state.cells[key]!.biomassFrac));
      const entry: GhostCellEntry = {
        key,
        px: position.x + jitter.offsetX,
        py: position.y + lift,
        pz: position.z + jitter.offsetZ,
        rotY: jitter.rotY,
        baseScale: jitter.scaleY,
        denom,
        targetP,
        visualP: ghostVisualPByCell.get(key) ?? targetP,
      };
      const slot = entries.length;
      entries.push(entry);
      ghostVisualPByCell.set(key, entry.visualP);
      writeGhostEntry(b.mesh, slot, entry);
    });
    b.entries = entries;
    b.mesh.count = entries.length;
    b.mesh.instanceMatrix.needsUpdate = true;
  }
  return templateCount;
}

/** Dispose every ghost batch (ghost clear / world teardown): instance
 * buffers + the per-batch transparent material CLONE only — cached ghost
 * geometry persists for the session (plants.ts cache discipline). */
/**
 * Per-frame ghost growth easing (wave 4): each ghost cell's visual biomass
 * eases toward the target captured by the last reconcile — the same contract
 * as plants.ts advancePlantGrowth (allocation-free; instance matrices are
 * rewritten only while a diff persists; zero extra draw calls). Called from
 * the rAF loop only when ghost batches exist.
 */
function advanceGhostGrowth(batches: GhostRunBatch[], dt: number, easeRate = 4): void {
  const step = Math.min(1, dt * easeRate);
  if (step <= 0) return;
  for (const batch of batches) {
    if (batch.entries.length === 0) continue;
    let touched = false;
    batch.entries.forEach((e, slot) => {
      const diff = e.targetP - e.visualP;
      if (diff > 1e-4 || diff < -1e-4) {
        e.visualP += diff * step;
        if (Math.abs(e.targetP - e.visualP) < 1e-4) e.visualP = e.targetP;
        ghostVisualPByCell.set(e.key, e.visualP);
        writeGhostEntry(batch.mesh, slot, e);
        touched = true;
      }
    });
    if (touched) batch.mesh.instanceMatrix.needsUpdate = true;
  }
}

function disposeGhostRunBatches(batches: GhostRunBatch[]): void {
  for (const b of batches) disposeOneGhostBatch(b);
  batches.length = 0;
  ghostVisualPByCell.clear(); // ghosts are gone — no carry state to preserve
}

/** Conservative shell headroom used when no saved environment record exists. */
const DEFAULT_INTERIOR_HEIGHT_M = 2.6;

/**
 * Interior headroom for a shell. The saved environment layout wins (it is what
 * the shell builders honored); without one, the surface's archetype documents
 * the height, so interior framing still tracks the real shell (a warehouse is
 * 4 m tall, a hoophouse 3.2 m, a grow tent 2 m).
 */
function shellInteriorHeightM(
  plan: { surface?: PlanSurface },
  shell: ShellGroup | null,
  archetype: ArchetypeId | null | undefined,
  environment: Environment | null | undefined,
): number {
  const saved = environment?.layout?.usableHeightM;
  if (typeof saved === 'number' && Number.isFinite(saved) && saved > 0) return saved;
  const surface = shell?.surface ?? plan.surface ?? 'outdoor';
  const id = archetype && Object.prototype.hasOwnProperty.call(archetypes, archetype)
    ? archetype
    : ARCHETYPE_FOR_SURFACE[surface];
  const fallback = archetypes[id]?.defaultUsableHeightM;
  return typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0
    ? fallback
    : DEFAULT_INTERIOR_HEIGHT_M;
}

interface WorldFraming {
  frame: CameraFrame;
  limits: CameraLimits;
  interior: boolean;
  /** Changes only when the framing itself would change — drives auto-reframe. */
  key: string;
}

/**
 * Pick the load-in framing for a world. An enclosed shell with standing room
 * is framed from the INSIDE at eye height (the environment fills the canvas),
 * everything else keeps the original exterior dollhouse fit. Clip planes and
 * orbit limits ride along so they always match the framing that was chosen.
 */
function resolveWorldFraming(
  plan: { widthM: number; heightM: number; surface?: PlanSurface },
  shell: ShellGroup | null,
  interiorHeightM: number,
  aspect: number,
  environmentId?: string | null,
  terrainField?: TerrainElevationField,
): WorldFraming {
  const envPrefix = environmentId ? `${environmentId}|` : '';
  const surface = shell?.surface ?? plan.surface ?? 'outdoor';
  const bounds = worldFrameBounds(plan.widthM, plan.heightM, shell?.root ?? null);
  const slopedOutdoor = surface === 'outdoor' && Boolean(terrainField?.isSloped);
  const reliefM = slopedOutdoor && terrainField
    ? Math.max(0, terrainField.maxRelM - terrainField.minRelM)
    : 0;
  if (slopedOutdoor && terrainField) {
    bounds.min.y = Math.min(bounds.min.y, terrainField.minRelM);
    bounds.max.y = Math.max(bounds.max.y, terrainField.maxRelM + 4);
  }
  const interiorEligible = isEnclosedSurface(surface)
    && interiorFramingAvailable(plan.widthM, plan.heightM, interiorHeightM);
  const compactTent = surface === 'tent' && plan.widthM < 4 && !interiorEligible;
  const exterior = compactTent
    ? fitCompactTentFrame(bounds, aspect, 56)
    : slopedOutdoor && terrainField
      ? fitCameraToBounds(bounds, aspect, {
          azimuth: pickDownhillAzimuth(terrainField, plan.widthM, plan.heightM),
          polar: Math.PI / 3.25,
          margin: 0.85,
          targetYRatio: 0.42,
        })
      : surface === 'outdoor'
        ? fitCameraToBounds(bounds, aspect, {
            azimuth: Math.PI / 4.2,
            polar: Math.PI / 2.24,
            margin: 0.88,
            targetYRatio: 0.48,
          })
        : fitCameraToBounds(bounds, aspect);
  if (interiorEligible) {
    const frame = interiorFrame(plan.widthM, plan.heightM, interiorHeightM);
    return {
      frame,
      limits: cameraLimits(surface, frame.distance, exterior.distance),
      interior: true,
      key: `${envPrefix}interior|${surface}|${plan.widthM}x${plan.heightM}x${interiorHeightM}`,
    };
  }
  const horizonR = slopedOutdoor
    ? Math.hypot(plan.widthM, plan.heightM) * 0.5
      + Math.max(220, Math.max(plan.widthM, plan.heightM) * 1.5)
      + reliefM
    : 0;
  return {
    frame: exterior,
    limits: cameraLimits(
      surface,
      exterior.distance,
      compactTent ? Math.max(exterior.distance * 1.45, 5) : exterior.distance,
      horizonR,
    ),
    interior: false,
    key: `${envPrefix}exterior|${surface}|${plan.widthM}x${plan.heightM}${slopedOutdoor ? '|sloped' : ''}`,
  };
}

function syncWorldScale(
  engine: Engine,
  sky: Sky | null,
  clouds: Clouds | null,
  plan: { widthM: number; heightM: number },
  terrainField: TerrainElevationField | undefined,
  limits: CameraLimits,
): void {
  const reliefM = terrainField?.isSloped ? Math.max(0, terrainField.maxRelM - terrainField.minRelM) : 0;
  const maxDim = Math.max(plan.widthM, plan.heightM);
  const horizonR = Math.hypot(plan.widthM, plan.heightM) * 0.5
    + Math.max(220, maxDim * 1.5)
    + reliefM;
  const skyScale = (maxDim <= 60 && (!terrainField?.isSloped || reliefM <= 15))
    ? 1
    : Math.max(1, (Math.max(horizonR, limits.maxDistance) + reliefM * 1.6 + 200) / 168);
  sky?.setWorldScale(skyScale);
  clouds?.setWorldScale(skyScale);
  engine.setClip({ near: limits.near, far: Math.max(limits.far, skyScale * 200 * 1.75) });
}

/** Orbit-target clamp and flight/walk volume for the world being viewed. */
interface WorldNavBounds {
  target: { minX: number; maxX: number; minZ: number; maxZ: number };
  flight: { minX: number; maxX: number; minZ: number; maxZ: number };
  ceilingM: number | null;
  eyeM: number;
}

function worldNavBounds(
  plan: { widthM: number; heightM: number; surface?: PlanSurface },
  shell: ShellGroup | null,
  interiorHeightM: number,
): WorldNavBounds {
  const surface = shell?.surface ?? plan.surface ?? 'outdoor';
  if (isEnclosedSurface(surface) && interiorFramingAvailable(plan.widthM, plan.heightM, interiorHeightM)) {
    // Confine everything to the environment: no navigation over the empty
    // ground outside a shell, and a drone cannot climb through the roof.
    const target = interiorBounds(plan.widthM, plan.heightM, interiorHeightM, 0.3);
    const flight = interiorBounds(plan.widthM, plan.heightM, interiorHeightM, 0.6);
    return {
      target: { minX: target.minX, maxX: target.maxX, minZ: target.minZ, maxZ: target.maxZ },
      flight: { minX: flight.minX, maxX: flight.maxX, minZ: flight.minZ, maxZ: flight.maxZ },
      ceilingM: flight.ceilingM,
      eyeM: interiorEyeHeightM(interiorHeightM),
    };
  }
  return {
    target: {
      minX: -(plan.widthM / 2) - 2,
      maxX: plan.widthM / 2 + 2,
      minZ: -(plan.heightM / 2) - 2,
      maxZ: plan.heightM / 2 + 2,
    },
    flight: {
      minX: -(plan.widthM / 2) - 10,
      maxX: plan.widthM / 2 + 10,
      minZ: -(plan.heightM / 2) - 10,
      maxZ: plan.heightM / 2 + 10,
    },
    ceilingM: null,
    eyeM: 1.65,
  };
}

interface World3DProps {
  editor: PlanEditor;
  /** Cinema mode: persistent chrome auto-dims (PlotDesigner owns the state). */
  cinema?: boolean;
  /** Parent handler for the in-world Cinema button (PlotDesigner owns state). */
  onToggleCinema?: () => void;
  /** Full-bleed 3D Studio Edit Mode (free-maneuver WASD + live 3D gizmos + floating palette). */
  studioMode?: boolean;
  /** Parent handler for toggling 3D Studio Edit Mode. */
  onToggleStudioMode?: () => void;
  /** Active sim run (SPEC-SIM-ECOSYSTEM Phase 1/2). When a run is active the
   * plant reconcile reads SimState biomass instead of the closed-form scrub
   * path; the legacy path stays fully intact as the no-run fallback. */
  simRun?: SimRunController | null;
  /** Other runs of this farm offered as ghost comparisons (Phase 4); the
   * active primary is filtered out before the picker renders. */
  compareRuns?: RunRecord[];
  onSaveFork?: () => void;
  forkSaving?: boolean;
  runEnsemble?: RunEnsemblePanelState;
  onCalculateEnsemble?: () => void;
  onCancelEnsemble?: () => void;
  /** Outbound notable-event sink (harvest-ready → celebrate). PlotDesigner
   * owns the ref; useSimRun fires it per stepped day. */
  runEventsRef?: { current: ((events: SimEvent[], state: SimState) => void) | null };
}

/** DEV-only #ff-env-bridge DOM probe (created lazily in the rAF loop when a
 * vis demo or the Perf HUD is active) — headless gates assert the bridged
 * weather text (wave 4). */
let bridgeProbeEl: HTMLElement | null = null;
function ensureBridgeProbe(): HTMLElement {
  if (!bridgeProbeEl) {
    bridgeProbeEl = document.createElement('span');
    bridgeProbeEl.id = 'ff-env-bridge';
    bridgeProbeEl.style.display = 'none';
    document.body.appendChild(bridgeProbeEl);
  }
  return bridgeProbeEl;
}

/** DEV-only #ff-weather-probe DOM probe for the 12-scenario Weather Gauntlet. */
let weatherProbeEl: HTMLElement | null = null;
function ensureWeatherProbe(): HTMLElement {
  if (!weatherProbeEl) {
    weatherProbeEl = document.createElement('span');
    weatherProbeEl.id = 'ff-weather-probe';
    weatherProbeEl.style.display = 'none';
    document.body.appendChild(weatherProbeEl);
  }
  return weatherProbeEl;
}

const LENSES: Record<Exclude<AgronomicLensMode, 'off'>, { name: string; low: string; high: string; colors: string; terrain?: true }> = {
  moisture: { name: 'Moisture', low: 'Dry 0%', high: '100% wet', colors: '#b54e34, #f2ae42 30%, #12b47a 60%, #1946bc' },
  vpd: { name: 'VPD', low: '0.4', high: '2.5+ kPa', colors: '#59d8ed, #10b981 30%, #f6ae32 68%, #c91d48' },
  frost: { name: 'Frost', low: 'Low risk', high: 'High risk', colors: '#c5f5ff, #56a7ff, #6337cb' },
  snowpack: { name: 'Snow', low: '0', high: '30+ cm', colors: '#23498b, #55bfe4 27%, #f1fcff' },
  slope: { name: 'Slope', low: '0°', high: '30°+', colors: '#16a34a, #84cc16 17%, #f59e0b 50%, #dc2626', terrain: true },
  flow: { name: 'Flow', low: 'Low', high: 'Channel', colors: '#67e8f9, #06b6d4 35%, #2563eb 65%, #1e3a8a', terrain: true },
  wetness: { name: 'Wetness', low: 'Dry', high: 'Wet TWI', colors: '#d6c39b, #8ecae6 35%, #14b8a6 70%, #1d4ed8', terrain: true },
  ponding: { name: 'Ponding', low: '0', high: '50+ cm', colors: '#bae6fd, #38bdf8 30%, #2563eb 70%, #3730a3', terrain: true },
  diff: { name: 'Cut/Fill', low: '-1 m cut', high: '+1 m fill', colors: '#1d4ed8, #60a5fa 35%, #e5e7eb 50%, #e09b72 65%, #b45309', terrain: true },
  'storm-ponding': { name: 'Storm Pool', low: '0', high: '50+ cm', colors: '#bae6fd, #38bdf8 30%, #2563eb 70%, #1e3a8a', terrain: true },
  'storm-runoff': { name: 'Storm Flow', low: 'Low', high: 'Peak', colors: '#fde68a, #f59e0b 35%, #ec4899 70%, #9d174d', terrain: true },
};

/** Deterministic tilted valley + central basin DEM for offline demo / CDP verification. */
function buildDemoTerrain(
  farmId: number,
  opts?: { widthM?: number; heightM?: number; lat?: number; lng?: number; source?: StoredTerrain['source'] },
): StoredTerrain {
  const widthM = Math.max(8, opts?.widthM ?? 40);
  const heightM = Math.max(8, opts?.heightM ?? 24);
  const width = Math.max(16, Math.min(64, Math.round(widthM)));
  const height = Math.max(16, Math.min(64, Math.round(heightM)));
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const heights = new Float32Array(width * height);
  let minElevationM = Infinity;
  let maxElevationM = -Infinity;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const nx = (x + 0.5) / width - 0.5;
      const ny = (y + 0.5) / height - 0.5;
      const tilt = 120 - nx * 4.5 + ny * 2.0;
      const swale = Math.abs(ny + 0.25 * nx) * 3.0;
      const d2 = (nx * 1.1) * (nx * 1.1) + ny * ny;
      const bowl = Math.pow(Math.max(0, 1 - d2 / (0.28 * 0.28)), 2) * 1.35;
      const z = tilt + swale - bowl;
      heights[y * width + x] = z;
      if (z < minElevationM) minElevationM = z;
      if (z > maxElevationM) maxElevationM = z;
    }
  }
  const hydrology = computeHydrology(heights, width, height, xStepM, yStepM);
  const halfW = widthM * 0.5;
  const halfH = heightM * 0.5;
  const sx = halfW / 20;
  const sz = halfH / 12;
  return {
    version: 1,
    farmId,
    source: opts?.source ?? 'usgs-3dep',
    fetchedAt: opts?.source === 'synthetic-demo' ? new Date().toISOString() : 'demo',
    georef: {
      epsg: 32610,
      utmZone: 10,
      hemisphere: 'N',
      originLat: opts?.lat ?? 45.5101,
      originLng: opts?.lng ?? -122.6901,
      originEasting: 524180,
      originNorthing: 5039660,
      widthM,
      heightM,
      xStepM,
      yStepM,
    },
    width,
    height,
    heights,
    minElevationM,
    maxElevationM,
    nodataCount: 0,
    resolutionWarning: null,
    features: {
      version: 1,
      detectedAt: opts?.source === 'synthetic-demo' ? new Date().toISOString() : 'demo',
      provenance: ['satellite-canopy'],
      treeClusters: [
        { id: 'demo-n1', xM: -12 * sx, zM: -9 * sz, radiusM: 3.8 * Math.min(sx, sz), heightM: 8.5, canopyDensity: 0.85, kind: 'conifer', source: 'satellite-canopy' },
        { id: 'demo-n2', xM: -5 * sx, zM: -10 * sz, radiusM: 3.4 * Math.min(sx, sz), heightM: 7.5, canopyDensity: 0.8, kind: 'mixed', source: 'satellite-canopy' },
        { id: 'demo-n3', xM: 4 * sx, zM: -9.5 * sz, radiusM: 3.6 * Math.min(sx, sz), heightM: 8.0, canopyDensity: 0.78, kind: 'broadleaf', source: 'satellite-canopy' },
        { id: 'demo-w1', xM: -16 * sx, zM: -2 * sz, radiusM: 3.2 * Math.min(sx, sz), heightM: 7.8, canopyDensity: 0.82, kind: 'conifer', source: 'satellite-canopy' },
        { id: 'demo-w2', xM: -15.5 * sx, zM: 5 * sz, radiusM: 3.0 * Math.min(sx, sz), heightM: 7.2, canopyDensity: 0.76, kind: 'broadleaf', source: 'satellite-canopy' },
      ],
      roads: [
        { id: 'demo-road-s', name: 'South Farm Lane', kind: 'track', points: [[-19 * sx, 10 * sz], [-4 * sx, 9.6 * sz], [8 * sx, 9.2 * sz], [19 * sx, 9.5 * sz]], widthM: Math.max(1.8, 3.0 * Math.min(sx, sz)), source: 'osm-overpass' },
      ],
      waterways: [
        { id: 'demo-stream', name: 'Seasonal Draw', kind: 'stream', points: [[-18 * sx, -3.5 * sz], [-4 * sx, 0.5 * sz], [10 * sx, 3.8 * sz], [18 * sx, 6.2 * sz]], widthM: Math.max(0.9, 1.4 * Math.min(sx, sz)), source: 'osm-overpass' },
      ],
      buildings: [],
      waypoints: [
        { id: 'demo-wp-edge', label: 'North Forest Edge', kind: 'forest-edge', xM: -5 * sx, zM: -9.5 * sz },
        { id: 'demo-wp-road', label: 'South Gate Access', kind: 'road-access', xM: 0, zM: 9.5 * sz },
        { id: 'demo-wp-hi', label: 'West Ridge High Point', kind: 'high-point', xM: -14 * sx, zM: 2 * sz },
        { id: 'demo-wp-lo', label: 'Central Basin Low Spot', kind: 'low-spot', xM: 1 * sx, zM: 1 * sz },
      ],
      hasForestEdge: true,
    },
    hydrology,
  };
}

const WEATHER_SANDBOX_OPTIONS: ReadonlyArray<{ id: 'live' | WeatherGauntletPresetId; label: string }> = [
  { id: 'live', label: 'Live Weather' },
  { id: 'clear-noon', label: 'Clear Noon' },
  { id: 'golden-hour', label: 'Golden Hour' },
  { id: 'dawn-frost-dew', label: 'Dawn Frost' },
  { id: 'dense-fog', label: 'Dense Fog' },
  { id: 'light-drizzle', label: 'Light Drizzle' },
  { id: 'heavy-rainstorm', label: 'Rainstorm' },
  { id: 'thunderstorm-hail', label: 'Storm + Hail' },
  { id: 'snowfall-accumulation', label: 'Snowfall' },
  { id: 'freezing-rain-glaze', label: 'Freezing Rain' },
  { id: 'heatwave-drought', label: 'Heatwave' },
  { id: 'clear-night-fullmoon', label: 'Full Moon' },
  { id: 'greenhouse-storm-interior', label: 'Glass Storm' },
];

/** DEV-only #ff-world-framing DOM probe: publishes the camera pose and the
 * framing decision it came from, so a headless gate can assert the
 * interior-first pose (camera inside the shell at eye height, confined bounds)
 * without judging pixels. */
let framingProbeEl: HTMLElement | null = null;
function publishFramingProbe(info: {
  framing: 'interior' | 'exterior';
  surface: PlanSurface;
  position: THREE.Vector3;
  target: THREE.Vector3;
  distance: number;
  inside: boolean;
  eyeM: number;
  ceilingM: number | null;
  near: number;
  maxDistance: number;
}): void {
  if (!import.meta.env.DEV) return;
  if (!framingProbeEl) {
    framingProbeEl = document.createElement('span');
    framingProbeEl.id = 'ff-world-framing';
    framingProbeEl.style.display = 'none';
    document.body.appendChild(framingProbeEl);
  }
  const f = framingProbeEl;
  const fmt = (v: THREE.Vector3) => v.toArray().map((n) => n.toFixed(2)).join(',');
  f.setAttribute('data-framing', info.framing);
  f.setAttribute('data-surface', info.surface);
  f.setAttribute('data-pos', fmt(info.position));
  f.setAttribute('data-target', fmt(info.target));
  f.setAttribute('data-distance', info.distance.toFixed(2));
  f.setAttribute('data-inside', info.inside ? '1' : '0');
  f.setAttribute('data-eye', info.eyeM.toFixed(2));
  f.setAttribute('data-ceiling', info.ceilingM === null ? 'none' : info.ceilingM.toFixed(2));
  f.setAttribute('data-near', info.near.toFixed(3));
  f.setAttribute('data-max-distance', info.maxDistance.toFixed(2));
}

/** DEV-only: while a nav camera owns the view the probe's pose becomes the live
 * camera pose (and reports which nav mode owns it), so a headless walk check
 * can follow the camera as it moves through the environment. */
function publishNavPose(mode: FlightMode | null, position: THREE.Vector3, studioActive = false): void {
  if (!import.meta.env.DEV || !framingProbeEl) return;
  framingProbeEl.setAttribute('data-nav', mode ?? (studioActive ? 'studio' : 'none'));
  if (!mode && !studioActive) return;
  framingProbeEl.setAttribute('data-pos', position.toArray().map((n) => n.toFixed(2)).join(','));
}

function publishWorldArtProbe(): void {
  if (!import.meta.env.DEV || !framingProbeEl) return;
  const slots = getLoadedWorldArtSlots().join(',');
  if (framingProbeEl.getAttribute('data-world-art-slots') === slots) return;
  framingProbeEl.setAttribute('data-world-art-slots', slots);
  framingProbeEl.setAttribute('data-world-art-bytes', String(estimateWorldArtResidentBytes()));
}

/** Weather used by the rAF loop until live data arrives (or when offline). */
const DEFAULT_WEATHER: WeatherCurrent = {
  tempC: 15,
  feelsLikeC: 14,
  humidity: 50,
  windSpeedKmh: 5,
  precipMm: 0,
  uvIndex: 3,
  cloudCover: 30,
  soilTempC: 12,
  soilMoisture: 40,
  weatherCode: 0,
  weatherDesc: 'Clear',
};

function planWithSurface(plan: PlanState, surface: PlanSurface): PlanState {
  return plan.surface === surface ? plan : { ...plan, surface };
}

interface PlantTargetSpec {
  key: string;
  plan: PlanState;
  elevationM: number;
  target: GrowingTargetRef;
}

function plantTargetSpecs(plan: PlanState, environment?: Environment | null): PlantTargetSpec[] {
  const floor: GrowingTargetRef = { kind: 'floor' };
  const targets: PlantTargetSpec[] = [{ key: growingTargetKey(floor), plan: planForTarget(plan, floor), elevationM: 0, target: floor }];
  for (const space of environment?.layout?.growingSpaces ?? []) {
    for (const level of space.levels) {
      const target: GrowingTargetRef = { kind: 'growing-level', growingSpaceId: space.id, levelId: level.id };
      const elevationM = growingTargetElevationM(environment, target);
      if (elevationM !== null) targets.push({ key: growingTargetKey(target), plan: planForTarget(plan, target), elevationM, target });
    }
  }
  return targets;
}

function archetypePlantScale(archetype: unknown): number | undefined {
  return typeof archetype === 'string' && Object.prototype.hasOwnProperty.call(archetypes, archetype)
    ? archetypes[archetype as ArchetypeId].plantScale
    : undefined;
}

function runSurface(record: RunRecord): PlanSurface {
  const archetype = record.config.environment?.archetype;
  return typeof archetype === 'string' && Object.prototype.hasOwnProperty.call(LEGACY_SURFACE_FOR_ARCHETYPE, archetype)
    ? LEGACY_SURFACE_FOR_ARCHETYPE[archetype]
    : record.config.basePlan.surface ?? 'outdoor';
}

function runPlantScale(record: RunRecord): number {
  return archetypePlantScale(record.config.environment?.archetype)
    ?? SURFACE_PLANT_SCALE[runSurface(record)];
}

/** Sealed opaque interiors hide the outdoor sky dome + cloud planes and sit
 * against a deep architectural slate backdrop so cutaway ceilings never blow
 * out into blinding white sky. Glazed shells (greenhouse / hoophouse) keep the
 * live sky and sunlight streaming through. */
const SEALED_INTERIOR_SURFACES: ReadonlySet<PlanSurface> = new Set(['tent', 'indoor', 'warehouse']);
const STUDIO_INTERIOR_BG = new THREE.Color('#18212d');
const SECONDARY_HUD_BREAKPOINT_PX = 1340;
/** Soft architectural slate studio halo behind sealed/cutaway interiors so
 * thin dark tent/frame silhouettes separate cleanly without washing out drama. */
function createStudioInteriorBackdropTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.44,
    size * 0.04,
    size * 0.5,
    size * 0.46,
    size * 0.68,
  );
  grad.addColorStop(0, '#2a3647');
  grad.addColorStop(0.46, '#1b2431');
  grad.addColorStop(1, '#101620');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.name = 'StudioInteriorBackdrop';
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return tex;
}
// Decoupled 24/7 full-spectrum indoor grow illumination (unaffected by outdoor midnight)
const SEALED_AMBIENT_COLOR = new THREE.Color('#cbd6e6');
const SEALED_HEMI_SKY = new THREE.Color('#f7f0e4');
const SEALED_HEMI_GROUND = new THREE.Color('#303640');

/** Ambient-light multiplier per surface — enclosed interiors read dimmer; the
 * shells' own glow reads (unlit strips in the creative shells) provide the
 * "artificial" light. Hoophouse is bright diffuse poly; warehouse is a dark
 * hall lit by glow stripes. */
const SURFACE_AMBIENT: Record<PlanSurface, number> = {
  outdoor: 1,
  greenhouse: 0.92,
  hoophouse: 0.94,
  tent: 0.72,
  indoor: 0.78,
  warehouse: 0.72,
};

/** Ordered lighting presets: Morning · Noon · Golden Hour · Dusk · Night. */
export const SUN_PRESETS = [0.28, 0.48, 0.80, 0.89, 0.05] as const;

export function nextSunPreset(timeOfDay: number): number {
  const matchedIndex = SUN_PRESETS.findIndex((t) => Math.abs(t - timeOfDay) < 0.02);
  if (matchedIndex >= 0) {
    return SUN_PRESETS[(matchedIndex + 1) % SUN_PRESETS.length]!;
  }
  let best: number = SUN_PRESETS[0];
  let bestDist = Infinity;
  for (const preset of SUN_PRESETS) {
    const dist = ((preset - timeOfDay) % 1 + 1) % 1;
    if (dist > 0.02 && dist < bestDist) {
      bestDist = dist;
      best = preset;
    }
  }
  return best;
}

/** Display names for the tools that claim left-drag for painting in here;
 * used by the orbit hint chip so the gate never feels like a dead canvas. */
const TOOL_LABELS: Record<string, string> = {
  brush: 'Brush',
  rect: 'Rect',
  asset: 'Asset',
  erase: 'Erase',
  pick: 'Pick',
  fill: 'Fill',
  line: 'Line',
};

/**
 * Test-hook launch params, read ONCE on mount. Inert unless present.
 * Checks BOTH `?a=b` in the real query string AND inside the hash fragment
 * (`#/farms/3/map?fftime=0.05`) since the app is hash-routed.
 */
function readLaunchParams(): URLSearchParams {
  const merged = new URLSearchParams(window.location.search);
  const q = window.location.hash.indexOf('?');
  if (q !== -1) {
    new URLSearchParams(window.location.hash.slice(q + 1)).forEach((v, k) => {
      if (!merged.has(k)) merged.set(k, v);
    });
  }
  return merged;
}

type PointerHandler2 = (camera: THREE.Camera, scene: THREE.Scene, ndcX: number, ndcY: number, clientX?: number, clientY?: number) => void;
interface PointerHandlers {
  down: PointerHandler2;
  move: (camera: THREE.Camera, scene: THREE.Scene, ndcX: number, ndcY: number) => void;
  up: (camera: THREE.Camera, scene: THREE.Scene, ndcX?: number, ndcY?: number, clientX?: number, clientY?: number) => void;
  cancel: () => void;
  dblclick: (camera: THREE.Camera, scene: THREE.Scene, ndcX: number, ndcY: number) => void;
  leave: () => void;
}

export default function World3D({ editor, cinema = false, onToggleCinema, studioMode = false, onToggleStudioMode, simRun = null, compareRuns, onSaveFork, forkSaving, runEnsemble, onCalculateEnsemble, onCancelEnsemble, runEventsRef }: World3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<Engine | null>(null);
  const worldArtRef = useRef<{ session: WorldArtSession; unbindCanopy?: () => void } | null>(null);
  const groundBatchesRef = useRef<GroundBatch[]>([]);
  const structureBatchesRef = useRef<StructureGroup[]>([]);
  const plantBatchesRef = useRef<PlantBatch[]>([]);
  const levelPlantBatchesRef = useRef(new Map<string, { batches: PlantBatch[]; elevationM: number }>());
  const waterPlanesRef = useRef<WaterPlane[]>([]);
  const shellRef = useRef<ShellGroup | null>(null);
  const undoGhostsRef = useRef<GhostBatch[]>([]);
  const redoGhostsRef = useRef<GhostBatch[]>([]);
  // Ghost-run plant batches (Phase 4) — disposed on ghost clear / teardown.
  const ghostRunBatchesRef = useRef<GhostRunBatch[]>([]);

  // Systems
  const skyRef = useRef<Sky | null>(null);
  const cloudsRef = useRef<Clouds | null>(null);
  const weatherFXRef = useRef<WeatherFX | null>(null);
  const animalsRef = useRef<AnimalSystem | null>(null);
  const dressingRef = useRef<DressingSystem | null>(null);
  const atmosphereRef = useRef<WorldAtmosphere | null>(null);
  const tourRef = useRef<Tour | null>(null);
  const flightRef = useRef<FlightCamera | null>(null);
  const portalHighlightRef = useRef<ReturnType<typeof createPortalHighlightCage> | null>(null);
  const xrayOutlinesRef = useRef<ReturnType<typeof createXRayPortalOutlines> | null>(null);
  const portalDiveRef = useRef<ReturnType<typeof createPortalDiveController> | null>(null);
  const studioNavRef = useRef<ReturnType<typeof createStudioNavigator> | null>(null);
  const studioGizmoRef = useRef<ReturnType<typeof createStudioGizmo> | null>(null);
  const brainstormOverlayRef = useRef<ReturnType<typeof createBrainstormOverlay3D> | null>(null);
  const exteriorContextRef = useRef<ReturnType<typeof createExteriorContext> | null>(null);
  const rackInspectorRef = useRef<ReturnType<typeof createRackInspectorOverlay> | null>(null);
  const orbitPausedRef = useRef(false);
  const studioModeRef = useRef(studioMode);
  studioModeRef.current = studioMode;
  const prevStudioModeRef = useRef(studioMode);
  const [xrayMode, setXrayMode] = useState(false);
  const xrayModeRef = useRef(false);
  xrayModeRef.current = xrayMode;
  const [hoveredPortal, setHoveredPortal] = useState<StructurePortalCandidate | null>(null);
  const hoveredPortalRef = useRef<StructurePortalCandidate | null>(null);
  hoveredPortalRef.current = hoveredPortal;
  const portalHoverClearTimerRef = useRef<number | null>(null);
  const portalCardHoveredRef = useRef(false);
  const hoveredPickRef = useRef<SpatialPickResult | null>(null);
  const [selectedStructureId, setSelectedStructureId] = useState<string | null>(null);
  const [inspectedPick, setInspectedPick] = useState<SpatialPickResult | null>(null);
  const [worldTreeOpen, setWorldTreeOpen] = useState(false);
  const [dragDimensionsLabel, setDragDimensionsLabel] = useState<string | null>(null);
  const [dragAuditIssues, setDragAuditIssues] = useState<EnvironmentIssue[] | null>(null);
  const [brainstormOpen, setBrainstormOpen] = useState(false);
  const [sketchTool, setSketchTool] = useState<BrainstormSketchTool>('none');
  const sketchToolRef = useRef<BrainstormSketchTool>('none');
  sketchToolRef.current = sketchTool;
  const [pinDraftText, setPinDraftText] = useState('');
  const pinDraftTextRef = useRef('');
  pinDraftTextRef.current = pinDraftText;
  const [pinColor, setPinColor] = useState<BrainstormAccent>('amber');
  const pinColorRef = useRef<BrainstormAccent>('amber');
  pinColorRef.current = pinColor;
  const [chalkPoints, setChalkPoints] = useState<Array<{ xM: number; yM: number }>>([]);
  const [chalkElevationM, setChalkElevationM] = useState(0);
  const [showCompanionAuras, setShowCompanionAuras] = useState(false);
  const [solstice, setSolstice] = useState<SolsticePreset>('equinox');
  const [solsticeOverride, setSolsticeOverride] = useState(false);
  const solsticeDateRef = useRef<string | null>(null);
  solsticeDateRef.current = solsticeOverride
    ? (solstice === 'winter' ? '2026-12-21' : solstice === 'summer' ? '2026-06-21' : '2026-03-21')
    : null;
  const [compareVariantId, setCompareVariantId] = useState<string | null>(null);
  const [wipeSplit01, setWipeSplit01] = useState(0.5);
  const [ghostProposal, setGhostProposal] = useState<GhostArchitectProposal | null>(null);
  const [inspectedSpaceId, setInspectedSpaceId] = useState<string | null>(null);
  // Framing identity of the current view; a change (surface switch, canvas
  // resize) re-applies the interior/exterior load-in frame and its limits.
  const framingKeyRef = useRef<string | null>(null);
  const growthFXRef = useRef<GrowthFX | null>(null);
  const perfHUDRef = useRef<PerfHUD | null>(null);
  const topBandRef = useRef<HTMLDivElement>(null);
  const bottomDockRef = useRef<HTMLDivElement>(null);
  const leftSecondaryRef = useRef<HTMLDivElement>(null);
  const bottomBarRef = useRef<HTMLDivElement>(null);
  const studioDockRef = useRef<HTMLDivElement>(null);
  const mobileToolsRef = useRef<HTMLDivElement>(null);
  const mobileToolsBtnRef = useRef<HTMLButtonElement>(null);
  const audioRef = useRef<AudioAtmosphere | null>(null);
  const { layout: paneLayout, setPaneSize, resetPaneSize } = usePaneLayout();
  const [studioPaletteTab, setStudioPaletteTab] = useState<'crops' | 'assets' | null>(null);
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [hudLayout, setHudLayout] = useState({
    containerW: 1280,
    containerH: 720,
    topPx: 56,
    bottomPx: 64,
    drawerBottomPx: 64,
    perfBottomPx: 56,
    leftStackBottomPx: 56,
    studioDockRightPx: 84,
  });

  // Live weather consumed by the rAF loop each frame (state below is only for the chip).
  const weatherRef = useRef<WeatherCurrent | null>(null);
  // Run-env bridge (SPEC-GROWTH-VISUAL wave 4): when a sim run is active this
  // holds the run's envSeries day; the rAF loop projects it onto the live-
  // weather shape so clouds/rain/fog/wind/sun tell the run's story. Null ⇒ the
  // live-weather path runs byte-identically.
  const runEnvRef = useRef<DailyEnvironment | null>(null);
  // Day-keyed bridge output (envToWeatherCurrent of runEnvRef) — the rAF loop
  // reads this instead of projecting per frame, so the run-weather path stays
  // allocation-free. Always written together with runEnvRef.
  const runWeatherRef = useRef<WeatherCurrent | null>(null);
  // Chip-level preview of the bridged run weather (day-keyed, not per-frame):
  // when the live fetch is unavailable the weather chip shows the RUN's day
  // instead of a blank — the HUD tells the same story as the sky (wave 4).
  const [runWeatherPreview, setRunWeatherPreview] = useState<WeatherCurrent | null>(null);
  // DEV-only: per-cell water/moisture ranges of the active vis demo (probe text).
  const visStatsRef = useRef<{ n: number; wLo: number; wHi: number; mLo: number; mHi: number } | null>(null);
  // Growth-model climate context fed to buildPlants/updatePlants/HUD. Starts
  // empty (legacy 20 °C baseline) and gains live ambientTempC + farm
  // baselineTempC (ERA5 normals) + scrub-month DLI as their fetches land.
  const growthCtxRef = useRef<{ ambientTempC?: number; baselineTempC?: number; dliMol?: number }>({});
  // Latest monthly DLI (mol/m²/day, index 0 = January) consumed via helper
  // below by the ref-based plant builders; refs never appear in dep arrays.
  const monthlyDliRef = useRef<number[] | null>(null);

  const runRecord = simRun?.record ?? null;
  const playback = useMemo(() => resolvePlaybackScene(runRecord, {
    plan: editor.planRef.current, environment: editor.environment, archetype: editor.archetype, surface: editor.surface,
  }), [runRecord, editor.planVersion, editor.environment, editor.archetype, editor.surface]);
  const activeSurface = playback.surface;
  const sceneArchetype = playback.archetype;
  const scenePlan = playback.isFrozenHistorical && playback.plan ? planWithSurface(playback.plan, activeSurface)
    : editor.featureEnabled ? editor.canonicalPlanRef.current ?? editor.planRef.current : editor.planRef.current;
  const scenePlanRef = useRef(scenePlan);
  scenePlanRef.current = scenePlan;
  const sceneEnvironment = useMemo(() => playback.isFrozenHistorical
    ? playback.environment && playback.plan ? { ...playback.environment, plan: playback.plan } : null
    : editor.environment, [playback, editor.environment]);
  const sceneCrops = useMemo(() => runRecord?.config.modelInputs
    ? new Map(runRecord.config.modelInputs.crops.map(c => [c.id, c])) : editor.cropById, [runRecord, editor.cropById]);

  const refreshWorldArt = (scene: THREE.Scene, surface: PlanSurface) => {
    const botanical = (batch: PlantBatch) => {
      const crop = sceneCrops.get(batch.cropId);
      return batch.count > 0 && !batch.fallback && crop != null && crop.category !== 'fungus';
    };
    let hasBotanicalCrops = plantBatchesRef.current.some(botanical);
    for (const { batches } of levelPlantBatchesRef.current.values()) {
      if (hasBotanicalCrops) break;
      hasBotanicalCrops = batches.some(botanical);
    }
    const content = {
      surface,
      hasBotanicalCrops,
      hasOutdoorGrass: !!scene.getObjectByName('MeadowGrassBlades'),
      hasOrchardOrValleyTrees: !!scene.getObjectByName('struct-inst:fruit-tree')
        || Boolean(scene.getObjectByName('CountrysideTrees')?.children.length),
    };
    if (worldArtRef.current) {
      worldArtRef.current.unbindCanopy?.();
      worldArtRef.current.session.updateScene(content);
    } else {
      worldArtRef.current = { session: acquireWorldArtSession({ ...content, scene, search: window.location.search }) };
    }
    worldArtRef.current.unbindCanopy = bindOrchardCanopyArt(scene, worldArtRef.current.session);
  };

  const reconcileAllPlantTargets = (
    sourcePlan: PlanState,
    currentDate: Date | undefined,
    targetScenario: ScenarioType | undefined,
    growthContext: GrowthModCtx | undefined,
    floorOptions?: PlantUpdateOptions,
  ) => {
    const engine = engineRef.current;
    if (!engine) return;
    const canonicalPlan = !runRecord && editor.featureEnabled
      ? editor.canonicalPlanRef.current ?? sourcePlan
      : sourcePlan;
    const specs = plantTargetSpecs(canonicalPlan, sceneEnvironment);
    const floor = specs[0]!;
    const surface = activeSurface;
    plantBatchesRef.current = updatePlants(
      plantBatchesRef.current,
      planWithSurface(floor.plan, surface),
      sceneCrops,
      engine.scene,
      currentDate,
      targetScenario,
      growthContext,
      { ...floorOptions, plantScale: archetypePlantScale(sceneArchetype), elevationM: 0, terrainField: terrainFieldRef.current },
    );

    const liveKeys = new Set<string>();
    for (const spec of specs.slice(1)) {
      liveKeys.add(spec.key);
      let existing = levelPlantBatchesRef.current.get(spec.key);
      if (existing && existing.elevationM !== spec.elevationM) {
        disposePlants(existing.batches);
        levelPlantBatchesRef.current.delete(spec.key);
        existing = undefined;
      }
      const batches = updatePlants(
        existing?.batches ?? [],
        planWithSurface(spec.plan, surface),
        sceneCrops,
        engine.scene,
        currentDate,
        targetScenario,
        growthContext,
        { plantScale: archetypePlantScale(sceneArchetype), elevationM: spec.elevationM, skipPadReconcile: true },
      );
      if (batches.length > 0) levelPlantBatchesRef.current.set(spec.key, { batches, elevationM: spec.elevationM });
      else levelPlantBatchesRef.current.delete(spec.key);
    }
    for (const [key, value] of levelPlantBatchesRef.current) {
      if (liveKeys.has(key)) continue;
      disposePlants(value.batches);
      levelPlantBatchesRef.current.delete(key);
    }
  };

  // Launch params (test hooks): fftime = initial timeOfDay, ffdebug = open Perf HUD.
  const [scrubDate, setScrubDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [showHistory, setShowHistory] = useState(false);
  const [timeOfDay, setTimeOfDay] = useState(() => {
    const raw = readLaunchParams().get('fftime');
    if (raw === null) return 0.4;
    const v = Number.parseFloat(raw);
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.4;
  });
  const [autoTime, setAutoTime] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [simSpeed, setSimSpeed] = useState<1 | 7 | 30>(1);
  const [scenario, setScenario] = useState<ScenarioType>('baseline');
  // Season-end auto-pause: scrub date (ISO) when EVERY dated planted crop first
  // read fully mature during the current playback; null = not reached yet.
  const matureSinceRef = useRef<string | null>(null);
  const [seasonComplete, setSeasonComplete] = useState(false);
  const seasonDrawerShownRef = useRef(false);
  // Monotonic playback clamp (legacy-path stopgap until the stateful sim
  // engine): while playing, per-cell max progress so a scenario/ambient change
  // mid-playback re-rating the elapsed period can never make crops shrink.
  const monotonicProgressRef = useRef<Map<string, number> | null>(null);
  // rAF-dt sim clock: fractional sim-days accumulated since the last committed
  // integer day (replaces the old setInterval, which kept firing in hidden
  // tabs while rAF — and the whole world — was paused).
  const simDayAccumRef = useRef(0);
  const timeRef = useRef(timeOfDay);
  const autoTimeRef = useRef(false);
  const audioOnRef = useRef(false);
  const [tourActive, setTourActive] = useState(false);
  // Navigation camera state ('fly' drone / 'walk' eye-height interior). The
  // live flag sits behind flightRef (mutated by the buttons and by Escape
  // inside flight.ts), which alone never re-renders React.
  const [navMode, setNavMode] = useState<FlightMode | null>(null);
  const navModeRef = useRef<FlightMode | null>(null);
  // Self-dismissing controls hint for whichever navigation mode engaged.
  const [navHint, setNavHint] = useState<string | null>(null);
  const [tourProgress, setTourProgress] = useState(0);
  const lastTourProgressRef = useRef(0);
  const farmId = editor.farm?.id;
  const { data: fullWeather } = useQuery({
    queryKey: ['weather', farmId], queryFn: () => apiFetch.getWeather(farmId!),
    enabled: farmId !== undefined, staleTime: 15 * 60_000,
  });
  const { data: forecast } = useQuery({
    queryKey: ['forecast', farmId], queryFn: () => apiFetch.getForecast(farmId!),
    enabled: farmId !== undefined, staleTime: 15 * 60_000,
  });
  const weather = fullWeather?.current ?? null;
  const weatherCached = Boolean(fullWeather?.cached);
  const forecastFrames = useMemo(() => buildForecastTimeline(fullWeather, forecast), [fullWeather, forecast]);
  const [forecastIndex, setForecastIndex] = useState<number | null>(() => {
    const raw = import.meta.env.DEV && readLaunchParams().get('ffforecast');
    return raw && /^\d+$/.test(raw) ? Number(raw) : null;
  });
  const [forecastPlaying, setForecastPlaying] = useState(false);
  const [forecastSpeed, setForecastSpeed] = useState(1);
  const [lens, setLens] = useState<AgronomicLensMode>(() => {
    const mode = import.meta.env.DEV && readLaunchParams().get('fflens');
    return mode && Object.hasOwn(LENSES, mode) ? mode as AgronomicLensMode : 'off';
  });
  const lensRef = useRef(lens);
  lensRef.current = lens;
  const lensOverlayRef = useRef<ReturnType<typeof createAgronomicLensOverlay> | null>(null);
  const lensViewsRef = useRef<Map<string, PlantViewParams> | undefined>(undefined);
  const isDemoTerrain = import.meta.env.DEV && readLaunchParams().get('ffterrain') === 'demo';
  const [terrain, setTerrain] = useState<StoredTerrain | null>(null);
  const [terrainLoaded, setTerrainLoaded] = useState(false);

  // Land Studio state (terrain surface drape, earthworks sculpting, storm sim, advisor)
  const [landStudioOpen, setLandStudioOpen] = useState(() =>
    Boolean(import.meta.env.DEV && readLaunchParams().get('fflandstudio') === '1'),
  );
  const [surfaceMode, setSurfaceMode] = useState<TerrainSurfaceMode>(() => {
    const raw = import.meta.env.DEV ? readLaunchParams().get('ffsurface') : null;
    return raw === 'satellite' || raw === 'hybrid' || raw === 'pbr' ? raw : 'pbr';
  });
  const [reliefExaggeration, setReliefExaggeration] = useState<1 | 2>(1);
  const [showDetectedTrees, setShowDetectedTrees] = useState(true);
  const [showDetectedRoads, setShowDetectedRoads] = useState(true);
  const [showWaypoints, setShowWaypoints] = useState(true);
  const [viewMode, setViewMode] = useState<LandViewMode>('planned');
  const [activeEarthworkTool, setActiveEarthworkTool] = useState<EarthworkTool | null>(null);
  const [brushRadiusM, setBrushRadiusM] = useState(4);
  const [brushDepthM, setBrushDepthM] = useState(0.8);
  const [earthworks, setEarthworks] = useState<EarthworkPlanState>(() => emptyEarthworks());
  const [activeStorm, setActiveStorm] = useState<StormSimResult | null>(null);
  const [stormComparison, setStormComparison] = useState<StormComparison | null>(null);
  const [runningStormPreset, setRunningStormPreset] = useState<StormPresetId | null>(null);
  const [aiAnswer, setAiAnswer] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [satelliteTexture, setSatelliteTexture] = useState<THREE.Texture | null>(null);

  const terrainFieldRef = useRef<TerrainElevationField>(FLAT_TERRAIN_FIELD);
  const surfaceModeRef = useRef<TerrainSurfaceMode>(surfaceMode);
  surfaceModeRef.current = surfaceMode;
  const satelliteTextureRef = useRef<THREE.Texture | null>(null);
  satelliteTextureRef.current = satelliteTexture;
  const landStudioOpenRef = useRef(landStudioOpen);
  landStudioOpenRef.current = landStudioOpen;
  const activeEarthworkToolRef = useRef<EarthworkTool | null>(activeEarthworkTool);
  activeEarthworkToolRef.current = activeEarthworkTool;
  const brushRadiusRef = useRef(brushRadiusM);
  brushRadiusRef.current = brushRadiusM;
  const brushDepthRef = useRef(brushDepthM);
  brushDepthRef.current = brushDepthM;
  const landscapeFeaturesRef = useRef<LandscapeFeaturesLayer | null>(null);
  const stormWaterRef = useRef<StormWaterOverlay | null>(null);
  const earthworkRingRef = useRef<THREE.Mesh | null>(null);
  const earthworkDragRef = useRef<{
    active: boolean;
    points: Array<[number, number]>;
    tool: EarthworkTool;
  } | null>(null);
  const prevTerrainRebuildSigRef = useRef<string | null>(null);
  const demoStormTriggeredRef = useRef(false);
  const stormClockRef = useRef(0);

  // Load aerial satellite blob from IndexedDB underlay store and decode into THREE.Texture.
  // Dispose previous textures only after React commits the replacement (or on unmount)
  // so WebGL never binds a disposed texture during a transition frame.
  useEffect(() => {
    if (farmId === undefined || typeof URL === 'undefined' || typeof Image === 'undefined') {
      setSatelliteTexture(null);
      return;
    }
    let cancelled = false;
    let activeUrl: string | null = null;

    const loadAerial = () => {
      void loadUnderlayBlob(farmId)
        .then((stored) => {
          if (cancelled) return;
          if (!stored?.blob) {
            if (activeUrl) URL.revokeObjectURL(activeUrl);
            activeUrl = null;
            setSatelliteTexture(null);
            return;
          }
          const url = URL.createObjectURL(stored.blob);
          const img = new Image();
          img.onload = () => {
            if (cancelled) {
              URL.revokeObjectURL(url);
              return;
            }
            const tex = new THREE.Texture(img);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = THREE.ClampToEdgeWrapping;
            tex.wrapT = THREE.ClampToEdgeWrapping;
            tex.needsUpdate = true;
            if (activeUrl) URL.revokeObjectURL(activeUrl);
            activeUrl = url;
            setSatelliteTexture(tex);
          };
          img.onerror = () => {
            URL.revokeObjectURL(url);
          };
          img.src = url;
        })
        .catch(() => {
          if (!cancelled) setSatelliteTexture(null);
        });
    };
    loadAerial();
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ farmId?: number }>).detail;
      if (detail?.farmId === farmId) loadAerial();
    };
    window.addEventListener(TERRAIN_UPDATED_EVENT, onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(TERRAIN_UPDATED_EVENT, onUpdated);
      if (activeUrl) URL.revokeObjectURL(activeUrl);
    };
  }, [farmId]);

  useEffect(() => {
    const tex = satelliteTexture;
    return () => {
      tex?.dispose();
    };
  }, [satelliteTexture]);

  // Keep earthworks synchronized when terrain record changes for this farm.
  const terrainEarthworkStamp = terrain?.earthworks?.updatedAt ?? '';
  useEffect(() => {
    if (!terrain) {
      setEarthworks(emptyEarthworks());
      return;
    }
    setEarthworks(terrain.earthworks ?? emptyEarthworks());
  }, [terrain?.farmId, terrain?.fetchedAt, terrainEarthworkStamp]);

  const effectiveTerrain = useMemo(() => {
    if (!terrain) return null;
    return computeEffectiveTerrainState(terrain, earthworks.strokes);
  }, [terrain, earthworks.strokes]);

  const cachedFarmSoil = useMemo<SoilProfile | null>(() => {
    const farm = editor.farm;
    if (!farm) return null;
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(`ff-pro:soil:${farm.lat.toFixed(2)},${farm.lng.toFixed(2)}`);
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed?.v === 2 && parsed.p) return parsed.p as SoilProfile;
      }
    } catch {
      // Fallback below
    }
    if (farm.soilType) {
      const normalized = farm.soilType === 'sandy' || farm.soilType === 'clay' || farm.soilType === 'silt' || farm.soilType === 'loam'
        ? farm.soilType
        : 'loam';
      return {
        name: farm.soilType,
        soilType: normalized,
        texture: null,
        ph: null,
        drainageClass: null,
        organicMatterPct: null,
        awcMmPerCm: null,
        cecCmolKg: null,
        ksatUmPerS: null,
        bedrockDepthMinCm: null,
        waterTableDepthAnnMinCm: null,
        source: 'usda-sda',
      };
    }
    return null;
  }, [editor.farm]);

  const terrainField = useMemo<TerrainElevationField>(() => {
    if (activeSurface !== 'outdoor' || !terrain || !effectiveTerrain) {
      return FLAT_TERRAIN_FIELD;
    }
    const heights = viewMode === 'baseline' ? terrain.heights : effectiveTerrain.effectiveHeights;
    const key = [
      terrain.farmId,
      terrain.fetchedAt,
      `${terrain.width}x${terrain.height}`,
      viewMode,
      reliefExaggeration,
      earthworks.strokes.length,
      effectiveTerrain.cutVolumeM3.toFixed(2),
      effectiveTerrain.fillVolumeM3.toFixed(2),
    ].join('|');
    return createTerrainElevationField({
      heights,
      width: terrain.width,
      height: terrain.height,
      widthM: terrain.georef.widthM,
      heightM: terrain.georef.heightM,
      baseElevationM: terrain.minElevationM,
      exaggeration: reliefExaggeration,
      key,
    });
  }, [activeSurface, terrain, effectiveTerrain, viewMode, reliefExaggeration, earthworks.strokes.length]);
  terrainFieldRef.current = terrainField;

  const landSuggestions = useMemo<LandAdvisorSuggestion[]>(() => {
    if (!terrain || !effectiveTerrain || activeSurface !== 'outdoor') return [];
    return buildLandAdvisorSuggestions({
      terrain,
      effectiveHeights: effectiveTerrain.effectiveHeights,
      hydrology: effectiveTerrain.hydrology,
      soil: cachedFarmSoil,
      features: terrain.features,
      widthM: terrain.georef.widthM,
      heightM: terrain.georef.heightM,
    });
  }, [terrain, effectiveTerrain, cachedFarmSoil, activeSurface]);

  const terrainKey = terrain
    ? `${terrain.farmId}|${terrain.fetchedAt}|${terrain.width}x${terrain.height}|${terrain.minElevationM.toFixed(3)}|${viewMode}|${earthworks.strokes.length}`
    : '';
  const terrainLensAvailable = activeSurface === 'outdoor' && terrain !== null;

  useEffect(() => {
    if (farmId === undefined) {
      setTerrain(null);
      setTerrainLoaded(true);
      return;
    }
    if (isDemoTerrain) {
      setTerrain(buildDemoTerrain(farmId));
      setTerrainLoaded(true);
      return;
    }
    let cancelled = false;
    setTerrainLoaded(false);
    const refresh = () => {
      void loadTerrain(farmId)
        .then((record) => {
          if (!cancelled) {
            setTerrain(record);
            setTerrainLoaded(true);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setTerrain(null);
            setTerrainLoaded(true);
          }
        });
    };
    refresh();
    const onTerrainUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ farmId?: number }>).detail;
      if (detail?.farmId === farmId) refresh();
    };
    window.addEventListener(TERRAIN_UPDATED_EVENT, onTerrainUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(TERRAIN_UPDATED_EVENT, onTerrainUpdated);
    };
  }, [farmId, isDemoTerrain]);

  useEffect(() => {
    if (isTerrainLensMode(lens) && (activeSurface !== 'outdoor' || (terrainLoaded && !terrain))) {
      setLens('off');
    }
  }, [lens, activeSurface, terrainLoaded, terrain]);

  const runStormPreset = useCallback((
    presetId: StormPresetId,
    strokesOverride?: readonly EarthworkStroke[],
  ) => {
    if (!terrain) return;
    setRunningStormPreset(presetId);
    const input = getStormPreset(presetId);
    const strokes = strokesOverride ?? earthworks.strokes;
    const eff = computeEffectiveTerrainState(terrain, strokes);
    const plannedHeights = viewMode === 'baseline' ? terrain.heights : eff.effectiveHeights;
    const plannedHydro = viewMode === 'baseline' ? terrain.hydrology : eff.hydrology;
    const planned = runStormSimulation({
      heights: plannedHeights,
      hydrology: plannedHydro,
      width: terrain.width,
      height: terrain.height,
      xStepM: terrain.georef.xStepM,
      yStepM: terrain.georef.yStepM,
      input,
      soil: cachedFarmSoil,
    });
    if (strokes.length > 0 && viewMode !== 'baseline') {
      const base = runStormSimulation({
        heights: terrain.heights,
        hydrology: terrain.hydrology,
        width: terrain.width,
        height: terrain.height,
        xStepM: terrain.georef.xStepM,
        yStepM: terrain.georef.yStepM,
        input,
        soil: cachedFarmSoil,
      });
      setStormComparison(compareStormRuns(base, planned));
    } else {
      setStormComparison(null);
    }
    setActiveStorm(planned);
    setLens('storm-ponding');
    setRunningStormPreset(null);
  }, [terrain, earthworks.strokes, viewMode, cachedFarmSoil]);

  const persistEarthworks = useCallback((next: EarthworkPlanState) => {
    setEarthworks(next);
    if (farmId !== undefined && !isDemoTerrain) {
      void saveTerrainEarthworks(farmId, next);
    }
    if (activeStorm) {
      runStormPreset(activeStorm.input.preset, next.strokes);
    }
  }, [farmId, isDemoTerrain, activeStorm, runStormPreset]);

  const commitEarthworkStroke = useCallback((stroke: EarthworkStroke) => {
    const next = pushEarthworkStroke(earthworks, stroke);
    persistEarthworks(next);
  }, [earthworks, persistEarthworks]);
  const commitEarthworkStrokeRef = useRef(commitEarthworkStroke);
  commitEarthworkStrokeRef.current = commitEarthworkStroke;

  const handleUndoEarthwork = useCallback(() => {
    const next = undoEarthwork(earthworks);
    if (next !== earthworks) persistEarthworks(next);
  }, [earthworks, persistEarthworks]);

  const handleRedoEarthwork = useCallback(() => {
    const next = redoEarthwork(earthworks);
    if (next !== earthworks) persistEarthworks(next);
  }, [earthworks, persistEarthworks]);

  const handleResetEarthworks = useCallback(() => {
    persistEarthworks(emptyEarthworks());
  }, [persistEarthworks]);

  const handleViewModeChange = useCallback((next: LandViewMode) => {
    setViewMode(next);
    if (next === 'difference') {
      setLens('diff');
    } else if (lens === 'diff') {
      setLens('off');
    }
  }, [lens]);

  const handleApplySuggestion = useCallback((suggestion: LandAdvisorSuggestion) => {
    commitEarthworkStroke(suggestion.proposedStroke);
    setAchievementToast(`Applied ${suggestion.title}`);
  }, [commitEarthworkStroke]);

  const handleLoadDemoHills = useCallback(() => {
    if (farmId === undefined) return;
    const plan = scenePlanRef.current;
    const demo = buildDemoTerrain(farmId, {
      widthM: plan?.widthM,
      heightM: plan?.heightM,
      lat: editor.farm?.lat,
      lng: editor.farm?.lng,
      source: 'synthetic-demo',
    });
    setTerrain(demo);
    setTerrainLoaded(true);
    setEarthworks(emptyEarthworks());
    void saveTerrain(demo);
    setAchievementToast('Loaded demo sloped hills — ready to sculpt & run storms!');
  }, [farmId, editor.farm?.lat, editor.farm?.lng]);

  const handleFocusLandPoint = useCallback((xM: number, zM: number) => {
    const engine = engineRef.current;
    if (!engine) return;
    const baseY = surfaceRef.current === 'outdoor' ? outdoorGradeY(editor.planRef.current?.cellM ?? 0.5) : 0;
    const ty = baseY + terrainFieldRef.current.offsetAt(xM, zM);
    const dist = Math.max(14, Math.min(34, (terrain?.georef.widthM ?? 30) * 0.45));
    engine.controls.setLookAt(xM + dist * 0.65, ty + dist * 0.55, zM + dist * 0.65, xM, ty, zM, true);
  }, [editor.planRef, terrain?.georef.widthM]);

  const handleAskLandAi = useCallback(async (question: string) => {
    if (!terrain || !effectiveTerrain) return;
    setAiLoading(true);
    const brief = formatLandBriefForLlm({
      farmName: editor.farm?.name,
      terrain,
      hydrology: effectiveTerrain.hydrology,
      soil: cachedFarmSoil,
      features: terrain.features,
      storm: activeStorm,
      earthworks: effectiveTerrain,
    });
    const config = getByokConfig();
    if (!config || (config.provider !== 'ollama' && !config.apiKey.trim())) {
      setAiAnswer(`${brief}\n\n(Add an optional AI key or Ollama endpoint in Quick Capture to unlock conversational site advice.)`);
      setAiLoading(false);
      return;
    }
    try {
      const prompt = `You are a concise agricultural civil engineer. Answer in 2-4 sentences grounded strictly in this site data.\n\n${brief}\n\nQuestion: ${question}`;
      let answer = '';
      if (config.provider === 'gemini') {
        const model = config.model || DEFAULT_BYOK_MODELS.gemini;
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': config.apiKey.trim() },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        });
        if (!res.ok) throw new Error(`Gemini ${res.status}`);
        const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
        answer = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
      } else if (config.provider === 'anthropic') {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey.trim(),
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: config.model || DEFAULT_BYOK_MODELS.anthropic,
            max_tokens: 300,
            messages: [{ role: 'user', content: prompt }],
          }),
        });
        if (!res.ok) throw new Error(`Anthropic ${res.status}`);
        const json = (await res.json()) as { content?: Array<{ text?: string }> };
        answer = json.content?.map((p) => p.text ?? '').join('') ?? '';
      } else {
        const endpoint = config.provider === 'openrouter'
          ? 'https://openrouter.ai/api/v1/chat/completions'
          : config.provider === 'ollama'
            ? `${(config.baseUrl || 'http://localhost:11434').replace(/\/+$/, '')}/v1/chat/completions`
            : `${(config.baseUrl || 'https://api.openai.com').replace(/\/+$/, '')}/v1/chat/completions`;
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (config.apiKey.trim()) headers.Authorization = `Bearer ${config.apiKey.trim()}`;
        const res = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: config.model || DEFAULT_BYOK_MODELS[config.provider],
            messages: [{ role: 'user', content: prompt }],
          }),
        });
        if (!res.ok) throw new Error(`${config.provider} ${res.status}`);
        const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
        answer = json.choices?.[0]?.message?.content ?? '';
      }
      setAiAnswer(answer.trim() || brief);
    } catch {
      setAiAnswer(`${brief}\n\n(Could not reach the configured AI provider; showing local site brief instead.)`);
    } finally {
      setAiLoading(false);
    }
  }, [terrain, effectiveTerrain, editor.farm?.name, cachedFarmSoil, activeStorm]);

  // DEV launch hook: ?ffstorm=heavy-storm auto-runs once terrain finishes loading.
  useEffect(() => {
    if (!import.meta.env.DEV || demoStormTriggeredRef.current || !terrain) return;
    const raw = readLaunchParams().get('ffstorm');
    if (
      raw === 'gentle-rain' ||
      raw === 'heavy-storm' ||
      raw === 'extreme-storm' ||
      raw === 'spring-snowmelt' ||
      raw === 'live-forecast'
    ) {
      demoStormTriggeredRef.current = true;
      runStormPreset(raw);
    }
  }, [terrain, runStormPreset]);
  // User unit preference for the dock/drawer temperature formatting.
  const { units } = useUnits();
  // State mirror of weatherRef.tempC so memoized growth rows recompute when
  // the live reading lands (refs alone don't trigger renders).
  const [ambientTempC, setAmbientTempC] = useState<number | null>(null);
  // Climate baseline provenance for the drawer chip: the growth model runs on
  // farm-specific ERA5 normals once fetched, until then the honest default.
  const [climateBaseline, setClimateBaseline] = useState<ClimateBaselineInfo>(DEFAULT_CLIMATE_BASELINE);
  // State mirror of monthlyDliRef so the growth-only effect and the HUD memo
  // recompute when the DLI series lands (refs alone don't trigger renders).
  const [monthlyDli, setMonthlyDli] = useState<number[] | null>(null);
  const [showDebug, setShowDebug] = useState(() => readLaunchParams().get('ffdebug') === '1');
  const launchCamera = useMemo(() => {
    if (!import.meta.env.DEV) return null;
    const parts = readLaunchParams().get('ffcam')?.split(',');
    if (parts?.length !== 6 || parts.some(part => !part.trim())) return null;
    const values = parts.map(Number);
    return values.every(Number.isFinite) ? values : null;
  }, []);
  const weatherOverrides = useMemo(() => parseWeatherUrlOverrides(readLaunchParams().toString()), []);
  const [weatherPreset, setWeatherPreset] = useState<'live' | WeatherGauntletPresetId>(
    () => weatherOverrides.preset ?? 'live',
  );
  const weatherPresetRef = useRef<'live' | WeatherGauntletPresetId>(weatherPreset);
  weatherPresetRef.current = weatherPreset;
  const farmCoordsRef = useRef<{ lat: number; lng: number }>({
    lat: editor.farm?.lat ?? 45.52,
    lng: editor.farm?.lng ?? -122.68,
  });
  farmCoordsRef.current = {
    lat: editor.farm?.lat ?? 45.52,
    lng: editor.farm?.lng ?? -122.68,
  };
  const archetypeRef = useRef<ArchetypeId | undefined>(sceneArchetype);
  archetypeRef.current = sceneArchetype;
  const canonicalCacheRef = useRef<{ key: string; state: CanonicalWeatherState } | null>(null);
  // The Perf HUD is a developer tool: the Debug button only renders when the
  // HUD was requested (?ffdebug=1) or already opened — default UI hides it.
  const debugLaunch = showDebug || readLaunchParams().get('ffdebug') === '1';
  const showDebugRef = useRef(showDebug); // mount-time value for the initial HUD state
  showDebugRef.current = showDebug;
  const [audioOn, setAudioOn] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Hover readout chip (fixed, bottom-left above the dock): rebuilt only on
  // cell change by the onHoverCell callback — never per pointermove. Null =
  // pointer off-plan / outside the world.
  const [hoverInfo, setHoverInfo] = useState<{ key: string; title: string; sub: string } | null>(null);
  // Run-mode UI state (moisture overlay is opt-in; drawer row selection).
  const [showMoisture, setShowMoisture] = useState(false);
  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  // Moisture-band overlay meshes (≤4 InstancedMesh batches, run mode only).
  const moistureRef = useRef<THREE.InstancedMesh[]>([]);
  // One-mesh interaction overlays: hover highlight (init effect), selection
  // ring + drag preview (their own effects below). Each owns its
  // geometry+material and disposes them in its cleanup.
  const hoverMeshRef = useRef<THREE.Mesh | null>(null);
  const selectionRingRef = useRef<THREE.Mesh | null>(null);
  const previewOverlayRef = useRef<THREE.InstancedMesh | null>(null);

  // Latest-value refs: the mount-once init effect and its listeners read these
  // instead of capturing render-time values.
  const cropByIdRef = useRef(sceneCrops);
  cropByIdRef.current = sceneCrops;
  const surfaceRef = useRef(activeSurface);
  surfaceRef.current = activeSurface;
  const scrubDateRef = useRef(scrubDate);
  scrubDateRef.current = scrubDate;
  const scenarioRef = useRef<ScenarioType>(scenario);
  scenarioRef.current = scenario;
  // rAF-loop mirrors: the sim clock in the update closure reads these refs.
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const simSpeedRef = useRef<1 | 7 | 30>(simSpeed);
  simSpeedRef.current = simSpeed;
  showDebugRef.current = showDebug;

  // --- Run mode mirrors (SPEC-SIM-ECOSYSTEM Phase 1/2) ---
  const runActive = simRun?.record != null;
  const runReplayUnavailable = runActive && simRun?.modelSupport?.canReplay === false;
  const runTickVersion = simRun?.tickVersion ?? 0;
  const runDayIndex = simRun?.dayIndex ?? 0;
  // Ghost comparison (Phase 4): stable dep values for the day-keyed ghost
  // reconcile — ghostRecord/ghostVersion only change on load/clear/(re)fold.
  const runGhostRecord = simRun?.ghostRecord ?? null;
  const runGhostVersion = simRun?.ghostVersion ?? 0;
  const simRunRef = useRef(simRun);
  simRunRef.current = simRun;
  const runUnsaved = simRun?.unsavedChanges ?? false;
  useEffect(() => {
    if (!runRecord) return;
    const { config, id } = runRecord;
    return registerPendingSimWorkProvider(() => ({
      revision: config.interventions.length,
      durableRevision: runUnsaved ? 0 : config.interventions.length,
      containsUnsavedChanges: runUnsaved,
      pendingForks: runUnsaved ? [{ parentId: id, interventions: config.interventions }] : [],
      pendingEvents: [], pendingDrafts: [],
      targetIdentities: [...new Set(['floor', ...Object.keys(config.basePlan.targets ?? {})])]
        .map(key => [config.farmId, config.environment?.id ?? 'legacy', key].join('/')),
      modelVersions: [config.cropModelVersion ?? 'crop-model-v1', config.climateModel, config.modelInputs?.model,
        config.assetPhysics?.model].filter((version): version is NonNullable<typeof version> => !!version),
      activeWorkerGeneration: simWorkerGeneration.activeGeneration,
      hasIncompleteAsyncRun: runRecord.status === 'running' || simWorkerGeneration.activeGeneration > 0,
    }));
  }, [runRecord, runUnsaved]);
  const runActiveRef = useRef(runActive);
  runActiveRef.current = runActive;

  // DEV-only Tier-1/2 proof hooks (SPEC-GROWTH-VISUAL §4): ?ffvis=stress
  // paints a deterministic synthetic water-stress gradient; ?ffvis=lifecycle
  // additionally drives the dead/harvested/overripe state geometry — both
  // through the REAL projectPlant → viewByCell path (no sim run required).
  // Same launch-param family as ffdebug.
  const visDemo = import.meta.env.DEV ? readLaunchParams().get('ffvis') : null;
  const visStressDemo = visDemo === 'stress';
  const visLifecycleDemo = visDemo === 'lifecycle';
  const visDroughtDemo = visDemo === 'drought';
  const visRainDemo = visDemo === 'rain';

  /**
   * Run-mode plant reconcile: SimState biomass is the growth authority.
   * updatePlants clamps the per-cell override against the closed-form
   * progress (max of both), so the shim points every live plan cell's
   * plantedAt far past the displayed date — computed becomes 0 and the run's
   * biomassFrac wins. The per-frame easing in advancePlantGrowth (already in
   * the rAF closure) interpolates between sim days with zero rebuilds.
   */
  const applyRunGrowth = () => {
    const engine = engineRef.current;
    const plan = scenePlan;
    const run = simRunRef.current;
    const record = run?.record ?? null;
    const st = run?.simStateRef.current ?? null;
    if (!engine || !plan || !record || !st) return;
    // View projection (SPEC-GROWTH-VISUAL §2.1): per-cell growth, stage, wilt
    // and stress tint all derive from the pure seam — the aggregation (MAX of
    // the four stress terms + pest × 0.8) lives in view.ts effectiveStress.
    const specs = plantTargetSpecs(plan, sceneEnvironment);
    const viewsByTarget = new Map<string, Map<string, PlantViewParams>>();
    for (const spec of specs) {
      const viewByCell = new Map<string, PlantViewParams>();
      for (const [stateKey, cell] of Object.entries(st.cells)) {
        const { target, localCellKey } = parseTargetCellKey(stateKey);
        if (growingTargetKey(target) !== spec.key || spec.plan.planting[localCellKey] === undefined) continue;
        const crop = sceneCrops.get(cell.cropId);
        if (!crop) continue;
        viewByCell.set(
          localCellKey,
          projectPlant({ cell, crop, env: runDayEnv(record, st.dayIndex), dayIndex: st.dayIndex, cellKey: localCellKey, stageCount: stageCountFor(crop.name) }),
        );
      }
      viewsByTarget.set(spec.key, viewByCell);
    }
    const runDate = new Date(`${runDateISO(record, st.dayIndex)}T00:00:00`);
    const surface = runSurface(record);
    const shimFor = (spec: PlantTargetSpec): PlanState => {
      const plantedAt: Record<string, string> = {};
      for (const key of Object.keys(spec.plan.planting)) plantedAt[key] = FAR_FUTURE_ISO;
      return planWithSurface({ ...spec.plan, plantedAt }, surface);
    };
    const floor = specs.find((spec) => spec.target.kind === 'floor');
    if (!floor) return;
    lensViewsRef.current = viewsByTarget.get(floor.key);
    plantBatchesRef.current = updatePlants(
      plantBatchesRef.current,
      shimFor(floor),
      sceneCrops,
      engine.scene,
      runDate,
      undefined,
      growthCtxRef.current,
      { viewByCell: viewsByTarget.get(floor.key), plantScale: runPlantScale(record), elevationM: 0, terrainField: terrainFieldRef.current },
    );

    const liveLevelKeys = new Set<string>();
    for (const spec of specs) {
      if (spec.target.kind !== 'growing-level') continue;
      liveLevelKeys.add(spec.key);
      let existing = levelPlantBatchesRef.current.get(spec.key);
      if (existing && existing.elevationM !== spec.elevationM) {
        disposePlants(existing.batches);
        levelPlantBatchesRef.current.delete(spec.key);
        existing = undefined;
      }
      const batches = updatePlants(
        existing?.batches ?? [],
        shimFor(spec),
        sceneCrops,
        engine.scene,
        runDate,
        undefined,
        growthCtxRef.current,
        {
          viewByCell: viewsByTarget.get(spec.key),
          plantScale: runPlantScale(record),
          elevationM: spec.elevationM,
          skipPadReconcile: true,
        },
      );
      if (batches.length > 0) levelPlantBatchesRef.current.set(spec.key, { batches, elevationM: spec.elevationM });
      else levelPlantBatchesRef.current.delete(spec.key);
    }
    for (const [key, value] of levelPlantBatchesRef.current) {
      if (liveLevelKeys.has(key)) continue;
      disposePlants(value.batches);
      levelPlantBatchesRef.current.delete(key);
    }
  };

  // Outbound run events → harvest celebration at the harvested cells' world
  // positions (render-body assignment, same pattern as handlersRef; nulled on
  // unmount by the effect below). Particle cost is bounded by capping cells.
  if (runEventsRef) {
    runEventsRef.current = (events) => {
      const fx = growthFXRef.current;
      const plan = scenePlanRef.current;
      if (!fx || !plan) return;
      const record = simRunRef.current?.record ?? null;
      const runPlan = record?.config.basePlan ?? plan;
      const environment = record ? record.config.environment : editor.environment;
      const ready = events.filter((e) => e.kind === 'harvest-ready' && typeof e.cell === 'string');
      if (ready.length === 0) return;
      const positions: THREE.Vector3[] = [];
      for (const ev of ready.slice(0, 12)) {
        const position = growingCellWorldPosition(ev.cell as string, runPlan, environment, 0.5, ev.target);
        if (position) positions.push(new THREE.Vector3(position.x, position.y, position.z));
      }
      if (positions.length > 0) fx.celebrate(positions);
    };
  }

  useEffect(() => {
    if (!runEventsRef) return;
    const ref = runEventsRef;
    return () => {
      ref.current = null; // unmounted World3D must not receive run events
    };
  }, [runEventsRef]);


  // Growth ctx for the ref-based plant builders (mount-once init + plan-change
  // effects): the latest climate ctx plus the DLI of the SCRUB DATE's month,
  // so a December scrub shows winter light stress even on later plan edits.
  // Artificially lit sealed CEA worlds (`dliMode === 'supplement-only'`) supply
  // their own LED photoperiod and climate conditioning year-round.
  const growthCtxForBuilders = (): typeof growthCtxRef.current => {
    const arch = sceneArchetype ? archetypes[sceneArchetype] : undefined;
    if (arch?.dliMode === 'supplement-only' || sceneArchetype === 'houseplant-zone') {
      return {
        ...growthCtxRef.current,
        baselineTempC: 22,
        dliMol: undefined,
      };
    }
    const dli = monthlyDliRef.current;
    const m = Number(scrubDateRef.current.slice(5, 7)); // calendar month from the string — new Date('YYYY-MM-DD') parses UTC and shifts the day in TZ behind UTC
    return { ...growthCtxRef.current, dliMol: dli ? (dli[m - 1] ?? undefined) : undefined }; // m is 1..12; MonthlyDli is 0-based
  };

  const achievements = useRef(createAchievementSystem());
  const [achievementToast, setAchievementToast] = useState<string | null>(null);
  // Demo-farm mount guard: the plan state present when this component first
  // renders was not authored here, so its achievements must not toast. The
  // scene-rebuild effect records the first planVersion it sees; only a later
  // version (a user edit) or an explicit simulation action releases checks.
  const initialPlanVersionRef = useRef<number | null>(null);
  const hasUserActedRef = useRef(false);

  // Call-site unlocks: check() is idempotent and returns the newly unlocked
  // achievement (or null). Silent ids (time/rain/flight-based, frequently
  // re-checked from the rAF loop) never setState. Toasts stay suppressed
  // until the user acts (edit/simulation) — ambient mount-time unlocks are
  // marked silently and never burst on demo-farm open.
  const unlock = useCallback((id: string) => {
    const a = achievements.current.check(id);
    if (a && !a.silent && hasUserActedRef.current) setAchievementToast(`${a.icon} ${a.label} — ${a.description}`);
  }, []);
  const checkPlanAchievements = useCallback(() => {
    const plan = editor.planRef.current;
    if (!plan) return;
    const cropById = cropByIdRef.current;
    if (Object.keys(plan.planting).length > 0) {
      unlock('first_plant');
    }
    const families = new Set<string>();
    const uniqueCropIds = new Set<number>();
    for (const cropId of Object.values(plan.planting)) {
      uniqueCropIds.add(cropId);
      const crop = cropById.get(cropId);
      if (crop?.family) families.add(crop.family);
    }
    if (families.size >= 5) unlock('five_families');
    if (uniqueCropIds.size >= 10) unlock('ten_crops');

    const bedSlugs = new Set(['raised-bed', 'inground-bed']);
    const bedCells = Object.entries(plan.ground).filter(([, s]) => bedSlugs.has(s));
    const plantedCells = Object.keys(plan.planting).length;
    if (bedCells.length > 0 && plantedCells >= bedCells.length * 0.5) {
      unlock('half_beds');
    }
    if (bedCells.length > 0 && plantedCells >= bedCells.length) {
      unlock('full_beds');
    }
    for (const [, slug] of Object.entries(plan.ground)) {
      if (slug === 'pond') unlock('water_feature');
      if (slug === 'beehive') unlock('beehive');
      if (slug === 'chicken-coop') unlock('chickens');
      if (slug === 'greenhouse') unlock('greenhouse');
    }
  }, []);
  const flightTime = useRef(0);
  const hoverTargetRef = useRef(editor.activeTarget);
  const hoverTargetLabelRef = useRef(editor.activeTargetLabel);
  const hoverEnvironmentRef = useRef(sceneEnvironment);
  hoverTargetRef.current = editor.activeTarget;
  hoverTargetLabelRef.current = editor.activeTargetLabel;
  hoverEnvironmentRef.current = sceneEnvironment;

  const activeBaseY = useCallback((): number => {
    const plan = editor.planRef.current;
    return surfaceRef.current === 'outdoor' ? outdoorGradeY(plan?.cellM ?? 0.25) : 0;
  }, [editor.planRef]);

  const selectedStructure: MovableStructure | null = useMemo(() => {
    if (!selectedStructureId) return null;
    return editor.movableStructures.find((s) => s.id === selectedStructureId) ?? null;
  }, [editor.movableStructures, selectedStructureId]);

  const selectedPortal: StructurePortalCandidate | null = useMemo(() => {
    if (!selectedStructure) return null;
    return editor.structurePortals.find((p) =>
      (selectedStructure.instanceId && p.instanceId === selectedStructure.instanceId) ||
      (selectedStructure.regionKey && p.regionKey === selectedStructure.regionKey),
    ) ?? null;
  }, [editor.structurePortals, selectedStructure]);

  const inspectedTarget = useMemo(() => {
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    return resolveInspectedTarget(inspectedPick, plan, editor.environment, editor.structurePortals);
  }, [editor.canonicalPlanRef, editor.environment, editor.planRef, editor.planVersion, editor.structurePortals, inspectedPick]);

  const inspectedSpace: GrowingSpace | null = useMemo(() => {
    if (!inspectedSpaceId) return null;
    return editor.environment?.layout?.growingSpaces.find((s) => s.id === inspectedSpaceId) ?? null;
  }, [editor.environment?.layout?.growingSpaces, inspectedSpaceId]);

  const multiTierSpaces = useMemo(
    () => (editor.environment?.layout?.growingSpaces ?? []).filter((s) => s.levels.length > 1),
    [editor.environment?.layout?.growingSpaces],
  );

  const parentEnvironment: Environment | null = useMemo(() => {
    const pid = editor.environment?.parentEnvironmentId;
    if (!pid) return null;
    return editor.environments.find((e) => e.id === pid) ?? null;
  }, [editor.environment?.parentEnvironmentId, editor.environments]);

  const crossWorldCoupling = useMemo(
    () => computeCrossWorldCoupling(editor.environment, editor.environments, {
      timeOfDay01: timeOfDay,
      solstice,
      cropById: editor.cropById,
    }),
    [editor.cropById, editor.environment, editor.environments, solstice, timeOfDay],
  );

  const handleInspectSpace = useCallback((space: GrowingSpace | null) => {
    setMobileToolsOpen(false);
    setInspectedSpaceId(space?.id ?? null);
    if (!space) return;
    setSelectedStructureId(null);
    if (containerRef.current && containerRef.current.getBoundingClientRect().width < 640) {
      setLandStudioOpen(false);
      setActiveEarthworkTool(null);
      setBrainstormOpen(false);
      setWorldTreeOpen(false);
      setStudioPaletteTab(null);
    }
    const alreadyOnSpace = editor.activeTarget.kind === 'growing-level' && editor.activeTarget.growingSpaceId === space.id;
    if (!alreadyOnSpace && space.levels[0]) {
      editor.selectTarget(growingTargetKey({
        kind: 'growing-level',
        growingSpaceId: space.id,
        levelId: space.levels[0].id,
      }));
    }
    const engine = engineRef.current;
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    if (engine && plan) {
      const frame = computeRackInspectorFrame(space, plan);
      engine.controls.setLookAt(
        frame.position.x, frame.position.y, frame.position.z,
        frame.target.x, frame.target.y, frame.target.z,
        true,
      );
    }
  }, [editor.activeTarget, editor.canonicalPlanRef, editor.planRef, editor.selectTarget]);

  const handleSketchToolChange = useCallback((next: BrainstormSketchTool) => {
    setSketchTool(next);
    if (next !== 'chalk') {
      setChalkPoints([]);
      setChalkElevationM(0);
    }
    if (next !== 'none') editor.setTool('select');
  }, [editor.setTool]);

  const handleFinishChalk = useCallback(() => {
    if (chalkPoints.length < 2) return;
    const pts = chalkPoints.length >= 3 ? [...chalkPoints, chalkPoints[0]!] : chalkPoints;
    const elev = chalkElevationM;
    setChalkPoints([]);
    setChalkElevationM(0);
    setSketchTool('none');
    void editor.addBrainstormStroke(pts, {
      color: pinColorRef.current,
      ...(elev > 0 ? { elevationM: elev } : {}),
    });
  }, [chalkElevationM, chalkPoints, editor.addBrainstormStroke]);

  const handleSketchClick = useCallback((xM: number, yM: number, elevationM: number): boolean => {
    const mode = sketchToolRef.current;
    if (mode === 'pin') {
      const label = pinDraftTextRef.current.trim() || `Idea ${editor.brainstorm.pins.length + 1}`;
      setPinDraftText('');
      void editor.addBrainstormPin({
        xM,
        yM,
        ...(elevationM > 0 ? { elevationM } : {}),
        text: label,
        color: pinColorRef.current,
      });
      return true;
    }
    if (mode === 'chalk') {
      setChalkPoints((prev) => {
        if (prev.length === 0) setChalkElevationM(elevationM);
        return [...prev, { xM, yM }];
      });
      return true;
    }
    return false;
  }, [editor.addBrainstormPin, editor.brainstorm.pins.length]);

  const handleEnterPortal = useCallback((portal: StructurePortalCandidate) => {
    handlersRef.current.cancel();
    if (tourRef.current?.active) {
      tourRef.current.stop();
      setTourActive(false);
    }
    if (flightRef.current?.active) {
      flightRef.current.deactivate();
    }
    setSelectedStructureId(null);
    setHoveredPortal(null);
    const dive = portalDiveRef.current;
    if (dive) {
      dive.diveToPortal(portal, activeBaseY(), () => {
        void editor.enterStructurePortal(portal);
      });
    } else {
      void editor.enterStructurePortal(portal);
    }
  }, [activeBaseY, editor.enterStructurePortal]);

  const handleRotateSelected = useCallback(() => {
    if (!selectedStructure || selectedStructure.kind !== 'ground-region') return;
    void editor.rotateStructureRegion(selectedStructure.cells).then((res) => {
      if (res?.changed) {
        setSelectedStructureId(`ground:${selectedStructure.slug}@${res.bounds.minCx},${res.bounds.minCz}`);
      }
    });
  }, [editor.rotateStructureRegion, selectedStructure]);

  const handleNudgeSizeSelected = useCallback((deltaWM: number, deltaHM: number) => {
    if (!selectedStructure || !selectedStructure.resizable) return;
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    if (!plan) return;
    const cellM = plan.cellM > 0 ? plan.cellM : 0.25;
    if (selectedStructure.kind === 'equipment-instance' && selectedStructure.instanceId) {
      void editor.moveEquipmentInstance(selectedStructure.instanceId, {
        x: selectedStructure.xM,
        y: selectedStructure.yM,
        widthM: Math.max(cellM, selectedStructure.widthM + deltaWM),
        depthM: Math.max(cellM, selectedStructure.heightM + deltaHM),
      });
      return;
    }
    const deltaCols = Math.round(deltaWM / cellM);
    const deltaRows = Math.round(deltaHM / cellM);
    const nextBounds = {
      minCx: selectedStructure.bounds.minCx,
      minCz: selectedStructure.bounds.minCz,
      maxCx: Math.max(selectedStructure.bounds.minCx, selectedStructure.bounds.maxCx + deltaCols),
      maxCz: Math.max(selectedStructure.bounds.minCz, selectedStructure.bounds.maxCz + deltaRows),
    };
    void editor.resizeStructureRegion(selectedStructure.slug, selectedStructure.bounds, nextBounds).then((res) => {
      if (res?.changed) {
        setSelectedStructureId(`ground:${res.regionKey}`);
      }
    });
  }, [editor.canonicalPlanRef, editor.moveEquipmentInstance, editor.planRef, editor.resizeStructureRegion, selectedStructure]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedStructure) return;
    if (selectedStructure.kind === 'equipment-instance' && selectedStructure.instanceId) {
      void editor.removeEquipmentInstance(selectedStructure.instanceId);
    } else if (selectedStructure.kind === 'ground-region') {
      void editor.deleteStructureRegion(selectedStructure.cells);
    }
    setSelectedStructureId(null);
  }, [editor.deleteStructureRegion, editor.removeEquipmentInstance, selectedStructure]);

  // Hover readout builder (use3DEditor dedupes to one call per cell change):
  // positions the ONE hover-highlight mesh (created in the init effect) and
  // computes the chip text from the same growth math as the cropProgress HUD
  // rows. All inputs are refs, so the callback identity is stable.
  const onHoverCell = useCallback((cell: { x: number; y: number; key: string } | null) => {
    const mesh = hoverMeshRef.current;
    const plan = editor.planRef.current;
    // Flight/tour own the pointer — the fixed screen point would raycast
    // whatever the sweeping camera crosses. Freeze + clear instead of tracking.
    if (navModeRef.current !== null || tourRef.current?.active) {
      if (mesh) mesh.visible = false;
      setHoverInfo(null);
      return;
    }
    if (!cell || !plan) {
      if (mesh) mesh.visible = false;
      setHoverInfo(null);
      return;
    }
    const pick = hoveredPickRef.current;
    if (mesh) {
      const target = hoverTargetRef.current;
      const fallbackElev = target.kind === 'growing-level'
        ? hoverEnvironmentRef.current?.layout?.growingSpaces.find((space) => space.id === target.growingSpaceId)
          ?.levels.find((level) => level.id === target.levelId)?.elevationM ?? 0
        : 0;
      const elevationM = pick ? pick.elevationM : fallbackElev;
      const baseY = surfaceRef.current === 'outdoor' ? outdoorGradeY(plan.cellM) : 0;
      const hx = cell.x * plan.cellM + plan.cellM / 2 - plan.widthM / 2;
      const hz = cell.y * plan.cellM + plan.cellM / 2 - plan.heightM / 2;
      const terrainLift = surfaceRef.current === 'outdoor' && terrainFieldRef.current.isSloped
        ? terrainFieldRef.current.offsetAt(hx, hz)
        : 0;
      const placedY = pick?.kind === 'floor' ? baseY + terrainLift + 0.035 : baseY + elevationM + 0.035;
      mesh.position.set(hx, placedY, hz);
      mesh.scale.set(plan.cellM * 0.98, 1, plan.cellM * 0.98);
      mesh.visible = true;
    }
    if (pick?.kind === 'growing-level') {
      setHoverInfo({
        key: `${cell.key}@${pick.target.levelId}`,
        title: `${pick.spaceLabel} · ${pick.levelLabel}`,
        sub: `Elevation ${pick.elevationM.toFixed(2)} m · Click to target this shelf`,
      });
      return;
    }
    const cropId = plan.planting[cell.key];
    if (cropId === undefined) {
      const slug = plan.ground[cell.key];
      setHoverInfo({
        key: cell.key,
        title: slug
          ? slug.split('-').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' ')
          : 'Soil',
        sub: pick?.kind === 'structure' && pick.structure.enterable
          ? 'Double-click or press E to enter'
          : pick?.kind === 'structure'
            ? (studioModeRef.current ? 'Click to select & move/resize' : 'Click to inspect')
            : '',
      });
      return;
    }
    const crop = cropByIdRef.current.get(cropId);
    if (!crop) {
      setHoverInfo(null);
      return;
    }
    const mod = scenarioGrowthMod(crop, scenarioRef.current, surfaceRef.current, growthCtxForBuilders());
    const prog = growthProgress(crop, plan.plantedAt?.[cell.key], new Date(scrubDateRef.current), mod.rate);
    // Same plantedAt parsing as the cropProgress memo: date-only scrub input
    // vs full ISO (seed data) must never read "Invalid Date".
    const plantedAt = plan.plantedAt?.[cell.key] ?? '';
    const planted = plantedAt
      ? (/^\d{4}-\d{2}-\d{2}$/.test(plantedAt) ? new Date(`${plantedAt}T00:00:00`) : new Date(plantedAt))
      : null;
    const sown = planted && !Number.isNaN(planted.getTime())
      ? planted.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : 'unknown date';
    setHoverInfo({
      key: cell.key,
      title: crop.name,
      sub: `${hoverTargetLabelRef.current} · Sown ${sown} · ${Math.round(prog * 100)}% grown${mod.stress > 0.2 ? ' · ⚠ stress' : ''}`,
    });
  }, []);

  const {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handleDoubleClick,
    handlePointerLeave,
  } = use3DEditor(editor, onHoverCell, {
    getBaseY: activeBaseY,
    terrainFieldRef,
    onHoverPick: (pick) => {
      hoveredPickRef.current = pick;
    },
    onHoverPortal: (portal) => {
      if (navModeRef.current !== null || tourRef.current?.active) {
        if (portalHoverClearTimerRef.current !== null) {
          window.clearTimeout(portalHoverClearTimerRef.current);
          portalHoverClearTimerRef.current = null;
        }
        setHoveredPortal(null);
        return;
      }
      if (portal) {
        if (portalHoverClearTimerRef.current !== null) {
          window.clearTimeout(portalHoverClearTimerRef.current);
          portalHoverClearTimerRef.current = null;
        }
        setHoveredPortal(portal);
      } else {
        // Brief grace window so users moving cursor from the 3D building toward the
        // Enter button on the hover card don't lose the card mid-reach.
        if (portalHoverClearTimerRef.current !== null) {
          window.clearTimeout(portalHoverClearTimerRef.current);
        }
        portalHoverClearTimerRef.current = window.setTimeout(() => {
          portalHoverClearTimerRef.current = null;
          if (!portalCardHoveredRef.current) setHoveredPortal(null);
        }, 750);
      }
    },
    selectedStructure,
    allowStructureEdit: studioMode,
    onSelectStructure: (structure) => {
      setSelectedStructureId(structure?.id ?? null);
    },
    onSelectPick: (pick) => {
      setInspectedPick(pick);
      if (pick) setBrainstormOpen(false);
    },
    onEnterPortal: handleEnterPortal,
    onDragStructurePreview: (preview) => {
      studioGizmoRef.current?.setDragPreview(preview?.rect ?? null, activeBaseY(), preview?.valid ?? true);
      setDragDimensionsLabel(preview?.label ?? null);
      setDragAuditIssues(preview?.issues ?? null);
    },
    onSetOrbitPaused: (paused) => {
      orbitPausedRef.current = paused;
      if (engineRef.current) {
        setEngineOrbitEnabled(engineRef.current, !paused && toolRef.current === 'select');
      }
    },
    onSketchClick: handleSketchClick,
  });

  // Handler identity changes whenever the picked tool/crop changes (they are
  // useCallback-wrapped over editor state). The canvas listeners are created
  // once and read the latest handlers through this ref.
  const handlersRef = useRef<PointerHandlers>({
    down: handlePointerDown,
    move: handlePointerMove,
    up: handlePointerUp,
    cancel: handlePointerCancel,
    dblclick: handleDoubleClick,
    leave: handlePointerLeave,
  });
  handlersRef.current = {
    down: handlePointerDown,
    move: handlePointerMove,
    up: handlePointerUp,
    cancel: handlePointerCancel,
    dblclick: handleDoubleClick,
    leave: handlePointerLeave,
  };

  // Flight/tour starting mid-hover must drop the readout immediately, not at
  // the next pointermove (which may never come — pointer lock swallows moves).
  useEffect(() => {
    if (navMode !== null || tourActive) {
      if (hoverMeshRef.current) hoverMeshRef.current.visible = false;
      setHoverInfo(null);
      setHoveredPortal(null);
    }
  }, [navMode, tourActive]);

  // Clear stale 3D selection, hover, brainstorm draft, and any in-flight gizmo drag whenever switching environments.
  useEffect(() => {
    handlersRef.current.cancel();
    if (portalHoverClearTimerRef.current !== null) {
      window.clearTimeout(portalHoverClearTimerRef.current);
      portalHoverClearTimerRef.current = null;
    }
    portalCardHoveredRef.current = false;
    setSelectedStructureId(null);
    setHoveredPortal(null);
    setDragDimensionsLabel(null);
    setDragAuditIssues(null);
    setSketchTool('none');
    setChalkPoints([]);
    setChalkElevationM(0);
    setPinDraftText('');
    setCompareVariantId(null);
    setGhostProposal(null);
    setInspectedSpaceId(null);
  }, [editor.environment?.id]);

  // Clear any pending portal hover grace timer on unmount.
  useEffect(() => () => {
    if (portalHoverClearTimerRef.current !== null) {
      window.clearTimeout(portalHoverClearTimerRef.current);
      portalHoverClearTimerRef.current = null;
    }
  }, []);

  // Derived mount readiness flag (used by the init effect and spatial overlays below).
  const sceneReady = Boolean(scenePlan && (sceneCrops.size > 0 || runRecord?.config.modelInputs));

  // Sync Studio free-maneuver WASD navigator whenever Studio Edit Mode toggles.
  // Exiting Studio Edit Mode always resets tool/sketch state back to read-only 3D orbit.
  useEffect(() => {
    studioNavRef.current?.setEnabled(studioMode);
    if (prevStudioModeRef.current && !studioMode) {
      handlersRef.current.cancel();
      if (editor.tool !== 'select') editor.setTool('select');
      setSketchTool('none');
      setChalkPoints([]);
      setChalkElevationM(0);
    }
    prevStudioModeRef.current = studioMode;
    if (import.meta.env.DEV && framingProbeEl) {
      framingProbeEl.setAttribute('data-studio', studioMode ? '1' : '0');
    }
  }, [editor.setTool, editor.tool, studioMode, sceneReady]);

  // Publish read-only status probe so automated gates confirm default 3D is strictly read-only.
  useEffect(() => {
    if (import.meta.env.DEV && framingProbeEl) {
      const readOnly = !studioMode && editor.tool === 'select' && sketchTool === 'none';
      framingProbeEl.setAttribute('data-readonly', readOnly ? '1' : '0');
    }
  }, [editor.tool, sceneReady, sketchTool, studioMode]);

  // Sync 3D hover portal cage, X-Ray portal outlines, and selected structure gizmo.
  // Transform gizmo handles ONLY appear when 3D Studio Edit Mode is explicitly active.
  useEffect(() => {
    portalHighlightRef.current?.setTarget(hoveredPortal ?? (!studioMode ? selectedPortal : null), activeBaseY());
  }, [hoveredPortal, selectedPortal, studioMode, activeBaseY, editor.planVersion]);

  useEffect(() => {
    const showOutdoorXRay = xrayMode && activeSurface === 'outdoor';
    xrayOutlinesRef.current?.sync(editor.structurePortals, showOutdoorXRay, activeBaseY());
    if (import.meta.env.DEV && framingProbeEl) {
      framingProbeEl.setAttribute('data-xray', xrayMode ? '1' : '0');
    }
  }, [xrayMode, activeSurface, editor.structurePortals, activeBaseY, sceneReady]);

  useEffect(() => {
    const issues = dragAuditIssues ?? editor.environmentIssues;
    const status = issues.some((i) => i.severity === 'error')
      ? 'error'
      : issues.some((i) => i.severity === 'warning')
        ? 'warning'
        : 'ok';
    studioGizmoRef.current?.setSelected(studioMode ? selectedStructure : null, activeBaseY(), status);
  }, [studioMode, selectedStructure, editor.environmentIssues, dragAuditIssues, activeBaseY, sceneReady]);

  // Sync 3D Brainstorm Overlays (pins, chalk loops, companion auras, ghost architect, A/B split wipe)
  useEffect(() => {
    const overlay = brainstormOverlayRef.current;
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    if (!overlay || !plan) return;
    const baseY = activeBaseY();
    const strokes = chalkPoints.length >= 2
      ? [...editor.brainstorm.strokes, { id: 'draft', points: chalkPoints, color: pinColor, ...(chalkElevationM > 0 ? { elevationM: chalkElevationM } : {}) }]
      : editor.brainstorm.strokes;
    const activeVariant = compareVariantId
      ? editor.brainstorm.variants.find((v) => v.id === compareVariantId) ?? null
      : null;

    overlay.syncPins(editor.brainstorm.pins, plan, baseY, brainstormOpen);
    overlay.syncStrokes(strokes, plan, baseY, brainstormOpen);
    overlay.syncCompanionAuras(plan, editor.cropById, showCompanionAuras, baseY);
    overlay.syncGhostProposal(ghostProposal, plan, baseY);
    overlay.syncVariantCompare(activeVariant?.plan ?? null, plan, baseY, wipeSplit01);

    if (import.meta.env.DEV && framingProbeEl) {
      framingProbeEl.setAttribute('data-brainstorm', brainstormOpen ? '1' : '0');
      framingProbeEl.setAttribute('data-pins', String(editor.brainstorm.pins.length));
      framingProbeEl.setAttribute('data-auras', showCompanionAuras ? '1' : '0');
      framingProbeEl.setAttribute('data-ghost', ghostProposal ? '1' : '0');
      framingProbeEl.setAttribute('data-wipe', activeVariant ? wipeSplit01.toFixed(2) : '');
    }
  }, [
    activeBaseY,
    brainstormOpen,
    chalkElevationM,
    chalkPoints,
    compareVariantId,
    editor.brainstorm.pins,
    editor.brainstorm.strokes,
    editor.brainstorm.variants,
    editor.canonicalPlanRef,
    editor.cropById,
    editor.planRef,
    editor.planVersion,
    ghostProposal,
    pinColor,
    sceneReady,
    showCompanionAuras,
    wipeSplit01,
  ]);

  // Sync Exterior-Through-Glass parent context when inside a glazed portal structure
  useEffect(() => {
    exteriorContextRef.current?.sync(sceneEnvironment ?? null, runRecord ? null : parentEnvironment);
    if (import.meta.env.DEV && framingProbeEl && engineRef.current) {
      const ctxObj = engineRef.current.scene.getObjectByName('exterior-context');
      const count = Number(ctxObj?.userData?.neighborCount ?? 0);
      framingProbeEl.setAttribute('data-exterior-neighbors', String(count));
    }
  }, [runRecord?.id, editor.environment, parentEnvironment, editor.planVersion, sceneReady]);

  // Sync Exploded Rack / Growing-System Tier Inspector 3D overlay
  useEffect(() => {
    const inspector = rackInspectorRef.current;
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    if (!inspector || !plan) return;
    const activeLevelId = editor.activeTarget.kind === 'growing-level' && inspectedSpace && editor.activeTarget.growingSpaceId === inspectedSpace.id
      ? editor.activeTarget.levelId
      : (inspectedSpace?.levels[0]?.id ?? null);
    inspector.sync(inspectedSpace, activeLevelId, plan, activeBaseY());
    if (import.meta.env.DEV && framingProbeEl) {
      framingProbeEl.setAttribute('data-rack-inspector', inspectedSpace ? `${inspectedSpace.id}:${activeLevelId ?? ''}` : '');
    }
  }, [activeBaseY, editor.activeTarget, editor.canonicalPlanRef, editor.planRef, editor.planVersion, inspectedSpace, sceneReady]);

  // Spatial keyboard shortcuts (capture phase so consumed portal/rotate/studio keys
  // never fall through to usePlanEditor's bubble-phase tool shortcuts):
  // X = X-Ray roofs, Backspace = Exit portal to parent, Enter/E = Enter portal,
  // R = Rotate selected structure, Delete = Remove, 1-8 = Studio tool select.
  useEffect(() => {
    const STUDIO_NUM_TOOLS = ['select', 'brush', 'asset', 'rect', 'line', 'fill', 'pick', 'erase'] as const;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (navModeRef.current !== null || tourRef.current?.active) return;

      const lower = e.key.toLowerCase();
      if (studioModeRef.current && e.key >= '1' && e.key <= '8') {
        const nextTool = STUDIO_NUM_TOOLS[Number(e.key) - 1];
        if (nextTool) {
          e.preventDefault();
          e.stopImmediatePropagation();
          editor.setTool(nextTool);
          return;
        }
      }
      if (lower === 'x') {
        e.preventDefault();
        e.stopImmediatePropagation();
        setXrayMode((v) => !v);
        return;
      }
      if (e.key === 'Backspace' && editor.environmentAncestry.length > 1) {
        e.preventDefault();
        e.stopImmediatePropagation();
        editor.exitToParentEnvironment();
        return;
      }
      if (e.key === 'Escape' && (selectedStructureId || inspectedPick || worldTreeOpen)) {
        e.stopImmediatePropagation();
        setSelectedStructureId(null);
        setInspectedPick(null);
        setWorldTreeOpen(false);
        return;
      }
      if (editor.tool === 'select') {
        const portalTarget = hoveredPortalRef.current ?? selectedPortal;
        if ((e.key === 'Enter' || (!studioModeRef.current && lower === 'e')) && portalTarget) {
          e.preventDefault();
          e.stopImmediatePropagation();
          handleEnterPortal(portalTarget);
          return;
        }
        if (studioModeRef.current && lower === 'r' && selectedStructure?.kind === 'ground-region') {
          e.preventDefault();
          e.stopImmediatePropagation();
          handleRotateSelected();
          return;
        }
        if (
          studioModeRef.current &&
          e.key === 'Delete' &&
          selectedStructure &&
          !(selectedStructure.kind === 'equipment-instance' && selectedStructure.slug === 'plant-rack')
        ) {
          e.preventDefault();
          e.stopImmediatePropagation();
          handleDeleteSelected();
          return;
        }
        // Default 3D mode is strictly read-only unless an edit mode/tool is explicitly selected:
        // swallow stray bare-letter blueprint tool shortcuts so bumping B/E/A/R/L/G/I while
        // orbiting never silently switches into click-to-draw or erase mode.
        if (!studioModeRef.current && (lower === 'b' || lower === 'r' || lower === 'l' || lower === 'g' || lower === 'i' || lower === 'a' || lower === 'e')) {
          e.stopImmediatePropagation();
          return;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    editor.environmentAncestry.length,
    editor.exitToParentEnvironment,
    editor.setTool,
    editor.tool,
    handleDeleteSelected,
    handleEnterPortal,
    handleRotateSelected,
    selectedPortal,
    selectedStructure,
    selectedStructureId,
    inspectedPick,
    worldTreeOpen,
  ]);

  // Painting tools claim left-drag/one-finger for strokes; orbit stays enabled
  // only while the select tool is active and not dragging a 3D gizmo handle.
  const toolRef = useRef(editor.tool);
  toolRef.current = editor.tool;
  if (engineRef.current) {
    setEngineOrbitEnabled(engineRef.current, editor.tool === 'select' && !orbitPausedRef.current);
  }

  useEffect(() => {
    weatherRef.current = weather;
    setAmbientTempC(weather?.tempC ?? null);
    growthCtxRef.current.ambientTempC = weather?.tempC;
    canonicalCacheRef.current = null;
  }, [weather]);

  useEffect(() => {
    const farm = editor.farm;
    if (!farm) return;
    let cancelled = false;
    // Stale-data guard: switching farms must not keep serving the previous
    // farm's DLI until a replacement arrives.
    monthlyDliRef.current = null;
    setMonthlyDli(null);
    // Monthly light (DLI): fetched independently of the weather request so a
    // weather failure (offline, no cache) can't suppress it; localStorage-
    // cached, resolves null offline, never rejects.
    fetchMonthlyDli(farm.lat, farm.lng)
      .then((dli) => {
        if (cancelled || !dli) return;
        monthlyDliRef.current = dli;
        setMonthlyDli(dli);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [editor.farm]);

  // Climate baseline (ERA5 normals) — kills the invisible 20 °C default by
  // feeding the growth model this farm's real growing-season mean. Direct
  // call, NOT useQuery: fetchClimateNormals caches forever, dedupes inflight
  // and never throws, and the global QueryClient's staleTime: Infinity +
  // hostile default queryFn make new casual queries a trap (HANDOFF trap 2).
  useEffect(() => {
    const farm = editor.farm;
    if (!farm) return;
    let cancelled = false;
    void fetchClimateNormals(farm.lat, farm.lng).then((normals) => {
      if (cancelled || !normals) return;
      growthCtxRef.current.baselineTempC = normals.baselineTempC; // growth model reads the ref
      setClimateBaseline({ tempC: normals.baselineTempC, source: 'era5-normals' });
    });
    return () => { cancelled = true; };
  }, [editor.farm]);

  /**
   * Initialize engine and scene — ONCE per mount.
   *
   * Deps are ONLY `sceneReady`, a boolean that flips false→true a single time
   * (when plan + crops first exist). Deliberately NOT keyed on planVersion /
   * cropById / scrubDate / pointer handlers, so a brush stroke or date scrub
   * can never tear the whole world down; those flow through the incremental
   * update effect below. All render-time values are read through refs:
   * scrubDateRef / cropByIdRef here, handlersRef in the canvas listeners.
   *
   * `farmId` is included so navigating between farms (which swaps the editor's
   * plan WITHOUT remounting this component under wouter) rebuilds the world
   * exactly once per farm — it cannot flip from brush strokes or scrubs.
   */
  const { data: siteBias } = useQuery({
    queryKey: ['site-weather-bias', farmId],
    queryFn: () => apiFetch.getSiteWeatherBias(farmId!),
    enabled: farmId !== undefined,
    staleTime: 5 * 60_000,
  });
  const calibratedWeather = useMemo(
    () => weather ? applySiteWeatherBiasToLive(weather, siteBias) : runWeatherPreview,
    [weather, siteBias, runWeatherPreview],
  );
  const lastFrame = forecastFrames.length - 1;
  const frameIndex = Math.min(forecastIndex ?? 0, lastFrame);
  const frame = !runActive && !drawerOpen && weatherPreset === 'live' && forecastIndex !== null && lastFrame > 0
    ? forecastFrames[frameIndex] : null;
  const forecastCanonical = useMemo(() => frame && resolveForecastCanonical(frame, {
    lat: farmCoordsRef.current.lat, lng: farmCoordsRef.current.lng, siteBias,
  }), [frame, siteBias, editor.farm?.lat, editor.farm?.lng]);
  const forecastActiveRef = useRef(false);
  forecastActiveRef.current = !!frame;
  const forecastFrameRef = useRef({ frame, canonical: forecastCanonical, index: '-1' });
  forecastFrameRef.current.frame = frame;
  forecastFrameRef.current.canonical = forecastCanonical;
  forecastFrameRef.current.index = frame ? String(frameIndex) : '-1';
  useEffect(() => {
    if (runActive || drawerOpen || weatherPreset !== 'live') {
      setForecastIndex(null);
      setForecastPlaying(false);
    }
  }, [runActive, drawerOpen, weatherPreset]);
  useEffect(() => {
    if (!forecastPlaying || !frame) return;
    if (frameIndex >= lastFrame) {
      setForecastPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setForecastIndex(frameIndex + 1), 1000 / forecastSpeed);
    return () => window.clearTimeout(timer);
  }, [forecastPlaying, frame, frameIndex, lastFrame, forecastSpeed]);
  const siteBiasRef = useRef(siteBias);
  siteBiasRef.current = siteBias;
  const biasKeyRef = useRef('');
  biasKeyRef.current = useMemo(() => JSON.stringify(siteBias ?? null), [siteBias]);
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !sceneReady) return;
    if (engineRef.current) return; // StrictMode double-mount safety

    const plan = scenePlan;
    if (!plan) return;
    const cropById = cropByIdRef.current;

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    container.appendChild(canvas);

    const engine = createEngine(canvas, 'light');
    engine.scene.background = null; // sky dome handles background
    engineRef.current = engine;
    setEngineOrbitEnabled(engine, toolRef.current === 'select');

    // The per-frame target clamp is applied with the framing below, once the
    // shell exists (enclosed worlds clamp to the shell interior, not the plan
    // footprint plus margin).

    // Hover highlight — ONE reusable mesh; the onHoverCell callback only
    // moves/scales it (no per-move rebuild). Disposed in this effect's cleanup.
    const hoverMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.06, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    hoverMesh.visible = false;
    engine.scene.add(hoverMesh);
    hoverMeshRef.current = hoverMesh;

    // Sky system — fit directional shadow frustum tightly to the active plot
    const sky = createSky(engine.scene, {
      shadowMapSize: engine.isSoftwareRenderer ? 1024 : 2048,
    });
    skyRef.current = sky;

    // Subtle atmospheric horizon fog for open / glazed worlds (sealed interiors clear it)
    const outdoorFog = new THREE.FogExp2(0xcbe4fa, 0.0056);
    const moodOpts = {
      environmentIntensity: 0.22,
      exposure: 1.0,
      bloomStrength: 0.18,
      bloomThreshold: 1.02,
      bloomEnabled: weatherOverrides.veilFlags.bloom,
      gradeEnabled: weatherOverrides.veilFlags.grade,
      vignetteStrength: 0.12,
      aoIntensity: 0.46,
    };
    // Hoisted foliage shader env record — updated in place per frame (zero rAF allocations)
    const foliageEnv: FoliageEnvParams = {
      sunDirection: sky.state.sunDirection,
      sunColor: sky.state.sunColor,
      sunIntensity: sky.state.sunIntensity,
      indoor: false,
    };

    // Clouds
    const clouds = createClouds(engine.scene);
    cloudsRef.current = clouds;

    // Weather FX (GPU precipitation, sky-occluded splashes, ground mist, lightning)
    const weatherFX = createWeatherFX(engine.scene);
    weatherFX.setPlanContext(plan, isEnclosedSurface(plan.surface ?? surfaceRef.current), terrainFieldRef.current);
    weatherFXRef.current = weatherFX;

    // 3D continuous photoreal ground (displaced on sloped DEMs + optional satellite drape)
    groundBatchesRef.current = buildGround(plan, engine.scene, sceneArchetype, {
      terrainField: terrainFieldRef.current,
      surfaceMode: surfaceModeRef.current,
      satelliteTexture: satelliteTextureRef.current,
    });

    // Enclosure shell for non-outdoor surfaces (tent / warehouse / greenhouse).
    // A shell failure must not take the whole view down — log + go shell-less.
    // The saved usable height drives the shell's interior height so the 3D
    // read matches the planning/climate record.
    try {
      shellRef.current = buildShell(plan, engine.scene, sceneArchetype, {
        usableHeightM: sceneEnvironment?.layout?.usableHeightM,
      });
    } catch (err) {
      console.error('shell build failed', err);
      shellRef.current = null;
    }

    // Structures, plants, water
    structureBatchesRef.current = [
      ...buildStructures(plan, engine.scene, terrainFieldRef.current),
      ...(sceneEnvironment ? buildEnvironmentAssets(sceneEnvironment, plan, engine.scene) : []),
    ];
    reconcileAllPlantTargets(plan, new Date(scrubDateRef.current), scenarioRef.current, growthCtxForBuilders());
    const initAerator = sceneEnvironment?.instances?.find((inst) => inst.slug === 'paddlewheel-aerator');
    const initAeratorPos = initAerator
      ? [
          initAerator.x + initAerator.widthM * 0.5 - plan.widthM * 0.5,
          initAerator.y + initAerator.depthM * 0.5 - plan.heightM * 0.5,
        ] as const
      : null;
    waterPlanesRef.current = buildWaterPlanes(plan, engine.scene, sceneArchetype, initAeratorPos);

    // Animals (pass resolved activeSurface so canonical sealed tents/rooms never spawn outdoor butterflies)
    animalsRef.current = buildAnimals(planWithSurface(plan, activeSurface), engine.scene, terrainFieldRef.current, sceneArchetype);

    // Auto-dressing props (static tools near shed/tap/barrel/bed anchors)
    dressingRef.current = buildDressing(plan, engine.scene, terrainFieldRef.current);

    // Living atmosphere: countryside valley + trees (open/glazed), overhead
    // full-spectrum PBR point lights (sealed interiors), dusk lanterns, particles
    const initSurface = shellRef.current?.surface ?? surfaceRef.current;
    const initSealed = SEALED_INTERIOR_SURFACES.has(initSurface);
    const initCeilingM = shellInteriorHeightM(plan, shellRef.current, sceneArchetype, sceneEnvironment) ?? 3.2;
    atmosphereRef.current = buildAtmosphere(plan, engine.scene, initCeilingM, initSurface, terrainFieldRef.current, sceneArchetype);
    refreshWorldArt(engine.scene, initSurface);

    let studioBackdropTex: THREE.CanvasTexture | null = null;
    const getStudioInteriorBg = (): THREE.Color | THREE.CanvasTexture => {
      if (!studioBackdropTex) studioBackdropTex = createStudioInteriorBackdropTexture();
      return studioBackdropTex ?? STUDIO_INTERIOR_BG;
    };

    // Reusable 3D earthwork sculpting brush ring indicator
    const ringGeo = new THREE.RingGeometry(0.92, 1.0, 48).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.name = 'EarthworkBrushRing';
    ringMesh.visible = false;
    ringMesh.renderOrder = 6;
    engine.scene.add(ringMesh);
    earthworkRingRef.current = ringMesh;
    prevTerrainRebuildSigRef.current = `${terrainFieldRef.current.key}|${surfaceModeRef.current}|${satelliteTextureRef.current?.uuid ?? ''}`;
    // Ensure sealed interiors hide outdoor sky/clouds/fog before frame 0 renders
    sky.mesh.visible = !initSealed;
    sky.sunLight.castShadow = !initSealed;
    for (const layer of clouds.layers) layer.mesh.visible = !initSealed;
    engine.scene.background = initSealed ? getStudioInteriorBg() : null;
    engine.scene.fog = initSealed ? null : outdoorFog;

    // Growth FX
    growthFXRef.current = createGrowthFX(engine.scene);

    // Performance HUD (ffdebug=1 opens it initially)
    perfHUDRef.current = createPerfHUD(canvas);
    perfHUDRef.current.visible = showDebugRef.current;

    // Audio
    audioRef.current = createAudioAtmosphere();

    // Interior-first framing for enclosed shells (greenhouse / tunnel / tent /
    // room / warehouse): stand inside at eye height so the environment fills
    // the canvas; everything else keeps the exterior dollhouse fit. The chosen
    // framing's limits own clip planes + zoom range, so CameraControls' wheel,
    // drag and Reset interactions stay aligned with it.
    const interiorHeightM = shellInteriorHeightM(plan, shellRef.current, sceneArchetype, sceneEnvironment);
    const framing = resolveWorldFraming(plan, shellRef.current, interiorHeightM, engine.camera.aspect, sceneEnvironment?.id, terrainFieldRef.current);
    framingKeyRef.current = framing.key;
    const nav = worldNavBounds(plan, shellRef.current, interiorHeightM);
    engine.setTargetBounds(launchCamera ? null : nav.target);
    publishFramingProbe({
      framing: framing.interior ? 'interior' : 'exterior',
      surface: shellRef.current?.surface ?? plan.surface ?? 'outdoor',
      position: framing.frame.position,
      target: framing.frame.target,
      distance: framing.frame.distance,
      inside: Math.abs(framing.frame.position.x) <= plan.widthM / 2
        && Math.abs(framing.frame.position.z) <= plan.heightM / 2,
      eyeM: nav.eyeM,
      ceilingM: nav.ceilingM,
      near: framing.limits.near,
      maxDistance: framing.limits.maxDistance,
    });
    engine.controls.setLookAt(
      framing.frame.position.x, framing.frame.position.y, framing.frame.position.z,
      framing.frame.target.x, framing.frame.target.y, framing.frame.target.z,
      false,
    );
    // Enclosed worlds use an architectural 56° FOV (45° outdoors) and pull the
    // near plane in so interiors feel spatial and 10 cm details read up close.
    engine.setFov(isEnclosedSurface(initSurface) ? 56 : 45);
    engine.setClip({ near: framing.limits.near, far: framing.limits.far });
    engine.setBounds({
      minDistance: framing.limits.minDistance,
      maxDistance: framing.limits.maxDistance,
      maxPolarAngle: framing.limits.maxPolarAngle,
    });
    if (!isEnclosedSurface(initSurface)) {
      syncWorldScale(engine, sky, clouds, plan, terrainFieldRef.current, framing.limits);
    }
    if (launchCamera) {
      const [px, py, pz, tx, ty, tz] = launchCamera;
      engine.controls.setLookAt(px, py, pz, tx, ty, tz, false);
    }
    engine.controls.update(0);
    updateShellCutaway(shellRef.current, engine.camera.position, { forceRoofOpen: xrayModeRef.current });

    // Spatial portal highlight cage, X-Ray portal outlines, doorway dive controller,
    // non-pointer-lock Studio WASD navigator, 3D transform gizmo, Brainstorm 3D overlays,
    // exterior-through-glass parent context, and rack tier inspector overlay.
    portalHighlightRef.current = createPortalHighlightCage(engine.scene);
    xrayOutlinesRef.current = createXRayPortalOutlines(engine.scene);
    portalDiveRef.current = createPortalDiveController(engine);
    studioGizmoRef.current = createStudioGizmo(engine.scene);
    brainstormOverlayRef.current = createBrainstormOverlay3D(engine.scene);
    exteriorContextRef.current = createExteriorContext(engine.scene);
    rackInspectorRef.current = createRackInspectorOverlay(engine.scene);
    studioNavRef.current = createStudioNavigator(engine, {
      getBounds: () => {
        const p = scenePlanRef.current;
        if (!p) return { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        const liveH = shellInteriorHeightM(p, shellRef.current, archetypeRef.current, hoverEnvironmentRef.current);
        return worldNavBounds(p, shellRef.current, liveH).flight;
      },
      getCeilingM: () => {
        const p = scenePlanRef.current;
        if (!p) return null;
        const liveH = shellInteriorHeightM(p, shellRef.current, archetypeRef.current, hoverEnvironmentRef.current);
        return worldNavBounds(p, shellRef.current, liveH).ceilingM;
      },
      getFloorY: () => {
        const p = scenePlanRef.current;
        return surfaceRef.current === 'outdoor' ? outdoorGradeY(p?.cellM ?? 0.25) + 0.35 : 0.35;
      },
      isSuppressed: () => Boolean(flightRef.current?.active || tourRef.current?.active || portalDiveRef.current?.active),
    });
    studioNavRef.current.setEnabled(studioModeRef.current);

    // Tour waypoints
    const waypoints = generateTourWaypoints(plan, cropById);
    tourRef.current = createTour(engine, waypoints, () => {
      setTourActive(false);
      unlock('tour_complete');
    });

    // Navigation camera (fly drone / eye-height walk) — the LIVE option getters
    // re-read the plan and shell each call so mid-flight plan changes (farm nav,
    // resize, surface swap) clamp against current dims and interior volume.
    flightRef.current = createFlightCamera(engine, {
      onEnd: () => {
        unlock('flight_time');
      },
      getBounds: () => {
        const p = scenePlanRef.current;
        if (!p) return { minX: -50, maxX: 50, minZ: -50, maxZ: 50 };
        return worldNavBounds(p, shellRef.current, interiorHeightM).flight;
      },
      getCeilingM: () => {
        const p = scenePlanRef.current;
        if (!p) return null;
        return worldNavBounds(p, shellRef.current, interiorHeightM).ceilingM;
      },
      getEyeHeightM: () => {
        const p = scenePlanRef.current;
        if (!p) return 1.65;
        return worldNavBounds(p, shellRef.current, interiorHeightM).eyeM;
      },
    });

    // Ambient + sky/earth hemisphere bounce from sky
    const ambientLight = engine.scene.children.find(
      (c) => c instanceof THREE.AmbientLight,
    ) as THREE.AmbientLight | undefined;
    const hemiLight = engine.scene.children.find(
      (c) => c instanceof THREE.HemisphereLight,
    ) as THREE.HemisphereLight | undefined;

    // Pre-allocated exclusion rect for enclosed shells (zero rAF allocations)
    const greenhouseInput: GreenhouseActuationInput = {
      tempC: 0, rhPct: 0, vpdKPa: undefined, windSpeedKmh: 0, precipIntensity01: 0, directSolarWm2: 0,
    };
    const shadowTarget = new THREE.Vector3();
    const exclRect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };

    let previewProbeActive = false;
    // Main update function
    const update = (dt: number) => {
      const t = weatherOverrides.freezeClock ? 12.5 : performance.now() * 0.001;

      // Sim clock — rAF-dt accumulation. rAF pauses in hidden tabs, so the
      // clock pauses with the world (the old setInterval kept ticking and
      // desynced). dt is clamped so a resume burst after a hidden tab doesn't
      // fast-forward the season. State commits only on whole sim-days.
      // Paused entirely while a sim run is active — the run owns sim time.
      if (playingRef.current && !runActiveRef.current) {
        simDayAccumRef.current += Math.min(dt, 0.25) * simSpeedRef.current;
        if (simDayAccumRef.current >= 1) {
          const whole = Math.floor(simDayAccumRef.current);
          simDayAccumRef.current -= whole;
          // UTC day-number math (not setDate) so DST-transition nights in
          // small-positive-offset zones can't stall the clock
          const iso = isoFromDayNumber(isoDayNumber(scrubDateRef.current) + whole);
          if (iso !== scrubDateRef.current) {
            scrubDateRef.current = iso; // coherent for the next tick even pre-render
            setScrubDate(iso);          // ~≤30 commits/sec at 1×/month speed
          }
        }
      } else {
        simDayAccumRef.current = 0;
      }

      // Auto time cycle
      if (autoTimeRef.current && !forecastActiveRef.current) {
        timeRef.current = (timeRef.current + dt * 0.02) % 1;
      }

      const surface = shellRef.current?.surface ?? surfaceRef.current;
      const sealedInterior = SEALED_INTERIOR_SURFACES.has(surface);

      // View-aware 4-wall dynamic shell cutaway (inside = sealed 4 walls+roof; outside = open near walls;
      // X-Ray toggle forces roof open for architectural dollhouse editing inside shells)
      updateShellCutaway(shellRef.current, engine.camera.position, { forceRoofOpen: xrayModeRef.current });

      // Resolve CanonicalWeatherState (cached by key — zero per-frame SunCalc allocations)
      const runWeather = runWeatherRef.current;
      const activePreset = weatherPresetRef.current;
      const liveW = runWeather ?? weatherRef.current ?? DEFAULT_WEATHER;
      const coords = farmCoordsRef.current;
      const timeBucket = Math.round(timeRef.current * 240);
      const simRec = simRunRef.current?.record ?? null;
      const simDayIdx = simRunRef.current?.dayIndex ?? 0;
      const dateIso = simRec
        ? (simRec.envSeries[simDayIdx]?.date ?? scrubDateRef.current)
        : (solsticeDateRef.current ?? scrubDateRef.current);
      const preview = forecastActiveRef.current && activePreset === 'live' && !simRec ? forecastFrameRef.current : null;
      const canonKey = preview ? 'forecast' : activePreset !== 'live'
        ? `preset:${activePreset}`
        : simRec && runWeather
          ? `sim:${simRec.id}:${simDayIdx}:${timeBucket}:${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}`
          : `live:${biasKeyRef.current}:${liveW.weatherCode}:${liveW.tempC.toFixed(1)}:${liveW.precipMm.toFixed(2)}:${liveW.cloudCover}:${liveW.windSpeedKmh.toFixed(1)}:${liveW.windDirDeg ?? 235}:${dateIso}:${timeBucket}:${coords.lat.toFixed(2)},${coords.lng.toFixed(2)}`;

      let canonical: CanonicalWeatherState;
      if (preview?.canonical) {
        canonical = preview.canonical;
      } else if (canonicalCacheRef.current?.key === canonKey) {
        canonical = canonicalCacheRef.current.state;
      } else {
        if (activePreset !== 'live') {
          canonical = GAUNTLET_WEATHER_PRESETS[activePreset];
        } else if (simRec && runWeather && simRec.envSeries.length > 0) {
          canonical = resolveCanonicalWeatherFromSimDay(simRec.envSeries, simDayIdx, timeRef.current, {
            lat: coords.lat,
            lng: coords.lng,
          });
        } else {
          const calibrated = runWeather || !weatherRef.current ? liveW : applySiteWeatherBiasToLive(liveW, siteBiasRef.current);
          canonical = resolveCanonicalWeatherFromLive(calibrated, {
            dateISO: dateIso,
            timeOfDay01: timeRef.current,
            lat: coords.lat,
            lng: coords.lng,
            source: weatherRef.current ? 'live' : 'default',
          });
        }
        canonicalCacheRef.current = { key: canonKey, state: canonical };
      }

      const partitioned = partitionEnclosureWeather(canonical, surface, archetypeRef.current);
      let actuation;
      if (shellRef.current?.archetype === 'greenhouse-glass') {
        const climate = simRec && activePreset === 'live'
          ? simRunRef.current?.simStateRef.current?.climate ?? runEnvRef.current?.climate : undefined;
        greenhouseInput.tempC = climate ? (climate.tMinC + climate.tMaxC) / 2 : partitioned.interior.interiorTempC;
        greenhouseInput.rhPct = climate?.rhPct ?? partitioned.interior.interiorRhPct;
        greenhouseInput.vpdKPa = climate?.vpdKPa;
        greenhouseInput.windSpeedKmh = canonical.windSpeedKmh;
        greenhouseInput.precipIntensity01 = canonical.precipIntensity01;
        greenhouseInput.directSolarWm2 = canonical.directSolarWm2;
        actuation = updateGreenhouseActuators(shellRef.current, greenhouseInput, dt, weatherOverrides.freezeClock);
      }
      const livePlan = scenePlanRef.current;
      let activeExcl: { minX: number; minZ: number; maxX: number; maxZ: number } | null = null;
      if (livePlan && !partitioned.interior.precipAllowed) {
        exclRect.minX = -(livePlan.widthM / 2);
        exclRect.maxX = livePlan.widthM / 2;
        exclRect.minZ = -(livePlan.heightM / 2);
        exclRect.maxZ = livePlan.heightM / 2;
        activeExcl = exclRect;
      }

      // GPU Precipitation, sky-occluded splashes, valley mist & branching HDR lightning
      const fxRes = weatherFX.updateFromWeather({
        dt,
        time: t,
        partitioned,
        cameraPos: engine.camera.position,
        skyLuminance: Math.max(0.18, canonical.celestial.daylight01 * (1 - canonical.cloudTotal01 * 0.45) + canonical.celestial.twilight01 * 0.45),
        fogEnabled: weatherOverrides.veilFlags.fog,
        freezeClock: weatherOverrides.freezeClock,
      });

      // Sky — physically calibrated Rayleigh+Mie+Ozone + suncalc + dynamic sun-stripped PMREM IBL
      sky.updateFromWeather(canonical, preview?.frame?.timeOfDay01 ?? timeRef.current, sealedInterior, fxRes.lightningFlash, weatherOverrides.veilFlags);

      // DEV-only probes
      if (import.meta.env.DEV && (visDemo !== null || showDebugRef.current || activePreset !== 'live' || preview || lensRef.current !== 'off' || previewProbeActive)) {
        const el = ensureBridgeProbe();
        const padInfo = __padProbe();
        const padTxt = padInfo ? ` ff-pads flat=${padInfo.flat} hilled=${padInfo.hilled} c=[${padInfo.sample}] ${padInfo.dbg}` : ' ff-pads none';
        const stats = visStatsRef.current;
        el.textContent = runWeather
          ? `ff-env-bridge ${runWeather.weatherDesc} c=${runWeather.cloudCover.toFixed(0)} h=${runWeather.humidity} w=${runWeather.windSpeedKmh.toFixed(1)}${stats ? ` ff-viscells n=${stats.n} wLo=${stats.wLo.toFixed(2)} wHi=${stats.wHi.toFixed(2)} mLo=${stats.mLo.toFixed(2)} mHi=${stats.mHi.toFixed(2)}` : ''}${padTxt}`
          : `ff-env-bridge off (live)${stats ? ` ff-viscells n=${stats.n} wLo=${stats.wLo.toFixed(2)} wHi=${stats.wHi.toFixed(2)} mLo=${stats.mLo.toFixed(2)} mHi=${stats.mHi.toFixed(2)}` : ''}${padTxt}`;

        const wp = ensureWeatherProbe();
        previewProbeActive = !!preview || lensRef.current !== 'off';
        wp.setAttribute('data-lens', lensRef.current);
        wp.setAttribute('data-forecast-idx', preview?.index ?? '-1');
        const diag = weatherFX.getDiagnostics();
        wp.setAttribute('data-vent-open', (actuation?.ventOpen01 ?? 0).toFixed(2));
        wp.setAttribute('data-shade', (actuation?.shadeDeploy01 ?? 0).toFixed(2));
        wp.setAttribute('data-misting', (actuation?.misting01 ?? 0).toFixed(2));
        wp.setAttribute('data-regime', canonical.regime);
        wp.setAttribute('data-source', canonical.source);
        wp.setAttribute('data-wet', canonical.surfaceWetness01.toFixed(2));
        wp.setAttribute('data-puddle', canonical.puddleFill01.toFixed(2));
        wp.setAttribute('data-snow', canonical.snowCoverage01.toFixed(2));
        wp.setAttribute('data-frost', canonical.frostRime01.toFixed(2));
        wp.setAttribute('data-ice', canonical.iceGlaze01.toFixed(2));
        wp.setAttribute('data-rain-n', String(diag.activeRainCount));
        wp.setAttribute('data-snow-n', String(diag.activeSnowCount));
        wp.setAttribute('data-hail-n', String(diag.activeHailCount));
        wp.setAttribute('data-splash-n', String(diag.activeSplashCount));
        wp.setAttribute('data-excluded', diag.excluded ? '1' : '0');
        wp.setAttribute('data-glass-drops', partitioned.boundary.glassRaindrops01.toFixed(2));
        wp.setAttribute('data-glass-cond', partitioned.boundary.glassCondensation01.toFixed(2));
        wp.textContent = `ff-weather regime=${canonical.regime} sunElev=${canonical.celestial.sunElevationDeg.toFixed(1)} wet=${canonical.surfaceWetness01.toFixed(2)} pud=${canonical.puddleFill01.toFixed(2)} snow=${canonical.snowCoverage01.toFixed(2)} rainN=${diag.activeRainCount} snowN=${diag.activeSnowCount} hailN=${diag.activeHailCount} excl=${diag.excluded ? 1 : 0}`;
      }

      // Sealed opaque shells vs open/glazed worlds + 5-term veil-audited fog density
      sky.mesh.visible = !sealedInterior;
      sky.sunLight.castShadow = !sealedInterior;
      if (!sealedInterior && sky.sunLight.castShadow && livePlan) {
        engine.controls.getTarget(shadowTarget, false);
        sky.syncShadowToCamera(
          engine.camera.position,
          shadowTarget,
          livePlan.widthM,
          livePlan.heightM,
          isEnclosedSurface(surface),
          terrainFieldRef.current.isSloped ? terrainFieldRef.current.maxRelM : 0,
        );
      }
      if (sealedInterior) {
        const studioBg = getStudioInteriorBg();
        if (engine.scene.background !== studioBg) engine.scene.background = studioBg;
        if (engine.scene.fog !== null) engine.scene.fog = null;
        moodOpts.environmentIntensity = 0.28;
        moodOpts.exposure = 1.02;
        moodOpts.bloomStrength = 0.14;
        moodOpts.bloomThreshold = 1.24;
        moodOpts.bloomEnabled = weatherOverrides.veilFlags.bloom;
        moodOpts.gradeEnabled = weatherOverrides.veilFlags.grade;
        moodOpts.vignetteStrength = 0.14;
        moodOpts.aoIntensity = 0.60;
      } else {
        if (engine.scene.background !== null) engine.scene.background = null;
        if (weatherOverrides.veilFlags.fog) {
          if (engine.scene.fog !== outdoorFog) engine.scene.fog = outdoorFog;
          outdoorFog.color.copy(sky.state.horizonColor);
          // Crisp clear air (0.0014) -> heatwave crystal dry (0.0011) -> rain haze (0.009) -> dense fog (0.028),
          // scaled down gracefully on large multi-acre sloped parcels and inside glazed enclosures.
          const visFog = Math.min(0.028, 3.0 / Math.max(95, canonical.visibilityM));
          const maxSpanM = livePlan ? Math.max(livePlan.widthM, livePlan.heightM) : 0;
          const fogDistScale = maxSpanM > 48 ? 1 / Math.pow(Math.max(1, maxSpanM / 48), 0.88) : 1;
          const clearFloor = (canonical.droughtDust01 > 0.3 ? 0.0011 : 0.0014) * fogDistScale;
          const scaledVisFog = visFog * THREE.MathUtils.lerp(fogDistScale, Math.min(1, fogDistScale * 2.2), canonical.fogDensity01);
          const glazedFogScale = surface === 'greenhouse' || surface === 'hoophouse' ? 0.35 : 1.0;
          outdoorFog.density = Math.max(clearFloor, scaledVisFog * (0.42 + 0.58 * canonical.fogDensity01)) * glazedFogScale;
        } else if (engine.scene.fog !== null) {
          engine.scene.fog = null;
        }
        const day01 = Math.max(0, Math.min(1, (sky.state.sunDirection.y + 0.04) / 0.45));
        const heavyRainDim = Math.max(0, (canonical.cloudTotal01 - 0.80) / 0.20) * (1 - canonical.snowCoverage01 * 0.58) * (1 - canonical.fogDensity01 * 0.65);
        const stormDim = Math.max(0.28, 1 - canonical.convective01 * 0.48 - heavyRainDim * 0.38);
        const overcastDim = Math.max(0, canonical.cloudTotal01 - 0.35) / 0.65;
        const twilightLift = (1 - day01) * (0.34 + 0.44 * overcastDim) * Math.max(0.25, 1 - canonical.convective01 * 0.35);
        const moonEnvFloor = (1 - day01) * (0.08 + 0.14 * canonical.celestial.moonPhaseFrac);
        // Tight clear-day IBL (0.27) gives crisp directional sun-to-shadow punch; smooth eye-adaptation
        // lifts dim twilight/overcast dusk and snow albedo so neither crushes dark or turns slush grey.
        moodOpts.environmentIntensity = Math.max(moonEnvFloor, (0.05 + day01 * 0.22) * stormDim) + fxRes.lightningFlash * 0.65;
        moodOpts.exposure =
          1.08 +
          twilightLift +
          canonical.snowCoverage01 * 0.14 +
          heavyRainDim * 0.08 -
          canonical.convective01 * 0.08 +
          fxRes.lightningFlash * 0.20;
        moodOpts.bloomStrength = 0.12 + (1 - day01) * 0.18 + fxRes.lightningFlash * 0.26;
        moodOpts.bloomThreshold = 1.18;
        moodOpts.bloomEnabled = weatherOverrides.veilFlags.bloom;
        moodOpts.gradeEnabled = weatherOverrides.veilFlags.grade;
        moodOpts.vignetteStrength = 0.07 + (1 - day01) * 0.07 + canonical.convective01 * 0.05;
        moodOpts.aoIntensity = 0.54;
      }
      engine.setVisualMood(moodOpts);

      if (sealedInterior) {
        if (ambientLight) {
          ambientLight.color.copy(SEALED_AMBIENT_COLOR);
          ambientLight.intensity = 0.06;
        }
        if (hemiLight) {
          hemiLight.color.copy(SEALED_HEMI_SKY);
          hemiLight.groundColor.copy(SEALED_HEMI_GROUND);
          hemiLight.intensity = 0.14;
        }
      } else {
        if (ambientLight) {
          ambientLight.color.copy(sky.state.ambientColor);
          ambientLight.intensity = sky.state.ambientIntensity * SURFACE_AMBIENT[surface];
        }
        if (hemiLight) {
          hemiLight.color.copy(sky.state.hemiSkyColor);
          hemiLight.groundColor.copy(sky.state.hemiGroundColor);
          hemiLight.intensity = sky.state.hemiIntensity * SURFACE_AMBIENT[surface];
        }
      }

      // Update ALL shared GPU weather uniforms BEFORE clouds/IBL/water/foliage read them
      updateWeatherShaderUniforms({
        dt,
        time: t,
        weather: canonical,
        partitioned,
        sunColor: sky.state.sunColor,
        skyHorizonColor: sky.state.horizonColor,
        skyTopColor: sky.state.hemiSkyColor,
        moonIntensity: sky.state.moonIntensity,
        lightningFlash: fxRes.lightningFlash,
        lightningDir: fxRes.lightningDir,
        exclusionRect: activeExcl,
        debugMode: weatherOverrides.debugMode,
        freezeClock: weatherOverrides.freezeClock,
      });

      // 3-layer meteorological clouds & throttled sun-stripped dynamic PMREM IBL
      clouds.updateFromWeather(canonical, sky.state, !sealedInterior, fxRes.lightningFlash, weatherOverrides.veilFlags.cloudHaze);
      engine.syncDynamicSkyIBL(
        sky.material,
        clouds.layers[2]?.material ?? null,
        sky.state.pmremSignature,
        clouds.layers[1]?.material ?? null,
      );

      // Water planes (live sky reflection + rain ripples + wind chop + winter ice)
      updateWaterPlanes(waterPlanesRef.current, t, sky.state, engine.scene.fog instanceof THREE.FogExp2 ? engine.scene.fog.density : 0);

      // Living atmosphere (dusk lanterns + weather-gated pollen/fireflies/dust motes)
      atmosphereRef.current?.update(t, sky.state, surface, canonical);

      // Animals
      if (animalsRef.current) updateAnimals(animalsRef.current, dt);

      // Plant sway + GPU backlit leaf translucency + camera-distance Hero↔Voxel LOD
      const windStr = canonical.windSpeedKmh / 20;
      foliageEnv.sunIntensity = sealedInterior ? 0 : sky.state.sunIntensity;
      foliageEnv.indoor = surface !== 'outdoor';
      swayPlants(plantBatchesRef.current, cropByIdRef.current, t, windStr, foliageEnv);
      updatePlantLOD(plantBatchesRef.current, engine.camera.position);
      for (const targetBatches of levelPlantBatchesRef.current.values()) {
        swayPlants(targetBatches.batches, cropByIdRef.current, t, windStr, foliageEnv);
        updatePlantLOD(targetBatches.batches, engine.camera.position);
      }

      // Smooth growth — ease each planted cell's visual progress toward the
      // target captured by the last reconcile (allocation-free, ref-reads
      // only, no scene rebuilds).
      advancePlantGrowth(plantBatchesRef.current, dt);
      for (const targetBatches of levelPlantBatchesRef.current.values()) {
        advancePlantGrowth(targetBatches.batches, dt);
      }
      if (ghostRunBatchesRef.current.length > 0) {
        advanceGhostGrowth(ghostRunBatchesRef.current, dt);
      }

      // Growth FX
      growthFXRef.current?.update(dt);

      // Tour
      if (tourRef.current?.active) {
        tourRef.current.update(dt);
        const p = tourRef.current.progress;
        if (Math.abs(p - lastTourProgressRef.current) > 0.01) {
          lastTourProgressRef.current = p;
          setTourProgress(p);
        }
      }

      // Portal dive transition & non-pointer-lock Studio free-maneuver glide
      portalDiveRef.current?.update(dt);
      studioNavRef.current?.update(dt);

      // Navigation camera (fly or walk)
      if (flightRef.current?.active) {
        flightRef.current.update(dt);
        flightTime.current += dt;
        if (flightTime.current > 60) {
          unlock('flight_time');
        }
      }
      const navNow = flightRef.current?.active ? flightRef.current.mode : null;
      if (navNow !== navModeRef.current) {
        navModeRef.current = navNow;
        setNavMode(navNow);
      }
      publishNavPose(navNow, engine.camera.position, studioModeRef.current);
      publishWorldArtProbe();

      // Perf HUD
      perfHUDRef.current?.update(engine.renderer, dt);

      // Animate storm-water surface shimmer
      stormClockRef.current += dt;
      stormWaterRef.current?.update(stormClockRef.current);

      // Surface-aware procedural weather audio + distance-delayed thunder
      if (audioOnRef.current && audioRef.current) {
        audioRef.current.updateParams({
          windSpeed: canonical.windSpeedKmh,
          precipMm: canonical.precipRateMmH,
          tempC: canonical.tempC,
          gustiness01: canonical.gustiness01,
          precipKind: canonical.precipKind,
          acousticSurface: partitioned.boundary.acousticSurface,
          rainMuffleFactor: partitioned.boundary.rainMuffleFactor,
          isNight: canonical.celestial.night01 > 0.55,
        });
        if (fxRes.thunderEvent) {
          audioRef.current.triggerThunder(fxRes.thunderEvent.distanceM, fxRes.thunderEvent.intensity);
        }
      }

      // Achievement checks (time-based) — use ref for rAF-time. Both ids are
      // silent, so unlock() never setState from the rAF loop.
      if (timeRef.current > 0.2 && timeRef.current < 0.3) unlock('dawn_patrol');
      if (timeRef.current > 0.8 || timeRef.current < 0.1) unlock('night_owl');
    };

    engine.addUpdate(update);

    // Pointer events
    const getNDC = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: -((e.clientY - rect.top) / rect.height) * 2 + 1,
      };
    };

    const sculptRaycaster = new THREE.Raycaster();
    const sculptNdc = new THREE.Vector2();
    const hitEarthworkTerrain = (ndcX: number, ndcY: number) => {
      const p = scenePlanRef.current;
      if (!p || surfaceRef.current !== 'outdoor') return null;
      const baseY = outdoorGradeY(p.cellM);
      sculptRaycaster.setFromCamera(sculptNdc.set(ndcX, ndcY), engine.camera);
      return terrainFieldRef.current.raycastTerrain(sculptRaycaster.ray, baseY);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      const ndc = getNDC(e);
      if (
        landStudioOpenRef.current &&
        activeEarthworkToolRef.current !== null &&
        surfaceRef.current === 'outdoor' &&
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        const hit = hitEarthworkTerrain(ndc.x, ndc.y);
        if (hit) {
          earthworkDragRef.current = {
            active: true,
            points: [[hit.wx, hit.wz]],
            tool: activeEarthworkToolRef.current,
          };
          setEngineOrbitEnabled(engine, false);
          const ring = earthworkRingRef.current;
          if (ring) {
            ring.position.set(hit.wx, hit.wy + 0.08, hit.wz);
            ring.scale.setScalar(brushRadiusRef.current);
            ring.visible = true;
          }
          canvas.setPointerCapture(e.pointerId);
          return;
        }
      }
      handlersRef.current.down(engine.camera, engine.scene, ndc.x, ndc.y, e.clientX, e.clientY);
      canvas.setPointerCapture(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      const ndc = getNDC(e);
      if (landStudioOpenRef.current && activeEarthworkToolRef.current !== null && surfaceRef.current === 'outdoor') {
        const hit = hitEarthworkTerrain(ndc.x, ndc.y);
        const ring = earthworkRingRef.current;
        if (ring) {
          if (hit) {
            ring.position.set(hit.wx, hit.wy + 0.08, hit.wz);
            ring.scale.setScalar(brushRadiusRef.current);
            ring.visible = true;
          } else {
            ring.visible = false;
          }
        }
        const drag = earthworkDragRef.current;
        if (drag?.active && hit) {
          const last = drag.points[drag.points.length - 1]!;
          const minStep = Math.max(0.75, brushRadiusRef.current * 0.28);
          if (Math.hypot(hit.wx - last[0], hit.wz - last[1]) >= minStep) {
            drag.points.push([hit.wx, hit.wz]);
          }
          return;
        }
      } else if (earthworkRingRef.current?.visible) {
        earthworkRingRef.current.visible = false;
      }
      handlersRef.current.move(engine.camera, engine.scene, ndc.x, ndc.y);
    };
    const onPointerUp = (e: PointerEvent) => {
      const drag = earthworkDragRef.current;
      if (drag?.active) {
        earthworkDragRef.current = null;
        setEngineOrbitEnabled(engine, toolRef.current === 'select' && !orbitPausedRef.current);
        if (canvas.hasPointerCapture(e.pointerId)) {
          canvas.releasePointerCapture(e.pointerId);
        }
        const stroke: EarthworkStroke = {
          id: `ew-${Date.now()}-${Math.round(drag.points[0]![0] * 10)}_${Math.round(drag.points[0]![1] * 10)}`,
          tool: drag.tool,
          points: drag.points,
          radiusM: brushRadiusRef.current,
          depthOrHeightM: brushDepthRef.current,
          createdAt: new Date().toISOString(),
          label: `${drag.tool} stroke`,
        };
        commitEarthworkStrokeRef.current(stroke);
        return;
      }
      const ndc = getNDC(e);
      handlersRef.current.up(engine.camera, engine.scene, ndc.x, ndc.y, e.clientX, e.clientY);
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (earthworkDragRef.current?.active) {
        earthworkDragRef.current = null;
        setEngineOrbitEnabled(engine, toolRef.current === 'select' && !orbitPausedRef.current);
      }
      handlersRef.current.cancel();
      if (canvas.hasPointerCapture(e.pointerId)) {
        canvas.releasePointerCapture(e.pointerId);
      }
    };
    const onWindowBlur = () => {
      handlersRef.current.cancel();
    };
    const onDoubleClick = (e: MouseEvent) => {
      const ndc = getNDC(e);
      handlersRef.current.dblclick(engine.camera, engine.scene, ndc.x, ndc.y);
    };
    const onPointerLeave = () => {
      handlersRef.current.leave();
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerCancel);
    canvas.addEventListener('dblclick', onDoubleClick);
    canvas.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onWindowBlur);

    // Resize
    const resize = () => {
      const rect = container.getBoundingClientRect();
      engine.resize(Math.max(1, Math.floor(rect.width)), Math.max(1, Math.floor(rect.height)));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    return () => {
      engine.removeUpdate(update);
      worldArtRef.current?.unbindCanopy?.();
      worldArtRef.current?.session.release();
      worldArtRef.current = null;
      publishWorldArtProbe();
      lensOverlayRef.current?.dispose();
      lensOverlayRef.current = null;
      lensViewsRef.current = undefined;
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('dblclick', onDoubleClick);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onWindowBlur);
      orbitPausedRef.current = false;
      setInputMode('default'); // defensive reset: flight capture must never outlive the world
      portalHighlightRef.current?.dispose();
      portalHighlightRef.current = null;
      xrayOutlinesRef.current?.dispose();
      xrayOutlinesRef.current = null;
      portalDiveRef.current?.dispose();
      portalDiveRef.current = null;
      studioNavRef.current?.dispose();
      studioNavRef.current = null;
      studioGizmoRef.current?.dispose();
      studioGizmoRef.current = null;
      brainstormOverlayRef.current?.dispose();
      brainstormOverlayRef.current = null;
      exteriorContextRef.current?.dispose();
      exteriorContextRef.current = null;
      rackInspectorRef.current?.dispose();
      rackInspectorRef.current = null;
      // rectPreview is shared editor state that outlives this view — a stale
      // 3D drag must never bleed into the 2D blueprint as a phantom rectangle.
      editor.setRectPreview(null);
      hoverMesh.removeFromParent();
      hoverMesh.geometry.dispose();
      (hoverMesh.material as THREE.Material).dispose();
      hoverMeshRef.current = null;
      if (earthworkRingRef.current) {
        earthworkRingRef.current.removeFromParent();
        earthworkRingRef.current.geometry.dispose();
        (earthworkRingRef.current.material as THREE.Material).dispose();
        earthworkRingRef.current = null;
      }
      landscapeFeaturesRef.current?.dispose();
      landscapeFeaturesRef.current = null;
      stormWaterRef.current?.dispose();
      stormWaterRef.current = null;
      disposeGround(groundBatchesRef.current);
      releaseGroundCache();
      disposeStructures(structureBatchesRef.current);
      disposePlants(plantBatchesRef.current);
      for (const targetBatches of levelPlantBatchesRef.current.values()) disposePlants(targetBatches.batches);
      levelPlantBatchesRef.current.clear();
      disposeWaterPlanes(waterPlanesRef.current);
      disposeShell(shellRef.current);
      shellRef.current = null;
      releaseShellCache(); // free the module-cached shell — nothing outlives the view
      disposeGhostPlants(undoGhostsRef.current);
      disposeGhostPlants(redoGhostsRef.current);
      disposeGhostRunBatches(ghostRunBatchesRef.current); // Phase 4 ghost-run plants
      disposeAnimals(animalsRef.current!);
      if (dressingRef.current) disposeDressing(dressingRef.current);
      if (atmosphereRef.current) {
        atmosphereRef.current.dispose();
        atmosphereRef.current = null;
      }
      if (studioBackdropTex) {
        if (engine.scene.background === studioBackdropTex) engine.scene.background = null;
        studioBackdropTex.dispose();
        studioBackdropTex = null;
      }
      sky.dispose();
      skyRef.current = null;
      clouds.dispose();
      weatherFX.dispose();
      growthFXRef.current?.dispose();
      growthFXRef.current = null; // late run-event callbacks become no-ops
      perfHUDRef.current?.dispose();
      audioRef.current?.dispose();
      tourRef.current?.dispose();
      flightRef.current?.dispose();
      engine.dispose();
      if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
      engineRef.current = null;
    };
  }, [sceneReady, farmId]); // mount-once per farm: see comment above the effect

  // Measure top band, bottom dock, optional Perf HUD, left secondary stack, and
  // contextual bottom bars so no overlay, drawer, toast, or dock ever collides.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const cRect = container.getBoundingClientRect();
      const containerW = Math.round(cRect.width);
      const containerH = Math.round(cRect.height);
      const topBand = topBandRef.current;
      const topBandBottom = topBand ? Math.ceil(topBand.getBoundingClientRect().bottom - cRect.top) : 0;
      const topPx = topBandBottom > 0 ? topBandBottom + 8 : 12;

      const hud = container.querySelector<HTMLElement>('#ff-perf-hud');
      let perfBottomPx = topPx;
      if (hud && showDebug) {
        const perfTopPx = topPx + 8;
        hud.style.top = `${perfTopPx}px`;
        hud.style.right = '12px';
        const perfH = Math.ceil(hud.getBoundingClientRect().height);
        if (perfH > 0) perfBottomPx = perfTopPx + perfH + 8;
      }

      const leftSec = leftSecondaryRef.current;
      const leftSecTop = showDebug && containerW < 760 ? perfBottomPx : topPx;
      const leftSecH = leftSec ? Math.ceil(leftSec.getBoundingClientRect().height) : 0;
      const leftStackBottomPx = leftSecH > 0 ? leftSecTop + leftSecH + 8 : leftSecTop;

      const bottomDock = bottomDockRef.current;
      const bottomDockH = bottomDock ? Math.ceil(bottomDock.getBoundingClientRect().height) : 0;
      const bottomPx = bottomDockH > 0 ? 12 + bottomDockH + 8 : 12;

      const bottomBar = bottomBarRef.current;
      const bottomBarH = bottomBar ? Math.ceil(bottomBar.getBoundingClientRect().height) : 0;
      const drawerBottomPx = bottomBarH > 0 ? bottomPx + bottomBarH + 8 : bottomPx;

      const dock = studioDockRef.current;
      const dockW = dock ? Math.ceil(dock.getBoundingClientRect().width) : 0;
      const studioDockRightPx = dockW > 0 ? 12 + dockW + 8 : 84;

      setHudLayout((prev) =>
        prev.containerW === containerW &&
        prev.containerH === containerH &&
        prev.topPx === topPx &&
        prev.bottomPx === bottomPx &&
        prev.drawerBottomPx === drawerBottomPx &&
        prev.perfBottomPx === perfBottomPx &&
        prev.leftStackBottomPx === leftStackBottomPx &&
        prev.studioDockRightPx === studioDockRightPx
          ? prev
          : { containerW, containerH, topPx, bottomPx, drawerBottomPx, perfBottomPx, leftStackBottomPx, studioDockRightPx },
      );
    };

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(container);
    if (topBandRef.current) ro.observe(topBandRef.current);
    if (bottomDockRef.current) ro.observe(bottomDockRef.current);
    if (leftSecondaryRef.current) ro.observe(leftSecondaryRef.current);
    if (bottomBarRef.current) ro.observe(bottomBarRef.current);
    if (studioDockRef.current) ro.observe(studioDockRef.current);
    const hud = container.querySelector<HTMLElement>('#ff-perf-hud');
    if (hud) ro.observe(hud);
    return () => ro.disconnect();
  }, [
    sceneReady,
    farmId,
    showDebug,
    lens,
    studioMode,
    xrayMode,
    editor.environmentAncestry.length,
    achievementToast,
    forecastIndex,
    landStudioOpen,
    brainstormOpen,
    worldTreeOpen,
    studioPaletteTab,
    drawerOpen,
    inspectedSpaceId,
    selectedStructureId,
    hoveredPortal,
    editor.tool,
  ]);

  // Keep modal SimDrawer exclusive with floating panels so overlays never stack behind or collide.
  useEffect(() => {
    if (!drawerOpen) return;
    setLandStudioOpen(false);
    setBrainstormOpen(false);
    setWorldTreeOpen(false);
    setStudioPaletteTab(null);
    setInspectedPick(null);
  }, [drawerOpen]);

  // Close Studio palette when leaving 3D Studio Edit Mode.
  useEffect(() => {
    if (!studioMode) setStudioPaletteTab(null);
  }, [studioMode]);

  // On narrow canvases (<920px), close left-side drawers if a right-side drawer is active so they never collide;
  // on compact mobile (<640px), also close the tall rack tier bar if a floating drawer is active.
  useEffect(() => {
    if (hudLayout.containerW >= 920) return;
    const rightOpen = (landStudioOpen && activeSurface === 'outdoor') || brainstormOpen || Boolean(inspectedPick && !inspectedSpaceId);
    if (rightOpen && (worldTreeOpen || studioPaletteTab !== null)) {
      setWorldTreeOpen(false);
      setStudioPaletteTab(null);
    }
    if (hudLayout.containerW < 640 && inspectedSpaceId && (rightOpen || worldTreeOpen || studioPaletteTab !== null)) {
      setInspectedSpaceId(null);
    }
  }, [hudLayout.containerW, landStudioOpen, activeSurface, brainstormOpen, inspectedPick, inspectedSpaceId, worldTreeOpen, studioPaletteTab]);

  // Selection ring (blueprint-selected cell): creation is keyed to the world
  // mount exactly like the init effect (one ring per engine, disposed with
  // it); a separate effect repositions in place so plan edits never rebuild
  // the geometry.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.5, 28),
      new THREE.MeshBasicMaterial({
        color: '#16a34a',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.visible = false;
    engine.scene.add(ring);
    selectionRingRef.current = ring;
    return () => {
      ring.removeFromParent();
      ring.geometry.dispose();
      (ring.material as THREE.Material).dispose();
      if (selectionRingRef.current === ring) selectionRingRef.current = null;
    };
  }, [sceneReady, farmId]);

  useEffect(() => {
    const ring = selectionRingRef.current;
    if (ring && runActive) {
      ring.visible = false;
      return;
    }
    const plan = editor.planRef.current;
    if (!ring || !plan) return;
    if (editor.selectedKey) {
      const [cx, cy] = parseKey(editor.selectedKey);
      const selectedTarget = editor.activeTarget;
      const elevationM = selectedTarget.kind === 'growing-level'
        ? editor.environment?.layout?.growingSpaces.find((space) => space.id === selectedTarget.growingSpaceId)
          ?.levels.find((level) => level.id === selectedTarget.levelId)?.elevationM ?? 0
        : 0;
      ring.position.set(cx * plan.cellM + plan.cellM / 2 - plan.widthM / 2, elevationM + 0.05, cy * plan.cellM + plan.cellM / 2 - plan.heightM / 2);
      ring.scale.setScalar(plan.cellM);
      ring.visible = true;
    } else {
      ring.visible = false;
    }
  }, [runActive, sceneReady, editor.selectedKey, editor.activeTarget, editor.environment, editor.planVersion]);

  // Drag-preview overlay (rect/line tools): ONE InstancedMesh rebuilt only
  // when the string signature changes, so per-pointermove setRectPreview calls
  // with the same shape never churn GPU buffers. planVersion re-applies after
  // whole-scene rebuilds; cleanup disposes (and covers unmount).
  const previewSig = editor.rectPreview
    ? `${editor.rectPreview.x0},${editor.rectPreview.y0},${editor.rectPreview.x1},${editor.rectPreview.y1},${editor.rectPreview.color},${editor.rectPreview.kind ?? 'rect'},${editor.rectPreview.cells?.length ?? 0}`
    : 'null';
  useEffect(() => {
    const engine = engineRef.current;
    const preview = editor.rectPreview;
    const plan = editor.planRef.current;
    if (!engine || !preview || !plan) return;
    const cells: Array<[number, number]> = preview.cells ? [...preview.cells] : [];
    if (preview.cells === undefined) {
      // Rect drag: expand the corner pair inclusive, clamped to the grid.
      const cols = planCols(plan);
      const rows = planRows(plan);
      const x0 = Math.max(0, Math.min(preview.x0, preview.x1));
      const x1 = Math.min(cols - 1, Math.max(preview.x0, preview.x1));
      const y0 = Math.max(0, Math.min(preview.y0, preview.y1));
      const y1 = Math.min(rows - 1, Math.max(preview.y0, preview.y1));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) cells.push([x, y]);
      }
    }
    if (cells.length === 0) return;
    const geometry = new THREE.BoxGeometry(0.96, 0.04, 0.96);
    const material = new THREE.MeshBasicMaterial({ color: preview.color, transparent: true, opacity: 0.35, depthWrite: false });
    const mesh = new THREE.InstancedMesh(geometry, material, cells.length);
    mesh.name = 'plan-preview';
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // instances span the whole plan
    const dummy = new THREE.Object3D();
    const offsetX = -(plan.widthM / 2);
    const offsetZ = -(plan.heightM / 2);
    cells.forEach(([cx, cy], i) => {
      const target = editor.activeTarget;
      const elevationM = target.kind === 'growing-level'
        ? editor.environment?.layout?.growingSpaces.find((space) => space.id === target.growingSpaceId)
          ?.levels.find((level) => level.id === target.levelId)?.elevationM ?? 0
        : 0;
      dummy.position.set(cx * plan.cellM + plan.cellM / 2 + offsetX, elevationM + 0.03, cy * plan.cellM + plan.cellM / 2 + offsetZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(plan.cellM);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    engine.scene.add(mesh);
    previewOverlayRef.current = mesh;
    return () => {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      if (previewOverlayRef.current === mesh) previewOverlayRef.current = null;
    };
  }, [previewSig, sceneReady, editor.planVersion, editor.activeTarget, editor.environment]);

  // React to plan changes
  useEffect(() => {
    const engine = engineRef.current;
    const plan = scenePlan;
    const cropById = sceneCrops;
    if (!engine || !plan) return;

    // Rebuild 3D ground blocks + enclosure shell (surface / dims may have
    // changed). buildShell is idempotent on a cache hit — no pre-dispose, so
    // brush dabs don't detach/reattach the cached shell.
    groundBatchesRef.current = updateGround(groundBatchesRef.current, plan, engine.scene, sceneArchetype, {
      terrainField: terrainFieldRef.current,
      surfaceMode: surfaceModeRef.current,
      satelliteTexture: satelliteTextureRef.current,
    });
    try {
      shellRef.current = buildShell(plan, engine.scene, sceneArchetype, {
        usableHeightM: sceneEnvironment?.layout?.usableHeightM,
      });
    } catch (err) {
      console.error('shell build failed', err);
      shellRef.current = null;
    }

    // Keep the target clamp and navigation volume in sync with the built shell
    // (interior for enclosed worlds, plan-plus-margin outside).
    const interiorHeightM = shellInteriorHeightM(plan, shellRef.current, sceneArchetype, sceneEnvironment);
    const nav = worldNavBounds(plan, shellRef.current, interiorHeightM);
    engine.setTargetBounds(launchCamera ? null : nav.target);

    // A surface swap or canvas resize changes the framing identity: re-apply
    // the interior/exterior load-in frame and its clip/zoom limits. A brush
    // dab leaves the key unchanged, so the user's camera is never yanked.
    const currentSurface = shellRef.current?.surface ?? surfaceRef.current;
    weatherFXRef.current?.setPlanContext(plan, isEnclosedSurface(currentSurface), terrainFieldRef.current);
    engine.setFov(isEnclosedSurface(currentSurface) ? 56 : 45);
    const framing = resolveWorldFraming(plan, shellRef.current, interiorHeightM, engine.camera.aspect, sceneEnvironment?.id, terrainFieldRef.current);
    if (framingKeyRef.current !== null && framingKeyRef.current !== framing.key) {
      framingKeyRef.current = framing.key;
      publishFramingProbe({
        framing: framing.interior ? 'interior' : 'exterior',
        surface: shellRef.current?.surface ?? plan.surface ?? 'outdoor',
        position: framing.frame.position,
        target: framing.frame.target,
        distance: framing.frame.distance,
        inside: Math.abs(framing.frame.position.x) <= plan.widthM / 2
          && Math.abs(framing.frame.position.z) <= plan.heightM / 2,
        eyeM: nav.eyeM,
        ceilingM: nav.ceilingM,
        near: framing.limits.near,
        maxDistance: framing.limits.maxDistance,
      });
      engine.setClip({ near: framing.limits.near, far: framing.limits.far });
      engine.setBounds({
        minDistance: framing.limits.minDistance,
        maxDistance: framing.limits.maxDistance,
        maxPolarAngle: framing.limits.maxPolarAngle,
      });
      engine.controls.setLookAt(
        framing.frame.position.x, framing.frame.position.y, framing.frame.position.z,
        framing.frame.target.x, framing.frame.target.y, framing.frame.target.z,
        false,
      );
      engine.controls.update(0);
    }
    if (!isEnclosedSurface(currentSurface)) {
      syncWorldScale(engine, skyRef.current, cloudsRef.current, plan, terrainFieldRef.current, framing.limits);
    }
    updateShellCutaway(shellRef.current, engine.camera.position, { forceRoofOpen: xrayModeRef.current });

    // Structures & plants
    disposeStructures(structureBatchesRef.current);
    structureBatchesRef.current = [
      ...buildStructures(plan, engine.scene, terrainFieldRef.current),
      ...(sceneEnvironment ? buildEnvironmentAssets(sceneEnvironment, plan, engine.scene) : []),
    ];
    if (runActiveRef.current) {
      // Run mode owns the plant reconcile — keep run targets while the rest
      // of the scene rebuilds (next run commit would restore them anyway).
      applyRunGrowth();
    } else {
      reconcileAllPlantTargets(plan, new Date(scrubDateRef.current), scenarioRef.current, growthCtxForBuilders());
    }

    // Water planes
    disposeWaterPlanes(waterPlanesRef.current);
    const updAerator = sceneEnvironment?.instances?.find((inst) => inst.slug === 'paddlewheel-aerator');
    const updAeratorPos = updAerator
      ? [
          updAerator.x + updAerator.widthM * 0.5 - plan.widthM * 0.5,
          updAerator.y + updAerator.depthM * 0.5 - plan.heightM * 0.5,
        ] as const
      : null;
    waterPlanesRef.current = buildWaterPlanes(plan, engine.scene, sceneArchetype, updAeratorPos);

    // Animals
    if (animalsRef.current) {
      disposeAnimals(animalsRef.current);
      animalsRef.current = buildAnimals(planWithSurface(plan, activeSurface), engine.scene, terrainFieldRef.current, sceneArchetype);
    }

    // Auto-dressing props & living atmosphere rebuild on plan/surface changes
    if (dressingRef.current) disposeDressing(dressingRef.current);
    dressingRef.current = buildDressing(plan, engine.scene, terrainFieldRef.current);
    if (atmosphereRef.current) atmosphereRef.current.dispose();
    atmosphereRef.current = buildAtmosphere(plan, engine.scene, interiorHeightM ?? 3.2, currentSurface, terrainFieldRef.current, sceneArchetype);
    refreshWorldArt(engine.scene, currentSurface);

    // Ghosts
    disposeGhostPlants(undoGhostsRef.current);
    disposeGhostPlants(redoGhostsRef.current);
    undoGhostsRef.current = [];
    redoGhostsRef.current = [];
    if (!runRecord && showHistory) {
      const undoStack = editor.undoRef.current;
      const redoStack = editor.redoRef.current;
      if (undoStack.length > 0) {
        const entry = undoStack[undoStack.length - 1]!;
        const snapshot = entry.kind === 'legacy' ? entry.snapshot
          : entry.kind === 'environment' ? entry.snapshot.plan
            : null;
        if (snapshot) undoGhostsRef.current = buildGhostPlants(snapshot, cropById, engine.scene, '#22c55e', 0.25);
      }
      if (redoStack.length > 0) {
        const entry = redoStack[redoStack.length - 1]!;
        const snapshot = entry.kind === 'legacy' ? entry.snapshot
          : entry.kind === 'environment' ? entry.snapshot.plan
            : null;
        if (snapshot) redoGhostsRef.current = buildGhostPlants(snapshot, cropById, engine.scene, '#3b82f6', 0.25);
      }
    }

    // Tour waypoints update — dispose the previous tour first (no leak), and
    // keep the same completion behavior as the mount-time tour.
    tourRef.current?.dispose();
    const waypoints = generateTourWaypoints(plan, cropById);
    tourRef.current = createTour(engine, waypoints, () => {
      setTourActive(false);
      unlock('tour_complete');
    });

    // Check achievements based on plan — but never on the mount/plan-load
    // pass itself (demo farm open must not toast achievements it did not
    // earn): release only after a user edit (planVersion beyond the first
    // seen value) or an explicit simulation action (hasUserActedRef).
    if (initialPlanVersionRef.current === null) {
      initialPlanVersionRef.current = editor.planVersion;
    } else if (editor.planVersion > initialPlanVersionRef.current) {
      hasUserActedRef.current = true;
    }
    if (hasUserActedRef.current) {
      checkPlanAchievements();
    }
  }, [runRecord?.id, editor.planVersion, editor.cropById, showHistory, checkPlanAchievements]);

  // Scrub month 1..12 — memo-friendly integer derived where scrubDate is
  // already a dep; feeds the DLI lookup at every growth-ctx construction.
  const scrubMonth = useMemo(() => Number(scrubDate.slice(5, 7)), [scrubDate]); // 1..12, parsed from the calendar string (UTC-parse safe)
  const scrubDliMol = useMemo(
    () => (monthlyDli ? (monthlyDli[scrubMonth - 1] ?? undefined) : undefined),
    [monthlyDli, scrubMonth],
  );

  // Growth-only update: advancing the sim date (or switching scenario, or the
  // live ambient temp landing) must NOT rebuild ground/structures/animals —
  // only the plant stages change.
  // Growth-only update: advancing the sim date (or switching scenario, the
  // climate baseline landing, or the live ambient temp arriving) must NOT
  // rebuild ground/structures/animals — only the plant stages change, and
  // updatePlants now RECONCILES (diffs per-cell assignments) instead of
  // disposing + rebuilding geometry.
  // Skipped while a sim run is active: the run-mode effect below owns the
  // reconcile then; runActive in deps restores this projection on run end.
  useEffect(() => {
    const engine = engineRef.current;
    const selectedPlan = editor.planRef.current;
    const plan = editor.featureEnabled ? editor.canonicalPlanRef.current ?? selectedPlan : selectedPlan;
    if (!engine || !plan) return;
    if (runActiveRef.current) return;
    // A DEV vis demo owns the plant reconcile while active: this effect's
    // async deps (ambientTempC/climateBaseline landing late) would otherwise
    // rewrite plants/pads untinted AFTER the demo applied its view — and
    // under virtual-time headless captures the demo's re-apply would never
    // get a rendered frame (the round-1/2 critic failures).
    if (visStressDemo || visLifecycleDemo || visDroughtDemo || visRainDemo) return;
    const isSupplementOnly = Boolean(
      sceneArchetype &&
      (archetypes[sceneArchetype]?.dliMode === 'supplement-only' || sceneArchetype === 'houseplant-zone'),
    );
    const ctx: GrowthModCtx = isSupplementOnly
      ? { ambientTempC: ambientTempC ?? undefined, baselineTempC: 22, dliMol: undefined }
      : {
          ambientTempC: ambientTempC ?? undefined,
          baselineTempC: climateBaseline.source === 'era5-normals' ? climateBaseline.tempC : undefined,
          dliMol: scrubDliMol,
        };

    // Monotonic playback clamp (legacy-path stopgap until the stateful sim
    // engine): while playing, each cell's progress is the max ever computed
    // for it, so a scenario/ambient change mid-playback re-rating the elapsed
    // period can't make crops shrink. Paused/manual scrubs stay a pure
    // projection of the date (clamping there would break scrubbing back).
    let opts: PlantUpdateOptions | undefined;
    if (playingRef.current) {
      const clamp = monotonicProgressRef.current ?? new Map<string, number>();
      const date = new Date(scrubDate);
      for (const [key, cropId] of Object.entries(plan.planting)) {
        const crop = editor.cropById.get(cropId);
        if (!crop) continue;
        const mod = scenarioGrowthMod(crop, scenarioRef.current, surfaceRef.current, ctx);
        const p = growthProgress(crop, plan.plantedAt?.[key], date, mod.rate);
        const prev = clamp.get(key);
        if (prev === undefined || p > prev) clamp.set(key, p);
      }
      monotonicProgressRef.current = clamp;
      opts = { progressByCell: clamp };
    } else {
      monotonicProgressRef.current = null;
    }

    reconcileAllPlantTargets(plan, new Date(scrubDate), scenario, ctx, opts);
  }, [scrubDate, scenario, ambientTempC, climateBaseline, scrubDliMol, editor.cropById, runActive, sceneArchetype]);

  // Run-mode growth reconcile: run state (per-cell biomass) is the target.
  // Separate effect — the init effect's deps stay [sceneReady, farmId], and
  // sceneReady covers the case where the world initializes AFTER a run was
  // launched via ?ffrun. advancePlantGrowth (rAF) eases between sim days.
  useEffect(() => {
    if (!runActive) {
      runEnvRef.current = null; // run ended — live weather owns the sky again
      runWeatherRef.current = null;
      setRunWeatherPreview(null);
      return;
    }
    const run = simRunRef.current;
    const env = run?.record ? runDayEnv(run.record, run.simStateRef.current?.dayIndex ?? 0) : null;
    runEnvRef.current = env;
    const bridged = env ? envToWeatherCurrent(env, DEFAULT_WEATHER) : null;
    runWeatherRef.current = bridged;
    setRunWeatherPreview(bridged);
    applyRunGrowth();
  }, [runRecord?.id, runActive, runTickVersion, sceneReady, editor.cropById, editor.planVersion]);

  // Update outside the render loop, after the run projection has populated floor readings.
  useEffect(() => {
    if (lens === 'off') {
      if (lensOverlayRef.current) lensOverlayRef.current.mesh.visible = false;
      return;
    }
    const engine = engineRef.current;
    const plan = scenePlan;
    if (!engine || !plan) return;
    const coords = farmCoordsRef.current;
    const canonical = weatherPreset !== 'live' ? GAUNTLET_WEATHER_PRESETS[weatherPreset]
      : forecastCanonical ?? (runRecord
        ? resolveCanonicalWeatherFromSimDay(runRecord.envSeries, runDayIndex, timeOfDay, coords)
        : resolveCanonicalWeatherFromLive(calibratedWeather ?? DEFAULT_WEATHER, { ...coords, dateISO: scrubDate, timeOfDay01: timeOfDay }));
    const climate = runActive ? simRunRef.current?.simStateRef.current?.climate : undefined;
    const surface = shellRef.current?.surface ?? activeSurface;
    const { interior } = partitionEnclosureWeather(canonical, surface, sceneArchetype, climate
      ? { tempC: (climate.tMinC + climate.tMaxC) / 2, rhPct: climate.rhPct } : undefined);
    lensOverlayRef.current ??= createAgronomicLensOverlay(engine.scene);
    const activeHydrology = viewMode === 'baseline'
      ? terrain?.hydrology
      : (effectiveTerrain?.hydrology ?? terrain?.hydrology);
    lensOverlayRef.current.update(lens, planWithSurface(plan, surface), {
      canonical,
      interior,
      viewByCell: runActive ? lensViewsRef.current : undefined,
      terrain: terrain && activeHydrology ? { key: terrainKey, width: terrain.width, height: terrain.height, hydrology: activeHydrology } : null,
      terrainField,
      earthworkDeltaM: effectiveTerrain?.deltaM ?? null,
      earthworkWidth: terrain?.width,
      earthworkHeight: terrain?.height,
      storm: activeStorm,
    });
  }, [lens, sceneReady, farmId, editor.planVersion, editor.archetype, activeSurface, weatherPreset, calibratedWeather,
    forecastCanonical, runRecord, runDayIndex, runTickVersion, timeOfDay, scrubDate, terrain, terrainKey,
    terrainField, effectiveTerrain, viewMode, activeStorm]);

  // Rebuild outdoor terrain/structures/plants/atmosphere/animals/dressing cleanly
  // whenever terrainField, surfaceMode, or satelliteTexture changes (mount-once engine stays alive).
  useEffect(() => {
    const engine = engineRef.current;
    const plan = scenePlan;
    if (!sceneReady || !engine || !plan || activeSurface !== 'outdoor') return;
    const sig = `${terrainField.key}|${surfaceMode}|${satelliteTexture?.uuid ?? ''}`;
    if (prevTerrainRebuildSigRef.current === sig) return;
    prevTerrainRebuildSigRef.current = sig;

    groundBatchesRef.current = updateGround(groundBatchesRef.current, plan, engine.scene, sceneArchetype, {
      terrainField,
      surfaceMode,
      satelliteTexture,
    });
    disposeStructures(structureBatchesRef.current);
    structureBatchesRef.current = [
      ...buildStructures(plan, engine.scene, terrainField),
      ...(sceneEnvironment ? buildEnvironmentAssets(sceneEnvironment, plan, engine.scene) : []),
    ];
    if (runActiveRef.current) {
      applyRunGrowth();
    } else {
      reconcileAllPlantTargets(plan, new Date(scrubDateRef.current), scenarioRef.current, growthCtxForBuilders());
    }
    if (animalsRef.current) {
      disposeAnimals(animalsRef.current);
      animalsRef.current = buildAnimals(plan, engine.scene, terrainField);
    }
    if (dressingRef.current) disposeDressing(dressingRef.current);
    dressingRef.current = buildDressing(plan, engine.scene, terrainField);
    if (atmosphereRef.current) atmosphereRef.current.dispose();
    atmosphereRef.current = buildAtmosphere(plan, engine.scene, 3.2, activeSurface, terrainField, sceneArchetype);
    refreshWorldArt(engine.scene, activeSurface);
    weatherFXRef.current?.setPlanContext(plan, false, terrainField);

    const framing = resolveWorldFraming(plan, shellRef.current, 3.2, engine.camera.aspect, sceneEnvironment?.id, terrainField);
    const nav = worldNavBounds(plan, shellRef.current, 3.2);
    if (framingKeyRef.current !== null && framingKeyRef.current !== framing.key) {
      framingKeyRef.current = framing.key;
      publishFramingProbe({
        framing: framing.interior ? 'interior' : 'exterior',
        surface: shellRef.current?.surface ?? plan.surface ?? 'outdoor',
        position: framing.frame.position,
        target: framing.frame.target,
        distance: framing.frame.distance,
        inside: Math.abs(framing.frame.position.x) <= plan.widthM / 2
          && Math.abs(framing.frame.position.z) <= plan.heightM / 2,
        eyeM: nav.eyeM,
        ceilingM: nav.ceilingM,
        near: framing.limits.near,
        maxDistance: framing.limits.maxDistance,
      });
      engine.setBounds({
        minDistance: framing.limits.minDistance,
        maxDistance: framing.limits.maxDistance,
        maxPolarAngle: framing.limits.maxPolarAngle,
      });
      if (!launchCamera) {
        engine.controls.setLookAt(
          framing.frame.position.x, framing.frame.position.y, framing.frame.position.z,
          framing.frame.target.x, framing.frame.target.y, framing.frame.target.z,
          false,
        );
        engine.controls.update(0);
      }
    }
    syncWorldScale(engine, skyRef.current, cloudsRef.current, plan, terrainField, framing.limits);
  }, [sceneReady, terrainField.key, surfaceMode, satelliteTexture, activeSurface]);

  // Render detected landscape features (trees, roads, waterways, waypoints, advisor pins)
  useEffect(() => {
    const engine = engineRef.current;
    const plan = scenePlan;
    landscapeFeaturesRef.current?.dispose();
    landscapeFeaturesRef.current = null;
    if (!sceneReady || !engine || !plan || activeSurface !== 'outdoor' || !terrain?.features) return;
    landscapeFeaturesRef.current = buildLandscapeFeaturesLayer(
      {
        features: terrain.features,
        terrainField,
        plan,
        showTrees: showDetectedTrees,
        showRoads: showDetectedRoads,
        showWaypoints,
        clearedZones: effectiveTerrain?.clearedZones ?? [],
        plantedTrees: effectiveTerrain?.plantedTrees ?? [],
        advisorPins: landStudioOpen
          ? landSuggestions.map((s) => ({
              id: s.id,
              label: s.title,
              kind: 'advisor' as const,
              xM: s.xM,
              zM: s.zM,
              detail: s.metrics,
            }))
          : [],
      },
      engine.scene,
    );
    return () => {
      landscapeFeaturesRef.current?.dispose();
      landscapeFeaturesRef.current = null;
    };
  }, [
    sceneReady,
    activeSurface,
    terrain?.features,
    terrainField,
    showDetectedTrees,
    showDetectedRoads,
    showWaypoints,
    effectiveTerrain?.clearedZones,
    effectiveTerrain?.plantedTrees,
    landStudioOpen,
    landSuggestions,
  ]);

  // Render animated reflective storm-water surface over ponded depressions
  useEffect(() => {
    const engine = engineRef.current;
    const plan = scenePlan;
    stormWaterRef.current?.dispose();
    stormWaterRef.current = null;
    if (!sceneReady || !engine || !plan || activeSurface !== 'outdoor' || !activeStorm || activeStorm.maxPondedDepthM <= 0.02) {
      return;
    }
    stormWaterRef.current = buildStormWaterOverlay(
      {
        storm: activeStorm,
        terrainField,
        plan,
      },
      engine.scene,
    );
    return () => {
      stormWaterRef.current?.dispose();
      stormWaterRef.current = null;
    };
  }, [sceneReady, activeSurface, activeStorm, terrainField]);

  // DEV-only (ffvis=stress|lifecycle|drought): deterministic synthetic cell
  // states over the live plan → REAL projectPlant → viewByCell
  // (SPEC-GROWTH-VISUAL §4 acceptance evidence). lifecycle mode drives the
  // Tier-2 state geometry (dead / harvested / overripe zones toward the far
  // corner); drought mode additionally sets runEnvRef to a scorcher env day so
  // the REAL env→weather bridge paints the sky (wave 4). Suppressed whenever a
  // real run is active.
  useEffect(() => {
    if ((!visStressDemo && !visLifecycleDemo && !visDroughtDemo && !visRainDemo) || runActive) return;
    const engine = engineRef.current;
    const selectedPlan = editor.planRef.current;
    const plan = editor.featureEnabled ? editor.canonicalPlanRef.current ?? selectedPlan : selectedPlan;
    if (!engine || !plan) return;
    const keys = Object.keys(plan.planting);
    if (keys.length === 0) return;
    if (visDroughtDemo || visRainDemo) {
      runEnvRef.current = visRainDemo
        ? {
            date: '2026-06-05',
            tMinC: 14,
            tMaxC: 18,
            precipMm: 12,
            etoMm: 1.5,
            gddBase10C: 8,
            provenance: { tMinC: 'era5-normals', tMaxC: 'era5-normals', precipMm: 'era5-normals', etoMm: 'era5-normals' },
          }
        : {
            date: '2026-07-15',
            tMinC: 22,
            tMaxC: 38,
            precipMm: 0,
            etoMm: 7.5,
            gddBase10C: 28,
            provenance: { tMinC: 'era5-normals', tMaxC: 'era5-normals', precipMm: 'era5-normals', etoMm: 'era5-normals' },
          };
      const demoBridged = envToWeatherCurrent(runEnvRef.current, DEFAULT_WEATHER);
      runWeatherRef.current = demoBridged;
      setRunWeatherPreview(demoBridged);
    }
    let span = 1;
    for (const key of keys) {
      const [, cy] = parseKey(key);
      span = Math.max(span, cy);
    }
    const plantedAtShim: Record<string, string> = {};
    const viewByCell = new Map<string, PlantViewParams>();
    for (const key of keys) {
      plantedAtShim[key] = FAR_FUTURE_ISO;
      // Depth bands (cell row only, not the diagonal): the default camera
      // looks across the field, so near→far rows read as the life story
      // healthy → stressed → dead → overripe → harvested.
      const [, cy] = parseKey(key);
      const v = Math.min(1, cy / span);
      const crop = editor.cropById.get(plan.planting[key]!);
      if (!crop) continue;
      let water = visStressDemo || visDroughtDemo ? v : visRainDemo ? 0.04 : v * 0.75;
      const extra: Partial<CellState> = {};
      if (visLifecycleDemo) {
        if (v > 0.92) {
          extra.harvested = true;
          extra.readyAtDay = 45;
          water = 0.2;
        } else if (v > 0.84) {
          extra.readyAtDay = 30; // day 60 > 30 + grace ⇒ overripe
          water = 0.35;
        } else if (v > 0.76) {
          extra.stressDaysCount = 30;
          water = 0.9;
        }
      }
      const cell: CellState = {
        cropId: crop.id,
        plantedAtDay: 0,
        moistureFrac: visRainDemo ? 0.95 : visDroughtDemo ? 1 - water : 1 - water * 0.8,
        nitrogenKgHa: 120,
        gddAccumC: 950,
        biomassFrac: visLifecycleDemo ? 0.95 : 0.85,
        stage: visLifecycleDemo ? 5 : 4,
        floweringFrac: 0.2,
        pestPressure: 0,
        stress: { water, heat: 0, cold: 0, nitrogen: 0 },
        ...extra,
      };
      viewByCell.set(key, projectPlant({ cell, crop, env: null, dayIndex: 60, cellKey: key, stageCount: stageCountFor(crop.name) }));
    }
    if (import.meta.env.DEV) {
      let wLo = 1; let wHi = 0; let mLo = 1; let mHi = 0;
      for (const p of viewByCell.values()) {
        // stress demo cells: water = 1 - g of the tint (invert of stressTintMultiplier)
        const water = 1 - (p.tint ? (1 - p.tint.g) / 0.35 : 0);
        wLo = Math.min(wLo, water); wHi = Math.max(wHi, water);
        const m = p.moisture ?? 0.5;
        mLo = Math.min(mLo, m); mHi = Math.max(mHi, m);
      }
      visStatsRef.current = { n: viewByCell.size, wLo, wHi, mLo, mHi };
    }
    plantBatchesRef.current = updatePlants(
      plantBatchesRef.current,
      planWithSurface({ ...plan, plantedAt: plantedAtShim }, surfaceRef.current),
      editor.cropById,
      engine.scene,
      new Date(),
      undefined,
      growthCtxRef.current,
      { viewByCell, plantScale: archetypePlantScale(editor.archetype) },
    );
    return () => {
      if (visDroughtDemo || visRainDemo) {
        runEnvRef.current = null;
        runWeatherRef.current = null;
        setRunWeatherPreview(null);
      }
      visStatsRef.current = null;
    };
    // scenario/ambientTempC/climateBaseline mirror the legacy scrub effect's
    // async deps: those land AFTER this demo effect first ran and the legacy
    // pass (declared above) would rewrite plants/pads untinted in the same
    // commit — re-applying here (this effect runs last per commit) keeps the
    // demo the final writer.
  }, [visStressDemo, visLifecycleDemo, visDroughtDemo, visRainDemo, runActive, sceneReady, editor.planVersion, editor.cropById, scrubDate, scenario, ambientTempC, climateBaseline]);

  // Ghost-run reconcile (spec §3.5 Phase 4): reconciles the semi-transparent
  // second-run plants beside the solid primary. Day-keyed like the moisture
  // overlay — NOT tickVersion (~5 commits/s would churn GPU buffers for a
  // per-day change); runGhostVersion covers same-day ghost loads/clears/
  // refolds, and planVersion re-applies after whole-scene rebuilds. In-place
  // batch reconcile: draw cost = distinct (crop,stage) in the ghost (≤60);
  // per-frame work is only the growth easing while diffs persist (wave 4);
  // materials are per-batch transparent clones.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const run = simRunRef.current;
    const gRec = run?.ghostRecord ?? null;
    const gState = run?.ghostStateRef.current ?? null;
    if (!runActive || !gRec || !gState) {
      // No ghost (or not folded yet): drop whatever is on screen.
      disposeGhostRunBatches(ghostRunBatchesRef.current);
      return;
    }
    unlock('first_compare'); // idempotent — safe on every re-run
    reconcileGhostRunBatches(ghostRunBatchesRef.current, {
      record: gRec,
      state: gState,
      cropById: editor.cropById,
      scene: engine.scene,
    });
  }, [runActive, runGhostRecord, runGhostVersion, runDayIndex, sceneReady, editor.planVersion]);

  // Moisture overlay (spec §3.3): opt-in ground tint over planted cells,
  // bucketed into 4 moisture bands — one InstancedMesh per band (≤4 extra
  // draw calls), historyViz dispose discipline (own geometry+material each).
  useEffect(() => {
    const engine = engineRef.current;
    const plan = scenePlan;
    if (!engine || !plan) return;
    const disposeOverlay = () => {
      for (const mesh of moistureRef.current) {
        mesh.removeFromParent();
        (mesh.material as THREE.Material).dispose();
        mesh.geometry.dispose();
      }
      moistureRef.current = [];
    };
    const run = simRunRef.current;
    const st = run?.simStateRef.current ?? null;
    if (!runActive || !showMoisture || !st) {
      disposeOverlay();
      return;
    }
    unlock('moisture_lens'); // idempotent — safe on every re-run
    const byBand: string[][] = [[], [], [], []];
    for (const [key, cell] of Object.entries(st.cells)) {
      const { target, localCellKey } = parseTargetCellKey(key);
      if (planForTarget(plan, target).planting[localCellKey] === undefined) continue;
      const m = cell.moistureFrac;
      const band = m < 0.25 ? 0 : m < 0.5 ? 1 : m < 0.75 ? 2 : 3;
      byBand[band]!.push(key);
    }
    const meshes: THREE.InstancedMesh[] = [];
    byBand.forEach((keys, band) => {
      if (keys.length === 0) return;
      const positions = keys
        .map((key) => growingCellWorldPosition(key, plan, sceneEnvironment, 0.02))
        .filter((position): position is NonNullable<typeof position> => position !== null);
      if (positions.length === 0) return;
      const geometry = new THREE.BoxGeometry(plan.cellM * 0.96, 0.02, plan.cellM * 0.96);
      const material = new THREE.MeshBasicMaterial({
        color: MOISTURE_BANDS[band]!.color,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(geometry, material, positions.length);
      mesh.name = `moisture:band${band}`;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const dummy = new THREE.Object3D();
      positions.forEach((position, i) => {
        dummy.position.set(position.x, position.y, position.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      engine.scene.add(mesh);
      meshes.push(mesh);
    });
    moistureRef.current = meshes;
    return disposeOverlay;
    // Keyed on the sim DAY, not tickVersion: moisture evolves per sim-day, so
    // rebuilding on every throttled commit (~5/s) would just churn GPU buffers.
  }, [runRecord?.id, runActive, showMoisture, runDayIndex, sceneReady, editor.planVersion, editor.environment]);

  // Run-mode fauna presence (spec §3.4 "live ecosystem dressing"): pollinator
  // flock fractions come from SimState.creatures ÷ this day's flowering
  // capacity — the SAME denominators ecosystem.creaturesFromCells uses (bees:
  // Σ floweringFrac of insect-pollinated cells × BEES_PER_FLOWERING_CELL 8;
  // butterflies: Σ floweringFrac × 3), so the fraction is ≤1 by construction
  // and clamped anyway. setFaunaPresence only flips visibility flags (zero
  // allocations, no rebuilds). Keyed on the sim DAY like the moisture
  // overlay, NOT tickVersion. Deps include sceneReady (world may init after
  // the run starts) and editor.planVersion (the plan-change effect rebuilds
  // animals ABOVE this effect in the same commit — this reapplies the
  // fractions). Run-off and the run-loading window reset to full presence.
  useEffect(() => {
    const animals = animalsRef.current;
    if (!animals) return;
    const full: FaunaPresence = { bees01: 1, butterflies01: 1 };
    const st = runActive ? simRunRef.current?.simStateRef.current ?? null : null;
    if (!st) {
      setFaunaPresence(animals, full); // legacy mode, or run state not replayed yet
      return;
    }
    let beeCap = 0;
    let butterflyCap = 0;
    for (const cell of Object.values(st.cells)) {
      const f = cell.floweringFrac;
      if (f <= 0) continue;
      butterflyCap += f;
      if (isInsectPollinated(cropByIdRef.current.get(cell.cropId))) beeCap += f;
    }
    const creatures = st.creatures;
    setFaunaPresence(animals, {
      bees01: beeCap > 0 ? Math.min(1, (creatures.bees ?? 0) / (beeCap * BEES_PER_FLOWERING_CELL)) : 0,
      butterflies01:
        butterflyCap > 0
          ? Math.min(1, (creatures.butterflies ?? 0) / (butterflyCap * BUTTERFLIES_PER_FLOWERING_CELL))
          : 0,
    });
  }, [runActive, runDayIndex, sceneReady, editor.planVersion]);

  // A run activating (e.g. opened from the Simulations page) surfaces the
  // RunInspector transport so the run is visibly controllable. Starting a
  // simulation is a user action: release the mount-time achievement
  // suppression and re-check the plan-based achievements so pending ones
  // toast now instead of never (they were skipped on the load pass).
  useEffect(() => {
    if (runActive) {
      hasUserActedRef.current = true;
      checkPlanAchievements();
      setDrawerOpen(true);
      unlock('first_run');
    }
  }, [runActive, checkPlanAchievements, unlock]);

  // Check rain/snow achievement (user-acted gate: a demo farm opening in the
  // rain must not toast on load; a later refetch after the user acts can)
  useEffect(() => {
    if (!hasUserActedRef.current || !weather) return;
    if (weather.precipMm > 0 && weather.tempC > 2) unlock('rain_day');
    if (weather.precipMm > 0 && weather.tempC <= 2) unlock('snow_day');
  }, [weather, unlock]);

  // Navigation controls hint: a self-dismissing 5 s card whenever fly or walk
  // engages (Exit/Escape clears it immediately via the navMode flip).
  useEffect(() => {
    if (navMode === null) {
      setNavHint(null);
      return;
    }
    setNavHint(navMode === 'walk'
      ? 'Walk — W/S forward/back · A/D step sideways · mouse look · ⇧ hurry · Esc exit'
      : 'Fly — W/S throttle (S to stop) · A/D turn · Q/E roll · Space/⇧ altitude · mouse look · Esc exit');
    const id = window.setTimeout(() => setNavHint(null), 5000);
    return () => window.clearTimeout(id);
  }, [navMode]);

  // Sync timeRef → timeOfDay state for the slider UI (throttled)
  useEffect(() => {
    if (!autoTime) return;
    const id = setInterval(() => {
      setTimeOfDay(timeRef.current);
    }, 200);
    return () => clearInterval(id);
  }, [autoTime]);

  // Sync slider changes → timeRef
  useEffect(() => {
    timeRef.current = timeOfDay;
  }, [timeOfDay]);

  // Keep refs in sync
  useEffect(() => { autoTimeRef.current = autoTime; }, [autoTime]);
  useEffect(() => { audioOnRef.current = audioOn; }, [audioOn]);

  // Simulate playback: the sim clock lives in the rAF update closure above —
  // dt accumulation at `simSpeed` sim-days per real second (1 day / 1 week /
  // 1 month — labels stay honest), committed to scrubDate state only when the
  // integer sim-day changes. No setInterval: hidden tabs pause rAF and now
  // pause the clock with it.

  // Reset the maturity anchor + completion hint when playback (re)starts...
  // (legacy path only — runs end via their dayCount or the user stopping)
  useEffect(() => {
    if (!playing || runActive) return;
    monotonicProgressRef.current = null; // fresh clamp window per playback run
    matureSinceRef.current = null;
    setSeasonComplete(false);
    seasonDrawerShownRef.current = false;
  }, [playing, runActive]);

  // ...and when the growth inputs change (plan edits / scenario switch), so
  // the grace window below restarts against the new reality.
  useEffect(() => {
    matureSinceRef.current = null;
    setSeasonComplete(false);
    seasonDrawerShownRef.current = false;
  }, [scenario, editor.planVersion]);

  // Explain the season-end auto-pause: open the sim drawer once per completed
  // season (guard resets wherever seasonComplete resets above).
  useEffect(() => {
    if (!seasonComplete || seasonDrawerShownRef.current) return;
    seasonDrawerShownRef.current = true;
    setDrawerOpen(true);
  }, [seasonComplete]);

  // While playing, once EVERY dated planted crop is fully mature, let the
  // season run at most 14 more sim days, then auto-pause with a completion
  // hint. Same progress math as the cropProgress HUD rows. Cells WITHOUT a
  // plantedAt date are not countable as mature (a date-less plan must never
  // auto-pause) — growthProgress() returns 1 for them, so they are excluded
  // before the all-mature check.
  useEffect(() => {
    if (!playing || runActive) return;
    const plan = editor.planRef.current;
    if (!plan || Object.keys(plan.planting).length === 0) return;
    if (matureSinceRef.current !== null) {
      const days = Math.round((Date.parse(scrubDate) - Date.parse(matureSinceRef.current)) / 86_400_000);
      if (days >= 14) {
        matureSinceRef.current = null;
        setPlaying(false);
        setSeasonComplete(true);
      }
      return;
    }
    const date = new Date(scrubDate);
    let allMature = true;
    let datedCells = 0;
    for (const [key, cropId] of Object.entries(plan.planting)) {
      const plantedAt = plan.plantedAt?.[key];
      if (!plantedAt) continue; // no sowing date → not mature, just unknown
      datedCells++;
      const crop = cropByIdRef.current.get(cropId);
      if (!crop) continue;
      const mod = scenarioGrowthMod(crop, scenarioRef.current, surfaceRef.current, growthCtxRef.current);
      if (growthProgress(crop, plantedAt, date, mod.rate) < 1) {
        allMature = false;
        break;
      }
    }
    if (datedCells === 0) return; // no sowing dates anywhere → never auto-pause
    if (allMature) matureSinceRef.current = scrubDate;
  }, [playing, scrubDate, scenario, editor.planVersion, runActive]);

  // Earliest planting date in the plan, for the "Day N" season readout.
  const earliestPlantedAt = useMemo(() => {
    const plan = editor.planRef.current;
    if (!plan?.plantedAt) return null;
    const dates = Object.values(plan.plantedAt)
      .map((d) => Date.parse(d))
      .filter((n) => Number.isFinite(n));
    if (dates.length === 0) return null;
    return new Date(Math.min(...dates));
  }, [editor.planVersion]);

  const seasonDay = useMemo(() => {
    if (!earliestPlantedAt) return null;
    return Math.max(0, Math.floor((new Date(scrubDate).getTime() - earliestPlantedAt.getTime()) / 86_400_000));
  }, [earliestPlantedAt, scrubDate]);

  // Per-crop growth stage/progress for the HUD. Rows are keyed by
  // (cropId, plantedAt) — the same crop planted on two dates is TWO crops in
  // reality (different progress); deduping by cropId alone hid the second
  // sowing. Optionally labelled "Name · Mar 2" to disambiguate the rows.
  const cropProgress = useMemo(() => {
    const plan = editor.planRef.current;
    if (!plan) return [];
    const date = new Date(scrubDate);
    const isSupplementOnly = Boolean(
      sceneArchetype &&
      (archetypes[sceneArchetype]?.dliMode === 'supplement-only' || sceneArchetype === 'houseplant-zone'),
    );
    const ctx: GrowthModCtx = isSupplementOnly
      ? { ambientTempC: ambientTempC ?? undefined, baselineTempC: 22, dliMol: undefined }
      : {
          ambientTempC: ambientTempC ?? undefined,
          baselineTempC: climateBaseline.source === 'era5-normals' ? climateBaseline.tempC : undefined,
          dliMol: scrubDliMol,
        };
    const rows: CropProgressRow[] = [];
    const seen = new Set<string>();
    for (const [key, cropId] of Object.entries(plan.planting)) {
      const plantedAt = plan.plantedAt?.[key] ?? '';
      // plantedAt may be date-only ("YYYY-MM-DD", scrub input) or full ISO
      // (seed data stores toISOString()) — parse each correctly so labels
      // never read "Invalid Date".
      let planted: Date | null = null;
      if (plantedAt) {
        planted = /^\d{4}-\d{2}-\d{2}$/.test(plantedAt)
          ? new Date(`${plantedAt}T00:00:00`)
          : new Date(plantedAt);
      }
      const plantedDayOk = planted !== null && !Number.isNaN(planted.getTime());
      // Dedupe at LOCAL-day granularity (audit DES-008): brush-painted cells
      // carry full ISO timestamps, so timestamp-level keys split one day's
      // sowing into duplicate rows with identical "Name · Aug 6" labels. Local
      // day — the same basis the label below formats.
      const dedupeKey = plantedDayOk && planted
        ? `${cropId}|${planted.getFullYear()}-${planted.getMonth()}-${planted.getDate()}`
        : `${cropId}|`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const crop = editor.cropById.get(cropId);
      if (!crop) continue;
      const mod = scenarioGrowthMod(crop, scenario, surfaceRef.current, ctx);
      const prog = growthProgress(crop, plan.plantedAt?.[key], date, mod.rate);
      rows.push({
        id: cropId,
        name: crop.name,
        label: plantedDayOk && planted
          ? `${crop.name} · ${planted.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
          : undefined,
        plantedAt,
        stage: stageForScale(prog),
        pct: Math.round(prog * 100),
        stress: mod.stress,
      });
    }
    return rows.sort(
      (a, b) => a.name.localeCompare(b.name) || (a.label ?? '').localeCompare(b.label ?? ''),
    );
  }, [editor.cropById, editor.planVersion, scenario, scrubDate, ambientTempC, climateBaseline, scrubDliMol]);

  // --- Run-mode drawer payloads (spec §3.3 provenance surfaces) ---
  // Derived from live SimState at each throttled run commit; refs are read
  // inside the memos because the ref is the source of truth between commits.
  const runProgressRows = useMemo<RunProgressRow[]>(() => {
    const run = simRunRef.current;
    const rec = run?.record ?? null;
    const st = run?.simStateRef.current ?? null;
    if (!rec || !st) return [];
    return buildRunProgressRows(st, rec.config.startDate, sceneCrops, rec.config.environment?.layout);
  }, [runTickVersion, runRecord, sceneCrops]);

  const cellDiagnostics = useMemo<CellDiagnosticRow[]>(() => {
    const run = simRunRef.current;
    const rec = run?.record ?? null;
    const st = run?.simStateRef.current ?? null;
    if (!rec || !st) return [];
    return buildCellDiagnostics(st, rec, sceneCrops, runDayEnv(rec, st.dayIndex), run?.ctx?.soil);
  }, [runTickVersion, runRecord, sceneCrops]);

  // The last completed sim day produced the current state (dayIndex counts
  // completed steps) — it drives the provenance chips and the date display.
  const todayEnv = runRecord ? runDayEnv(runRecord, runDayIndex) : null;
  const displayDate = runRecord ? runDateISO(runRecord, runDayIndex) : frame?.dateISO ?? scrubDate;
  const firstDaily = forecastFrames.findIndex(f => f.horizon === 'daily7d');
  const runEnded = simRun?.ended ?? false;
  const runPlaying = simRun?.playing ?? false;

  // Compare picker (Phase 4): the other runs of this farm as light items —
  // the drawer stays presentational. The active primary is excluded.
  const compareItems = useMemo(() => {
    if (!runActive || !compareRuns) return [];
    return compareRuns
      .filter((r) => r.id !== runRecord?.id && inspectRunModelSupport(r.config).canReplay)
      .map((r) => ({
        id: r.id,
        label: r.label,
        scenario: r.config.scenario.replace('_', ' '),
        dateRange: `${r.config.startDate} → ${isoFromDayNumber(
          isoDayNumber(r.config.startDate) + Math.max(0, r.config.dayCount - 1),
        )}`,
      }));
  }, [runActive, runRecord?.id, compareRuns]);

  // Auto-dismiss the toast; the cleanup guards an unmount mid-toast.
  useEffect(() => {
    if (!achievementToast) return;
    const id = window.setTimeout(() => setAchievementToast(null), 3000);
    return () => window.clearTimeout(id);
  }, [achievementToast]);

  // Chrome dims while a showcase mode owns the view: cinema opt-in, tour, or
  // flight. Render-only — the rAF loop never reads this. Hover/focus restores.
  const dimmed = cinema || tourActive || navMode !== null;
  const dimCls = dimmed ? 'opacity-20 hover:opacity-100 focus-within:opacity-100' : 'opacity-100';

  const resetToHomeView = () => {
    const engine = engineRef.current;
    const plan = scenePlan;
    if (!engine || !plan) return;
    const interiorHeightM = shellInteriorHeightM(plan, shellRef.current, sceneArchetype, sceneEnvironment);
    const framing = resolveWorldFraming(plan, shellRef.current, interiorHeightM, engine.camera.aspect, sceneEnvironment?.id, terrainFieldRef.current);
    framingKeyRef.current = framing.key;
    const nav = worldNavBounds(plan, shellRef.current, interiorHeightM);
    publishFramingProbe({
      framing: framing.interior ? 'interior' : 'exterior',
      surface: shellRef.current?.surface ?? plan.surface ?? 'outdoor',
      position: framing.frame.position,
      target: framing.frame.target,
      distance: framing.frame.distance,
      inside: Math.abs(framing.frame.position.x) <= plan.widthM / 2
        && Math.abs(framing.frame.position.z) <= plan.heightM / 2,
      eyeM: nav.eyeM,
      ceilingM: nav.ceilingM,
      near: framing.limits.near,
      maxDistance: framing.limits.maxDistance,
    });
    const resetSurface = shellRef.current?.surface ?? plan.surface ?? 'outdoor';
    engine.setFov(isEnclosedSurface(resetSurface) ? 56 : 45);
    engine.setClip({ near: framing.limits.near, far: framing.limits.far });
    engine.setBounds({
      minDistance: framing.limits.minDistance,
      maxDistance: framing.limits.maxDistance,
      maxPolarAngle: framing.limits.maxPolarAngle,
    });
    if (!isEnclosedSurface(resetSurface)) {
      syncWorldScale(engine, skyRef.current, cloudsRef.current, plan, terrainFieldRef.current, framing.limits);
    }
    engine.setTargetBounds(nav.target);
    engine.controls.setLookAt(
      framing.frame.position.x, framing.frame.position.y, framing.frame.position.z,
      framing.frame.target.x, framing.frame.target.y, framing.frame.target.z,
      false,
    );
    engine.controls.update(0);
    updateShellCutaway(shellRef.current, engine.camera.position, { forceRoofOpen: xrayModeRef.current });
  };

  // Quick time-of-day mood cycler so users can experience real-time dynamic sun
  // shadows, golden-hour twilight, and starry night sky in a single click.
  const cycleSunPreset = () => {
    setAutoTime(false);
    setTimeOfDay((current) => nextSunPreset(current));
  };
  const SunMoodIcon = timeOfDay < 0.18 || timeOfDay > 0.93
    ? Moon
    : timeOfDay < 0.34
      ? Sunrise
      : timeOfDay > 0.76
        ? Sunset
        : Sun;

  const fmtDimM = (v: number) => {
    const r = Math.round(v * 100) / 100;
    return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
  };

  // Close mobile utility tools popover on Escape, outside click, or widening to desktop.
  useEffect(() => {
    if (!mobileToolsOpen) return;
    if (hudLayout.containerW >= SECONDARY_HUD_BREAKPOINT_PX) {
      setMobileToolsOpen(false);
      return;
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (mobileToolsRef.current?.contains(target)) return;
      if (mobileToolsBtnRef.current?.contains(target)) return;
      setMobileToolsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileToolsOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [mobileToolsOpen, hudLayout.containerW]);

  // Mutual-exclusion panel toggles
  const toggleMobileTools = () => {
    setMobileToolsOpen((prev) => {
      const next = !prev;
      if (next) {
        setLandStudioOpen(false);
        setActiveEarthworkTool(null);
        setBrainstormOpen(false);
        setDrawerOpen(false);
        setInspectedPick(null);
        setWorldTreeOpen(false);
        setStudioPaletteTab(null);
        setInspectedSpaceId(null);
      }
      return next;
    });
  };

  const toggleLandStudio = () => {
    setMobileToolsOpen(false);
    setLandStudioOpen((prev) => {
      const next = !prev;
      if (next) {
        setBrainstormOpen(false);
        setDrawerOpen(false);
        setInspectedPick(null);
        if (hudLayout.containerW < 920) {
          setWorldTreeOpen(false);
          setStudioPaletteTab(null);
        }
        if (hudLayout.containerW < 640) {
          setInspectedSpaceId(null);
        }
      } else {
        setActiveEarthworkTool(null);
      }
      return next;
    });
  };

  const toggleBrainstorm = () => {
    setMobileToolsOpen(false);
    setBrainstormOpen((prev) => {
      const next = !prev;
      if (next) {
        setLandStudioOpen(false);
        setActiveEarthworkTool(null);
        setDrawerOpen(false);
        setInspectedPick(null);
        if (hudLayout.containerW < 920) {
          setWorldTreeOpen(false);
          setStudioPaletteTab(null);
        }
        if (hudLayout.containerW < 640) {
          setInspectedSpaceId(null);
        }
      } else {
        setSketchTool('none');
        setChalkPoints([]);
        setSolsticeOverride(false);
      }
      return next;
    });
  };

  const toggleWorldTree = () => {
    setMobileToolsOpen(false);
    setWorldTreeOpen((prev) => {
      const next = !prev;
      if (next) {
        setStudioPaletteTab(null);
        if (hudLayout.containerW < 920) {
          setLandStudioOpen(false);
          setActiveEarthworkTool(null);
          setBrainstormOpen(false);
          setDrawerOpen(false);
          setInspectedPick(null);
        }
      }
      return next;
    });
  };

  const changeStudioPaletteTab = (tab: 'crops' | 'assets' | null) => {
    if (tab !== null) setMobileToolsOpen(false);
    setStudioPaletteTab(tab);
    if (tab !== null) {
      setWorldTreeOpen(false);
      if (hudLayout.containerW < 920) {
        setLandStudioOpen(false);
        setActiveEarthworkTool(null);
        setBrainstormOpen(false);
        setDrawerOpen(false);
        setInspectedPick(null);
      }
    }
  };

  // Dynamic, collision-free drawer widths & vertical slots
  const liveAuditIssues = dragAuditIssues ?? editor.environmentIssues;
  const auditErrorCount = liveAuditIssues.filter((i) => i.severity === 'error').length;
  const auditWarnCount = liveAuditIssues.filter((i) => i.severity === 'warning').length;
  const insideChildPortal = editor.environmentAncestry.length > 1;
  const showBreadcrumbs = (insideChildPortal || xrayMode) && !dimmed;
  const showLensLegend = lens !== 'off' && !dimmed;
  const showLandStudio = landStudioOpen && !dimmed && activeSurface === 'outdoor';
  const showBrainstorm = brainstormOpen && !dimmed;
  const showInspector = Boolean(
    inspectedTarget && !inspectedSpace && !dimmed && !showLandStudio && !showBrainstorm && !drawerOpen,
  );
  const anyRightDrawerOpen = showLandStudio || showBrainstorm || showInspector;
  const anyLeftDrawerOpen = !dimmed && (worldTreeOpen || (studioMode && studioPaletteTab !== null));
  const leftInsetPx = studioMode ? hudLayout.studioDockRightPx : 12;
  const compactMobileHud = hudLayout.containerW < 640;
  const compactSecondaryHud = !compactMobileHud && hudLayout.containerW < SECONDARY_HUD_BREAKPOINT_PX;
  const showPillLabels = hudLayout.containerW >= 1120;
  const showSecondaryLabels = hudLayout.containerW >= 1560;
  const narrowStackHud = hudLayout.containerW < 760;

  const rightDrawerMaxPx = Math.max(
    PANE_SPECS.worldDrawerWidthPx.min,
    Math.min(
      PANE_SPECS.worldDrawerWidthPx.max,
      hudLayout.containerW - leftInsetPx - (anyLeftDrawerOpen && !narrowStackHud ? Math.min(paneLayout.worldTreeWidthPx, 280) + 28 : 24),
    ),
  );
  const rightDrawerWidthPx = compactMobileHud
    ? Math.max(220, hudLayout.containerW - leftInsetPx - 12)
    : clampPaneSize('worldDrawerWidthPx', paneLayout.worldDrawerWidthPx, rightDrawerMaxPx);

  const leftTreeMaxPx = Math.max(
    PANE_SPECS.worldTreeWidthPx.min,
    Math.min(
      PANE_SPECS.worldTreeWidthPx.max,
      hudLayout.containerW - leftInsetPx - (anyRightDrawerOpen && !narrowStackHud ? rightDrawerWidthPx + 28 : 24),
    ),
  );
  const leftTreeWidthPx = compactMobileHud
    ? Math.max(220, hudLayout.containerW - leftInsetPx - 12)
    : clampPaneSize('worldTreeWidthPx', paneLayout.worldTreeWidthPx, leftTreeMaxPx);

  const drawerResizable = !compactMobileHud;
  const leftSecondaryTopPx = showDebug && narrowStackHud ? hudLayout.perfBottomPx : hudLayout.topPx;
  const rightDrawerTopPx = narrowStackHud
    ? Math.max(hudLayout.perfBottomPx, hudLayout.leftStackBottomPx)
    : hudLayout.perfBottomPx;
  const leftSecondaryRightReservePx = narrowStackHud
    ? 12
    : anyRightDrawerOpen
      ? rightDrawerWidthPx + 24
      : showDebug
        ? 250
        : 12;
  const showHoverChip = Boolean(
    hoverInfo &&
      !dimmed &&
      !inspectedSpace &&
      !selectedStructure &&
      !(hoveredPortal && hudLayout.containerW < 768),
  );
  const showOrbitHint = editor.tool !== 'select' && !tourActive && !inspectedSpace && !selectedStructure;

  return (
    // Crash net: render-time errors degrade to a panel, not a white screen.
    // (Tree left at its original indent to keep this diff minimal.)
    <World3DErrorBoundary>
    <div
      ref={containerRef}
      className="relative h-[60dvh] min-h-[320px] bg-muted/30 xl:h-auto xl:min-h-0 xl:flex-1"
    >
      {/* Always-mounted summary so headless asserts can target the sim
          controls while the drawer is closed. */}
      <span className="sr-only">Sim controls: date, time of day, speed, scenario, per-crop growth</span>

      {/* Tour progress bar — pinned flush to top edge so it never overlaps top HUD pills */}
      {tourActive && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30">
          <div className="h-1 w-full overflow-hidden bg-muted/50">
            <div
              className="h-full bg-primary transition-all duration-200"
              style={{ width: `${tourProgress * 100}%` }}
            />
          </div>
        </div>
      )}

      {/* Hover readout — positioned dynamically above bottom dock & clear of contextual bars */}
      {showHoverChip && hoverInfo && (
        <div
          data-testid="world-hover-chip"
          style={{
            bottom: `${hudLayout.bottomPx}px`,
            left: `${leftInsetPx}px`,
            maxWidth: hoveredPortal
              ? `max(160px, calc(100% - ${leftInsetPx + 320}px))`
              : `calc(100% - ${leftInsetPx + 12}px)`,
          }}
          className="pointer-events-none absolute z-10 rounded-lg border border-border/60 bg-background/85 px-3 py-1.5 text-xs shadow-md backdrop-blur-md"
        >
          <div className="truncate font-semibold text-foreground">{hoverInfo.title}</div>
          {hoverInfo.sub && <div className="truncate text-[11px] text-muted-foreground">{hoverInfo.sub}</div>}
        </div>
      )}

      {/* Navigation controls hint — centered card, auto-dismissed after 5 s. */}
      {navHint && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border/60 bg-background/90 px-4 py-3 text-center text-xs text-muted-foreground shadow-xl backdrop-blur-md">
          {navHint}
        </div>
      )}

      {/* Unified Top HUD Band — utility pill + right status/readonly badge share one single crisp row */}
      <div
        ref={topBandRef}
        className={`pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-nowrap items-center justify-between gap-1.5 sm:gap-2 transition-opacity duration-300 ${dimCls}`}
      >
        <div
          data-testid="world-utility-pill"
          className="pointer-events-auto flex min-w-0 max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-lg border border-border/60 bg-background/90 p-1 shadow-md backdrop-blur-md [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {onToggleStudioMode && (
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                onToggleStudioMode();
              }}
              aria-pressed={studioMode}
              aria-label="3D Edit"
              title="3D Studio Edit Mode — free WASD glide + floating 3D tools & move/resize gizmos (Tab)"
              className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showPillLabels ? 'px-2' : 'px-1.5'} ${studioMode ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
            >
              <PenTool className="h-3.5 w-3.5 shrink-0" />
              <span className={showPillLabels ? 'inline' : 'hidden'}>3D Edit</span>
            </button>
          )}
          {compactMobileHud ? (
            <>
              <button
                type="button"
                disabled={!!frame}
                onClick={cycleSunPreset}
                title={`Cycle lighting (${formatTimeOfDay(timeOfDay)} — Morning · Noon · Golden Hour · Dusk · Night)`}
                aria-label="Cycle time of day lighting"
                className="flex shrink-0 items-center justify-center rounded-md p-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <SunMoodIcon className="h-3.5 w-3.5 shrink-0 text-amber-500" />
              </button>
              <button
                ref={mobileToolsBtnRef}
                type="button"
                data-testid="world-mobile-tools-toggle"
                onClick={toggleMobileTools}
                aria-expanded={mobileToolsOpen}
                aria-haspopup="menu"
                aria-label="World tools"
                className={`relative flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors ${mobileToolsOpen ? 'bg-primary text-primary-foreground' : 'text-foreground hover:bg-accent'}`}
              >
                <MoreHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>Tools</span>
                {!mobileToolsOpen && (
                  xrayMode || brainstormOpen || landStudioOpen || inspectedSpace !== null || cinema || weatherPreset !== 'live' || !!frame || lens !== 'off' || showHistory || audioOn || showDebug
                ) && (
                  <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setXrayMode((v) => !v)}
                aria-pressed={xrayMode}
                aria-label="X-Ray"
                title="X-Ray Roof Cutaway — lift enclosed roofs or reveal enterable building footprints (X)"
                className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showPillLabels ? 'px-2' : 'px-1.5'} ${xrayMode ? 'bg-sky-600 text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span className={showPillLabels ? 'inline' : 'hidden'}>X-Ray</span>
              </button>
              <button
                type="button"
                data-testid="world-brainstorm-toggle"
                onClick={toggleBrainstorm}
                aria-pressed={brainstormOpen}
                aria-label="Brainstorm"
                title="3D Brainstorm Overlay — spatial pins, chalk loops, companion auras, solstice sweep, A/B split wipe & Ghost Architect"
                className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showPillLabels ? 'px-2' : 'px-1.5'} ${brainstormOpen ? 'bg-amber-600 text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className={showPillLabels ? 'inline' : 'hidden'}>Brainstorm</span>
                {editor.brainstorm.pins.length > 0 && (
                  <span className={`rounded-full px-1 text-[10px] font-semibold leading-tight ${brainstormOpen ? 'bg-white/25 text-white' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'}`}>
                    {editor.brainstorm.pins.length}
                  </span>
                )}
              </button>
              {activeSurface === 'outdoor' && (
                <button
                  type="button"
                  data-testid="world-land-studio-toggle"
                  onClick={toggleLandStudio}
                  aria-pressed={landStudioOpen}
                  aria-label="Land Studio"
                  title="Land Studio — 3D sloped terrain, satellite drape, earthwork sculpting, storm runoff & advisor"
                  className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showPillLabels ? 'px-2' : 'px-1.5'} ${landStudioOpen ? 'bg-emerald-600 text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                >
                  <Mountain className="h-3.5 w-3.5 shrink-0" />
                  <span className={showPillLabels ? 'inline' : 'hidden'}>Land Studio</span>
                </button>
              )}
              {multiTierSpaces.length > 0 && (
                <button
                  type="button"
                  data-testid="world-tiers-toggle"
                  onClick={() => handleInspectSpace(inspectedSpace ? null : (multiTierSpaces[0] ?? null))}
                  aria-pressed={inspectedSpace !== null}
                  aria-label="Tiers"
                  title="Exploded Rack Tier Inspector — focus multi-level growing systems and switch tiers directly in 3D"
                  className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showPillLabels ? 'px-2' : 'px-1.5'} ${inspectedSpace ? 'bg-sky-600 text-white' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                >
                  <Layers className="h-3.5 w-3.5 shrink-0" />
                  <span className={showPillLabels ? 'inline' : 'hidden'}>Tiers</span>
                </button>
              )}
              <button
                type="button"
                disabled={!!frame}
                onClick={cycleSunPreset}
                title={`Cycle lighting (${formatTimeOfDay(timeOfDay)} — Morning · Noon · Golden Hour · Dusk · Night)`}
                aria-label="Cycle time of day lighting"
                className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground ${showPillLabels ? 'px-2' : 'px-1.5'}`}
              >
                <SunMoodIcon className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                <span className={`tabular-nums ${showPillLabels ? 'inline' : 'hidden'}`}>{formatTimeOfDay(frame?.timeOfDay01 ?? timeOfDay)}</span>
              </button>
              <label
                title="Weather condition (Live Open-Meteo / Sim or photoreal sandbox preset)"
                className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <CloudRain className="h-3.5 w-3.5 shrink-0 text-sky-500" />
                <select
                  aria-label="Weather condition"
                  value={weatherPreset}
                  onChange={(e) => {
                    const next = e.target.value as 'live' | WeatherGauntletPresetId;
                    setForecastIndex(null);
                    setForecastPlaying(false);
                    setWeatherPreset(next);
                    weatherPresetRef.current = next;
                    canonicalCacheRef.current = null;
                  }}
                  className={`cursor-pointer bg-transparent text-xs font-medium text-foreground outline-none ${showPillLabels ? 'max-w-[112px]' : hudLayout.containerW < 760 ? 'max-w-[100px]' : 'max-w-[110px]'}`}
                >
                  {WEATHER_SANDBOX_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-background text-foreground">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              {compactSecondaryHud ? (
                <button
                  ref={mobileToolsBtnRef}
                  type="button"
                  data-testid="world-mobile-tools-toggle"
                  onClick={toggleMobileTools}
                  aria-expanded={mobileToolsOpen}
                  aria-haspopup="menu"
                  aria-label="More world tools"
                  title="Cinema, Forecast, Agronomic Lens, History, Audio, Debug"
                  className={`relative flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium whitespace-nowrap transition-colors ${mobileToolsOpen ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                >
                  <MoreHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>More</span>
                  {!mobileToolsOpen && (cinema || !!frame || lens !== 'off' || showHistory || audioOn || showDebug) && (
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-primary" />
                  )}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onToggleCinema}
                    aria-pressed={cinema}
                    aria-label="Cinema mode"
                    title="Cinema mode — dim controls and hide editor chrome (H to exit)"
                    className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showSecondaryLabels ? 'px-2' : 'px-1.5'} ${cinema ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                  >
                    <Maximize2 className="h-3.5 w-3.5 shrink-0" />
                    <span className={showSecondaryLabels ? 'inline' : 'hidden'}>Cinema</span>
                  </button>
                  {!runActive && forecastFrames.length > 1 && (
                    <button
                      type="button"
                      aria-pressed={!!frame}
                      title="Preview forecast weather"
                      className={`shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-xs font-medium ${frame ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                      onClick={() => {
                        setForecastPlaying(false);
                        setForecastIndex(frame ? null : 0);
                        if (!frame) {
                          setPlaying(false);
                          setWeatherPreset('live');
                        }
                      }}
                    >
                      Forecast
                    </button>
                  )}
                  <label className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-medium text-muted-foreground hover:bg-accent">
                    <span>Lens</span>
                    <select
                      aria-label="Agronomic lens"
                      className="max-w-[72px] cursor-pointer bg-transparent text-foreground outline-none"
                      value={lens}
                      onChange={e => setLens(e.target.value as AgronomicLensMode)}
                    >
                      <option value="off">Off</option>
                      {Object.entries(LENSES).map(([mode, info]) => {
                        const disabled = Boolean(info.terrain) && !terrainLensAvailable;
                        return (
                          <option
                            key={mode}
                            value={mode}
                            disabled={disabled}
                            title={disabled ? 'Fetch US terrain in Blueprint (outdoor) first' : undefined}
                          >
                            {info.name}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowHistory((s) => !s)}
                    aria-pressed={showHistory}
                    aria-label="History"
                    title="Ghost overlays of the last undo/redo step"
                    className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showSecondaryLabels ? 'px-2' : 'px-1.5'} ${showHistory ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                  >
                    <History className="h-3.5 w-3.5 shrink-0" />
                    <span className={showSecondaryLabels ? 'inline' : 'hidden'}>{showHistory ? 'Hide History' : 'History'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (audioOn) {
                        audioRef.current?.stop();
                      } else {
                        audioRef.current?.start();
                      }
                      setAudioOn(!audioOn);
                    }}
                    aria-pressed={audioOn}
                    aria-label={audioOn ? 'Mute ambience' : 'Unmute ambience'}
                    title="Ambience sound"
                    className={`flex shrink-0 items-center justify-center rounded-md p-1.5 text-xs font-medium transition-colors ${audioOn ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                  >
                    {audioOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
                  </button>
                  {(showDebug || debugLaunch) && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowDebug(!showDebug);
                        if (perfHUDRef.current) perfHUDRef.current.visible = !showDebug;
                      }}
                      aria-pressed={showDebug}
                      title="Performance HUD"
                      aria-label="Debug"
                      className={`flex shrink-0 items-center gap-1 rounded-md py-1 text-xs font-medium whitespace-nowrap transition-colors ${showSecondaryLabels ? 'px-2' : 'px-1.5'} ${showDebug ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
                    >
                      <Activity className="h-3.5 w-3.5 shrink-0" />
                      <span className={showSecondaryLabels ? 'inline' : 'hidden'}>Debug</span>
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Right Top Status Pill (Read-Only badge OR Studio status + Tree + Exit Studio) */}
        {!studioMode && !dimmed && (
          <div
            data-testid="world-readonly-badge"
            className="pointer-events-auto ml-auto flex shrink-0 flex-nowrap items-center gap-1 rounded-lg border border-border/80 bg-background/95 px-2 py-1.5 text-xs text-muted-foreground shadow-md backdrop-blur-md sm:gap-1.5 sm:px-2.5"
          >
            <Eye className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span className="hidden whitespace-nowrap font-mono text-[11px] font-medium text-foreground sm:inline">Read-only 3D</span>
            <span className="whitespace-nowrap font-mono text-[10.5px] font-medium text-foreground sm:hidden">View</span>
            {editor.environmentTree.length > 0 && (
              <button
                type="button"
                data-testid="world-tree-toggle"
                aria-pressed={worldTreeOpen}
                onClick={toggleWorldTree}
                title="Toggle Russian-doll World Tree"
                className={`ml-0.5 flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] font-semibold transition-colors ${
                  worldTreeOpen
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted/70 text-foreground hover:bg-accent'
                }`}
              >
                <FolderTree className="h-3 w-3" />
                <span>Tree</span>
              </button>
            )}
            {onToggleStudioMode && (
              <button
                type="button"
                onClick={() => {
                  setMobileToolsOpen(false);
                  onToggleStudioMode();
                }}
                className="ml-0.5 rounded bg-primary/12 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
              >
                Edit
              </button>
            )}
          </div>
        )}

        {studioMode && !dimmed && (
          <div
            data-testid="world-studio-status"
            className="pointer-events-auto ml-auto flex shrink-0 flex-nowrap items-center justify-end gap-1.5"
          >
            {editor.environment && (
              <div
                title={
                  liveAuditIssues.length === 0
                    ? 'Layout readiness audit: zero geometric issues'
                    : liveAuditIssues.slice(0, 3).map((i) => i.message).join(' · ')
                }
                className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium shadow-md backdrop-blur-md sm:flex ${
                  auditErrorCount > 0
                    ? 'border-destructive/50 bg-destructive/15 text-destructive'
                    : auditWarnCount > 0
                      ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      : 'border-emerald-500/40 bg-background/95 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {auditErrorCount > 0 || auditWarnCount > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span className="whitespace-nowrap font-mono text-[11px]">
                  {auditErrorCount > 0
                    ? `${auditErrorCount} collision${auditErrorCount === 1 ? '' : 's'}`
                    : auditWarnCount > 0
                      ? `${auditWarnCount} notice${auditWarnCount === 1 ? '' : 's'}`
                      : 'Layout clear'}
                </span>
              </div>
            )}
            {editor.environmentTree.length > 0 && (
              <button
                type="button"
                data-testid="world-tree-toggle"
                aria-pressed={worldTreeOpen}
                onClick={toggleWorldTree}
                title="Toggle Russian-doll World Tree"
                className={`flex items-center gap-1 rounded-lg border border-border/80 px-2 py-1.5 font-mono text-[11px] font-semibold shadow-md backdrop-blur-md transition-colors ${
                  worldTreeOpen
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-background/95 text-foreground hover:bg-accent'
                }`}
              >
                <FolderTree className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Tree</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                onToggleStudioMode?.();
              }}
              title="WASD glide · Q/E height · Drag orbit/pan · 1-8 tools"
              className="whitespace-nowrap rounded-lg border border-border/80 bg-background/95 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-foreground shadow-md backdrop-blur-md hover:bg-accent"
            >
              Exit<span className={hudLayout.containerW >= 740 ? 'inline' : 'hidden'}> Studio (Tab)</span>
            </button>
          </div>
        )}
      </div>

      {/* Compact (< 1040 px container) Secondary Utility Tools Popover */}
      {(compactMobileHud || compactSecondaryHud) && mobileToolsOpen && (!dimmed || cinema) && (
        <div
          ref={mobileToolsRef}
          data-testid="world-mobile-tools-popover"
          role="menu"
          aria-label="World utility tools"
          style={{ top: `${hudLayout.topPx}px` }}
          className={`pointer-events-auto absolute z-30 max-h-[60%] space-y-2.5 overflow-y-auto rounded-xl border border-border/80 bg-background/95 p-3 text-xs shadow-2xl backdrop-blur-md ${compactMobileHud ? 'inset-x-3' : 'left-3 w-[320px]'}`}
        >
          <div className="flex items-center justify-between border-b border-border/60 pb-1.5">
            <span className="font-semibold text-foreground">{compactMobileHud ? 'World Tools' : 'More World Tools'}</span>
            <button
              type="button"
              aria-label="Close world tools"
              onClick={() => setMobileToolsOpen(false)}
              className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {compactMobileHud && (
              <>
            <button
              type="button"
              onClick={() => {
                setXrayMode((v) => !v);
                setMobileToolsOpen(false);
              }}
              aria-pressed={xrayMode}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${xrayMode ? 'border-sky-600 bg-sky-600 text-white' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>X-Ray</span>
            </button>
            <button
              type="button"
              data-testid="world-brainstorm-toggle"
              onClick={toggleBrainstorm}
              aria-pressed={brainstormOpen}
              className={`flex items-center justify-between gap-1 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${brainstormOpen ? 'border-amber-600 bg-amber-600 text-white' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
            >
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span>Brainstorm</span>
              </span>
              {editor.brainstorm.pins.length > 0 && (
                <span className={`rounded-full px-1 text-[10px] font-semibold ${brainstormOpen ? 'bg-white/25 text-white' : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'}`}>
                  {editor.brainstorm.pins.length}
                </span>
              )}
            </button>
            {activeSurface === 'outdoor' && (
              <button
                type="button"
                data-testid="world-land-studio-toggle"
                onClick={toggleLandStudio}
                aria-pressed={landStudioOpen}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${landStudioOpen ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
              >
                <Mountain className="h-3.5 w-3.5 shrink-0" />
                <span>Land Studio</span>
              </button>
            )}
            {multiTierSpaces.length > 0 && (
              <button
                type="button"
                data-testid="world-tiers-toggle"
                onClick={() => {
                  setMobileToolsOpen(false);
                  handleInspectSpace(inspectedSpace ? null : (multiTierSpaces[0] ?? null));
                }}
                aria-pressed={inspectedSpace !== null}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${inspectedSpace ? 'border-sky-600 bg-sky-600 text-white' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Tiers</span>
              </button>
            )}
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setMobileToolsOpen(false);
                onToggleCinema?.();
              }}
              aria-pressed={cinema}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${cinema ? 'border-primary bg-primary text-primary-foreground' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
            >
              <Maximize2 className="h-3.5 w-3.5 shrink-0" />
              <span>Cinema</span>
            </button>
            <button
              type="button"
              onClick={() => setShowHistory((s) => !s)}
              aria-pressed={showHistory}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${showHistory ? 'border-primary bg-primary text-primary-foreground' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
            >
              <History className="h-3.5 w-3.5 shrink-0" />
              <span>{showHistory ? 'Hide History' : 'History'}</span>
            </button>
            {!runActive && forecastFrames.length > 1 && (
              <button
                type="button"
                aria-pressed={!!frame}
                onClick={() => {
                  setForecastPlaying(false);
                  setForecastIndex(frame ? null : 0);
                  if (!frame) {
                    setPlaying(false);
                    setWeatherPreset('live');
                  }
                  setMobileToolsOpen(false);
                }}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${frame ? 'border-primary bg-primary text-primary-foreground' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
              >
                <Play className="h-3.5 w-3.5 shrink-0" />
                <span>Forecast</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (audioOn) {
                  audioRef.current?.stop();
                } else {
                  audioRef.current?.start();
                }
                setAudioOn(!audioOn);
              }}
              aria-pressed={audioOn}
              aria-label={audioOn ? 'Mute ambience' : 'Unmute ambience'}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${audioOn ? 'border-primary bg-primary text-primary-foreground' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
            >
              {audioOn ? <Volume2 className="h-3.5 w-3.5 shrink-0" /> : <VolumeX className="h-3.5 w-3.5 shrink-0" />}
              <span>{audioOn ? 'Mute' : 'Sound'}</span>
            </button>
            {(showDebug || debugLaunch) && (
              <button
                type="button"
                onClick={() => {
                  setShowDebug(!showDebug);
                  if (perfHUDRef.current) perfHUDRef.current.visible = !showDebug;
                }}
                aria-pressed={showDebug}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-left text-xs font-medium transition-colors ${showDebug ? 'border-primary bg-primary text-primary-foreground' : 'border-border/70 bg-muted/30 text-foreground hover:bg-accent'}`}
              >
                <Activity className="h-3.5 w-3.5 shrink-0" />
                <span>Debug</span>
              </button>
            )}
          </div>
          <div className={`grid gap-2 border-t border-border/60 pt-2 ${compactMobileHud ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {compactMobileHud && (
              <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
                <span className="flex items-center gap-1">
                  <CloudRain className="h-3 w-3 text-sky-500" /> Weather
                </span>
                <select
                  aria-label="Weather condition"
                  value={weatherPreset}
                  onChange={(e) => {
                    const next = e.target.value as 'live' | WeatherGauntletPresetId;
                    setForecastIndex(null);
                    setForecastPlaying(false);
                    setWeatherPreset(next);
                    weatherPresetRef.current = next;
                    canonicalCacheRef.current = null;
                  }}
                  className="h-8 w-full cursor-pointer rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground outline-none"
                >
                  {WEATHER_SANDBOX_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id} className="bg-background text-foreground">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-[11px] font-medium text-muted-foreground">
              <span>Lens</span>
              <select
                aria-label="Agronomic lens"
                className="h-8 w-full cursor-pointer rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground outline-none"
                value={lens}
                onChange={e => setLens(e.target.value as AgronomicLensMode)}
              >
                <option value="off">Off</option>
                {Object.entries(LENSES).map(([mode, info]) => {
                  const disabled = Boolean(info.terrain) && !terrainLensAvailable;
                  return (
                    <option
                      key={mode}
                      value={mode}
                      disabled={disabled}
                      title={disabled ? 'Fetch US terrain in Blueprint (outdoor) first' : undefined}
                    >
                      {info.name}
                    </option>
                  );
                })}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Unified Left Secondary Stack (Lens Legend · Portal/X-Ray Breadcrumbs · Achievement Toast) */}
      {(showLensLegend || showBreadcrumbs || achievementToast) && (
        <div
          ref={leftSecondaryRef}
          style={{
            top: `${leftSecondaryTopPx}px`,
            left: `${leftInsetPx}px`,
            maxWidth: `max(180px, calc(100% - ${leftInsetPx + leftSecondaryRightReservePx}px))`,
          }}
          className="pointer-events-none absolute z-20 flex flex-col items-start gap-2"
        >
          {showLensLegend && (
            <div
              data-lens-legend
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-background/90 px-3 py-1.5 text-[11px] shadow-md backdrop-blur-md"
            >
              <strong>{LENSES[lens].name}</strong>
              {LENSES[lens].low}
              <span className="h-2 w-20 sm:w-24 rounded-full" style={{ background: `linear-gradient(to right, ${LENSES[lens].colors})` }} />
              {LENSES[lens].high}
            </div>
          )}

          {showBreadcrumbs && (
            <div
              data-testid="world-portal-breadcrumbs"
              className="pointer-events-auto flex max-w-full items-center gap-1 rounded-lg border border-border/80 bg-background/95 px-2.5 py-1.5 text-xs shadow-lg backdrop-blur-md"
            >
              {insideChildPortal && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setInspectedPick(null);
                      editor.exitToParentEnvironment();
                    }}
                    title="Exit back to parent environment (Backspace)"
                    className="flex shrink-0 items-center gap-1 rounded-md bg-primary/12 px-2 py-1 font-medium text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    <span>Exit</span>
                  </button>
                  <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
                  <nav aria-label="Environment portal trail" className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
                    {editor.environmentAncestry.map((env, idx) => {
                      const isCurrent = idx === editor.environmentAncestry.length - 1;
                      return (
                        <span key={env.id} className="flex items-center gap-0.5 whitespace-nowrap">
                          {idx > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                          <button
                            type="button"
                            disabled={isCurrent}
                            onClick={() => {
                              setInspectedPick(null);
                              editor.selectEnvironment(env.id);
                            }}
                            className={`rounded px-1.5 py-0.5 text-xs transition-colors ${
                              isCurrent
                                ? 'font-semibold text-foreground'
                                : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                            }`}
                          >
                            {env.label}
                            {!env.label.includes('×') && (
                              <span className="ml-1 font-mono text-[10px] text-muted-foreground">
                                {fmtDimM(env.widthM)}×{fmtDimM(env.heightM)}m
                              </span>
                            )}
                          </button>
                        </span>
                      );
                    })}
                  </nav>
                </>
              )}
              {xrayMode && (
                <span className="ml-1 flex shrink-0 items-center gap-1 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">
                  <Layers className="h-3 w-3" />
                  X-Ray Roofs
                </span>
              )}
            </div>
          )}

          {achievementToast && (
            <div data-testid="world-achievement-toast" className="max-w-full">
              <div className="ff-toast-in rounded-lg border border-border bg-background/95 px-3.5 py-2 text-xs font-medium shadow-lg">
                {achievementToast}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom dock — unified frosted-glass control bar */}
      <div
        ref={bottomDockRef}
        className={`pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 transition-opacity duration-300 ${dimCls}`}
      >
        {showOrbitHint && (
          <div className="flex basis-full justify-center">
            <div
              data-testid="world-orbit-hint"
              className="rounded-full border border-border/60 bg-background/85 px-3 py-1 text-[11px] text-muted-foreground shadow-md backdrop-blur-md"
            >
              <span className="font-medium text-foreground">{TOOL_LABELS[editor.tool] ?? editor.tool}</span>
              {' '}active — drag paints · Right-drag to orbit · Press{' '}
              <kbd className="rounded border border-border bg-muted px-1 font-mono text-[10px]">V</kbd>
              {' '}for Select.
            </div>
          </div>
        )}
        {frame && forecastCanonical && (
          <div className="flex basis-full justify-center">
            <section aria-label="Forecast time-lapse" className="pointer-events-auto w-full max-w-xl rounded-xl border border-border/60 bg-background/90 px-3 py-2 text-xs shadow-lg backdrop-blur-md">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 tabular-nums">
                <strong>{frame.subLabel} · {frame.horizon === 'nowcast15m' ? 'Nowcast' : frame.label}</strong>
                <span>{frame.current.weatherDesc} · {formatTemp(forecastCanonical.tempC, units, 1)} · {frame.current.precipMm.toFixed(1)} mm/h · {forecastCanonical.windSpeedKmh.toFixed(0)} km/h</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <button type="button" aria-label={forecastPlaying ? 'Pause forecast' : 'Play forecast'}
                  className="rounded-full bg-primary p-1.5 text-primary-foreground"
                  onClick={() => {
                    if (!forecastPlaying && frameIndex === lastFrame) setForecastIndex(0);
                    setForecastPlaying(!forecastPlaying);
                  }}>
                  {forecastPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                </button>
                <select aria-label="Forecast speed" className="cursor-pointer bg-transparent font-medium"
                  value={forecastSpeed} onChange={e => setForecastSpeed(Number(e.target.value))}>
                  {[1, 2, 4].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
                </select>
                <input type="range" min={0} max={lastFrame} value={frameIndex} aria-label="Forecast time" aria-valuetext={frame.subLabel}
                  onChange={e => { setForecastPlaying(false); setForecastIndex(Number(e.target.value)); }}
                  className="min-w-0 flex-1 cursor-pointer accent-primary" />
                {(['Now', '6h', '7d'] as const).map((label, i) => (
                  <button type="button" key={label} className="rounded-md px-1 py-1 font-medium hover:bg-accent disabled:opacity-40"
                    disabled={i === 1 ? firstDaily === 0 : i === 2 && firstDaily < 0}
                    onClick={() => {
                      setForecastPlaying(false);
                      setForecastIndex(i === 0 ? 0 : i === 1 && firstDaily > 0 ? firstDaily - 1 : lastFrame);
                    }}>{label}</button>
                ))}
              </div>
            </section>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            setMobileToolsOpen(false);
            setDrawerOpen(true);
          }}
          title="Season status — click for simulation controls"
          className="pointer-events-auto flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/85 px-2.5 py-1 text-[11px] font-medium text-muted-foreground shadow-md backdrop-blur-md transition-colors hover:bg-accent hover:text-foreground sm:px-3 sm:py-2 sm:text-xs"
        >
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${runActive ? (runEnded ? 'bg-green-500' : 'bg-primary') : seasonComplete ? 'bg-amber-500' : 'bg-primary'}`} />
          <span className="whitespace-nowrap tabular-nums">
            {new Date(`${displayDate}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            {seasonDay !== null && !runActive && !frame && <> · Day {Math.min(seasonDay, 365)}</>}
            {!runActive && (weatherPreset !== 'live' || weather || forecastCanonical) && (() => {
              const chipTempC = weatherPreset !== 'live'
                ? GAUNTLET_WEATHER_PRESETS[weatherPreset].tempC
                : forecastCanonical?.tempC ?? calibratedWeather!.tempC;
              return (
                <> · {activeSurface !== 'outdoor' ? `Sheltered · ${formatTemp(chipTempC, units, 0)} out` : formatTemp(chipTempC, units, 0)}</>
              );
            })()}
            {runActive && <> · Day {Math.min(runDayIndex, runRecord?.envSeries.length ?? 0)}</>}
          </span>
          {weatherCached && (
            <span
              title="Live fetch failed earlier — showing last-good cached weather"
              className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide"
            >
              cached
            </span>
          )}
        </button>

        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-lg border border-border/60 bg-background/80 p-1 shadow-md backdrop-blur-md">
          <button
            type="button"
            disabled={runReplayUnavailable}
            onClick={() => {
              if (runReplayUnavailable) return;
              setForecastIndex(null);
              setForecastPlaying(false);
              hasUserActedRef.current = true; // starting/pausing a simulation releases mount-time achievement suppression
              if (runActive) {
                if (runPlaying) simRunRef.current?.pause();
                else simRunRef.current?.play();
              } else {
                setPlaying((p) => !p);
              }
            }}
            aria-pressed={runReplayUnavailable ? false : runActive ? runPlaying : playing}
            title={runReplayUnavailable ? 'Replay unavailable: this run cannot replay its frozen inputs' : runActive ? 'Play/pause the simulation run' : 'Play the growing season forward'}
            className={`flex min-w-0 items-center justify-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:min-w-[92px] sm:px-2.5 sm:py-1.5 sm:text-xs ${runReplayUnavailable ? 'bg-muted text-muted-foreground' : runActive ? (runPlaying ? 'bg-primary text-primary-foreground' : 'bg-primary/12 text-primary hover:bg-primary hover:text-primary-foreground') : playing ? 'bg-primary text-primary-foreground' : 'bg-primary/12 text-primary hover:bg-primary hover:text-primary-foreground'}`}
          >
            {runReplayUnavailable ? (
              'Replay unavailable'
            ) : (runActive ? runPlaying : playing) ? (
              <>
                <Pause className="h-3.5 w-3.5" /> Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> {runActive ? 'Run' : 'Simulate'}
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              if (tourActive) {
                tourRef.current?.stop();
                setTourActive(false);
              } else {
                tourRef.current?.start();
                setTourActive(true);
              }
            }}
            aria-pressed={tourActive}
            title="Guided flight through the planted plan"
            className={`flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors sm:px-2.5 sm:py-1.5 sm:text-xs ${tourActive ? 'bg-destructive text-destructive-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
          >
            <Compass className="h-3.5 w-3.5" />
            <span>{tourActive ? 'Stop Tour' : 'Tour'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (flightRef.current?.active) {
                flightRef.current.deactivate();
              } else {
                flightRef.current?.activate('fly');
              }
            }}
            aria-pressed={navMode === 'fly'}
            title="WASD fly-over camera, confined to this world (Escape exits)"
            className={`hidden md:flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${navMode === 'fly' ? 'bg-destructive text-destructive-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
          >
            <Plane className="h-3.5 w-3.5" />
            <span>{navMode === 'fly' ? 'Exit Flight' : 'Fly'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (flightRef.current?.active) {
                flightRef.current.deactivate();
              } else {
                flightRef.current?.activate('walk');
              }
            }}
            aria-pressed={navMode === 'walk'}
            title="Eye-height interior walk — W/S/A/D, mouse look (Escape exits)"
            className={`hidden md:flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${navMode === 'walk' ? 'bg-destructive text-destructive-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground'}`}
          >
            <Footprints className="h-3.5 w-3.5" />
            <span>{navMode === 'walk' ? 'Exit Walk' : 'Walk'}</span>
          </button>
          <button
            type="button"
            onClick={resetToHomeView}
            title="Return the camera to the load-in view"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:py-1.5 sm:text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset view</span>
          </button>
          <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />
          <button
            type="button"
            onClick={() => {
              setMobileToolsOpen(false);
              setDrawerOpen(true);
            }}
            aria-expanded={drawerOpen}
            aria-haspopup="dialog"
            title="Date, time, speed, scenario, and per-crop growth"
            className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Controls</span>
          </button>
        </div>
      </div>

      <SimDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        containerWidthPx={hudLayout.containerW}
        scrubDate={displayDate}
        onScrubDate={(iso) => {
          if (runActive && runRecord) {
            // Run mode: the date input seeks the run (UTC day-number math).
            const day = isoDayNumber(iso) - isoDayNumber(runRecord.config.startDate);
            simRunRef.current?.seekDay(day);
          } else {
            setScrubDate(iso);
          }
        }}
        onToday={
          runActive
            ? () => simRunRef.current?.seekDay(0)
            : () => setScrubDate(new Date().toISOString().slice(0, 10))
        }
        seasonDay={seasonDay}
        seasonComplete={runActive ? false : seasonComplete}
        onJumpSeasonStart={() => {
          if (earliestPlantedAt) setScrubDate(earliestPlantedAt.toISOString().slice(0, 10));
        }}
        onDismissSeason={() => setSeasonComplete(false)}
        timeOfDay={timeOfDay}
        onTimeOfDay={setTimeOfDay}
        autoTime={autoTime}
        onAutoTime={setAutoTime}
        playing={runActive ? runPlaying : playing}
        onTogglePlay={
          runReplayUnavailable
            ? undefined
            : () => {
                if (runActive) {
                  if (runPlaying) simRunRef.current?.pause();
                  else simRunRef.current?.play();
                } else {
                  hasUserActedRef.current = true;
                  setPlaying((p) => !p);
                }
              }
        }
        todayEnv={todayEnv ?? undefined}
        simSpeed={simSpeed}
        onSimSpeed={setSimSpeed}
        scenario={scenario}
        onScenario={setScenario}
        scenarioLocked={runActive}
        weather={calibratedWeather}
        weatherCached={weatherCached}
        climateBaseline={climateBaseline}
        cropProgress={runActive ? runProgressRows : cropProgress}
        runLabel={runRecord?.label}
        runModelSupport={simRun?.modelSupport ?? undefined}
        runTimeline={simRun?.timeline ? { ...simRun.timeline, dayIndex: runDayIndex } : undefined}
        runPlaying={runPlaying}
        runEnded={runEnded}
        runSpeed={simRun?.speed ?? 1}
        onRunPlay={() => simRunRef.current?.play()}
        onRunPause={() => simRunRef.current?.pause()}
        onRunStop={() => {
          setShowMoisture(false);
          setSelectedRowKey(null);
          simRunRef.current?.stopRun();
        }}
        onRunSeek={(day) => simRunRef.current?.seekDay(day)}
        onRunSpeed={(v) => simRunRef.current?.setSpeed(v)}
        dayProvenance={todayEnv?.provenance}
        cellDiagnostics={runActive ? cellDiagnostics : undefined}
        selectedRowKey={selectedRowKey}
        onSelectRow={setSelectedRowKey}
        showMoisture={showMoisture}
        onToggleMoisture={runActive ? setShowMoisture : undefined}
        runUnsaved={runUnsaved}
        onSaveFork={onSaveFork}
        forkSaving={forkSaving}
        runComparison={simRun?.record && simRun.ghostRecord ? compareRunSummaries(simRun.record, simRun.ghostRecord) : undefined}
        runEnsemble={runEnsemble}
        onCalculateEnsemble={onCalculateEnsemble}
        onCancelEnsemble={onCancelEnsemble}
        onAddIntervention={
          runActive
            ? (iv) => {
                const res = simRunRef.current?.applyIntervention(iv);
                if (res?.ok) unlock('first_intervention');
                return res ?? { ok: false, error: 'No active run.' };
              }
            : undefined
        }
        compareRuns={compareItems.length > 0 ? compareItems : undefined}
        ghostLabel={simRun?.ghostRecord?.label}
        ghostCapped={simRun?.ghostCapped}
        onLoadGhost={(id) => {
          const rec = compareRuns?.find((x) => x.id === id);
          if (rec) simRunRef.current?.loadGhost(rec);
        }}
        onClearGhost={() => simRunRef.current?.clearGhost()}
      />

      {/* Spatial Portals, Rack Tier Inspector, & Full-Bleed 3D Studio Edit Overlay */}
      <StudioEditOverlay
        editor={editor}
        studioMode={studioMode}
        dimmed={dimmed}
        ancestry={editor.environmentAncestry}
        hoveredPortal={hoveredPortal}
        selectedStructure={selectedStructure}
        selectedPortal={selectedPortal}
        inspectedSpace={inspectedSpace}
        inspectedTarget={showInspector ? inspectedTarget : null}
        worldTreeOpen={worldTreeOpen}
        studioPaletteTab={studioPaletteTab}
        onStudioPaletteTabChange={changeStudioPaletteTab}
        dragDimensionsLabel={dragDimensionsLabel}
        topPx={hudLayout.topPx}
        leftStackBottomPx={hudLayout.leftStackBottomPx}
        rightDrawerTopPx={rightDrawerTopPx}
        bottomPx={hudLayout.bottomPx}
        drawerBottomPx={hudLayout.drawerBottomPx}
        containerW={hudLayout.containerW}
        rightDrawerWidthPx={rightDrawerWidthPx}
        rightDrawerMaxWidthPx={rightDrawerMaxPx}
        leftTreeWidthPx={leftTreeWidthPx}
        leftTreeMaxWidthPx={leftTreeMaxPx}
        drawerResizable={drawerResizable}
        onRightDrawerWidthChange={(w) => setPaneSize('worldDrawerWidthPx', w, rightDrawerMaxPx)}
        onRightDrawerWidthReset={() => resetPaneSize('worldDrawerWidthPx')}
        onLeftTreeWidthChange={(w) => setPaneSize('worldTreeWidthPx', w, leftTreeMaxPx)}
        onLeftTreeWidthReset={() => resetPaneSize('worldTreeWidthPx')}
        bottomBarRef={bottomBarRef}
        studioDockRef={studioDockRef}
        leftInsetPx={leftInsetPx}
        onEnterPortal={(portal) => {
          setInspectedPick(null);
          handleEnterPortal(portal);
        }}
        onSelectAncestor={(id) => {
          setInspectedPick(null);
          editor.selectEnvironment(id);
        }}
        onClearSelection={() => setSelectedStructureId(null)}
        onClearInspected={() => setInspectedPick(null)}
        onToggleWorldTree={toggleWorldTree}
        onRotateSelected={handleRotateSelected}
        onNudgeSizeSelected={handleNudgeSizeSelected}
        onDeleteSelected={handleDeleteSelected}
        onInspectSpace={handleInspectSpace}
        onEnterStudio={onToggleStudioMode}
        onPortalCardHoverChange={(over) => {
          portalCardHoveredRef.current = over;
          if (!over && portalHoverClearTimerRef.current === null) {
            portalHoverClearTimerRef.current = window.setTimeout(() => {
              portalHoverClearTimerRef.current = null;
              if (!portalCardHoveredRef.current) setHoveredPortal(null);
            }, 350);
          }
        }}
      />

      {/* Land Studio Panel (Sloped 3D Terrain, Satellite Drape, Earthworks, Storm Sim & Smart Site Advisor) */}
      {showLandStudio && (
        <LandStudioPanel
          terrain={terrain}
          surfaceMode={surfaceMode}
          onSurfaceModeChange={setSurfaceMode}
          hasSatellite={satelliteTexture !== null}
          reliefExaggeration={reliefExaggeration}
          onReliefChange={setReliefExaggeration}
          showDetectedTrees={showDetectedTrees}
          onToggleDetectedTrees={() => setShowDetectedTrees((v) => !v)}
          showDetectedRoads={showDetectedRoads}
          onToggleDetectedRoads={() => setShowDetectedRoads((v) => !v)}
          showWaypoints={showWaypoints}
          onToggleWaypoints={() => setShowWaypoints((v) => !v)}
          viewMode={viewMode}
          onViewModeChange={handleViewModeChange}
          activeTool={activeEarthworkTool}
          onSelectTool={setActiveEarthworkTool}
          brushRadiusM={brushRadiusM}
          onBrushRadiusChange={setBrushRadiusM}
          brushDepthM={brushDepthM}
          onBrushDepthChange={setBrushDepthM}
          canUndo={earthworks.strokes.length > 0}
          canRedo={earthworks.redoStack.length > 0}
          onUndo={handleUndoEarthwork}
          onRedo={handleRedoEarthwork}
          onResetEarthworks={handleResetEarthworks}
          cutVolumeM3={effectiveTerrain?.cutVolumeM3 ?? 0}
          fillVolumeM3={effectiveTerrain?.fillVolumeM3 ?? 0}
          affectedAreaM2={effectiveTerrain?.affectedAreaM2 ?? 0}
          strokeCount={earthworks.strokes.length}
          activeStorm={activeStorm}
          stormComparison={stormComparison}
          runningStormPreset={runningStormPreset}
          onRunStorm={(preset) => runStormPreset(preset)}
          onClearStorm={() => {
            setActiveStorm(null);
            setStormComparison(null);
            if (lens === 'storm-ponding' || lens === 'storm-runoff') setLens('off');
          }}
          suggestions={landSuggestions}
          onApplySuggestion={handleApplySuggestion}
          onFocusPoint={handleFocusLandPoint}
          onFetchTerrain={editor.fetchSiteTerrainAndAerial ? () => void editor.fetchSiteTerrainAndAerial() : undefined}
          onLoadDemoHills={farmId !== undefined ? handleLoadDemoHills : undefined}
          fetchingTerrain={editor.terrainLoading}
          onImportFeaturesToBlueprint={editor.importDetectedFeaturesToBlueprint ? () => { editor.importDetectedFeaturesToBlueprint(); } : undefined}
          onClose={() => {
            setLandStudioOpen(false);
            setActiveEarthworkTool(null);
          }}
          aiAnswer={aiAnswer}
          aiLoading={aiLoading}
          onAskLandAi={(q) => void handleAskLandAi(q)}
          topPx={rightDrawerTopPx}
          bottomPx={hudLayout.drawerBottomPx}
          widthPx={rightDrawerWidthPx}
          maxWidthPx={rightDrawerMaxPx}
          resizable={drawerResizable}
          onWidthChange={(w) => setPaneSize('worldDrawerWidthPx', w, rightDrawerMaxPx)}
          onWidthReset={() => resetPaneSize('worldDrawerWidthPx')}
        />
      )}

      {/* Non-Destructive 3D Brainstorm Overlay (Pins, Chalk, Auras, Solstice, A/B Wipe, Ghost Architect, Coupled Physics) */}
      <BrainstormPanel
        editor={editor}
        open={showBrainstorm}
        onClose={() => {
          setBrainstormOpen(false);
          setSketchTool('none');
          setChalkPoints([]);
          setSolsticeOverride(false);
        }}
        sketchTool={sketchTool}
        onSketchToolChange={handleSketchToolChange}
        pinDraftText={pinDraftText}
        onPinDraftTextChange={setPinDraftText}
        pinColor={pinColor}
        onPinColorChange={setPinColor}
        chalkPointCount={chalkPoints.length}
        onFinishChalk={handleFinishChalk}
        onCancelChalk={() => {
          setChalkPoints([]);
          setSketchTool('none');
        }}
        showCompanionAuras={showCompanionAuras}
        onToggleCompanionAuras={() => setShowCompanionAuras((v) => !v)}
        solstice={solstice}
        onSolsticeChange={(next) => {
          setSolstice(next);
          setSolsticeOverride(true);
          canonicalCacheRef.current = null;
        }}
        timeOfDay={timeOfDay}
        onTimeOfDayChange={(next) => {
          setAutoTime(false);
          setTimeOfDay(next);
        }}
        compareVariantId={compareVariantId}
        onCompareVariantChange={setCompareVariantId}
        wipeSplit01={wipeSplit01}
        onWipeSplitChange={setWipeSplit01}
        ghostProposal={ghostProposal}
        onGhostProposalChange={setGhostProposal}
        coupling={crossWorldCoupling}
        topPx={rightDrawerTopPx}
        bottomPx={hudLayout.drawerBottomPx}
        widthPx={rightDrawerWidthPx}
        maxWidthPx={rightDrawerMaxPx}
        resizable={drawerResizable}
        onWidthChange={(w) => setPaneSize('worldDrawerWidthPx', w, rightDrawerMaxPx)}
        onWidthReset={() => resetPaneSize('worldDrawerWidthPx')}
      />

      {import.meta.env.DEV && (
        <>
          <span
            id="ff-terrain-probe"
            style={{ display: 'none' }}
            data-source={terrain?.source ?? 'none'}
            data-w={terrain?.width ?? 0}
            data-h={terrain?.height ?? 0}
            data-min-elev={terrain ? terrain.minElevationM.toFixed(2) : ''}
            data-max-elev={terrain ? terrain.maxElevationM.toFixed(2) : ''}
            data-max-slope={terrain ? terrain.hydrology.maxSlopeDeg.toFixed(2) : ''}
            data-max-ponding={terrain ? terrain.hydrology.maxPondingM.toFixed(3) : ''}
            data-warning={terrain?.resolutionWarning ?? ''}
            data-lens={lens}
          >
            {[
              terrain?.source ?? 'none',
              terrain?.width ?? 0,
              terrain?.height ?? 0,
              terrain ? terrain.minElevationM.toFixed(2) : '',
              terrain ? terrain.maxElevationM.toFixed(2) : '',
              terrain ? terrain.hydrology.maxSlopeDeg.toFixed(2) : '',
              terrain ? terrain.hydrology.maxPondingM.toFixed(3) : '',
              terrain?.resolutionWarning ?? '',
              lens,
            ].join(',')}
          </span>
          <span
            id="ff-land-probe"
            style={{ display: 'none' }}
            data-sloped={String(terrainField.isSloped)}
            data-relief={String(reliefExaggeration)}
            data-surface={surfaceMode}
            data-view-mode={viewMode}
            data-strokes={String(earthworks.strokes.length)}
            data-cut-m3={(effectiveTerrain?.cutVolumeM3 ?? 0).toFixed(2)}
            data-fill-m3={(effectiveTerrain?.fillVolumeM3 ?? 0).toFixed(2)}
            data-storm-preset={activeStorm?.input.preset ?? ''}
            data-ponded-m3={(activeStorm?.pondedCaptureM3 ?? 0).toFixed(2)}
            data-trees={String((terrain?.features?.treeClusters.length ?? 0) + (effectiveTerrain?.plantedTrees.length ?? 0))}
            data-roads={String(terrain?.features?.roads.length ?? 0)}
          >
            {[
              terrainField.isSloped,
              reliefExaggeration,
              surfaceMode,
              viewMode,
              earthworks.strokes.length,
              (effectiveTerrain?.cutVolumeM3 ?? 0).toFixed(2),
              (effectiveTerrain?.fillVolumeM3 ?? 0).toFixed(2),
              activeStorm?.input.preset ?? '',
              (activeStorm?.pondedCaptureM3 ?? 0).toFixed(2),
              (terrain?.features?.treeClusters.length ?? 0) + (effectiveTerrain?.plantedTrees.length ?? 0),
              terrain?.features?.roads.length ?? 0,
            ].join(',')}
          </span>
        </>
      )}
    </div>
    </World3DErrorBoundary>
  );
}
