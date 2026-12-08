/**
 * Scene composition helpers shared by the lane-E diorama builders.
 * Positions are in VOXELS (1 voxel = 10 cm).
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor } from '@/creative/voxel';
import { T, glowMesh, solidMesh } from '../kit';

/** top face of a 2-step diorama floor plate (see makeFloorPlate) */
export const FLOOR_Y = 1.85;

export function compose(): { g: THREE.Group; put: (o: THREE.Object3D | null, x: number, y: number, z: number, ry?: number) => void } {
  const g = new THREE.Group();
  const put = (o: THREE.Object3D | null, x: number, y: number, z: number, ry = 0): void => {
    if (!o) return;
    o.position.set(x, y, z);
    if (ry) o.rotation.y = ry;
    g.add(o);
  };
  return { g, put };
}

/**
 * Wave-2 scene light: a warm wash BAKED ONTO a diorama floor — overlapping
 * vertex-tinted plates hugging the floor-plate top (paint, never raised
 * geometry — binding lessons 5/6) plus an optional hot glow core at the
 * spot center. `heat` 0..1 drives both the tint strength and the falloff
 * radius; the wash dies toward the spot edges, rng-free (deterministic).
 */
export function bakeFloorWash(
  g: THREE.Group,
  spots: Array<{
    x: number; z: number; w: number; d: number; heat: number; glow?: boolean;
    /** 'warm' light wash (default, cream base), 'water' wet-band wash, or an
     * explicit base tone to mix the heat into (match the floor it sits on). */
    tint?: 'warm' | 'water' | number;
    /** emission family the heat mixes toward (default warm gold). */
    lift?: 'warm' | 'pink' | 'hot';
    /** explicit wash height — when the diorama has no floor plate, washes
     * must ride the shell's own floor (e.g. the tent mat top ≈ 0.98). */
    y?: number;
  }>,
): void {
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  for (const s of spots) {
    const base =
      s.tint === 'water' ? PALETTE.water
        : typeof s.tint === 'number' ? s.tint
          : PALETTE.cream;
    const nx = Math.max(1, Math.round(s.w / 0.9));
    const nz = Math.max(1, Math.round(s.d / 0.9));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const px = s.x - s.w / 2 + (i + 0.5) * (s.w / nx);
        const pz = s.z - s.d / 2 + (j + 0.5) * (s.d / nz);
        const u =
          (Math.abs(px - s.x) / Math.max(0.5, s.w / 2) + Math.abs(pz - s.z) / Math.max(0.5, s.d / 2)) / 2;
        const heat = Math.max(0, s.heat * (1 - u * 0.85));
        if (heat < 0.1) continue;
        // W2-R6: 'hot' lift = SATURATED gold (S >= 0.45) — cream mixes read
        // as pastel fabric, failing the light-saturation gate (R5)
        const liftTone = s.lift === 'pink'
            ? mixColor(mixColor(PALETTE.flowerRed, PALETTE.waterDeep, 0.3), PALETTE.white, 0.12)
          : s.lift === 'hot' ? mixColor(PALETTE.flowerYellow, PALETTE.flowerOrange, 0.5)
            : T.glowWarm;
        solid.push({
          x: px, y: (s.y ?? FLOOR_Y) + 0.14, z: pz, s: 0.92,
          color: mixColor(base, liftTone, Math.min(0.85, heat)),
        });
      }
    if (s.glow)
      glow.push({
        x: s.x, y: (s.y ?? FLOOR_Y) + 0.26, z: s.z, s: Math.max(1, Math.min(s.w, s.d) * 0.22),
        color: s.tint === 'water' ? mixColor(PALETTE.waterLight, PALETTE.white, 0.3)
          : s.lift === 'pink'
              ? mixColor(mixColor(PALETTE.flowerRed, PALETTE.waterDeep, 0.3), PALETTE.white, 0.05)
            : s.lift === 'hot' ? mixColor(PALETTE.flowerYellow, PALETTE.white, 0.15)
              : mixColor(T.glowWarm, PALETTE.white, 0.45),
      });
  }
  if (solid.length) g.add(solidMesh(solid));
  if (glow.length) g.add(glowMesh(glow));
}

/**
 * Small hanging LED fixture for scene scale: dark bar + unlit glow plate
 * under it + a hanger stalk rising toward the shell frame. `spectrum` picks
 * the emission family (warm / pink / green).
 */
export function ledBar(
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  w: number,
  spectrum: 'warm' | 'pink' | 'green' = 'warm',
  hangerTo?: number,
): void {
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const n = Math.max(2, Math.ceil(w));
  for (let i = 0; i < n; i++)
    solid.push({
      x: x - w / 2 + (i + 0.5) * (w / n), y, z, s: 0.8,
      color: mixColor(PALETTE.charcoal, PALETTE.metalDark, 0.3),
    });
  if (hangerTo !== undefined && hangerTo > y)
    for (let hy = y + 0.6; hy <= hangerTo; hy += 0.6)
      solid.push({ x, y: hy, z, s: 0.4, color: PALETTE.metalDark });
  const core =
    spectrum === 'pink' ? mixColor(PALETTE.flowerRed, PALETTE.white, 0.45)
      : spectrum === 'green' ? PALETTE.leafLight
        : mixColor(T.glowWarm, PALETTE.white, 0.35);
  for (let px = x - w / 2 + 0.4; px <= x + w / 2 - 0.35; px += 0.55)
    glow.push({ x: px, y: y - 0.45, z, s: 0.7, color: core });
  g.add(solidMesh(solid));
  g.add(glowMesh(glow));
}

/**
 * Batch-add raw scene-local voxels (solid + optional unlit glow) — for the
 * small slivers a composition needs that no unit builder provides (duct
 * stubs, jamb leaks, bounce tints). Fresh meshes, deterministic colors.
 */
export function voxelBatch(g: THREE.Group, solid: Voxel[], glow?: Voxel[]): void {
  if (solid.length) g.add(solidMesh(solid));
  if (glow && glow.length) g.add(glowMesh(glow));
}

/**
 * Wave-2 ambient control: a flat SHADE baked over a diorama floor — dark
 * vertex-tinted plates hugging the floor top (the dimming half of "moody
 * shell + glowing canyons"; pools need shadow to read as light).
 */
export function shadeFloor(
  g: THREE.Group,
  spots: Array<{ x: number; z: number; w: number; d: number; depth?: number; base?: number; y?: number }>,
): void {
  const solid: Voxel[] = [];
  for (const s of spots) {
    const ny = s.y ?? FLOOR_Y + 0.12; // ride ABOVE the floor-plate top
    const nx = Math.max(1, Math.round(s.w / 1.1));
    const nz = Math.max(1, Math.round(s.d / 1.1));
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const px = s.x - s.w / 2 + (i + 0.5) * (s.w / nx);
        const pz = s.z - s.d / 2 + (j + 0.5) * (s.d / nz);
        solid.push({
          x: px, y: ny, z: pz, s: 1.12,
          color: mixColor(s.base ?? PALETTE.gravel, PALETTE.black, s.depth ?? 0.22),
        });
      }
  }
  if (solid.length) g.add(solidMesh(solid));
}
