import { expect, it } from 'vitest';
import { cropLibrary } from '@/data/crops';
import { cropV5SpecFor, extendedCropBySlug } from '@/data/cropsV5';
import { createCropV5State, simulateCropV5, stepCropV5Day, type CropV5DayInput } from './crop-model-v5';

const hybrid = extendedCropBySlug('cannabis-hybrid')!;
function cycle(count = 130, flipAfter = 28): CropV5DayInput[] {
  return Array.from({ length: count }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    tMinC: 22, tMaxC: 26, rhPct: 60, canopyVpdKPa: i < flipAfter ? 1 : 1.25,
    ppfdUmol: 650, photoperiodH: i < flipAfter ? 18 : 12, co2Ppm: 420,
  }));
}

it('keeps long-lit short-day plants vegetative and advances through every stage after a flip', () => {
  const held = simulateCropV5(hybrid, cycle(365, 365));
  expect(held.summary).toMatchObject({ finalStage: 'veg', harvestDay: null, harvestableDryGm2: 0 });
  const result = simulateCropV5(hybrid, cycle());
  expect([...new Set(result.daily.map((d) => d.stage))]).toEqual([
    'seedling', 'veg', 'stretch', 'early-flower', 'mid-flower', 'ripen', 'harvest',
  ]);
  expect(result.daily[27]!.stage).toBe('veg');
  expect(result.daily[28]!.stage).toBe('stretch');
  expect(result.summary.dryCureTarget).toMatchObject({ tempC: 15.6, rhPct: 60 });
  expect(result.summary.harvestDay).toBe(result.daily.length);
  expect(result.summary.harvestableDryGm2).toBeGreaterThan(0);
  expect(result.summary.harvestableDryGm2).toBeLessThan(result.finalState.totalDryMatterGm2);
});

it('honors minimum age, scheduled flip and autonomous flowering under 18/6', () => {
  const long = cycle(120, 120);
  const scheduled = simulateCropV5(hybrid, long, { flipDate: long[30]!.date });
  expect(scheduled.daily.find((d) => d.flipped)!.ageDays).toBe(31);
  expect(simulateCropV5(hybrid, cycle(45, 0)).daily.find((d) => d.flipped)!.ageDays)
    .toBe(cropV5SpecFor(hybrid).minVegDays);
  const auto = extendedCropBySlug('cannabis-autoflower')!;
  const result = simulateCropV5(auto, long);
  expect(result.daily.find((d) => d.flipped)!.ageDays).toBe(cropV5SpecFor(auto).autoFlowerDay);
  expect(result.summary.finalStage).toBe('harvest');
});

it('distinguishes amended soil, steered coco and chilled water culture', () => {
  const days = cycle();
  const soil = simulateCropV5(hybrid, days.map((day) => ({ ...day, fermentsApplied: true })), { medium: 'living-soil' });
  // Hold EC moderate so the preset's high flower EC cannot independently trigger generative steering.
  const cocoDays = days.map((day) => ({ ...day, targetEcMsCm: 2 }));
  const veg = simulateCropV5(hybrid, cocoDays, { medium: 'coco-perlite', drybackPct: 14 });
  const flower = simulateCropV5(hybrid, cocoDays, { medium: 'coco-perlite', drybackPct: 28 });
  const water = simulateCropV5(hybrid, days.map((day) => ({ ...day, chilledWaterTempC: 19 })), { medium: 'dwc-rdwc' });
  expect(soil.finalState.rootZone.organicPoolMg).toBeGreaterThan(0);
  expect(soil.daily[0]!.rootZone.microbialActivity01).toBeGreaterThan(simulateCropV5(hybrid, days).daily[0]!.rootZone.microbialActivity01);
  expect(veg.finalState.rootZone.organicPoolMg).toBe(0);
  expect(veg.finalState.rootZone.vwcPct).toBeGreaterThan(flower.finalState.rootZone.vwcPct);
  expect(flower.summary.harvestableDryGm2).toBeGreaterThan(veg.summary.harvestableDryGm2);
  expect(water.finalState.rootZone).toMatchObject({ rootTempC: 19, vwcPct: 100, lastDrybackPct: 0 });
  expect(new Set([soil, veg, flower, water].map((r) => r.summary.harvestableDryGm2)).size).toBeGreaterThanOrEqual(3);
});

it('penalizes unchilled 26 C RDWC even with active aeration', () => {
  const days = cycle().map((d) => ({ ...d, tMinC: 26, tMaxC: 26, aerated: true }));
  const vessel = { medium: 'dwc-rdwc' } as const;
  const warm = simulateCropV5(hybrid, days, vessel);
  const cool = simulateCropV5(hybrid, days.map((d) => ({ ...d, chilledWaterTempC: 19 })), vessel);
  expect(warm.summary.maxPythiumRisk01).toBeGreaterThan(0.8);
  expect(cool.summary.maxPythiumRisk01).toBe(0);
  expect(warm.finalState.cumulativeStress.rootOxygen).toBeGreaterThan(cool.finalState.cumulativeStress.rootOxygen);
  expect(warm.summary.harvestableDryGm2).toBeLessThan(cool.summary.harvestableDryGm2);
  expect(warm.summary.alerts.join()).toContain('Pythium');
});

it('limits light and carbon gains, penalizes VPD excursions and responds to training', () => {
  const days = cycle();
  const base = simulateCropV5(hybrid, days);
  const run = (patch: Partial<CropV5DayInput>) => simulateCropV5(hybrid, days.map((d) => ({ ...d, ...patch })));
  const mass = (ppfdUmol: number) => run({ ppfdUmol }).finalState.totalDryMatterGm2;
  expect(mass(1200) - mass(800)).toBeLessThan(mass(800) - mass(400));
  expect(run({ co2Ppm: 1200 }).finalState.totalDryMatterGm2).toBe(run({ co2Ppm: 3000 }).finalState.totalDryMatterGm2);
  expect(run({ co2Ppm: 1200 }).finalState.totalDryMatterGm2).toBeGreaterThan(base.finalState.totalDryMatterGm2);
  expect(run({ canopyVpdKPa: 3 }).summary.qualityIndex01).toBeLessThan(base.summary.qualityIndex01);
  for (const training of ['scrog', 'lst'] as const) {
    const trained = simulateCropV5(hybrid, days, { training });
    expect(trained.summary.canopyHeightM).toBeLessThan(base.summary.canopyHeightM);
    expect(trained.finalState.totalDryMatterGm2).toBeGreaterThan(base.finalState.totalDryMatterGm2);
  }
});

it.each(['spinach', 'lettuce'])('increases %s bolting risk under warm long days', (slug) => {
  const crop = cropLibrary.find((c) => c.slug === slug)!;
  expect(simulateCropV5(crop, cycle(15)).finalState.boltingRisk01).toBeGreaterThan(0);
  expect(simulateCropV5(crop, cycle(15, 0)).finalState.boltingRisk01).toBe(0);
});

it('keeps extreme inputs finite, replay byte-identical and the initial state unchanged', () => {
  const days = cycle().map((d) => ({
    ...d, ppfdUmol: Infinity, co2Ppm: NaN, targetPh: -1e20, targetDrybackPct: 200,
    tMinC: -1e20, tMaxC: Infinity, rhPct: NaN, canopyVpdKPa: NaN, extraNitrateMg: Infinity,
  }));
  const initial = createCropV5State(hybrid);
  stepCropV5Day(initial, hybrid, days[0]!);
  expect(initial).toStrictEqual(createCropV5State(hybrid));
  const result = simulateCropV5(hybrid, days);
  const json = JSON.stringify(result, (_, value) => {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Nonfinite value');
    return value;
  });
  expect(JSON.stringify(simulateCropV5(hybrid, days))).toBe(json);
});
