/**
 * Greenhouse — 2.9 m ridge glazed A-frame, white mullion grid, ridge vents,
 * thermal-screen hint plane (A2/A3). Translucent roof by policy.
 * (Split from the former monolithic shells.ts — see shells/index.ts for the
 * module contract: dollhouse discipline, translucent glazing, no lights,
 * fresh-ownership geometry, deterministic seeds.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C, weighted } from '../../structures/shared';
import { T, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, type ShellSpec } from './spec';

export function makeGreenhouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5301);
  const solid: Voxel[] = [];
  const glass: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Ridge tracks the saved usable height when present; the eave stays
  // proportional (~55% of the ridge, matching the default 16/29 ratio) with
  // a ~4-voxel floor. Without a saved height, today's fixed defaults apply.
  const ridgeH = explicitHeightVoxels(spec, 7);
  const ridge = ridgeH ?? Math.max(7, Math.round(29 * scale));
  const eave = ridgeH !== null ? Math.max(4, Math.round(ridge * 0.55)) : Math.max(5, Math.round(16 * scale));
  const roofY = (x: number): number => eave + (ridge - eave) * (1 - Math.abs(x) / hx);
  // scale pane blocks so the merged geometry stays in budget on huge canvases
  const st = Math.min(4, Math.max(2, Math.ceil(Math.sqrt((2 * hx * dV) / 8000))));
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);

  // concrete curb ring grounding the frame
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    solid.push({ x, y: 1, z: -hz + 1, s: 2.15, color: weighted([[T.concrete, 0.6], [T.concreteLight, 0.4]], rand()) });
    solid.push({ x, y: 1, z: hz - 1, s: 2.15, color: weighted([[T.concrete, 0.6], [T.concreteLight, 0.4]], rand()) });
  }
  for (let iz = 1; iz < gz.n; iz++) {
    const z = gz.at(iz);
    solid.push({ x: -hx + 1, y: 1, z, s: 2.15, color: weighted([[T.concrete, 0.6], [T.concreteLight, 0.4]], rand()) });
    solid.push({ x: hx - 1, y: 1, z, s: 2.15, color: weighted([[T.concrete, 0.6], [T.concreteLight, 0.4]], rand()) });
  }

  // glazed side walls — far faces only (dollhouse: the camera looks from
  // +X/+Z, so near panes are omitted); pane rows are centered over the
  // curb→eave span so the top course meets the eave ring whatever block
  // scale the canvas forced
  const rowsW = Math.max(1, Math.round((eave - 2.5) / st));
  const stepY = (eave - 2.5) / rowsW;
  const paneS = Math.max(st, stepY) * 1.05;
  for (let iy = 0; iy < rowsW; iy++) {
    const y = 2.5 + (iy + 0.5) * stepY;
    for (let ix = 0; ix < gx.n; ix++) {
      const x = gx.at(ix);
      glass.push({ x, y, z: -hz + st / 2, s: paneS, color: T.glassPane });
    }
    for (let iz = 1; iz < gz.n; iz++) {
      const z = gz.at(iz);
      glass.push({ x: -hx + st / 2, y, z, s: paneS, color: T.glassPane });
    }
  }

  // glazed gable ends filling the roof triangle
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    const top = roofY(x);
    for (let y = eave; y <= top; y += st) {
      glass.push({ x, y: y + st / 2, z: -hz + st / 2, s: st * 1.05, color: T.glassPane });
      glass.push({ x, y: y + st / 2, z: hz - st / 2, s: st * 1.05, color: T.glassPane });
    }
  }

  // roof planes: stepped panes following the slope on both sides of the ridge
  const ventBands: Array<[number, number]> = [
    [-hz + dV * 0.24, -hz + dV * 0.34],
    [-hz + dV * 0.62, -hz + dV * 0.72],
  ];
  const inVent = (x: number, z: number): boolean => {
    if (x < st || x > hx * 0.45) return false;
    return ventBands.some(([za, zb]) => z >= za && z <= zb);
  };
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    if (Math.abs(x) < st * 0.75) continue; // ridge beam takes the center
    const yr = Math.round(roofY(x) * 2) / 2;
    for (let iz = 0; iz < gz.n; iz++) {
      const z = gz.at(iz);
      if (inVent(x, z)) continue; // propped-open vent slots
      glass.push({ x, y: yr, z, s: st * 1.12, color: T.glassPane });
    }
  }

  // white mullion grid: vertical wall posts + eave ring + ridge + roof bars
  const mullStep = Math.max(10, Math.round(wV / 12));
  const mullXs: number[] = [];
  for (let x = -hx + mullStep; x < hx - 2; x += mullStep) mullXs.push(x);
  for (const mx of mullXs)
    for (const wz of [-hz + 1, hz - 1])
      for (let y = 2.5; y <= eave; y += 2)
        solid.push({ x: mx, y, z: wz, s: 1.05, color: C.frameWhite });
  for (const wz of [-hz + 1, hz - 1])
    for (let x = -hx + 2; x <= hx - 2; x += 2.2)
      solid.push({ x, y: eave + 0.3, z: wz, s: 1.1, color: C.frameWhite });
  for (const mx of [-hx + 1, hx - 1])
    for (let z = -hz + 2; z <= hz - 2; z += 2.2)
      solid.push({ x: mx, y: eave + 0.3, z, s: 1.1, color: C.frameWhite });
  // roof glazing bars running DOWN the slope, spaced along the ridge (the
  // A-frame grid signature — kept sparse so big canvases stay in budget)
  const barStepZ = Math.max(10, Math.round(dV / 12));
  for (let z = -hz + barStepZ; z < hz - 4; z += barStepZ)
    for (let x = -hx + 2; Math.abs(x) < hx - 1; x += 3)
      solid.push({ x, y: Math.round(roofY(x) * 2) / 2 + 0.4, z, s: 1.0, color: C.frameWhite });
  // ridge beam + finials at both gable peaks
  const rz = spanBlocks(hz, 2.2);
  for (let iz = 0; iz < rz.n; iz++)
    solid.push({ x: 0, y: ridge + 0.35, z: rz.at(iz), s: 1.25, color: C.frameWhite });
  for (const gz of [-hz, hz]) {
    solid.push({ x: 0, y: ridge + 1.4, z: gz, s: 0.9, color: PALETTE.metal });
    solid.push({ x: 0, y: ridge + 2.2, z: gz, s: 0.55, color: PALETTE.metalDark });
  }

  // ridge vent flaps hovering over the open slots on wax-jack posts
  // (skipped on canvases too shallow for a vent bay)
  if (hx * 0.45 > st * 2) {
    for (const [za, zb] of ventBands)
      for (let ix = 0; ix < (hx * 0.45) / st; ix++) {
        const x = st + (ix + 0.5) * st;
        const yr = Math.round(roofY(x) * 2) / 2;
        for (let z = za + st / 2; z <= zb; z += st)
          glass.push({ x, y: yr + 1.5, z, s: st * 1.05, color: T.glassPane });
      }
    for (const [za] of ventBands)
      for (const pz of [za + 1.5, za + (ventBands[0][1] - ventBands[0][0]) - 1.5]) {
        const yr = Math.round(roofY(st * 2) * 2) / 2;
        solid.push({ x: st * 2, y: yr + 0.2, z: pz, s: 0.55, color: PALETTE.metal });
      }
  }
  // dutch door on the near gable: white frame, solid lower panel, glazed top
  const doorTop = Math.min(21 * scale, ridge - 4);
  if (wV >= 10) {
    for (let y = 2.5; y <= 11 * scale; y += 1.2)
      for (let x = -2.5; x <= 2.5; x += 1.25)
        solid.push({ x, y, z: hz - 0.6, s: 1.28, color: rand() < 0.15 ? mixColor(C.frameWhite, PALETTE.gravelDark, 0.2) : C.frameWhite });
    for (let y = 11 * scale; y <= doorTop; y += 1.4)
      for (let x = -2.5; x <= 2.5; x += 1.4)
        glass.push({ x, y, z: hz - 0.6, s: 1.35, color: T.glassPane });
    for (const dx of [-3.3, 3.3])
      for (let y = 2.5; y <= doorTop; y += 1.3)
        solid.push({ x: dx, y, z: hz - 0.6, s: 1.35, color: C.frameWhite });
    for (let x = -3.3; x <= 3.3; x += 1.3)
      solid.push({ x, y: doorTop + 0.7, z: hz - 0.6, s: 1.35, color: C.frameWhite });
    solid.push({ x: 2.7, y: 9.5 * scale, z: hz - 0.1, s: 0.55, color: PALETTE.metal });
  }

  // louvre vents across the far gable
  if (wV >= 10) {
    for (let x = -4; x <= 4; x += 1.2)
      for (const ly of [12.5 * scale, 14 * scale, 15.5 * scale])
        solid.push({ x, y: ly, z: -hz + 0.7, s: 1.15, color: ly === 14 * scale ? mixColor(C.frameWhite, PALETTE.gravelDark, 0.25) : C.frameWhite });
  }

  return group([
    solidMesh(solid),
    paneMesh(glass, 0.35, PALETTE.glass),
  ]);
}
