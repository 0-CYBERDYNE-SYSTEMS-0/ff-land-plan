/**
 * Photoreal PBR 3D plantable vessel templates (`fabric-pot`, `living-soil-bed`,
 * `rdwc-bucket`) at 10 cm = 1 unit, horizontally centered at `(0, 0)` and
 * grounded cleanly at `y = 0`.
 *
 * 100% deterministic (zero `Math.random`) and 100% Node/Vitest-safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import { createPbrMaterial } from '@/three/pbrAssets';
import { getRealEquipmentMaterials } from '@/three/realEquipment';

export const REAL_VESSEL_SLUGS: ReadonlySet<string> = new Set([
  'fabric-pot',
  'living-soil-bed',
  'rdwc-bucket',
]);

export function isRealVesselSlug(slug: string): boolean {
  return REAL_VESSEL_SLUGS.has(slug);
}

type VesselMatKey =
  | 'fabric'
  | 'soil'
  | 'mulch'
  | 'stainlessSteel'
  | 'darkAnodized'
  | 'brass'
  | 'clearPoly'
  | 'clayPebbles';

let vesselMaterials: Record<VesselMatKey, THREE.Material> | null = null;

function getVesselMaterials(): Record<VesselMatKey, THREE.Material> {
  if (vesselMaterials) return vesselMaterials;
  const equip = getRealEquipmentMaterials();

  const fabric = createPbrMaterial('fabric', {
    repeatX: 2,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.0,
    normalScale: 0.65,
    envMapIntensity: 0.35,
  });
  fabric.vertexColors = true;
  fabric.userData = { ...fabric.userData, photoreal: true, matKey: 'vessel:fabric' };

  const soil = createPbrMaterial('soil', {
    repeatX: 1,
    repeatY: 1,
    color: 0xffffff,
    roughness: 0.95,
    metalness: 0.0,
    normalScale: 0.72,
    envMapIntensity: 0.25,
  });
  soil.vertexColors = true;
  soil.userData = { ...soil.userData, photoreal: true, matKey: 'vessel:soil' };

  const mulch = createPbrMaterial('mulch', {
    repeatX: 2,
    repeatY: 2,
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.0,
    normalScale: 0.68,
    envMapIntensity: 0.3,
  });
  mulch.vertexColors = true;
  mulch.userData = { ...mulch.userData, photoreal: true, matKey: 'vessel:mulch' };

  const clayPebbles = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.78,
    metalness: 0.04,
    envMapIntensity: 0.4,
    vertexColors: true,
  });
  clayPebbles.userData = { photoreal: true, matKey: 'vessel:clayPebbles' };

  vesselMaterials = {
    fabric,
    soil,
    mulch,
    stainlessSteel: equip.stainlessSteel,
    darkAnodized: equip.darkAnodized,
    brass: equip.brass,
    clearPoly: equip.clearPoly,
    clayPebbles,
  };
  return vesselMaterials;
}

const COL = {
  fabricCharcoal: 0x3a3735,
  fabricRim: 0x2c2a29,
  webbing: 0x1d1d1f,
  humusRich: 0x3e2d20,
  humusTop: 0x4b3626,
  strawGold: 0xc29e59,
  strawEdge: 0xaa8646,
  galvSilver: 0xc8d0d8,
  bucketBlack: 0x22272d,
  bucketRib: 0x2d343d,
  pvcDark: 0x333b44,
  brassFitting: 0xd1a749,
  hydroton: 0x8b4c30,
  hydrotonDark: 0x6e3a23,
  airlineBlue: 0x5ca4d6,
};

const tmpColor = new THREE.Color();

function normalizeGeo(src: THREE.BufferGeometry, colorHex: number): THREE.BufferGeometry {
  const geo = src.index ? src.toNonIndexed() : src.clone();
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  tmpColor.setHex(colorHex);
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const ao = y < 1.2 ? 0.88 + 0.12 * Math.max(0, y / 1.2) : 1.0;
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

class VesselBuilder {
  private buckets = new Map<VesselMatKey, THREE.BufferGeometry[]>();

  private push(matKey: VesselMatKey, geo: THREE.BufferGeometry): void {
    let list = this.buckets.get(matKey);
    if (!list) {
      list = [];
      this.buckets.set(matKey, list);
    }
    list.push(geo);
  }

  box(
    matKey: VesselMatKey,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number } = {},
  ): void {
    const raw = new THREE.BoxGeometry(w, h, d);
    if (opts.rx || opts.ry || opts.rz) {
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    raw.translate(cx, cy, cz);
    this.push(matKey, normalizeGeo(raw, colorHex));
    raw.dispose();
  }

  cyl(
    matKey: VesselMatKey,
    rTop: number,
    rBot: number,
    len: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; openEnded?: boolean } = {},
  ): void {
    const raw = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, opts.openEnded ?? false);
    if (opts.rx || opts.ry || opts.rz) {
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    raw.translate(cx, cy, cz);
    this.push(matKey, normalizeGeo(raw, colorHex));
    raw.dispose();
  }

  torus(
    matKey: VesselMatKey,
    radius: number,
    tubeRadius: number,
    radialSegs: number,
    tubularSegs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; arc?: number } = {},
  ): void {
    const raw = new THREE.TorusGeometry(radius, tubeRadius, radialSegs, tubularSegs, opts.arc);
    if (opts.rx || opts.ry || opts.rz) {
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    raw.translate(cx, cy, cz);
    this.push(matKey, normalizeGeo(raw, colorHex));
    raw.dispose();
  }

  tube(
    matKey: VesselMatKey,
    pts: THREE.Vector3[],
    radius: number,
    tubularSegs: number,
    radialSegs: number,
    colorHex: number,
  ): void {
    const raw = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25),
      tubularSegs,
      radius,
      radialSegs,
      false,
    );
    this.push(matKey, normalizeGeo(raw, colorHex));
    raw.dispose();
  }

  disc(
    matKey: VesselMatKey,
    radius: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
  ): void {
    const raw = new THREE.CircleGeometry(radius, segs);
    raw.rotateX(-Math.PI * 0.5);
    raw.translate(cx, cy, cz);
    this.push(matKey, normalizeGeo(raw, colorHex));
    raw.dispose();
  }

  buildGroup(name: string, slug: string): THREE.Group {
    const mats = getVesselMaterials();
    const grp = new THREE.Group();
    grp.name = name;
    grp.userData = { photoreal: true, vesselSlug: slug };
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
      const opaque = matKey !== 'clearPoly';
      mesh.castShadow = opaque;
      mesh.receiveShadow = opaque;
      grp.add(mesh);
    }
    const bbox = new THREE.Box3().setFromObject(grp);
    if (Number.isFinite(bbox.min.y) && Math.abs(bbox.min.y) > 1e-4) {
      grp.position.y -= bbox.min.y;
    }
    return grp;
  }
}

function buildFabricPot(): THREE.Group {
  const b = new VesselBuilder();
  // Rigid rooftop/indoor drainage saucer tray + pot-elevator standoffs protecting deck membrane
  b.cyl('darkAnodized', 2.52, 2.42, 0.24, 22, 0, 0.12, 0, COL.bucketBlack);
  b.torus('darkAnodized', 2.48, 0.08, 6, 22, 0, 0.25, 0, COL.bucketRib, { rx: Math.PI * 0.5 });
  // Breathable dark-charcoal geotextile pot cylinder (5.0 × 5.0 × 3.8 units) seated inside saucer
  b.cyl('fabric', 2.32, 2.18, 3.35, 22, 0, 1.88, 0, COL.fabricCharcoal);
  // Rolled double-stitched fabric top rim collar + upper fold crease
  b.torus('fabric', 2.30, 0.16, 8, 22, 0, 3.52, 0, COL.fabricRim, { rx: Math.PI * 0.5 });
  b.torus('darkAnodized', 2.31, 0.035, 6, 22, 0, 3.18, 0, COL.webbing, { rx: Math.PI * 0.5 });
  // Stitched vertical side seam ribs + webbing handles on opposing sides
  for (const sx of [-1, 1]) {
    b.box('darkAnodized', 0.12, 3.20, 0.24, sx * 2.24, 1.80, 0, COL.webbing);
    b.torus('darkAnodized', 0.44, 0.08, 6, 12, sx * 2.42, 2.98, 0, COL.webbing, {
      ry: Math.PI * 0.5,
      arc: Math.PI,
    });
  }
  // Rich dark humus living-soil top disc + straw mulch ring & drip emitter ring nestled inside rim
  b.disc('soil', 2.22, 22, 0, 3.34, 0, COL.humusRich);
  b.torus('mulch', 1.72, 0.34, 6, 20, 0, 3.36, 0, COL.strawGold, { rx: Math.PI * 0.5 });
  b.cyl('soil', 1.48, 1.72, 0.16, 20, 0, 3.38, 0, COL.humusTop);
  b.torus('darkAnodized', 1.56, 0.055, 6, 18, 0, 3.45, 0, COL.webbing, { rx: Math.PI * 0.5 });
  return b.buildGroup('real-vessel:fabric-pot', 'fabric-pot');
}

function buildLivingSoilBed(): THREE.Group {
  const b = new VesselBuilder();
  const W = 12.2;
  const H = 4.4;
  const half = W * 0.5;
  const wallT = 0.28;

  // Breathable geotextile liner walls framing the 4×4 no-till bed
  b.box('fabric', W, H, wallT, 0, H * 0.5, -half + wallT * 0.5, COL.fabricCharcoal);
  b.box('fabric', W, H, wallT, 0, H * 0.5, half - wallT * 0.5, COL.fabricCharcoal);
  b.box('fabric', wallT, H, W - wallT * 2, -half + wallT * 0.5, H * 0.5, 0, COL.fabricCharcoal);
  b.box('fabric', wallT, H, W - wallT * 2, half - wallT * 0.5, H * 0.5, 0, COL.fabricCharcoal);

  // Galvanized tubular top/bottom frame rails + 4 corner vertical posts & gusset brackets
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (half + 0.05);
      const pz = sz * (half + 0.05);
      b.cyl('stainlessSteel', 0.22, 0.22, H + 0.25, 10, px, (H + 0.25) * 0.5, pz, COL.galvSilver);
      b.box('stainlessSteel', 0.62, 0.52, 0.62, px - sx * 0.18, H - 0.35, pz - sz * 0.18, COL.galvSilver);
      b.box('stainlessSteel', 0.62, 0.52, 0.62, px - sx * 0.18, 0.45, pz - sz * 0.18, COL.galvSilver);
    }
  }
  for (const fy of [0.22, H - 0.08]) {
    for (const s of [-1, 1]) {
      b.cyl('stainlessSteel', 0.14, 0.14, W + 0.1, 10, 0, fy, s * (half + 0.05), COL.galvSilver, { rz: Math.PI * 0.5 });
      b.cyl('stainlessSteel', 0.14, 0.14, W + 0.1, 10, s * (half + 0.05), fy, 0, COL.galvSilver, { rx: Math.PI * 0.5 });
    }
  }

  // Deep humus soil bed slab + raised golden straw mulch collar + perimeter drip ring
  b.box('soil', W - wallT * 2, H - 0.45, W - wallT * 2, 0, (H - 0.45) * 0.5, 0, COL.humusRich);
  const inner = W - wallT * 2 - 0.3;
  const collarT = 1.65;
  b.box('mulch', inner, 0.22, collarT, 0, H - 0.38, -inner * 0.5 + collarT * 0.5, COL.strawGold);
  b.box('mulch', inner, 0.22, collarT, 0, H - 0.38, inner * 0.5 - collarT * 0.5, COL.strawGold);
  b.box('mulch', collarT, 0.22, inner - collarT * 2, -inner * 0.5 + collarT * 0.5, H - 0.38, 0, COL.strawEdge);
  b.box('mulch', collarT, 0.22, inner - collarT * 2, inner * 0.5 - collarT * 0.5, H - 0.38, 0, COL.strawEdge);
  // Central dark humus planting zone exposed cleanly inside straw collar
  b.box('soil', inner - collarT * 2 + 0.1, 0.24, inner - collarT * 2 + 0.1, 0, H - 0.37, 0, COL.humusTop);

  // Dark poly perimeter drip irrigation ring + Blumat emitter tees + brass feeder valve
  b.torus('darkAnodized', 3.45, 0.09, 6, 26, 0, H - 0.22, 0, COL.webbing, { rx: Math.PI * 0.5 });
  b.cyl('brass', 0.14, 0.14, 1.45, 8, -4.15, H - 0.22, 0, COL.brassFitting, { rz: Math.PI * 0.5 });
  b.box('brass', 0.32, 0.18, 0.16, -4.72, H - 0.04, 0, COL.brassFitting);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI * 2) / 6;
    b.cyl('darkAnodized', 0.07, 0.07, 0.42, 6, Math.cos(a) * 3.1, H - 0.28, Math.sin(a) * 3.1, COL.pvcDark);
  }

  // Authentic SCROG (Screen of Green) trellis uprights & 4x4 elastic netting ~26 cm above soil
  const scrogH = H + 2.85;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (half + 0.05);
      const pz = sz * (half + 0.05);
      b.cyl('stainlessSteel', 0.14, 0.14, 3.05, 8, px, H + 1.42, pz, COL.galvSilver);
      b.box('darkAnodized', 0.34, 0.22, 0.34, px, scrogH, pz, COL.webbing);
    }
  }
  const gridSpan = W + 0.06;
  const gridLines = 5;
  for (let i = 0; i < gridLines; i++) {
    const off = -half + (i / (gridLines - 1)) * W;
    b.box('darkAnodized', gridSpan, 0.045, 0.045, 0, scrogH, off, COL.fabricRim);
    b.box('darkAnodized', 0.045, 0.045, gridSpan, off, scrogH, 0, COL.fabricRim);
  }

  return b.buildGroup('real-vessel:living-soil-bed', 'living-soil-bed');
}

function buildRdwcBucket(): THREE.Group {
  const b = new VesselBuilder();
  // Black 5-gal tapered cylindrical culture bucket (y = 0 .. 3.7)
  b.cyl('darkAnodized', 1.62, 1.42, 3.65, 22, 0, 1.825, 0, COL.bucketBlack);
  // Reinforcing upper bucket stiffening rings
  for (const ry of [2.95, 3.35, 3.64]) {
    b.torus('darkAnodized', 1.64, 0.08, 6, 22, 0, ry, 0, COL.bucketRib, { rx: Math.PI * 0.5 });
  }
  // Net-pot basket lid collar filled with terracotta hydroton expanded clay pebbles
  b.cyl('darkAnodized', 1.68, 1.68, 0.26, 22, 0, 3.78, 0, COL.pvcDark);
  b.cyl('darkAnodized', 1.05, 1.05, 0.30, 18, 0, 3.82, 0, COL.bucketBlack);
  b.disc('clayPebbles', 0.96, 18, 0, 3.98, 0, COL.hydroton);
  // Deterministic pebble nodules across net pot face for unmistakable texture read
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    const r = i % 2 === 0 ? 0.42 : 0.72;
    b.cyl(
      'clayPebbles',
      0.13,
      0.15,
      0.14,
      8,
      Math.cos(a) * r,
      4.02,
      Math.sin(a) * r,
      i % 3 === 0 ? COL.hydrotonDark : COL.hydroton,
    );
  }
  // Opposed 2" Schedule-80 black PVC bulkhead unions & recirculation manifold stubs (-X and +X)
  for (const sx of [-1, 1]) {
    b.cyl('darkAnodized', 0.36, 0.36, 0.48, 12, sx * 1.60, 0.85, 0, COL.pvcDark, { rz: Math.PI * 0.5 });
    b.torus('darkAnodized', 0.38, 0.07, 6, 12, sx * 1.84, 0.85, 0, COL.bucketRib, { ry: Math.PI * 0.5 });
    b.cyl('darkAnodized', 0.26, 0.26, 0.98, 12, sx * 2.10, 0.85, 0, COL.bucketRib, { rz: Math.PI * 0.5 });
    b.cyl('brass', 0.30, 0.30, 0.16, 12, sx * 1.78, 0.85, 0, COL.brassFitting, { rz: Math.PI * 0.5 });
  }
  // Front translucent water-level sight gauge tube + rubber elbow grommet
  b.cyl('darkAnodized', 0.14, 0.14, 0.32, 8, 0, 0.65, 1.56, COL.webbing, { rx: Math.PI * 0.5 });
  b.cyl('clearPoly', 0.09, 0.09, 2.35, 10, 0, 1.85, 1.74, COL.airlineBlue);
  b.cyl('darkAnodized', 0.12, 0.12, 0.18, 8, 0, 3.05, 1.72, COL.webbing);
  // Translucent blue airline tubing curving into top rubber grommet + inline check valve
  b.cyl('darkAnodized', 0.14, 0.14, 0.18, 10, 0, 3.92, 1.32, COL.webbing);
  b.tube(
    'clearPoly',
    [
      new THREE.Vector3(0, 3.95, 1.32),
      new THREE.Vector3(0.32, 4.42, 1.68),
      new THREE.Vector3(0.88, 3.65, 2.05),
      new THREE.Vector3(1.15, 1.15, 2.15),
    ],
    0.075,
    12,
    8,
    COL.airlineBlue,
  );
  return b.buildGroup('real-vessel:rdwc-bucket', 'rdwc-bucket');
}

export function makeRealVessel(slug: string): THREE.Group | null {
  switch (slug) {
    case 'fabric-pot':
      return buildFabricPot();
    case 'living-soil-bed':
      return buildLivingSoilBed();
    case 'rdwc-bucket':
      return buildRdwcBucket();
    default:
      return null;
  }
}
