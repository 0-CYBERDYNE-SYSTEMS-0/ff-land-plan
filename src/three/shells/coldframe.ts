/**
 * Architectural PBR Mitered Cedar Cold Frame Shell.
 *
 * Features:
 * - Warm mitered cedar timber box sloping from 0.35 m front (+Z) to 0.55 m back (-Z).
 * - Corner cedar posts with matte iron L-brackets & rear heavy strap hinges.
 * - True sloped trapezoidal cedar side walls (`ExtrudeGeometry` — zero voxel stair-steps).
 * - Hinged twin-wall polycarbonate glazing lid framed in mitered cedar/aluminum
 *   and propped slightly open on thin steel notched vent arms.
 * - ZERO floor slab covering `ground.ts`.
 */
import * as THREE from 'three';
import { attachGlazingWeatherShader } from '@/three/weatherSurface';
import {
  addBox,
  addPlane,
  addStrut,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

/** Extrude a true sloped trapezoidal cedar side wall (backH at -halfD down to frontH at +halfD). */
function makeSlopedSideWall(
  depthM: number,
  frontH: number,
  backH: number,
  thickness: number,
  mat: THREE.Material,
): THREE.Mesh {
  const halfD = depthM / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-halfD, 0);
  shape.lineTo(halfD, 0);
  shape.lineTo(halfD, frontH);
  shape.lineTo(-halfD, backH);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  // ExtrudeGeometry builds in XY (+X along depthM, +Y upward) and extrudes along +Z.
  // Rotate -PI/2 around Y so local X maps to +Z and thickness maps along -X/+X cleanly centered.
  geo.translate(0, 0, -thickness / 2);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function makeArchColdFrameShell(spec: ShellSpec): THREE.Group {
  const backH = resolveShellHeight(spec, 0.55, 0.34);
  const frontH = Math.max(0.22, backH * 0.64);
  const asm = createShellAssembly('arch:cold-frame', spec, backH, 'south');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;

  const plankT = 0.036 * (0.7 + 0.3 * scale);
  const postSz = 0.052 * (0.7 + 0.3 * scale);

  // --- Calibrated PBR Materials ---------------------------------------------
  const cedarMat = new THREE.MeshStandardMaterial({
    color: '#a06a3f',
    roughness: 0.84,
    metalness: 0.02,
    envMapIntensity: 0.40,
  });
  const cedarDarkMat = new THREE.MeshStandardMaterial({
    color: '#7c4e2c',
    roughness: 0.80,
    metalness: 0.03,
    envMapIntensity: 0.45,
  });
  const hardwareMat = new THREE.MeshStandardMaterial({
    color: '#3f4650',
    roughness: 0.36,
    metalness: 0.82,
    envMapIntensity: 1.1,
  });
  const aluTrimMat = new THREE.MeshStandardMaterial({
    color: '#cfd6de',
    roughness: 0.32,
    metalness: 0.72,
  });
  const polycarbMat = attachGlazingWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#dcf1fa',
      transparent: true,
      opacity: 0.28,
      roughness: 0.09,
      metalness: 0.14,
      envMapIntensity: 1.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    { isPoly: true, cacheId: 'shell-coldframe' },
  );

  // --- 1. Corner Posts, Iron Brackets & Hinges (`frame`) --------------------
  for (const sx of [-1, 1]) {
    const px = sx * (halfW - postSz / 2);
    // Tall rear corner posts (-Z) & lower front corner posts (+Z)
    addBox(frame, postSz, backH, postSz, px, backH / 2, -halfD + postSz / 2, cedarDarkMat);
    addBox(frame, postSz, frontH, postSz, px, frontH / 2, halfD - postSz / 2, cedarDarkMat);
    // Matte iron exterior corner L-brackets
    addBox(frame, 0.06, 0.035, 0.008, px - sx * 0.01, backH * 0.72, -halfD - 0.002, hardwareMat);
    addBox(frame, 0.06, 0.035, 0.008, px - sx * 0.01, frontH * 0.72, halfD + 0.002, hardwareMat);
    // Rear heavy strap hinges mounted along the back ridge
    addBox(frame, 0.032, 0.055, 0.016, sx * Math.min(halfW * 0.62, halfW - 0.18), backH - 0.02, -halfD + 0.005, hardwareMat);
  }

  // --- 2. Mitered Cedar Box Walls (`wallNorth`, `wallSouth`, `wallEast`, `wallWest`)
  // Back wall (-Z, stacked horizontal cedar planks)
  const backPlanks = 3;
  const backPlankH = backH / backPlanks;
  for (let i = 0; i < backPlanks; i++) {
    addBox(wallNorth, widthM - 0.01, backPlankH - 0.005, plankT, 0, (i + 0.5) * backPlankH, -halfD + plankT / 2, i % 2 === 0 ? cedarMat : cedarDarkMat);
  }

  // Front wall (+Z, stacked horizontal cedar planks)
  const frontPlanks = 2;
  const frontPlankH = frontH / frontPlanks;
  for (let i = 0; i < frontPlanks; i++) {
    addBox(wallSouth, widthM - 0.01, frontPlankH - 0.005, plankT, 0, (i + 0.5) * frontPlankH, halfD - plankT / 2, i % 2 === 0 ? cedarMat : cedarDarkMat);
  }

  // Sloped East (+X) and West (-X) trapezoidal cedar walls
  const eastMesh = makeSlopedSideWall(depthM, frontH, backH, plankT, cedarMat);
  eastMesh.position.set(halfW - plankT / 2, 0, 0);
  wallEast.add(eastMesh);

  const westMesh = makeSlopedSideWall(depthM, frontH, backH, plankT, cedarMat);
  westMesh.position.set(-halfW + plankT / 2, 0, 0);
  wallWest.add(westMesh);

  // --- 3. Hinged Twin-Wall Polycarbonate Lid Propped Slightly Open (`roof`) -
  const slopeAngle = Math.atan2(backH - frontH, depthM);
  const lidLen = Math.hypot(depthM, backH - frontH);
  // Prop lid open ~5° for ventilation while keeping peak neatly bounded
  const ventOpenRad = Math.min(slopeAngle * 0.45, 0.09);
  const lidAngle = slopeAngle - ventOpenRad;

  const lidPivot = new THREE.Group();
  lidPivot.position.set(0, backH, -halfD);
  lidPivot.rotation.x = lidAngle;

  const sashT = 0.026;
  const sashW = 0.045;
  const lidCenterZ = lidLen / 2;

  // Mitered cedar + aluminum glazing sash frame
  addBox(lidPivot, widthM, sashT, sashW, 0, sashT / 2, sashW / 2, cedarDarkMat);
  addBox(lidPivot, widthM, sashT, sashW, 0, sashT / 2, lidLen - sashW / 2, cedarDarkMat);
  addBox(lidPivot, sashW, sashT, lidLen, -halfW + sashW / 2, sashT / 2, lidCenterZ, cedarDarkMat);
  addBox(lidPivot, sashW, sashT, lidLen, halfW - sashW / 2, sashT / 2, lidCenterZ, cedarDarkMat);
  // Central aluminum mullion dividing twin glazing panes
  const mullions = widthM >= 1.4 ? Math.max(1, Math.round(widthM / 0.9) - 1) : 1;
  for (let m = 1; m <= mullions; m++) {
    const mx = -halfW + (m / (mullions + 1)) * widthM;
    addBox(lidPivot, 0.024, sashT * 0.9, lidLen - sashW * 1.5, mx, sashT / 2, lidCenterZ, aluTrimMat);
  }
  // Clear twin-wall polycarbonate glazing sheet
  addPlane(lidPivot, widthM - sashW * 1.6, lidLen - sashW * 1.6, 0, sashT * 0.55, lidCenterZ, polycarbMat, { rotX: -Math.PI / 2 });
  // Front pull handle centered on lid front rail
  addBox(lidPivot, 0.14, 0.018, 0.024, 0, sashT + 0.014, lidLen - sashW * 0.5, hardwareMat);
  roof.add(lidPivot);

  // Two slender notched steel vent prop arms holding the slightly opened lid on the side walls
  const armFrac = 0.78;
  const armZ = -halfD + depthM * armFrac;
  const wallTopAtArm = backH - (backH - frontH) * armFrac;
  const lidYAtArm = backH - Math.sin(lidAngle) * (lidLen * armFrac);
  for (const sx of [-1, 1]) {
    const ax = sx * (halfW - plankT - 0.012);
    addStrut(roof, new THREE.Vector3(ax, wallTopAtArm - 0.02, armZ), new THREE.Vector3(ax, lidYAtArm, armZ), 0.0055, hardwareMat);
  }

  return root;
}
