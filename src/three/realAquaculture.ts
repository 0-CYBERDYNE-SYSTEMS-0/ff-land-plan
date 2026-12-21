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

type AquaMaterialKey = EquipMaterialKey | 'marineFiberglass';

const NON_SHADOW_MATS = new Set<AquaMaterialKey>([
  'waterSurface',
  'clearPoly',
  'ledWarmHdr',
  'ledAccentCyan',
]);

let sharedMarineFiberglassMat: THREE.MeshStandardMaterial | null = null;
function getMarineFiberglassMat(): THREE.MeshStandardMaterial {
  if (!sharedMarineFiberglassMat) {
    sharedMarineFiberglassMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.42,
      metalness: 0.08,
      envMapIntensity: 0.50,
      vertexColors: true,
    });
    sharedMarineFiberglassMat.userData = { photoreal: true, matKey: 'aqua:fiberglass' };
  }
  return sharedMarineFiberglassMat;
}

const COL = {
  hdpeCharcoal: 0x22282f,
  hdpeAqua: 0x174d5e,
  hdpeRim: 0x266578,
  hdpeFlange: 0x1c242b,
  waterBiofloc: 0x62663a,
  waterClear: 0x1d7588,
  stainlessBright: 0xe6ecf1,
  stainlessMid: 0xcdd6de,
  galvSilver: 0xc1cbd4,
  anodizedCharcoal: 0x262d35,
  anodizedSlate: 0x35404b,
  anodizedDark: 0x1a2026,
  whiteAbs: 0xeaeff3,
  brassBright: 0xd8ae4d,
  castAlum: 0xbac4ce,
  pontoonBlue: 0x18526e,
  paddleYellow: 0xe6a814,
  motorSlate: 0x2b3d4e,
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
  private buckets = new Map<AquaMaterialKey, THREE.BufferGeometry[]>();

  private push(matKey: AquaMaterialKey, geo: THREE.BufferGeometry): void {
    let list = this.buckets.get(matKey);
    if (!list) {
      list = [];
      this.buckets.set(matKey, list);
    }
    list.push(geo);
  }

  box(
    matKey: AquaMaterialKey,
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
    matKey: AquaMaterialKey,
    rTop: number,
    rBot: number,
    len: number,
    segs: number,
    cx: number,
    cy: number,
    cz: number,
    colorHex: number,
    opts: { rx?: number; ry?: number; rz?: number; openEnded?: boolean; half?: boolean } = {},
  ): void {
    const raw = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, opts.openEnded ?? false, 0, opts.half ? Math.PI : Math.PI * 2);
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

  racewayEnd(x: number, radius: number, height: number): void {
    // Turn the wall profile back down on the inside so both faces have
    // outward normals and the liner joins the straight walls at full depth.
    const profile = [
      new THREE.Vector2(radius, 0),
      new THREE.Vector2(radius, height),
      new THREE.Vector2(radius - 0.55, height),
      new THREE.Vector2(radius - 0.55, 0),
    ];
    const raw = new THREE.LatheGeometry(profile, 20, x < 0 ? Math.PI : 0, Math.PI);
    raw.translate(x, 0.4, 0);
    this.push('marineFiberglass', normalizeGeo(raw, COL.hdpeAqua));
    raw.dispose();
  }

  torus(
    matKey: AquaMaterialKey,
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
    matKey: AquaMaterialKey,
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
      const mat = matKey === 'marineFiberglass' ? getMarineFiberglassMat() : mats[matKey];
      const mesh = new THREE.Mesh(merged, mat);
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

  // Oblong straight satin marine-teal fiberglass walls + rounded capsule ends
  b.box('marineFiberglass', straightLen, wallH, 0.55, 0, 0.4 + wallH * 0.5, -r + 0.275, COL.hdpeAqua);
  b.box('marineFiberglass', straightLen, wallH, 0.55, 0, 0.4 + wallH * 0.5, r - 0.275, COL.hdpeAqua);
  for (const sx of [-straightLen * 0.5, straightLen * 0.5]) {
    b.racewayEnd(sx, r, wallH);
    // Darker structural bolted rim flange & mid-height stiffening rib band
    b.torus('darkAnodized', r - 0.22, 0.34, 8, 24, sx, 0.4 + wallH, 0, COL.hdpeFlange,
      { rx: Math.PI * 0.5, rz: -Math.sign(sx) * Math.PI / 2, arc: Math.PI });
    b.torus('darkAnodized', r + 0.04, 0.14, 6, 20, sx, 0.4 + wallH * 0.55, 0, COL.anodizedSlate,
      { rx: Math.PI * 0.5, rz: -Math.sign(sx) * Math.PI / 2, arc: Math.PI });
    b.torus('charcoalTray', r + 0.12, 0.18, 6, 20, sx, 0.56, 0, COL.hdpeCharcoal,
      { rx: Math.PI * 0.5, rz: -Math.sign(sx) * Math.PI / 2, arc: Math.PI });
  }
  // Darker structural bolted perimeter top flange & grounded base skirt
  b.box('darkAnodized', straightLen, 0.50, 0.80, 0, 0.4 + wallH, -r + 0.275, COL.hdpeFlange);
  b.box('darkAnodized', straightLen, 0.50, 0.80, 0, 0.4 + wallH, r - 0.275, COL.hdpeFlange);
  b.box('marineFiberglass', straightLen, 0.22, 0.72, 0, 0.4 + wallH + 0.08, -r + 0.275, COL.hdpeRim);
  b.box('marineFiberglass', straightLen, 0.22, 0.72, 0, 0.4 + wallH + 0.08, r - 0.275, COL.hdpeRim);
  // Mid-height stiffening rib bands + vertical structural pilasters & stainless bolt heads
  for (const sz of [-r - 0.04, r + 0.04]) {
    b.box('darkAnodized', straightLen + 0.1, 0.28, 0.18, 0, 0.4 + wallH * 0.55, sz, COL.anodizedSlate);
    b.box('charcoalTray', straightLen + 0.12, 0.36, 0.26, 0, 0.56, sz, COL.hdpeCharcoal);
    for (let i = -2; i <= 2; i++) {
      const px = i * 2.75;
      b.box('darkAnodized', 0.34, wallH + 0.12, 0.22, px, 0.4 + wallH * 0.5, sz, COL.hdpeFlange);
      b.cyl('stainlessSteel', 0.065, 0.065, 0.08, 6, px, 0.4 + wallH, sz + Math.sign(sz) * 0.18, COL.stainlessBright, { rx: Math.PI / 2 });
    }
  }

  // Center longitudinal flow-divider baffle separating counter-rotating channels
  b.box('darkAnodized', straightLen - 0.6, wallH + 0.25, 0.28, 0, 0.4 + wallH * 0.5, 0, COL.anodizedSlate);

  // Use the opaque low-metallic finish for turbid water without altering
  // the shared translucent material used by clean-water equipment.
  const waterY = 0.4 + wallH - 0.67;
  b.box('whiteAbs', straightLen, 0.12, r * 2 - 1, 0, waterY - 0.06, 0, COL.waterBiofloc);
  for (const sign of [-1, 1]) {
    b.cyl('whiteAbs', r - 0.5, r - 0.5, 0.12, 20, sign * straightLen / 2, waterY - 0.06, 0, COL.waterBiofloc,
      { half: true, ry: sign < 0 ? Math.PI : 0 });
    b.box('whiteAbs', 10.8, 0.034, 0.095, 0, waterY, sign * 0.18, 0xdadbc3);
    for (let i = 0; i < 31; i++) {
      b.disc('whiteAbs', 0.045 + 0.012 * (i % 5), 7, -5.25 + i * 0.35, waterY + 0.02,
        sign * (0.23 + 0.045 * Math.sin(i * 3.7)), 0xf1eedb);
    }
  }

  // Cantilevered demand feeder, visible pellet fill and metering shoe.
  b.box('stainlessSteel', 0.18, 3.5, 0.24, 3, 8.4, 3.92, COL.stainlessMid);
  b.box('stainlessSteel', 0.28, 0.16, 2.54, 3, 10.1, 2.77, COL.stainlessBright);
  b.box('stainlessSteel', 0.12, 0.12, 1.63, 3, 9.51, 3.35, COL.galvSilver, { rx: Math.PI / 4 });
  b.cyl('clearPoly', 1.03, 0.21, 2.1, 24, 3, 9, 1.65, COL.whiteAbs);
  b.cyl('charcoalTray', 0.72, 0.16, 1.46, 24, 3, 8.7, 1.65, 0x956139);
  b.cyl('darkAnodized', 1.08, 1.08, 0.14, 24, 3, 10.07, 1.65, COL.anodizedSlate);
  b.box('whiteAbs', 0.63, 0.31, 0.51, 3, 7.86, 1.65, COL.whiteAbs);
  b.cyl('darkAnodized', 0.12, 0.18, 0.46, 12, 3, 7.5, 1.65, COL.anodizedDark);

  // Return over the near rim and low valved drain along the base with bolted bulkhead collars.
  b.cyl('whiteAbs', 0.16, 0.16, 6.3, 14, -4, 3.92, 4.38, COL.whiteAbs);
  b.cyl('darkAnodized', 0.26, 0.26, 0.18, 12, -4, 6.55, 4.38, COL.hdpeFlange);
  b.cyl('whiteAbs', 0.18, 0.18, 1.44, 14, -4, 7, 3.79, COL.whiteAbs, { rx: Math.PI / 2 });
  b.cyl('whiteAbs', 0.17, 0.17, 0.63, 14, -4, 6.73, 3.22, COL.whiteAbs);
  b.cyl('whiteAbs', 0.19, 0.19, 9, 14, 0, 0.86, 4.38, COL.whiteAbs, { rz: Math.PI / 2 });
  b.cyl('whiteAbs', 0.2, 0.2, 0.65, 12, 4, 0.86, 4.15, COL.whiteAbs, { rx: Math.PI / 2 });
  b.cyl('darkAnodized', 0.34, 0.34, 0.16, 12, 4, 0.86, 4.10, COL.hdpeFlange, { rx: Math.PI / 2 });
  b.cyl('darkAnodized', 0.28, 0.28, 0.22, 10, -2.5, 0.86, 4.38, COL.anodizedSlate, { rz: Math.PI / 2 });
  b.cyl('brass', 0.27, 0.27, 0.48, 10, 3, 0.86, 4.38, COL.brassBright, { rz: Math.PI / 2 });
  b.box('whiteAbs', 0.78, 0.13, 0.17, 3, 1.16, 4.38, 0xca4128);

  // Stainless airlift diffuser manifold & vertical drop pipes along both sides
  b.cyl('stainlessSteel', 0.20, 0.20, straightLen + 1.2, 10, 0, 0.4 + wallH + 0.48, -r + 0.3, COL.stainlessBright, { rz: Math.PI * 0.5 });
  for (let i = -2; i <= 2; i++) {
    const px = i * 2.4;
    b.cyl('stainlessSteel', 0.11, 0.11, 3.55, 8, px, 7.08, -2.125, COL.stainlessMid, { rx: Math.PI / 2 });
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

  // Adjacent circular MBBR moving-bed biofilter tank (+X) — satin marine fiberglass + structural ribs
  b.cyl('marineFiberglass', 1.88, 1.88, 5.1, 28, 3.53, 2.91, -0.52, COL.hdpeAqua, { openEnded: true });
  b.torus('darkAnodized', 1.92, 0.17, 8, 28, 3.53, 5.48, -0.52, COL.hdpeFlange, { rx: Math.PI / 2 });
  // Grounded base collar skirt & dual mid-height reinforcing flange rings
  b.cyl('charcoalTray', 2.02, 2.04, 0.38, 28, 3.53, 0.52, -0.52, COL.hdpeCharcoal);
  b.torus('darkAnodized', 1.92, 0.10, 6, 28, 3.53, 2.15, -0.52, COL.anodizedSlate, { rx: Math.PI / 2 });
  b.torus('darkAnodized', 1.92, 0.10, 6, 28, 3.53, 3.85, -0.52, COL.anodizedSlate, { rx: Math.PI / 2 });
  // Vertical bolted stiffening ribs around biofilter perimeter
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.35;
    const rx = 3.53 + Math.cos(a) * 1.93;
    const rz = -0.52 + Math.sin(a) * 1.93;
    b.box('darkAnodized', 0.18, 4.95, 0.18, rx, 2.95, rz, COL.hdpeFlange, { ry: -a });
    b.cyl('stainlessSteel', 0.055, 0.055, 0.08, 6, rx, 5.48, rz, COL.stainlessBright);
  }
  b.disc('waterSurface', 1.87, 28, 3.53, 5.15, -0.52, COL.waterClear);
  b.cyl('whiteAbs', 0.29, 0.29, 2.45, 14, 0.82, 2.2, 0, COL.whiteAbs, { rz: Math.PI / 2 });
  b.cyl('darkAnodized', 0.42, 0.42, 0.20, 12, 1.66, 2.2, 0, COL.hdpeFlange, { rz: Math.PI / 2 });
  b.cyl('darkAnodized', 0.42, 0.42, 0.20, 12, -0.22, 2.2, 0, COL.hdpeFlange, { rz: Math.PI / 2 });

  // Acrylic fractionator, aerated core, tapered neck and collection cup.
  const x = 0.8;
  b.cyl('darkAnodized', 0.92, 0.92, 0.44, 20, x, 0.58, -1.72, COL.anodizedSlate);
  b.cyl('clearPoly', 0.8, 0.8, 7, 24, x, 4.3, -1.72, COL.whiteAbs);
  b.cyl('whiteAbs', 0.54, 0.38, 6.68, 16, x, 4.14, -1.72, 0x96c9cb);
  for (const y of [0.9, 4.1, 7.74]) b.torus('stainlessSteel', 0.81, 0.068, 6, 20, x, y, -1.72, COL.stainlessBright, { rx: Math.PI / 2 });
  b.cyl('clearPoly', 0.36, 0.8, 0.84, 20, x, 8.22, -1.72, COL.whiteAbs);
  b.cyl('whiteAbs', 0.33, 0.56, 1.25, 16, x, 8.07, -1.72, 0xfff5da);
  b.cyl('whiteAbs', 0.97, 0.82, 0.91, 24, x, 9.06, -1.72, COL.whiteAbs);
  b.cyl('darkAnodized', 1, 1, 0.12, 24, x, 9.57, -1.72, COL.anodizedSlate);
  b.cyl('whiteAbs', 0.14, 0.14, 1.76, 12, x, 2.2, -0.86, COL.whiteAbs, { rx: Math.PI / 2 });

  // Cone-bottom swirl separator and UV-C canister in the front service bay.
  b.cyl('whiteAbs', 0.91, 0.91, 2.52, 20, x, 3.5, 1.8, COL.whiteAbs);
  b.cyl('whiteAbs', 0.91, 0.16, 1.42, 20, x, 1.53, 1.8, COL.whiteAbs);
  b.cyl('brass', 0.17, 0.17, 0.55, 10, x, 0.62, 1.8, COL.brassBright);
  b.cyl('darkAnodized', 0.96, 0.96, 0.16, 20, x, 4.8, 1.8, COL.anodizedSlate);
  b.cyl('whiteAbs', 0.17, 0.17, 1.44, 12, 0.12, 3.95, 1.8, COL.whiteAbs, { rz: Math.PI / 2 });
  b.cyl('whiteAbs', 0.16, 0.16, 4, 12, 2.73, 3.14, 2.1, COL.whiteAbs, { rz: Math.PI / 2 });
  b.cyl('darkAnodized', 0.43, 0.43, 2.42, 18, 3.2, 3.14, 2.1, 0x10131a, { rz: Math.PI / 2 });
  for (const cx of [2.1, 4.3]) b.cyl('stainlessSteel', 0.47, 0.47, 0.13, 16, cx, 3.14, 2.1, COL.stainlessMid, { rz: Math.PI / 2 });
  b.cyl('whiteAbs', 0.16, 0.16, 1.62, 12, 4.65, 3.14, 1.36, COL.whiteAbs, { rx: Math.PI / 2 });
  return b.buildGroup('real-aqua:drum-filter', 'drum-filter');
}

function buildAirBlower(): THREE.Group {
  const b = new AquaBuilder();
  // Heavy vibration-isolated steel baseplate + rubber mounts
  b.box('darkAnodized', 5.2, 0.28, 3.4, 0, 0.36, 0, COL.anodizedCharcoal);
  for (const sx of [-2.0, 2.0]) {
    for (const sz of [-1.2, 1.2]) {
      b.box('charcoalTray', 0.85, 0.12, 0.76, sx, 0.06, sz, 0x101519);
      b.cyl('charcoalTray', 0.32, 0.36, 0.12, 10, sx, 0.16, sz, COL.anodizedDark);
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
  // Pleated intake silencer and a tee with two collared PVC outlets.
  b.cyl('charcoalTray', 0.54, 0.54, 1.28, 20, -1.15, 5.26, -0.55, COL.anodizedDark);
  for (let i = 0; i < 6; i++) {
    b.cyl('darkAnodized', 0.59, 0.59, 0.075, 20, -1.15, 4.72 + i * 0.22, -0.55, COL.anodizedSlate);
  }
  b.cyl('whiteAbs', 0.18, 0.18, 3.24, 16, 0.32, 4.71, 0.55, COL.whiteAbs, { rz: Math.PI / 2 });
  for (const x of [0.42, 1.81]) {
    b.cyl('whiteAbs', 0.19, 0.19, 1.1, 16, x, 4.71, 0.97, COL.whiteAbs, { rx: Math.PI / 2 });
    b.cyl('whiteAbs', 0.25, 0.25, 0.25, 16, x, 4.71, 1.48, COL.whiteAbs, { rx: Math.PI / 2 });
    b.cyl('charcoalTray', 0.16, 0.16, 0.02, 16, x, 4.71, 1.61, COL.anodizedDark, { rx: Math.PI / 2 });
  }
  b.cyl('brass', 0.09, 0.09, 0.46, 10, -0.5, 4.97, 0.55, COL.brassBright);
  b.cyl('brass', 0.44, 0.44, 0.25, 24, -0.5, 5.55, 0.55, COL.brassBright, { rx: Math.PI / 2 });
  b.cyl('whiteAbs', 0.36, 0.36, 0.025, 24, -0.5, 5.55, 0.68, COL.whiteAbs, { rx: Math.PI / 2 });
  b.box('darkAnodized', 0.035, 0.34, 0.022, -0.43, 5.63, 0.7, 0xc93820, { rz: -0.72 });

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
  // Twin buoyant tapered marine fiberglass pontoons running along Z
  for (const sx of [-4.2, 4.2]) {
    b.box('marineFiberglass', 1.45, 1.15, 8.2, sx, 0.58, 0, COL.pontoonBlue);
    b.cyl('marineFiberglass', 0.72, 0.72, 1.15, 14, sx, 0.58, -4.1, COL.pontoonBlue);
    b.cyl('marineFiberglass', 0.72, 0.72, 1.15, 14, sx, 0.58, 4.1, COL.pontoonBlue);
    b.box('darkAnodized', 1.56, 0.14, 8.2, sx, 1.12, 0, COL.hdpeFlange);
  }
  for (const x of [-4.2, 4.2]) {
    for (const z of [-4, 4]) {
      b.box('stainlessSteel', 0.64, 0.09, 0.4, x, 1.18, z, COL.galvSilver);
      b.torus('stainlessSteel', 0.24, 0.057, 7, 16, x, 1.4, z, COL.stainlessBright);
    }
  }
  // Galvanized steel bridge cross-rails uniting pontoons
  for (const sz of [-2.4, 2.4]) {
    b.box('stainlessSteel', 8.8, 0.26, 0.34, 0, 1.28, sz, COL.galvSilver);
  }
  // Central weatherproof motor gearbox hood
  b.box('darkAnodized', 2.2, 1.65, 2.4, 0, 2.15, 0, COL.motorSlate);
  b.box('whiteAbs', 2.4, 0.28, 2.6, 0, 3.05, 0, COL.whiteAbs);
  b.box('ledAccentCyan', 0.45, 0.18, 0.08, 0, 2.5, 1.24, COL.greenLed);

  b.box('darkAnodized', 1.16, 0.56, 0.94, 0, 3.45, 0, COL.anodizedSlate);
  b.box('whiteAbs', 1.24, 0.12, 1.02, 0, 3.76, 0, COL.whiteAbs);
  b.cyl('whiteAbs', 0.19, 0.19, 0.38, 6, 0.22, 3.45, 0.62, 0xff6811, { rx: Math.PI / 2 });
  b.cyl('charcoalTray', 0.096, 0.096, 0.48, 10, 0.22, 3.45, 1.04, COL.anodizedDark, { rx: Math.PI / 2 });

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
      // Local +Z points radially outward. Molded lips curl toward the scoop.
      b.box('whiteAbs', 1.48, 0.1, 0.76, px, py, pz, COL.paddleYellow, { rx: -a });
      b.box('whiteAbs', 1.48, 0.18, 0.09, px, py + 0.34 * Math.sin(a) + 0.06 * Math.cos(a),
        pz + 0.34 * Math.cos(a) - 0.06 * Math.sin(a), 0xe8950a, { rx: -a });
      for (const dx of [-0.65, 0.65]) {
        b.box('whiteAbs', 0.085, 0.09, 1.03, px + dx, shaftY + Math.sin(a) * 0.88,
          Math.cos(a) * 0.88, COL.paddleYellow, { rx: -a });
      }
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
