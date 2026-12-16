import { expect, it } from 'vitest';
import * as THREE from 'three';
import { makeEnvironment } from '@/lib/environment-model';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { pickSpatialTarget } from './spatialEditor';

const env = makeEnvironment(1, {
  archetype: 'warehouse-vertical', widthM: 4, heightM: 4, cellM: 0.25,
  layout: {
    access: [], reservations: [],
    growingSpaces: [{
      id: 'rack', kind: 'rack', label: 'Rack', x: 1, y: 1, widthM: 1, depthM: 1,
      levels: [
        { id: 'low', label: 'Low', elevationM: 0.5 },
        { id: 'high', label: 'High', elevationM: 1.5 },
      ],
    }],
  },
}, 'test');
const plan = { ...env.plan, ground: { '5,5': 'shed' } };
const structures = extractMovableStructures(plan);
const floor = { kind: 'floor' } as const;
const down = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));

it('picks the nearest deck before a taller building, including the base offset', () => {
  const hit = pickSpatialTarget(down(-0.6, -0.6), plan, env, structures, floor, 0.1);
  expect(hit).toMatchObject({
    kind: 'growing-level', target: { growingSpaceId: 'rack', levelId: 'high' },
    spaceLabel: 'Rack', levelLabel: 'High', cell: { key: '5,5' },
  });
  expect(hit?.hitPoint.y).toBeCloseTo(1.6);
});

it('selects the nearest structure and honors both bypass flags', () => {
  const ray = down(-0.6, -0.6);
  const lifted = { ...structures[0], elevationM: 1 };
  expect(pickSpatialTarget(ray, plan, null, [...structures, lifted], floor, 0))
    .toMatchObject({ kind: 'structure', elevationM: 1 });
  for (const opts of [{ skipStructures: true }, { preferFloor: true }]) {
    expect(pickSpatialTarget(ray, plan, null, structures, floor, 0, opts)?.kind).toBe('floor');
  }
});

it('uses active elevation outside the rack and rejects off-plan hits', () => {
  const target = { kind: 'growing-level', growingSpaceId: 'rack', levelId: 'low' } as const;
  expect(pickSpatialTarget(down(2, 2), plan, env, [], target, 0.25))
    .toMatchObject({ kind: 'floor', cell: { key: '15,15' }, hitPoint: { y: 0.75 } });
  expect(pickSpatialTarget(down(2.1, 0), plan, env, [], floor, 0)).toBeNull();
});

it('prefers a nearer foreground structure over a distant rack deck on an oblique ray', () => {
  // Foreground shed sits at x=0..0.5 m (world -2..-1.5), rack is further east at x=1..2 m (world -1..0).
  const fgPlan = { ...env.plan, ground: { '0,5': 'shed', '1,5': 'shed' } };
  const fgStructures = extractMovableStructures(fgPlan);
  const oblique = new THREE.Ray(
    new THREE.Vector3(-3, 2.2, -0.6),
    new THREE.Vector3(2.4, -0.7, 0).normalize(),
  );
  const hit = pickSpatialTarget(oblique, fgPlan, env, fgStructures, floor, 0);
  expect(hit?.kind).toBe('structure');
});
