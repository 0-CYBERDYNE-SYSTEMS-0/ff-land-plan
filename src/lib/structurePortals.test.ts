import { describe, expect, it } from 'vitest';

import { makeEnvironment, normalizeEnvironment } from '@/lib/environment-model';
import {
  buildEnvironmentTree, buildPortalAnchor, canNestInEnvironment, environmentNestingDepth,
  buildPortalEnvironmentInput,
  extractStructurePortals,
  findLinkedPortalEnvironment,
  resolveEnvironmentAncestry,
} from '@/lib/structurePortals';
import type { Environment, PlanState } from '@/types';

function makePlan(ground: Record<string, string>, widthM = 12, heightM = 8, cellM = 0.25): PlanState {
  return {
    farmId: 1,
    widthM,
    heightM,
    cellM,
    allowOutsideBeds: true,
    planting: {},
    ground,
    updatedAt: '2026-12-15T00:00:00Z',
  };
}

describe('structurePortals', () => {
  it('extracts deterministic contiguous enterable structures with 1:1 proportionate footprints', () => {
    const ground: Record<string, string> = {
      '0,0': 'raised-bed', // non-enterable
      '1,0': 'raised-bed',
    };
    // 10×16 cells @ 0.25 m = 2.5 m × 4.0 m greenhouse
    for (let x = 4; x < 14; x++) {
      for (let y = 4; y < 20; y++) {
        ground[`${x},${y}`] = 'greenhouse';
      }
    }
    // Separate 8×12 cells @ 0.25 m = 2.0 m × 3.0 m shed
    for (let x = 20; x < 28; x++) {
      for (let y = 2; y < 14; y++) {
        ground[`${x},${y}`] = 'shed';
      }
    }

    const portals = extractStructurePortals(makePlan(ground));
    expect(portals).toHaveLength(2);

    const gh = portals.find((p) => p.slug === 'greenhouse')!;
    expect(gh.archetype).toBe('greenhouse-glass');
    expect(gh.widthM).toBe(2.5);
    expect(gh.heightM).toBe(4);
    expect(gh.xM).toBe(1);
    expect(gh.yM).toBe(1);
    expect(gh.regionKey).toBe('greenhouse@4,4');
    expect(gh.worldCenterX).toBeCloseTo(1 + 1.25 - 6, 5);
    expect(gh.worldCenterZ).toBeCloseTo(1 + 2 - 4, 5);

    const shed = portals.find((p) => p.slug === 'shed')!;
    expect(shed.archetype).toBe('grow-room');
    expect(shed.widthM).toBe(2);
    expect(shed.heightM).toBe(3);
  });

  it('re-binds an existing child environment by regionKey or overlapping anchor after resize/move', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', widthM: 12, heightM: 8 }, 'env:parent');
    const ground: Record<string, string> = {};
    for (let x = 4; x < 16; x++) {
      for (let y = 4; y < 20; y++) ground[`${x},${y}`] = 'greenhouse';
    }
    const plan = makePlan(ground);
    const initial = extractStructurePortals(plan, parent.id, [parent])[0]!;
    const input = buildPortalEnvironmentInput(parent, initial);
    const child: Environment = {
      ...makeEnvironment(1, input, 'env:child-gh'),
      plan: {
        ...makeEnvironment(1, input, 'env:child-gh').plan,
        planting: { '1,1': 1, '1,2': 1, '2,1': 2 },
      },
    };

    // Exact match
    const linked = extractStructurePortals(plan, parent.id, [parent, child])[0]!;
    expect(linked.linkedEnvironmentId).toBe('env:child-gh');
    expect(linked.linkedPlantedCount).toBe(3);

    // Shifted slightly by +1 cell (new regionKey, still overlaps old anchor)
    const shiftedGround: Record<string, string> = {};
    for (let x = 5; x < 17; x++) {
      for (let y = 4; y < 20; y++) shiftedGround[`${x},${y}`] = 'greenhouse';
    }
    const shifted = extractStructurePortals(makePlan(shiftedGround), parent.id, [parent, child])[0]!;
    expect(shifted.regionKey).toBe('greenhouse@5,4');
    expect(findLinkedPortalEnvironment(parent.id, shifted, [parent, child])?.id).toBe('env:child-gh');
  });

  it('builds proportionate CreateEnvironmentInput with a safe 0.5 m floor for tiny footprints', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', widthM: 10, heightM: 10 }, 'env:parent');
    const tiny = extractStructurePortals(makePlan({ '2,2': 'cold-frame' }, 10, 10), parent.id, [parent])[0]!;
    const input = buildPortalEnvironmentInput(parent, tiny);
    expect(input.archetype).toBe('cold-frame');
    expect(input.widthM).toBe(0.5);
    expect(input.heightM).toBe(0.5);
    expect(input.parentEnvironmentId).toBe('env:parent');
    expect(input.parentAnchor?.regionKey).toBe('cold-frame@2,2');
  });

  it('resolves nested ancestry breadcrumbs and breaks cycles safely', () => {
    const field = makeEnvironment(1, { archetype: 'open-field', label: 'Meadow' }, 'e1');
    const shed = makeEnvironment(1, { archetype: 'grow-room', label: 'Shed', parentEnvironmentId: 'e1' }, 'e2');
    const tent = makeEnvironment(1, { archetype: 'grow-tent', label: 'Tent', parentEnvironmentId: 'e2' }, 'e3');

    const chain = resolveEnvironmentAncestry(tent, [field, shed, tent]);
    expect(chain.map((e) => e.id)).toEqual(['e1', 'e2', 'e3']);

    // Cycle safety check
    const cycA = makeEnvironment(1, { archetype: 'open-field', parentEnvironmentId: 'c2' }, 'c1');
    const cycB = makeEnvironment(1, { archetype: 'grow-room', parentEnvironmentId: 'c1' }, 'c2');
    const cycChain = resolveEnvironmentAncestry(cycB, [cycA, cycB]);
    expect(cycChain).toHaveLength(2);
  });

  it('preserves parentEnvironmentId and parentAnchor through makeEnvironment and normalizeEnvironment', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', widthM: 12, heightM: 8 }, 'env:1');
    const ground: Record<string, string> = {};
    for (let x = 0; x < 12; x++) {
      for (let y = 0; y < 16; y++) ground[`${x},${y}`] = 'polytunnel';
    }
    const candidate = extractStructurePortals(makePlan(ground), parent.id, [parent])[0]!;
    const created = makeEnvironment(1, buildPortalEnvironmentInput(parent, candidate), 'env:2');
    const normalized = normalizeEnvironment(created, true);

    expect(normalized.parentEnvironmentId).toBe('env:1');
    expect(normalized.parentAnchor).toEqual({
      slug: 'polytunnel',
      xM: 0,
      yM: 0,
      widthM: 3,
      heightM: 4,
      regionKey: 'polytunnel@0,0',
    });
    expect(normalized.widthM).toBe(3);
    expect(normalized.heightM).toBe(4);
  });

  it('extracts container-farm as a proportionate enterable portal into a container-farm interior', () => {
    const parent = makeEnvironment(1, { archetype: 'open-field', widthM: 16, heightM: 12 }, 'env:field');
    const ground: Record<string, string> = {};
    for (let x = 2; x < 18; x++) {
      for (let y = 2; y < 12; y++) ground[`${x},${y}`] = 'container-farm';
    }
    const portals = extractStructurePortals(makePlan(ground, 16, 12), parent.id, [parent]);
    expect(portals).toHaveLength(1);
    const input = buildPortalEnvironmentInput(parent, portals[0]!);
    expect(input.archetype).toBe('container-farm');
    expect(input.widthM).toBe(4);
    expect(input.heightM).toBe(2.5);
    expect(input.parentEnvironmentId).toBe('env:field');
  });
});

it('links instance portals by stable ID, region or overlapping footprint', () => {
  const parent = makeEnvironment(1, { archetype: 'warehouse-vertical' }, 'hall');
  parent.instances = ['container-farm', 'grow-light'].map((slug) => ({
    id: slug, slug, x: 1, y: 2, widthM: 6, depthM: 2, mount: { kind: 'floor' },
  }));
  expect(extractStructurePortals(parent.plan, parent.id)).toEqual([]);
  const portals = extractStructurePortals(parent.plan, parent.id, [], parent);
  expect(portals).toHaveLength(1);
  const portal = portals[0]!;
  const anchor = buildPortalAnchor(portal);
  expect(anchor).toMatchObject({
    sourceKind: 'instance', instanceId: 'container-farm', regionKey: 'instance:container-farm',
    xM: 1, yM: 2, widthM: 6, heightM: 2,
  });
  const child = makeEnvironment(1, buildPortalEnvironmentInput(parent, portal), 'box');
  const moved = { ...child, parentAnchor: { ...anchor, regionKey: 'old', xM: 20 } };
  const region = { ...child, id: 'region', parentAnchor: { ...anchor, instanceId: undefined, xM: 20 } };
  const overlap = { ...child, id: 'overlap', parentAnchor: { ...anchor, instanceId: undefined, regionKey: 'old' } };
  for (const children of [[overlap], [overlap, region], [overlap, region, moved]]) {
    expect(extractStructurePortals(parent.plan, parent.id, children, parent)[0]?.linkedEnvironmentId)
      .toBe(children.at(-1)!.id);
  }
});

it('counts nesting from one, limits new children and reports readiness', () => {
  const envs = ['a', 'b', 'c', 'd'].map((id, i, ids) =>
    makeEnvironment(1, { archetype: 'grow-room', parentEnvironmentId: ids[i - 1] }, id));
  expect(envs.map((env) => environmentNestingDepth(env, envs))).toEqual([1, 2, 3, 4]);
  expect(envs.map((env) => canNestInEnvironment(env, envs))).toEqual([true, true, true, false]);
  envs[0]!.plan.planting['0,0'] = 1;
  envs[0]!.widthM = -1;
  const [root] = buildEnvironmentTree([...envs].reverse());
  expect(root).toMatchObject({ depth: 1, plantedCount: 1, equipmentCount: 0 });
  expect(root!.alerts.map((a) => a.severity)).toEqual(['error', 'warning', 'warning']);
  expect(root!.children[0]!.children[0]!.children[0]!.depth).toBe(4);
  envs[0]!.parentEnvironmentId = 'b';
  expect(buildEnvironmentTree(envs)).toEqual(buildEnvironmentTree([...envs].reverse()));
  expect(buildEnvironmentTree(envs)[0]!.children[0]!.environment.id).toBe('b');
});
