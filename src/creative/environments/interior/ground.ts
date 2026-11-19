/**
 * Ground dressing — diorama floor plates (soil / concrete / gravel / mylar)
 * and dashed aisle tape. (Split from the former monolithic interior.ts —
 * see interior/index.ts for the shared construction language.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Diorama floor plate — soil / concrete / gravel / mylar styles
// ---------------------------------------------------------------------------

export type FloorStyle = 'soil' | 'concrete' | 'gravel' | 'mylar';

export function makeFloorPlate({ wM, dM, style }: { wM: number; dM: number; style: FloorStyle }): THREE.Object3D {
  const seeds: Record<FloorStyle, number> = { soil: 7101, concrete: 7102, gravel: 7103, mylar: 7104 };
  const rand = rng(seeds[style]);
  const solid: Voxel[] = [];
  const wV = Math.max(10, Math.round(wM * 10));
  const dV = Math.max(10, Math.round(dM * 10));
  const st = wV * dV > 24000 ? 3 : 2;
  for (let ix = 0; ix < Math.ceil(wV / st); ix++)
    for (let iz = 0; iz < Math.ceil(dV / st); iz++) {
      const x = -wV / 2 + (ix + 0.5) * st;
      const z = -dV / 2 + (iz + 0.5) * st;
      let c: number;
      switch (style) {
        case 'soil':
          c = weighted([[PALETTE.soilDark, 0.45], [PALETTE.soil, 0.4], [PALETTE.mulch, 0.15]], rand());
          if ((x + wV / 2) % 6 < st) c = mixColor(c, PALETTE.black, 0.18); // furrow rows
          break;
        case 'concrete':
          c = weighted([[T.concrete, 0.55], [T.concreteLight, 0.3], [PALETTE.gravelDark, 0.15]], rand());
          if ((x + wV / 2) % 14 < st || (z + dV / 2) % 14 < st) c = mixColor(T.concrete, PALETTE.black, 0.25);
          break;
        case 'gravel':
          c = weighted([[PALETTE.gravel, 0.4], [PALETTE.gravelDark, 0.35], [PALETTE.stone, 0.25]], rand());
          break;
        case 'mylar':
          c = rand() < 0.2 ? T.mylarSeam : T.mylar;
          if ((x + wV / 2) % 10 < st || (z + dV / 2) % 10 < st) c = PALETTE.metal;
          break;
      }
      solid.push({ x, y: st * 0.42, z, s: st, color: c });
    }
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Floor tape lines — dashed aisle markings (A9e)
// ---------------------------------------------------------------------------

export function makeTapeLines({ wM, dM }: { wM: number; dM: number }): THREE.Object3D {
  const solid: Voxel[] = [];
  for (let z = -dM * 5 + 2; z <= dM * 5 - 2; z += 2.2)
    solid.push({ x: 0, y: 0.5, z, s: 0.85, color: T.tape });
  for (let x = -wM * 5 + 2; x <= wM * 5 - 2; x += 2.2)
    solid.push({ x, y: 0.5, z: 0, s: 0.85, color: T.tape });
  return solidMesh(solid);
}
