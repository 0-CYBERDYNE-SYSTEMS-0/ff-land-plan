/**
 * Growing-surface equipment — cedar bench, ebb-and-flood table, NFT channel
 * bench, DWC raft pond. Sized from quality/RESEARCH-CEA-ENVIRONMENTS.md
 * Part B. Every maker returns a fresh THREE.Object3D centered at the origin
 * in XZ with the ground plane at y = 0 (1 voxel = 10 cm), built from seeded
 * rng + PALETTE-derived tones + merged voxel geometry. No lights, no caches,
 * no InstancedMesh; glow reads via unlit basic-material vertex colors.
 * (Split from the former monolithic interior.ts — see interior/index.ts.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { C, plankTone, weighted } from '../../structures/shared';
import { T, cylShell, disc, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Cedar/aluminum growing bench — 0.7 m deep top at 0.8 m (#31)
// ---------------------------------------------------------------------------

export function makeBench({ wM = 1.8 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6101);
  const solid: Voxel[] = [];
  const L = Math.max(12, Math.round(wM * 10));
  const D = 7;
  const x0 = -L / 2;

  // aluminum legs with feet
  for (const [lx, lz] of [[x0 + 1, 1], [x0 + L - 1, 1], [x0 + 1, D - 1], [x0 + L - 1, D - 1]] as Array<[number, number]>)
    for (let y = 0.5; y <= 7.2; y += 1)
      solid.push({ x: lx, y, z: lz - D / 2, s: 0.85, color: y % 3 === 0 ? PALETTE.metalDark : PALETTE.metal });

  // cedar slat top with air gaps (rows along x)
  for (let x = x0 + 0.5; x <= x0 + L - 0.5; x += 1.5)
    for (let z = -D / 2 + 0.7; z <= D / 2 - 0.7; z += 1.5)
      solid.push({ x, y: 8, z, s: 1.45, color: plankTone(rand, C.plankWeathered, PALETTE.woodDark, PALETTE.plank) });
  // rim rails
  for (let x = x0 + 0.5; x <= x0 + L - 0.5; x += 1.5)
    for (const z of [-D / 2 + 0.7, D / 2 - 0.7])
      solid.push({ x, y: 8.55, z, s: 1.0, color: C.postWood });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Ebb-and-flood table — 2.5 × 1.3 m watertight tray on legs (#17)
// ---------------------------------------------------------------------------

export function makeFloodTable({ wM = 2.5 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6201);
  const solid: Voxel[] = [];
  const L = Math.max(14, Math.round(wM * 10));
  const D = Math.max(6, Math.min(13, Math.round(L * 0.52)));
  const x0 = -L / 2;

  // slim legs
  for (const lx of [x0 + 2, x0 + L - 2])
    for (const lz of [-D / 2 + 2, D / 2 - 2])
      for (let y = 0.5; y <= 6; y += 1)
        solid.push({ x: lx, y, z: lz, s: 0.9, color: y % 3 === 0 ? PALETTE.metalDark : PALETTE.metal });

  // white tray: floor + raised rim walls
  for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.4)
    for (let z = -D / 2 + 1; z <= D / 2 - 1; z += 1.4)
      solid.push({ x, y: 7, z, s: 1.35, color: rand() < 0.1 ? mixColor(T.trayWhite, PALETTE.gravel, 0.14) : T.trayWhite });
  for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.4)
    for (const z of [-D / 2 + 1, D / 2 - 1])
      solid.push({ x, y: 7.7, z, s: 1.35, color: T.trayWhite });
  for (let z = -D / 2 + 1.6; z <= D / 2 - 1.6; z += 1.4)
    for (const x of [x0 + 0.6, x0 + L - 0.6])
      solid.push({ x, y: 7.7, z, s: 1.35, color: T.trayWhite });
  // flood water glinting across the floor + drain fitting
  for (let x = x0 + 2.4; x <= x0 + L - 2.4; x += 2.2)
    for (let z = -D / 2 + 2.6; z <= D / 2 - 2.6; z += 2.2)
      if (rand() < 0.5)
        solid.push({ x, y: 7.5, z, s: 1.1, color: T.waterEdge });
  solid.push({ x: x0 + 1.6, y: 7.6, z: 0, s: 0.8, color: PALETTE.metalDark });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// NFT channel bench — sloped white gullies, lettuce lattice, collector +
// reservoir drum under the low end (#18)
// ---------------------------------------------------------------------------

export function makeNftBench({ wM = 2.4, rows = 3 }: { wM?: number; rows?: number } = {}): THREE.Object3D {
  const rand = rng(6601);
  const solid: Voxel[] = [];
  const L = Math.max(16, Math.round(wM * 10));
  const nR = Math.max(1, Math.min(4, rows));
  const x0 = -L / 2;

  // bench legs + cross frame
  for (const lx of [x0 + 2, 0, x0 + L - 2])
    for (const lz of [-3.5, 3.5])
      for (let y = 0.5; y <= 6; y += 1)
        solid.push({ x: lx, y, z: lz, s: 0.85, color: y % 3 === 0 ? PALETTE.metalDark : PALETTE.metal });
  for (const lz of [-3.5, 3.5])
    for (let x = x0 + 1; x <= x0 + L - 1; x += 1.6)
      solid.push({ x, y: 6.4, z: lz, s: 1.1, color: PALETTE.metalDark });

  // gently sloped channels (≈1% fall) with plants on a 20 cm lattice
  for (let r2 = 0; r2 < nR; r2++) {
    const z = (r2 - (nR - 1) / 2) * 2.8;
    const yTop = (x: number): number => 7.5 - ((x - x0) / L) * 0.7;
    for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.1) {
      const t = yTop(x);
      solid.push({ x, y: t - 0.55, z, s: 1.1, color: rand() < 0.2 ? mixColor(T.trayWhite, PALETTE.gravel, 0.16) : T.trayWhite });
      for (const rz of [-0.62, 0.62])
        solid.push({ x, y: t, z: z + rz, s: 0.62, color: T.trayWhite });
    }
    for (let x = x0 + 1.6; x <= x0 + L - 1.6; x += 2) {
      const t = yTop(x);
      solid.push({ x, y: t + 0.1, z, s: 0.6, color: PALETTE.soilDark }); // net pot hole
      solid.push({
        x, y: t + 0.5, z, s: 0.85,
        color: weighted([[PALETTE.leafLight, 0.45], [PALETTE.leaf, 0.4], [PALETTE.leafYoung, 0.15]], rand()),
      });
      if (rand() < 0.4) solid.push({ x, y: t + 0.95, z, s: 0.5, color: PALETTE.leaf });
    }
  }

  // collector pipe at the low end + drop to a reservoir drum + pump
  for (let z = -3.6; z <= 3.6; z += 1.1)
    solid.push({ x: x0 + L + 0.4, y: 7.2, z, s: 1.0, color: T.pipeBlack });
  cylShell(solid, x0 + L - 2.4, 0, 0.5, 6.2, 2.1, (y) => (Math.floor(y) % 4 === 0 ? mixColor(T.drumBlue, PALETTE.black, 0.25) : T.drumBlue), 1.1);
  disc(solid, x0 + L - 2.4, 0, 6.5, 1.7, 1.5, () => PALETTE.waterDeep);
  solid.push({ x: x0 + L - 2.4, y: 7.1, z: 0, s: 0.9, color: PALETTE.charcoal });
  solid.push({ x: x0 + L - 5, y: 0.9, z: 3.4, s: 1.4, color: PALETTE.charcoal });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// DWC raft pond — liner rim, water plane, floating white rafts with lettuce
// holes, bubble streams (#19, Cornell raft dims). `showPlants` (default true)
// toggles the decorative lettuce in the net pots; planner renders pass false
// so visible crops only come from saved plan planting.
// ---------------------------------------------------------------------------

export function makeDwcRaft({ wM = 2.4, dM = 1.2, showPlants = true }: { wM?: number; dM?: number; showPlants?: boolean } = {}): THREE.Object3D {
  const rand = rng(6401);
  const solid: Voxel[] = [];
  const W = Math.max(14, Math.round(wM * 10));
  const D = Math.max(10, Math.round(dM * 10));

  // pond liner rim
  for (let ix = 0; ix < W / 2; ix++)
    for (const z of [-D / 2 + 1, D / 2 - 1]) {
      const x = -W / 2 + (ix + 0.5) * 2;
      solid.push({ x, y: 1.2, z, s: 2.1, color: weighted([[PALETTE.soilDark, 0.5], [PALETTE.black, 0.3], [PALETTE.mulch, 0.2]], rand()) });
    }
  for (let iz = 1; iz < D / 2; iz++)
    for (const x of [-W / 2 + 1, W / 2 - 1]) {
      const z = -D / 2 + (iz + 0.5) * 2;
      solid.push({ x, y: 1.2, z, s: 2.1, color: weighted([[PALETTE.soilDark, 0.5], [PALETTE.black, 0.3], [PALETTE.mulch, 0.2]], rand()) });
    }
  // water surface, deeper toward the middle
  for (let ix = 1; ix < W / 2 - 1; ix++)
    for (let iz = 1; iz < D / 2 - 1; iz++) {
      const x = -W / 2 + (ix + 0.5) * 2;
      const z = -D / 2 + (iz + 0.5) * 2;
      const deep = Math.abs(x) < W * 0.22 && Math.abs(z) < D * 0.2;
      solid.push({ x, y: 1.5, z, s: 2.05, color: deep ? PALETTE.waterDeep : PALETTE.water });
    }

  // floating rafts: 1.2 × 0.6 m boards tiling most of the pond, leaving an
  // open-water band at the corners where the diffusers bubble
  for (let rx = -W / 2 + 2.4; rx <= W / 2 - 8; rx += 13.5)
    for (let rz = -D / 2 + 1.8; rz + 3 <= D / 2 - 1.2; rz += 4) {
      for (let ix = 0; ix < 6; ix++)
        for (let iz = 0; iz < 3; iz++)
          solid.push({ x: rx + ix * 1.15, y: 2.2, z: rz + iz * 1.15, s: 1.2, color: T.trayWhite });
      for (let ix = 0; ix < 5; ix++)
        for (let iz = 0; iz < 2; iz++) {
          const hx2 = rx + 0.6 + ix * 1.15;
          const hz2 = rz + 0.6 + iz * 1.15 + 0.5;
          solid.push({ x: hx2, y: 2.5, z: hz2, s: 0.7, color: PALETTE.soilDark }); // net pot
          if (showPlants)
            solid.push({
              x: hx2, y: 3.0, z: hz2, s: 0.95,
              color: weighted([[PALETTE.leafLight, 0.45], [PALETTE.leaf, 0.4], [PALETTE.leafYoung, 0.15]], rand()),
            });
        }
    }
  // bubble streams roiling at the open-water corners (aerated ponds)
  for (const [bx, bz] of [[-(W / 2 - 2.2), D / 2 - 2.2], [W / 2 - 2.2, -(D / 2 - 2.2)]] as Array<[number, number]>)
    for (let y = 0.6; y <= 1.5; y += 0.45)
      solid.push({ x: bx + (Math.round(y * 10) % 3 - 1) * 0.35, y, z: bz, s: 0.4, color: PALETTE.waterLight });

  return solidMesh(solid);
}
