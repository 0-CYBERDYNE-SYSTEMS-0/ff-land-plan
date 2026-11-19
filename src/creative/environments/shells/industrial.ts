/**
 * Industrial shells — vertical-farm warehouse hall + container farm (A9/A10).
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, type ShellSpec } from './spec';

// ---------------------------------------------------------------------------
// Warehouse enclosure — 4.0 m dark far walls, roof trusses and skylights.
// Lighting, HVAC and grow racks are separate placed assets (A9).
// ---------------------------------------------------------------------------

export function makeWarehouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5501);
  const solid: Voxel[] = [];
  const skylight: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (8-voxel clamp).
  const H = explicitHeightVoxels(spec, 8) ?? Math.max(8, Math.round(40 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);

  // dark far walls with vertical seam columns every 12 voxels; rows are
  // centered over 0..H so the parapet lands at the 4 m mark exactly
  const panel = (i: number): number =>
    i % 12 < st ? T.panelSeam : rand() < 0.06 ? mixColor(T.panelDark, PALETTE.black, 0.2) : T.panelDark;
  const rowsH = Math.max(1, Math.round(H / st));
  const stepH = H / rowsH;
  const wallS = Math.max(st, stepH) * 1.06;
  for (let iy = 0; iy < rowsH; iy++) {
    const y = (iy + 0.5) * stepH;
    for (let ix = 0; ix < gx.n; ix++)
      solid.push({ x: gx.at(ix), y, z: -hz + st / 2, s: wallS, color: panel(ix) });
    for (let iz = 1; iz < gz.n; iz++)
      solid.push({ x: -hx + st / 2, y, z: gz.at(iz), s: wallS, color: panel(iz) });
  }
  // concrete curb + safety yellow curb line at the wall bases
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    solid.push({ x, y: 0.9, z: -hz + 1.4, s: 2.1, color: T.concrete });
    solid.push({ x, y: 2.3, z: -hz + 1.4, s: 1.6, color: T.tape });
  }
  for (let iz = 1; iz < gz.n; iz++) {
    const z = gz.at(iz);
    solid.push({ x: -hx + 1.4, y: 0.9, z, s: 2.1, color: T.concrete });
    solid.push({ x: -hx + 1.4, y: 2.3, z, s: 1.6, color: T.tape });
  }

  // roof trusses spanning X at intervals — beams + king posts, NO ceiling
  const tieY = H * 0.825;
  const chordY = H * 0.95;
  const postY0 = H * 0.84;
  const postY1 = H * 0.95;
  const trussStep = Math.max(24, Math.round(dV / 8));
  for (let z = -hz + trussStep; z < hz - 4; z += trussStep) {
    for (let x = -hx + 3; x <= hx - 3; x += 2.4)
      solid.push({ x, y: tieY, z, s: 2.4, color: T.galvDark }); // bottom tie
    for (let x = -hx + 6; x <= hx - 6; x += 3)
      solid.push({ x, y: chordY, z, s: 1.8, color: mixColor(PALETTE.metal, PALETTE.metalDark, 0.4) }); // top chord
    for (const px of [-hx * 0.5, 0, hx * 0.5])
      for (let y = postY0; y < postY1; y += 1.6)
        solid.push({ x: px, y, z, s: 1.5, color: PALETTE.iron }); // king posts
  }

  // dashed floor tape lines marking the aisle
  for (const lx of [-hx * 0.28, hx * 0.42]) {
    if (Math.abs(lx) > hx - 4) continue;
    for (let z = -hz + 4; z <= hz - 4; z += 2.2)
      solid.push({ x: lx, y: 0.45, z, s: 0.85, color: T.tape });
  }

  // translucent skylight strips in the truss bays — low-opacity panes so the
  // open top reads as a glazed hall roof instead of a sky hole at obliques
  const skyS = Math.max(2.2, st * 1.1);
  for (let z = -hz + trussStep / 2; z < hz - 2; z += trussStep)
    for (let x = -hx + 4; x <= hx - 4; x += skyS * 1.15)
      skylight.push({ x, y: chordY, z, s: skyS, color: T.glassPane });

  // roll-up door on the far (-X) wall: slat curtain between proud guide
  // tracks and bottom seal (curtain span clamped inside shallow walls)
  const doorW = Math.max(6, Math.min(18, Math.round(dV * 0.26)));
  const doorHalf = Math.min(doorW / 2, hz - 1.2);
  const doorTop = Math.min(24, H - 4);
  if (doorTop > 4) {
    for (let y = 3.5; y <= doorTop; y += 2)
      for (let z = -doorHalf + 1; z <= doorHalf - 1; z += 1.8)
        solid.push({ x: -hx + 2.2, y, z, s: 1.95, color: y % 6 < 2 ? T.galvDark : PALETTE.metal });
    for (let z = -doorHalf + 0.8; z <= doorHalf - 0.8; z += 1.6)
      solid.push({ x: -hx + 2.4, y: 2.8, z, s: 1.7, color: T.panelSeam }); // bottom seal
    for (const gz of [-doorHalf - 0.6, doorHalf + 0.6])
      for (let y = 2; y <= doorTop + 2.5; y += 1.7)
        solid.push({ x: -hx + 2.7, y, z: gz, s: 1.05, color: PALETTE.metalDark });
  }
  return group([solidMesh(solid), paneMesh(skylight, 0.25, PALETTE.glass)]);
}

// ---------------------------------------------------------------------------
// Container-farm shell — corrugated ISO box oriented along its long X
// dimension. Dollhouse cutaway on the near faces: the far (-Z) long wall is
// solid corrugated steel, the far (-X) short end is solid with lock rods,
// the near (+Z) long wall is cut to base/roof bands, and the near (+X) short
// end carries the door frame + one swung leaf. Vertical corrugation ribs run
// the full length of both long walls — the ISO signature. Corner castings
// and fork pockets are integral shell details (A10).
// ---------------------------------------------------------------------------

export function makeContainerShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5601);
  const solid: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (5-voxel clamp).
  const H = explicitHeightVoxels(spec, 5) ?? Math.max(5, Math.round(26 * scale));
  const st = 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gyN = Math.max(1, Math.round(H / st));
  const gySp = H / gyN;

  const rustTone = (): number =>
    weighted([[T.rust, 0.5], [T.rustDark, 0.28], [T.rustLight, 0.14], [PALETTE.woodDark, 0.08]], rand());
  // corrugation: alternating proud ridge columns read as vertical ribs.
  // On long walls the ribs run along Z (perpendicular to the long X axis),
  // emphasising the ISO length; on short ends they run along X.
  const corrugZ = (z: number, y: number, x: number, ridge: boolean): void => {
    solid.push({
      z: z + (ridge ? Math.sign(z) * 0.35 : 0), y, x,
      s: ridge ? 1.35 : 1.7,
      color: ridge ? rustTone() : mixColor(T.rustDark, PALETTE.black, 0.12),
    });
  };
  const corrugX = (x: number, y: number, z: number, ridge: boolean): void => {
    solid.push({
      x: x + (ridge ? Math.sign(x) * 0.35 : 0), y, z,
      s: ridge ? 1.35 : 1.7,
      color: ridge ? rustTone() : mixColor(T.rustDark, PALETTE.black, 0.12),
    });
  };

  // far (-Z) long wall: full corrugated, vertical ribs running along X
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gyN; iy++) {
      const x = gx.at(ix);
      const y = (iy + 0.5) * gySp;
      corrugX(x, y, -hz + st / 2, ix % 2 === 0);
    }
  // far (-X) short end: full corrugated + lock rods
  for (let iz = 0; iz < gz.n; iz++)
    for (let iy = 0; iy < gyN; iy++) {
      const z = gz.at(iz);
      const y = (iy + 0.5) * gySp;
      corrugZ(z, y, -hx + st / 2, iz % 2 === 0);
    }
  if (wV >= 20) {
    for (const rz of [-hz + 3, -hz + 6, hz - 6, hz - 3])
      for (let y = 1; y <= H - 1; y += 1.6)
        solid.push({ x: -hx + 0.35, y, z: rz, s: 0.8, color: mixColor(PALETTE.metal, PALETTE.metalDark, 0.4) });
    for (const rz of [-hz + 3, -hz + 6, hz - 6, hz - 3]) {
      solid.push({ x: -hx + 0.35, y: 3.5, z: rz, s: 1.0, color: PALETTE.ironDark });
      solid.push({ x: -hx + 0.35, y: H - 3.5, z: rz, s: 1.0, color: PALETTE.ironDark });
    }
  }

  // near (+Z) long wall cut away: keep a base band, a roof band and a far
  // corner return so the box still reads as a container from the near side
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    for (let iy = 0; iy < 2; iy++)
      corrugX(x, (iy + 0.5) * st, hz - st / 2, ix % 2 === 0);
    for (let iy = Math.floor((H - 4) / st); iy < H / st; iy++)
      corrugX(x, (iy + 0.5) * st, hz - st / 2, ix % 2 === 0);
  }
  // far corner return on the near long wall
  for (let iy = 0; iy < gyN; iy++)
    for (let iz = 0; iz < 3; iz++) {
      const z = Math.min(-hz + (iz + 0.5) * st, hz - 0.4);
      corrugX(-hx + st / 2, (iy + 0.5) * gySp, z, iz % 2 === 0);
    }

  // near (+X) short end: door frame + one leaf swung open inward
  const doorHalf = Math.min(3, dV / 4);
  for (const dz of [-doorHalf, doorHalf])
    for (let y = 0.6; y <= H; y += 1.5)
      solid.push({ x: hx - 1.2, y, z: dz, s: 1.7, color: mixColor(T.rustDark, PALETTE.black, 0.1) });
  for (let z = -doorHalf; z <= doorHalf; z += 1.8)
    solid.push({ x: hx - 1.2, y: H + 0.4, z, s: 1.8, color: mixColor(T.rustDark, PALETTE.black, 0.1) });
  // swung door leaf: corrugated panel rotated inward along the -Z side
  if (dV >= 10) {
    for (let iz = 0; iz < Math.min(10, dV - 2) / st; iz++)
      for (let iy = 0; iy < H / st; iy++) {
        const z = Math.min(-doorHalf + 0.6 + (iz + 0.5) * st, hz - st / 2);
        const y = (iy + 0.5) * st;
        corrugZ(z, y, hx - 1.2 - (iz + 0.5) * st * 0.4, iz % 2 === 0);
      }
  }

  // roof rim + corrugated roof strip along the far edge
  for (let ix = 0; ix < gx.n; ix++)
    for (let iz = 0; iz < gz.n; iz++) {
      const x = Math.max(-hx + 0.8, Math.min(hx - 0.8, gx.at(ix)));
      const z = Math.max(-hz + 0.8, Math.min(hz - 0.8, gz.at(iz)));
      const edge = iz < 2 || ix < 2 || ix >= gx.n - 2;
      if (!edge) continue;
      solid.push({ x, y: H + 1, z, s: st * 1.06, color: mixColor(T.rustDark, PALETTE.black, 0.15) });
    }

  // corner castings at all four corners (top + bottom), slightly proud but
  // kept inside the footprint envelope
  for (const [px, pz] of [[-hx + 0.45, -hz + 0.45], [hx - 0.45, -hz + 0.45], [-hx + 0.45, hz - 0.45], [hx - 0.45, hz - 0.45]] as Array<[number, number]>)
    for (const py of [1.5, H - 1.5]) {
      solid.push({ x: px, y: py, z: pz, s: 1.8, color: mixColor(T.rustDark, PALETTE.black, 0.25) });
      solid.push({ x: px, y: py, z: pz + (pz < 0 ? -0.2 : 0.2), s: 0.9, color: PALETTE.black });
    }

  // forklift pockets in the base rail of the far end
  if (wV >= 20) {
    for (const fz of [-hz + dV * 0.28, -hz + dV * 0.62])
      for (let x = -hx; x <= -hx + 2.4; x += 1.6)
        for (let y = 1.2; y <= 3.4; y += 1.6)
          solid.push({ x: Math.max(x, -hx + 0.3), y, z: fz, s: 1.5, color: PALETTE.black });
  }

  return group([solidMesh(solid)]);
}
