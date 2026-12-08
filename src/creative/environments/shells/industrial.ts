/**
 * Industrial shells — vertical-farm warehouse hall + container farm (A9/A10).
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 *
 * Craft notes: the container corrugation is a CONTINUOUS sheet (full-width
 * cubes alternating ±0.35 outboard/inboard, so adjacent columns overlap and
 * no background shows through) framed by proud top/bottom rails — the old
 * narrow proud ribs left see-through gaps that read as an open cage. The
 * warehouse layers base course / ribbed field / parapet cap, carries an
 * interior column grid, truss diagonals + purlins, high-bay light fixtures
 * with unlit warm glow and faint light volumes, and oil-stained floor
 * dressing near the roll-up door. Round 2: the -X wall cuts a REAL opening
 * across the roll-up door span (frame posts + lintel wrap the wall plane so
 * the doorway reads from both sides; curtain hangs to a grounded bottom
 * seal, dock bumpers flank it outside), floor markings lie flat in the
 * grounded band, the cladding field is lifted with a lighter galvanized
 * girt course so panels stop crushing to black, and the skylight strips
 * run cooler/more translucent. Both keep the dollhouse cutaway (near
 * faces open toward the +X/+Z judged corner).
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, glowMesh, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, riseBlocks, shellVoxels, spanBlocks, type ShellSpec } from './spec';

// --- local corten/steel tones (module-scope, PALETTE/T-derived) --------------

// weathered shipping-container steel: one hue family, ridges lighter,
// valleys deeper, rails framing darker, streaks near-black runoff
const cortenField = T.rust;
const cortenValley = mixColor(T.rust, T.rustDark, 0.55);
const cortenRidge = mixColor(T.rustLight, T.rust, 0.4);
const cortenRail = mixColor(T.rustDark, PALETTE.black, 0.18);
const cortenStreak = mixColor(T.rustDark, PALETTE.black, 0.34);
const cortenDoor = mixColor(T.rust, T.rustDark, 0.3);
const cortenRoofA = mixColor(T.rust, PALETTE.gravelDark, 0.4);
const cortenRoofB = mixColor(cortenRoofA, T.rustDark, 0.4);
const plywoodLight = mixColor(PALETTE.wood, PALETTE.potato, 0.5);
const plywoodDark = mixColor(PALETTE.woodDark, PALETTE.potato, 0.35);

// warehouse cladding: blue-gray panel field with girts, base course, cap.
// Field tones sit ~10% lighter than the old panelDark-centered mixes (which
// crushed to black at distance) and every 5th row breaks lighter so the
// cladding reads as metal panels with girt seams, not voids.
// W2-R8: the wall field 2 palette steps darker — five rounds of scene-side
// dims never moved the shell walls (the mood lives in the walls); unit
// re-judged with the family
const whFieldA = mixColor(mixColor(T.panelDark, PALETTE.metal, 0.32), PALETTE.black, 0.45);
const whFieldB = mixColor(mixColor(T.panelDark, PALETTE.iron, 0.42), PALETTE.black, 0.45);
const whFieldC = mixColor(mixColor(T.panelDark, PALETTE.black, 0.05), PALETTE.black, 0.45);
const whGirt = mixColor(PALETTE.iron, PALETTE.metal, 0.5);
const whWainscot = mixColor(PALETTE.ironDark, PALETTE.black, 0.12);
const whWainscotRib = mixColor(PALETTE.iron, PALETTE.ironDark, 0.45);
const whCap = mixColor(T.panelSeam, PALETTE.iron, 0.45);
const whColumn = mixColor(PALETTE.ironDark, T.panelSeam, 0.35);
const whDiag = mixColor(PALETTE.iron, PALETTE.ironDark, 0.4);
const whOil = mixColor(T.concrete, PALETTE.black, 0.42);
const whWear = mixColor(T.concrete, PALETTE.black, 0.26);

/**
 * Clamp a sheet-cube center so its oversized block still honors the footprint
 * (Box3 size must stay within half + ~0.05 m per side).
 */
const clampC = (v: number, half: number, s: number): number =>
  Math.max(-(half + 0.45 - s / 2), Math.min(half + 0.45 - s / 2, v));

// ---------------------------------------------------------------------------
// Warehouse enclosure — 4.0 m dark far walls, roof trusses and skylights.
// Lighting, HVAC and grow racks are separate placed assets (A9).
// ---------------------------------------------------------------------------

export function makeWarehouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5501);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const skylight: Voxel[] = [];
  const cone: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (8-voxel clamp).
  const H = explicitHeightVoxels(spec, 8) ?? Math.max(8, Math.round(40 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const rows = riseBlocks(H, st);
  const sWallX = Math.max(gx.sp, rows.sp) * 1.06;
  const sWallZ = Math.max(gz.sp, rows.sp) * 1.06;
  const tieY = H * 0.825;
  const chordY = H * 0.95;

  // cladding tone per column: seams every 12 columns; between them a stable
  // panel tone (per-column jitter reads as panel-to-panel variation, not noise)
  const colTone: number[] = [];
  for (let i = 0; i < Math.max(gx.n, gz.n); i++)
    colTone.push(i % 12 < st ? T.panelSeam : weighted([[whFieldA, 0.6], [whFieldB, 0.28], [whFieldC, 0.12]], rand()));

  // roll-up door geometry, hoisted above the wall loops so the -X wall can
  // cut a real opening across the door span (round 1 built the door as an
  // interior appliqué over solid cladding — from outside the hall had no
  // door at all)
  const doorW = Math.max(6, Math.min(18, Math.round(dV * 0.26)));
  const doorHalf = Math.min(doorW / 2, hz - 1.2);
  const doorTop = Math.min(Math.round(H * 0.6), H - 4);
  const doorOpen = doorTop > 4 && Math.min(wV, dV) >= 12;

  const wallCube = (
    axis: 'x' | 'z', along: number, y: number, plane: number, i: number, iy: number,
    s: number, lastRow: boolean, halfAlong: number,
  ): void => {
    const seam = i % 12 < st;
    const girt = !seam && iy % 5 === 4;
    let color: number;
    let size = s;
    if (lastRow) {
      color = whCap; // parapet cap course
      size = s * 1.14;
    } else if (y < 5) {
      color = i % 2 === 0 ? whWainscot : whWainscotRib; // ribbed base course
      size = s * 1.1;
    } else if (girt) {
      color = whGirt; // lighter galvanized break course every 5 rows
      size = s * 1.1;
    } else if (seam) {
      color = T.panelSeam;
      size = s * 1.1;
    } else {
      color = rand() < 0.06 ? mixColor(colTone[i], PALETTE.black, 0.12) : colTone[i];
    }
    // keep proud edge/cap compounds inside the footprint envelope
    size = Math.min(size, 2 * (halfAlong + 0.45 - Math.abs(along)));
    if (axis === 'x') solid.push({ x: along, y, z: plane, s: size, color });
    else solid.push({ x: plane, y, z: along, s: size, color });
  };

  // far (-Z) long wall + far (-X) short wall; rows centered over 0..H so the
  // parapet cap lands just past the H mark; end columns of each wall run
  // full-height slightly proud so the cutaway edges read as finished corners
  for (let iy = 0; iy < rows.n; iy++) {
    const y = (iy + 0.5) * rows.sp;
    for (let ix = 0; ix < gx.n; ix++) {
      const edge = ix === 0 || ix === gx.n - 1;
      wallCube('x', gx.at(ix), y, -hz + st / 2, ix, iy, edge ? sWallX * 1.13 : sWallX, iy === rows.n - 1, hx);
    }
    for (let iz = 0; iz < gz.n; iz++) {
      const z = gz.at(iz);
      // door opening: skip cladding across the span below the lintel so the
      // curtain sits in a real reveal, visible as a doorway from both sides
      if (doorOpen && Math.abs(z) <= doorHalf && y - rows.sp / 2 < doorTop) continue;
      const edge = iz === 0 || iz === gz.n - 1;
      wallCube('z', z, y, -hx + st / 2, iz, iy, edge ? sWallZ * 1.13 : sWallZ, iy === rows.n - 1, hz);
    }
  }

  // concrete curb + safety yellow curb line at the wall bases
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    solid.push({ x, y: 0.9, z: -hz + 1.4, s: 2.1, color: T.concrete });
    solid.push({ x, y: 2.3, z: -hz + 1.4, s: 1.6, color: T.tape });
  }
  for (let iz = 1; iz < gz.n; iz++) {
    const z = gz.at(iz);
    // the curb run breaks at the door threshold — a curb across a dock
    // opening would block the very forklift it exists to guide
    if (doorOpen && Math.abs(z) < doorHalf + 3.4) continue;
    solid.push({ x: -hx + 1.4, y: 0.9, z, s: 2.1, color: T.concrete });
    solid.push({ x: -hx + 1.4, y: 2.3, z, s: 1.6, color: T.tape });
  }

  // interior column grid hugging both far walls — H-section read (two flange
  // lines) with a safety-yellow bumper wrap and a cap plate at the truss tie
  if (Math.min(wV, dV) >= 24) {
    const nc = Math.max(2, Math.min(6, Math.round(wV / 22)));
    for (let i = 0; i < nc; i++) {
      const cx = -hx * 0.62 + (1.24 * hx * i) / Math.max(1, nc - 1);
      for (const off of [-0.85, 0.85])
        for (let y = 1.2; y <= tieY - 1; y += 1.6)
          solid.push({ x: cx, y, z: -hz + 3.2 + off, s: 1.3, color: y < 4.2 ? T.tape : whColumn });
      solid.push({ x: cx, y: tieY - 0.6, z: -hz + 3.2, s: 2.1, color: mixColor(whColumn, PALETTE.black, 0.25) });
    }
    const nc2 = Math.max(2, Math.min(6, Math.round(dV / 22)));
    for (let i = 0; i < nc2; i++) {
      const cz = -hz * 0.62 + (1.24 * hz * i) / Math.max(1, nc2 - 1);
      for (const off of [-0.85, 0.85])
        for (let y = 1.2; y <= tieY - 1; y += 1.6)
          solid.push({ x: -hx + 3.2 + off, y, z: cz, s: 1.3, color: y < 4.2 ? T.tape : whColumn });
      solid.push({ x: -hx + 3.2, y: tieY - 0.6, z: cz, s: 2.1, color: mixColor(whColumn, PALETTE.black, 0.25) });
    }
  }

  // roof trusses spanning X at intervals — bottom tie + top chord + king
  // posts + alternating diagonal web members, NO ceiling. W2: FEWER members,
  // one tone lighter, tight to the ceiling — the old chunky two-tone grid
  // caged the rack canyons from the hero angle (W2-CRIT-R2 shell item)
  const trussStep = Math.max(18, Math.round(dV / 4));
  const tieTone = mixColor(T.galvDark, PALETTE.metal, 0.3);
  for (let z = -hz + trussStep; z < hz - 4; z += trussStep) {
    for (let x = -hx + 3; x <= hx - 3; x += 2.4)
      solid.push({ x, y: tieY, z, s: 2.0, color: tieTone }); // bottom tie
    for (let x = -hx + 6; x <= hx - 6; x += 3)
      solid.push({ x, y: chordY, z, s: 1.8, color: mixColor(PALETTE.metal, PALETTE.metalDark, 0.4) }); // top chord
    for (const px of [-hx * 0.5, 0, hx * 0.5])
      for (let y = tieY + 1.2; y < chordY; y += 1.6)
        solid.push({ x: px, y, z, s: 1.5, color: PALETTE.iron }); // king posts
    // diagonal web: rising/falling members alternate per panel
    let panel = 0;
    for (let x = -hx + 6; x < hx - 8; x += 6) {
      const rising = panel % 2 === 0;
      for (let t = 0.15; t < 1; t += 0.22) {
        const yy = rising ? tieY + (chordY - tieY) * t : chordY - (chordY - tieY) * t;
        solid.push({ x: x + 6 * t, y: yy, z, s: 1.35, color: whDiag });
      }
      panel++;
    }
  }

  // purlins across the trusses (Z runs) carry the skylight strips —
  // W2: two lines, lighter, so the racks own the silhouette
  if (Math.min(wV, dV) >= 12)
    for (const px of [-hx * 0.45, hx * 0.45])
      for (let z = -hz + 3; z <= hz - 3; z += 2.2)
        solid.push({ x: px, y: chordY + 1, z, s: 1.3, color: tieTone });

  // W2: ONE identified main trunk over the canyons with diffuser stubs —
  // the services read as a system instead of unexplained beams
  if (Math.min(wV, dV) >= 24) {
    const trunkY = tieY + (chordY - tieY) * 0.55;
    const trunkTone = mixColor(T.galvDark, PALETTE.metal, 0.25);
    for (let x = -hx + 6; x <= hx - 6; x += 1.6)
      solid.push({ x, y: trunkY, z: 0, s: 1.7, color: trunkTone });
    for (let dx = -hx * 0.55; dx <= hx * 0.55 + 0.01; dx += hx * 0.36)
      for (let y = trunkY - 0.9; y >= trunkY - 2.3; y -= 0.7)
        solid.push({ x: dx, y, z: 0, s: 1.1, color: T.pipeBlack });
  }

  // translucent skylight strips in the truss bays — continuous sheets (sizes
  // overlap the step) so the roof reads glazed, not perforated
  const skyStep = Math.max(2.2, st * 1.1);
  for (let z = -hz + trussStep / 2; z < hz - 2; z += trussStep)
    for (let x = -hx + 4; x <= hx - 4; x += skyStep)
      skylight.push({ x, y: chordY + 1, z, s: skyStep * 1.1, color: T.glassPane });

  // high-bay light fixtures hanging from the top chord: cable, dark pan,
  // hot warm core + dimmer skirt (unlit glow), and a faint widening light
  // volume below so the glow pools toward the floor without any real light
  if (Math.min(wV, dV) >= 20) {
    const nx = Math.max(2, Math.min(4, Math.round(wV / 24)));
    const nz = Math.max(2, Math.min(4, Math.round(dV / 26)));
    const fu = Math.max(1.5, Math.min(3.2, Math.min(wV, dV) * 0.055));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const fx = -hx * 0.58 + (1.16 * hx * i) / Math.max(1, nx - 1) + (rand() - 0.5) * 1.2;
        const fz = -hz * 0.55 + (1.1 * hz * j) / Math.max(1, nz - 1) + (rand() - 0.5) * 1.2;
        const hangY = tieY - 2.2 - rand() * 1.2;
        for (let y = chordY - 0.6; y > hangY + fu * 0.5; y -= 1.4)
          solid.push({ x: fx, y, z: fz, s: 0.6, color: T.pipeBlack }); // cable run
        solid.push({ x: fx, y: hangY + fu * 0.5, z: fz, s: fu * 0.5, color: T.pipeBlack });
        solid.push({ x: fx, y: hangY, z: fz, s: fu * 1.15, color: mixColor(T.panelSeam, PALETTE.metalDark, 0.35) });
        glow.push({ x: fx, y: hangY - fu * 0.42, z: fz, s: fu * 0.95, color: T.glowWarmHot });
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as Array<[number, number]>)
          glow.push({ x: fx + ox * fu * 0.55, y: hangY - fu * 0.42, z: fz + oz * fu * 0.55, s: fu * 0.55, color: T.glowWarm });
        // two faint widening slabs just under the pan suggest the light volume
        // without reading as glass shelves in the empty hall
        const ringY = [hangY - fu * 1.5, hangY - fu * 3.4];
        const ringS = [fu * 1.6, fu * 2.5];
        for (let k = 0; k < 2; k++) {
          if (ringY[k] < 3.4) break;
          const ss = Math.min(ringS[k], 2 * Math.min(hx - Math.abs(fx), hz - Math.abs(fz)) - 1.5);
          if (ss > 1.2) cone.push({ x: fx, y: ringY[k], z: fz, s: ss, color: PALETTE.glass });
        }
      }
  }

  // roll-up door on the far (-X) wall: the opening is cut into the cladding
  // (see hoisted doorOpen), the ribbed slat curtain hangs through it down to
  // a grounded bottom seal, guide tracks bolt to the reveal, and the
  // safety-yellow frame posts + lintel WRAP the wall plane so the doorway is
  // framed on the exterior face as well as the interior one
  if (doorOpen) {
    let slat = 0;
    // curtain spans past the jamb line (edges tuck behind the guides) and
    // rides up behind the lintel/hood so no daylight shows above the slats
    for (let y = 2.2; y <= doorTop + rows.sp + 1; y += 2.2, slat++)
      for (let z = -doorHalf - 0.2; z <= doorHalf + 0.2; z += 1.9)
        solid.push({
          x: -hx + 2.2 + (slat % 2) * 0.12, y, z, s: 1.95,
          color: slat % 2 === 0 ? PALETTE.metal : T.galvDark,
        });
    for (let z = -doorHalf - 0.2; z <= doorHalf + 0.2; z += 1.6)
      solid.push({ x: -hx + 2.4, y: 1.0, z, s: 1.6, color: T.panelSeam }); // grounded bottom seal
    for (const tz of [-doorHalf - 0.6, doorHalf + 0.6])
      for (let y = 0.9; y <= doorTop + 2.5; y += 1.7)
        solid.push({ x: -hx + 2.7, y, z: tz, s: 1.05, color: PALETTE.metalDark });
    // frame posts straddle the wall thickness, proud on the outer face
    for (const fz of [-doorHalf - 0.9, doorHalf + 0.9])
      for (let y = 1.2; y <= doorTop + 1.2; y += 1.7)
        solid.push({ x: -hx + 0.85, y, z: fz, s: 2.6, color: T.tape });
    for (let z = -doorHalf - 2; z <= doorHalf + 2; z += 1.7)
      solid.push({ x: -hx + 1.15, y: doorTop + 1.3, z, s: 2.2, color: T.tape });
    // drum hood over the curtain (interior mount, hidden above the opening)
    for (let z = -doorHalf - 0.5; z <= doorHalf + 0.5; z += 1.9)
      solid.push({ x: -hx + 2.4, y: doorTop + 2.6, z, s: 2, color: T.panelSeam });
    for (const ez of [-doorHalf - 0.8, doorHalf + 0.8])
      solid.push({ x: -hx + 2.4, y: doorTop + 2.6, z: ez, s: 2.4, color: whCap });
    // dock bumpers flanking the opening, proud of the exterior face
    for (const bz of [-doorHalf - 2.9, doorHalf + 2.9])
      for (const by of [0.9, 2.2])
        solid.push({ x: -hx + 0.2, y: by, z: bz, s: 1.2, color: PALETTE.black });
    // motor box + power LED beside the door
    const mz = Math.min(doorHalf + 3.4, hz - 1.5);
    solid.push({ x: -hx + 2.6, y: doorTop - 1.6, z: mz, s: 2.2, color: mixColor(PALETTE.ironDark, PALETTE.black, 0.2) });
    solid.push({ x: -hx + 2.6, y: doorTop - 3, z: mz, s: 1.4, color: PALETTE.metalDark });
    glow.push({ x: -hx + 2.6, y: doorTop - 3, z: mz + 0.8, s: 0.55, color: T.ledGreen });
    // hazard chevrons on the wall base beside the door opening
    for (let k = 0; k < 4; k++)
      for (const side of [-1, 1]) {
        const cz = side * (doorHalf + 4.2 + k * 1.4);
        if (Math.abs(cz) > hz - 1.5) continue;
        solid.push({ x: -hx + 1.9, y: 1.3, z: cz, s: 1.1, color: k % 2 === 0 ? T.tape : PALETTE.black });
      }
    // dashed safety landing outline in front of the door — grounded flat so
    // it reads as paint ON the slab, never a floating dotted line
    const landX0 = -hx + 4;
    const landX1 = Math.min(-hx + 13, -hx * 0.3);
    for (let z = -doorHalf - 2.5; z <= doorHalf + 2.5; z += 2.2) {
      solid.push({ x: landX0, y: 0.85, z, s: 1.35, color: T.tape });
      solid.push({ x: landX1, y: 0.85, z, s: 1.35, color: T.tape });
    }
    for (let x = landX0; x <= landX1; x += 2.2) {
      solid.push({ x, y: 0.85, z: -doorHalf - 2.5, s: 1.35, color: T.tape });
      solid.push({ x, y: 0.85, z: doorHalf + 2.5, s: 1.35, color: T.tape });
    }
  }

  // floor dressing — oil stains, tire wear tracks from the door, dashed
  // aisle tape (line positions pinned by the warehouse diorama composition)
  if (Math.min(wV, dV) >= 24) {
    // aisle tape lies in the grounded band (bottom ~2 cm over the slab) —
    // the old y=1.9 center floated every dash ~15 cm off the floor
    for (let z = -hz + 4; z <= hz - 4; z += 2.2) {
      solid.push({ x: -hx * 0.28, y: 0.85, z, s: 1.35, color: T.tape });
      solid.push({ x: hx * 0.42, y: 0.85, z, s: 1.35, color: T.tape });
    }
    // tire wear tracks rolling in from the roll-up door
    for (let x = -hx + 4; x <= -hx + 26; x += 1.3)
      for (const tz of [-2.6, 2.6])
        if (rand() < 0.78)
          solid.push({ x, y: 1.45, z: tz, s: 0.9, color: whWear });
    // oil patches near the door (deterministic blobs)
    for (const [px, pz, r] of [[-hx + 9, -6, 2.6], [-hx + 14, 3, 3.2], [-hx + 6, 8, 2.1]] as Array<[number, number, number]>) {
      const n = 6 + Math.floor(rand() * 6);
      for (let k = 0; k < n; k++) {
        const a = rand() * Math.PI * 2;
        const rr = rand() * r;
        solid.push({ x: px + Math.cos(a) * rr, y: 1.5, z: pz + Math.sin(a) * rr, s: 1.05, color: rand() < 0.3 ? whWear : whOil });
      }
    }
  }

  return group([
    solidMesh(solid),
    glowMesh(glow),
    paneMesh(cone, 0.09, mixColor(T.glowWarm, PALETTE.glass, 0.4)),
    // skylights: cool translucent glazing (no white mix, low opacity) so the
    // strips read as glass from the interior oblique, not cream boards
    paneMesh(skylight, 0.32, mixColor(PALETTE.glass, PALETTE.glassDim, 0.45)),
  ]);
}

// ---------------------------------------------------------------------------
// Container-farm shell — corrugated ISO box oriented along its long X
// dimension. Dollhouse cutaway on the near faces: the far (-Z) long wall and
// the far (-X) short end are solid corrugated steel, the near (+Z) long wall
// is cut to its bottom/top rails plus corner returns, and the near (+X) short
// end is a full ISO door pair (lock rods, cam handles, hinges, painted
// number-panel decals). The corrugation is a continuous sheet — full-width
// cubes alternate ±0.35 outboard/inboard so columns overlap and the wall
// never reads as an open cage — framed by proud bottom/top rails, chunky
// corner castings, a corrugated roof over a plywood floor (A10).
// ---------------------------------------------------------------------------

/** Per-column corrugation + weathering state, decided once for coherence. */
interface CorrCol {
  ridge: boolean;
  streakLen: number;
  scuff: boolean;
}

export function makeContainerShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5601);
  const solid: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (5-voxel clamp).
  const H = explicitHeightVoxels(spec, 5) ?? Math.max(5, Math.round(26 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const sheetStep = wV * dV > 60000 ? 4 : st; // roof/floor sheets block up on big canvases
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const rows = riseBlocks(H, st);
  const nRows = rows.n;

  const colState = (n: number): CorrCol[] => {
    const out: CorrCol[] = [];
    for (let i = 0; i < n; i++)
      out.push({
        ridge: i % 2 === 0,
        streakLen: rand() < 0.24 ? 2 + Math.floor(rand() * 4) : 0,
        scuff: rand() < 0.2,
      });
    return out;
  };

  /** Sheet tone: corten field, runoff streaks under the top rail, scuffed base. */
  const sheetTone = (c: CorrCol, iy: number): number => {
    const fromTop = nRows - 1 - iy;
    if (c.streakLen > 0 && fromTop < c.streakLen) return cortenStreak;
    if (c.scuff && iy === 0) return mixColor(T.rustLight, T.rust, 0.3);
    return c.ridge ? cortenRidge : rand() < 0.3 ? cortenValley : cortenField;
  };

  /**
   * One continuous corrugated wall face: full-width cubes (spacing = sp, so
   * neighbors overlap — zero see-through gaps) alternating ±0.35 toward the
   * outward normal; bottom/top rows swap to proud dark rails. `along` picks
   * the axis the wall runs along; `plane` is the base wall offset.
   */
  const corrWall = (
    cols: CorrCol[],
    axis: 'x' | 'z',
    plane: number,
    outward: number,
    tone: (c: CorrCol, iy: number, along: number) => number,
    railTone: (c: CorrCol, iy: number, along: number) => number,
    railRows = 2,
  ): void => {
    const sp = axis === 'x' ? gx.sp : gz.sp;
    const at = axis === 'x' ? gx.at : gz.at;
    for (let iy = 0; iy < nRows; iy++) {
      const y = (iy + 0.5) * rows.sp;
      const isRail = iy < railRows || iy >= nRows - railRows;
      for (let i = 0; i < cols.length; i++) {
        const c = cols[i];
        const off = isRail ? railOff * outward : (c.ridge ? 0.35 : -0.35) * outward;
        const size = isRail ? sp * 1.24 : sp * 1.08;
        const color = isRail ? railTone(c, iy, at(i)) : tone(c, iy, at(i));
        if (axis === 'x') solid.push({ x: at(i), y, z: plane + off, s: size, color });
        else solid.push({ x: plane + off, y, z: at(i), s: size, color });
      }
    }
  };

  // corrugation states shared by both long walls so ribs stay phase-aligned
  const wallCols = colState(gx.n);
  const endCols = colState(gz.n);
  const doorCols = colState(gz.n);

  const plainTone = (c: CorrCol, iy: number, _along: number): number => sheetTone(c, iy);
  // door leaves keep the corrugation rhythm but a step darker/cleaner than
  // the weathered side walls, so the door pair reads as a distinct assembly
  const doorTone = (c: CorrCol): number =>
    c.ridge ? mixColor(cortenDoor, cortenRidge, 0.45) : mixColor(cortenDoor, cortenValley, 0.45);
  const railOff = st >= 3 ? 0.12 : 0.2;

  // forklift pockets read as black slots IN the bottom rail face (same
  // plane as the rail cubes — a replacement tone, never coplanar geometry)
  const isPocket = (along: number, iy: number): boolean =>
    iy < 2 && (along >= -hx + 4 && along <= -hx + 9 || along >= -hx + 12 && along <= -hx + 17);
  // W2-R7: pure-black pockets read as holes — every 3rd row picks up a
  // steel tone so the slots read as recessed steel, not holes
  const pocketTone = (iy: number): number =>
    iy % 2 === 0 ? PALETTE.metalDark : PALETTE.black;
  const wallTone = (c: CorrCol, iy: number, along: number): number =>
    isPocket(along, iy) ? pocketTone(iy) : sheetTone(c, iy);
  const pocketRailTone = (_c: CorrCol, iy: number, along: number): number =>
    isPocket(along, iy) ? pocketTone(iy) : cortenRail;

  // far (-Z) long wall (carries the pockets) + far (-X) short end
  corrWall(wallCols, 'x', -hz + st / 2, -1, wallTone, pocketRailTone);
  corrWall(endCols, 'z', -hx + st / 2, -1, plainTone, plainTone);

  // near (+Z) long wall cut away: keep bottom/top rails + corner returns so
  // the box still closes visually from the near side (outward = +Z)
  for (let iy = 0; iy < nRows; iy++) {
    const y = (iy + 0.5) * rows.sp;
    const isRail = iy < 2 || iy >= nRows - 2;
    for (let i = 0; i < gx.n; i++) {
      const c = wallCols[i];
      const isReturn = i < 3 || i >= gx.n - 3;
      if (!isRail && !isReturn) continue;
      const off = isRail ? railOff : c.ridge ? 0.35 : -0.35;
      solid.push({
        x: gx.at(i), y, z: hz - st / 2 + off,
        s: isRail ? gx.sp * 1.24 : gx.sp * 1.08,
        color: isRail ? pocketRailTone(c, iy, gx.at(i)) : sheetTone(c, iy),
      });
    }
  }

  // near (+X) short end: recessed ISO door pair — perimeter rails + corner
  // frame columns stay on the end-wall plane, the corrugated leaves sit
  // ~0.8 voxels deeper (the authentic door reveal), split by a dark center gap
  const leafPlane = hx - st / 2 - 0.8;
  for (let iy = 0; iy < nRows; iy++) {
    const y = (iy + 0.5) * rows.sp;
    const isRail = iy < 2 || iy >= nRows - 2;
    for (let i = 0; i < gz.n; i++) {
      const c = doorCols[i];
      const z = gz.at(i);
      const isEdge = i < 2 || i >= gz.n - 2;
      if (isRail || isEdge) {
        const off = isRail ? railOff : c.ridge ? 0.35 : -0.35;
        solid.push({
          x: hx - st / 2 + off, y, z,
          s: isRail ? gz.sp * 1.24 : gz.sp * 1.08,
          color: isRail ? cortenRail : sheetTone(c, iy),
        });
      } else {
        const gap = Math.abs(z) < gz.sp;
        solid.push({
          x: leafPlane + (c.ridge ? 0.35 : -0.35), y, z,
          s: gz.sp * 1.08,
          color: gap ? mixColor(cortenStreak, PALETTE.black, 0.3) : doorTone(c),
        });
      }
    }
  }

  // door hardware: 4 vertical lock rods with cam handles + keepers, hinges
  // at both leaf edges, painted number-panel decals — all proud of the leaf
  // ridges but still inside the footprint envelope
  if (hz >= 8 && gz.n >= 8) {
    const ridgeFace = leafPlane + 0.35 + gz.sp * 0.54;
    const rodX = ridgeFace + 0.3 - 0.4;
    const rodMetal = mixColor(PALETTE.metal, PALETTE.metalDark, 0.25);
    for (const rz of [hz * 0.3, hz * 0.68, -hz * 0.3, -hz * 0.68]) {
      for (let y = 2.4; y <= H - 1.6; y += 1.35)
        solid.push({ x: rodX, y, z: rz, s: 0.85, color: rodMetal });
      solid.push({ x: rodX, y: H * 0.42, z: rz, s: 0.95, color: PALETTE.iron }); // cam handle
      for (const ky of [4, H - 4])
        solid.push({ x: rodX, y: ky, z: rz, s: 1, color: mixColor(PALETTE.iron, PALETTE.metalDark, 0.3) }); // keepers
    }
    for (const edge of [-(hz - 2.2), hz - 2.2])
      for (const hy of [3.5, H * 0.5, H - 3.5])
        solid.push({ x: rodX + 0.1, y: hy, z: edge, s: 1.1, color: mixColor(PALETTE.iron, PALETTE.metalDark, 0.2) });
    // painted door number panel (pale plate + dark digit blocks) + small red plate
    const pz0 = -hz * 0.78;
    for (let dz = 0; dz < 4; dz++)
      for (let dy = 0; dy < 3; dy++)
        solid.push({ x: rodX + 0.05, y: H - 4.6 - dy * 0.55, z: pz0 + dz * 0.55, s: 0.5, color: mixColor(PALETTE.woolWhite, PALETTE.white, 0.4) });
    for (let d = 0; d < 3; d++)
      solid.push({ x: rodX + 0.09, y: H - 5.5, z: pz0 + 0.6 + d * 0.55, s: 0.38, color: PALETTE.black });
    for (let dz = 0; dz < 2; dz++)
      for (let dy = 0; dy < 2; dy++)
        solid.push({ x: rodX + 0.05, y: H - 8.4 - dy * 0.5, z: hz * 0.45 + dz * 0.5, s: 0.45, color: mixColor(PALETTE.chickenRed, PALETTE.white, 0.25) });
  }

  // corrugated roof sheet + transverse rib hints (corrugation runs across
  // the width, repeating along the length — the plan-view ISO signature);
  // ribs ride just proud of the sheet so they survive the sheet's thickness.
  // Weathering is decided per COLUMN (full-length streaks), never per cube —
  // per-cube patches read as confetti from above.
  {
    const s = sheetStep * 1.06;
    const ribS = sheetStep * 0.7;
    const ribY = H + 0.8 + s / 2 + 0.25 - ribS / 2;
    for (let x = -hx + 0.8; x <= hx - 0.8; x += sheetStep) {
      const xc = clampC(x, hx, s);
      const rib = Math.round((x + hx) / sheetStep) % 4 === 2;
      const streak = rand() < 0.12;
      const base = rib ? cortenRoofB : rand() < 0.3 ? mixColor(cortenRoofA, cortenRoofB, 0.5) : cortenRoofA;
      for (let z = -hz + 0.8; z <= hz - 0.8; z += sheetStep) {
        const zc = clampC(z, hz, s);
        solid.push({ x: xc, y: H + 0.8, z: zc, s, color: streak ? cortenStreak : base });
      }
      if (rib)
        for (let z = -hz + 0.8; z <= hz - 0.8; z += sheetStep)
          solid.push({
            x: xc, y: ribY, z: clampC(z, hz, ribS), s: ribS,
            color: mixColor(base, cortenRidge, 0.35),
          });
    }
  }

  // plywood floor slab — sits just proud of the diorama floor plate (real
  // containers carry their floor on the bottom rails), plank-striped
  {
    const s = sheetStep * 1.06;
    for (let x = -hx + 2.5; x <= hx - 2.5; x += sheetStep) {
      const stripe = Math.floor((x + hx) / 4) % 2 === 0;
      for (let z = -hz + 2.5; z <= hz - 2.5; z += sheetStep)
        solid.push({
          x, y: 1.2, z, s,
          color: rand() < 0.15 ? plywoodDark : stripe ? plywoodLight : mixColor(plywoodLight, plywoodDark, 0.4),
        });
    }
  }

  // chunky corner castings at all eight corners with dark void detail
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      for (const py of [1.7, H + 0.6]) {
        solid.push({ x: sx * (hx - 0.85), y: py, z: sz * (hz - 0.85), s: 2.5, color: mixColor(cortenRail, PALETTE.black, 0.25) });
        solid.push({ x: sx * (hx - 0.5), y: py, z: sz * (hz - 0.5), s: 1, color: PALETTE.black });
      }

  return group([solidMesh(solid)]);
}
