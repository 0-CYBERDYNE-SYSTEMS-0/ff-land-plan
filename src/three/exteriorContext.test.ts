import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { makeEnvironment } from '@/lib/environment-model';
import { createExteriorContext } from './exteriorContext';

const parent = makeEnvironment(1, { archetype: 'open-field', widthM: 12, heightM: 10, cellM: 1 }, 'field');
parent.plan.ground = { '2,2': 'greenhouse', '3,3': 'shed', '8,4': 'barn' };
const child = makeEnvironment(1, {
  archetype: 'greenhouse-glass', widthM: 4, heightM: 2, parentEnvironmentId: parent.id,
  parentAnchor: { xM: 2, yM: 2, widthM: 4, heightM: 2, slug: 'greenhouse', regionKey: 'greenhouse@2,2' },
}, 'glass');

it('leaves a rectangular floor opening and positions only exterior neighbors', () => {
  const scene = new THREE.Scene();
  const context = createExteriorContext(scene);
  context.sync(child, parent);
  const root = scene.getObjectByName('exterior-context')!;
  expect(root.userData.neighborCount).toBe(1);
  expect(root.children).toHaveLength(5);
  const interior = new THREE.Box3(new THREE.Vector3(-1.999, -1, -0.999), new THREE.Vector3(1.999, 10, 0.999));
  for (const mesh of root.children) expect(new THREE.Box3().setFromObject(mesh).intersectsBox(interior)).toBe(false);
  expect(root.children[4].position).toMatchObject({ x: 4.5, z: 1.5 });
  const dispose = vi.spyOn((root.children[0] as THREE.Mesh).geometry, 'dispose');
  context.sync(child, parent);
  expect(root.children).toHaveLength(5);
  context.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});

it('clears context on parent mismatch and sealed interiors', () => {
  const scene = new THREE.Scene();
  const context = createExteriorContext(scene);
  const root = scene.getObjectByName('exterior-context')!;
  context.sync({ ...child, archetype: 'hoophouse' }, parent);
  expect(root.visible).toBe(true);
  context.sync(child, { ...parent, id: 'wrong' });
  expect(root.visible).toBe(false);
  context.sync({ ...child, archetype: 'grow-room' }, parent);
  expect(root.children).toHaveLength(0);
  expect(root.userData.neighborCount).toBe(0);
  context.dispose();
});
