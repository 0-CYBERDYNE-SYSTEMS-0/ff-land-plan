import * as THREE from 'three';
import type { PlanSurface } from '@/types';
import { createOrchardCanopyTexture } from '@/three/pbrAssets';

export type WorldArtSlot = 'leaf-broad' | 'leaf-narrow' | 'meadow-detail' | 'canopy-orchard';
type DetailSlot = Exclude<WorldArtSlot, 'canopy-orchard'>;
type LeafDetailPattern = 'broad' | 'narrow';

// Only list sheets shipped in public/art/world. Unlisted slots never issue requests.
export const ENABLED_WORLD_ART_PATHS: Partial<Record<WorldArtSlot, string>> = {
  'leaf-broad': 'art/world/leaf-broad.webp',
  'leaf-narrow': 'art/world/leaf-narrow.webp',
  'meadow-detail': 'art/world/meadow-detail.webp',
  'canopy-orchard': 'art/world/canopy-orchard.webp',
};
const SHIPPED_SLOTS: readonly WorldArtSlot[] = Object.keys(ENABLED_WORLD_ART_PATHS) as WorldArtSlot[];
export let ENABLED_WORLD_ART_SLOTS: ReadonlySet<WorldArtSlot> = new Set(SHIPPED_SLOTS);

export function setEnabledWorldArtSlotsForTests(slots: Iterable<WorldArtSlot> = SHIPPED_SLOTS): void {
  ENABLED_WORLD_ART_SLOTS = new Set(slots);
}

export function parseWorldArtFlags(search: string): { leaf: boolean; meadow: boolean; canopy: boolean } {
  const flags = new Set(new URLSearchParams(search.split('#', 1)[0]).getAll('ffart')
    .flatMap((value) => value.split(',').map((flag) => flag.trim())));
  const enabled = !flags.has('none');
  return { leaf: enabled && !flags.has('no-leaf'), meadow: enabled && !flags.has('no-meadow'), canopy: enabled && !flags.has('no-canopy') };
}

const NARROW_LEAVES = new Set([
  'wheat', 'corn', 'sweet-corn', 'winter-rye', 'onion', 'garlic', 'leek', 'chives',
  'rosemary', 'thyme', 'lavender', 'dill', 'microgreens-mix',
]);

export function classifyLeafDetailPattern(slugOrName: string): LeafDetailPattern {
  return NARROW_LEAVES.has(slugOrName.trim().toLowerCase().replace(/\s+/g, '-')) ? 'narrow' : 'broad';
}

interface WorldArtSceneContent {
  surface: PlanSurface;
  hasBotanicalCrops: boolean;
  hasOutdoorGrass: boolean;
  hasOrchardOrValleyTrees: boolean;
}

interface WorldArtSessionOptions extends WorldArtSceneContent {
  search?: string;
  scene?: THREE.Scene;
}

export interface WorldArtSession {
  hasSlot(slot: WorldArtSlot): boolean;
  getTexture(slot: WorldArtSlot): THREE.Texture | null;
  updateScene(content: WorldArtSceneContent): void;
  release(): void;
}

interface ArtEntry {
  refs: number;
  image: HTMLImageElement | null;
  texture: THREE.Texture | null;
}

const artCache = new Map<WorldArtSlot, ArtEntry>();
const sceneSlots = new WeakMap<THREE.Scene, ReadonlySet<WorldArtSlot>>();
let sessionCount = 0;
let neutralDetail: THREE.DataTexture | null = null;

function getNeutralDetail(): THREE.DataTexture | null {
  if (sessionCount === 0) return null;
  if (!neutralDetail) {
    neutralDetail = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
    neutralDetail.needsUpdate = true;
  }
  return neutralDetail;
}

function clearPendingImage(entry: ArtEntry): void {
  if (entry.image) {
    entry.image.onload = null;
    entry.image.onerror = null;
    entry.image = null;
  }
}

function retainSlot(slot: WorldArtSlot): void {
  const cached = artCache.get(slot);
  if (cached) {
    cached.refs++;
    return;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;

  const image = new Image();
  const entry: ArtEntry = { refs: 1, image, texture: null };
  artCache.set(slot, entry);
  image.onload = () => {
    if (entry.image !== image || !image.complete || image.naturalWidth <= 0 || image.naturalHeight <= 0) return;
    clearPendingImage(entry);
    const texture = slot === 'canopy-orchard' ? createOrchardCanopyTexture(image) : new THREE.Texture(image);
    if (!texture) return;
    texture.name = `WorldArt:${slot}`;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.needsUpdate = true;
    entry.texture = texture;
  };
  image.onerror = () => clearPendingImage(entry);
  const relPath = ENABLED_WORLD_ART_PATHS[slot] ?? `art/world/${slot}.webp`;
  image.src = `${import.meta.env?.BASE_URL ?? '/'}${relPath}`;
}

function releaseSlot(slot: WorldArtSlot): void {
  const entry = artCache.get(slot);
  if (!entry || --entry.refs > 0) return;
  clearPendingImage(entry);
  artCache.delete(slot);
  entry.texture?.dispose();
  entry.texture = null;
}

function textureFor(slots: ReadonlySet<WorldArtSlot>, slot: WorldArtSlot): THREE.Texture | null {
  return slots.has(slot) ? artCache.get(slot)?.texture ?? null : null;
}

export function acquireWorldArtSession(options: WorldArtSessionOptions): WorldArtSession {
  const flags = parseWorldArtFlags(options.search ?? '');
  const slots = new Set<WorldArtSlot>();
  const scene = options.scene;
  let released = false;
  sessionCount++;
  if (scene) sceneSlots.set(scene, slots);

  function updateScene(content: WorldArtSceneContent): void {
    if (released) return;
    const { surface, hasBotanicalCrops, hasOutdoorGrass, hasOrchardOrValleyTrees } = content;
    const openOrGlazed = surface === 'outdoor' || surface === 'greenhouse' || surface === 'hoophouse';
    const wanted = new Set<WorldArtSlot>();
    if (flags.leaf && hasBotanicalCrops) {
      wanted.add('leaf-broad');
      wanted.add('leaf-narrow');
    }
    if (flags.meadow && openOrGlazed && hasOutdoorGrass) wanted.add('meadow-detail');
    if (flags.canopy && openOrGlazed && hasOrchardOrValleyTrees) wanted.add('canopy-orchard');

    for (const slot of slots) {
      if (wanted.has(slot) && ENABLED_WORLD_ART_SLOTS.has(slot)) continue;
      slots.delete(slot);
      releaseSlot(slot);
    }
    for (const slot of wanted) {
      if (slots.has(slot) || !ENABLED_WORLD_ART_SLOTS.has(slot)) continue;
      slots.add(slot);
      retainSlot(slot);
    }
  }

  updateScene(options);
  return {
    hasSlot: (slot) => slots.has(slot),
    getTexture: (slot) => textureFor(slots, slot),
    updateScene,
    release() {
      if (released) return;
      released = true;
      if (scene && sceneSlots.get(scene) === slots) sceneSlots.delete(scene);
      for (const slot of slots) releaseSlot(slot);
      slots.clear();
      if (--sessionCount === 0) {
        neutralDetail?.dispose();
        neutralDetail = null;
      }
    },
  };
}

/** Cached materials keep the scene's slot set, which is emptied on release. The
 * uniforms resolve the live texture at render time, including after decode. */
export function bindWorldArtDetail(material: THREE.Material, slot: DetailSlot | null) {
  let slots: ReadonlySet<WorldArtSlot> | undefined;
  material.onBeforeRender = (_renderer, scene) => { slots = sceneSlots.get(scene); };
  const detail = () => {
    if (!slots || !slot) return null;
    return textureFor(slots, slot) ?? (slot === 'leaf-narrow' ? textureFor(slots, 'leaf-broad') : null);
  };
  return {
    map: { get value() { return detail() ?? getNeutralDetail(); } },
    strength: { get value() { return detail() ? 1 : 0; } },
  };
}

export function getLoadedWorldArtSlots(): WorldArtSlot[] {
  return [...artCache].filter(([, entry]) => entry.texture).map(([slot]) => slot);
}

/** RGBA8 sheet allocation. The shared 1×1 shader fallback is not a loaded sheet. */
export function estimateWorldArtResidentBytes(): number {
  let bytes = 0;
  for (const { texture } of artCache.values()) {
    if (!texture) continue;
    if (texture.mipmaps.length) {
      // The manual canopy pyramid includes its base level.
      for (const { width, height } of texture.mipmaps) bytes += width * height * 4;
    } else {
      const { naturalWidth, naturalHeight } = texture.image as HTMLImageElement;
      bytes += naturalWidth * naturalHeight * 4 * (texture.generateMipmaps ? 4 / 3 : 1);
    }
  }
  return bytes;
}
