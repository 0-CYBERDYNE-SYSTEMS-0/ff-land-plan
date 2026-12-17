import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { GrowingSpace } from '@/types';
import { makeEnvironment } from '@/lib/environment-model';
import { computeRackInspectorFrame, createRackInspectorOverlay } from './rackInspector';

const { plan } = makeEnvironment(1, { archetype: 'warehouse-vertical', widthM: 8, heightM: 6 }, 'wh');
const rack: GrowingSpace = {
  id: 'r', kind: 'rack', label: 'Rack', x: 2, y: 0, widthM: 4, depthM: 1,
  levels: [{ id: 'a', label: 'A', elevationM: 0.4 }, { id: 'b', label: 'B', elevationM: 1.6 }],
};

it('looks straight at the tier midpoint from the clearest available side', () => {
  const { position, target } = computeRackInspectorFrame(rack, plan);
  expect(target.toArray()).toEqual([0, 1, -2.5]);
  expect(position.x).toBe(0);
  expect(position.y).toBe(1);
  expect(position.z).toBeGreaterThan(-2);
  expect(position.z).toBeLessThan(3);
  const east = computeRackInspectorFrame({ ...rack, x: 0, y: 2, widthM: 1 }, plan);
  expect(east.position.x).toBeGreaterThan(east.target.x);
  expect(east.position.z).toBe(east.target.z);
});

it('highlights the active deck, draws four guides and disposes shared geometry once', () => {
  const scene = new THREE.Scene();
  const overlay = createRackInspectorOverlay(scene);
  overlay.sync(rack, 'b', plan, 0.1);
  const root = scene.getObjectByName('rack-inspector')!;
  expect(root.children).toHaveLength(6);
  const deck = root.children[1] as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  expect(deck.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(1.7);
  expect(deck.material.color.getHex()).toBe(0x10b981);
  expect(deck.children[0]).toBeInstanceOf(THREE.LineSegments);
  const dispose = vi.spyOn(deck.geometry, 'dispose');
  overlay.sync(null, null, plan, 0);
  expect(root.visible).toBe(false);
  overlay.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});
