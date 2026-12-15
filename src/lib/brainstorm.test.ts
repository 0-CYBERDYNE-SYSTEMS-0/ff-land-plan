import { describe, expect, it } from 'vitest';

import { cropLibrary } from '@/data/crops';
import { computeVariantComparison, generateGhostProposal } from '@/lib/brainstorm';
import type { PlanState } from '@/types';

function makePlan(widthM = 12, heightM = 8): PlanState {
  return {
    farmId: 1,
    widthM,
    heightM,
    cellM: 0.25,
    allowOutsideBeds: false,
    planting: {},
    ground: {},
    updatedAt: '2026-12-15T00:00:00Z',
  };
}

describe('brainstorm & Ghost Architect', () => {
  it('generates a deterministic 4x6 m greenhouse proposal in the northwest quadrant', () => {
    const base = makePlan(14, 10);
    const p1 = generateGhostProposal('Add a 4x6 m greenhouse in the northwest corner', base, cropLibrary, 'outdoor');
    const p2 = generateGhostProposal('Add a 4x6 m greenhouse in the northwest corner', base, cropLibrary, 'outdoor');

    expect(p1.addedGround.length).toBe(16 * 24);
    expect(p1.addedGround.every((g) => g.slug === 'greenhouse')).toBe(true);
    expect(p1.nextPlan).toEqual(p2.nextPlan);
    expect(p1.comparison.deltaStructureAreaM2).toBeCloseTo(24, 1);
  });

  it('generates multi-bed planted proposals with live agronomic yield deltas', () => {
    const base = makePlan(12, 8);
    const prop = generateGhostProposal('Add 2 raised beds of tomatoes', base, cropLibrary, 'outdoor');

    expect(prop.addedGround.length).toBeGreaterThan(0);
    expect(prop.addedPlanting.length).toBe(prop.addedGround.length);
    expect(prop.comparison.deltaYieldKg).toBeGreaterThan(0);
    expect(prop.comparison.candidate.uniqueCrops).toBe(1);
  });

  it('generates a south pollinator border strip avoiding existing structures', () => {
    const base = makePlan(8, 6);
    base.ground['4,22'] = 'shed';
    base.ground['4,23'] = 'shed';

    const prop = generateGhostProposal('Wrap south border with pollinator flowers', base, cropLibrary, 'outdoor');
    expect(prop.addedPlanting.length).toBeGreaterThan(10);
    // Existing shed stays untouched
    expect(prop.nextPlan.ground['4,22']).toBe('shed');
    expect(prop.nextPlan.ground['4,23']).toBe('shed');
  });

  it('computes exact variant comparison deltas between two layouts', () => {
    const a = makePlan(6, 4);
    const tomato = cropLibrary.find((c) => /tomato/i.test(c.name))!;
    const basil = cropLibrary.find((c) => /basil/i.test(c.name))!;
    for (let x = 2; x <= 5; x++) {
      for (let y = 2; y <= 3; y++) a.ground[`${x},${y}`] = 'raised-bed';
    }
    a.planting['2,2'] = tomato.id;
    a.planting['3,2'] = tomato.id;
    a.planting['2,3'] = tomato.id;
    a.planting['3,3'] = tomato.id;

    const b = structuredClone(a);
    b.planting['4,2'] = basil.id;
    b.planting['5,2'] = basil.id;
    b.planting['4,3'] = basil.id;
    b.planting['5,3'] = basil.id;

    const cmp = computeVariantComparison(a, b, cropLibrary);
    expect(cmp.changedPlantCells).toBe(4);
    expect(cmp.changedGroundCells).toBe(0);
    expect(cmp.deltaYieldKg).toBeGreaterThan(0);
    expect(cmp.deltaCompanions).toBeGreaterThanOrEqual(1);
  });
});
