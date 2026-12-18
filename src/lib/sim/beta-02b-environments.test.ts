import { expect, it } from 'vitest';
import fixture from '../../../quality/beta/fixtures/environments/nine-worlds-paired.json';
import { archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { makeEnvironment, environmentSnapshot } from '@/lib/environment-model';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { growingTargetKey, planForTarget } from '@/lib/growingTargets';
import { runAssetPhysicsSnapshot } from '@/lib/localApi';
import { computeStats } from '@/lib/plan';
import type { ArchetypeId, Environment, GrowingTargetRef } from '@/types';
import { bucketCapacityMm, DEFAULT_ROOT_DEPTH_CM, soilWaterParams } from './soil-water';
import { lightAvailabilityFromDli } from './drivers';
import { createRun, stepDay, simulateRun } from './engine';
import { environmentDay } from './environment-climate';
import { equipmentTermsFor } from './equipment';
import { buildEnvironmentDiagnostics, computeDailyResourceDemand, conservedTargetLightingV2, stepResourceLedger } from './resources';
import type { DailyEnvironment, RunConfig } from './types';

type Pair = typeof fixture.cases[number];
type Arm = Pair['control'] | Pair['variant'];
const level = (i: number): GrowingTargetRef => ({ kind: 'growing-level', growingSpaceId: 'rack', levelId: String(i) });
const { forcing, cellM, bounds } = fixture;
const pairFor = (id: string) => fixture.cases.find(p => p.id === id)!;

function setup(pair: Pair, arm: Arm) {
  const archetype = pair.archetype as ArchetypeId;
  const rack = archetype === 'warehouse-vertical';
  const env = makeEnvironment(1, {
    archetype, widthM: pair.widthM, heightM: pair.heightM, cellM, usableHeightM: pair.usableHeightM ?? undefined,
  }, pair.id, forcing.date);
  if (rack) {
    env.layout!.growingSpaces = [{
      id: 'rack', label: 'Rack', kind: 'rack', x: 0, y: 0, widthM: pair.rack!.widthM, depthM: pair.rack!.depthM,
      levels: pair.rack!.elevationsM.map((elevationM, i) => ({ id: String(i), label: String(i), elevationM })),
    }];
    env.plan.targets = Object.fromEntries(pair.cropIds.map((id, i) => [growingTargetKey(level(i)),
      { growingSpaceId: 'rack', levelId: String(i), planting: { '0,0': id } }]));
  } else {
    env.plan.planting = { [String((pair.channelX ?? 0) / cellM) + ',0']: pair.cropIds[0]! };
    if (arm.bedCells) {
      env.plan.ground = { '0,0': 'raised-bed', '1,0': 'raised-bed', '2,0': 'path-gravel' };
      if (arm.bedCells === 2) env.plan.planting['1,0'] = 2;
    }
  }
  env.instances = arm.equipment.map((slug, i) => ({
    slug, id: String(i), mount: rack ? level(i) : { kind: 'floor' },
    x: rack ? 0.25 : (pair.channelX ?? 0) + i * 0.75, y: rack ? 0.125 : 0, widthM: 0.5, depthM: 0.25,
  }));
  const day: DailyEnvironment = {
    ...forcing, precipMm: arm.precipMm ?? forcing.precipMm, dliNaturalMol: arm.dliNaturalMol ?? forcing.dliNaturalMol,
    rhMeanPct: forcing.rhPct, gddBase10C: 6.5,
    provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'default', dliNaturalMol: 'default' },
  };
  const assetPhysics = runAssetPhysicsSnapshot(env, env.plan);
  const config: RunConfig = {
    farmId: 1, basePlan: env.plan, environment: environmentSnapshot(env), climateModel: 'environment-v1',
    assetPhysics, climateEquipment: assetPhysics.room, climateTargetEquipment: assetPhysics.targets, startDate: day.date, dayCount: 1, seed: 7,
    scenario: 'baseline', tempDeltaC: 0, precipMultiplier: 1, interventions: [],
    soilOverride: { awcMmPerCm: arm.awcMmPerCm },
  };
  return { env, day, config };
}

function checkClimate(c: ReturnType<typeof environmentDay>) {
  for (const value of Object.values(c)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
  expect(c.tMinC).toBeGreaterThanOrEqual(bounds.temperatureC[0]!);
  expect(c.tMaxC).toBeLessThanOrEqual(bounds.temperatureC[1]!);
  expect(c.tMaxC).toBeGreaterThanOrEqual(c.tMinC);
  expect(c.rhPct).toBeGreaterThanOrEqual(0);
  expect(c.rhPct).toBeLessThanOrEqual(100);
  expect(c.vpdKPa).toBeGreaterThanOrEqual(0);
  expect(c.co2Ppm).toBeGreaterThanOrEqual(350);
  expect(c.co2Ppm).toBeLessThanOrEqual(1500);
}

function evaluate(pair: Pair, arm: Arm): Record<string, number> {
  const { env, day, config } = setup(pair, arm);
  const a = archetypes[env.archetype];
  const eq = equipmentTermsFor(env.plan, a, env);
  const climate = environmentDay(env, { ...day, rhPct: forcing.rhPct }, eq);
  checkClimate(climate);
  expect(climate.rainMm).toBe(a.rainEnters ? day.precipMm : 0);
  if (!eq.lightingW) expect(climate.dliMol).toBeCloseTo(day.dliNaturalMol! * a.coverTransmission);
  if (pair.id === 'cold-frame' || pair.id === 'hoophouse') expect(climate.tMinC).toBe(day.tMinC);
  expect(auditEnvironmentGeometry(env).filter(issue => issue.severity === 'error')).toEqual([]);
  const diagnostics = buildEnvironmentDiagnostics(env, env.plan, eq);
  expect(diagnostics).toMatchObject({ widthM: pair.widthM, heightM: pair.heightM, equipment: config.assetPhysics!.room });
  if (pair.usableHeightM) expect(diagnostics.usableHeightM).toBe(a.defaultUsableHeightM);
  expect(eq.lightingW).toBe(40 * arm.equipment.filter(s => s === 'grow-light').length);
  if (a.kind === 'sealed' && !eq.lightingW) expect(diagnostics.warnings.join()).toContain('No lamps');
  const planes: GrowingTargetRef[] = [{ kind: 'floor' }];
  if (pair.id === 'warehouse-vertical') {
    planes.push(level(0), level(1), level(2));
    expect(diagnostics.warnings).toContain('Unplanted tier ' + growingTargetKey(level(2)));
  }
  const stats = planes.map(t => computeStats(planForTarget(env.plan, t), cropLibrary));
  const area = stats.reduce((sum, s) => sum + s.plantedAreaM2, 0);
  const demand = computeDailyResourceDemand(env, day, eq, stats.reduce((sum, s) => sum + s.totalWaterLDay, 0));
  if (pair.rootDepthCm) expect(pair.rootDepthCm).toBe(DEFAULT_ROOT_DEPTH_CM);
  const bucketMm = bucketCapacityMm(soilWaterParams(arm.awcMmPerCm, arm.storageDepthCm));
  if (eq.dehumLpd) {
    const humid = { ...day, tMinC: 22, tMaxC: 22, rhPct: 95 };
    expect(environmentDay(env, humid, eq).rhPct).toBeLessThan(environmentDay(env, humid, { ...eq, dehumLpd: 0 }).rhPct);
  }
  const run = simulateRun(config, [day]);
  const cells = Object.values(run.finalState.cells);
  expect(run.summary.daysSimulated).toBe(1);
  expect(cells.length).toBe(arm.bedCells ?? pair.cropIds.length);
  expect(area).toBe(cells.length * cellM ** 2);
  const cell = cells[0]!;
  expect(cell.moistureFrac).toBeGreaterThanOrEqual(0);
  expect(cell.moistureFrac).toBeLessThanOrEqual(1);
  if (pair.id === 'fungus') {
    expect(cropLibrary.find(c => c.id === cell.cropId)?.category).toBe('fungus');
    expect(arm.substrate).toBe('straw');
    expect(lightAvailabilityFromDli(cropLibrary.find(c => c.id === cell.cropId)!, climate.dliMol)).toBe(1);
    expect(cell.stress.light).toBeUndefined();
    expect(run.summary.waterUseMm).toBe(0);
  }
  return { area, bucketMm, upperPpfd: config.assetPhysics!.targets[growingTargetKey(level(1))]?.ppfdUmol ?? 0, moisture: cell.moistureFrac, waterStress: cell.stress.water, lightStress: cell.stress.light ?? 0,
    storeL: run.finalState.waterStoreL!, waterL: demand.waterL, electricityKwh: demand.electricityKwh,
    rainMm: climate.rainMm, dliMol: climate.dliMol, tMinC: climate.tMinC, tMaxC: climate.tMaxC,
    ach: climate.ach, co2Ppm: climate.co2Ppm, rhPct: climate.rhPct };
}

it('E-01/E-06 reconciles nine paired worlds, occupancy and installed equipment plus fungus', () => {
  const start = performance.now();
  for (const pair of fixture.cases) {
    const before = evaluate(pair, pair.control);
    const after = evaluate(pair, pair.variant);
    for (const rule of pair.expect) {
      const metric = rule.replace(/^[-=]/, '');
      expect(Math.sign(after[metric]! - before[metric]!), pair.id + ' ' + rule)
        .toBe(rule.startsWith('-') ? -1 : rule.startsWith('=') ? 0 : 1);
    }
  }
  const elapsed = performance.now() - start;
  console.info('Nine paired worlds plus fungus (ms)', elapsed);
  expect(elapsed).toBeLessThan(5000);
});

it.each(['greenhouse-glass', 'grow-room'])('E-02 capacity limits in %s', id => {
  const { env } = setup(pairFor(id), { equipment: [] });
  env.setpoints = { heatC: 18, coolC: 26, co2Ppm: 900, rhMaxPct: 70 };
  const eq = equipmentTermsFor(env.plan, archetypes[env.archetype], env);
  expect(buildEnvironmentDiagnostics(env, env.plan, eq).warnings.join()).toMatch(/heating.*cooling.*dehumidifier.*CO2/);
  const days = [0, 0.1, 50].map(kw => environmentDay(env, { ...forcing, tMaxC: 35, dliNaturalMol: undefined },
    { ...eq, heatingKw: kw, coolingKw: kw, co2KgDay: kw }));
  const [none, weak, full] = days as [typeof days[number], typeof days[number], typeof days[number]];
  expect(none).toMatchObject({ tMinC: 8, tMaxC: 35, co2Ppm: 420, dliMol: 0, dliAvailable: id === 'grow-room' });
  expect(weak.tMinC).toBeGreaterThan(none.tMinC);
  expect(weak.tMinC).toBeLessThan(full.tMinC);
  expect(weak.tMaxC).toBeLessThan(none.tMaxC);
  expect(weak.tMaxC).toBeGreaterThan(full.tMaxC);
  expect(full.tMinC).toBeCloseTo(18);
  expect(full.tMaxC).toBeCloseTo(26);
  expect(full.co2Ppm).toBeCloseTo(id === 'grow-room' ? 900 : 420);
});

function photons(env: Environment, target?: GrowingTargetRef) {
  const l = conservedTargetLightingV2(env, target);
  expect(Math.abs(l.deliveredPpfUmolS + l.spilloverPpfUmolS - l.emittedPpfUmolS)).toBeLessThanOrEqual(bounds.residualTolerance);
  expect(l.sensibleW + l.parHeatW).toBe(l.lightingElectricalW);
  expect(l.lightHeatW).toBe(l.lightingElectricalW * 0.6);
  return l;
}

it('E-03 conserves overlapping and clipped beams, independent of occupied rack area', () => {
  const pair = pairFor('warehouse-vertical');
  const { env, config, day } = setup(pair, pair.variant);
  config.interventions = [0, 1, 2].map(i => ({ kind: 'harvest', cell: '0,0', target: level(i), date: day.date }));
  const state = createRun(config);
  for (const cell of Object.values(state.cells)) cell.biomassFrac = 0.9;
  const harvest = stepDay(state, day, config).events.filter(e => e.kind === 'harvested');
  expect(harvest).toHaveLength(2);
  for (const i of [0, 1]) {
    const expected = computeStats(planForTarget(env.plan, level(i)), cropLibrary).totalYieldKg;
    expect(harvest.find(e => e.cropId === pair.cropIds[i])?.data?.yieldKg).toBeCloseTo(expected);
  }
  expect(photons(env).emittedPpfUmolS).toBe(0);
  for (const i of [0, 1]) expect(photons(env, level(i)).meanPpfdUmol).toBe(208);
  expect(photons(env, level(2)).meanPpfdUmol).toBe(0);
  expect(computeStats(planForTarget(env.plan, level(2)), cropLibrary).totalYieldKg).toBe(0);
  const first = env.instances![0]!;
  env.instances = [first, first, { ...first, id: 'second' }];
  expect(photons(env, level(0))).toMatchObject({ meanPpfdUmol: 416, lightingElectricalW: 80, coveredFraction: 1 });
  expect(equipmentTermsFor(env.plan, archetypes[env.archetype], env, level(0)).ppfdUmol).toBe(208);
  env.instances = [{ ...first, x: 0 }];
  expect(photons(env, level(0))).toMatchObject({ deliveredPpfUmolS: 78, spilloverPpfUmolS: 26, coveredFraction: 0.75 });
});

it('E-04 caps daily withdrawals, records losses and prices only supplied energy', () => {
  const p = pairFor('grow-room');
  const { env, day, config } = setup(p, p.variant);
  const eq = config.assetPhysics!.room;
  const demand = computeDailyResourceDemand(env, day, eq, 5);
  expect(demand).toMatchObject({ lightingKwh: 0.72, peakPowerKw: 1.04, co2Kg: 2,
    tariffPerKwh: null, currency: null, tariffIsUserSupplied: false, co2FertilizationAppliedToCrop: false });
  expect(demand.electricityKwh).toBe(demand.hvacKwh + 0.72);
  const allocation = { worldId: env.id, waterL: 10, electricityKwh: 0.5, co2Kg: 4,
    waterShortL: 0, electricityShortKwh: demand.electricityKwh - 0.5, co2ShortKg: 0 };
  const low = stepResourceLedger(null, demand, allocation, { waterL: 1, co2Kg: 0.5 });
  expect(low.water).toMatchObject({ endL: 0, deliveredL: 1, shortL: 4 });
  expect(low.co2).toMatchObject({ endKg: 0, usedKg: 0.5, shortKg: 1.5 });
  expect(low.electricity).toMatchObject({ suppliedKwh: 0.5, estimatedCost: null, shortKwh: allocation.electricityShortKwh });
  const priced = computeDailyResourceDemand(env, day, eq, 5, { tariffPerKwh: 0.2, currency: 'USD' });
  const refill = stepResourceLedger(low, priced, allocation, { waterL: 8, lossL: 1, co2Kg: 3 });
  expect(refill.water).toMatchObject({ deliveredL: 5, endL: 2, lossL: 1 });
  expect(refill.co2).toMatchObject({ usedKg: 2, endKg: 1 });
  expect(refill.electricity).toMatchObject({ estimatedCost: 0.1, currency: 'USD' });
  const depleted = stepResourceLedger(refill, demand, { ...allocation, electricityKwh: 999 }, { waterL: 0, co2Kg: 0 });
  expect(depleted.electricity.suppliedKwh).toBe(demand.electricityKwh);
  expect(depleted.water.deliveredL).toBe(2);
  expect(depleted.co2.usedKg).toBe(1);
  for (const { water: w, co2: c } of [low, refill, depleted]) {
    expect(Math.abs(w.startL + w.inflowL - w.deliveredL - w.lossL - w.endL)).toBeLessThanOrEqual(bounds.residualTolerance);
    expect(Math.abs(c.startKg + c.suppliedKg - c.usedKg - c.endKg)).toBeLessThanOrEqual(bounds.residualTolerance);
    expect([w.residualL, c.residualKg]).toEqual([0, 0]);
  }
  expect(() => stepResourceLedger(null, demand, allocation, { waterL: -1, co2Kg: 0 })).toThrow();
  expect(() => computeDailyResourceDemand(env, day, eq, NaN)).toThrow();
});

it('E-04 runs finite hydro depletion, shortage and bounded refill in replay', () => {
  const p = pairFor('container-farm');
  const { config, day, env } = setup(p, p.variant);
  const dry = setup(p, p.control);
  expect(buildEnvironmentDiagnostics(dry.env, dry.env.plan, dry.config.assetPhysics!.room).warnings.join()).toContain('reservoir');
  const second = '2026-05-02';
  const third = '2026-05-03';
  const weather = [day.date, second, third].map(date => ({ ...day, date, precipMm: 0 }));
  const demand = computeDailyResourceDemand(env, day, config.assetPhysics!.room, 1);
  for (const arm of [p.control, p.variant]) {
    const power = stepResourceLedger(null, demand, { ...demand, electricityKwh: arm.powerKwh!,
      waterShortL: 0, electricityShortKwh: Math.max(0, demand.electricityKwh - arm.powerKwh!), co2ShortKg: 0 },
    { waterL: 1, co2Kg: 0 });
    expect(power.electricity.shortKwh).toBe(arm === p.control ? 0.72 : 0);
  }
  const capacity = config.assetPhysics!.room.waterStoreL;
  expect(capacity).toBe(200);
  const result = simulateRun({ ...config, dayCount: 3, interventions: [
    { kind: 'irrigate', date: day.date, mm: capacity / env.cellM ** 2 + 1 },
    { kind: 'refill-water', date: third, litres: capacity + 1 },
  ] }, weather);
  expect(result.events.some(e => e.kind === 'water-short' && e.date === day.date)).toBe(true);
  expect(result.events.find(e => e.kind === 'water-refilled')?.data?.acceptedL).toBe(capacity);
  expect(result.finalState.waterStoreL).toBe(capacity);
});

it('E-05 bounds repeated extreme seasons and zero/rapid exchange', () => {
  for (const p of fixture.cases) {
    const { env, config } = setup(p, p.variant);
    for (const ach of [0, 100]) {
      const inputs = { environmentModelInputs: {
        archetype: { ...archetypes[env.archetype], achInfiltration: ach, achVented: ach },
        outdoorDefaults: { rhPct: 60, co2Ppm: 420 }, modelOverrides: { coverTransmission: null, uValueWm2K: null },
      } };
      let previous: ReturnType<typeof environmentDay> | undefined;
      for (const [tMinC, tMaxC, precipMm, dliNaturalMol, rhPct] of [[-40, -20, 0, 0, 0], [-40, 50, 500, 80, 100], [40, 50, 0, 60, 20]] as const) {
        const weather = { tMinC, tMaxC, precipMm, dliNaturalMol, rhPct };
        const solve = () => environmentDay(env, weather, { ...config.assetPhysics!.room, achBoost: 0 }, previous, inputs);
        const c = solve();
        checkClimate(c);
        expect(c).toEqual(solve());
        expect(c.ach).toBe(archetypes[env.archetype].kind === 'open' ? 0 : ach);
        previous = c;
      }
    }
  }
});

it('E-07 keeps synthetic coverage separate from measured holdouts', () => {
  expect(fixture).toMatchObject({ schemaVersion: 1, evidenceClass: 'synthetic-software-fixture',
    claimBoundary: 'Synthetic software fixture only; not measured climate/crop validation' });
  expect(fixture.cases.map(p => p.id).sort()).toEqual([...Object.keys(archetypes), 'fungus'].sort());
  expect(JSON.stringify(fixture.cases)).not.toMatch(/measured|validated/i);
});
