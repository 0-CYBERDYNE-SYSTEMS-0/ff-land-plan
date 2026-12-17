import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import { cropLibrary } from '@/data/crops';
import { computeVariantComparison } from '@/lib/brainstorm';
import { makeEnvironment } from '@/lib/environment-model';
import { createBrainstormOverlay3D } from './brainstormOverlay3d';

const { plan } = makeEnvironment(1, { archetype: 'open-field', widthM: 4, heightM: 2, cellM: 0.25 }, 'field');

it('anchors colored pins and chalk in centered plan coordinates and releases old buffers', () => {
  const scene = new THREE.Scene();
  const overlay = createBrainstormOverlay3D(scene);
  overlay.syncPins([{ id: 'p', xM: 1, yM: 1.5, elevationM: 1, text: '', createdAt: '', color: 'rose' }], plan, 0.2, true);
  const heads = scene.getObjectByName('brainstorm-pins')!.children[1] as THREE.InstancedMesh;
  const matrix = new THREE.Matrix4();
  heads.getMatrixAt(0, matrix);
  expect(new THREE.Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([-1, 1.75, 0.5]);
  const color = new THREE.Color();
  heads.getColorAt(0, color);
  expect(color.getHex()).toBe(0xf43f5e);
  const disposed = vi.spyOn(heads, 'dispose');
  overlay.syncPins([], plan, 0, false);
  expect(disposed).toHaveBeenCalledOnce();
  overlay.syncStrokes([{ id: 's', points: [{ xM: 0, yM: 0 }, { xM: 1, yM: 1 }] }], plan, 1, true);
  const line = scene.getObjectByName('brainstorm-strokes')!.children[0] as THREE.Line;
  expect(line.geometry.attributes.position.getY(1)).toBeCloseTo(1.065);
  overlay.dispose();
  expect(scene.children).toHaveLength(0);
});

it('batches companion, antagonist and spacing rings separately', () => {
  const scene = new THREE.Scene();
  const overlay = createBrainstormOverlay3D(scene);
  const planting = { '0,0': 1, '1,0': 5, '2,0': cropLibrary.find(c => c.slug === 'potato')!.id };
  overlay.syncCompanionAuras({ ...plan, planting }, new Map(cropLibrary.map(c => [c.id, c])), true, 0);
  const rings = scene.getObjectByName('brainstorm-auras')!.children;
  expect(rings).toHaveLength(3);
  expect(rings.every(r => r instanceof THREE.InstancedMesh)).toBe(true);
  overlay.dispose();
});

it('shows ghost additions and only right-side changes, including removals', () => {
  const scene = new THREE.Scene();
  const overlay = createBrainstormOverlay3D(scene);
  const base = { ...plan, planting: { '10,1': 1 } };
  const nextPlan = { ...plan, ground: { '1,1': 'shed', '9,1': 'shed' }, planting: { '0,0': 5 } };
  overlay.syncGhostProposal({
    id: 'g', summary: '', prompt: '', warnings: [], nextPlan,
    addedGround: [{ key: '9,1', slug: 'shed' }], addedPlanting: [{ key: '0,0', cropId: 5 }],
    comparison: computeVariantComparison(base, nextPlan, cropLibrary),
  }, base, 0);
  expect(scene.getObjectByName('brainstorm-ghost')!.children).toHaveLength(2);
  overlay.syncVariantCompare(nextPlan, base, 0, 0.5);
  const wipe = scene.getObjectByName('brainstorm-ab-wipe')!;
  expect(wipe.children[0].position.x).toBe(0);
  expect(wipe.children.slice(1).map(m => (m as THREE.InstancedMesh).count)).toEqual([1, 1]);
  overlay.syncVariantCompare(nextPlan, base, 0, 0.75);
  expect(wipe.children).toHaveLength(1);
  expect(wipe.children[0].position.x).toBe(1);
  overlay.syncVariantCompare(null, base, 0, 0);
  expect(wipe.visible).toBe(false);
  overlay.dispose();
});
