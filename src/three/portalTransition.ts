import * as THREE from 'three';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import type { Engine } from './engine';
import { structureBox } from './spatialEditor';

export function raycastStructurePortals(
  ray: THREE.Ray,
  portals: readonly StructurePortalCandidate[],
  baseY: number,
) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const hitPoint = new THREE.Vector3();
  let portal: StructurePortalCandidate | null = null;
  let distance = Infinity;
  for (const candidate of portals) {
    if (!ray.intersectBox(structureBox(box, candidate, baseY, 0.06), point)) continue;
    const d = point.distanceTo(ray.origin);
    if (d >= distance) continue;
    portal = candidate;
    distance = d;
    hitPoint.copy(point);
  }
  return portal ? { portal, distance, hitPoint } : null;
}

function portalFrames(scene: THREE.Scene, xray: boolean) {
  const root = new THREE.Group();
  scene.add(root);
  const box = new THREE.BoxGeometry();
  const edges = new THREE.EdgesGeometry(box);
  const style = { color: 0x65efda, transparent: true, depthWrite: false, depthTest: false };
  const wire = new THREE.LineBasicMaterial({ ...style, opacity: xray ? 0.34 : 0.88 });
  const fill = new THREE.MeshBasicMaterial({ ...style, opacity: xray ? 0.1 : 0.55 });

  function createFrame() {
    const frame = new THREE.LineSegments(edges, wire);
    frame.renderOrder = 91;
    root.add(frame);
    const strips = Array.from({ length: xray ? 1 : 4 }, () => {
      const strip = new THREE.Mesh(box, fill);
      strip.renderOrder = 90;
      root.add(strip);
      return strip;
    });
    return { frame, strips };
  }

  const pool = [createFrame()];
  root.visible = false;

  function place(index: number, portal: StructurePortalCandidate, baseY: number) {
    const { frame, strips } = pool[index] ??= createFrame();
    const { worldCenterX: x, worldCenterZ: z, widthM: w, heightM: d, approxHeightM: h } = portal;
    frame.visible = true;
    frame.position.set(x, baseY + h / 2, z);
    frame.scale.set(w, h, d);
    for (let i = 0; i < strips.length; i++) {
      const strip = strips[i];
      strip.visible = true;
      const sign = i % 2 ? 1 : -1;
      const dx = !xray && i >= 2 ? sign * w / 2 : 0;
      const dz = !xray && i < 2 ? sign * d / 2 : 0;
      strip.position.set(x + dx, baseY + 0.02, z + dz);
      strip.scale.set(dx ? 0.045 : w, 0.025, dz ? 0.045 : d);
    }
  }

  function dispose() {
    root.removeFromParent();
    box.dispose();
    edges.dispose();
    wire.dispose();
    fill.dispose();
  }
  return { root, pool, place, dispose };
}

export function createPortalHighlightCage(scene: THREE.Scene) {
  const frames = portalFrames(scene, false);
  return {
    setTarget(portal: StructurePortalCandidate | null, baseY: number) {
      frames.root.visible = !!portal;
      if (portal) frames.place(0, portal, baseY);
    },
    dispose: frames.dispose,
  };
}

export function createXRayPortalOutlines(scene: THREE.Scene) {
  const { root, pool, place, dispose } = portalFrames(scene, true);
  return {
    sync(portals: readonly StructurePortalCandidate[], visible: boolean, baseY: number) {
      root.visible = visible && portals.length > 0;
      if (!root.visible) return;
      for (let i = 0; i < portals.length; i++) place(i, portals[i], baseY);
      for (let i = portals.length; i < pool.length; i++) {
        pool[i].frame.visible = false;
        pool[i].strips[0].visible = false;
      }
    },
    dispose,
  };
}

export function createPortalDiveController(engine: Engine) {
  const { controls, camera } = engine;
  const start = new THREE.Vector3();
  const focus = new THREE.Vector3();
  const end = new THREE.Vector3();
  const door = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const target = new THREE.Vector3();
  let elapsed = 0;
  let complete: (() => void) | null = null;
  function cancel() {
    complete = null;
  }
  return {
    get active() { return !!complete; },
    diveToPortal(portal: StructurePortalCandidate, baseY: number, onComplete: () => void) {
      cancel();
      if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        onComplete();
        return;
      }
      start.copy(camera.position);
      controls.getTarget(focus, false);
      door.set(portal.worldCenterX, baseY + Math.min(1.4, portal.approxHeightM * 0.55),
        portal.worldCenterZ + portal.heightM / 2);
      end.copy(door);
      end.z += Math.max(1.2, controls.minDistance);
      end.y += 0.3;
      elapsed = 0;
      complete = onComplete;
    },
    update(dt: number) {
      if (!complete) return;
      elapsed += dt;
      const t = Math.min(1, elapsed / 0.42);
      const ease = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
      eye.lerpVectors(start, end, ease);
      target.lerpVectors(focus, door, ease);
      controls.setLookAt(eye.x, eye.y, eye.z, target.x, target.y, target.z, false);
      controls.update(0);
      if (t === 1) {
        const callback = complete;
        cancel();
        callback();
      }
    },
    cancel,
    dispose: cancel,
  };
}
