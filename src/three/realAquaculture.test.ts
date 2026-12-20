import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import {
  isRealAquacultureSlug,
  makeRealAquacultureAsset,
  REAL_AQUACULTURE_SLUGS,
} from '@/three/realAquaculture';
import { makeRealEquipment } from '@/three/realEquipment';

function inspectAsset(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  let meshCount = 0;
  let vertexCount = 0;
  let allPhotoreal = true;
  let allFinite = true;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    meshCount += 1;
    const pos = node.geometry.getAttribute('position');
    if (pos) {
      vertexCount += pos.count;
      for (let i = 0; i < pos.array.length; i++) {
        if (!Number.isFinite(pos.array[i]!)) allFinite = false;
      }
    }
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat.userData?.photoreal) allPhotoreal = false;
    }
  });
  return { box, size, meshCount, vertexCount, allPhotoreal, allFinite };
}

describe('makeRealAquacultureAsset', () => {
  it('recognizes all 4 aquaculture slugs and returns null for unknowns', () => {
    expect([...REAL_AQUACULTURE_SLUGS].sort()).toEqual([
      'air-blower',
      'drum-filter',
      'paddlewheel-aerator',
      'shrimp-raceway',
    ]);
    for (const slug of REAL_AQUACULTURE_SLUGS) {
      expect(isRealAquacultureSlug(slug)).toBe(true);
    }
    expect(isRealAquacultureSlug('not-an-aqua-slug')).toBe(false);
    expect(makeRealAquacultureAsset('not-an-aqua-slug')).toBeNull();
  });

  it('builds grounded, finite, photoreal-tagged equipment with distinct silhouettes', () => {
    const signatures = new Set<string>();
    for (const slug of REAL_AQUACULTURE_SLUGS) {
      const obj = makeRealAquacultureAsset(slug);
      expect(obj, `${slug} should build`).not.toBeNull();
      const stats = inspectAsset(obj!);
      expect(stats.meshCount).toBeGreaterThan(0);
      expect(stats.vertexCount).toBeGreaterThan(24);
      expect(stats.allFinite).toBe(true);
      expect(stats.allPhotoreal).toBe(true);
      expect(stats.box.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(stats.box.min.y).toBeLessThanOrEqual(0.05);
      signatures.add(`${stats.size.x.toFixed(1)}:${stats.size.y.toFixed(1)}:${stats.size.z.toFixed(1)}:${stats.vertexCount}`);
    }
    expect(signatures.size).toBe(4);
  });

  it('delegates cleanly through makeRealEquipment', () => {
    for (const slug of REAL_AQUACULTURE_SLUGS) {
      const obj = makeRealEquipment(slug);
      expect(obj).not.toBeNull();
      expect(obj?.userData.aquacultureSlug).toBe(slug);
    }
  });
});
