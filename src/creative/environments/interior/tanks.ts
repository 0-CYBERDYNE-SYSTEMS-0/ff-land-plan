/**
 * Vessel equipment — fish tanks, swirl separator, dosing barrels, water
 * silo, CO2 cylinder. (Split from the former monolithic interior.ts — see
 * interior/index.ts for the shared construction language: 1 voxel = 10 cm,
 * ground plane y = 0, seeded rng only, PALETTE-derived tones, fresh meshes.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { C } from '../../structures/shared';
import { T, cylShell, disc, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Round fish tank — royal blue, central drain standpipe, pipework (A12)
// ---------------------------------------------------------------------------

export function makeFishTank({ diaM = 1.2 }: { diaM?: number } = {}): THREE.Object3D {
  const rand = rng(6501);
  const solid: Voxel[] = [];
  const r = Math.max(5, Math.round(diaM * 5));
  const H = Math.max(8, Math.round(r * 0.85));

  // wall rings with a sun-side sheen + darker base band
  cylShell(solid, 0, 0, 0.4, H - 0.4, r, (y, a) => {
    if (y > H - 1.6) return T.tankBlueDark;
    if (y < 1.8) return mixColor(T.tankBlue, PALETTE.black, 0.32);
    return Math.cos(a) > 0.35 ? mixColor(T.tankBlue, PALETTE.waterLight, 0.28) : T.tankBlue;
  }, 1);
  // rim lip (kissing cubes so the ring reads solid)
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2;
    solid.push({ x: Math.cos(ang) * (r + 0.35), y: H, z: Math.sin(ang) * (r + 0.35), s: 2.6, color: T.tankBlueDark });
  }
  // water disc + central drain standpipe
  disc(solid, 0, 0, H - 1.3, r - 0.8, 1.6, (dx, dz) => (dx * dx + dz * dz < (r - 3) ** 2 ? PALETTE.waterDeep : PALETTE.water));
  cylShell(solid, 0, 0, H - 1.4, H + 1.8, 0.75, () => PALETTE.metalDark, 1);
  solid.push({ x: 0, y: H + 2.1, z: 0, s: 1.0, color: PALETTE.metal });
  // outlet pipework to a small pump box
  for (let x = r - 0.5; x <= r + 4; x += 1)
    solid.push({ x, y: H - 3, z: 0, s: 0.85, color: T.pipeBlack });
  solid.push({ x: r + 5.2, y: H - 3.6, z: 0, s: 2.0, color: PALETTE.charcoal });
  solid.push({ x: r + 5.2, y: H - 2.9, z: 0, s: 0.5, color: T.ledGreen });
  // fish-food sprinkle hint on the water
  for (let i = 0; i < 5; i++)
    solid.push({
      x: (rand() - 0.5) * (r - 2), y: H - 0.9, z: (rand() - 0.5) * (r - 2),
      s: 0.35, color: PALETTE.straw,
    });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Swirl separator — blue cone-bottom filter for aquaponics (A12)
// ---------------------------------------------------------------------------

export function makeSwirlFilter(): THREE.Object3D {
  const solid: Voxel[] = [];
  // cylinder body + tapering cone rings toward the drain
  cylShell(solid, 0, 0, 4.2, 10.8, 2.6, (_y, a) => (Math.cos(a) > 0.3 ? mixColor(T.tankBlue, PALETTE.waterLight, 0.2) : T.tankBlue), 1.1);
  for (let y = 0.8; y <= 4; y += 0.9) {
    const r = 1.1 + ((y - 0.8) / 3.2) * 1.5;
    for (let a = 0; a < 10; a++) {
      const ang = (a / 10) * Math.PI * 2;
      solid.push({ x: Math.cos(ang) * r, y, z: Math.sin(ang) * r, s: 1.0, color: T.tankBlueDark });
    }
  }
  // rim + inlet elbow from above + low outlet with a valve wheel
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    solid.push({ x: Math.cos(ang) * 2.85, y: 11.2, z: Math.sin(ang) * 2.85, s: 1.5, color: T.tankBlueDark });
  }
  for (let x = -5.4; x <= -2.4; x += 1)
    solid.push({ x, y: 12.2, z: 0, s: 0.85, color: T.pipeBlack });
  solid.push({ x: -2.4, y: 11.6, z: 0, s: 1.0, color: T.pipeBlack });
  for (let x = 2.4; x <= 5; x += 1)
    solid.push({ x, y: 2.4, z: 0, s: 0.85, color: T.pipeBlack });
  solid.push({ x: 5.4, y: 3.1, z: 0, s: 0.9, color: PALETTE.metalDark });
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Nutrient dosing barrels — A/B concentrate drums + pump box (#35)
// ---------------------------------------------------------------------------

export function makeDosingBarrels({ count = 3 }: { count?: number } = {}): THREE.Object3D {
  const rand = rng(6801);
  const solid: Voxel[] = [];
  const n = Math.max(1, Math.min(4, count));
  const tones = [T.drumBlue, mixColor(PALETTE.black, PALETTE.charcoal, 0.3), C.frameWhite];
  const caps = [PALETTE.flowerYellow, PALETTE.pepperRed, PALETTE.leafLight];
  for (let i = 0; i < n; i++) {
    const cx = (i - (n - 1) / 2) * 7.2;
    cylShell(solid, cx, 0, 0.5, 8.6, 2.9, (y) => (Math.floor(y) % 3 === 0 ? mixColor(tones[i], PALETTE.black, 0.18) : tones[i]), 1.1);
    disc(solid, cx, 0, 9.0, 2.5, 1.5, () => mixColor(tones[i], PALETTE.black, 0.1));
    solid.push({ x: cx, y: 9.6, z: 0, s: 1.0, color: caps[i] }); // colored cap code
    // drip tray under each drum (flat plate, four thin cubes)
    for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]] as Array<[number, number]>)
      solid.push({ x: cx + dx, y: 0.3, z: dz, s: 3.0, color: T.panelSeam });
    if (rand() < 0.8) solid.push({ x: cx + 1.2, y: 9.3, z: 1.2, s: 0.4, color: PALETTE.metalDark });
  }
  // dosing pump box + tube runs between drums
  solid.push({ x: 0, y: 1.4, z: 5.4, s: 2.6, color: PALETTE.charcoal });
  solid.push({ x: 0, y: 2.3, z: 5.9, s: 0.5, color: T.ledGreen });
  for (const tx of [-(n - 1) / 2 * 7.2, ((n - 1) / 2) * 7.2])
    for (let z = 2.6; z <= 5; z += 0.8)
      solid.push({ x: tx, y: 2.4, z, s: 0.3, color: PALETTE.black });
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Slim storage tank — white vertical silo for container-farm water stores
// ---------------------------------------------------------------------------

export function makeStorageTank(): THREE.Object3D {
  const solid: Voxel[] = [];
  cylShell(solid, 0, 0, 0.5, 15.4, 2.2, (y, a) => {
    if (Math.floor(y) % 5 === 0) return mixColor(C.frameWhite, PALETTE.gravelDark, 0.3);
    return Math.cos(a) > 0.5 ? mixColor(C.frameWhite, PALETTE.white, 0.4) : C.frameWhite;
  }, 1.1);
  disc(solid, 0, 0, 15.9, 1.9, 1.4, () => mixColor(C.frameWhite, PALETTE.gravel, 0.2));
  solid.push({ x: 0, y: 16.5, z: 0, s: 1.0, color: PALETTE.metalDark });
  solid.push({ x: 2.6, y: 1.4, z: 0, s: 0.8, color: T.pipeBlack });
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// CO2 tank — 20 lb cylinder + brass regulator + gauges (#33)
// ---------------------------------------------------------------------------

export function makeCo2Tank(): THREE.Object3D {
  const solid: Voxel[] = [];
  // cylinder with a vertical highlight column
  cylShell(solid, 0, 0, 0.9, 9.4, 1.5, (_y, a) => {
    const c = Math.cos(a);
    if (c > 0.72) return mixColor(PALETTE.metal, PALETTE.white, 0.4);
    if (c < -0.75) return PALETTE.ironDark;
    return PALETTE.iron;
  }, 1);
  // base ring + neck + valve
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    solid.push({ x: Math.cos(ang) * 1.75, y: 0.45, z: Math.sin(ang) * 1.75, s: 1.05, color: PALETTE.ironDark });
  }
  cylShell(solid, 0, 0, 9.4, 10.6, 0.7, () => PALETTE.metalDark, 1);
  // brass regulator block + two gauges + outlet stub
  solid.push({ x: 0, y: 11.3, z: 0, s: 1.6, color: PALETTE.copper });
  solid.push({ x: -1.1, y: 11.6, z: 0.5, s: 0.75, color: PALETTE.white });
  solid.push({ x: 1.1, y: 11.6, z: 0.5, s: 0.75, color: PALETTE.white });
  solid.push({ x: 0, y: 10.4, z: 1.1, s: 0.5, color: PALETTE.copper });
  // slim line dropping to a solenoid box at the base
  for (let y = 10.2; y >= 2.4; y -= 0.9)
    solid.push({ x: 1.9, y, z: 0.6, s: 0.3, color: T.pipeBlack });
  solid.push({ x: 1.9, y: 1.6, z: 0.6, s: 1.1, color: PALETTE.charcoal });

  return solidMesh(solid);
}
