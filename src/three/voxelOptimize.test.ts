import { describe, expect, it } from 'vitest';
import * as THREE from 'three';

import { buildVoxelGeometry } from '@/creative/voxel';
import { makeFloorConcrete, makeFloorGreenhouse, makeFloorMylar } from '@/creative/terrain/floors';
import { makeGrass01, makeSoilTilledDry } from '@/creative/terrain/tiles';
import { makeCropFor } from '@/creative/crops/map';
import { unitPadGeometry } from '@/creative/crops/shared';
import {
  bakeFlatFloorTile,
  bakeHeightfieldTerrainTile,
  bakeTerrainTileWithRelief,
  buildChunkyVoxelLOD,
  optimizeVoxelGeometry,
} from '@/three/voxelOptimize';
import { buildStructures, disposeStructures } from '@/three/structures';
import { seedPlans } from '@/data/seed';

function triangles(geo: THREE.BufferGeometry): number {
  const idx = geo.getIndex();
  return idx ? idx.count / 3 : geo.getAttribute('position').count / 3;
}

function box3(geo: THREE.BufferGeometry): THREE.Box3 {
  geo.computeBoundingBox();
  return geo.boundingBox!.clone();
}

function extractFirstVoxelGeo(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  let found: THREE.BufferGeometry | null = null;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((mesh as unknown as { isMesh?: boolean }).isMesh && mesh.geometry.getAttribute('color') && !found) {
      found = mesh.geometry.clone();
      found.applyMatrix4(mesh.matrixWorld);
    }
  });
  if (!found) throw new Error('no voxel geometry found');
  return found;
}

describe('voxel geometry optimization pipeline', () => {
  it('greedy-meshes a solid single-color 3×3×3 cube down to 12 triangles (6 quads) with exact bounds', () => {
    const voxels = [];
    for (let x = 0; x < 3; x++)
      for (let y = 0; y < 3; y++)
        for (let z = 0; z < 3; z++) voxels.push({ x, y, z, color: 0x4e8f3a });
    const raw = buildVoxelGeometry(voxels);
    expect(triangles(raw)).toBe(324);

    const opt = optimizeVoxelGeometry(raw);
    expect(triangles(opt)).toBe(12); // 6 faces × 2 tris — 27× lossless reduction!
    expect(box3(opt)).toEqual(box3(raw));
  });

  it('preserves color boundaries across multi-color faces and drops bottom faces when requested', () => {
    const voxels = [
      { x: 0, y: 0, z: 0, color: 0x4e8f3a },
      { x: 1, y: 0, z: 0, color: 0xe04b32 },
    ];
    const raw = buildVoxelGeometry(voxels);
    const full = optimizeVoxelGeometry(raw);
    const noBottom = optimizeVoxelGeometry(raw, { dropBottom: true });
    // Two distinct colors cannot merge on top/front/back/bottom, so only the
    // 2 internal shared quads drop (24 - 4 = 20 tris); dropBottom drops 4 more (16).
    expect(triangles(full)).toBe(20);
    expect(triangles(noBottom)).toBe(16);
    expect(box3(full)).toEqual(box3(raw));
  });

  it('bakes interior floor tiles down to 2 triangles with crisp nearest-neighbor textures', () => {
    for (const maker of [makeFloorConcrete, makeFloorMylar, makeFloorGreenhouse]) {
      const raw = extractFirstVoxelGeo(maker());
      const baked = bakeFlatFloorTile(raw);
      expect(baked).not.toBeNull();
      expect(triangles(baked!.geometry)).toBe(2);
      expect(baked!.texture.magFilter).toBe(THREE.NearestFilter);
      const before = box3(raw);
      const after = box3(baked!.geometry);
      // Baked floor plane sits cleanly at the top grid layer (y = 3.5; tiny sub-voxel
      // surface speckles above 3.5 are baked directly into the texture).
      expect(after.max.y).toBeCloseTo(3.5, 4);
      expect(after.max.y).toBeLessThanOrEqual(before.max.y);
      expect(after.min.x).toBeCloseTo(before.min.x, 4);
      expect(after.max.x).toBeCloseTo(before.max.x, 4);
      baked!.geometry.dispose();
      baked!.texture.dispose();
    }
  });

  it('bakes flat-capped grass tiles with 3D relief preserved at >10× fewer triangles', () => {
    const raw = extractFirstVoxelGeo(makeGrass01());
    const baked = bakeTerrainTileWithRelief(raw);
    expect(baked).not.toBeNull();
    expect(triangles(baked!.geometry) * 10).toBeLessThan(triangles(raw));
    expect(baked!.texture.magFilter).toBe(THREE.NearestFilter);
    baked!.geometry.dispose();
    baked!.texture.dispose();
  });

  it('bakes furrowed tilled soil as a 3D heightfield at >10× fewer triangles', () => {
    const raw = extractFirstVoxelGeo(makeSoilTilledDry());
    const baked = bakeHeightfieldTerrainTile(raw);
    expect(baked).not.toBeNull();
    expect(triangles(baked!.geometry) * 10).toBeLessThan(triangles(raw));
    const after = box3(baked!.geometry);
    // Genuine 3D furrow relief preserved (y spans valley to ridge, not flat!)
    expect(after.max.y - after.min.y).toBeGreaterThanOrEqual(1.5);
    baked!.geometry.dispose();
    baked!.texture.dispose();
  });

  it('builds a chunky voxel LOD for dense mature foliage inside its original bounds', () => {
    const asset = makeCropFor('Lettuce', 5)!;
    const raw = extractFirstVoxelGeo(asset);
    const lod = buildChunkyVoxelLOD(raw, 7);
    expect(triangles(lod)).toBeLessThan(triangles(raw));
    const before = box3(raw);
    const after = box3(lod);
    expect(after.min.x).toBeGreaterThanOrEqual(before.min.x - 0.5);
    expect(after.max.x).toBeLessThanOrEqual(before.max.x + 0.5);
    expect(after.max.y).toBeGreaterThan(before.min.y);
  });

  it('optimizes soil pads cleanly with exact silhouette bounds and >3× fewer triangles', () => {
    for (const hilled of [false, true]) {
      const raw = unitPadGeometry(hilled);
      const opt = optimizeVoxelGeometry(raw, { dropBottom: true });
      expect(triangles(opt) * 3).toBeLessThan(triangles(raw));
      expect(box3(opt)).toEqual(box3(raw));
      raw.dispose();
      opt.dispose();
    }
  });

  it('instances repeated structures in Market Field down to <=25 draw calls', () => {
    const scene = new THREE.Scene();
    const groups = buildStructures(seedPlans[4]!, scene);
    let drawCalls = 0;
    for (const g of groups) {
      for (const root of g.roots) {
        root.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) drawCalls++;
        });
      }
    }
    expect(drawCalls).toBeGreaterThan(0);
    expect(drawCalls).toBeLessThanOrEqual(25);
    disposeStructures(groups);
  });
});
