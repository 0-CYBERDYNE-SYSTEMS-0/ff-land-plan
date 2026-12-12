/**
 * World structures — renders plan.ground asset slugs using the Lane C creative
 * voxel structure builders (src/creative/structures, 1 voxel = 10 cm).
 *
 * Strategy:
 *  - Each structure type's template object is built ONCE (lazily, cached at
 *    module scope). Instances are `Object3D.clone()`s which share the
 *    template's geometry and materials, so cloning is cheap and we never
 *    dispose shared geometry per instance.
 *  - Templates are authored at ~1 m footprints (1 voxel = 10 cm). Each slug
 *    maps to a target world size for its largest horizontal dimension; the
 *    template's bounding box is measured once and scaled uniformly to hit
 *    that target. At cache time each template is RE-CENTRED so its footprint
 *    centre sits at the origin (builders anchor voxels at a corner, e.g. the
 *    polytunnel spans 0..+Z); clones inherit that offset. y is untouched so
 *    instances keep sitting at y=0 base.
 *
 *  - Region merge (audit finding A6): NON-linear slugs emit ONE instance per
 *    CONTIGUOUS REGION of same-slug cells (deterministic BFS flood fill,
 *    anchor = lexicographically-first cell), centred on the region's bounding
 *    box. Before this fix one instance was placed PER CELL, so a painted
 *    footprint rendered dozens–hundreds of overlapping copies (seed farm 1:
 *    64 overlapping sheds). Target sizes for non-linear slugs are DERIVED
 *    from the designer record (`assetLibrary`: Math.max(defaultWM, defaultHM))
 *    as an upper bound, then SHRUNK-TO-FIT the painted region's actual
 *    footprint (floored at 0.5 so tiny paintings stay recognizable) and the
 *    instance centre CLAMPED inside the plot bounds — structures may overlap
 *    paths and beds, but never float off the platform into the void.
 *  - LINEAR slugs (fence, picket-fence, gate, trellis, irrigation-line) KEEP
 *    per-cell placement at connective sizes (~0.5–0.55 m) so adjacent
 *    segments visually tile into continuous runs.
 *  - Instances sit at y=0 base. Linear items get a deterministic hash-based
 *    0/90/180/270° rotation variety; everything else stays axis-aligned.
 *  - `pond` is skipped here entirely: the pond tile (src/creative/terrain/water.ts,
 *    rendered by src/three/ground.ts) already draws depth-tinted water, mud banks
 *    and cattail reeds, so the old procedural rock-ring fallback was removed — it
 *    only cluttered the shoreline. `fruit-tree` renders a dedicated orchard tree.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Environment, PlanState } from '@/types';
import { parseKey } from '@/lib/plan';
import { assetBySlug } from '@/data/assets';
import { entries as structureEntries } from '@/creative/structures/registry';
import { makeGrowLightTierMount, makeGrowBench, makeHydroChannel, makePlantRack } from '@/creative/structures/equipment';
import { makeHydroRaftAsset } from '@/creative/structures/envEquipment';
import { optimizeVoxelGeometry } from '@/three/voxelOptimize';
import { materialRoleForSlug, upgradeVoxelMaterial, type VoxelMaterialRole } from '@/three/materials';

export interface StructureGroup {
  /** Root objects added to the scene (one per linear cell / merged region). */
  roots: THREE.Object3D[];
}

// ---------------------------------------------------------------------------
// Slug → creative maker + world scale mapping
// ---------------------------------------------------------------------------

interface SlugMapping {
  /** Registry entry id in src/creative/structures/registry.ts. */
  entryId: string;
  /**
   * Connective per-cell size in metres — ONLY set for linear slugs, whose
   * segments must overlap slightly to read as one run (~0.5–0.55 m).
   * Non-linear slugs omit it: their target size is derived from the designer
   * record in `assetLibrary` (Math.max(defaultWM, defaultHM)) as an upper
   * bound; instances then shrink to fit the painted region (see
   * buildStructures).
   */
  targetSizeM?: number;
  /**
   * Linear items (fences, gate, trellis, irrigation lines) stay PER CELL so
   * segments visually connect; everything else merges into regions.
   */
  linear?: boolean;
  /** Mount height above the floor (mounted equipment, e.g. LED bars). */
  yOffsetM?: number;
}

const SLUG_MAP: Record<string, SlugMapping> = {
  // Non-linear — one instance per contiguous region, sized from assetLibrary.
  shed:            { entryId: 'shed' },
  greenhouse:      { entryId: 'greenhouse' },
  polytunnel:      { entryId: 'polytunnel' },
  'cold-frame':    { entryId: 'cold-frame' },
  'chicken-coop':  { entryId: 'chicken-coop' },
  barn:            { entryId: 'barn' },
  'hay-bale':      { entryId: 'hay-bale' },
  'crate-stack':   { entryId: 'crate-stack' },
  signpost:        { entryId: 'signpost' },
  scarecrow:       { entryId: 'scarecrow' },
  'compost-bin':   { entryId: 'compost-bin' },
  'rain-barrel':   { entryId: 'rain-barrel' },
  'ibc-tote':      { entryId: 'ibc-tote' },
  'water-tap':     { entryId: 'water-tap' },
  beehive:         { entryId: 'beehive' },
  'grow-tent':     { entryId: 'grow-tent' },
  'fruit-tree':    { entryId: 'fruit-tree' },
  // Equipment — light bars & NFT channels are linear so rows tile; racks,
  // benches, fans and HVAC are one instance per contiguous region.
  'grow-light':    { entryId: 'grow-light', targetSizeM: 0.6, linear: true, yOffsetM: 0.85 },
  'plant-rack':    { entryId: 'plant-rack' },
  'hydro-channel': { entryId: 'hydro-channel', targetSizeM: 0.55, linear: true },
  'clip-fan':      { entryId: 'clip-fan' },
  'hvac-unit':     { entryId: 'hvac-unit' },
  'grow-bench':    { entryId: 'grow-bench' },
  // Environment equipment — one instance per contiguous region (research Part B).
  'fish-tank':     { entryId: 'fish-tank' },
  'hydro-raft':    { entryId: 'hydro-raft' },
  'dehumidifier':  { entryId: 'dehumidifier' },
  'seedling-tray': { entryId: 'seedling-tray' },
  'co2-tank':      { entryId: 'co2-tank' },
  // Linear — connective per-cell placement so runs read continuously.
  fence:           { entryId: 'fence-post-rail', targetSizeM: 0.55, linear: true },
  'picket-fence':  { entryId: 'fence-picket', targetSizeM: 0.55, linear: true },
  gate:            { entryId: 'gate', targetSizeM: 0.5, linear: true },
  trellis:         { entryId: 'trellis', targetSizeM: 0.5, linear: true },
  'irrigation-line': { entryId: 'irrigation-line', targetSizeM: 0.55, linear: true },
};

/** Slugs whose per-cell rotation varies by hash; everything else stays axis-aligned. */
const ROTATED_SLUGS = new Set(['fence', 'picket-fence', 'gate', 'trellis', 'irrigation-line']);

/** Deterministic small hash for per-cell rotation picks. */
function hashCell(x: number, z: number): number {
  let h = x * 374761393 + z * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return (h ^ (h >> 16)) >>> 0;
}

/** Fallback when a designer record is missing (should not happen). */
const FALLBACK_SIZE_M = 0.5;

/**
 * Floor for region shrink-to-fit: a very small painting shrinks its structure
 * at most to half the record-derived size so it stays recognizable.
 */
const MIN_FIT_SCALE = 0.5;

/** Target world size for a slug: explicit for linear items, else the designer record. */
function resolveTargetSizeM(slug: string, mapping: SlugMapping): number {
  if (mapping.targetSizeM !== undefined) return mapping.targetSizeM;
  const record = assetBySlug(slug);
  if (!record) return FALLBACK_SIZE_M;
  const derived = Math.max(record.defaultWM, record.defaultHM);
  return derived > 0 ? derived : FALLBACK_SIZE_M;
}

/**
 * Group same-slug cell keys into 4-connected contiguous regions.
 * Deterministic: anchors are visited in lexicographically-sorted key order,
 * so the partition (and root order) is stable regardless of plan insertion
 * order. Returns regions as lists of "x,y" keys.
 */
function contiguousRegions(keys: string[]): string[][] {
  const remaining = new Set(keys);
  const regions: string[][] = [];
  const anchors = [...keys].sort();
  for (const anchor of anchors) {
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
// Template cache (shared geometry/materials)
// ---------------------------------------------------------------------------

interface InstancedTemplatePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  castShadow: boolean;
  receiveShadow: boolean;
}

interface Template {
  obj: THREE.Object3D;
  /** Per-axis bbox size of the un-scaled template, in metres. */
  size: THREE.Vector3;
  /** Largest horizontal dimension of the un-scaled template, in metres. */
  sizeM: number;
  /** Lazily built lossless greedy-meshed parts grouped by material for instancing. */
  instancedParts?: InstancedTemplatePart[];
}

function materialSignature(mat: THREE.Material): string {
  const m = mat as THREE.MeshLambertMaterial;
  const col = m.color ? m.color.getHexString() : 'none';
  return `${mat.type}|vc:${m.vertexColors ? 1 : 0}|tr:${mat.transparent ? 1 : 0}|op:${(m.opacity ?? 1).toFixed(2)}|dw:${m.depthWrite ? 1 : 0}|col:${col}|side:${m.side}`;
}

/**
 * Flatten a cached structure template into one greedy-meshed BufferGeometry
 * per distinct material so repeated structures (fences, trellises, irrigation
 * lines, grow lights, trees, beds) render in 1-2 draw calls via InstancedMesh
 * instead of hundreds of individual Object3D clones.
 */
function getInstancedParts(tpl: Template, slug: string): InstancedTemplatePart[] {
  if (tpl.instancedParts) return tpl.instancedParts;

  const role = materialRoleForSlug(slug);
  tpl.obj.updateMatrixWorld(true);
  const buckets = new Map<string, { material: THREE.Material; geos: THREE.BufferGeometry[]; opaque: boolean }>();

  tpl.obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat || !mesh.geometry) return;
    const sig = materialSignature(mat);
    let bucket = buckets.get(sig);
    if (!bucket) {
      bucket = { material: upgradeVoxelMaterial(mat, role), geos: [], opaque: !mat.transparent };
      buckets.set(sig, bucket);
    }
    const clone = mesh.geometry.clone();
    clone.applyMatrix4(mesh.matrixWorld);
    // Ensure consistent indexed form for safe mergeGeometries.
    bucket.geos.push(clone);
  });

  const parts: InstancedTemplatePart[] = [];
  for (const bucket of buckets.values()) {
    if (bucket.geos.length === 0) continue;
    // Separate indexed vs non-indexed cleanly before merging.
    const indexed: THREE.BufferGeometry[] = [];
    const nonIndexed: THREE.BufferGeometry[] = [];
    for (const g of bucket.geos) {
      if (g.getIndex()) indexed.push(g);
      else nonIndexed.push(g);
    }
    for (const group of [indexed, nonIndexed]) {
      if (group.length === 0) continue;
      let merged = group.length === 1 ? group[0]! : mergeGeometries(group, false);
      if (!merged) {
        // Fallback: keep parts individually if attributes mismatch.
        for (const g of group) {
          const opt = bucket.opaque && g.getAttribute('color')
            ? optimizeVoxelGeometry(g, { bakeAO: true })
            : g;
          if (opt !== g) g.dispose();
          parts.push({ geometry: opt, material: bucket.material, castShadow: bucket.opaque, receiveShadow: bucket.opaque });
        }
        continue;
      }
      for (let i = 1; i < group.length; i++) group[i]?.dispose();
      if (bucket.opaque && merged.getAttribute('color')) {
        const opt = optimizeVoxelGeometry(merged, { bakeAO: true });
        if (opt !== merged) {
          merged.dispose();
          merged = opt;
        }
      }
      parts.push({
        geometry: merged,
        material: bucket.material,
        castShadow: bucket.opaque,
        receiveShadow: bucket.opaque,
      });
    }
  }

  tpl.instancedParts = parts;
  return parts;
}

const templateCache = new Map<string, Template>();

/**
 * Planner variants that bypass the registry's showcase makers. The registry
 * keeps the decorated showcase look (seedling trays, lettuce-filled
 * channels); planning renders fixtures clean so visible crops only ever
 * come from saved growing-level targets.
 */
interface TemplateVariant {
  rackTiers?: number;
  rackLevelElevationsM?: number[];
  rackBayWidthM?: number;
  tierLightMount?: boolean;
}

function getTemplate(entryId: string, variant?: TemplateVariant): Template | null {
  const cacheKey = variant
    ? `${entryId}|planned-tiers:${variant.rackTiers ?? ''}` +
      `|elev:${(variant.rackLevelElevationsM ?? []).map((value) => value.toFixed(2)).join(',')}` +
      `|bay:${variant.rackBayWidthM?.toFixed(1) ?? ''}|tier-light:${variant.tierLightMount ? 1 : 0}`
    : entryId;
  const cached = templateCache.get(cacheKey);
  if (cached) return cached;

  const entry = structureEntries.find((e) => e.id === entryId);
  if (!entry) return null;

  const obj = entryId === 'plant-rack' && variant?.rackTiers !== undefined
    ? makePlantRack(variant.rackTiers, false, variant.rackLevelElevationsM, variant.rackBayWidthM)
    : entryId === 'grow-light' && variant?.tierLightMount
      ? makeGrowLightTierMount()
      : entryId === 'hydro-channel'
        ? makeHydroChannel(false)
        : entryId === 'grow-bench'
          ? makeGrowBench(false)
          : entryId === 'hydro-raft'
            ? makeHydroRaftAsset(false)
            : entry.make();
  // Measure FIRST (object at identity), then re-centre: builders anchor voxels
  // at a corner (e.g. the polytunnel spans 0..+Z with tie-down pegs at −x), but
  // instances are placed at a region's centre, so the template's footprint
  // CENTRE must sit at the origin. y is untouched — instances sit at y=0 base
  // (yOffsetM lifts at placement). No-op for builders that already centre.
  const bbox = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  bbox.getSize(size);
  const center = new THREE.Vector3();
  bbox.getCenter(center);
  obj.position.x -= center.x;
  obj.position.z -= center.z;
  const sizeM = Math.max(size.x, size.z) || 1;
  const tpl = { obj, size, sizeM };
  templateCache.set(cacheKey, tpl);
  return tpl;
}

// ---------------------------------------------------------------------------
// Public API (signature-compatible with the previous implementation)
// ---------------------------------------------------------------------------

export function buildStructures(plan: PlanState, scene: THREE.Scene): StructureGroup[] {
  const cellM = plan.cellM;
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const roots: THREE.Object3D[] = [];
  const dummy = new THREE.Object3D();

  // Index ground cells by mapped slug in ONE pass (order-independent).
  const keysBySlug = new Map<string, string[]>();
  for (const [key, slug] of Object.entries(plan.ground)) {
    if (!SLUG_MAP[slug]) continue;
    let list = keysBySlug.get(slug);
    if (!list) {
      list = [];
      keysBySlug.set(slug, list);
    }
    list.push(key);
  }

  for (const [slug, mapping] of Object.entries(SLUG_MAP)) {
    const keys = keysBySlug.get(slug);
    if (!keys || keys.length === 0) continue;
    const tpl = getTemplate(mapping.entryId);
    if (!tpl) continue;

    const scaleBase = resolveTargetSizeM(slug, mapping) / tpl.sizeM;
    const placements: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];

    if (mapping.linear) {
      // Connective per-cell placement — segments must visually tile.
      for (const key of keys.sort()) {
        const [cx, cz] = parseKey(key);
        const wx = cx * cellM + cellM / 2 + offsetX;
        const wz = cz * cellM + cellM / 2 + offsetZ;
        const rotY = ROTATED_SLUGS.has(slug) && slug !== 'gate'
          ? (hashCell(cx, cz) % 4) * (Math.PI / 2)
          : 0;
        placements.push({ x: wx, y: mapping.yOffsetM ?? 0, z: wz, rotY, scale: scaleBase });
      }
    } else {
      // ONE instance per contiguous region, centred on the region's bbox.
      for (const region of contiguousRegions(keys)) {
        let minCx = Infinity, maxCx = -Infinity, minCz = Infinity, maxCz = -Infinity;
        for (const key of region) {
          const [cx, cz] = parseKey(key);
          if (cx < minCx) minCx = cx;
          if (cx > maxCx) maxCx = cx;
          if (cz < minCz) minCz = cz;
          if (cz > maxCz) maxCz = cz;
        }
        const wx = ((minCx + maxCx + 1) / 2) * cellM + offsetX;
        const wz = ((minCz + maxCz + 1) / 2) * cellM + offsetZ;
        const regionW = (maxCx - minCx + 1) * cellM;
        const regionH = (maxCz - minCz + 1) * cellM;
        const fit = Math.min(
          1,
          regionW / (tpl.size.x * scaleBase),
          regionH / (tpl.size.z * scaleBase),
        );
        const scale = scaleBase * Math.max(fit, MIN_FIT_SCALE);
        const halfX = (tpl.size.x * scale) / 2;
        const halfZ = (tpl.size.z * scale) / 2;
        const px = 2 * halfX >= plan.widthM
          ? offsetX + plan.widthM / 2
          : Math.min(Math.max(wx, offsetX + halfX), -offsetX - halfX);
        const pz = 2 * halfZ >= plan.heightM
          ? offsetZ + plan.heightM / 2
          : Math.min(Math.max(wz, offsetZ + halfZ), -offsetZ - halfZ);
        placements.push({ x: px, y: mapping.yOffsetM ?? 0, z: pz, rotY: 0, scale });
      }
    }

    if (placements.length === 0) continue;

    // Emit ONE InstancedMesh per material part for all placements of this slug:
    // collapses 800+ fence/trellis/irrigation draw calls down to 1 draw call per slug,
    // and uses lossless greedy-meshed geometry even for single structures!
    const parts = getInstancedParts(tpl, slug);
    const holder = new THREE.Group();
    holder.name = `struct-inst:${slug}`;
    const castShadow = !(mapping.linear && slug === 'irrigation-line') && placements.length < 400;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
      im.castShadow = part.castShadow && castShadow;
      im.receiveShadow = part.receiveShadow;
      im.frustumCulled = false;
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i]!;
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(0, p.rotY, 0);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      }
      im.instanceMatrix.needsUpdate = true;
      holder.add(im);
    }
    scene.add(holder);
    roots.push(holder);
  }

  // 'pond' is intentionally not placed here — the terrain pond tile from
  // src/three/ground.ts covers it (see header note).

  return [{ roots }];
}

/** Creative kit contract: one voxel is 10 cm (src/creative/voxel.ts). */
const VOXEL_SIZE_M = 0.1;

/**
 * Deck-bearing fixtures whose saved growing-space levels pin crop elevations
 * to the fixture's authored physical deck heights (grow-bench top 0.6 m, NFT
 * channel top band 0.26–0.33 m, DWC raft board 0.22 m). Stretching their Y
 * with the footprint would lift decks off the saved levels, so like plant
 * racks they keep the raw voxel→metre Y factor.
 */
const DECK_FIXTURE_SLUGS = new Set(['grow-bench', 'hydro-channel', 'hydro-raft']);

/**
 * Deliberate default mount height (metres above the floor) for environment-
 * mounted equipment that predates explicit `elevationM` on the mount record.
 * Fans hang at canopy height, HVAC boxes are wall mounted, CO₂ stays at floor
 * level; anything else falls back to the slug mapping / floor.
 */
const ENV_MOUNT_DEFAULT_ELEVATION_M: Record<string, number> = {
  'clip-fan': 1.2,
  'hvac-unit': 1.8,
  'grow-light': 1.2,
  'co2-tank': 0,
};

const envUpgradedMaterialCache = new WeakMap<THREE.Material, Map<VoxelMaterialRole, THREE.Material>>();

function getUpgradedEnvironmentMaterial(src: THREE.Material, role: VoxelMaterialRole): THREE.Material {
  let byRole = envUpgradedMaterialCache.get(src);
  if (!byRole) {
    byRole = new Map<VoxelMaterialRole, THREE.Material>();
    envUpgradedMaterialCache.set(src, byRole);
  }
  const hit = byRole.get(role);
  if (hit) return hit;
  const upgraded = upgradeVoxelMaterial(src, role);
  byRole.set(role, upgraded);
  return upgraded;
}

/** Render catalog-backed Environment.instances using their saved identities and mounts. */
export function buildEnvironmentAssets(environment: Environment, plan: PlanState, scene: THREE.Scene): StructureGroup[] {
  const roots: THREE.Object3D[] = [];
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  for (const instance of environment.instances ?? []) {
    const mapping = SLUG_MAP[instance.slug];
    if (!mapping) continue;
    const mount = instance.mount;
    const space = mount.kind === 'growing-level'
      ? environment.layout?.growingSpaces.find((entry) => entry.id === mount.growingSpaceId)
      : instance.slug === 'plant-rack'
        ? environment.layout?.growingSpaces.find((entry) => entry.kind === 'rack' &&
          instance.x < entry.x + entry.widthM && instance.x + instance.widthM > entry.x &&
          instance.y < entry.y + entry.depthM && instance.y + instance.depthM > entry.y)
        : undefined;
    const level = mount.kind === 'growing-level'
      ? space?.levels.find((entry) => entry.id === mount.levelId)
      : undefined;
    if (mount.kind === 'growing-level' && !level) continue;
    const template = instance.slug === 'plant-rack'
      ? getTemplate(mapping.entryId, {
          rackTiers: space?.levels.length,
          rackLevelElevationsM: space?.levels.map((entry) => entry.elevationM),
          rackBayWidthM: instance.widthM,
        })
      : instance.slug === 'grow-light' && mount.kind === 'growing-level'
        ? getTemplate(mapping.entryId, { tierLightMount: true })
        : getTemplate(mapping.entryId);
    if (!template) continue;
    const root = template.obj.clone();
    root.name = `asset-instance:${instance.id}:${instance.slug}`;
    // Upgrade creative Lambert/Basic materials to calibrated PBR sheen + HDR
    // bloom via cached role map (keeps exact geometry vertex counts untouched).
    const role = materialRoleForSlug(instance.slug);
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => getUpgradedEnvironmentMaterial(m, role));
      } else if (mesh.material) {
        mesh.material = getUpgradedEnvironmentMaterial(mesh.material, role);
        mesh.castShadow = !mesh.material.transparent;
        mesh.receiveShadow = !mesh.material.transparent;
      }
    });
    // Footprint (x/z) stretches to the saved instance size. Y keeps physical
    // proportions: deck-bearing fixtures (plant racks, benches, hydro
    // channels and rafts) author their decks at absolute physical heights in
    // 10 cm voxels — the plant rack at its saved GrowingSpaceLevel
    // elevations — so decks land exactly on the saved levels whatever the
    // instance footprint, and Y keeps the raw voxel→metre factor. Other
    // equipment keeps its authored shape via the footprint fit so a mounted
    // fan or HVAC box keeps its real proportions. Tier-mounted grow lights
    // follow the length fit only: a suspended bar must never inflate into
    // the tier above when its bay runs deep.
    const scaleX = instance.widthM / Math.max(0.001, template.size.x);
    const scaleZ = instance.depthM / Math.max(0.001, template.size.z);
    const scaleY = instance.slug === 'plant-rack' || DECK_FIXTURE_SLUGS.has(instance.slug)
      ? VOXEL_SIZE_M
      : instance.slug === 'grow-light' && mount.kind === 'growing-level'
        ? scaleX
        : (scaleX + scaleZ) / 2;
    root.scale.set(scaleX, scaleY, scaleZ);
    // Preserve getTemplate()'s horizontal re-centering offset so non-centered
    // builders (hydro-channel, plant-rack, tier-mounted grow-light) stay
    // aligned to their exact saved footprint instead of shifting +half-width.
    const worldX = offsetX + instance.x + instance.widthM / 2 + template.obj.position.x * scaleX;
    const worldZ = offsetZ + instance.y + instance.depthM / 2 + template.obj.position.z * scaleZ;
    const mountY = level?.elevationM
      ?? (mount.kind === 'environment'
        ? mount.elevationM ?? ENV_MOUNT_DEFAULT_ELEVATION_M[instance.slug] ?? 0
        : mapping.yOffsetM ?? 0);
    root.position.set(worldX, mountY, worldZ);
    scene.add(root);
    roots.push(root);
  }
  return [{ roots }];
}

export function updateStructures(batches: StructureGroup[], plan: PlanState, scene: THREE.Scene): StructureGroup[] {
  disposeStructures(batches);
  return buildStructures(plan, scene);
}

export function disposeStructures(batches: StructureGroup[]): void {
  for (const batch of batches) {
    for (const root of batch.roots) {
      // Detach from scene; free GPU instance buffers on InstancedMesh wrappers
      // while keeping cached template geometries/materials alive.
      root.traverse((child) => {
        if ((child as THREE.InstancedMesh).isInstancedMesh) {
          (child as THREE.InstancedMesh).dispose();
        }
      });
      root.removeFromParent();
    }
    batch.roots.length = 0;
  }
}
