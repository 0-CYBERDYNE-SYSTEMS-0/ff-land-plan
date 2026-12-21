/**
 * Architectural PBR Insulated FRP Indoor Shrimp RAS Hall Shell.
 *
 * Features:
 * - White/cool-gray insulated FRP wall panels with cool-slate steel exterior cladding.
 * - Galvanized steel portal columns & open-web roof trusses inside `frame`.
 * - Perimeter concrete/sanitary curb & stainless floor drain grates along outer
 *   walls ONLY (zero floor slab covering center `(0, 0)`).
 * - Overhead blue/stainless compressed-air header manifold + column drop lines.
 * - South insulated roll-up service door, roof exhaust hood vents, and bright
 *   cool-daylight unlit HDR LED high-bay strips.
 * - Strictly bounded inside `widthM × heightM × depthM` across full & 0.5 m test scales.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import { getShellTextures } from '@/three/shellTextures';
import {
  addBox,
  addCylinder,
  addDoubleFaceWallPanel,
  addPlane,
  addStrut,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchShrimpRasShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.6, 1.4);
  const asm = createShellAssembly('arch:shrimp-ras', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const roofTex = getPbrTextureSet('roof', 1, 1);
  const concreteTex = getPbrTextureSet('concrete', 1, 1);

  const wallT = 0.06 * (0.55 + 0.45 * scale);
  const curbH = Math.min(0.22, H * 0.12) * (0.55 + 0.45 * scale);
  const curbT = 0.045 * (0.5 + 0.5 * scale);
  const colW = 0.11 * (0.45 + 0.55 * scale);
  const deckY = H - Math.min(0.18, H * 0.08);
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);

  // --- Calibrated PBR Materials ---------------------------------------------
  const frpMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#eaf0f4' : '#e4eaee',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.005,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.42,
  });
  const extCladMat = new THREE.MeshStandardMaterial({
    color: '#5b6a78',
    map: tex.corrugatedSteel.map,
    bumpMap: tex.corrugatedSteel.bumpMap,
    bumpScale: 0.008,
    normalMap: roofTex.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.52,
    metalness: 0.42,
    envMapIntensity: 0.85,
  });
  const galvMat = new THREE.MeshStandardMaterial({
    color: '#b8c4ce',
    roughness: 0.34,
    metalness: 0.78,
    envMapIntensity: 1.05,
  });
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: '#d2dbe3',
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#67737d',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.78,
    metalness: 0.06,
  });
  const airPipeMat = new THREE.MeshStandardMaterial({
    color: '#1b7fb5',
    roughness: 0.28,
    metalness: 0.58,
    envMapIntensity: 1.0,
  });
  const drainMat = new THREE.MeshStandardMaterial({
    color: '#46515c',
    roughness: 0.38,
    metalness: 0.76,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: '#e2ebf2',
    bumpMap: tex.corrugatedSteel.bumpMap,
    bumpScale: 0.006,
    roughness: 0.42,
    metalness: 0.5,
  });
  const ledHousingMat = new THREE.MeshStandardMaterial({
    color: '#313a44',
    roughness: 0.36,
    metalness: 0.65,
  });
  // Crisp high-CRI diffused LED panels without whiteout bloom hotspots on FRP ceiling
  const ledHdrMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.06, 1.10, 1.14),
    toneMapped: false,
  });
  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: '#687684',
    normalMap: roofTex.normalMap,
    roughness: 0.55,
    metalness: 0.45,
  });
  const accentStripeMat = new THREE.MeshStandardMaterial({
    color: '#1f8ea8',
    roughness: 0.42,
    metalness: 0.2,
  });

  // --- 1. Always-Visible Frame: Portal Columns, Trusses, Curbs, Drains & Air Header
  const bayCount = widthM >= 8 ? Math.max(2, Math.round(widthM / 4.0)) : 1;
  const doorW = Math.min(2.6, Math.max(0.28, widthM * 0.28));

  for (let i = 0; i <= bayCount; i++) {
    const px = -halfW + colW / 2 + (i / bayCount) * (widthM - colW);
    for (const sz of [-1, 1]) {
      if (sz > 0 && Math.abs(px) < (doorW + colW) / 2) continue;
      const pz = sz * (halfD - colW / 2);
      addBox(frame, colW, deckY, colW, px, deckY / 2, pz, galvMat);
    }
    // Overhead galvanized roof truss bottom & top chords + diagonal webs
    const trussH = Math.min(0.32, Math.max(0.08, H * 0.09));
    const botY = deckY - trussH;
    addBox(frame, colW * 0.8, 0.055 * (0.5 + 0.5 * scale), Math.max(0.1, depthM - colW * 2), px, botY, 0, galvMat);
    addBox(frame, colW * 0.8, 0.055 * (0.5 + 0.5 * scale), Math.max(0.1, depthM - colW * 2), px, deckY - 0.03, 0, galvMat);
    if (scale >= 0.45) {
      const webCount = Math.max(2, Math.round(depthM / 2.2));
      for (let w = 0; w < webCount; w++) {
        const z0 = -halfD + colW + (w / webCount) * (depthM - colW * 2);
        const z1 = -halfD + colW + ((w + 1) / webCount) * (depthM - colW * 2);
        addStrut(
          frame,
          new THREE.Vector3(px, w % 2 === 0 ? botY : deckY - 0.03, z0),
          new THREE.Vector3(px, w % 2 === 0 ? deckY - 0.03 : botY, z1),
          0.018 * (0.6 + 0.4 * scale),
          galvMat,
        );
      }
    }
  }

  // Perimeter concrete curbs & stainless drain grates hugging outer walls ONLY (never center!)
  const curbZ = halfD - wallT - curbT / 2;
  const curbX = halfW - wallT - curbT / 2;
  addBox(frame, innerW, curbH, curbT, 0, curbH / 2, -curbZ, curbMat);
  addBox(frame, curbT, curbH, innerD, -curbX, curbH / 2, 0, curbMat);
  addBox(frame, curbT, curbH, innerD, curbX, curbH / 2, 0, curbMat);
  // Interrupted south curb framing the service doorway
  const southSegW = Math.max(0, (innerW - doorW) / 2);
  if (southSegW > 0.08) {
    addBox(frame, southSegW, curbH, curbT, -doorW / 2 - southSegW / 2, curbH / 2, curbZ, curbMat);
    addBox(frame, southSegW, curbH, curbT, doorW / 2 + southSegW / 2, curbH / 2, curbZ, curbMat);
  }
  // Thin stainless floor drain grates hugging perimeter edges (outside center zone)
  if (scale >= 0.45) {
    const grateW = Math.min(0.16, depthM * 0.06);
    const grateOffsetZ = halfD - wallT - curbT - grateW * 0.6;
    const grateOffsetX = halfW - wallT - curbT - grateW * 0.6;
    addBox(frame, Math.max(0.2, innerW - curbT * 2), 0.012, grateW, 0, 0.006, -grateOffsetZ, drainMat);
    addBox(frame, grateW, 0.012, Math.max(0.2, innerD - curbT * 2), -grateOffsetX, 0.006, 0, drainMat);
    addBox(frame, grateW, 0.012, Math.max(0.2, innerD - curbT * 2), grateOffsetX, 0.006, 0, drainMat);
  }

  // Overhead compressed-air header pipe (blue anodized) + stainless column drop lines
  const pipeR = 0.032 * (0.45 + 0.55 * scale);
  const pipeY = deckY - Math.min(0.38, H * 0.14);
  const headerZ = -halfD + wallT + Math.min(0.35, depthM * 0.22);
  addCylinder(frame, pipeR, pipeR, Math.max(0.2, innerW - 0.1), 10, 0, pipeY, headerZ, airPipeMat, { rotZ: Math.PI / 2 });
  const oxygen = new THREE.MeshStandardMaterial({ color: '#168458', roughness: 0.38, metalness: 0.32 });
  const pvc = new THREE.MeshStandardMaterial({ color: '#dde6ed', roughness: 0.4 });
  addCylinder(frame, pipeR * 0.7, pipeR * 0.7, innerW - 0.1, 12, 0, pipeY, headerZ + 0.12 * scale, oxygen, { rotZ: Math.PI / 2 });
  if (widthM >= 2 && depthM >= 2) {
    const z = -halfD + wallT + 0.104;
    const y = Math.min(1.1, pipeY * 0.66);
    addCylinder(frame, 0.036, 0.036, innerW - 0.1, 16, 0, y, z, pvc, { rotZ: Math.PI / 2 });
    for (let i = 0; i <= bayCount; i++) {
      const x = THREE.MathUtils.clamp(-halfW + colW / 2 + i * (widthM - colW) / bayCount, -halfW + 0.16, halfW - 0.16);
      addBox(frame, 0.044, deckY - pipeY, 0.044, x, (deckY + pipeY) / 2, headerZ + 0.06, galvMat);
      addBox(frame, 0.044, 0.036, headerZ + halfD + 0.12, x, pipeY + pipeR, (headerZ - halfD + 0.12) / 2, galvMat);
      addCylinder(frame, 0.022, 0.022, headerZ - z, 12, x, pipeY, (z + headerZ) / 2, airPipeMat, { rotX: Math.PI / 2 });
      addCylinder(frame, 0.022, 0.022, pipeY - y, 12, x, (pipeY + y) / 2, z, airPipeMat);
      addCylinder(frame, 0.042, 0.042, 0.12, 12, x, y + 0.034, z, pvc);
      addBox(frame, 0.13, 0.024, 0.04, x, y + 0.15, z + 0.03, accentStripeMat);
    }
  }

  // Cool-daylight HDR LED high-bay light strips suspended under roof deck
  const ledRows = depthM >= 5 ? 2 : 1;
  const ledCols = widthM >= 6 ? Math.max(2, Math.floor(widthM / 4.2)) : 1;
  const ledY = deckY - Math.min(0.36, H * 0.13);
  const fixLen = Math.min(1.6, Math.max(0.18, (widthM / ledCols) * 0.45));
  const fixWid = Math.min(0.24, Math.max(0.06, depthM * 0.08));
  for (let r = 0; r < ledRows; r++) {
    const rz = ledRows === 1 ? 0 : -halfD * 0.44 + (r / (ledRows - 1)) * (depthM * 0.44);
    for (let c = 0; c < ledCols; c++) {
      const cx = ledCols === 1 ? 0 : -halfW * 0.62 + (c / (ledCols - 1)) * (widthM * 0.62);
      addBox(frame, fixLen, 0.048 * (0.5 + 0.5 * scale), fixWid + 0.03, cx, ledY, rz, ledHousingMat, { castShadow: false });
      addBox(frame, fixLen * 0.90, 0.010, fixWid * 0.68, cx, ledY - 0.026, rz, ledHdrMat, { castShadow: false, receiveShadow: false });
    }
  }

  // --- 2. Cutaway Walls (North, South with roll-up door, East, West) ---------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extCladMat, frpMat, 0.35, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extCladMat, frpMat, 0.35, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extCladMat, frpMat, 0.35, 0.5);

  // Subtle aqua-teal perimeter architectural fascia band along exterior top edge
  const bandH = Math.min(0.2, deckY * 0.12);
  addBox(wallNorth, widthM, bandH, 0.012, 0, deckY - bandH / 2, -halfD + 0.006, accentStripeMat, { castShadow: false });
  addBox(wallEast, 0.012, bandH, depthM, halfW - 0.006, deckY - bandH / 2, 0, accentStripeMat, { castShadow: false });
  addBox(wallWest, 0.012, bandH, depthM, -halfW + 0.006, deckY - bandH / 2, 0, accentStripeMat, { castShadow: false });

  // South wall split around insulated roll-up service door
  const doorH = Math.min(deckY * 0.84, 2.55);
  const leftW = Math.max(0, halfW - doorW / 2);
  if (leftW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + leftW / 2, leftW, 0, deckY, halfD, wallT, extCladMat, frpMat, 0.35, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - leftW / 2, leftW, 0, deckY, halfD, wallT, extCladMat, frpMat, 0.35, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extCladMat, frpMat, 0.35, 0.5);
  addBox(wallSouth, doorW, doorH, wallT * 0.55, 0, doorH / 2, halfD - wallT * 0.5, doorMat);
  // Ribbed insulated slats, with the same cool finish on both faces.
  for (let y = 0.1; y < doorH; y += 0.13) {
    addBox(wallSouth, doorW, 0.022, wallT * 0.8, 0, y, halfD - wallT / 2, doorMat);
  }
  if (widthM >= 2 && depthM >= 2) {
    const w = Math.min(0.98, doorW * 0.92);
    const z = halfD - wallT - 0.42;
    addBox(wallSouth, w, 0.014, 0.68, 0, 0.007, z, ledHousingMat);
    addBox(wallSouth, w - 0.06, 0.002, 0.62, 0, 0.015, z, accentStripeMat);
    for (let i = -4; i <= 4; i++) addBox(wallSouth, w - 0.08, 0.004, 0.015, 0, 0.016, z + i * 0.064, drainMat);
  }
  if (widthM >= 4 && depthM >= 3 && deckY >= 2.35) {
    // Washdown cabinet on the west wall. The green lens is the live one.
    const x = -halfW + wallT;
    const z = -halfD + 1.18;
    addBox(wallWest, 0.22, 0.84, 0.65, x + 0.11, 1.39, z, galvMat);
    addBox(wallWest, 0.03, 0.8, 0.61, x + 0.23, 1.39, z, doorMat);
    addBox(wallWest, 0.025, 0.31, 0.46, x + 0.25, 1.51, z, ledHousingMat);
    for (let i = 0; i < 3; i++) {
      addBox(wallWest, 0.008, 0.035, 0.33 - i * 0.067, x + 0.264, 1.58 - i * 0.073, z + i * 0.033, i === 0 ? oxygen : accentStripeMat);
    }
    addCylinder(wallWest, 0.019, 0.019, 0.78, 12, x + 0.1, 0.59, z, stainlessMat);
    addCylinder(wallWest, 0.032, 0.032, 0.4, 12, x + 0.11, 2, z, drainMat);
    ['#29ec85', '#fbae19', '#d62e27'].forEach((color, i) => {
      const lens = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: i ? 0.04 : 0.75 });
      addCylinder(wallWest, 0.05, 0.05, 0.079, 16, x + 0.11, 1.96 + i * 0.09, z, lens);
    });

    // Recessed sample basin, drainboard and gooseneck on the north return.
    const sinkX = (widthM - colW) / (2 * bayCount) - halfW + colW / 2;
    const back = -halfD + wallT;
    addBox(wallNorth, 1.32, 0.08, 0.15, sinkX, 0.86, back + 0.075, stainlessMat);
    addBox(wallNorth, 1.32, 0.08, 0.06, sinkX, 0.86, back + 0.53, stainlessMat);
    addBox(wallNorth, 0.11, 0.08, 0.35, sinkX - 0.605, 0.86, back + 0.325, stainlessMat);
    addBox(wallNorth, 0.69, 0.08, 0.35, sinkX + 0.315, 0.86, back + 0.325, stainlessMat);
    const basin = sinkX - 0.29;
    addBox(wallNorth, 0.54, 0.025, 0.37, basin, 0.701, back + 0.325, galvMat);
    addCylinder(wallNorth, 0.037, 0.037, 0.01, 16, basin, 0.714, back + 0.325, drainMat);
    for (const side of [-1, 1]) {
      addBox(wallNorth, 0.012, 0.19, 0.36, basin + side * 0.26, 0.8, back + 0.325, stainlessMat);
      addBox(wallNorth, 0.52, 0.19, 0.012, basin, 0.8, back + 0.325 + side * 0.175, stainlessMat);
    }
    for (const side of [-1, 1]) {
      addBox(wallNorth, 0.045, 0.82, 0.045, sinkX + side * 0.59, 0.41, back + 0.51, stainlessMat);
    }
    addCylinder(wallNorth, 0.019, 0.019, 0.4, 12, basin, 1.1, back + 0.035, stainlessMat);
    addCylinder(wallNorth, 0.019, 0.019, 0.28, 12, basin, 1.3, back + 0.17, stainlessMat, { rotX: Math.PI / 2 });
    addCylinder(wallNorth, 0.019, 0.019, 0.09, 12, basin, 1.26, back + 0.3, stainlessMat);

    for (const side of [-1, 1]) {
      const wall = side < 0 ? wallWest : wallEast;
      const cx = side * (halfW - wallT / 2);
      addBox(wall, wallT + 0.01, 0.61, 1.04, cx, deckY - 0.62, 0.36, drainMat);
      for (let i = -3; i <= 3; i++) {
        addBox(wall, 0.11, 0.012, 0.99, cx, deckY - 0.62 + i * 0.078, 0.36, galvMat, { rotZ: -side * 0.48 });
      }
    }
  }
  // Roll-up hood box & side tracks (kept inside outer footprint)
  if (scale >= 0.4) {
    for (const side of [-1, 1]) {
      addBox(wallSouth, 0.055, doorH, wallT, side * (doorW / 2 + 0.022), doorH / 2, halfD - wallT, galvMat);
    }
    addBox(wallSouth, doorW + 0.12, Math.min(0.24, Math.max(0.08, deckY - doorH)), 0.16 * scale, 0, doorH + Math.min(0.12, (deckY - doorH) * 0.5), halfD - wallT - 0.08 * scale, galvMat);
    addBox(wallSouth, widthM, bandH, 0.012, 0, deckY - bandH / 2, halfD - 0.006, accentStripeMat, { castShadow: false });
  }

  // --- 3. Roof Deck & Exhaust Hood Vents (top flush at y = H) ---------------
  const roofThick = Math.min(0.10, Math.max(0.03, H - deckY));
  addBox(roof, widthM, roofThick, depthM, 0, deckY + roofThick / 2, 0, roofDeckMat, { tilesPerMeter: 0.25 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, frpMat, { rotX: Math.PI / 2, tilesPerMeter: 0.4 });
  // Roof exhaust hood vents tucked strictly within [deckY, H]
  const ventH = Math.max(0.02, H - (deckY + roofThick));
  if (ventH > 0.015) {
    const ventCount = widthM >= 8 ? 3 : widthM >= 4 ? 2 : 1;
    const ventW = Math.min(0.75, widthM * 0.16);
    const ventD = Math.min(0.75, depthM * 0.2);
    for (let v = 0; v < ventCount; v++) {
      const vx = ventCount === 1 ? 0 : -halfW * 0.52 + (v / (ventCount - 1)) * (widthM * 0.52);
      addBox(roof, ventW, ventH, ventD, vx, deckY + roofThick + ventH / 2, 0, stainlessMat);
    }
  }

  mergeShellAssembly(asm);
  return asm.root;
}
