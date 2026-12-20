/**
 * Architectural PBR Sunlit Houseplant Corner / Glass Display Cabinet Shell.
 *
 * Features:
 * - Warm cream interior back walls (north/west) with natural oak baseboard trim.
 * - Large south & east sunlit matte-black steel-framed glass window panels.
 * - Slim black metal cabinet corner frame & mullions inside `frame`.
 * - Warm-white top cabinet HDR LED strip.
 * - Zero center floor obstructions; exact `widthM × depthM × heightM` bounds.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import {
  addBox,
  addDoubleFaceWallPanel,
  addPlane,
  createShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

export function makeArchHouseplantZoneShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.2, 1.0);
  const asm = createShellAssembly('arch:houseplant-zone', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const cedarTex = getPbrTextureSet('cedar', 1, 1);

  const wallT = 0.045 * (0.5 + 0.5 * scale);
  const frameW = 0.04 * (0.5 + 0.5 * scale);
  const baseH = Math.min(0.12, H * 0.09);
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);

  // --- Materials ------------------------------------------------------------
  const creamWallMat = new THREE.MeshStandardMaterial({
    color: '#f2ece1',
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.38,
  });
  const extPlasterMat = new THREE.MeshStandardMaterial({
    color: '#dcd4c6',
    roughness: 0.9,
    metalness: 0.02,
  });
  const oakMat = new THREE.MeshStandardMaterial({
    color: '#b68c5a',
    normalMap: cedarTex.normalMap,
    roughness: 0.68,
    metalness: 0.03,
  });
  const blackSteelMat = new THREE.MeshStandardMaterial({
    color: '#1e2124',
    roughness: 0.34,
    metalness: 0.84,
    envMapIntensity: 1.0,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#edf6f9',
    transparent: true,
    opacity: 0.24,
    roughness: 0.08,
    metalness: 0.08,
    clearcoat: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const warmLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.48, 1.38, 1.18),
    toneMapped: false,
  });

  // --- 1. Always-Visible Frame: Matte-Black Steel Cabinet Skeleton + Oak Base
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, frameW, H, frameW, sx * (halfW - frameW / 2), H / 2, sz * (halfD - frameW / 2), blackSteelMat);
    }
  }
  addBox(frame, widthM, frameW, frameW, 0, H - frameW / 2, -halfD + frameW / 2, blackSteelMat);
  addBox(frame, widthM, frameW, frameW, 0, H - frameW / 2, halfD - frameW / 2, blackSteelMat);
  addBox(frame, frameW, frameW, depthM, -halfW + frameW / 2, H - frameW / 2, 0, blackSteelMat);
  addBox(frame, frameW, frameW, depthM, halfW - frameW / 2, H - frameW / 2, 0, blackSteelMat);

  // Oak baseboard trim along north & west walls ONLY (zero center floor slab)
  addBox(frame, innerW, baseH, 0.018, 0, baseH / 2, -halfD + wallT + 0.009, oakMat);
  addBox(frame, 0.018, baseH, innerD, -halfW + wallT + 0.009, baseH / 2, 0, oakMat);

  // Warm-white top cabinet HDR LED light bar
  const ledLen = Math.max(0.2, widthM * 0.78);
  addBox(frame, ledLen, 0.022, 0.06, 0, H - frameW - 0.015, 0, blackSteelMat, { castShadow: false });
  addBox(frame, ledLen * 0.94, 0.012, 0.04, 0, H - frameW - 0.032, 0, warmLedMat, { castShadow: false, receiveShadow: false });

  // --- 2. Cutaway Walls: Cream Back Walls (N/W) + Sunlit Glass Windows (S/E)
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H - frameW, -halfD, wallT, extPlasterMat, creamWallMat, 0.4, 0.4);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H - frameW, -halfW, wallT, extPlasterMat, creamWallMat, 0.4, 0.4);

  // South & East large framed glass window panels
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM - frameW, baseH, H - frameW, halfD, wallT * 0.4, glassMat, glassMat, 0.5, 0.5);
  addBox(wallSouth, widthM, baseH, frameW, 0, baseH / 2, halfD - frameW / 2, blackSteelMat);
  if (widthM >= 1.2) {
    addBox(wallSouth, frameW * 0.65, H - baseH - frameW, frameW * 0.7, 0, baseH + (H - baseH - frameW) / 2, halfD - frameW / 2, blackSteelMat);
  }

  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM - frameW, baseH, H - frameW, halfW, wallT * 0.4, glassMat, glassMat, 0.5, 0.5);
  addBox(wallEast, frameW, baseH, depthM, halfW - frameW / 2, baseH / 2, 0, blackSteelMat);
  if (depthM >= 1.2) {
    addBox(wallEast, frameW * 0.7, H - baseH - frameW, frameW * 0.65, halfW - frameW / 2, baseH + (H - baseH - frameW) / 2, 0, blackSteelMat);
  }

  // --- 3. Roof Cap (flush top at y = H) -------------------------------------
  addPlane(roof, innerW, innerD, 0, H - frameW * 0.5, 0, glassMat, { rotX: -Math.PI / 2 });
  addBox(roof, widthM, frameW * 0.5, depthM * 0.08, 0, H - frameW * 0.25, -halfD + depthM * 0.04, blackSteelMat, { castShadow: false });

  return asm.root;
}
