/**
 * Photoreal PBR garden & farm dressing props for World3D.
 *
 * Replaces blocky voxel tools in World3D while keeping `src/creative/**`
 * untouched. Built with smooth sculpted geometry and a small curated CC0 PBR
 * material palette (`cedar`, `metal`, `fabric`, `roof` via `pbrAssets.ts`),
 * matching real-world metric dimensions (`PROP_SIZE_M` in `dressing.ts`):
 *  - `wheelbarrow`  (~1.20 m) — flared galvanized pan, cedar handles, pneumatic tire
 *  - `watering-can` (~0.35 m) — galvanized can, splash guard, dual handles, brass rose
 *  - `bucket`       (~0.28 m) — tapered corrugated zinc pail, water, wire bail + wood grip
 *  - `seed-bag`     (~0.45 m) — plump cinched CC0 burlap sack, ruffled collar, sisal twine
 *  - `hoe`          (~1.50 m) — turned ash/cedar handle, forged swan-neck, beveled blade
 *  - `pitchfork`    (~1.50 m) — turned handle with D-grip, forged socket & 4 curved tines
 *
 * Conventions:
 *  - Origin centered horizontally at `(0, 0)` with base seated flush on `y = 0`.
 *  - Local front faces `+Z`, up is `+Y` (leaning tools stand upright along `+Y`
 *    so `dressing.ts`'s `-15°` X-tilt leans their handle tops cleanly toward `-Z`).
 *  - 100% deterministic (zero `Math.random()`) and Node/Vitest-safe.
 *  - Shared module-cached PBR materials tagged `userData.shared = true` so
 *    `disposeDressing` never disposes shared materials or CC0 textures.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createPbrMaterial } from '@/three/pbrAssets';

// ---------------------------------------------------------------------------
// Shared Curated PBR Prop Material Palette (module-cached, never disposed)
// ---------------------------------------------------------------------------

interface PropMaterials {
  cedar: THREE.MeshStandardMaterial;
  galvMetal: THREE.MeshStandardMaterial;
  darkIron: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  burlap: THREE.MeshStandardMaterial;
  twine: THREE.MeshStandardMaterial;
  labelCream: THREE.MeshStandardMaterial;
  paintedEnamel: THREE.MeshStandardMaterial;
  waterSurface: THREE.MeshStandardMaterial;
}

let cachedPropMats: PropMaterials | null = null;

function tagShared<T extends THREE.Material>(mat: T): T {
  mat.userData = { ...mat.userData, shared: true, photoreal: true };
  return mat;
}

function getPropMaterials(): PropMaterials {
  if (cachedPropMats) return cachedPropMats;

  cachedPropMats = {
    cedar: tagShared(createPbrMaterial('cedar', {
      repeatX: 1,
      repeatY: 2,
      color: 0xe6d2b6,
      roughness: 0.78,
      metalness: 0.02,
      normalScale: 0.85,
      envMapIntensity: 0.42,
    })),
    galvMetal: tagShared(createPbrMaterial('metal', {
      repeatX: 1.4,
      repeatY: 1.4,
      color: 0xd6dce2,
      roughness: 0.36,
      metalness: 0.82,
      normalScale: 0.68,
      envMapIntensity: 1.05,
    })),
    darkIron: tagShared(createPbrMaterial('metal', {
      repeatX: 1,
      repeatY: 1,
      color: 0x3a3e44,
      roughness: 0.48,
      metalness: 0.78,
      normalScale: 0.78,
      envMapIntensity: 0.80,
    })),
    brass: tagShared(new THREE.MeshStandardMaterial({
      color: 0xcfa044,
      roughness: 0.28,
      metalness: 0.88,
      envMapIntensity: 1.15,
    })),
    rubber: tagShared(new THREE.MeshStandardMaterial({
      color: 0x222427,
      roughness: 0.88,
      metalness: 0.04,
      envMapIntensity: 0.24,
    })),
    burlap: tagShared(createPbrMaterial('fabric', {
      repeatX: 2.2,
      repeatY: 2.2,
      color: 0xcab084,
      roughness: 0.92,
      metalness: 0.0,
      normalScale: 1.05,
      envMapIntensity: 0.26,
    })),
    twine: tagShared(new THREE.MeshStandardMaterial({
      color: 0xa68652,
      roughness: 0.90,
      metalness: 0.0,
      envMapIntensity: 0.25,
    })),
    labelCream: tagShared(createPbrMaterial('fabric', {
      repeatX: 1,
      repeatY: 1,
      color: 0xf1e8d6,
      roughness: 0.88,
      metalness: 0.0,
      normalScale: 0.35,
      envMapIntensity: 0.30,
    })),
    paintedEnamel: tagShared(createPbrMaterial('roof', {
      repeatX: 1,
      repeatY: 1,
      color: 0x316645,
      roughness: 0.34,
      metalness: 0.30,
      normalScale: 0.28,
      envMapIntensity: 0.86,
    })),
    waterSurface: tagShared(new THREE.MeshStandardMaterial({
      color: 0x2e6172,
      roughness: 0.10,
      metalness: 0.14,
      transparent: true,
      opacity: 0.84,
      envMapIntensity: 1.25,
    })),
  };
  return cachedPropMats;
}

// ---------------------------------------------------------------------------
// Sculpting & Batching Helpers
// ---------------------------------------------------------------------------

const tmpMat4 = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const UP_Y = new THREE.Vector3(0, 1, 0);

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

/** Cylinder segment aligned directly between 3D points `a` and `b`. */
function rodBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  rA: number,
  rB = rA,
  radialSegments = 10,
): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(dir.length(), 1e-5);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const geo = new THREE.CylinderGeometry(rB, rA, len, radialSegments);
  const q = new THREE.Quaternion().setFromUnitVectors(UP_Y, dir.clone().divideScalar(len));
  const mat = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(mat);
  return geo;
}

/** Smooth tapered curved tube along control points. */
function taperedTube(
  points: THREE.Vector3[],
  rStart: number,
  rEnd: number,
  tubularSegments = 16,
  radialSegments = 8,
  closed = false,
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, closed);
  const frames = curve.computeFrenetFrames(tubularSegments, closed);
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
      v.copy(p)
        .addScaledVector(N, r * Math.cos(theta))
        .addScaledVector(B, r * Math.sin(theta));
      positions.push(v.x, v.y, v.z);
      uvs.push(u, t * 2);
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

/** Merge geometries sharing a material (preserving smooth normals) into one draw call. */
function mergeGeos(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  for (const raw of geos) {
    const g = raw.getIndex() ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (!g.getAttribute('uv')) {
      const count = g.getAttribute('position').count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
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
    throw new Error('realDressing: failed to merge prop geometries');
  }
  return merged;
}

class PropBuilder {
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

  /** Build centered horizontally on `(0, 0)` with base seated cleanly on `y = 0`. */
  build(name: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, geos] of this.buckets) {
      const merged = mergeGeos(geos);
      const mesh = new THREE.Mesh(merged, mat);
      const isTransparent = Boolean((mat as THREE.MeshStandardMaterial).transparent);
      mesh.castShadow = !isTransparent;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.buckets.clear();

    // Seat cleanly at bottom-center (0, 0, 0) in local coordinates
    group.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(group);
    const center = box.getCenter(new THREE.Vector3());
    for (const child of group.children) {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.translate(-center.x, -box.min.y, -center.z);
      }
    }
    group.updateMatrixWorld(true);
    return group;
  }
}

// ---------------------------------------------------------------------------
// 1. WHEELBARROW (~1.20 m) — flared galvanized tray, cedar handles, rubber tire
// ---------------------------------------------------------------------------

/** Build a hollow sloped flared galvanized steel tray with outward & inward walls. */
function buildWheelbarrowTrayGeometry(): THREE.BufferGeometry {
  // Bottom pan corners (y = 0.335): narrower, tucked over handles
  const bFL = new THREE.Vector3(0.175, 0.335, 0.21);
  const bFR = new THREE.Vector3(-0.175, 0.335, 0.21);
  const bBL = new THREE.Vector3(0.165, 0.335, -0.22);
  const bBR = new THREE.Vector3(-0.165, 0.335, -0.22);

  // Upper rim corners (flared wider, nose jutting forward over wheel!)
  const tFL = new THREE.Vector3(0.285, 0.585, 0.44);
  const tFR = new THREE.Vector3(-0.285, 0.585, 0.44);
  const tBL = new THREE.Vector3(0.275, 0.560, -0.31);
  const tBR = new THREE.Vector3(-0.275, 0.560, -0.31);

  // Inset thickness for interior floor & inner rim (8 mm wall thickness)
  const inset = (v: THREE.Vector3, dx: number, dy: number, dz: number): THREE.Vector3 =>
    new THREE.Vector3(v.x + dx, v.y + dy, v.z + dz);
  const ibFL = inset(bFL, -0.008, 0.009, -0.008);
  const ibFR = inset(bFR, 0.008, 0.009, -0.008);
  const ibBL = inset(bBL, -0.008, 0.009, 0.008);
  const ibBR = inset(bBR, 0.008, 0.009, 0.008);

  const itFL = inset(tFL, -0.009, 0, -0.010);
  const itFR = inset(tFR, 0.009, 0, -0.010);
  const itBL = inset(tBL, -0.009, 0, 0.009);
  const itBR = inset(tBR, 0.009, 0, 0.009);

  const positions: number[] = [];
  const uvs: number[] = [];
  const pushQuad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3): void => {
    // Two CCW triangles (a,b,c) and (a,c,d)
    const verts = [a, b, c, a, c, d];
    const qUvs: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    for (let i = 0; i < 6; i++) {
      const p = verts[i]!;
      positions.push(p.x, p.y, p.z);
      uvs.push(qUvs[i]![0], qUvs[i]![1]);
    }
  };

  // Outer faces (outward winding)
  pushQuad(bBL, bFL, bFR, bBR); // outer bottom (normal -Y)
  pushQuad(bFR, bFL, tFL, tFR); // outer sloped front nose
  pushQuad(bBL, bBR, tBR, tBL); // outer sloped rear wall
  pushQuad(bFL, bBL, tBL, tFL); // outer left (+X) flare
  pushQuad(bBR, bFR, tFR, tBR); // outer right (-X) flare

  // Inner cavity faces (inward winding)
  pushQuad(ibBL, ibBR, ibFR, ibFL); // inner bottom (normal +Y)
  pushQuad(ibFL, ibFR, itFR, itFL); // inner front slope
  pushQuad(ibBR, ibBL, itBL, itBR); // inner rear slope
  pushQuad(ibBL, ibFL, itFL, itBL); // inner left wall
  pushQuad(ibFR, ibBR, itBR, itFR); // inner right wall

  // Top rim cap bevel strip connecting outer rim to inner rim
  pushQuad(tFR, tFL, itFL, itFR);
  pushQuad(tBL, tBR, itBR, itBL);
  pushQuad(tFL, tBL, itBL, itFL);
  pushQuad(tBR, tFR, itFR, itBR);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeVertexNormals();
  return geo;
}

export function buildRealWheelbarrow(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Flared galvanized steel tray + rolled perimeter rim tube ---
  pb.add(m.galvMetal, buildWheelbarrowTrayGeometry());
  const rimLoop = taperedTube(
    [
      new THREE.Vector3(0.285, 0.585, 0.44),
      new THREE.Vector3(0.0, 0.588, 0.455),
      new THREE.Vector3(-0.285, 0.585, 0.44),
      new THREE.Vector3(-0.280, 0.572, 0.06),
      new THREE.Vector3(-0.275, 0.560, -0.31),
      new THREE.Vector3(0.0, 0.560, -0.315),
      new THREE.Vector3(0.275, 0.560, -0.31),
      new THREE.Vector3(0.280, 0.572, 0.06),
    ],
    0.011, 0.011, 40, 8, true,
  );
  pb.add(m.galvMetal, rimLoop);

  // --- Twin smooth turned ash/cedar wooden handles + contoured rubber grips ---
  for (const s of [-1, 1]) {
    const front = new THREE.Vector3(s * 0.095, 0.225, 0.45);
    const rearGripStart = new THREE.Vector3(s * 0.220, 0.445, -0.46);
    const rearTip = new THREE.Vector3(s * 0.242, 0.478, -0.60);
    pb.add(m.cedar, rodBetween(front, rearGripStart, 0.020, 0.020, 10));
    pb.add(m.rubber, rodBetween(rearGripStart, rearTip, 0.023, 0.021, 10));
    pb.add(m.rubber, xform(new THREE.SphereGeometry(0.021, 8, 8), rearTip.x, rearTip.y, rearTip.z));

    // Wooden tray mounting riser wedges under pan
    pb.add(
      m.cedar,
      rodBetween(new THREE.Vector3(s * 0.135, 0.285, 0.14), new THREE.Vector3(s * 0.145, 0.340, 0.14), 0.020, 0.020, 8),
    );
  }

  // --- Tubular steel front nose guard, axle brackets & twin standing legs ---
  // Front nose guard bumper curving cleanly past wheel
  pb.add(
    m.darkIron,
    taperedTube(
      [
        new THREE.Vector3(0.095, 0.225, 0.44),
        new THREE.Vector3(0.115, 0.265, 0.57),
        new THREE.Vector3(0.0, 0.295, 0.61),
        new THREE.Vector3(-0.115, 0.265, 0.57),
        new THREE.Vector3(-0.095, 0.225, 0.44),
      ],
      0.011, 0.011, 20, 8,
    ),
  );

  for (const s of [-1, 1]) {
    // Front tray nose brace strut
    pb.add(
      m.darkIron,
      rodBetween(new THREE.Vector3(s * 0.098, 0.24, 0.46), new THREE.Vector3(s * 0.165, 0.44, 0.34), 0.0085, 0.0085, 8),
    );
    // Axle fork hanger down to wheel axle
    pb.add(
      m.darkIron,
      rodBetween(new THREE.Vector3(s * 0.092, 0.225, 0.42), new THREE.Vector3(s * 0.082, 0.175, 0.42), 0.011, 0.011, 8),
    );
    // Curved U-shaped tubular standing leg touching y = 0.010 (tube r=0.010 => bottom at y = 0!)
    pb.add(
      m.darkIron,
      taperedTube(
        [
          new THREE.Vector3(s * 0.155, 0.340, 0.02),
          new THREE.Vector3(s * 0.195, 0.035, -0.06),
          new THREE.Vector3(s * 0.200, 0.010, -0.15),
          new THREE.Vector3(s * 0.200, 0.010, -0.24),
          new THREE.Vector3(s * 0.185, 0.375, -0.28),
        ],
        0.0105, 0.0105, 20, 8,
      ),
    );
  }
  // Horizontal rear leg stabilizer crossbar
  pb.add(
    m.darkIron,
    rodBetween(new THREE.Vector3(-0.192, 0.145, -0.225), new THREE.Vector3(0.192, 0.145, -0.225), 0.0085, 0.0085, 8),
  );

  // --- Smooth Pneumatic Rubber Wheel + Painted Steel Dish Rim + Axle ---
  const wheelY = 0.175;
  const wheelZ = 0.42;
  pb.add(
    m.rubber,
    xform(new THREE.TorusGeometry(0.130, 0.045, 14, 28), 0, wheelY, wheelZ, 0, Math.PI / 2, 0),
  );
  // Heritage green painted steel rim disc
  pb.add(
    m.paintedEnamel,
    xform(new THREE.CylinderGeometry(0.092, 0.092, 0.048, 20), 0, wheelY, wheelZ, 0, 0, Math.PI / 2),
  );
  // Central dark iron hub & through-axle rod
  pb.add(
    m.darkIron,
    xform(new THREE.CylinderGeometry(0.024, 0.024, 0.068, 12), 0, wheelY, wheelZ, 0, 0, Math.PI / 2),
  );
  pb.add(
    m.darkIron,
    xform(new THREE.CylinderGeometry(0.011, 0.011, 0.190, 10), 0, wheelY, wheelZ, 0, 0, Math.PI / 2),
  );

  return pb.build('wheelbarrow');
}

// ---------------------------------------------------------------------------
// 2. WATERING CAN (~0.35 m) — galvanized body, dual handles, brass rose
// ---------------------------------------------------------------------------

export function buildRealWateringCan(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Cylindrical/slightly tapered hollow galvanized body with rolled lip & swage beads ---
  const bodyProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.004),
    new THREE.Vector2(0.076, 0.004),
    new THREE.Vector2(0.080, 0.000), // chime rim seated at y = 0
    new THREE.Vector2(0.082, 0.008),
    new THREE.Vector2(0.081, 0.042),
    new THREE.Vector2(0.0835, 0.048), // lower decorative swage bead
    new THREE.Vector2(0.080, 0.054),
    new THREE.Vector2(0.077, 0.128),
    new THREE.Vector2(0.0795, 0.134), // upper decorative swage bead
    new THREE.Vector2(0.076, 0.140),
    new THREE.Vector2(0.075, 0.168),
    new THREE.Vector2(0.079, 0.174), // rolled top lip outer
    new THREE.Vector2(0.075, 0.178), // rolled lip crest
    new THREE.Vector2(0.071, 0.173), // inner wall top
    new THREE.Vector2(0.073, 0.010), // inner wall bottom
    new THREE.Vector2(0.001, 0.010),
  ];
  pb.add(m.galvMetal, new THREE.LatheGeometry(bodyProfile, 26));

  // --- Half-covered crescent splash guard top over front (+Z) half ---
  const guardShape = new THREE.Shape();
  guardShape.absarc(0, 0, 0.075, 0, Math.PI, false);
  guardShape.closePath();
  const guardGeo = new THREE.ExtrudeGeometry(guardShape, { depth: 0.004, bevelEnabled: false, curveSegments: 16 });
  // Rotate so semicircle lies horizontal in XZ over +Z half
  pb.add(m.galvMetal, xform(guardGeo, 0, 0.174, 0, Math.PI / 2, 0, 0));
  // Rolled edge stiffener across the baffle straight edge
  pb.add(m.galvMetal, rodBetween(new THREE.Vector3(-0.074, 0.174, 0), new THREE.Vector3(0.074, 0.174, 0), 0.0035, 0.0035, 8));

  // --- Curved arching rear carry handle (-Z) ---
  pb.add(
    m.galvMetal,
    taperedTube(
      [
        new THREE.Vector3(0, 0.032, -0.077),
        new THREE.Vector3(0, 0.048, -0.122),
        new THREE.Vector3(0, 0.105, -0.140),
        new THREE.Vector3(0, 0.158, -0.118),
        new THREE.Vector3(0, 0.170, -0.073),
      ],
      0.0072, 0.0072, 18, 8,
    ),
  );

  // --- Top cross carry handle arching over splash guard ---
  pb.add(
    m.galvMetal,
    taperedTube(
      [
        new THREE.Vector3(0, 0.172, -0.068),
        new THREE.Vector3(0, 0.222, -0.038),
        new THREE.Vector3(0, 0.240, 0.008),
        new THREE.Vector3(0, 0.218, 0.048),
        new THREE.Vector3(0, 0.174, 0.066),
      ],
      0.0062, 0.0062, 16, 8,
    ),
  );

  // --- Slender angled tapered pouring spout (+Z) + reinforcing cross-brace ---
  const spoutBase = new THREE.Vector3(0, 0.042, 0.070);
  const spoutTip = new THREE.Vector3(0, 0.194, 0.184);
  pb.add(m.galvMetal, rodBetween(spoutBase, spoutTip, 0.0165, 0.0082, 14));
  // Flared solder collar where spout joins body
  pb.add(m.galvMetal, xform(new THREE.SphereGeometry(0.019, 10, 8), 0, 0.044, 0.075, 0, 0, 0, 1.0, 1.15, 0.75));
  // Reinforcing cross-strut between spout and front upper rim
  pb.add(m.galvMetal, rodBetween(new THREE.Vector3(0, 0.160, 0.072), new THREE.Vector3(0, 0.146, 0.146), 0.0038, 0.0038, 8));

  // --- Flared Brass Rose Sprinkler Head aligned along spout axis ---
  const roseProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0088, 0.000),
    new THREE.Vector2(0.0110, 0.008),
    new THREE.Vector2(0.0275, 0.026),
    new THREE.Vector2(0.0295, 0.030), // rose outer rim
    new THREE.Vector2(0.0275, 0.033),
    new THREE.Vector2(0.0180, 0.037), // gentle domed perforated shower face
    new THREE.Vector2(0.0005, 0.0385),
  ];
  const roseGeo = new THREE.LatheGeometry(roseProfile, 22);
  const spoutDir = new THREE.Vector3().subVectors(spoutTip, spoutBase).normalize();
  const roseQuat = new THREE.Quaternion().setFromUnitVectors(UP_Y, spoutDir);
  roseGeo.applyMatrix4(new THREE.Matrix4().compose(spoutTip, roseQuat, new THREE.Vector3(1, 1, 1)));
  pb.add(m.brass, roseGeo);

  return pb.build('watering-can');
}

// ---------------------------------------------------------------------------
// 3. BUCKET (~0.28 m) — tapered corrugated zinc farm pail, wire bail + wood grip
// ---------------------------------------------------------------------------

export function buildRealBucket(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Hollow tapered galvanized zinc pail with 3 raised swage ribs & rolled rim ---
  const pailProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.008), // outer bottom center (recessed chime)
    new THREE.Vector2(0.088, 0.008),
    new THREE.Vector2(0.092, 0.000), // chime rim seated flat at y = 0
    new THREE.Vector2(0.095, 0.006),
    new THREE.Vector2(0.104, 0.070),
    new THREE.Vector2(0.108, 0.076), // corrugated swage rib 1
    new THREE.Vector2(0.105, 0.082),
    new THREE.Vector2(0.111, 0.114),
    new THREE.Vector2(0.115, 0.120), // corrugated swage rib 2
    new THREE.Vector2(0.112, 0.126),
    new THREE.Vector2(0.118, 0.158),
    new THREE.Vector2(0.122, 0.164), // corrugated swage rib 3
    new THREE.Vector2(0.119, 0.170),
    new THREE.Vector2(0.127, 0.228),
    new THREE.Vector2(0.132, 0.234), // rolled wire top rim
    new THREE.Vector2(0.128, 0.239),
    new THREE.Vector2(0.123, 0.233), // inner wall top
    new THREE.Vector2(0.089, 0.012), // inner wall bottom
    new THREE.Vector2(0.001, 0.012),
  ];
  pb.add(m.galvMetal, new THREE.LatheGeometry(pailProfile, 30));

  // --- Calm reflective water surface sitting below the rim ---
  pb.add(
    m.waterSurface,
    xform(new THREE.CircleGeometry(0.114, 24), 0, 0.176, 0, -Math.PI / 2, 0, 0),
  );

  // --- Riveted side lug ears & curved steel wire bail handle ---
  for (const s of [-1, 1]) {
    // Riveted mounting plate + projecting ear loop
    pb.add(
      m.darkIron,
      xform(new THREE.BoxGeometry(0.008, 0.032, 0.026), s * 0.128, 0.214, 0, 0, 0, -s * 0.14),
    );
    pb.add(
      m.darkIron,
      xform(new THREE.TorusGeometry(0.009, 0.0032, 6, 12), s * 0.133, 0.236, 0, 0, Math.PI / 2, 0),
    );
    // Twin rivet heads
    for (const rz of [-0.007, 0.007]) {
      pb.add(m.darkIron, xform(new THREE.SphereGeometry(0.0035, 6, 6), s * 0.132, 0.212, rz));
    }
  }

  // Curved steel wire bail tilted gracefully at ~58° so bucket stays generously scaled
  const bailTilt = THREE.MathUtils.degToRad(58);
  const bailRadius = 0.136;
  const bailPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 14; i++) {
    const theta = (i / 14) * Math.PI; // 0 (+X) -> PI (-X)
    const x = Math.cos(theta) * bailRadius;
    const arc = Math.sin(theta) * bailRadius;
    const y = 0.236 + arc * Math.cos(bailTilt);
    const z = arc * Math.sin(bailTilt);
    bailPts.push(new THREE.Vector3(x, y, z));
  }
  pb.add(m.darkIron, taperedTube(bailPts, 0.0036, 0.0036, 20, 7));

  // Smooth turned wooden grip centered on bail apex
  const gripY = 0.236 + bailRadius * Math.cos(bailTilt);
  const gripZ = bailRadius * Math.sin(bailTilt);
  pb.add(
    m.cedar,
    xform(new THREE.CylinderGeometry(0.010, 0.010, 0.076, 12), 0, gripY, gripZ, 0, 0, Math.PI / 2),
  );

  return pb.build('bucket');
}

// ---------------------------------------------------------------------------
// 4. SEED BAG (~0.45 m) — plump cinched CC0 burlap sack, ruffled collar, twine
// ---------------------------------------------------------------------------

export function buildRealSeedBag(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Plump cinched burlap sack with organic slumped belly & gathered top collar ---
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.001, 0.000),
    new THREE.Vector2(0.112, 0.000), // flat seated bottom
    new THREE.Vector2(0.138, 0.025),
    new THREE.Vector2(0.152, 0.075), // heavy plump lower belly
    new THREE.Vector2(0.155, 0.145),
    new THREE.Vector2(0.146, 0.215),
    new THREE.Vector2(0.122, 0.275),
    new THREE.Vector2(0.082, 0.320),
    new THREE.Vector2(0.048, 0.348), // tight twine cinch neck!
    new THREE.Vector2(0.056, 0.372),
    new THREE.Vector2(0.082, 0.415), // flaring gathered top collar
    new THREE.Vector2(0.094, 0.448),
    new THREE.Vector2(0.086, 0.450), // cuffed top edge
    new THREE.Vector2(0.052, 0.388), // inner neck throat
    new THREE.Vector2(0.001, 0.360),
  ];
  const sackGeo = new THREE.LatheGeometry(profile, 32);

  // Deform into pillowy oval sack silhouette + 7-pleat ruffled collar + subtle cloth folds
  const pos = sackGeo.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);
    const ang = Math.atan2(z, x);

    // Flatten front-to-back into authentic pillowy seed sack cross-section
    const ovalZ = THREE.MathUtils.lerp(0.70, 0.88, THREE.MathUtils.clamp((y - 0.24) / 0.15, 0, 1));
    z *= ovalZ;

    // Gentle deterministic vertical crease pleats around the gathered collar & upper shoulder
    const collarMask = THREE.MathUtils.smoothstep(y, 0.28, 0.44);
    const ruffle = 1 + collarMask * (Math.sin(ang * 7) * 0.12 + Math.cos(ang * 4 + 0.6) * 0.06);
    // Subtle gravity fabric ripple on lower belly
    const bellyMask = Math.sin(THREE.MathUtils.clamp(y / 0.34, 0, 1) * Math.PI);
    const slump = 1 + bellyMask * (Math.cos(ang * 2) * 0.05 + Math.sin(y * 28 + ang * 3) * 0.025);

    x *= ruffle * slump;
    z *= ruffle * slump;
    // Slight organic top-collar uneven wave
    const yWave = collarMask * Math.sin(ang * 5 + 0.4) * 0.008;
    pos.setXYZ(i, x, Math.max(0, y + yWave), z);
  }
  pos.needsUpdate = true;
  sackGeo.computeVertexNormals();
  pb.add(m.burlap, sackGeo);

  // --- Sisal twine multi-wrap tie & drooping knot tails ---
  for (const dy of [-0.005, 0.004]) {
    pb.add(
      m.twine,
      xform(new THREE.TorusGeometry(0.051, 0.0055, 8, 22), 0, 0.348 + dy, 0, Math.PI / 2, 0, 0, 1.04, 0.90, 1),
    );
  }
  pb.add(m.twine, xform(new THREE.SphereGeometry(0.011, 8, 6), 0.018, 0.348, 0.048));
  pb.add(
    m.twine,
    taperedTube(
      [
        new THREE.Vector3(0.018, 0.348, 0.048),
        new THREE.Vector3(0.042, 0.312, 0.072),
        new THREE.Vector3(0.055, 0.268, 0.088),
      ],
      0.0045, 0.0032, 8, 6,
    ),
  );
  pb.add(
    m.twine,
    taperedTube(
      [
        new THREE.Vector3(0.018, 0.348, 0.048),
        new THREE.Vector3(-0.008, 0.304, 0.078),
        new THREE.Vector3(-0.022, 0.262, 0.095),
      ],
      0.0045, 0.0032, 8, 6,
    ),
  );

  // --- Curved stitched cream seed-bag label patch + green botanical sprout mark ---
  const labelGeo = new THREE.CylinderGeometry(0.102, 0.114, 0.110, 14, 1, true, -0.46, 0.92);
  labelGeo.scale(1.36, 1, 0.94);
  labelGeo.translate(0, 0.180, 0.001);
  pb.add(m.labelCream, labelGeo);

  // Subtle green leaf-badge emblem printed/stitched at center of front label
  const emblem = xform(new THREE.CircleGeometry(0.022, 14), 0, 0.180, 0.1045, -0.10, 0, 0, 0.85, 1.15, 1);
  pb.add(m.paintedEnamel, emblem);

  return pb.build('seed-bag');
}

// ---------------------------------------------------------------------------
// 5. HOE (~1.50 m) — turned ash/cedar handle, forged swan-neck, beveled blade
// ---------------------------------------------------------------------------

export function buildRealHoe(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Smooth turned ash/cedar handle standing upright along +Y (y = 0.18..1.50) ---
  pb.add(
    m.cedar,
    xform(new THREE.CylinderGeometry(0.0145, 0.0160, 1.31, 14), 0, 0.840, 0),
  );
  // Smooth rounded pommel cap at top
  pb.add(
    m.cedar,
    xform(new THREE.SphereGeometry(0.0145, 12, 8), 0, 1.495, 0, 0, 0, 0, 1, 0.85, 1),
  );

  // --- Forged dark-steel tapered socket ferrule & curved swan-neck tang ---
  pb.add(
    m.darkIron,
    xform(new THREE.CylinderGeometry(0.0185, 0.0125, 0.110, 14), 0, 0.175, 0),
  );
  // Collar rivet ring at ferrule top
  pb.add(
    m.darkIron,
    xform(new THREE.TorusGeometry(0.0185, 0.0025, 6, 14), 0, 0.228, 0, Math.PI / 2, 0, 0),
  );

  // Graceful S-curved forged steel swan-neck sweeping forward (+Z) onto blade back
  pb.add(
    m.darkIron,
    taperedTube(
      [
        new THREE.Vector3(0, 0.125, 0.000),
        new THREE.Vector3(0, 0.095, 0.018),
        new THREE.Vector3(0, 0.072, 0.048),
        new THREE.Vector3(0, 0.048, 0.068),
      ],
      0.0110, 0.0075, 14, 8,
    ),
  );

  // --- Angled beveled flat steel garden hoe blade (cutting edge seated at y = 0) ---
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(-0.078, 0.000); // wide sharp bottom cutting edge
  bladeShape.lineTo(0.078, 0.000);
  bladeShape.lineTo(0.062, 0.092);  // tapered top shoulder
  bladeShape.lineTo(-0.062, 0.092);
  bladeShape.closePath();

  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.0045,
    bevelEnabled: true,
    bevelThickness: 0.0018,
    bevelSize: 0.0018,
    bevelSegments: 2,
  });
  // Center blade thickness & angle forward at ~22° gardening pitch
  bladeGeo.translate(0, 0, -0.00225);
  pb.add(m.darkIron, xform(bladeGeo, 0, 0.002, 0.090, -0.38, 0, 0));

  return pb.build('hoe');
}

// ---------------------------------------------------------------------------
// 6. PITCHFORK (~1.50 m) — cedar handle + D-grip, forged socket & 4 curved tines
// ---------------------------------------------------------------------------

export function buildRealPitchfork(): THREE.Group {
  const m = getPropMaterials();
  const pb = new PropBuilder();

  // --- Smooth ash/cedar handle shaft (y = 0.39..1.33) ---
  pb.add(
    m.cedar,
    xform(new THREE.CylinderGeometry(0.0155, 0.0165, 0.94, 14), 0, 0.86, 0),
  );

  // --- Sculpted ergonomic D-grip handle at top (y = 1.33..1.50) ---
  pb.add(
    m.darkIron,
    xform(new THREE.CylinderGeometry(0.019, 0.018, 0.042, 12), 0, 1.33, 0),
  );
  for (const s of [-1, 1]) {
    pb.add(
      m.cedar,
      taperedTube(
        [
          new THREE.Vector3(s * 0.008, 1.345, 0),
          new THREE.Vector3(s * 0.056, 1.395, 0),
          new THREE.Vector3(s * 0.064, 1.482, 0),
        ],
        0.0115, 0.0110, 10, 8,
      ),
    );
    // Steel grip strap rivets at D-bar ends
    pb.add(m.darkIron, xform(new THREE.SphereGeometry(0.0125, 8, 8), s * 0.064, 1.482, 0));
  }
  // Turned horizontal wooden D-grip crossbar
  pb.add(
    m.cedar,
    xform(new THREE.CylinderGeometry(0.0145, 0.0145, 0.128, 12), 0, 1.482, 0, 0, 0, Math.PI / 2),
  );

  // --- Forged steel socket collar & curved shoulder crossbar ---
  pb.add(
    m.darkIron,
    xform(new THREE.CylinderGeometry(0.0195, 0.0145, 0.120, 14), 0, 0.375, 0),
  );
  pb.add(
    m.darkIron,
    taperedTube(
      [
        new THREE.Vector3(-0.106, 0.305, 0.002),
        new THREE.Vector3(-0.055, 0.316, 0.000),
        new THREE.Vector3(0.000, 0.320, 0.000),
        new THREE.Vector3(0.055, 0.316, 0.000),
        new THREE.Vector3(0.106, 0.305, 0.002),
      ],
      0.0095, 0.0095, 16, 8,
    ),
  );

  // --- 4 Curved Tapering Forged Steel Tines sweeping down & forward (+Z) ---
  const tineXs = [-0.105, -0.035, 0.035, 0.105];
  for (const tx of tineXs) {
    const tine = taperedTube(
      [
        new THREE.Vector3(tx, 0.312, 0.001),
        new THREE.Vector3(tx, 0.225, 0.014),
        new THREE.Vector3(tx, 0.115, 0.044),
        new THREE.Vector3(tx, 0.004, 0.086),
      ],
      0.0068,
      0.0018,
      14,
      7,
    );
    pb.add(m.darkIron, tine);
  }

  return pb.build('pitchfork');
}
