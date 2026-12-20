import { defaultRegimenForMedium, regimenById, type RegimenId } from '@/data/regimens';
import type { GrowingMediumKind } from '@/types';

export interface RootZoneState {
  mediumKind: GrowingMediumKind;
  volumeL: number;
  regimenId: RegimenId;
  vwcPct: number;
  lastDrybackPct: number;
  rootTempC: number;
  ecMsCm: number;
  ph: number;
  dissolvedOxygenMgL: number;
  solublePoolMg: number;
  organicPoolMg: number;
  microbialActivity01: number;
  pythiumRisk01: number;
  salinityPpt: number;
}

function clamp(value: number, min = 0, max = 1, fallback = min): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

function oxygenSaturation(t: number): number {
  return Math.max(3.5, 14.6 - 0.41 * t + 0.008 * t ** 2 - 0.000077 * t ** 3);
}

function hydro(medium: GrowingMediumKind, requiresOxygen: boolean): boolean {
  return requiresOxygen || medium === 'dwc-rdwc' || medium === 'nft' || medium === 'aeroponic';
}

export function createRootZoneState(opts: {
  mediumKind: GrowingMediumKind;
  volumeL?: number;
  regimenId?: RegimenId;
  initialRootTempC?: number;
  initialEcMsCm?: number;
  initialPh?: number;
  salinityPpt?: number;
}): RootZoneState {
  const preset = regimenById(opts.regimenId) ?? defaultRegimenForMedium(opts.mediumKind);
  const volumeL = clamp(opts.volumeL ?? 20, 0.1, 250000, 20);
  const rootTempC = clamp(opts.initialRootTempC ?? 21, 0, 50, 21);
  const ph = (preset.targetPhRange[0] + preset.targetPhRange[1]) / 2;
  return {
    mediumKind: opts.mediumKind, volumeL, regimenId: preset.id,
    vwcPct: hydro(opts.mediumKind, preset.requiresDissolvedOxygen) ? 100 : 65,
    lastDrybackPct: 0, rootTempC,
    ecMsCm: clamp(opts.initialEcMsCm ?? preset.targetEcVegMsCm, 0, 20, preset.targetEcVegMsCm),
    ph: clamp(opts.initialPh ?? ph, 0, 14, ph),
    dissolvedOxygenMgL: oxygenSaturation(rootTempC) * 0.93,
    solublePoolMg: 0,
    // Start amended substrates with two weeks of unmineralized feed.
    organicPoolMg: 14 * preset.dailyOrganicFeedMgPerL * volumeL,
    microbialActivity01: clamp(preset.microbialActivityFactor * 0.6),
    pythiumRisk01: 0, salinityPpt: clamp(opts.salinityPpt ?? 0, 0, 100),
  };
}

interface RootZoneDayInput {
  airTempC: number;
  etDemandMm: number;
  stage: 'veg' | 'flower';
  chilledWaterTempC?: number;
  aerated?: boolean;
  targetDrybackPct?: number;
  targetEcMsCm?: number;
  targetPh?: number;
  extraNitrateMg?: number;
  fermentsApplied?: boolean;
}

export function stepRootZoneDay(state: RootZoneState, input: RootZoneDayInput) {
  const preset = regimenById(state.regimenId)!;
  const { volumeL, mediumKind } = state;
  const aquatic = hydro(mediumKind, preset.requiresDissolvedOxygen);
  const flower = input.stage === 'flower';
  const air = clamp(input.airTempC, -40, 60, 22);
  const rootTempC = aquatic
    ? clamp(input.chilledWaterTempC ?? air, 0, 50, clamp(air, 0, 50))
    : clamp(0.65 * state.rootTempC + 0.35 * air, 0, 50);
  const saturation = oxygenSaturation(rootTempC);
  const dissolvedOxygenMgL = aquatic && input.aerated === false
    ? clamp(state.dissolvedOxygenMgL * 0.5 - Math.max(0, rootTempC - 20) * 0.15, 0, saturation)
    : saturation * 0.93;
  const alerts: string[] = [];
  const unsafe = aquatic && (rootTempC > 23 || dissolvedOxygenMgL < 5);
  const rootOxygenStress01 = unsafe
    ? clamp(0.15 + Math.max(0, rootTempC - 23) / 6 + Math.max(0, 5 - dissolvedOxygenMgL) / 5)
    : 0;
  const pythiumRisk01 = unsafe
    ? clamp(state.pythiumRisk01 * 0.75 + rootOxygenStress01 * 0.85)
    : state.pythiumRisk01 * 0.35;
  if (unsafe) alerts.push('Pythium risk: check reservoir cooling and restore aeration above 5 mg/L dissolved oxygen.');

  // Daily irrigation restores field capacity. Excess evaporative demand
  // beyond the planned cycle draws down the remaining water reserve.
  const et = clamp(input.etDemandMm, 0, 100);
  const planned = flower ? preset.targetDrybackFlowerPct : preset.targetDrybackVegPct;
  const lastDrybackPct = aquatic ? 0 : clamp(input.targetDrybackPct ?? planned, 0, 100, planned);
  const vwcPct = aquatic ? 100 : clamp(65 * (1 - lastDrybackPct / 100) - Math.max(0, et - 6) * 2, 0, 65);
  const waterStress01 = clamp((45 - vwcPct) / 35);
  const targetEc = flower ? preset.targetEcFlowerMsCm : preset.targetEcVegMsCm;
  const ecMsCm = clamp(input.targetEcMsCm ?? targetEc, 0, 20, targetEc);
  const ph = clamp(input.targetPh ?? state.ph, 0, 14, state.ph);
  const [low, high] = preset.targetPhRange;
  const phLockoutStress01 = clamp(Math.max(low - ph, ph - high) / 1.5);
  const steeringSignal = lastDrybackPct >= 24 || ecMsCm >= 2.4 ? 'generative' as const
    : lastDrybackPct <= 16 ? 'vegetative' as const : 'balanced' as const;

  const ferment = mediumKind === 'living-soil' && input.fermentsApplied ? 0.25 : 0;
  const microbialActivity01 = clamp(0.5 * state.microbialActivity01 + 0.3 * preset.microbialActivityFactor + ferment);
  const tempFactor = clamp(2 ** ((rootTempC - 22) / 10), 0, 1.5) * clamp((45 - rootTempC) / 15);
  const moistureFactor = clamp(vwcPct / 55);
  const organic = state.organicPoolMg + preset.dailyOrganicFeedMgPerL * volumeL;
  const mineralizedMg = organic * clamp(preset.baseMineralizationRateDay * tempFactor * moistureFactor * microbialActivity01);
  const soluble = state.solublePoolMg + mineralizedMg + clamp(input.extraNitrateMg ?? 0, 0, 1e9)
    + preset.dailySolubleFeedMgPerL * volumeL * (ecMsCm / targetEc);
  const availableNutrientsMg = soluble * (1 - phLockoutStress01);
  // N-equivalent daily uptake and a 10% drain fraction on residual solutes.
  const demand = volumeL * (flower ? 18 : 14);
  const uptake = Math.min(availableNutrientsMg, demand);
  const nutrientStress01 = clamp(1 - uptake / demand + Math.max(0, ecMsCm - 3) / 3);
  const next: RootZoneState = {
    ...state, vwcPct, lastDrybackPct, rootTempC, ecMsCm, ph, dissolvedOxygenMgL,
    solublePoolMg: (soluble - uptake) * 0.9, organicPoolMg: organic - mineralizedMg,
    microbialActivity01, pythiumRisk01,
  };
  return {
    state: next, mineralizedMg, availableNutrientsMg, waterStress01, nutrientStress01,
    rootOxygenStress01, phLockoutStress01, steeringSignal, alerts,
  };
}
