/**
 * Architectural PBR Urban Rooftop / Terrace Shell.
 *
 * Features:
 * - Perimeter concrete parapet walls (~0.78 * H) with limestone coping caps &
 *   matte dark-steel safety guardrail top bars reaching exactly `H`.
 * - Perimeter corner drainage scuppers hugging outer corners.
 * - Minimal thin dark-steel corner pergola perimeter rail inside `roof`.
 * - Zero center floor obstructions; full 4-wall + roof cutaway contract.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
import {
  addBox,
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
    color: '#a7b1b8',
    roughness: 0.42,
    metalness: 0.75,
  });

  const opening = Math.min(0.58, widthM * 0.24);
  const postW = 0.075 * (0.45 + 0.55 * scale);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#add5d8', transparent: true, opacity: 0.42, roughness: 0.14, depthWrite: false,
  });
  const recess = new THREE.MeshStandardMaterial({ color: '#11181c', roughness: 0.9 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, postW, H, postW, sx * (halfW - postW / 2), H / 2, sz * (halfD - postW / 2), darkSteelMat);
      if (halfW - opening > 0.55 && depthM >= 1) {
        const wall = sz > 0 ? wallSouth : wallNorth;
        const x = sx * (halfW - wallT - 0.16);
        const z = sz * (halfD - wallT);
        addBox(wall, 0.24, 0.116, 0.036, x, 0.06, z, scupperMat);
        addBox(wall, 0.218, 0.08, 0.006, x, 0.057, z - sz * 0.019, recess);
        for (let i = -3; i <= 3; i++) {
          addBox(wall, 0.011, 0.09, 0.012, x + i * 0.029, 0.057, z - sz * 0.024, scupperMat);
        }
        addBox(wall, 0.22, 0.115, 0.038, x, 0.061, sz * (halfD + 0.018), scupperMat);
        addBox(wall, 0.18, 0.075, 0.008, x, 0.061, sz * (halfD + 0.036), recess);
      }
    }
  }

  // Use one span for the parapet, drip edges and rails, including both
  // independent returns at the landing. Local +Z faces outdoors.
  const span = (wall: THREE.Group, len: number, x: number, z: number, angle: number) => {
    const section = new THREE.Group();
    section.rotation.y = angle;
    section.position.set(x, 0, z);
    wall.add(section);
    const top = parapetH + copingH;
    addBox(section, len, parapetH, wallT, 0, parapetH / 2, 0, parapetMat, { tilesPerMeter: 0.4 });
    addBox(section, len, copingH, wallT + 0.034, 0, top - copingH / 2, 0, copingMat);
    for (const side of [-1, 1]) {
      addBox(section, len, 0.019, 0.009, 0, parapetH, side * (wallT / 2 + 0.016), scupperMat);
    }
    const posts = Math.ceil(len / 1.45);
    for (let i = 0; i <= posts; i++) {
      addBox(section, railPostW, railH, railPostW, (i / posts - 0.5) * (len - railPostW), top + railH / 2, 0, darkSteelMat);
    }
    if (wall !== wallSouth) {
      for (const fy of [0.32, 0.64]) {
        addBox(section, len, 0.018, 0.025, 0, top + railH * fy, 0, darkSteelMat);
      }
    }
    addBox(roof, len, 0.036, 0.052, x, H - 0.018, z, darkSteelMat, { rotY: angle });
  };
  const south = halfD - wallT / 2;
  span(wallNorth, widthM, 0, -south, Math.PI);
  span(wallEast, depthM - wallT * 2, halfW - wallT / 2, 0, Math.PI / 2);
  span(wallWest, depthM - wallT * 2, -halfW + wallT / 2, 0, -Math.PI / 2);
  addBox(wallSouth, opening * 2, 0.016, wallT + 0.04, 0, 0.008, south, scupperMat);
  for (const sign of [-1, 1]) {
    span(wallSouth, halfW - opening, sign * (halfW + opening) / 2, south, 0);
    const x = sign * (opening + 0.018);
    addBox(wallSouth, 0.036, H, wallT + 0.044, x, H / 2, south, darkSteelMat);
    addBox(wallSouth, 0.024, H - 0.08, 0.016, x, H / 2, south - wallT / 2 - 0.027, glass);
  }
  return asm.root;
}
