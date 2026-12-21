import { describe, expect, it } from 'vitest';
import {
  clampPaneSize,
  DEFAULT_PANE_LAYOUT,
  loadPaneLayout,
  PANE_SPECS,
  savePaneLayout,
  UI_LAYOUT_STORAGE_KEY,
} from './paneLayout';
import { DISPOSABLE_CACHE_PREFIXES } from './storageCaches';

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    keys: () => [...map.keys()],
  };
}

describe('paneLayout', () => {
  it('uses ff-pro:ui-layout:v1 outside DISPOSABLE_CACHE_PREFIXES and separate from ff-pro:v1', () => {
    expect(UI_LAYOUT_STORAGE_KEY).toBe('ff-pro:ui-layout:v1');
    expect(UI_LAYOUT_STORAGE_KEY).not.toBe('ff-pro:v1');
    for (const prefix of DISPOSABLE_CACHE_PREFIXES) {
      expect(UI_LAYOUT_STORAGE_KEY.startsWith(prefix)).toBe(false);
    }
  });

  it('clamps sizes to spec min/max and optional dynamicMax', () => {
    expect(clampPaneSize('sidebarWidthPx', 50)).toBe(PANE_SPECS.sidebarWidthPx.min);
    expect(clampPaneSize('sidebarWidthPx', 999)).toBe(PANE_SPECS.sidebarWidthPx.max);
    expect(clampPaneSize('sidebarWidthPx', 380, 300)).toBe(300);
    expect(clampPaneSize('sidebarWidthPx', 380, 100)).toBe(PANE_SPECS.sidebarWidthPx.min);
    expect(clampPaneSize('parcelMapHeightPx', Number.NaN)).toBe(PANE_SPECS.parcelMapHeightPx.default);
  });

  it('persists and loads clamped pane sizes without touching ff-pro:v1', () => {
    const store = makeMemoryStorage();
    store.setItem('ff-pro:v1', '{"sentinel":true}');

    const ok = savePaneLayout(
      {
        sidebarWidthPx: 310,
        designerRailWidthPx: 440,
        worldDrawerWidthPx: 380,
        worldTreeWidthPx: 300,
        parcelMapHeightPx: 460,
      },
      store,
    );
    expect(ok).toBe(true);
    expect(store.getItem('ff-pro:v1')).toBe('{"sentinel":true}');
    expect(loadPaneLayout(store)).toEqual({
      sidebarWidthPx: 310,
      designerRailWidthPx: 440,
      worldDrawerWidthPx: 380,
      worldTreeWidthPx: 300,
      parcelMapHeightPx: 460,
    });
  });

  it('falls back cleanly on corrupted or out-of-range persisted JSON', () => {
    const store = makeMemoryStorage();
    store.setItem(UI_LAYOUT_STORAGE_KEY, '{not valid json');
    expect(loadPaneLayout(store)).toEqual(DEFAULT_PANE_LAYOUT);

    store.setItem(UI_LAYOUT_STORAGE_KEY, JSON.stringify({ sidebarWidthPx: 9999, parcelMapHeightPx: -50 }));
    expect(loadPaneLayout(store)).toEqual({
      ...DEFAULT_PANE_LAYOUT,
      sidebarWidthPx: PANE_SPECS.sidebarWidthPx.max,
      parcelMapHeightPx: PANE_SPECS.parcelMapHeightPx.min,
    });
  });
});
