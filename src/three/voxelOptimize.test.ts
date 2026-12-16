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
  enhanceFoliageGeometry,
  optimizeVoxelGeometry,
} from '@/three/voxelOptimize';
import { buildStructures, disposeStructures } from '@/three/structures';
import { disposePlants, updatePlantLOD, updatePlants } from '@/three/plants';
import { buildAtmosphere } from '@/three/atmosphere';
import { buildWaterPlanes, disposeWaterPlanes, waterSurfaceLayout } from '@/three/water';
import { upgradeVoxelMaterial } from '@/three/materials';
import { createSky } from '@/three/sky';
import { nextSunPreset, SUN_PRESETS } from '@/components/world/World3D';
import { seedPlans } from '@/data/seed';
import { cropLibrary } from '@/data/crops';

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

  it('enhances hero foliage with unit-length wrapped normals and subtle canopy AO', () => {
    const raw = extractFirstVoxelGeo(makeCropFor('Tomato', 5)!);
    const beforeBox = box3(raw);
    const beforeTris = triangles(raw);
    enhanceFoliageGeometry(raw);

    expect(triangles(raw)).toBe(beforeTris);
    expect(box3(raw)).toEqual(beforeBox);
    const norm = raw.getAttribute('normal');
    let blendedCount = 0;
    for (let i = 0; i < norm.count; i++) {
      const nx = norm.getX(i);
      const ny = norm.getY(i);
      const nz = norm.getZ(i);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 3);
      if (Math.abs(nx) < 0.99 && Math.abs(ny) < 0.99 && Math.abs(nz) < 0.99) blendedCount++;
    }
    expect(blendedCount).toBeGreaterThan(0);
    raw.dispose();
  });

  it('preserves bright fruit chroma and smooth corner AO inside buildChunkyVoxelLOD', () => {
    const raw = extractFirstVoxelGeo(makeCropFor('Tomato', 5)!);
    const lod = buildChunkyVoxelLOD(raw, 7);
    expect(triangles(lod)).toBeLessThan(triangles(raw));
    const col = lod.getAttribute('color');
    let redDominantVerts = 0;
    for (let i = 0; i < col.count; i++) {
      const r = col.getX(i);
      const g = col.getY(i);
      const b = col.getZ(i);
      if (r > g * 1.25 && r > b * 1.25) redDominantVerts++;
    }
    // Red tomatoes must survive voxelization rather than muddying into olive
    expect(redDominantVerts).toBeGreaterThan(0);
    raw.dispose();
    lod.dispose();
  });

  it('promotes nearby plants to hero detail and demotes them back at overview distance', () => {
    const scene = new THREE.Scene();
    const cropById = new Map(cropLibrary.map((c) => [c.id, c]));
    // Omitting currentDate renders all crops at full mature stage (stage 5) so dense
    // canopies exceed the chunky-LOD threshold and activate the near-hero ring.
    const batches = updatePlants([], seedPlans[4]!, cropById, scene, undefined, 'baseline');

    const countHeroInstances = (): number => {
      let total = 0;
      scene.traverse((obj) => {
        const im = obj as THREE.InstancedMesh;
        if (im.isInstancedMesh && obj.name.endsWith(':hero') && obj.visible) total += im.count;
      });
      return total;
    };

    // High overview camera (>11 m above all crops): 0 hero ring instances (0 extra draw cost)
    updatePlantLOD(batches, new THREE.Vector3(0, 45, 45), true);
    expect(countHeroInstances()).toBe(0);

    // Move camera right into a high-density mature crop block: hero ring promotes nearby plants
    const denseBatch = batches.find((b) => b.count > 300)!;
    const sampleCell = denseBatch.cells.values().next().value!;
    updatePlantLOD(batches, new THREE.Vector3(sampleCell.x, sampleCell.y + 1.5, sampleCell.z), true);
    const nearCount = countHeroInstances();
    expect(nearCount).toBeGreaterThan(0);
    expect(nearCount).toBeLessThanOrEqual(120 * batches.length);

    // Pull back to overview again: cleanly demotes all near-ring hero instances
    updatePlantLOD(batches, new THREE.Vector3(0, 50, 50), true);
    expect(countHeroInstances()).toBe(0);

    disposePlants(batches);
  });

  it('bakes 3-neighbor corner AO on concave joints while keeping flat cubes fully greedy-meshed', () => {
    // Convex 3×3×3 cube: zero occluded corners -> still 12 triangles even with bakeAO
    const cube = [];
    for (let x = 0; x < 3; x++)
      for (let y = 0; y < 3; y++)
        for (let z = 0; z < 3; z++) cube.push({ x, y, z, color: 0x808080 });
    const cubeOpt = optimizeVoxelGeometry(buildVoxelGeometry(cube), { bakeAO: true });
    expect(triangles(cubeOpt)).toBe(12);

    // Concave L-corner (base slab + vertical wall): inner floor corner must darken
    const lShape = [
      { x: 0, y: 0, z: 0, color: 0xffffff },
      { x: 1, y: 0, z: 0, color: 0xffffff },
      { x: 0, y: 1, z: 0, color: 0xffffff },
    ];
    const lOpt = optimizeVoxelGeometry(buildVoxelGeometry(lShape), { bakeAO: true });
    const col = lOpt.getAttribute('color');
    let minLuma = Infinity;
    let maxLuma = -Infinity;
    for (let i = 0; i < col.count; i++) {
      const l = col.getX(i);
      if (l < minLuma) minLuma = l;
      if (l > maxLuma) maxLuma = l;
    }
    expect(minLuma).toBeLessThan(maxLuma * 0.92);
  });

  it('upgrades matte voxel materials to PBR and boosts HDR glow on opaque LED strips', () => {
    const matte = new THREE.MeshLambertMaterial({ vertexColors: true });
    const metal = upgradeVoxelMaterial(matte, 'metal') as THREE.MeshStandardMaterial;
    expect(metal.isMeshStandardMaterial).toBe(true);
    expect(metal.metalness).toBeGreaterThan(0.3);
    expect(metal.roughness).toBeLessThan(0.5);

    const glassSrc = new THREE.MeshLambertMaterial({ color: 0xaad8f0, transparent: true, opacity: 0.4 });
    const glass = upgradeVoxelMaterial(glassSrc, 'glass') as THREE.MeshStandardMaterial;
    expect(glass.isMeshStandardMaterial).toBe(true);
    expect(glass.roughness).toBeLessThan(0.2);

    const ledSrc = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const led = upgradeVoxelMaterial(ledSrc, 'shell') as THREE.MeshBasicMaterial;
    expect(led.isMeshBasicMaterial).toBe(true);
    expect(led.color.r).toBeGreaterThan(1.1);
    expect(led.toneMapped).toBe(false);
  });

  it('builds and disposes living atmosphere cleanly for both outdoor and sealed warehouse worlds', () => {
    for (const farmId of [1, 9]) {
      const scene = new THREE.Scene();
      const sky = createSky(scene);
      const plan = seedPlans[farmId]!;
      const atm = buildAtmosphere(plan, scene, 3.6);
      const names = new Set<string>();
      atm.root.traverse((o) => { if (o.name) names.add(o.name); });
      if (farmId === 1) {
        expect(names.has('CountrysideTerrain')).toBe(true);
        expect(names.has('CountrysideTrees')).toBe(true);
        expect(names.has('DuskLanterns')).toBe(true);
        // Verify CountrysideTerrain faces strictly upward (+Y normals, never back-face culled)
        const terrain = atm.root.getObjectByName('CountrysideTerrain') as THREE.Mesh;
        const norm = terrain.geometry.getAttribute('normal');
        let avgNy = 0;
        for (let i = 0; i < norm.count; i++) avgNy += norm.getY(i);
        expect(avgNy / norm.count).toBeGreaterThan(0.8);
      } else {
        expect(names.has('InteriorLightShafts')).toBe(true);
        expect(names.has('InteriorFloorPools')).toBe(true);
      }
      expect(names.has('AtmosphereParticles')).toBe(true);
      sky.update(0.92); // dusk/night
      atm.update(12.3, sky.state, plan.surface ?? 'outdoor');
      atm.dispose();
      sky.dispose();
      expect(atm.root.parent).toBeNull();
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

  it('honors explicit surface override in buildAtmosphere when canonical plan strips plan.surface', () => {
    const scene = new THREE.Scene();
    const normalizedWarehouse = { ...seedPlans[9]! };
    delete normalizedWarehouse.surface;
    const atm = buildAtmosphere(normalizedWarehouse, scene, 3.6, 'warehouse');
    const names = new Set<string>();
    atm.root.traverse((o) => { if (o.name) names.add(o.name); });
    expect(names.has('InteriorLightShafts')).toBe(true);
    expect(names.has('InteriorFloorPools')).toBe(true);
    expect(names.has('CountrysideTerrain')).toBe(false);
    expect(names.has('CountrysideTrees')).toBe(false);
    atm.dispose();
  });

  it('preserves hero LOD ownership when a promoted plant changes into an earlier-iterated stage', () => {
    const scene = new THREE.Scene();
    const tomato = cropLibrary.find((c) => c.slug === 'tomato')!;
    const cropById = new Map([[tomato.id, tomato]]);
    const planting: Record<string, number> = {};
    const plantedAt: Record<string, string> = {};
    const progressByCell = new Map<string, number>();

    // First 320 cells at stage 5 (so stage '5' is inserted first in batch.stages),
    // next 320 cells at stage 4 (so stage '4' is visited AFTER stage '5').
    for (let i = 0; i < 640; i++) {
      const col = i % 32;
      const row = Math.floor(i / 32);
      const key = `${col},${row}`;
      planting[key] = tomato.id;
      plantedAt[key] = '2026-05-01';
      progressByCell.set(key, i < 320 ? 1.0 : 0.8);
    }
    const plan = {
      farmId: 1,
      widthM: 8,
      heightM: 5,
      cellM: 0.25,
      allowOutsideBeds: true,
      ground: {},
      planting,
      plantedAt,
      updatedAt: '2026-05-01',
    };

    const batches = updatePlants([], plan, cropById, scene, new Date('2026-05-01'), 'baseline', undefined, {
      progressByCell,
      skipPadReconcile: true,
    });
    const batch = batches[0]!;
    expect([...batch.stages.keys()]).toEqual(['5', '4']);
    const promotedKey = '0,10'; // i=320: initially in stage 4
    const initialCell = batch.cells.get(promotedKey)!;
    expect(initialCell.stage).toBe(4);

    // Promote stage-4 cells around promotedKey into stage 4's hero nearMesh.
    const camPos = new THREE.Vector3(initialCell.x, initialCell.y + 1.0, initialCell.z);
    updatePlantLOD(batches, camPos, true);
    expect(batch.cells.get(promotedKey)!.nearSlot).toBeGreaterThanOrEqual(0);

    // Move promotedKey into stage 5 (which iterates BEFORE stage 4 in batch.stages).
    progressByCell.set(promotedKey, 1.0);
    updatePlants(batches, plan, cropById, scene, new Date('2026-05-01'), 'baseline', undefined, {
      progressByCell,
      skipPadReconcile: true,
    });

    const sm4 = batch.stages.get('4')!;
    const movedCell = batch.cells.get(promotedKey)!;
    expect(movedCell.stage).toBe(5);
    const prevSlotInSm4 = movedCell.slot < sm4.count ? sm4.slotKeys[movedCell.slot] : undefined;
    const prevSm4Pos = new THREE.Vector3();
    if (prevSlotInSm4) {
      const m = new THREE.Matrix4();
      sm4.mesh.getMatrixAt(movedCell.slot, m);
      prevSm4Pos.setFromMatrixPosition(m);
    }

    // Re-run LOD: stage 5 promotes promotedKey first, then stage 4 must NOT demote it
    // or overwrite an unrelated bulk slot inside stage 4's mesh.
    updatePlantLOD(batches, camPos, true);
    expect(movedCell.nearSlot).toBeGreaterThanOrEqual(0);
    if (prevSlotInSm4) {
      const m = new THREE.Matrix4();
      sm4.mesh.getMatrixAt(movedCell.slot, m);
      const afterSm4Pos = new THREE.Vector3().setFromMatrixPosition(m);
      expect(afterSm4Pos.distanceTo(prevSm4Pos)).toBeLessThan(1e-5);
    }

    disposePlants(batches);
  });

  it('keeps animated pond water troughs strictly above the opaque pond body across cell sizes', () => {
    for (const cellM of [0.25, 0.5, 1.0]) {
      const { baseY, maxWaveAmp } = waterSurfaceLayout(cellM);
      const pondBodyTopY = cellM * 0.35;
      const pondGlintTopY = cellM * 0.355;
      const grassTopY = cellM * 0.45;
      expect(baseY - maxWaveAmp).toBeGreaterThan(pondBodyTopY);
      expect(baseY - maxWaveAmp).toBeGreaterThan(pondGlintTopY);
      expect(baseY + maxWaveAmp).toBeLessThan(grassTopY);

      const scene = new THREE.Scene();
      const planes = buildWaterPlanes(
        {
          farmId: 1,
          widthM: cellM * 2,
          heightM: cellM * 2,
          cellM,
          allowOutsideBeds: true,
          ground: { '0,0': 'pond' },
          planting: {},
          updatedAt: '2026-05-01',
        },
        scene,
      );
      expect(planes).toHaveLength(1);
      const m = new THREE.Matrix4();
      planes[0]!.mesh.getMatrixAt(0, m);
      const pos = new THREE.Vector3().setFromMatrixPosition(m);
      expect(pos.y).toBeCloseTo(baseY, 6);
      expect(planes[0]!.material.uniforms.uWaveAmp!.value).toBeCloseTo(maxWaveAmp, 6);
      disposeWaterPlanes(planes);
    }
  });

  it('cycles through every lighting preset including night (0.05) and wraps cleanly', () => {
    let t: number = SUN_PRESETS[0];
    const visited: number[] = [t];
    for (let i = 0; i < SUN_PRESETS.length; i++) {
      t = nextSunPreset(t);
      visited.push(t);
    }
    expect(visited).toEqual([0.28, 0.48, 0.80, 0.89, 0.05, 0.28]);
    // Also advances forward cleanly from non-preset slider positions across midnight.
    expect(nextSunPreset(0.40)).toBe(0.48);
    expect(nextSunPreset(0.95)).toBe(0.05);
  });
});
