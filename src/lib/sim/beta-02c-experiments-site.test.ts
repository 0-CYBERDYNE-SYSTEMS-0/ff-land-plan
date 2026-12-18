import { cropThermalParams } from '@/data/cropThermalParams';
import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { environmentSnapshot, makeEnvironment } from '@/lib/environment-model';
import { runAssetPhysicsSnapshot } from '@/lib/localApi';
import { computeStats } from '@/lib/plan';
import { cropLibrary } from '@/data/crops';
import { createRun, simulateRun } from './engine';
import { resolvePlaybackScene } from './frozenScene';
import { freezeRunModelInputs } from './model-inputs';
import { areSimMutationsPaused, capturePendingSimWorkSnapshot, pauseSimMutations, registerPendingSimWorkProvider,
  resumeSimMutations, WorkerGenerationToken } from './pendingWork';
import { replayRunToDay } from './replay-cache';
import { allocateSharedSupply, applyDatedStructuralEventPreview, forkExperimentRun, replayExperimentToDay,
  simulateSiteRun, validateAndOrderExperimentEvents, type DatedExperimentEvent, type SiteRunConfig } from './siteRun';
import { compareRunsWithContext } from './timeline';
import type { DailyEnvironment, RunConfig, RunRecord } from './types';

const startDate = '2026-06-01';
const target = { kind: 'floor' } as const;
function world(worldId: string, cropId = 2) {
  const environment = makeEnvironment(1, { archetype: 'grow-room', widthM: 2, heightM: 2, cellM: 0.25 }, worldId, startDate);
  const plan = environment.plan;
  plan.planting = { '0,0': cropId, '1,0': cropId };
  environment.instances = ['grow-light', 'co2-tank'].map((slug, i) => ({
    id: slug, slug, mount: target, x: 0.25 + i, y: 0.25, widthM: 0.5, depthM: 0.25,
  }));
  const physics = runAssetPhysicsSnapshot(environment, plan);
  const config: RunConfig = {
    farmId: 1, startDate, dayCount: 4, seed: 12, scenario: 'baseline', tempDeltaC: 0, precipMultiplier: 1,
    basePlan: plan, environment: environmentSnapshot(environment), assetPhysics: physics, climateModel: 'environment-v1',
    climateEquipment: physics.room, climateTargetEquipment: physics.targets,
    interventions: [{ kind: 'irrigate', date: startDate, mm: 8 }],
  };
  config.modelInputs = freezeRunModelInputs(config, { crops: cropLibrary });
  const envSeries: DailyEnvironment[] = Array.from({ length: config.dayCount }, (_, i) => ({
    date: '2026-06-0' + (i + 1), tMinC: 18, tMaxC: 24, precipMm: 0, etoMm: 4, gddBase10C: 11, dliNaturalMol: 25,
    provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'default' },
  }));
  return { worldId, environment, config, envSeries };
}
function record(w = world('a')): RunRecord {
  return { id: w.worldId, farmId: 1, label: 'trial', status: 'complete', createdAt: startDate,
    config: w.config, envSeries: w.envSeries, summary: simulateRun(w.config, w.envSeries).summary };
}
function site(connected = false): SiteRunConfig {
  return { siteId: 'farm', startDate, dayCount: 4, allocationPolicy: 'proportional',
    worlds: ['b', 'a'].map(id => ({ ...world(id), connectedToShared: connected
      ? { water: true, electricity: true, co2: true } : undefined })) };
}
function complete(input: SiteRunConfig) {
  const result = simulateSiteRun(input);
  if (result.status !== 'complete') throw new Error(result.error);
  return result;
}

it('X-01 preserves the saved plan, shell, mounts and targets after edit, switch or deletion', () => {
  const run = record();
  const live = world('other').environment;
  run.config.basePlan.targets = { 'level/r/1': { growingSpaceId: 'r', levelId: '1', planting: { '0,0': 2 } } };
  live.plan.planting = {};
  live.archetype = 'open-field';
  for (const current of [{ plan: live.plan, environment: live }, { plan: live.plan }, {}]) {
    const scene = resolvePlaybackScene(run, current);
    expect(scene).toMatchObject({ isFrozenHistorical: true, hasLivePlanDrift: true, surface: 'indoor', archetype: 'grow-room' });
    expect(scene.plan).toBe(run.config.basePlan);
    expect(scene.environment).toBe(run.config.environment);
  }
  expect(resolvePlaybackScene(null, { environment: live, plan: live.plan }).plan).toBe(live.plan);
});

it('X-02 preserves unchanged inputs and distinguishes baseline alternatives', () => {
  const parent = record();
  const before = structuredClone(parent);
  const other = world('alternative', 15);
  other.config.basePlan.ground['0,1'] = 'raised-bed';
  other.environment.instances = [];
  other.config.environment = environmentSnapshot(other.environment);
  const physics = runAssetPhysicsSnapshot(other.environment, other.config.basePlan);
  Object.assign(other.config, { assetPhysics: physics, climateEquipment: physics.room, climateTargetEquipment: physics.targets });
  const alternative = record(other);
  expect(alternative.envSeries).toEqual(parent.envSeries);
  expect(alternative.summary.stressDays.light).toBeDefined();
  expect(compareRunsWithContext(parent, alternative).contextDiffs).toMatchObject({
    cropDiffers: true, environmentDiffers: true, weatherDiffers: false,
  });
  expect(parent).toEqual(before);
});

const change: DatedExperimentEvent = { id: 'lights', date: '2026-06-03', target, kind: 'schedule-change', setpoints: { photoperiodH: 0 } };
it('X-03 preserves a completed prefix and applies deterministic management and structural changes', () => {
  const parent = record();
  const before = structuredClone(parent);
  const patch = { events: [change], interventions: [{ kind: 'irrigate' as const, date: change.date, mm: 15 }] };
  const fork = forkExperimentRun(parent, 2, patch);
  for (const i of [0, 1, 2]) expect(replayExperimentToDay(fork, i).finalState).toEqual(replayRunToDay(parent, i));
  const result = replayExperimentToDay(fork, 4);
  expect(result).toEqual(replayExperimentToDay(structuredClone(fork), 4));
  expect(result.summary).toEqual(fork.summary);
  expect(result.finalState.climate?.dliMol).toBe(0);
  expect(result.summary.irrigatedMm).toBeGreaterThan(parent.summary.irrigatedMm);
  for (const date of [startDate, '2026-06-02', '2026-02-30', '2026-06-05']) {
    expect(() => forkExperimentRun(parent, 2, { events: [{ ...change, date }] })).toThrow();
  }
  const layout: DatedExperimentEvent = { kind: 'layout-change', target, cell: '0,0', id: 'layout', date: change.date, ground: 'path-gravel' };
  const preview = (event: DatedExperimentEvent) => applyDatedStructuralEventPreview(parent.config.basePlan, createRun(parent.config), event);
  expect(preview(layout).ok).toBe(false);
  const move = { ...layout, disposition: 'move' as const, destinationCell: '0,1' };
  expect(preview(move)).toMatchObject({ ok: true, affectedCells: ['0,0'], requiresConfirmation: true });
  expect(() => forkExperimentRun(parent, 2, { events: [move] })).toThrow(/confirmation/i);
  const moved = forkExperimentRun(parent, 2, { events: [{ ...move, confirmed: true }] });
  expect(replayExperimentToDay(moved, 4).finalState.cells['0,1']?.gddAccumC).toBeGreaterThan(0);
  expect(validateAndOrderExperimentEvents([change, layout], startDate, '2026-06-04', ['floor'])).toEqual([layout, change]);
  expect(() => validateAndOrderExperimentEvents([change, change], startDate, '2026-06-04', ['floor'])).toThrow(/duplicate/);
  expect(parent).toEqual(before);
});

it('X-04 seek, rerun and comparison share the same state and totals', () => {
  const run = record();
  expect(existsSync('src/lib/growth.ts')).toBe(false);
  const independent = simulateRun(run.config, run.envSeries);
  expect(replayRunToDay(run, 4)).toEqual(independent.finalState);
  expect(replayExperimentToDay(run, 4).summary).toEqual(independent.summary);
  expect(compareRunsWithContext(run, structuredClone(run))).toMatchObject({
    isMatchedCounterfactual: true, totalYieldKg: { delta: 0 }, waterUseMm: { delta: 0 },
  });
});

it('X-05 matches independent outputs and counts occupied area once', () => {
  const input = site();
  const result = complete(input);
  for (const w of input.worlds) {
    const { worldId, removed, ...output } = result.worlds.find(item => item.worldId === w.worldId)!;
    expect(worldId).toBe(w.worldId);
    expect(removed).toEqual([]);
    expect(output).toEqual(simulateRun(w.config, w.envSeries));
  }
  expect(result.summary.cellCount).toBe(4);
  expect(result.summary.plantCount).toBe(2 * computeStats(input.worlds[0]!.config.basePlan, cropLibrary).perCrop[0]!.plants);
  expect(result.summary.totalYieldKg).toBe(result.worlds.reduce((s, w) => s + w.summary.totalYieldKg, 0));
});

it.each(['priority', 'proportional'] as const)('X-06 conserves shared supplies in either order under %s', policy => {
  const input = site(true);
  input.allocationPolicy = policy;
  input.priorityOrder = ['b'];
  input.sharedSupplies = { waterL: 2, electricityKwh: 2, co2Kg: 4 };
  const full = complete(input);
  expect(full.worlds).toEqual(complete(site()).worlds);
  input.worlds.reverse();
  expect(complete(input)).toEqual(full);
  input.sharedSupplies = { waterL: 1, electricityKwh: 0.72, co2Kg: 0.02 };
  const scarce = complete(input);
  input.worlds.reverse();
  expect(complete(input)).toEqual(scarce);
  const first = scarce.days[0]!;
  expect(first.allocations[0]!.waterL).toBe(policy === 'priority' ? 0 : 0.5);
  for (const [key, supply] of [['waterL', 1], ['electricityKwh', 0.72], ['co2Kg', 0.02]] as const) {
    expect(Math.abs(first.allocations.reduce((s, a) => s + a[key], 0) - supply)).toBeLessThanOrEqual(1e-12);
  }
  expect(scarce.worlds[0]!.summary.irrigatedMm).toBeLessThan(full.worlds[0]!.summary.irrigatedMm);
  expect(scarce.worlds[0]!.finalState.climate!.dliMol).toBeLessThan(full.worlds[0]!.finalState.climate!.dliMol);
  expect(scarce.worlds[0]!.finalState.climate!.co2Ppm).toBeLessThan(full.worlds[0]!.finalState.climate!.co2Ppm);
  const shares = allocateSharedSupply([{ worldId: 'b', demand: 1 }, { worldId: 'a', demand: 2 }], 1, policy);
  expect(shares.get('a')).toBe(policy === 'priority' ? 1 : 2 / 3);
});

it('X-07 distinguishes cross-world benchmarks from matched comparisons', () => {
  const a = record();
  const b = record(world('b', 15));
  b.config.basePlan.widthM++;
  b.config.cropModelVersion = 'crop-model-v2';
  b.summary.yieldBasis = 'dry-matter';
  b.envSeries[0]!.precipMm++;
  b.envSeries.pop();
  const diff = compareRunsWithContext(a, b);
  expect(Object.values(diff.contextDiffs).every(Boolean)).toBe(true);
  expect(diff.isMatchedCounterfactual).toBe(false);
  expect(diff.warnings.length).toBeGreaterThan(0);
  expect(diff.totalYieldKg.delta).toBeNull();
});

it('X-08 rejects unsupported, mistargeted and cancelled participants atomically', () => {
  for (const mode of ['unsupported', 'target', 'cancel', 'runtime']) {
    const input = site();
    const bad = input.worlds[0]!;
    if (mode === 'unsupported') bad.config.cropModelVersion = 'crop-model-v4';
    if (mode === 'target') bad.events = [{ ...change, target: { kind: 'growing-level', growingSpaceId: 'gone', levelId: '1' } }];
    if (mode === 'runtime') bad.events = [{ id: 'bad', date: change.date, target, kind: 'equipment-remove', instanceId: 'gone' }];
    const before = structuredClone(input);
    const result = simulateSiteRun(input, mode === 'cancel' ? AbortSignal.abort() : undefined);
    expect(result).toMatchObject({ status: 'failed', summary: null, preservedInputs: true });
    if (mode !== 'cancel') expect(result.failedWorldId).toBe('b');
    expect(result).not.toHaveProperty('worlds');
    expect(input).toEqual(before);
  }
});

it('X-08 captures pending work by value and invalidates stale generations', () => {
  const token = new WorkerGenerationToken();
  const old = token.nextGeneration();
  const current = token.nextGeneration();
  expect(token.isCurrent(old)).toBe(false);
  expect(token.isCurrent(current)).toBe(true);
  const snapshot = { ...capturePendingSimWorkSnapshot(), hasIncompleteAsyncRun: true, activeWorkerGeneration: current,
    revision: 2, durableRevision: 1, containsUnsavedChanges: true, pendingEvents: [change] };
  const unregister = registerPendingSimWorkProvider(() => snapshot);
  pauseSimMutations();
  try {
    expect(areSimMutationsPaused()).toBe(true);
    expect(capturePendingSimWorkSnapshot()).toEqual(snapshot);
    capturePendingSimWorkSnapshot().pendingEvents.pop();
    expect(snapshot.pendingEvents).toHaveLength(1);
    token.invalidateAll();
    expect(token.isCurrent(current)).toBe(false);
  } finally {
    unregister();
    resumeSimMutations();
  }
  expect(areSimMutationsPaused()).toBe(false);
  expect(capturePendingSimWorkSnapshot().hasIncompleteAsyncRun).toBe(false);
});

it('X-03 replays equipment replacement, relocation, capacity and accounted crop removal', () => {
  const parent = record();
  const instance = { ...parent.config.environment!.instances![0]!, id: 'replacement' };
  const events: DatedExperimentEvent[] = [
    { kind: 'equipment-remove', id: 'a', date: '2026-06-02', target, instanceId: 'grow-light' },
    { kind: 'equipment-install', id: 'b', date: change.date, target, instance },
    { kind: 'equipment-move', id: 'c', date: change.date, target, instanceId: instance.id, x: 0.5, y: 1 },
    { kind: 'equipment-capacity', id: 'd', date: '2026-06-04', target, capacity: { lightingW: 0, ppfdUmol: 0 } },
    { kind: 'crop-remove', id: 'e', date: change.date, target, cell: '0,0', disposition: 'remove-with-accounting', confirmed: true },
    { kind: 'crop-plant', id: 'f', date: '2026-06-04', target, cell: '0,0', cropId: 15 },
  ];
  const fork = forkExperimentRun(parent, 1, { events: events.reverse() });
  expect(replayExperimentToDay(fork, 2).finalState.climate!.dliMol).toBe(0);
  const installed = replayExperimentToDay(fork, 3);
  expect(installed.finalState.climate!.dliMol).toBeGreaterThan(0);
  expect(installed.environment.instances!.find(i => i.id === instance.id)?.x).toBe(0.5);
  expect(installed.finalState.cells['0,0']).toBeUndefined();
  expect(fork.removed[0]?.state.cropId).toBe(2);
  const final = replayExperimentToDay(fork, 4).finalState;
  expect(final.climate!.dliMol).toBe(0);
  expect(final.cells['0,0']?.cropId).toBe(15);
});

it('X-06 carries unspent litres and restores delivery after inflow', () => {
  const input = site(true);
  input.sharedSupplies = { dailyWaterInflowL: 1, electricityKwh: 2, co2Kg: 4 };
  for (const w of input.worlds) w.config.interventions.push({ kind: 'irrigate', date: change.date, mm: 8 });
  const result = complete(input);
  expect(result.days.map(d => d.endL)).toEqual([0, 1, 0, 1]);
  expect(result.days.every(d => d.residualL === 0)).toBe(true);
  expect(result.worlds.map(w => w.summary.irrigatedMm)).toEqual([24, 24]);
});

it('X-05 keeps fresh and dry matter separate in a mixed site', () => {
  const input = site();
  const dry = input.worlds[0]!;
  const c = dry.config;
  const common = { status: 'qualified' as const, missing: [], limitations: ['Synthetic site fixture'],
    evidence: { evidenceId: 'site', sourceCitation: 'Synthetic', sourceUrl: 'test:site', validDomain: 'test only' } };
  c.cropModelVersion = 'crop-model-v2';
  c.cropStartEvents = { '0,0': 'transplanting', '1,0': 'transplanting' };
  c.modelInputs = freezeRunModelInputs(c, {
    soil: { awcMmPerCm: 1.5, organicMatterPct: 3 }, crops: cropLibrary,
    cropParametersV2: [{
      cropId: 2, lifecycle: 'plant', thermal: cropThermalParams.find(p => p.cropId === 2)!,
      production: { ...common, equationFamily: 'LINTUL-net-RUE', initialDryMatterGPerM2: 10,
        rueGPerMjInterceptedPar: 2, interceptedParFraction: 0.5, harvestIndex: 0.5 },
      rootZone: { ...common, method: 'FAO-56', effectiveRootDepthCm: 20, depletionFraction: 0.5,
        cropCoefficient: 1, initialStorageFraction: 1 },
    }],
  });
  const result = complete(input);
  expect(result.summary.totalYieldKg).toBeNull();
  expect(result.summary.yieldBasis).toBe('incompatible');
  expect(result.worlds.find(w => w.worldId === dry.worldId)?.summary).toEqual(simulateRun(c, dry.envSeries).summary);
});

it('X-05 reconciles nonzero harvest in nine independent rooms over 70 days', () => {
  const input = site();
  input.dayCount = 70;
  input.worlds = Array.from({ length: 9 }, (_, i) => {
    const w = world('room-' + i);
    w.config.dayCount = input.dayCount;
    w.config.climateTargetEquipment!.floor = { ...w.config.climateEquipment!, ppfdUmol: 400 };
    w.envSeries = Array.from({ length: input.dayCount }, (_, day) => ({
      ...w.envSeries[0]!, date: new Date(Date.UTC(2026, 5, 1 + day)).toISOString().slice(0, 10), etoMm: 0,
    }));
    return w;
  });
  const start = performance.now();
  const result = complete(input);
  console.info('9 rooms × 70 days, ms', performance.now() - start);
  const single = simulateRun(input.worlds[0]!.config, input.worlds[0]!.envSeries);
  expect(single.summary.totalYieldKg).toBeGreaterThan(0);
  expect(result.summary.totalYieldKg).toBeCloseTo(9 * single.summary.totalYieldKg, 12);
  expect(result.worlds[0]!.summary).toEqual(single.summary);
});
