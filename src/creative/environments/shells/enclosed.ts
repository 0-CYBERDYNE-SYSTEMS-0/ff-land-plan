/**
 * Enclosed room shells — grow tent + indoor grow room (A6/A7). Open-topped
 * dollhouse enclosures; equipment is separate placed assets.
 * (Split from the former monolithic shells.ts — see shells/index.ts.)
 *
 * Craft notes (flagship overhaul, round 3): light is GRADED, never painted
 * on — the tent's foil wash is luminance-weighted by distance from the
 * hanging lamp (near-white warm core dying to dusty mauve at the corners),
 * the bulb reads as a stepped halo bloom, and warm vertex tints lift the
 * foil field and floor pool around the lamp. Crinkle is GEOMETRIC: foil
 * columns stand proud or press in so face shading does the work tone
 * cannot. The indoor reflector panels are one continuous specular sheet
 * (block ≥ pitch, no grid gaps) with a white-hot core streak, stepped
 * falloff rows and a slim dark fixture bar above each panel; the curtain
 * carries separated crest/valley values with a mid-tone fabric dither; a
 * pale skirting course closes the plan footprint into a room. All
 * emissive reads are unlit `glowMesh` vertex colors — never lights.
 */
import * as THREE from 'three';
import { PALETTE, Voxel, group, mixColor, rng } from '@/creative/voxel';
import { T, solidMesh, glowMesh, type Rand } from '../kit';
import { explicitHeightVoxels, shellVoxels, spanBlocks, riseBlocks, type ShellSpec } from './spec';

// ---------------------------------------------------------------------------
// Local tones — derived from PALETTE/kit at load (deterministic, no runtime
// branching): crinkled foil family, blackout canvas family, curtain folds,
// room trim.
// ---------------------------------------------------------------------------

// reflective foil: ONE silver material family pushed to ≥2 crease value
// steps — bright crests, deep valleys — so the lining reads as crumpled
// foil, not smooth glass
const foilField = mixColor(T.mylar, PALETTE.white, 0.3);
const foilMid = mixColor(T.mylar, T.mylarSeam, 0.4);
const foilValley = mixColor(T.mylar, PALETTE.metalDark, 0.45);
const foilSeam = mixColor(T.mylarSeam, PALETTE.white, 0.28);
const foilCatch = mixColor(T.mylarSeam, PALETTE.white, 0.55);
const foilFrame = mixColor(T.mylarSeam, PALETTE.white, 0.4);
const foilTape = mixColor(PALETTE.white, PALETTE.cream, 0.35);

// blackout canvas: dark fabric field with visible fold crests, deep valleys
// and a clearly LIGHTER seam/webbing family so hem + straps read at distance
const canvasField = T.canvas;
const canvasFold = mixColor(T.canvasBand, PALETTE.metalDark, 0.18);
const canvasDeep = mixColor(T.canvas, PALETTE.black, 0.45);
const canvasSeam = mixColor(T.canvasBand, PALETTE.wool, 0.22);
const canvasWeb = mixColor(canvasSeam, PALETTE.metalDark, 0.3);

// curtain folds: crest lifted well clear of the valley so the sheet squints
// as fabric, not a hole (r10: valley lifted further — the near-black wide
// bands read as holes on the tent mouth, CRIT-R9 face defect)
const curCrest = mixColor(canvasSeam, PALETTE.wool, 0.8);
const curField = mixColor(T.canvas, canvasFold, 0.5);
const curValley = mixColor(PALETTE.black, T.canvas, 0.5);
const curCrease = mixColor(curField, curCrest, 0.55);

// painted-room + door hardware tones
const railTrim = mixColor(T.paintTrim, PALETTE.wool, 0.35);
const outletPlate = mixColor(PALETTE.woolWhite, PALETTE.cream, 0.35);
// W2-R8: the zipper column was the loudest object in the widened mouth —
// two palette steps down so the light event frames it, not the reverse
const zipperTrack = mixColor(PALETTE.metal, PALETTE.white, 0.08);
const pipeBright = mixColor(PALETTE.metal, PALETTE.white, 0.2);

/** Push one block on a wall sheet: `axis` is the fixed wall normal, `off`
 *  displaces into the room (both owned walls face the room along +fixed). */
function pushAt(
  list: Voxel[],
  axis: 'x' | 'z',
  fixed: number,
  along: number,
  y: number,
  off: number,
  s: number,
  color: number,
): void {
  list.push({
    x: axis === 'z' ? along : fixed + off,
    y,
    z: axis === 'z' ? fixed + off : along,
    s,
    color,
  });
}

/**
 * Contiguous crinkled-foil lining sheet on one wall. VERTICAL ORDER: every
 * column's crease state is decided ONCE (fixed-period wave) and carries a
 * GEOMETRIC offset — crests stand proud, valleys press in — so the crinkle
 * reads through face shading, not tone alone. Every 7th column is a proud
 * brighter taped seam with cross-tabs. The lamp wash is GRADED: wash row
 * and warm field tints are weighted by distance from `lampAlong` (near-
 * white warm core at the lamp, dusty mauve at the wall ends) so the band
 * gains and loses brightness. Column count caps for the vertex budget.
 */
function foilWall(
  out: Voxel[],
  glow: Voxel[],
  rand: Rand,
  axis: 'x' | 'z',
  fixed: number,
  along0: number,
  along1: number,
  y0: number,
  y1: number,
  lampAlong: number,
  warmScale: number,
): void {
  const span = along1 - along0;
  if (span <= 0 || y1 <= y0) return;
  const cols = Math.max(3, Math.min(150, Math.round(span / 2)));
  const sp = span / cols;
  const step = Math.max(2, sp);
  const rows = Math.max(1, Math.floor((y1 - y0) / step));
  const proud = sp * 0.52;
  const topY = y0 + (rows - 1) * step;
  const lampIx = Math.round((lampAlong - along0) / sp);
  // wash fade target is the foil field itself — the band dies INTO the
  // sheet at the wall ends instead of hard-cutting
  const baseFade = mixColor(foilField, T.glowWarm, 0.22);
  const washCore = mixColor(T.glowWarm, PALETTE.white, 0.5);
  for (let ix = 0; ix < cols; ix++) {
    const along = along0 + (ix + 0.5) * sp;
    const wave = Math.sin(ix * 0.78 + 0.6); // fixed crease period, per column
    const seam = ix % 7 === 3; // taped seam cadence
    const crestCol = !seam && wave > 0.45;
    const valleyCol = !seam && wave < -0.45;
    const colOff = seam ? 0.3 : crestCol ? 0.22 : valleyCol ? -0.2 : 0;
    // graded wash weight: near the lamp the sheet glows, at the ends it dies
    const t = Math.max(0, 1 - Math.abs(along - lampAlong) / (span * 0.62)) * warmScale;
    const t2 = t * t;
    for (let iy = 0; iy <= rows; iy++) {
      const y = y0 + iy * step;
      let c: number;
      if (seam) c = foilSeam;
      else {
        c = wave > 0.45 ? foilField : rand() < 0.7 ? foilField : foilMid;
        if (valleyCol && rand() < 0.2) c = foilValley;
        // warm vertex tint upper-center: the foil visibly lifts near the lamp
        const wy = Math.max(0, (y - y0) / (topY - y0 + 0.001));
        const w = t2 * wy * 0.5;
        if (w > 0.02) c = mixColor(c, T.glowWarm, w);
        // darken the foil's top row around the bloom so the lamp wins the frame
        if (Math.abs(ix - lampIx) <= 1 && iy === rows) c = mixColor(c, PALETTE.metalDark, 0.3);
      }
      pushAt(out, axis, fixed, along, y, colOff, seam ? step * 1.22 : sp * 1.04, c);
      if (seam && iy % 6 === 1)
        pushAt(out, axis, fixed, along, y + step * 0.45, colOff + 0.25,
          step * 0.45, mixColor(foilSeam, foilTape, 0.4));
    }
    // continuous lamp wash cap on EVERY column (seams a step dimmer, no
    // dashes): near-white hot at the lamp column, foil-toned at the ends
    const nearLamp = Math.abs(ix - lampIx) <= 2;
    pushAt(glow, axis, fixed, along, topY, colOff + proud + (nearLamp ? 0.3 : 0.12),
      sp * (nearLamp ? 1.2 : 1.04),
      nearLamp
        ? mixColor(T.glowWarm, PALETTE.white, 0.6 - Math.abs(ix - lampIx) * 0.1)
        : mixColor(baseFade, washCore, t2 * (seam ? 0.6 : 1)));
  }
}

/**
 * One discrete mylar reflector panel hung proud of a wall: ONE continuous
 * specular sheet (field block ≥ pitch — no grid gaps), striation as tone
 * columns only, a proud near-white frame, taped seam columns with cross-
 * tabs, a slim dark fixture bar above (the lamp the panel reflects), and a
 * white-hot streak with stepped falloff rows — flanking field blocks pick
 * up warm vertex tints so the panel visibly lifts around its light.
 */
function reflectorPanel(
  out: Voxel[],
  glow: Voxel[],
  rand: Rand,
  axis: 'x' | 'z',
  fixed: number,
  c0: number,
  c1: number,
  y0: number,
  y1: number,
): void {
  const w = c1 - c0;
  const h = y1 - y0;
  if (w <= 0 || h <= 0) return;
  const cols = Math.max(3, Math.min(150, Math.round(w / 2.2)));
  const sp = w / cols;
  const rows = Math.max(2, Math.round(h / 2.2));
  const ry = h / rows;
  const s = Math.min(sp, ry) * 1.03; // ≥ pitch: continuous sheet, no waffle
  const proud = s * 0.52;
  const streakRow = Math.min(rows - 2, Math.max(1, Math.round(rows * 0.62)));
  const sx0 = Math.max(1, Math.floor(cols * 0.18));
  const sx1 = Math.min(cols - 2, Math.ceil(cols * 0.82));
  const streakCx = (sx0 + sx1) / 2;
  for (let ix = 0; ix < cols; ix++) {
    const along = c0 + (ix + 0.5) * sp;
    const wave = Math.sin(ix * 0.95 + 0.4); // fixed striation period, tone-only
    const stile = ix === 0 || ix === cols - 1;
    const seam = !stile && ix % 4 === 1;
    for (let iy = 0; iy < rows; iy++) {
      const y = y0 + (iy + 0.5) * ry;
      const header = iy === rows - 1;
      let c: number;
      let off = 0;
      let bs = s;
      if (header || stile) {
        c = foilFrame; // specular bright frame edge
        off = 0.35;
        bs = s * 1.08;
      } else if (seam) {
        c = foilSeam;
        off = 0.18;
        bs = s * 1.08;
      } else {
        c = wave > 0.4 ? foilField : wave < -0.4 ? foilMid : mixColor(foilField, foilMid, 0.4);
        if (rand() < 0.04) c = foilValley;
        // warm vertex tint flanking the streak: the field lifts near its light
        const dRow = Math.abs(iy - streakRow);
        if (ix >= sx0 - 1 && ix <= sx1 + 1 && dRow <= 1) {
          const w2 = Math.max(0, 0.4 - dRow * 0.16);
          if (w2 > 0.02) c = mixColor(c, T.glowWarm, w2);
        }
      }
      pushAt(out, axis, fixed, along, y, off, bs, c);
      if (seam && iy % 3 === 1)
        pushAt(out, axis, fixed, along, y + ry * 0.4, proud + 0.3, s * 0.5, foilTape);
    }
  }
  // continuous streak across the panel's upper third — r5: a TWO-ROW hot
  // glow plate (the single row's mean brightness couldn't beat its own
  // frame in aggregate) with the solid field row beside it value-lifted
  const streakY = y0 + (streakRow + 0.5) * ry;
  for (let ix = sx0; ix <= sx1; ix++) {
    const along = c0 + (ix + 0.5) * sp;
    const core = Math.abs(ix - streakCx) < (sx1 - sx0) * 0.18;
    pushAt(glow, axis, fixed, along, streakY, proud + 0.3, sp * 1.04,
      core ? mixColor(T.glowWarm, PALETTE.white, 0.95) : mixColor(T.glowWarm, PALETTE.white, 0.72));
    pushAt(glow, axis, fixed, along, streakY + ry * 0.85, proud + 0.28, sp * 1.04,
      core ? mixColor(T.glowWarm, PALETTE.white, 0.78) : mixColor(T.glowWarm, PALETTE.white, 0.5));
    pushAt(glow, axis, fixed, along, streakY - ry * 0.95, proud + 0.25, sp * 1.04,
      mixColor(T.glowWarm, PALETTE.white, core ? 0.45 : 0.22));
    if (Math.abs(ix - streakCx) < (sx1 - sx0) * 0.3) {
      pushAt(glow, axis, fixed, along, streakY - ry * 1.9, proud + 0.2, sp * 1.04, T.glowWarm);
      pushAt(glow, axis, fixed, along, streakY + ry * 1.9, proud + 0.2, sp * 1.04, T.glowWarm);
    }
  }
  // broad warm bounce on the lower wall beneath the panel (r10: strengthened
  // — the panel→wall→floor light chain must read as one story; the floor
  // half is baked into the indoor shell's concrete slab, CRIT-R9)
  for (let by = 4.4; by <= 6.8; by += 1.2)
    for (let ba = c0 + 0.8; ba <= c1 - 0.8; ba += 1.5)
      pushAt(out, axis, fixed, ba, by, proud + 0.15, 1.6,
        mixColor(T.paintUpper, T.glowWarm, 0.22));
  // r11: a CONTINUOUS warm band on the wall base across the panel's full
  // width — the circuit's ground line, clearly cream at 1x (CRIT-R10:
  // only a small patch under one panel registered)
  for (let ba = c0 + 0.4; ba <= c1 - 0.4; ba += 1.2)
    pushAt(out, axis, fixed, ba, 2.5, 0.12, 1.5, mixColor(T.paintLower, T.glowWarm, 0.34));
  for (let ba = c0 + 0.8; ba <= c1 - 0.8; ba += 1.6)
    pushAt(out, axis, fixed, ba, 1.5, 0.1, 1.4, mixColor(T.paintLower, T.glowWarm, 0.22));
  // slim bright-steel fixture bar above the panel — thin and luminous,
  // clearly distinct from the dark conduit run near the ceiling
  const barY = y1 + ry * 0.85;
  const hoodTone = mixColor(PALETTE.metal, PALETTE.white, 0.25);
  for (let ix = 0; ix < cols; ix++)
    pushAt(out, axis, fixed, c0 + (ix + 0.5) * sp, barY, 0.55, s * 0.35, hoodTone);
  pushAt(out, axis, fixed, c0 + sp * 0.3, barY, 0.5, s * 0.5, PALETTE.ironDark);
  pushAt(out, axis, fixed, c1 - sp * 0.3, barY, 0.5, s * 0.5, PALETTE.ironDark);
}

// ---------------------------------------------------------------------------
// Grow tent — 2.0 m blackout canvas enclosure, open-topped dollhouse with a
// zipper door edge and a peeled flap (A6).
// ---------------------------------------------------------------------------

export function makeTentShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5101);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present; the 4-voxel
  // (0.4 m) floor is the existing small-canvas clamp.
  const H = explicitHeightVoxels(spec, 4) ?? Math.max(4, Math.round(20 * scale));
  const st = 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);

  // canvas fabric tone: dithered taut field with vertical tension folds
  // (fixed per-column period), proud panel-seam ridges every 4 rows, scuffed
  // skirt, and a rolled hem on top — crests/valleys/seams all clearly apart
  const canvasCell = (ix: number, iy: number): number => {
    if (iy === gy.n - 1) return canvasSeam; // rolled top hem
    if (iy > 0 && iy < gy.n - 1 && iy % 4 === 2) return canvasSeam; // panel seam
    if (iy === 0) return rand() < 0.3 ? canvasDeep : mixColor(canvasDeep, canvasField, 0.4);
    const fold = Math.sin(ix * 0.55 + Math.sin(iy * 0.3) * 0.35);
    const r = rand();
    if (fold > 0.55) return canvasFold;
    if (fold < -0.55) return canvasDeep;
    return r < 0.76 ? canvasField : r < 0.92 ? canvasFold : canvasDeep;
  };
  const wallBlock = (x: number, y: number, z: number, s: number, iy: number, ix: number): void => {
    const hem = iy === gy.n - 1;
    const seamRow = hem || (iy > 0 && iy < gy.n - 1 && iy % 4 === 2);
    // seams sag subtly between hold points (hem stays straight — it's fixed)
    const sag = seamRow && !hem ? Math.sin(ix * 0.7) * 0.18 : 0;
    solid.push({
      x, y: y + sag, z,
      s: s * (hem ? 1.2 : seamRow ? 1.14 : 1.06), // hem is the proud ridge
      color: canvasCell(ix, iy),
    });
  };

  // far walls: back (-Z) + left (-X)
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++)
      wallBlock(gx.at(ix), (iy + 0.5) * gy.sp, -hz + st / 2, gx.sp, iy, ix);
  for (let iz = 0; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++)
      wallBlock(-hx + st / 2, (iy + 0.5) * gy.sp, gz.at(iz), gz.sp, iy, iz);

  // corner webbing straps: the far wall-to-wall corner + the two cut wall
  // ends — stitched bright straps standing PROUD of the canvas face so the
  // edges read as reinforced (a strap buried inside the wall reads as nothing)
  const strapCol = (x: number, z: number): void => {
    for (let y = 0.9; y <= H - 0.4; y += 0.85)
      solid.push({
        x, y, z, s: 1.15,
        color: rand() < 0.2 ? canvasWeb : mixColor(canvasWeb, canvasField, 0.35),
      });
  };
  strapCol(-hx + 2.35, -hz + 2.35);
  if (wV >= 10) {
    strapCol(hx - 2.3, -hz + 2.5);
    strapCol(-hx + 2.5, hz - 2.3);
  }

  // crinkled mylar lining on the interior faces of both far walls — one
  // contiguous hung sheet with WIDE dark canvas margins (the tent is fabric
  // first, lining second), geometric creases, lamp-graded wash. The lamp
  // hangs at x=0, z≈hz*0.2, so the back wall grades from x=0 outward and
  // the left wall (farther from the lamp) runs a step dimmer.
  if (wV >= 10 && dV >= 10) {
    foilWall(solid, glow, rand, 'z', -hz + st / 2 + 0.8, -hx + 3.5, hx - 3.5, 2.3, H - 1.4, 0, 1);
    foilWall(solid, glow, rand, 'x', -hx + st / 2 + 0.8, -hz + 3.5, hz - 3.5, 2.3, H - 1.4, hz * 0.2, 0.75);
    // r11: the foil's lowest course near the slit catches the leak — warm
    // patches proud of the lining base at the mouth end of the left wall
    // (the slit's light must land on something INSIDE the room)
    for (let az = hz - 6.5; az <= hz - 3.8; az += 1.0)
      solid.push({
        x: -hx + st / 2 + 1.15, y: 2.5, z: az, s: 1.15,
        color: mixColor(foilField, T.glowWarm, 0.3 + (az > hz - 5 ? 0.12 : 0)),
      });
  }

  if (wV >= 10 && dV >= 10) {
    // top frame: perimeter pipes seated ON the hem ridges + pole tops (a
    // grow tent shows its frame pipes the moment the top is open). One
    // bounded loop per edge; corner joints read as bolted nodes.
    const py = H + 0.45;
    // runAlongX: the pipe runs along X at fixed z; otherwise along Z at
    // fixed x. pushAt's `axis` names the FIXED coordinate.
    const pipeRun = (runAlongX: boolean, a0: number, a1: number, fixed: number): void => {
      for (let a = a0; a <= a1; a += 0.8) {
        const joint = Math.round(a * 1.25) % 5 === 0; // subtle joint collar
        pushAt(solid, runAlongX ? 'z' : 'x', fixed, a, py, 0, 0.9,
          joint ? mixColor(PALETTE.metalDark, pipeBright, 0.35) : pipeBright);
      }
    };
    pipeRun(true, -hx + 1, hx - 1, -hz + 2); // rear, over the back hem
    pipeRun(false, -hz + 2, hz - 2, -hx + 1); // left, over the left hem
    pipeRun(true, -hx + 1, hx - 1, hz - 2); // mouth front edge
    pipeRun(false, -hz + 2, hz - 2, hx - 1); // mouth right edge
    for (const [jx, jz] of [[-hx + 1, -hz + 2], [hx - 1, -hz + 2], [-hx + 1, hz - 2], [hx - 1, hz - 2]])
      solid.push({ x: jx, y: py, z: jz, s: 1.2, color: PALETTE.metalDark });

    // r9: canvas roof spans the full open top between the frame pipes, but
    // as TAUT FABRIC, not the r8 3-tone row quilt: one calm field with
    // subtle per-cube fold dither, two proportionally-placed seam lines, a
    // shadowed rear edge and a bright front hem. Middle rows sag a touch so
    // the sheet reads as stretched canvas, not a flat lid.
    const roofField = mixColor(canvasField, PALETTE.wool, 0.3);
    // r15b: rear band lightened relative to the FIELD (not raw canvasField —
    // canvasField itself is L≈30; the unmixed blend still read as a hole)
    const roofDeep = mixColor(roofField, canvasDeep, 0.4);
    const roofHem = mixColor(canvasSeam, PALETTE.wool, 0.4);
    const roofSpanX = Math.max(4, 2 * hx - 4);
    const roofSpanZ = Math.max(4, 2 * hz - 6);
    const roofStep = Math.max(2, Math.min(4, Math.floor(roofSpanZ / 5)));
    // r15b: the crest must ride ON TOP of the fat field cubes (s 3.45 at
    // step 3) — a smaller cube centered mid-cube vanished inside the field
    // volume (measured: no crest pixels in plan). s ≤ 0.9 centered at the
    // field top pokes ~0.45 voxel: a thin ridge line that catches light.
    // Skipped on huge canvases (vertex budget; invisible there anyway).
    const ribCrest = mixColor(roofField, PALETTE.wool, 0.6);
    let roofRowIx = 0;
    for (let pz = 0; pz <= roofSpanZ; pz += roofStep, roofRowIx++) {
      const mid = roofSpanZ > 0 ? pz / roofSpanZ : 0; // 0 rear → 1 front
      // W2-R7: real sag between the rails — the flat-lid mass read persisted
      // through three rounds of marks; a 0.7-voxel dish breaks the top third
      const sag = Math.sin(mid * Math.PI) * 0.7;
      const isRib = roofRowIx % 3 === 1 && pz > 0 && pz < roofSpanZ - roofStep * 0.5;
      for (let px = 0; px <= roofSpanX; px += roofStep) {
        let c: number;
        if (pz === 0) c = roofDeep; // rear shadow edge
        else if (pz >= roofSpanZ - roofStep * 0.5) c = roofHem; // front hem
        else c = roofField;
        const rowY = H - 0.7 - sag;
        solid.push({
          // panels sit just under the pipe plane; cubes overlap 1.15× the
          // pitch so no grout slivers. The plane sits at H-0.7: the mat's
          // below-grade skirt eats into the 2.2 m absolute height pin, so
          // the roof top must stay ≤ ~21.5 voxels.
          x: -hx + 2 + px, y: rowY, z: -hz + 3 + pz,
          s: Math.min(roofStep * 1.15, 4.2), color: c,
        });
        if (isRib && wV * dV <= 20000) {
          // CONTINUOUS thin crest run (pitch 0.5 ≤ s 0.55) — crest cubes at
          // the field pitch rendered as spaced dots, not a ridge line
          const fieldTop = rowY + Math.min(roofStep * 1.15, 4.2) / 2;
          for (let cx = -hx + 2.2; cx <= hx - 2.2; cx += 0.5)
            solid.push({
              x: cx, y: fieldTop, z: -hz + 3 + pz,
              // s 0.55: the crest top must clear the 2.2 m height pin
              s: 0.55, color: ribCrest,
            });
        }
      }
    }

    // light rail dropped from the rear frame pipe with a hanging lamp —
    // the bulb is the light source the graded foil wash already reflects.
    // The hanger leans from the pipe down to the rail, standing proud of
    // the foil face so it actually reads.
    for (let y = H + 0.45; y >= H - 2.2; y -= 0.7)
      solid.push({
        x: 0, y, z: -hz + 2 + (H + 0.45 - y) * 0.55, s: 0.75, color: PALETTE.metalDark,
      });
    for (let z = -hz + 3.2; z <= hz * 0.4; z += 0.65)
      solid.push({ x: 0, y: H - 2.5, z, s: 0.7, color: PALETTE.metalDark });
    solid.push({ x: 0, y: H - 3.1, z: hz * 0.2, s: 0.55, color: PALETTE.metalDark }); // lamp hook
    // bulb core (the brightest pixel in the frame — ≥0.85 white, s 2) with
    // a tight fast-stepping halo: concentric cubes vanish inside an opaque
    // shell, so the halo is cubelets set close around the core
    const lampZ = hz * 0.2;
    const bulbY = H - 3.5;
    glow.push({
      x: 0, y: bulbY, z: lampZ, s: 2.0,
      color: mixColor(T.glowWarm, PALETTE.white, 0.85),
    });
    const halo1 = mixColor(T.glowWarm, PALETTE.white, 0.4);
    for (const [dx, dy, dz] of [
      [0, 1.35, 0], [0, -1.35, 0], [1.35, 0, 0], [-1.35, 0, 0],
      [0, 0, 1.35], [0, 0, -1.35],
    ] as Array<[number, number, number]>)
      glow.push({ x: dx, y: bulbY + dy, z: lampZ + dz, s: 1.0, color: halo1 });
    // warm pool on the floor under the lamp: one CONTINUOUS flat plate
    // (overlapping blocks) that is ALWAYS brighter than the floor —
    // near-white warm core stepping out to faint warm, never darkened
    // r9: flat light TILES hugging grade in a radial falloff — the r8 3x3
    // s1.05 pads stood proud of the floor and read as white mats; light lies
    // ON surfaces, not above them
    for (let gx2 = -2; gx2 <= 2; gx2++)
      for (let gz2 = -2; gz2 <= 2; gz2++) {
        const d2 = gx2 * gx2 + gz2 * gz2;
        if (d2 > 5.5) continue;
        glow.push({
          x: gx2 * 0.85, y: 0.18, z: lampZ + gz2 * 0.85, s: 0.8,
          color: d2 <= 0.5 ? mixColor(T.glowWarm, PALETTE.white, 0.7)
            : d2 <= 2.5 ? mixColor(T.glowWarm, PALETTE.white, 0.35)
              : mixColor(T.glowWarm, PALETTE.white, 0.12),
        });
      }
  }

  // rolled door canvas along the full mouth edge — raised + inset so the
  // crest clears the curb sight-line in the oblique and reads as a lighter
  // fold line inside the curb in plan; the zipper pole lands on fabric
  if (wV >= 10) {
    for (let x = -hx + 1.7; x <= hx - 1.4; x += 0.95) {
      solid.push({
        x, y: 1.2, z: hz - 2.2, s: 1.1,
        color: rand() < 0.45 ? mixColor(canvasSeam, canvasFold, 0.5)
          : rand() < 0.6 ? canvasFold : mixColor(canvasField, canvasFold, 0.55),
      });
      solid.push({ x, y: 0.62, z: hz - 2.2, s: 0.85, color: canvasDeep }); // roll shadow
    }

    // zipper: the door pole rises from the front-right curb corner THROUGH
    // the rolled canvas; the bright track + teeth ride the CAMERA-facing
    // (+x/+z) sides of the pole, the wide slider carries a dark drop tab
    // and an unlit catch-light
    const zx = hx - 1;
    const zz = hz - 2;
    for (let y = 0.9; y <= H + 0.1; y += 0.72)
      solid.push({
        x: zx, y, z: zz, s: 0.85,
        color: Math.round(y * 1.4) % 4 === 0 ? PALETTE.metalDark : PALETTE.metal,
      });
    if (wV < 10) solid.push({ x: zx, y: 0.35, z: zz, s: 1.3, color: PALETTE.ironDark });
    for (let y = 1.6; y <= H - 1.2; y += 0.5) {
      solid.push({ x: zx + 0.32, y, z: zz, s: 0.55, color: zipperTrack }); // tape, camera side
      solid.push({
        x: zx, y, z: zz + 0.32, s: 0.55,
        color: Math.round(y * 2) % 2 === 0 ? zipperTrack : PALETTE.metalDark, // teeth
      });
    }
    const sy = Math.max(4, H * 0.36);
    solid.push({
      x: zx + 0.34, y: sy, z: zz + 0.34, s: 1.3,
      color: mixColor(PALETTE.metal, PALETTE.white, 0.6),
    });
    solid.push({ x: zx + 0.34, y: sy - 1.0, z: zz + 0.34, s: 0.5, color: PALETTE.metalDark });
    glow.push({ x: zx + 0.36, y: sy + 0.5, z: zz + 0.36, s: 0.45, color: foilCatch });

    // hung blackout door curtain covering ~80% of the mouth (r5: at the r4
    // ~55% coverage the pale foil sheet still dominated the opening and the
    // piece squinted as a glass case — the dark fabric must OWN the mouth
    // for the silhouette to read as a tent). Fold columns in the curtain
    // family on a bright steel rail segment, grounded hem weights, and a
    // warm glowing slit at its open edge.
    const mX0 = -hx + 3.4;
    // W2-R7: the curtain owned 80% of the mouth — the diorama camera could
    // see only a 1.6-voxel sliver of floor (a center probe cube rendered
    // 4 px). 65% keeps the fabric-first silhouette while opening the east
    // half where the grow story lives.
    const mX1 = hx - 6.5;
    const mCols = Math.max(3, Math.round((mX1 - mX0) / 1.5));
    const mSp = (mX1 - mX0) / mCols;
    for (let i = 0; i < mCols; i++) {
      const x = mX0 + (i + 0.5) * mSp;
      const fold = Math.sin(i * 1.1);
      const crest = fold > 0.25;
      const valley = fold < -0.25;
      const z = hz - 2.6 + (crest ? 0.4 : valley ? -0.4 : 0);
      for (let y = 1.4; y <= H - 2.4; y += 1.9) {
        // r6 crests ≤15% lift + r8 per-panel gradation: darker toward the
        // gather points, lighter mid-panel — the face reads as gathered
        // fabric, not flat alternation
        const panelPos = Math.abs(fold); // 0 mid-panel → 1 gather
        let c = crest ? mixColor(curField, curCrest, 0.45) : valley ? curValley : mixColor(curField, valley ? curValley : curCrest, 0.22 + panelPos * 0.3);
        if (crest && y > H - 4.2) c = mixColor(curField, PALETTE.wool, 0.25); // subtle top edge
        else if (y > H - 3.4) c = mixColor(c, PALETTE.black, 0.28); // shadow under the rail
        if (y < 2.6) c = mixColor(c, PALETTE.black, 0.2); // hem shadow
        solid.push({ x, y, z, s: Math.min(1.7, mSp * 1.12), color: c });
        // r10: crease catch inside each valley — a thin lighter line where
        // the fold tips forward, so wide dark bands read as cloth, not holes
        if (valley)
          solid.push({ x, y: y + 0.45, z: z + 0.55, s: 0.42, color: curCrease });
      }
      solid.push({
        x, y: 0.8, z: hz - 2.6, s: 1.0,
        color: mixColor(T.galvDark, PALETTE.metal, 0.35), // hem weight
      });
    }
    // r10: horizontal stitch seams across the gathered fabric — sewn-panel
    // anatomy so the mouth reads as a curtain, not a black cutout
    for (const stitchY of [3.8, 6.8]) {
      if (stitchY > H - 4.4) continue;
      for (let i = 0; i < mCols; i++) {
        const x = mX0 + (i + 0.5) * mSp;
        const fold = Math.sin(i * 1.1);
        const z = hz - 2.6 + (fold > 0.25 ? 0.4 : fold < -0.25 ? -0.4 : 0);
        solid.push({ x, y: stitchY, z: z + 0.45, s: 0.42, color: curCrease });
      }
    }
    const mRail = mixColor(PALETTE.metal, PALETTE.white, 0.3);
    for (let x = mX0 - 0.6; x <= mX1 + 0.6; x += 1.0)
      solid.push({ x, y: H - 1.3, z: hz - 1.9, s: 0.9, color: mRail });
    solid.push({ x: mX0 - 0.5, y: H - 1.3, z: hz - 1.8, s: 1.1, color: PALETTE.ironDark });
    solid.push({ x: mX1 + 0.5, y: H - 1.3, z: hz - 1.8, s: 1.1, color: PALETTE.ironDark });
    // warm slit at the curtain's open edge: continuous unlit line + small
    // bright floor spill where it meets the floor
    // r6: the slit rides PROUD of the curtain's open edge (the r5 widened
    // curtain fully occluded the in-plane glow line — 0 warm pixels)
    const slitX = mX0 - 0.55;
    // r9: anchor the slit — a dark canvas hem (the open leaf's edge) runs
    // just behind the glow line, so the light reads as spilling along a door
    // edge instead of a floating stick (CRIT-R8 slit defect). r10: the hem
    // edge catches the light — alternating warm tints so the slit PAYS OFF
    // on the fabric beside it (CRIT-R9: the slit painted nothing).
    for (let y = 1.9; y <= H - 2.5; y += 0.75)
      solid.push({
        x: slitX - 0.12, y, z: hz - 2.05, s: 0.8,
        color: y % 1.5 < 0.75 ? mixColor(canvasDeep, PALETTE.black, 0.25) : mixColor(canvasDeep, T.glowWarm, 0.22),
      });
    for (let y = 2.0; y <= H - 2.6; y += 0.55)
      glow.push({
        x: slitX, y, z: hz - 1.7, s: 0.55,
        color: Math.round(y * 2) % 2 === 0 ? T.glowWarm : mixColor(T.glowWarm, PALETTE.white, 0.4),
      });
    for (const [sx, sz, ss] of [
      [slitX + 0.4, hz - 2.0, 0.8], [slitX + 1.0, hz - 2.3, 0.7],
      [slitX - 0.2, hz - 2.6, 0.7],
    ] as Array<[number, number, number]>)
      glow.push({ x: sx, y: 0.55, z: sz, s: ss, color: mixColor(T.glowWarm, PALETTE.white, 0.3) });
    // r10: the slit's payoff INSIDE the room — a wedge of warm tiles on the
    // floor mat just past the door edge, so the leak visibly enters
    for (const [wx, wz, ws] of [
      [slitX + 0.9, hz - 3.4, 0.85], [slitX + 1.7, hz - 4.0, 0.7], [slitX + 0.4, hz - 4.3, 0.65],
    ] as Array<[number, number, number]>)
      glow.push({ x: wx, y: 0.62, z: wz, s: ws, color: mixColor(T.glowWarm, PALETTE.white, 0.18) });
  }

  // door flap peeled open at the mouth's left end: UNIFORM column widths
  // and hang, a smooth quadratic curl arc deepening into the room, BRIGHT
  // enlarged lining tips (foilCatch) on the last rows of every column, and
  // clear separation from the corner pole — one coherent sheet in curl
  if (wV >= 12) {
    const flapCols = Math.min(4, Math.max(2, Math.floor(wV * 0.15)));
    const hang = 5;
    for (let ix = 0; ix < flapCols; ix++) {
      const x = -hx + 3.0 + ix * 1.6;
      for (let k = 0; k < hang; k++) {
        const y = H - 0.8 - k * 1.5;
        if (y < 2.2) break;
        const t = k / (hang - 1);
        const curl = t * t * 3.0; // smooth arc, deepens toward the tip
        let c: number;
        if (t < 0.42) c = rand() < 0.3 ? canvasFold : canvasField; // outer face
        else if (t < 0.68) c = canvasDeep; // shadow inside the bend
        else c = foilCatch; // bright lining tip — pops against dark canvas
        solid.push({ x, y, z: hz - 1.8 - curl, s: t > 0.68 ? 1.7 : 1.5, color: c });
      }
    }
  }

  // r10: interior floor cloth — a dark woven mat just inside the curb. The
  // bare stage disc read as a sterile slab and gave the lamp's warm pool
  // nothing to land on (CRIT-R9 interior defect); the mat grounds the room
  // and carries the light story. Pitch scales with sqrt(footprint) so the
  // area fill stays inside the vertex budget at 60×30 m.
  if (wV >= 10 && dV >= 10) {
    const floorField = mixColor(canvasDeep, canvasField, 0.75);
    // pitch scales with sqrt(footprint); cube size CAPS at 3.2 voxels so the
    // mat never dips deep below grade (a giant cube centered at y 0.2 hangs
    // ~9 voxels under the floor plane and balloons the bbox height test)
    let pitch = Math.max(1.25, Math.sqrt(wV * dV) / 24);
    let fs = pitch * 1.04;
    if (fs > 3.2) {
      fs = 3.2;
      pitch = 3.2;
    }
    // fy keeps the mat's below-grade skirt shallow (-0.32): the 2.2 m
    // absolute height pin measures size.y (max-min) and the roof top needs
    // the headroom
    const fy = Math.max(0.33, fs / 2 - 0.47);
    const matTop = fy + fs / 2;
    for (let fx = -hx + 3; fx <= hx - 2.2; fx += pitch)
      for (let fz = -hz + 3; fz <= hz - 2.2; fz += pitch) {
        const r = rand();
        let matC = r < 0.1 ? canvasDeep : r < 0.2 ? mixColor(canvasField, canvasDeep, 0.4) : floorField;
        // r13: the wash is BAKED INTO the mat cubes — stepped warm falloff
        // from the east opening (the surface the showcase camera sees),
        // indoor-piece pattern: strong on the first rows, dying over ~4
        // rows, rng-dithered (CRIT-R12: glow tiles above the mat read as
        // decals; the mat itself must carry the wash)
        const eastD = Math.max(0, (hx - 2.2 - fx) / 6); // 0 at east edge → 1 six in
        const slitD = Math.max(0, (fx + hx - 3) / 5); // 0 at west edge → 1 five in
        const depthD = Math.max(0, (hz - 3.4 - fz) / 7); // 0 at mouth → deeper
        const wEast = Math.max(0, 0.52 - eastD * 0.46) * Math.max(0.3, 1 - depthD * 0.75);
        const wSlit = Math.max(0, 0.4 - slitD * 0.4) * Math.max(0.3, 1 - depthD * 0.85);
        const wgt = Math.min(0.55, Math.max(wEast, wSlit)) * (0.7 + rand() * 0.6);
        if (wgt > 0.05) matC = mixColor(matC, T.glowWarm, wgt);
        solid.push({ x: fx, y: fy, z: fz, s: fs, color: matC });
      }
    // small bright pool core at the east opening's foot — GOLD, a step
    // warmer than the curb cream so it reads as lamplight, not curb
    // material (CRIT-R12: the cream pool was tone-identical to the curb)
    for (const [gx2, gz2, ghot] of [
      [0, 0, 1], [0.8, 0.4, 0], [0.8, -0.5, 0], [1.6, 0, 0],
    ] as Array<[number, number, number]>)
      glow.push({
        x: hx - 3.4 - gx2 * 0.55, y: matTop + 0.14, z: hz - 5.2 + gz2, s: 0.85,
        color: mixColor(PALETTE.flowerYellow, PALETTE.white, ghot ? 0.3 : 0.12),
      });
  }

  // white spill-tray lip just inside the walls: dithered tray plastic with
  // seam joints, corner caps and rare scuffs (never a regular white bead);
  // the frame poles stand exactly ON its corner caps so the plan outline is
  // one continuous curb with corner nodes — no orphan pads
  if (wV >= 10 && dV >= 10) {
    const rim = (x: number, z: number, corner: boolean): void => {
      const r = rand();
      let c = T.trayWhite;
      if (corner) c = mixColor(T.trayWhite, PALETTE.white, 0.4);
      else if (r < 0.1) c = mixColor(T.trayWhite, PALETTE.metalDark, 0.14);
      else if (r < 0.22) c = T.mylar;
      // y 0.75 + slimmer corner caps: the skirt must stay shallower than
      // -0.25 — the 2.2 m absolute height pin measures size.y against the
      // roof + crest tops
      solid.push({ x, y: 0.75, z, s: corner ? 2.0 : 1.9, color: c });
    };
    for (let ix = 0; ix < gx.n; ix++) {
      rim(gx.at(ix), -hz + 2, ix === 0 || ix === gx.n - 1);
      rim(gx.at(ix), hz - 2, ix === 0 || ix === gx.n - 1);
    }
    for (let iz = 1; iz < gz.n - 1; iz++) {
      rim(-hx + 2, gz.at(iz), false);
      rim(hx - 2, gz.at(iz), false);
    }
  }

  // r7: canvas boots wrap the two cut-wall corner poles low to grade —
  // fabric, not bare steel, anchors the silhouette's feet
  for (const [bx3, bz3] of [[hx - 1, hz - 2], [-hx + 1, hz - 2]] as Array<[number, number]>)
    for (let y = 0.7; y <= 3.4; y += 1.05)
      solid.push({ x: bx3, y, z: bz3, s: 1.3, color: rand() < 0.25 ? canvasDeep : canvasField });

  // frame poles at the two cut-wall mouth corners: contiguous segmented
  // tubes seated on the curb corner caps (grounded, merged in plan)
  for (const [px, pz] of [[hx - 1, -hz + 2], [-hx + 1, hz - 2]] as Array<[number, number]>) {
    for (let y = 0.75; y <= H + 0.1; y += 0.72)
      solid.push({
        x: px, y, z: pz, s: 0.85,
        color: Math.round(y * 1.4) % 4 === 0 ? PALETTE.metalDark : PALETTE.metal,
      });
    if (wV < 10) solid.push({ x: px, y: 0.35, z: pz, s: 1.3, color: PALETTE.ironDark });
  }

  return group(glow.length > 0 ? [solidMesh(solid), glowMesh(glow)] : [solidMesh(solid)]);
}

// ---------------------------------------------------------------------------
// Indoor grow room — 2.6 m painted far walls with architectural depth,
// discrete mylar reflector panels under slim fixture bars, blackout curtain
// on a header rail, conduit hardware, pale skirting course. Open-topped;
// shelves and grow equipment are separate placed assets.
// ---------------------------------------------------------------------------

export function makeIndoorShell(spec: ShellSpec): THREE.Object3D {
  const rand = rng(5201);
  const solid: Voxel[] = [];
  const glow: Voxel[] = [];
  const { wV, dV, scale } = shellVoxels(spec);
  const hx = wV / 2;
  const hz = dV / 2;
  // Wall height follows the saved usable height when present (5-voxel clamp).
  const H = explicitHeightVoxels(spec, 5) ?? Math.max(5, Math.round(26 * scale));
  const st = wV + dV > 520 ? 3 : 2;
  const gx = spanBlocks(hx, st);
  const gz = spanBlocks(hz, st);
  const gy = riseBlocks(H, st);
  const wainscotY = Math.max(4, 9 * scale);
  // r10: concrete floor slab geometry — pitch scales with sqrt(footprint),
  // cube size caps at 3.2 voxels so the slab never hangs deep below grade;
  // everything that stands on the room floor (tape, hem weights, dressing)
  // seats against the slab's top face
  let floorPitch = Math.max(gy.sp, Math.sqrt(wV * dV) / 24);
  let floorS = floorPitch * 1.06;
  if (floorS > 3.2) {
    floorS = 3.2;
    floorPitch = 3.2;
  }
  const floorY = Math.max(0.15, floorS / 2 - 0.5);
  const floorTop = floorY + floorS / 2;
  // wainscot shifted warm (toward cream) so it reads as painted plaster,
  // never swampy olive
  // W2-R8: the room walls 2 palette steps darker at the shell source — the
  // mood lives in the walls (60% of the frame); five rounds of floor dims
  // never touched them (W2-CRIT-R7 class V)
  const localPaintLower = mixColor(mixColor(T.paintLower, PALETTE.cream, 0.28), PALETTE.black, 0.45);
  // wall face ≈ st*1.03..1.10 out from the wall centerline (proud rows);
  // hung hardware multiplies st so it stands clearly proud at every size
  const faceZ = -hz + st * 1.1; // back wall plaster face

  // painted plaster tone: dark baseboard, AO shadow rising off it, scuffed
  // bead wainscot, proud chair rail, pale upper field with board joints —
  // dither stays subtle so plaster reads, never blotch noise
  const wallCell = (along: number, y: number): { c: number; proud: number } => {
    let c: number;
    let proud = 1;
    if (y <= 1.5) {
      c = T.paintTrim;
      proud = 1.14;
    } else if (y <= 2.6) {
      c = mixColor(localPaintLower, PALETTE.black, 0.24); // AO above the baseboard
    } else if (y <= 3.6) {
      c = mixColor(localPaintLower, PALETTE.black, 0.1);
    } else if (y <= wainscotY) {
      const bead = Math.abs(along - Math.round(along / 4) * 4) < 0.7;
      c = bead ? mixColor(localPaintLower, PALETTE.black, 0.1) : localPaintLower;
      if (y < wainscotY * 0.62 && rand() < 0.1) c = mixColor(c, PALETTE.black, 0.18); // scuffs
    } else if (y <= wainscotY + 1.4) {
      c = railTrim; // chair rail
      proud = 1.14;
    } else {
      c = mixColor(T.paintUpper, PALETTE.black, 0.3); // W2-R8/R9 wall step
      const joint = Math.abs(along - Math.round(along / 8) * 8) < 0.75;
      if (joint) c = mixColor(c, PALETTE.black, 0.09); // plaster board joint
    }
    const r = rand();
    if (r > 0.94) c = mixColor(c, PALETTE.cream, 0.1);
    else if (r < 0.06) c = mixColor(c, PALETTE.black, 0.07);
    if (y > H - 3) c = mixColor(c, PALETTE.black, 0.14); // AO under the ceiling plate
    // dark top row so the cap reads as a clean shadowed cornice (wall rows
    // otherwise interpenetrate the cap and scratch it tan)
    if (y > H - gy.sp * 1.3) c = mixColor(c, PALETTE.black, 0.32);
    return { c, proud };
  };

  // painted far walls: back (-Z) full width + left (-X) from the corner
  for (let ix = 0; ix < gx.n; ix++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      const { c, proud } = wallCell(gx.at(ix), y);
      solid.push({ x: gx.at(ix), y, z: -hz + st / 2, s: gy.sp * 1.06 * proud, color: c });
    }
  for (let iz = 1; iz < gz.n; iz++)
    for (let iy = 0; iy < gy.n; iy++) {
      const y = (iy + 0.5) * gy.sp;
      const { c, proud } = wallCell(gz.at(iz), y);
      solid.push({ x: -hx + st / 2, y, z: gz.at(iz), s: gy.sp * 1.06 * proud, color: c });
    }

  // pale skirting course inside both far walls — closes the plan footprint
  // into a room instead of a floating L rim; curtain weights sit on it
  const skirtTone = mixColor(T.trayWhite, T.paintLower, 0.3);
  for (let x = -hx + 1.6; x <= hx - 1.6; x += 1.55)
    solid.push({
      x, y: 0.4, z: -hz + st + 0.9, s: 1.7,
      color: rand() < 0.15 ? mixColor(skirtTone, PALETTE.black, 0.12) : skirtTone,
    });
  for (let z = -hz + st + 0.9; z <= hz - 2.5; z += 1.55)
    solid.push({
      x: -hx + st + 0.9, y: 0.4, z, s: 1.7,
      color: rand() < 0.15 ? mixColor(skirtTone, PALETTE.black, 0.12) : skirtTone,
    });

  // corner shadow bead where the two far walls meet
  for (let y = 0.9; y <= H - 0.6; y += 0.9)
    solid.push({
      x: -hx + 1, y, z: -hz + 1, s: 1.05,
      color: y <= wainscotY
        ? mixColor(T.paintTrim, PALETTE.black, 0.25)
        : mixColor(T.paintUpper, PALETTE.black, 0.16),
    });

  // top plate band closes the open-topped cut along the far walls — offset
  // clearly PROUD of the plaster so it reads as one clean cornice course
  for (let ix = 0; ix < gx.n; ix++)
    solid.push({ x: gx.at(ix), y: H - st * 0.45, z: -hz + st / 2 + 0.3, s: gx.sp * 1.24, color: T.paintTrim });
  for (let iz = 1; iz < gz.n; iz++)
    solid.push({ x: -hx + st / 2 + 0.3, y: H - st * 0.45, z: gz.at(iz), s: gz.sp * 1.24, color: T.paintTrim });

  // blackout door curtain geometry (panels keep clear of it below)
  const cw = Math.max(8, Math.min(26, Math.round(wV * 0.3)));
  const cLeft = -hx + st + 2;

  // discrete taped reflector panels under slim fixture bars, hung proud of
  // both far walls — continuous specular sheets with white-hot streaks.
  // Panel footprints are recorded so the floor slab can bake each panel's
  // light pool (r10: pools are paint on the floor, never raised geometry).
  const panelRects: Array<{ axis: 'x' | 'z'; c0: number; c1: number }> = [];
  if (wV >= 30) {
    const panelY0 = 5.2;
    const panelY1 = H - 6.8;
    const panelPlane = -hz + st * 1.15; // proud of the plaster at every size
    // back wall: even run of panels right of the curtain zone
    const bx0 = cLeft + cw + 4;
    const bx1 = hx - 2.5;
    const zone = bx1 - bx0;
    const n = Math.max(2, Math.min(4, Math.round(zone / 50)));
    const gap = zone * 0.1;
    const pw = (zone - (n - 1) * gap) / n;
    for (let i = 0; i < n; i++) {
      reflectorPanel(solid, glow, rand, 'z', panelPlane,
        bx0 + i * (pw + gap), bx0 + i * (pw + gap) + pw, panelY0, panelY1);
      panelRects.push({ axis: 'z', c0: bx0 + i * (pw + gap), c1: bx0 + i * (pw + gap) + pw });
    }
    // left wall: even run spread down the wall
    const lz0 = hz * 0.08;
    const lz1 = hz - 3;
    const lzone = lz1 - lz0;
    const ln = Math.max(2, Math.min(4, Math.round(lzone / 50)));
    const lgap = lzone * 0.1;
    const lpw = (lzone - (ln - 1) * lgap) / ln;
    for (let i = 0; i < ln; i++) {
      reflectorPanel(solid, glow, rand, 'x', -hx + st * 1.15,
        lz0 + i * (lpw + lgap), lz0 + i * (lpw + lgap) + lpw, panelY0, panelY1);
      panelRects.push({ axis: 'x', c0: lz0 + i * (lpw + lgap), c1: lz0 + i * (lpw + lgap) + lpw });
    }
  }

  // r10: concrete floor slab — grounds the room, carries expansion joints
  // and the BAKED warm pool under each reflector panel (elongated to the
  // panel width, saturated at the wall, dither falloff into the room —
  // CRIT-R9: "cast light on concrete, not mats")
  {
    const concrete = mixColor(T.trayWhite, PALETTE.gravel, 0.22);
    let jx = 0;
    for (let fx = -hx + st; fx <= hx - st + 0.01; fx += floorPitch, jx++)
      for (let fz = -hz + st; fz <= hz - st + 0.01; fz += floorPitch) {
        let c = concrete;
        if (jx % 5 === 2) c = mixColor(c, PALETTE.black, 0.1); // expansion joint
        else {
          const r = rand();
          if (r > 0.93) c = mixColor(c, PALETTE.cream, 0.12);
          else if (r < 0.07) c = mixColor(c, PALETTE.black, 0.09);
        }
        for (const pr of panelRects) {
          const along = pr.axis === 'z' ? fx : fz;
          const depth = pr.axis === 'z' ? fz : fx;
          const wallFixed = pr.axis === 'z' ? -hz + st : -hx + st;
          if (along < pr.c0 - 1 || along > pr.c1 + 1) continue;
          const d = Math.min(1, Math.max(0, (depth - wallFixed) / 7));
          // r11: pools voiced at 1x — the first rows beneath each panel are
          // clearly cream (CRIT-R10: ~5% warmth registered as nothing)
          const w = Math.max(0, 0.85 - d * 0.8) * (along >= pr.c0 && along <= pr.c1 ? 1 : 0.35);
          if (w > 0.02) c = mixColor(c, T.glowWarm, w);
          break;
        }
        solid.push({ x: fx, y: floorY, z: fz, s: floorS, color: c });
      }
  }

  // blackout door curtain: hung proud of the plaster on a bright bracketed
  // rail; crest columns lifted well clear of near-black valleys with a
  // mid-tone fabric dither between, lighter top edge on crests; grounded
  // hem weights; a continuous unlit glow seam hugs the open edge with a
  // stepped halo — warm wall strip tints, a vertical wall smear and a
  // brighter floor-spill cluster at its foot
  if (wV >= 16) {
    const cols = Math.max(3, Math.round(cw / 2.2));
    const csp = cw / cols;
    // base plane sits well proud of the plaster so even the VALLEY folds
    // stand off the wall; crests reach baseZ+2.2 and the rail rides past them
    const baseZ = -hz + st * 1.6;
    const railY = H - st * 2.2;
    const topY = railY - 1.0;
    const botY = 2.3; // hem weights hang below this, grounded at the floor
    const edgeX = cLeft + cw + 0.55; // glow seam line at the curtain's open edge
    for (let ix = 0; ix < cols; ix++) {
      const x = cLeft + (ix + 0.5) * csp;
      const fold = Math.sin(ix * 1.15);
      const crest = fold > 0.25;
      const valley = fold < -0.25;
      const z = baseZ + (crest ? 1.1 : valley ? -1.1 : 0);
      for (let y = botY; y <= topY; y += 1.9) {
        let c = crest ? curCrest : valley ? curValley : curField;
        if (!crest && !valley) {
          const r2 = rand(); // mid-tone fabric dither between crest and valley
          if (r2 < 0.3) c = mixColor(c, curCrest, 0.35);
          else if (r2 < 0.5) c = mixColor(c, curValley, 0.3);
        }
        // warm rim: crest columns near the open edge catch the seam glow
        if (crest) {
          const dEdge = edgeX - x;
          if (dEdge < 4) c = mixColor(c, T.glowWarm, Math.max(0, 0.28 - dEdge * 0.06));
        }
        if (crest && y > topY - 1.6) c = mixColor(curCrest, PALETTE.wool, 0.4); // light top edge
        else if (y > topY - 1.2) c = mixColor(c, PALETTE.black, 0.3); // shadow under the rail
        if (y < botY + 1.2) c = mixColor(c, PALETTE.black, 0.2); // hem shadow
        solid.push({ x, y, z, s: Math.min(2.2, csp * 1.04), color: c });
      }
      // metallic hem weight below the sheet, seated on the floor slab (r10)
      solid.push({
        x, y: floorTop + 0.45, z: baseZ, s: 1.15,
        color: mixColor(T.galvDark, PALETTE.metal, 0.35),
      });
    }
    // AO shadow line the curtain casts on the wall at both edges —
    // r5: overlapping continuous runs (the 1.7-pitch dark cubes read as a
    // ladder artifact on the plaster)
    const aoC = mixColor(T.paintLower, PALETTE.black, 0.4);
    for (let y = botY + 0.8; y <= topY; y += 0.7) {
      solid.push({ x: cLeft - 0.8, y, z: faceZ + 0.12, s: 0.9, color: aoC });
      solid.push({ x: cLeft + cw + 0.8, y, z: faceZ + 0.12, s: 0.9, color: aoC });
    }
    // header hardware: thicker brighter rail riding PROUD of even the crest
    // folds + bracket collars bridging back to the wall
    const railTone = mixColor(PALETTE.metal, PALETTE.woolWhite, 0.25);
    for (let x = cLeft - 0.6; x <= cLeft + cw + 0.6; x += 1.05)
      solid.push({ x, y: railY, z: baseZ + 2.0, s: 1.3, color: railTone });
    for (const bx of [cLeft - 0.3, cLeft + cw * 0.5, cLeft + cw + 0.3])
      solid.push({ x: bx, y: railY, z: baseZ + 1.2, s: 1.6, color: PALETTE.ironDark });
    // continuous glow seam at the curtain's open edge (hot core alternating
    // with dimmer neighbors)
    for (let y = 1.6; y <= topY - 0.4; y += 0.5)
      glow.push({
        x: edgeX, y, z: baseZ + 0.35, s: 0.55,
        color: Math.round(y * 2) % 2 === 0 ? T.glowWarm : mixColor(T.glowWarm, PALETTE.white, 0.4),
      });
    // continuous vertical glow smear on the wall beside the edge (overlapping
    // blocks — never a dashed ladder)
    for (let y = 1.8; y <= 7.2; y += 0.6)
      glow.push({
        x: edgeX + 0.8, y, z: faceZ + 0.3, s: 0.9,
        color: mixColor(T.glowWarm, PALETTE.black, 0.4 + (y - 1.8) * 0.035),
      });
    glow.push({ x: edgeX + 1.6, y: 3.2, z: faceZ + 0.3, s: 0.8, color: mixColor(T.glowWarm, PALETTE.black, 0.5) });
    glow.push({ x: edgeX + 1.6, y: 5.2, z: faceZ + 0.3, s: 0.75, color: mixColor(T.glowWarm, PALETTE.black, 0.58) });
    // …and a floor-spill cluster at the curtain's foot (brighter core,
    // stepped falloff outward)
    glow.push({
      x: edgeX + 0.35, y: 0.45, z: baseZ + 1.1, s: 1.0,
      color: mixColor(T.glowWarm, PALETTE.white, 0.35),
    });
    for (const [sx, sz, ss, dk] of [
      [edgeX + 1.0, baseZ + 0.75, 0.7, 0.35],
      [edgeX + 1.7, baseZ + 0.5, 0.65, 0.5],
      [edgeX - 0.3, baseZ + 0.7, 0.65, 0.42],
      [edgeX + 0.5, baseZ + 0.35, 0.7, 0.38],
      [edgeX + 1.3, baseZ + 1.3, 0.65, 0.5],
      [edgeX + 2.1, baseZ + 0.9, 0.6, 0.62],
    ] as Array<[number, number, number, number]>)
      glow.push({ x: sx, y: 0.4, z: sz, s: ss, color: mixColor(T.glowWarm, PALETTE.black, dk) });
  }

  // r7: floor dressing row along the left wall — pot cluster, crate, tray
  // stack, and a taped walk lane — the room stops being an empty disc.
  // Diorama-sized canvases only: the hardcoded offsets assume a ≥30-voxel
  // room and would blow past the tiny-canvas footprint clamp.
  if (wV >= 30 && dV >= 30)
  for (const [dx3, dz3, ds3, dc3] of [
    [-hx + 5, -hz + 6, 1.3, 'pot'], [-hx + 6.6, -hz + 6.4, 1.0, 'pot'],
    [-hx + 8.6, -hz + 5.8, 2.2, 'crate'], [-hx + 11, -hz + 6.2, 1.4, 'tray'],
  ] as Array<[number, number, number, string]>) {
    const tone = dc3 === 'pot' ? T.canvas : dc3 === 'crate' ? T.canvasBand : T.trayWhite;
    void dc3;
    solid.push({ x: dx3, y: floorTop + 0.15, z: dz3, s: ds3, color: tone });
    if (dc3 === 'pot') solid.push({ x: dx3, y: floorTop + 0.8, z: dz3, s: 0.7, color: mixColor(T.canvas, PALETTE.sand, 0.25) });
    if (dc3 === 'tray') solid.push({ x: dx3, y: floorTop + 0.75, z: dz3, s: 1.0, color: T.trayWhite });
  }
  if (wV >= 30 && dV >= 30)
    // r9: the walk lane is CONTINUOUS FLAT TAPE — overlapping low cubes
    // (pitch < size) hugging the floor. The r8 s0.85 cubes at 1.4 pitch were
    // both dashed AND proud: they read as a line of gold nuggets. r10: rides
    // on top of the concrete slab.
    for (let tx3 = -hx + 6; tx3 <= hx - 6; tx3 += 0.5)
      for (const tz3 of [-hz + 11.4, -hz + 12.8])
        solid.push({
          x: tx3, y: floorTop + 0.14, z: tz3, s: 0.62,
          color: rand() < 0.14 ? mixColor(T.tape, PALETTE.black, 0.35) : T.tape,
        });

  // conduit circuit: a continuous thicker tube standing proud of both far
  // walls, clearly below the top plate, with regular proud saddle clips,
  // an elbow at the corner and a visible drop into the junction box
  if (wV >= 16) {
    const cy = H - st * 1.6;
    const cz = -hz + st * 1.28;
    const cx = -hx + st * 1.28;
    const conduitStep = Math.max(1.1, wV / 140);
    let clip = 0;
    for (let x = -hx + 2.5; x <= hx - 2.5; x += conduitStep) {
      solid.push({ x, y: cy, z: cz, s: 1.25, color: PALETTE.metal });
      if (++clip % 6 === 0)
        solid.push({ x, y: cy, z: cz + 0.3, s: 1.6, color: PALETTE.metalDark }); // proud saddle
    }
    const jz = Math.max(-hz + 5, Math.min(hz * 0.4, hz - 4));
    clip = 0;
    for (let z = -hz + 3; z <= jz; z += conduitStep) {
      solid.push({ x: cx, y: cy, z, s: 1.25, color: PALETTE.metal });
      if (++clip % 6 === 0)
        solid.push({ x: cx + 0.3, y: cy, z, s: 1.6, color: PALETTE.metalDark });
    }
    solid.push({ x: cx, y: cy, z: cz, s: 1.5, color: PALETTE.metalDark }); // corner elbow
    // drop conduit into the junction box on the left wall
    const jy = Math.max(6, H * 0.42);
    for (let y = jy + 1.9; y <= cy - 0.75; y += 0.75)
      solid.push({ x: cx, y, z: jz, s: 1.05, color: PALETTE.metal });
    // junction box: lid seam, stub below, and a proud power LED (unlit)
    for (let dy = -1.4; dy <= 1.4; dy += 0.9)
      for (let dz = -1; dz <= 1; dz += 0.9)
        solid.push({
          x: cx, y: jy + dy, z: jz + dz, s: 0.95,
          color: dy > 1 ? mixColor(T.galvDark, PALETTE.white, 0.15) : T.galvDark,
        });
    solid.push({ x: cx, y: jy - 2.2, z: jz, s: 0.5, color: PALETTE.metalDark });
    glow.push({ x: cx + 0.55, y: jy + 0.4, z: jz + 0.35, s: 0.65, color: T.ledGreen });
    // outlet plate between curtain edge and panels: one proud oversized
    // plate with dark socket dots riding past its face — readable
    // hardware, not specks
    const ox = cLeft + cw + 2.2;
    for (const py of [2.8, 3.7])
      solid.push({ x: ox, y: py, z: -hz + st * 1.25, s: 1.7, color: outletPlate });
    for (const sx of [-0.4, 0.4])
      solid.push({ x: ox + sx, y: 3.5, z: -hz + st * 1.25 + 0.9, s: 0.42, color: PALETTE.metalDark });
    solid.push({ x: ox, y: 2.5, z: -hz + st * 1.25 + 0.9, s: 0.42, color: PALETTE.metalDark });
  }

  return group(glow.length > 0 ? [solidMesh(solid), glowMesh(glow)] : [solidMesh(solid)]);
}
