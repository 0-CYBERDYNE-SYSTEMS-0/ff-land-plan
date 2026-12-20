/**
 * Brand-neutral photoreal PBR 3D equipment variant templates for World3D.
 *
 * Contract:
 *  - Authored at 10 cm = 1 unit (`VOXEL_SIZE_M = 0.1`), horizontally centered
 *    at `(x = 0, z = 0)`, and grounded cleanly at `y = 0`.
 *  - Uses `getRealEquipmentMaterials()` from `@/three/realEquipment` so every
 *    material is tagged `userData.photoreal = true` and shares the curated CEA
 *    PBR palette.
 *  - 100% deterministic (zero `Math.random`) and 100% Node/Vitest safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  hardwareVariantById,
  type HardwareVisualStyle,
} from '@/data/hardwareCatalog';
import {
  getRealEquipmentMaterials,
  type EquipMaterialKey,
  type RealEquipmentOptions,
} from '@/three/realEquipment';

const NON_SHADOW_MATS = new Set<EquipMaterialKey>([
  'waterSurface',
  'clearPoly',
  'ledWarmHdr',
  'ledAccentCyan',
]);

const COL = {
  stainlessBright: 0xe6ecf1,
  stainlessMid: 0xd0d8e0,
  galvSilver: 0xc5ced6,
  galvShadow: 0xa6b0b9,
  alumCylinder: 0xdce3e9,
  anodizedCharcoal: 0x2a3038,
  anodizedSlate: 0x3b444e,
  anodizedDark: 0x1e2329,
  cabinetSlate: 0x333c46,
  cabinetLid: 0x45505c,
  absWhite: 0xf4f6f8,
  absRib: 0xfafbfc,
  absShadow: 0xe2e7ec,
  pvcGleam: 0xf6f8fa,
  pvcCap: 0xe8edf1,
  trayPoly: 0x353b42,
  polyPipe: 0x20252b,
  rubberFoot: 0x181c20,
  tankGelcoat: 0x27627f,
  tankRim: 0x367a9b,
  tankSkirt: 0x1b465c,
  racewayFoam: 0x2f5e6e,
  racewayRim: 0x488296,
  brassBright: 0xd8ae4d,
  brassMid: 0xc4973c,
  copperPipe: 0xc87a4b,
  waterTealDeep: 0x186575,
  waterAqua: 0x1f8296,
  waterBiofloc: 0x2d6d68,
  polyTint: 0xffffff,
  ledWhite: 0xffffff,
  ledWarm: 0xffe4bd,
  ledRedGlow: 0xffb9ad,
  cyanReadout: 0xffffff,
  greenLed: 0x90ffaa,
};

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const tmpColor = new THREE.Color();
const tmpDir = new THREE.Vector3();
const tmpMid = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpMat4 = new THREE.Matrix4();

function applyBoxUVs(geo: THREE.BufferGeometry, uvScale: number): void {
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
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x * uvScale;
      uv[i * 2 + 1] = z * uvScale;
    } else if (ax >= az) {
      uv[i * 2] = z * uvScale;
      uv[i * 2 + 1] = y * uvScale;
    } else {
      uv[i * 2] = x * uvScale;
      uv[i * 2 + 1] = y * uvScale;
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
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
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

class VariantBuilder {
  private buckets = new Map<EquipMaterialKey, THREE.BufferGeometry[]>();

  private push(matKey: EquipMaterialKey, geo: THREE.BufferGeometry): void {
    let list = this.buckets.get(matKey);
    if (!list) {
      list = [];
      this.buckets.set(matKey, list);
    }
    list.push(geo);
  }

  box(
    matKey: EquipMaterialKey,
    w: number,
    h: number,
    d: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; groundAO?: boolean } = {},
  ): void {
    if (w <= 1e-4 || h <= 1e-4 || d <= 1e-4) return;
    const raw = new THREE.BoxGeometry(w, h, d);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    applyBoxUVs(nonIdx, 0.14);
    if (opts.rx || opts.ry || opts.rz) {
      nonIdx.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    nonIdx.translate(cx, cy, cz);
    const out = normalizeGeo(nonIdx, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    nonIdx.dispose();
    this.push(matKey, out);
  }

  strut(
    matKey: EquipMaterialKey,
    p0: [number, number, number],
    p1: [number, number, number],
    thickX: number,
    thickZ: number,
    colorHex: number,
  ): void {
    tmpDir.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    const len = tmpDir.length();
    if (len < 1e-4) return;
    const raw = new THREE.BoxGeometry(thickX, len, thickZ);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    applyBoxUVs(nonIdx, 0.14);
    tmpDir.divideScalar(len);
    if (tmpDir.y < -0.9999) tmpQuat.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    else tmpQuat.setFromUnitVectors(UP, tmpDir);
    tmpMid.set((p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5);
    tmpMat4.compose(tmpMid, tmpQuat, ONE);
    nonIdx.applyMatrix4(tmpMat4);
    const out = normalizeGeo(nonIdx, colorHex, !NON_SHADOW_MATS.has(matKey));
    nonIdx.dispose();
    this.push(matKey, out);
  }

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
    opts: { rx?: number; ry?: number; rz?: number; openEnded?: boolean; groundAO?: boolean } = {},
  ): void {
    if (len <= 1e-4) return;
    const raw = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, opts.openEnded ?? false);
    if (opts.rx || opts.ry || opts.rz) {
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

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
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, opts.groundAO ?? !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

  lathe(
    matKey: EquipMaterialKey,
    profile: Array<[number, number]>,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
  ): void {
    const raw = new THREE.LatheGeometry(
      profile.map(([r, y]) => new THREE.Vector2(Math.max(0.001, r), y)),
      segs,
    );
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, !NON_SHADOW_MATS.has(matKey));
    raw.dispose();
    this.push(matKey, out);
  }

  tube(
    matKey: EquipMaterialKey,
    pts: THREE.Vector3[],
    radius: number,
    tubularSegs: number,
    radialSegs: number,
    colorHex: number,
  ): void {
    if (pts.length < 2) return;
    const raw = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.25),
      tubularSegs,
      radius,
      radialSegs,
      false,
    );
    const out = normalizeGeo(raw, colorHex, false);
    raw.dispose();
    this.push(matKey, out);
  }

  disc(
    matKey: EquipMaterialKey,
    radius: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number } = {},
  ): void {
    const raw = new THREE.CircleGeometry(radius, segs);
    if (opts.rx !== undefined || opts.ry !== undefined || opts.rz !== undefined) {
      raw.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? -Math.PI * 0.5, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    } else {
      raw.rotateX(-Math.PI * 0.5);
    }
    raw.translate(cx, cy, cz);
    const out = normalizeGeo(raw, colorHex, false);
    raw.dispose();
    this.push(matKey, out);
  }

  buildGroup(name: string, variantId: string, visualStyle: HardwareVisualStyle): THREE.Group {
    const mats = getRealEquipmentMaterials();
    const grp = new THREE.Group();
    grp.name = name;
    grp.userData = { photoreal: true, hardwareVariantId: variantId, visualStyle };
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
    // Guarantee clean y = 0 ground contact on every variant regardless of tilt/radius math.
    const bbox = new THREE.Box3().setFromObject(grp);
    if (Number.isFinite(bbox.min.y) && Math.abs(bbox.min.y) > 1e-4) {
      grp.position.y -= bbox.min.y;
    }
    return grp;
  }
}

// ---------------------------------------------------------------------------
// Humidifiers (3 visually distinct silhouettes)
// ---------------------------------------------------------------------------

function buildUltrasonicTower(b: VariantBuilder): void {
  // Sleek tall cylindrical mist tower + translucent water tank + angled mist nozzle
  b.cyl('darkAnodized', 1.65, 1.72, 0.35, 18, 0, 0.175, 0, COL.rubberFoot);
  b.cyl('whiteAbs', 1.52, 1.58, 2.3, 20, 0, 1.5, 0, COL.absWhite);
  b.cyl('stainlessSteel', 1.56, 1.56, 0.16, 20, 0, 2.72, 0, COL.stainlessMid);
  // Translucent blue-tinted cylindrical water tank with inner water column
  b.cyl('clearPoly', 1.44, 1.46, 5.2, 20, 0, 5.4, 0, COL.polyTint, { openEnded: true, groundAO: false });
  b.cyl('waterSurface', 1.32, 1.32, 4.1, 18, 0, 4.85, 0, COL.waterAqua, { groundAO: false });
  // Tapered mist dome + tall narrow chimney + angled directional nozzle
  b.cyl('whiteAbs', 1.15, 1.48, 0.65, 20, 0, 8.32, 0, COL.absRib, { groundAO: false });
  b.cyl('whiteAbs', 0.42, 0.56, 1.45, 14, 0, 9.35, 0, COL.pvcGleam, { groundAO: false });
  b.cyl('darkAnodized', 0.38, 0.44, 0.72, 12, 0, 10.18, 0.28, COL.anodizedSlate, { rx: 0.85, groundAO: false });
  // Glowing cyan RH dial on lower pedestal
  b.box('darkAnodized', 0.78, 0.42, 0.12, 0, 1.72, 1.54, COL.anodizedDark, { groundAO: false });
  b.box('ledAccentCyan', 0.52, 0.18, 0.08, 0, 1.72, 1.60, COL.cyanReadout, { groundAO: false });
}

function buildWickConsole(b: VariantBuilder): void {
  // Boxy wide slatted evaporative console + top vent louver + pull-out reservoir drawer
  for (const sx of [-2.6, 2.6]) {
    for (const sz of [-1.45, 1.45]) {
      b.cyl('darkAnodized', 0.22, 0.22, 0.28, 8, sx, 0.14, sz, COL.rubberFoot);
    }
  }
  b.box('whiteAbs', 6.4, 4.35, 3.8, 0, 2.45, 0, COL.absWhite);
  b.box('darkAnodized', 6.52, 0.26, 3.92, 0, 4.68, 0, COL.cabinetLid, { groundAO: false });
  // Lower pull-out reservoir drawer with recessed handle & water sight strip
  b.box('whiteAbs', 5.8, 1.55, 0.22, 0, 1.25, 1.92, COL.absShadow);
  b.box('stainlessSteel', 2.0, 0.14, 0.18, 0, 1.62, 2.08, COL.stainlessBright, { groundAO: false });
  b.box('waterSurface', 0.24, 1.15, 0.12, -2.25, 1.22, 2.06, COL.waterAqua, { groundAO: false });
  // Wide front evaporative intake slats (6 crisp horizontal louvers)
  for (let i = 0; i < 6; i++) {
    b.box('darkAnodized', 5.6, 0.12, 0.20, 0, 2.42 + i * 0.34, 1.92, COL.anodizedSlate, { rx: 0.3, groundAO: false });
  }
  // Top angled exhaust louver deck + small cyan status strip
  for (let i = 0; i < 4; i++) {
    b.box('stainlessSteel', 5.4, 0.10, 0.42, 0, 4.86, -1.0 + i * 0.68, COL.galvSilver, { rx: -0.25, groundAO: false });
  }
  b.box('ledAccentCyan', 0.85, 0.16, 0.08, 2.1, 4.82, 1.62, COL.cyanReadout, { groundAO: false });
}

function buildCentrifugalFogger(b: VariantBuilder): void {
  // Commercial hooded drum centrifugal fogger + stainless duct collar + tubular stand
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const fx = Math.cos(a) * 2.45;
    const fz = Math.sin(a) * 2.45;
    b.strut('darkAnodized', [fx, 0.08, fz], [Math.cos(a) * 1.45, 2.35, Math.sin(a) * 1.45], 0.26, 0.26, COL.anodizedCharcoal);
    b.cyl('darkAnodized', 0.28, 0.32, 0.16, 10, fx, 0.08, fz, COL.rubberFoot);
  }
  b.torus('stainlessSteel', 1.88, 0.12, 8, 18, 0, 2.15, 0, COL.galvSilver);
  // Heavy cylindrical mist drum + water basin
  b.cyl('stainlessSteel', 2.45, 2.25, 3.0, 20, 0, 3.65, 0, COL.stainlessMid);
  b.cyl('darkAnodized', 2.55, 2.55, 0.24, 20, 0, 2.2, 0, COL.cabinetSlate);
  // Brass water supply bulkhead
  b.cyl('brass', 0.22, 0.22, 0.65, 10, -2.55, 3.0, 0, COL.brassBright, { rz: Math.PI * 0.5, groundAO: false });
  // Hooded centrifugal cone + wide stainless duct discharge collar
  b.lathe(
    'whiteAbs',
    [[2.48, 0], [2.42, 0.6], [1.65, 1.5], [1.05, 2.1]],
    20,
    0,
    5.12,
    0,
    COL.absWhite,
  );
  b.cyl('stainlessSteel', 1.08, 1.08, 1.35, 18, 0, 7.65, 0, COL.stainlessBright, { groundAO: false });
  b.cyl('stainlessSteel', 1.32, 1.08, 0.45, 18, 0, 8.28, 0, COL.galvSilver, { groundAO: false });
  b.box('ledAccentCyan', 0.62, 0.24, 0.10, 0, 3.85, 2.48, COL.cyanReadout, { groundAO: false });
}

// ---------------------------------------------------------------------------
// Grow Lights (4 distinct topologies)
// ---------------------------------------------------------------------------

function buildLedBarArray(b: VariantBuilder): void {
  // Multi-bar aluminum folding spider frame with 4 parallel emitter bars + top driver box
  const W = 11.4;
  const D = 11.0;
  for (const sx of [-W * 0.5 + 0.35, W * 0.5 - 0.35]) {
    b.box('darkAnodized', 0.42, 0.42, D, sx, 0.56, 0, COL.anodizedCharcoal, { groundAO: false });
  }
  for (const sz of [-D * 0.5 + 0.3, D * 0.5 - 0.3]) {
    b.box('stainlessSteel', W - 0.4, 0.30, 0.30, 0, 0.56, sz, COL.galvSilver, { groundAO: false });
  }
  // 4 parallel full-spectrum emitter bars
  for (let i = 0; i < 4; i++) {
    const bz = -3.9 + i * 2.6;
    b.box('stainlessSteel', W - 0.5, 0.46, 0.72, 0, 0.32, bz, COL.stainlessMid, { groundAO: false });
    b.box('ledWarmHdr', W - 0.9, 0.10, 0.50, 0, 0.05, bz, COL.ledWhite, { groundAO: false });
  }
  // Centered top mean-well style driver brick + cooling fins + suspension eyelets
  b.box('darkAnodized', 3.4, 0.72, 1.9, 0, 1.15, 0, COL.anodizedDark, { groundAO: false });
  for (let i = -3; i <= 3; i++) {
    b.box('stainlessSteel', 0.10, 0.22, 1.8, i * 0.42, 1.62, 0, COL.stainlessBright, { groundAO: false });
  }
  b.box('ledAccentCyan', 0.32, 0.10, 0.10, 1.72, 1.18, 0.35, COL.greenLed, { groundAO: false });
  for (const sx of [-4.6, 4.6]) {
    for (const sz of [-4.4, 4.4]) {
      b.torus('stainlessSteel', 0.22, 0.05, 6, 12, sx, 0.92, sz, COL.stainlessBright, { groundAO: false });
    }
    // Braided stainless V-hanger suspension cables converging to rope-ratchet pulley housing
    b.strut('stainlessSteel', [sx, 0.92, -4.4], [sx, 2.85, 0], 0.06, 0.06, COL.stainlessBright);
    b.strut('stainlessSteel', [sx, 0.92, 4.4], [sx, 2.85, 0], 0.06, 0.06, COL.stainlessBright);
    b.box('darkAnodized', 0.34, 0.62, 0.28, sx, 3.05, 0, COL.anodizedDark, { groundAO: false });
    b.cyl('stainlessSteel', 0.05, 0.05, 1.45, 6, sx, 4.0, 0, COL.galvSilver, { groundAO: false });
  }
}

function buildLedQuantumBoard(b: VariantBuilder): void {
  // Flat finned aluminum heatsink panel + warm/full-spectrum LED plate + suspension eyelets
  const W = 8.0;
  const D = 5.4;
  b.box('stainlessSteel', W, 0.28, D, 0, 0.26, 0, COL.alumCylinder, { groundAO: false });
  b.box('ledWarmHdr', W - 0.5, 0.12, D - 0.5, 0, 0.06, 0, COL.ledWarm, { groundAO: false });
  // Dense extruded heatsink fins spanning width
  for (let i = -6; i <= 6; i++) {
    b.box('stainlessSteel', W - 0.2, 0.36, 0.12, 0, 0.58, i * 0.38, COL.stainlessMid, { groundAO: false });
  }
  // Low-profile top driver block
  b.box('darkAnodized', 2.6, 0.58, 1.25, 0, 1.05, 0, COL.anodizedCharcoal, { groundAO: false });
  // Corner stainless suspension eyelets + V-hanger wires + rope ratchets
  for (const sx of [-W * 0.5 + 0.45, W * 0.5 - 0.45]) {
    for (const sz of [-D * 0.5 + 0.45, D * 0.5 - 0.45]) {
      b.torus('stainlessSteel', 0.20, 0.05, 6, 10, sx, 0.92, sz, COL.stainlessBright, { groundAO: false });
    }
    b.strut('stainlessSteel', [sx, 0.92, -D * 0.5 + 0.45], [sx, 2.55, 0], 0.05, 0.05, COL.stainlessBright);
    b.strut('stainlessSteel', [sx, 0.92, D * 0.5 - 0.45], [sx, 2.55, 0], 0.05, 0.05, COL.stainlessBright);
    b.box('darkAnodized', 0.30, 0.55, 0.24, sx, 2.72, 0, COL.anodizedDark, { groundAO: false });
    b.cyl('stainlessSteel', 0.05, 0.05, 1.35, 6, sx, 3.6, 0, COL.galvSilver, { groundAO: false });
  }
}

function buildLedStripRack(b: VariantBuilder): void {
  // Slim dual-strip low-profile vertical-rack LED bar
  const W = 10.0;
  for (const sz of [-0.62, 0.62]) {
    b.box('stainlessSteel', W, 0.28, 0.48, 0, 0.24, sz, COL.stainlessBright, { groundAO: false });
    b.box('ledWarmHdr', W - 0.3, 0.10, 0.34, 0, 0.05, sz, COL.ledWhite, { groundAO: false });
  }
  for (const sx of [-4.2, 0, 4.2]) {
    b.box('darkAnodized', 0.32, 0.18, 1.72, sx, 0.44, 0, COL.anodizedSlate, { groundAO: false });
  }
  b.box('darkAnodized', 0.95, 0.20, 0.65, 4.4, 0.46, 0, COL.anodizedDark, { groundAO: false });
}

function buildLedCloneBar(b: VariantBuilder): void {
  // Lightweight narrow single-tube propagation / houseplant LED strip
  const W = 7.8;
  b.box('whiteAbs', W, 0.22, 0.62, 0, 0.30, 0, COL.absWhite, { groundAO: false });
  b.cyl('ledWarmHdr', 0.18, 0.18, W - 0.35, 10, 0, 0.18, 0, COL.ledWhite, { rz: Math.PI * 0.5, groundAO: false });
  for (const sx of [-W * 0.5 + 0.12, W * 0.5 - 0.12]) {
    b.box('darkAnodized', 0.26, 0.36, 0.68, sx, 0.24, 0, COL.anodizedSlate, { groundAO: false });
  }
  b.box('ledAccentCyan', 0.16, 0.08, 0.08, W * 0.5 - 0.12, 0.34, 0.35, COL.greenLed, { groundAO: false });
}

// ---------------------------------------------------------------------------
// Fans (4 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildInlineDuctFan(b: VariantBuilder): void {
  // Cylindrical mixed-flow inline duct fan with flanged intake/exhaust collars + mounting cradle
  b.box('stainlessSteel', 3.4, 0.20, 3.6, 0, 0.10, 0, COL.galvSilver);
  for (const sx of [-1.25, 1.25]) {
    b.box('darkAnodized', 0.28, 0.95, 2.8, sx, 0.62, 0, COL.anodizedCharcoal);
  }
  const cy = 2.05;
  b.cyl('darkAnodized', 1.72, 1.72, 3.6, 20, 0, cy, 0, COL.anodizedCharcoal, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 1.84, 1.84, 0.30, 20, -1.15, cy, 0, COL.cabinetLid, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 1.84, 1.84, 0.30, 20, 1.15, cy, 0, COL.cabinetLid, { rz: Math.PI * 0.5 });
  b.cyl('stainlessSteel', 1.32, 1.32, 1.2, 18, -2.35, cy, 0, COL.stainlessMid, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('stainlessSteel', 1.32, 1.32, 1.2, 18, 2.35, cy, 0, COL.stainlessMid, { rz: Math.PI * 0.5, groundAO: false });
  b.torus('stainlessSteel', 1.38, 0.08, 6, 18, -2.92, cy, 0, COL.stainlessBright, { ry: Math.PI * 0.5, groundAO: false });
  b.torus('stainlessSteel', 1.38, 0.08, 6, 18, 2.92, cy, 0, COL.stainlessBright, { ry: Math.PI * 0.5, groundAO: false });
  b.box('darkAnodized', 1.5, 0.48, 1.2, 0, cy + 1.82, 0, COL.anodizedDark, { groundAO: false });
  b.box('ledAccentCyan', 0.62, 0.14, 0.08, 0, cy + 1.84, 0.62, COL.cyanReadout, { groundAO: false });
}

function buildLouverExhaustFan(b: VariantBuilder): void {
  // Square wall-mount shuttered louver exhaust fan housing
  b.box('stainlessSteel', 6.2, 6.2, 0.95, 0, 3.1, 0.35, COL.galvSilver);
  // Outer bevelled frame flange
  b.box('darkAnodized', 6.4, 0.42, 1.15, 0, 6.02, 0.35, COL.anodizedSlate);
  b.box('darkAnodized', 6.4, 0.42, 1.15, 0, 0.21, 0.35, COL.anodizedSlate);
  b.box('darkAnodized', 0.42, 6.2, 1.15, -3.0, 3.1, 0.35, COL.anodizedSlate);
  b.box('darkAnodized', 0.42, 6.2, 1.15, 3.0, 3.1, 0.35, COL.anodizedSlate);
  // 7 gravity shuttered horizontal louvers on front face (+Z)
  for (let i = 0; i < 7; i++) {
    b.box('stainlessSteel', 5.35, 0.14, 0.68, 0, 0.85 + i * 0.75, 0.78, COL.stainlessBright, { rx: 0.42, groundAO: false });
  }
  // Rear cylindrical fan drum shroud & motor pod (-Z)
  b.cyl('darkAnodized', 2.45, 2.45, 1.35, 18, 0, 3.1, -0.72, COL.anodizedCharcoal, { rx: Math.PI * 0.5, groundAO: false });
  b.cyl('stainlessSteel', 0.72, 0.72, 0.65, 12, 0, 3.1, -1.55, COL.stainlessMid, { rx: Math.PI * 0.5, groundAO: false });
}

function buildOscillatingClipFan(b: VariantBuilder): void {
  // Compact pole-clamped oscillating cage fan
  b.box('darkAnodized', 1.3, 1.15, 1.45, 0, 0.58, -0.68, COL.anodizedCharcoal);
  b.cyl('darkAnodized', 0.46, 0.50, 0.85, 10, 0, 1.35, -0.45, COL.anodizedSlate, { rx: 0.4 });
  const cy = 2.45;
  b.cyl('darkAnodized', 0.48, 0.48, 0.75, 12, 0, cy, -0.35, COL.anodizedDark, { rx: Math.PI * 0.5, groundAO: false });
  b.torus('stainlessSteel', 1.25, 0.06, 6, 18, 0, cy, 0.18, COL.stainlessBright, { groundAO: false });
  b.torus('stainlessSteel', 0.82, 0.05, 6, 16, 0, cy, 0.34, COL.galvSilver, { groundAO: false });
  // 3 sculpted fan blades
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    b.box(
      'whiteAbs',
      0.42,
      0.95,
      0.08,
      Math.cos(a) * 0.52,
      cy + Math.sin(a) * 0.52,
      0.16,
      COL.absWhite,
      { rz: a + Math.PI * 0.5, ry: 0.35, groundAO: false },
    );
  }
  b.box('ledAccentCyan', 0.16, 0.16, 0.08, 0.38, 0.85, 0.05, COL.greenLed, { groundAO: false });
}

function buildWallCirculatorFan(b: VariantBuilder): void {
  // Larger wall-bracket tilted circular HAF fan cage
  b.box('stainlessSteel', 2.2, 2.8, 0.28, 0, 1.4, -1.72, COL.galvSilver);
  b.strut('darkAnodized', [0, 1.6, -1.6], [0, 3.1, -0.6], 0.34, 0.34, COL.anodizedCharcoal);
  const cy = 3.55;
  b.cyl('darkAnodized', 0.82, 0.82, 1.3, 14, 0, cy, -0.68, COL.anodizedDark, { rx: Math.PI * 0.5 + 0.18, groundAO: false });
  b.torus('stainlessSteel', 2.38, 0.10, 6, 22, 0, cy - 0.08, 0.18, COL.stainlessBright, { rx: 0.18, groundAO: false });
  b.torus('stainlessSteel', 1.62, 0.06, 6, 18, 0, cy - 0.14, 0.42, COL.galvSilver, { rx: 0.18, groundAO: false });
  b.torus('stainlessSteel', 0.78, 0.05, 6, 16, 0, cy - 0.16, 0.52, COL.galvSilver, { rx: 0.18, groundAO: false });
  // 5 pitched circulator blades
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5;
    b.box(
      'darkAnodized',
      0.56,
      1.68,
      0.10,
      Math.cos(a) * 0.96,
      cy - 0.06 + Math.sin(a) * 0.96,
      0.10,
      COL.anodizedSlate,
      { rz: a + Math.PI * 0.5, rx: 0.18, ry: 0.4, groundAO: false },
    );
  }
}

// ---------------------------------------------------------------------------
// Dehumidifiers (2 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildCompactFloorDehum(b: VariantBuilder): void {
  // Upright vertical floor dehumidifier with top vent + bucket sight window
  for (const sx of [-1.35, 1.35]) {
    for (const sz of [-0.95, 0.95]) {
      b.cyl('darkAnodized', 0.22, 0.22, 0.28, 8, sx, 0.14, sz, COL.rubberFoot);
    }
  }
  b.box('whiteAbs', 3.55, 5.75, 2.75, 0, 3.16, 0, COL.absWhite);
  b.box('darkAnodized', 3.65, 0.26, 2.85, 0, 6.08, 0, COL.cabinetSlate, { groundAO: false });
  // Top tilted discharge vent louver grille
  for (let i = 0; i < 3; i++) {
    b.box('stainlessSteel', 2.8, 0.10, 0.38, 0, 6.24, -0.62 + i * 0.55, COL.galvSilver, { rx: -0.35, groundAO: false });
  }
  // Recessed bucket sight window on lower front
  b.box('darkAnodized', 0.58, 2.0, 0.14, 0, 1.75, 1.38, COL.anodizedDark, { groundAO: false });
  b.box('waterSurface', 0.36, 1.35, 0.08, 0, 1.48, 1.44, COL.waterAqua, { groundAO: false });
  // Rear coil grille & upper cyan control panel
  b.box('darkAnodized', 2.6, 2.2, 0.12, 0, 4.15, -1.38, COL.anodizedSlate, { groundAO: false });
  b.box('ledAccentCyan', 1.15, 0.32, 0.08, 0, 5.38, 1.40, COL.cyanReadout, { groundAO: false });
}

function buildCommercialOverheadDehum(b: VariantBuilder): void {
  // Horizontal hung steel commercial dehumidifier with dual circular duct collars
  b.box('darkAnodized', 7.2, 3.85, 4.5, 0, 2.15, 0, COL.cabinetSlate);
  b.box('stainlessSteel', 7.36, 0.22, 4.66, 0, 0.11, 0, COL.galvShadow);
  b.box('stainlessSteel', 7.36, 0.22, 4.66, 0, 4.16, 0, COL.stainlessMid, { groundAO: false });
  // Dual circular galvanized duct collars on -X and +X ends
  b.cyl('stainlessSteel', 1.25, 1.25, 0.85, 16, -3.98, 2.25, 0, COL.stainlessBright, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('stainlessSteel', 1.25, 1.25, 0.85, 16, 3.98, 2.25, 0, COL.stainlessBright, { rz: Math.PI * 0.5, groundAO: false });
  // Overhead hanging unistrut rails
  for (const sx of [-2.8, 2.8]) {
    b.box('stainlessSteel', 0.34, 0.22, 4.9, sx, 4.38, 0, COL.galvSilver, { groundAO: false });
  }
  // Access panel latches, brass condensate drain stub, cyan readout
  b.box('whiteAbs', 3.4, 2.55, 0.12, -1.25, 2.18, 2.28, COL.absShadow, { groundAO: false });
  b.cyl('brass', 0.16, 0.16, 0.45, 8, 2.8, 0.85, 2.38, COL.brassBright, { rx: Math.PI * 0.5, groundAO: false });
  b.box('ledAccentCyan', 0.92, 0.30, 0.08, 2.15, 2.75, 2.28, COL.cyanReadout, { groundAO: false });
}

// ---------------------------------------------------------------------------
// HVAC & Heaters (4 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildHvacMiniSplit(b: VariantBuilder): void {
  // Sleek white ductless wall air handler + curved lower lip + lineset stub
  b.box('whiteAbs', 9.2, 2.9, 2.15, 0, 1.65, 0, COL.absWhite);
  b.box('whiteAbs', 9.0, 0.65, 1.65, 0, 0.33, -0.18, COL.absShadow);
  b.box('stainlessSteel', 8.3, 0.12, 0.48, 0, 0.66, 0.92, COL.stainlessBright, { rx: 0.42, groundAO: false });
  b.box('darkAnodized', 8.4, 0.42, 0.18, 0, 0.72, 1.02, COL.anodizedDark, { groundAO: false });
  b.box('darkAnodized', 7.8, 0.12, 1.4, 0, 3.16, -0.2, COL.anodizedSlate, { groundAO: false });
  // Insulated copper lineset stub
  b.cyl('brass', 0.14, 0.14, 0.85, 8, 4.95, 0.95, -0.5, COL.copperPipe, { rz: Math.PI * 0.5, groundAO: false });
  b.box('ledAccentCyan', 0.85, 0.24, 0.08, 3.25, 1.78, 1.10, COL.cyanReadout, { groundAO: false });
}

function buildHvacCommercialRtu(b: VariantBuilder): void {
  // Heavy commercial package air handler with twin top condenser fans + dual side collars
  b.box('stainlessSteel', 10.8, 0.45, 7.2, 0, 0.225, 0, COL.galvShadow);
  b.box('darkAnodized', 10.4, 6.2, 6.8, 0, 3.55, 0, COL.cabinetSlate);
  b.box('stainlessSteel', 10.7, 0.30, 7.1, 0, 6.8, 0, COL.stainlessMid, { groundAO: false });
  // Twin recessed top condenser fan shrouds
  for (const fx of [-2.4, 2.4]) {
    b.cyl('darkAnodized', 1.85, 1.95, 0.55, 18, fx, 7.2, 0, COL.anodizedCharcoal, { groundAO: false });
    b.torus('stainlessSteel', 1.72, 0.08, 6, 18, fx, 7.48, 0, COL.stainlessBright, { rx: Math.PI * 0.5, groundAO: false });
  }
  // Front heat-exchanger coil grille + dual supply/return rectangular plenums
  for (let i = 0; i < 6; i++) {
    b.box('stainlessSteel', 4.6, 0.10, 0.16, -2.2, 1.55 + i * 0.72, 3.45, COL.galvSilver, { groundAO: false });
  }
  b.box('whiteAbs', 3.4, 4.8, 0.14, 2.8, 3.55, 3.45, COL.absShadow, { groundAO: false });
  b.box('ledAccentCyan', 0.92, 0.36, 0.08, 2.8, 4.75, 3.55, COL.cyanReadout, { groundAO: false });
  b.box('stainlessSteel', 0.75, 2.4, 2.4, 5.55, 3.8, -1.2, COL.stainlessBright, { groundAO: false });
  b.box('stainlessSteel', 0.75, 2.4, 2.4, 5.55, 3.8, 1.6, COL.stainlessBright, { groundAO: false });
}

function buildCeramicHeater(b: VariantBuilder): void {
  // Compact upright PTC ceramic space heater
  b.cyl('darkAnodized', 1.48, 1.58, 0.32, 14, 0, 0.16, 0, COL.rubberFoot);
  b.box('darkAnodized', 2.55, 4.05, 2.05, 0, 2.34, 0, COL.cabinetSlate);
  b.box('whiteAbs', 2.35, 3.7, 0.18, 0, 2.36, 1.02, COL.absWhite, { groundAO: false });
  b.box('ledWarmHdr', 1.55, 2.15, 0.08, 0, 2.15, 1.08, COL.ledRedGlow, { groundAO: false });
  for (let i = 0; i < 6; i++) {
    b.box('darkAnodized', 1.85, 0.08, 0.16, 0, 1.2 + i * 0.38, 1.14, COL.anodizedDark, { groundAO: false });
  }
  b.cyl('stainlessSteel', 0.28, 0.28, 0.18, 12, 0, 4.46, 0.35, COL.stainlessBright, { groundAO: false });
  b.box('ledAccentCyan', 0.28, 0.10, 0.08, 0.65, 3.92, 1.12, COL.greenLed, { groundAO: false });
}

function buildForcedAirHeater(b: VariantBuilder): void {
  // Heavy suspended forced-air unit heater with louver bank & rear axial fan
  b.box('darkAnodized', 5.8, 4.3, 4.6, 0, 2.35, 0, COL.cabinetSlate);
  b.box('stainlessSteel', 5.95, 0.26, 4.75, 0, 0.13, 0, COL.galvShadow);
  b.box('stainlessSteel', 5.95, 0.26, 4.75, 0, 4.62, 0, COL.stainlessMid, { groundAO: false });
  b.box('stainlessSteel', 6.1, 0.24, 0.55, 0, 5.55, 0, COL.galvSilver, { groundAO: false });
  for (const sx of [-2.55, 2.55]) {
    b.box('stainlessSteel', 0.24, 1.05, 0.44, sx, 5.05, 0, COL.galvShadow, { groundAO: false });
  }
  b.box('ledWarmHdr', 4.2, 2.4, 0.08, 0, 2.38, 2.24, COL.ledRedGlow, { groundAO: false });
  for (let i = 0; i < 6; i++) {
    b.box('stainlessSteel', 4.65, 0.10, 0.52, 0, 1.05 + i * 0.52, 2.42, COL.stainlessBright, { rx: 0.36, groundAO: false });
  }
  b.torus('stainlessSteel', 1.65, 0.08, 6, 18, 0, 2.35, -2.36, COL.galvSilver, { groundAO: false });
  b.box('whiteAbs', 0.55, 1.2, 1.15, 3.12, 2.15, 0.4, COL.absShadow, { groundAO: false });
  b.box('ledAccentCyan', 0.16, 0.16, 0.10, 3.42, 2.48, 0.65, COL.greenLed, { groundAO: false });
}

// ---------------------------------------------------------------------------
// CO2 Enrichment (2 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildCo2Cylinder(b: VariantBuilder): void {
  // Tall brushed aluminum compressed CO2 cylinder + curved shoulder + brass solenoid regulator
  b.cyl('darkAnodized', 1.48, 1.56, 0.38, 16, 0, 0.19, 0, COL.rubberFoot);
  b.cyl('stainlessSteel', 1.38, 1.38, 8.6, 20, 0, 4.68, 0, COL.alumCylinder);
  b.lathe(
    'stainlessSteel',
    [[1.38, 0], [1.32, 0.45], [1.05, 1.05], [0.58, 1.55], [0.36, 1.72]],
    20,
    0,
    8.98,
    0,
    COL.stainlessBright,
  );
  // Protective collar & brass solenoid dual-gauge regulator
  b.cyl('darkAnodized', 0.62, 0.62, 0.85, 14, 0, 10.95, 0, COL.anodizedCharcoal, { openEnded: true, groundAO: false });
  b.cyl('brass', 0.24, 0.24, 1.05, 10, 0, 11.2, 0, COL.brassBright, { groundAO: false });
  b.cyl('brass', 0.22, 0.22, 1.2, 10, 0.55, 11.15, 0, COL.brassMid, { rz: Math.PI * 0.5, groundAO: false });
  b.cyl('whiteAbs', 0.38, 0.38, 0.16, 14, 0.72, 11.55, 0.28, COL.absWhite, { rx: Math.PI * 0.5, groundAO: false });
  b.cyl('whiteAbs', 0.38, 0.38, 0.16, 14, 1.15, 11.05, 0.35, COL.absWhite, { rx: Math.PI * 0.5, groundAO: false });
  b.box('ledAccentCyan', 0.18, 0.14, 0.08, 0, 10.9, 0.65, COL.greenLed, { groundAO: false });
}

function buildCo2Burner(b: VariantBuilder): void {
  // Commercial clean-burn CO2 generator cabinet + top heat hood + brass venturi ports
  b.box('stainlessSteel', 5.2, 0.28, 4.0, 0, 0.14, 0, COL.galvShadow);
  b.box('darkAnodized', 4.9, 4.6, 3.7, 0, 2.58, 0, COL.cabinetSlate);
  // Slanted stainless top exhaust heat-shield hood
  b.lathe(
    'stainlessSteel',
    [[2.45, 0], [2.45, 0.35], [1.65, 1.35], [0.85, 1.55]],
    12,
    0,
    4.88,
    0,
    COL.stainlessBright,
  );
  // 4 visible brass burner sight ports glowing warm behind slot grille
  for (let i = 0; i < 4; i++) {
    const bx = -1.5 + i * 1.0;
    b.cyl('brass', 0.24, 0.24, 0.22, 10, bx, 3.45, 1.88, COL.brassBright, { rx: Math.PI * 0.5, groundAO: false });
    b.disc('ledWarmHdr', 0.14, 10, bx, 3.45, 2.0, COL.ledRedGlow, { rx: 0 });
  }
  b.box('brass', 0.6, 0.55, 0.45, 2.68, 1.65, 0, COL.brassMid, { groundAO: false });
  b.box('ledAccentCyan', 0.55, 0.18, 0.08, 0, 1.72, 1.88, COL.cyanReadout, { groundAO: false });
}

// ---------------------------------------------------------------------------
// Reservoirs & Chillers (3 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildReservoirSump(b: VariantBuilder): void {
  // Compact ribbed hydro sump + sight glass + peristaltic dosing deck
  b.box('charcoalTray', 6.8, 0.30, 5.0, 0, 0.15, 0, COL.rubberFoot);
  b.box('whiteAbs', 6.4, 4.8, 4.6, 0, 2.7, 0, COL.tankGelcoat);
  for (const ry of [1.4, 2.8, 4.2]) {
    b.box('whiteAbs', 6.62, 0.22, 4.82, 0, ry, 0, COL.tankRim, { groundAO: false });
  }
  b.box('charcoalTray', 6.68, 0.30, 4.88, 0, 5.25, 0, COL.trayPoly, { groundAO: false });
  b.box('waterSurface', 0.24, 3.1, 0.14, -2.1, 2.45, 2.38, COL.waterAqua, { groundAO: false });
  b.box('whiteAbs', 2.8, 1.35, 1.35, 1.5, 6.08, -0.95, COL.absWhite, { groundAO: false });
  for (let i = 0; i < 3; i++) {
    b.cyl('darkAnodized', 0.30, 0.30, 0.30, 12, 0.65 + i * 0.85, 6.18, -0.22, COL.anodizedCharcoal, { rx: Math.PI * 0.5, groundAO: false });
  }
  b.box('ledAccentCyan', 0.72, 0.22, 0.08, 1.5, 6.52, -0.24, COL.cyanReadout, { groundAO: false });
}

function buildReservoirChilledRdwc(b: VariantBuilder): void {
  // Sump tank on -X paired with adjacent finned inline water chiller on +X + insulated hose
  // Sump tank (centered at x = -2.2)
  b.box('charcoalTray', 5.8, 0.30, 5.2, -2.2, 0.15, 0, COL.rubberFoot);
  b.box('whiteAbs', 5.5, 4.9, 4.8, -2.2, 2.75, 0, COL.tankGelcoat);
  for (const ry of [1.5, 3.1, 4.5]) {
    b.box('whiteAbs', 5.72, 0.22, 5.02, -2.2, ry, 0, COL.tankRim, { groundAO: false });
  }
  b.box('charcoalTray', 5.76, 0.28, 5.06, -2.2, 5.34, 0, COL.trayPoly, { groundAO: false });
  b.box('waterSurface', 0.24, 3.4, 0.14, -4.1, 2.55, 2.48, COL.waterAqua, { groundAO: false });
  // Adjacent finned inline water chiller (centered at x = 3.2)
  b.box('darkAnodized', 3.6, 0.26, 4.0, 3.2, 0.13, 0, COL.rubberFoot);
  b.box('darkAnodized', 3.4, 4.4, 3.8, 3.2, 2.46, 0, COL.anodizedCharcoal);
  for (let i = 0; i < 6; i++) {
    b.box('stainlessSteel', 2.8, 0.12, 0.16, 3.2, 1.15 + i * 0.52, 1.92, COL.galvSilver, { groundAO: false });
  }
  b.box('whiteAbs', 2.6, 0.9, 0.12, 3.2, 4.18, 1.92, COL.absWhite, { groundAO: false });
  b.box('ledAccentCyan', 1.15, 0.34, 0.08, 3.2, 4.18, 2.0, COL.cyanReadout, { groundAO: false });
  // Insulated twin supply/return hoses looping between sump and chiller
  b.tube(
    'charcoalTray',
    [
      new THREE.Vector3(0.45, 5.2, -0.8),
      new THREE.Vector3(1.15, 6.2, -0.8),
      new THREE.Vector3(2.2, 5.6, -0.8),
      new THREE.Vector3(2.55, 4.66, -0.8),
    ],
    0.20,
    12,
    8,
    COL.polyPipe,
  );
  b.tube(
    'charcoalTray',
    [
      new THREE.Vector3(0.45, 5.2, 0.8),
      new THREE.Vector3(1.2, 6.0, 0.8),
      new THREE.Vector3(2.2, 5.4, 0.8),
      new THREE.Vector3(2.55, 4.66, 0.8),
    ],
    0.20,
    12,
    8,
    COL.polyPipe,
  );
}

function buildReservoirBulk(b: VariantBuilder): void {
  // Tall vertical cylindrical commercial batch tank + hoop bands + side pump/chiller skid
  b.cyl('charcoalTray', 3.75, 3.85, 0.42, 22, -1.6, 0.21, 0, COL.rubberFoot);
  b.cyl('whiteAbs', 3.55, 3.55, 9.2, 22, -1.6, 5.02, 0, COL.tankGelcoat);
  for (const hy of [1.8, 4.2, 6.6, 8.8]) {
    b.torus('whiteAbs', 3.60, 0.14, 8, 22, -1.6, hy, 0, COL.tankRim, { rx: Math.PI * 0.5, groundAO: false });
  }
  b.lathe(
    'whiteAbs',
    [[3.58, 0], [3.4, 0.65], [2.4, 1.35], [0.9, 1.55]],
    22,
    -1.6,
    9.62,
    0,
    COL.tankRim,
  );
  b.box('waterSurface', 0.28, 6.8, 0.18, -1.6, 4.7, 3.58, COL.waterAqua, { groundAO: false });
  // Side stainless pump & 1 HP chiller skid (+X)
  b.box('stainlessSteel', 3.8, 0.34, 4.6, 3.7, 0.17, 0, COL.galvShadow);
  b.box('darkAnodized', 3.3, 4.9, 4.0, 3.7, 2.79, 0, COL.cabinetSlate);
  b.box('ledAccentCyan', 1.1, 0.34, 0.08, 3.7, 4.55, 2.04, COL.cyanReadout, { groundAO: false });
  b.cyl('brass', 0.22, 0.22, 1.65, 10, 1.95, 1.85, 0, COL.brassBright, { rz: Math.PI * 0.5, groundAO: false });
}

// ---------------------------------------------------------------------------
// Sensors & Controllers (2 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildVpdControllerHub(b: VariantBuilder): void {
  // Compact sleek wall/pole climate controller hub with bright cyan telemetry screen + probe jack
  b.box('darkAnodized', 2.4, 3.1, 0.72, 0, 1.65, 0, COL.anodizedCharcoal);
  b.box('stainlessSteel', 2.52, 0.16, 0.80, 0, 0.08, 0, COL.galvSilver);
  b.box('stainlessSteel', 2.52, 0.16, 0.80, 0, 3.22, 0, COL.stainlessMid, { groundAO: false });
  // Recessed bright cyan VPD telemetry display + physical bezel buttons
  b.box('darkAnodized', 1.98, 1.35, 0.10, 0, 2.22, 0.38, COL.anodizedDark, { groundAO: false });
  b.box('ledAccentCyan', 1.72, 1.04, 0.06, 0, 2.22, 0.44, COL.cyanReadout, { groundAO: false });
  for (let i = 0; i < 4; i++) {
    b.cyl('stainlessSteel', 0.14, 0.14, 0.14, 10, -0.64 + i * 0.43, 1.18, 0.40, COL.stainlessBright, { rx: Math.PI * 0.5, groundAO: false });
  }
  b.box('ledAccentCyan', 0.18, 0.18, 0.06, -0.72, 0.65, 0.40, COL.greenLed, { groundAO: false });
  // Slim coiled black probe lead emerging from bottom gland
  b.tube(
    'charcoalTray',
    [
      new THREE.Vector3(0.62, 0.16, 0),
      new THREE.Vector3(0.84, 0.52, 0.22),
      new THREE.Vector3(1.08, 0.22, 0.42),
      new THREE.Vector3(1.16, 0.08, 0.62),
    ],
    0.07,
    10,
    6,
    COL.polyPipe,
  );
}

function buildCanopyProbe(b: VariantBuilder): void {
  // Slim stake/mast wireless canopy PAR + substrate telemetry probe
  b.cyl('darkAnodized', 0.42, 0.50, 0.38, 10, 0, 0.19, 0, COL.anodizedCharcoal);
  b.cyl('brass', 0.07, 0.04, 0.78, 8, -0.22, 0.39, 0.28, COL.brassBright);
  b.cyl('brass', 0.07, 0.04, 0.78, 8, 0.22, 0.39, 0.28, COL.brassBright);
  b.cyl('stainlessSteel', 0.11, 0.13, 9.0, 10, 0, 4.72, 0, COL.stainlessMid);
  for (let i = 0; i < 4; i++) {
    b.cyl('whiteAbs', 0.68, 0.74, 0.12, 12, 0, 7.6 + i * 0.30, 0, COL.absWhite, { groundAO: false });
  }
  b.box('darkAnodized', 1.35, 0.12, 1.15, 0, 9.48, -0.1, COL.anodizedDark, { rx: 0.36, groundAO: false });
  b.cyl('whiteAbs', 0.32, 0.36, 0.26, 12, 0.48, 9.85, 0.30, COL.absRib, { groundAO: false });
  b.box('ledAccentCyan', 0.16, 0.16, 0.10, 0, 8.85, 0.56, COL.greenLed, { groundAO: false });
}

// ---------------------------------------------------------------------------
// Aquaculture / RAS Tanks (2 distinct silhouettes)
// ---------------------------------------------------------------------------

function buildRoundRasTank(b: VariantBuilder): void {
  // Cylindrical fiberglass culture tank with center swirl drain & aeration line
  const r = 6.0;
  b.cyl('charcoalTray', r + 0.18, r + 0.28, 0.40, 28, 0, 0.20, 0, COL.tankSkirt);
  b.cyl('whiteAbs', r, r, 7.4, 28, 0, 4.1, 0, COL.tankGelcoat, { openEnded: true });
  b.cyl('whiteAbs', r - 0.22, r - 0.22, 7.4, 28, 0, 4.1, 0, COL.tankSkirt, { openEnded: true });
  b.torus('whiteAbs', r, 0.26, 8, 28, 0, 7.82, 0, COL.tankRim, { rx: Math.PI * 0.5, groundAO: false });
  b.disc('waterSurface', r - 0.24, 28, 0, 6.85, 0, COL.waterTealDeep);
  // Center swirl standpipe drain + aeration diffuser ring
  b.cyl('whiteAbs', 0.34, 0.34, 7.6, 12, 0, 3.9, 0, COL.pvcGleam, { groundAO: false });
  b.torus('darkAnodized', 1.65, 0.08, 6, 18, 0, 6.88, 0, COL.polyPipe, { rx: Math.PI * 0.5, groundAO: false });
  b.cyl('brass', 0.20, 0.20, 1.4, 10, r + 0.35, 1.4, 0, COL.brassBright, { rz: Math.PI * 0.5, groundAO: false });
}

function buildBioflocRaceway(b: VariantBuilder): void {
  // Oblong insulated raceway + center partition baffle + regenerative air blower
  const straightLen = 10.6;
  const r = 4.0;
  // Base skid
  b.box('charcoalTray', straightLen + r * 2, 0.36, r * 2 + 0.3, 0, 0.18, 0, COL.rubberFoot);
  // Straight long walls
  b.box('whiteAbs', straightLen, 5.8, 0.55, 0, 3.26, -r + 0.275, COL.racewayFoam);
  b.box('whiteAbs', straightLen, 5.8, 0.55, 0, 3.26, r - 0.275, COL.racewayFoam);
  // Rounded end drums forming oblong capsule profile
  for (const sx of [-straightLen * 0.5, straightLen * 0.5]) {
    b.cyl('whiteAbs', r, r, 5.8, 22, sx, 3.26, 0, COL.racewayFoam);
    b.torus('whiteAbs', r, 0.24, 8, 22, sx, 6.22, 0, COL.racewayRim, { rx: Math.PI * 0.5, groundAO: false });
  }
  b.box('whiteAbs', straightLen, 0.44, 0.65, 0, 6.22, -r + 0.275, COL.racewayRim, { groundAO: false });
  b.box('whiteAbs', straightLen, 0.44, 0.65, 0, 6.22, r - 0.275, COL.racewayRim, { groundAO: false });
  // Biofloc greenish-teal water surface across straight run + rounded ends
  b.box('waterSurface', straightLen, 0.12, r * 2 - 0.9, 0, 5.45, 0, COL.waterBiofloc, { groundAO: false });
  for (const sx of [-straightLen * 0.5, straightLen * 0.5]) {
    b.disc('waterSurface', r - 0.45, 20, sx, 5.52, 0, COL.waterBiofloc);
  }
  // Center longitudinal partition baffle dividing flow lanes
  b.box('stainlessSteel', straightLen - 0.8, 6.1, 0.26, 0, 3.35, 0, COL.stainlessMid, { groundAO: false });
  // Regenerative air blower + stainless airlift manifold pipe on north rim
  b.box('darkAnodized', 2.4, 2.2, 2.1, -6.2, 7.15, -r + 0.3, COL.anodizedCharcoal, { groundAO: false });
  b.cyl('stainlessSteel', 0.20, 0.20, straightLen + 1.4, 10, 0, 6.68, -r + 0.35, COL.stainlessBright, { rz: Math.PI * 0.5, groundAO: false });
  b.box('ledAccentCyan', 0.55, 0.18, 0.08, -6.2, 7.55, -r + 1.4, COL.cyanReadout, { groundAO: false });
}

// ---------------------------------------------------------------------------
// Public Dispatcher
// ---------------------------------------------------------------------------

function buildByStyle(style: HardwareVisualStyle, b: VariantBuilder): void {
  switch (style) {
    case 'humidifier-ultrasonic': buildUltrasonicTower(b); break;
    case 'humidifier-wick': buildWickConsole(b); break;
    case 'humidifier-fogger': buildCentrifugalFogger(b); break;
    case 'led-bar-array': buildLedBarArray(b); break;
    case 'led-quantum-board': buildLedQuantumBoard(b); break;
    case 'led-strip-rack': buildLedStripRack(b); break;
    case 'led-clone-bar': buildLedCloneBar(b); break;
    case 'fan-inline-duct': buildInlineDuctFan(b); break;
    case 'fan-louver-exhaust': buildLouverExhaustFan(b); break;
    case 'fan-oscillating-clip': buildOscillatingClipFan(b); break;
    case 'fan-wall-circulator': buildWallCirculatorFan(b); break;
    case 'dehum-compact-floor': buildCompactFloorDehum(b); break;
    case 'dehum-commercial-overhead': buildCommercialOverheadDehum(b); break;
    case 'hvac-mini-split': buildHvacMiniSplit(b); break;
    case 'hvac-commercial-rtu': buildHvacCommercialRtu(b); break;
    case 'heater-ceramic': buildCeramicHeater(b); break;
    case 'heater-forced-air': buildForcedAirHeater(b); break;
    case 'co2-cylinder': buildCo2Cylinder(b); break;
    case 'co2-burner': buildCo2Burner(b); break;
    case 'reservoir-sump': buildReservoirSump(b); break;
    case 'reservoir-chilled-rdwc': buildReservoirChilledRdwc(b); break;
    case 'reservoir-bulk': buildReservoirBulk(b); break;
    case 'controller-vpd-hub': buildVpdControllerHub(b); break;
    case 'sensor-canopy-probe': buildCanopyProbe(b); break;
    case 'tank-round-ras': buildRoundRasTank(b); break;
    case 'tank-biofloc-raceway': buildBioflocRaceway(b); break;
  }
}

export function makeRealEquipmentVariant(
  slug: string,
  variantId: string,
  _options?: RealEquipmentOptions,
): THREE.Group | null {
  const spec = hardwareVariantById(variantId);
  if (!spec || spec.slug !== slug) return null;
  const b = new VariantBuilder();
  buildByStyle(spec.visualStyle, b);
  return b.buildGroup(`real-variant:${spec.id}`, spec.id, spec.visualStyle);
}
