// Growth drivers: GDD accumulation, thermal stress, biomass/stage/flowering
// mapping (SPEC-SIM-ECOSYSTEM §3.1 drivers.ts). All pure functions of their
// inputs — determinism is what makes replay-as-storage work.

import { cropThermalParams, type CropThermalParam } from '@/data/cropThermalParams';
import { DLI_MIN_MOL, LIGHT_STRESS_WEIGHT } from '@/lib/sim/constants';
import { SURFACE_SHELTER } from '@/lib/scenario-params';
import type { Crop, PlanSurface } from '@/types';
import type { CellStress, DailyEnvironment, NeighborContext } from './types';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
// Same 2dp idiom as environment.ts round2 / engine.ts r2.
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Fallback mean daily GDD when no climate normals exist or during winter
 * windows (< 4 °C·day): 10 °C·day is what a 20 °C mean day accumulates at
 * base 10 — the DEFAULT_BASELINE_TEMP_C baseline in scenario-params.ts. */
export const FALLBACK_MEAN_DAILY_GDD_C = 10;

/** Minimum climatological base-10 daily GDD accepted before falling back to
 * FALLBACK_MEAN_DAILY_GDD_C so winter runs never collapse gddRequiredC to 1. */
export const MIN_MEAN_DAILY_GDD_C = 4;

const THERMAL_BY_SLUG = new Map<string, CropThermalParam>(
  cropThermalParams.map((entry) => [entry.cropSlug, entry]),
);
const THERMAL_BY_ID = new Map<number, CropThermalParam>(
  cropThermalParams.map((entry) => [entry.cropId, entry]),
);

function thermalParamFor(crop: Crop) {
  if (crop.isCustom) return undefined;
  return (crop.slug ? THERMAL_BY_SLUG.get(crop.slug) : undefined) ?? THERMAL_BY_ID.get(crop.id);
}

/** Lower development threshold (°C) per crop: cited cropThermalParams first,
 * then agronomic category / frost-tolerance defaults (fungus 5, hardy 4,
 * half-hardy 6, tender 10). */
export function cropBaseTempC(crop: Crop): number {
  const param = thermalParamFor(crop);
  if (param) return param.tBaseC;
  if (crop.category === 'fungus') return 5;
  if (crop.frostTolerance === 'hardy') return 4;
  if (crop.frostTolerance === 'half-hardy') return 6;
  return 10;
}

/** Daily GDD (°C·day) accumulated by `crop` from the day's tMinC/tMaxC at its
 * own base temperature; falls back to `env.gddBase10C` if temps are missing. */
export function dailyGddForCrop(env: DailyEnvironment, crop: Crop): number {
  if (Number.isFinite(env.tMinC) && Number.isFinite(env.tMaxC)) {
    return round2(Math.max(0, (env.tMinC + env.tMaxC) / 2 - cropBaseTempC(crop)));
  }
  return env.gddBase10C;
}

/** GDD gain multiplier loss at max stress: gain ×(1 − 0.6·maxStress). */
export const STRESS_RATE_FACTOR = 0.6;

/** A stress term ≥ 0.4 counts as "on" (events + stressCellDays). */
export const STRESS_ONSET = 0.4;
/** An "on" stress term falling below 0.2 emits a stress-end event. */
export const STRESS_RELIEF = 0.2;

/** Legacy visual mortality thresholds reused by crop-model-v3 as an explicitly
 * qualified simulation heuristic; they are not crop-specific mortality data. */
export const DEAD_FROST_COLD = 0.95;
export const DEAD_CHRONIC_DAYS = 21;
export const DEAD_CHRONIC_STRESS = 0.85;

/** GDD needed for full biomass: cited thermal-time midpoint when present in
 * cropThermalParams, else catalog growthDays × base-adjusted climatological
 * pace. Winter windows (meanDailyGddC < 4) fall back to
 * FALLBACK_MEAN_DAILY_GDD_C so crops never collapse to ripening in one day. */
export function gddRequiredC(crop: Crop, meanDailyGddC: number | undefined): number {
  const param = thermalParamFor(crop);
  if (param) {
    return Math.max(1, (param.gddToMaturityCdays[0] + param.gddToMaturityCdays[1]) / 2);
  }
  const base10Pace =
    meanDailyGddC !== undefined && Number.isFinite(meanDailyGddC) && meanDailyGddC >= MIN_MEAN_DAILY_GDD_C
      ? meanDailyGddC
      : FALLBACK_MEAN_DAILY_GDD_C;
  const cropPace = Math.max(MIN_MEAN_DAILY_GDD_C, base10Pace + (10 - cropBaseTempC(crop)));
  return Math.max(1, Math.max(1, crop.growthDays) * cropPace);
}

/**
 * Surface-sheltered temps for a cell. The SCENARIO delta (effective − raw) is
 * attenuated by scenario-params.ts SURFACE_SHELTER (greenhouse 0.35, tent 0.12, …) —
 * an enclosure moderates the manipulation, not the underlying climate. With
 * no scenario on the day (no `raw`), shelter is moot and temps pass through.
 */
export function shelteredTemps(
  env: DailyEnvironment,
  surface: PlanSurface,
): { tMinC: number; tMaxC: number } {
  const raw = env.raw;
  if (!raw) return { tMinC: env.tMinC, tMaxC: env.tMaxC };
  const shelter = SURFACE_SHELTER[surface] ?? 1;
  if (shelter >= 1) return { tMinC: env.tMinC, tMaxC: env.tMaxC };
  return {
    tMinC: raw.tMinC + (env.tMinC - raw.tMinC) * shelter,
    tMaxC: raw.tMaxC + (env.tMaxC - raw.tMaxC) * shelter,
  };
}

/**
 * Beta approximation for reduced wind/VPD under enclosure: reference ET is
 * scaled per surface. Single-table constant, trivially tunable.
 */
export const SURFACE_ET_FACTOR: Record<PlanSurface, number> = {
  outdoor: 1,
  greenhouse: 0.85,
  hoophouse: 0.9,
  tent: 0.75,
  indoor: 0.6,
  warehouse: 0.6,
};

/**
 * The environment a cell on `surface` actually experiences — computed ONCE
 * per day and fed to every sim consumer (shelter at ingestion). Outdoor
 * returns `env` by reference: zero-cost, behavior-identical. Enclosed
 * surfaces get SURFACE_SHELTER-attenuated temps (scenario ΔT only, semantics
 * unchanged), gddBase10C recomputed from those temps with environment.ts's
 * max(0, mean − 10) formula so GDD pace matches stress, and precipMm 0 —
 * roofs keep rain out, so enclosed runs are irrigation-driven. That
 * deliberately supersedes simLegacy's scenario-only precip attenuation. ET0
 * scales by SURFACE_ET_FACTOR.
 */
export function effectiveEnvironmentForSurface(
  env: DailyEnvironment,
  surface: PlanSurface,
): DailyEnvironment {
  if ((SURFACE_SHELTER[surface] ?? 1) >= 1) return env;
  const { tMinC, tMaxC } = shelteredTemps(env, surface);
  return {
    ...env,
    tMinC,
    tMaxC,
    gddBase10C: round2(Math.max(0, (tMinC + tMaxC) / 2 - 10)),
    precipMm: 0,
    etoMm: round2(env.etoMm * SURFACE_ET_FACTOR[surface]),
  };
}

export interface ThermalStress {
  heat: number;
  cold: number;
  /** True frost hit (sheltered tMin ≤ 0 °C on a non-hardy crop). */
  frost: boolean;
}

/** Heat/cold stress vs the crop's real temp band, /10 per °C beyond it — the
 * same slope as scenario-params.ts scenarioGrowthMod, but against daily tMax (heat)
 * and tMin (cold) instead of a single mean. */
export function thermalStress(crop: Crop, tMinC: number, tMaxC: number): ThermalStress {
  const heat = tMaxC > crop.maxTempC ? Math.min(1, (tMaxC - crop.maxTempC) / 10) : 0;
  const cold = tMinC < crop.minTempC ? Math.min(1, (crop.minTempC - tMinC) / 10) : 0;
  const frost = tMinC <= 0 && crop.frostTolerance !== 'hardy';
  return { heat, cold, frost };
}

/** Today's GDD gain, gated by photosynthetic light availability, reduced by
 * the worst stress, and lifted by companion neighbors:
 *   dailyGdd × lightAvailability × (1 − 0.6·maxStress) × (1 + neighborBonus). */
export function gddGain(
  env: DailyEnvironment,
  maxStress: number,
  neighborBonus = 0,
  crop?: Crop,
  lightAvailability = 1,
): number {
  const baseGdd = crop ? dailyGddForCrop(env, crop) : env.gddBase10C;
  return baseGdd * clamp01(lightAvailability) * (1 - STRESS_RATE_FACTOR * clamp01(maxStress)) * (1 + neighborBonus);
}

// Companion / antagonist neighbor terms (Phase 3, from SimState.neighbors —
// ecosystem.buildNeighborCache). Asymmetric: only the cell whose OWN list
// names the neighbor gets the effect.

/** +4% GDD rate per listed companion, capped at +12% (3 companions). */
export const COMPANION_RATE_BONUS = 0.04;
export const COMPANION_BONUS_CAP = 0.12;

export function companionRateBonus(n: NeighborContext | undefined): number {
  if (!n || n.companions <= 0) return 0;
  return Math.min(COMPANION_BONUS_CAP, n.companions * COMPANION_RATE_BONUS);
}

/** +0.05 flat stress per listed antagonist, capped at 0.15 — added on top of
 * the max() that drives the GDD rate. */
export const ANTAGONIST_STRESS_ADD = 0.05;
export const ANTAGONIST_STRESS_CAP = 0.15;

export function antagonistStressAdd(n: NeighborContext | undefined): number {
  if (!n || n.antagonists <= 0) return 0;
  return Math.min(ANTAGONIST_STRESS_CAP, n.antagonists * ANTAGONIST_STRESS_ADD);
}

export function biomassFromGdd(gddAccumC: number, gddRequired: number): number {
  return clamp01(gddAccumC / gddRequired);
}

/** Discrete voxel-asset stage 0..5 from biomass (scenario-params.ts stageForScale). */
export function stageForBiomass(biomassFrac: number): number {
  return Math.min(5, Math.max(0, Math.round(biomassFrac * 5)));
}

/**
 * Flowering intensity 0..1: a triangular bump across the stage 3–4 band —
 * 0 at biomass ≤ 0.5, peak 1.0 at 0.7, back to 0 at ≥ 0.9 (fruiting set).
 */
export function floweringForBiomass(biomassFrac: number): number {
  const b = biomassFrac;
  if (b <= 0.5 || b >= 0.9) return 0;
  return 1 - Math.abs(b - 0.7) / 0.2;
}

/** Mean of the four stress terms (yield penalty input). */
export function meanStress(stress: CellStress): number {
  const sum = stress.water + stress.heat + stress.cold + stress.nitrogen + (stress.light ?? 0);
  return sum / (stress.light === undefined ? 4 : 5);
}

/** Photosynthetic light-availability multiplier 0..1 when DLI is known.
 * Unknown DLI or fungus / zero-DLI categories return 1 (unattenuated). */
export function lightAvailabilityFromDli(crop: Crop, dliMol: number | null | undefined): number {
  if (dliMol === undefined || dliMol === null || !Number.isFinite(dliMol)) return 1;
  if (crop.category === 'fungus') return 1;
  const minimum = DLI_MIN_MOL[crop.category] ?? 0;
  if (minimum <= 0) return 1;
  return clamp01(dliMol / minimum);
}

/** Light deficit at the minimum-stress floor; null means the light input is unknown. */
export function lightStressFromDli(crop: Crop, dliMol: number | null | undefined): number | undefined {
  if (dliMol === undefined || dliMol === null || !Number.isFinite(dliMol)) return undefined;
  const minimum = DLI_MIN_MOL[crop.category] ?? 0;
  if (minimum <= 0) return undefined;
  if (dliMol >= minimum) return 0;
  return Math.max(0, Math.min(1, (minimum - dliMol) / minimum)) * LIGHT_STRESS_WEIGHT;
}
