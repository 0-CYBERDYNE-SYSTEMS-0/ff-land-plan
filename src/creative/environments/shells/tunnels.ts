/**
 * Tunnel shells — hoophouse quonset tunnel + cold frame (A4, protected beds).
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 *
 * Craft contract (MISSION-ENVIRONMENTS-CRAFT): the tunnel reads as a real
 * high-tunnel build — one continuous poly sheet scalloping with deliberate
 * per-bay sag between galvanized hoops, ribs and purlins kept UNDER the skin,
 * wiggle-wire lock channels on weathered baseboards, knee-braced hoop legs
 * that bite into soil, a plank end wall with a z-braced door (strap hinges,
 * handle, lintel, gable window), ground pegs, and a roll-up vent that reads
 * as film rolled onto an unbroken bar + gathered bundle, not a hole. The
 * film carries baked sun/shade vertex tints (warm on the key-light flank,
 * cool on the shaded flank) and sits at 0.55 opacity so the interior reads
 * as a faint hoop silhouette, never brown blotches. The cold frame gets
 * proud corner posts, rich two-tone timber with saw-cut end-grain hints,
 * continuous wooden glazing members riding the pitch, a propped lid with a
 * readable shadow slot, and a warm furrow-banded bed that reads from above.
 * Deterministic: seeded rng only, 1 voxel = 10 cm, ground plane y = 0.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, buildVoxelGeometry, group, mixColor, rng } from '@/creative/voxel';
import { C, plankTone, weighted } from '../../structures/shared';
import { T, glowMesh, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, type ShellSpec } from './spec';

// --- local tones (PALETTE-derived at module load — deterministic) -----------
const TAPE = mixColor(PALETTE.woolWhite, PALETTE.metal, 0.5); // duct-tape silver
const TAPE_DARK = mixColor(PALETTE.metal, PALETTE.gravelDark, 0.35);
const HINGE_IRON = mixColor(PALETTE.ironDark, PALETTE.black, 0.3);
const KNUCKLE = mixColor(PALETTE.iron, PALETTE.metal, 0.4); // light steel hardware (cold frame)
const SAWN_END = mixColor(PALETTE.plankLight, PALETTE.gravelDark, 0.25); // cut grain

/**
 * Translucent pane mesh that KEEPS per-voxel vertex tints — kit.paneMesh
 * flattens to one material tint, and the tunnel skins here carry a baked
 * sun/shade mood, so they need vertexColors. Local to this file by the
 * fan-out policy (kit.ts frozen).
 */
function tintedPaneMesh(voxels: Voxel[], opacity: number): THREE.Mesh {
  return new THREE.Mesh(
    buildVoxelGeometry(voxels),
    new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false }),
  );
}

// ---------------------------------------------------------------------------
// Hoophouse — 3.2 m quonset hoop arcs on visible braced legs, one continuous
// poly film sheet with per-bay sag, wiggle-wire lock channels, weathered
// plank end wall with a z-braced door, in-ground bed hint (A4). Gothic-ish
// profile: rounded crown, straightened shoulder, film down into the lock
// channel on the fixed side and rolled onto a bar on the vent side.
// ---------------------------------------------------------------------------

export function makeHoophouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5401);
  const solid: Voxel[] = [];
  const glaze: Voxel[] = []; // glass-toned panes (gable window)
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Arch peak tracks the saved usable height when present; legs stay ~30%
  // of the peak (matching the default 10/32 ratio) and the roll-up line
  // keeps its default ~41% share so the film still rolls open.
  const peakH = explicitHeightVoxels(spec, 6);
  const peak = peakH ?? Math.max(6, Math.round(32 * scale));
  const legH = peakH !== null ? Math.max(3, Math.round(peak * 0.31)) : Math.max(3, Math.round(10 * scale));
  const rollY = peakH !== null ? Math.max(4, Math.round(peak * 0.406)) : Math.max(4, Math.round(13 * scale));
  const hasWall = wV >= 10;
  // quonset profile: straight legs then a half-ellipse to the peak
  const prof = (x: number): number =>
    legH + (peak - legH) * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2));

  // lattice scale for the frame elements; big canvases need coarser cubes to
  // stay in budget
  const st = wV * dV > 60000 ? 4 : wV * dV > 30000 ? 3 : 2;

  // hoop rib lines; the film sags between them and pinches taut on them.
  // Ribs spread evenly inside a canvas-safe inset so tiny footprints never
  // push a hoop past the requested depth.
  const ribStep = Math.max(12, Math.round(dV / 14));
  const ribInset = Math.min(4, hz * 0.4);
  const nRibs = Math.max(2, Math.floor((dV - 2 * ribInset) / ribStep) + 1);
  const ribZs: number[] = [];
  for (let i = 0; i < nRibs; i++)
    ribZs.push(nRibs === 1 ? 0 : -hz + ribInset + (i * (2 * (hz - ribInset))) / (nRibs - 1));
  const ribGap = nRibs > 1 ? ribZs[1] - ribZs[0] : dV;
  const sagMax = Math.max(0.9, st * 0.5);
  const sagAt = (z: number): number => {
    let d = ribGap;
    for (const rz of ribZs) d = Math.min(d, Math.abs(z - rz));
    const u = Math.min(1, (2 * d) / ribGap); // 0 at a hoop → 1 mid-bay
    return sagMax * 0.5 * (1 - Math.cos(Math.PI * u));
  };

  // --- poly film skin -------------------------------------------------------
  // ONE continuous single-layer pane sheet (round-2 fix 1+2): overlapping
  // translucent cubes double up at every seam and flicker, so the skin is a
  // grid of flat, edge-sharing patches — exactly one film layer everywhere.
  // The arch is a chord strip per column, the sag a smooth per-bay scallop
  // between taut hoop lines, and the sun/shade mood is baked per vertex.
  // Cross-section path: channel skirt (fixed far side) → arch chords →
  // gathered curtain dropping onto the roll bar (vent side).
  const channelTop = 2.3; // film tucks into the wiggle-wire channel
  const xFar = -hx + 0.8; // far skirt plane ≈ baseboard lock-channel line
  const chanBot = channelTop + 0.1;
  // roll-up geometry: the bar sits where the profile crosses the roll line;
  // the sheet runs past it to rollTarget, then the curtain drops to the tube
  const xC = hx * Math.sqrt(Math.max(0, 1 - ((rollY - legH) / Math.max(1, peak - legH)) ** 2));
  const xBar = Math.max(1, xC - 0.4);
  const rollFrac = Math.min(0.999, Math.max(0, (rollY + 1.4 - legH) / Math.max(1, peak - legH)));
  const xRoll = Math.min(hx - 0.3, Math.max(xFar + 2, hx * Math.sqrt(1 - rollFrac * rollFrac)));
  const barS = Math.min(1.6, Math.max(1.3, st * 0.5));
  const barY = rollY - 0.85; // bar top ≈ rollY − 0.1 → one deliberate vent band below

  // film vertex mood: brightened base so the interior reads as a faint hoop
  // silhouette (not brown blotches); warm sand cast on the key-light (+X)
  // flank, cool cast on the shaded flank, ridge catch, darkened creases
  const filmBase = mixColor(PALETTE.polyFilm, PALETTE.white, 0.3);
  const filmTint = (x: number, foldW: number): number => {
    let c = filmBase;
    const u = x / Math.max(1, hx);
    if (u > 0) {
      // W2: visible amber catch on the low-sun flank — the 0.17 sand cap
      // read as overcast-grey at diorama distance (W2-CRIT-R2 hoophouse)
      c = mixColor(c, PALETTE.sand, 0.08 + 0.24 * u);
      if (u > 0.6) c = mixColor(c, PALETTE.flowerYellow, (u - 0.6) * 0.5);
    }
    else c = mixColor(c, PALETTE.glassDim, 0.05 + 0.14 * -u);
    if (Math.abs(x) < 3) c = mixColor(c, PALETTE.white, 0.18 * (1 - Math.abs(x) / 3));
    if (foldW > 0) c = mixColor(c, T.filmRoll, foldW);
    return c;
  };

  // cross-section path points: {x, y, fold crease weight, sag damping}
  type PathPt = { x: number; y: number; fold: number; sagF: number; gather: boolean };
  const path: PathPt[] = [
    { x: xFar, y: chanBot, fold: 0.5, sagF: 0.15, gather: false }, // skirt foot in the lock channel
    { x: xFar, y: prof(xFar), fold: 0.35, sagF: 1, gather: false }, // eave fold onto the arch
  ];
  const nArch = Math.min(22, Math.max(7, Math.round((xRoll - xFar) / 2.2)));
  for (let i = 1; i <= nArch; i++) {
    const x = xFar + ((xRoll - xFar) * i) / nArch;
    path.push({ x, y: prof(x), fold: i === nArch ? 0.3 : 0, sagF: 1, gather: false });
  }
  path.push({
    x: Math.min(hx - 0.05, xBar + 0.35), y: barY + barS * 0.55 + 0.1,
    fold: 0.55, sagF: 0.25, gather: true,
  });

  // z rows: even sampling merged with the hoop lines so the sheet pinches
  // taut exactly on each rib (bounded, computed counts only)
  const z0 = -hz + 0.5;
  const z1 = hz - 0.5;
  const nz = Math.min(110, Math.max(2, Math.round((z1 - z0) / Math.max(2.2, st))));
  const rowZs: number[] = [];
  for (let i = 0; i <= nz; i++) rowZs.push(z0 + ((z1 - z0) * i) / nz);
  for (const rz of ribZs) if (rz > z0 + 0.3 && rz < z1 - 0.3) rowZs.push(rz);
  rowZs.sort((a, b) => a - b);
  const rows: number[] = [];
  for (const z of rowZs) if (rows.length === 0 || z - rows[rows.length - 1] > 0.2) rows.push(z);

  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const cTmp = new THREE.Color();
  for (let pi = 0; pi < path.length; pi++) {
    const p = path[pi];
    for (let zi = 0; zi < rows.length; zi++) {
      const z = rows[zi];
      const sag = sagAt(z) * p.sagF;
      const gx2 = p.gather ? Math.sin(z * 0.9) * 0.15 : 0; // gathered curtain wobble
      pos.push(p.x + gx2, p.y - sag, z);
      cTmp.set(filmTint(p.x, p.fold));
      col.push(cTmp.r, cTmp.g, cTmp.b);
    }
  }
  const R = rows.length;
  for (let pi = 0; pi < path.length - 1; pi++)
    for (let zi = 0; zi < R - 1; zi++) {
      const a = pi * R + zi;
      const b = (pi + 1) * R + zi;
      const c = (pi + 1) * R + zi + 1;
      const d = pi * R + zi + 1;
      idx.push(a, b, d, b, c, d);
    }
  const filmGeo = new THREE.BufferGeometry();
  filmGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  filmGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  filmGeo.setIndex(idx);
  filmGeo.computeVertexNormals();
  const filmMesh = new THREE.Mesh(
    filmGeo,
    new THREE.MeshLambertMaterial({
      vertexColors: true, transparent: true, opacity: 0.58,
      depthWrite: false, side: THREE.DoubleSide,
    }),
  );

  // --- roll-up side hardware -------------------------------------------------
  // Continuous roll-bar tube + gathered-film bundle along the whole edge:
  // scattered lumps read as a missing-film hole; the bundle wraps the bar's
  // upper half so the dark tube peeks beneath the roll (film rolled ONTO
  // hardware, round-2 fix 3), with the tube tips peeking past the roll ends.
  const rollEdge = (v: number, s: number, half: number): number =>
    Math.max(-half - 0.45 + s / 2, Math.min(v, half + 0.45 - s / 2));
  const barPitch = Math.max(1.1, st * 0.45);
  const barN = Math.max(1, Math.round((2 * hz - 1.4) / barPitch));
  for (let i = 0; i < barN; i++)
    solid.push({
      x: rollEdge(xBar + 0.3, barS, hx),
      y: barY,
      z: rollEdge(-hz + 0.7 + ((i + 0.5) * (2 * hz - 1.4)) / barN, barS, hz),
      s: barS,
      color: i % 9 === 4 ? T.galvDark : PALETTE.metalDark,
    });
  const bunS = Math.min(2.2, Math.max(1.6, st * 0.62));
  const bunN = Math.max(1, Math.round((2 * hz - 2.4) / (bunS * 0.78)));
  for (let i = 0; i < bunN; i++) {
    const bz = -hz + 1.2 + ((i + 0.5) * (2 * hz - 2.4)) / bunN;
    const wob = Math.sin(bz * 0.9) * 0.22; // gathered film is never a clean tube
    solid.push({
      x: rollEdge(xBar + 0.45 + wob * 0.4, bunS, hx),
      y: barY + 0.35 + wob,
      z: rollEdge(bz, bunS, hz),
      s: bunS,
      color: i % 5 === 2 ? T.filmRoll : i % 7 === 3 ? mixColor(PALETTE.polyFilm, T.filmRoll, 0.4) : PALETTE.polyFilm,
    });
  }

  // --- galvanized hoop ribs ---------------------------------------------------
  // Chunky tubes UNDER the film whose crest rides the same capped staircase
  // as the skin (kissing it from inside), legs down to grade with soil bite
  // mounds, knee braces at the leg-arch junction.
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
      // crest kisses the film sheet from inside (sheet rides prof − sag)
      const cy = Math.round((prof(x) - sagAt(z) - 0.18 - ribS / 2) * 2) / 2;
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
      const cy0 = Math.round((prof(lx) - sagAt(z) - 0.18 - ribS / 2) * 2) / 2;
      for (let y = cy0 - ribS; y > ribS * 0.5 + 0.06; y -= ribS)
        solid.push({ x: lx, y, z, s: ribS, color: ribTone() });
      solid.push({
        x: lx, y: ribS * 0.5 + 0.03, z, s: ribS,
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
  const pzPitch = Math.max(1.15, st * 0.55);
  const pzS = pzPitch * 1.08; // continuous tube runs, not bead chains
  const runN = Math.max(1, Math.round((2 * hz - 4) / pzPitch));
  const runZ = (i: number): number =>
    Math.max(-hz + 0.5, Math.min(-hz + 2 + ((i + 0.5) * (2 * hz - 4)) / runN, hz - 0.5));
  for (const px of [-hx * 0.62, -hx * 0.25, hx * 0.25, hx * 0.62])
    for (let i = 0; i < runN; i++)
      solid.push({
        x: px,
        y: Math.round((prof(px) - sagAt(runZ(i)) - 0.95) * 2) / 2,
        z: runZ(i), s: pzS, color: T.galvDark,
      });
  for (let i = 0; i < runN; i++)
    solid.push({ x: 0, y: peak - 1.35, z: runZ(i), s: pzS * 1.05, color: T.galvDark });

  // --- wooden baseboards + wiggle-wire lock channels + ground pegs -----------
  const boardX = hx - 0.75;
  const boardZ = (z: number): number =>
    Math.max(-hz - 0.45 + 1.01, Math.min(z, hz + 0.45 - 1.01)); // s=2.02 boards
  for (let z = -hz; z <= hz; z += 2) {
    // per-run weathering so each ~2.2 m plank segment reads as its own board
    const seg = Math.floor((z + hz) / 22) % 2 === 0
      ? C.postWood
      : mixColor(C.postWood, PALETTE.wood, 0.35);
    const c = rand() < 0.18 ? mixColor(seg, PALETTE.black, 0.22) : seg;
    solid.push({ x: -boardX, y: 0.75, z: boardZ(z), s: 2.02, color: c });
    solid.push({ x: boardX, y: 0.75, z: boardZ(z), s: 2.02, color: c });
  }
  // U-channel on the board top + alternating zig wire that bites the skirt
  for (let z = -hz + 0.5; z <= hz - 0.5; z += 1) {
    const zig = Math.floor(z * 1.25) % 2 === 0 ? 0.18 : -0.18;
    solid.push({ x: -boardX, y: 1.82, z, s: 1.02, color: PALETTE.metalDark });
    solid.push({ x: boardX, y: 1.82, z, s: 1.02, color: PALETTE.metalDark });
    solid.push({ x: -boardX + zig, y: 2.12, z, s: 0.46, color: PALETTE.metal });
    solid.push({ x: boardX - zig, y: 2.12, z, s: 0.46, color: PALETTE.metal });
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
        solid.push({ x, y: prof(x) - 0.55, z: ez, s: 1.45, color: C.postWood });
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
        solid.push({ x, y: ry, z: -hz + 0.15, s: 1.2, color: brace });
    for (let t = 0; t <= 1.01; t += 0.18)
      solid.push({
        x: -doorHalf + 0.2 + (2 * doorHalf - 0.4) * t,
        y: 1.8 + (doorCut - 3.6) * t,
        z: -hz + 0.15, s: 1.0, color: brace,
      });
    // strap hinges off the left post + hinge knuckles on the frame
    for (const hy of [doorCut * 0.22, doorCut * 0.72]) {
      for (let x = -doorHalf - 0.4; x <= -doorHalf + 2.6; x += 0.9)
        solid.push({ x, y: hy, z: -hz - 0.02, s: 0.95, color: HINGE_IRON });
      solid.push({ x: -doorHalf - 0.55, y: hy, z: -hz + 0.7, s: 0.9, color: HINGE_IRON });
    }
    // black thumb-latch handle
    solid.push({ x: doorHalf - 0.6, y: doorCut * 0.5, z: -hz - 0.15, s: 0.5, color: PALETTE.metalDark });
    solid.push({ x: doorHalf - 0.6, y: doorCut * 0.5 + 0.7, z: -hz - 0.15, s: 0.35, color: PALETTE.metalDark });
    // 4-pane gable window with cross mullions
    if (winY1 - winY0 >= 3) {
      for (const wx of [-2.4, 2.4])
        for (let y = winY0 - 0.6; y <= winY1 + 0.6; y += 1.3)
          solid.push({ x: wx, y, z: -hz + 0.6, s: 1.35, color: C.postWood });
      for (let x = -2.4; x <= 2.4; x += 1.2) {
        solid.push({ x, y: winY0 - 0.8, z: -hz + 0.6, s: 1.25, color: C.postWood });
        solid.push({ x, y: winY1 + 0.8, z: -hz + 0.6, s: 1.25, color: C.postWood });
      }
      for (let x = -1.8; x <= 1.8; x += 1.3)
        for (let y = winY0; y <= winY1; y += 1.4)
          glaze.push({ x, y: y + 0.5, z: -hz + 0.8, s: 1.45, color: T.glassPane });
      for (let y = winY0; y <= winY1; y += 0.85)
        solid.push({ x: 0, y, z: -hz + 0.5, s: 0.85, color: C.postWood });
      solid.push({ x: 0, y: (winY0 + winY1) / 2, z: -hz + 0.5, s: 0.8, color: C.postWood });
    }
  }

  // near end stays an open bay: chunky posts + header + wind braces climbing
  // to the arch so the cut reads as framing, not a hole
  if (hasWall) {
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
  // tunnels stay inside the voxel budget). A faint warm pool tints the beds
  // under the ridge — baked vertex warmth, no lights.
  if (wV >= 26) {
    const bedSt = wV > 300 ? 6 : wV > 160 ? 4 : 2;
    for (const [b0, b1] of [[0.22, 0.62], [-0.62, -0.22]] as Array<[number, number]>) {
      const xa = Math.min(hx * b0, hx * b1);
      const xb = Math.max(hx * b0, hx * b1);
      for (let x = xa; x <= xb; x += bedSt)
        for (let z = -hz + 4; z <= hz - 4; z += bedSt) {
          let c = Math.floor(x / Math.max(1.4, bedSt * 0.7)) % 2 === 0
            ? PALETTE.soilDark
            : weighted([[PALETTE.soil, 0.55], [PALETTE.mulch, 0.3], [PALETTE.soilLight, 0.15]], rand());
          if (Math.abs(x) < hx * 0.3) c = mixColor(c, PALETTE.sand, 0.2); // ridge light pool
          solid.push({ x, y: bedSt * 0.44, z, s: bedSt * 1.05, color: c });
        }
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
      const py = prof(px) - sagAt(pz) + 0.18; // kisses the film sheet from outside
      solid.push({ x: px, y: py, z: pz, s: 1.5, color: TAPE });
      solid.push({ x: px + 1.1, y: py - 0.15, z: pz + 0.6, s: 1.0, color: TAPE_DARK });
    }
  }

  return group([
    solidMesh(solid),
    filmMesh, // one continuous translucent film sheet (vertex sun/shade tints)
    paneMesh(glaze, 0.4, T.glassPane),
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
  const glowRidge: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // The saved usable height drives the whole shallow profile: the front wall
  // keeps its default ~45% share and the glazed lid rises proportionally.
  const explicitH = explicitHeightVoxels(spec, 3);
  const wallH = explicitH !== null
    ? Math.max(1.5, Math.round(explicitH * 0.45))
    : Math.max(1.5, Math.round(4 * scale));
  const lidRise = explicitH !== null ? Math.max(1, explicitH - wallH) : 5 * scale;
  // lattice scale: the full-lid glazing grid needs coarser cubes on big
  // canvases to keep the merged geometry inside the vertex budget
  const st = wV * dV > 60000 ? 4 : wV * dV > 15000 ? 3 : 1.8;
  // block centers clamp so no cube edge leaves the requested footprint by
  // more than ~half a voxel, whatever lattice step the canvas forced
  const fitX = (x: number): number => Math.max(-hx - 0.45 + st / 2, Math.min(x, hx + 0.45 - st / 2));
  const fitZ = (z: number): number => Math.max(-hz - 0.45 + st / 2, Math.min(z, hz + 0.45 - st / 2));
  const q2 = (v: number): number => Math.round(v * 2) / 2;
  // cap-course geometry (top edge of the wall) drives the slot and back rise
  const capRows = Math.max(1, Math.floor((wallH + 0.01 - 0.8) / st) + 1);
  const capTopEff = 0.8 + (capRows - 1) * st + st / 2;
  // Real cold-frame anatomy (round-3): the BACK wall rises to seat the lid's
  // hinge edge — closed at the hinge, zero daylight slivers — while the lid
  // slopes down to the front and is PROPPED there: open air between the
  // front cap and the lifted glass edge. Closed at the hinge, open at the
  // front, never a floating slab.
  const backRise = Math.max(1.5, lidRise * 0.72);
  const nExt = Math.max(1, Math.ceil(backRise / st));
  const backTop = capTopEff + nExt * st; // top edge of the raised back course
  const paneS = st * 1.03;
  const thinH = st * 0.62;
  const slotAir = 1.0; // open-air gap under the lifted front pane
  const lidFront = capTopEff + slotAir + thinH; // glass top line at the front
  const lidHinge = backTop - 0.75 + paneS; // glass seats 0.75 into the back course
  const lidTop = (x: number): number => lidHinge + (lidFront - lidHinge) * ((x + hx) / Math.max(1, wV));

  // rich two-tone timber, PALETTE-derived
  const wood = mixColor(PALETTE.wood, PALETTE.woodDark, 0.25);
  const woodCap = mixColor(wood, PALETTE.cream, 0.12);
  // r10: wall cap course unified with the corner-post walnut (the cream-
  // lifted cap read as a bleached band against the warm browns — CRIT-R9)
  const capTone = mixColor(C.postWood, wood, 0.3);
  const woodDeep = mixColor(wood, PALETTE.black, 0.18);
  const slotShadow = mixColor(woodCap, PALETTE.black, 0.32); // AO band under the vent gap
  const lipLight = mixColor(PALETTE.plankLight, PALETTE.flowerYellow, 0.25); // sunlit inner lip

  // --- proud corner posts; the hinge-side pair climbs with the back rise ----
  const postX = hx - 0.55;
  const postZ = hz - 0.55;
  for (const [px, pz] of [
    [-postX, -postZ], [postX, -postZ], [-postX, postZ], [postX, postZ],
  ] as Array<[number, number]>) {
    const postTop = px < 0 ? backTop + 0.4 : wallH + 0.4;
    for (let y = 0.5; y <= postTop; y += 1.2)
      solid.push({ x: px, y, z: pz, s: 1.7, color: rand() < 0.15 ? woodDeep : C.postWood });
    solid.push({ x: px, y: postTop + 0.05, z: pz, s: 1.4, color: PALETTE.plankLight });
  }

  // --- timber wall panels between the posts ----------------------------------
  // Per-run tone variation + saw-cut end-grain hints at the plank ends. The
  // front (+X) cap carries the FULL slot-shadow band (the propped lid casts
  // it) and its upper field catches warm sun through the vent; the long-wall
  // caps darken toward the front corners to wrap the shadow around.
  const panelIn = 0.75;
  for (let y = 0.8; y <= wallH + 0.01; y += st) {
    const capRow = y + st / 2 >= wallH - 0.3;
    const runTone = Math.round(y / st) % 2 === 0 ? wood : mixColor(wood, PALETTE.woodDark, 0.4);
    // r9: calmer sun-field — the 0.16 sand lift bleached the front upper
    // wall into a muddy band; keep just a hint of warmth
    const fieldF = y > wallH - st * 1.3 ? mixColor(runTone, PALETTE.sand, 0.08) : runTone;
    for (let x = -hx + panelIn; x <= hx - panelIn + 0.01; x += st) {
      const end = x <= -hx + panelIn + st * 0.75 || x >= hx - panelIn - st * 0.75;
      const c = capRow
        ? x > hx - st * 2.4 ? slotShadow : rand() < 0.12 ? mixColor(capTone, PALETTE.black, 0.15) : capTone
        : end && rand() < 0.3 ? SAWN_END : runTone;
      solid.push({ x: fitX(x), y, z: fitZ(-(hz - panelIn)), s: st, color: c });
      solid.push({ x: fitX(x), y, z: fitZ(hz - panelIn), s: st, color: c });
    }
    for (let z = -hz + panelIn + st; z <= hz - panelIn - st + 0.01; z += st) {
      const end = z <= -hz + panelIn + st * 1.75 || z >= hz - panelIn - st * 1.75;
      solid.push({
        x: fitX(-(hx - panelIn)), y, z: fitZ(z), s: st,
        color: capRow ? (rand() < 0.12 ? mixColor(capTone, PALETTE.black, 0.15) : capTone) : end && rand() < 0.3 ? SAWN_END : runTone,
      });
      solid.push({
        x: fitX(hx - panelIn), y, z: fitZ(z), s: st,
        color: capRow ? slotShadow : end && rand() < 0.3 ? SAWN_END : fieldF,
      });
    }
  }

  // --- hinge-side back rise: courses closing the daylight gap ----------------
  const yLast = 0.8 + (capRows - 1) * st;
  for (let k = 1; k <= nExt; k++) {
    const y = yLast + k * st;
    for (let z = -hz + panelIn; z <= hz - panelIn + 0.01; z += st)
      solid.push({
        x: fitX(-(hx - panelIn)), y, z: fitZ(z), s: st,
        color: k === nExt ? woodCap : rand() < 0.2 ? mixColor(wood, PALETTE.woodDark, 0.4) : wood,
      });
  }

  // sunlit inner lip along the front wall: the open vent reads as casting
  // light onto the wall's inner top edge (round-3 defect 2)
  const lipStep = Math.max(1.1, st * 0.85);
  const lipS = lipStep * 1.05;
  const lipN = Math.max(1, Math.round((2 * (hz - panelIn)) / lipStep));
  for (let i = 0; i < lipN; i++)
    solid.push({
      x: fitX(hx - panelIn - 0.85), y: capTopEff - 0.45,
      z: fitZ(-(hz - panelIn) + ((i + 0.5) * (2 * (hz - panelIn))) / lipN),
      s: lipS,
      color: i % 4 === 2 ? mixColor(lipLight, PALETTE.sand, 0.3) : lipLight,
    });

  // --- tilled bed hint inside --------------------------------------------------
  // Warm two-tone furrow rows running the bed length so the bed reads from
  // directly above through the lid, with a sun pool glowing through the
  // front panes (round-3 value moment).
  const soilSt = wV * dV > 60000 ? st * 1.5 : st;
  const inset = 1.35;
  const soilTop = wallH - 0.5;
  // soil blocks are bigger than st (st*1.5 lattice), so they need their own
  // size-aware clamp — the fitX/fitZ allowance assumes st-sized block edges
  const soilHalf = (soilSt * 1.02) / 2;
  const soilFit = (v: number, half: number): number =>
    Math.max(-half - 0.45 + soilHalf, Math.min(v, half + 0.45 - soilHalf));
  const furrowLight = mixColor(PALETTE.soilLight, PALETTE.sand, 0.45);
  const furrowDark = mixColor(PALETTE.soilDark, PALETTE.soil, 0.25); // deeper shadow rows
  // r12: the sun-pool's center and radii carry a one-shot rng offset so the
  // pool's EDGES move — per-cube radius jitter alone left the ellipse
  // footprint (and its ruler-straight quantized edge runs) byte-stable
  // (CRIT-R11 polish)
  const poolCx = hx * 0.72 + (rand() - 0.5) * 2.4;
  const poolCz = (rand() - 0.5) * 1.6;
  const poolRx = Math.max(1, hx * 0.38) * (0.85 + rand() * 0.35);
  const poolRz = Math.max(1, hz * 0.7) * (0.85 + rand() * 0.35);
  for (let x = -hx + inset; x <= hx - inset + 0.01; x += soilSt)
    for (let z = -hz + inset; z <= hz - inset + 0.01; z += soilSt) {
      // furrow rows band along the bed length (x): alternating warm light /
      // dark ridges readable straight down through the lid
      const band = Math.floor((z - (-hz + inset)) / soilSt + 0.0001) % 2 === 0
        ? furrowLight
        : furrowDark;
      let c = rand() < 0.1 ? mixColor(band, PALETTE.mulch, 0.3) : band;
      // r5: the warm soil pool is the piece's value moment — pushed hard
      // (bright sand core) so it reads THROUGH the 0.34 glass from above.
      // r10: rng-jittered radius and strength so the wash reads as sunlight
      // falling on soil, not a grid-aligned decal (CRIT-R9 amber-wash defect)
      const poolR = 1 + (rand() - 0.5) * 0.42;
      const poolD = Math.sqrt(
        ((x - poolCx) / poolRx) ** 2 + ((z - poolCz) / poolRz) ** 2,
      ) / poolR;
      if (poolD < 1) {
        const strength = (1 - poolD) * (0.85 + rand() * 0.3);
        c = mixColor(mixColor(c, PALETTE.sand, 0.55 * strength), PALETTE.cream, 0.3 * strength);
      }
      solid.push({ x: soilFit(x, hx), y: soilTop, z: soilFit(z, hz), s: soilSt * 1.02, color: c });
    }
  // hardening-off seedlings pushing through
  const sprouts = Math.max(2, Math.min(12, Math.round((wV * dV) / 45)));
  for (let i = 0; i < sprouts; i++) {
    const sx = (rand() * 2 - 1) * Math.max(0.5, hx - inset - 0.6);
    const sz = (rand() * 2 - 1) * Math.max(0.5, hz - inset - 0.6);
    solid.push({ x: sx, y: soilTop + soilSt * 0.55, z: sz, s: 0.55, color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leaf });
    solid.push({ x: sx, y: soilTop + soilSt * 0.55 + 0.4, z: sz, s: 0.3, color: PALETTE.stem });
  }

  // --- glazed lid: wooden rails under translucent panes -----------------------
  // Seated closed at the hinge (-X), propped open at the front (+X) where
  // the gap, lit lip and prop stick face the showcase camera. Glass mood:
  // warm field growing toward the front (~0.3 at the front pane), cool deep
  // toward the hinge, plus one diagonal sun catch sweeping the lid.
  const glassBase = mixColor(T.glassPane, PALETTE.white, 0.16);
  const glassTone = (x: number, z: number): number => {
    const t = (x + hx) / Math.max(1, wV); // 0 at the hinge → 1 at the front
    let c = mixColor(glassBase, PALETTE.flowerYellow, 0.08 + 0.16 * t);
    c = mixColor(c, PALETTE.glassDim, 0.1 * (1 - t));
    // r9: the sun-catch is QUANTIZED to the pane grid — computed from pane
    // indices, so the amber band steps cleanly pane-to-pane instead of
    // drifting a full band-width per row and dithering the lid into
    // alternating muddy patches (CRIT-R8 front read)
    const cq = Math.round((x + hx) / st);
    const zq = Math.round((z + hz) / st);
    const sweep = ((cq * st) / Math.max(1, wV)) * 0.72 + ((zq * st) / Math.max(1, 2 * hz)) * 0.28;
    // r6 sun-catch: a SATURATED AMBER band — geometry face-shading caps
    // luminance below the backdrop, so the catch works by HUE (warm gold
    // vs cool glass) instead of raw brightness
    if (Math.abs(sweep - 0.42) < 0.05)
      c = mixColor(c, PALETTE.flowerYellow, 0.95);
    else if (Math.abs(sweep - 0.42) < 0.11)
      c = mixColor(c, PALETTE.flowerYellow, 0.45 * (1 - (Math.abs(sweep - 0.42) - 0.05) / 0.06));
    // front pane rows carry extra warm bias so the oblique gets the glow
    if (t > 0.8) c = mixColor(c, PALETTE.flowerYellow, 0.12);
    if (x < -hx + st * 1.6) c = mixColor(c, PALETTE.white, 0.18);
    return c;
  };
  for (let x = -hx + st / 2; x <= hx - st / 2 + 0.01; x += st)
    for (let z = -hz + st / 2; z <= hz - st / 2 + 0.01; z += st)
      glass.push({
        x: fitX(x), y: q2(lidTop(x)) - (x > hx - st * 1.2 ? thinH : paneS) / 2, z: fitZ(z),
        s: x > hx - st * 1.2 ? thinH : paneS, // short front pane leaves the slot open air
        color: glassTone(x, z),
      });
  // wooden members ride the pitch as CONTINUOUS beams: block size matches
  // block spacing so nothing reads as a bead chain (round-2 fix 1)
  const beamStep = Math.max(1.4, st * 0.7);
  const beamS = beamStep * 1.04;
  // pitch rails following the slope on both long sides
  for (const rz of [-hz + 0.75, hz - 0.75])
    for (let x = -hx + 0.7; x <= hx - 0.7 + 0.01; x += beamStep)
      solid.push({
        x: fitX(x), y: q2(lidTop(x)) + 0.5, z: fitZ(rz), s: beamS,
        color: rand() < 0.2 ? woodDeep : C.postWood,
      });
  // hinge rail (back, seated over the glass edge) + sunlit lifted front rail
  for (let z = -hz + 0.8; z <= hz - 0.8 + 0.01; z += beamStep)
    solid.push({ x: fitX(-hx + 0.75), y: q2(lidHinge) + 0.3, z: fitZ(z), s: beamS, color: C.postWood });
  for (let z = -hz + 0.8; z <= hz - 0.8 + 0.01; z += beamStep)
    solid.push({
      x: fitX(hx - 0.75), y: q2(lidFront) + 0.3, z: fitZ(z), s: beamS,
      color: mixColor(C.postWoodLight, PALETTE.plankLight, 0.35),
    });
  // r10: ONE recessed ridge bar riding the pitch — the two proud full-width
  // bars dominated ~50% of the lid so the top squinted as striped boards
  // (CRIT-R9 bar:pane defect). The bar sits IN the pane plane; size still
  // matches spacing (an under-sized recessed bar just re-creates the round-1
  // bead chain).
  const crossStep = Math.max(1.1, st * 0.55);
  const crossS = crossStep * 1.06;
  for (let x = -hx + 0.8; x <= hx - 0.8 + 0.01; x += crossStep)
    solid.push({ x: fitX(x), y: q2(lidTop(x)) - 0.2, z: 0, s: crossS, color: woodCap });
  // hinge hardware: strap-hinge knuckles ride the INNER face of the raised
  // back course — proud of the pane's camera-facing glass surface, so the
  // light-steel barrels silhouette against the translucent lid (round-4
  // defect 1; r3's in-plane knuckles were buried inside the pane volume)
  const railC = q2(lidHinge) + 0.3;
  const hingeX = -hx + st / 2 + paneS / 2 + 0.45; // just proud of the pane inner face
  for (const t of [0.18, 0.5, 0.82]) {
    const kz = fitZ((t * 2 - 1) * (hz - 1.4));
    // base plate on the raised course top + barrel bridging up to the rail
    solid.push({ x: fitX(hingeX), y: backTop - 0.1, z: kz, s: 1.1, color: KNUCKLE });
    const kSpan = railC - (backTop + 0.3);
    const nK = Math.max(2, Math.ceil(kSpan / 0.8) + 1);
    for (let k = 0; k < nK; k++)
      solid.push({
        x: fitX(hingeX), y: backTop + 0.3 + (kSpan * k) / (nK - 1), z: kz, s: 0.85,
        color: KNUCKLE,
      });
    // rail-side knuckle cap so the barrel visibly lands ON the lid rail
    solid.push({ x: fitX(-hx + 0.75), y: railC + 0.15, z: kz, s: 0.8, color: KNUCKLE });
  }
  // pull handle: elongated 2-cube bar hanging proud on the front rail face
  // (a 0.55 dark fleck read as dirt — round-4 defect 4)
  for (let k = 0; k < 2; k++)
    solid.push({
      x: fitX(hx - 0.75), y: q2(lidFront) + 0.55 - k * 0.5, z: hz - 0.75 + 0.45,
      s: 0.5, color: PALETTE.metalDark,
    });
  solid.push({ x: fitX(hx - 0.75), y: q2(lidFront) + 0.55, z: hz - 0.75 + 0.45, s: 0.62, color: PALETTE.ironDark });
  // prop stick on the OUTSIDE face: standing on the front wall cap edge,
  // leaning a FULL voxel inward to the lifted front rail — uniform light
  // wood so it pops against the dark slot band (round-4 defect 3: the old
  // 0.4-voxel drift read as a mute lump)
  if (wV >= 8 && lidFront - capTopEff >= 1.5) {
    const stickZs = wV > 40 ? [-hz * 0.35, hz * 0.35] : [hz * 0.35];
    for (const sz of stickZs) {
      const y0 = capTopEff + 0.55;
      const y1 = q2(lidFront) + 0.1;
      const nS = Math.max(2, Math.ceil((y1 - y0) / 0.85) + 1);
      for (let k = 0; k < nS; k++) {
        const t = k / (nS - 1);
        solid.push({
          x: fitX(hx - 0.3 - 1.0 * t),
          y: y0 + (y1 - y0) * t,
          z: fitZ(sz), s: 1.0,
          color: PALETTE.plankLight,
        });
      }
    }
  }

  // r5 sun-catch ridge: an OPAQUE near-white glint bar riding the lid along
  // the light diagonal (a translucent pane can never composite brighter
  // than the backdrop — the specular catch must be solid geometry to read)
  for (let x = -hx + st / 2; x <= hx - st / 2 + 0.01; x += st) {
    const zAt = ((0.42 - ((x + hx) / Math.max(1, wV)) * 0.72) / 0.28) * 2 * hz - hz;
    for (let z = zAt - 0.4; z <= zAt + 0.4; z += 0.8) {
      if (z < -hz + 0.4 || z > hz - 0.4) continue;
      // r8: FLUSH thin streak (sub-voxel tall) sitting IN the pane plane —
      // the full-voxel proud cubes read as dropped sugar cubes on the glass
      glowRidge.push({
        x: fitX(x), y: q2(lidTop(x)) - 0.3, z: fitZ(z), s: 0.4,
        color: mixColor(PALETTE.white, PALETTE.flowerYellow, 0.25),
      });
    }
  }

  return group([solidMesh(solid), glowMesh(glowRidge), tintedPaneMesh(glass, 0.34)]);
}
