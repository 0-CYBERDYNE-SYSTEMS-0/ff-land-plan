/**
 * Lane E — industrial + tunnel dioramas: high-tunnel hoophouse, vertical
 * farm warehouse, shipping-container farm (A4/A9/A10). Miniature dioramas at
 * plausible 3–8 m footprints, all deterministically composed (fixed seeds,
 * no Math.random anywhere).
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { makeCropFor } from '@/creative/crops/map';
import { makeHoophouseShell, makeWarehouseShell, makeContainerShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose } from './common';

// --- high tunnel: soil floor, in-ground beds with vine crops (A4) ---------
function envHoophouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 4.2, dM: 7, style: 'soil' }), 0, 0, 0);
  put(makeHoophouseShell({ widthM: 4.2, depthM: 7 }), 0, 0, 0);
  put(makeCropFor('Tomato', 5), -10, FLOOR_Y, -16);
  put(makeCropFor('Tomato', 4), -10, FLOOR_Y, 6);
  put(makeCropFor('Pepper', 4), 10, FLOOR_Y, -14);
  put(makeCropFor('Pepper', 3), 10, FLOOR_Y, 8);
  put(makeCropFor('Basil', 4), 10, FLOOR_Y, 24);
  put(makeCropFor('Lettuce', 4), -10, FLOOR_Y, 24);
  return g;
}

// --- vertical farm warehouse: rack canyons + tape + HVAC (A9) --------------
function envWarehouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 6, dM: 8, style: 'concrete' }), 0, 0, 0);
  put(makeWarehouseShell({ widthM: 6, depthM: 8 }), 0, 0, 0);
  // three parallel glowing rack canyons with ~0.9 m aisles (A9e); the shell's
  // baked floor tape lines (x=-8.4 / 12.6) now bound real row faces, and the
  // open right third keeps the CO2 / climate gear clear of the racks
  put(I.makeRackRow({ wM: 5.2, tiers: 4, glow: 'warm' }), -20.4, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeRackRow({ wM: 5.2, tiers: 4, glow: 'pink' }), -5.4, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeRackRow({ wM: 5.2, tiers: 4, glow: 'warm' }), 9.6, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeCo2Tank(), 21, FLOOR_Y, -26);
  put(I.makeControllerPanel(), -27.4, 12, 6, Math.PI / 2);
  put(I.makeDehumidifier(), 23, FLOOR_Y, 29);
  return g;
}

// --- shipping-container farm: pink-lit rack walls + dosing (A10) -----------
function envContainerFarm(): THREE.Object3D {
  const { g, put } = compose();
  // long-X footprint matching the container shell's ISO long axis (long
  // corrugated walls at ±Z, door on the +X short end)
  put(I.makeFloorPlate({ wM: 6.4, dM: 2.4, style: 'concrete' }), 0, 0, 0);
  put(makeContainerShell({ widthM: 6.4, depthM: 2.4 }), 0, 0, 0);
  // two pink rack walls run along X, backs against the ±Z long walls, with
  // the narrow ~0.8 m aisle between their tray faces; the +X service end
  // past the rack noses keeps dosing, water and control gear in-footprint
  put(I.makeRackRow({ wM: 3.8, tiers: 4, glow: 'pink' }), -10.9, FLOOR_Y, -6.85);
  put(I.makeRackRow({ wM: 3.8, tiers: 4, glow: 'pink' }), -10.9, FLOOR_Y, 6.85);
  put(I.makeDosingBarrels({ count: 2 }), 13.5, FLOOR_Y, 0, Math.PI / 2);
  put(I.makeStorageTank(), 26, FLOOR_Y, -6.5);
  put(I.makeControllerPanel(), 17, 11, -10.15);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-hoophouse', label: 'High-Tunnel Hoophouse', make: envHoophouse },
  { id: 'env-warehouse', label: 'Vertical Farm Warehouse', make: envWarehouse },
  { id: 'env-container-farm', label: 'Shipping-Container Farm', make: envContainerFarm },
];
