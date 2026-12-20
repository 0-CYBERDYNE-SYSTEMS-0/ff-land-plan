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
import { optimizeVoxelGeometry } from '@/three/voxelOptimize';
import { materialRoleForSlug, upgradeVoxelMaterial, type VoxelMaterialRole } from '@/three/materials';
import { createPbrMaterial, outdoorGradeY } from '@/three/pbrAssets';
import { FLAT_TERRAIN_FIELD, type TerrainElevationField } from '@/three/terrainField';
import { isRealEquipmentSlug, makeRealEquipment } from '@/three/realEquipment';
import {
  getLinearStructureKit,
  getRealStructureParts,
  isRealStructureSlug,
  REAL_LINEAR_SLUGS,
  type RealStructurePart,
} from '@/three/realStructures';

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
  'container-farm':{ entryId: 'container-farm' },
  'garage-building': { entryId: 'garage-building' },
  'mushroom-chamber': { entryId: 'mushroom-chamber' },
  'shade-house':   { entryId: 'shade-house' },
  'houseplant-cabinet': { entryId: 'houseplant-cabinet' },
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
  'humidifier':    { entryId: 'humidifier' },
  'heater-unit':   { entryId: 'heater-unit' },
  'exhaust-fan':   { entryId: 'exhaust-fan' },
  'nutrient-reservoir': { entryId: 'nutrient-reservoir' },
  'sensor-node':   { entryId: 'sensor-node' },
  'seedling-tray': { entryId: 'seedling-tray' },
  'co2-tank':      { entryId: 'co2-tank' },
  'fabric-pot':    { entryId: 'fabric-pot' },
  'living-soil-bed': { entryId: 'living-soil-bed' },
  'rdwc-bucket':   { entryId: 'rdwc-bucket' },
  'shrimp-raceway': { entryId: 'shrimp-raceway' },
  'drum-filter':   { entryId: 'drum-filter' },
  'air-blower':    { entryId: 'air-blower' },
  'paddlewheel-aerator': { entryId: 'paddlewheel-aerator' },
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
  cacheKey: string;
  obj: THREE.Object3D;
  /** Per-axis bbox size of the un-scaled template, in metres. */
  size: THREE.Vector3;
  /** Largest horizontal dimension of the un-scaled template, in metres. */
  sizeM: number;
  /** Lazily built lossless greedy-meshed parts grouped by material for instancing. */
  instancedParts?: InstancedTemplatePart[];
}

function materialSignature(mat: THREE.Material): string {
  const ud = mat.userData as { photoreal?: boolean; matKey?: string } | undefined;
  if (ud?.matKey) return `real:${ud.matKey}`;
  const m = mat as THREE.MeshStandardMaterial;
  const col = m.color ? m.color.getHexString() : 'none';
  const mapId = m.map ? m.map.uuid : 'none';
  const r = typeof m.roughness === 'number' ? m.roughness.toFixed(2) : '-';
  const mt = typeof m.metalness === 'number' ? m.metalness.toFixed(2) : '-';
  return `${mat.type}|vc:${m.vertexColors ? 1 : 0}|tr:${mat.transparent ? 1 : 0}|op:${(m.opacity ?? 1).toFixed(2)}|at:${(m.alphaTest ?? 0).toFixed(2)}|dw:${m.depthWrite ? 1 : 0}|col:${col}|side:${m.side}|map:${mapId}|r:${r}|m:${mt}`;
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
  const buckets = new Map<
    string,
    { material: THREE.Material; geos: THREE.BufferGeometry[]; opaque: boolean; photoreal: boolean }
  >();

  tpl.obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat || !mesh.geometry) return;
    const isPhotoreal = Boolean((mat.userData as { photoreal?: boolean } | undefined)?.photoreal);
    const sig = materialSignature(mat);
    let bucket = buckets.get(sig);
    if (!bucket) {
      bucket = {
        material: isPhotoreal ? mat : upgradeVoxelMaterial(mat, role),
        geos: [],
        opaque: !mat.transparent,
        photoreal: isPhotoreal,
      };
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
          const opt = !bucket.photoreal && bucket.opaque && g.getAttribute('color')
            ? optimizeVoxelGeometry(g, { bakeAO: true })
            : g;
          if (opt !== g) g.dispose();
          parts.push({ geometry: opt, material: bucket.material, castShadow: bucket.opaque, receiveShadow: bucket.opaque });
        }
        continue;
      }
      for (let i = 1; i < group.length; i++) group[i]?.dispose();
      if (!bucket.photoreal && bucket.opaque && merged.getAttribute('color')) {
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

/** Standalone photoreal utility props & enterable building modules that also appear inside indoor environments. */
const ENV_REAL_PROP_SLUGS = new Set([
  'crate-stack',
  'water-tap',
  'ibc-tote',
  'signpost',
  'grow-tent',
  'container-farm',
  'garage-building',
  'mushroom-chamber',
  'shade-house',
  'houseplant-cabinet',
]);

/**
 * Planner variants that bypass the registry's showcase makers. The registry
 * keeps the decorated showcase look (seedling trays, lettuce-filled
 * channels); planning renders clean photoreal commercial CEA fixtures so
 * visible crops only ever come from saved growing-level targets.
 */
interface TemplateVariant {
  rackTiers?: number;
  rackLevelElevationsM?: number[];
  rackBayWidthM?: number;
  tierLightMount?: boolean;
  channelLengthM?: number;
  hardwareVariantId?: string;
}

function buildRealPropTemplate(slug: string): THREE.Object3D | null {
  const asset = assetBySlug(slug);
  const parts = getRealStructureParts(slug, asset?.defaultWM ?? 1, asset?.defaultHM ?? 1);
  if (!parts || parts.length === 0) return null;
  const inner = new THREE.Group();
  inner.name = `real-prop:${slug}`;
  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.castShadow = part.castShadow;
    mesh.receiveShadow = part.receiveShadow;
    inner.add(mesh);
  }
  // Lift outdoor subterranean footing skirt (-0.04 m) flush onto indoor floor y = 0.
  const propBox = new THREE.Box3().setFromObject(inner);
  if (propBox.min.y < 0) inner.position.y = -propBox.min.y;
  const wrapper = new THREE.Group();
  wrapper.name = `real-prop-root:${slug}`;
  wrapper.add(inner);
  return wrapper;
}

function getTemplate(entryId: string, variant?: TemplateVariant): Template | null {
  const cacheKey = variant
    ? `${entryId}|planned-tiers:${variant.rackTiers ?? ''}` +
      `|elev:${(variant.rackLevelElevationsM ?? []).map((value) => value.toFixed(2)).join(',')}` +
      `|bay:${variant.rackBayWidthM?.toFixed(1) ?? ''}|tier-light:${variant.tierLightMount ? 1 : 0}` +
      `|ch:${variant.channelLengthM?.toFixed(1) ?? ''}` +
      `|hv:${variant.hardwareVariantId ?? ''}`
    : entryId;
  const cached = templateCache.get(cacheKey);
  if (cached) return cached;

  let obj: THREE.Object3D | null = null;
  if (isRealEquipmentSlug(entryId)) {
    obj = makeRealEquipment(entryId, variant);
  } else if (ENV_REAL_PROP_SLUGS.has(entryId)) {
    obj = buildRealPropTemplate(entryId);
  }
  if (!obj) {
    const entry = structureEntries.find((e) => e.id === entryId);
    if (!entry) return null;
    obj = entry.make();
  }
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
  const tpl: Template = { cacheKey, obj, size, sizeM };
  templateCache.set(cacheKey, tpl);
  return tpl;
}

// ---------------------------------------------------------------------------
// Photoreal Outdoor Structure Helpers
// ---------------------------------------------------------------------------

/** Standalone non-parametric photoreal props whose natural dimensions fit
 *  uniformly inside their painted region rather than stretching per axis. */
const FIXED_PROP_SLUGS = new Set([
  'rain-barrel',
  'beehive',
  'crate-stack',
  'water-tap',
  'ibc-tote',
  'signpost',
  'scarecrow',
]);

function measurePartsFootprint(parts: RealStructurePart[]): { width: number; depth: number } {
  const box = new THREE.Box3();
  for (const part of parts) {
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) box.union(part.geometry.boundingBox);
  }
  const size = new THREE.Vector3();
  box.getSize(size);
  return { width: Math.max(0.1, size.x), depth: Math.max(0.1, size.z) };
}

function clampInsidePlot(
  wx: number,
  wz: number,
  halfX: number,
  halfZ: number,
  offsetX: number,
  offsetZ: number,
  plan: PlanState,
): [number, number] {
  const px = 2 * halfX >= plan.widthM
    ? offsetX + plan.widthM / 2
    : Math.min(Math.max(wx, offsetX + halfX), -offsetX - halfX);
  const pz = 2 * halfZ >= plan.heightM
    ? offsetZ + plan.heightM / 2
    : Math.min(Math.max(wz, offsetZ + halfZ), -offsetZ - halfZ);
  return [px, pz];
}

// ---------------------------------------------------------------------------
// Public API (signature-compatible with the previous implementation)
// ---------------------------------------------------------------------------

const SLOPED_PLINTH_SLUGS = new Set([
  'barn',
  'greenhouse',
  'shed',
  'polytunnel',
  'hoophouse',
  'chicken-coop',
  'container-farm',
]);

let sharedPlinthMat: THREE.Material | null = null;
function getFoundationPlinthMaterial(): THREE.Material {
  if (!sharedPlinthMat) {
    sharedPlinthMat = createPbrMaterial('stone', {
      color: 0x8f8a82,
      roughness: 0.9,
      normalScale: 0.8,
      envMapIntensity: 0.28,
    });
    sharedPlinthMat.userData.photoreal = true;
  }
  return sharedPlinthMat;
}

export function buildStructures(
  plan: PlanState,
  scene: THREE.Scene,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
): StructureGroup[] {
  const cellM = plan.cellM;
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);
  const isOutdoor = (plan.surface ?? 'outdoor') === 'outdoor';
  const isSloped = isOutdoor && terrainField.isSloped;
  const gradeY = isOutdoor ? outdoorGradeY(cellM) : 0;
  const terrainOffAt = (wx: number, wz: number): number => (isSloped ? terrainField.offsetAt(wx, wz) : 0);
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

  // Cross-slug static material batching for photoreal architectural structures:
  // merges all non-instanced buildings & props sharing each curated PBR
  // material into ONE draw call per material (~7-8 draw calls total!).
  const staticBuckets = new Map<
    string,
    { material: THREE.Material; geos: THREE.BufferGeometry[]; castShadow: boolean; receiveShadow: boolean }
  >();
  const xformMat = new THREE.Matrix4();
  const xformPos = new THREE.Vector3();
  const xformQuat = new THREE.Quaternion();
  const xformScale = new THREE.Vector3();
  const fenceKeySet = new Set<string>([
    ...(keysBySlug.get('fence') ?? []),
    ...(keysBySlug.get('picket-fence') ?? []),
  ]);

  for (const [slug, mapping] of Object.entries(SLUG_MAP)) {
    const keys = keysBySlug.get(slug);
    if (!keys || keys.length === 0) continue;

    // --- Path A: Photoreal Connected Linear Runs (trellis, fence, picket-fence, irrigation-line) ---
    if (REAL_LINEAR_SLUGS.has(slug)) {
      const kit = getLinearStructureKit(slug, cellM);
      if (!kit) continue;

      const cellSet = new Set(keys);
      // Only skip cells completely surrounded on all 8 sides (genuinely buried
      // inside a solid painted block such as a multi-cell-wide fence strip), so
      // 4-way `+` crossings and T-junctions keep every connecting span & post.
      const isInterior = (cx: number, cz: number): boolean =>
        cellSet.has(`${cx + 1},${cz}`) &&
        cellSet.has(`${cx - 1},${cz}`) &&
        cellSet.has(`${cx},${cz + 1}`) &&
        cellSet.has(`${cx},${cz - 1}`) &&
        cellSet.has(`${cx + 1},${cz + 1}`) &&
        cellSet.has(`${cx + 1},${cz - 1}`) &&
        cellSet.has(`${cx - 1},${cz + 1}`) &&
        cellSet.has(`${cx - 1},${cz - 1}`);

      const spanPlacements: Array<{ x: number; y: number; z: number; rotY: number }> = [];
      const postPlacements: Array<{ x: number; y: number; z: number }> = [];
      const yBase = gradeY + (mapping.yOffsetM ?? 0);

      for (const key of keys.sort()) {
        const [cx, cz] = parseKey(key);
        if (isInterior(cx, cz)) continue;

        const connE = cellSet.has(`${cx + 1},${cz}`) && !isInterior(cx + 1, cz);
        const connW = cellSet.has(`${cx - 1},${cz}`) && !isInterior(cx - 1, cz);
        const connS = cellSet.has(`${cx},${cz + 1}`) && !isInterior(cx, cz + 1);
        const connN = cellSet.has(`${cx},${cz - 1}`) && !isInterior(cx, cz - 1);

        const wx = cx * cellM + cellM * 0.5 + offsetX;
        const wz = cz * cellM + cellM * 0.5 + offsetZ;

        // Emit one seamless span between each connected adjacent pair
        if (connE) {
          const sx = wx + cellM * 0.5;
          spanPlacements.push({ x: sx, y: yBase + terrainOffAt(sx, wz), z: wz, rotY: 0 });
        }
        if (connS) {
          const sz = wz + cellM * 0.5;
          spanPlacements.push({ x: wx, y: yBase + terrainOffAt(wx, sz), z: sz, rotY: Math.PI * 0.5 });
        }
        if (!connE && !connW && !connN && !connS) {
          spanPlacements.push({ x: wx, y: yBase + terrainOffAt(wx, wz), z: wz, rotY: 0 });
        }

        // Emit posts cleanly at endpoints, corners/T/+-junctions, and regular spacing
        if (kit.postParts.length > 0 && kit.postStride > 0) {
          const deg = (connE ? 1 : 0) + (connW ? 1 : 0) + (connN ? 1 : 0) + (connS ? 1 : 0);
          const horiz = connE || connW;
          const vert = connN || connS;
          const isCornerOrEnd = deg <= 1 || (horiz && vert);
          const isStride =
            (horiz && !vert && Math.abs(cx) % kit.postStride === 0) ||
            (vert && !horiz && Math.abs(cz) % kit.postStride === 0);
          if (isCornerOrEnd || isStride) {
            postPlacements.push({ x: wx, y: yBase + terrainOffAt(wx, wz), z: wz });
          }
        }
      }

      const holder = new THREE.Group();
      holder.name = `struct-inst:${slug}`;
      const allowShadow = kit.castShadow && spanPlacements.length < 600;

      if (spanPlacements.length > 0) {
        for (const part of kit.spanParts) {
          const im = new THREE.InstancedMesh(part.geometry, part.material, spanPlacements.length);
          im.castShadow = part.castShadow && allowShadow;
          im.receiveShadow = part.receiveShadow;
          im.frustumCulled = false;
          for (let i = 0; i < spanPlacements.length; i++) {
            const p = spanPlacements[i]!;
            dummy.position.set(p.x, p.y, p.z);
            dummy.rotation.set(0, p.rotY, 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          }
          im.instanceMatrix.needsUpdate = true;
          holder.add(im);
        }
      }

      if (postPlacements.length > 0) {
        for (const part of kit.postParts) {
          const im = new THREE.InstancedMesh(part.geometry, part.material, postPlacements.length);
          im.castShadow = part.castShadow && allowShadow;
          im.receiveShadow = part.receiveShadow;
          im.frustumCulled = false;
          for (let i = 0; i < postPlacements.length; i++) {
            const p = postPlacements[i]!;
            dummy.position.set(p.x, p.y, p.z);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.setScalar(1);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          }
          im.instanceMatrix.needsUpdate = true;
          holder.add(im);
        }
      }

      if (holder.children.length > 0) {
        scene.add(holder);
        roots.push(holder);
      }
      continue;
    }

    // --- Path B: Photoreal Hero Orchard Fruit Tree (Instanced Across All Orchard Regions) ---
    if (slug === 'fruit-tree') {
      const parts = getRealStructureParts('fruit-tree', 3, 3);
      if (!parts || parts.length === 0) continue;
      const regions = contiguousRegions(keys);
      if (regions.length === 0) continue;

      const yBase = gradeY + (mapping.yOffsetM ?? 0);
      const placements: Array<{ x: number; y: number; z: number; rotY: number; scale: number }> = [];
      for (const region of regions) {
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
        // Keep orchard trees stately even on compact 1×1 m painted trunk pads
        // while reaching full 3.2 m hero stature on 2.5–3.0 m orchard spots.
        const minDim = Math.min(regionW, regionH);
        const scale = minDim >= 2.2 ? 1.0 : Math.max(0.78, Math.min(1.0, 0.68 + minDim * 0.14));
        const halfSpread = 0.85 * scale;
        const [px, pz] = clampInsidePlot(wx, wz, halfSpread, halfSpread, offsetX, offsetZ, plan);
        const rotY = ((hashCell(minCx, minCz) % 360) * Math.PI) / 180;
        placements.push({ x: px, y: yBase + terrainOffAt(px, pz), z: pz, rotY, scale });
      }

      const holder = new THREE.Group();
      holder.name = 'struct-inst:fruit-tree';
      for (const part of parts) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, placements.length);
        im.castShadow = part.castShadow;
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
      continue;
    }

    // --- Path C: Photoreal Parametric Architectural Buildings & Standalone Props ---
    if (isRealStructureSlug(slug)) {
      const yBase = gradeY + (mapping.yOffsetM ?? 0);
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

        // Detect gate fence-axis orientation from neighboring fence/picket-fence cells
        let gateAxisZ = regionH > regionW;
        if (slug === 'gate') {
          let fenceNS = 0;
          let fenceEW = 0;
          for (let x = minCx; x <= maxCx; x++) {
            if (fenceKeySet.has(`${x},${minCz - 1}`)) fenceNS++;
            if (fenceKeySet.has(`${x},${maxCz + 1}`)) fenceNS++;
          }
          for (let z = minCz; z <= maxCz; z++) {
            if (fenceKeySet.has(`${minCx - 1},${z}`)) fenceEW++;
            if (fenceKeySet.has(`${maxCx + 1},${z}`)) fenceEW++;
          }
          if (fenceNS > fenceEW) gateAxisZ = true;
          else if (fenceEW > fenceNS) gateAxisZ = false;
        }

        const parts = getRealStructureParts(slug, regionW, regionH, { gateAxisZ });
        if (!parts || parts.length === 0) continue;

        let scale = 1.0;
        let halfX = regionW * 0.5;
        let halfZ = regionH * 0.5;
        if (FIXED_PROP_SLUGS.has(slug)) {
          const fp = measurePartsFootprint(parts);
          const fit = Math.min(1.0, regionW / fp.width, regionH / fp.depth);
          scale = Math.max(0.72, Math.min(1.12, fit));
          halfX = (fp.width * scale) * 0.5;
          halfZ = (fp.depth * scale) * 0.5;
        }

        const [px, pz] = clampInsidePlot(wx, wz, halfX, halfZ, offsetX, offsetZ, plan);
        let placedY = yBase + terrainOffAt(px, pz);

        // Add a clean stone/concrete foundation plinth below sloped outdoor buildings so corners never hover.
        if (isSloped && SLOPED_PLINTH_SLUGS.has(slug)) {
          let minOff = terrainOffAt(px, pz);
          let maxOff = minOff;
          for (const sx of [-1, 0, 1]) {
            for (const sz of [-1, 0, 1]) {
              const o = terrainOffAt(px + sx * halfX, pz + sz * halfZ);
              if (o < minOff) minOff = o;
              if (o > maxOff) maxOff = o;
            }
          }
          placedY = yBase + maxOff;
          const plinthBottomY = yBase + minOff - 0.14;
          const plinthH = placedY + 0.02 - plinthBottomY;
          if (plinthH > 0.04) {
            const rawPlinth = new THREE.BoxGeometry(halfX * 2 + 0.04, plinthH, halfZ * 2 + 0.04);
            const plinthGeo = rawPlinth.index ? rawPlinth.toNonIndexed() : rawPlinth;
            if (plinthGeo !== rawPlinth) rawPlinth.dispose();
            plinthGeo.translate(px, plinthBottomY + plinthH * 0.5, pz);
            let pBucket = staticBuckets.get('foundation-plinth');
            if (!pBucket) {
              pBucket = {
                material: getFoundationPlinthMaterial(),
                geos: [],
                castShadow: true,
                receiveShadow: true,
              };
              staticBuckets.set('foundation-plinth', pBucket);
            }
            pBucket.geos.push(plinthGeo);
          }
        }

        xformPos.set(px, placedY, pz);
        xformQuat.identity();
        xformScale.setScalar(scale);
        xformMat.compose(xformPos, xformQuat, xformScale);

        for (const part of parts) {
          let bucket = staticBuckets.get(part.matKey);
          if (!bucket) {
            bucket = {
              material: part.material,
              geos: [],
              castShadow: part.castShadow,
              receiveShadow: part.receiveShadow,
            };
            staticBuckets.set(part.matKey, bucket);
          }
          const cloned = part.geometry.clone();
          cloned.applyMatrix4(xformMat);
          bucket.geos.push(cloned);
        }
      }
      continue;
    }

    // --- Path D: Creative Voxel Equipment Fallback (indoor racks/benches/fans/HVAC) ---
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
        placements.push({ x: wx, y: gradeY + terrainOffAt(wx, wz) + (mapping.yOffsetM ?? 0), z: wz, rotY, scale: scaleBase });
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
        const [px, pz] = clampInsidePlot(wx, wz, halfX, halfZ, offsetX, offsetZ, plan);
        placements.push({ x: px, y: gradeY + terrainOffAt(px, pz) + (mapping.yOffsetM ?? 0), z: pz, rotY: 0, scale });
      }
    }

    if (placements.length === 0) continue;

    // Emit ONE InstancedMesh per material part for all placements of this slug:
    // collapses repeated equipment draw calls down to 1 draw call per slug.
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

  // Emit ONE static Mesh per shared PBR material for all merged photoreal buildings & props.
  if (staticBuckets.size > 0) {
    const staticHolder = new THREE.Group();
    staticHolder.name = 'struct-real:static';
    for (const [matKey, bucket] of staticBuckets) {
      if (bucket.geos.length === 0) continue;
      const merged = bucket.geos.length === 1 ? bucket.geos[0]! : mergeGeometries(bucket.geos, false);
      if (!merged) {
        for (const g of bucket.geos) g.dispose();
        continue;
      }
      if (bucket.geos.length > 1) {
        for (const g of bucket.geos) g.dispose();
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, bucket.material);
      mesh.name = `struct-real:${matKey}`;
      mesh.castShadow = bucket.castShadow;
      mesh.receiveShadow = bucket.receiveShadow;
      mesh.userData.ownsGeometry = true;
      staticHolder.add(mesh);
    }
    if (staticHolder.children.length > 0) {
      scene.add(staticHolder);
      roots.push(staticHolder);
    }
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
  'heater-unit': 1.35,
  'exhaust-fan': 1.5,
  'grow-light': 1.2,
  'co2-tank': 0,
  humidifier: 0,
  'nutrient-reservoir': 0,
  'sensor-node': 0,
};

const envUpgradedMaterialCache = new WeakMap<THREE.Material, Map<VoxelMaterialRole, THREE.Material>>();

function isPhotorealMaterial(mat: THREE.Material): boolean {
  return Boolean((mat.userData as { photoreal?: boolean } | undefined)?.photoreal);
}

function getUpgradedEnvironmentMaterial(src: THREE.Material, role: VoxelMaterialRole): THREE.Material {
  if (isPhotorealMaterial(src)) return src;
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

function localMatrixRelativeTo(node: THREE.Object3D, ancestor: THREE.Object3D): THREE.Matrix4 {
  const chain: THREE.Object3D[] = [];
  let cur: THREE.Object3D | null = node;
  while (cur && cur !== ancestor) {
    cur.updateMatrix();
    chain.push(cur);
    cur = cur.parent;
  }
  const out = new THREE.Matrix4();
  for (let i = chain.length - 1; i >= 0; i--) {
    out.multiply(chain[i]!.matrix);
  }
  return out;
}

/** Render catalog-backed Environment.instances using their saved identities and mounts. */
export function buildEnvironmentAssets(environment: Environment, plan: PlanState, scene: THREE.Scene): StructureGroup[] {
  const roots: THREE.Object3D[] = [];
  const instancedRoots: THREE.Object3D[] = [];
  const offsetX = -(plan.widthM / 2);
  const offsetZ = -(plan.heightM / 2);

  interface PlacedEnvItem {
    root: THREE.Object3D;
    slug: string;
  }
  const batchesByTemplate = new Map<string, PlacedEnvItem[]>();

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
    const hvId = instance.config?.variantId;
    const template = instance.slug === 'plant-rack'
      ? getTemplate(mapping.entryId, {
          rackTiers: space?.levels.length,
          rackLevelElevationsM: space?.levels.map((entry) => entry.elevationM),
          rackBayWidthM: instance.widthM,
          ...(hvId ? { hardwareVariantId: hvId } : {}),
        })
      : instance.slug === 'grow-light' && mount.kind === 'growing-level'
        ? getTemplate(mapping.entryId, { tierLightMount: true, ...(hvId ? { hardwareVariantId: hvId } : {}) })
        : instance.slug === 'hydro-channel' && instance.widthM > 2.5
          ? getTemplate(mapping.entryId, { channelLengthM: instance.widthM, ...(hvId ? { hardwareVariantId: hvId } : {}) })
          : hvId
            ? getTemplate(mapping.entryId, { hardwareVariantId: hvId })
            : getTemplate(mapping.entryId);
    if (!template) continue;
    const root = template.obj.clone();
    root.name = `asset-instance:${instance.id}:${instance.slug}`;
    // Preserve photoreal PBR/HDR materials untouched; upgrade legacy creative
    // Lambert/Basic materials via cached role map.
    const role = materialRoleForSlug(instance.slug);
    root.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) => getUpgradedEnvironmentMaterial(m, role));
      } else if (mesh.material) {
        if (!isPhotorealMaterial(mesh.material)) {
          mesh.material = getUpgradedEnvironmentMaterial(mesh.material, role);
          mesh.castShadow = !mesh.material.transparent;
          mesh.receiveShadow = !mesh.material.transparent;
        }
      }
    });
    // Footprint (x/z) stretches to the saved instance size. Y keeps physical
    // proportions: deck-bearing fixtures (plant racks, benches, hydro
    // channels and rafts) author their decks at absolute physical heights in
    // 10 cm units — the plant rack at its saved GrowingSpaceLevel elevations —
    // so decks land exactly on the saved levels whatever the instance footprint,
    // and Y keeps the raw 0.1 unit→metre factor. Other equipment keeps its
    // authored shape via the footprint fit so a mounted fan or HVAC box keeps
    // its real proportions. Tier-mounted grow lights follow the length fit
    // only: a suspended bar must never inflate into the tier above when its
    // bay runs deep. Standalone real utility props use uniform fit so tall
    // slim items (signpost, water tap) never distort.
    const rawScaleX = instance.widthM / Math.max(0.001, template.size.x);
    const rawScaleZ = instance.depthM / Math.max(0.001, template.size.z);
    let scaleX = rawScaleX;
    let scaleZ = rawScaleZ;
    let scaleY: number;
    if (ENV_REAL_PROP_SLUGS.has(instance.slug)) {
      const fit = Math.min(rawScaleX, rawScaleZ);
      scaleX = fit;
      scaleY = fit;
      scaleZ = fit;
    } else if (instance.slug === 'plant-rack' || DECK_FIXTURE_SLUGS.has(instance.slug)) {
      scaleY = VOXEL_SIZE_M;
    } else if (instance.slug === 'grow-light' && mount.kind === 'growing-level') {
      scaleY = scaleX;
    } else {
      scaleY = (scaleX + scaleZ) / 2;
    }
    root.scale.set(scaleX, scaleY, scaleZ);
    // Preserve getTemplate()'s horizontal re-centering offset so non-centered
    // builders stay aligned to their exact saved footprint.
    const worldX = offsetX + instance.x + instance.widthM / 2 + template.obj.position.x * scaleX;
    const worldZ = offsetZ + instance.y + instance.depthM / 2 + template.obj.position.z * scaleZ;
    const mountY = level?.elevationM
      ?? (mount.kind === 'environment'
        ? mount.elevationM ?? ENV_MOUNT_DEFAULT_ELEVATION_M[instance.slug] ?? 0
        : mapping.yOffsetM ?? 0);
    root.position.set(worldX, mountY, worldZ);
    root.updateMatrix();
    roots.push(root);

    let list = batchesByTemplate.get(template.cacheKey);
    if (!list) {
      list = [];
      batchesByTemplate.set(template.cacheKey, list);
    }
    list.push({ root, slug: instance.slug });
  }

  // Collapse repeated equipment templates into ONE GPU InstancedMesh per
  // template material while keeping per-instance logical roots intact inside a
  // hidden proxy container so geometry/Box3 inspection stays exact at 0 extra
  // draw calls (collapses Farm 9's 1,300+ fixtures into ~25 draw calls!).
  const proxyGroup = new THREE.Group();
  proxyGroup.name = 'env-instance-proxies';
  proxyGroup.visible = false;
  const instMat = new THREE.Matrix4();
  let batchIdx = 0;

  for (const items of batchesByTemplate.values()) {
    if (items.length === 1) {
      scene.add(items[0]!.root);
      continue;
    }
    const sampleRoot = items[0]!.root;
    const parts: Array<{
      geometry: THREE.BufferGeometry;
      material: THREE.Material;
      localMatrix: THREE.Matrix4;
      castShadow: boolean;
      receiveShadow: boolean;
    }> = [];
    sampleRoot.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!(mesh as unknown as { isMesh?: boolean }).isMesh) return;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!mat || !mesh.geometry) return;
      parts.push({
        geometry: mesh.geometry,
        material: mat,
        localMatrix: localMatrixRelativeTo(mesh, sampleRoot),
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      });
    });

    if (parts.length === 0) {
      for (const item of items) scene.add(item.root);
      continue;
    }

    const holder = new THREE.Group();
    holder.name = `env-inst:${items[0]!.slug}:${batchIdx++}`;
    const allowShadow = items.length < 600;
    for (const part of parts) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, items.length);
      im.castShadow = part.castShadow && allowShadow;
      im.receiveShadow = part.receiveShadow;
      im.frustumCulled = false;
      for (let i = 0; i < items.length; i++) {
        instMat.multiplyMatrices(items[i]!.root.matrix, part.localMatrix);
        im.setMatrixAt(i, instMat);
      }
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingBox();
      im.computeBoundingSphere();
      holder.add(im);
    }
    scene.add(holder);
    instancedRoots.push(holder);

    for (const item of items) {
      proxyGroup.add(item.root);
    }
  }

  if (proxyGroup.children.length > 0) {
    scene.add(proxyGroup);
    instancedRoots.push(proxyGroup);
  }

  return instancedRoots.length > 0 ? [{ roots }, { roots: instancedRoots }] : [{ roots }];
}

export function updateStructures(
  batches: StructureGroup[],
  plan: PlanState,
  scene: THREE.Scene,
  terrainField: TerrainElevationField = FLAT_TERRAIN_FIELD,
): StructureGroup[] {
  disposeStructures(batches);
  return buildStructures(plan, scene, terrainField);
}

export function disposeStructures(batches: StructureGroup[]): void {
  for (const batch of batches) {
    for (const root of batch.roots) {
      // Detach from scene; free GPU instance buffers on InstancedMesh wrappers
      // and freshly merged static geometries while keeping cached template
      // geometries/materials alive.
      root.traverse((child) => {
        if ((child as THREE.InstancedMesh).isInstancedMesh) {
          (child as THREE.InstancedMesh).dispose();
        } else if ((child as THREE.Mesh).isMesh && child.userData?.ownsGeometry) {
          (child as THREE.Mesh).geometry.dispose();
        }
      });
      root.removeFromParent();
    }
    batch.roots.length = 0;
  }
}
