/// <reference types="node" />
import { existsSync } from 'node:fs';
import { chromium } from '@playwright/test';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { PlanState } from '@/types';
import { GAUNTLET_WEATHER_PRESETS } from '@/lib/weather/canonical';
import { outdoorCellSurfaceY } from './pbrAssets';
import { computeAgronomicLensField, createAgronomicLensOverlay } from './agronomicLens';
import { createTerrainElevationField } from './terrainField';
import type { StormSimResult } from '@/lib/geo/landTypes';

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

it('computes slope, flow, wetness and ponding lenses with roof and enclosed masking', () => {
  const terrain = {
    key: 't1',
    width: 6,
    height: 2,
    hydrology: {
      slopeDeg: new Float32Array([0, 5, 15, 30, 10, 20, 2, 8, 18, 35, 12, 25]),
      flowAreaM2: new Float32Array([1, 2, 10, 100, 50, 200, 1, 5, 25, 150, 60, 250]),
      twiPct: new Float32Array([0, 0.25, 0.5, 0.75, 1, 0.9, 0.1, 0.3, 0.6, 0.8, 0.95, 0.4]),
      pondingDepthM: new Float32Array([0, 0.005, 0.02, 0.15, 0.4, 0.6, 0, 0.01, 0.2, 0.5, 0.3, 0.8]),
      relElev01: new Float32Array([1, 0.8, 0.5, 0.2, 0, 0.4, 0.9, 0.7, 0.4, 0.1, 0.05, 0.3]),
      maxFlowAreaM2: 250,
    },
  };

  // Slope: unit 'deg', green at 0, red at 30+, roof (index 5) masked.
  const slope = computeAgronomicLensField('slope', plan, { canonical, terrain });
  expect(slope.unit).toBe('deg');
  expect(slope.values[0]).toBeCloseTo(0);
  expect(slope.values[3]).toBeCloseTo(30);
  expect(slope.rgba[5 * 4 + 3]).toBe(0);
  expect(slope.rgba[0 * 4 + 1]).toBeGreaterThan(slope.rgba[0 * 4]); // green > red at 0°
  expect(slope.rgba[3 * 4]).toBeGreaterThan(slope.rgba[3 * 4 + 1]); // red > green at 30°+

  // Flow: unit 'log10(m²)', ridge cell (flowAreaM2=1) transparent, channel (100) painted, roof masked.
  const flow = computeAgronomicLensField('flow', plan, { canonical, terrain });
  expect(flow.unit).toBe('log10(m²)');
  expect(flow.values[0]).toBeCloseTo(0);
  expect(flow.values[3]).toBeCloseTo(2);
  expect(flow.rgba[0 * 4 + 3]).toBe(0);
  expect(flow.rgba[3 * 4 + 3]).toBeGreaterThan(0);
  expect(flow.rgba[5 * 4 + 3]).toBe(0);

  // Wetness: unit 'percentile', [0, 1], roof masked.
  const wetness = computeAgronomicLensField('wetness', plan, { canonical, terrain });
  expect(wetness.unit).toBe('percentile');
  expect(wetness.minVal).toBeGreaterThanOrEqual(0);
  expect(wetness.maxVal).toBeLessThanOrEqual(1);
  expect(wetness.values[4]).toBeCloseTo(1);
  expect(wetness.rgba[5 * 4 + 3]).toBe(0);

  // Ponding: unit 'm', < 0.01 m transparent, >= 0.01 m painted, roof masked.
  const ponding = computeAgronomicLensField('ponding', plan, { canonical, terrain });
  expect(ponding.unit).toBe('m');
  expect(ponding.rgba[0 * 4 + 3]).toBe(0);
  expect(ponding.rgba[1 * 4 + 3]).toBe(0);
  expect(ponding.rgba[2 * 4 + 3]).toBeGreaterThan(0);
  expect(ponding.rgba[4 * 4 + 3]).toBeGreaterThan(0);
  expect(ponding.rgba[5 * 4 + 3]).toBe(0);

  // All 4 terrain lenses return zero alpha & zero maxVal on enclosed surfaces and without terrain.
  for (const mode of ['slope', 'flow', 'wetness', 'ponding'] as const) {
    const missing = computeAgronomicLensField(mode, plan, { canonical, terrain: null });
    expect(missing.maxVal).toBe(0);
    expect(missing.rgba.every(v => v === 0)).toBe(true);
    for (const surface of ['greenhouse', 'tent', 'hoophouse', 'warehouse', 'indoor'] as const) {
      const enclosed = computeAgronomicLensField(mode, { ...plan, surface }, { canonical, terrain });
      expect(enclosed.maxVal).toBe(0);
      expect(enclosed.rgba.every(v => v === 0)).toBe(true);
    }
  }
});

it('uses terrain cold-air pooling for frost while preserving terrain-absent output', () => {
  const cold = { ...canonical, tempC: 1, dewPointC: 0 };
  const baseFrost = computeAgronomicLensField('frost', plan, { canonical: cold });
  const nullFrost = computeAgronomicLensField('frost', plan, { canonical: cold, terrain: null });
  expect(Array.from(nullFrost.values)).toEqual(Array.from(baseFrost.values));
  expect(Array.from(nullFrost.rgba)).toEqual(Array.from(baseFrost.rgba));

  // Flat bare-ground plan so elevation/surface lift does not confound rim vs bowl bottom.
  const flatPlan: PlanState = {
    farmId: 1, widthM: 1, heightM: 0.25, cellM: 0.25, allowOutsideBeds: false,
    ground: {}, planting: {}, updatedAt: '2026-06-01',
  };
  const terrain = {
    key: 'bowl',
    width: 4,
    height: 1,
    hydrology: {
      slopeDeg: new Float32Array([5, 5, 5, 5]),
      flowAreaM2: new Float32Array([1, 20, 10, 1]),
      twiPct: new Float32Array([0.05, 0.95, 0.5, 0.05]),
      pondingDepthM: new Float32Array([0, 0.25, 0, 0]),
      relElev01: new Float32Array([1.0, 0.0, 0.5, 1.0]),
      maxFlowAreaM2: 20,
    },
  };

  const frost = computeAgronomicLensField('frost', flatPlan, { canonical: cold, terrain });
  // Bowl bottom (index 1) ranks strictly higher than rim (index 0 and index 3).
  expect(frost.values[1]).toBeGreaterThan(frost.values[0]);
  expect(frost.values[1]).toBeGreaterThan(frost.values[3]);
  // Above 4°C remains strictly zero.
  expect(computeAgronomicLensField('frost', flatPlan, { canonical, terrain }).maxVal).toBe(0);
  // Enclosed surface suppresses outdoor terrain pooling & attenuates frost.
  expect(computeAgronomicLensField('frost', { ...flatPlan, surface: 'greenhouse' }, { canonical: cold, terrain }).maxVal).toBe(0);
});

it('tracks terrain.key in overlay update signature without redundant uploads', () => {
  const scene = new THREE.Scene();
  const overlay = createAgronomicLensOverlay(scene);
  const makeTerrain = (key: string, slopeVal: number) => ({
    key,
    width: 2,
    height: 2,
    hydrology: {
      slopeDeg: new Float32Array(4).fill(slopeVal),
      flowAreaM2: new Float32Array([1, 4, 8, 16]),
      twiPct: new Float32Array([0.1, 0.4, 0.7, 1]),
      pondingDepthM: new Float32Array([0, 0.05, 0.1, 0.2]),
      relElev01: new Float32Array([1, 0.6, 0.3, 0]),
      maxFlowAreaM2: 16,
    },
  });

  const t1 = makeTerrain('farm4:v1', 5);
  overlay.update('slope', plan, { canonical, terrain: t1 });
  const texture: THREE.DataTexture = overlay.mesh.material.uniforms.field.value;
  const v1 = texture.version;
  overlay.update('slope', plan, { canonical, terrain: t1 });
  expect(texture.version).toBe(v1);
  overlay.update('slope', plan, { canonical, terrain: makeTerrain('farm4:v2', 20) });
  expect(texture.version).toBe(v1 + 1);
  overlay.dispose();
});

it('displaces lens drape by terrainField and rebuilds geometry when terrainField.key changes', () => {
  const scene = new THREE.Scene();
  const overlay = createAgronomicLensOverlay(scene);
  const f1 = createTerrainElevationField({
    heights: new Float32Array([10, 14, 12, 16]),
    width: 2,
    height: 2,
    widthM: plan.widthM,
    heightM: plan.heightM,
    key: 'slope-a',
  });
  const f2 = createTerrainElevationField({
    heights: new Float32Array([10, 18, 14, 22]),
    width: 2,
    height: 2,
    widthM: plan.widthM,
    heightM: plan.heightM,
    key: 'slope-b',
  });

  overlay.update('moisture', plan, { canonical, terrainField: f1 });
  const geo1 = overlay.mesh.geometry;
  const pos1 = geo1.getAttribute('position');
  let maxY1 = -Infinity;
  for (let i = 0; i < pos1.count; i++) maxY1 = Math.max(maxY1, pos1.getY(i));
  expect(maxY1).toBeGreaterThan(3.0);

  overlay.update('moisture', plan, { canonical, terrainField: f2 });
  expect(overlay.mesh.geometry).not.toBe(geo1);
  overlay.dispose();
});

it('computes earthwork diff, storm-ponding, and storm-runoff lenses with proper masking', () => {
  const barePlan: PlanState = { ...plan, ground: { '5,0': 'barn' } };
  const earthworkDeltaM = new Float32Array([
    -0.5, -0.01, 0.0, 0.02, 0.45, 0.8,
    -0.25, 0.0, 0.15, 0.6, -0.4, 0.0,
  ]);
  const diff = computeAgronomicLensField('diff', barePlan, {
    canonical,
    earthworkDeltaM,
    earthworkWidth: 6,
    earthworkHeight: 2,
  });
  expect(diff.unit).toBe('m');
  expect(diff.rgba[0 * 4 + 2]).toBeGreaterThan(diff.rgba[0 * 4]); // cool blue cut
  expect(diff.rgba[1 * 4 + 3]).toBe(0); // transparent near 0
  expect(diff.rgba[2 * 4 + 3]).toBe(0);
  expect(diff.rgba[4 * 4]).toBeGreaterThan(diff.rgba[4 * 4 + 2]); // warm terracotta fill
  expect(diff.rgba[5 * 4 + 3]).toBe(0); // roof masked

  const storm: StormSimResult = {
    input: { preset: 'heavy-storm', label: '3" Heavy Storm', totalDepthMm: 76, durationHours: 3, antecedentWetness01: 0.4 },
    width: 6,
    height: 2,
    runoffMm: new Float32Array(12).fill(20),
    infiltrationMm: new Float32Array(12).fill(10),
    pondedWaterM: new Float32Array([0, 0.005, 0.12, 0.45, 0.3, 0.5, 0, 0.08, 0.2, 0.4, 0, 0]),
    saturation01: new Float32Array(12).fill(0.5),
    routedFlowM3: new Float32Array([0, 0.02, 0.8, 2.5, 4.0, 5.0, 0, 0.4, 1.5, 3.0, 0.1, 0]),
    totalInputM3: 50,
    infiltratedM3: 20,
    pondedCaptureM3: 15,
    outletOutflowM3: 15,
    peakDischargeLps: 2.1,
    maxPondedDepthM: 0.5,
    maxRunoffMm: 20,
    massBalanceErrorPct: 0.1,
    soilSummary: 'Loam',
    uncertaintyNote: 'Screening',
  };

  const pond = computeAgronomicLensField('storm-ponding', barePlan, { canonical, storm });
  expect(pond.unit).toBe('m');
  expect(pond.rgba[0 * 4 + 3]).toBe(0);
  expect(pond.rgba[1 * 4 + 3]).toBe(0);
  expect(pond.rgba[2 * 4 + 3]).toBeGreaterThan(0);
  expect(pond.rgba[5 * 4 + 3]).toBe(0);

  const runoff = computeAgronomicLensField('storm-runoff', barePlan, { canonical, storm });
  expect(runoff.unit).toBe('norm');
  expect(runoff.rgba[0 * 4 + 3]).toBe(0);
  expect(runoff.rgba[4 * 4 + 3]).toBeGreaterThan(0);
  expect(runoff.rgba[5 * 4 + 3]).toBe(0);
});
