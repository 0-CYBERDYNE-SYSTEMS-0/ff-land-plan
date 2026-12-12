/**
 * Architectural PBR Commercial Vertical-Farm Warehouse Shell.
 *
 * Features:
 * - Insulated dark-slate architectural metal exterior cladding + clean satin-white
 *   insulated liner interior (flush at ±halfW / ±halfD, zero floor slab).
 * - Structural steel H-columns (flanges + web) at ~4 m bay intervals.
 * - Crisp thin open-web steel roof trusses spanning X with diagonal web lacing.
 * - Overhead galvanized spiral HVAC duct trunk with standing-seam coupling rings.
 * - Slim suspended commercial linear high-bay LED fixtures (HDR bloom, ZERO
 *   floating translucent glass cubes!).
 * - Sectional insulated overhead roll-up dock door on south (+Z) with glazed
 *   vision-lite row and safety-yellow steel bollards tucked tight at the jambs.
 * - ZERO fake floor tape or oil blobs.
 */
import * as THREE from 'three';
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

export function makeArchWarehouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 4.0, 2.4);
  const asm = createShellAssembly('arch:warehouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();

  const wallT = 0.06 * (0.7 + 0.3 * scale);
  const curbH = 0.12 * (0.7 + 0.3 * scale);
  const curbT = 0.035;

  // --- Calibrated PBR Materials ---------------------------------------------
  const extPanelMat = new THREE.MeshStandardMaterial({
    color: '#343c47',
    roughness: 0.50,
    metalness: 0.44,
    envMapIntensity: 0.85,
  });
  const intPanelMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#e6ecf2' : '#dde3ea',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.003,
    roughness: 0.54,
    metalness: 0.10,
    envMapIntensity: 0.65,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#2c3440',
    roughness: 0.38,
    metalness: 0.80,
    envMapIntensity: 1.05,
  });
  const spiralDuctMat = new THREE.MeshStandardMaterial({
    color: '#c4cdd6',
    roughness: 0.44,
    metalness: 0.68,
    envMapIntensity: 0.58,
  });
  const ductRingMat = new THREE.MeshStandardMaterial({
    color: '#8f9aa6',
    roughness: 0.34,
    metalness: 0.82,
  });
  const highBayMat = new THREE.MeshStandardMaterial({
    color: '#20252d',
    roughness: 0.34,
    metalness: 0.78,
  });
  const highBayGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.04, 1.05, 1.08),
    toneMapped: false,
  });
  const dockDoorMat = new THREE.MeshStandardMaterial({
    color: '#cfd6de',
    roughness: 0.44,
    metalness: 0.36,
  });
  const dockSeamMat = new THREE.MeshStandardMaterial({
    color: '#737d8a',
    roughness: 0.56,
    metalness: 0.45,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#cce5f5',
    transparent: true,
    opacity: 0.32,
    roughness: 0.10,
    metalness: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bollardMat = new THREE.MeshStandardMaterial({
    color: '#e5a910',
    roughness: 0.40,
    metalness: 0.50,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#6b727d',
    roughness: 0.82,
    metalness: 0.05,
  });

  // --- 1. Structural Steel H-Columns + Open-Web Roof Trusses (`frame`) ------
  const trussDepth = Math.min(0.42, H * 0.12);
  const topChordY = H - 0.05;
  const botChordY = topChordY - trussDepth;
  const bayCount = Math.max(2, Math.min(9, Math.round(depthM / 4.0)));
  const colW = 0.14 * (0.65 + 0.35 * scale);
  const flangeT = 0.018;
  const innerW = Math.max(0.3, widthM - wallT * 2);
  const innerD = Math.max(0.3, depthM - wallT * 2);

  // Helper: authentic structural steel H-column (2 flanges + central web + base plate)
  const addHColumn = (x: number, z: number) => {
    const h = H - 0.04;
    addBox(frame, colW, h, flangeT, x, h / 2, z - colW / 2 + flangeT / 2, steelMat);
    addBox(frame, colW, h, flangeT, x, h / 2, z + colW / 2 - flangeT / 2, steelMat);
    addBox(frame, flangeT, h, colW - flangeT * 2, x, h / 2, z, steelMat);
    addBox(frame, colW + 0.04, 0.02, colW + 0.04, x, 0.01, z, steelMat);
  };

  for (let i = 0; i <= bayCount; i++) {
    const zRaw = -halfD + (i / bayCount) * depthM;
    const z = i === 0 ? zRaw + wallT + colW / 2 : i === bayCount ? zRaw - wallT - colW / 2 : zRaw;
    addHColumn(-halfW + wallT + colW / 2, z);
    addHColumn(halfW - wallT - colW / 2, z);

    // Open-web steel roof truss spanning X between east & west H-columns
    const span = innerW - colW;
    addBox(frame, span, 0.045, 0.055, 0, topChordY, z, steelMat);
    addBox(frame, span, 0.042, 0.050, 0, botChordY, z, steelMat);

    // Crisp diagonal web lacing members across the truss
    const webSegs = Math.max(4, Math.min(18, Math.round(span / 1.4)));
    const segW = span / webSegs;
    const startX = -span / 2;
    for (let s = 0; s < webSegs; s++) {
      const x0 = startX + s * segW;
      const x1 = x0 + segW;
      const yA = s % 2 === 0 ? botChordY : topChordY;
      const yB = s % 2 === 0 ? topChordY : botChordY;
      addStrut(frame, new THREE.Vector3(x0, yA, z), new THREE.Vector3(x1, yB, z), 0.013, steelMat, 6);
    }
  }

  // Longitudinal perimeter steel eave beams connecting H-columns
  addBox(frame, 0.06, 0.09, innerD, -halfW + wallT + colW / 2, topChordY - 0.02, 0, steelMat);
  addBox(frame, 0.06, 0.09, innerD, halfW - wallT - colW / 2, topChordY - 0.02, 0, steelMat);

  // Perimeter sanitary concrete curb skirting along inner wall edges (ZERO floor slab!)
  addBox(frame, innerW, curbH, curbT, 0, curbH / 2 + 0.004, -halfD + wallT + curbT / 2, curbMat);
  addBox(frame, curbT, curbH, innerD, -halfW + wallT + curbT / 2, curbH / 2 + 0.004, 0, curbMat);
  addBox(frame, curbT, curbH, innerD, halfW - wallT - curbT / 2, curbH / 2 + 0.004, 0, curbMat);

  // --- 2. Overhead Galvanized Spiral HVAC Duct Trunk(s) (`frame`) -----------
  const ductR = Math.min(0.20, H * 0.055);
  const ductY = botChordY - ductR - 0.05;
  const trunkCount = widthM >= 22 ? 2 : 1;
  for (let t = 0; t < trunkCount; t++) {
    const tx = trunkCount === 1 ? 0 : (t === 0 ? -widthM * 0.24 : widthM * 0.24);
    addCylinder(frame, ductR, ductR, innerD - 0.35, 14, tx, ductY, 0, spiralDuctMat, { rotX: Math.PI / 2 });
    // Standing-seam coupling rings & vertical hanger rods to ceiling truss
    const ringCount = Math.max(3, Math.min(14, Math.round(depthM / 2.6)));
    for (let r = 0; r < ringCount; r++) {
      const rz = ((r + 0.5) / ringCount - 0.5) * (innerD - 0.8);
      addCylinder(frame, ductR + 0.010, ductR + 0.010, 0.032, 14, tx, ductY, rz, ductRingMat, { rotX: Math.PI / 2 });
      addCylinder(frame, 0.006, 0.006, topChordY - ductY, 6, tx, (topChordY + ductY) / 2, rz, ductRingMat);
    }
  }

  // --- 3. Slim Suspended Commercial Linear High-Bay LED Fixtures (`frame`) --
  // Crisp thin architectural linear bars with HDR bloom lens — ZERO floating glass cubes!
  const fixCols = Math.max(2, Math.min(6, Math.round(widthM / 5.5)));
  const fixRows = Math.max(2, Math.min(5, Math.round(depthM / 4.2)));
  const fixY = botChordY - 0.14;
  const fixLen = Math.min(1.45, (innerW / fixCols) * 0.36);
  const fixW = 0.22;
  const fixH = 0.048;

  for (let r = 0; r < fixRows; r++) {
    for (let c = 0; c < fixCols; c++) {
      const fx = ((c + 0.5) / fixCols - 0.5) * (innerW - 1.2);
      const fz = ((r + 0.5) / fixRows - 0.5) * (innerD - 1.2);
      addBox(frame, fixLen, fixH, fixW, fx, fixY, fz, highBayMat);
      addBox(frame, fixLen - 0.06, 0.012, fixW - 0.04, fx, fixY - fixH / 2 - 0.004, fz, highBayGlowMat, {
        castShadow: false,
        receiveShadow: false,
      });
      // Twin slender suspension rods up to the truss bottom chord
      for (const side of [-1, 1]) {
        addCylinder(frame, 0.005, 0.005, botChordY - fixY, 6, fx + side * (fixLen * 0.38), (botChordY + fixY) / 2, fz, ductRingMat);
      }
    }
  }

  // --- 4. Four Insulated Architectural Metal Walls --------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H, -halfD, wallT, extPanelMat, intPanelMat, 0.5, 0.6);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, H, halfW, wallT, extPanelMat, intPanelMat, 0.5, 0.6);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H, -halfW, wallT, extPanelMat, intPanelMat, 0.5, 0.6);

  // Exterior architectural vertical panel trim mullions along North/East/West
  const trimStep = 3.2;
  for (let x = -halfW + trimStep; x < halfW - 0.4; x += trimStep) {
    addBox(wallNorth, 0.03, H, 0.018, x, H / 2, -halfD - 0.006, steelMat);
  }
  for (let z = -halfD + trimStep; z < halfD - 0.4; z += trimStep) {
    addBox(wallEast, 0.018, H, 0.03, halfW + 0.006, H / 2, z, steelMat);
    addBox(wallWest, 0.018, H, 0.03, -halfW - 0.006, H / 2, z, steelMat);
  }

  // South (+Z) wall with Sectional Roll-Up Dock Door + Safety Yellow Bollards
  const dockW = Math.min(3.2, widthM * 0.34);
  const dockH = Math.min(3.0, H - 0.65);
  const leftSpan = (widthM - dockW) / 2;
  if (leftSpan > 0.3 && dockH > 1.2) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + leftSpan / 2, leftSpan, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.5, 0.6);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - leftSpan / 2, leftSpan, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.5, 0.6);
    addDoubleFaceWallPanel(wallSouth, 'south', 0, dockW, dockH, H, halfD, wallT, extPanelMat, intPanelMat, 0.5, 0.6);

    // Curb segments flanking dock door
    addBox(frame, leftSpan - wallT, curbH, curbT, -halfW + wallT + (leftSpan - wallT) / 2, curbH / 2 + 0.004, halfD - wallT - curbT / 2, curbMat);
    addBox(frame, leftSpan - wallT, curbH, curbT, halfW - wallT - (leftSpan - wallT) / 2, curbH / 2 + 0.004, halfD - wallT - curbT / 2, curbMat);

    // Sectional overhead roll-up dock door (articulated horizontal panels + vision-lite row)
    const dz = halfD - wallT * 0.5;
    addBox(wallSouth, dockW + 0.14, 0.07, wallT + 0.02, 0, dockH + 0.035, dz, steelMat);
    addBox(wallSouth, 0.07, dockH, wallT + 0.02, -dockW / 2 - 0.035, dockH / 2, dz, steelMat);
    addBox(wallSouth, 0.07, dockH, wallT + 0.02, dockW / 2 + 0.035, dockH / 2, dz, steelMat);

    const panels = 5;
    const panelH = dockH / panels;
    for (let p = 0; p < panels; p++) {
      const py = (p + 0.5) * panelH;
      addBox(wallSouth, dockW - 0.02, panelH - 0.012, wallT * 0.65, 0, py, dz, dockDoorMat);
      if (p > 0) {
        addBox(wallSouth, dockW - 0.02, 0.012, wallT * 0.72, 0, p * panelH, dz, dockSeamMat);
      }
      // Glazed vision-lite window row on panel 3 (eye level ~1.5-1.8 m)
      if (p === 2) {
        const lites = Math.max(2, Math.min(4, Math.round(dockW / 0.75)));
        const liteW = (dockW / lites) * 0.58;
        const liteH = panelH * 0.52;
        for (let l = 0; l < lites; l++) {
          const lx = ((l + 0.5) / lites - 0.5) * (dockW - 0.18);
          addPlane(wallSouth, liteW, liteH, lx, py, dz + wallT * 0.36, glassMat);
          addPlane(wallSouth, liteW, liteH, lx, py, dz - wallT * 0.36, glassMat, { rotY: Math.PI });
        }
      }
    }

    // Two safety-yellow powder-coated steel bollards tucked right at the dock door jambs
    const bolH = 0.85 * (0.7 + 0.3 * scale);
    const bolR = 0.048 * (0.7 + 0.3 * scale);
    const bolZ = halfD - wallT - bolR - 0.02;
    for (const side of [-1, 1]) {
      const bx = side * (dockW / 2 + 0.14);
      addCylinder(frame, bolR, bolR, bolH, 10, bx, bolH / 2, bolZ, bollardMat);
      addCylinder(frame, bolR + 0.005, bolR + 0.005, 0.06, 10, bx, bolH - 0.12, bolZ, steelMat);
    }
  } else {
    addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.5, 0.6);
    addBox(frame, innerW, curbH, curbT, 0, curbH / 2 + 0.004, halfD - wallT - curbT / 2, curbMat);
  }

  // --- 5. Insulated Metal Roof Deck (`roof`) --------------------------------
  addPlane(roof, widthM, depthM, 0, H, 0, extPanelMat, { rotX: -Math.PI / 2 });
  addPlane(roof, innerW, innerD, 0, H - 0.02, 0, intPanelMat, { rotX: Math.PI / 2, tilesPerMeter: 0.5 });

  return root;
}
