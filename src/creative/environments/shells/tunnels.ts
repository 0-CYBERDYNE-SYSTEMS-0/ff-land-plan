/**
 * Tunnel shells — hoophouse quonset tunnel + cold frame (A4, protected beds).
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 *
 * Craft contract (MISSION-ENVIRONMENTS-CRAFT): the tunnel reads as a real
 * high-tunnel build — taut poly film scalloping with subtle sag between
 * galvanized hoops, ribs and purlins kept UNDER the skin, wiggle-wire lock
 * channels on weathered baseboards, knee-braced hoop legs that bite into
 * soil, a plank end wall with a z-braced door (strap hinges, handle,
 * lintel, gable window), ground pegs, and a roll bar with gathered film
 * bundles on the open side. The cold frame gets proud corner posts, rich
 * two-tone timber with saw-cut end-grain hints, a propped pitched glazed
 * lid on wooden rails with hinge knuckles, and a tilled bed hint inside.
 * Deterministic: seeded rng only, 1 voxel = 10 cm, ground plane y = 0.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C, plankTone, weighted } from '../../structures/shared';
import { T, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, type ShellSpec } from './spec';

// --- local tones (PALETTE-derived at module load — deterministic) -----------
const TAPE = mixColor(PALETTE.woolWhite, PALETTE.metal, 0.5); // duct-tape silver
const TAPE_DARK = mixColor(PALETTE.metal, PALETTE.gravelDark, 0.35);
const HINGE_IRON = mixColor(PALETTE.ironDark, PALETTE.black, 0.3);
const SAWN_END = mixColor(PALETTE.plankLight, PALETTE.gravelDark, 0.25); // cut grain

// ---------------------------------------------------------------------------
// Hoophouse — 3.2 m quonset hoop arcs on visible braced legs, translucent
// poly film with per-bay sag, wiggle-wire lock channels, weathered plank
// end wall with a z-braced door, in-ground bed hint (A4). Gothic-ish
// profile: straight legs then a half-ellipse.
// ---------------------------------------------------------------------------

export function makeHoophouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5401);
  const solid: Voxel[] = [];
  const film: Voxel[] = []; // main poly skin (flat translucent tint)
  const fold: Voxel[] = []; // darker fold/crease strips (second pane tint)
  const glaze: Voxel[] = []; // glass-toned panes (gable window)
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Arch peak tracks the saved usable height when present; legs stay ~30%
  // of the peak (matching the default 10/32 ratio) and the roll-up crease
  // keeps its default ~41% share so the film still rolls open.
  const peakH = explicitHeightVoxels(spec, 6);
  const peak = peakH ?? Math.max(6, Math.round(32 * scale));
  const legH = peakH !== null ? Math.max(3, Math.round(peak * 0.31)) : Math.max(3, Math.round(10 * scale));
  const rollY = peakH !== null ? Math.max(4, Math.round(peak * 0.406)) : Math.max(4, Math.round(13 * scale));
  // quonset profile: straight legs then a half-ellipse to the peak
  const prof = (x: number): number =>
    legH + (peak - legH) * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2));
  const q = (v: number): number => Math.round(v * 2) / 2; // half-voxel film steps

  // film block scale: big canvases need coarser cubes to stay in budget
  const st = wV * dV > 60000 ? 4 : wV * dV > 30000 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const filmS = Math.max(gx.sp, gz.sp) * 1.06; // kiss + 6%: no quilt bands
  // every film cube stays inside the ±1-voxel footprint tolerance
  const filmX = (x: number): number =>
    Math.max(-hx - 0.45 + filmS / 2, Math.min(x, hx + 0.45 - filmS / 2));

  // hoop rib lines; the film sags between them and pinches taut on them
  const ribStep = Math.max(12, Math.round(dV / 14));
  const ribZs: number[] = [];
  for (let z = -hz + 4; z <= hz - 4; z += ribStep) ribZs.push(z);
  const sagMax = Math.max(0.9, st * 0.5);
  const sagAt = (z: number): number => {
    if (ribZs.length === 0) return 0;
    let d = ribStep;
    for (const rz of ribZs) d = Math.min(d, Math.abs(z - rz));
    const u = Math.min(1, (2 * d) / ribStep); // 0 at a hoop → 1 mid-bay
    return sagMax * 0.5 * (1 - Math.cos(Math.PI * u));
  };

  // --- poly film skin -------------------------------------------------------
  // One top-following sheet per column: cube top edge rides the profile, and
  // steep shoulder runs stack extra cubes toward the previous column so the
  // sheet never tears open near the legs. Far side runs down into the lock
  // channel; near (+X) side is rolled away below the roll bar.
  const cols: number[] = [];
  for (let i = 0; i < gx.n; i++) cols.push(gx.at(i));
  const apexX = gx.n % 2 === 1 ? gx.at((gx.n - 1) / 2) : 0;
  const sideCols = (dir: 1 | -1): number[] =>
    cols.filter((x) => (x - apexX) * dir > 0.01).sort((a, b) => (a - b) * dir);
  const channelTop = 2.3; // film tucks into the wiggle-wire channel
  const rollPad = 0.9;
  let nearFilmBottom = Infinity; // highest film edge on the rolled-up side

  for (let iz = 0; iz < gz.n; iz++) {
    const z = gz.at(iz);
    if (z < -hz + 2.3) continue; // far plank wall covers the film edge there
    const sag = sagAt(z);
    const apexTop = q(prof(apexX) - sag);
    film.push({ x: filmX(apexX), y: apexTop - filmS / 2, z, s: filmS, color: PALETTE.polyFilm });
    for (const dir of [1, -1] as const) {
      let prevC = apexTop - filmS / 2;
      const xs = sideCols(dir);
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i];
        const top = q(prof(x) - sag);
        if (dir === 1 && top - filmS < rollY + rollPad) continue; // rolled away
        const cy = top - filmS / 2;
        film.push({ x: filmX(x), y: cy, z, s: filmS, color: PALETTE.polyFilm });
        if (dir === 1) nearFilmBottom = Math.min(nearFilmBottom, top - filmS);
        // watertight shoulder: kiss-fill between this column and the previous
        // (bounded count — a distance-walk here spins forever when adjacent
        // centers sit closer than the exit window)
        const gapF = Math.abs(prevC - cy);
        const dirY = Math.sign(prevC - cy);
        const fillF = Math.max(0, Math.ceil(gapF / filmS) - 1);
        for (let k = 1; k <= fillF; k++) {
          film.push({ x: filmX(x), y: cy + dirY * filmS * k, z, s: filmS, color: PALETTE.polyFilm });
        }
        prevC = cy;
        // far skirt: film drapes off the last column into the lock channel
        if (dir === -1 && i === xs.length - 1) {
          for (let y = prevC - filmS; y > channelTop + filmS * 0.2; y -= filmS)
            film.push({ x: filmX(x), y, z, s: filmS, color: PALETTE.polyFilm });
          // crease where the fixed skirt folds over onto the arch
          fold.push({ x: filmX(x), y: top + filmS * 0.22, z, s: filmS * 0.85, color: T.filmRoll });
        }
      }
    }
  }

  // --- roll-up side hardware -------------------------------------------------
  // Roll bar rides just under the highest film edge; gathered bundles wrap
  // it so the vent reads as film rolled onto a tube, not a hole.
  const xC = hx * Math.sqrt(Math.max(0, 1 - ((rollY - legH) / Math.max(1, peak - legH)) ** 2));
  const xBar = Math.max(1, xC - 0.5);
  const yBarTop = Number.isFinite(nearFilmBottom) ? nearFilmBottom : rollY + 1.2;
  const barZs = spanBlocks(hz, Math.max(1.6, st * 0.8));
  for (let i = 0; i < barZs.n; i++)
    solid.push({
      x: xBar, y: yBarTop - 0.75, z: barZs.at(i), s: 1.5,
      color: rand() < 0.3 ? T.galvDark : PALETTE.metalDark,
    });
  for (let z = -hz + 3; z <= hz - 3; z += 6) {
    const bs = 2.1 + rand() * 0.5;
    // bundles hug the rolled film edge — clamped so their faces stay inside
    // the requested footprint (the footprint test allows ≤ hx + 0.45 + eps)
    const bx = Math.min(xBar + (rand() - 0.5) * 0.5, hx + 0.45 - bs / 2);
    solid.push({
      x: bx,
      y: yBarTop - 0.45 + (rand() - 0.5) * 0.6,
      z: Math.max(-hz - 0.45 + bs / 2, Math.min(z + (rand() - 0.5) * 1.2, hz + 0.45 - bs / 2)),
      s: bs,
      color: weighted([[PALETTE.polyFilm, 0.5], [PALETTE.cream, 0.3], [T.filmRoll, 0.2]], rand()),
    });
  }
  // dark fold strip hugging the bar along its length
  for (let z = -hz + 1.5; z <= hz - 1.5; z += st)
    fold.push({ x: xBar, y: yBarTop + 0.8, z, s: filmS * 0.8, color: T.filmRoll });

  // --- galvanized hoop ribs ---------------------------------------------------
  // Chunky tubes UNDER the film (crest just kisses the skin), legs down to
  // grade with soil bite mounds, knee braces at the leg-arch junction.
  const rx = wV > 160 ? 2 : 1.2; // rib resolution
  const ribS = Math.min(2.2, Math.max(1.15, st * 0.6));
  const ribTone = (): number => (rand() < 0.35 ? mixColor(PALETTE.metal, PALETTE.metalDark, 0.35) : PALETTE.metal);
  const legX = hx - 0.9;
  const ribXs: number[] = [];
  for (let x = -legX; x < legX - 0.01; x += rx) ribXs.push(x);
  ribXs.push(legX);
  for (const z of ribZs) {
    let prevC: number | null = null;
    for (const x of ribXs) {
      const cy = q(prof(x)) - 0.35;
      solid.push({ x, y: cy, z, s: ribS, color: ribTone() });
      if (prevC !== null) {
        // kiss-fill between adjacent rib columns (bounded — see film shoulder)
        const gapR = Math.abs(cy - prevC);
        const dirY = Math.sign(cy - prevC);
        const fillR = Math.max(0, Math.ceil(gapR / ribS) - 1);
        for (let k = 1; k <= fillR; k++)
          solid.push({ x, y: prevC + dirY * ribS * k, z, s: ribS, color: ribTone() });
      }
      prevC = cy;
    }
    // hoop legs: vertical runs biting into the soil
    for (const lx of [-legX, legX]) {
      const cy = q(prof(lx)) - 0.35;
      for (let y = cy - ribS; y > 0.3; y -= ribS)
        solid.push({ x: lx, y, z, s: ribS, color: ribTone() });
      solid.push({
        x: lx, y: 0.35, z, s: ribS * 1.05,
        color: weighted([[PALETTE.soilDark, 0.55], [PALETTE.soil, 0.45]], rand()),
      });
    }
  }
  // short knee braces hugging the leg-arch junction on every second hoop
  for (let i = 0; i < ribZs.length; i += 2) {
    const z = ribZs[i];
    for (const dir of [-1, 1]) {
      const by0 = Math.max(3.2, legH - 2.2);
      for (let t = 0; t <= 1.01; t += 0.5)
        solid.push({
          x: dir * (hx - 2.6 + 1.6 * t),
          y: by0 + 4.6 * t,
          z, s: 0.95, color: T.galvDark,
        });
    }
  }

  // purlins + ridge tube tying the hoops together, hung just under the skin
  const pzStep = Math.max(2, st);
  for (const px of [-hx * 0.62, -hx * 0.25, hx * 0.25, hx * 0.62])
    for (let z = -hz + 2; z <= hz - 2; z += pzStep)
      solid.push({ x: px, y: q(prof(px)) - 0.95, z, s: 1.05, color: T.galvDark });
  for (let z = -hz + 2; z <= hz - 2; z += pzStep)
    solid.push({ x: 0, y: peak - 1.15, z: Math.max(-hz + 0.5, Math.min(z, hz - 0.5)), s: 1.2, color: T.galvDark });

  // --- wooden baseboards + wiggle-wire lock channels + ground pegs -----------
  const boardX = hx - 0.75;
  const boardZ = (z: number): number =>
    Math.max(-hz - 0.45 + 0.75, Math.min(z, hz + 0.45 - 0.75));
  for (let z = -hz; z <= hz; z += 2) {
    // per-run weathering so each ~2.2 m plank segment reads as its own board
    const seg = Math.floor((z + hz) / 22) % 2 === 0
      ? C.postWood
      : mixColor(C.postWood, PALETTE.wood, 0.35);
    const c = rand() < 0.18 ? mixColor(seg, PALETTE.black, 0.22) : seg;
    solid.push({ x: -boardX, y: 0.75, z: boardZ(z), s: 1.5, color: c });
    solid.push({ x: boardX, y: 0.75, z: boardZ(z), s: 1.5, color: c });
  }
  // U-channel on the board top + alternating zig wire that bites the skirt
  for (let z = -hz + 0.5; z <= hz - 0.5; z += 1) {
    const zig = Math.floor(z * 1.25) % 2 === 0 ? 0.18 : -0.18;
    solid.push({ x: -boardX, y: 1.82, z, s: 0.72, color: PALETTE.metalDark });
    solid.push({ x: boardX, y: 1.82, z, s: 0.72, color: PALETTE.metalDark });
    solid.push({ x: -boardX + zig, y: 2.12, z, s: 0.42, color: PALETTE.metal });
    solid.push({ x: boardX - zig, y: 2.12, z, s: 0.42, color: PALETTE.metal });
  }
  // ground pegs pinned over the board into disturbed soil, every ~2.4 m
  for (let z = -hz + 6; z <= hz - 6; z += 24)
    for (const px of [-1, 1]) {
      solid.push({ x: px * (boardX + 0.55), y: 1.05, z, s: 0.5, color: PALETTE.metalDark });
      solid.push({ x: px * (boardX + 0.62), y: 0.3, z, s: 0.6, color: HINGE_IRON });
      solid.push({ x: px * (boardX + 0.45), y: 0.05, z, s: 1.1, color: PALETTE.soilDark });
    }

  // --- wooden end wall at the far (-Z) gable ---------------------------------
  // Weathered plank bands following the arch, band boards, z-braced door
  // with strap hinges + handle + lintel, and a 4-pane gable window.
  const ewSt = wV > 160 ? 2 : 1.5;
  const doorCut = Math.round(20 * scale);
  const doorHalf = 3.2;
  const winY0 = doorCut + 4;
  const winY1 = Math.min(doorCut + 10, Math.round(prof(0)) - 3);
  const hasWall = wV >= 10;
  const inWinCut = (x: number, y: number): boolean =>
    hasWall && Math.abs(x) <= 2 && y >= winY0 - 1 && y <= winY1 + 1;
  if (hasWall) {
    for (let x = -hx + 1.5; x <= hx - 1.5; x += ewSt) {
      const top = Math.round(prof(x)) - 1; // gable trim covers the arch line
      const inDoor = Math.abs(x) <= doorHalf;
      for (let y = 1; y <= top; y += 2) {
        if (inDoor && y <= doorCut) continue;
        if (inWinCut(x, y)) continue;
        let c = plankTone(rand, C.plankWeathered, PALETTE.woodDark, SAWN_END);
        if (rand() < 0.08) c = mixColor(c, PALETTE.black, 0.18);
        solid.push({ x, y: y + 0.6, z: -hz + 1, s: 2.1, color: c });
      }
    }
    // gable arch trim boards: battens pinning the film edge at both ends
    for (const ez of [-hz + 0.6, hz - 0.6])
      for (let x = -hx + 1; x <= hx - 1; x += 1.4)
        solid.push({ x, y: prof(x) + 0.1, z: ez, s: 1.35, color: C.postWood });
    // proud door frame: posts + lintel
    for (const dx of [-doorHalf - 0.5, doorHalf + 0.5])
      for (let y = 0.8; y <= doorCut + 1.2; y += 1.5)
        solid.push({
          x: dx, y, z: -hz + 0.7, s: 1.6,
          color: rand() < 0.2 ? mixColor(C.postWood, PALETTE.black, 0.15) : C.postWood,
        });
    for (let x = -doorHalf - 1.2; x <= doorHalf + 1.2; x += 1.4)
      solid.push({ x, y: doorCut + 1.4, z: -hz + 0.7, s: 1.6, color: C.postWood });
    // door slab of vertical boards
    for (let y = 1; y <= doorCut; y += 1.35)
      for (let x = -doorHalf + 0.3; x <= doorHalf - 0.3; x += 1.35)
        solid.push({
          x, y: y + 0.5, z: -hz + 0.55, s: 1.35,
          color: plankTone(rand, C.plankWeathered, PALETTE.woodDark, SAWN_END),
        });
    // z-brace: bottom rail, diagonal, top rail, proud of the slab
    const brace = mixColor(C.postWood, PALETTE.black, 0.12);
    for (const ry of [1.8, doorCut - 1.8])
      for (let x = -doorHalf + 0.2; x <= doorHalf - 0.2; x += 1.15)
        solid.push({ x, y: ry, z: -hz + 0.15, s: 1.05, color: brace });
    for (let t = 0; t <= 1.01; t += 0.18)
      solid.push({
        x: -doorHalf + 0.2 + (2 * doorHalf - 0.4) * t,
        y: 1.8 + (doorCut - 3.6) * t,
        z: -hz + 0.15, s: 1.0, color: brace,
      });
    // strap hinges off the left post + hinge knuckles on the frame
    for (const hy of [doorCut * 0.22, doorCut * 0.72]) {
      for (let x = -doorHalf - 0.4; x <= -doorHalf + 2.6; x += 0.9)
        solid.push({ x, y: hy, z: -hz - 0.02, s: 0.75, color: HINGE_IRON });
      solid.push({ x: -doorHalf - 0.55, y: hy, z: -hz + 0.7, s: 0.9, color: HINGE_IRON });
    }
    // black thumb-latch handle
    solid.push({ x: doorHalf - 0.6, y: doorCut * 0.5, z: -hz - 0.15, s: 0.5, color: PALETTE.metalDark });
    solid.push({ x: doorHalf - 0.6, y: doorCut * 0.5 + 0.7, z: -hz - 0.15, s: 0.35, color: PALETTE.metalDark });
    // 4-pane gable window with cross mullions
    if (winY1 - winY0 >= 3) {
      for (const wx of [-2.4, 2.4])
        for (let y = winY0 - 0.6; y <= winY1 + 0.6; y += 1.3)
          solid.push({ x: wx, y, z: -hz + 0.6, s: 1.15, color: C.postWood });
      for (let x = -2.4; x <= 2.4; x += 1.2) {
        solid.push({ x, y: winY0 - 0.8, z: -hz + 0.6, s: 1.15, color: C.postWood });
        solid.push({ x, y: winY1 + 0.8, z: -hz + 0.6, s: 1.15, color: C.postWood });
      }
      for (let x = -1.8; x <= 1.8; x += 1.3)
        for (let y = winY0; y <= winY1; y += 1.4)
          glaze.push({ x, y: y + 0.5, z: -hz + 0.8, s: 1.3, color: T.glassPane });
      for (let y = winY0; y <= winY1; y += 1.2)
        solid.push({ x: 0, y, z: -hz + 0.5, s: 0.8, color: C.postWood });
      solid.push({ x: 0, y: (winY0 + winY1) / 2, z: -hz + 0.5, s: 0.8, color: C.postWood });
    }
  }

  // near end stays an open bay: chunky posts + header + wind braces climbing
  // to the arch so the cut reads as framing, not a hole
  if (wV >= 10) {
    const nearTop = Math.round(22 * scale);
    for (const dx of [-doorHalf - 0.5, doorHalf + 0.5])
      for (let y = 0.8; y <= nearTop; y += 1.5)
        solid.push({
          x: dx, y, z: hz - 0.9, s: 1.6,
          color: rand() < 0.2 ? mixColor(C.postWood, PALETTE.black, 0.15) : C.postWood,
        });
    for (let x = -doorHalf - 1.2; x <= doorHalf + 1.2; x += 1.4)
      solid.push({ x, y: nearTop + 0.7, z: hz - 0.9, s: 1.6, color: C.postWood });
    for (const dir of [-1, 1])
      for (let t = 0; t <= 2.01; t++)
        solid.push({
          x: dir * (doorHalf + 1.4 + 1.3 * t),
          y: Math.min(nearTop + 2.2 + 2.3 * t, prof(dir * (doorHalf + 1.4 + 1.3 * t)) - 1),
          z: hz - 0.9, s: 1.1, color: T.galvDark,
        });
  }

  // --- in-ground bed hint ------------------------------------------------------
  // Two tilled strips with furrow shading, young crop specks, and a raked
  // gravel path between them (block scale grows with the canvas so huge
  // tunnels stay inside the voxel budget).
  if (wV >= 26) {
    const bedSt = wV > 300 ? 6 : wV > 160 ? 4 : 2;
    for (const [b0, b1] of [[0.22, 0.62], [-0.62, -0.22]] as Array<[number, number]>) {
      const xa = Math.min(hx * b0, hx * b1);
      const xb = Math.max(hx * b0, hx * b1);
      for (let x = xa; x <= xb; x += bedSt)
        for (let z = -hz + 4; z <= hz - 4; z += bedSt)
          solid.push({
            x, y: bedSt * 0.44, z, s: bedSt * 1.05,
            color: Math.floor(x / Math.max(1.4, bedSt * 0.7)) % 2 === 0
              ? PALETTE.soilDark
              : weighted([[PALETTE.soil, 0.55], [PALETTE.mulch, 0.3], [PALETTE.soilLight, 0.15]], rand()),
          });
      const specks = Math.min(14, Math.round(dV / 8));
      for (let i = 0; i < specks; i++) {
        const side = b0 < 0 ? -1 : 1;
        solid.push({
          x: side * (0.24 + rand() * 0.36) * hx,
          y: bedSt * 0.44 + bedSt * 0.55,
          z: -hz + 5 + rand() * (dV - 10),
          s: 0.6,
          color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leaf,
        });
      }
    }
    // raked path between the beds
    for (let z = -hz + 4; z <= hz - 4; z += 4)
      solid.push({
        x: (rand() * 2 - 1) * hx * 0.18, y: 0.55, z,
        s: 0.7,
        color: weighted([[PALETTE.gravel, 0.55], [PALETTE.gravelDark, 0.45]], rand()),
      });
  }

  // duct-tape repair patches on the fixed far film (handcrafted wear);
  // skipped on tiny canvases where the film has no room for them
  if (dV >= 14) {
    for (let i = 0; i < 3; i++) {
      const px = -(0.3 + rand() * 0.5) * hx;
      const pz = Math.min(-hz + 6 + rand() * Math.max(1, dV - 12), hz - 1.5);
      const py = q(prof(px) - sagAt(pz)) + 0.12;
      solid.push({ x: px, y: py, z: pz, s: 1.5, color: TAPE });
      solid.push({ x: px + 1.1, y: py - 0.15, z: pz + 0.6, s: 1.0, color: TAPE_DARK });
    }
  }

  return group([
    solidMesh(solid),
    paneMesh(film, 0.32, PALETTE.polyFilm),
    paneMesh(fold, 0.42, T.filmRoll),
    paneMesh(glaze, 0.35, T.glassPane),
  ]);
}

// ---------------------------------------------------------------------------
// Cold frame — low timber box with proud corner posts and a glazed, pitched
// lid propped open on a stick. The shell stays shallow so the protected-bed
// archetype reads differently from a glasshouse.
// ---------------------------------------------------------------------------

export function makeColdFrameShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5402);
  const solid: Voxel[] = [];
  const glass: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // The saved usable height drives the whole shallow profile: the timber
  // wall keeps its default ~45% share and the glazed lid rises
  // proportionally so the lid top lands on the requested height.
  const explicitH = explicitHeightVoxels(spec, 3);
  const wallH = explicitH !== null
    ? Math.max(1.5, Math.round(explicitH * 0.45))
    : Math.max(1.5, Math.round(4 * scale));
  const lidRise = explicitH !== null ? Math.max(1, explicitH - wallH) : 5 * scale;
  const hingeY = wallH + lidRise; // high back edge (hinged)
  const frontY = wallH + Math.max(1.1, lidRise * 0.35); // propped low front edge
  const lidY = (x: number): number => hingeY + (frontY - hingeY) * ((x + hx) / Math.max(1, wV));
  // lattice scale: the full-lid glazing grid needs coarser cubes on big
  // canvases to keep the merged geometry inside the vertex budget
  const st = wV * dV > 60000 ? 4 : wV * dV > 15000 ? 3 : 1.8;
  // block centers clamp so no cube edge leaves the requested footprint by
  // more than ~half a voxel, whatever lattice step the canvas forced
  const fitX = (x: number): number => Math.max(-hx - 0.45 + st / 2, Math.min(x, hx + 0.45 - st / 2));
  const fitZ = (z: number): number => Math.max(-hz - 0.45 + st / 2, Math.min(z, hz + 0.45 - st / 2));

  // rich two-tone timber, PALETTE-derived
  const wood = mixColor(PALETTE.wood, PALETTE.woodDark, 0.25);
  const woodCap = mixColor(wood, PALETTE.cream, 0.12);
  const woodDeep = mixColor(wood, PALETTE.black, 0.18);

  // --- proud corner posts (sawn caps, bases biting into grade) ---------------
  const postX = hx - 0.55;
  const postZ = hz - 0.55;
  for (const [px, pz] of [
    [-postX, -postZ], [postX, -postZ], [-postX, postZ], [postX, postZ],
  ] as Array<[number, number]>) {
    for (let y = 0.5; y <= wallH + 0.4; y += 1.2)
      solid.push({ x: px, y, z: pz, s: 1.7, color: rand() < 0.15 ? woodDeep : C.postWood });
    solid.push({ x: px, y: wallH + 0.45, z: pz, s: 1.4, color: PALETTE.plankLight });
  }

  // --- timber wall panels between the posts ----------------------------------
  // Per-run tone variation + saw-cut end-grain hints at the plank ends; the
  // cap course is a lighter worn board. Front/back runs include the corners;
  // side runs stop short so no two cubes overlap exactly.
  const panelIn = 0.75;
  for (let y = 0.8; y <= wallH + 0.01; y += st) {
    const capRow = y + st / 2 >= wallH - 0.3;
    const runTone = Math.round(y / st) % 2 === 0 ? wood : mixColor(wood, PALETTE.woodDark, 0.4);
    for (let x = -hx + panelIn; x <= hx - panelIn + 0.01; x += st) {
      const end = x <= -hx + panelIn + st * 0.75 || x >= hx - panelIn - st * 0.75;
      const c = capRow ? woodCap : end && rand() < 0.3 ? SAWN_END : runTone;
      solid.push({ x: fitX(x), y, z: fitZ(-(hz - panelIn)), s: st, color: c });
      solid.push({ x: fitX(x), y, z: fitZ(hz - panelIn), s: st, color: c });
    }
    for (let z = -hz + panelIn + st; z <= hz - panelIn - st + 0.01; z += st) {
      const end = z <= -hz + panelIn + st * 1.75 || z >= hz - panelIn - st * 1.75;
      const c = capRow ? woodCap : end && rand() < 0.3 ? SAWN_END : runTone;
      solid.push({ x: fitX(-(hx - panelIn)), y, z: fitZ(z), s: st, color: c });
      solid.push({ x: fitX(hx - panelIn), y, z: fitZ(z), s: st, color: c });
    }
  }

  // --- tilled bed hint inside --------------------------------------------------
  const soilSt = wV * dV > 60000 ? st * 1.5 : st;
  const inset = 1.35;
  const soilTop = wallH - 0.7;
  // soil blocks are bigger than st (st*1.5 lattice), so they need their own
  // size-aware clamp — the fitX/fitZ allowance assumes st-sized block edges
  const soilHalf = (soilSt * 1.02) / 2;
  const soilFit = (v: number, half: number): number =>
    Math.max(-half - 0.45 + soilHalf, Math.min(v, half + 0.45 - soilHalf));
  for (let x = -hx + inset; x <= hx - inset + 0.01; x += soilSt)
    for (let z = -hz + inset; z <= hz - inset + 0.01; z += soilSt)
      solid.push({
        x: soilFit(x, hx), y: soilTop, z: soilFit(z, hz), s: soilSt * 1.02,
        color: Math.floor(x / Math.max(1.2, soilSt * 0.6)) % 2 === 0
          ? PALETTE.soilDark
          : weighted([[PALETTE.soil, 0.55], [PALETTE.mulch, 0.28], [PALETTE.soilLight, 0.17]], rand()),
      });
  // hardening-off seedlings pushing through
  const sprouts = Math.max(2, Math.min(12, Math.round((wV * dV) / 45)));
  for (let i = 0; i < sprouts; i++) {
    const sx = (rand() * 2 - 1) * Math.max(0.5, hx - inset - 0.6);
    const sz = (rand() * 2 - 1) * Math.max(0.5, hz - inset - 0.6);
    solid.push({ x: sx, y: soilTop + soilSt * 0.55, z: sz, s: 0.55, color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leaf });
    solid.push({ x: sx, y: soilTop + soilSt * 0.55 + 0.4, z: sz, s: 0.3, color: PALETTE.stem });
  }

  // --- glazed lid: wooden rails under translucent panes -----------------------
  // Hinged high along the back (-X), propped open at the front (+X) so the
  // gap and the prop stick face the showcase camera.
  const paneS = st * 1.03;
  for (let x = -hx + st / 2; x <= hx - st / 2 + 0.01; x += st)
    for (let z = -hz + st / 2; z <= hz - st / 2 + 0.01; z += st)
      glass.push({
        x: fitX(x), y: Math.round(lidY(x) * 2) / 2 - paneS / 2, z: fitZ(z),
        s: x > hx - st * 1.2 ? st * 0.62 : paneS, // thin front pane keeps the vent slot open
        color: T.glassPane,
      });
  // pitch rails following the slope on both long sides
  for (const rz of [-hz + 0.75, hz - 0.75])
    for (let x = -hx + 0.7; x <= hx - 0.7 + 0.01; x += Math.max(1.4, st * 0.7))
      solid.push({
        x: fitX(x), y: Math.round(lidY(x) * 2) / 2 + 0.5, z: fitZ(rz), s: 1.1,
        color: rand() < 0.2 ? woodDeep : C.postWood,
      });
  // hinge rail (back, high) + front rail riding the lifted edge
  for (let z = -hz + 0.8; z <= hz - 0.8 + 0.01; z += Math.max(1.4, st * 0.7))
    solid.push({ x: fitX(-hx + 0.75), y: hingeY + 0.1, z: fitZ(z), s: 1.2, color: C.postWood });
  for (let z = -hz + 0.8; z <= hz - 0.8 + 0.01; z += Math.max(1.4, st * 0.7))
    solid.push({ x: fitX(hx - 0.75), y: frontY + 0.1, z: fitZ(z), s: 1.1, color: C.postWood });
  // two cross glazing bars over the panes
  for (const bz of [-hz * 0.34, hz * 0.34])
    for (let x = -hx + 0.8; x <= hx - 0.8 + 0.01; x += Math.max(1.4, st * 0.7))
      solid.push({ x: fitX(x), y: Math.round(lidY(x) * 2) / 2 + 0.45, z: fitZ(bz), s: 0.9, color: woodCap });
  // hinge knuckles on the back rail
  for (const t of [0.18, 0.5, 0.82])
    solid.push({ x: fitX(-hx + 0.75), y: hingeY + 0.45, z: fitZ((t * 2 - 1) * (hz - 1.4)), s: 0.85, color: HINGE_IRON });
  // black pull handle on the front rail
  solid.push({ x: fitX(hx - 0.75), y: frontY + 0.5, z: 0, s: 0.55, color: PALETTE.metalDark });
  solid.push({ x: fitX(hx - 0.75), y: frontY + 0.85, z: 0, s: 0.35, color: PALETTE.metalDark });
  // prop sticks standing on the front wall, reaching the lifted lid edge
  if (wV >= 8 && lidRise >= 1.2) {
    const stickZs = wV > 40 ? [-hz * 0.35, hz * 0.35] : [hz * 0.35];
    for (const sz of stickZs) {
      const py0 = wallH - 0.25;
      const py1 = lidY(hx - 2.3) - st * 0.55;
      for (let t = 0; t <= 1.01; t += 0.5)
        solid.push({
          x: fitX(hx - 1.0 - 1.3 * t),
          y: py0 + (py1 - py0) * t,
          z: fitZ(sz), s: 0.85,
          color: rand() < 0.3 ? mixColor(PALETTE.woodLight, PALETTE.wood, 0.4) : C.postWoodLight,
        });
    }
  }

  return group([solidMesh(solid), paneMesh(glass, 0.3, T.glassPane)]);
}
