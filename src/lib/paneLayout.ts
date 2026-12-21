export const UI_LAYOUT_STORAGE_KEY = 'ff-pro:ui-layout:v1';

export interface PaneSpec {
  readonly default: number;
  readonly min: number;
  readonly max: number;
}

export const PANE_SPECS = {
  sidebarWidthPx: { default: 256, min: 192, max: 420 },
  designerRailWidthPx: { default: 360, min: 260, max: 560 },
  worldDrawerWidthPx: { default: 320, min: 260, max: 520 },
  worldTreeWidthPx: { default: 288, min: 240, max: 460 },
  parcelMapHeightPx: { default: 340, min: 240, max: 680 },
} as const satisfies Record<string, PaneSpec>;

export type PaneLayoutKey = keyof typeof PANE_SPECS;
export type PaneLayoutState = Record<PaneLayoutKey, number>;

export const DEFAULT_PANE_LAYOUT: PaneLayoutState = {
  sidebarWidthPx: PANE_SPECS.sidebarWidthPx.default,
  designerRailWidthPx: PANE_SPECS.designerRailWidthPx.default,
  worldDrawerWidthPx: PANE_SPECS.worldDrawerWidthPx.default,
  worldTreeWidthPx: PANE_SPECS.worldTreeWidthPx.default,
  parcelMapHeightPx: PANE_SPECS.parcelMapHeightPx.default,
};

export function clampPaneSize(
  key: PaneLayoutKey,
  value: unknown,
  dynamicMax?: number,
): number {
  const spec = PANE_SPECS[key];
  const numeric = typeof value === 'number' && Number.isFinite(value) ? value : spec.default;
  const upper =
    typeof dynamicMax === 'number' && Number.isFinite(dynamicMax)
      ? Math.max(spec.min, Math.min(spec.max, Math.floor(dynamicMax)))
      : spec.max;
  return Math.round(Math.min(upper, Math.max(spec.min, numeric)));
}

function resolveStorage(explicit?: Pick<Storage, 'getItem' | 'setItem'> | null): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadPaneLayout(storage?: Pick<Storage, 'getItem' | 'setItem'> | null): PaneLayoutState {
  const store = resolveStorage(storage);
  if (!store) return { ...DEFAULT_PANE_LAYOUT };
  try {
    const raw = store.getItem(UI_LAYOUT_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PANE_LAYOUT };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ...DEFAULT_PANE_LAYOUT };
    }
    const record = parsed as Record<string, unknown>;
    return {
      sidebarWidthPx: clampPaneSize('sidebarWidthPx', record.sidebarWidthPx),
      designerRailWidthPx: clampPaneSize('designerRailWidthPx', record.designerRailWidthPx),
      worldDrawerWidthPx: clampPaneSize('worldDrawerWidthPx', record.worldDrawerWidthPx),
      worldTreeWidthPx: clampPaneSize('worldTreeWidthPx', record.worldTreeWidthPx),
      parcelMapHeightPx: clampPaneSize('parcelMapHeightPx', record.parcelMapHeightPx),
    };
  } catch {
    return { ...DEFAULT_PANE_LAYOUT };
  }
}

export function savePaneLayout(
  layout: PaneLayoutState,
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    const normalized: PaneLayoutState = {
      sidebarWidthPx: clampPaneSize('sidebarWidthPx', layout.sidebarWidthPx),
      designerRailWidthPx: clampPaneSize('designerRailWidthPx', layout.designerRailWidthPx),
      worldDrawerWidthPx: clampPaneSize('worldDrawerWidthPx', layout.worldDrawerWidthPx),
      worldTreeWidthPx: clampPaneSize('worldTreeWidthPx', layout.worldTreeWidthPx),
      parcelMapHeightPx: clampPaneSize('parcelMapHeightPx', layout.parcelMapHeightPx),
    };
    store.setItem(UI_LAYOUT_STORAGE_KEY, JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}
