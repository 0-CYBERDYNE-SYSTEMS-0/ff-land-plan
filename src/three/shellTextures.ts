/**
 * Procedural Canvas2D PBR textures for FarmFriend's architectural World3D shells.
 *
 * Zero remote URLs (never taints canvas export), 100% deterministic (seeded math,
 * no Math.random), lightweight 256×256 cached textures, and safe null-texture
 * fallbacks in Node/Vitest where `document` or 2D canvas context is unavailable.
 *
 * All tileable textures use RepeatWrapping with unit repeat (1, 1); geometry
 * UVs are scaled to world meters in `shells/common.ts` so every wall of every
 * size renders crisp, unstretched real-world texture pitch while sharing one
 * cached texture set.
 */
import * as THREE from 'three';

export interface TextureTriplet {
  map: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
}

export interface TexturePair {
  map: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
}

export interface ShellTextureSet {
  mylar: TextureTriplet;
  oxfordCanvas: TexturePair;
  controllerLcd: { map: THREE.CanvasTexture | null };
  brick: TexturePair;
  corrugatedSteel: TexturePair;
  frpPanel: TexturePair;
  bugMesh: TexturePair;
}

function hash2d(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return { canvas, ctx };
  } catch {
    return null;
  }
}

function toTexture(
  canvas: HTMLCanvasElement,
  options: { srgb?: boolean; repeat?: boolean } = {},
): THREE.CanvasTexture {
  const { srgb = true, repeat = true } = options;
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Diamond-embossed reflective silver Mylar (AC Infinity / Gorilla grow tent liner). */
function buildMylarTextures(): TextureTriplet {
  const size = 256;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  const rough = makeCanvas(size, size);
  if (!albedo || !bump || !rough) return { map: null, bumpMap: null, roughnessMap: null };

  const aCtx = albedo.ctx;
  const bCtx = bump.ctx;
  const rCtx = rough.ctx;

  const aImg = aCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);
  const rImg = rCtx.createImageData(size, size);

  const pitch = 16; // 16×16 quilted diamond emboss cells per tile
  const half = pitch / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Staggered diamond Manhattan distance in tile coordinates
      const u = ((x % pitch) - half) / half; // -1..1
      const v = ((y % pitch) - half) / half; // -1..1
      const manhattan = Math.abs(u) + Math.abs(v); // 0 at diamond center, 1 along seam, >1 at corner diamond

      // Dual-phase diamond lattice so both inner & corner diamonds share identical geometry
      const d = manhattan <= 1 ? 1 - manhattan : manhattan - 1;
      // Sharper faceted diamond pyramid bevel with authentic quilted reflection glint
      const height = Math.pow(Math.max(0, Math.min(1, d)), 0.66);
      const crease = d < 0.16 ? 1 - d / 0.16 : 0;

      // Crisp directional bevel highlight (top-left catches light, bottom-right shades)
      const cellX = Math.floor(x / pitch);
      const cellY = Math.floor(y / pitch);
      const grain = (hash2d(x, y) - 0.5) * 6;
      const cellVar = (hash2d(cellX * 7 + 3, cellY * 11 + 5) - 0.5) * 8;
      const facetSign = (u + v) * (manhattan <= 1 ? -1 : 1);
      const bevel = facetSign * 22;

      // Gleaming quilted silver Mylar (#e0e6ee) with crisp dark pressed diamond seams
      const baseR = 220 + bevel + height * 20 - crease * 46 + grain + cellVar;
      const baseG = 226 + bevel + height * 20 - crease * 44 + grain + cellVar;
      const baseB = 234 + bevel + height * 22 - crease * 40 + grain + cellVar;

      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = Math.max(0, Math.min(255, Math.round(baseR)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB)));
      aImg.data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(height * 242 + 8 + grain * 0.5)));
      bImg.data[idx + 0] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;

      // Glossy specular diamond crowns (~0.16) vs satin pressed valley seams (~0.56)
      const rVal = Math.max(0, Math.min(255, Math.round(40 + crease * 102 + (1 - height) * 28 + grain * 0.5)));
      rImg.data[idx + 0] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
    roughnessMap: toTexture(rough.canvas, { srgb: false }),
  };
}

/** 1680D matte blackout Oxford canvas weave with subtle stitched panel seams. */
function buildOxfordCanvasTextures(): TexturePair {
  const size = 256;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!albedo || !bump) return { map: null, bumpMap: null };

  const aImg = albedo.ctx.createImageData(size, size);
  const bImg = bump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tight 4px heavy basketweave + 32px ripstop reinforcement grid (1680D Oxford feel)
      const bx = x & 3;
      const by = y & 3;
      const cellAlt = ((x >> 2) + (y >> 2)) & 1;
      const strand = cellAlt === 0 ? Math.sin((bx / 4) * Math.PI) : Math.sin((by / 4) * Math.PI);
      const ripstop = (x % 32 === 0 || y % 32 === 0) ? 1 : 0;
      const micro = (hash2d(x, y) - 0.5) * 4;

      // Reinforced double-stitched panel seam along x = 2..6 and y = 126..130
      const vSeam = x >= 2 && x <= 6 ? 1 : 0;
      const hSeam = y >= 126 && y <= 130 ? 1 : 0;
      const stitch = ((x === 3 || x === 5) && (y % 8 < 4)) || ((y === 127 || y === 129) && (x % 8 < 4)) ? 1 : 0;

      const base = 42 + strand * 10 + ripstop * 7 + micro - (vSeam || hSeam ? 7 : 0) + stitch * 22;
      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = Math.max(0, Math.min(255, Math.round(base)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base + 3)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base + 8)));
      aImg.data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(88 + strand * 105 + ripstop * 28 + (vSeam || hSeam ? 32 : 0) + stitch * 32)));
      bImg.data[idx + 0] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
  };
}

/** AC Infinity Controller 69 style backlit digital environmental LCD screen. */
function buildControllerLcdTexture(): { map: THREE.CanvasTexture | null } {
  const w = 256;
  const h = 160;
  const out = makeCanvas(w, h);
  if (!out) return { map: null };
  const { canvas, ctx } = out;

  // Deep obsidian OLED display background
  ctx.fillStyle = '#070b10';
  ctx.fillRect(0, 0, w, h);

  // Subtle recessed bezel border
  ctx.strokeStyle = '#1f2937';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  // Top status bar
  ctx.fillStyle = '#0d1520';
  ctx.fillRect(10, 10, w - 20, 26);

  // AUTO badge
  ctx.fillStyle = '#065f46';
  ctx.fillRect(16, 15, 48, 16);
  ctx.fillStyle = '#6ee7b7';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('AUTO', 24, 27);

  // Channel label
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('CLOUDLAB · PRO', 74, 27);

  // Glowing cyan/emerald telemetry readouts
  ctx.fillStyle = '#22d3ee';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('75°F', 18, 82);

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 34px monospace';
  ctx.fillText('58%', 124, 82);

  // Sub-row: VPD & Target
  ctx.fillStyle = '#a7f3d0';
  ctx.font = 'bold 20px monospace';
  ctx.fillText('1.1 kPa', 18, 114);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('VPD OK', 132, 112);

  // Bottom fan-level stepped LED bar
  ctx.fillStyle = '#64748b';
  ctx.font = 'bold 10px monospace';
  ctx.fillText('FAN', 18, 142);
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = i < 6 ? '#10b981' : '#1e293b';
    ctx.fillRect(52 + i * 18, 130, 13, 14);
  }

  return { map: toTexture(canvas, { srgb: true, repeat: false }) };
}

/** Weathered red/terracotta brick with lime mortar joints (greenhouse knee wall). */
function buildBrickTextures(): TexturePair {
  const size = 256;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!albedo || !bump) return { map: null, bumpMap: null };

  const aCtx = albedo.ctx;
  const bCtx = bump.ctx;

  // Sandy lime mortar background with deep recessed bump valley
  aCtx.fillStyle = '#bfb6a5';
  aCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#222222';
  bCtx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rowH = size / rows;
  const colW = size / cols;
  const mortar = 3.5;

  const palette = ['#964d3a', '#824130', '#a35842', '#73382a', '#8c4936', '#7b3e2e'];

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const bx = c * colW + offset + mortar * 0.5;
      const by = r * rowH + mortar * 0.5;
      const bw = colW - mortar;
      const bh = rowH - mortar;
      const h = hash2d(((c + cols) % cols) * 13 + r * 31, r * 17 + 7);
      aCtx.fillStyle = palette[Math.floor(h * palette.length)]!;
      aCtx.fillRect(bx, by, bw, bh);

      // Subtle sunlit chamfer highlight on top edge & mortar shadow underlip on bottom edge
      aCtx.fillStyle = 'rgba(255,238,220,0.14)';
      aCtx.fillRect(bx, by, bw, 3);
      aCtx.fillStyle = 'rgba(26,12,8,0.20)';
      aCtx.fillRect(bx, by + bh - 3, bw, 3);

      const bumpShade = Math.round(196 + h * 44);
      bCtx.fillStyle = `rgb(${bumpShade},${bumpShade},${bumpShade})`;
      bCtx.fillRect(bx, by, bw, bh);
    }
  }

  // Fine mineral grain across brick & mortar
  const aImg = aCtx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const x = i % size;
    const y = (i / size) | 0;
    const n = (hash2d(x * 3, y * 5) - 0.5) * 14;
    const o = i * 4;
    aImg.data[o + 0] = Math.max(0, Math.min(255, aImg.data[o + 0]! + n));
    aImg.data[o + 1] = Math.max(0, Math.min(255, aImg.data[o + 1]! + n));
    aImg.data[o + 2] = Math.max(0, Math.min(255, aImg.data[o + 2]! + n));
  }
  aCtx.putImageData(aImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
  };
}

/** Corrugated Corten/marine-oxide steel ribbing (ISO shipping container). */
function buildCorrugatedSteelTextures(): TexturePair {
  const size = 256;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!albedo || !bump) return { map: null, bumpMap: null };

  const aImg = albedo.ctx.createImageData(size, size);
  const bImg = bump.ctx.createImageData(size, size);
  const cycles = 8; // 8 trapezoidal steel corrugations across 256px

  for (let y = 0; y < size; y++) {
    const streak = (hash2d(0, y) - 0.5) * 4;
    for (let x = 0; x < size; x++) {
      const phase = ((x / size) * cycles) % 1;
      // Trapezoidal corrugation profile: flat valley, slope up, flat crest, slope down
      let profile = 0;
      let slopeShade = 0;
      if (phase < 0.25) {
        profile = 0.08;
        slopeShade = -14;
      } else if (phase < 0.40) {
        profile = 0.08 + ((phase - 0.25) / 0.15) * 0.88;
        slopeShade = 18;
      } else if (phase < 0.72) {
        profile = 0.96;
        slopeShade = 6;
      } else if (phase < 0.87) {
        profile = 0.96 - ((phase - 0.72) / 0.15) * 0.88;
        slopeShade = -22;
      } else {
        profile = 0.08;
        slopeShade = -14;
      }

      const vStreak = (hash2d(x >> 1, y >> 3) - 0.5) * 10;
      const grain = (hash2d(x, y) - 0.5) * 6;
      // Weathered marine oxide red-rust container steel (#7e3b2b base)
      const r = 128 + slopeShade + vStreak + grain + streak;
      const g = 60 + slopeShade * 0.65 + vStreak * 0.55 + grain * 0.7;
      const b = 45 + slopeShade * 0.55 + vStreak * 0.45 + grain * 0.6;

      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = Math.max(0, Math.min(255, Math.round(r)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      aImg.data[idx + 3] = 255;

      const bVal = Math.max(0, Math.min(255, Math.round(profile * 235 + 10 + grain * 0.5)));
      bImg.data[idx + 0] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
  };
}

/** Hygienic satin white FRP wall panels with vertical divider moldings. */
function buildFrpPanelTextures(): TexturePair {
  const size = 256;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!albedo || !bump) return { map: null, bumpMap: null };

  const aImg = albedo.ctx.createImageData(size, size);
  const bImg = bump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Crisp vertical cleanroom PVC H-channel divider molding every 128px
      const mod = x % 128;
      const dividerLip = mod < 5 || mod > 124;
      const dividerEdge = mod === 4 || mod === 125;
      const dividerCenter = mod === 0 || mod === 1 || mod === 2;
      // Subtle cleanroom fiberglass orange-peel pebble micro-texture
      const pebble = (hash2d(x >> 1, y >> 1) - 0.5) * 4.5 + (hash2d(x, y) - 0.5) * 2.5;
      const base = dividerEdge ? 196 : dividerCenter ? 228 : dividerLip ? 236 : 246 + pebble;

      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = Math.max(0, Math.min(255, Math.round(base)));
      aImg.data[idx + 1] = Math.max(0, Math.min(255, Math.round(base + 1)));
      aImg.data[idx + 2] = Math.max(0, Math.min(255, Math.round(base + 3)));
      aImg.data[idx + 3] = 255;

      const bVal = dividerEdge ? 68 : dividerCenter ? 220 : dividerLip ? 185 : Math.round(128 + pebble * 6);
      bImg.data[idx + 0] = Math.max(0, Math.min(255, bVal));
      bImg.data[idx + 1] = Math.max(0, Math.min(255, bVal));
      bImg.data[idx + 2] = Math.max(0, Math.min(255, bVal));
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
  };
}

/** Fine dark fiberglass passive intake bug-mesh screen grid. */
function buildBugMeshTextures(): TexturePair {
  const size = 128;
  const albedo = makeCanvas(size, size);
  const bump = makeCanvas(size, size);
  if (!albedo || !bump) return { map: null, bumpMap: null };

  const aImg = albedo.ctx.createImageData(size, size);
  const bImg = bump.ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wireX = (x & 3) === 0;
      const wireY = (y & 3) === 0;
      const isWire = wireX || wireY;
      const cross = wireX && wireY;
      const c = cross ? 54 : isWire ? 42 : 16;
      const idx = (y * size + x) * 4;
      aImg.data[idx + 0] = c;
      aImg.data[idx + 1] = c + 2;
      aImg.data[idx + 2] = c + 5;
      aImg.data[idx + 3] = 255;

      const bVal = cross ? 220 : isWire ? 165 : 30;
      bImg.data[idx + 0] = bVal;
      bImg.data[idx + 1] = bVal;
      bImg.data[idx + 2] = bVal;
      bImg.data[idx + 3] = 255;
    }
  }

  albedo.ctx.putImageData(aImg, 0, 0);
  bump.ctx.putImageData(bImg, 0, 0);

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
  };
}

let cachedTextures: ShellTextureSet | null = null;

/** Lazily build and cache the lightweight procedural PBR texture set once. */
export function getShellTextures(): ShellTextureSet {
  if (cachedTextures) return cachedTextures;
  cachedTextures = {
    mylar: buildMylarTextures(),
    oxfordCanvas: buildOxfordCanvasTextures(),
    controllerLcd: buildControllerLcdTexture(),
    brick: buildBrickTextures(),
    corrugatedSteel: buildCorrugatedSteelTextures(),
    frpPanel: buildFrpPanelTextures(),
    bugMesh: buildBugMeshTextures(),
  };
  return cachedTextures;
}

/** Dispose all cached procedural shell textures (optional explicit teardown). */
export function disposeShellTextureCache(): void {
  if (!cachedTextures) return;
  const all = [
    cachedTextures.mylar.map,
    cachedTextures.mylar.bumpMap,
    cachedTextures.mylar.roughnessMap,
    cachedTextures.oxfordCanvas.map,
    cachedTextures.oxfordCanvas.bumpMap,
    cachedTextures.controllerLcd.map,
    cachedTextures.brick.map,
    cachedTextures.brick.bumpMap,
    cachedTextures.corrugatedSteel.map,
    cachedTextures.corrugatedSteel.bumpMap,
    cachedTextures.frpPanel.map,
    cachedTextures.frpPanel.bumpMap,
    cachedTextures.bugMesh.map,
    cachedTextures.bugMesh.bumpMap,
  ];
  for (const tex of all) tex?.dispose();
  cachedTextures = null;
}
