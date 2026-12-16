import * as THREE from 'three';
import type { Engine } from './engine';
import { getInputMode, isInputCaptured, setInputMode } from '@/lib/inputArbiter';

export function computeAdaptiveMoveSpeed(altitudeM: number, sprint: boolean): number {
  return THREE.MathUtils.clamp(altitudeM * 0.65, 1.8, 16) * (sprint ? 2.1 : 1);
}

interface StudioNavOptions {
  getBounds?: () => { minX: number; maxX: number; minZ: number; maxZ: number };
  getCeilingM?: () => number | null;
  getFloorY?: () => number;
  isSuppressed?: () => boolean;
}

function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? '');
}

export function createStudioNavigator(engine: Engine, options: StudioNavOptions) {
  const { camera, controls } = engine;
  const keys = new Set<string>();
  const forward = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const target = new THREE.Vector3();
  const next = new THREE.Vector3();
  let active = false;

  function clear() { keys.clear(); }
  function down(event: KeyboardEvent) {
    if (!active || event.ctrlKey || event.metaKey || event.altKey ||
        typing(event.target) || options.isSuppressed?.()) return;
    const key = event.key.toLowerCase();
    if (!/^(w|a|s|d|q|e|arrowup|arrowdown|arrowleft|arrowright|shift)$/.test(key)) return;
    if (key !== 'shift') event.preventDefault();
    if (event.shiftKey) keys.add('shift');
    keys.add(key);
  }
  function up(event: KeyboardEvent) {
    keys.delete(event.key.toLowerCase());
  }
  function setEnabled(enabled: boolean) {
    if (enabled === active) return;
    active = enabled;
    clear();
    if (enabled) {
      if (!isInputCaptured()) setInputMode('studio');
    } else if (getInputMode() === 'studio') {
      setInputMode('default');
    }
    if (typeof window === 'undefined') return;
    if (enabled) {
      window.addEventListener('keydown', down);
      window.addEventListener('keyup', up);
      window.addEventListener('blur', clear);
    } else {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
    }
  }
  function pressed(key: string, arrow: string) {
    return Number(keys.has(key) || keys.has(arrow));
  }
  return {
    get active() { return active; },
    setEnabled,
    update(dt: number) {
      if (!active || !keys.size) return;
      if (options.isSuppressed?.() || (typeof document !== 'undefined' && typing(document.activeElement))) {
        clear();
        return;
      }
      const ahead = pressed('w', 'arrowup') - pressed('s', 'arrowdown');
      const side = pressed('d', 'arrowright') - pressed('a', 'arrowleft');
      const rise = Number(keys.has('e')) - Number(keys.has('q'));
      if (!ahead && !side && !rise) return;

      camera.getWorldDirection(forward);
      forward.y = 0;
      forward.normalize();
      delta.set(forward.x * ahead - forward.z * side, rise, forward.z * ahead + forward.x * side);
      const floor = options.getFloorY?.() ?? 0;
      const speed = computeAdaptiveMoveSpeed(camera.position.y - floor, keys.has('shift'));
      next.copy(camera.position).addScaledVector(delta.normalize(), speed * dt);
      const bounds = options.getBounds?.();
      if (bounds) {
        next.x = THREE.MathUtils.clamp(next.x, bounds.minX, bounds.maxX);
        next.z = THREE.MathUtils.clamp(next.z, bounds.minZ, bounds.maxZ);
      }
      next.y = THREE.MathUtils.clamp(next.y, floor, options.getCeilingM?.() ?? Infinity);
      delta.subVectors(next, camera.position);
      controls.getTarget(target, false).add(delta);
      controls.setLookAt(next.x, next.y, next.z, target.x, target.y, target.z, false);
      controls.update(0);
    },
    dispose() { setEnabled(false); },
  };
}
