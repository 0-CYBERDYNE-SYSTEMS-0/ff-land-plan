/**
 * Shared CC0 PBR texture library, daylight HDRI environment loader, outdoor
 * elevation datum, and high-res procedural botanical alpha-cutout leaf/flower
 * textures for photoreal World3D rendering.
 *
 * Every browser-only asset loader (TextureLoader, HDRLoader, HTMLCanvasElement)
 * degrades cleanly in Node/Vitest environments so unit tests run with zero DOM
 * or network dependencies.
 */
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { WorldArtSession } from '@/three/worldArt';

// ---------------------------------------------------------------------------
// Shared Outdoor Elevation Datum (single source of truth across ground,
// structures, plants, water, atmosphere, animals, and dressing)
// ---------------------------------------------------------------------------

/** Outdoor meadow / pathway grade height in metres for a given plan cell size.
 *  Matches the existing pond contract (`waterSurfaceLayout(cellM).baseY ≈ 0.385 * cellM`
 *  sits cleanly 1.4 cm below lawn grade at `0.44 * cellM` = 0.11 m for cellM=0.25). */
export function outdoorGradeY(cellM: number): number {
  return cellM * 0.44;
}

/** Vertical lift (metres above outdoorGradeY) to top of sculpted raised-bed loam soil. */
export const RAISED_BED_SOIL_LIFT_M = 0.29;

/** Total exterior timber rim height (metres above outdoorGradeY) of a cedar raised bed. */
export const RAISED_BED_RIM_HEIGHT_M = 0.34;

/** Vertical lift (metres above outdoorGradeY) to crown of sculpted in-ground loam mound. */
export const INGROUND_BED_SOIL_LIFT_M = 0.085;

/** Resolve the physical soil surface elevation (metres above y=0) for an outdoor cell. */
export function outdoorCellSurfaceY(slug: string | undefined, cellM: number): number {
  const grade = outdoorGradeY(cellM);
  if (slug === 'raised-bed') return grade + RAISED_BED_SOIL_LIFT_M;
  if (slug === 'inground-bed') return grade + INGROUND_BED_SOIL_LIFT_M;
  return grade;
}

// ---------------------------------------------------------------------------
// CC0 PBR Texture Set Loader (Poly Haven assets in public/textures/pbr/*)
// ---------------------------------------------------------------------------

export type PbrTextureSlot =
  | 'grass'
  | 'soil'
  | 'mulch'
  | 'gravel'
  | 'cedar'
  | 'roof'
  | 'stone'
  | 'bark'
  | 'concrete'
  | 'metal'
  | 'fabric';

export interface PbrTextureSet {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

function isBrowserEnv(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined' && typeof Image !== 'undefined';
}

function baseUrlPrefix(): string {
  const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return base.endsWith('/') ? base : `${base}/`;
}

let sharedLoader: THREE.TextureLoader | null = null;
const baseSetCache = new Map<PbrTextureSlot, PbrTextureSet>();
const repeatSetCache = new Map<string, PbrTextureSet>();
const pendingRepeatClones = new WeakMap<THREE.Texture, Set<THREE.Texture>>();

function isImageReady(tex: THREE.Texture): boolean {
  const img = tex.image as { complete?: boolean; naturalWidth?: number; width?: number } | null | undefined;
  if (!img) return false;
  if (typeof img.complete === 'boolean') return img.complete && (img.naturalWidth ?? 0) > 0;
  return (img.width ?? 0) > 0;
}

function configureTexture(
  tex: THREE.Texture,
  isColor: boolean,
  repeatX: number,
  repeatY: number,
): THREE.Texture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  // Only mark for upload if image data is genuinely decoded; TextureLoader sets
  // needsUpdate = true automatically in its onLoad callback.
  if (isImageReady(tex)) tex.needsUpdate = true;
  return tex;
}

function loadBaseTexture(url: string, isColor: boolean): THREE.Texture {
  if (!sharedLoader) sharedLoader = new THREE.TextureLoader();
  let baseTex: THREE.Texture | null = null;
  baseTex = sharedLoader.load(
    url,
    (loaded) => {
      const clones = pendingRepeatClones.get(loaded);
      if (clones) {
        for (const clone of clones) {
          clone.needsUpdate = true;
        }
        pendingRepeatClones.delete(loaded);
      }
    },
    undefined,
    () => {
      if (baseTex) pendingRepeatClones.delete(baseTex);
    },
  );
  return configureTexture(baseTex, isColor, 1, 1);
}

function getBaseSet(slot: PbrTextureSlot): PbrTextureSet {
  if (!isBrowserEnv()) return { map: null, normalMap: null, roughnessMap: null };
  const hit = baseSetCache.get(slot);
  if (hit) return hit;

  const root = `${baseUrlPrefix()}textures/pbr/${slot}`;
  const set: PbrTextureSet = {
    map: loadBaseTexture(`${root}/diff.jpg`, true),
    normalMap: loadBaseTexture(`${root}/nor.jpg`, false),
    roughnessMap: loadBaseTexture(`${root}/rough.jpg`, false),
  };
  baseSetCache.set(slot, set);
  return set;
}

/**
 * Retrieve a cached CC0 PBR texture set (`map`, `normalMap`, `roughnessMap`)
 * with requested UV repeat. Clones lightweight Three.js Texture wrappers over
 * the same decoded Image bitmap when different repeat scales are needed.
 */
export function getPbrTextureSet(
  slot: PbrTextureSlot,
  repeatX = 1,
  repeatY = repeatX,
): PbrTextureSet {
  if (!isBrowserEnv()) return { map: null, normalMap: null, roughnessMap: null };
  if (Math.abs(repeatX - 1) < 1e-4 && Math.abs(repeatY - 1) < 1e-4) {
    return getBaseSet(slot);
  }
  const key = `${slot}|${repeatX.toFixed(3)}|${repeatY.toFixed(3)}`;
  const hit = repeatSetCache.get(key);
  if (hit) return hit;

  const base = getBaseSet(slot);
  const cloneWithRepeat = (src: THREE.Texture | null, isColor: boolean): THREE.Texture | null => {
    if (!src) return null;
    const c = src.clone();
    c.source = src.source;
    configureTexture(c, isColor, repeatX, repeatY);
    if (!isImageReady(c)) {
      c.version = 0;
      let pending = pendingRepeatClones.get(src);
      if (!pending) {
        pending = new Set<THREE.Texture>();
        pendingRepeatClones.set(src, pending);
      }
      pending.add(c);
    }
    return c;
  };
  const set: PbrTextureSet = {
    map: cloneWithRepeat(base.map, true),
    normalMap: cloneWithRepeat(base.normalMap, false),
    roughnessMap: cloneWithRepeat(base.roughnessMap, false),
  };
  repeatSetCache.set(key, set);
  return set;
}

/** Per-slot calibrated default tangent-space normal strength (boosts subtle
 *  Poly Haven scans like cedar planks, concrete slabs, and brushed metal). */
const DEFAULT_SLOT_NORMAL_SCALE: Record<PbrTextureSlot, number> = {
  grass: 0.95,
  soil: 1.05,
  mulch: 1.15,
  gravel: 1.15,
  cedar: 1.85,
  roof: 1.10,
  stone: 1.00,
  bark: 1.05,
  concrete: 1.85,
  metal: 1.95,
  fabric: 0.95,
};

/** Create a calibrated MeshStandardMaterial wired to a cached CC0 PBR slot. */
export function createPbrMaterial(
  slot: PbrTextureSlot,
  opts: {
    repeatX?: number;
    repeatY?: number;
    color?: THREE.ColorRepresentation;
    roughness?: number;
    metalness?: number;
    normalScale?: number;
    envMapIntensity?: number;
    side?: THREE.Side;
  } = {},
): THREE.MeshStandardMaterial {
  const tex = getPbrTextureSet(slot, opts.repeatX ?? 1, opts.repeatY ?? opts.repeatX ?? 1);
  const ns = opts.normalScale ?? DEFAULT_SLOT_NORMAL_SCALE[slot];
  return new THREE.MeshStandardMaterial({
    color: opts.color ?? 0xffffff,
    map: tex.map,
    normalMap: tex.normalMap,
    normalScale: new THREE.Vector2(ns, ns),
    roughnessMap: tex.roughnessMap,
    roughness: opts.roughness ?? 0.92,
    metalness: opts.metalness ?? 0.0,
    envMapIntensity: opts.envMapIntensity ?? 0.45,
    side: opts.side ?? THREE.FrontSide,
  });
}

// ---------------------------------------------------------------------------
// Real Daylight Sky HDRI Environment Map Loader (Poly Haven CC0 1K HDR)
// ---------------------------------------------------------------------------

/** Soft-compress ultra-bright solar disc texels (>4.0 lum, asymptotically <6.0)
 *  so the static HDRI fallback (Safari/mobile/software/first-frame) never injects
 *  a shadowless second sun into PBR reflections. Handles FloatType & HalfFloatType. */
function stripHdrSolarSpike(hdrTex: THREE.DataTexture): void {
  const img = hdrTex.image as { data?: Float32Array | Uint16Array } | undefined;
  const data = img?.data;
  if (!data || data.length < 4) return;
  const knee = 4.0;
  const headroom = 2.0;
  const isHalf = hdrTex.type === THREE.HalfFloatType && data instanceof Uint16Array;
  const isFloat = hdrTex.type === THREE.FloatType && data instanceof Float32Array;
  if (!isHalf && !isFloat) return;
  let changed = false;
  for (let i = 0; i + 3 < data.length; i += 4) {
    const r = isHalf ? THREE.DataUtils.fromHalfFloat(data[i]!) : data[i]!;
    const g = isHalf ? THREE.DataUtils.fromHalfFloat(data[i + 1]!) : data[i + 1]!;
    const b = isHalf ? THREE.DataUtils.fromHalfFloat(data[i + 2]!) : data[i + 2]!;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (!Number.isFinite(lum) || lum <= knee) continue;
    const excess = lum - knee;
    const compressed = knee + (excess * headroom) / (excess + headroom);
    const scale = compressed / lum;
    if (isHalf) {
      data[i] = THREE.DataUtils.toHalfFloat(r * scale);
      data[i + 1] = THREE.DataUtils.toHalfFloat(g * scale);
      data[i + 2] = THREE.DataUtils.toHalfFloat(b * scale);
    } else {
      data[i] = r * scale;
      data[i + 1] = g * scale;
      data[i + 2] = b * scale;
    }
    changed = true;
  }
  if (changed) hdrTex.needsUpdate = true;
}

/**
 * Asynchronously load the CC0 daylight sky HDRI (`public/textures/hdri/day_sky_1k.hdr`),
 * strip its 60k-nit solar disc spike, pre-filter it through `PMREMGenerator`, and
 * deliver `(envTexture, renderTarget)`.
 * Returns a cancellation callback so disposed engines never overwrite/leak.
 */
export function loadDaylightHdri(
  renderer: THREE.WebGLRenderer,
  onLoaded: (envTexture: THREE.Texture, renderTarget: THREE.WebGLRenderTarget) => void,
): () => void {
  if (!isBrowserEnv()) return () => {};
  let cancelled = false;
  const loader = new HDRLoader();
  const url = `${baseUrlPrefix()}textures/hdri/day_sky_1k.hdr`;
  loader.load(
    url,
    (hdrTex) => {
      if (cancelled) {
        hdrTex.dispose();
        return;
      }
      try {
        stripHdrSolarSpike(hdrTex);
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const envRT = pmrem.fromEquirectangular(hdrTex);
        hdrTex.dispose();
        pmrem.dispose();
        if (cancelled) {
          envRT.dispose();
          return;
        }
        onLoaded(envRT.texture, envRT);
      } catch {
        hdrTex.dispose();
      }
    },
    undefined,
    () => {
      // Non-fatal: caller retains RoomEnvironment fallback
    },
  );
  return () => {
    cancelled = true;
  };
}

// ---------------------------------------------------------------------------
// High-Resolution Procedural Botanical Alpha-Cutout Textures
// ---------------------------------------------------------------------------

export type LeafCardVariant =
  | 'orchard'
  | 'broadleaf'
  | 'tomato'
  | 'serrated'
  | 'feathered'
  | 'squash'
  | 'lettuce'
  | 'marigold'
  | 'nasturtium'
  | 'borage';

const leafTextureCache = new Map<LeafCardVariant, THREE.CanvasTexture>();

/** Downsample sRGB color in linear light, weighting texels by their alpha so
 * transparent gutters do not darken the canopy edges. */
function downsampleCanopyMip(
  source: Uint8Array, width: number, height: number, nextW: number, nextH: number, srgb: Float32Array,
): Uint8Array<ArrayBuffer> {
  const data = new Uint8Array(nextW * nextH * 4);
  const encode = (c: number) => 255 * (c < 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  for (let y = 0; y < nextH; y++) {
    const y0 = Math.floor(y * height / nextH);
    const y1 = Math.floor((y + 1) * height / nextH);
    for (let x = 0; x < nextW; x++) {
      const x0 = Math.floor(x * width / nextW);
      const x1 = Math.floor((x + 1) * width / nextW);
      let r = 0, g = 0, b = 0, alpha = 0;
      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * width + sx) * 4;
          const weight = source[i + 3]!;
          r += srgb[source[i]!]! * weight;
          g += srgb[source[i + 1]!]! * weight;
          b += srgb[source[i + 2]!]! * weight;
          alpha += weight;
        }
      }
      if (alpha === 0) continue;
      const i = (y * nextW + x) * 4;
      data[i] = Math.round(encode(r / alpha));
      data[i + 1] = Math.round(encode(g / alpha));
      data[i + 2] = Math.round(encode(b / alpha));
      data[i + 3] = Math.round(alpha / ((x1 - x0) * (y1 - y0)));
    }
  }
  return data;
}

const VALLEY_ALPHA_CUTOFF = Math.ceil(0.42 * 255);

/** Bias each filtered mip toward the base's alpha-tested area. Keep one visible
 * texel when that area is too small to represent at the coarsest levels. */
function preserveCanopyCoverage(data: Uint8Array, coverage: number): Uint8Array {
  if (coverage === 0) return data;
  const histogram = new Uint32Array(256);
  for (let i = 3; i < data.length; i += 4) {
    const alpha = data[i]!;
    histogram[alpha] = histogram[alpha]! + 1;
  }
  const target = Math.max(1, Math.round(coverage * data.length / 4));
  let atAlphaTest = 0;
  for (let i = VALLEY_ALPHA_CUTOFF; i < histogram.length; i++) atAlphaTest += histogram[i]!;
  if (target === atAlphaTest) return data;
  let covered = 0;
  let cutoff = 255;
  for (; cutoff > 1; cutoff--) {
    covered += histogram[cutoff]!;
    if (covered >= target) break;
  }
  const scale = VALLEY_ALPHA_CUTOFF / cutoff;
  const adjusted = data.slice();
  for (let i = 3; i < data.length; i += 4) adjusted[i] = Math.min(255, Math.floor(data[i]! * scale + 1e-6));
  return adjusted;
}

/** Build an explicit mip pyramid for the orchard and valley alpha-tested cards. */
export function createOrchardCanopyTexture(image: HTMLImageElement): THREE.DataTexture | null {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function' ||
    !image.complete ||
    !image.naturalWidth ||
    !image.naturalHeight
  ) return null;
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const base = new Uint8Array(pixels.length);
  let covered = 0;
  // Canvas reads top-to-bottom. DataTexture uploads bottom-to-top.
  for (let y = 0; y < height; y++) {
    const start = y * width * 4;
    const end = start + width * 4;
    base.set(pixels.subarray(start, end), (height - y - 1) * width * 4);
    for (let i = start + 3; i < end; i += 4) {
      if (pixels[i]! >= VALLEY_ALPHA_CUTOFF) covered++;
    }
  }

  const srgb = Float32Array.from({ length: 256 }, (_, i) => {
    const c = i / 255;
    return c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const texture = new THREE.DataTexture(base, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 4;
  texture.offset.set(0.03, 0.03);
  texture.repeat.set(0.94, 0.94);
  texture.mipmaps = [{ data: base, width, height }];
  let raw = base;
  let w = width, h = height;
  while (w > 1 || h > 1) {
    const nextW = Math.max(1, Math.floor(w / 2));
    const nextH = Math.max(1, Math.floor(h / 2));
    raw = downsampleCanopyMip(raw, w, h, nextW, nextH, srgb);
    w = nextW;
    h = nextH;
    texture.mipmaps.push({ data: preserveCanopyCoverage(raw, covered / (width * height)), width: w, height: h });
  }
  return texture;
}

/** Scope the atlas swap to this scene's draws (including its shadow pass).
 * Orchard structure materials can be cached across worlds. */
export function bindOrchardCanopyArt(scene: THREE.Scene, session: WorldArtSession): (() => void) | undefined {
  const fallback = leafTextureCache.get('orchard');
  if (!fallback || !session.hasSlot('canopy-orchard')) return;
  const materials = new Set<THREE.MeshStandardMaterial>();
  scene.traverse((object) => {
    const material = (object as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (material?.map === fallback) materials.add(material);
  });
  if (materials.size === 0) return;

  const before = scene.onBeforeRender;
  const after = scene.onAfterRender;
  const restore = () => { for (const material of materials) material.map = fallback; };
  scene.onBeforeRender = (...args) => {
    before.apply(scene, args);
    const map = getLeafCardTexture('orchard', session);
    if (map !== fallback) for (const material of materials) material.map = map;
  };
  scene.onAfterRender = (...args) => {
    restore();
    after.apply(scene, args);
  };
  return () => {
    restore();
    scene.onBeforeRender = before;
    scene.onAfterRender = after;
  };
}

function makeCanvas(size = 256): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (!isBrowserEnv()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, size, size);
  return { canvas, ctx };
}

function drawVeinedLeaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  len: number,
  wid: number,
  angle: number,
  baseCol: string,
  tipCol: string,
  veinCol: string,
  serrated = false,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  const grad = ctx.createLinearGradient(0, 0, 0, -len);
  grad.addColorStop(0, baseCol);
  grad.addColorStop(0.65, tipCol);
  grad.addColorStop(1, tipCol);

  ctx.beginPath();
  ctx.moveTo(0, 0);
  if (serrated) {
    const teeth = 6;
    for (let i = 1; i <= teeth; i++) {
      const t = i / teeth;
      const w = Math.sin(t * Math.PI) * wid;
      const y = -t * len;
      ctx.lineTo(w * 1.12, y + len * 0.045);
      ctx.lineTo(w * 0.86, y);
    }
    ctx.lineTo(0, -len * 1.04);
    for (let i = teeth; i >= 1; i--) {
      const t = i / teeth;
      const w = Math.sin(t * Math.PI) * wid;
      const y = -t * len;
      ctx.lineTo(-w * 0.86, y);
      ctx.lineTo(-w * 1.12, y + len * 0.045);
    }
  } else {
    ctx.bezierCurveTo(wid * 1.15, -len * 0.25, wid * 0.92, -len * 0.78, 0, -len);
    ctx.bezierCurveTo(-wid * 0.92, -len * 0.78, -wid * 1.15, -len * 0.25, 0, 0);
  }
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Crisp subtle edge rim so backlit foliage reads sharply
  ctx.strokeStyle = 'rgba(20, 46, 16, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Central midrib + lateral secondary veins
  ctx.strokeStyle = veinCol;
  ctx.lineWidth = Math.max(1.2, wid * 0.075);
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(0, -len * 0.9);
  ctx.stroke();

  ctx.lineWidth = Math.max(0.8, wid * 0.042);
  for (let i = 1; i <= 4; i++) {
    const f = i / 5.2;
    const y0 = -len * f;
    const vw = Math.sin(f * Math.PI) * wid * 0.76;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(vw * 0.55, y0 - len * 0.04, vw, y0 - len * 0.11);
    ctx.moveTo(0, y0);
    ctx.quadraticCurveTo(-vw * 0.55, y0 - len * 0.04, -vw, y0 - len * 0.11);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Build or fetch a cached 256×256 alpha-cutout botanical leaf/flower cluster
 * texture (`SRGBColorSpace`, crisp veining, organic silhouette) for use with
 * `alphaTest: 0.42` + `THREE.DoubleSide` foliage cards.
 */
export function getLeafCardTexture(variant: LeafCardVariant, worldArt?: WorldArtSession): THREE.Texture | null {
  if (!isBrowserEnv()) return null;
  if (variant === 'orchard') {
    const atlas = worldArt?.getTexture('canopy-orchard');
    if (atlas) return atlas;
  }
  const hit = leafTextureCache.get(variant);
  if (hit) return hit;

  const made = makeCanvas(256);
  if (!made) return null;
  const { canvas, ctx } = made;

  if (variant === 'orchard') {
    // Rich dense multi-leaf orchard twig spray (13 overlapping veined apple leaves)
    ctx.strokeStyle = '#5a432d';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 250);
    ctx.quadraticCurveTo(124, 150, 128, 38);
    ctx.stroke();

    const spray: Array<[number, number, number, number, number, string, string]> = [
      [118, 224, 84, 34, -1.12, '#2f5820', '#4f8230'],
      [138, 218, 86, 35, 1.08, '#2b521e', '#497b2d'],
      [122, 194, 92, 37, -0.88, '#386425', '#5d9137'],
      [134, 188, 92, 37, 0.86, '#345e23', '#568934'],
      [116, 162, 94, 38, -1.04, '#3c6a28', '#649a3c'],
      [140, 158, 94, 38, 1.02, '#386526', '#5e9339'],
      [124, 140, 92, 37, -0.62, '#43732c', '#6ea442'],
      [132, 134, 92, 37, 0.60, '#3f6e2a', '#689e3e'],
      [120, 108, 86, 35, -0.44, '#4a7d31', '#77af48'],
      [136, 104, 86, 35, 0.42, '#45772e', '#71a944'],
      [126, 86, 82, 33, -0.18, '#508635', '#80b94d'],
      [132, 84, 80, 32, 0.22, '#4c8033', '#7ab34a'],
      [128, 72, 76, 31, 0.01, '#548c38', '#86c052'],
    ];
    for (const [x, y, l, w, a, c0, c1] of spray) {
      drawVeinedLeaf(ctx, x, y, l, w, a, c0, c1, 'rgba(186,224,126,0.50)', true);
    }
  } else if (variant === 'tomato') {
    // Compound pinnate tomato frond (paired serrated leaflets + terminal leaflet)
    ctx.strokeStyle = '#476e2c';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128, 250);
    ctx.lineTo(128, 52);
    ctx.stroke();
    const pairs: Array<[number, number, number]> = [
      [212, 68, 24],
      [164, 76, 26],
      [114, 68, 23],
    ];
    for (const [y, l, w] of pairs) {
      drawVeinedLeaf(ctx, 126, y, l, w, -1.08, '#386325', '#5a8e36', 'rgba(170,210,115,0.45)', true);
      drawVeinedLeaf(ctx, 130, y - 5, l, w, 1.06, '#355e23', '#558733', 'rgba(170,210,115,0.45)', true);
    }
    drawVeinedLeaf(ctx, 128, 86, 74, 28, 0, '#3e6e29', '#649b3c', 'rgba(182,220,126,0.48)', true);
  } else if (variant === 'feathered') {
    // Delicate feathery carrot/dill/fennel frond
    ctx.strokeStyle = '#497d30';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(128, 250);
    ctx.quadraticCurveTo(126, 140, 128, 22);
    ctx.stroke();
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const y = 225 - t * 182;
      const span = (1 - t * 0.65) * 86;
      for (const side of [-1, 1]) {
        ctx.strokeStyle = i % 2 === 0 ? '#508a34' : '#64a23e';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(128, y);
        ctx.quadraticCurveTo(128 + side * span * 0.5, y - 14, 128 + side * span, y - 24);
        ctx.stroke();
        // Fine feathery sub-pinnae
        for (let j = 1; j <= 4; j++) {
          const f = j / 4.5;
          const bx = 128 + side * span * f;
          const by = y - 24 * f;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + side * 12, by - 14);
          ctx.moveTo(bx, by);
          ctx.lineTo(bx + side * 16, by - 4);
          ctx.stroke();
        }
      }
    }
  } else if (variant === 'squash') {
    // Large deeply lobed pumpkin/zucchini/cucumber palmate leaf
    ctx.save();
    ctx.translate(128, 224);
    const lobes: Array<[number, number, number]> = [
      [-1.08, 118, 44],
      [-0.54, 165, 56],
      [0.0, 198, 64],
      [0.54, 165, 56],
      [1.08, 118, 44],
    ];
    for (const [a, l, w] of lobes) {
      drawVeinedLeaf(ctx, 0, 0, l, w, a, '#2e5d24', '#508935', 'rgba(176,214,132,0.52)', true);
    }
    ctx.restore();
  } else if (variant === 'lettuce') {
    // Ruffled crisphead/romaine/kale leaf with thick pale crisp rib
    ctx.save();
    ctx.translate(128, 246);
    const grad = ctx.createLinearGradient(0, 0, 0, -230);
    grad.addColorStop(0, '#c8df9e');
    grad.addColorStop(0.28, '#6ca540');
    grad.addColorStop(0.85, '#4b862c');
    grad.addColorStop(1, '#5fa037');
    ctx.beginPath();
    ctx.moveTo(0, 0);
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      const ruffle = Math.sin(i * 2.4) * 9;
      const w = Math.sin(Math.pow(t, 0.72) * Math.PI) * 84 + ruffle;
      ctx.lineTo(w, -t * 224);
    }
    ctx.lineTo(0, -232);
    for (let i = 12; i >= 1; i--) {
      const t = i / 12;
      const ruffle = Math.cos(i * 2.4) * 9;
      const w = Math.sin(Math.pow(t, 0.72) * Math.PI) * 84 + ruffle;
      ctx.lineTo(-w, -t * 224);
    }
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    // Crisp central white-green rib
    ctx.strokeStyle = 'rgba(226, 242, 188, 0.85)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -4);
    ctx.lineTo(0, -172);
    ctx.stroke();
    ctx.lineWidth = 2.2;
    for (let i = 1; i <= 5; i++) {
      const f = i / 6;
      const y = -f * 205;
      const vw = Math.sin(Math.pow(f, 0.75) * Math.PI) * 62;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(vw * 0.5, y - 8, vw, y - 24);
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(-vw * 0.5, y - 8, -vw, y - 24);
      ctx.stroke();
    }
    ctx.restore();
  } else if (variant === 'serrated') {
    // Deeply crinkled kale / radish / brassica leaf spray
    drawVeinedLeaf(ctx, 128, 246, 210, 68, -0.18, '#2b5834', '#447b4a', 'rgba(182,218,176,0.58)', true);
    drawVeinedLeaf(ctx, 130, 244, 198, 62, 0.24, '#274f30', '#3f7245', 'rgba(176,214,172,0.55)', true);
  } else if (variant === 'marigold' || variant === 'nasturtium' || variant === 'borage') {
    // Vibrant multi-petal botanical blossom disc
    const petals = variant === 'marigold' ? 18 : variant === 'borage' ? 5 : 6;
    const outerCol = variant === 'marigold' ? '#ff9d14' : variant === 'nasturtium' ? '#f24e1e' : '#4a88ff';
    const innerCol = variant === 'marigold' ? '#ffd22e' : variant === 'nasturtium' ? '#ff9422' : '#85b6ff';
    const centerCol = variant === 'borage' ? '#1c1d30' : '#a84208';
    ctx.save();
    ctx.translate(128, 128);
    for (let ring = 0; ring < (variant === 'marigold' ? 2 : 1); ring++) {
      const rLen = ring === 0 ? 104 : 68;
      const rWid = variant === 'borage' ? 32 : variant === 'marigold' ? 26 : 48;
      for (let i = 0; i < petals; i++) {
        const a = (i / petals) * Math.PI * 2 + ring * 0.22;
        ctx.save();
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, 0, 0, -rLen);
        g.addColorStop(0, innerCol);
        g.addColorStop(1, outerCol);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        if (variant === 'borage') {
          ctx.quadraticCurveTo(rWid, -rLen * 0.4, 0, -rLen);
          ctx.quadraticCurveTo(-rWid, -rLen * 0.4, 0, 0);
        } else {
          ctx.bezierCurveTo(rWid, -rLen * 0.28, rWid * 0.9, -rLen * 0.92, 0, -rLen);
          ctx.bezierCurveTo(-rWid * 0.9, -rLen * 0.92, -rWid, -rLen * 0.28, 0, 0);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.14)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.fillStyle = centerCol;
    ctx.beginPath();
    ctx.arc(0, 0, variant === 'borage' ? 18 : 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // 'broadleaf' — glossy cupped basil / pepper / bean / spinach leaf pair
    drawVeinedLeaf(ctx, 124, 244, 188, 62, -0.34, '#2f6824', '#569c37', 'rgba(182,226,132,0.52)', false);
    drawVeinedLeaf(ctx, 134, 240, 184, 60, 0.36, '#367229', '#61aa3e', 'rgba(188,230,136,0.52)', false);
    drawVeinedLeaf(ctx, 128, 224, 165, 54, 0.02, '#3d7c2d', '#6db846', 'rgba(195,235,142,0.55)', false);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  leafTextureCache.set(variant, tex);
  return tex;
}
