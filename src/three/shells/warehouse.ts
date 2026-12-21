/**
 * Architectural PBR Commercial Vertical-Farm Warehouse Shell.
 *
 * Features:
 * - Insulated dark-slate ribbed architectural steel exterior cladding (Poly Haven
 *   `roof` PBR normal/roughness) + crisp hygienic satin-white insulated FRP interior
 *   liner (flush at ±halfW / ±halfD, zero floor slab).
 * - Structurally authentic orientation (`alongX = widthM > depthM`): open-web steel
 *   bar-joist roof trusses span the SHORTER building width every ~4 m along the hall,
 *   supported by authentic steel H-columns (flanges + web + bolted base plates).
 * - Longitudinal gleaming galvanized spiral HVAC duct trunk(s) running down the hall
 *   with standing-seam coupling rings, lateral air-supply stubs, and hanger rods.
 * - Slim suspended commercial linear high-bay LED fixtures (crisp HDR bloom lenses
 *   reflecting off the sealed epoxy concrete floor below).
 * - Sectional insulated overhead roll-up dock door with eye-level glazed vision-lite
 *   row and safety-yellow steel bollards at the far end of the central corridor.
 * - Sanitary concrete perimeter curb with brushed-stainless protective cap strip
 *   (ZERO fake floor slab or center obstructions).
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

export function makeArchWarehouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 4.0, 2.4);
  const asm = createShellAssembly('arch:warehouse', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const roofTex = getPbrTextureSet('roof', 1, 1);

  const alongX = widthM > depthM;
  const runM = alongX ? widthM : depthM;
  const spanM = alongX ? depthM : widthM;
  const halfRun = runM / 2;
  const halfSpan = spanM / 2;

  const wallT = 0.06 * (0.7 + 0.3 * scale);
  const curbH = 0.12 * (0.7 + 0.3 * scale);
  const curbT = 0.035;
  const innerW = Math.max(0.3, widthM - wallT * 2);
  const innerD = Math.max(0.3, depthM - wallT * 2);
  const innerRun = alongX ? innerW : innerD;
  const innerSpan = alongX ? innerD : innerW;

  // Canonical (s = across truss span, y = height, r = along hall run) → world (x, y, z)
  const pt = (s: number, y: number, r: number): THREE.Vector3 =>
    alongX ? new THREE.Vector3(r, y, s) : new THREE.Vector3(s, y, r);

  const boxSR = (
    parent: THREE.Object3D,
    wS: number,
    hY: number,
    dR: number,
    s: number,
    y: number,
    r: number,
    mat: THREE.Material,
  ) => {
    if (alongX) {
      addBox(parent, dR, hY, wS, r, y, s, mat);
    } else {
      addBox(parent, wS, hY, dR, s, y, r, mat);
    }
  };

  const runCyl = (
    parent: THREE.Object3D,
    rad: number,
    len: number,
    segs: number,
    s: number,
    y: number,
    r: number,
    mat: THREE.Material,
  ) => {
    if (alongX) {
      addCylinder(parent, rad, rad, len, segs, r, y, s, mat, { rotZ: Math.PI / 2 });
    } else {
      addCylinder(parent, rad, rad, len, segs, s, y, r, mat, { rotX: Math.PI / 2 });
    }
  };

  // --- Calibrated PBR Materials ---------------------------------------------
  const extPanelMat = new THREE.MeshStandardMaterial({
    color: '#343d48',
    normalMap: roofTex.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: roofTex.roughnessMap,
    roughness: 0.48,
    metalness: 0.48,
    envMapIntensity: 0.92,
  });
  const intPanelMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#eef3f8' : '#e4eaf0',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.004,
    roughness: 0.68,
    metalness: 0.05,
    envMapIntensity: 0.52,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#2b3440',
    roughness: 0.34,
    metalness: 0.84,
    envMapIntensity: 1.15,
  });
  const spiralDuctMat = new THREE.MeshStandardMaterial({
    color: '#d0d9e2',
    roughness: 0.26,
    metalness: 0.86,
    envMapIntensity: 1.25,
  });
  const ductRingMat = new THREE.MeshStandardMaterial({
    color: '#9aa5b2',
    roughness: 0.28,
    metalness: 0.88,
    envMapIntensity: 1.15,
  });
  const highBayMat = new THREE.MeshStandardMaterial({
    color: '#1e242c',
    roughness: 0.30,
    metalness: 0.82,
    envMapIntensity: 0.95,
  });
  const highBayGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.12, 1.14, 1.20),
    toneMapped: false,
  });
  const dockDoorMat = new THREE.MeshStandardMaterial({
    color: '#d4dbe2',
    roughness: 0.40,
    metalness: 0.40,
    envMapIntensity: 0.78,
  });
  const dockSeamMat = new THREE.MeshStandardMaterial({
    color: '#737d8a',
    roughness: 0.54,
    metalness: 0.48,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: '#cde7f7',
    transparent: true,
    opacity: 0.30,
    roughness: 0.08,
    metalness: 0.16,
    envMapIntensity: 1.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const bollardMat = new THREE.MeshStandardMaterial({
    color: '#eab014',
    roughness: 0.36,
    metalness: 0.48,
    envMapIntensity: 0.85,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: '#6d7580',
    roughness: 0.78,
    metalness: 0.06,
  });

  // --- 1. Structural Steel H-Columns + Open-Web Steel Roof Trusses (`frame`) -
  const trussDepth = Math.min(0.46, H * 0.125);
  const topChordY = H - 0.05;
  const botChordY = topChordY - trussDepth;
  const bayCount = Math.max(2, Math.min(10, Math.round(runM / 4.0)));
  const colW = 0.14 * (0.65 + 0.35 * scale);
  const flangeT = 0.018;

  // Authentic structural steel H-column (2 flanges + central web + bolted base plate)
  const addHColumn = (s: number, r: number) => {
    const h = H - 0.04;
    boxSR(frame, colW, h, flangeT, s, h / 2, r - colW / 2 + flangeT / 2, steelMat);
    boxSR(frame, colW, h, flangeT, s, h / 2, r + colW / 2 - flangeT / 2, steelMat);
    boxSR(frame, flangeT, h, colW - flangeT * 2, s, h / 2, r, steelMat);
    boxSR(frame, colW + 0.04, 0.02, colW + 0.04, s, 0.01, r, steelMat);
  };

  for (let i = 0; i <= bayCount; i++) {
    const rRaw = -halfRun + (i / bayCount) * runM;
    const r = i === 0 ? rRaw + wallT + colW / 2 : i === bayCount ? rRaw - wallT - colW / 2 : rRaw;
    addHColumn(-halfSpan + wallT + colW / 2, r);
    addHColumn(halfSpan - wallT - colW / 2, r);

    // Open-web steel roof truss spanning the building width (`span`) between H-columns
    const span = Math.max(0.2, innerSpan - colW);
    boxSR(frame, span, 0.048, 0.058, 0, topChordY, r, steelMat);
    boxSR(frame, span, 0.044, 0.052, 0, botChordY, r, steelMat);

    // Crisp diagonal web lacing members across the truss
    const webSegs = Math.max(4, Math.min(18, Math.round(span / 1.35)));
    const segW = span / webSegs;
    const startS = -span / 2;
    for (let seg = 0; seg < webSegs; seg++) {
      const s0 = startS + seg * segW;
      const s1 = s0 + segW;
      const yA = seg % 2 === 0 ? botChordY : topChordY;
      const yB = seg % 2 === 0 ? topChordY : botChordY;
      addStrut(frame, pt(s0, yA, r), pt(s1, yB, r), 0.014, steelMat, 6);
    }
  }

  // Longitudinal perimeter steel eave beams, ceiling purlins, and overhead stainless fertigation header pipe
  boxSR(frame, 0.065, 0.095, innerRun, -halfSpan + wallT + colW / 2, topChordY - 0.02, 0, steelMat);
  boxSR(frame, 0.065, 0.095, innerRun, halfSpan - wallT - colW / 2, topChordY - 0.02, 0, steelMat);
  if (innerSpan >= 6.0) {
    for (const frac of [-0.28, 0, 0.28]) {
      boxSR(frame, 0.036, 0.042, innerRun, frac * innerSpan, topChordY - 0.01, 0, steelMat);
    }
    // Overhead stainless fertigation main header + supply drop manifolds feeding rack rows
    const headerY = botChordY - 0.06;
    for (const side of [-1, 1]) {
      const hs = side * (halfSpan - wallT - colW - 0.16);
      runCyl(frame, 0.032, innerRun - 0.4, 10, hs, headerY, 0, spiralDuctMat);
    }
  }

  // --- 2. Overhead Gleaming Galvanized Spiral HVAC Duct Trunk(s) (`frame`) --
  const ductR = Math.min(0.22, H * 0.058, innerSpan * 0.14);
  const ductY = botChordY - ductR - 0.05;
  const ductLen = Math.max(0.12, innerRun - Math.min(0.36, innerRun * 0.24));
  const ringSpan = Math.max(0.08, innerRun - Math.min(0.8, innerRun * 0.35));
  const trunkCount = spanM >= 14 ? 2 : 1;
  for (let t = 0; t < trunkCount; t++) {
    const ts = trunkCount === 1 ? 0 : (t === 0 ? -spanM * 0.22 : spanM * 0.22);
    runCyl(frame, ductR, ductLen, 16, ts, ductY, 0, spiralDuctMat);
    // Standing-seam coupling rings, subtle air-supply diffuser collars & vertical hanger rods
    const ringCount = Math.max(2, Math.min(16, Math.round(runM / 2.6)));
    for (let r = 0; r < ringCount; r++) {
      const rr = ((r + 0.5) / ringCount - 0.5) * ringSpan;
      runCyl(frame, ductR + 0.012, 0.036, 16, ts, ductY, rr, ductRingMat);
      if (alongX) {
        addCylinder(frame, 0.006, 0.006, topChordY - ductY, 6, rr, (topChordY + ductY) / 2, ts, ductRingMat);
      } else {
        addCylinder(frame, 0.006, 0.006, topChordY - ductY, 6, ts, (topChordY + ductY) / 2, rr, ductRingMat);
      }
      // Alternating downward galvanized supply air diffuser boots along trunk
      if (r % 2 === 0 && ductR >= 0.12) {
        const bootR = ductR * 0.45;
        if (alongX) {
          addCylinder(frame, bootR, bootR * 1.15, 0.09, 10, rr, ductY - ductR - 0.02, ts, ductRingMat);
        } else {
          addCylinder(frame, bootR, bootR * 1.15, 0.09, 10, ts, ductY - ductR - 0.02, rr, ductRingMat);
        }
      }
    }
  }

  // --- 3. Commercial Linear High-Bay LED Fixtures (`frame`) -----------------
  const fixAlongRun = Math.max(1, Math.min(8, Math.round(runM / 4.4)));
  const fixAcrossSpan = Math.max(1, Math.min(5, Math.round(spanM / 4.8)));
  const fixY = botChordY - 0.14;
  const fixLen = Math.min(1.55, (innerRun / fixAlongRun) * 0.38);
  const fixW = Math.min(0.24, (innerSpan / fixAcrossSpan) * 0.28);
  const fixH = 0.050;
  const fixSpreadRun = Math.max(0, innerRun - Math.min(1.2, innerRun * 0.35) - fixLen);
  const fixSpreadSpan = Math.max(0, innerSpan - Math.min(1.4, innerSpan * 0.35) - fixW);

  for (let ri = 0; ri < fixAlongRun; ri++) {
    for (let si = 0; si < fixAcrossSpan; si++) {
      const fr = fixAlongRun === 1 ? 0 : ((ri + 0.5) / fixAlongRun - 0.5) * fixSpreadRun;
      const fs = fixAcrossSpan === 1 ? 0 : ((si + 0.5) / fixAcrossSpan - 0.5) * fixSpreadSpan;
      boxSR(frame, fixW, fixH, fixLen, fs, fixY, fr, highBayMat);
      if (alongX) {
        addBox(frame, Math.max(0.04, fixLen - 0.06), 0.014, Math.max(0.03, fixW - 0.04), fr, fixY - fixH / 2 - 0.005, fs, highBayGlowMat, {
          castShadow: false,
          receiveShadow: false,
        });
      } else {
        addBox(frame, Math.max(0.03, fixW - 0.04), 0.014, Math.max(0.04, fixLen - 0.06), fs, fixY - fixH / 2 - 0.005, fr, highBayGlowMat, {
          castShadow: false,
          receiveShadow: false,
        });
      }
      // Twin slender suspension rods up to the truss bottom chord
      for (const side of [-1, 1]) {
        const anchorR = fr + side * (fixLen * 0.38);
        if (alongX) {
          addCylinder(frame, 0.005, 0.005, botChordY - fixY, 6, anchorR, (botChordY + fixY) / 2, fs, ductRingMat);
        } else {
          addCylinder(frame, 0.005, 0.005, botChordY - fixY, 6, fs, (botChordY + fixY) / 2, anchorR, ductRingMat);
        }
      }
    }
  }

  // --- 4. Four Insulated Architectural Steel Walls + Dock Door --------------
  const dockW = Math.min(3.2, spanM * 0.34);
  const dockH = Math.min(3.0, H - 0.65);
  const sideSpan = (spanM - dockW) / 2;
  const hasDockDoor = sideSpan > 0.3 && dockH > 1.2;

  const addExteriorRibs = (parent: THREE.Object3D, axis: 'x' | 'z', length: number, coord: number) => {
    const trimStep = 3.2;
    for (let pos = -length / 2 + trimStep; pos < length / 2 - 0.4; pos += trimStep) {
      if (axis === 'x') {
        addBox(parent, 0.03, H, 0.018, pos, H / 2, coord, steelMat);
      } else {
        addBox(parent, 0.018, H, 0.03, coord, H / 2, pos, steelMat);
      }
    }
  };

  const addSanitaryCurb = (w: number, d: number, x: number, z: number) => {
    addBox(frame, w, curbH, d, x, curbH / 2 + 0.004, z, curbMat);
    addBox(frame, w, 0.016, d + 0.004, x, curbH + 0.012, z, ductRingMat);
  };

  if (alongX) {
    // Long walls: North & South; End walls: West (solid) & East (sectional roll-up dock door facing interior camera!)
    addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H, -halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H, -halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addExteriorRibs(wallNorth, 'x', widthM, -halfD - 0.006);
    addExteriorRibs(wallSouth, 'x', widthM, halfD + 0.006);
    addExteriorRibs(wallWest, 'z', depthM, -halfW - 0.006);

    addSanitaryCurb(innerW, curbT, 0, -halfD + wallT + curbT / 2);
    addSanitaryCurb(innerW, curbT, 0, halfD - wallT - curbT / 2);
    addSanitaryCurb(curbT, innerD, -halfW + wallT + curbT / 2, 0);

    if (hasDockDoor) {
      addDoubleFaceWallPanel(wallEast, 'east', -halfD + sideSpan / 2, sideSpan, 0, H, halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addDoubleFaceWallPanel(wallEast, 'east', halfD - sideSpan / 2, sideSpan, 0, H, halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addDoubleFaceWallPanel(wallEast, 'east', 0, dockW, dockH, H, halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);

      addSanitaryCurb(curbT, sideSpan - wallT, halfW - wallT - curbT / 2, -halfD + wallT + (sideSpan - wallT) / 2);
      addSanitaryCurb(curbT, sideSpan - wallT, halfW - wallT - curbT / 2, halfD - wallT - (sideSpan - wallT) / 2);

      // Sectional overhead roll-up dock door on East (+X) wall
      const dx = halfW - wallT * 0.5;
      addBox(wallEast, wallT + 0.02, 0.07, dockW + 0.14, dx, dockH + 0.035, 0, steelMat);
      addBox(wallEast, wallT + 0.02, dockH, 0.07, dx, dockH / 2, -dockW / 2 - 0.035, steelMat);
      addBox(wallEast, wallT + 0.02, dockH, 0.07, dx, dockH / 2, dockW / 2 + 0.035, steelMat);

      const panels = 5;
      const panelH = dockH / panels;
      for (let p = 0; p < panels; p++) {
        const py = (p + 0.5) * panelH;
        addBox(wallEast, wallT * 0.65, panelH - 0.012, dockW - 0.02, dx, py, 0, dockDoorMat);
        if (p > 0) {
          addBox(wallEast, wallT * 0.72, 0.012, dockW - 0.02, dx, p * panelH, 0, dockSeamMat);
        }
        if (p === 2) {
          const lites = Math.max(2, Math.min(4, Math.round(dockW / 0.75)));
          const liteW = (dockW / lites) * 0.58;
          const liteH = panelH * 0.52;
          for (let l = 0; l < lites; l++) {
            const lz = ((l + 0.5) / lites - 0.5) * (dockW - 0.18);
            addPlane(wallEast, liteW, liteH, dx + wallT * 0.36, py, lz, glassMat, { rotY: Math.PI / 2 });
            addPlane(wallEast, liteW, liteH, dx - wallT * 0.36, py, lz, glassMat, { rotY: -Math.PI / 2 });
          }
        }
      }

      // Twin safety-yellow powder-coated steel bollards framing the dock door jambs
      const bolH = 0.85 * (0.7 + 0.3 * scale);
      const bolR = 0.048 * (0.7 + 0.3 * scale);
      const bolX = halfW - wallT - bolR - 0.02;
      for (const side of [-1, 1]) {
        const bz = side * (dockW / 2 + 0.14);
        addCylinder(frame, bolR, bolR, bolH, 10, bolX, bolH / 2, bz, bollardMat);
        addCylinder(frame, bolR + 0.005, bolR + 0.005, 0.06, 10, bolX, bolH - 0.12, bz, steelMat);
      }
    } else {
      addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, H, halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addSanitaryCurb(curbT, innerD, halfW - wallT - curbT / 2, 0);
    }
  } else {
    // Z-oriented layout for square / portrait footprints
    addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H, -halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, H, halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H, -halfW, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
    addExteriorRibs(wallNorth, 'x', widthM, -halfD - 0.006);
    addExteriorRibs(wallEast, 'z', depthM, halfW + 0.006);
    addExteriorRibs(wallWest, 'z', depthM, -halfW - 0.006);

    addSanitaryCurb(innerW, curbT, 0, -halfD + wallT + curbT / 2);
    addSanitaryCurb(curbT, innerD, -halfW + wallT + curbT / 2, 0);
    addSanitaryCurb(curbT, innerD, halfW - wallT - curbT / 2, 0);

    if (hasDockDoor) {
      addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideSpan / 2, sideSpan, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideSpan / 2, sideSpan, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addDoubleFaceWallPanel(wallSouth, 'south', 0, dockW, dockH, H, halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);

      addSanitaryCurb(sideSpan - wallT, curbT, -halfW + wallT + (sideSpan - wallT) / 2, halfD - wallT - curbT / 2);
      addSanitaryCurb(sideSpan - wallT, curbT, halfW - wallT - (sideSpan - wallT) / 2, halfD - wallT - curbT / 2);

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

      const bolH = 0.85 * (0.7 + 0.3 * scale);
      const bolR = 0.048 * (0.7 + 0.3 * scale);
      const bolZ = halfD - wallT - bolR - 0.02;
      for (const side of [-1, 1]) {
        const bx = side * (dockW / 2 + 0.14);
        addCylinder(frame, bolR, bolR, bolH, 10, bx, bolH / 2, bolZ, bollardMat);
        addCylinder(frame, bolR + 0.005, bolR + 0.005, 0.06, 10, bx, bolH - 0.12, bolZ, steelMat);
      }
    } else {
      addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, H, halfD, wallT, extPanelMat, intPanelMat, 0.55, 0.6);
      addSanitaryCurb(innerW, curbT, 0, halfD - wallT - curbT / 2);
    }
  }

  // --- 5. Insulated Metal Roof Deck (`roof`) --------------------------------
  addPlane(roof, widthM, depthM, 0, H, 0, extPanelMat, { rotX: -Math.PI / 2, tilesPerMeter: 0.45 });
  addPlane(roof, innerW, innerD, 0, H - 0.02, 0, intPanelMat, { rotX: Math.PI / 2, tilesPerMeter: 0.5 });

  mergeShellAssembly(asm);
  return root;
}
