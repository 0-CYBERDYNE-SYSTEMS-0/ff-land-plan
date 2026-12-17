import * as THREE from 'three';
import type { GrowingSpace, PlanState } from '@/types';

function center(space: GrowingSpace, plan: PlanState) {
  return new THREE.Vector3(space.x + (space.widthM - plan.widthM) / 2, 0,
    space.y + (space.depthM - plan.heightM) / 2);
}

export function computeRackInspectorFrame(space: GrowingSpace, plan: PlanState) {
  const target = center(space, plan);
  const levels = space.levels.map(level => level.elevationM);
  target.y = levels.length ? (Math.min(...levels) + Math.max(...levels)) / 2 : 1;
  const position = target.clone();
  const sides = [
    { axis: 'z', sign: 1, room: plan.heightM - space.y - space.depthM },
    { axis: 'z', sign: -1, room: space.y },
    { axis: 'x', sign: 1, room: plan.widthM - space.x - space.widthM },
    { axis: 'x', sign: -1, room: space.x },
  ] as const;
  const side = sides.reduce((best, next) => next.room > best.room ? next : best);
  const depth = side.axis === 'z' ? space.depthM : space.widthM;
  const width = side.axis === 'z' ? space.widthM : space.depthM;
  const distance = Math.max(1, width, ...levels) * 1.25;
  position[side.axis] += side.sign * (depth / 2 + Math.min(side.room, distance));
  const w = plan.widthM * 0.48;
  const d = plan.heightM * 0.48;
  position.x = THREE.MathUtils.clamp(position.x, -w, w);
  position.z = THREE.MathUtils.clamp(position.z, -d, d);
  return { position, target };
}

export function createRackInspectorOverlay(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = 'rack-inspector';
  root.visible = false;
  scene.add(root);
  const plane = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
  const perimeter = new THREE.EdgesGeometry(plane);
  const strut = new THREE.CylinderGeometry(0.012, 0.012, 1, 6);
  const style = { transparent: true, depthWrite: false, depthTest: false, toneMapped: false };
  const fills = [0x67e8f9, 0x10b981].map((color, i) => new THREE.MeshBasicMaterial({
    ...style, color, opacity: i ? 0.42 : 0.12, side: THREE.DoubleSide,
  }));
  const lines = fills.map((fill, i) =>
    new THREE.LineBasicMaterial({ ...style, color: fill.color, opacity: i ? 1 : 0.6 }));
  const guide = new THREE.MeshBasicMaterial({ ...style, color: 0x67e8f9, opacity: 0.55 });

  return {
    sync(space: GrowingSpace | null, activeLevelId: string | null, plan: PlanState, baseY: number) {
      root.clear();
      root.visible = !!space;
      if (!space) return;
      root.position.copy(center(space, plan));
      root.position.y = baseY;
      let height = 0;
      for (const level of space.levels) {
        height = Math.max(height, level.elevationM);
        const index = Number(level.id === activeLevelId);
        const deck = new THREE.Mesh(plane, fills[index]);
        deck.position.y = level.elevationM;
        deck.scale.set(space.widthM, 1, space.depthM);
        deck.add(new THREE.LineSegments(perimeter, lines[index]));
        root.add(deck);
      }
      height += 0.15;
      for (const x of [-0.5, 0.5]) {
        for (const z of [-0.5, 0.5]) {
          const post = new THREE.Mesh(strut, guide);
          post.position.set(x * space.widthM, height / 2, z * space.depthM);
          post.scale.y = height;
          root.add(post);
        }
      }
    },
    dispose() {
      root.removeFromParent();
      root.clear();
      for (const resource of [plane, perimeter, strut, ...fills, ...lines, guide]) resource.dispose();
    },
  };
}
