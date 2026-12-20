/**
 * Architectural PBR Passive Solar / Walipini Greenhouse Shell.
 *
 * Features:
 * - Thick insulated masonry / rammed-earth north thermal mass wall.
 * - Opaque insulated north roof slope + steeply pitched clear polycarbonate south roof.
 * - Glazed south wall over low insulated sill + black thermal water-mass sill rail
 *   hugging the north interior wall (zero center floor obstructions!).
 * - Tapered east/west end walls with west timber entry door.
 * - Strictly bounded inside `widthM × heightM × depthM`.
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

export function makeArchPassiveSolarGreenhouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.2, 1.4);
  const asm = createShellAssembly('arch:passive-solar-greenhouse', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const stoneTex = getPbrTextureSet('stone', 1, 1);
  const cedarTex = getPbrTextureSet('cedar', 1, 1);
  const roofTex = getPbrTextureSet('roof', 1, 1);

  const northWallT = 0.24 * (0.35 + 0.65 * scale);
  const southSillH = Math.min(0.45, H * 0.2);
  const southEaveH = Math.max(0.55, H * 0.36);
  const northEaveH = Math.max(0.95, H * 0.78);
  const ridgeZ = -halfD * 0.34;
  const wallT = 0.06 * (0.5 + 0.5 * scale);
  const mullionW = 0.045 * (0.5 + 0.5 * scale);

  // --- Materials ------------------------------------------------------------
  const earthWallMat = new THREE.MeshStandardMaterial({
    color: '#9c8369',
    normalMap: stoneTex.normalMap,
    roughnessMap: stoneTex.roughnessMap,
    roughness: 0.9,
    metalness: 0.02,
  });
  const northRoofMat = new THREE.MeshStandardMaterial({
    color: '#4f5752',
    normalMap: roofTex.normalMap,
    roughness: 0.66,
    metalness: 0.32,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: '#8f6a47',
    normalMap: cedarTex.normalMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const alumMat = new THREE.MeshStandardMaterial({
    color: '#cfd7df',
    roughness: 0.28,
    metalness: 0.78,
  });
  const thermalBarrelMat = new THREE.MeshStandardMaterial({
    color: '#20262c',
    roughness: 0.42,
    metalness: 0.24,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#e0f3fa',
    transparent: true,
    opacity: 0.32,
    roughness: 0.12,
    metalness: 0.08,
    clearcoat: 0.6,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- 1. Always-Visible Frame: Ridge Beam, Timber Rafters & Thermal Mass Rail
  const bays = widthM >= 6 ? Math.max(2, Math.round(widthM / 3.2)) : 1;
  for (let i = 0; i <= bays; i++) {
    const px = -halfW + mullionW / 2 + (i / bays) * (widthM - mullionW);
    addBox(frame, mullionW, northEaveH, mullionW, px, northEaveH / 2, -halfD + northWallT * 0.5, timberMat);
    addBox(frame, mullionW, southEaveH, mullionW, px, southEaveH / 2, halfD - mullionW / 2, alumMat);
    const northPt = new THREE.Vector3(px, northEaveH, -halfD + northWallT * 0.3);
    const ridgePt = new THREE.Vector3(px, H - mullionW * 0.5, ridgeZ);
    const southPt = new THREE.Vector3(px, southEaveH, halfD - mullionW * 0.5);
    addStrut(frame, northPt, ridgePt, mullionW * 0.45, timberMat);
    addStrut(frame, ridgePt, southPt, mullionW * 0.42, alumMat);
  }
  addBox(frame, widthM, mullionW * 1.1, mullionW * 1.1, 0, H - mullionW * 0.55, ridgeZ, timberMat);

  // Black thermal water-mass sill rail hugging north interior edge ONLY
  if (scale >= 0.45 && depthM >= 2.0) {
    const tankR = Math.min(0.24, depthM * 0.08);
    const tankZ = -halfD + northWallT + tankR + 0.04;
    const count = Math.max(2, Math.floor((widthM - 0.8) / 1.4));
    for (let t = 0; t < count; t++) {
      const tx = -halfW + 0.55 + (t + 0.5) * ((widthM - 1.1) / count);
      addCylinder(frame, tankR, tankR, Math.min(0.85, H * 0.35), 14, tx, Math.min(0.85, H * 0.35) / 2, tankZ, thermalBarrelMat);
    }
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  // Thick insulated rammed-earth / masonry north thermal wall
  addBox(wallNorth, widthM, northEaveH, northWallT, 0, northEaveH / 2, -halfD + northWallT / 2, earthWallMat, { tilesPerMeter: 0.4 });

  // South low sill + steep glazed wall
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, southSillH, halfD, wallT, earthWallMat, earthWallMat, 0.5, 0.5);
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, southSillH, southEaveH, halfD, wallT * 0.5, glassMat, glassMat, 0.5, 0.5);

  // Tapered end walls matching passive solar asymmetric profile (west has timber door)
  const addEndProfile = (parent: THREE.Object3D, x: number, faceDir: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-halfD, 0);
    shape.lineTo(halfD, 0);
    shape.lineTo(halfD, southEaveH);
    shape.lineTo(ridgeZ, H - 0.01);
    shape.lineTo(-halfD, northEaveH);
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const mesh = new THREE.Mesh(geo, earthWallMat);
    mesh.position.set(x, 0, 0);
    mesh.rotation.y = faceDir > 0 ? Math.PI / 2 : -Math.PI / 2;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  };
  addEndProfile(wallEast, halfW - wallT * 0.5, 1);
  addEndProfile(wallWest, -halfW + wallT * 0.5, -1);

  // West timber entry door inset on outer end wall
  if (scale >= 0.45 && depthM >= 2.2) {
    const dW = Math.min(0.95, depthM * 0.25);
    const dH = Math.min(northEaveH * 0.78, 2.05);
    addBox(wallWest, wallT + 0.02, dH, dW, -halfW + wallT * 0.5, dH / 2, -halfD * 0.2, timberMat);
  }

  // --- 3. Asymmetric Roof (Opaque Insulated North + Clear Glazed South) -----
  const northDz = ridgeZ - (-halfD);
  const northDy = H - northEaveH;
  const northLen = Math.hypot(northDz, northDy);
  const northAng = Math.atan2(northDy, Math.max(0.05, northDz));
  addPlane(roof, widthM, northLen, 0, (northEaveH + H) / 2, (-halfD + ridgeZ) / 2, northRoofMat, {
    rotX: -Math.PI / 2 - northAng,
    tilesPerMeter: 0.35,
  });

  const southDz = halfD - ridgeZ;
  const southDy = H - southEaveH;
  const southLen = Math.hypot(southDz, southDy);
  const southAng = Math.atan2(southDy, Math.max(0.05, southDz));
  addPlane(roof, widthM, southLen, 0, (southEaveH + H) / 2, (ridgeZ + halfD) / 2, glassMat, {
    rotX: -Math.PI / 2 + southAng,
    tilesPerMeter: 0.4,
  });

  return asm.root;
}
