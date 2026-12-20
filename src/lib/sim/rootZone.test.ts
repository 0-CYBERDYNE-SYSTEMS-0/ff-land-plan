import { expect, it } from 'vitest';
import { createRootZoneState, stepRootZoneDay } from './rootZone';

const day = { airTempC: 22, etDemandMm: 4, stage: 'veg' as const };

it('conserves the organic pool and accelerates release with ferments', () => {
  const soil = createRootZoneState({ mediumKind: 'living-soil', volumeL: 10 });
  const before = structuredClone(soil);
  const base = stepRootZoneDay(soil, day);
  const boosted = stepRootZoneDay(soil, { ...day, fermentsApplied: true });
  expect(boosted.mineralizedMg).toBeGreaterThan(base.mineralizedMg);
  expect(boosted.state.organicPoolMg + boosted.mineralizedMg).toBeCloseTo(soil.organicPoolMg + 160);
  expect(stepRootZoneDay(soil, { ...day, targetDrybackPct: 90 }).mineralizedMg).toBeLessThan(base.mineralizedMg);
  expect(soil).toStrictEqual(before);
});

it.each(['coco-perlite', 'dwc-rdwc'] as const)('feeds %s directly and accounts for supplemental nitrate', (mediumKind) => {
  const state = createRootZoneState({ mediumKind });
  const base = stepRootZoneDay(state, day);
  const plus = stepRootZoneDay(state, { ...day, extraNitrateMg: 15 });
  expect(base.mineralizedMg).toBe(0);
  expect(base.availableNutrientsMg).toBeGreaterThan(0);
  expect(plus.availableNutrientsMg - base.availableNutrientsMg).toBeCloseTo(15);
  expect(stepRootZoneDay(state, { ...day, targetPh: 9 }).phLockoutStress01).toBe(1);
});

it('steers at the dryback boundaries or with concentrated feed', () => {
  const state = createRootZoneState({ mediumKind: 'coco-perlite' });
  const steer = (targetDrybackPct: number, targetEcMsCm = 1.8) =>
    stepRootZoneDay(state, { ...day, targetDrybackPct, targetEcMsCm }).steeringSignal;
  expect(steer(16)).toBe('vegetative');
  expect(steer(20)).toBe('balanced');
  expect(steer(24)).toBe('generative');
  expect(steer(12, 2.6)).toBe('generative');
});

it('separates warm water and oxygen depletion as independent hydro hazards', () => {
  const state = createRootZoneState({ mediumKind: 'dwc-rdwc' });
  const cold = stepRootZoneDay(state, { ...day, chilledWaterTempC: 19, aerated: true });
  const warm = stepRootZoneDay(state, { ...day, airTempC: 26, aerated: true });
  const still = stepRootZoneDay(state, { ...day, aerated: false });
  expect(cold.state.dissolvedOxygenMgL).toBeGreaterThan(warm.state.dissolvedOxygenMgL);
  expect(cold.state.pythiumRisk01).toBe(0);
  expect(still.state.dissolvedOxygenMgL).toBeLessThan(5);
  for (const risk of [warm, still]) {
    expect(risk.rootOxygenStress01).toBeGreaterThan(0);
    expect(risk.state.pythiumRisk01).toBeGreaterThan(0);
    expect(risk.alerts.join()).toMatch(/Pythium.*aeration/);
  }
});
