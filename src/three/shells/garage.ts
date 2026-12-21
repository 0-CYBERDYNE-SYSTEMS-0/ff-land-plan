/**
 * Architectural PBR Garage / Lung Room Shell.
 *
 * Features:
 * - Matte drywall interior walls with concrete stem-wall perimeter base & slate exterior.
 * - South paneled sectional roll-up garage door with overhead galvanized track rails.
 * - Exposed timber/steel ceiling joists + unlit HDR daylight shop LED tubes inside `frame`.
 * - East wall metal electrical breaker box & perforated pegboard tool strip.
 * - Zero center floor obstructions; exact `widthM × depthM × heightM` bounds.
 */
import * as THREE from 'three';
import { getPbrTextureSet } from '@/three/pbrAssets';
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

let cachedPegboardTex: THREE.DataTexture | null = null;
function getGaragePegboardTexture(): THREE.DataTexture {
  if (cachedPegboardTex) return cachedPegboardTex;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const mx = (x % 8) - 3.5;
      const my = (y % 8) - 3.5;
      const hole = Math.hypot(mx, my) < 1.35;
      const idx = (y * size + x) * 4;
      if (hole) {
        data[idx + 0] = 24;
        data[idx + 1] = 27;
        data[idx + 2] = 31;
      } else {
        data[idx + 0] = 64;
        data[idx + 1] = 70;
        data[idx + 2] = 77;
      }
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  cachedPegboardTex = tex;
  return tex;
}

export function makeArchGarageShell(spec: ShellSpec): THREE.Group {
  const H = resolveShellHeight(spec, 2.8, 1.4);
  const asm = createShellAssembly('arch:garage', spec, H, 'south');
  const { frame, wallNorth, wallSouth, wallEast, wallWest, roof, widthM, depthM, halfW, halfD, scale } = asm;
  const tex = getShellTextures();
  const concreteTex = getPbrTextureSet('concrete', 1, 1);
  const cedarTex = getPbrTextureSet('cedar', 1, 1);
  const roofTex = getPbrTextureSet('roof', 1, 1);

  const wallT = 0.07 * (0.5 + 0.5 * scale);
  const stemH = Math.min(0.26, H * 0.14) * (0.55 + 0.45 * scale);
  const stemT = 0.045 * (0.5 + 0.5 * scale);
  const deckY = H - Math.min(0.14, H * 0.07);
  const innerW = Math.max(0.2, widthM - wallT * 2);
  const innerD = Math.max(0.2, depthM - wallT * 2);

  // --- Materials ------------------------------------------------------------
  const drywallMat = new THREE.MeshStandardMaterial({
    color: '#ebeae4',
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.35,
  });
  const extSidingMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#6b7075',
      normalMap: roofTex.normalMap,
      roughness: 0.72,
      metalness: 0.18,
    }),
    { porosity: 0.35, snowCapScale: 0.3, cacheId: 'garage-siding' },
  );
  const stemMat = new THREE.MeshStandardMaterial({
    color: '#7f8488',
    normalMap: concreteTex.normalMap,
    roughnessMap: concreteTex.roughnessMap,
    roughness: 0.84,
    metalness: 0.04,
  });
  const joistMat = new THREE.MeshStandardMaterial({
    color: '#a88a64',
    normalMap: cedarTex.normalMap,
    roughness: 0.82,
    metalness: 0.02,
  });
  const galvMat = new THREE.MeshStandardMaterial({
    color: '#bcc5ce',
    roughness: 0.32,
    metalness: 0.8,
  });
  const doorMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#dde0e2',
      map: tex.corrugatedSteel.map,
      bumpMap: tex.corrugatedSteel.bumpMap,
      bumpScale: 0.005,
      roughness: 0.46,
      metalness: 0.25,
    }),
    { porosity: 0.24, snowCapScale: 0.2, cacheId: 'garage-door' },
  );
  const panelBoxMat = new THREE.MeshStandardMaterial({
    color: '#5c646c',
    roughness: 0.42,
    metalness: 0.65,
  });
  const pegboardMat = new THREE.MeshStandardMaterial({
    color: '#d4d8dd',
    map: getGaragePegboardTexture(),
    roughness: 0.58,
    metalness: 0.42,
  });
  const ledHdrMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1.08, 1.10, 1.08),
    toneMapped: false,
  });
  const foamInsulMat = new THREE.MeshStandardMaterial({
    color: '#e8ecf0',
    roughness: 0.78,
    metalness: 0.02,
    envMapIntensity: 0.30,
  });
  const blueDrumMat = new THREE.MeshStandardMaterial({
    color: '#2c5572',
    roughness: 0.46,
    metalness: 0.08,
    envMapIntensity: 0.55,
  });
  const roGlassMat = new THREE.MeshStandardMaterial({
    color: '#d4ebf5',
    transparent: true,
    opacity: 0.52,
    roughness: 0.14,
    metalness: 0.12,
    depthWrite: false,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: '#2c323a',
    roughness: 0.44,
    metalness: 0.72,
  });
  const labelBandMat = new THREE.MeshStandardMaterial({
    color: '#d6d1c6',
    roughness: 0.82,
    metalness: 0.02,
  });
  const toolGripMat = new THREE.MeshStandardMaterial({
    color: '#4e4236',
    roughness: 0.78,
    metalness: 0.04,
  });
  // Muted horticultural HDPE nutrient jug palette (replaces toy primary-color blocks)
  const jugMats = [
    new THREE.MeshStandardMaterial({ color: '#7c5634', roughness: 0.44, metalness: 0.04 }), // amber HDPE
    new THREE.MeshStandardMaterial({ color: '#5a646e', roughness: 0.46, metalness: 0.06 }), // slate HDPE
    new THREE.MeshStandardMaterial({ color: '#546652', roughness: 0.46, metalness: 0.04 }), // sage olive HDPE
    new THREE.MeshStandardMaterial({ color: '#bfb9ae', roughness: 0.50, metalness: 0.03 }), // natural ivory HDPE
    new THREE.MeshStandardMaterial({ color: '#3f474f', roughness: 0.42, metalness: 0.08 }), // charcoal HDPE
  ];
  const roofDeckMat = attachStructureWeatherShader(
    new THREE.MeshStandardMaterial({
      color: '#464a50',
      normalMap: roofTex.normalMap,
      roughness: 0.78,
      metalness: 0.2,
    }),
    { porosity: 0.46, snowCapScale: 1.0, cacheId: 'garage-roof' },
  );

  // --- 1. Always-Visible Frame: Corner Posts, Stem Walls, Joists, LEDs, Tracks
  const postW = 0.08 * (0.45 + 0.55 * scale);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(frame, postW, deckY, postW, sx * (halfW - postW / 2), deckY / 2, sz * (halfD - postW / 2), joistMat);
    }
  }

  // Concrete stem-wall perimeter base (strictly hugging walls — zero center slab!)
  const doorW = Math.min(3.0, Math.max(0.28, widthM * 0.52));
  const stemZ = halfD - wallT - stemT / 2;
  const stemX = halfW - wallT - stemT / 2;
  addBox(frame, innerW, stemH, stemT, 0, stemH / 2, -stemZ, stemMat);
  addBox(frame, stemT, stemH, innerD, -stemX, stemH / 2, 0, stemMat);
  addBox(frame, stemT, stemH, innerD, stemX, stemH / 2, 0, stemMat);
  // Crisp dark rubber/anodized base molding strip grounding stem walls to concrete floor
  addBox(frame, innerW, 0.026, stemT + 0.012, 0, 0.013, -stemZ, darkMetalMat);
  addBox(frame, stemT + 0.012, 0.026, innerD, -stemX, 0.013, 0, darkMetalMat);
  addBox(frame, stemT + 0.012, 0.026, innerD, stemX, 0.013, 0, darkMetalMat);
  // Thin anodized cap trim sealing drywall transition above stem wall
  addBox(frame, innerW, 0.014, stemT + 0.008, 0, stemH + 0.007, -stemZ, darkMetalMat);
  addBox(frame, stemT + 0.008, 0.014, innerD, -stemX, stemH + 0.007, 0, darkMetalMat);
  addBox(frame, stemT + 0.008, 0.014, innerD, stemX, stemH + 0.007, 0, darkMetalMat);
  const southSegW = Math.max(0, (innerW - doorW) / 2);
  if (southSegW > 0.08) {
    addBox(frame, southSegW, stemH, stemT, -doorW / 2 - southSegW / 2, stemH / 2, stemZ, stemMat);
    addBox(frame, southSegW, stemH, stemT, doorW / 2 + southSegW / 2, stemH / 2, stemZ, stemMat);
    addBox(frame, southSegW, 0.026, stemT + 0.012, -doorW / 2 - southSegW / 2, 0.013, stemZ, darkMetalMat);
    addBox(frame, southSegW, 0.026, stemT + 0.012, doorW / 2 + southSegW / 2, 0.013, stemZ, darkMetalMat);
  }

  // Exposed ceiling joists & unlit HDR shop LED tubes
  const joistH = Math.min(0.14, H * 0.07) * (0.55 + 0.45 * scale);
  const joistCount = widthM >= 3 ? Math.max(3, Math.round(widthM / 1.4)) : 2;
  for (let i = 1; i < joistCount; i++) {
    const jx = -halfW + (i / joistCount) * widthM;
    addBox(frame, 0.045 * (0.5 + 0.5 * scale), joistH, Math.max(0.1, depthM - wallT * 2), jx, deckY - joistH / 2, 0, joistMat);
  }
  const ledY = deckY - joistH - 0.03 * (0.5 + 0.5 * scale);
  const ledRows = depthM >= 3 ? 2 : 1;
  const fixLen = Math.min(1.8, Math.max(0.18, widthM * 0.45));
  for (let r = 0; r < ledRows; r++) {
    const lz = ledRows === 1 ? 0 : -halfD * 0.36 + (r / (ledRows - 1)) * (depthM * 0.36);
    addBox(frame, fixLen, 0.03 * (0.5 + 0.5 * scale), 0.12 * (0.5 + 0.5 * scale), 0, ledY, lz, galvMat, { castShadow: false });
    addBox(frame, fixLen * 0.92, 0.014, 0.08 * (0.5 + 0.5 * scale), 0, ledY - 0.02, lz, ledHdrMat, { castShadow: false, receiveShadow: false });
  }

  // Overhead garage door steel track rails + chain-drive opener motor rail inside south bay
  if (scale >= 0.45) {
    const trackLen = Math.min(2.2, innerD * 0.55);
    const trackY = Math.min(deckY - joistH - 0.12, Math.max(1.2, deckY * 0.78));
    for (const sx of [-1, 1]) {
      const tx = sx * (doorW / 2 - 0.04);
      addBox(frame, 0.04, 0.04, trackLen, tx, trackY, halfD - wallT - trackLen / 2, galvMat, { castShadow: false });
      addBox(frame, 0.04, Math.max(0.1, deckY - trackY), 0.04, tx, trackY + (deckY - trackY) / 2, halfD - wallT - trackLen + 0.04, galvMat, { castShadow: false });
    }
    // Central chain-drive garage door opener T-rail & motor head
    const opRailLen = Math.min(2.4, innerD * 0.62);
    const opY = Math.min(deckY - joistH - 0.08, trackY + 0.08);
    addBox(frame, 0.055, 0.045, opRailLen, 0, opY, halfD - wallT - opRailLen / 2, darkMetalMat, { castShadow: false });
    addBox(frame, 0.28, 0.18, 0.34, 0, opY - 0.04, halfD - wallT - opRailLen, darkMetalMat);
  }

  // --- 2. Cutaway Walls -----------------------------------------------------
  addDoubleFaceWallPanel(wallNorth, 'north', 0, widthM, 0, deckY, -halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallWest, 'west', 0, depthM, 0, deckY, -halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  addDoubleFaceWallPanel(wallEast, 'east', 0, depthM, 0, deckY, halfW, wallT, extSidingMat, drywallMat, 0.4, 0.5);

  // East wall electrical breaker panel + EMT conduit + GFCI outlet, dark perforated pegboard with
  // hanging tools, nutrient bottle shelf, and 4-stage Reverse Osmosis (RO) water filtration station
  if (scale >= 0.45 && deckY >= 1.6 && innerD >= 2.6) {
    const innerEastX = halfW - wallT - 0.025;
    const panelZ = -Math.min(1.15, innerD * 0.30);
    // Steel electrical breaker panel + door latch/hinge trim + galvanized EMT conduit + GFCI outlet
    addBox(wallEast, 0.055, 0.78, 0.46, innerEastX, 1.42, panelZ, panelBoxMat);
    addBox(wallEast, 0.014, 0.68, 0.36, innerEastX - 0.028, 1.42, panelZ, darkMetalMat);
    addBox(wallEast, 0.020, 0.09, 0.024, innerEastX - 0.036, 1.42, panelZ + 0.14, galvMat);
    addBox(wallEast, 0.018, 0.12, 0.022, innerEastX - 0.032, 1.66, panelZ - 0.175, galvMat);
    addBox(wallEast, 0.018, 0.12, 0.022, innerEastX - 0.032, 1.18, panelZ - 0.175, galvMat);
    addBox(wallEast, 0.022, deckY - 1.82, 0.022, innerEastX + 0.01, (deckY + 1.82) * 0.5, panelZ - 0.10, galvMat);
    addBox(wallEast, 0.022, deckY - 1.82, 0.022, innerEastX + 0.01, (deckY + 1.82) * 0.5, panelZ + 0.10, galvMat);
    addBox(wallEast, 0.036, 0.12, 0.09, innerEastX, 0.92, panelZ, galvMat);

    // Dark-slate framed perforated steel pegboard + believable muted tool silhouettes + HDPE jug shelf
    const pegZ = Math.min(0.65, innerD * 0.18);
    const pegW = Math.min(1.45, innerD * 0.38);
    addBox(wallEast, 0.026, 0.72, pegW, innerEastX + 0.01, 1.46, pegZ, darkMetalMat);
    addBox(wallEast, 0.030, 0.66, pegW - 0.06, innerEastX + 0.005, 1.46, pegZ, pegboardMat, { tilesPerMeter: 3.2 });
    // Tool silhouettes hanging on galvanized peg hooks: trowel, pruning shears, saw, spray wand
    const toolZs = [-0.34, -0.11, 0.12, 0.34];
    for (let ti = 0; ti < toolZs.length; ti++) {
      const tz = pegZ + toolZs[ti]! * pegW;
      // Steel peg hook
      addBox(wallEast, 0.038, 0.012, 0.012, innerEastX - 0.016, 1.66, tz, galvMat);
      if (ti === 0) {
        // Hand trowel (walnut handle + tapered steel blade)
        addBox(wallEast, 0.016, 0.12, 0.026, innerEastX - 0.020, 1.59, tz, toolGripMat);
        addBox(wallEast, 0.008, 0.13, 0.058, innerEastX - 0.022, 1.45, tz, galvMat);
      } else if (ti === 1) {
        // Pruning shears (twin dark handles + short steel jaws)
        addBox(wallEast, 0.014, 0.11, 0.018, innerEastX - 0.020, 1.57, tz - 0.018, toolGripMat, { rotX: 0.16 });
        addBox(wallEast, 0.014, 0.11, 0.018, innerEastX - 0.020, 1.57, tz + 0.018, toolGripMat, { rotX: -0.16 });
        addBox(wallEast, 0.012, 0.075, 0.030, innerEastX - 0.022, 1.49, tz, galvMat);
      } else if (ti === 2) {
        // Pruning saw (curved handle + slim steel blade)
        addBox(wallEast, 0.016, 0.10, 0.044, innerEastX - 0.020, 1.60, tz, toolGripMat);
        addBox(wallEast, 0.006, 0.25, 0.032, innerEastX - 0.022, 1.42, tz, galvMat);
      } else {
        // Brushed aluminum spray wand + brass-grey trigger collar
        addCylinder(wallEast, 0.009, 0.009, 0.34, 8, innerEastX - 0.022, 1.47, tz, galvMat);
        addBox(wallEast, 0.022, 0.07, 0.036, innerEastX - 0.020, 1.62, tz, darkMetalMat);
      }
    }
    // Wall-mounted steel shelf with twin angle brackets & cylindrical horticultural HDPE jugs
    const shelfY = 0.96;
    addBox(wallEast, 0.20, 0.022, pegW, innerEastX - 0.09, shelfY, pegZ, darkMetalMat);
    for (const bs of [-0.38, 0.38]) {
      addBox(wallEast, 0.18, 0.09, 0.020, innerEastX - 0.08, shelfY - 0.055, pegZ + bs * pegW, darkMetalMat);
    }
    const jugHeights = [0.22, 0.25, 0.21, 0.26, 0.20];
    const jugRadii = [0.048, 0.054, 0.046, 0.056, 0.048];
    for (let ji = 0; ji < jugMats.length; ji++) {
      const jz = pegZ - pegW * 0.36 + (ji / (jugMats.length - 1)) * (pegW * 0.72);
      const jr = jugRadii[ji]!;
      const jh = jugHeights[ji]!;
      const bodyH = jh * 0.74;
      const shoulderH = jh * 0.26;
      const jx = innerEastX - 0.09;
      addCylinder(wallEast, jr, jr, bodyH, 12, jx, shelfY + 0.011 + bodyH / 2, jz, jugMats[ji]!);
      addCylinder(wallEast, jr * 0.42, jr, shoulderH, 12, jx, shelfY + 0.011 + bodyH + shoulderH / 2, jz, jugMats[ji]!);
      // Muted horizontal wrap-around product label band
      addCylinder(wallEast, jr + 0.0015, jr + 0.0015, bodyH * 0.44, 12, jx, shelfY + 0.011 + bodyH * 0.48, jz, labelBandMat);
      // Darker ribbed screw cap
      addCylinder(wallEast, jr * 0.42, jr * 0.42, 0.028, 10, jx, shelfY + 0.011 + jh + 0.014, jz, darkMetalMat);
    }

    // Wall-mounted 4-stage Reverse Osmosis (RO) water filtration manifold (tucked on North-East wall)
    if (innerW >= 3.2) {
      const roX = halfW - wallT - 0.62;
      const roZ = -halfD + wallT + 0.09;
      addBox(wallNorth, 0.52, 0.045, 0.14, roX, 1.54, roZ, galvMat);
      // 3 vertical translucent sediment/carbon filter canisters
      for (let ci = -1; ci <= 1; ci++) {
        addBox(wallNorth, 0.11, 0.34, 0.11, roX + ci * 0.15, 1.34, roZ + 0.02, roGlassMat);
        addBox(wallNorth, 0.12, 0.06, 0.12, roX + ci * 0.15, 1.51, roZ + 0.02, blueDrumMat);
      }
      // Horizontal white RO membrane housing mounted on top bracket
      addBox(wallNorth, 0.42, 0.085, 0.085, roX, 1.64, roZ + 0.01, foamInsulMat);
    }
  }

  // South wall with insulated R-8 sectional roll-up garage door + hinge ribs
  const doorH = Math.min(deckY * 0.8, 2.2);
  const sideW = Math.max(0, halfW - doorW / 2);
  if (sideW > 0.05) {
    addDoubleFaceWallPanel(wallSouth, 'south', -halfW + sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
    addDoubleFaceWallPanel(wallSouth, 'south', halfW - sideW / 2, sideW, 0, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  }
  addDoubleFaceWallPanel(wallSouth, 'south', 0, doorW, doorH, deckY, halfD, wallT, extSidingMat, drywallMat, 0.4, 0.5);
  // 4 horizontal sectional garage door panels with interior R-8 white foam-board insulation & steel hinge struts
  const panels = 4;
  const pH = doorH / panels;
  for (let p = 0; p < panels; p++) {
    const py = p * pH + pH / 2;
    addBox(wallSouth, doorW - 0.02, pH - 0.018, wallT * 0.45, 0, py, halfD - wallT * 0.25, doorMat);
    addBox(wallSouth, doorW - 0.12, pH - 0.08, 0.018, 0, py, halfD - wallT * 0.58, foamInsulMat);
    if (p > 0) {
      addBox(wallSouth, doorW - 0.06, 0.028, 0.024, 0, p * pH, halfD - wallT * 0.66, galvMat);
    }
  }

  // --- 3. Roof Deck (flush top at y = H) ------------------------------------
  const roofT = Math.max(0.03, H - deckY);
  addBox(roof, widthM, roofT, depthM, 0, deckY + roofT / 2, 0, roofDeckMat, { tilesPerMeter: 0.3 });
  addPlane(roof, innerW, innerD, 0, deckY - 0.002, 0, drywallMat, { rotX: Math.PI / 2 });

  mergeShellAssembly(asm);
  return asm.root;
}
