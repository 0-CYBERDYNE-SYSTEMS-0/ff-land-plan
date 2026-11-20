/**
 * Ground dressing — diorama floor plates (soil / concrete / gravel / mylar)
 * and dashed aisle tape. (Split from the former monolithic interior.ts —
 * see interior/index.ts for the shared construction language.)
 *
 * Plate craft contract: the structural base grid is dimension-pinned —
 * st-step cells at y = st*0.42, s = st — so the st=2 plate top face stays at
 * 0.84 + 1 = 1.84 where every diorama seats equipment (FLOOR_Y in
 * scenes/common.ts). Material truth lives in a seated detail layer that
 * never leaves the plate footprint: furrow topography, control-joint beads,
 * mixed stone sizes, foil seams. Everything seeded, merged, no lights,
 * no caches; detail cubes sit flush on the plate top so nothing floats.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, solidMesh, type Rand } from '../kit';

// ---------------------------------------------------------------------------
// Local tones (kit.ts is frozen during the fan-out — PALETTE-derived here)
// ---------------------------------------------------------------------------

const F = {
  // soil furrow profile: dark valley bottoms → mid shoulders → lit crests
  soilValley: mixColor(PALETTE.soilDark, PALETTE.black, 0.4),
  soilValleyDeep: mixColor(PALETTE.soilDark, PALETTE.black, 0.58),
  soilShoulder: mixColor(PALETTE.soil, PALETTE.mulch, 0.32),
  soilCrest: mixColor(PALETTE.soil, PALETTE.soilLight, 0.48),
  soilCrestLit: mixColor(PALETTE.soilLight, PALETTE.mulch, 0.32),
  // concrete dressing
  concreteSeal: mixColor(T.concrete, PALETTE.black, 0.52),
  concreteCrack: mixColor(T.concrete, PALETTE.black, 0.42),
  concreteGrit: mixColor(PALETTE.gravelDark, PALETTE.black, 0.35),
  // mylar foil hardware
  foilSeam: mixColor(PALETTE.metal, PALETTE.white, 0.28),
  foilCross: mixColor(PALETTE.metal, PALETTE.white, 0.12),
  foilTape: mixColor(PALETTE.metal, PALETTE.white, 0.58),
  foilHot: mixColor(T.mylar, PALETTE.white, 0.8),
  // aisle tape wear
  tapeWorn: mixColor(T.tape, PALETTE.black, 0.34),
  tapeFresh: mixColor(T.tape, PALETTE.white, 0.16),
} as const;

/** Positive mod (furrow phase wraps cleanly for wobbled coordinates). */
const mod = (a: number, b: number): number => ((a % b) + b) % b;

/**
 * Centered joint/seam line positions (±P/2, ±3P/2 …) snapped to the base
 * grid so proud bead ribbons align with a darkened base cell beneath.
 */
function linesAt(span: number, period: number, st: number): number[] {
  const out: number[] = [];
  for (let p = period / 2; p <= span / 2 - 1.5; p += period) {
    const snapped = -span / 2 + (Math.round((p + span / 2) / st) + 0.5) * st;
    out.push(snapped, -snapped);
  }
  return out;
}

/** Everything a style builder needs; `topY` is the pinned plate top face. */
type PlateCtx = {
  rand: Rand;
  solid: Voxel[];
  wV: number;
  dV: number;
  st: number;
  topY: number;
};

// ---------------------------------------------------------------------------
// Floor plate styles — pinned base grid + seated detail layer
// ---------------------------------------------------------------------------

/**
 * Tilled soil: furrow beds run the plate's long axis with a hand-dug wobble;
 * valley bottoms sit dark and low, bed crests rise a real step and catch
 * light. Wet blotches, embedded clods and rim crumble break the stripe
 * rhythm so no two rows read alike.
 */
function soilPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV; // furrow lines run the long axis
  const span = alongX ? dV : wV; // phase axis = the short axis
  const P = 8; // bed + furrow period (0.8 m)
  const wobble: number[] = [];
  for (let i = 0; i < Math.ceil(span / st); i++) wobble.push((rand() - 0.5) * 1.5);
  // two wet blotches, kept off the rim so edges stay crumbly-dry
  const wet: Array<{ x: number; z: number; r: number }> = [];
  for (let i = 0; i < 2; i++)
    wet.push({ x: (rand() - 0.5) * (wV - 7), z: (rand() - 0.5) * (dV - 7), r: 2.5 + rand() * 3.5 });
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const phase = (alongX ? z : x) + wobble[alongX ? iz : ix];
      const p = mod(phase + span / 2, P);
      const crest = p >= 4 && p < 6;
      const valley = p < 2;
      let c: number;
      if (valley) c = weighted([[F.soilValley, 0.55], [F.soilValleyDeep, 0.25], [PALETTE.soilDark, 0.2]], rand());
      else if (crest) c = weighted([[F.soilCrest, 0.45], [F.soilCrestLit, 0.3], [F.soilShoulder, 0.25]], rand());
      else c = weighted([[F.soilShoulder, 0.5], [PALETTE.soil, 0.3], [PALETTE.mulch, 0.2]], rand());
      for (const w of wet) {
        const dw = Math.hypot(x - w.x, z - w.z);
        if (dw < w.r) {
          c = mixColor(c, PALETTE.soilWet, 0.34 * (1 - dw / w.r));
          if (rand() < 0.06) c = mixColor(c, PALETTE.gravel, 0.14); // damp sheen speck
        }
      }
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      if (rim < 2.2) c = mixColor(c, PALETTE.mulch, 0.3); // edge crumble tint
      if (rim < 1.2) c = mixColor(c, PALETTE.gravelDark, 0.22);
      solid.push({ x, y: st * 0.42, z, s: st, color: c }); // pinned base cell
      // topography: raised bed crest + stepped shoulder lips (crops sit INTO beds)
      let surfTop = topY;
      if (crest) {
        solid.push({
          x, y: topY + st / 2, z, s: st,
          color: weighted([[F.soilCrestLit, 0.35], [F.soilCrest, 0.45], [F.soilShoulder, 0.2]], rand()),
        });
        surfTop = topY + st;
      } else if (!valley && rand() < 0.68) {
        const cs = st * 0.5;
        solid.push({ x, y: topY + cs / 2, z, s: cs, color: mixColor(F.soilShoulder, PALETTE.soilDark, rand() * 0.3) });
        surfTop = topY + cs;
      }
      // embedded clods/pebbles on whatever surface is below
      if (rand() < 0.055) {
        const s = st * (0.35 + rand() * 0.3);
        solid.push({
          x, y: surfTop + s / 2, z, s,
          color: weighted([[PALETTE.stone, 0.3], [PALETTE.gravelDark, 0.3], [PALETTE.mulch, 0.4]], rand()),
        });
      }
      // crumbled chunks along the rim
      if (rim < 2.4 && rand() < 0.14) {
        const s = 0.4 + rand() * 0.3;
        solid.push({
          x, y: surfTop + s / 2, z, s,
          color: weighted([[PALETTE.mulch, 0.4], [PALETTE.gravelDark, 0.35], [F.soilValleyDeep, 0.25]], rand()),
        });
      }
    }
}

/**
 * Poured concrete: ~1.2 m control-joint grid in both axes carrying proud
 * sealant beads, per-slab trowel tone variance, hairline cracks, oil
 * blotches and grit that drifts to the rim.
 */
function concretePlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const JP = 12; // control-joint rhythm ≈ 1.2 m, both axes
  const linesX = linesAt(wV, JP, st); // joints at constant x, running along Z
  const linesZ = linesAt(dV, JP, st); // joints at constant z, running along X
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  const slabTone = new Map<number, number>();
  const stains: Array<{ x: number; z: number; r: number }> = [];
  for (let i = 0; i < 2; i++)
    stains.push({ x: (rand() - 0.5) * (wV - 8), z: (rand() - 0.5) * (dV - 8), r: 2.5 + rand() * 3 });
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const jointX = linesX.some((l) => Math.abs(x - l) < st / 2 + 0.01);
      const jointZ = linesZ.some((l) => Math.abs(z - l) < st / 2 + 0.01);
      // per-slab trowel tone — slab edges are the joint lines themselves
      const pi = linesX.filter((l) => l <= x).length * 7 + linesZ.filter((l) => l <= z).length * 13;
      let slab = slabTone.get(pi);
      if (slab === undefined) {
        slab = mixColor(T.concrete, T.concreteLight, rand() * 0.75);
        slabTone.set(pi, slab);
      }
      let c = slab;
      const r1 = rand();
      if (r1 < 0.07) c = mixColor(c, PALETTE.gravelDark, 0.3); // aggregate speck
      else if (r1 > 0.9) c = mixColor(c, T.concreteLight, 0.28); // trowel burnish
      else c = mixColor(c, rand() < 0.5 ? T.concrete : T.concreteLight, 0.09);
      for (const s of stains) {
        const ds = Math.hypot(x - s.x, z - s.z);
        if (ds < s.r && rand() < 0.85) c = mixColor(c, PALETTE.black, 0.13 + 0.1 * (1 - ds / s.r));
      }
      if (jointX || jointZ) c = mixColor(c, PALETTE.black, 0.12); // trench under the bead
      solid.push({ x, y: st * 0.42, z, s: st, color: c }); // pinned base cell
      // grit collects where walls meet floor
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      if (rim < 3 && rand() < 0.13) {
        const s = 0.3 + rand() * 0.15;
        solid.push({
          x, y: topY + s / 2, z, s,
          color: weighted([[PALETTE.gravel, 0.4], [PALETTE.stoneLight, 0.25], [F.concreteGrit, 0.35]], rand()),
        });
      }
    }
  // proud sealant beads: continuous hairlines on the joint grid
  for (const lx of linesX)
    for (let t = -dV / 2 + 0.2; t <= dV / 2 - 0.2; t += 0.4)
      solid.push({ x: lx, y: topY + 0.2, z: t, s: 0.4, color: F.concreteSeal });
  for (const lz of linesZ)
    for (let t = -wV / 2 + 0.2; t <= wV / 2 - 0.2; t += 0.4)
      solid.push({ x: t, y: topY + 0.2, z: lz, s: 0.4, color: F.concreteSeal });
  // hairline cracks: short axis-hugging walks across the slab field
  const nCracks = Math.max(1, Math.round((wV * dV) / 1400));
  for (let i = 0; i < nCracks; i++) {
    let cx = (rand() - 0.5) * (wV - 6);
    let cz = (rand() - 0.5) * (dV - 6);
    let alongZ = rand() < 0.5;
    const steps = 7 + Math.floor(rand() * 8);
    for (let k = 0; k < steps; k++) {
      solid.push({ x: cx, y: topY + 0.15, z: cz, s: 0.3, color: F.concreteCrack });
      const step = 0.6 + rand() * 0.8;
      if (alongZ) cz += rand() < 0.5 ? step : -step;
      else cx += rand() < 0.5 ? step : -step;
      if (rand() < 0.3) alongZ = !alongZ;
      if (Math.abs(cx) > wV / 2 - 1.2 || Math.abs(cz) > dV / 2 - 1.2) break;
    }
  }
}

/**
 * Compacted gravel: dark-fines binder with seated stone of mixed sizes, a
 * lighter foot-worn line down the long axis and stone piling darker at the
 * rim. A few proud boulders anchor the read at diorama scale.
 */
function gravelPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV;
  const pathW = Math.min(wV, dV) * 0.16; // foot-worn band half-width
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const short = alongX ? Math.abs(z) : Math.abs(x);
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      const worn = short < pathW;
      // binder: the worn path sheds its dark fines to exposed lighter stone
      const c = worn
        ? weighted([[PALETTE.stone, 0.32], [PALETTE.gravel, 0.32], [PALETTE.gravelDark, 0.22], [PALETTE.stoneLight, 0.14]], rand())
        : weighted([[PALETTE.gravelDark, 0.4], [mixColor(PALETTE.gravelDark, PALETTE.black, 0.35), 0.2], [PALETTE.gravel, 0.26], [PALETTE.stone, 0.14]], rand());
      solid.push({ x, y: st * 0.42, z, s: st, color: rim < 1.6 ? mixColor(c, PALETTE.gravelDark, 0.3) : c }); // pinned base cell
      // seated stones — smaller and flusher where feet compact the path
      if (rand() < 0.36) {
        const s = worn ? 0.7 + rand() * 0.3 : rim < 2.4 ? 0.95 + rand() * 0.3 : 0.8 + rand() * 0.4;
        solid.push({
          x, y: topY + s / 2, z, s,
          color: worn
            ? weighted([[PALETTE.stoneLight, 0.28], [PALETTE.stone, 0.44], [PALETTE.gravel, 0.28]], rand())
            : weighted([[PALETTE.stone, 0.28], [PALETTE.gravel, 0.28], [PALETTE.gravelDark, 0.26], [mixColor(PALETTE.stoneDark, PALETTE.gravelDark, 0.5), 0.18]], rand()),
        });
      }
      // fine chips between stones
      if (rand() < 0.12) {
        const s = 0.45 + rand() * 0.2;
        solid.push({ x, y: topY + s / 2, z, s, color: rand() < 0.5 ? PALETTE.gravel : PALETTE.stoneLight });
      }
    }
  const nBig = 3 + Math.floor(rand() * 2);
  for (let i = 0; i < nBig; i++) {
    const s = 1.4 + rand() * 0.5;
    solid.push({
      x: (rand() - 0.5) * (wV - 5), y: topY + s / 2, z: (rand() - 0.5) * (dV - 5), s,
      color: rand() < 0.5 ? PALETTE.stone : PALETTE.stoneLight,
    });
  }
}

/**
 * Reflective mylar floor: near-white foil laid in taped rolls — parallel
 * seam strips with sparse cross seams, a slight tone shift per panel, bright
 * tape crosses at the intersections and hot specular flecks.
 */
function mylarPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV; // roll seams run the long axis
  const sSpan = alongX ? dV : wV;
  const lSpan = alongX ? wV : dV;
  const seamLines = linesAt(sSpan, 12, st); // 1.2 m roll seams along the short axis
  const crossLines = linesAt(lSpan, 18, st); // sparse panel-end seams
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  const panelTone = new Map<number, number>();
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const sC = alongX ? z : x;
      const lC = alongX ? x : z;
      const onSeam = seamLines.some((l) => Math.abs(sC - l) < st / 2 + 0.01);
      const onCross = crossLines.some((l) => Math.abs(lC - l) < st / 2 + 0.01);
      // slight tone shift per foil panel — panel edges are the seam lines
      const pi = seamLines.filter((l) => l <= sC).length * 7 + crossLines.filter((l) => l <= lC).length * 13;
      let panel = panelTone.get(pi);
      if (panel === undefined) {
        panel = mixColor(T.mylar, PALETTE.white, rand() * 0.16);
        if (rand() < 0.3) panel = mixColor(panel, PALETTE.glass, 0.05);
        panelTone.set(pi, panel);
      }
      let c = panel;
      const r1 = rand();
      if (r1 < 0.05) c = mixColor(c, PALETTE.metal, 0.14); // crease fleck
      else if (r1 > 0.95) c = mixColor(c, PALETTE.white, 0.22); // ripple highlight
      if (onSeam || onCross) c = mixColor(c, PALETTE.metal, 0.08); // trench under the seam
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      if (rim < 1.4) c = mixColor(c, PALETTE.black, 0.08); // tucked edge shadow
      solid.push({ x, y: st * 0.42, z, s: st, color: c }); // pinned base cell
    }
  // proud seam strips: foil overlap ridges + slightly darker cross seams
  const bead = (bx: number, bz: number, color: number): void => {
    solid.push({ x: bx, y: topY + 0.2, z: bz, s: 0.4, color });
  };
  for (const l of seamLines)
    for (let t = -lSpan / 2 + 0.2; t <= lSpan / 2 - 0.2; t += 0.4)
      if (alongX) bead(t, l, F.foilSeam);
      else bead(l, t, F.foilSeam);
  for (const l of crossLines)
    for (let t = -sSpan / 2 + 0.2; t <= sSpan / 2 - 0.2; t += 0.4) {
      if (seamLines.some((sl) => Math.abs(t - sl) < 0.45)) continue; // tape cross owns the junction
      if (alongX) bead(l, t, F.foilCross);
      else bead(t, l, F.foilCross);
    }
  // tape crosses at seam × cross intersections
  for (const sl of seamLines)
    for (const cl of crossLines) {
      const cx = alongX ? cl : sl;
      const cz = alongX ? sl : cl;
      solid.push({ x: cx, y: topY + 0.25, z: cz, s: 0.5, color: F.foilTape });
      for (const e of [-1, 1]) {
        solid.push({ x: cx + e * 0.55, y: topY + 0.225, z: cz, s: 0.45, color: F.foilTape });
        solid.push({ x: cx, y: topY + 0.225, z: cz + e * 0.55, s: 0.45, color: F.foilTape });
      }
    }
  // hot specular flecks — near-white glints scattered over the foil
  const nHot = 6 + Math.floor(rand() * 4);
  for (let i = 0; i < nHot; i++) {
    const s = 0.3 + rand() * 0.2;
    solid.push({
      x: (rand() - 0.5) * (wV - 3), y: topY + s / 2, z: (rand() - 0.5) * (dV - 3), s,
      color: F.foilHot,
    });
  }
}

// ---------------------------------------------------------------------------
// Diorama floor plate — soil / concrete / gravel / mylar styles
// ---------------------------------------------------------------------------

export type FloorStyle = 'soil' | 'concrete' | 'gravel' | 'mylar';

export function makeFloorPlate({ wM, dM, style }: { wM: number; dM: number; style: FloorStyle }): THREE.Object3D {
  const seeds: Record<FloorStyle, number> = { soil: 7101, concrete: 7102, gravel: 7103, mylar: 7104 };
  const rand = rng(seeds[style]);
  const solid: Voxel[] = [];
  const wV = Math.max(10, Math.round(wM * 10));
  const dV = Math.max(10, Math.round(dM * 10));
  const st = wV * dV > 24000 ? 3 : 2;
  const ctx: PlateCtx = { rand, solid, wV, dV, st, topY: st * 0.42 + st / 2 };
  switch (style) {
    case 'soil':
      soilPlate(ctx);
      break;
    case 'concrete':
      concretePlate(ctx);
      break;
    case 'gravel':
      gravelPlate(ctx);
      break;
    case 'mylar':
      mylarPlate(ctx);
      break;
  }
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Floor tape lines — dashed aisle markings (A9e)
// ---------------------------------------------------------------------------

/**
 * Dashed aisle tape crossing at the plate center. The dash rhythm is kept
 * from the original layout; wear comes from per-dash tone/size variance,
 * half-size rounded end caps and chipped fragments beside scuffed dashes.
 * Dashes sit flush on the ground plane (the old 0.5 y left them afloat).
 */
export function makeTapeLines({ wM, dM }: { wM: number; dM: number }): THREE.Object3D {
  const rand = rng(7105);
  const solid: Voxel[] = [];
  const dash = (axis: 'x' | 'z', at: number, t: number): void => {
    const r = rand();
    const tone = r < 0.16 ? F.tapeWorn : r < 0.34 ? mixColor(T.tape, PALETTE.black, 0.14) : r > 0.86 ? F.tapeFresh : T.tape;
    const s = 0.72 + rand() * 0.13;
    const drift = (rand() - 0.5) * 0.14; // worn tape never lies perfectly straight
    const px = axis === 'x' ? t : at + drift;
    const pz = axis === 'x' ? at + drift : t;
    solid.push({ x: px, y: s / 2, z: pz, s, color: tone });
    // rounded ends: half-size caps stepping down from the dash core
    const cs = s * 0.55;
    const off = s / 2 + cs / 2 - 0.08;
    for (const e of [-1, 1])
      solid.push({
        x: axis === 'x' ? px + e * off : px,
        y: cs / 2,
        z: axis === 'z' ? pz + e * off : pz,
        s: cs,
        color: mixColor(tone, PALETTE.black, 0.08),
      });
    // chipped fragments beside scuffed dashes
    if (r < 0.34 && rand() < 0.6) {
      const fs = 0.22 + rand() * 0.12;
      const side = (rand() < 0.5 ? -1 : 1) * (s / 2 + 0.25 + rand() * 0.3);
      solid.push({
        x: axis === 'x' ? px + (rand() - 0.5) * 1.2 : px + side,
        y: fs / 2,
        z: axis === 'x' ? pz + side : pz + (rand() - 0.5) * 1.2,
        s: fs,
        color: mixColor(T.tape, PALETTE.black, 0.3 + rand() * 0.15),
      });
    }
  };
  for (let z = -dM * 5 + 2; z <= dM * 5 - 2; z += 2.2) dash('z', 0, z);
  for (let x = -wM * 5 + 2; x <= wM * 5 - 2; x += 2.2) dash('x', 0, x);
  return solidMesh(solid);
}
