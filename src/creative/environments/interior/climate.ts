/**
 * Climate + utility equipment — flex duct runs, dehumidifier, controller
 * panel, fabric pots. (Split from the former monolithic interior.ts — see
 * interior/index.ts for the shared construction language: 1 voxel = 10 cm,
 * ground plane y = 0, seeded rng only, PALETTE-derived tones, fresh meshes.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C, weighted } from '../../structures/shared';
import { T, disc, ductX, glowMesh, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Flex duct run — silver segmented tube, hanging straps, louver end plate
// ---------------------------------------------------------------------------

export function makeDuctRun({ wM = 2 }: { wM?: number } = {}): THREE.Object3D {
  const L = Math.max(10, Math.round(wM * 10));
  const solid: Voxel[] = [];
  ductX(solid, -L / 2 + 0.8, L / 2 - 0.8, 0, 0, 1.5, (x, i) => {
    void x;
    return i % 4 === 0 ? PALETTE.metal : T.ductLight;
  }, 1.15);
  // hanging straps rising to a ceiling that isn't there (dollhouse)
  for (const sx of [-L / 2 + 3, 0, L / 2 - 3])
    for (let y = 1.3; y <= 5.6; y += 0.8)
      solid.push({ x: sx, y, z: 0, s: 0.3, color: PALETTE.metalDark });
  // wall louver plate at one end
  for (let y = -1.6; y <= 1.6; y += 0.9)
    for (let z = -1.6; z <= 1.6; z += 0.9)
      solid.push({ x: L / 2 + 0.2, y, z, s: 0.9, color: mixColor(PALETTE.metal, PALETTE.white, 0.35) });
  for (let y = -1.2; y <= 1.2; y += 0.8)
    solid.push({ x: L / 2 + 0.8, y, z: 0, s: 0.7, color: T.panelSeam });
  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Dehumidifier — 0.35 × 0.35 × 0.6 m floor unit with drip bucket (#8)
// ---------------------------------------------------------------------------

export function makeDehumidifier(): THREE.Object3D {
  const rand = rng(6701);
  const solid: Voxel[] = [];
  const caseTone = (): number => (rand() < 0.12 ? mixColor(C.frameWhite, PALETTE.gravel, 0.25) : C.frameWhite);

  // case shell (open back not visible), front = +Z
  for (let x = -1.9; x <= 1.9; x += 1)
    for (let y = 0.5; y <= 5.8; y += 1)
      for (let z = -1.9; z <= 1.9; z += 1) {
        const shell = x < -1.4 || x > 1.4 || y < 1 || y > 5.4 || z < -1.4 || z > 1.4;
        if (shell) solid.push({ x, y, z, s: 0.95, color: caseTone() });
      }
  // intake grille across the front + top outlet
  for (let x = -1.4; x <= 1.4; x += 0.6) {
    solid.push({ x, y: 3.4, z: 2.1, s: 0.45, color: T.panelSeam });
    solid.push({ x, y: 4.1, z: 2.1, s: 0.45, color: T.panelSeam });
    solid.push({ x, y: 5.9, z: 0.7, s: 0.45, color: T.panelSeam });
  }
  // drip bucket poking out of the front bottom + handle
  for (let x = -1.1; x <= 1.1; x += 0.85)
    for (let y = 0.6; y <= 1.8; y += 0.85)
      solid.push({ x, y, z: 2.6, s: 0.8, color: mixColor(PALETTE.glassDim, PALETTE.metal, 0.3) });
  solid.push({ x: 0, y: 2.3, z: 2.7, s: 0.5, color: PALETTE.metalDark });
  // hose trailing to a drain + status LED
  for (let i = 0; i < 6; i++)
    solid.push({ x: -2.4 - i * 0.7, y: 0.5, z: 1.4 + i * 0.5, s: 0.32, color: PALETTE.black });
  solid.push({ x: 1.5, y: 4.6, z: 2.1, s: 0.35, color: T.ledGreen });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Controller panel — wall box with a glowing screen face (#13)
// ---------------------------------------------------------------------------

export function makeControllerPanel(): THREE.Object3D {
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  // enclosure (front = +Z), conduit up and down
  for (let x = -1.4; x <= 1.4; x += 0.9)
    for (let y = -1; y <= 1; y += 0.9)
      solid.push({ x, y, z: 0.4, s: 0.9, color: PALETTE.charcoal });
  glow.push({ x: -0.3, y: 0.25, z: 0.95, s: 1.1, color: T.screenGlow });
  glow.push({ x: 0.9, y: -0.4, z: 0.95, s: 0.45, color: T.ledGreen });
  solid.push({ x: 0.9, y: 0.4, z: 0.95, s: 0.4, color: PALETTE.metalDark });
  for (let y = 1.2; y <= 3.4; y += 0.8)
    solid.push({ x: -1, y, z: 0, s: 0.5, color: T.panelSeam });
  for (let y = -1.4; y >= -2.6; y -= 0.8)
    solid.push({ x: -1, y, z: 0, s: 0.5, color: T.panelSeam });
  return group([solidMesh(solid), glowMesh(glow)]);
}

// ---------------------------------------------------------------------------
// Fabric pot — black felt grow bag with soil + starter plant (A6b)
// ---------------------------------------------------------------------------

export function makeFabricPot({ size = 1 }: { size?: number } = {}): THREE.Object3D {
  const rand = rng(7001 + Math.round(size * 10));
  const solid: Voxel[] = [];
  const r = 2.4 * size;
  const H = 3.6 * size;
  // tapered wall rings, felt read via two-tone dither
  for (let iy = 0; iy < H; iy += 1) {
    const rr = r * (0.82 + 0.18 * (iy / H));
    for (let a = 0; a < 12; a++) {
      const ang = (a / 12) * Math.PI * 2;
      solid.push({
        x: Math.cos(ang) * rr, y: iy + 0.5, z: Math.sin(ang) * rr,
        s: 1.3, color: rand() < 0.3 ? mixColor(PALETTE.black, PALETTE.charcoal, 0.5) : PALETTE.charcoal,
      });
    }
  }
  // soil crown + handles
  disc(solid, 0, 0, H - 0.3, r * 0.78, 1.1, () => weighted([[PALETTE.soilDark, 0.6], [PALETTE.soil, 0.4]], rand()));
  for (const hx of [-r - 0.5, r + 0.5])
    solid.push({ x: hx, y: H - 1, z: 0, s: 0.6, color: mixColor(PALETTE.black, PALETTE.charcoal, 0.4) });
  return solidMesh(solid);
}
