/**
 * Shared architectural shell assembly primitives, meter-scale wrapper, and
 * view-aware 4-wall dynamic cutaway controller for World3D shells.
 *
 * Scale contract (`src/three/shell.test.ts`):
 *   `shell.ts` wraps every built shell inside `root` with `root.scale.setScalar(0.1)`.
 *   Every architectural maker builds in clean WORLD METERS inside a meter group
 *   with `scale.setScalar(10)` so `root.scale.x === 0.1` AND `Box3().setFromObject(root)`
 *   matches `widthM × heightM × depthM` exactly.
 *
 * Floor contract:
 *   NEVER emit solid floor slabs at `y > 0.01 m` that cover the center `(0, 0)`:
 *   `ground.ts` (`0.0365 m`), editor highlights (`0.03–0.05 m`), and Level 1
 *   racks (`0.20 m`) own the floor plane.
 */
import * as THREE from 'three';
import type { ShellSpec } from '@/creative/environments/shells/spec';

export type { ShellSpec };

export interface ShellCutaway {
  halfW: number;
  halfD: number;
  heightM: number;
  /** -Z wall group */
  wallNorth: THREE.Object3D;
  /** +Z front wall group */
  wallSouth: THREE.Object3D;
  /** +X wall group */
  wallEast: THREE.Object3D;
  /** -X wall group */
  wallWest: THREE.Object3D;
  /** Roof / ceiling panel group */
  roof: THREE.Object3D;
  frontWall?: 'north' | 'south' | 'east' | 'west';
}

export interface ShellAssembly {
  /** Meter-scaled shell root (`scale = 10`, cancels `shell.ts` `0.1`). */
  root: THREE.Group;
  /** Always-visible structural skeleton (poles, trusses, hanging gear, spill rim). */
  frame: THREE.Group;
  wallNorth: THREE.Group;
  wallSouth: THREE.Group;
  wallEast: THREE.Group;
  wallWest: THREE.Group;
  roof: THREE.Group;
  widthM: number;
  depthM: number;
  halfW: number;
  halfD: number;
  heightM: number;
  /** 0..1 proportional scale factor for tiny test footprints (< 2 m). */
  scale: number;
}

/**
 * Resolve interior shell height in meters:
 * - When `spec.heightM` is finite and positive, honor it (clamped >= `minH`).
 * - Otherwise return `defaultH`, gracefully scaled down for tiny test specs (< 1.5 m).
 */
export function resolveShellHeight(spec: ShellSpec, defaultH: number, minH: number): number {
  const h = spec.heightM;
  if (typeof h === 'number' && Number.isFinite(h) && h > 0) {
    return Math.max(minH, h);
  }
  const minDim = Math.min(spec.widthM, spec.depthM);
  const tinyScale = Math.min(1, minDim / 1.5);
  return Math.max(minH, defaultH * (0.55 + 0.45 * tinyScale));
}

/** Create the standardized 6-group architectural assembly with cutaway metadata. */
export function createShellAssembly(
  name: string,
  spec: ShellSpec,
  heightM: number,
  frontWall: ShellCutaway['frontWall'] = 'south',
): ShellAssembly {
  const widthM = Math.max(0.5, spec.widthM);
  const depthM = Math.max(0.5, spec.depthM);
  const halfW = widthM / 2;
  const halfD = depthM / 2;
  const scale = Math.min(1, Math.min(widthM, depthM) / 2);

  const root = new THREE.Group();
  root.name = name;
  // Counteracts shell.ts's `root.scale.setScalar(0.1)` so geometry is authored 1:1 in meters.
  root.scale.setScalar(10);

  const frame = new THREE.Group();
  frame.name = 'frame';
  const wallNorth = new THREE.Group();
  wallNorth.name = 'wallNorth';
  const wallSouth = new THREE.Group();
  wallSouth.name = 'wallSouth';
  const wallEast = new THREE.Group();
  wallEast.name = 'wallEast';
  const wallWest = new THREE.Group();
  wallWest.name = 'wallWest';
  const roof = new THREE.Group();
  roof.name = 'roof';

  root.add(frame, wallNorth, wallSouth, wallEast, wallWest, roof);

  const cutaway: ShellCutaway = {
    halfW,
    halfD,
    heightM,
    wallNorth,
    wallSouth,
    wallEast,
    wallWest,
    roof,
    frontWall,
  };
  root.userData.cutaway = cutaway;

  return {
    root,
    frame,
    wallNorth,
    wallSouth,
    wallEast,
    wallWest,
    roof,
    widthM,
    depthM,
    halfW,
    halfD,
    heightM,
    scale,
  };
}

/**
 * View-aware 4-wall dynamic cutaway (zero allocations, called per frame in World3D).
 *
 * - Camera INSIDE the shell: all 4 walls + roof stay visible (sealed 360° room, zero void).
 * - Camera OUTSIDE the shell: roof hides and whichever near walls face the camera
 *   hide cleanly (`cam.x > halfW * 0.35` → hide East, etc.), leaving the 2 far walls
 *   and the entire structural frame visible from every 360° orbit angle.
 */
export function updateShellCutaway(
  shellOrRoot: { root: THREE.Object3D } | THREE.Object3D | null | undefined,
  cameraWorldPos: THREE.Vector3,
  options?: { forceRoofOpen?: boolean },
): void {
  if (!shellOrRoot) return;
  const root = 'root' in shellOrRoot ? shellOrRoot.root : shellOrRoot;
  const cut = (root.userData.cutaway ?? root.children[0]?.userData?.cutaway) as ShellCutaway | undefined;
  if (!cut) return;

  const cx = cameraWorldPos.x;
  const cy = cameraWorldPos.y;
  const cz = cameraWorldPos.z;

  const inside =
    Math.abs(cx) < cut.halfW - 0.05 &&
    Math.abs(cz) < cut.halfD - 0.05 &&
    cy >= -0.05 &&
    cy < cut.heightM - 0.05;

  if (inside) {
    cut.wallNorth.visible = true;
    cut.wallSouth.visible = true;
    cut.wallEast.visible = true;
    cut.wallWest.visible = true;
    cut.roof.visible = !options?.forceRoofOpen;
    return;
  }

  cut.roof.visible = false;
  cut.wallEast.visible = !(cx > cut.halfW * 0.35);
  cut.wallWest.visible = !(cx < -cut.halfW * 0.35);
  cut.wallSouth.visible = !(cz > cut.halfD * 0.35);
  cut.wallNorth.visible = !(cz < -cut.halfD * 0.35);
}

// ---------------------------------------------------------------------------
// World-meter UV scaling + geometry helpers
// ---------------------------------------------------------------------------

/** Scale a BoxGeometry's 6 faces' UVs directly to world meters so shared textures never stretch. */
export function scaleBoxUVs(
  geo: THREE.BoxGeometry,
  sx: number,
  sy: number,
  sz: number,
  tilesPerMeter = 1,
): THREE.BoxGeometry {
  const uv = geo.getAttribute('uv');
  if (!uv || uv.count < 24) return geo;
  // BoxGeometry face order: +X (z,y), -X (z,y), +Y (x,z), -Y (x,z), +Z (x,y), -Z (x,y)
  const faceScales: ReadonlyArray<readonly [number, number]> = [
    [sz * tilesPerMeter, sy * tilesPerMeter],
    [sz * tilesPerMeter, sy * tilesPerMeter],
    [sx * tilesPerMeter, sz * tilesPerMeter],
    [sx * tilesPerMeter, sz * tilesPerMeter],
    [sx * tilesPerMeter, sy * tilesPerMeter],
    [sx * tilesPerMeter, sy * tilesPerMeter],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceScales[face]!;
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/** Scale a PlaneGeometry's UVs directly to world meters. */
export function scalePlaneUVs(
  geo: THREE.PlaneGeometry,
  w: number,
  h: number,
  tilesPerMeter = 1,
): THREE.PlaneGeometry {
  const uv = geo.getAttribute('uv');
  if (!uv) return geo;
  const su = w * tilesPerMeter;
  const sv = h * tilesPerMeter;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  }
  uv.needsUpdate = true;
  return geo;
}

export interface MeshOpts {
  tilesPerMeter?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  rotX?: number;
  rotY?: number;
  rotZ?: number;
  name?: string;
}

/** Add a box centered at (x, y, z) in world meters. */
export function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  opts: MeshOpts = {},
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (opts.tilesPerMeter !== undefined) {
    scaleBoxUVs(geo, w, h, d, opts.tilesPerMeter);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = opts.castShadow ?? !mat.transparent;
  mesh.receiveShadow = opts.receiveShadow ?? !mat.transparent;
  if (opts.name) mesh.name = opts.name;
  parent.add(mesh);
  return mesh;
}

/** Add a single-sided plane centered at (x, y, z) rotated by (rotX, rotY, rotZ). */
export function addPlane(
  parent: THREE.Object3D,
  w: number,
  h: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  opts: MeshOpts = {},
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, h);
  if (opts.tilesPerMeter !== undefined) {
    scalePlaneUVs(geo, w, h, opts.tilesPerMeter);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = opts.castShadow ?? false;
  mesh.receiveShadow = opts.receiveShadow ?? !mat.transparent;
  if (opts.name) mesh.name = opts.name;
  parent.add(mesh);
  return mesh;
}

/** Add a cylinder centered at (x, y, z). */
export function addCylinder(
  parent: THREE.Object3D,
  rTop: number,
  rBot: number,
  len: number,
  segs: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  opts: MeshOpts & { openEnded?: boolean } = {},
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rTop, rBot, len, segs, 1, opts.openEnded ?? false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  mesh.castShadow = opts.castShadow ?? !mat.transparent;
  mesh.receiveShadow = opts.receiveShadow ?? !mat.transparent;
  if (opts.name) mesh.name = opts.name;
  parent.add(mesh);
  return mesh;
}

/** Add a smooth curved TubeGeometry along 3D waypoints. */
export function addTube(
  parent: THREE.Object3D,
  points: THREE.Vector3[],
  radius: number,
  tubularSegments: number,
  radialSegments: number,
  mat: THREE.Material,
  opts: { castShadow?: boolean; receiveShadow?: boolean; name?: string } = {},
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, radius, radialSegments, false);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = opts.castShadow ?? !mat.transparent;
  mesh.receiveShadow = opts.receiveShadow ?? !mat.transparent;
  if (opts.name) mesh.name = opts.name;
  parent.add(mesh);
  return mesh;
}

/**
 * Add a double-layer architectural wall panel (distinct outer & inner PBR faces
 * separated cleanly by `thickness` so there is zero z-fighting and flush outer
 * perimeter alignment).
 *
 * `normalDir`:
 * - `'north'` (-Z): outer at z = -halfD, inner at z = -halfD + thickness
 * - `'south'` (+Z): outer at z = +halfD, inner at z = +halfD - thickness
 * - `'east'`  (+X): outer at x = +halfW, inner at x = +halfW - thickness
 * - `'west'`  (-X): outer at x = -halfW, inner at x = -halfW + thickness
 */
export function addDoubleFaceWallPanel(
  parent: THREE.Object3D,
  side: 'north' | 'south' | 'east' | 'west',
  spanCenter: number,
  spanLen: number,
  yBottom: number,
  yTop: number,
  outerCoord: number,
  thickness: number,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  outerTilesPerM = 1,
  innerTilesPerM = 1,
): void {
  const h = yTop - yBottom;
  if (spanLen <= 0.005 || h <= 0.005) return;
  const yCenter = (yBottom + yTop) / 2;

  if (side === 'north') {
    // Outer faces -Z (rotY = PI), Inner faces +Z (rotY = 0)
    addPlane(parent, spanLen, h, spanCenter, yCenter, outerCoord, outerMat, { rotY: Math.PI, tilesPerMeter: outerTilesPerM });
    addPlane(parent, spanLen, h, spanCenter, yCenter, outerCoord + thickness, innerMat, { rotY: 0, tilesPerMeter: innerTilesPerM });
  } else if (side === 'south') {
    // Outer faces +Z (rotY = 0), Inner faces -Z (rotY = PI)
    addPlane(parent, spanLen, h, spanCenter, yCenter, outerCoord, outerMat, { rotY: 0, tilesPerMeter: outerTilesPerM });
    addPlane(parent, spanLen, h, spanCenter, yCenter, outerCoord - thickness, innerMat, { rotY: Math.PI, tilesPerMeter: innerTilesPerM });
  } else if (side === 'east') {
    // Outer faces +X (rotY = PI/2), Inner faces -X (rotY = -PI/2)
    addPlane(parent, spanLen, h, outerCoord, yCenter, spanCenter, outerMat, { rotY: Math.PI / 2, tilesPerMeter: outerTilesPerM });
    addPlane(parent, spanLen, h, outerCoord - thickness, yCenter, spanCenter, innerMat, { rotY: -Math.PI / 2, tilesPerMeter: innerTilesPerM });
  } else {
    // West: Outer faces -X (rotY = -PI/2), Inner faces +X (rotY = PI/2)
    addPlane(parent, spanLen, h, outerCoord, yCenter, spanCenter, outerMat, { rotY: -Math.PI / 2, tilesPerMeter: outerTilesPerM });
    addPlane(parent, spanLen, h, outerCoord + thickness, yCenter, spanCenter, innerMat, { rotY: Math.PI / 2, tilesPerMeter: innerTilesPerM });
  }
}

/** Add a straight strut/cable between two 3D points `a` and `b`. */
export function addStrut(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  mat: THREE.Material,
  radialSegs = 6,
): THREE.Mesh | null {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 1e-4) return null;
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegs);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}
