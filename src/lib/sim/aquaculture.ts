import {
  AQUACULTURE_SPECIES, checkAquaponicSalinityCompatibility,
  type AquacultureSpeciesId, type AquacultureSystemType,
} from '@/data/aquacultureSpecies';

export const AQUACULTURE_MODEL_V1 = 'aquaculture-v1';

export interface AquacultureTankConfig {
  speciesId: AquacultureSpeciesId;
  systemType: AquacultureSystemType;
  volumeL: number;
  stockedCount: number;
  initialWeightG?: number;
  targetWaterTempC?: number;
  salinityPpt?: number;
  ph?: number;
  biofilterCapacityGDay?: number;
  aerationCapacityKgO2Day?: number;
  waterExchangeFracDay?: number;
  feedingRatePctBw?: number;
  coupledCropSlugs?: readonly string[];
  coupledPlantDemandMgNDay?: number;
}

export interface AquacultureTankState {
  speciesId: AquacultureSpeciesId;
  systemType: AquacultureSystemType;
  dayIndex: number;
  volumeL: number;
  aliveCount: number;
  stockedCount: number;
  meanWeightG: number;
  biomassKg: number;
  survivalPct: number;
  waterTempC: number;
  salinityPpt: number;
  ph: number;
  dissolvedOxygenMgL: number;
  tanMgL: number;
  nh3MgL: number;
  no2MgL: number;
  no3MgL: number;
  tssBioflocMgL: number;
  cumulativeFeedKg: number;
  cumulativeNitrateRemovedG: number;
  cumulativeWaterExchangedL: number;
  realizedFcr: number | null;
  alerts: string[];
}

export interface AquacultureDayInput {
  date: string;
  ambientTempC: number;
  blowerOnline?: boolean;
  heaterOnline?: boolean;
  feedMultiplier?: number;
  freshwaterTopOffL?: number;
  coupledPlantDemandMgNDay?: number;
  coupledCropSlugs?: readonly string[];
}

function bounded(value: number | undefined, fallback: number, max: number, min = 0): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value!)) : fallback;
}

/** Weiss (1970), one atmosphere. Corrected mL/L conversion per USGS WQ 2011.03. */
export function dissolvedOxygenSaturationMgL(tempC: number, salinityPpt: number): number {
  const t = (bounded(tempC, 20, 50, -2) + 273.15) / 100;
  const s = bounded(salinityPpt, 0, 50);
  return 1.42905 * Math.exp(-173.4292 + 249.6339 / t + 143.3483 * Math.log(t) - 21.8492 * t
    + s * (-0.033096 + 0.014259 * t - 0.0017 * t * t));
}

/** Emerson et al. (1975). NH3-N is a subset of TAN, never an extra N pool. */
export function unIonizedAmmoniaFraction(tempC: number, ph: number): number {
  const pKa = 0.09018 + 2729.92 / (bounded(tempC, 20, 50, -2) + 273.15);
  return 1 / (1 + 10 ** (pKa - bounded(ph, 7, 14)));
}

export function createAquacultureTankState(config: AquacultureTankConfig): AquacultureTankState {
  const species = AQUACULTURE_SPECIES[config.speciesId];
  const stockedCount = Math.floor(bounded(config.stockedCount, 0, 1e8));
  const meanWeightG = bounded(config.initialWeightG, species.stockingWeightG, 1e5);
  const waterTempC = bounded(config.targetWaterTempC, (species.optTempC[0] + species.optTempC[1]) / 2, 50);
  const salinityPpt = bounded(config.salinityPpt, species.defaultSalinityPpt, 50);
  return {
    speciesId: config.speciesId, systemType: config.systemType, dayIndex: 0,
    volumeL: bounded(config.volumeL, 1000, 1e9, 1), aliveCount: stockedCount, stockedCount,
    meanWeightG, biomassKg: meanWeightG * stockedCount / 1000, survivalPct: stockedCount ? 100 : 0,
    waterTempC, salinityPpt, ph: bounded(config.ph, (species.optPh[0] + species.optPh[1]) / 2, 14),
    dissolvedOxygenMgL: dissolvedOxygenSaturationMgL(waterTempC, salinityPpt) * 0.95,
    tanMgL: 0, nh3MgL: 0, no2MgL: 0, no3MgL: 0, tssBioflocMgL: 0,
    cumulativeFeedKg: 0, cumulativeNitrateRemovedG: 0, cumulativeWaterExchangedL: 0,
    realizedFcr: null, alerts: [],
  };
}

export function stepAquacultureDay(
  state: AquacultureTankState, config: AquacultureTankConfig, day: AquacultureDayInput,
) {
  // Repair only invalid numeric readings on replay, preserving the other pools.
  const invalid = Object.entries(state).filter(([, value]) => typeof value === 'number' && !Number.isFinite(value));
  if (invalid.length) {
    const initial = createAquacultureTankState(config);
    state = { ...state, ...Object.fromEntries(invalid.map(([key]) => [key, initial[key as keyof AquacultureTankState]])) };
  }
  const species = AQUACULTURE_SPECIES[state.speciesId];
  const alerts: string[] = [];
  const { volumeL, biomassKg: startingKg } = state;
  const m3 = volumeL / 1000;
  const ambient = bounded(day.ambientTempC, state.waterTempC, 50, -40);
  const passive = Math.max(0, state.waterTempC + 0.25 * (ambient - state.waterTempC));
  const waterTempC = day.heaterOnline === false || state.systemType === 'pond'
    ? passive : bounded(config.targetWaterTempC, state.waterTempC, 50);
  const feedingRate = bounded(config.feedingRatePctBw, species.dailyFeedRatePctBw, 100);
  const appetite = Math.min(1, state.dissolvedOxygenMgL / species.minDoMgL);
  const feedInputG = startingKg * 10 * feedingRate * bounded(day.feedMultiplier, 1, 10) * appetite;
  const tanAddedG = feedInputG * species.dietProteinFrac * 0.16 * 0.65;

  // Daily oxygen budget in grams. Default capacity is sized to stocking
  // biomass at the species' design density, with 5% passive transfer offline.
  const saturation = dissolvedOxygenSaturationMgL(waterTempC, state.salinityPpt);
  const designKg = m3 * species.maxDensityKgM3;
  const ratedG = bounded(config.aerationCapacityKgO2Day, designKg * 0.04, 1e6) * 1000;
  const suppliedG = ratedG * (day.blowerOnline === false ? 0.05 : 1);
  const respirationG = 6 * startingKg + 0.35 * feedInputG;
  let oxygenG = Math.max(0, state.dissolvedOxygenMgL * m3 + suppliedG - respirationG);

  // All dissolved pools are grams of elemental N. The two oxidation steps
  // together consume 3.43 + 1.14 = 4.57 g O2 per gram TAN-N.
  const initialNG = (state.tanMgL + state.no2MgL + state.no3MgL) * m3;
  let tanG = state.tanMgL * m3 + tanAddedG;
  let no2G = state.no2MgL * m3;
  let no3G = state.no3MgL * m3;
  const bioflocAssimilatedTanG = state.systemType === 'biofloc' ? Math.min(tanG * 0.3, oxygenG / 2) : 0;
  tanG -= bioflocAssimilatedTanG;
  oxygenG -= 2 * bioflocAssimilatedTanG;
  const capacity = bounded(config.biofilterCapacityGDay, designKg * 2, 1e8);
  const tanNitrifiedToNo2G = Math.min(tanG * 0.98, capacity, oxygenG / 3.43);
  tanG -= tanNitrifiedToNo2G;
  no2G += tanNitrifiedToNo2G;
  oxygenG = Math.max(0, oxygenG - 3.43 * tanNitrifiedToNo2G);
  const no2NitrifiedToNo3G = Math.min(no2G * 0.99, capacity, oxygenG / 1.14);
  no2G -= no2NitrifiedToNo3G;
  no3G += no2NitrifiedToNo3G;
  const dissolvedOxygenMgL = bounded((oxygenG - 1.14 * no2NitrifiedToNo3G) / m3, 0, saturation);

  const crops = day.coupledCropSlugs ?? config.coupledCropSlugs ?? [];
  const salinityChecks = crops.map((cropSlug) => ({
    cropSlug, check: checkAquaponicSalinityCompatibility(state.salinityPpt, cropSlug),
  }));
  for (const { check } of salinityChecks) {
    if (check.severity !== 'ok') alerts.push(`${check.severity}: ${check.message}`);
  }
  const demand = bounded(day.coupledPlantDemandMgNDay ?? config.coupledPlantDemandMgNDay, 0, 1e12);
  const nitrateToPlantsG = salinityChecks.every(({ check }) => check.compatible)
    ? Math.min(no3G, demand / 1000) : 0;
  no3G -= nitrateToPlantsG;

  // Exchange replaces a fraction with N-free water of matching salinity.
  // Fresh top-off mixes before overflow, preserving the fixed vessel volume.
  const exchange = bounded(config.waterExchangeFracDay, 0, 1);
  const topOffL = bounded(day.freshwaterTopOffL, 0, volumeL);
  const dilution = volumeL / (volumeL + topOffL);
  const retained = (1 - exchange) * dilution;
  const waterExchangeRemovedNG = (tanG + no2G + no3G) * (1 - retained);
  const tanMgL = tanG * retained / m3;
  const no2MgL = no2G * retained / m3;
  const no3MgL = no3G * retained / m3;
  const nh3MgL = tanMgL * unIonizedAmmoniaFraction(waterTempC, state.ph);
  const nitrogenMassResidualG = initialNG + tanAddedG - bioflocAssimilatedTanG - nitrateToPlantsG
    - waterExchangeRemovedNG - (tanMgL + no2MgL + no3MgL) * m3;

  const hypoxia = Math.max(0, 1 - dissolvedOxygenMgL / species.minDoMgL);
  const toxic = nh3MgL > species.maxSafeNh3MgL || no2MgL > species.maxSafeNo2MgL;
  const thermal = Math.max(0, species.optTempC[0] - waterTempC, waterTempC - species.optTempC[1]);
  const severe = waterTempC <= species.lethalTempC[0] || waterTempC >= species.lethalTempC[1];
  if (hypoxia > 0) alerts.push('Hypoxia: dissolved oxygen below the species minimum. Check aeration.');
  if (nh3MgL > species.maxSafeNh3MgL) alerts.push('Un-ionized ammonia exceeds the species limit.');
  if (no2MgL > species.maxSafeNo2MgL) alerts.push('Nitrite exceeds the species limit.');
  if (severe) alerts.push('Water temperature outside species survival bounds.');
  const mortality = 0.25 * hypoxia + (toxic ? 0.02 : 0) + (severe ? 0.3 : 0);
  const aliveCount = Math.floor(state.aliveCount * (1 - mortality));
  const growthFactor = (1 - hypoxia) * (toxic ? 0.5 : 1) * Math.max(0, 1 - thermal / 12);
  const gainPerAnimalG = state.aliveCount ? feedInputG * growthFactor / species.baselineFcr / state.aliveCount : 0;
  const meanWeightG = state.meanWeightG + Math.min(gainPerAnimalG, Math.max(0, species.harvestWeightG - state.meanWeightG));
  const biomassKg = aliveCount * meanWeightG / 1000;
  const cumulativeFeedKg = state.cumulativeFeedKg + feedInputG / 1000;
  const netGainKg = biomassKg - state.stockedCount * bounded(config.initialWeightG, species.stockingWeightG, 1e5) / 1000;
  const next: AquacultureTankState = {
    ...state, dayIndex: state.dayIndex + 1, aliveCount, meanWeightG, biomassKg,
    survivalPct: state.stockedCount ? 100 * aliveCount / state.stockedCount : 0,
    waterTempC, salinityPpt: state.salinityPpt * dilution, dissolvedOxygenMgL,
    tanMgL, nh3MgL, no2MgL, no3MgL,
    tssBioflocMgL: (state.tssBioflocMgL + 8 * bioflocAssimilatedTanG / m3) * retained,
    cumulativeFeedKg, cumulativeNitrateRemovedG: state.cumulativeNitrateRemovedG + nitrateToPlantsG,
    cumulativeWaterExchangedL: state.cumulativeWaterExchangedL + volumeL * exchange + topOffL,
    realizedFcr: netGainKg > 0 ? cumulativeFeedKg / netGainKg : null, alerts,
  };
  return {
    state: next, feedInputG, biomassGainG: (biomassKg - startingKg) * 1000, tanAddedG,
    tanNitrifiedToNo2G, no2NitrifiedToNo3G, bioflocAssimilatedTanG,
    nitrateSuppliedToPlantsMg: nitrateToPlantsG * 1000, nitrogenMassResidualG, salinityChecks, alerts,
  };
}

export function simulateAquaculture(config: AquacultureTankConfig, days: readonly AquacultureDayInput[]) {
  let finalState = createAquacultureTankState(config);
  const daily: ReturnType<typeof stepAquacultureDay>[] = [];
  const alerts = new Set<string>();
  let minDoMgL = days.length ? Infinity : finalState.dissolvedOxygenMgL;
  let maxNh3MgL = 0;
  let maxNo2MgL = 0;
  let maxNitrogenResidualG = 0;
  let salinityCompatible = true;
  for (const day of days) {
    const result = stepAquacultureDay(finalState, config, day);
    daily.push(result);
    finalState = result.state;
    minDoMgL = Math.min(minDoMgL, finalState.dissolvedOxygenMgL);
    maxNh3MgL = Math.max(maxNh3MgL, finalState.nh3MgL);
    maxNo2MgL = Math.max(maxNo2MgL, finalState.no2MgL);
    maxNitrogenResidualG = Math.max(maxNitrogenResidualG, Math.abs(result.nitrogenMassResidualG));
    if (result.salinityChecks.some(({ check }) => !check.compatible)) salinityCompatible = false;
    for (const alert of result.alerts) alerts.add(alert);
  }
  return {
    finalState, daily,
    summary: {
      daysSimulated: daily.length, harvestBiomassKg: finalState.biomassKg, survivalPct: finalState.survivalPct,
      totalFeedKg: finalState.cumulativeFeedKg, realizedFcr: finalState.realizedFcr,
      minDoMgL, maxNh3MgL, maxNo2MgL, finalNo3MgL: finalState.no3MgL,
      totalNitrateToPlantsG: finalState.cumulativeNitrateRemovedG,
      maxNitrogenResidualG, salinityCompatible, alerts: [...alerts],
    },
  };
}
