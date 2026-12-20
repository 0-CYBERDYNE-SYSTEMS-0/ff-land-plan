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
    color: tex.frpPanel.map ? '#f3f7fa' : '#eaf0f4',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.005,
    roughness: 0.42,
    metalness: 0.06,
    envMapIntensity: 0.62,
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
    color: '#cfd8df',
    map: tex.corrugatedSteel.map,
    bumpMap: tex.corrugatedSteel.bumpMap,
    bumpScale: 0.006,
    roughness: 0.40,
    metalness: 0.54,
  });
  const ledHousingMat = new THREE.MeshStandardMaterial({
    color: '#313a44',
    roughness: 0.36,
    metalness: 0.65,
  });
  const ledHdrMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.38, 1.46, 1.54),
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
  if (scale >= 0.5) {
    for (let i = 1; i < bayCount; i++) {
      const dx = -halfW + (i / bayCount) * widthM;
      const dropH = Math.max(0.4, pipeY - 1.1);
      addCylinder(frame, pipeR * 0.65, pipeR * 0.65, dropH, 8, dx, 1.1 + dropH / 2, headerZ + 0.02, stainlessMat);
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
      addBox(frame, fixLen, 0.045 * (0.5 + 0.5 * scale), fixWid, cx, ledY, rz, ledHousingMat, { castShadow: false });
      addBox(frame, fixLen * 0.92, 0.012, fixWid * 0.72, cx, ledY - 0.028, rz, ledHdrMat, { castShadow: false, receiveShadow: false });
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
  // Roll-up hood box & side tracks (kept inside outer footprint)
  if (scale >= 0.4) {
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

  return asm.root;
}
