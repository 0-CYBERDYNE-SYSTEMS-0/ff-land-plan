/**
 * Architectural PBR Open-Air Shade / Lath House Shell.
 *
 * Features:
 * - Cedar & galvanized post-and-beam nursery frame inside `frame`.
 * - Semi-transparent dark-green 50% shade-cloth roof panels in `roof`.
 * - Breathable perimeter windbreak shade screens on all 4 walls with an open
 *   south entrance archway.
 * - Zero center floor obstructions; exact `widthM × depthM × heightM` bounds.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import {
  addBox,
  addPlane,
  addStrut,
  addCylinder,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

let cachedShadeKnitAlpha: THREE.DataTexture | null = null;
function getShadeKnitAlphaMap(): THREE.DataTexture {
  if (cachedShadeKnitAlpha) return cachedShadeKnitAlpha;
  // High-contrast 50–60% knitted HDPE raschel weave so shade cloth reads unmistakably
  // from both close-up and 3/4 exterior views without mipmapping into faint haze.
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const lockStitch = y % 8 < 3;
      const diagA = (x + y) % 8 < 3;
      const diagB = (x + (size - y)) % 8 < 2;
      const isStrand = lockStitch || diagA || diagB;
      // Leave open pores around 38% (gap=48) so knit reads dense and woven like real 50% shade cloth
      const v = isStrand ? 255 : 48;
      const idx = (y * size + x) * 4;
      data[idx + 0] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  const map = new THREE.DataTexture(data, size, size);
  map.colorSpace = THREE.NoColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  cachedShadeKnitAlpha = map;
  return map;
}

export function makeArchShadeHouseShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.8, 1.2);
  const asm = createShellAssembly('arch:shade-house', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const cedarTex = getPbrTextureSet('cedar', 1, 1);

  const postW = 0.11 * (0.45 + 0.55 * scale);
  const beamH = 0.14 * (0.45 + 0.55 * scale);
  const eaveY = H - beamH;
  const doorW = Math.min(1.6, Math.max(0.24, widthM * 0.28));

  // --- Materials ------------------------------------------------------------
  const cedarMat = new THREE.MeshStandardMaterial({
    color: '#9c734b',
    normalMap: cedarTex.normalMap,
    roughnessMap: cedarTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.02,
  });
  const bracketMat = new THREE.MeshStandardMaterial({
    color: '#8e9aa4',
    roughness: 0.36,
    metalness: 0.78,
  });
  const brass = new THREE.MeshStandardMaterial({ color: '#c8954f', metalness: 0.72, roughness: 0.36 });
  const hem = new THREE.MeshStandardMaterial({ color: '#141d1a', roughness: 0.88, metalness: 0.04 });
  const seamWireMat = new THREE.MeshStandardMaterial({ color: '#78847c', roughness: 0.42, metalness: 0.58 });
  // One shared knitted HDPE cloth material per shell; UVs are scaled to world meters
  // (10 repeats/m ≈ 10 cm stitch-band rhythm) so every screen batches cleanly in 1 draw!
  const shadeClothMat = new THREE.MeshStandardMaterial({
    color: '#1b352b',
    alphaMap: getShadeKnitAlphaMap(),
    transparent: true,
    opacity: 0.90,
    roughness: 0.80,
    metalness: 0.06,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const knitTilesPerM = 10;

  // --- 1. Always-Visible Frame: Cedar Posts, Beams & Galvanized Brackets ----
  const postCols = widthM >= 6 ? Math.max(2, Math.round(widthM / 3.3)) : 1;
  const postRows = depthM >= 5 ? Math.max(2, Math.round(depthM / 3.0)) : 1;

  for (let i = 0; i <= postCols; i++) {
    const px = -halfW + postW / 2 + (i / postCols) * (widthM - postW);
    for (const sz of [-1, 1]) {
      if (sz > 0 && Math.abs(px) < doorW / 2 + postW * 1.5) continue;
      const pz = sz * (halfD - postW / 2);
      addBox(frame, postW, eaveY, postW, px, eaveY / 2, pz, cedarMat);
      addBox(frame, postW + 0.02, 0.08 * (0.5 + 0.5 * scale), postW + 0.02, px, 0.04 * (0.5 + 0.5 * scale), pz, bracketMat);
    }
    // Cross tie-beam spanning north-south
    addBox(frame, postW * 0.8, beamH * 0.7, Math.max(0.1, depthM - postW), px, eaveY + beamH * 0.35, 0, cedarMat);
  }
  for (let j = 1; j < postRows; j++) {
    const pz = -halfD + (j / postRows) * depthM;
    for (const sx of [-1, 1]) {
      addBox(frame, postW, eaveY, postW, sx * (halfW - postW / 2), eaveY / 2, pz, cedarMat);
    }
  }
  // Perimeter top ring beams
  addBox(frame, widthM, beamH, postW, 0, eaveY + beamH / 2, -halfD + postW / 2, cedarMat);
  addBox(frame, widthM, beamH, postW, 0, eaveY + beamH / 2, halfD - postW / 2, cedarMat);
  addBox(frame, postW, beamH, depthM, -halfW + postW / 2, eaveY + beamH / 2, 0, cedarMat);
  addBox(frame, postW, beamH, depthM, halfW - postW / 2, eaveY + beamH / 2, 0, cedarMat);

  // Each screen owns its edge tape so cutaway never leaves a loose hem.
  const stitching = new THREE.LineDashedMaterial({ color: '#818879', dashSize: 0.009, gapSize: 0.006 });
  const screenH = eaveY * 0.58;
  const band = (parent: THREE.Group, length: number, x: number, z: number, angle: number) => {
    const panel = new THREE.Group();
    panel.position.set(x, eaveY - screenH / 2, z);
    panel.rotation.y = angle;
    parent.add(panel);
    addPlane(panel, length, screenH, 0, 0, 0, shadeClothMat, { tilesPerMeter: knitTilesPerM });
    for (const sign of [-1, 1]) {
      addBox(panel, length, 0.048, 0.011, 0, sign * (screenH / 2 - 0.024), 0, hem);
      addBox(panel, 0.038, screenH, 0.011, sign * (length / 2 - 0.019), 0, 0, hem);
    }
    // Crisp tension wire hem along the bottom drop edge (batches cleanly with seamWireMat)
    addBox(panel, length, 0.008, 0.014, 0, -screenH / 2 + 0.040, 0, seamWireMat, { castShadow: false });
    for (const face of [-1, 1]) {
      const edge = -screenH / 2 + 0.033;
      const seam = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-length / 2, edge, face * 0.007),
        new THREE.Vector3(length / 2, edge, face * 0.007),
      ]);
      const thread = new THREE.Line(seam, stitching).computeLineDistances();
      // Decorative thread must not intercept doorway picks (default line tolerance is 1 m).
      thread.raycast = () => {};
      panel.add(thread);
    }
    const studs = Math.min(20, Math.ceil(length / 0.65));
    for (let i = 0; i <= studs; i++) {
      const px = (i / studs - 0.5) * (length - 0.04);
      addCylinder(panel, 0.012, 0.012, 0.015, 12, px, -screenH / 2 + 0.022, 0, brass, { rotX: Math.PI / 2 });
    }
  };
  band(wallNorth, widthM - postW, 0, -halfD + postW / 2, 0);
  band(wallEast, depthM - postW, halfW - postW / 2, 0, Math.PI / 2);
  band(wallWest, depthM - postW, -halfW + postW / 2, 0, Math.PI / 2);
  const south = halfD - postW / 2;
  const sideW = halfW - doorW / 2 - postW;
  for (const sign of [-1, 1]) {
    if (sideW > 0.06) band(wallSouth, sideW, sign * (doorW / 2 + postW + sideW / 2), south, 0);
    const x = sign * (doorW + postW) / 2;
    addBox(frame, postW, eaveY, postW, x, eaveY / 2, south, cedarMat);
    if (sideW > 0.6) {
      addBox(frame, 0.085, 0.79, 0.085, x + sign * 0.27, eaveY - 0.27, south, cedarMat, { rotZ: -sign * Math.PI / 4 });
    }
  }
  addBox(wallSouth, doorW, 0.085, postW, 0, Math.min(eaveY - 0.043, 2.3), south, cedarMat);

  addPlane(roof, widthM, depthM, 0, H, 0, shadeClothMat, { rotX: -Math.PI / 2, tilesPerMeter: knitTilesPerM });
  for (const sign of [-1, 1]) {
    addBox(roof, widthM, 0.010, 0.068, 0, H, sign * (halfD - 0.034), hem);
  }
  const wires = Math.min(40, Math.ceil(widthM / 0.75));
  for (let i = 0; i <= wires; i++) {
    const x = (i / wires - 0.5) * (widthM - 0.05);
    addStrut(roof, new THREE.Vector3(x, H - 0.01, -south), new THREE.Vector3(x, H - 0.01, south), 0.005, bracketMat);
    if (i % 3 === 0 || i === wires) addBox(roof, 0.055, 0.010, depthM, x, H, 0, hem);
  }
  // Cross seam reinforcement tapes across shade canopy
  const crossSeams = Math.max(1, Math.round(depthM / 2.4));
  for (let j = 1; j < crossSeams; j++) {
    const z = -halfD + (j / crossSeams) * depthM;
    addBox(roof, widthM, 0.009, 0.048, 0, H - 0.002, z, hem);
  }

  if (scale >= 0.65) {
    const z = -depthM * 0.23;
    const y = eaveY - 0.19;
    addCylinder(frame, 0.018, 0.018, widthM - postW, 16, 0, y, z, bracketMat, { rotZ: Math.PI / 2 });
    for (const sign of [-1, 1]) {
      addBox(frame, 0.018, 0.2, 0.018, sign * (halfW - postW / 2), y + 0.1, z, bracketMat);
      const n = Math.min(12, Math.ceil(widthM / 3));
      for (let i = 0; i < n; i++) {
        const x = sign * widthM * (0.14 + 0.25 * (i + 0.5) / n);
        addCylinder(frame, 0.024, 0.011, 0.057, 6, x, y - 0.034, z, brass);
      }
    }
  }
  mergeShellAssembly(asm);
  return asm.root;
}
