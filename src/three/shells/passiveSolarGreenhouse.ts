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
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchPassiveSolarGreenhouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 3.2, 1.4);
  const asm = createShellAssembly('arch:passive-solar-greenhouse', spec, H, 'west');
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
    side: THREE.DoubleSide,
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
    roughness: 0.72,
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

  // 55-gallon drums with rolled chimes, stiffening hoops and offset bungs.
  if (depthM >= 2.4 && widthM >= 1.6) {
    const z = -halfD + northWallT + 0.31;
    const count = Math.min(80, Math.floor((widthM - 0.4) / 0.61));
    for (let i = 0; i < count; i++) {
      const x = (i - (count - 1) / 2) * 0.61;
      addCylinder(frame, 0.286, 0.286, 0.88, 32, x, 0.44, z, thermalBarrelMat);
      for (const y of [0.012, 0.29, 0.59, 0.873]) {
        addCylinder(frame, 0.296, 0.296, 0.022, 32, x, y, z, thermalBarrelMat);
      }
      addCylinder(frame, 0.032, 0.032, 0.02, 12, x + 0.18, 0.89, z, alumMat);
    }
  }

  const bounce = new THREE.MeshStandardMaterial({ color: '#faf8ed', roughness: 0.78 });
  addPlane(wallNorth, widthM, northEaveH * 0.57, 0, northEaveH * 0.715, -halfD + northWallT + 0.003, bounce);
  // --- 2. Cutaway Walls -----------------------------------------------------
  // Thick insulated rammed-earth / masonry north thermal wall
  addBox(wallNorth, widthM, northEaveH, northWallT, 0, northEaveH / 2, -halfD + northWallT / 2, earthWallMat, { tilesPerMeter: 0.4 });

  // South low sill + steep glazed wall
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, 0, southSillH, halfD, wallT, earthWallMat, earthWallMat, 0.5, 0.5);
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, southSillH, southEaveH, halfD, wallT * 0.5, glassMat, glassMat, 0.5, 0.5);

  // Both ends use local X = world Z. Trace the opening into the bottom
  // boundary so the threshold has no coincident triangles.
  const entry = widthM >= 1.5 && depthM >= 2.2;
  const jamb = Math.min(0.55, depthM * 0.18);
  const lintel = Math.min(2.1, H - (H - southEaveH) * (jamb + 0.07 - ridgeZ) / (halfD - ridgeZ) - 0.1);
  const ventW = Math.min(0.84, depthM * 0.22);
  const ventY = H * 0.78;
  const ventH = H * 0.14;
  const gableMat = earthWallMat.clone();
  gableMat.side = THREE.DoubleSide;
  const addEndProfile = (parent: THREE.Group, x: number) => {
    const shape = new THREE.Shape();
    shape.moveTo(-halfD, 0);
    if (x < 0 && entry) {
      shape.lineTo(-jamb, 0);
      shape.lineTo(-jamb, lintel);
      shape.lineTo(jamb, lintel);
      shape.lineTo(jamb, 0);
    }
    shape.lineTo(halfD, 0);
    shape.lineTo(halfD, southEaveH);
    shape.lineTo(ridgeZ, H);
    shape.lineTo(-halfD, northEaveH);
    shape.closePath();
    if (x > 0 && depthM >= 2) {
      const cut = new THREE.Path();
      cut.moveTo(ridgeZ - ventW / 2, ventY - ventH / 2);
      cut.lineTo(ridgeZ - ventW / 2, ventY + ventH / 2);
      cut.lineTo(ridgeZ + ventW / 2, ventY + ventH / 2);
      cut.lineTo(ridgeZ + ventW / 2, ventY - ventH / 2);
      cut.closePath();
      shape.holes.push(cut);
    }
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), gableMat);
    mesh.position.x = x;
    mesh.rotation.y = -Math.PI / 2;
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
  };
  const endX = halfW - wallT / 2;
  addEndProfile(wallEast, endX);
  addEndProfile(wallWest, -endX);

  if (entry) {
    for (const side of [-1, 1]) {
      addBox(wallWest, wallT, lintel, 0.06, -endX, lintel / 2, side * (jamb + 0.03), timberMat);
    }
    addBox(wallWest, wallT, 0.06, 2 * jamb + 0.12, -endX, lintel + 0.03, 0, timberMat);
    // Inward swing, parked perpendicular to the opening against the south jamb.
    addBox(wallWest, jamb * 2, lintel - 0.03, 0.062, -halfW + wallT + jamb, lintel / 2, jamb + 0.03, timberMat);
    addBox(wallWest, jamb * 2 - 0.1, lintel - 0.14, 0.065, -halfW + wallT + jamb, lintel / 2, jamb + 0.03, bounce);
    addBox(wallWest, 0.035, 0.21, 0.11, -halfW + 2 * jamb - 0.07, lintel / 2, jamb + 0.03, alumMat);
  }
  if (depthM >= 2) {
    for (const side of [-1, 1]) {
      addBox(wallEast, wallT, ventH, 0.026, endX, ventY, ridgeZ + side * ventW / 2, thermalBarrelMat);
      addBox(wallEast, wallT, 0.026, ventW + 0.026, endX, ventY + side * ventH / 2, ridgeZ, thermalBarrelMat);
    }
    for (let i = -2; i <= 2; i++) {
      addBox(wallEast, 0.064, 0.012, ventW, endX, ventY + i * H * 0.026, ridgeZ, alumMat, { rotZ: -0.55 });
    }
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

  const ribs = Math.min(120, Math.ceil(widthM / 0.12));
  for (let i = 1; i < ribs; i++) {
    const x = -halfW + i * widthM / ribs;
    const cap = i % 6 === 0;
    addBox(roof, cap ? 0.032 : 0.004, cap ? 0.025 : 0.012, southLen,
      x, (southEaveH + H) / 2, (ridgeZ + halfD) / 2, cap ? alumMat : glassMat, { rotX: southAng });
  }
  addBox(roof, widthM, 0.038, 0.115, 0, H, ridgeZ, alumMat);
  addBox(roof, widthM, 0.058, 0.045, 0, southEaveH, halfD - 0.021, alumMat);
  addBox(roof, widthM, 0.012, 0.036, 0, southEaveH - 0.03, halfD, alumMat);
  mergeShellAssembly(asm);
  return asm.root;
}
