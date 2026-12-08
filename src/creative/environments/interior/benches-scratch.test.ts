import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { makeBench, makeFloodTable, makeNftBench, makeDwcRaft } from './benches';

/** TEMPORARY builder scratch check (deleted after use) — pins the bounds
 *  windows that registry.test.ts and structures.test.ts enforce indirectly. */
const M = 0.1;

function box(obj: THREE.Object3D): THREE.Box3 {
  return new THREE.Box3().setFromObject(obj);
}

function rotZ(obj: THREE.Object3D, x: number, z: number): THREE.Box3 {
  obj.rotation.y = Math.PI / 2;
  obj.position.set(x, 0, z);
  obj.updateMatrixWorld(true);
  return box(obj);
}

describe('benches scratch bounds', () => {
  it('cedar bench wM=3.4 fits the greenhouse bench window (rotated)', () => {
    const b = rotZ(makeBench({ wM: 3.4 }), -11.5, -9);
    const s = b.getSize(new THREE.Vector3()).multiplyScalar(M);
    expect(s.z).toBeGreaterThanOrEqual(3.2);
    expect(s.z).toBeLessThanOrEqual(3.6);
    expect(s.x).toBeGreaterThanOrEqual(0.55);
    expect(s.x).toBeLessThanOrEqual(0.9);
    expect(b.max.y * M).toBeGreaterThanOrEqual(0.75);
    expect(b.max.y * M).toBeLessThanOrEqual(0.99);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.2);
  });

  it('flood table wM=2.6 fits the grow-room table window', () => {
    const s = box(makeFloodTable({ wM: 2.6 })).getSize(new THREE.Vector3()).multiplyScalar(M);
    expect(s.x).toBeGreaterThanOrEqual(2.4);
    expect(s.x).toBeLessThanOrEqual(2.9);
    expect(s.z).toBeGreaterThanOrEqual(1.0);
    expect(s.z).toBeLessThanOrEqual(1.5);
  });

  it('flood table wM=1.2 fits inside the 2.8 m tent footprint', () => {
    const b = box(makeFloodTable({ wM: 1.2 }));
    const s = b.getSize(new THREE.Vector3()).multiplyScalar(M);
    expect(s.x).toBeLessThan(2.8);
    expect(s.z).toBeLessThan(2.8);
  });

  it('NFT bench wM=3.6 stays inside the nft-gully footprint when rotated at ±7.5', () => {
    for (const x of [-7.5, 7.5]) {
      const b = rotZ(makeNftBench({ wM: 3.6, rows: 3 }), x, 0);
      expect(b.min.x * M).toBeGreaterThanOrEqual(-1.6 - 0.15);
      expect(b.max.x * M).toBeLessThanOrEqual(1.6 + 0.15);
      expect(b.min.z * M).toBeGreaterThanOrEqual(-2.5 - 0.15);
      expect(b.max.z * M).toBeLessThanOrEqual(2.5 + 0.15);
    }
  });

  it('DWC raft 2.8×1.5 stays inside the aquaponics footprint at (9,8)', () => {
    const r = makeDwcRaft({ wM: 2.8, dM: 1.5 });
    r.position.set(9, 1.85, 8);
    r.updateMatrixWorld(true);
    const b = box(r);
    expect(b.min.x * M).toBeGreaterThanOrEqual(-2.5 - 0.15);
    expect(b.max.x * M).toBeLessThanOrEqual(2.5 + 0.15);
    expect(b.min.z * M).toBeGreaterThanOrEqual(-3 - 0.15);
    expect(b.max.z * M).toBeLessThanOrEqual(3 + 0.15);
    expect(b.min.y).toBeGreaterThanOrEqual(-0.2);
  });

  it('planner raft (clean) tops out under 0.3 m and keeps its deck above 0.22 m', () => {
    const clean = makeDwcRaft({ wM: 2.4, dM: 1.2, showPlants: false });
    const b = box(clean);
    expect(b.max.y * M, 'clean raft max y').toBeLessThan(0.3);
    expect(b.max.y * M, 'clean raft deck').toBeGreaterThan(0.22);
    const planted = makeDwcRaft({ wM: 2.4, dM: 1.2, showPlants: true });
    expect(box(planted).max.y * M, 'showcase lettuce above deck').toBeGreaterThan(0.31);
  });

  it('determinism: same call, identical bounds', () => {
    for (const [id, mk] of [
      ['bench', () => makeBench({ wM: 3.4 })],
      ['flood', () => makeFloodTable({ wM: 2.6 })],
      ['nft', () => makeNftBench({ wM: 3.6, rows: 3 })],
      ['dwc', () => makeDwcRaft({ wM: 2.8, dM: 1.5 })],
    ] as Array<[string, () => THREE.Object3D]>) {
      const a = box(mk()).min.toArray();
      const b = box(mk()).min.toArray();
      expect(a, id).toEqual(b);
    }
  });
});
