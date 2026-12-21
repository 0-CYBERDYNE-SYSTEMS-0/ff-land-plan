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
  mergeShellAssembly,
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
    color: tex.frpPanel.map ? '#eaf0f4' : '#e5ebf0',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.005,
    roughness: 0.56,
    metalness: 0.04,
    envMapIntensity: 0.40,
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
    color: '#46505a',
    roughness: 0.48,
    metalness: 0.62,
  });
  // Balanced cool-daylight 6500K pinning LED diffuser strips (crisp without whiteout glare)
  const pinningLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.76, 1.00, 1.12),
    toneMapped: false,
  });
  const pvcWhiteMat = new THREE.MeshStandardMaterial({
    color: '#eef2f5',
    roughness: 0.34,
    metalness: 0.06,
    envMapIntensity: 0.55,
  });
  const darkPortMat = new THREE.MeshStandardMaterial({
    color: '#1e242c',
    roughness: 0.65,
    metalness: 0.2,
  });
  const visionGlassMat = new THREE.MeshStandardMaterial({
    color: '#cfe6f2',
    transparent: true,
    opacity: 0.34,
    roughness: 0.10,
    metalness: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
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

  // Overhead 4" Schedule-40 white PVC fresh-air & ultrasonic fog distribution manifolds
  // with precision-spaced laminar air/mist discharge ports + corner fogger riser elbow
  const pipeY = deckY - Math.min(0.22, H * 0.10);
  const pvcR = 0.052 * (0.55 + 0.45 * scale);
  const headerRuns = depthM >= 3.2 ? [-halfD * 0.32, halfD * 0.32] : [0];
  for (const rz of headerRuns) {
    addCylinder(frame, pvcR, pvcR, Math.max(0.2, innerW - 0.24), 12, 0, pipeY, rz, pvcWhiteMat, { rotZ: Math.PI / 2 });
    // Stainless suspension clevis rings + laminar discharge port nozzles along PVC manifold
    const portCount = widthM >= 3 ? Math.max(4, Math.floor(widthM / 1.1)) : 2;
    for (let n = 0; n < portCount; n++) {
      const nx = portCount === 1 ? 0 : -innerW * 0.40 + (n / (portCount - 1)) * (innerW * 0.80);
      addCylinder(frame, pvcR + 0.008, pvcR + 0.008, 0.026, 10, nx, pipeY, rz, stainlessMat, { rotZ: Math.PI / 2 });
      addCylinder(frame, 0.006, 0.006, deckY - pipeY, 6, nx, (deckY + pipeY) * 0.5, rz, stainlessMat);
      addCylinder(frame, 0.014 * (0.6 + 0.4 * scale), 0.016 * (0.6 + 0.4 * scale), 0.04 * (0.6 + 0.4 * scale), 6, nx, pipeY - pvcR - 0.01, rz, darkPortMat);
      // Secondary stainless fine-mist brass fogger nozzle alternating along manifold
      if (n % 2 === 0) {
        addCylinder(frame, 0.010 * (0.6 + 0.4 * scale), 0.015 * (0.6 + 0.4 * scale), 0.055 * (0.6 + 0.4 * scale), 6, nx + 0.12 * scale, pipeY - pvcR - 0.015, rz, brassMat);
      }
    }
  }
  // Cross-header linking both PVC trunks + vertical riser descending to West utility fogger corner
  if (depthM >= 3.2 && widthM >= 3.0) {
    const riserX = -halfW + wallT + 0.24;
    addCylinder(frame, pvcR, pvcR, Math.abs(headerRuns[1]! - headerRuns[0]!) + 0.1, 10, riserX, pipeY, 0, pvcWhiteMat, { rotX: Math.PI / 2 });
    const riserH = Math.max(0.4, pipeY - 0.95);
    addCylinder(frame, pvcR * 0.95, pvcR * 0.95, riserH, 10, riserX, 0.95 + riserH * 0.5, headerRuns[1]!, pvcWhiteMat);
  }

  // IP65 vapor-tight 6500K cool-daylight pinning LED strips mounted along aisle ceiling + vertical side strips
  const ledY = deckY - 0.045;
  const ledLen = Math.min(1.5, Math.max(0.18, widthM * 0.38));
  const ledWid = Math.min(0.08, depthM * 0.05);
  const ledOffsets = widthM >= 4.5 ? [-halfW * 0.44, 0, halfW * 0.44] : [0];
  for (const lx of ledOffsets) {
    addBox(frame, ledLen * 0.86, 0.026, ledWid + 0.024, lx, ledY, 0, stainlessMat, { castShadow: false });
    addBox(frame, ledLen * 0.78, 0.009, ledWid * 0.62, lx, ledY - 0.015, 0, pinningLedMat, { castShadow: false, receiveShadow: false });
  }
  // Vertical IP65 side-wall photoperiod strips illuminating lower mushroom fruiting tiers
  if (scale >= 0.5 && H >= 2.0 && widthM >= 4.0) {
    const stripH = Math.min(1.45, deckY * 0.56);
    const stripY = Math.min(deckY * 0.52, 1.35);
    for (const sx of [-halfW * 0.52, halfW * 0.52]) {
      addBox(wallNorth, 0.042, stripH, 0.022, sx, stripY, -halfD + wallT + 0.014, stainlessMat, { castShadow: false });
      addBox(wallNorth, 0.024, stripH - 0.06, 0.010, sx, stripY, -halfD + wallT + 0.026, pinningLedMat, { castShadow: false, receiveShadow: false });
    }
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extMat, frpMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extMat, frpMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extMat, frpMat, 0.4, 0.5);
  // Hygienic stainless FRP vertical panel H-trim seams along interior walls
  if (scale >= 0.45) {
    const seamCols = Math.max(2, Math.min(8, Math.round(widthM / 1.25)));
    for (let i = 1; i < seamCols; i++) {
      const sx = -halfW + (i / seamCols) * widthM;
      addBox(wallNorth, 0.022, deckY - coveH, 0.010, sx, (deckY + coveH) * 0.5, -halfD + wallT + 0.004, stainlessMat, { castShadow: false });
    }
  }

  // North HEPA intake louver assembly framed cleanly with stainless casing, sill & supply duct riser
  if (scale >= 0.4) {
    const hepaW = Math.min(1.55, widthM * 0.24);
    const hepaH = Math.min(0.68, deckY * 0.28);
    const hepaY = Math.min(deckY - hepaH / 2 - 0.22, Math.max(hepaH / 2 + 0.22, deckY * 0.66));
    const wallInnerZ = -halfD + wallT;
    const frameT = 0.052;
    // Dark recessed plenum backing
    addBox(wallNorth, hepaW, hepaH, 0.036, 0, hepaY, wallInnerZ + 0.018, darkPortMat);
    // Flanged brushed-stainless perimeter bezel frame & overhanging sill trim
    addBox(wallNorth, hepaW + frameT * 2, frameT, 0.058, 0, hepaY + hepaH / 2 + frameT / 2, wallInnerZ + 0.028, stainlessMat);
    addBox(wallNorth, hepaW + frameT * 2.4, frameT * 1.15, 0.072, 0, hepaY - hepaH / 2 - frameT / 2, wallInnerZ + 0.034, stainlessMat);
    addBox(wallNorth, frameT, hepaH, 0.058, -hepaW / 2 - frameT / 2, hepaY, wallInnerZ + 0.028, stainlessMat);
    addBox(wallNorth, frameT, hepaH, 0.058, hepaW / 2 + frameT / 2, hepaY, wallInnerZ + 0.028, stainlessMat);
    // 6 crisp evenly spaced anodized airfoil louver blades
    const blades = 6;
    for (let i = 0; i < blades; i++) {
      const by = hepaY - hepaH * 0.38 + (i / (blades - 1)) * (hepaH * 0.76);
      addBox(wallNorth, hepaW - 0.04, 0.016, 0.056, 0, by, wallInnerZ + 0.036, hepaMat, { rotX: 0.38, castShadow: false });
    }
    // Vertical stainless duct collar riser connecting HEPA hood cleanly into ceiling deck
    const riserBot = hepaY + hepaH / 2 + frameT;
    const riserH = deckY - riserBot;
    if (riserH > 0.06) {
      addBox(wallNorth, Math.min(0.68, hepaW * 0.56), riserH, 0.14, 0, riserBot + riserH / 2, wallInnerZ + 0.07, stainlessMat);
    }
  }

  // South wall with insulated hygienic walk-in cooler door, stainless latch & vision glass
  const doorW = Math.min(1.05, Math.max(0.22, widthM * 0.25));
  const doorH = Math.min(deckY * 0.85, 2.15);
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideW / 2, sideW, 0, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideW / 2, sideW, 0, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extMat, frpMat, 0.4, 0.5);
  addBox(wallSouth, doorW - 0.02, doorH, wallT * 0.55, 0, doorH / 2, halfD - wallT * 0.5, doorMat);
  if (scale >= 0.45 && doorH >= 1.5) {
    addBox(wallSouth, doorW + 0.06, 0.045, wallT + 0.015, 0, doorH + 0.02, halfD - wallT * 0.5, stainlessMat);
    addPlane(wallSouth, doorW * 0.36, 0.44, 0, doorH * 0.72, halfD - wallT * 0.82, visionGlassMat, { rotY: Math.PI });
    addBox(wallSouth, 0.06, 0.24, 0.05, doorW * 0.36, 1.05, halfD - wallT * 0.84, stainlessMat);
  }

  // --- 3. Roof Deck (flush top at y = H) ------------------------------------
  const roofT = Math.max(0.03, H - deckY);
  addBox(roof, widthM, roofT, depthM, 0, deckY + roofT / 2, 0, roofDeckMat, { tilesPerMeter: 0.35 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, frpMat, { rotX: Math.PI / 2 });

  mergeShellAssembly(asm);
  return asm.root;
}
