/**
 * Architectural PBR Aquaponics Raft Greenhouse Shell.
 *
 * Features:
 * - Insulated masonry/concrete perimeter knee wall (`0.55 m` tall around edges
 *   only — zero center floor obstructions).
 * - Anodized satin silver-aluminum glazing mullions + subtle aqua/teal accent fascia.
 * - Translucent twin-wall polycarbonate/glass panels on all 4 walls and pitched gable roof.
 * - Overhead galvanized structural truss + stainless condensation drip gutters.
 * - South double glass door (interrupted knee wall cleanly).
 * - Strictly bounded inside `widthM × heightM × depthM` across full & 0.5 m test scales.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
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

export function makeArchAquaponicsHouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.0, 1.2);
  const asm = createShellAssembly('arch:aquaponics-house', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const concreteTex = getPbrTextureSet('concrete', 1, 1);

  const wallT = 0.055 * (0.55 + 0.45 * scale);
  const mullionW = 0.042 * (0.55 + 0.45 * scale);
  const ridgeRise = Math.min(0.68, Math.max(0.16, Math.min(depthM * 0.14, H * 0.24)));
  const eaveH = Math.max(0.75, H - ridgeRise);
  const actualRise = Math.max(0.1, H - eaveH);
  const kneeH = Math.min(0.55, eaveH * 0.28);
  const doorW = Math.min(1.6, Math.max(0.24, widthM * 0.28));
  const doorH = Math.min(eaveH * 0.9, 2.15);

  // --- Calibrated PBR Materials ---------------------------------------------
  const kneeMat = new THREE.MeshStandardMaterial({
    color: '#88929a',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.82,
    metalness: 0.04,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: '#adb6be',
    roughness: 0.62,
    metalness: 0.08,
  });
  const alumMat = new THREE.MeshStandardMaterial({
    color: '#cdd6df',
    roughness: 0.28,
    metalness: 0.82,
    envMapIntensity: 1.2,
  });
  const tealTrimMat = new THREE.MeshStandardMaterial({
    color: '#1e95ad',
    roughness: 0.36,
    metalness: 0.35,
    envMapIntensity: 0.9,
  });
  const polyMat = new THREE.MeshPhysicalMaterial({
    color: '#dff2f8',
    transparent: true,
    opacity: 0.34,
    roughness: 0.18,
    metalness: 0.06,
    reflectivity: 0.82,
    clearcoat: 0.55,
    clearcoatRoughness: 0.12,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const doorGlassMat = new THREE.MeshStandardMaterial({
    color: '#cfeaf5',
    transparent: true,
    opacity: 0.42,
    roughness: 0.12,
    metalness: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stainlessMat = new THREE.MeshStandardMaterial({
    color: '#d4dce3',
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.25,
  });

  // --- 1. Always-Visible Frame: Columns, Overhead Trusses, Drip Gutters, Ridge
  const trussCount = widthM >= 6 ? Math.max(2, Math.round(widthM / 3.0)) : 1;
  for (let i = 0; i <= trussCount; i++) {
    const px = -halfW + mullionW / 2 + (i / trussCount) * (widthM - mullionW);
    for (const sz of [-1, 1]) {
      addBox(frame, mullionW, eaveH, mullionW, px, eaveH / 2, sz * (halfD - mullionW / 2), alumMat);
    }
    // Overhead tie-chord & pitched gable rafters
    addBox(frame, mullionW * 0.8, 0.04 * (0.5 + 0.5 * scale), Math.max(0.1, depthM - mullionW * 2), px, eaveH - 0.02, 0, alumMat);
    const leftEave = new THREE.Vector3(px, eaveH, -halfD + mullionW / 2);
    const rightEave = new THREE.Vector3(px, eaveH, halfD - mullionW / 2);
    const ridgePt = new THREE.Vector3(px, H - mullionW * 0.4, 0);
    addStrut(frame, leftEave, ridgePt, mullionW * 0.42, alumMat);
    addStrut(frame, rightEave, ridgePt, mullionW * 0.42, alumMat);
    if (scale >= 0.5) {
      addStrut(frame, new THREE.Vector3(px, eaveH, 0), ridgePt, mullionW * 0.3, alumMat);
    }
  }

  // Ridge beam + aqua/teal accent fascia trim + stainless condensation drip gutters
  addBox(frame, widthM, mullionW * 1.1, mullionW * 1.1, 0, H - mullionW * 0.55, 0, tealTrimMat);
  const gutterW = 0.07 * (0.5 + 0.5 * scale);
  for (const sz of [-1, 1]) {
    addBox(frame, widthM, 0.055 * (0.5 + 0.5 * scale), gutterW, 0, eaveH, sz * (halfD - gutterW / 2), stainlessMat);
    addBox(frame, widthM, 0.032 * (0.5 + 0.5 * scale), 0.018, 0, eaveH - 0.04, sz * (halfD - 0.009), tealTrimMat, { castShadow: false });
  }
  for (const sx of [-1, 1]) {
    addCylinder(frame, 0.02 * (0.5 + 0.5 * scale), 0.02 * (0.5 + 0.5 * scale), Math.max(0.1, depthM - 0.1), 8, sx * (halfW - mullionW), eaveH - 0.02, 0, tealTrimMat, { rotX: Math.PI / 2 });
  }

  // --- 2. Cutaway Walls: Masonry Knee Wall + Polycarbonate Glazing + Mullions
  const addGlazedSide = (
    parent: THREE.Object3D,
    side: 'north' | 'east' | 'west',
    len: number,
    outerCoord: number,
  ) => {
    addDoubleFaceWallPanel(parent, side, 0, len, 0, kneeH, outerCoord, wallT, kneeMat, kneeMat, 0.6, 0.6);
    if (side === 'north') {
      addBox(parent, len, 0.035 * (0.6 + 0.4 * scale), wallT + 0.016, 0, kneeH + 0.017, outerCoord + wallT / 2, copingMat);
    } else {
      const sign = side === 'east' ? -1 : 1;
      addBox(parent, wallT + 0.016, 0.035 * (0.6 + 0.4 * scale), len, outerCoord + sign * (wallT / 2), kneeH + 0.017, 0, copingMat);
    }
    addDoubleFaceWallPanel(parent, side, 0, len, kneeH + 0.02, eaveH, outerCoord, wallT * 0.5, polyMat, polyMat, 0.5, 0.5);
    const mullions = Math.max(1, Math.floor(len / 1.4));
    for (let m = 1; m < mullions; m++) {
      const pos = -len / 2 + (m / mullions) * len;
      const mh = Math.max(0.05, eaveH - kneeH);
      if (side === 'north') addBox(parent, mullionW * 0.7, mh, mullionW * 0.7, pos, kneeH + mh / 2, outerCoord + wallT / 2, alumMat);
      else addBox(parent, mullionW * 0.7, mh, mullionW * 0.7, outerCoord + (side === 'east' ? -wallT / 2 : wallT / 2), kneeH + mh / 2, pos, alumMat);
    }
  };

  addGlazedSide(wallNorth, 'north', widthM, -halfD);
  addGlazedSide(wallEast, 'east', depthM, halfW);
  addGlazedSide(wallWest, 'west', depthM, -halfW);

  // Gable glazing triangles on East & West ends
  const addGableTriangle = (parent: THREE.Object3D, x: number, faceDir: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-halfD, 0);
    shape.lineTo(halfD, 0);
    shape.lineTo(0, actualRise);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const mesh = new THREE.Mesh(geo, polyMat);
    mesh.position.set(x, eaveH, 0);
    mesh.rotation.y = faceDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
  };
  addGableTriangle(wallEast, halfW - 0.01, 1);
  addGableTriangle(wallWest, -halfW + 0.01, -1);

  // South wall split around double glass entrance door
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    for (const sx of [-1, 1]) {
      const cx = sx * (doorW / 2 + sideW / 2);
      addDoubleFaceWallPanel(wallSouth, 'south', cx, sideW, 0, kneeH, halfD, wallT, kneeMat, kneeMat, 0.6, 0.6);
      addBox(wallSouth, sideW, 0.035 * (0.6 + 0.4 * scale), wallT + 0.016, cx, kneeH + 0.017, halfD - wallT / 2, copingMat);
      addDoubleFaceWallPanel(wallSouth, 'south', cx, sideW, kneeH + 0.02, eaveH, halfD, wallT * 0.5, polyMat, polyMat, 0.5, 0.5);
    }
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, eaveH, halfD, wallT * 0.5, polyMat, polyMat, 0.5, 0.5);
  // Twin glass door leaves + center aluminum stile
  const leafW = doorW / 2 - 0.015;
  if (leafW > 0.04) {
    for (const sx of [-1, 1]) {
      addPlane(wallSouth, leafW, doorH, sx * (leafW / 2 + 0.008), doorH / 2, halfD - wallT * 0.5, doorGlassMat);
    }
    addBox(wallSouth, 0.03 * (0.5 + 0.5 * scale), doorH, 0.03 * (0.5 + 0.5 * scale), 0, doorH / 2, halfD - wallT * 0.5, tealTrimMat);
  }

  // --- 3. Pitched Translucent Polycarbonate Roof Slopes ----------------------
  const slopeLen = Math.hypot(halfD, actualRise);
  const slopeAngle = Math.atan2(actualRise, halfD);
  addPlane(roof, widthM, slopeLen, 0, eaveH + actualRise / 2, -halfD / 2, polyMat, {
    rotX: -Math.PI / 2 - slopeAngle,
    tilesPerMeter: 0.4,
  });
  addPlane(roof, widthM, slopeLen, 0, eaveH + actualRise / 2, halfD / 2, polyMat, {
    rotX: -Math.PI / 2 + slopeAngle,
    tilesPerMeter: 0.4,
  });
  // Thin anodized ridge cap running flush at y = H
  addBox(roof, widthM, 0.022, 0.09 * (0.5 + 0.5 * scale), 0, H - 0.011, 0, tealTrimMat, { castShadow: false });

  return asm.root;
}
