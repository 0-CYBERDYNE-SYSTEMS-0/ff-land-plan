/**
 * Architectural PBR Open-Air Shade / Lath House Shell.
 *
 * Features:
 * - Cedar & galvanized post-and-beam nursery frame inside `frame`.
 * - Semi-transparent dark-green 50% shade-cloth roof slats in `roof`.
 * - Breathable perimeter windbreak shade screens on all 4 walls with an open
 *   south entrance archway.
 * - Zero center floor obstructions; exact `widthM × depthM × heightM` bounds.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import {
  addBox,
  addPlane,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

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
  const shadeClothMat = new THREE.MeshStandardMaterial({
    color: '#234a2e',
    transparent: true,
    opacity: 0.56,
    roughness: 0.92,
    metalness: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const windbreakMat = new THREE.MeshStandardMaterial({
    color: '#1e3e27',
    transparent: true,
    opacity: 0.44,
    roughness: 0.94,
    metalness: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // --- 1. Always-Visible Frame: Cedar Posts, Beams & Galvanized Brackets ----
  const postCols = widthM >= 6 ? Math.max(2, Math.round(widthM / 3.3)) : 1;
  const postRows = depthM >= 5 ? Math.max(2, Math.round(depthM / 3.0)) : 1;

  for (let i = 0; i <= postCols; i++) {
    const px = -halfW + postW / 2 + (i / postCols) * (widthM - postW);
    for (const sz of [-1, 1]) {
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

  // --- 2. Cutaway Windbreak Shade Screens (Open South Archway) --------------
  const screenH = Math.max(0.2, eaveY - 0.04);
  const screenY = screenH / 2 + 0.02;
  addPlane(wallNorth, widthM - postW, screenH, 0, screenY, -halfD + postW * 0.4, windbreakMat);
  addPlane(wallEast, depthM - postW, screenH, halfW - postW * 0.4, screenY, 0, windbreakMat, { rotY: Math.PI / 2 });
  addPlane(wallWest, depthM - postW, screenH, -halfW + postW * 0.4, screenY, 0, windbreakMat, { rotY: -Math.PI / 2 });

  const sideW = Math.max(0, halfW - doorW / 2 - postW * 0.5);
  if (sideW > 0.05) {
    addPlane(wallSouth, sideW, screenH, -doorW / 2 - sideW / 2, screenY, halfD - postW * 0.4, windbreakMat);
    addPlane(wallSouth, sideW, screenH, doorW / 2 + sideW / 2, screenY, halfD - postW * 0.4, windbreakMat);
  }
  // South archway wooden header trim
  addBox(wallSouth, doorW, 0.06 * (0.5 + 0.5 * scale), postW * 0.9, 0, Math.min(eaveY - 0.05, 2.2), halfD - postW / 2, cedarMat);

  // --- 3. Semi-Transparent 50% Shade-Cloth Roof Slats (top flush at y = H) --
  const slatCount = Math.max(4, Math.min(18, Math.round(depthM / 0.55)));
  const slatD = (depthM / slatCount) * 0.62;
  for (let s = 0; s < slatCount; s++) {
    const sz = -halfD + ((s + 0.5) / slatCount) * depthM;
    addBox(roof, widthM - postW * 0.2, 0.016, slatD, 0, H - 0.008, sz, shadeClothMat, { castShadow: false });
  }
  // Continuous airy upper shade mesh veil
  addPlane(roof, widthM, depthM, 0, H - 0.002, 0, windbreakMat, { rotX: -Math.PI / 2 });

  return asm.root;
}
