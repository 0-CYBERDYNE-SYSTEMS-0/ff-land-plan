import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { makeEnvironment } from '@/lib/environment-model';
import { extractStructurePortals } from '@/lib/structurePortals';
import type { Engine } from './engine';
import { updateShellCutaway } from './shells/common';
import {
  createPortalDiveController, createPortalHighlightCage, createXRayPortalOutlines, raycastStructurePortals,
} from './portalTransition';

const { plan } = makeEnvironment(1, { archetype: 'grow-room', widthM: 4, heightM: 4, cellM: 1 }, 'test');
const [portal] = extractStructurePortals({ ...plan, ground: { '1,1': 'cold-frame' } });
afterEach(() => vi.unstubAllGlobals());

it('returns the nearest portal even just above a thin roof', () => {
  const ray = new THREE.Ray(new THREE.Vector3(-0.5, 0.78, 4), new THREE.Vector3(0, 0, -1));
  const far = { ...portal, worldCenterZ: -2 };
  const hit = raycastStructurePortals(ray, [far, portal], 0.1);
  expect(hit?.portal).toBe(portal);
  expect(hit?.distance).toBe(4);
  expect(hit?.hitPoint.z).toBe(0);
  expect(raycastStructurePortals(ray, [portal], 0)).toBeNull();
});

it('reuses hover resources, hides stale outlines and disposes geometry', () => {
  const scene = new THREE.Scene();
  const hover = createPortalHighlightCage(scene);
  const xray = createXRayPortalOutlines(scene);
  hover.setTarget(portal, 0);
  const frame = scene.children[0].children[0] as THREE.LineSegments;
  const dispose = vi.spyOn(frame.geometry, 'dispose');
  hover.setTarget(null, 0);
  expect(scene.children[0].visible).toBe(false);
  hover.setTarget(portal, 1);
  expect(scene.children[0].children[0]).toBe(frame);
  xray.sync([portal, portal], true, 0);
  xray.sync([portal], true, 0);
  expect(scene.children[1].children.filter(c => c.visible)).toHaveLength(2);
  xray.sync([portal], false, 0);
  expect(scene.children[1].visible).toBe(false);
  hover.dispose();
  xray.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(scene.children).toHaveLength(0);
});

it('approaches from the south, completes once, cancels and respects reduced motion', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(5, 6, 7);
  const controls = { minDistance: 1, getTarget: vi.fn(), setLookAt: vi.fn(), update: vi.fn() };
  const dive = createPortalDiveController({ camera, controls } as unknown as Engine);
  const done = vi.fn();
  dive.diveToPortal(portal, 0, done);
  dive.update(0.21);
  expect(dive.active).toBe(true);
  expect(done).not.toHaveBeenCalled();
  dive.update(0.21);
  dive.update(1);
  expect(controls.setLookAt.mock.lastCall?.[2]).toBeGreaterThan(0);
  expect(done).toHaveBeenCalledOnce();
  dive.diveToPortal(portal, 0, done);
  dive.cancel();
  dive.update(1);
  expect(done).toHaveBeenCalledOnce();
  vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) });
  dive.diveToPortal(portal, 0, done);
  expect(done).toHaveBeenCalledTimes(2);
  expect(dive.active).toBe(false);
});

it('opens only the roof inside and restores default visibility', () => {
  const root = new THREE.Group();
  const cut = {
    halfW: 2, halfD: 2, heightM: 3, roof: new THREE.Group(),
    wallNorth: new THREE.Group(), wallSouth: new THREE.Group(),
    wallEast: new THREE.Group(), wallWest: new THREE.Group(),
  };
  root.userData.cutaway = cut;
  const eye = new THREE.Vector3(0, 1, 0);
  updateShellCutaway(root, eye, { forceRoofOpen: true });
  expect(cut.roof.visible).toBe(false);
  expect([cut.wallNorth, cut.wallSouth, cut.wallEast, cut.wallWest].every(w => w.visible)).toBe(true);
  updateShellCutaway(root, eye);
  expect(cut.roof.visible).toBe(true);
});
