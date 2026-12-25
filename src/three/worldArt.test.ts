import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { PlanState, PlanSurface } from '@/types';
import { cropLibrary } from '@/data/crops';
import { buildGround, disposeGround } from '@/three/ground';
import { getLeafCardTexture } from '@/three/pbrAssets';
import { buildPlants, disposePlants } from '@/three/plants';
import {
  acquireWorldArtSession,
  classifyLeafDetailPattern,
  estimateWorldArtResidentBytes,
  getLoadedWorldArtSlots,
  parseWorldArtFlags,
  setEnabledWorldArtSlotsForTests,
  type WorldArtSession,
  type WorldArtSlot,
} from '@/three/worldArt';

class DeferredImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  complete = false;
  naturalWidth = 0;
  naturalHeight = 0;
  src = '';

  finish(width = 512, height = 512): void {
    this.naturalWidth = width;
    this.naturalHeight = height;
    this.complete = true;
    this.onload?.();
  }
}

function mockImages(): DeferredImage[] {
  const images: DeferredImage[] = [];
  vi.stubGlobal('document', {});
  vi.stubGlobal('Image', class extends DeferredImage {
    constructor() {
      super();
      images.push(this);
    }
  });
  return images;
}

const openScene = {
  surface: 'outdoor' as const,
  hasBotanicalCrops: true,
  hasOutdoorGrass: true,
  hasOrchardOrValleyTrees: true,
};

const allSlots = ['leaf-broad', 'leaf-narrow', 'meadow-detail', 'canopy-orchard'] as const;
const sessions: WorldArtSession[] = [];

function acquire(options: Parameters<typeof acquireWorldArtSession>[0]): WorldArtSession {
  const session = acquireWorldArtSession(options);
  sessions.push(session);
  return session;
}

function requests(images: DeferredImage[]): string[] {
  return images.map((image) => image.src.split('/').at(-1)!);
}

afterEach(() => {
  for (const session of sessions.splice(0)) session.release();
  setEnabledWorldArtSlotsForTests();
  vi.unstubAllGlobals();
});

describe('world art sessions', () => {
  it('is safe to acquire, inspect and release without a DOM or an Image constructor', () => {
    const session = acquire(openScene);
    expect(session.getTexture('leaf-broad')).toBeNull();
    expect(getLeafCardTexture('orchard', session)).toBeNull();
    session.release();
    expect(getLoadedWorldArtSlots()).toEqual([]);
    expect(estimateWorldArtResidentBytes()).toBe(0);
  });

  it('parses independent opt-outs before the hash', () => {
    const all = { leaf: true, meadow: true, canopy: true };
    expect(parseWorldArtFlags('')).toEqual(all);
    expect(parseWorldArtFlags('?ffart=all')).toEqual(all);
    expect(parseWorldArtFlags('?ffart=no-meadow')).toEqual({ ...all, meadow: false });
    expect(parseWorldArtFlags('?ffart=no-canopy')).toEqual({ ...all, canopy: false });
    expect(parseWorldArtFlags('?ffart=all,no-leaf%2Cno-canopy#/farms/1/map')).toEqual({ ...all, leaf: false, canopy: false });
    expect(parseWorldArtFlags('?ffart=none,all')).toEqual({ leaf: false, meadow: false, canopy: false });
    expect(parseWorldArtFlags('#/farms/1/map?ffart=none')).toEqual(all);
  });

  it('normalizes the supported narrow leaf names and defaults to broad', () => {
    const narrow = [
      'wheat', 'corn', 'Sweet Corn', 'winter-rye', ' Winter Rye ', 'onion', 'garlic', 'leek', 'chives',
      'rosemary', 'thyme', 'lavender', 'dill', 'microgreens-mix',
    ];
    expect(narrow.map(classifyLeafDetailPattern)).toEqual(narrow.map(() => 'narrow'));
    expect(['tomato', 'Basil', 'Marigold', 'custom crop'].map(classifyLeafDetailPattern)).toEqual(Array(4).fill('broad'));
  });

  const gates: [string, PlanSurface, boolean, boolean, boolean, readonly WorldArtSlot[]][] = [
    ['outdoor', 'outdoor', true, true, true, allSlots],
    ['outdoor without plants or grass', 'outdoor', false, false, true, ['canopy-orchard']],
    ['enclosed greenhouse', 'greenhouse', true, false, false, ['leaf-broad', 'leaf-narrow']],
    ['greenhouse with a valley', 'greenhouse', true, false, true, ['leaf-broad', 'leaf-narrow', 'canopy-orchard']],
    ['enclosed hoophouse', 'hoophouse', true, false, false, ['leaf-broad', 'leaf-narrow']],
    ['sealed tent', 'tent', true, true, true, ['leaf-broad', 'leaf-narrow']],
    ['mushroom room', 'indoor', false, false, false, []],
    ['warehouse', 'warehouse', true, false, false, ['leaf-broad', 'leaf-narrow']],
  ];
  it.each(gates)('gates requests for %s', (_label, surface, hasBotanicalCrops, hasOutdoorGrass, hasOrchardOrValleyTrees, slots) => {
    const images = mockImages();
    setEnabledWorldArtSlotsForTests(allSlots);
    acquire({ surface, hasBotanicalCrops, hasOutdoorGrass, hasOrchardOrValleyTrees });
    expect(requests(images)).toEqual(slots.map((slot) => `${slot}.webp`));
  });

  it('requests all shipped world art sheets through the Vite base path and omits disabled slots', () => {
    const images = mockImages();
    vi.stubEnv('BASE_URL', '/ff-land-plan/');
    try {
      const fullSession = acquire(openScene);
      expect(images.map((image) => image.src)).toEqual([
        '/ff-land-plan/art/world/leaf-broad.webp',
        '/ff-land-plan/art/world/leaf-narrow.webp',
        '/ff-land-plan/art/world/meadow-detail.webp',
        '/ff-land-plan/art/world/canopy-orchard.webp',
      ]);
      fullSession.release();
      const pilotImages = mockImages();
      setEnabledWorldArtSlotsForTests(['leaf-broad', 'meadow-detail']);
      acquire(openScene);
      expect(pilotImages.map((image) => image.src)).toEqual([
        '/ff-land-plan/art/world/leaf-broad.webp',
        '/ff-land-plan/art/world/meadow-detail.webp',
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('honors comparison flags even when another session has an active sheet', () => {
    const images = mockImages();
    const full = acquire(openScene);
    images.forEach((image) => image.finish());
    const subset = acquire({ ...openScene, search: '?ffart=no-leaf' });
    const disabled = acquire({ ...openScene, search: '?ffart=none' });
    expect(full.getTexture('leaf-broad')).not.toBeNull();
    expect(subset.getTexture('leaf-broad')).toBeNull();
    expect(subset.getTexture('meadow-detail')).toBe(full.getTexture('meadow-detail'));
    expect(disabled.getTexture('meadow-detail')).toBeNull();
    expect(images).toHaveLength(4);
  });

  it('waits for size and completion, ignores stale callbacks, and keeps failed slots empty', () => {
    const images = mockImages();
    setEnabledWorldArtSlotsForTests(['leaf-broad', 'meadow-detail']);
    const session = acquire(openScene);
    const [leaf, meadow] = images;
    leaf!.onload?.();
    leaf!.complete = true;
    leaf!.onload?.();
    expect(session.getTexture('leaf-broad')).toBeNull();
    leaf!.onerror?.();
    leaf!.finish();
    expect(session.getTexture('leaf-broad')).toBeNull();
    const staleLoad = meadow!.onload!;
    session.release();
    meadow!.finish();
    staleLoad();
    expect(getLoadedWorldArtSlots()).toEqual([]);
    expect(estimateWorldArtResidentBytes()).toBe(0);
  });

  it('shares textures, accounts for mipmaps, and releases only slots the scene no longer needs', () => {
    const images = mockImages();
    setEnabledWorldArtSlotsForTests(['leaf-broad', 'meadow-detail']);
    const outside = acquire(openScene);
    const indoors = { ...openScene, surface: 'warehouse' as const };
    const other = acquire(indoors);
    expect(images).toHaveLength(2);
    images.forEach((image) => image.finish(512, 256));
    const leaf = outside.getTexture('leaf-broad')!;
    const meadow = outside.getTexture('meadow-detail')!;
    const leafDisposed = vi.fn();
    const meadowDisposed = vi.fn();
    leaf.addEventListener('dispose', leafDisposed);
    meadow.addEventListener('dispose', meadowDisposed);
    expect(leaf).toBe(other.getTexture('leaf-broad'));
    expect(leaf.version).toBe(1);
    expect(estimateWorldArtResidentBytes()).toBe(2 * 512 * 256 * 4 * (4 / 3));

    outside.updateScene(indoors);
    expect(meadowDisposed).toHaveBeenCalledOnce();
    expect(images).toHaveLength(2);
    expect(estimateWorldArtResidentBytes()).toBe(512 * 256 * 4 * (4 / 3));
    leaf.generateMipmaps = false;
    expect(estimateWorldArtResidentBytes()).toBe(512 * 256 * 4);
    outside.release();
    expect(leafDisposed).not.toHaveBeenCalled();
    other.release();
    other.release();
    expect(leafDisposed).toHaveBeenCalledOnce();
    expect(estimateWorldArtResidentBytes()).toBe(0);
  });

  it('disposes all shipped sheets after each of five consecutive World switches', () => {
    const images = mockImages();
    const data = new Uint8ClampedArray(512 * 512 * 4);
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) }),
    });
    const disposed = vi.fn();
    for (let i = 0; i < 5; i++) {
      const session = acquire({ ...openScene, scene: new THREE.Scene() });
      for (const image of images.slice(i * 4)) image.finish(512, 512);
      expect(getLoadedWorldArtSlots()).toEqual([...allSlots]);
      expect(estimateWorldArtResidentBytes()).toBeLessThan(32 * 1024 * 1024);
      for (const slot of getLoadedWorldArtSlots()) session.getTexture(slot)!.addEventListener('dispose', disposed);
      session.release();
      expect(getLoadedWorldArtSlots()).toEqual([]);
      expect(estimateWorldArtResidentBytes()).toBe(0);
      expect(disposed).toHaveBeenCalledTimes(4 * (i + 1));
    }
  });

  it('loads an enabled sRGB canopy with coverage-preserving manual mipmaps', () => {
    const images = mockImages();
    const data = new Uint8ClampedArray(4 * 4 * 4);
    data.set([120, 160, 64, 180, 120, 160, 64, 180]);
    vi.stubGlobal('document', {
      createElement: () => ({ getContext: () => ({ drawImage() {}, getImageData: () => ({ data }) }) }),
    });
    setEnabledWorldArtSlotsForTests(['canopy-orchard']);
    const session = acquire(openScene);
    images[0]!.finish(4, 4);
    const texture = session.getTexture('canopy-orchard')!;
    const mips = texture.mipmaps as { data: Uint8Array; width: number; height: number }[];
    expect(texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(texture.generateMipmaps).toBe(false);
    expect(mips.map(({ width, height }) => [width, height])).toEqual([[4, 4], [2, 2], [1, 1]]);
    expect([...mips[1]!.data.slice(8, 12)]).toEqual([120, 160, 64, 108]);
    expect(mips[2]!.data[3]).toBeGreaterThanOrEqual(108);
    expect(estimateWorldArtResidentBytes()).toBe((16 + 4 + 1) * 4);
  });
});

function materialShader(mesh: THREE.Mesh, scene: THREE.Scene) {
  const { material, geometry } = mesh;
  if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error(`Expected a standard material on ${mesh.name}`);
  const renderer = {} as THREE.WebGLRenderer;
  const shader = { ...THREE.ShaderLib.standard, uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib.standard.uniforms) };
  material.onBeforeRender(renderer, scene, new THREE.PerspectiveCamera(), geometry, mesh, new THREE.Group());
  material.onBeforeCompile(shader as Parameters<THREE.Material['onBeforeCompile']>[0], renderer);
  return shader;
}

it('updates foliage and tuft uniforms with zero draw-call delta and isolates wildflowers', () => {
  const scene = new THREE.Scene();
  const plan: PlanState = {
    farmId: 1, widthM: 4, heightM: 4, cellM: 0.5, allowOutsideBeds: true,
    ground: { '2,2': 'raised-bed' }, planting: { '2,2': 1, '3,2': 3 }, updatedAt: '2026-12-23',
  };
  const ground = buildGround(plan, scene);
  const plants = buildPlants(plan, new Map(cropLibrary.map((crop) => [crop.id, crop])), scene);
  const grass = scene.getObjectByName('MeadowGrassBlades') as THREE.Mesh;
  const flowers = scene.getObjectByName('MeadowWildflowers') as THREE.Mesh;
  const wheat = [...plants.find((batch) => batch.cropId === 3)!.stages.values()][0]!.mesh;
  const countDraws = () => {
    let draws = 0;
    scene.traverseVisible((object) => {
      if (object instanceof THREE.Mesh && (!(object instanceof THREE.InstancedMesh) || object.count > 0)) draws++;
    });
    return draws;
  };
  const baseline = countDraws();
  const images = mockImages();
  try {
    setEnabledWorldArtSlotsForTests(['leaf-broad', 'meadow-detail']);
    const session = acquire({ ...openScene, scene });
    const grassShader = materialShader(grass, scene);
    const foliageShader = materialShader(wheat, scene);
    const flowerShader = materialShader(flowers, scene);
    const placeholder = foliageShader.uniforms.uLeafDetailMap!.value as THREE.DataTexture;
    const disposePlaceholder = vi.fn();
    placeholder.addEventListener('dispose', disposePlaceholder);
    expect([...placeholder.image.data!]).toEqual([128, 128, 128, 255]);
    expect(grassShader.uniforms.uMeadowDetailMap!.value).toBe(placeholder);
    expect(grassShader.uniforms.uMeadowDetailStrength!.value).toBe(0);
    expect(foliageShader.uniforms.uLeafDetailStrength!.value).toBe(0);
    expect(foliageShader.fragmentShader).toContain('vec3(1.12, 1.08, 0.72)');
    expect(foliageShader.fragmentShader).toContain('(0.24 + 0.65 * ffBack)');
    expect(foliageShader.fragmentShader).toContain('mix(ffBaseSss, ffEnhSss, ffLeafBlend)');
    expect(flowerShader.fragmentShader).not.toContain('uMeadowDetailMap');

    images.forEach((image) => image.finish());
    expect(foliageShader.uniforms.uLeafDetailMap!.value).toBe(session.getTexture('leaf-broad'));
    expect(grassShader.uniforms.uMeadowDetailMap!.value).toBe(session.getTexture('meadow-detail'));
    expect(grassShader.uniforms.uMeadowDetailStrength!.value).toBe(1);
    expect(foliageShader.uniforms.uLeafDetailStrength!.value).toBe(1);

    setEnabledWorldArtSlotsForTests(['leaf-broad', 'leaf-narrow', 'meadow-detail']);
    session.updateScene(openScene);
    expect(foliageShader.uniforms.uLeafDetailMap!.value).toBe(session.getTexture('leaf-broad'));
    images.at(-1)!.finish();
    expect(foliageShader.uniforms.uLeafDetailMap!.value).toBe(session.getTexture('leaf-narrow'));
    expect(countDraws()).toBe(baseline);

    session.release();
    expect(disposePlaceholder).toHaveBeenCalledOnce();
    expect(foliageShader.uniforms.uLeafDetailMap!.value).toBeNull();
  } finally {
    disposeGround(ground);
    disposePlants(plants);
  }
});
