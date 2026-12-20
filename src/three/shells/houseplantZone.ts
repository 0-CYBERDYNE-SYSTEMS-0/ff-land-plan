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
  addCylinder,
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
    roughness: 0.55,
    metalness: 0.32,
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

  // Perimeter plinth with a narrow stepped oak bead.
  addBox(frame, widthM, baseH, frameW, 0, baseH / 2, halfD - frameW / 2, oakMat);
  addBox(frame, frameW, baseH, depthM - frameW, halfW - frameW / 2, baseH / 2, -frameW / 2, oakMat);
  addBox(frame, widthM, 0.018, frameW + 0.014, 0, baseH - 0.018, halfD - frameW / 2, oakMat);
  addBox(frame, frameW + 0.014, 0.018, depthM, halfW - frameW / 2, baseH - 0.018, 0, oakMat);
  addBox(frame, innerW, baseH, 0.018, 0, baseH / 2, -halfD + wallT + 0.009, oakMat);
  addBox(frame, 0.018, baseH, innerD, -halfW + wallT + 0.009, baseH / 2, 0, oakMat);

  // Warm-white top cabinet HDR LED light bar
  const ledLen = Math.max(0.2, widthM * 0.78);
  addBox(frame, ledLen, 0.022, 0.06, 0, H - frameW - 0.015, 0, blackSteelMat, { castShadow: false });
  addBox(frame, ledLen * 0.94, 0.012, 0.04, 0, H - frameW - 0.032, 0, warmLedMat, { castShadow: false, receiveShadow: false });

  // --- 2. Cutaway Walls: Cream Back Walls (N/W) + Sunlit Glass Windows (S/E)
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, H - frameW, -halfD, wallT, extPlasterMat, creamWallMat, 0.4, 0.4);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, H - frameW, -halfW, wallT, extPlasterMat, creamWallMat, 0.4, 0.4);

  const gasket = new THREE.MeshStandardMaterial({ color: '#090c0d', roughness: 0.94 });
  const brass = new THREE.MeshStandardMaterial({ color: '#d4a75b', roughness: 0.28, metalness: 0.76 });
  const ventH = Math.min(0.09, H * 0.06);
  const doorH = H - baseH - frameW - ventH;
  const doorW = halfW - frameW - 0.003;
  const z = halfD - frameW / 2;
  const y = baseH + doorH / 2;
  const stile = frameW * 0.72;
  for (const sign of [-1, 1]) {
    const x = sign * (doorW / 2 + 0.003);
    addPlane(wallSouth, doorW - stile, doorH - stile, x, y, z, glassMat);
    for (const edge of [-1, 1]) {
      const sx = x + edge * (doorW - stile) / 2;
      const sy = y + edge * (doorH - stile) / 2;
      addBox(wallSouth, stile, doorH, frameW, sx, y, z, blackSteelMat);
      addBox(wallSouth, doorW - 2 * stile, stile, frameW, x, sy, z, blackSteelMat);
      addBox(wallSouth, 0.007, doorH - stile, 0.012, sx - edge * (stile / 2 + 0.003), y, z, gasket);
      addBox(wallSouth, doorW - stile, 0.007, 0.012, x, sy - edge * (stile / 2 + 0.003), z, gasket);
      addCylinder(wallSouth, 0.007, 0.007, 0.032, 12, sign * (stile / 2 + 0.003), y + edge * 0.107, halfD + 0.014, brass, { rotX: Math.PI / 2 });
    }
    addCylinder(wallSouth, 0.008, 0.008, 0.24, 16, sign * (stile / 2 + 0.003), y, halfD + 0.03, brass);
  }

  // Repeated circular cutouts keep the perforations to one draw per panel.
  const perforated = (w: number, h: number, pitch: number, color: string) => {
    const pixels = new Uint8Array(16 * 16 * 4);
    for (let i = 0; i < 256; i++) {
      const open = Math.hypot(i % 16 - 7.5, Math.floor(i / 16) - 7.5) < 4;
      pixels.fill(open ? 0 : 255, i * 4, i * 4 + 4);
    }
    const map = new THREE.DataTexture(pixels, 16, 16);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(Math.round(w / pitch), Math.round(h / pitch));
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ color, alphaMap: map, alphaTest: 0.5,
      side: THREE.DoubleSide, metalness: 0.58, roughness: 0.46 });
  };
  const ventY = H - frameW - ventH / 2;
  addPlane(wallSouth, widthM - 2 * frameW, ventH, 0, ventY, z, perforated(widthM, ventH, 0.014, '#899196'));
  const rear = -halfD + wallT + 0.018;
  const boardH = doorH * 0.24;
  addBox(wallNorth, innerW, boardH, 0.012, 0, y, rear, gasket);
  addPlane(wallNorth, innerW, boardH, 0, y, rear + 0.008, perforated(innerW, boardH, 0.033, '#384144'));
  addBox(wallNorth, innerW, 0.055, 0.03, 0, y - boardH / 2, rear, blackSteelMat);
  for (const sign of [-1, 1]) {
    addCylinder(wallNorth, 0.022, 0.022, 0.012, 20, sign * innerW * 0.4, y - boardH / 2, rear + 0.016, gasket, { rotX: Math.PI / 2 });
  }
  addPlane(wallEast, innerD, H - baseH - frameW, halfW - frameW / 2, (baseH + H - frameW) / 2, 0, glassMat, { rotY: Math.PI / 2 });
  if (depthM >= 1.2) {
    addBox(wallEast, frameW * 0.7, H - baseH - frameW, frameW * 0.65, halfW - frameW / 2, baseH + (H - baseH - frameW) / 2, 0, blackSteelMat);
  }

  // --- 3. Roof Cap (flush top at y = H) -------------------------------------
  addPlane(roof, innerW, innerD, 0, H - frameW * 0.5, 0, glassMat, { rotX: -Math.PI / 2 });
  addBox(roof, widthM, frameW * 0.5, depthM * 0.08, 0, H - frameW * 0.25, -halfD + depthM * 0.04, blackSteelMat, { castShadow: false });

  return asm.root;
}
