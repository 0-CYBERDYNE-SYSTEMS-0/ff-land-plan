import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { extendedCropBySlug, extendedCropLibrary } from '@/data/cropsV5';
import { buildPhotorealCrop } from '@/three/realPlants';
import { buildRealPlantV5, isExtendedPlantV5 } from '@/three/realPlantsV5';

function assertValidGeo(geo: THREE.BufferGeometry, label: string) {
  for (const attrName of ['position', 'normal', 'color', 'uv'] as const) {
    const attr = geo.getAttribute(attrName);
    expect(attr, `${label} attribute ${attrName}`).toBeDefined();
    for (let i = 0; i < attr.array.length; i++) {
      expect(Number.isFinite(attr.array[i]!), `${label} ${attrName}[${i}] finite`).toBe(true);
    }
  }
  const index = geo.getIndex();
  expect(index, `${label} index`).not.toBeNull();
  expect(index!.count, `${label} triangles`).toBeGreaterThan(0);
  geo.computeBoundingBox();
  return geo.boundingBox!;
}

describe('realPlantsV5', () => {
  it('recognizes all 20 extended crop-model-v5 species and delegates via buildPhotorealCrop', () => {
    expect(extendedCropLibrary).toHaveLength(20);
    for (const crop of extendedCropLibrary) {
      expect(isExtendedPlantV5(crop), crop.slug).toBe(true);
      const res = buildPhotorealCrop(crop.name, crop.category, crop.colorHex, 5, 0.8);
      expect(res.geometry.getIndex()!.count, `${crop.slug} delegated`).toBeGreaterThan(12);
    }
  });

  it('builds grounded, finite hero + lod BufferGeometries proportional to targetWorldHeight across stages 0..5', () => {
    for (const crop of extendedCropLibrary) {
      for (const stage of [0, 1, 2, 3, 4, 5]) {
        const targetH = 0.25 + stage * 0.14;
        const result = buildRealPlantV5(crop, stage, undefined, targetH);
        expect(result, `${crop.slug} s${stage}`).not.toBeNull();
        const heroBox = assertValidGeo(result!.geometry, `${crop.slug} s${stage} hero`);
        const lodBox = assertValidGeo(result!.lodGeometry, `${crop.slug} s${stage} lod`);

        expect(heroBox.min.y).toBeCloseTo(0, 3);
        expect(heroBox.max.y).toBeCloseTo(targetH, 2);
        expect(lodBox.min.y).toBeCloseTo(0, 3);
        expect(lodBox.max.y).toBeCloseTo(targetH, 2);
      }
    }
  });

  it('produces visually distinct silhouettes for cannabis indica vs sativa and monstera vs jade-succulent', () => {
    const indica = buildRealPlantV5(extendedCropBySlug('cannabis-indica')!, 5, undefined, 1.0)!;
    const sativa = buildRealPlantV5(extendedCropBySlug('cannabis-sativa')!, 5, undefined, 1.0)!;
    const iSize = indica.geometry.boundingBox!.getSize(new THREE.Vector3());
    const sSize = sativa.geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(indica.geometry.getIndex()!.count).not.toBe(sativa.geometry.getIndex()!.count);
    expect(iSize.x).toBeGreaterThan(sSize.x);

    const monstera = buildRealPlantV5(extendedCropBySlug('monstera')!, 5, undefined, 0.9)!;
    const jade = buildRealPlantV5(extendedCropBySlug('jade-succulent')!, 5, undefined, 0.9)!;
    const mSize = monstera.geometry.boundingBox!.getSize(new THREE.Vector3());
    const jSize = jade.geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(monstera.geometry.getIndex()!.count).not.toBe(jade.geometry.getIndex()!.count);
    expect(mSize.x).toBeGreaterThan(jSize.x);
  });
});
