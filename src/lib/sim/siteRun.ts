import { ARCHETYPE_FOR_SURFACE } from '@/creative/archetypes';
import { hashString } from './rng';
import { assetLibrary } from '@/data/assets';
import { cropLibrary } from '@/data/crops';
import { growingTargetKey, parseTargetCellKey, targetCellKey } from '@/lib/growingTargets';
import { runAssetPhysicsSnapshot } from '@/lib/localApi';
import { effectivePlantingArea } from '@/lib/plan';
import type { Environment, EnvironmentAssetInstance, ExhaustRouting, GrowingTargetRef, Observation, PlanState } from '@/types';
import { buildNeighborCache } from './ecosystem';
import { createRun, stepDay, type SimRunCtx } from './engine';
import { isoDayNumber, isoFromDayNumber } from './environment';
import type { ClimateEquipmentInput } from './environment-climate';
import { freezeRunModelInputs, inspectRunModelSupport } from './model-inputs';
import { canonicalizeObservations } from './observations';
import { computeDailyResourceDemand, stepResourceLedger, type WorldResourceAllocation } from './resources';
import { computeTreeCoupledDailyEnvironments } from './siteTreeBridge';
import { bucketCapacityMm, soilWaterParams } from './soil-water';
import type { DailyEnvironment, Intervention, RunConfig, RunRecord, RunSummary, SimState } from './types';

const order = ['layout-change', 'equipment-remove', 'equipment-install', 'equipment-move',
  'equipment-capacity', 'schedule-change', 'crop-remove', 'crop-harvest', 'crop-plant'] as const;

type Disposition = 'retain-identity' | 'move' | 'remove-with-accounting' | 'reject';
export type DatedExperimentEvent = {
  id: string; date: string; target: GrowingTargetRef; disposition?: Disposition; confirmed?: boolean;
} & (
  | { kind: 'crop-plant'; cell: string; cropId: number }
  | { kind: 'crop-harvest'; cell: string }
  | { kind: 'crop-remove'; cell: string }
  | { kind: 'equipment-install'; instance: EnvironmentAssetInstance }
  | { kind: 'equipment-remove'; instanceId: string }
  | { kind: 'equipment-move'; instanceId: string; x: number; y: number }
  | { kind: 'equipment-capacity'; capacity: Partial<ClimateEquipmentInput> }
  | { kind: 'schedule-change'; setpoints: NonNullable<Environment['setpoints']> }
  | { kind: 'layout-change'; cell: string; ground: string; destinationCell?: string }
);

const byId = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
function validDate(date: string) {
  return /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date))
    && new Date(date).toISOString().slice(0, 10) === date;
}

export function validateAndOrderExperimentEvents(events: readonly DatedExperimentEvent[], horizonStart: string,
  horizonEnd: string, validTargetKeys: Iterable<string>) {
  if (!validDate(horizonStart) || !validDate(horizonEnd) || horizonStart > horizonEnd) throw new Error('Invalid horizon');
  const keys = new Set(validTargetKeys);
  const ids = new Set<string>();
  for (const e of events) {
    if (!e.id.trim() || ids.has(e.id)) throw new Error('Missing or duplicate event id');
    ids.add(e.id);
    if (!validDate(e.date) || e.date < horizonStart || e.date > horizonEnd) throw new Error('Invalid event date');
    if (!order.includes(e.kind) || !keys.has(growingTargetKey(e.target))) throw new Error('Unknown event or target');
  }
  return [...events].sort((a, b) => byId(a.date, b.date) || order.indexOf(a.kind) - order.indexOf(b.kind) || byId(a.id, b.id));
}

function inside(plan: PlanState, cell: string) {
  const [x, y] = cell.split(',').map(Number);
  return /^\d+,\d+$/.test(cell) && x! * plan.cellM < plan.widthM && y! * plan.cellM < plan.heightM;
}

export function applyDatedStructuralEventPreview(plan: PlanState, state: SimState, event: DatedExperimentEvent) {
  const affectedCells = Object.keys(state.cells).filter(key => {
    const { target, localCellKey } = parseTargetCellKey(key);
    return growingTargetKey(target) === growingTargetKey(event.target) && (!('cell' in event) || localCellKey === event.cell);
  }).sort();
  const occupied = affectedCells.length > 0;
  const disposition = event.disposition ?? (occupied && (event.kind === 'layout-change' || event.kind === 'crop-remove')
    ? 'reject' : 'retain-identity');
  const requiresConfirmation = occupied && (disposition === 'move' || disposition === 'remove-with-accounting');
  let reason: string | undefined;
  if ('cell' in event && !inside(plan, event.cell)) reason = 'Cell outside plan';
  else if (disposition === 'reject') reason = 'Explicit crop disposition required';
  else if (event.kind === 'crop-plant' && occupied && !state.cells[affectedCells[0]!]!.harvested) reason = 'Occupied cell';
  else if (event.kind === 'crop-remove' && (!occupied || disposition !== 'remove-with-accounting')) reason = 'Removal needs accounting';
  else if (disposition === 'move' && (event.kind !== 'layout-change' || !occupied || !event.destinationCell
    || !inside(plan, event.destinationCell) || state.cells[targetCellKey(event.target, event.destinationCell)])) reason = 'Invalid move';
  else if (disposition === 'remove-with-accounting' && event.kind !== 'crop-remove' && event.kind !== 'layout-change') reason = 'Invalid removal';
  return { ok: !reason, affectedCells, disposition, requiresConfirmation, reason };
}

type Policy = 'proportional' | 'priority';
type Supply = { waterL?: number; dailyWaterInflowL?: number; electricityKwh?: number; co2Kg?: number };
export interface SiteRunConfig {
  siteId: string; startDate: string; dayCount: number; allocationPolicy: Policy;
  priorityOrder?: string[]; sharedSupplies?: Supply; signal?: AbortSignal;
  coupleNestedClimates?: boolean;
  worlds: Array<{
    worldId: string; environment: Environment; config: RunConfig; envSeries: DailyEnvironment[];
    exhaustRouting?: ExhaustRouting;
    connectedToShared?: { water?: boolean; electricity?: boolean; co2?: boolean };
    ctx?: SimRunCtx; observations?: Observation[]; events?: DatedExperimentEvent[];
  }>;
}

function amount(n: number) {
  if (!Number.isFinite(n) || n < 0) throw new Error('Invalid resource amount');
  return n;
}

/** One resource in its native unit. Canonical order also fixes floating-point reduction order. */
export function allocateSharedSupply(demands: readonly { worldId: string; demand: number }[], available: number,
  policy: Policy, priorityOrder: readonly string[] = []) {
  amount(available);
  const rank = (id: string) => {
    const index = priorityOrder.indexOf(id);
    return policy === 'priority' && index >= 0 ? index : Infinity;
  };
  if (policy !== 'priority' && policy !== 'proportional') throw new Error('Unknown allocation policy');
  const sorted = [...demands].sort((a, b) => rank(a.worldId) - rank(b.worldId) || byId(a.worldId, b.worldId));
  const total = amount(sorted.reduce((s, w) => s + amount(w.demand), 0));
  let spent = 0;
  const shares = new Map<string, number>();
  for (const { worldId, demand } of sorted) {
    if (shares.has(worldId)) throw new Error('Duplicate world');
    const share = total <= available ? demand : policy === 'priority' ? demand : available * (demand / total);
    const allocated = total <= available ? demand : Math.min(share, Math.max(0, available - spent));
    shares.set(worldId, allocated);
    spent += allocated;
  }
  if (Math.abs(spent - Math.min(total, available)) > 1e-12) throw new Error('Shared balance failed');
  return shares;
}

type World = SiteRunConfig['worlds'][number];

function prepare(world: World, start: string, days: number) {
  const w = structuredClone(world);
  const c = w.config;
  const support = inspectRunModelSupport(c, c.modelInputs !== undefined);
  if (!support.canReplay) throw new Error(support.reasons.join(' '));
  if (c.startDate !== start || c.dayCount !== days || w.envSeries.length !== days
    || w.envSeries.some((day, i) => day.date !== isoFromDayNumber(isoDayNumber(start) + i))) throw new Error('World horizon mismatch');
  if (w.envSeries.some(d => ![d.tMinC, d.tMaxC, d.etoMm, d.precipMm, d.gddBase10C].every(Number.isFinite))) {
    throw new Error('Non-finite daily forcing');
  }
  const environment = { ...(c.environment ?? w.environment), plan: c.basePlan };
  const keys = new Set<string>(['floor']);
  for (const space of environment.layout?.growingSpaces ?? []) {
    for (const l of space.levels) keys.add(growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: l.id }));
  }
  if (days < 1) throw new Error('Empty experiment horizon');
  const end = w.envSeries[days - 1]!.date;
  const events = validateAndOrderExperimentEvents(w.events ?? [], start, end, keys);
  const writes = new Set<string>();
  const crops = c.modelInputs?.crops ?? w.ctx?.crops ?? cropLibrary;
  for (const e of events) {
    if ('cell' in e && !inside(c.basePlan, e.cell)) throw new Error('Invalid event cell');
    if (e.kind === 'crop-plant' && !crops.some(crop => crop.id === e.cropId)) throw new Error('Unknown planting crop');
    if (e.kind === 'equipment-install') {
      const mount = e.instance.mount;
      if (!assetLibrary.some(a => a.slug === e.instance.slug && a.physics) ||
        (mount.kind === 'environment' ? 'floor' : growingTargetKey(mount)) !== growingTargetKey(e.target)) {
        throw new Error('Unknown equipment or mismatched mount');
      }
    }
    if (e.kind === 'equipment-capacity') for (const value of Object.values(e.capacity)) if (value !== null) amount(value);
    if (e.kind === 'schedule-change' && Object.values(e.setpoints).some(n => !Number.isFinite(n))) throw new Error('Invalid setpoint');
    if (e.kind === 'crop-plant' || e.kind === 'crop-harvest' || e.kind === 'crop-remove') {
      const key = e.date + ':' + targetCellKey(e.target, e.cell);
      if (writes.has(key)) throw new Error('Conflicting same-day crop events');
      writes.add(key);
    }
  }
  for (const iv of c.interventions) {
    if ('cell' in iv && (!inside(c.basePlan, iv.cell) || writes.has(iv.date + ':' + targetCellKey(iv.target ?? { kind: 'floor' }, iv.cell)))) {
      throw new Error('Invalid or conflicting crop intervention');
    }
    if ('target' in iv && iv.target && !keys.has(growingTargetKey(iv.target))) throw new Error('Invalid intervention target');
    if ('date' in iv && (!validDate(iv.date) || iv.date < start || iv.date > end)) throw new Error('Invalid intervention date');
  }
  for (const key of Object.keys(c.basePlan.targets ?? {})) if (!keys.has(key)) throw new Error('Invalid plan target');
  const summary: RunSummary = {
    daysSimulated: 0, rainMm: 0, irrigatedMm: 0, etoMmTotal: 0, totalYieldKg: 0, yieldKgByCrop: {},
    stressCellDays: 0, waterUseMm: 0, stressDays: { water: 0, heat: 0, cold: 0, nitrogen: 0 },
    outbreakDays: 0, meanNitrogenKgHa: 0, harvestReadyDay: null, matureCells: 0, cellCount: 0, eventCounts: {},
  };
  return { ...w, environment, events, summary, support, observations: canonicalizeObservations(w.observations ?? []),
    state: createRun(c, w.ctx), waterCurtailed: false, removed: [] as { date: string; cell: string; state: SimState['cells'][string] }[] };
}
type Participant = ReturnType<typeof prepare>;

function withEquipment(c: RunConfig, room: ClimateEquipmentInput, targets: RunConfig['climateTargetEquipment']): RunConfig {
  return { ...c, climateEquipment: room, climateTargetEquipment: targets,
    ...(c.environmentModelInputs && { environmentModelInputs: { ...c.environmentModelInputs,
      climateEquipment: room, climateTargetEquipment: targets ?? {} } }) };
}

function applyChange(w: Participant, e: DatedExperimentEvent) {
  const plan = w.config.basePlan;
  const preview = applyDatedStructuralEventPreview(plan, w.state, e);
  if (!preview.ok || (preview.requiresConfirmation && !e.confirmed)) throw new Error(preview.reason ?? 'Confirmation required');
  const { date, target } = e;
  if (e.kind === 'equipment-move' || e.kind === 'equipment-install') {
    const instance = e.kind === 'equipment-install' ? e.instance : w.environment.instances?.find(i => i.id === e.instanceId);
    const { x, y } = e.kind === 'equipment-install' ? e.instance : e;
    if (!instance || !Number.isFinite(x + y) || x < 0 || y < 0 || !(instance.widthM > 0 && instance.depthM > 0)
      || x + instance.widthM > plan.widthM || y + instance.depthM > plan.heightM) throw new Error('Invalid equipment footprint');
  }
  if (e.kind === 'crop-harvest' || e.kind === 'crop-plant') {
    if (e.kind === 'crop-harvest' && !preview.affectedCells.length) throw new Error('Harvest requires a planted cell');
    const iv: Intervention = e.kind === 'crop-harvest' ? { kind: 'harvest', date, target, cell: e.cell }
      : { kind: 'plant', date, target, cell: e.cell, cropId: e.cropId };
    w.config = { ...w.config, interventions: [...w.config.interventions, iv] };
    if (e.kind === 'crop-plant') {
      if (target.kind === 'floor') plan.planting[e.cell] = e.cropId;
      else {
        const targets = plan.targets ??= {};
        const plane = targets[growingTargetKey(target)] ??= {
          growingSpaceId: target.growingSpaceId, levelId: target.levelId, planting: {},
        };
        plane.planting[e.cell] = e.cropId;
      }
    }
    return;
  }
  if (e.kind === 'layout-change' || e.kind === 'crop-remove') {
    const key = targetCellKey(target, e.cell);
    const cell = w.state.cells[key];
    if (cell && preview.requiresConfirmation) {
      if (e.kind === 'layout-change' && e.destinationCell) {
        if (e.disposition !== 'move') throw new Error('Unexpected destination');
        w.state.cells[targetCellKey(target, e.destinationCell)] = cell;
      } else w.removed.push({ date, cell: key, state: cell });
      const plane = target.kind === 'floor' ? plan : plan.targets?.[growingTargetKey(target)];
      if (plane) {
        if (e.kind === 'layout-change' && e.destinationCell) {
          plane.planting[e.destinationCell] = cell.cropId;
          if (plane.plantedAt?.[e.cell]) plane.plantedAt[e.destinationCell] = plane.plantedAt[e.cell]!;
        }
        delete plane.planting[e.cell];
        delete plane.plantedAt?.[e.cell];
      }
      delete w.state.cells[key];
      const crops = w.config.modelInputs?.crops ?? w.ctx?.crops ?? cropLibrary;
      w.state.neighbors = buildNeighborCache(w.state.cells, id => crops.find(c => c.id === id));
    }
    if (e.kind === 'crop-remove') return;
    if (target.kind !== 'floor') throw new Error('Ground changes require floor target');
    plan.ground[e.cell] = e.ground;
  }
  const env = w.environment;
  const instances = env.instances ??= [];
  if (e.kind === 'equipment-install') {
    if (instances.some(i => i.id === e.instance.id)) throw new Error('Duplicate equipment');
    instances.push(e.instance);
  } else if (e.kind === 'equipment-remove' || e.kind === 'equipment-move') {
    const index = instances.findIndex(i => i.id === e.instanceId);
    if (index < 0) throw new Error('Missing equipment');
    if (e.kind === 'equipment-remove') {
      const mount = instances[index]!.mount;
      if ((mount.kind === 'environment' ? 'floor' : growingTargetKey(mount)) !== growingTargetKey(target)) {
        throw new Error('Removal target does not own equipment');
      }
      instances.splice(index, 1);
    } else Object.assign(instances[index]!, { x: e.x, y: e.y, mount: target });
  } else if (e.kind === 'schedule-change') {
    env.setpoints = { ...env.setpoints, ...e.setpoints };
  }
  const { plan: _plan, ...snapshot } = env;
  w.config = { ...w.config, environment: snapshot, climateModel: w.config.climateModel ?? 'environment-v1' };
  if (e.kind === 'schedule-change') return;
  const physics = runAssetPhysicsSnapshot(env, plan);
  if (e.kind === 'equipment-capacity') {
    const room = { ...w.config.climateEquipment ?? physics.room, ...e.capacity };
    const targets = { ...w.config.climateTargetEquipment ?? physics.targets };
    const key = growingTargetKey(target);
    targets[key] = { ...targets[key] ?? physics.room, ...e.capacity };
    w.config = withEquipment(w.config, room, targets);
  } else {
    w.config = withEquipment({ ...w.config, assetPhysics: physics }, physics.room, physics.targets);
  }
}

// Accumulate the reducer's own daily statistics. No biological calculations here.
function advance(w: Participant, day: DailyEnvironment, config: RunConfig) {
  const { state, dayStats, effectiveEnv, events } = stepDay(w.state, day, config, w.ctx, w.observations,
    { skipCumulativeEvents: true });
  state.events.push(...events);
  w.state = state;
  const s = w.summary;
  s.daysSimulated++;
  s.rainMm += effectiveEnv.precipMm;
  s.etoMmTotal += effectiveEnv.etoMm;
  s.stressCellDays += dayStats.stressCellDays;
  s.waterUseMm += dayStats.waterUseMm;
  s.outbreakDays += dayStats.outbreakDays;
  for (const key of ['water', 'heat', 'cold', 'nitrogen', 'light'] as const) {
    const count = dayStats.stressDays[key];
    if (count !== undefined) s.stressDays[key] = (s.stressDays[key] ?? 0) + count;
  }
  for (const event of events) {
    s.eventCounts[event.kind] = (s.eventCounts[event.kind] ?? 0) + 1;
    if (event.kind === 'irrigated') s.irrigatedMm += event.data?.totalMm ?? 0;
    if (event.kind === 'harvest-ready') s.harvestReadyDay ??= event.dayIndex;
    if (event.kind === 'harvested' && event.cropId !== undefined) {
      s.yieldKgByCrop[event.cropId] = (s.yieldKgByCrop[event.cropId] ?? 0) + (event.data?.yieldKg ?? 0);
    }
  }
}

function finish(w: Participant) {
  const { state, summary: s } = w;
  const cells = Object.values(state.cells);
  s.cellCount = cells.length;
  s.matureCells = cells.filter(c => c.biomassFrac >= 1).length;
  s.meanNitrogenKgHa = cells.reduce((sum, c) => sum + c.nitrogenKgHa, 0) / (cells.length || 1);
  for (const k of ['rainMm', 'etoMmTotal', 'irrigatedMm', 'meanNitrogenKgHa', 'waterUseMm'] as const) {
    s[k] = Math.round(s[k] * 10) / 10;
  }
  s.totalYieldKg = Math.round(Object.values(s.yieldKgByCrop).reduce((a, b) => a + b, 0) * 100) / 100;
  for (const key of Object.keys(s.yieldKgByCrop)) s.yieldKgByCrop[key] = Math.round(s.yieldKgByCrop[key]! * 100) / 100;
  if (w.support.model !== 'crop-model-v1') {
    s.yieldBasis = 'dry-matter';
    s.modelQualification = { status: 'qualified', reasons: [...new Set([...w.support.reasons, ...state.modelQualificationReasons ?? []])] };
    s.rootZoneBalanceResidualAccumulatedMm = cells.reduce((n, c) => n + (c.rootZoneResidualAccumulatedMm ?? 0), 0);
    s.rootZoneBalanceResidualMaxAbsMm = cells.reduce((n, c) => Math.max(n, c.rootZoneResidualMaxAbsMm ?? 0), 0);
    s.rootZoneReplantDrainageMm = cells.reduce((n, c) => n + (c.rootZoneReplantDrainageMm ?? 0), 0);
    s.rootZoneExpansionInflowMm = cells.reduce((n, c) => n + (c.rootZoneExpansionInflowMm ?? 0), 0);
  }
  return { finalState: state, events: state.events, summary: s };
}

type Experiment = RunRecord & { experimentEvents?: DatedExperimentEvent[] };
export function replayExperimentToDay(record: Experiment, days: number, ctx: SimRunCtx = {}) {
  const { config, envSeries } = record;
  if (!Number.isInteger(days) || days < 0 || days > envSeries.length) throw new Error('Invalid experiment boundary');
  const p = config.basePlan;
  const environment: Environment = { ...(config.environment ?? {
    id: 'legacy', label: record.label, farmId: p.farmId, x: 0, y: 0, widthM: p.widthM, heightM: p.heightM,
    cellM: p.cellM, archetype: ARCHETYPE_FOR_SURFACE[p.surface ?? 'outdoor'],
  }), plan: p };
  const w = prepare({ worldId: environment.id, environment, config, ctx, envSeries, observations: record.observations,
    events: record.experimentEvents }, config.startDate, envSeries.length);
  for (const day of envSeries.slice(0, days)) {
    for (const event of w.events) if (event.date === day.date) applyChange(w, event);
    advance(w, day, w.config);
  }
  return { ...finish(w), removed: w.removed, environment: w.environment };
}

export function forkExperimentRun(parent: Experiment, afterDayCount: number,
  patch: { interventions?: Intervention[]; events?: DatedExperimentEvent[] }, ctx: SimRunCtx = {}) {
  const boundary = parent.envSeries[afterDayCount - 1]?.date;
  if (!Number.isInteger(afterDayCount) || afterDayCount < 0 || afterDayCount > parent.envSeries.length) throw new Error('Invalid boundary');
  for (const e of [...patch.events ?? [], ...patch.interventions ?? []]) {
    if (e.kind === 'weather' || e.kind === 'surface' || (boundary && e.date <= boundary)) throw new Error('New baseline required before or at boundary');
  }
  const support = inspectRunModelSupport(parent.config);
  if (!support.canReplay) throw new Error(support.reasons.join(' '));
  const { config, envSeries, observations } = structuredClone(parent);
  config.interventions.push(...structuredClone(patch.interventions ?? []));
  const keys = new Set(['floor']);
  for (const space of config.environment?.layout?.growingSpaces ?? []) {
    for (const l of space.levels) keys.add(growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: l.id }));
  }
  const experimentEvents = validateAndOrderExperimentEvents(structuredClone([...parent.experimentEvents ?? [], ...patch.events ?? []]),
    config.startDate, envSeries[envSeries.length - 1]!.date, keys);
  if (!config.modelInputs || config.modelInputs.model === 'run-inputs-v1') {
    const plants: Intervention[] = experimentEvents.flatMap(e => e.kind === 'crop-plant'
      ? [{ kind: 'plant' as const, date: e.date, cell: e.cell, target: e.target, cropId: e.cropId }] : []);
    config.modelInputs = freezeRunModelInputs({ ...config, interventions: [...config.interventions, ...plants] }, ctx, config.modelInputs);
  }
  const record = {
    id: parent.id + ':fork:' + afterDayCount + ':' + hashString(JSON.stringify([config.interventions, experimentEvents])),
    parentId: parent.id, farmId: parent.farmId, forkedAtDay: afterDayCount, label: parent.label + ' ⟂ d' + afterDayCount,
    createdAt: new Date().toISOString(), config, envSeries, observations, experimentEvents,
    status: 'complete' as const, summary: parent.summary,
  };
  const result = replayExperimentToDay(record, envSeries.length, ctx);
  return { ...record, summary: result.summary, removed: result.removed };
}

function demandFor(w: Participant, day: DailyEnvironment) {
  const c = w.config;
  const eq = c.assetPhysics?.room ?? runAssetPhysicsSnapshot(w.environment, c.basePlan).room;
  const room = c.environmentModelInputs?.climateEquipment ?? c.climateEquipment;
  const keys = new Set(Object.keys(w.state.cells));
  for (const iv of c.interventions) {
    if (iv.kind === 'plant' && iv.date === day.date) keys.add(targetCellKey(iv.target ?? { kind: 'floor' }, iv.cell));
  }
  const capacity = bucketCapacityMm(soilWaterParams(c.soilOverride?.awcMmPerCm ?? c.modelInputs?.soil?.awcMmPerCm ?? w.ctx?.soil?.awcMmPerCm));
  const crops = c.modelInputs?.crops ?? w.ctx?.crops ?? cropLibrary;
  let mm = 0;
  for (const key of keys) {
    const cell = w.state.cells[key]!;
    const { target, localCellKey } = parseTargetCellKey(key);
    const tk = growingTargetKey(target);
    let requested = 0;
    for (const iv of c.interventions) {
      if (iv.kind !== 'irrigate' || iv.date !== day.date) continue;
      if (!iv.allTargets && growingTargetKey(iv.target ?? { kind: 'floor' }) !== tk) continue;
      if (!iv.cells?.length || iv.cells.includes(iv.allTargets ? key : localCellKey)) requested += amount(iv.mm);
    }
    const hydro = c.assetPhysics?.soillessCells[tk]?.includes(localCellKey);
    if (cell && !cell.dead && cell.plantedAtDay <= w.state.dayIndex) {
      const crop = crops.find(item => item.id === cell.cropId);
      if (hydro && !cell.harvested) requested = Math.max(requested, crop?.waterNeedMmDay ?? 0);
      else if (!hydro && w.support.model === 'crop-model-v1' && c.autoIrrigate === 'smart'
        && cell.moistureFrac + requested / capacity < 0.45 && crop?.category !== 'fungus') requested += 12;
    }
    mm += requested;
  }
  return { ...computeDailyResourceDemand(w.environment, { ...day, rhPct: day.rhMeanPct },
    { ...eq, ...room }, mm * c.basePlan.cellM ** 2), worldId: w.worldId };
}

function constrained(w: Participant, demand: ReturnType<typeof demandFor>, allocation: WorldResourceAllocation) {
  let c = w.config;
  const power = demand.electricityKwh ? allocation.electricityKwh / demand.electricityKwh : 1;
  const gas = demand.co2Kg ? allocation.co2Kg / demand.co2Kg : 1;
  if (power < 1 || gas < 1) {
    const scale = (eq: ClimateEquipmentInput) => ({
      ...eq, lightingW: eq.lightingW * power, ppfdUmol: eq.ppfdUmol * power,
      heatingKw: eq.heatingKw * power, coolingKw: eq.coolingKw * power,
      dehumLpd: eq.dehumLpd * power, co2KgDay: (eq.co2KgDay ?? 0) * gas,
    });
    const room = c.environmentModelInputs?.climateEquipment ?? c.climateEquipment ?? c.assetPhysics?.room;
    const targets = c.environmentModelInputs?.climateTargetEquipment ?? c.climateTargetEquipment ?? c.assetPhysics?.targets ?? {};
    if (room) c = withEquipment(c, scale(room), Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, scale(v!)])));
  }
  if (allocation.waterShortL > 0) {
    w.waterCurtailed = true;
    const physics = c.assetPhysics ?? runAssetPhysicsSnapshot(w.environment, c.basePlan);
    // A zero-capacity store means unlimited soil irrigation in legacy runs. Disable pulses explicitly.
    c = { ...c, assetPhysics: { ...physics, room: { ...physics.room, waterStoreL: allocation.waterL } },
      ...(allocation.waterL === 0 && { autoIrrigate: 'off', interventions: c.interventions.filter(iv => iv.kind !== 'irrigate') }) };
    w.state = { ...w.state, waterStoreL: allocation.waterL };
  } else if (w.waterCurtailed && allocation.waterL > 0 && c.assetPhysics?.room.waterStoreL) {
    const refill = Math.min(c.assetPhysics.room.waterStoreL, allocation.waterL);
    w.state = { ...w.state, waterStoreL: Math.max(w.state.waterStoreL ?? 0, refill) };
  }
  return c;
}

function plantCount(w: Participant) {
  const crops = w.config.modelInputs?.crops ?? w.ctx?.crops ?? cropLibrary;
  const groups = new Map<number, { cells: number; cellM: number; system: string }[]>();
  for (const [key, cell] of Object.entries(w.state.cells)) {
    const { target, localCellKey } = parseTargetCellKey(key);
    const ground = w.config.basePlan.ground[localCellKey] ?? '';
    const kind = target.kind === 'growing-level'
      ? w.environment.layout?.growingSpaces.find(s => s.id === target.growingSpaceId)?.kind : undefined;
    const system = target.kind === 'floor'
      ? w.config.assetPhysics?.soillessCells.floor?.includes(localCellKey) || ground.includes('hydro') ? 'hydro'
        : /pot|container/.test(ground) ? 'containers' : 'soil-beds'
      : kind === 'rack' ? 'racks' : kind === 'hydro' ? 'hydro' : kind === 'bench' ? 'containers' : 'soil-beds';
    const parts = groups.get(cell.cropId) ?? [];
    parts.push({ cells: 1, cellM: w.config.basePlan.cellM, system });
    groups.set(cell.cropId, parts);
  }
  let count = 0;
  for (const [id, parts] of groups) {
    const crop = crops.find(c => c.id === id);
    if (!crop) throw new Error('Unknown crop ' + id);
    count += effectivePlantingArea(crop, parts);
  }
  return count;
}

export function simulateSiteRun(input: SiteRunConfig, signal = input.signal) {
  let failedWorldId: string | null = null;
  try {
    if (!validDate(input.startDate) || !Number.isInteger(input.dayCount) || input.dayCount < 1 || !input.worlds.length
      || !['priority', 'proportional'].includes(input.allocationPolicy)) throw new Error('Invalid site configuration');
    const ids = new Set<string>();
    const worlds = [...input.worlds].sort((a, b) => byId(a.worldId, b.worldId)).map(world => {
      failedWorldId = world.worldId;
      signal?.throwIfAborted();
      if (!world.worldId || ids.has(world.worldId)) throw new Error('Duplicate or missing world id');
      ids.add(world.worldId);
      return prepare(world, input.startDate, input.dayCount);
    });
    failedWorldId = null;
    const supply = input.sharedSupplies ?? {};
    for (const value of Object.values(supply)) amount(value);
    let waterL = amount(supply.waterL ?? 0);
    const totals = { waterL: 0, electricityKwh: 0, co2Kg: 0, plantCount: 0, cellCount: 0 };
    const days = [];
    let previousTreeClimate: ReturnType<typeof computeTreeCoupledDailyEnvironments>['solvedByWorldId'] | undefined;
    for (let i = 0; i < input.dayCount; i++) {
      signal?.throwIfAborted();
      const date = worlds[0]!.envSeries[i]!.date;
      const requests = worlds.map(w => {
        failedWorldId = w.worldId;
        for (const e of w.events) if (e.date === date) applyChange(w, e);
        return demandFor(w, w.envSeries[i]!);
      });
      const startL = waterL;
      waterL = amount(waterL + amount(supply.dailyWaterInflowL ?? 0));
      const share = (resource: 'water' | 'electricity' | 'co2', key: 'waterL' | 'electricityKwh' | 'co2Kg', available: number) =>
        allocateSharedSupply(requests.flatMap((d, j) => worlds[j]!.connectedToShared?.[resource]
          ? [{ worldId: d.worldId, demand: d[key] }] : []), available, input.allocationPolicy, input.priorityOrder);
      const water = share('water', 'waterL', waterL);
      const electricity = share('electricity', 'electricityKwh', supply.electricityKwh ?? 0);
      const co2 = share('co2', 'co2Kg', supply.co2Kg ?? 0);
      const tree = input.coupleNestedClimates === true
        ? computeTreeCoupledDailyEnvironments(worlds.map(w => ({
          worldId: w.worldId, environment: w.environment, day: w.envSeries[i]!, exhaustRouting: w.exhaustRouting,
          equipment: w.config.environmentModelInputs?.climateEquipment ?? w.config.climateEquipment
            ?? w.config.assetPhysics?.room ?? runAssetPhysicsSnapshot(w.environment, w.config.basePlan).room,
        })), i, previousTreeClimate)
        : undefined;
      previousTreeClimate = tree?.solvedByWorldId;
      const allocations = worlds.map((w, j) => {
        const id = w.worldId;
        failedWorldId = id;
        signal?.throwIfAborted();
        const d = requests[j]!;
        const litres = water.get(id) ?? d.waterL;
        const kwh = electricity.get(id) ?? d.electricityKwh;
        const kg = co2.get(id) ?? d.co2Kg;
        const a: WorldResourceAllocation = { worldId: id, waterL: litres, electricityKwh: kwh, co2Kg: kg,
          waterShortL: d.waterL - litres, electricityShortKwh: d.electricityKwh - kwh, co2ShortKg: d.co2Kg - kg };
        const ledger = stepResourceLedger(null, d, a, { waterL: litres, co2Kg: kg });
        totals.waterL += ledger.water.deliveredL;
        totals.electricityKwh += ledger.electricity.suppliedKwh;
        totals.co2Kg += ledger.co2.usedKg;
        const dayConfig = constrained(w, d, a);
        advance(w, tree?.adjustedEnvByWorldId[id] ?? w.envSeries[i]!, dayConfig);
        return { ...a, ledger };
      });
      const withdrawnL = [...water.values()].reduce((sum, value) => sum + value, 0);
      waterL = Math.max(0, waterL - withdrawnL);
      const inflowL = supply.dailyWaterInflowL ?? 0;
      const residualL = startL + inflowL - withdrawnL - waterL;
      if (Math.abs(residualL) > 1e-12) throw new Error('Shared water balance failed');
      days.push({ date, startL, inflowL, withdrawnL, endL: waterL, residualL, allocations, ...(tree && { treeClimate: tree.solvedByWorldId }) });
    }
    let yieldKg = 0;
    const bases = new Set<string>();
    const outputs = worlds.map(w => {
      failedWorldId = w.worldId;
      const result = finish(w);
      bases.add(result.summary.yieldBasis ?? 'fresh-matter');
      yieldKg += result.summary.totalYieldKg;
      totals.cellCount += result.summary.cellCount;
      totals.plantCount += plantCount(w);
      return { worldId: w.worldId, ...result, removed: w.removed };
    });
    signal?.throwIfAborted();
    return { status: 'complete' as const, siteId: input.siteId, allocationPolicy: input.allocationPolicy, worlds: outputs, days,
      summary: { ...totals, totalYieldKg: bases.size === 1 ? yieldKg : null, yieldBasis: bases.size === 1 ? [...bases][0] : 'incompatible' } };
  } catch (error) {
    return { status: 'failed' as const, failedWorldId, error: String(error), summary: null, preservedInputs: true as const };
  }
}
