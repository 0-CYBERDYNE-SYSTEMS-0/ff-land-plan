import { expect, it } from 'vitest';
import { AQUACULTURE_SPECIES } from '@/data/aquacultureSpecies';
import {
  createAquacultureTankState, dissolvedOxygenSaturationMgL, simulateAquaculture,
  stepAquacultureDay, unIonizedAmmoniaFraction, type AquacultureTankConfig,
} from './aquaculture';

const shrimp: AquacultureTankConfig = {
  speciesId: 'whiteleg-shrimp', systemType: 'biofloc', volumeL: 4000, stockedCount: 1200,
  initialWeightG: 5, salinityPpt: 15, waterExchangeFracDay: 0.04, aerationCapacityKgO2Day: 0.5,
};
const tilapia: AquacultureTankConfig = {
  speciesId: 'nile-tilapia', systemType: 'aquaponics', volumeL: 1200, stockedCount: 100,
  initialWeightG: 120, waterExchangeFracDay: 0.1, coupledCropSlugs: ['lettuce', 'basil'],
  coupledPlantDemandMgNDay: 1200, aerationCapacityKgO2Day: 0.8,
};
const days = Array.from({ length: 30 }, (_, i) => ({
  date: `2026-06-${String(i + 1).padStart(2, '0')}`, ambientTempC: 27,
}));

it.each([shrimp, tilapia])('closes every daily N pool for $speciesId over 30 days', (config) => {
  const result = simulateAquaculture(config, days);
  expect(result.summary.daysSimulated).toBe(30);
  expect(result.summary.maxNitrogenResidualG).toBeLessThan(1e-9);
  const species = AQUACULTURE_SPECIES[config.speciesId];
  let previous = createAquacultureTankState(config);
  for (const day of result.daily) {
    expect(Math.abs(day.nitrogenMassResidualG)).toBeLessThan(1e-9);
    expect(day.tanAddedG).toBeCloseTo(day.feedInputG * species.dietProteinFrac * 0.16 * 0.65, 12);
    const m3 = config.volumeL / 1000;
    const factor = (1 - config.waterExchangeFracDay!) / m3;
    expect(day.state.tanMgL).toBeCloseTo((previous.tanMgL * m3 + day.tanAddedG
      - day.bioflocAssimilatedTanG - day.tanNitrifiedToNo2G) * factor, 10);
    expect(day.state.no2MgL).toBeCloseTo((previous.no2MgL * m3 + day.tanNitrifiedToNo2G
      - day.no2NitrifiedToNo3G) * factor, 10);
    expect(day.state.no3MgL).toBeCloseTo((previous.no3MgL * m3 + day.no2NitrifiedToNo3G
      - day.nitrateSuppliedToPlantsMg / 1000) * factor, 10);
    previous = day.state;
  }
  expect(result.finalState.cumulativeWaterExchangedL).toBeCloseTo(config.volumeL * config.waterExchangeFracDay! * 30);
  expect(result.summary.harvestBiomassKg).toBeGreaterThan(createAquacultureTankState(config).biomassKg);
  expect(result.summary.realizedFcr).toBeCloseTo(species.baselineFcr);
  if (config.systemType === 'biofloc') expect(result.finalState.tssBioflocMgL).toBeGreaterThan(0);
  else expect(result.summary.totalNitrateToPlantsG).toBeCloseTo(36);
});

it('flushes all dissolved nitrogen and accounts for freshwater overflow separately', () => {
  const start = createAquacultureTankState(shrimp);
  const flushed = stepAquacultureDay(start, { ...shrimp, waterExchangeFracDay: 1 }, days[0]!);
  expect(flushed.state).toMatchObject({ tanMgL: 0, no2MgL: 0, no3MgL: 0, salinityPpt: 15 });
  const diluted = stepAquacultureDay(start, shrimp, { ...days[0]!, freshwaterTopOffL: 1000 });
  expect(diluted.state.salinityPpt).toBeCloseTo(12);
  expect(Math.abs(diluted.nitrogenMassResidualG)).toBeLessThan(1e-9);
  expect(diluted.state.no3MgL).toBeCloseTo(stepAquacultureDay(start, shrimp, days[0]!).state.no3MgL * 0.8);
});

it('loses oxygen, nitrification capacity and survival during a blower outage', () => {
  const healthy = simulateAquaculture(tilapia, days);
  const failed = simulateAquaculture(tilapia, days.map((day, i) => ({ ...day, blowerOnline: i !== 4 })));
  expect(healthy.summary.minDoMgL).toBeGreaterThan(AQUACULTURE_SPECIES['nile-tilapia'].minDoMgL);
  expect(failed.summary.minDoMgL).toBeLessThan(AQUACULTURE_SPECIES['nile-tilapia'].minDoMgL);
  expect(failed.daily[4]!.tanNitrifiedToNo2G).toBeLessThan(healthy.daily[4]!.tanNitrifiedToNo2G);
  expect(failed.daily[4]!.no2NitrifiedToNo3G).toBeLessThan(healthy.daily[4]!.no2NitrifiedToNo3G);
  expect(failed.summary.survivalPct).toBeLessThan(healthy.summary.survivalPct);
  expect(failed.summary.alerts.join()).toMatch(/hypoxia/i);
  expect(failed.summary.maxNitrogenResidualG).toBeLessThan(1e-9);
});

it('charges 4.57 g oxygen per gram of completely nitrified TAN-N', () => {
  const config = { ...tilapia, aerationCapacityKgO2Day: 0.25 };
  const start = createAquacultureTankState(config);
  const result = stepAquacultureDay(start, config, days[0]!);
  const consumed = (start.dissolvedOxygenMgL - result.state.dissolvedOxygenMgL) * 1.2 + 250;
  const oxidation = result.no2NitrifiedToNo3G * 4.57 + (result.tanNitrifiedToNo2G - result.no2NitrifiedToNo3G) * 3.43;
  expect(consumed).toBeCloseTo(start.biomassKg * 6 + result.feedInputG * 0.35 + oxidation, 9);
});

it('blocks the entire mixed crop loop if any crop is salt-sensitive', () => {
  const coupledCropSlugs = ['lettuce', 'basil', 'cannabis-hybrid', 'salicornia'];
  const run = simulateAquaculture({ ...shrimp, coupledCropSlugs, coupledPlantDemandMgNDay: 500 }, days);
  expect(run.summary.salinityCompatible).toBe(false);
  expect(run.summary.alerts.join()).toMatch(/error: Salinity guardrail blocked/);
  for (const day of run.daily) {
    expect(day.salinityChecks.map(({ check }) => check.compatible)).toEqual([false, false, false, true]);
    expect(day.nitrateSuppliedToPlantsMg).toBe(0);
  }
  expect(run.summary.finalNo3MgL).toBeGreaterThan(0);
});

it.each(['freshwater-prawn', 'nile-tilapia', 'whiteleg-shrimp'] as const)('delivers nitrate to compatible beds for %s', (speciesId) => {
  const marine = speciesId === 'whiteleg-shrimp';
  const run = simulateAquaculture({
    ...shrimp, speciesId, systemType: 'aquaponics', salinityPpt: marine ? 15 : 0,
    coupledCropSlugs: marine ? ['salicornia'] : ['lettuce', 'basil'], coupledPlantDemandMgNDay: 500,
  }, days);
  expect(run.summary.salinityCompatible).toBe(true);
  expect(run.summary.totalNitrateToPlantsG).toBeGreaterThan(0);
  expect(run.daily[0]!.nitrateSuppliedToPlantsMg).toBeGreaterThan(0);
});

it('matches freshwater oxygen and ammonia reference values and their gradients', () => {
  expect(dissolvedOxygenSaturationMgL(20, 0)).toBeCloseTo(9.08, 1);
  expect(unIonizedAmmoniaFraction(25, 8)).toBeCloseTo(0.0537, 3);
  for (let t = 5; t <= 35; t++) {
    expect(dissolvedOxygenSaturationMgL(t, 15)).toBeGreaterThan(dissolvedOxygenSaturationMgL(t + 1, 15));
    expect(dissolvedOxygenSaturationMgL(t, 0)).toBeGreaterThan(dissolvedOxygenSaturationMgL(t, 15));
    expect(unIonizedAmmoniaFraction(t, 8)).toBeLessThan(unIonizedAmmoniaFraction(t + 1, 8));
    expect(unIonizedAmmoniaFraction(t, 7)).toBeLessThan(unIonizedAmmoniaFraction(t, 8));
  }
});

it('replays byte-for-byte without mutating inputs and bounds nonfinite readings', () => {
  const before = structuredClone({ shrimp, days });
  expect(JSON.stringify(simulateAquaculture(shrimp, days))).toBe(JSON.stringify(simulateAquaculture(shrimp, days)));
  expect({ shrimp, days }).toEqual(before);
  const config = {
    ...tilapia, volumeL: Infinity, initialWeightG: NaN, targetWaterTempC: -Infinity, salinityPpt: NaN,
    ph: Infinity, waterExchangeFracDay: Infinity, aerationCapacityKgO2Day: NaN, biofilterCapacityGDay: Infinity,
  };
  const invalid = days.map((day) => ({
    ...day, ambientTempC: NaN, feedMultiplier: Infinity, freshwaterTopOffL: NaN, coupledPlantDemandMgNDay: Infinity,
  }));
  const run = simulateAquaculture(config, invalid);
  JSON.stringify(run, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite output');
    return value;
  });
  expect(run.summary.maxNitrogenResidualG).toBeLessThan(1e-9);
  expect(simulateAquaculture(config, []).summary.minDoMgL).toBeGreaterThan(0);
});

it('restores nonfinite saved readings without losing valid nitrogen pools', () => {
  const state = { ...createAquacultureTankState(tilapia), tanMgL: NaN, no3MgL: 7, dissolvedOxygenMgL: Infinity };
  const result = stepAquacultureDay(state, tilapia, days[0]!);
  expect(Number.isFinite(result.nitrogenMassResidualG)).toBe(true);
  expect(result.state.no3MgL).toBeGreaterThan(7);
  expect(state.tanMgL).toBeNaN();
});
