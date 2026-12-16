// Run lifecycle for deterministic sim runs (quality/SPEC-SIM-ECOSYSTEM §3.1
// useSimRun). This hook is the single owner of sim ticking — the
// usePlanEditor of runs: every transport mutation (play/pause/speed/seek/
// stop/start) goes through here, and the render path reads `simStateRef`
// (the weatherRef pattern: what the rAF loop reads must be a ref).
//
// Clock law (spec §3.4): real time (rAF dt, clamped ≤ 0.25 s so a resume
// burst after a hidden tab can't fast-forward) → sim time (whole-day
// accumulator) → stepDay. NEVER setInterval: rAF pauses with the hidden tab,
// so the run pauses with the world. React commits are throttled to ~5/s;
// simStateRef is the source of truth for rendering between commits.
//
// Determinism: replay folds stepDay over record.envSeries + record.config
// ONLY — no live fetches inside the tick loop. New records carry their
// model-driving soil and crop inputs. Historical records without complete
// frozen inputs are shown as unsupported and their stored summaries survive.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Crop, EnvironmentLayout, GrowingTargetRef, ObservationMetric } from '@/types';
import { growingTargetKey } from '@/lib/growingTargets';
import {
  bucketCapacityMm,
  createRun,
  gddRequiredC,
  isoDayNumber,
  isoFromDayNumber,
  replayRunToDay,
  replayStateCache,
  soilWaterParams,
  stepDay,
} from '@/lib/sim';
import { canonicalizeObservations } from '@/lib/sim/observations';
import { dailyThermalUnits } from '@/lib/sim/crop-model-v2';
import { dailyGddForCrop, effectiveEnvironmentForSurface } from '@/lib/sim/drivers';
import type { EnvironmentClimateDay } from '@/lib/sim/environment-climate';
import { inspectRunModelSupport, type RunModelSupport } from '@/lib/sim/model-inputs';
import type {
  DailyEnvironment,
  EnvSourceTag,
  Intervention,
  RunRecord,
  SimEvent,
  SimRunCtx,
  SimState,
} from '@/lib/sim';

// ---------------------------------------------------------------------------
// Public types (UI-local prop shapes — lib/sim/types stays untouched)
// ---------------------------------------------------------------------------

/** Timeline for the RunInspector seek slider: intervention ticks + event dots
 * keyed by run day index. Derived ONCE per run by a deterministic full fold
 * (and re-derived after each in-session intervention amendment). */
export interface SimRunTimeline {
  days: number;
  dayIndex: number;
  interventions: {
    day: number;
    kind: string;
    /** ISO date the intervention lands on (fromDate for 'weather'). */
    date?: string;
    /** irrigate amount, mm. */
    mm?: number;
    /** fertilize amount, kg/ha N. */
    nKgHa?: number;
    /** refill-water amount, litres. */
    litres?: number;
    /** Missing target is the historical floor target. */
    target?: GrowingTargetRef;
    targetKey: string;
    targetLabel: string;
    allTargets?: boolean;
  }[];
  events: { day: number; kind: string; message: string; metric?: ObservationMetric; innovation?: number }[];
  /** Live interior climate for the current day when running in an enclosed world. */
  climate?: EnvironmentClimateDay;
  /** Live remaining shared water store (L) when asset physics is active. */
  waterStoreL?: number;
  /** Physical capacity (L) of the shared water store when configured. */
  waterStoreCapacityL?: number;
}

/** Result of authoring one intervention on the ACTIVE run. The RunInspector
 * flashes this back (confirmation / reason + the past-days hint). */
export interface ApplyInterventionResult {
  ok: boolean;
  /** Set when ok is false — human-readable rejection reason. */
  error?: string;
  /** Run day index (0-based) the intervention landed on. */
  day?: number;
  /** True when the intervention date falls on an already-stepped day: the
   * refold rewrote history — EXPECTED for a digital twin (the UI says so). */
  affectsPastDays?: boolean;
}

/** One "crop · sow date" row for the drawer, aggregated from live SimState
 * (structurally compatible with SimDrawer's CropProgressRow). */
export interface RunProgressRow {
  id: number;
  name: string;
  label?: string;
  targetKey: string;
  targetLabel: string;
  plantedAt: string;
  stage: number;
  stageAvailable: boolean;
  pct: number;
  stress: number;
}

/** The "why" breakdown behind one RunProgressRow (spec §3.3): every term
 * carries its number and — where it traces to weather — its source tag. */
export interface CellDiagnosticRow {
  cropId: number;
  targetKey: string;
  targetLabel: string;
  plantedAt: string;
  cropName: string;
  gddLabel: string;
  gddAccumC: number;
  gddRequiredC: number;
  moistureFrac: number | null;
  awcMmPerCm: number | null;
  rootDepthCm: number | null;
  awcCapMm: number | null;
  bucketMm: number | null;
  nitrogenKgHa: number;
  stress: { water: number; heat: number; cold: number; nitrogen: number; light?: number };
  todayGddC: number | null;
  todayEtMm: number | null;
  todayTMinC: number | null;
  todayTMaxC: number | null;
  cropMinTempC: number;
  cropMaxTempC: number;
  sources: { temp: EnvSourceTag | null; precip: EnvSourceTag | null; eto: EnvSourceTag | null };
}

/** Notable-event sink: fired once per stepped sim day with that day's events
 * (harvest-ready, stress-onset, …) and the post-step state. World3D uses it
 * for the long-dead harvest celebration. */
export type SimRunEventsHandler = (events: SimEvent[], state: SimState) => void;

export interface SimRunController {
  record: RunRecord | null;
  /** Throttled mirror of simStateRef.current.dayIndex (~5 commits/s). */
  dayIndex: number;
  playing: boolean;
  /** Simulated days per real second. */
  speed: number;
  /** True once the run stepped past its last env day (or was seeked there). */
  ended: boolean;
  /** Bumped on every React-visible sim-state change; run-mode UI keys off it. */
  tickVersion: number;
  /** Soil + crops context used for the replay (null until loaded). */
  ctx: SimRunCtx | null;
  timeline: SimRunTimeline | null;
  modelSupport: RunModelSupport | null;
  /** THE render-path source of truth — read this from rAF/effects, not state. */
  simStateRef: RefObject<SimState | null>;
  startRun: (record: RunRecord) => void;
  play: () => void;
  pause: () => void;
  setSpeed: (daysPerSec: number) => void;
  seekDay: (day: number) => void;
  stopRun: () => void;
  /** Author an intervention on the ACTIVE run (spec §3.2/§3.3 in-world
   * authoring): amends config.interventions IN MEMORY (sorted by date — the
   * config stays the single determinism source) and refolds deterministically
   * to the CURRENT dayIndex via replayTo. Weather interventions are baked
   * into envSeries at compose time and are rejected; everything else
   * synchronously recomputes history (that is the point of a twin). */
  applyIntervention: (iv: Intervention) => ApplyInterventionResult;
  /** True once config.interventions diverge from the stored RunRecord
   * (session-only: nothing is persisted over the record). */
  unsavedChanges: boolean;
  // --- Ghost comparison (spec §3.5 Phase 4) --------------------------------
  // A ghost is a SECOND run folded in lockstep with the primary purely as the
  // A/B comparison axis: it shares the primary's dayIndex/playing/speed
  // transport, steps through ITS OWN config × ITS OWN envSeries (one extra
  // pure stepDay per sim-day — never the primary's interventions), and is
  // in-memory only (nothing is persisted). Rendered semi-transparent by
  // World3D; the ghost state lives in a ref (weatherRef pattern).
  /** The ghost comparison run, or null. Same farmId as the primary by guard. */
  ghostRecord: RunRecord | null;
  /** THE ghost render-path source of truth (read from effects, not state). */
  ghostStateRef: RefObject<SimState | null>;
  /** True once the primary has stepped past the ghost's season end: the ghost
   * caps at its final day (the UI documents this as "ghost season ended"). */
  ghostCapped: boolean;
  /** Bumped whenever the ghost was (re)folded at the CURRENT primary day or
   * cleared (load/seek-while-paused/ctx-landed). Lets the day-keyed ghost
   * reconcile react to same-day ghost swaps without keying on tickVersion. */
  ghostVersion: number;
  /** Load a second run as the ghost comparison. Guards: requires an active
   * primary, same farmId, and not the primary itself; the fold defers until
   * the replay context lands when called mid-startRun (the ?ffghost launch
   * path). In-memory only — never persisted over the record. */
  loadGhost: (rec: RunRecord) => void;
  /** Drop the ghost comparison and dispose its state (World3D disposes the
   * ghost meshes on the same signal). */
  clearGhost: () => void;
}

const COMMIT_INTERVAL_MS = 200; // ~5 React commits/s; refs carry the rest
const MAX_SPEED_DAYS_PER_SEC = 60;
const MIN_SPEED_DAYS_PER_SEC = 0.25;

// ---------------------------------------------------------------------------
// Pure helpers shared with the run-mode surfaces (World3D / RunInspector)
// ---------------------------------------------------------------------------

/** ISO date of the run's current day (dayIndex 0 = config.startDate). */
export function runDateISO(record: RunRecord, dayIndex: number): string {
  return isoFromDayNumber(isoDayNumber(record.config.startDate) + dayIndex);
}

/** The date an intervention keys on (weather overrides use fromDate). */
function ivDateOf(iv: Intervention): string {
  return iv.kind === 'weather' ? iv.fromDate : iv.date;
}

/** The environment driving the CURRENT state: the last completed day's entry
 * (dayIndex counts completed steps). Null only for an empty series. */
export function runDayEnv(record: RunRecord, dayIndex: number): DailyEnvironment | null {
  const n = record.envSeries.length;
  if (n === 0) return null;
  return record.envSeries[Math.min(Math.max(dayIndex - 1, 0), n - 1)] ?? null;
}

interface CellAgg {
  cropId: number;
  target: GrowingTargetRef;
  targetKey: string;
  targetLabel: string;
  plantedAtDay: number;
  biomass: number;
  stage: number;
  stageAvailable: boolean;
  stressWater: number;
  stressHeat: number;
  stressCold: number;
  stressNitrogen: number;
  stressLight?: number;
  moistureSum: number;
  nitrogenSum: number;
  gddAccum: number;
  sourceThermal: number;
  sourceThermalActiveCount: number;
  rootZoneWaterSum: number;
  rootZoneCapacitySum: number;
  rootZoneDepthSum: number;
  rootZoneAwcSum: number;
  rootZoneCellCount: number;
  count: number;
}

function targetLabelFor(target: GrowingTargetRef, layout?: EnvironmentLayout): string {
  if (target.kind === 'floor') return 'Floor';
  const space = layout?.growingSpaces.find((entry) => entry.id === target.growingSpaceId);
  const level = space?.levels.find((entry) => entry.id === target.levelId);
  return `${space?.label ?? `Growing space ${target.growingSpaceId}`} · ${level?.label ?? `Level ${target.levelId}`}`;
}

function aggregateCells(state: SimState, layout?: EnvironmentLayout, config?: RunRecord['config']): CellAgg[] {
  const groups = new Map<string, CellAgg>();
  for (const cell of Object.values(state.cells)) {
    const target = cell.target ?? { kind: 'floor' as const };
    const targetKey = growingTargetKey(target);
    const targetLabel = targetLabelFor(target, layout);
    const key = `${cell.cropId}|${cell.plantedAtDay}|${targetKey}`;
    const inputs = config?.modelInputs;
    const modelParameters = inputs?.model === 'run-inputs-v2' || inputs?.model === 'run-inputs-v3' || inputs?.model === 'run-inputs-v4'
      ? inputs.cropParameters.find((parameter) => parameter.cropId === cell.cropId)
      : undefined;
    const awcMmPerCm = inputs?.model === 'run-inputs-v2' || inputs?.model === 'run-inputs-v3' || inputs?.model === 'run-inputs-v4'
      ? inputs.soil?.awcMmPerCm
      : undefined;
    const rootDepthCm = cell.rootZoneDepthCm
      ?? (modelParameters?.rootZone?.rootDevelopment
        ? undefined
        : modelParameters?.rootZone?.effectiveRootDepthCm);
    const hasRootZone = typeof awcMmPerCm === 'number' && Number.isFinite(awcMmPerCm) && awcMmPerCm > 0
      && typeof rootDepthCm === 'number' && Number.isFinite(rootDepthCm) && rootDepthCm > 0;
    const rootZoneCapacityMm = hasRootZone ? awcMmPerCm * rootDepthCm : 0;
    const rootZoneWaterMm = hasRootZone
      ? (typeof cell.rootZoneWaterMm === 'number' && Number.isFinite(cell.rootZoneWaterMm)
          ? cell.rootZoneWaterMm
          : cell.moistureFrac * rootZoneCapacityMm)
      : 0;
    const sourceThermalActive = state.dayIndex - 1 >= cell.plantedAtDay && !cell.dead && cell.biomassFrac < 1;
    const g = groups.get(key);
    if (g) {
      g.biomass = Math.max(g.biomass, cell.biomassFrac);
      g.stage = Math.max(g.stage, cell.stage);
      g.stageAvailable = g.stageAvailable && cell.stageEstimateAvailable !== false;
      g.stressWater = Math.max(g.stressWater, cell.stress.water);
      g.stressHeat = Math.max(g.stressHeat, cell.stress.heat);
      g.stressCold = Math.max(g.stressCold, cell.stress.cold);
      g.stressNitrogen = Math.max(g.stressNitrogen, cell.stress.nitrogen);
      if (cell.stress.light !== undefined) {
        g.stressLight = Math.max(g.stressLight ?? 0, cell.stress.light);
      }
      g.moistureSum += cell.moistureFrac;
      g.nitrogenSum += cell.nitrogenKgHa;
      g.gddAccum = Math.max(g.gddAccum, cell.gddAccumC);
      g.sourceThermal = Math.max(g.sourceThermal, cell.sourceThermalCdays ?? 0);
      if (sourceThermalActive) g.sourceThermalActiveCount++;
      if (hasRootZone) {
        g.rootZoneWaterSum += rootZoneWaterMm;
        g.rootZoneCapacitySum += rootZoneCapacityMm;
        g.rootZoneDepthSum += rootDepthCm as number;
        g.rootZoneAwcSum += awcMmPerCm as number;
        g.rootZoneCellCount++;
      }
      g.count++;
    } else {
      groups.set(key, {
        cropId: cell.cropId,
        target,
        targetKey,
        targetLabel,
        plantedAtDay: cell.plantedAtDay,
        biomass: cell.biomassFrac,
        stage: cell.stage,
        stageAvailable: cell.stageEstimateAvailable !== false,
        stressWater: cell.stress.water,
        stressHeat: cell.stress.heat,
        stressCold: cell.stress.cold,
        stressNitrogen: cell.stress.nitrogen,
        ...(cell.stress.light !== undefined ? { stressLight: cell.stress.light } : {}),
        moistureSum: cell.moistureFrac,
        nitrogenSum: cell.nitrogenKgHa,
        gddAccum: cell.gddAccumC,
        sourceThermal: cell.sourceThermalCdays ?? 0,
        sourceThermalActiveCount: sourceThermalActive ? 1 : 0,
        rootZoneWaterSum: hasRootZone ? rootZoneWaterMm : 0,
        rootZoneCapacitySum: hasRootZone ? rootZoneCapacityMm : 0,
        rootZoneDepthSum: hasRootZone ? rootDepthCm as number : 0,
        rootZoneAwcSum: hasRootZone ? awcMmPerCm as number : 0,
        rootZoneCellCount: hasRootZone ? 1 : 0,
        count: 1,
      });
    }
  }
  return [...groups.values()];
}

/** Drawer crop rows derived from live SimState (run mode). Grouped by
 * (crop, plantedAtDay) — the same crop sown on two run days is two rows. */
export function buildRunProgressRows(
  state: SimState,
  startDate: string,
  cropById: Map<number, Crop>,
  layout?: EnvironmentLayout,
): RunProgressRow[] {
  const start = isoDayNumber(startDate);
  const rows: RunProgressRow[] = [];
  for (const g of aggregateCells(state, layout)) {
    const crop = cropById.get(g.cropId);
    if (!crop) continue;
    const plantedAt = isoFromDayNumber(start + g.plantedAtDay);
    const d = new Date(`${plantedAt}T00:00:00`);
    const stress = Math.max(g.stressWater, g.stressHeat, g.stressCold, g.stressNitrogen, g.stressLight ?? 0);
    rows.push({
      id: g.cropId,
      name: crop.name,
      targetKey: g.targetKey,
      targetLabel: g.targetLabel,
      label: Number.isFinite(d.getTime())
        ? `${crop.name} · ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} · ${g.targetLabel}`
        : `${crop.name} · ${g.targetLabel}`,
      plantedAt,
      stage: g.stage,
      stageAvailable: g.stageAvailable,
      pct: Math.round(g.biomass * 100),
      stress: Math.round(stress * 100) / 100,
    });
  }
  return rows.sort(
    (a, b) => a.name.localeCompare(b.name) || a.plantedAt.localeCompare(b.plantedAt) || a.targetKey.localeCompare(b.targetKey),
  );
}

/** "Why" diagnostics per run progress row (keys align: cropId|plantedAt). */
export function buildCellDiagnostics(
  state: SimState,
  record: RunRecord,
  cropById: Map<number, Crop>,
  dayEnv: DailyEnvironment | null,
  soil: SimRunCtx['soil'],
): CellDiagnosticRow[] {
  const params = soilWaterParams(soil?.awcMmPerCm);
  const capacity = bucketCapacityMm(params);
  const sourceThermalModel = record.config.cropModelVersion === 'crop-model-v3' || record.config.cropModelVersion === 'crop-model-v4';
  const env = sourceThermalModel
    ? state.dayIndex > 0 ? dayEnv : null
    : dayEnv ?? record.envSeries[0] ?? null;
  const start = isoDayNumber(record.config.startDate);
  const thermalEnv = sourceThermalModel && state.dayIndex === 0
    ? null
    : state.climate
    ? { tMinC: state.climate.tMinC, tMaxC: state.climate.tMaxC }
    : env
      ? effectiveEnvironmentForSurface(env, state.surface)
      : null;
  const rows: CellDiagnosticRow[] = [];
  for (const g of aggregateCells(state, record.config.environment?.layout, record.config)) {
    const crop = cropById.get(g.cropId);
    if (!crop) continue;
    const thermal = record.config.modelInputs?.model === 'run-inputs-v3' || record.config.modelInputs?.model === 'run-inputs-v4'
      ? record.config.modelInputs.cropParameters.find((parameter) => parameter.cropId === g.cropId)?.thermal
      : undefined;
    const sourceThermalToday = !sourceThermalModel
      ? (env
          ? dailyGddForCrop(
              thermalEnv ? { ...env, tMinC: thermalEnv.tMinC, tMaxC: thermalEnv.tMaxC } : env,
              crop,
            )
          : 0)
      : g.sourceThermalActiveCount === 0
        ? 0
        : g.sourceThermalActiveCount !== g.count || !thermal || !thermalEnv
          ? null
          : dailyThermalUnits(thermalEnv.tMinC, thermalEnv.tMaxC, thermal);
    const hasFrozenRootZone = g.rootZoneCellCount === g.count && g.rootZoneCellCount > 0;
    const frozenRootModel = record.config.cropModelVersion === 'crop-model-v2'
      || record.config.cropModelVersion === 'crop-model-v3'
      || record.config.cropModelVersion === 'crop-model-v4';
    const hasRootDiagnostics = hasFrozenRootZone || !frozenRootModel;
    const rootDepthCm = hasFrozenRootZone ? g.rootZoneDepthSum / g.rootZoneCellCount : hasRootDiagnostics ? params.rootDepthCm : null;
    const awcMmPerCm = hasFrozenRootZone ? g.rootZoneAwcSum / g.rootZoneCellCount : hasRootDiagnostics ? params.awcMmPerCm : null;
    const awcCapMm = hasFrozenRootZone ? g.rootZoneCapacitySum / g.rootZoneCellCount : hasRootDiagnostics ? capacity : null;
    const bucketMm = hasFrozenRootZone
      ? g.rootZoneWaterSum / g.rootZoneCellCount
      : hasRootDiagnostics ? (g.count > 0 ? g.moistureSum / g.count : 0) * capacity : null;
    const moistureFrac = bucketMm !== null && awcCapMm !== null && awcCapMm > 0
      ? bucketMm / awcCapMm
      : hasRootDiagnostics && g.count > 0 ? g.moistureSum / g.count : null;
    const temperatures = state.climate ? thermalEnv : sourceThermalModel ? thermalEnv ?? env : env;
    rows.push({
      cropId: g.cropId,
      targetKey: g.targetKey,
      targetLabel: g.targetLabel,
      plantedAt: isoFromDayNumber(start + g.plantedAtDay),
      cropName: crop.name,
      gddLabel: sourceThermalModel ? 'Source thermal' : 'GDD',
      gddAccumC: sourceThermalModel ? g.sourceThermal : g.gddAccum,
      gddRequiredC: thermal?.gddToMaturityCdays[1] ?? gddRequiredC(crop, record.config.meanDailyGddC),
      moistureFrac,
      awcMmPerCm,
      rootDepthCm,
      awcCapMm,
      bucketMm,
      nitrogenKgHa: Math.round((g.count > 0 ? g.nitrogenSum / g.count : 0) * 10) / 10,
      stress: {
        water: g.stressWater,
        heat: g.stressHeat,
        cold: g.stressCold,
        nitrogen: g.stressNitrogen,
        ...(g.stressLight !== undefined ? { light: g.stressLight } : {}),
      },
      todayGddC: sourceThermalToday,
      todayEtMm: env?.etoMm ?? null,
      todayTMinC: temperatures?.tMinC ?? null,
      todayTMaxC: temperatures?.tMaxC ?? null,
      cropMinTempC: crop.minTempC,
      cropMaxTempC: crop.maxTempC,
      sources: {
        temp: state.climate?.provenance.source ?? env?.provenance.tMaxC ?? null,
        precip: env?.provenance.precipMm ?? null,
        eto: env?.provenance.etoMm ?? null,
      },
    });
  }
  return rows.sort(
    (a, b) => a.cropName.localeCompare(b.cropName) || a.plantedAt.localeCompare(b.plantedAt) || a.targetKey.localeCompare(b.targetKey),
  );
}

// ---------------------------------------------------------------------------
// The hook
// ---------------------------------------------------------------------------

export function useSimRun(opts: {
  onEvents?: SimRunEventsHandler;
  /** Farm coordinates — fallback when a RunRecord lacks config.lat/lng so
   *  replay soil matches what createSimRun used (records from current writers
   *  always carry coords; this guards older/manual records). */
  farmCoords?: { lat: number; lng: number };
} = {}): SimRunController {
  // Latest-handler ref: transport callbacks stay stable across renders even
  // when the caller passes a fresh arrow function each time.
  const onEventsRef = useRef<SimRunEventsHandler | undefined>(opts.onEvents);
  onEventsRef.current = opts.onEvents;
  const farmCoordsRef = useRef(opts.farmCoords);
  farmCoordsRef.current = opts.farmCoords;

  const [record, setRecord] = useState<RunRecord | null>(null);
  const [dayIndex, setDayIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(7); // days per real second
  const [ended, setEnded] = useState(false);
  const [tickVersion, setTickVersion] = useState(0);
  const [ctx, setCtx] = useState<SimRunCtx | null>(null);
  const [timeline, setTimeline] = useState<SimRunTimeline | null>(null);
  const [modelSupport, setModelSupport] = useState<RunModelSupport | null>(null);
  // Session-only divergence marker: the amended config lives in memory, the
  // stored RunRecord is never rewritten by authoring (see applyIntervention).
  const [unsavedChanges, setUnsavedChanges] = useState(false);

  // Refs — the render path and the rAF loop read THESE.
  const simStateRef = useRef<SimState | null>(null);
  const recordRef = useRef<RunRecord | null>(null);
  const ctxRef = useRef<SimRunCtx | null>(null);
  // Ghost comparison (Phase 4): state in a ref for the render path, record in
  // both (state drives the Compare block, the ref is read inside the tick).
  const ghostStateRef = useRef<SimState | null>(null);
  const ghostRecordRef = useRef<RunRecord | null>(null);
  const [ghostRecord, setGhostRecord] = useState<RunRecord | null>(null);
  const [ghostVersion, setGhostVersion] = useState(0);
  const dayIndexRef = useRef(0);
  const playingRef = useRef(false);
  const speedRef = useRef(speed);
  const rafRef = useRef<number | null>(null);
  const accumRef = useRef(0); // fractional sim-days since the last whole step
  const lastCommitRef = useRef(0);
  const pendingSeekRef = useRef<number | null>(null); // seek before ctx landed
  const loadIdRef = useRef(0); // supersedes in-flight ctx loads

  const syncTimelineLive = useCallback((base: SimRunTimeline | null): SimRunTimeline | null => {
    if (!base) return base;
    const st = simStateRef.current;
    const capacity = recordRef.current?.config.assetPhysics?.room.waterStoreL;
    const nextClimate = st?.climate;
    const nextWaterStoreL = st?.waterStoreL;
    if (
      base.climate === nextClimate &&
      base.waterStoreL === nextWaterStoreL &&
      base.waterStoreCapacityL === capacity
    ) {
      return base;
    }
    return {
      ...base,
      climate: nextClimate,
      waterStoreL: nextWaterStoreL,
      waterStoreCapacityL: capacity,
    };
  }, []);

  const maybeCommit = useCallback((force = false) => {
    const now = performance.now();
    if (!force && now - lastCommitRef.current < COMMIT_INTERVAL_MS) return;
    lastCommitRef.current = now;
    setDayIndex(dayIndexRef.current);
    setTimeline((prev) => syncTimelineLive(prev));
    setTickVersion((v) => v + 1);
  }, [syncTimelineLive]);

  /** Refold the GHOST from day 0 to `targetDay` (spec §3.5 Phase 4 lockstep
   * fold). Determinism boundary: it steps the ghost's OWN config × OWN
   * envSeries — NEVER the primary's (amended) interventions — so primary
   * actions can't mutate the comparison. Shares the primary's replay context
   * (same farm ⇒ same soil/crops; the guard in loadGhost enforces farmId).
   * Days beyond the ghost's own series don't exist: the ghost caps at its end
   * (surfaced as ghostCapped). Fires no onEvents — ghost events are never the
   * primary's celebrations. */
  const foldGhostTo = useCallback((targetDay: number) => {
    const g = ghostRecordRef.current;
    if (!g) return;
    const runCtx = ctxRef.current ?? {};
    const n = Math.min(Math.max(0, Math.round(targetDay)), g.envSeries.length);
    const st = replayRunToDay(g, n, runCtx);
    ghostStateRef.current = st;
    setGhostVersion((v) => v + 1);
  }, []);

  // Advance exactly one sim day. Returns false when the run cannot continue
  // (no record/state, series exhausted, or just ended).
  const stepOnce = useCallback((): boolean => {
    const rec = recordRef.current;
    const st = simStateRef.current;
    if (!rec || !st) return false;
    const env = rec.envSeries[dayIndexRef.current];
    if (!env) return false;
    const { state, events } = stepDay(st, env, rec.config, ctxRef.current ?? {}, rec.observations ?? []);
    simStateRef.current = state;
    dayIndexRef.current = state.dayIndex;
    replayStateCache.set(rec.id, state.dayIndex, state);
    // Ghost lockstep (Phase 4): each primary sim-day ALSO steps the ghost one
    // day through its own config × envSeries — exactly one extra pure stepDay
    // (a season is ~ms, a day is sub-ms ⇒ real-time even at max speed). The
    // ghost shares the transport; when its own season ends it simply stops.
    // In-lockstep steps deliberately do NOT bump ghostVersion: the render
    // reconcile is day-keyed and the throttled dayIndex commit carries it.
    const g = ghostRecordRef.current;
    if (g) {
      const gst = ghostStateRef.current;
      if (gst && gst.dayIndex < g.envSeries.length) {
        const genv = g.envSeries[gst.dayIndex]!;
        const nextGhostState = stepDay(gst, genv, g.config, ctxRef.current ?? {}, g.observations ?? []).state;
        ghostStateRef.current = nextGhostState;
        replayStateCache.set(g.id, nextGhostState.dayIndex, nextGhostState);
      }
    }
    if (events.length > 0) onEventsRef.current?.(events, state);
    if (state.dayIndex >= rec.envSeries.length) {
      playingRef.current = false;
      setPlaying(false);
      setEnded(true);
      maybeCommit(true);
      return false;
    }
    return true;
  }, [maybeCommit]);

  const stopTicking = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    accumRef.current = 0;
  }, []);

  const startLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    let last = performance.now();
    const loop = (now: number) => {
      rafRef.current = null;
      if (!playingRef.current) return;
      const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
      last = now;
      accumRef.current += dt * speedRef.current;
      let stepped = false;
      while (accumRef.current >= 1) {
        accumRef.current -= 1;
        stepped = true;
        if (!stepOnce()) {
          accumRef.current = 0; // run ended mid-burst
          break;
        }
      }
      if (stepped) maybeCommit();
      if (playingRef.current) rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  }, [maybeCommit, stepOnce]);

  /** Deterministic re-fold from day 0 to `targetDay` (milliseconds for a
   * season). Seeking never fires onEvents — celebrations are for live steps. */
  const replayTo = useCallback(
    (targetDay: number) => {
      const rec = recordRef.current;
      if (!rec) return;
      const runCtx = ctxRef.current ?? {};
      const n = Math.min(Math.max(0, Math.round(targetDay)), rec.envSeries.length);
      const st = replayRunToDay(rec, n, runCtx);
      simStateRef.current = st;
      dayIndexRef.current = st.dayIndex;
      accumRef.current = 0;
      // Transport lockstep: a seek re-derives BOTH runs at the same day
      // (foldGhostTo clamps to the ghost's own season length).
      foldGhostTo(n);
      setEnded(n >= rec.envSeries.length);
      if (playingRef.current && n >= rec.envSeries.length) stopTicking();
      maybeCommit(true);
    },
    [foldGhostTo, maybeCommit, stopTicking],
  );

  const startRun = useCallback(
    (input: RunRecord) => {
      const rec = input.observations === undefined
        ? input
        : { ...input, observations: canonicalizeObservations(input.observations) };
      stopTicking();
      loadIdRef.current += 1;
      const loadId = loadIdRef.current;
      const support = inspectRunModelSupport(rec.config);
      replayStateCache.invalidateRun(rec.id);
      recordRef.current = rec;
      setRecord(rec);
      setModelSupport(support);
      // A new primary invalidates any ghost comparison (Phase 4): a ghost
      // always belongs to the run it was loaded against. ?ffrun+?ffghost
      // re-load the ghost right after this via loadGhost.
      ghostRecordRef.current = null;
      ghostStateRef.current = null;
      setGhostRecord(null);
      setEnded(!support.canReplay);
      setUnsavedChanges(false);
      simStateRef.current = null;
      dayIndexRef.current = 0;
      pendingSeekRef.current = null;
      ctxRef.current = null;
      setCtx(null);
      setTimeline(null);
      setDayIndex(0);
      maybeCommit(true);
      if (!support.canReplay) return;
      // Replay only from the run's frozen inputs. The support check above
      // rejects records that would need today's live catalog/context.
      const modelInputs = rec.config.modelInputs;
      if (!modelInputs) return;
      const contextPromise = Promise.resolve({ soil: modelInputs.soil, crops: modelInputs.crops });
      void contextPromise.then(({ soil, crops }) => {
        if (loadId !== loadIdRef.current) return; // superseded by stop/start
        const runCtx: SimRunCtx = { soil, crops };
        ctxRef.current = runCtx;
        setCtx(runCtx);
        const target = pendingSeekRef.current ?? 0;
        pendingSeekRef.current = null;
        replayTo(target);
        setTimeline(syncTimelineLive(buildTimeline(rec, runCtx)));
        // A ghost loaded while the context was in flight (?ffrun=…&ffghost=…
        // launches both in one tick) folds now that the shared ctx exists.
        if (ghostRecordRef.current) foldGhostTo(dayIndexRef.current);
      });
    },
    [foldGhostTo, maybeCommit, replayTo, stopTicking],
  );

  const play = useCallback(() => {
    const rec = recordRef.current;
    if (!rec || !simStateRef.current) return; // not loaded yet
    if (dayIndexRef.current >= rec.envSeries.length) return; // already complete
    playingRef.current = true;
    setPlaying(true);
    setEnded(false);
    accumRef.current = 0;
    startLoop();
  }, [startLoop]);

  const pause = useCallback(() => {
    stopTicking();
  }, [stopTicking]);

  const setSpeed = useCallback((daysPerSec: number) => {
    const v = Number.isFinite(daysPerSec)
      ? Math.min(MAX_SPEED_DAYS_PER_SEC, Math.max(MIN_SPEED_DAYS_PER_SEC, daysPerSec))
      : 1;
    speedRef.current = v;
    setSpeedState(v);
  }, []);

  const seekDay = useCallback(
    (day: number) => {
      const rec = recordRef.current;
      if (!rec) return;
      if (!ctxRef.current) {
        pendingSeekRef.current = day; // applied once the replay context lands
        return;
      }
      replayTo(day);
    },
    [replayTo],
  );

  // Persistence note (intervention authoring): there is deliberately NO save
  // path here. apiFetch.createSimRun re-forks the CURRENT live plan and
  // recomposes envSeries, which would break the frozen-provenance contract
  // this run replay relies on; a dedicated `saveSimRun(amendedRecord)` seam
  // in the Api implementations is the follow-up. Until then amendments are
  // session-only, surfaced by `unsavedChanges`.

  /** Amend the ACTIVE run's interventions and deterministically refold to the
   * CURRENT day (dayIndex never visually resets; the moisture overlay and
   * why-panel update via the tickVersion commit replayTo forces). Env series
   * is untouched: 'weather' interventions were baked in at compose time and
   * are rejected here. replayTo fires no onEvents, so refolded history never
   * triggers celebrations — those stay live-step-only. */
  const applyIntervention = useCallback((iv: Intervention): ApplyInterventionResult => {
    const rec = recordRef.current;
    if (!rec) return { ok: false, error: 'No active run.' };
    const support = inspectRunModelSupport(rec.config);
    if (!support.canReplay) {
      return {
        ok: false,
        error: support.model === 'crop-model-v2' || support.model === 'crop-model-v3' || support.model === 'crop-model-v4'
          ? `This run has no supported ${support.model === 'crop-model-v2' ? 'v2' : support.model === 'crop-model-v3' ? 'v3' : 'v4'} daily reducer. ${support.reasons.join(' ')}`
          : 'This run’s model inputs are unsupported; its stored summary is preserved.',
      };
    }
    if (iv.kind === 'weather') {
      return {
        ok: false,
        error: 'Weather overrides are baked into this run’s environment series and cannot be authored here.',
      };
    }
    if (iv.kind !== 'irrigate' && iv.kind !== 'fertilize' && iv.kind !== 'refill-water') {
      return { ok: false, error: 'Only watering, fertilizing, and store-refill interventions can be authored here.' };
    }
    if (iv.kind === 'refill-water' && (rec.config.assetPhysics?.room.waterStoreL ?? 0) <= 0) {
      return { ok: false, error: 'This run has no placed water store to refill.' };
    }
    const target = 'target' in iv ? iv.target : undefined;
    if (target?.kind === 'growing-level') {
      const targetExists = rec.config.environment?.layout?.growingSpaces.some((space) =>
        space.id === target.growingSpaceId && space.levels.some((level) => level.id === target.levelId),
      );
      if (!targetExists) return { ok: false, error: 'Choose a growing level that exists in this run.' };
    }
    const amount = iv.kind === 'irrigate' ? iv.mm : iv.kind === 'fertilize' ? iv.nKgHa : iv.litres;
    if (!Number.isFinite(amount) || amount <= 0) {
      return {
        ok: false,
        error: iv.kind === 'irrigate'
          ? 'Irrigation needs a positive mm amount.'
          : iv.kind === 'fertilize'
            ? 'Fertilizing needs a positive kg/ha N amount.'
            : 'A water-store refill needs a positive litre amount.',
      };
    }
    const runCtx = ctxRef.current;
    if (!runCtx) return { ok: false, error: 'Run context still loading — try again in a moment.' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iv.date)) {
      return { ok: false, error: 'Pick a date inside the run season.' };
    }
    const start = isoDayNumber(rec.config.startDate);
    const dayNum = isoDayNumber(iv.date);
    const end = start + rec.envSeries.length - 1;
    if (dayNum < start) {
      return { ok: false, error: `${iv.date} is before this run starts (${rec.config.startDate}).` };
    }
    if (dayNum > end) {
      return { ok: false, error: `${iv.date} is after this run ends (${isoFromDayNumber(end)}).` };
    }

    // Amend IN MEMORY and re-fold to the SAME day: identical configs replay
    // byte-identically (stable sort keeps same-day insertion order fixed).
    const amended: RunRecord = {
      ...rec,
      ensembleCache: undefined,
      config: {
        ...rec.config,
        interventions: [...rec.config.interventions, iv].sort(
          (a, b) => isoDayNumber(ivDateOf(a)) - isoDayNumber(ivDateOf(b)),
        ),
      },
    };
    const targetDay = dayIndexRef.current;
    replayStateCache.invalidateRun(rec.id);
    recordRef.current = amended;
    setRecord(amended);
    setUnsavedChanges(true);
    replayTo(targetDay);
    setTimeline(syncTimelineLive(buildTimeline(amended, runCtx)));
    return {
      ok: true,
      day: dayNum - start,
      affectsPastDays: dayNum - start < targetDay,
    };
  }, [replayTo]);

  /** Load a second run as the GHOST comparison (spec §3.5 Phase 4). Guards:
   * requires an active primary, same farmId, and not the primary itself. When
   * the replay context hasn't landed yet (the ?ffrun+?ffghost launch calls
   * this right after startRun) the fold defers to startRun's ctx resolution.
   * The ghost keeps its OWN config and envSeries forever — primary
   * interventions never leak into it — and shares only the transport. */
  const loadGhost = useCallback(
    (inputGhost: RunRecord) => {
      const g = inputGhost.observations === undefined
        ? inputGhost
        : { ...inputGhost, observations: canonicalizeObservations(inputGhost.observations) };
      const rec = recordRef.current;
      if (!rec) return; // ghosts exist only against an active primary run
      if (!inspectRunModelSupport(g.config).canReplay) return;
      if (g.farmId !== rec.farmId) return; // a comparison crosses runs, not farms
      if (g.id === rec.id) return; // a run cannot be its own ghost
      ghostRecordRef.current = g;
      setGhostRecord(g);
      if (ctxRef.current) {
        foldGhostTo(dayIndexRef.current);
      }
      // else: folded once startRun's ctx lands (it re-checks ghostRecordRef).
    },
    [foldGhostTo],
  );

  const clearGhost = useCallback(() => {
    if (!ghostRecordRef.current) return;
    ghostRecordRef.current = null;
    ghostStateRef.current = null;
    setGhostRecord(null);
    setGhostVersion((v) => v + 1); // day-keyed reconcile drops the meshes
  }, []);

  const stopRun = useCallback(() => {
    loadIdRef.current += 1;
    stopTicking();
    recordRef.current = null;
    ctxRef.current = null;
    simStateRef.current = null;
    ghostRecordRef.current = null;
    ghostStateRef.current = null;
    dayIndexRef.current = 0;
    pendingSeekRef.current = null;
    setRecord(null);
    setModelSupport(null);
    setCtx(null);
    setTimeline(null);
    setGhostRecord(null);
    setEnded(false);
    setUnsavedChanges(false);
    setDayIndex(0);
    maybeCommit(true);
  }, [maybeCommit, stopTicking]);

  // Cancel the loop + in-flight load on unmount.
  useEffect(() => {
    return () => {
      loadIdRef.current += 1;
      playingRef.current = false;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, []);

  return useMemo<SimRunController>(
    () => ({
      record,
      dayIndex,
      playing,
      speed,
      ended,
      tickVersion,
      ctx,
      timeline,
      modelSupport,
      simStateRef,
      startRun,
      play,
      pause,
      setSpeed,
      seekDay,
      stopRun,
      applyIntervention,
      unsavedChanges,
      ghostRecord,
      ghostStateRef,
      ghostCapped: ghostRecord !== null && dayIndex >= ghostRecord.envSeries.length,
      ghostVersion,
      loadGhost,
      clearGhost,
    }),
    [record, dayIndex, playing, speed, ended, tickVersion, ctx, timeline, modelSupport, startRun, play, pause, setSpeed, seekDay, stopRun, applyIntervention, unsavedChanges, ghostRecord, ghostVersion, loadGhost, clearGhost],
  );
}

/** Full deterministic fold collecting per-day events + intervention days for
 * the RunInspector timeline. Runs once per startRun, after ctx lands. */
function buildTimeline(rec: RunRecord, ctx: SimRunCtx): SimRunTimeline {
  const start = isoDayNumber(rec.config.startDate);
  const days = rec.envSeries.length;
  const interventions: SimRunTimeline['interventions'] = [];
  for (const iv of rec.config.interventions) {
    const iso = ivDateOf(iv);
    const day = isoDayNumber(iso) - start;
    const target = 'target' in iv ? iv.target ?? { kind: 'floor' as const } : { kind: 'floor' as const };
    interventions.push({
      day: Math.min(days, Math.max(0, day)),
      kind: iv.kind,
      date: iso,
      ...('target' in iv && iv.target ? { target: iv.target } : {}),
      targetKey: growingTargetKey(target),
      targetLabel: targetLabelFor(target, rec.config.environment?.layout),
      ...('allTargets' in iv && iv.allTargets ? { allTargets: true } : {}),
      ...(iv.kind === 'irrigate' ? { mm: iv.mm } : {}),
      ...(iv.kind === 'fertilize' ? { nKgHa: iv.nKgHa } : {}),
      ...(iv.kind === 'refill-water' ? { litres: iv.litres } : {}),
    });
  }
  interventions.sort((a, b) => a.day - b.day);

  const events: SimRunTimeline['events'] = [];
  let st = createRun(rec.config, ctx);
  for (let i = 0; i < days; i++) {
    const res = stepDay(st, rec.envSeries[i]!, rec.config, ctx, rec.observations ?? []);
    st = res.state;
    for (const ev of res.events) {
      events.push({
        day: ev.dayIndex,
        kind: ev.kind,
        message: ev.message,
        ...(ev.kind === 'assimilated' ? { metric: ev.data.metric, innovation: ev.data.innovation } : {}),
      });
    }
  }
  // dayIndex here is always overridden by the live controller value at the
  // call site ({...timeline, dayIndex}); 0 keeps the initial shape honest.
  return { days, dayIndex: 0, interventions, events };
}
