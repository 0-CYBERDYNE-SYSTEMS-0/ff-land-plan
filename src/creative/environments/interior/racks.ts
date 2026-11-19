/**
 * Rack + shelf equipment — multi-tier rack rows and consumer wire shelves.
 * (Split from the former monolithic interior.ts — see interior/index.ts for
 * the shared construction language: 1 voxel = 10 cm, ground plane y = 0,
 * seeded rng only, PALETTE-derived tones, fresh meshes per call.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, glowMesh, paneMesh, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Multi-tier rack row — posts, decks, 1020 trays, LED strips, greens carpet
// (#26, PSU 60 cm tier pitch)
// ---------------------------------------------------------------------------

export interface RackOpts {
  wM?: number;
  tiers?: number;
  glow?: 'pink' | 'warm';
  canopy?: boolean;
}

export function makeRackRow({ wM = 2.4, tiers = 4, glow = 'warm', canopy = true }: RackOpts = {}): THREE.Object3D {
  const rand = rng(6301);
  const solid: Voxel[] = [];
  const lit: Voxel[] = [];
  const L = Math.max(12, Math.round(wM * 10));
  const D = 6;
  const nT = Math.max(2, Math.min(6, tiers));
  const topY = 3 + (nT - 1) * 5.5 + 2.5;
  const x0 = -L / 2;

  // uprights at the ends and every ~1.2 m
  const postXs: number[] = [x0 + 0.9];
  for (let x = x0 + 12; x < x0 + L - 5; x += 12) postXs.push(x);
  if (x0 + L - 0.9 - postXs[postXs.length - 1] > 4) postXs.push(x0 + L - 0.9);
  for (const px of postXs)
    for (const pz of [-D / 2 + 0.9, D / 2 - 0.9])
      for (let y = 0.5; y <= topY; y += 1.1)
        solid.push({ x: px, y, z: pz, s: 1.05, color: Math.round(y * 10) % 33 < 11 ? PALETTE.metalDark : PALETTE.iron });

  for (let k = 0; k < nT; k++) {
    const y = 3 + k * 5.5;
    // slatted deck
    for (let x = x0 + 0.5; x <= x0 + L - 0.5; x += 1.6)
      for (let z = -D / 2 + 0.6; z <= D / 2 - 0.6; z += 1.6)
        solid.push({ x, y, z, s: 1.5, color: rand() < 0.15 ? PALETTE.metalDark : PALETTE.metal });
    // LED strip under the deck above the canopy
    const hot = glow === 'pink' ? T.glowPinkHot : T.glowWarmHot;
    const mild = glow === 'pink' ? T.glowPink : T.glowWarm;
    let gi = 0;
    for (let x = x0 + 1.2; x <= x0 + L - 1.2; x += 2.2, gi++)
      lit.push({ x, y: y - 0.6, z: 0, s: 1.3, color: gi % 3 === 1 ? hot : mild });
    // trays + greens lattice
    for (let x = x0 + 2; x <= x0 + L - 5; x += 6.4)
      for (const tz of [-D / 2 + 1.7, D / 2 - 1.7]) {
        for (let ix = 0; ix < 5; ix++)
          for (let iz = 0; iz < 2; iz++)
            solid.push({ x: x + ix * 1.05, y: y + 0.45, z: tz - 0.5 + iz, s: 1.0, color: T.trayWhite });
        if (canopy)
          for (let ix = 0; ix < 4; ix++)
            for (let iz = 0; iz < 2; iz++)
              if (rand() < 0.85)
                solid.push({
                  x: x + 0.5 + ix * 1.3, y: y + 1.15, z: tz - 0.5 + iz * 1.4, s: 0.95,
                  color: weighted([[PALETTE.leaf, 0.5], [PALETTE.leafLight, 0.3], [PALETTE.leafYoung, 0.2]], rand()),
                });
      }
  }
  // top rail + a small driver box
  for (let z = -D / 2 + 0.6; z <= D / 2 - 0.6; z += 1.6)
    solid.push({ x: x0 + 1.5, y: topY + 1, z, s: 1.2, color: PALETTE.metalDark });

  return group([solidMesh(solid), glowMesh(lit)]);
}

// ---------------------------------------------------------------------------
// Wire grow shelf — consumer chrome rack, 3 glowing tiers, domes, timer
// strip (A8)
// ---------------------------------------------------------------------------

export function makeWireShelf(): THREE.Object3D {
  const rand = rng(6901);
  const solid: Voxel[] = [];
  const dome: Voxel[] = [];
  const lit: Voxel[] = [];
  const W = 5;
  const D = 4;
  const H = 18;

  // chrome posts + castors
  for (const [px, pz] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]] as Array<[number, number]>) {
    solid.push({ x: px, y: 0.3, z: pz, s: 0.7, color: PALETTE.metalDark });
    for (let y = 1; y <= H; y += 0.9)
      solid.push({ x: px, y, z: pz, s: 0.55, color: mixColor(PALETTE.metal, PALETTE.white, 0.45) });
  }
  // wire shelves: slim slats with air gaps between
  for (const y of [4.5, 10, 15.5]) {
    for (let x = -W / 2 + 0.4; x <= W / 2 - 0.4; x += 1.2)
      for (let z = -D / 2 + 0.4; z <= D / 2 - 0.4; z += 1.2)
        solid.push({ x, y, z, s: 1.05, color: mixColor(PALETTE.metal, PALETTE.white, 0.3) });
    // trays with greens on every tier
    for (const tz of [-1, 1]) {
      for (let ix = 0; ix < 4; ix++)
        for (let iz = 0; iz < 2; iz++)
          solid.push({ x: -2 + ix * 1.05, y: y + 0.4, z: tz - 0.5 + iz, s: 1.0, color: T.trayWhite });
      for (let ix = 0; ix < 4; ix++)
        for (let iz = 0; iz < 2; iz++)
          if (rand() < 0.85)
            solid.push({
              x: -2 + ix * 1.05, y: y + 1.05, z: tz - 0.5 + iz, s: 0.8,
              color: weighted([[PALETTE.leafLight, 0.4], [PALETTE.leafYoung, 0.35], [PALETTE.leaf, 0.25]], rand()),
            });
    }
    // LED shop bar under each shelf
    let gi = 0;
    for (let x = -W / 2 + 0.8; x <= W / 2 - 0.8; x += 1.6, gi++)
      lit.push({ x, y: y - 0.35, z: 0, s: 1.1, color: gi % 2 === 0 ? T.glowWarmHot : T.glowWarm });
  }
  // clear humidity dome fogged on the lowest tier
  for (let iy = 0; iy < 3; iy++) {
    const w = [2.4, 2.0, 1.0][iy];
    for (let x = -w; x <= w; x += 1)
      for (let z = -w * 0.6; z <= w * 0.6; z += 1)
        dome.push({ x, y: 5.4 + iy * 0.8, z, s: 0.95, color: T.glassPane });
  }
  // timer power strip dangling at the side + cord
  solid.push({ x: W / 2 + 0.9, y: 12.5, z: 0, s: 1.5, color: PALETTE.charcoal });
  solid.push({ x: W / 2 + 0.9, y: 12.5, z: 0.95, s: 0.7, color: T.screenGlow });
  for (let y = 12; y >= 5; y -= 0.9)
    solid.push({ x: W / 2 + 0.9, y, z: 0.4, s: 0.28, color: PALETTE.black });
  for (let y = 4.6; y >= 1; y -= 0.9)
    solid.push({ x: W / 2 + 0.7, y, z: 1.2, s: 0.28, color: PALETTE.black });

  return group([solidMesh(solid), paneMesh(dome, 0.42, PALETTE.glass), glowMesh(lit)]);
}
