/**
 * Growing-surface equipment — cedar bench, ebb-and-flood table, NFT channel
 * bench, DWC raft pond. Sized from quality/RESEARCH-CEA-ENVIRONMENTS.md
 * Part B. Every maker returns a fresh THREE.Object3D centered at the origin
 * in XZ with the ground plane at y = 0 (1 voxel = 10 cm), built from seeded
 * rng + PALETTE-derived tones + merged voxel geometry. No lights, no caches,
 * no InstancedMesh; glow reads via unlit basic-material vertex colors.
 * (Split from the former monolithic interior.ts — see interior/index.ts.)
 *
 * Craft notes: every piece is a real construction — posts carry aprons,
 * aprons carry trays, trays sit INTO frames (no air gaps), plumbing runs
 * have a source and a return, and water reads as water (depth gradient,
 * waterline stains, foam where aeration breaks the surface).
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

/** Wet waterline band — where water wicks up a wall or a floating board. */
const wetBand = mixColor(T.waterEdge, PALETTE.water, 0.5);

/** Bright specular glint for water sheen (a vertex tint, never a light). */
const waterGlint = mixColor(PALETTE.waterLight, PALETTE.white, 0.55);

// ---------------------------------------------------------------------------
// Cedar/aluminum growing bench — 0.7 m deep top at 0.9 m (#31). Posts carry
// aprons just under the slats, knee braces stiffen the corners, and a lower
// shelf gives the bench its storage under-story: no floating slat plane.
// ---------------------------------------------------------------------------

export function makeBench({ wM = 1.8 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6101);
  const solid: Voxel[] = [];
  const L = Math.max(12, Math.round(wM * 10));
  const D = 7; // 0.7 m working depth
  const x0 = -L / 2;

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

  // post runs: corners always, a mid pair once the span passes 2.4 m
  const legXs = L >= 26 ? [x0 + 1.6, 0, x0 + L - 1.6] : [x0 + 1.6, x0 + L - 1.6];
  const legZs = [-(D / 2 - 1.3), D / 2 - 1.3];
  for (const lx of legXs)
    for (const lz of legZs) {
      solid.push({ x: lx, y: 0.55, z: lz, s: 1.3, color: mixColor(cedarDeep, PALETTE.black, 0.3) }); // foot pad
      solid.push({ x: lx, y: 1.25, z: lz, s: 1.35, color: mixColor(cedarDeep, PALETTE.black, 0.18) }); // collar
      for (let y = 2.2; y <= 7.25; y += 1.05)
        solid.push({
          x: lx, y, z: lz, s: 1.2,
          color: weighted([[cedarMid, 0.5], [cedarField, 0.3], [cedarDeep, 0.2]], rand()),
        });
    }

  // aprons tie the posts together just under the slats — the slats land ON
  // this rail, killing the air gap under the top
  for (const lz of legZs)
    for (let x = legXs[0]; x <= legXs[legXs.length - 1]; x += 1.3)
      solid.push({ x, y: 7, z: lz, s: 1.15, color: rand() < 0.22 ? cedarDeep : cedarField });
  for (const lx of legXs)
    for (let z = -1.1; z <= 1.1; z += 1.1)
      solid.push({ x: lx, y: 7, z, s: 1.15, color: cedarField });

  // knee braces: one diagonal stub per corner post, rising into the apron
  for (const lx of [legXs[0], legXs[legXs.length - 1]])
    for (const lz of legZs) {
      const dir = lx < 0 ? 1 : -1;
      solid.push({ x: lx + dir * 0.75, y: 6.3, z: lz, s: 1.0, color: cedarDeep });
      solid.push({ x: lx + dir * 1.5, y: 5.7, z: lz, s: 1.0, color: cedarDeep });
    }

  // lower storage shelf on galvanised cross bearers — potting benches carry
  // pots below, and the shelf closes the under-story visually
  for (const lx of legXs)
    for (let z = -2; z <= 2; z += 1.0)
      solid.push({ x: lx, y: 2.1, z, s: 1.0, color: frameSteel });
  for (let x = legXs[0] + 1; x <= legXs[legXs.length - 1] - 1; x += 1.35)
    for (let z = -1.7; z <= 1.7; z += 1.15)
      solid.push({
        x, y: 2.6, z, s: 1.05,
        color: rand() < 0.2 ? cedarGrey : weighted([[cedarDeep, 0.6], [cedarField, 0.4]], rand()),
      });

  // slat top: five board runs with honest 2 cm drainage gaps between them
  for (let z = -(D / 2 - 0.6); z <= D / 2 - 0.6; z += 1.45) {
    const rowTone = slatTone();
    for (let x = x0 + 0.3; x <= x0 + L - 0.3; x += 1.5) {
      let c = rowTone;
      const r = rand();
      if (r < 0.05) c = mixColor(rowTone, PALETTE.black, 0.22); // knot / weather pit
      else if (r > 0.95) c = mixColor(rowTone, PALETTE.cream, 0.14); // sun-bleached fleck
      solid.push({ x, y: 8, z, s: 1.28, color: c });
    }
  }

  // end head boards cap the slat ends proud — the seat line for crops
  for (const hx of [x0 + 0.35, x0 + L - 0.35])
    for (let z = -(D / 2 - 0.6); z <= D / 2 - 0.6; z += 1.45)
      solid.push({ x: hx, y: 8.45, z, s: 1.15, color: mixColor(cedarDeep, PALETTE.black, 0.06) });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Ebb-and-flood table — 2.5 × 1.3 m watertight tray seated INTO a galvanised
// frame (#17). Water fills to a visible line below the rolled rim, the tray
// floor is ribbed, and an over-rim fitting drops to a pump under the table.
// ---------------------------------------------------------------------------

export function makeFloodTable({ wM = 2.5 }: { wM?: number } = {}): THREE.Object3D {
  const rand = rng(6201);
  const solid: Voxel[] = [];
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

  // frame rails carry the tray (tray bottom lands ON the rails — no gap)
  for (const lz of legZs)
    for (let x = legXs[0]; x <= legXs[1]; x += 1.3)
      solid.push({ x, y: 6.55, z: lz, s: 1.15, color: frameSteel });
  for (const lx of legXs)
    for (let z = legZs[0]; z <= legZs[1]; z += 1.2)
      solid.push({ x: lx, y: 6.55, z, s: 1.1, color: T.galvDark });
  // mid stretcher + lower side rails brace the legs
  for (let z = legZs[0]; z <= legZs[1]; z += 1.2)
    solid.push({ x: 0, y: 3.9, z, s: 1.0, color: T.galvDark });
  for (const lz of legZs)
    for (let x = legXs[0] + 1.2; x <= legXs[1] - 1.2; x += 1.35)
      solid.push({ x, y: 2.35, z: lz, s: 0.95, color: T.galvDark });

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

  // flood water: a real sheet dithered for depth, glinting where light catches
  const zw = Math.floor((wallZ - 1.6) / 0.75) * 0.75;
  for (let x = x0 + 2.2; x <= x0 + L - 2.2; x += 1.5)
    for (let z = -zw; z <= zw + 0.01; z += 1.5) {
      const r = rand();
      solid.push({
        x, y: 7.55, z, s: 1.1,
        color: r < 0.12
          ? waterGlint
          : r < 0.2
            ? PALETTE.waterLight
            : r < 0.5
              ? mixColor(T.waterEdge, PALETTE.water, 0.4)
              : T.waterEdge,
      });
    }
  // fill line: wet band clinging to the inner wall faces at the waterline
  for (let x = x0 + 2; x <= x0 + L - 2; x += 1.4)
    for (const z of [-wallZ + 0.75, wallZ - 0.75])
      solid.push({ x, y: 7.95, z, s: 0.5, color: wetBand });
  for (const ex of [x0 + 1.35, x0 + L - 1.35])
    for (let z = -zw; z <= zw + 0.01; z += 1.4)
      solid.push({ x: ex, y: 7.95, z, s: 0.5, color: wetBand });

  // over-rim plumbing: bulkhead + standpipe inside the tray, elbow over the
  // rim, downpipe to a pump tucked under the table; red drain valve wheel
  solid.push({ x: x0 + 1.5, y: 7.3, z: 0, s: 0.9, color: T.pipeBlack }); // bulkhead
  for (let y = 7.6; y <= 9.2; y += 0.8)
    solid.push({ x: x0 + 1.5, y, z: 0, s: 0.62, color: T.pipeBlack });
  solid.push({ x: x0 + 1.5, y: 9.5, z: 0, s: 0.7, color: T.pipeBlack }); // elbow
  for (const px of [x0 + 0.9, x0 + 0.3, x0 - 0.3])
    solid.push({ x: px, y: 9.5, z: 0, s: 0.62, color: T.pipeBlack });
  for (let y = 9.1; y >= 0.8; y -= 1.05)
    solid.push({ x: x0 - 0.55, y, z: 0, s: 0.62, color: y === 9.1 ? T.pipeBlack : y % 3 < 1 ? T.galvDark : T.pipeBlack });
  solid.push({ x: x0 - 0.55, y: 2.3, z: 0.6, s: 0.75, color: PALETTE.flowerRed }); // valve wheel

  // pump under the table + short suction hose up to the downpipe foot
  solid.push({ x: x0 + 0.9, y: 0.85, z: 2.0, s: 1.9, color: PALETTE.charcoal });
  solid.push({ x: x0 + 0.9, y: 1.85, z: 2.0, s: 2.0, color: T.galvDark });
  for (const [hx, hz] of [[x0 - 0.1, 1.3], [x0 - 0.4, 0.6], [x0 + 0.2, 1.9]] as Array<[number, number]>)
    solid.push({ x: hx, y: 0.9, z: hz, s: 0.5, color: T.pipeBlack });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// NFT channel bench — sloped white gullies on a galvanised frame, fed by a
// pumped manifold at the high end, draining through a collector into a
// ribbed reservoir barrel on skids under the low end (#18)
// ---------------------------------------------------------------------------

export function makeNftBench({ wM = 2.4, rows = 3 }: { wM?: number; rows?: number } = {}): THREE.Object3D {
  const rand = rng(6601);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const L = Math.max(16, Math.round(wM * 10));
  const nR = Math.max(1, Math.min(4, rows));
  const x0 = -L / 2;
  const yTop = (x: number): number => 7.5 - ((x - x0) / L) * 0.9; // ≈2.5% fall
  const rowZ = (r: number): number => (r - (nR - 1) / 2) * 2.9;
  const SUPPLY_Z = 4.2; // pumped main clipped along the near-side rail

  // frame: leg pairs + feet, side rails, end rails, mid cross brace
  const legXs = [x0 + 1.8, 0, x0 + L - 1.8];
  for (const lx of legXs)
    for (const lz of [-3.3, 3.3]) {
      solid.push({ x: lx, y: 0.35, z: lz, s: 1.3, color: T.galvDark });
      for (let y = 1.15; y <= 6.35; y += 1.05)
        solid.push({ x: lx, y, z: lz, s: 1.0, color: Math.floor(y) % 3 === 0 ? T.galvDark : frameSteel });
    }
  for (const lz of [-3.3, 3.3])
    for (let x = legXs[0]; x <= legXs[2]; x += 1.3)
      solid.push({ x, y: 6.55, z: lz, s: 1.15, color: frameSteel });
  for (const lx of legXs)
    for (let z = -3.3; z <= 3.3; z += 1.1)
      solid.push({ x: lx, y: 6.55, z, s: 1.1, color: T.galvDark });
  for (let z = -3.3; z <= 3.3; z += 1.1)
    solid.push({ x: 0, y: 3.6, z, s: 1.0, color: T.galvDark });

  // gently sloped channels: body + top lips + dark slot line + capped ends
  for (let r2 = 0; r2 < nR; r2++) {
    const z = rowZ(r2);
    for (let x = x0 + 0.7; x <= x0 + L - 0.7; x += 1.1) {
      const t = yTop(x);
      solid.push({
        x, y: t - 0.6, z, s: 1.1,
        color: rand() < 0.15 ? mixColor(T.trayWhite, PALETTE.gravel, 0.14) : T.trayWhite,
      });
      solid.push({ x, y: t + 0.05, z, s: 0.5, color: mixColor(T.trayWhite, PALETTE.black, 0.3) }); // slot
      for (const rz of [-0.62, 0.62])
        solid.push({ x, y: t, z: z + rz, s: 0.62, color: T.trayWhite });
    }
    // capped ends: inlet nozzle at the head, drip spigot over the collector
    solid.push({ x: x0 + 0.35, y: yTop(x0 + 0.35) - 0.5, z, s: 1.35, color: T.trayWhite });
    solid.push({ x: x0 + 0.35, y: yTop(x0 + 0.35) + 0.3, z, s: 0.5, color: T.pipeBlack });
    solid.push({ x: x0 + L - 0.35, y: yTop(x0 + L - 0.35) - 0.5, z, s: 1.35, color: T.trayWhite });
    solid.push({ x: x0 + L - 0.15, y: yTop(x0 + L - 0.35) - 0.9, z, s: 0.4, color: T.pipeBlack });

    // lettuce on a 20 cm lattice — net pot seated in the slot, rosette above
    for (let x = x0 + 1.9; x <= x0 + L - 1.9; x += 2.0) {
      const t = yTop(x);
      solid.push({ x, y: t + 0.02, z, s: 0.5, color: PALETTE.soilDark }); // hole
      solid.push({ x, y: t + 0.3, z, s: 0.6, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.25) }); // pot
      solid.push({
        x, y: t + 0.65, z, s: 0.85,
        color: weighted([[PALETTE.leafLight, 0.45], [PALETTE.leaf, 0.4], [PALETTE.leafYoung, 0.15]], rand()),
      });
      solid.push({
        x, y: t + 1.05, z, s: 0.55,
        color: rand() < 0.5 ? PALETTE.leafYoung : PALETTE.leafLight,
      });
      if (rand() < 0.4) solid.push({ x, y: t + 1.4, z, s: 0.4, color: PALETTE.leaf });
    }
  }

  // collector gutter under the low ends → bridge spigot → reservoir barrel
  for (let z = -3.9; z <= 3.9; z += 1.15)
    solid.push({ x: x0 + L + 0.35, y: 5.7, z, s: 1.05, color: T.trayWhite });
  solid.push({ x: x0 + L + 0.35, y: 5.85, z: 0, s: 0.6, color: mixColor(T.trayWhite, PALETTE.black, 0.2) }); // gutter drain
  solid.push({ x: x0 + L - 0.15, y: 5.7, z: 0, s: 0.9, color: T.pipeBlack }); // bridge into the drum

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

  // pump beside the barrel (indicator LED reads unlit-bright) + hose + main
  solid.push({ x: drumX - 3.4, y: 0.85, z: 2.8, s: 1.7, color: PALETTE.charcoal });
  solid.push({ x: drumX - 3.4, y: 1.8, z: 2.8, s: 1.8, color: T.galvDark });
  glow.push({ x: drumX - 4.0, y: 1.9, z: 2.4, s: 0.35, color: T.ledGreen });
  for (let z = 2.0; z >= 1.0; z -= 0.5)
    solid.push({ x: drumX - 2.2, y: 1.3, z, s: 0.45, color: T.pipeBlack });
  for (let y = 2.1; y <= 6.9; y += 0.8)
    solid.push({ x: drumX - 3.4, y, z: SUPPLY_Z, s: 0.55, color: T.pipeBlack }); // riser
  for (let x = drumX - 3.4; x >= x0 + 0.2; x -= 1.1)
    solid.push({ x, y: 6.9, z: SUPPLY_Z, s: 0.55, color: Math.floor(x) % 5 === 0 ? T.galvDark : T.pipeBlack });
  solid.push({ x: x0 + 0.1, y: 7.5, z: SUPPLY_Z, s: 0.55, color: T.pipeBlack }); // elbow up
  solid.push({ x: x0 - 0.1, y: 8.0, z: 3.4, s: 0.55, color: T.pipeBlack });
  // manifold across the channel heads with a nozzle into each gully
  for (let r2 = 0; r2 < nR; r2++) {
    const z = rowZ(r2);
    for (let zz = z - 0.6; zz <= z + 0.6; zz += 0.6)
      solid.push({ x: x0 - 0.3, y: 8.0, z: zz, s: 0.55, color: T.pipeBlack });
    solid.push({ x: x0 + 0.3, y: 7.8, z, s: 0.5, color: T.pipeBlack });
  }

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
// DWC raft pond — black HDPE liner form with a rolled lip, water with a real
// depth gradient, floating raft boards seated INTO the water with net pots
// and (optionally) lettuce, air-stone foam roiling at both end pockets, and
// a floating thermometer (#19, Cornell raft dims). `showPlants` (default
// true) toggles the decorative lettuce; the planner renders pass false so
// visible crops only come from saved plan planting, and the clean fixture
// stays under the 0.3 m net-pot height the World3D deck test pins.
// ---------------------------------------------------------------------------

export function makeDwcRaft({ wM = 2.4, dM = 1.2, showPlants = true }: { wM?: number; dM?: number; showPlants?: boolean } = {}): THREE.Object3D {
  const rand = rng(6401);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const W = Math.max(14, Math.round(wM * 10));
  const D = Math.max(10, Math.round(dM * 10));

  // --- liner: base skirt grounding into the floor, wall ring, rolled lip ---
  const linerTone = (): number =>
    weighted([[PALETTE.black, 0.5], [PALETTE.charcoal, 0.3], [PALETTE.stoneDark, 0.2]], rand());
  for (let ix = 0; ix < W / 2; ix++)
    for (const z of [-D / 2 + 1, D / 2 - 1]) {
      const x = -W / 2 + (ix + 0.5) * 2;
      solid.push({ x, y: 0.9, z, s: 2.1, color: linerTone() });
      solid.push({ x, y: 1.5, z, s: 2.05, color: linerTone() });
      solid.push({ x, y: 1.85, z, s: 2.2, color: linerTone() }); // rolled lip
    }
  for (let iz = 1; iz < D / 2; iz++)
    for (const x of [-W / 2 + 1, W / 2 - 1]) {
      const z = -D / 2 + (iz + 0.5) * 2;
      solid.push({ x, y: 0.9, z, s: 2.1, color: linerTone() });
      solid.push({ x, y: 1.5, z, s: 2.05, color: linerTone() });
      solid.push({ x, y: 1.85, z, s: 2.2, color: linerTone() });
    }
  // molded side ribs — darker vertical seams on the outer faces
  for (const rx of [-W / 2 + 5, 0, W / 2 - 5])
    for (const z of [-D / 2 + 1, D / 2 - 1])
      solid.push({ x: rx, y: 1.2, z, s: 2.3, color: mixColor(PALETTE.black, PALETTE.charcoal, 0.1) });

  // --- water: deep shadow center grading lighter toward the liner shelf ---
  const xIn = W / 2 - 2.05;
  const zIn = D / 2 - 2.05;
  for (let ix = 1; ix < W / 2 - 1; ix++)
    for (let iz = 1; iz < D / 2 - 1; iz++) {
      const x = -W / 2 + (ix + 0.5) * 2;
      const z = -D / 2 + (iz + 0.5) * 2;
      const t = Math.max(Math.abs(x) / xIn, Math.abs(z) / zIn); // 0 center → 1 wall
      let c: number;
      if (t < 0.3) c = mixColor(PALETTE.waterDeep, PALETTE.black, 0.32);
      else if (t < 0.62) c = mixColor(PALETTE.waterDeep, PALETTE.water, ((t - 0.3) / 0.32) * 0.55);
      else c = mixColor(PALETTE.water, T.waterEdge, 0.55);
      const r = rand();
      if (r < 0.12) c = waterGlint;
      else if (r < 0.2) c = PALETTE.waterLight;
      solid.push({ x, y: 1.3, z, s: 1.9, color: c });
    }

  // --- raft boards tile from the −x pocket, seams included, trimmed so the
  // ends leave open-water pockets where the air stones roil ---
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

  for (const board of boards)
    for (const row of boardRows) {
      // board deck: faint foam seams between cubes, waterline stain below
      for (let i = 0; i < board.nC; i++)
        for (let j = 0; j < row.nR; j++) {
          const bx2 = board.bx + i * 1.1;
          const bz2 = row.bz + j * 1.1;
          solid.push({
            x: bx2, y: 2.3, z: bz2, s: 1.04,
            color: rand() < 0.12 ? mixColor(T.trayWhite, PALETTE.gravel, 0.12) : T.trayWhite,
          });
          const edge = i === 0 || i === board.nC - 1 || j === 0 || j === row.nR - 1;
          if (edge)
            solid.push({ x: bx2, y: 1.95, z: bz2, s: 1.16, color: mixColor(T.trayWhite, PALETTE.water, 0.5) });
        }
      // net pots: hole glimpse of water, grey rim, pot body seating through
      const holePitch = board.nC <= 5 ? 1.65 : 2.2;
      const holeCols = Math.max(1, Math.floor(((board.nC - 1) * 1.1 - 0.55) / holePitch) + 1);
      for (let i = 0; i < holeCols; i++)
        for (let j = 0; j < 2; j++) {
          const hx = board.bx + 1.1 + i * holePitch;
          const hz = row.bz + 1.1 + j * 2.2;
          if (hx > board.bx + (board.nC - 1) * 1.1 - 0.55) continue;
          solid.push({ x: hx, y: 2.7, z: hz, s: 0.55, color: mixColor(PALETTE.waterDeep, PALETTE.black, 0.3) });
          solid.push({ x: hx, y: 2.5, z: hz, s: 0.6, color: mixColor(PALETTE.gravelDark, PALETTE.black, 0.3) });
          solid.push({ x: hx, y: 2.75, z: hz, s: 0.4, color: mixColor(PALETTE.gravel, PALETTE.stoneLight, 0.4) });
          if (showPlants) {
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

  // --- aeration: foam roils where the air stones break the surface ---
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
  for (const pc of pockets)
    for (const sz of stoneZs) {
      // roiling cluster: dense pale foam tumbling just above the waterline
      for (let b = 0; b < 7; b++) {
        const by = 2.3 + b * 0.06 + rand() * 0.15;
        solid.push({
          x: pc + (rand() - 0.5) * 1.2,
          y: Math.min(by, 2.62),
          z: sz + (rand() - 0.5) * 1.2,
          s: 0.3 + rand() * 0.3,
          color: weighted([[waterGlint, 0.4], [PALETTE.waterLight, 0.4], [PALETTE.white, 0.2]], rand()),
        });
      }
      // churn rings tint the water around the stone
      for (let ring = 1; ring <= 2; ring++)
        for (const [ox, oz] of [[ring * 1.1, 0], [-ring * 1.1, 0], [0, ring * 1.1], [0, -ring * 1.1]] as Array<[number, number]>)
          solid.push({ x: pc + ox, y: 1.3, z: sz + oz, s: 1.7, color: mixColor(PALETTE.water, PALETTE.waterLight, 0.5) });
    }

  // --- air line: pump on the floor beside the pond, hose arcing over the lip
  const pumpX = -W / 2 - 1.9;
  solid.push({ x: pumpX, y: 0.7, z: 0, s: 1.9, color: PALETTE.charcoal });
  solid.push({ x: pumpX, y: 1.6, z: 0, s: 2.0, color: T.galvDark });
  glow.push({ x: pumpX + 0.8, y: 1.7, z: 0.7, s: 0.3, color: T.ledGreen });
  for (const [hx, hy] of [[pumpX + 1.3, 1.8], [pumpX + 1.9, 2.3], [-W / 2 + 0.6, 2.75]] as Array<[number, number]>)
    solid.push({ x: hx, y: hy, z: 0, s: 0.42, color: T.pipeBlack });
  solid.push({ x: -W / 2 + 0.7, y: 2.2, z: 0, s: 0.42, color: T.pipeBlack }); // drop into the water
  solid.push({ x: -W / 2 + 0.8, y: 1.7, z: 0, s: 0.5, color: mixColor(PALETTE.gravel, PALETTE.charcoal, 0.4) }); // air stone

  // floating thermometer in the widest open-water pocket
  const thermoX = pockets[pockets.length - 1] + 0.6;
  solid.push({ x: thermoX, y: 2.15, z: 0.8, s: 0.55, color: wetBand }); // float ring
  solid.push({ x: thermoX, y: 2.45, z: 0.8, s: 0.4, color: T.trayWhite }); // stem
  solid.push({ x: thermoX, y: 2.7, z: 0.8, s: 0.4, color: PALETTE.flowerRed }); // dial

  return glow.length ? group2(solid, glow) : solidMesh(solid);
}
