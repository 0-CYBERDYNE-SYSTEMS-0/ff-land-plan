import { describe, expect, it } from 'vitest';

import { makeEnvironment } from '@/lib/environment-model';
import { growingTargetKey } from '@/lib/growingTargets';
import {
  updateEquipmentInstanceConfigInEnv, updateVesselConfigInPlan, updateGrowingSpaceVesselInEnv,
  deleteGroundRegionInPlan,
  extractMovableStructures,
  moveGroundRegionInPlan,
  moveOrResizeEquipmentInstance,
  resizeGroundRegionInPlan,
  rotateGroundRegionInPlan,
} from '@/lib/spatialMutations';
import type { Environment, PlanState } from '@/types';

function makePlan(
  ground: Record<string, string>,
  planting: Record<string, number> = {},
  widthM = 10,
  heightM = 8,
): PlanState {
  return {
    farmId: 1,
    widthM,
    heightM,
    cellM: 0.25,
    allowOutsideBeds: false,
    planting,
    ground,
    updatedAt: '2026-12-15T00:00:00Z',
  };
}

describe('spatialMutations', () => {
  it('moves a planted raised bed region and carries crops + plantedAt dates cleanly', () => {
    const plan = makePlan(
      { '2,2': 'raised-bed', '3,2': 'raised-bed', '2,3': 'raised-bed', '3,3': 'raised-bed' },
      { '2,2': 10, '3,3': 11 },
    );
    plan.plantedAt = { '2,2': '2026-04-01', '3,3': '2026-04-02' };

    const moved = moveGroundRegionInPlan(plan, ['2,2', '3,2', '2,3', '3,3'], 4, 2);
    expect(moved.changed).toBe(true);
    expect(moved.appliedDx).toBe(4);
    expect(moved.appliedDy).toBe(2);
    expect(moved.plan.ground['2,2']).toBeUndefined();
    expect(moved.plan.ground['6,4']).toBe('raised-bed');
    expect(moved.plan.planting['6,4']).toBe(10);
    expect(moved.plan.planting['7,5']).toBe(11);
    expect(moved.plan.plantedAt?.['6,4']).toBe('2026-04-01');
  });

  it('clamps movement inside plan bounds without losing cells', () => {
    const plan = makePlan({ '0,0': 'shed', '1,0': 'shed' }, {}, 2, 2); // 8×8 cells
    const moved = moveGroundRegionInPlan(plan, ['0,0', '1,0'], 50, -10);
    expect(moved.appliedDx).toBe(6);
    expect(moved.appliedDy).toBe(0);
    expect(moved.newCells).toEqual(['6,0', '7,0']);
  });

  it('parametrically resizes a greenhouse footprint and updates meters', () => {
    const ground: Record<string, string> = {};
    for (let x = 2; x <= 5; x++) {
      for (let z = 2; z <= 5; z++) ground[`${x},${z}`] = 'greenhouse';
    }
    const plan = makePlan(ground, { '3,3': 1, '5,5': 2 });
    const res = resizeGroundRegionInPlan(
      plan,
      'greenhouse',
      { minCx: 2, minCz: 2, maxCx: 5, maxCz: 5 },
      { minCx: 2, minCz: 2, maxCx: 9, maxCz: 5 },
    );
    expect(res.changed).toBe(true);
    expect(res.widthM).toBe(2);
    expect(res.heightM).toBe(1);
    expect(res.plan.ground['9,5']).toBe('greenhouse');
    expect(res.plan.planting['3,3']).toBe(1);
    expect(res.plan.planting['5,5']).toBe(2);

    // Shrink removes cells outside new bounds
    const shrunk = resizeGroundRegionInPlan(
      res.plan,
      'greenhouse',
      res.bounds,
      { minCx: 2, minCz: 2, maxCx: 4, maxCz: 4 },
    );
    expect(shrunk.plan.ground['5,5']).toBeUndefined();
    expect(shrunk.plan.planting['5,5']).toBeUndefined();
    expect(shrunk.plan.planting['3,3']).toBe(1);

    // Growing into a foreign structure rejects without silently overwriting it
    const withNeighbor = structuredClone(shrunk.plan);
    withNeighbor.ground['5,2'] = 'shed';
    const blocked = resizeGroundRegionInPlan(
      withNeighbor,
      'greenhouse',
      shrunk.bounds,
      { minCx: 2, minCz: 2, maxCx: 6, maxCz: 4 },
    );
    expect(blocked.changed).toBe(false);
    expect(blocked.blockedCells).toBe(1);
    expect(blocked.plan.ground['5,2']).toBe('shed');
  });

  it('rotates a rectangular bed 90 degrees around its center with crops intact', () => {
    const plan = makePlan(
      { '4,4': 'raised-bed', '5,4': 'raised-bed', '6,4': 'raised-bed', '7,4': 'raised-bed' },
      { '4,4': 5 },
    );
    const rot = rotateGroundRegionInPlan(plan, ['4,4', '5,4', '6,4', '7,4']);
    expect(rot.changed).toBe(true);
    expect(rot.bounds.maxCx - rot.bounds.minCx + 1).toBe(1);
    expect(rot.bounds.maxCz - rot.bounds.minCz + 1).toBe(4);
    expect(Object.values(rot.plan.planting)).toEqual([5]);
  });

  it('deletes a structure region and prunes crops when allowOutsideBeds is false', () => {
    const plan = makePlan({ '2,2': 'raised-bed' }, { '2,2': 3 });
    const next = deleteGroundRegionInPlan(plan, ['2,2']);
    expect(next.ground['2,2']).toBeUndefined();
    expect(next.planting['2,2']).toBeUndefined();
  });

  it('moves an equipment rack instance together with its GrowingSpace, tier light, and level crops, returning live audit issues', () => {
    const base = makeEnvironment(1, { archetype: 'warehouse-vertical', widthM: 8, heightM: 6 }, 'env:wh');
    const spaceId = 'space-rack-1';
    const levelId = 'level-1';
    const targetKey = growingTargetKey({ kind: 'growing-level', growingSpaceId: spaceId, levelId });
    const env: Environment = {
      ...base,
      layout: {
        usableHeightM: 3.2,
        access: [{ id: 'a1', edge: 'south', offsetM: 3, widthM: 1.5 }],
        reservations: [{ id: 'aisle-1', kind: 'aisle', x: 0, y: 2.5, widthM: 8, depthM: 1 }],
        growingSpaces: [
          {
            id: spaceId,
            label: 'Rack 1',
            kind: 'rack',
            x: 1,
            y: 0.5,
            widthM: 2,
            depthM: 1,
            levels: [{ id: levelId, label: 'Level 1', elevationM: 0.2 }],
          },
        ],
      },
      instances: [
        { id: 'inst-rack', slug: 'plant-rack', x: 1, y: 0.5, widthM: 2, depthM: 1, mount: { kind: 'floor' } },
        {
          id: 'inst-light',
          slug: 'grow-light',
          x: 1,
          y: 0.5,
          widthM: 2,
          depthM: 0.5,
          mount: { kind: 'growing-level', growingSpaceId: spaceId, levelId },
        },
      ],
      plan: {
        ...base.plan,
        targets: {
          [targetKey]: {
            growingSpaceId: spaceId,
            levelId,
            planting: { '4,2': 7 },
          },
        },
      },
    };

    const movables = extractMovableStructures(env.plan, env);
    expect(movables.some((m) => m.instanceId === 'inst-rack')).toBe(true);

    // Move rack +1 m east (+4 cells): still clear of aisle
    const movedOk = moveOrResizeEquipmentInstance(env, 'inst-rack', { x: 2, y: 0.5, widthM: 2, depthM: 1 });
    expect(movedOk.changed).toBe(true);
    expect(movedOk.environment.instances?.find((i) => i.id === 'inst-rack')?.x).toBe(2);
    expect(movedOk.environment.instances?.find((i) => i.id === 'inst-light')?.x).toBe(2);
    expect(movedOk.environment.layout?.growingSpaces[0]?.x).toBe(2);
    expect(movedOk.environment.plan.targets?.[targetKey]?.planting['8,2']).toBe(7);

    // Move rack into reserved aisle (y = 2.5): audit reports collision immediately!
    const movedBad = moveOrResizeEquipmentInstance(env, 'inst-rack', { x: 2, y: 2.5, widthM: 2, depthM: 1 });
    expect(movedBad.issues.some((iss) => iss.code.includes('reservation') || iss.code.includes('collision') || iss.severity === 'error')).toBe(true);
  });
});

it('keeps equipment, space and plan overrides sparse without mutating inputs', () => {
  const env = makeEnvironment(1, { archetype: 'warehouse-vertical' }, 'hall');
  env.instances = [{ id: 'box', slug: 'container-farm', x: 0, y: 0, widthM: 6, depthM: 2, mount: { kind: 'floor' } }];
  env.layout!.growingSpaces = [{ id: 's', label: 'Bench', kind: 'bench', x: 0, y: 0, widthM: 1, depthM: 1, levels: [] }];
  expect(extractMovableStructures(env.plan, env)[0]?.enterable).toBe(true);
  const configured = updateEquipmentInstanceConfigInEnv(env, 'box', { dayTempC: 0, label: '' });
  expect(configured.instances![0]!.config).toStrictEqual({ dayTempC: 0 });
  expect(updateEquipmentInstanceConfigInEnv(configured, 'box', { dayTempC: undefined })).toStrictEqual(env);
  const planted = updateGrowingSpaceVesselInEnv(env, 's', { volumeL: 8 });
  expect(planted.layout!.growingSpaces[0]!.vessel).toEqual({ volumeL: 8 });
  expect(updateGrowingSpaceVesselInEnv(planted, 's', { volumeL: undefined })).toStrictEqual(env);
  const plan = updateVesselConfigInPlan(env.plan, '0,0', { volumeL: 5, drybackPct: 0 });
  const partial = updateVesselConfigInPlan(plan, '0,0', { volumeL: undefined });
  expect(partial.vesselConfigs).toStrictEqual({ '0,0': { drybackPct: 0 } });
  expect(updateVesselConfigInPlan(partial, '0,0', { drybackPct: undefined })).toStrictEqual(env.plan);
  expect(plan.vesselConfigs!['0,0']!.volumeL).toBe(5);
  expect(env.instances[0]).not.toHaveProperty('config');
  expect(env.layout!.growingSpaces[0]).not.toHaveProperty('vessel');
});
