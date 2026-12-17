import * as THREE from 'three';
import type { Environment } from '@/types';
import { extractMovableStructures } from '@/lib/spatialMutations';

export function createExteriorContext(scene: THREE.Scene) {
  const root = new THREE.Group();
  root.name = 'exterior-context';
  root.visible = false;
  root.userData.neighborCount = 0;
  scene.add(root);
  const plane = new THREE.PlaneGeometry().rotateX(-Math.PI / 2);
  const box = new THREE.BoxGeometry();
  const meadow = new THREE.MeshStandardMaterial({ color: 0x819756 });
  const wall = new THREE.MeshStandardMaterial({ color: 0xb4aa91 });
  const roof = new THREE.MeshStandardMaterial({ color: 0x536569 });

  function apron(x: number, z: number, width: number, depth: number) {
    const patch = new THREE.Mesh(plane, meadow);
    patch.scale.set(width, 1, depth);
    patch.position.set(x, -0.025, z);
    root.add(patch);
  }

  return {
    sync(active: Environment | null, parent: Environment | null) {
      root.clear();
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
      for (const s of extractMovableStructures(parent.plan, parent)) {
        if (s.regionKey && s.regionKey === anchor.regionKey) continue;
        const x = s.xM + s.widthM / 2 - (anchor.xM + anchor.widthM / 2);
        const z = s.yM + s.heightM / 2 - (anchor.yM + anchor.heightM / 2);
        if (Math.abs(x) < w + s.widthM / 2 && Math.abs(z) < d + s.heightM / 2) continue;
        const body = new THREE.Mesh(box, wall);
        body.position.set(x, s.elevationM + s.approxHeightM / 2, z);
        body.scale.set(s.widthM, s.approxHeightM, s.heightM);
        const cap = new THREE.Mesh(box, roof);
        cap.scale.y = 0.08;
        cap.position.y = 0.54;
        body.add(cap);
        root.add(body);
        root.userData.neighborCount++;
      }
    },
    dispose() {
      root.removeFromParent();
      root.clear();
      for (const resource of [box, plane, meadow, wall, roof]) resource.dispose();
    },
  };
}
