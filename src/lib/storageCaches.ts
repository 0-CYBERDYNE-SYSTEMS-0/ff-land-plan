// Refetchable external-API cache management for localStorage.
// Kept in a side-effect-free module so callers (store, backup/restore, UI) can
// evict disposable caches without triggering store boot/migration side effects.

/** Refetchable external-API cache prefixes that can be safely evicted if
 * localStorage hits browser quota during an authoritative workspace save. */
export const DISPOSABLE_CACHE_PREFIXES = [
  'ff-pro:weather:',
  'ff-pro:climate:',
  'ff-pro:soil:',
  'ff-pro:light:',
  'ff-pro:seasons:',
  'ff-pro:cmip6:',
  'ff-pro:simenv:',
] as const;

/** Evict only refetchable external-API caches from localStorage; never touches
 * workspace state, quarantine snapshots, BYOK settings, or UI preferences. */
export function clearApiCaches(): number {
  if (typeof localStorage === 'undefined') return 0;
  let removed = 0;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && DISPOSABLE_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keys.push(key);
      }
    }
    for (const key of keys) {
      localStorage.removeItem(key);
      removed += 1;
    }
  } catch {
    // Best-effort eviction; caller handles any remaining quota error.
  }
  return removed;
}
