/**
 * Photoreal outdoor ground builder for World3D.
 *
 * Replaces tiled voxel blocks on outdoor plans (`surface === 'outdoor'`) with:
 *  1. Continuous multi-material PBR splat terrain (meadow grass, woodchip mulch,
 *     crushed gravel, dark garden loam, river-stone pond basin) with feathered
 *     organic transitions, real tangent-space normal maps, drifting cloud shadows,
 *     live rain wetness, and a seamless beveled meadow apron into the valley.
 *  2. Up to 9,000 instanced 3-blade curved 3D meadow grass tufts (27,000 blades)
 *     plus delicate 3D white clover & meadow wildflower sprigs animated by
 *     cohesive world-space rooted gust wind.
 *  3. Contiguous handcrafted Western Red Cedar raised beds (3 horizontal beveled
 *     plank tiers, chamfered 9 cm corner posts, dark-galvanized steel corner
 *     L-brackets with lag bolts, overhanging 11 cm top cap rail, and sculpted
 *     furrowed garden loam interior).
 *  4. Sculpted tilled in-ground loam beds framed with low rustic cedar edging.
 *  5. Natural recessed river-stone pond basins bordered with mossy river cobbles,
 *     swaying shoreline cattail reeds/sedges, floating notched water-lily pads,
 *     and pale cream/blush lotus blossoms.
 *
 * Strictly deterministic (Mulberry32 PRNG — zero Math.random) and Node/Vitest-safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ArchetypeId, PlanState } from '@/types';
import type { TerrainSurfaceMode } from '@/lib/geo/landTypes';
import { parseKey } from '@/lib/plan';
import {
  CLOUD_SHADOW_GLSL_PARS,
  WORLD_SHADER_UNIFORMS,
  attachCloudShadows,
} from '@/three/materials';
import {
  WEATHER_RIPPLE_SPARKLE_GLSL,
  WEATHER_SNOW_FIELD_GLSL,
  attachStructureWeatherShader,
  bindWeatherSurfaceUniforms,
} from '@/three/weatherSurface';
import {
  INGROUND_BED_SOIL_LIFT_M,
  RAISED_BED_RIM_HEIGHT_M,
  RAISED_BED_SOIL_LIFT_M,
  createPbrMaterial,
  getPbrTextureSet,
  outdoorGradeY,
} from '@/three/pbrAssets';
import { waterSurfaceLayout } from '@/three/water';
import type { GroundBatch } from '@/three/ground';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';
import { bindWorldArtDetail } from '@/three/worldArt';

export interface OutdoorGroundOptions {
  terrainField?: TerrainElevationField;
  surfaceMode?: TerrainSurfaceMode;
  satelliteTexture?: THREE.Texture | null;
  archetypeId?: ArchetypeId | null;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG & spatial hashing (never Math.random)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2f(x: number, z: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(z | 0, 668265263)) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2f(ix, iz);
  const b = hash2f(ix + 1, iz);
  const c = hash2f(ix, iz + 1);
  const d = hash2f(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Slug classifications
// ---------------------------------------------------------------------------

const SOIL_UNDERLAY_SLUGS = new Set([
  'greenhouse',
  'polytunnel',
  'cold-frame',
  'shed',
  'compost-bin',
  'inground-bed',
  'raised-bed',
  'grow-tent',
]);

const ROOFED_OUTDOOR_SLUGS = new Set([
  'greenhouse',
  'polytunnel',
  'cold-frame',
  'shed',
  'barn',
  'chicken-coop',
  'grow-tent',
]);

const GRASS_ALLOWED_SLUGS = new Set([
  'grass',
  'fruit-tree',
  'fence',
  'picket-fence',
  'gate',
  'trellis',
]);

// ---------------------------------------------------------------------------
// Geometry utility helpers
// ---------------------------------------------------------------------------

interface OwnedResources {
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  textures: THREE.Texture[];
  instanced: THREE.InstancedMesh[];
}

/**
 * Normalize a list of geometries to matching non-indexed attributes
 * (`position`, `normal`, `uv`, `color`) and merge them into one BufferGeometry.
 * Disposes all input geometries.
 */
function safeMerge(
  inputs: THREE.BufferGeometry[],
  withColor = true,
): THREE.BufferGeometry | null {
  if (inputs.length === 0) return null;
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of inputs) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const count = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (withColor) {
      if (!g.getAttribute('color')) {
        const white = new Float32Array(count * 3);
        white.fill(1);
        g.setAttribute('color', new THREE.Float32BufferAttribute(white, 3));
      }
    } else if (g.getAttribute('color')) {
      g.deleteAttribute('color');
    }
    // Strip any extra non-standard attributes so mergeGeometries never rejects
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && !(withColor && key === 'color')) {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
    raw.dispose();
  }
  const merged = normalized.length === 1 ? normalized[0]! : mergeGeometries(normalized, false);
  if (merged && normalized.length > 1) {
    for (const g of normalized) g.dispose();
  }
  return merged;
}

function setUniformVertexColor(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const count = geo.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3 + 0] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
}

/**
 * Create a box geometry whose UVs are mapped in physical metres along the
 * longest horizontal axis so wood grain always runs lengthwise along planks
 * and cap rails.
 */
function makePlankBox(
  lenX: number,
  heightY: number,
  lenZ: number,
  grainAxis: 'x' | 'z' | 'y',
  uScale = 1.15,
  vScale = 0.42,
  uOffset = 0,
  vOffset = 0,
): THREE.BufferGeometry {
  const raw = new THREE.BoxGeometry(lenX, heightY, lenZ);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);

  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    let u = 0;
    let v = 0;
    if (grainAxis === 'x') {
      if (nx > 0.5) {
        u = pz / uScale;
        v = py / vScale;
      } else if (ny > 0.5) {
        u = px / uScale;
        v = pz / vScale;
      } else {
        u = px / uScale;
        v = py / vScale;
      }
    } else if (grainAxis === 'z') {
      if (nx > 0.5) {
        u = pz / uScale;
        v = py / vScale;
      } else if (ny > 0.5) {
        u = pz / uScale;
        v = px / vScale;
      } else {
        u = px / uScale;
        v = py / vScale;
      }
    } else {
      // Vertical post: grain runs vertically along Y
      if (ny > 0.5) {
        u = px / vScale;
        v = pz / vScale;
      } else if (nx > 0.5) {
        u = py / uScale;
        v = pz / vScale;
      } else {
        u = py / uScale;
        v = px / vScale;
      }
    }
    uv[i * 2 + 0] = u + uOffset;
    uv[i * 2 + 1] = v + vOffset;
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geo;
}

// ---------------------------------------------------------------------------
// 4-connected region extraction & collinear boundary edge runs
// ---------------------------------------------------------------------------

interface CellRegion {
  cells: Array<[number, number]>;
  cellSet: Set<string>;
  minCx: number;
  maxCx: number;
  minCz: number;
  maxCz: number;
}

function findRegions(plan: PlanState, slugMatch: string): CellRegion[] {
  const keys = Object.entries(plan.ground)
    .filter(([, s]) => s === slugMatch)
    .map(([k]) => k)
    .sort();
  const remaining = new Set(keys);
  const regions: CellRegion[] = [];

  for (const anchor of keys) {
    if (!remaining.has(anchor)) continue;
    remaining.delete(anchor);
    const queue = [anchor];
    const cells: Array<[number, number]> = [];
    const cellSet = new Set<string>();
    let minCx = Infinity;
    let maxCx = -Infinity;
    let minCz = Infinity;
    let maxCz = -Infinity;

    while (queue.length > 0) {
      const k = queue.pop()!;
      const [cx, cz] = parseKey(k);
      cells.push([cx, cz]);
      cellSet.add(k);
      if (cx < minCx) minCx = cx;
      if (cx > maxCx) maxCx = cx;
      if (cz < minCz) minCz = cz;
      if (cz > maxCz) maxCz = cz;

      for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]] as const) {
        const nk = `${nx},${nz}`;
        if (remaining.has(nk)) {
          remaining.delete(nk);
          queue.push(nk);
        }
      }
    }
    regions.push({ cells, cellSet, minCx, maxCx, minCz, maxCz });
  }
  return regions;
}

interface WallRun {
  /** 'N' = edge at z=gridCoord facing -Z; 'S' = facing +Z; 'W' = facing -X; 'E' = facing +X */
  side: 'N' | 'S' | 'W' | 'E';
  /** Fixed cell-grid line coordinate (cz for N, cz+1 for S, cx for W, cx+1 for E) */
  fixed: number;
  /** Start cell-grid coordinate along the run axis (inclusive) */
  start: number;
  /** End cell-grid coordinate along the run axis (exclusive) */
  end: number;
}

/** Merge exposed perimeter cell edges of any contiguous region into maximal collinear wall runs. */
function extractBoundaryRuns(region: CellRegion): WallRun[] {
  const { cellSet, minCx, maxCx, minCz, maxCz } = region;
  const runs: WallRun[] = [];

  // North & South horizontal runs
  for (let cz = minCz; cz <= maxCz; cz++) {
    let runStart = -1;
    for (let cx = minCx; cx <= maxCx + 1; cx++) {
      const exposed = cx <= maxCx && cellSet.has(`${cx},${cz}`) && !cellSet.has(`${cx},${cz - 1}`);
      if (exposed && runStart < 0) runStart = cx;
      else if (!exposed && runStart >= 0) {
        runs.push({ side: 'N', fixed: cz, start: runStart, end: cx });
        runStart = -1;
      }
    }
    runStart = -1;
    for (let cx = minCx; cx <= maxCx + 1; cx++) {
      const exposed = cx <= maxCx && cellSet.has(`${cx},${cz}`) && !cellSet.has(`${cx},${cz + 1}`);
      if (exposed && runStart < 0) runStart = cx;
      else if (!exposed && runStart >= 0) {
        runs.push({ side: 'S', fixed: cz + 1, start: runStart, end: cx });
        runStart = -1;
      }
    }
  }

  // West & East vertical runs
  for (let cx = minCx; cx <= maxCx; cx++) {
    let runStart = -1;
    for (let cz = minCz; cz <= maxCz + 1; cz++) {
      const exposed = cz <= maxCz && cellSet.has(`${cx},${cz}`) && !cellSet.has(`${cx - 1},${cz}`);
      if (exposed && runStart < 0) runStart = cz;
      else if (!exposed && runStart >= 0) {
        runs.push({ side: 'W', fixed: cx, start: runStart, end: cz });
        runStart = -1;
      }
    }
    runStart = -1;
    for (let cz = minCz; cz <= maxCz + 1; cz++) {
      const exposed = cz <= maxCz && cellSet.has(`${cx},${cz}`) && !cellSet.has(`${cx + 1},${cz}`);
      if (exposed && runStart < 0) runStart = cz;
      else if (!exposed && runStart >= 0) {
        runs.push({ side: 'E', fixed: cx + 1, start: runStart, end: cz });
        runStart = -1;
      }
    }
  }

  return runs;
}

// ---------------------------------------------------------------------------
// Pond signed-distance field & terrain height evaluator
// ---------------------------------------------------------------------------

interface PondField {
  hasPond: boolean;
  cols: number;
  rows: number;
  /** Positive inside pond cells, negative outside pond cells (units = cells). */
  sdf: Float32Array;
}

function buildPondField(plan: PlanState, cols: number, rows: number): PondField {
  const total = cols * rows;
  const isPond = new Uint8Array(total);
  let hasPond = false;
  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      if (plan.ground[`${cx},${cz}`] === 'pond') {
        isPond[cz * cols + cx] = 1;
        hasPond = true;
      }
    }
  }
  const sdf = new Float32Array(total);
  if (!hasPond) {
    sdf.fill(-10);
    return { hasPond: false, cols, rows, sdf };
  }

  // Fast 2-pass chamfer distance transform (inward & outward)
  const BIG = 999;
  const inDist = new Float32Array(total);
  const outDist = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    inDist[i] = isPond[i] ? BIG : 0;
    outDist[i] = isPond[i] ? 0 : BIG;
  }

  const relax = (arr: Float32Array) => {
    for (let z = 0; z < rows; z++) {
      for (let x = 0; x < cols; x++) {
        const idx = z * cols + x;
        let v = arr[idx]!;
        if (x > 0) v = Math.min(v, arr[idx - 1]! + 1);
        if (z > 0) v = Math.min(v, arr[idx - cols]! + 1);
        if (x > 0 && z > 0) v = Math.min(v, arr[idx - cols - 1]! + 1.414);
        if (x + 1 < cols && z > 0) v = Math.min(v, arr[idx - cols + 1]! + 1.414);
        arr[idx] = v;
      }
    }
    for (let z = rows - 1; z >= 0; z--) {
      for (let x = cols - 1; x >= 0; x--) {
        const idx = z * cols + x;
        let v = arr[idx]!;
        if (x + 1 < cols) v = Math.min(v, arr[idx + 1]! + 1);
        if (z + 1 < rows) v = Math.min(v, arr[idx + cols]! + 1);
        if (x + 1 < cols && z + 1 < rows) v = Math.min(v, arr[idx + cols + 1]! + 1.414);
        if (x > 0 && z + 1 < rows) v = Math.min(v, arr[idx + cols - 1]! + 1.414);
        arr[idx] = v;
      }
    }
  };
  relax(inDist);
  relax(outDist);

  // Also treat map boundary pond cells as having distance 1 from outer bank
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      const idx = z * cols + x;
      if (isPond[idx]) {
        const edgeMargin = Math.min(x + 1, z + 1, cols - x, rows - z);
        const d = Math.min(inDist[idx]!, edgeMargin);
        sdf[idx] = d - 0.5;
      } else {
        sdf[idx] = -(outDist[idx]! - 0.5);
      }
    }
  }
  return { hasPond: true, cols, rows, sdf };
}

function samplePondSdf(field: PondField, fx: number, fz: number): number {
  if (!field.hasPond) return -10;
  // Cell (cx, cz) center lies at (cx + 0.5, cz + 0.5)
  const gx = fx - 0.5;
  const gz = fz - 0.5;
  const x0 = Math.max(0, Math.min(field.cols - 1, Math.floor(gx)));
  const z0 = Math.max(0, Math.min(field.rows - 1, Math.floor(gz)));
  const x1 = Math.max(0, Math.min(field.cols - 1, x0 + 1));
  const z1 = Math.max(0, Math.min(field.rows - 1, z0 + 1));
  const tx = Math.max(0, Math.min(1, gx - x0));
  const tz = Math.max(0, Math.min(1, gz - z0));

  const s00 = field.sdf[z0 * field.cols + x0]!;
  const s10 = field.sdf[z0 * field.cols + x1]!;
  const s01 = field.sdf[z1 * field.cols + x0]!;
  const s11 = field.sdf[z1 * field.cols + x1]!;
  const a = s00 + (s10 - s00) * tx;
  const b = s01 + (s11 - s01) * tx;
  return a + (b - a) * tz;
}

// ---------------------------------------------------------------------------
// 1. Feathered RGBA Splat Mask + Continuous Multi-Material PBR Terrain
// ---------------------------------------------------------------------------

/**
 * Build a feathered RGBA DataTexture splat mask (Node/Vitest-safe, zero
 * premultiplied-alpha corruption since DataTexture preserves RGB when A=0):
 *  - R = woodchip mulch (`path-woodchip`)
 *  - G = crushed gravel (`path-gravel`)
 *  - B = dark cultivated garden loam (`greenhouse`, `polytunnel`, `cold-frame`,
 *        `shed`, `compost-bin`, `inground-bed`, `raised-bed`, `grow-tent`)
 *  - A = river pebble/stone (`pond`, `path-stone`)
 *  - Remainder `max(0, 1 - R - G - B - A)` = lush spring meadow turf (`grass`).
 */
function buildSplatTexture(
  plan: PlanState,
  cols: number,
  rows: number,
  pondField: PondField,
): THREE.DataTexture {
  const splatW = Math.max(8, Math.min(512, cols * 4));
  const splatH = Math.max(8, Math.min(512, rows * 4));
  const total = splatW * splatH;

  const chR = new Float32Array(total);
  const chG = new Float32Array(total);
  const chB = new Float32Array(total);
  const chA = new Float32Array(total);

  for (let ty = 0; ty < splatH; ty++) {
    const fz = ((ty + 0.5) / splatH) * rows;
    for (let tx = 0; tx < splatW; tx++) {
      const fx = ((tx + 0.5) / splatW) * cols;
      // Subtle organic wobble along path borders so borders look hand-brushed
      const jx = (valueNoise2(fx * 0.9 + 3.1, fz * 0.9 - 1.7) - 0.5) * 0.34
        + (valueNoise2(fx * 2.4 - 1.3, fz * 2.4 + 4.7) - 0.5) * 0.14;
      const jz = (valueNoise2(fx * 0.9 - 7.4, fz * 0.9 + 5.2) - 0.5) * 0.34
        + (valueNoise2(fx * 2.4 + 5.1, fz * 2.4 - 2.9) - 0.5) * 0.14;
      const cxRaw = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const czRaw = Math.max(0, Math.min(rows - 1, Math.floor(fz)));
      const cxJit = Math.max(0, Math.min(cols - 1, Math.floor(fx + jx)));
      const czJit = Math.max(0, Math.min(rows - 1, Math.floor(fz + jz)));

      const rawSlug = plan.ground[`${cxRaw},${czRaw}`];
      const jitSlug = plan.ground[`${cxJit},${czJit}`];
      const idx = ty * splatW + tx;

      // Natural feathered pond bank transitioning into wet river stone & soil
      const pondSdf = samplePondSdf(pondField, fx, fz);
      if (rawSlug === 'pond' || pondSdf > -0.45) {
        chA[idx] = smoothstep(-0.45, 0.18, pondSdf);
        chB[idx] = Math.max(0, (1 - chA[idx]!) * smoothstep(-0.85, -0.15, pondSdf) * 0.72);
      } else if (rawSlug === 'path-stone' || jitSlug === 'path-stone') {
        chA[idx] = 1;
      } else if (jitSlug === 'path-woodchip') {
        chR[idx] = 1;
      } else if (jitSlug === 'path-gravel') {
        chG[idx] = 1;
      } else if (rawSlug && SOIL_UNDERLAY_SLUGS.has(rawSlug)) {
        chB[idx] = 1;
      }
    }
  }

  // 2-pass separable soft box/Gaussian feathering (radius 2 texels ≈ 12-16 cm)
  const blurChannel = (src: Float32Array): Float32Array => {
    const tmp = new Float32Array(total);
    const dst = new Float32Array(total);
    const wts = [0.14, 0.22, 0.28, 0.22, 0.14];
    for (let y = 0; y < splatH; y++) {
      const rowOff = y * splatW;
      for (let x = 0; x < splatW; x++) {
        let sum = 0;
        for (let k = -2; k <= 2; k++) {
          const sx = Math.max(0, Math.min(splatW - 1, x + k));
          sum += src[rowOff + sx]! * wts[k + 2]!;
        }
        tmp[rowOff + x] = sum;
      }
    }
    for (let y = 0; y < splatH; y++) {
      for (let x = 0; x < splatW; x++) {
        let sum = 0;
        for (let k = -2; k <= 2; k++) {
          const sy = Math.max(0, Math.min(splatH - 1, y + k));
          sum += tmp[sy * splatW + x]! * wts[k + 2]!;
        }
        dst[y * splatW + x] = sum;
      }
    }
    return dst;
  };

  const bR = blurChannel(chR);
  const bG = blurChannel(chG);
  const bB = blurChannel(chB);
  const bA = blurChannel(chA);

  const bytes = new Uint8Array(total * 4);
  for (let i = 0; i < total; i++) {
    let r = bR[i]!;
    let g = bG[i]!;
    let b = bB[i]!;
    let a = bA[i]!;
    const sum = r + g + b + a;
    if (sum > 1) {
      r /= sum;
      g /= sum;
      b /= sum;
      a /= sum;
    }
    const o = i * 4;
    bytes[o + 0] = Math.round(Math.max(0, Math.min(1, r)) * 255);
    bytes[o + 1] = Math.round(Math.max(0, Math.min(1, g)) * 255);
    bytes[o + 2] = Math.round(Math.max(0, Math.min(1, b)) * 255);
    bytes[o + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
  }

  const tex = new THREE.DataTexture(bytes, splatW, splatH, THREE.RGBAFormat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function buildContinuousTerrain(
  plan: PlanState,
  cols: number,
  rows: number,
  pondField: PondField,
  owned: OwnedResources,
  terrainField: TerrainElevationField,
  surfaceMode: TerrainSurfaceMode,
  satelliteTexture: THREE.Texture | null,
): { mesh: THREE.Mesh; heightAt: (wx: number, wz: number) => number } {
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const cellM = plan.cellM;
  const gradeY = outdoorGradeY(cellM);
  const waterLayout = waterSurfaceLayout(cellM);
  // Keep pond rim strictly below the lowest water wave trough so dry terrain never clips water
  const pondRimY = waterLayout.baseY - waterLayout.maxWaveAmp - 0.004;
  const pondFloorY = -0.052;
  const isSloped = terrainField.isSloped;

  const heightAt = (wx: number, wz: number): number => {
    const tOff = isSloped ? terrainField.offsetAt(wx, wz) : 0;
    const fx = (wx + halfW) / cellM;
    const fz = (wz + halfH) / cellM;
    if (pondField.hasPond) {
      const sdf = samplePondSdf(pondField, fx, fz);
      if (sdf > -0.58) {
        if (sdf <= 0) {
          // Smooth natural bank slope outside pond edge (14 cm wide)
          const t = smoothstep(-0.58, 0, sdf);
          return gradeY + (pondRimY - gradeY) * t + tOff;
        }
        // Curved pebble-bed basin sloping from pond rim down to -0.052 m
        const depthT = smoothstep(0, 1.45, sdf);
        const bedNoise = (valueNoise2(wx * 1.9 + 5.1, wz * 1.9 - 2.3) - 0.5) * 0.014 * depthT;
        return pondRimY + (pondFloorY - pondRimY) * depthT + bedNoise + tOff;
      }
    }
    return gradeY + tOff;
  };

  // Subdivided heightfield + 1 seamless beveled turf apron ring outside the plot border
  // that dips gently 4.2 cm under CountrysideTerrain (zero floating diorama plinth!).
  // Raise grid density on larger sloped plots (up to 160x160) so DEM relief stays crisp.
  const segX = isSloped
    ? Math.max(24, Math.min(160, Math.max(cols <= 80 ? cols * 2 : cols, Math.round(plan.widthM / 1.5))))
    : Math.max(8, Math.min(160, cols <= 80 ? cols * 2 : cols));
  const segZ = isSloped
    ? Math.max(24, Math.min(160, Math.max(rows <= 60 ? rows * 2 : rows, Math.round(plan.heightM / 1.5))))
    : Math.max(8, Math.min(120, rows <= 60 ? rows * 2 : rows));
  const reliefM = isSloped ? Math.max(0, terrainField.maxRelM - terrainField.minRelM) : 0;
  const apronM = isSloped ? Math.max(0.42, Math.min(2.0, plan.cellM * 0.9)) : 0.42;
  const apronDropM = isSloped ? Math.max(0.042, Math.min(0.45, reliefM * 0.015)) : 0.042;

  const gxCount = segX + 3; // index 0 = west apron, 1..segX+1 = plot, segX+2 = east apron
  const gzCount = segZ + 3; // index 0 = north apron, 1..segZ+1 = plot, segZ+2 = south apron
  const vertCount = gxCount * gzCount;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const borderFade = new Float32Array(vertCount);
  const roofCover = new Float32Array(vertCount);
  const terrainOffsets = new Float32Array(vertCount);

  for (let iz = 0; iz < gzCount; iz++) {
    const isOuterZ = iz === 0 || iz === gzCount - 1;
    const vzNorm = iz === 0 ? 0 : iz === gzCount - 1 ? 1 : (iz - 1) / segZ;
    const wz = iz === 0
      ? -halfH - apronM
      : iz === gzCount - 1
        ? halfH + apronM
        : -halfH + vzNorm * plan.heightM;

    for (let ix = 0; ix < gxCount; ix++) {
      const isOuterX = ix === 0 || ix === gxCount - 1;
      const vxNorm = ix === 0 ? 0 : ix === gxCount - 1 ? 1 : (ix - 1) / segX;
      const wx = ix === 0
        ? -halfW - apronM
        : ix === gxCount - 1
          ? halfW + apronM
          : -halfW + vxNorm * plan.widthM;

      const idx = iz * gxCount + ix;
      const isApron = isOuterX || isOuterZ;
      const tOff = isSloped
        ? (isApron ? terrainField.borderOffsetAt(wx, wz) : terrainField.offsetAt(wx, wz))
        : 0;
      const wy = isApron ? (gradeY + tOff - apronDropM) : heightAt(wx, wz);

      positions[idx * 3 + 0] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;
      // Continuous extrapolated UVs across the apron guarantee non-zero dFdx/dFdy
      // tangent frames in normalMap shading (splat UV is clamped in fragment).
      uvs[idx * 2 + 0] = (wx + halfW) / Math.max(0.01, plan.widthM);
      uvs[idx * 2 + 1] = (wz + halfH) / Math.max(0.01, plan.heightM);
      borderFade[idx] = isApron ? 1 : 0;
      terrainOffsets[idx] = tOff;
      if (!isApron) {
        const cx = Math.min(cols - 1, Math.max(0, Math.floor((wx + halfW) / cellM)));
        const cz = Math.min(rows - 1, Math.max(0, Math.floor((wz + halfH) / cellM)));
        const slug = plan.ground[`${cx},${cz}`];
        roofCover[idx] = slug && ROOFED_OUTDOOR_SLUGS.has(slug) ? 1 : 0;
      }
    }
  }

  // Upward (+Y) CCW winding: (a, c, b) and (b, c, d)
  const indices: number[] = [];
  for (let iz = 0; iz < gzCount - 1; iz++) {
    for (let ix = 0; ix < gxCount - 1; ix++) {
      const a = iz * gxCount + ix;
      const b = a + 1;
      const c = a + gxCount;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('aBorderFade', new THREE.Float32BufferAttribute(borderFade, 1));
  geo.setAttribute('aRoofCover', new THREE.Float32BufferAttribute(roofCover, 1));
  geo.setAttribute('aTerrainOffset', new THREE.Float32BufferAttribute(terrainOffsets, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const splatTex = buildSplatTexture(plan, cols, rows, pondField);
  owned.textures.push(splatTex);

  const grassTex = getPbrTextureSet('grass', 1, 1);
  const mulchTex = getPbrTextureSet('mulch', 1, 1);
  const gravelTex = getPbrTextureSet('gravel', 1, 1);
  const soilTex = getPbrTextureSet('soil', 1, 1);
  const stoneTex = getPbrTextureSet('stone', 1, 1);

  const hasPbr = Boolean(
    grassTex.map &&
    grassTex.normalMap &&
    grassTex.roughnessMap &&
    mulchTex.map &&
    mulchTex.normalMap &&
    gravelTex.map &&
    gravelTex.normalMap &&
    soilTex.map &&
    soilTex.normalMap &&
    stoneTex.map &&
    stoneTex.normalMap,
  );

  const surfaceModeInt = surfaceMode === 'satellite' ? 1 : surfaceMode === 'hybrid' ? 2 : 0;
  const hasSatellite = Boolean(satelliteTexture);

  let mat: THREE.MeshStandardMaterial;
  if (hasPbr) {
    mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: grassTex.map,
      normalMap: grassTex.normalMap,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughnessMap: grassTex.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      envMapIntensity: 0.30,
    });
    mat.customProgramCacheKey = () => 'ff-photoreal-terrain-splat-v4';
    mat.onBeforeCompile = (shader) => {
      bindWeatherSurfaceUniforms(shader);
      shader.uniforms.uCloudCover3 = WORLD_SHADER_UNIFORMS.uCloudCover3;
      shader.uniforms.uConvective01 = WORLD_SHADER_UNIFORMS.uConvective01;
      shader.uniforms.uSplatMap = { value: splatTex };
      shader.uniforms.uMulchMap = { value: mulchTex.map };
      shader.uniforms.uMulchNor = { value: mulchTex.normalMap };
      shader.uniforms.uGravelMap = { value: gravelTex.map };
      shader.uniforms.uSoilMap = { value: soilTex.map };
      shader.uniforms.uStoneMap = { value: stoneTex.map };
      shader.uniforms.uGravelNor = { value: gravelTex.normalMap };
      shader.uniforms.uSoilNor = { value: soilTex.normalMap };
      shader.uniforms.uStoneNor = { value: stoneTex.normalMap };
      shader.uniforms.uSatelliteMap = { value: satelliteTexture ?? grassTex.map };
      shader.uniforms.uSurfaceMode = { value: surfaceModeInt };
      shader.uniforms.uHasSatellite = { value: hasSatellite ? 1 : 0 };
      shader.uniforms.uGradeY = { value: gradeY };

      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `attribute float aBorderFade;
attribute float aRoofCover;
attribute float aTerrainOffset;
uniform float uGradeY;
uniform float uSnowCoverage;
uniform float uSnowDepthM;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
varying vec2 vCloudXZ;
varying vec3 vWPosT;
varying float vWorldY;
varying float vTerrainOffset;
varying vec2 vSplatUv;
varying float vBorderFade;
varying float vRoofCover;
varying vec3 vWorldNormalG;
${WEATHER_SNOW_FIELD_GLSL}
void main() {`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vec4 ffTWPos0 = modelMatrix * vec4(transformed, 1.0);
  // Single-source terrain snow displacement (suppressed inside recessed pond basin, covered buildings & enclosed footprints)
  float ffAboveWater = smoothstep(uGradeY - 0.025, uGradeY + 0.004, ffTWPos0.y - aTerrainOffset);
  float ffOutTV = ffOutsideExcl(ffTWPos0.xz, uExclusionRect, uHasExclusion) * (1.0 - clamp(aRoofCover, 0.0, 1.0));
  float ffSnowLift = ffSnowHeightAt(ffTWPos0.xz, uSnowCoverage, uSnowDepthM) * ffAboveWater * ffOutTV;
  transformed.y += ffSnowLift;
  vec4 ffTWPos = modelMatrix * vec4(transformed, 1.0);
  vCloudXZ = ffTWPos.xz;
  vWPosT = ffTWPos.xyz;
  vWorldY = ffTWPos0.y;
  vTerrainOffset = aTerrainOffset;
  vSplatUv = uv;
  vBorderFade = aBorderFade;
  vRoofCover = aRoofCover;
  vWorldNormalG = normalize(mat3(modelMatrix) * objectNormal);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main() {',
          `uniform sampler2D uSplatMap;
uniform sampler2D uMulchMap;
uniform sampler2D uMulchNor;
uniform sampler2D uGravelMap;
uniform sampler2D uSoilMap;
uniform sampler2D uStoneMap;
uniform sampler2D uGravelNor;
uniform sampler2D uSoilNor;
uniform sampler2D uStoneNor;
uniform sampler2D uSatelliteMap;
uniform int uSurfaceMode;
uniform float uHasSatellite;
uniform float uGradeY;
uniform float uWorldTime;
uniform float uWetness;
uniform float uPuddleFill;
uniform float uRainRate;
uniform float uSnowCoverage;
uniform float uSnowDepthM;
uniform float uFrostRime;
uniform float uDewSheen;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCloudCover3;
uniform float uConvective01;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform vec4 uExclusionRect;
uniform float uHasExclusion;
uniform int uWeatherDebugMode;
varying vec3 vWPosT;
varying float vWorldY;
varying float vTerrainOffset;
varying vec2 vSplatUv;
varying float vBorderFade;
varying float vRoofCover;
varying vec3 vWorldNormalG;
${CLOUD_SHADOW_GLSL_PARS}
${WEATHER_SNOW_FIELD_GLSL}
${WEATHER_RIPPLE_SPARKLE_GLSL}
void main() {`,
        )
        .replace(
          '#include <map_fragment>',
          `
  vec4 ffSplat = texture2D(uSplatMap, clamp(vSplatUv, 0.0, 1.0)) * (1.0 - clamp(vBorderFade, 0.0, 1.0));
  float wMulch = ffSplat.r;
  float wGravel = ffSplat.g;
  float wSoil = ffSplat.b;
  float wStone = ffSplat.a;
  float wSum = wMulch + wGravel + wSoil + wStone;
  if (wSum > 1.0) {
    wMulch /= wSum;
    wGravel /= wSum;
    wSoil /= wSum;
    wStone /= wSum;
    wSum = 1.0;
  }
  float wGrass = max(0.0, 1.0 - wSum);

  vec2 uvGrassA = vCloudXZ / 2.2;
  vec2 uvGrassB = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 4.4 + vec2(0.37, 0.71);
  float grassBlend = ffNoise2(vCloudXZ * 0.24);
  vec3 rawGrass = mix(texture2D(map, uvGrassA).rgb, texture2D(map, uvGrassB).rgb, grassBlend * 0.45);
  float grassLum = dot(rawGrass, vec3(0.30, 0.58, 0.12));
  // Unified meadow curve matching atmosphere.ts CountrysideTerrain border seamlessly (zero rectangular seam)
  float grassDetail = clamp(0.60 + grassLum * 3.8, 0.45, 1.42);
  float meadowPatch = ffNoise2(vCloudXZ * 0.15 + 4.2) * 0.65 + ffNoise2(vCloudXZ * 0.46 - 9.1) * 0.35;
  vec3 meadowBorderLinear = vec3(0.133, 0.287, 0.054); // exact linear sRGB of #669242
  vec3 meadowInterior = mix(vec3(0.105, 0.238, 0.044), vec3(0.152, 0.312, 0.062), meadowPatch);
  float apronMatch = smoothstep(0.0, 0.85, clamp(vBorderFade, 0.0, 1.0));
  vec3 colGrass = mix(meadowInterior, meadowBorderLinear, apronMatch) * grassDetail;

  vec2 uvMulch = vCloudXZ / 0.85;
  vec2 uvGravel = vCloudXZ / 0.85;
  vec2 uvSoil = vCloudXZ / 1.15;
  vec2 uvStone = vCloudXZ / 0.82;

  float macroVar = ffNoise2(vCloudXZ * 0.48 + 11.4);
  float microVar = ffNoise2(vCloudXZ * 2.35 - 3.7);
  vec3 rawMulch = texture2D(uMulchMap, uvMulch).rgb;
  vec3 colMulch = rawMulch * vec3(0.94, 0.72, 0.50) * (0.76 + macroVar * 0.30 + microVar * 0.16);
  vec3 rawGravel = texture2D(uGravelMap, uvGravel).rgb;
  vec3 colGravel = max(vec3(0.02), (rawGravel * 0.94 + (rawGravel - vec3(0.24)) * 0.30)) * vec3(0.96, 0.93, 0.87) * (0.82 + ffNoise2(vCloudXZ * 0.42 - 5.3) * 0.24 + microVar * 0.10);
  vec3 colSoil = texture2D(uSoilMap, uvSoil).rgb * vec3(0.64, 0.58, 0.50) * (0.80 + ffNoise2(vCloudXZ * 0.60 + 2.8) * 0.26 + microVar * 0.12);
  float stoneMoss = ffNoise2(vCloudXZ * 1.15 + 6.4);
  vec3 colStone = texture2D(uStoneMap, uvStone).rgb * mix(vec3(0.56, 0.57, 0.51), vec3(0.42, 0.48, 0.34), smoothstep(0.42, 0.82, stoneMoss));

  vec3 blendedAlbedo =
    colGrass * wGrass +
    colMulch * wMulch +
    colGravel * wGravel +
    colSoil * wSoil +
    colStone * wStone;

  // Optional satellite aerial drape ('satellite' = full drape, 'hybrid' = lawn/pasture + PBR beds/paths)
  if (uHasSatellite > 0.5 && uSurfaceMode > 0) {
    vec2 ffSatUv = vec2(clamp(vSplatUv.x, 0.0, 1.0), 1.0 - clamp(vSplatUv.y, 0.0, 1.0));
    vec3 ffSatCol = texture2D(uSatelliteMap, ffSatUv).rgb;
    float ffSatApron = 1.0 - smoothstep(0.25, 0.95, vBorderFade);
    if (uSurfaceMode == 1) {
      blendedAlbedo = mix(colGrass, ffSatCol, ffSatApron);
    } else {
      blendedAlbedo = mix(blendedAlbedo, ffSatCol, wGrass * 0.92 * ffSatApron);
    }
  }

  // Wet capillary bank darkening & underwater stone absorption inside pond basin (relative to local terrain offset)
  float ffRelY = vWorldY - vTerrainOffset;
  float ffPondWet = smoothstep(uGradeY - 0.004, uGradeY - 0.042, ffRelY);
  float ffPondDeep = smoothstep(uGradeY - 0.030, uGradeY - 0.155, ffRelY);
  blendedAlbedo *= (1.0 - ffPondWet * 0.30 - ffPondDeep * 0.26);

  // Coupled outdoor surface weather channels (strictly excluded inside glazed/sealed footprints & covered roofs)
  float ffOutT = ffOutsideExcl(vCloudXZ, uExclusionRect, uHasExclusion) * (1.0 - smoothstep(0.35, 0.70, vRoofCover));
  float ffAbovePond = 1.0 - ffPondWet;
  float ffUp = clamp(vWorldNormalG.y, 0.0, 1.0);
  float ffPuddleNoise = ffWFbm3(vCloudXZ * 0.26 + vec2(4.1, -3.7));
  // Puddles pool preferentially in flat gravel/mulch/soil depressions and stay suppressed on permeable turf!
  float ffPuddleBias = wGravel * 0.18 + wSoil * 0.14 + wMulch * 0.10 + wStone * 0.14 - wGrass * 0.16;
  float ffPuddle = smoothstep(0.52 - ffPuddleBias, 0.60 - ffPuddleBias, ffPuddleNoise) * smoothstep(0.965, 0.996, ffUp) * uPuddleFill * ffAbovePond * ffOutT;
  float ffPuddleRim = smoothstep(0.46 - ffPuddleBias, 0.53 - ffPuddleBias, ffPuddleNoise) * (1.0 - ffPuddle) * smoothstep(0.965, 0.996, ffUp) * uPuddleFill * ffAbovePond * ffOutT;

  // Parched sun-baked golden-ochre drought meadow & cracked dry soil
  vec3 ffDrySoil = blendedAlbedo * vec3(1.36, 1.18, 0.84) + vec3(0.05, 0.036, 0.016);
  vec3 ffDryGrass = mix(blendedAlbedo * vec3(1.42, 1.08, 0.56) + vec3(0.05, 0.032, 0.008), vec3(0.46, 0.36, 0.18), 0.48);
  vec3 ffDryCol = mix(ffDrySoil, ffDryGrass, wGrass);
  blendedAlbedo = mix(blendedAlbedo, ffDryCol, uDroughtDust * ffAbovePond * ffOutT * 0.80);

  // Porous rain wetness darkening + deep wet puddle absorption (no milky surface blotches!)
  float ffPorosityT = wSoil * 0.98 + wMulch * 0.94 + wGravel * 0.88 + wGrass * 0.68 + wStone * 0.78;
  float ffIceDark = uIceGlaze * (0.28 + 0.18 * ffPorosityT) * ffUp * ffAbovePond * ffOutT;
  blendedAlbedo *= (1.0 - min(0.72, (0.44 * ffPorosityT * uWetness + 0.52 * ffPuddle + 0.22 * ffPuddleRim + ffIceDark) * ffUp * ffOutT));

  // Hoarfrost rim + single-source drifted snow blanket
  float ffFrostMicro = ffWNoise2(vCloudXZ * 7.5 + 3.1);
  float ffFrostMask = smoothstep(0.42, 0.88, ffUp) * (0.42 + 0.58 * ffFrostMicro) * uFrostRime * ffAbovePond * ffOutT;
  float ffSnowMask = ffSnowMaskAt(vCloudXZ, uSnowCoverage) * smoothstep(0.45, 0.84, ffUp) * ffAbovePond * ffOutT;
  blendedAlbedo = mix(blendedAlbedo, vec3(0.84, 0.91, 0.97), ffFrostMask * 0.62);
  blendedAlbedo = mix(blendedAlbedo, vec3(0.92, 0.95, 0.99), ffSnowMask * 0.96);

  diffuseColor.rgb *= blendedAlbedo;
`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
  // Derive micro-roughness breakup from rotated grass/albedo luminance + noise (JPG rough maps are flat std~1.0)
  float ffGrassR = texture2D(roughnessMap, vCloudXZ / 2.2).g;
  float ffAlumR = clamp(dot(blendedAlbedo, vec3(0.30, 0.58, 0.12)), 0.0, 1.0);
  float ffMicroR = (ffNoise2(vCloudXZ * 3.4 + 9.2) - 0.5) * 0.14 + (0.5 - ffAlumR) * 0.16;
  float roughnessFactor =
    (0.78 + ffGrassR * 0.14) * wGrass +
    0.88 * wMulch +
    0.78 * wGravel +
    0.90 * wSoil +
    0.62 * wStone;
  roughnessFactor = mix(roughnessFactor, 0.20, ffPondWet * 0.85);
  // Staggered rain wetness: drizzle lowers roughness modestly; standing puddles collapse cleanly to mirror 0.03..0.05
  roughnessFactor = clamp(roughnessFactor + ffMicroR + uDroughtDust * 0.07 - (0.38 * uWetness + 0.06 * uDewSheen) * ffUp * ffOutT, 0.14, 0.98);
  roughnessFactor = mix(roughnessFactor, 0.04, ffPuddle * 0.96);
  roughnessFactor = mix(roughnessFactor, 0.055, uIceGlaze * ffUp * ffAbovePond * ffOutT * 0.90);
  roughnessFactor = mix(roughnessFactor, 0.80, ffSnowMask);
  vec3 ffDNx = dFdx(vNormal);
  vec3 ffDNy = dFdy(vNormal);
  float ffSpecVar = max(dot(ffDNx, ffDNx), dot(ffDNy, ffDNy));
  roughnessFactor = clamp(sqrt(roughnessFactor * roughnessFactor + ffSpecVar * 0.35), 0.03, 0.98);
`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `
#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 ffUvRot = (mat2(0.8, -0.6, 0.6, 0.8) * vCloudXZ) / 4.4 + vec2(0.37, 0.71);
  vec3 ffNGrass = normalize(mix(
    texture2D(normalMap, vCloudXZ / 2.2).xyz * 2.0 - 1.0,
    texture2D(normalMap, ffUvRot).xyz * 2.0 - 1.0,
    0.35
  ));
  vec3 ffNMulch = texture2D(uMulchNor, vCloudXZ / 0.85).xyz * 2.0 - 1.0;
  vec3 ffNGravel = texture2D(uGravelNor, vCloudXZ / 0.85).xyz * 2.0 - 1.0;
  vec3 ffNSoil = texture2D(uSoilNor, vCloudXZ / 1.15).xyz * 2.0 - 1.0;
  vec3 ffNStone = texture2D(uStoneNor, vCloudXZ / 0.82).xyz * 2.0 - 1.0;
  ffNMulch.xy *= 1.35;
  ffNGravel.xy *= 1.25;
  vec3 mapN = normalize(
    ffNGrass * wGrass +
    ffNMulch * wMulch +
    ffNGravel * wGravel +
    ffNSoil * wSoil +
    ffNStone * wStone +
    vec3(0.0, 0.0, 0.001)
  );
  mapN.xy *= normalScale;
  normal = normalize(tbn * mapN);
#endif
  // Flatten underlying micro-normal inside standing puddles & inject clean-room analytic expanding ripple normals
  vec2 ffRipGrad = vec2(0.0);
  if (ffPuddle > 0.02) {
    ffRipGrad = ffRainRippleGrad(vCloudXZ, uWorldTime, uRainRate);
    vec3 ffPuddleWorldN = normalize(vec3(-ffRipGrad.x, 1.0, -ffRipGrad.y));
    vec3 ffPuddleViewN = normalize((viewMatrix * vec4(ffPuddleWorldN, 0.0)).xyz);
    normal = normalize(mix(normal, ffPuddleViewN, ffPuddle * 0.94));
  }
  // Single-source finite-difference snow drift normals (guaranteed agreement with vertex snow displacement!)
  vec3 ffSnowWorldN = vec3(0.0, 1.0, 0.0);
  if (ffSnowMask > 0.02) {
    ffSnowWorldN = ffSnowNormalAt(vCloudXZ, uSnowCoverage, uSnowDepthM);
    vec3 ffSnowViewN = normalize((viewMatrix * vec4(ffSnowWorldN, 0.0)).xyz);
    normal = normalize(mix(normal, ffSnowViewN, ffSnowMask * 0.92));
  }
`,
        )
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
  float ffCloudT = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloudT;
  reflectedLight.directSpecular *= ffCloudT;
  vec3 ffViewT = normalize(cameraPosition - vWPosT);
  float ffSunVisT = smoothstep(0.02, 0.25, uSunDir.y) * max(0.0, 1.0 - max(uCloudCover3.x, uCloudCover3.y * 0.8) * 0.85) * (1.0 - uConvective01 * 0.85);
  float ffSunGateT = ffCloudT * ffSunVisT;
  // Energy-conserving puddle optics: single PMREM sky reflection driven by roughness 0.04 +
  // deep water-body absorption (ZERO double-counted flat sky wash or white O-ring glare!).
  float ffIceMaskT = uIceGlaze * ffUp * ffAbovePond * ffOutT;
  if (ffPuddle > 0.02 && ffSnowMask < 0.5) {
    reflectedLight.indirectDiffuse *= (1.0 - ffPuddle * 0.58);
    float ffRipGlint = min(0.28, length(ffRipGrad) * 1.15) * ffSunGateT;
    reflectedLight.directSpecular += uSunColor * ffRipGlint * ffPuddle * (1.0 - ffSnowMask);
  }
  if (ffIceMaskT > 0.02 && ffSnowMask < 0.5) {
    // Broken clearcoat ice glints strictly gated by clouds & sun elevation
    float ffIceM1 = ffWNoise2(vCloudXZ * 3.8 + vec2(1.4, -2.7));
    float ffIceM2 = ffWNoise2(vCloudXZ * 11.5 - vec2(4.2, 3.1));
    vec3 ffIceN = normalize(vec3((ffIceM1 - 0.5) * 0.22 + (ffIceM2 - 0.5) * 0.12, 1.0, (ffIceM2 - 0.5) * 0.22));
    vec3 ffHalfI = normalize(normalize(uSunDir) + ffViewT);
    float ffSpecGlint = pow(clamp(dot(ffIceN, ffHalfI), 0.0, 1.0), 92.0) * smoothstep(0.28, 0.78, ffIceM1);
    reflectedLight.directSpecular += uSunColor * ffSpecGlint * 1.35 * ffIceMaskT * ffSunGateT;
  }
  if (ffSnowMask > 0.15) {
    float ffSpkT = ffSnowSparkle(vWPosT, ffSnowWorldN, ffViewT, normalize(uSunDir));
    reflectedLight.directSpecular += uSunColor * ffSpkT * ffSnowMask * 0.95 * ffSunGateT;
  }`,
        )
        .replace(
          '#include <dithering_fragment>',
          `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(uWetness * ffOutT, ffPuddle, 0.0, 1.0);
  } else if (uWeatherDebugMode == 2) {
    vec3 ffRipVis = vec3(0.5 + ffRipGrad.x * 4.0, 0.5 + ffRipGrad.y * 4.0, 1.0);
    gl_FragColor = vec4(mix(vec3(0.08), ffRipVis, clamp(ffPuddle * 1.4, 0.0, 1.0)), 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(ffSnowMask), 1.0);
  } else if (uWeatherDebugMode == 4) {
    gl_FragColor = vec4(mix(vec3(0.1), ffSnowWorldN * 0.5 + 0.5, ffSnowMask), 1.0);
  } else if (uWeatherDebugMode == 5) {
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * ffFrostMask, 1.0);
  } else if (uWeatherDebugMode == 6) {
    gl_FragColor = vec4(vec3(ffCloudT), 1.0);
  }`,
        );
    };
  } else {
    // Node/Vitest fallback (no Image / TextureLoader)
    mat = attachCloudShadows(new THREE.MeshStandardMaterial({
      color: satelliteTexture && surfaceMode !== 'pbr' ? 0xffffff : 0x5c8a3c,
      map: satelliteTexture && surfaceMode !== 'pbr' ? satelliteTexture : null,
      roughness: 0.92,
      metalness: 0.0,
    }));
  }

  owned.geos.push(geo);
  owned.mats.push(mat);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'PhotorealTerrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return { mesh, heightAt };
}

// ---------------------------------------------------------------------------
// 2. Instanced 3-Segment Curved 3D Meadow Grass Blades + Delicate Wildflowers
// ---------------------------------------------------------------------------

/** Build one 3-blade crossed natural meadow grass tuft (15 triangles, rooted at y=0). */
function buildGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const rootCol = new THREE.Color('#274718');
  const midCol = new THREE.Color('#477c28');
  const tipCol = new THREE.Color('#86b843');
  const tmpCol = new THREE.Color();

  const blades: ReadonlyArray<{ yaw: number; h: number; w: number; arch: number; offX: number; offZ: number }> = [
    { yaw: 0.12, h: 0.068, w: 0.0102, arch: 0.022, offX: 0.0, offZ: 0.0 },
    { yaw: 2.18, h: 0.056, w: 0.0092, arch: 0.019, offX: 0.009, offZ: -0.007 },
    { yaw: 4.32, h: 0.048, w: 0.0085, arch: 0.017, offX: -0.008, offZ: 0.008 },
  ];

  // 3 stacked tapered segments: levels t = [0, 0.36, 0.72, 1.0]
  const levels = [0.0, 0.36, 0.72, 1.0];
  const widths = [1.0, 0.74, 0.38, 0.0];

  for (const b of blades) {
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const baseVertex = positions.length / 3;

    for (let li = 0; li < levels.length; li++) {
      const t = levels[li]!;
      const y = t * b.h;
      const zBend = t * t * b.arch;
      const halfW = widths[li]! * b.w * 0.5;

      // Blend blade-facing normal upward so sunlit blades light softly from every azimuth
      const dy = b.h;
      const dz = 2 * t * b.arch;
      const nLen = Math.hypot(dy, dz) || 1;
      const localNy = 0.65 + (dz / nLen) * 0.35;
      const localNz = -(dy / nLen) * 0.55;
      const nx = -s * localNz;
      const ny = localNy;
      const nz = c * localNz;
      const invN = 1 / (Math.hypot(nx, ny, nz) || 1);

      if (t < 0.5) tmpCol.copy(rootCol).lerp(midCol, t * 2);
      else tmpCol.copy(midCol).lerp(tipCol, (t - 0.5) * 2);

      if (li === levels.length - 1) {
        // Pointed blade tip (1 vertex)
        const wx = b.offX - s * zBend;
        const wz = b.offZ + c * zBend;
        positions.push(wx, y, wz);
        normals.push(nx * invN, ny * invN, nz * invN);
        uvs.push(0.5, t);
        colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
      } else {
        for (const side of [-1, 1] as const) {
          const lx = side * halfW;
          const lz = zBend;
          const wx = b.offX + c * lx - s * lz;
          const wz = b.offZ + s * lx + c * lz;
          positions.push(wx, y, wz);
          normals.push(nx * invN, ny * invN, nz * invN);
          uvs.push(side < 0 ? 0 : 1, t);
          colors.push(tmpCol.r, tmpCol.g, tmpCol.b);
        }
      }
    }

    // Segment 0 quad (v0,v1 -> v2,v3), Segment 1 quad (v2,v3 -> v4,v5), Segment 2 tip tri (v4,v5 -> v6)
    indices.push(
      baseVertex + 0, baseVertex + 1, baseVertex + 2,
      baseVertex + 1, baseVertex + 3, baseVertex + 2,
      baseVertex + 2, baseVertex + 3, baseVertex + 4,
      baseVertex + 3, baseVertex + 5, baseVertex + 4,
      baseVertex + 4, baseVertex + 5, baseVertex + 6,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

/** Attach cohesive world-space rooted circular-arc gust wind + cloud shadows + sunlit tip sheen. */
function attachMeadowWindShader(
  mat: THREE.MeshStandardMaterial,
  cacheKey: string,
  swayScale = 0.044,
  tipRimStrength = 1.0,
  enableMeadowDetail = false,
): THREE.MeshStandardMaterial {
  const detail = enableMeadowDetail ? bindWorldArtDetail(mat, 'meadow-detail') : null;
  const detailVaryings = detail ? 'varying vec3 vMeadowWorldPos;\nvarying vec2 vMeadowBladePhase;' : '';
  mat.customProgramCacheKey = () => `${cacheKey}-w2${detail ? '-detail' : ''}`;
  mat.onBeforeCompile = (shader) => {
    bindWeatherSurfaceUniforms(shader);
    shader.uniforms.uSwayScale = { value: swayScale };
    shader.uniforms.uTipRim = { value: tipRimStrength };
    if (detail) {
      shader.uniforms.uMeadowDetailMap = detail.map;
      shader.uniforms.uMeadowDetailStrength = detail.strength;
    }

    shader.vertexShader = shader.vertexShader
      .replace(
        'void main() {',
        `uniform float uWorldTime;
uniform float uWindStrength;
uniform vec2 uWindVec;
uniform float uGustPhase;
uniform float uSnowCoverage;
uniform float uSwayScale;
varying vec2 vCloudXZ;
varying float vBladeH;
${detailVaryings}
void main() {`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
  float ffH = clamp(uv.y, 0.0, 1.0);
  vBladeH = ffH;
  #ifdef USE_INSTANCING
    vec4 ffOriginW = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  #else
    vec4 ffOriginW = modelMatrix * vec4(transformed.x, 0.0, transformed.z, 1.0);
  #endif
  vec2 ffAnchorXZ = ffOriginW.xz;
  float ffWLen = max(length(uWindVec), 0.05);
  vec2 ffWDir = uWindVec / ffWLen;
  float ffGustPhase = dot(ffAnchorXZ, ffWDir * 0.42) - uWorldTime * (1.45 + uWindStrength * 0.90);
  float ffGust = sin(ffGustPhase) * 0.62 + sin(ffGustPhase * 2.17 + ffAnchorXZ.x * 0.65) * 0.38;
  float ffFlutter = sin(uWorldTime * 3.9 + ffAnchorXZ.x * 4.7 + ffAnchorXZ.y * 3.9) * 0.20;
  float ffStiff = 1.0 - uSnowCoverage * 0.45;
  float ffBend = (ffGust * 0.48 + 0.26 + ffFlutter) * uWindStrength * uGustPhase * uSwayScale * ffStiff * ffH * ffH;
  vec3 ffWorldWind = vec3(ffBend * ffWDir.x, -abs(ffBend) * 0.26 * ffH, ffBend * ffWDir.y);
  #ifdef USE_INSTANCING
    vec3 ffAx = instanceMatrix[0].xyz;
    vec3 ffAy = instanceMatrix[1].xyz;
    vec3 ffAz = instanceMatrix[2].xyz;
    transformed += vec3(
      dot(ffWorldWind, ffAx) / max(dot(ffAx, ffAx), 1e-4),
      dot(ffWorldWind, ffAy) / max(dot(ffAy, ffAy), 1e-4),
      dot(ffWorldWind, ffAz) / max(dot(ffAz, ffAz), 1e-4)
    );
  #else
    transformed += ffWorldWind;
  #endif
  vec4 ffVertW = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    ffVertW = instanceMatrix * ffVertW;
  #endif
  ffVertW = modelMatrix * ffVertW;
  vCloudXZ = ffVertW.xz;${detail ? `
  vMeadowWorldPos = ffVertW.xyz;
  float ffTuftPhase = fract(sin(dot(ffAnchorXZ, vec2(41.13, 27.91))) * 43758.5453);
  vMeadowBladePhase = vec2(uv.x, ffTuftPhase);` : ''}`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform float uWetness;
uniform float uSnowCoverage;
uniform float uFrostRime;
uniform float uDewSheen;
uniform float uIceGlaze;
uniform float uDroughtDust;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyTopColor;
uniform float uTipRim;
uniform int uWeatherDebugMode;
varying float vBladeH;
${detailVaryings}
${detail ? 'uniform sampler2D uMeadowDetailMap;\nuniform float uMeadowDetailStrength;' : ''}
${CLOUD_SHADOW_GLSL_PARS}
void main() {`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>${detail ? `
  float ffTipVariation = 1.0;
  float ffCamDist = length(cameraPosition - vMeadowWorldPos);
  float ffMeadowBlend = uMeadowDetailStrength * (1.0 - smoothstep(4.5, 12.5, ffCamDist));
  if (ffMeadowBlend > 0.0) {
    float ffPhase = vMeadowBladePhase.y;
    vec2 ffDetailUv = clamp(vec2(0.05 + vMeadowBladePhase.x * 0.18 + ffPhase * 0.74,
                                0.06 + vBladeH * 0.88), 0.03, 0.97);
    vec2 ffClumpUv = clamp(fract(vMeadowWorldPos.xz * 0.62) * 0.86 + 0.07, 0.04, 0.96);
    float ffMeadowGrain = texture2D(uMeadowDetailMap, ffDetailUv).r - 128.0 / 255.0;
    float ffClumpGrain = texture2D(uMeadowDetailMap, ffClumpUv).r - 128.0 / 255.0;
    // Deep organic root-sheath AO + clump contrast + sunlit golden-straw/chartreuse blade tips
    float ffSheathAO = mix(0.56, 1.15, smoothstep(0.0, 0.50, vBladeH));
    float ffRibSignal = ffMeadowGrain * 1.65 + ffClumpGrain * 1.35 + (ffPhase - 0.5) * 0.52;
    diffuseColor.rgb *= mix(1.0, ffSheathAO, ffMeadowBlend * 0.92) * clamp(1.0 + ffRibSignal * 0.76 * ffMeadowBlend, 0.50, 1.58);
    float ffSunTip = clamp(ffRibSignal + 0.22, 0.0, 1.0) * smoothstep(0.22, 0.92, vBladeH) * ffMeadowBlend;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.48, 1.32, 0.68) + vec3(0.068, 0.076, 0.018), ffSunTip * 0.82);
    ffTipVariation += (ffMeadowGrain * 2.1 + (ffPhase - 0.5) * 0.55) * ffMeadowBlend;
  }` : ''}
  diffuseColor.rgb *= (1.0 - 0.30 * uWetness - 0.22 * uIceGlaze);
  // Heatwave/drought parched golden-straw meadow grass
  vec3 ffDryBlade = mix(diffuseColor.rgb * vec3(1.42, 1.06, 0.52) + vec3(0.04, 0.025, 0.005), vec3(0.48, 0.37, 0.18), 0.45);
  diffuseColor.rgb = mix(diffuseColor.rgb, ffDryBlade, uDroughtDust * (0.52 + 0.48 * vBladeH) * 0.82);
  // Crisp white crystalline hoarfrost on blade tips + snow burial whitening
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.92, 0.98), uFrostRime * smoothstep(0.28, 0.92, vBladeH) * 0.76);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.94, 0.98), uSnowCoverage * (0.58 + 0.42 * vBladeH) * 0.92);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor * (1.0 - 0.42 * uWetness - 0.32 * uDewSheen * vBladeH), 0.12, 0.96);
  roughnessFactor = mix(roughnessFactor, 0.03, uIceGlaze * 0.92);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
  float ffCloud = ffCloudFactor(vCloudXZ);
  reflectedLight.directDiffuse *= ffCloud;
  float ffTip = vBladeH * vBladeH;
  vec3 ffSunLit = reflectedLight.directDiffuse;
  reflectedLight.directDiffuse += ffSunLit * vec3(0.20, 0.28, 0.08) * ffTip * uTipRim ${detail ? '* ffTipVariation ' : ''}* (1.0 - uSnowCoverage * 0.85);
  if (uIceGlaze > 0.05 || uWetness > 0.25) {
    vec3 ffSkyB = mix(uSkyHorizonColor, uSkyTopColor, 0.45) * vec3(0.90, 0.96, 1.10);
    // Crisp glassy ice tip glint ONLY on blade tips (no milky flat haze over grass!)
    reflectedLight.indirectSpecular += ffSkyB * (uIceGlaze * 0.38 * ffTip + uWetness * 0.10 * ffTip) * (1.0 - uSnowCoverage);
  }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
  if (uWeatherDebugMode == 1) {
    gl_FragColor = vec4(uWetness, 0.0, 0.0, 1.0);
  } else if (uWeatherDebugMode == 3) {
    gl_FragColor = vec4(vec3(uSnowCoverage), 1.0);
  } else if (uWeatherDebugMode == 5) {
    gl_FragColor = vec4(vec3(0.2, 0.78, 1.0) * uFrostRime * (0.35 + 0.65 * vBladeH), 1.0);
  } else if (uWeatherDebugMode == 6) {
    gl_FragColor = vec4(vec3(ffCloud), 1.0);
  }`,
      );
  };
  return mat;
}

/** Build a tiny delicate 3D white-clover / wildflower cluster sprig (~7 cm tall). */
function buildWildflowerSprigGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stemCol = new THREE.Color('#47782c');
  const leafCol = new THREE.Color('#3f722a');
  const petalCol = new THREE.Color('#faf6e8');
  const centerCol = new THREE.Color('#e2b83a');

  // 3 slender arching clover stems with tiny trifoliate leaflets & delicate floret heads
  const sprigs: ReadonlyArray<{ x: number; z: number; h: number; tilt: number; yaw: number; hasFlower: boolean }> = [
    { x: 0.0, z: 0.0, h: 0.072, tilt: 0.18, yaw: 0.3, hasFlower: true },
    { x: 0.022, z: -0.014, h: 0.056, tilt: 0.26, yaw: 2.4, hasFlower: true },
    { x: -0.020, z: 0.016, h: 0.044, tilt: 0.30, yaw: 4.5, hasFlower: false },
  ];

  for (const sp of sprigs) {
    const stem = new THREE.CylinderGeometry(0.0018, 0.0024, sp.h, 4, 1);
    stem.translate(0, sp.h * 0.5, 0);
    stem.rotateZ(sp.tilt);
    stem.rotateY(sp.yaw);
    stem.translate(sp.x, 0, sp.z);
    // Encode normalized height in uv.y for rooted wind sway
    const stPos = stem.getAttribute('position');
    const stUv = new Float32Array(stPos.count * 2);
    for (let i = 0; i < stPos.count; i++) {
      stUv[i * 2 + 0] = 0.5;
      stUv[i * 2 + 1] = Math.max(0, Math.min(1, stPos.getY(i) / 0.08));
    }
    stem.setAttribute('uv', new THREE.Float32BufferAttribute(stUv, 2));
    setUniformVertexColor(stem, stemCol);
    parts.push(stem);

    // Stem tip position
    const tipX = sp.x - Math.sin(sp.tilt) * sp.h * Math.cos(sp.yaw);
    const tipY = Math.cos(sp.tilt) * sp.h;
    const tipZ = sp.z + Math.sin(sp.tilt) * sp.h * Math.sin(sp.yaw);

    if (sp.hasFlower) {
      // Delicate 5-petal cupped floret (diameter ~1.5 cm)
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2 + sp.yaw;
        const pet = new THREE.CircleGeometry(0.0052, 5);
        pet.scale(0.68, 1.35, 1);
        pet.rotateX(-Math.PI / 2 + 0.32);
        pet.rotateY(a);
        pet.translate(tipX + Math.sin(a) * 0.0052, tipY + 0.0015, tipZ + Math.cos(a) * 0.0052);
        const pPos = pet.getAttribute('position');
        const pUv = new Float32Array(pPos.count * 2);
        for (let i = 0; i < pPos.count; i++) {
          pUv[i * 2 + 0] = 0.5;
          pUv[i * 2 + 1] = Math.max(0, Math.min(1, pPos.getY(i) / 0.08));
        }
        pet.setAttribute('uv', new THREE.Float32BufferAttribute(pUv, 2));
        setUniformVertexColor(pet, petalCol);
        parts.push(pet);
      }
      const core = new THREE.IcosahedronGeometry(0.0036, 0);
      core.scale(1, 0.65, 1);
      core.translate(tipX, tipY + 0.002, tipZ);
      const cPos = core.getAttribute('position');
      const cUv = new Float32Array(cPos.count * 2);
      for (let i = 0; i < cPos.count; i++) {
        cUv[i * 2 + 0] = 0.5;
        cUv[i * 2 + 1] = Math.max(0, Math.min(1, cPos.getY(i) / 0.08));
      }
      core.setAttribute('uv', new THREE.Float32BufferAttribute(cUv, 2));
      setUniformVertexColor(core, centerCol);
      parts.push(core);
    } else {
      // 3-leaf clover head
      for (let l = 0; l < 3; l++) {
        const a = (l / 3) * Math.PI * 2 + sp.yaw;
        const lf = new THREE.CircleGeometry(0.0068, 5);
        lf.rotateX(-Math.PI / 2 + 0.16);
        lf.rotateY(a);
        lf.translate(tipX + Math.sin(a) * 0.0062, tipY, tipZ + Math.cos(a) * 0.0062);
        const lPos = lf.getAttribute('position');
        const lUv = new Float32Array(lPos.count * 2);
        for (let i = 0; i < lPos.count; i++) {
          lUv[i * 2 + 0] = 0.5;
          lUv[i * 2 + 1] = Math.max(0, Math.min(1, lPos.getY(i) / 0.08));
        }
        lf.setAttribute('uv', new THREE.Float32BufferAttribute(lUv, 2));
        setUniformVertexColor(lf, leafCol);
        parts.push(lf);
      }
    }
  }

  return safeMerge(parts, true)!;
}

function buildMeadowGrassAndFlowers(
  plan: PlanState,
  cols: number,
  rows: number,
  pondField: PondField,
  heightAt: (wx: number, wz: number) => number,
  owned: OwnedResources,
  archetypeId?: ArchetypeId | null,
): THREE.Object3D[] {
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const cellM = plan.cellM;
  const treeMulchCenters: Array<[number, number, number]> = [];
  if (archetypeId === 'orchard-food-forest') {
    for (const r of findRegions(plan, 'fruit-tree')) {
      const cx = ((r.minCx + r.maxCx + 1) * 0.5) * cellM - halfW;
      const cz = ((r.minCz + r.maxCz + 1) * 0.5) * cellM - halfH;
      const radiusM = Math.max(0.85, Math.min(1.45, Math.min(r.maxCx - r.minCx + 1, r.maxCz - r.minCz + 1) * cellM * 0.44));
      treeMulchCenters.push([cx, cz, radiusM]);
    }
  }

  // Identify open grass cells (never on paths, beds, ponds, buildings, or planted cells)
  const grassCells: Array<[number, number]> = [];
  const borderGrassCells: Array<[number, number]> = [];

  for (let cz = 0; cz < rows; cz++) {
    for (let cx = 0; cx < cols; cx++) {
      const k = `${cx},${cz}`;
      if (plan.planting[k] !== undefined) continue;
      const slug = plan.ground[k];
      if (slug !== undefined && !GRASS_ALLOWED_SLUGS.has(slug)) continue;
      // Keep slightly back from pond shoreline slope AND immediate path/bed borders
      // so zero grass blades poke into gravel or woodchip pathways up close
      if (pondField.hasPond && samplePondSdf(pondField, cx + 0.5, cz + 0.5) > -0.75) continue;
      if (treeMulchCenters.length > 0) {
        const wx = (cx + 0.5) * cellM - halfW;
        const wz = (cz + 0.5) * cellM - halfH;
        let insideMulch = false;
        for (const [mx, mz, mr] of treeMulchCenters) {
          const dx = wx - mx;
          const dz = wz - mz;
          if (dx * dx + dz * dz < mr * mr) {
            insideMulch = true;
            break;
          }
        }
        if (insideMulch) continue;
      }
      let touchesHardEdge = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ns = plan.ground[`${cx + dx},${cz + dz}`];
        if (ns && (ns === 'path-gravel' || ns === 'path-woodchip' || ns === 'path-stone' || ns === 'raised-bed' || ns === 'greenhouse' || ns === 'polytunnel' || ns === 'shed')) {
          touchesHardEdge = true;
          break;
        }
      }
      if (touchesHardEdge) continue;

      grassCells.push([cx, cz]);

      // Check if within 2 cells of a bed, path, pond, or border for natural clover clusters
      let nearEdge = false;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const) {
        const ns = plan.ground[`${cx + dx},${cz + dz}`];
        if (ns && !GRASS_ALLOWED_SLUGS.has(ns)) {
          nearEdge = true;
          break;
        }
      }
      if (nearEdge) borderGrassCells.push([cx, cz]);
    }
  }

  if (grassCells.length === 0) return [];

  const out: THREE.Object3D[] = [];
  const rand = mulberry32((plan.farmId * 2654435761) ^ (cols * 7919) ^ (rows * 104729));

  // Target 7,500-9,000 tuft instances (22,500-27,000 physical blades!), capped at 9,000 for 60fps
  const desired = Math.round(grassCells.length * 4.5);
  const tuftCount = Math.min(9000, Math.max(Math.min(grassCells.length * 6, 7500), desired));
  // Gently widen tufts on huge low-density fields (e.g. 40x24m) so turf remains full and lush
  const grassAreaM2 = grassCells.length * cellM * cellM;
  const densityPerM2 = tuftCount / Math.max(1, grassAreaM2);
  const coverageBoost = densityPerM2 < 45 ? Math.min(1.42, Math.sqrt(45 / Math.max(10, densityPerM2))) : 1.0;

  const tuftGeo = buildGrassTuftGeometry();
  const tuftMat = attachMeadowWindShader(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.34,
    }),
    'ff-meadow-grass-v1',
    0.044,
    1.0,
    true,
  );
  owned.geos.push(tuftGeo);
  owned.mats.push(tuftMat);

  const grassMesh = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
  grassMesh.name = 'MeadowGrassBlades';
  grassMesh.castShadow = false;
  grassMesh.receiveShadow = true;
  grassMesh.frustumCulled = false;
  owned.instanced.push(grassMesh);

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  for (let i = 0; i < tuftCount; i++) {
    // Cycle evenly through eligible grass cells so coverage has zero bare patches
    const cellIdx = i < grassCells.length
      ? i
      : Math.floor(rand() * grassCells.length);
    const [cx, cz] = grassCells[cellIdx]!;

    // Slight organic clumping inside cell
    const jx = (rand() + rand()) * 0.5;
    const jz = (rand() + rand()) * 0.5;
    const wx = (cx + jx) * cellM - halfW;
    const wz = (cz + jz) * cellM - halfH;
    const wy = heightAt(wx, wz) - 0.004;

    // Height range 5-11 cm (geometry base is ~9.2 cm)
    const heightScale = 0.58 + rand() * 0.64;
    const widthScale = (0.82 + rand() * 0.44) * coverageBoost;

    dummy.position.set(wx, wy, wz);
    dummy.rotation.set((rand() - 0.5) * 0.14, rand() * Math.PI * 2, (rand() - 0.5) * 0.14);
    dummy.scale.set(widthScale, heightScale, widthScale);
    dummy.updateMatrix();
    grassMesh.setMatrixAt(i, dummy.matrix);

    // Voronoi-like meadow clump hue variation (lush emerald vs warm golden-green)
    const vx = Math.floor(wx * 0.65);
    const vz = Math.floor(wz * 0.65);
    const clump = hash2f(vx, vz);
    const micro = rand();
    const r = 0.86 + clump * 0.20 + (micro - 0.5) * 0.08;
    const g = 0.92 + clump * 0.14 + (micro - 0.5) * 0.06;
    const b = 0.78 + (1 - clump) * 0.18 + (micro - 0.5) * 0.08;
    tint.setRGB(r, g, b);
    grassMesh.setColorAt(i, tint);
  }
  grassMesh.instanceMatrix.needsUpdate = true;
  if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
  out.push(grassMesh);

  // Delicate white clover & meadow wildflower sprigs (~180 along borders + light meadow scatter)
  const flowerCount = Math.min(190, Math.max(32, Math.round(grassCells.length * 0.11)));
  if (flowerCount > 0) {
    const flowerGeo = buildWildflowerSprigGeometry();
    const flowerMat = attachMeadowWindShader(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.76,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.30,
      }),
      'ff-meadow-flowers-v1',
      0.036,
      0.45,
    );
    owned.geos.push(flowerGeo);
    owned.mats.push(flowerMat);

    const flowerMesh = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
    flowerMesh.name = 'MeadowWildflowers';
    flowerMesh.castShadow = false;
    flowerMesh.receiveShadow = true;
    flowerMesh.frustumCulled = false;
    owned.instanced.push(flowerMesh);

    const flowerPalette = [
      new THREE.Color('#ffffff'), // crisp white clover
      new THREE.Color('#fff9e6'), // warm cream daisy
      new THREE.Color('#fff1c4'), // pale buttercup tint
      new THREE.Color('#f4effc'), // delicate pale lavender clover
    ];

    const preferPool = borderGrassCells.length > 0 ? borderGrassCells : grassCells;
    for (let i = 0; i < flowerCount; i++) {
      const pool = rand() < 0.74 ? preferPool : grassCells;
      const [cx, cz] = pool[Math.floor(rand() * pool.length)]!;
      const wx = (cx + 0.12 + rand() * 0.76) * cellM - halfW;
      const wz = (cz + 0.12 + rand() * 0.76) * cellM - halfH;
      const wy = heightAt(wx, wz) - 0.003;
      const s = 0.78 + rand() * 0.56;

      dummy.position.set(wx, wy, wz);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s, s * (0.85 + rand() * 0.35), s);
      dummy.updateMatrix();
      flowerMesh.setMatrixAt(i, dummy.matrix);
      flowerMesh.setColorAt(i, flowerPalette[Math.floor(rand() * flowerPalette.length)]!);
    }
    flowerMesh.instanceMatrix.needsUpdate = true;
    if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
    out.push(flowerMesh);
  }

  return out;
}

// ---------------------------------------------------------------------------
// 3. Contiguous Sculpted Western Red Cedar Raised Beds
// ---------------------------------------------------------------------------

/** Build a sculpted mounded & gently furrowed soil fill mesh for a bed region. */
function buildSculptedSoilFill(
  region: CellRegion,
  plan: PlanState,
  baseY: number,
  crownY: number,
  insetM: number,
  furrowAmpM: number,
  edgeDropM: number,
  edgeAoMin: number,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
): THREE.BufferGeometry {
  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const spanCols = region.maxCx - region.minCx + 1;
  const spanRows = region.maxCz - region.minCz + 1;
  const subPerCell = spanCols * spanRows > 160 ? 1 : 2;
  const nx = spanCols * subPerCell;
  const nz = spanRows * subPerCell;
  const longAxisX = spanCols >= spanRows;

  // Determine exact rectangular footprint; for non-rectangular regions emit quads only on owned cells
  const isRect = region.cells.length === spanCols * spanRows;
  const minWx = region.minCx * cellM - halfW + insetM;
  const maxWx = (region.maxCx + 1) * cellM - halfW - insetM;
  const minWz = region.minCz * cellM - halfH + insetM;
  const maxWz = (region.maxCz + 1) * cellM - halfH - insetM;
  const wM = Math.max(0.05, maxWx - minWx);
  const dM = Math.max(0.05, maxWz - minWz);

  const vertX = nx + 1;
  const vertZ = nz + 1;
  const positions = new Float32Array(vertX * vertZ * 3);
  const uvs = new Float32Array(vertX * vertZ * 2);
  const colors = new Float32Array(vertX * vertZ * 3);

  const cellDistToEdge = (gx: number, gz: number): number => {
    if (isRect) {
      const dx = Math.min(gx - minWx, maxWx - gx);
      const dz = Math.min(gz - minWz, maxWz - gz);
      return Math.max(0, Math.min(dx, dz));
    }
    const cx = Math.floor((gx + halfW) / cellM);
    const cz = Math.floor((gz + halfH) / cellM);
    let minEdge = cellM;
    for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      if (!region.cellSet.has(`${cx + ox},${cz + oz}`)) {
        const edgeCoord = ox !== 0
          ? (cx + (ox > 0 ? 1 : 0)) * cellM - halfW
          : (cz + (oz > 0 ? 1 : 0)) * cellM - halfH;
        const d = Math.abs((ox !== 0 ? gx : gz) - edgeCoord);
        if (d < minEdge) minEdge = d;
      }
    }
    return minEdge;
  };

  for (let iz = 0; iz < vertZ; iz++) {
    const vz = iz / nz;
    const wz = minWz + vz * dM;
    for (let ix = 0; ix < vertX; ix++) {
      const vx = ix / nx;
      const wx = minWx + vx * wM;
      const idx = iz * vertX + ix;

      const edgeDist = cellDistToEdge(wx, wz);
      const edgeT = smoothstep(0.0, Math.min(0.24, Math.min(wM, dM) * 0.35), edgeDist);

      // Gentle crown + parallel cultivation furrows along the bed's long axis
      const crossCoord = longAxisX ? wz : wx;
      const furrow = Math.sin(crossCoord * ((Math.PI * 2) / 0.34)) * furrowAmpM * edgeT;
      const clod = (valueNoise2(wx * 5.2 + 1.3, wz * 5.2 - 4.7) - 0.5) * 0.011 * edgeT;
      const dome = Math.sin(vx * Math.PI) * Math.sin(vz * Math.PI) * 0.014;
      const tOff = terrainField.isSloped ? terrainField.offsetAt(wx, wz) : 0;
      const wy = baseY + (crownY - baseY - edgeDropM) + edgeDropM * edgeT + dome + furrow + clod + tOff;

      positions[idx * 3 + 0] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;
      uvs[idx * 2 + 0] = wx / 1.1;
      uvs[idx * 2 + 1] = wz / 1.1;

      // Subtle inner-wall AO & furrow-trough shadow darkening
      const furrowShade = 0.92 + (furrow / Math.max(0.001, furrowAmpM)) * 0.08;
      const ao = (edgeAoMin + (1 - edgeAoMin) * edgeT) * furrowShade;
      colors[idx * 3 + 0] = ao;
      colors[idx * 3 + 1] = ao * 0.98;
      colors[idx * 3 + 2] = ao * 0.95;
    }
  }

  const indices: number[] = [];
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      if (!isRect) {
        const cx = region.minCx + Math.floor(ix / subPerCell);
        const cz = region.minCz + Math.floor(iz / subPerCell);
        if (!region.cellSet.has(`${cx},${cz}`)) continue;
      }
      const a = iz * vertX + ix;
      const b = a + 1;
      const c = a + vertX;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRaisedBeds(
  plan: PlanState,
  owned: OwnedResources,
  terrainField: TerrainElevationField,
): THREE.Object3D[] {
  const regions = findRegions(plan, 'raised-bed');
  if (regions.length === 0) return [];

  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const gradeY = outdoorGradeY(cellM);
  const isSloped = terrainField.isSloped;

  const anchorDrop = 0.03;
  const plankThick = 0.048;
  const wallInset = 0.028; // sits cleanly inside bed cell edge so adjacent walkways stay wide
  const capHeight = 0.036;
  const capWidth = 0.112;
  const capOverhang = 0.024;
  const postSize = 0.092;

  const tiers = 3;
  const tierGap = 0.004;

  const cedarGeos: THREE.BufferGeometry[] = [];
  const steelGeos: THREE.BufferGeometry[] = [];
  const soilGeos: THREE.BufferGeometry[] = [];
  const dripGeos: THREE.BufferGeometry[] = [];

  const cedarTones = [
    new THREE.Color('#c8a789'),
    new THREE.Color('#d6b697'),
    new THREE.Color('#be9a7b'),
    new THREE.Color('#d0ae8d'),
  ];
  const postTone = new THREE.Color('#b59071');
  const capTone = new THREE.Color('#dab99a');
  const skirtTone = new THREE.Color('#8f7056');

  for (let ri = 0; ri < regions.length; ri++) {
    const region = regions[ri]!;
    const runs = extractBoundaryRuns(region);

    // Measure min/max terrain offset across region perimeter so beds never float on hillsides.
    let bedOffset = 0;
    let minPerimOffset = 0;
    if (isSloped) {
      let maxOff = -Infinity;
      let minOff = Infinity;
      const samplePt = (wx: number, wz: number) => {
        const o = terrainField.offsetAt(wx, wz);
        if (o > maxOff) maxOff = o;
        if (o < minOff) minOff = o;
      };
      samplePt(((region.minCx + region.maxCx + 1) * 0.5) * cellM - halfW, ((region.minCz + region.maxCz + 1) * 0.5) * cellM - halfH);
      for (const [cx, cz] of region.cells) {
        samplePt((cx + 0.5) * cellM - halfW, (cz + 0.5) * cellM - halfH);
      }
      samplePt(region.minCx * cellM - halfW, region.minCz * cellM - halfH);
      samplePt((region.maxCx + 1) * cellM - halfW, region.minCz * cellM - halfH);
      samplePt(region.minCx * cellM - halfW, (region.maxCz + 1) * cellM - halfH);
      samplePt((region.maxCx + 1) * cellM - halfW, (region.maxCz + 1) * cellM - halfH);
      bedOffset = Number.isFinite(maxOff) ? maxOff : 0;
      minPerimOffset = Number.isFinite(minOff) ? minOff : 0;
    }

    const baseY = gradeY + bedOffset - anchorDrop;
    const rimTopY = gradeY + bedOffset + RAISED_BED_RIM_HEIGHT_M;
    const soilTopY = gradeY + bedOffset + RAISED_BED_SOIL_LIFT_M;
    const boardTopY = rimTopY - capHeight;
    const boardSpanY = boardTopY - baseY;
    const tierH = (boardSpanY - tierGap * (tiers - 1)) / tiers;
    const skirtBottomY = isSloped ? gradeY + minPerimOffset - 0.08 : baseY;
    const needSkirt = isSloped && skirtBottomY < baseY - 0.005;

    // Track corner vertices where orthogonal walls meet (grid corner keys "gx,gz")
    const cornerSides = new Map<string, { gx: number; gz: number; dirs: Set<'N' | 'S' | 'W' | 'E'> }>();
    const touchCorner = (gx: number, gz: number, side: 'N' | 'S' | 'W' | 'E') => {
      const k = `${gx},${gz}`;
      let rec = cornerSides.get(k);
      if (!rec) {
        rec = { gx, gz, dirs: new Set() };
        cornerSides.set(k, rec);
      }
      rec.dirs.add(side);
    };

    for (let runIdx = 0; runIdx < runs.length; runIdx++) {
      const run = runs[runIdx]!;
      const horiz = run.side === 'N' || run.side === 'S';
      const runLenM = (run.end - run.start) * cellM;
      const midAlong = ((run.start + run.end) * 0.5) * cellM - (horiz ? halfW : halfH);
      const edgeCoord = run.fixed * cellM - (horiz ? halfH : halfW);
      const inwardSign = run.side === 'N' || run.side === 'W' ? 1 : -1;
      const wallCenterFixed = edgeCoord + inwardSign * (wallInset + plankThick * 0.5);

      if (horiz) {
        touchCorner(run.start, run.fixed, run.side);
        touchCorner(run.end, run.fixed, run.side);
      } else {
        touchCorner(run.fixed, run.start, run.side);
        touchCorner(run.fixed, run.end, run.side);
      }

      // 3 horizontally stacked beveled cedar plank tiers
      const plankLen = Math.max(0.06, runLenM - wallInset * 2);
      for (let t = 0; t < tiers; t++) {
        const py = baseY + tierH * 0.5 + t * (tierH + tierGap);
        const uOff = hash2f(ri * 17 + runIdx, t * 13) * 1.7;
        const vOff = t * 0.31;
        const plank = horiz
          ? makePlankBox(plankLen, tierH, plankThick, 'x', 1.15, 0.38, uOff, vOff)
          : makePlankBox(plankThick, tierH, plankLen, 'z', 1.15, 0.38, uOff, vOff);
        plank.translate(
          horiz ? midAlong : wallCenterFixed,
          py,
          horiz ? wallCenterFixed : midAlong,
        );
        // Subtle bevel-shadow tone variation across the 3 stacked planks
        const tone = cedarTones[(ri + runIdx + t) % cedarTones.length]!.clone();
        if (t === 0) tone.multiplyScalar(0.88); // ground moisture darkening at bottom plank
        setUniformVertexColor(plank, tone);
        cedarGeos.push(plank);

        // Crisp recessed bevel shadow strip on outer plank seam
        if (t < tiers - 1) {
          const seam = horiz
            ? makePlankBox(plankLen - 0.01, tierGap * 1.4, plankThick * 0.72, 'x')
            : makePlankBox(plankThick * 0.72, tierGap * 1.4, plankLen - 0.01, 'z');
          seam.translate(
            horiz ? midAlong : wallCenterFixed,
            py + tierH * 0.5 + tierGap * 0.5,
            horiz ? wallCenterFixed : midAlong,
          );
          setUniformVertexColor(seam, new THREE.Color('#5a422e'));
          cedarGeos.push(seam);
        }
      }

      // Wide 11 cm chamfered overhanging top cap rail
      const capLen = runLenM + capOverhang * 2 - wallInset * 2;
      const capCenterFixed = wallCenterFixed - inwardSign * (capOverhang * 0.35 - (capWidth - plankThick) * 0.12);
      const capMainH = capHeight * 0.76;
      const capBevelH = capHeight * 0.24;

      const capMain = horiz
        ? makePlankBox(capLen, capMainH, capWidth, 'x', 1.2, 0.45, ri * 0.4, runIdx * 0.27)
        : makePlankBox(capWidth, capMainH, capLen, 'z', 1.2, 0.45, ri * 0.4, runIdx * 0.27);
      capMain.translate(
        horiz ? midAlong : capCenterFixed,
        boardTopY + capMainH * 0.5,
        horiz ? capCenterFixed : midAlong,
      );
      setUniformVertexColor(capMain, capTone);
      cedarGeos.push(capMain);

      // Subtle chamfered crown strip on top of cap rail catches sky highlight
      const capCrown = horiz
        ? makePlankBox(capLen - 0.014, capBevelH, capWidth - 0.014, 'x', 1.2, 0.45, ri * 0.4, runIdx * 0.27)
        : makePlankBox(capWidth - 0.014, capBevelH, capLen - 0.014, 'z', 1.2, 0.45, ri * 0.4, runIdx * 0.27);
      capCrown.translate(
        horiz ? midAlong : capCenterFixed,
        boardTopY + capMainH + capBevelH * 0.5,
        horiz ? capCenterFixed : midAlong,
      );
      setUniformVertexColor(capCrown, capTone.clone().multiplyScalar(1.06));
      cedarGeos.push(capCrown);

      // Intermediate vertical brace posts on extra-long walls (> 3.2 m)
      if (runLenM > 3.2) {
        const braceCount = Math.floor(runLenM / 2.6);
        for (let b = 1; b <= braceCount; b++) {
          const frac = b / (braceCount + 1);
          const along = (run.start * cellM - (horiz ? halfW : halfH)) + frac * runLenM;
          const post = makePlankBox(postSize * 0.85, boardSpanY, postSize * 0.85, 'y', 1.1, 0.36, b * 0.3, 0);
          post.translate(
            horiz ? along : wallCenterFixed + inwardSign * 0.012,
            baseY + boardSpanY * 0.5,
            horiz ? wallCenterFixed + inwardSign * 0.012 : along,
          );
          setUniformVertexColor(post, postTone);
          cedarGeos.push(post);
        }
      }

      // Cedar foundation skirt below downhill walls on sloped terrain so corners never float
      if (needSkirt) {
        const skirtH = baseY - skirtBottomY;
        const skirt = horiz
          ? makePlankBox(plankLen, skirtH, plankThick * 0.96, 'x', 1.15, 0.38, ri * 0.3, runIdx * 0.19)
          : makePlankBox(plankThick * 0.96, skirtH, plankLen, 'z', 1.15, 0.38, ri * 0.3, runIdx * 0.19);
        skirt.translate(
          horiz ? midAlong : wallCenterFixed,
          skirtBottomY + skirtH * 0.5,
          horiz ? wallCenterFixed : midAlong,
        );
        setUniformVertexColor(skirt, skirtTone);
        cedarGeos.push(skirt);
      }
    }

    // Stout 9 cm x 9 cm corner posts + matte dark-galvanized steel corner L-brackets & bolts
    for (const c of cornerSides.values()) {
      const hasN = c.dirs.has('N');
      const hasS = c.dirs.has('S');
      const hasW = c.dirs.has('W');
      const hasE = c.dirs.has('E');
      if (!((hasN || hasS) && (hasW || hasE))) continue;

      const inX = hasW ? 1 : -1;
      const inZ = hasN ? 1 : -1;
      const px = c.gx * cellM - halfW + inX * (wallInset + postSize * 0.38);
      const pz = c.gz * cellM - halfH + inZ * (wallInset + postSize * 0.38);

      const post = makePlankBox(postSize, boardSpanY, postSize, 'y', 1.1, 0.36, c.gx * 0.21, c.gz * 0.37);
      post.translate(px, baseY + boardSpanY * 0.5, pz);
      setUniformVertexColor(post, postTone);
      cedarGeos.push(post);

      // Determine whether this corner is an exposed convex outer corner for L-brackets
      const outerCellX = hasW ? c.gx - 1 : c.gx;
      const outerCellZ = hasN ? c.gz - 1 : c.gz;
      const isOuterConvex = !region.cellSet.has(`${outerCellX},${outerCellZ}`);
      if (isOuterConvex) {
        const wingLen = 0.115;
        const wingH = 0.056;
        const plateT = 0.006;
        const outerX = px - inX * (postSize * 0.5 + plateT * 0.5);
        const outerZ = pz - inZ * (postSize * 0.5 + plateT * 0.5);

        for (const fracY of [0.28, 0.72]) {
          const by = baseY + boardSpanY * fracY;
          // L-bracket wing along X
          const wX = new THREE.BoxGeometry(wingLen, wingH, plateT);
          wX.translate(outerX + inX * (wingLen * 0.5 - plateT * 0.5), by, outerZ);
          steelGeos.push(wX);
          // L-bracket wing along Z
          const wZ = new THREE.BoxGeometry(plateT, wingH, wingLen);
          wZ.translate(outerX, by, outerZ + inZ * (wingLen * 0.5 - plateT * 0.5));
          steelGeos.push(wZ);

          // Lag bolt heads proud on both bracket wings
          for (const dAlong of [0.042, 0.088]) {
            const boltX = new THREE.CylinderGeometry(0.007, 0.007, 0.008, 6);
            boltX.rotateX(Math.PI / 2);
            boltX.translate(outerX + inX * dAlong, by, outerZ - inZ * 0.005);
            steelGeos.push(boltX);

            const boltZ = new THREE.CylinderGeometry(0.007, 0.007, 0.008, 6);
            boltZ.rotateZ(Math.PI / 2);
            boltZ.translate(outerX - inX * 0.005, by, outerZ + inZ * dAlong);
            steelGeos.push(boltZ);
          }
        }
      }
    }

    // Sculpted mounded & furrowed garden loam filling the bed interior cleanly into timber walls
    const soilGeo = buildSculptedSoilFill(
      region,
      plan,
      gradeY + bedOffset,
      soilTopY,
      wallInset + plankThick * 0.35, // extends slightly inside plank thickness -> zero gap!
      0.012,
      0.026,
      0.56,
    );
    soilGeos.push(soilGeo);

    // Subtle 16 mm matte-black poly drip-tape irrigation lines along contiguous occupied runs
    const spanX = (region.maxCx - region.minCx + 1) * cellM;
    const spanZ = (region.maxCz - region.minCz + 1) * cellM;
    const isRect = region.cells.length === (region.maxCx - region.minCx + 1) * (region.maxCz - region.minCz + 1);
    if (isRect && Math.max(spanX, spanZ) >= 0.75 && Math.min(spanX, spanZ) >= 0.45) {
      const longX = spanX >= spanZ;
      const minX = region.minCx * cellM - halfW + wallInset + plankThick + 0.06;
      const maxX = (region.maxCx + 1) * cellM - halfW - wallInset - plankThick - 0.06;
      const minZ = region.minCz * cellM - halfH + wallInset + plankThick + 0.06;
      const maxZ = (region.maxCz + 1) * cellM - halfH - wallInset - plankThick - 0.06;
      const len = Math.max(0.2, (longX ? maxX - minX : maxZ - minZ));
      const crossSpan = longX ? maxZ - minZ : maxX - minX;
      const lineCount = crossSpan >= 0.9 ? 2 : 1;
      const midX = (minX + maxX) * 0.5;
      const midZ = (minZ + maxZ) * 0.5;
      const tapeY = soilTopY + 0.008;
      for (let li = 0; li < lineCount; li++) {
        const frac = lineCount === 1 ? 0 : (li === 0 ? -0.24 : 0.24);
        const tape = new THREE.CylinderGeometry(0.008, 0.008, len, 5);
        if (longX) {
          tape.rotateZ(Math.PI / 2);
          tape.translate(midX, tapeY, midZ + frac * crossSpan);
        } else {
          tape.rotateX(Math.PI / 2);
          tape.translate(midX + frac * crossSpan, tapeY, midZ);
        }
        dripGeos.push(tape);
      }
      // Cross-header connector manifold at one end of the bed
      if (lineCount === 2) {
        const headerLen = crossSpan * 0.48 + 0.04;
        const hdr = new THREE.CylinderGeometry(0.010, 0.010, headerLen, 5);
        if (longX) {
          hdr.rotateX(Math.PI / 2);
          hdr.translate(minX, tapeY, midZ);
        } else {
          hdr.rotateZ(Math.PI / 2);
          hdr.translate(midX, tapeY, minZ);
        }
        dripGeos.push(hdr);
      }
    }
  }

  const out: THREE.Object3D[] = [];

  const mergedCedar = safeMerge(cedarGeos, true);
  if (mergedCedar) {
    const cedarMat = attachStructureWeatherShader(
      createPbrMaterial('cedar', {
        color: 0xffffff,
        roughness: 0.84,
        normalScale: 0.9,
        envMapIntensity: 0.38,
      }),
      { porosity: 0.88, snowCapScale: 1.0, cacheId: 'raised-bed-cedar' },
    );
    cedarMat.vertexColors = true;
    owned.geos.push(mergedCedar);
    owned.mats.push(cedarMat);
    const cedarMesh = new THREE.Mesh(mergedCedar, cedarMat);
    cedarMesh.name = 'RaisedBedCedar';
    cedarMesh.castShadow = true;
    cedarMesh.receiveShadow = true;
    out.push(cedarMesh);
  }

  const mergedSteel = safeMerge(steelGeos, false);
  if (mergedSteel) {
    const steelMat = attachStructureWeatherShader(
      new THREE.MeshStandardMaterial({
        color: 0x333940,
        metalness: 0.74,
        roughness: 0.38,
        envMapIntensity: 0.92,
      }),
      { porosity: 0.18, snowCapScale: 0.65, cacheId: 'raised-bed-hardware' },
    );
    owned.geos.push(mergedSteel);
    owned.mats.push(steelMat);
    const steelMesh = new THREE.Mesh(mergedSteel, steelMat);
    steelMesh.name = 'RaisedBedHardware';
    steelMesh.castShadow = true;
    steelMesh.receiveShadow = true;
    out.push(steelMesh);
  }

  const mergedSoil = safeMerge(soilGeos, true);
  if (mergedSoil) {
    const soilMat = attachStructureWeatherShader(
      createPbrMaterial('soil', {
        color: 0x867260,
        roughness: 0.94,
        normalScale: 1.05,
        envMapIntensity: 0.24,
      }),
      { porosity: 0.96, snowCapScale: 1.0, cacheId: 'raised-bed-soil', worldSpaceNoise: true },
    );
    soilMat.vertexColors = true;
    owned.geos.push(mergedSoil);
    owned.mats.push(soilMat);
    const soilMesh = new THREE.Mesh(mergedSoil, soilMat);
    soilMesh.name = 'RaisedBedSoil';
    soilMesh.castShadow = false;
    soilMesh.receiveShadow = true;
    out.push(soilMesh);
  }

  const mergedDrip = safeMerge(dripGeos, false);
  if (mergedDrip) {
    const dripMat = attachStructureWeatherShader(
      new THREE.MeshStandardMaterial({
        color: 0x202428,
        roughness: 0.62,
        metalness: 0.06,
        envMapIntensity: 0.35,
      }),
      { porosity: 0.30, snowCapScale: 0.95, cacheId: 'raised-bed-drip' },
    );
    owned.geos.push(mergedDrip);
    owned.mats.push(dripMat);
    const dripMesh = new THREE.Mesh(mergedDrip, dripMat);
    dripMesh.name = 'RaisedBedDripLines';
    dripMesh.castShadow = false;
    dripMesh.receiveShadow = true;
    out.push(dripMesh);
  }

  return out;
}

// ---------------------------------------------------------------------------
// 4. Sculpted In-Ground Beds (Furrowed Loam Mound + Low Rustic Cedar Edging)
// ---------------------------------------------------------------------------

function buildIngroundBeds(
  plan: PlanState,
  owned: OwnedResources,
  terrainField: TerrainElevationField,
): THREE.Object3D[] {
  const regions = findRegions(plan, 'inground-bed');
  if (regions.length === 0) return [];

  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const gradeY = outdoorGradeY(cellM);
  const crownY = gradeY + INGROUND_BED_SOIL_LIFT_M;
  const isSloped = terrainField.isSloped;

  const edgeThick = 0.056;
  const edgeAboveH = 0.072;
  const edgeBelowH = 0.025;
  const edgeTotalH = edgeAboveH + edgeBelowH;

  const soilGeos: THREE.BufferGeometry[] = [];
  const timberGeos: THREE.BufferGeometry[] = [];
  const rusticTone = new THREE.Color('#a6876b');
  const stakeTone = new THREE.Color('#8e7056');

  for (let ri = 0; ri < regions.length; ri++) {
    const region = regions[ri]!;
    const runs = extractBoundaryRuns(region);

    // Furrowed raised loam mound rising cleanly from gradeY to gradeY + INGROUND_BED_SOIL_LIFT_M
    const soilGeo = buildSculptedSoilFill(
      region,
      plan,
      gradeY,
      crownY,
      0.03,
      0.017,
      INGROUND_BED_SOIL_LIFT_M * 0.82,
      0.66,
      terrainField,
    );
    soilGeos.push(soilGeo);

    // Low rustic 7 cm cedar timber border edging & corner pegs
    const cornerSet = new Set<string>();
    for (let runIdx = 0; runIdx < runs.length; runIdx++) {
      const run = runs[runIdx]!;
      const horiz = run.side === 'N' || run.side === 'S';
      const runLenM = (run.end - run.start) * cellM;
      const midAlong = ((run.start + run.end) * 0.5) * cellM - (horiz ? halfW : halfH);
      const edgeCoord = run.fixed * cellM - (horiz ? halfH : halfW);
      const inwardSign = run.side === 'N' || run.side === 'W' ? 1 : -1;
      const fixedPos = edgeCoord + inwardSign * (edgeThick * 0.5 + 0.012);

      const timber = horiz
        ? makePlankBox(runLenM, edgeTotalH, edgeThick, 'x', 1.0, 0.34, ri * 0.5, runIdx * 0.21)
        : makePlankBox(edgeThick, edgeTotalH, runLenM, 'z', 1.0, 0.34, ri * 0.5, runIdx * 0.21);
      timber.translate(
        horiz ? midAlong : fixedPos,
        gradeY - edgeBelowH + edgeTotalH * 0.5,
        horiz ? fixedPos : midAlong,
      );
      if (isSloped) {
        const tp = timber.getAttribute('position');
        for (let vi = 0; vi < tp.count; vi++) {
          tp.setY(vi, tp.getY(vi) + terrainField.offsetAt(tp.getX(vi), tp.getZ(vi)));
        }
        timber.computeVertexNormals();
      }
      setUniformVertexColor(timber, rusticTone);
      timberGeos.push(timber);

      const c1 = horiz ? `${run.start},${run.fixed}` : `${run.fixed},${run.start}`;
      const c2 = horiz ? `${run.end},${run.fixed}` : `${run.fixed},${run.end}`;
      for (const ck of [c1, c2]) {
        if (cornerSet.has(ck)) continue;
        cornerSet.add(ck);
        const [gx, gz] = parseKey(ck);
        const px = gx * cellM - halfW;
        const pz = gz * cellM - halfH;
        const pOff = isSloped ? terrainField.offsetAt(px, pz) : 0;
        const peg = makePlankBox(0.044, edgeTotalH + 0.022, 0.044, 'y', 0.8, 0.3, gx * 0.17, gz * 0.23);
        peg.translate(
          px,
          gradeY + pOff - edgeBelowH + (edgeTotalH + 0.022) * 0.5,
          pz,
        );
        setUniformVertexColor(peg, stakeTone);
        timberGeos.push(peg);
      }
    }
  }

  const out: THREE.Object3D[] = [];

  const mergedSoil = safeMerge(soilGeos, true);
  if (mergedSoil) {
    const soilMat = attachStructureWeatherShader(
      createPbrMaterial('soil', {
        color: 0x826d5a,
        roughness: 0.95,
        normalScale: 1.1,
        envMapIntensity: 0.22,
      }),
      { porosity: 0.96, snowCapScale: 1.0, cacheId: 'inground-bed-soil' },
    );
    soilMat.vertexColors = true;
    owned.geos.push(mergedSoil);
    owned.mats.push(soilMat);
    const mesh = new THREE.Mesh(mergedSoil, soilMat);
    mesh.name = 'IngroundBedSoil';
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    out.push(mesh);
  }

  const mergedTimber = safeMerge(timberGeos, true);
  if (mergedTimber) {
    const timberMat = attachStructureWeatherShader(
      createPbrMaterial('cedar', {
        color: 0xffffff,
        roughness: 0.88,
        normalScale: 0.85,
        envMapIntensity: 0.32,
      }),
      { porosity: 0.88, snowCapScale: 1.0, cacheId: 'inground-bed-edging' },
    );
    timberMat.vertexColors = true;
    owned.geos.push(mergedTimber);
    owned.mats.push(timberMat);
    const mesh = new THREE.Mesh(mergedTimber, timberMat);
    mesh.name = 'IngroundBedEdging';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    out.push(mesh);
  }

  return out;
}

// ---------------------------------------------------------------------------
// 5. Natural River-Stone Pond Bank Boulders, Cattail Reeds & Floating Lilies
// ---------------------------------------------------------------------------

/** Build one perturbed organic river cobble with mossy olive underside & sunlit granite top. */
function buildRiverBoulderGeometry(seed: number): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(0.5, 1);
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  const pos = geo.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const colors = new Float32Array(pos.count * 3);

  const mossCol = new THREE.Color('#384a2c');
  const stoneMid = new THREE.Color('#64665c');
  const stoneTop = new THREE.Color('#8a887d');
  const tmp = new THREE.Color();

  const p1 = seed * 3.17;
  const p2 = seed * 5.71;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    // Deterministic smooth lump perturbation
    const n = 1.0
      + 0.16 * Math.sin(x * 5.2 + p1) * Math.cos(z * 4.8 - p2)
      + 0.10 * Math.cos(y * 6.4 + x * 3.1 + p2);
    x *= n;
    y *= n * 0.62; // naturally flattened river cobble
    z *= n;
    pos.setXYZ(i, x, y, z);
    uv[i * 2 + 0] = x * 1.4 + 0.5;
    uv[i * 2 + 1] = z * 1.4 + 0.5;

    const h01 = smoothstep(-0.30, 0.28, y);
    if (h01 < 0.45) tmp.copy(mossCol).lerp(stoneMid, h01 / 0.45);
    else tmp.copy(stoneMid).lerp(stoneTop, (h01 - 0.45) / 0.55);
    colors[i * 3 + 0] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Build a slender arching shoreline sedge/reed blade with height encoded in uv.y. */
function makeArchingReedBlade(
  height: number,
  width: number,
  arch: number,
  yaw: number,
  ox: number,
  oz: number,
): THREE.BufferGeometry {
  const segs = 4;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const c0 = new THREE.Color('#2c4d20');
  const c1 = new THREE.Color('#5a8c36');
  const c2 = new THREE.Color('#8cb54a');
  const tmp = new THREE.Color();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const y = t * height;
    const bend = t * t * arch;
    const hw = width * 0.5 * (1 - t * 0.88);
    if (t < 0.5) tmp.copy(c0).lerp(c1, t * 2);
    else tmp.copy(c1).lerp(c2, (t - 0.5) * 2);

    if (i === segs) {
      positions.push(ox - s * bend, y, oz + c * bend);
      uvs.push(0.5, t);
      colors.push(tmp.r, tmp.g, tmp.b);
    } else {
      for (const side of [-1, 1] as const) {
        const lx = side * hw;
        positions.push(ox + c * lx - s * bend, y, oz + s * lx + c * bend);
        uvs.push(side < 0 ? 0 : 1, t);
        colors.push(tmp.r, tmp.g, tmp.b);
      }
    }
  }

  for (let i = 0; i < segs - 1; i++) {
    const a = i * 2;
    indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const tipBase = (segs - 1) * 2;
  indices.push(tipBase, tipBase + 1, tipBase + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a circular notched floating water-lily pad with radial emerald-to-chartreuse tint. */
function makeLilyPadGeometry(radius: number, yaw: number): THREE.BufferGeometry {
  const segs = 14;
  const notchHalf = 0.22; // classic V-notch opening
  const startAngle = notchHalf;
  const sweep = Math.PI * 2 - notchHalf * 2;

  const positions: number[] = [0, 0.001, 0];
  const uvs: number[] = [0.5, 0.5];
  const colors: number[] = [];
  const indices: number[] = [];

  const centerCol = new THREE.Color('#2c6626');
  const edgeCol = new THREE.Color('#5a9838');
  colors.push(centerCol.r, centerCol.g, centerCol.b);

  for (let i = 0; i <= segs; i++) {
    const a = yaw + startAngle + (i / segs) * sweep;
    const rMod = radius * (0.95 + 0.05 * Math.sin(i * 2.1));
    const x = Math.cos(a) * rMod;
    const z = Math.sin(a) * rMod;
    positions.push(x, 0.004, z); // subtle upturned outer lip
    uvs.push(0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5);
    colors.push(edgeCol.r, edgeCol.g, edgeCol.b);
    if (i > 0) {
      // +Y upward winding in XZ (cos, sin goes clockwise around +Y, so (0, i+1, i) faces +Y)
      indices.push(0, i + 1, i);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Build a delicate multi-layered pale cream/blush water-lily lotus blossom. */
function makeLotusBlossomGeometry(scale: number, blush: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const outerCol = new THREE.Color(blush ? '#f5d4db' : '#f7f2e4');
  const innerCol = new THREE.Color(blush ? '#fae8ec' : '#fffdf5');
  const stamenCol = new THREE.Color('#e8b82c');

  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 7 : 5;
    const len = (ring === 0 ? 0.036 : 0.026) * scale;
    const wid = (ring === 0 ? 0.015 : 0.012) * scale;
    const tilt = ring === 0 ? 0.42 : 0.78;
    const col = ring === 0 ? outerCol : innerCol;

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.35;
      const pet = new THREE.ConeGeometry(wid * 0.5, len, 4);
      pet.scale(1.0, 1.0, 0.32);
      pet.translate(0, len * 0.5, 0);
      pet.rotateX(Math.PI * 0.5 - tilt);
      pet.rotateY(a);
      pet.translate(0, 0.005, 0);
      setUniformVertexColor(pet, col);
      parts.push(pet);
    }
  }

  const center = new THREE.SphereGeometry(0.009 * scale, 6, 4);
  center.scale(1, 0.7, 1);
  center.translate(0, 0.014 * scale, 0);
  setUniformVertexColor(center, stamenCol);
  parts.push(center);

  return safeMerge(parts, true)!;
}

/** Build dark ramial woodchip mulch donut rings beneath orchard fruit-tree canopies. */
function buildOrchardMulchRings(
  plan: PlanState,
  heightAt: (wx: number, wz: number) => number,
  owned: OwnedResources,
): THREE.Object3D[] {
  const regions = findRegions(plan, 'fruit-tree');
  if (regions.length === 0) return [];
  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const geos: THREE.BufferGeometry[] = [];
  const toneA = new THREE.Color('#6b4d34');
  const toneB = new THREE.Color('#4f3723');

  for (let ri = 0; ri < regions.length; ri++) {
    const r = regions[ri]!;
    const cx = ((r.minCx + r.maxCx + 1) * 0.5) * cellM - halfW;
    const cz = ((r.minCz + r.maxCz + 1) * 0.5) * cellM - halfH;
    const outerR = Math.max(0.85, Math.min(1.42, Math.min(r.maxCx - r.minCx + 1, r.maxCz - r.minCz + 1) * cellM * 0.44));
    const innerR = 0.16;
    const segs = 22;
    const rings = 3; // inner collar -> crest -> tapered outer edge
    const positions: number[] = [];
    const uvs: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const colTmp = new THREE.Color();

    for (let j = 0; j < rings; j++) {
      const f = j / (rings - 1);
      const radBase = innerR + (outerR - innerR) * f;
      const lift = j === 0 ? 0.012 : j === 1 ? 0.048 : 0.002;
      colTmp.copy(toneB).lerp(toneA, j === 1 ? 0.85 : 0.35);
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const wobble = 1 + (valueNoise2(Math.cos(a) * 2.1 + ri * 3.7, Math.sin(a) * 2.1 - ri * 1.9) - 0.5) * 0.14;
        const rad = radBase * (j === 0 ? 1 : wobble);
        const wx = cx + Math.cos(a) * rad;
        const wz = cz + Math.sin(a) * rad;
        const wy = heightAt(wx, wz) + lift;
        positions.push(wx, wy, wz);
        uvs.push(wx / 0.85, wz / 0.85);
        colors.push(colTmp.r, colTmp.g, colTmp.b);
      }
    }
    const stride = segs + 1;
    for (let j = 0; j < rings - 1; j++) {
      for (let i = 0; i < segs; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        // +Y upward winding in XZ (angle advances clockwise around +Y, so (a, b, c) faces +Y)
        indices.push(a, b, c, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    geos.push(geo);
  }

  const merged = safeMerge(geos, true);
  if (!merged) return [];
  const mat = attachStructureWeatherShader(
    createPbrMaterial('mulch', {
      color: 0xffffff,
      roughness: 0.92,
      normalScale: 1.15,
      envMapIntensity: 0.24,
    }),
    { porosity: 0.94, snowCapScale: 0.95, cacheId: 'orchard-mulch-ring', worldSpaceNoise: true },
  );
  mat.vertexColors = true;
  owned.geos.push(merged);
  owned.mats.push(mat);
  const mesh = new THREE.Mesh(merged, mat);
  mesh.name = 'OrchardMulchRings';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return [mesh];
}

/**
 * Commercial HDPE geomembrane pond liner curb, Monk Drain outlet sluice box,
 * PVC inlet standpipe + ball valve, galvanized perimeter bird-netting posts
 * with overhead tension cables, and paddlewheel mooring posts.
 * Strictly gated to `archetypeId === 'aquaculture-pond'` so ornamental ponds
 * keep their river boulders, reeds, and lotus blossoms.
 */
function buildAquaculturePondFeatures(
  plan: PlanState,
  regions: CellRegion[],
  heightAt: (wx: number, wz: number) => number,
  owned: OwnedResources,
  terrainField: TerrainElevationField,
): THREE.Object3D[] {
  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const gradeY = outdoorGradeY(cellM);
  const baseWaterY = waterSurfaceLayout(cellM).baseY;
  const isSloped = terrainField.isSloped;

  const hdpeGeos: THREE.BufferGeometry[] = [];
  const concreteGeos: THREE.BufferGeometry[] = [];
  const galvGeos: THREE.BufferGeometry[] = [];
  const pvcGeos: THREE.BufferGeometry[] = [];
  const accentRedGeos: THREE.BufferGeometry[] = [];
  const timberGeos: THREE.BufferGeometry[] = [];
  const cobbleGeos: THREE.BufferGeometry[] = [];
  const rand = mulberry32((plan.farmId * 2654435761) ^ 0x17b2c3);

  for (const region of regions) {
    const runs = extractBoundaryRuns(region);
    const minWx = region.minCx * cellM - halfW;
    const maxWx = (region.maxCx + 1) * cellM - halfW;
    const minWz = region.minCz * cellM - halfH;
    const maxWz = (region.maxCz + 1) * cellM - halfH;
    const centerWx = (minWx + maxWx) * 0.5;
    const centerWz = (minWz + maxWz) * 0.5;
    const regionOff = isSloped ? terrainField.offsetAt(centerWx, centerWz) : 0;
    const curbTopY = gradeY + regionOff + 0.055;
    const waterY = baseWaterY + regionOff;

    // 1. Weathered timber retention curb + softened slate HDPE inner bank apron + mossy edge cobbles
    for (const run of runs) {
      const horiz = run.side === 'N' || run.side === 'S';
      const runLenM = (run.end - run.start) * cellM + 0.24;
      const midAlong = ((run.start + run.end) * 0.5) * cellM - (horiz ? halfW : halfH);
      const edgeCoord = run.fixed * cellM - (horiz ? halfH : halfW);
      const outSign = run.side === 'N' || run.side === 'W' ? -1 : 1;

      // Softened slate-charcoal HDPE inner anchor cap tucked inside the timber curb
      const capW = horiz ? runLenM - 0.12 : 0.22;
      const capD = horiz ? 0.22 : runLenM - 0.12;
      const cap = new THREE.BoxGeometry(capW, 0.052, capD);
      cap.translate(
        horiz ? midAlong : edgeCoord + outSign * 0.06,
        curbTopY - 0.036,
        horiz ? edgeCoord + outSign * 0.06 : midAlong,
      );
      hdpeGeos.push(cap);

      // Sloped inner HDPE liner bank skirt descending cleanly into the water column
      const skirtW = horiz ? runLenM - 0.10 : 0.28;
      const skirtD = horiz ? 0.28 : runLenM - 0.10;
      const skirt = new THREE.BoxGeometry(skirtW, 0.026, skirtD);
      if (horiz) skirt.rotateX(-outSign * 0.42);
      else skirt.rotateZ(outSign * 0.42);
      skirt.translate(
        horiz ? midAlong : edgeCoord - outSign * 0.11,
        (curbTopY + waterY - 0.04) * 0.5,
        horiz ? edgeCoord - outSign * 0.11 : midAlong,
      );
      hdpeGeos.push(skirt);

      // Weathered cedar/treated embankment retention curb framing the outer bank
      const curbW = horiz ? runLenM + 0.14 : 0.18;
      const curbD = horiz ? 0.18 : runLenM + 0.14;
      const timberCurb = new THREE.BoxGeometry(curbW, 0.115, curbD);
      timberCurb.translate(
        horiz ? midAlong : edgeCoord + outSign * 0.24,
        curbTopY - 0.024,
        horiz ? edgeCoord + outSign * 0.24 : midAlong,
      );
      timberGeos.push(timberCurb);

      // Periodic extruded heat-weld HDPE liner seam strips every ~2.2 m
      const seamCount = Math.max(1, Math.floor((run.end - run.start) * cellM / 2.2));
      for (let si = 1; si <= seamCount; si++) {
        const frac = si / (seamCount + 1);
        const along = (run.start * cellM - (horiz ? halfW : halfH)) + frac * (run.end - run.start) * cellM;
        const seam = new THREE.BoxGeometry(horiz ? 0.024 : 0.24, 0.012, horiz ? 0.24 : 0.024);
        seam.translate(
          horiz ? along : edgeCoord + outSign * 0.06,
          curbTopY - 0.004,
          horiz ? edgeCoord + outSign * 0.06 : along,
        );
        hdpeGeos.push(seam);
      }

      // Scattered mossy bank cobbles along the outer timber toe to soften the rectangle into turf
      let cPos = 0.25 + rand() * 0.35;
      const totalRunM = (run.end - run.start) * cellM;
      while (cPos < totalRunM - 0.20) {
        const rw = 0.16 + rand() * 0.16;
        const rh = 0.07 + rand() * 0.06;
        const rd = 0.13 + rand() * 0.12;
        const along = (run.start * cellM - (horiz ? halfW : halfH)) + cPos;
        const stone = buildRiverBoulderGeometry(Math.floor(rand() * 999));
        stone.scale(rw, rh, rd);
        stone.rotateY(rand() * Math.PI * 2);
        const sx = horiz ? along : edgeCoord + outSign * (0.38 + rand() * 0.10);
        const sz = horiz ? edgeCoord + outSign * (0.38 + rand() * 0.10) : along;
        stone.translate(sx, heightAt(sx, sz) + rh * 0.18, sz);
        cobbleGeos.push(stone);
        cPos += 0.55 + rand() * 0.85;
      }
    }

    // 2. Corner concrete/HDPE Monk Drain sluice outlet box (East-South corner)
    const monkX = maxWx - 0.16;
    const monkZ = maxWz - 0.55;
    const monkBaseY = Math.min(waterY - 0.08, heightAt(monkX, monkZ));
    const monkH = (curbTopY + 0.34) - monkBaseY;
    // U-shaped 3-wall concrete sluice box opening into pond (-X)
    const backWall = new THREE.BoxGeometry(0.10, monkH, 0.62);
    backWall.translate(monkX + 0.28, monkBaseY + monkH * 0.5, monkZ);
    concreteGeos.push(backWall);
    for (const sz of [-0.26, 0.26] as const) {
      const sideW = new THREE.BoxGeometry(0.56, monkH, 0.10);
      sideW.translate(monkX + 0.05, monkBaseY + monkH * 0.5, monkZ + sz);
      concreteGeos.push(sideW);
    }
    // Stacked hardwood stop-log weir boards inside the monk slot
    for (let b = 0; b < 3; b++) {
      const board = new THREE.BoxGeometry(0.036, 0.085, 0.44);
      board.translate(monkX + 0.04, waterY - 0.02 + b * 0.092, monkZ);
      timberGeos.push(board);
    }
    // Stainless debris screen plate ahead of the stop-logs
    const screen = new THREE.BoxGeometry(0.014, 0.36, 0.44);
    screen.translate(monkX - 0.12, waterY + 0.10, monkZ);
    galvGeos.push(screen);
    // Outflow gravity PVC discharge pipe exiting east bank
    const outPipe = new THREE.CylinderGeometry(0.055, 0.055, 0.58, 10);
    outPipe.rotateZ(Math.PI / 2);
    outPipe.translate(monkX + 0.58, curbTopY - 0.04, monkZ);
    pvcGeos.push(outPipe);

    // 3. NW PVC water-supply inlet riser & ball valve
    const inX = minWx - 0.12;
    const inZ = minWz + 0.72;
    const riser = new THREE.CylinderGeometry(0.036, 0.036, 0.58, 8);
    riser.translate(inX, curbTopY + 0.24, inZ);
    pvcGeos.push(riser);
    const spout = new THREE.CylinderGeometry(0.034, 0.034, 0.56, 8);
    spout.rotateZ(Math.PI / 2);
    spout.translate(inX + 0.26, curbTopY + 0.50, inZ);
    pvcGeos.push(spout);
    const valveBody = new THREE.CylinderGeometry(0.052, 0.052, 0.10, 8);
    valveBody.translate(inX, curbTopY + 0.36, inZ);
    pvcGeos.push(valveBody);
    const valveHandle = new THREE.BoxGeometry(0.14, 0.022, 0.032);
    valveHandle.translate(inX + 0.06, curbTopY + 0.38, inZ + 0.04);
    accentRedGeos.push(valveHandle);

    // 4. Perimeter olive/bronze coated steel bird-netting posts (2.15 m tall), footing plates & tension rails
    const postH = 2.12;
    const padOut = 0.28;
    const x0 = minWx - padOut;
    const x1 = maxWx + padOut;
    const z0 = minWz - padOut;
    const z1 = maxWz + padOut;
    const spanW = x1 - x0;
    const spanD = z1 - z0;
    const nxPosts = Math.max(2, Math.round(spanW / 3.0));
    const nzPosts = Math.max(2, Math.round(spanD / 2.8));
    const postTopY = curbTopY + postH;

    const addPost = (px: number, pz: number, isCorner = false) => {
      const pBase = Math.min(curbTopY, heightAt(px, pz) - 0.04);
      const h = postTopY - pBase;
      const rTop = isCorner ? 0.038 : 0.030;
      const rBot = isCorner ? 0.044 : 0.035;
      const pole = new THREE.CylinderGeometry(rTop, rBot, h, 8);
      pole.translate(px, pBase + h * 0.5, pz);
      galvGeos.push(pole);
      // Grounded bolted steel footing plate + anchor collar
      const plateY = Math.max(pBase + 0.05, curbTopY + 0.005);
      const foot = new THREE.BoxGeometry(isCorner ? 0.18 : 0.14, 0.032, isCorner ? 0.18 : 0.14);
      foot.translate(px, plateY, pz);
      galvGeos.push(foot);
      const collar = new THREE.CylinderGeometry(rBot + 0.016, rBot + 0.022, 0.09, 8);
      collar.translate(px, plateY + 0.05, pz);
      galvGeos.push(collar);
      // Weather cap finial
      const cap = new THREE.CylinderGeometry(rTop + 0.012, rTop + 0.012, 0.045, 8);
      cap.translate(px, postTopY + 0.01, pz);
      galvGeos.push(cap);
    };

    for (let ix = 0; ix <= nxPosts; ix++) {
      const px = x0 + (ix / nxPosts) * spanW;
      const corner = ix === 0 || ix === nxPosts;
      addPost(px, z0, corner);
      addPost(px, z1, corner);
      // Overhead north-south bird-net support wire
      if (ix > 0 && ix < nxPosts) {
        const crossWire = new THREE.CylinderGeometry(0.0085, 0.0085, spanD, 5);
        crossWire.rotateX(Math.PI / 2);
        crossWire.translate(px, postTopY - 0.03, (z0 + z1) * 0.5);
        galvGeos.push(crossWire);
      }
    }
    for (let iz = 1; iz < nzPosts; iz++) {
      const pz = z0 + (iz / nzPosts) * spanD;
      addPost(x0, pz, false);
      addPost(x1, pz, false);
      // Overhead east-west bird-net support wire
      const crossWire = new THREE.CylinderGeometry(0.0085, 0.0085, spanW, 5);
      crossWire.rotateZ(Math.PI / 2);
      crossWire.translate((x0 + x1) * 0.5, postTopY - 0.03, pz);
      galvGeos.push(crossWire);
    }
    // Perimeter top rigid header rails around all 4 edges (readable farm frame, not thin wire)
    for (const pz of [z0, z1] as const) {
      const rail = new THREE.CylinderGeometry(0.020, 0.020, spanW, 6);
      rail.rotateZ(Math.PI / 2);
      rail.translate((x0 + x1) * 0.5, postTopY - 0.03, pz);
      galvGeos.push(rail);
    }
    for (const px of [x0, x1] as const) {
      const rail = new THREE.CylinderGeometry(0.020, 0.020, spanD, 6);
      rail.rotateX(Math.PI / 2);
      rail.translate(px, postTopY - 0.03, (z0 + z1) * 0.5);
      galvGeos.push(rail);
    }

    // Two solid shore mooring bollards at pond waist for paddlewheel tether lines
    for (const pz of [minWz - 0.14, maxWz + 0.14] as const) {
      const bollard = new THREE.CylinderGeometry(0.038, 0.044, 0.44, 8);
      bollard.translate(centerWx, curbTopY + 0.18, pz);
      galvGeos.push(bollard);
      const bPlate = new THREE.BoxGeometry(0.14, 0.028, 0.14);
      bPlate.translate(centerWx, curbTopY + 0.006, pz);
      galvGeos.push(bPlate);
    }
  }

  const out: THREE.Object3D[] = [];
  const pushMesh = (geos: THREE.BufferGeometry[], name: string, mat: THREE.Material, castShadow = true) => {
    const merged = safeMerge(geos, false);
    if (!merged) return;
    owned.geos.push(merged);
    owned.mats.push(mat);
    const m = new THREE.Mesh(merged, mat);
    m.name = name;
    m.castShadow = castShadow;
    m.receiveShadow = true;
    out.push(m);
  };

  pushMesh(
    hdpeGeos,
    'AquaculturePondHdpeLiner',
    attachStructureWeatherShader(
      new THREE.MeshStandardMaterial({
        color: 0x262d32,
        roughness: 0.56,
        metalness: 0.05,
        envMapIntensity: 0.46,
      }),
      { porosity: 0.25, snowCapScale: 0.9, cacheId: 'aqua-hdpe-liner' },
    ),
  );
  pushMesh(
    concreteGeos,
    'AquaculturePondMonkDrain',
    attachStructureWeatherShader(
      createPbrMaterial('concrete', { color: 0xb9bec2, roughness: 0.88, envMapIntensity: 0.35 }),
      { porosity: 0.85, snowCapScale: 0.95, cacheId: 'aqua-monk-concrete' },
    ),
  );
  pushMesh(
    galvGeos,
    'AquaculturePondBirdNetPosts',
    new THREE.MeshStandardMaterial({
      color: 0x3e4438,
      metalness: 0.56,
      roughness: 0.48,
      envMapIntensity: 0.65,
    }),
  );
  pushMesh(
    pvcGeos,
    'AquaculturePondPvcManifold',
    new THREE.MeshStandardMaterial({
      color: 0xd8dee4,
      roughness: 0.34,
      metalness: 0.05,
      envMapIntensity: 0.65,
    }),
  );
  pushMesh(
    accentRedGeos,
    'AquaculturePondValveHandle',
    new THREE.MeshStandardMaterial({
      color: 0xc22b24,
      roughness: 0.38,
      metalness: 0.08,
    }),
  );
  pushMesh(
    timberGeos,
    'AquaculturePondStopLogs',
    createPbrMaterial('cedar', { color: 0x8f7152, roughness: 0.86, envMapIntensity: 0.30 }),
  );
  const cobbleMerged = safeMerge(cobbleGeos, true);
  if (cobbleMerged) {
    const cobbleMat = attachStructureWeatherShader(
      createPbrMaterial('stone', {
        color: 0xffffff,
        roughness: 0.82,
        normalScale: 0.92,
        envMapIntensity: 0.32,
      }),
      { porosity: 0.82, snowCapScale: 0.95, cacheId: 'aqua-bank-cobbles' },
    );
    cobbleMat.vertexColors = true;
    owned.geos.push(cobbleMerged);
    owned.mats.push(cobbleMat);
    const cobbleMesh = new THREE.Mesh(cobbleMerged, cobbleMat);
    cobbleMesh.name = 'AquaculturePondBankCobbles';
    cobbleMesh.castShadow = true;
    cobbleMesh.receiveShadow = true;
    out.push(cobbleMesh);
  }
  return out;
}

function buildPondFeatures(
  plan: PlanState,
  pondField: PondField,
  heightAt: (wx: number, wz: number) => number,
  owned: OwnedResources,
  terrainField: TerrainElevationField,
  archetypeId?: ArchetypeId | null,
): THREE.Object3D[] {
  const regions = findRegions(plan, 'pond');
  if (regions.length === 0) return [];
  if (archetypeId === 'aquaculture-pond') {
    return buildAquaculturePondFeatures(plan, regions, heightAt, owned, terrainField);
  }

  const cellM = plan.cellM;
  const halfW = plan.widthM / 2;
  const halfH = plan.heightM / 2;
  const gradeY = outdoorGradeY(cellM);
  const baseWaterY = waterSurfaceLayout(cellM).baseY;
  const isSloped = terrainField.isSloped;
  const rand = mulberry32((plan.farmId * 1103515245) ^ 0x49a7e2);

  const boulderTransforms: Array<{ pos: THREE.Vector3; rot: THREE.Euler; scale: THREE.Vector3; tint: THREE.Color }> = [];
  const reedGeos: THREE.BufferGeometry[] = [];
  const lilyGeos: THREE.BufferGeometry[] = [];

  const stoneTints = [
    new THREE.Color('#7d7c70'),
    new THREE.Color('#6a6e61'),
    new THREE.Color('#8a8579'),
    new THREE.Color('#5d6357'),
    new THREE.Color('#736e64'),
  ];

  for (const region of regions) {
    const runs = extractBoundaryRuns(region);
    const regionOff = isSloped
      ? terrainField.offsetAt(
          ((region.minCx + region.maxCx + 1) * 0.5) * cellM - halfW,
          ((region.minCz + region.maxCz + 1) * 0.5) * cellM - halfH,
        )
      : 0;
    const waterY = baseWaterY + regionOff;

    // 1. Continuous natural river boulders along the entire pond perimeter
    for (const run of runs) {
      const horiz = run.side === 'N' || run.side === 'S';
      const runLenM = (run.end - run.start) * cellM;
      const edgeCoord = run.fixed * cellM - (horiz ? halfH : halfW);
      const outSign = run.side === 'N' || run.side === 'W' ? -1 : 1;

      let cursor = 0.08;
      while (cursor < runLenM - 0.04) {
        const w = 0.13 + rand() * 0.15; // 13-28 cm wide cobbles
        const d = 0.11 + rand() * 0.13;
        const h = 0.09 + rand() * 0.10;
        const along = (run.start * cellM - (horiz ? halfW : halfH)) + cursor;
        const jitterOut = (rand() - 0.35) * 0.08;
        const wx = horiz ? along : edgeCoord + outSign * (0.04 + jitterOut);
        const wz = horiz ? edgeCoord + outSign * (0.04 + jitterOut) : along;
        const localOff = isSloped ? terrainField.offsetAt(wx, wz) : 0;
        const wy = Math.max(gradeY + localOff - 0.025, heightAt(wx, wz) + h * 0.22);

        boulderTransforms.push({
          pos: new THREE.Vector3(wx, wy, wz),
          rot: new THREE.Euler((rand() - 0.5) * 0.25, rand() * Math.PI * 2, (rand() - 0.5) * 0.25),
          scale: new THREE.Vector3(w, h, d),
          tint: stoneTints[Math.floor(rand() * stoneTints.length)]!,
        });
        cursor += w * (0.64 + rand() * 0.28);
      }
    }

    // Scatter a few submerged river cobbles across the pond floor (visible through clear water!)
    const submergedCount = Math.min(18, Math.max(4, Math.round(region.cells.length * 0.28)));
    for (let i = 0; i < submergedCount; i++) {
      const [cx, cz] = region.cells[Math.floor(rand() * region.cells.length)]!;
      const wx = (cx + 0.15 + rand() * 0.7) * cellM - halfW;
      const wz = (cz + 0.15 + rand() * 0.7) * cellM - halfH;
      const wy = heightAt(wx, wz) + 0.012;
      if (wy < waterY - 0.03) {
        boulderTransforms.push({
          pos: new THREE.Vector3(wx, wy, wz),
          rot: new THREE.Euler(0, rand() * Math.PI * 2, 0),
          scale: new THREE.Vector3(0.08 + rand() * 0.09, 0.04 + rand() * 0.04, 0.07 + rand() * 0.08),
          tint: new THREE.Color('#7f8376'),
        });
      }
    }

    // 2. Slender arching shoreline cattail reeds & sedge clumps on 3-5 bank pockets
    const clumpCount = Math.min(5, Math.max(3, Math.round(runs.length * 0.9)));
    const stalkCol = new THREE.Color('#4a722a');
    const cattailCol = new THREE.Color('#5a351c');
    for (let ci = 0; ci < clumpCount; ci++) {
      const run = runs[(ci * 3 + 1) % runs.length]!;
      const horiz = run.side === 'N' || run.side === 'S';
      const runLenM = (run.end - run.start) * cellM;
      const edgeCoord = run.fixed * cellM - (horiz ? halfH : halfW);
      const outSign = run.side === 'N' || run.side === 'W' ? -1 : 1;
      const frac = 0.16 + ((ci * 0.37) % 0.68);
      const along = (run.start * cellM - (horiz ? halfW : halfH)) + runLenM * frac;
      const baseX = horiz ? along : edgeCoord + outSign * 0.06;
      const baseZ = horiz ? edgeCoord + outSign * 0.06 : along;
      const baseY = Math.max(waterY - 0.04, heightAt(baseX, baseZ) - 0.02);

      // 8 arching sedge/reed blades
      for (let b = 0; b < 8; b++) {
        const blade = makeArchingReedBlade(
          0.36 + rand() * 0.30,
          0.018 + rand() * 0.008,
          0.11 + rand() * 0.13,
          rand() * Math.PI * 2,
          baseX + (rand() - 0.5) * 0.18,
          baseZ + (rand() - 0.5) * 0.18,
        );
        blade.translate(0, baseY, 0);
        reedGeos.push(blade);
      }

      // 2 iconic tall cattail stalks with velvety brown cylindrical spikes
      for (let ct = 0; ct < 2; ct++) {
        const sx = baseX + (rand() - 0.5) * 0.14;
        const sz = baseZ + (rand() - 0.5) * 0.14;
        const stalkH = 0.62 + rand() * 0.22;
        const leanX = (rand() - 0.5) * 0.14;
        const leanZ = (rand() - 0.5) * 0.14;

        const stalk = new THREE.CylinderGeometry(0.0032, 0.0052, stalkH, 5, 3);
        stalk.translate(0, stalkH * 0.5, 0);
        // Apply gentle natural lean & encode uv.y height for wind sway
        const sp = stalk.getAttribute('position');
        const su = new Float32Array(sp.count * 2);
        for (let v = 0; v < sp.count; v++) {
          const t = Math.max(0, Math.min(1, sp.getY(v) / stalkH));
          sp.setX(v, sp.getX(v) + leanX * t * t);
          sp.setZ(v, sp.getZ(v) + leanZ * t * t);
          su[v * 2 + 0] = 0.5;
          su[v * 2 + 1] = t;
        }
        stalk.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
        stalk.translate(sx, baseY, sz);
        setUniformVertexColor(stalk, stalkCol);
        reedGeos.push(stalk);

        const spikeLen = 0.105;
        const spikeY = stalkH * 0.78;
        const spikeT = spikeY / stalkH;
        const spike = new THREE.CylinderGeometry(0.0095, 0.0095, spikeLen, 6, 1);
        const kp = spike.getAttribute('position');
        const ku = new Float32Array(kp.count * 2);
        for (let v = 0; v < kp.count; v++) {
          ku[v * 2 + 0] = 0.5;
          ku[v * 2 + 1] = spikeT;
        }
        spike.setAttribute('uv', new THREE.Float32BufferAttribute(ku, 2));
        spike.translate(
          sx + leanX * spikeT * spikeT,
          baseY + spikeY,
          sz + leanZ * spikeT * spikeT,
        );
        setUniformVertexColor(spike, cattailCol);
        reedGeos.push(spike);
      }
    }

    // 3. Floating flat green water-lily pads + 2-3 pale cream/blush lotus blossoms
    const interiorCells = region.cells.filter(([cx, cz]) =>
      samplePondSdf(pondField, cx + 0.5, cz + 0.5) >= 0.45,
    );
    const padPool = interiorCells.length > 0 ? interiorCells : region.cells;
    const padCount = Math.min(9, Math.max(4, Math.round(padPool.length * 0.25)));
    const lilyY = waterY + 0.004;

    // Group pads into 2 natural floating clusters
    const clusterAnchors: Array<[number, number]> = [];
    for (let k = 0; k < Math.min(2, padPool.length); k++) {
      const [cx, cz] = padPool[Math.floor(((k + 0.35) / 2) * padPool.length) % padPool.length]!;
      clusterAnchors.push([(cx + 0.5) * cellM - halfW, (cz + 0.5) * cellM - halfH]);
    }

    const blossomCount = Math.min(3, Math.max(2, Math.floor(padCount / 3)));
    for (let i = 0; i < padCount; i++) {
      const [ax, az] = clusterAnchors[i % clusterAnchors.length]!;
      const spread = i < clusterAnchors.length ? 0.04 : 0.28;
      const wx = ax + (rand() - 0.5) * spread * 2;
      const wz = az + (rand() - 0.5) * spread * 2;
      // Ensure pad sits inside the pond water
      const fx = (wx + halfW) / cellM;
      const fz = (wz + halfH) / cellM;
      if (samplePondSdf(pondField, fx, fz) < 0.22) continue;

      const rad = 0.058 + rand() * 0.034; // 11.6-18.4 cm diameter
      const pad = makeLilyPadGeometry(rad, rand() * Math.PI * 2);
      pad.translate(wx, lilyY, wz);
      lilyGeos.push(pad);

      if (i < blossomCount) {
        const lotus = makeLotusBlossomGeometry(0.9 + rand() * 0.35, i % 2 === 1);
        lotus.translate(wx + (rand() - 0.5) * 0.02, lilyY + 0.003, wz + (rand() - 0.5) * 0.02);
        lilyGeos.push(lotus);
      }
    }
  }

  const out: THREE.Object3D[] = [];

  // Instanced river boulders (1 draw call for all pond stones!)
  if (boulderTransforms.length > 0) {
    const boulderGeo = buildRiverBoulderGeometry(plan.farmId + 7);
    const boulderMat = attachStructureWeatherShader(
      createPbrMaterial('stone', {
        color: 0xffffff,
        roughness: 0.76,
        normalScale: 0.95,
        envMapIntensity: 0.38,
      }),
      { porosity: 0.82, snowCapScale: 0.95, cacheId: 'pond-boulder' },
    );
    boulderMat.vertexColors = true;
    owned.geos.push(boulderGeo);
    owned.mats.push(boulderMat);

    const boulderMesh = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderTransforms.length);
    boulderMesh.name = 'PondRiverBoulders';
    boulderMesh.castShadow = true;
    boulderMesh.receiveShadow = true;
    boulderMesh.frustumCulled = false;
    owned.instanced.push(boulderMesh);

    const dummy = new THREE.Object3D();
    for (let i = 0; i < boulderTransforms.length; i++) {
      const bt = boulderTransforms[i]!;
      dummy.position.copy(bt.pos);
      dummy.rotation.copy(bt.rot);
      dummy.scale.copy(bt.scale);
      dummy.updateMatrix();
      boulderMesh.setMatrixAt(i, dummy.matrix);
      boulderMesh.setColorAt(i, bt.tint);
    }
    boulderMesh.instanceMatrix.needsUpdate = true;
    if (boulderMesh.instanceColor) boulderMesh.instanceColor.needsUpdate = true;
    out.push(boulderMesh);
  }

  // Swaying shoreline cattail reeds & sedges (1 draw call)
  const mergedReeds = safeMerge(reedGeos, true);
  if (mergedReeds) {
    const reedMat = attachMeadowWindShader(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.0,
        side: THREE.DoubleSide,
        envMapIntensity: 0.30,
      }),
      'ff-pond-reeds-v1',
      0.065,
      0.55,
    );
    owned.geos.push(mergedReeds);
    owned.mats.push(reedMat);
    const reedMesh = new THREE.Mesh(mergedReeds, reedMat);
    reedMesh.name = 'PondCattailReeds';
    reedMesh.castShadow = true;
    reedMesh.receiveShadow = true;
    out.push(reedMesh);
  }

  // Floating water-lily pads & lotus blossoms (1 draw call)
  const mergedLilies = safeMerge(lilyGeos, true);
  if (mergedLilies) {
    const lilyMat = attachCloudShadows(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.44,
      metalness: 0.0,
      side: THREE.DoubleSide,
      envMapIntensity: 0.46,
    }));
    owned.geos.push(mergedLilies);
    owned.mats.push(lilyMat);
    const lilyMesh = new THREE.Mesh(mergedLilies, lilyMat);
    lilyMesh.name = 'PondWaterLilies';
    lilyMesh.castShadow = false;
    lilyMesh.receiveShadow = true;
    lilyMesh.renderOrder = 3;
    out.push(lilyMesh);
  }

  return out;
}

// ---------------------------------------------------------------------------
// Public entry point called by src/three/ground.ts on outdoor plans
// ---------------------------------------------------------------------------

export function buildPhotorealOutdoorGround(
  plan: PlanState,
  scene: THREE.Scene,
  options?: OutdoorGroundOptions,
): GroundBatch[] {
  const cols = Math.max(1, Math.round(plan.widthM / plan.cellM));
  const rows = Math.max(1, Math.round(plan.heightM / plan.cellM));
  const terrainField = options?.terrainField ?? FLAT_TERRAIN_FIELD;
  const surfaceMode: TerrainSurfaceMode = options?.surfaceMode ?? 'pbr';
  const satelliteTexture = options?.satelliteTexture ?? null;
  const archetypeId = options?.archetypeId ?? null;

  const owned: OwnedResources = {
    geos: [],
    mats: [],
    textures: [],
    instanced: [],
  };

  const rootGroup = new THREE.Group();
  rootGroup.name = 'PhotorealOutdoorGround';

  const pondField = buildPondField(plan, cols, rows);
  const { mesh: terrainMesh, heightAt } = buildContinuousTerrain(
    plan,
    cols,
    rows,
    pondField,
    owned,
    terrainField,
    surfaceMode,
    satelliteTexture,
  );
  rootGroup.add(terrainMesh);

  for (const obj of buildMeadowGrassAndFlowers(plan, cols, rows, pondField, heightAt, owned, archetypeId)) {
    rootGroup.add(obj);
  }
  if (archetypeId === 'orchard-food-forest') {
    for (const obj of buildOrchardMulchRings(plan, heightAt, owned)) {
      rootGroup.add(obj);
    }
  }
  for (const obj of buildRaisedBeds(plan, owned, terrainField)) {
    rootGroup.add(obj);
  }
  for (const obj of buildIngroundBeds(plan, owned, terrainField)) {
    rootGroup.add(obj);
  }
  for (const obj of buildPondFeatures(plan, pondField, heightAt, owned, terrainField, archetypeId)) {
    rootGroup.add(obj);
  }

  scene.add(rootGroup);

  const dispose = (): void => {
    for (const im of owned.instanced) im.dispose();
    for (const g of owned.geos) g.dispose();
    for (const m of owned.mats) m.dispose();
    for (const t of owned.textures) t.dispose();
    owned.instanced.length = 0;
    owned.geos.length = 0;
    owned.mats.length = 0;
    owned.textures.length = 0;
  };

  return [{ kind: 'composite', root: rootGroup, cellCount: cols * rows, dispose }];
}
