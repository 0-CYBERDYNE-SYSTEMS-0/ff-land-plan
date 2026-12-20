import * as THREE from 'three';
import type { PlanState } from '@/types';
import { planCols, planRows } from '@/lib/plan';
import { sampleGridBilinear } from '@/lib/geo/hydrology';
import type { StormSimResult } from '@/lib/geo/landTypes';
import { clamp01, vaporPressureDeficitKPa, type CanonicalWeatherState } from '@/lib/weather/canonical';
import { partitionEnclosureWeather, type EnclosureInteriorWeather } from '@/lib/weather/enclosure';
import { outdoorCellSurfaceY, outdoorGradeY } from './pbrAssets';
import { waterSurfaceLayout } from './water';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from './terrainField';

export type TerrainLensMode = 'slope' | 'flow' | 'wetness' | 'ponding';
export type AgronomicLensMode =
  | 'off'
  | 'moisture'
  | 'vpd'
  | 'frost'
  | 'snowpack'
  | TerrainLensMode
  | 'diff'
  | 'storm-ponding'
  | 'storm-runoff';
type ActiveMode = Exclude<AgronomicLensMode, 'off'>;

export interface TerrainLensData {
  key?: string;
  fetchedAt?: string;
  width: number;
  height: number;
  hydrology: {
    slopeDeg: Float32Array;
    flowAreaM2: Float32Array;
    twiPct: Float32Array;
    pondingDepthM: Float32Array;
    relElev01: Float32Array;
    maxFlowAreaM2: number;
  };
}

export interface AgronomicLensInput {
  canonical: CanonicalWeatherState;
  interior?: Pick<EnclosureInteriorWeather, 'interiorTempC' | 'interiorRhPct' | 'groundSnowAllowed'>;
  viewByCell?: ReadonlyMap<string, { moistureFrac?: number; moisture?: number | null }>;
  terrain?: TerrainLensData | null;
  terrainField?: TerrainElevationField;
  earthworkDeltaM?: Float32Array | null;
  earthworkWidth?: number;
  earthworkHeight?: number;
  storm?: StormSimResult | null;
}

export function isTerrainLensMode(mode: AgronomicLensMode): mode is TerrainLensMode {
  return mode === 'slope' || mode === 'flow' || mode === 'wetness' || mode === 'ponding';
}

const roofs = new Set(['greenhouse', 'polytunnel', 'hoophouse', 'cold-frame', 'shed', 'barn', 'chicken-coop', 'grow-tent']);
const ramps: Record<ActiveMode, [number, number][]> = {
  moisture: [[0, 0xb54e34], [0.3, 0xf2ae42], [0.6, 0x12b47a], [1, 0x1946bc]],
  vpd: [[0.4, 0x59d8ed], [0.8, 0x10b981], [1.2, 0x10b981], [1.8, 0xf6ae32], [2.5, 0xc91d48]],
  frost: [[0, 0xc5f5ff], [0.5, 0x56a7ff], [1, 0x6337cb]],
  snowpack: [[0, 0x23498b], [8, 0x55bfe4], [30, 0xf1fcff]],
  slope: [[0, 0x16a34a], [5, 0x84cc16], [15, 0xf59e0b], [30, 0xdc2626]],
  flow: [[0, 0x67e8f9], [1.2, 0x06b6d4], [2.2, 0x2563eb], [3.5, 0x1e3a8a]],
  wetness: [[0, 0xd6c39b], [0.35, 0x8ecae6], [0.7, 0x14b8a6], [1, 0x1d4ed8]],
  ponding: [[0.01, 0xbae6fd], [0.15, 0x38bdf8], [0.35, 0x2563eb], [0.5, 0x3730a3]],
  diff: [[-1.0, 0x1d4ed8], [-0.03, 0x60a5fa], [0.0, 0xe5e7eb], [0.03, 0xe09b72], [1.0, 0xb45309]],
  'storm-ponding': [[0.01, 0xbae6fd], [0.12, 0x38bdf8], [0.3, 0x2563eb], [0.5, 0x1e3a8a]],
  'storm-runoff': [[0, 0xfde68a], [0.25, 0xf59e0b], [0.6, 0xec4899], [1, 0x9d174d]],
};

function paint(buffer: Uint8Array, offset: number, mode: ActiveMode, value: number) {
  const ramp = ramps[mode];
  let i = 1;
  while (i < ramp.length - 1 && value > ramp[i][0]) i++;
  const [lo, a] = ramp[i - 1];
  const [hi, b] = ramp[i];
  const t = clamp01((value - lo) / (hi - lo));
  for (let channel = 0; channel < 3; channel++) {
    const shift = 16 - channel * 8;
    buffer[offset + channel] = Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  }
  buffer[offset + 3] = 180;
}

export function computeAgronomicLensField(mode: ActiveMode, plan: PlanState, input: AgronomicLensInput) {
  const cols = planCols(plan), rows = planRows(plan);
  const values = new Float32Array(cols * rows);
  const rgba = new Uint8Array(values.length * 4);
  const { canonical: c, viewByCell, terrain, earthworkDeltaM, storm } = input;
  const interior = input.interior ?? partitionEnclosureWeather(c, plan.surface ?? 'outdoor').interior;
  const enclosed = (plan.surface ?? 'outdoor') !== 'outdoor' || !interior.groundSnowAllowed;
  const isTerrainMode = isTerrainLensMode(mode);
  const temp = enclosed ? interior.interiorTempC : c.tempC;
  const vpd = enclosed ? vaporPressureDeficitKPa(temp, interior.interiorRhPct) : c.vpdKPa;
  const flowThreshold = terrain ? Math.max(1, terrain.hydrology.maxFlowAreaM2 * 0.02) : 1;

  // Resolve grid dimensions for optional earthwork diff / storm modes
  let diffW = input.earthworkWidth ?? 0;
  let diffH = input.earthworkHeight ?? 0;
  if (mode === 'diff' && earthworkDeltaM && (diffW <= 0 || diffH <= 0)) {
    if (terrain && earthworkDeltaM.length === terrain.width * terrain.height) {
      diffW = terrain.width;
      diffH = terrain.height;
    } else if (storm && earthworkDeltaM.length === storm.width * storm.height) {
      diffW = storm.width;
      diffH = storm.height;
    } else if (earthworkDeltaM.length === cols * rows) {
      diffW = cols;
      diffH = rows;
    } else {
      const sq = Math.round(Math.sqrt(earthworkDeltaM.length));
      if (sq * sq === earthworkDeltaM.length) {
        diffW = sq;
        diffH = sq;
      }
    }
  }
  let maxRoutedFlow = 0;
  if (mode === 'storm-runoff' && storm) {
    for (let k = 0; k < storm.routedFlowM3.length; k++) {
      const f = storm.routedFlowM3[k]!;
      if (Number.isFinite(f) && f > maxRoutedFlow) maxRoutedFlow = f;
    }
  }
  const runoffNormDenom = Math.max(0.01, maxRoutedFlow);

  let minVal = Infinity, maxVal = -Infinity;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const key = `${x},${y}`;
      const slug = plan.ground[key];
      const pond = slug === 'pond';
      if (
        roofs.has(slug) ||
        (mode === 'snowpack' && (pond || enclosed)) ||
        (isTerrainMode && (enclosed || !terrain)) ||
        (mode === 'diff' && (enclosed || !earthworkDeltaM || diffW <= 0 || diffH <= 0)) ||
        ((mode === 'storm-ponding' || mode === 'storm-runoff') && (enclosed || !storm))
      ) continue;
      const i = y * cols + x;
      const wx = (x + 0.5) * plan.cellM - plan.widthM / 2;
      const wz = (y + 0.5) * plan.cellM - plan.heightM / 2;
      const drift = Math.sin(wx * 1.9 + wz * 0.7) * Math.cos(wz * 1.4 - wx * 0.5);
      const u = (x + 0.5) / cols;
      const v = (y + 0.5) / rows;
      let value: number;
      let shouldPaint = false;
      if (mode === 'moisture') {
        const cell = viewByCell?.get(key);
        const retention = slug === 'raised-bed' ? -0.06 : slug === 'inground-bed' ? 0.05
          : slug === 'mulch' || slug === 'path-woodchip' ? 0.09 : 0;
        value = pond ? 1 : clamp01(cell?.moistureFrac ?? cell?.moisture ?? (c.soilMoistureFrac + retention));
        shouldPaint = true;
      } else if (mode === 'vpd') {
        const shade = plan.planting[key] !== undefined ? 0.12 : 0;
        value = Math.max(0, vpd * (1 - shade + drift * (enclosed ? 0.025 : 0.06)));
        shouldPaint = true;
      } else if (mode === 'frost') {
        const lift = outdoorCellSurfaceY(slug, plan.cellM) - outdoorGradeY(plan.cellM);
        const cooling = Math.min(1.1, Math.max(0, c.tempC - c.dewPointC) * 0.12);
        let localFactor = 0.5 + drift * 0.35;
        if (terrain && !enclosed) {
          const relElev = sampleGridBilinear(terrain.hydrology.relElev01, terrain.width, terrain.height, u, v);
          const twiPct = sampleGridBilinear(terrain.hydrology.twiPct, terrain.width, terrain.height, u, v);
          const ponding = sampleGridBilinear(terrain.hydrology.pondingDepthM, terrain.width, terrain.height, u, v);
          if (Number.isFinite(relElev) && Number.isFinite(twiPct)) {
            const pool01 = clamp01(
              (1 - relElev) * 0.65 + twiPct * 0.35 + (Number.isFinite(ponding) && ponding > 0.02 ? 0.15 : 0),
            );
            localFactor = 0.15 + pool01 * 0.7;
          }
        }
        const pocket = (localFactor + cooling - lift * 5) * (enclosed ? 0.2 : 1);
        value = temp > 4 ? 0 : clamp01((4 - temp + pocket) / 5);
        shouldPaint = value > 0;
      } else if (mode === 'snowpack') {
        value = Math.max(0, c.snowDepthM * 100 * (1 + drift * 0.26));
        shouldPaint = value > 0;
      } else if (mode === 'slope') {
        const slopeDeg = sampleGridBilinear(terrain!.hydrology.slopeDeg, terrain!.width, terrain!.height, u, v);
        if (!Number.isFinite(slopeDeg)) continue;
        value = Math.max(0, slopeDeg);
        shouldPaint = true;
      } else if (mode === 'flow') {
        const flowAreaM2 = sampleGridBilinear(terrain!.hydrology.flowAreaM2, terrain!.width, terrain!.height, u, v);
        if (!Number.isFinite(flowAreaM2)) continue;
        value = Math.log10(Math.max(1, flowAreaM2));
        shouldPaint = flowAreaM2 > flowThreshold;
      } else if (mode === 'wetness') {
        const twiPct = sampleGridBilinear(terrain!.hydrology.twiPct, terrain!.width, terrain!.height, u, v);
        if (!Number.isFinite(twiPct)) continue;
        value = clamp01(twiPct);
        shouldPaint = true;
      } else if (mode === 'diff') {
        const delta = sampleGridBilinear(earthworkDeltaM!, diffW, diffH, u, v);
        if (!Number.isFinite(delta)) continue;
        value = delta;
        shouldPaint = Math.abs(delta) > 0.03;
      } else if (mode === 'storm-ponding') {
        const depth = sampleGridBilinear(storm!.pondedWaterM, storm!.width, storm!.height, u, v);
        if (!Number.isFinite(depth)) continue;
        value = Math.max(0, depth);
        shouldPaint = value > 0.01;
      } else if (mode === 'storm-runoff') {
        const flow = sampleGridBilinear(storm!.routedFlowM3, storm!.width, storm!.height, u, v);
        if (!Number.isFinite(flow)) continue;
        value = clamp01(Math.max(0, flow) / runoffNormDenom);
        shouldPaint = flow > runoffNormDenom * 0.04;
      } else {
        const pondingDepthM = sampleGridBilinear(terrain!.hydrology.pondingDepthM, terrain!.width, terrain!.height, u, v);
        if (!Number.isFinite(pondingDepthM)) continue;
        value = Math.max(0, pondingDepthM);
        shouldPaint = value >= 0.01;
      }
      values[i] = value;
      minVal = Math.min(minVal, value);
      maxVal = Math.max(maxVal, value);
      if (shouldPaint) paint(rgba, i * 4, mode, value);
    }
  }
  const unit = mode === 'vpd' ? 'kPa'
    : mode === 'snowpack' ? 'cm'
    : mode === 'slope' ? 'deg'
    : mode === 'flow' ? 'log10(m²)'
    : mode === 'wetness' ? 'percentile'
    : mode === 'ponding' || mode === 'diff' || mode === 'storm-ponding' ? 'm'
    : mode === 'storm-runoff' ? 'norm'
    : 'fraction';
  return { cols, rows, values, rgba, minVal: minVal === Infinity ? 0 : minVal, maxVal: maxVal === -Infinity ? 0 : maxVal, unit };
}

function drape(plan: PlanState, cols: number, rows: number, terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD) {
  const geo = new THREE.PlaneGeometry(plan.widthM, plan.heightM, cols * 2, rows * 2).rotateX(-Math.PI / 2);
  const position = geo.getAttribute('position');
  const pondY = waterSurfaceLayout(plan.cellM).baseY;
  const outdoor = (plan.surface ?? 'outdoor') === 'outdoor';
  const isSloped = outdoor && terrainField.isSloped;
  // Cell centres sit on their own surface. Shared edges meet the higher adjacent bed.
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const slug = plan.ground[`${x},${y}`];
      const h = 0.022 + (!outdoor ? 0 : slug === 'pond' ? pondY : outdoorCellSurfaceY(slug, plan.cellM));
      for (let dy = 0; dy <= 2; dy++) {
        for (let dx = 0; dx <= 2; dx++) {
          const i = (2 * y + dy) * (2 * cols + 1) + 2 * x + dx;
          position.setY(i, Math.max(position.getY(i), h));
        }
      }
    }
  }
  if (isSloped) {
    for (let i = 0; i < position.count; i++) {
      position.setY(i, position.getY(i) + terrainField.offsetAt(position.getX(i), position.getZ(i)));
    }
    geo.computeVertexNormals();
  }
  return geo;
}

export function createAgronomicLensOverlay(scene: THREE.Scene) {
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    uniforms: { field: { value: null as THREE.DataTexture | null } },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = vec2(uv.x, 1.0 - uv.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D field;
      varying vec2 vUv;
      void main() {
        ivec2 size = textureSize(field, 0);
        vec2 pos = vUv * vec2(size) - 0.5;
        ivec2 base = ivec2(floor(pos));
        vec2 f = fract(pos);
        vec4 a = texelFetch(field, clamp(base, ivec2(0), size - 1), 0);
        vec4 b = texelFetch(field, clamp(base + ivec2(1, 0), ivec2(0), size - 1), 0);
        vec4 c = texelFetch(field, clamp(base + ivec2(0, 1), ivec2(0), size - 1), 0);
        vec4 d = texelFetch(field, clamp(base + ivec2(1), ivec2(0), size - 1), 0);
        vec4 valid = step(vec4(0.01), vec4(a.a, b.a, c.a, d.a));
        vec4 weights = vec4(1.0 - f.x, f.x, 1.0 - f.x, f.x)
                     * vec4(1.0 - f.y, 1.0 - f.y, f.y, f.y) * valid;
        float total = dot(weights, vec4(1.0));
        vec4 sampleField = (a * weights.x + b * weights.y + c * weights.z + d * weights.w) / max(total, 0.01);
        float level = (sampleField.a * 255.0 - 3.0) / 252.0 * 10.0;
        float edge = abs(fract(level + 0.5) - 0.5);
        // Evaluate derivatives before discard, suppressing isolines across any hole.
        float width = fwidth(level) * valid.x * valid.y * valid.z * valid.w;
        int nearest = (f.x >= 0.5 ? 1 : 0) + (f.y >= 0.5 ? 2 : 0);
        if (valid[nearest] == 0.0 || total < 0.01) discard;
        float contour = smoothstep(0.001, 0.015, width) * (1.0 - smoothstep(0.0, max(width, 0.001), edge));
        gl_FragColor = vec4(mix(sampleField.rgb, vec3(1.0), contour * 0.65), 0.7);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.BufferGeometry(), material);
  mesh.name = 'agronomic-lens';
  mesh.visible = false;
  mesh.renderOrder = 3;
  scene.add(mesh);
  let groundKey = '', fieldKey = '';
  let texture: THREE.DataTexture | null = null;
  function update(mode: AgronomicLensMode, plan: PlanState, input: AgronomicLensInput) {
    mesh.visible = mode !== 'off';
    if (mode === 'off') return;
    const cols = planCols(plan), rows = planRows(plan);
    const terrainField = input.terrainField ?? FLAT_TERRAIN_FIELD;
    const ground = JSON.stringify([plan.widthM, plan.heightM, plan.cellM, plan.surface, plan.ground, terrainField.key]);
    if (ground !== groundKey) {
      mesh.geometry.dispose();
      mesh.geometry = drape(plan, cols, rows, terrainField);
      groundKey = ground;
      fieldKey = '';
    }
    const c = input.canonical;
    const terrainKey = input.terrain?.key ?? input.terrain?.fetchedAt ?? '';
    const diffKey = mode === 'diff' && input.earthworkDeltaM
      ? [input.earthworkDeltaM.length, input.earthworkDeltaM[0] ?? 0, input.earthworkDeltaM[input.earthworkDeltaM.length - 1] ?? 0]
      : '';
    const stormKey = (mode === 'storm-ponding' || mode === 'storm-runoff') && input.storm
      ? [input.storm.input.preset, input.storm.maxPondedDepthM, input.storm.outletOutflowM3]
      : '';
    const signature = JSON.stringify([mode, c.tempC, c.dewPointC, c.rhPct, c.vpdKPa, c.soilMoistureFrac,
      c.snowDepthM, input.interior, terrainKey, diffKey, stormKey, mode === 'vpd' && plan.planting,
      mode === 'moisture' && input.viewByCell && Array.from(input.viewByCell, ([key, v]) => [key, v.moistureFrac ?? v.moisture])]);
    if (signature === fieldKey) return;
    fieldKey = signature;
    const { rgba, values } = computeAgronomicLensField(mode, plan, input);
    // Alpha zero masks holes. Codes 3..255 keep even zero-valued cells above the shader’s 0.01 cutoff.
    const scale = mode === 'vpd' ? 3
      : mode === 'snowpack' ? 30
      : mode === 'slope' ? 35
      : mode === 'flow' ? Math.max(2, Math.log10(Math.max(1, input.terrain?.hydrology.maxFlowAreaM2 ?? 1)))
      : mode === 'ponding' || mode === 'storm-ponding' ? 0.5
      : 1;
    for (let i = 0; i < values.length; i++) {
      if (rgba[i * 4 + 3]) {
        const mag = mode === 'diff' ? Math.abs(values[i]!) : values[i]!;
        rgba[i * 4 + 3] = 3 + Math.round(252 * clamp01(mag / scale));
      }
    }
    if (!texture || texture.image.width !== cols || texture.image.height !== rows) {
      texture?.dispose();
      texture = new THREE.DataTexture(rgba, cols, rows);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.magFilter = texture.minFilter = THREE.NearestFilter;
      material.uniforms.field.value = texture;
    } else {
      texture.image.data!.set(rgba);
    }
    texture.needsUpdate = true;
  }
  function dispose() {
    mesh.removeFromParent();
    mesh.geometry.dispose();
    material.dispose();
    texture?.dispose();
  }
  return { mesh, update, dispose };
}
