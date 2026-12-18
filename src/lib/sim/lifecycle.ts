/**
 * Versioned explicit crop lifecycle state machine (`lifecycle-v1`) covering
 * annual single-harvest, repeat-harvest, biennial, perennial, and non-
 * photosynthetic fungal substrate/flush lifecycles (BETA-02D & BETA-02A A-03).
 *
 * Strictly deterministic (no Math.random), additive to frozen v1–v4 reducers,
 * and hemisphere-agnostic (responds to continuous daily temperature/chilling/
 * photoperiod rather than fixed Northern calendar month numbers).
 *
 * All built-in representative profiles are explicitly labeled unvalidated
 * engineering estimates (or parameter-reference-only where noted), never
 * empirical measured-trial validation.
 */

export const LIFECYCLE_MODEL_VERSION = 'lifecycle-v1' as const;

/** Documented maximum single-run horizon (10 years including leap days). */
export const MAX_SIM_HORIZON_DAYS = 3650;

export type CropLifecycleKind = 'annual' | 'repeat-harvest' | 'biennial' | 'perennial' | 'fungus';

export type LifecycleInitialState = 'sown' | 'transplanted' | 'established' | 'inoculated';

export type LifecyclePhase =
  | 'unestablished'
  | 'vegetative'
  | 'colonizing'
  | 'reproductive'
  | 'dormant'
  | 'senesced'
  | 'exhausted'
  | 'dead';

export interface CropLifecycleProfile {
  id: string;
  label: string;
  kind: CropLifecycleKind;
  /** Thermal threshold (°C) for active growth; kept explicit per profile. */
  tBaseC: number;
  /** Terminal lethal minimum temperature (°C) while active; null = none modeled. */
  lethalMinTempC: number | null;
  /** Thermal units (°C·day) to enter reproductive/harvestable phase (or flush). */
  maturityCdays: number;
  /** Fraction of net assimilation routed to harvestable organs once reproductive/eligible. */
  harvestAllocationFrac: number;
  /** Fraction of net assimilation routed to perennial/biennial/regrowth reserves. */
  reserveAllocationFrac: number;
  /** Optional minimum standing biomass (g DM/m²) preserved on repeat cuts unless fatal. */
  minStandingAfterCutGM2?: number;
  /** Optional reserve drawdown (g DM/m²) needed per cut event. */
  cutReserveCostGM2?: number;
  /** Optional temperature (°C) at or below which daily chill hours accrue (0..24). */
  chillThresholdC?: number;
  /** Required accumulated chill hours to break dormancy (perennial) or vernalize (biennial). */
  requiredChillHours?: number;
  /** Optional temperature (°C) below which an active perennial enters dormancy. */
  dormancyEntryTempC?: number;
  /** Optional daylight threshold (h) below which an active perennial enters dormancy. */
  dormancyDaylightH?: number;
  /** Juvenile establishment days before first perennial fruiting/reproductive cycle. */
  juvenileDays?: number;
  /** Fungal biological efficiency (g dry fruiting body per g substrate consumed). */
  biologicalEfficiency?: number;
  /** Maximum discrete fungal flushes before substrate lifecycle ends. */
  maxFlushes?: number;
  /** Daily substrate colonization/consumption rate (g DM/m²/day) at optimal temp. */
  dailySubstrateRateGM2?: number;
  evidenceStatus: 'unvalidated-estimate' | 'reference-only';
  limitations: string[];
}

export interface CropLifecycleState {
  modelVersion: typeof LIFECYCLE_MODEL_VERSION;
  profileId: string;
  kind: CropLifecycleKind;
  initialState: LifecycleInitialState;
  phase: LifecyclePhase;
  alive: boolean;
  dormant: boolean;
  vernalized: boolean;
  /** Continuous biological age since start/establishment, never reset on Jan 1. */
  ageDays: number;
  /** Optional pre-existing age at establishment (e.g. established perennial crown). */
  initialAgeDays: number;
  /** Growing-cycle thermal units accumulated in the current active cycle. */
  cycleCdays: number;
  /** Accumulated chill hours in the current dormant/vernalization window. */
  chillHoursAccum: number;
  /** Standing structural/canopy biomass, g DM/m². */
  standingBiomassGM2: number;
  /** Currently available harvestable organ/fruit/leaf mass, g DM/m². */
  harvestableOrganGM2: number;
  /** Internal storage reserves (roots/crown), g DM/m². */
  reservesGM2: number;
  /** Remaining finite fungal substrate mass, g DM/m² (0 for plants). */
  substrateRemainingGM2: number;
  /** Cumulative fungal substrate consumed, g DM/m². */
  substrateConsumedGM2: number;
  /** Initial fungal substrate mass, g DM/m² (for mass-balance closure). */
  initialSubstrateGM2: number;
  /** Number of discrete fungal flushes or repeat cuts completed. */
  harvestCount: number;
  /** Cumulative harvested dry mass withdrawn, g DM/m². */
  harvestedTotalGM2: number;
  /** Count of full dormant-to-active overwinter/rest cycles completed. */
  cyclesCompleted: number;
  /** Last ISO date stepped (YYYY-MM-DD), null before first step. */
  lastDate: string | null;
}

export interface LifecycleDayInput {
  date: string;
  tMinC: number;
  tMaxC: number;
  /** Net photosynthetic assimilation after light/water/N stress, g DM/m²/day.
   * Ignored for `fungus` (non-photosynthetic). */
  netAssimilationGM2: number;
  /** Optional daylight duration (hours) for hemisphere-agnostic dormancy cue. */
  daylightHours?: number;
  /** Optional usable DLI (mol/m²/day); recorded to prove fungus ignores light. */
  dliMol?: number;
}

export interface HarvestWithdrawalResult {
  state: CropLifecycleState;
  withdrawnGM2: number;
  accepted: boolean;
  reason?: string;
}

/** Representative unvalidated profiles required by SPEC-02D (annual, repeat-harvest,
 * fruiting vegetable, biennial, perennial, and fungal substrate/flush). */
export const REPRESENTATIVE_LIFECYCLE_PROFILES: Record<string, CropLifecycleProfile> = {
  'annual-lettuce-head': {
    id: 'annual-lettuce-head',
    label: 'Annual head lettuce (representative estimate)',
    kind: 'annual',
    tBaseC: 4,
    lethalMinTempC: -5,
    maturityCdays: 650,
    harvestAllocationFrac: 0.7,
    reserveAllocationFrac: 0.05,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Representative unvalidated annual profile; not cultivar-validated yield.'],
  },
  'repeat-leafy-herb': {
    id: 'repeat-leafy-herb',
    label: 'Repeat-harvest leafy greens / basil (representative estimate)',
    kind: 'repeat-harvest',
    tBaseC: 5,
    lethalMinTempC: -2,
    maturityCdays: 220,
    harvestAllocationFrac: 0.6,
    reserveAllocationFrac: 0.15,
    minStandingAfterCutGM2: 12,
    cutReserveCostGM2: 4,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Regrowth requires modeled net assimilation; not cultivar-validated.'],
  },
  'fruiting-indeterminate-tomato': {
    id: 'fruiting-indeterminate-tomato',
    label: 'Indeterminate fruiting tomato (representative estimate)',
    kind: 'repeat-harvest',
    tBaseC: 10,
    lethalMinTempC: -1,
    maturityCdays: 900,
    harvestAllocationFrac: 0.5,
    reserveAllocationFrac: 0.1,
    minStandingAfterCutGM2: 80,
    cutReserveCostGM2: 2,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Representative fruiting vegetable estimate; does not model truss pruning or greenhouse cultivar yield.'],
  },
  'biennial-carrot-seed': {
    id: 'biennial-carrot-seed',
    label: 'Biennial carrot (representative estimate)',
    kind: 'biennial',
    tBaseC: 4,
    lethalMinTempC: -8,
    maturityCdays: 900,
    harvestAllocationFrac: 0.55,
    reserveAllocationFrac: 0.25,
    chillThresholdC: 7,
    requiredChillHours: 600,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Representative biennial vernalization estimate; not a validated seed-yield model.'],
  },
  'perennial-strawberry-crown': {
    id: 'perennial-strawberry-crown',
    label: 'Perennial strawberry (representative estimate)',
    kind: 'perennial',
    tBaseC: 4,
    lethalMinTempC: -12,
    maturityCdays: 450,
    harvestAllocationFrac: 0.45,
    reserveAllocationFrac: 0.3,
    chillThresholdC: 7,
    requiredChillHours: 500,
    dormancyEntryTempC: 6,
    dormancyDaylightH: 10.5,
    juvenileDays: 120,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Representative perennial estimate; generic fruit crops do not inherit an orchard yield curve.'],
  },
  'fungus-oyster-substrate': {
    id: 'fungus-oyster-substrate',
    label: 'Oyster mushroom substrate/flush (representative estimate)',
    kind: 'fungus',
    tBaseC: 8,
    lethalMinTempC: -4,
    maturityCdays: 180,
    harvestAllocationFrac: 1,
    reserveAllocationFrac: 0,
    biologicalEfficiency: 0.55,
    maxFlushes: 3,
    dailySubstrateRateGM2: 25,
    evidenceStatus: 'unvalidated-estimate',
    limitations: ['Non-photosynthetic finite-substrate model; ignores DLI for mass gain; not validated for contamination or humidity pinning.'],
  },
};

function finiteNonNeg(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${label} must be a finite non-negative number.`);
  }
  return value;
}

export function isIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function createLifecycleState(
  profile: CropLifecycleProfile,
  opts: {
    initialState?: LifecycleInitialState;
    initialAgeDays?: number;
    initialStandingGM2?: number;
    initialReservesGM2?: number;
    initialSubstrateGM2?: number;
  } = {},
): CropLifecycleState {
  const initialState = opts.initialState ?? (profile.kind === 'fungus' ? 'inoculated' : 'sown');
  const initialAgeDays = finiteNonNeg(opts.initialAgeDays ?? 0, 'initialAgeDays');
  const initialStandingGM2 = finiteNonNeg(opts.initialStandingGM2 ?? 0, 'initialStandingGM2');
  const initialReservesGM2 = finiteNonNeg(opts.initialReservesGM2 ?? 0, 'initialReservesGM2');
  const initialSubstrateGM2 = profile.kind === 'fungus'
    ? finiteNonNeg(opts.initialSubstrateGM2 ?? 0, 'initialSubstrateGM2')
    : 0;
  return {
    modelVersion: LIFECYCLE_MODEL_VERSION,
    profileId: profile.id,
    kind: profile.kind,
    initialState,
    phase: profile.kind === 'fungus' ? 'colonizing' : 'vegetative',
    alive: true,
    dormant: false,
    vernalized: false,
    ageDays: initialAgeDays,
    initialAgeDays,
    cycleCdays: 0,
    chillHoursAccum: 0,
    standingBiomassGM2: initialStandingGM2,
    harvestableOrganGM2: 0,
    reservesGM2: initialReservesGM2,
    substrateRemainingGM2: initialSubstrateGM2,
    substrateConsumedGM2: 0,
    initialSubstrateGM2,
    harvestCount: 0,
    harvestedTotalGM2: 0,
    cyclesCompleted: 0,
    lastDate: null,
  };
}

/** Advance one explicit calendar day without resetting state on year boundaries. */
export function stepLifecycleDay(
  prev: CropLifecycleState,
  input: LifecycleDayInput,
  profile: CropLifecycleProfile,
): CropLifecycleState {
  if (prev.profileId !== profile.id) throw new Error(`Lifecycle profile mismatch: ${prev.profileId} vs ${profile.id}.`);
  if (!isIsoCalendarDate(input.date)) throw new RangeError(`Invalid ISO calendar date: ${input.date}.`);
  if (!Number.isFinite(input.tMinC) || !Number.isFinite(input.tMaxC) || input.tMaxC < input.tMinC) {
    throw new RangeError('Invalid daily temperature extrema.');
  }
  if (!Number.isFinite(input.netAssimilationGM2)) {
    throw new RangeError('netAssimilationGM2 must be finite.');
  }

  const next: CropLifecycleState = { ...prev, lastDate: input.date };
  if (!prev.alive || prev.phase === 'senesced' || prev.phase === 'exhausted') return next;

  next.ageDays = prev.ageDays + 1;
  const tMeanC = (input.tMinC + input.tMaxC) / 2;
  const gdd = Math.max(0, tMeanC - profile.tBaseC);

  // Non-photosynthetic fungal substrate/flush lifecycle (ignores netAssimilationGM2 & DLI).
  if (profile.kind === 'fungus') {
    if (profile.lethalMinTempC !== null && input.tMinC <= profile.lethalMinTempC) {
      next.alive = false;
      next.phase = 'dead';
      return next;
    }
    const maxFlushes = profile.maxFlushes ?? 3;
    if (next.harvestCount >= maxFlushes || (next.substrateRemainingGM2 <= 0 && next.harvestableOrganGM2 <= 0)) {
      next.phase = 'exhausted';
      return next;
    }
    next.cycleCdays += gdd;
    if (next.cycleCdays < profile.maturityCdays) {
      next.phase = 'colonizing';
      return next;
    }
    next.phase = 'reproductive';
    const rate = finiteNonNeg(profile.dailySubstrateRateGM2 ?? 20, 'dailySubstrateRateGM2');
    const tempScale = gdd > 0 ? Math.min(1, gdd / 10) : 0;
    const consumed = Math.min(next.substrateRemainingGM2, rate * tempScale);
    const be = Math.min(1, finiteNonNeg(profile.biologicalEfficiency ?? 0.5, 'biologicalEfficiency'));
    next.substrateRemainingGM2 -= consumed;
    next.substrateConsumedGM2 += consumed;
    next.harvestableOrganGM2 += consumed * be;
    if (next.substrateRemainingGM2 <= 1e-12) {
      next.substrateRemainingGM2 = 0;
    }
    return next;
  }

  // Dormancy & chilling for perennials (climate/photoperiod-driven, never fixed Jan 1).
  if (profile.kind === 'perennial') {
    const chillHours = profile.chillThresholdC !== undefined
      ? (tMeanC <= profile.chillThresholdC ? 24 : 0)
      : 0;
    const coldCue = profile.dormancyEntryTempC !== undefined && tMeanC <= profile.dormancyEntryTempC;
    const lightCue = profile.dormancyDaylightH !== undefined
      && input.daylightHours !== undefined
      && input.daylightHours <= profile.dormancyDaylightH;

    if (!next.dormant && (coldCue || lightCue)) {
      next.dormant = true;
      next.phase = 'dormant';
      next.cycleCdays = 0;
      next.chillHoursAccum += chillHours;
      return next;
    }
    if (next.dormant) {
      // Dormant crowns retain age, roots, and reserves; check chill requirement to resume.
      next.chillHoursAccum += chillHours;
      const needed = profile.requiredChillHours ?? 0;
      if (next.chillHoursAccum >= needed && !coldCue && gdd > 0) {
        next.dormant = false;
        next.phase = 'vegetative';
        next.cyclesCompleted += 1;
        next.chillHoursAccum = 0;
      } else {
        return next;
      }
    }
  }

  // Terminal freeze while active.
  if (profile.lethalMinTempC !== null && input.tMinC <= profile.lethalMinTempC) {
    next.alive = false;
    next.phase = 'dead';
    return next;
  }

  // Biennial vernalization check.
  if (profile.kind === 'biennial' && !next.vernalized && profile.chillThresholdC !== undefined) {
    if (tMeanC <= profile.chillThresholdC) next.chillHoursAccum += 24;
    if (next.chillHoursAccum >= (profile.requiredChillHours ?? 0)) next.vernalized = true;
  }

  next.cycleCdays += gdd;
  const juvenileDone = profile.kind !== 'perennial' || next.ageDays >= (profile.juvenileDays ?? 0);
  const canReproduce = juvenileDone
    && (profile.kind !== 'biennial' || next.vernalized)
    && next.cycleCdays >= profile.maturityCdays;

  next.phase = canReproduce ? 'reproductive' : 'vegetative';

  // Assimilation partitioning (zero assimilation -> zero new mass).
  const assim = Math.max(0, input.netAssimilationGM2);
  if (assim > 0) {
    const reserveShare = Math.min(1, Math.max(0, profile.reserveAllocationFrac));
    const harvestShare = canReproduce ? Math.min(1 - reserveShare, Math.max(0, profile.harvestAllocationFrac)) : 0;
    const standingShare = Math.max(0, 1 - reserveShare - harvestShare);
    next.reservesGM2 += assim * reserveShare;
    next.harvestableOrganGM2 += assim * harvestShare;
    next.standingBiomassGM2 += assim * standingShare;
  }

  return next;
}

/** Withdraw harvest from available harvestable organs only (never invents mass
 * and never double-pays the same standing mass). */
export function withdrawLifecycleHarvest(
  prev: CropLifecycleState,
  profile: CropLifecycleProfile,
  fraction = 1,
): HarvestWithdrawalResult {
  if (!prev.alive) return { state: prev, withdrawnGM2: 0, accepted: false, reason: 'Crop is dead.' };
  if (prev.phase === 'senesced' || prev.phase === 'exhausted') {
    return { state: prev, withdrawnGM2: 0, accepted: false, reason: `Lifecycle already ${prev.phase}.` };
  }
  const frac = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  if (frac <= 0 || prev.harvestableOrganGM2 <= 0) {
    return { state: prev, withdrawnGM2: 0, accepted: false, reason: 'No harvestable mass available.' };
  }

  const withdrawnGM2 = prev.harvestableOrganGM2 * frac;
  const next: CropLifecycleState = {
    ...prev,
    harvestableOrganGM2: prev.harvestableOrganGM2 - withdrawnGM2,
    harvestedTotalGM2: prev.harvestedTotalGM2 + withdrawnGM2,
    harvestCount: prev.harvestCount + 1,
  };

  if (profile.kind === 'annual' || profile.kind === 'biennial') {
    next.phase = 'senesced';
    next.harvestableOrganGM2 = 0;
  } else if (profile.kind === 'repeat-harvest') {
    const reserveCost = Math.min(next.reservesGM2, finiteNonNeg(profile.cutReserveCostGM2 ?? 0, 'cutReserveCostGM2'));
    next.reservesGM2 -= reserveCost;
    const floorStanding = finiteNonNeg(profile.minStandingAfterCutGM2 ?? 0, 'minStandingAfterCutGM2');
    next.standingBiomassGM2 = Math.max(Math.min(next.standingBiomassGM2, floorStanding), next.standingBiomassGM2 * (1 - 0.15 * frac));
  } else if (profile.kind === 'fungus') {
    const maxFlushes = profile.maxFlushes ?? 3;
    if (next.harvestCount >= maxFlushes || next.substrateRemainingGM2 <= 0) {
      next.phase = 'exhausted';
    }
  }

  return { state: next, withdrawnGM2, accepted: true };
}

/** Explicit substrate mass-balance residual for fungal lifecycles (g DM/m²). */
export function fungalSubstrateResidualGM2(state: CropLifecycleState): number {
  return state.initialSubstrateGM2 - state.substrateConsumedGM2 - state.substrateRemainingGM2;
}

export interface MultiYearHorizonMeta {
  startDate: string;
  endDate: string;
  dayCount: number;
  spansLeapDay: boolean;
  leapDates: string[];
  calendarYears: number[];
  weatherYearLooped: boolean;
  assumptionNote: string | null;
}

/** Summarize multi-year continuity and explicitly disclose looped-weather assumptions. */
export function describeMultiYearHorizon(
  dates: readonly string[],
  options: { weatherYearLooped?: boolean } = {},
): MultiYearHorizonMeta {
  if (dates.length === 0) {
    throw new RangeError('Horizon must include at least one ISO date.');
  }
  const leapDates: string[] = [];
  const years = new Set<number>();
  for (const date of dates) {
    if (!isIsoCalendarDate(date)) throw new RangeError(`Invalid date in horizon: ${date}.`);
    if (date.endsWith('-02-29')) leapDates.push(date);
    years.add(Number(date.slice(0, 4)));
  }
  const weatherYearLooped = options.weatherYearLooped === true;
  return {
    startDate: dates[0]!,
    endDate: dates[dates.length - 1]!,
    dayCount: dates.length,
    spansLeapDay: leapDates.length > 0,
    leapDates,
    calendarYears: [...years].sort((a, b) => a - b),
    weatherYearLooped,
    assumptionNote: weatherYearLooped
      ? 'Experiment repeats a single source weather year across multiple simulated years; this is an explicit assumption, not observed multi-year weather.'
      : null,
  };
}
