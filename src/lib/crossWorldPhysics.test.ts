import { describe, expect, it } from 'vitest';

import { makeEnvironment } from '@/lib/environment-model';
import { computeCrossWorldCoupling } from '@/lib/crossWorldPhysics';
import type { Environment } from '@/types';

describe('crossWorldPhysics', () => {
  it('computes geometric solar shade onto a child greenhouse from a tall southern barn at winter solstice', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', label: 'Meadow', widthM: 16, heightM: 16 }, 'env:field');
    // Greenhouse in north-center (x: 4..8m, y: 2..5m -> cells 16..31, 8..19)
    for (let x = 16; x < 32; x++) {
      for (let y = 8; y < 20; y++) parent.plan.ground[`${x},${y}`] = 'greenhouse';
    }
    // Tall barn directly south of greenhouse (x: 4..9m, y: 6..9m -> cells 16..35, 24..35)
    for (let x = 16; x < 36; x++) {
      for (let y = 24; y < 36; y++) parent.plan.ground[`${x},${y}`] = 'barn';
    }

    const child: Environment = makeEnvironment(1, {
      archetype: 'greenhouse-glass',
      label: 'South Greenhouse',
      widthM: 4,
      heightM: 3,
      parentEnvironmentId: parent.id,
      parentAnchor: { slug: 'greenhouse', xM: 4, yM: 2, widthM: 4, heightM: 3, regionKey: 'greenhouse@16,8' },
    }, 'env:gh');

    const winterNoon = computeCrossWorldCoupling(child, [parent, child], {
      timeOfDay01: 0.5,
      solstice: 'winter',
    })!;
    const summerNoon = computeCrossWorldCoupling(child, [parent, child], {
      timeOfDay01: 0.5,
      solstice: 'summer',
    })!;

    expect(winterNoon.nestingDepth).toBe(2);
    expect(winterNoon.shadeFactor01).toBeGreaterThan(0.25);
    expect(winterNoon.shadingNeighbors).toContain('Barn');
    expect(winterNoon.effectiveDliFactor).toBeLessThan(summerNoon.effectiveDliFactor);
  });

  it('compounds series thermal resistance across Russian-doll nested enclosures', () => {
    const field = makeEnvironment(1, { archetype: 'open-field', label: 'Field' }, 'e1');
    const tunnel = makeEnvironment(1, { archetype: 'hoophouse', label: 'Tunnel', parentEnvironmentId: 'e1' }, 'e2');
    const coldFrame = makeEnvironment(1, { archetype: 'cold-frame', label: 'Cold Frame', parentEnvironmentId: 'e2' }, 'e3');

    const single = computeCrossWorldCoupling(tunnel, [field, tunnel, coldFrame])!;
    const nested = computeCrossWorldCoupling(coldFrame, [field, tunnel, coldFrame])!;

    expect(nested.nestingDepth).toBe(3);
    expect(nested.ancestryLabels).toEqual(['Field', 'Tunnel', 'Cold Frame']);
    expect(nested.stackedThermalDeltaC).toBeGreaterThan(single.stackedThermalDeltaC);
    expect(nested.effectiveUValueWm2K!).toBeLessThan(single.effectiveUValueWm2K!);
  });

  it('couples parent roof catchment and IBC tote storage to child crop irrigation runway', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', label: 'Meadow', widthM: 12, heightM: 10 }, 'e1');
    // 4×4m barn roof (256 cells) + 1 IBC tote (1000 L) + 1 rain barrel (200 L)
    for (let x = 0; x < 16; x++) {
      for (let y = 0; y < 16; y++) parent.plan.ground[`${x},${y}`] = 'barn';
    }
    parent.plan.ground['20,0'] = 'ibc-tote';
    parent.plan.ground['24,0'] = 'rain-barrel';

    const child = makeEnvironment(1, {
      archetype: 'greenhouse-glass',
      label: 'GH',
      widthM: 4,
      heightM: 4,
      parentEnvironmentId: 'e1',
    }, 'e2');
    for (let x = 0; x < 10; x++) child.plan.planting[`${x},0`] = 1;

    const report = computeCrossWorldCoupling(child, [parent, child], { weeklyRainMm: 25 })!;
    expect(report.roofCatchmentM2).toBeGreaterThanOrEqual(16);
    expect(report.cisternCapacityL).toBe(1200);
    expect(report.weeklyHarvestL).toBeGreaterThan(250);
    expect(report.dailyCropDemandL).toBeGreaterThan(0);
    expect(report.cisternRunwayDays).toBeGreaterThan(10);
  });
});
