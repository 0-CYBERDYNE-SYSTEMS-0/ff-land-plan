/**
 * Architectural PBR High-Humidity Mushroom Fruiting House Shell.
 *
 * Features:
 * - Hygienic insulated white FRP walls with slate exterior cladding.
 * - Perimeter stainless floor drain strips along edges only (zero center floor slab).
 * - Overhead stainless misting header pipe with brass nozzles inside `frame`.
 * - North HEPA intake louver + south insulated hygienic swing door.
 * - Soft cool-blue unlit HDR pinning signal LED strips.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import { getShellTextures } from '@/three/shellTextures';
import {
  addBox,
  addCylinder,
  addDoubleFaceWallPanel,
  addPlane,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchMushroomHouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.0, 1.4);
  const asm = createShellAssembly('arch:mushroom-house', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const roofTex = getPbrTextureSet('roof', 1, 1);

  const wallT = 0.06 * (0.5 + 0.5 * scale);
  const coveH = Math.min(0.16, H * 0.1) * (0.55 + 0.45 * scale);
  const coveT = 0.02 * (0.5 + 0.5 * scale);
  const deckY = H - Math.min(0.14, H * 0.07);
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);

  // --- Materials ------------------------------------------------------------
  const frpMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#f5f8fb' : '#eef3f7',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.005,
    roughness: 0.40,
    metalness: 0.05,
    envMapIntensity: 0.58,
  });
  const extMat = new THREE.MeshStandardMaterial({
    color: '#4c545c',
    normalMap: roofTex.normalMap,
    roughness: 0.62,
    metalness: 0.34,
  });
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: '#cfd8e0',
    roughness: 0.24,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });
  const drainMat = new THREE.MeshStandardMaterial({
    color: '#505a64',
    roughness: 0.36,
    metalness: 0.8,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#cfa444',
    roughness: 0.28,
    metalness: 0.88,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: '#d6dde3',
    roughness: 0.36,
    metalness: 0.45,
  });
  const hepaMat = new THREE.MeshStandardMaterial({
    color: '#6b757f',
    roughness: 0.45,
    metalness: 0.68,
  });
  // Soft cool-blue pinning signal LEDs (selective bloom)
  const pinningLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.35, 1.05, 1.52),
    toneMapped: false,
  });
  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: '#444c54',
    normalMap: roofTex.normalMap,
    roughness: 0.6,
    metalness: 0.38,
  });

  // --- 1. Always-Visible Frame: Stainless Corner Guards, Drains, Misting & Pinning LEDs
  const pilW = 0.07 * (0.45 + 0.55 * scale);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, pilW, deckY, pilW, sx * (halfW - pilW / 2), deckY / 2, sz * (halfD - pilW / 2), stainlessMat);
    }
  }

  // Sanitary cove base + perimeter stainless floor drain strips along edges only
  const coveZ = halfD - wallT - coveT / 2;
  const coveX = halfW - wallT - coveT / 2;
  addBox(frame, innerW, coveH, coveT, 0, coveH / 2, -coveZ, stainlessMat);
  addBox(frame, coveT, coveH, innerD, -coveX, coveH / 2, 0, stainlessMat);
  addBox(frame, coveT, coveH, innerD, coveX, coveH / 2, 0, stainlessMat);
  if (scale >= 0.45) {
    const stripW = Math.min(0.14, depthM * 0.06);
    addBox(frame, Math.max(0.2, innerW - coveT * 2), 0.012, stripW, 0, 0.006, -(halfD - wallT - coveT - stripW * 0.6), drainMat);
    addBox(frame, stripW, 0.012, Math.max(0.2, innerD - coveT * 2), -(halfW - wallT - coveT - stripW * 0.6), 0.006, 0, drainMat);
    addBox(frame, stripW, 0.012, Math.max(0.2, innerD - coveT * 2), halfW - wallT - coveT - stripW * 0.6, 0.006, 0, drainMat);
  }

  // Overhead stainless misting header pipe with brass fogging nozzles
  const pipeY = deckY - Math.min(0.24, H * 0.12);
  const headerRuns = depthM >= 4 ? [-halfD * 0.34, halfD * 0.34] : [0];
  for (const rz of headerRuns) {
    addCylinder(frame, 0.022 * (0.5 + 0.5 * scale), 0.022 * (0.5 + 0.5 * scale), Math.max(0.2, innerW - 0.16), 8, 0, pipeY, rz, stainlessMat, { rotZ: Math.PI / 2 });
    const nozzleCount = widthM >= 3 ? Math.max(3, Math.floor(widthM / 1.8)) : 2;
    for (let n = 0; n < nozzleCount; n++) {
      const nx = nozzleCount === 1 ? 0 : -innerW * 0.38 + (n / (nozzleCount - 1)) * (innerW * 0.76);
      addCylinder(frame, 0.012 * (0.6 + 0.4 * scale), 0.018 * (0.6 + 0.4 * scale), 0.06 * (0.6 + 0.4 * scale), 6, nx, pipeY - 0.035 * (0.6 + 0.4 * scale), rz, brassMat);
    }
  }

  // Soft cool-blue pinning signal LED strips mounted under ceiling
  const ledY = deckY - 0.04;
  const ledLen = Math.min(1.6, Math.max(0.18, widthM * 0.42));
  const ledWid = Math.min(0.08, depthM * 0.06);
  const ledOffsets = widthM >= 4.5 ? [-halfW * 0.42, 0, halfW * 0.42] : [0];
  for (const lx of ledOffsets) {
    addBox(frame, ledLen * 0.85, 0.02, ledWid, lx, ledY, 0, stainlessMat, { castShadow: false });
    addBox(frame, ledLen * 0.8, 0.012, ledWid * 0.7, lx, ledY - 0.018, 0, pinningLedMat, { castShadow: false, receiveShadow: false });
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extMat, frpMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extMat, frpMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extMat, frpMat, 0.4, 0.5);

  // North HEPA intake louver assembly
  if (scale >= 0.4) {
    const hepaW = Math.min(1.2, widthM * 0.36);
    const hepaH = Math.min(0.85, deckY * 0.4);
    const hepaY = Math.min(deckY - hepaH / 2 - 0.12, Math.max(hepaH / 2 + 0.18, deckY * 0.62));
    addBox(wallNorth, hepaW, hepaH, 0.05, 0, hepaY, -halfD + wallT + 0.02, hepaMat);
    for (let i = 0; i < 4; i++) {
      addBox(wallNorth, hepaW - 0.08, 0.02, 0.06, 0, hepaY - hepaH * 0.3 + (i / 3) * (hepaH * 0.6), -halfD + wallT + 0.04, stainlessMat, { rotX: 0.3, castShadow: false });
    }
  }

  // South wall with insulated hygienic swing door
  const doorW = Math.min(1.05, Math.max(0.22, widthM * 0.25));
  const doorH = Math.min(deckY * 0.85, 2.15);
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideW / 2, sideW, 0, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideW / 2, sideW, 0, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
  addBox(wallSouth, doorW - 0.02, doorH, wallT * 0.55, 0, doorH / 2, halfD - wallT * 0.5, doorMat);

  // --- 3. Roof Deck (flush top at y = H) ------------------------------------
  const roofT = Math.max(0.03, H - deckY);
  addBox(roof, widthM, roofT, depthM, 0, deckY + roofT / 2, 0, roofDeckMat, { tilesPerMeter: 0.35 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, frpMat, { rotX: Math.PI / 2 });

  return asm.root;
}
