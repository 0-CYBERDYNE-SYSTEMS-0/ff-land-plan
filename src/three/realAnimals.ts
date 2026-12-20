/**
 * Photoreal sculpted, articulated 3D farm animals for World3D.
 *
 * Replaces blocky voxel creatures in World3D while keeping `src/creative/**`
 * untouched. Every creature is authored in real-world metric proportions with:
 *  - Local forward facing `+Z`, up `+Y`, base seated cleanly at `y = 0`.
 *  - Organic smooth geometry (`LatheGeometry`, `SphereGeometry`, `CapsuleGeometry`,
 *    `CylinderGeometry`, `TubeGeometry`, contoured wing meshes) with calibrated
 *    PBR `MeshStandardMaterial`s and smooth per-vertex plumage/coat shading.
 *  - Articulated named rig stored in `root.userData.rig` (e.g. `body`, `head`,
 *    `tail`, `wingL`, `wingR`, legs, ears) and zero-allocation per-frame
 *    `tickReal*(obj, t)` animation functions matching `animals.ts`.
 *  - 100% deterministic (zero `Math.random()`) and Node/Vitest-safe (graceful
 *    fallback when `document` is absent).
 *  - Shared module-cached materials tagged `userData.shared = true` so
 *    `disposeAnimals` frees per-creature geometries without double-disposing
 *    shared materials or textures.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Rig & Pose Helpers (zero-allocation ticks, compatible with animals.ts)
// ---------------------------------------------------------------------------

export type AnimalRig = Record<string, THREE.Object3D>;

interface PoseNums {
  px: number; py: number; pz: number;
  rx: number; ry: number; rz: number;
}

function savePoses(root: THREE.Object3D): void {
  root.traverse((o) => {
    o.userData.pose = {
      px: o.position.x,
      py: o.position.y,
      pz: o.position.z,
      rx: o.rotation.x,
      ry: o.rotation.y,
      rz: o.rotation.z,
    } satisfies PoseNums;
  });
}

function poseOf(o: THREE.Object3D): PoseNums {
  return o.userData.pose as PoseNums;
}

function rigOf(obj: THREE.Object3D): AnimalRig {
  return (obj.userData.rig as AnimalRig | undefined) ?? {};
}

/** Smooth 0..1 pulse firing once per cycle of `sin(t*freq + phase)`. */
function pulse(t: number, freq: number, phase = 0): number {
  const s = Math.sin(t * freq + phase);
  return s <= 0 ? 0 : s * s * s * s;
}

// ---------------------------------------------------------------------------
// Shared Curated PBR Animal Material Library (never disposed per creature)
// ---------------------------------------------------------------------------

interface AnimalMaterials {
  feathers: THREE.MeshStandardMaterial;
  iridescent: THREE.MeshStandardMaterial;
  fur: THREE.MeshStandardMaterial;
  wool: THREE.MeshStandardMaterial;
  glossy: THREE.MeshStandardMaterial;
  flesh: THREE.MeshStandardMaterial;
  beeWing: THREE.MeshStandardMaterial;
  butterflyMonarch: THREE.MeshStandardMaterial;
  butterflySwallowtail: THREE.MeshStandardMaterial;
}

const isBrowser =
  typeof window !== 'undefined' &&
  typeof document !== 'undefined';

let cachedMaterials: AnimalMaterials | null = null;

function tagShared<T extends THREE.Material>(mat: T): T {
  mat.userData = { ...mat.userData, shared: true, photoreal: true };
  return mat;
}

/**
 * Procedural 256×256 butterfly wing texture (Monarch or Eastern Tiger Swallowtail).
 * UV space: u = 0 at body hinge → u = 1 at wingtip; v = 0 at hind edge → v = 1 at leading edge.
 * Returns null in Node/Vitest (meshes gracefully fall back to rich vertex colors).
 */
function makeButterflyWingTexture(species: 'monarch' | 'swallowtail'): THREE.CanvasTexture | null {
  if (!isBrowser) return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  if (species === 'monarch') {
    // Warm burnt-orange to amber wing fill
    const grad = ctx.createLinearGradient(0, size * 0.5, size, size * 0.15);
    grad.addColorStop(0, '#c84b10');
    grad.addColorStop(0.35, '#ee6d16');
    grad.addColorStop(0.75, '#f68a24');
    grad.addColorStop(1, '#d85a12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Velvet black outer margin & leading edge frame
    ctx.strokeStyle = '#181414';
    ctx.lineWidth = 34;
    ctx.strokeRect(4, 4, size - 8, size - 8);

    // Thick black apical wingtip wedge (upper-right corner)
    ctx.fillStyle = '#181414';
    ctx.beginPath();
    ctx.moveTo(size * 0.58, 0);
    ctx.lineTo(size, 0);
    ctx.lineTo(size, size * 0.48);
    ctx.quadraticCurveTo(size * 0.78, size * 0.28, size * 0.58, 0);
    ctx.fill();

    // Bold dark wing venation radiating from body hinge (0, 0.52*size)
    ctx.strokeStyle = '#1b1614';
    ctx.lineCap = 'round';
    const veins: Array<[number, number, number, number, number]> = [
      [0, 0.45, 0.45, 0.20, 6],
      [0.45, 0.20, 0.94, 0.08, 4.5],
      [0.45, 0.20, 0.96, 0.26, 4.5],
      [0, 0.48, 0.52, 0.40, 6.5],
      [0.52, 0.40, 0.96, 0.44, 4.5],
      [0.52, 0.40, 0.94, 0.62, 4.5],
      [0, 0.54, 0.46, 0.64, 5.5],
      [0.46, 0.64, 0.90, 0.78, 4],
      [0, 0.58, 0.52, 0.86, 5],
      [0.52, 0.86, 0.78, 0.96, 4],
    ];
    for (const [x0, y0, x1, y1, w] of veins) {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x0 * size, y0 * size);
      ctx.lineTo(x1 * size, y1 * size);
      ctx.stroke();
    }

    // Double row of crisp cream-white marginal pearl spots
    ctx.fillStyle = '#faf6ea';
    for (let i = 0; i < 11; i++) {
      const t = (i + 0.5) / 11;
      ctx.beginPath();
      ctx.arc(size * 0.935, t * size * 0.90 + size * 0.05, 4.8, 0, Math.PI * 2);
      ctx.fill();
      if (i % 2 === 0) {
        ctx.beginPath();
        ctx.arc(size * 0.87, t * size * 0.84 + size * 0.08, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Apical cream spots
    for (const [px, py, r] of [
      [0.74, 0.10, 6],
      [0.82, 0.16, 5.5],
      [0.70, 0.19, 4.5],
      [0.86, 0.27, 5],
    ]) {
      ctx.beginPath();
      ctx.arc(px * size, py * size, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Eastern Tiger Swallowtail: luminous golden-yellow with black tiger stripes
    const grad = ctx.createLinearGradient(0, size * 0.5, size, size * 0.2);
    grad.addColorStop(0, '#e3b21c');
    grad.addColorStop(0.5, '#f6d63b');
    grad.addColorStop(1, '#ecc125');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    // Wide black outer border
    ctx.fillStyle = '#171618';
    ctx.fillRect(size * 0.80, 0, size * 0.20, size);
    ctx.fillRect(0, 0, size, size * 0.10);
    ctx.fillRect(0, size * 0.88, size, size * 0.12);

    // Classic tiger stripes descending from leading edge
    ctx.fillStyle = '#171618';
    const stripes: Array<[number, number, number]> = [
      [0.16, 0.09, 0.74],
      [0.36, 0.085, 0.62],
      [0.54, 0.08, 0.48],
      [0.68, 0.07, 0.36],
    ];
    for (const [sx, sw, sh] of stripes) {
      ctx.beginPath();
      ctx.moveTo(sx * size, 0);
      ctx.lineTo((sx + sw) * size, 0);
      ctx.lineTo((sx + sw * 0.35) * size, sh * size);
      ctx.lineTo((sx - sw * 0.1) * size, sh * size);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle iridescent blue-teal dusting along hindwing margin
    const blueGrad = ctx.createRadialGradient(
      size * 0.78, size * 0.78, 4,
      size * 0.78, size * 0.78, size * 0.18,
    );
    blueGrad.addColorStop(0, 'rgba(72, 152, 232, 0.78)');
    blueGrad.addColorStop(1, 'rgba(72, 152, 232, 0)');
    ctx.fillStyle = blueGrad;
    ctx.fillRect(size * 0.56, size * 0.58, size * 0.36, size * 0.36);

    // Golden-yellow marginal lunules inside black border
    ctx.fillStyle = '#f8dc4a';
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.5) / 8;
      ctx.beginPath();
      ctx.ellipse(size * 0.90, t * size * 0.82 + size * 0.09, 5.2, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

function getAnimalMaterials(): AnimalMaterials {
  if (cachedMaterials) return cachedMaterials;

  const monarchTex = makeButterflyWingTexture('monarch');
  const swallowTex = makeButterflyWingTexture('swallowtail');

  cachedMaterials = {
    feathers: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.80,
      metalness: 0.0,
      envMapIntensity: 0.42,
    })),
    iridescent: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.32,
      metalness: 0.28,
      envMapIntensity: 0.98,
    })),
    fur: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.0,
      envMapIntensity: 0.34,
    })),
    wool: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.26,
    })),
    glossy: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.24,
      metalness: 0.05,
      envMapIntensity: 0.92,
    })),
    flesh: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.0,
      envMapIntensity: 0.44,
    })),
    beeWing: tagShared(new THREE.MeshStandardMaterial({
      color: 0xf0f8ff,
      roughness: 0.18,
      metalness: 0.14,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      side: THREE.DoubleSide,
      envMapIntensity: 1.15,
    })),
    butterflyMonarch: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: monarchTex,
      vertexColors: !monarchTex,
      roughness: 0.62,
      metalness: 0.04,
      side: THREE.DoubleSide,
      envMapIntensity: 0.48,
    })),
    butterflySwallowtail: tagShared(new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: swallowTex,
      vertexColors: !swallowTex,
      roughness: 0.62,
      metalness: 0.04,
      side: THREE.DoubleSide,
      envMapIntensity: 0.48,
    })),
  };
  return cachedMaterials;
}

// ---------------------------------------------------------------------------
// Sculpting & Geometry Batching Utilities
// ---------------------------------------------------------------------------

const tmpColor = new THREE.Color();
const tmpColorB = new THREE.Color();
const tmpMat4 = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();

/** Bake a flat or spatial vertex-color callback onto a BufferGeometry. */
function colorGeo(
  geo: THREE.BufferGeometry,
  colorOrFn: number | ((x: number, y: number, z: number, nx: number, ny: number, nz: number, out: THREE.Color) => void),
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const norm = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const count = pos.count;
  const colors = new Float32Array(count * 3);

  if (typeof colorOrFn === 'number') {
    tmpColor.setHex(colorOrFn);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
  } else {
    for (let i = 0; i < count; i++) {
      const nx = norm ? norm.getX(i) : 0;
      const ny = norm ? norm.getY(i) : 1;
      const nz = norm ? norm.getZ(i) : 0;
      colorOrFn(pos.getX(i), pos.getY(i), pos.getZ(i), nx, ny, nz, tmpColor);
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** Apply position, rotation (Euler XYZ), and scale directly into geometry vertices. */
function xform(
  geo: THREE.BufferGeometry,
  px = 0, py = 0, pz = 0,
  rx = 0, ry = 0, rz = 0,
  sx = 1, sy = 1, sz = 1,
): THREE.BufferGeometry {
  tmpPos.set(px, py, pz);
  tmpEuler.set(rx, ry, rz, 'XYZ');
  tmpQuat.setFromEuler(tmpEuler);
  tmpScale.set(sx, sy, sz);
  tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
  geo.applyMatrix4(tmpMat4);
  return geo;
}

/**
 * Normalize geometries to matching non-indexed attributes (preserving smooth
 * normals!) and merge into one draw call, disposing intermediate inputs.
 */
function mergePartGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const needColor = geos.some((g) => Boolean(g.getAttribute('color')));
  for (const raw of geos) {
    const g = raw.getIndex() ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (needColor && !g.getAttribute('color')) {
      colorGeo(g, 0xffffff);
    }
    // Strip extra attributes so mergeGeometries never rejects mismatches
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    prepared.push(g);
    raw.dispose();
  }
  if (prepared.length === 1) return prepared[0]!;
  const merged = mergeGeometries(prepared, false);
  for (const g of prepared) g.dispose();
  if (!merged) {
    throw new Error('realAnimals: failed to merge part geometries');
  }
  return merged;
}

/**
 * Helper to collect multiple geometries by material into one articulated Group
 * pivoted at `(pivotX, pivotY, pivotZ)`. All input geometries are authored in
 * parent (world-animal) coordinates and automatically shifted into the pivot frame!
 */
class PartBuilder {
  private readonly buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(mat: THREE.Material, geo: THREE.BufferGeometry): this {
    let list = this.buckets.get(mat);
    if (!list) {
      list = [];
      this.buckets.set(mat, list);
    }
    list.push(geo);
    return this;
  }

  build(
    name: string,
    pivotX: number,
    pivotY: number,
    pivotZ: number,
    castShadow = true,
    receiveShadow = true,
  ): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.position.set(pivotX, pivotY, pivotZ);
    for (const [mat, geos] of this.buckets) {
      const merged = mergePartGeos(geos);
      if (pivotX !== 0 || pivotY !== 0 || pivotZ !== 0) {
        merged.translate(-pivotX, -pivotY, -pivotZ);
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
    }
    this.buckets.clear();
    return group;
  }
}

/**
 * Build a smooth LatheGeometry oriented along the +Z axis (from zMin to zMax)
 * from `[z, radius]` profile points, optionally squashed in X/Y and offset in Y
 * along the spine for organic backs, breasts, and bellies.
 */
function sculptedBodyAlongZ(
  profile: Array<[number, number, number?]>, // [z, radius, yCenterOffset?]
  radialSegments: number,
  scaleX = 1,
  scaleY = 1,
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = profile.map(([z, r]) => new THREE.Vector2(Math.max(0.0005, r), z));
  const geo = new THREE.LatheGeometry(pts, radialSegments);
  // Lathe revolves around +Y; rotate +90° about X so lathe +Y maps to +Z.
  geo.rotateX(Math.PI / 2);

  // Apply non-uniform X/Y scaling and spine Y camber smoothly before computing normals
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const zMin = profile[0]![0];
  const zMax = profile[profile.length - 1]![0];
  const zSpan = Math.max(zMax - zMin, 1e-5);

  const sampleYOff = (z: number): number => {
    const f = THREE.MathUtils.clamp((z - zMin) / zSpan, 0, 1);
    const idxF = f * (profile.length - 1);
    const i0 = Math.min(profile.length - 2, Math.floor(idxF));
    const frac = idxF - i0;
    const y0 = profile[i0]![2] ?? 0;
    const y1 = profile[i0 + 1]![2] ?? 0;
    return y0 + (y1 - y0) * frac;
  };

  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i) * scaleX;
    const vz = pos.getZ(i);
    const vy = pos.getY(i) * scaleY + sampleYOff(vz);
    pos.setXYZ(i, vx, vy, vz);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Smooth tapered curved tube (for necks, horns, sickle tail plumes, tails, antennae). */
function taperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegments = 12,
  radialSegments = 8,
  flattenX = 1,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(tubularSegments, false);
  const ringVerts = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const p = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= tubularSegments; i++) {
    const t = i / tubularSegments;
    curve.getPointAt(t, p);
    const N = frames.normals[i]!;
    const B = frames.binormals[i]!;
    const r = THREE.MathUtils.lerp(rStart, rEnd, t);

    for (let j = 0; j <= radialSegments; j++) {
      const u = j / radialSegments;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta) * flattenX;
      const sinT = Math.sin(theta);
      v.copy(p)
        .addScaledVector(N, r * cosT)
        .addScaledVector(B, r * sinT);
      positions.push(v.x, v.y, v.z);
      uvs.push(u, t);
    }
  }

  for (let i = 0; i < tubularSegments; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ringVerts + j;
      const b = (i + 1) * ringVerts + j;
      const c = (i + 1) * ringVerts + j + 1;
      const d = i * ringVerts + j + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Shift every top-level child of `root` in Y so `root`'s bounding box rests cleanly on `y = 0`. */
function groundRootToZero(root: THREE.Group): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (Number.isFinite(box.min.y) && Math.abs(box.min.y) > 1e-4) {
    for (const child of root.children) {
      child.position.y -= box.min.y;
    }
    root.updateMatrixWorld(true);
  }
}

/** Smooth 3D deterministic trig hash in [-1, 1] for organic coat mottling / wool puffs. */
function organicNoise(x: number, y: number, z: number): number {
  return (
    Math.sin(x * 13.7 + y * 9.3 + z * 7.1) * 0.45 +
    Math.cos(x * 21.1 - z * 17.9 + y * 11.4) * 0.35 +
    Math.sin(y * 27.3 + z * 19.7 - x * 8.9) * 0.20
  );
}

// ---------------------------------------------------------------------------
// 1. HEN (variant 0 = Cream/Buff, 1 = Auburn Red, 2 = Speckled Sussex)
// ---------------------------------------------------------------------------

export function buildRealHen(variant = 0): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'hen';

  const v = ((variant % 3) + 3) % 3;
  const colTop = v === 0 ? 0xf5ebd6 : v === 1 ? 0x9b4420 : 0xcfb99c;
  const colMid = v === 0 ? 0xe7d3ae : v === 1 ? 0xb55729 : 0x9a6440;
  const colBelly = v === 0 ? 0xd4be9a : v === 1 ? 0x733018 : 0x7d5336;
  const colWing = v === 0 ? 0xdec497 : v === 1 ? 0x7c3116 : 0x824c2d;
  const colTail = v === 0 ? 0xebd9b7 : v === 1 ? 0x4f2012 : 0x5c3622;
  const colBeak = 0xdfa22a;
  const colComb = 0xc92626;
  const colLeg = 0xdba028;

  const shadeFeather = (
    x: number, y: number, z: number, _nx: number, ny: number, _nz: number, out: THREE.Color,
  ): void => {
    const tUp = THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1);
    out.setHex(colBelly).lerp(tmpColorB.setHex(colTop), tUp);
    if (v === 2) {
      const speck = organicNoise(x * 2.6, y * 2.6, z * 2.6);
      if (speck > 0.36) out.lerp(tmpColorB.setHex(0xf6eee0), 0.55);
      else if (speck < -0.25) out.lerp(tmpColorB.setHex(0x663a22), 0.5);
    } else {
      const mott = organicNoise(x * 1.6, y * 1.6, z * 1.6) * 0.14;
      if (mott < 0) out.lerp(tmpColorB.setHex(colMid), -mott * 1.8);
    }
  };

  // --- Body (plump rounded avian teardrop) ---
  const bodyPB = new PartBuilder();
  const torso = sculptedBodyAlongZ(
    [
      [-0.145, 0.018, 0.235],
      [-0.115, 0.056, 0.218],
      [-0.065, 0.082, 0.200],
      [0.000, 0.090, 0.194],
      [0.065, 0.086, 0.205],
      [0.115, 0.066, 0.222],
      [0.142, 0.025, 0.236],
    ],
    18,
    0.92,
    0.96,
  );
  colorGeo(torso, shadeFeather);
  bodyPB.add(m.feathers, torso);
  const body = bodyPB.build('body', 0, 0.20, 0);
  root.add(body);

  // --- Head & curved neck (pivot at neck base for natural pecking) ---
  const headPB = new PartBuilder();
  const neck = taperedTube(
    [
      new THREE.Vector3(0, 0.235, 0.092),
      new THREE.Vector3(0, 0.285, 0.120),
      new THREE.Vector3(0, 0.335, 0.132),
    ],
    0.044,
    0.029,
    10,
    12,
  );
  colorGeo(neck, shadeFeather);
  headPB.add(m.feathers, neck);

  const skull = xform(new THREE.SphereGeometry(0.039, 14, 12), 0, 0.348, 0.144, 0, 0, 0, 0.92, 0.96, 1.12);
  colorGeo(skull, shadeFeather);
  headPB.add(m.feathers, skull);

  // Crimson scalloped comb (4 smooth overlapping lobes)
  const combLobes: Array<[number, number, number]> = [
    [0.382, 0.125, 0.012],
    [0.392, 0.141, 0.014],
    [0.391, 0.157, 0.013],
    [0.382, 0.171, 0.010],
  ];
  for (const [cy, cz, cr] of combLobes) {
    headPB.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(cr, 10, 8), 0, cy, cz, 0, 0, 0, 0.45, 1.25, 0.95), colComb),
    );
  }
  // Twin crimson wattles beneath beak
  for (const s of [-1, 1]) {
    headPB.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(0.011, 8, 8), s * 0.011, 0.312, 0.170, 0.15, 0, 0, 0.65, 1.35, 0.8), colComb),
    );
  }

  // Sharp golden beak (upper + lower mandibles)
  headPB.add(
    m.glossy,
    colorGeo(xform(new THREE.ConeGeometry(0.013, 0.042, 10), 0, 0.343, 0.198, Math.PI / 2 + 0.14, 0, 0, 0.85, 1, 0.72), colBeak),
  );
  headPB.add(
    m.glossy,
    colorGeo(xform(new THREE.ConeGeometry(0.009, 0.028, 8), 0, 0.335, 0.190, Math.PI / 2 - 0.08, 0, 0, 0.8, 1, 0.65), 0xc4841c),
  );

  // Glossy dark eyes
  for (const s of [-1, 1]) {
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.0075, 10, 8), s * 0.032, 0.354, 0.160), 0x121010),
    );
  }

  const head = headPB.build('head', 0, 0.245, 0.095);
  root.add(head);

  // --- Tail fan (5 smooth tapered feather blades) ---
  const tailPB = new PartBuilder();
  const tailFeathers: Array<[number, number, number, number]> = [
    [0, 0.0, 0.115, 0.68],
    [0.022, 0.22, 0.100, 0.60],
    [-0.022, -0.22, 0.100, 0.60],
    [0.040, 0.42, 0.082, 0.50],
    [-0.040, -0.42, 0.082, 0.50],
  ];
  for (const [fx, yaw, len, pitch] of tailFeathers) {
    const blade = xform(
      new THREE.SphereGeometry(0.024, 10, 8),
      fx,
      0.245 + len * 0.45,
      -0.125 - len * 0.35,
      -pitch,
      yaw,
      0,
      0.42,
      len / 0.048,
      0.92,
    );
    colorGeo(blade, colTail);
    tailPB.add(m.feathers, blade);
  }
  const tail = tailPB.build('tail', 0, 0.235, -0.115);
  root.add(tail);

  // --- Tucked Wing Ovals ---
  const buildWing = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const main = xform(
      new THREE.SphereGeometry(0.056, 12, 10),
      s * 0.082, 0.208, -0.012,
      -0.14, s * 0.12, s * 0.12,
      0.34, 0.88, 1.55,
    );
    colorGeo(main, colWing);
    pb.add(m.feathers, main);
    // Secondary trailing covert
    const tip = xform(
      new THREE.SphereGeometry(0.032, 10, 8),
      s * 0.075, 0.215, -0.075,
      -0.24, s * 0.15, 0,
      0.32, 0.65, 1.35,
    );
    colorGeo(tip, colTail);
    pb.add(m.feathers, tip);
    return pb.build(name, s * 0.072, 0.222, 0.022);
  };
  const wingL = buildWing(1, 'wingL');
  const wingR = buildWing(-1, 'wingR');
  root.add(wingL, wingR);

  // --- Slender Yellow Legs & Splayed Feet ---
  const buildLeg = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const lx = s * 0.036;
    // Feathered drumstick top
    pb.add(
      m.feathers,
      colorGeo(xform(new THREE.ConeGeometry(0.024, 0.055, 10), lx, 0.118, 0.0, Math.PI, 0, 0), colBelly),
    );
    // Slender yellow shank
    pb.add(
      m.glossy,
      colorGeo(xform(new THREE.CylinderGeometry(0.007, 0.006, 0.095, 8), lx, 0.055, 0.0), colLeg),
    );
    // 3 forward splayed toes + 1 rear hallux resting flat on y=0
    const toes: Array<[number, number, number]> = [
      [0, 0.044, 0],
      [0.016, 0.036, 0.44],
      [-0.016, 0.036, -0.44],
      [0, 0.022, Math.PI],
    ];
    for (const [tx, len, yaw] of toes) {
      const toe = xform(
        new THREE.CapsuleGeometry(0.0045, Math.max(0.006, len - 0.009), 4, 6),
        lx + tx * 0.5,
        0.005,
        Math.cos(yaw) * len * 0.48,
        Math.PI / 2,
        0,
        -yaw,
      );
      pb.add(m.glossy, colorGeo(toe, colLeg));
    }
    return pb.build(name, lx, 0.125, 0);
  };
  const legL = buildLeg(1, 'legL');
  const legR = buildLeg(-1, 'legR');
  root.add(legL, legR);

  groundRootToZero(root);
  root.userData.rig = { body, head, tail, wingL, wingR, legL, legR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealHen(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const step = Math.sin(gait) * weight;
  if (r.head) {
    const p = poseOf(r.head);
    const peck = pulse(t, 0.45, 1.3);
    r.head.rotation.x = p.rx + Math.sin(t * 2.1) * 0.045 + peck * peck * 0.68;
    r.head.rotation.y = p.ry + Math.sin(t * 0.42) * 0.16;
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    r.tail.rotation.x = p.rx + Math.sin(t * 1.9) * 0.07;
    r.tail.rotation.y = p.ry + Math.sin(t * 0.8) * 0.08;
  }
  if (r.body) {
    const p = poseOf(r.body);
    r.body.rotation.z = p.rz + step * 0.024;
    r.body.position.y = p.py + Math.max(0, Math.sin(gait * 2) * weight) * 0.003;
  }
  const flutter = pulse(t, 0.33, 2.1);
  if (r.wingL) r.wingL.rotation.z = poseOf(r.wingL).rz + (flutter * (0.28 + 0.24 * Math.sin(t * 26)) + 0.015 * Math.sin(t * 1.4));
  if (r.wingR) r.wingR.rotation.z = poseOf(r.wingR).rz - (flutter * (0.28 + 0.24 * Math.sin(t * 26)) + 0.015 * Math.sin(t * 1.4));
  if (r.legL) r.legL.rotation.x = poseOf(r.legL).rx + Math.cos(gait) * weight * 0.25;
  if (r.legL) r.legL.position.y = poseOf(r.legL).py + Math.max(0, step) * 0.008;
  if (r.legR) r.legR.rotation.x = poseOf(r.legR).rx - Math.cos(gait) * weight * 0.25;
  if (r.legR) r.legR.position.y = poseOf(r.legR).py + Math.max(0, -step) * 0.008;
}

// ---------------------------------------------------------------------------
// 2. ROOSTER (proud arched chest, emerald sickle tail, russet-gold hackles)
// ---------------------------------------------------------------------------

export function buildRealRooster(): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'rooster';

  const colChest = 0x872f17;
  const colBelly = 0x26292f;
  const colHackle = 0xd68424;
  const colHackleTip = 0xebaa38;
  const colEmerald = 0x114939;
  const colEmeraldDark = 0x0b2626;
  const colComb = 0xd41f1f;
  const colBeak = 0xdfa026;

  // --- Proud Arched Body ---
  const bodyPB = new PartBuilder();
  const torso = sculptedBodyAlongZ(
    [
      [-0.185, 0.024, 0.285],
      [-0.140, 0.068, 0.268],
      [-0.075, 0.098, 0.256],
      [0.000, 0.112, 0.260],
      [0.080, 0.110, 0.282],
      [0.145, 0.082, 0.308],
      [0.178, 0.032, 0.326],
    ],
    20,
    0.90,
    0.96,
  );
  colorGeo(torso, (_x, y, z, _nx, ny, _nz, out) => {
    if (y < 0.235) {
      out.setHex(colBelly).lerp(tmpColorB.setHex(colChest), THREE.MathUtils.clamp((y - 0.18) / 0.08, 0, 1));
    } else if (z > 0.03) {
      out.setHex(colChest).lerp(tmpColorB.setHex(colHackle), THREE.MathUtils.clamp((y - 0.28) * 5, 0, 0.55));
    } else {
      out.setHex(colChest).lerp(tmpColorB.setHex(0xb45520), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
    }
  });
  bodyPB.add(m.feathers, torso);
  const body = bodyPB.build('body', 0, 0.27, 0);
  root.add(body);

  // --- Head, Arched Neck & Russet-Gold Hackle Cape ---
  const headPB = new PartBuilder();
  const neck = taperedTube(
    [
      new THREE.Vector3(0, 0.315, 0.105),
      new THREE.Vector3(0, 0.385, 0.135),
      new THREE.Vector3(0, 0.452, 0.148),
    ],
    0.056,
    0.034,
    12,
    14,
  );
  colorGeo(neck, (_x, y, _z, _nx, _ny, _nz, out) => {
    const f = THREE.MathUtils.clamp((y - 0.31) / 0.14, 0, 1);
    out.setHex(colHackle).lerp(tmpColorB.setHex(colHackleTip), f * 0.75);
  });
  headPB.add(m.feathers, neck);

  // Scalloped hackle cape collar flaring over shoulders
  const cape = xform(new THREE.ConeGeometry(0.085, 0.115, 16, 1, true), 0, 0.352, 0.115, 0.18, 0, 0, 0.92, 1, 1.05);
  colorGeo(cape, (_x, y, _z, _nx, _ny, _nz, out) => {
    const f = THREE.MathUtils.clamp((y - 0.295) / 0.115, 0, 1);
    out.setHex(0xb8591c).lerp(tmpColorB.setHex(colHackleTip), f);
  });
  headPB.add(m.feathers, cape);

  const skull = xform(new THREE.SphereGeometry(0.044, 14, 12), 0, 0.466, 0.162, 0, 0, 0, 0.92, 0.98, 1.15);
  colorGeo(skull, colHackleTip);
  headPB.add(m.feathers, skull);

  // Bold 5-point crimson comb crowning the head
  const combPts: Array<[number, number, number, number]> = [
    [0.506, 0.128, 0.015, 1.45],
    [0.520, 0.146, 0.018, 1.65],
    [0.528, 0.165, 0.019, 1.75],
    [0.520, 0.184, 0.017, 1.55],
    [0.505, 0.200, 0.013, 1.30],
  ];
  for (const [cy, cz, cr, sy] of combPts) {
    headPB.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(cr, 10, 8), 0, cy, cz, 0, 0, 0, 0.42, sy, 0.95), colComb),
    );
  }
  // Prominent twin wattles
  for (const s of [-1, 1]) {
    headPB.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(0.016, 10, 8), s * 0.014, 0.415, 0.190, 0.12, 0, 0, 0.6, 1.55, 0.85), colComb),
    );
    // White earlobe patch
    headPB.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(0.010, 8, 6), s * 0.036, 0.455, 0.145, 0, 0, 0, 0.5, 1.1, 1.0), 0xede6d6),
    );
  }
  // Curved golden beak + glossy eyes
  headPB.add(
    m.glossy,
    colorGeo(xform(new THREE.ConeGeometry(0.015, 0.052, 10), 0, 0.458, 0.222, Math.PI / 2 + 0.18, 0, 0, 0.88, 1, 0.78), colBeak),
  );
  for (const s of [-1, 1]) {
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.0085, 10, 8), s * 0.036, 0.474, 0.182), 0x101010),
    );
  }

  const head = headPB.build('head', 0, 0.33, 0.105);
  root.add(head);

  // --- Dramatic Glossy Iridescent Emerald Curved Sickle Tail ---
  const tailPB = new PartBuilder();
  const sickles: Array<{ x: number; spread: number; peakY: number; reachZ: number; dropY: number; r: number }> = [
    { x: 0.0, spread: 0.0, peakY: 0.545, reachZ: -0.34, dropY: 0.36, r: 0.022 },
    { x: 0.022, spread: 0.035, peakY: 0.520, reachZ: -0.32, dropY: 0.34, r: 0.019 },
    { x: -0.022, spread: -0.035, peakY: 0.520, reachZ: -0.32, dropY: 0.34, r: 0.019 },
    { x: 0.042, spread: 0.068, peakY: 0.470, reachZ: -0.28, dropY: 0.32, r: 0.016 },
    { x: -0.042, spread: -0.068, peakY: 0.470, reachZ: -0.28, dropY: 0.32, r: 0.016 },
  ];
  for (const sc of sickles) {
    const plume = taperedTube(
      [
        new THREE.Vector3(sc.x * 0.5, 0.295, -0.155),
        new THREE.Vector3(sc.x, sc.peakY - 0.04, -0.215),
        new THREE.Vector3(sc.x + sc.spread * 0.6, sc.peakY, -0.285),
        new THREE.Vector3(sc.x + sc.spread, sc.dropY, sc.reachZ),
      ],
      sc.r,
      0.005,
      14,
      8,
      0.42, // ribbon-like flat feather cross-section!
    );
    colorGeo(plume, (_x, y, _z, _nx, ny, _nz, out) => {
      out.setHex(colEmeraldDark).lerp(tmpColorB.setHex(colEmerald), THREE.MathUtils.clamp((y - 0.30) * 3.5 + ny * 0.3, 0, 1));
    });
    tailPB.add(m.iridescent, plume);
  }
  const tail = tailPB.build('tail', 0, 0.295, -0.155);
  root.add(tail);

  // --- Bold Wings with Emerald Speculum Bar ---
  const buildWing = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    pb.add(
      m.feathers,
      colorGeo(xform(new THREE.SphereGeometry(0.068, 12, 10), s * 0.098, 0.275, -0.005, -0.18, s * 0.12, s * 0.14, 0.34, 0.90, 1.55), colChest),
    );
    pb.add(
      m.iridescent,
      colorGeo(xform(new THREE.SphereGeometry(0.042, 10, 8), s * 0.095, 0.270, -0.072, -0.22, s * 0.14, 0, 0.30, 0.62, 1.45), colEmerald),
    );
    return pb.build(name, s * 0.088, 0.292, 0.025);
  };
  const wingL = buildWing(1, 'wingL');
  const wingR = buildWing(-1, 'wingR');
  root.add(wingL, wingR);

  // --- Sturdy Spurred Legs ---
  const buildLeg = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const lx = s * 0.046;
    pb.add(m.feathers, colorGeo(xform(new THREE.ConeGeometry(0.032, 0.072, 10), lx, 0.165, 0.0, Math.PI, 0, 0), colBelly));
    pb.add(m.glossy, colorGeo(xform(new THREE.CylinderGeometry(0.009, 0.008, 0.140, 8), lx, 0.075, 0.0), colBeak));
    // Rear spur
    pb.add(m.glossy, colorGeo(xform(new THREE.ConeGeometry(0.005, 0.022, 6), lx, 0.058, -0.016, -Math.PI / 2 - 0.25, 0, 0), 0xe6d4a8));
    for (const [tx, len, yaw] of [[0, 0.056, 0], [0.020, 0.046, 0.44], [-0.020, 0.046, -0.44], [0, 0.028, Math.PI]]) {
      pb.add(
        m.glossy,
        colorGeo(
          xform(
            new THREE.CapsuleGeometry(0.0055, Math.max(0.008, len - 0.011), 4, 6),
            lx + tx * 0.5, 0.006, Math.cos(yaw) * len * 0.48,
            Math.PI / 2, 0, -yaw,
          ),
          colBeak,
        ),
      );
    }
    return pb.build(name, lx, 0.175, 0);
  };
  const legL = buildLeg(1, 'legL');
  const legR = buildLeg(-1, 'legR');
  root.add(legL, legR);

  groundRootToZero(root);
  root.userData.rig = { body, head, tail, wingL, wingR, legL, legR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealRooster(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const step = Math.sin(gait) * weight;
  const crow = pulse(t, 0.28, 0.7);
  if (r.head) {
    const p = poseOf(r.head);
    r.head.rotation.x = p.rx - crow * 0.36 + Math.sin(t * 1.9) * 0.04;
    r.head.rotation.y = p.ry + Math.sin(t * 0.52) * 0.20 * (1 - crow * 0.8);
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    r.tail.rotation.x = p.rx + Math.sin(t * 1.5) * 0.06 + crow * 0.12;
    r.tail.rotation.y = p.ry + Math.sin(t * 0.72) * 0.07;
  }
  if (r.body) {
    const p = poseOf(r.body);
    r.body.rotation.z = p.rz + step * 0.022;
    r.body.rotation.x = p.rx - crow * 0.08;
  }
  if (r.wingL) r.wingL.rotation.z = poseOf(r.wingL).rz + (crow * (0.34 + 0.18 * Math.sin(t * 22)) + 0.018 * Math.sin(t * 1.3));
  if (r.wingR) r.wingR.rotation.z = poseOf(r.wingR).rz - (crow * (0.34 + 0.18 * Math.sin(t * 22)) + 0.018 * Math.sin(t * 1.3));
  if (r.legL) r.legL.rotation.x = poseOf(r.legL).rx + Math.cos(gait) * weight * 0.25;
  if (r.legL) r.legL.position.y = poseOf(r.legL).py + Math.max(0, step) * 0.010;
  if (r.legR) r.legR.rotation.x = poseOf(r.legR).rx - Math.cos(gait) * weight * 0.25;
  if (r.legR) r.legR.position.y = poseOf(r.legR).py + Math.max(0, -step) * 0.010;
}

// ---------------------------------------------------------------------------
// 3. DUCK (variant 0 = Mallard Drake, 1 = Sleek White Pekin)
// ---------------------------------------------------------------------------

export function buildRealDuck(variant = 0): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'duck';

  const isMallard = (((variant % 2) + 2) % 2) === 0;
  const colBill = isMallard ? 0xe5a824 : 0xeb7f22;

  // --- Streamlined Buoyant Waterfowl Body ---
  const bodyPB = new PartBuilder();
  const hull = sculptedBodyAlongZ(
    [
      [-0.215, 0.014, 0.118],
      [-0.175, 0.056, 0.095],
      [-0.105, 0.094, 0.082],
      [0.000, 0.108, 0.078],
      [0.100, 0.102, 0.086],
      [0.165, 0.078, 0.102],
      [0.205, 0.026, 0.120],
    ],
    20,
    0.96,
    0.72,
  );
  colorGeo(hull, (_x, y, z, _nx, ny, _nz, out) => {
    if (isMallard) {
      if (z > 0.075) {
        // Warm chestnut drake breast
        out.setHex(0x6e311d).lerp(tmpColorB.setHex(0x8a4126), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
      } else if (z < -0.145) {
        out.setHex(0x282b30);
      } else {
        // Dove-grey flanks with darker saddle
        const dorsal = THREE.MathUtils.clamp((y - 0.10) * 8, 0, 1);
        out.setHex(0xc8c3b8).lerp(tmpColorB.setHex(0x695e52), dorsal * 0.75);
      }
    } else {
      // Sleek creamy Pekin white
      out.setHex(0xe0dcd0).lerp(tmpColorB.setHex(0xf7f5ee), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
    }
  });
  bodyPB.add(m.feathers, hull);
  const body = bodyPB.build('body', 0, 0.085, 0);
  root.add(body);

  // --- Graceful S-Curved Neck, Head & Rounded Bill ---
  const headPB = new PartBuilder();
  const neck = taperedTube(
    [
      new THREE.Vector3(0, 0.135, 0.138),
      new THREE.Vector3(0, 0.195, 0.162),
      new THREE.Vector3(0, 0.268, 0.156),
    ],
    0.048,
    0.032,
    12,
    14,
  );
  if (isMallard) {
    // Mallard white neck ring separating chestnut chest from emerald head
    colorGeo(neck, (_x, y, _z, _nx, _ny, _nz, out) => {
      if (y < 0.188) out.setHex(0x7c3921);
      else if (y < 0.212) out.setHex(0xf6f4ee);
      else out.setHex(0x13593d);
    });
    headPB.add(m.feathers, neck);
  } else {
    colorGeo(neck, 0xf5f2ea);
    headPB.add(m.feathers, neck);
  }

  const skull = xform(new THREE.SphereGeometry(0.048, 16, 12), 0, 0.282, 0.168, 0, 0, 0, 0.90, 0.92, 1.15);
  colorGeo(skull, isMallard ? 0x145d3f : 0xf7f5ee);
  headPB.add(isMallard ? m.iridescent : m.feathers, skull);

  // Smooth rounded spatulate duck bill
  const billUpper = xform(new THREE.CapsuleGeometry(0.017, 0.044, 6, 10), 0, 0.270, 0.236, Math.PI / 2 + 0.08, 0, 0, 1.28, 1.0, 0.54);
  colorGeo(billUpper, colBill);
  headPB.add(m.glossy, billUpper);
  const billTip = xform(new THREE.SphereGeometry(0.008, 8, 6), 0, 0.266, 0.268, 0, 0, 0, 1.1, 0.55, 0.8);
  colorGeo(billTip, 0x2a2420);
  headPB.add(m.glossy, billTip);

  for (const s of [-1, 1]) {
    headPB.add(m.glossy, colorGeo(xform(new THREE.SphereGeometry(0.008, 10, 8), s * 0.039, 0.292, 0.190), 0x101010));
  }
  const head = headPB.build('head', 0, 0.145, 0.140);
  root.add(head);

  // --- Upturned Tail Wedge ---
  const tailPB = new PartBuilder();
  tailPB.add(
    m.feathers,
    colorGeo(
      xform(new THREE.ConeGeometry(0.036, 0.095, 10), 0, 0.132, -0.228, -Math.PI / 2 + 0.42, 0, 0, 0.95, 1, 0.48),
      isMallard ? 0x26292e : 0xeeebe2,
    ),
  );
  if (isMallard) {
    // Classic curled drake feather
    const curl = taperedTube(
      [
        new THREE.Vector3(0, 0.138, -0.210),
        new THREE.Vector3(0, 0.168, -0.236),
        new THREE.Vector3(0, 0.175, -0.214),
      ],
      0.009, 0.004, 8, 6,
    );
    tailPB.add(m.iridescent, colorGeo(curl, 0x134a36));
  }
  const tail = tailPB.build('tail', 0, 0.118, -0.185);
  root.add(tail);

  // --- Sleek Tucked Folded Wings ---
  const buildWing = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    pb.add(
      m.feathers,
      colorGeo(
        xform(new THREE.SphereGeometry(0.068, 12, 10), s * 0.092, 0.098, -0.025, -0.10, s * 0.08, s * 0.12, 0.30, 0.72, 1.85),
        isMallard ? 0x8f8576 : 0xf2efe6,
      ),
    );
    if (isMallard) {
      // Iridescent cobalt-indigo speculum patch on wing edge
      pb.add(
        m.iridescent,
        colorGeo(
          xform(new THREE.SphereGeometry(0.028, 10, 8), s * 0.104, 0.094, -0.068, -0.08, s * 0.08, 0, 0.25, 0.55, 1.55),
          0x1d3f8a,
        ),
      );
    }
    return pb.build(name, s * 0.082, 0.108, 0.015);
  };
  const wingL = buildWing(1, 'wingL');
  const wingR = buildWing(-1, 'wingR');
  root.add(wingL, wingR);

  // --- Tucked Webbed Paddling Feet right along waterline (y=0) ---
  const buildPaddle = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    pb.add(
      m.glossy,
      colorGeo(
        xform(new THREE.ConeGeometry(0.028, 0.056, 6), s * 0.048, 0.010, -0.025, Math.PI / 2, 0, 0, 1.0, 1.0, 0.26),
        0xe87b1e,
      ),
    );
    return pb.build(name, s * 0.048, 0.026, -0.010);
  };
  const footL = buildPaddle(1, 'footL');
  const footR = buildPaddle(-1, 'footR');
  root.add(footL, footR);

  groundRootToZero(root);
  root.userData.rig = { body, head, tail, wingL, wingR, footL, footR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealDuck(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const bob = Math.sin(t * 2.1);
  if (r.body) {
    const p = poseOf(r.body);
    r.body.position.y = p.py + bob * 0.007;
    r.body.rotation.x = p.rx + Math.sin(t * 1.7) * 0.032;
    r.body.rotation.z = p.rz + Math.cos(t * 1.45) * 0.038;
  }
  if (r.head) {
    const p = poseOf(r.head);
    const dabble = pulse(t, 0.34, 0.9);
    r.head.position.y = p.py + bob * 0.007;
    r.head.rotation.x = p.rx + dabble * 0.32 + Math.sin(t * 2.1 - 0.5) * 0.04;
    r.head.rotation.y = p.ry + Math.sin(t * 0.55) * 0.22;
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    const wag = pulse(t, 0.42, 0.4);
    r.tail.position.y = p.py + bob * 0.007;
    r.tail.rotation.y = p.ry + Math.sin(t * 14) * 0.18 * wag + Math.sin(t * 1.8) * 0.05;
  }
  if (r.footL) r.footL.rotation.x = poseOf(r.footL).rx + Math.sin(gait) * weight * 0.35;
  if (r.footR) r.footR.rotation.x = poseOf(r.footR).rx - Math.sin(gait) * weight * 0.35;
  const rustle = pulse(t, 0.29, 2.2);
  if (r.wingL) r.wingL.rotation.z = poseOf(r.wingL).rz + rustle * (0.18 + 0.14 * Math.sin(t * 20));
  if (r.wingR) r.wingR.rotation.z = poseOf(r.wingR).rz - rustle * (0.18 + 0.14 * Math.sin(t * 20));
}

// ---------------------------------------------------------------------------
// 4. COW (sculpted Holstein dairy cow with organic dark patches, horns, udder)
// ---------------------------------------------------------------------------

/** Smooth 3D metaball field producing authentic organic Holstein patches. */
function isHolsteinPatch(x: number, y: number, z: number): boolean {
  const blobs: Array<[number, number, number, number]> = [
    [0.18, 1.06, 0.24, 0.30],   // left shoulder saddle
    [-0.22, 1.02, 0.12, 0.28],  // right rib patch
    [0.15, 0.98, -0.34, 0.32],  // left hip patch
    [-0.18, 1.08, -0.46, 0.26], // right rump patch
    [0.02, 1.18, -0.06, 0.22],  // dorsal saddle bridge
    [-0.14, 0.78, 0.36, 0.18],  // lower right brisket spot
  ];
  let sum = 0;
  for (const [bx, by, bz, r] of blobs) {
    const dx = (x - bx) / r;
    const dy = (y - by) / (r * 0.95);
    const dz = (z - bz) / (r * 1.25);
    const d2 = dx * dx + dy * dy + dz * dz;
    sum += Math.exp(-d2 * 1.55);
  }
  return sum > 0.72;
}

export function buildRealCow(): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'cow';

  const colCream = 0xf2eee4;
  const colCreamShade = 0xdad3c4;
  const colPatch = 0x202226;
  const colMuzzle = 0xdf9ea0;
  const colUdder = 0xe8b0ae;
  const colHorn = 0xe6dac0;
  const colHoof = 0x22201e;

  // --- Muscular Barrel Torso + Hanging Udder ---
  const bodyPB = new PartBuilder();
  const torso = sculptedBodyAlongZ(
    [
      [-0.76, 0.08, 1.02],
      [-0.66, 0.26, 0.99],
      [-0.44, 0.34, 0.94],
      [-0.12, 0.36, 0.92],
      [0.24, 0.35, 0.93],
      [0.54, 0.31, 0.97],
      [0.70, 0.20, 1.01],
      [0.76, 0.06, 1.03],
    ],
    28,
    0.88,
    0.96,
  );
  colorGeo(torso, (x, y, z, _nx, ny, _nz, out) => {
    if (isHolsteinPatch(x, y, z)) {
      out.setHex(colPatch).lerp(tmpColorB.setHex(0x32363c), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 0.45));
    } else {
      out.setHex(colCreamShade).lerp(tmpColorB.setHex(colCream), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
    }
  });
  bodyPB.add(m.fur, torso);

  // Subtle sculpted withers / shoulder hump for bovine silhouette
  const withers = xform(new THREE.SphereGeometry(0.18, 14, 10), 0, 1.18, 0.36, 0, 0, 0, 0.85, 0.65, 1.45);
  colorGeo(withers, (x, y, z, _nx, _ny, _nz, out) => {
    out.setHex(isHolsteinPatch(x, y, z) ? colPatch : colCream);
  });
  bodyPB.add(m.fur, withers);

  // Hanging pink udder + 4 neat teats
  bodyPB.add(
    m.flesh,
    colorGeo(xform(new THREE.SphereGeometry(0.125, 14, 10), 0, 0.58, -0.34, 0, 0, 0, 0.92, 0.78, 1.08), colUdder),
  );
  for (const [tx, tz] of [[-0.042, -0.28], [0.042, -0.28], [-0.038, -0.39], [0.038, -0.39]]) {
    bodyPB.add(
      m.flesh,
      colorGeo(xform(new THREE.CapsuleGeometry(0.013, 0.035, 4, 6), tx, 0.48, tz), 0xd89695),
    );
  }
  const body = bodyPB.build('body', 0, 0.92, 0);
  root.add(body);

  // --- Articulated Head, Curved Cream Horns, Pink Muzzle & Ears ---
  const headPB = new PartBuilder();
  // Muscular neck + dewlap
  const neck = taperedTube(
    [
      new THREE.Vector3(0, 0.98, 0.62),
      new THREE.Vector3(0, 1.07, 0.78),
      new THREE.Vector3(0, 1.14, 0.92),
    ],
    0.22,
    0.155,
    12,
    16,
    0.78,
  );
  colorGeo(neck, (_x, y, _z, _nx, _ny, _nz, out) => {
    out.setHex(y > 1.02 ? colPatch : colCream);
  });
  headPB.add(m.fur, neck);

  // Elongated sculpted bovine skull
  const skull = sculptedBodyAlongZ(
    [
      [0.84, 0.05, 1.16],
      [0.92, 0.155, 1.15],
      [1.04, 0.142, 1.11],
      [1.16, 0.112, 1.05],
      [1.26, 0.098, 1.01],
      [1.30, 0.03, 1.00],
    ],
    18,
    0.88,
    0.92,
  );
  colorGeo(skull, (x, y, z, _nx, _ny, _nz, out) => {
    // Classic white Holstein forehead blaze with dark cheeks/eye patches
    if (z > 1.17) out.setHex(colCream);
    else if (Math.abs(x) < 0.052 && y > 1.08) out.setHex(colCream);
    else out.setHex(colPatch);
  });
  headPB.add(m.fur, skull);

  // Wide soft pink muzzle + dark nostrils
  headPB.add(
    m.flesh,
    colorGeo(xform(new THREE.SphereGeometry(0.105, 14, 10), 0, 1.01, 1.24, 0.18, 0, 0, 0.96, 0.76, 0.85), colMuzzle),
  );
  for (const s of [-1, 1]) {
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.017, 8, 6), s * 0.044, 1.02, 1.32, 0, 0, 0, 1.1, 0.75, 0.5), 0x4a2a2e),
    );
    // Soulful glossy dark eyes
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.022, 10, 8), s * 0.115, 1.15, 1.06), 0x141010),
    );
    // Curved cream horns sweeping out and gracefully upward
    const horn = taperedTube(
      [
        new THREE.Vector3(s * 0.085, 1.255, 0.95),
        new THREE.Vector3(s * 0.185, 1.310, 0.96),
        new THREE.Vector3(s * 0.235, 1.385, 1.01),
      ],
      0.028,
      0.006,
      10,
      8,
    );
    colorGeo(horn, (x, _y, _z, _nx, _ny, _nz, out) => {
      const f = THREE.MathUtils.clamp((Math.abs(x) - 0.085) / 0.15, 0, 1);
      out.setHex(colHorn).lerp(tmpColorB.setHex(0x6e604e), f * 0.55);
    });
    headPB.add(m.glossy, horn);
  }

  const head = headPB.build('head', 0, 1.04, 0.64);
  root.add(head);

  // Floppy Ears nested inside `head` (in head's local coordinates!)
  const buildEar = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    // Global ear root is (s*0.135, 1.19, 0.94); local to head (0, 1.04, 0.64) => (s*0.135, 0.15, 0.30)
    const ex = s * 0.135;
    const ey = 0.15;
    const ez = 0.30;
    pb.add(
      m.fur,
      colorGeo(xform(new THREE.SphereGeometry(0.068, 10, 8), ex + s * 0.075, ey - 0.025, ez, 0.12, -s * 0.22, -s * 0.32, 1.35, 0.48, 0.68), colPatch),
    );
    pb.add(
      m.flesh,
      colorGeo(xform(new THREE.SphereGeometry(0.044, 8, 6), ex + s * 0.072, ey - 0.030, ez + 0.015, 0.12, -s * 0.22, -s * 0.32, 1.2, 0.35, 0.45), colMuzzle),
    );
    return pb.build(name, ex, ey, ez);
  };
  const earL = buildEar(1, 'earL');
  const earR = buildEar(-1, 'earR');
  head.add(earL, earR);

  // --- 4 Tapered Legs with Dark Hooves ---
  const buildLeg = (sx: number, sz: number, name: string, darkUpper: boolean): THREE.Group => {
    const pb = new PartBuilder();
    const lx = sx * 0.195;
    const lz = sz > 0 ? 0.44 : -0.46;
    // Upper thigh/shoulder
    pb.add(
      m.fur,
      colorGeo(xform(new THREE.CylinderGeometry(0.095, 0.062, 0.34, 12), lx, 0.62, lz), darkUpper ? colPatch : colCream),
    );
    // Knee/hock joint swell
    pb.add(m.fur, colorGeo(xform(new THREE.SphereGeometry(0.056, 10, 8), lx, 0.43, lz), colCream));
    // Slender lower cannon bone
    pb.add(m.fur, colorGeo(xform(new THREE.CylinderGeometry(0.048, 0.040, 0.34, 10), lx, 0.25, lz), colCream));
    // Dark cloven hoof seated on y = 0
    pb.add(m.glossy, colorGeo(xform(new THREE.CylinderGeometry(0.044, 0.052, 0.085, 10), lx, 0.0425, lz + 0.008), colHoof));
    return pb.build(name, lx, 0.76, lz);
  };
  const legFL = buildLeg(1, 1, 'legFL', true);
  const legFR = buildLeg(-1, 1, 'legFR', false);
  const legBL = buildLeg(1, -1, 'legBL', false);
  const legBR = buildLeg(-1, -1, 'legBR', true);
  root.add(legFL, legFR, legBL, legBR);

  // --- Swinging Tasseled Tail ---
  const tailPB = new PartBuilder();
  const dock = taperedTube(
    [
      new THREE.Vector3(0, 1.06, -0.71),
      new THREE.Vector3(0, 0.88, -0.79),
      new THREE.Vector3(0, 0.62, -0.80),
      new THREE.Vector3(0, 0.44, -0.79),
    ],
    0.028,
    0.014,
    10,
    8,
  );
  tailPB.add(m.fur, colorGeo(dock, colCream));
  // Fluffy dark switch tassel
  tailPB.add(
    m.fur,
    colorGeo(xform(new THREE.SphereGeometry(0.046, 10, 8), 0, 0.38, -0.79, 0, 0, 0, 0.72, 1.75, 0.72), colPatch),
  );
  const tail = tailPB.build('tail', 0, 1.06, -0.71);
  root.add(tail);

  groundRootToZero(root);
  root.userData.rig = { body, head, earL, earR, tail, legFL, legFR, legBL, legBR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealCow(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const graze = pulse(t, 0.22, 0.6);
  if (r.head) {
    const p = poseOf(r.head);
    r.head.rotation.x = p.rx + graze * 0.48 + Math.sin(t * 2.8) * 0.025;
    r.head.rotation.y = p.ry + Math.sin(t * 0.32) * 0.16;
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    const swat = pulse(t, 0.38, 1.7);
    r.tail.rotation.z = p.rz + Math.sin(t * 1.4) * 0.08 + swat * Math.sin(t * 9.5) * 0.55;
    r.tail.rotation.x = p.rx + swat * 0.18;
  }
  const earFlick = pulse(t, 0.52, 2.4);
  if (r.earL) r.earL.rotation.z = poseOf(r.earL).rz + earFlick * 0.24 + Math.sin(t * 0.8) * 0.04;
  if (r.earR) r.earR.rotation.z = poseOf(r.earR).rz - earFlick * 0.16 - Math.sin(t * 0.7) * 0.04;
  if (r.body) {
    const p = poseOf(r.body);
    r.body.position.y = p.py + Math.sin(t * 1.1) * 0.005;
  }
  const stride = Math.sin(gait) * weight * 0.07;
  if (r.legFL) r.legFL.rotation.x = poseOf(r.legFL).rx + stride;
  if (r.legBR) r.legBR.rotation.x = poseOf(r.legBR).rx + stride;
  if (r.legFR) r.legFR.rotation.x = poseOf(r.legFR).rx - stride;
  if (r.legBL) r.legBL.rotation.x = poseOf(r.legBL).rx - stride;
}

// ---------------------------------------------------------------------------
// 5. PIG (plump rosy-pink/spotted heritage pig, snout disc, curly tail)
// ---------------------------------------------------------------------------

export function buildRealPig(): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'pig';

  const colPink = 0xeaaea5;
  const colPinkShade = 0xd6928b;
  const colSpot = 0x7d5855;
  const colSnout = 0xe29292;
  const colHoof = 0x2d2624;

  // --- Plump Barrel Torso ---
  const bodyPB = new PartBuilder();
  const torso = sculptedBodyAlongZ(
    [
      [-0.50, 0.05, 0.44],
      [-0.43, 0.19, 0.43],
      [-0.25, 0.25, 0.42],
      [0.00, 0.265, 0.41],
      [0.24, 0.25, 0.42],
      [0.42, 0.19, 0.44],
      [0.49, 0.07, 0.45],
    ],
    24,
    0.94,
    0.92,
  );
  colorGeo(torso, (x, y, z, _nx, ny, _nz, out) => {
    out.setHex(colPinkShade).lerp(tmpColorB.setHex(colPink), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
    // Subtle heritage dusty spot on left rump & right shoulder
    const d1 = Math.hypot((x - 0.12) * 1.1, (y - 0.50) * 1.1, (z + 0.22) * 0.9);
    const d2 = Math.hypot((x + 0.14) * 1.2, (y - 0.48) * 1.2, (z - 0.16) * 1.0);
    if (d1 < 0.16 || d2 < 0.13) {
      out.lerp(tmpColorB.setHex(colSpot), 0.55);
    }
  });
  bodyPB.add(m.fur, torso);
  const body = bodyPB.build('body', 0, 0.42, 0);
  root.add(body);

  // --- Head, Tapered Snout Disc, Pointed Floppy Ears ---
  const headPB = new PartBuilder();
  const skull = xform(new THREE.SphereGeometry(0.185, 18, 14), 0, 0.48, 0.52, 0, 0, 0, 0.92, 0.94, 1.08);
  colorGeo(skull, (_x, _y, _z, _nx, ny, _nz, out) => {
    out.setHex(colPinkShade).lerp(tmpColorB.setHex(colPink), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
  });
  headPB.add(m.fur, skull);

  // Tapered porcine snout + flat tilted snout disc
  const snoutTube = xform(new THREE.CylinderGeometry(0.068, 0.094, 0.125, 14), 0, 0.445, 0.695, Math.PI / 2 + 0.08, 0, 0, 1.05, 1, 0.88);
  headPB.add(m.flesh, colorGeo(snoutTube, colSnout));
  const snoutDisc = xform(new THREE.CylinderGeometry(0.066, 0.068, 0.022, 16), 0, 0.440, 0.758, Math.PI / 2 + 0.08, 0, 0, 1.12, 1, 0.86);
  headPB.add(m.flesh, colorGeo(snoutDisc, 0xd98082));

  // Twin oval dark nostrils & glossy dark eyes
  for (const s of [-1, 1]) {
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.015, 8, 6), s * 0.026, 0.444, 0.768, 0, 0, 0, 0.85, 1.25, 0.45), 0x4a2428),
    );
    headPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.017, 10, 8), s * 0.118, 0.535, 0.612), 0x161212),
    );
  }
  const head = headPB.build('head', 0, 0.47, 0.40);
  root.add(head);

  // Floppy pointed ears nested inside head (head pivot at 0, 0.47, 0.40)
  const buildEar = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const ex = s * 0.105;
    const ey = 0.145;
    const ez = 0.115;
    pb.add(
      m.flesh,
      colorGeo(
        xform(new THREE.ConeGeometry(0.058, 0.145, 10), ex + s * 0.042, ey + 0.01, ez + 0.065, 1.18, s * 0.25, -s * 0.55, 0.92, 1, 0.36),
        0xe49c96,
      ),
    );
    return pb.build(name, ex, ey, ez);
  };
  const earL = buildEar(1, 'earL');
  const earR = buildEar(-1, 'earR');
  head.add(earL, earR);

  // --- 4 Sturdy Legs & Trotters ---
  const buildLeg = (sx: number, sz: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const lx = sx * 0.135;
    const lz = sz > 0 ? 0.26 : -0.27;
    pb.add(m.fur, colorGeo(xform(new THREE.CylinderGeometry(0.064, 0.042, 0.22, 10), lx, 0.175, lz), colPink));
    pb.add(m.glossy, colorGeo(xform(new THREE.CylinderGeometry(0.036, 0.042, 0.065, 10), lx, 0.0325, lz + 0.006), colHoof));
    return pb.build(name, lx, 0.26, lz);
  };
  const legFL = buildLeg(1, 1, 'legFL');
  const legFR = buildLeg(-1, 1, 'legFR');
  const legBL = buildLeg(1, -1, 'legBL');
  const legBR = buildLeg(-1, -1, 'legBR');
  root.add(legFL, legFR, legBL, legBR);

  // --- Curly 3D Helical Tail ---
  const tailPB = new PartBuilder();
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 12; i++) {
    const f = i / 12;
    const ang = f * Math.PI * 2.6;
    const rCoil = 0.026 * (1 - f * 0.35);
    coilPts.push(new THREE.Vector3(
      Math.sin(ang) * rCoil,
      0.47 + Math.cos(ang) * rCoil * 0.85 + f * 0.02,
      -0.48 - f * 0.095,
    ));
  }
  tailPB.add(m.flesh, colorGeo(taperedTube(coilPts, 0.015, 0.006, 16, 7), colSnout));
  const tail = tailPB.build('tail', 0, 0.47, -0.48);
  root.add(tail);

  groundRootToZero(root);
  root.userData.rig = { body, head, earL, earR, tail, legFL, legFR, legBL, legBR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealPig(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const root = pulse(t, 0.36, 1.1);
  if (r.head) {
    const p = poseOf(r.head);
    r.head.rotation.x = p.rx + root * 0.34 + Math.sin(t * 4.5) * 0.035 * (0.4 + root);
    r.head.rotation.y = p.ry + Math.sin(t * 0.6) * 0.14;
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    r.tail.rotation.y = p.ry + Math.sin(t * 6.5) * 0.24;
    r.tail.rotation.z = p.rz + Math.cos(t * 6.5) * 0.14;
  }
  if (r.earL) r.earL.rotation.x = poseOf(r.earL).rx + Math.sin(t * 2.4) * 0.09;
  if (r.earR) r.earR.rotation.x = poseOf(r.earR).rx + Math.sin(t * 2.4 + 0.4) * 0.09;
  const trot = Math.sin(gait) * weight * 0.08;
  if (r.legFL) r.legFL.rotation.x = poseOf(r.legFL).rx + trot;
  if (r.legBR) r.legBR.rotation.x = poseOf(r.legBR).rx + trot;
  if (r.legFR) r.legFR.rotation.x = poseOf(r.legFR).rx - trot;
  if (r.legBL) r.legBL.rotation.x = poseOf(r.legBL).rx - trot;
}

// ---------------------------------------------------------------------------
// 6. SHEEP (fluffy multi-puff cream wool body, dark charcoal face & legs)
// ---------------------------------------------------------------------------

export function buildRealSheep(): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'sheep';

  const colWoolTop = 0xf5f0e2;
  const colWoolBase = 0xd6ccb6;
  const colFace = 0x2c2927;
  const colHoof = 0x1a1816;

  // --- Fluffy Multi-Puff Organic Wool Fleece Body (8 blended puffs) ---
  const bodyPB = new PartBuilder();
  const puffs: Array<[number, number, number, number, number, number]> = [
    [0.00, 0.56, 0.00, 0.25, 0.23, 0.30],    // central barrel puff
    [0.00, 0.60, 0.22, 0.21, 0.20, 0.21],    // front chest/shoulder puff
    [0.00, 0.58, -0.24, 0.22, 0.21, 0.22],   // plump hindquarters puff
    [0.14, 0.56, 0.04, 0.17, 0.17, 0.22],    // left flank fleece
    [-0.14, 0.56, 0.04, 0.17, 0.17, 0.22],   // right flank fleece
    [0.12, 0.59, -0.16, 0.16, 0.16, 0.17],   // left rump fleece
    [-0.12, 0.59, -0.16, 0.16, 0.16, 0.17],  // right rump fleece
    [0.00, 0.67, 0.02, 0.20, 0.15, 0.25],    // arched woolly back crown
  ];
  for (const [px, py, pz, sx, sy, sz] of puffs) {
    const puff = new THREE.IcosahedronGeometry(1, 2);
    // Gentle deterministic fleece lumpiness before computing smooth normals
    const pos = puff.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const bump = 1 + organicNoise(vx * 1.4 + px * 5, vy * 1.4 + py * 5, vz * 1.4 + pz * 5) * 0.08;
      pos.setXYZ(i, vx * sx * bump + px, vy * sy * bump + py, vz * sz * bump + pz);
    }
    pos.needsUpdate = true;
    puff.computeVertexNormals();
    colorGeo(puff, (_x, y, _z, _nx, ny, _nz, out) => {
      const shade = THREE.MathUtils.clamp((y - 0.35) * 1.8 + ny * 0.35, 0, 1);
      out.setHex(colWoolBase).lerp(tmpColorB.setHex(colWoolTop), shade);
    });
    bodyPB.add(m.wool, puff);
  }
  const body = bodyPB.build('body', 0, 0.56, 0);
  root.add(body);

  // --- Dark Charcoal Head, Woolly Forelock & Drooping Ears ---
  const headPB = new PartBuilder();
  // Woolly neck ruff bridging chest to skull
  const ruff = xform(new THREE.IcosahedronGeometry(0.145, 2), 0, 0.64, 0.36, 0, 0, 0, 0.95, 1.02, 0.92);
  colorGeo(ruff, colWoolTop);
  headPB.add(m.wool, ruff);

  // Smooth dark charcoal ovine head tapering toward muzzle
  const skull = sculptedBodyAlongZ(
    [
      [0.36, 0.04, 0.72],
      [0.44, 0.105, 0.72],
      [0.54, 0.095, 0.70],
      [0.64, 0.068, 0.67],
      [0.70, 0.045, 0.65],
      [0.73, 0.015, 0.645],
    ],
    16,
    0.84,
    0.94,
  );
  colorGeo(skull, (_x, _y, _z, _nx, ny, _nz, out) => {
    out.setHex(0x23201e).lerp(tmpColorB.setHex(0x3a3634), THREE.MathUtils.clamp(ny * 0.5 + 0.5, 0, 1));
  });
  headPB.add(m.fur, skull);

  // Charming cream wool topknot puff on crown
  const topknot = xform(new THREE.IcosahedronGeometry(0.068, 2), 0, 0.805, 0.475, 0, 0, 0, 1.05, 0.78, 1.15);
  colorGeo(topknot, colWoolTop);
  headPB.add(m.wool, topknot);

  // Expressive warm amber-dark eyes
  for (const s of [-1, 1]) {
    headPB.add(m.glossy, colorGeo(xform(new THREE.SphereGeometry(0.016, 10, 8), s * 0.072, 0.735, 0.545), 0x261c12));
  }
  const head = headPB.build('head', 0, 0.65, 0.34);
  root.add(head);

  // Drooping dark ears nested in head (local coords relative to 0, 0.65, 0.34)
  const buildEar = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const ex = s * 0.082;
    const ey = 0.095;
    const ez = 0.135;
    pb.add(
      m.fur,
      colorGeo(
        xform(new THREE.SphereGeometry(0.042, 10, 8), ex + s * 0.058, ey - 0.032, ez + 0.01, 0.12, -s * 0.15, -s * 0.52, 1.65, 0.45, 0.68),
        colFace,
      ),
    );
    return pb.build(name, ex, ey, ez);
  };
  const earL = buildEar(1, 'earL');
  const earR = buildEar(-1, 'earR');
  head.add(earL, earR);

  // --- 4 Slender Dark Legs ---
  const buildLeg = (sx: number, sz: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    const lx = sx * 0.135;
    const lz = sz > 0 ? 0.21 : -0.23;
    // Woolly upper cuff
    pb.add(m.wool, colorGeo(xform(new THREE.SphereGeometry(0.068, 10, 8), lx, 0.36, lz, 0, 0, 0, 0.9, 1.1, 0.9), colWoolBase));
    // Slender dark shin
    pb.add(m.fur, colorGeo(xform(new THREE.CylinderGeometry(0.034, 0.027, 0.31, 10), lx, 0.195, lz), colFace));
    // Glossy black hoof
    pb.add(m.glossy, colorGeo(xform(new THREE.CylinderGeometry(0.028, 0.033, 0.048, 8), lx, 0.024, lz + 0.005), colHoof));
    return pb.build(name, lx, 0.38, lz);
  };
  const legFL = buildLeg(1, 1, 'legFL');
  const legFR = buildLeg(-1, 1, 'legFR');
  const legBL = buildLeg(1, -1, 'legBL');
  const legBR = buildLeg(-1, -1, 'legBR');
  root.add(legFL, legFR, legBL, legBR);

  // --- Fluffy Woolly Bobtail ---
  const tailPB = new PartBuilder();
  tailPB.add(
    m.wool,
    colorGeo(xform(new THREE.SphereGeometry(0.065, 10, 8), 0, 0.50, -0.44, 0.35, 0, 0, 0.82, 1.45, 0.85), colWoolBase),
  );
  const tail = tailPB.build('tail', 0, 0.56, -0.41);
  root.add(tail);

  groundRootToZero(root);
  root.userData.rig = { body, head, earL, earR, tail, legFL, legFR, legBL, legBR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealSheep(obj: THREE.Object3D, t: number, gait = 0, weight = 0): void {
  const r = rigOf(obj);
  const graze = pulse(t, 0.25, 1.9);
  if (r.head) {
    const p = poseOf(r.head);
    r.head.rotation.x = p.rx + graze * 0.45 + Math.sin(t * 2.2) * 0.025;
    r.head.rotation.y = p.ry + Math.sin(t * 0.40) * 0.16;
  }
  if (r.tail) {
    const p = poseOf(r.tail);
    const wag = pulse(t, 0.48, 0.8);
    r.tail.rotation.z = p.rz + Math.sin(t * 10) * 0.25 * wag + Math.sin(t * 1.6) * 0.04;
  }
  const flick = pulse(t, 0.41, 2.7);
  if (r.earL) r.earL.rotation.z = poseOf(r.earL).rz + flick * 0.22;
  if (r.earR) r.earR.rotation.z = poseOf(r.earR).rz - flick * 0.18;
  const step = Math.sin(gait) * weight * 0.07;
  if (r.legFL) r.legFL.rotation.x = poseOf(r.legFL).rx + step;
  if (r.legBR) r.legBR.rotation.x = poseOf(r.legBR).rx + step;
  if (r.legFR) r.legFR.rotation.x = poseOf(r.legFR).rx - step;
  if (r.legBL) r.legBL.rotation.x = poseOf(r.legBL).rx - step;
}

// ---------------------------------------------------------------------------
// 7. BEE (fuzzy amber-and-black banded ovoid, translucent buzzing wings)
// ---------------------------------------------------------------------------

export function buildRealBee(): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'bee';

  const colAmber = 0xf2b31d;
  const colFuzz = 0xd69318;
  const colBlack = 0x1b1917;

  // --- Fuzzy Banded Body ---
  const bodyPB = new PartBuilder();
  // Pointed banded ovoid abdomen along Z (-0.036 .. +0.002)
  const abdomen = sculptedBodyAlongZ(
    [
      [-0.037, 0.001, 0.022],
      [-0.032, 0.009, 0.024],
      [-0.024, 0.015, 0.026],
      [-0.014, 0.017, 0.027],
      [-0.005, 0.014, 0.027],
      [0.001, 0.007, 0.027],
    ],
    16,
    0.96,
    0.94,
  );
  colorGeo(abdomen, (_x, _y, z, _nx, _ny, _nz, out) => {
    const stripe = Math.sin((z + 0.035) * 440);
    out.setHex(stripe > 0 ? colAmber : colBlack);
  });
  bodyPB.add(m.fur, abdomen);

  // Fuzzy amber thorax
  const thorax = xform(new THREE.SphereGeometry(0.014, 14, 10), 0, 0.028, 0.011, 0, 0, 0, 0.96, 0.94, 1.05);
  colorGeo(thorax, (_x, y, _z, _nx, _ny, _nz, out) => {
    out.setHex(y > 0.026 ? colFuzz : colBlack);
  });
  bodyPB.add(m.fur, thorax);

  // Dark head + glossy compound eyes + curved tiny antennae
  bodyPB.add(
    m.glossy,
    colorGeo(xform(new THREE.SphereGeometry(0.010, 12, 10), 0, 0.028, 0.027, 0, 0, 0, 1.05, 0.95, 0.88), colBlack),
  );
  for (const s of [-1, 1]) {
    bodyPB.add(
      m.glossy,
      colorGeo(xform(new THREE.SphereGeometry(0.0046, 8, 6), s * 0.0085, 0.030, 0.031, 0, 0, 0, 0.75, 1.25, 0.95), 0x101014),
    );
    const ant = taperedTube(
      [
        new THREE.Vector3(s * 0.003, 0.034, 0.033),
        new THREE.Vector3(s * 0.007, 0.041, 0.038),
        new THREE.Vector3(s * 0.011, 0.042, 0.044),
      ],
      0.0012, 0.0014, 6, 5,
    );
    bodyPB.add(m.glossy, colorGeo(ant, colBlack));
    // Tucked trailing legs
    for (let li = 0; li < 3; li++) {
      bodyPB.add(
        m.glossy,
        colorGeo(
          xform(new THREE.CylinderGeometry(0.0012, 0.0009, 0.014, 5), s * 0.010, 0.015, 0.016 - li * 0.010, -0.35, 0, s * 0.25),
          colBlack,
        ),
      );
    }
  }
  const body = bodyPB.build('body', 0, 0.026, 0, false, true);
  root.add(body);

  // --- Delicate Translucent Iridescent Buzzing Oval Wings (nested in body) ---
  const buildWing = (s: number, name: string): THREE.Group => {
    const pb = new PartBuilder();
    // Forewing + smaller hindwing oval blades
    const fore = xform(
      new THREE.CircleGeometry(0.016, 14),
      s * 0.020, 0.014, 0.010,
      -Math.PI / 2, 0, s * 0.14,
      1.25, 0.56, 1,
    );
    const hind = xform(
      new THREE.CircleGeometry(0.011, 12),
      s * 0.015, 0.013, 0.000,
      -Math.PI / 2, 0, -s * 0.15,
      1.15, 0.52, 1,
    );
    pb.add(m.beeWing, fore);
    pb.add(m.beeWing, hind);
    return pb.build(name, s * 0.006, 0.012, 0.009, false, false);
  };
  const wingL = buildWing(1, 'wingL');
  const wingR = buildWing(-1, 'wingR');
  body.add(wingL, wingR);

  groundRootToZero(root);
  root.userData.rig = { body, wingL, wingR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealBee(obj: THREE.Object3D, t: number): void {
  const r = rigOf(obj);
  if (r.body) {
    const p = poseOf(r.body);
    r.body.position.y = p.py + Math.sin(t * 3.1) * 0.005;
    r.body.rotation.z = p.rz + Math.sin(t * 1.5) * 0.07;
    r.body.rotation.x = p.rx + Math.sin(t * 1.1) * 0.05;
  }
  // High-frequency buzzing wing oscillation
  const buzz = 0.15 + 0.68 * Math.abs(Math.sin(t * 48));
  if (r.wingL) r.wingL.rotation.z = poseOf(r.wingL).rz + buzz;
  if (r.wingR) r.wingR.rotation.z = poseOf(r.wingR).rz - buzz;
}

// ---------------------------------------------------------------------------
// 8. BUTTERFLY (variant 0 = Monarch orange, 1 = Swallowtail yellow)
// ---------------------------------------------------------------------------

/** Build a smooth contoured 3D-cambered butterfly wing blade (fore + hind lobe). */
function buildButterflyWingBlade(side: 1 | -1, isSwallowtail: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Shape in 2D (x = span outward 0..0.064, y = fore/aft -0.044..+0.044)
  shape.moveTo(0.002, 0.016);
  // Forewing leading edge sweeping gracefully forward and outward
  shape.bezierCurveTo(0.022, 0.036, 0.048, 0.044, 0.063, 0.034);
  // Forewing outer scalloped margin
  shape.bezierCurveTo(0.066, 0.022, 0.056, 0.004, 0.044, -0.004);
  // Fore-hind wing notch
  shape.quadraticCurveTo(0.036, -0.007, 0.048, -0.014);
  // Hindwing outer margin
  if (isSwallowtail) {
    // Signature graceful swallowtail extension!
    shape.bezierCurveTo(0.052, -0.024, 0.042, -0.035, 0.032, -0.038);
    shape.lineTo(0.036, -0.054);
    shape.lineTo(0.027, -0.052);
    shape.lineTo(0.024, -0.039);
    shape.bezierCurveTo(0.014, -0.040, 0.006, -0.030, 0.002, -0.018);
  } else {
    shape.bezierCurveTo(0.050, -0.028, 0.034, -0.042, 0.016, -0.040);
    shape.bezierCurveTo(0.008, -0.036, 0.004, -0.026, 0.002, -0.016);
  }
  shape.closePath();

  const geo = new THREE.ShapeGeometry(shape, 10);
  // Remap planar (x, y) into 3D wing plane (X = side*span, Y = gentle camber arch, Z = fore/aft)
  // and map UVs neatly into [0..1] × [0..1] for the procedural wing texture.
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i); // 0..0.066
    const sy = pos.getY(i); // -0.054..+0.044
    const u = THREE.MathUtils.clamp(sx / 0.065, 0, 1);
    const v = THREE.MathUtils.clamp((sy + 0.046) / 0.090, 0, 1);
    // Subtle natural wing camber & slight upward dihedral lift
    const camber = Math.sin(u * Math.PI) * 0.0045 + u * 0.011;
    pos.setXYZ(i, side * sx, camber, sy);
    // Canvas y=0 is top (leading edge => v=1), Three.js CanvasTexture flipY=true maps v=1 to top
    uv.setXY(i, u, v);

    // Rich vertex color fallback (used in Node/Vitest when CanvasTexture is null)
    const edge = u > 0.84 || v > 0.90 || v < 0.12;
    if (edge) {
      tmpColor.setHex(0x1b1818);
    } else if (isSwallowtail) {
      tmpColor.setHex(0xf4cf32);
    } else {
      tmpColor.setHex(0xef6e18);
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

export function buildRealButterfly(variant = 0): THREE.Group {
  const m = getAnimalMaterials();
  const root = new THREE.Group();
  root.name = 'butterfly';

  const isSwallowtail = (((variant % 2) + 2) % 2) === 1;
  const wingMat = isSwallowtail ? m.butterflySwallowtail : m.butterflyMonarch;
  const colBody = 0x1d1a1a;

  // --- Slender Velvety Body + Clubbed Antennae ---
  const bodyPB = new PartBuilder();
  const torso = sculptedBodyAlongZ(
    [
      [-0.026, 0.001, 0.022],
      [-0.016, 0.0032, 0.023],
      [-0.004, 0.0042, 0.025],
      [0.008, 0.0052, 0.026],
      [0.016, 0.0038, 0.027],
      [0.022, 0.0044, 0.028],
      [0.025, 0.0012, 0.028],
    ],
    10,
    0.9,
    0.95,
  );
  bodyPB.add(m.fur, colorGeo(torso, colBody));

  for (const s of [-1, 1]) {
    const ant = taperedTube(
      [
        new THREE.Vector3(s * 0.0018, 0.030, 0.024),
        new THREE.Vector3(s * 0.006, 0.038, 0.033),
        new THREE.Vector3(s * 0.011, 0.044, 0.041),
      ],
      0.0008, 0.0013, 6, 5,
    );
    bodyPB.add(m.glossy, colorGeo(ant, colBody));
  }
  const body = bodyPB.build('body', 0, 0.025, 0, false, true);
  root.add(body);

  // --- Paired Curved Sculpted Wings (nested in body) ---
  const buildWing = (side: 1 | -1, name: string): THREE.Group => {
    const g = new THREE.Group();
    g.name = name;
    g.position.set(side * 0.003, 0.003, 0.003);
    const mesh = new THREE.Mesh(buildButterflyWingBlade(side, isSwallowtail), wingMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    g.add(mesh);
    return g;
  };
  const wingL = buildWing(1, 'wingL');
  const wingR = buildWing(-1, 'wingR');
  body.add(wingL, wingR);

  groundRootToZero(root);
  root.userData.rig = { body, wingL, wingR } satisfies AnimalRig;
  savePoses(root);
  return root;
}

export function tickRealButterfly(obj: THREE.Object3D, t: number): void {
  const r = rigOf(obj);
  if (r.body) {
    const p = poseOf(r.body);
    r.body.position.y = p.py + Math.sin(t * 2.2) * 0.008;
    r.body.rotation.z = p.rz + Math.sin(t * 0.9) * 0.09;
    r.body.rotation.x = p.rx + Math.cos(t * 1.4) * 0.05;
  }
  // Graceful rhythmic wingbeat with gentle glide openness
  const beat = Math.sin(t * 5.2) * (0.55 + 0.45 * Math.sin(t * 0.85));
  const angle = 0.22 + beat * 0.56;
  if (r.wingL) r.wingL.rotation.z = poseOf(r.wingL).rz + angle;
  if (r.wingR) r.wingR.rotation.z = poseOf(r.wingR).rz - angle;
}
