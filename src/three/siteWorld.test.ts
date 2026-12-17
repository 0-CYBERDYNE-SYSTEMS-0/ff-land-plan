import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { makeEnvironment } from '@/lib/environment-model';
import type { ArchetypeId } from '@/types';
import { buildSiteCampusScene, computeSiteCampusLayout, raycastSiteCampus } from './siteWorld';

const field = makeEnvironment(1, { archetype: 'open-field', widthM: 6, heightM: 4 }, 'field');
const hall = makeEnvironment(1, { archetype: 'warehouse-vertical', widthM: 4, heightM: 8 }, 'hall');
hall.plan.planting = { '1,1': 1 };

it('centers overlapping worlds with a walkway and avoids duplicating nested portals', () => {
  const child = { ...hall, parentEnvironmentId: field.id, id: 'nested' };
  const layout = computeSiteCampusLayout([field, hall, child]);
  expect(layout).toEqual(computeSiteCampusLayout([field, hall]));
  expect(layout.campusWidthM).toBe(12.5);
  expect(layout.campusDepthM).toBe(8);
  expect(layout.items[0].worldCenterX).toBe(-3.25);
  expect(layout.items[1]).toMatchObject({ worldCenterX: 4.25, plantedCount: 1 });
  expect(computeSiteCampusLayout([child]).items).toHaveLength(1);
  expect(computeSiteCampusLayout([])).toEqual({ items: [], campusWidthM: 0, campusDepthM: 0 });
});

it('retains separated coordinates and picks the nearest hit independent of order', () => {
  const { items } = computeSiteCampusLayout([field, { ...hall, x: 1, y: 10 }]);
  expect(items[1].worldCenterZ - items[0].worldCenterZ).toBe(12);
  const ray = new THREE.Ray(new THREE.Vector3(0, 0.2, 20), new THREE.Vector3(0, 0, -1));
  expect(raycastSiteCampus(ray, items)).toBe(items[1]);
  ray.origin.x = 20;
  expect(raycastSiteCampus(ray, items)).toBeNull();
});

it('builds all archetypes, toggles both cages independently and disposes the campus', () => {
  const kinds: ArchetypeId[] = ['open-field', 'garden-beds', 'greenhouse-glass', 'hoophouse',
    'cold-frame', 'grow-tent', 'grow-room', 'warehouse-vertical', 'container-farm'];
  const scene = new THREE.Scene();
  const campus = buildSiteCampusScene(kinds.map(archetype =>
    makeEnvironment(1, { archetype }, archetype)), scene);
  for (const id of kinds) {
    const model = scene.getObjectByName(id)!;
    expect(new THREE.Box3().setFromObject(model).isEmpty()).toBe(false);
  }
  const root = scene.getObjectByName('site-campus')!;
  const cages = root.children.filter(c => c instanceof THREE.LineSegments);
  const dispose = vi.spyOn(cages[0].geometry, 'dispose');
  campus.setHovered('grow-room');
  campus.setSelected('hoophouse');
  expect(cages.filter(c => c.visible)).toHaveLength(2);
  campus.setHovered(null);
  expect(cages.filter(c => c.visible)).toHaveLength(1);
  campus.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});
