/**
 * Photoreal Sculpted 3D Botanical Crop Builders for World3D.
 *
 * Replaces boxy 10 cm voxel cubes with anatomically distinct, low-poly curved
 * 3D botanical geometry — tapered curved stems, natural bamboo/cedar garden
 * stakes with hemp twine, V-folded arched leaves with base→tip color gradients,
 * glossy 3D fruits & root shoulders, and multi-petal 3D blossoms — merged into
 * ONE single indexed BufferGeometry per (crop, stage, state) so thousands of
 * plants render at 1 draw call per crop-stage.
 *
 * UV Material Channel Encoding (consumed by `createFoliageMaterial` in plants.ts):
 *   - uv.x in [0.0, 1.0], uv.y in [0.0, 1.0] : Leaf blade (u=0.5 midrib, v=0..1 base→tip; waxy + procedural veins)
 *   - uv.x ≈ 2.0                             : Glossy fruit / root bulb / pod (low roughness, sharp sun specular)
 *   - uv.x ≈ 3.0                             : Matte woody stake / stem / bark / twine (high roughness, fiber grain)
 *   - uv.x ≈ 4.0                             : Velvety flower petal (soft roughness + strong sunlit translucency)
 *
 * Laws:
 *   - 100% deterministic: Mulberry32 PRNG seeded from FNV-1a(crop, stage, state). NEVER Math.random().
 *   - 100% Node/Vitest-safe: zero DOM / Canvas dependencies; valid position, normal, color, uv, index.
 *   - Base-anchored at y = 0, height matched to `targetWorldHeight`.
 */
import * as THREE from 'three';
import type { Crop } from '@/types';
import { cropAssetMap, type ArchetypeId } from '@/creative/crops/map';
import { STATE_HEIGHT_FACTOR, type PlantStateVisual } from '@/creative/crops/shared';
import { stageCountFor } from '@/lib/sim/view';
import { buildRealPlantV5, findExtendedCropV5, isExtendedPlantV5 } from '@/three/realPlantsV5';

export type PhotorealPlantState = PlantStateVisual | 'bolting' | 'wilted' | 'dormant';

export interface PhotorealCropResult {
  /** Full sculpted hero botanical geometry (~90–220 triangles). */
  geometry: THREE.BufferGeometry;
  /** Lightweight silhouette LOD geometry (~20–38 triangles) for high-density fields. */
  lodGeometry: THREE.BufferGeometry;
  /** World-space soil-pad radii for moisture tinting in reconcilePads. */
  padRx: number;
  padRz: number;
  padHilled: boolean;
}

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (FNV-1a → Mulberry32)
// ---------------------------------------------------------------------------

function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Honest Botanical Real-World Mature Heights (metres, outdoor stage 5)
// ---------------------------------------------------------------------------

const SPECIES_HEIGHT_M: Record<string, number> = {
  // Farm 1 hero species
  tomato: 1.25,
  pepper: 0.66,
  basil: 0.42,
  lettuce: 0.30,
  spinach: 0.26,
  kale: 0.56,
  carrot: 0.36,
  radish: 0.26,
  cucumber: 0.44,
  zucchini: 0.48,
  'bush bean': 0.58,
  pea: 1.08,
  marigold: 0.38,
  nasturtium: 0.34,
  borage: 0.68,

  // Remaining catalog vegetables
  eggplant: 0.85,
  cabbage: 0.34,
  cauliflower: 0.38,
  broccoli: 0.54,
  arugula: 0.26,
  'swiss chard': 0.52,
  beet: 0.34,
  onion: 0.44,
  garlic: 0.48,
  leek: 0.54,
  potato: 0.56,
  pumpkin: 0.50,
  melon: 0.42,
  'pole bean': 1.35,

  // Grains & cover crops
  'sweet corn': 1.75,
  wheat: 0.95,
  'winter rye': 0.82,
  'crimson clover': 0.32,

  // Fruits
  strawberry: 0.28,
  raspberry: 1.35,
  blueberry: 1.15,
  apple: 2.35,

  // Flowers
  sunflower: 1.70,

  // Herbs
  parsley: 0.34,
  cilantro: 0.36,
  dill: 0.62,
  mint: 0.38,
  rosemary: 0.58,
  thyme: 0.24,
  sage: 0.46,
  oregano: 0.34,
  chives: 0.36,

  // Fungi
  'oyster mushroom': 0.34,
  'button mushroom': 0.26,
  shiitake: 0.30,

  // Extended crop-model-v5 botanicals (medical cannabis, medicinal herbs, houseplants, microgreens)
  'medical cannabis — indica-dom': 0.86,
  'medical cannabis — sativa-dom': 1.12,
  'medical cannabis — hybrid': 0.94,
  'medical cannabis — autoflower': 0.78,
  'hemp (cbd)': 1.18,
  chamomile: 0.42,
  'german chamomile': 0.42,
  lavender: 0.58,
  'english lavender': 0.58,
  'lemon balm': 0.48,
  echinacea: 0.72,
  'purple coneflower': 0.72,
  calendula: 0.42,
  'pot marigold (calendula)': 0.42,
  valerian: 0.82,
  'holy basil (tulsi)': 0.52,
  'monstera deliciosa': 0.92,
  'golden pothos': 0.38,
  'fiddle-leaf fig': 1.12,
  'heartleaf philodendron': 0.38,
  calathea: 0.48,
  'prayer plant (calathea)': 0.48,
  'phalaenopsis orchid': 0.52,
  'moth orchid': 0.52,
  'jade plant': 0.42,
  'jade succulent': 0.42,
  'microgreens mix': 0.10,
};

const CATEGORY_HEIGHT_FALLBACK: Record<string, [number, number]> = {
  vegetable: [0.45, 0.95],
  herb: [0.30, 0.55],
  fruit: [1.10, 2.20],
  grain: [0.85, 1.50],
  flower: [0.38, 1.15],
  cover_crop: [0.28, 0.55],
  fungus: [0.26, 0.40],
};

/** Resolve realistic mature botanical height in metres for any catalog or custom crop. */
export function getPhotorealPlantHeight(crop: Crop): number {
  const exact = SPECIES_HEIGHT_M[crop.name.trim().toLowerCase()];
  if (exact !== undefined) return exact;
  const [minH, maxH] = CATEGORY_HEIGHT_FALLBACK[crop.category] ?? [0.45, 0.95];
  const t = Math.max(0, Math.min(1, (crop.growthDays - 50) / 50));
  return minH + t * (maxH - minH);
}

// ---------------------------------------------------------------------------
// Color Helpers (linear-space THREE.Color blending, zero per-vertex allocs)
// ---------------------------------------------------------------------------

const tmpC0 = new THREE.Color();
const tmpC1 = new THREE.Color();
const tmpC2 = new THREE.Color();

function lerpHex(hexA: number, hexB: number, t: number): number {
  tmpC0.setHex(hexA);
  tmpC1.setHex(hexB);
  tmpC0.lerp(tmpC1, Math.max(0, Math.min(1, t)));
  return tmpC0.getHex();
}

function parseColorHex(hex: string | undefined, fallback: number): number {
  if (!hex) return fallback;
  try {
    return tmpC0.set(hex).getHex();
  } catch {
    return fallback;
  }
}

interface StateMod {
  heightFactor: number;
  pitchOffset: number;
  curlBoost: number;
  desaturate: number;
  deadTint: number | null;
  omitFruit: boolean;
  omitFlowers: boolean;
  bolted: boolean;
  stubble: boolean;
  overripe: boolean;
}

function resolveStateMod(state: PhotorealPlantState | undefined, isTree: boolean): StateMod {
  if (!state) {
    return {
      heightFactor: 1,
      pitchOffset: 0,
      curlBoost: 0,
      desaturate: 0,
      deadTint: null,
      omitFruit: false,
      omitFlowers: false,
      bolted: false,
      stubble: false,
      overripe: false,
    };
  }
  switch (state) {
    case 'dead':
      return {
        heightFactor: STATE_HEIGHT_FACTOR.dead,
        pitchOffset: -0.58,
        curlBoost: 0.25,
        desaturate: 0.78,
        deadTint: 0x8a7550,
        omitFruit: true,
        omitFlowers: true,
        bolted: false,
        stubble: false,
        overripe: false,
      };
    case 'harvested':
      return {
        heightFactor: isTree ? 0.98 : STATE_HEIGHT_FACTOR.harvested,
        pitchOffset: -0.1,
        curlBoost: 0,
        desaturate: isTree ? 0.05 : 0.25,
        deadTint: isTree ? null : 0x9b9662,
        omitFruit: true,
        omitFlowers: true,
        bolted: false,
        stubble: !isTree,
        overripe: false,
      };
    case 'overripe':
      return {
        heightFactor: STATE_HEIGHT_FACTOR.overripe,
        pitchOffset: -0.22,
        curlBoost: 0.08,
        desaturate: 0.28,
        deadTint: 0x9c8e45,
        omitFruit: false,
        omitFlowers: false,
        bolted: true,
        stubble: false,
        overripe: true,
      };
    case 'bolting':
      return {
        heightFactor: 1.15,
        pitchOffset: -0.05,
        curlBoost: 0,
        desaturate: 0.12,
        deadTint: null,
        omitFruit: false,
        omitFlowers: false,
        bolted: true,
        stubble: false,
        overripe: false,
      };
    case 'wilted':
      return {
        heightFactor: 0.86,
        pitchOffset: -0.52,
        curlBoost: 0.18,
        desaturate: 0.35,
        deadTint: 0x9d9448,
        omitFruit: false,
        omitFlowers: false,
        bolted: false,
        stubble: false,
        overripe: false,
      };
    case 'dormant':
      return {
        heightFactor: 0.55,
        pitchOffset: -0.30,
        curlBoost: 0.12,
        desaturate: 0.65,
        deadTint: 0x7d7258,
        omitFruit: true,
        omitFlowers: true,
        bolted: false,
        stubble: true,
        overripe: false,
      };
  }
}

// ---------------------------------------------------------------------------
// Low-Poly Sculpted Botanical Mesh Builder
// ---------------------------------------------------------------------------

type LeafShape = 'ovate' | 'lance' | 'cordate' | 'spoon' | 'lobed' | 'peltate';

const UV_FRUIT_X = 2.0;
const UV_WOODY_X = 3.0;
const UV_PETAL_X = 4.0;

interface LeafOpts {
  ox: number;
  oy: number;
  oz: number;
  yaw: number;
  pitch: number;
  roll?: number;
  len: number;
  wid: number;
  arch?: number;
  cup?: number;
  ruffle?: number;
  colorBase: number;
  colorTip: number;
  colorMidrib?: number;
  shape?: LeafShape;
  segs?: number;
  uvChannelX?: number;
}

interface FruitOpts {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz?: number;
  colorTop: number;
  colorMid?: number;
  colorBottom?: number;
  sides?: number;
  rings?: number;
  ribAmp?: number;
  taperTop?: number;
  taperBottom?: number;
  tiltX?: number;
  tiltZ?: number;
  yaw?: number;
  uvChannelX?: number;
}

class BotanicalMeshBuilder {
  readonly pos: number[] = [];
  readonly norm: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  private stateMod: StateMod;

  constructor(stateMod: StateMod) {
    this.stateMod = stateMod;
  }

  private pushVert(
    x: number,
    y: number,
    z: number,
    nx: number,
    ny: number,
    nz: number,
    hex: number,
    u: number,
    v: number,
    isFoliage = true,
  ): number {
    const id = this.pos.length / 3;
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-6) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    tmpC2.setHex(hex);
    if (isFoliage && this.stateMod.deadTint !== null && this.stateMod.desaturate > 0) {
      tmpC1.setHex(this.stateMod.deadTint);
      tmpC2.lerp(tmpC1, this.stateMod.desaturate);
    }
    this.pos.push(x, y, z);
    this.norm.push(nx, ny, nz);
    this.col.push(tmpC2.r, tmpC2.g, tmpC2.b);
    this.uv.push(u, v);
    return id;
  }

  private pushTri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  /**
   * Sculpted curved 3D botanical leaf blade with V-fold midrib, organic
   * arch, optional ruffled margin, smooth lighting normals, and botanical UV.
   */
  addLeaf(o: LeafOpts): void {
    const shape = o.shape ?? 'ovate';
    if (shape === 'peltate') {
      this.addPeltateLeaf(o);
      return;
    }

    const segs = Math.max(2, o.segs ?? 3);
    const pitch = o.pitch + (o.uvChannelX === undefined ? this.stateMod.pitchOffset : 0);
    const roll = o.roll ?? 0;
    const arch = (o.arch ?? 0.32) + (o.uvChannelX === undefined ? this.stateMod.curlBoost : 0);
    const cup = o.cup ?? 0.14;
    const ruffle = o.ruffle ?? 0;
    const isFoliage = o.uvChannelX === undefined;
    const midribCol = o.colorMidrib ?? lerpHex(o.colorBase, 0xd8ea98, 0.28);

    const cy = Math.cos(o.yaw);
    const sy = Math.sin(o.yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);

    // Local frame:
    //   forward F = (+sin(yaw)*cos(pitch), +sin(pitch), +cos(yaw)*cos(pitch))
    //   right   R = rotated by roll around F
    //   up      U = rotated by roll around F
    const fx = sy * cp;
    const fy = sp;
    const fz = cy * cp;

    const r0x = cy;
    const r0y = 0;
    const r0z = -sy;

    const u0x = -sy * sp;
    const u0y = cp;
    const u0z = -cy * sp;

    const rx = r0x * cr + u0x * sr;
    const ry = r0y * cr + u0y * sr;
    const rz = r0z * cr + u0z * sr;

    const ux = u0x * cr - r0x * sr;
    const uy = u0y * cr - r0y * sr;
    const uz = u0z * cr - r0z * sr;

    const widthProfile = (t: number): number => {
      switch (shape) {
        case 'lance':
          return Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.85;
        case 'cordate':
          return Math.pow(Math.sin(Math.pow(t, 0.52) * Math.PI), 0.72) * (1.12 - 0.15 * t);
        case 'spoon':
          return Math.sin(Math.pow(t, 0.78) * Math.PI) * (0.85 + 0.35 * t);
        case 'lobed': {
          const baseW = Math.sin(Math.pow(t, 0.65) * Math.PI);
          const lobe = 0.78 + 0.34 * Math.abs(Math.sin(t * Math.PI * 3.0));
          return baseW * lobe;
        }
        case 'ovate':
        default:
          return Math.sin(Math.pow(t, 0.72) * Math.PI);
      }
    };

    const evalPoint = (
      t: number,
      side: -1 | 0 | 1,
    ): [number, number, number, number, number, number] => {
      const fDist = t * o.len;
      const droop = -arch * o.len * t * t;
      const w = widthProfile(t) * o.wid;
      const lat = side * w;
      const ruf = side !== 0 && ruffle > 0 ? Math.sin(t * Math.PI * 4.5 + side * 1.4) * ruffle * o.wid : 0;
      const lift = (side !== 0 ? cup * w : 0) + ruf;

      const px = o.ox + fx * fDist + rx * lat + ux * (droop + lift);
      const py = o.oy + fy * fDist + ry * lat + uy * (droop + lift);
      const pz = o.oz + fz * fDist + rz * lat + uz * (droop + lift);

      // Analytical arched + V-folded leaf normal
      const slopeF = -2 * arch * t;
      let nLocalF = -slopeF;
      let nLocalU = 1.0;
      const vFoldTilt = side === 0 ? 0 : -side * (cup * 1.45 + 0.22);
      let nLocalR = vFoldTilt;
      const inv = 1 / Math.hypot(nLocalF, nLocalU, nLocalR);
      nLocalF *= inv;
      nLocalU *= inv;
      nLocalR *= inv;

      const nx = fx * nLocalF + ux * nLocalU + rx * nLocalR;
      const ny = fy * nLocalF + uy * nLocalU + ry * nLocalR;
      const nz = fz * nLocalF + uz * nLocalU + rz * nLocalR;
      return [px, py, pz, nx, ny, nz];
    };

    const uBase = o.uvChannelX;
    const basePt = evalPoint(0, 0);
    const vBase = this.pushVert(
      basePt[0], basePt[1], basePt[2],
      basePt[3], basePt[4], basePt[5],
      lerpHex(o.colorBase, midribCol, 0.45),
      uBase ?? 0.5, 0.0,
      isFoliage,
    );

    const rings: Array<[number, number, number]> = [];
    for (let s = 1; s < segs; s++) {
      const t = s / segs;
      const edgeCol = lerpHex(o.colorBase, o.colorTip, t);
      const midCol = lerpHex(midribCol, o.colorTip, t * 0.72);
      const pL = evalPoint(t, -1);
      const pM = evalPoint(t, 0);
      const pR = evalPoint(t, 1);
      const iL = this.pushVert(pL[0], pL[1], pL[2], pL[3], pL[4], pL[5], edgeCol, uBase ?? 0.0, t, isFoliage);
      const iM = this.pushVert(pM[0], pM[1], pM[2], pM[3], pM[4], pM[5], midCol, uBase ?? 0.5, t, isFoliage);
      const iR = this.pushVert(pR[0], pR[1], pR[2], pR[3], pR[4], pR[5], edgeCol, uBase ?? 1.0, t, isFoliage);
      rings.push([iL, iM, iR]);
    }

    const tipPt = evalPoint(1, 0);
    const vTip = this.pushVert(
      tipPt[0], tipPt[1], tipPt[2],
      tipPt[3], tipPt[4], tipPt[5],
      o.colorTip,
      uBase ?? 0.5, 1.0,
      isFoliage,
    );

    // Base fan (+U outward CCW winding)
    const r0 = rings[0]!;
    this.pushTri(vBase, r0[0], r0[1]);
    this.pushTri(vBase, r0[1], r0[2]);

    // Interior strips (+U outward CCW winding)
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i]!;
      const b = rings[i + 1]!;
      this.pushTri(a[0], b[1], a[1]);
      this.pushTri(a[0], b[0], b[1]);
      this.pushTri(a[1], b[2], a[2]);
      this.pushTri(a[1], b[1], b[2]);
    }

    // Tip fan (+U outward CCW winding)
    const rLast = rings[rings.length - 1]!;
    this.pushTri(rLast[0], vTip, rLast[1]);
    this.pushTri(rLast[1], vTip, rLast[2]);
  }

  /** Round shield-shaped peltate nasturtium leaf (7 triangles, tilted & cupped). */
  private addPeltateLeaf(o: LeafOpts): void {
    const pitch = o.pitch + this.stateMod.pitchOffset * 0.7;
    const radius = o.len * 0.52;
    const sides = 7;
    const cy = Math.cos(o.yaw);
    const sy = Math.sin(o.yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    // Leaf center pushed out along petiole direction
    const cx = o.ox + sy * cp * o.len * 0.55;
    const cyPos = o.oy + sp * o.len * 0.55;
    const cz = o.oz + cy * cp * o.len * 0.55;

    // Tilted disc normal pointing up & slightly outward
    const tilt = 0.35 + (o.arch ?? 0.2) * 0.5;
    const nx = sy * Math.sin(tilt);
    const ny = Math.cos(tilt);
    const nz = cy * Math.sin(tilt);

    // Orthonormal tangents on disc plane
    const tx = cy;
    const ty = 0;
    const tz = -sy;
    const bx = ny * tz - nz * ty;
    const by = nz * tx - nx * tz;
    const bz = nx * ty - ny * tx;

    const hubCol = o.colorMidrib ?? lerpHex(o.colorBase, 0xd9ea96, 0.45);
    const hub = this.pushVert(cx, cyPos, cz, nx, ny, nz, hubCol, 0.5, 0.25, true);
    const cup = (o.cup ?? 0.16) * radius;
    const rim: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const wave = 1 + 0.06 * Math.sin(a * 3);
      const px = cx + (tx * ca + bx * sa) * radius * wave + nx * cup;
      const py = cyPos + (ty * ca + by * sa) * radius * wave + ny * cup;
      const pz = cz + (tz * ca + bz * sa) * radius * wave + nz * cup;
      const edgeCol = lerpHex(o.colorBase, o.colorTip, 0.55 + 0.4 * Math.abs(sa));
      rim.push(this.pushVert(px, py, pz, nx + (tx * ca + bx * sa) * 0.18, ny, nz + (tz * ca + bz * sa) * 0.18, edgeCol, 0.5 + 0.48 * ca, 0.5 + 0.48 * sa, true));
    }
    for (let i = 0; i < sides; i++) {
      this.pushTri(hub, rim[i]!, rim[(i + 1) % sides]!);
    }
  }

  /** Curved or straight tapering 3D tube (stem, branch, vine, bamboo stake). */
  addStem(
    points: ReadonlyArray<readonly [number, number, number]>,
    rBase: number,
    rTip: number,
    sides: number,
    colorBase: number,
    colorTip: number,
    uvChannelX = UV_WOODY_X,
    capTop = false,
  ): void {
    if (points.length < 2) return;
    const nSegs = points.length - 1;
    const rings: number[][] = [];
    const isFoliage = uvChannelX < 1.5;

    for (let p = 0; p < points.length; p++) {
      const t = p / nSegs;
      const r = rBase + (rTip - rBase) * t;
      const pt = points[p]!;
      const prev = points[Math.max(0, p - 1)]!;
      const next = points[Math.min(points.length - 1, p + 1)]!;
      let dx = next[0] - prev[0];
      let dy = next[1] - prev[1];
      let dz = next[2] - prev[2];
      const dLen = Math.hypot(dx, dy, dz) || 1;
      dx /= dLen;
      dy /= dLen;
      dz /= dLen;

      // Stable perpendicular basis
      const refX = Math.abs(dy) < 0.92 ? 0 : 1;
      const refY = Math.abs(dy) < 0.92 ? 1 : 0;
      const refZ = 0;
      let tx = dy * refZ - dz * refY;
      let ty = dz * refX - dx * refZ;
      let tz = dx * refY - dy * refX;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen;
      ty /= tLen;
      tz /= tLen;
      const bx = dy * tz - dz * ty;
      const by = dz * tx - dx * tz;
      const bz = dx * ty - dy * tx;

      const c = lerpHex(colorBase, colorTip, t);
      const ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = tx * ca + bx * sa;
        const ny = ty * ca + by * sa;
        const nz = tz * ca + bz * sa;
        ring.push(
          this.pushVert(pt[0] + nx * r, pt[1] + ny * r, pt[2] + nz * r, nx, ny, nz, c, uvChannelX, t, isFoliage),
        );
      }
      rings.push(ring);
    }

    for (let p = 0; p < nSegs; p++) {
      const a = rings[p]!;
      const b = rings[p + 1]!;
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        this.pushTri(a[s]!, b[sn]!, b[s]!);
        this.pushTri(a[s]!, a[sn]!, b[sn]!);
      }
    }

    if (capTop) {
      const topPt = points[points.length - 1]!;
      const topRing = rings[rings.length - 1]!;
      const cap = this.pushVert(topPt[0], topPt[1], topPt[2], 0, 1, 0, colorTip, uvChannelX, 1, isFoliage);
      for (let s = 0; s < sides; s++) {
        this.pushTri(topRing[s]!, topRing[(s + 1) % sides]!, cap);
      }
    }
  }

  /** Horizontal hemp twine ring around a bamboo stake (authentic garden detail). */
  addTwineRing(x: number, y: number, z: number, radius: number, thickness: number, color = 0xc9af7a): void {
    const sides = 6;
    const h = thickness * 0.5;
    const bot: number[] = [];
    const top: number[] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      bot.push(this.pushVert(x + ca * radius, y - h, z + sa * radius, ca, -0.3, sa, color, UV_WOODY_X, 0.2, false));
      top.push(this.pushVert(x + ca * radius, y + h, z + sa * radius, ca, 0.3, sa, color, UV_WOODY_X, 0.8, false));
    }
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides;
      this.pushTri(bot[i]!, top[i]!, top[n]!);
      this.pushTri(bot[i]!, top[n]!, bot[n]!);
    }
  }

  /** Plump glossy 3D fruit / root bulb / berry / pod with smooth normals. */
  addFruit(o: FruitOpts): void {
    const sides = o.sides ?? 5;
    const rings = o.rings ?? 2;
    const rz = o.rz ?? o.rx;
    const ribAmp = o.ribAmp ?? 0;
    const taperTop = o.taperTop ?? 1;
    const taperBot = o.taperBottom ?? 1;
    const cTop = o.colorTop;
    const cMid = o.colorMid ?? o.colorTop;
    const cBot = o.colorBottom ?? o.colorMid ?? o.colorTop;
    const uvX = o.uvChannelX ?? UV_FRUIT_X;

    const cy = Math.cos(o.yaw ?? 0);
    const sy = Math.sin(o.yaw ?? 0);
    const ctx = Math.cos(o.tiltX ?? 0);
    const stx = Math.sin(o.tiltX ?? 0);
    const ctz = Math.cos(o.tiltZ ?? 0);
    const stz = Math.sin(o.tiltZ ?? 0);

    const xform = (lx: number, ly: number, lz: number): [number, number, number] => {
      // tiltZ -> tiltX -> yaw
      const x1 = lx * ctz - ly * stz;
      const y1 = lx * stz + ly * ctz;
      const z1 = lz;
      const y2 = y1 * ctx - z1 * stx;
      const z2 = y1 * stx + z1 * ctx;
      const x2 = x1;
      return [
        x2 * cy + z2 * sy,
        y2,
        -x2 * sy + z2 * cy,
      ];
    };

    const [topDx, topDy, topDz] = xform(0, o.ry, 0);
    const [topNx, topNy, topNz] = xform(0, 1, 0);
    const vNorth = this.pushVert(
      o.x + topDx, o.y + topDy, o.z + topDz,
      topNx, topNy, topNz,
      cTop, uvX, 1.0, false,
    );

    const latRings: number[][] = [];
    for (let r = 1; r <= rings; r++) {
      const phi = (r / (rings + 1)) * Math.PI; // 0 (north) .. PI (south)
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);
      const taper = cosP > 0 ? 1 + (taperTop - 1) * cosP : 1 + (taperBot - 1) * (-cosP);
      const colHex = cosP >= 0 ? lerpHex(cMid, cTop, cosP) : lerpHex(cMid, cBot, -cosP);
      const ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const theta = (s / sides) * Math.PI * 2;
        const rib = ribAmp > 0 ? 1 + ribAmp * Math.cos(theta * sides) : 1;
        const lx = Math.cos(theta) * sinP * o.rx * taper * rib;
        const ly = cosP * o.ry;
        const lz = Math.sin(theta) * sinP * rz * taper * rib;
        const [dx, dy, dz] = xform(lx, ly, lz);
        const [nx, ny, nz] = xform(Math.cos(theta) * sinP, cosP, Math.sin(theta) * sinP);
        ring.push(this.pushVert(o.x + dx, o.y + dy, o.z + dz, nx, ny, nz, colHex, uvX, 0.5 + 0.5 * cosP, false));
      }
      latRings.push(ring);
    }

    const [botDx, botDy, botDz] = xform(0, -o.ry, 0);
    const [botNx, botNy, botNz] = xform(0, -1, 0);
    const vSouth = this.pushVert(
      o.x + botDx, o.y + botDy, o.z + botDz,
      botNx, botNy, botNz,
      cBot, uvX, 0.0, false,
    );

    // North cap
    const first = latRings[0]!;
    for (let s = 0; s < sides; s++) {
      this.pushTri(vNorth, first[(s + 1) % sides]!, first[s]!);
    }
    // Middle belts
    for (let r = 0; r < latRings.length - 1; r++) {
      const a = latRings[r]!;
      const b = latRings[r + 1]!;
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        this.pushTri(a[s]!, a[sn]!, b[sn]!);
        this.pushTri(a[s]!, b[sn]!, b[s]!);
      }
    }
    // South cap
    const last = latRings[latRings.length - 1]!;
    for (let s = 0; s < sides; s++) {
      this.pushTri(last[s]!, last[(s + 1) % sides]!, vSouth);
    }
  }

  /** Sculpted 5-pointed star blossom (Borage blue star, Tomato/Potato/Strawberry bloom). */
  addStarFlower(
    x: number,
    y: number,
    z: number,
    radius: number,
    petalOuter: number,
    petalInner: number,
    centerCol: number,
    petals = 5,
    yaw = 0,
    tilt = 0.25,
  ): void {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const nx = sy * Math.sin(tilt);
    const ny = Math.cos(tilt);
    const nz = cy * Math.sin(tilt);
    const tx = cy;
    const tz = -sy;
    const bx = ny * tz;
    const by = -nx * tz + nz * tx;
    const bz = -ny * tx;

    const hub = this.pushVert(x + nx * radius * 0.14, y + ny * radius * 0.14, z + nz * radius * 0.14, nx, ny, nz, centerCol, UV_PETAL_X, 0.2, false);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * Math.PI * 2;
      const aL = a - Math.PI / petals * 0.62;
      const aR = a + Math.PI / petals * 0.62;
      const pt = (ang: number, rad: number, lift: number): [number, number, number] => {
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        return [
          x + (tx * ca + bx * sa) * rad + nx * lift,
          y + (by * sa) * rad + ny * lift,
          z + (tz * ca + bz * sa) * rad + nz * lift,
        ];
      };
      const pL = pt(aL, radius * 0.42, radius * 0.08);
      const pR = pt(aR, radius * 0.42, radius * 0.08);
      const pTip = pt(a, radius, -radius * 0.12);
      const iL = this.pushVert(pL[0], pL[1], pL[2], nx, ny, nz, petalInner, UV_PETAL_X, 0.5, false);
      const iR = this.pushVert(pR[0], pR[1], pR[2], nx, ny, nz, petalInner, UV_PETAL_X, 0.5, false);
      const iTip = this.pushVert(pTip[0], pTip[1], pTip[2], nx, ny, nz, petalOuter, UV_PETAL_X, 1.0, false);
      this.pushTri(hub, iL, iTip);
      this.pushTri(hub, iTip, iR);
    }
  }

  /** Sculpted flaring trumpet/cupped blossom (Nasturtium vermilion, Zucchini golden squash bell). */
  addTrumpetFlower(
    x: number,
    y: number,
    z: number,
    radius: number,
    petalOuter: number,
    petalCore: number,
    yaw = 0,
    tilt = 0.35,
  ): void {
    const petals = 5;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const nx = sy * Math.sin(tilt);
    const ny = Math.cos(tilt);
    const nz = cy * Math.sin(tilt);
    const tx = cy;
    const tz = -sy;
    const bx = ny * tz;
    const by = nz * tx - nx * tz;
    const bz = -ny * tx;

    const throat = this.pushVert(
      x - nx * radius * 0.38,
      y - ny * radius * 0.38,
      z - nz * radius * 0.38,
      nx, ny, nz,
      petalCore, UV_PETAL_X, 0.1, false,
    );
    const rimVerts: number[] = [];
    for (let i = 0; i < petals * 2; i++) {
      const a = (i / (petals * 2)) * Math.PI * 2;
      const isPeak = i % 2 === 0;
      const r = isPeak ? radius : radius * 0.62;
      const lift = isPeak ? radius * 0.34 : radius * 0.14;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = x + (tx * ca + bx * sa) * r + nx * lift;
      const py = y + by * sa * r + ny * lift;
      const pz = z + (tz * ca + bz * sa) * r + nz * lift;
      rimVerts.push(
        this.pushVert(
          px, py, pz,
          nx + (tx * ca + bx * sa) * 0.35, ny, nz + (tz * ca + bz * sa) * 0.35,
          isPeak ? petalOuter : lerpHex(petalCore, petalOuter, 0.65),
          UV_PETAL_X, isPeak ? 1.0 : 0.6, false,
        ),
      );
    }
    for (let i = 0; i < rimVerts.length; i++) {
      this.pushTri(throat, rimVerts[i]!, rimVerts[(i + 1) % rimVerts.length]!);
    }
  }

  /** Lush ruffled pompom flower globe (Marigold tangerine-gold, Chives purple ball). */
  addPompomFlower(
    x: number,
    y: number,
    z: number,
    radius: number,
    outerCol: number,
    innerCol: number,
    squishY = 0.78,
  ): void {
    this.addFruit({
      x,
      y,
      z,
      rx: radius,
      ry: radius * squishY,
      rz: radius,
      colorTop: innerCol,
      colorMid: outerCol,
      colorBottom: lerpHex(outerCol, 0x703008, 0.3),
      sides: 6,
      rings: 2,
      ribAmp: 0.20,
      uvChannelX: UV_PETAL_X,
    });
  }

  /** Flat-topped lace umbel flower head (Dill chartreuse, Cilantro white). */
  addUmbelFlower(
    x: number,
    y: number,
    z: number,
    radius: number,
    colorA: number,
    colorB: number,
    rnd: () => number,
  ): void {
    const count = 3;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.3;
      const dist = i === 0 ? 0 : radius * (0.55 + rnd() * 0.35);
      const fx = x + Math.cos(a) * dist;
      const fz = z + Math.sin(a) * dist;
      const fy = y + (i === 0 ? radius * 0.14 : 0);
      this.addFruit({
        x: fx,
        y: fy,
        z: fz,
        rx: radius * 0.32,
        ry: radius * 0.18,
        colorTop: colorA,
        colorMid: colorB,
        sides: 4,
        rings: 1,
        uvChannelX: UV_PETAL_X,
      });
    }
  }

  /**
   * Finalize into ONE indexed THREE.BufferGeometry, base-anchored at y = 0,
   * scaled so max.y matches `targetHeight`, and gently constrained horizontally
   * when `maxSpread` is exceeded (with inverse-transpose normal renormalization
   * so PBR lighting stays physically accurate).
   */
  toGeometry(targetHeight: number, maxSpread?: number): THREE.BufferGeometry {
    const nVerts = this.pos.length / 3;
    if (nVerts === 0) {
      // Guard against empty geometry
      this.addLeaf({
        ox: 0, oy: 0, oz: 0,
        yaw: 0, pitch: 0.8,
        len: Math.max(0.05, targetHeight),
        wid: Math.max(0.02, targetHeight * 0.35),
        colorBase: 0x3b7a2c,
        colorTip: 0x6ab344,
        segs: 2,
      });
    }

    const posArr = new Float32Array(this.pos);
    const normArr = new Float32Array(this.norm);
    const colArr = new Float32Array(this.col);
    const uvArr = new Float32Array(this.uv);

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < posArr.length; i += 3) {
      const x = posArr[i]!;
      const y = posArr[i + 1]!;
      const z = posArr[i + 2]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }

    if (Number.isFinite(minY) && Number.isFinite(maxY)) {
      const shiftY = -minY;
      const rawH = Math.max(1e-4, maxY + shiftY);
      const scaleY = targetHeight > 1e-4 ? targetHeight / rawH : 1;
      const rawSpread = Math.max(1e-4, maxX - minX, maxZ - minZ);
      const scaledSpread = rawSpread * scaleY;
      const scaleXZ =
        maxSpread !== undefined && maxSpread > 1e-4 && scaledSpread > maxSpread
          ? (maxSpread / scaledSpread) * scaleY
          : scaleY;

      const invXZ = scaleXZ > 1e-6 ? 1 / scaleXZ : 1;
      const invY = scaleY > 1e-6 ? 1 / scaleY : 1;
      const needNormFix = Math.abs(scaleXZ - scaleY) > 1e-5;

      for (let i = 0; i < posArr.length; i += 3) {
        posArr[i] = posArr[i]! * scaleXZ;
        posArr[i + 1] = (posArr[i + 1]! + shiftY) * scaleY;
        posArr[i + 2] = posArr[i + 2]! * scaleXZ;
        if (needNormFix) {
          const nx = normArr[i]! * invXZ;
          const ny = normArr[i + 1]! * invY;
          const nz = normArr[i + 2]! * invXZ;
          const len = Math.hypot(nx, ny, nz) || 1;
          normArr[i] = nx / len;
          normArr[i + 1] = ny / len;
          normArr[i + 2] = nz / len;
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normArr, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    geo.setIndex(this.idx);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

// ---------------------------------------------------------------------------
// Shared Early-Stage Builders (Stage 0 Cotyledons & Stage 1 Seedling)
// ---------------------------------------------------------------------------

function buildStage0Sprout(
  b: BotanicalMeshBuilder,
  H: number,
  leafYoung: number,
  leafTip: number,
  stemCol: number,
  rnd: () => number,
): void {
  const stemH = H * 0.52;
  b.addStem([[0, 0, 0], [0.004, stemH, 0]], H * 0.06, H * 0.04, 4, stemCol, leafYoung, UV_WOODY_X);
  const yaw0 = rnd() * Math.PI * 2;
  b.addLeaf({
    ox: 0, oy: stemH * 0.92, oz: 0,
    yaw: yaw0, pitch: 0.45,
    len: H * 0.68, wid: H * 0.30,
    arch: 0.25, cup: 0.16,
    colorBase: leafYoung, colorTip: leafTip,
    shape: 'spoon', segs: 2,
  });
  b.addLeaf({
    ox: 0, oy: stemH * 0.92, oz: 0,
    yaw: yaw0 + Math.PI + (rnd() - 0.5) * 0.2, pitch: 0.48,
    len: H * 0.68, wid: H * 0.30,
    arch: 0.25, cup: 0.16,
    colorBase: leafYoung, colorTip: leafTip,
    shape: 'spoon', segs: 2,
  });
  // Tiny central emerging plumule
  b.addLeaf({
    ox: 0, oy: stemH * 0.95, oz: 0,
    yaw: yaw0 + Math.PI * 0.5, pitch: 1.12,
    len: H * 0.42, wid: H * 0.16,
    arch: 0.12, cup: 0.1,
    colorBase: leafTip, colorTip: lerpHex(leafTip, 0xdff59a, 0.35),
    shape: 'ovate', segs: 2,
  });
}

function buildStage1Seedling(
  b: BotanicalMeshBuilder,
  H: number,
  baseCol: number,
  tipCol: number,
  stemCol: number,
  shape: LeafShape,
  rnd: () => number,
): void {
  const stemH = H * 0.42;
  b.addStem([[0, 0, 0], [(rnd() - 0.5) * H * 0.05, stemH, (rnd() - 0.5) * H * 0.05]], H * 0.055, H * 0.035, 4, stemCol, baseCol, UV_WOODY_X);
  const count = 4;
  const yawOff = rnd() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const yaw = yawOff + (i / count) * Math.PI * 2 + (rnd() - 0.5) * 0.28;
    const isUpper = i >= 2;
    b.addLeaf({
      ox: 0, oy: stemH * (isUpper ? 0.95 : 0.65), oz: 0,
      yaw, pitch: isUpper ? 0.62 : 0.30,
      len: H * (isUpper ? 0.62 : 0.72),
      wid: H * (shape === 'lance' ? 0.14 : 0.28),
      arch: 0.28, cup: 0.14,
      colorBase: baseCol, colorTip: tipCol,
      shape, segs: 2,
    });
  }
}

function buildHarvestedStubble(
  b: BotanicalMeshBuilder,
  H: number,
  stemCol: number,
  leafCol: number,
  rnd: () => number,
): void {
  const stalks = 3;
  for (let i = 0; i < stalks; i++) {
    const a = (i / stalks) * Math.PI * 2 + rnd() * 0.5;
    const r = H * 0.18;
    const sh = H * (0.65 + rnd() * 0.35);
    b.addStem(
      [[Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r * 1.3, sh, Math.sin(a) * r * 1.3]],
      H * 0.09, H * 0.06, 4, stemCol, lerpHex(stemCol, 0xcab072, 0.5), UV_WOODY_X, true,
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    b.addLeaf({
      ox: 0, oy: H * 0.25, oz: 0,
      yaw: a, pitch: 0.15,
      len: H * 0.9, wid: H * 0.34,
      arch: 0.35, cup: 0.1,
      colorBase: leafCol, colorTip: lerpHex(leafCol, 0x9ea05c, 0.45),
      shape: 'ovate', segs: 2,
    });
  }
}

function addBoltedSeedStalk(b: BotanicalMeshBuilder, H: number, stemCol: number, flowerCol: number, rnd: () => number): void {
  const topY = H * 1.12;
  b.addStem([[0, H * 0.2, 0], [H * 0.04, H * 0.65, -H * 0.03], [-H * 0.02, topY, H * 0.02]], H * 0.032, H * 0.015, 4, stemCol, lerpHex(stemCol, 0xb8a65a, 0.4), UV_WOODY_X);
  b.addUmbelFlower(-H * 0.02, topY, H * 0.02, H * 0.12, flowerCol, lerpHex(flowerCol, 0xd8c868, 0.4), rnd);
}

// ---------------------------------------------------------------------------
// Species-Specific Botanical Builders
// ---------------------------------------------------------------------------

/** 1. TOMATO — Natural bamboo stake + twine + compound pinnate foliage + glossy red tomato trusses. */
function buildTomato(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x2d5e22;
  const leafTip = 0x528f34;
  const stemCol = 0x43732a;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x7cb83c, 0x9fd450, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, 0x45802c, 0x6ca83e, stemCol, 'ovate', rnd); return; }

  const spread = H * 0.24;
  // Natural bamboo/cedar garden stake + hemp twine ties (stages 3-5)
  if (stage >= 3) {
    const sx = -spread * 0.14;
    const sz = -spread * 0.10;
    const stakeH = H * 1.03;
    b.addStem(
      [[sx, 0, sz], [sx * 0.8, stakeH, sz * 0.8]],
      Math.max(0.009, H * 0.013), Math.max(0.007, H * 0.010), 5,
      0x8b6f45, 0xa88b5a, UV_WOODY_X, true,
    );
    b.addTwineRing(sx * 0.9, H * 0.44, sz * 0.9, Math.max(0.018, H * 0.024), Math.max(0.008, H * 0.010));
    if (stage >= 4) {
      b.addTwineRing(sx * 0.85, H * 0.74, sz * 0.85, Math.max(0.016, H * 0.021), Math.max(0.008, H * 0.010));
    }
  }

  // Sturdy curving main green vine stem
  b.addStem(
    [[0, 0, 0], [spread * 0.08, H * 0.35, spread * 0.05], [-spread * 0.04, H * 0.68, spread * 0.08], [spread * 0.02, H * 0.92, 0]],
    H * 0.018, H * 0.009, 4, 0x3b6924, 0x528832, UV_WOODY_X,
  );

  // Arching compound pinnate leaf sprays along the vine
  const tiers = stage >= 4 ? 5 : stage === 3 ? 4 : 3;
  const yawStart = rnd() * Math.PI * 2;
  for (let t = 0; t < tiers; t++) {
    const frac = (t + 0.65) / (tiers + 0.35);
    const ty = H * (0.18 + frac * 0.72);
    const leavesInTier = t === tiers - 1 ? 2 : 3;
    for (let k = 0; k < leavesInTier; k++) {
      const yaw = yawStart + t * 2.15 + (k / leavesInTier) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
      const len = spread * (0.88 - frac * 0.22) * (0.9 + rnd() * 0.2);
      const wid = len * 0.36;
      b.addLeaf({
        ox: Math.sin(yaw) * H * 0.015,
        oy: ty,
        oz: Math.cos(yaw) * H * 0.015,
        yaw,
        pitch: 0.22 + frac * 0.28 + (rnd() - 0.5) * 0.15,
        len,
        wid,
        arch: 0.42,
        cup: 0.12,
        ruffle: 0.10,
        colorBase: leafBase,
        colorTip: lerpHex(leafTip, 0x6eb040, frac * 0.5),
        shape: 'lobed',
        segs: t >= 2 ? 3 : 2,
      });
    }
  }

  // Tiny golden-yellow star blossoms (stages 3-4)
  if (!sm.omitFlowers && (stage === 3 || stage === 4)) {
    const flCount = stage === 3 ? 4 : 2;
    for (let i = 0; i < flCount; i++) {
      const a = yawStart + i * 1.9 + 0.4;
      const fy = H * (0.58 + (i / flCount) * 0.28);
      const r = spread * 0.52;
      b.addStarFlower(Math.sin(a) * r, fy, Math.cos(a) * r, H * 0.036, 0xf7d832, 0xe8b218, 0xb87e0c, 5, a, 0.45);
    }
  }

  // Glossy hanging red tomato clusters (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    const fruitCount = stage >= 5 ? 6 : 4;
    for (let i = 0; i < fruitCount; i++) {
      const a = yawStart + i * 2.28 + 0.5;
      const frac = 0.26 + (i / fruitCount) * 0.52;
      const r = spread * (0.36 + (i % 2) * 0.16);
      const ripe = stage >= 5 || i < 3;
      const overColor = sm.overripe ? 0x991814 : ripe ? 0xdf2519 : 0xeb7822;
      const crownColor = sm.overripe ? 0x7a1412 : ripe ? 0xf54224 : 0x9fb834;
      const fRad = H * (0.046 + (i % 3) * 0.007);
      b.addFruit({
        x: Math.sin(a) * r,
        y: H * frac,
        z: Math.cos(a) * r,
        rx: fRad,
        ry: fRad * 0.88,
        colorTop: crownColor,
        colorMid: overColor,
        colorBottom: lerpHex(overColor, 0x8f140c, 0.35),
        sides: i < 3 ? 5 : 4,
        rings: 2,
      });
    }
  }
}

/** 2. PEPPER & EGGPLANT — Forked bushy stem, glossy smooth ovate canopy, hanging bell peppers / eggplants. */
function buildPepperOrEggplant(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  isEggplant: boolean,
): void {
  const leafBase = isEggplant ? 0x2f592c : 0x245a24;
  const leafTip = isEggplant ? 0x4e8242 : 0x488e36;
  const stemCol = 0x3f6b2c;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x76b43a, 0x9ad24e, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, 0x3b7a2c, 0x62a43c, stemCol, 'ovate', rnd); return; }

  const spread = H * 0.42;
  // Forked woody-green stem
  b.addStem([[0, 0, 0], [0, H * 0.34, 0]], H * 0.032, H * 0.024, 5, 0x526434, stemCol, UV_WOODY_X);
  const branches = 3;
  const yawOff = rnd() * Math.PI * 2;
  for (let br = 0; br < branches; br++) {
    const a = yawOff + (br / branches) * Math.PI * 2;
    const bx = Math.sin(a) * spread * 0.32;
    const bz = Math.cos(a) * spread * 0.32;
    b.addStem([[0, H * 0.30, 0], [bx, H * 0.72, bz]], H * 0.020, H * 0.012, 4, stemCol, leafBase, UV_WOODY_X);

    const leavesPerBranch = stage >= 4 ? 4 : 3;
    for (let l = 0; l < leavesPerBranch; l++) {
      const ly = H * (0.44 + (l / leavesPerBranch) * 0.44);
      const lyaw = a + (l - 1.5) * 1.15 + (rnd() - 0.5) * 0.25;
      const frac = l / leavesPerBranch;
      b.addLeaf({
        ox: bx * (0.45 + frac * 0.55),
        oy: ly,
        oz: bz * (0.45 + frac * 0.55),
        yaw: lyaw,
        pitch: 0.16 + frac * 0.36,
        len: spread * (isEggplant ? 0.78 : 0.66) * (0.85 + rnd() * 0.25),
        wid: spread * (isEggplant ? 0.34 : 0.26),
        arch: 0.36,
        cup: 0.14,
        colorBase: leafBase,
        colorTip: leafTip,
        shape: 'ovate',
        segs: 3,
      });
    }
  }

  // Crown leaves
  for (let i = 0; i < 3; i++) {
    const a = yawOff + i * 2.1 + 0.6;
    b.addLeaf({
      ox: 0, oy: H * 0.78, oz: 0,
      yaw: a, pitch: 0.48,
      len: spread * 0.52, wid: spread * 0.22,
      arch: 0.30, cup: 0.16,
      colorBase: leafBase, colorTip: lerpHex(leafTip, 0x76b848, 0.35),
      shape: 'ovate', segs: 2,
    });
  }

  // Blossoms (stage 3)
  if (!sm.omitFlowers && stage === 3) {
    for (let i = 0; i < 3; i++) {
      const a = yawOff + i * 2.1 + 0.5;
      b.addStarFlower(
        Math.sin(a) * spread * 0.45, H * 0.62, Math.cos(a) * spread * 0.45,
        H * 0.055,
        isEggplant ? 0x8f5ed4 : 0xfaf7ee,
        isEggplant ? 0x6e3fb4 : 0xede8d6,
        0xe8c434, 5, a, 0.4,
      );
    }
  }

  // Glossy hanging bell peppers or aubergine eggplants (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    const count = isEggplant ? 3 : stage >= 5 ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const a = yawOff + (i / count) * Math.PI * 2 + 0.35;
      const r = spread * (0.34 + (i % 2) * 0.14);
      const fy = H * (0.38 + (i % 3) * 0.12);
      if (isEggplant) {
        b.addFruit({
          x: Math.sin(a) * r, y: fy, z: Math.cos(a) * r,
          rx: H * 0.068, ry: H * 0.115,
          colorTop: 0x3b6c28, // green calyx
          colorMid: sm.overripe ? 0x3a1c3c : 0x4c1d6e,
          colorBottom: 0x2f1047,
          sides: 5, rings: 2, taperTop: 0.65, taperBottom: 1.15, tiltZ: 0.14, yaw: a,
        });
      } else {
        const isRipe = stage >= 5 || i < 2;
        const fCol = sm.overripe ? 0x941a12 : isRipe ? (i % 2 === 0 ? 0xe02618 : 0xf25c1a) : 0x5c9c2c;
        b.addFruit({
          x: Math.sin(a) * r, y: fy, z: Math.cos(a) * r,
          rx: H * 0.072, ry: H * 0.095,
          colorTop: lerpHex(fCol, 0xff7838, 0.25),
          colorMid: fCol,
          colorBottom: lerpHex(fCol, 0x8a140c, 0.35),
          sides: 5, rings: 2, ribAmp: 0.14, taperTop: 1.05, taperBottom: 0.82, tiltZ: 0.12, yaw: a,
        });
      }
    }
  }
}

/** 3. BASIL / HERB CLUMP (Basil, Mint, Parsley, Cilantro, Dill). */
function buildHerbClump(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'basil' | 'mint' | 'parsley' | 'cilantro' | 'dill',
): void {
  const palettes: Record<typeof kind, [number, number, number, number]> = {
    basil: [0x1c6426, 0x44a23c, 0x357a2e, 0xf2eed8],
    mint: [0x1f5c30, 0x42924e, 0x346e3c, 0xc982d4],
    parsley: [0x267028, 0x54aa40, 0x387d32, 0xe8efbc],
    cilantro: [0x388034, 0x6ab84e, 0x4a8f40, 0xf5f4ea],
    dill: [0x367348, 0x66a66a, 0x488254, 0xdcd634],
  };
  const [leafBase, leafTip, stemCol, flowerCol] = palettes[kind];
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x76b840, 0x9cd656, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, kind === 'basil' ? 'spoon' : 'ovate', rnd); return; }

  const spread = H * (kind === 'dill' ? 0.42 : 0.60);
  const stems = kind === 'dill' ? 4 : 5;
  const yawOff = rnd() * Math.PI * 2;

  for (let s = 0; s < stems; s++) {
    const a = yawOff + (s / stems) * Math.PI * 2 + (rnd() - 0.5) * 0.3;
    const lean = spread * (s === 0 ? 0.08 : 0.34);
    const sh = H * (s === 0 ? 0.88 : 0.68 + rnd() * 0.22);
    b.addStem(
      [[0, 0, 0], [Math.sin(a) * lean * 0.5, sh * 0.52, Math.cos(a) * lean * 0.5], [Math.sin(a) * lean, sh, Math.cos(a) * lean]],
      H * 0.028, H * 0.014, 4, stemCol, leafBase, UV_WOODY_X,
    );

    const pairs = stage >= 4 ? 3 : 2;
    for (let p = 0; p < pairs; p++) {
      const f = (p + 0.7) / (pairs + 0.3);
      const ox = Math.sin(a) * lean * f;
      const oy = sh * f;
      const oz = Math.cos(a) * lean * f;
      const pairYaw = a + (p % 2 === 0 ? 0.75 : -0.75) + (rnd() - 0.5) * 0.3;

      for (const side of [-1, 1]) {
        const lShape: LeafShape =
          kind === 'basil' ? 'spoon' : kind === 'dill' ? 'lance' : kind === 'parsley' || kind === 'cilantro' ? 'lobed' : 'ovate';
        b.addLeaf({
          ox, oy, oz,
          yaw: pairYaw + (side === 1 ? 0 : Math.PI * 0.85),
          pitch: 0.22 + f * 0.35,
          len: spread * (kind === 'dill' ? 0.62 : 0.50) * (1.05 - f * 0.25),
          wid: spread * (kind === 'dill' ? 0.11 : kind === 'basil' ? 0.28 : 0.22),
          arch: kind === 'basil' ? 0.28 : 0.38,
          cup: kind === 'basil' ? 0.32 : 0.15,
          ruffle: kind === 'parsley' ? 0.26 : kind === 'mint' ? 0.12 : 0.05,
          colorBase: leafBase,
          colorTip: leafTip,
          shape: lShape,
          segs: 2,
        });
      }
    }

    // Terminal bloom spikes / umbels (stage 4-5)
    if (!sm.omitFlowers && stage >= 4 && s < 3 && (kind === 'dill' || kind === 'cilantro' || stage >= 5)) {
      if (kind === 'dill' || kind === 'cilantro') {
        b.addUmbelFlower(Math.sin(a) * lean, sh + H * 0.06, Math.cos(a) * lean, H * 0.14, flowerCol, lerpHex(flowerCol, leafTip, 0.25), rnd);
      } else {
        b.addFruit({
          x: Math.sin(a) * lean, y: sh + H * 0.07, z: Math.cos(a) * lean,
          rx: H * 0.036, ry: H * 0.085,
          colorTop: flowerCol, colorMid: lerpHex(flowerCol, leafTip, 0.25), colorBottom: leafBase,
          sides: 4, rings: 1, uvChannelX: UV_PETAL_X,
        });
      }
    }
  }
  if (sm.bolted && (kind === 'basil' || kind === 'cilantro')) {
    addBoltedSeedStalk(b, H, stemCol, flowerCol, rnd);
  }
}

/** 4. LETTUCE — Lush overlapping 3-tier ruffled rosette from creamy lime heart to emerald outer leaves. */
function buildLettuce(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const outerBase = 0x3b7e28;
  const outerTip = 0x6ab43c;
  const heartBase = 0xc5e486;
  const heartTip = 0x90cc4e;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x86ab58, outerBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x88c848, 0xb0e266, 0x6ea640, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, 0x5ca038, 0x88c84c, 0x5d943a, 'spoon', rnd); return; }

  const spread = H * 0.62; // Lush wide market-garden rosette!
  const yawOff = rnd() * Math.PI * 2;
  const tiers: Array<{ count: number; pitch: number; len: number; wid: number; arch: number; cup: number; c0: number; c1: number; yOff: number }> = [
    // Outer spreading wrapper leaves
    { count: stage >= 4 ? 7 : 5, pitch: 0.26, len: spread * 1.02, wid: spread * 0.46, arch: 0.28, cup: 0.24, c0: outerBase, c1: outerTip, yOff: H * 0.06 },
    // Middle ruffled leaves
    { count: stage >= 3 ? 6 : 4, pitch: 0.64, len: spread * 0.88, wid: spread * 0.42, arch: 0.18, cup: 0.30, c0: 0x549c34, c1: 0x84c448, yOff: H * 0.14 },
    // Creamy lime cupped heart
    { count: stage >= 3 ? 5 : 3, pitch: 1.06, len: spread * 0.68, wid: spread * 0.34, arch: -0.06, cup: 0.36, c0: heartBase, c1: heartTip, yOff: H * 0.20 },
  ];

  for (let t = 0; t < tiers.length; t++) {
    const tr = tiers[t]!;
    for (let i = 0; i < tr.count; i++) {
      const yaw = yawOff + t * 0.52 + (i / tr.count) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
      b.addLeaf({
        ox: Math.sin(yaw) * spread * 0.08 * (2 - t),
        oy: tr.yOff,
        oz: Math.cos(yaw) * spread * 0.08 * (2 - t),
        yaw,
        pitch: tr.pitch + (rnd() - 0.5) * 0.12,
        len: tr.len * (0.9 + rnd() * 0.18),
        wid: tr.wid,
        arch: tr.arch,
        cup: tr.cup,
        ruffle: 0.20,
        colorBase: tr.c0,
        colorTip: tr.c1,
        colorMidrib: 0xdaf0a6,
        shape: 'spoon',
        segs: 3,
      });
    }
  }
  if (sm.bolted) addBoltedSeedStalk(b, H, 0x6ea442, 0xe8d84c, rnd);
}

/** 5. SPINACH / ARUGULA / SWISS CHARD — Open leafy greens rosettes. */
function buildOpenGreens(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'spinach' | 'arugula' | 'chard',
): void {
  const leafBase = kind === 'spinach' ? 0x1a5026 : kind === 'arugula' ? 0x357830 : 0x1e592b;
  const leafTip = kind === 'spinach' ? 0x38843c : kind === 'arugula' ? 0x66ab46 : 0x3e8c44;
  const stemCol = kind === 'chard' ? 0xcc2636 : 0x6ba84e;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6eb03c, 0x94ce50, 0x5c9438, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, kind === 'arugula' ? 'lobed' : 'cordate', rnd); return; }

  const spread = H * (kind === 'chard' ? 0.58 : 0.72);
  const count = kind === 'chard' ? (stage >= 4 ? 10 : 7) : stage >= 4 ? 14 : 9;
  const yawOff = rnd() * Math.PI * 2;
  for (let i = 0; i < count; i++) {
    const inner = i >= Math.floor(count * 0.55);
    const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.2;
    const stalkCol = kind === 'chard' ? (i % 3 === 0 ? 0xe88e1e : 0xcf2438) : 0x76b458;
    const petioleLen = kind === 'chard' ? H * 0.36 : H * 0.14;
    const px = Math.sin(yaw) * petioleLen * 0.52;
    const py = petioleLen * (inner ? 0.92 : 0.62);
    const pz = Math.cos(yaw) * petioleLen * 0.52;
    if (kind === 'chard' || !inner) {
      b.addStem([[0, 0, 0], [px, py, pz]], H * 0.025, H * 0.018, 4, stalkCol, stalkCol, UV_WOODY_X);
    }
    b.addLeaf({
      ox: px, oy: py, oz: pz,
      yaw,
      pitch: kind === 'chard' ? (inner ? 0.92 : 0.58) : (inner ? 0.68 : 0.26),
      len: spread * (inner ? 0.68 : 0.92) * (0.9 + rnd() * 0.2),
      wid: spread * (kind === 'arugula' ? 0.22 : 0.38),
      arch: kind === 'chard' ? 0.24 : 0.26,
      cup: kind === 'chard' ? 0.22 : 0.16,
      ruffle: kind === 'chard' ? 0.18 : kind === 'arugula' ? 0.14 : 0.04,
      colorBase: leafBase,
      colorTip: leafTip,
      colorMidrib: kind === 'chard' ? stalkCol : lerpHex(leafTip, 0xc8e498, 0.35),
      shape: kind === 'arugula' ? 'lobed' : 'cordate',
      segs: 3,
    });
  }
  if (sm.bolted) addBoltedSeedStalk(b, H, 0x58943c, 0xd8da62, rnd);
}

/** 6. KALE / BROCCOLI / CABBAGE / CAULIFLOWER — Sculptural blue-green brassicas. */
function buildBrassica(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'kale' | 'broccoli' | 'cabbage' | 'cauliflower',
): void {
  const leafBase = kind === 'kale' ? 0x1d4d42 : 0x265c4a;
  const leafTip = kind === 'kale' ? 0x3f846b : 0x4c8e74;
  const midrib = 0xc4dec4;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x5c8064, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6eb052, 0x94ce70, 0x528848, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x4c7e5a, 'ovate', rnd); return; }

  const spread = H * (kind === 'kale' ? 0.56 : 0.72);
  const yawOff = rnd() * Math.PI * 2;
  // Stout brassica stem
  b.addStem([[0, 0, 0], [0, H * (kind === 'kale' ? 0.42 : 0.30), 0]], H * 0.055, H * 0.045, 5, 0x5b7c5c, 0x7aa078, UV_WOODY_X);

  const leafCount = kind === 'kale' ? (stage >= 4 ? 13 : 9) : stage >= 4 ? 9 : 7;
  for (let i = 0; i < leafCount; i++) {
    const f = i / Math.max(1, leafCount - 1);
    const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.18;
    const oy = H * (0.12 + f * (kind === 'kale' ? 0.34 : 0.18));
    b.addLeaf({
      ox: Math.sin(yaw) * H * 0.05,
      oy,
      oz: Math.cos(yaw) * H * 0.05,
      yaw,
      pitch: kind === 'kale' ? (0.45 + f * 0.65) : (0.28 + f * 0.42),
      len: spread * (kind === 'kale' ? (1.05 - f * 0.25) : 0.96),
      wid: spread * (kind === 'kale' ? 0.34 : 0.46),
      arch: kind === 'kale' ? 0.26 : 0.22,
      cup: kind === 'kale' ? 0.18 : 0.28,
      ruffle: kind === 'kale' ? 0.32 : 0.12,
      colorBase: leafBase,
      colorTip: leafTip,
      colorMidrib: midrib,
      shape: kind === 'kale' ? 'lobed' : 'spoon',
      segs: kind === 'kale' ? 4 : 3,
    });
  }

  // Central head / curd / broccoli crown (stages 3-5)
  if (!sm.omitFruit && stage >= 3 && kind !== 'kale') {
    const headScale = stage >= 5 ? 1.0 : stage === 4 ? 0.85 : 0.62;
    if (kind === 'cabbage') {
      b.addFruit({
        x: 0, y: H * 0.48, z: 0,
        rx: spread * 0.44 * headScale, ry: H * 0.36 * headScale,
        colorTop: 0x8cc69c, colorMid: 0x5c9e74, colorBottom: 0x3b7454,
        sides: 6, rings: 2, ribAmp: 0.08, uvChannelX: 0.5,
      });
    } else if (kind === 'cauliflower') {
      const r = spread * 0.36 * headScale;
      b.addFruit({
        x: 0, y: H * 0.50, z: 0,
        rx: r, ry: H * 0.28 * headScale,
        colorTop: 0xf4efe2, colorMid: 0xe4dcc8, colorBottom: 0xcbc2ab,
        sides: 6, rings: 2, ribAmp: 0.16, uvChannelX: UV_PETAL_X,
      });
    } else if (kind === 'broccoli') {
      // Domed broccoli crown + side florets
      const r = spread * 0.34 * headScale;
      b.addFruit({
        x: 0, y: H * 0.66, z: 0,
        rx: r, ry: H * 0.22 * headScale,
        colorTop: 0x388446, colorMid: 0x226032, colorBottom: 0x194724,
        sides: 6, rings: 2, ribAmp: 0.16, uvChannelX: 0.5,
      });
      for (let i = 0; i < 4; i++) {
        const a = yawOff + (i / 4) * Math.PI * 2;
        b.addFruit({
          x: Math.sin(a) * r * 0.72, y: H * 0.58, z: Math.cos(a) * r * 0.72,
          rx: r * 0.48, ry: H * 0.14 * headScale,
          colorTop: 0x347d42, colorMid: 0x1e582e, colorBottom: 0x174222,
          sides: 5, rings: 1, uvChannelX: 0.5,
        });
      }
    }
  }
}

/** 7. CARROT / RADISH / BEET — Peeking colorful root shoulder + feathery / lobed greens! */
function buildRootCrop(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'carrot' | 'radish' | 'beet',
): void {
  const leafBase = kind === 'carrot' ? 0x357828 : kind === 'radish' ? 0x38842c : 0x24622b;
  const leafTip = kind === 'carrot' ? 0x6ab542 : kind === 'radish' ? 0x6cb846 : 0x458e40;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x5c8e3a, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x7ac044, 0xa2dc5a, 0x5e9a38, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x548e36, kind === 'carrot' ? 'lance' : 'ovate', rnd); return; }

  const yawOff = rnd() * Math.PI * 2;
  // Peeking root shoulder at soil surface (stages 2-5)
  if (!sm.omitFruit && stage >= 2) {
    const bulbScale = stage >= 5 ? 1.0 : stage === 4 ? 0.85 : stage === 3 ? 0.68 : 0.48;
    if (kind === 'radish') {
      // Iconic glossy crimson-red with white-tipped radish bulb half-peeking from loam!
      b.addFruit({
        x: 0, y: H * 0.13 * bulbScale, z: 0,
        rx: H * 0.16 * bulbScale, ry: H * 0.14 * bulbScale,
        colorTop: 0xe62436, colorMid: 0xd01c2e, colorBottom: 0xf4efe8,
        sides: 6, rings: 2,
      });
    } else if (kind === 'carrot') {
      // Bright orange carrot shoulder crown peeking cleanly at soil line
      b.addFruit({
        x: 0, y: H * 0.055 * bulbScale, z: 0,
        rx: H * 0.105 * bulbScale, ry: H * 0.065 * bulbScale,
        colorTop: 0xf27a1a, colorMid: 0xdc5e10, colorBottom: 0xb8480a,
        sides: 6, rings: 1,
      });
    } else {
      // Deep crimson beet crown
      b.addFruit({
        x: 0, y: H * 0.10 * bulbScale, z: 0,
        rx: H * 0.15 * bulbScale, ry: H * 0.11 * bulbScale,
        colorTop: 0x8e1c42, colorMid: 0x6e1232, colorBottom: 0x520c24,
        sides: 6, rings: 2,
      });
    }
  }

  const baseY = kind === 'radish' ? H * 0.22 : kind === 'beet' ? H * 0.17 : H * 0.08;
  const spread = H * (kind === 'carrot' ? 0.44 : 0.56);

  if (kind === 'carrot') {
    // Airy feathery fern-like multi-frond carrot foliage
    const fronds = stage >= 4 ? 14 : 9;
    for (let i = 0; i < fronds; i++) {
      const inner = i >= Math.floor(fronds * 0.55);
      const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.22;
      b.addLeaf({
        ox: Math.sin(yaw) * H * 0.03,
        oy: baseY,
        oz: Math.cos(yaw) * H * 0.03,
        yaw,
        pitch: inner ? 0.96 : 0.48 + (rnd() - 0.5) * 0.16,
        len: H * (inner ? 0.82 : 0.96) * (0.88 + rnd() * 0.22),
        wid: spread * 0.24,
        arch: 0.46,
        cup: 0.08,
        ruffle: 0.28,
        colorBase: leafBase,
        colorTip: leafTip,
        shape: 'lobed',
        segs: 3,
      });
    }
  } else {
    // Lively lobed radish greens or red-veined beet leaves
    const leaves = stage >= 4 ? 9 : 6;
    for (let i = 0; i < leaves; i++) {
      const inner = i >= Math.floor(leaves * 0.6);
      const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.2;
      const midCol = kind === 'beet' ? 0xc22854 : 0xaad878;
      if (kind === 'beet') {
        b.addStem(
          [[0, baseY * 0.85, 0], [Math.sin(yaw) * H * 0.12, baseY + H * 0.14, Math.cos(yaw) * H * 0.12]],
          H * 0.022, H * 0.015, 3, 0xb0224a, 0xc92c58, UV_WOODY_X,
        );
      }
      b.addLeaf({
        ox: Math.sin(yaw) * H * (kind === 'beet' ? 0.10 : 0.04),
        oy: kind === 'beet' ? baseY + H * 0.12 : baseY,
        oz: Math.cos(yaw) * H * (kind === 'beet' ? 0.10 : 0.04),
        yaw,
        pitch: inner ? 0.84 : 0.38,
        len: H * (inner ? 0.68 : 0.84) * (0.9 + rnd() * 0.18),
        wid: spread * (kind === 'beet' ? 0.36 : 0.34),
        arch: 0.34,
        cup: 0.14,
        ruffle: kind === 'radish' ? 0.18 : 0.08,
        colorBase: leafBase,
        colorTip: leafTip,
        colorMidrib: midCol,
        shape: kind === 'radish' ? 'lobed' : 'cordate',
        segs: 3,
      });
    }
  }
}

/** 8. CUCURBITS — Zucchini, Cucumber, Pumpkin, Melon. */
function buildCucurbit(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'zucchini' | 'cucumber' | 'pumpkin' | 'melon',
): void {
  const leafBase = kind === 'zucchini' ? 0x1d5224 : kind === 'cucumber' ? 0x2a6624 : 0x285e24;
  const leafTip = kind === 'zucchini' ? 0x42843e : kind === 'cucumber' ? 0x529638 : 0x4e8c36;
  const midrib = kind === 'zucchini' ? 0x9ec498 : 0x9ac674;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x4f7d32, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x74b63c, 0x9ad450, 0x4f8430, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x4c7e30, 'cordate', rnd); return; }

  const spread = H * (kind === 'zucchini' ? 0.72 : kind === 'pumpkin' ? 0.76 : 0.64);
  const yawOff = rnd() * Math.PI * 2;
  const leafCount = stage >= 4 ? 10 : 7;

  // Sprawling vine / spiky crown petioles + huge lobed leaves
  for (let i = 0; i < leafCount; i++) {
    const inner = i >= Math.floor(leafCount * 0.6);
    const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.22;
    const petLen = spread * (inner ? 0.35 : 0.58);
    const py = H * (inner ? 0.58 : 0.40);
    const px = Math.sin(yaw) * petLen;
    const pz = Math.cos(yaw) * petLen;

    b.addStem([[0, H * 0.05, 0], [px, py, pz]], H * 0.028, H * 0.018, 3, 0x4a782c, 0x5e8f38, UV_WOODY_X);
    b.addLeaf({
      ox: px, oy: py, oz: pz,
      yaw,
      pitch: inner ? 0.48 : 0.16,
      len: spread * (kind === 'zucchini' ? 0.72 : 0.62) * (0.9 + rnd() * 0.2),
      wid: spread * (kind === 'zucchini' ? 0.46 : 0.42),
      arch: 0.34,
      cup: 0.10,
      ruffle: 0.20,
      colorBase: leafBase,
      colorTip: leafTip,
      colorMidrib: midrib,
      shape: 'lobed',
      segs: 3,
    });
  }

  // Golden squash/cucumber trumpet blossoms (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    const flCount = stage === 3 ? 3 : 2;
    for (let i = 0; i < flCount; i++) {
      const a = yawOff + i * 2.3 + 0.5;
      const r = spread * 0.42;
      b.addTrumpetFlower(
        Math.sin(a) * r, H * 0.42, Math.cos(a) * r,
        H * (kind === 'zucchini' || kind === 'pumpkin' ? 0.14 : 0.10),
        kind === 'zucchini' || kind === 'pumpkin' ? 0xf59d18 : 0xf7cf24,
        0xffe45c, a, 0.38,
      );
    }
  }

  // Signature cucurbit fruits (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    if (kind === 'zucchini') {
      const count = stage >= 5 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const a = yawOff + (i / count) * Math.PI * 2 + 0.7;
        const r = spread * 0.38;
        b.addFruit({
          x: Math.sin(a) * r, y: H * 0.14, z: Math.cos(a) * r,
          rx: H * 0.085, ry: H * 0.26,
          colorTop: 0x2f7036, colorMid: 0x184c22, colorBottom: 0x103818,
          sides: 5, rings: 2, ribAmp: 0.06, tiltX: Math.PI * 0.44, yaw: a,
        });
      }
    } else if (kind === 'cucumber') {
      const count = stage >= 5 ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const a = yawOff + (i / count) * Math.PI * 2 + 0.4;
        const r = spread * 0.44;
        b.addFruit({
          x: Math.sin(a) * r, y: H * 0.16, z: Math.cos(a) * r,
          rx: H * 0.072, ry: H * 0.24,
          colorTop: 0x3b8434, colorMid: 0x1f5e24, colorBottom: 0x16471b,
          sides: 5, rings: 2, ribAmp: 0.10, tiltX: Math.PI * 0.42, yaw: a,
        });
      }
    } else if (kind === 'pumpkin') {
      // Hero ribbed heirloom orange pumpkin resting cleanly on bed
      const a = yawOff + 0.6;
      const r = spread * 0.32;
      const pR = H * (stage >= 5 ? 0.34 : 0.25);
      const px = Math.sin(a) * r;
      const pz = Math.cos(a) * r;
      b.addFruit({
        x: px, y: pR * 0.76, z: pz,
        rx: pR, ry: pR * 0.76,
        colorTop: stage >= 5 ? 0xf0821c : 0xd99e32,
        colorMid: stage >= 5 ? 0xe06814 : 0x9aa434,
        colorBottom: 0xa6440a,
        sides: 7, rings: 2, ribAmp: 0.16,
      });
      b.addStem([[px, pR * 1.42, pz], [px + pR * 0.12, pR * 1.72, pz]], pR * 0.14, pR * 0.08, 4, 0x4b6428, 0x5c4a26, UV_WOODY_X, true);
    } else {
      // Netted golden cantaloupe melon
      const a = yawOff + 0.8;
      const r = spread * 0.32;
      const mR = H * (stage >= 5 ? 0.27 : 0.20);
      b.addFruit({
        x: Math.sin(a) * r, y: mR * 0.88, z: Math.cos(a) * r,
        rx: mR, ry: mR * 0.88,
        colorTop: 0xdec074, colorMid: 0xc29e52, colorBottom: 0x8d7a3c,
        sides: 6, rings: 2, ribAmp: 0.08,
      });
    }
  }
}

/** 9. BUSH BEAN — Compact bushy trifoliate foliage, white blooms, hanging crisp green bean pods. */
function buildBushBean(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x2b6b28;
  const leafTip = 0x569c3c;
  const stemCol = 0x447a30;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x76b83e, 0x9cd654, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'cordate', rnd); return; }

  const spread = H * 0.48;
  const branches = 4;
  const yawOff = rnd() * Math.PI * 2;
  b.addStem([[0, 0, 0], [0, H * 0.32, 0]], H * 0.032, H * 0.022, 4, stemCol, leafBase, UV_WOODY_X);

  for (let br = 0; br < branches; br++) {
    const a = yawOff + (br / branches) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const bx = Math.sin(a) * spread * 0.38;
    const bz = Math.cos(a) * spread * 0.38;
    const by = H * (0.64 + (br % 2) * 0.14);
    b.addStem([[0, H * 0.26, 0], [bx, by, bz]], H * 0.020, H * 0.012, 4, stemCol, leafBase, UV_WOODY_X);

    // Trifoliate leaflet cluster at branch crown
    for (let k = -1; k <= 1; k++) {
      b.addLeaf({
        ox: bx, oy: by, oz: bz,
        yaw: a + k * 0.92,
        pitch: 0.24 + (k === 0 ? 0.16 : 0),
        len: spread * 0.56, wid: spread * 0.26,
        arch: 0.36, cup: 0.12,
        colorBase: leafBase, colorTip: leafTip,
        shape: 'cordate', segs: 2,
      });
    }
    // Lower side leaf
    b.addLeaf({
      ox: bx * 0.5, oy: H * 0.42, oz: bz * 0.5,
      yaw: a + 0.5, pitch: 0.22,
      len: spread * 0.50, wid: spread * 0.24,
      arch: 0.38, cup: 0.10,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'ovate', segs: 2,
    });
  }

  // Delicate white bean flowers (stage 3-4)
  if (!sm.omitFlowers && (stage === 3 || stage === 4)) {
    for (let i = 0; i < 3; i++) {
      const a = yawOff + i * 2.1 + 0.4;
      b.addStarFlower(Math.sin(a) * spread * 0.45, H * 0.72, Math.cos(a) * spread * 0.45, H * 0.052, 0xf8f6ee, 0xeae5d4, 0xd8c84a, 5, a, 0.35);
    }
  }

  // Hanging clusters of crisp slender green bean pods (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    const pods = stage >= 5 ? 7 : 5;
    for (let i = 0; i < pods; i++) {
      const a = yawOff + (i / pods) * Math.PI * 2 + 0.3;
      const r = spread * (0.36 + (i % 2) * 0.14);
      b.addFruit({
        x: Math.sin(a) * r, y: H * (0.40 + (i % 3) * 0.08), z: Math.cos(a) * r,
        rx: H * 0.022, ry: H * 0.125,
        colorTop: 0x6ec444, colorMid: 0x4ca22e, colorBottom: 0x357c20,
        sides: 4, rings: 1, tiltZ: 0.15, yaw: a,
      });
    }
  }
}

/** 10. PEA & POLE BEAN — Bamboo climbing stake, twining leafy vines, blossoms, hanging pods! */
function buildClimbingLegume(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  isPea: boolean,
): void {
  const leafBase = isPea ? 0x3d7c44 : 0x2b6a28;
  const leafTip = isPea ? 0x6eb368 : 0x549a3c;
  const stemCol = isPea ? 0x528d48 : 0x42782e;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x7ec050, 0xa2dc6c, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'spoon', rnd); return; }

  const spread = H * 0.22;
  // Tall slender bamboo stake + twine tie (stages 2-5)
  b.addStem([[0, 0, 0], [0, H * 1.02, 0]], Math.max(0.008, H * 0.011), Math.max(0.006, H * 0.008), 5, 0x94784d, 0xb29664, UV_WOODY_X, true);
  if (stage >= 3) b.addTwineRing(0, H * 0.55, 0, Math.max(0.016, H * 0.020), Math.max(0.007, H * 0.008));

  // Spiraling climbing vine wrapping around the stake
  const vinePts: [number, number, number][] = [];
  const spiralSteps = 7;
  const yawOff = rnd() * Math.PI * 2;
  for (let i = 0; i <= spiralSteps; i++) {
    const f = i / spiralSteps;
    const ang = yawOff + f * Math.PI * 3.4;
    const vr = spread * (0.24 - f * 0.08);
    vinePts.push([Math.sin(ang) * vr, H * (0.04 + f * 0.88), Math.cos(ang) * vr]);
  }
  b.addStem(vinePts, H * 0.011, H * 0.006, 4, stemCol, leafTip, UV_WOODY_X);

  // Paired leaflets + tendrils up the vine
  const nodes = stage >= 4 ? 7 : 5;
  for (let n = 0; n < nodes; n++) {
    const f = (n + 0.5) / (nodes + 0.2);
    const ang = yawOff + f * Math.PI * 3.4;
    const vr = spread * 0.22;
    const ox = Math.sin(ang) * vr;
    const oy = H * (0.14 + f * 0.76);
    const oz = Math.cos(ang) * vr;
    for (const side of [-1, 1]) {
      b.addLeaf({
        ox, oy, oz,
        yaw: ang + side * 0.65,
        pitch: 0.28 + f * 0.2,
        len: spread * (isPea ? 0.54 : 0.68),
        wid: spread * (isPea ? 0.30 : 0.32),
        arch: 0.30, cup: 0.14,
        colorBase: leafBase, colorTip: leafTip,
        shape: isPea ? 'spoon' : 'cordate',
        segs: 2,
      });
    }
  }

  // Crisp white flowers (stages 3-4)
  if (!sm.omitFlowers && (stage === 3 || stage === 4)) {
    for (let i = 0; i < 4; i++) {
      const a = yawOff + i * 1.9 + 0.5;
      b.addStarFlower(Math.sin(a) * spread * 0.42, H * (0.48 + i * 0.11), Math.cos(a) * spread * 0.42, H * 0.040, 0xfaf8f2, 0xeae6d8, 0xd4d05c, 5, a, 0.4);
    }
  }

  // Hanging plump snap-pea pods / long pole beans (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    const pods = stage >= 5 ? 6 : 4;
    for (let i = 0; i < pods; i++) {
      const a = yawOff + i * 2.1 + 0.8;
      const r = spread * 0.38;
      b.addFruit({
        x: Math.sin(a) * r, y: H * (0.30 + (i / pods) * 0.48), z: Math.cos(a) * r,
        rx: H * (isPea ? 0.022 : 0.016),
        ry: H * (isPea ? 0.070 : 0.105),
        colorTop: isPea ? 0x76cc4c : 0x5eb238,
        colorMid: isPea ? 0x52a834 : 0x428a26,
        colorBottom: 0x347520,
        sides: 4, rings: 1, tiltZ: 0.16, yaw: a,
      });
    }
  }
}

/** 11. MARIGOLD — Feathery dark-green bush crowned by radiant tangerine & gold pompom blossoms! */
function buildMarigold(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x265922;
  const leafTip = 0x488232;
  const stemCol = 0x3b6c2c;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x72b03c, 0x98ce50, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'lobed', rnd); return; }

  const spread = H * 0.58;
  const yawOff = rnd() * Math.PI * 2;
  // Feathery divided bush foliage
  const fronds = stage >= 4 ? 12 : 8;
  for (let i = 0; i < fronds; i++) {
    const inner = i >= Math.floor(fronds * 0.55);
    const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.2;
    b.addLeaf({
      ox: Math.sin(yaw) * spread * 0.08,
      oy: H * (inner ? 0.34 : 0.16),
      oz: Math.cos(yaw) * spread * 0.08,
      yaw,
      pitch: inner ? 0.72 : 0.32,
      len: spread * (inner ? 0.68 : 0.88),
      wid: spread * 0.24,
      arch: 0.36, cup: 0.10, ruffle: 0.24,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'lobed', segs: 2,
    });
  }

  // Radiant multi-layered tangerine & gold pompom blossoms (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    const blooms = stage >= 5 ? 7 : stage === 4 ? 5 : 3;
    for (let i = 0; i < blooms; i++) {
      const isCenter = i === 0;
      const a = yawOff + i * 2.39996;
      const r = isCenter ? 0 : spread * (0.34 + (i % 2) * 0.18);
      const bx = Math.sin(a) * r;
      const bz = Math.cos(a) * r;
      const by = H * (isCenter ? 0.88 : 0.70 + (i % 3) * 0.08);
      b.addStem([[bx * 0.3, H * 0.28, bz * 0.3], [bx, by - H * 0.06, bz]], H * 0.018, H * 0.012, 3, stemCol, leafBase, UV_WOODY_X);
      // Softened heritage marigold blooms with warm per-plant & per-flower variation
      const hueShift = rnd();
      const outerC = lerpHex(0xdc7218, 0xe89c24, (i % 3 === 0 ? hueShift : 1 - hueShift) * 0.85);
      const innerC = lerpHex(0xc88e20, 0xedb83a, (i % 2 === 0 ? hueShift : 1 - hueShift) * 0.8);
      b.addPompomFlower(bx, by, bz, H * (isCenter ? 0.145 : 0.118 + (i % 2) * 0.018), outerC, innerC, 0.76);
    }
  }
}

/** 12. NASTURTIUM — Trailing mound of round shield-shaped blue-green peltate leaves + fiery vermilion trumpets! */
function buildNasturtium(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x357548;
  const leafTip = 0x5ca068;
  const stemCol = 0x4f8d54;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6cb468, 0x94d286, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'spoon', rnd); return; }

  const spread = H * 0.68;
  const yawOff = rnd() * Math.PI * 2;
  const leaves = stage >= 4 ? 13 : 9;

  for (let i = 0; i < leaves; i++) {
    const inner = i >= Math.floor(leaves * 0.55);
    const yaw = yawOff + i * 2.39996 + (rnd() - 0.5) * 0.25;
    const len = spread * (inner ? 0.52 : 0.74);
    b.addLeaf({
      ox: Math.sin(yaw) * spread * 0.14,
      oy: H * (inner ? 0.36 : 0.16),
      oz: Math.cos(yaw) * spread * 0.14,
      yaw,
      pitch: inner ? 0.72 : 0.32,
      len,
      wid: len * 0.5,
      arch: 0.22,
      cup: 0.16,
      colorBase: leafBase,
      colorTip: leafTip,
      colorMidrib: 0xcfe89e,
      shape: 'peltate',
    });
  }

  // Fiery vermilion-orange & scarlet trumpet blossoms (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    const blooms = stage >= 5 ? 6 : stage === 4 ? 4 : 3;
    for (let i = 0; i < blooms; i++) {
      const a = yawOff + i * 2.25 + 0.6;
      const r = spread * (0.28 + (i % 2) * 0.28);
      const bx = Math.sin(a) * r;
      const bz = Math.cos(a) * r;
      const by = H * (0.62 + (i % 3) * 0.12);
      const outerCol = i % 2 === 0 ? 0xf23b16 : 0xff6b12;
      const coreCol = 0xffc624;
      b.addTrumpetFlower(bx, by, bz, H * 0.145, outerCol, coreCol, a, 0.36);
    }
  }
}

/** 13. BORAGE — Broad sage-green leaves crowned with electric sky-blue 5-pointed star flowers! */
function buildBorage(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x3b6844;
  const leafTip = 0x649262;
  const stemCol = 0x527d54;
  if (sm.stubble) { buildHarvestedStubble(b, H, stemCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6ea668, 0x94c686, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'ovate', rnd); return; }

  const spread = H * 0.44;
  const yawOff = rnd() * Math.PI * 2;
  const stems = 3;

  for (let s = 0; s < stems; s++) {
    const a = yawOff + (s / stems) * Math.PI * 2;
    const bx = Math.sin(a) * spread * 0.28;
    const bz = Math.cos(a) * spread * 0.28;
    const sh = H * (0.76 + (s === 0 ? 0.14 : 0));
    b.addStem([[0, 0, 0], [bx * 0.6, sh * 0.5, bz * 0.6], [bx, sh, bz]], H * 0.026, H * 0.014, 4, stemCol, leafTip, UV_WOODY_X);

    const leavesPerStem = stage >= 4 ? 4 : 3;
    for (let l = 0; l < leavesPerStem; l++) {
      const f = (l + 0.4) / leavesPerStem;
      const lyaw = a + l * 1.65;
      b.addLeaf({
        ox: bx * f * 0.7, oy: sh * (0.22 + f * 0.52), oz: bz * f * 0.7,
        yaw: lyaw, pitch: 0.18 + f * 0.3,
        len: spread * (0.86 - f * 0.26), wid: spread * 0.34,
        arch: 0.38, cup: 0.14,
        colorBase: leafBase, colorTip: leafTip, colorMidrib: 0x9dc29c,
        shape: 'ovate', segs: 3,
      });
    }
  }

  // Unmistakable electric sky-blue 5-pointed star flowers with dark center cone (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    const blooms = stage >= 5 ? 7 : stage === 4 ? 5 : 3;
    for (let i = 0; i < blooms; i++) {
      const a = yawOff + i * 2.15 + 0.3;
      const r = spread * (i === 0 ? 0.08 : 0.32 + (i % 2) * 0.16);
      b.addStarFlower(
        Math.sin(a) * r,
        H * (0.76 + (i % 3) * 0.08),
        Math.cos(a) * r,
        H * 0.095,
        0x3676ff, 0x74aeff, 0x1a1e38, 5, a, 0.42,
      );
    }
  }
}

/** 14. SWEET CORN — Tall jointed stalk, sweeping arching blades, golden tassel, husked ears. */
function buildSweetCorn(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x326a24;
  const leafTip = 0x66a43c;
  const stemCol = 0x528832;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x9e8c50, 0x7a8a44, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x7cc040, 0xa2dc58, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'lance', rnd); return; }

  const spread = H * 0.22;
  const yawOff = rnd() * Math.PI * 2;
  // Tall sturdy jointed corn stalk
  b.addStem(
    [[0, 0, 0], [H * 0.015, H * 0.48, 0], [0, H * 0.90, 0]],
    H * 0.022, H * 0.011, 5, 0x48782c, 0x62963c, UV_WOODY_X,
  );

  const blades = stage >= 4 ? 9 : 6;
  for (let i = 0; i < blades; i++) {
    const f = (i + 0.5) / (blades + 0.4);
    const yaw = yawOff + i * 2.55;
    b.addLeaf({
      ox: 0, oy: H * (0.14 + f * 0.68), oz: 0,
      yaw, pitch: 0.55 + (1 - f) * 0.2,
      len: spread * (1.25 - f * 0.28),
      wid: spread * 0.22,
      arch: 0.72, cup: 0.16,
      colorBase: leafBase, colorTip: leafTip, colorMidrib: 0xb0d878,
      shape: 'lance', segs: 3,
    });
  }

  // Golden branching tassel at crown (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    for (let i = 0; i < 3; i++) {
      const a = yawOff + (i / 3) * Math.PI * 2;
      b.addStem(
        [[0, H * 0.88, 0], [Math.sin(a) * spread * 0.24, H * 1.0, Math.cos(a) * spread * 0.24]],
        H * 0.010, H * 0.004, 3, 0xc9a844, 0xebd062, UV_PETAL_X,
      );
    }
  }

  // Plump husked corn ears with golden silk (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    for (let i = 0; i < 2; i++) {
      const a = yawOff + i * Math.PI + 0.6;
      const ex = Math.sin(a) * H * 0.042;
      const ez = Math.cos(a) * H * 0.042;
      const ey = H * (0.44 + i * 0.12);
      b.addFruit({
        x: ex, y: ey, z: ez,
        rx: H * 0.032, ry: H * 0.095,
        colorTop: 0xebd042, colorMid: 0x6ca63c, colorBottom: 0x457c28,
        sides: 5, rings: 2, tiltZ: 0.24, yaw: a,
      });
    }
  }
}

/** 15. WHEAT & WINTER RYE — Dense swaying sheaf of slender culms & bearded golden grain heads. */
function buildGrainSheaf(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  isRye: boolean,
): void {
  const ripeT = stage >= 5 ? 1.0 : stage === 4 ? 0.65 : 0;
  const leafBase = isRye ? 0x3b6e42 : lerpHex(0x467c32, 0xb89638, ripeT);
  const leafTip = isRye ? 0x649a60 : lerpHex(0x76b046, 0xe2be52, ripeT);
  if (sm.stubble) { buildHarvestedStubble(b, H, 0xc2a85c, 0xa8924c, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x7ec048, 0xa4dc60, 0x5c9638, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, 0x4c8836, 0x76b448, 0x487c32, 'lance', rnd); return; }

  const spread = H * 0.24;
  const culms = stage >= 4 ? 8 : 6;
  const yawOff = rnd() * Math.PI * 2;
  for (let i = 0; i < culms; i++) {
    const a = yawOff + (i / culms) * Math.PI * 2 + (rnd() - 0.5) * 0.35;
    const baseR = spread * (i === 0 ? 0.04 : 0.28);
    const leanR = spread * (0.42 + rnd() * 0.35);
    const ch = H * (0.82 + rnd() * 0.18);
    const bx = Math.sin(a) * baseR;
    const bz = Math.cos(a) * baseR;
    const tx = Math.sin(a) * leanR;
    const tz = Math.cos(a) * leanR;
    b.addStem(
      [[bx, 0, bz], [(bx + tx) * 0.5, ch * 0.54, (bz + tz) * 0.5], [tx, ch * 0.86, tz]],
      H * 0.011, H * 0.006, 3, leafBase, leafTip, UV_WOODY_X,
    );
    // Slender grass blade
    b.addLeaf({
      ox: (bx + tx) * 0.4, oy: ch * 0.35, oz: (bz + tz) * 0.4,
      yaw: a + (rnd() - 0.5) * 0.8, pitch: 0.72,
      len: H * 0.46, wid: H * 0.036,
      arch: 0.65, cup: 0.10,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'lance', segs: 2,
    });
    // Bearded grain head (stages 3-5)
    if (!sm.omitFruit && stage >= 3) {
      const headCol = isRye ? (stage >= 5 ? 0xc2ab64 : 0x78a468) : (stage >= 4 ? 0xe5be4a : 0x8cb852);
      b.addFruit({
        x: tx, y: ch * 0.93, z: tz,
        rx: H * 0.022, ry: H * 0.095,
        colorTop: lerpHex(headCol, 0xfff0a0, 0.25),
        colorMid: headCol,
        colorBottom: lerpHex(headCol, 0x94762a, 0.3),
        sides: 4, rings: 1, tiltZ: 0.18, yaw: a, uvChannelX: UV_PETAL_X,
      });
    }
  }
}

/** 16. SUNFLOWER — Tall thick stalk, broad heart leaves, iconic golden-rayed flower head! */
function buildSunflower(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x2c6424;
  const leafTip = 0x529236;
  const stemCol = 0x46782e;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x786c42, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x78ba3c, 0x9ed654, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'cordate', rnd); return; }

  const spread = H * 0.24;
  const yawOff = rnd() * Math.PI * 2;
  b.addStem(
    [[0, 0, 0], [0, H * 0.48, 0], [Math.sin(yawOff) * H * 0.04, H * 0.88, Math.cos(yawOff) * H * 0.04]],
    H * 0.024, H * 0.015, 5, 0x3f6e28, 0x588a36, UV_WOODY_X,
  );
  const leaves = stage >= 4 ? 7 : 5;
  for (let i = 0; i < leaves; i++) {
    const f = (i + 0.6) / (leaves + 0.5);
    const yaw = yawOff + i * 2.4;
    b.addLeaf({
      ox: 0, oy: H * (0.18 + f * 0.58), oz: 0,
      yaw, pitch: 0.25 + f * 0.2,
      len: spread * (1.05 - f * 0.30), wid: spread * 0.52,
      arch: 0.42, cup: 0.12,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'cordate', segs: 3,
    });
  }

  // Iconic tilted golden sunflower disc (stages 3-5)
  if (!sm.omitFlowers && stage >= 3) {
    const hx = Math.sin(yawOff) * H * 0.05;
    const hy = H * 0.90;
    const hz = Math.cos(yawOff) * H * 0.05;
    const r = H * (stage >= 4 ? 0.16 : 0.10);
    // Dark seeded center disc
    b.addFruit({
      x: hx, y: hy, z: hz,
      rx: r * 0.58, ry: r * 0.28, rz: r * 0.58,
      colorTop: 0x3d2310, colorMid: 0x2c180a, colorBottom: 0x456e28,
      sides: 7, rings: 1, tiltX: 0.85, yaw: yawOff, uvChannelX: UV_WOODY_X,
    });
    // 10 radiating bright golden ray petals
    b.addStarFlower(hx, hy, hz, r, 0xffbe12, 0xffd834, 0x4a2a12, 10, yawOff, 0.85);
  }
}

/** 17. ALLIUMS — Onion, Garlic, Leek (peeking bulb/shank + upright tubular/strap blue-green fan). */
function buildAllium(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'onion' | 'garlic' | 'leek',
): void {
  const leafBase = kind === 'leek' ? 0x3b7650 : 0x3c7d52;
  const leafTip = kind === 'leek' ? 0x62a274 : 0x66ad76;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x86a278, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6eb468, 0x92d086, 0x5c9658, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x528858, 'lance', rnd); return; }

  const yawOff = rnd() * Math.PI * 2;
  if (!sm.omitFruit && stage >= 2) {
    const s = stage >= 5 ? 1.0 : 0.65 + (stage - 2) * 0.12;
    if (kind === 'leek') {
      b.addStem([[0, 0, 0], [0, H * 0.34, 0]], H * 0.08 * s, H * 0.075 * s, 6, 0xeeeade, 0xb8d4aa, UV_WOODY_X);
    } else {
      b.addFruit({
        x: 0, y: H * 0.09 * s, z: 0,
        rx: H * 0.14 * s, ry: H * 0.10 * s,
        colorTop: kind === 'garlic' ? 0xeee8dc : 0xd48c3e,
        colorMid: kind === 'garlic' ? 0xdcd2c2 : 0xb86e28,
        colorBottom: kind === 'garlic' ? 0xc2b6a4 : 0x8c501c,
        sides: 6, rings: 2, ribAmp: kind === 'garlic' ? 0.12 : 0.04,
      });
    }
  }

  const blades = kind === 'leek' ? 7 : 9;
  const baseY = kind === 'leek' ? H * 0.28 : H * 0.14;
  for (let i = 0; i < blades; i++) {
    const yaw = kind === 'leek' ? yawOff + (i % 2 === 0 ? 0 : Math.PI) + (rnd() - 0.5) * 0.35 : yawOff + i * 2.39996;
    b.addLeaf({
      ox: 0, oy: baseY, oz: 0,
      yaw,
      pitch: 0.92 + (i % 3) * 0.16,
      len: H * (0.74 + (i % 3) * 0.10),
      wid: H * (kind === 'leek' ? 0.095 : 0.045),
      arch: kind === 'leek' ? 0.42 : 0.35,
      cup: kind === 'leek' ? 0.34 : 0.22,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'lance', segs: 3,
    });
  }
}

/** 18. POTATO — Mounded leafy bush over hilled soil + crisp white-lavender star blossoms. */
function buildPotato(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x2d6828;
  const leafTip = 0x54963c;
  const stemCol = 0x457c30;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x867848, 0x6c7c3e, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x76b640, 0x9ad254, stemCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, stemCol, 'ovate', rnd); return; }

  const spread = H * 0.56;
  const yawOff = rnd() * Math.PI * 2;
  const stems = 4;
  for (let s = 0; s < stems; s++) {
    const a = yawOff + (s / stems) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const bx = Math.sin(a) * spread * 0.36;
    const bz = Math.cos(a) * spread * 0.36;
    const sh = H * (0.68 + (s % 2) * 0.16);
    b.addStem([[0, 0, 0], [bx, sh, bz]], H * 0.026, H * 0.015, 4, stemCol, leafBase, UV_WOODY_X);
    for (let l = 0; l < 3; l++) {
      const f = (l + 0.5) / 3;
      b.addLeaf({
        ox: bx * f, oy: sh * (0.35 + f * 0.58), oz: bz * f,
        yaw: a + (l - 1) * 1.15, pitch: 0.22 + f * 0.3,
        len: spread * 0.56, wid: spread * 0.28,
        arch: 0.34, cup: 0.14,
        colorBase: leafBase, colorTip: leafTip,
        shape: 'ovate', segs: 2,
      });
    }
  }
  if (!sm.omitFlowers && (stage === 3 || stage === 4)) {
    for (let i = 0; i < 4; i++) {
      const a = yawOff + i * 1.6 + 0.3;
      b.addStarFlower(Math.sin(a) * spread * 0.38, H * 0.84, Math.cos(a) * spread * 0.38, H * 0.068, 0xf2ecfa, 0xd8c6f2, 0xf2cc28, 5, a, 0.35);
    }
  }
}

/** 19. STRAWBERRY — Low trifoliate mound, 5-petal white flowers, ruby-red dangling berries! */
function buildStrawberry(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x266826;
  const leafTip = 0x4e983c;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x487834, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x70b43c, 0x96d052, 0x4c8234, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x487c32, 'ovate', rnd); return; }

  const spread = H * 0.68;
  const yawOff = rnd() * Math.PI * 2;
  const leaves = stage >= 4 ? 11 : 8;
  for (let i = 0; i < leaves; i++) {
    const inner = i >= Math.floor(leaves * 0.55);
    const yaw = yawOff + i * 2.39996;
    b.addLeaf({
      ox: Math.sin(yaw) * spread * 0.10,
      oy: H * (inner ? 0.26 : 0.12),
      oz: Math.cos(yaw) * spread * 0.10,
      yaw, pitch: inner ? 0.72 : 0.30,
      len: spread * (inner ? 0.64 : 0.86), wid: spread * 0.36,
      arch: 0.34, cup: 0.16, ruffle: 0.12,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'lobed', segs: 2,
    });
  }
  if (!sm.omitFlowers && (stage === 3 || stage === 4)) {
    for (let i = 0; i < 3; i++) {
      const a = yawOff + i * 2.1 + 0.4;
      b.addStarFlower(Math.sin(a) * spread * 0.48, H * 0.64, Math.cos(a) * spread * 0.48, H * 0.10, 0xfbf9f2, 0xede8dc, 0xf2c824, 5, a, 0.35);
    }
  }
  if (!sm.omitFruit && stage >= 4) {
    const berries = stage >= 5 ? 6 : 4;
    for (let i = 0; i < berries; i++) {
      const a = yawOff + (i / berries) * Math.PI * 2 + 0.5;
      const r = spread * 0.52;
      b.addFruit({
        x: Math.sin(a) * r, y: H * 0.22, z: Math.cos(a) * r,
        rx: H * 0.095, ry: H * 0.115,
        colorTop: 0xef3638, colorMid: 0xd81c28, colorBottom: 0xa8121e,
        sides: 5, rings: 2, taperTop: 1.15, taperBottom: 0.55, tiltZ: 0.2, yaw: a,
      });
    }
  }
}

/** 20. BERRY BUSH — Raspberry canes & Blueberry woody shrub with vivid berry clusters. */
function buildBerryBush(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  isBlueberry: boolean,
): void {
  const leafBase = isBlueberry ? 0x286238 : 0x2c6828;
  const leafTip = isBlueberry ? 0x4c9252 : 0x52963c;
  const caneCol = isBlueberry ? 0x6b503c : 0x7a4836;
  if (sm.stubble) { buildHarvestedStubble(b, H, caneCol, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6cb040, 0x92ce54, caneCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, caneCol, 'ovate', rnd); return; }

  const spread = H * 0.36;
  const yawOff = rnd() * Math.PI * 2;
  const canes = 4;
  for (let c = 0; c < canes; c++) {
    const a = yawOff + (c / canes) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const ch = H * (0.76 + (c % 2) * 0.18);
    const midR = spread * 0.28;
    const topR = spread * (isBlueberry ? 0.42 : 0.54);
    b.addStem(
      [[0, 0, 0], [Math.sin(a) * midR, ch * 0.56, Math.cos(a) * midR], [Math.sin(a) * topR, ch, Math.cos(a) * topR]],
      H * 0.018, H * 0.009, 4, caneCol, lerpHex(caneCol, 0x8f6b50, 0.3), UV_WOODY_X,
    );
    for (let l = 0; l < 3; l++) {
      const f = (l + 0.5) / 3;
      b.addLeaf({
        ox: Math.sin(a) * topR * f, oy: ch * (0.36 + f * 0.55), oz: Math.cos(a) * topR * f,
        yaw: a + (l - 1) * 1.1, pitch: 0.2 + f * 0.3,
        len: spread * 0.56, wid: spread * (isBlueberry ? 0.26 : 0.30),
        arch: 0.34, cup: 0.14,
        colorBase: leafBase, colorTip: leafTip,
        shape: 'ovate', segs: 2,
      });
    }
  }
  if (!sm.omitFruit && stage >= 4) {
    const count = stage >= 5 ? 8 : 5;
    for (let i = 0; i < count; i++) {
      const a = yawOff + i * 2.1 + 0.4;
      const r = spread * (0.34 + (i % 2) * 0.22);
      const fy = H * (0.44 + (i % 3) * 0.16);
      b.addFruit({
        x: Math.sin(a) * r, y: fy, z: Math.cos(a) * r,
        rx: H * 0.032, ry: H * 0.034,
        colorTop: isBlueberry ? 0x5c7cc4 : 0xe4326e,
        colorMid: isBlueberry ? 0x344c8e : 0xc41a52,
        colorBottom: isBlueberry ? 0x203266 : 0x8e1038,
        sides: 5, rings: 1,
      });
    }
  }
}

/** 21. APPLE TREE — Sculpted bark trunk + boughs, layered orchard crown, bright red-blushed apples! */
function buildAppleTree(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x2c6224;
  const leafTip = 0x5ca03c;
  const barkCol = 0x62442c;
  if (stage === 0) { buildStage0Sprout(b, H, 0x72b03c, 0x98ce50, barkCol, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, barkCol, 'ovate', rnd); return; }

  const spread = H * 0.34;
  const yawOff = rnd() * Math.PI * 2;
  // Sculpted tapering bark trunk
  b.addStem(
    [[0, 0, 0], [H * 0.015, H * 0.26, 0], [0, H * 0.50, H * 0.01]],
    H * 0.048, H * 0.028, 6, 0x523822, barkCol, UV_WOODY_X,
  );
  // 4 spreading boughs + layered leaf sprays
  const boughs = 4;
  for (let i = 0; i < boughs; i++) {
    const a = yawOff + (i / boughs) * Math.PI * 2 + (rnd() - 0.5) * 0.25;
    const bx = Math.sin(a) * spread * 0.52;
    const bz = Math.cos(a) * spread * 0.52;
    const by = H * (0.68 + (i % 2) * 0.08);
    b.addStem([[0, H * 0.44, 0], [bx, by, bz]], H * 0.024, H * 0.012, 4, barkCol, 0x765438, UV_WOODY_X);

    // 3 angled leafy bough clusters per branch
    for (let k = 0; k < 3; k++) {
      const ka = a + (k - 1) * 1.05;
      b.addLeaf({
        ox: bx * 0.72, oy: by - H * 0.04 + k * H * 0.05, oz: bz * 0.72,
        yaw: ka, pitch: 0.18 + k * 0.22,
        len: spread * 0.72, wid: spread * 0.42,
        arch: 0.36, cup: 0.16, ruffle: 0.16,
        colorBase: leafBase, colorTip: leafTip,
        shape: 'lobed', segs: 3,
      });
    }
  }
  // Top sunlit crown sprays
  for (let i = 0; i < 4; i++) {
    const a = yawOff + i * 1.6 + 0.4;
    b.addLeaf({
      ox: 0, oy: H * 0.80, oz: 0,
      yaw: a, pitch: 0.45,
      len: spread * 0.58, wid: spread * 0.36,
      arch: 0.34, cup: 0.16, ruffle: 0.14,
      colorBase: 0x3b782c, colorTip: 0x6eb446,
      shape: 'lobed', segs: 2,
    });
  }

  // Spring pink-white apple blossoms (stage 3)
  if (!sm.omitFlowers && stage === 3) {
    for (let i = 0; i < 6; i++) {
      const a = yawOff + i * 1.05;
      const r = spread * (0.48 + (i % 2) * 0.22);
      b.addStarFlower(Math.sin(a) * r, H * (0.62 + (i % 3) * 0.10), Math.cos(a) * r, H * 0.048, 0xfcd8e4, 0xfff4f8, 0xf2c832, 5, a, 0.5);
    }
  }

  // Plump glossy red-blushed apples hanging across the canopy (stages 4-5)
  if (!sm.omitFruit && stage >= 4) {
    const apples = stage >= 5 ? 7 : 5;
    for (let i = 0; i < apples; i++) {
      const a = yawOff + i * 2.15 + 0.3;
      const r = spread * (0.44 + (i % 2) * 0.24);
      const ay = H * (0.56 + (i % 3) * 0.11);
      b.addFruit({
        x: Math.sin(a) * r, y: ay, z: Math.cos(a) * r,
        rx: H * 0.040, ry: H * 0.038,
        colorTop: 0xf45a36, colorMid: 0xd42622, colorBottom: 0xa21b18,
        sides: 5, rings: 2,
      });
    }
  }
}

/** 22. WOODY HERBS — Rosemary, Thyme, Sage, Oregano, Chives. */
function buildWoodyHerb(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'rosemary' | 'thyme' | 'sage' | 'oregano' | 'chives',
): void {
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x6a5a44, 0x4a6e4c, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x6ea858, 0x92c878, 0x5c7c4a, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, 0x42744a, 0x6ca06e, 0x5a6e4a, kind === 'chives' ? 'lance' : 'ovate', rnd); return; }

  const yawOff = rnd() * Math.PI * 2;
  if (kind === 'chives') {
    const spread = H * 0.44;
    const tubes = stage >= 4 ? 14 : 9;
    for (let i = 0; i < tubes; i++) {
      const a = yawOff + i * 2.39996;
      b.addLeaf({
        ox: Math.sin(a) * spread * 0.14, oy: 0, oz: Math.cos(a) * spread * 0.14,
        yaw: a, pitch: 0.96 + (i % 3) * 0.14,
        len: H * (0.76 + (i % 3) * 0.10), wid: H * 0.038,
        arch: 0.34, cup: 0.2,
        colorBase: 0x2c7234, colorTip: 0x56a452,
        shape: 'lance', segs: 2,
      });
    }
    if (!sm.omitFlowers && stage >= 3) {
      const globes = stage >= 5 ? 5 : 3;
      for (let i = 0; i < globes; i++) {
        const a = yawOff + i * 1.9 + 0.5;
        const r = spread * (i === 0 ? 0.08 : 0.36);
        b.addPompomFlower(Math.sin(a) * r, H * (0.86 + (i % 2) * 0.08), Math.cos(a) * r, H * 0.095, 0xb670dc, 0xd8a0f6, 0.92);
      }
    }
    return;
  }

  const palettes: Record<Exclude<typeof kind, 'chives'>, [number, number, number, LeafShape]> = {
    rosemary: [0x38664e, 0x629678, 0x8db2ec, 'lance'],
    thyme: [0x406c3c, 0x6c965c, 0xd89cc8, 'spoon'],
    sage: [0x648870, 0x94b69c, 0x9676c8, 'ovate'],
    oregano: [0x4e7c44, 0x7aa468, 0xc996c2, 'spoon'],
  };
  const [leafBase, leafTip, flCol, shape] = palettes[kind];
  const spread = H * (kind === 'thyme' ? 0.72 : 0.50);
  const stems = 5;
  for (let s = 0; s < stems; s++) {
    const a = yawOff + (s / stems) * Math.PI * 2;
    const sh = H * (0.68 + (s % 2) * 0.20);
    const lean = spread * (kind === 'thyme' ? 0.48 : 0.28);
    b.addStem([[0, 0, 0], [Math.sin(a) * lean, sh, Math.cos(a) * lean]], H * 0.024, H * 0.012, 4, 0x6b5842, 0x7c6850, UV_WOODY_X);
    for (let l = 0; l < 3; l++) {
      const f = (l + 0.5) / 3;
      b.addLeaf({
        ox: Math.sin(a) * lean * f, oy: sh * (0.3 + f * 0.62), oz: Math.cos(a) * lean * f,
        yaw: a + (l - 1) * 1.1, pitch: kind === 'rosemary' ? 0.65 : 0.34,
        len: spread * (kind === 'rosemary' ? 0.44 : 0.54),
        wid: spread * (kind === 'rosemary' ? 0.12 : 0.28),
        arch: 0.24, cup: 0.14,
        colorBase: leafBase, colorTip: leafTip,
        shape, segs: 2,
      });
    }
    if (!sm.omitFlowers && stage >= 4 && s < 3) {
      b.addPompomFlower(Math.sin(a) * lean, sh + H * 0.06, Math.cos(a) * lean, H * 0.065, flCol, lerpHex(flCol, 0xffffff, 0.3), 1.1);
    }
  }
}

/** 23. CRIMSON CLOVER — Dense trifoliate cushion + iconic deep-crimson conical plumes! */
function buildCrimsonClover(b: BotanicalMeshBuilder, H: number, stage: number, sm: StateMod, rnd: () => number): void {
  const leafBase = 0x326e32;
  const leafTip = 0x589c46;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x528040, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x70b444, 0x94d058, 0x4c8438, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x4a8038, 'spoon', rnd); return; }

  const spread = H * 0.66;
  const yawOff = rnd() * Math.PI * 2;
  const leaves = stage >= 4 ? 12 : 8;
  for (let i = 0; i < leaves; i++) {
    const yaw = yawOff + i * 2.39996;
    b.addLeaf({
      ox: Math.sin(yaw) * spread * 0.14, oy: H * 0.18, oz: Math.cos(yaw) * spread * 0.14,
      yaw, pitch: 0.45 + (i % 2) * 0.25,
      len: spread * 0.62, wid: spread * 0.32,
      arch: 0.24, cup: 0.14,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'spoon', segs: 2,
    });
  }
  if (!sm.omitFlowers && stage >= 3) {
    const plumes = stage >= 5 ? 5 : 3;
    for (let i = 0; i < plumes; i++) {
      const a = yawOff + i * 2.0 + 0.4;
      const r = spread * (i === 0 ? 0.08 : 0.38);
      const bx = Math.sin(a) * r;
      const bz = Math.cos(a) * r;
      const by = H * (0.76 + (i % 2) * 0.12);
      b.addStem([[bx * 0.4, H * 0.16, bz * 0.4], [bx, by - H * 0.12, bz]], H * 0.018, H * 0.012, 3, 0x4b7e38, 0x5c9044, UV_WOODY_X);
      b.addFruit({
        x: bx, y: by, z: bz,
        rx: H * 0.082, ry: H * 0.155,
        colorTop: 0xd93236, colorMid: 0xb21e26, colorBottom: 0x7c141c,
        sides: 5, rings: 2, taperTop: 0.55, uvChannelX: UV_PETAL_X,
      });
    }
  }
}

/** 24. MUSHROOMS — Commercial colonized substrate blocks / casing mounds + fruiting flushes! */
function buildMushroomCluster(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'oyster' | 'button' | 'shiitake',
): void {
  const capTop = kind === 'oyster' ? 0xe0d8c6 : kind === 'button' ? 0xf2ece2 : 0x86542e;
  const capMid = kind === 'oyster' ? 0xc4baa4 : kind === 'button' ? 0xdcd2c2 : 0x6b4020;
  const gillCol = kind === 'oyster' ? 0xebe4d4 : kind === 'button' ? 0xd6b09c : 0xe4d8c0;
  const stemCol = kind === 'shiitake' ? 0xd0be9e : 0xece6d8;

  // Commercial colonized fruiting substrate base:
  //  - Oyster: white mycelium-colonized sawdust block wrapped in folded filter-patch bag
  //  - Shiitake: browned hardwood sawdust synthetic fruiting log
  //  - Button: dark moist peat-moss casing compost mound
  const blockH = kind === 'button' ? H * 0.24 : H * 0.46;
  const blockR = kind === 'button' ? H * 0.42 : H * 0.28;
  if (kind === 'oyster') {
    b.addStem(
      [[0, 0, 0], [0, blockH * 0.55, 0], [0, blockH, 0]],
      blockR * 1.02, blockR * 0.92, 6, 0xd8d3c8, 0xeae6dc, UV_WOODY_X,
    );
    // Folded gusset bag collar at top of colonized block
    b.addStem(
      [[0, blockH * 0.94, 0], [0, blockH * 1.18, 0]],
      blockR * 0.56, blockR * 0.28, 5, 0xd6dde2, 0xe6ecf0, UV_FRUIT_X,
    );
  } else if (kind === 'shiitake') {
    b.addStem(
      [[0, 0, 0], [0, blockH * 0.5, 0], [0, blockH, 0]],
      blockR * 1.04, blockR * 0.94, 7, 0x4c3624, 0x5f442d, UV_WOODY_X,
    );
  } else {
    b.addFruit({
      x: 0, y: blockH * 0.45, z: 0,
      rx: blockR, ry: blockH * 0.65,
      colorTop: 0x3b2c20, colorMid: 0x32251b, colorBottom: 0x261c14,
      sides: 7, rings: 2, taperTop: 0.85, uvChannelX: UV_WOODY_X,
    });
  }

  const count = sm.stubble ? 2 : stage === 0 ? 3 : stage === 1 ? 4 : stage >= 4 ? (kind === 'oyster' ? 10 : 8) : (kind === 'oyster' ? 7 : 6);
  const spread = H * 0.58;
  const yawOff = rnd() * Math.PI * 2;

  for (let i = 0; i < count; i++) {
    const isHero = i === 0;
    const a = yawOff + i * 2.39996;
    const capTintT = rnd();
    const capWarm = rnd();
    if (kind === 'oyster') {
      // Shingled rosette of thin, scalloped pearl-oyster fan caps emerging from bag slits
      const tier = i % 3;
      const slitY = blockH * (0.40 + tier * 0.19);
      const sx = Math.sin(a) * blockR * 0.82;
      const sz = Math.cos(a) * blockR * 0.82;
      const capR = H * (isHero ? 0.24 : 0.15 + (i % 3) * 0.030) * (0.90 + capTintT * 0.20);
      const capH = capR * (0.13 + capWarm * 0.04);
      const outR = blockR * 0.80 + capR * (0.76 + (tier === 0 ? 0.12 : 0));
      const cx = Math.sin(a) * outR;
      const cy = Math.min(H * 0.88, slitY + H * (0.08 + tier * 0.07) + capWarm * H * 0.04);
      const cz = Math.cos(a) * outR;
      const oTop = lerpHex(0xf1ece1, capWarm > 0.45 ? 0xd9cfbe : 0xcfc9bc, capTintT * 0.62);
      const oMid = lerpHex(0xdfd7c8, 0xbab19f, capTintT * 0.48);
      const oGill = lerpHex(0xe8e1d2, 0xd4cbb8, capTintT * 0.32);
      // Slim curved eccentric lateral stem flaring smoothly into the fan base
      b.addStem(
        [
          [sx * 0.72, slitY - capR * 0.04, sz * 0.72],
          [Math.sin(a) * (blockR * 0.90 + capR * 0.24), cy - capH * 0.9, Math.cos(a) * (blockR * 0.90 + capR * 0.24)],
          [cx - Math.sin(a) * capR * 0.22, cy - capH * 0.35, cz - Math.cos(a) * capR * 0.22],
        ],
        capR * 0.19, capR * 0.12, 5, stemCol, oGill, UV_WOODY_X,
      );
      b.addFruit({
        x: cx, y: cy, z: cz,
        rx: capR * 1.28, ry: capH, rz: capR * 0.94,
        colorTop: oTop, colorMid: oMid, colorBottom: oGill,
        sides: 8, rings: 2, ribAmp: 0.08, taperTop: 0.66, taperBottom: 1.18,
        tiltX: -(0.14 + tier * 0.07 + capWarm * 0.08),
        tiltZ: (capWarm - 0.5) * 0.14,
        yaw: a,
        uvChannelX: UV_WOODY_X,
      });
    } else if (kind === 'shiitake') {
      // Chestnut cracked-cap shiitakes bursting from top and upper sides of synthetic log
      const sidePin = i >= 2;
      const baseY = sidePin ? blockH * (0.48 + (i % 3) * 0.18) : blockH * 0.92;
      const r = sidePin ? blockR * 0.92 : spread * (isHero ? 0.05 : 0.22);
      const sx = Math.sin(a) * r;
      const sz = Math.cos(a) * r;
      const outR = sidePin ? r + H * 0.14 : r;
      const capR = H * (isHero ? 0.25 : 0.17 + (i % 2) * 0.04) * (0.90 + capTintT * 0.20);
      const capH = capR * (0.42 + capWarm * 0.12);
      const mh = sidePin ? Math.min(H * 0.92, baseY + H * 0.22) : H * (isHero ? 0.95 : 0.78);
      const sTop = lerpHex(capTop, capWarm > 0.5 ? 0xa3744c : 0x744c2e, capTintT * 0.55);
      const sMid = lerpHex(capMid, 0x875c38, capTintT * 0.40);
      b.addStem(
        [[sx * 0.8, baseY, sz * 0.8], [Math.sin(a) * outR, mh - capH * 0.35, Math.cos(a) * outR]],
        capR * 0.34, capR * 0.26, 5, stemCol, gillCol, UV_WOODY_X,
      );
      b.addFruit({
        x: Math.sin(a) * outR, y: mh - capH * 0.1, z: Math.cos(a) * outR,
        rx: capR, ry: capH,
        colorTop: sTop, colorMid: sMid, colorBottom: gillCol,
        sides: 6, rings: 2, taperBottom: 1.08, tiltZ: sidePin ? 0.24 + capWarm * 0.10 : 0.06 + capWarm * 0.08, yaw: a,
        uvChannelX: UV_WOODY_X,
      });
    } else {
      // Plump ivory/cremini button mushrooms clustered tightly across dark peat casing mound
      const r = isHero ? 0 : blockR * (0.36 + (i % 3) * 0.22);
      const mh = blockH * 0.8 + H * (isHero ? 0.56 : 0.30 + (i % 3) * 0.10);
      const sx = Math.sin(a) * r;
      const sz = Math.cos(a) * r;
      const capR = H * (isHero ? 0.23 : 0.15 + (i % 2) * 0.04) * (0.90 + capTintT * 0.18);
      const capH = capR * (0.70 + capWarm * 0.14);
      const bTop = lerpHex(capTop, capWarm > 0.45 ? 0xd9cbb5 : 0xe8e0d2, capTintT * 0.60);
      const bMid = lerpHex(capMid, 0xc3b49e, capTintT * 0.45);
      b.addStem(
        [[sx * 0.85, blockH * 0.55, sz * 0.85], [sx, mh - capH * 0.38, sz]],
        capR * 0.44, capR * 0.34, 5, stemCol, gillCol, UV_WOODY_X,
      );
      b.addFruit({
        x: sx, y: mh - capH * 0.12, z: sz,
        rx: capR, ry: capH,
        colorTop: bTop, colorMid: bMid, colorBottom: gillCol,
        sides: 6, rings: 2, taperBottom: 1.05, tiltZ: isHero ? 0.03 : 0.08 + capWarm * 0.08, yaw: a,
        uvChannelX: UV_WOODY_X,
      });
    }
  }
}

/** 25. CUSTOM CROP FALLBACK — Uses category + crop colorHex cleanly. */
function buildCustomCrop(
  b: BotanicalMeshBuilder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  category: string,
  colorHex: string,
): void {
  const accent = parseColorHex(colorHex, 0xe87c30);
  if (category === 'grain') { buildGrainSheaf(b, H, stage, sm, rnd, false); return; }
  if (category === 'fungus') { buildMushroomCluster(b, H, stage, sm, rnd, 'button'); return; }
  if (category === 'cover_crop') { buildCrimsonClover(b, H, stage, sm, rnd); return; }
  if (category === 'herb') { buildHerbClump(b, H, stage, sm, rnd, 'basil'); return; }

  const leafBase = 0x2c6828;
  const leafTip = 0x569c3c;
  if (sm.stubble) { buildHarvestedStubble(b, H, 0x487a32, leafBase, rnd); return; }
  if (stage === 0) { buildStage0Sprout(b, H, 0x76b83e, 0x9ad454, 0x4c8234, rnd); return; }
  if (stage === 1) { buildStage1Seedling(b, H, leafBase, leafTip, 0x487a32, 'ovate', rnd); return; }

  const spread = H * 0.50;
  const yawOff = rnd() * Math.PI * 2;
  b.addStem([[0, 0, 0], [0, H * 0.45, 0]], H * 0.032, H * 0.018, 4, 0x46782e, leafBase, UV_WOODY_X);
  const leaves = stage >= 4 ? 10 : 7;
  for (let i = 0; i < leaves; i++) {
    const f = i / leaves;
    const yaw = yawOff + i * 2.39996;
    b.addLeaf({
      ox: 0, oy: H * (0.18 + f * 0.42), oz: 0,
      yaw, pitch: 0.26 + f * 0.45,
      len: spread * (0.85 - f * 0.2), wid: spread * 0.34,
      arch: 0.34, cup: 0.14,
      colorBase: leafBase, colorTip: leafTip,
      shape: 'ovate', segs: 2,
    });
  }
  if (!sm.omitFruit && stage >= 3) {
    for (let i = 0; i < 4; i++) {
      const a = yawOff + i * 1.7 + 0.3;
      const r = spread * 0.36;
      if (category === 'flower') {
        b.addPompomFlower(Math.sin(a) * r, H * (0.74 + (i % 2) * 0.10), Math.cos(a) * r, H * 0.12, accent, lerpHex(accent, 0xfff0a0, 0.35));
      } else {
        b.addFruit({
          x: Math.sin(a) * r, y: H * (0.46 + (i % 2) * 0.14), z: Math.cos(a) * r,
          rx: H * 0.068, ry: H * 0.072,
          colorTop: lerpHex(accent, 0xffffff, 0.2), colorMid: accent, colorBottom: lerpHex(accent, 0x181818, 0.3),
          sides: 5, rings: 2,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Fast Botanical Silhouette LOD Builder (~20–36 triangles)
// ---------------------------------------------------------------------------

interface LodProfile {
  leafBase: number;
  leafTip: number;
  spreadRatio: number;
  accentColor?: number;
  accentIsPetal?: boolean;
  hasTallStem?: boolean;
}

function resolveLodProfile(nameLower: string, archetype: ArchetypeId | undefined, colorHex: string, stage: number): LodProfile {
  switch (nameLower) {
    case 'tomato':
      return { leafBase: 0x2d5e22, leafTip: 0x528f34, spreadRatio: 0.28, accentColor: stage >= 4 ? 0xdf2519 : undefined, hasTallStem: true };
    case 'pepper':
      return { leafBase: 0x245a24, leafTip: 0x488e36, spreadRatio: 0.44, accentColor: stage >= 4 ? 0xe02618 : undefined };
    case 'eggplant':
      return { leafBase: 0x2f592c, leafTip: 0x4e8242, spreadRatio: 0.44, accentColor: stage >= 4 ? 0x4c1d6e : undefined };
    case 'basil':
      return { leafBase: 0x1c6426, leafTip: 0x44a23c, spreadRatio: 0.56 };
    case 'lettuce':
      return { leafBase: 0x3b7e28, leafTip: 0x90cc4e, spreadRatio: 0.66 };
    case 'spinach':
      return { leafBase: 0x1a5026, leafTip: 0x38843c, spreadRatio: 0.68 };
    case 'kale':
      return { leafBase: 0x1d4d42, leafTip: 0x3f846b, spreadRatio: 0.56 };
    case 'carrot':
      return { leafBase: 0x357828, leafTip: 0x6ab542, spreadRatio: 0.44, accentColor: stage >= 3 ? 0xe86b18 : undefined };
    case 'radish':
      return { leafBase: 0x38842c, leafTip: 0x6cb846, spreadRatio: 0.54, accentColor: stage >= 2 ? 0xd82234 : undefined };
    case 'cucumber':
      return { leafBase: 0x2a6624, leafTip: 0x529638, spreadRatio: 0.66, accentColor: stage >= 3 ? 0xf5c824 : undefined, accentIsPetal: true };
    case 'zucchini':
      return { leafBase: 0x1d5224, leafTip: 0x42843e, spreadRatio: 0.72, accentColor: stage >= 3 ? 0xf59d18 : undefined, accentIsPetal: true };
    case 'pumpkin':
      return { leafBase: 0x285e24, leafTip: 0x4e8c36, spreadRatio: 0.74, accentColor: stage >= 4 ? 0xe06814 : undefined };
    case 'melon':
      return { leafBase: 0x285e24, leafTip: 0x4e8c36, spreadRatio: 0.64, accentColor: stage >= 4 ? 0xc29e52 : undefined };
    case 'bush bean':
      return { leafBase: 0x2b6b28, leafTip: 0x569c3c, spreadRatio: 0.48 };
    case 'pea':
    case 'pole bean':
      return { leafBase: 0x3d7c44, leafTip: 0x6eb368, spreadRatio: 0.24, hasTallStem: true };
    case 'marigold':
      return { leafBase: 0x265922, leafTip: 0x488232, spreadRatio: 0.58, accentColor: stage >= 3 ? 0xff8c12 : undefined, accentIsPetal: true };
    case 'nasturtium':
      return { leafBase: 0x357548, leafTip: 0x5ca068, spreadRatio: 0.68, accentColor: stage >= 3 ? 0xf23b16 : undefined, accentIsPetal: true };
    case 'borage':
      return { leafBase: 0x3b6844, leafTip: 0x649262, spreadRatio: 0.46, accentColor: stage >= 3 ? 0x3676ff : undefined, accentIsPetal: true };
    case 'sunflower':
      return { leafBase: 0x2c6424, leafTip: 0x529236, spreadRatio: 0.26, accentColor: stage >= 3 ? 0xffc418 : undefined, accentIsPetal: true, hasTallStem: true };
    case 'wheat':
      return { leafBase: stage >= 4 ? 0xb89638 : 0x467c32, leafTip: stage >= 4 ? 0xe5be4a : 0x76b046, spreadRatio: 0.28 };
    case 'sweet corn':
      return { leafBase: 0x326a24, leafTip: 0x66a43c, spreadRatio: 0.26, accentColor: stage >= 4 ? 0xebd042 : undefined, hasTallStem: true };
    case 'apple':
      return { leafBase: 0x2c6224, leafTip: 0x5ca03c, spreadRatio: 0.38, accentColor: stage >= 4 ? 0xd42622 : undefined, hasTallStem: true };
    case 'strawberry':
      return { leafBase: 0x266826, leafTip: 0x4e983c, spreadRatio: 0.64, accentColor: stage >= 4 ? 0xd81c28 : undefined };
    case 'crimson clover':
      return { leafBase: 0x326e32, leafTip: 0x589c46, spreadRatio: 0.62, accentColor: stage >= 3 ? 0xc2242c : undefined, accentIsPetal: true };
    case 'oyster mushroom':
      return { leafBase: 0xb8ae96, leafTip: 0xe0d8c6, spreadRatio: 0.56 };
    case 'button mushroom':
      return { leafBase: 0xd4c8b6, leafTip: 0xf2ece2, spreadRatio: 0.54 };
    case 'shiitake':
      return { leafBase: 0x6b4020, leafTip: 0x86542e, spreadRatio: 0.54 };
    default: {
      const accent = stage >= 4 ? parseColorHex(colorHex, 0x5ca03c) : undefined;
      return {
        leafBase: archetype === 'brassica' ? 0x245848 : 0x2e6a28,
        leafTip: archetype === 'brassica' ? 0x4a8e72 : 0x589e3c,
        spreadRatio: 0.48,
        accentColor: accent,
      };
    }
  }
}

function resolveMaxSpreadRatio(nameLower: string, archetype: ArchetypeId | undefined): number {
  const exact: Record<string, number> = {
    tomato: 0.38,
    pepper: 0.66,
    eggplant: 0.64,
    basil: 0.80,
    mint: 0.84,
    parsley: 0.84,
    cilantro: 0.82,
    dill: 0.64,
    lettuce: 1.15,
    spinach: 1.24,
    arugula: 1.16,
    'swiss chard': 0.82,
    kale: 0.80,
    broccoli: 0.86,
    cabbage: 1.12,
    cauliflower: 1.06,
    carrot: 0.86,
    radish: 1.08,
    beet: 0.96,
    cucumber: 1.20,
    zucchini: 1.32,
    pumpkin: 1.36,
    melon: 1.32,
    'bush bean': 0.74,
    pea: 0.34,
    'pole bean': 0.34,
    marigold: 0.96,
    nasturtium: 1.24,
    borage: 0.70,
    'sweet corn': 0.42,
    wheat: 0.44,
    'winter rye': 0.48,
    sunflower: 0.46,
    onion: 0.68,
    garlic: 0.66,
    leek: 0.68,
    potato: 0.84,
    strawberry: 1.28,
    raspberry: 0.64,
    blueberry: 0.62,
    apple: 0.78,
    rosemary: 0.62,
    thyme: 1.18,
    sage: 0.72,
    oregano: 0.82,
    chives: 0.84,
    'crimson clover': 1.04,
    'oyster mushroom': 1.05,
    'button mushroom': 0.95,
    shiitake: 0.95,
  };
  if (exact[nameLower] !== undefined) return exact[nameLower]!;
  if (archetype === 'cucurbit-vine') return 1.26;
  if (archetype === 'leafy-head' || archetype === 'greens-open' || archetype === 'strawberry') return 1.15;
  if (archetype === 'wheat' || archetype === 'corn' || archetype === 'legume-trellis') return 0.44;
  return 0.90;
}

function buildLodGeometry(
  H: number,
  profile: LodProfile,
  archetype: ArchetypeId | undefined,
  sm: StateMod,
  rnd: () => number,
  maxSpread?: number,
): THREE.BufferGeometry {
  const lod = new BotanicalMeshBuilder(sm);
  const spread = H * profile.spreadRatio;
  const yawOff = rnd() * Math.PI * 2;

  const upright = archetype === 'corn' || archetype === 'wheat' || archetype === 'legume-trellis';
  const vine = archetype === 'cucurbit-vine';
  const rosette = archetype === 'leafy-head' || archetype === 'greens-open' ||
    archetype === 'brassica' || archetype === 'strawberry';
  const stem = profile.hasTallStem || upright;
  if (stem) {
    lod.addStem([[0, 0, 0], [0, H * 0.92, 0]], H * 0.022, H * 0.012, 3, 0x526e2e, 0x6e8a42, UV_WOODY_X);
  }

  // 4 crossed V-folded silhouette leaf blades = 16 triangles
  const blades = 4;
  for (let i = 0; i < blades; i++) {
    const yaw = yawOff + (i / blades) * Math.PI * 2;
    const tier = i % 2;
    const insertion = upright ? 0.22 + i * 0.14 : vine ? 0.03 : rosette ? 0.04 + tier * 0.03
      : stem ? 0.24 + tier * 0.26 : 0.09 + tier * 0.08;
    const pitch = upright ? 0.94 + tier * 0.18 : vine ? 0.24 + tier * 0.15
      : rosette ? 0.44 + tier * 0.42 : 0.48 + tier * 0.23;
    lod.addLeaf({
      ox: 0,
      oy: H * insertion,
      oz: 0,
      yaw,
      pitch,
      len: Math.max(spread * 1.15, H * 0.72),
      wid: spread * (upright ? 0.31 : vine ? 0.69 : rosette ? 0.78 : 0.54),
      arch: 0.36,
      cup: 0.16,
      colorBase: profile.leafBase,
      colorTip: profile.leafTip,
      shape: 'ovate',
      segs: 2,
    });
  }

  // 2 signature high-chroma fruit/blossom jewels so distant 4,000-cell fields sparkle accurately (+16 tris)
  if (!sm.omitFruit && !sm.omitFlowers && profile.accentColor !== undefined) {
    const uvX = profile.accentIsPetal ? UV_PETAL_X : UV_FRUIT_X;
    for (let i = 0; i < 2; i++) {
      const a = yawOff + i * Math.PI + 0.6;
      const r = spread * 0.42;
      lod.addFruit({
        x: Math.sin(a) * r,
        y: H * (profile.accentIsPetal ? 0.84 : 0.54 + i * 0.14),
        z: Math.cos(a) * r,
        rx: Math.max(H * 0.07, spread * 0.20),
        ry: Math.max(H * 0.07, spread * 0.20),
        colorTop: lerpHex(profile.accentColor, 0xffffff, 0.18),
        colorMid: profile.accentColor,
        colorBottom: lerpHex(profile.accentColor, 0x201008, 0.25),
        sides: 4,
        rings: 1,
        uvChannelX: uvX,
      });
    }
  }

  return lod.toGeometry(H, maxSpread);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Build a complete photoreal sculpted 3D botanical crop template + matching
 * fast silhouette LOD + soil-pad metadata for any catalog or custom crop.
 */
export function buildPhotorealCrop(
  cropName: string,
  category: string,
  colorHex: string,
  stage: number,
  targetWorldHeight: number,
  state?: PhotorealPlantState,
): PhotorealCropResult {
  const extendedCrop = findExtendedCropV5(cropName);
  if (extendedCrop && isExtendedPlantV5(extendedCrop)) {
    const extResult = buildRealPlantV5(extendedCrop, stage, state, targetWorldHeight);
    if (extResult) return extResult;
  }
  const nameLower = cropName.trim().toLowerCase();
  const mapping = cropAssetMap[cropName];
  const archetype = mapping?.archetype;
  const isTree = nameLower === 'apple' || archetype === 'apple-tree';

  // Normalize multi-keyframe crops (Sweet Corn, Apple have 10 visual stages) onto 0..5 botanical milestones
  const totalStages = stageCountFor(cropName);
  const normStage =
    totalStages > 6
      ? Math.max(0, Math.min(5, Math.round((stage / (totalStages - 1)) * 5)))
      : Math.max(0, Math.min(5, Math.round(stage)));

  const sm = resolveStateMod(state, isTree);
  const effectiveHeight = Math.max(0.03, targetWorldHeight * sm.heightFactor);
  const rnd = mulberry32(fnv1a(`photoreal:${nameLower}|s${stage}|${state ?? 'alive'}`));
  const b = new BotanicalMeshBuilder(sm);

  switch (nameLower) {
    case 'tomato':
      buildTomato(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'pepper':
      buildPepperOrEggplant(b, effectiveHeight, normStage, sm, rnd, false);
      break;
    case 'eggplant':
      buildPepperOrEggplant(b, effectiveHeight, normStage, sm, rnd, true);
      break;
    case 'basil':
      buildHerbClump(b, effectiveHeight, normStage, sm, rnd, 'basil');
      break;
    case 'mint':
      buildHerbClump(b, effectiveHeight, normStage, sm, rnd, 'mint');
      break;
    case 'parsley':
      buildHerbClump(b, effectiveHeight, normStage, sm, rnd, 'parsley');
      break;
    case 'cilantro':
      buildHerbClump(b, effectiveHeight, normStage, sm, rnd, 'cilantro');
      break;
    case 'dill':
      buildHerbClump(b, effectiveHeight, normStage, sm, rnd, 'dill');
      break;
    case 'lettuce':
      buildLettuce(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'spinach':
      buildOpenGreens(b, effectiveHeight, normStage, sm, rnd, 'spinach');
      break;
    case 'arugula':
      buildOpenGreens(b, effectiveHeight, normStage, sm, rnd, 'arugula');
      break;
    case 'swiss chard':
      buildOpenGreens(b, effectiveHeight, normStage, sm, rnd, 'chard');
      break;
    case 'kale':
      buildBrassica(b, effectiveHeight, normStage, sm, rnd, 'kale');
      break;
    case 'broccoli':
      buildBrassica(b, effectiveHeight, normStage, sm, rnd, 'broccoli');
      break;
    case 'cabbage':
      buildBrassica(b, effectiveHeight, normStage, sm, rnd, 'cabbage');
      break;
    case 'cauliflower':
      buildBrassica(b, effectiveHeight, normStage, sm, rnd, 'cauliflower');
      break;
    case 'carrot':
      buildRootCrop(b, effectiveHeight, normStage, sm, rnd, 'carrot');
      break;
    case 'radish':
      buildRootCrop(b, effectiveHeight, normStage, sm, rnd, 'radish');
      break;
    case 'beet':
      buildRootCrop(b, effectiveHeight, normStage, sm, rnd, 'beet');
      break;
    case 'zucchini':
      buildCucurbit(b, effectiveHeight, normStage, sm, rnd, 'zucchini');
      break;
    case 'cucumber':
      buildCucurbit(b, effectiveHeight, normStage, sm, rnd, 'cucumber');
      break;
    case 'pumpkin':
      buildCucurbit(b, effectiveHeight, normStage, sm, rnd, 'pumpkin');
      break;
    case 'melon':
      buildCucurbit(b, effectiveHeight, normStage, sm, rnd, 'melon');
      break;
    case 'bush bean':
      buildBushBean(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'pea':
      buildClimbingLegume(b, effectiveHeight, normStage, sm, rnd, true);
      break;
    case 'pole bean':
      buildClimbingLegume(b, effectiveHeight, normStage, sm, rnd, false);
      break;
    case 'marigold':
      buildMarigold(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'nasturtium':
      buildNasturtium(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'borage':
      buildBorage(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'sweet corn':
      buildSweetCorn(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'wheat':
      buildGrainSheaf(b, effectiveHeight, normStage, sm, rnd, false);
      break;
    case 'winter rye':
      buildGrainSheaf(b, effectiveHeight, normStage, sm, rnd, true);
      break;
    case 'sunflower':
      buildSunflower(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'onion':
      buildAllium(b, effectiveHeight, normStage, sm, rnd, 'onion');
      break;
    case 'garlic':
      buildAllium(b, effectiveHeight, normStage, sm, rnd, 'garlic');
      break;
    case 'leek':
      buildAllium(b, effectiveHeight, normStage, sm, rnd, 'leek');
      break;
    case 'potato':
      buildPotato(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'strawberry':
      buildStrawberry(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'raspberry':
      buildBerryBush(b, effectiveHeight, normStage, sm, rnd, false);
      break;
    case 'blueberry':
      buildBerryBush(b, effectiveHeight, normStage, sm, rnd, true);
      break;
    case 'apple':
      buildAppleTree(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'rosemary':
      buildWoodyHerb(b, effectiveHeight, normStage, sm, rnd, 'rosemary');
      break;
    case 'thyme':
      buildWoodyHerb(b, effectiveHeight, normStage, sm, rnd, 'thyme');
      break;
    case 'sage':
      buildWoodyHerb(b, effectiveHeight, normStage, sm, rnd, 'sage');
      break;
    case 'oregano':
      buildWoodyHerb(b, effectiveHeight, normStage, sm, rnd, 'oregano');
      break;
    case 'chives':
      buildWoodyHerb(b, effectiveHeight, normStage, sm, rnd, 'chives');
      break;
    case 'crimson clover':
      buildCrimsonClover(b, effectiveHeight, normStage, sm, rnd);
      break;
    case 'oyster mushroom':
      buildMushroomCluster(b, effectiveHeight, normStage, sm, rnd, 'oyster');
      break;
    case 'button mushroom':
      buildMushroomCluster(b, effectiveHeight, normStage, sm, rnd, 'button');
      break;
    case 'shiitake':
      buildMushroomCluster(b, effectiveHeight, normStage, sm, rnd, 'shiitake');
      break;
    default:
      buildCustomCrop(b, effectiveHeight, normStage, sm, rnd, category, colorHex);
      break;
  }

  const geometry = b.toGeometry(effectiveHeight, effectiveHeight * resolveMaxSpreadRatio(nameLower, archetype));
  const lodProfile = resolveLodProfile(nameLower, archetype, colorHex, normStage);
  const lodRnd = mulberry32(fnv1a(`photoreal-lod:${nameLower}|s${stage}|${state ?? 'alive'}`));
  const lodGeometry = buildLodGeometry(effectiveHeight, lodProfile, archetype, sm, lodRnd, effectiveHeight * resolveMaxSpreadRatio(nameLower, archetype));

  const stagePadScale = 0.72 + 0.28 * (normStage / 5);
  const isSprawler =
    nameLower === 'zucchini' || nameLower === 'cucumber' || nameLower === 'pumpkin' || nameLower === 'melon';
  const basePadR = isTree ? 0.18 : isSprawler ? 0.13 : 0.105;
  const padRx = basePadR * stagePadScale;
  const padRz = (isSprawler ? basePadR * 1.15 : basePadR) * stagePadScale;
  const padHilled = nameLower === 'potato' || archetype === 'potato';

  return { geometry, lodGeometry, padRx, padRz, padHilled };
}

/**
 * Smooth organic sculpted earthen soil-pad geometry (radius = 3.0 geometry units,
 * matching `PAD_UNIT_R = 3` in plants.ts) so per-cell moisture darkening in sim
 * mode blends organically into cedar raised beds without floating dirt cubes.
 */
export function buildOrganicSoilPadGeometry(hilled: boolean): THREE.BufferGeometry {
  const rnd = mulberry32(hilled ? 918273 : 424242);
  const sides = 10;
  const rOuter = 3.0;
  const rMid = hilled ? 1.85 : 2.15;
  const yMid = hilled ? 0.90 : 0.34;
  const yCrown = hilled ? 1.32 : 0.48;

  const pos: number[] = [];
  const norm: number[] = [];
  const col: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];

  const pushV = (x: number, y: number, z: number, nx: number, ny: number, nz: number, hex: number, u: number, v: number): number => {
    const id = pos.length / 3;
    const len = Math.hypot(nx, ny, nz) || 1;
    tmpC2.setHex(hex);
    pos.push(x, y, z);
    norm.push(nx / len, ny / len, nz / len);
    col.push(tmpC2.r, tmpC2.g, tmpC2.b);
    uv.push(u, v);
    return id;
  };

  const cCenter = hilled ? 0x5c422e : 0x523928;
  const cMid = 0x4c3525;
  const cRim = 0x3b281b;

  const vCenter = pushV(0, yCrown, 0, 0, 1, 0, cCenter, 0.5, 0.5);
  const midRing: number[] = [];
  const outerRing: number[] = [];

  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const jitter = 0.92 + rnd() * 0.16;
    const rm = rMid * jitter;
    const ro = rOuter * (0.94 + rnd() * 0.12);
    midRing.push(
      pushV(ca * rm, yMid, sa * rm, ca * 0.25, 0.97, sa * 0.25, cMid, 0.5 + 0.32 * ca, 0.5 + 0.32 * sa),
    );
    outerRing.push(
      pushV(ca * ro, 0, sa * ro, ca * 0.55, 0.83, sa * 0.55, cRim, 0.5 + 0.5 * ca, 0.5 + 0.5 * sa),
    );
  }

  for (let i = 0; i < sides; i++) {
    const n = (i + 1) % sides;
    idx.push(vCenter, midRing[n]!, midRing[i]!);
    idx.push(midRing[i]!, midRing[n]!, outerRing[n]!);
    idx.push(midRing[i]!, outerRing[n]!, outerRing[i]!);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(norm), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(idx);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}
