import * as THREE from 'three';
import type { Environment, GrowingTargetRef, PlanState } from '@/types';
import { growingTargetElevationM } from '@/lib/growingTargets';
import { cellKey, planCols, planRows } from '@/lib/plan';
import type { MovableStructure } from '@/lib/spatialMutations';

const ENCLOSING_SPACE_SLUGS = new Set(['plant-rack', 'grow-bench', 'hydro-channel', 'hydro-raft']);

export type SpatialPickResult = {
  cell: { x: number; y: number; key: string };
  elevationM: number;
  hitPoint: THREE.Vector3;
} & (
  | {
      kind: 'growing-level';
      target: Extract<GrowingTargetRef, { kind: 'growing-level' }>;
      spaceLabel: string;
      levelLabel: string;
    }
  | { kind: 'structure'; structure: MovableStructure }
  | { kind: 'floor' }
);

export function structureBox(
  box: THREE.Box3,
  rect: Pick<MovableStructure, 'worldCenterX' | 'worldCenterZ' | 'widthM' | 'heightM' | 'approxHeightM'>,
  bottom: number,
  paddingY = 0,
) {
  const { worldCenterX: x, worldCenterZ: z, widthM, heightM, approxHeightM } = rect;
  box.min.set(x - widthM / 2, bottom - paddingY, z - heightM / 2);
  box.max.set(x + widthM / 2, bottom + approxHeightM + paddingY, z + heightM / 2);
  return box;
}

export function pickSpatialTarget(
  ray: THREE.Ray,
  plan: PlanState,
  environment: Environment | null | undefined,
  structures: readonly MovableStructure[],
  activeTarget: GrowingTargetRef,
  baseY: number,
  opts?: { preferFloor?: boolean; skipStructures?: boolean },
): SpatialPickResult | null {
  const cols = planCols(plan);
  const rows = planRows(plan);
  if (!(plan.cellM > 0 && cols > 0 && rows > 0)) return null;
  const point = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  function atHeight(elevationM: number) {
    plane.constant = -(baseY + elevationM);
    return ray.direction.y !== 0 && ray.intersectPlane(plane, point);
  }
  function cellAtHit() {
    const u = point.x + plan.widthM / 2;
    const v = point.z + plan.heightM / 2;
    if (u < 0 || v < 0 || u > plan.widthM || v > plan.heightM) return null;
    const x = Math.min(cols - 1, Math.floor(u / plan.cellM));
    const y = Math.min(rows - 1, Math.floor(v / plan.cellM));
    return { x, y, key: cellKey(x, y) };
  }

  let best: SpatialPickResult | null = null;
  let bestLevelSpace: { x: number; y: number; widthM: number; depthM: number } | null = null;
  let bestLevelElevationM = -Infinity;
  let nearest = Infinity;
  for (const space of environment?.layout?.growingSpaces ?? []) {
    for (const level of space.levels) {
      const { elevationM } = level;
      if (elevationM <= 0.01 || !atHeight(elevationM)) continue;
      const dx = point.x + plan.widthM / 2 - space.x;
      const dz = point.z + plan.heightM / 2 - space.y;
      if (dx < 0 || dz < 0 || dx > space.widthM || dz > space.depthM) continue;
      const distance = point.distanceToSquared(ray.origin);
      const cell = cellAtHit();
      if (!cell || distance >= nearest) continue;
      nearest = distance;
      bestLevelSpace = space;
      bestLevelElevationM = elevationM;
      best = {
        kind: 'growing-level', cell, elevationM, hitPoint: point.clone(),
        target: { kind: 'growing-level', growingSpaceId: space.id, levelId: level.id },
        spaceLabel: space.label, levelLabel: level.label,
      };
    }
  }

  if (!opts?.skipStructures && !opts?.preferFloor) {
    const box = new THREE.Box3();
    for (const structure of structures) {
      // Keep growing-level priority over its own enclosing rack/bench footprint,
      // while allowing nearer foreground structures or elevated fixtures above
      // the picked deck (e.g. overhead LED bars, wall HVAC) to be selected.
      const overlapsBestLevelSpace =
        bestLevelSpace !== null &&
        structure.xM < bestLevelSpace.x + bestLevelSpace.widthM &&
        structure.xM + structure.widthM > bestLevelSpace.x &&
        structure.yM < bestLevelSpace.y + bestLevelSpace.depthM &&
        structure.yM + structure.heightM > bestLevelSpace.y;
      const isAboveBestLevel =
        structure.kind === 'equipment-instance' &&
        !ENCLOSING_SPACE_SLUGS.has(structure.slug) &&
        structure.elevationM > bestLevelElevationM + 0.01;
      if (overlapsBestLevelSpace && !isAboveBestLevel) {
        continue;
      }
      const { elevationM, bounds } = structure;
      if (!ray.intersectBox(structureBox(box, structure, baseY + elevationM), point)) continue;
      const distance = point.distanceToSquared(ray.origin);
      if (distance >= nearest) continue;
      const hitU = point.x + plan.widthM / 2;
      const hitV = point.z + plan.heightM / 2;
      if (hitU < -1e-4 || hitV < -1e-4 || hitU > plan.widthM + 1e-4 || hitV > plan.heightM + 1e-4) continue;
      // Clamp boundary hits (including east/south faces and float epsilons) to occupied cells.
      const minCx = THREE.MathUtils.clamp(bounds.minCx, 0, cols - 1);
      const maxCx = THREE.MathUtils.clamp(bounds.maxCx, minCx, cols - 1);
      const minCz = THREE.MathUtils.clamp(bounds.minCz, 0, rows - 1);
      const maxCz = THREE.MathUtils.clamp(bounds.maxCz, minCz, rows - 1);
      const x = THREE.MathUtils.clamp(Math.floor(hitU / plan.cellM), minCx, maxCx);
      const y = THREE.MathUtils.clamp(Math.floor(hitV / plan.cellM), minCz, maxCz);
      nearest = distance;
      best = {
        kind: 'structure', structure, elevationM, hitPoint: point.clone(),
        cell: { x, y, key: cellKey(x, y) },
      };
    }
  }
  if (best) return best;
  const elevationM = growingTargetElevationM(environment, activeTarget) ?? 0;
  const cell = atHeight(elevationM) && cellAtHit();
  return cell ? { kind: 'floor', cell, elevationM, hitPoint: point.clone() } : null;
}
