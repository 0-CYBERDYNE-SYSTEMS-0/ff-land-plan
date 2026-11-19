/**
 * Enclosed room shells — grow tent + indoor grow room (A6/A7). Open-topped
 * dollhouse enclosures; equipment is separate placed assets.
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { T, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, riseBlocks, type ShellSpec } from './spec';

// ---------------------------------------------------------------------------
// Grow tent — 2.0 m black canvas enclosure, open-topped with zipper access (A6).
// ---------------------------------------------------------------------------

export function makeTentShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5101);
  const solid: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present; the 4-voxel
  // (0.4 m) floor is the existing small-canvas clamp.
  const H = explicitHeightVoxels(spec, 4) ?? Math.max(4, Math.round(20 * scale));
  const st = 2;
  const canvas = (y: number): number => (Math.floor(y / 4) % 2 === 0 ? T.canvas : T.canvasBand);
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);

  // far walls: back (-Z) + left (-X), horizontal canvas panel bands
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      solid.push({ x: gx.at(ix), y, z: -hz + st / 2, s: gx.sp * 1.06, color: canvas(y) });
    }
  for (let iz = 0; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      solid.push({ x: -hx + st / 2, y, z: gz.at(iz), s: gz.sp * 1.06, color: canvas(y) });
    }

  // reflective mylar lining on the interior faces of both far walls
  if (wV >= 10 && dV >= 10) {
    for (let ix = 0; ix < (wV - 4) / 3; ix++)
      for (let iy = 0; iy < (H - 2) / 3; iy++)
        solid.push({
          x: -hx + 2.2 + ix * 3, y: 1.6 + iy * 3, z: -hz + 2.15,
          s: 2.0, color: ix % 3 === 0 ? T.mylarSeam : T.mylar,
        });
    for (let iz = 0; iz < (dV - 4) / 3; iz++)
      for (let iy = 0; iy < (H - 2) / 3; iy++)
        solid.push({
          x: -hx + 2.15, y: 1.6 + iy * 3, z: -hz + 2.2 + iz * 3,
          s: 2.0, color: iz % 3 === 0 ? T.mylarSeam : T.mylar,
        });
  }

  // open top: partial lid bands at the far corner only (capping the top
  // canvas band — never crowning the shell past its H design height)
  for (let ix = 0; ix < gx.n; ix++)
    for (let iz = 0; iz < 2; iz++)
      solid.push({ x: gx.at(ix), y: H + 0.5 * scale, z: -hz + (iz + 0.5) * st, s: gx.sp * 1.06, color: canvas(H) });
  for (let iz = 2; iz < (dV * 0.5) / st; iz++)
    for (let ix = 0; ix < 1; ix++)
      solid.push({ x: -hx + (ix + 0.5) * st, y: H + 0.5 * scale, z: -hz + (iz + 0.5) * st, s: st * 1.06, color: canvas(H) });

  // zipper track up the near-right corner + slider; peeled door flap outside
  for (let y = 1; y <= H - 1; y += 0.8)
    solid.push({ x: hx - 0.75, y, z: hz - 0.55, s: 0.38, color: rand() < 0.3 ? PALETTE.metal : PALETTE.metalDark });
  solid.push({ x: hx - 0.75, y: H * 0.325, z: hz - 0.35, s: 0.55, color: PALETTE.ironDark });
  if (wV >= 10) {
    for (let iy = 0; iy < 3; iy++)
      for (let ix = 0; ix < 5; ix++)
        solid.push({
          x: -hx + 2.6 + ix * 1.6, y: 13.6 * scale - iy * 1.7 * scale, z: hz + 0.05,
          s: 1.5, color: iy === 0 ? T.canvasBand : T.canvas,
        });
  }

  // white floor tray lip just inside the walls (reads through the open mouth)
  if (wV >= 10 && dV >= 10) {
    const rim = (x: number, z: number): void => {
      solid.push({ x, y: 0.65, z, s: 1.9, color: rand() < 0.15 ? T.mylarSeam : T.mylar });
    };
    for (let ix = 0; ix < gx.n; ix++) {
      rim(gx.at(ix), -hz + 2);
      rim(gx.at(ix), hz - 2);
    }
    for (let iz = 0; iz < gz.n; iz++) {
      rim(-hx + 2, gz.at(iz));
      rim(hx - 2, gz.at(iz));
    }
  }

  // tent poles proud at the four corners
  for (const [px, pz] of [[-hx + 1, -hz + 1], [hx - 1, -hz + 1], [-hx + 1, hz - 1], [hx - 1, hz - 1]] as Array<[number, number]>)
    for (let y = 1; y <= H; y += 1)
      solid.push({ x: px, y, z: pz, s: 0.72, color: Math.round(y) % 4 === 0 ? PALETTE.metalDark : PALETTE.metal });

  return group([solidMesh(solid)]);
}

// ---------------------------------------------------------------------------
// Indoor grow room — 2.6 m painted far walls, mylar panels and blackout door.
// Open-topped; shelves and grow equipment are separate placed assets.
// ---------------------------------------------------------------------------

export function makeIndoorShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5201);
  const solid: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (5-voxel clamp).
  const H = explicitHeightVoxels(spec, 5) ?? Math.max(5, Math.round(26 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);

  // painted far walls: dark baseboard, tan wainscot, pale upper — with a
  // subtle per-cell dither so the plaster reads, never noise
  const paint = (y: number): number => (y <= 1.2 ? T.paintTrim : y <= 9 * scale ? T.paintLower : T.paintUpper);
  const wallCell = (x: number, z: number, y: number, s: number): void => {
    let c = paint(y);
    const r = rand();
    if (r < 0.05) c = mixColor(c, PALETTE.black, 0.12);
    else if (r > 0.96) c = mixColor(c, PALETTE.cream, 0.14);
    solid.push({ x, y, z, s, color: c });
  };
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      wallCell(gx.at(ix), -hz + st / 2, y, gy.sp * 1.06);
    }
  for (let iz = 1; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      wallCell(-hx + st / 2, gz.at(iz), y, gy.sp * 1.06);
    }
  // top plate band closes the open-topped cut along the far walls
  for (let ix = 0; ix < gx.n; ix++)
    solid.push({ x: gx.at(ix), y: H - st * 0.45, z: -hz + st / 2, s: gx.sp * 1.12, color: T.paintTrim });
  for (let iz = 1; iz < gz.n; iz++)
    solid.push({ x: -hx + st / 2, y: H - st * 0.45, z: gz.at(iz), s: gz.sp * 1.12, color: T.paintTrim });

  // taped mylar reflector panels on the far walls (bright sheen + seams)
  const mylarPanel = (fixed: 'x' | 'z', center: number): void => {
    for (let a = 0; a < 6; a++)
      for (let b = 0; b < 6; b++) {
        const along = center - 6 + (a + 0.5) * 2;
        const y = 8 * scale + (b + 0.5) * 2 * scale;
        const c = a === 0 || b === 0 ? T.mylarSeam : T.mylar;
        if (fixed === 'x') solid.push({ x: -hx + st / 2 + 0.75, y, z: along, s: 2.15, color: c });
        else solid.push({ x: along, y, z: -hz + st / 2 + 0.75, s: 2.15, color: c });
      }
  };
  if (dV >= 30) {
    mylarPanel('x', -hz * 0.45);
    mylarPanel('x', hz * 0.3);
  }
  if (wV >= 30) mylarPanel('z', hx * 0.35);

  // blackout door curtain on the back wall
  const cx = Math.min(hx - 9, hx * 0.55);
  if (wV >= 16) {
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 11; b++)
        solid.push({
          x: cx + (a + 0.5) * 2, y: 1 + (b + 0.5) * 2 * scale, z: -hz + st / 2 - 0.7,
          s: 2.2, color: a === 1 ? T.canvasBand : T.canvas,
        });
    for (let x = cx - 1; x <= cx + 7; x += 1.4)
      solid.push({ x, y: H - 2.4, z: -hz + st / 2 - 0.7, s: 1.2, color: PALETTE.metalDark });
  }
  return group([solidMesh(solid)]);
}
