/**
 * Greenhouse — the hero glasshouse of the shell lane: a 2.9 m ridge A-frame
 * on a weathered brick knee wall. Craft contract (MISSION-ENVIRONMENTS-CRAFT):
 * the glazing reads as a real bar grid — proud white mullions, transom,
 * down-slope glazing bars and purlins with genuine thickness over sheened
 * panes (condensation streak dither, warm halo near the ridge); ridge vent
 * flaps are hinged and propped open on struts with knuckle hardware, never
 * floating; a half-drawn thermal screen rides under the far slope; eave
 * gutters feed a downpipe into a ribbed rain barrel with spigot and splash;
 * the near gable carries a dutch door (strap hinges, thumb latch, glazed
 * top leaf) on a stone threshold; the far gable a framed louvre. Interior
 * warmth is baked as an unlit glow line under the ridge — no scene lights,
 * sky.ts owns the only light. Translucent roof by policy; fresh meshes per
 * call, seeded rng only. (Split from the former monolithic shells.ts — see
 * shells/index.ts for the module contract.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, buildVoxelGeometry, group, mixColor, rng } from '@/creative/voxel';
import { C, weighted } from '../../structures/shared';
import { T, disc, glowMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, riseBlocks, shellVoxels, spanBlocks, type ShellSpec } from './spec';

// --- local tones (PALETTE-derived at module load — deterministic) -----------
const BRICK = mixColor(PALETTE.terracotta, PALETTE.soil, 0.38); // knee-wall brick
const BRICK_DARK = mixColor(BRICK, PALETTE.black, 0.3); // weathered / splash course
const BRICK_LIGHT = mixColor(BRICK, PALETTE.cream, 0.24); // sun-catching brick
const JOINT = mixColor(PALETTE.gravelDark, PALETTE.charcoal, 0.3); // mortar joint
const CAP_STONE = mixColor(T.concreteLight, PALETTE.white, 0.15); // knee-wall capping
const FRAME_WEATHER = mixColor(C.frameWhite, PALETTE.gravelDark, 0.16); // aged white bar
const IRON = mixColor(PALETTE.ironDark, PALETTE.black, 0.32); // hinges / struts
const MOSS = mixColor(PALETTE.leafDark, PALETTE.black, 0.35); // damp base specks

// --- round-2 light/veil tones (PALETTE-derived — deterministic) -------------
const GLOW_HOT = mixColor(PALETTE.flowerYellow, PALETTE.white, 0.95); // pipe core
const VEIL_TINT = PALETTE.glassDim; // cool open-face glazing tint (0.42 — reads at 1x)
const DRUM_BRIGHT = mixColor(T.drumBlue, PALETTE.white, 0.25); // rib highlight step
const DRUM_SPARK = mixColor(T.drumBlue, PALETTE.white, 0.6); // single specular pop
const SEAM_DARK = mixColor(T.screenCloth, PALETTE.metalDark, 0.55); // mylar seam
const BACKING_DARK = mixColor(PALETTE.charcoal, PALETTE.black, 0.4); // louvre box

/**
 * Translucent pane mesh that HONORS per-voxel colors. The kit's paneMesh
 * builds its material without `vertexColors`, so baked pane tints (sheen
 * bands, the warm ridge halo) would silently render flat. Here the material
 * color stays white and the vertex colors carry every hue; transparency and
 * no-depth-write behavior match the kit pane exactly.
 */
function tintedPaneMesh(voxels: Voxel[], opacity: number): THREE.Mesh {
  return new THREE.Mesh(
    buildVoxelGeometry(voxels),
    new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity, depthWrite: false }),
  );
}

export function makeGreenhouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5301);
  const solid: Voxel[] = [];
  const glass: Voxel[] = [];
  const veil: Voxel[] = []; // near-invisible cool panes on the open dollhouse faces
  const glow: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Ridge tracks the saved usable height when present; the eave stays
  // proportional (~55% of the ridge, matching the default 16/29 ratio).
  const ridgeH = explicitHeightVoxels(spec, 7);
  const ridge = ridgeH ?? Math.max(7, Math.round(29 * scale));
  const eave = ridgeH !== null ? Math.max(4, Math.round(ridge * 0.55)) : Math.max(5, Math.round(16 * scale));
  const roofY = (x: number): number => eave + (ridge - eave) * (1 - Math.abs(x) / hx);
  // the skin quantizes to whole voxels (not half steps): shallow slopes would
  // sawtooth at half-voxel granularity and the roof reads as a lump quilt
  const roofStep = (x: number): number => Math.round(roofY(x));
  // pane lattice: big canvases coarsen the merged geometry to stay in budget
  const st = Math.min(4, Math.max(2, Math.ceil(Math.sqrt((2 * hx * dV) / 8000))));
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  // brick knee-wall top; the glazing sits in its stone capping
  const wallTop = Math.max(1.4, Math.min(3.4, 3.4 * scale, eave - 2.5));
  // every block center is clamped so center+s/2 stays inside the requested
  // footprint + the ~0.45-voxel test tolerance, whatever the canvas forced
  const fx = (x: number, s: number): number =>
    Math.max(-hx - 0.45 + s / 2, Math.min(x, hx + 0.45 - s / 2));
  const fz = (z: number, s: number): number =>
    Math.max(-hz - 0.45 + s / 2, Math.min(z, hz + 0.45 - s / 2));
  // frame members are CONTINUOUS beams: block size matches block spacing
  // (1.3-voxel lattice) so nothing reads as a bead chain, while staying slim
  // enough that the glazing — not the ironwork — carries the read; the proud
  // face sits +0.3 voxels outside the skin (inside the footprint tolerance)
  const FRAME_OFF = 0.35;
  const FRAME_S = 1.3; // member spacing
  const FRAME_SO = 1.35; // block size — slightly oversize to seal the lattice
  const frameTone = (): number => (rand() < 0.15 ? FRAME_WEATHER : C.frameWhite);
  // condensation sheen: sheen bands run down the slope in columns, with
  // dimmed streaks and sparkle specks over the base pane tint; `warm` pulls
  // panes toward lantern yellow near the ridge (baked glow pool)
  const paneTone = (iCol: number, iRow: number, warm: number): number => {
    // base sits a touch deeper than the old flat tint so panes read as glass
    let c = mixColor(T.glassPane, PALETTE.glassDim, 0.22);
    // sheen bands run down the pane in staggered columns (condensation runs)
    if ((iCol + (iRow % 2)) % 3 === 1) c = mixColor(c, PALETTE.woolWhite, 0.26);
    if (rand() < 0.05) c = mixColor(c, PALETTE.glassDim, 0.5);
    if (rand() < 0.03) c = mixColor(c, PALETTE.white, 0.55);
    return mixColor(c, PALETTE.flowerYellow, warm);
  };

  // --- weathered brick knee wall + stone capping -----------------------------
  // Three courses with a mortar joint every third block, splash-darkened base
  // with moss specks, and a lighter stone capping the glazing seats into.
  const brickTone = (): number =>
    weighted([[BRICK, 0.55], [BRICK_DARK, 0.24], [BRICK_LIGHT, 0.21]], rand());
  const curbAt = (x: number, z: number, i: number): void => {
    const joint = i % 3 === 1;
    const base = joint ? JOINT : rand() < 0.16 ? BRICK_DARK : rand() < 0.05 ? MOSS : brickTone();
    solid.push({ x: fx(x, 1.9), y: 0.55, z: fz(z, 1.9), s: 1.9, color: base });
    solid.push({ x: fx(x, 1.78), y: 1.7, z: fz(z, 1.78), s: 1.78, color: joint ? JOINT : brickTone() });
    solid.push({
      x: fx(x, 1.35), y: 2.62, z: fz(z, 1.35), s: 1.35,
      color: i % 3 === 2 ? mixColor(CAP_STONE, PALETTE.gravelDark, 0.25) : CAP_STONE,
    });
  };
  const latXc = spanBlocks(hx, 2.2);
  const latZc = spanBlocks(hz, 2.2);
  for (let i = 0; i < latZc.n; i++) {
    curbAt(-(hx - 1), latZc.at(i), i); // west long wall
    curbAt(hx - 1, latZc.at(i), i); // east long wall
  }
  for (let i = 0; i < latXc.n; i++) {
    curbAt(latXc.at(i), -(hz - 1), i); // far gable
    if (Math.abs(latXc.at(i)) >= 5.7) curbAt(latXc.at(i), hz - 1, i); // near gable, door opening
  }

  // --- glazed walls: far gable (-Z) + west side (-X); near faces stay open
  // (dollhouse: the camera looks from +X/+Z). Panes rise from the capping.
  const skipDoor = (v: number): boolean => Math.abs(v) < 5.6;
  // rain-barrel service bay (placed early so the open-face glazing and posts
  // can frame a clear window around the drum instead of slicing it)
  const hasBarrel = wV >= 30 && eave >= 8;
  const bVX = hx - 5.6;
  const bVZ = hz - 4.8;
  const inDrumWinX = (v: number): boolean => hasBarrel && Math.abs(v - bVX) < 3.6;
  const inDrumWinZ = (v: number): boolean => hasBarrel && Math.abs(v - bVZ) < 3.6;
  const wallRows = riseBlocks(eave - wallTop, st);
  const paneWallS = Math.max(gx.sp, gz.sp, wallRows.sp) * 1.04;
  const glazeCols = (
    out: Voxel[],
    tone: (ic: number, iy: number) => number,
    lat: { n: number; at: (i: number) => number },
    plane: number,
    axis: 'x' | 'z',
    skip?: (v: number) => boolean,
  ): void => {
    for (let iy = 0; iy < wallRows.n; iy++) {
      const y = wallTop + (iy + 0.5) * wallRows.sp;
      for (let ic = 0; ic < lat.n; ic++) {
        const v = lat.at(ic);
        if (skip && skip(v)) continue;
        if (axis === 'x') out.push({ x: fx(plane, paneWallS), y, z: fz(v, paneWallS), s: paneWallS, color: tone(ic, iy) });
        else out.push({ x: fx(v, paneWallS), y, z: fz(plane, paneWallS), s: paneWallS, color: tone(ic, iy) });
      }
    }
  };
  glazeCols(glass, (ic, iy) => paneTone(ic, iy, 0), gx, -hz + st / 2, 'x'); // far gable
  glazeCols(glass, (ic, iy) => paneTone(ic, iy, 0), gz, -hx + st / 2, 'z', (v) => v < -hz + gz.sp); // west side; corner column belongs to the gable
  // the two open dollhouse faces get a VISIBLY glazed cool veil (0.42): they
  // read as deliberate glazing instead of a glassless skeleton; the barrel's
  // service bay stays open so the drum reads at full strength at 1x
  glazeCols(veil, () => VEIL_TINT, gz, hx - st / 2, 'z', inDrumWinZ); // east side
  glazeCols(veil, () => VEIL_TINT, gx, hz - st / 2, 'x', (v) => skipDoor(v) || inDrumWinX(v)); // near gable around the door

  // glazed gable triangles filling the roof profile at both ends
  for (const gzs of [-1, 1]) {
    const plane = gzs * (hz - st / 2);
    for (let ic = 0; ic < gx.n; ic++) {
      const x = gx.at(ic);
      const nT = Math.max(0, Math.ceil((roofY(x) - eave) / st));
      for (let iy = 0; iy < nT; iy++) {
        const y = eave + (iy + 0.5) * st;
        const warm = Math.max(0, (y - (eave + (ridge - eave) * 0.5)) / Math.max(1, ridge - eave)) * 0.4;
        glass.push({ x: fx(x, st * 1.05), y, z: fz(plane, st * 1.05), s: st * 1.05, color: paneTone(ic, iy, warm) });
      }
    }
  }

  // --- roof planes: stepped sheened panes; the beam zone keeps the center ---
  const hasVents = hx * 0.45 > st * 2 && ridge - eave >= 5;
  // the two bays mirror exactly about mid-depth so the plan reads as a pair
  const ventBays: Array<[number, number]> = [
    [-hz + dV * 0.16, -hz + dV * 0.36],
    [-hz + dV * 0.64, -hz + dV * 0.84],
  ];
  const inVent = (x: number, z: number): boolean => {
    if (!hasVents || x < st * 0.9 || x > hx * 0.45) return false;
    return ventBays.some(([za, zb]) => z > za && z < zb);
  };
  for (let ic = 0; ic < gx.n; ic++) {
    const x = gx.at(ic);
    if (Math.abs(x) < st * 0.75) continue; // ridge beam takes the center
    // one-voxel stair: extra pane height seals each step so the slope reads
    // as a continuous sheet with crisp stair lines, never a lump quilt
    const paneY = (t: number): number => t + st * 0.15;
    // baked glow pool: a STRONG wide warm gradient down the upper slope. The
    // mix is near-saturated close to the ridge and the throw spans ~5.5 pane
    // columns so the band survives a squint at showcase distance.
    const warm = Math.max(0, 1 - Math.abs(x) / (st * 5.5)) * 0.85;
    for (let iz = 0; iz < gz.n; iz++) {
      const z = gz.at(iz);
      if (inVent(x, z)) continue; // propped-open vent slots
      glass.push({ x: fx(x, st * 1.03), y: paneY(roofStep(x)), z: fz(z, st * 1.03), s: st * 1.15, color: paneTone(ic, iz, warm) });
    }
  }

  // --- glazing frame: proud corner posts, verticals, transom, sill, ring ----
  const mullStepX = Math.max(5.2, Math.round(wV / 8));
  const mullStepZ = Math.max(5.2, Math.round(dV / 8));
  const postTop = eave - 1.8; // eave ring + gutter live above the post tops
  const postN = Math.max(1, Math.ceil((postTop - wallTop + 0.4) / FRAME_S));
  const verticals = (
    lat: { n: number; at: (i: number) => number },
    plane: number,
    axis: 'x' | 'z',
    skip?: (v: number) => boolean,
  ): void => {
    for (let ic = 0; ic < lat.n; ic++) {
      const v = lat.at(ic);
      if (skip && skip(v)) continue;
      const tone = frameTone(); // one tone per post — variation reads as rings
      for (let iy = 0; iy < postN; iy++) {
        const y = wallTop - 0.2 + iy * FRAME_S;
        if (axis === 'x') solid.push({ x: fx(v, FRAME_SO), y, z: fz(plane, FRAME_SO), s: FRAME_SO, color: tone });
        else solid.push({ x: fx(plane, FRAME_SO), y, z: fz(v, FRAME_SO), s: FRAME_SO, color: tone });
      }
    }
  };
  verticals(spanBlocks(hx, mullStepX), -(hz - FRAME_OFF), 'x'); // far gable (glazed backdrop)
  verticals(spanBlocks(hx, mullStepX), hz - FRAME_OFF, 'x', skipDoor); // near gable around the door
  verticals(spanBlocks(hz, mullStepZ), -(hx - FRAME_OFF), 'z'); // west side (glazed)
  // open faces reuse the SAME mullion rhythm as the glazed walls: one lattice
  // rhythm everywhere, so the near gable no longer superposes three grids
  verticals(spanBlocks(hz, mullStepZ), hx - FRAME_OFF, 'z', inDrumWinZ);
  verticals(spanBlocks(hx, mullStepX), hz - FRAME_OFF, 'x', (v) => skipDoor(v) || inDrumWinX(v));
  // proud corner posts tie the two wall planes together
  for (const cx of [-(hx - FRAME_OFF), hx - FRAME_OFF])
    for (const cz of [-(hz - FRAME_OFF), hz - FRAME_OFF]) {
      const tone = frameTone();
      for (let iy = 0; iy < postN; iy++)
        solid.push({ x: fx(cx, FRAME_SO), y: wallTop - 0.2 + iy * FRAME_S, z: fz(cz, FRAME_SO), s: FRAME_SO, color: tone });
    }

  const horizontals = (
    lat: { n: number; at: (i: number) => number },
    plane: number,
    axis: 'x' | 'z',
    y: number,
    s: number,
    skip?: (v: number) => boolean,
    warm = 0,
  ): void => {
    // one tone per run; `warm` bakes a glow cast into interior-visible whites
    let tone = frameTone();
    if (warm > 0) tone = mixColor(tone, PALETTE.flowerYellow, warm);
    const so = s + 0.05; // oversize seals the lattice rounding
    for (let ic = 0; ic < lat.n; ic++) {
      const v = lat.at(ic);
      if (skip && skip(v)) continue;
      if (axis === 'x') solid.push({ x: fx(v, so), y, z: fz(plane, so), s: so, color: tone });
      else solid.push({ x: fx(plane, so), y, z: fz(v, so), s: so, color: tone });
    }
  };
  const transomY = wallTop + (eave - wallTop) * 0.52;
  // tight 1.3 lattice so every horizontal run is a continuous beam
  const latXr2 = spanBlocks(hx, FRAME_S);
  const latZr2 = spanBlocks(hz, FRAME_S);
  for (const [y, s, openFaces] of [
    [wallTop + 0.15, FRAME_S, true],
    [transomY, FRAME_S, false], // no transom across the open faces — keep bays clear
    [eave + 0.3, FRAME_S, true],
  ] as Array<[number, number, boolean]>) {
    horizontals(latXr2, -(hz - FRAME_OFF), 'x', y, s);
    horizontals(latXr2, hz - FRAME_OFF, 'x', y, s, skipDoor);
    horizontals(latZr2, -(hx - FRAME_OFF), 'z', y, s);
    // the open-face runs sit inside the glow's throw — bake a warm cast in
    if (openFaces) horizontals(latZr2, hx - FRAME_OFF, 'z', y, s, undefined, y > wallTop + 1 ? 0.22 : 0.16);
  }

  // --- roof ironwork: down-slope glazing bars + purlins + ridge roll --------
  // bars ride the stair at a constant offset on a tight lattice so each reads
  // as one continuous beam stepping with the slope
  const barMid = (x: number): number => roofStep(x) + st * 0.725 + 0.25; // bar center
  const barStepX = Math.max(1.3, st * 0.6);
  const barXs = spanBlocks(hx, barStepX);
  const barS = barStepX * 1.05;
  const barZs = spanBlocks(hz, mullStepZ);
  for (let ib = 0; ib < barZs.n; ib++) {
    const z = barZs.at(ib);
    if (Math.abs(z) > hz - 1.5) continue;
    for (let ic = 0; ic < barXs.n; ic++) {
      const x = barXs.at(ic);
      if (Math.abs(x) < st * 0.75) continue;
      solid.push({ x: fx(x, barS), y: barMid(x), z: fz(z, barS), s: barS, color: frameTone() });
    }
  }
  const latZr = spanBlocks(hz, 1.35);
  for (const px of [-hx * 0.62, -hx * 0.3, hx * 0.3, hx * 0.62]) {
    const tone = rand() < 0.3 ? T.galvDark : PALETTE.metal;
    for (let i = 0; i < latZr.n; i++)
      solid.push({
        x: fx(px, 1.4), y: barMid(px), z: fz(latZr.at(i), 1.4), s: 1.4, color: tone,
      });
  }
  // ridge beam + galvanized cap rolls + finials at both gable peaks
  const ridgeZs = spanBlocks(hz, 1.5);
  const capZs = spanBlocks(hz, 0.95);
  const capTone = mixColor(PALETTE.metal, PALETTE.white, 0.18);
  for (let i = 0; i < ridgeZs.n; i++) {
    const z = ridgeZs.at(i);
    solid.push({ x: 0, y: ridge + 0.2, z: fz(z, 1.55), s: 1.55, color: frameTone() });
  }
  for (let i = 0; i < capZs.n; i++)
    for (const cx of [-0.5, 0.5])
      solid.push({ x: cx, y: ridge + 0.95, z: fz(capZs.at(i), 1.0), s: 1.0, color: capTone });
  for (const ez of [-hz + 0.6, hz - 0.6]) {
    solid.push({ x: 0, y: ridge + 1.75, z: fz(ez, 0.95), s: 0.95, color: PALETTE.metal });
    solid.push({ x: 0, y: ridge + 2.55, z: fz(ez, 0.6), s: 0.6, color: PALETTE.metalDark });
  }
  // barge boards trim both gable slopes above the pane edge
  const bargeXs = spanBlocks(hx, 1.35);
  for (const gzs of [-1, 1]) {
    const tone = rand() < 0.2 ? FRAME_WEATHER : C.frameWhite;
    for (let ic = 0; ic < bargeXs.n; ic++)
      solid.push({
        x: fx(bargeXs.at(ic), 1.4), y: barMid(bargeXs.at(ic)) + 0.1, z: fz(gzs * (hz - 0.35), 1.4), s: 1.4,
        color: tone,
      });
  }

  // --- ridge vent flaps: hinged at the ridge edge, propped open on struts ---
  if (hasVents) {
    const flapX0 = st * 1.2;
    const flapX1 = Math.max(flapX0 + st, hx * 0.45);
    const flapCols = Math.max(2, Math.ceil((flapX1 - flapX0) / st));
    const flapDx = (flapX1 - flapX0) / flapCols;
    // W2: 0.9 not 2.2 — a 2.2-voxel propped plane read as grey slabs lying
    // ON the ridge at diorama distance (W2-CRIT-R1/R2 shell item); a 0.9
    // crack keeps the vent read without the hovering slab
    const flapLift = 0.9;
    // the flap plane tilts up toward the lifted (eave-side) edge; its
    // ridge-side edge slots into the opening line just above the glazing bar
    const flapY = (x: number): number => barMid(x) + 0.8 + flapLift * ((x - flapX0) / (flapX1 - flapX0));
    const flapTop = (x: number): number => flapY(x) + st * 0.575 + 0.2;
    for (const [za, zb] of ventBays) {
      const nzb = Math.max(1, Math.floor((zb - za) / st));
      const zsp = (zb - za) / nzb;
      // dark slot: ONE flat rectangle — constant y (flush under the ridge
      // line), single tone, consistent width — so plan view reads a clean
      // opening instead of stair noise
      const slotY = ridge - 1.2;
      const slotXs = spanBlocks(hx, st);
      for (let ic = 0; ic < slotXs.n; ic++) {
        const x = slotXs.at(ic);
        if (x < st * 0.9 || x > flapX1) continue;
        for (let izb = 0; izb < nzb; izb++)
          solid.push({
            x: fx(x, st * 0.95), y: slotY, z: fz(za + (izb + 0.5) * zsp, st * 0.9),
            s: st * 0.95, color: T.panelDark,
          });
      }
      // flap panes carry ONE flat tone: no per-column jitter inside the bays
      // W2-R8: the light-light multiply never moved a pixel (three zero-px
      // claims) — re-keyed toward IRON, 2+ dark palette steps
      const flapTone = mixColor(T.glassPane, PALETTE.ironDark, 0.55);
      for (let ic = 0; ic < flapCols; ic++) {
        const x = flapX0 + (ic + 0.5) * flapDx;
        for (let izb = 0; izb < nzb; izb++) {
          const z = za + (izb + 0.5) * zsp;
          glass.push({ x: fx(x, st), y: flapY(x), z: fz(z, st), s: st, color: flapTone });
        }
      }
      // flap frame: slope-edge bars + tight z-edge bars riding the tilt
      const flapZs = spanBlocks(hz, 1.2); // shared tight lattice for frame runs
      for (const ex of [flapX0, flapX1])
        for (let izb = 0; izb < flapZs.n; izb++) {
          const z = flapZs.at(izb);
          if (z <= za + 0.2 || z >= zb - 0.2) continue;
          solid.push({ x: fx(ex, 1.25), y: flapTop(ex), z: fz(z, 1.25), s: 1.25, color: C.frameWhite });
        }
      for (let ic = 0; ic < flapCols; ic++) {
        const x = flapX0 + (ic + 0.5) * flapDx;
        for (const ez of [za + 0.4, zb - 0.4])
          solid.push({ x: fx(x, 1.25), y: flapTop(x), z: fz(ez, 1.25), s: 1.25, color: C.frameWhite });
      }
      // hinge knuckles along the ridge-side edge
      const nHinge = Math.max(2, Math.floor((zb - za) / 2.2));
      for (let ih = 0; ih < nHinge; ih++)
        solid.push({
          x: fx(flapX0, 0.55), y: flapTop(flapX0) + 0.1,
          z: fz(za + ((ih + 0.5) * (zb - za)) / nHinge, 0.55), s: 0.55, color: IRON,
        });
      // struts land on the lower slope skin and hold the lifted free edge
      for (const sz of [za + (zb - za) * 0.25, za + (zb - za) * 0.75]) {
        const xb = flapX1 + 0.7;
        const y0 = roofStep(xb) + st * 0.725 + 0.45;
        const y1 = flapTop(flapX1) - 0.35;
        const steps = Math.max(1, Math.min(3, Math.ceil((y1 - y0) / 1.2)));
        for (let k = 0; k < steps; k++) {
          const t = steps === 1 ? 0.5 : k / (steps - 1);
          solid.push({ x: fx(xb - t, 1.5), y: y0 + (y1 - y0) * t, z: fz(sz, 1.5), s: 1.5, color: PALETTE.metal });
        }
      }
    }
  }

  // --- thermal screen: half-drawn mylar blanket under the far slope ---------
  if (wV >= 20 && ridge >= 16) {
    const sx0 = -hx * 0.52;
    const sx1 = -st * 1.3;
    const cols = Math.max(2, Math.ceil((sx1 - sx0) / st));
    const dxs = (sx1 - sx0) / cols;
    const zspS = Math.max(st, dV / 24);
    const nzS = Math.max(1, Math.floor((dV - 4) / zspS));
    // hangs a full voxel clear of the pane underside: the sheet reads as its
    // own plane, not a doubling of the glass
    const scrY = (x: number): number => roofStep(x) - st * 0.925 - 1.25;
    for (let ic = 0; ic < cols; ic++) {
      const x = sx0 + (ic + 0.5) * dxs;
      // warm cast falls off away from the ridge (the glow sits there)
      const warmCast = 0.3 * (ic / cols);
      for (let iz = 0; iz < nzS; iz++) {
        const z = -hz + 2 + (iz + 0.5) * zspS;
        const base = iz % 2 === 1
          ? SEAM_DARK
          : ic === 0
            ? mixColor(PALETTE.woolWhite, PALETTE.white, 0.7) // bright hem at the drawn edge
            : rand() < 0.08 ? mixColor(T.screenCloth, PALETTE.white, 0.4) : T.screenCloth;
        solid.push({ x: fx(x, st), y: scrY(x), z: fz(z, st), s: st, color: mixColor(base, PALETTE.flowerYellow, warmCast) });
      }
    }
    // roller bar at the drawn (ridge) edge — bright so the hardware reads
    for (let i = 0; i < latZr.n; i++)
      solid.push({ x: fx(sx0 - 0.8, 1.4), y: scrY(sx0) + 0.4, z: fz(latZr.at(i), 1.4), s: 1.4, color: mixColor(PALETTE.metal, PALETTE.white, 0.35) });
  }

  // --- eave gutters + downpipe into a rain barrel ---------------------------
  if (eave >= 8 && wV >= 14) {
    const gutZs = spanBlocks(hz, 1.5); // tight spacing so the gutter run is continuous
    for (const sx of [-1, 1]) {
      const tone = rand() < 0.22 ? T.galvDark : PALETTE.metal;
      for (let i = 0; i < gutZs.n; i++) {
        const z = gutZs.at(i);
        solid.push({
          x: fx(sx * (hx - 0.3), 1.55), y: eave - 1.05, z: fz(z, 1.55), s: 1.55, color: tone,
        });
        if (i % 3 === 0)
          solid.push({ x: fx(sx * (hx - 0.55), 0.8), y: eave - 1.9, z: fz(z, 0.8), s: 0.8, color: T.galvDark });
      }
    }
    if (wV >= 30) {
      // barrel in its framed service bay (posts + veil skip the window):
      // gutter → pipe → neck → barrel reads as one line at 1x
      const bX = bVX;
      const bZ = bVZ;
      // gravel plinth pad grounds the barrel
      disc(solid, bX, bZ, 0.35, 2.6, 1.1, () =>
        weighted([[PALETTE.gravelDark, 0.6], [PALETTE.gravel, 0.4]], rand()));
      // ribbed barrel body + lid — one step brighter than r2 so the drum
      // registers unzoomed against the dark interior
      for (let ib = 0; ib < 8; ib++)
        disc(solid, bX, bZ, 1.1 + ib * 1.08, 2.7, 1.12, (dx) =>
          (ib + Math.round(Math.abs(dx))) % 2 === 0 ? DRUM_BRIGHT : T.drumBlue);
      disc(solid, bX, bZ, 9.7, 2.7, 1.12, () => T.drumBlue);
      // single specular pop on the camera-facing upper shoulder
      solid.push({ x: fx(bX + 1.9, 1.0), y: 8.65, z: fz(bZ + 1.9, 1.0), s: 1.0, color: DRUM_SPARK });
      // downpipe hangs off the OPEN-face gutter end beside the corner post:
      // single tone, continuous run, so it reads as plumbing — not specks
      const dpX = hx - 0.35;
      const dpZ = hz - 1.1;
      solid.push({ x: fx(dpX, 1.5), y: eave - 1.05, z: fz(hz - 0.4, 1.4), s: 1.4, color: T.pipeBlack }); // gutter stop
      const dpN = Math.max(1, Math.min(10, Math.ceil((eave - 1.7 - 12.4) / 1.45)));
      for (let i = 0; i < dpN; i++)
        solid.push({
          x: fx(dpX, 1.4), y: eave - 1.7 - i * 1.45, z: fz(dpZ, 1.4), s: 1.4, color: T.pipeBlack,
        });
      // swan-neck carries the flow diagonally into the barrel lid
      const neckN = 6;
      const exX = bX + 0.5;
      const exZ = bZ + 0.5;
      const neckY0 = eave - 1.7 - (dpN - 1) * 1.45 - 0.4;
      for (let k = 0; k < neckN; k++) {
        const t = k / (neckN - 1);
        solid.push({
          x: fx(dpX + (exX - dpX) * t, 1.3), y: neckY0 + (10.9 - neckY0) * t, z: fz(dpZ + (exZ - dpZ) * t, 1.3),
          s: 1.3, color: T.pipeBlack,
        });
      }
      // spigot raised above the knee-wall capping so the water story reads
      // unzoomed; the drip falls toward a floor puddle kept for plan/zoom
      solid.push({ x: fx(bX + 2.9, 0.7), y: 4.3, z: fz(bZ, 0.7), s: 0.7, color: PALETTE.metalDark });
      solid.push({ x: fx(bX + 2.9, 0.45), y: 3.6, z: fz(bZ, 0.45), s: 0.45, color: PALETTE.metalDark });
      solid.push({ x: fx(bX + 2.9, 0.3), y: 3.15, z: fz(bZ, 0.3), s: 0.3, color: PALETTE.waterDeep });
      solid.push({ x: fx(bX + 2.5, 1.5), y: 0.15, z: fz(bZ + 1.5, 1.5), s: 1.5, color: PALETTE.waterDeep });
    }
  }

  // --- dutch door on the near gable: hinges, latch, glazed top leaf ---------
  const doorTop = Math.min(20.5 * scale, ridge - 7);
  if (wV >= 10 && doorTop >= 12) {
    const dz = hz - 0.7; // door plane
    // stone threshold under the opening
    for (let i = 0; i < latXc.n; i++) {
      const x = latXc.at(i);
      if (Math.abs(x) > 5.4) continue;
      solid.push({
        x: fx(x, 1.3), y: 0.6, z: fz(hz - 1.1, 1.3), s: 1.3,
        color: rand() < 0.25 ? mixColor(CAP_STONE, PALETTE.gravelDark, 0.3) : CAP_STONE,
      });
    }
    // frame posts + lintel
    const frameN = Math.max(2, Math.ceil((doorTop + 1.5 - (wallTop - 0.3)) / 1.4));
    for (const px of [-5, 5]) {
      const tone = frameTone();
      for (let i = 0; i < frameN; i++)
        solid.push({ x: fx(px, 1.4), y: wallTop - 0.3 + i * 1.4, z: fz(dz, 1.4), s: 1.4, color: tone });
    }
    const lintelN = 9;
    for (let i = 0; i < lintelN; i++)
      solid.push({ x: fx(-5.6 + (i + 0.5) * (11.2 / lintelN), 1.4), y: doorTop + 1.2, z: fz(dz, 1.4), s: 1.4, color: C.frameWhite });
    // lower leaf: vertical tongue-and-groove boards with per-board weathering
    const leafRows = Math.max(2, Math.ceil((9.4 - 1.2) / 1.3));
    const boardCols = 7;
    for (let ib = 0; ib < boardCols; ib++) {
      const x = -4.2 + (ib + 0.5) * (8.4 / boardCols);
      const boardTone = rand() < 0.2 ? FRAME_WEATHER : rand() < 0.1 ? mixColor(C.frameWhite, PALETTE.charcoal, 0.18) : C.frameWhite;
      for (let iy = 0; iy < leafRows; iy++)
        solid.push({ x: fx(x, 1.25), y: 1.2 + (iy + 0.5) * (8.2 / leafRows), z: fz(dz, 1.25), s: 1.25, color: boardTone });
    }
    // split rail + proud shadow seam make the dutch-door split legible
    for (let i = 0; i < 8; i++)
      solid.push({ x: fx(-4.9 + (i + 0.5) * 1.225, 1.3), y: 10.1, z: fz(dz, 1.3), s: 1.3, color: C.frameWhite });
    for (let i = 0; i < 19; i++)
      solid.push({
        x: fx(-4.6 + (i + 0.5) * 0.5, 0.55), y: 9.35, z: fz(dz + 0.55, 0.55), s: 0.55,
        color: mixColor(C.frameWhite, PALETTE.charcoal, 0.4),
      });
    // glazed top leaf: ONE square rhythm — verticals every 2.8, rails every
    // ~2.9 — a 3x3 glazed grid instead of a third clashing lattice
    const topY0 = 11.2;
    const topY1 = doorTop - 0.6;
    const rowH = (topY1 - topY0) / 3;
    for (const vx of [-4.2, -1.4, 1.4, 4.2]) {
      const nV = Math.max(1, Math.ceil((topY1 - topY0) / 0.85));
      for (let i = 0; i < nV; i++)
        solid.push({ x: fx(vx, 0.85), y: topY0 + (i + 0.5) * ((topY1 - topY0) / nV), z: fz(dz, 0.85), s: 0.85, color: C.frameWhite });
    }
    for (let k = 0; k <= 3; k++)
      for (let i = 0; i < 11; i++)
        solid.push({ x: fx(-4.2 + (i + 0.5) * 0.8, 0.8), y: topY0 + k * rowH, z: fz(dz, 0.8), s: 0.8, color: C.frameWhite });
    for (const px of [-2.8, 0, 2.8])
      for (let iy = 0; iy < 3; iy++)
        glass.push({
          x: fx(px, 2.4), y: topY0 + (iy + 0.5) * rowH,
          z: fz(dz, 1.5), s: 1.5, color: T.glassPane,
        });
    // strap hinges on the lower leaf + upper-leaf hinge, thumb latch + pull
    const hingeTone = mixColor(IRON, PALETTE.metal, 0.35);
    for (const hy of [3.4, 7.6, 12.6]) {
      for (let i = 0; i < 4; i++)
        solid.push({ x: fx(-5.0 + (i + 0.5) * 0.85, 0.6), y: hy, z: fz(hz - 0.15, 0.6), s: 0.6, color: hingeTone });
      solid.push({ x: fx(-5.6, 0.75), y: hy, z: fz(dz, 0.75), s: 0.75, color: hingeTone });
    }
    solid.push({ x: fx(3.7, 0.55), y: 9.9, z: fz(hz - 0.05, 0.55), s: 0.55, color: PALETTE.metalDark });
    solid.push({ x: fx(3.7, 0.4), y: 10.7, z: fz(hz - 0.05, 0.4), s: 0.4, color: PALETTE.metalDark });
    solid.push({ x: fx(3.7, 0.5), y: 13.6, z: fz(hz - 0.05, 0.5), s: 0.5, color: PALETTE.metalDark });
  }

  // --- framed louvre high in the far gable -----------------------------------
  // near-black backing box + bright slats: the contrast survives the 0.4
  // gable glass so the vent reads instead of dissolving
  if (wV >= 14 && ridge >= 22) {
    const lz = -hz + 0.6;
    const ly0 = eave + 1.2;
    const ly1 = Math.min(eave + 7.2, ridge - 5);
    for (const lx of [-5, 5]) {
      const nL = Math.max(1, Math.ceil((ly1 - ly0) / 1.45));
      for (let i = 0; i < nL; i++)
        solid.push({ x: fx(lx, 1.5), y: ly0 + (i + 0.5) * ((ly1 - ly0) / nL), z: fz(lz, 1.5), s: 1.5, color: C.frameWhite });
    }
    for (let i = 0; i < 10; i++) {
      const x = -4.5 + (i + 0.5) * 0.9;
      solid.push({ x: fx(x, 1.0), y: ly0 - 0.4, z: fz(lz, 1.0), s: 1.0, color: C.frameWhite });
      solid.push({ x: fx(x, 1.0), y: ly1 + 0.4, z: fz(lz, 1.0), s: 1.0, color: C.frameWhite });
    }
    // oversized near-black interior box behind the slat runs
    const backRows = Math.max(1, Math.ceil((ly1 - ly0) / 1.8));
    for (let iy = 0; iy <= backRows; iy++)
      for (let i = 0; i < 11; i++)
        solid.push({
          x: fx(-5 + (i + 0.5) * 0.91, 0.95), y: ly0 + (iy + 0.5) * ((ly1 - ly0) / backRows), z: fz(lz + 1.1, 0.95),
          s: 0.95, color: BACKING_DARK,
        });
    for (const sy of [ly0 + 0.5, ly0 + (ly1 - ly0) * 0.3, ly0 + (ly1 - ly0) * 0.62, ly1 - 0.5])
      for (let i = 0; i < 11; i++)
        solid.push({
          x: fx(-5 + (i + 0.5) * 0.91, 0.95), y: sy, z: fz(lz + 0.35, 0.95), s: 0.95,
          color: i % 2 === 0 ? mixColor(C.frameWhite, PALETTE.white, 0.35) : C.frameWhite,
        });
  }

  // --- interior warmth: unlit glow pipe under the ridge (no lights) ---------
  // One CONTINUOUS chunky hot pipe (2.2 beads at 2.2 spacing = no gaps),
  // hung 2 voxels below the ridge shadow line so it reads as its own object;
  // a dimmer second run adds depth. Through the roof glass it reads as a
  // warm band — the mood half of the light story.
  if (ridge >= 14) {
    const glowY = Math.max(eave + 2, ridge - 4.5);
    const glowZs = spanBlocks(Math.max(1, hz - 3), 2.2);
    for (let i = 0; i < glowZs.n; i++) {
      glow.push({
        x: 0, y: glowY, z: glowZs.at(i), s: 2.25,
        color: i % 3 === 0 ? GLOW_HOT : T.glowWarmHot,
      });
      if (i % 2 === 0)
        glow.push({ x: 0, y: glowY - 1.8, z: glowZs.at(i), s: 1.7, color: T.glowWarm });
    }
  }

  return group([
    solidMesh(solid),
    // W2-R5: 0.4 -> 0.3 — the through-glass fog buried three interiors
    // (W2-CRIT-R2/R3 class G); unit re-checked with the family
    tintedPaneMesh(glass, 0.3), // vertex colors carry hue (sheen + warm halo)
    tintedPaneMesh(veil, 0.42), // visible cool glazing on the open bays
    glowMesh(glow),
  ]);
}
