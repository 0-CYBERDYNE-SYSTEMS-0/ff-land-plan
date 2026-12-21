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

let cachedPlasterMap: THREE.DataTexture | null = null;
function getWarmPlasterMap(): THREE.DataTexture {
  if (cachedPlasterMap) return cachedPlasterMap;
  // Deterministic subtle Venetian plaster trowel variation + fine mineral grain
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number) => {
    let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wave =
        Math.sin((x / size) * Math.PI * 4 + Math.cos((y / size) * Math.PI * 2) * 0.8) * 5 +
        Math.cos((y / size) * Math.PI * 6 + Math.sin((x / size) * Math.PI * 2) * 0.6) * 4;
      const grain = (hash(x, y) - 0.5) * 9;
      const base = Math.max(198, Math.min(242, Math.round(224 + wave + grain)));
      const idx = (y * size + x) * 4;
      data[idx + 0] = base;
      data[idx + 1] = Math.max(192, base - 4);
      data[idx + 2] = Math.max(182, base - 11);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedPlasterMap = tex;
  return tex;
}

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
  const plasterMap = getWarmPlasterMap();
  const creamWallMat = new THREE.MeshStandardMaterial({
    color: '#ded7cb',
    map: plasterMap,
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.24,
  });
  const extPlasterMat = new THREE.MeshStandardMaterial({
    color: '#c9c1b4',
    map: plasterMap,
    roughness: 0.94,
    metalness: 0.01,
    envMapIntensity: 0.22,
  });
  const oakMat = new THREE.MeshStandardMaterial({
    color: '#b08655',
    normalMap: cedarTex.normalMap,
    roughness: 0.68,
    metalness: 0.03,
  });
  const blackSteelMat = new THREE.MeshStandardMaterial({
    color: '#30363d',
    roughness: 0.42,
    metalness: 0.58,
    envMapIntensity: 1.30,
  });
  const steelRimMat = new THREE.MeshStandardMaterial({
    color: '#5c6570',
    roughness: 0.34,
    metalness: 0.72,
    envMapIntensity: 1.35,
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
  // Soft diffused warm-white cabinet LED lens (avoids glare hotspot on back plaster wall)
  const warmLedMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.08, 1.02, 0.90),
    toneMapped: false,
  });

  // --- 1. Always-Visible Frame: Satin Graphite-Black Steel Cabinet Skeleton + Oak Base
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (halfW - frameW / 2);
      const cz = sz * (halfD - frameW / 2);
      addBox(frame, frameW, H, frameW, cx, H / 2, cz, blackSteelMat);
      // Subtle brushed outer corner rim catchlight so cabinet frames crisply against dark void
      addBox(frame, 0.004, H - 0.01, 0.004, sx * (halfW - 0.002), H / 2, sz * (halfD - 0.002), steelRimMat, { castShadow: false });
    }
  }
  addBox(frame, widthM, frameW, frameW, 0, H - frameW / 2, -halfD + frameW / 2, blackSteelMat);
  addBox(frame, widthM, frameW, frameW, 0, H - frameW / 2, halfD - frameW / 2, blackSteelMat);
  addBox(frame, frameW, frameW, depthM, -halfW + frameW / 2, H - frameW / 2, 0, blackSteelMat);
  addBox(frame, frameW, frameW, depthM, halfW - frameW / 2, H - frameW / 2, 0, blackSteelMat);
  // Crisp top edge reveal highlight
  addBox(frame, widthM, 0.004, 0.004, 0, H - 0.002, -halfD + 0.002, steelRimMat, { castShadow: false });
  addBox(frame, 0.004, 0.004, depthM, -halfW + 0.002, H - 0.002, 0, steelRimMat, { castShadow: false });

  // Perimeter plinth with a narrow stepped oak bead.
  addBox(frame, widthM, baseH, frameW, 0, baseH / 2, halfD - frameW / 2, oakMat);
  addBox(frame, frameW, baseH, depthM - frameW, halfW - frameW / 2, baseH / 2, -frameW / 2, oakMat);
  addBox(frame, widthM, 0.018, frameW + 0.014, 0, baseH - 0.018, halfD - frameW / 2, oakMat);
  addBox(frame, frameW + 0.014, 0.018, depthM, halfW - frameW / 2, baseH - 0.018, 0, oakMat);
  addBox(frame, innerW, baseH, 0.018, 0, baseH / 2, -halfD + wallT + 0.009, oakMat);
  addBox(frame, 0.018, baseH, innerD, -halfW + wallT + 0.009, baseH / 2, 0, oakMat);

  // Shielded warm-white top cabinet LED light bar (front/rear baffles cut wall glare)
  const ledLen = Math.max(0.2, widthM * 0.78);
  const ledZ = Math.min(0.10, depthM * 0.08);
  addBox(frame, ledLen, 0.022, 0.068, 0, H - frameW - 0.015, ledZ, blackSteelMat, { castShadow: false });
  addBox(frame, ledLen, 0.022, 0.008, 0, H - frameW - 0.032, ledZ - 0.030, blackSteelMat, { castShadow: false });
  addBox(frame, ledLen, 0.022, 0.008, 0, H - frameW - 0.032, ledZ + 0.030, blackSteelMat, { castShadow: false });
  addBox(frame, ledLen * 0.94, 0.010, 0.038, 0, H - frameW - 0.030, ledZ, warmLedMat, { castShadow: false, receiveShadow: false });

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
