import { expect, it } from 'vitest';
import * as THREE from 'three';
import { makeEnvironment } from '@/lib/environment-model';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { createStudioGizmo, hitTestGizmoHandle } from './studioGizmo';

const { plan } = makeEnvironment(1, { archetype: 'grow-room', widthM: 2, heightM: 2, cellM: 1 }, 'test');
const [structure] = extractMovableStructures({ ...plan, ground: { '0,0': 'shed' } });
const ray = (x: number, z: number) => new THREE.Ray(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0));

it('prioritizes each resize grip over move and respects fixed dimensions', () => {
  expect(hitTestGizmoHandle(ray(-0.5, -1), structure, 0)).toBe('n');
  expect(hitTestGizmoHandle(ray(-0.5, 0), structure, 0)).toBe('s');
  expect(hitTestGizmoHandle(ray(0, -0.5), structure, 0)).toBe('e');
  expect(hitTestGizmoHandle(ray(-1, -0.5), structure, 0)).toBe('w');
  expect(hitTestGizmoHandle(ray(-0.5, -0.5), structure, 0)).toBe('move');
  expect(hitTestGizmoHandle(ray(0, -0.5), { ...structure, resizable: false }, 0)).toBe('move');
  expect(hitTestGizmoHandle(ray(1, 1), structure, 0)).toBeNull();
});

it('shows and clears selection and preview independently', () => {
  const scene = new THREE.Scene();
  const gizmo = createStudioGizmo(scene);
  const visible = () => scene.children[0].children.filter(child => child.visible).length;
  gizmo.setSelected(structure, 0, 'warning');
  expect(visible()).toBe(5);
  gizmo.setDragPreview(structure, 0, false);
  gizmo.setSelected(null, 0);
  expect(visible()).toBe(1);
  gizmo.setDragPreview(null, 0);
  expect(visible()).toBe(0);
  gizmo.dispose();
  expect(scene.children).toHaveLength(0);
});
