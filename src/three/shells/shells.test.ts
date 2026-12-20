import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';

import type { ArchetypeId, PlanState } from '@/types';
import { buildShell, releaseShellCache, updateShellCutaway } from '@/three/shell';
import {
  makeArchAquaponicsHouseShell,
  makeArchColdFrameShell,
  makeArchContainerShell,
  makeArchGarageShell,
  makeArchGreenhouseShell,
  makeArchHoophouseShell,
  makeArchHouseplantZoneShell,
  makeArchIndoorShell,
  makeArchMushroomHouseShell,
  makeArchPassiveSolarGreenhouseShell,
  makeArchShadeHouseShell,
  makeArchShrimpRasShell,
  makeArchTentShell,
  makeArchUrbanTerraceShell,
  makeArchWarehouseShell,
  type ShellCutaway,
  type ShellSpec,
} from '@/three/shells';
import { disposeShellTextureCache, getShellTextures } from '@/three/shellTextures';

const ARCH_CASES: Array<{
  archetype: ArchetypeId;
  maker: (spec: ShellSpec) => THREE.Group;
  widthM: number;
  depthM: number;
  heightM: number;
}> = [
  { archetype: 'grow-tent', maker: makeArchTentShell, widthM: 2.5, depthM: 2.0, heightM: 2.1 },
  { archetype: 'greenhouse-glass', maker: makeArchGreenhouseShell, widthM: 20, depthM: 14, heightM: 2.9 },
  { archetype: 'hoophouse', maker: makeArchHoophouseShell, widthM: 30, depthM: 16, heightM: 3.2 },
  { archetype: 'grow-room', maker: makeArchIndoorShell, widthM: 6, depthM: 4, heightM: 2.6 },
  { archetype: 'warehouse-vertical', maker: makeArchWarehouseShell, widthM: 12, depthM: 10, heightM: 4.0 },
  { archetype: 'container-farm', maker: makeArchContainerShell, widthM: 11.5, depthM: 2.25, heightM: 2.35 },
  { archetype: 'cold-frame', maker: makeArchColdFrameShell, widthM: 2.0, depthM: 1.5, heightM: 0.55 },
  { archetype: 'shrimp-ras', maker: makeArchShrimpRasShell, widthM: 14, depthM: 8, heightM: 3.6 },
  { archetype: 'aquaponics-house', maker: makeArchAquaponicsHouseShell, widthM: 10, depthM: 6, heightM: 3.0 },
  { archetype: 'garage', maker: makeArchGarageShell, widthM: 6, depthM: 5, heightM: 2.8 },
  { archetype: 'mushroom-house', maker: makeArchMushroomHouseShell, widthM: 8, depthM: 5, heightM: 3.0 },
  { archetype: 'shade-house', maker: makeArchShadeHouseShell, widthM: 10, depthM: 6, heightM: 2.8 },
  { archetype: 'passive-solar-greenhouse', maker: makeArchPassiveSolarGreenhouseShell, widthM: 10, depthM: 5, heightM: 3.2 },
  { archetype: 'urban-terrace', maker: makeArchUrbanTerraceShell, widthM: 6, depthM: 4, heightM: 1.3 },
  { archetype: 'houseplant-zone', maker: makeArchHouseplantZoneShell, widthM: 2.5, depthM: 1.5, heightM: 2.2 },
];

const basePlan: PlanState = {
  farmId: 5,
  widthM: 2.5,
  heightM: 2.0,
  cellM: 0.25,
  allowOutsideBeds: false,
  planting: {},
  ground: {},
  updatedAt: '2026-12-12T00:00:00.000Z',
};

afterEach(() => {
  releaseShellCache();
  disposeShellTextureCache();
});

function measureRoot(root: THREE.Object3D): THREE.Vector3 {
  root.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
}

function meshCount(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) count++;
  });
  return count;
}

describe('architectural PBR runtime shells', () => {
  it('safely returns deterministic procedural texture cache in headless Node/Vitest', () => {
    const first = getShellTextures();
    const second = getShellTextures();
    expect(second).toBe(first);
    expect(first).toHaveProperty('mylar');
    expect(first).toHaveProperty('oxfordCanvas');
    expect(first).toHaveProperty('controllerLcd');
    expect(first).toHaveProperty('brick');
    expect(first).toHaveProperty('corrugatedSteel');
    expect(first).toHaveProperty('frpPanel');
    expect(first).toHaveProperty('bugMesh');
  });

  it.each(ARCH_CASES)(
    '$archetype builds deterministically and honors widthM × depthM × heightM bounds',
    ({ archetype, widthM, depthM, heightM }) => {
      const sceneA = new THREE.Scene();
      const shellA = buildShell({ ...basePlan, widthM, heightM: depthM }, sceneA, archetype, { usableHeightM: heightM });
      expect(shellA).not.toBeNull();
      const sizeA = measureRoot(shellA!.root);
      const countA = meshCount(shellA!.root);

      releaseShellCache();

      const sceneB = new THREE.Scene();
      const shellB = buildShell({ ...basePlan, widthM, heightM: depthM }, sceneB, archetype, { usableHeightM: heightM });
      expect(shellB).not.toBeNull();
      const sizeB = measureRoot(shellB!.root);
      const countB = meshCount(shellB!.root);

      // Deterministic rebuild
      expect(countB).toBe(countA);
      expect(sizeB.x).toBeCloseTo(sizeA.x, 5);
      expect(sizeB.y).toBeCloseTo(sizeA.y, 5);
      expect(sizeB.z).toBeCloseTo(sizeA.z, 5);

      // Exact meter-scale contract (root.scale = 0.1 cancelling inner scale = 10)
      expect(shellA!.root.scale.x).toBe(0.1);
      expect(Math.abs(sizeA.x - widthM), `${archetype} width`).toBeLessThan(0.12);
      expect(Math.abs(sizeA.z - depthM), `${archetype} depth`).toBeLessThan(0.12);
      expect(Math.abs(sizeA.y - heightM), `${archetype} height`).toBeLessThan(0.25);
    },
  );

  it.each(ARCH_CASES)(
    '$archetype has ZERO fake floor slabs burying ground.ts or Level 1 at center (0, 0)',
    ({ archetype, widthM, depthM, heightM }) => {
      const shell = buildShell({ ...basePlan, widthM, heightM: depthM }, new THREE.Scene(), archetype, { usableHeightM: heightM });
      expect(shell).not.toBeNull();
      shell!.root.updateMatrixWorld(true);

      const offending: string[] = [];
      const box = new THREE.Box3();
      shell!.root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        box.setFromObject(mesh);
        const spansCenterX = box.min.x <= 0 && box.max.x >= 0;
        const spansCenterZ = box.min.z <= 0 && box.max.z >= 0;
        const inFloorZone = box.max.y > 0.02 && box.min.y < 0.30;
        if (spansCenterX && spansCenterZ && inFloorZone) {
          offending.push(`${mesh.name || 'mesh'} y=[${box.min.y.toFixed(3)},${box.max.y.toFixed(3)}]`);
        }
      });

      expect(offending, `${archetype} center floor obstructions`).toEqual([]);
    },
  );

  it.each(ARCH_CASES)(
    '$archetype toggles 4-wall + roof cutaway cleanly between inside and outside cameras',
    ({ archetype, widthM, depthM, heightM }) => {
      const shell = buildShell({ ...basePlan, widthM, heightM: depthM }, new THREE.Scene(), archetype, { usableHeightM: heightM });
      expect(shell).not.toBeNull();
      const cut = shell!.root.userData.cutaway as ShellCutaway | undefined;
      expect(cut, `${archetype} cutaway metadata`).toBeDefined();
      const frame = shell!.root.children[0]?.getObjectByName('frame');
      expect(frame, `${archetype} structural frame`).toBeDefined();

      // Initially all walls + roof are visible (so Box3 measures full enclosure)
      expect(cut!.wallNorth.visible).toBe(true);
      expect(cut!.wallSouth.visible).toBe(true);
      expect(cut!.wallEast.visible).toBe(true);
      expect(cut!.wallWest.visible).toBe(true);
      expect(cut!.roof.visible).toBe(true);

      // Inside camera: ALL 4 walls + roof stay sealed and visible
      updateShellCutaway(shell, new THREE.Vector3(0, Math.min(heightM * 0.5, 1.2), 0));
      expect(cut!.wallNorth.visible).toBe(true);
      expect(cut!.wallSouth.visible).toBe(true);
      expect(cut!.wallEast.visible).toBe(true);
      expect(cut!.wallWest.visible).toBe(true);
      expect(cut!.roof.visible).toBe(true);
      expect(frame!.visible).toBe(true);

      // Outside front-right (+X, +Z): roof, East, and South hide; North & West remain as backdrop
      updateShellCutaway(shell, new THREE.Vector3(widthM, heightM + 1, depthM));
      expect(cut!.roof.visible).toBe(false);
      expect(cut!.wallEast.visible).toBe(false);
      expect(cut!.wallSouth.visible).toBe(false);
      expect(cut!.wallNorth.visible).toBe(true);
      expect(cut!.wallWest.visible).toBe(true);
      expect(frame!.visible).toBe(true);

      // Outside back-left (-X, -Z): roof, West, and North hide; South & East remain as backdrop
      updateShellCutaway(shell, new THREE.Vector3(-widthM, heightM + 1, -depthM));
      expect(cut!.roof.visible).toBe(false);
      expect(cut!.wallWest.visible).toBe(false);
      expect(cut!.wallNorth.visible).toBe(false);
      expect(cut!.wallEast.visible).toBe(true);
      expect(cut!.wallSouth.visible).toBe(true);
      expect(frame!.visible).toBe(true);
    },
  );

  it('grow tent includes reflective Mylar interior, matte Oxford canvas, HDR LED strips and Controller 69', () => {
    const shell = buildShell({ ...basePlan, widthM: 2.5, heightM: 2.0 }, new THREE.Scene(), 'grow-tent', { usableHeightM: 2.1 });
    expect(shell).not.toBeNull();

    let hasMylar = false;
    let hasCanvas = false;
    let hasHdrLed = false;
    let hasController = false;

    shell!.root.traverse((obj) => {
      if (obj.name === 'controller-69') hasController = true;
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mat = mesh.material;
      if (mat instanceof THREE.MeshStandardMaterial) {
        if (mat.metalness >= 0.50 && mat.roughness <= 0.45) hasMylar = true;
        if (mat.roughness >= 0.85 && mat.metalness <= 0.08) hasCanvas = true;
      }
      if (mat instanceof THREE.MeshBasicMaterial && mat.toneMapped === false && mat.color.r > 1.01) {
        hasHdrLed = true;
      }
    });

    expect(hasMylar, 'reflective metallic Mylar material').toBe(true);
    expect(hasCanvas, 'matte 1680D Oxford canvas material').toBe(true);
    expect(hasHdrLed, 'HDR-emissive LED diode strips').toBe(true);
    expect(hasController, 'Controller 69 exterior climate monitor').toBe(true);
  });

  it('scales cleanly down to tiny 0.5 × 0.5 m test footprints without exploding', () => {
    for (const { archetype } of ARCH_CASES) {
      const shell = buildShell({ ...basePlan, widthM: 0.5, heightM: 0.5 }, new THREE.Scene(), archetype);
      expect(shell, archetype).not.toBeNull();
      const size = measureRoot(shell!.root);
      expect(Number.isFinite(size.x) && Number.isFinite(size.y) && Number.isFinite(size.z)).toBe(true);
      expect(Math.abs(size.x - 0.5), `${archetype} tiny width`).toBeLessThan(0.18);
      expect(Math.abs(size.z - 0.5), `${archetype} tiny depth`).toBeLessThan(0.18);
    }
  });
});
