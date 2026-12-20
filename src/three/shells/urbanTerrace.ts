/**
 * Architectural PBR Urban Rooftop / Terrace Shell.
 *
 * Features:
 * - Perimeter concrete parapet walls (~0.85 * H) with limestone coping caps &
 *   matte dark-steel safety guardrail top bars reaching exactly `H`.
 * - Perimeter corner drainage scuppers hugging outer corners.
 * - Minimal thin dark-steel corner pergola perimeter rail inside `roof`.
 * - Zero center floor obstructions; full 4-wall + roof cutaway contract.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import {
  addBox,
  addDoubleFaceWallPanel,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchUrbanTerraceShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 1.3, 0.85);
  const asm = createShellAssembly('arch:urban-terrace', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const concreteTex = getPbrTextureSet('concrete', 1, 1);

  const wallT = 0.14 * (0.35 + 0.65 * scale);
  const parapetH = H * 0.78;
  const copingH = Math.max(0.035, H * 0.05);
  const railH = Math.max(0.03, H - (parapetH + copingH));
  const railPostW = 0.04 * (0.5 + 0.5 * scale);

  // --- Materials ------------------------------------------------------------
  const parapetMat = new THREE.MeshStandardMaterial({
    color: '#8e9296',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.86,
    metalness: 0.03,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: '#c2c4be',
    roughness: 0.68,
    metalness: 0.04,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#2b3036',
    roughness: 0.38,
    metalness: 0.82,
    envMapIntensity: 0.95,
  });
  const scupperMat = new THREE.MeshStandardMaterial({
    color: '#4a525a',
    roughness: 0.42,
    metalness: 0.75,
  });

  // --- 1. Always-Visible Frame: Corner Anchor Posts & Drainage Scuppers -----
  const postW = 0.075 * (0.45 + 0.55 * scale);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, postW, H, postW, sx * (halfW - postW / 2), H / 2, sz * (halfD - postW / 2), darkSteelMat);
      if (scale >= 0.45) {
        addBox(frame, 0.14, 0.08, 0.04, sx * (halfW - 0.14), 0.06, sz * (halfD - wallT - 0.02), scupperMat);
      }
    }
  }

  // --- 2. Cutaway Perimeter Parapet Walls + Coping + Guardrail --------------
  const addParapetSide = (
    parent: THREE.Object3D,
    side: 'north' | 'south' | 'east' | 'west',
    len: number,
    outerCoord: number,
  ) => {
    addDoubleFaceWallPanel(parent, side, 0, len, 0, parapetH, outerCoord, wallT, parapetMat, parapetMat, 0.4, 0.4);
    const copingY = parapetH + copingH / 2;
    const railTopY = H - 0.02;
    if (side === 'north' || side === 'south') {
      const sign = side === 'north' ? 1 : -1;
      const cz = outerCoord + sign * (wallT / 2);
      addBox(parent, len, copingH, wallT + 0.02, 0, copingY, cz, copingMat);
      addBox(parent, len, 0.036, 0.045, 0, railTopY, cz, darkSteelMat);
      const posts = Math.max(1, Math.floor(len / 1.5));
      for (let i = 1; i < posts; i++) {
        addBox(parent, railPostW, Math.max(0.05, railH), railPostW, -len / 2 + (i / posts) * len, parapetH + copingH + railH / 2, cz, darkSteelMat);
      }
    } else {
      const sign = side === 'east' ? -1 : 1;
      const cx = outerCoord + sign * (wallT / 2);
      addBox(parent, wallT + 0.02, copingH, len, cx, copingY, 0, copingMat);
      addBox(parent, 0.045, 0.036, len, cx, railTopY, 0, darkSteelMat);
      const posts = Math.max(1, Math.floor(len / 1.5));
      for (let i = 1; i < posts; i++) {
        addBox(parent, railPostW, Math.max(0.05, railH), railPostW, cx, parapetH + copingH + railH / 2, -len / 2 + (i / posts) * len, darkSteelMat);
      }
    }
  };

  addParapetSide(wallNorth, 'north', widthM, -halfD);
  addParapetSide(wallSouth, 'south', widthM, halfD);
  addParapetSide(wallEast, 'east', depthM, halfW);
  addParapetSide(wallWest, 'west', depthM, -halfW);

  // --- 3. Roof Group: Minimal Thin Dark-Steel Corner Pergola Perimeter Rail -
  const pergolaBar = 0.04 * (0.5 + 0.5 * scale);
  const topY = H - pergolaBar / 2;
  const spanX = Math.min(widthM, Math.max(0.3, widthM));
  const spanZ = Math.min(depthM, Math.max(0.3, depthM));
  addBox(roof, spanX, pergolaBar, pergolaBar, 0, topY, -halfD + pergolaBar / 2, darkSteelMat, { castShadow: false });
  addBox(roof, spanX, pergolaBar, pergolaBar, 0, topY, halfD - pergolaBar / 2, darkSteelMat, { castShadow: false });
  addBox(roof, pergolaBar, pergolaBar, spanZ, -halfW + pergolaBar / 2, topY, 0, darkSteelMat, { castShadow: false });
  addBox(roof, pergolaBar, pergolaBar, spanZ, halfW - pergolaBar / 2, topY, 0, darkSteelMat, { castShadow: false });

  return asm.root;
}
