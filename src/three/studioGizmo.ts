import * as THREE from 'three';
import type { MovableStructure } from '@/lib/spatialMutations';
import { structureBox } from './spatialEditor';

export type GizmoHandle = 'move' | 'n' | 's' | 'e' | 'w';
type Rect = Pick<MovableStructure,
  'worldCenterX' | 'worldCenterZ' | 'widthM' | 'heightM' | 'elevationM' | 'approxHeightM'>;

const edges = ['n', 's', 'e', 'w'] as const;
const colors = { ok: 0x53edbf, warning: 0xffbb42, error: 0xff586c };

function handleSize(rect: Rect) {
  return Math.min(0.24, rect.widthM * 0.4, rect.heightM * 0.4);
}

function handleCenter(out: THREE.Vector3, edge: GizmoHandle, rect: Rect, baseY: number) {
  const dx = edge === 'e' ? 1 : edge === 'w' ? -1 : 0;
  const dz = edge === 's' ? 1 : edge === 'n' ? -1 : 0;
  return out.set(rect.worldCenterX + dx * rect.widthM / 2,
    baseY + rect.elevationM + handleSize(rect) / 2, rect.worldCenterZ + dz * rect.heightM / 2);
}

export function hitTestGizmoHandle(ray: THREE.Ray, structure: MovableStructure, baseY: number): GizmoHandle | null {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  if (structure.resizable) {
    const center = new THREE.Vector3();
    const size = new THREE.Vector3().setScalar(handleSize(structure));
    let nearest = Infinity;
    let handle: GizmoHandle | null = null;
    for (const edge of edges) {
      handleCenter(center, edge, structure, baseY);
      if (!ray.intersectBox(box.setFromCenterAndSize(center, size), point)) continue;
      const distance = point.distanceToSquared(ray.origin);
      if (distance < nearest) {
        nearest = distance;
        handle = edge;
      }
    }
    if (handle) return handle;
  }
  structureBox(box, structure, baseY + structure.elevationM);
  return ray.intersectBox(box, point) ? 'move' : null;
}

export function createStudioGizmo(scene: THREE.Scene) {
  const box = new THREE.BoxGeometry();
  const wire = new THREE.EdgesGeometry(box);
  const style = { transparent: true, depthTest: false, depthWrite: false };
  const selected = new THREE.LineSegments(wire, new THREE.LineBasicMaterial(style));
  const preview = new THREE.LineSegments(wire, new THREE.LineBasicMaterial(style));
  const ghost = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ ...style, opacity: 0.15 }));
  preview.add(ghost);
  const material = new THREE.MeshBasicMaterial(style);
  const handles = edges.map(() => new THREE.Mesh(box, material));
  const root = new THREE.Group();
  root.add(selected, preview, ...handles);
  root.renderOrder = 100;
  for (const child of root.children) child.visible = false;
  scene.add(root);

  function place(cage: typeof selected, rect: Rect, baseY: number, color: number) {
    cage.position.set(rect.worldCenterX, baseY + rect.elevationM + rect.approxHeightM / 2, rect.worldCenterZ);
    cage.scale.set(rect.widthM, rect.approxHeightM, rect.heightM);
    cage.material.color.setHex(color);
  }
  return {
    setSelected(structure: MovableStructure | null, baseY: number, status: keyof typeof colors = 'ok') {
      selected.visible = !!structure;
      if (structure) place(selected, structure, baseY, colors[status]);
      material.color.setHex(colors[status]);
      for (let i = 0; i < handles.length; i++) {
        const handle = handles[i];
        handle.visible = !!structure?.resizable;
        if (!structure?.resizable) continue;
        handleCenter(handle.position, edges[i], structure, baseY);
        handle.scale.setScalar(handleSize(structure));
      }
    },
    setDragPreview(rect: Rect | null, baseY: number, valid = true) {
      preview.visible = !!rect;
      if (!rect) return;
      const color = valid ? colors.ok : colors.error;
      place(preview, rect, baseY, color);
      ghost.material.color.setHex(color);
    },
    dispose() {
      root.removeFromParent();
      box.dispose();
      wire.dispose();
      selected.material.dispose();
      preview.material.dispose();
      ghost.material.dispose();
      material.dispose();
    },
  };
}
