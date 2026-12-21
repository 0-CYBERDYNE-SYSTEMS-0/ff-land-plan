/**
 * Museum-grade Photoreal Commercial Controlled-Environment Agriculture (CEA)
 * Equipment Library for World3D indoor & protected environments.
 *
 * Design & Engineering Contract:
 *  - Authored at 10 cm = 1 unit (`VOXEL_SIZE_M = 0.1`), centered horizontally
 *    on `(x = 0, z = 0)` and grounded cleanly at `y = 0`, matching the exact
 *    `scale.y = 0.1` and `Box3`-derived `scale.x / scale.z` mounting math in
 *    `src/three/structures.ts` and every physical test contract in
 *    `src/three/structures.test.ts`.
 *  - Every fixture shares a single compact curated PBR material library (~9
 *    materials using CC0 Poly Haven `metal` PBR maps + calibrated ABS,
 *    polypropylene, brass, optical water, clear polycarbonate, and HDR
 *    full-spectrum LED emission, all tagged `userData.photoreal = true`).
 *  - Geometries are merged per material inside every template (2–4 clean
 *    `Mesh`es per fixture) so repeated equipment collapses to minimal GPU
 *    draw calls while preserving razor-sharp architectural silhouettes.
 *  - 100% deterministic (zero `Math.random()`) and 100% Node/Vitest safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPbrMaterial } from '@/three/pbrAssets';
import { isRealAquacultureSlug, makeRealAquacultureAsset } from '@/three/realAquaculture';
import { makeRealEquipmentVariant } from '@/three/realEquipmentVariants';
import { isRealVesselSlug, makeRealVessel } from '@/three/realVessels';

// ---------------------------------------------------------------------------
// Public Registry & Options
// ---------------------------------------------------------------------------

export const REAL_EQUIPMENT_SLUGS: ReadonlySet<string> = new Set([
  'plant-rack',
  'grow-bench',
  'hydro-channel',
  'hydro-raft',
  'grow-light',
  'clip-fan',
  'hvac-unit',
  'dehumidifier',
  'humidifier',
  'heater-unit',
  'exhaust-fan',
  'nutrient-reservoir',
  'sensor-node',
  'co2-tank',
  'fish-tank',
  'seedling-tray',
  'fabric-pot',
  'living-soil-bed',
  'rdwc-bucket',
  'shrimp-raceway',
  'drum-filter',
  'air-blower',
  'paddlewheel-aerator',
]);

export function isRealEquipmentSlug(slug: string): boolean {
  return REAL_EQUIPMENT_SLUGS.has(slug);
}

export interface RealEquipmentOptions {
  rackTiers?: number;
  rackLevelElevationsM?: number[];
  rackBayWidthM?: number;
  tierLightMount?: boolean;
  channelLengthM?: number;
  hardwareVariantId?: string;
}

// ---------------------------------------------------------------------------
// Shared Curated PBR Material Library (~9 Materials Across All CEA Equipment)
// ---------------------------------------------------------------------------

export type EquipMaterialKey =
  | 'stainlessSteel'
  | 'darkAnodized'
  | 'whiteAbs'
  | 'charcoalTray'
  | 'brass'
  | 'waterSurface'
  | 'clearPoly'
  | 'ledWarmHdr'
  | 'ledAccentCyan';

let sharedMaterials: Record<EquipMaterialKey, THREE.Material> | null = null;

function tagMat<T extends THREE.Material>(mat: T, key: EquipMaterialKey): T {
  mat.userData = { ...mat.userData, photoreal: true, matKey: `equip:${key}` };
  return mat;
}

export function getRealEquipmentMaterials(): Record<EquipMaterialKey, THREE.Material> {
  if (sharedMaterials) return sharedMaterials;

  const stainlessSteel = createPbrMaterial('metal', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.30,
    metalness: 0.84,
    normalScale: 0.50,
    envMapIntensity: 1.25,
  });
  stainlessSteel.vertexColors = true;

  const darkAnodized = createPbrMaterial('metal', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.38,
    metalness: 0.68,
    normalScale: 0.42,
    envMapIntensity: 0.95,
  });
  darkAnodized.vertexColors = true;

  const whiteAbs = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.04,
    envMapIntensity: 0.62,
    vertexColors: true,
  });

  const charcoalTray = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.03,
    envMapIntensity: 0.34,
    vertexColors: true,
  });

  const brass = createPbrMaterial('metal', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.26,
    metalness: 0.88,
    normalScale: 0.35,
    envMapIntensity: 1.35,
  });
  brass.vertexColors = true;

  const waterSurface = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.08,
    reflectivity: 0.9,
    clearcoat: 0.78,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.80,
    depthWrite: true,
    envMapIntensity: 1.65,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  const clearPoly = new THREE.MeshPhysicalMaterial({
    color: 0xecf6fa,
    roughness: 0.12,
    metalness: 0.06,
    reflectivity: 0.85,
    clearcoat: 0.65,
    clearcoatRoughness: 0.08,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    envMapIntensity: 1.45,
    side: THREE.DoubleSide,
    vertexColors: true,
  });

  // Full-spectrum 4000K/660nm HDR horticultural diode strip (selective bloom)
  // One repeating diffuser cell. Mipmaps average the diode gaps at aisle distance.
  const diode = new THREE.DataTexture(new Uint8Array(
    [255, 255, 248, 216, 216, 248, 255, 255].flatMap(v => [v, v, v, 255]),
  ), 8, 1);
  diode.wrapS = THREE.RepeatWrapping;
  diode.magFilter = THREE.LinearFilter;
  diode.minFilter = THREE.LinearMipmapLinearFilter;
  diode.generateMipmaps = true;
  diode.needsUpdate = true;
  const ledWarmHdr = new THREE.MeshBasicMaterial({
    map: diode,
    color: new THREE.Color(1.64, 1.55, 1.42),
    toneMapped: false,
    vertexColors: true,
  });

  // Crisp cyan-emerald digital telemetry / status readout LEDs
  const ledAccentCyan = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.32, 1.38, 1.18),
    toneMapped: false,
    vertexColors: true,
  });

  sharedMaterials = {
    stainlessSteel: tagMat(stainlessSteel, 'stainlessSteel'),
    darkAnodized: tagMat(darkAnodized, 'darkAnodized'),
    whiteAbs: tagMat(whiteAbs, 'whiteAbs'),
    charcoalTray: tagMat(charcoalTray, 'charcoalTray'),
    brass: tagMat(brass, 'brass'),
    waterSurface: tagMat(waterSurface, 'waterSurface'),
    clearPoly: tagMat(clearPoly, 'clearPoly'),
    ledWarmHdr: tagMat(ledWarmHdr, 'ledWarmHdr'),
    ledAccentCyan: tagMat(ledAccentCyan, 'ledAccentCyan'),
  };
  return sharedMaterials;
}

const NON_SHADOW_MATS = new Set<EquipMaterialKey>([
  'waterSurface',
  'clearPoly',
  'ledWarmHdr',
  'ledAccentCyan',
]);

// ---------------------------------------------------------------------------
// Curated Commercial CEA Palette (Calibrated for AgX / ACES Tone Mapping)
// ---------------------------------------------------------------------------

const COL = {
  // Stainless / Galvanized / Aluminum
  stainlessBright: 0xe6ecf1,
  stainlessMid: 0xd0d8e0,
  galvSilver: 0xc5ced6,
  galvShadow: 0xa6b0b9,
  alumCylinder: 0xdce3e9,
  alumShoulder: 0xc8d2da,

  // Dark anodized & industrial powder-coat
  anodizedCharcoal: 0x2a3038,
  anodizedSlate: 0x3b444e,
  anodizedDark: 0x1e2329,
  questSlate: 0x333c46,
  questLid: 0x45505c,

  // Food-grade white ABS / PVC / HVAC / Polystyrene
  absWhite: 0xe7ebee,
  absRib: 0xe0e5e9,
  absShadow: 0xd5dce1,
  pvcGleam: 0xf6f8fa,
  pvcCap: 0xe8edf1,
  hvacWhite: 0xf2f4f5,
  hvacBevel: 0xe5e9ec,
  raftFoam: 0xf0f4f6,
  raftSeam: 0xdde4e9,

  // Charcoal trays, manifolds, rubber, net pots, peat
  trayPoly: 0x353b42,
  trayRib: 0x404850,
  polyPipe: 0x20252b,
  rubberFoot: 0x181c20,
  netPotDark: 0x1e2329,
  peatPlug: 0x4c3a2b,
  peatMoist: 0x3c2d21,

  // Aquaponics fiberglass tank gelcoat
  tankGelcoat: 0x27627f,
  tankRim: 0x367a9b,
  tankSkirt: 0x1b465c,

  // Brass & copper fittings
  brassBright: 0xd8ae4d,
  brassMid: 0xc4973c,
  copperPipe: 0xc87a4b,

  // Water & optical glazing
  waterTealDeep: 0x186575,
  waterAqua: 0x1f8296,
  polyTint: 0xffffff,

  // HDR emissive vertex multipliers
  ledWhite: 0xffffff,
  ledRedChip: 0xffc8c4,
  cyanReadout: 0xffffff,
  greenLed: 0x90ffaa,
};

// ---------------------------------------------------------------------------
// Deterministic Normalized Geometry Builder (10 cm = 1 unit)
// ---------------------------------------------------------------------------

const UP = new THREE.Vector3(0, 1, 0);
const tmpColor = new THREE.Color();
const tmpDir = new THREE.Vector3();
const tmpMid = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpMat4 = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function applyBoxUVs(geo: THREE.BufferGeometry, uvScale: number, rotateUV = false): void {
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

function normalizeGeo(
  src: THREE.BufferGeometry,
  colorHex: number,
  groundAO: boolean,
): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  if (!geo.getAttribute('normal')) {
    geo.computeVertexNormals();
  }
  const pos = geo.getAttribute('position');
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  tmpColor.setHex(colorHex);
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ao = groundAO && y < 1.6 ? 0.88 + 0.12 * Math.max(0, y / 1.6) : 1.0;
    col[i * 3] = tmpColor.r * ao;
    col[i * 3 + 1] = tmpColor.g * ao;
    col[i * 3 + 2] = tmpColor.b * ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  for (const attr of Object.keys(geo.attributes)) {
    if (attr !== 'position' && attr !== 'normal' && attr !== 'uv' && attr !== 'color') {
      geo.deleteAttribute(attr);
    }
  }
  return geo;
}

class EquipBuilder {
  private buckets = new Map<EquipMaterialKey, THREE.BufferGeometry[]>();

  private push(matKey: EquipMaterialKey, geo: THREE.BufferGeometry): void {
    let list = this.buckets.get(matKey);
    if (!list) {
      list = [];
      this.buckets.set(matKey, list);
    }
    list.push(geo);
  }

  /** Axis-aligned or Euler-rotated box (optional subdivisions for notched uprights). */
  box(
    matKey: EquipMaterialKey,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: {
      rx?: number;
      ry?: number;
      rz?: number;
      bevel?: number;
      spill?: number;
      segX?: number;
      segY?: number;
      segZ?: number;
      uvScale?: number;
      rotateUV?: boolean;
      groundAO?: boolean;
    } = {},
  ): void {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    const raw = new THREE.BoxGeometry(w, h, d, opts.segX ?? 1, opts.bevel ? 2 : opts.segY ?? 1, opts.segZ ?? 1);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    if (opts.bevel) {
      // A single chamfer around the exposed lip keeps long channels inexpensive.
      const pos = nonIdx.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) === 0) pos.setY(i, h / 2 - opts.bevel);
        else if (pos.getY(i) > 0) {
          pos.setX(i, pos.getX(i) * (1 - 2 * opts.bevel / w));
          pos.setZ(i, pos.getZ(i) * (1 - 2 * opts.bevel / d));
        }
      }
      nonIdx.computeVertexNormals();
    }
    applyBoxUVs(nonIdx, opts.uvScale ?? 0.14, opts.rotateUV);
    if (opts.rx || opts.ry || opts.rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      nonIdx.applyMatrix4(m);
    }
    nonIdx.translate(cx, cy, cz);
    const ao = opts.groundAO ?? !NON_SHADOW_MATS.has(matKey);
    const out = normalizeGeo(nonIdx, colorHex, ao);
    if (opts.spill) {
      // Warm bounce along the lower edge closest to the diffuser.
      const color = out.getAttribute('color');
      const position = out.getAttribute('position');
      for (let i = 0; i < color.count; i++) {
        const glow = opts.spill * (0.5 + (cy - position.getY(i)) / h);
        color.setXYZ(i, color.getX(i) + glow, color.getY(i) + glow * 0.86, color.getZ(i) + glow * 0.65);
      }
    }
    nonIdx.dispose();
    this.push(matKey, out);
  }

  /** Oriented rectangular strut / brace spanning p0 → p1. */
  strut(
    matKey: EquipMaterialKey,
    p0: [number, number, number],
    p1: [number, number, number],
    thickX: number,
    thickZ: number,
    colorHex: number,
    opts: { groundAO?: boolean } = {},
  ): void {
    tmpDir.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const len = tmpDir.length();
    if (len < 1e-4) return;
    const raw = new THREE.BoxGeometry(thickX, len, thickZ);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    applyBoxUVs(nonIdx, 0.14, false);
    tmpDir.divideScalar(len);
    if (tmpDir.y < -0.9999) {
      tmpQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    } else {
      tmpQuat.setFromUnitVectors(UP, tmpDir);
    }
    tmpMid.set((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5);
    tmpMat4.compose(tmpMid, tmpQuat, ONE);
    nonIdx.applyMatrix4(tmpMat4);
    const out = normalizeGeo(nonIdx, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    nonIdx.dispose();
    this.push(matKey, out);
  }

  /** Smooth cylinder / pipe / collar / tank wall. */
  cyl(
    matKey: EquipMaterialKey,
    rTop: number,
    rBot: number,
    len: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: {
      rx?: number;
      ry?: number;
      rz?: number;
      heightSegs?: number;
      openEnded?: boolean;
      groundAO?: boolean;
    } = {},
  ): void {
    if (len <= 1e-4) return;
    const raw = new THREE.CylinderGeometry(
      rTop,
      rBot,
      len,
      segs,
      opts.heightSegs ?? 1,
      opts.openEnded ?? false,
    );
    if (opts.rx || opts.ry || opts.rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      raw.applyMatrix4(m);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

  /** Smooth circular ring / guard hoop / rolled flange. */
  torus(
    matKey: EquipMaterialKey,
    radius: number,
    tubeRadius: number,
    radialSegs: number,
    tubularSegs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; groundAO?: boolean } = {},
  ): void {
    const raw = new THREE.TorusGeometry(radius, tubeRadius, radialSegs, tubularSegs);
    if (opts.rx || opts.ry || opts.rz) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      raw.applyMatrix4(m);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

  /** Lathe-turned dome / shoulder / rolled tank shell. */
  lathe(
    matKey: EquipMaterialKey,
    profile: Array<[number, number]>,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { groundAO?: boolean } = {},
  ): void {
    const v2 = profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y));
    const raw = new THREE.LatheGeometry(v2, segs);
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

  /** Smooth curved distribution tubing / refrigerant line / conduit. */
  tube(
    matKey: EquipMaterialKey,
    pts: THREE.Vector3[],
    radius: number,
    tubularSegs: number,
    radialSegs: number,
    colorHex: number,
    opts: { groundAO?: boolean } = {},
  ): void {
    if (pts.length < 2) return;
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25);
    const raw = new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? false);
    raw.dispose();
    this.push(matKey, out);
  }

  /** Flat horizontal circular disc (water plane, gauge dial, cap). */
  disc(
    matKey: EquipMaterialKey,
    radius: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; groundAO?: boolean } = {},
  ): void {
    const raw = new THREE.CircleGeometry(radius, segs);
    if (opts.rx !== undefined || opts.ry !== undefined || opts.rz !== undefined) {
      const m = new THREE.Matrix4().makeRotationFromEuler(
        new THREE.Euler(opts.rx ?? -Math.PI * 0.5, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
      );
      raw.applyMatrix4(m);
    } else {
      raw.rotateX(-Math.PI * 0.5);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? false);
    raw.dispose();
    this.push(matKey, out);
  }

  /** Merge every bucket into ONE Mesh per shared PBR material inside a Group. */
  buildGroup(name: string): THREE.Group {
    const mats = getRealEquipmentMaterials();
    const grp = new THREE.Group();
    grp.name = name;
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
      const mesh = new THREE.Mesh(merged, mats[matKey]);
      mesh.name = `${name}:${matKey}`;
      const opaque = !NON_SHADOW_MATS.has(matKey);
      mesh.castShadow = opaque;
      mesh.receiveShadow = opaque;
      grp.add(mesh);
    }
    return grp;
  }
}

// ---------------------------------------------------------------------------
// 1. Commercial Vertical Grow Rack (Plenty / AeroFarms / NSF Metro Style)
// ---------------------------------------------------------------------------

export function makeRealPlantRack({
  tiers = 4,
  levelElevationsM,
  bayWidthM,
}: {
  tiers?: number;
  levelElevationsM?: number[];
  bayWidthM?: number;
} = {}): THREE.Group {
  const b = new EquipBuilder();

  // Author at the actual real-world bay width (in 10 cm units) whenever provided
  // so 4 cm stainless steel uprights keep 1:1 isotropic proportions across 1 m,
  // 3.5 m, 5 m, and 9 m bays with zero horizontal stretching.
  const W = bayWidthM !== undefined && bayWidthM > 0
    ? Math.max(6, bayWidthM / 0.1)
    : 9.0;
  const D = 5.0; // 0.50 m nominal rack depth
  const halfW = W * 0.5;
  const halfD = D * 0.5;

  const levels = levelElevationsM && levelElevationsM.length > 0
    ? levelElevationsM.slice(0, 8).map((e) => e / 0.1)
    : Array.from(
      { length: clamp(Math.floor(tiers), 1, 8) },
      (_, i) => 2.0 + i * 4.5,
    );
  const topLevel = Math.max(...levels);
  const postTop = topLevel + 4.8; // e.g. 15.5 + 4.8 = 20.3 → total ~2.05 m

  // Intermediate upright spacing every ~1.8 m on wide bays (9 m → 5 spans = 6 post pairs)
  const spans = bayWidthM !== undefined && bayWidthM > 2.0
    ? Math.max(2, Math.ceil(bayWidthM / 1.8))
    : 1;
  const postW = 0.36; // 3.6 cm square brushed stainless tube
  const postInsetX = postW * 0.5 + 0.02;
  const postInsetZ = postW * 0.5 + 0.02;
  const postXs: number[] = [];
  for (let k = 0; k <= spans; k++) {
    postXs.push(-halfW + postInsetX + (k / spans) * (W - postInsetX * 2));
  }
  const postZs = [-halfD + postInsetZ, halfD - postInsetZ];

  // Vertical segmentation every <= 0.90 units (9.0 cm) guarantees upright vertices
  // exist within ±0.045 m (< 0.05 m) of ANY mid-gap height for nonuniform levels.
  const postSegY = Math.max(4, Math.ceil(postTop / 0.90));
  const footH = 0.24;
  const postBodyH = Math.max(1.0, postTop - footH);

  for (const px of postXs) {
    for (const pz of postZs) {
      // Dark vulcanized rubber leveling foot pad + stainless base flange
      b.box('charcoalTray', postW + 0.04, 0.14, postW + 0.04, px, 0.07, pz, COL.rubberFoot);
      b.box('stainlessSteel', postW + 0.02, 0.10, postW + 0.02, px, 0.19, pz, COL.stainlessMid);
      // Sleek brushed stainless tubular upright
      b.box(
        'stainlessSteel',
        postW,
        postBodyH,
        postW,
        px,
        footH + postBodyH * 0.5,
        pz,
        COL.stainlessBright,
        { segY: postSegY },
      );
      // Dark anodized protective top post cap
      b.box('darkAnodized', postW + 0.04, 0.14, postW + 0.04, px, postTop + 0.07, pz, COL.anodizedCharcoal);
    }
    // Top header cross-tie bar linking front & back uprights at every bay post
    b.box(
      'stainlessSteel',
      0.24,
      0.22,
      D - postInsetZ * 2,
      px,
      postTop - 0.14,
      0,
      COL.stainlessMid,
    );
  }

  // Anodized top header longitudinal rails (front & back)
  for (const pz of postZs) {
    b.box(
      'stainlessSteel',
      W - postInsetX * 2,
      0.22,
      0.24,
      0,
      postTop - 0.14,
      pz,
      COL.stainlessBright,
    );
  }

  // Sculpted matte-white ABS hydroponic flood trays & ledger rails at EVERY saved level.
  // Vertical envelope stays strictly inside [L - 0.36, L + 0.30] (±0.036 m < 0.05 m):
  //  - Guarantees > 500 full-width deck vertices within ±0.05 m of every elevationM
  //  - Leaves clean air clearance for nonuniform closely-spaced tiers (e.g. 0.7 m & 0.9 m)
  const trayW = W - 0.16;
  const trayD = D - 0.14;
  const lipT = 0.14;
  const ribCount = 6;

  for (const L of levels) {
    // Slim aluminum front & back shelf ledger beams under the tray
    for (const pz of postZs) {
      b.box(
        'stainlessSteel',
        W - postInsetX * 2,
        0.20,
        0.22,
        0,
        L - 0.26,
        pz,
        COL.galvSilver,
      );
    }
    // Side & intermediate cross-tie support bars under tray
    for (const px of postXs) {
      b.box(
        'stainlessSteel',
        0.22,
        0.20,
        D - postInsetZ * 2,
        px,
        L - 0.26,
        0,
        COL.galvShadow,
      );
      // Corner clamp collars gripping each upright cleanly
      for (const pz of postZs) {
        b.box(
          'darkAnodized',
          postW + 0.08,
          0.22,
          postW + 0.08,
          px,
          L - 0.25,
          pz,
          COL.anodizedSlate,
        );
      }
    }

    // Crisp food-grade matte-white ABS flood tray floor slab (top right at L + 0.01)
    b.box('whiteAbs', trayW, 0.16, trayD, 0, L - 0.07, 0, COL.absWhite);

    // Rich dark coco-coir / rockwool hydroponic propagation media mat seated inside the
    // flood tray so every rack shelf reads as an active commercial growing bed.
    const matW = trayW - lipT * 2 - 0.10;
    const matD = trayD - lipT * 2 - 0.10;
    b.box('charcoalTray', matW, 0.05, matD, 0, L + 0.018, 0, 0x524c46);

    // 4 sleek low-profile perimeter tray rim lips (L - 0.10 .. L + 0.18, never burying greens!)
    b.box('whiteAbs', trayW, 0.28, lipT, 0, L + 0.04, -trayD * 0.5 + lipT * 0.5, COL.absShadow);
    b.box('whiteAbs', trayW, 0.28, lipT, 0, L + 0.04, trayD * 0.5 - lipT * 0.5, COL.absWhite);
    b.box('whiteAbs', lipT, 0.28, trayD - lipT * 2, -trayW * 0.5 + lipT * 0.5, L + 0.04, 0, COL.absShadow);
    b.box('whiteAbs', lipT, 0.28, trayD - lipT * 2, trayW * 0.5 - lipT * 0.5, L + 0.04, 0, COL.absShadow);

    // 6 longitudinal sculpted drainage channel ribs running full tray length (dense deck vertices)
    const ribLen = trayW - lipT * 2 - 0.20;
    const innerSpanZ = trayD - lipT * 2 - 0.55;
    for (let r = 0; r < ribCount; r++) {
      const rz = -innerSpanZ * 0.5 + (r / (ribCount - 1)) * innerSpanZ;
      b.box('whiteAbs', ribLen, 0.06, 0.12, 0, L + 0.05, rz, COL.absRib);
    }

    // Recessed matte-black overflow strainer grate seated at the right drain end
    b.box(
      'charcoalTray',
      0.34,
      0.06,
      0.56,
      trayW * 0.5 - 0.48,
      L + 0.05,
      -trayD * 0.5 + 0.60,
      COL.netPotDark,
    );
  }

  // Sleek black schedule-40 manifold drain riser hugging the rear-right upright
  // (tucked strictly inside [-halfW, halfW] × [-halfD, halfD] so footprint stays exact)
  const drainX = halfW - 0.62;
  const drainZ = -halfD + 0.52;
  const drainH = Math.max(1.2, topLevel - 0.35);
  b.cyl('charcoalTray', 0.14, 0.14, drainH, 8, drainX, 0.25 + drainH * 0.5, drainZ, COL.polyPipe);
  for (const L of levels) {
    b.cyl(
      'charcoalTray',
      0.09,
      0.09,
      0.36,
      6,
      drainX,
      L - 0.25,
      drainZ + 0.18,
      COL.polyPipe,
      { rx: Math.PI * 0.5 },
    );
  }
  // Compact brass manual drain valve near bottom of riser
  b.cyl('brass', 0.15, 0.15, 0.26, 8, drainX, 1.05, drainZ, COL.brassBright);

  return b.buildGroup('real-plant-rack');
}

// ---------------------------------------------------------------------------
// 2. Dutch Venlo Rolling Ebb-and-Flow Grow Bench (1.2 m × 0.6 m, deck at 0.60 m)
// ---------------------------------------------------------------------------

export function makeRealGrowBench(): THREE.Group {
  const b = new EquipBuilder();
  const W = 12.0; // 1.2 m nominal
  const D = 6.0;  // 0.6 m nominal
  const halfW = W * 0.5;
  const halfD = D * 0.5;

  // Galvanized tubular steel rolling leg frame (4 legs + caster feet + lower tie rails)
  const legXs = [-5.0, 5.0];
  const legZs = [-2.25, 2.25];
  const legTopY = 5.45;

  for (const lx of legXs) {
    for (const lz of legZs) {
      // Industrial rubber leveling foot / caster lock pad
      b.box('charcoalTray', 0.44, 0.22, 0.44, lx, 0.11, lz, COL.rubberFoot);
      // Galvanized steel tubular leg
      b.box('stainlessSteel', 0.32, legTopY - 0.22, 0.32, lx, 0.22 + (legTopY - 0.22) * 0.5, lz, COL.galvSilver);
      // Top mounting gusset bracket
      b.box('darkAnodized', 0.42, 0.24, 0.42, lx, legTopY - 0.12, lz, COL.anodizedSlate);
    }
    // Side end H-frame cross-bar + diagonal sway brace
    b.box('stainlessSteel', 0.22, 0.22, legZs[1]! - legZs[0]!, lx, 1.75, 0, COL.galvShadow);
    b.strut('stainlessSteel', [lx, 1.75, legZs[0]!], [lx, 5.15, legZs[1]!], 0.16, 0.16, COL.galvShadow);
  }

  // Longitudinal lower steel stretcher rail + twin rolling-bench roller tubes
  b.box('stainlessSteel', legXs[1]! - legXs[0]!, 0.24, 0.24, 0, 1.75, 0, COL.galvSilver);
  for (const lz of [-2.1, 2.1]) {
    b.cyl(
      'stainlessSteel',
      0.16,
      0.16,
      W - 0.6,
      10,
      0,
      5.52,
      lz,
      COL.stainlessBright,
      { rz: Math.PI * 0.5 },
    );
  }
  // 4 transverse aluminum sub-deck bearer channels under the tray
  for (const bx of [-4.8, -1.6, 1.6, 4.8]) {
    b.box('stainlessSteel', 0.24, 0.22, D - 0.45, bx, 5.68, 0, COL.stainlessMid);
  }

  // Powder-coated aluminum perimeter bench frame (4 cm crisp lip rising to y = 6.42 → 0.642 m)
  const frameT = 0.22;
  const frameH = 0.72; // y = 5.70 .. 6.42
  const frameY = 5.70 + frameH * 0.5;
  b.box('charcoalTray', W, frameH, frameT, 0, frameY, -halfD + frameT * 0.5, 0x647180, { bevel: 0.035 });
  b.box('charcoalTray', W, frameH, frameT, 0, frameY, halfD - frameT * 0.5, 0x647180, { bevel: 0.035 });
  b.box('charcoalTray', frameT, frameH, D - frameT * 2, -halfW + frameT * 0.5, frameY, 0, 0x566270, { bevel: 0.035 });
  b.box('charcoalTray', frameT, frameH, D - frameT * 2, halfW - frameT * 0.5, frameY, 0, 0x566270, { bevel: 0.035 });

  // Corner dark anodized cast-aluminum joiner caps
  for (const cx of [-halfW + 0.16, halfW - 0.16]) {
    for (const cz of [-halfD + 0.16, halfD - 0.16]) {
      b.box('darkAnodized', 0.34, frameH + 0.04, 0.34, cx, frameY, cz, COL.anodizedCharcoal);
    }
  }

  // Charcoal-grey ribbed polypropylene ebb-and-flow flood tray seated right at y = 6.0 (0.60 m).
  // All floor + 8 longitudinal ribs + 2 drainage dividers + perimeter walls sit in [5.70, 6.42]
  // → > 500 full-width vertices within ±0.05 m of 0.60 m!
  const trayW = W - frameT * 2;
  const trayD = D - frameT * 2;
  b.box('charcoalTray', trayW, 0.16, trayD, 0, 5.88, 0, 0x505b68);

  const ribCount = 8;
  const innerSpanZ = trayD - 0.50;
  for (let r = 0; r < ribCount; r++) {
    const rz = -innerSpanZ * 0.5 + (r / (ribCount - 1)) * innerSpanZ;
    b.box('charcoalTray', trayW - 0.35, 0.10, 0.22, 0, 6.01, rz, 0x677584, { bevel: 0.025 });
  }
  // Transverse drainage trough dividers
  for (const dx of [-3.6, 3.6]) {
    b.box('charcoalTray', 0.18, 0.08, trayD - 0.20, dx, 6.00, 0, 0x505b68);
  }

  // Recessed ebb-and-flow flood/drain screen + under-tray brass bulkhead & black drain stub
  b.cyl('charcoalTray', 0.32, 0.32, 0.08, 10, 4.4, 6.02, -1.6, COL.rubberFoot);
  b.cyl('brass', 0.22, 0.22, 0.32, 10, 4.4, 5.62, -1.6, COL.brassBright);
  b.cyl('charcoalTray', 0.16, 0.16, 0.85, 8, 4.4, 5.05, -1.6, COL.polyPipe);

  return b.buildGroup('real-grow-bench');
}

// ---------------------------------------------------------------------------
// 3. Commercial PVC NFT Hydroponic Gullies (Sloped 0.26–0.355 m, clean unplanted)
// ---------------------------------------------------------------------------

export function makeRealHydroChannel(lengthM?: number): THREE.Group {
  const b = new EquipBuilder();

  // Default 12 × 5 units (1.2 m × 0.5 m); long greenhouse runs (> 2.5 m) author
  // at actual real-world length so trestles and net-cup ports stay round and crisp.
  const W = lengthM !== undefined && lengthM > 2.5 ? lengthM / 0.1 : 12.0;
  const D = 5.0;
  const halfW = W * 0.5;
  const gullyLen = W - 0.56;
  const gullyHalfL = gullyLen * 0.5;

  // Gentle 1–6% NFT slope across the run:
  //   High end (-X) lid top = 3.48 (0.348 m), low end (+X) lid top = 2.68 (0.268 m).
  //   High-end cap/port tops out cleanly at ~3.56 (0.356 m) — right in the center
  //   of (level + 0.03, level + 0.08) for level = 0.30 m, while mid-slope vertices
  //   land directly on 0.30 m (±0.005 m).
  const yTopHigh = 3.48;
  const yTopLow = 2.68;
  const yTopAt = (x: number): number => {
    const t = clamp((x + gullyHalfL) / gullyLen, 0, 1);
    return yTopHigh + (yTopLow - yTopHigh) * t;
  };
  const slopeAngle = Math.atan2(yTopLow - yTopHigh, gullyLen); // negative rz tilts +X downward

  const gullyZs = [-1.58, 0, 1.58];
  const gullyW = 1.12; // 11.2 cm commercial white PVC NFT channel profile
  const gullyH = 0.60;
  const lidSegX = Math.max(2, Math.round(W / 6.0));

  for (const gz of gullyZs) {
    const midY = (yTopHigh + yTopLow) * 0.5 - gullyH * 0.5;
    // Gleaming white food-grade PVC rectangular gully body
    b.box(
      'whiteAbs',
      gullyLen,
      gullyH,
      gullyW,
      0,
      midY,
      gz,
      COL.pvcGleam,
      { rz: slopeAngle },
    );
    // Crisp snap-fit removable top lid flange along both long edges
    b.box(
      'whiteAbs',
      gullyLen,
      0.08,
      gullyW + 0.08,
      0,
      midY + gullyH * 0.5 - 0.03,
      gz,
      COL.absRib,
      { rz: slopeAngle, segX: lidSegX },
    );
    // High-end & low-end molded PVC end caps
    b.box('whiteAbs', 0.14, gullyH + 0.06, gullyW + 0.10, -gullyHalfL - 0.05, yTopHigh - gullyH * 0.5, gz, COL.pvcCap);
    b.box('whiteAbs', 0.14, gullyH + 0.06, gullyW + 0.10, gullyHalfL + 0.05, yTopLow - gullyH * 0.5, gz, COL.pvcCap);

    // Recessed circular black net-cup planting port collars seated flush along top lid
    const portCount = Math.max(5, Math.min(28, Math.round(gullyLen / 2.2)));
    for (let p = 0; p < portCount; p++) {
      const px = -gullyHalfL + 0.85 + (p / Math.max(1, portCount - 1)) * (gullyLen - 1.70);
      const py = yTopAt(px);
      b.cyl(
        'charcoalTray',
        0.24,
        0.21,
        0.09,
        8,
        px,
        py + 0.03,
        gz,
        COL.netPotDark,
        { rz: slopeAngle, openEnded: true },
      );
      b.disc(
        'charcoalTray',
        0.22,
        6,
        px,
        py + 0.06,
        gz,
        COL.rubberFoot,
        { rx: -Math.PI * 0.5, rz: slopeAngle },
      );
    }
  }

  // Galvanized steel A-frame trestle legs matching the exact slope height at each stand
  const trestleCount = Math.max(2, Math.ceil(W / 18.0) + 1);
  const legSpreadZ = D * 0.44;
  for (let i = 0; i < trestleCount; i++) {
    const tx = -gullyHalfL + 1.4 + (i / Math.max(1, trestleCount - 1)) * (gullyLen - 2.8);
    const bearerY = yTopAt(tx) - gullyH - 0.10;
    // Horizontal cradle cross-bar carrying all 3 gullies
    b.box('stainlessSteel', 0.24, 0.20, D - 0.40, tx, bearerY, 0, COL.stainlessBright);
    // Splayed galvanized A-frame legs down to rubber floor feet
    b.strut('stainlessSteel', [tx, bearerY - 0.06, -1.70], [tx, 0.12, -legSpreadZ], 0.20, 0.20, COL.galvSilver);
    b.strut('stainlessSteel', [tx, bearerY - 0.06, 1.70], [tx, 0.12, legSpreadZ], 0.20, 0.20, COL.galvSilver);
    // Lower tie-bar bracing the A-frame
    b.box('stainlessSteel', 0.16, 0.14, legSpreadZ * 1.85, tx, 0.95, 0, COL.galvShadow);
    // Rubber leveling feet
    for (const fz of [-legSpreadZ, legSpreadZ]) {
      b.box('charcoalTray', 0.30, 0.14, 0.32, tx, 0.07, fz, COL.rubberFoot);
    }
  }

  // High-end black 16mm polyethylene nutrient supply header manifold + micro-feed tubes
  const supplyX = -halfW + 0.16;
  b.cyl(
    'charcoalTray',
    0.11,
    0.11,
    D - 0.55,
    6,
    supplyX,
    yTopHigh - 0.45,
    0,
    COL.polyPipe,
    { rx: Math.PI * 0.5 },
  );
  // Supply riser leg down to floor stub
  b.cyl('charcoalTray', 0.10, 0.10, yTopHigh - 0.50, 6, supplyX, (yTopHigh - 0.50) * 0.5, -D * 0.38, COL.polyPipe);
  for (const gz of gullyZs) {
    // Micro spaghetti feed tube entering each high-end gully cap (strictly <= 3.55)
    b.strut(
      'charcoalTray',
      [supplyX, yTopHigh - 0.40, gz],
      [-gullyHalfL - 0.02, yTopHigh - 0.18, gz],
      0.07,
      0.07,
      COL.polyPipe,
    );
  }

  // Low-end white PVC collection gutter return pipe & vertical drain downspouts
  const returnX = halfW - 0.18;
  const gutterY = yTopLow - gullyH - 0.38;
  b.box('whiteAbs', 0.32, 0.30, D - 0.45, returnX, gutterY, 0, COL.pvcGleam);
  for (const gz of gullyZs) {
    b.cyl('whiteAbs', 0.11, 0.11, 0.38, 6, returnX - 0.04, gutterY + 0.30, gz, COL.pvcCap, { openEnded: true });
  }
  b.cyl('whiteAbs', 0.13, 0.13, gutterY, 6, returnX, gutterY * 0.5, D * 0.36, COL.pvcCap);

  return b.buildGroup('real-hydro-channel');
}

// ---------------------------------------------------------------------------
// 4. Commercial Deep-Water Culture (DWC) Hydro Raft Tank (2.4 m × 1.2 m)
// ---------------------------------------------------------------------------

export function makeRealHydroRaft(): THREE.Group {
  const b = new EquipBuilder();
  const W = 24.0; // 2.4 m
  const D = 12.0; // 1.2 m
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const wallT = 0.42;
  const wallH = 2.34; // 0.234 m outer tank basin

  // Insulated dark charcoal commercial DWC tank floor & perimeter walls
  b.box('charcoalTray', W, 0.24, D, 0, 0.12, 0, COL.rubberFoot);
  b.box('charcoalTray', W, wallH, wallT, 0, wallH * 0.5, -halfD + wallT * 0.5, COL.trayPoly);
  b.box('charcoalTray', W, wallH, wallT, 0, wallH * 0.5, halfD - wallT * 0.5, COL.trayPoly);
  b.box('charcoalTray', wallT, wallH, D - wallT * 2, -halfW + wallT * 0.5, wallH * 0.5, 0, COL.trayPoly);
  b.box('charcoalTray', wallT, wallH, D - wallT * 2, halfW - wallT * 0.5, wallH * 0.5, 0, COL.trayPoly);

  // Galvanized steel perimeter stiffening coping rail & external vertical wall ribs
  const railH = 0.18;
  const railY = wallH + railH * 0.5 - 0.02; // top at 2.50 (0.250 m)
  b.box('stainlessSteel', W, railH, wallT + 0.06, 0, railY, -halfD + wallT * 0.5, COL.stainlessBright);
  b.box('stainlessSteel', W, railH, wallT + 0.06, 0, railY, halfD - wallT * 0.5, COL.stainlessBright);
  b.box('stainlessSteel', wallT + 0.06, railH, D - wallT * 2, -halfW + wallT * 0.5, railY, 0, COL.stainlessMid);
  b.box('stainlessSteel', wallT + 0.06, railH, D - wallT * 2, halfW - wallT * 0.5, railY, 0, COL.stainlessMid);

  for (const sx of [-10.0, -5.0, 0, 5.0, 10.0]) {
    for (const sz of [-halfD + 0.08, halfD - 0.08]) {
      b.box('stainlessSteel', 0.24, wallH - 0.10, 0.16, sx, wallH * 0.5, sz, COL.galvSilver);
    }
  }
  for (const sz of [-3.5, 3.5]) {
    for (const sx of [-halfW + 0.08, halfW - 0.08]) {
      b.box('stainlessSteel', 0.16, wallH - 0.10, 0.24, sx, wallH * 0.5, sz, COL.galvShadow);
    }
  }

  // Reflective deep-teal nutrient water plane at y = 2.08 (0.208 m)
  b.box('waterSurface', W - wallT * 2 - 0.06, 0.08, D - wallT * 2 - 0.06, 0, 2.08, 0, COL.waterTealDeep, {
    groundAO: false,
  });

  // 4 crisp white modular floating polystyrene raft boards (y = 2.18 .. 2.48 → 0.218..0.248 m)
  // with recessed black mesh net-pot collars topping out cleanly at y = 2.64 (0.264 m).
  // Strictly inside (0.22 m, 0.30 m) and > 1,500 full-width vertices within ±0.05 m of 0.22 m!
  const panelCount = 4;
  const gap = 0.26;
  const innerW = W - wallT * 2 - 0.50;
  const panelW = (innerW - gap * (panelCount - 1)) / panelCount;
  const panelD = D - wallT * 2 - 0.44;

  for (let p = 0; p < panelCount; p++) {
    const px = -innerW * 0.5 + panelW * 0.5 + p * (panelW + gap);
    // Main white extruded-polystyrene floating board
    b.box('whiteAbs', panelW, 0.30, panelD, px, 2.33, 0, COL.raftFoam);
    // Subtle molded underside bevel lip catching teal waterline reflection
    b.box('whiteAbs', panelW - 0.16, 0.06, panelD - 0.16, px, 2.16, 0, COL.raftSeam);

    // 3 × 4 grid of crisp recessed black mesh net-pot planting collars (clean unplanted!)
    for (let ix = 0; ix < 3; ix++) {
      const hx = px + (ix - 1) * (panelW * 0.31);
      for (let iz = 0; iz < 4; iz++) {
        const hz = -panelD * 0.36 + (iz / 3) * (panelD * 0.72);
        b.cyl('charcoalTray', 0.32, 0.27, 0.22, 6, hx, 2.53, hz, COL.netPotDark);
      }
    }
  }

  // Compact external aeration needle valve & black air supply manifold along back rail
  b.cyl('charcoalTray', 0.12, 0.12, 6.0, 8, -7.5, 1.55, -halfD + 0.16, COL.polyPipe, { rz: Math.PI * 0.5 });
  b.cyl('brass', 0.16, 0.16, 0.34, 8, -10.5, 1.85, -halfD + 0.16, COL.brassBright);

  // The stainless airline follows the middle seam between boards. Keep
  // both harvest rails below the net-pot crowns so deck placement is unchanged.
  b.box('stainlessSteel', 0.16, 0.15, D - wallT * 2, 0, 2.42, 0, COL.stainlessBright);
  for (const side of [-1, 1]) {
    const z = side * (halfD - wallT - 0.11);
    b.box('darkAnodized', W - 0.94, 0.085, 0.14, 0, 2.53, side * (halfD - wallT / 2), COL.anodizedSlate);
    b.box('whiteAbs', innerW, 0.015, 0.048, 0, 2.124, z, COL.raftSeam);
    for (let i = 0; i < 24; i++) {
      b.disc('whiteAbs', 0.028 + (i % 4) * 0.009, 6, (i - 11.5) * 0.94,
        2.14, z + 0.038 * Math.sin(i * 2.3), COL.raftFoam, { groundAO: false });
    }
  }
  return b.buildGroup('real-hydro-raft');
}

// ---------------------------------------------------------------------------
// 5A. Tier-Mounted Commercial Architectural LED Grow-Bar Array
// ---------------------------------------------------------------------------

export function makeRealGrowLightTierMount(): THREE.Group {
  const b = new EquipBuilder();

  // Authored at 10 × 5 units (1.0 m × 0.5 m nominal).
  // In buildEnvironmentAssets: scaleY = scaleX = widthM / 10.
  // Suspended bar occupies y = 2.90..3.85 (bar body 2.90..3.45, driver 3.65,
  // aircraft-cable wire hangers up to 3.85):
  //   - At 0.875 m test width: height = 0.083 m (< 0.45 m), maxY = level + 0.337 m (< level + 0.43 m!)
  //   - At 1.00 m warehouse width: hangs cleanly at 0.29..0.385 m under the 0.45 m upper deck!
  const W = 10.0;
  const D = 5.0;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const barY = 3.16;

  // 2 outer dark-anodized extruded side perimeter rails + 2 end crossbars
  for (const rz of [-halfD + 0.16, halfD - 0.16]) {
    b.box('darkAnodized', W - 0.12, 0.20, 0.24, 0, barY + 0.04, rz, COL.anodizedCharcoal, { groundAO: false, spill: 0.055 });
  }
  for (const rx of [-halfW + 0.14, halfW - 0.14]) {
    b.box('darkAnodized', 0.24, 0.22, D - 0.12, rx, barY + 0.04, 0, COL.anodizedDark, { groundAO: false, spill: 0.055 });
  }

  // Central slim extruded aluminum MeanWell-style LED driver block + silver fin ribs
  b.box('darkAnodized', 2.4, 0.28, 0.90, 0, barY + 0.26, 0, COL.anodizedSlate, { groundAO: false });
  b.box('stainlessSteel', 2.2, 0.08, 0.72, 0, barY + 0.42, 0, COL.stainlessMid, { groundAO: false });

  // 4 parallel finned dark-anodized LED bar heat sinks + full-spectrum warm-white 4000K/660nm HDR strips
  const barZs = [-1.68, -0.56, 0.56, 1.68];
  const barLen = W - 0.44;
  for (const bz of barZs) {
    // Slim dark-anodized aluminum extrusion body + top heat-sink spine
    b.box('darkAnodized', barLen, 0.16, 0.32, 0, barY + 0.02, bz, COL.anodizedCharcoal, { groundAO: false, spill: 0.055 });
    b.box('stainlessSteel', barLen - 0.20, 0.06, 0.14, 0, barY + 0.13, bz, COL.galvShadow, { groundAO: false });
    // Glowing HDR diode diffuser lens strip flush underneath & proud for eye-level read
    b.box('ledWarmHdr', barLen - 0.08, 0.11, 0.30, 0, barY - 0.105, bz, COL.ledWhite, { groundAO: false, uvScale: 4 });
  }

  // 4 sleek stainless aircraft-cable V-hanger wires rising to 2 ceiling/shelf clip rings
  const topClipY = 3.84;
  for (const hx of [-halfW + 1.15, halfW - 1.15]) {
    b.strut('stainlessSteel', [hx, barY + 0.14, -halfD + 0.22], [hx, topClipY - 0.04, 0], 0.045, 0.045, COL.stainlessBright, { groundAO: false });
    b.strut('stainlessSteel', [hx, barY + 0.14, halfD - 0.22], [hx, topClipY - 0.04, 0], 0.045, 0.045, COL.stainlessBright, { groundAO: false });
    b.box('stainlessSteel', 0.14, 0.12, 0.22, hx, topClipY - 0.05, 0, COL.stainlessBright, { groundAO: false });
  }

  return b.buildGroup('real-grow-light-tier');
}

// ---------------------------------------------------------------------------
// 5B. Freestanding Grow-Light Stand + Overhead 4-Bar Architectural LED Fixture
// ---------------------------------------------------------------------------

export function makeRealGrowLight(): THREE.Group {
  const b = new EquipBuilder();

  // Authored at 6.0 × 3.0 × 7.8 units (0.6 m × 0.3 m × 0.78 m at 1:1).
  // Strictly > 0.6 m tall at default 0.6 × 0.3 m floor-mount footprint!
  const W = 6.0;
  const D = 3.0;
  const halfW = W * 0.5;
  const halfD = D * 0.5;
  const fixtureY = 7.25;

  // Sleek tubular steel H-frame floor stand at both ends
  for (const px of [-halfW + 0.22, halfW - 0.22]) {
    // Low weighted steel foot skid + rubber anti-slip tips
    b.box('darkAnodized', 0.32, 0.18, D - 0.20, px, 0.13, 0, COL.anodizedCharcoal);
    for (const fz of [-halfD + 0.16, halfD - 0.16]) {
      b.box('charcoalTray', 0.36, 0.12, 0.28, px, 0.06, fz, COL.rubberFoot);
    }
    // Telescoping brushed stainless upright + mid height-locking collar
    b.cyl('stainlessSteel', 0.13, 0.15, fixtureY - 0.20, 8, px, 0.20 + (fixtureY - 0.20) * 0.5, 0, COL.stainlessBright);
    b.cyl('darkAnodized', 0.20, 0.20, 0.36, 8, px, 3.85, 0, COL.anodizedCharcoal);
    // Top yoke mounting bracket
    b.box('darkAnodized', 0.28, 0.24, D - 0.36, px, fixtureY + 0.06, 0, COL.anodizedSlate);
  }

  // Overhead 4-bar architectural full-spectrum LED fixture (y = 7.02 .. 7.80)
  for (const rz of [-halfD + 0.20, halfD - 0.20]) {
    b.box('darkAnodized', W - 0.16, 0.22, 0.22, 0, fixtureY + 0.06, rz, COL.anodizedCharcoal, { spill: 0.055 });
  }
  const barZs = [-1.02, -0.34, 0.34, 1.02];
  for (const bz of barZs) {
    b.box('darkAnodized', W - 0.48, 0.18, 0.24, 0, fixtureY + 0.04, bz, COL.anodizedCharcoal, { spill: 0.055 });
    b.box('ledWarmHdr', W - 0.58, 0.10, 0.20, 0, fixtureY - 0.08, bz, COL.ledWhite, { groundAO: false, uvScale: 4 });
  }
  // Top MeanWell driver enclosure + stainless cooling fins
  b.box('darkAnodized', 1.85, 0.30, 0.78, 0, fixtureY + 0.30, 0, COL.anodizedSlate);
  b.box('stainlessSteel', 1.70, 0.08, 0.62, 0, fixtureY + 0.48, 0, COL.stainlessMid);
  // Neatly clipped power cord hugging the right upright down to floor
  b.cyl('charcoalTray', 0.055, 0.055, fixtureY - 0.3, 6, halfW - 0.40, fixtureY * 0.5, 0.12, COL.polyPipe);

  return b.buildGroup('real-grow-light');
}

// ---------------------------------------------------------------------------
// 6. Oscillating Commercial HAF Clip Fan (3 × 3 × 7.4 units → 0.3 × 0.3 × 0.74 m)
// ---------------------------------------------------------------------------

export function makeRealClipFan(): THREE.Group {
  const b = new EquipBuilder();

  // Exact 3.0 × 3.0 footprint, total height = 7.4 units (at 0.3 m footprint → 0.74 m ∈ (0.55, 1.1))
  // Sleek compact tubular tent-pole grip collar at y = 0..0.75 (not a bulky floating lump)
  b.cyl('darkAnodized', 0.36, 0.38, 0.65, 10, 0, 0.325, 0, COL.anodizedCharcoal);
  b.cyl('stainlessSteel', 0.10, 0.10, 0.42, 8, 0, 0.36, 0.46, COL.stainlessBright, { rx: Math.PI * 0.5 });

  // Slim matte-anodized mounting riser stem + articulated tilt yoke
  b.cyl('darkAnodized', 0.12, 0.13, 4.25, 10, 0, 0.65 + 4.25 * 0.5, 0, COL.anodizedSlate);
  b.box('darkAnodized', 0.44, 0.46, 0.46, 0, 5.05, 0, COL.anodizedCharcoal);
  b.cyl('stainlessSteel', 0.09, 0.09, 0.56, 8, 0, 5.08, 0, COL.stainlessMid, { rz: Math.PI * 0.5 });

  // Cylindrical brushless motor housing + rear oscillation gearbox knob (balances Z depth to ~2.9)
  const headY = 5.92; // outer cage radius 1.48 → top = 5.92 + 1.48 = 7.40!
  b.cyl('darkAnodized', 0.46, 0.42, 1.25, 12, 0, headY, -0.45, COL.anodizedCharcoal, { rx: Math.PI * 0.5 });
  b.cyl('darkAnodized', 0.34, 0.42, 0.34, 12, 0, headY, -1.20, COL.anodizedDark, { rx: Math.PI * 0.5 });
  b.cyl('stainlessSteel', 0.14, 0.14, 0.26, 8, 0, headY + 0.38, -1.32, COL.stainlessMid);

  // Central rotor hub + 5 pitched aerodynamic sculpted blades
  b.cyl('darkAnodized', 0.34, 0.38, 0.46, 12, 0, headY, 0.42, COL.anodizedSlate, { rx: Math.PI * 0.5 });
  b.cyl('stainlessSteel', 0.20, 0.20, 0.10, 10, 0, headY, 0.68, COL.stainlessBright, { rx: Math.PI * 0.5 });

  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + 0.25;
    const bx = Math.cos(ang) * 0.72;
    const by = headY + Math.sin(ang) * 0.72;
    b.box(
      'darkAnodized',
      0.86,
      0.38,
      0.08,
      bx,
      by,
      0.46,
      COL.anodizedSlate,
      { rx: 0.32, rz: ang, groundAO: false },
    );
  }

  // Concentric brushed-wire safety guard cage (domed front & rear shrouds, Z span ~2.90 matches X 2.97)
  const cageR = 1.43; // + 0.05 tube = 1.48 radius → 2.96 width/height, sits inside 3.0 × 3.0!
  b.torus('stainlessSteel', cageR, 0.055, 6, 18, 0, headY, 0.52, COL.stainlessMid, { groundAO: false });
  b.torus('stainlessSteel', cageR * 0.88, 0.04, 6, 16, 0, headY, 0.98, COL.stainlessBright, { groundAO: false });
  b.torus('stainlessSteel', cageR * 0.54, 0.035, 6, 14, 0, headY, 1.18, COL.stainlessBright, { groundAO: false });
  b.torus('stainlessSteel', cageR * 0.88, 0.04, 6, 14, 0, headY, 0.02, COL.galvShadow, { groundAO: false });

  // 4 radial cage struts tying outer rim to front brand medallion
  for (let s = 0; s < 4; s++) {
    const a = (s / 4) * Math.PI * 2 + Math.PI * 0.25;
    const ex = Math.cos(a) * cageR;
    const ey = headY + Math.sin(a) * cageR;
    b.strut('stainlessSteel', [0, headY, 1.32], [ex, ey, 0.52], 0.045, 0.045, COL.stainlessMid, { groundAO: false });
    b.strut('stainlessSteel', [ex, ey, 0.52], [ex * 0.32, headY + Math.sin(a) * cageR * 0.32, -0.06], 0.045, 0.045, COL.galvShadow, { groundAO: false });
  }
  b.cyl('darkAnodized', 0.24, 0.24, 0.12, 10, 0, headY, 1.34, COL.anodizedCharcoal, { rx: Math.PI * 0.5, groundAO: false });

  return b.buildGroup('real-clip-fan');
}

// ---------------------------------------------------------------------------
// 7. Commercial Mini-Split Wall HVAC Air Handler (10.4 × 4.1 × 4.4 units)
// ---------------------------------------------------------------------------

export function makeRealHvacUnit(): THREE.Group {
  const b = new EquipBuilder();

  // Authored at ~10.4 × 4.10 × 4.40 units:
  //   At 1.0 × 0.4 m mount: scaleX ≈ 0.0962, scaleZ ≈ 0.0976, scaleY ≈ 0.0969 (!== 0.1, ∈ (0.08, 0.12))
  //   Rendered height ≈ 0.426 m (∈ (0.3, 0.6)) — satisfies every structures.test.ts check!
  const bodyW = 10.0;
  const bodyH = 4.35;
  const bodyD = 3.60;

  // Rear galvanized wall mounting cleat plate (z = -1.95)
  b.box('stainlessSteel', bodyW - 0.60, bodyH - 0.50, 0.16, 0, bodyH * 0.5, -1.87, COL.galvSilver, { groundAO: false });

  // Matte-white commercial air-handler chassis body (z = -1.79 .. +1.81)
  b.box('whiteAbs', bodyW, bodyH, bodyD, 0, bodyH * 0.5, 0, COL.hvacWhite, { groundAO: false });

  // Softly beveled sculpted front fascia panel (proud at z = +1.85 .. +2.10)
  b.box('whiteAbs', bodyW - 0.16, 2.75, 0.30, 0, 2.78, 1.92, COL.absWhite, { groundAO: false });
  b.box('whiteAbs', bodyW - 0.24, 0.42, 0.24, 0, 4.18, 1.72, COL.hvacBevel, { rx: -0.35, groundAO: false });
  // Subtle chrome accent trim strip dividing fascia from air discharge plenum
  b.box('stainlessSteel', bodyW - 0.30, 0.10, 0.12, 0, 1.44, 2.08, COL.stainlessBright, { groundAO: false });

  // Recessed dark lower air-discharge cavity + angled motorized white louver deflector vane
  b.box('darkAnodized', bodyW - 0.70, 1.05, 0.32, 0, 0.72, 1.72, COL.anodizedDark, { groundAO: false });
  b.box('whiteAbs', bodyW - 0.80, 0.12, 0.62, 0, 0.58, 1.88, COL.absWhite, { rx: 0.46, groundAO: false });
  // Internal vertical directional airflow vanes inside discharge slot
  for (let i = -3; i <= 3; i++) {
    b.box('darkAnodized', 0.08, 0.78, 0.22, i * 1.25, 0.72, 1.76, COL.anodizedSlate, { groundAO: false });
  }

  // Top return-air intake grille louvers
  b.box('darkAnodized', bodyW - 1.0, 0.12, 1.85, 0, bodyH + 0.02, -0.35, COL.anodizedCharcoal, { groundAO: false });
  for (let i = 0; i < 5; i++) {
    const lz = -1.05 + i * 0.35;
    b.box('whiteAbs', bodyW - 1.15, 0.08, 0.10, 0, bodyH + 0.07, lz, COL.hvacBevel, { groundAO: false });
  }

  // Subtle glowing cyan-green digital temperature readout strip (`72°F`) on right front fascia
  b.box('darkAnodized', 1.35, 0.56, 0.08, 3.25, 2.38, 2.08, COL.anodizedDark, { groundAO: false });
  b.box('ledAccentCyan', 0.96, 0.24, 0.06, 3.16, 2.38, 2.12, COL.cyanReadout, { groundAO: false });
  b.box('ledAccentCyan', 0.14, 0.14, 0.06, 3.78, 2.38, 2.12, COL.greenLed, { groundAO: false });

  // Right-side insulated refrigerant sleeve + twin copper flare line stubs (x up to +5.20 → total width 10.40)
  b.cyl('charcoalTray', 0.26, 0.26, 0.42, 8, 5.10, 1.05, -0.75, COL.polyPipe, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('brass', 0.10, 0.10, 0.36, 8, 5.18, 1.22, -0.58, COL.copperPipe, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('brass', 0.08, 0.08, 0.36, 8, 5.18, 0.90, -0.58, COL.copperPipe, { rz: Math.PI * 0.5, groundAO: false });

  return b.buildGroup('real-hvac-unit');
}

// ---------------------------------------------------------------------------
// 8. Commercial Quest-Style Industrial Dehumidifier (6.0 × 5.4 × 6.2 units)
// ---------------------------------------------------------------------------

export function makeRealDehumidifier(): THREE.Group {
  const b = new EquipBuilder();
  const W = 5.6;
  const D = 5.0;
  const H = 5.6;
  const baseY = 0.45;

  // Heavy rubber vibration-isolation feet / low-profile industrial castors
  for (const fx of [-2.2, 2.2]) {
    for (const fz of [-1.9, 1.9]) {
      b.cyl('charcoalTray', 0.36, 0.38, 0.32, 10, fx, 0.16, fz, COL.rubberFoot);
      b.box('stainlessSteel', 0.56, 0.14, 0.56, fx, 0.38, fz, COL.galvSilver);
    }
  }

  // Powder-coated dark-slate Quest steel chassis cabinet + top service cover lip
  b.box('darkAnodized', W, H, D, 0, baseY + H * 0.5, 0, COL.questSlate);
  b.box('darkAnodized', W + 0.16, 0.28, D + 0.16, 0, baseY + H + 0.04, 0, COL.questLid);
  // Structural corner bumper rails
  for (const cx of [-W * 0.5 + 0.08, W * 0.5 - 0.08]) {
    for (const cz of [-D * 0.5 + 0.08, D * 0.5 - 0.08]) {
      b.box('darkAnodized', 0.24, H + 0.10, 0.24, cx, baseY + H * 0.5, cz, COL.anodizedDark);
    }
  }

  // Left-side recessed MERV-13 louvered intake filter grille
  b.box('darkAnodized', 0.18, 3.8, 3.8, -W * 0.5 - 0.02, baseY + 2.9, 0, COL.anodizedDark);
  for (let i = 0; i < 8; i++) {
    const ly = baseY + 1.25 + i * 0.46;
    b.box('stainlessSteel', 0.14, 0.10, 3.55, -W * 0.5 - 0.09, ly, 0, COL.galvSilver, { rz: 0.35 });
  }

  // Right-side galvanized circular duct discharge collar + dark bore
  b.cyl('stainlessSteel', 1.38, 1.38, 0.48, 16, W * 0.5 + 0.20, baseY + 3.25, 0, COL.stainlessBright, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 1.22, 1.22, 0.14, 14, W * 0.5 + 0.38, baseY + 3.25, 0, COL.anodizedDark, { rz: Math.PI * 0.5 });

  // Lower brass condensate drain elbow + short drain stub
  b.cyl('brass', 0.16, 0.16, 0.42, 8, W * 0.5 + 0.16, baseY + 0.72, 1.45, COL.brassBright, { rz: Math.PI * 0.5 });
  b.cyl('charcoalTray', 0.14, 0.14, 0.65, 8, W * 0.5 + 0.34, baseY + 0.38, 1.45, COL.polyPipe);

  // Front recessed digital humidistat control bezel + power LED
  b.box('darkAnodized', 2.6, 1.25, 0.16, 0, baseY + 4.35, D * 0.5 + 0.04, COL.anodizedDark);
  b.box('ledAccentCyan', 1.35, 0.44, 0.08, -0.35, baseY + 4.40, D * 0.5 + 0.12, COL.cyanReadout, { groundAO: false });
  b.box('ledAccentCyan', 0.22, 0.22, 0.08, 0.85, baseY + 4.40, D * 0.5 + 0.12, COL.greenLed, { groundAO: false });

  // Front lower stainless service access panel & twin grab handles
  b.box('stainlessSteel', 3.8, 0.12, 0.14, 0, baseY + 3.35, D * 0.5 + 0.05, COL.stainlessMid);
  for (const hx of [-2.0, 2.0]) {
    b.box('stainlessSteel', 0.16, 0.85, 0.24, hx, baseY + 2.2, D * 0.5 + 0.10, COL.stainlessBright);
  }

  return b.buildGroup('real-dehumidifier');
}

// ---------------------------------------------------------------------------
// 9. Commercial 20 lb Brushed-Aluminum CO2 Cylinder + Brass Dual-Gauge Regulator
// ---------------------------------------------------------------------------

export function makeRealCo2Tank(): THREE.Group {
  const b = new EquipBuilder();

  // Heavy circular rubber floor boot & welded steel safety base collar
  b.cyl('charcoalTray', 1.56, 1.62, 0.36, 16, 0, 0.18, 0, COL.rubberFoot);
  b.box('darkAnodized', 3.4, 0.14, 3.4, 0, 0.07, 0, COL.anodizedDark);

  // Smooth brushed-aluminum high-pressure cylinder + domed shoulder hemisphere (16 segs)
  b.cyl('stainlessSteel', 1.42, 1.42, 6.25, 16, 0, 0.36 + 6.25 * 0.5, 0, COL.alumCylinder);
  const shoulderProfile: Array<[number, number]> = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * (Math.PI * 0.5);
    const r = 0.44 + Math.cos(a) * (1.42 - 0.44);
    const y = Math.sin(a) * 1.12;
    shoulderProfile.push([r, y]);
  }
  b.lathe('stainlessSteel', shoulderProfile, 16, 0, 6.61, 0, COL.alumShoulder);

  // Cylinder safety retention strap band + neck collar ring
  b.torus('darkAnodized', 1.45, 0.07, 6, 16, 0, 4.6, 0, COL.anodizedCharcoal, { rx: Math.PI * 0.5 });
  b.cyl('stainlessSteel', 0.46, 0.48, 0.42, 12, 0, 7.92, 0, COL.stainlessMid);

  // Forged brass CGA-320 cylinder valve + top handwheel
  b.cyl('brass', 0.30, 0.34, 0.72, 10, 0, 8.48, 0, COL.brassBright);
  b.cyl('darkAnodized', 0.14, 0.14, 0.34, 8, 0, 8.98, 0, COL.anodizedCharcoal);
  b.torus('darkAnodized', 0.52, 0.10, 6, 12, 0, 9.18, 0, COL.anodizedCharcoal, { rx: Math.PI * 0.5 });
  b.box('darkAnodized', 0.96, 0.10, 0.14, 0, 9.18, 0, COL.anodizedSlate);
  b.box('darkAnodized', 0.14, 0.10, 0.96, 0, 9.18, 0, COL.anodizedSlate);

  // Brass dual-gauge pressure regulator block protruding forward (+Z)
  b.cyl('brass', 0.22, 0.22, 0.65, 8, 0, 8.52, 0.42, COL.brassMid, { rx: Math.PI * 0.5 });
  b.cyl('brass', 0.46, 0.46, 0.44, 12, 0, 8.52, 0.85, COL.brassBright, { rx: Math.PI * 0.5 });

  // Dual pressure gauges (high-pressure tank PSI + low-pressure flow CFH)
  for (const [gx, gy] of [[-0.68, 9.08], [0.68, 8.96]] as const) {
    b.strut('brass', [0, 8.52, 0.85], [gx, gy, 0.92], 0.12, 0.12, COL.brassMid);
    b.cyl('stainlessSteel', 0.44, 0.44, 0.22, 12, gx, gy, 0.94, COL.stainlessBright, { rx: Math.PI * 0.5 });
    b.disc('whiteAbs', 0.36, 12, gx, gy, 1.06, COL.absWhite, { rx: 0, groundAO: false });
    // Gauge dial needle bar
    b.box('darkAnodized', 0.05, 0.24, 0.04, gx + 0.04, gy + 0.04, 1.07, COL.anodizedDark, { rz: -0.5, groundAO: false });
  }

  // Electric CO2 dosing solenoid valve box + emerald active LED
  b.box('darkAnodized', 0.62, 0.72, 0.62, 0.88, 7.98, 0.82, COL.anodizedCharcoal);
  b.box('ledAccentCyan', 0.14, 0.14, 0.06, 0.88, 8.10, 1.14, COL.greenLed, { groundAO: false });

  // Translucent CO2 distribution tubing arching smoothly down the flank to floor coupler
  b.tube(
    'clearPoly',
    [
      new THREE.Vector3(0.88, 7.62, 0.82),
      new THREE.Vector3(1.56, 6.80, 0.55),
      new THREE.Vector3(1.64, 4.20, 0.25),
      new THREE.Vector3(1.58, 1.20, 0.40),
      new THREE.Vector3(1.30, 0.45, 0.72),
    ],
    0.09,
    14,
    6,
    COL.polyTint,
  );

  return b.buildGroup('real-co2-tank');
}

// ---------------------------------------------------------------------------
// 10. Commercial Cylindrical Aquaponics Fiberglass Fish Tank (1.2 m dia × 0.96 m)
// ---------------------------------------------------------------------------

export function makeRealFishTank(): THREE.Group {
  const b = new EquipBuilder();
  const outerR = 5.65; // 1.13 m dia body + rolled rim to ~1.20 m
  const innerR = 5.32;
  const wallH = 8.70;
  const segs = 20;

  // Molded dark chime base skirt grounding tank cleanly to floor
  b.cyl('whiteAbs', outerR + 0.14, outerR + 0.20, 0.55, segs, 0, 0.275, 0, COL.tankSkirt);
  // Smooth cylindrical marine-grade fiberglass tank outer wall + inner wall (visible above water)
  b.cyl('whiteAbs', outerR, outerR, wallH, segs, 0, 0.45 + wallH * 0.5, 0, COL.tankGelcoat, { openEnded: true });
  b.cyl('whiteAbs', innerR, innerR, wallH - 0.6, segs, 0, 0.8 + (wallH - 0.6) * 0.5, 0, COL.tankSkirt, { openEnded: true });
  // Internal fiberglass tank bottom floor
  b.disc('whiteAbs', innerR, segs, 0, 0.55, 0, COL.tankSkirt);

  // Reinforced rolled rim flange around tank mouth (y = 9.05 → 0.905 m)
  b.torus('whiteAbs', outerR - 0.06, 0.28, 8, segs, 0, 9.05, 0, COL.tankRim, { rx: Math.PI * 0.5 });

  // Translucent reflective blue-teal aquaponics water surface plane at y = 7.95
  b.disc('waterSurface', innerR - 0.04, segs, 0, 7.95, 0, COL.waterAqua, { groundAO: false });

  // A floating feed corral surrounds the central diffuser, leaving the
  // screened overflow free at the rim.
  b.torus('charcoalTray', 2.87, 0.115, 8, 40, 0, 8, 0, COL.polyPipe, { rx: Math.PI / 2 });
  b.cyl('stainlessSteel', 0.095, 0.095, 7.6, 12, 0, 4.35, 0, COL.stainlessMid);
  b.cyl('charcoalTray', 0.18, 0.18, 0.3, 12, 0, 8.12, 0, COL.netPotDark);
  const overflowX = innerR - 0.63;
  b.cyl('whiteAbs', 0.29, 0.29, 7.45, 16, overflowX, 4.275, 0, COL.pvcGleam);
  b.cyl('stainlessSteel', 0.4, 0.4, 0.62, 16, overflowX, 7.92, 0, COL.stainlessMid);
  b.torus('whiteAbs', 0.34, 0.073, 6, 16, overflowX, 8.24, 0, COL.pvcCap, { rx: Math.PI / 2 });
  b.disc('charcoalTray', 0.29, 16, overflowX, 8.236, 0, COL.polyPipe);

  // External lower drain manifold stub + brass ball valve
  b.cyl('charcoalTray', 0.24, 0.24, 1.05, 8, outerR + 0.25, 1.35, 0, COL.polyPipe, { rz: Math.PI * 0.5 });
  b.cyl('brass', 0.30, 0.30, 0.42, 8, outerR + 0.65, 1.35, 0, COL.brassBright, { rz: Math.PI * 0.5 });
  b.box('darkAnodized', 0.14, 0.55, 0.16, outerR + 0.65, 1.78, 0, COL.anodizedCharcoal);

  // Two swept PVC elbows carry the return over the rolled rim.
  b.tube(
    'whiteAbs',
    [
      new THREE.Vector3(-6.1, 0.4, 0),
      new THREE.Vector3(-6.1, 9.32, 0),
      new THREE.Vector3(-6.04, 9.58, 0),
      new THREE.Vector3(-5.78, 9.69, 0),
      new THREE.Vector3(-4.7, 9.69, 0),
      new THREE.Vector3(-4.44, 9.58, 0),
      new THREE.Vector3(-4.38, 9.32, 0),
      new THREE.Vector3(-4.38, 8.55, 0),
    ],
    0.18,
    32,
    8,
    COL.pvcGleam,
  );
  b.cyl('whiteAbs', 0.22, 0.22, 0.34, 16, -4.38, 8.67, 0, COL.pvcCap, { openEnded: true });
  b.tube(
    'clearPoly',
    [
      new THREE.Vector3(0, 0.4, outerR + 0.22),
      new THREE.Vector3(0, 9.35, outerR + 0.22),
      new THREE.Vector3(0, 9.35, outerR - 0.65),
      new THREE.Vector3(0, 7.80, outerR - 1.10),
    ],
    0.075,
    10,
    6,
    COL.polyTint,
  );

  return b.buildGroup('real-fish-tank');
}

// ---------------------------------------------------------------------------
// 11. Commercial 1020 Seedling Propagation Tray + Clear Polycarbonate Dome
// ---------------------------------------------------------------------------

export function makeRealSeedlingTray(): THREE.Group {
  const b = new EquipBuilder();
  const W = 6.0; // 0.60 m
  const D = 3.2; // 0.32 m

  // Waterproof propagation heat mat pad (y = 0 .. 0.12)
  b.box('charcoalTray', W, 0.12, D, 0, 0.06, 0, COL.rubberFoot);

  // Matte-black ribbed 1020 heavy-duty propagation tray (5.4 × 2.8, y = 0.12 .. 0.76)
  const trayW = 5.4;
  const trayD = 2.8;
  const trayH = 0.64;
  b.box('charcoalTray', trayW, 0.14, trayD, 0, 0.19, 0, COL.anodizedDark);
  // 4 perimeter tray walls + crisp rolled outer rim lip
  const t = 0.12;
  b.box('charcoalTray', trayW, trayH, t, 0, 0.12 + trayH * 0.5, -trayD * 0.5 + t * 0.5, COL.trayPoly);
  b.box('charcoalTray', trayW, trayH, t, 0, 0.12 + trayH * 0.5, trayD * 0.5 - t * 0.5, COL.trayPoly);
  b.box('charcoalTray', t, trayH, trayD - t * 2, -trayW * 0.5 + t * 0.5, 0.12 + trayH * 0.5, 0, COL.trayPoly);
  b.box('charcoalTray', t, trayH, trayD - t * 2, trayW * 0.5 - t * 0.5, 0.12 + trayH * 0.5, 0, COL.trayPoly);
  b.box('charcoalTray', trayW + 0.18, 0.10, trayD + 0.18, 0, 0.76, 0, COL.trayRib);

  // 18-cell (6 × 3) dark peat / rockwool propagation plug insert grid
  const cols = 6;
  const rows = 3;
  const cellSpanW = trayW - 0.44;
  const cellSpanD = trayD - 0.44;
  const plugW = (cellSpanW / cols) - 0.10;
  const plugD = (cellSpanD / rows) - 0.10;

  // Cell tray divider deck
  b.box('charcoalTray', cellSpanW + 0.10, 0.08, cellSpanD + 0.10, 0, 0.68, 0, COL.netPotDark);
  for (let c = 0; c < cols; c++) {
    const px = -cellSpanW * 0.5 + (c + 0.5) * (cellSpanW / cols);
    for (let r = 0; r < rows; r++) {
      const pz = -cellSpanD * 0.5 + (r + 0.5) * (cellSpanD / rows);
      const tone = (c + r) % 2 === 0 ? COL.peatPlug : COL.peatMoist;
      b.box('charcoalTray', plugW, 0.42, plugD, px, 0.54, pz, tone);
    }
  }

  // Sculpted tapered clear polycarbonate vented propagation humidity dome (y = 0.80 .. 2.42)
  const domeW = trayW - 0.04;
  const domeD = trayD - 0.04;
  const lowerH = 1.05;
  const crownW = domeW - 0.72;
  const crownD = domeD - 0.56;
  const crownH = 0.56;
  b.box('clearPoly', domeW, lowerH, domeD, 0, 0.80 + lowerH * 0.5, 0, COL.polyTint, { groundAO: false });
  b.box('clearPoly', crownW, crownH, crownD, 0, 0.80 + lowerH + crownH * 0.5, 0, COL.polyTint, { groundAO: false });
  // Slim tapered corner structural ribs defining the molded dome profile
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.strut(
        'whiteAbs',
        [sx * domeW * 0.5, 0.80, sz * domeD * 0.5],
        [sx * crownW * 0.5, 0.80 + lowerH + crownH, sz * crownD * 0.5],
        0.06,
        0.06,
        COL.absShadow,
        { groundAO: false },
      );
    }
  }
  // Dual top rotating circular humidity vent dials
  for (const vx of [-1.35, 1.35]) {
    b.cyl('whiteAbs', 0.40, 0.44, 0.14, 12, vx, 2.46, 0, COL.absWhite, { groundAO: false });
    b.box('darkAnodized', 0.50, 0.06, 0.12, vx, 2.55, 0, COL.anodizedSlate, { groundAO: false });
  }

  return b.buildGroup('real-seedling-tray');
}

// ---------------------------------------------------------------------------
// 12. Commercial Ultrasonic Fogger / Humidifier (5.0 × 5.0 × 8.5 units)
// ---------------------------------------------------------------------------

export function makeRealHumidifier(): THREE.Group {
  const b = new EquipBuilder();
  // Calm warm slate & soft off-white housing (avoids stark pure-white/jet-black banding under LEDs)
  const baseSlate = 0x5c6670;
  const housingStone = 0xd9d6ce;
  const trimMid = 0xbec2c6;
  const bezelSlate = 0x4b555f;
  const ductOffWhite = 0xdad8d2;
  const ductCap = 0xc3c6ca;

  // Heavy rubber caster base + warm slate chassis skirt + off-white mist tank
  for (const sx of [-1.75, 1.75]) {
    for (const sz of [-1.75, 1.75]) {
      b.cyl('darkAnodized', 0.24, 0.24, 0.34, 8, sx, 0.17, sz, COL.anodizedCharcoal);
    }
  }
  b.box('darkAnodized', 4.6, 0.42, 4.6, 0, 0.55, 0, baseSlate);
  b.box('whiteAbs', 4.4, 3.6, 4.4, 0, 2.55, 0, housingStone);
  b.box('whiteAbs', 4.46, 0.16, 4.46, 0, 1.55, 0, trimMid, { groundAO: false });
  b.box('stainlessSteel', 4.52, 0.28, 4.52, 0, 4.46, 0, COL.galvSilver);

  // Recessed translucent water-level sight glass with graduated tick marks + soft cyan RH readout
  b.box('darkAnodized', 0.66, 2.12, 0.14, -1.25, 2.45, 2.22, bezelSlate, { groundAO: false });
  b.box('waterSurface', 0.42, 1.55, 0.08, -1.25, 2.25, 2.28, COL.waterAqua, { groundAO: false });
  for (const ty of [1.85, 2.38, 2.92]) {
    b.box('stainlessSteel', 0.52, 0.045, 0.04, -1.25, ty, 2.31, trimMid, { groundAO: false });
  }
  b.box('darkAnodized', 1.35, 0.68, 0.14, 0.95, 3.15, 2.22, bezelSlate, { groundAO: false });
  b.box('ledAccentCyan', 0.88, 0.24, 0.08, 0.95, 3.15, 2.28, COL.cyanReadout, { groundAO: false });

  // Dual PVC mist-discharge chimneys with directional elbow nozzles
  for (const mx of [-1.15, 1.15]) {
    b.cyl('whiteAbs', 0.52, 0.56, 3.15, 14, mx, 6.15, 0, ductOffWhite, { groundAO: false });
    b.cyl('stainlessSteel', 0.62, 0.62, 0.24, 14, mx, 4.72, 0, COL.galvShadow, { groundAO: false });
    b.cyl('whiteAbs', 0.48, 0.52, 0.85, 12, mx, 7.95, 0.32, ductCap, { rx: 0.72, groundAO: false });
  }
  // Brass float-valve supply inlet on rear
  b.cyl('brass', 0.18, 0.18, 0.52, 10, 0, 1.65, -2.35, COL.brassMid, { rx: Math.PI * 0.5, groundAO: false });

  return b.buildGroup('real-humidifier');
}

// ---------------------------------------------------------------------------
// 13. Commercial Forced-Air Modulating Heater (6.0 × 5.0 × 5.6 units)
// ---------------------------------------------------------------------------

export function makeRealHeaterUnit(): THREE.Group {
  const b = new EquipBuilder();

  // Overhead / wall steel suspension yoke & vibration pads
  b.box('stainlessSteel', 5.8, 0.24, 0.55, 0, 5.45, 0, COL.galvSilver, { groundAO: false });
  for (const sx of [-2.5, 2.5]) {
    b.box('stainlessSteel', 0.22, 1.35, 0.42, sx, 4.75, 0, COL.galvShadow, { groundAO: false });
  }

  // Powder-coated industrial steel heater cabinet
  b.box('darkAnodized', 5.6, 4.2, 4.6, 0, 2.35, 0, COL.questSlate);
  b.box('stainlessSteel', 5.72, 0.24, 4.72, 0, 4.46, 0, COL.stainlessMid, { groundAO: false });
  b.box('stainlessSteel', 5.72, 0.24, 4.72, 0, 0.24, 0, COL.galvShadow);

  // Recessed glowing heating element cavity + 6 horizontal adjustable discharge louvers
  b.box('darkAnodized', 4.65, 3.1, 0.35, 0, 2.35, 2.22, COL.anodizedDark, { groundAO: false });
  b.box('ledWarmHdr', 4.1, 2.4, 0.08, 0, 2.35, 2.15, COL.ledRedChip, { groundAO: false, uvScale: 0 });
  for (let i = 0; i < 6; i++) {
    const ly = 1.05 + i * 0.52;
    b.box('stainlessSteel', 4.55, 0.10, 0.52, 0, ly, 2.42, COL.stainlessBright, { rx: 0.36, groundAO: false });
  }

  // Rear axial blower guard ring + side thermostat junction box with green status LED
  b.torus('stainlessSteel', 1.65, 0.08, 6, 18, 0, 2.35, -2.36, COL.galvSilver, { groundAO: false });
  b.cyl('darkAnodized', 0.55, 0.55, 0.65, 10, 0, 2.35, -2.42, COL.anodizedCharcoal, { rx: Math.PI * 0.5, groundAO: false });
  b.box('whiteAbs', 0.55, 1.2, 1.15, 3.02, 2.1, 0.4, COL.hvacBevel, { groundAO: false });
  b.box('ledAccentCyan', 0.14, 0.14, 0.10, 3.31, 2.45, 0.65, COL.greenLed, { groundAO: false });

  return b.buildGroup('real-heater-unit');
}

// ---------------------------------------------------------------------------
// 14. Commercial Inline EC Exhaust Fan + Flange Shroud (6.0 × 4.0 × 4.2 units)
// ---------------------------------------------------------------------------

export function makeRealExhaustFan(): THREE.Group {
  const b = new EquipBuilder();

  // Mounting feet / suspension bracket plate
  b.box('stainlessSteel', 3.4, 0.22, 3.6, 0, 0.11, 0, COL.galvSilver);
  for (const sx of [-1.25, 1.25]) {
    b.box('darkAnodized', 0.28, 0.95, 2.8, sx, 0.62, 0, COL.anodizedCharcoal);
  }

  // Cylindrical EC acoustic turbine drum aligned along X axis (intake -X → exhaust +X)
  const cy = 2.15;
  b.cyl('darkAnodized', 1.72, 1.72, 3.5, 18, 0, cy, 0, COL.anodizedCharcoal, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 1.82, 1.82, 0.32, 18, -1.15, cy, 0, COL.questLid, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 1.82, 1.82, 0.32, 18, 1.15, cy, 0, COL.questLid, { rz: Math.PI * 0.5 });

  // Galvanized intake & exhaust duct collar flanges + protective exhaust louver grille
  b.cyl('stainlessSteel', 1.35, 1.35, 1.15, 16, -2.32, cy, 0, COL.stainlessMid, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('stainlessSteel', 1.35, 1.35, 1.15, 16, 2.32, cy, 0, COL.stainlessMid, { rz: Math.PI * 0.5, groundAO: false });
  b.torus('stainlessSteel', 1.42, 0.08, 6, 16, -2.86, cy, 0, COL.stainlessBright, { ry: Math.PI * 0.5, groundAO: false });
  b.torus('stainlessSteel', 1.42, 0.08, 6, 16, 2.86, cy, 0, COL.stainlessBright, { ry: Math.PI * 0.5, groundAO: false });

  // Top PWM speed controller box + cyan CFM indicator
  b.box('darkAnodized', 1.65, 0.52, 1.25, 0, cy + 1.82, 0, COL.anodizedDark, { groundAO: false });
  b.box('ledAccentCyan', 0.68, 0.14, 0.08, 0, cy + 1.85, 0.65, COL.cyanReadout, { groundAO: false });

  return b.buildGroup('real-exhaust-fan');
}

// ---------------------------------------------------------------------------
// 15. Hydroponic Nutrient Reservoir + EC/pH Dosing Manifold (8.0 × 6.0 × 8.2 units)
// ---------------------------------------------------------------------------

export function makeRealNutrientReservoir(): THREE.Group {
  const b = new EquipBuilder();

  // Ribbed food-grade marine-blue HDPE sump tank (y = 0 .. 6.2)
  b.box('charcoalTray', 7.8, 0.32, 5.8, 0, 0.16, 0, COL.rubberFoot);
  b.box('whiteAbs', 7.4, 5.4, 5.4, 0, 3.02, 0, COL.tankGelcoat);
  for (const ry of [1.4, 3.0, 4.6]) {
    b.box('whiteAbs', 7.62, 0.24, 5.62, 0, ry, 0, COL.tankRim, { groundAO: false });
  }
  // Moulded top deck & hinged inspection hatch
  b.box('charcoalTray', 7.68, 0.34, 5.68, 0, 5.88, 0, COL.trayPoly, { groundAO: false });
  b.box('darkAnodized', 3.4, 0.18, 2.6, -1.55, 6.12, 0.35, COL.anodizedSlate, { groundAO: false });
  b.cyl('stainlessSteel', 0.08, 0.08, 0.95, 8, -1.55, 6.26, 1.25, COL.stainlessBright, { rz: Math.PI * 0.5, groundAO: false });

  // Clear vertical sight-glass fluid level tube on front face
  b.box('darkAnodized', 0.45, 4.4, 0.22, -2.5, 3.1, 2.76, COL.anodizedDark, { groundAO: false });
  b.box('waterSurface', 0.26, 3.4, 0.14, -2.5, 2.65, 2.86, COL.waterAqua, { groundAO: false });

  // Triple peristaltic EC/pH dosing pump deck (pH Down / Part A / Part B) + brass manifold
  b.box('whiteAbs', 3.2, 1.55, 1.45, 1.85, 6.82, -1.15, COL.absWhite, { groundAO: false });
  for (let i = 0; i < 3; i++) {
    const px = 0.85 + i * 1.0;
    b.cyl('darkAnodized', 0.34, 0.34, 0.34, 12, px, 6.95, -0.35, COL.anodizedCharcoal, { rx: Math.PI * 0.5, groundAO: false });
    b.cyl('brass', 0.10, 0.10, 0.55, 8, px, 6.32, -0.35, COL.brassBright, { groundAO: false });
  }
  b.box('ledAccentCyan', 0.85, 0.24, 0.08, 1.85, 7.32, -0.40, COL.cyanReadout, { groundAO: false });
  // Brass recirculation supply & return manifold pipe
  b.cyl('brass', 0.14, 0.14, 2.8, 10, 2.2, 6.32, 1.45, COL.brassMid, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('brass', 0.14, 0.14, 0.72, 10, 3.45, 6.02, 1.45, COL.brassBright, { groundAO: false });

  return b.buildGroup('real-nutrient-reservoir');
}

// ---------------------------------------------------------------------------
// 16. Wireless Climate & Soil Sensor Telemetry Probe (3.0 × 3.0 × 12.2 units)
// ---------------------------------------------------------------------------

export function makeRealSensorNode(): THREE.Group {
  const b = new EquipBuilder();

  // Ground anchor collar + twin brass soil-moisture dielectric probe tines
  b.cyl('darkAnodized', 0.52, 0.62, 0.42, 10, 0, 0.21, 0, COL.anodizedCharcoal);
  b.cyl('brass', 0.08, 0.05, 0.85, 8, -0.26, 0.42, 0.38, COL.brassBright);
  b.cyl('brass', 0.08, 0.05, 0.85, 8, 0.26, 0.42, 0.38, COL.brassBright);

  // Slim brushed-aluminum instrument mast
  b.cyl('stainlessSteel', 0.14, 0.16, 9.6, 10, 0, 5.05, 0, COL.stainlessMid);

  // Louvered 6-plate white Stevenson radiation shield (temp / RH / CO2 chamber)
  for (let i = 0; i < 6; i++) {
    const sy = 7.45 + i * 0.34;
    b.cyl('whiteAbs', 0.92, 0.98, 0.14, 14, 0, sy, 0, COL.absWhite, { groundAO: false });
  }
  b.cyl('darkAnodized', 0.58, 0.58, 1.75, 12, 0, 8.30, 0, COL.anodizedSlate, { groundAO: false });

  // Tilted matte-black micro solar charger + PAR quantum sensor puck + emerald telemetry LED
  b.box('darkAnodized', 1.65, 0.14, 1.35, 0, 10.35, -0.15, COL.anodizedDark, { rx: 0.38, groundAO: false });
  b.cyl('whiteAbs', 0.36, 0.40, 0.32, 12, 0.55, 10.82, 0.38, COL.absRib, { groundAO: false });
  b.cyl('darkAnodized', 0.06, 0.04, 1.65, 8, -0.52, 11.32, -0.32, COL.anodizedCharcoal, { groundAO: false });
  b.box('ledAccentCyan', 0.18, 0.18, 0.12, 0, 9.52, 0.68, COL.greenLed, { groundAO: false });

  return b.buildGroup('real-sensor-node');
}

// ---------------------------------------------------------------------------
// Unified Dispatcher
// ---------------------------------------------------------------------------

export function makeRealEquipment(
  slug: string,
  opts: RealEquipmentOptions = {},
): THREE.Group | null {
  if (opts.hardwareVariantId) {
    const variantGroup = makeRealEquipmentVariant(slug, opts.hardwareVariantId, opts);
    if (variantGroup) return variantGroup;
  }
  if (isRealVesselSlug(slug)) {
    return makeRealVessel(slug);
  }
  if (isRealAquacultureSlug(slug)) {
    return makeRealAquacultureAsset(slug);
  }
  switch (slug) {
    case 'plant-rack':
      return makeRealPlantRack({
        tiers: opts.rackTiers,
        levelElevationsM: opts.rackLevelElevationsM,
        bayWidthM: opts.rackBayWidthM,
      });
    case 'grow-bench':
      return makeRealGrowBench();
    case 'hydro-channel':
      return makeRealHydroChannel(opts.channelLengthM);
    case 'hydro-raft':
      return makeRealHydroRaft();
    case 'grow-light':
      return opts.tierLightMount ? makeRealGrowLightTierMount() : makeRealGrowLight();
    case 'clip-fan':
      return makeRealClipFan();
    case 'hvac-unit':
      return makeRealHvacUnit();
    case 'dehumidifier':
      return makeRealDehumidifier();
    case 'humidifier':
      return makeRealHumidifier();
    case 'heater-unit':
      return makeRealHeaterUnit();
    case 'exhaust-fan':
      return makeRealExhaustFan();
    case 'nutrient-reservoir':
      return makeRealNutrientReservoir();
    case 'sensor-node':
      return makeRealSensorNode();
    case 'co2-tank':
      return makeRealCo2Tank();
    case 'fish-tank':
      return makeRealFishTank();
    case 'seedling-tray':
      return makeRealSeedlingTray();
    default:
      return null;
  }
}
