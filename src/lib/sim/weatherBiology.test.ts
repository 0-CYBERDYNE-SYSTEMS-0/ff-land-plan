import { expect, it } from 'vitest';
import { cropLibrary } from '@/data/crops';
import type { PlanSurface } from '@/types';
import { gddRequiredC } from './drivers';
import { stepPestPressure } from './ecosystem';
import { createRun, simulateRun, stepDay } from './engine';
import type { DailyEnvironment, RunConfig } from './types';
import { hailDamageFrac, snowInsulatedMinTempC, windEtMultiplier, windLodgingStress } from './weatherBiology';

const crop = (slug: string) => cropLibrary.find(c => c.slug === slug)!;
const date = '2026-06-01';
const day: DailyEnvironment = {
  date, tMinC: 15, tMaxC: 25, precipMm: 0, etoMm: 4, gddBase10C: 10,
  provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'model-estimate' },
};
function config(slug = 'tomato', surface: PlanSurface = 'outdoor'): RunConfig {
  return {
    farmId: 1, startDate: date, dayCount: 1, seed: 7, scenario: 'baseline',
    interventions: [], tempDeltaC: 0, precipMultiplier: 1,
    basePlan: { farmId: 1, widthM: 6, heightM: 6, cellM: 1, allowOutsideBeds: false,
      planting: { '2,2': crop(slug).id }, ground: {}, updatedAt: date, surface },
  };
}

it('limits hail damage to exposed crops and replays identical events', () => {
  for (const [weatherCode, damageFrac] of [[96, 0.18], [99, 0.32], [95, 0.08]]) {
    const env = { ...day, weatherCode, precipMm: 35 };
    const result = simulateRun(config(), [env]);
    expect(simulateRun(config(), [env])).toEqual(result);
    expect(result.finalState.cells['2,2'].canopyDamageFrac).toBeCloseTo(damageFrac);
    expect(result.events.find(e => e.kind === 'hail-damage')?.data).toEqual({ damageFrac, weatherCode });
    for (const surface of ['greenhouse', 'hoophouse'] as const) {
      expect(simulateRun(config('tomato', surface), [env]))
        .toEqual(simulateRun(config('tomato', surface), [{ ...env, weatherCode: 0 }]));
    }
  }
  expect(hailDamageFrac(crop('carrot'), 99, 0, false)).toBeCloseTo(0.32 * 0.45);
  expect(hailDamageFrac(crop('corn'), 99, 0, false)).toBeCloseTo(0.32 * 0.65);
  expect(hailDamageFrac(cropLibrary.find(c => c.category === 'fungus')!, 99, 0, false)).toBe(0);
  expect(hailDamageFrac(crop('tomato'), 95, 34, false)).toBe(0);
  const run = config();
  const state = createRun(run);
  Object.assign(state.cells['2,2'], { gddAccumC: 300, biomassFrac: 0.3 });
  const hit = stepDay(state, { ...day, weatherCode: 99 }, run).state;
  expect(hit.cells['2,2'].gddAccumC).toBeCloseTo(stepDay(state, day, run).state.cells['2,2'].gddAccumC - 24);
  expect(stepDay(hit, day, run).state.cells['2,2'].biomassFrac).toBeGreaterThan(hit.cells['2,2'].biomassFrac);
  expect(simulateRun({ ...run, dayCount: 4 }, Array.from({ length: 4 }, (_, i) =>
    ({ ...day, date: '2026-06-0' + (i + 1), weatherCode: 99 }))).finalState.cells['2,2'].canopyDamageFrac).toBe(0.75);
});

it.each([true, false])('applies canopy loss once to harvest (automatic = %s)', autoHarvest => {
  const run = config();
  run.autoHarvest = autoHarvest;
  if (!autoHarvest) run.interventions = [{ kind: 'harvest', date, cell: '2,2' }];
  const harvest = (damage: number) => {
    const state = createRun(run);
    Object.assign(state.cells['2,2'], { biomassFrac: 1, gddAccumC: 2000, readyAtDay: 0, canopyDamageFrac: damage });
    return stepDay(state, day, run).events.find(e => e.kind === 'harvested')!.data.yieldKg;
  };
  expect(harvest(0)).toBeGreaterThan(0);
  expect(harvest(0.32)).toBeCloseTo(harvest(0) * (1 - 0.8 * 0.32), 8);
});

it('uses proxy wind correction, limited observed advection and radius-two diagonal support', () => {
  expect(windEtMultiplier(0, 'model-estimate', false)).toBe(0.88);
  expect(windEtMultiplier(80, 'model-estimate', false)).toBe(1.35);
  expect(windEtMultiplier(35, 'open-meteo-archive', false)).toBe(1);
  expect(windEtMultiplier(90, 'open-meteo-archive', false)).toBe(1.12);
  expect(windEtMultiplier(90, 'model-estimate', true)).toBe(1);
  expect(windEtMultiplier(NaN, 'model-estimate', false)).toBe(1);
  const corn = crop('corn');
  expect(windLodgingStress(corn, 0.5, 70, true, false)).toBeCloseTo(windLodgingStress(corn, 0.5, 70, false, false) * 0.2);
  expect(windLodgingStress(corn, 0.4, 70, false, false)).toBe(0);
  expect(windLodgingStress(corn, 0.5, 70, false, true)).toBe(0);
  const run = config('corn');
  const state = createRun(run);
  Object.assign(state.cells['2,2'], { biomassFrac: 0.5, gddAccumC: gddRequiredC(corn, undefined) / 2 });
  const gale = { ...day, windSpeedMaxKmh: 70 };
  const open = stepDay(state, gale, run);
  expect(open.effectiveEnv.etoMm).toBeCloseTo(5.4);
  expect(open.events.find(e => e.kind === 'wind-lodging')?.data).toMatchObject({ windSpeedMaxKmh: 70 });
  for (const support of ['trellis', 'fence']) {
    const supported = config('corn');
    supported.basePlan.ground['4,4'] = support;
    const next = stepDay(state, gale, supported);
    expect(next.events.some(e => e.kind === 'wind-lodging')).toBe(false);
    expect(next.state.cells['2,2'].canopyDamageFrac).toBeCloseTo(open.state.cells['2,2'].canopyDamageFrac! * 0.2);
    expect(next.state.cells['2,2'].gddAccumC).toBeGreaterThan(open.state.cells['2,2'].gddAccumC);
  }
});

it('insulates hardy crowns, leaves tender crops exposed, and melts or replaces accumulated snow', () => {
  const freeze = { ...day, tMinC: -38, tMaxC: -4, gddBase10C: 0 };
  for (const slug of ['garlic', 'winter-rye']) {
    const run = config(slug);
    const state = createRun(run);
    const snowy = stepDay(state, { ...freeze, snowfallCm: 20 }, run).state;
    expect(snowy.cells['2,2'].stress.cold).toBeLessThan(stepDay(state, freeze, run).state.cells['2,2'].stress.cold);
    expect(snowy.snowpackDepthM).toBeCloseTo(0.2);
    expect(stepDay(snowy, { ...day, tMinC: 0, tMaxC: 4 }, run).state.snowpackDepthM).toBeCloseTo(0.13);
    expect(stepDay(snowy, { ...freeze, snowDepthM: 0.07 }, run).state.snowpackDepthM).toBe(0.07);
    expect(stepDay(snowy, day, run).state).not.toHaveProperty('snowpackDepthM');
  }
  expect(snowInsulatedMinTempC(-20, 0.14, crop('garlic'), false)).toBeCloseTo(-20 / Math.E);
  expect(simulateRun(config(), [{ ...freeze, snowDepthM: 1 }]).finalState.cells['2,2'].dead).toBe(true);
});

it('feeds greenhouse leaf wetness into the crop even when ambient air is dry', () => {
  const run = config('tomato', 'greenhouse');
  const climate = {
    tMinC: 15, tMaxC: 25, rhPct: 65, vpdKPa: 0.8, dliMol: 15, dliAvailable: true,
    co2Ppm: 400, leafWetHours: 0, etFactor: 1, rainMm: 0, ach: 1,
    provenance: { source: 'model-estimate', derivedFrom: 'archetype' } as const,
  };
  const pressure = (leafWetHours: number) => simulateRun(run, [
    { ...day, rhMeanPct: 40, climate: { ...climate, leafWetHours } },
  ]).finalState.cells['2,2'].pestPressure;
  expect(pressure(16)).toBeGreaterThan(pressure(0));
});

it('adds mild-weather disease pressure for sustained wetness and humidity and limits arid stress to dry soil', () => {
  const base = { tMeanC: 20, tMinShelteredC: 15, precipMm: 0, moistureFrac: 0.4, hostRatio: 0 };
  const pressure = (input: Partial<Parameters<typeof stepPestPressure>[1]>) =>
    stepPestPressure(0, { ...base, ...input }, 1, 0, '2,2');
  expect(pressure({ rhMeanPct: 81, leafWetHours: 7 })).toBe(0);
  expect(pressure({ rhMeanPct: 95, tMeanC: 30 })).toBe(0);
  for (const wet of [{ rhMeanPct: 90 }, { leafWetHours: 14 }]) {
    expect(pressure(wet)).toBeGreaterThan(0);
    for (const cropFamily of ['Solanaceae', 'Cucurbitaceae']) {
      expect(pressure({ ...wet, cropFamily })).toBeCloseTo(pressure(wet) * 1.35);
    }
  }
  const run = config();
  const state = createRun(run);
  state.cells['2,2'].pestPressure = 0.59;
  expect(stepDay(state, { ...day, rhMeanPct: 100 }, run).events.some(e => e.kind === 'outbreak')).toBe(true);
  const hot = { ...day, tMinC: 25, tMaxC: 35, etoMm: 0 };
  const water = (rhMeanPct: number) => stepDay(state, { ...hot, rhMeanPct }, run).state.cells['2,2'].stress.water;
  state.cells['2,2'].moistureFrac = 0.45;
  expect(water(15)).toBeGreaterThan(water(70));
  state.cells['2,2'].moistureFrac = 0.8;
  expect(water(15)).toBe(water(70));
});
