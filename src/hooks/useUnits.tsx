import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { UnitSystem } from '@/lib/units';

interface UnitsContextValue {
  units: UnitSystem;
  setUnits: (u: UnitSystem) => void;
  toggleUnits: () => void;
}

const UnitsContext = createContext<UnitsContextValue | undefined>(undefined);

const STORAGE_KEY = 'ff-pro:units';

function getInitialUnits(): UnitSystem {
  if (typeof window === 'undefined') return 'metric';
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored === 'metric' || stored === 'imperial') return stored;
  } catch {
    /* ignore */
  }
  return 'metric';
}

export function UnitsProvider({ children }: { children: ReactNode }) {
  const [units, setUnitsState] = useState<UnitSystem>(getInitialUnits);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, units);
    } catch {
      /* ignore */
    }
  }, [units]);

  const setUnits = useCallback((u: UnitSystem) => setUnitsState(u), []);
  const toggleUnits = useCallback(() => setUnitsState((u) => (u === 'metric' ? 'imperial' : 'metric')), []);

  const value = useMemo(() => ({ units, setUnits, toggleUnits }), [units, setUnits, toggleUnits]);

  return <UnitsContext.Provider value={value}>{children}</UnitsContext.Provider>;
}

export function useUnits(): UnitsContextValue {
  const ctx = useContext(UnitsContext);
  // Safe default if a unit test renders a component outside App providers.
  if (!ctx) {
    return { units: 'metric', setUnits: () => {}, toggleUnits: () => {} };
  }
  return ctx;
}
