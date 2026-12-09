/**
 * Enclosure shells keyed by growing-world archetype — the visual "you are
 * inside" read for protected structures, rooms and indoor farm shells.
 *
 * Thin runtime adapter over the creative environment kit
 * (src/creative/environments/shells.ts): the makers own all the geometry
 * (glow reads included — tent/indoor/warehouse carry unlit LED strips, so no
 * legacy light-bar code remains here; sky.ts keeps owning THE light).
 * Makers return fresh meshes in 10 cm voxels, centered at origin in XZ with
 * ground at y=0. The runtime root scales those voxels to world meters so the
 * shell matches the floor grid and camera bounds.
 *
 * MODULE-SCOPE CACHE (red-team): the World3D planVersion effect calls
 * buildShell on EVERY brush dab, and a shell is a ~10k-voxel merged geometry.
 * One cached shell keyed (surface archetype, widthM, depthM, usableHeightM):
 * a cache hit whose root is
 * already attached to the scene is a no-op (callers need not pre-dispose); a
 * key change (or a surface with no shell) frees the old root and builds fresh.
 * disposeShell only DETACHES the cache-owned root — any shell the cache no
 * longer backs is fully freed; releaseShellCache() frees the cached shell on
 * view unmount, so GPU memory stays bounded to one shell while mounted and
 * zero after.
 */
import * as THREE from 'three';
import { archetypes, ARCHETYPE_FOR_SURFACE, LEGACY_SURFACE_FOR_ARCHETYPE } from '@/creative/archetypes';
import type { ArchetypeId, EnvironmentArchetype, PlanState, PlanSurface } from '@/types';
import {
  makeTentShell,
  makeIndoorShell,
  makeGreenhouseShell,
  makeHoophouseShell,
  makeWarehouseShell,
  makeContainerShell,
  makeColdFrameShell,
  type ShellSpec,
} from '@/creative/environments/shells';
import { optimizeVoxelGeometry } from '@/three/voxelOptimize';
import { upgradeVoxelMaterial } from '@/three/materials';

export interface ShellGroup {
  root: THREE.Group;
  surface: PlanSurface;
  archetype: ArchetypeId;
}

/**
 * Optional build context. `usableHeightM` is the saved environment layout
 * height (environment.layout.usableHeightM); shells built from it match the
 * planning/climate record instead of the fixed construction defaults.
 */
export interface ShellBuildContext {
  usableHeightM?: number;
}

const SHELL_MAKERS: Partial<Record<EnvironmentArchetype['shell'], (spec: ShellSpec) => THREE.Object3D>> = {
  greenhouse: makeGreenhouseShell,
  hoophouse: makeHoophouseShell,
  'cold-frame': makeColdFrameShell,
  tent: makeTentShell,
  room: makeIndoorShell,
  warehouse: makeWarehouseShell,
  container: makeContainerShell,
};

// --- module-scope cache (single entry) ----------------------------------------

interface CachedShell {
  key: string;
  group: ShellGroup;
}

let cachedShell: CachedShell | null = null;

function shellKey(archetype: ArchetypeId, widthM: number, depthM: number, usableHeightM?: number): string {
  // Heights round to the makers' 10 cm voxel resolution; non-finite or
  // non-positive values collapse to the default-height key (the makers
  // ignore them, so both build identical geometry).
  const heightKey = typeof usableHeightM === 'number' && Number.isFinite(usableHeightM) && usableHeightM > 0
    ? Math.round(usableHeightM * 10) / 10
    : 'default';
  return `${archetype}|${widthM}|${depthM}|${heightKey}`;
}

function hasOwn(object: object, key: PropertyKey): boolean {
  return Object.prototype.hasOwnProperty.call(object, key);
}

/** Free every geometry/material under the group (the makers never share any). */
function freeGroup(group: ShellGroup): void {
  group.root.removeFromParent();
  group.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((mesh as unknown as { isMesh?: boolean }).isMesh) {
      mesh.geometry.dispose();
    }
  });
  const mats = new Set<THREE.Material>();
  group.root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if ((mesh as unknown as { isMesh?: boolean }).isMesh) {
      const m = mesh.material as THREE.Material | THREE.Material[];
      if (Array.isArray(m)) m.forEach((x) => mats.add(x));
      else if (m) mats.add(m);
    }
  });
  for (const m of mats) m.dispose();
}

export function buildShell(
  plan: PlanState,
  scene: THREE.Scene,
  targetArchetype?: ArchetypeId | null,
  context?: ShellBuildContext,
): ShellGroup | null {
  const surface = plan.surface ?? 'outdoor';
  const archetype = targetArchetype && hasOwn(archetypes, targetArchetype)
    ? targetArchetype
    : hasOwn(ARCHETYPE_FOR_SURFACE, surface)
      ? ARCHETYPE_FOR_SURFACE[surface]
      : 'open-field';
  const shell = archetypes[archetype].shell;
  const maker = hasOwn(SHELL_MAKERS, shell) ? SHELL_MAKERS[shell] : undefined;
  if (!maker) {
    // No shell for this surface (outdoor): release the cached shell so
    // switching canvases doesn't strand one in GPU memory.
    if (cachedShell) {
      freeGroup(cachedShell.group);
      cachedShell = null;
    }
    return null;
  }

  const key = shellKey(archetype, plan.widthM, plan.heightM, context?.usableHeightM);
  if (cachedShell && cachedShell.key === key) {
    // Idempotent: an already-attached root returns immediately (no re-add), so
    // callers can buildShell on every plan change without pre-disposing.
    if (cachedShell.group.root.parent !== scene) scene.add(cachedShell.group.root);
    return cachedShell.group;
  }

  if (cachedShell) {
    freeGroup(cachedShell.group);
    cachedShell = null;
  }

  // NaN/zero/negative dims would poison the cache key and the makers — bail
  // WITHOUT caching so a later good plan rebuilds cleanly.
  if (!Number.isFinite(plan.widthM) || !Number.isFinite(plan.heightM) || plan.widthM <= 0 || plan.heightM <= 0) {
    return null;
  }

  const root = new THREE.Group();
  root.name = `shell:${archetype}`;
  root.scale.setScalar(0.1);
  const built = maker({ widthM: plan.widthM, depthM: plan.heightM, heightM: context?.usableHeightM });
  // Lossless hidden-face culling + 2D greedy quad meshing + baked corner AO on
  // opaque shell walls, plus PBR material contrast (gleaming glass panes,
  // brushed steel/concrete structure, HDR-boosted glowing LED bars for Bloom).
  const shellRole = shell === 'tent' ? 'mylar' : 'shell';
  built.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const mat = mesh.material as THREE.Material;
    if (mat && !mat.transparent && !(mat instanceof THREE.MeshBasicMaterial) && mesh.geometry.getAttribute('color')) {
      const opt = optimizeVoxelGeometry(mesh.geometry, { bakeAO: true });
      if (opt !== mesh.geometry) {
        mesh.geometry.dispose();
        mesh.geometry = opt;
      }
    }
    if (mat && !Array.isArray(mat)) {
      const upgraded = upgradeVoxelMaterial(mat, shellRole);
      if (upgraded !== mat) {
        mat.dispose();
        mesh.material = upgraded;
      }
    }
  });
  root.add(built);
  scene.add(root);

  const group: ShellGroup = {
    root,
    surface: hasOwn(LEGACY_SURFACE_FOR_ARCHETYPE, archetype) ? LEGACY_SURFACE_FOR_ARCHETYPE[archetype] : 'outdoor',
    archetype,
  };
  cachedShell = { key, group };
  return group;
}

export function disposeShell(shell: ShellGroup | null): void {
  if (!shell) return;
  shell.root.removeFromParent();
  // The module cache still owns this shell (same key may be rebuilt on the
  // very next plan change) — keep its resources; everything else is fully freed.
  if (cachedShell && cachedShell.group === shell) return;
  freeGroup(shell);
}

/**
 * Fully free the cached shell, if any (World3D unmount). disposeShell alone
 * keeps cache-owned GPU resources alive for the next plan change — this is
 * the bounded-teardown half of that bargain.
 */
export function releaseShellCache(): void {
  if (cachedShell) {
    freeGroup(cachedShell.group);
    cachedShell = null;
  }
}
