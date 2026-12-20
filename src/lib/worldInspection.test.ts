import { Vector3 } from 'three';
import { expect, it } from 'vitest';

import { makeEnvironment } from '@/lib/environment-model';
import { growingTargetKey } from '@/lib/growingTargets';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { extractStructurePortals } from '@/lib/structurePortals';
import {
  computeLeafVpdKPa,
  defaultDeviceConfigForSlug,
  estimateLedPpfdAndDli,
  resolveInspectedTarget,
} from '@/lib/worldInspection';

const hit = { cell: { x: 1, y: 2, key: '1,2' }, elevationM: 0, hitPoint: new Vector3() };

it('accounts for leaf cooling and clamps saturated or invalid VPD', () => {
  expect(computeLeafVpdKPa(25, 50, 0)).toBe(1.58);
  expect(computeLeafVpdKPa(25, 50)).toBe(1.31);
  expect(computeLeafVpdKPa(25, 110)).toBe(0);
  expect(computeLeafVpdKPa(NaN, 50)).toBe(0);
});

it('converts dimmed power to PPFD and daily light integral', () => {
  expect(estimateLedPpfdAndDli(400, 2.5, 2, 50, 12)).toEqual({
    effectiveWatts: 200, ppfdUmol: 250, dliMol: 10.8,
  });
});

it('distinguishes a planted floor patch from a whole raised bed', () => {
  const { plan } = makeEnvironment(1, { archetype: 'open-field' }, 'field');
  plan.planting = { '1,2': 3, '2,2': 4 };
  plan.vesselConfigs = { '1,2': { volumeL: 8 }, 'raised-bed@1,2': { volumeL: 80 } };
  expect(resolveInspectedTarget({ ...hit, kind: 'floor' }, plan, null)).toMatchObject({
    kind: 'patch', cropId: 3, vesselConfig: { volumeL: 8 },
  });
  plan.ground = { '1,2': 'raised-bed', '2,2': 'raised-bed' };
  const structure = extractMovableStructures(plan)[0]!;
  expect(resolveInspectedTarget({ ...hit, kind: 'structure', structure }, plan, null)).toMatchObject({
    kind: 'structure', isVessel: true, plantedCells: 2, vesselConfig: { volumeL: 80 },
  });
});

it('resolves controllable hardware and enterable instances separately', () => {
  const env = makeEnvironment(1, { archetype: 'grow-room' }, 'room');
  env.instances = ['grow-light', 'grow-tent'].map((slug, x) => ({
    id: slug, slug, x, y: 0, widthM: 1, depthM: 1, mount: { kind: 'floor' },
  }));
  const portals = extractStructurePortals(env.plan, env.id, [], env);
  const inspect = (slug: string) => {
    const structure = extractMovableStructures(env.plan, env).find((s) => s.slug === slug)!;
    return resolveInspectedTarget({ ...hit, kind: 'structure', structure }, env.plan, env, portals);
  };
  expect(inspect('grow-light')).toMatchObject({ isDevice: true, instance: env.instances[0], portal: null });
  expect(inspect('grow-tent')).toMatchObject({ isDevice: false, portal: { instanceId: 'grow-tent' } });
});

it('reads the shelf crop and medium independently of the floor', () => {
  const env = makeEnvironment(1, { archetype: 'grow-room' }, 'room');
  const target = { kind: 'growing-level', growingSpaceId: 'rack', levelId: 'top' } as const;
  env.layout!.growingSpaces = [{
    id: 'rack', label: 'Rack', kind: 'rack', x: 0, y: 0, widthM: 1, depthM: 1,
    levels: [{ id: 'top', label: 'Top', elevationM: 1 }], vessel: { medium: 'rockwool' },
  }];
  env.plan.planting['1,2'] = 1;
  env.plan.targets = { [growingTargetKey(target)]: { ...target, planting: { '1,2': 7 } } };
  expect(resolveInspectedTarget({
    ...hit, kind: 'growing-level', target, elevationM: 1, spaceLabel: 'Rack', levelLabel: 'Top',
  }, env.plan, env)).toMatchObject({ kind: 'level', elevationM: 1, cropId: 7, vesselConfig: { medium: 'rockwool' } });
});

it('resolves aquaculture equipment instances as controllable devices with default configs', () => {
  const aquaSlugs = ['shrimp-raceway', 'drum-filter', 'air-blower', 'paddlewheel-aerator'] as const;
  const env = makeEnvironment(1, { archetype: 'shrimp-ras' }, 'shrimp-hall');
  env.instances = aquaSlugs.map((slug, idx) => ({
    id: `inst-${slug}`,
    slug,
    x: idx * 2,
    y: 0,
    widthM: 1.5,
    depthM: 1.0,
    mount: { kind: 'floor' },
  }));
  const structures = extractMovableStructures(env.plan, env);
  for (const slug of aquaSlugs) {
    const structure = structures.find((s) => s.slug === slug)!;
    const target = resolveInspectedTarget({ ...hit, kind: 'structure', structure }, env.plan, env);
    expect(target, `${slug} target`).toMatchObject({
      kind: 'structure',
      isDevice: true,
      instance: { slug },
    });
    const defaults = defaultDeviceConfigForSlug(slug, env.setpoints);
    expect(defaults, `${slug} defaultDeviceConfigForSlug`).toBeTypeOf('object');
    expect(defaults).not.toBeNull();
  }
});
