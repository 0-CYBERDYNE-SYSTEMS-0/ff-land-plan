/**
 * Tunnel shells — hoophouse quonset tunnel + cold frame (A4, protected beds).
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C, plankTone, weighted } from '../../structures/shared';
import { T, paneMesh, solidMesh } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, riseBlocks, type ShellSpec } from './spec';

// ---------------------------------------------------------------------------
// Hoophouse — 3.2 m quonset hoop arcs on visible legs, translucent poly film,
// roll-up side crease, wooden end wall with a plain door, in-ground bed hint
// (A4). Gothic-ish profile: straight legs then a half-ellipse.
// ---------------------------------------------------------------------------

export function makeHoophouseShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5401);
  const solid: Voxel[] = [];
  const film: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Arch peak tracks the saved usable height when present; legs stay ~30%
  // of the peak (matching the default 10/32 ratio) and the roll-up crease
  // keeps its default ~41% share so the film still rolls open.
  const peakH = explicitHeightVoxels(spec, 6);
  const peak = peakH ?? Math.max(6, Math.round(32 * scale));
  const legH = peakH !== null ? Math.max(3, Math.round(peak * 0.31)) : Math.max(3, Math.round(10 * scale));
  const rollY = peakH !== null ? Math.max(4, Math.round(peak * 0.406)) : Math.max(4, Math.round(13 * scale));
  const prof = (x: number): number =>
    legH + (peak - legH) * Math.sqrt(Math.max(0, 1 - (x / hx) ** 2));
  // film block scale: big canvases need coarser cubes to stay in budget
  const st = wV * dV > 30000 ? 3 : 2;
  const rx = wV > 160 ? 2 : 1.2; // rib resolution
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(legH, st);

  // poly film skin hugging the arch; the near (+X) side is rolled up above
  // rollY so the interior reads through the open skirt
  for (let ix = 0; ix < gx.n; ix++) {
    const x = gx.at(ix);
    const yr = Math.round(prof(x) * 2) / 2;
    if (x > 0 && yr < rollY) continue; // rolled away below the roll bar
    for (let iz = 0; iz < gz.n; iz++)
      film.push({ x, y: yr, z: gz.at(iz), s: st * 1.18, color: PALETTE.polyFilm });
  }
  // far-side skirt: outermost columns run the film down to the baseboards
  for (let iy = 0; iy < gy.n; iy++)
    for (let iz = 0; iz < gz.n; iz++)
      film.push({
        x: -hx + st / 2, y: (iy + 0.5) * gy.sp, z: gz.at(iz),
        s: st * 1.18, color: PALETTE.polyFilm,
      });

  // roll-up crease signature: darker film band at roll height on the far side
  const xC = hx * Math.sqrt(Math.max(0, 1 - ((rollY - legH) / (peak - legH)) ** 2));
  const creaseS = Math.min(st * 1.3, Math.max(0.9, 2.6 * scale));
  const creaseX = -Math.min(xC, hx - creaseS / 2 + 0.45);
  for (let z = -hz + 2; z <= hz - 2; z += st * 1.6)
    film.push({ x: creaseX, y: rollY, z, s: creaseS, color: T.filmRoll });
  // roll bar tube + gathered film above it on the near side
  const rollBarX = Math.min(xC, hx - 0.3);
  for (let z = -hz + 2; z <= hz - 2; z += 3)
    solid.push({ x: rollBarX, y: rollY, z, s: 1.5, color: PALETTE.metalDark });
  for (let z = -hz + 3; z <= hz - 3; z += 6)
    film.push({ x: rollBarX - 0.6, y: rollY + 1.6, z, s: 2.0, color: T.filmRoll });

  // galvanized hoop ribs every ~1.2–1.5 m, on the full arch (ribs stay put
  // when the film rolls up — that's the read)
  const ribStep = Math.max(12, Math.round(dV / 14));
  const ribTone = (): number => (rand() < 0.35 ? mixColor(PALETTE.metal, PALETTE.metalDark, 0.35) : PALETTE.metal);
  for (let z = -hz + 4; z <= hz - 4; z += ribStep) {
    for (let x = -hx + 1; x <= hx - 1; x += rx)
      solid.push({ x, y: Math.round(prof(x) * 2) / 2 + 0.3, z, s: rx * 1.02, color: ribTone() });
    for (const lx of [-hx + 0.9, hx - 0.9])
      for (let y = 0.5; y <= prof(hx - 1); y += 1.2)
        solid.push({ x: lx, y, z, s: 1.15, color: ribTone() }); // visible hoop legs
  }

  // wooden baseboards pinning the skirt + ground pegs (centers clamped so
  // odd canvas sizes never push a block edge past the footprint)
  const boardZ = (z: number): number =>
    Math.max(-hz - 0.45 + 0.675, Math.min(z, hz + 0.45 - 0.675));
  for (let z = -hz; z <= hz; z += 2) {
    solid.push({ x: -hx + 0.7, y: 0.7, z: boardZ(z), s: 1.35, color: rand() < 0.25 ? C.postWood : mixColor(C.postWood, PALETTE.wood, 0.4) });
    solid.push({ x: hx - 0.7, y: 0.7, z: boardZ(z), s: 1.35, color: rand() < 0.25 ? C.postWood : mixColor(C.postWood, PALETTE.wood, 0.4) });
  }
  for (let z = -hz + 6; z <= hz - 6; z += 12)
    for (const px of [-hx + 0.1, hx - 0.1]) {
      solid.push({ x: px, y: 0.35, z, s: 1.1, color: weighted([[PALETTE.soilDark, 0.6], [PALETTE.soil, 0.4]], rand()) });
      solid.push({ x: px, y: 1.1, z, s: 0.4, color: PALETTE.metalDark });
    }

  // purlins + ridge tube tying the ribs together
  for (const px of [-hx * 0.62, -hx * 0.25, hx * 0.25, hx * 0.62])
    for (let z = -hz + 2; z <= hz - 2; z += 3)
      solid.push({ x: px, y: prof(px) + 0.25, z, s: 1.05, color: T.galvDark });
  for (let z = -hz; z <= hz; z += 3)
    solid.push({ x: 0, y: peak + 0.35, z: Math.max(-hz + 0.15, Math.min(z, hz - 0.15)), s: 1.2, color: T.galvDark });

  // wooden end wall at the far (-Z) gable, horizontal plank bands following
  // the arch, with a plain door cut to grade
  const ewSt = wV > 160 ? 2 : 1.5;
  const doorCut = Math.round(20 * scale);
  const doorTopY = Math.round(22 * scale);
  for (let x = -hx + 1.5; x <= hx - 1.5; x += ewSt) {
    const top = Math.round(prof(x));
    const inDoor = Math.abs(x) <= 3.2;
    for (let y = 1; y <= top; y += 2) {
      if (inDoor && y <= doorCut) continue;
      let c = plankTone(rand, C.plankWeathered, PALETTE.woodDark, PALETTE.plank);
      if (rand() < 0.08) c = mixColor(c, PALETTE.black, 0.18);
      solid.push({ x, y: y + 0.6, z: -hz + 1, s: 2.1, color: c });
    }
  }
  // gable arch trim boards at both ends
  for (const gz of [-hz + 0.6, hz - 0.6])
    for (let x = -hx + 1; x <= hx - 1; x += 1.4)
      solid.push({ x, y: prof(x) + 0.1, z: gz, s: 1.35, color: C.postWood });
  // plain door: vertical boards, cross rail, black handle (proud of the
  // plank wall but kept inside the footprint)
  if (wV >= 10) {
    for (let y = 1; y <= doorCut; y += 1.4)
      for (let x = -3; x <= 3; x += 1.4)
        solid.push({ x, y: y + 0.4, z: -hz + 0.25, s: 1.4, color: plankTone(rand, C.plankWeathered, PALETTE.woodDark, PALETTE.plank) });
    for (let x = -3.2; x <= 3.2; x += 1.2) solid.push({ x, y: doorCut * 0.6, z: -hz + 0.05, s: 0.9, color: C.postWood });
    solid.push({ x: 2.6, y: doorCut * 0.525, z: -hz - 0.1, s: 0.5, color: PALETTE.metalDark });
  }
  // near end stays open: just door-frame posts + header to silhouette the cut
  if (wV >= 10) {
    for (const dx of [-3.6, 3.6])
      for (let y = 1; y <= doorTopY; y += 1.4)
        solid.push({ x: dx, y, z: hz - 1.2, s: 1.4, color: C.postWood });
    for (let x = -3.6; x <= 3.6; x += 1.4)
      solid.push({ x, y: doorTopY + 0.6, z: hz - 1.2, s: 1.4, color: C.postWood });
  }

  // in-ground bed hint: two dithered soil strips running the length (block
  // scale grows with the canvas so huge tunnels stay inside the voxel budget)
  if (wV >= 26) {
    const bedSt = wV > 160 ? 4 : 2;
    for (const [b0, b1] of [[-0.55 * hx, -0.18 * hx], [0.18 * hx, 0.55 * hx]] as Array<[number, number]>)
      for (let x = b0; x <= b1; x += bedSt)
        for (let z = -hz + 4; z <= hz - 4; z += bedSt)
          solid.push({
            x, y: bedSt * 0.44, z, s: bedSt * 1.04,
            color: weighted([[PALETTE.soilDark, 0.45], [PALETTE.soil, 0.4], [PALETTE.mulch, 0.15]], rand()),
          });
  }

  return group([solidMesh(solid), paneMesh(film, 0.3, PALETTE.polyFilm)]);
}

// ---------------------------------------------------------------------------
// Cold frame — low timber body with a glazed, pitched lid. The shell stays
// shallow so the protected-bed archetype reads differently from a glasshouse.
// ---------------------------------------------------------------------------

export function makeColdFrameShell(spec: ShellSpec): THREE.Object3D {
  const solid: Voxel[] = [];
  const glass: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // The saved usable height drives the whole shallow profile: the timber
  // wall keeps its default ~45% share and the glazed lid rises
  // proportionally so the lid top lands on the requested height.
  const explicitH = explicitHeightVoxels(spec, 3);
  const wallH = explicitH !== null
    ? Math.max(1.5, Math.round(explicitH * 0.45))
    : Math.max(1.5, Math.round(4 * scale));
  const lidRise = explicitH !== null ? Math.max(1, explicitH - wallH) : 5 * scale;
  const lidHigh = wallH + lidRise;
  // lattice scale: the full-lid glazing grid needs coarser cubes on big
  // canvases to keep the merged geometry inside the ~25k voxel budget
  const st = wV * dV > 60000 ? 4 : wV * dV > 15000 ? 3 : 1.8;
  const wood = mixColor(PALETTE.wood, PALETTE.woodDark, 0.25);
  const woodCap = mixColor(wood, PALETTE.cream, 0.12);

  // Timber base, broken into blocks so the low structure has a clear scale.
  // Block centers clamp so no cube edge leaves the requested footprint by
  // more than ~half a voxel, whatever lattice step the canvas forced.
  const fitX = (x: number): number => Math.max(-hx - 0.45 + st / 2, Math.min(x, hx + 0.45 - st / 2));
  const fitZ = (z: number): number => Math.max(-hz - 0.45 + st / 2, Math.min(z, hz + 0.45 - st / 2));
  for (let x = -hx + 1; x < hx; x += st)
    for (let y = 0.8; y <= wallH; y += st)
      for (const z of [-hz + 0.45, hz - 0.45])
        solid.push({ x: fitX(x), y, z: fitZ(z), s: st, color: y >= wallH - 1 ? woodCap : wood });
  for (let z = -hz + 1; z < hz; z += st)
    for (let y = 0.8; y <= wallH; y += st)
      for (const x of [-hx + 0.45, hx - 0.45])
        solid.push({ x: fitX(x), y, z: fitZ(z), s: st, color: y >= wallH - 1 ? woodCap : wood });

  // Angled glazed lid: transparent panels follow the side rails from the low
  // front edge to the higher rear hinge line.
  const lidY = (x: number): number => wallH + 0.3 * lidRise + ((x + hx) / Math.max(1, wV)) * 0.7 * lidRise;
  for (let x = -hx + st / 2; x <= hx - st / 2; x += st)
    for (let z = -hz + st / 2; z <= hz - st / 2; z += st)
      glass.push({ x, y: lidY(x), z, s: st * 1.04, color: T.glassPane });
  for (let z = -hz + 0.5; z <= hz - 0.5; z += st * 1.4) {
    for (let x = -hx; x <= hx; x += st * 1.4)
      solid.push({ x, y: lidY(x) + 0.8, z, s: 0.9, color: PALETTE.metalDark });
  }
  for (let y = wallH - 0.2; y <= lidHigh; y += 1.5)
    solid.push({ x: -hx + 0.3, y, z: 0, s: 0.75, color: PALETTE.metal });
  solid.push({ x: hx - 0.3, y: wallH + 0.5, z: hz - 0.7, s: 0.7, color: PALETTE.metalDark });

  return group([solidMesh(solid), paneMesh(glass, 0.28, T.glassPane)]);
}
