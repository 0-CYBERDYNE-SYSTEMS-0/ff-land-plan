import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Engine } from './engine';
import { computeAdaptiveMoveSpeed, createStudioNavigator } from './studioNav';

afterEach(() => vi.unstubAllGlobals());

it('applies sprint after clamping the altitude curve', () => {
  expect(computeAdaptiveMoveSpeed(-1, false)).toBe(1.8);
  expect(computeAdaptiveMoveSpeed(10, false)).toBe(6.5);
  expect(computeAdaptiveMoveSpeed(100, true)).toBe(33.6);
});

it('translates the orbit target with the bounded camera and clears suppressed input', () => {
  const events = new EventTarget();
  vi.stubGlobal('window', events);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 2, 0);
  camera.rotation.y = Math.PI / 2;
  const controls = {
    getTarget: (v: THREE.Vector3) => v.set(-2, 1, 0),
    setLookAt: vi.fn(), update: vi.fn(),
  };
  let suppressed = false;
  const nav = createStudioNavigator({ camera, controls } as unknown as Engine, {
    getBounds: () => ({ minX: -1, maxX: 1, minZ: -1, maxZ: 1 }),
    getFloorY: () => 1, getCeilingM: () => 2.5, isSuppressed: () => suppressed,
  });
  const press = (key: string) => events.dispatchEvent(Object.assign(new Event('keydown'), { key }));
  nav.setEnabled(true);
  press('ArrowUp');
  press('e');
  nav.update(1);
  expect(controls.setLookAt).toHaveBeenCalledWith(-1, 2.5, expect.closeTo(0), -3, 1.5, expect.closeTo(0), false);
  expect(controls.update).toHaveBeenCalledWith(0);
  suppressed = true;
  nav.update(1);
  suppressed = false;
  nav.update(1);
  vi.stubGlobal('document', { activeElement: { tagName: 'INPUT' } });
  press('q');
  nav.update(1);
  nav.dispose();
  expect(nav.active).toBe(false);
  expect(controls.setLookAt).toHaveBeenCalledTimes(1);
});
