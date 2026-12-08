/**
 * Ground dressing — diorama floor plates (soil / concrete / gravel / mylar)
 * and dashed aisle tape. (Split from the former monolithic interior.ts —
 * see interior/index.ts for the shared construction language.)
 *
 * Plate craft contract: the structural base grid is dimension-pinned —
 * st-step cells at y = st*0.42, s = st — so the st=2 plate top face stays at
 * 0.84 + 1 = 1.84 where every diorama seats equipment (FLOOR_Y in
 * scenes/common.ts). Material truth lives in a seated detail layer that
 * never leaves the plate footprint. Per style: soil beds keep full-length
 * crest/valley rhythm (per-bed height + tone character, at most one dug-out
 * bed) with ragged 2D wet blotches that cross crest/shoulder/valley under a
 * darkening cap; concrete joints are flat recessed sealant ribbons over a
 * shadowed trench (never proud tubes) with multi-lobed oil blotches, chained
 * cracks with bend halos, and a warm-sun/cool-shade pour story; gravel
 * binder is two-tone dithered inside every bare cell around a meandering
 * foot path that widens into a standing area; mylar panels carry BRIGHT
 * silver-tape seams (lighter than the field), per-panel tone steps, sheen
 * bands and seam-intersection glints. Detail cubes sink flush (tops ≤
 * surface + 0.15) so thin plates read flat without floating. Everything
 * seeded, merged, no lights, no caches.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, solidMesh, type Rand } from '../kit';

// ---------------------------------------------------------------------------
// Local tones (kit.ts is frozen during the fan-out — PALETTE-derived here)
// ---------------------------------------------------------------------------

// bright silver-tape family for the mylar seams — LIGHTER than the foil
// field, cool-cast against its warm white, so the two plates share no line
// language with concrete's dark recessed joints
const foilTapeTone = mixColor(PALETTE.white, PALETTE.glass, 0.28);

const F = {
  // soil furrow profile: dark valley bottoms → mid shoulders → lit crests
  // (valleys dark-brown, never near-black — furrow rhythm must stay readable)
  soilValley: mixColor(PALETTE.soilDark, PALETTE.black, 0.18),
  soilValleyDeep: mixColor(PALETTE.soilDark, PALETTE.black, 0.42),
  soilShoulder: mixColor(PALETTE.soil, PALETTE.mulch, 0.32),
  soilCrest: mixColor(PALETTE.soil, PALETTE.soilLight, 0.48),
  soilCrestLit: mixColor(PALETTE.soilLight, PALETTE.mulch, 0.32),
  // concrete dressing (pale field so oil and joints read; stains far darker
  // than any pour patch, joints two steps off the slab)
  concreteOil: mixColor(T.concrete, PALETTE.black, 0.58),
  concreteCrack: mixColor(T.concrete, PALETTE.black, 0.5),
  concreteHalo: mixColor(T.concrete, PALETTE.black, 0.26),
  concreteGrit: mixColor(PALETTE.gravelDark, PALETTE.black, 0.35),
  jointSeal: mixColor(mixColor(T.concrete, PALETTE.black, 0.24), PALETTE.mulch, 0.08),
  sunWarm: mixColor(PALETTE.white, PALETTE.sand, 0.45),
  shadeCool: mixColor(PALETTE.glass, PALETTE.white, 0.4),
  // gravel dressing — stone family warm-shifted out of the cool lilac cast
  gStone: mixColor(PALETTE.stone, PALETTE.gravel, 0.3),
  gStoneLight: mixColor(PALETTE.stoneLight, PALETTE.gravel, 0.26),
  gStoneDark: mixColor(PALETTE.stoneDark, PALETTE.gravelDark, 0.42),
  gBinder: mixColor(PALETTE.gravelDark, PALETTE.soil, 0.22), // warm dark fines
  gBinderLight: mixColor(PALETTE.gravel, PALETTE.stoneLight, 0.3), // compacted path
  // mylar foil hardware
  foilSeam: mixColor(foilTapeTone, PALETTE.metal, 0.08),
  foilCross: mixColor(foilTapeTone, PALETTE.metal, 0.16),
  foilTape: foilTapeTone,
  foilGlint: mixColor(PALETTE.white, PALETTE.glass, 0.12),
  foilPanelDim: mixColor(PALETTE.metalDark, PALETTE.metal, 0.55), // darker panels
  foilCrease: mixColor(T.mylar, PALETTE.metalDark, 0.12),
  foilScuff: mixColor(mixColor(T.mylar, PALETTE.metal, 0.35), PALETTE.black, 0.12),
  // aisle tape wear
  tapeWorn: mixColor(T.tape, PALETTE.black, 0.34),
  tapeFresh: mixColor(T.tape, PALETTE.white, 0.16),
  tapeFade: mixColor(T.tape, PALETTE.sand, 0.28), // sun-bleached worn middle
} as const;

/** Positive mod (furrow phase wraps cleanly for wobbled coordinates). */
const mod = (a: number, b: number): number => ((a % b) + b) % b;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Weighted pick of non-color variants (bed characters, cap sides…). */
function pick<A>(opts: Array<[A, number]>, r: number): A {
  let total = 0;
  for (const [, w] of opts) total += w;
  let t = r * total;
  for (const [v, w] of opts) {
    t -= w;
    if (t <= 0) return v;
  }
  return opts[opts.length - 1][0];
}

/**
 * Centered joint/seam line positions (±P/2, ±3P/2 …) snapped to the base
 * grid so flat ribbons align with a darkened base cell beneath.
 */
function linesAt(span: number, period: number, st: number): number[] {
  const out: number[] = [];
  for (let p = period / 2; p <= span / 2 - 1.5; p += period) {
    const snapped = -span / 2 + (Math.round((p + span / 2) / st) + 0.5) * st;
    out.push(snapped, -snapped);
  }
  return out;
}

/**
 * Seam lines that SUBDIVIDE the field: centered grid offsets with a
 * guaranteed open-foil margin to the rim (the raw snap let seams land 1-3
 * voxels from the plate edge, which read as a raised tray rim in plan).
 */
function fieldLines(span: number, period: number, st: number, margin: number): number[] {
  const out: number[] = [];
  for (let p = period / 2; p <= span / 2 - margin - st / 2; p += period) {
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
 * Tilled soil: furrow beds run the plate's long axis and every bed keeps its
 * crest-or-valley alternation along the FULL length — character varies by
 * crest height and tone (full raise / hummock / one dug-out bed with crumbly
 * mid-tone floors), never by presence. Wet patches are ragged 2D blotches
 * (jittered radius per angular sector + per-cell falloff) crossing
 * crest/shoulder/valley with capped darkening so no row goes near-black and
 * crest tops stay lit; sheen is warm pale-tan on already-dark cells. Stones
 * are dark and sunk flush, clustered 2-3 near the furrow walls.
 */
function soilPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV; // furrow lines run the long axis
  const span = alongX ? dV : wV; // phase axis = the short axis
  const P = 8; // bed + furrow period (0.8 m)
  // rows wander: cumulative drift so furrows never read as parallel planks
  const rowsN = Math.ceil(span / st);
  const wobble: number[] = [];
  let w = (rand() - 0.5) * 1.5;
  for (let i = 0; i < rowsN; i++) {
    wobble.push(w);
    w = clamp(w + (rand() - 0.5) * 1.1, -1.5, 1.5);
  }
  // per-bed crest character; at most ONE dug-out bed, the rest keep raised or
  // hummock crests for their whole length + a per-bed tone bias
  const bedsN = Math.ceil(span / P) + 2;
  type BedChar = 'raised' | 'low' | 'dug';
  const dugBed = rand() < 0.75 ? Math.floor(rand() * bedsN) : -1;
  const bedChar: BedChar[] = [];
  const bedTone: number[] = [];
  for (let b = 0; b < bedsN; b++) {
    bedChar.push(b === dugBed ? 'dug' : pick([['raised', 0.52], ['low', 0.48]] as Array<[BedChar, number]>, rand()));
    bedTone.push((rand() - 0.5) * 0.26);
  }
  // two wet blotches: ragged patches — radius jittered per angular sector,
  // kept off the rim so edges stay crumbly-dry
  const wet: Array<{ x: number; z: number; rS: number[] }> = [];
  for (let i = 0; i < 2; i++) {
    const r = Math.min(wV, dV) * (0.14 + rand() * 0.12);
    const rS: number[] = [];
    for (let k = 0; k < 8; k++) rS.push(r * (0.72 + rand() * 0.5));
    const m = Math.max(0.8, Math.min(wV, dV) / 2 - r * 1.25 - 0.8);
    wet.push({ x: (rand() - 0.5) * 2 * Math.min(m, wV / 2 - 2), z: (rand() - 0.5) * 2 * Math.min(m, dV / 2 - 2), rS });
  }
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const phaseC = alongX ? z : x;
      const ri = clamp(Math.round((phaseC + span / 2) / st - 0.5), 0, rowsN - 1);
      const ph = phaseC + span / 2 + wobble[ri];
      const p = mod(ph, P);
      const bed = mod(Math.floor(ph / P), bedsN);
      const crest = p >= 4 && p < 6;
      const valley = p < 2;
      const wall = !crest && !valley; // furrow wall (shoulder band)
      const dug = bedChar[bed] === 'dug';
      const bias = bedTone[bed];
      let c: number;
      if (valley)
        c = weighted(
          dug
            ? [[F.soilValley, 0.7], [mixColor(PALETTE.soilDark, PALETTE.mulch, 0.25), 0.3]] // dug floors lift off near-black
            : [[F.soilValley, 0.5], [PALETTE.soilDark, 0.28], [F.soilValleyDeep, 0.12], [mixColor(PALETTE.soilDark, PALETTE.mulch, 0.3), 0.1]],
          rand(),
        );
      else if (crest && dug)
        c = weighted([[F.soilShoulder, 0.5], [PALETTE.soil, 0.3], [F.soilCrest, 0.2]], rand()); // crumbly mid-tone floor
      else if (crest) c = weighted([[F.soilCrest, 0.45], [F.soilCrestLit, 0.3], [F.soilShoulder, 0.25]], rand());
      else c = weighted([[F.soilShoulder, 0.5], [PALETTE.soil, 0.3], [PALETTE.mulch, 0.2]], rand());
      if (bias > 0) c = mixColor(c, F.soilCrestLit, bias);
      else if (bias < 0) c = mixColor(c, PALETTE.mulch, -bias);
      // wet blotch membership: irregular patch — sector-jittered radius plus
      // per-cell probability falloff gives a ragged edge
      let inWet = 0;
      for (const wt of wet) {
        const d = Math.hypot(x - wt.x, z - wt.z);
        if (d >= 6.2) continue;
        const sk = Math.floor((mod(Math.atan2(z - wt.z, x - wt.x) + Math.PI, Math.PI * 2) / (Math.PI * 2)) * 8) % 8;
        const t = 1 - d / wt.rS[sk];
        if (t > 0 && rand() < 0.3 + 0.7 * t) inWet = Math.max(inWet, t);
      }
      // damp darkening with a CAP — no full-length row goes near-black
      if (inWet > 0) c = mixColor(c, PALETTE.soilWet, (valley ? 0.42 : wall ? 0.5 : 0.3) * inWet);
      // damp sheen: warm pale-tan on already-dark cells (never white specks)
      if (inWet > 0.3 && rand() < 0.22) c = mixColor(c, F.soilCrestLit, 0.15);
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      if (rim < 2.2) c = mixColor(c, PALETTE.mulch, 0.3); // edge crumble tint
      if (rim < 1.2) c = mixColor(c, PALETTE.gravelDark, 0.22);
      solid.push({ x, y: st * 0.42, z, s: st, color: c }); // pinned base cell
      // topography: crest presence never dies out — height and tone vary per
      // bed with rare single-cell dips; dug beds keep a crumbly flat floor
      let surfTop = topY;
      if (crest && !dug) {
        const dip = rand() < 0.12;
        const cs = bedChar[bed] === 'raised' ? (dip ? st * 0.72 : st) : dip ? st * 0.4 : st * 0.55;
        let rc = weighted(
          bedChar[bed] === 'raised'
            ? [[F.soilCrestLit, 0.35], [F.soilCrest, 0.45], [F.soilShoulder, 0.2]]
            : [[F.soilCrest, 0.5], [F.soilShoulder, 0.3], [F.soilCrestLit, 0.2]],
          rand(),
        );
        if (inWet > 0) rc = mixColor(rc, PALETTE.soilWet, 0.26 * inWet); // lit top survives the blotch
        solid.push({ x, y: topY + cs / 2, z, s: cs, color: rc });
        surfTop = topY + cs;
      } else if (crest && dug && rand() < 0.3) {
        const s = 0.35 + rand() * 0.2; // crumbly clods on the dug-out floor
        solid.push({
          x, y: topY + s / 2 - 0.06, z, s,
          color: weighted([[F.soilShoulder, 0.5], [PALETTE.soil, 0.5]], rand()),
        });
      }
      // embedded stones: dark tones, sunk flush (top ≤ surface + 0.15),
      // clustered 2-3 near the furrow walls — never bright dropped dice
      if (wall && rand() < 0.11) {
        const n = 2 + (rand() < 0.45 ? 1 : 0);
        for (let k = 0; k < n; k++) {
          const s = 0.45 + rand() * 0.3;
          solid.push({
            x: clamp(x + (rand() - 0.5) * st * 0.5, -wV / 2 + 0.4, wV / 2 - 0.4),
            y: topY + 0.15 - s / 2,
            z: clamp(z + (rand() - 0.5) * st * 0.5, -dV / 2 + 0.4, dV / 2 - 0.4),
            s,
            color: weighted([
              [PALETTE.gravelDark, 0.38],
              [mixColor(PALETTE.stoneDark, PALETTE.gravelDark, 0.4), 0.34],
              [PALETTE.mulch, 0.28],
            ], rand()),
          });
        }
      } else if (rand() < 0.045) {
        const s = 0.4 + rand() * 0.25;
        solid.push({
          x, y: topY + 0.15 - s / 2, z, s,
          color: weighted([[PALETTE.gravelDark, 0.4], [PALETTE.mulch, 0.35], [mixColor(PALETTE.stoneDark, PALETTE.gravelDark, 0.4), 0.25]], rand()),
        });
      }
      // crumbled chunks along the rim (seated, dark)
      if (rim < 2.4 && rand() < 0.14) {
        const s = 0.4 + rand() * 0.3;
        solid.push({
          x, y: surfTop + s / 2 - 0.1, z, s,
          color: weighted([[PALETTE.mulch, 0.4], [PALETTE.gravelDark, 0.35], [F.soilValleyDeep, 0.25]], rand()),
        });
      }
    }
}

/**
 * Poured concrete: a concreteLight-centred slab (oil and cracks need a pale
 * field to read against) with a warm-sun/cool-shade pour story, a faint
 * hard-edged trowel sheen band, multi-lobed oil blotches with deep cores and
 * a bright ring at the fresh edge, one tight dark drip ending in a bulged
 * pool, flush sealant ribbons in recessed trenches (never proud tubes), and
 * cracks chained along a wandering path with darker halo cells at the bends.
 */
function concretePlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const JP = 12; // control-joint rhythm ≈ 1.2 m, both axes
  const linesX = linesAt(wV, JP, st); // joints at constant x, running along Z
  const linesZ = linesAt(dV, JP, st); // joints at constant z, running along X
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  const slabTone = new Map<number, number>();
  // pour story: slabs west of center face the sun (warm tint), east sit in
  // cool shade — visible as temperature, not brightness
  const sortedX = linesX.slice().sort((a, b) => a - b);
  const boundsX = [-wV / 2, ...sortedX, wV / 2];
  const colCx = boundsX.slice(0, -1).map((b, i) => (b + boundsX[i + 1]) / 2);
  // one faint bright sheen band inside a single troweled panel column
  const bandX = colCx[Math.floor(rand() * colCx.length)] + (rand() - 0.5) * 4;
  const bandHw = 1.4 + rand() * 0.9;
  // two multi-lobed oil blotches: 3-5 overlapping discs, deep core +
  // feathered ragged edge, one bright sheen ring at the fresh lobe
  const blotches: Array<{ lobes: Array<{ x: number; z: number; r: number }>; freshR: number; fx: number; fz: number }> = [];
  for (let i = 0; i < 2; i++) {
    const bx = (rand() - 0.5) * (wV - 10);
    const bz = (rand() - 0.5) * (dV - 10);
    const nL = 3 + Math.floor(rand() * 3);
    const lobes = [{ x: bx, z: bz, r: 2.1 + rand() * 1.1 }];
    for (let l = 1; l < nL; l++)
      lobes.push({ x: bx + (rand() - 0.5) * 3.6, z: bz + (rand() - 0.5) * 3.6, r: 0.9 + rand() * 1.2 });
    blotches.push({ lobes, freshR: lobes[0].r * 0.78, fx: bx, fz: bz });
  }
  // one tight dark drip: elongated 1-voxel run ending in a bulged pool
  const dripAxis: 'x' | 'z' = rand() < 0.5 ? 'x' : 'z';
  const dripX = (rand() - 0.5) * (wV - 10);
  const dripZ = (rand() - 0.5) * (dV - 10);
  const dripLen = 3.5 + rand() * 3;
  const dripDir = rand() < 0.5 ? -1 : 1;
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const jointX = linesX.some((l) => Math.abs(x - l) < st / 2 + 0.01);
      const jointZ = linesZ.some((l) => Math.abs(z - l) < st / 2 + 0.01);
      const colIdx = sortedX.filter((l) => l <= x).length;
      // per-slab trowel tone + warm/cool sun story — slab edges are the joints
      const pi = colIdx * 7 + linesZ.filter((l) => l <= z).length * 13;
      let slab = slabTone.get(pi);
      if (slab === undefined) {
        slab = mixColor(T.concreteLight, T.concrete, 0.12 + rand() * 0.3);
        slab = mixColor(slab, colCx[Math.min(colIdx, colCx.length - 1)] < 0 ? F.sunWarm : F.shadeCool, colCx[Math.min(colIdx, colCx.length - 1)] < 0 ? 0.12 : 0.11);
        slabTone.set(pi, slab);
      }
      let c = slab;
      const r1 = rand();
      if (r1 < 0.05) c = mixColor(c, PALETTE.gravelDark, 0.24); // aggregate speck
      else if (r1 > 0.95) c = mixColor(c, PALETTE.white, 0.08); // trowel burnish
      else c = mixColor(c, T.concrete, 0.04 + rand() * 0.08);
      if (Math.abs(x - bandX) < bandHw) c = mixColor(c, PALETTE.white, 0.07); // faint sheen band
      // oil blotches: core ≥25% darker than ANY pour patch
      for (const bl of blotches) {
        let inten = 0;
        let d0 = 0;
        for (let li = 0; li < bl.lobes.length; li++) {
          const lo = bl.lobes[li];
          const d = Math.hypot(x - lo.x, z - lo.z);
          if (li === 0) d0 = d;
          inten = Math.max(inten, 1 - d / lo.r);
        }
        if (inten <= 0.08) continue;
        if (inten < 0.35 && rand() < 0.45) continue; // ragged feather edge
        // graded core (jittered per cell so the patch never flattens to a
        // rectangle); the darkest core stays ≥25% under any pour patch
        const coreMix = (inten > 0.62 ? 0.62 + 0.2 * (inten - 0.62) : 0.2 + 0.42 * inten) * (0.92 + rand() * 0.16);
        c = mixColor(c, F.concreteOil, coreMix);
        if (Math.abs(d0 - bl.freshR) < 0.8 && inten < 0.62) c = mixColor(c, PALETTE.white, 0.1); // fresh-edge ring
      }
      // drip run (1 voxel wide) + wider bulged pool at its end
      const along = dripAxis === 'x' ? (x - dripX) * dripDir : (z - dripZ) * dripDir;
      const across = dripAxis === 'x' ? Math.abs(z - dripZ) : Math.abs(x - dripX);
      if (along > -0.6 && along < dripLen && across < 0.8) c = mixColor(c, F.concreteOil, 0.65);
      if (along >= dripLen - 1 && along < dripLen + 1.2 && across < 1.5) c = mixColor(c, F.concreteOil, 0.78);
      // recessed joint trench — the darkened base cell does the work
      if (jointX || jointZ) c = mixColor(c, PALETTE.black, 0.15);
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
  // flush sealant ribbons: flat, ≤0.1 proud, ≤0.3 wide, two steps off the
  // slab — no scallop beads, no raised crosses; the z-run passes through
  // each crossing so intersections stay a single shared flush line
  const ribbon = (axis: 'x' | 'z', at: number, t0: number, t1: number): void => {
    for (let t = t0; t <= t1; t += 0.22) {
      if (axis === 'x' && linesX.some((l) => Math.abs(t - l) < 0.34)) continue;
      solid.push({ x: axis === 'x' ? t : at, y: topY + 0.1 - 0.14, z: axis === 'x' ? at : t, s: 0.28, color: F.jointSeal });
    }
  };
  for (const lz of linesZ) ribbon('x', lz, -wV / 2 + 0.3, wV / 2 - 0.3);
  for (const lx of linesX) ribbon('z', lx, -dV / 2 + 0.3, dV / 2 - 0.3);
  // bulged pool cubes at the drip end (sunk flush)
  const poolX = clamp(dripX + (dripAxis === 'x' ? dripDir * dripLen : 0), -wV / 2 + 1.6, wV / 2 - 1.6);
  const poolZ = clamp(dripZ + (dripAxis === 'z' ? dripDir * dripLen : 0), -dV / 2 + 1.6, dV / 2 - 1.6);
  solid.push({ x: poolX, y: topY + 0.08 - 0.65, z: poolZ, s: 1.3, color: mixColor(F.concreteOil, PALETTE.black, 0.2) });
  for (const e of [-1, 1]) {
    const ox = dripAxis === 'x' ? 0 : e * 0.75;
    const oz = dripAxis === 'x' ? e * 0.75 : 0;
    solid.push({ x: clamp(poolX + ox, -wV / 2 + 0.5, wV / 2 - 0.5), y: topY + 0.07 - 0.4, z: clamp(poolZ + oz, -dV / 2 + 0.5, dV / 2 - 0.5), s: 0.8, color: F.concreteOil });
  }
  // cracks: 4-6 chained dark cubes along a wandering path (step < size so
  // the chain reads unbroken), darker halo cell under each real bend, one
  // thinner branch — never isolated dot-pairs
  const nCracks = Math.max(2, Math.round((wV * dV) / 1400));
  for (let i = 0; i < nCracks; i++) {
    let cx = (rand() - 0.5) * (wV - 7);
    let cz = (rand() - 0.5) * (dV - 7);
    let heading = rand() * Math.PI * 2;
    const steps = 4 + Math.floor(rand() * 3);
    const branchAt = 1 + Math.floor(rand() * 2);
    for (let k = 0; k < steps; k++) {
      const s = 0.35 + rand() * 0.1;
      heading += (rand() - 0.5) * 1.5;
      if (rand() < 0.3) {
        // darker halo cell under each real bend (small enough to read as a
        // stain, not a blob)
        solid.push({ x: cx, y: topY + 0.06 - 0.31, z: cz, s: 0.62, color: F.concreteHalo });
        heading += (rand() - 0.5) * 1.2;
      }
      solid.push({ x: cx, y: topY + 0.12 - s / 2, z: cz, s, color: F.concreteCrack });
      if (k === branchAt) {
        let bxc = cx;
        let bzc = cz;
        let bh = heading + (rand() < 0.5 ? 1 : -1) * (0.7 + rand() * 0.5);
        for (let bk = 0; bk < 2 + Math.floor(rand() * 2); bk++) {
          const bs = 0.3 + rand() * 0.06;
          bxc += Math.cos(bh) * 0.3;
          bzc += Math.sin(bh) * 0.3;
          solid.push({ x: bxc, y: topY + 0.1 - bs / 2, z: bzc, s: bs, color: F.concreteCrack });
          bh += (rand() - 0.5) * 0.9;
        }
      }
      cx += Math.cos(heading) * 0.34;
      cz += Math.sin(heading) * 0.34;
      if (Math.abs(cx) > wV / 2 - 1.4 || Math.abs(cz) > dV / 2 - 1.4) break;
    }
  }
}

/**
 * Compacted gravel: warm-toned stone clustered 2-4 per cell with jittered
 * overlap over a dark-fines binder; EVERY base cell renders as an intra-cell
 * two-tone dither (never one flat square) with grit specks straddling cell
 * borders. A gently meandering foot path (piecewise centerline, 2-3 heading
 * changes) widens into a standing area at one end and wears into the field
 * through 1-2 transition rows of sparse half-sunk stones. Boulder clusters
 * sit low and sunk — nothing crisp ON the surface.
 */
function gravelPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV;
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  const nLong = alongX ? cols : rows;
  const longHalf = (alongX ? wV : dV) / 2;
  const shortHalf = (alongX ? dV : wV) / 2;
  const pathW = Math.min(wV, dV) * 0.13; // core path half-width
  // gentle meander: piecewise-linear centerline with 2-3 heading changes
  const nWp = 4;
  const wp: number[] = [];
  for (let i = 0; i < nWp; i++) wp.push((rand() - 0.5) * Math.max(2, shortHalf * 2 - pathW * 4 - 3));
  const meander = (t: number): number => {
    const seg = t * (nWp - 1);
    const i = Math.min(nWp - 2, Math.floor(seg));
    const f = seg - i;
    return wp[i] * (1 - f) + wp[i + 1] * f;
  };
  // the path widens toward one end into a standing area
  const widenAtStart = rand() < 0.5;
  const pathHalfW = (jl: number): number => {
    const t = widenAtStart ? 1 - jl / nLong : jl / nLong;
    const g = clamp((t - 0.62) / 0.38, 0, 1);
    return pathW * (1 + 0.45 * g * g);
  };
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const longC = alongX ? x : z;
      const cross = alongX ? z : x;
      const jl = clamp(Math.round((longC + longHalf) / st - 0.5), 0, nLong - 1);
      const dPath = Math.abs(cross - meander((jl + 0.5) / nLong));
      const wHalf = pathHalfW(jl);
      const rim = Math.min(wV / 2 - Math.abs(x), dV / 2 - Math.abs(z));
      const worn = dPath < wHalf; // compacted core
      const trans = !worn && dPath < wHalf + 2.6; // 1-2 rows of wear transition
      // stone count first so bare cells can dither instead of rendering flat
      const rS = rand();
      const n = worn
        ? rS < 0.1 ? 0 : rS < 0.5 ? 2 : rS < 0.85 ? 3 : 4
        : trans
          ? rS < 0.5 ? 0 : rS < 0.85 ? 1 : 2
          : rS < 0.16 ? 0 : rS < 0.42 ? 1 : rS < 0.74 ? 2 : rS < 0.93 ? 3 : 4;
      // binder: warm dark fines off-path, lighter compacted stone on it
      const binder = worn
        ? weighted([[F.gBinderLight, 0.5], [PALETTE.gravel, 0.3], [F.gStone, 0.2]], rand())
        : trans
          ? weighted([[PALETTE.gravelDark, 0.34], [F.gBinder, 0.4], [PALETTE.gravel, 0.26]], rand())
          : weighted([[F.gBinder, 0.46], [mixColor(F.gBinder, PALETTE.black, 0.3), 0.22], [PALETTE.gravelDark, 0.32]], rand());
      // EVERY base cell renders as an intra-cell two-tone dither — the grid
      // scaffold must never show, stones or not
      const tA = rim < 1.6 ? mixColor(binder, PALETTE.gravelDark, 0.25) : binder;
      const tB = mixColor(tA, worn ? PALETTE.stoneLight : PALETTE.black, worn ? 0.12 : 0.2);
      for (let qx = 0; qx < 2; qx++)
        for (let qz = 0; qz < 2; qz++) {
          const flip = rand() < 0.18;
          solid.push({
            x: x + (qx - 0.5) * (st / 2), y: st * 0.42, z: z + (qz - 0.5) * (st / 2), s: st / 2, // pinned base grid
            color: (qx + qz) % 2 === 0 !== flip ? tA : tB,
          });
        }
      // stone clusters: 2-4 jittered overlapping stones, seated into the binder
      for (let k = 0; k < n; k++) {
        const s = worn ? 0.5 + rand() * 0.2 : 0.5 + rand() * 0.32; // flusher on the path
        const sx = clamp(x + (rand() - 0.5) * st * 0.55, -wV / 2 + 0.2, wV / 2 - 0.2);
        const sz = clamp(z + (rand() - 0.5) * st * 0.55, -dV / 2 + 0.2, dV / 2 - 0.2);
        solid.push({
          x: sx, y: topY + s / 2 - (worn ? 0.14 : 0.08), z: sz, s,
          // worn path stones stay light and low-variance: compacted gravel
          color: worn
            ? weighted([[F.gStoneLight, 0.42], [F.gStone, 0.38], [PALETTE.gravel, 0.2]], rand())
            : weighted([[F.gStone, 0.3], [F.gStoneDark, 0.28], [PALETTE.gravel, 0.24], [F.gStoneLight, 0.18]], rand()),
        });
      }
      // transition rows: sparse half-sunk stones between path binder and
      // full-stone field — feathered but LOCALIZED wear
      if (trans && rand() < 0.24) {
        const s = 0.4 + rand() * 0.2;
        solid.push({
          x: clamp(x + (rand() - 0.5) * st * 0.6, -wV / 2 + 0.2, wV / 2 - 0.2),
          y: topY + 0.05 - s / 2,
          z: clamp(z + (rand() - 0.5) * st * 0.6, -dV / 2 + 0.2, dV / 2 - 0.2),
          s,
          color: weighted([[F.gStone, 0.4], [F.gStoneDark, 0.3], [PALETTE.gravelDark, 0.3]], rand()),
        });
      }
      // grit specks straddling cell borders — break the grid scaffold
      if (rand() < 0.16) {
        const s = 0.25 + rand() * 0.15;
        solid.push({
          x: clamp(x + (rand() < 0.5 ? -1 : 1) * (st / 2), -wV / 2 + 0.15, wV / 2 - 0.15),
          y: topY + 0.06 - s / 2,
          z: clamp(z + (rand() < 0.5 ? -1 : 1) * (st / 2), -dV / 2 + 0.15, dV / 2 - 0.15),
          s,
          color: rand() < 0.5 ? PALETTE.gravel : F.gStoneDark,
        });
      }
    }
  // boulder clusters: one low-seated group anchoring a rim corner, one FLUSH
  // group at a path bend (tops ≤ surface + 0.15, mixed tones — nothing sits
  // crisp on the surface like a dropped die)
  const bendJl = Math.floor(nLong * (0.3 + rand() * 0.4));
  const bendCl = (bendJl + 0.5) / nLong;
  const mk = (along: number, cross: number): { x: number; z: number } =>
    alongX ? { x: along, z: cross } : { x: cross, z: along };
  const s1 = rand() < 0.5 ? -1 : 1;
  const s2 = rand() < 0.5 ? -1 : 1;
  const clusters: Array<{ at: { x: number; z: number }; flush: boolean }> = [
    { at: mk(s1 * (longHalf - 3.2), s2 * (shortHalf - 3.4)), flush: false },
    { at: mk(-longHalf + (bendJl + 0.5) * st, meander(bendCl)), flush: true },
  ];
  for (const cl of clusters) {
    const nB = 2 + Math.floor(rand() * 2);
    let bx = cl.at.x;
    let bz = cl.at.z;
    for (let i = 0; i < nB; i++) {
      const s = cl.flush ? 0.85 + rand() * 0.35 : 1.05 + rand() * 0.5;
      const cB = weighted([[F.gStone, 0.34], [F.gStoneDark, 0.28], [PALETTE.stone, 0.22], [PALETTE.gravelDark, 0.16]], rand());
      const topProud = cl.flush ? 0.15 : s * 0.36;
      solid.push({ x: bx, y: topY + topProud - s / 2, z: bz, s, color: cB });
      if (!cl.flush) {
        // cap lump for an irregular, non-dice silhouette
        const capS = s * (0.45 + rand() * 0.15);
        solid.push({
          x: bx + (rand() - 0.5) * s * 0.35,
          y: topY + topProud + capS / 2 - 0.08,
          z: bz + (rand() - 0.5) * s * 0.35,
          s: capS,
          color: mixColor(cB, F.gStoneLight, 0.35),
        });
      }
      if (i + 1 < nB) {
        bx = clamp(bx + (rand() - 0.5) * 2, -longHalf + 1.4, longHalf - 1.4);
        bz = clamp(bz + (rand() - 0.5) * 2, -shortHalf + 1.4, shortHalf - 1.4);
      }
    }
  }
}

/**
 * Reflective mylar floor: near-white foil laid in taped panel rows — seams
 * SUBDIVIDE the field with open foil to the rim (never a tray-edge
 * rectangle). Seams are BRIGHT flat silver-tape ribbons (lighter than the
 * field, cross seams a step darker); panels carry ±8-10% tone steps crossed
 * by broad sheen bands and one hard-edged specular streak; glint flecks
 * cluster at seam intersections and the scuffed corner; one corner peels in
 * grounded steps.
 */
function mylarPlate({ rand, solid, wV, dV, st, topY }: PlateCtx): void {
  const alongX = wV >= dV; // roll seams run the long axis
  const sSpan = alongX ? dV : wV;
  const lSpan = alongX ? wV : dV;
  const seamLines = fieldLines(sSpan, sSpan >= 26 ? 12 : 8, st, 3); // roll seams
  const crossLines = fieldLines(lSpan, Math.max(8, Math.round(lSpan / 3)), st, 3); // panel ends
  // broad soft sheen bands + one hard-edged specular streak, running the
  // long axis with a slight skew so they read diagonal across the panels
  const bands: Array<{ c0: number; slope: number; hw: number; str: number }> = [];
  const nBands = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < nBands; i++)
    bands.push({ c0: (rand() - 0.5) * (sSpan - 6), slope: (rand() - 0.5) * 0.3, hw: 2 + rand() * 1.4, str: 0.05 + rand() * 0.03 });
  const streak = { c0: (rand() - 0.5) * (sSpan - 8), slope: (rand() - 0.5) * 0.24, hw: 1.1 + rand() * 0.4 };
  const cols = Math.ceil(wV / st);
  const rows = Math.ceil(dV / st);
  const panelTone = new Map<number, number>();
  for (let ix = 0; ix < cols; ix++)
    for (let iz = 0; iz < rows; iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      const sC = alongX ? z : x;
      const lC = alongX ? x : z;
      // per-panel tone step ±8-10% luminance — panel edges are the seams
      const pi = seamLines.filter((l) => l <= sC).length * 7 + crossLines.filter((l) => l <= lC).length * 13;
      let panel = panelTone.get(pi);
      if (panel === undefined) {
        // field sits a step below the seams so the silver tape reads LIGHTER
        panel = mixColor(T.mylar, PALETTE.white, rand() * 0.04);
        if (rand() < 0.55) panel = mixColor(panel, F.foilPanelDim, 0.12 + rand() * 0.12);
        else if (rand() < 0.3) panel = mixColor(panel, PALETTE.white, 0.05);
        panelTone.set(pi, panel);
      }
      let c = panel;
      for (const b of bands) {
        const ds = Math.abs(sC - (b.c0 + b.slope * lC));
        if (ds < b.hw) c = mixColor(c, PALETTE.white, b.str * (0.55 + 0.45 * (1 - ds / b.hw)));
      }
      if (Math.abs(sC - (streak.c0 + streak.slope * lC)) < streak.hw) c = mixColor(c, PALETTE.white, 0.13);
      solid.push({ x, y: st * 0.42, z, s: st, color: c }); // pinned base cell
    }
  // bright silver-tape seams: flat ribbons ≤0.1 proud, ≤0.4 wide, LIGHTER
  // than the field; cross seams a step darker; the roll seam passes through
  // each crossing so junctions stay a single shared line — no tray grid
  const bead = (bx: number, bz: number, color: number): void => {
    solid.push({ x: bx, y: topY + 0.09 - 0.19, z: bz, s: 0.38, color });
  };
  for (const l of seamLines)
    for (let t = -lSpan / 2 + 0.25; t <= lSpan / 2 - 0.25; t += 0.3)
      if (alongX) bead(t, l, F.foilSeam);
      else bead(l, t, F.foilSeam);
  for (const l of crossLines)
    for (let t = -sSpan / 2 + 0.25; t <= sSpan / 2 - 0.25; t += 0.3) {
      if (seamLines.some((sl) => Math.abs(t - sl) < 0.42)) continue; // roll seam owns the junction
      if (alongX) bead(l, t, F.foilCross);
      else bead(t, l, F.foilCross);
    }
  // sparse crease ridges: low flat lines running partway down the field
  const nCrease = 3 + Math.floor(rand() * 2);
  for (let i = 0; i < nCrease; i++) {
    let lp = (rand() - 0.5) * (lSpan - 6);
    const cc = (rand() - 0.5) * (sSpan - 4);
    const steps = 5 + Math.floor(rand() * 6);
    for (let k = 0; k < steps; k++) {
      const px = alongX ? lp : cc;
      const pz = alongX ? cc : lp;
      solid.push({ x: px, y: topY + 0.08 - 0.21, z: pz, s: 0.42, color: F.foilCrease });
      lp += 0.34 + (rand() - 0.5) * 0.08;
      if (Math.abs(lp) > lSpan / 2 - 1) break;
    }
  }
  // bright glint flecks CLUSTERED at seam × cross intersections (+ the
  // scuffed corner) — no stray mid-field dots
  const nFleck = 8 + Math.floor(rand() * 3);
  for (let i = 0; i < nFleck; i++) {
    const sl = seamLines[Math.floor(rand() * seamLines.length)];
    const cl = crossLines[Math.floor(rand() * crossLines.length)];
    const s = 0.45 + rand() * 0.2;
    const gx = (alongX ? cl : sl) + (rand() - 0.5) * 0.9;
    const gz = (alongX ? sl : cl) + (rand() - 0.5) * 0.9;
    solid.push({ x: gx, y: topY + 0.03 + s / 2, z: gz, s, color: rand() < 0.7 ? F.foilGlint : PALETTE.white });
  }
  // mid-field tape patches: torn flat plates sunk flush into the foil
  const nPatch = 2 + Math.floor(rand() * 2);
  for (let i = 0; i < nPatch; i++) {
    const px = (rand() - 0.5) * (wV - 8);
    const pz = (rand() - 0.5) * (dV - 8);
    const ps = 1.1 + rand() * 0.3;
    solid.push({ x: px, y: topY + 0.1 - ps / 2, z: pz, s: ps, color: F.foilTape });
    const ts = ps * (0.5 + rand() * 0.15);
    solid.push({
      x: px + ps * 0.5, y: topY + 0.08 - ts / 2, z: pz + ts * 0.3, s: ts,
      color: mixColor(F.foilTape, T.mylar, 0.25), // torn back corner
    });
  }
  // one scuffed, corner-lifted area: dull scuff tint + a grounded peel stack
  const pcx = (rand() < 0.5 ? -1 : 1) * (wV / 2 - 2.6);
  const pcz = (rand() < 0.5 ? -1 : 1) * (dV / 2 - 2.6);
  for (let i = 0; i < 3; i++) {
    const s = 1.2 + rand() * 0.5;
    solid.push({
      x: pcx + (rand() - 0.5) * 2, y: topY + 0.1 - s / 2, z: pcz + (rand() - 0.5) * 2, s,
      color: F.foilScuff, // buried in the plate — only the dull top face shows
    });
  }
  const dx = -Math.sign(pcx); // peel curls inward, each step seated on the last
  const dz = -Math.sign(pcz);
  solid.push({ x: pcx + dx * 0.4, y: topY + 0.16 - 0.65, z: pcz + dz * 0.4, s: 1.3, color: F.foilScuff });
  solid.push({ x: pcx + dx * 0.9, y: topY + 0.58, z: pcz + dz * 0.9, s: 0.9, color: mixColor(F.foilTape, PALETTE.white, 0.25) });
  solid.push({ x: pcx + dx * 1.3, y: topY + 0.86, z: pcz + dz * 1.3, s: 0.6, color: F.foilGlint });
  // scuff-corner glints
  for (let i = 0; i < 2 + Math.floor(rand() * 2); i++) {
    const s = 0.35 + rand() * 0.2;
    solid.push({
      x: clamp(pcx + (rand() - 0.5) * 3, -wV / 2 + 0.5, wV / 2 - 0.5),
      y: topY + 0.05 + s / 2,
      z: clamp(pcz + (rand() - 0.5) * 3, -dV / 2 + 0.5, dV / 2 - 0.5),
      s,
      color: F.foilGlint,
    });
  }
}

// ---------------------------------------------------------------------------
// Diorama floor plate — soil / concrete / gravel / mylar styles
// ---------------------------------------------------------------------------

export type FloorStyle = 'soil' | 'concrete' | 'gravel' | 'mylar';

export function makeFloorPlate(
  { wM, dM, style, dim = 0 }: { wM: number; dM: number; style: FloorStyle; dim?: number },
): THREE.Object3D {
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
  // W2: optional ambient dim — baked INTO the plate tones (plates-on-plates
  // read as stains; the tone itself must carry the shadow, W2-CRIT-R5)
  if (dim > 0)
    for (const v of solid) v.color = mixColor(v.color, PALETTE.black, Math.min(0.5, dim));
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Floor tape lines — dashed aisle markings (A9e)
// ---------------------------------------------------------------------------

/**
 * Dashed aisle tape staged as a REAL aisle layout (plan): a main E-W aisle
 * with a faded worn middle, a T-stem dropping south to a shared junction
 * patch, and a corner turn in the SW whose two runs share one solid corner
 * patch. Every dash is a FLAT strip (~0.24 tall) grounded at y = 0; junction
 * patches are solid, flush grids at the same height so crossings never read
 * as blobs of overlapping dashes. Wear chips are always parented to a dash
 * (within half a dash-length, on the run's wear side) — no unparented dots.
 */
export function makeTapeLines({ wM, dM }: { wM: number; dM: number }): THREE.Object3D {
  const rand = rng(7105);
  const solid: Voxel[] = [];
  const H = 0.24; // tape thickness — dashes and patches share one flush height
  /** Flat strip across an interval [i0, i1] (two overlapping rows wide). */
  const stripI = (axis: 'x' | 'z', at: number, i0: number, i1: number, w: number, color: number): void => {
    const len = i1 - i0;
    if (len < 0.3) return;
    const off = clamp((w - H) / 2, 0, H * 0.47); // rows overlap → no center gap
    const n = Math.max(1, Math.ceil(len / (H * 0.8))); // step < size ⇒ unbroken
    for (let i = 0; i < n; i++) {
      const t = i0 + (i + 0.5) * (len / n);
      for (const e of [-1, 1])
        solid.push({ x: axis === 'x' ? t : at + e * off, y: H / 2, z: axis === 'x' ? at + e * off : t, s: H, color });
    }
  };
  /** Solid flush junction/corner patch — one shared piece, never an overlap blob. */
  const patch = (cx: number, cz: number, size: number): void => {
    const n = Math.ceil(size / H);
    const step = size / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++)
        solid.push({
          x: cx - size / 2 + (i + 0.5) * step,
          y: H / 2,
          z: cz - size / 2 + (j + 0.5) * step,
          s: H,
          color: rand() < 0.18 ? F.tapeWorn : T.tape,
        });
  };
  type Seg = Array<[number, number]>; // forbidden intervals along the run axis
  /** Cut [i0, i1] into the pieces outside every forbidden interval. */
  const clip = (i0: number, i1: number, forb: Seg): Seg => {
    let out: Seg = [[i0, i1]];
    for (const [f0, f1] of forb) {
      const next: Seg = [];
      for (const [a0, a1] of out) {
        if (f1 <= a0 || f0 >= a1) {
          next.push([a0, a1]);
          continue;
        }
        if (f0 > a0) next.push([a0, Math.min(f0, a1)]);
        if (f1 < a1) next.push([Math.max(f1, a0), a1]);
      }
      out = next;
    }
    return out;
  };
  /** A dashed run along `axis` at cross-position `at`, worn chips parented. */
  const run = (
    axis: 'x' | 'z',
    at: number,
    from: number,
    to: number,
    forb: Seg,
    wearSide: number,
    worn?: { from: number; to: number },
  ): void => {
    let t = from + 1.0;
    while (t < to - 0.6) {
      const len = 1.4 + rand() * 0.4;
      const dashMid = t + len / 2;
      if (dashMid >= to - 0.3) break;
      const r = rand();
      const wf = worn?.from;
      const wt2 = worn?.to;
      const inWorn = wf !== undefined && wt2 !== undefined && dashMid > wf && dashMid < wt2;
      if (inWorn && rand() < 0.2) {
        t += 2.2; // a missing dash in the worn middle
        continue;
      }
      const tone = inWorn
        ? weighted([[F.tapeWorn, 0.42], [F.tapeFade, 0.34], [mixColor(T.tape, PALETTE.black, 0.2), 0.24]], rand())
        : r < 0.14
          ? F.tapeWorn
          : r < 0.3
            ? mixColor(T.tape, PALETTE.black, 0.12)
            : r > 0.88
              ? F.tapeFresh
              : T.tape;
      const w = H * 1.9;
      const drift = (rand() - 0.5) * 0.14; // worn tape never lies perfectly straight
      for (const [a0, a1] of clip(t, t + len, forb)) stripI(axis, at + drift, a0, a1, w, tone);
      // inline cap: narrower same-height continuation past one end
      if (r < 0.28) {
        const e = rand() < 0.5 ? -1 : 1;
        const cl = 0.28 + rand() * 0.16;
        const c0 = e < 0 ? t - cl : t + len;
        for (const [a0, a1] of clip(c0, c0 + cl, forb))
          stripI(axis, at + drift, a0, a1, w * 0.66, mixColor(tone, PALETTE.black, 0.08));
      }
      // wear chip: parented to this dash (within half a dash-length, wear side)
      if ((inWorn || r < 0.3) && rand() < 0.55) {
        const fs = 0.25 + rand() * 0.1;
        const off = (rand() - 0.5) * len * 0.9;
        const side = wearSide * (w / 2 + 0.24 + rand() * 0.22);
        solid.push({
          x: axis === 'x' ? dashMid + off : at + drift + side,
          y: fs / 2,
          z: axis === 'x' ? at + drift + side : dashMid + off,
          s: fs,
          color: mixColor(T.tape, PALETTE.black, 0.3 + rand() * 0.15),
        });
      }
      t += 2.2;
    }
  };
  // aisle layout on the 4×3 m plate (x ∈ ±20, z ∈ ±15 voxels)
  const corner = { x: -wM * 5 + 6, z: -dM * 5 + 7 }; // SW corner turn
  const junc = { x: wM * 5 * 0.45, z: dM * 5 * 0.27 }; // T-junction on the main aisle
  patch(corner.x, corner.z, 1.5);
  patch(junc.x, junc.z, 1.3);
  const forbX: Seg = [
    [corner.x - 1.05, corner.x + 1.05],
    [junc.x - 0.95, junc.x + 0.95],
  ];
  const forbZ: Seg = [
    [corner.z - 1.05, corner.z + 1.05],
    [junc.z - 0.95, junc.z + 0.95],
  ];
  // main aisle (E-W) with a faded worn middle — the T patch lives on it
  run('x', junc.z, -wM * 5 + 4.5, wM * 5 - 4.5, forbX, 1, { from: -3, to: 5 });
  // T-stem dropping south from the junction
  run('z', junc.x, -dM * 5 + 2.5, junc.z - 0.8, forbZ, -1);
  // corner turn: east arm + north arm share the solid corner patch
  run('x', corner.z, corner.x + 1.0, -4.5, forbX, -1);
  run('z', corner.x, corner.z + 1.0, -0.5, forbZ, 1);
  return solidMesh(solid);
}
