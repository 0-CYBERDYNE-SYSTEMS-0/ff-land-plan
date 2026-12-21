/**
 * Photoreal architectural 3D structures and pipe-model orchard fruit tree for
 * outdoor World3D plots.
 *
 * Design principles:
 *  - Every structure shares a single small, calibrated PBR material library
 *    (~11 materials backed by CC0 Poly Haven textures in public/textures/pbr/*
 *    and procedural botanical alpha-cutout textures in pbrAssets.ts) so all
 *    outdoor structures across a farm batch into ~10–15 draw calls total.
 *  - Architectural buildings (greenhouse, polytunnel, shed, chicken-coop,
 *    compost-bin, barn, cold-frame, gate) are built parametrically for their
 *    exact painted footprint `(widthM, depthM)` so mullions, galvanized hoops,
 *    roof pitches, and doorways keep authentic real-world proportions with
 *    zero stretching or gaps.
 *  - Grounded outdoor structures include a 4 cm subterranean footing skirt
 *    (`y = -0.04 m`) so nothing ever floats on the outdoor grade plane.
 *  - 100% deterministic (Mulberry32 PRNG; zero Math.random()) and 100% safe
 *    in headless Node/Vitest runs.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPbrMaterial, getLeafCardTexture } from '@/three/pbrAssets';
import { attachCanopyWeatherShader, attachGlazingWeatherShader, attachStructureWeatherShader } from '@/three/weatherSurface';

// ---------------------------------------------------------------------------
// Public Types
// ---------------------------------------------------------------------------

export type RealMaterialKey =
  | 'cedar'
  | 'roof'
  | 'stone'
  | 'soil'
  | 'bark'
  | 'metal'
  | 'accent'
  | 'fruit'
  | 'glass'
  | 'poly'
  | 'orchard-leaf';

export interface RealStructurePart {
  matKey: RealMaterialKey;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  castShadow: boolean;
  receiveShadow: boolean;
}

export interface LinearStructureKit {
  /** One segment spanning `cellM` centered at origin along local +X (-cellM/2 .. +cellM/2). */
  spanParts: RealStructurePart[];
  /** Optional vertical post placed at endpoints, corners, and regular stride intervals. */
  postParts: RealStructurePart[];
  /** Cell stride between intermediate posts along straight runs (0 = no posts). */
  postStride: number;
  /** Whether spans cast shadows (false for low drip irrigation tubing). */
  castShadow: boolean;
}

export const REAL_STRUCTURE_SLUGS: ReadonlySet<string> = new Set([
  'greenhouse',
  'polytunnel',
  'shed',
  'chicken-coop',
  'fruit-tree',
  'compost-bin',
  'rain-barrel',
  'beehive',
  'trellis',
  'fence',
  'picket-fence',
  'gate',
  'barn',
  'cold-frame',
  'hay-bale',
  'crate-stack',
  'water-tap',
  'ibc-tote',
  'irrigation-line',
  'signpost',
  'scarecrow',
  'grow-tent',
  'container-farm',
  'garage-building',
  'mushroom-chamber',
  'shade-house',
  'houseplant-cabinet',
]);

export const REAL_LINEAR_SLUGS: ReadonlySet<string> = new Set([
  'trellis',
  'fence',
  'picket-fence',
  'irrigation-line',
]);

export function isRealStructureSlug(slug: string): boolean {
  return REAL_STRUCTURE_SLUGS.has(slug);
}

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32)
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// ---------------------------------------------------------------------------
// Shared Curated PBR Material Library (~11 Materials Across All Outdoor World)
// ---------------------------------------------------------------------------

let sharedMaterials: Record<RealMaterialKey, THREE.Material> | null = null;

function tagMat<T extends THREE.Material>(mat: T, matKey: RealMaterialKey): T {
  mat.userData = { ...mat.userData, photoreal: true, matKey };
  return mat;
}

export function getRealStructureMaterials(): Record<RealMaterialKey, THREE.Material> {
  if (sharedMaterials) return sharedMaterials;

  const cedar = createPbrMaterial('cedar', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.02,
    normalScale: 0.92,
    envMapIntensity: 0.42,
  });
  cedar.vertexColors = true;

  const roof = createPbrMaterial('roof', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.36,
    metalness: 0.58,
    normalScale: 1.05,
    envMapIntensity: 1.12,
  });
  roof.vertexColors = true;

  const stone = createPbrMaterial('stone', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.91,
    metalness: 0.02,
    normalScale: 1.0,
    envMapIntensity: 0.34,
  });
  stone.vertexColors = true;

  const soil = createPbrMaterial('soil', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0.0,
    normalScale: 0.95,
    envMapIntensity: 0.24,
  });
  soil.vertexColors = true;

  const bark = createPbrMaterial('bark', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    normalScale: 1.1,
    envMapIntensity: 0.30,
  });
  bark.vertexColors = true;

  const metal = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.76,
    envMapIntensity: 1.1,
    vertexColors: true,
  });

  const accent = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.58,
    metalness: 0.04,
    envMapIntensity: 0.48,
    vertexColors: true,
  });

  const fruit = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.24,
    metalness: 0.02,
    envMapIntensity: 0.95,
    vertexColors: true,
  });

  const glass = new THREE.MeshStandardMaterial({
    color: 0xdcf2fd,
    roughness: 0.06,
    metalness: 0,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    envMapIntensity: 1.72,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const poly = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.32,
    metalness: 0.04,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    envMapIntensity: 0.95,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  attachStructureWeatherShader(cedar, { porosity: 0.88, snowCapScale: 1.0, cacheId: 'cedar' });
  attachStructureWeatherShader(roof, { porosity: 0.25, snowCapScale: 1.0, cacheId: 'roof' });
  attachStructureWeatherShader(stone, { porosity: 0.82, snowCapScale: 0.95, cacheId: 'stone' });
  attachStructureWeatherShader(soil, { porosity: 0.95, snowCapScale: 1.0, cacheId: 'soil' });
  attachStructureWeatherShader(bark, { porosity: 0.90, snowCapScale: 0.85, cacheId: 'bark' });
  attachStructureWeatherShader(metal, { porosity: 0.18, snowCapScale: 0.65, cacheId: 'metal' });
  attachStructureWeatherShader(accent, { porosity: 0.45, snowCapScale: 0.80, cacheId: 'accent' });
  attachGlazingWeatherShader(glass, { isPoly: false, cacheId: 'struct-glass' });
  attachGlazingWeatherShader(poly, { isPoly: true, cacheId: 'struct-poly' });

  const orchardTex = getLeafCardTexture('orchard');
  const orchardLeaf = attachCanopyWeatherShader(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: orchardTex ?? null,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.0,
      envMapIntensity: 0.42,
    }),
    { cacheId: 'orchard-leaf', windFlutter: true },
  );

  sharedMaterials = {
    cedar: tagMat(cedar, 'cedar'),
    roof: tagMat(roof, 'roof'),
    stone: tagMat(stone, 'stone'),
    soil: tagMat(soil, 'soil'),
    bark: tagMat(bark, 'bark'),
    metal: tagMat(metal, 'metal'),
    accent: tagMat(accent, 'accent'),
    fruit: tagMat(fruit, 'fruit'),
    glass: tagMat(glass, 'glass'),
    poly: tagMat(poly, 'poly'),
    'orchard-leaf': tagMat(orchardLeaf, 'orchard-leaf'),
  };
  return sharedMaterials;
}

// ---------------------------------------------------------------------------
// Palette Constants (Calibrated for AgX/ACES Daylight Realism)
// ---------------------------------------------------------------------------

const COL = {
  cedarWarm: 0xf3dfbf,
  cedarMid: 0xddc49f,
  cedarDark: 0xa58b6b,
  cedarTrim: 0x6f5741,
  barnRed: 0xb84436,
  paintCream: 0xf4eee0,
  paintIvory: 0xe9dfc8,
  paintWhite: 0xf8f6f0,
  roofGalv: 0xf2f6f8,
  roofZinc: 0xbac3c9,
  stoneBase: 0xc2beb6,
  stoneDark: 0x98948d,
  mullionCharcoal: 0x3b4248,
  ironDark: 0x2c3035,
  galvBright: 0xcbd3da,
  galvMid: 0xb2bcc4,
  wireDark: 0x525b63,
  wireSilver: 0x8d979f,
  brass: 0xcfa246,
  terracotta: 0xba5d3b,
  trayDark: 0x2d3832,
  seedlingGreen: 0x568d3a,
  barrelForest: 0x385249,
  polyMilky: 0xf4f6f0,
  ibcPoly: 0xdfecf4,
  ibcWater: 0x5a9ec4,
  ibcCapBlue: 0x255e99,
  hdpeBlack: 0x282d32,
  strawGold: 0xdab85f,
  twineBrown: 0x85663a,
  soilFresh: 0x6e5838,
  soilMid: 0x4b3826,
  soilRich: 0x2e231a,
  glassClear: 0xffffff,
  redValve: 0xbc2f27,
  flannelRed: 0xa83b31,
  denimBlue: 0x3e5676,
  burlap: 0xc9aa76,
  tentOxford: 0x25292f,
};

// ---------------------------------------------------------------------------
// Architectural Geometry Builder (Guaranteed Normalized Non-Indexed Parts)
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const tmpColor = new THREE.Color();
const tmpDir = new THREE.Vector3();
const tmpMid = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpMat4 = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

function applyWorldBoxUVs(geo: THREE.BufferGeometry, uvScale: number, rotateUV = false): void {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    let u: number;
    let v: number;
    if (ay >= ax && ay >= az) {
      u = x * uvScale;
      v = z * uvScale;
    } else if (ax >= az) {
      u = z * uvScale;
      v = y * uvScale;
    } else {
      u = x * uvScale;
      v = y * uvScale;
    }
    if (rotateUV) {
      uv[i * 2] = v;
      uv[i * 2 + 1] = u;
    } else {
      uv[i * 2] = u;
      uv[i * 2 + 1] = v;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function normalizeAndColor(
  src: THREE.BufferGeometry,
  colorHex: number,
  options: {
    boxUVScale?: number;
    rotateUV?: boolean;
    groundAO?: boolean;
    keepExistingColors?: boolean;
  } = {},
): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const pos = geo.getAttribute('position');
  if (options.boxUVScale !== undefined) {
    applyWorldBoxUVs(geo, options.boxUVScale, options.rotateUV);
  } else if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  if (!options.keepExistingColors || !geo.getAttribute('color')) {
    tmpColor.setHex(colorHex);
    const col = new Float32Array(pos.count * 3);
    const aoOn = options.groundAO ?? true;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const ao = aoOn && y < 0.18 ? 0.85 + 0.15 * Math.max(0, y / 0.18) : 1.0;
      col[i * 3] = tmpColor.r * ao;
      col[i * 3 + 1] = tmpColor.g * ao;
      col[i * 3 + 2] = tmpColor.b * ao;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  // Strip any extra attributes (e.g. tangent) so mergeGeometries never mismatches.
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') {
      geo.deleteAttribute(attr);
    }
  }
  return geo;
}

class ArchBuilder {
  private buckets = new Map<RealMaterialKey, THREE.BufferGeometry[]>();

  private push(matKey: RealMaterialKey, geo: THREE.BufferGeometry): void {
    let list = this.buckets.get(matKey);
    if (!list) {
      list = [];
      this.buckets.set(matKey, list);
    }
    list.push(geo);
  }

  /** Axis-aligned or Euler-rotated box with metre-scale triplanar UVs. */
  box(
    matKey: RealMaterialKey,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; uvScale?: number; rotateUV?: boolean; groundAO?: boolean } = {},
  ): void {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    // Glazing has one optical interface. The shortest axis specifies its normal.
    const thin = Math.min(w, h, d);
    const raw = matKey !== 'glass' ? new THREE.BoxGeometry(w, h, d)
      : thin === h ? new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)
      : thin === w ? new THREE.PlaneGeometry(d, h).rotateY(Math.PI / 2)
      : new THREE.PlaneGeometry(w, h);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    const uvScale = opts.uvScale ?? (matKey === 'roof' ? 1.25 : matKey === 'stone' ? 1.3 : 0.9);
    // Compute UVs in local box space before rotation so sloped roofs keep corrugations aligned.
    applyWorldBoxUVs(nonIdx, uvScale, opts.rotateUV);
    if (opts.rx || opts.ry || opts.rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      nonIdx.applyMatrix4(m);
    }
    nonIdx.translate(cx, cy, cz);
    const groundAO = opts.groundAO ?? (matKey !== 'glass' && matKey !== 'poly');
    const out = normalizeAndColor(nonIdx, colorHex, { groundAO });
    nonIdx.dispose();
    this.push(matKey, out);
  }

  /** Oriented rectangular timber or metal beam spanning point p0 to p1. */
  beam(
    matKey: RealMaterialKey,
    p0: [number, number, number],
    p1: [number, number, number],
    thickX: number,
    thickZ: number,
    colorHex: number,
    uvScale = 0.9,
  ): void {
    tmpDir.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const len = tmpDir.length();
    if (len < 1e-4) return;
    const raw = new THREE.BoxGeometry(thickX, len, thickZ);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    applyWorldBoxUVs(nonIdx, uvScale, false);
    tmpDir.divideScalar(len);
    // Handle anti-parallel to UP cleanly.
    if (tmpDir.y < -0.9999) {
      tmpQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    } else {
      tmpQuat.setFromUnitVectors(UP, tmpDir);
    }
    tmpMid.set((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5);
    tmpMat4.compose(tmpMid, tmpQuat, ONE);
    nonIdx.applyMatrix4(tmpMat4);
    const out = normalizeAndColor(nonIdx, colorHex, { groundAO: matKey !== 'glass' && matKey !== 'poly' });
    nonIdx.dispose();
    this.push(matKey, out);
  }

  /** Smooth cylinder / pole / pipe. */
  cyl(
    matKey: RealMaterialKey,
    rTop: number,
    rBot: number,
    len: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; openEnded?: boolean; groundAO?: boolean } = {},
  ): void {
    if (len <= 1e-4) return;
    const raw = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, opts.openEnded ?? false);
    if (opts.rx || opts.ry || opts.rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      raw.applyMatrix4(m);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeAndColor(raw, colorHex, { groundAO: opts.groundAO ?? (matKey !== 'glass' && matKey !== 'poly') });
    raw.dispose();
    this.push(matKey, out);
  }

  /** Smooth curved pipe/hoop/elbow along 3D control points. */
  tube(
    matKey: RealMaterialKey,
    pts: THREE.Vector3[],
    radius: number,
    tubularSegs: number,
    radialSegs: number,
    colorHex: number,
  ): void {
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.2);
    const raw = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
    const out = normalizeAndColor(raw, colorHex, { groundAO: false });
    raw.dispose();
    this.push(matKey, out);
  }

  /** Lathe-turned body (barrels, terracotta pots, bells, hats). */
  lathe(
    matKey: RealMaterialKey,
    profile: Array<[number, number]>,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { groundAO?: boolean } = {},
  ): void {
    const v2 = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.0005, r), y));
    const raw = new THREE.LatheGeometry(v2, segs);
    raw.translate(cx, cy, cz);
    const out = normalizeAndColor(raw, colorHex, { groundAO: opts.groundAO ?? true });
    raw.dispose();
    this.push(matKey, out);
  }

  /** Clean extruded 2D XY polygon wall centered at zPos (gables, gambrels). */
  extrudeXY(
    matKey: RealMaterialKey,
    pts: Array<[number, number]>,
    thick: number,
    zPos: number,
    colorHex: number,
    opts: { uvScale?: number; rotateUV?: boolean; groundAO?: boolean } = {},
  ): void {
    if (pts.length < 3) return;
    const shape = new THREE.Shape();
    shape.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i]![0], pts[i]![1]);
    }
    shape.closePath();
    const raw = matKey === 'glass' ? new THREE.ShapeGeometry(shape)
      : new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
    raw.translate(0, 0, matKey === 'glass' ? zPos : zPos - thick * 0.5);
    const out = normalizeAndColor(raw, colorHex, {
      boxUVScale: opts.uvScale ?? 0.9,
      rotateUV: opts.rotateUV,
      groundAO: opts.groundAO ?? (matKey !== 'glass' && matKey !== 'poly'),
    });
    raw.dispose();
    this.push(matKey, out);
  }

  /** Smooth sphere (oblate apples, finials, domed mounds). */
  sphere(
    matKey: RealMaterialKey,
    radius: number,
    wSegs: number,
    hSegs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { sx?: number; sy?: number; sz?: number; groundAO?: boolean } = {},
  ): void {
    const raw = new THREE.SphereGeometry(radius, wSegs, hSegs);
    if (opts.sx || opts.sy || opts.sz) {
      raw.scale(opts.sx ?? 1, opts.sy ?? 1, opts.sz ?? 1);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeAndColor(raw, colorHex, { groundAO: opts.groundAO ?? false });
    raw.dispose();
    this.push(matKey, out);
  }

  /** Add pre-built normalized non-indexed geometry directly. */
  raw(matKey: RealMaterialKey, geo: THREE.BufferGeometry): void {
    this.push(matKey, geo);
  }

  /** Rotate all accumulated geometries around Y by `rad` (e.g. Math.PI / 2). */
  rotateAllY(rad: number): void {
    if (Math.abs(rad) < 1e-6) return;
    const m = new THREE.Matrix4().makeRotationY(rad);
    for (const list of this.buckets.values()) {
      for (const g of list) g.applyMatrix4(m);
    }
  }

  /** Finalize into merged RealStructurePart[] (1 geometry per used material). */
  finalize(castShadowOverride?: boolean): RealStructurePart[] {
    const mats = getRealStructureMaterials();
    const parts: RealStructurePart[] = [];
    for (const [matKey, geos] of this.buckets) {
      if (geos.length === 0) continue;
      const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
      if (!merged) {
        for (const g of geos) g.dispose();
        continue;
      }
      if (geos.length > 1) {
        for (const g of geos) g.dispose();
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const mat = mats[matKey];
      const transparent = Boolean(mat.transparent);
      const castShadow = castShadowOverride !== undefined ? castShadowOverride && !transparent : !transparent;
      const receiveShadow = !transparent;
      parts.push({ matKey, material: mat, geometry: merged, castShadow, receiveShadow });
    }
    return parts;
  }
}

// ---------------------------------------------------------------------------
// 1. GREENHOUSE — Architectural Cedar & Glass Hobby/Market Glasshouse
// ---------------------------------------------------------------------------

function buildGreenhouse(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = widthM > depthM + 0.05;
  const span = clamp((rotate90 ? depthM : widthM) - 0.10, 1.7, 5.4);
  const length = clamp((rotate90 ? widthM : depthM) - 0.10, 2.0, 6.6);
  const halfW = span * 0.5;
  const halfL = length * 0.5;

  const stoneH = 0.14;
  const kneeH = 0.58;
  const eaveH = 1.98;
  const pitch = (30 * Math.PI) / 180;
  const rise = clamp(halfW * Math.tan(pitch), 0.55, 1.32);
  const ridgeH = eaveH + rise;
  const wallT = 0.065;
  const doorW = Math.min(0.92, span * 0.42);
  const doorH = 1.88;

  // --- Subterranean stone foundation plinth (-0.04 .. 0.14 m) ---
  const fH = stoneH + 0.04;
  const fY = (stoneH - 0.04) * 0.5;
  // Side stone plinths
  b.box('stone', wallT + 0.03, fH, length + 0.04, -halfW, fY, 0, COL.stoneBase);
  b.box('stone', wallT + 0.03, fH, length + 0.04, halfW, fY, 0, COL.stoneBase);
  // Back stone plinth
  b.box('stone', span, fH, wallT + 0.03, 0, fY, -halfL, COL.stoneBase);
  // Front stone plinth split around doorway + flat stone threshold
  const sideRunW = Math.max(0.12, (span - doorW) * 0.5);
  b.box('stone', sideRunW, fH, wallT + 0.03, -(doorW * 0.5 + sideRunW * 0.5), fY, halfL, COL.stoneBase);
  b.box('stone', sideRunW, fH, wallT + 0.03, doorW * 0.5 + sideRunW * 0.5, fY, halfL, COL.stoneBase);
  b.box('stone', doorW + 0.14, 0.07, 0.24, 0, 0.005, halfL + 0.02, COL.stoneDark);

  // --- Cedar horizontal timber knee-wall (0.14 .. 0.58 m) + drip-cap sill ---
  const kH = kneeH - stoneH;
  const kY = stoneH + kH * 0.5;
  b.box('cedar', wallT, kH, length, -halfW, kY, 0, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', wallT, kH, length, halfW, kY, 0, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', span, kH, wallT, 0, kY, -halfL, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', sideRunW, kH, wallT, -(doorW * 0.5 + sideRunW * 0.5), kY, halfL, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', sideRunW, kH, wallT, doorW * 0.5 + sideRunW * 0.5, kY, halfL, COL.cedarWarm, { rotateUV: true });

  // Beveled cedar sill cap rails around knee wall
  b.box('cedar', wallT + 0.035, 0.045, length + 0.05, -halfW, kneeH + 0.02, 0, COL.cedarDark);
  b.box('cedar', wallT + 0.035, 0.045, length + 0.05, halfW, kneeH + 0.02, 0, COL.cedarDark);
  b.box('cedar', span + 0.05, 0.045, wallT + 0.035, 0, kneeH + 0.02, -halfL, COL.cedarDark);
  b.box('cedar', sideRunW + 0.02, 0.045, wallT + 0.035, -(doorW * 0.5 + sideRunW * 0.5), kneeH + 0.02, halfL, COL.cedarDark);
  b.box('cedar', sideRunW + 0.02, 0.045, wallT + 0.035, doorW * 0.5 + sideRunW * 0.5, kneeH + 0.02, halfL, COL.cedarDark);

  // --- Charcoal anodized aluminum structural frame & glazing mullions ---
  const mc = COL.mullionCharcoal;
  // 4 corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('metal', 0.07, eaveH + 0.04, 0.07, sx * halfW, (eaveH - 0.04) * 0.5, sz * halfL, mc);
    }
  }
  // Eave beams & mid-height transoms
  for (const sx of [-1, 1]) {
    b.box('metal', 0.06, 0.07, length + 0.06, sx * halfW, eaveH, 0, mc);
    b.box('metal', 0.035, 0.035, length, sx * halfW, 1.28, 0, mc);
    // Subtle aluminum eave gutter trough
    b.box('metal', 0.055, 0.045, length + 0.08, sx * (halfW + 0.055), eaveH - 0.03, 0, COL.galvMid);
  }
  // Central ridge beam + decorative ridge cresting bar
  b.box('metal', 0.06, 0.09, length + 0.08, 0, ridgeH, 0, mc);
  b.box('metal', 0.022, 0.055, length + 0.06, 0, ridgeH + 0.065, 0, mc);

  // Side glazing bays & matched roof rafters
  const baysZ = clamp(Math.round(length / 0.76), 3, 9);
  for (let i = 0; i <= baysZ; i++) {
    const z = -halfL + (i / baysZ) * length;
    if (i > 0 && i < baysZ) {
      // Side glazing bars
      for (const sx of [-1, 1]) {
        b.box('metal', 0.038, eaveH - kneeH, 0.038, sx * halfW, (eaveH + kneeH) * 0.5, z, mc);
      }
    }
    // Sloped roof rafters
    const rafterT = i === 0 || i === baysZ ? 0.055 : 0.038;
    b.beam('metal', [-halfW, eaveH, z], [0, ridgeH, z], rafterT, rafterT, mc);
    b.beam('metal', [halfW, eaveH, z], [0, ridgeH, z], rafterT, rafterT, mc);
    // Subtle interior horizontal collar tie on alternating bays
    if (i > 0 && i < baysZ && i % 2 === 1) {
      const tieY = eaveH + rise * 0.42;
      const tieHalfX = halfW * (1 - 0.42);
      b.beam('metal', [-tieHalfX, tieY, z], [tieHalfX, tieY, z], 0.028, 0.028, mc);
    }
  }
  // Roof purlins midway up each slope
  for (const sx of [-1, 1]) {
    b.box('metal', 0.032, 0.032, length, sx * halfW * 0.5, eaveH + rise * 0.5, 0, mc);
  }
  // Diagonal corner wind-braces on side walls
  for (const sx of [-1, 1]) {
    const bayLen = length / baysZ;
    b.beam('metal', [sx * (halfW - 0.02), kneeH + 0.06, -halfL], [sx * (halfW - 0.02), eaveH - 0.04, -halfL + bayLen], 0.022, 0.022, mc);
    b.beam('metal', [sx * (halfW - 0.02), kneeH + 0.06, halfL], [sx * (halfW - 0.02), eaveH - 0.04, halfL - bayLen], 0.022, 0.022, mc);
  }

  // Gable wall mullions (back -Z and front +Z)
  for (const sz of [-1, 1]) {
    const z = sz * halfL;
    b.box('metal', span, 0.05, 0.05, 0, eaveH, z, mc);
    if (sz === -1) {
      // Rear gable vertical mullions
      const rearBays = clamp(Math.round(span / 0.78), 3, 6);
      for (let i = 1; i < rearBays; i++) {
        const x = -halfW + (i / rearBays) * span;
        const topY = ridgeH - (Math.abs(x) / halfW) * rise;
        b.box('metal', 0.036, topY - kneeH, 0.036, x, (topY + kneeH) * 0.5, z, mc);
      }
      b.box('metal', span, 0.032, 0.032, 0, 1.28, z, mc);
    } else {
      // Front gable doorway jambs & lintel
      for (const sx of [-1, 1]) {
        const dx = sx * (doorW * 0.5);
        const topY = ridgeH - (Math.abs(dx) / halfW) * rise;
        b.box('metal', 0.052, topY, 0.052, dx, topY * 0.5, z, mc);
      }
      b.box('metal', doorW + 0.06, 0.052, 0.052, 0, doorH, z, mc);
      // Gable peak king-post mullion above door
      b.box('metal', 0.036, ridgeH - doorH, 0.036, 0, (ridgeH + doorH) * 0.5, z, mc);
      // Side lights transoms flanking door
      for (const sx of [-1, 1]) {
        const cx = sx * (doorW * 0.5 + sideRunW * 0.5);
        b.box('metal', sideRunW, 0.032, 0.032, cx, 1.28, z, mc);
      }
    }
  }

  // --- Hinged Glass-Paneled Entry Door (front +Z gable) ---
  const dW = doorW - 0.06;
  const dTop = doorH - 0.03;
  // Cedar lower kick-panel
  b.box('cedar', dW, 0.54, 0.038, 0, 0.30, halfL + 0.015, COL.cedarWarm);
  // Door stiles & rails
  b.box('cedar', 0.055, dTop - 0.04, 0.044, -dW * 0.5 + 0.028, dTop * 0.5, halfL + 0.015, COL.cedarDark);
  b.box('cedar', 0.055, dTop - 0.04, 0.044, dW * 0.5 - 0.028, dTop * 0.5, halfL + 0.015, COL.cedarDark);
  b.box('cedar', dW, 0.055, 0.044, 0, dTop - 0.028, halfL + 0.015, COL.cedarDark);
  b.box('cedar', dW, 0.045, 0.044, 0, 0.58, halfL + 0.015, COL.cedarDark);
  b.box('metal', dW - 0.08, 0.022, 0.022, 0, 1.22, halfL + 0.015, mc);
  b.box('metal', 0.022, dTop - 0.62, 0.022, 0, (dTop + 0.58) * 0.5, halfL + 0.015, mc);
  // Brushed brass door handle + latch plate
  b.box('metal', 0.028, 0.14, 0.012, dW * 0.5 - 0.055, 1.02, halfL + 0.042, COL.brass);
  b.cyl('metal', 0.01, 0.01, 0.11, 8, dW * 0.5 - 0.085, 1.02, halfL + 0.068, COL.brass, { rz: Math.PI * 0.5 });

  // --- 2 Propped-Open Roof Ridge Vents (opposite slopes!) ---
  const slopeAngle = Math.atan2(rise, halfW);
  const bayLen = length / baysZ;
  const ventLen = Math.min(0.76, bayLen * 0.92);
  const ventSlopeSpan = Math.min(0.68, Math.hypot(halfW, rise) * 0.36);
  const ventConfigs: Array<{ side: number; zPos: number }> = [
    { side: -1, zPos: -bayLen * 0.5 },
    { side: 1, zPos: bayLen * 0.5 },
  ];
  for (const vc of ventConfigs) {
    // Hinge sits near ridge; sash lifts open 20° above roof pitch
    const openPitch = Math.max(0.08, slopeAngle - 0.36);
    const dx = vc.side * Math.cos(openPitch) * (ventSlopeSpan * 0.5);
    const dy = -Math.sin(openPitch) * (ventSlopeSpan * 0.5);
    const vx = vc.side * 0.04 + dx;
    const vy = ridgeH + 0.02 + dy;
    const rz = -vc.side * openPitch;
    // Vent frame bars + glass
    b.box('metal', ventSlopeSpan, 0.032, 0.032, vx, vy, vc.zPos - ventLen * 0.5, mc, { rz });
    b.box('metal', ventSlopeSpan, 0.032, 0.032, vx, vy, vc.zPos + ventLen * 0.5, mc, { rz });
    b.box('glass', ventSlopeSpan - 0.04, 0.01, ventLen - 0.04, vx, vy, vc.zPos, COL.glassClear, { rz, groundAO: false });
    // Slender metal stay-rod propping vent open from roof slope
    const tipX = vc.side * (0.04 + Math.cos(openPitch) * (ventSlopeSpan * 0.85));
    const tipY = ridgeH + 0.02 - Math.sin(openPitch) * (ventSlopeSpan * 0.85);
    const roofY = ridgeH - (Math.abs(tipX) / halfW) * rise;
    b.beam('metal', [tipX, roofY, vc.zPos], [tipX, tipY, vc.zPos], 0.014, 0.014, COL.galvMid);
  }

  // --- Real Reflective Glass Glazing Panes ---
  const glassH = eaveH - kneeH - 0.04;
  const glassY = kneeH + 0.02 + glassH * 0.5;
  // Side walls
  b.box('glass', 0.012, glassH, length - 0.06, -halfW, glassY, 0, COL.glassClear, { groundAO: false });
  b.box('glass', 0.012, glassH, length - 0.06, halfW, glassY, 0, COL.glassClear, { groundAO: false });
  // Rear wall + rear gable triangle
  b.box('glass', span - 0.06, glassH, 0.012, 0, glassY, -halfL, COL.glassClear, { groundAO: false });
  b.extrudeXY('glass', [[-halfW + 0.04, eaveH], [halfW - 0.04, eaveH], [0, ridgeH - 0.04]], 0.012, -halfL, COL.glassClear, { groundAO: false });
  // Front gable side lights, door glass, and upper triangle
  b.box('glass', sideRunW - 0.04, glassH, 0.012, -(doorW * 0.5 + sideRunW * 0.5), glassY, halfL, COL.glassClear, { groundAO: false });
  b.box('glass', sideRunW - 0.04, glassH, 0.012, doorW * 0.5 + sideRunW * 0.5, glassY, halfL, COL.glassClear, { groundAO: false });
  b.box('glass', dW - 0.08, dTop - 0.62, 0.012, 0, (dTop + 0.58) * 0.5, halfL + 0.015, COL.glassClear, { groundAO: false });
  b.extrudeXY('glass', [[-halfW + 0.04, eaveH], [halfW - 0.04, eaveH], [0, ridgeH - 0.04]], 0.012, halfL, COL.glassClear, { groundAO: false });
  // Sloped roof glazing sheets
  const roofSlopeLen = Math.hypot(halfW, rise);
  for (const sx of [-1, 1]) {
    b.box(
      'glass',
      roofSlopeLen - 0.06,
      0.012,
      length - 0.04,
      sx * halfW * 0.5,
      eaveH + rise * 0.5,
      0,
      COL.glassClear,
      { rz: -sx * slopeAngle, groundAO: false },
    );
  }

  // --- Visible Interior Details: Perimeter Slatted Cedar Potting Benches & Terracotta Pots ---
  // Kept strictly along the narrow side perimeter (0.36 m deep against glass walls) so
  // ground-planted crops in the central growing beds NEVER clip the benches!
  const benchD = Math.min(0.36, span * 0.14);
  const benchH = 0.82;
  const benchL = Math.max(0.8, length - 0.72);
  const rng = mulberry32(4109);

  for (const sx of [-1, 1]) {
    const bx = sx * (halfW - wallT * 0.5 - benchD * 0.5 - 0.03);
    // 3 pairs of slender cedar bench legs + lower shelf rails
    const legCount = Math.max(2, Math.round(benchL / 1.4) + 1);
    for (let i = 0; i < legCount; i++) {
      const lz = -benchL * 0.5 + (i / Math.max(1, legCount - 1)) * benchL;
      b.box('cedar', 0.04, benchH, 0.04, bx - benchD * 0.42, benchH * 0.5, lz, COL.cedarDark);
      b.box('cedar', 0.04, benchH, 0.04, bx + benchD * 0.42, benchH * 0.5, lz, COL.cedarDark);
      b.box('cedar', benchD, 0.035, 0.035, bx, benchH - 0.03, lz, COL.cedarDark);
      b.box('cedar', benchD, 0.03, 0.03, bx, 0.28, lz, COL.cedarDark);
    }
    // 4 spaced top slats + 2 lower storage slats
    for (let s = 0; s < 4; s++) {
      const ox = bx - benchD * 0.39 + (s / 3) * (benchD * 0.78);
      b.box('cedar', benchD * 0.21, 0.022, benchL + 0.04, ox, benchH, 0, COL.cedarWarm);
    }
    for (let s = 0; s < 2; s++) {
      const ox = bx + (s === 0 ? -benchD * 0.22 : benchD * 0.22);
      b.box('cedar', benchD * 0.34, 0.018, benchL, ox, 0.30, 0, COL.cedarMid);
    }

    // Terracotta seedling pots & propagation trays staged neatly on the slatted bench
    const potSlots = clamp(Math.floor(benchL / 0.42), 3, 9);
    for (let p = 0; p < potSlots; p++) {
      const pz = -benchL * 0.44 + (p / Math.max(1, potSlots - 1)) * (benchL * 0.88) + (rng() - 0.5) * 0.08;
      if (p % 4 === 1) {
        // Dark propagation seedling tray with 6 little green shoots
        b.box('accent', benchD * 0.72, 0.048, 0.30, bx, benchH + 0.035, pz, COL.trayDark, { groundAO: false });
        b.box('soil', benchD * 0.64, 0.02, 0.26, bx, benchH + 0.056, pz, COL.soilRich, { groundAO: false });
        for (let r = -1; r <= 1; r++) {
          for (const c of [-0.06, 0.06]) {
            b.sphere('accent', 0.026, 6, 5, bx + c, benchH + 0.085, pz + r * 0.08, COL.seedlingGreen, { sy: 1.25 });
          }
        }
      } else {
        // Tapered LatheGeometry terracotta flower pot + dark potting mix + sprout
        const pr = 0.058 + rng() * 0.018;
        const ph = 0.11 + rng() * 0.035;
        const px = bx + (rng() - 0.5) * (benchD * 0.28);
        b.lathe(
          'accent',
          [
            [0.002, 0],
            [pr * 0.72, 0],
            [pr * 0.96, ph * 0.82],
            [pr * 1.08, ph * 0.84],
            [pr * 1.08, ph],
            [pr * 0.88, ph],
          ],
          10,
          px,
          benchH + 0.011,
          pz,
          COL.terracotta,
          { groundAO: false },
        );
        b.cyl('soil', pr * 0.86, pr * 0.82, 0.02, 8, px, benchH + ph, pz, COL.soilRich, { groundAO: false });
        if (rng() > 0.25) {
          b.sphere('accent', pr * 0.65, 6, 5, px, benchH + ph + pr * 0.55, pz, COL.seedlingGreen, { sy: 1.15 });
        }
      }
    }
  }

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 2. POLYTUNNEL — Commercial Galvanized Hoop-House Tunnel
// ---------------------------------------------------------------------------

function buildPolytunnel(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = widthM > depthM + 0.05;
  const span = clamp((rotate90 ? depthM : widthM) - 0.08, 1.5, 4.8);
  const length = clamp((rotate90 ? widthM : depthM) - 0.08, 2.0, 7.0);
  const halfW = span * 0.5;
  const halfL = length * 0.5;

  // Authentic gothic/hoop tunnel cross-section: vertical legs + smooth arch (~2.15–2.25 m crown on 2 m span)
  const legH = clamp(span * 0.50, 0.94, 1.15);
  const archH = clamp(halfW * 1.24, 1.16, 1.72);
  const crownH = legH + archH;

  // Helper returning (x, y) on the hoop arch for parameter u in [0, 1]
  const archPoint = (u: number, inset = 0): [number, number] => {
    const rX = halfW - inset;
    const rY = archH - inset;
    const angle = Math.PI * (1 - u); // PI (left -halfW) -> 0 (right +halfW)
    return [Math.cos(angle) * rX, legH + Math.sin(angle) * rY];
  };

  // --- Heavy Cedar Baseboard Kick-Rails (-0.04 .. 0.24 m) ---
  const kickH = 0.28;
  const kickY = (0.24 - 0.04) * 0.5;
  b.box('cedar', 0.055, kickH, length + 0.04, -halfW, kickY, 0, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', 0.055, kickH, length + 0.04, halfW, kickY, 0, COL.cedarWarm, { rotateUV: true });
  // Hip-rail batten strip where poly film locks onto frame
  b.box('cedar', 0.04, 0.045, length + 0.02, -halfW - 0.015, legH, 0, COL.cedarDark, { rotateUV: true });
  b.box('cedar', 0.04, 0.045, length + 0.02, halfW + 0.015, legH, 0, COL.cedarDark, { rotateUV: true });

  // --- Galvanized Steel Semicircular Hoop Arches ---
  const hoopCount = clamp(Math.round(length / 0.82) + 1, 5, 9);
  const hoopR = 0.024;
  for (let h = 0; h < hoopCount; h++) {
    const z = -halfL + (h / (hoopCount - 1)) * length;
    const pts: THREE.Vector3[] = [];
    pts.push(new THREE.Vector3(-halfW + 0.02, -0.04, z));
    pts.push(new THREE.Vector3(-halfW + 0.02, legH * 0.5, z));
    const arcSteps = 16;
    for (let s = 0; s <= arcSteps; s++) {
      const [ax, ay] = archPoint(s / arcSteps, 0.02);
      pts.push(new THREE.Vector3(ax, ay, z));
    }
    pts.push(new THREE.Vector3(halfW - 0.02, legH * 0.5, z));
    pts.push(new THREE.Vector3(halfW - 0.02, -0.04, z));
    b.tube('metal', pts, hoopR, 24, 6, COL.galvBright);
  }

  // Top ridge purlin + 2 shoulder crop-support purlins
  b.cyl('metal', 0.02, 0.02, length + 0.04, 8, 0, crownH - 0.03, 0, COL.galvBright, { rx: Math.PI * 0.5 });
  for (const u of [0.22, 0.78]) {
    const [px, py] = archPoint(u, 0.04);
    b.cyl('metal', 0.016, 0.016, length, 6, px, py, 0, COL.galvMid, { rx: Math.PI * 0.5 });
  }
  // Diagonal galvanized corner wind-braces in front & rear bays
  const bayStep = length / (hoopCount - 1);
  for (const sx of [-1, 1]) {
    const [bx, by] = archPoint(sx < 0 ? 0.14 : 0.86, 0.03);
    b.beam('metal', [sx * (halfW - 0.02), 0.22, -halfL], [bx, by, -halfL + bayStep], 0.02, 0.02, COL.galvMid);
    b.beam('metal', [sx * (halfW - 0.02), 0.22, halfL], [bx, by, halfL - bayStep], 0.02, 0.02, COL.galvMid);
  }

  // --- Wooden End-Frames & Rolled-Up Open Arched Doorways (both ends!) ---
  const doorHalfW = clamp(halfW * 0.46, 0.44, 0.72);
  const doorArchY = legH + archH * Math.sqrt(Math.max(0.05, 1 - (doorHalfW / halfW) ** 2));
  const lintelY = Math.min(doorArchY - 0.06, 1.82);

  for (const sz of [-1, 1]) {
    const z = sz * halfL;
    // Vertical cedar doorway posts reaching arch curve
    for (const sx of [-1, 1]) {
      b.box('cedar', 0.065, doorArchY + 0.04, 0.065, sx * doorHalfW, (doorArchY - 0.04) * 0.5, z, COL.cedarWarm);
    }
    // Doorway lintel beam & side cross-rails
    b.box('cedar', doorHalfW * 2 + 0.06, 0.065, 0.065, 0, lintelY, z, COL.cedarWarm);
    const sideW = halfW - doorHalfW - 0.03;
    if (sideW > 0.14) {
      for (const sx of [-1, 1]) {
        const cx = sx * (doorHalfW + sideW * 0.5 + 0.02);
        b.box('cedar', sideW, 0.055, 0.055, cx, legH, z, COL.cedarDark);
        // Side kick-board connecting end post to side baseboard
        b.box('cedar', sideW, kickH, 0.05, cx, kickY, z, COL.cedarWarm);
      }
    }
    // Rolled-up translucent poly doorway curtain strapped neatly above lintel!
    b.cyl('poly', 0.065, 0.065, doorHalfW * 2.02, 10, 0, lintelY + 0.055, z + sz * 0.03, COL.polyMilky, { rz: Math.PI * 0.5, groundAO: false });
    // Two dark retention straps holding rolled curtain
    for (const sx of [-0.55, 0.55]) {
      b.cyl('accent', 0.07, 0.07, 0.028, 10, sx * doorHalfW, lintelY + 0.055, z + sz * 0.03, COL.hdpeBlack, { rz: Math.PI * 0.5, groundAO: false });
    }
  }

  // --- Smooth Translucent Diffused Greenhouse Polyethylene Canopy Shell ---
  const profilePts: Array<[number, number]> = [
    [-halfW - 0.005, 0.22],
    [-halfW - 0.005, legH * 0.55],
  ];
  const archSegs = 20;
  for (let s = 0; s <= archSegs; s++) {
    profilePts.push(archPoint(s / archSegs, -0.006));
  }
  profilePts.push([halfW + 0.005, legH * 0.55]);
  profilePts.push([halfW + 0.005, 0.22]);

  const zSteps = (hoopCount - 1) * 2;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  tmpColor.setHex(COL.polyMilky);

  const sampleProfile = (pi: number, zi: number): [number, number, number] => {
    const [px, py] = profilePts[pi]!;
    const zFrac = zi / zSteps;
    const z = -halfL + zFrac * length;
    // Subtle 5 mm tension sag between galvanized hoops for organic specular highlights
    const bayPhase = (zFrac * (hoopCount - 1)) % 1;
    const sag = Math.sin(bayPhase * Math.PI) * 0.006;
    const dist = Math.hypot(px, Math.max(0, py - legH));
    const sx = dist > 0.05 ? (px / dist) * sag : 0;
    const sy = py > legH ? ((py - legH) / Math.max(0.1, dist)) * sag : 0;
    return [px - sx, py - sy, z];
  };

  const profileNormal = (pi: number): [number, number] => {
    const pPrev = profilePts[Math.max(0, pi - 1)]!;
    const pNext = profilePts[Math.min(profilePts.length - 1, pi + 1)]!;
    const tx = pNext[0] - pPrev[0];
    const ty = pNext[1] - pPrev[1];
    // Profile moves from left (-X) over top (+Y) to right (+X): outward normal is (-ty, tx)
    const l = Math.hypot(tx, ty) || 1;
    return [-ty / l, tx / l];
  };

  const pushVert = (p: [number, number, number], n: [number, number], u: number, v: number) => {
    positions.push(p[0], p[1], p[2]);
    normals.push(n[0], n[1], 0);
    uvs.push(u, v);
    colors.push(tmpColor.r, tmpColor.g, tmpColor.b);
  };

  for (let zi = 0; zi < zSteps; zi++) {
    const v0 = (zi / zSteps) * length;
    const v1 = ((zi + 1) / zSteps) * length;
    for (let pi = 0; pi < profilePts.length - 1; pi++) {
      const p00 = sampleProfile(pi, zi);
      const p10 = sampleProfile(pi + 1, zi);
      const p01 = sampleProfile(pi, zi + 1);
      const p11 = sampleProfile(pi + 1, zi + 1);
      const n0 = profileNormal(pi);
      const n1 = profileNormal(pi + 1);
      const u0 = pi / (profilePts.length - 1);
      const u1 = (pi + 1) / (profilePts.length - 1);

      pushVert(p00, n0, u0, v0);
      pushVert(p01, n0, u0, v1);
      pushVert(p10, n1, u1, v0);

      pushVert(p10, n1, u1, v0);
      pushVert(p01, n0, u0, v1);
      pushVert(p11, n1, u1, v1);
    }
  }

  const polyGeo = new THREE.BufferGeometry();
  polyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  polyGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  polyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  polyGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  b.raw('poly', polyGeo);

  // Translucent arched end-wall aprons flanking the open doorways
  for (const sz of [-1, 1]) {
    const z = sz * halfL;
    for (const sx of [-1, 1]) {
      const sidePts: Array<[number, number]> = [
        [sx * doorHalfW, 0.24],
        [sx * halfW, 0.24],
        [sx * halfW, legH],
      ];
      const uSpan = Math.acos(clamp(doorHalfW / Math.max(0.1, halfW - 0.01), 0, 1)) / Math.PI;
      for (let s = 1; s <= 5; s++) {
        const u = sx < 0 ? (s / 6) * uSpan : 1 - (s / 6) * uSpan;
        const [ax, ay] = archPoint(u, 0.01);
        sidePts.push([ax, ay]);
      }
      sidePts.push([sx * doorHalfW, doorArchY]);
      if (sx < 0) sidePts.reverse();
      b.extrudeXY('poly', sidePts, 0.008, z, COL.polyMilky, { groundAO: false });
    }
  }

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 3. SHED — Architectural Board-and-Batten Cedar Garden Shed
// ---------------------------------------------------------------------------

function addStandingSeams(b: ArchBuilder, width: number, length: number, pitch: number, y: number, z: number): void {
  const rise = Math.sin(pitch);
  const run = Math.cos(pitch);
  const bays = Math.ceil(width / 0.32);
  for (let i = 1; i < bays; i++) {
    b.box('roof', 0.024, 0.042, length, width * (i / bays - 0.5), y + 0.04 * run, z - 0.04 * rise,
      COL.roofGalv, { rx: -pitch, groundAO: false });
  }
  // Fold the high edge over the fascia, exposing a sloped return toward the front.
  const crestY = y + length * rise * 0.5;
  const crestZ = z + length * run * 0.5;
  b.box('roof', width + 0.04, 0.065, 0.16, 0, crestY + 0.046, crestZ - 0.055, COL.roofGalv,
    { rx: -pitch, groundAO: false });
  b.box('roof', width + 0.04, 0.065, 0.32, 0, crestY - 0.035, crestZ + 0.128, COL.roofGalv,
    { rx: 0.62, groundAO: false });
}

function buildShed(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.14, 1.35, 3.2);
  const d = clamp(depthM - 0.14, 0.9, 3.4);
  const halfW = w * 0.5;
  const halfD = d * 0.5;

  const baseH = 0.12;
  const rearH = 1.94;
  const frontH = 2.34;
  const slopePitch = Math.atan2(frontH - rearH, d);
  const wallHAtZ = (z: number) => rearH + ((z + halfD) / d) * (frontH - rearH);

  // --- Stone foundation skirt + footing corner blocks (-0.04 .. 0.12 m) ---
  b.box('stone', w + 0.06, baseH + 0.04, d + 0.06, 0, (baseH - 0.04) * 0.5, 0, COL.stoneBase);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('stone', 0.22, baseH + 0.06, 0.22, sx * (halfW - 0.04), (baseH - 0.04) * 0.5, sz * (halfD - 0.04), COL.stoneDark);
    }
  }

  // --- Main Board-and-Batten Cedar Enclosure ---
  // Rear wall (y = baseH .. rearH)
  b.box('cedar', w, rearH - baseH, 0.08, 0, (rearH + baseH) * 0.5, -halfD + 0.04, COL.cedarWarm);
  // Front wall (y = baseH .. frontH)
  b.box('cedar', w, frontH - baseH, 0.08, 0, (frontH + baseH) * 0.5, halfD - 0.04, COL.cedarWarm);
  // Left & right sloped side walls (clean trapezoidal extrusions in YZ -> rotated!)
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-halfD, baseH);
  sideShape.lineTo(halfD, baseH);
  sideShape.lineTo(halfD, frontH);
  sideShape.lineTo(-halfD, rearH);
  sideShape.closePath();
  for (const sx of [-1, 1]) {
    const raw = new THREE.ExtrudeGeometry(sideShape, { depth: 0.08, bevelEnabled: false, curveSegments: 1 });
    raw.rotateY(-Math.PI * 0.5); // maps shape X (+Z front) cleanly: +X->+Z, +Z->-X
    // Wait: rotateY(-PI/2) maps (x, y, z) -> (-z, y, x). Let's center thickness on sx * (halfW - 0.04).
    raw.translate(sx * (halfW - 0.04) + 0.04, 0, 0);
    const out = normalizeAndColor(raw, COL.cedarWarm, { boxUVScale: 0.9, groundAO: true });
    raw.dispose();
    b.raw('cedar', out);
  }

  // Proud vertical cedar battens spaced every ~0.25 m around all 4 walls!
  const battenStep = 0.25;
  const frontCount = Math.max(4, Math.round(w / battenStep));
  const doorW = Math.min(0.84, w * 0.46);
  const doorH = 1.84;
  for (let i = 1; i < frontCount; i++) {
    const x = -halfW + (i / frontCount) * w;
    // Rear wall batten
    b.box('cedar', 0.034, rearH - baseH, 0.022, x, (rearH + baseH) * 0.5, -halfD - 0.008, COL.cedarMid);
    // Front wall batten (skip inside door opening)
    if (Math.abs(x) > doorW * 0.5 + 0.05) {
      b.box('cedar', 0.034, frontH - baseH, 0.022, x, (frontH + baseH) * 0.5, halfD + 0.008, COL.cedarMid);
    }
  }
  const sideCount = Math.max(3, Math.round(d / battenStep));
  for (let i = 1; i < sideCount; i++) {
    const z = -halfD + (i / sideCount) * d;
    const hHere = wallHAtZ(z) - baseH;
    for (const sx of [-1, 1]) {
      // Skip window opening on +X wall
      if (sx === 1 && Math.abs(z) < 0.34) continue;
      b.box('cedar', 0.022, hHere, 0.034, sx * (halfW + 0.008), baseH + hHere * 0.5, z, COL.cedarMid);
    }
  }
  // Darker cedar corner trim boards
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const ch = (sz > 0 ? frontH : rearH) - baseH + 0.04;
      // Recessed shadow reveal just beyond each edge of the corner board.
      b.box('cedar', 0.13, ch, 0.13, sx * (halfW - 0.062), baseH + ch * 0.5, sz * (halfD - 0.062), COL.cedarTrim);
      b.box('cedar', 0.095, ch, 0.095, sx * (halfW - 0.01), baseH + ch * 0.5, sz * (halfD - 0.01), COL.cedarDark);
    }
  }

  // --- Recessed Z-Braced Plank Door (front +Z) ---
  b.box('stone', doorW + 0.16, 0.09, 0.24, 0, 0.025, halfD + 0.09, COL.stoneDark); // entry step
  // Door jamb trim
  b.box('cedar', 0.065, doorH + 0.06, 0.06, -doorW * 0.5 - 0.025, baseH + doorH * 0.5, halfD + 0.018, COL.cedarDark);
  b.box('cedar', 0.065, doorH + 0.06, 0.06, doorW * 0.5 + 0.025, baseH + doorH * 0.5, halfD + 0.018, COL.cedarDark);
  b.box('cedar', doorW + 0.14, 0.075, 0.07, 0, baseH + doorH + 0.03, halfD + 0.022, COL.cedarDark);
  // Plank door panel + proud Z-brace carpentry
  b.box('cedar', doorW, doorH, 0.042, 0, baseH + doorH * 0.5, halfD + 0.005, COL.cedarMid);
  b.box('cedar', doorW - 0.06, 0.09, 0.025, 0, baseH + doorH - 0.16, halfD + 0.03, COL.cedarDark);
  b.box('cedar', doorW - 0.06, 0.09, 0.025, 0, baseH + 0.18, halfD + 0.03, COL.cedarDark);
  b.beam('cedar', [-doorW * 0.42, baseH + 0.22, halfD + 0.03], [doorW * 0.42, baseH + doorH - 0.20, halfD + 0.03], 0.08, 0.024, COL.cedarDark);
  // Dark iron T-strap hinges & latch handle
  for (const hy of [baseH + 0.28, baseH + doorH - 0.28]) {
    b.box('metal', 0.30, 0.038, 0.016, -doorW * 0.5 + 0.14, hy, halfD + 0.036, COL.ironDark);
    b.box('metal', 0.032, 0.12, 0.018, -doorW * 0.5 - 0.005, hy, halfD + 0.042, COL.ironDark);
  }
  b.box('metal', 0.035, 0.16, 0.028, doorW * 0.5 - 0.08, baseH + 0.96, halfD + 0.044, COL.ironDark);

  // --- Multi-Pane Side Window (+X wall) ---
  if (d >= 1.1) {
    const winW = Math.min(0.66, d * 0.36);
    const winH = 0.62;
    const winY = 1.32;
    const wx = halfW + 0.015;
    // Frame casing + proud sloped sill
    b.box('cedar', 0.06, 0.055, winW + 0.14, wx + 0.015, winY - winH * 0.5 - 0.02, 0, COL.cedarDark);
    b.box('cedar', 0.045, 0.055, winW + 0.10, wx, winY + winH * 0.5 + 0.02, 0, COL.cedarDark);
    b.box('cedar', 0.045, winH, 0.055, wx, winY, -winW * 0.5 - 0.02, COL.cedarDark);
    b.box('cedar', 0.045, winH, 0.055, wx, winY, winW * 0.5 + 0.02, COL.cedarDark);
    // Dark recessed backing + reflective glass + 2×2 mullions
    b.box('accent', 0.015, winH - 0.04, winW - 0.04, halfW - 0.008, winY, 0, COL.hdpeBlack, { groundAO: false });
    b.box('glass', 0.012, winH - 0.04, winW - 0.04, wx + 0.005, winY, 0, COL.glassClear, { groundAO: false });
    b.box('cedar', 0.028, 0.026, winW, wx + 0.014, winY, 0, COL.paintCream);
    b.box('cedar', 0.028, winH, 0.026, wx + 0.014, winY, 0, COL.paintCream);
  }

  // --- Exposed Rafter Tails, Fascia, Corrugated Galvanized Metal Roof & Gutter ---
  const overhangX = 0.20;
  const overhangZ = 0.24;
  const roofW = w + overhangX * 2;
  const roofProjD = d + overhangZ * 2;
  const roofSlopeLen = roofProjD / Math.cos(slopePitch);
  const roofMidY = (frontH + rearH) * 0.5 + 0.085;

  // Exposed cedar rafter tails underneath roof
  const rafterCount = Math.max(4, Math.round(w / 0.48) + 1);
  for (let i = 0; i < rafterCount; i++) {
    const rx = -halfW + (i / (rafterCount - 1)) * w;
    b.beam(
      'cedar',
      [rx, rearH - overhangZ * Math.tan(slopePitch) + 0.03, -halfD - overhangZ * 0.85],
      [rx, frontH + overhangZ * Math.tan(slopePitch) + 0.03, halfD + overhangZ * 0.85],
      0.048,
      0.095,
      COL.cedarDark,
    );
  }

  // Sloped corrugated galvanized metal roof slab
  b.box('roof', roofW, 0.048, roofSlopeLen, 0, roofMidY, 0, COL.roofGalv, {
    rx: -slopePitch,
    uvScale: 1.35,
    groundAO: false,
  });
  addStandingSeams(b, roofW, roofSlopeLen, slopePitch, roofMidY, 0);
  // Crisp side bargeboard trim + front/rear metal drip flashing
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.036, 0.11, roofSlopeLen + 0.02, sx * (roofW * 0.5 - 0.01), roofMidY - 0.03, 0, COL.cedarTrim, {
      rx: -slopePitch,
      groundAO: false,
    });
  }

  // Rear half-round aluminum gutter + vertical downspout pipe with elbow
  const rearEaveY = rearH - overhangZ * Math.tan(slopePitch) + 0.01;
  const rearEaveZ = -halfD - overhangZ - 0.035;
  b.box('metal', roofW + 0.04, 0.065, 0.075, 0, rearEaveY, rearEaveZ, COL.galvBright);
  const dsX = halfW - 0.10;
  b.tube(
    'metal',
    [
      new THREE.Vector3(dsX, rearEaveY, rearEaveZ),
      new THREE.Vector3(dsX, rearEaveY - 0.18, -halfD - 0.05),
      new THREE.Vector3(dsX, 0.14, -halfD - 0.05),
      new THREE.Vector3(dsX, 0.06, -halfD - 0.19),
    ],
    0.028,
    14,
    6,
    COL.galvMid,
  );

  return b.finalize();
}

// ---------------------------------------------------------------------------
// 4. CHICKEN COOP — Elevated Cedar Coop + Wire-Mesh Enclosed Run
// ---------------------------------------------------------------------------

function buildChickenCoop(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = widthM > depthM + 0.05;
  const span = clamp((rotate90 ? depthM : widthM) - 0.12, 1.3, 2.4);
  const length = clamp((rotate90 ? widthM : depthM) - 0.12, 1.8, 4.4);
  const halfW = span * 0.5;
  const halfL = length * 0.5;

  const coopL = clamp(length * 0.42, 0.92, 1.65);
  const coopZ0 = -halfL;
  const coopZ1 = -halfL + coopL;
  const coopCenterZ = (coopZ0 + coopZ1) * 0.5;
  const deckY = 0.55;
  const coopRearH = 1.56;
  const coopFrontH = 1.80;
  const runH = 1.24;

  // --- Elevated Cedar Coop House on 4 Corner Posts (-0.04 .. 1.80 m) ---
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.08, coopRearH + 0.04, 0.08, sx * (halfW - 0.05), (coopRearH - 0.04) * 0.5, coopZ0 + 0.05, COL.cedarMid);
    b.box('cedar', 0.08, coopFrontH + 0.04, 0.08, sx * (halfW - 0.05), (coopFrontH - 0.04) * 0.5, coopZ1 - 0.05, COL.cedarMid);
  }
  // Coop floor deck + main cedar clapboard walls
  b.box('cedar', span, 0.07, coopL, 0, deckY, coopCenterZ, COL.cedarDark);
  b.box('cedar', span - 0.04, coopRearH - deckY, 0.06, 0, (coopRearH + deckY) * 0.5, coopZ0 + 0.04, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', span - 0.04, coopFrontH - deckY, 0.06, 0, (coopFrontH + deckY) * 0.5, coopZ1 - 0.04, COL.cedarWarm, { rotateUV: true });
  const coopSideShape = new THREE.Shape();
  coopSideShape.moveTo(coopZ0, deckY);
  coopSideShape.lineTo(coopZ1, deckY);
  coopSideShape.lineTo(coopZ1, coopFrontH);
  coopSideShape.lineTo(coopZ0, coopRearH);
  coopSideShape.closePath();
  for (const sx of [-1, 1]) {
    const raw = new THREE.ExtrudeGeometry(coopSideShape, { depth: 0.06, bevelEnabled: false, curveSegments: 1 });
    raw.rotateY(-Math.PI * 0.5);
    raw.translate(sx * (halfW - 0.04) + 0.03, 0, 0);
    const out = normalizeAndColor(raw, COL.cedarWarm, { boxUVScale: 0.9, rotateUV: true, groundAO: false });
    raw.dispose();
    b.raw('cedar', out);
  }
  // Narrow shaded returns at the four wall joints, merged into the cedar batch.
  for (const sx of [-1, 1]) {
    for (const [z, height] of [[coopZ0 + 0.04, coopRearH], [coopZ1 - 0.04, coopFrontH]] as const) {
      b.box('cedar', 0.064, height - deckY, 0.064, sx * (halfW - 0.04), (height + deckY) / 2, z, COL.cedarMid);
    }
  }
  // Dark recessed chicken pop-hole doorway on front coop wall with crisp cream trim
  b.box('accent', 0.34, 0.42, 0.05, 0, deckY + 0.24, coopZ1 - 0.01, COL.hdpeBlack, { groundAO: false });
  b.box('cedar', 0.44, 0.05, 0.045, 0, deckY + 0.47, coopZ1 + 0.01, COL.paintCream);
  b.box('cedar', 0.045, 0.46, 0.045, -0.19, deckY + 0.24, coopZ1 + 0.01, COL.paintCream);
  b.box('cedar', 0.045, 0.46, 0.045, 0.19, deckY + 0.24, coopZ1 + 0.01, COL.paintCream);
  // Small ventilation window with full crisp cream trim on opposite side
  b.box('accent', 0.04, 0.28, 0.36, -halfW - 0.005, deckY + 0.62, coopCenterZ, COL.hdpeBlack, { groundAO: false });
  b.box('cedar', 0.035, 0.045, 0.44, -halfW - 0.014, deckY + 0.78, coopCenterZ, COL.paintCream);
  b.box('cedar', 0.035, 0.045, 0.44, -halfW - 0.014, deckY + 0.46, coopCenterZ, COL.paintCream);
  b.box('cedar', 0.035, 0.36, 0.045, -halfW - 0.014, deckY + 0.62, coopCenterZ - 0.20, COL.paintCream);
  b.box('cedar', 0.035, 0.36, 0.045, -halfW - 0.014, deckY + 0.62, coopCenterZ + 0.20, COL.paintCream);

  // --- Side Nesting Box Bump-Out (+X wall) with Hinged Sloped Lid ---
  const nestW = 0.30;
  const nestL = Math.min(0.76, coopL * 0.68);
  const nestH = 0.38;
  b.box('cedar', nestW, nestH, nestL, halfW + nestW * 0.48, deckY + 0.24, coopCenterZ, COL.cedarWarm, { rotateUV: true });
  // Sloped hinged lid + 2 dark iron hinges
  b.box('cedar', nestW + 0.08, 0.04, nestL + 0.08, halfW + nestW * 0.50, deckY + 0.45, coopCenterZ, COL.cedarDark, { rz: -0.22 });
  for (const dz of [-nestL * 0.32, nestL * 0.32]) {
    b.box('metal', 0.14, 0.02, 0.03, halfW + 0.06, deckY + 0.48, coopCenterZ + dz, COL.ironDark);
  }

  // --- Corrugated Galvanized Metal Shed Roof Over Coop ---
  const coopPitch = Math.atan2(coopFrontH - coopRearH, coopL);
  const cRoofL = (coopL + 0.34) / Math.cos(coopPitch);
  b.box('roof', span + 0.34, 0.044, cRoofL, 0, (coopRearH + coopFrontH) * 0.5 + 0.07, coopCenterZ, COL.roofGalv, {
    rx: -coopPitch,
    uvScale: 1.4,
    groundAO: false,
  });

  addStandingSeams(b, span + 0.34, cRoofL, coopPitch, (coopRearH + coopFrontH) * 0.5 + 0.07, coopCenterZ);
  // Crisp cream cottage fascia/bargeboard trim strips along roof eaves for clear dusk/night silhouette
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.036, 0.078, cRoofL, sx * (span * 0.5 + 0.16), (coopRearH + coopFrontH) * 0.5 + 0.03, coopCenterZ, COL.paintCream, {
      rx: -coopPitch,
      groundAO: false,
    });
  }
  b.box('cedar', span + 0.34, 0.072, 0.034, 0, coopRearH - 0.01, coopZ0 - 0.15, COL.paintCream, { groundAO: false });

  // --- Slatted Wooden Chicken Ramp with 7 Grip Cleats Descending Into Run ---
  const rampStart: [number, number, number] = [0, deckY + 0.03, coopZ1];
  const rampEnd: [number, number, number] = [0, 0.02, Math.min(halfL - 0.25, coopZ1 + 0.88)];
  b.beam('cedar', rampStart, rampEnd, 0.29, 0.036, COL.cedarMid);
  for (let c = 1; c <= 7; c++) {
    const f = c / 8;
    const ry = rampStart[1] + (rampEnd[1] - rampStart[1]) * f + 0.026;
    const rz = rampStart[2] + (rampEnd[2] - rampStart[2]) * f;
    b.box('cedar', 0.29, 0.028, 0.034, 0, ry, rz, COL.cedarTrim);
  }

  // --- Attached Timber-Framed Hardware-Cloth Enclosed Run ---
  const runL = halfL - coopZ1;
  const runMidZ = (coopZ1 + halfL) * 0.5;
  // Bottom perimeter kick-rails (-0.04 .. 0.09 m) & top beams (y = runH)
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.055, 0.13, runL + 0.04, sx * (halfW - 0.04), 0.025, runMidZ, COL.cedarDark);
    b.box('cedar', 0.055, 0.06, runL + 0.04, sx * (halfW - 0.04), runH, runMidZ, COL.cedarWarm);
    b.box('cedar', 0.045, 0.045, runL, sx * (halfW - 0.04), runH * 0.52, runMidZ, COL.cedarMid);
    // Run posts (also enclosing underneath the elevated coop!)
    const postCount = Math.max(2, Math.round(runL / 0.85) + 1);
    for (let i = 1; i < postCount; i++) {
      const pz = coopZ1 + (i / (postCount - 1)) * runL;
      b.box('cedar', 0.065, runH + 0.04, 0.065, sx * (halfW - 0.04), (runH - 0.04) * 0.5, pz, COL.cedarDark);
    }
  }
  // Front end rails + overhead roof rafters across run
  b.box('cedar', span, 0.13, 0.055, 0, 0.025, halfL - 0.04, COL.cedarDark);
  b.box('cedar', span, 0.06, 0.055, 0, runH, halfL - 0.04, COL.cedarWarm);
  b.box('cedar', span, 0.045, 0.045, 0, runH * 0.52, halfL - 0.04, COL.cedarMid);
  const topRafters = Math.max(2, Math.round(runL / 0.65));
  for (let i = 1; i <= topRafters; i++) {
    const rz = coopZ1 + (i / (topRafters + 1)) * runL;
    b.box('cedar', span - 0.06, 0.04, 0.04, 0, runH + 0.01, rz, COL.cedarMid);
  }

  // Slender galvanized hardware-cloth wire grid along run sides, front & top
  const wireStep = 0.24;
  const sideWires = Math.max(3, Math.floor(runL / wireStep));
  for (let i = 1; i < sideWires; i++) {
    const wz = coopZ1 + (i / sideWires) * runL;
    for (const sx of [-1, 1]) {
      b.cyl('metal', 0.006, 0.006, runH - 0.08, 4, sx * (halfW - 0.04), runH * 0.52, wz, COL.wireSilver);
    }
  }
  const frontWires = Math.max(3, Math.floor(span / wireStep));
  for (let i = 1; i < frontWires; i++) {
    const wx = -halfW + (i / frontWires) * span;
    b.cyl('metal', 0.006, 0.006, runH - 0.08, 4, wx, runH * 0.52, halfL - 0.04, COL.wireSilver);
  }
  for (const wy of [0.34, 0.88]) {
    for (const sx of [-1, 1]) {
      b.cyl('metal', 0.006, 0.006, runL, 4, sx * (halfW - 0.04), wy, runMidZ, COL.wireSilver, { rx: Math.PI * 0.5 });
    }
    b.cyl('metal', 0.006, 0.006, span, 4, 0, wy, halfL - 0.04, COL.wireSilver, { rz: Math.PI * 0.5 });
  }

  // --- Interior Galvanized Poultry Waterer & Red Feeder Inside Run ---
  const propZ = Math.min(halfL - 0.30, coopZ1 + runL * 0.65);
  const wx = -halfW * 0.45;
  const fx = halfW * 0.45;
  // Galvanized bell waterer on red saucer tray
  b.lathe('accent', [[0.002, 0], [0.14, 0], [0.15, 0.04], [0.11, 0.045]], 12, wx, 0.0, propZ, COL.redValve);
  b.lathe('metal', [[0.002, 0.04], [0.10, 0.04], [0.095, 0.24], [0.03, 0.30], [0.002, 0.31]], 12, wx, 0.0, propZ, COL.galvBright);
  // Poultry grain feeder (red trough base + galvanized hopper cylinder)
  b.lathe('accent', [[0.002, 0], [0.15, 0], [0.16, 0.055], [0.10, 0.06]], 12, fx, 0.0, propZ, COL.redValve);
  b.cyl('metal', 0.085, 0.10, 0.26, 12, fx, 0.18, propZ, COL.galvMid);
  b.lathe('accent', [[0.11, 0.30], [0.002, 0.35]], 12, fx, 0.0, propZ, COL.redValve);

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 5. FRUIT TREE — Hero Pipe-Model Orchard Apple Tree
// ---------------------------------------------------------------------------

interface BranchJob {
  level: number;
  origin: THREE.Vector3;
  quat: THREE.Quaternion;
  length: number;
  startR: number;
  endR: number;
  sections: number;
  radialSegs: number;
  gnarliness: number;
  upTropism: number;
}

interface LeafAnchor {
  pos: THREE.Vector3;
  dir: THREE.Vector3;
  size: number;
}

function shuffleSlots(count: number, rng: () => number): number[] {
  const arr = Array.from({ length: count }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function buildOrchardFruitTree(seed = 202607): RealStructurePart[] {
  const rng = mulberry32(seed);
  const b = new ArchBuilder();

  // Accumulate bark tube triangles into one clean non-indexed BufferGeometry
  const barkPos: number[] = [];
  const barkNorm: number[] = [];
  const barkUv: number[] = [];
  const barkCol: number[] = [];

  const leafAnchors: LeafAnchor[] = [];
  const appleCandidates: THREE.Vector3[] = [];

  const queue: BranchJob[] = [
    {
      level: 0,
      origin: new THREE.Vector3(0, -0.06, 0),
      quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(0.03, 0, -0.02)),
      length: 1.24,
      startR: 0.145,
      endR: 0.095,
      sections: 9,
      radialSegs: 10,
      gnarliness: 0.045,
      upTropism: 0.04,
    },
  ];

  const vRight = new THREE.Vector3();
  const vFwd = new THREE.Vector3();
  const vUp = new THREE.Vector3();
  const qStep = new THREE.Quaternion();
  const qTarget = new THREE.Quaternion();
  const ePerturb = new THREE.Euler();
  const qAz = new THREE.Quaternion();
  const qEmerg = new THREE.Quaternion();
  const barkColorA = new THREE.Color(0x9a8672); // darker root/fork bark
  const barkColorB = new THREE.Color(0xdacbb8); // sunlit upper bark

  while (queue.length > 0) {
    const job = queue.shift()!;
    const segLen = job.length / job.sections;
    const wrapsU = Math.max(1, Math.round((2 * Math.PI * job.startR) / 0.42));

    const curPos = job.origin.clone();
    const curQuat = job.quat.clone();
    let arcLen = 0;

    const ringPts: THREE.Vector3[][] = [];
    const ringNorms: THREE.Vector3[][] = [];
    const ringVs: number[] = [];
    const ringShade: number[] = [];
    const stored: Array<{ pos: THREE.Vector3; quat: THREE.Quaternion; r: number }> = [];

    for (let s = 0; s <= job.sections; s++) {
      const t = s / job.sections;
      const rBase = job.startR + (job.endR - job.startR) * t;
      stored.push({ pos: curPos.clone(), quat: curQuat.clone(), r: rBase });

      vRight.set(1, 0, 0).applyQuaternion(curQuat);
      vFwd.set(0, 0, 1).applyQuaternion(curQuat);

      const pts: THREE.Vector3[] = [];
      const norms: THREE.Vector3[] = [];
      for (let k = 0; k <= job.radialSegs; k++) {
        const theta = (k / job.radialSegs) * Math.PI * 2;
        const cs = Math.cos(theta);
        const sn = Math.sin(theta);
        // Subtle organic root buttress flare on lower trunk
        let flare = 1.0;
        if (job.level === 0 && t < 0.36) {
          const ft = 1 - t / 0.36;
          flare = 1 + 0.44 * Math.pow(ft, 2.3) * (1 + 0.24 * Math.cos(5 * theta + 0.5));
        }
        const rr = Math.max(0.003, rBase * flare);
        const nx = vRight.x * cs + vFwd.x * sn;
        const ny = vRight.y * cs + vFwd.y * sn;
        const nz = vRight.z * cs + vFwd.z * sn;
        pts.push(new THREE.Vector3(curPos.x + nx * rr, curPos.y + ny * rr, curPos.z + nz * rr));
        norms.push(new THREE.Vector3(nx, ny, nz).normalize());
      }
      ringPts.push(pts);
      ringNorms.push(norms);
      ringVs.push(arcLen / 0.55);
      // Darker near root collar & lower crotch, brighter on upper sunlit branches
      ringShade.push(clamp(0.32 + curPos.y * 0.28 + job.level * 0.1, 0.25, 1.0));

      if (s < job.sections) {
        vUp.set(0, 1, 0).applyQuaternion(curQuat);
        curPos.addScaledVector(vUp, segLen);
        arcLen += segLen;

        // Seeded organic gnarliness + phototropic upward bend
        const gScale = job.gnarliness * (1 + 0.25 * job.level);
        ePerturb.set(
          (rng() - 0.5) * gScale * 2,
          (rng() - 0.5) * 0.12,
          (rng() - 0.5) * gScale * 2,
        );
        qStep.setFromEuler(ePerturb);
        curQuat.multiply(qStep).normalize();

        if (job.upTropism > 0) {
          vUp.set(0, 1, 0).applyQuaternion(curQuat);
          qTarget.setFromUnitVectors(vUp, UP);
          curQuat.slerp(qTarget.multiply(curQuat.clone()), job.upTropism).normalize();
        }
      }
    }

    // Emit outward-wound bark triangles between consecutive rings
    const pushBarkVert = (p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, shade: number) => {
      barkPos.push(p.x, p.y, p.z);
      barkNorm.push(n.x, n.y, n.z);
      barkUv.push(u, v);
      const r = barkColorA.r + (barkColorB.r - barkColorA.r) * shade;
      const g = barkColorA.g + (barkColorB.g - barkColorA.g) * shade;
      const bl = barkColorA.b + (barkColorB.b - barkColorA.b) * shade;
      barkCol.push(r, g, bl);
    };

    for (let s = 0; s < job.sections; s++) {
      const r0 = ringPts[s]!;
      const r1 = ringPts[s + 1]!;
      const n0 = ringNorms[s]!;
      const n1 = ringNorms[s + 1]!;
      const v0 = ringVs[s]!;
      const v1 = ringVs[s + 1]!;
      const sh0 = ringShade[s]!;
      const sh1 = ringShade[s + 1]!;

      for (let k = 0; k < job.radialSegs; k++) {
        const u0 = (k / job.radialSegs) * wrapsU;
        const u1 = ((k + 1) / job.radialSegs) * wrapsU;

        // Verified outward winding: (p(s,k), p(s+1,k), p(s,k+1)) and (p(s+1,k), p(s+1,k+1), p(s,k+1))
        pushBarkVert(r0[k]!, n0[k]!, u0, v0, sh0);
        pushBarkVert(r1[k]!, n1[k]!, u0, v1, sh1);
        pushBarkVert(r0[k + 1]!, n0[k + 1]!, u1, v0, sh0);

        pushBarkVert(r1[k]!, n1[k]!, u0, v1, sh1);
        pushBarkVert(r1[k + 1]!, n1[k + 1]!, u1, v1, sh1);
        pushBarkVert(r0[k + 1]!, n0[k + 1]!, u1, v0, sh0);
      }
    }

    // Spawn stratified lateral children with independently shuffled azimuth slots (ZERO helices!)
    const spawnChild = (
      along: number,
      azimuth: number,
      emergAngle: number,
      childLevel: number,
      len: number,
      rFactor: number,
      taperTo: number,
      secs: number,
      rSegs: number,
      gnarl: number,
      trop: number,
    ) => {
      const fIdx = clamp(along, 0, 1) * job.sections;
      const i0 = Math.min(job.sections - 1, Math.floor(fIdx));
      const i1 = i0 + 1;
      const alpha = fIdx - i0;
      const s0 = stored[i0]!;
      const s1 = stored[i1]!;
      const origin = s0.pos.clone().lerp(s1.pos, alpha);
      const parentR = s0.r + (s1.r - s0.r) * alpha;
      const pQuat = s0.quat.clone().slerp(s1.quat, alpha);

      qAz.setFromAxisAngle(UP, azimuth);
      qEmerg.setFromAxisAngle(new THREE.Vector3(1, 0, 0), emergAngle);
      const childQuat = pQuat.multiply(qAz).multiply(qEmerg).normalize();

      queue.push({
        level: childLevel,
        origin,
        quat: childQuat,
        length: len,
        startR: Math.max(0.008, parentR * rFactor),
        endR: Math.max(0.004, parentR * rFactor * taperTo),
        sections: secs,
        radialSegs: rSegs,
        gnarliness: gnarl,
        upTropism: trop,
      });
    };

    if (job.level === 0) {
      // 5 primary orchard scaffold boughs + 1 central modified-leader continuation
      const count = 5;
      const perm = shuffleSlots(count, rng);
      const azOffset = rng() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const along = 0.66 + ((i + 0.15 + rng() * 0.65) / count) * 0.32;
        const az = azOffset + ((perm[i]! + (rng() - 0.5) * 0.35) / count) * Math.PI * 2;
        const angle = (44 + rng() * 14) * (Math.PI / 180);
        const len = 1.02 + rng() * 0.24;
        spawnChild(along, az, angle, 1, len, 0.56, 0.40, 7, 7, 0.11, 0.08);
      }
      // Central crown continuation leader
      spawnChild(0.99, rng() * Math.PI * 2, (16 + rng() * 10) * (Math.PI / 180), 1, 0.96, 0.52, 0.38, 6, 6, 0.09, 0.10);
    } else if (job.level === 1) {
      // 2-3 stratified secondary limbs + 1 continuation per scaffold bough (~16 secondary limbs)
      const count = 2;
      const perm = shuffleSlots(count, rng);
      const azOffset = rng() * Math.PI * 2;
      for (let i = 0; i < count; i++) {
        const along = 0.36 + ((i + 0.15 + rng() * 0.65) / count) * 0.54;
        const az = azOffset + ((perm[i]! + (rng() - 0.5) * 0.4) / count) * Math.PI * 2;
        const angle = (36 + rng() * 18) * (Math.PI / 180);
        const len = 0.58 + rng() * 0.18;
        spawnChild(along, az, angle, 2, len, 0.64, 0.40, 5, 5, 0.13, 0.09);
      }
      // Terminal continuation limb
      spawnChild(0.99, rng() * Math.PI * 2, (18 + rng() * 14) * (Math.PI / 180), 2, 0.56 + rng() * 0.14, 0.78, 0.38, 5, 5, 0.11, 0.09);
    } else if (job.level === 2) {
      // 2 fine fruiting twigs + 1 continuation twig (~36-45 twigs)
      const perm = shuffleSlots(2, rng);
      const azOffset = rng() * Math.PI * 2;
      for (let i = 0; i < 2; i++) {
        const along = 0.42 + ((i + 0.15 + rng() * 0.65) / 2) * 0.50;
        const az = azOffset + ((perm[i]! + (rng() - 0.5) * 0.45) / 2) * Math.PI * 2;
        const angle = (34 + rng() * 20) * (Math.PI / 180);
        spawnChild(along, az, angle, 3, 0.32 + rng() * 0.14, 0.64, 0.35, 3, 4, 0.12, 0.06);
      }
      // Record outer secondary leaf anchor & apple candidate
      const tip = stored[stored.length - 1]!;
      const tipDir = UP.clone().applyQuaternion(tip.quat);
      leafAnchors.push({ pos: tip.pos.clone(), dir: tipDir, size: 0.64 + rng() * 0.16 });
      if (tip.pos.y > 1.55) {
        appleCandidates.push(stored[Math.max(1, stored.length - 2)]!.pos.clone());
      }
    } else {
      // Level 3 terminal fruiting twig: attach 3 lush leaf spray anchors along twig + apple candidate
      for (const f of [0.28, 0.65, 1.0]) {
        const idx = Math.min(stored.length - 1, Math.round(f * (stored.length - 1)));
        const st = stored[idx]!;
        const d = UP.clone().applyQuaternion(st.quat);
        leafAnchors.push({ pos: st.pos.clone(), dir: d, size: 0.56 + rng() * 0.18 });
      }
      const mid = stored[Math.floor(stored.length * 0.7)]!;
      if (mid.pos.y > 1.52 && Math.hypot(mid.pos.x, mid.pos.z) > 0.42) {
        appleCandidates.push(mid.pos.clone());
      }
    }
  }

  const barkGeo = new THREE.BufferGeometry();
  barkGeo.setAttribute('position', new THREE.Float32BufferAttribute(barkPos, 3));
  barkGeo.setAttribute('normal', new THREE.Float32BufferAttribute(barkNorm, 3));
  barkGeo.setAttribute('uv', new THREE.Float32BufferAttribute(barkUv, 2));
  barkGeo.setAttribute('color', new THREE.Float32BufferAttribute(barkCol, 3));
  b.raw('bark', barkGeo);

  // --- Lush Open-Air Orchard Leaf-Spray Canopy (~220-260 Crossed Alpha-Tested Cards) ---
  // Cap at ~120 crossed pairs (240 cards) for crisp silhouette & fast fill rate.
  const leafPos: number[] = [];
  const leafNorm: number[] = [];
  const leafUv: number[] = [];
  const leafCol: number[] = [];

  const crownCenter = new THREE.Vector3(0, 2.20, 0);
  const shadeGreen = new THREE.Color(0x739852);
  const sunGreen = new THREE.Color(0xd0e891);
  const cardCol = new THREE.Color();

  // Deterministically thin only if anchors exceed 180 (up to ~350 lush orchard sprays)
  const stride = leafAnchors.length > 180 ? leafAnchors.length / 175 : 1;
  const sideAxis = new THREE.Vector3();
  const fwdAxis = new THREE.Vector3();
  const upAxis = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();
  const vRad = new THREE.Vector3();

  for (let acc = 0; acc < leafAnchors.length; acc += stride) {
    const anchor = leafAnchors[Math.floor(acc)]!;
    // Orient spray upward & outward from crown center with gentle organic spread
    upAxis.copy(anchor.pos).sub(crownCenter);
    if (upAxis.lengthSq() < 1e-4) upAxis.set(0, 1, 0);
    upAxis.normalize().multiplyScalar(0.55).addScaledVector(anchor.dir, 0.35).add(new THREE.Vector3(0, 0.35, 0));
    upAxis.x += (rng() - 0.5) * 0.45;
    upAxis.z += (rng() - 0.5) * 0.45;
    upAxis.normalize();

    const ref = Math.abs(upAxis.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP;
    sideAxis.crossVectors(ref, upAxis).normalize();
    fwdAxis.crossVectors(upAxis, sideAxis).normalize();

    // Rotate card pair randomly around its stem axis so cards never align on a grid
    const twist = rng() * Math.PI;
    const ct = Math.cos(twist);
    const st = Math.sin(twist);
    const axisA = sideAxis.clone().multiplyScalar(ct).addScaledVector(fwdAxis, st);
    const axisB = sideAxis.clone().multiplyScalar(-st).addScaledVector(fwdAxis, ct);

    const len = anchor.size;
    const halfW = len * 0.56;
    const arch = len * 0.10;

    // Per-cluster sunlit-to-interior color gradient + subtle hue variance
    const distFromCenter = anchor.pos.distanceTo(crownCenter);
    const sunMix = clamp((anchor.pos.y - 1.4) / 1.8 * 0.58 + (distFromCenter / 1.45) * 0.42, 0, 1);
    cardCol.copy(shadeGreen).lerp(sunGreen, sunMix);
    const jitter = 0.93 + rng() * 0.14;
    cardCol.multiplyScalar(jitter);

    const emitCard = (widthAxis: THREE.Vector3, faceNorm: THREE.Vector3) => {
      // Base left (uv 0,0), base right (uv 1,0), tip right (uv 1,1), tip left (uv 0,1)
      const pBL = anchor.pos.clone().addScaledVector(widthAxis, -halfW);
      const pBR = anchor.pos.clone().addScaledVector(widthAxis, halfW);
      const pTR = anchor.pos.clone().addScaledVector(upAxis, len).addScaledVector(widthAxis, halfW).addScaledVector(faceNorm, arch);
      const pTL = anchor.pos.clone().addScaledVector(upAxis, len).addScaledVector(widthAxis, -halfW).addScaledVector(faceNorm, arch);

      const verts: Array<[THREE.Vector3, number, number]> = [
        [pBL, 0, 0],
        [pBR, 1, 0],
        [pTR, 1, 1],
        [pBL, 0, 0],
        [pTR, 1, 1],
        [pTL, 0, 1],
      ];

      for (const [vp, u, v] of verts) {
        vPos.copy(vp);
        // Crown-volume blended normal: soft sunlit dome shading with zero harsh card seams
        vRad.copy(vPos).sub(crownCenter);
        vRad.y += 0.35;
        vRad.normalize();
        vNorm.copy(faceNorm).multiplyScalar(0.28).addScaledVector(vRad, 0.72).normalize();

        leafPos.push(vPos.x, vPos.y, vPos.z);
        leafNorm.push(vNorm.x, vNorm.y, vNorm.z);
        leafUv.push(u, v);
        // Slight petiole self-occlusion darkening at base (v=0) vs crisp tip (v=1)
        const tipLift = 0.84 + 0.16 * v;
        leafCol.push(cardCol.r * tipLift, cardCol.g * tipLift, cardCol.b * tipLift);
      }
    };

    emitCard(axisA, axisB);
    emitCard(axisB, axisA);
  }

  const leafGeo = new THREE.BufferGeometry();
  leafGeo.setAttribute('position', new THREE.Float32BufferAttribute(leafPos, 3));
  leafGeo.setAttribute('normal', new THREE.Float32BufferAttribute(leafNorm, 3));
  leafGeo.setAttribute('uv', new THREE.Float32BufferAttribute(leafUv, 2));
  leafGeo.setAttribute('color', new THREE.Float32BufferAttribute(leafCol, 3));
  b.raw('orchard-leaf', leafGeo);

  // --- ~22–26 Glossy Ripe Orchard Apples Hanging Underneath Outer Twigs ---
  const applePalette = [0xc92228, 0xd83726, 0xb51d23, 0xdd4f28];
  const placedApples: THREE.Vector3[] = [];
  const shuffled = shuffleSlots(appleCandidates.length, rng);
  for (const idx of shuffled) {
    if (placedApples.length >= 34) break;
    const pt = appleCandidates[idx]!;
    if (placedApples.some((p) => p.distanceToSquared(pt) < 0.22 * 0.22)) continue;
    placedApples.push(pt);
    const r = 0.054 + rng() * 0.010;
    const ay = pt.y - 0.055;
    // Tiny woody apple stem hanging from twig
    b.cyl('bark', 0.004, 0.003, 0.042, 4, pt.x, pt.y - 0.022, pt.z, 0x6e553b, { groundAO: false });
    // Oblate glossy crimson apple (8×6 sphere)
    const hex = applePalette[Math.floor(rng() * applePalette.length)]!;
    b.sphere('fruit', r, 8, 6, pt.x, ay, pt.z, hex, { sy: 0.88, groundAO: false });
  }

  return b.finalize();
}

// ---------------------------------------------------------------------------
// 6. COMPOST BIN — Three-Bay Slatted Cedar Compost Station
// ---------------------------------------------------------------------------

function buildCompostBin(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = depthM > widthM + 0.05;
  const length = clamp((rotate90 ? depthM : widthM) - 0.08, 0.95, 3.2);
  const depth = clamp((rotate90 ? widthM : depthM) - 0.08, 0.72, 1.25);
  const halfL = length * 0.5;
  const halfD = depth * 0.5;
  const height = 0.95;

  const bays = length >= 1.10 ? 3 : 2;
  const bayW = length / bays;
  const postS = 0.068;

  // Corner & divider cedar posts (-0.04 .. 0.95 m)
  for (let i = 0; i <= bays; i++) {
    const px = -halfL + i * bayW;
    b.box('cedar', postS, height + 0.04, postS, px, (height - 0.04) * 0.5, -halfD + postS * 0.5, COL.cedarDark);
    b.box('cedar', postS, height + 0.04, postS, px, (height - 0.04) * 0.5, halfD - postS * 0.5, COL.cedarDark);
    // Front removable-slat channel cleats
    b.box('cedar', 0.022, height - 0.06, 0.032, px, height * 0.5, halfD - 0.055, COL.cedarTrim);
  }

  // Spaced horizontal cedar slats (air-circulation gaps!) along back, outer sides, and dividers
  const slatRows = 6;
  const slatH = 0.11;
  for (let r = 0; r < slatRows; r++) {
    const sy = 0.08 + r * 0.148;
    // Back slats spanning full width
    b.box('cedar', length - 0.02, slatH, 0.024, 0, sy, -halfD + 0.022, COL.cedarWarm, { rotateUV: true });
    // End walls & internal bay dividers
    for (let i = 0; i <= bays; i++) {
      const px = -halfL + i * bayW;
      b.box('cedar', 0.024, slatH, depth - 0.08, px, sy, 0, i === 0 || i === bays ? COL.cedarWarm : COL.cedarMid, { rotateUV: true });
    }
  }

  // Removable front slats stacked to distinct maturity heights + domed layered compost mounds!
  const bayProfiles: Array<{ frontSlats: number; heapH: number; col: number }> = [
    { frontSlats: 4, heapH: 0.66, col: COL.soilFresh },
    { frontSlats: 5, heapH: 0.78, col: COL.soilMid },
    { frontSlats: 2, heapH: 0.42, col: COL.soilRich },
  ];

  for (let i = 0; i < bays; i++) {
    const prof = bayProfiles[i % bayProfiles.length]!;
    const cx = -halfL + (i + 0.5) * bayW;
    // Removable front boards slotted between front cleats
    for (let r = 0; r < prof.frontSlats; r++) {
      const sy = 0.08 + r * 0.148;
      b.box('cedar', bayW - postS - 0.015, slatH, 0.024, cx, sy, halfD - 0.03, COL.cedarMid, { rotateUV: true });
    }
    // Compost fill block + rounded organic mound crown
    const fillW = bayW - 0.06;
    const fillD = depth - 0.12;
    const baseFillH = prof.heapH * 0.65;
    b.box('soil', fillW, baseFillH, fillD, cx, baseFillH * 0.5, -0.02, prof.col);
    b.sphere('soil', 0.5, 10, 6, cx, baseFillH * 0.88, -0.03, prof.col, {
      sx: fillW * 0.96,
      sy: prof.heapH * 0.72,
      sz: fillD * 0.92,
      groundAO: false,
    });
  }

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 7. RAIN BARREL — Ribbed Harvest Rain Barrel on Stand
// ---------------------------------------------------------------------------

function buildRainBarrel(): RealStructurePart[] {
  const b = new ArchBuilder();
  const standH = 0.24;
  const segs = 32;
  const barrelTone = 0x354a44; // calm architectural slate-green matching galvanized benches & concrete
  const mutedBrass = 0xb38f48;

  // Stone footing pad (-0.04 .. 0.04 m) + slatted cedar timber stand (0.04 .. 0.24 m)
  b.box('stone', 0.68, 0.08, 0.68, 0, 0.0, 0, COL.stoneBase);
  for (const sx of [-0.24, 0.24]) {
    for (const sz of [-0.24, 0.24]) {
      b.box('cedar', 0.075, standH - 0.04, 0.075, sx, 0.04 + (standH - 0.04) * 0.5, sz, COL.cedarDark);
    }
  }
  for (let i = -2; i <= 2; i++) {
    b.box('cedar', 0.60, 0.032, 0.085, 0, standH - 0.016, i * 0.12, COL.cedarWarm);
  }

  // Smooth coopered architectural barrel silhouette via high-segment LatheGeometry (0.24 .. 1.04 m)
  const bH = 0.80;
  b.lathe(
    'accent',
    [
      [0.002, 0],
      [0.258, 0],
      [0.268, 0.03],
      [0.284, 0.13],
      [0.300, 0.27],
      [0.310, 0.40],
      [0.300, 0.53],
      [0.284, 0.67],
      [0.272, 0.74],
      [0.284, 0.768],
      [0.284, bH],
      [0.248, bH],
      [0.244, bH - 0.03],
    ],
    segs,
    0,
    standH,
    0,
    barrelTone,
    { groundAO: false },
  );

  // 3 form-fitted brushed dark-steel banding hoops matching local barrel curvature (zero gap)
  const hoops: Array<[number, number, number]> = [
    [standH + 0.13, 0.288, 0.026],
    [standH + 0.40, 0.314, 0.030],
    [standH + 0.67, 0.288, 0.026],
  ];
  for (const [hy, hr, hh] of hoops) {
    b.cyl('metal', hr, hr, hh, segs, 0, hy, 0, COL.ironDark, { openEnded: true });
    b.cyl('metal', hr + 0.002, hr + 0.002, 0.005, segs, 0, hy + hh * 0.5, 0, COL.mullionCharcoal, { openEnded: true });
    b.cyl('metal', hr + 0.002, hr + 0.002, 0.005, segs, 0, hy - hh * 0.5, 0, COL.mullionCharcoal, { openEnded: true });
  }
  // Subtle rounded top lip ring + recessed fine-mesh debris screen lid
  b.cyl('accent', 0.286, 0.286, 0.018, segs, 0, standH + bH - 0.009, 0, barrelTone, { openEnded: true, groundAO: false });
  b.cyl('accent', 0.246, 0.246, 0.012, 28, 0, standH + bH - 0.025, 0, COL.hdpeBlack, { groundAO: false });

  // Muted satin brass spigot assembly with escutcheon flange collar, valve body & T-bar shutoff
  const spY = standH + 0.11;
  b.cyl('metal', 0.034, 0.034, 0.014, 12, 0, spY, 0.280, COL.ironDark, { rx: Math.PI * 0.5 });
  b.cyl('metal', 0.018, 0.020, 0.082, 12, 0, spY, 0.312, mutedBrass, { rx: Math.PI * 0.5 });
  b.cyl('metal', 0.013, 0.011, 0.052, 12, 0, spY - 0.026, 0.344, mutedBrass);
  b.cyl('metal', 0.010, 0.010, 0.028, 10, 0, spY + 0.018, 0.324, mutedBrass);
  b.box('metal', 0.068, 0.012, 0.016, 0, spY + 0.032, 0.324, mutedBrass); // T-bar shutoff

  // Curved overflow diverter elbow with wall collar off upper side
  b.cyl('metal', 0.032, 0.032, 0.014, 12, 0.273, standH + bH - 0.09, 0, COL.ironDark, { rz: Math.PI * 0.5 });
  b.tube(
    'metal',
    [
      new THREE.Vector3(0.27, standH + bH - 0.09, 0),
      new THREE.Vector3(0.35, standH + bH - 0.09, 0),
      new THREE.Vector3(0.385, standH + bH - 0.16, 0),
    ],
    0.020,
    12,
    10,
    COL.galvMid,
  );

  return b.finalize();
}

// ---------------------------------------------------------------------------
// 8. BEEHIVE — Classic Langstroth Painted Cedar Apiary Hive
// ---------------------------------------------------------------------------

function buildBeehive(): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = 0.46;
  const d = 0.54;
  const standH = 0.24;

  // Natural stained cedar hive stand (-0.04 .. 0.24 m) + alighting landing board
  for (const sx of [-0.19, 0.19]) {
    for (const sz of [-0.22, 0.22]) {
      b.box('cedar', 0.055, standH + 0.04, 0.055, sx, (standH - 0.04) * 0.5, sz, COL.cedarDark);
    }
  }
  b.box('cedar', w + 0.02, 0.038, d + 0.02, 0, standH - 0.015, 0, COL.cedarMid);
  // Protruding front landing board + dark entrance slot
  b.box('cedar', w, 0.024, 0.11, 0, standH + 0.012, d * 0.5 + 0.05, COL.cedarWarm);
  b.box('accent', w * 0.62, 0.022, 0.04, 0, standH + 0.032, d * 0.5 - 0.01, COL.hdpeBlack, { groundAO: false });

  // Stacked cream-painted cedar brood boxes + shallow honey super
  const boxes: Array<{ h: number; col: number }> = [
    { h: 0.25, col: COL.paintCream },
    { h: 0.25, col: COL.paintIvory },
    { h: 0.17, col: COL.paintCream },
  ];
  let curY = standH + 0.04;
  for (const bx of boxes) {
    const cy = curY + bx.h * 0.5;
    b.box('cedar', w, bx.h - 0.008, d, 0, cy, 0, bx.col, { rotateUV: true, groundAO: false });
    // Crisp seam shadow reveal between boxes
    b.box('cedar', w - 0.02, 0.012, d - 0.02, 0, curY + bx.h, 0, COL.cedarDark, { groundAO: false });
    // Proud beveled side hand-hold cleats
    for (const sx of [-1, 1]) {
      b.box('cedar', 0.022, 0.034, 0.18, sx * (w * 0.5 + 0.008), cy + bx.h * 0.16, 0, COL.cedarMid, { groundAO: false });
    }
    curY += bx.h;
  }

  // Telescoping galvanized metal-clad pitched roof cap
  const lidY = curY + 0.045;
  b.box('cedar', w + 0.06, 0.07, d + 0.06, 0, curY + 0.03, 0, COL.paintIvory, { groundAO: false });
  // Gently pitched galvanized sheet-metal outer lid
  b.box('metal', (w + 0.09) * 0.53, 0.022, d + 0.09, -(w + 0.08) * 0.25, lidY + 0.036, 0, COL.galvBright, { rz: 0.14 });
  b.box('metal', (w + 0.09) * 0.53, 0.022, d + 0.09, (w + 0.08) * 0.25, lidY + 0.036, 0, COL.galvBright, { rz: -0.14 });
  b.box('metal', 0.04, 0.025, d + 0.095, 0, lidY + 0.056, 0, COL.galvMid);

  return b.finalize();
}

// ---------------------------------------------------------------------------
// 9. BARN — Architectural Timber Gambrel-Roof Barn
// ---------------------------------------------------------------------------

function buildBarn(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = widthM > depthM + 0.05;
  const span = clamp((rotate90 ? depthM : widthM) - 0.16, 2.4, 5.2);
  const length = clamp((rotate90 ? widthM : depthM) - 0.16, 2.8, 6.4);
  const halfW = span * 0.5;
  const halfL = length * 0.5;

  const stoneH = 0.26;
  const eaveH = 2.38;
  const kneeX = halfW * 0.68;
  const kneeH = eaveH + span * 0.28;
  const ridgeH = kneeH + span * 0.16;

  // --- Stone Masonry Foundation (-0.04 .. 0.26 m) ---
  b.box('stone', span + 0.08, stoneH + 0.04, length + 0.08, 0, (stoneH - 0.04) * 0.5, 0, COL.stoneBase);

  // --- Classic Barn-Red Vertical Timber Walls + Crisp Gambrel End Pediments ---
  b.box('cedar', span, eaveH - stoneH, length, 0, (eaveH + stoneH) * 0.5, 0, COL.barnRed);

  // Gambrel upper roof body (extruded cleanly across full length!)
  const gambrelPts: Array<[number, number]> = [
    [-halfW, eaveH],
    [halfW, eaveH],
    [kneeX, kneeH],
    [0, ridgeH],
    [-kneeX, kneeH],
  ];
  b.extrudeXY('cedar', gambrelPts, length, 0, COL.barnRed, { groundAO: false });

  // White corner boards & horizontal eave trim
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('cedar', 0.11, eaveH - stoneH + 0.06, 0.11, sx * halfW, (eaveH + stoneH) * 0.5, sz * halfL, COL.paintWhite);
    }
    b.box('cedar', 0.06, 0.10, length + 0.06, sx * (halfW + 0.01), eaveH, 0, COL.paintWhite);
  }

  // --- 4-Slope Corrugated Galvanized Metal Gambrel Roof ---
  const roofL = length + 0.44;
  const lowDx = halfW - kneeX;
  const lowDy = kneeH - eaveH;
  const lowAngle = Math.atan2(lowDy, lowDx);
  const lowLen = Math.hypot(lowDx, lowDy) + 0.26;
  const hiDx = kneeX;
  const hiDy = ridgeH - kneeH;
  const hiAngle = Math.atan2(hiDy, hiDx);
  const hiLen = Math.hypot(hiDx, hiDy) + 0.08;

  for (const sx of [-1, 1]) {
    // Lower steep slope (with overhanging eave)
    b.box(
      'roof',
      lowLen,
      0.055,
      roofL,
      sx * ((halfW + kneeX) * 0.5 + 0.06),
      (eaveH + kneeH) * 0.5 - 0.02,
      0,
      COL.roofGalv,
      { rz: -sx * lowAngle, uvScale: 1.25, groundAO: false },
    );
    // Upper shallow slope
    b.box(
      'roof',
      hiLen,
      0.055,
      roofL,
      sx * (kneeX * 0.5),
      (kneeH + ridgeH) * 0.5 + 0.04,
      0,
      COL.roofGalv,
      { rz: -sx * hiAngle, uvScale: 1.25, groundAO: false },
    );
    // White gable rake trim along gambrel edges
    for (const sz of [-1, 1]) {
      const z = sz * (halfL + 0.18);
      b.beam('cedar', [sx * (halfW + 0.16), eaveH - 0.12, z], [sx * kneeX, kneeH + 0.04, z], 0.07, 0.06, COL.paintWhite);
      b.beam('cedar', [sx * kneeX, kneeH + 0.04, z], [0, ridgeH + 0.05, z], 0.07, 0.06, COL.paintWhite);
    }
  }
  // Galvanized ridge cap
  b.box('metal', 0.14, 0.06, roofL + 0.04, 0, ridgeH + 0.07, 0, COL.galvBright);

  // --- Double Cross-Braced Sliding Barn Doors (front +Z) ---
  const doorsW = Math.min(1.92, span * 0.62);
  const doorsH = 2.08;
  const leafW = doorsW * 0.485;
  const zDoor = halfL + 0.045;
  // Steel overhead sliding track
  b.box('metal', doorsW + 0.75, 0.055, 0.055, 0, stoneH + doorsH + 0.06, zDoor + 0.02, COL.ironDark);
  for (const sx of [-1, 1]) {
    const cx = sx * (leafW * 0.5 + 0.015);
    const cy = stoneH + doorsH * 0.5;
    b.box('cedar', leafW, doorsH, 0.05, cx, cy, zDoor, COL.barnRed);
    // Crisp white outer border + X-buck cross braces
    b.box('cedar', leafW + 0.02, 0.095, 0.068, cx, stoneH + doorsH - 0.04, zDoor + 0.012, COL.paintWhite);
    b.box('cedar', leafW + 0.02, 0.095, 0.068, cx, stoneH + 0.04, zDoor + 0.012, COL.paintWhite);
    b.box('cedar', 0.095, doorsH, 0.068, cx - leafW * 0.5 + 0.04, cy, zDoor + 0.012, COL.paintWhite);
    b.box('cedar', 0.095, doorsH, 0.068, cx + leafW * 0.5 - 0.04, cy, zDoor + 0.012, COL.paintWhite);
    b.beam('cedar', [cx - leafW * 0.42, stoneH + 0.08, zDoor + 0.032], [cx + leafW * 0.42, stoneH + doorsH - 0.08, zDoor + 0.032], 0.085, 0.034, COL.paintWhite);
    b.beam('cedar', [cx + leafW * 0.42, stoneH + 0.08, zDoor + 0.032], [cx - leafW * 0.42, stoneH + doorsH - 0.08, zDoor + 0.032], 0.085, 0.034, COL.paintWhite);
  }

  // --- Upper Hayloft Window + Protruding Hay-Hood Beam ---
  const loftY = (eaveH + ridgeH) * 0.48 + 0.14;
  b.box('accent', 0.72, 0.76, 0.04, 0, loftY, halfL + 0.01, COL.hdpeBlack, { groundAO: false });
  b.box('cedar', 0.88, 0.08, 0.072, 0, loftY + 0.39, halfL + 0.026, COL.paintWhite);
  b.box('cedar', 0.88, 0.08, 0.072, 0, loftY - 0.39, halfL + 0.026, COL.paintWhite);
  b.box('cedar', 0.08, 0.86, 0.072, -0.39, loftY, halfL + 0.026, COL.paintWhite);
  b.box('cedar', 0.08, 0.86, 0.072, 0.39, loftY, halfL + 0.026, COL.paintWhite);
  b.beam('cedar', [-0.34, loftY - 0.34, halfL + 0.024], [0.34, loftY + 0.34, halfL + 0.024], 0.048, 0.022, COL.paintWhite);
  b.beam('cedar', [0.34, loftY - 0.34, halfL + 0.024], [-0.34, loftY + 0.34, halfL + 0.024], 0.048, 0.022, COL.paintWhite);
  // Hay-trolley hood beam protruding from peak
  b.box('cedar', 0.12, 0.14, 0.55, 0, ridgeH - 0.14, halfL + 0.24, COL.cedarDark);

  // --- Side Multi-Pane Barn Windows (both long walls) ---
  const winCount = length >= 4.0 ? 2 : 1;
  for (const sx of [-1, 1]) {
    for (let i = 0; i < winCount; i++) {
      const wz = winCount === 1 ? 0 : (i === 0 ? -length * 0.24 : length * 0.24);
      const wy = 1.48;
      const wx = sx * (halfW + 0.015);
      b.box('accent', 0.02, 0.62, 0.62, sx * (halfW + 0.005), wy, wz, COL.hdpeBlack, { groundAO: false });
      b.box('glass', 0.012, 0.58, 0.58, wx + sx * 0.006, wy, wz, COL.glassClear, { groundAO: false });
      b.box('cedar', 0.05, 0.06, 0.72, wx, wy + 0.32, wz, COL.paintWhite);
      b.box('cedar', 0.05, 0.06, 0.72, wx, wy - 0.32, wz, COL.paintWhite);
      b.box('cedar', 0.05, 0.66, 0.06, wx, wy, wz - 0.32, COL.paintWhite);
      b.box('cedar', 0.05, 0.66, 0.06, wx, wy, wz + 0.32, COL.paintWhite);
      b.box('cedar', 0.03, 0.03, 0.60, wx + sx * 0.012, wy, wz, COL.paintWhite);
      b.box('cedar', 0.03, 0.60, 0.03, wx + sx * 0.012, wy, wz, COL.paintWhite);
    }
  }

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 10. COLD FRAME — Sloped Cedar Box with Hinged Propped Clear Glass Sashes
// ---------------------------------------------------------------------------

function buildColdFrame(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = depthM > widthM + 0.05;
  const w = clamp((rotate90 ? depthM : widthM) - 0.08, 0.65, 2.4);
  const d = clamp((rotate90 ? widthM : depthM) - 0.08, 0.55, 1.8);
  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const rearH = 0.52;
  const frontH = 0.28;
  const wallT = 0.045;

  // Rear & front cedar walls (-0.04 m skirt)
  b.box('cedar', w, rearH + 0.04, wallT, 0, (rearH - 0.04) * 0.5, -halfD + wallT * 0.5, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', w, frontH + 0.04, wallT, 0, (frontH - 0.04) * 0.5, halfD - wallT * 0.5, COL.cedarWarm, { rotateUV: true });
  // Sloped left/right cedar side walls
  const sideShape = new THREE.Shape();
  sideShape.moveTo(-halfD, -0.04);
  sideShape.lineTo(halfD, -0.04);
  sideShape.lineTo(halfD, frontH);
  sideShape.lineTo(-halfD, rearH);
  sideShape.closePath();
  for (const sx of [-1, 1]) {
    const raw = new THREE.ExtrudeGeometry(sideShape, { depth: wallT, bevelEnabled: false, curveSegments: 1 });
    raw.rotateY(-Math.PI * 0.5);
    raw.translate(sx * (halfW - wallT * 0.5) + wallT * 0.5, 0, 0);
    const out = normalizeAndColor(raw, COL.cedarWarm, { boxUVScale: 0.9, rotateUV: true, groundAO: true });
    raw.dispose();
    b.raw('cedar', out);
  }
  // Interior dark tilled soil floor
  b.box('soil', w - wallT * 2, 0.09, d - wallT * 2, 0, 0.045, 0, COL.soilRich);

  // Hinged clear-glass sash lids propped open 9° on wooden ventilation stays
  const sashCount = w >= 1.4 ? 2 : 1;
  const sashW = (w - 0.04) / sashCount - 0.02;
  const boxPitch = Math.atan2(rearH - frontH, d);
  const openPitch = Math.max(0.02, boxPitch - 0.16);
  const lidLen = Math.hypot(d + 0.04, rearH - frontH);

  for (let i = 0; i < sashCount; i++) {
    const cx = -halfW + 0.02 + (i + 0.5) * ((w - 0.04) / sashCount);
    // Pivot sits at rear top edge (0, rearH, -halfD)
    const midY = rearH - Math.sin(openPitch) * (lidLen * 0.5) + 0.02;
    const midZ = -halfD + Math.cos(openPitch) * (lidLen * 0.5);
    // Sash perimeter rails
    b.box('cedar', 0.042, 0.036, lidLen, cx - sashW * 0.5 + 0.02, midY, midZ, COL.cedarDark, { rx: openPitch });
    b.box('cedar', 0.042, 0.036, lidLen, cx + sashW * 0.5 - 0.02, midY, midZ, COL.cedarDark, { rx: openPitch });
    b.box('cedar', sashW, 0.036, 0.042, cx, rearH + 0.015, -halfD + 0.02, COL.cedarDark, { rx: openPitch });
    const frontEdgeY = rearH - Math.sin(openPitch) * lidLen + 0.02;
    const frontEdgeZ = -halfD + Math.cos(openPitch) * lidLen;
    b.box('cedar', sashW, 0.036, 0.042, cx, frontEdgeY, frontEdgeZ, COL.cedarDark, { rx: openPitch });
    // Clear fluted twin-wall polycarbonate glazing + subtle longitudinal fluting ribs
    b.box('glass', sashW - 0.06, 0.012, lidLen - 0.06, cx, midY, midZ, COL.glassClear, { rx: openPitch, groundAO: false });
    const ribCount = Math.max(2, Math.round(sashW / 0.22));
    for (let r = 1; r < ribCount; r++) {
      const rxOff = -sashW * 0.5 + (r / ribCount) * sashW;
      b.box('metal', 0.008, 0.014, lidLen - 0.08, cx + rxOff, midY + 0.004, midZ, COL.roofGalv, { rx: openPitch, groundAO: false });
    }
    // Galvanized notched ventilation prop arm at front edge + rear strap hinges
    b.beam('metal', [cx + sashW * 0.32, frontH, halfD - 0.03], [cx + sashW * 0.32, frontEdgeY - 0.015, frontEdgeZ - 0.02], 0.016, 0.016, COL.roofGalv);
    b.box('metal', 0.035, 0.016, 0.06, cx - sashW * 0.3, rearH + 0.025, -halfD + 0.01, COL.ironDark);
    b.box('metal', 0.035, 0.016, 0.06, cx + sashW * 0.3, rearH + 0.025, -halfD + 0.01, COL.ironDark);
  }

  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 11. GATE — Cross-Braced Cedar Farm/Garden Gate
// ---------------------------------------------------------------------------

function buildGate(widthM: number, depthM: number, axisZ: boolean): RealStructurePart[] {
  const b = new ArchBuilder();
  const gateSpan = clamp(axisZ ? depthM : widthM, 0.45, 2.2);
  const halfS = gateSpan * 0.5;
  const h = 1.04;

  // Flanking sturdy cedar hinge & latch posts (-0.04 .. 1.14 m)
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.10, 1.18, 0.10, sx * (halfS - 0.03), 0.55, 0, COL.cedarDark);
    b.box('cedar', 0.125, 0.035, 0.125, sx * (halfS - 0.03), 1.15, 0, COL.cedarTrim);
  }
  // Framed cedar gate leaf with cross-brace & vertical slats
  const leafW = Math.max(0.28, gateSpan - 0.18);
  b.box('cedar', leafW, 0.075, 0.048, 0, h - 0.08, 0, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', leafW, 0.075, 0.048, 0, 0.22, 0, COL.cedarWarm, { rotateUV: true });
  b.box('cedar', 0.07, h - 0.14, 0.048, -leafW * 0.5 + 0.035, 0.14 + (h - 0.14) * 0.5, 0, COL.cedarWarm);
  b.box('cedar', 0.07, h - 0.14, 0.048, leafW * 0.5 - 0.035, 0.14 + (h - 0.14) * 0.5, 0, COL.cedarWarm);
  // Diagonal anti-sag compression brace
  b.beam('cedar', [-leafW * 0.44, 0.24, 0], [leafW * 0.44, h - 0.10, 0], 0.06, 0.042, COL.cedarMid);
  // Vertical spaced gate slats
  const slats = clamp(Math.round(leafW / 0.13), 2, 12);
  for (let i = 1; i < slats; i++) {
    const sx = -leafW * 0.5 + (i / slats) * leafW;
    b.box('cedar', 0.055, h - 0.16, 0.022, sx, 0.16 + (h - 0.16) * 0.5, 0.018, COL.cedarWarm);
  }
  // Dark iron strap hinges & ring latch
  for (const hy of [0.24, h - 0.10]) {
    b.box('metal', 0.24, 0.032, 0.058, -leafW * 0.5 + 0.08, hy, 0, COL.ironDark);
  }
  b.box('metal', 0.10, 0.035, 0.062, leafW * 0.5 - 0.02, h - 0.24, 0, COL.ironDark);

  if (axisZ) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

// ---------------------------------------------------------------------------
// 12–18. Standalone Farm Props (Hay Bale, Crate Stack, Water Tap, IBC Tote,
//        Signpost, Scarecrow, Grow Tent)
// ---------------------------------------------------------------------------

function buildHayBale(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const rotate90 = depthM > widthM + 0.05;
  const baleL = 0.88;
  const baleW = 0.44;
  const baleH = 0.36;

  const addBale = (cx: number, cy: number, cz: number, ry: number) => {
    // Bound golden straw core with softly chamfered top/bottom shoulder edges
    b.box('cedar', baleL, baleH, baleW, cx, cy, cz, COL.strawGold, { ry, uvScale: 1.5 });
    b.box('cedar', baleL - 0.04, baleH + 0.025, baleW - 0.06, cx, cy, cz, COL.strawGold, { ry, uvScale: 1.5 });
    // Two taut sisal baling twine loops
    for (const dx of [-baleL * 0.26, baleL * 0.26]) {
      const rx = cx + dx * Math.cos(ry);
      const rz = cz - dx * Math.sin(ry);
      b.box('accent', 0.018, baleH + 0.034, baleW + 0.016, rx, cy, rz, COL.twineBrown, { ry, groundAO: false });
    }
  };

  addBale(0, baleH * 0.5 - 0.02, 0, 0.04);
  if (Math.min(widthM, depthM) >= 0.45) {
    addBale(0.03, baleH * 1.48 - 0.02, -0.02, -0.10);
  }
  if (rotate90) b.rotateAllY(Math.PI * 0.5);
  return b.finalize();
}

function buildCrateStack(): RealStructurePart[] {
  const b = new ArchBuilder();
  const addCrate = (cx: number, cy: number, cz: number, ry: number, fillCol?: number) => {
    const cw = 0.46;
    const ch = 0.26;
    const cd = 0.32;
    const cos = Math.cos(ry);
    const sin = Math.sin(ry);
    const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
      cx + lx * cos + lz * sin,
      cy + ly,
      cz - lx * sin + lz * cos,
    ];
    // Bottom slats
    b.box('cedar', cw, 0.02, cd, ...pt(0, 0.01, 0), COL.cedarMid, { ry });
    // 4 corner cleats
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.box('cedar', 0.032, ch, 0.032, ...pt(sx * (cw * 0.5 - 0.018), ch * 0.5, sz * (cd * 0.5 - 0.018)), COL.cedarDark, { ry });
      }
    }
    // 3 horizontal spaced crate slats on all 4 sides
    for (const sy of [0.045, 0.13, 0.215]) {
      for (const sz of [-1, 1]) {
        b.box('cedar', cw, 0.055, 0.016, ...pt(0, sy, sz * (cd * 0.5 - 0.008)), COL.cedarWarm, { ry, rotateUV: true });
      }
      for (const sx of [-1, 1]) {
        b.box('cedar', 0.016, 0.055, cd - 0.02, ...pt(sx * (cw * 0.5 - 0.008), sy, 0), COL.cedarWarm, { ry, rotateUV: true });
      }
    }
    if (fillCol !== undefined) {
      for (const [lx, lz, r] of [[-0.11, -0.05, 0.058], [0.02, 0.04, 0.062], [0.12, -0.04, 0.055], [-0.04, 0.06, 0.052]] as const) {
        b.sphere('fruit', r, 7, 5, ...pt(lx, ch - 0.03, lz), fillCol, { sy: 0.85, groundAO: false });
      }
    }
  };

  addCrate(-0.14, -0.025, -0.06, 0.08);
  addCrate(0.18, -0.025, 0.12, -0.14, 0x5b7f40);
  addCrate(-0.10, 0.235, -0.04, 0.22, 0x9e3b2f);
  return b.finalize();
}

function buildWaterTap(): RealStructurePart[] {
  const b = new ArchBuilder();
  // Low chamfered stone splash pad (0.46 × 0.46 m footprint so 0.5 m greenhouse/outdoor
  // instances scale ~1:1 to an honest 0.82 m waist-high commercial irrigation hydrant!)
  b.box('stone', 0.46, 0.07, 0.46, 0, -0.005, 0, COL.stoneBase);
  // Cast-iron bolted floor flange collar
  b.cyl('metal', 0.068, 0.074, 0.036, 12, 0, 0.048, 0, COL.galvMid);
  // Galvanized commercial vertical standpipe riser + reinforcing bracket
  b.cyl('metal', 0.024, 0.026, 0.74, 12, 0, 0.42, 0, COL.galvBright);
  b.cyl('metal', 0.034, 0.034, 0.036, 10, 0, 0.77, 0, COL.galvMid);
  // Curved brass hose bibcock spout
  b.tube(
    'metal',
    [
      new THREE.Vector3(0, 0.74, 0.015),
      new THREE.Vector3(0, 0.74, 0.115),
      new THREE.Vector3(0, 0.67, 0.155),
    ],
    0.016,
    8,
    6,
    COL.brass,
  );
  // Classic red valve wheel handle on top + neat coiled dark hose ring resting on stone pad
  b.cyl('metal', 0.009, 0.009, 0.048, 6, 0, 0.775, 0.065, COL.brass);
  b.cyl('accent', 0.048, 0.048, 0.015, 12, 0, 0.805, 0.065, COL.redValve, { groundAO: false });
  return b.finalize();
}

function buildIbcTote(): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = 1.0;
  const d = 1.12;
  const palH = 0.14;
  const tankH = 0.96;

  // Slatted wooden shipping pallet base (-0.04 .. 0.14 m)
  for (const sx of [-0.42, 0, 0.42]) {
    b.box('cedar', 0.09, palH + 0.04, d, sx, (palH - 0.04) * 0.5, 0, COL.cedarDark);
  }
  for (let i = 0; i < 6; i++) {
    const pz = -d * 0.45 + (i / 5) * (d * 0.90);
    b.box('cedar', w, 0.026, 0.11, 0, palH - 0.013, pz, COL.cedarWarm);
  }

  // Translucent HDPE water cube + subtle blue inner water volume
  b.box('poly', w - 0.08, tankH, d - 0.08, 0, palH + tankH * 0.5, 0, COL.ibcPoly, { groundAO: false });
  b.box('poly', w - 0.13, tankH * 0.72, d - 0.13, 0, palH + tankH * 0.36, 0, COL.ibcWater, { groundAO: false });
  // Top blue screw cap + front lower butterfly drain valve
  b.cyl('accent', 0.095, 0.095, 0.05, 12, 0, palH + tankH + 0.025, 0, COL.ibcCapBlue, { groundAO: false });
  b.cyl('accent', 0.036, 0.036, 0.10, 8, 0, palH + 0.09, d * 0.5, COL.hdpeBlack, { rx: Math.PI * 0.5, groundAO: false });
  b.box('accent', 0.09, 0.024, 0.024, 0, palH + 0.14, d * 0.5 + 0.02, COL.ibcCapBlue, { groundAO: false });

  // Galvanized tubular steel exterior grid cage
  const cageW = w + 0.01;
  const cageD = d + 0.01;
  const r = 0.012;
  // Horizontal cage bands (4 levels)
  for (let i = 0; i < 4; i++) {
    const y = palH + 0.05 + (i / 3) * (tankH - 0.07);
    b.box('metal', cageW, r * 2, r * 2, 0, y, -cageD * 0.5, COL.galvBright);
    b.box('metal', cageW, r * 2, r * 2, 0, y, cageD * 0.5, COL.galvBright);
    b.box('metal', r * 2, r * 2, cageD, -cageW * 0.5, y, 0, COL.galvBright);
    b.box('metal', r * 2, r * 2, cageD, cageW * 0.5, y, 0, COL.galvBright);
  }
  // Vertical cage bars around perimeter
  for (let i = 0; i <= 4; i++) {
    const x = -cageW * 0.5 + (i / 4) * cageW;
    b.box('metal', r * 2, tankH, r * 2, x, palH + tankH * 0.5, -cageD * 0.5, COL.galvBright);
    b.box('metal', r * 2, tankH, r * 2, x, palH + tankH * 0.5, cageD * 0.5, COL.galvBright);
  }
  for (let i = 1; i < 4; i++) {
    const z = -cageD * 0.5 + (i / 4) * cageD;
    b.box('metal', r * 2, tankH, r * 2, -cageW * 0.5, palH + tankH * 0.5, z, COL.galvBright);
    b.box('metal', r * 2, tankH, r * 2, cageW * 0.5, palH + tankH * 0.5, z, COL.galvBright);
  }
  // Top tie bars
  for (const sx of [-0.26, 0.26]) {
    b.box('metal', r * 2, r * 2, cageD, sx, palH + tankH + 0.01, 0, COL.galvMid);
  }
  return b.finalize();
}

function buildSignpost(): RealStructurePart[] {
  const b = new ArchBuilder();
  b.box('cedar', 0.075, 1.38, 0.075, 0, 0.65, 0, COL.cedarDark);
  b.box('cedar', 0.10, 0.03, 0.10, 0, 1.35, 0, COL.cedarTrim);
  // Framed plot nameplate board
  b.box('cedar', 0.44, 0.22, 0.028, 0, 1.12, 0.048, COL.paintCream, { groundAO: false });
  b.box('cedar', 0.47, 0.025, 0.036, 0, 1.24, 0.048, COL.cedarDark, { groundAO: false });
  b.box('cedar', 0.47, 0.025, 0.036, 0, 1.00, 0.048, COL.cedarDark, { groundAO: false });
  // Lower directional plank
  b.box('cedar', 0.36, 0.10, 0.024, 0.08, 0.84, 0.046, COL.cedarWarm, { rz: -0.05 });
  return b.finalize();
}

function buildScarecrow(): RealStructurePart[] {
  const b = new ArchBuilder();
  // Central cedar stake + crossbar arms
  b.cyl('cedar', 0.032, 0.038, 1.66, 8, 0, 0.79, 0, COL.cedarDark);
  b.cyl('cedar', 0.026, 0.026, 1.18, 8, 0, 1.18, 0, COL.cedarDark, { rz: Math.PI * 0.5 });
  // Denim legs & red flannel tunic
  b.cyl('accent', 0.07, 0.06, 0.52, 8, -0.09, 0.56, 0, COL.denimBlue, { rz: 0.08 });
  b.cyl('accent', 0.07, 0.06, 0.52, 8, 0.09, 0.56, 0, COL.denimBlue, { rz: -0.08 });
  b.box('accent', 0.34, 0.48, 0.22, 0, 1.04, 0, COL.flannelRed, { groundAO: false });
  // Flannel sleeves
  b.cyl('accent', 0.068, 0.058, 0.84, 8, 0, 1.18, 0, COL.flannelRed, { rz: Math.PI * 0.5, groundAO: false });
  // Straw tufts poking from sleeves & waist
  b.cyl('cedar', 0.04, 0.07, 0.16, 7, -0.49, 1.18, 0, COL.strawGold, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('cedar', 0.07, 0.04, 0.16, 7, 0.49, 1.18, 0, COL.strawGold, { rz: Math.PI * 0.5, groundAO: false });
  // Burlap head & wide-brimmed straw sun hat
  b.sphere('accent', 0.135, 10, 8, 0, 1.44, 0, COL.burlap, { sy: 1.12, groundAO: false });
  b.lathe(
    'cedar',
    [
      [0.27, 0.0],
      [0.26, 0.02],
      [0.14, 0.04],
      [0.125, 0.14],
      [0.06, 0.18],
      [0.002, 0.185],
    ],
    14,
    0,
    1.53,
    0,
    COL.strawGold,
    { groundAO: false },
  );
  return b.finalize();
}

function buildGrowTent(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.06, 0.95, 2.6);
  const d = clamp(depthM - 0.06, 0.95, 2.6);
  const h = 2.02;
  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const oxfordBlack = 0x1e2127;
  const cornerBoot = 0x13161b;
  const emeraldPiping = 0x28473b;
  const warmGlowBack = 0xf5dfb8;

  // Matte 1680D black Oxford canvas tent shell (-0.04 .. 2.02 m)
  b.box('accent', w, h + 0.04, d, 0, (h - 0.04) * 0.5, 0, oxfordBlack);

  // Signature emerald-green vertical & roof-edge seam piping + reinforced lower corner boots
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.cyl('accent', 0.014, 0.014, h + 0.02, 6, sx * halfW, h * 0.5, sz * halfD, emeraldPiping, { groundAO: false });
      b.box('accent', 0.14, 0.16, 0.14, sx * (halfW - 0.05), 0.08, sz * (halfD - 0.05), cornerBoot);
    }
  }
  b.box('accent', w + 0.015, 0.02, 0.02, 0, h, halfD, emeraldPiping, { groundAO: false });
  b.box('accent', w + 0.015, 0.02, 0.02, 0, h, -halfD, emeraldPiping, { groundAO: false });
  b.box('accent', 0.02, 0.02, d + 0.015, halfW, h, 0, emeraldPiping, { groundAO: false });
  b.box('accent', 0.02, 0.02, d + 0.015, -halfW, h, 0, emeraldPiping, { groundAO: false });

  // Front (+Z) D-shaped heavy zipper doorway tracks, light-seal Velcro flap & pulls
  const dw = w * 0.72;
  const dh = h * 0.82;
  b.box('metal', dw + 0.02, 0.018, 0.016, 0, dh + 0.12, halfD + 0.008, COL.galvBright, { groundAO: false });
  b.box('metal', dw + 0.02, 0.018, 0.016, 0, 0.12, halfD + 0.008, COL.galvBright, { groundAO: false });
  b.box('metal', 0.018, dh, 0.016, -dw * 0.5, dh * 0.5 + 0.12, halfD + 0.008, COL.galvBright, { groundAO: false });
  b.box('metal', 0.018, dh, 0.016, dw * 0.5, dh * 0.5 + 0.12, halfD + 0.008, COL.galvBright, { groundAO: false });
  b.box('accent', 0.036, dh, 0.012, -dw * 0.5 - 0.022, dh * 0.5 + 0.12, halfD + 0.007, cornerBoot, { groundAO: false });
  b.box('accent', 0.036, dh, 0.012, dw * 0.5 + 0.022, dh * 0.5 + 0.12, halfD + 0.007, cornerBoot, { groundAO: false });
  // Dual metallic zipper pull tabs at mid-door height
  b.box('metal', 0.024, 0.05, 0.024, dw * 0.5, 1.05, halfD + 0.018, COL.brass, { groundAO: false });
  b.box('metal', 0.024, 0.05, 0.024, -dw * 0.5, 1.05, halfD + 0.018, COL.brass, { groundAO: false });

  // Clear vinyl observation window with warm lit interior backing + rolled Velcro cover flap
  const winW = Math.min(0.42, dw * 0.54);
  const winH = 0.36;
  const winY = 1.24;
  b.box('accent', winW + 0.05, winH + 0.05, 0.016, 0, winY, halfD + 0.006, cornerBoot, { groundAO: false });
  b.box('accent', winW - 0.02, winH - 0.02, 0.012, 0, winY, halfD + 0.012, warmGlowBack, { groundAO: false });
  b.box('glass', winW, winH, 0.014, 0, winY, halfD + 0.018, COL.glassClear, { groundAO: false });
  b.cyl('accent', 0.024, 0.024, winW + 0.04, 10, 0, winY + winH * 0.5 + 0.032, halfD + 0.024, cornerBoot, { rz: Math.PI * 0.5, groundAO: false });

  // Exterior Controller 69 digital climate monitor mounted on right front stile (+Z)
  const ctrlX = Math.min(halfW - 0.11, dw * 0.5 + 0.09);
  b.box('metal', 0.14, 0.095, 0.026, ctrlX, 1.38, halfD + 0.018, COL.mullionCharcoal, { groundAO: false });
  b.box('glass', 0.11, 0.06, 0.012, ctrlX, 1.39, halfD + 0.032, 0x38d8c8, { groundAO: false });

  // Lower passive bug-mesh intake vents with propped flaps on -X and +X walls
  for (const sx of [-1, 1]) {
    b.box('accent', 0.018, 0.16, Math.min(0.38, d * 0.32), sx * (halfW + 0.006), 0.24, 0, cornerBoot);
    b.box('metal', 0.012, 0.12, Math.min(0.32, d * 0.26), sx * (halfW + 0.014), 0.24, 0, COL.mullionCharcoal);
  }

  // Roof 6" drawstring duct sleeve + corrugated silver aluminum flex exhaust duct routed to flanged damper cap
  const ductX = halfW * 0.32;
  const ductZ = -halfD * 0.28;
  b.cyl('accent', 0.088, 0.088, 0.06, 12, ductX, h + 0.03, ductZ, cornerBoot, { groundAO: false });
  b.cyl('metal', 0.082, 0.082, 0.025, 14, ductX, h + 0.062, ductZ, COL.mullionCharcoal, { groundAO: false });
  b.tube(
    'metal',
    [
      new THREE.Vector3(ductX, h + 0.06, ductZ),
      new THREE.Vector3(ductX, h + 0.22, ductZ - 0.04),
      new THREE.Vector3(ductX + 0.12, h + 0.26, -halfD + 0.08),
      new THREE.Vector3(ductX + 0.18, h + 0.24, -halfD - 0.02),
    ],
    0.072,
    12,
    10,
    COL.galvMid,
  );
  // Flanged back-draft damper collar + mounting bracket grounding the duct run cleanly to the tent rear rail
  b.box('metal', 0.22, 0.22, 0.024, ductX + 0.18, h + 0.24, -halfD - 0.032, COL.mullionCharcoal, { groundAO: false });
  b.cyl('metal', 0.076, 0.076, 0.045, 12, ductX + 0.18, h + 0.24, -halfD - 0.015, COL.galvMid, { rx: Math.PI * 0.5, groundAO: false });
  b.box('metal', 0.024, 0.24, 0.024, ductX + 0.18, h + 0.12, -halfD, COL.mullionCharcoal, { groundAO: false });
  // Side 6" duct port sleeve on east wall (+X)
  b.cyl('accent', 0.082, 0.082, 0.06, 12, halfW + 0.025, h - 0.28, -halfD * 0.22, cornerBoot, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('metal', 0.072, 0.072, 0.07, 12, halfW + 0.035, h - 0.28, -halfD * 0.22, COL.galvMid, { rz: Math.PI * 0.5, groundAO: false });
  return b.finalize();
}

function buildContainerFarm(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.06, 2.4, 14.0);
  const d = clamp(depthM - 0.06, 2.0, 4.0);
  const h = 2.65;
  const hullColor = 0x3b6778;
  const ribColor = 0x4b7c8f;
  const trimColor = 0x26343d;

  // Concrete pier skids + corrugated marine-steel container body (-0.04 .. 2.65 m)
  for (const sx of [-w * 0.44, 0, w * 0.44]) {
    b.box('stone', 0.36, 0.12, d + 0.08, sx, 0.02, 0, COL.galvMid);
  }
  b.box('metal', w, h - 0.08, d, 0, 0.08 + (h - 0.08) * 0.5, 0, hullColor);
  // Corner ISO structural posts & top/bottom longitudinal rail beams
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('metal', 0.15, h, 0.15, sx * (w * 0.5 - 0.04), h * 0.5 + 0.04, sz * (d * 0.5 - 0.04), trimColor);
    }
  }
  for (const sz of [-1, 1]) {
    b.box('metal', w + 0.02, 0.12, 0.12, 0, h + 0.02, sz * (d * 0.5 - 0.03), trimColor);
    b.box('metal', w + 0.02, 0.12, 0.12, 0, 0.12, sz * (d * 0.5 - 0.03), trimColor);
  }
  // Corrugated steel side ribs along the long axis
  const longX = w >= d;
  const span = longX ? w : d;
  const ribCount = Math.max(4, Math.min(28, Math.floor(span / 0.42)));
  for (let i = 1; i < ribCount; i++) {
    const t = -0.46 + (i / ribCount) * 0.92;
    if (longX) {
      b.box('metal', 0.12, h - 0.36, d + 0.045, t * w, h * 0.5 + 0.04, 0, ribColor);
    } else {
      b.box('metal', w + 0.045, h - 0.36, 0.12, 0, h * 0.5 + 0.04, t * d, ribColor);
    }
  }
  // Roof corrugation sheet + double end cargo doors with galvanized locking bars
  b.box('roof', w - 0.14, 0.05, d - 0.14, 0, h + 0.06, 0, COL.galvMid);
  if (longX) {
    b.box('metal', 0.04, h - 0.28, d - 0.26, -w * 0.5 - 0.015, h * 0.5 + 0.04, 0, trimColor);
    for (const dz of [-d * 0.22, -d * 0.06, d * 0.06, d * 0.22]) {
      b.cyl('metal', 0.022, 0.022, h - 0.34, 6, -w * 0.5 - 0.055, h * 0.5 + 0.04, dz, COL.galvBright);
    }
    // Nose-mounted HVAC chiller louver unit on opposite end (+X)
    b.box('metal', 0.34, 1.35, d * 0.68, w * 0.5 + 0.16, h * 0.58, 0, COL.galvMid);
    b.box('metal', 0.06, 0.95, d * 0.54, w * 0.5 + 0.34, h * 0.58, 0, trimColor);
  } else {
    b.box('metal', w - 0.26, h - 0.28, 0.04, 0, h * 0.5 + 0.04, d * 0.5 + 0.015, trimColor);
    for (const dx of [-w * 0.22, -w * 0.06, w * 0.06, w * 0.22]) {
      b.cyl('metal', 0.022, 0.022, h - 0.34, 6, dx, h * 0.5 + 0.04, d * 0.5 + 0.055, COL.galvBright);
    }
    b.box('metal', w * 0.68, 1.35, 0.34, 0, h * 0.58, -d * 0.5 - 0.16, COL.galvMid);
    b.box('metal', w * 0.54, 0.95, 0.06, 0, h * 0.58, -d * 0.5 - 0.34, trimColor);
  }
  return b.finalize();
}

function buildGarageBuilding(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.1, 3.0, 12.0);
  const d = clamp(depthM - 0.1, 3.0, 10.0);
  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const baseH = 0.22;
  const eaveH = 2.65;
  const ridgeH = eaveH + clamp(Math.min(w, d) * 0.16, 0.55, 1.15);
  const roofPitch = Math.atan2(ridgeH - eaveH, halfD);
  const slopeLen = Math.hypot(halfD + 0.24, ridgeH - eaveH);

  // Concrete stem-wall footing (-0.04 .. 0.22 m)
  b.box('stone', w + 0.08, baseH + 0.04, d + 0.08, 0, (baseH - 0.04) * 0.5, 0, COL.stoneBase);
  // Stucco/painted siding walls
  b.box('accent', w, eaveH - baseH, d, 0, (eaveH + baseH) * 0.5, 0, COL.paintCream);
  // Corner trim pilasters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('cedar', 0.12, eaveH - baseH + 0.04, 0.12, sx * (halfW - 0.02), (eaveH + baseH) * 0.5, sz * (halfD - 0.02), COL.mullionCharcoal);
    }
  }
  // Gable end triangles (-X and +X)
  const gablePts: Array<[number, number]> = [
    [-halfD, eaveH],
    [halfD, eaveH],
    [0, ridgeH],
  ];
  for (const sx of [-1, 1]) {
    const shape = new THREE.Shape();
    shape.moveTo(gablePts[0]![0], gablePts[0]![1]);
    shape.lineTo(gablePts[1]![0], gablePts[1]![1]);
    shape.lineTo(gablePts[2]![0], gablePts[2]![1]);
    shape.closePath();
    const raw = new THREE.ExtrudeGeometry(shape, { depth: 0.08, bevelEnabled: false, curveSegments: 1 });
    raw.rotateY(-Math.PI * 0.5);
    raw.translate(sx * (halfW - 0.04) + 0.04, 0, 0);
    const out = normalizeAndColor(raw, COL.paintCream, { boxUVScale: 0.9, groundAO: false });
    raw.dispose();
    b.raw('accent', out);
  }
  // Dual-pitch standing-seam metal roof + ridge cap
  for (const sz of [-1, 1]) {
    const cz = sz * (halfD + 0.12) * 0.5;
    const cy = (eaveH + ridgeH) * 0.5 + 0.03;
    b.box('roof', w + 0.36, 0.07, slopeLen, 0, cy, cz, COL.roofGalv, { rx: sz * roofPitch, groundAO: false });
  }
  b.box('roof', w + 0.38, 0.08, 0.18, 0, ridgeH + 0.06, 0, COL.roofZinc, { groundAO: false });
  // South sectional roll-up garage door (+Z) with horizontal panel lines
  const doorW = clamp(w * 0.56, 2.2, 4.8);
  const doorH = 2.15;
  b.box('metal', doorW + 0.14, doorH + 0.08, 0.06, -w * 0.12, doorH * 0.5 + 0.02, halfD + 0.015, COL.mullionCharcoal);
  b.box('accent', doorW, doorH, 0.04, -w * 0.12, doorH * 0.5 + 0.02, halfD + 0.032, COL.paintWhite, { groundAO: false });
  for (let row = 1; row <= 4; row++) {
    b.box('metal', doorW - 0.04, 0.022, 0.02, -w * 0.12, (row / 5) * doorH, halfD + 0.055, COL.galvMid, { groundAO: false });
  }
  // Side personnel entry door + wall exhaust louver
  if (w >= 4.2) {
    const sideX = halfW - 0.72;
    b.box('cedar', 0.86, 2.02, 0.05, sideX, 1.03, halfD + 0.02, COL.cedarDark);
    b.box('metal', 0.05, 0.14, 0.04, sideX - 0.32, 0.98, halfD + 0.055, COL.brass, { groundAO: false });
  }
  b.box('metal', 0.38, 0.38, 0.08, halfW + 0.02, eaveH - 0.55, 0, COL.galvBright, { groundAO: false });
  return b.finalize();
}

function buildMushroomChamber(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.08, 1.8, 10.0);
  const d = clamp(depthM - 0.08, 1.8, 10.0);
  const h = 2.75;
  const halfW = w * 0.5;
  const halfD = d * 0.5;

  // Stainless hygiene perimeter base curb (-0.04 .. 0.10 m)
  b.box('metal', w + 0.06, 0.14, d + 0.06, 0, 0.03, 0, COL.galvMid);
  // Insulated white FRP sandwich-panel cleanroom shell
  b.box('accent', w, h - 0.1, d, 0, 0.1 + (h - 0.1) * 0.5, 0, COL.paintWhite);
  // Aluminum perimeter cornice & vertical cleanroom seam trims
  b.box('metal', w + 0.08, 0.1, d + 0.08, 0, h + 0.02, 0, COL.galvBright, { groundAO: false });
  b.box('roof', w - 0.06, 0.05, d - 0.06, 0, h + 0.08, 0, COL.roofGalv, { groundAO: false });
  const seamCols = Math.max(2, Math.min(8, Math.round(w / 1.2)));
  for (let i = 1; i < seamCols; i++) {
    const x = -halfW + (i / seamCols) * w;
    b.box('metal', 0.025, h - 0.12, 0.02, x, h * 0.5, halfD + 0.008, COL.galvMid, { groundAO: false });
    b.box('metal', 0.025, h - 0.12, 0.02, x, h * 0.5, -halfD - 0.008, COL.galvMid, { groundAO: false });
  }
  // Insulated walk-in cooler door on +Z with viewport & stainless latch
  const dw = Math.min(0.95, w * 0.48);
  const dh = 2.05;
  b.box('metal', dw + 0.1, dh + 0.08, 0.06, 0, dh * 0.5 + 0.08, halfD + 0.015, COL.galvBright);
  b.box('accent', dw, dh, 0.045, 0, dh * 0.5 + 0.08, halfD + 0.035, COL.paintIvory, { groundAO: false });
  b.box('glass', dw * 0.42, 0.42, 0.03, 0, dh * 0.72 + 0.08, halfD + 0.055, COL.glassClear, { groundAO: false });
  b.box('metal', 0.05, 0.24, 0.06, dw * 0.36, 1.08, halfD + 0.07, COL.ironDark, { groundAO: false });
  // Roof HEPA filter intake housing & round exhaust collar
  b.box('metal', Math.min(0.8, w * 0.32), 0.32, Math.min(0.7, d * 0.32), -w * 0.2, h + 0.24, -d * 0.15, COL.galvMid, { groundAO: false });
  b.cyl('metal', 0.11, 0.11, 0.36, 12, w * 0.24, h + 0.26, 0, COL.galvBright, { groundAO: false });
  return b.finalize();
}

function buildShadeHouse(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.1, 2.0, 12.0);
  const d = clamp(depthM - 0.1, 2.0, 12.0);
  const h = 2.65;
  const halfW = w * 0.5;
  const halfD = d * 0.5;

  // Perimeter cedar structural posts (-0.04 .. h), skipping center south entry doorway
  const cols = Math.max(2, Math.min(5, Math.round(w / 2.2) + 1));
  const rows = Math.max(2, Math.min(5, Math.round(d / 2.2) + 1));
  for (let ix = 0; ix < cols; ix++) {
    const x = -halfW + (ix / (cols - 1)) * w;
    for (const sz of [-1, 1]) {
      if (sz === 1 && Math.abs(x) < 0.72) continue;
      b.box('cedar', 0.1, h + 0.04, 0.1, x, (h - 0.04) * 0.5, sz * halfD, COL.cedarDark);
    }
  }
  // Framed south doorway jambs flanking central nursery entry
  for (const dx of [-0.62, 0.62]) {
    if (Math.abs(dx) < halfW - 0.18) {
      b.box('cedar', 0.085, h + 0.04, 0.085, dx, (h - 0.04) * 0.5, halfD, COL.cedarMid);
    }
  }
  for (let iz = 1; iz < rows - 1; iz++) {
    const z = -halfD + (iz / (rows - 1)) * d;
    for (const sx of [-1, 1]) {
      b.box('cedar', 0.1, h + 0.04, 0.1, sx * halfW, (h - 0.04) * 0.5, z, COL.cedarDark);
    }
  }
  // Top perimeter beams
  for (const sz of [-1, 1]) {
    b.box('cedar', w + 0.12, 0.11, 0.09, 0, h - 0.04, sz * halfD, COL.cedarWarm, { groundAO: false });
  }
  for (const sx of [-1, 1]) {
    b.box('cedar', 0.09, 0.11, d + 0.12, sx * halfW, h - 0.04, 0, COL.cedarWarm, { groundAO: false });
  }
  // Spaced 50% dark-green knitted shade-cloth roof slats
  const slatCount = Math.max(6, Math.min(18, Math.round(d / 0.34)));
  const slatD = (d / slatCount) * 0.58;
  for (let i = 0; i < slatCount; i++) {
    const z = -halfD + ((i + 0.5) / slatCount) * d;
    b.box('accent', w + 0.18, 0.025, slatD, 0, h + 0.04, z, COL.barrelForest, { groundAO: false });
  }
  // Partial breathable windbreak side screen bands along upper perimeter (north, east, west)
  b.box('poly', w - 0.1, h * 0.65, 0.02, 0, h * 0.55, -halfD, COL.barrelForest, { groundAO: false });
  for (const sx of [-1, 1]) {
    b.box('poly', 0.02, h * 0.65, d - 0.1, sx * halfW, h * 0.55, 0, COL.barrelForest, { groundAO: false });
  }
  return b.finalize();
}

function buildHouseplantCabinet(widthM: number, depthM: number): RealStructurePart[] {
  const b = new ArchBuilder();
  const w = clamp(widthM - 0.06, 0.85, 3.0);
  const d = clamp(depthM - 0.06, 0.5, 1.8);
  const h = 1.95;
  const halfW = w * 0.5;
  const halfD = d * 0.5;
  const plinthH = 0.24;

  // Oak base plinth cabinet (-0.04 .. 0.24 m)
  b.box('cedar', w, plinthH + 0.04, d, 0, (plinthH - 0.04) * 0.5, 0, COL.cedarWarm);
  // Matte-black steel vitrine corner mullions & top crown rail
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.box('metal', 0.038, h - plinthH, 0.038, sx * (halfW - 0.019), plinthH + (h - plinthH) * 0.5, sz * (halfD - 0.019), COL.ironDark);
    }
  }
  b.box('metal', w + 0.02, 0.055, d + 0.02, 0, h + 0.01, 0, COL.ironDark, { groundAO: false });
  b.box('metal', w - 0.06, 0.024, 0.05, 0, h - 0.035, 0, COL.brass, { groundAO: false });
  // 3 interior botanical display shelves
  for (const frac of [0.35, 0.60, 0.82]) {
    const sy = plinthH + (h - plinthH) * frac;
    b.box('cedar', w - 0.08, 0.022, d - 0.08, 0, sy, 0, COL.cedarMid, { groundAO: false });
  }
  // Clear glass front, side, and back display panes + center door stile
  b.box('glass', w - 0.07, h - plinthH - 0.06, 0.016, 0, plinthH + (h - plinthH) * 0.5, halfD - 0.01, COL.glassClear, { groundAO: false });
  b.box('glass', w - 0.07, h - plinthH - 0.06, 0.016, 0, plinthH + (h - plinthH) * 0.5, -halfD + 0.01, COL.glassClear, { groundAO: false });
  for (const sx of [-1, 1]) {
    b.box('glass', 0.016, h - plinthH - 0.06, d - 0.07, sx * (halfW - 0.01), plinthH + (h - plinthH) * 0.5, 0, COL.glassClear, { groundAO: false });
  }
  b.box('metal', 0.024, h - plinthH - 0.04, 0.024, 0, plinthH + (h - plinthH) * 0.5, halfD, COL.ironDark, { groundAO: false });
  return b.finalize();
}

// ---------------------------------------------------------------------------
// Linear Connected Kits (Trellis, Split-Rail Fence, Picket Fence, Irrigation)
// ---------------------------------------------------------------------------

function buildTrellisKit(cellM: number): LinearStructureKit {
  const span = new ArchBuilder();
  const h = 1.65;
  const half = cellM * 0.5;
  // Top & lower cedar tie rails spanning cleanly cell-to-cell
  span.box('cedar', cellM + 0.01, 0.044, 0.044, 0, h - 0.04, 0, COL.cedarWarm, { rotateUV: true });
  span.box('cedar', cellM + 0.01, 0.036, 0.036, 0, 0.22, 0, COL.cedarDark, { rotateUV: true });
  // Fine horizontal & criss-cross galvanized wire / twine grid
  for (const wy of [0.56, 0.90, 1.24]) {
    span.cyl('metal', 0.005, 0.005, cellM + 0.01, 4, 0, wy, 0, COL.wireSilver, { rz: Math.PI * 0.5 });
  }
  span.beam('metal', [-half, 0.24, 0], [half, h - 0.06, 0], 0.008, 0.008, COL.wireSilver);
  span.beam('metal', [half, 0.24, 0], [-half, h - 0.06, 0], 0.008, 0.008, COL.wireSilver);

  const post = new ArchBuilder();
  post.box('cedar', 0.056, h + 0.08, 0.056, 0, (h - 0.04) * 0.5, 0, COL.cedarDark);
  post.box('cedar', 0.072, 0.024, 0.072, 0, h + 0.03, 0, COL.cedarTrim);

  return {
    spanParts: span.finalize(),
    postParts: post.finalize(),
    postStride: 4, // 1.0 m post spacing at cellM = 0.25
    castShadow: true,
  };
}

function buildFenceKit(cellM: number): LinearStructureKit {
  const span = new ArchBuilder();
  // Clean split-rail cedar 2-rail farm fence
  span.box('cedar', cellM + 0.015, 0.085, 0.045, 0, 0.90, 0, COL.cedarWarm, { rotateUV: true });
  span.box('cedar', cellM + 0.015, 0.085, 0.045, 0, 0.46, 0, COL.cedarMid, { rotateUV: true });

  const post = new ArchBuilder();
  post.box('cedar', 0.095, 1.16, 0.095, 0, 0.54, 0, COL.cedarDark);
  post.box('cedar', 0.11, 0.028, 0.11, 0, 1.13, 0, COL.cedarTrim);

  return {
    spanParts: span.finalize(),
    postParts: post.finalize(),
    postStride: 6, // 1.5 m post spacing
    castShadow: true,
  };
}

function buildPicketFenceKit(cellM: number): LinearStructureKit {
  const span = new ArchBuilder();
  // Painted cream cedar stringers + 2 pointed-top vertical pickets per 25 cm span
  span.box('cedar', cellM + 0.012, 0.055, 0.035, 0, 0.78, -0.014, COL.paintCream, { rotateUV: true });
  span.box('cedar', cellM + 0.012, 0.055, 0.035, 0, 0.28, -0.014, COL.paintCream, { rotateUV: true });
  const pickets = Math.max(2, Math.round(cellM / 0.125));
  for (let i = 0; i < pickets; i++) {
    const px = -cellM * 0.5 + ((i + 0.5) / pickets) * cellM;
    span.box('cedar', 0.068, 0.86, 0.018, px, 0.51, 0.012, COL.paintWhite);
    // Crisp diamond picket finial point
    span.box('cedar', 0.048, 0.048, 0.018, px, 0.94, 0.012, COL.paintWhite, { rz: Math.PI * 0.25 });
  }

  const post = new ArchBuilder();
  post.box('cedar', 0.092, 1.10, 0.092, 0, 0.51, 0, COL.paintCream);
  post.box('cedar', 0.115, 0.03, 0.115, 0, 1.07, 0, COL.paintWhite);
  post.box('cedar', 0.075, 0.04, 0.075, 0, 1.10, 0, COL.paintWhite);

  return {
    spanParts: span.finalize(),
    postParts: post.finalize(),
    postStride: 6,
    castShadow: true,
  };
}

function buildIrrigationKit(cellM: number): LinearStructureKit {
  const span = new ArchBuilder();
  // Sleek dark matte 16 mm HDPE drip tubing hugging ground grade
  span.cyl('accent', 0.011, 0.011, cellM + 0.012, 6, 0, 0.016, 0, COL.hdpeBlack, { rz: Math.PI * 0.5, groundAO: false });
  // Small inline drip emitter collar
  span.cyl('accent', 0.016, 0.016, 0.028, 6, 0, 0.016, 0, COL.mullionCharcoal, { rz: Math.PI * 0.5, groundAO: false });

  return {
    spanParts: span.finalize(false),
    postParts: [],
    postStride: 0,
    castShadow: false,
  };
}

// ---------------------------------------------------------------------------
// Module-Scope Template Caches (Instant Rebuilds on Plan Edits!)
// ---------------------------------------------------------------------------

const partCache = new Map<string, RealStructurePart[]>();
const linearKitCache = new Map<string, LinearStructureKit>();

/** Fetch cached linear kit for `trellis | fence | picket-fence | irrigation-line`. */
export function getLinearStructureKit(slug: string, cellM: number): LinearStructureKit | null {
  const key = `${slug}|${Math.round(cellM * 1000)}`;
  const hit = linearKitCache.get(key);
  if (hit) return hit;

  let kit: LinearStructureKit | null = null;
  if (slug === 'trellis') kit = buildTrellisKit(cellM);
  else if (slug === 'fence') kit = buildFenceKit(cellM);
  else if (slug === 'picket-fence') kit = buildPicketFenceKit(cellM);
  else if (slug === 'irrigation-line') kit = buildIrrigationKit(cellM);

  if (kit) linearKitCache.set(key, kit);
  return kit;
}

/**
 * Fetch cached photoreal parts for any non-linear outdoor structure slug,
 * authored parametrically to match the painted footprint `(widthM, depthM)`
 * with authentic real-world architectural proportions.
 */
export function getRealStructureParts(
  slug: string,
  widthM: number,
  depthM: number,
  opts: { gateAxisZ?: boolean } = {},
): RealStructurePart[] | null {
  // Quantize parametric dimensions to nearest 5 cm for high cache hit rate
  const qw = Math.round(widthM * 20) * 5;
  const qd = Math.round(depthM * 20) * 5;

  let cacheKey: string;
  switch (slug) {
    case 'greenhouse':
    case 'polytunnel':
    case 'shed':
    case 'chicken-coop':
    case 'compost-bin':
    case 'barn':
    case 'cold-frame':
    case 'hay-bale':
    case 'grow-tent':
    case 'container-farm':
    case 'garage-building':
    case 'mushroom-chamber':
    case 'shade-house':
    case 'houseplant-cabinet':
      cacheKey = `${slug}|${qw}x${qd}`;
      break;
    case 'gate':
      cacheKey = `gate|${qw}x${qd}|${opts.gateAxisZ ? 'z' : 'x'}`;
      break;
    case 'fruit-tree':
    case 'rain-barrel':
    case 'beehive':
    case 'crate-stack':
    case 'water-tap':
    case 'ibc-tote':
    case 'signpost':
    case 'scarecrow':
      cacheKey = slug;
      break;
    default:
      return null;
  }

  const hit = partCache.get(cacheKey);
  if (hit) return hit;

  let parts: RealStructurePart[] | null = null;
  switch (slug) {
    case 'greenhouse':
      parts = buildGreenhouse(widthM, depthM);
      break;
    case 'polytunnel':
      parts = buildPolytunnel(widthM, depthM);
      break;
    case 'shed':
      parts = buildShed(widthM, depthM);
      break;
    case 'chicken-coop':
      parts = buildChickenCoop(widthM, depthM);
      break;
    case 'fruit-tree':
      parts = buildOrchardFruitTree();
      break;
    case 'compost-bin':
      parts = buildCompostBin(widthM, depthM);
      break;
    case 'rain-barrel':
      parts = buildRainBarrel();
      break;
    case 'beehive':
      parts = buildBeehive();
      break;
    case 'barn':
      parts = buildBarn(widthM, depthM);
      break;
    case 'cold-frame':
      parts = buildColdFrame(widthM, depthM);
      break;
    case 'gate':
      parts = buildGate(widthM, depthM, Boolean(opts.gateAxisZ));
      break;
    case 'hay-bale':
      parts = buildHayBale(widthM, depthM);
      break;
    case 'crate-stack':
      parts = buildCrateStack();
      break;
    case 'water-tap':
      parts = buildWaterTap();
      break;
    case 'ibc-tote':
      parts = buildIbcTote();
      break;
    case 'signpost':
      parts = buildSignpost();
      break;
    case 'scarecrow':
      parts = buildScarecrow();
      break;
    case 'grow-tent':
      parts = buildGrowTent(widthM, depthM);
      break;
    case 'container-farm':
      parts = buildContainerFarm(widthM, depthM);
      break;
    case 'garage-building':
      parts = buildGarageBuilding(widthM, depthM);
      break;
    case 'mushroom-chamber':
      parts = buildMushroomChamber(widthM, depthM);
      break;
    case 'shade-house':
      parts = buildShadeHouse(widthM, depthM);
      break;
    case 'houseplant-cabinet':
      parts = buildHouseplantCabinet(widthM, depthM);
      break;
    default:
      return null;
  }

  if (parts) partCache.set(cacheKey, parts);
  return parts;
}
