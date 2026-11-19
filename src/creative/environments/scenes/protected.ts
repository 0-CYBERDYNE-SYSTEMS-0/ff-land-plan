/**
 * Lane E — protected-cultivation dioramas: glass greenhouse grow, aquaponics
 * greenhouse, NFT gully greenhouse (A2/A11/A12). Miniature dioramas of the
 * indoor/protected growing archetypes at plausible 3–8 m footprints, all
 * deterministically composed (fixed seeds, no Math.random anywhere).
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { makeCropFor } from '@/creative/crops/map';
import { makeGreenhouseShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose } from './common';

// --- glass greenhouse: gravel floor, side benches, trained tomatoes (A2) ---
function envGreenhouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 4.2, dM: 6.4, style: 'gravel' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 4.2, depthM: 6.4 }), 0, 0, 0);
  put(I.makeBench({ wM: 3.4 }), -11.5, 0, -9, Math.PI / 2);
  put(I.makeBench({ wM: 3.4 }), 11.5, 0, -9, Math.PI / 2);
  const by = 8.7; // benches sit at y=0: cedar slat top ≈ 0.905 m, so the crop
  // soil pad sinks ~8.5 cm into the slats instead of hovering above them
  put(makeCropFor('Lettuce', 4), -11.5, by, -19);
  put(makeCropFor('Lettuce', 3), -11.5, by, -5);
  put(makeCropFor('Basil', 4), 11.5, by, -21);
  put(makeCropFor('Basil', 3), 11.5, by, -7);
  put(makeCropFor('Tomato', 5), 8.5, FLOOR_Y, 20);
  put(makeCropFor('Pepper', 4), -8.5, FLOOR_Y, 20);
  put(I.makeControllerPanel(), 17.5, 12.5, -29.6);
  return g;
}

// --- aquaponics greenhouse: fish tanks + raft pond + swirl (A12) -----------
function envAquaponics(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 5, dM: 6, style: 'gravel' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 5, depthM: 6 }), 0, 0, 0);
  put(I.makeDwcRaft({ wM: 2.8, dM: 1.5 }), 9, FLOOR_Y, 8);
  put(I.makeFishTank({ diaM: 1.2 }), -15.5, FLOOR_Y, -18);
  put(I.makeFishTank({ diaM: 1.2 }), -15.5, FLOOR_Y, -3.5);
  put(I.makeSwirlFilter(), -15.5, FLOOR_Y, 13);
  const ry = FLOOR_Y + 2.6; // raft-board level
  put(makeCropFor('Lettuce', 4), 2, ry, 4);
  put(makeCropFor('Lettuce', 3), 12, ry, 7);
  put(makeCropFor('Basil', 4), 18, ry, 4);
  return g;
}

// --- NFT gully greenhouse: sloped channels + reservoirs (A11) --------------
function envNftGully(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 3.2, dM: 5, style: 'concrete' }), 0, 0, 0);
  put(makeGreenhouseShell({ widthM: 3.2, depthM: 5 }), 0, 0, 0);
  put(I.makeNftBench({ wM: 3.6, rows: 3 }), -7.5, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeNftBench({ wM: 3.6, rows: 3 }), 7.5, FLOOR_Y, 0, Math.PI / 2);
  put(makeCropFor('Basil', 4), 0, FLOOR_Y, 20);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-greenhouse', label: 'Glass Greenhouse Grow', make: envGreenhouse },
  { id: 'env-aquaponics', label: 'Aquaponics Greenhouse', make: envAquaponics },
  { id: 'env-nft-gully', label: 'NFT Gully Greenhouse', make: envNftGully },
];
