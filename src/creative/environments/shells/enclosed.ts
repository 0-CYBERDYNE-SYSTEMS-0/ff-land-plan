/**
 * Enclosed room shells — grow tent + indoor grow room (A6/A7). Open-topped
 * dollhouse enclosures; equipment is separate placed assets.
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 *
 * Craft notes (flagship overhaul): the mylar lining is built as ONE
 * contiguous crinkled sheet (crease striations + taped seams + unlit hot
 * flecks), never a checkerboard of separated cubes; canvas reads as taut
 * fabric (dithered field, proud seam ridges, rolled hem, corner webbing);
 * the indoor room gets architectural depth (baseboard + AO shadow, bead
 * wainscot, chair rail, plaster joints, conduit/junction/outlet hardware).
 * All emissive reads are unlit `glowMesh` vertex colors — never lights.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { T, solidMesh, glowMesh, type Rand } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, riseBlocks, type ShellSpec } from './spec';

// ---------------------------------------------------------------------------
// Local tones — derived from PALETTE/kit at load (deterministic, no runtime
// branching): crinkled foil family, blackout canvas family, room trim.
// ---------------------------------------------------------------------------

// reflective foil: bright silver field, crease valleys, hot light catches
const foilField = T.mylar;
const foilMid = mixColor(T.mylar, T.mylarSeam, 0.55);
const foilCrease = mixColor(T.mylar, PALETTE.metalDark, 0.32);
const foilCatch = mixColor(T.mylarSeam, PALETTE.white, 0.55);
const foilTape = mixColor(PALETTE.cream, PALETTE.white, 0.5);

// blackout canvas: dark fabric field with tension folds + proud seam ridges
const canvasField = T.canvas;
const canvasFold = mixColor(T.canvas, T.canvasBand, 0.45);
const canvasDeep = mixColor(T.canvas, PALETTE.black, 0.4);
const canvasSeam = T.canvasBand;
const canvasWeb = mixColor(T.canvasBand, PALETTE.metalDark, 0.35);

// painted-room hardware tones
const railTrim = mixColor(T.paintTrim, PALETTE.wool, 0.35);
const outletPlate = mixColor(PALETTE.woolWhite, PALETTE.cream, 0.35);

/** One foil cell's tone: vertical crease striation + sheen dither, mostly bright. */
function foilTone(along: number, y: number, rand: Rand): number {
  const crease = Math.sin(along * 0.58 + Math.sin(y * 0.4) * 0.7);
  const sheen = Math.sin(along * 0.22 + y * 0.12);
  const r = rand();
  if (r > 0.965) return foilCatch;
  if (r < 0.04) return foilCrease;
  if (crease > 0.5) return foilMid;
  if (crease < -0.5) return foilCrease;
  let c = r < 0.55 ? foilField : foilMid;
  if (sheen > 0.82) c = mixColor(c, PALETTE.white, 0.12); // broad sheen wave
  return c;
}

/**
 * Contiguous crinkled-foil lining sheet on one wall. `axis` names the FIXED
 * coordinate (wall plane normal); the sheet runs `along0..along1` × `y0..y1`
 * as overlapping blocks so it reads as one hung sheet, with taped seam
 * strips (tape tabs = crosses) and rare unlit hot flecks. Column count caps
 * so huge canvases stay inside the vertex budget.
 */
function foilWall(
  out: Voxel[],
  glow: Voxel[],
  rand: Rand,
  axis: 'x' | 'z',
  fixed: number,
  along0: number,
  along1: number,
  y0: number,
  y1: number,
): void {
  const span = along1 - along0;
  if (span <= 0 || y1 <= y0) return;
  const cols = Math.max(3, Math.min(150, Math.round(span / 2)));
  const sp = span / cols;
  const step = Math.max(2, sp);
  for (let ix = 0; ix < cols; ix++) {
    const along = along0 + (ix + 0.5) * sp;
    const seam = ix % 7 === 3;
    for (let y = y0; y <= y1; y += step) {
      const v: Voxel = {
        x: axis === 'z' ? along : fixed,
        y,
        z: axis === 'z' ? fixed : along,
        s: seam ? step * 1.2 : sp * 1.04,
        color: seam ? T.mylarSeam : foilTone(along, y, rand),
      };
      out.push(v);
      // tape tab across the seam strip every ~3 rows — the taped-cross read
      if (seam && Math.round((y - y0) / step) % 3 === 1)
        out.push({
          x: axis === 'z' ? along : fixed + (axis === 'x' ? 0.3 : 0),
          y: y + step * 0.45,
          z: axis === 'z' ? fixed + 0.3 : along,
          s: step * 0.6,
          color: foilTape,
        });
      // rare hot specular fleck: unlit vertex color so it pops like a catch-light
      if (rand() < 0.035)
        glow.push({
          x: axis === 'z' ? along + (rand() - 0.5) * sp * 0.6 : fixed + 0.5,
          y: y + step * 0.3,
          z: axis === 'z' ? fixed + 0.5 : along + (rand() - 0.5) * sp * 0.6,
          s: 0.55,
          color: foilCatch,
        });
    }
  }
}

// ---------------------------------------------------------------------------
// Grow tent — 2.0 m blackout canvas enclosure, open-topped dollhouse with a
// zipper door edge and a peeled flap (A6).
// ---------------------------------------------------------------------------

export function makeTentShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5101);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present; the 4-voxel
  // (0.4 m) floor is the existing small-canvas clamp.
  const H = explicitHeightVoxels(spec, 4) ?? Math.max(4, Math.round(20 * scale));
  const st = 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);

  // canvas fabric tone: dithered taut field with soft vertical tension folds,
  // proud panel-seam ridges every 4 rows, scuffed skirt, rolled hem on top
  const canvasCell = (ix: number, iy: number): number => {
    if (iy === gy.n - 1) return canvasSeam; // rolled top hem
    if (iy > 0 && iy < gy.n - 1 && iy % 4 === 2) return canvasSeam; // panel seam
    if (iy === 0) return rand() < 0.3 ? canvasDeep : mixColor(canvasDeep, canvasField, 0.4);
    const fold = Math.sin(ix * 0.52 + iy * 0.14);
    const r = rand();
    if (fold > 0.6) return canvasFold;
    if (fold < -0.6) return canvasDeep;
    return r < 0.72 ? canvasField : r < 0.92 ? canvasFold : canvasDeep;
  };
  const wallBlock = (x: number, y: number, z: number, s: number, iy: number, ix: number): void => {
    const hem = iy === gy.n - 1;
    const seamRow = hem || (iy > 0 && iy < gy.n - 1 && iy % 4 === 2);
    // seams sag subtly between hold points (hem stays straight — it's fixed)
    const sag = seamRow && !hem ? Math.sin(ix * 0.7) * 0.18 : 0;
    solid.push({ x, y: y + sag, z, s: s * (seamRow ? 1.14 : 1.06), color: canvasCell(ix, iy) });
  };

  // far walls: back (-Z) + left (-X)
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++)
      wallBlock(gx.at(ix), (iy + 0.5) * gy.sp, -hz + st / 2, gx.sp, iy, ix);
  for (let iz = 0; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++)
      wallBlock(-hx + st / 2, (iy + 0.5) * gy.sp, gz.at(iz), gz.sp, iy, iz);

  // corner reinforcement webbing where the two far walls meet (stitched strap)
  for (let y = 0.9; y <= H - 0.4; y += 0.85)
    solid.push({
      x: -hx + 1.05, y, z: -hz + 1.05, s: 1.15,
      color: rand() < 0.2 ? canvasWeb : mixColor(canvasWeb, canvasField, 0.35),
    });

  // crinkled mylar lining on the interior faces of both far walls — one
  // contiguous hung sheet with taped seams, never a checkerboard
  if (wV >= 10 && dV >= 10) {
    foilWall(solid, glow, rand, 'z', -hz + st / 2 + 0.8, -hx + 2.6, hx - 2.6, 2.3, H - 1.4);
    foilWall(solid, glow, rand, 'x', -hx + st / 2 + 0.8, -hz + 2.6, hz - 2.6, 2.3, H - 1.4);
  }

  // open top: partial lid bands at the far corner only (capping the top
  // canvas band — never crowning the shell past its H design height)
  for (let ix = 0; ix < gx.n; ix++)
    for (let iz = 0; iz < 2; iz++)
      solid.push({
        x: gx.at(ix), y: H, z: -hz + (iz + 0.5) * st, s: gx.sp * 1.06,
        color: rand() < 0.2 ? canvasFold : canvasField,
      });
  for (let iz = 2; iz < (dV * 0.5) / st; iz++)
    solid.push({
      x: -hx + st / 2, y: H, z: -hz + (iz + 0.5) * st, s: st * 1.06,
      color: rand() < 0.2 ? canvasFold : canvasField,
    });

  // rolled door edge + zipper up the open near-right corner: the canvas
  // bunches toward the floor (door rolled open), the track is a bright
  // continuous proud line, the slider carries an unlit catch-light glint
  if (wV >= 10) {
    const zx = hx - 0.55;
    const zz = hz - 0.55;
    for (let y = 0.9; y <= H - 0.6; y += 0.8) {
      const bunched = y < 3.2;
      solid.push({
        x: zx, y, z: zz, s: bunched ? 1.5 : 1.05,
        color: y < 1.8 ? canvasDeep : rand() < 0.25 ? canvasFold : canvasField,
      });
    }
    const trackTone = mixColor(PALETTE.metal, PALETTE.white, 0.3);
    for (let y = 1.4; y <= H - 1.1; y += 0.55)
      solid.push({ x: zx - 0.22, y, z: zz - 0.22, s: 0.45, color: trackTone });
    const sy = Math.max(4, H * 0.36);
    solid.push({ x: zx - 0.26, y: sy, z: zz - 0.26, s: 0.8, color: PALETTE.ironDark });
    solid.push({ x: zx - 0.45, y: sy - 1.0, z: zz - 0.4, s: 0.35, color: PALETTE.metalDark });
    glow.push({ x: zx - 0.26, y: sy + 0.42, z: zz - 0.26, s: 0.4, color: foilCatch });
  }

  // door flap peeled open at the mouth's left end: bunched at the far corner
  // and falling longer toward the mouth, the sheet curls inward-down — dark
  // outer face up top, shadow inside the bend, pale lining underside at the
  // tip — so it reads as fabric in curl, not a floating patch
  if (wV >= 12) {
    const flapCols = Math.min(4, Math.max(2, Math.floor(wV * 0.15)));
    for (let ix = 0; ix < flapCols; ix++) {
      const x = -hx + 2.1 + ix * 1.7;
      const hang = 2 + ix * 1.7;
      for (let k = 0; k < hang; k++) {
        const y = H - 0.8 - k * 1.5;
        if (y < 2.2) break;
        const t = k / hang;
        const curl = Math.max(0, t - 0.45) * 2.6;
        let c: number;
        if (t < 0.3) c = rand() < 0.3 ? canvasFold : canvasField; // outer face
        else if (t < 0.55) c = canvasDeep; // shadow inside the bend
        else c = mixColor(T.mylar, canvasField, Math.max(0.15, 0.5 - (t - 0.55) * 0.8)); // lining underside
        solid.push({ x, y, z: hz - 1.3 - curl, s: ix === 0 ? 1.8 : 1.55, color: c });
      }
    }
  }

  // white spill-tray lip just inside the walls: dithered tray plastic with
  // seam joints, corner caps and rare scuffs (never a regular white bead)
  if (wV >= 10 && dV >= 10) {
    const rim = (x: number, z: number, corner: boolean): void => {
      const r = rand();
      let c = T.trayWhite;
      if (corner) c = mixColor(T.trayWhite, PALETTE.white, 0.4);
      else if (r < 0.1) c = mixColor(T.trayWhite, PALETTE.metalDark, 0.14);
      else if (r < 0.22) c = T.mylar;
      solid.push({ x, y: 0.65, z, s: corner ? 2.3 : 1.9, color: c });
    };
    for (let ix = 0; ix < gx.n; ix++) {
      rim(gx.at(ix), -hz + 2, ix === 0 || ix === gx.n - 1);
      rim(gx.at(ix), hz - 2, ix === 0 || ix === gx.n - 1);
    }
    for (let iz = 1; iz < gz.n - 1; iz++) {
      rim(-hx + 2, gz.at(iz), false);
      rim(hx - 2, gz.at(iz), false);
    }
  }

  // frame poles at the mouth corners: contiguous segmented tubes on foot
  // pads (grounded), never dotted floats
  for (const [px, pz] of [[hx - 1, -hz + 1], [-hx + 1, hz - 1]] as Array<[number, number]>) {
    for (let y = 0.75; y <= H + 0.1; y += 0.72)
      solid.push({
        x: px, y, z: pz, s: 0.85,
        color: Math.round(y * 1.4) % 4 === 0 ? PALETTE.metalDark : PALETTE.metal,
      });
    solid.push({ x: px, y: 0.35, z: pz, s: 1.3, color: PALETTE.ironDark });
  }

  return group(glow.length > 0 ? [solidMesh(solid), glowMesh(glow)] : [solidMesh(solid)]);
}

// ---------------------------------------------------------------------------
// Indoor grow room — 2.6 m painted far walls with architectural depth, mylar
// reflector panels, blackout curtain on a header rail, conduit hardware.
// Open-topped; shelves and grow equipment are separate placed assets.
// ---------------------------------------------------------------------------

export function makeIndoorShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5201);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (5-voxel clamp).
  const H = explicitHeightVoxels(spec, 5) ?? Math.max(5, Math.round(26 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);
  const wainscotY = Math.max(4, 9 * scale);

  // painted plaster tone: dark baseboard, AO shadow rising off it, scuffed
  // bead wainscot, proud chair rail, pale upper field with board joints —
  // dither stays subtle so plaster reads, never blotch noise
  const wallCell = (along: number, y: number): { c: number; proud: number } => {
    let c: number;
    let proud = 1;
    if (y <= 1.5) {
      c = T.paintTrim;
      proud = 1.14;
    } else if (y <= 2.6) {
      c = mixColor(T.paintLower, PALETTE.black, 0.24); // AO above the baseboard
    } else if (y <= 3.6) {
      c = mixColor(T.paintLower, PALETTE.black, 0.1);
    } else if (y <= wainscotY) {
      const bead = Math.abs(along - Math.round(along / 4) * 4) < 0.7;
      c = bead ? mixColor(T.paintLower, PALETTE.black, 0.1) : T.paintLower;
      if (y < wainscotY * 0.62 && rand() < 0.1) c = mixColor(c, PALETTE.black, 0.18); // scuffs
    } else if (y <= wainscotY + 1.4) {
      c = railTrim; // chair rail
      proud = 1.14;
    } else {
      c = T.paintUpper;
      const joint = Math.abs(along - Math.round(along / 8) * 8) < 0.75;
      if (joint) c = mixColor(c, PALETTE.black, 0.09); // plaster board joint
    }
    const r = rand();
    if (r > 0.94) c = mixColor(c, PALETTE.cream, 0.1);
    else if (r < 0.06) c = mixColor(c, PALETTE.black, 0.07);
    if (y > H - 3) c = mixColor(c, PALETTE.black, 0.14); // AO under the ceiling plate
    return { c, proud };
  };

  // painted far walls: back (-Z) full width + left (-X) from the corner
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      const { c, proud } = wallCell(gx.at(ix), y);
      solid.push({ x: gx.at(ix), y, z: -hz + st / 2, s: gy.sp * 1.06 * proud, color: c });
    }
  for (let iz = 1; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      const { c, proud } = wallCell(gz.at(iz), y);
      solid.push({ x: -hx + st / 2, y, z: gz.at(iz), s: gy.sp * 1.06 * proud, color: c });
    }

  // corner shadow bead where the two far walls meet
  for (let y = 0.9; y <= H - 0.6; y += 0.9)
    solid.push({
      x: -hx + 1, y, z: -hz + 1, s: 1.05,
      color: y <= wainscotY
        ? mixColor(T.paintTrim, PALETTE.black, 0.25)
        : mixColor(T.paintUpper, PALETTE.black, 0.16),
    });

  // top plate band closes the open-topped cut along the far walls
  for (let ix = 0; ix < gx.n; ix++)
    solid.push({ x: gx.at(ix), y: H - st * 0.45, z: -hz + st / 2, s: gx.sp * 1.12, color: T.paintTrim });
  for (let iz = 1; iz < gz.n; iz++)
    solid.push({ x: -hx + st / 2, y: H - st * 0.45, z: gz.at(iz), s: gz.sp * 1.12, color: T.paintTrim });

  // taped crinkled-foil reflector panels, hung proud of both far walls
  if (wV >= 30)
    foilWall(solid, glow, rand, 'z', -hz + st / 2 + 1.0, hx * 0.3, hx - 2.5, 4.5, H - 6.5);
  if (dV >= 30)
    foilWall(solid, glow, rand, 'x', -hx + st / 2 + 1.0, hz * 0.1, hz - 3, 4.5, H - 6.5);

  // blackout door curtain on the back wall: hung proud on a header rail,
  // vertical folds alternate crest/valley tone and depth; a dim warm seam
  // leaks light at the open edge (unlit vertex color, no lights)
  if (wV >= 16) {
    const cw = Math.max(8, Math.min(26, Math.round(wV * 0.3)));
    const cLeft = -hx + st + 2;
    const cols = Math.max(3, Math.round(cw / 2.2));
    const csp = cw / cols;
    const topY = H - 5.2;
    const botY = 1.1;
    for (let ix = 0; ix < cols; ix++) {
      const x = cLeft + (ix + 0.5) * csp;
      const fold = Math.sin(ix * 1.15);
      const crest = fold > 0.25;
      const valley = fold < -0.25;
      const z = -hz + st / 2 + 1.15 + (crest ? 0.5 : valley ? -0.25 : 0.1);
      for (let y = botY; y <= topY; y += 1.9) {
        let c = crest
          ? mixColor(canvasField, canvasSeam, 0.7)
          : valley
            ? canvasDeep
            : mixColor(canvasField, canvasDeep, 0.45);
        if (y > topY - 1.2) c = mixColor(c, PALETTE.black, 0.25); // shadow under the rail
        if (y < botY + 1.2) c = mixColor(c, PALETTE.black, 0.18); // floor kiss
        solid.push({ x, y, z, s: Math.min(2.2, csp * 1.06), color: c });
      }
      // dark hem weight at the curtain's bottom edge
      solid.push({
        x, y: botY - 0.35, z: z + 0.1, s: Math.min(2.2, csp * 1.06), color: canvasDeep,
      });
    }
    // door header hardware: rail tube + brackets
    const railTone = mixColor(PALETTE.metal, PALETTE.metalDark, 0.3);
    for (let x = cLeft - 0.5; x <= cLeft + cw + 0.5; x += 1.2)
      solid.push({ x, y: H - 4.3, z: -hz + st / 2 + 1.3, s: 1.0, color: railTone });
    for (const bx of [cLeft - 0.3, cLeft + cw * 0.5, cLeft + cw + 0.3])
      solid.push({ x: bx, y: H - 4.3, z: -hz + st / 2 + 0.85, s: 1.3, color: PALETTE.ironDark });
    // glow seam at the curtain's open edge — dim warm leak, unlit vertex color
    const edgeX = cLeft + cw + 0.55;
    for (let y = botY + 0.6; y <= topY - 0.4; y += 0.7)
      glow.push({
        x: edgeX, y, z: -hz + st / 2 + 1.0, s: 0.4,
        color: mixColor(T.glowWarm, PALETTE.black, 0.22),
      });
  }

  // conduit circuit: horizontal run along the ceiling line of both far
  // walls, elbow at the corner, drop to a junction box with a stub out
  if (wV >= 16) {
    const cy = H - 2.9;
    const cz = -hz + st / 2 + 0.55;
    const cx = -hx + st / 2 + 0.55;
    const conduitStep = Math.max(1.2, wV / 120);
    let clip = 0;
    for (let x = -hx + 2.5; x <= hx - 2.5; x += conduitStep) {
      solid.push({ x, y: cy, z: cz, s: 0.9, color: PALETTE.metal });
      if (++clip % 7 === 0)
        solid.push({ x, y: cy, z: cz, s: 1.4, color: PALETTE.metalDark }); // saddle clip
    }
    const runZ = Math.min(hz * 0.4, hz - 4);
    clip = 0;
    for (let z = -hz + 3; z <= runZ - 2; z += conduitStep) {
      solid.push({ x: cx, y: cy, z, s: 0.9, color: PALETTE.metal });
      if (++clip % 5 === 0)
        solid.push({ x: cx, y: cy, z, s: 1.4, color: PALETTE.metalDark });
    }
    solid.push({ x: cx, y: cy, z: cz, s: 1.25, color: PALETTE.metalDark }); // corner elbow
    // drop conduit to the junction box on the left wall
    const jz = runZ;
    const jy = Math.max(6, H * 0.42);
    for (let y = jy + 1.6; y <= cy - 0.6; y += 0.8)
      solid.push({ x: cx, y, z: jz, s: 0.8, color: PALETTE.metal });
    // junction box: lid seam, stub, and a small power LED (unlit accent)
    for (let dy = -1.4; dy <= 1.4; dy += 0.9)
      for (let dz = -1; dz <= 1; dz += 0.9)
        solid.push({
          x: cx, y: jy + dy, z: jz + dz, s: 0.95,
          color: dy > 1 ? mixColor(T.galvDark, PALETTE.white, 0.15) : T.galvDark,
        });
    solid.push({ x: cx - 0.6, y: jy - 1.9, z: jz, s: 0.5, color: PALETTE.metalDark });
    glow.push({ x: cx - 0.75, y: jy + 0.4, z: jz + 0.3, s: 0.35, color: T.ledGreen });
    // outlet plate on the back wall between curtain and panels
    const ox = -hx * 0.12;
    const oz = -hz + st / 2 + 0.6;
    for (let dx = -0.8; dx <= 0.8; dx += 0.8)
      for (let dy = 2; dy <= 3.4; dy += 0.7)
        solid.push({ x: ox + dx, y: dy, z: oz, s: 0.85, color: outletPlate });
    for (const [sx, sy] of [[-0.45, 3], [0.45, 3]] as Array<[number, number]>)
      solid.push({ x: ox + sx, y: sy, z: oz + 0.45, s: 0.4, color: PALETTE.metalDark });
  }

  return group(glow.length > 0 ? [solidMesh(solid), glowMesh(glow)] : [solidMesh(solid)]);
}
