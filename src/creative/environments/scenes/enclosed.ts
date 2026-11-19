/**
 * Lane E — enclosed-room dioramas: residential grow tent, spare-room grow
 * room, home grow shelf corner (A6/A7/A8). Miniature dioramas at plausible
 * 3–8 m footprints, all deterministically composed (fixed seeds, no
 * Math.random anywhere).
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { makeCropFor } from '@/creative/crops/map';
import { makeTentShell, makeIndoorShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose } from './common';

// --- grow tent: mylar floor, fabric pots, flood tray (A6) ------------------
function envGrowTent(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 2.8, dM: 2.8, style: 'mylar' }), 0, 0, 0);
  put(makeTentShell({ widthM: 2.8, depthM: 2.8 }), 0, 0, 0);
  put(I.makeFabricPot({ size: 1.1 }), 0, FLOOR_Y, -7);
  put(makeCropFor('Pepper', 4), 0, FLOOR_Y + 4, -7);
  put(I.makeFabricPot({ size: 0.85 }), -8, FLOOR_Y, -5);
  put(makeCropFor('Basil', 3), -8, FLOOR_Y + 3.1, -5);
  put(I.makeFabricPot({ size: 0.85 }), 8, FLOOR_Y, -5);
  put(makeCropFor('Basil', 4), 8, FLOOR_Y + 3.1, -5);
  put(I.makeFloodTable({ wM: 1.2 }), -5, FLOOR_Y, 6);
  put(makeCropFor('Lettuce', 2), -8, FLOOR_Y + 7.9, 6);
  put(makeCropFor('Lettuce', 3), -1, FLOOR_Y + 7.9, 6);
  return g;
}

// --- spare-room grow room: flood tables, ducting, barrels (A7) -------------
function envGrowRoom(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 4, dM: 4, style: 'concrete' }), 0, 0, 0);
  put(makeIndoorShell({ widthM: 4, depthM: 4 }), 0, 0, 0);
  // two 2.6 m flood tables fill the room with a 0.75 m walk aisle between
  // them; service gear lives in the right-hand strip and along the far wall
  put(I.makeFloodTable({ wM: 2.6 }), -4, FLOOR_Y, -12.2);
  put(I.makeFloodTable({ wM: 2.6 }), -4, FLOOR_Y, 7.6);
  const ty = FLOOR_Y + 7.9; // tray floor level
  put(makeCropFor('Lettuce', 4), -11.5, ty, -12.2);
  put(makeCropFor('Lettuce', 3), -2, ty, -12.2);
  put(makeCropFor('Lettuce', 4), 5.5, ty, -12.2);
  put(makeCropFor('Basil', 4), -10.5, ty, 7.6);
  put(makeCropFor('Basil', 3), 1.5, ty, 7.6);
  put(I.makeDuctRun({ wM: 3 }), -16, 18.5, -3, Math.PI / 2);
  put(I.makeDehumidifier(), 15, FLOOR_Y, 15);
  put(I.makeDosingBarrels({ count: 2 }), 15.5, FLOOR_Y, -11, -Math.PI / 2);
  put(I.makeControllerPanel(), 2, 14, -18);
  return g;
}

// --- home grow shelf corner: wire racks under a wall backdrop (A8) ---------
function envGrowShelf(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 3, dM: 2.6, style: 'concrete' }), 0, 0, 0);
  put(makeIndoorShell({ widthM: 3, depthM: 2.6 }), 0, 0, 0);
  put(I.makeWireShelf(), -11, FLOOR_Y, -5.5, Math.PI / 2);
  put(I.makeWireShelf(), -11, FLOOR_Y, 5.5, Math.PI / 2);
  put(I.makeWireShelf(), 7.5, FLOOR_Y, -8.5);
  put(makeCropFor('Basil', 2), -11, FLOOR_Y + 16.5, 5.5);
  put(I.makeFabricPot({ size: 0.8 }), 11.5, FLOOR_Y, 7);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-grow-tent', label: 'Residential Grow Tent', make: envGrowTent },
  { id: 'env-grow-room', label: 'Spare-Room Grow Room', make: envGrowRoom },
  { id: 'env-grow-shelf', label: 'Home Grow Shelf Corner', make: envGrowShelf },
];
