/**
 * Rack + shelf equipment — multi-tier rack rows and consumer wire shelves.
 * (Split from the former monolithic interior.ts — see interior/index.ts for
 * the shared construction language: 1 voxel = 10 cm, ground plane y = 0,
 * seeded rng only, PALETTE-derived tones, fresh meshes per call.)
 *
 * Rack rows are THE hero of the vertical-farm story, so the light is the
 * design: every tier hangs real LED fixtures (dark channel / glowing
 * diffuser / white-hot core, each step poking proud below the last so the
 * strip reads luminous from the showcase oblique), and the grow-spectrum
 * pools tint trays, decks and greens beneath via baked vertex colors —
 * warm tiers glow honey, pink tiers glow magenta. Outer footprint is
 * pinned by the diorama composition tests (warehouse aisles 0.9–1.2 m,
 * container aisle 0.6–0.8 m), so nothing may extend past |z| = 2.95.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { weighted } from '../../structures/shared';
import { T, glowMesh, paneMesh, solidMesh } from '../kit';

// ---------------------------------------------------------------------------
// Rack-row local tones + grow-spectrum pools (module scope, PALETTE-derived)
// ---------------------------------------------------------------------------

const steel = mixColor(PALETTE.metal, PALETTE.metalDark, 0.3);
const steelDark = mixColor(PALETTE.metalDark, PALETTE.black, 0.32);
const steelLight = mixColor(PALETTE.metal, PALETTE.white, 0.34);
const trayTone = T.trayWhite;
const trayDrain = mixColor(T.trayWhite, PALETTE.gravelDark, 0.22);
const trayRim = mixColor(T.trayWhite, PALETTE.gravelDark, 0.4);

/** One grow spectrum: fixture glow tones + the pool color that tints surfaces. */
interface Spectrum {
  diff: number;
  core: number;
  pool: number;
}

const SPECTRA: Record<'pink' | 'warm', Spectrum> = {
  warm: {
    diff: T.glowWarm,
    core: mixColor(T.glowWarmHot, PALETTE.white, 0.45),
    pool: T.glowWarm,
  },
  pink: {
    diff: mixColor(PALETTE.flowerPink, PALETTE.white, 0.32),
    core: mixColor(PALETTE.flowerPink, PALETTE.white, 0.85),
    pool: mixColor(PALETTE.flowerPink, PALETTE.white, 0.16),
  },
};

/** Clamp helper for pool-strength falloff. */
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/**
 * Distance-based glow-pool strength: bright directly under a bar, fading
 * with lateral distance, never fully dark (ambient bounce).
 */
function poolStrength(z: number, barZs: number[]): number {
  let best = 99;
  for (const bz of barZs) best = Math.min(best, Math.abs(z - bz));
  return clamp01(0.68 - 0.24 * best);
}

/**
 * One LED fixture run along X: dark aluminum channel on top, glowing
 * diffuser tucked under it, white-hot core line poking below — three
 * sandwich layers, each protruding past the one above so the strip reads
 * luminous from oblique angles. Module joints break the light every ~9
 * cells; end caps close the run; stems (added by the caller) tie it up.
 */
function ledBar(
  solid: Voxel[], lit: Voxel[],
  xA: number, xB: number, y: number, z: number,
  spec: Spectrum,
): void {
  const mid = (xA + xB) / 2;
  const half = Math.max(1, (xB - xA) / 2);
  let i = 0;
  for (let x = xA; x <= xB; x += 1.15, i++) {
    solid.push({ x, y: y + 0.3, z, s: 0.5, color: steelDark });
    if (i % 9 === 4) continue; // dark module joint — fixture segments
    const central = Math.abs(x - mid) < half * 0.55;
    lit.push({
      x, y, z, s: 0.45,
      color: central ? mixColor(spec.diff, spec.core, 0.5) : spec.diff,
    });
    const endFade = Math.abs(x - mid) > half * 0.82;
    lit.push({
      x, y: y - 0.23, z, s: 0.3,
      color: endFade ? mixColor(spec.core, spec.diff, 0.45) : spec.core,
    });
  }
  solid.push({ x: xA - 0.4, y: y + 0.12, z, s: 0.55, color: steelDark });
  solid.push({ x: xB + 0.4, y: y + 0.12, z, s: 0.55, color: steelDark });
}

/**
 * One 1020-style seedling tray seated into the deck: thin white pan with a
 * darker drain channel down the middle, molded rim lip, and a canopy of
 * layered lettuce mounds (2–3 stacked cubes, 3-tone dither) tinted by the
 * grow-spectrum pool above. `sow` trays are freshly seeded: bare pan plus
 * sparse sprout dots, so some tray edges stay visible.
 */
function addTray(
  solid: Voxel[], rand: () => number,
  tx: number, tz: number, deckY: number,
  spec: Spectrum, barZs: number[],
  mode: 'crop' | 'sow',
): void {
  // pan base: outer rows + drain channel, kissing the deck top
  for (let i = 0; i < 5; i++) {
    const bx = tx + (i - 2) * 1.04;
    for (const [rz, tone] of [
      [tz - 0.88, trayTone], [tz, trayDrain], [tz + 0.88, trayTone],
    ] as Array<[number, number]>) {
      const st = poolStrength(rz, barZs) * 0.62;
      solid.push({
        x: bx, y: deckY + 1.0, z: rz, s: 0.95,
        color: mixColor(tone, spec.pool, st + (rand() - 0.5) * 0.1),
      });
    }
  }
  // molded rim lip around the pan
  for (const lz of [tz - 1.15, tz + 1.15])
    for (let i = 0; i < 5; i++)
      solid.push({
        x: tx + (i - 2) * 1.04, y: deckY + 1.45, z: lz, s: 0.5,
        color: mixColor(trayRim, spec.pool, 0.3),
      });
  for (const lx of [tx - 2.35, tx + 2.35])
    for (const rz of [tz - 0.88, tz, tz + 0.88])
      solid.push({
        x: lx, y: deckY + 1.45, z: rz, s: 0.5,
        color: mixColor(trayRim, spec.pool, 0.3),
      });
  if (mode === 'sow') {
    // freshly seeded: sparse sprout dots over the bare drain channel
    for (let i = 0; i < 8; i++) {
      if (rand() < 0.35) continue;
      solid.push({
        x: tx + (rand() - 0.5) * 3.6, y: deckY + 1.62, z: tz + (rand() - 0.5) * 1.5,
        s: 0.3,
        color: weighted([[PALETTE.leafYoung, 0.6], [PALETTE.sprout, 0.4]], rand()),
      });
    }
    return;
  }
  // lettuce mounds: layered cubes seated into the pan, occasional gaps
  const greens = [
    [PALETTE.leaf, 0.42], [PALETTE.leafLight, 0.33], [PALETTE.leafYoung, 0.25],
  ] as Array<[number, number]>;
  for (let ix = 0; ix < 4; ix++)
    for (const mz of [tz - 0.52, tz + 0.52]) {
      if (rand() < 0.1) continue; // gap — tray edge and drain stay visible
      const mx = tx + (ix - 1.5) * 1.15 + (rand() - 0.5) * 0.2;
      const st = poolStrength(mz, barZs) * (0.85 + rand() * 0.3);
      const base = weighted(greens, rand());
      const baseTone = mixColor(mixColor(base, PALETTE.leafDark, rand() * 0.16), spec.pool, st);
      solid.push({ x: mx, y: deckY + 1.55, z: mz, s: 0.8, color: baseTone });
      if (rand() < 0.78)
        solid.push({
          x: mx + (rand() - 0.5) * 0.24, y: deckY + 1.95, z: mz + (rand() - 0.5) * 0.24,
          s: 0.55,
          color: mixColor(weighted(greens, rand()), spec.pool, st * 1.12),
        });
      if (rand() < 0.34)
        solid.push({
          x: mx + (rand() - 0.5) * 0.3, y: deckY + 2.28, z: mz + (rand() - 0.5) * 0.3,
          s: 0.4, color: mixColor(PALETTE.leafYoung, spec.pool, st * 1.2),
        });
    }
}

// ---------------------------------------------------------------------------
// Multi-tier rack row — posts, decks, 1020 trays, LED fixtures, greens carpet
// (#26, PSU 60 cm tier pitch). Outer envelope pinned by the composition
// tests: |z| <= 2.95 (row depth 0.59 m) keeps warehouse aisles >= 0.9 m at
// the 1.5 m row pitch and the container-farm aisle <= 0.8 m at 1.37 m.
// ---------------------------------------------------------------------------

export interface RackOpts {
  wM?: number;
  tiers?: number;
  glow?: 'pink' | 'warm';
  canopy?: boolean;
}

export function makeRackRow({ wM = 2.4, tiers = 4, glow = 'warm', canopy = true }: RackOpts = {}): THREE.Object3D {
  const rand = rng(6301);
  const solid: Voxel[] = [];
  const lit: Voxel[] = [];
  const spec = SPECTRA[glow];
  const L = Math.max(12, Math.round(wM * 10));
  const nT = Math.max(2, Math.min(6, tiers));
  const tierY = (k: number): number => 3 + k * 5.5;
  const topY = tierY(nT - 1) + 2.5;
  const x0 = -L / 2;
  const barZs = [-1.35, 1.35];

  // uprights: ends plus even ~1.3 m bays; bolt collars at every deck, feet pads
  const bays = Math.max(1, Math.round((L - 1.8) / 13));
  const bayW = (L - 1.8) / bays;
  const postXs: number[] = [];
  for (let b = 0; b <= bays; b++) postXs.push(x0 + 0.9 + b * bayW);
  for (const px of postXs)
    for (const pz of [-2.3, 2.3]) {
      solid.push({ x: px, y: 0.3, z: pz, s: 0.95, color: steelDark });
      for (let y = 0.85; y <= topY; y += 1.0)
        solid.push({
          x: px, y, z: pz, s: 0.85,
          color: Math.round(y * 10) % 5 === 0 ? steelLight : steel,
        });
    }
  for (let k = 0; k < nT; k++)
    for (const px of postXs)
      for (const pz of [-2.3, 2.3])
        solid.push({ x: px, y: tierY(k), z: pz, s: 1.05, color: mixColor(steelDark, spec.pool, 0.1) });

  // back cross-bracing: stepped diagonals between bays, X on the middle bay
  for (let b = 0; b < bays; b++) {
    const ax = postXs[b];
    const bx = postXs[b + 1];
    const dirs = b === Math.floor(bays / 2) ? [1, -1] : b % 2 === 0 ? [1] : [-1];
    for (const dir of dirs)
      for (let k = 0; k + 1 < nT; k++)
        for (let t = 0; t <= 4; t++) {
          const f = dir === 1 ? t / 4 : 1 - t / 4;
          solid.push({
            x: ax + (bx - ax) * f, y: tierY(k) + 0.6 + t * 1.08, z: -2.3, s: 0.5,
            color: steelDark,
          });
        }
  }
  // end-frame diagonals on the aisle-facing plane
  for (const ex of [postXs[0], postXs[postXs.length - 1]])
    for (let t = 0; t <= 4; t++)
      solid.push({
        x: ex, y: 3.6 + t * 1.08, z: 2.3, s: 0.5,
        color: t % 2 === 0 ? steelDark : steel,
      });

  // per-tier construction: deck plate + edge trim, trays, LED fixtures
  for (let k = 0; k < nT; k++) {
    const y = tierY(k);
    // slatted wire deck + folded edge trim with sheen flecks
    for (let x = x0 + 0.5; x <= x0 + L - 0.5; x += 1.6)
      for (const dz of [-1.95, -0.65, 0.65, 1.95])
        solid.push({ x, y, z: dz, s: 1.5, color: mixColor(steel, spec.pool, 0.12) });
    for (const rz of [-2.6, 2.6])
      for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.3)
        solid.push({
          x, y: y + 0.3, z: rz, s: 0.7,
          color: rand() < 0.18 ? steelLight : mixColor(steelDark, spec.pool, 0.08),
        });

    // trays: centered run, front row and back row
    const nTray = Math.max(1, Math.floor((L - 4) / 6.6));
    const run = (nTray - 1) * 6.6 + 5.2;
    const txStart = x0 + (L - run) / 2 + 2.6;
    for (let t = 0; t < nTray; t++)
      for (const tz of [-1.3, 1.3]) {
        const sow = k === 1 && t === Math.min(2, nTray - 1) && tz === 1.3;
        addTray(solid, rand, txStart + t * 6.6, tz, y, spec, barZs, sow ? 'sow' : 'crop');
      }

    // LED fixtures hung under the deck above (the top canopy bar is separate)
    if (k + 1 < nT || !canopy) {
      // (fixtures between decks are emitted once per deck below)
    }
    const yB = y - 1.45;
    if (k > 0) {
      for (const bz of barZs) {
        ledBar(solid, lit, x0 + 2.2, x0 + L - 2.2, yB, bz, spec);
        for (const sx of [x0 + 4, x0 + L / 2, x0 + L - 4])
          solid.push({ x: sx, y: yB + 0.82, z: bz, s: 0.4, color: steelDark });
      }
    }
  }

  // canopy fixture above the top tier on slim standoffs + end top rails
  if (canopy) {
    const yC = topY + 0.9;
    for (const cx of [x0 + 2.5, x0 + L - 2.5])
      for (const cz of barZs) {
        for (let y = tierY(nT - 1) + 1.1; y <= topY + 0.55; y += 0.85)
          solid.push({ x: cx, y, z: cz, s: 0.45, color: steelDark });
        solid.push({ x: cx, y: topY + 0.72, z: cz, s: 0.35, color: steelDark });
      }
    ledBar(solid, lit, x0 + 2.2, x0 + L - 2.2, yC, 0, spec);
    for (const ex of [postXs[0], postXs[postXs.length - 1]])
      for (let z = -2.3; z <= 2.3; z += 1.15)
        solid.push({ x: ex, y: topY + 0.25, z, s: 0.6, color: steel });
  }

  // drivers with power dots + cable drops at the -X end, shelf tags at +X
  for (let k = 0; k < nT; k++) {
    const y = tierY(k);
    solid.push({ x: x0 + 0.9, y: y + 1.7, z: 2.55, s: 0.45, color: PALETTE.charcoal });
    lit.push({ x: x0 + 0.9, y: y + 1.7, z: 2.74, s: 0.18, color: T.ledGreen });
    solid.push({ x: x0 + 0.9, y: y + 2.45, z: 2.45, s: 0.28, color: PALETTE.black });
    solid.push({ x: x0 + 0.9, y: y + 3.1, z: 2.45, s: 0.28, color: PALETTE.black });
    const ex = x0 + L - 0.9;
    solid.push({ x: ex, y: y + 0.9, z: 2.55, s: 0.3, color: steelDark });
    solid.push({ x: ex, y: y + 0.9, z: 2.72, s: 0.45, color: mixColor(trayTone, spec.pool, 0.22) });
  }

  return group([solidMesh(solid), glowMesh(lit)]);
}

// ---------------------------------------------------------------------------
// Wire grow shelf — consumer chrome rack, glowing tiers, humidity domes,
// timer strip + cord (A8)
// ---------------------------------------------------------------------------

/** Small local tray for the wire shelf (4×1.8 pan, tighter than the 1020). */
function addShelfTray(
  solid: Voxel[], rand: () => number,
  tx: number, tz: number, deckY: number, pool: number,
): void {
  for (let i = 0; i < 4; i++) {
    const bx = tx + (i - 1.5) * 1.0;
    for (const [rz, tone] of [
      [tz - 0.6, trayTone], [tz, trayDrain], [tz + 0.6, trayTone],
    ] as Array<[number, number]>) {
      const st = poolStrength(rz, [0]) * 0.6;
      solid.push({
        x: bx, y: deckY + 0.85, z: rz, s: 0.7,
        color: mixColor(tone, pool, st + (rand() - 0.5) * 0.1),
      });
    }
  }
  for (const lz of [tz - 0.95, tz + 0.95])
    for (let i = 0; i < 4; i++)
      solid.push({
        x: tx + (i - 1.5) * 1.0, y: deckY + 1.22, z: lz, s: 0.45,
        color: mixColor(trayRim, pool, 0.3),
      });
  for (const lx of [tx - 1.85, tx + 1.85])
    for (const rz of [tz - 0.6, tz, tz + 0.6])
      solid.push({ x: lx, y: deckY + 1.22, z: rz, s: 0.45, color: trayRim });

  const greens = [
    [PALETTE.leaf, 0.4], [PALETTE.leafLight, 0.34], [PALETTE.leafYoung, 0.26],
  ] as Array<[number, number]>;
  for (let ix = 0; ix < 3; ix++)
    for (const mz of [tz - 0.42, tz + 0.42]) {
      if (rand() < 0.12) continue;
      const mx = tx + (ix - 1) * 1.0 + (rand() - 0.5) * 0.18;
      const st = poolStrength(mz, [0]) * (0.85 + rand() * 0.3);
      const base = weighted(greens, rand());
      solid.push({
        x: mx, y: deckY + 1.32, z: mz, s: 0.72,
        color: mixColor(mixColor(base, PALETTE.leafDark, rand() * 0.16), pool, st),
      });
      if (rand() < 0.7)
        solid.push({
          x: mx + (rand() - 0.5) * 0.2, y: deckY + 1.68, z: mz + (rand() - 0.5) * 0.2,
          s: 0.5, color: mixColor(weighted(greens, rand()), pool, st * 1.12),
        });
    }
}

export function makeWireShelf(): THREE.Object3D {
  const rand = rng(6901);
  const solid: Voxel[] = [];
  const dome: Voxel[] = [];
  const lit: Voxel[] = [];
  const W = 5;
  const D = 4;
  const H = 18;
  const chromeA = mixColor(PALETTE.metal, PALETTE.white, 0.5);
  const chromeB = mixColor(PALETTE.metal, PALETTE.white, 0.62);
  const wireTone = mixColor(PALETTE.metal, PALETTE.white, 0.42);

  // castor legs: dark wheel + brake tab under each chrome post
  const postXs = [-W / 2 + 0.45, W / 2 - 0.45];
  const postZs = [-D / 2 + 0.45, D / 2 - 0.45];
  for (const [px, pz] of [
    [postXs[0], postZs[0]], [postXs[1], postZs[0]],
    [postXs[0], postZs[1]], [postXs[1], postZs[1]],
  ] as Array<[number, number]>) {
    solid.push({ x: px, y: 0.4, z: pz, s: 0.7, color: mixColor(PALETTE.metalDark, PALETTE.black, 0.3) });
    solid.push({ x: px + 0.4, y: 0.55, z: pz, s: 0.3, color: PALETTE.metalDark });
    solid.push({ x: px, y: 0.85, z: pz, s: 0.5, color: steelDark });
    let i = 0;
    for (let y = 1.25; y <= H; y += 0.5, i++)
      solid.push({ x: px, y, z: pz, s: 0.5, color: i % 5 === 2 ? chromeB : chromeA });
  }

  // wire decks: longitudinal wires + cross wires, slim chrome with air gaps
  const shelfYs = [4.5, 10, 15.5];
  for (const y of shelfYs) {
    for (const wz of [-1.35, -0.45, 0.45, 1.35])
      for (let x = -2.05; x <= 2.05; x += 0.82)
        solid.push({ x, y, z: wz, s: 0.75, color: Math.round((x + wz) * 10) % 3 === 0 ? chromeB : wireTone });
    for (const wx of [-1.0, 0, 1.0])
      for (let z = -1.4; z <= 1.4; z += 0.7)
        solid.push({ x: wx, y, z, s: 0.55, color: wireTone });
    // shelf sleeves where the wire meets the post
    for (const px of postXs)
      for (const pz of postZs)
        solid.push({ x: px, y: y + 0.35, z: pz, s: 0.7, color: steelDark });

    for (const tz of [-0.9, 0.9]) addShelfTray(solid, rand, 0, tz, y, T.glowWarm);
  }

  // LED shop bars: hung under the upper shelves + one on top standoffs
  const ledRun = (y: number): void => {
    const mid = 0;
    let i = 0;
    for (let x = -1.9; x <= 1.9; x += 1.1, i++) {
      solid.push({ x, y: y + 0.3, z: 0, s: 0.45, color: steelDark });
      if (i % 7 === 3) continue;
      const central = Math.abs(x - mid) < 1.1;
      lit.push({ x, y, z: 0, s: 0.4, color: central ? T.glowWarmHot : T.glowWarm });
      lit.push({
        x, y: y - 0.22, z: 0, s: 0.26,
        color: central ? mixColor(T.glowWarmHot, PALETTE.white, 0.5) : T.glowWarmHot,
      });
    }
    solid.push({ x: -2.15, y: y + 0.12, z: 0, s: 0.5, color: steelDark });
    solid.push({ x: 2.15, y: y + 0.12, z: 0, s: 0.5, color: steelDark });
  };
  ledRun(10 - 1.35);
  ledRun(15.5 - 1.35);
  // top bar on standoffs above the highest shelf
  for (const px of postXs)
    for (let y = 16.1; y <= 17.15; y += 0.52)
      solid.push({ x: px, y, z: 0, s: 0.4, color: steelDark });
  ledRun(17.5);

  // humidity dome over the front tray of the lowest tier: stepped fogged arch
  const dz = 0.9;
  const domeRing = (y: number, hw: number, hd: number): void => {
    for (let x = -hw; x <= hw; x += 0.8)
      for (const z of [-hd, hd]) dome.push({ x, y, z, s: 0.55, color: T.glassPane });
    for (const x of [-hw, hw])
      for (let z = -hd + 0.8; z <= hd - 0.8; z += 0.8)
        dome.push({ x, y, z, s: 0.55, color: T.glassPane });
  };
  domeRing(6.1, 1.6, 0.8);
  domeRing(6.8, 1.1, 0.55);
  domeRing(7.4, 0.5, 0.3);
  dome.push({ x: 0, y: 7.85, z: dz, s: 0.5, color: T.glassPane });
  dome.push({ x: 0, y: 8.2, z: dz, s: 0.3, color: T.glassPane });
  // condensation flecks clinging under the dome crown
  for (let i = 0; i < 7; i++)
    solid.push({
      x: (rand() - 0.5) * 1.9, y: 6.9 + rand() * 0.7, z: dz + (rand() - 0.5) * 1.0,
      s: 0.2, color: PALETTE.glassDim,
    });

  // timer power strip clipped to the -X front post + cord with plug
  solid.push({ x: -2.45, y: 12.6, z: postZs[0], s: 0.5, color: PALETTE.charcoal });
  solid.push({ x: -2.72, y: 12.45, z: postZs[0] - 0.18, s: 0.2, color: T.screenGlow });
  solid.push({ x: -2.72, y: 12.75, z: postZs[0] + 0.18, s: 0.2, color: T.screenGlow });
  lit.push({ x: -2.72, y: 12.6, z: postZs[0], s: 0.14, color: T.ledGreen });
  let ci = 0;
  for (let y = 12.2; y >= 0.9; y -= 0.32, ci++)
    solid.push({
      x: -2.45 + (ci % 4 === 2 ? 0.08 : 0), y,
      z: postZs[0] + (ci % 3) * 0.06, s: 0.28, color: PALETTE.black,
    });
  // cord jumps to the fixture it feeds, then a grounded plug at the foot
  solid.push({ x: -2.3, y: 9.3, z: 0.35, s: 0.24, color: PALETTE.black });
  solid.push({ x: -2.12, y: 8.85, z: 0.15, s: 0.24, color: PALETTE.black });
  solid.push({ x: -2.45, y: 0.35, z: postZs[0] + 0.15, s: 0.6, color: mixColor(PALETTE.wool, PALETTE.cream, 0.4) });
  solid.push({ x: -2.85, y: 0.35, z: postZs[0] + 0.05, s: 0.16, color: steelLight });
  solid.push({ x: -2.85, y: 0.35, z: postZs[0] + 0.3, s: 0.16, color: steelLight });

  return group([solidMesh(solid), paneMesh(dome, 0.5, PALETTE.glass), glowMesh(lit)]);
}
