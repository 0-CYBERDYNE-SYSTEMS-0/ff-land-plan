import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';

describe('pbrAssets repeated texture upload lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('marks repeated clones for GPU upload from TextureLoader onLoad even when the 1x1 base texture is never rendered', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    vi.stubGlobal('Image', class {});

    const pendingLoads: Array<{
      tex: THREE.Texture<HTMLImageElement>;
      onLoad?: (t: THREE.Texture<HTMLImageElement>) => void;
    }> = [];
    vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_url, onLoad) => {
      const tex = new THREE.Texture() as THREE.Texture<HTMLImageElement>;
      pendingLoads.push({ tex, onLoad });
      return tex;
    });

    const { getPbrTextureSet } = await import('@/three/pbrAssets');
    const repeated = getPbrTextureSet('bark', 1, 2);

    expect(pendingLoads).toHaveLength(3);
    expect(repeated.map).not.toBeNull();
    expect(repeated.normalMap).not.toBeNull();
    expect(repeated.roughnessMap).not.toBeNull();

    // Before image decode finishes, clones stay at version 0 so WebGL never warns.
    expect(repeated.map!.version).toBe(0);
    expect(repeated.normalMap!.version).toBe(0);
    expect(repeated.roughnessMap!.version).toBe(0);

    // Simulate TextureLoader finishing async decode WITHOUT ever calling base.onUpdate.
    const decodedImage = { complete: true, naturalWidth: 512, width: 512 } as HTMLImageElement;
    for (const entry of pendingLoads) {
      entry.tex.image = decodedImage;
      entry.tex.needsUpdate = true;
      entry.onLoad?.(entry.tex);
    }

    expect(repeated.map!.version).toBeGreaterThan(0);
    expect(repeated.normalMap!.version).toBeGreaterThan(0);
    expect(repeated.roughnessMap!.version).toBeGreaterThan(0);
    expect(repeated.map!.repeat.x).toBe(1);
    expect(repeated.map!.repeat.y).toBe(2);
    expect(repeated.map!.image).toBe(decodedImage);
  });
});
