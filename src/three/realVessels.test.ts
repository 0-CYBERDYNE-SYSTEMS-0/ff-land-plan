import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import {
  isRealVesselSlug,
  makeRealVessel,
  REAL_VESSEL_SLUGS,
} from '@/three/realVessels';
import { makeRealEquipment } from '@/three/realEquipment';

function inspectVessel(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  let meshCount = 0;
  let vertexCount = 0;
  let allPhotoreal = true;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    meshCount += 1;
    const pos = node.geometry.getAttribute('position');
    if (pos) vertexCount += pos.count;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat.userData?.photoreal) allPhotoreal = false;
    }
  });
  return { box, size, meshCount, vertexCount, allPhotoreal };
}

describe('makeRealVessel', () => {
  it('recognizes all 3 plantable vessel slugs and returns null for unknowns', () => {
    expect([...REAL_VESSEL_SLUGS].sort()).toEqual(['fabric-pot', 'living-soil-bed', 'rdwc-bucket']);
    expect(isRealVesselSlug('fabric-pot')).toBe(true);
    expect(isRealVesselSlug('living-soil-bed')).toBe(true);
    expect(isRealVesselSlug('rdwc-bucket')).toBe(true);
    expect(isRealVesselSlug('unknown-vessel')).toBe(false);
    expect(makeRealVessel('unknown-vessel')).toBeNull();
  });

  it('builds grounded, non-empty, photoreal-tagged vessels with distinct silhouettes', () => {
    const signatures = new Set<string>();
    for (const slug of REAL_VESSEL_SLUGS) {
      const obj = makeRealVessel(slug);
      expect(obj, `${slug} should build`).not.toBeNull();
      const stats = inspectVessel(obj!);
      expect(stats.meshCount).toBeGreaterThan(0);
      expect(stats.vertexCount).toBeGreaterThan(24);
      expect(stats.allPhotoreal).toBe(true);
      expect(stats.box.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(stats.box.min.y).toBeLessThanOrEqual(0.05);
      expect(stats.size.x).toBeGreaterThan(1);
      expect(stats.size.y).toBeGreaterThan(1);
      expect(stats.size.z).toBeGreaterThan(1);
      signatures.add(`${stats.size.x.toFixed(1)}:${stats.size.y.toFixed(1)}:${stats.size.z.toFixed(1)}`);
    }
    expect(signatures.size).toBe(3);
  });

  it('delegates cleanly through makeRealEquipment', () => {
    for (const slug of REAL_VESSEL_SLUGS) {
      const obj = makeRealEquipment(slug);
      expect(obj).not.toBeNull();
      expect(obj?.userData.vesselSlug).toBe(slug);
    }
  });
});
