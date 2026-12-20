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
    color: new THREE.Color(1.42, 1.44, 1.40),
    toneMapped: false,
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

  // Overhead garage door steel track rails hanging inside south bay
  if (scale >= 0.45) {
    const trackLen = Math.min(2.2, innerD * 0.55);
    const trackY = Math.min(deckY - joistH - 0.12, Math.max(1.2, deckY * 0.78));
    for (const sx of [-1, 1]) {
      const tx = sx * (doorW / 2 - 0.04);
      addBox(frame, 0.04, 0.04, trackLen, tx, trackY, halfD - wallT - trackLen / 2, galvMat, { castShadow: false });
      addBox(frame, 0.04, Math.max(0.1, deckY - trackY), 0.04, tx, trackY + (deckY - trackY) / 2, halfD - wallT - trackLen + 0.04, galvMat, { castShadow: false });
    }
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);

  // East wall electrical breaker panel & pegboard tool strip
  if (scale >= 0.45 && deckY >= 1.4) {
    const innerEastX = halfW - wallT - 0.025;
    addBox(wallEast, 0.05, 0.78, 0.48, innerEastX, 1.35, -Math.min(1.0, depthM * 0.25), panelBoxMat);
    addBox(wallEast, 0.025, 0.72, Math.min(1.8, innerD * 0.45), innerEastX + 0.01, 1.38, Math.min(0.8, depthM * 0.2), pegboardMat);
  }

  // South wall with paneled sectional roll-up garage door
  const doorH = Math.min(deckY * 0.8, 2.2);
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  // 4 horizontal sectional garage door panels with slim dark seam bars
  const panels = 4;
  const pH = doorH / panels;
  for (let p = 0; p < panels; p++) {
    addBox(wallSouth, doorW - 0.02, pH - 0.018, wallT * 0.55, 0, p * pH + pH / 2, halfD - wallT * 0.5, doorMat);
  }

  // --- 3. Roof Deck (flush top at y = H) ------------------------------------
  const roofT = Math.max(0.03, H - deckY);
  addBox(roof, widthM, roofT, depthM, 0, deckY + roofT / 2, 0, roofDeckMat, { tilesPerMeter: 0.3 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, drywallMat, { rotX: Math.PI / 2 });

  return asm.root;
}
