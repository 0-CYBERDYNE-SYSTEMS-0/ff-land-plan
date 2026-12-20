import * as THREE from 'three';
import type { Environment } from '@/types';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { createPbrMaterial } from './pbrAssets';

function neighborProfile(slug: string, height: number) {
  const fascia = Math.min(0.085, height * 0.15);
  const top = height - fascia;
  const ridge: THREE.Vector2[] = [];
  if (slug === 'polytunnel' || slug === 'hoophouse') {
    for (let i = 0; i <= 12; i++) {
      const angle = Math.PI * i / 12;
      ridge.push(new THREE.Vector2(-0.5 * Math.cos(angle), top * (0.38 + 0.62 * Math.sin(angle))));
    }
  } else if (['barn', 'shed', 'chicken-coop', 'greenhouse'].includes(slug)) {
    ridge.push(new THREE.Vector2(-0.5, top * 0.74), new THREE.Vector2(0, top), new THREE.Vector2(0.5, top * 0.74));
  } else {
    ridge.push(new THREE.Vector2(-0.5, top), new THREE.Vector2(0.5, top));
  }
  const extrude = (outline: THREE.Vector2[]) =>
    new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
  return {
    slug,
    walls: extrude([new THREE.Vector2(-0.5, 0), ...ridge, new THREE.Vector2(0.5, 0)]),
    roof: extrude([...ridge, ...ridge.map(p => new THREE.Vector2(p.x, p.y + fascia)).reverse()]),
  };
}

export function createExteriorContext(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = 'exterior-context';
  root.visible = false;
  root.userData.neighborCount = 0;
  scene.add(root);
  const meadow = createPbrMaterial('grass', { color: 0xd4dfb2, roughness: 0.94 });
  const wall = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x536569, metalness: 0.45, roughness: 0.39 });
  const profiles = new Map<string, ReturnType<typeof neighborProfile>>();

  function clear() {
    root.traverse(obj => {
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
      else if (obj instanceof THREE.Mesh) obj.geometry.dispose();
    });
    root.clear();
  }

  function apron(x: number, z: number, width: number, depth: number) {
    const plane = new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2);
    const { position, uv } = plane.attributes;
    for (let i = 0; i < position.count; i++) {
      uv.setXY(i, (x + position.getX(i)) / 3, -(z + position.getZ(i)) / 3);
    }
    const patch = new THREE.Mesh(plane, meadow);
    patch.receiveShadow = true;
    patch.position.set(x, -0.025, z);
    root.add(patch);
  }

  return {
    sync(active: Environment | null, parent: Environment | null) {
      clear();
      root.visible = false;
      root.userData.neighborCount = 0;
      const anchor = active?.parentAnchor;
      if (!active || !anchor || !parent || parent.id !== active.parentEnvironmentId ||
          !['greenhouse-glass', 'hoophouse', 'cold-frame'].includes(active.archetype)) return;
      root.visible = true;
      const w = active.widthM / 2;
      const d = active.heightM / 2;
      const extent = Math.max(28, w + 1, d + 1);
      for (const sign of [-1, 1]) {
        apron(0, sign * (extent + d) / 2, extent * 2, extent - d);
        apron(sign * (extent + w) / 2, 0, extent - w, d * 2);
      }
      const groups = new Map<string, THREE.Matrix4[]>();
      for (const s of extractMovableStructures(parent.plan, parent)) {
        if (s.regionKey && s.regionKey === anchor.regionKey) continue;
        const x = s.xM + s.widthM / 2 - (anchor.xM + anchor.widthM / 2);
        const z = s.yM + s.heightM / 2 - (anchor.yM + anchor.heightM / 2);
        if (Math.abs(x) < w + s.widthM / 2 && Math.abs(z) < d + s.heightM / 2) continue;
        const key = `${s.slug}:${s.approxHeightM}`;
        const placements = groups.get(key) ?? [];
        placements.push(new THREE.Matrix4().makeScale(s.widthM, 1, s.heightM).setPosition(x, s.elevationM, z));
        groups.set(key, placements);
        if (!profiles.has(key)) profiles.set(key, neighborProfile(s.slug, s.approxHeightM));
        root.userData.neighborCount++;
      }
      for (const [key, placements] of groups) {
        const profile = profiles.get(key)!;
        const { slug } = profile;
        const body = new THREE.InstancedMesh(profile.walls, wall, placements.length);
        const cap = new THREE.InstancedMesh(profile.roof, roof, placements.length);
        const tint = new THREE.Color(slug === 'barn' ? 0xa65340 :
          ['greenhouse', 'polytunnel', 'hoophouse'].includes(slug) ? 0xb6d6d4 :
          slug === 'container-farm' ? 0x658491 : 0xc19668);
        const group = new THREE.Group();
        group.position.setFromMatrixPosition(placements[0]);
        placements.forEach((matrix, i) => {
          matrix.elements[12] -= group.position.x;
          matrix.elements[13] -= group.position.y;
          matrix.elements[14] -= group.position.z;
          body.setMatrixAt(i, matrix);
          body.setColorAt(i, tint);
          cap.setMatrixAt(i, matrix);
        });
        group.add(body, cap);
        root.add(group);
      }
    },
    dispose() {
      root.removeFromParent();
      clear();
      for (const profile of profiles.values()) {
        profile.walls.dispose();
        profile.roof.dispose();
      }
      profiles.clear();
      for (const resource of [meadow, wall, roof]) resource.dispose();
    },
  };
}
