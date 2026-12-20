import { expect, it } from 'vitest';
import { makeEnvironment } from '@/lib/environment-model';
import type { ArchetypeId } from '@/types';
import { NO_CLIMATE_EQUIPMENT, type ClimateEquipmentInput } from './environment-climate';
import { solveEnvironmentTreeDay, type EnvironmentV3NodeInput } from './environment-v3';

const outdoor = { tMinC: 22, tMaxC: 22, precipMm: 0, rhPct: 55, co2Ppm: 470, dliNaturalMol: 30 };

function node(
  id: string, parentEnvironmentId?: string, equipment: Partial<ClimateEquipmentInput> = {},
  archetype: ArchetypeId = 'grow-room',
): EnvironmentV3NodeInput {
  return {
    environment: makeEnvironment(1, { archetype, parentEnvironmentId }, id),
    equipment: { ...NO_CLIMATE_EQUIPMENT, ...equipment },
  };
}

it('uses both extrema of conditioned parent air instead of freezing outdoor air', () => {
  const room = node('room', undefined, { heatingKw: 10 });
  const tent = node('tent', 'room', {}, 'grow-tent');
  const result = solveEnvironmentTreeDay([tent, room], { ...outdoor, tMinC: -12, tMaxC: -4 });
  expect(result.room!.tMinC).toBeCloseTo(20);
  expect(result.tent).toMatchObject({
    model: 'environment-v3', parentEnvironmentId: 'room', nestingDepth: 2, ambientSource: 'parent',
    tMinC: result.room!.tMinC, tMaxC: result.room!.tMaxC, co2Ppm: result.room!.co2Ppm, dliMol: 0,
  });
  expect(result.tent!.rhPct).toBeCloseTo(result.room!.rhPct);
  expect(result.room!.rejectedSensibleToParentW).toBe(0);
});

it('sums sibling exhaust once and refreshes children against the warmer, wetter room', () => {
  const room = node('room');
  const tent = {
    ...node('tent', 'room', { lightingW: 200, photoperiodH: 18 }, 'grow-tent'),
    transpirationKgDay: 1,
  };
  const other = { ...node('other', 'room', { lightingW: 100, photoperiodH: 12 }), transpirationKgDay: 0.5 };
  const inside = solveEnvironmentTreeDay([tent, room, other], outdoor);
  const outside = solveEnvironmentTreeDay([room, { ...tent, exhaustRouting: 'outdoor' }, other], outdoor);
  expect(inside.room!.receivedChildSensibleW).toBe(120);
  expect(inside.room!.receivedChildMoistureKgDay).toBe(1.5);
  expect(outside.tent!.rejectedSensibleToParentW).toBe(0);
  expect(outside.tent!.rejectedMoistureToParentKgDay).toBe(0);
  expect(inside.room!.tMaxC).toBeGreaterThan(outside.room!.tMaxC);
  expect(inside.room!.rhPct).toBeGreaterThan(outside.room!.rhPct);
  expect(inside.tent!.tMaxC).toBeGreaterThan(outside.tent!.tMaxC);
});

it('limits condensate by mass above the target and returns latent and compressor heat', () => {
  const wet = { ...outdoor, rhPct: 82 };
  const room = node('room');
  const dryer = { ...node('room', undefined, { dehumLpd: 30, dehumDerateBelowRh: 55 }), dehumElectricalKw: 0.6 };
  const baseline = solveEnvironmentTreeDay([room], wet).room!;
  const day = solveEnvironmentTreeDay([dryer], wet).room!;
  expect(day.dehumRemovedKgDay).toBeGreaterThan(0);
  expect(day.dehumRemovedKgDay).toBeLessThan(30);
  expect(day.rhPct).toBeCloseTo(55, 7);
  expect(day.dehumReheatW).toBeCloseTo(day.dehumRemovedKgDay * (2.45e6 / 86400 + 600 / 30));
  expect(day.tMaxC).toBeGreaterThan(baseline.tMaxC);
  expect(solveEnvironmentTreeDay([dryer], wet).room).toStrictEqual(day);
  const dry = solveEnvironmentTreeDay([dryer], { ...outdoor, rhPct: 45 }).room!;
  expect(dry.dehumRemovedKgDay).toBe(0);
  expect(dry.dehumReheatW).toBe(0);
});

it('respects capacity even with high transpiration and rejects only net moisture', () => {
  const child = { ...node('child', 'room', { dehumLpd: 0.1 }), transpirationKgDay: 1 };
  const result = solveEnvironmentTreeDay([node('room'), child], outdoor);
  expect(result.child!.dehumRemovedKgDay).toBe(0.1);
  expect(result.room!.receivedChildMoistureKgDay).toBeCloseTo(0.9);
  expect(result.room!.receivedChildSensibleW).toBeCloseTo(0.1 * 2.45e6 / 86400);
});

it('includes water actually added by a humidifier in parent loads', () => {
  const child = node('child', 'room', { humidifierLpd: 0.1, humidifierTargetRh: 85 });
  const result = solveEnvironmentTreeDay([node('room'), child], outdoor);
  expect(result.room!.receivedChildMoistureKgDay).toBeCloseTo(0.1);
});

it('computes leaf and air VPD against the same vapor pressure', () => {
  const room = node('room');
  const day = solveEnvironmentTreeDay([room], outdoor).room!;
  expect(day.airVpdKPa).toBeCloseTo(1.19);
  expect(day.canopyVpdKPa).toBeCloseTo(0.96);
  expect(day.leafTempOffsetC).toBe(-1.5);
  const equal = solveEnvironmentTreeDay([{ ...room, leafTempOffsetC: 0 }], outdoor).room!;
  expect(equal.canopyVpdKPa).toBe(equal.airVpdKPa);
});

it('attenuates DLI at each cover, blocks it in sealed rooms and replays in stable order', () => {
  const nodes = [
    node('z', undefined, {}, 'open-field'),
    { ...node('c', 'z', {}, 'greenhouse-glass'), modelOverrides: { coverTransmission: 0.5 } },
    { ...node('b', 'c', {}, 'hoophouse'), modelOverrides: { coverTransmission: 0.6 } },
    node('a', 'b', {}, 'grow-tent'),
  ];
  const result = solveEnvironmentTreeDay(nodes, outdoor);
  expect(Object.values(result).map((r) => r.nestingDepth)).toEqual([1, 2, 3, 4]);
  expect(Object.values(result).map((r) => r.dliMol)).toEqual([30, 15, 9, 0]);
  const previous = solveEnvironmentTreeDay(nodes, outdoor, result);
  expect(JSON.stringify(solveEnvironmentTreeDay([...nodes].reverse(), outdoor, result))).toBe(JSON.stringify(previous));
});

it('bounds malformed cycles, missing parents, excessive depth and nonfinite inputs', () => {
  const nodes = [
    node('b', 'c'), node('c', 'a'), node('a', 'b'), node('d', 'b'), node('e', 'd'),
    { ...node('orphan', 'missing', { lightingW: Infinity, dehumLpd: NaN }), leafTempOffsetC: NaN },
  ];
  const result = solveEnvironmentTreeDay(nodes, { ...outdoor, tMaxC: Infinity, rhPct: NaN });
  expect(result.a!.parentEnvironmentId).toBeNull();
  expect(result.orphan!.ambientSource).toBe('outdoor');
  expect(Object.keys(result)).toHaveLength(nodes.length);
  for (const day of Object.values(result)) {
    expect(day.nestingDepth).toBeLessThanOrEqual(4);
    for (const value of Object.values(day)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
  }
  expect(JSON.stringify(solveEnvironmentTreeDay([...nodes].reverse(), outdoor)))
    .toBe(JSON.stringify(solveEnvironmentTreeDay(nodes, outdoor)));
});

it('reports the actual one-pass heater transfer after the parent temperature changes', () => {
  const nodes = [node('room'), node('tent', 'room', { heatingKw: 2 }, 'grow-tent')];
  const result = solveEnvironmentTreeDay(nodes, { ...outdoor, tMinC: 12, tMaxC: 16 });
  expect(result.room!.receivedChildSensibleW).toBeGreaterThan(0);
  expect(result.tent!.rejectedSensibleToParentW).toBe(result.room!.receivedChildSensibleW);
  expect(result.tent!.tMinC).toBeCloseTo(20);
});
