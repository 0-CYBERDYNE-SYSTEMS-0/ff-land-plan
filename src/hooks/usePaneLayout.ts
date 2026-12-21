import { useCallback, useSyncExternalStore } from 'react';
import {
  clampPaneSize,
  DEFAULT_PANE_LAYOUT,
  loadPaneLayout,
  PANE_SPECS,
  savePaneLayout,
  UI_LAYOUT_STORAGE_KEY,
  type PaneLayoutKey,
  type PaneLayoutState,
} from '@/lib/paneLayout';

const listeners = new Set<() => void>();
let cachedLayout: PaneLayoutState | null = null;
let storageBound = false;

function sameLayout(a: PaneLayoutState, b: PaneLayoutState): boolean {
  return (
    a.sidebarWidthPx === b.sidebarWidthPx &&
    a.designerRailWidthPx === b.designerRailWidthPx &&
    a.worldDrawerWidthPx === b.worldDrawerWidthPx &&
    a.worldTreeWidthPx === b.worldTreeWidthPx &&
    a.parcelMapHeightPx === b.parcelMapHeightPx
  );
}

function getSnapshot(): PaneLayoutState {
  if (typeof window === 'undefined') return DEFAULT_PANE_LAYOUT;
  if (cachedLayout === null) {
    cachedLayout = loadPaneLayout();
  }
  return cachedLayout;
}

function getServerSnapshot(): PaneLayoutState {
  return DEFAULT_PANE_LAYOUT;
}

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function ensureStorageListener() {
  if (storageBound || typeof window === 'undefined') return;
  storageBound = true;
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key !== UI_LAYOUT_STORAGE_KEY && event.key !== null) return;
    const next = loadPaneLayout();
    if (!cachedLayout || !sameLayout(cachedLayout, next)) {
      cachedLayout = next;
      notify();
    }
  });
}

function subscribe(listener: () => void): () => void {
  ensureStorageListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function updateLayout(updater: (prev: PaneLayoutState) => PaneLayoutState): void {
  const prev = getSnapshot();
  const next = updater(prev);
  if (sameLayout(prev, next)) return;
  cachedLayout = next;
  savePaneLayout(next);
  notify();
}

export function usePaneLayout() {
  const layout = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setPaneSize = useCallback(
    (key: PaneLayoutKey, sizePx: number, dynamicMax?: number) => {
      updateLayout((prev) => ({
        ...prev,
        [key]: clampPaneSize(key, sizePx, dynamicMax),
      }));
    },
    [],
  );

  const resetPaneSize = useCallback((key: PaneLayoutKey) => {
    updateLayout((prev) => ({
      ...prev,
      [key]: PANE_SPECS[key].default,
    }));
  }, []);

  return { layout, setPaneSize, resetPaneSize };
}
