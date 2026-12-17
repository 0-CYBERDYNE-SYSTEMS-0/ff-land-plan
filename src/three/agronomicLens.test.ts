/// <reference types="node" />
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { PlanState } from '@/types';
import { GAUNTLET_WEATHER_PRESETS } from '@/lib/weather/canonical';
import { outdoorCellSurfaceY } from './pbrAssets';
import { computeAgronomicLensField, createAgronomicLensOverlay } from './agronomicLens';

const plan: PlanState = {
  farmId: 1, widthM: 1.5, heightM: 0.5, cellM: 0.25, allowOutsideBeds: false,
  planting: { '0,1': 1 }, updatedAt: '2026-06-01',
  ground: { '1,0': 'raised-bed', '2,0': 'inground-bed', '3,0': 'mulch', '4,0': 'pond', '5,0': 'barn' },
};
const canonical = { ...GAUNTLET_WEATHER_PRESETS['clear-noon'], soilMoistureFrac: 0.4, vpdKPa: 2, snowDepthM: 0.2 };

it('prioritizes simulation readings, modulates bed retention, masks roofs and saturates ponds', () => {
  const field = computeAgronomicLensField('moisture', plan, { canonical });
  expect([field.cols, field.rows, field.rgba.length]).toEqual([6, 2, 48]);
  expect(field.values[1]).toBeLessThan(field.values[0]);
  expect(field.values[2]).toBeGreaterThan(field.values[0]);
  expect(field.values[3]).toBeGreaterThan(field.values[2]);
  expect(field.values[4]).toBe(1);
  expect(field.rgba[5 * 4 + 3]).toBe(0);
  const sim = computeAgronomicLensField('moisture', plan, { canonical,
    viewByCell: new Map([['1,0', { moistureFrac: 0.83 }], ['2,0', { moisture: 0 }]]) });
  expect(sim.values[1]).toBeCloseTo(0.83);
  expect(sim.minVal).toBe(0);
  expect(sim.maxVal).toBe(1);
  expect(sim.rgba.slice(8, 11)).toEqual(new Uint8Array([181, 78, 52]));
});

it('varies VPD by canopy and interior air, and separates lifted beds from frost pockets', () => {
  const field = computeAgronomicLensField('vpd', plan, { canonical });
  expect(field.unit).toBe('kPa');
  expect(field.values[6]).toBeLessThan(field.values[0]);
  const inside = computeAgronomicLensField('vpd', { ...plan, surface: 'greenhouse' }, {
    canonical, interior: { interiorTempC: 20, interiorRhPct: 95, groundSnowAllowed: false },
  });
  expect(inside.maxVal).toBeLessThan(0.2);
  const cold = { canonical: { ...canonical, tempC: 1, dewPointC: 0 } };
  const frost = computeAgronomicLensField('frost', plan, cold);
  expect(frost.values[0]).toBeGreaterThan(frost.values[1]);
  expect(frost.maxVal).toBeLessThanOrEqual(1);
  expect(computeAgronomicLensField('frost', { ...plan, surface: 'greenhouse' }, cold).maxVal).toBe(0);
  expect(computeAgronomicLensField('frost', plan, { canonical }).rgba.every(n => n === 0)).toBe(true);
});

it('deterministically drifts snow in cm outside and suppresses water, roof and interior cells', () => {
  const snow = computeAgronomicLensField('snowpack', plan, { canonical });
  expect(snow).toEqual(computeAgronomicLensField('snowpack', plan, { canonical }));
  expect(snow.unit).toBe('cm');
  expect(snow.maxVal).toBeGreaterThan(snow.minVal);
  expect(snow.minVal).toBeGreaterThan(10);
  for (const i of [4, 5]) expect(snow.rgba[i * 4 + 3]).toBe(0);
  for (const surface of ['greenhouse', 'tent', 'hoophouse', 'warehouse', 'indoor'] as const) {
    const interior = computeAgronomicLensField('snowpack', { ...plan, surface }, { canonical });
    expect(interior.rgba.every(v => !v)).toBe(true);
    expect(interior.maxVal).toBe(0);
  }
});

it('keeps one drape, avoids redundant uploads, tracks in-place changes and releases GPU resources', () => {
  const scene = new THREE.Scene();
  const { mesh, update, dispose } = createAgronomicLensOverlay(scene);
  const local = structuredClone(plan);
  const viewByCell = new Map([['0,0', { moistureFrac: 0.3 }]]);
  const input = { canonical, viewByCell };
  update('off', local, input);
  expect(mesh.visible).toBe(false);
  expect(mesh.material.uniforms.field.value).toBeNull();
  update('moisture', local, input);
  expect(scene.children).toEqual([mesh]);
  expect(mesh.visible).toBe(true);
  expect(mesh.renderOrder).toBe(3);
  expect(mesh.material).toMatchObject({ transparent: true, polygonOffset: true, depthWrite: false });
  const texture: THREE.DataTexture = mesh.material.uniforms.field.value;
  const version = texture.version;
  const geo = mesh.geometry;
  expect(geo.getAttribute('position').getY(13 + 3)).toBeCloseTo(outdoorCellSurfaceY('raised-bed', 0.25) + 0.022);
  update('moisture', local, input);
  expect(texture.version).toBe(version);
  update('off', local, input);
  expect(mesh.visible).toBe(false);
  expect(texture.version).toBe(version);
  viewByCell.get('0,0')!.moistureFrac = 0.85;
  update('moisture', local, input);
  expect(texture.version).toBe(version + 1);
  update('vpd', local, input);
  expect(texture.version).toBe(version + 2);
  update('vpd', local, { canonical: { ...canonical, vpdKPa: 3 } });
  expect(texture.version).toBe(version + 3);
  expect(mesh.geometry).toBe(geo);
  const oldDispose = vi.fn();
  geo.addEventListener('dispose', oldDispose);
  local.ground['0,0'] = 'raised-bed';
  update('vpd', local, input);
  expect(oldDispose).toHaveBeenCalledOnce();
  expect(mesh.geometry).not.toBe(geo);
  const released = vi.fn();
  mesh.geometry.addEventListener('dispose', released);
  mesh.material.addEventListener('dispose', released);
  texture.addEventListener('dispose', released);
  dispose();
  expect(released).toHaveBeenCalledTimes(3);
  expect(scene.children).toHaveLength(0);
});

it('packs masked snow cells as holes while keeping zero readings visible', () => {
  const overlay = createAgronomicLensOverlay(new THREE.Scene());
  overlay.update('snowpack', plan, { canonical });
  const texture: THREE.DataTexture = overlay.mesh.material.uniforms.field.value;
  const pixels = texture.image.data!;
  expect(pixels[3 * 4 + 3]).toBeGreaterThan(0);
  expect(Array.from(pixels.slice(4 * 4, 6 * 4))).toEqual(Array(8).fill(0));
  expect(pixels[10 * 4 + 3]).toBeGreaterThan(0);
  overlay.update('moisture', plan, { canonical: { ...canonical, soilMoistureFrac: 0 } });
  expect(pixels[3] / 255).toBeGreaterThan(0.01);
  expect(pixels[5 * 4 + 3]).toBe(0);
  overlay.dispose();
});

// Node has no WebGL context. Use the project's installed Playwright browser when available.
it.runIf(existsSync(chromium.executablePath()))('compiles the lens and renders constant color up to both sides of a hole', async () => {
  const overlay = createAgronomicLensOverlay(new THREE.Scene());
  const { vertexShader, fragmentShader } = overlay.mesh.material;
  const browser = await chromium.launch({ executablePath: chromium.executablePath(), args: ['--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage();
    await page.route('http://lens.test/**', route => {
      const file = new URL(route.request().url()).pathname;
      if (file === '/') return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
        <script type="module">import * as T from '/three.module.js'; window.THREE = T;</script>` });
      if (file === '/three.module.js' || file === '/three.core.js') {
        return route.fulfill({ contentType: 'text/javascript', path: 'node_modules/three/build' + file });
      }
      return route.abort();
    });
    await page.goto('http://lens.test/');
    const result = await page.evaluate(shaders => {
      const T: typeof THREE = Reflect.get(window, 'THREE');
      const renderer = new T.WebGLRenderer({ alpha: true });
      renderer.setSize(96, 4);
      renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
        throw new Error([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment)].join(' '));
      };
      const field = new T.DataTexture(new Uint8Array([80, 160, 220, 129, 0, 0, 0, 0, 80, 160, 220, 129]), 3, 1);
      field.needsUpdate = true;
      const material = new T.ShaderMaterial({ ...shaders, uniforms: { field: { value: field } } });
      const scene = new T.Scene();
      scene.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
      const camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 2);
      camera.position.z = 1;
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const pixels = new Uint8Array(96 * 4);
      gl.readPixels(0, 2, 96, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return Array.from(pixels);
    }, { vertexShader, fragmentShader });
    const center = result.slice(0, 4);
    expect(center[3]).toBeGreaterThan(0);
    for (let x = 0; x < 96; x++) {
      const pixel = result.slice(x * 4, x * 4 + 4);
      expect(pixel).toEqual(x >= 32 && x < 64 ? [0, 0, 0, 0] : center);
    }
  } finally {
    overlay.dispose();
    await browser.close();
  }
}, 15_000);
