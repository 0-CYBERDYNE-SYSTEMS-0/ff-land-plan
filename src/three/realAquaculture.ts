/**
 * Photoreal PBR 3D aquaculture & RAS equipment templates at 10 cm = 1 unit,
 * horizontally centered at `(x = 0, z = 0)` and grounded cleanly at `y = 0`.
 *
 * Uses `getRealEquipmentMaterials()` from `@/three/realEquipment` so every
 * material shares the curated CEA PBR library and carries
 * `userData.photoreal = true`. 100% deterministic (zero `Math.random`) and
 * 100% Node/Vitest-safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {
  getRealEquipmentMaterials,
  type EquipMaterialKey,
} from '@/three/realEquipment';

export const REAL_AQUACULTURE_SLUGS: ReadonlySet<string> = new Set([
  'shrimp-raceway',
  'drum-filter',
  'air-blower',
  'paddlewheel-aerator',
]);

export function isRealAquacultureSlug(slug: string): boolean {
  return REAL_AQUACULTURE_SLUGS.has(slug);
}

const NON_SHADOW_MATS = new Set<EquipMaterialKey>([
  'waterSurface',
  'clearPoly',
  'ledWarmHdr',
  'ledAccentCyan',
]);

const COL = {
  hdpeCharcoal: 0x262d35,
  hdpeAqua: 0x1e6073,
  hdpeRim: 0x358298,
  waterBiofloc: 0x217a7a,
  waterClear: 0x238ca0,
  stainlessBright: 0xe6ecf1,
  stainlessMid: 0xcdd6de,
  galvSilver: 0xc1cbd4,
  anodizedCharcoal: 0x2b323b,
  anodizedSlate: 0x3c4652,
  anodizedDark: 0x1c2127,
  whiteAbs: 0xf0f4f7,
  brassBright: 0xd8ae4d,
  castAlum: 0xbac4ce,
  pontoonBlue: 0x1c698e,
  paddleYellow: 0xf0b516,
  motorSlate: 0x2e4152,
  greenLed: 0x8dffaa,
  cyanReadout: 0xffffff,
};

const tmpColor = new THREE.Color();

function applyBoxUVs(geo: THREE.BufferGeometry, uvScale = 0.14): void {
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

class AquaBuilder {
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
    opts: { rx?: number; ry?: number; rz?: number } = {},
  ): void {
    const raw = new THREE.BoxGeometry(w, h, d);
    const nonIdx = raw.toNonIndexed();
    raw.dispose();
    applyBoxUVs(nonIdx);
    if (opts.rx || opts.ry || opts.rz) {
      nonIdx.applyMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(
          new THREE.Euler(opts.rx ?? 0, opts.ry ?? 0, opts.rz ?? 0, 'YXZ'),
        ),
      );
    }
    nonIdx.translate(cx, cy, cz);
    this.push(matKey, normalizeGeo(nonIdx, colorHex));
    nonIdx.dispose();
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
    matKey: EquipMaterialKey,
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

  disc(
    matKey: EquipMaterialKey,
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
    const mats = getRealEquipmentMaterials();
    const grp = new THREE.Group();
    grp.name = name;
    grp.userData = { photoreal: true, aquacultureSlug: slug };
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
    const bbox = new THREE.Box3().setFromObject(grp);
    if (Number.isFinite(bbox.min.y) && Math.abs(bbox.min.y) > 1e-4) {
      grp.position.y -= bbox.min.y;
    }
    return grp;
  }
}

function buildShrimpRaceway(): THREE.Group {
  const b = new AquaBuilder();
  const straightLen = 12.0;
  const r = 4.2;
  const wallH = 6.2;

  // Heavy insulated charcoal HDPE base pad
  b.box('charcoalTray', straightLen + r * 2, 0.4, r * 2 + 0.3, 0, 0.2, 0, COL.hdpeCharcoal);

  // Oblong straight walls + rounded capsule ends
  b.box('whiteAbs', straightLen, wallH, 0.55, 0, 0.4 + wallH * 0.5, -r + 0.275, COL.hdpeAqua);
  b.box('whiteAbs', straightLen, wallH, 0.55, 0, 0.4 + wallH * 0.5, r - 0.275, COL.hdpeAqua);
  for (const sx of [-straightLen * 0.5, straightLen * 0.5]) {
    b.cyl('whiteAbs', r, r, wallH, 24, sx, 0.4 + wallH * 0.5, 0, COL.hdpeAqua);
    b.torus('whiteAbs', r, 0.26, 8, 24, sx, 0.4 + wallH, 0, COL.hdpeRim, { rx: Math.PI * 0.5 });
  }
  // Raised perimeter stiffening rim lip
  b.box('whiteAbs', straightLen, 0.46, 0.72, 0, 0.4 + wallH, -r + 0.275, COL.hdpeRim);
  b.box('whiteAbs', straightLen, 0.46, 0.72, 0, 0.4 + wallH, r - 0.275, COL.hdpeRim);

  // Center longitudinal flow-divider baffle separating counter-rotating channels
  b.box('darkAnodized', straightLen - 0.6, wallH + 0.25, 0.28, 0, 0.4 + wallH * 0.5, 0, COL.anodizedSlate);

  // Translucent aqua biofloc water plane across straight run & ends
  b.box('waterSurface', straightLen, 0.14, r * 2 - 0.9, 0, 0.4 + wallH - 0.75, 0, COL.waterBiofloc);
  for (const sx of [-straightLen * 0.5, straightLen * 0.5]) {
    b.disc('waterSurface', r - 0.42, 22, sx, 0.4 + wallH - 0.67, 0, COL.waterBiofloc);
  }

  // Stainless airlift diffuser manifold & vertical drop pipes along both sides
  b.cyl('stainlessSteel', 0.20, 0.20, straightLen + 1.2, 10, 0, 0.4 + wallH + 0.48, -r + 0.3, COL.stainlessBright, { rz: Math.PI * 0.5 });
  for (let i = -2; i <= 2; i++) {
    const px = i * 2.4;
    b.cyl('stainlessSteel', 0.11, 0.11, 2.2, 8, px, 0.4 + wallH - 0.5, -r + 0.3, COL.galvSilver);
    b.cyl('stainlessSteel', 0.11, 0.11, 2.2, 8, px, 0.4 + wallH - 0.5, -0.35, COL.stainlessMid);
  }
  return b.buildGroup('real-aqua:shrimp-raceway', 'shrimp-raceway');
}

function buildDrumFilter(): THREE.Group {
  const b = new AquaBuilder();
  // Skid base linking rotary micro-screen drum (-X) and MBBR biofilter (+X)
  b.box('darkAnodized', 11.4, 0.36, 6.0, 0, 0.18, 0, COL.anodizedDark);

  // Stainless rotary micro-screen drum housing (-X)
  b.box('stainlessSteel', 5.2, 4.6, 4.8, -2.8, 2.66, 0, COL.stainlessMid);
  // Horizontal cylindrical screen drum visible behind clear polycarbonate sight cover
  b.cyl('stainlessSteel', 1.75, 1.75, 4.2, 20, -2.8, 3.05, 0, COL.stainlessBright, { rz: Math.PI * 0.5 });
  b.box('clearPoly', 4.6, 1.45, 3.8, -2.8, 5.15, 0, COL.whiteAbs);
  b.box('stainlessSteel', 4.8, 0.22, 4.0, -2.8, 5.96, 0, COL.galvSilver);
  // Backwash spray bar & electrical control box
  b.cyl('brass', 0.18, 0.18, 4.9, 10, -2.8, 4.92, -1.35, COL.brassBright, { rz: Math.PI * 0.5 });
  b.box('whiteAbs', 1.6, 2.2, 0.85, -4.6, 4.0, 2.65, COL.whiteAbs);
  b.box('ledAccentCyan', 0.72, 0.32, 0.08, -4.6, 4.45, 3.1, COL.cyanReadout);

  // Adjacent circular MBBR moving-bed biofilter tank (+X)
  b.cyl('whiteAbs', 2.45, 2.45, 5.1, 22, 2.9, 2.91, 0, COL.hdpeAqua);
  b.torus('whiteAbs', 2.48, 0.18, 8, 22, 2.9, 5.48, 0, COL.hdpeRim, { rx: Math.PI * 0.5 });
  b.disc('waterSurface', 2.25, 20, 2.9, 5.15, 0, COL.waterClear);

  // PVC transfer manifold bridge between drum filter & biofilter
  b.cyl('darkAnodized', 0.42, 0.42, 2.4, 12, 0.25, 2.2, 0, COL.anodizedCharcoal, { rz: Math.PI * 0.5 });
  b.cyl('darkAnodized', 0.36, 0.36, 2.4, 12, 0.25, 4.0, 0.9, COL.anodizedSlate, { rz: Math.PI * 0.5 });
  return b.buildGroup('real-aqua:drum-filter', 'drum-filter');
}

function buildAirBlower(): THREE.Group {
  const b = new AquaBuilder();
  // Heavy vibration-isolated steel baseplate + rubber mounts
  b.box('darkAnodized', 5.2, 0.28, 3.4, 0, 0.36, 0, COL.anodizedCharcoal);
  for (const sx of [-2.0, 2.0]) {
    for (const sz of [-1.2, 1.2]) {
      b.cyl('charcoalTray', 0.32, 0.36, 0.22, 10, sx, 0.11, sz, COL.anodizedDark);
    }
  }
  // Regenerative cast-aluminum ring blower snail-housing (-X)
  b.cyl('stainlessSteel', 1.65, 1.65, 1.35, 22, -1.15, 2.15, 0, COL.castAlum, { rz: Math.PI * 0.5 });
  b.torus('stainlessSteel', 1.55, 0.34, 10, 22, -1.15, 2.15, 0, COL.stainlessMid, { ry: Math.PI * 0.5 });
  // Twin vertical intake/discharge silencer ports + brass pressure relief manifold
  for (const sz of [-0.55, 0.55]) {
    b.cyl('darkAnodized', 0.34, 0.34, 1.15, 12, -1.15, 3.92, sz, COL.anodizedSlate);
    b.cyl('brass', 0.22, 0.22, 0.28, 10, -1.15, 4.55, sz, COL.brassBright);
  }
  b.cyl('whiteAbs', 0.38, 0.38, 0.16, 14, -1.15, 4.45, 0.92, COL.whiteAbs, { rx: Math.PI * 0.5 });

  // Finned TEFC electric drive motor cylinder (+X)
  b.cyl('darkAnodized', 1.05, 1.05, 2.65, 18, 1.1, 2.05, 0, COL.motorSlate, { rz: Math.PI * 0.5 });
  for (let i = 0; i < 6; i++) {
    b.torus('darkAnodized', 1.08, 0.05, 6, 18, 0.15 + i * 0.38, 2.05, 0, COL.anodizedSlate, { ry: Math.PI * 0.5 });
  }
  b.box('darkAnodized', 0.85, 0.55, 0.85, 1.1, 3.2, 0, COL.anodizedDark);
  b.box('ledAccentCyan', 0.24, 0.14, 0.08, 1.1, 3.25, 0.45, COL.greenLed);
  return b.buildGroup('real-aqua:air-blower', 'air-blower');
}

function buildPaddlewheelAerator(): THREE.Group {
  const b = new AquaBuilder();
  // Twin buoyant tapered pontoons running along Z
  for (const sx of [-4.2, 4.2]) {
    b.box('whiteAbs', 1.45, 1.15, 8.2, sx, 0.58, 0, COL.pontoonBlue);
    b.cyl('whiteAbs', 0.72, 0.72, 1.15, 14, sx, 0.58, -4.1, COL.pontoonBlue);
    b.cyl('whiteAbs', 0.72, 0.72, 1.15, 14, sx, 0.58, 4.1, COL.pontoonBlue);
  }
  // Galvanized steel bridge cross-rails uniting pontoons
  for (const sz of [-2.4, 2.4]) {
    b.box('stainlessSteel', 8.8, 0.26, 0.34, 0, 1.28, sz, COL.galvSilver);
  }
  // Central weatherproof motor gearbox hood
  b.box('darkAnodized', 2.2, 1.65, 2.4, 0, 2.15, 0, COL.motorSlate);
  b.box('whiteAbs', 2.4, 0.28, 2.6, 0, 3.05, 0, COL.whiteAbs);
  b.box('ledAccentCyan', 0.45, 0.18, 0.08, 0, 2.5, 1.24, COL.greenLed);

  // Horizontal stainless drive shaft spanning between twin paddlewheel drums
  const shaftY = 1.62;
  b.cyl('stainlessSteel', 0.14, 0.14, 7.6, 10, 0, shaftY, 0, COL.stainlessBright, { rz: Math.PI * 0.5 });

  // Twin spoked yellow/dark paddlewheel drums
  for (const px of [-2.35, 2.35]) {
    b.cyl('darkAnodized', 0.42, 0.42, 1.65, 12, px, shaftY, 0, COL.anodizedDark, { rz: Math.PI * 0.5 });
    for (const dx of [-0.65, 0.65]) {
      b.torus('whiteAbs', 1.38, 0.08, 6, 18, px + dx, shaftY, 0, COL.paddleYellow, { ry: Math.PI * 0.5 });
    }
    // 8 radial paddle spokes/blades around each drum
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      const py = shaftY + Math.sin(a) * 1.15;
      const pz = Math.cos(a) * 1.15;
      b.box('whiteAbs', 1.48, 0.14, 0.58, px, py, pz, COL.paddleYellow, { rx: a });
    }
  }
  return b.buildGroup('real-aqua:paddlewheel-aerator', 'paddlewheel-aerator');
}

export function makeRealAquacultureAsset(slug: string): THREE.Group | null {
  switch (slug) {
    case 'shrimp-raceway':
      return buildShrimpRaceway();
    case 'drum-filter':
      return buildDrumFilter();
    case 'air-blower':
      return buildAirBlower();
    case 'paddlewheel-aerator':
      return buildPaddlewheelAerator();
    default:
      return null;
  }
}
