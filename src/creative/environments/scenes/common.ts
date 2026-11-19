/**
 * Scene composition helpers shared by the lane-E diorama builders.
 * Positions are in VOXELS (1 voxel = 10 cm).
 */
import * as THREE from 'three';

/** top face of a 2-step diorama floor plate (see makeFloorPlate) */
export const FLOOR_Y = 1.85;

export function compose(): { g: THREE.Group; put: (o: THREE.Object3D | null, x: number, y: number, z: number, ry?: number) => void } {
  const g = new THREE.Group();
  const put = (o: THREE.Object3D | null, x: number, y: number, z: number, ry = 0): void => {
    if (!o) return;
    o.position.set(x, y, z);
    if (ry) o.rotation.y = ry;
    g.add(o);
  };
  return { g, put };
}
