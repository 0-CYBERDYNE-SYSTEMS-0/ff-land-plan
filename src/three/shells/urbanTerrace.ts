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
  mergeShellAssembly,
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
    color: '#86898d',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
  });
  const copingMat = new THREE.MeshStandardMaterial({
    color: '#b8b9b1',
    normalMap: concreteTex.normalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    roughness: 0.72,
    metalness: 0.04,
  });
  const jointMat = new THREE.MeshStandardMaterial({
    color: '#52575c',
    roughness: 0.90,
    metalness: 0.04,
  });
  const dripFlashMat = new THREE.MeshStandardMaterial({
    color: '#3f454c',
    roughness: 0.44,
    metalness: 0.72,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: '#2b3036',
    roughness: 0.38,
    metalness: 0.82,
    envMapIntensity: 0.95,
  });
  const boltMat = new THREE.MeshStandardMaterial({
    color: '#9aa4ad',
    roughness: 0.32,
    metalness: 0.86,
  });
  const scupperMat = new THREE.MeshStandardMaterial({
    color: '#9da6ae',
    roughness: 0.42,
    metalness: 0.76,
  });

  const opening = Math.min(0.58, widthM * 0.24);
  const postW = 0.075 * (0.45 + 0.55 * scale);
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#add5d8', transparent: true, opacity: 0.42, roughness: 0.14, depthWrite: false,
  });
  const recess = new THREE.MeshStandardMaterial({ color: '#11181c', roughness: 0.9 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (halfW - postW / 2);
      const pz = sz * (halfD - postW / 2);
      addBox(frame, postW, H, postW, px, H / 2, pz, darkSteelMat);
      // Recessed steel anchor baseplate + 4 bolt heads grounding each corner post onto the deck
      const bpSz = Math.min(0.14, postW * 1.9);
      const bpX = sx * (halfW - bpSz / 2);
      const bpZ = sz * (halfD - bpSz / 2);
      addBox(frame, bpSz, 0.014, bpSz, bpX, 0.007, bpZ, dripFlashMat);
      for (const bx of [-0.32, 0.32]) {
        for (const bz of [-0.32, 0.32]) {
          addBox(frame, 0.012, 0.010, 0.012, bpX + bx * bpSz, 0.018, bpZ + bz * bpSz, boltMat);
        }
      }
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
    // Dark-zinc perimeter base flashing reveal where parapet meets rooftop deck pavers
    addBox(section, len, 0.055, wallT + 0.014, 0, 0.028, 0, dripFlashMat);
    // Vertical architectural concrete control-joint reveals
    const cjCount = Math.floor(len / 1.8);
    for (let j = 1; j <= cjCount; j++) {
      const cx = -len / 2 + (j / (cjCount + 1)) * len;
      addBox(section, 0.016, parapetH - 0.06, wallT + 0.006, cx, 0.055 + (parapetH - 0.06) / 2, 0, jointMat);
    }
    // Cast-stone coping cap + subtle expansion seam joints + dark-zinc drip-edge flashing lip
    addBox(section, len, copingH, wallT + 0.034, 0, top - copingH / 2, 0, copingMat, { tilesPerMeter: 0.5 });
    const seamCount = Math.floor(len / 1.2);
    for (let s = 1; s <= seamCount; s++) {
      const sx = -len / 2 + (s / (seamCount + 1)) * len;
      addBox(section, 0.010, copingH + 0.002, wallT + 0.036, sx, top - copingH / 2, 0, jointMat);
    }
    for (const side of [-1, 1]) {
      addBox(section, len, 0.022, 0.012, 0, parapetH - 0.004, side * (wallT / 2 + 0.016), dripFlashMat);
    }
    // Weathering shadow band directly below drip edge
    addBox(section, len, 0.032, wallT + 0.004, 0, parapetH - 0.028, 0, jointMat);
    const posts = Math.ceil(len / 1.45);
    for (let i = 0; i <= posts; i++) {
      const px = (i / posts - 0.5) * (len - railPostW);
      addBox(section, railPostW, railH, railPostW, px, top + railH / 2, 0, darkSteelMat);
      // Recessed mounting baseplate where each guardrail post bolts onto the coping
      addBox(section, railPostW * 1.9, 0.012, railPostW * 1.9, px, top + 0.006, 0, dripFlashMat);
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
  mergeShellAssembly(asm);
  return asm.root;
}
