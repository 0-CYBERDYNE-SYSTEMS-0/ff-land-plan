/**
 * Architectural PBR ISO Shipping Container Farm Shell (40 ft / 11.5 × 2.25 m).
 *
 * Features:
 * - Authentic corrugated Corten/marine-oxide ISO shipping container exterior
 *   (`corrugatedSteel` map + bumpMap ribs), heavy ISO steel corner castings,
 *   and top/bottom longitudinal structural side rails.
 * - Recessed double cargo doors on the west (-X) end with 4 vertical galvanized
 *   locking bars, cam keepers, and lever handles; east (+X) reefer condenser bulkhead.
 * - Clean insulated satin-white hygienic FRP interior walls + overhead white
 *   perforated fabric air-sock HVAC plenum + slim ceiling utility LED strips.
 * - ZERO elevated plywood floor slab burying Level 1 racks!
 */
import * as THREE from 'three';
import { getShellTextures } from '@/three/shellTextures';
import { attachStructureWeatherShader } from '@/three/weatherSurface';
import {
  addBox,
  addCylinder,
  addDoubleFaceWallPanel,
  addPlane,
  createShellAssembly,
  mergeShellAssembly,
  resolveShellHeight,
  type ShellSpec,
} from './common';

let cachedAirSockTex: { bumpMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } | null = null;
function getAirSockTextures(): { bumpMap: THREE.DataTexture; roughnessMap: THREE.DataTexture } {
  if (cachedAirSockTex) return cachedAirSockTex;
  const size = 128;
  const bump = new Uint8Array(size * size * 4);
  const rough = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    // Circumferential stitched ribs + longitudinal seam ridge + soft weave texture
    const rib = Math.sin((y / size) * Math.PI * 16);
    const seamY = y % 32 === 0 || y % 32 === 1 ? 1 : 0;
    for (let x = 0; x < size; x++) {
      const weave = ((x + y) & 1) ? 4 : -4;
      const seamX = Math.abs(x - 64) <= 1 ? 1 : 0;
      const vent = (x % 32 >= 14 && x % 32 <= 17 && y % 16 >= 6 && y % 16 <= 9) ? 1 : 0;
      const bVal = Math.max(0, Math.min(255, Math.round(128 + rib * 34 + weave + (seamY || seamX) * 44 - vent * 72)));
      const rVal = Math.max(175, Math.min(248, Math.round(218 - rib * 12 + vent * 22)));
      const idx = (y * size + x) * 4;
      bump[idx + 0] = bump[idx + 1] = bump[idx + 2] = bVal;
      bump[idx + 3] = 255;
      rough[idx + 0] = rough[idx + 1] = rough[idx + 2] = rVal;
      rough[idx + 3] = 255;
    }
  }
  const bumpMap = new THREE.DataTexture(bump, size, size, THREE.RGBAFormat);
  bumpMap.colorSpace = THREE.NoColorSpace;
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(2, 4);
  bumpMap.needsUpdate = true;
  const roughnessMap = new THREE.DataTexture(rough, size, size, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2, 4);
  roughnessMap.needsUpdate = true;
  cachedAirSockTex = { bumpMap, roughnessMap };
  return cachedAirSockTex;
}

export function makeArchContainerShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.35, 1.8);
  const asm = createShellAssembly('arch:container-farm', spec, H, 'west');
  const { root, frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();

  const wallT = 0.055 * (0.7 + 0.3 * scale);
  const castSz = 0.13 * (0.7 + 0.3 * scale);
  const railH = 0.08 * (0.7 + 0.3 * scale);
  const railT = 0.055;

  // --- Calibrated PBR Materials ---------------------------------------------
  const cortenMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: tex.corrugatedSteel.map ? '#ffffff' : '#7e3b2b',
      map: tex.corrugatedSteel.map,
      bumpMap: tex.corrugatedSteel.bumpMap,
      bumpScale: 0.018,
      roughness: 0.62,
      metalness: 0.46,
      envMapIntensity: 0.90,
    }),
    { porosity: 0.30, snowCapScale: 0.95, cacheId: 'container-corten' },
  );
  const railMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#5c2a1e',
      roughness: 0.54,
      metalness: 0.58,
      envMapIntensity: 0.9,
    }),
    { porosity: 0.25, snowCapScale: 0.75, cacheId: 'container-rail' },
  );
  const castingMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#3f1e16',
      roughness: 0.50,
      metalness: 0.68,
    }),
    { porosity: 0.22, snowCapScale: 0.80, cacheId: 'container-casting' },
  );
  const frpMat = new THREE.MeshStandardMaterial({
    color: tex.frpPanel.map ? '#ffffff' : '#eef2f6',
    map: tex.frpPanel.map,
    bumpMap: tex.frpPanel.bumpMap,
    bumpScale: 0.003,
    roughness: 0.46,
    metalness: 0.06,
    envMapIntensity: 0.70,
  });
  const lockRodMat = new THREE.MeshStandardMaterial({
    color: '#c8d0d8',
    roughness: 0.26,
    metalness: 0.88,
    envMapIntensity: 1.3,
  });
  const gasketMat = new THREE.MeshStandardMaterial({
    color: '#1b1e24',
    roughness: 0.84,
    metalness: 0.06,
  });
  const airSockTex = getAirSockTextures();
  const airSockMat = new THREE.MeshStandardMaterial({
    color: '#e8edf2',
    bumpMap: airSockTex.bumpMap,
    bumpScale: 0.012,
    roughnessMap: airSockTex.roughnessMap,
    roughness: 0.96,
    metalness: 0.04,
  });
  const ledGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.25, 1.24, 1.20),
    toneMapped: false,
  });
  const ledHousingMat = new THREE.MeshStandardMaterial({
    color: '#2d343e',
    roughness: 0.38,
    metalness: 0.72,
  });
  const lcdMat = new THREE.MeshBasicMaterial({
    color: tex.controllerLcd.map ? new THREE.Color(1.15, 1.20, 1.18) : new THREE.Color(0.2, 0.9, 0.85),
    map: tex.controllerLcd.map,
    toneMapped: false,
  });
  const grilleMat = new THREE.MeshStandardMaterial({
    color: '#262b33',
    roughness: 0.52,
    metalness: 0.62,
  });

  const innerW = Math.max(0.25, widthM - wallT * 2);
  const innerD = Math.max(0.25, depthM - wallT * 2);

  // --- 1. ISO Structural Steel Frame, Corner Castings & Overhead Air-Sock (`frame`)
  // 8 heavy ISO corner castings + 4 corner steel posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (halfW - castSz / 2);
      const cz = sz * (halfD - castSz / 2);
      addBox(frame, castSz, castSz, castSz, cx, castSz / 2, cz, castingMat);
      addBox(frame, castSz, castSz, castSz, cx, H - castSz / 2, cz, castingMat);
      addBox(frame, railT, H - castSz * 2, railT, sx * (halfW - railT / 2), H / 2, sz * (halfD - railT / 2), railMat);
    }
  }

  // Top & bottom longitudinal side rails + end header/sill beams
  for (const ry of [railH / 2, H - railH / 2]) {
    addBox(frame, widthM - castSz * 2, railH, railT, 0, ry, -halfD + railT / 2, railMat);
    addBox(frame, widthM - castSz * 2, railH, railT, 0, ry, halfD - railT / 2, railMat);
    addBox(frame, railT, railH, depthM - castSz * 2, -halfW + railT / 2, ry, 0, railMat);
    addBox(frame, railT, railH, depthM - castSz * 2, halfW - railT / 2, ry, 0, railMat);
  }

  // Brushed aluminum diamond-plate kick-plate curb hugging inner walls (ZERO floor slab!)
  const coveH = 0.09;
  const coveT = 0.014;
  addBox(frame, innerW, coveH, coveT, 0, coveH / 2 + 0.004, -halfD + wallT + coveT / 2, lockRodMat);
  addBox(frame, innerW, coveH, coveT, 0, coveH / 2 + 0.004, halfD - wallT - coveT / 2, lockRodMat);
  addBox(frame, coveT, coveH, innerD, halfW - wallT - coveT / 2, coveH / 2 + 0.004, 0, lockRodMat);

  // Overhead perforated white fabric air-sock HVAC plenum along container centerline
  const alongX = widthM >= depthM;
  const sockR = Math.min(0.11, Math.min(widthM, depthM) * 0.065);
  const sockY = H - sockR - 0.065;
  const sockLen = Math.max(0.4, (alongX ? innerW : innerD) - 0.35);
  addCylinder(
    frame,
    sockR,
    sockR,
    sockLen,
    14,
    0,
    sockY,
    0,
    airSockMat,
    alongX ? { rotZ: Math.PI / 2 } : { rotX: Math.PI / 2 },
  );
  // Suspension retention rings & side discharge vent dots along the fabric air-sock
  const sockRings = Math.max(2, Math.min(9, Math.round(sockLen / 1.25)));
  for (let i = 0; i < sockRings; i++) {
    const pos = ((i + 0.5) / sockRings - 0.5) * (sockLen * 0.88);
    if (alongX) {
      addCylinder(frame, sockR + 0.006, sockR + 0.006, 0.022, 12, pos, sockY, 0, lockRodMat, { rotZ: Math.PI / 2 });
      addCylinder(frame, 0.005, 0.005, H - sockY - 0.04, 6, pos, (H - 0.04 + sockY) * 0.5, 0, lockRodMat);
    } else {
      addCylinder(frame, sockR + 0.006, sockR + 0.006, 0.022, 12, 0, sockY, pos, lockRodMat, { rotX: Math.PI / 2 });
      addCylinder(frame, 0.005, 0.005, H - sockY - 0.04, 6, 0, (H - 0.04 + sockY) * 0.5, pos, lockRodMat);
    }
  }
  // Segmented anodized commercial ceiling utility LED battens flanking the air-sock
  const stripOffset = Math.min(0.38, (alongX ? innerD : innerW) * 0.24);
  const battenCount = Math.max(1, Math.min(5, Math.round(sockLen / 2.2)));
  const battenLen = Math.min(1.15, (sockLen / battenCount) * 0.52);
  for (let bi = 0; bi < battenCount; bi++) {
    const bp = battenCount === 1 ? 0 : ((bi + 0.5) / battenCount - 0.5) * (sockLen * 0.84);
    for (const side of [-1, 1]) {
      if (alongX) {
        addBox(frame, battenLen, 0.024, 0.046, bp, H - 0.056, side * stripOffset, ledHousingMat);
        addBox(frame, battenLen - 0.04, 0.008, 0.028, bp, H - 0.070, side * stripOffset, ledGlowMat, {
          castShadow: false,
          receiveShadow: false,
        });
      } else {
        addBox(frame, 0.046, 0.024, battenLen, side * stripOffset, H - 0.056, bp, ledHousingMat);
        addBox(frame, 0.028, 0.008, battenLen - 0.04, side * stripOffset, H - 0.070, bp, ledGlowMat, {
          castShadow: false,
          receiveShadow: false,
        });
      }
    }
  }

  // --- 2. Long Corrugated Corten Exterior / Satin FRP Interior Side Walls ---
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, railH, H - railH, -halfD, wallT, cortenMat, frpMat, 1.15, 0.85);
  addDoubleFaceWallPanel(wallSouth, 'south', 0, widthM, railH, H - railH, halfD, wallT, cortenMat, frpMat, 1.15, 0.85);
  // Hygienic vertical FRP seam moldings along both long interior container walls
  if (widthM >= 4.0) {
    const seams = Math.max(2, Math.min(9, Math.round(widthM / 1.4)));
    for (let i = 1; i < seams; i++) {
      const sx = -halfW + (i / seams) * widthM;
      addBox(wallNorth, 0.020, H - railH * 2, 0.008, sx, H * 0.5, -halfD + wallT + 0.004, lockRodMat, { castShadow: false });
      addBox(wallSouth, 0.020, H - railH * 2, 0.008, sx, H * 0.5, halfD - wallT - 0.004, lockRodMat, { castShadow: false });
    }
  }

  // --- 3. West (-X) Recessed Double ISO Cargo Doors with 4 Vertical Galvanized Lock Rods
  const doorH = H - railH * 2;
  const doorW = depthM - railT * 2;
  const doorX = -halfW + 0.035; // slightly recessed inside the ISO end frame
  addDoubleFaceWallPanel(wallWest, 'west', 0, doorW, railH, H - railH, doorX, wallT * 0.75, cortenMat, frpMat, 1.0, 0.85);
  // Central rubber weather-seal gasket seam between the twin cargo doors
  addBox(wallWest, 0.025, doorH, 0.028, doorX - 0.006, H / 2, 0, gasketMat);
  // 4 vertical galvanized steel cargo-door locking bars + cam keepers + lever handles
  const rodZFracs = [-0.36, -0.14, 0.14, 0.36];
  for (const f of rodZFracs) {
    const rz = f * doorW;
    const rodX = doorX - 0.022; // stays flush inside -halfW!
    addCylinder(wallWest, 0.011, 0.011, doorH - 0.06, 8, rodX, H / 2, rz, lockRodMat);
    // Top, mid & bottom cam keepers
    for (const ky of [railH + 0.08, H * 0.52, H - railH - 0.08]) {
      addBox(wallWest, 0.026, 0.045, 0.034, rodX + 0.008, ky, rz, lockRodMat);
    }
    // Lever lock handle at ergonomic height (~1.05 m)
    addBox(wallWest, 0.018, 0.024, 0.13, rodX - 0.004, Math.min(H * 0.48, 1.05), rz + (f < 0 ? 0.06 : -0.06), lockRodMat);
  }

  // --- 4. East (+X) Bulkhead with Integrated Reefer / HVAC Condenser Grille & Automation Cabinet
  addDoubleFaceWallPanel(wallEast, 'east', 0, doorW, railH, H - railH, halfW, wallT, cortenMat, frpMat, 1.15, 0.85);
  const louverW = Math.min(0.85, doorW * 0.56);
  const louverH = Math.min(0.75, doorH * 0.38);
  const louverY = H - railH - louverH / 2 - 0.18;
  addBox(wallEast, 0.024, louverH, louverW, halfW - 0.008, louverY, 0, grilleMat);
  for (let i = 0; i < 6; i++) {
    const ly = louverY - louverH * 0.38 + (i / 5) * (louverH * 0.76);
    addBox(wallEast, 0.030, 0.018, louverW - 0.06, halfW - 0.004, ly, 0, lockRodMat);
  }
  // Interior stainless farm-automation & electrical control cabinet mounted flush on East bulkhead
  if (depthM >= 1.5 && H >= 1.8) {
    const cabX = halfW - wallT - 0.045;
    addBox(wallEast, 0.08, 0.62, 0.44, cabX, 1.38, -Math.min(0.45, doorW * 0.24), lockRodMat);
    addPlane(wallEast, 0.26, 0.16, cabX - 0.042, 1.48, -Math.min(0.45, doorW * 0.24), lcdMat, {
      rotY: -Math.PI / 2,
      castShadow: false,
      receiveShadow: false,
    });
    // Overhead air-sock intake transition plenum collar into East evaporator bulkhead
    addBox(wallEast, 0.14, sockR * 2.2, sockR * 2.4, halfW - wallT - 0.07, sockY, 0, ledHousingMat);
  }

  // --- 5. Corrugated Roof Deck + White Insulated Ceiling Liner (`roof`) -----
  addPlane(roof, widthM, depthM, 0, H, 0, cortenMat, { rotX: -Math.PI / 2, tilesPerMeter: 1.0 });
  addPlane(roof, innerW, innerD, 0, H - 0.035, 0, frpMat, { rotX: Math.PI / 2, tilesPerMeter: 0.75 });

  mergeShellAssembly(asm);
  return root;
}
