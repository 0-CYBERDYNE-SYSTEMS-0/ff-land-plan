/**
 * Flagship Architectural PBR Grow Tent Shell (AC Infinity CLOUDLAB / Gorilla spec).
 *
 * Proportions & details:
 * - 22 mm powder-coated tubular steel skeleton with 3-way corner T-connectors &
 *   overhead hanging crossbars (always visible in `frame`).
 * - Tensioned double-layer walls flush at ±halfW / ±halfD: matte 1680D black
 *   Oxford canvas exterior with emerald vertical seam piping + corner boots,
 *   and gleaming quilted diamond-embossed reflective silver Mylar interior.
 * - 8 cm thin perimeter waterproof spill-tray rim hugging inner walls (ZERO
 *   solid floor slab covering `ground.ts` or Level 1).
 * - Open zippered D-doorway on front (+Z) with silver zipper tracks, Velcro
 *   light flaps, and a rolled-up cylindrical black canvas door bundle strapped
 *   under the front top rail.
 * - Side vinyl observation window with rolled Velcro cover flap, lower passive
 *   bug-mesh intake vents, and Ø15 cm drawstring canvas duct sleeves.
 * - Overhead activated carbon filter + inline exhaust duct fan on webbing straps,
 *   corrugated silver aluminum flex ducting curving into the ceiling exhaust port,
 *   suspended full-spectrum multi-bar LED fixture(s) with HDR-bloom diode strips,
 *   MeanWell driver & braided steel V-hangers + rope ratchets, and an exterior
 *   Controller 69 digital climate monitor with glowing LCD + probe cord.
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
  addTube,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchTentShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.0, 0.9);
  const asm = createShellAssembly('arch:grow-tent', spec, H, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const fabricTex = getPbrTextureSet('fabric', 4, 4);

  // --- Calibrated PBR Materials ---------------------------------------------
  const steelMat = new THREE.MeshStandardMaterial({
    color: '#363d48',
    roughness: 0.44,
    metalness: 0.68,
    envMapIntensity: 0.72,
  });
  const cornerMat = new THREE.MeshStandardMaterial({
    color: '#252a32',
    roughness: 0.52,
    metalness: 0.36,
  });
  const canvasOuterMat = new THREE.MeshStandardMaterial({
    color: tex.oxfordCanvas.map ? '#ffffff' : '#282c34',
    map: tex.oxfordCanvas.map,
    bumpMap: tex.oxfordCanvas.bumpMap,
    bumpScale: 0.005,
    roughness: 0.90,
    metalness: 0.04,
    envMapIntensity: 0.45,
  });
  const canvasDoubleMat = new THREE.MeshStandardMaterial({
    color: tex.oxfordCanvas.map ? '#ffffff' : '#282c34',
    map: tex.oxfordCanvas.map,
    bumpMap: tex.oxfordCanvas.bumpMap,
    bumpScale: 0.005,
    roughness: 0.90,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const mylarInnerMat = new THREE.MeshStandardMaterial({
    color: tex.mylar.map ? '#dbe4ee' : '#cbd6e2',
    map: tex.mylar.map,
    bumpMap: tex.mylar.bumpMap,
    bumpScale: 0.022,
    roughnessMap: tex.mylar.roughnessMap,
    metalness: 0.68,
    roughness: 0.42,
    envMapIntensity: 0.80,
  });
  const pipingMat = new THREE.MeshStandardMaterial({
    color: '#3b8466',
    roughness: 0.62,
    metalness: 0.12,
  });
  const zipperMat = new THREE.MeshStandardMaterial({
    color: '#9ca3af',
    roughness: 0.30,
    metalness: 0.84,
  });
  const strapMat = new THREE.MeshStandardMaterial({
    color: '#15181d',
    roughness: 0.86,
    metalness: 0.06,
  });
  const vinylMat = new THREE.MeshStandardMaterial({
    color: '#d8eefc',
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.12,
    envMapIntensity: 1.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const meshVentMat = new THREE.MeshStandardMaterial({
    color: tex.bugMesh.map ? '#ffffff' : '#181c22',
    map: tex.bugMesh.map,
    bumpMap: tex.bugMesh.bumpMap,
    bumpScale: 0.004,
    roughness: 0.88,
    metalness: 0.06,
    side: THREE.DoubleSide,
  });
  const carbonCapMat = new THREE.MeshStandardMaterial({
    color: '#6e7682',
    roughness: 0.36,
    metalness: 0.78,
    envMapIntensity: 1.15,
  });
  const prefilterMat = new THREE.MeshStandardMaterial({
    color: '#ebeef2',
    normalMap: fabricTex.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughnessMap: fabricTex.roughnessMap,
    roughness: 0.92,
    metalness: 0.02,
  });
  const fanHousingMat = new THREE.MeshStandardMaterial({
    color: '#1d2128',
    roughness: 0.40,
    metalness: 0.46,
    envMapIntensity: 0.92,
  });
  const ductMat = new THREE.MeshStandardMaterial({
    color: '#cdd6e0',
    roughness: 0.30,
    metalness: 0.82,
    envMapIntensity: 0.95,
  });
  const ledFrameMat = new THREE.MeshStandardMaterial({
    color: '#22262e',
    roughness: 0.42,
    metalness: 0.68,
    envMapIntensity: 0.68,
  });
  const driverMat = new THREE.MeshStandardMaterial({
    color: '#8e97a3',
    roughness: 0.38,
    metalness: 0.72,
    envMapIntensity: 0.78,
  });
  const ledGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.42, 1.34, 1.18),
    toneMapped: false,
  });
  const ledDeepRedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.36, 0.22, 0.18),
    toneMapped: false,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: '#181b20',
    roughness: 0.75,
    metalness: 0.12,
  });
  const lcdMat = new THREE.MeshBasicMaterial({
    color: tex.controllerLcd.map ? new THREE.Color(1.22, 1.24, 1.22) : new THREE.Color(0.20, 0.95, 0.85),
    map: tex.controllerLcd.map,
    toneMapped: false,
  });

  const wallT = 0.016; // 1.6 cm double-layer canvas + Mylar skin thickness
  const poleR = 0.011 * (0.75 + 0.25 * scale); // 22 mm tubular steel poles
  const poleInset = wallT + poleR + 0.004;
  const px = Math.max(0.12, halfW - poleInset);
  const pz = Math.max(0.12, halfD - poleInset);
  const topRailY = H - poleR - 0.012;
  const botRailY = poleR + 0.008;

  // --- 1. Structural Steel Frame (`frame` — ALWAYS visible) -----------------
  const corners: ReadonlyArray<readonly [number, number]> = [
    [-px, -pz],
    [px, -pz],
    [-px, pz],
    [px, pz],
  ];
  const connSz = poleR * 3.8;
  for (const [cx, cz] of corners) {
    addCylinder(frame, poleR, poleR, H - 0.016, 10, cx, H / 2, cz, steelMat);
    // Molded 3-way T-connectors at bottom & top corners
    addBox(frame, connSz, connSz, connSz, cx, botRailY, cz, cornerMat);
    addBox(frame, connSz, connSz, connSz, cx, topRailY, cz, cornerMat);
  }

  // Intermediate vertical steel poles on wide tents (> 2.8 m)
  if (widthM >= 2.8) {
    addCylinder(frame, poleR * 0.9, poleR * 0.9, H - 0.02, 8, 0, H / 2, -pz, steelMat);
  }
  if (depthM >= 2.8) {
    addCylinder(frame, poleR * 0.9, poleR * 0.9, H - 0.02, 8, -px, H / 2, 0, steelMat);
    addCylinder(frame, poleR * 0.9, poleR * 0.9, H - 0.02, 8, px, H / 2, 0, steelMat);
  }

  // Bottom & top perimeter rails (horizontal)
  const railSpanX = px * 2;
  const railSpanZ = pz * 2;
  for (const ry of [botRailY, topRailY]) {
    addCylinder(frame, poleR, poleR, railSpanX, 10, 0, ry, -pz, steelMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, poleR, poleR, railSpanX, 10, 0, ry, pz, steelMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, poleR, poleR, railSpanZ, 10, -px, ry, 0, steelMat, { rotX: Math.PI / 2 });
    addCylinder(frame, poleR, poleR, railSpanZ, 10, px, ry, 0, steelMat, { rotX: Math.PI / 2 });
  }

  // Overhead horizontal hanging crossbars (2 for compact tents, 3 for deeper tents)
  const crossbarY = topRailY - poleR * 1.4;
  const crossbarZs = depthM >= 1.7 ? [-pz * 0.56, 0, pz * 0.56] : [-pz * 0.42, pz * 0.42];
  for (const cz of crossbarZs) {
    addCylinder(frame, poleR * 0.95, poleR * 0.95, railSpanX, 10, 0, crossbarY, cz, steelMat, { rotZ: Math.PI / 2 });
    // Hook-clamps gripping east/west top rails
    addBox(frame, 0.032, 0.038, 0.032, -px, topRailY - 0.008, cz, cornerMat);
    addBox(frame, 0.032, 0.038, 0.032, px, topRailY - 0.008, cz, cornerMat);
  }

  // --- 2. Removable Waterproof Spill Tray Rim (ZERO center floor slab!) -----
  const trayH = 0.08 * (0.65 + 0.35 * scale);
  const trayT = 0.014;
  const trayY = 0.005 + trayH / 2;
  const innerSpanX = Math.max(0.2, widthM - wallT * 2);
  const innerSpanZ = Math.max(0.2, depthM - wallT * 2);
  const rimZ = halfD - wallT - trayT / 2;
  const rimX = halfW - wallT - trayT / 2;

  // Inner reflective Mylar liner + crisp black upper rim welt along all 4 perimeter edges
  addBox(frame, innerSpanX, trayH, trayT, 0, trayY, -rimZ, mylarInnerMat, { tilesPerMeter: 2.2 });
  addBox(frame, innerSpanX, trayH, trayT, 0, trayY, rimZ, mylarInnerMat, { tilesPerMeter: 2.2 });
  addBox(frame, trayT, trayH, innerSpanZ, -rimX, trayY, 0, mylarInnerMat, { tilesPerMeter: 2.2 });
  addBox(frame, trayT, trayH, innerSpanZ, rimX, trayY, 0, mylarInnerMat, { tilesPerMeter: 2.2 });
  // Black waterproof top welt edge on the spill tray
  const weltY = 0.005 + trayH + 0.004;
  addBox(frame, innerSpanX, 0.008, trayT + 0.004, 0, weltY, -rimZ, strapMat);
  addBox(frame, innerSpanX, 0.008, trayT + 0.004, 0, weltY, rimZ, strapMat);
  addBox(frame, trayT + 0.004, 0.008, innerSpanZ, -rimX, weltY, 0, strapMat);
  addBox(frame, trayT + 0.004, 0.008, innerSpanZ, rimX, weltY, 0, strapMat);
  // Corner Velcro pole-wrap retention straps on spill tray
  for (const [cx, cz] of corners) {
    addBox(frame, 0.036, 0.022, 0.036, cx, trayY + 0.015, cz, strapMat);
  }

  // --- 3. Rolled-Up Front Canvas Door Bundle (in `frame` so doorway reads from every orbit!)
  const doorWidth = Math.min(widthM * 0.68, widthM - 0.24);
  const rollR = 0.048 * (0.6 + 0.4 * scale);
  const rollY = topRailY - rollR - 0.028;
  const rollZ = halfD - rollR * 0.45;
  if (doorWidth > 0.25) {
    addCylinder(frame, rollR, rollR, doorWidth + 0.06, 14, 0, rollY, rollZ, canvasDoubleMat, { rotZ: Math.PI / 2 });
    // Mylar spiral core peek on the two rolled ends
    addCylinder(frame, rollR * 0.68, rollR * 0.68, doorWidth + 0.064, 10, 0, rollY, rollZ, mylarInnerMat, { rotZ: Math.PI / 2 });
    // Two black nylon webbing straps + silver/emerald toggles holding the rolled door
    for (const sx of [-doorWidth * 0.28, doorWidth * 0.28]) {
      addCylinder(frame, rollR + 0.005, rollR + 0.005, 0.026, 12, sx, rollY, rollZ, strapMat, { rotZ: Math.PI / 2 });
      addBox(frame, 0.022, topRailY - rollY + 0.01, 0.010, sx, (topRailY + rollY) / 2, rollZ, strapMat);
      addBox(frame, 0.028, 0.014, 0.016, sx, rollY - rollR * 0.7, rollZ + rollR * 0.65, pipingMat);
    }
  }

  // --- 4. Exterior Smart Climate Controller (AC Infinity Controller 69 style) ---
  if (widthM >= 0.8 && H >= 1.0) {
    const ctrlW = 0.15 * (0.7 + 0.3 * scale);
    const ctrlH = 0.10 * (0.7 + 0.3 * scale);
    const ctrlD = 0.024;
    const ctrlY = Math.min(H * 0.66, 1.35);
    const ctrlX = halfW - ctrlW * 0.62 - 0.02;
    const ctrlZ = halfD + ctrlD / 2 + 0.006; // protrudes only +0.030 m on +Z

    // Mounting plate & matte-black anodized bezel housing
    addBox(frame, ctrlW + 0.014, ctrlH + 0.014, 0.008, ctrlX, ctrlY, halfD + 0.004, steelMat);
    addBox(frame, ctrlW, ctrlH, ctrlD, ctrlX, ctrlY, ctrlZ, fanHousingMat, { name: 'controller-69' });
    // Crisp backlit digital LCD face displaying 75°F 58% 1.1 kPa
    addPlane(frame, ctrlW * 0.84, ctrlH * 0.66, ctrlX, ctrlY + ctrlH * 0.08, ctrlZ + ctrlD / 2 + 0.001, lcdMat, {
      castShadow: false,
      receiveShadow: false,
    });
    // 4 tactile navigation buttons beneath screen
    for (let bi = 0; bi < 4; bi++) {
      const bx = ctrlX + (-1.5 + bi) * (ctrlW * 0.18);
      addBox(frame, ctrlW * 0.10, ctrlH * 0.10, 0.006, bx, ctrlY - ctrlH * 0.34, ctrlZ + ctrlD / 2 + 0.002, zipperMat);
    }
    // Thin curved black probe cable looping around the front-right corner into side cable port
    const cablePortY = Math.min(ctrlY - 0.25, Math.max(0.32, H * 0.35));
    addTube(
      frame,
      [
        new THREE.Vector3(ctrlX + ctrlW * 0.32, ctrlY - ctrlH * 0.5, ctrlZ),
        new THREE.Vector3(halfW + 0.016, ctrlY - ctrlH * 0.9, halfD - 0.02),
        new THREE.Vector3(halfW + 0.020, (ctrlY + cablePortY) * 0.5, halfD - 0.18),
        new THREE.Vector3(halfW - 0.01, cablePortY, halfD - Math.min(0.36, depthM * 0.26)),
      ],
      0.0045,
      14,
      6,
      cableMat,
    );
  }

  // --- 5. Overhead Carbon Filter + Inline Exhaust Fan + Silver Flex Duct ----
  const rearBarZ = crossbarZs[0]!;
  const exhaustPortX = Math.min(px - 0.18, halfW * 0.28);
  const exhaustPortZ = rearBarZ;
  if (widthM >= 0.9 && depthM >= 0.8 && H >= 1.1) {
    const hwScale = Math.min(1, Math.min(widthM / 1.8, depthM / 1.5));
    const filterR = 0.095 * (0.65 + 0.35 * hwScale);
    const filterLen = Math.min(0.42, widthM * 0.24);
    const fanR = 0.078 * (0.65 + 0.35 * hwScale);
    const fanLen = Math.min(0.26, widthM * 0.16);
    const ductR = 0.068 * (0.65 + 0.35 * hwScale);
    const unitY = crossbarY - filterR - 0.09;

    const filterX = -Math.min(halfW * 0.36, 0.52);
    const fanX = filterX + filterLen / 2 + fanLen / 2 + 0.05;

    // Activated Carbon Filter (white fleece pre-filter sleeve + perforated aluminum end caps)
    addCylinder(frame, filterR, filterR, filterLen, 16, filterX, unitY, rearBarZ, prefilterMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, filterR + 0.004, filterR + 0.004, 0.032, 16, filterX - filterLen / 2 + 0.016, unitY, rearBarZ, carbonCapMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, filterR + 0.004, filterR + 0.004, 0.032, 16, filterX + filterLen / 2 - 0.016, unitY, rearBarZ, carbonCapMat, { rotZ: Math.PI / 2 });
    // Flange reducer collar connecting filter to inline fan
    addCylinder(frame, ductR, ductR, 0.08, 14, filterX + filterLen / 2 + 0.025, unitY, rearBarZ, ductMat, { rotZ: Math.PI / 2 });

    // Inline Exhaust Duct Fan (matte black aerodynamic barrel + junction box)
    addCylinder(frame, fanR, fanR * 0.88, fanLen * 0.45, 14, fanX - fanLen * 0.22, unitY, rearBarZ, fanHousingMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, fanR * 0.88, fanR, fanLen * 0.45, 14, fanX + fanLen * 0.22, unitY, rearBarZ, fanHousingMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, fanR * 1.06, fanR * 1.06, fanLen * 0.28, 14, fanX, unitY, rearBarZ, fanHousingMat, { rotZ: Math.PI / 2 });
    addBox(frame, 0.08, 0.04, 0.055, fanX, unitY + fanR + 0.015, rearBarZ, cornerMat);

    // Webbing suspension straps hanging carbon filter & inline fan from rear crossbar
    for (const sx of [filterX - filterLen * 0.30, filterX + filterLen * 0.30, fanX]) {
      const r = sx === fanX ? fanR : filterR;
      addCylinder(frame, r + 0.006, r + 0.006, 0.022, 14, sx, unitY, rearBarZ, strapMat, { rotZ: Math.PI / 2 });
      addBox(frame, 0.020, crossbarY - unitY, 0.008, sx, (crossbarY + unitY) / 2, rearBarZ + r * 0.45, strapMat);
      addBox(frame, 0.020, crossbarY - unitY, 0.008, sx, (crossbarY + unitY) / 2, rearBarZ - r * 0.45, strapMat);
    }

    // Corrugated Silver Aluminum Flex Ducting curving from inline fan into ceiling exhaust port
    const ductStartX = fanX + fanLen / 2 + 0.01;
    const ductEndX = Math.max(ductStartX + 0.16, exhaustPortX);
    const ductPts = [
      new THREE.Vector3(ductStartX, unitY, rearBarZ),
      new THREE.Vector3((ductStartX + ductEndX) * 0.55, unitY + 0.02, rearBarZ),
      new THREE.Vector3(ductEndX, unitY + (H - unitY) * 0.52, rearBarZ),
      new THREE.Vector3(ductEndX, H - 0.02, rearBarZ),
    ];
    const ductCurve = new THREE.CatmullRomCurve3(ductPts);
    const ductGeo = new THREE.TubeGeometry(ductCurve, 18, ductR, 12, false);
    const ductMesh = new THREE.Mesh(ductGeo, ductMat);
    ductMesh.castShadow = true;
    ductMesh.receiveShadow = true;
    frame.add(ductMesh);

    // Accordion corrugation ribs along the silver flex duct
    const ribCount = 11;
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (let i = 1; i < ribCount; i++) {
      const t = i / ribCount;
      const pt = ductCurve.getPoint(t);
      const tan = ductCurve.getTangent(t).normalize();
      const ringGeo = new THREE.TorusGeometry(ductR + 0.003, 0.004, 6, 14);
      const ring = new THREE.Mesh(ringGeo, carbonCapMat);
      ring.position.copy(pt);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tan);
      frame.add(ring);
    }
    void upAxis;
  }

  // High-CFM horizontal wall-tensioning bars (prevent negative-pressure wall caving)
  // + off-floor GFCI power strip clipped high on rear-left upright + canopy probe cord
  if (widthM >= 1.0 && depthM >= 1.0 && H >= 1.5) {
    const cfmY = H * 0.48;
    addCylinder(frame, poleR * 0.72, poleR * 0.72, railSpanX, 8, 0, cfmY, -pz, steelMat, { rotZ: Math.PI / 2 });
    addCylinder(frame, poleR * 0.72, poleR * 0.72, railSpanZ, 8, -px, cfmY, 0, steelMat, { rotX: Math.PI / 2 });
    addCylinder(frame, poleR * 0.72, poleR * 0.72, railSpanZ, 8, px, cfmY, 0, steelMat, { rotX: Math.PI / 2 });
    // High-mounted GFCI surge power strip strapped to back-left pole (off floor for water safety)
    addBox(frame, 0.048, 0.28, 0.036, -px + 0.032, Math.min(H * 0.62, 1.25), -pz + 0.032, fanHousingMat);
    addBox(frame, 0.014, 0.014, 0.010, -px + 0.056, Math.min(H * 0.62, 1.25) + 0.11, -pz + 0.032, ledDeepRedMat, { castShadow: false, receiveShadow: false });
    // Suspended black canopy VPD/temp sensor probe looping cleanly down from rear bar
    const probeX = px - 0.18;
    const probeZ = -pz + 0.16;
    const probeBotY = Math.max(0.55, H * 0.44);
    addCylinder(frame, 0.003, 0.003, crossbarY - probeBotY, 6, probeX, (crossbarY + probeBotY) / 2, probeZ, cableMat);
    addCylinder(frame, 0.009, 0.009, 0.042, 8, probeX, probeBotY, probeZ, carbonCapMat);
  }

  // --- 6. Suspended Full-Spectrum Multi-Bar LED Grow Light(s) ---------------
  // Keep compact 4×4 tents' shell LED bar tucked high near ceiling crossbars so an
  // explicitly placed instance `led-bar-array` at 1.6 m hangs below without colliding.
  const ledCols = Math.max(1, Math.min(3, Math.round(widthM / 1.9)));
  const ledRows = Math.max(1, Math.min(2, Math.round(depthM / 1.9)));
  const compactSingleBay = widthM <= 1.55 && depthM <= 1.55;
  const ledY = compactSingleBay
    ? Math.max(0.65, H - 0.14)
    : Math.max(0.65, H - Math.min(0.34, H * 0.18));
  const bayW = (widthM - 0.30) / ledCols;
  const bayD = (depthM - 0.30) / ledRows;
  const fixW = Math.max(0.32, Math.min(1.18, bayW * 0.58));
  const fixD = Math.max(0.28, Math.min(0.96, bayD * 0.54));
  const barCount = fixW >= 0.85 ? 6 : 4;

  for (let r = 0; r < ledRows; r++) {
    for (let c = 0; c < ledCols; c++) {
      const fx = ((c + 0.5) / ledCols - 0.5) * (widthM - 0.35);
      // Offset slightly forward when 1 row so it clears the rear carbon filter cleanly
      const fz = ledRows === 1
        ? Math.min(halfD * 0.12, 0.12)
        : ((r + 0.5) / ledRows - 0.5) * (depthM - 0.35);

      // Anodized dark-aluminum perimeter rails
      const railH = 0.024;
      const railW = 0.022;
      addBox(frame, fixW, railH, railW, fx, ledY, fz - fixD / 2, ledFrameMat);
      addBox(frame, fixW, railH, railW, fx, ledY, fz + fixD / 2, ledFrameMat);
      addBox(frame, railW, railH, fixD, fx - fixW / 2, ledY, fz, ledFrameMat);
      addBox(frame, railW, railH, fixD, fx + fixW / 2, ledY, fz, ledFrameMat);

      // Parallel thin LED light bars + bright HDR warm-white diode underside strips & 660 nm deep-red booster nodes
      for (let bi = 0; bi < barCount; bi++) {
        const bx = fx + ((bi + 0.5) / barCount - 0.5) * (fixW - 0.06);
        addBox(frame, 0.026, 0.016, fixD - 0.02, bx, ledY - 0.002, fz, ledFrameMat);
        // Brushed aluminum top passive heatsink spine
        addBox(frame, 0.012, 0.008, fixD - 0.03, bx, ledY + 0.009, fz, driverMat);
        // HDR bloom-triggering full-spectrum warm-white diode strip flush under each bar
        addBox(frame, 0.020, 0.010, fixD - 0.04, bx, ledY - 0.013, fz, ledGlowMat, {
          castShadow: false,
          receiveShadow: false,
        });
        // Subtle 660 nm Osram deep-red photosynthesis accent diodes inset along each bar
        for (const rOff of [-0.26, 0.26]) {
          addBox(frame, 0.012, 0.005, 0.028, bx, ledY - 0.0165, fz + rOff * fixD, ledDeepRedMat, {
            castShadow: false,
            receiveShadow: false,
          });
        }
      }

      // Top MeanWell-style aluminum LED driver box
      const drvW = Math.min(0.24, fixW * 0.32);
      const drvD = Math.min(0.11, fixD * 0.24);
      addBox(frame, drvW, 0.036, drvD, fx, ledY + 0.028, fz, driverMat);
      addBox(frame, drvW * 0.72, 0.008, drvD * 0.78, fx, ledY + 0.048, fz, ledFrameMat);

      // 4 thin braided-steel V-hanger cables converging to 2 black rope ratchets on ceiling crossbars
      const anchorZ = crossbarZs.reduce((best, cz) => (Math.abs(cz - fz) < Math.abs(best - fz) ? cz : best), crossbarZs[0]!);
      const ratchetY = (crossbarY + ledY) * 0.5 + (crossbarY - ledY) * 0.18;
      for (const side of [-1, 1]) {
        const hx = fx + side * (fixW * 0.44);
        const topPt = new THREE.Vector3(hx, crossbarY, anchorZ);
        const ratchetPt = new THREE.Vector3(hx, ratchetY, fz);
        addStrut(frame, topPt, ratchetPt, 0.0025, zipperMat);
        // Adjustable black rope-ratchet pulley housing
        addBox(frame, 0.022, 0.042, 0.016, hx, ratchetY, fz, cornerMat);
        // Twin V-hanger steel wires down to fixture corners
        addStrut(frame, ratchetPt, new THREE.Vector3(hx, ledY + 0.012, fz - fixD * 0.44), 0.0018, zipperMat);
        addStrut(frame, ratchetPt, new THREE.Vector3(hx, ledY + 0.012, fz + fixD * 0.44), 0.0018, zipperMat);
      }
    }
  }

  // --- 7. Double-Layer Fabric Walls & Cutaway Panels ------------------------
  const pipeW = 0.018;
  const bootH = Math.min(0.16, H * 0.12);
  const bootW = Math.min(0.14, Math.min(widthM, depthM) * 0.12);

  // Helper: circular protruding drawstring canvas duct port sleeve
  const addDuctSleeve = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    radius: number,
    length: number,
    rotX: number,
    rotZ: number,
  ) => {
    addCylinder(parent, radius, radius, length, 14, x, y, z, canvasDoubleMat, { rotX, rotZ, openEnded: true });
    // Dark interior bore cap
    addCylinder(parent, radius * 0.92, radius * 0.92, 0.006, 12, x, y, z, cornerMat, { rotX, rotZ });
    // Brushed-silver cinch drawstring ring around outer mouth
    const ringGeo = new THREE.TorusGeometry(radius + 0.002, 0.0035, 6, 14);
    const ring = new THREE.Mesh(ringGeo, zipperMat);
    ring.position.set(x, y, z);
    if (rotX) ring.rotation.x = rotX + Math.PI / 2;
    else if (rotZ) ring.rotation.y = Math.PI / 2;
    else ring.rotation.x = Math.PI / 2;
    parent.add(ring);
  };

  // Helper: lower rectangular passive bug-mesh intake vent + propped Velcro light flap
  const addIntakeVent = (
    parent: THREE.Object3D,
    side: 'north' | 'east' | 'west',
    spanCenter: number,
    outerCoord: number,
  ) => {
    const vw = Math.min(0.36, (side === 'north' ? widthM : depthM) * 0.28);
    const vh = Math.min(0.15, H * 0.10);
    const vy = Math.max(trayH + vh / 2 + 0.04, 0.18);
    if (side === 'north') {
      addPlane(parent, vw, vh, spanCenter, vy, outerCoord - 0.003, meshVentMat, { rotY: Math.PI, tilesPerMeter: 5 });
      addBox(parent, vw + 0.02, vh + 0.02, 0.006, spanCenter, vy, outerCoord - 0.001, strapMat);
      // Half-open Velcro light flap angled outward at top
      addPlane(parent, vw + 0.01, vh * 0.72, spanCenter, vy + vh * 0.36, outerCoord - 0.016, canvasDoubleMat, { rotX: -0.35, rotY: Math.PI });
    } else if (side === 'west') {
      addPlane(parent, vw, vh, outerCoord - 0.003, vy, spanCenter, meshVentMat, { rotY: -Math.PI / 2, tilesPerMeter: 5 });
      addPlane(parent, vw, vh, outerCoord + wallT + 0.002, vy, spanCenter, meshVentMat, { rotY: Math.PI / 2, tilesPerMeter: 5 });
      addBox(parent, 0.006, vh + 0.02, vw + 0.02, outerCoord - 0.001, vy, spanCenter, strapMat);
      addPlane(parent, vw + 0.01, vh * 0.72, outerCoord - 0.016, vy + vh * 0.36, spanCenter, canvasDoubleMat, { rotY: -Math.PI / 2, rotX: -0.35 });
    } else {
      addPlane(parent, vw, vh, outerCoord + 0.003, vy, spanCenter, meshVentMat, { rotY: Math.PI / 2, tilesPerMeter: 5 });
      addPlane(parent, vw, vh, outerCoord - wallT - 0.002, vy, spanCenter, meshVentMat, { rotY: -Math.PI / 2, tilesPerMeter: 5 });
      addBox(parent, 0.006, vh + 0.02, vw + 0.02, outerCoord + 0.001, vy, spanCenter, strapMat);
      addPlane(parent, vw + 0.01, vh * 0.72, outerCoord + 0.016, vy + vh * 0.36, spanCenter, canvasDoubleMat, { rotY: Math.PI / 2, rotX: -0.35 });
    }
  };

  // -- Wall North (-Z) -------------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H, -halfD, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  // Emerald corner vertical seam piping & corner boots on North edges
  addBox(wallNorth, pipeW, H, pipeW, -halfW + pipeW / 2, H / 2, -halfD + pipeW / 2, pipingMat);
  addBox(wallNorth, pipeW, H, pipeW, halfW - pipeW / 2, H / 2, -halfD + pipeW / 2, pipingMat);
  addBox(wallNorth, bootW, bootH, 0.006, -halfW + bootW / 2, bootH / 2, -halfD - 0.002, strapMat);
  addBox(wallNorth, bootW, bootH, 0.006, halfW - bootW / 2, bootH / 2, -halfD - 0.002, strapMat);
  if (widthM >= 0.9) {
    addIntakeVent(wallNorth, 'north', 0, -halfD);
    addDuctSleeve(wallNorth, -halfW * 0.38, Math.min(H - 0.24, H * 0.84), -halfD - 0.014, 0.072 * (0.65 + 0.35 * scale), 0.032, Math.PI / 2, 0);
  }

  // -- Wall South (+Z Front Iconic Zippered D-Doorway) -----------------------
  const jambW = Math.max(0.08, (widthM - doorWidth) / 2);
  const doorBotY = trayH + 0.008;
  const doorTopY = Math.max(doorBotY + 0.25, topRailY - 0.045);
  // Left & right front door jambs
  addDoubleFaceWallPanel(wallSouth, 'south', -halfW + jambW / 2, jambW, 0, H, halfD, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  addDoubleFaceWallPanel(wallSouth, 'south', halfW - jambW / 2, jambW, 0, H, halfD, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  // Bottom doorway threshold apron & top header valance
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorWidth, 0, doorBotY, halfD, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorWidth, doorTopY, H, halfD, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  // Brushed-silver fine zipper tracks & matte black light-flap backing framing the D-doorway
  const doorHalf = doorWidth / 2;
  const doorH = doorTopY - doorBotY;
  const doorMidY = (doorTopY + doorBotY) / 2;
  for (const side of [-1, 1]) {
    addBox(wallSouth, 0.010, doorH, 0.018, side * doorHalf, doorMidY, halfD - wallT / 2, zipperMat);
    addBox(wallSouth, 0.024, doorH, 0.006, side * (doorHalf + 0.016), doorMidY, halfD + 0.002, strapMat);
  }
  addBox(wallSouth, doorWidth + 0.016, 0.010, 0.018, 0, doorBotY, halfD - wallT / 2, zipperMat);
  addBox(wallSouth, pipeW, H, pipeW, -halfW + pipeW / 2, H / 2, halfD - pipeW / 2, pipingMat);
  addBox(wallSouth, pipeW, H, pipeW, halfW - pipeW / 2, H / 2, halfD - pipeW / 2, pipingMat);

  // -- Wall West (-X) — with Clear Vinyl Observation Window + Vent + Duct Port
  if (depthM >= 1.1 && H >= 1.3) {
    const winW = Math.min(0.38, depthM * 0.24);
    const winH = Math.min(0.38, H * 0.22);
    const winZ = Math.min(halfD * 0.22, 0.26);
    const winY = Math.min(H * 0.56, 1.12);
    const winZ0 = winZ - winW / 2;
    const winZ1 = winZ + winW / 2;
    const winY0 = winY - winH / 2;
    const winY1 = winY + winH / 2;

    // 4 panels framing the genuine clear vinyl observation window opening
    addDoubleFaceWallPanel(wallWest, 'west', (-halfD + winZ0) / 2, winZ0 - -halfD, 0, H, -halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
    addDoubleFaceWallPanel(wallWest, 'west', (winZ1 + halfD) / 2, halfD - winZ1, 0, H, -halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
    addDoubleFaceWallPanel(wallWest, 'west', winZ, winW, 0, winY0, -halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
    addDoubleFaceWallPanel(wallWest, 'west', winZ, winW, winY1, H, -halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);

    // Clear vinyl viewing pane + stitched black Velcro border + rolled-up canvas cover flap
    addPlane(wallWest, winW, winH, -halfW + wallT * 0.5, winY, winZ, vinylMat, { rotY: Math.PI / 2 });
    addBox(wallWest, 0.018, 0.016, winW + 0.032, -halfW + wallT * 0.5, winY0, winZ, strapMat);
    addBox(wallWest, 0.018, 0.016, winW + 0.032, -halfW + wallT * 0.5, winY1, winZ, strapMat);
    addBox(wallWest, 0.018, winH + 0.032, 0.016, -halfW + wallT * 0.5, winY, winZ0, strapMat);
    addBox(wallWest, 0.018, winH + 0.032, 0.016, -halfW + wallT * 0.5, winY, winZ1, strapMat);
    // Rolled-up black Velcro cover flap pinned above the observation window
    addCylinder(wallWest, 0.022, 0.022, winW + 0.02, 10, -halfW - 0.014, winY1 + 0.024, winZ, canvasDoubleMat, { rotX: Math.PI / 2 });
  } else {
    addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H, -halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  }
  if (depthM >= 0.9) {
    addIntakeVent(wallWest, 'west', -halfD * 0.28, -halfW);
    addDuctSleeve(wallWest, -halfW - 0.014, Math.min(H - 0.26, H * 0.82), -halfD * 0.42, 0.072 * (0.65 + 0.35 * scale), 0.030, 0, Math.PI / 2);
  }

  // -- Wall East (+X) — with Duct Exhaust Port + Lower Cable Port + Vent ----
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, H, halfW, wallT, canvasOuterMat, mylarInnerMat, 1.4, 2.4);
  if (depthM >= 0.9) {
    addIntakeVent(wallEast, 'east', -halfD * 0.25, halfW);
    // Upper Ø15 cm exhaust/intake port
    addDuctSleeve(wallEast, halfW + 0.014, Math.min(H - 0.26, H * 0.82), -halfD * 0.42, 0.072 * (0.65 + 0.35 * scale), 0.030, 0, Math.PI / 2);
    // Lower Ø8 cm controller/power cable port sleeve
    const cablePortY = Math.min(H * 0.52, Math.max(0.32, H * 0.35));
    addDuctSleeve(wallEast, halfW + 0.012, cablePortY, halfD - Math.min(0.36, depthM * 0.26), 0.038 * (0.7 + 0.3 * scale), 0.026, 0, Math.PI / 2);
  }

  // -- Roof Panel (`roof` — hidden outside, sealed inside) -------------------
  // Outer 1680D canvas roof facing +Y, inner diamond Mylar ceiling facing -Y
  addPlane(roof, widthM, depthM, 0, H, 0, canvasOuterMat, { rotX: -Math.PI / 2, tilesPerMeter: 1.4 });
  addPlane(roof, widthM - wallT * 2, depthM - wallT * 2, 0, H - wallT, 0, mylarInnerMat, { rotX: Math.PI / 2, tilesPerMeter: 2.4 });
  // Emerald top perimeter roof welt piping
  addBox(roof, widthM, pipeW, pipeW, 0, H - pipeW * 0.3, -halfD + pipeW / 2, pipingMat);
  addBox(roof, widthM, pipeW, pipeW, 0, H - pipeW * 0.3, halfD - pipeW / 2, pipingMat);
  addBox(roof, pipeW, pipeW, depthM, -halfW + pipeW / 2, H - pipeW * 0.3, 0, pipingMat);
  addBox(roof, pipeW, pipeW, depthM, halfW - pipeW / 2, H - pipeW * 0.3, 0, pipingMat);
  // Roof Ø15 cm exhaust duct sleeve aligned with the flex duct
  if (widthM >= 0.9 && depthM >= 0.8) {
    addDuctSleeve(roof, exhaustPortX, H + 0.018, exhaustPortZ, 0.076 * (0.65 + 0.35 * scale), 0.036, 0, 0);
  }

  mergeShellAssembly(asm);
  return root;
}
