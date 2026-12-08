/**
 * Growing-surface equipment — cedar bench, ebb-and-flood table, NFT channel
 * bench, DWC raft pond. Sized from quality/RESEARCH-CEA-ENVIRONMENTS.md
 * Part B. Every maker returns a fresh THREE.Object3D centered at the origin
 * in XZ with the ground plane at y = 0 (1 voxel = 10 cm), built from seeded
 * rng + PALETTE-derived tones + merged voxel geometry. No lights, no caches,
 * no InstancedMesh; glow reads via unlit basic-material vertex colors.
 * (Split from the former monolithic interior.ts — see interior/index.ts.)
 *
 * Craft notes (round 3): the showcase camera sits in the +x/+z quadrant at a
 * 28° elevation, so every piece stages its working story — dressing, lamp,
 * plumbing, indicator LEDs — on that side where the hero oblique can see it.
 * Pipe runs keep pitch ≤ half their cube size so plumbing reads as solid
 * tube, not beads; board and slat runs stay continuous along their length
 * with honest gaps only between runs; water tone is a smooth radial ramp
 * with glints scattered along one light direction; every pipe terminus
 * lands on hardware (floor elbows, drum lids, pump inlets).
 */
import * as THREE from 'three';
import { PALETTE, Voxel, mixColor, rng } from '@/creative/voxel';
import { C, weighted } from '../../structures/shared';
import { T, cylShell, disc, glowMesh, solidMesh } from '../kit';

// --- local tones (module-load mixes are deterministic; kit.ts stays frozen) ---

/** Weathered cedar family — board runs vary, rare grey veteran boards. */
const cedarFresh = PALETTE.plankLight;
const cedarMid = PALETTE.plank;
const cedarField = C.plankWeathered;
const cedarDeep = PALETTE.woodDark;
const cedarGrey = mixColor(C.plankWeathered, PALETTE.gravelDark, 0.4);

/** Galvanised frame steel for legwork (cooler counterpoint to the cedar). */
const frameSteel = mixColor(PALETTE.metal, PALETTE.metalDark, 0.28);
/** Darker brace steel — visibly a different member from the legs. */
const braceSteel = mixColor(PALETTE.metalDark, PALETTE.black, 0.22);

/** Wet waterline band — where water wicks up a wall or a floating board. */
const wetBand = mixColor(T.waterEdge, PALETTE.water, 0.5);

/** Bright specular glint for water sheen (a vertex tint, never a light). */
const waterGlint = mixColor(PALETTE.waterLight, PALETTE.white, 0.55);

/** Terracotta pot family for bench dressing (module-load mix, deterministic). */
const potBody = PALETTE.terracotta;
const potRim = mixColor(PALETTE.terracotta, PALETTE.clay, 0.45);
const potSoil = mixColor(PALETTE.soilDark, PALETTE.soil, 0.3);

/** Warm-white foam glint for the DWC light story (unlit vertex tint). */
const warmGlint = mixColor(T.glowWarm, PALETTE.white, 0.25);

/** r9c: SATURATED gold pool tones — hue carries the lamplight read where
 *  luminance cannot (the cream-washed pool tiles read as a dropped cloth;
 *  gold against cedar reads as light, the coldframe sun-catch pattern). */
const poolHot = mixColor(PALETTE.flowerYellow, PALETTE.white, 0.25);
const poolMid = mixColor(PALETTE.flowerYellow, PALETTE.flowerOrange, 0.3);
const poolEdge = mixColor(PALETTE.flowerOrange, PALETTE.charcoal, 0.35);

/** HDPE liner tones — structured band system for the DWC pond walls. */
const linerBase = mixColor(PALETTE.black, PALETTE.charcoal, 0.3);
const linerField = mixColor(PALETTE.charcoal, PALETTE.gravelDark, 0.4); // r5: two more steps off black — the wall must stop eating the frame's contrast budget
const linerFade = mixColor(PALETTE.charcoal, PALETTE.stoneLight, 0.4);
const linerLip = mixColor(PALETTE.charcoal, PALETTE.stoneLight, 0.42);
const linerRib = mixColor(PALETTE.charcoal, PALETTE.stoneLight, 0.24);
const linerRecess = mixColor(PALETTE.black, PALETTE.charcoal, 0.28);

/** Ebb-and-flood water ramp stops — deep centre → rim, smooth and spatial.
 *  W2: desaturated ~30% toward a neutral gray-green — the saturated azure
 *  popped harder than any light source in the rooms it furnished
 *  (W2-CRIT-R1/R2/R3, three-round ask). */
const fwDeep = mixColor(mixColor(PALETTE.waterDeep, PALETTE.black, 0.3), PALETTE.gravel, 0.3);
const fwMid = mixColor(mixColor(PALETTE.waterDeep, PALETTE.water, 0.45), PALETTE.gravel, 0.3);
const fwEdge = mixColor(PALETTE.water, PALETTE.gravel, 0.3);
const fwRim = mixColor(mixColor(PALETTE.water, T.waterEdge, 0.6), PALETTE.gravel, 0.3);

/** Continuous multi-stop colour ramp (smoothstep between stops). */
function rampColor(t: number, stops: Array<[number, number]>): number {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const u = (t - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      const s = u * u * (3 - 2 * u);
      return mixColor(stops[i - 1][1], stops[i][1], s);
    }
  }
  return stops[stops.length - 1][1];
}

// ---------------------------------------------------------------------------
// Cedar/aluminum growing bench — 0.7 m deep top at 0.9 m (#31). Posts carry
// aprons under proud caps (joinery reads as separate members), a lower shelf
// of real board runs rests on galvanised cross bearers, and the camera-side
// corner is dressed as a working potting station: seed tray, 2-voxel pots,
// soil spill across the plank gaps, a trowel, and a clamp task lamp casting
// a warm unlit pool over the working edge of the deck.
// ---------------------------------------------------------------------------

export function makeBench({ wM = 1.8 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6101);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const L = Math.max(12, Math.round(wM * 10));
  const D = 7; // 0.7 m working depth
  const x0 = -L / 2;
  const xEnd = x0 + L;

  const slatTone = (): number =>
    weighted(
      [
        [cedarField, 0.4],
        [cedarMid, 0.26],
        [cedarFresh, 0.12],
        [cedarDeep, 0.14],
        [cedarGrey, 0.08],
      ],
      rand(),
    );

  // task-lamp anchor + working-zone anchor (dressing clusters here, on the
  // +x/+z corner the showcase camera looks at)
  const lampX = xEnd - 4.0;
  const lampZ = 2.2;
  const workX0 = xEnd - 9.5;

  // post runs: corners always, a mid pair once the span passes 2.4 m
  const legXs = L >= 26 ? [x0 + 1.6, 0, xEnd - 1.6] : [x0 + 1.6, xEnd - 1.6];
  const legZs = [-(D / 2 - 1.3), D / 2 - 1.3];
  for (const lx of legXs)
    for (const lz of legZs) {
      solid.push({ x: lx, y: 0.55, z: lz, s: 1.3, color: mixColor(cedarDeep, PALETTE.black, 0.3) }); // foot pad
      solid.push({ x: lx, y: 1.25, z: lz, s: 1.35, color: mixColor(cedarDeep, PALETTE.black, 0.18) }); // collar
      for (let y = 2.2; y <= 7.2; y += 1.05)
        solid.push({
          x: lx, y, z: lz, s: 1.1,
          color: weighted([[cedarMid, 0.5], [cedarField, 0.3], [cedarDeep, 0.2]], rand()),
        });
      // proud cap block on each post — the joinery reads: leg, cap, apron
      solid.push({ x: lx, y: 7.65, z: lz, s: 1.25, color: mixColor(cedarMid, cedarField, 0.3) });
    }

  // aprons tenoned under the caps, carrying the slats (no air gap on top)
  for (const lz of legZs)
    for (let x = legXs[0]; x <= legXs[legXs.length - 1]; x += 1.25)
      solid.push({ x, y: 7.0, z: lz, s: 1.05, color: rand() < 0.22 ? cedarDeep : cedarField });
  for (const lx of legXs)
    for (let z = -2.2; z <= 2.2; z += 1.0)
      solid.push({ x: lx, y: 7.0, z, s: 1.0, color: cedarField });

  // knee braces: thinner, clearly below the apron line — separate silhouette
  for (const lx of [legXs[0], legXs[legXs.length - 1]])
    for (const lz of legZs) {
      const dir = lx < 0 ? 1 : -1;
      solid.push({ x: lx + dir * 0.7, y: 6.0, z: lz, s: 0.85, color: cedarDeep });
      solid.push({ x: lx + dir * 1.35, y: 5.45, z: lz, s: 0.85, color: cedarDeep });
    }

  // lower storage shelf: galvanised cross bearers first, then CONTINUOUS
  // board runs resting on them (pitch ≤ cube size along x, honest gaps only
  // between runs in z) — a real storage plane, not scattered blocks
  for (const lx of legXs)
    for (let z = -2; z <= 2; z += 1.0)
      solid.push({ x: lx, y: 2.1, z, s: 1.0, color: frameSteel });
  for (let z = -(D / 2 - 0.6); z <= D / 2 - 0.6; z += 1.45) {
    const runTone = weighted([[cedarDeep, 0.5], [cedarField, 0.3], [cedarGrey, 0.2]], rand());
    for (let x = x0 + 0.7; x <= xEnd - 0.7; x += 1.2)
      solid.push({ x, y: 2.75, z, s: 1.3, color: rand() < 0.08 ? cedarGrey : runTone });
  }

  // slat top: five board runs, each CONTINUOUS along x (pitch < cube size),
  // with honest 2 cm drainage gaps only between runs in z. The working zone
  // carries a sun-worn wear band and the lamp end pools warm unlit tint.
  for (let z = -(D / 2 - 0.6); z <= D / 2 - 0.6; z += 1.45) {
    const rowTone = slatTone();
    for (let x = x0 + 0.3; x <= xEnd - 0.3; x += 1.2) {
      let c = rowTone;
      const r = rand();
      if (r < 0.05) c = mixColor(rowTone, PALETTE.black, 0.22); // knot / weather pit
      else if (r > 0.95) c = mixColor(rowTone, PALETTE.cream, 0.14); // sun-bleached fleck
      if (x > workX0 && (z === 0 || z === 1.45) && r > 0.72 && r <= 0.95)
        c = mixColor(c, PALETTE.cream, 0.1); // wear band along the working edge
      const dx = x - lampX;
      const dz = z - lampZ;
      // warm pool under the lamp — r9c: the solid slats carry only a HUE
      // warmth; the value story belongs to the gold glow tiles above them
      // (a value-lifted cream tint on cedar read as a dropped cloth)
      const lampD2 = dx * dx + dz * dz;
      if (lampD2 < 10.5) c = mixColor(c, T.glowWarm, lampD2 < 2.6 ? 0.42 : 0.28);
      solid.push({ x, y: 8, z, s: 1.3, color: c });
    }
  }

  // end head boards cap the slat ends proud — the seat line for crops.
  // r9: a CONTINUOUS rail — the old s1.0 cubes at 1.45 pitch left gaps, so
  // the dark caps read as loose items dropped on the deck (CRIT-R8 left-item)
  for (const hx of [x0 + 0.35, xEnd - 0.35])
    for (let z = -(D / 2 - 0.6); z <= D / 2 - 0.6; z += 1.45)
      solid.push({ x: hx, y: 8.4, z, s: 1.5, color: mixColor(cedarDeep, PALETTE.black, 0.06) });

  // clamp task lamp on the +x end cap. Whole lamp stays under the crop-seat
  // reference (the registry test bounds the bench bbox and seats crops
  // against its top). r9 rebuild after CRIT-R8 (right-lamp / underplate):
  // the old arm had a 0.8-voxel GAP between elbow and neck so the head
  // floated, the sub-voxel glow band read as a speck, and the r8 underplate
  // read as a floating paper scrap. Now: a clamp jaw gripping the +z apron,
  // ONE continuous bent arm (pitch < cube size), a stepped shade (cap +
  // wider rim), and the light story carried by an ATTACHED lit diffuser
  // plate projecting forward of the rim on the camera side plus the
  // value-lifted warm pool it paints on the deck.
  solid.push({ x: xEnd - 1.5, y: 7.75, z: lampZ, s: 0.7, color: PALETTE.metalDark }); // clamp jaw on the apron
  for (let py = 8.15; py <= 8.85; py += 0.35)
    solid.push({ x: xEnd - 1.5, y: py, z: lampZ, s: 0.62, color: PALETTE.metalDark }); // post
  for (let ax = xEnd - 1.5; ax >= lampX + 0.4; ax -= 0.5)
    solid.push({ x: ax, y: 8.85, z: lampZ, s: 0.62, color: PALETTE.metalDark }); // continuous arm
  // shade tops at 9.37 voxels — under the 9.4 crop-seat pin
  solid.push({ x: lampX, y: 8.85, z: lampZ, s: 1.05, color: PALETTE.charcoal }); // shade cap
  solid.push({ x: lampX, y: 8.6, z: lampZ, s: 1.35, color: mixColor(PALETTE.charcoal, PALETTE.black, 0.25) }); // shade rim
  // lit shade mouth: glow cubes project FORWARD of the rim face on the
  // camera side, riding between deck top and shade top — reads as the hot
  // front opening of the reflector (the r8 under-plate and the first r9
  // plate both sat too low and buried inside the rim/deck volumes)
  for (let lx = lampX + 0.85; lx <= lampX + 1.45; lx += 0.5)
    glow.push({ x: lx, y: 8.9, z: lampZ, s: 0.7, color: poolHot });
  glow.push({ x: lampX + 1.05, y: 8.9, z: lampZ - 0.5, s: 0.6, color: poolMid });
  glow.push({ x: lampX + 1.05, y: 8.9, z: lampZ + 0.5, s: 0.6, color: poolMid });
  // r9: the pool is GLOW lying ON the deck — unlit tiles riding the slat
  // tops in a radial falloff, SATURATED gold (hue, not value — the washed-
  // cream first pass read as a dropped cloth). Tiles dip into the deck
  // volume so props standing in the pool punch through it.
  for (const [gx, gz] of [
    [-1.8, 0], [-0.9, -0.9], [-0.9, 0], [-0.9, 0.9],
    [0, -0.9], [0, 0], [0, 0.9],
    [0.9, -0.9], [0.9, 0], [0.9, 0.9],
    [1.8, 0],
  ] as Array<[number, number]>) {
    const d2 = gx * gx + gz * gz;
    glow.push({
      x: lampX + gx, y: 8.62, z: lampZ + gz, s: 0.85,
      color: d2 <= 0.5 ? poolHot : d2 <= 1.7 ? poolMid : poolEdge,
    });
  }

  // --- working dressing, clustered at the camera corner ---
  // seed tray: 3×2 soil cells with fresh sprouts
  for (let tx = xEnd - 8.9; tx <= xEnd - 6.7; tx += 1.1)
    for (const tz of [0.6, 1.7]) {
      solid.push({ x: tx, y: 8.55, z: tz, s: 0.78, color: mixColor(T.pipeBlack, PALETTE.charcoal, 0.25) });
      solid.push({ x: tx, y: 8.74, z: tz, s: 0.48, color: rand() < 0.3 ? potSoil : mixColor(potSoil, PALETTE.black, 0.2) });
      if (rand() < 0.8)
        solid.push({ x: tx, y: 8.92, z: tz, s: 0.24, color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.sprout });
    }
  // two 2-voxel pots — body + proud rim + dark soil; one carries a seedling
  for (const [px, pz, planted] of [
    [xEnd - 4.7, 0.6, true],
    [xEnd - 6.0, 1.9, false],
  ] as Array<[number, number, boolean]>) {
    solid.push({ x: px, y: 8.5, z: pz, s: 0.85, color: potBody });
    solid.push({ x: px, y: 8.72, z: pz, s: 1.0, color: potRim });
    solid.push({ x: px, y: 8.86, z: pz, s: 0.55, color: planted ? potSoil : mixColor(potSoil, PALETTE.black, 0.25) });
    if (planted) solid.push({ x: px, y: 9.02, z: pz, s: 0.3, color: PALETTE.leafYoung });
  }
  // soil spill: a crumb pool spreading across two plank drainage gaps
  for (const [sx, sz, ss] of [
    [xEnd - 6.3, 0.35, 0.42],
    [xEnd - 5.7, 0.8, 0.34],
    [xEnd - 5.2, 1.15, 0.5],
    [xEnd - 6.0, 1.5, 0.3],
    [xEnd - 4.9, 1.95, 0.44],
    [xEnd - 5.6, 2.25, 0.32],
    [xEnd - 4.5, 0.6, 0.3],
  ] as Array<[number, number, number]>) {
    solid.push({ x: sx, y: 8.62, z: sz, s: ss, color: rand() < 0.4 ? PALETTE.soilDark : potSoil });
  }
  // hand trowel lying on the deck: 2-voxel blade + handle
  solid.push({ x: xEnd - 6.6, y: 8.85, z: 2.25, s: 0.5, color: PALETTE.metal });
  solid.push({ x: xEnd - 7.25, y: 8.85, z: 2.25, s: 0.5, color: PALETTE.woodDark });

  // under-story storage (r7): tray stack, spare pot runs and a hose coil —
  // the lower shelf is half the visible silhouette and reads as a dead zone
  for (const [bx2, bz2] of [[x0 + 4.5, -1.45], [x0 + 4.5, 1.45], [x0 + 6.0, 0]] as Array<[number, number]>) {
    solid.push({ x: bx2, y: 3.35, z: bz2, s: 0.7, color: potBody });
    solid.push({ x: bx2, y: 3.6, z: bz2, s: 0.55, color: potRim });
  }
  solid.push({ x: x0 + 4.5, y: 4.05, z: -1.45, s: 0.6, color: potBody });
  for (let sx2 = x0 + 8.5; sx2 <= x0 + 10.7; sx2 += 1.1)
    solid.push({ x: sx2, y: 3.5, z: 0.8, s: 0.85, color: mixColor(T.pipeBlack, PALETTE.charcoal, 0.3) }); // tray stack
  solid.push({ x: x0 + 9.6, y: 3.95, z: 0.8, s: 0.5, color: mixColor(T.pipeBlack, PALETTE.charcoal, 0.15) });
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    solid.push({ x: x0 + 12.2 + Math.cos(ang) * 0.85, y: 3.45, z: -0.9 + Math.sin(ang) * 0.85, s: 0.58, color: mixColor(PALETTE.charcoal, PALETTE.black, 0.2) });
  } // hose coil (r9: dark rubber, overlapping segments — the terracotta ring read as a dropped pot rim)
  solid.push({ x: x0 + 4.5, y: 4.3, z: -1.45, s: 0.5, color: potRim });
  // twine ball tucked against the tray-stack end (CRIT-R9: a lone pale cube
  // under the lamp's left edge read as a stray lump on the shelf)
  solid.push({ x: x0 + 11.6, y: 3.5, z: 1.1, s: 0.45, color: PALETTE.straw });
  solid.push({ x: x0 + 11.15, y: 3.35, z: 1.3, s: 0.3, color: mixColor(PALETTE.straw, PALETTE.black, 0.25) });

  return glow.length ? group2(solid, glow) : solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Ebb-and-flood table — 2.5 × 1.3 m watertight tray seated INTO a galvanised
// frame (#17). Water fills as ONE continuous sheet with a smooth radial
// depth ramp; the over-rim fitting drops down the CAMERA side to a floor
// elbow that runs visibly into a pump proud of the leg line; the old
// detached slab chain is now a continuous cross-brace tenoned into both
// legs; net pots and a seedling tray sit in the flood.
// ---------------------------------------------------------------------------

export function makeFloodTable({ wM = 2.5 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6201);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const L = Math.max(14, Math.round(wM * 10));
  const D = Math.max(6, Math.min(13, Math.round(L * 0.52)));
  const x0 = -L / 2;
  const wallZ = D / 2 - 1; // tray wall centerline
  const legXs = [x0 + 2, x0 + L - 2];
  const legZs = [-wallZ + 1, wallZ - 1];

  // galvanised leg set on foot pads
  for (const lx of legXs)
    for (const lz of legZs) {
      solid.push({ x: lx, y: 0.35, z: lz, s: 1.35, color: T.galvDark });
      for (let y = 1.15; y <= 6.3; y += 1.05)
        solid.push({ x: lx, y, z: lz, s: 1.0, color: Math.floor(y) % 3 === 0 ? T.galvDark : frameSteel });
    }

  // CONTINUOUS cross-brace tenoned into both leg lines (was a detached slab
  // chain): darker, thinner steel, pitch ≤ size so it reads as one member
  for (const lz of legZs)
    for (let x = legXs[0]; x <= legXs[1] + 0.01; x += 0.8)
      solid.push({ x, y: 2.35, z: lz, s: 0.85, color: braceSteel });

  // frame rails carry the tray (tray bottom lands ON the rails — no gap)
  for (const lz of legZs)
    for (let x = legXs[0]; x <= legXs[1]; x += 1.2)
      solid.push({ x, y: 6.55, z: lz, s: 1.15, color: frameSteel });
  for (const lx of legXs)
    for (let z = legZs[0]; z <= legZs[1]; z += 1.0)
      solid.push({ x: lx, y: 6.55, z, s: 1.1, color: T.galvDark });
  // mid stretcher (continuous) braces the legs across the middle
  for (let z = legZs[0]; z <= legZs[1]; z += 0.9)
    solid.push({ x: 0, y: 3.9, z, s: 1.0, color: T.galvDark });

  // tray floor — ribbed moulding runs along the length, faint scuff dither
  for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.4)
    for (let z = -wallZ; z <= wallZ; z += 1.4) {
      const rib = Math.abs((z + wallZ) % 2.8) < 0.7;
      solid.push({
        x, y: 7, z, s: 1.35,
        color: rand() < 0.07
          ? mixColor(T.trayWhite, PALETTE.gravel, 0.16)
          : rib
            ? mixColor(T.trayWhite, PALETTE.gravel, 0.1)
            : T.trayWhite,
      });
    }
  // wall ring + rolled rim cap (proud, brighter — the reading edge)
  for (let x = x0 + 0.6; x <= x0 + L - 0.6; x += 1.4)
    for (const z of [-wallZ, wallZ]) {
      solid.push({ x, y: 7.7, z, s: 1.35, color: T.trayWhite });
      solid.push({
        x, y: 8.3, z, s: 1.5,
        color: rand() < 0.1 ? mixColor(T.trayWhite, PALETTE.gravel, 0.12) : mixColor(T.trayWhite, PALETTE.white, 0.35),
      });
    }
  for (const ex of [x0 + 0.6, x0 + L - 0.6])
    for (let z = -wallZ + 1.4; z <= wallZ - 1.4; z += 1.4) {
      solid.push({ x: ex, y: 7.7, z, s: 1.35, color: T.trayWhite });
      solid.push({ x: ex, y: 8.3, z, s: 1.5, color: mixColor(T.trayWhite, PALETTE.white, 0.35) });
    }

  // flood water: ONE continuous sheet (pitch < size), tone from a smooth
  // elliptical depth ramp (no discrete patches), floor ribs as a subtle
  // darker band IN the water, glints scattered along the +x/−z light diagonal
  const zw = Math.floor((wallZ - 1.6) / 0.75) * 0.75;
  const xw = L / 2 - 2.2;
  for (let x = x0 + 2.2; x <= x0 + L - 2.2; x += 1.05)
    for (let z = -zw; z <= zw + 0.01; z += 1.05) {
      const t = Math.sqrt((x / xw) * (x / xw) + (z / zw) * (z / zw)) / 1.2;
      let c = rampColor(t, [[0, fwDeep], [0.38, fwMid], [0.72, fwEdge], [1.05, fwRim]]);
      if (Math.abs((z + wallZ) % 2.8) < 0.7) c = mixColor(c, PALETTE.waterDeep, 0.15); // rib band
      // glints: SMALL (1-voxel), CLUSTERED hard toward the +x/−z light
      // diagonal, half the old count — the elliptical ramp is the visible
      // story, glints are accents on it (r4: uniform 2×2 bright squares read
      // as floating foam mats)
      const u = ((x - x0) / L + (zw - z) / (2 * zw)) / 2;
      const r = rand();
      if (r < Math.max(0, u - 0.45) * 0.28) {
        c = r < 0.1 ? waterGlint : PALETTE.waterLight; // sheen along the diagonal
      }
      solid.push({ x, y: 7.4, z, s: 1.15, color: c });
      if (r < Math.max(0, u - 0.55) * 0.14)
        solid.push({ x, y: 7.62, z, s: 0.55, color: waterGlint }); // proud sparkle cube
    }
  // fill line: a DARKER 1-voxel tide band ON the inner rim wall faces at
  // water height (r5's band sat on the bare floor beside the water — the
  // walls carry the waterline stain where the eye reads the fill height)
  for (let x = x0 + 1.8; x <= x0 + L - 1.8; x += 0.9)
    for (const z of [-wallZ + 0.55, wallZ - 0.55])
      solid.push({ x, y: 7.75, z, s: 0.9, color: mixColor(T.trayWhite, PALETTE.waterDeep, 0.45) });
  for (const ex of [x0 + 1.35, x0 + L - 1.35])
    for (let z = -wallZ + 1; z <= wallZ - 1 + 0.01; z += 0.9)
      solid.push({ x: ex, y: 7.75, z, s: 0.9, color: mixColor(T.trayWhite, PALETTE.waterDeep, 0.45) });

  // crop in the flood (r7): a planting-density gradient — a young row band
  // toward the drain end tells the crop story; seedling tray + net pots stay
  for (let tx = 2.2; tx <= 6.6; tx += 1.1)
    for (const tz of [-2.2, -1.1, 0, 1.1, 2.2]) {
      if (rand() < 0.15) continue;
      solid.push({ x: tx, y: 7.55, z: tz, s: 0.55, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.3) });
      solid.push({ x: tx, y: 7.8, z: tz, s: 0.5, color: weighted([[PALETTE.leafYoung, 0.5], [PALETTE.leaf, 0.3], [PALETTE.leafLight, 0.2]], rand()) });
      if (rand() < 0.5) solid.push({ x: tx, y: 8.1, z: tz, s: 0.3, color: PALETTE.sprout });
    }
  for (let tx = -4.4; tx <= -2.2; tx += 1.1)
    for (const tz of [-1.9, -0.8]) {
      solid.push({ x: tx, y: 7.55, z: tz, s: 0.85, color: mixColor(T.pipeBlack, PALETTE.charcoal, 0.2) });
      solid.push({ x: tx, y: 7.9, z: tz, s: 0.4, color: rand() < 0.3 ? potSoil : mixColor(potSoil, PALETTE.black, 0.2) });
      if (rand() < 0.7)
        solid.push({ x: tx, y: 8.05, z: tz, s: 0.25, color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.sprout });
    }
  for (const [px, pz, sprout] of [
    [-0.5, 1.4, true],
    [2.8, -1.2, false],
    [5.8, 0.6, true],
  ] as Array<[number, number, boolean]>) {
    solid.push({ x: px, y: 7.9, z: pz, s: 0.55, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.3) });
    solid.push({ x: px, y: 8.1, z: pz, s: 0.35, color: mixColor(PALETTE.waterDeep, PALETTE.black, 0.3) });
    if (sprout) solid.push({ x: px, y: 8.32, z: pz, s: 0.32, color: PALETTE.leafYoung });
  }

  // over-rim plumbing on the CAMERA side (+x end): bulkhead + standpipe in
  // the tray, elbow over the rim, downpipe outside the tray wall to a floor
  // elbow, then a visible floor run forward of the leg line into the pump
  // inlet. Pitch ≤ half cube size on every run — solid tube, not beads.
  const px = x0 + L + 0.9; // downpipe centreline (clear of the tray rim)
  solid.push({ x: x0 + L - 1.5, y: 7.3, z: 0, s: 0.9, color: T.pipeBlack }); // bulkhead
  for (let y = 7.6; y <= 9.2; y += 0.3)
    solid.push({ x: x0 + L - 1.5, y, z: 0, s: 0.62, color: T.pipeBlack }); // standpipe
  for (let ex = x0 + L - 1.5; ex <= px; ex += 0.3)
    solid.push({ x: ex, y: 9.5, z: 0, s: 0.62, color: T.pipeBlack }); // over-rim elbow
  solid.push({ x: px, y: 9.5, z: 0, s: 0.7, color: T.pipeBlack }); // elbow corner
  for (let y = 9.1; y >= 0.8; y -= 0.3)
    solid.push({ x: px, y, z: 0, s: 0.62, color: Math.abs(y - 5) < 0.6 ? T.galvDark : T.pipeBlack }); // downpipe
  solid.push({ x: px, y: 0.45, z: 0, s: 0.75, color: T.pipeBlack }); // floor elbow — grounded
  // drain valve: red handwheel cross on the downpipe (readable at 1x)
  solid.push({ x: px, y: 5.0, z: 0, s: 0.5, color: PALETTE.flowerRed });
  for (const [vx, vz] of [[0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]] as Array<[number, number]>)
    solid.push({ x: px + vx, y: 5.0, z: vz, s: 0.3, color: PALETTE.flowerRed });
  const pumpZ = wallZ + 0.9; // proud of the near leg line, camera side
  const pumpX = x0 + L - 3.1;
  for (let z = 0.3; z <= pumpZ; z += 0.3)
    solid.push({ x: px, y: 0.45, z, s: 0.62, color: T.pipeBlack }); // floor run, front of leg line
  for (let fx = px - 0.3; fx >= pumpX + 0.6; fx -= 0.3)
    solid.push({ x: fx, y: 0.45, z: pumpZ, s: 0.62, color: T.pipeBlack }); // into the pump inlet

  // pump under the table, proud toward the camera; intake grille + status LED
  solid.push({ x: pumpX, y: 0.85, z: pumpZ, s: 1.8, color: PALETTE.charcoal });
  solid.push({ x: pumpX, y: 1.8, z: pumpZ, s: 1.9, color: T.galvDark });
  for (const gx of [pumpX - 0.55, pumpX, pumpX + 0.55])
    solid.push({ x: gx, y: 1.2, z: pumpZ + 0.9, s: 0.28, color: mixColor(PALETTE.metalDark, PALETTE.black, 0.3) });
  // pump status LED — r5: a 3×2 lit plate on a standoff stub, fully clear
  // of the pump cap (side/edge/flush mounts all left sub-threshold slivers
  // past the cap overhang from the down-looking camera)
  for (let sy = 2.75; sy <= 3.55; sy += 0.5)
    solid.push({ x: pumpX, y: sy, z: pumpZ, s: 0.45, color: PALETTE.metalDark });
  for (const lx of [-0.9, 0, 0.9])
    for (const lz of [-0.45, 0.45])
      glow.push({
        x: pumpX + lx, y: 3.85, z: pumpZ + lz, s: 0.9,
        // saturated indicator green — bright but unmistakably GREEN (the
        // 0.55-0.72 white mixes rendered the plate as a white slab)
        color: mixColor(PALETTE.leafLight, PALETTE.white, lx > 0.3 ? 0.22 : 0.1),
      });

  return glow.length ? group2(solid, glow) : solidMesh(solid);
}

// ---------------------------------------------------------------------------
// NFT channel bench — sloped white gullies (a real ~4% fall that reads in
// silhouette) on a galvanised frame, fed by a pumped manifold at the high
// end, draining through a bracket-supported collector into a ribbed
// reservoir barrel on skids under the low end (#18). The nutrient film
// glints continuously down the drain half of every gully slot (unlit vertex
// tints), the wet band darkens toward the gutter, drips show at the gutter
// heads, and all pipe runs are solid tube (pitch ≤ half cube size).
// ---------------------------------------------------------------------------

export function makeNftBench({ wM = 2.4, rows = 3 }: { wM?: number; rows?: number } = {}): THREE.Object3D {
  const rand = rng(6601);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const L = Math.max(16, Math.round(wM * 10));
  const nR = Math.max(1, Math.min(4, rows));
  const x0 = -L / 2;
  const yTop = (x: number): number => 7.9 - ((x - x0) / L) * 1.6; // ≈4% fall — must READ
  const rowZ = (r: number): number => (r - (nR - 1) / 2) * 2.9;
  const SUPPLY_Z = 3.3; // pumped main clipped ON the near-side rail

  // frame: leg pairs + feet, side rails, end rails, mid cross brace
  const legXs = [x0 + 1.8, 0, x0 + L - 1.8];
  for (const lx of legXs)
    for (const lz of [-3.3, 3.3]) {
      solid.push({ x: lx, y: 0.35, z: lz, s: 1.3, color: T.galvDark });
      for (let y = 1.15; y <= 6.35; y += 1.05)
        solid.push({ x: lx, y, z: lz, s: 1.0, color: Math.floor(y) % 3 === 0 ? T.galvDark : frameSteel });
    }
  for (const lz of [-3.3, 3.3])
    for (let x = legXs[0]; x <= legXs[2]; x += 1.2)
      solid.push({ x, y: 6.55, z: lz, s: 1.15, color: frameSteel });
  for (const lx of legXs)
    for (let z = -3.3; z <= 3.3; z += 1.0)
      solid.push({ x: lx, y: 6.55, z, s: 1.1, color: T.galvDark });
  for (let z = -3.3; z <= 3.3; z += 1.0)
    solid.push({ x: 0, y: 3.6, z, s: 1.0, color: T.galvDark });

  // sloped channels: body + top lips + dark slot line + capped ends.
  // Weathering is structured: algae wet band + glint clusters toward the
  // drain end, a green bounce pool under the manifold head, scuffs anywhere.
  let gullyI = 0;
  for (let r2 = 0; r2 < nR; r2++) {
    const z = rowZ(r2);
    for (let x = x0 + 0.7; x <= x0 + L - 0.7; x += 1.1, gullyI++) {
      const t = yTop(x);
      const wet = x > x0 + L - 6.6; // last ~6 slots before the gutter
      const head = x < x0 + 2.5; // manifold end bounce
      let c = T.trayWhite;
      const r = rand();
      if (wet && r < 0.3) c = mixColor(T.trayWhite, PALETTE.water, 0.26); // wet band
      else if (head && r < 0.3) c = mixColor(T.trayWhite, PALETTE.leaf, 0.16); // green pool
      else if (r < 0.08) c = mixColor(T.trayWhite, PALETTE.black, 0.22); // scuff
      else if (r < 0.16) c = mixColor(T.trayWhite, PALETTE.gravel, 0.14);
      solid.push({ x, y: t - 0.6, z, s: 1.1, color: c });
      solid.push({ x, y: t + 0.05, z, s: 0.5, color: mixColor(T.trayWhite, PALETTE.black, wet ? 0.4 : 0.3) }); // slot
      if (wet) {
        // nutrient film: continuous NEAR-WHITE glint strip down the drain
        // half — r5: 1-voxel contiguous glow cubes (the r4 s0.34 dots
        // produced 3 bright pixels total at 1x)
        glow.push({ x, y: t + 0.16, z, s: 0.72, color: mixColor(waterGlint, PALETTE.white, 0.8) });
        if (gullyI % 3 === 0)
          glow.push({ x, y: t + 0.3, z, s: 0.55, color: mixColor(waterGlint, PALETTE.white, 0.9) }); // bright cluster
      } else if (gullyI % 2 === 0) {
        glow.push({ x, y: t + 0.16, z, s: 0.6, color: mixColor(waterGlint, PALETTE.white, 0.45) }); // sparse film
      }
      for (const rz of [-0.62, 0.62])
        solid.push({ x, y: t, z: z + rz, s: 0.62, color: rand() < 0.06 ? mixColor(T.trayWhite, PALETTE.black, 0.16) : T.trayWhite });
    }
    // capped ends: inlet nozzle at the head, drain spigot dropping INTO the
    // collector gutter (gully bottoms already overlap the gutter lip)
    solid.push({ x: x0 + 0.35, y: yTop(x0 + 0.35) - 0.5, z, s: 1.35, color: T.trayWhite });
    solid.push({ x: x0 + 0.35, y: yTop(x0 + 0.35) + 0.3, z, s: 0.55, color: T.pipeBlack });
    const tLow = yTop(x0 + L - 0.35);
    solid.push({ x: x0 + L - 0.35, y: tLow - 0.5, z, s: 1.35, color: T.trayWhite });
    solid.push({ x: x0 + L - 0.15, y: tLow - 0.9, z, s: 0.5, color: T.pipeBlack }); // drain spigot
    // visible drip at the gutter head: proud splash over the lip + wet
    // streak running down the gutter's camera-side face
    solid.push({ x: x0 + L + 0.35, y: 6.4, z, s: 0.32, color: PALETTE.waterLight });
    solid.push({ x: x0 + L + 0.9, y: 6.0, z, s: 0.28, color: mixColor(wetBand, PALETTE.water, 0.3) });
    solid.push({ x: x0 + L + 0.9, y: 5.55, z, s: 0.28, color: mixColor(wetBand, PALETTE.water, 0.45) });

    // lettuce GRADED along the fall (r4: random classes anywhere left the
    // slope invisible — small plants at the supply end ripening toward large
    // harvest-ready heads at the drain end turns the 4% fall into a story)
    for (let x = x0 + 1.9; x <= x0 + L - 1.9; x += 2.0) {
      const t = yTop(x);
      solid.push({ x, y: t + 0.02, z, s: 0.5, color: PALETTE.soilDark }); // hole
      solid.push({ x, y: t + 0.3, z, s: 0.6, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.25) }); // pot
      const along = (x - x0) / L; // 0 supply → 1 drain
      const cls = rand() * (0.55 + 0.75 * along); // downstream = bigger draws
      if (cls < 0.09) {
        solid.push({ x, y: t + 0.5, z, s: 0.4, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.1) }); // empty net pot
        continue;
      }
      if (cls < 0.32) {
        solid.push({ x, y: t + 0.62, z, s: 0.7, color: weighted([[PALETTE.leafLight, 0.4], [PALETTE.leaf, 0.4], [PALETTE.leafYoung, 0.2]], rand()) });
        continue;
      }
      if (cls < 0.78) {
        solid.push({
          x, y: t + 0.65, z, s: 0.85,
          color: weighted([[PALETTE.leafLight, 0.45], [PALETTE.leaf, 0.4], [PALETTE.leafYoung, 0.15]], rand()),
        });
        solid.push({
          x, y: t + 1.05, z, s: 0.55,
          color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leafLight,
        });
        if (rand() < 0.4) solid.push({ x, y: t + 1.4, z, s: 0.4, color: PALETTE.leaf });
        continue;
      }
      // harvest-ready head: dark under-leaves, big pale body, tight heart;
      // r7: the last columns carry a pale-yellow ready accent
      const ready = x > x0 + L * 0.82;
      for (const [ox, oz] of [[-0.45, 0], [0.45, 0], [0, -0.45], [0, 0.45]] as Array<[number, number]>)
        solid.push({ x: x + ox, y: t + 0.6, z: z + oz, s: 0.7, color: PALETTE.leafDark });
      solid.push({ x, y: t + 0.95, z, s: 1.05, color: ready ? mixColor(PALETTE.leafLight, PALETTE.straw, 0.4) : PALETTE.leafLight });
      solid.push({ x, y: t + 1.4, z, s: 0.65, color: PALETTE.leafYoung });
      if (rand() < 0.6) solid.push({ x, y: t + 1.75, z, s: 0.35, color: PALETTE.sprout });
    }
  }

  // collector gutter under the low ends — a real channel (dark interior
  // run, end caps) carried by L-brackets off the end frame and a grounded
  // centre post, so nothing cantilevers past the bench end
  for (let z = -3.9; z <= 3.9; z += 1.05)
    solid.push({ x: x0 + L + 0.35, y: 5.7, z, s: 1.05, color: T.trayWhite });
  for (let z = -3.3; z <= 3.3; z += 1.05)
    solid.push({ x: x0 + L + 0.35, y: 6.0, z, s: 0.55, color: mixColor(T.trayWhite, PALETTE.black, 0.35) }); // channel interior
  for (const ez of [-3.9, 3.9])
    solid.push({ x: x0 + L + 0.35, y: 5.7, z: ez, s: 1.15, color: mixColor(T.trayWhite, PALETTE.gravel, 0.1) }); // end caps
  for (const bz of [-3.3, 3.3])
    for (let bx2 = x0 + L - 1.35; bx2 <= x0 + L + 0.35; bx2 += 0.6)
      solid.push({ x: bx2, y: 5.7, z: bz, s: 0.6, color: frameSteel }); // L-brackets off the end rail
  solid.push({ x: x0 + L + 0.35, y: 0.3, z: 0, s: 1.2, color: T.galvDark }); // centre-post foot
  for (let y = 1.1; y <= 5.0; y += 0.95)
    solid.push({ x: x0 + L + 0.35, y, z: 0, s: 0.7, color: Math.floor(y) % 3 === 0 ? T.galvDark : frameSteel });
  solid.push({ x: x0 + L + 0.35, y: 5.35, z: 0, s: 0.9, color: T.galvDark }); // top plate under the gutter
  solid.push({ x: x0 + L + 0.35, y: 5.85, z: 0, s: 0.6, color: mixColor(T.trayWhite, PALETTE.black, 0.2) }); // gutter drain

  // return run: continuous solid tube from the gutter drain INTO the barrel
  // lid (the drum lid slab swallows the pipe foot — no mid-air stub)
  for (let bx2 = x0 + L + 0.05; bx2 >= x0 + L - 1.95; bx2 -= 0.28)
    solid.push({ x: bx2, y: 5.7, z: 0, s: 0.58, color: T.pipeBlack });

  // reservoir barrel on timber skids — rib bands, sheen, lid, bung caps
  const drumX = x0 + L - 3.2;
  for (const sz of [-1.4, 0, 1.4])
    for (const sx of [-1.4, 1.4])
      solid.push({ x: drumX + sx, y: 0.3, z: sz, s: 1.2, color: mixColor(cedarDeep, PALETTE.black, 0.25) });
  const drumTone = (y: number, a: number): number => {
    const sheen = Math.cos(a) > 0.4 ? mixColor(T.drumBlue, PALETTE.white, 0.16) : T.drumBlue;
    return Math.floor(y) % 4 === 3 ? mixColor(T.drumBlue, PALETTE.black, 0.28) : sheen;
  };
  cylShell(solid, drumX, 0, 0.6, 4.6, 2.0, drumTone, 1);
  for (const ry of [2.0, 3.4])
    cylShell(solid, drumX, 0, ry, ry + 0.2, 2.15, () => mixColor(T.drumBlue, PALETTE.black, 0.32), 0.2);
  disc(solid, drumX, 0, 5.4, 1.85, 1.5, () => mixColor(T.drumBlue, PALETTE.black, 0.3));
  for (const bz of [-0.9, 0.9])
    solid.push({ x: drumX + 0.7, y: 6.0, z: bz, s: 0.5, color: PALETTE.metalDark }); // bungs

  // pump beside the barrel with VALUE-LIFTED LEDs on the camera-facing faces
  // (r4: pale-sage hue shifts read as plastic — an indicator must be brighter
  // than everything around it)
  solid.push({ x: drumX - 3.4, y: 0.85, z: 2.8, s: 1.7, color: PALETTE.charcoal });
  solid.push({ x: drumX - 3.4, y: 1.8, z: 2.8, s: 1.8, color: T.galvDark });
  glow.push({ x: drumX - 3.4, y: 1.5, z: 3.8, s: 0.72, color: PALETTE.leafLight }); // run LED, +z face — full-saturation green
  glow.push({ x: drumX - 2.4, y: 1.2, z: 2.8, s: 0.62, color: mixColor(PALETTE.leafLight, PALETTE.white, 0.08) }); // power LED, +x face
  // status LED on the camera-facing rail itself (visible at hero distance)
  glow.push({ x: 2, y: 7.0, z: 3.95, s: 0.55, color: PALETTE.leafLight });
  // green bounce pool: r6 — tint the rail INNER faces (camera-visible above
  // the gullies) and the reservoir TOP face; undersides/lid were geometrically
  // hidden from the canonical camera
  for (let bx = x0 + L * 0.45; bx <= x0 + L - 1; bx += 1.0)
    for (const rz2 of [-3.3, 3.3]) {
      solid.push({ x: bx, y: 6.15, z: rz2 + (rz2 > 0 ? -0.65 : 0.65), s: 1.1, color: mixColor(frameSteel, PALETTE.leafYoung, 0.5) });
    }
  for (const [lx, lz] of [[-1.2, -0.9], [0, 0.9], [1.2, -0.7]] as Array<[number, number]>)
    solid.push({ x: drumX + lx, y: 5.62, z: lz, s: 1.3, color: mixColor(T.drumBlue, PALETTE.leafYoung, 0.42) });

  // suction hose: continuous solid run from the pump body INTO the drum wall
  solid.push({ x: drumX - 2.35, y: 1.3, z: 2.2, s: 0.5, color: T.pipeBlack });
  for (let z = 2.2; z >= 1.2; z -= 0.25)
    solid.push({ x: drumX - 2.05, y: 1.3, z, s: 0.5, color: T.pipeBlack });

  // supply riser from the pump cap, main clipped ON the near-side rail with
  // saddle straps, then up to a manifold feeding each gully head — solid
  // tube pitch everywhere (≤ half cube size)
  for (let y = 2.55; y <= 6.8; y += 0.28)
    solid.push({ x: drumX - 3.4, y, z: SUPPLY_Z, s: 0.58, color: T.pipeBlack }); // riser
  solid.push({ x: drumX - 3.4, y: 7.25, z: SUPPLY_Z, s: 0.58, color: T.pipeBlack }); // elbow onto the rail line
  let mainI = 0;
  for (let x = drumX - 3.4; x >= x0 + 0.2; x -= 0.28, mainI++) {
    solid.push({ x, y: 7.25, z: SUPPLY_Z, s: 0.58, color: Math.floor(x) % 5 === 0 ? T.galvDark : T.pipeBlack });
    if (mainI % 8 === 4)
      solid.push({ x, y: 7.25, z: SUPPLY_Z, s: 0.75, color: T.galvDark }); // saddle strap over the tube
  }
  for (let y = 7.25; y <= 8.15; y += 0.28)
    solid.push({ x: x0 - 0.1, y, z: SUPPLY_Z, s: 0.58, color: T.pipeBlack }); // riser to the manifold
  // manifold across the channel heads with a nozzle into each gully
  for (let mz = rowZ(0) - 0.6; mz <= rowZ(nR - 1) + 0.6 + 0.01; mz += 0.28)
    solid.push({ x: x0 - 0.3, y: 8.15, z: mz, s: 0.58, color: T.pipeBlack });
  for (let r2 = 0; r2 < nR; r2++)
    solid.push({ x: x0 + 0.25, y: yTop(x0 + 0.35) + 0.3, z: rowZ(r2), s: 0.55, color: T.pipeBlack });

  return glow.length ? group2(solid, glow) : solidMesh(solid);
}

/** Local helper — solid body + unlit glow accents under one group. */
function group2(solid: Voxel[], glow: Voxel[]): THREE.Group {
  const g = new THREE.Group();
  g.add(solidMesh(solid));
  g.add(glowMesh(glow));
  return g;
}

// ---------------------------------------------------------------------------
// DWC raft pond — black HDPE liner form built as structured bands (dark base
// course, wall field, UV-faded sheen band, bright rolled lip) with proud
// rib relief + recessed seams every ~3 voxels and a perimeter waterline
// stain, water with a real depth gradient, floating raft boards (per-board
// tones, one weathered veteran) seated INTO the water, and a deliberate
// harvest wave across the full hole grid (cleared band → empty-pot band →
// mature band with harvest-ready heads). Air-stone foam roils at the end
// pockets with a warm-white glint cluster in the camera-side pocket, and an
// indicator mast rises from the camera-side coping (planted views only —
// the planner-clean fixture must stay under the 0.3 m deck pin). The air
// line runs through a bulkhead at the liner base to submerged stones — no
// over-lip floaters. `showPlants` (default true) toggles the decorative
// lettuce; the planner renders pass false so visible crops only come from
// saved plan planting (#19, Cornell raft dims).
// ---------------------------------------------------------------------------

export function makeDwcRaft({ wM = 2.4, dM = 1.2, showPlants = true }: { wM?: number; dM?: number; showPlants?: boolean } = {}): THREE.Object3D {
  const rand = rng(6401);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const W = Math.max(14, Math.round(wM * 10));
  const D = Math.max(10, Math.round(dM * 10));

  // --- liner: grounded base skirt + a THIN wall ring built as deliberate
  // bands (base course / field / UV fade / rolled lip) so white decks
  // dominate the footprint and the black reads as a moulded form ---
  const wallX = W / 2 - 0.7;
  const wallZ = D / 2 - 0.7;
  const linerBand = (y: number, s: number, tone: () => number): void => {
    for (let z = -wallZ; z <= wallZ + 0.01; z += 1.45)
      for (const x of [-wallX, wallX])
        solid.push({ x, y, z, s, color: tone() });
    for (let x = -wallX + 1.45; x <= wallX - 1.45 + 0.01; x += 1.45)
      for (const z of [-wallZ, wallZ])
        solid.push({ x, y, z, s, color: tone() });
  };
  linerBand(0.9, 1.4, () => (rand() < 0.15 ? mixColor(linerBase, PALETTE.charcoal, 0.3) : linerBase));
  linerBand(1.5, 1.4, () => (rand() < 0.12 ? mixColor(linerField, PALETTE.charcoal, 0.35) : linerField));
  linerBand(1.95, 1.35, () => (rand() < 0.2 ? mixColor(linerFade, PALETTE.stoneLight, 0.14) : linerFade));
  linerBand(2.25, 1.3, () => (rand() < 0.1 ? mixColor(linerLip, PALETTE.gravel, 0.15) : linerLip));

  // moulded rib relief stepping proud of the outer faces every ~3 voxels,
  // with darker recessed seams between ribs, so the wall field has rhythm
  const ribYs = [0.9, 1.55, 2.1];
  for (let rx = -W / 2 + 2.5; rx <= W / 2 - 2.5 + 0.01; rx += 3.0) {
    for (const rz of [-(D / 2 - 0.15), D / 2 - 0.15])
      for (const ry of ribYs)
        solid.push({ x: rx, y: ry, z: rz, s: 0.55, color: linerRib });
    const recX = rx + 1.5;
    if (recX < W / 2 - 2)
      for (const rz of [-(D / 2 - 0.35), D / 2 - 0.35])
        for (const ry of ribYs)
          solid.push({ x: recX, y: ry, z: rz, s: 0.4, color: linerRecess });
  }
  for (let rz = -D / 2 + 2.5; rz <= D / 2 - 2.5 + 0.01; rz += 3.0) {
    for (const rx of [-(W / 2 - 0.15), W / 2 - 0.15])
      for (const ry of ribYs)
        solid.push({ x: rx, y: ry, z: rz, s: 0.55, color: linerRib });
    const recZ = rz + 1.5;
    if (recZ < D / 2 - 2)
      for (const rx of [-(W / 2 - 0.35), W / 2 - 0.35])
        for (const ry of ribYs)
          solid.push({ x: rx, y: ry, z: recZ, s: 0.4, color: linerRecess });
  }
  // perimeter waterline stain — readable at 1x as a wet band on the outer
  // wall field, sitting between the rib rows
  for (let x = -W / 2 + 1; x <= W / 2 - 1; x += 1.2)
    for (const z of [-(D / 2 - 0.35), D / 2 - 0.35])
      solid.push({ x, y: 1.3, z, s: 0.4, color: mixColor(linerField, wetBand, 0.4) });
  for (let z = -D / 2 + 1; z <= D / 2 - 1; z += 1.2)
    for (const x of [-(W / 2 - 0.35), W / 2 - 0.35])
      solid.push({ x, y: 1.3, z, s: 0.4, color: mixColor(linerField, wetBand, 0.4) });
  // corner return folds: one clean proud post per corner, reading as a
  // roto-moulded seam (replaces the old blocky lattice stack)
  for (const cx of [-(W / 2 - 0.45), W / 2 - 0.45])
    for (const cz of [-(D / 2 - 0.45), D / 2 - 0.45]) {
      solid.push({ x: cx, y: 0.95, z: cz, s: 1.05, color: linerLip });
      solid.push({ x: cx, y: 1.6, z: cz, s: 0.95, color: linerLip });
      solid.push({ x: cx, y: 2.25, z: cz, s: 0.85, color: linerLip });
    }

  // --- water: deep shadow centre grading lighter toward the liner shelf;
  // ONE continuous sheet, glints scattered along the +x/+z light diagonal ---
  const xIn = W / 2 - 1.55;
  const zIn = D / 2 - 1.55;
  for (let x = -xIn + 0.75; x <= xIn - 0.74; x += 1.5)
    for (let z = -zIn + 0.75; z <= zIn - 0.74; z += 1.5) {
      const t = Math.max(Math.abs(x) / xIn, Math.abs(z) / zIn); // 0 centre → 1 wall
      let c: number;
      if (t < 0.3) c = mixColor(PALETTE.waterDeep, PALETTE.black, 0.32);
      else if (t < 0.62) c = mixColor(PALETTE.waterDeep, PALETTE.water, ((t - 0.3) / 0.32) * 0.55);
      else c = mixColor(PALETTE.water, T.waterEdge, ((t - 0.62) / 0.38) * 0.5 + 0.2);
      const u = (x / xIn + z / zIn) / 2; // −1..1 along the light diagonal
      const r = rand();
      if (r < Math.max(0, u - 0.1) * 0.24) {
        c = r < 0.14 ? waterGlint : PALETTE.waterLight;
        if (r < 0.06) solid.push({ x, y: 2.3, z, s: 0.4, color: waterGlint }); // proud sparkle
      }
      // tide band: darker water shadow where the sheet meets the liner wall
      // (r8: footprint widened to t>0.72 so the interface stain survives 1x)
      if (t > 0.72) c = mixColor(c, PALETTE.waterDeep, 0.5 * ((t - 0.72) / 0.28));
      solid.push({ x, y: 1.3, z, s: 1.55, color: c });
    }

  // --- raft boards tile from the −x pocket, seams included, trimmed so the
  // ends leave open-water pockets where the air stones roil. Each board
  // carries its own tone; the second board (when present) is the weathered
  // veteran with scuffs and a dark stain. ---
  const POCKET = 3.1;
  const bxStart = -xIn + POCKET - 0.4;
  const bxEnd = xIn - POCKET + 0.4;
  const span = bxEnd - bxStart + 0.52;
  let n1 = Math.min(12, Math.floor((span - 1.04) / 1.1) + 1);
  const tailRoom = span - (n1 - 1) * 1.1 - 1.04 - 0.32;
  let n2 = tailRoom >= 4.9 ? Math.floor((tailRoom - 1.04) / 1.1) + 1 : 0;
  if (n2 > 0 && n2 < 5) {
    n1 -= 5 - n2; // fold a straggling tail back into a real 5-cube board
    n2 = 5;
  }
  n1 = Math.max(5, Math.min(12, n1));
  const boards: Array<{ bx: number; nC: number }> = [{ bx: bxStart, nC: n1 }];
  if (n2 > 0) boards.push({ bx: bxStart + (n1 - 1) * 1.1 + 1.04 + 0.32, nC: n2 });

  const boardRows: Array<{ bz: number; nR: number }> =
    zIn >= 4.4
      ? [{ bz: -zIn + 0.5, nR: 5 }, { bz: -zIn + 0.5 + 5.6, nR: 5 }]
      : [{ bz: -2.2, nR: 5 }];

  for (let bi = 0; bi < boards.length; bi++) {
    const board = boards[bi];
    const weathered = boards.length === 2 && bi === 1;
    const boardTone = weathered
      ? mixColor(T.trayWhite, PALETTE.gravel, 0.26)
      : bi === 0
        ? T.trayWhite
        : mixColor(T.trayWhite, PALETTE.cream, 0.18);
    for (const row of boardRows) {
      // board deck: faint foam seams between cubes, waterline stain below
      for (let i = 0; i < board.nC; i++)
        for (let j = 0; j < row.nR; j++) {
          const bx2 = board.bx + i * 1.1;
          const bz2 = row.bz + j * 1.1;
          let c = boardTone;
          const r = rand();
          // r7: break the uniform pale grid — 2-3 tone steps per board run,
          // scuffs and water stains on every board (not just the veteran)
          if (i % 3 === 1) c = mixColor(c, PALETTE.cream, 0.1);
          if (weathered && i === 2 && j === 2) c = mixColor(boardTone, PALETTE.black, 0.18); // stain patch
          else if (weathered && r < 0.18) c = mixColor(boardTone, PALETTE.gravel, 0.22);
          else if (r < 0.1) c = mixColor(boardTone, PALETTE.gravel, 0.12);
          else if (r > 0.93) c = mixColor(c, PALETTE.waterDeep, 0.2); // water stain
          solid.push({ x: bx2, y: 2.3, z: bz2, s: 1.04, color: c });
          const edge = i === 0 || i === board.nC - 1 || j === 0 || j === row.nR - 1;
          if (edge)
            solid.push({ x: bx2, y: 1.95, z: bz2, s: 1.16, color: mixColor(T.trayWhite, PALETTE.water, 0.5) });
        }
      // net pots over a FULL hole grid with a deliberate harvest wave along
      // the pond: cleared band (bare holes) → empty-pot band → mature band
      // with harvest-ready heads at the far end
      const holeCols = Math.max(1, Math.floor(((board.nC - 1) * 1.1 - 0.55) / 1.65) + 1);
      for (let i = 0; i < holeCols; i++)
        for (let j = 0; j < 2; j++) {
          const hx = board.bx + 1.1 + i * 1.65;
          const hz = row.bz + 1.1 + j * 2.2;
          if (hx > board.bx + (board.nC - 1) * 1.1 - 0.55) continue;
          // wave quantized PER COLUMN so band transitions are straight
          // z-lines (r4: the continuous-fraction wave ragged the boundary
          // into speckle — a column-grid wave reads as managed crop zones).
          // r5: the pond is a CROP, not a pegboard — only the first band is
          // cleared, planting starts a third of the way in, maturity scales
          // with the wave (r4 left 70% of holes bare)
          const wave = i / Math.max(1, holeCols - 1);
          if (wave < 0.14) {
            // cleared: bare hole showing water, faint rim ring left behind
            solid.push({ x: hx, y: 2.7, z: hz, s: 0.5, color: mixColor(PALETTE.waterDeep, PALETTE.black, 0.3) });
            solid.push({ x: hx, y: 2.52, z: hz, s: 0.42, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.45) });
            continue;
          }
          solid.push({ x: hx, y: 2.72, z: hz, s: 0.4, color: mixColor(PALETTE.waterDeep, PALETTE.black, 0.3) });
          solid.push({ x: hx, y: 2.58, z: hz, s: 0.62, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.3) });
          solid.push({ x: hx, y: 2.78, z: hz, s: 0.42, color: mixColor(PALETTE.gravel, PALETTE.stoneLight, 0.4) });
          if (!showPlants || wave < 0.3) continue; // young-transplant band: pot only
          if (wave > 0.85 && rand() < 0.75) {
            // harvest-ready head: dark under-leaves, big body, tight heart;
            // the last column runs visibly larger (the crop's end state)
            const big = wave > 0.97;
            for (const [ox, oz] of [[-0.42, 0], [0.42, 0], [0, -0.42], [0, 0.42]] as Array<[number, number]>)
              solid.push({ x: hx + ox, y: 3.0, z: hz + oz, s: big ? 0.8 : 0.7, color: PALETTE.leafDark });
            solid.push({ x: hx, y: 3.3, z: hz, s: big ? 1.15 : 0.95, color: PALETTE.leafLight });
            solid.push({ x: hx, y: 3.75, z: hz, s: big ? 0.75 : 0.65, color: PALETTE.leafYoung });
            if (rand() < 0.7) solid.push({ x: hx, y: 4.1, z: hz, s: 0.4, color: PALETTE.sprout });
          } else {
            const leaf = weighted([[PALETTE.leafLight, 0.4], [PALETTE.leaf, 0.35], [PALETTE.leafYoung, 0.25]], rand());
            for (const [ox, oz] of [[-0.35, 0], [0.35, 0], [0, -0.35], [0, 0.35]] as Array<[number, number]>)
              solid.push({ x: hx + ox, y: 3.15, z: hz + oz, s: 0.62, color: leaf });
            solid.push({
              x: hx, y: 3.35, z: hz, s: 0.7,
              color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leafLight,
            });
            if (rand() < 0.5) solid.push({ x: hx, y: 3.7, z: hz, s: 0.45, color: PALETTE.leaf });
          }
        }
    }
  }

  // --- aeration: foam roils where the air stones break the surface; the
  // camera-side pocket (+x, +z) carries the warm-white glint cluster ---
  const stoneZs = zIn >= 4.0 ? [-(zIn - 1.3), zIn - 1.3] : [0];
  const pockets: Array<number> = [];
  const firstStart = boards[0].bx - 0.52;
  pockets.push((-xIn + 0.3 + firstStart) / 2);
  if (boards.length === 2) {
    const b1End = boards[0].bx + (boards[0].nC - 1) * 1.1 + 0.52;
    const b2Start = boards[1].bx - 0.52;
    if (b2Start - b1End >= 2.4) pockets.push((b1End + b2Start) / 2);
  }
  const lastEnd = boards[boards.length - 1].bx + (boards[boards.length - 1].nC - 1) * 1.1 + 0.52;
  pockets.push((lastEnd + xIn - 0.3) / 2);
  for (let pi = 0; pi < pockets.length; pi++) {
    const pc = pockets[pi];
    for (let si = 0; si < stoneZs.length; si++) {
      const sz = stoneZs[si];
      // r10: bubbles are FLUSH with the water plane — 1-2 half-voxel domes
      // at the stone plus flat disturbance streaks spreading outward with a
      // dither falloff (standing cubes in a flat water plane read as ice;
      // CRIT-R9 foam defect)
      for (let b = 0; b < 2; b++)
        solid.push({
          x: pc + (rand() - 0.5) * 0.7,
          y: 2.02,
          z: sz + (rand() - 0.5) * 0.7,
          s: 0.4,
          color: waterGlint,
        });
      for (let b = 0; b < 4; b++) {
        const dist = 0.7 + b * 0.55;
        const ang = rand() * Math.PI * 2;
        solid.push({
          x: pc + Math.cos(ang) * dist,
          y: 2.09,
          z: sz + Math.sin(ang) * dist,
          s: 0.55 - b * 0.06,
          color: b < 2 ? waterGlint : mixColor(PALETTE.waterLight, PALETTE.water, 0.3),
        });
      }
      // warm glint cluster in the camera-side pocket (hero light story):
      // FLUSH warm-white sparkle tiles on the water surface — hotter cores
      // mixed through warm-white so it reads as lamplight on the pond
      if (pi === pockets.length - 1 && si === stoneZs.length - 1) {
        for (let b = 0; b < 7; b++)
          glow.push({
            x: pc + (rand() - 0.5) * 1.3,
            y: 2.11,
            z: sz + (rand() - 0.5) * 1.3,
            s: 0.4 + (b % 2) * 0.12,
            color: b % 3 === 0 ? T.glowWarmHot : warmGlint,
          });
        glow.push({ x: pc - 0.4, y: 2.16, z: sz + 0.3, s: 0.45, color: PALETTE.white });
        glow.push({ x: pc + 0.5, y: 2.12, z: sz - 0.3, s: 0.4, color: mixColor(PALETTE.white, warmGlint, 0.3) });
      }
      // churn rings tint the water around the stone — small and subtle so
      // they stay inside the open pocket instead of sliding under boards
      for (const [ox, oz] of [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1], [0.8, 0.8], [-0.8, -0.8]] as Array<[number, number]>)
        solid.push({ x: pc + ox, y: 1.3, z: sz + oz, s: 1.15, color: mixColor(PALETTE.water, PALETTE.waterLight, 0.3) });
    }
  }

  // --- air line: pump on the floor beside the pond; the hose runs along
  // grade into a bulkhead at the liner base and feeds submerged air
  // stones — grounded at every segment, nothing arcs over the lip ---
  const pumpX = -W / 2 - 1.9;
  solid.push({ x: pumpX, y: 0.7, z: 0, s: 1.9, color: PALETTE.charcoal });
  solid.push({ x: pumpX, y: 1.6, z: 0, s: 2.0, color: T.galvDark });
  glow.push({ x: pumpX + 1.05, y: 1.5, z: 0, s: 0.6, color: T.ledGreen }); // status LED, +x face
  glow.push({ x: pumpX + 0.7, y: 1.5, z: 1.05, s: 0.55, color: T.ledGreen }); // power LED, +z face
  for (let hx = pumpX + 1.0; hx <= -W / 2 + 1.4; hx += 0.24)
    solid.push({ x: hx, y: 0.55, z: 0, s: 0.5, color: T.pipeBlack }); // hose along grade
  solid.push({ x: -W / 2 + 1.55, y: 0.9, z: 0, s: 0.6, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.2) }); // bulkhead nut
  const stoneX = pockets[0];
  for (let ix = -W / 2 + 1.9; ix <= stoneX + 0.3; ix += 0.25)
    solid.push({ x: ix, y: 0.7, z: 0, s: 0.45, color: T.pipeBlack }); // submerged airline, in to the spine
  for (let sz2 = -0.5; sz2 <= zIn - 1.35 + 0.01; sz2 += 0.25)
    solid.push({ x: stoneX, y: 0.7, z: sz2, s: 0.45, color: T.pipeBlack }); // spine to the far stone
  for (let sz3 = -0.5; sz3 >= -(zIn - 1.3) - 0.01; sz3 -= 0.25)
    solid.push({ x: stoneX, y: 0.7, z: sz3, s: 0.45, color: T.pipeBlack }); // spine to the near stone
  for (const sz4 of stoneZs)
    solid.push({ x: stoneX, y: 0.55, z: sz4, s: 0.6, color: mixColor(PALETTE.gravel, PALETTE.charcoal, 0.4) }); // air stones

  // camera-side indicator fixture on the coping: a BRACKET-ARMED, HOODED
  // indicator head reaching over the water (CRIT-R9: a free-standing stick
  // with a bright cap squints as a sapling — instrument anatomy needs a
  // mount, an arm and a hood). Planted views only — the planner-clean
  // fixture must keep its whole silhouette under the 0.3 m deck pin.
  if (showPlants) {
    const mastX = wallX - 0.3;
    const mastZ = wallZ - 0.3;
    // dedicated mounting plate planted INTO the coping, short post, then a
    // continuous arm reaching inward over the pond
    solid.push({ x: mastX, y: 3.0, z: mastZ, s: 0.8, color: T.galvDark }); // mount plate
    for (const py of [3.55, 3.9])
      solid.push({ x: mastX, y: py, z: mastZ, s: 0.45, color: PALETTE.metalDark }); // post
    for (let ax = mastX; ax >= mastX - 1.6; ax -= 0.4)
      solid.push({ x: ax, y: 4.15, z: mastZ, s: 0.45, color: PALETTE.metalDark }); // arm
    // slim gauge ON the post: dark casing, pale face stripe, TWO adjacent
    // red indicator voxels (a single red speck read as bait — CRIT-R9)
    solid.push({ x: mastX, y: 4.75, z: mastZ, s: 0.6, color: PALETTE.metalDark }); // gauge casing
    solid.push({ x: mastX + 0.26, y: 4.75, z: mastZ, s: 0.42, color: T.trayWhite }); // face stripe
    solid.push({ x: mastX + 0.34, y: 4.88, z: mastZ, s: 0.3, color: PALETTE.flowerRed }); // red hi
    solid.push({ x: mastX + 0.34, y: 4.6, z: mastZ, s: 0.3, color: PALETTE.flowerRed }); // red lo
    // hooded head at the arm's end over the water: dark hood, TWO adjacent
    // saturated green face lamps on its camera-facing cheek, and a warm
    // work-light pool painted on the water beneath (glow paints something)
    const headX = mastX - 1.6;
    solid.push({ x: headX, y: 4.4, z: mastZ, s: 0.9, color: PALETTE.charcoal }); // hood
    for (const fz of [mastZ - 0.24, mastZ + 0.24])
      glow.push({ x: headX + 0.5, y: 4.4, z: fz, s: 0.48, color: PALETTE.leafLight }); // face lamps
    // r11: the work-light pool shifts a tile INTO the pond — the coping lip
    // occluded the wall-side tiles from the hero camera (CRIT-R10: 0 warm
    // px on the water under the head; occluded light is no light). r12: the
    // oblique still couldn't see the in-pond tiles, so the pool now runs
    // deeper along the open lane the hero camera actually looks into.
    for (const [ox, oz] of [
      [-1.9, 0], [-2.5, 0], [-1.9, -0.8], [-3.1, 0.3],
    ] as Array<[number, number]>)
      glow.push({
        x: headX + ox, y: 2.14, z: mastZ + oz, s: 0.62,
        color: ox === -1.9 ? mixColor(T.glowWarm, PALETTE.white, 0.45) : mixColor(T.glowWarm, PALETTE.white, 0.12),
      });
  }

  return glow.length ? group2(solid, glow) : solidMesh(solid);
}
