import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Theme = 'dark' | 'light';

interface ThemeContextValue {
  theme: Theme;
  isManualOverride: boolean;
  toggle: () => void;
  resetToSystem: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

const LEGACY_STORAGE_KEY = 'ff-voxel-twin:theme';
const MANUAL_STORAGE_KEY = 'ff-voxel-twin:theme-manual';

function readSystemTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function resolveStoredManualTheme(): Theme | null {
  if (typeof window === 'undefined') return null;
  try {
    const manual = window.localStorage.getItem(MANUAL_STORAGE_KEY);
    if (manual === 'dark' || manual === 'light') return manual;

    // Earlier versions unconditionally wrote LEGACY_STORAGE_KEY on mount even when
    // the user never touched the toggle. Treat a legacy entry matching the current
    // OS scheme as unpinned system tracking; migrate it only when it differs.
    const legacy = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacy === 'dark' || legacy === 'light') {
      const sys = readSystemTheme();
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      if (legacy !== sys) {
        window.localStorage.setItem(MANUAL_STORAGE_KEY, legacy);
        return legacy;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [initialManual] = useState<Theme | null>(() => resolveStoredManualTheme());
  const [isManualOverride, setIsManualOverride] = useState<boolean>(initialManual !== null);
  const [theme, setTheme] = useState<Theme>(() => initialManual ?? readSystemTheme());

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', theme === 'dark');
    root.style.colorScheme = theme;
  }, [theme]);

  useEffect(() => {
    if (isManualOverride || typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    setTheme(media.matches ? 'dark' : 'light');
    const onChange = (event: MediaQueryListEvent) => {
      setTheme(event.matches ? 'dark' : 'light');
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [isManualOverride]);

  const toggle = useCallback(() => {
    setIsManualOverride(true);
    setTheme((current) => {
      const next: Theme = current === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(MANUAL_STORAGE_KEY, next);
        window.localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const resetToSystem = useCallback(() => {
    try {
      window.localStorage.removeItem(MANUAL_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    setIsManualOverride(false);
    setTheme(readSystemTheme());
  }, []);

  const value = useMemo(
    () => ({ theme, isManualOverride, toggle, resetToSystem }),
    [theme, isManualOverride, toggle, resetToSystem],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
