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
import { getPbrTextureSet } from '@/three/pbrAssets';
import { attachGlazingWeatherShader, attachStructureWeatherShader } from '@/three/weatherSurface';
import {
  addBox,
  addPlane,
  addCylinder,
  createShellAssembly,
  mergeShellAssembly,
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
  const cedar = getPbrTextureSet('cedar', 1, 1);
  const cedarMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#a06a3f',
      normalMap: cedar.normalMap,
      roughness: 0.84,
      metalness: 0.02,
      envMapIntensity: 0.40,
    }),
    { porosity: 0.85, snowCapScale: 0.9, cacheId: 'coldframe-cedar' },
  );
  const cedarDarkMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#7c4e2c',
      normalMap: cedar.normalMap,
      roughness: 0.80,
      metalness: 0.03,
      envMapIntensity: 0.45,
    }),
    { porosity: 0.85, snowCapScale: 0.9, cacheId: 'coldframe-cedar-dark' },
  );
  const hardwareMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#3f4650',
      roughness: 0.36,
      metalness: 0.82,
      envMapIntensity: 1.1,
    }),
    { porosity: 0.2, snowCapScale: 0.5, cacheId: 'coldframe-hw' },
  );
  const aluTrimMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#cfd6de',
      roughness: 0.32,
      metalness: 0.72,
    }),
    { porosity: 0.18, snowCapScale: 0.65, cacheId: 'coldframe-alu' },
  );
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
    // Two post halves meet on a 45-degree miter, with a narrow shadow seam.
    for (const sz of [-1, 1]) {
      const h = sz < 0 ? backH : frontH;
      for (const side of [-1, 1]) {
        const outline = new THREE.Shape();
        outline.moveTo(0, 0);
        outline.lineTo(postSz, 0);
        outline.lineTo(postSz, postSz - 0.001);
        outline.closePath();
        const part = new THREE.ExtrudeGeometry(outline, { depth: h, bevelEnabled: false });
        part.rotateX(-Math.PI / 2);
        const post = new THREE.Mesh(part, side > 0 ? cedarMat : cedarDarkMat);
        post.scale.set(-sx * side, 1, sz * side);
        post.position.set(sx * (halfW - (side < 0 ? postSz : 0)), 0, sz * (halfD - (side < 0 ? postSz : 0)));
        post.castShadow = post.receiveShadow = true;
        frame.add(post);
      }
      addBox(frame, 0.008, 0.035, 0.068, sx * (halfW + 0.002), h * 0.72, sz * (halfD - 0.032), hardwareMat);
    }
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
    addBox(wallNorth, widthM - 2 * postSz, backPlankH - 0.005, plankT, 0, (i + 0.5) * backPlankH, -halfD + plankT / 2, i % 2 === 0 ? cedarMat : cedarDarkMat);
  }

  // Front wall (+Z, stacked horizontal cedar planks)
  const frontPlanks = 2;
  const frontPlankH = frontH / frontPlanks;
  for (let i = 0; i < frontPlanks; i++) {
    addBox(wallSouth, widthM - 2 * postSz, frontPlankH - 0.005, plankT, 0, (i + 0.5) * frontPlankH, halfD - plankT / 2, i % 2 === 0 ? cedarMat : cedarDarkMat);
  }

  // Sloped East (+X) and West (-X) trapezoidal cedar walls
  const insetRise = postSz * (backH - frontH) / depthM;
  const eastMesh = makeSlopedSideWall(depthM - 2 * postSz, frontH + insetRise, backH - insetRise, plankT, cedarMat);
  eastMesh.position.set(halfW - plankT / 2, 0, 0);
  wallEast.add(eastMesh);

  const westMesh = eastMesh.clone();
  westMesh.position.set(-halfW + plankT / 2, 0, 0);
  wallWest.add(westMesh);
  for (const sign of [-1, 1]) {
    const wall = sign > 0 ? wallEast : wallWest;
    addBox(wall, 0.003, 0.005, depthM - 2 * postSz, sign * halfW, frontH / 2, 0, cedarDarkMat);
  }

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
  // Channel flanges lap both faces of the glazing.
  for (const sign of [-1, 1]) {
    const x = sign * (halfW - sashW + 0.004);
    const z = lidCenterZ + sign * (lidCenterZ - sashW + 0.004);
    for (const y of [0.003, sashT - 0.003]) {
      addBox(lidPivot, 0.024, 0.006, lidLen - sashW, x, y, lidCenterZ, aluTrimMat);
      addBox(lidPivot, widthM - 2 * sashW, 0.006, 0.024, 0, y, z, aluTrimMat);
    }
    addBox(lidPivot, 0.005, sashT, lidLen - sashW, x - sign * 0.007, sashT / 2, lidCenterZ, aluTrimMat);
    addBox(lidPivot, widthM - 2 * sashW, sashT, 0.005, 0, sashT / 2, z - sign * 0.007, aluTrimMat);
    const hx = sign * Math.min(halfW * 0.62, halfW - 0.18);
    addCylinder(lidPivot, 0.016, 0.016, 0.078, 16, hx, 0.014, 0, aluTrimMat, { rotZ: Math.PI / 2 });
    addBox(lidPivot, 0.032, 0.006, 0.14, hx, sashT + 0.002, 0.07, hardwareMat);
    for (const dz of [0.04, 0.12]) addCylinder(lidPivot, 0.005, 0.005, 0.004, 8, hx, sashT + 0.006, dz, aluTrimMat);
    addBox(lidPivot, 0.012, 0.016, 0.016, sign * 0.06, sashT + 0.007, lidLen - sashW / 2, hardwareMat);
  }
  const flutes = Math.min(96, Math.ceil(widthM / 0.029));
  for (let i = 1; i < flutes; i++) {
    const x = (i / flutes - 0.5) * (widthM - 2 * sashW);
    addBox(lidPivot, 0.002, 0.012, lidLen - 2 * sashW, x, sashT / 2, lidCenterZ, polycarbMat, { castShadow: false });
  }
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

  // Transform the contact point from the sash, including its change in Z.
  // The arm outline runs along local Y from the wall pivot to that point.
  lidPivot.updateMatrix();
  for (const sign of [-1, 1]) {
    const x = sign * (halfW - plankT - 0.004);
    const base = new THREE.Vector3(x, backH - (backH - frontH) * 0.66 - 0.035, depthM * 0.66 - halfD);
    const tip = new THREE.Vector3(x, 0, lidLen * 0.81).applyMatrix4(lidPivot.matrix);
    const delta = tip.clone().sub(base);
    const length = delta.length();
    const arm = new THREE.Shape();
    arm.moveTo(-0.012, 0);
    arm.lineTo(0.012, 0);
    for (const fraction of [0.35, 0.55, 0.75]) {
      const y = fraction * length;
      arm.lineTo(0.012, y - 0.006);
      arm.lineTo(0.002, y);
      arm.lineTo(0.012, y + 0.004);
    }
    arm.lineTo(0.012, length);
    arm.lineTo(-0.012, length);
    arm.closePath();
    const geo = new THREE.ExtrudeGeometry(arm, { depth: 0.006, bevelEnabled: false });
    geo.translate(0, 0, -0.003);
    geo.rotateY(Math.PI / 2);
    const prop = new THREE.Mesh(geo, aluTrimMat);
    prop.position.copy(base);
    prop.rotation.x = Math.atan2(delta.z, delta.y);
    roof.add(prop);
    for (const pt of [base, tip]) {
      addCylinder(roof, 0.009, 0.009, 0.026, 12, pt.x, pt.y, pt.z, hardwareMat, { rotZ: Math.PI / 2 });
    }
  }
  mergeShellAssembly(asm);
  return root;
}
