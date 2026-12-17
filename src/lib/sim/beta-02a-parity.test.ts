// Synthetic reducer contracts only. No trial, cultivar calibration or accuracy claim.
import { describe, expect, it } from 'vitest';
import { archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { cropThermalParams } from '@/data/cropThermalParams';
import { growingTargetKey, targetCellKey } from '@/lib/growingTargets';
import { effectivePlantingArea } from '@/lib/plan';
import type { CropStartEvent } from '@/types';
import { createRun, simulateRun, stepDay } from './engine';
import { environmentDay, NO_CLIMATE_EQUIPMENT } from './environment-climate';
import { ohayouSpringControlDailyProduction } from './ohayou-production';
import { equipmentTermsFor } from './equipment';
import { freezeRunModelInputsV2, freezeRunModelInputsV3, freezeRunModelInputsV4, inspectRunModelSupport } from './model-inputs';
import type { DailyEnvironment, FrozenCropModelParametersV2, RunConfig } from './types';

const floor = { kind: 'floor' } as const;
const high = { kind: 'growing-level', growingSpaceId: 'rack', levelId: 'high' } as const;
const cell = '0,0';
const cellM = 0.4;
const evidence = {
  classification: 'synthetic' as const, evidenceId: 'TEST-02A-PARITY', validDomain: 'software only',
  sourceUrl: 'test-only:02a', sourceCitation: 'Synthetic software inputs only',
};
const date = (i: number) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
function day(i: number, changes: Partial<DailyEnvironment> = {}): DailyEnvironment {
  return {
    date: date(i), tMinC: 20, tMaxC: 30, gddBase10C: 15, precipMm: 0, etoMm: 0, dliNaturalMol: 18,
    provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'default', dliNaturalMol: 'default' },
    ...changes,
  };
}

type Version = 2 | 3 | 4;
function frozen(v: Version, opts: {
  event?: CropStartEvent; offset?: number; fungus?: boolean; tomato?: boolean;
  mixed?: boolean; om?: number; spacing?: number;
} = {}) {
  const id = opts.tomato ? 1 : 22;
  const crop = { ...cropLibrary.find(c => c.id === id)!, spacingCm: opts.spacing ?? 20, rowSpacingCm: 20 };
  const thermal = structuredClone(cropThermalParams.find(p => p.cropId === id)!);
  const startEvent = opts.event ?? 'transplanting';
  const establishedAtDate = date(opts.offset ?? 0);
  const planting = { [cell]: id };
  const plantedAt = { [cell]: establishedAtDate };
  const keys = [targetCellKey(floor, cell)];
  if (opts.mixed) keys.push(targetCellKey(high, cell), targetCellKey(high, '1,0'));
  const run: RunConfig = {
    farmId: 1, cropModelVersion: `crop-model-v${v}`, scenario: 'baseline', startDate: date(0),
    dayCount: 48, seed: 1, tempDeltaC: 0, precipMultiplier: 1, autoHarvest: false, interventions: [],
    cropStartEvents: Object.fromEntries(keys.map(key => [key, startEvent])),
    basePlan: {
      farmId: 1, widthM: 2 * cellM, heightM: cellM, cellM, allowOutsideBeds: false,
      ground: {}, planting, plantedAt, updatedAt: date(0),
      ...(opts.mixed && { targets: { [growingTargetKey(high)]: {
        growingSpaceId: high.growingSpaceId, levelId: high.levelId,
        planting: { ...planting, '1,0': id }, plantedAt: { ...plantedAt, '1,0': establishedAtDate },
      } } }),
    },
  };
  const common = { status: 'qualified' as const, missing: [], limitations: ['Synthetic parity fixture'], evidence };
  const p: FrozenCropModelParametersV2 = {
    cropId: id, thermal, lifecycle: opts.fungus ? 'fungus' : 'plant',
    production: { ...common, equationFamily: 'LINTUL-net-RUE', initialDryMatterGPerM2: 12,
      rueGPerMjInterceptedPar: 2, interceptedParFraction: 0.5, harvestIndex: 0.5 },
    rootZone: { ...common, method: 'FAO-56', effectiveRootDepthCm: 20, depletionFraction: 0.5,
      cropCoefficient: 1, initialStorageFraction: 1 },
  };
  const source = { crops: [crop], soil: { awcMmPerCm: 1.5, organicMatterPct: opts.om ?? 5 }, cropParametersV2: [p] };
  const modelInputs = v === 2 ? freezeRunModelInputsV2(run, source)
    : v === 3 ? freezeRunModelInputsV3(run, {
      ...source, cropEstablishmentByCell: Object.fromEntries(keys.map(key => [key, {
        startEvent, establishedAtDate, initialAboveGroundDryMatterGPerM2: 12, evidence,
      }])),
    }) : freezeRunModelInputsV4(run, {
      ...source, cropParametersV4: [{ ...p, production: {
        ...common, equationFamily: 'LINTUL-net-RUE', rueGPerMjInterceptedPar: 2,
        canopy: { kPar: 0.65, specificLeafAreaM2PerKg: 20, leafStemPartitionParameterM2PerKg: 1, evidence },
        allocation: { ...evidence, canopyShare: 0.7, harvestableShare: 0.3 },
      } }],
      cropCanopyEstablishmentByCell: Object.fromEntries(keys.map(key => [key, {
        startEvent, establishedAtDate, initialCanopyDryMatterGPerM2: 7, initialHarvestableDryMatterGPerM2: 5, evidence,
      }])),
    });
  return { ...run, modelInputs };
}

function rejects(run: RunConfig, reason: RegExp) {
  const support = inspectRunModelSupport(run);
  expect(support).toMatchObject({ canReplay: false, preserveStoredSummary: true });
  expect(support.reasons.join(' ')).toMatch(reason);
  const initial = createRun(run);
  expect(() => stepDay(initial, day(0), run)).toThrow();
  expect(simulateRun(run, [day(0)])).toMatchObject({
    events: [], finalState: initial, summary: { daysSimulated: 0, totalYieldKg: 0, modelQualification: { status: 'unsupported' } },
  });
}

it('A-03 synthetic climate distinguishes unknown natural light from darkness', () => {
  const environment = { archetype: 'open-field' as const, widthM: 2, heightM: 1 };
  const climate = (dliNaturalMol?: number) => environmentDay(environment, day(0, { dliNaturalMol }), NO_CLIMATE_EQUIPMENT);
  expect(climate().dliAvailable).toBe(false);
  expect(climate(0)).toMatchObject({ dliAvailable: true, dliMol: 0 });
});

it('A-03 synthetic v4 total-solar dispatch distinguishes unavailable energy from zero gain', () => {
  const production = (solarRadiationMJm2Day: number | null) => ohayouSpringControlDailyProduction({
    solarRadiationMJm2Day, leafAreaIndexM2PerM2: 2, extinctionCoefficientK: 0.6,
    rueGPerMjInterceptedTotalSolar: 2, stressFactor: 1,
  });
  expect(production(null)).toMatchObject({ status: 'unavailable', reason: expect.stringMatching(/missing/i) });
  expect(production(0)).toMatchObject({ status: 'calculated', dryMatterGainGPerM2Day: 0 });
});

describe.each([2, 3, 4] as const)('synthetic software parity v%i', v => {
  it('A-03 refuses a fungal lifecycle even with complete plant parameters', () => {
    rejects(frozen(v, { fungus: true }), /fungus/i);
  });

  it('A-03 preserves finite establishment mass in darkness and qualifies unknown DLI separately', () => {
    const run = frozen(v);
    const evaluate = (dliNaturalMol?: number) => simulateRun(run, [0, 1].map(i => day(i, { dliNaturalMol })));
    const dark = evaluate(0);
    const unknown = evaluate();
    for (const result of [dark, unknown]) {
      expect(result.summary.daysSimulated).toBe(2);
      expect(result.finalState.cells[cell].dryMatterGPerM2).toBe(12);
      if (v === 4) expect(result.finalState.cells[cell]).toMatchObject({ canopyDryMatterGPerM2: 7, harvestableDryMatterGPerM2: 5 });
    }
    expect(unknown.finalState.modelQualificationReasons?.join(' ')).toMatch(/DLI is unknown/i);
    expect(dark.finalState.modelQualificationReasons?.join(' ') ?? '').not.toMatch(/DLI is unknown/i);
    expect(evaluate(18).finalState.cells[cell].dryMatterGPerM2).toBeGreaterThan(12);
  });

  it('A-05 distinguishes low N stress from the water-only v2 production multiplier', () => {
    const pair = [0.01, 5].map(om => {
      const run = frozen(v, { om });
      // OM alone has a 200 kg/ha initialization floor. Carry supplies the depleted pool.
      run.soilCarryByTarget = { floor: { organicMatterPct: om, nPoolKgHa: om < 1 ? 0 : 500, inoculum: {} } };
      let state = createRun(run);
      for (let i = 0; i < 4; i++) {
        state = stepDay(state, day(i), run).state;
        expect(Number.isFinite(state.cells[cell].nitrogenKgHa)).toBe(true);
        expect(state.cells[cell].nitrogenKgHa).toBeGreaterThanOrEqual(0);
      }
      return state.cells[cell];
    });
    const [low, adequate] = pair;
    expect(low.stress.nitrogen).toBeGreaterThan(adequate.stress.nitrogen);
    if (v === 2) expect(low.dryMatterGPerM2).toBe(adequate.dryMatterGPerM2);
    else expect(low.dryMatterGPerM2).toBeLessThan(adequate.dryMatterGPerM2!);
  });

  it('A-05 rejects both uncovered hydro requirements and installed soilless media', () => {
    for (const covered of [false, true]) {
      const run = frozen(v);
      run.assetPhysics = { model: 'assets-v1', room: equipmentTermsFor(run.basePlan, archetypes['open-field']),
        targets: {}, hydroRequiredCells: covered ? {} : { floor: [cell] }, soillessCells: covered ? { floor: [cell] } : {} };
      rejects(run, /soilless/i);
    }
  });

  it('A-05 closes each soil day through depletion, irrigation and excess drainage', () => {
    const run = frozen(v);
    run.interventions = [{ date: date(4), kind: 'irrigate', mm: 50, cells: [cell] }];
    let state = createRun(run);
    for (let i = 0; i < 6; i++) {
      const before = state.cells[cell].rootZoneWaterMm!;
      const step = stepDay(state, day(i, { etoMm: 5 }), run);
      state = step.state;
      const c = state.cells[cell];
      const available = before + (i === 4 ? 50 : 0) - step.dayStats.waterUseMm;
      expect(c.rootZoneWaterMm).toBeCloseTo(Math.min(30, available), 6);
      expect(c.rootZoneResidualMaxAbsMm).toBeLessThanOrEqual(1e-6);
      if (i === 4) expect(available - c.rootZoneWaterMm!).toBeGreaterThan(0);
      else expect(c.rootZoneWaterMm).toBeLessThan(before);
    }
  });

  it('A-07 reconciles area and spacing, standing maturity, early and duplicate harvest, and replay', () => {
    const series = Array.from({ length: 48 }, (_, i) => day(i));
    for (const spacing of [20, 40]) {
      const run = frozen(v, { mixed: true, spacing });
      const standing = simulateRun(run, series);
      expect(standing.summary.totalYieldKg).toBe(0);
      for (const c of Object.values(standing.finalState.cells)) expect(c.biomassFrac).toBe(1);
      for (const target of [floor, high]) {
        const cells = target === floor ? [cell] : [cell, '1,0'];
        const plants = effectivePlantingArea(run.modelInputs.crops[0], [{ cells: cells.length, cellM }]);
        expect(plants).toBe(cells.length * (spacing === 20 ? 4 : 2));
        const manual = cells.map(local => ({ kind: 'harvest' as const, cell: local, target, date: date(47) }));
        const config = { ...run, interventions: [{ ...manual[0], date: date(1) }, ...manual, ...manual] };
        const result = simulateRun(config, series);
        expect(simulateRun(structuredClone(config), structuredClone(series))).toEqual(result);
        expect(result.summary.yieldBasis).toBe('dry-matter');
        const payouts = result.events.filter(e => e.kind === 'harvested');
        expect(payouts.map(e => e.dayIndex)).toEqual(cells.map(() => 47));
        const keys = cells.map(local => targetCellKey(target, local));
        expect(payouts.map(e => e.cell).sort()).toEqual([...keys].sort());
        let expected = 0;
        for (const [key, c] of Object.entries(standing.finalState.cells)) {
          if (!keys.includes(key)) expect(result.finalState.cells[key]).toEqual(c);
          else expected += (v === 4 ? c.harvestableDryMatterGPerM2! : c.dryMatterGPerM2! * 0.5) * cellM ** 2 / 1000;
        }
        const paid = payouts.reduce((sum, e) => sum + e.data!.yieldKg!, 0);
        expect(Math.abs(paid - expected)).toBeLessThanOrEqual(1e-12);
        expect(result.summary.totalYieldKg).toBe(Math.round(expected * 100) / 100);
      }
    }
  });

  it('A-07 pins the manual threshold and refuses a mature cell marked dead', () => {
    const run = frozen(v);
    run.interventions = [{ kind: 'harvest', cell, date: date(1) }];
    const initial = stepDay(createRun(run), day(0), run).state;
    function pays(biomassFrac: number, dead = false) {
      const state = structuredClone(initial);
      Object.assign(state.cells[cell], { biomassFrac, dead });
      return stepDay(state, day(1), run).events.some(e => e.kind === 'harvested');
    }
    expect(pays(0.79)).toBe(false);
    expect(pays(0.8)).toBe(v === 2);
    expect(pays(1, true)).toBe(false);
  });

  it('A-07 distinguishes v2 nonterminal cold from v3/v4 terminal frost', () => {
    const run = frozen(v);
    const cold = stepDay(createRun(run), day(0, { tMinC: -25, tMaxC: -10, gddBase10C: 0 }), run).state;
    const killed = cold.cells[cell];
    const warm = stepDay(cold, day(1, { etoMm: 4 }), run);
    const after = warm.state.cells[cell];
    if (v === 2) {
      expect(killed.dead).toBeFalsy();
      expect(after.gddAccumC).toBeGreaterThan(killed.gddAccumC);
      expect(warm.dayStats.waterUseMm).toBeGreaterThan(0);
      return;
    }
    expect(killed.dead).toBe(true);
    expect(after.dead).toBe(true);
    for (const k of ['sourceThermalCdays', 'gddAccumC', 'dryMatterGPerM2', 'canopyDryMatterGPerM2', 'harvestableDryMatterGPerM2'] as const) {
      expect(after[k]).toBe(killed[k]);
    }
    expect(warm.dayStats.waterUseMm).toBe(0);
    const matureDead = structuredClone(cold);
    matureDead.cells[cell].biomassFrac = 1;
    run.interventions = [{ kind: 'harvest', cell, date: date(1) }];
    const manual = stepDay(matureDead, day(1), run);
    expect(manual.events.some(e => e.kind === 'harvested')).toBe(false);
    expect(manual.state.cells[cell].harvested).toBeFalsy();
  });
});

describe.each([2, 3] as const)('A-04 synthetic v%i event routing', v => {
  it('rejects sowing for a transplant-only reference', () => {
    rejects(frozen(v, { event: 'direct-sowing', tomato: true }), /direct-sowing|start event/i);
  });

  it('counts only field days and freezes the source range and endpoints against changed catalog data', () => {
    const direct = frozen(v, { event: 'direct-sowing' });
    const transplant = frozen(v, { offset: 2 });
    const series = [0, 1, 2, 3].map(i => day(i, { dliNaturalMol: 0 }));
    for (const run of [direct, transplant]) {
      const thermal = run.modelInputs.cropParameters[0].thermal!;
      expect(thermal).toEqual(cropThermalParams.find(p => p.cropId === 22));
      expect(thermal.startEvents).toEqual(['direct-sowing', 'transplanting']);
      expect(thermal.accumulationStart).toMatch(/direct seeding or transplanting/i);
      expect(thermal.maturityEndpoint).toMatch(/market size/i);
      const baseline = simulateRun(run, series);
      const changed = { ...run.modelInputs.crops[0], growthDays: 999, name: 'Changed live default' };
      expect(simulateRun(run, series, { crops: [changed] })).toEqual(baseline);
      const c = baseline.finalState.cells[cell];
      expect(c.gddAccumC).toBe(run === direct ? 60 : 30);
      if (v === 3) expect(c.sourceThermalCdays).toBe(c.gddAccumC);
      expect(c.dryMatterGPerM2).toBe(12);
    }
  });
});
