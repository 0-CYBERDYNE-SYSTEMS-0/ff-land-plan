import { freezeRunModelInputs } from './model-inputs';
import { cropLibrary } from '@/data/crops';
import { cropThermalParams } from '@/data/cropThermalParams';
import { expect, it } from 'vitest';
import type { Observation } from '@/types';
import { createRun, simulateRun, stepDay } from './engine';
import { assimilateObservations, canonicalizeObservations } from './observations';
import { collectRunPredictionPairs, computeTwinScorecards } from './scorecard';
import type { DailyEnvironment, RunConfig } from './types';

const date = '2026-06-01';
const config: RunConfig = {
  farmId: 1, startDate: date, dayCount: 1, seed: 1, scenario: 'baseline',
  interventions: [], tempDeltaC: 0, precipMultiplier: 1,
  basePlan: { farmId: 1, widthM: 1, heightM: 1, cellM: 0.25, allowOutsideBeds: false,
    planting: { '0,0': 1 }, ground: {}, updatedAt: date },
};
config.modelInputs = freezeRunModelInputs(config, { crops: cropLibrary });
const day: DailyEnvironment = {
  date, tMinC: 10, tMaxC: 20, precipMm: 2, etoMm: 3, gddBase10C: 5,
  windSpeedMaxKmh: 12, windDirDominantDeg: 90, snowDepthM: 0.1,
  provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'model-estimate' },
};
function obs(metric: Observation['metric'], value: number, unit = 'fraction'): Observation {
  return { farmId: 1, id: metric, date, source: 'manual', metric, value, unit };
}
const suspect: Observation = { ...obs('stage', 1), id: 'bad', quality: 'suspect' };

it('replays in stable order, ignores suspect observations and scores against prior state', () => {
  const observations = [obs('soilMoistureFrac', 0.2), obs('ndvi', 0.85, 'index'), suspect,
    obs('stage', 0.9), obs('precipMm', 5, 'mm'), obs('windSpeedKmh', 8, 'km/h'),
    obs('windDirDeg', 80, '°'), obs('snowDepthCm', 12, 'cm')];
  const result = simulateRun(config, [day], {}, observations);
  expect(simulateRun(config, [day], {}, [...observations].reverse())).toEqual(result);
  expect(simulateRun(config, [day], {}, [suspect])).toEqual(simulateRun(config, [day]));
  expect(result.events.filter(e => e.kind === 'assimilated')).toHaveLength(3);
  const pairs = collectRunPredictionPairs({ id: 'r', farmId: 1, config, observations, label: 'Test',
    envSeries: [day], summary: result.summary, status: 'complete', createdAt: date });
  expect(pairs.some(p => p.observationId === 'bad')).toBe(false);
  const cards = computeTwinScorecards(pairs, date);
  expect(cards.map(c => c.metric)).toEqual(['soilMoistureFrac', 'stage', 'precipMm', 'windSpeedKmh', 'windDirDeg', 'snowDepthCm', 'ndvi']);
  expect(cards[2]).toMatchObject({ bias: 3, mae: 3 });
  expect(cards[3]).toMatchObject({ bias: -4, mae: 4 });
  expect(cards[6].bias).toBeCloseTo(0.7);
});

it('updates root storage and growth while preserving the input and qualifying endpoint models', () => {
  const state = createRun(config);
  const cell = state.cells['0,0'];
  Object.assign(cell, { moistureFrac: 0.4, dryMatterGPerM2: 5, rootZoneDepthCm: 20, rootZoneWaterMm: 16 });
  const soil = assimilateObservations(state, { ...config, soilOverride: { awcMmPerCm: 2 } },
    [obs('soilMoistureFrac', 0.8)], date);
  expect(soil.state.cells['0,0'].rootZoneWaterMm).toBeCloseTo(24);
  expect(cell.rootZoneWaterMm).toBe(16);
  const ndvi = canonicalizeObservations([obs('ndvi', 2)]);
  expect(ndvi[0].value).toBe(1);
  for (const cropModelVersion of ['crop-model-v1', 'crop-model-v2'] as const) {
    const next = assimilateObservations(state, { ...config, cropModelVersion }, ndvi, date);
    expect(next.state.cells['0,0'].biomassFrac).toBe(0.25);
    expect(next.events[0]).toMatchObject({ kind: 'assimilated', data: { innovation: 1 } });
  }
  for (const cropModelVersion of ['crop-model-v3', 'crop-model-v4'] as const) {
    const next = assimilateObservations(state, { ...config, cropModelVersion }, ndvi, date);
    expect(next.state.cells).toBe(state.cells);
    expect(next.state.modelQualificationReasons?.[0]).toContain('NDVI');
  }
  expect(assimilateObservations(state, config, [obs('stage', 1)], date).state.cells['0,0'].biomassFrac).toBe(0.3);
});

function dryMatterRun(cropModelVersion: 'crop-model-v2' | 'crop-model-v3' | 'crop-model-v4'): RunConfig {
  const crop = cropLibrary.find(c => c.slug === 'broccoli')!;
  const run: RunConfig = { ...config, cropModelVersion, cropStartEvents: { '0,0': 'transplanting' },
    basePlan: { ...config.basePlan, planting: { '0,0': crop.id } } };
  const evidence = { evidenceId: 'test', validDomain: 'synthetic', sourceCitation: 'fixture', sourceUrl: 'test:fixture' };
  const common = { status: 'qualified' as const, missing: [], limitations: ['Synthetic test'], evidence };
  const params = {
    cropId: crop.id, lifecycle: 'plant' as const, thermal: cropThermalParams.find(p => p.cropId === crop.id)!,
    rootZone: { ...common, method: 'FAO-56' as const, effectiveRootDepthCm: 20,
      depletionFraction: 0.5, cropCoefficient: 1, initialStorageFraction: 0.7 },
  };
  const production = { ...common, equationFamily: 'LINTUL-net-RUE' as const, rueGPerMjInterceptedPar: 1 };
  const establishment = { startEvent: 'transplanting' as const, establishedAtDate: date,
    evidence: { ...evidence, classification: 'synthetic' as const } };
  run.modelInputs = freezeRunModelInputs(run, {
    crops: [crop], soil: { awcMmPerCm: 2, organicMatterPct: 3 },
    cropParametersV2: [{ ...params, production: { ...production, initialDryMatterGPerM2: 1,
      interceptedParFraction: 0.5, harvestIndex: 0.5 } }],
    cropParametersV4: [{ ...params, production: { ...production,
      canopy: { kPar: 0.5, specificLeafAreaM2PerKg: 10, leafStemPartitionParameterM2PerKg: 1, evidence },
      allocation: { ...establishment.evidence, canopyShare: 0.5, harvestableShare: 0.5 } } }],
    cropEstablishmentByCell: { '0,0': { ...establishment, initialAboveGroundDryMatterGPerM2: 1 } },
    cropCanopyEstablishmentByCell: { '0,0': { ...establishment,
      initialCanopyDryMatterGPerM2: 1, initialHarvestableDryMatterGPerM2: 0 } },
  });
  return run;
}

it('retains assimilated fixed-depth v2 root water through a day without rain or ET', () => {
  const run = dryMatterRun('crop-model-v2');
  const initial = createRun(run);
  const cell = initial.cells['0,0'];
  expect(cell.rootZoneDepthCm).toBeUndefined();
  expect(cell.rootZoneWaterMm).toBeCloseTo(28);
  const expected = (cell.moistureFrac + 0.1) / 2;
  for (const awcMmPerCm of [undefined, 0, -1, NaN, Infinity]) {
    const cfg = { ...run, soilOverride: { awcMmPerCm } };
    const { state } = assimilateObservations(initial, cfg, [obs('soilMoistureFrac', 0.1)], date);
    expect(state.cells['0,0'].rootZoneWaterMm).toBeCloseTo(expected * 40);
    const next = stepDay(state, { ...day, precipMm: 0, etoMm: 0, dliNaturalMol: 10 }, cfg);
    expect(next.state.cells['0,0'].moistureFrac).toBeCloseTo(expected);
    expect(next.state.cells['0,0'].rootZoneWaterMm).toBeCloseTo(expected * 40);
  }
});

function ndviPairs(run: RunConfig, envSeries: DailyEnvironment[]) {
  const observations = [{ ...obs('ndvi', 0.8), date: envSeries[envSeries.length - 1].date }];
  const { summary } = simulateRun(run, envSeries, {}, observations);
  return collectRunPredictionPairs({ id: 'ndvi', farmId: 1, config: run, observations, label: 'Test',
    envSeries, summary, status: 'complete', createdAt: date });
}

it('leaves NDVI unscored for replayable endpoint-only v3 and v4 models', () => {
  for (const version of ['crop-model-v3', 'crop-model-v4'] as const) {
    const pairs = ndviPairs(dryMatterRun(version), [{ ...day, dliNaturalMol: 10 }]);
    expect(pairs).toMatchObject([{ metric: 'ndvi', predicted: null }]);
    expect(computeTwinScorecards(pairs, date)).toEqual([]);
  }
});

it('excludes frost-killed cells from both NDVI correction and prediction', () => {
  const crop = cropLibrary.find(c => c.frostTolerance === 'tender')!;
  const run = { ...config, dayCount: 2, basePlan: { ...config.basePlan, planting: { '0,0': crop.id } } };
  run.modelInputs = freezeRunModelInputs(run, { crops: [crop] });
  const frost = { ...day, tMinC: -10, tMaxC: 0, gddBase10C: 0 };
  const tomorrow = '2026-06-02';
  const { state } = stepDay(createRun(run), frost, run);
  expect(state.cells['0,0'].dead).toBe(true);
  const observed = { ...obs('ndvi', 0.8), date: tomorrow };
  expect(assimilateObservations(state, run, [observed], tomorrow).events).toEqual([]);
  expect(ndviPairs(run, [frost, { ...day, date: tomorrow }])).toMatchObject([{ predicted: null }]);
});
