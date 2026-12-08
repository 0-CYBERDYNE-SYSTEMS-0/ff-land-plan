/**
 * Lane E — protected-cultivation dioramas: glass greenhouse grow, aquaponics
 * greenhouse, NFT gully greenhouse (A2/A11/A12). Miniature dioramas of the
 * indoor/protected growing archetypes at plausible 3–8 m footprints, all
 * deterministically composed (fixed seeds, no Math.random anywhere).
 *
 * Wave-2 composition pass (W2-CRIT-R1): continuous crop runs replace speck
 * plantings, the aquaponics water loop is PIPEd (tanks → swirl → rafts),
 * each glasshouse gets one amber sun-catch pool baked into its floor, and
 * door-end staging differentiates the three silhouettes.
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { PALETTE, Voxel, mixColor } from '@/creative/voxel';
import { makeCropFor } from '@/creative/crops/map';
import { makeGreenhouseShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose, bakeFloorWash, voxelBatch } from './common';

// --- glass greenhouse: gravel floor, side benches, trained tomatoes (A2) ---
function envGreenhouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 4.2, dM: 6.4, style: 'gravel' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 4.2, depthM: 6.4 }), 0, 0, 0);
  put(I.makeBench({ wM: 3.4 }), -11.5, 0, -9, Math.PI / 2);
  put(I.makeBench({ wM: 3.4 }), 11.5, 0, -9, Math.PI / 2);
  const by = 8.7; // benches sit at y=0: cedar slat top ≈ 0.905 m, so the crop
  // soil pad sinks ~8.5 cm into the slats instead of hovering above them
  // W2-R4: a REAL harvest wave along both benches (the registry pin was
  // renegotiated 4 → 4-8 by the orchestrator for exactly this)
  put(makeCropFor('Lettuce', 2), -11.5, by, -24);
  put(makeCropFor('Lettuce', 3), -11.5, by, -17);
  put(makeCropFor('Lettuce', 4), -11.5, by, -10);
  put(makeCropFor('Lettuce', 5), -11.5, by, -3);
  put(makeCropFor('Basil', 2), 11.5, by, -24);
  put(makeCropFor('Basil', 3), 11.5, by, -17);
  put(makeCropFor('Basil', 4), 11.5, by, -10);
  put(makeCropFor('Basil', 5), 11.5, by, -3);
  put(makeCropFor('Tomato', 5), 8.5, FLOOR_Y, 20);
  put(makeCropFor('Pepper', 4), -8.5, FLOOR_Y, 20);
  put(I.makeControllerPanel(), 17.5, 12.5, -29.6);
  // W2-R3: the sun-catch must SURVIVE the glass fog — hot amber pool
  // (sand base, heat 0.9) + a broad pale lift over the interior gravel so
  // the through-glass read has content (W2-CRIT-R2 class G)
  bakeFloorWash(g, [
    { x: 6, z: -6, w: 16, d: 12, heat: 0.9, glow: true, tint: PALETTE.sand },
    { x: -8, z: -14, w: 14, d: 18, heat: 0.5, tint: PALETTE.sand },
    { x: -6, z: 24, w: 12, d: 8, heat: 0.6, tint: PALETTE.gravel },
  ]);
  put(I.makeFabricPot({ size: 0.7 }), 14, FLOOR_Y, 27);
  put(I.makeFabricPot({ size: 0.55 }), 17, FLOOR_Y, 25);
  put(I.makeTapeLines({ wM: 1.2, dM: 1 }), 15.5, FLOOR_Y, 29);
  // W2-R6: sheet-distance identity — a crate + tray stack at the door end
  // reads as THIS greenhouse's potting station at sheet distance
  const stage: Voxel[] = [];
  stage.push({ x: 15.5, y: FLOOR_Y + 1.3, z: 22, s: 3.4, color: mixColor(PALETTE.plank, PALETTE.black, 0.12) });
  stage.push({ x: 15.5, y: FLOOR_Y + 2.9, z: 22, s: 2.8, color: mixColor(PALETTE.plank, PALETTE.black, 0.05) });
  voxelBatch(g, stage);
  return g;
}

// --- aquaponics greenhouse: fish tanks + raft pond + swirl (A12) -----------
function envAquaponics(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 5, dM: 6, style: 'gravel' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 5, depthM: 6 }), 0, 0, 0);
  put(I.makeDwcRaft({ wM: 2.8, dM: 1.5 }), 9, FLOOR_Y, 8);
  // W2: the back-right dead quarter becomes a SECOND raft bed — the raft
  // system reads as a system, not one plank
  put(I.makeDwcRaft({ wM: 2.6, dM: 1.4 }), 8, FLOOR_Y, -13);
  put(I.makeFishTank({ diaM: 1.2 }), -15.5, FLOOR_Y, -18);
  put(I.makeFishTank({ diaM: 1.2 }), -15.5, FLOOR_Y, -3.5);
  put(I.makeSwirlFilter(), -15.5, FLOOR_Y, 13);
  // W2: the water loop is VISIBLE — pipe runs linking tanks → swirl →
  // rafts (duct stock reads as pipe at diorama scale) + wet washes where
  // the plumbing meets the floor
  put(I.makeDuctRun({ wM: 3.4 }), -15.5, 6.5, -2.5, Math.PI / 2);
  put(I.makeDuctRun({ wM: 3.6 }), -3.5, 6.5, 13, 0);
  put(I.makeDuctRun({ wM: 2.6 }), 8, 6.5, 0.5, Math.PI / 2);
  // W2-R3: a KNEE-HEIGHT pipe spine on the visible long side — the loop
  // must be legible from the hero angle, not just in plan
  put(I.makeDuctRun({ wM: 4.2 }), 20.5, 4.2, -2, Math.PI / 2);
  // W2-R6: the spine must CARRY — dark collars + two red valve wheels at
  // knee height on the visible long side (one more grey mullion was the
  // R3/R5 read)
  const spine: Voxel[] = [];
  for (let sz = -16; sz <= 14; sz += 2.8)
    spine.push({ x: 20.5, y: 4.2, z: sz, s: 1.4, color: PALETTE.metalDark });
  // W2-R9: valves ABOVE the brick knee wall (y 6.8; the y 4.2 pair sat
  // red-on-red against the shell's brick weathering — 0 camera pixels in
  // R6-R8) on the spine segment the hero glass sees
  // W2-R10: both wheels on the camera-visible segment (z 10 was 0 px)
  for (const vz of [-4, 14]) {
    spine.push({ x: 20.5, y: 6.8, z: vz, s: 2.0, color: PALETTE.flowerRed });
    // W2-R10: unlit hub — the only full-brightness red in a fog-dimmed scene
    if (vz === 14)
      spine.push({ x: 20.5, y: 7.9, z: vz, s: 0.9, color: PALETTE.flowerRed });
    for (const [ox, oz] of [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]] as Array<[number, number]>)
      spine.push({ x: 20.5 + ox, y: 6.8, z: vz + oz, s: 0.8, color: PALETTE.flowerRed });
  }
  voxelBatch(g, spine);
  const ry = FLOOR_Y + 2.6; // raft-board level
  // full canopies on both raft beds
  put(makeCropFor('Lettuce', 4), 5, ry, 5);
  put(makeCropFor('Lettuce', 3), 12, ry, 8);
  put(makeCropFor('Basil', 4), 18, ry, 5);
  put(makeCropFor('Lettuce', 2), 5, ry, -15);
  put(makeCropFor('Lettuce', 3), 11, ry, -12);
  put(makeCropFor('Basil', 3), 15, ry, -15);
  // W2-R6: canopy lift — late-stage pale heads so the grow outshines the
  // roof's warm band (the grow must be the brightest thing in its scene)
  put(makeCropFor('Lettuce', 5), 8.5, ry, 6);
  put(makeCropFor('Lettuce', 5), 15, ry, 10);
  put(makeCropFor('Lettuce', 5), 8, ry, -10);
  put(makeCropFor('Lettuce', 5), 13.5, ry, -14);
  put(makeCropFor('Lettuce', 5), 11, ry, 8);
  put(makeCropFor('Lettuce', 5), 6, ry, -13);
  bakeFloorWash(g, [
    { x: -15.5, z: -3, w: 6, d: 26, heat: 0.5, tint: PALETTE.water },
    { x: 9, z: 8, w: 9, d: 7, heat: 0.5, tint: PALETTE.water, glow: true },
    { x: 8, z: -13, w: 8, d: 6, heat: 0.4, tint: PALETTE.water },
    { x: 0, z: -2, w: 26, d: 14, heat: 0.3, tint: PALETTE.gravel }, // legibility lift
  ]);
  // W2-R3: foam specks at the tank waterlines — water reads as water
  const foam: Voxel[] = [];
  for (const tk of [[-15.5, -18], [-15.5, -3.5]] as Array<[number, number]>)
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      foam.push({
        x: tk[0] + Math.cos(a) * 5.4, y: FLOOR_Y + 5.1, z: tk[1] + Math.sin(a) * 5.4,
        s: 0.45, color: mixColor(PALETTE.waterLight, PALETTE.white, 0.55),
      });
    }
  voxelBatch(g, foam);
  // W2-R6: sheet-distance identity — feed barrels staged at the door end
  put(I.makeDosingBarrels({ count: 2 }), 17.4, FLOOR_Y, 23);
  return g;
}

// --- NFT gully greenhouse: sloped channels + reservoirs (A11) --------------
function envNftGully(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 3.2, dM: 5, style: 'concrete' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 3.2, depthM: 5 }), 0, 0, 0);
  put(I.makeNftBench({ wM: 3.6, rows: 3 }), -7.5, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeNftBench({ wM: 3.6, rows: 3 }), 7.5, FLOOR_Y, 0, Math.PI / 2);
  // W2: NFT identity — reservoir + return pipe closing the loop, drainage
  // grate wash down the center aisle, basil bed at the door end
  put(I.makeStorageTank(), 0, FLOOR_Y, -19);
  put(I.makeDuctRun({ wM: 3 }), 0, 6.2, 6, 0);
  put(makeCropFor('Basil', 4), -6, FLOOR_Y, 21);
  put(makeCropFor('Basil', 5), 0, FLOOR_Y, 21);
  put(makeCropFor('Basil', 3), 6, FLOOR_Y, 21);
  bakeFloorWash(g, [
    { x: 0, z: -2, w: 4.5, d: 26, heat: 0.45, tint: PALETTE.water },
    { x: 0, z: 14, w: 10, d: 6, heat: 0.85, glow: true, tint: PALETTE.sand }, // W2-R10: hero-visible door-end tissue
    { x: 0, z: 12, w: 9, d: 8, heat: 0.8, glow: true },
    { x: 0, z: -6, w: 14, d: 16, heat: 0.4, tint: PALETTE.gravel }, // legibility lift
  ]);
  // W2-R9: the R6 drainage grate is DELETED — invisible at both angles
  // (hero + plan) per W2-CRIT-R6/R8; the door-end pool carries the floor read
  put(I.makeFabricPot({ size: 0.7 }), 12, FLOOR_Y, 22);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-greenhouse', label: 'Glass Greenhouse Grow', make: envGreenhouse },
  { id: 'env-aquaponics', label: 'Aquaponics Greenhouse', make: envAquaponics },
  { id: 'env-nft-gully', label: 'NFT Gully Greenhouse', make: envNftGully },
];
