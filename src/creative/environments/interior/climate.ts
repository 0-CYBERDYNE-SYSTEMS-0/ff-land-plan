/**
 * Climate + utility equipment — flex duct runs, dehumidifier, controller
 * panel, fabric pots. (Split from the former monolithic interior.ts — see
 * interior/index.ts for the shared construction language: 1 voxel = 10 cm,
 * ground plane y = 0, seeded rng only, PALETTE-derived tones, fresh meshes.)
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { C, weighted } from '../../structures/shared';
import { T, disc, glowMesh, solidMesh } from '../kit';

// --- climate-local tones (module-scope, PALETTE-derived; kit stays frozen) ---
const ductSilver = T.ductLight;
const ductSheen = mixColor(PALETTE.metal, PALETTE.white, 0.5);
const ductShade = mixColor(PALETTE.metal, PALETTE.metalDark, 0.4);
const ductBand = mixColor(PALETTE.metalDark, PALETTE.black, 0.3);
const wrapFoil = mixColor(T.ductLight, PALETTE.white, 0.55);
const wrapSeam = mixColor(PALETTE.metal, PALETTE.gravelDark, 0.5);
const galv = T.galvDark;
const slotDark = T.panelSeam;
const casePlastic = C.frameWhite;
const caseShade = mixColor(C.frameWhite, PALETTE.gravelDark, 0.4);
const stripeBlue = mixColor(T.drumBlue, PALETTE.water, 0.25);
const ledAmberDim = mixColor(PALETTE.flowerOrange, PALETTE.black, 0.25);
const ledRedDark = mixColor(PALETTE.flowerRed, PALETTE.black, 0.6);
const screenDim = mixColor(PALETTE.glass, PALETTE.black, 0.6);
const screenText = mixColor(T.screenGlow, PALETTE.metalDark, 0.2);
const screenLit = mixColor(T.screenGlow, PALETTE.white, 0.3);
const feltDark = mixColor(PALETTE.black, PALETTE.charcoal, 0.35);
const feltMid = PALETTE.charcoal;
const feltLight = mixColor(PALETTE.charcoal, PALETTE.metalDark, 0.5);
const stitch = mixColor(PALETTE.charcoal, PALETTE.gravel, 0.5);
const soilTone = (r: number): number =>
  weighted([[PALETTE.soilDark, 0.55], [PALETTE.soil, 0.35], [PALETTE.soilLight, 0.1]], r);

// ---------------------------------------------------------------------------
// Flex duct run — silver segmented tube with an insulated wrap section, band
// clamps at every joint, hanger straps terminating in bolted ceiling collar
// plates, a damper lever near the wall louver plate (front = +Z)
// ---------------------------------------------------------------------------

export function makeDuctRun({ wM = 2 }: { wM?: number } = {}): THREE.Object3D {
  const L = Math.max(10, Math.round(wM * 10));
  const solid: Voxel[] = [];
  const R = 1.5; // bare flex-duct radius
  const RW = 1.85; // insulated wrap radius (slightly fatter silhouette)
  const mouthX = -L / 2 + 1.6;
  const throatX = L / 2 - 1.6;
  const insul0 = -L * 0.2; // insulated span sits left of centre so the bare
  const insul1 = L * 0.08; // silver run still dominates the read

  const radiusAt = (x: number): number => (x >= insul0 && x <= insul1 ? RW : R);
  const ringDots = (x: number, rad: number, s: number, tone: (i: number) => number): void => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      solid.push({ x, y: Math.sin(a) * rad, z: Math.cos(a) * rad, s, color: tone(i) });
    }
  };

  // segmented flex rings: foil-wrap section reads fatter + seamed, bare
  // section carries a baked sun-side sheen and belly shadow
  for (let x = mouthX; x <= throatX; x += 1.15) {
    const r = radiusAt(x);
    const wrap = r > R + 0.1;
    ringDots(x + 0.575, r, r * 0.8, (i) => {
      if (wrap) return i % 2 === 0 ? wrapFoil : wrapSeam;
      const sy = Math.sin((i / 10) * Math.PI * 2);
      if (sy > 0.6) return ductSheen;
      if (sy < -0.6) return ductShade;
      return i % 3 === 1 ? ductShade : ductSilver;
    });
  }

  // band clamps pinning the joints (mouth, wrap edges, throat)
  for (const bx of [mouthX, insul0 - 0.35, insul1 + 0.35, throatX]) {
    const r = radiusAt(bx) + 0.22;
    for (const off of [-0.2, 0.2]) ringDots(bx + off, r, r * 0.85, () => ductBand);
  }

  // hanger straps: saddle band around the duct, flat strap rising to a
  // bolted ceiling collar plate — the plate makes the attachment read instead
  // of straps trailing into the dollhouse's absent ceiling
  const strapTop = 5.9;
  const strapMetal = mixColor(PALETTE.metalDark, PALETTE.metal, 0.15);
  for (const sx of [-L / 2 + 3.4, L * 0.02, L / 2 - 3.4]) {
    const r = radiusAt(sx);
    ringDots(sx, r + 0.2, (r + 0.2) * 0.8, () => strapMetal);
    for (let y = r + 0.8; y <= strapTop; y += 0.42)
      solid.push({ x: sx, y, z: 0, s: 0.46, color: strapMetal });
    for (let dx = -1.1; dx <= 1.1; dx += 0.78)
      for (let dz = -1.1; dz <= 1.1; dz += 0.78)
        solid.push({ x: sx + dx, y: strapTop + 0.22, z: dz, s: 0.82, color: galv });
    for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as Array<[number, number]>)
      solid.push({ x: sx + dx, y: strapTop + 0.72, z: dz, s: 0.3, color: ductBand });
  }

  // damper shaft + lever with a red grip knob (regulator lives near the wall)
  const dx0 = throatX - 3.4;
  solid.push({ x: dx0, y: 0.3, z: R + 0.6, s: 0.42, color: ductBand });
  for (const [ly, lz] of [[0.9, R + 0.75], [1.32, R + 0.9], [1.74, R + 1.0]] as Array<[number, number]>)
    solid.push({ x: dx0, y: ly, z: lz, s: 0.38, color: PALETTE.metal });
  solid.push({ x: dx0, y: 2.1, z: R + 1.05, s: 0.52, color: C.barnRed });

  // open mouth: collar rings + dark bore so the cut end reads as a duct opening
  for (const off of [-0.15, 0.15]) ringDots(mouthX + off - 0.45, R + 0.1, 0.95, () => ductShade);
  for (let dy = -1.05; dy <= 1.05; dy += 0.52)
    for (let dz = -1.05; dz <= 1.05; dz += 0.52)
      if (dy * dy + dz * dz <= 1.15 * 1.15)
        solid.push({ x: mouthX - 0.5, y: dy, z: dz, s: 0.56, color: slotDark });

  // throat shrink rings onto the wall louver plate: framed plate, angled
  // slats stepping proud (louver blade read), corner bolts
  for (const [tx, tr] of [[L / 2 - 0.4, 1.3], [L / 2 + 0.15, 1.15]] as Array<[number, number]>) {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      solid.push({ x: tx, y: Math.sin(a) * tr, z: Math.cos(a) * tr, s: tr * 0.9, color: ductShade });
    }
  }
  for (let dy = -1.8; dy <= 1.8; dy += 0.9)
    for (let dz = -1.8; dz <= 1.8; dz += 0.9)
      solid.push({ x: L / 2 + 0.1, y: dy, z: dz, s: 0.92, color: galv });
  for (let si = 0; si < 4; si++)
    for (let dz = -1.5; dz <= 1.5; dz += 0.75)
      solid.push({ x: L / 2 + 0.55 + si * 0.1, y: -1.35 + si * 0.9, z: dz, s: 0.62, color: si % 2 === 0 ? ductSilver : ductShade });
  for (const [dy, dz] of [[-1.85, -1.85], [1.85, -1.85], [-1.85, 1.85], [1.85, 1.85]] as Array<[number, number]>)
    solid.push({ x: L / 2 + 0.7, y: dy, z: dz, s: 0.3, color: ductBand });

  return solidMesh(solid);
}

// ---------------------------------------------------------------------------
// Dehumidifier — floor unit on castors: dark control fascia with dial + LED
// stack, brand stripe, front louver field, side intakes, translucent pull-out
// bucket with water + MAX fill line, condensate hose to a floor drain grate
// (front = +Z)
// ---------------------------------------------------------------------------

export function makeDehumidifier(): THREE.Object3D {
  const rand = rng(6701);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const bucket: Voxel[] = [];

  // castors + recessed plinth — the case sits INTO its base, wheels kiss grade
  for (const [wx, wz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]] as Array<[number, number]>) {
    solid.push({ x: wx, y: 0.95, z: wz, s: 0.4, color: slotDark });
    solid.push({ x: wx, y: 0.35, z: wz, s: 0.62, color: PALETTE.black });
  }
  for (let x = -1.4; x <= 1.4; x += 0.7)
    for (let z = -1.4; z <= 1.4; z += 0.7)
      solid.push({ x, y: 0.85, z, s: 0.72, color: caseShade });

  // case shell (closed on all faces, hollow core) with skirting band, darker
  // corner seams and a top cap course
  const xs = [-1.9, -0.95, 0, 0.95, 1.9];
  const ys = [1.0, 1.95, 2.9, 3.85, 4.8, 5.75];
  const zs = [-1.9, -0.95, 0, 0.95, 1.9];
  const atEdge = (v: number[], i: number): boolean => i === 0 || i === v.length - 1;
  for (let ix = 0; ix < xs.length; ix++)
    for (let iy = 0; iy < ys.length; iy++)
      for (let iz = 0; iz < zs.length; iz++) {
        if (!atEdge(xs, ix) && !atEdge(ys, iy) && !atEdge(zs, iz)) continue;
        const x = xs[ix], y = ys[iy], z = zs[iz];
        let tone = rand() < 0.14 ? caseShade : casePlastic;
        if (y < 1.9) tone = mixColor(casePlastic, PALETTE.gravelDark, 0.32);
        if (Math.abs(x) === 1.9 && Math.abs(z) === 1.9) tone = mixColor(tone, PALETTE.gravelDark, 0.3);
        if (iy === ys.length - 1) tone = mixColor(casePlastic, PALETTE.gravelDark, 0.22);
        solid.push({ x, y, z, s: 0.95, color: tone });
      }

  // top exhaust grille, rear half, proud slats over the cap
  for (let x = -1.5; x <= 1.5; x += 0.75) {
    solid.push({ x, y: 6.35, z: -0.9, s: 0.55, color: slotDark });
    solid.push({ x, y: 6.3, z: -0.15, s: 0.55, color: mixColor(slotDark, casePlastic, 0.3) });
  }

  // control fascia slab with dial, pointer notch and an LED stack (green ON,
  // amber standby, dark unlit fault)
  for (let x = -1.4; x <= 1.4; x += 0.7)
    for (let y = 4.5; y <= 5.5; y += 0.5)
      solid.push({ x, y, z: 2.55, s: 0.66, color: mixColor(slotDark, PALETTE.charcoal, 0.4) });
  solid.push({ x: 0.95, y: 5.0, z: 3.0, s: 0.9, color: PALETTE.metal });
  solid.push({ x: 0.95, y: 5.0, z: 3.35, s: 0.6, color: ductSheen });
  solid.push({ x: 0.95, y: 5.32, z: 3.5, s: 0.28, color: slotDark });
  glow.push({ x: -0.95, y: 5.45, z: 3.0, s: 0.3, color: T.ledGreen });
  glow.push({ x: -0.95, y: 5.1, z: 3.0, s: 0.3, color: ledAmberDim });
  solid.push({ x: -0.95, y: 4.75, z: 3.0, s: 0.3, color: ledRedDark });

  // brand stripe across the front with a pixel wordmark
  for (let x = -1.9; x <= 1.9; x += 0.7)
    solid.push({ x, y: 4.0, z: 2.45, s: 0.6, color: stripeBlue });
  for (let x = -0.8; x <= 0.2; x += 0.5)
    solid.push({ x, y: 4.05, z: 2.8, s: 0.22, color: slotDark });

  // front intake field: horizontal louver rows — light rib with a dark shadow
  // gap beneath, evenly spaced (no checker noise)
  for (let y = 2.35; y <= 3.55; y += 0.6) {
    for (let x = -1.5; x <= 1.5; x += 0.75)
      solid.push({ x, y, z: 2.5, s: 0.6, color: mixColor(casePlastic, PALETTE.white, 0.25) });
    for (let x = -1.5; x <= 1.5; x += 0.75)
      solid.push({ x, y: y - 0.28, z: 2.42, s: 0.42, color: slotDark });
  }

  // side intake slots: three clean vertical slots per cheek
  for (const sx of [-2.3, 2.3])
    for (const sz of [-0.9, 0, 0.9])
      for (let y = 3.0; y <= 5.4; y += 0.5)
        solid.push({ x: sx, y, z: sz, s: 0.5, color: mixColor(slotDark, PALETTE.black, 0.3) });

  // pull-out bucket: solid translucent-look shell, lower half tinted as the
  // water body (voxel water-level read), MAX fill ticks + grab handle
  const bx = [-1.35, -0.45, 0.45, 1.35];
  const by = [1.0, 1.75, 2.5];
  const bz = [1.7, 2.4, 3.1];
  for (let i = 0; i < bx.length; i++)
    for (let j = 0; j < by.length; j++)
      for (let k = 0; k < bz.length; k++) {
        if (!atEdge(bx, i) && !atEdge(by, j) && !atEdge(bz, k)) continue;
        const watery = by[j] < 1.75;
        bucket.push({
          x: bx[i], y: by[j], z: bz[k], s: 0.8,
          color: watery ? mixColor(PALETTE.waterDeep, PALETTE.black, 0.1) : mixColor(PALETTE.glassDim, PALETTE.white, 0.2),
        });
      }
  for (let x = -0.9; x <= 0.9; x += 0.45)
    solid.push({ x, y: 2.0, z: 3.55, s: 0.28, color: PALETTE.woolWhite });
  for (const hx of [-1.1, 1.1])
    solid.push({ x: hx, y: 2.9, z: 3.3, s: 0.4, color: PALETTE.metalDark });
  for (let x = -1.1; x <= 1.1; x += 0.45)
    solid.push({ x, y: 3.15, z: 3.3, s: 0.36, color: PALETTE.metalDark });

  // condensate hose down the back-left cheek, running the floor into a
  // set-in drain grate (hose skin never leaves the ground plane)
  solid.push({ x: -2.4, y: 1.5, z: 0.9, s: 0.5, color: PALETTE.black });
  solid.push({ x: -2.9, y: 0.9, z: 1.0, s: 0.5, color: PALETTE.black });
  for (let x = -3.4; x >= -6.0; x -= 0.55)
    solid.push({ x, y: 0.3, z: 1.05 + (3.4 - x) * 0.08, s: 0.55, color: PALETTE.black });
  for (let dx = -1.1; dx <= 1.1; dx += 0.75)
    for (let dz = -1.1; dz <= 1.1; dz += 0.75)
      solid.push({ x: -7.2 + dx, y: 0.15, z: 1.5 + dz, s: 0.8, color: T.concreteLight });
  for (let dx = -0.75; dx <= 0.75; dx += 0.75)
    for (let dz = -1.1; dz <= 1.1; dz += 0.55)
      solid.push({ x: -7.2 + dx, y: 0.32, z: 1.5 + dz, s: 0.4, color: slotDark });
  for (const [dx, dz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]] as Array<[number, number]>)
    solid.push({ x: -7.2 + dx, y: 0.45, z: 1.5 + dz, s: 0.26, color: PALETTE.metal });

  return group([solidMesh(solid), glowMesh(glow), solidMesh(bucket)]);
}

// ---------------------------------------------------------------------------
// Controller panel — wall-mounted controller: bolted backplate, charcoal
// enclosure with bezel, glowing screen UI (header, telemetry rows, bar
// graph), status LED stack, buttons, conduit runs to a junction box with
// clamps (front = +Z)
// ---------------------------------------------------------------------------

export function makeControllerPanel(): THREE.Object3D {
  const rand = rng(6902);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];

  // wall backplate: the enclosure, conduit and junction box all land on it
  for (let x = -1.8; x <= 1.8; x += 0.9)
    for (let y = -2.4; y <= 2.7; y += 0.9)
      solid.push({ x, y, z: -0.3, s: 0.85, color: rand() < 0.2 ? mixColor(galv, PALETTE.gravelDark, 0.3) : galv });
  for (const [bx, by] of [[-1.8, 2.7], [1.8, 2.7], [-1.8, -2.4], [1.8, -2.4]] as Array<[number, number]>)
    solid.push({ x: bx, y: by, z: 0.2, s: 0.3, color: ductSheen });

  // enclosure shell: charcoal body, lighter bezel course on the front face
  const exs = [-1.35, -0.45, 0.45, 1.35];
  const eys = [-1.5, -0.75, 0, 0.75, 1.5];
  const ezs = [0.0, 0.55, 1.1];
  const atEdge = (v: number[], i: number): boolean => i === 0 || i === v.length - 1;
  for (let ix = 0; ix < exs.length; ix++)
    for (let iy = 0; iy < eys.length; iy++)
      for (let iz = 0; iz < ezs.length; iz++) {
        if (!atEdge(exs, ix) && !atEdge(eys, iy) && !atEdge(ezs, iz)) continue;
        let tone = rand() < 0.18 ? mixColor(PALETTE.charcoal, PALETTE.black, 0.4) : PALETTE.charcoal;
        if (iz === ezs.length - 1) tone = mixColor(PALETTE.charcoal, PALETTE.metal, 0.25);
        solid.push({ x: exs[ix], y: eys[iy], z: ezs[iz], s: 0.85, color: tone });
      }

  // proud bezel lip framing the screen field
  for (let x = -1.25; x <= 1.25; x += 0.5) {
    solid.push({ x, y: -0.65, z: 1.6, s: 0.45, color: PALETTE.metalDark });
    solid.push({ x, y: 1.35, z: 1.6, s: 0.45, color: PALETTE.metalDark });
  }
  for (let y = -0.35; y <= 1.1; y += 0.45) {
    solid.push({ x: -1.25, y, z: 1.6, s: 0.45, color: PALETTE.metalDark });
    solid.push({ x: 1.25, y, z: 1.6, s: 0.45, color: PALETTE.metalDark });
  }

  // screen: dim glass field with lit UI rows — header bar, telemetry text,
  // bar-graph foot with ascending green bars, one hot status pixel
  const rows = [1.05, 0.75, 0.45, 0.15, -0.15, -0.45];
  for (let ri = 0; ri < rows.length; ri++)
    for (let gx = -1.0; gx <= 1.0; gx += 0.4) {
      let tone = screenDim;
      if (ri === 0) tone = gx > -0.2 && gx < 0.2 ? screenLit : screenText;
      else if (ri === 1 || ri === 2) tone = (Math.round(gx * 5) + ri) % 3 === 0 ? screenDim : screenText;
      else if (ri >= 4) {
        const col = Math.round((gx + 1) / 0.5);
        if (col % 2 === 1) tone = ri === 5 || (ri === 4 && col > 3) ? T.ledGreen : screenDim;
      }
      glow.push({ x: gx, y: rows[ri], z: 1.6, s: 0.42, color: tone });
    }

  // status LED stack on the bezel: green run lamp, amber standby, dark fault
  glow.push({ x: 1.3, y: 0.9, z: 1.62, s: 0.34, color: T.ledGreen });
  glow.push({ x: 1.3, y: 0.5, z: 1.62, s: 0.34, color: ledAmberDim });
  solid.push({ x: 1.3, y: 0.1, z: 1.62, s: 0.34, color: ledRedDark });

  // button row: metal, red STOP, metal
  solid.push({ x: -0.8, y: -1.1, z: 1.6, s: 0.5, color: PALETTE.metalDark });
  solid.push({ x: 0, y: -1.1, z: 1.6, s: 0.5, color: C.barnRed });
  solid.push({ x: 0.8, y: -1.1, z: 1.6, s: 0.5, color: ductSheen });

  // galvanized conduit up to a junction box, clamped at two heights
  for (let y = 1.8; y <= 3.9; y += 0.52)
    solid.push({ x: -0.9, y, z: 0.35, s: 0.5, color: galv });
  for (const cy of [2.2, 3.3]) {
    solid.push({ x: -0.9, y: cy, z: 0.35, s: 0.8, color: ductShade });
    solid.push({ x: -0.9, y: cy, z: 0.85, s: 0.26, color: ductSheen });
  }
  const jxs = [-1.5, -0.9, -0.3];
  const jys = [4.0, 4.6, 5.2];
  const jzs = [0.0, 0.7];
  for (let i = 0; i < jxs.length; i++)
    for (let j = 0; j < jys.length; j++)
      for (let k = 0; k < jzs.length; k++) {
        if (!atEdge(jxs, i) && !atEdge(jys, j)) continue;
        solid.push({ x: jxs[i], y: jys[j], z: jzs[k], s: 0.62, color: k === jzs.length - 1 ? mixColor(PALETTE.charcoal, PALETTE.metal, 0.2) : PALETTE.charcoal });
      }
  solid.push({ x: -0.9, y: 4.6, z: 1.05, s: 0.26, color: ductSheen });

  // second conduit dropping to the floor duct, clamp + coupling at the end
  for (let y = -1.9; y >= -3.3; y -= 0.52)
    solid.push({ x: 0.9, y, z: 0.35, s: 0.5, color: galv });
  solid.push({ x: 0.9, y: -2.5, z: 0.35, s: 0.8, color: ductShade });
  solid.push({ x: 0.9, y: -3.55, z: 0.35, s: 0.7, color: ductShade });

  return group([solidMesh(solid), glowMesh(glow)]);
}

// ---------------------------------------------------------------------------
// Fabric pot — black felt grow bag: rolled rim cuff, tapered bulging wall
// with a stitched seam, loop handles, soil mounded above the rim with clods,
// flared foot kissing grade (crop seating heights pinned by env-grow-tent)
// ---------------------------------------------------------------------------

export function makeFabricPot({ size = 1 }: { size?: number } = {}): THREE.Object3D {
  const rand = rng(7001 + Math.round(size * 10));
  const solid: Voxel[] = [];
  const r = 2.4 * size;
  const H = 3.6 * size;

  // felt wall: two-tone dither, gentle mid bulge, flared foot course
  const rings = Math.max(4, Math.round(H / 0.8));
  const wallR = (t: number): number => r * (0.84 + 0.16 * t) * (1 + Math.sin(t * Math.PI) * 0.05) + (t === 0 ? 0.12 : 0);
  for (let ri = 0; ri <= rings; ri++) {
    const t = ri / rings;
    const y = t * (H - 1.2) + 0.45;
    for (let a = 0; a < 14; a++) {
      const ang = (a / 14) * Math.PI * 2;
      const roll = rand();
      const tone = roll < 0.3 ? feltDark : roll < 0.42 ? feltLight : feltMid;
      solid.push({ x: Math.cos(ang) * wallR(t), y, z: Math.sin(ang) * wallR(t), s: 1.25, color: tone });
    }
  }

  // rolled rim: proud cuff rings catching the light
  for (const [ry, rr] of [[H - 0.55, r + 0.24], [H - 0.2, r + 0.3]] as Array<[number, number]>) {
    for (let a = 0; a < 14; a++) {
      const ang = (a / 14) * Math.PI * 2;
      solid.push({ x: Math.cos(ang) * rr, y: ry, z: Math.sin(ang) * rr, s: 1.15, color: ry > H - 0.4 ? feltLight : feltMid });
    }
  }

  // factory seam down the +X face: proud felt seam column with tie stitches
  for (let y = 0.9; y <= H - 1.0; y += 0.55) {
    const t = (y - 0.45) / (H - 1.2);
    const sr = wallR(Math.max(0, Math.min(1, t))) + 0.12;
    solid.push({ x: sr, y, z: 0, s: 0.5, color: feltDark });
    if (Math.round(y * 4) % 2 === 0) {
      solid.push({ x: sr + 0.2, y: y + 0.24, z: 0.4, s: 0.28, color: stitch });
      solid.push({ x: sr + 0.2, y: y + 0.24, z: -0.4, s: 0.28, color: stitch });
    }
  }

  // grab loops: strap arcs rising just above the rim on both Z cheeks
  for (const hz of [1, -1]) {
    for (const [ly, lo] of [[H - 1.25, r * 0.9], [H - 0.7, r + 0.3], [H - 0.15, r + 0.6], [H + 0.4, r + 0.62]] as Array<[number, number]>) {
      solid.push({ x: 0, y: ly, z: hz * lo, s: 0.55, color: feltDark });
    }
    solid.push({ x: 0, y: H + 0.4, z: hz * (r + 0.42), s: 0.55, color: feltLight });
  }

  // soil: stepped mound — fill under the rim, mid cone, crown just proud of
  // the cuff, embedded clods (top within ~0.3 of the pre-craft seating height)
  const soilFill = (y: number, rad: number, s: number): void =>
    disc(solid, 0, 0, y, rad, s, () => soilTone(rand()));
  soilFill(H - 1.0, r * 0.95, 0.95);
  soilFill(H - 0.45, r * 0.8, 0.9);
  soilFill(H - 0.05, r * 0.5, 0.85);
  soilFill(H + 0.15, r * 0.3, 0.8);
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const rad = rand() * r * 0.45;
    solid.push({
      x: Math.cos(a) * rad, y: H + 0.1 + rand() * 0.15, z: Math.sin(a) * rad,
      s: 0.4, color: rand() < 0.5 ? PALETTE.gravelDark : PALETTE.gravel,
    });
  }

  // foot course + soil dust so the bag visibly kisses the ground plane
  for (let a = 0; a < 14; a++) {
    const ang = (a / 14) * Math.PI * 2;
    solid.push({ x: Math.cos(ang) * (r * 0.86 + 0.15), y: 0.28, z: Math.sin(ang) * (r * 0.86 + 0.15), s: 1.2, color: feltDark });
  }
  for (let i = 0; i < 7; i++) {
    const a = rand() * Math.PI * 2;
    const rad = r * (0.95 + rand() * 0.3);
    solid.push({
      x: Math.cos(a) * rad, y: 0.15, z: Math.sin(a) * rad,
      s: 0.35, color: weighted([[PALETTE.soilDark, 0.6], [PALETTE.soil, 0.4]], rand()),
    });
  }

  return solidMesh(solid);
}
