import { expect, it } from 'vitest';
import { makeEnvironment } from '@/lib/environment-model';
import { NO_CLIMATE_EQUIPMENT } from './environment-climate';
import { simulateSiteRun, type SiteRunConfig } from './siteRun';
import { computeTreeCoupledDailyEnvironments } from './siteTreeBridge';
import type { DailyEnvironment } from './types';

const startDate = '2026-01-01';
function weather(i: number): DailyEnvironment {
  return {
    date: `2026-01-0${i + 1}`, tMinC: 19, tMaxC: 21, precipMm: 5, etoMm: 2, gddBase10C: 10,
    rhMeanPct: 45, solarRadiationMJm2Day: 11,
    provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'default' },
  };
}

function site(): SiteRunConfig {
  const root = makeEnvironment(1, { archetype: 'open-field' }, 'root', startDate);
  const garage = makeEnvironment(1, { archetype: 'garage', parentEnvironmentId: root.id }, 'room', startDate);
  const tent = makeEnvironment(1, {
    archetype: 'grow-tent', widthM: 1.25, heightM: 1.25, parentEnvironmentId: garage.id,
  }, 'tent', startDate);
  tent.plan.planting['0,0'] = 2;
  return {
    siteId: 'site', startDate, dayCount: 3, allocationPolicy: 'proportional', coupleNestedClimates: true,
    worlds: [root, garage, tent].map((environment, i) => ({
      worldId: ['z-field', 'garage', 'a-tent'][i]!, environment,
      exhaustRouting: 'parent-room', envSeries: [weather(0), weather(1), weather(2)],
      config: {
        farmId: 1, basePlan: environment.plan, startDate, dayCount: 3, seed: 10, scenario: 'baseline',
        tempDeltaC: 0, precipMultiplier: 1, interventions: [],
        climateEquipment: {
          ...NO_CLIMATE_EQUIPMENT,
          ...(environment === garage && { heatingKw: 10 }),
          ...(environment === tent && {
            lightingW: 200, ppfdUmol: 400, photoperiodH: 12, humidifierLpd: 12, humidifierTargetRh: 75, achBoost: 6,
          }),
        },
      },
    })),
  };
}

function complete(input: SiteRunConfig) {
  const result = simulateSiteRun(input);
  if (result.status !== 'complete') throw new Error(result.error);
  return result;
}

it('warms and humidifies the garage only when the tent exhaust returns indoors', () => {
  const input = site();
  const indoor = complete(input);
  input.worlds[2]!.exhaustRouting = 'outdoor';
  const outside = complete(input);
  const garage = indoor.days[0]!.treeClimate!.garage!;
  const ducted = outside.days[0]!.treeClimate!.garage!;
  expect(garage.receivedChildSensibleW).toBe(60);
  expect(garage.receivedChildMoistureKgDay).toBeGreaterThan(0);
  expect(garage.tMaxC).toBeGreaterThan(ducted.tMaxC);
  expect(garage.rhPct).toBeGreaterThan(ducted.rhPct);
  expect(ducted.receivedChildSensibleW).toBe(0);
  expect(indoor.worlds.find(w => w.worldId === 'a-tent')!.summary.rainMm).toBe(0);
  expect(indoor.worlds.find(w => w.worldId === 'z-field')!.summary.rainMm).toBe(15);
});

it('inherits heated garage air in winter and replays identically after a world shuffle', () => {
  const input = site();
  for (const day of input.worlds[0]!.envSeries) Object.assign(day, { tMinC: -9, tMaxC: -4 });
  const first = complete(input);
  const shuffled = complete({ ...input, worlds: [...input.worlds].reverse() });
  expect(JSON.stringify(shuffled)).toBe(JSON.stringify(first));
  for (const day of first.days) {
    const climate = day.treeClimate!;
    expect(climate['z-field']!.tMinC).toBe(-9);
    expect(climate.garage!.tMinC).toBeCloseTo(18);
    expect(climate['a-tent']!.tMinC).toBeGreaterThanOrEqual(climate.garage!.tMinC);
    expect(climate['a-tent']).toMatchObject({ parentEnvironmentId: 'room', nestingDepth: 3, ambientSource: 'parent' });
  }
});

it('leaves the uncoupled record byte-identical when coupling is omitted or false', () => {
  const legacy = site();
  delete legacy.coupleNestedClimates;
  const omitted = complete(legacy);
  expect(JSON.stringify(complete({ ...legacy, coupleNestedClimates: false }))).toBe(JSON.stringify(omitted));
  expect(omitted.days[0]).not.toHaveProperty('treeClimate');
  expect(omitted.worlds.find(w => w.worldId === 'a-tent')!.summary.rainMm).toBe(15);
});

it('maps world IDs to environment history, derives DLI and sanitizes optional readings', () => {
  const nodes = site().worlds.map(w => ({
    worldId: w.worldId, environment: w.environment, day: { ...weather(0), windSpeedMaxKmh: NaN, etoMm: Infinity },
    equipment: w.config.climateEquipment!,
  }));
  const first = computeTreeCoupledDailyEnvironments(nodes, 0);
  expect(first.adjustedEnvByWorldId['z-field']).toMatchObject({ dliMol: 22, gddBase10C: 10 });
  const tent = first.adjustedEnvByWorldId['a-tent']!;
  expect(tent.dliMol).toBeCloseTo(17.28);
  expect(tent.gddBase10C).toBeCloseTo((tent.tMinC + tent.tMaxC) / 2 - 10);
  expect(tent.precipMm).toBe(0);
  for (const value of Object.values(tent)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
  const prior = { garage: { ...first.solvedByWorldId.garage!, co2Ppm: 1400 } };
  const second = computeTreeCoupledDailyEnvironments(nodes, 1, prior);
  expect(second.solvedByWorldId.garage!.co2Ppm).toBeGreaterThan(first.solvedByWorldId.garage!.co2Ppm);
});
