import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';
import type { ArchetypeId, Environment } from '@/types';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { countEnvironmentPlantedCells } from '@/lib/structurePortals';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';

export interface SiteCampusSceneOptions {
  terrainField?: TerrainElevationField;
  satelliteTexture?: THREE.Texture | null;
}

export interface SiteBuildingHitbox {
  environmentId: string;
  label: string;
  archetype: ArchetypeId;
  worldCenterX: number;
  worldCenterZ: number;
  widthM: number;
  depthM: number;
  heightM: number;
  plantedCount: number;
}

const heights: Record<ArchetypeId, number> = {
  'open-field': 0.5, 'garden-beds': 0.5, 'greenhouse-glass': 3, hoophouse: 2.8,
  'cold-frame': 0.65, 'grow-tent': 2, 'grow-room': 2.6, 'warehouse-vertical': 4.2, 'container-farm': 2.6,
  'shrimp-ras': 3.6, 'aquaponics-house': 3.0, 'aquaculture-pond': 0.5,
  garage: 2.8, 'mushroom-house': 3.0, 'shade-house': 2.8, 'passive-solar-greenhouse': 3.2,
  'urban-terrace': 1.3, 'orchard-food-forest': 0.5, 'houseplant-zone': 2.2,
};

export function computeSiteCampusLayout(environments: readonly Environment[]) {
  const ids = new Set(environments.map(env => env.id));
  const items: SiteBuildingHitbox[] = [];
  for (const env of environments) {
    if (env.parentEnvironmentId && ids.has(env.parentEnvironmentId)) continue;
    let x = env.x;
    const z = env.y;
    // Moving east can expose a new collision with an earlier building.
    const row = items.filter(item => Math.abs(item.worldCenterZ - (z + env.heightM / 2)) <
      (item.depthM + env.heightM) / 2);
    row.sort((a, b) => (a.worldCenterX - a.widthM / 2) - (b.worldCenterX - b.widthM / 2));
    for (const item of row) {
      const right = item.worldCenterX + item.widthM / 2;
      if (x < right && x + env.widthM > right - item.widthM) x = right + 2.5;
    }
    items.push({
      environmentId: env.id, label: env.label, archetype: env.archetype,
      worldCenterX: x + env.widthM / 2, worldCenterZ: z + env.heightM / 2,
      widthM: env.widthM, depthM: env.heightM,
      heightM: env.layout?.usableHeightM ?? heights[env.archetype],
      plantedCount: countEnvironmentPlantedCells(env),
    });
  }
  if (!items.length) return { items, campusWidthM: 0, campusDepthM: 0 };
  const left = Math.min(...items.map(i => i.worldCenterX - i.widthM / 2));
  const right = Math.max(...items.map(i => i.worldCenterX + i.widthM / 2));
  const north = Math.min(...items.map(i => i.worldCenterZ - i.depthM / 2));
  const south = Math.max(...items.map(i => i.worldCenterZ + i.depthM / 2));
  for (const item of items) {
    item.worldCenterX -= (left + right) / 2;
    item.worldCenterZ -= (north + south) / 2;
  }
  return { items, campusWidthM: right - left, campusDepthM: south - north };
}

export function raycastSiteCampus(ray: THREE.Ray, items: readonly SiteBuildingHitbox[]): SiteBuildingHitbox | null {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  let nearest = Infinity;
  let hit: SiteBuildingHitbox | null = null;
  for (const item of items) {
    const { worldCenterX: x, worldCenterZ: z, widthM: w, depthM: d } = item;
    box.min.set(x - w / 2, 0, z - d / 2);
    box.max.set(x + w / 2, item.heightM, z + d / 2);
    if (!ray.intersectBox(box, point)) continue;
    const distance = point.distanceToSquared(ray.origin);
    if (distance < nearest) {
      nearest = distance;
      hit = item;
    }
  }
  return hit;
}

export function buildSiteCampusScene(
  environments: readonly Environment[],
  scene: THREE.Scene,
  options?: SiteCampusSceneOptions,
) {
  const terrainField = options?.terrainField ?? FLAT_TERRAIN_FIELD;
  const satelliteTexture = options?.satelliteTexture ?? null;
  const isSloped = terrainField.isSloped;
  const layout = computeSiteCampusLayout(environments);
  const root = new THREE.Group();
  root.name = 'site-campus';
  scene.add(root);
  const ground = new THREE.PlaneGeometry(layout.campusWidthM + 14, layout.campusDepthM + 14, 80, 48);
  ground.rotateX(-Math.PI / 2);
  const vertices = ground.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i);
    const z = vertices.getZ(i);
    const edge = Math.max(0, Math.abs(x) - layout.campusWidthM / 2 - 1,
      Math.abs(z) - layout.campusDepthM / 2 - 1);
    const tOff = isSloped ? terrainField.borderOffsetAt(x, z) : 0;
    vertices.setY(i, -0.01 + tOff + edge * 0.09 * (1 + Math.sin(x * 0.62) * Math.cos(z * 0.76)));
  }
  ground.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({
    color: satelliteTexture ? 0xffffff : 0x82995a,
    map: satelliteTexture ?? null,
    roughness: 0.92,
  });
  const groundMesh = new THREE.Mesh(ground, groundMat);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  const box = new THREE.BoxGeometry();
  const paints = new Map<number, THREE.MeshStandardMaterial>();
  const envById = new Map(environments.map((env) => [env.id, env]));
  const glassPaint = new THREE.MeshStandardMaterial({
    color: 0xa7e4eb, transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide,
  });
  for (const item of layout.items) {
    const { widthM: w, depthM: d, heightM: h, archetype: kind } = item;
    const env = envById.get(item.environmentId);
    const building = new THREE.Group();
    building.name = item.environmentId;
    const baseOff = isSloped ? terrainField.offsetAt(item.worldCenterX, item.worldCenterZ) : 0;
    building.position.set(item.worldCenterX, baseOff, item.worldCenterZ);
    root.add(building);
    function block(color: number, x: number, y: number, z: number, width: number, height: number, depth: number) {
      let paint = paints.get(color);
      if (!paint) {
        paint = new THREE.MeshStandardMaterial({ color });
        paints.set(color, paint);
      }
      const mesh = new THREE.Mesh(box, paint);
      mesh.scale.set(width, height, depth);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      building.add(mesh);
      return mesh;
    }
    if (isSloped) {
      let minCorner = baseOff;
      for (const sx of [-0.5, 0.5]) {
        for (const sz of [-0.5, 0.5]) {
          const o = terrainField.offsetAt(item.worldCenterX + sx * w, item.worldCenterZ + sz * d);
          if (o < minCorner) minCorner = o;
        }
      }
      const plinthDrop = baseOff - minCorner + 0.12;
      if (plinthDrop > 0.05) {
        block(0x8b857c, 0, -plinthDrop * 0.5, 0, w + 0.04, plinthDrop, d + 0.04);
      }
    }
    const steel = 0x45555d;
    const timber = 0xb17c4f;
    if (kind === 'open-field' || kind === 'garden-beds') {
      const structures = env ? extractMovableStructures(env.plan, env) : [];
      if (structures.length > 0) {
        block(0x6f8f4d, 0, 0.03, 0, w, 0.06, d);
        for (const s of structures) {
          const sx = s.xM + s.widthM / 2 - w / 2;
          const sz = s.yM + s.heightM / 2 - d / 2;
          const sh = Math.max(0.18, s.approxHeightM);
          if (s.slug === 'greenhouse' || s.slug === 'polytunnel' || s.slug === 'cold-frame') {
            const m = new THREE.Mesh(box, glassPaint);
            m.scale.set(s.widthM, sh, s.heightM);
            m.position.set(sx, 0.06 + sh / 2, sz);
            building.add(m);
            block(timber, sx, 0.16, sz, s.widthM * 1.02, 0.2, s.heightM * 1.02);
          } else if (s.slug === 'pond') {
            block(0x3b82a6, sx, 0.065, sz, s.widthM, 0.04, s.heightM);
          } else if (s.slug === 'raised-bed' || s.slug === 'inground-bed') {
            block(timber, sx, 0.18, sz, s.widthM, 0.26, s.heightM);
            block(0x4b7a38, sx, 0.34, sz, s.widthM * 0.86, 0.14, s.heightM * 0.86);
          } else {
            const col = s.slug === 'barn'
              ? 0x994235
              : s.slug === 'container-farm'
                ? 0x4b7482
                : s.slug === 'shed' || s.slug === 'chicken-coop'
                  ? 0xa3693b
                  : 0x8b867d;
            block(col, sx, 0.06 + sh / 2, sz, s.widthM, sh, s.heightM);
            block(steel, sx, 0.06 + sh + 0.06, sz, s.widthM * 1.04, 0.12, s.heightM * 1.04);
          }
        }
        continue;
      }
      const rows = THREE.MathUtils.clamp(Math.round(w / 1.5), 2, 10);
      const pitch = w / rows;
      block(0x9d865d, 0, 0.025, 0, w, 0.05, d);
      for (let i = 0; i < rows; i++) {
        const x = (i + 0.5) * pitch - w / 2;
        block(timber, x, h * 0.3, 0, pitch * 0.76, h * 0.5, d * 0.88);
        block(0x543d2a, x, h * 0.56, 0, pitch * 0.68, h * 0.04, d * 0.84);
        for (const offset of [-0.16, 0.16]) {
          block(i % 2 ? 0x44713a : 0x71963b, x + pitch * offset, h * 0.77, 0,
            pitch * 0.22, h * 0.42, d * 0.79);
        }
      }
      continue;
    }
    const hall = kind === 'warehouse-vertical';
    const glazed = kind === 'greenhouse-glass' || kind === 'hoophouse' || kind === 'cold-frame';
    if (glazed || hall) {
      const profile = new THREE.Shape();
      profile.moveTo(-w / 2, 0);
      if (kind === 'hoophouse') {
        profile.absellipse(0, 0, w / 2, h, Math.PI, 0, true, 0);
      } else if (kind === 'cold-frame') {
        profile.lineTo(-w / 2, h);
        profile.lineTo(w / 2, h * 0.62);
      } else {
        profile.lineTo(-w / 2, h * 0.77);
        profile.lineTo(0, h);
        profile.lineTo(w / 2, h * 0.77);
      }
      profile.lineTo(w / 2, 0);
      profile.closePath();
      const shell = new THREE.ExtrudeGeometry(profile, { depth: d, bevelEnabled: false });
      const gauge = Math.min(0.055, w * 0.04, h * 0.06, d * 0.05);
      // Recess the skin by half a rib to avoid coplanar faces.
      shell.translate(0, 0, -d / 2).scale(1 - gauge / w, 1 - gauge / (2 * h), 1 - gauge / d);
      building.add(new THREE.Mesh(shell, new THREE.MeshStandardMaterial({
        color: hall ? 0xb98254 : 0xa7e4eb, transparent: glazed, opacity: hall ? 1 : 0.48,
        depthWrite: hall, side: THREE.DoubleSide,
      })));
      // Trace the open section back along its inset edge, leaving the floor clear.
      const outline = profile.getPoints().slice(0, -1);
      const inset = outline.map(p => new THREE.Vector2(p.x * (1 - 2 * gauge / w), p.y * (1 - gauge / h)));
      const section = new THREE.Shape([...outline, ...inset.reverse()]);
      const rib = new THREE.ExtrudeGeometry(section, { depth: gauge, bevelEnabled: false });
      const bays = THREE.MathUtils.clamp(Math.ceil(d / 1.6), 2, 16);
      const ribs = Array.from({ length: bays + 1 }, (_, i) =>
        rib.clone().translate(0, 0, (d - gauge) * i / bays - d / 2));
      building.add(new THREE.Mesh(mergeGeometries(ribs), new THREE.MeshStandardMaterial({
        color: hall ? steel : 0xe2f6f8, metalness: 0.58, roughness: 0.32,
      })));
      rib.dispose();
      ribs.forEach(g => g.dispose());
      if (hall) {
        for (const sign of [-1, 1]) {
          const slope = Math.atan2(0.23 * h, w / 2);
          const roof = block(steel, sign * w / 4, h * 0.885, 0, Math.hypot(w / 2, h * 0.23), 0.08, d);
          roof.rotation.z = -sign * slope;
        }
      }
    } else {
      const tent = kind === 'grow-tent';
      const container = kind === 'container-farm';
      block(tent ? 0x30393e : container ? 0x527784 : 0xddd8c9, 0, h / 2, 0, w, h, d);
      block(steel, 0, h + h * 0.03, 0, w * 1.01, h * 0.06, d * 1.01);
      if (container) {
        for (let i = 1; i < 16; i++) {
          block(steel, (i / 16 - 0.5) * w, h / 2, 0, w * 0.012, h * 0.94, d * 1.015);
        }
      } else if (tent) {
        for (const sign of [-1, 1]) block(0x90bd65, sign * w * 0.48, h / 2, 0, w * 0.025, h, d * 1.01);
      } else {
        block(0x9ba6a7, w * 0.22, h + 0.14, -d * 0.2, w * 0.28, 0.28, d * 0.24);
      }
    }
    if (kind !== 'cold-frame') {
      block(kind === 'grow-tent' ? 0x181e20 : steel, 0, h * 0.34, d / 2, w * 0.32, h * 0.68, 0.045);
      block(0xb6d8db, 0, h * 0.52, d / 2 + 0.025, w * 0.24, h * 0.16, 0.015);
    }
  }

  const edges = new THREE.EdgesGeometry(box);
  function cage(color: number) {
    const frame = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({
      color, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }));
    frame.visible = false;
    frame.renderOrder = 100;
    root.add(frame);
    return (id: string | null) => {
      const item = layout.items.find(candidate => candidate.environmentId === id);
      frame.visible = !!item;
      if (!item) return;
      const frameOff = isSloped ? terrainField.offsetAt(item.worldCenterX, item.worldCenterZ) : 0;
      frame.position.set(item.worldCenterX, frameOff + item.heightM / 2, item.worldCenterZ);
      frame.scale.set(item.widthM + 0.1, item.heightM + 0.1, item.depthM + 0.1);
    };
  }
  return {
    ...layout,
    setHovered: cage(0x7dd3fc),
    setSelected: cage(0x34d399),
    dispose() {
      const resources = new Set<THREE.BufferGeometry | THREE.Material>([box, glassPaint]);
      root.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          resources.add(object.geometry);
          resources.add(object.material);
        }
      });
      resources.forEach(resource => resource.dispose());
      root.removeFromParent();
      root.clear();
    },
  };
}
