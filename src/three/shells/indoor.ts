/**
 * Architectural PBR Commercial Hygienic Indoor Grow Room Shell.
 *
 * Features:
 * - Clean commercial satin-white insulated FRP interior panels (with subtle
 *   pebble texture & vertical divider seams) + cool architectural slate exterior.
 * - Dark sanitary rubber cove base (12 cm tall, 1.8 cm thin hugging inner walls;
 *   ZERO fake 32 cm floor slab, ZERO fake yellow floor tape or crates).
 * - Clean overhead suspended aluminum T-grid frame.
 * - Insulated galvanized HVAC supply duct trunk with recessed louvered air diffusers.
 * - Slim commercial full-spectrum ceiling LED panels (HDR bloom strips).
 * - Insulated commercial steel access door with vision glass + stainless lever
 *   and wall-mounted environmental climate controller panel.
 */
import * as THREE from 'three';
import { getShellTextures } from '@/three/shellTextures';
import {
  addBox,
  addDoubleFaceWallPanel,
  addPlane,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchIndoorShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.6, 1.6);
  const asm = createShellAssembly('arch:grow-room', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();

  const wallT = 0.045 * (0.7 + 0.3 * scale);
  const coveH = 0.12 * (0.7 + 0.3 * scale);
  const coveT = 0.016;

  // --- Calibrated PBR Materials ---------------------------------------------
  const frpMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#ffffff' : '#eef1f5',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.003,
    roughness: 0.58,
    metalness: 0.05,
    envMapIntensity: 0.36,
  });
  const exteriorMat = new THREE.MeshStandardMaterial({
    color: '#4f5864',
    roughness: 0.72,
    metalness: 0.14,
  });
  const coveMat = new THREE.MeshStandardMaterial({
    color: '#252931',
    roughness: 0.76,
    metalness: 0.06,
  });
  const tGridMat = new THREE.MeshStandardMaterial({
    color: '#d4dce4',
    roughness: 0.42,
    metalness: 0.48,
  });
  const hvacMat = new THREE.MeshStandardMaterial({
    color: '#bcc6d0',
    roughness: 0.44,
    metalness: 0.64,
    envMapIntensity: 0.55,
  });
  const diffuserMat = new THREE.MeshStandardMaterial({
    color: '#6b7480',
    roughness: 0.45,
    metalness: 0.65,
  });
  const ledFrameMat = new THREE.MeshStandardMaterial({
    color: '#dce2e8',
    roughness: 0.36,
    metalness: 0.55,
  });
  const ledGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.03, 1.01, 0.96),
    toneMapped: false,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: '#c2cad2',
    roughness: 0.38,
    metalness: 0.56,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#d6ebf6',
    transparent: true,
    opacity: 0.32,
    roughness: 0.10,
    metalness: 0.15,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const ctrlHousingMat = new THREE.MeshStandardMaterial({
    color: '#1f242c',
    roughness: 0.45,
    metalness: 0.4,
  });
  const lcdMat = new THREE.MeshBasicMaterial({
    color: tex.controllerLcd.map ? new THREE.Color(1.18, 1.22, 1.20) : new THREE.Color(0.2, 0.9, 0.85),
    map: tex.controllerLcd.map,
    toneMapped: false,
  });

  // --- 1. Always-Visible Frame: Corner Pilasters, Sanitary Cove Base, T-Grid, HVAC & LEDs
  const pilasterSz = 0.07 * (0.7 + 0.3 * scale);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, pilasterSz, H, pilasterSz, sx * (halfW - pilasterSz / 2), H / 2, sz * (halfD - pilasterSz / 2), tGridMat);
    }
  }

  // Sanitary dark rubber cove base hugging all 4 inner edges (ZERO center floor slab!)
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);
  const coveZ = halfD - wallT - coveT / 2;
  const coveX = halfW - wallT - coveT / 2;
  addBox(frame, innerW, coveH, coveT, 0, coveH / 2 + 0.004, -coveZ, coveMat);
  addBox(frame, coveT, coveH, innerD, -coveX, coveH / 2 + 0.004, 0, coveMat);
  addBox(frame, coveT, coveH, innerD, coveX, coveH / 2 + 0.004, 0, coveMat);

  // Clean overhead T-grid perimeter channels & structural cross-runners
  const gridY = H - 0.035;
  addBox(frame, widthM, 0.04, 0.04, 0, gridY, -halfD + 0.02, tGridMat);
  addBox(frame, widthM, 0.04, 0.04, 0, gridY, halfD - 0.02, tGridMat);
  addBox(frame, 0.04, 0.04, depthM, -halfW + 0.02, gridY, 0, tGridMat);
  addBox(frame, 0.04, 0.04, depthM, halfW - 0.02, gridY, 0, tGridMat);

  const gridCols = Math.max(2, Math.min(10, Math.round(widthM / 2.4)));
  const gridRows = Math.max(2, Math.min(8, Math.round(depthM / 2.4)));
  for (let c = 1; c < gridCols; c++) {
    const gx = -halfW + (c / gridCols) * widthM;
    addBox(frame, 0.028, 0.032, innerD, gx, gridY, 0, tGridMat);
  }
  for (let r = 1; r < gridRows; r++) {
    const gz = -halfD + (r / gridRows) * depthM;
    addBox(frame, innerW, 0.032, 0.028, 0, gridY, gz, tGridMat);
  }

  // Insulated galvanized overhead HVAC supply duct trunk + recessed air diffusers
  const ductW = Math.min(0.42, widthM * 0.18);
  const ductH = Math.min(0.22, H * 0.10);
  const ductY = H - ductH / 2 - 0.055;
  const runAlongX = widthM >= depthM;
  if (runAlongX) {
    addBox(frame, innerW - 0.2, ductH, ductW, 0, ductY, 0, hvacMat);
    const diffCount = Math.max(1, Math.min(6, Math.round(widthM / 3.8)));
    for (let i = 0; i < diffCount; i++) {
      const dx = ((i + 0.5) / diffCount - 0.5) * (innerW - 0.6);
      addBox(frame, 0.34, 0.025, ductW * 0.82, dx, ductY - ductH / 2 - 0.012, 0, diffuserMat);
    }
  } else {
    addBox(frame, ductW, ductH, innerD - 0.2, 0, ductY, 0, hvacMat);
    const diffCount = Math.max(1, Math.min(6, Math.round(depthM / 3.8)));
    for (let i = 0; i < diffCount; i++) {
      const dz = ((i + 0.5) / diffCount - 0.5) * (innerD - 0.6);
      addBox(frame, ductW * 0.82, 0.025, 0.34, 0, ductY - ductH / 2 - 0.012, dz, diffuserMat);
    }
  }

  // Slim commercial full-spectrum suspended ceiling LED panels (flanking the central HVAC trunk)
  const panelCols = Math.max(1, Math.min(5, Math.round(widthM / 3.5)));
  const panelRows = Math.max(1, Math.min(4, Math.round(depthM / 3.2)));
  const panelW = Math.min(1.2, (innerW / panelCols) * 0.52);
  const panelD = Math.min(0.55, (innerD / panelRows) * 0.36);
  const panelY = H - 0.085;
  for (let r = 0; r < panelRows; r++) {
    for (let c = 0; c < panelCols; c++) {
      const px = ((c + 0.5) / panelCols - 0.5) * (innerW - 0.35);
      let pz = ((r + 0.5) / panelRows - 0.5) * (innerD - 0.35);
      // Offset cleanly away from central duct centerline
      if (runAlongX && Math.abs(pz) < ductW * 0.65 && depthM >= 2.2) {
        pz += (r % 2 === 0 ? -1 : 1) * (ductW * 0.65 + panelD * 0.55);
      }
      addBox(frame, panelW, 0.028, panelD, px, panelY, pz, ledFrameMat);
      addBox(frame, panelW - 0.05, 0.010, panelD - 0.05, px, panelY - 0.016, pz, ledGlowMat, {
        castShadow: false,
        receiveShadow: false,
      });
    }
  }

  // --- 2. Four Hygienic Double-Face FRP Walls -------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H, -halfD, wallT, exteriorMat, frpMat, 0.6, 0.75);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, H, halfW, wallT, exteriorMat, frpMat, 0.6, 0.75);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H, -halfW, wallT, exteriorMat, frpMat, 0.6, 0.75);

  // South (+Z) wall with commercial insulated steel access door + vision glass + climate controller
  const doorW = Math.min(0.95, widthM * 0.35);
  const doorH = Math.min(2.05, H - 0.16);
  const doorX = Math.min(halfW - doorW / 2 - 0.25, Math.max(0, widthM * 0.15));
  const leftEdge = -halfW;
  const doorL = doorX - doorW / 2;
  const doorR = doorX + doorW / 2;

  if (doorL - leftEdge > 0.1 && halfW - doorR > 0.1 && doorH > 0.8) {
    addDoubleFaceWallPanel(wallSouth, 'south', (leftEdge + doorL) / 2, doorL - leftEdge, 0, H, halfD, wallT, exteriorMat, frpMat, 0.6, 0.75);
    addDoubleFaceWallPanel(wallSouth, 'south', (doorR + halfW) / 2, halfW - doorR, 0, H, halfD, wallT, exteriorMat, frpMat, 0.6, 0.75);
    addDoubleFaceWallPanel(wallSouth, 'south', doorX, doorW, doorH, H, halfD, wallT, exteriorMat, frpMat, 0.6, 0.75);
    // Cove base on south wall segments flanking the door
    addBox(frame, doorL - leftEdge - wallT, coveH, coveT, (leftEdge + wallT + doorL) / 2, coveH / 2 + 0.004, coveZ, coveMat);
    addBox(frame, halfW - wallT - doorR, coveH, coveT, (doorR + halfW - wallT) / 2, coveH / 2 + 0.004, coveZ, coveMat);

    // Steel commercial access door leaf + vision glass window + lever handle
    const dz = halfD - wallT / 2;
    addBox(wallSouth, doorW + 0.06, 0.045, wallT + 0.015, doorX, doorH + 0.02, dz, tGridMat);
    addBox(wallSouth, 0.045, doorH, wallT + 0.015, doorL - 0.02, doorH / 2, dz, tGridMat);
    addBox(wallSouth, 0.045, doorH, wallT + 0.015, doorR + 0.02, doorH / 2, dz, tGridMat);
    // Lower solid steel door slab + upper frame around vision glass
    const winW = doorW * 0.34;
    const winH = Math.min(0.55, doorH * 0.28);
    const winY = Math.min(doorH - winH / 2 - 0.18, 1.48);
    const winBot = winY - winH / 2;
    addBox(wallSouth, doorW - 0.04, winBot, wallT * 0.75, doorX, winBot / 2, dz, doorMat);
    addBox(wallSouth, doorW - 0.04, doorH - (winY + winH / 2), wallT * 0.75, doorX, (doorH + winY + winH / 2) / 2, dz, doorMat);
    const sideStile = (doorW - 0.04 - winW) / 2;
    addBox(wallSouth, sideStile, winH, wallT * 0.75, doorX - (winW + sideStile) / 2, winY, dz, doorMat);
    addBox(wallSouth, sideStile, winH, wallT * 0.75, doorX + (winW + sideStile) / 2, winY, dz, doorMat);
    addPlane(wallSouth, winW, winH, doorX, winY, dz, glassMat);
    // Stainless commercial door lever handle
    addBox(wallSouth, 0.11, 0.024, wallT + 0.06, doorL + 0.10, 0.98, dz, hvacMat);

    // Wall-mounted climate controller right inside/beside doorway on North/West wall (in `wallNorth` so always seen inside)
    const ctrlX = Math.max(-halfW + 0.35, -halfW * 0.55);
    const ctrlY = Math.min(H * 0.58, 1.42);
    const ctrlZ = -halfD + wallT + 0.018;
    addBox(wallNorth, 0.24, 0.17, 0.032, ctrlX, ctrlY, ctrlZ, ctrlHousingMat);
    addPlane(wallNorth, 0.20, 0.125, ctrlX, ctrlY + 0.01, ctrlZ + 0.017, lcdMat, {
      castShadow: false,
      receiveShadow: false,
    });
  } else {
    addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, H, halfD, wallT, exteriorMat, frpMat, 0.6, 0.75);
    addBox(frame, innerW, coveH, coveT, 0, coveH / 2 + 0.004, coveZ, coveMat);
  }

  // --- 3. Hygienic Ceiling Deck (`roof`) ------------------------------------
  addPlane(roof, widthM, depthM, 0, H, 0, exteriorMat, { rotX: -Math.PI / 2 });
  addPlane(roof, innerW, innerD, 0, H - 0.025, 0, frpMat, { rotX: Math.PI / 2, tilesPerMeter: 0.6 });

  return root;
}
