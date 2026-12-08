/**
 * Rack + shelf equipment — multi-tier rack rows and consumer wire shelves.
 * (Split from the former monolithic interior.ts — see interior/index.ts for
 * the shared construction language: 1 voxel = 10 cm, ground plane y = 0,
 * seeded rng only, PALETTE-derived tones, fresh meshes per call.)
 *
 * Rack rows are THE hero of the vertical-farming story, so the light is the
 * design. Two round-2 rules drive the construction (see
 * artifacts/env-craft/revisions/round2-defects.md): (1) every LED fixture
 * drops its glowing diffuser + white-hot core FULLY proud below the dark
 * channel — bright pixels must dominate the hardware from any
 * above-horizon camera, so the run reads as one continuous lamp broken only
 * by narrow module joints; (2) the grow-spectrum pool must LIFT luminance,
 * not just mix hue — foliage is value-lifted toward the bright young-leaf
 * tone before a distance-falloff pool mix (capped per spectrum), so warm
 * tiers read sunlit-golden and pink tiers magenta-washed, never khaki or
 * brown. Outer footprint is pinned by the diorama composition tests
 * (warehouse aisles 0.9–1.2 m, container aisle 0.6–0.8 m), so nothing may
 * extend past |z| = 2.95.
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
// mid-aluminum fixture hardware — no near-black voxels may ride a glow line
const alu = mixColor(PALETTE.metal, PALETTE.white, 0.25);
const aluMid = mixColor(alu, PALETTE.metalDark, 0.28);
const plasticGray = mixColor(PALETTE.charcoal, PALETTE.metal, 0.3);
// gold-sand tray plastic (round-4: warmer base so the pink spectrum reads
// rosy, and a lifted drain stripe that brightens with the band instead of
// sitting as a bare dark groove down the pan)
const trayTone = mixColor(T.trayWhite, PALETTE.sand, 0.4);
const trayDrain = mixColor(trayTone, PALETTE.gravelDark, 0.08);
const trayRim = mixColor(trayTone, PALETTE.gravelDark, 0.24);
// bright fixture hardware for the shelf's exposed top run — no dark boxes
// may ride above a glow line (round-4: "dark hardware boxes, amber underglow")
const aluHi = mixColor(PALETTE.metal, PALETTE.white, 0.45);

/** One grow spectrum: fixture glow tones + the value-lifting pool color. */
interface Spectrum {
  /** Saturated diffuser tone (amber / fuchsia) — the lamp's body of light. */
  diff: number;
  /** Near-white hot core line, hanging fully proud below the diffuser. */
  core: number;
  /** Bright pool tone mixed into foliage beneath the bar (lifts value). */
  pool: number;
  /**
   * Saturated pool for HARD surfaces (pans, decks, trim) — round-4: the pale
   * foliage pool's hue gap collapses under Lambert half-shadow (pink pans
   * rendered dusty mauve), so plastic and steel take a hotter tone that
   * still reads rosy/golden at 1x.
   */
  hard: number;
  /** Vivid leaf accent (red-lettuce magenta / golden-coral blush). */
  accent: number;
  /** Max pool share mixed into foliage — greens must stay saturated. */
  leafCap: number;
  /** How hard foliage is value-lifted toward the bright young-leaf tone. */
  leafLift: number;
  /** Floor on the foliage pool mix so every canopy carries a visible cast. */
  poolFloor: number;
  /** Pool share baked into the deck trim directly above a bar. */
  trimWash: number;
}

const SPECTRA: Record<'pink' | 'warm', Spectrum> = {
  warm: {
    diff: mixColor(PALETTE.flowerYellow, PALETTE.white, 0.25),
    core: mixColor(PALETTE.flowerYellow, PALETTE.white, 0.88),
    pool: mixColor(PALETTE.flowerYellow, PALETTE.white, 0.58),
    hard: mixColor(PALETTE.flowerYellow, PALETTE.white, 0.5),
    accent: mixColor(PALETTE.flowerOrange, PALETTE.white, 0.4),
    leafCap: 0.56,
    leafLift: 0.42,
    poolFloor: 0.12,
    trimWash: 0.55,
  },
  pink: {
    diff: mixColor(PALETTE.flowerPurple, PALETTE.flowerPink, 0.55),
    core: mixColor(PALETTE.flowerPink, PALETTE.white, 0.85),
    pool: mixColor(PALETTE.flowerPink, PALETTE.white, 0.6),
    hard: mixColor(PALETTE.flowerPink, PALETTE.white, 0.25),
    accent: mixColor(PALETTE.flowerPink, PALETTE.white, 0.3),
    leafCap: 0.6,
    leafLift: 0.52,
    poolFloor: 0.32,
    trimWash: 0.5,
  },
};

/** Clamp helper for pool-strength falloff. */
const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

/**
 * Distance-based glow-pool strength: bright directly under a bar, falling
 * off steeply so the lit band under each fixture reads at 1x, never fully
 * dark (ambient bounce).
 */
function poolStrength(z: number, barZs: number[]): number {
  let best = 99;
  for (const bz of barZs) best = Math.min(best, Math.abs(z - bz));
  return clamp01(1.05 - 0.55 * best);
}

/**
 * Emission profile ALONG a fixture run: full strength across the central
 * band, easing toward the end fades — the x term that lays a lit band on
 * the tray faces under each bar's x-extent (round-4: tray fronts were flat
 * because the wash was z-based only).
 */
function barXStrength(x: number, xA: number, xB: number): number {
  const mid = (xA + xB) / 2;
  const half = Math.max(1, (xB - xA) / 2);
  const u = Math.abs(x - mid) / half;
  if (u <= 0.55) return 1;
  if (u >= 1) return 0.32;
  return 1 - 0.68 * ((u - 0.55) / 0.45);
}

/**
 * Luminance dip at LED module joints (every 9th module on a 1.15 pitch) —
 * combined with per-tray rhythm this keeps tray wash bands from reading as
 * one metronomic slab. Loop is bounded by the module count of the run.
 */
function jointDip(x: number, xA: number, xB: number): number {
  const modules = Math.floor((xB - xA) / 1.15);
  let best = 99;
  for (let m = 0; m * 9 + 4 <= modules; m++)
    best = Math.min(best, Math.abs(x - (xA + (m * 9 + 4) * 1.15)));
  return 1 - 0.3 * Math.max(0, 1 - best / 1.15);
}

/**
 * Spectrum wash on foliage: LIFT the base green's value toward the bright
 * young-leaf tone (lift scales with proximity to a bar — mounds under a
 * fixture read as a lit golden/cream edge, far rows stay mid-green), then
 * mix the pool with distance falloff, floored + capped per spectrum so the
 * cast is visible while value never drops (no khaki, no brown).
 */
function leafTint(base: number, st: number, lift: number, spec: Spectrum): number {
  const lifted = mixColor(base, PALETTE.leafYoung, lift);
  let out = mixColor(lifted, spec.pool, Math.min(Math.max(0, st), spec.leafCap));
  if (lift > 0.62) out = mixColor(out, PALETTE.cream, (lift - 0.62) * 0.8);
  return out;
}

/**
 * One LED fixture run along X: mid-aluminum channel on top, then a glowing
 * diffuser and a white-hot core hanging each fully proud below the last
 * (diffuser ~half a voxel under the channel lip, core below the diffuser)
 * so from any above-horizon camera the bright pixels dominate the hardware.
 * Every module — joints included — carries a thin hot-gold top marker so
 * plan view reads a dotted bright line with no black squares. Joints are
 * slim aluminum sleeves over a dimmed diffuser segment; the run reads as
 * one continuous lamp. End fade is a whisper (no charcoal blocks at the
 * tips). End caps close the run; stems (added by the caller) tie it up.
 */
function ledBar(
  solid: Voxel[], lit: Voxel[],
  xA: number, xB: number, y: number, z: number,
  spec: Spectrum,
  opts: { channelS?: number; diffS?: number; rail?: boolean } = {},
): void {
  const channelS = opts.channelS ?? 0.38;
  const diffS = opts.diffS ?? 0.6;
  const mid = (xA + xB) / 2;
  const half = Math.max(1, (xB - xA) / 2);
  let i = 0;
  for (let x = xA; x <= xB; x += 1.15, i++) {
    solid.push({ x, y: y + 0.3, z, s: channelS, color: alu });
    if (i % 9 === 4) {
      // module joint: aluminum sleeve over a warm dimmed diffuser segment
      // (round-4: 0.45 charcoal read as mud — keep the joint amber)
      solid.push({ x, y: y + 0.3, z, s: channelS + 0.12, color: aluMid });
      lit.push({
        x, y: y - 0.28, z, s: diffS,
        color: mixColor(spec.diff, PALETTE.charcoal, 0.2),
      });
      continue;
    }
    const central = Math.abs(x - mid) < half * 0.55;
    const endFade = Math.abs(x - mid) > half * 0.82;
    lit.push({
      x, y: y - 0.28, z, s: diffS,
      color: endFade
        ? mixColor(spec.diff, PALETTE.charcoal, 0.1)
        : central ? mixColor(spec.diff, spec.core, 0.4) : spec.diff,
    });
    lit.push({
      x, y: y - 0.78, z, s: 0.38,
      color: endFade ? mixColor(spec.core, spec.diff, 0.2) : spec.core,
    });
  }
  // continuous hot-gold marker line riding the channel top — plan view must
  // read one unbroken bright line (round-3: 0.16 dots smeared into rings
  // around the gray channel face at showcase resolution; 0.34-wide voxels on
  // a 0.575 pitch still left gaps, so the line is 0.5 on a 0.475 pitch)
  for (let mx = xA; mx <= xB + 0.01; mx += 0.475)
    lit.push({ x: mx, y: y + 0.52, z, s: 0.5, color: mixColor(spec.core, spec.diff, 0.25) });
  solid.push({ x: xA - 0.4, y: y + 0.3, z, s: channelS + 0.05, color: alu });
  solid.push({ x: xB + 0.4, y: y + 0.3, z, s: channelS + 0.05, color: alu });
}

/**
 * One 1020-style seedling tray seated into the deck: gold-sand pan with a
 * lifted drain channel down the middle, low molded rim lip, and a dense
 * canopy of layered lettuce mounds (saturated greens with vivid accent
 * heads) tinted by the grow-spectrum pool above. The wash combines a z
 * falloff (bright at the tray edges under a bar) with an x-span band under
 * the fixture run plus joint dips and per-tray rhythm, so the front faces
 * read as lit columns — never one flat slab. `sow` trays are freshly
 * seeded: fine sprout speckle over the bare pan; `cluster` trays carry a
 * dense accent-mound cluster for rhythm.
 */
function addTray(
  solid: Voxel[], rand: () => number,
  tx: number, tz: number, deckY: number,
  spec: Spectrum, barZs: number[], barX: { a: number; b: number },
  mode: 'crop' | 'sow' | 'cluster',
  sizeScale = 1,
): void {
  // per-tray metronomy: plastic tone drift, staggered rim lip, column phase
  const drift = (rand() - 0.5) * 0.16;
  const driftTone = drift > 0 ? PALETTE.cream : PALETTE.gravelDark;
  const rimLipY = deckY + 1.45 + (rand() < 0.5 ? 0.1 : -0.06);
  const colPhase = rand() * Math.PI * 2;
  // pan base: outer rows + drain channel, kissing the deck top. Amplitude
  // 0.12 + st*1.0 so the band under the bar saturates the plastic visibly.
  for (let i = 0; i < 5; i++) {
    const bx = tx + (i - 2) * 1.04;
    const xSt = barXStrength(bx, barX.a, barX.b);
    const rhythm = Math.sin(colPhase + i * 1.9) * 0.07
      + (1 - jointDip(bx, barX.a, barX.b)) * 0.22;
    for (const [rz, tone] of [
      [tz - 0.88, trayTone], [tz, trayDrain], [tz + 0.88, trayTone],
    ] as Array<[number, number]>) {
      const st = clamp01(poolStrength(rz, barZs) * (0.35 + 0.65 * xSt));
      const wash = clamp01(
        (tone === trayDrain ? 0.1 + st * 0.95 : 0.12 + st * 1.0)
        + rhythm + (rand() - 0.5) * 0.06,
      );
      solid.push({
        x: bx, y: deckY + 1.0, z: rz, s: 0.95,
        color: mixColor(mixColor(tone, driftTone, Math.abs(drift)), spec.hard, wash),
      });
    }
  }
  // low molded rim lip around the pan — staggered per tray and per side
  for (const lz of [tz - 1.15, tz + 1.15])
    for (let i = 0; i < 5; i++)
      solid.push({
        x: tx + (i - 2) * 1.04, y: rimLipY + (lz < tz ? 0.05 : -0.03), z: lz, s: 0.5,
        color: mixColor(trayRim, spec.hard, 0.3 + (rand() - 0.5) * 0.14),
      });
  for (const lx of [tx - 2.35, tx + 2.35])
    for (const rz of [tz - 0.88, tz, tz + 0.88])
      solid.push({
        x: lx, y: rimLipY + (lx < tx ? 0.04 : -0.04), z: rz, s: 0.5,
        color: mixColor(trayRim, spec.hard, 0.3 + (rand() - 0.5) * 0.14),
      });
  if (mode === 'sow') {
    // freshly seeded: fine sprout speckle across the whole pan — a visible
    // pepper of bright dots at 1x, denser under the bar band, pool tinted a
    // touch weaker than the canopy so the tray glows coherently
    for (let i = 0; i < 26; i++) {
      if (rand() < 0.3) continue;
      const sz = tz + (rand() - 0.5) * 1.9;
      const st = Math.max(spec.poolFloor * 0.6, poolStrength(sz, barZs) * 0.7);
      solid.push({
        x: tx + (rand() - 0.5) * 4.2, y: deckY + 1.62, z: sz,
        s: rand() < 0.4 ? 0.22 : 0.32,
        color: mixColor(
          weighted([[PALETTE.leafYoung, 0.6], [PALETTE.sprout, 0.4]], rand()),
          spec.pool, st,
        ),
      });
    }
    return;
  }
  // lettuce mounds: a dense 5×3 carpet (center row masses over the drain
  // stripe edges, rare skips) — base greens stay saturated (no dark
  // mixing); mounds under a bar lift hard toward leafYoung/cream (a lit
  // edge on the canopy), far rows keep mid-green; accent heads (dense in
  // cluster trays) spark like a real salad mix under grow light.
  const greens = [
    [PALETTE.leaf, 0.42], [PALETTE.leafLight, 0.33], [PALETTE.leafYoung, 0.25],
  ] as Array<[number, number]>;
  const accentRate = mode === 'cluster' ? 0.45 : 0.15;
  // r5: four mound rows spanning the full tray width (spilling toward the
  // aisle edge) so the canopy reads as a wall of plants behind the glow
  // bars, not a garnish strip inboard of them
  for (let ix = 0; ix < 5; ix++)
    for (const mz of [tz - 0.82, tz - 0.28, tz + 0.28, tz + 0.82]) {
      if (rand() < (mode === 'cluster' ? 0.03 : 0.05)) continue;
      const mx = tx + (ix - 2) * 1.04 + (rand() - 0.5) * 0.16;
      const ps = poolStrength(mz, barZs);
      const xSt = barXStrength(mx, barX.a, barX.b);
      const lift = 0.28 + ps * 0.5;
      const st = Math.max(spec.poolFloor, ps * (0.35 + 0.65 * xSt) * (0.55 + rand() * 0.2));
      const accent = rand() < accentRate;
      solid.push({
        x: mx, y: deckY + 1.55, z: mz, s: 0.98 * sizeScale,
        color: accent
          ? mixColor(spec.accent, spec.pool, Math.min(0.55, st * 0.9))
          : leafTint(weighted(greens, rand()), st, lift, spec),
      });
      if (rand() < 0.85)
        solid.push({
          x: mx + (rand() - 0.5) * 0.24, y: deckY + 1.95, z: mz + (rand() - 0.5) * 0.24,
          s: 0.6,
          color: leafTint(weighted(greens, rand()), st * 1.1, lift * 1.05, spec),
        });
      if (rand() < (mode === 'cluster' ? 0.6 : 0.4))
        solid.push({
          x: mx + (rand() - 0.5) * 0.3, y: deckY + 2.3, z: mz + (rand() - 0.5) * 0.3,
          s: 0.44, color: leafTint(PALETTE.leafYoung, st * 1.18, lift * 1.1, spec),
        });
      if (mode === 'cluster' && rand() < 0.45)
        solid.push({
          x: mx + (rand() - 0.5) * 0.3, y: deckY + 2.62, z: mz + (rand() - 0.5) * 0.3,
          s: 0.34, color: mixColor(spec.accent, spec.pool, 0.4),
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
  // LED runs sit at each tier's OUTER edges (just inboard of the folded
  // trim), not recessed under the deck above — from any above-horizon
  // camera the bright strips line every shelf edge and the canyon reads as
  // stacked light, while the pool gradient runs bright edge → dim center.
  const barZs = [-2.1, 2.1];
  const barX = { a: x0 + 2.2, b: x0 + L - 2.2 };

  // uprights: ends plus even ~1.3 m bays; bolt collars at every deck, feet pads
  const bays = Math.max(1, Math.round((L - 1.8) / 13));
  const bayW = (L - 1.8) / bays;
  const postXs: number[] = [];
  for (let b = 0; b <= bays; b++) postXs.push(x0 + 0.9 + b * bayW);
  for (const px of postXs)
    for (const pz of [-2.3, 2.3]) {
      solid.push({ x: px, y: 0.3, z: pz, s: 0.95, color: steelDark });
      // uprights stay mid-steel with a stronger pool cast — the decks shadow
      // them hard, and a near-black post slice through every tier reads as a
      // charcoal mass beside the glow lines (round-4)
      for (let y = 0.85; y <= topY; y += 1.0)
        solid.push({
          x: px, y, z: pz, s: 0.85,
          color: mixColor(
            Math.round(y * 10) % 3 === 0 ? steelLight : steel,
            spec.hard, 0.18,
          ),
        });
    }
  for (let k = 0; k < nT; k++)
    for (const px of postXs)
      for (const pz of [-2.3, 2.3])
        solid.push({
          x: px, y: tierY(k), z: pz, s: 1.05,
          color: mixColor(steelLight, spec.hard, 0.16 + poolStrength(pz, barZs) * 0.15),
        });

  // back cross-bracing: stepped diagonals between bays, X on the middle bay.
  // Mid-steel, never charcoal — dark braces read as 2px black residue
  // through the deck/tray gaps from oblique cameras (round-4 defect).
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
            color: steel,
          });
        }
  }
  // end-frame diagonals on the aisle-facing plane — light steel, no
  // charcoal masses beside the glow lines
  for (const ex of [postXs[0], postXs[postXs.length - 1]])
    for (let t = 0; t <= 4; t++)
      solid.push({
        x: ex, y: 3.6 + t * 1.08, z: 2.3, s: 0.5,
        color: t % 2 === 0 ? steel : steelLight,
      });

  // per-tier construction: deck plate + edge trim, trays, LED fixtures
  for (let k = 0; k < nT; k++) {
    const y = tierY(k);
    // slatted wire deck with a strong spectrum sheen band near the bars —
    // the deck is the tier's largest surface, it must carry the glow too
    for (let x = x0 + 0.5; x <= x0 + L - 0.5; x += 1.6)
      for (const dz of [-1.95, -0.65, 0.65, 1.95])
        solid.push({
          x, y, z: dz, s: 1.5,
          color: mixColor(
            Math.round((x + dz) * 10) % 4 === 0 ? steelLight : steel,
            spec.hard, 0.12 + poolStrength(dz, barZs) * 0.5,
          ),
        });
    // folded edge trim: continuous light-catching tone washed by the LED
    // pool (the bar hangs directly below it), rare bright sheen flecks
    for (const rz of [-2.6, 2.6])
      for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.3)
        solid.push({
          x, y: y + 0.3, z: rz, s: 0.7,
          color: rand() < 0.06
            ? mixColor(PALETTE.white, spec.hard, 0.2)
            : mixColor(steelLight, spec.hard, spec.trimWash),
        });

    // trays: centered run, front row and back row. Rhythm: 1–2 freshly
    // seeded sow trays and one accent cluster per tier (deterministic
    // pattern, spread along the row and alternating front/back).
    const nTray = Math.max(1, Math.floor((L - 4) / 6.6));
    const run = (nTray - 1) * 6.6 + 5.2;
    // r7: per-tier 1-pan offset so the vertical tray rhythm is not aligned
    const txStart = x0 + (L - run) / 2 + 2.6 + (k % 2 === 0 ? 0 : 1.4);
    const frontZ = k % 2 === 0 ? 1.3 : -1.3;
    // r5: tier life-stage bias — the bottom tier skews mature/dense, the
    // top tier skews freshly seeded, so the rack reads as a lifecycle wall
    // instead of four identical stripes
    const tierBias = k / Math.max(1, nT - 1); // 0 bottom → 1 top
    for (let t = 0; t < nTray; t++)
      for (const tz of [-1.3, 1.3]) {
        const roll = (t + k * 2) % 5;
        const sow = tz === frontZ && (tierBias > 0.6 ? roll <= 1 : roll === 3);
        const cluster = tz === frontZ && !sow && (tierBias < 0.4 ? roll % 3 === 1 : roll === 4);
        const mode = sow ? 'sow' : cluster ? 'cluster' : 'crop';
        // r6: legible tier life-stage SIZE contrast — bottom tiers carry
        // taller/wider mature mounds, the top tier sparse small sprouts
        const sizeScale = 1.28 - tierBias * 0.45;
        addTray(solid, rand, txStart + t * 6.6, tz, y, spec, barZs, barX, mode, sizeScale);
      }

    // LED fixtures hung under the deck above (the top canopy bar is separate)
    const yB = y - 1.45;
    if (k > 0) {
      for (const bz of barZs) {
        ledBar(solid, lit, x0 + 2.2, x0 + L - 2.2, yB, bz, spec);
        for (const sx of [x0 + 4, x0 + L / 2, x0 + L - 4])
          solid.push({ x: sx, y: yB + 0.82, z: bz, s: 0.4, color: aluMid });
      }
    }
  }

  // canopy fixture above the top tier: bright rail channel + wide diffuser so
  // the crown reads as one line of light from oblique AND plan
  if (canopy) {
    const yC = topY + 0.9;
    for (const cx of [x0 + 2.5, x0 + L - 2.5])
      for (const cz of barZs) {
        for (let y = tierY(nT - 1) + 1.1; y <= topY + 0.55; y += 0.85)
          solid.push({ x: cx, y, z: cz, s: 0.45, color: aluMid });
        solid.push({ x: cx, y: topY + 0.72, z: cz, s: 0.35, color: aluMid });
      }
    ledBar(solid, lit, x0 + 2.2, x0 + L - 2.2, yC, 0, spec, {
      channelS: 0.42, diffS: 0.72, rail: true,
    });
    for (const ex of [postXs[0], postXs[postXs.length - 1]])
      for (let z = -2.3; z <= 2.3; z += 1.15)
        solid.push({ x: ex, y: topY + 0.25, z, s: 0.6, color: steel });
  }

  // drivers with power dots + cable drops at the -X end, shelf tags at +X
  for (let k = 0; k < nT; k++) {
    const y = tierY(k);
    solid.push({ x: x0 + 0.9, y: y + 1.7, z: 2.55, s: 0.45, color: plasticGray });
    lit.push({ x: x0 + 0.9, y: y + 1.7, z: 2.74, s: 0.18, color: T.ledGreen });
    solid.push({ x: x0 + 0.9, y: y + 2.45, z: 2.45, s: 0.28, color: PALETTE.metalDark });
    solid.push({ x: x0 + 0.9, y: y + 3.1, z: 2.45, s: 0.28, color: PALETTE.metalDark });
    const ex = x0 + L - 0.9;
    solid.push({ x: ex, y: y + 0.9, z: 2.55, s: 0.3, color: aluMid });
    solid.push({ x: ex, y: y + 0.9, z: 2.72, s: 0.45, color: mixColor(trayTone, spec.hard, 0.22) });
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
  tx: number, tz: number, deckY: number, spec: Spectrum,
  barX: { a: number; b: number },
): void {
  // per-tray metronomy, matching the big 1020 trays
  const drift = (rand() - 0.5) * 0.14;
  const driftTone = drift > 0 ? PALETTE.cream : PALETTE.gravelDark;
  const rimLipY = deckY + 1.08 + (rand() < 0.5 ? 0.06 : -0.04);
  const colPhase = rand() * Math.PI * 2;
  // gold-sand pan carrying the warm pool — bright band under the bar with
  // the same x-span + rhythm shaping as the rack rows
  for (let i = 0; i < 4; i++) {
    const bx = tx + (i - 1.5) * 1.0;
    const xSt = barXStrength(bx, barX.a, barX.b);
    const rhythm = Math.sin(colPhase + i * 1.9) * 0.06
      + (1 - jointDip(bx, barX.a, barX.b)) * 0.18;
    for (const [rz, tone] of [
      [tz - 0.6, trayTone], [tz, trayDrain], [tz + 0.6, trayTone],
    ] as Array<[number, number]>) {
      const st = clamp01(poolStrength(rz, [0]) * (0.35 + 0.65 * xSt));
      const wash = clamp01(
        (tone === trayDrain ? 0.1 + st * 0.95 : 0.12 + st * 1.0)
        + rhythm + (rand() - 0.5) * 0.06,
      );
      solid.push({
        x: bx, y: deckY + 0.85, z: rz, s: 0.7,
        color: mixColor(mixColor(tone, driftTone, Math.abs(drift)), spec.hard, wash),
      });
    }
  }
  // low flattened rim lip, tucked under the canopy line
  for (const lz of [tz - 0.95, tz + 0.95])
    for (let i = 0; i < 4; i++)
      solid.push({
        x: tx + (i - 1.5) * 1.0, y: rimLipY + (lz < tz ? 0.04 : -0.03), z: lz, s: 0.3,
        color: mixColor(trayRim, spec.hard, 0.3 + (rand() - 0.5) * 0.12),
      });
  for (const lx of [tx - 1.85, tx + 1.85])
    for (const rz of [tz - 0.6, tz, tz + 0.6])
      solid.push({
        x: lx, y: rimLipY + (lx < tx ? 0.03 : -0.03), z: rz, s: 0.3,
        color: mixColor(trayRim, spec.hard, 0.3 + (rand() - 0.5) * 0.12),
      });

  // full green canopy: dense 4×2 mounds layered well above the rim. Round-4:
  // the shelf canopy was olive-washed (base lift + pool floor ambered every
  // leaf) — lift and floor are lowered here so greens stay saturated, and
  // the gold kiss lands only in the band directly under the cores.
  const greens = [
    [PALETTE.leaf, 0.4], [PALETTE.leafLight, 0.34], [PALETTE.leafYoung, 0.26],
  ] as Array<[number, number]>;
  for (let ix = 0; ix < 4; ix++)
    for (const mz of [tz - 0.42, tz + 0.42]) {
      if (rand() < 0.04) continue;
      const mx = tx + (ix - 1.5) * 1.0 + (rand() - 0.5) * 0.16;
      const ps = poolStrength(mz, [0]);
      const xSt = barXStrength(mx, barX.a, barX.b);
      const lift = 0.18 + ps * 0.5;
      const st = Math.max(0.06, ps * (0.35 + 0.65 * xSt) * (0.6 + rand() * 0.2));
      solid.push({
        x: mx, y: deckY + 1.32, z: mz, s: 0.84,
        color: leafTint(weighted(greens, rand()), st, lift, spec),
      });
      if (rand() < 0.85)
        solid.push({
          x: mx + (rand() - 0.5) * 0.2, y: deckY + 1.68, z: mz + (rand() - 0.5) * 0.2,
          s: 0.54, color: leafTint(weighted(greens, rand()), st * 1.1, lift * 1.05, spec),
        });
      if (rand() < 0.4)
        solid.push({
          x: mx + (rand() - 0.5) * 0.24, y: deckY + 1.98, z: mz + (rand() - 0.5) * 0.24,
          s: 0.38, color: leafTint(PALETTE.leafYoung, st * 1.15, lift * 1.1, spec),
        });
    }
}

export function makeWireShelf(): THREE.Object3D {
  const rand = rng(6901);
  const solid: Voxel[] = [];
  const dome: Voxel[] = [];
  const lit: Voxel[] = [];
  const warm = SPECTRA.warm;
  const W = 5;
  const D = 4;
  const H = 18;
  const chromeA = mixColor(PALETTE.metal, PALETTE.white, 0.5);
  const chromeB = mixColor(PALETTE.metal, PALETTE.white, 0.62);
  const wireTone = mixColor(PALETTE.metal, PALETTE.white, 0.42);
  const castor = mixColor(PALETTE.charcoal, PALETTE.metalDark, 0.55);

  // castor legs: dark-gray wheel + brake tab under each chrome post
  const postXs = [-W / 2 + 0.45, W / 2 - 0.45];
  const postZs = [-D / 2 + 0.45, D / 2 - 0.45];
  for (const [px, pz] of [
    [postXs[0], postZs[0]], [postXs[1], postZs[0]],
    [postXs[0], postZs[1]], [postXs[1], postZs[1]],
  ] as Array<[number, number]>) {
    solid.push({ x: px, y: 0.4, z: pz, s: 0.7, color: castor });
    solid.push({
      x: px + 0.4, y: 0.55, z: pz, s: 0.3,
      color: mixColor(PALETTE.metalDark, PALETTE.charcoal, 0.3),
    });
    solid.push({ x: px, y: 0.85, z: pz, s: 0.5, color: steel });
    let i = 0;
    for (let y = 1.25; y <= H; y += 0.5, i++)
      solid.push({ x: px, y, z: pz, s: 0.5, color: i % 5 === 2 ? chromeB : chromeA });
  }

  // wire decks: longitudinal wires + cross wires, slim chrome with air gaps,
  // a warm sheen where the bar shines down the deck center
  const shelfYs = [4.5, 10, 15.5];
  for (const y of shelfYs) {
    for (const wz of [-1.35, -0.45, 0.45, 1.35])
      for (let x = -2.05; x <= 2.05; x += 0.82)
        solid.push({
          x, y, z: wz, s: 0.75,
          color: mixColor(
            Math.round((x + wz) * 10) % 3 === 0 ? chromeB : wireTone,
            warm.hard, 0.1 + poolStrength(wz, [0]) * 0.2,
          ),
        });
    for (const wx of [-1.0, 0, 1.0])
      for (let z = -1.4; z <= 1.4; z += 0.7)
        solid.push({
          x: wx, y, z, s: 0.55,
          color: mixColor(wireTone, warm.hard, 0.1 + poolStrength(z, [0]) * 0.22),
        });
    // shelf sleeves where the wire meets the post — steel, kept slim so the
    // LED runs stay the highest-contrast element on the frame
    for (const px of postXs)
      for (const pz of postZs)
        solid.push({ x: px, y: y + 0.35, z: pz, s: 0.45, color: steel });

    for (const tz of [-0.9, 0.9]) addShelfTray(solid, rand, 0, tz, y, warm, { a: -1.9, b: 1.9 });
  }

  // LED shop bars: hung under the upper shelves + one on top standoffs.
  // Round-4: the raised top run sat above the camera horizon and its alu
  // channel rendered as large dark boxes occluding the diffusers — the run
  // is now a glow sandwich: slim bright-aluminum channel between a lit
  // underside plate and a continuous lit cap, with a wide diffuser + fat
  // core hanging fully proud below. The brightest pixels win from any
  // camera; joints are warm amber, never charcoal.
  const ledRun = (y: number, top = false): void => {
    const chS = top ? 0.26 : 0.3;
    const diffS = top ? 0.7 : 0.66;
    let i = 0;
    for (let x = -1.9; x <= 1.9; x += 0.85, i++) {
      solid.push({ x, y: y + 0.3, z: 0, s: chS, color: aluHi });
      if (i % 7 === 3) {
        // module joint: aluminum sleeve over a warm dimmed diffuser segment
        solid.push({ x, y: y + 0.3, z: 0, s: chS + 0.1, color: aluMid });
        lit.push({
          x, y: y - 0.26, z: 0, s: diffS,
          color: mixColor(warm.diff, PALETTE.charcoal, 0.2),
        });
        continue;
      }
      const central = Math.abs(x) < 0.9;
      lit.push({
        x, y: y - 0.26, z: 0, s: diffS,
        color: central ? mixColor(warm.diff, warm.core, 0.4) : warm.diff,
      });
      lit.push({ x, y: y - 0.74, z: 0, s: top ? 0.42 : 0.4, color: warm.core });
    }
    // lit underside + cap lines bridging every module (joints included):
    // broad bright surfaces so no dark hardware face survives at 1x, and the
    // plan view reads one continuous bar (0.5 wide on a 0.475 pitch)
    for (let mx = -1.95; mx <= 1.95; mx += 0.475) {
      lit.push({ x: mx, y: y + 0.08, z: 0, s: 0.5, color: mixColor(warm.diff, warm.core, 0.3) });
      lit.push({ x: mx, y: y + 0.48, z: 0, s: 0.5, color: warm.core });
    }
    solid.push({ x: -2.15, y: y + 0.3, z: 0, s: chS + 0.05, color: aluHi });
    solid.push({ x: 2.15, y: y + 0.3, z: 0, s: chS + 0.05, color: aluHi });
  };
  ledRun(10 - 1.35);
  ledRun(15.5 - 1.35);
  // top bar raised clear ABOVE the tallest top-shelf mound (canopy tops
  // reach y≈17.5; core bottom sits at 17.9) — fixture and foliage occupy
  // separate bands, nothing weaves through the greens
  for (const px of postXs)
    for (let y = 16.1; y <= 18.7; y += 0.52)
      solid.push({ x: px, y, z: 0, s: 0.3, color: aluMid });
  ledRun(18.6, true);

  // humidity dome over the front tray of the lowest tier: a bright fogged
  // lattice — slim panes on one crisp pitch (paneMesh renders ONE flat tint,
  // so the glass goes in `dome` and every trim/read element goes in `solid`
  // where per-voxel color survives): bright rim ring at the base, crown
  // highlight on top, pale seedlings readable through the fog, mid-gray
  // condensation flecks kept inside the pane shell.
  const dz = 0.9;
  const domeTint = mixColor(PALETTE.glass, PALETTE.white, 0.35);
  const domeTrim = mixColor(PALETTE.glass, PALETTE.white, 0.55);
  const domeRing = (y: number, hw: number, hd: number): void => {
    for (let x = -hw; x <= hw + 0.01; x += 0.5)
      for (const z of [-hd, hd]) dome.push({ x, y, z, s: 0.3, color: domeTint });
    for (const x of [-hw, hw])
      for (let z = -hd + 0.5; z <= hd - 0.5 + 0.01; z += 0.5)
        dome.push({ x, y, z, s: 0.3, color: domeTint });
  };
  domeRing(6.6, 1.55, 0.78);
  domeRing(7.02, 1.28, 0.64);
  domeRing(7.42, 0.94, 0.47);
  domeRing(7.78, 0.55, 0.27);
  dome.push({ x: 0, y: 8.02, z: dz, s: 0.34, color: domeTint });
  // bright rim ring at the base + crown highlight — solid, crisp, catching
  // the rack's own warm light
  for (let x = -1.62; x <= 1.62 + 0.01; x += 0.54)
    for (const z of [dz - 0.84, dz + 0.84])
      solid.push({ x, y: 6.45, z, s: 0.42, color: domeTrim });
  for (const x of [-1.62, 1.62])
    for (let z = dz - 0.84 + 0.54; z <= dz + 0.84 - 0.54 + 0.01; z += 0.54)
      solid.push({ x, y: 6.45, z, s: 0.42, color: domeTrim });
  solid.push({ x: 0, y: 8.26, z: dz, s: 0.34, color: domeTrim });
  solid.push({ x: 0, y: 8.5, z: dz, s: 0.22, color: mixColor(PALETTE.white, domeTrim, 0.4) });
  // pale seedlings under the fog (light greens — never dark masses)
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    solid.push({
      x: Math.cos(ang) * 0.85, y: 6.88 + (i % 3) * 0.2, z: dz + Math.sin(ang) * 0.45,
      s: 0.34,
      color: mixColor(PALETTE.sprout, PALETTE.leafYoung, i % 2 === 0 ? 0.25 : 0.55),
    });
  }
  // condensation flecks clinging under the dome crown — clamped to soft
  // mid-gray so none reads as a detached dark speck through the glass
  for (let i = 0; i < 7; i++)
    solid.push({
      x: (rand() - 0.5) * 1.7, y: 7.0 + rand() * 0.55, z: dz + (rand() - 0.5) * 0.85,
      s: 0.2, color: mixColor(PALETTE.glassDim, PALETTE.white, 0.4),
    });

  // timer power strip clipped to the -X front post + cord hugging the post
  // plane (thin, mid-dark — nothing black interrupts a glow line)
  solid.push({ x: -2.45, y: 12.6, z: postZs[0], s: 0.5, color: plasticGray });
  solid.push({ x: -2.72, y: 12.45, z: postZs[0] - 0.18, s: 0.2, color: T.screenGlow });
  solid.push({ x: -2.72, y: 12.75, z: postZs[0] + 0.18, s: 0.2, color: T.screenGlow });
  lit.push({ x: -2.72, y: 12.6, z: postZs[0], s: 0.14, color: T.ledGreen });
  let ci = 0;
  for (let y = 12.2; y >= 0.9; y -= 0.32, ci++)
    solid.push({
      x: -2.38 + (ci % 4 === 2 ? 0.05 : 0), y, z: postZs[0], s: 0.2,
      color: plasticGray,
    });
  // grounded plug at the cord foot, flush with the post line
  solid.push({ x: -2.38, y: 0.35, z: postZs[0], s: 0.45, color: mixColor(PALETTE.wool, PALETTE.cream, 0.4) });
  solid.push({ x: -2.62, y: 0.35, z: postZs[0] + 0.05, s: 0.16, color: steelLight });
  solid.push({ x: -2.62, y: 0.35, z: postZs[0] + 0.3, s: 0.16, color: steelLight });

  return group([solidMesh(solid), paneMesh(dome, 0.45, mixColor(PALETTE.glass, PALETTE.white, 0.35)), glowMesh(lit)]);
}
