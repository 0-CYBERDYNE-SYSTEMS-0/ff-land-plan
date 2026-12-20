import { archetypes } from '@/creative/archetypes';
import type { Environment, ExhaustRouting } from '@/types';
import type { ClimateEquipmentInput, OutdoorClimateDay } from './environment-climate';
import { solveEnvironmentTreeDay, type EnvironmentV3DayResult } from './environment-v3';
import type { DailyEnvironment } from './types';

interface TreeWorld {
  worldId: string;
  environment: Environment;
  day: DailyEnvironment & { dliMol?: number; solarMjM2?: number };
  equipment: ClimateEquipmentInput;
  exhaustRouting?: ExhaustRouting;
}

type PreviousDay = Pick<EnvironmentV3DayResult, 'tMinC' | 'tMaxC' | 'rhPct' | 'co2Ppm'>;
type AdjustedDay = DailyEnvironment & { dliMol: number };

function finite(value: number | null | undefined, fallback = 0) {
  return Number.isFinite(value) ? value! : fallback;
}

/** Site IDs key the public results. Parent links and v3 history use environment IDs. */
export function computeTreeCoupledDailyEnvironments(
  worlds: readonly TreeWorld[], dayIndex: number, previousByWorldId: Readonly<Record<string, PreviousDay>> = {},
) {
  const ordered = [...worlds].sort((a, b) => a.worldId < b.worldId ? -1 : a.worldId > b.worldId ? 1 : 0);
  const roots = ordered.filter((w) => !w.environment.parentEnvironmentId);
  const ambient = roots.find((w) => archetypes[w.environment.archetype].kind === 'open') ?? roots[0] ?? ordered[0];
  const adjustedEnvByWorldId: Record<string, AdjustedDay> = Object.create(null);
  const solvedByWorldId: Record<string, EnvironmentV3DayResult> = Object.create(null);
  if (!ambient) return { adjustedEnvByWorldId, solvedByWorldId };
  const { day } = ambient;
  const solar = finite(day.solarMjM2, finite(day.solarRadiationMJm2Day));
  const outdoor: OutdoorClimateDay = {
    tMinC: finite(day.tMinC, 20), tMaxC: finite(day.tMaxC, 20), precipMm: finite(day.precipMm),
    rhPct: finite(day.rhMeanPct, 60), co2Ppm: 420,
    dliNaturalMol: finite(day.dliMol, finite(day.dliNaturalMol, solar ? solar * 2 : 28)),
  };
  const history: Record<string, PreviousDay> = Object.create(null);
  const nodes = ordered.map(({ worldId, environment, equipment, exhaustRouting }) => {
    const prior = previousByWorldId[worldId];
    if (prior) history[environment.id] = prior;
    return { environment, equipment, exhaustRouting };
  });
  const solved = solveEnvironmentTreeDay(nodes, outdoor, history);
  for (const { worldId, environment, day } of ordered) {
    const climate = solved[environment.id];
    if (!climate) throw new Error(`Missing climate for ${worldId} on day ${dayIndex}`);
    solvedByWorldId[worldId] = climate;
    const adjusted: AdjustedDay = {
      ...day, tMinC: climate.tMinC, tMaxC: climate.tMaxC, rhMeanPct: climate.rhPct,
      dliMol: climate.dliMol, dliNaturalMol: climate.dliMol, climate,
      precipMm: archetypes[environment.archetype].rainEnters ? finite(day.precipMm) : 0,
      gddBase10C: Math.max(0, (climate.tMinC + climate.tMaxC) / 2 - 10),
    };
    for (const [key, value] of Object.entries(adjusted)) {
      if (typeof value === 'number' && !Number.isFinite(value)) Object.assign(adjusted, { [key]: 0 });
    }
    if (day.raw) adjusted.raw = { ...day.raw, tMinC: finite(day.raw.tMinC), tMaxC: finite(day.raw.tMaxC), precipMm: finite(day.raw.precipMm) };
    adjustedEnvByWorldId[worldId] = adjusted;
  }
  return { adjustedEnvByWorldId, solvedByWorldId };
}
