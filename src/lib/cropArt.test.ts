import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CropIllustration } from '@/components/crops/CropIllustration';
import {
  getCropArtCell,
  getCropArtSnapshot,
  isCropArtDisabled,
  markCropArtError,
  requestCropArt,
  resetCropArtForTests,
  resolveCropArtUrl,
} from '@/lib/cropArt';
import { CROP_ART_MANIFEST } from '@/lib/cropArtManifest';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { drawPlanStatic, renderPlanToPng } from '@/lib/renderPlan';
import type { Crop, PlanState } from '@/types';

function makeCrop(overrides: Partial<Crop> = {}): Crop {
  return {
    id: 1,
    name: 'Tomato',
    scientificName: 'Solanum lycopersicum',
    category: 'vegetable',
    growthDays: 75,
    waterNeedMmDay: 5,
    nitrogenNeed: 'high',
    sunRequirement: 'full',
    minTempC: 10,
    maxTempC: 32,
    yieldTonHa: 40,
    colorHex: '#e53935',
    description: null,
    isCustom: false,
    slug: 'tomato',
    emoji: '🍅',
    ...overrides,
  };
}

function makePlan(planting: Record<string, number>, widthM = 4, heightM = 4): PlanState {
  return {
    farmId: 1,
    widthM,
    heightM,
    cellM: 0.25,
    ground: {},
    planting,
    allowOutsideBeds: true,
    updatedAt: '2026-12-23T00:00:00.000Z',
  };
}

interface CanvasCallLog {
  ops: Array<{ op: string; args: unknown[] }>;
  ctx: CanvasRenderingContext2D;
}

function makeMockCtx(): CanvasCallLog {
  const ops: Array<{ op: string; args: unknown[] }> = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    clearRect: (...args: unknown[]) => ops.push({ op: 'clearRect', args }),
    fillRect: (...args: unknown[]) => ops.push({ op: 'fillRect', args }),
    strokeRect: (...args: unknown[]) => ops.push({ op: 'strokeRect', args }),
    save: () => ops.push({ op: 'save', args: [] }),
    restore: () => ops.push({ op: 'restore', args: [] }),
    beginPath: () => ops.push({ op: 'beginPath', args: [] }),
    closePath: () => ops.push({ op: 'closePath', args: [] }),
    rect: (...args: unknown[]) => ops.push({ op: 'rect', args }),
    roundRect: (...args: unknown[]) => ops.push({ op: 'roundRect', args }),
    clip: () => ops.push({ op: 'clip', args: [] }),
    moveTo: (...args: unknown[]) => ops.push({ op: 'moveTo', args }),
    lineTo: (...args: unknown[]) => ops.push({ op: 'lineTo', args }),
    arc: (...args: unknown[]) => ops.push({ op: 'arc', args }),
    fill: () => ops.push({ op: 'fill', args: [] }),
    stroke: () => ops.push({ op: 'stroke', args: [] }),
    setLineDash: () => {},
    translate: (...args: unknown[]) => ops.push({ op: 'translate', args }),
    rotate: (...args: unknown[]) => ops.push({ op: 'rotate', args }),
    scale: (...args: unknown[]) => ops.push({ op: 'scale', args }),
    fillText: (...args: unknown[]) => ops.push({ op: 'fillText', args }),
    drawImage: (...args: unknown[]) => ops.push({ op: 'drawImage', args }),
  } as unknown as CanvasRenderingContext2D;
  return { ops, ctx };
}

class MockImage {
  static instances: MockImage[] = [];
  src = '';
  decoding = '';
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  decodeImpl: (() => Promise<void>) | null = null;

  constructor() {
    MockImage.instances.push(this);
  }

  decode(): Promise<void> {
    if (this.decodeImpl) return this.decodeImpl();
    return Promise.resolve();
  }
}

const originalImage = globalThis.Image;
const originalWindow = (globalThis as { window?: unknown }).window;
const originalDocument = (globalThis as { document?: unknown }).document;

describe('cropArt', () => {
  beforeEach(() => {
    MockImage.instances = [];
    resetCropArtForTests();
    vi.stubGlobal('Image', MockImage as unknown as typeof Image);
  });

  afterEach(() => {
    resetCropArtForTests();
    vi.stubGlobal('Image', originalImage);
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      vi.stubGlobal('window', originalWindow);
    }
    if (originalDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      vi.stubGlobal('document', originalDocument);
    }
  });

  it('matches manifest dimensions and maps all 70 built-in catalog crops uniquely', () => {
    expect(CROP_ART_MANIFEST.atlasPath).toBe('art/crops-atlas.webp');
    expect(CROP_ART_MANIFEST.cols).toBe(10);
    expect(CROP_ART_MANIFEST.rows).toBe(7);
    expect(CROP_ART_MANIFEST.cellPx).toBe(88);
    expect(CROP_ART_MANIFEST.insetPx).toBe(5);
    expect(Object.keys(CROP_ART_MANIFEST.bySlug)).toHaveLength(70);

    const allBuiltIn = [...cropLibrary, ...extendedCropLibrary];
    expect(allBuiltIn).toHaveLength(70);
    const seenCells = new Set<string>();
    for (const crop of allBuiltIn) {
      const cell = getCropArtCell(CROP_ART_MANIFEST, crop);
      expect(cell, `Missing art cell for ${crop.slug} (${crop.name})`).not.toBeNull();
      expect(cell!.col).toBeGreaterThanOrEqual(0);
      expect(cell!.col).toBeLessThan(CROP_ART_MANIFEST.cols);
      expect(cell!.row).toBeGreaterThanOrEqual(0);
      expect(cell!.row).toBeLessThan(CROP_ART_MANIFEST.rows);
      const key = `${cell!.col},${cell!.row}`;
      expect(seenCells.has(key), `Duplicate cell ${key} for ${crop.slug}`).toBe(false);
      seenCells.add(key);
    }
  });

  it('looks up cells by slug independent of sort order and ignores prototype keys', () => {
    const cropsA = [
      makeCrop({ id: 1, slug: 'tomato' }),
      makeCrop({ id: 2, slug: 'basil' }),
      makeCrop({ id: 3, slug: 'thyme' }),
    ];
    const cropsB = [...cropsA].reverse();

    expect(cropsA.map((c) => getCropArtCell(CROP_ART_MANIFEST, c))).toEqual([
      { col: 0, row: 0 },
      { col: 1, row: 0 },
      { col: 9, row: 1 },
    ]);
    expect(cropsB.map((c) => getCropArtCell(CROP_ART_MANIFEST, c))).toEqual([
      { col: 9, row: 1 },
      { col: 1, row: 0 },
      { col: 0, row: 0 },
    ]);

    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 4, slug: 'toString' }))).toBeNull();
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 5, slug: 'constructor' }))).toBeNull();
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 6, slug: undefined }))).toBeNull();
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 7, slug: 'unknown-crop' }))).toBeNull();
  });

  it('rejects custom crops even when slug matches a built-in entry', () => {
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 1000, isCustom: false, slug: 'tomato' }))).toBeNull();
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 1042, isCustom: true, slug: 'basil' }))).toBeNull();
    expect(getCropArtCell(CROP_ART_MANIFEST, makeCrop({ id: 1, isCustom: true, slug: 'marigold' }))).toBeNull();
  });

  it('normalizes BASE_URL slash and honors ?ffart=none|no-crops', async () => {
    expect(resolveCropArtUrl('art/crops-atlas.webp')).toBe('/art/crops-atlas.webp');
    expect(resolveCropArtUrl('/art/crops-atlas.webp')).toBe('/art/crops-atlas.webp');

    vi.stubGlobal('window', { location: { search: '?ffart=none' } });
    expect(isCropArtDisabled()).toBe(true);
    await requestCropArt();
    expect(getCropArtSnapshot().status).toBe('idle');
    expect(MockImage.instances).toHaveLength(0);

    vi.stubGlobal('window', { location: { search: '?ffart=no-crops' } });
    expect(isCropArtDisabled()).toBe(true);
    await requestCropArt();
    expect(getCropArtSnapshot().status).toBe('idle');
    expect(MockImage.instances).toHaveLength(0);

    vi.stubGlobal('window', { location: { search: '?ffview=map' } });
    expect(isCropArtDisabled()).toBe(false);
  });

  it('transitions idle -> loading -> ready -> error with distinct cache keys for static-layer invalidation', async () => {
    const idleSnap = getCropArtSnapshot();
    expect(idleSnap.status).toBe('idle');
    expect(idleSnap.decodedAtlas).toBeNull();

    const p = requestCropArt();
    const loadingSnap = getCropArtSnapshot();
    expect(loadingSnap.status).toBe('loading');
    expect(loadingSnap.decodedAtlas).toBeNull();
    expect(loadingSnap.cacheKey).not.toBe(idleSnap.cacheKey);

    await vi.waitFor(() => expect(MockImage.instances).toHaveLength(1));
    const img = MockImage.instances[0]!;
    expect(img.src).toBe('/art/crops-atlas.webp');

    img.onload?.();
    await p;

    const readySnap = getCropArtSnapshot();
    expect(readySnap.status).toBe('ready');
    expect(readySnap.decodedAtlas?.image).toBe(img);
    expect(readySnap.cacheKey).not.toBe(loadingSnap.cacheKey);

    markCropArtError();
    const errSnap = getCropArtSnapshot();
    expect(errSnap.status).toBe('error');
    expect(errSnap.decodedAtlas).toBeNull();
    expect(errSnap.cacheKey).not.toBe(readySnap.cacheKey);
  });

  it('falls back cleanly when image load or decode fails', async () => {
    const p1 = requestCropArt();
    await vi.waitFor(() => expect(MockImage.instances).toHaveLength(1));
    MockImage.instances[0]!.onerror?.();
    await p1;
    expect(getCropArtSnapshot().status).toBe('error');
    expect(getCropArtSnapshot().decodedAtlas).toBeNull();

    resetCropArtForTests();
    const p2 = requestCropArt();
    await vi.waitFor(() => expect(MockImage.instances).toHaveLength(2));
    MockImage.instances[1]!.decodeImpl = () => Promise.reject(new Error('bad webp'));
    MockImage.instances[1]!.onload?.();
    await p2;
    expect(getCropArtSnapshot().status).toBe('error');
    expect(getCropArtSnapshot().decodedAtlas).toBeNull();
  });

  it('respects the 15 vs 16 px threshold and custom/unmapped fallbacks in drawPlanStatic', () => {
    const tomato = makeCrop({ id: 1, slug: 'tomato', emoji: '🍅', colorHex: '#e53935' });
    const basil = makeCrop({ id: 2, slug: 'basil', emoji: '🌿', colorHex: '#2e7d32' });
    const custom = makeCrop({ id: 1001, isCustom: true, slug: 'tomato', emoji: '🧪', colorHex: '#7e57c2' });
    const unmapped = makeCrop({ id: 50, slug: 'saffron', emoji: '🌸', colorHex: '#ff7043' });
    const cropById = new Map<number, Crop>([
      [tomato.id, tomato],
      [basil.id, basil],
      [custom.id, custom],
      [unmapped.id, unmapped],
    ]);
    const plan = makePlan({
      '0,0': tomato.id,
      '1,0': basil.id,
      '2,0': custom.id,
      '3,0': unmapped.id,
    });
    const fakeImage = {} as CanvasImageSource;
    const cropArt = {
      image: fakeImage,
      manifest: CROP_ART_MANIFEST,
      atlasUrl: '/art/crops-atlas.webp',
    };

    // Below 16px: colored cells only, no drawImage and no fillText for crops
    const log15 = makeMockCtx();
    drawPlanStatic(log15.ctx, plan, {
      cellPx: 15,
      offsetX: 0,
      offsetY: 0,
      cropById,
      viewW: 400,
      viewH: 400,
      theme: 'light',
      cropArt,
    });
    expect(log15.ops.filter((o) => o.op === 'drawImage')).toHaveLength(0);
    expect(log15.ops.filter((o) => o.op === 'fillText')).toHaveLength(0);

    // At 16px: drawImage after pill fill for tomato + basil, fillText fallback for custom + unmapped
    const log16 = makeMockCtx();
    drawPlanStatic(log16.ctx, plan, {
      cellPx: 16,
      offsetX: 10,
      offsetY: 20,
      cropById,
      viewW: 400,
      viewH: 400,
      theme: 'light',
      cropArt,
    });
    const drawImages = log16.ops.filter((o) => o.op === 'drawImage');
    const fillTexts = log16.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
    expect(drawImages).toHaveLength(2);
    // drawSize = Math.round(16 * 0.78) = 12, offset = (16 - 12) / 2 = 2; cellPx=88, insetPx=5 -> inner=78
    expect(drawImages[0]!.args).toEqual([fakeImage, 5, 5, 78, 78, 12, 22, 12, 12]);
    expect(drawImages[1]!.args).toEqual([fakeImage, 93, 5, 78, 78, 28, 22, 12, 12]);
    expect(fillTexts).toContain('🧪');
    expect(fillTexts).toContain('🌸');
    expect(fillTexts).not.toContain('🍅');
    expect(fillTexts).not.toContain('🌿');

    // Pill fill happens before drawImage
    const firstFillIdx = log16.ops.findIndex((o) => o.op === 'fill');
    const firstDrawIdx = log16.ops.findIndex((o) => o.op === 'drawImage');
    expect(firstFillIdx).toBeGreaterThanOrEqual(0);
    expect(firstFillIdx).toBeLessThan(firstDrawIdx);

    // Default-OFF (no cropArt): falls back to emoji for all crops
    const logNoArt = makeMockCtx();
    drawPlanStatic(logNoArt.ctx, plan, {
      cellPx: 16,
      offsetX: 0,
      offsetY: 0,
      cropById,
      viewW: 400,
      viewH: 400,
      theme: 'light',
    });
    expect(logNoArt.ops.filter((o) => o.op === 'drawImage')).toHaveLength(0);
    const noArtTexts = logNoArt.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
    expect(noArtTexts).toEqual(expect.arrayContaining(['🍅', '🌿', '🧪', '🌸']));
  });

  it('never draws crop art inside renderPlanToPng even when atlas is ready', async () => {
    const p = requestCropArt();
    await vi.waitFor(() => expect(MockImage.instances).toHaveLength(1));
    MockImage.instances[0]!.onload?.();
    await p;
    expect(getCropArtSnapshot().status).toBe('ready');

    const log = makeMockCtx();
    const fakeBlob = new Blob(['png'], { type: 'image/png' });
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => log.ctx,
        toBlob: (cb: (b: Blob | null) => void) => cb(fakeBlob),
      }),
    });

    const tomato = makeCrop({ id: 1, slug: 'tomato', emoji: '🍅' });
    const plan = makePlan({ '0,0': tomato.id });
    const blob = await renderPlanToPng(plan, [tomato], 'Test Plan');

    expect(blob).toBe(fakeBlob);
    expect(log.ops.filter((o) => o.op === 'drawImage')).toHaveLength(0);
    expect(log.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0])).toContain('🍅');
  });

  it('renders fallback before decode/after error and cropped <img> when ready', async () => {
    const tomato = makeCrop({ id: 1, slug: 'tomato' });
    const custom = makeCrop({ id: 1000, isCustom: true, slug: 'tomato' });
    const unmapped = makeCrop({ id: 99, slug: 'saffron' });

    const beforeHtml = renderToStaticMarkup(
      createElement(CropIllustration, {
        crop: tomato,
        className: 'w-7 h-7',
        fallback: createElement('span', null, 'FALLBACK'),
      }),
    );
    expect(beforeHtml).toBe('<span>FALLBACK</span>');

    const p = requestCropArt();
    await vi.waitFor(() => expect(MockImage.instances).toHaveLength(1));
    MockImage.instances[0]!.onload?.();
    await p;

    const readyHtml = renderToStaticMarkup(
      createElement(CropIllustration, {
        crop: tomato,
        className: 'w-7 h-7',
        fallback: createElement('span', null, 'FALLBACK'),
      }),
    );
    expect(readyHtml).toContain('<img');
    expect(readyHtml).toContain('src="/art/crops-atlas.webp"');
    expect(readyHtml).toContain('alt=""');
    expect(readyHtml).toContain('aria-hidden="true"');
    expect(readyHtml).toContain('draggable="false"');
    expect(readyHtml).toContain('overflow-hidden');
    expect(readyHtml).toContain(`width:${(880 / 78) * 100}%`);
    expect(readyHtml).toContain(`height:${(616 / 78) * 100}%`);
    expect(readyHtml).toContain(`left:${(-5 / 78) * 100}%`);
    expect(readyHtml).toContain(`top:${(-5 / 78) * 100}%`);

    const customHtml = renderToStaticMarkup(
      createElement(CropIllustration, {
        crop: custom,
        className: 'w-7 h-7',
        fallback: createElement('span', null, 'CUSTOM'),
      }),
    );
    expect(customHtml).toBe('<span>CUSTOM</span>');

    const unmappedHtml = renderToStaticMarkup(
      createElement(CropIllustration, {
        crop: unmapped,
        className: 'w-7 h-7',
        fallback: createElement('span', null, 'UNMAPPED'),
      }),
    );
    expect(unmappedHtml).toBe('<span>UNMAPPED</span>');

    markCropArtError();
    const errorHtml = renderToStaticMarkup(
      createElement(CropIllustration, {
        crop: tomato,
        className: 'w-7 h-7',
        fallback: createElement('span', null, 'FALLBACK'),
      }),
    );
    expect(errorHtml).toBe('<span>FALLBACK</span>');
  });
});
