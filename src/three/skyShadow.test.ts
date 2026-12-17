import { describe, expect, it } from 'vitest';
import { Scene, Vector3 } from 'three';
import { createSky } from './sky';

function fixture() {
  const scene = new Scene();
  const sky = createSky(scene);
  const light = sky.sunLight;
  const shadow = light.shadow;
  const cam = shadow.camera;
  function sync(eye: Vector3, target: Vector3, width = 40, height = 24) {
    sky.syncShadowToCamera(eye, target, width, height, false);
    scene.updateMatrixWorld();
    shadow.updateMatrices(light);
  }
  return { sky, light, shadow, cam, sync };
}

describe('camera-focused sun shadows', () => {
  it('holds the projected texture still under sub-texel motion and steps by whole texels', () => {
    const { sky, shadow, cam, sync } = fixture();
    sky.state.sunDirection.set(0.4, 0.8, 0.3).normalize();
    const eye = new Vector3(8, 6, 7);
    const target = new Vector3();
    sync(eye, target);
    const texel = 2 * cam.right / shadow.mapSize.x;
    const right = new Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
    const uv = () => new Vector3(1, 0, 2).applyMatrix4(shadow.matrix);
    const initial = uv();
    for (const step of [0.2, 0.8, 1.2]) {
      target.copy(right).multiplyScalar(step * texel);
      sync(eye.clone().add(target), target);
      expect((initial.x - uv().x) * shadow.mapSize.x).toBeCloseTo(Math.round(step), 8);
      expect(uv().y).toBeCloseTo(initial.y, 10);
    }
    sky.dispose();
  });

  it('tightens Farm 4 to the same local footprint as Farm 1 and brackets caster heights', () => {
    const { sky, shadow, cam, sync } = fixture();
    const origin = new Vector3();
    const far = new Vector3(30, 20, 30);
    sync(far, origin, 18, 12);
    const smallPlot = cam.right;
    sync(far, origin);
    expect(cam.right).toBeGreaterThan(smallPlot * 2);
    const close = new Vector3(7, 5, 5);
    sync(close, origin);
    expect(cam.right).toBe(6.5);
    sync(close, origin, 18, 12);
    expect(cam.right).toBe(6.5);
    expect(cam.far - cam.near).toBeGreaterThanOrEqual(24);
    expect(cam.far - cam.near).toBeLessThanOrEqual(42);
    for (const y of [-2, 14]) {
      const depth = -new Vector3(0, y, 0).applyMatrix4(cam.matrixWorldInverse).z;
      expect(depth).toBeGreaterThan(cam.near);
      expect(depth).toBeLessThan(cam.far);
    }
    expect(shadow.bias).toBe(0);
    expect(shadow.normalBias).toBeCloseTo(0.006, 6);
    expect(shadow.radius).toBe(1.6);
    sky.dispose();
  });

  it.each([[0, 1, 0], [1, 0, 0]])('keeps finite matrices at sun direction %i,%i,%i', (x, y, z) => {
    const { sky, light, shadow, sync } = fixture();
    sky.state.sunDirection.set(x, y, z);
    sync(new Vector3(54, 6, 20), new Vector3(50, 0, 17));
    expect(shadow.matrix.elements.every(Number.isFinite)).toBe(true);
    expect(shadow.matrix.determinant()).not.toBe(0);
    expect(light.position.clone().sub(light.target.position).normalize()).toEqual(sky.state.sunDirection);
    sky.dispose();
  });
});
