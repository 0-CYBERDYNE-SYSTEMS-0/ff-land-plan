/**
 * Real-world landscape feature overlay & animated storm-water capture mesh
 * for FarmFriend Land Studio (`src/three/landscapeFeatures.ts`).
 *
 * - `buildLandscapeFeaturesLayer`:
 *   - Instanced photoreal conifer + broadleaf tree groves (<= 2 draw calls!)
 *     seated cleanly on `outdoorGradeY(plan.cellM) + terrainField.offsetAt(x, z)`.
 *   - Draped terrain-following ribbons for detected roads & waterways.
 *   - Clean stake+beacon waypoint markers for forest edges, road access,
 *     high/low points, waterways, buildings, and advisor pins.
 * - `buildStormWaterOverlay`:
 *   - Translucent shimmering animated water mesh over cells where
 *     `storm.pondedWaterM > 0.02 m`, seated at terrain elevation + ponded depth
 *     so carved swales and catchment ponds visibly fill with water.
 *
 * 100% deterministic (zero Math.random()), zero `userData.photoreal` passed to
 * `upgradeVoxelMaterial`, and 100% Node/Vitest-safe.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PlanState } from '@/types';
import type {
  DetectedPolylineFeature,
  DetectedTreeCluster,
  DetectedWaypoint,
  LandscapeFeatureSet,
  StormSimResult,
} from '@/lib/geo/landTypes';
import { createPbrMaterial, outdoorGradeY } from '@/three/pbrAssets';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';

export interface ClearedZone {
  xM: number;
  zM: number;
  radiusM: number;
}

export interface LandscapeWaypointInput {
  id: string;
  label: string;
  kind: DetectedWaypoint['kind'] | 'advisor';
  xM: number;
  zM: number;
  detail?: string;
}

export interface LandscapeFeaturesOptions {
  features: LandscapeFeatureSet;
  terrainField?: TerrainElevationField;
  plan: PlanState;
  showTrees?: boolean;
  showRoads?: boolean;
  showWaypoints?: boolean;
  clearedZones?: readonly ClearedZone[];
  plantedTrees?: readonly DetectedTreeCluster[];
  advisorPins?: readonly LandscapeWaypointInput[];
}

export interface LandscapeFeaturesLayer {
  root: THREE.Group;
  treeCount: number;
  coniferCount: number;
  broadleafCount: number;
  roadCount: number;
  waterwayCount: number;
  waypointCount: number;
  dispose: () => void;
}

export interface StormWaterOverlayOptions {
  storm: StormSimResult;
  terrainField?: TerrainElevationField;
  plan: PlanState;
}

export interface StormWaterOverlay {
  root: THREE.Group;
  mesh: THREE.Mesh | null;
  cellCount: number;
  maxDepthM: number;
  update: (timeS: number) => void;
  dispose: () => void;
}

// ---------------------------------------------------------------------------
// Deterministic PRNG & geometry helpers (zero Math.random)
// ---------------------------------------------------------------------------

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setVertColor(geo: THREE.BufferGeometry, color: THREE.Color): void {
  const count = geo.getAttribute('position').count;
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3 + 0] = color.r;
    arr[i * 3 + 1] = color.g;
    arr[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3));
}

function mergeColoredParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized: THREE.BufferGeometry[] = [];
  for (const raw of parts) {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const count = g.getAttribute('position').count;
    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (!g.getAttribute('color')) {
      const white = new Float32Array(count * 3).fill(1);
      g.setAttribute('color', new THREE.Float32BufferAttribute(white, 3));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    normalized.push(g);
    raw.dispose();
  }
  const merged = normalized.length === 1 ? normalized[0]! : mergeGeometries(normalized, false);
  if (merged && normalized.length > 1) {
    for (const g of normalized) g.dispose();
  }
  if (!merged) return new THREE.BufferGeometry();
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Single-draw-call normalized conifer prototype (height = 1.0 m, radius ~0.32 m,
 * anchored at y = 0). Bark + 4 tiered pine whorls encoded via vertex colors so
 * all conifers render in ONE InstancedMesh draw call.
 */
function buildConiferPrototype(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Muted pastoral conifer & bark tones harmonized with atmosphere.ts valley groves
  const barkCol = new THREE.Color('#574132');
  const darkNeedles = new THREE.Color('#2c4232');
  const midNeedles = new THREE.Color('#3b5540');
  const tipNeedles = new THREE.Color('#526d4d');

  const trunk = new THREE.CylinderGeometry(0.025, 0.055, 0.28, 6, 1);
  trunk.translate(0, 0.14, 0);
  setVertColor(trunk, barkCol);
  parts.push(trunk);

  const tiers: ReadonlyArray<{ y: number; r: number; h: number; c: THREE.Color }> = [
    { y: 0.34, r: 0.34, h: 0.36, c: darkNeedles },
    { y: 0.54, r: 0.28, h: 0.32, c: midNeedles },
    { y: 0.72, r: 0.21, h: 0.28, c: midNeedles },
    { y: 0.88, r: 0.13, h: 0.24, c: tipNeedles },
  ];
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i]!;
    const cone = new THREE.ConeGeometry(t.r, t.h, 7, 1);
    cone.rotateY(i * 0.45);
    cone.translate(0, t.y, 0);
    // Subtle vertical crown gradient
    const pos = cone.getAttribute('position');
    const colArr = new Float32Array(pos.count * 3);
    const tmp = new THREE.Color();
    for (let v = 0; v < pos.count; v++) {
      const h01 = Math.max(0, Math.min(1, (pos.getY(v) - (t.y - t.h * 0.5)) / t.h));
      tmp.copy(t.c).multiplyScalar(0.82 + h01 * 0.34);
      colArr[v * 3 + 0] = tmp.r;
      colArr[v * 3 + 1] = tmp.g;
      colArr[v * 3 + 2] = tmp.b;
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    parts.push(cone);
  }
  return mergeColoredParts(parts);
}

/**
 * Single-draw-call normalized broadleaf prototype (height = 1.0 m, radius ~0.36 m,
 * anchored at y = 0). Tapered bark trunk + 5 organic deciduous crown lobes
 * encoded via vertex colors so all broadleaf trees render in ONE InstancedMesh.
 */
function buildBroadleafPrototype(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  // Muted deciduous olive/sage palette harmonized with atmosphere.ts valley groves
  const barkCol = new THREE.Color('#5c4636');
  const innerLeaf = new THREE.Color('#3f5637');
  const outerLeaf = new THREE.Color('#7a9659');

  const trunk = new THREE.CylinderGeometry(0.032, 0.068, 0.48, 6, 1);
  trunk.translate(0, 0.24, 0);
  setVertColor(trunk, barkCol);
  parts.push(trunk);

  const lobes: ReadonlyArray<[number, number, number, number]> = [
    [0.0, 0.72, 0.0, 0.28],
    [0.18, 0.62, 0.09, 0.22],
    [-0.17, 0.64, 0.11, 0.22],
    [0.06, 0.60, -0.19, 0.21],
    [-0.12, 0.60, -0.15, 0.20],
  ];
  const tmp = new THREE.Color();
  for (const [lx, ly, lz, lr] of lobes) {
    const lobe = new THREE.IcosahedronGeometry(lr, 1);
    lobe.scale(1.05, 0.82, 1.05);
    lobe.translate(lx, ly, lz);
    const pos = lobe.getAttribute('position');
    const colArr = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const h01 = Math.max(0, Math.min(1, (pos.getY(v) - 0.38) / 0.62));
      tmp.copy(innerLeaf).lerp(outerLeaf, h01);
      colArr[v * 3 + 0] = tmp.r;
      colArr[v * 3 + 1] = tmp.g;
      colArr[v * 3 + 2] = tmp.b;
    }
    lobe.setAttribute('color', new THREE.Float32BufferAttribute(colArr, 3));
    lobe.computeVertexNormals();
    parts.push(lobe);
  }
  return mergeColoredParts(parts);
}

function isInsideClearedZone(x: number, z: number, clearedZones: readonly ClearedZone[]): boolean {
  for (let i = 0; i < clearedZones.length; i++) {
    const z0 = clearedZones[i]!;
    const dx = x - z0.xM;
    const dz = z - z0.zM;
    if (dx * dx + dz * dz <= z0.radiusM * z0.radiusM) return true;
  }
  return false;
}

/**
 * Resample a polyline in XZ to <= maxStepM spacing and build a terrain-draped
 * upward-facing triangle strip ribbon mesh geometry.
 */
function buildDrapedRibbonGeometry(
  polylines: readonly DetectedPolylineFeature[],
  baseGradeY: number,
  liftM: number,
  terrainField: TerrainElevationField,
  defaultWidthM: number,
): THREE.BufferGeometry | null {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (const line of polylines) {
    if (line.points.length < 2) continue;
    const halfW = Math.max(0.25, (line.widthM || defaultWidthM) * 0.5);
    const sampled: Array<[number, number]> = [];
    let totalLen = 0;

    for (let i = 0; i < line.points.length - 1; i++) {
      const [x0, z0] = line.points[i]!;
      const [x1, z1] = line.points[i + 1]!;
      const segLen = Math.hypot(x1 - x0, z1 - z0);
      if (segLen < 1e-4) continue;
      const steps = Math.max(1, Math.min(80, Math.ceil(segLen / 1.2)));
      for (let s = i === 0 ? 0 : 1; s <= steps; s++) {
        const t = s / steps;
        sampled.push([x0 + (x1 - x0) * t, z0 + (z1 - z0) * t]);
      }
      totalLen += segLen;
    }

    if (sampled.length < 2 || totalLen < 1e-4) continue;
    const baseVertex = positions.length / 3;
    let dist = 0;

    for (let i = 0; i < sampled.length; i++) {
      const [px, pz] = sampled[i]!;
      if (i > 0) {
        dist += Math.hypot(px - sampled[i - 1]![0], pz - sampled[i - 1]![1]);
      }
      const prev = sampled[Math.max(0, i - 1)]!;
      const next = sampled[Math.min(sampled.length - 1, i + 1)]!;
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const tLen = Math.hypot(tx, tz) || 1;
      // Right-hand perpendicular in XZ plane
      const nx = -tz / tLen;
      const nz = tx / tLen;

      const lx = px - nx * halfW;
      const lz = pz - nz * halfW;
      const rx = px + nx * halfW;
      const rz = pz + nz * halfW;
      const ly = baseGradeY + (terrainField.isSloped ? terrainField.offsetAt(lx, lz) : 0) + liftM;
      const ry = baseGradeY + (terrainField.isSloped ? terrainField.offsetAt(rx, rz) : 0) + liftM;

      positions.push(lx, ly, lz, rx, ry, rz);
      uvs.push(0, dist / 2, 1, dist / 2);

      if (i < sampled.length - 1) {
        const a = baseVertex + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        // Upward (+Y) CCW winding
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  if (indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

const WAYPOINT_COLORS: Record<LandscapeWaypointInput['kind'], number> = {
  'forest-edge': 0x16a34a,
  'road-access': 0xf59e0b,
  waterway: 0x0ea5e9,
  'high-point': 0xeab308,
  'low-spot': 0x3b82f6,
  building: 0xea580c,
  advisor: 0x14b8a6,
};

// ---------------------------------------------------------------------------
// Public API: buildLandscapeFeaturesLayer
// ---------------------------------------------------------------------------

export function buildLandscapeFeaturesLayer(
  options: LandscapeFeaturesOptions,
  scene: THREE.Scene,
): LandscapeFeaturesLayer {
  const {
    features,
    plan,
    showTrees = true,
    showRoads = true,
    showWaypoints = true,
    clearedZones = [],
    plantedTrees = [],
    advisorPins = [],
  } = options;
  const terrainField = options.terrainField ?? FLAT_TERRAIN_FIELD;
  const baseGradeY = outdoorGradeY(plan.cellM);

  const root = new THREE.Group();
  root.name = 'LandscapeFeaturesLayer';

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const ownedInstanced: THREE.InstancedMesh[] = [];

  let coniferCount = 0;
  let broadleafCount = 0;
  let roadCount = 0;
  let waterwayCount = 0;
  let waypointCount = 0;

  // 1. Instanced photoreal conifer + broadleaf trees (<= 2 draw calls!)
  if (showTrees) {
    interface TreeInstance {
      x: number;
      y: number;
      z: number;
      scaleXZ: number;
      scaleY: number;
      rotY: number;
      tiltX: number;
      tiltZ: number;
      tint: THREE.Color;
    }
    const conifers: TreeInstance[] = [];
    const broadleafs: TreeInstance[] = [];
    const MAX_TREES = 900;

    const allClusters = [...features.treeClusters, ...plantedTrees];
    for (const cluster of allClusters) {
      if (conifers.length + broadleafs.length >= MAX_TREES) break;
      const rand = mulberry32(hashString(cluster.id) ^ 0x9e3779b9);
      const areaM2 = Math.PI * cluster.radiusM * cluster.radiusM;
      const count = cluster.source === 'earthwork-planted'
        ? Math.max(1, Math.min(8, Math.round(1 + areaM2 * 0.08)))
        : Math.max(1, Math.min(28, Math.round(1 + areaM2 * 0.055 * Math.max(0.25, cluster.canopyDensity))));

      for (let i = 0; i < count; i++) {
        if (conifers.length + broadleafs.length >= MAX_TREES) break;
        const r = i === 0 ? 0 : Math.sqrt(rand()) * cluster.radiusM * 0.85;
        const a = rand() * Math.PI * 2;
        const tx = cluster.xM + Math.cos(a) * r;
        const tz = cluster.zM + Math.sin(a) * r;
        if (clearedZones.length > 0 && isInsideClearedZone(tx, tz, clearedZones)) continue;

        const baseH = Math.max(2.2, cluster.heightM || 6.5);
        const hScale = baseH * (0.76 + rand() * 0.44);
        const wScale = hScale * (0.82 + rand() * 0.36);
        const y = baseGradeY + (terrainField.isSloped ? terrainField.offsetAt(tx, tz) : 0) - 0.08;
        const isConifer = cluster.kind === 'conifer' || (cluster.kind === 'mixed' && rand() < 0.52);
        // Subtle organic hue/value variation breaks uniform plastic green reads
        const tint = new THREE.Color('#ffffff');
        tint.setHSL(
          0.24 + (rand() - 0.5) * 0.05,
          0.08 + rand() * 0.12,
          0.78 + rand() * 0.22,
        );
        const leanMag = rand() * 0.04;
        const leanAng = rand() * Math.PI * 2;

        const inst: TreeInstance = {
          x: tx,
          y,
          z: tz,
          scaleXZ: wScale,
          scaleY: hScale,
          rotY: rand() * Math.PI * 2,
          tiltX: Math.cos(leanAng) * leanMag,
          tiltZ: Math.sin(leanAng) * leanMag,
          tint,
        };
        if (isConifer) conifers.push(inst);
        else broadleafs.push(inst);
      }
    }

    const dummy = new THREE.Object3D();
    const emitTreeBatch = (
      name: string,
      list: TreeInstance[],
      buildGeo: () => THREE.BufferGeometry,
    ) => {
      if (list.length === 0) return;
      const geo = buildGeo();
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.91,
        metalness: 0.0,
        envMapIntensity: 0.24,
      });
      mat.userData.photoreal = true;
      ownedGeos.push(geo);
      ownedMats.push(mat);

      const im = new THREE.InstancedMesh(geo, mat, list.length);
      im.name = name;
      im.castShadow = list.length <= 350;
      im.receiveShadow = true;
      im.frustumCulled = false;
      for (let i = 0; i < list.length; i++) {
        const t = list[i]!;
        dummy.position.set(t.x, t.y, t.z);
        dummy.rotation.set(t.tiltX, t.rotY, t.tiltZ);
        dummy.scale.set(t.scaleXZ, t.scaleY, t.scaleXZ);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        im.setColorAt(i, t.tint);
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      ownedInstanced.push(im);
      root.add(im);
    };

    emitTreeBatch('LandscapeConifers', conifers, buildConiferPrototype);
    emitTreeBatch('LandscapeBroadleafs', broadleafs, buildBroadleafPrototype);
    coniferCount = conifers.length;
    broadleafCount = broadleafs.length;
  }

  // 2. Draped road & waterway ribbons following terrainField
  if (showRoads) {
    if (features.roads.length > 0) {
      const roadGeo = buildDrapedRibbonGeometry(features.roads, baseGradeY, 0.032, terrainField, 3.0);
      if (roadGeo) {
        const roadMat = createPbrMaterial('gravel', {
          color: 0x7b7871,
          roughness: 0.90,
          envMapIntensity: 0.25,
        });
        roadMat.polygonOffset = true;
        roadMat.polygonOffsetFactor = -1;
        roadMat.polygonOffsetUnits = -1;
        roadMat.userData.photoreal = true;
        ownedGeos.push(roadGeo);
        ownedMats.push(roadMat);
        const roadMesh = new THREE.Mesh(roadGeo, roadMat);
        roadMesh.name = 'LandscapeRoads';
        roadMesh.receiveShadow = true;
        root.add(roadMesh);
        roadCount = features.roads.length;
      }
    }

    if (features.waterways.length > 0) {
      const waterGeo = buildDrapedRibbonGeometry(features.waterways, baseGradeY, 0.026, terrainField, 1.8);
      if (waterGeo) {
        const waterMat = new THREE.MeshStandardMaterial({
          color: 0x2f88c2,
          roughness: 0.18,
          metalness: 0.08,
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        waterMat.userData.photoreal = true;
        ownedGeos.push(waterGeo);
        ownedMats.push(waterMat);
        const waterMesh = new THREE.Mesh(waterGeo, waterMat);
        waterMesh.name = 'LandscapeWaterways';
        waterMesh.receiveShadow = true;
        root.add(waterMesh);
        waterwayCount = features.waterways.length;
      }
    }
  }

  // 3. Clean waypoint markers (stakes + colored beacon heads)
  if (showWaypoints) {
    const pins: LandscapeWaypointInput[] = [...features.waypoints, ...advisorPins];
    if (pins.length > 0) {
      const stakeGeo = new THREE.CylinderGeometry(0.04, 0.055, 1.6, 6);
      stakeGeo.translate(0, 0.8, 0);
      const stakeMat = new THREE.MeshStandardMaterial({
        color: 0xf4f4f5,
        roughness: 0.45,
        metalness: 0.2,
      });
      stakeMat.userData.photoreal = true;

      const headGeo = new THREE.OctahedronGeometry(0.32, 0);
      headGeo.translate(0, 1.85, 0);
      const headMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.28,
        metalness: 0.12,
      });
      headMat.userData.photoreal = true;

      ownedGeos.push(stakeGeo, headGeo);
      ownedMats.push(stakeMat, headMat);

      const stakes = new THREE.InstancedMesh(stakeGeo, stakeMat, pins.length);
      stakes.name = 'LandscapeWaypointStakes';
      stakes.frustumCulled = false;

      const heads = new THREE.InstancedMesh(headGeo, headMat, pins.length);
      heads.name = 'LandscapeWaypointHeads';
      heads.frustumCulled = false;

      const dummy = new THREE.Object3D();
      const tint = new THREE.Color();
      for (let i = 0; i < pins.length; i++) {
        const pin = pins[i]!;
        const y = baseGradeY + (terrainField.isSloped ? terrainField.offsetAt(pin.xM, pin.zM) : 0);
        dummy.position.set(pin.xM, y, pin.zM);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        stakes.setMatrixAt(i, dummy.matrix);
        heads.setMatrixAt(i, dummy.matrix);
        tint.setHex(WAYPOINT_COLORS[pin.kind] ?? 0x14b8a6);
        heads.setColorAt(i, tint);
      }
      stakes.instanceMatrix.needsUpdate = true;
      heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
      ownedInstanced.push(stakes, heads);
      root.add(stakes, heads);
      waypointCount = pins.length;
    }
  }

  scene.add(root);

  return {
    root,
    treeCount: coniferCount + broadleafCount,
    coniferCount,
    broadleafCount,
    roadCount,
    waterwayCount,
    waypointCount,
    dispose() {
      for (const im of ownedInstanced) im.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      ownedInstanced.length = 0;
      ownedGeos.length = 0;
      ownedMats.length = 0;
      root.removeFromParent();
      root.clear();
    },
  };
}

// ---------------------------------------------------------------------------
// Public API: buildStormWaterOverlay
// ---------------------------------------------------------------------------

const STORM_WATER_DEPTH_MIN_M = 0.02;

export function buildStormWaterOverlay(
  options: StormWaterOverlayOptions,
  scene: THREE.Scene,
): StormWaterOverlay {
  const { storm, plan } = options;
  const terrainField = options.terrainField ?? FLAT_TERRAIN_FIELD;
  const baseGradeY = outdoorGradeY(plan.cellM);
  const w = storm.width;
  const h = storm.height;

  const root = new THREE.Group();
  root.name = 'StormWaterOverlay';

  const cellW = w > 0 ? plan.widthM / w : plan.widthM;
  const cellH = h > 0 ? plan.heightM / h : plan.heightM;
  const halfW = plan.widthM * 0.5;
  const halfH = plan.heightM * 0.5;
  const padX = cellW * 0.06;
  const padZ = cellH * 0.06;

  const positions: number[] = [];
  const uvs: number[] = [];
  const depths: number[] = [];
  const indices: number[] = [];
  let cellCount = 0;
  let maxDepthM = 0;

  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const idx = r * w + c;
      const depth = storm.pondedWaterM[idx] ?? 0;
      if (!Number.isFinite(depth) || depth <= STORM_WATER_DEPTH_MIN_M) continue;

      const cx = (c + 0.5) * cellW - halfW;
      const cz = (r + 0.5) * cellH - halfH;
      const terrainY = baseGradeY + (terrainField.isSloped ? terrainField.offsetAt(cx, cz) : 0);
      const wy = terrainY + depth;

      const x0 = cx - cellW * 0.5 - padX;
      const x1 = cx + cellW * 0.5 + padX;
      const z0 = cz - cellH * 0.5 - padZ;
      const z1 = cz + cellH * 0.5 + padZ;

      const vBase = positions.length / 3;
      positions.push(
        x0, wy, z0,
        x1, wy, z0,
        x0, wy, z1,
        x1, wy, z1,
      );
      uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
      const dNorm = Math.min(1, depth / 0.5);
      depths.push(dNorm, dNorm, dNorm, dNorm);
      // Upward (+Y) CCW winding
      indices.push(vBase, vBase + 2, vBase + 1, vBase + 1, vBase + 2, vBase + 3);
      cellCount += 1;
      if (depth > maxDepthM) maxDepthM = depth;
    }
  }

  let mesh: THREE.Mesh | null = null;
  let geo: THREE.BufferGeometry | null = null;
  let mat: THREE.ShaderMaterial | null = null;

  if (cellCount > 0) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(depths, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aDepth;
        uniform float uTime;
        varying float vDepth;
        varying vec3 vWorldPos;
        void main() {
          vDepth = aDepth;
          vec3 p = position;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          p.y += sin(wp.x * 2.4 + uTime * 2.1) * cos(wp.z * 2.2 - uTime * 1.7) * 0.008;
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying float vDepth;
        varying vec3 vWorldPos;
        void main() {
          float ripple = sin(vWorldPos.x * 5.2 + uTime * 2.6) * cos(vWorldPos.z * 4.8 - uTime * 2.0);
          float shimmer = pow(max(0.0, ripple * 0.5 + 0.5), 5.0) * 0.24;
          vec3 shallow = vec3(0.24, 0.72, 0.90);
          vec3 deep = vec3(0.06, 0.29, 0.68);
          vec3 col = mix(shallow, deep, vDepth) + vec3(0.75, 0.90, 1.0) * shimmer;
          float alpha = mix(0.46, 0.80, vDepth);
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `,
    });

    mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'StormWaterSurface';
    mesh.renderOrder = 4;
    root.add(mesh);
  }

  scene.add(root);

  return {
    root,
    mesh,
    cellCount,
    maxDepthM,
    update(timeS: number) {
      if (mat) mat.uniforms.uTime!.value = timeS;
    },
    dispose() {
      geo?.dispose();
      mat?.dispose();
      root.removeFromParent();
      root.clear();
    },
  };
}
