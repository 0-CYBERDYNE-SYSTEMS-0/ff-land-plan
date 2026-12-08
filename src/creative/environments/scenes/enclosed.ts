/**
 * Lane E — enclosed-room dioramas: residential grow tent, spare-room grow
 * room, home grow shelf corner (A6/A7/A8). Miniature dioramas at plausible
 * 3–8 m footprints, all deterministically composed (fixed seeds, no
 * Math.random anywhere).
 *
 * Wave-2 composition pass (W2-CRIT-R1): the grow story lives in the half the
 * hero camera sees (mouth +z, east cut wall +x — binding lesson 5); scene
 * light is BAKED onto the floors as flat tinted plates with hot glow cores
 * (lessons 5/6); dead quarters get named props, not scatter.
 */
import * as THREE from 'three';
import type { AssetEntry } from '@/creative/registry-types';
import { PALETTE, Voxel, mixColor } from '@/creative/voxel';
import { T } from '../kit';
import { makeCropFor } from '@/creative/crops/map';
import { makeTentShell, makeIndoorShell } from '../shells';
import * as I from '../interior';
import { FLOOR_Y, compose, bakeFloorWash, shadeFloor, ledBar, voxelBatch } from './common';

// --- grow tent: fabric pots, LED pepper, flood tray (A6) --------------------
function envGrowTent(): THREE.Object3D {
  const { g, put } = compose();
  // NO mylar floor plate: the shell's own baked mat + stepped wash carries
  // the floor (the r8 plate buried the R12-R16 mat wash and read as a rug).
  // The shell mat top sits at ~0.98 — props seat there, NOT at FLOOR_Y
  // (without the plate, FLOOR_Y floats them ~0.9 voxels over the mat).
  put(makeTentShell({ widthM: 2.8, depthM: 2.8 }), 0, 0, 0);
  const MAT_Y = 0.98;
  // the grow story lives in the visible half (mouth +z, east cut wall +x):
  // pepper under a small LED bar with its baked pool, flood table turned
  // into view, second pot by the opening
  // W2-R7b: plant in the BACK corner (its canopy would occlude the pool),
  // pool in the clear west of it — both inside the widened mouth's visible
  // band (x 7.5-12, z 5-11)
  put(I.makeFabricPot({ size: 1.1 }), 9.9, MAT_Y, 9.9);
  put(makeCropFor('Pepper', 2), 9.9, MAT_Y + 4, 9.9);
  // W2-R5: three camera-visible zones only (the interior is measured dead
  // camera space — an 8-voxel probe cube at center rendered 4 px):
  // (1) OVER the curtain top: the LED bar hangs at y 18.5 — its sight line
  // clears the curtain (tops 17.6) under the frame pipes (20.45);
  // (2) the right-edge floor column (x 11.4-13): the hot baked pool;
  // (3) the slit column: the shell's own glow slit (unit).
  // the closed roof slab (r14-16) kills any over-the-top mount — the bar
  // brackets to the EAST CORNER POST instead: inside the visible gap
  // column, directly above the pool, reading as a work light
  // W2-R10: the bar as a plate above the pepper canopy at its planted spot
  ledBar(g, 9.9, 12.2, 9.9, 2.8, 'warm');
  for (let by = 11; by <= 14.5; by += 0.7)
    voxelBatch(g, [{ x: 12.4, y: by, z: 9, s: 0.5, color: PALETTE.metalDark }]);
  bakeFloorWash(g, [
    { x: 7.5, z: 6, w: 5, d: 5, heat: 1, glow: true, tint: PALETTE.cream, y: MAT_Y, lift: 'hot' },
    { x: 9.9, z: 10.6, w: 5, d: 4, heat: 0.85, tint: PALETTE.cream, y: MAT_Y, lift: 'hot' }, // pot base
    // W2-R7: the mouth spill — hot gold ON THE APRON in front of the door
    // (fully visible to the hero camera; the interior is shell-occluded).
    // Reads as the tent's light spilling out of the mouth onto the ground.
    { x: 8.5, z: 13.6, w: 9, d: 2.4, heat: 0.9, glow: true, tint: PALETTE.cream, y: 0.15, lift: 'hot' },
    { x: 8, z: 12.4, w: 10, d: 2.2, heat: 0.6, tint: PALETTE.cream, y: 1.7, lift: 'hot' }, // apron rim
  ]);
  // W2-R6: hem shadow under the front roof edge (third roof element) +
  // dim plates over the shell's loud slit stripes
  const hem: Voxel[] = [];
  for (let hx2 = -11; hx2 <= 11; hx2 += 1.1)
    hem.push({
      x: hx2, y: 18.3, z: 11.6, s: 1.05,
      color: mixColor(PALETTE.black, PALETTE.charcoal, 0.25),
    });
  for (let sy = 2.4; sy <= 12; sy += 1.2)
    hem.push({
      x: -11.15, y: sy, z: 12.1, s: 0.9,
      color: mixColor(PALETTE.soilDark, PALETTE.black, 0.35),
    });
  voxelBatch(g, hem);
  put(I.makeFabricPot({ size: 0.85 }), 8.5, MAT_Y, 1.5);
  put(makeCropFor('Basil', 3), 8.5, MAT_Y + 3.1, 1.5);
  put(I.makeFabricPot({ size: 0.7 }), -9.5, MAT_Y, 3);
  // roof gains a reason: a duct port through the top skin + sleeve hanging
  // into the interior; dim warm bounce on the inner back wall so the
  // darkness reads as fabric catching lamplight, not a void
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  for (let y = 19.6; y <= 21.4; y += 0.6)
    solid.push({ x: 9.5, y, z: -6, s: 1.3, color: PALETTE.metalDark }); // roof stub (in the widened gap column)
  solid.push({ x: 9.5, y: 21.7, z: -6, s: 1.5, color: PALETTE.metal }); // collar
  for (let y = 9.5; y <= 19; y += 0.6)
    solid.push({ x: 9.5, y, z: -6, s: 0.9, color: PALETTE.metalDark }); // sleeve — hangs into the mouth's upper void
  for (const bx of [-6, 0, 6])
    for (let by = 5; by <= 11; by += 1.6)
      glow.push({
        x: bx, y: by, z: -12.4, s: 1.3,
        color: mixColor(PALETTE.flowerYellow, PALETTE.black, 0.72 - by * 0.028), // dims upward
      });
  // W2-R4: tie the mylar panel to the floor — gradient foot strip kills the
  // hard bottom edge; de-tile the apron rim (fabric-dark plates over the
  // tray-white checker); tension lines from the roof corners to the poles
  // W2-R10: gradient foot strip under the VISIBLE mylar panel (brighter:
  // the R5-R9 strips sat at opacity levels the mat swallowed)
  for (let bx = -10; bx <= 10; bx += 1.2)
    for (let by = 1.2; by <= 2.6; by += 0.45)
      glow.push({
        x: bx, y: by, z: -12.3, s: 1.3,
        color: mixColor(PALETTE.cream, PALETTE.black, 0.45 - (by - 1.2) * 0.12),
      });
  for (let tx = -12; tx <= 12; tx += 1.1)
    for (const tz of [-12.6, 12.6])
      solid.push({
        x: tx, y: 1.72, z: tz, s: 1.15,
        color: mixColor(PALETTE.soilDark, PALETTE.black, 0.3 + (Math.abs(tx) / 12) * 0.12),
      });
  // W2-R5: tension lines ≥1 voxel, CONTRASTING tone, radiating from the
  // corner poles to the roof center (visible over the curtain top)
  for (const [sx, sz] of [
    [-12.5, -12.5], [12.5, -12.5], [-12.5, 12.5], [12.5, 12.5],
  ] as Array<[number, number]>) {
    const n = 10;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      solid.push({
        x: sx * (1 - t) * 0.55, y: 19.9 - t * 0.5, z: sz * (1 - t) * 0.55,
        s: 1.1, color: k % 3 === 0 ? PALETTE.metalDark : PALETTE.metal,
      });
    }
  }
  // apron ring de-tile: fabric-dark plates over the FULL tray-white rim
  for (let tx = -12.5; tx <= 12.5; tx += 1.1)
    for (const tz of [-12.6, 12.6])
      solid.push({
        x: tx, y: 1.72, z: tz, s: 1.15,
        color: mixColor(PALETTE.soilDark, PALETTE.black, 0.3 + (Math.abs(tx) / 12) * 0.12),
      });
  for (let tz = -11.5; tz <= 11.5; tz += 1.1)
    for (const tx of [-12.6, 12.6])
      solid.push({
        x: tx, y: 1.72, z: tz, s: 1.15,
        color: mixColor(PALETTE.soilDark, PALETTE.black, 0.3 + (Math.abs(tz) / 11.5) * 0.12),
      });
  // mylar panel foot: SOLID bright strip seated on the mat (glow died there)
  for (let bx = -10; bx <= 10; bx += 1.1)
    solid.push({
      x: bx, y: 1.5, z: -12.15, s: 1.2,
      color: mixColor(PALETTE.cream, PALETTE.black, 0.28),
    });
  voxelBatch(g, solid, glow);
  // entry vignette ON the apron (inside the footprint cap, outside the
  // curtain): a pot + basil set out at the mouth — fully visible to the
  // hero camera where the interior is shell-occluded
  put(I.makeFabricPot({ size: 0.9 }), 6, 0, 12.0);
  put(makeCropFor('Basil', 3), 6, 3.1, 11.7);
  put(I.makeFabricPot({ size: 0.7 }), 9.5, 0, 11.8);
  return g;
}

// --- spare-room grow room: flood tables, ducting, barrels (A7) --------------
function envGrowRoom(): THREE.Object3D {
  const { g, put } = compose();
  // W2-R6: the dim is BAKED into the slab tone (makeFloorPlate dim param —
  // the critic banned plates-on-plates; the tone itself carries the shadow)
  put(I.makeFloorPlate({ wM: 4, dM: 4, style: 'concrete', dim: 0.45 }), 0, 0, 0);
  put(makeIndoorShell({ widthM: 4, depthM: 4 }), 0, 0, 0);
  // two 2.6 m flood tables fill the room with a 0.75 m walk aisle between
  // them; service gear lives in the right-hand strip and along the far wall
  put(I.makeFloodTable({ wM: 2.6 }), -4, FLOOR_Y, -12.2);
  put(I.makeFloodTable({ wM: 2.6 }), -4, FLOOR_Y, 7.6);
  const ty = FLOOR_Y + 7.9; // tray floor level
  put(makeCropFor('Lettuce', 4), -11.5, ty, -12.2);
  put(makeCropFor('Lettuce', 3), -2, ty, -12.2);
  put(makeCropFor('Lettuce', 4), 5.5, ty, -12.2);
  // W2-R4: the front-table basil's teal hue clashed — lettuce carries it
  put(makeCropFor('Lettuce', 4), -10.5, ty, 7.6);
  put(makeCropFor('Lettuce', 3), 1.5, ty, 7.6);
  put(I.makeDuctRun({ wM: 3 }), -16, 18.5, -3, Math.PI / 2);
  put(I.makeDehumidifier(), 15, FLOOR_Y, 15);
  put(I.makeDosingBarrels({ count: 2 }), 15.5, FLOOR_Y, -11, -Math.PI / 2);
  put(I.makeControllerPanel(), 2, 14, -18);
  // W2: the light chain CHAINS — hot LED core over the back table with its
  // own baked pool, panel pools beneath the reflectors, and the dead
  // front-right quarter gets a work corner (bucket, bin, tape)
  ledBar(g, -4, 16.8, -12.2, 5, 'warm');
  bakeFloorWash(g, [
    { x: -4, z: -12.2, w: 10, d: 6, heat: 0.7, glow: true, tint: PALETTE.gravel },
    { x: -4, z: 7.6, w: 10, d: 6, heat: 0.5, tint: PALETTE.gravel },
    { x: 4, z: -17.4, w: 8, d: 4.5, heat: 0.9, glow: true, tint: PALETTE.sand, lift: 'hot' }, // back panels
    { x: 13.5, z: -17.4, w: 7, d: 4.5, heat: 0.8, tint: PALETTE.sand, lift: 'hot' },
    { x: -17.4, z: 5, w: 4.5, d: 8, heat: 0.9, glow: true, tint: PALETTE.sand, lift: 'hot' }, // left panels
    { x: -17.4, z: 14, w: 4.5, d: 7, heat: 0.8, tint: PALETTE.sand, lift: 'hot' },
  ]);
  // lit jamb sliver at the curtain's open edge — the doorway reads as a
  // light leak, not a hole (dims upward)
  const jamb: Voxel[] = [];
  const jambGlow: Voxel[] = [];
  for (let y = 2.2; y <= 12; y += 0.8) {
    const t = (y - 2.2) / 9.8;
    jambGlow.push({
      x: -3.4, y, z: -16.2, s: 0.6,
      color: mixColor(PALETTE.cream, PALETTE.black, 0.35 + t * 0.4),
    });
  }
  voxelBatch(g, jamb, jambGlow);
  // W2-R3: the panel pools TRAVEL — warm smears on the wall base beneath
  // each back-wall panel (panels still paint only themselves otherwise)
  const smear: Voxel[] = [];
  for (const sx of [4, 13.5])
    for (let sy = 2.2; sy <= 7.4; sy += 0.8)
      for (let sx2 = sx - 2.6; sx2 <= sx + 2.6; sx2 += 0.9)
        smear.push({
          x: sx2, y: sy, z: -17.1, s: 0.95,
          color: mixColor(PALETTE.cream, PALETTE.black, 0.3 + (sy - 2.2) * 0.045), // climbs, dims upward
        });
  voxelBatch(g, [], smear);
  // W2-R5: dim for real — plates ride ABOVE the slab top (FLOOR_Y+0.3) and
  // carry 0.32 depth; the R4 plates sat buried in the slab tone (±3 RGB)
  shadeFloor(g, [
    { x: 8, z: 8, w: 16, d: 14, depth: 0.32, y: FLOOR_Y + 0.3 },
    { x: 12, z: -12, w: 12, d: 10, depth: 0.28, y: FLOOR_Y + 0.3 },
  ]);
  // work corner: stool + harvest crate cluster (two grey dots read as dead)
  const corner: Voxel[] = [];
  for (let a = 0; a < 8; a++) {
    const ang = (a / 8) * Math.PI * 2;
    corner.push({ x: 13 + Math.cos(ang) * 0.9, y: FLOOR_Y + 2.4, z: 8 + Math.sin(ang) * 0.9, s: 0.9, color: PALETTE.plank });
  }
  corner.push({ x: 13, y: FLOOR_Y + 2.4, z: 8, s: 1.2, color: mixColor(PALETTE.plank, PALETTE.black, 0.12) });
  for (const [cx, cz] of [[16.2, 8.6], [16.2, 10.6]] as Array<[number, number]>) {
    for (let a = 0; a < 4; a++)
      corner.push({ x: cx, y: FLOOR_Y + 0.5, z: cz, s: 0.7, color: PALETTE.plank });
    corner.push({ x: cx, y: FLOOR_Y + 1.5, z: cz, s: 1.7, color: mixColor(PALETTE.plank, PALETTE.black, 0.1) });
  }
  voxelBatch(g, corner);
  put(I.makeFabricPot({ size: 0.75 }), 15.5, FLOOR_Y, 12.5);
  put(I.makeTapeLines({ wM: 1.3, dM: 1.1 }), 12.5, FLOOR_Y, 12);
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
  // W2: every rack carries a vertical harvest wave (starts → mid → ready)
  // seated on the wire decks (y 4.5 / 10 / 15.5)
  const decks = [4.95, 10.45, 15.95];
  put(makeCropFor('Lettuce', 1), -11, FLOOR_Y + decks[0], -5.5);
  put(makeCropFor('Basil', 2), -11, FLOOR_Y + decks[1], -5.5);
  put(makeCropFor('Lettuce', 3), -11, FLOOR_Y + decks[2], -5.5);
  put(makeCropFor('Basil', 1), -11, FLOOR_Y + decks[0], 5.5);
  put(makeCropFor('Lettuce', 2), -11, FLOOR_Y + decks[1], 5.5);
  put(makeCropFor('Basil', 4), -11, FLOOR_Y + decks[2], 5.5);
  put(makeCropFor('Lettuce', 1), 7.5, FLOOR_Y + decks[0], -8.5);
  put(makeCropFor('Basil', 3), 7.5, FLOOR_Y + decks[1], -8.5);
  put(makeCropFor('Basil', 2), 7.5, FLOOR_Y + decks[2], -8.5);
  // the one strong light story: a magenta bar hung at the top-deck
  // underside (y 20.2 sat under the dark soffit beams — 0 pink px on
  // camera), pool with the pink lift
  ledBar(g, 7.5, 17.2, -8.5, 4.2, 'pink');
  bakeFloorWash(g, [
    { x: 7.5, z: -6, w: 9, d: 9, heat: 1, glow: true, tint: PALETTE.gravel, lift: 'pink' },
    { x: -11, z: 0, w: 8, d: 12, heat: 0.5, tint: PALETTE.gravel, lift: 'pink' },
  ]);
  // floor props: a real seedling FLAT (shallow tray + soil rows) on the
  // work lane + tape; the tape routes door → work lane → racks
  {
    const tray: Voxel[] = [];
    for (let tx = 6.4; tx <= 10.8; tx += 0.75)
      for (let tz = 4.6; tz <= 7.6; tz += 0.75)
        tray.push({
          x: tx, y: FLOOR_Y + 0.35, z: tz, s: 0.8,
          color: tx < 6.9 || tx > 10.3 || tz < 5 || tz > 7.2
            ? mixColor(PALETTE.plank, PALETTE.black, 0.15) : PALETTE.soilDark,
        });
    voxelBatch(g, tray);
  }
  put(makeCropFor('Basil', 1), 7.5, FLOOR_Y + 1.1, 5.6);
  put(makeCropFor('Basil', 1), 9.5, FLOOR_Y + 1.1, 6.6);
  put(I.makeTapeLines({ wM: 3.2, dM: 2 }), 0, FLOOR_Y, 6);
  put(I.makeTapeLines({ wM: 1, dM: 2.2 }), 0, FLOOR_Y, 10.5);
  // back wall resolved: a controller panel beside the shell's slot, and a
  // door leaf covering the slot itself (third-round ask)
  put(I.makeControllerPanel(), -5, 13, -11.6);
  // W2-R5: door leaf IN FRONT of the plaster face (the R4 leaf at z -11.7
  // was buried inside the wall slab — placement gate failed). Plaster face
  // ≈ -10.9 at this size → the leaf rides at -10.2, fully proud.
  // W2-R6b: magenta GLOW cores on the pool — solid wash tiles are
  // Lambert-dimmed inside the dark room (S collapses below the gate);
  // unlit glow carries the saturation (the tent mat lesson, other half)
  const pinkCore: Voxel[] = [];
  for (let gx = 5.5; gx <= 9.5; gx += 0.7)
    for (let gz = -8.5; gz <= -3.5; gz += 0.7)
      // W2-R10: FLUSH in the pool plane (the raised pad read as a box)
      pinkCore.push({
        x: gx, y: FLOOR_Y + 0.2, z: gz, s: 0.5,
        color: mixColor(PALETTE.flowerPurple, PALETTE.flowerPink, 0.45),
      });
  voxelBatch(g, [], pinkCore);
  // W2-R6: lintel above the opening — the void ran soffit-to-floor
  const lintel: Voxel[] = [];
  for (let dx = -2.1; dx <= 2.1; dx += 0.55)
    for (let dy = 13.4; dy <= 15.2; dy += 0.6)
      lintel.push({
        x: dx, y: dy, z: -10.2, s: 0.6,
        color: dy > 14.4 ? PALETTE.woolWhite : mixColor(PALETTE.cream, PALETTE.black, 0.22),
      });
  voxelBatch(g, lintel);
  const door: Voxel[] = [];
  for (let dy = 1.4; dy <= 13.5; dy += 1.35)
    for (let dx = -1.6; dx <= 1.6; dx += 0.8)
      door.push({
        x: dx, y: dy, z: -10.2, s: 0.85,
        color: dy > 12.6 ? PALETTE.woolWhite : mixColor(PALETTE.cream, PALETTE.black, 0.12 + (dy % 3.2 < 1.6 ? 0 : 0.08)),
      });
  door.push({ x: 1.2, y: 7.2, z: -9.6, s: 0.55, color: PALETTE.metalDark }); // handle
  door.push({ x: -1.9, y: 1.2, z: -10.2, s: 0.7, color: PALETTE.woolWhite }); // jamb
  door.push({ x: 1.9, y: 1.2, z: -10.2, s: 0.7, color: PALETTE.woolWhite });
  voxelBatch(g, door);
  // right-half floor: empty-tray stack + coiled cable along the tape route
  const stack: Voxel[] = [];
  for (const [ty, ts] of [[FLOOR_Y + 0.4, 1.9], [FLOOR_Y + 1.3, 1.8], [FLOOR_Y + 2.2, 1.7]] as Array<[number, number]>)
    stack.push({ x: 2.5, y: ty, z: 3.2, s: ts, color: mixColor(T.trayWhite, PALETTE.gravel, 0.12) });
  for (let a = 0; a < 10; a++) {
    const ang = (a / 10) * Math.PI * 2;
    stack.push({ x: 5.5 + Math.cos(ang) * 0.8, y: FLOOR_Y + 0.3, z: 9.5 + Math.sin(ang) * 0.8, s: 0.45, color: PALETTE.metalDark });
  }
  voxelBatch(g, stack);
  return g;
}

export const entries: AssetEntry[] = [
  { id: 'env-grow-tent', label: 'Residential Grow Tent', make: envGrowTent },
  { id: 'env-grow-room', label: 'Spare-Room Grow Room', make: envGrowRoom },
  { id: 'env-grow-shelf', label: 'Home Grow Shelf Corner', make: envGrowShelf },
];
