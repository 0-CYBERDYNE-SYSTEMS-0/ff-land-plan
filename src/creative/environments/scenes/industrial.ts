/**
 * Lane E — industrial + tunnel dioramas: high-tunnel hoophouse, vertical
 * farm warehouse, shipping-container farm (A4/A9/A10). Miniature dioramas at
 * plausible 3–8 m footprints, all deterministically composed (fixed seeds,
 * no Math.random anywhere).
 *
 * Wave-2 composition pass (W2-CRIT-R1): beds read as BEDS (furrow rhythm +
 * seeded rows + a worn path), the warehouse right bay becomes a real
 * staging zone with aisle pools under each rack canyon, the container farm
 * gets its magenta aisle pools + harvest totes + end-wall bounce.
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { PALETTE, Voxel, mixColor } from '@/creative/voxel';
import { T } from '../kit';
import { makeCropFor } from '@/creative/crops/map';
import { makeHoophouseShell, makeWarehouseShell, makeContainerShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose, bakeFloorWash, shadeFloor, voxelBatch } from './common';

// --- high tunnel: soil floor, in-ground beds with vine crops (A4) ---------
function envHoophouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 4.2, dM: 7, style: 'soil' }), 0, 0, 0);
  put(makeHoophouseShell({ widthM: 4.2, depthM: 7 }), 0, 0, 0);
  // W2: the crop masses align into two BEDS on the tunnel axis, the front
  // bed carries a seeded-row rhythm (young starts, not abandonment), and a
  // worn central path runs door → end
  const beds: Array<[number, number]> = [
    [-10, -16], [-10, -6], [-10, 4],
    [10, -14], [10, -4], [10, 6],
  ];
  const stages = [5, 4, 5, 4, 5, 4];
  beds.forEach(([bx, bz], i) => {
    put(makeCropFor(i % 2 === 0 ? 'Tomato' : 'Pepper', stages[i]), bx, FLOOR_Y, bz);
  });
  // seeded-row rhythm in the front bed: young starts in a straight line
  for (let sz = 16; sz <= 30; sz += 3.5) {
    put(makeCropFor('Lettuce', 1), -10, FLOOR_Y, sz);
    put(makeCropFor('Lettuce', 1), 10, FLOOR_Y, sz + 1.75);
  }
  put(makeCropFor('Basil', 4), 10, FLOOR_Y, 26);
  put(makeCropFor('Lettuce', 4), -10, FLOOR_Y, 26);
  // W2: one warm light event — the amber sun-catch pools on the +x bed
  // and the path; harvest anchor by the door (crate of red fruit)
  bakeFloorWash(g, [
    { x: 10, z: 0, w: 12, d: 34, heat: 0.5, tint: PALETTE.soil },
    { x: 0, z: 14, w: 3.5, d: 30, heat: 0.45, tint: PALETTE.soil }, // worn path, deeper
  ]);
  // W2-R3: a REAL crate anchor — plank box + fruit mound (the grey dithered
  // pot read as a rock at the door)
  const crate: Voxel[] = [];
  for (const [cx, cy, cz, cs, cc] of [
    [6, FLOOR_Y + 0.6, 30, 2.6, mixColor(PALETTE.plank, PALETTE.black, 0.1)],
    [6, FLOOR_Y + 1.8, 30, 2.2, mixColor(PALETTE.plank, PALETTE.black, 0.02)],
  ] as Array<[number, number, number, number, number]>)
    crate.push({ x: cx, y: cy, z: cz, s: cs, color: cc });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    crate.push({
      x: 6 + Math.cos(a) * 0.75, y: FLOOR_Y + 3.1, z: 30 + Math.sin(a) * 0.75,
      s: 0.85, color: i % 2 === 0 ? PALETTE.flowerRed : mixColor(PALETTE.flowerRed, PALETTE.flowerOrange, 0.5),
    });
  }
  crate.push({ x: 6, y: FLOOR_Y + 3.3, z: 30, s: 0.8, color: PALETTE.flowerRed });
  voxelBatch(g, crate);
  put(makeCropFor('Tomato', 5), 9.5, FLOOR_Y, 28.5);
  put(makeCropFor('Tomato', 5), 12, FLOOR_Y, 26.5);
  return g;
}

// --- vertical farm warehouse: rack canyons + tape + HVAC (A9) --------------
function envWarehouse(): THREE.Object3D {
  const { g, put } = compose();
  put(I.makeFloorPlate({ wM: 6, dM: 8, style: 'concrete', dim: 0.4 }), 0, 0, 0);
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
  // W2: the right bay becomes a real STAGING ZONE (germination wall rack,
  // water + dosing station, tote stack) and the aisles get their glow
  // pools — dark shell + glowing canyons, not daylight-flat
  put(I.makeRackRow({ wM: 4.2, tiers: 3, glow: 'pink' }), 24.7, FLOOR_Y, -6, Math.PI / 2);
  put(I.makeStorageTank(), 24.7, FLOOR_Y, 16);
  put(I.makeDosingBarrels({ count: 2 }), 25.5, FLOOR_Y, 24, -Math.PI / 2);
  put(I.makeFabricPot({ size: 0.8 }), 18.5, FLOOR_Y, 26);
  put(I.makeTapeLines({ wM: 1.4, dM: 5 }), 17.5, FLOOR_Y, 4);
  // W2-R3: main-aisle wear band + door→aisle routing line
  bakeFloorWash(g, [
    { x: 15, z: 8, w: 5, d: 34, heat: 0.3, tint: PALETTE.gravel },
  ]);
  bakeFloorWash(g, [
    { x: -13, z: 0, w: 6, d: 44, heat: 1, glow: true, tint: PALETTE.sand, lift: 'hot' }, // aisle 1/2
    { x: 2, z: 0, w: 6, d: 44, heat: 0.9, tint: PALETTE.sand, lift: 'hot' }, // aisle 2/3
    { x: 16.5, z: 0, w: 6, d: 44, heat: 0.8, tint: PALETTE.sand, lift: 'hot' }, // aisle 3/staging
    { x: 24.7, z: -6, w: 9, d: 10, heat: 0.9, glow: true, tint: PALETTE.sand, lift: 'hot' }, // germination wall
  ]);
  // W2-R4: finish the right bay — pallet of harvest totes + charging dock;
  // dim the shell interior so the canyon washes read as light
  // W2-R5: props at SCENE SCALE (the R4 totes were 15 cm doll furniture) —
  // pallet 5×5 + stacked totes s 5-6 + a real charging dock
  const totes: Voxel[] = [];
  totes.push({ x: 19.5, y: FLOOR_Y + 0.3, z: 26, s: 6.4, color: mixColor(PALETTE.woodDark ?? PALETTE.plank, PALETTE.black, 0.2) }); // pallet deck
  for (const [tx, tz, ty, ts] of [
    [18.6, 25.2, FLOOR_Y + 2.6, 5.4], [21, 27, FLOOR_Y + 2.6, 4.8],
    [19.8, 26.4, FLOOR_Y + 6.4, 4.2],
  ] as Array<[number, number, number, number]>)
    totes.push({ x: tx, y: ty, z: tz, s: ts, color: mixColor(T.canvas, PALETTE.black, 0.12) });
  // charging dock: bumper + plate + posts
  totes.push({ x: 27.5, y: FLOOR_Y + 0.5, z: 31, s: 5.0, color: PALETTE.gravelDark });
  totes.push({ x: 27.5, y: FLOOR_Y + 1.5, z: 31, s: 4.2, color: mixColor(PALETTE.metal, PALETTE.white, 0.2) });
  for (const dz of [29.2, 32.8])
    totes.push({ x: 27.5, y: FLOOR_Y + 2.6, z: dz, s: 1.0, color: PALETTE.flowerYellow });
  voxelBatch(g, totes);
  // W2-R5: dim for real — plates ABOVE the slab top, 0.3 depth
  shadeFloor(g, [
    { x: -8, z: 0, w: 30, d: 44, depth: 0.3, base: PALETTE.gravel, y: FLOOR_Y + 0.3 },
    { x: 24, z: 20, w: 14, d: 20, depth: 0.26, base: PALETTE.gravel, y: FLOOR_Y + 0.3 },
  ]);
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
  // past the rack noses keeps dosing, water and control gear in-footprint.
  // W2 harvest wave: the -Z wall drops a tier (younger stand), so the two
  // faces stop reading stage-identical
  // W2-R3b: the HERO-visible tray face belongs to the -Z row (its trays
  // face +z toward the camera; the +Z row shows its back) — the younger
  // 3-tier stand goes on the VISIBLE row so the wave reads on camera
  put(I.makeRackRow({ wM: 3.8, tiers: 3, glow: 'pink' }), -10.9, FLOOR_Y, -6.85);
  put(I.makeRackRow({ wM: 3.8, tiers: 4, glow: 'pink' }), -10.9, FLOOR_Y, 6.85);
  put(I.makeDosingBarrels({ count: 2 }), 17.5, FLOOR_Y, 0, Math.PI / 2); // W2-R8b: clears the door-end hot core
  put(I.makeStorageTank(), 26, FLOOR_Y, -6.5);
  put(I.makeControllerPanel(), 17, 11, -10.15);
  // W2: the magenta light story PAINTS — aisle pools with hot cores down
  // the canyon, a dim bounce on the -X end wall (no more black void), and
  // a harvest-tote cluster in the aisle beside the empty restock slot
  // W2-R3: the light story re-keys to the geometry the HERO CAMERA sees —
  // the door-end floor segment and the -Z wall's aisle-facing bar rows
  // (the R2 pools sat between the rack bodies, 0 visible px)
  bakeFloorWash(g, [
    { x: 8, z: 0, w: 8, d: 6, heat: 1, glow: true, tint: PALETTE.gravel, lift: 'pink', y: 2.42 },
    { x: -2, z: 0, w: 8, d: 6, heat: 0.55, tint: PALETTE.gravel, lift: 'pink', y: 2.42 },
  ]);
  // W2-R6/R8: hot magenta CORE voxels (unlit, hue ~330) at the door end +
  // a baked magenta bounce ON the interior -x end wall (the fade-out read)
  const core: Voxel[] = [];
  // W2-R8b: the aisle floor is deck-occluded from the hero angle (the +Z
  // row's tier slabs cover x < 9.1) — the hot core lives on the CLEAR
  // door-end floor past both rack noses
  for (let cx = 10; cx <= 13; cx += 0.8)
    for (let cz = -2; cz <= 2; cz += 0.8)
      // W2-R8: hue 320-345, hotter (the R6 gate: S >= 0.5, >= 100 px)
      // s 1.2 at y 2.3: the core tiles must DOMINATE the mystery gray glow
      // cubes that interpenetrate the door-end floor (they rendered as a
      // gray wash over the magenta in R7/R8 probes)
      // W2-R8b: THE ROOT CAUSE — the container shell has its own interior
      // floor slab (top y 2.26): every pool/core tile seated at FLOOR_Y was
      // buried inside it, z-fighting into invisibility (five rounds of
      // "pink haze without a core"). Seat the core ON the shell floor.
      core.push({
        x: cx, y: 2.61, z: cz, s: 2.2,
        color: PALETTE.flowerPurple,
      });
  voxelBatch(g, [], core);
  const endBounce: Voxel[] = [];
  for (let by = 3.5; by <= 13; by += 1.2)
    for (let bz = -6; bz <= 6; bz += 1.4)
      endBounce.push({
        x: -29.2, y: by, z: bz, s: 1.5,
        color: mixColor(PALETTE.flowerPurple, PALETTE.black, 0.4 - (by - 3.5) * 0.02),
      });
  voxelBatch(g, [], endBounce);
  // W2-R4: the visible wall's tiers read stage-identical — seat a HARVEST
  // WAVE on them: top tier heavy heads, mid mid-stage, bottom seedlings,
  // one bay empty with a tote beside it
  const wave: Voxel[] = [];
  const tierTops = [4.6, 10.1, 15.6];
  for (let fx = -26; fx <= 2; fx += 2.2) {
    const bay = Math.floor((fx + 26) / 5.5);
    if (bay === 2) continue; // empty restock bay
    const stage = bay === 0 ? 5 : bay === 1 ? 3 : 1;
    for (const ty of tierTops) {
      wave.push({ x: fx, y: ty, z: -4.55, s: stage >= 5 ? 1.5 : stage >= 3 ? 1.1 : 0.8, color: PALETTE.soilDark });
      wave.push({
        x: fx, y: ty + (stage >= 5 ? 1.1 : stage >= 3 ? 0.8 : 0.55), z: -4.55,
        s: stage >= 5 ? 1.4 : stage >= 3 ? 1.0 : 0.7,
        color: stage >= 5 ? mixColor(PALETTE.leafLight, PALETTE.white, 0.25)
          : stage >= 3 ? PALETTE.leaf : PALETTE.leafYoung,
      });
    }
  }
  // W2-R8: the restock tote was DELETED — unidentifiable at 1x at every
  // scale tried; the empty bay + face glow carries the restock story
  voxelBatch(g, wave);
  const faceGlow: Voxel[] = [];
  for (let fx = -26; fx <= 2; fx += 1.1)
    // one row JUST UNDER each tier bar (bars at y 3 / 8.5 / 14)
    for (const fy of [2.6, 7.4, 13.2])
      faceGlow.push({
        x: fx, y: fy, z: -4.15, s: 0.8,
        color: mixColor(PALETTE.flowerPurple, PALETTE.flowerPink, 0.3),
      });
  voxelBatch(g, [], faceGlow);
  put(I.makeFabricPot({ size: 0.7 }), 1.5, FLOOR_Y, 2.5);
  put(I.makeFabricPot({ size: 0.55 }), -1, FLOOR_Y, -2.5);
  // dim magenta bounce on the -X end wall interior — the darkest corner
  // reads as lit fabric, not a void (dims upward)
  const bounce: Voxel[] = [];
  for (let by = 4; by <= 14; by += 1.4)
    bounce.push({
      x: -29.5, y: by, z: 0, s: 1.6,
      color: mixColor(PALETTE.flowerRed, PALETTE.black, 0.18 - by * 0.008),
    });
  // W2-R6: condensers move to the +x DOOR-END APRON — the only exterior
  // zone the hero camera sees face-on (five rounds of -x-end placements
  // were buried behind the end wall / footprint cap)
  const cond: Voxel[] = [];
  for (const [cx, cz] of [[31.9, -3.2], [31.2, 4.8]] as Array<[number, number]>) {
    cond.push({ x: cx, y: 0.3, z: cz, s: 2.8, color: PALETTE.gravelDark }); // pad
    for (let gy = 1.1; gy <= 5.2; gy += 1.0)
      cond.push({
        x: cx, y: gy, z: cz, s: 2.6,
        color: gy % 2 < 1 ? mixColor(PALETTE.metal, PALETTE.white, 0.3) : mixColor(PALETTE.metalDark, PALETTE.metal, 0.3),
      });
    cond.push({ x: cx, y: 5.9, z: cz, s: 2.6, color: mixColor(PALETTE.metal, PALETTE.white, 0.25) }); // fan cap
  }
  voxelBatch(g, cond);
  voxelBatch(g, [], bounce);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-hoophouse', label: 'High-Tunnel Hoophouse', make: envHoophouse },
  { id: 'env-warehouse', label: 'Vertical Farm Warehouse', make: envWarehouse },
  { id: 'env-container-farm', label: 'Shipping-Container Farm', make: envContainerFarm },
];
