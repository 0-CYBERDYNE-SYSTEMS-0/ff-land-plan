/**
 * Vessel equipment — fish tanks, swirl separator, dosing barrels, water
 * silo, CO2 cylinder. (Split from the former monolithic interior.ts — see
 * interior/index.ts for the shared construction language: 1 voxel = 10 cm,
 * ground plane y = 0, seeded rng only, PALETTE-derived tones, fresh meshes.)
 *
 * Craft language for this file: wide vessels use crisply rasterized octagon
 * walls (kit.cylShell's oversized cubes overlap into mottled mush on anything
 * wider than ~2 voxels — the pre-overhaul fish tank read as a blue block);
 * slim vessels keep kit.cylShell's stacked-voxel shell. Material truth comes
 * from vertical stave shading (sun side bright / lee side dark), rolled rims,
 * proud flange rings, an inset water slab with depth + ripple dither, and
 * grounded plumbing that terminates in glow LEDs (unlit vertex colors).
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C } from '../../structures/shared';
import { T, cylShell, solidMesh, glowMesh } from '../kit';

// --- vessel family tones (PALETTE-derived, deterministic) -------------------
const TANK = T.tankBlue;
const TANK_DK = T.tankBlueDark;
const TANK_LT = mixColor(T.tankBlue, PALETTE.waterLight, 0.38);
const STEEL = PALETTE.metal;
const STEEL_DK = PALETTE.ironDark;
const PIPE = T.pipeBlack;
const HOSE = mixColor(PALETTE.metalDark, PALETTE.iron, 0.5); // two steps off void black
const BRASS = PALETTE.copper;
const WHEEL_RED = mixColor(PALETTE.chickenRed, PALETTE.flowerRed, 0.5);
const GALV = T.galvDark;

const OCT_FLAT = Math.cos(Math.PI / 8); // cardinal apothem / circumradius

/** Cell-centre membership in a regular octagon (flats to the cardinals). */
function inOct(ix: number, iz: number, R: number): boolean {
  const f = R * OCT_FLAT;
  return Math.abs(ix) <= f && Math.abs(iz) <= f
    && Math.abs(ix + iz) <= f * Math.SQRT2 && Math.abs(ix - iz) <= f * Math.SQRT2;
}

/**
 * Crisp stacked-voxel octagon wall: 1×1 cells rasterized between the outer
 * octagon (circumradius R) and one ~1 cell in — a watertight ring at any
 * radius, with the same ~8-sided chunky silhouette as kit.cylShell.
 */
function octWall(
  out: Voxel[], cx: number, cz: number,
  y0: number, y1: number, R: number,
  tone: (y: number, a: number) => number,
  step = 1,
): void {
  const lim = Math.ceil(R * OCT_FLAT) + 1;
  const inner = Math.max(0.7, R - 1.05);
  for (let y = y0; y <= y1 + 0.001; y += step)
    for (let ix = -lim; ix <= lim; ix++)
      for (let iz = -lim; iz <= lim; iz++)
        if (inOct(ix, iz, R) && !inOct(ix, iz, inner))
          out.push({ x: cx + ix, y, z: cz + iz, s: 1, color: tone(y, Math.atan2(iz, ix)) });
}

/** Filled crisp disc of 1×1 cells (water slabs, base plates, lids). */
function discFill(
  out: Voxel[], cx: number, cz: number, y: number,
  R: number, s: number, tone: (dx: number, dz: number) => number,
): void {
  const lim = Math.ceil(R) + 1;
  for (let ix = -lim; ix <= lim; ix++)
    for (let iz = -lim; iz <= lim; iz++)
      if (ix * ix + iz * iz <= R * R)
        out.push({ x: cx + ix, y, z: cz + iz, s, color: tone(ix, iz) });
}

/** Filled octagon of 1×1 cells (drum caps, tank lids). */
function octFill(
  out: Voxel[], cx: number, cz: number, y: number,
  R: number, s: number, tone: (dx: number, dz: number) => number,
): void {
  const lim = Math.ceil(R * OCT_FLAT) + 1;
  for (let ix = -lim; ix <= lim; ix++)
    for (let iz = -lim; iz <= lim; iz++)
      if (inOct(ix, iz, R))
        out.push({ x: cx + ix, y, z: cz + iz, s, color: tone(ix, iz) });
}

/** Slim straight pipe run between two points (count computed, never walked).
 *  Cubes overlap slightly (step ≤ 0.85·s) so runs read as solid tube, not beads. */
function pipeRun(
  out: Voxel[],
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  s: number, color: number,
): void {
  const len = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  const step = Math.max(0.4, s * 0.85);
  const n = Math.max(1, Math.ceil(len / step));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z: z0 + (z1 - z0) * t, s, color });
  }
}

/** Small red gate-valve handwheel on a stem (reads in the +x/+z camera arc). */
function valveWheel(out: Voxel[], x: number, y: number, z: number, scale = 1): void {
  out.push({ x, y, z, s: 0.55 * scale, color: STEEL_DK });
  const r = 0.6 * scale;
  out.push({ x, y: y + r, z, s: 0.42 * scale, color: WHEEL_RED });
  out.push({ x, y: y - r, z, s: 0.42 * scale, color: WHEEL_RED });
  out.push({ x, y, z: z + r, s: 0.42 * scale, color: WHEEL_RED });
  out.push({ x, y, z: z - r, s: 0.42 * scale, color: WHEEL_RED });
}

const near = (v: number, t: number) => Math.abs(v - t) < 0.55;

/** Snap an angle to its octagon facet centre — one cast tone per side. */
function facet(a: number): number {
  return Math.round(a / (Math.PI / 4)) * (Math.PI / 4);
}

/** Solid body + any unlit glow LEDs, as one fresh group. */
function vessel(solid: Voxel[], glow: Voxel[]): THREE.Object3D {
  return glow.length ? group([solidMesh(solid), glowMesh(glow)]) : solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Round fish tank — royal blue, inset water, standpipe vortex, pump loop (A12)
// ---------------------------------------------------------------------------

export function makeFishTank({ diaM = 1.2 }: { diaM?: number } = {}): THREE.Object3D {
  const rand = rng(6501);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const r = Math.max(5, Math.round(diaM * 5)); // 6 for the 1.2 m runtime call
  const H = Math.max(8, Math.round(r * 1.5)); // 0.9 m wall for the runtime tank
  const wl = H - 2; // outside waterline band row
  const wr = r - 1.7; // water slab radius (inset inside the rolled rim)
  const px = r + 3.4; // pump-box column

  // foot ring: dark chime course grounding the barrel into the floor
  octWall(solid, 0, 0, 0.05, 0.95, r + 0.55, () => mixColor(TANK_DK, PALETTE.black, 0.3));
  // wall: vertical stave shading (sun bright / lee dark) + waterline band +
  // dithered weathering so the curve reads instead of a flat block face
  octWall(solid, 0, 0, 1.0, H - 1.0, r, (y, a) => {
    const c = Math.cos(a);
    let col = c > 0.45 ? TANK_LT : c < -0.55 ? TANK_DK : TANK;
    if (y < 2.2) col = mixColor(col, PALETTE.black, 0.16); // fades into the foot ring
    if (y > H - 1.9) col = mixColor(col, PALETTE.black, 0.22); // shade under the rim
    if (Math.abs(y - wl) < 0.6) col = mixColor(col, PALETTE.waterLight, 0.5); // waterline
    return rand() < 0.12 ? mixColor(col, PALETTE.black, 0.14) : col;
  });
  // rolled rim: light outer roll + darker inner lip (gutter read from above)
  octWall(solid, 0, 0, H, H, r + 0.55, (_y, a) =>
    Math.cos(a) > 0.3 ? mixColor(TANK, PALETTE.white, 0.3) : TANK_DK);
  octWall(solid, 0, 0, H - 0.35, H - 0.35, r - 0.9, () => mixColor(TANK_DK, PALETTE.black, 0.25));
  // inset water slab: edge-shallow, deep centre, deterministic ripple flecks
  discFill(solid, 0, 0, H - 0.65, wr, 1.4, (dx, dz) => {
    const d = Math.hypot(dx, dz);
    let col = d > wr - 1.6 ? T.waterEdge : d < wr * 0.45 ? PALETTE.waterDeep : PALETTE.water;
    return rand() < 0.16 ? mixColor(col, PALETTE.waterLight, 0.45) : col;
  });
  // drain vortex: darker spiral arc pulling into the standpipe
  for (let k = 0; k < 7; k++) {
    const a = -0.5 + k * 0.55;
    const vr = 2.1 - k * 0.12;
    solid.push({
      x: Math.cos(a) * vr, y: H - 0.05, z: Math.sin(a) * vr, s: 0.8,
      color: mixColor(PALETTE.waterDeep, PALETTE.black, 0.25),
    });
  }
  // fish-food sprinkle on the surface
  for (let k = 0; k < 5; k++)
    solid.push({
      x: (rand() - 0.5) * wr * 1.2, y: H - 0.4, z: (rand() - 0.5) * wr * 1.2,
      s: 0.4, color: PALETTE.straw,
    });
  // central standpipe: drain collar, column, capped tee above the rim
  discFill(solid, 0, 0, H - 0.4, 1.1, 1.0, () => STEEL_DK);
  pipeRun(solid, 0, H - 0.4, 0, 0, H + 2.2, 0, 0.95, PALETTE.metalDark);
  solid.push({ x: 0, y: H + 2.5, z: 0, s: 1.15, color: STEEL });
  solid.push({ x: 0, y: H + 2.15, z: 0.75, s: 0.5, color: PIPE });
  // outlet: stub through the wall, red gate valve, elbow down to the pump
  pipeRun(solid, r - 1.0, 2.2, 0, r + 1.9, 2.2, 0, 0.85, PIPE);
  valveWheel(solid, r + 2.6, 2.6, 0);
  pipeRun(solid, r + 1.9, 2.2, 0, px, 2.2, 0, 0.85, PIPE);
  pipeRun(solid, px, 2.2, 0, px, 1.4, 0, 0.85, PIPE);
  // pump box: charcoal, dark lid row, intake grille, green run LED
  for (let bx = px - 0.4; bx <= px + 2.6; bx += 1)
    for (let by = 0.5; by <= 2.5; by += 1)
      for (let bz = -1.5; bz <= 1.5; bz += 1)
        solid.push({
          x: bx, y: by, z: bz, s: 1.0,
          color: by > 2.1 ? mixColor(PALETTE.charcoal, PALETTE.black, 0.22) : PALETTE.charcoal,
        });
  for (const gz of [-0.7, 0.7])
    pipeRun(solid, px + 3.05, 0.9, gz, px + 3.05, 2.1, gz, 0.4, PALETTE.black);
  glow.push({ x: px + 1.2, y: 2.55, z: 2.08, s: 0.52, color: T.ledGreen });
  glow.push({ x: px + 1.2, y: 2.55, z: 2.08, s: 0.26, color: mixColor(T.ledGreen, PALETTE.white, 0.7) });
  // return loop arcs over the rim and discharges above the waterline
  pipeRun(solid, px + 1.2, 3.0, 0, px + 1.2, H + 2.6, 0, 0.7, PIPE);
  pipeRun(solid, px + 1.2, H + 2.6, 0, 1.6, H + 2.6, 0, 0.7, PIPE);
  pipeRun(solid, 1.6, H + 2.6, 0, 1.6, H + 1.2, 0, 0.7, PIPE);
  solid.push({ x: 1.6, y: H + 0.95, z: 0, s: 0.9, color: PIPE });
  // water stain: contiguous damp ring hugging the foot (+x half, drain side)
  // plus a wet trail out to the pump — overlapping cells, not scattered rocks
  for (let a = -1.4; a <= 1.4; a += 0.14) {
    const rr = r + 0.8;
    solid.push({
      x: Math.cos(a) * rr, y: 0.03, z: Math.sin(a) * rr, s: 1.0,
      color: mixColor(T.concrete, PALETTE.black, 0.4 + rand() * 0.18),
    });
  }
  for (let sx = r + 1.4; sx <= px + 2.0; sx += 0.8)
    solid.push({ x: sx, y: 0.03, z: (rand() - 0.5) * 1.2, s: 0.85, color: mixColor(T.concrete, PALETTE.black, 0.5) });

  return vessel(solid, glow);
}

// ---------------------------------------------------------------------------
// Swirl separator — cone-bottom filter: legs, sight glass, inlet elbow (A12)
// ---------------------------------------------------------------------------

export function makeSwirlFilter(): THREE.Object3D {
  const rand = rng(6602);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const RB = 3.0; // body radius
  const BODY0 = 4.6;
  const BODY1 = 11.6;
  const TIP = 2.6; // cone tip height — drains via a pipe into the offset bucket
  // frame steel one value lighter than ironDark — the inlet stand must read
  // as built structure, not the darkest mass in the piece
  const POST = mixColor(PALETTE.ironDark, PALETTE.metal, 0.45);
  const WIRE = mixColor(PALETTE.metal, PALETTE.ironDark, 0.35); // bucket bail wire

  // three chunky splayed legs (flange-tone steel, not dark sticks) with pads
  for (const la of [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 + 4.189]) {
    pipeRun(solid, Math.cos(la) * 2.5, 3.4, Math.sin(la) * 2.5, Math.cos(la) * 3.9, 0.5, Math.sin(la) * 3.9, 1.0, GALV);
    solid.push({ x: Math.cos(la) * 3.9, y: 0.35, z: Math.sin(la) * 3.9, s: 1.0, color: PALETTE.black });
  }
  // cone: rings tightening toward the drain, shaded mid-cone so the skirt
  // stays mid-tone and reads discharging into the pipe, not merging into a clump
  for (let y = TIP; y <= BODY0 + 0.001; y += 0.78) {
    const t = (y - TIP) / (BODY0 - TIP);
    octWall(solid, 0, 0, y, y, 0.85 + t * (RB - 0.85), (_y, a) => {
      const c = Math.cos(a);
      const col = c > 0.45 ? TANK_LT : c < -0.55 ? TANK_DK : TANK;
      return rand() < 0.1 ? mixColor(col, PALETTE.black, 0.15)
        : mixColor(col, PALETTE.black, 0.2 * Math.sin(t * Math.PI));
    });
  }
  // body: stave shading + proud steel clamp flanges at the joints
  octWall(solid, 0, 0, BODY0, BODY1, RB, (_y, a) => {
    const c = Math.cos(a);
    const col = c > 0.45 ? TANK_LT : c < -0.55 ? TANK_DK : TANK;
    return rand() < 0.1 ? mixColor(col, PALETTE.black, 0.13) : col;
  });
  for (const fy of [BODY0 + 0.3, 7.9, BODY1 - 0.4])
    octWall(solid, 0, 0, fy, fy, RB + 0.28, (_y, a) =>
      Math.cos(facet(a)) > 0.2 ? mixColor(GALV, PALETTE.white, 0.15) : STEEL_DK);
  // lid: rolled rim cast per facet (sun facets warm-cast, one glint cell at
  // the sun tangent — per-cell tone read as castellation teeth), then a top
  // plate of three clearly separated rings — dark outer seam, mid band with
  // its own sun-tangent glint, pale inspection cap — never a flat navy field
  octWall(solid, 0, 0, BODY1 + 0.4, BODY1 + 0.4, RB + 0.45, (_y, a) => {
    const fa = facet(a);
    if (Math.abs(a - fa) < 0.2 && Math.cos(fa) > 0.9)
      return mixColor(mixColor(TANK, PALETTE.white, 0.55), PALETTE.straw, 0.3);
    if (Math.cos(fa) > 0.3)
      return mixColor(mixColor(TANK, PALETTE.white, 0.26), PALETTE.straw, 0.18);
    return TANK_DK;
  });
  octFill(solid, 0, 0, BODY1 + 0.15, RB - 0.3, 1.0, (dx, dz) => {
    const d = Math.hypot(dx, dz);
    let base: number;
    if (d > 1.55) base = mixColor(TANK_DK, PALETTE.black, 0.3); // outer seam
    else if (d > 0.75) base = mixColor(TANK, PALETTE.white, 0.14); // mid band
    else base = mixColor(TANK_LT, PALETTE.white, 0.22); // pale cap
    if (d > 0.75 && d <= 1.55 && dx / (d + 0.001) > 0.85)
      base = mixColor(mixColor(TANK, PALETTE.white, 0.5), PALETTE.straw, 0.28); // sun glint
    return rand() < 0.14 ? mixColor(base, PALETTE.black, 0.14) : base;
  });
  // inspection hatch sits on the LEE side of the lid so it never shades the
  // sun-tangent glint cell on the +x mid ring; lifting pin rides proud of the
  // hatch top (a flush pin top-faces coplanar with the hatch and shimmers)
  solid.push({ x: -0.9, y: BODY1 + 1.0, z: 0.9, s: 1.3, color: mixColor(TANK, PALETTE.white, 0.18) });
  solid.push({ x: -0.9, y: BODY1 + 1.8, z: 0.9, s: 0.4, color: STEEL_DK });
  pipeRun(solid, -1.7, BODY1 + 0.3, -1.7, -1.7, BODY1 + 1.6, -1.7, 0.55, STEEL);
  solid.push({ x: -1.7, y: BODY1 + 1.85, z: -1.7, s: 0.9, color: PALETTE.metalDark });
  // sight glass on the sun face: dark sludge below, clearer effluent above
  for (let y = 5.4; y <= 10.6; y += 0.85)
    solid.push({
      x: RB + 0.85, y, z: 0, s: 0.85,
      color: y < 7.4 ? mixColor(PALETTE.glassDim, PALETTE.soilDark, 0.45) : PALETTE.glass,
    });
  pipeRun(solid, RB + 0.85, 10.7, 0, RB + 0.4, 10.9, 0, 0.4, STEEL_DK);
  pipeRun(solid, RB + 0.85, 5.3, 0, RB + 0.4, 5.0, 0, 0.4, STEEL_DK);
  for (const cy of [6.2, 9.8])
    solid.push({ x: RB + 0.35, y: cy, z: 0, s: 0.7, color: STEEL_DK });
  // tangential inlet: valve + elbow angling over the rim into the wall
  pipeRun(solid, -7.4, 10.4, 1.2, -3.6, 10.4, 1.2, 0.8, PIPE);
  pipeRun(solid, -3.6, 10.4, 1.2, -3.15, 9.6, 0.7, 0.8, PIPE);
  valveWheel(solid, -5.6, 10.9, 1.2);
  // inlet stand: posts thickened to 0.7 in the lighter steel, each with one
  // diagonal ground brace onto its own pad (splayed stance reads as a
  // built scaffold, not two sticks holding a pipe)
  for (const [px, bx] of [
    [-6.9, -8.45], // far post braces outboard
    [-4.2, -2.85], // near post braces back toward the tank foot
  ] as Array<[number, number]>) {
    pipeRun(solid, px, 10.1, 1.2, px, 0.5, 1.2, 0.7, POST);
    pipeRun(solid, px, 5.6, 1.2, bx, 0.75, 1.2, 0.5, POST);
    solid.push({ x: bx, y: 0.3, z: 1.2, s: 0.9, color: mixColor(POST, PALETTE.black, 0.3) });
    solid.push({ x: px, y: 0.3, z: 1.2, s: 1.0, color: mixColor(POST, PALETTE.black, 0.35) });
  }
  // amber work lamp hung off the near post's camera-facing flank: the bulb
  // rides BELOW and IN FRONT of the hood (a 28°-down camera never sees a
  // bulb buried under its own shade) in saturated orange, and its glow is
  // baked onto the adjacent cubes by the warm-cast pass below
  solid.push({ x: -3.95, y: 9.95, z: 1.38, s: 0.5, color: PALETTE.charcoal });
  glow.push({ x: -3.95, y: 9.55, z: 1.78, s: 0.6, color: mixColor(PALETTE.flowerOrange, PALETTE.white, 0.12) });
  // discharge: a pipe emerges from the cone skirt and empties into a bucket
  // set OUTSIDE the cone's shadow — under the tip, the flaring cone rings
  // cage the mouth and no sludge surface can ever read from the camera
  pipeRun(solid, 0, 3.05, 0, 2.5, 2.45, 2.5, 0.6, PIPE);
  // galvanised bucket: three tone-broken zinc courses (darker base, lighter
  // field, dark rolled rim) so the sidewall reads as metal, not gray blocks
  for (let bx = 2; bx <= 4; bx++)
    for (let bz = 2; bz <= 4; bz++)
      if (bx === 2 || bx === 4 || bz === 2 || bz === 4) {
        const dent = bx === 4 && bz === 3;
        solid.push({
          x: bx, y: 0.3, z: bz, s: 1.0,
          color: mixColor(GALV, PALETTE.black, dent ? 0.38 : 0.2),
        });
        solid.push({
          x: bx, y: 1.3, z: bz, s: 1.0,
          color: dent ? mixColor(GALV, PALETTE.black, 0.26) : mixColor(GALV, PALETTE.white, 0.16),
        });
        solid.push({ x: bx, y: 1.85, z: bz, s: 0.9, color: mixColor(GALV, PALETTE.black, 0.42) });
      }
  // bail handles: proud wire arcs breaking the rim silhouette on both z faces
  for (const hz of [1.4, 4.6]) {
    solid.push({ x: 3, y: 1.6, z: hz, s: 0.5, color: WIRE });
    solid.push({ x: 3, y: 2.25, z: hz + Math.sign(hz - 3) * 0.25, s: 0.7, color: WIRE });
    solid.push({ x: 3, y: 2.75, z: hz, s: 0.5, color: WIRE });
  }
  // sludge: wet-soil brown fill flush in the mouth plus a dome lapping ABOVE
  // the rim line, flecked dark with a lighter wet clod — the namesake
  // function, visible
  solid.push({ x: 3, y: 2.05, z: 3, s: 0.9, color: PALETTE.soilWet });
  solid.push({
    x: 3, y: 2.7, z: 3, s: 0.8,
    color: rand() < 0.3 ? mixColor(PALETTE.soilWet, PALETTE.black, 0.25) : PALETTE.soilWet,
  });
  solid.push({ x: 4.6, y: 2.0, z: 3, s: 0.5, color: WHEEL_RED }); // rim lever
  // spill dribble over the camera-facing rim + fresh drip trail on the floor
  solid.push({ x: 3.55, y: 1.7, z: 4.6, s: 0.5, color: mixColor(PALETTE.soilWet, PALETTE.black, 0.18) });
  solid.push({ x: 3.55, y: 1.1, z: 4.7, s: 0.45, color: mixColor(PALETTE.soilWet, PALETTE.black, 0.3) });
  for (const [tx, tz] of [
    [3.5, 5.5], [3.2, 6.1], [3.8, 6.6], [3.4, 7.2],
  ] as Array<[number, number]>)
    solid.push({
      x: tx, y: 0.05, z: tz, s: 0.75,
      color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.32 + ((tx + tz) % 1) * 0.1),
    });
  // baked warm cast from the lamp: recolors the already-built solids within
  // ~1.5 voxels of the bulb (vertex tints only — the glow itself is unlit
  // vertex colors, never a light); deterministic, bounded pass
  for (const v of solid) {
    const d = Math.hypot(v.x + 3.95, v.y - 9.55, v.z - 1.78);
    if (d < 1.6) v.color = mixColor(v.color, PALETTE.flowerOrange, 0.42 * (1 - d / 1.6));
  }

  return vessel(solid, glow);
}

// ---------------------------------------------------------------------------
// Nutrient dosing barrels — A/B drums on a spill pallet + pump box (#35)
// ---------------------------------------------------------------------------

export function makeDosingBarrels({ count = 3 }: { count?: number } = {}): THREE.Object3D {
  const rand = rng(6801);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const n = Math.max(1, Math.min(4, count));
  const R = 2.7;
  const H0 = 1.0;
  const H1 = 8.9; // drum wall band (drums sit INTO the spill pallet)
  const tones = [
    T.drumBlue,
    mixColor(PALETTE.metalDark, PALETTE.charcoal, 0.6), // dark but not detail-swallowing
    C.frameWhite,
    mixColor(PALETTE.terracotta, T.rust, 0.4),
  ];
  const caps = [PALETTE.flowerYellow, PALETTE.pepperRed, PALETTE.leafLight, PALETTE.flowerOrange];
  const span = (n - 1) * 6.8;
  const halfL = span / 2 + 4.0;
  const limL = Math.ceil(halfL);

  // shared spill pallet: stained slab + low galvanised kerb the drums sit in
  for (let ix = -limL; ix <= limL; ix++)
    for (let iz = -3; iz <= 3; iz++)
      solid.push({
        x: ix, y: 0.3, z: iz, s: 1.0,
        color: rand() < 0.16 ? mixColor(T.panelSeam, PALETTE.black, 0.25) : T.panelDark,
      });
  for (let ix = -limL; ix <= limL; ix++)
    for (const kz of [-3.6, 3.6])
      solid.push({ x: ix, y: 0.85, z: kz, s: 1.0, color: GALV });
  for (let iz = -3; iz <= 3; iz++)
    for (const kx of [-halfL, halfL])
      solid.push({ x: kx, y: 0.85, z: iz, s: 1.0, color: GALV });

  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * 6.8;
    const tone = tones[i % tones.length];
    const capC = caps[i % caps.length];
    // drum wall: stave shading + chime shade, dithered weathering
    octWall(solid, cx, 0, H0, H1, R, (y, a) => {
      const c = Math.cos(a);
      let col = c > 0.45 ? mixColor(tone, PALETTE.white, 0.12)
        : c < -0.55 ? mixColor(tone, PALETTE.black, 0.28) : tone;
      if (y > H1 - 0.8) col = mixColor(col, PALETTE.black, 0.2);
      return rand() < 0.1 ? mixColor(col, PALETTE.black, 0.13) : col;
    });
    // two proud rolling hoops so the drum reads as ribbed, not smooth
    // (kept clear of the 4.3–6.8 label band on the front face)
    for (const hy of [2.9, 7.3])
      octWall(solid, cx, 0, hy, hy, R + 0.22, (_y, a) =>
        Math.cos(a) > 0.2 ? mixColor(tone, PALETTE.white, 0.28) : mixColor(tone, PALETTE.black, 0.3));
    // top cap: colour-coded bung + small black bung with a tap
    octFill(solid, cx, 0, H1 + 0.3, R - 0.4, 1.0, () => mixColor(tone, PALETTE.black, 0.14));
    solid.push({ x: cx + 0.7, y: H1 + 0.9, z: 0.4, s: 1.35, color: capC });
    solid.push({ x: cx - 0.9, y: H1 + 0.7, z: -0.7, s: 0.7, color: PALETTE.black });
    solid.push({ x: cx - 0.9, y: H1 + 0.55, z: -0.15, s: 0.55, color: STEEL_DK });
    // hazard label on the front (+z) face, offset clear of the suction tube:
    // plate kisses the flat wall (no float), colour band on top, code-text row
    for (let ly = 4.3; ly <= 6.3; ly += 1)
      for (let lx = -1; lx <= 1; lx++)
        solid.push({
          x: cx + 0.9 + lx, y: ly, z: R - 0.05, s: 1.0,
          color: ly > 5.8 ? capC : PALETTE.woolWhite,
        });
    for (const tx of [-0.35, 0.35])
      solid.push({ x: cx + 0.9 + tx, y: 4.45, z: R + 0.55, s: 0.4, color: PALETTE.black });
    // suction tube down the front face to the header manifold
    pipeRun(solid, cx - 0.9, H1 + 0.4, -0.15, cx - 0.9, 1.95, 3.2, 0.4, PIPE);
  }
  // header across the fronts, riser into the dosing pump box (twin LEDs)
  const hx0 = -(n - 1) / 2 * 6.8 - 0.9;
  const hx1 = (n - 1) / 2 * 6.8 - 0.9;
  pipeRun(solid, hx0, 1.95, 3.2, hx1, 1.95, 3.2, 0.45, PIPE);
  const ppx = hx1 + 2.6;
  for (let bx = ppx - 1.2; bx <= ppx + 1.2; bx += 0.8)
    for (let by = 0.6; by <= 2.6; by += 1)
      for (let bz = 4.2; bz <= 6.2; bz += 1)
        solid.push({
          x: bx, y: by, z: bz, s: 0.9,
          color: by > 2.2 ? mixColor(PALETTE.charcoal, PALETTE.black, 0.22) : PALETTE.charcoal,
        });
  pipeRun(solid, hx1, 1.95, 3.2, ppx, 2.2, 5.2, 0.45, PIPE);
  glow.push({ x: ppx - 0.4, y: 2.85, z: 6.7, s: 0.5, color: T.ledGreen });
  glow.push({ x: ppx + 0.4, y: 2.85, z: 6.7, s: 0.5, color: mixColor(PALETTE.flowerOrange, PALETTE.white, 0.12) });
  // drip stains on the pallet under each drum
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 6; k++)
      solid.push({
        x: (i - (n - 1) / 2) * 6.8 + rand() * 4 - 2, y: 0.85, z: rand() * 4 - 2,
        s: 0.6, color: mixColor(T.panelSeam, PALETTE.black, 0.35),
      });

  return vessel(solid, glow);
}

// ---------------------------------------------------------------------------
// Slim storage tank — white silo: ladder + cage, gauge board, inlet (#33/#35)
// ---------------------------------------------------------------------------

export function makeStorageTank(): THREE.Object3D {
  const rand = rng(6901);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const R = 2.5;
  const W0 = 1.0;
  const W1 = 14.5; // wall band on the plinth

  // concrete plinth pad with a darker chamfer course; tank seats into it.
  // A warm work-lamp pool (below, by the outlet valve) tints these cells.
  for (let ix = -3; ix <= 3; ix++)
    for (let iz = -3; iz <= 3; iz++) {
      const edge = Math.max(Math.abs(ix), Math.abs(iz)) === 3;
      let col = edge ? T.concrete : mixColor(T.concreteLight, T.concrete, 0.4);
      if (Math.hypot(ix - 4.4, iz - 0.2) < 1.6) col = mixColor(col, PALETTE.flowerOrange, 0.24);
      solid.push({ x: ix, y: 0.4, z: iz, s: 0.85, color: col });
    }
  octWall(solid, 0, 0, W0 - 0.25, W0 - 0.25, R + 0.35, () => mixColor(T.concrete, PALETTE.black, 0.3));
  // wall: sun-side white sheen, lee shading, weld seam courses, base rust
  octWall(solid, 0, 0, W0, W1, R, (y, a) => {
    const c = Math.cos(a);
    let col = c > 0.4 ? mixColor(C.frameWhite, PALETTE.white, 0.5)
      : c < -0.55 ? mixColor(C.frameWhite, PALETTE.gravelDark, 0.26) : C.frameWhite;
    if (near(y, 4.4) || near(y, 8.9) || near(y, 13.4)) col = mixColor(col, PALETTE.gravelDark, 0.3);
    if (y < 2.6 && c < -0.2 && rand() < 0.3) col = mixColor(col, T.rustLight, 0.35);
    return rand() < 0.1 ? mixColor(col, PALETTE.gravelDark, 0.16) : col;
  });
  // (weld seams read as tone bands only — a second coaxial ring at this grid
  // would reuse the wall's own cells and z-fight coplanar faces)
  // domed top: stepped caps + knob + vent stack
  octFill(solid, 0, 0, W1 + 0.5, R - 0.2, 1.0, () => mixColor(C.frameWhite, PALETTE.white, 0.35));
  octFill(solid, 0, 0, W1 + 1.15, R - 1.3, 1.0, () => mixColor(C.frameWhite, PALETTE.gravel, 0.15));
  solid.push({ x: 0, y: W1 + 1.75, z: 0, s: 1.0, color: STEEL });
  pipeRun(solid, 1.0, W1 + 0.7, 1.0, 1.0, W1 + 1.9, 1.0, 0.5, PIPE);
  solid.push({ x: 1.0, y: W1 + 2.15, z: 1.0, s: 0.8, color: PALETTE.metalDark });
  // gauge board: continuous 1.5-wide 2-tone strip (no air gaps to shimmer),
  // proud tick ridges, red float sitting ON the strip and proud of it
  for (let y = 3.0; y <= 12.0; y += 0.9)
    solid.push({
      x: R + 0.7, y, z: 0, s: 1.45,
      color: Math.floor(y / 0.9) % 2 === 0
        ? PALETTE.woolWhite
        : mixColor(PALETTE.woolWhite, PALETTE.gravelDark, 0.4),
    });
  for (let y = 3.0; y <= 12.0; y += 1.8)
    solid.push({ x: R + 1.45, y, z: 0, s: 0.45, color: PALETTE.charcoal });
  solid.push({ x: R + 1.55, y: 7.6, z: 0, s: 0.6, color: PALETTE.pepperRed });
  // access hatch behind the ladder top: dark frame, light fill, proud bolts
  for (const [hy, hc] of [
    [12.7, STEEL_DK],
    [13.5, mixColor(C.frameWhite, PALETTE.white, 0.3)],
    [14.3, STEEL_DK],
  ] as Array<[number, number]>)
    for (const hx of [-0.55, 0.35])
      solid.push({ x: hx, y: hy, z: 2.75, s: 0.9, color: hc });
  for (const [by, bx] of [
    [12.8, -0.75], [12.8, 0.55], [14.2, -0.75], [14.2, 0.55],
  ] as Array<[number, number]>)
    solid.push({ x: bx, y: by, z: 3.15, s: 0.42, color: STEEL });
  // ladder with safety cage climbing to a top platform at the dome shoulder
  for (const lx of [-0.8, 0.8])
    pipeRun(solid, lx, 1.2, R + 0.65, lx, 15.4, R + 0.65, 0.5, STEEL_DK);
  for (let y = 1.8; y <= 15.0; y += 1.2)
    pipeRun(solid, -0.8, y, R + 0.65, 0.8, y, R + 0.65, 0.42, STEEL);
  // standoff brackets tie the rails to the wall (not just adjacent)
  for (const sy of [3.4, 7.4, 11.4])
    for (const lx of [-0.8, 0.8])
      pipeRun(solid, lx, sy, R + 0.65, lx, sy, R + 0.2, 0.4, STEEL_DK);
  for (const cy of [9.2, 10.6, 12.0, 13.4])
    for (let k = 0; k <= 4; k++)
      solid.push({
        x: -0.8 + k * 0.4, y: cy, z: R + 0.75 + Math.sin((k / 4) * Math.PI) * 0.3,
        s: 0.5, color: STEEL_DK,
      });
  for (const lx of [-0.5, 0, 0.5])
    pipeRun(solid, lx, 9.2, R + 1.05, lx, 13.4, R + 1.05, 0.42, STEEL_DK);
  // top platform + parapet: the climb completes at the dome shoulder
  for (let px = -1; px <= 1; px += 1)
    for (const pz of [3.0, 3.8])
      solid.push({ x: px, y: 15.3, z: pz, s: 0.85, color: GALV });
  for (const [cx2, cz2] of [
    [-1, 3.0], [1, 3.0], [-1, 3.8], [1, 3.8],
  ] as Array<[number, number]>)
    pipeRun(solid, cx2, 15.3, cz2, cx2, 16.15, cz2, 0.4, STEEL_DK);
  pipeRun(solid, -1, 16.15, 3.0, 1, 16.15, 3.0, 0.35, STEEL_DK);
  pipeRun(solid, -1, 16.15, 3.8, 1, 16.15, 3.8, 0.35, STEEL_DK);
  pipeRun(solid, -1, 16.15, 3.0, -1, 16.15, 3.8, 0.35, STEEL_DK);
  pipeRun(solid, 1, 16.15, 3.0, 1, 16.15, 3.8, 0.35, STEEL_DK);
  // fill inlet: galvanised riser stand (joint bands, not void black) + elbow
  pipeRun(solid, 5.2, 0.5, -1.2, 5.2, 15.6, -1.2, 0.6, GALV);
  for (const by of [4.2, 8.2, 12.2])
    solid.push({ x: 5.2, y: by, z: -1.2, s: 0.68, color: PIPE });
  pipeRun(solid, 5.2, 15.6, -1.2, 1.6, 15.6, -1.2, 0.6, GALV);
  pipeRun(solid, 1.6, 15.6, -1.2, 1.6, 14.6, -1.2, 0.6, GALV);
  solid.push({ x: 5.2, y: 0.3, z: -1.2, s: 1.0, color: STEEL_DK });
  // bottom outlet: stub + red gate valve + drop at the plinth face
  pipeRun(solid, R - 0.6, 1.8, 0.6, R + 1.6, 1.8, 0.6, 0.7, PIPE);
  valveWheel(solid, R + 2.3, 2.2, 0.6);
  pipeRun(solid, R + 1.6, 1.8, 0.6, R + 1.6, 0.5, 0.6, 0.7, PIPE);
  // work lamp off the fill riser lights the outlet-valve work area — the
  // piece's one emissive (warm bulb + baked warm pool on the plinth below)
  pipeRun(solid, 5.2, 3.2, -1.2, 4.4, 3.2, 0.2, 0.45, PIPE);
  solid.push({ x: 4.4, y: 2.95, z: 0.2, s: 0.6, color: PALETTE.charcoal });
  glow.push({ x: 4.4, y: 2.55, z: 0.2, s: 0.45, color: mixColor(PALETTE.flowerOrange, PALETTE.white, 0.3) });

  return vessel(solid, glow);
}

// ---------------------------------------------------------------------------
// CO2 tank — slim cylinder: brass regulator, twin gauges, bracket, base (#33)
// ---------------------------------------------------------------------------

export function makeCo2Tank(): THREE.Object3D {
  const rand = rng(7003);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];

  // base plate grounds the cylinder (solenoid box is the one base focal)
  discFill(solid, 0, 0, 0.25, 2.3, 0.55, (dx, dz) =>
    Math.hypot(dx, dz) > 1.7 ? PALETTE.ironDark : mixColor(PALETTE.ironDark, PALETTE.black, 0.25));
  // cylinder: slim vessel — kit cylShell's stacked-voxel shell is right here,
  // shaded with the file's stave language at full value separation (warm sun
  // band / mid steel / deep lee) so the round form models instead of a monolith
  cylShell(solid, 0, 0, 0.7, 9.3, 1.5, (_y, a) => {
    const c = Math.cos(a);
    if (c > 0.45) return mixColor(mixColor(PALETTE.metal, PALETTE.white, 0.3), PALETTE.straw, 0.18);
    if (c < -0.55) return mixColor(PALETTE.ironDark, PALETTE.black, 0.2);
    return rand() < 0.1
      ? mixColor(PALETTE.metal, PALETTE.metalDark, 0.25)
      : mixColor(PALETTE.metal, PALETTE.iron, 0.4);
  }, 1);
  // shoulder dome + neck
  cylShell(solid, 0, 0, 9.3, 10.1, 1.2, () => PALETTE.metalDark, 1);
  cylShell(solid, 0, 0, 10.1, 10.7, 0.8, () => PALETTE.metalDark, 1);
  cylShell(solid, 0, 0, 10.7, 11.2, 0.5, () => STEEL, 1);
  // CO2 label plate proud of the sun facet (was buried inside the shell
  // cube), with two readable code ticks
  solid.push({ x: 2.2, y: 5.6, z: 0, s: 0.9, color: PALETTE.woolWhite });
  solid.push({ x: 2.6, y: 5.9, z: 0, s: 0.5, color: PALETTE.black });
  solid.push({ x: 2.6, y: 5.3, z: 0, s: 0.5, color: PALETTE.black });
  // twin bracket straps: sun-lit tops / shaded lee, joined by a visible steel
  // bar down to a two-cube skid foot aligned with the bar (no dropped dice)
  for (const sy of [3.2, 7.9])
    cylShell(solid, 0, 0, sy, sy, 1.62, (_y, a) =>
      Math.cos(a) > 0.2
        ? mixColor(PALETTE.metal, PALETTE.iron, 0.25)
        : mixColor(PALETTE.iron, PALETTE.metalDark, 0.3), 1);
  pipeRun(solid, 0, 3.4, 2.3, 0, 0.75, 2.3, 0.5, STEEL);
  solid.push({ x: 0, y: 0.45, z: 2.05, s: 1.0, color: STEEL });
  solid.push({ x: 0, y: 0.45, z: 2.9, s: 1.0, color: STEEL });
  // brass regulator block + twin readable gauges tied by a manifold bar
  solid.push({ x: 0, y: 11.5, z: 0.9, s: 1.5, color: BRASS });
  solid.push({ x: 0.35, y: 12.4, z: 0.9, s: 0.8, color: STEEL }); // valve knob
  pipeRun(solid, -0.85, 11.7, 1.15, 0.85, 11.7, 1.15, 0.5, mixColor(BRASS, PALETTE.black, 0.2));
  for (const gx of [-0.85, 0.85]) {
    solid.push({ x: gx, y: 11.7, z: 1.2, s: 1.0, color: PALETTE.ironDark }); // bezel
    solid.push({ x: gx, y: 11.7, z: 1.42, s: 0.72, color: PALETTE.woolWhite }); // face
    solid.push({ x: gx, y: 11.7, z: 1.82, s: 0.3, color: PALETTE.black }); // needle
    solid.push({
      x: gx, y: 12.1, z: 1.58, s: 0.26,
      color: gx < 0 ? T.ledGreen : PALETTE.pepperRed, // zone tick
    });
  }
  // outlet nozzle + hose arcing clear of the body silhouette, down to the
  // solenoid box (green run LED) — the single base focal cluster
  solid.push({ x: 0, y: 11.5, z: -0.95, s: 0.7, color: BRASS });
  pipeRun(solid, 0, 11.3, -0.95, 1.4, 10.7, -1.45, 0.55, HOSE);
  pipeRun(solid, 1.4, 10.7, -1.45, 2.45, 9.6, -0.7, 0.55, HOSE);
  pipeRun(solid, 2.45, 9.6, -0.7, 2.45, 3.0, -0.35, 0.55, HOSE);
  pipeRun(solid, 2.45, 3.0, -0.35, 2.15, 2.35, -0.2, 0.55, HOSE);
  solid.push({ x: 2.0, y: 1.45, z: -0.2, s: 1.7, color: PALETTE.charcoal });
  solid.push({ x: 2.0, y: 2.45, z: -0.2, s: 1.2, color: mixColor(PALETTE.charcoal, PALETTE.black, 0.25) });
  glow.push({ x: 2.0, y: 1.9, z: 0.75, s: 0.45, color: T.ledGreen });
  glow.push({ x: 2.0, y: 1.9, z: 0.75, s: 0.22, color: mixColor(T.ledGreen, PALETTE.white, 0.7) });

  return vessel(solid, glow);
}
