/**
 * World animals — ambient creature life built from photoreal sculpted 3D
 * creature rigs (src/three/realAnimals.ts).
 *
 * Spawn rules (kept modest, ≤ ~16 active creatures):
 *  - chicken-coop cell → 3 hens + 1 rooster wandering around the coop
 *  - beehive cell      → 3 bees orbiting the hive
 *  - pond region       → 2 ducks paddling near the water
 *  - planted cells     → up to 4 butterflies drifting over the crops
 *  - barn cell         → grazing livestock: cow + pig + sheep
 *
 * Each creature is a FRESH builder instance (the rig stores live Object3D refs
 * in `userData.rig`, so clones are not safe) with its part-rig driven by
 * `tick(obj, t)` every frame; this module owns placement and locomotion
 * (wander / orbit).
 *
 * Every creature is normalized via bounding-box measurement to real-world
 * metric targets. Spawn positions are deterministic (seeded RNG) so rebuilds
 * are stable.
 */
import * as THREE from 'three';
import type { ArchetypeId, PlanState } from '@/types';
import { parseKey } from '@/lib/plan';
import { rng } from '@/creative/voxel';
import { INGROUND_BED_SOIL_LIFT_M, outdoorGradeY, RAISED_BED_SOIL_LIFT_M } from '@/three/pbrAssets';
import { waterSurfaceLayout } from '@/three/water';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';
import {
  buildRealHen, tickRealHen,
  buildRealRooster, tickRealRooster,
  buildRealCow, tickRealCow,
  buildRealPig, tickRealPig,
  buildRealSheep, tickRealSheep,
  buildRealDuck, tickRealDuck,
  buildRealBee, tickRealBee,
  buildRealButterfly, tickRealButterfly,
} from '@/three/realAnimals';

export interface AnimalSystem {
  rand: () => number;
  creatures: Creature[];
  /** Running animation clock in seconds. */
  t: number;
  /** Optional sloped outdoor terrain field for ground-clamped wandering. */
  terrainField?: TerrainElevationField;
  /** Base outdoor grade elevation used when clamping wandering creatures. */
  baseGroundY?: number;
}

type CreatureKind = 'hen' | 'rooster' | 'cow' | 'pig' | 'sheep' | 'duck' | 'bee' | 'butterfly';

export interface Creature {
  kind: CreatureKind;
  obj: THREE.Object3D;
  tick: (obj: THREE.Object3D, t: number, gait?: number, weight?: number) => void;
  anchor: THREE.Vector3;
  // Wander state (ground creatures)
  wanderTarget: THREE.Vector3;
  wanderTimer: number;
  gait: number;
  // Orbit state (bees/butterflies)
  phase: number;
  speed: number;
  radius: number;
}

const KIND_BUILDERS: Record<CreatureKind, (variant: number) => THREE.Group> = {
  hen: buildRealHen,
  rooster: () => buildRealRooster(),
  cow: () => buildRealCow(),
  pig: () => buildRealPig(),
  sheep: () => buildRealSheep(),
  duck: buildRealDuck,
  bee: () => buildRealBee(),
  butterfly: buildRealButterfly,
};

const KIND_TICKS: Record<CreatureKind, Creature['tick']> = {
  hen: tickRealHen,
  rooster: tickRealRooster,
  cow: tickRealCow,
  pig: tickRealPig,
  sheep: tickRealSheep,
  duck: tickRealDuck,
  bee: tickRealBee,
  butterfly: tickRealButterfly,
};

/**
 * Real-world target sizes (metres): height for ground/water creatures, largest
 * wingspan/length dimension for flying insects (`bee`, `butterfly`).
 */
const KIND_HEIGHT_M: Record<CreatureKind, number> = {
  hen: 0.4,
  rooster: 0.55,
  cow: 1.4,
  pig: 0.8,
  sheep: 0.9,
  duck: 0.35,
  bee: 0.07,
  butterfly: 0.13,
};

const MAX_CREATURES = 16;

/** Uniformly rescale `obj` to its real-world metric target size. */
function normalizeCreatureSize(obj: THREE.Object3D, kind: CreatureKind): void {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = box.getSize(new THREE.Vector3());
  const ref =
    kind === 'bee' || kind === 'butterfly'
      ? Math.max(size.x, size.y, size.z, 1e-6)
      : Math.max(size.y, 1e-6);
  obj.scale.multiplyScalar(KIND_HEIGHT_M[kind] / ref);
  obj.updateMatrixWorld(true);
}

function makeCreature(kind: CreatureKind, variant: number): Creature {
  const obj = KIND_BUILDERS[kind](variant);
  normalizeCreatureSize(obj, kind);
  return {
    kind,
    obj,
    tick: KIND_TICKS[kind],
    anchor: new THREE.Vector3(),
    wanderTarget: new THREE.Vector3(),
    wanderTimer: 0,
    gait: 0,
    phase: 0,
    speed: 0,
    radius: 0,
  };
}

function spawn(
  system: AnimalSystem,
  kind: CreatureKind,
  x: number,
  y: number,
  z: number,
  scene: THREE.Scene,
  rand: () => number,
  variant = 0,
): void {
  if (system.creatures.length >= MAX_CREATURES) return;
  const c = makeCreature(kind, variant);
  c.obj.position.set(x, y, z);
  c.anchor.set(x, y, z);
  c.wanderTarget.set(x, y, z);
  c.wanderTimer = 1 + rand() * 2;
  c.phase = rand() * Math.PI * 2;
  c.speed = 0.5 + rand();
  c.radius = 0.2 + rand() * 0.4;
  scene.add(c.obj);
  system.creatures.push(c);
}

/**
 * Group cells matching `slug` into deterministic 4-connected regions so large
 * painted footprints (e.g. an 80-cell coop or 24-cell beehive pad) spawn one
 * flock/swarm per structure instead of one per cell.
 */
function findRegions(plan: PlanState, targetSlug: string): string[][] {
  const keys = Object.entries(plan.ground)
    .filter(([, slug]) => slug === targetSlug)
    .map(([k]) => k)
    .sort();
  const remaining = new Set(keys);
  const regions: string[][] = [];
  for (const anchor of keys) {
    if (!remaining.has(anchor)) continue;
    remaining.delete(anchor);
    const region: string[] = [];
    const queue: string[] = [anchor];
    while (queue.length > 0) {
      const key = queue.pop() as string;
      region.push(key);
      const [cx, cz] = parseKey(key);
      for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]]) {
        const nk = `${nx},${nz}`;
        if (remaining.has(nk)) {
          remaining.delete(nk);
          queue.push(nk);
        }
      }
    }
    regions.push(region.sort());
  }
  return regions.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// ---------------------------------------------------------------------------
// Build / update / dispose
// ---------------------------------------------------------------------------

export function buildAnimals(
  plan: PlanState,
  scene: THREE.Scene,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
  archetypeId?: ArchetypeId | null,
): AnimalSystem {
  const rand = rng(20260824); // deterministic spawns and wandering
  const isOutdoor = (plan.surface ?? 'outdoor') === 'outdoor';
  const isSloped = isOutdoor && terrainField.isSloped;
  const groundY = isOutdoor ? outdoorGradeY(plan.cellM) : 0;
  const duckY = isOutdoor ? waterSurfaceLayout(plan.cellM).baseY : 0.02;
  const terrainOffAt = (x: number, z: number): number => (isSloped ? terrainField.offsetAt(x, z) : 0);
  const system: AnimalSystem = {
    creatures: [],
    t: 0,
    rand,
    ...(isSloped ? { terrainField, baseGroundY: groundY } : {}),
  };
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const jitter = (amount: number): number => (rand() - 0.5) * amount;
  const cellCenter = (key: string): [number, number] => {
    const [cx, cz] = parseKey(key);
    return [cx * plan.cellM + plan.cellM / 2 + offsetX, cz * plan.cellM + plan.cellM / 2 + offsetZ];
  };
  const regionCenter = (region: string[]): [number, number] => {
    let sx = 0;
    let sz = 0;
    for (const key of region) {
      const [cx, cz] = cellCenter(key);
      sx += cx;
      sz += cz;
    }
    return [sx / region.length, sz / region.length];
  };

  // Chickens around coops (one flock per contiguous coop region).
  let henIdx = 0;
  for (const region of findRegions(plan, 'chicken-coop')) {
    const [wx, wz] = regionCenter(region);
    const rx = wx + 0.15;
    const rz = wz - 0.1;
    spawn(system, 'rooster', rx, groundY + terrainOffAt(rx, rz), rz, scene, rand);
    for (let i = 0; i < 3; i++) {
      const hx = wx + jitter(0.5);
      const hz = wz + jitter(0.5);
      spawn(system, 'hen', hx, groundY + terrainOffAt(hx, hz), hz, scene, rand, henIdx++);
    }
  }

  // Bees orbiting hives (one swarm per contiguous hive region).
  for (const region of findRegions(plan, 'beehive')) {
    const [wx, wz] = regionCenter(region);
    for (let i = 0; i < 3; i++) {
      const bx = wx + jitter(0.4);
      const bz = wz + jitter(0.4);
      spawn(system, 'bee', bx, groundY + terrainOffAt(bx, bz) + 0.25 + rand() * 0.25, bz, scene, rand);
    }
  }

  // Ducks at pond edges (ponds are contiguous regions; one pair on the
  // middle cell of the first region keeps placement deterministic).
  // Commercial biosecure aquaculture ponds exclude ducks via overhead bird netting.
  const pondKeys = Object.entries(plan.ground)
    .filter(([, slug]) => slug === 'pond')
    .map(([k]) => k)
    .sort(); // stable order regardless of key insertion order
  if (pondKeys.length > 0 && archetypeId !== 'aquaculture-pond') {
    const [px, pz] = cellCenter(pondKeys[Math.floor(pondKeys.length / 2)]);
    const dOff = terrainOffAt(px, pz);
    spawn(system, 'duck', px + 0.1, duckY + dOff, pz, scene, rand, 0);
    spawn(system, 'duck', px - 0.12, duckY + dOff, pz + 0.08, scene, rand, 1);
  }

  // Livestock around barns.
  let barnSeen = false;
  for (const [key, slug] of Object.entries(plan.ground)) {
    if (slug !== 'barn' || barnSeen) continue;
    barnSeen = true;
    const [wx, wz] = cellCenter(key);
    const cx = wx + jitter(0.6);
    const cz = wz + 0.3;
    spawn(system, 'cow', cx, groundY + terrainOffAt(cx, cz), cz, scene, rand);
    const px = wx - 0.3;
    const pz = wz - 0.2;
    spawn(system, 'pig', px, groundY + terrainOffAt(px, pz), pz, scene, rand);
    const sx = wx + 0.2;
    const sz = wz - 0.4;
    spawn(system, 'sheep', sx, groundY + terrainOffAt(sx, sz), sz, scene, rand);
  }

  // Butterflies over planted cells — strictly outdoors or glazed sunlit tunnels,
  // never inside sealed indoor tents, grow rooms, or vertical warehouses.
  const surface = plan.surface ?? 'outdoor';
  const allowButterflies = isOutdoor || surface === 'greenhouse' || surface === 'hoophouse';
  const plantKeys = allowButterflies ? Object.keys(plan.planting) : [];
  if (plantKeys.length > 0) {
    const count = Math.min(4, plantKeys.length);
    for (let i = 0; i < count; i++) {
      const pKey = plantKeys[(i * 7) % plantKeys.length]!;
      const [bx, bz] = cellCenter(pKey);
      const cellSlug = plan.ground[pKey];
      const bedLift = !isOutdoor
        ? 0
        : cellSlug === 'raised-bed'
          ? RAISED_BED_SOIL_LIFT_M
          : cellSlug === 'inground-bed'
            ? INGROUND_BED_SOIL_LIFT_M
            : 0;
      spawn(system, 'butterfly', bx, groundY + terrainOffAt(bx, bz) + bedLift + 0.35 + rand() * 0.3, bz, scene, rand, i);
    }
  }

  return system;
}

export function updateAnimals(system: AnimalSystem, dt: number): void {
  system.t += dt;
  const t = system.t;

  for (const c of system.creatures) {
    // Per-part idle animation offset by each creature's phase so flocks move naturally.
    if (c.kind === 'bee' || c.kind === 'butterfly') c.tick(c.obj, t + c.phase);

    if (c.kind === 'bee') {
      // Orbit the hive like a swarm member.
      c.phase += dt * (1.5 + c.speed);
      const r = c.radius + Math.sin(c.phase * 0.7) * 0.1;
      c.obj.position.x = c.anchor.x + Math.cos(c.phase) * r;
      c.obj.position.z = c.anchor.z + Math.sin(c.phase * 1.3) * r;
      c.obj.position.y = c.anchor.y + Math.sin(c.phase * 2.1) * 0.08;
      c.obj.rotation.y += dt * 2;
      continue;
    }

    if (c.kind === 'butterfly') {
      // Drift in lazy loops over the crops.
      c.phase += dt * c.speed;
      c.obj.position.x = c.anchor.x + Math.cos(c.phase) * c.radius;
      c.obj.position.z = c.anchor.z + Math.sin(c.phase * 0.7) * c.radius;
      c.obj.position.y = c.anchor.y + Math.sin(c.phase * 1.5) * 0.12;
      c.obj.rotation.y += dt * 0.5;
      continue;
    }

    // Ground creatures: bounded wander around their anchor cell, facing travel.
    c.wanderTimer -= dt;
    if (c.wanderTimer <= 0) {
      c.wanderTarget.set(
        c.anchor.x + (system.rand() - 0.5) * 0.8,
        c.obj.position.y,
        c.anchor.z + (system.rand() - 0.5) * 0.8,
      );
      c.wanderTimer = 2 + system.rand() * 3;
    }
    const dx = c.wanderTarget.x - c.obj.position.x;
    const dz = c.wanderTarget.z - c.obj.position.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0.001) {
      const delta = Math.atan2(dx, dz) - c.obj.rotation.y;
      c.obj.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-6 * dt));
    }
    const fraction = 1 - Math.exp(-0.5 * dt);
    c.obj.position.x += dx * fraction;
    c.obj.position.z += dz * fraction;
    if (system.terrainField?.isSloped && c.kind !== 'duck') {
      c.obj.position.y = (system.baseGroundY ?? 0) + system.terrainField.offsetAt(c.obj.position.x, c.obj.position.z);
    }
    const travel = distance * fraction;
    c.gait += travel * 2 * Math.PI / (KIND_HEIGHT_M[c.kind] * 0.65);
    const weight = THREE.MathUtils.smoothstep(dt > 0 ? travel / dt : 0, 0.005, 0.09);
    c.tick(c.obj, t + c.phase, c.gait, weight);
  }
}

/**
 * Pollinator flock presence fractions (0..1 each). Run mode wires
 * SimState.creatures ÷ flowering capacity through here; full/legacy presence
 * is `{ bees01: 1, butterflies01: 1 }` (what buildAnimals spawns by default).
 */
export interface FaunaPresence {
  bees01: number;
  butterflies01: number;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/**
 * Modulate pollinator flock presence WITHOUT rebuilding anything: of each
 * flock's spawned members (stable spawn order), the first
 * round(fraction × count) stay visible and the rest are hidden via
 * `obj.visible` — the renderer skips hidden objects, so hiding REDUCES the
 * draw count. Zero allocations, no geometry/material changes; safe to call
 * per sim-day (day-keyed — never per frame). A 1-member flock degrades to
 * on/off (any fraction ≥ 0.5 shows it). Hidden creatures keep ticking (≤16
 * total) so re-showing them is seamless. Other species are untouched.
 */
export function setFaunaPresence(system: AnimalSystem, presence: FaunaPresence): void {
  let beeTotal = 0;
  let butterflyTotal = 0;
  for (const c of system.creatures) {
    if (c.kind === 'bee') beeTotal++;
    else if (c.kind === 'butterfly') butterflyTotal++;
  }
  const beesVisible = Math.round(clamp01(presence.bees01) * beeTotal);
  const butterfliesVisible = Math.round(clamp01(presence.butterflies01) * butterflyTotal);
  let beeIdx = 0;
  let butterflyIdx = 0;
  for (const c of system.creatures) {
    if (c.kind === 'bee') {
      c.obj.visible = beeIdx < beesVisible;
      beeIdx++;
    } else if (c.kind === 'butterfly') {
      c.obj.visible = butterflyIdx < butterfliesVisible;
      butterflyIdx++;
    }
  }
}

export function disposeAnimals(system: AnimalSystem): void {
  // Release creature-owned geometries (deduplicated) while preserving
  // module-cached shared PBR materials (`userData.shared === true`).
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();

  for (const c of system.creatures) {
    c.obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      if (mesh.geometry && !mesh.geometry.userData?.shared && !disposedGeos.has(mesh.geometry)) {
        disposedGeos.add(mesh.geometry);
        mesh.geometry.dispose();
      }
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat && !mat.userData?.shared && !disposedMats.has(mat)) {
          disposedMats.add(mat);
          mat.dispose();
        }
      }
    });
    c.obj.removeFromParent();
  }
  system.creatures.length = 0;
}
