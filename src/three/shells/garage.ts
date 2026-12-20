/**
 * Architectural PBR Garage / Lung Room Shell.
 *
 * Features:
 * - Matte drywall interior walls with concrete stem-wall perimeter base & slate exterior.
 * - South paneled sectional roll-up garage door with overhead galvanized track rails.
 * - Exposed timber/steel ceiling joists + unlit HDR daylight shop LED tubes inside `frame`.
 * - East wall metal electrical breaker box & perforated pegboard tool strip.
 * - Zero center floor obstructions; exact `widthM × depthM × heightM` bounds.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import { getShellTextures } from '@/three/shellTextures';
import {
  addBox,
  addDoubleFaceWallPanel,
  addPlane,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchGarageShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.8, 1.4);
  const asm = createShellAssembly('arch:garage', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const concreteTex = getPbrTextureSet('concrete', 1, 1);
  const cedarTex = getPbrTextureSet('cedar', 1, 1);
  const roofTex = getPbrTextureSet('roof', 1, 1);

  const wallT = 0.07 * (0.5 + 0.5 * scale);
  const stemH = Math.min(0.26, H * 0.14) * (0.55 + 0.45 * scale);
  const stemT = 0.045 * (0.5 + 0.5 * scale);
  const deckY = H - Math.min(0.14, H * 0.07);
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);

  // --- Materials ------------------------------------------------------------
  const drywallMat = new THREE.MeshStandardMaterial({
    color: '#ebeae4',
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const extSidingMat = new THREE.MeshStandardMaterial({
    color: '#6b7075',
    normalMap: roofTex.normalMap,
    roughness: 0.72,
    metalness: 0.18,
  });
  const stemMat = new THREE.MeshStandardMaterial({
    color: '#7f8488',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.04,
  });
  const joistMat = new THREE.MeshStandardMaterial({
    color: '#a88a64',
    normalMap: cedarTex.normalMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const galvMat = new THREE.MeshStandardMaterial({
    color: '#bcc5ce',
    roughness: 0.32,
    metalness: 0.8,
  });
  const doorMat = new THREE.MeshStandardMaterial({
    color: '#dde0e2',
    map: tex.corrugatedSteel.map,
    bumpMap: tex.corrugatedSteel.bumpMap,
    bumpScale: 0.005,
    roughness: 0.46,
    metalness: 0.25,
  });
  const panelBoxMat = new THREE.MeshStandardMaterial({
    color: '#5c646c',
    roughness: 0.42,
    metalness: 0.65,
  });
  const pegboardMat = new THREE.MeshStandardMaterial({
    color: '#9c7d5a',
    roughness: 0.86,
    metalness: 0.05,
  });
  const ledHdrMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.26, 1.28, 1.24),
    toneMapped: false,
  });
  const foamInsulMat = new THREE.MeshStandardMaterial({
    color: '#e8ecf0',
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.30,
  });
  const blueDrumMat = new THREE.MeshStandardMaterial({
    color: '#1d5a8a',
    roughness: 0.42,
    metalness: 0.08,
    envMapIntensity: 0.65,
  });
  const roGlassMat = new THREE.MeshStandardMaterial({
    color: '#d4ebf5',
    transparent: true,
    opacity: 0.52,
    roughness: 0.14,
    metalness: 0.12,
    depthWrite: false,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#2c323a',
    roughness: 0.44,
    metalness: 0.72,
  });
  const bottleGreenMat = new THREE.MeshStandardMaterial({
    color: '#2f7a44',
    roughness: 0.36,
    metalness: 0.05,
  });
  const bottleAmberMat = new THREE.MeshStandardMaterial({
    color: '#c97a24',
    roughness: 0.36,
    metalness: 0.05,
  });
  const roofDeckMat = new THREE.MeshStandardMaterial({
    color: '#464a50',
    normalMap: roofTex.normalMap,
    roughness: 0.78,
    metalness: 0.2,
  });

  // --- 1. Always-Visible Frame: Corner Posts, Stem Walls, Joists, LEDs, Tracks
  const postW = 0.08 * (0.45 + 0.55 * scale);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, postW, deckY, postW, sx * (halfW - postW / 2), deckY / 2, sz * (halfD - postW / 2), joistMat);
    }
  }

  // Concrete stem-wall perimeter base (strictly hugging walls — zero center slab!)
  const doorW = Math.min(3.0, Math.max(0.28, widthM * 0.52));
  const stemZ = halfD - wallT - stemT / 2;
  const stemX = halfW - wallT - stemT / 2;
  addBox(frame, innerW, stemH, stemT, 0, stemH / 2, -stemZ, stemMat);
  addBox(frame, stemT, stemH, innerD, -stemX, stemH / 2, 0, stemMat);
  addBox(frame, stemT, stemH, innerD, stemX, stemH / 2, 0, stemMat);
  const southSegW = Math.max(0, (innerW - doorW) / 2);
  if (southSegW > 0.08) {
    addBox(frame, southSegW, stemH, stemT, -doorW / 2 - southSegW / 2, stemH / 2, stemZ, stemMat);
    addBox(frame, southSegW, stemH, stemT, doorW / 2 + southSegW / 2, stemH / 2, stemZ, stemMat);
  }

  // Exposed ceiling joists & unlit HDR shop LED tubes
  const joistH = Math.min(0.14, H * 0.07) * (0.55 + 0.45 * scale);
  const joistCount = widthM >= 3 ? Math.max(3, Math.round(widthM / 1.4)) : 2;
  for (let i = 1; i < joistCount; i++) {
    const jx = -halfW + (i / joistCount) * widthM;
    addBox(frame, 0.045 * (0.5 + 0.5 * scale), joistH, Math.max(0.1, depthM - wallT * 2), jx, deckY - joistH / 2, 0, joistMat);
  }
  const ledY = deckY - joistH - 0.03 * (0.5 + 0.5 * scale);
  const ledRows = depthM >= 3 ? 2 : 1;
  const fixLen = Math.min(1.8, Math.max(0.18, widthM * 0.45));
  for (let r = 0; r < ledRows; r++) {
    const lz = ledRows === 1 ? 0 : -halfD * 0.36 + (r / (ledRows - 1)) * (depthM * 0.36);
    addBox(frame, fixLen, 0.03 * (0.5 + 0.5 * scale), 0.12 * (0.5 + 0.5 * scale), 0, ledY, lz, galvMat, { castShadow: false });
    addBox(frame, fixLen * 0.92, 0.014, 0.08 * (0.5 + 0.5 * scale), 0, ledY - 0.02, lz, ledHdrMat, { castShadow: false, receiveShadow: false });
  }

  // Overhead garage door steel track rails + chain-drive opener motor rail inside south bay
  if (scale >= 0.45) {
    const trackLen = Math.min(2.2, innerD * 0.55);
    const trackY = Math.min(deckY - joistH - 0.12, Math.max(1.2, deckY * 0.78));
    for (const sx of [-1, 1]) {
      const tx = sx * (doorW / 2 - 0.04);
      addBox(frame, 0.04, 0.04, trackLen, tx, trackY, halfD - wallT - trackLen / 2, galvMat, { castShadow: false });
      addBox(frame, 0.04, Math.max(0.1, deckY - trackY), 0.04, tx, trackY + (deckY - trackY) / 2, halfD - wallT - trackLen + 0.04, galvMat, { castShadow: false });
    }
    // Central chain-drive garage door opener T-rail & motor head
    const opRailLen = Math.min(2.4, innerD * 0.62);
    const opY = Math.min(deckY - joistH - 0.08, trackY + 0.08);
    addBox(frame, 0.055, 0.045, opRailLen, 0, opY, halfD - wallT - opRailLen / 2, darkMetalMat, { castShadow: false });
    addBox(frame, 0.28, 0.18, 0.34, 0, opY - 0.04, halfD - wallT - opRailLen, darkMetalMat);
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);

  // East wall electrical breaker panel + EMT conduit + GFCI outlet, dark perforated pegboard with
  // hanging tools, nutrient bottle shelf, and 4-stage Reverse Osmosis (RO) water filtration station
  if (scale >= 0.45 && deckY >= 1.6 && innerD >= 2.6) {
    const innerEastX = halfW - wallT - 0.025;
    const panelZ = -Math.min(1.15, innerD * 0.30);
    // Steel electrical breaker panel + galvanized EMT vertical conduit + GFCI duplex outlet
    addBox(wallEast, 0.055, 0.78, 0.46, innerEastX, 1.42, panelZ, panelBoxMat);
    addBox(wallEast, 0.022, deckY - 1.82, 0.022, innerEastX + 0.01, (deckY + 1.82) * 0.5, panelZ - 0.10, galvMat);
    addBox(wallEast, 0.022, deckY - 1.82, 0.022, innerEastX + 0.01, (deckY + 1.82) * 0.5, panelZ + 0.10, galvMat);
    addBox(wallEast, 0.036, 0.12, 0.09, innerEastX, 0.92, panelZ, galvMat);

    // Dark-slate framed pegboard + hanging pruners/hose + lower steel nutrient bottle shelf
    const pegZ = Math.min(0.65, innerD * 0.18);
    const pegW = Math.min(1.45, innerD * 0.38);
    addBox(wallEast, 0.026, 0.72, pegW, innerEastX + 0.01, 1.46, pegZ, darkMetalMat);
    addBox(wallEast, 0.030, 0.66, pegW - 0.06, innerEastX + 0.005, 1.46, pegZ, pegboardMat);
    // Hanging tools & aluminum spray wand silhouettes on pegboard
    for (let ti = 0; ti < 4; ti++) {
      const tz = pegZ - pegW * 0.32 + (ti / 3) * (pegW * 0.64);
      addBox(wallEast, 0.024, 0.24, 0.035, innerEastX - 0.015, 1.50, tz, galvMat);
      addBox(wallEast, 0.026, 0.08, 0.055, innerEastX - 0.016, 1.64, tz, bottleGreenMat);
    }
    // Wall-mounted steel shelf with color-coded A/B nutrient bottles & pH jugs
    const shelfY = 0.96;
    addBox(wallEast, 0.20, 0.026, pegW, innerEastX - 0.09, shelfY, pegZ, darkMetalMat);
    const jugMats = [bottleGreenMat, bottleAmberMat, blueDrumMat, foamInsulMat, bottleGreenMat];
    for (let ji = 0; ji < jugMats.length; ji++) {
      const jz = pegZ - pegW * 0.36 + (ji / (jugMats.length - 1)) * (pegW * 0.72);
      addBox(wallEast, 0.11, 0.24, 0.11, innerEastX - 0.09, shelfY + 0.135, jz, jugMats[ji]!);
      addBox(wallEast, 0.045, 0.035, 0.045, innerEastX - 0.09, shelfY + 0.27, jz, darkMetalMat);
    }

    // Wall-mounted 4-stage Reverse Osmosis (RO) water filtration manifold (tucked on North-East wall)
    if (innerW >= 3.2) {
      const roX = halfW - wallT - 0.62;
      const roZ = -halfD + wallT + 0.09;
      addBox(wallNorth, 0.52, 0.045, 0.14, roX, 1.54, roZ, galvMat);
      // 3 vertical translucent sediment/carbon filter canisters
      for (let ci = -1; ci <= 1; ci++) {
        addBox(wallNorth, 0.11, 0.34, 0.11, roX + ci * 0.15, 1.34, roZ + 0.02, roGlassMat);
        addBox(wallNorth, 0.12, 0.06, 0.12, roX + ci * 0.15, 1.51, roZ + 0.02, blueDrumMat);
      }
      // Horizontal white RO membrane housing mounted on top bracket
      addBox(wallNorth, 0.42, 0.085, 0.085, roX, 1.64, roZ + 0.01, foamInsulMat);
    }
  }

  // South wall with insulated R-8 sectional roll-up garage door + hinge ribs
  const doorH = Math.min(deckY * 0.8, 2.2);
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  // 4 horizontal sectional garage door panels with interior R-8 white foam-board insulation & steel hinge struts
  const panels = 4;
  const pH = doorH / panels;
  for (let p = 0; p < panels; p++) {
    const py = p * pH + pH / 2;
    addBox(wallSouth, doorW - 0.02, pH - 0.018, wallT * 0.45, 0, py, halfD - wallT * 0.25, doorMat);
    addBox(wallSouth, doorW - 0.12, pH - 0.08, 0.018, 0, py, halfD - wallT * 0.58, foamInsulMat);
    if (p > 0) {
      addBox(wallSouth, doorW - 0.06, 0.028, 0.024, 0, p * pH, halfD - wallT * 0.66, galvMat);
    }
  }

  // --- 3. Roof Deck (flush top at y = H) ------------------------------------
  const roofT = Math.max(0.03, H - deckY);
  addBox(roof, widthM, roofT, depthM, 0, deckY + roofT / 2, 0, roofDeckMat, { tilesPerMeter: 0.3 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, drywallMat, { rotX: Math.PI / 2 });

  return asm.root;
}
