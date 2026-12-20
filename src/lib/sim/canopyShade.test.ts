import { expect, it } from 'vitest';
import { makeEnvironment } from '@/lib/environment-model';
import { computeOrchardShadeGrid, computeUnderstoryShadeAt, extractCanopyTreesFromPlan } from './canopyShade';

function orchard(cellM: number) {
  const { plan } = makeEnvironment(1, { archetype: 'orchard-food-forest', widthM: 12, heightM: 14, cellM }, 'orchard');
  for (let x = 4 / cellM; x < 7 / cellM; x++) {
    for (let y = 7 / cellM; y < 10 / cellM; y++) plan.ground[`${x},${y}`] = 'fruit-tree';
  }
  plan.ground['0,0'] = 'raised-bed';
  return plan;
}

it.each([0.25, 1])('resolves the same tree and northward shade at %s m per cell', (cellM) => {
  const plan = orchard(cellM);
  const trees = extractCanopyTreesFromPlan(plan);
  expect(trees).toMatchObject([{ xM: 5.5, yM: 8.5, radiusM: 1.5, heightM: 4 }]);
  const grid = computeOrchardShadeGrid(plan, { latDeg: 45, dayOfYear: 120 });
  const at = (x: number, y: number) => grid[`${Math.floor(x / cellM)},${Math.floor(y / cellM)}`]!;
  expect(Object.keys(grid)).toHaveLength(12 * 14 / cellM ** 2);
  const clearing = at(5.5, 12.5);
  expect(clearing).toEqual({ shadeFraction01: 0, effectiveDliFactor: 1 });
  for (const shaded of [at(5.5, 8.5), at(5.5, 6.5)]) {
    expect(shaded.shadeFraction01).toBeGreaterThan(0.1);
    expect(shaded.effectiveDliFactor).toBeLessThan(clearing.effectiveDliFactor);
  }
});

it('projects longer winter shadows and reverses direction south of the equator', () => {
  const plan = orchard(1);
  const winter = computeOrchardShadeGrid(plan, { latDeg: 45, dayOfYear: 355 });
  const summer = computeOrchardShadeGrid(plan, { latDeg: 45, dayOfYear: 172 });
  expect(winter['5,2']!.shadeFraction01).toBeGreaterThan(0.1);
  expect(summer['5,2']!.shadeFraction01).toBe(0);
  const southern = computeOrchardShadeGrid(plan, { latDeg: -45, dayOfYear: 81 });
  expect(southern['5,11']!.shadeFraction01).toBeGreaterThan(southern['5,5']!.shadeFraction01);
});

it('attenuates overlapping strata multiplicatively and excludes crowns below the receiver', () => {
  const tree = extractCanopyTreesFromPlan(orchard(1))[0]!;
  const opts = { sunElevationDeg: 90, sunAzimuthRad: 0 };
  const one = computeUnderstoryShadeAt(5.5, 8.5, [tree], opts);
  const two = computeUnderstoryShadeAt(5.5, 8.5, [tree, { ...tree, id: 'upper', heightM: 8 }], opts);
  expect(two.shadingTreeIds).toEqual([tree.id, 'upper']);
  expect(two.effectiveDliFactor).toBeCloseTo(one.effectiveDliFactor ** 2);
  expect(two.etFactor).toBeLessThan(one.etFactor);
  expect(computeUnderstoryShadeAt(5.5, 8.5, [tree], { ...opts, receiverHeightM: 5 }).shadeFraction01).toBe(0);
});

it('uses centered world terrain at both crown base and receiving cell', () => {
  const plan = orchard(1);
  const slope = (wx: number, wz: number) => wx + 2 * wz;
  expect(extractCanopyTreesFromPlan(plan, slope)[0]!.heightM).toBeCloseTo(6.5);
  const flat = computeOrchardShadeGrid(plan);
  expect(computeOrchardShadeGrid(plan, { elevationAt: () => 100 })).toEqual(flat);
  expect(computeOrchardShadeGrid(plan, { elevationAt: slope })).not.toEqual(flat);
});

it('is deterministic across input order and handles invalid readings', () => {
  const plan = orchard(1);
  plan.ground['9,1'] = 'fruit-tree';
  const reversed = { ...plan, ground: Object.fromEntries(Object.entries(plan.ground).reverse()) };
  const opts = { latDeg: NaN, dayOfYear: Infinity, elevationAt: () => NaN };
  expect(extractCanopyTreesFromPlan(plan)).toHaveLength(2);
  const grid = computeOrchardShadeGrid(plan, opts);
  expect(JSON.stringify(grid)).toBe(JSON.stringify(computeOrchardShadeGrid(reversed, opts)));
  for (const cell of Object.values(grid)) expect(Number.isFinite(cell.effectiveDliFactor)).toBe(true);
  expect(computeOrchardShadeGrid({ ...plan, cellM: NaN })).toEqual({});
  expect(computeUnderstoryShadeAt(NaN, Infinity, extractCanopyTreesFromPlan(plan)).shadeFraction01).toBe(0);
});
