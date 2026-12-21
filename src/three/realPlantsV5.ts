/**
 * Photoreal sculpted 3D botanical builders for the 20 extended crop-model-v5
 * species (`src/data/cropsV5.ts`, IDs 51..70): palmate branching flowering
 * canopies, medicinal/culinary flowering herbs, tropical houseplants, and
 * microgreens.
 *
 * Matches `src/three/realPlants.ts` UV channel & BufferGeometry contracts:
 *   - uv.x in [0.0, 1.0] : leaf blade (u=0.5 midrib, v=0..1 base→tip)
 *   - uv.x ≈ 2.0         : glossy fruit / resinous floral bract / fleshy pad
 *   - uv.x ≈ 3.0         : matte woody stalk / trunk / bark
 *   - uv.x ≈ 4.0         : velvety flower petals
 *   - Deterministic FNV-1a → Mulberry32 PRNG (zero `Math.random`).
 *   - 100% Node/Vitest-safe (no DOM / Canvas dependencies).
 */
import * as THREE from 'three';

import { extendedCropLibrary } from '@/data/cropsV5';
import { STATE_HEIGHT_FACTOR } from '@/creative/crops/shared';
import type { Crop } from '@/types';
import type { PhotorealCropResult, PhotorealPlantState } from '@/three/realPlants';

const UV_FRUIT_X = 2.0;
const UV_WOODY_X = 3.0;
const UV_PETAL_X = 4.0;

const EXTENDED_V5_BY_SLUG = new Map<string, Crop>();
const EXTENDED_V5_BY_NAME = new Map<string, Crop>();
for (const crop of extendedCropLibrary) {
  if (crop.slug) EXTENDED_V5_BY_SLUG.set(crop.slug.toLowerCase(), crop);
  EXTENDED_V5_BY_NAME.set(crop.name.trim().toLowerCase(), crop);
}

export function findExtendedCropV5(nameOrSlug: string): Crop | undefined {
  const key = nameOrSlug.trim().toLowerCase();
  return EXTENDED_V5_BY_SLUG.get(key) ?? EXTENDED_V5_BY_NAME.get(key);
}

export function isExtendedPlantV5(crop: Crop): boolean {
  if (crop.slug && EXTENDED_V5_BY_SLUG.has(crop.slug.toLowerCase())) return true;
  return EXTENDED_V5_BY_NAME.has(crop.name.trim().toLowerCase());
}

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

const tmpC0 = new THREE.Color();
const tmpC1 = new THREE.Color();

function lerpHex(hexA: number, hexB: number, t: number): number {
  tmpC0.setHex(hexA);
  tmpC1.setHex(hexB);
  tmpC0.lerp(tmpC1, Math.max(0, Math.min(1, t)));
  return tmpC0.getHex();
}

interface StateMod {
  heightFactor: number;
  pitchOffset: number;
  desaturate: number;
  deadTint: number | null;
  omitFlowers: boolean;
  stubble: boolean;
}

function resolveStateMod(state: PhotorealPlantState | undefined): StateMod {
  switch (state) {
    case 'dead':
      return { heightFactor: STATE_HEIGHT_FACTOR.dead, pitchOffset: -0.52, desaturate: 0.78, deadTint: 0x8a7550, omitFlowers: true, stubble: false };
    case 'harvested':
      return { heightFactor: STATE_HEIGHT_FACTOR.harvested, pitchOffset: -0.1, desaturate: 0.25, deadTint: 0x9b9662, omitFlowers: true, stubble: true };
    case 'overripe':
      return { heightFactor: STATE_HEIGHT_FACTOR.overripe, pitchOffset: -0.2, desaturate: 0.24, deadTint: 0x9c8e45, omitFlowers: false, stubble: false };
    case 'bolting':
      return { heightFactor: 1.15, pitchOffset: -0.05, desaturate: 0.1, deadTint: null, omitFlowers: false, stubble: false };
    case 'wilted':
      return { heightFactor: 0.86, pitchOffset: -0.45, desaturate: 0.32, deadTint: 0x9d9448, omitFlowers: false, stubble: false };
    case 'dormant':
      return { heightFactor: 0.58, pitchOffset: -0.25, desaturate: 0.62, deadTint: 0x7d7258, omitFlowers: true, stubble: true };
    default:
      return { heightFactor: 1, pitchOffset: 0, desaturate: 0, deadTint: null, omitFlowers: false, stubble: false };
  }
}

class PlantV5Builder {
  readonly pos: number[] = [];
  readonly norm: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  private sm: StateMod;

  constructor(sm: StateMod) {
    this.sm = sm;
  }

  private pushV(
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
    const len = Math.hypot(nx, ny, nz) || 1;
    tmpC0.setHex(hex);
    if (isFoliage && this.sm.deadTint !== null && this.sm.desaturate > 0) {
      tmpC1.setHex(this.sm.deadTint);
      tmpC0.lerp(tmpC1, this.sm.desaturate);
    }
    this.pos.push(x, y, z);
    this.norm.push(nx / len, ny / len, nz / len);
    this.col.push(tmpC0.r, tmpC0.g, tmpC0.b);
    this.uv.push(u, v);
    return id;
  }

  private tri(a: number, b: number, c: number): void {
    this.idx.push(a, b, c);
  }

  stem(
    pts: Array<[number, number, number]>,
    rBase: number,
    rTip: number,
    sides: number,
    cBase: number,
    cTip: number,
    uvX = UV_WOODY_X,
  ): void {
    if (pts.length < 2) return;
    const rings: number[][] = [];
    for (let i = 0; i < pts.length; i++) {
      const t = i / (pts.length - 1);
      const r = rBase + (rTip - rBase) * t;
      const p = pts[i]!;
      const p0 = pts[Math.max(0, i - 1)]!;
      const p1 = pts[Math.min(pts.length - 1, i + 1)]!;
      let dx = p1[0] - p0[0];
      let dy = p1[1] - p0[1];
      let dz = p1[2] - p0[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;
      const rx = Math.abs(dy) < 0.9 ? 0 : 1;
      const ry = Math.abs(dy) < 0.9 ? 1 : 0;
      let tx = dy * 0 - dz * ry;
      let ty = dz * rx - dx * 0;
      let tz = dx * ry - dy * rx;
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl; ty /= tl; tz /= tl;
      const bx = dy * tz - dz * ty;
      const by = dz * tx - dx * tz;
      const bz = dx * ty - dy * tx;
      const hex = lerpHex(cBase, cTip, t);
      const ring: number[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = tx * ca + bx * sa;
        const ny = ty * ca + by * sa;
        const nz = tz * ca + bz * sa;
        ring.push(this.pushV(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz, hex, uvX, t, false));
      }
      rings.push(ring);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const a = rings[i]!;
      const b = rings[i + 1]!;
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        this.tri(a[s]!, b[sn]!, b[s]!);
        this.tri(a[s]!, a[sn]!, b[sn]!);
      }
    }
    const top = pts[pts.length - 1]!;
    const cap = this.pushV(top[0], top[1], top[2], 0, 1, 0, cTip, uvX, 1, false);
    const last = rings[rings.length - 1]!;
    for (let s = 0; s < sides; s++) {
      this.tri(last[s]!, last[(s + 1) % sides]!, cap);
    }
  }

  leaf(o: {
    ox: number;
    oy: number;
    oz: number;
    yaw: number;
    pitch: number;
    len: number;
    wid: number;
    arch?: number;
    cup?: number;
    cBase: number;
    cTip: number;
    cMid?: number;
    segs?: number;
    uvX?: number;
    serrated?: boolean;
  }): void {
    const segs = o.segs ?? 3;
    const arch = o.arch ?? 0.25;
    const cup = o.cup ?? 0.14;
    const uvX = o.uvX ?? 0.5;
    const effPitch = Math.max(-1.05, Math.min(1.45, o.pitch + this.sm.pitchOffset));
    const sy = Math.sin(o.yaw);
    const cy = Math.cos(o.yaw);
    const cp = Math.cos(effPitch);
    const sp = Math.sin(effPitch);
    // Forward direction & side vector
    const fx = sy * cp;
    const fy = sp;
    const fz = cy * cp;
    const sx = cy;
    const sz = -sy;
    const ux = -sy * sp;
    const uy = cp;
    const uz = -cy * sp;

    const rows: Array<[number, number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const droop = -arch * t * t * o.len;
      const px = o.ox + fx * o.len * t + ux * droop * 0.2;
      const py = o.oy + fy * o.len * t + droop;
      const pz = o.oz + fz * o.len * t + uz * droop * 0.2;
      let widthFactor = Math.sin(Math.pow(t, 0.72) * Math.PI);
      if (o.serrated && i > 0 && i < segs && i % 2 === 1) widthFactor *= 1.18;
      const hw = o.wid * 0.5 * Math.max(0.06, widthFactor);
      const lift = cup * hw;
      const cEdge = lerpHex(o.cBase, o.cTip, t);
      const cCenter = o.cMid !== undefined ? lerpHex(o.cMid, o.cTip, t * 0.7) : cEdge;
      const left = this.pushV(px - sx * hw, py + lift, pz - sz * hw, ux * 0.8 - sx * 0.25, uy * 0.85, uz * 0.8 - sz * 0.25, cEdge, uvX === 0.5 ? 0.05 : uvX, t);
      const mid = this.pushV(px, py, pz, ux, uy, uz, cCenter, uvX, t);
      const right = this.pushV(px + sx * hw, py + lift, pz + sz * hw, ux * 0.8 + sx * 0.25, uy * 0.85, uz * 0.8 + sz * 0.25, cEdge, uvX === 0.5 ? 0.95 : uvX, t);
      rows.push([left, mid, right]);
    }
    for (let i = 0; i < segs; i++) {
      const a = rows[i]!;
      const b = rows[i + 1]!;
      // Double-sided crisp leaf blades so overhead and underside views read solid
      this.tri(a[0], b[0], b[1]);
      this.tri(a[0], b[1], a[1]);
      this.tri(a[1], b[1], b[2]);
      this.tri(a[1], b[2], a[2]);
      this.tri(a[0], b[1], b[0]);
      this.tri(a[0], a[1], b[1]);
      this.tri(a[1], b[2], b[1]);
      this.tri(a[1], a[2], b[2]);
    }
  }

  /** Sculpted 3D bud / flower head / succulent pad spheroid. */
  ellipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    cTop: number,
    cBot: number,
    sides = 6,
    rings = 3,
    uvX = UV_FRUIT_X,
    ribAmp = 0.08,
  ): void {
    const ringVerts: number[][] = [];
    for (let r = 0; r <= rings; r++) {
      const t = r / rings;
      const phi = t * Math.PI;
      const sp = Math.sin(phi);
      const cp = Math.cos(phi);
      const hex = lerpHex(cBot, cTop, 1 - t);
      const row: number[] = [];
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const rib = 1 + ribAmp * Math.sin(a * sides * 0.5 + t * Math.PI);
        const nx = Math.cos(a) * sp;
        const ny = cp;
        const nz = Math.sin(a) * sp;
        row.push(this.pushV(cx + nx * rx * rib, cy + ny * ry, cz + nz * rz * rib, nx, ny, nz, hex, uvX, 1 - t, uvX < 1.5));
      }
      ringVerts.push(row);
    }
    for (let r = 0; r < rings; r++) {
      const a = ringVerts[r]!;
      const b = ringVerts[r + 1]!;
      for (let s = 0; s < sides; s++) {
        const sn = (s + 1) % sides;
        this.tri(a[s]!, b[s]!, b[sn]!);
        this.tri(a[s]!, b[sn]!, a[sn]!);
      }
    }
  }

  toGeometry(targetHeight: number, maxSpread?: number): THREE.BufferGeometry {
    if (this.pos.length === 0) {
      this.leaf({
        ox: 0, oy: 0, oz: 0, yaw: 0, pitch: 0.85,
        len: Math.max(0.05, targetHeight), wid: Math.max(0.02, targetHeight * 0.35),
        cBase: 0x2f6b36, cTip: 0x62a84c, segs: 2,
      });
    }
    const posArr = new Float32Array(this.pos);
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
      for (let i = 0; i < posArr.length; i += 3) {
        posArr[i] = posArr[i]! * scaleXZ;
        posArr[i + 1] = (posArr[i + 1]! + shiftY) * scaleY;
        posArr[i + 2] = posArr[i + 2]! * scaleXZ;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.norm), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    geo.setIndex(this.idx);
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    return geo;
  }
}

// ---------------------------------------------------------------------------
// Archetype Builders
// ---------------------------------------------------------------------------

function addSprout(b: PlantV5Builder, H: number, cBase: number, cTip: number): void {
  b.stem([[0, 0, 0], [0, H * 0.72, 0]], H * 0.04, H * 0.028, 4, 0x618c44, 0x7cb056);
  for (const yaw of [0, Math.PI]) {
    b.leaf({ ox: 0, oy: H * 0.7, oz: 0, yaw, pitch: 0.35, len: H * 0.52, wid: H * 0.28, cBase, cTip, segs: 2 });
  }
}

function addPalmateFan(
  b: PlantV5Builder,
  ox: number,
  oy: number,
  oz: number,
  yaw: number,
  pitch: number,
  bladeLen: number,
  leafletCount: number,
  leafletWidthRatio: number,
  cBase: number,
  cTip: number,
): void {
  // Petiole stem leading from branch node to palmate hub
  const petLen = bladeLen * 0.55;
  const hx = ox + Math.sin(yaw) * petLen;
  const hy = oy + Math.sin(Math.max(0.1, pitch)) * petLen * 0.55;
  const hz = oz + Math.cos(yaw) * petLen;
  b.stem([[ox, oy, oz], [hx, hy, hz]], bladeLen * 0.04, bladeLen * 0.024, 3, 0x4c7336, 0x5c8942);
  const half = (leafletCount - 1) / 2;
  for (let i = 0; i < leafletCount; i++) {
    const off = (i - half) / Math.max(1, half);
    const lenFactor = 1 - Math.abs(off) * 0.42;
    b.leaf({
      ox: hx,
      oy: hy,
      oz: hz,
      yaw: yaw + off * 1.15,
      pitch: pitch - Math.abs(off) * 0.18,
      len: bladeLen * lenFactor,
      wid: bladeLen * leafletWidthRatio * lenFactor,
      arch: 0.22,
      cup: 0.12,
      cBase,
      cTip,
      cMid: lerpHex(cBase, cTip, 0.75),
      segs: 3,
      serrated: true,
    });
  }
}

function buildPalmateCanopy(
  b: PlantV5Builder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  variant: 'indica' | 'sativa' | 'hybrid' | 'autoflower' | 'hemp',
): void {
  if (stage <= 0) { addSprout(b, H, 0x4f9446, 0x80c662); return; }
  const isBroad = variant === 'indica' || variant === 'autoflower';
  const isTall = variant === 'sativa' || variant === 'hemp';
  const leafBase = variant === 'indica' ? 0x1e4d2d : variant === 'sativa' ? 0x2f7033 : 0x265e32;
  const leafTip = variant === 'indica' ? 0x3b7f48 : variant === 'sativa' ? 0x5aa34c : 0x498f46;
  const colaTop = variant === 'sativa' ? 0x99cc68 : variant === 'indica' ? 0x7ab86c : 0x8bc262;
  const colaBot = variant === 'indica' ? 0x436e42 : 0x4d7d40;
  const leafletW = isBroad ? 0.26 : isTall ? 0.14 : 0.20;
  const fanN = stage === 1 ? 3 : isTall ? 7 : 5;
  const nodeCount = stage === 1 ? 2 : variant === 'indica' ? 4 : variant === 'sativa' ? 6 : variant === 'hemp' ? 7 : 5;
  const stemR = H * (isBroad ? 0.036 : 0.025);

  b.stem([[0, 0, 0], [(rnd() - 0.5) * H * 0.04, H * 0.5, (rnd() - 0.5) * H * 0.04], [0, H * 0.92, 0]], stemR, stemR * 0.35, 6, 0x4e4332, 0x5e763e);

  for (let n = 0; n < nodeCount; n++) {
    const f = (n + 0.7) / (nodeCount + 0.4);
    const ny = H * (0.18 + f * 0.62);
    const branchSpan = H * (isBroad ? 0.34 : isTall ? 0.28 : 0.30) * (1 - f * 0.52);
    const yawBase = n * 1.57 + rnd() * 0.35;
    const branches = stage === 1 ? 2 : variant === 'indica' ? 3 : 2;
    for (let k = 0; k < branches; k++) {
      const yaw = yawBase + (k * Math.PI * 2) / branches;
      const bx = Math.sin(yaw) * branchSpan;
      const by = ny + branchSpan * (isTall ? 0.58 : 0.38);
      const bz = Math.cos(yaw) * branchSpan;
      b.stem([[0, ny, 0], [bx, by, bz]], stemR * 0.45, stemR * 0.22, 4, 0x4f6835, 0x5e833d);
      addPalmateFan(b, bx, by, bz, yaw, 0.28 - f * 0.12, H * (isBroad ? 0.26 : 0.23) * (1.05 - f * 0.3), fanN, leafletW, leafBase, leafTip);

      // Lateral floral clusters on stages 3–5
      if (!sm.omitFlowers && stage >= 3) {
        const budScale = stage === 3 ? 0.55 : stage === 4 ? 0.82 : 1.0;
        b.ellipsoid(
          bx * 0.92,
          by + H * 0.055 * budScale,
          bz * 0.92,
          H * (isBroad ? 0.068 : 0.044) * budScale,
          H * (isTall ? 0.115 : 0.088) * budScale,
          H * (isBroad ? 0.068 : 0.044) * budScale,
          colaTop,
          colaBot,
          6,
          3,
          UV_FRUIT_X,
          0.18,
        );
      }
    }
  }

  // Prominent apical resinous cola (stages 3–5)
  if (!sm.omitFlowers && stage >= 3) {
    const colaScale = stage === 3 ? 0.55 : stage === 4 ? 0.85 : 1.0;
    const rx = H * (isBroad ? 0.105 : isTall ? 0.068 : 0.085) * colaScale;
    const ry = H * (isTall ? 0.195 : 0.145) * colaScale;
    b.ellipsoid(0, H * 0.88, 0, rx, ry, rx, colaTop, colaBot, 7, 4, UV_FRUIT_X, 0.22);
    // Frosted pistil/sugar highlight crown
    b.ellipsoid(0, H * 0.96, 0, rx * 0.62, ry * 0.42, rx * 0.62, 0xd8ead2, colaTop, 5, 2, UV_PETAL_X, 0.12);
  }
}

function addRayBlossom(
  b: PlantV5Builder,
  cx: number,
  cy: number,
  cz: number,
  petalR: number,
  petalCount: number,
  petalHex: number,
  discHex: number,
  tilt = 0,
): void {
  b.ellipsoid(cx, cy, cz, petalR * 0.36, petalR * 0.24, petalR * 0.36, discHex, lerpHex(discHex, 0x3b240c, 0.45), 6, 2, UV_FRUIT_X, 0.08);
  for (let i = 0; i < petalCount; i++) {
    const a = (i / petalCount) * Math.PI * 2;
    b.leaf({
      ox: cx + Math.sin(a) * petalR * 0.26,
      oy: cy - petalR * 0.04,
      oz: cz + Math.cos(a) * petalR * 0.26,
      yaw: a,
      pitch: tilt,
      len: petalR * 0.88,
      wid: petalR * 0.32,
      arch: 0.16,
      cup: 0.08,
      cBase: lerpHex(petalHex, 0xffffff, 0.12),
      cTip: petalHex,
      segs: 2,
      uvX: UV_PETAL_X,
    });
  }
}

function buildMedicinalHerb(
  b: PlantV5Builder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'chamomile' | 'lavender' | 'lemon-balm' | 'echinacea' | 'calendula' | 'valerian' | 'holy-basil',
): void {
  if (stage <= 0) { addSprout(b, H, 0x5aa048, 0x8ad064); return; }
  const isLavender = kind === 'lavender';
  const leafBase = isLavender ? 0x4f7568 : kind === 'holy-basil' ? 0x38663a : 0x346b30;
  const leafTip = isLavender ? 0x82a69a : kind === 'lemon-balm' ? 0x7cb342 : 0x629e4a;
  const foliageCount = stage >= 4 ? (isLavender ? 14 : 10) : 7;

  // Dense aromatic basal foliage mound
  for (let i = 0; i < foliageCount; i++) {
    const yaw = (i / foliageCount) * Math.PI * 2 + rnd() * 0.28;
    b.leaf({
      ox: Math.sin(yaw) * H * 0.06,
      oy: H * 0.08,
      oz: Math.cos(yaw) * H * 0.06,
      yaw,
      pitch: isLavender ? 0.92 : 0.45 + (i % 2) * 0.25,
      len: H * (isLavender ? 0.56 : 0.50),
      wid: H * (isLavender ? 0.09 : 0.24),
      arch: isLavender ? 0.15 : 0.28,
      cBase: leafBase,
      cTip: leafTip,
      segs: 3,
      serrated: kind === 'lemon-balm' || kind === 'holy-basil',
    });
  }

  // Rising floral stems & species-distinct blooms (stages 2–5)
  const stems = kind === 'lavender' ? 7 : kind === 'valerian' ? 5 : 4;
  for (let i = 0; i < stems; i++) {
    const yaw = (i / stems) * Math.PI * 2 + 0.4 + rnd() * 0.2;
    const spread = H * 0.26 * (0.7 + rnd() * 0.4);
    const sy = H * (0.76 + (i % 2) * 0.14);
    const tx = Math.sin(yaw) * spread;
    const tz = Math.cos(yaw) * spread;
    b.stem([[0, H * 0.06, 0], [tx * 0.6, sy * 0.6, tz * 0.6], [tx, sy, tz]], H * 0.02, H * 0.012, 4, 0x4b7042, 0x5c854e);
    if (sm.omitFlowers || stage < 2) continue;

    if (kind === 'lavender') {
      for (let k = 0; k < 4; k++) {
        b.ellipsoid(tx, sy - k * H * 0.055, tz, H * 0.045, H * 0.036, H * 0.045, 0xa280d8, 0x6c48a6, 5, 2, UV_PETAL_X, 0.14);
      }
    } else if (kind === 'chamomile') {
      addRayBlossom(b, tx, sy, tz, H * 0.14, 8, 0xfaf6eb, 0xe8b923, -0.05);
    } else if (kind === 'echinacea') {
      addRayBlossom(b, tx, sy, tz, H * 0.18, 9, 0xc858b0, 0x7c341e, -0.45);
    } else if (kind === 'calendula') {
      addRayBlossom(b, tx, sy, tz, H * 0.17, 10, 0xf48c16, 0xc85e0a, 0.18);
    } else if (kind === 'valerian') {
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        b.ellipsoid(tx + Math.sin(a) * H * 0.07, sy, tz + Math.cos(a) * H * 0.07, H * 0.055, H * 0.038, H * 0.055, 0xfaf0f8, 0xd8c2dc, 5, 2, UV_PETAL_X, 0.06);
      }
    } else {
      // Lemon balm & holy basil aromatic flower spikes
      const flCol = kind === 'holy-basil' ? 0xb578c8 : 0xf2f0d8;
      for (let k = 0; k < 3; k++) {
        b.ellipsoid(tx, sy - k * H * 0.05, tz, H * 0.05, H * 0.04, H * 0.05, flCol, lerpHex(flCol, 0x6c4f78, 0.35), 5, 2, UV_PETAL_X, 0.1);
      }
    }
  }
}

function buildHouseplantOrMicrogreens(
  b: PlantV5Builder,
  H: number,
  stage: number,
  sm: StateMod,
  rnd: () => number,
  kind: 'monstera' | 'pothos' | 'fiddle-leaf-fig' | 'philodendron' | 'calathea' | 'phalaenopsis-orchid' | 'jade-succulent' | 'microgreens-mix',
): void {
  if (kind === 'microgreens-mix') {
    const count = Math.max(12, 16 + stage * 6);
    for (let i = 0; i < count; i++) {
      const a = i * 2.39996;
      const r = H * 2.2 * Math.sqrt((i + 0.5) / count);
      const sx = Math.sin(a) * r;
      const sz = Math.cos(a) * r;
      const sh = H * (0.72 + (i % 4) * 0.08);
      b.stem([[sx, 0, sz], [sx * 1.05, sh, sz * 1.05]], H * 0.04, H * 0.03, 3, 0xdbe6d5, 0x8cc878);
      b.leaf({ ox: sx, oy: sh, oz: sz, yaw: a, pitch: 0.25, len: H * 0.42, wid: H * 0.26, cBase: 0x4ca66b, cTip: 0x88e09e, segs: 2 });
      b.leaf({ ox: sx, oy: sh, oz: sz, yaw: a + Math.PI, pitch: 0.25, len: H * 0.42, wid: H * 0.26, cBase: 0x4ca66b, cTip: 0x88e09e, segs: 2 });
    }
    return;
  }

  if (stage <= 0) { addSprout(b, H, 0x2c7a48, 0x5ab070); return; }

  if (kind === 'monstera') {
    const leaves = Math.max(3, 3 + stage);
    for (let i = 0; i < leaves; i++) {
      const yaw = (i / leaves) * Math.PI * 2 + rnd() * 0.2;
      const px = Math.sin(yaw) * H * 0.34;
      const py = H * (0.48 + (i % 3) * 0.14);
      const pz = Math.cos(yaw) * H * 0.34;
      b.stem([[0, 0, 0], [px * 0.5, py * 0.55, pz * 0.5], [px, py, pz]], H * 0.035, H * 0.02, 4, 0x255c37, 0x327646);
      // Split fenestrated broad heart leaf rendered as fanned lobe segments with gaps
      for (const ang of [-0.72, -0.36, 0, 0.36, 0.72]) {
        b.leaf({
          ox: px, oy: py, oz: pz,
          yaw: yaw + ang,
          pitch: -0.05 - Math.abs(ang) * 0.15,
          len: H * (0.48 - Math.abs(ang) * 0.12),
          wid: H * 0.12,
          arch: 0.32,
          cup: 0.08,
          cBase: 0x1a5433,
          cTip: 0x2e824c,
          segs: 3,
        });
      }
    }
    return;
  }

  if (kind === 'pothos' || kind === 'philodendron') {
    const isPothos = kind === 'pothos';
    const vines = 4 + Math.min(2, stage);
    for (let v = 0; v < vines; v++) {
      const yaw = (v / vines) * Math.PI * 2 + rnd() * 0.25;
      const pts: Array<[number, number, number]> = [];
      for (let k = 0; k <= 3; k++) {
        const t = k / 3;
        pts.push([
          Math.sin(yaw) * H * 0.55 * t,
          H * (0.2 + Math.sin(t * Math.PI) * 0.65 - (isPothos ? t * 0.32 : t * 0.12)),
          Math.cos(yaw) * H * 0.55 * t,
        ]);
      }
      b.stem(pts, H * 0.025, H * 0.015, 3, 0x356b30, 0x4b8a3f);
      for (let k = 1; k <= 3; k++) {
        const p = pts[k]!;
        b.leaf({
          ox: p[0], oy: p[1], oz: p[2],
          yaw: yaw + (k % 2 === 0 ? 0.55 : -0.55),
          pitch: -0.18,
          len: H * 0.34,
          wid: H * 0.24,
          arch: 0.28,
          cBase: isPothos ? 0x2f7d32 : 0x225a2b,
          cTip: isPothos ? 0xc2d64f : 0x469445,
          segs: 2,
        });
      }
    }
    return;
  }

  if (kind === 'fiddle-leaf-fig') {
    b.stem([[0, 0, 0], [H * 0.03, H * 0.45, 0], [0, H * 0.85, 0]], H * 0.055, H * 0.028, 6, 0x6b4f3a, 0x5c4632);
    const leaves = Math.max(5, 4 + stage * 2);
    for (let i = 0; i < leaves; i++) {
      const f = i / Math.max(1, leaves - 1);
      const yaw = i * 2.39996 + rnd() * 0.2;
      const leafTone = 0.88 + rnd() * 0.24;
      b.leaf({
        ox: 0, oy: H * (0.32 + f * 0.54), oz: 0,
        yaw, pitch: 0.42 + f * 0.24,
        len: H * (0.38 + (i % 3) * 0.03), wid: H * (0.28 + (i % 2) * 0.025),
        arch: 0.22, cup: 0.20,
        cBase: lerpHex(0x23622e, 0x2e7538, Math.min(1, leafTone - 0.88)),
        cMid: 0x3b8c42,
        cTip: lerpHex(0x4c9c4a, 0x62b85b, Math.min(1, leafTone - 0.82)),
        segs: 3,
      });
    }
    return;
  }

  if (kind === 'calathea') {
    const blades = 6 + stage;
    for (let i = 0; i < blades; i++) {
      const yaw = (i / blades) * Math.PI * 2 + rnd() * 0.18;
      const py = H * (0.32 + (i % 3) * 0.08);
      const px = Math.sin(yaw) * H * 0.18;
      const pz = Math.cos(yaw) * H * 0.18;
      b.stem([[0, 0, 0], [px, py, pz]], H * 0.022, H * 0.015, 3, 0x5c2640, 0x456e32);
      b.leaf({
        ox: px, oy: py, oz: pz, yaw, pitch: 0.88,
        len: H * 0.54, wid: H * 0.24,
        arch: 0.22, cup: 0.12,
        cBase: 0x1e4622, cTip: 0x7cb854, cMid: 0x9cd46e,
        segs: 3,
      });
    }
    return;
  }

  if (kind === 'phalaenopsis-orchid') {
    // Glossy thick basal strap leaves
    for (let i = 0; i < 4; i++) {
      const yaw = (i * Math.PI) / 2 + 0.35;
      b.leaf({
        ox: 0, oy: H * 0.08, oz: 0, yaw, pitch: 0.18,
        len: H * 0.42, wid: H * 0.20,
        arch: 0.32, cup: 0.12,
        cBase: 0x24582c, cTip: 0x3b7d3e,
        segs: 3,
      });
    }
    // Tall arching flower spike with velvety moth blossoms
    const spike: Array<[number, number, number]> = [
      [0, H * 0.08, 0],
      [0.05 * H, H * 0.52, 0.06 * H],
      [0.16 * H, H * 0.86, 0.14 * H],
      [0.34 * H, H * 0.78, 0.22 * H],
    ];
    b.stem(spike, H * 0.022, H * 0.012, 4, 0x355c2e, 0x4a7538);
    if (!sm.omitFlowers && stage >= 2) {
      for (let i = 1; i < spike.length; i++) {
        const p = spike[i]!;
        addRayBlossom(b, p[0], p[1], p[2], H * 0.18, 5, 0xf2a6d4, 0xf4c44e, 0.35);
      }
    }
    return;
  }

  // Jade succulent: thick branching woody stem + plump glossy paddle leaves
  b.stem([[0, 0, 0], [0, H * 0.52, 0]], H * 0.095, H * 0.058, 6, 0x6b5642, 0x7e6a4e);
  for (let br = 0; br < 4; br++) {
    const yaw = (br / 4) * Math.PI * 2 + 0.2;
    const by = H * (0.34 + (br % 2) * 0.24);
    const bx = Math.sin(yaw) * H * 0.24;
    const bz = Math.cos(yaw) * H * 0.24;
    b.stem([[0, by * 0.7, 0], [bx, by + H * 0.18, bz]], H * 0.055, H * 0.036, 5, 0x766149, 0x698842);
    for (let k = 0; k < 4; k++) {
      const a = yaw + k * 1.57;
      b.ellipsoid(
        bx + Math.sin(a) * H * 0.09,
        by + H * (0.14 + (k % 2) * 0.08),
        bz + Math.cos(a) * H * 0.09,
        H * 0.085, H * 0.042, H * 0.062,
        0x7eb856, 0x457330, 6, 2, UV_FRUIT_X, 0.02,
      );
    }
  }
}

function buildLodSilhouette(H: number, maxSpread: number, sm: StateMod, leafHex: number, accentHex?: number): THREE.BufferGeometry {
  const lod = new PlantV5Builder(sm);
  lod.stem([[0, 0, 0], [0, H * 0.85, 0]], H * 0.035, H * 0.02, 3, 0x4d6b34, 0x5c8240);
  for (let i = 0; i < 4; i++) {
    lod.leaf({
      ox: 0, oy: H * (0.28 + (i % 2) * 0.22), oz: 0,
      yaw: (i * Math.PI) / 2, pitch: 0.42,
      len: maxSpread * 0.55, wid: maxSpread * 0.28,
      cBase: leafHex, cTip: lerpHex(leafHex, 0xa8d878, 0.3), segs: 2,
    });
  }
  if (!sm.omitFlowers && accentHex !== undefined) {
    lod.ellipsoid(0, H * 0.88, 0, maxSpread * 0.22, H * 0.14, maxSpread * 0.22, accentHex, lerpHex(accentHex, 0x203018, 0.35), 4, 2, UV_PETAL_X, 0.04);
  }
  return lod.toGeometry(H, maxSpread);
}

// ---------------------------------------------------------------------------
// Public Entry Point
// ---------------------------------------------------------------------------

export function buildRealPlantV5(
  crop: Crop,
  stage: number,
  state: PhotorealPlantState | undefined,
  targetWorldHeight: number,
): PhotorealCropResult | null {
  if (!isExtendedPlantV5(crop)) return null;
  const slug = crop.slug?.toLowerCase() ?? findExtendedCropV5(crop.name)?.slug?.toLowerCase() ?? '';
  const normStage = Math.max(0, Math.min(5, Math.round(stage)));
  const sm = resolveStateMod(state);
  const H = Math.max(0.03, targetWorldHeight * sm.heightFactor);
  const rnd = mulberry32(fnv1a(`realv5:${slug}|s${normStage}|${state ?? 'alive'}`));
  const b = new PlantV5Builder(sm);

  let spreadRatio = 0.72;
  let accentHex: number | undefined;
  let leafHex = 0x2e6b3e;

  switch (slug) {
    case 'cannabis-indica':
      spreadRatio = 0.82; leafHex = 0x1e4d2d; accentHex = 0x7ab86c;
      buildPalmateCanopy(b, H, normStage, sm, rnd, 'indica');
      break;
    case 'cannabis-sativa':
      spreadRatio = 0.56; leafHex = 0x2f7033; accentHex = 0x99cc68;
      buildPalmateCanopy(b, H, normStage, sm, rnd, 'sativa');
      break;
    case 'cannabis-hybrid':
      spreadRatio = 0.68; leafHex = 0x265e32; accentHex = 0x8bc262;
      buildPalmateCanopy(b, H, normStage, sm, rnd, 'hybrid');
      break;
    case 'cannabis-autoflower':
      spreadRatio = 0.76; leafHex = 0x35753d; accentHex = 0x98c972;
      buildPalmateCanopy(b, H, normStage, sm, rnd, 'autoflower');
      break;
    case 'hemp-cbd':
      spreadRatio = 0.58; leafHex = 0x386e34; accentHex = 0x8fb862;
      buildPalmateCanopy(b, H, normStage, sm, rnd, 'hemp');
      break;
    case 'chamomile':
      spreadRatio = 0.72; leafHex = 0x346b30; accentHex = 0xfaf6eb;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'chamomile');
      break;
    case 'lavender':
      spreadRatio = 0.65; leafHex = 0x4f7568; accentHex = 0x8e6bbf;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'lavender');
      break;
    case 'lemon-balm':
      spreadRatio = 0.75; leafHex = 0x4d8232; accentHex = 0xf2f0d8;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'lemon-balm');
      break;
    case 'echinacea':
      spreadRatio = 0.68; leafHex = 0x2d612a; accentHex = 0xc858b0;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'echinacea');
      break;
    case 'calendula':
      spreadRatio = 0.72; leafHex = 0x32692c; accentHex = 0xf48c16;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'calendula');
      break;
    case 'valerian':
      spreadRatio = 0.62; leafHex = 0x356930; accentHex = 0xf0dff0;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'valerian');
      break;
    case 'holy-basil':
      spreadRatio = 0.74; leafHex = 0x38663a; accentHex = 0xb578c8;
      buildMedicinalHerb(b, H, normStage, sm, rnd, 'holy-basil');
      break;
    case 'monstera':
      spreadRatio = 0.98; leafHex = 0x1a5433;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'monstera');
      break;
    case 'pothos':
      spreadRatio = 0.92; leafHex = 0x2f7d32;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'pothos');
      break;
    case 'fiddle-leaf-fig':
      spreadRatio = 0.68; leafHex = 0x1e4c28;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'fiddle-leaf-fig');
      break;
    case 'philodendron':
      spreadRatio = 0.88; leafHex = 0x225a2b;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'philodendron');
      break;
    case 'calathea':
      spreadRatio = 0.74; leafHex = 0x1e4622;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'calathea');
      break;
    case 'phalaenopsis-orchid':
      spreadRatio = 0.76; leafHex = 0x24582c; accentHex = 0xf2a6d4;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'phalaenopsis-orchid');
      break;
    case 'jade-succulent':
      spreadRatio = 0.62; leafHex = 0x457330;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'jade-succulent');
      break;
    case 'microgreens-mix':
      spreadRatio = 2.6; leafHex = 0x4ca66b;
      buildHouseplantOrMicrogreens(b, H, normStage, sm, rnd, 'microgreens-mix');
      break;
    default:
      return null;
  }

  const maxSpread = H * spreadRatio;
  const geometry = b.toGeometry(H, maxSpread);
  const lodGeometry = buildLodSilhouette(H, maxSpread, sm, leafHex, accentHex);
  const stagePadScale = 0.72 + 0.28 * (normStage / 5);
  const padBase = slug === 'microgreens-mix' ? 0.16 : 0.11;
  return {
    geometry,
    lodGeometry,
    padRx: padBase * stagePadScale,
    padRz: padBase * stagePadScale,
    padHilled: false,
  };
}
