import { cropV5SpecFor, type CropV5BiologySpec, type CropV5Stage } from '@/data/cropsV5';
import { regimenById } from '@/data/regimens';
import { computeLeafVpdKPa } from '@/lib/worldInspection';
import type { Crop, VesselConfig } from '@/types';
import { createRootZoneState, stepRootZoneDay, type RootZoneState } from './rootZone';

export const CROP_MODEL_V5 = 'crop-model-v5';

export interface CropV5DayInput {
  date: string;
  tMinC: number;
  tMaxC: number;
  rhPct: number;
  canopyVpdKPa?: number;
  ppfdUmol: number;
  photoperiodH: number;
  co2Ppm: number;
  chilledWaterTempC?: number;
  aerated?: boolean;
  targetDrybackPct?: number;
  targetEcMsCm?: number;
  targetPh?: number;
  extraNitrateMg?: number;
  fermentsApplied?: boolean;
}

export interface CropV5PlantState {
  cropSlug: string;
  stage: CropV5Stage;
  ageDays: number;
  vegDays: number;
  flowerDaysElapsed: number;
  flipped: boolean;
  canopyHeightM: number;
  totalDryMatterGm2: number;
  harvestableDryMatterGm2: number;
  qualityIndex01: number;
  boltingRisk01: number;
  rootZone: RootZoneState;
  cumulativeStress: { vpd: number; water: number; nutrient: number; rootOxygen: number; heat: number; cold: number };
  alerts: string[];
}

function clamp(value: number, min = 0, max = 1, fallback = min): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function createCropV5State(crop: Crop, vessel?: VesselConfig): CropV5PlantState {
  return {
    cropSlug: cropV5SpecFor(crop).slug, stage: 'seedling', ageDays: 0, vegDays: 0,
    flowerDaysElapsed: 0, flipped: false, canopyHeightM: 0.02,
    totalDryMatterGm2: 0, harvestableDryMatterGm2: 0, qualityIndex01: 1, boltingRisk01: 0,
    rootZone: createRootZoneState({
      mediumKind: vessel?.medium ?? 'living-soil', volumeL: vessel?.volumeL,
      regimenId: regimenById(vessel?.regimenId)?.id, salinityPpt: vessel?.salinityPpt,
    }),
    cumulativeStress: { vpd: 0, water: 0, nutrient: 0, rootOxygen: 0, heat: 0, cold: 0 },
    alerts: [],
  };
}

function stageFor(spec: CropV5BiologySpec, age: number, elapsed: number, maturity: number): CropV5Stage {
  if (spec.photoperiodClass === 'long-day' && age >= maturity) return 'harvest';
  if (!elapsed) return age <= Math.min(7, spec.minVegDays) ? 'seedling' : 'veg';
  if (elapsed <= spec.stretchDays) return 'stretch';
  const bloom = elapsed - spec.stretchDays;
  if (bloom <= Math.ceil(spec.flowerDays / 2)) return 'early-flower';
  if (bloom <= spec.flowerDays) return 'mid-flower';
  return bloom <= spec.flowerDays + spec.ripenDays ? 'ripen' : 'harvest';
}

function canopyVpd(day: CropV5DayInput, meanC: number): number {
  const derived = computeLeafVpdKPa(meanC, clamp(day.rhPct, 0, 100, 60));
  return clamp(day.canopyVpdKPa ?? derived, 0, 20, derived);
}

function meanTemperature(day: CropV5DayInput): number {
  return (clamp(day.tMinC, -60, 70, 20) + clamp(day.tMaxC, -60, 70, 20)) / 2;
}

export function stepCropV5Day(
  state: CropV5PlantState, crop: Crop, day: CropV5DayInput, vessel?: VesselConfig,
): CropV5PlantState {
  if (state.stage === 'harvest') return state;
  const spec = cropV5SpecFor(crop);
  const ageDays = state.ageDays + 1;
  const hours = clamp(day.photoperiodH, 0, 24);
  const shortDay = spec.photoperiodClass === 'short-day';
  const leafy = spec.photoperiodClass === 'long-day';
  const triggered = shortDay
    ? 24 - hours >= spec.criticalNightH || Boolean(vessel?.flipDate && day.date >= vessel.flipDate)
    : !leafy && ageDays >= (spec.autoFlowerDay ?? spec.minVegDays);
  const flipped = state.flipped || (ageDays >= spec.minVegDays && triggered);
  const flowerDaysElapsed = state.flowerDaysElapsed + Number(flipped);
  const vegDays = state.vegDays + Number(!flipped);
  const stage = stageFor(spec, ageDays, flowerDaysElapsed, crop.growthDays);
  const mean = meanTemperature(day);
  const vpd = canopyVpd(day, mean);
  const band = spec.targetVpdByStage[stage === 'harvest' ? (leafy ? 'veg' : 'ripen') : stage];
  const vpdStress = clamp(Math.max(band.minKPa - vpd, vpd - band.maxKPa) / 1.5);
  const heat = clamp((mean - spec.optTempC[1]) / 12);
  const cold = clamp((spec.optTempC[0] - mean) / 12);
  const boltingRisk01 = clamp(state.boltingRisk01 + (leafy && hours >= 15 ? heat * 0.2 : 0));
  const root = stepRootZoneDay(state.rootZone, {
    ...day, airTempC: mean, stage: flipped ? 'flower' : 'veg',
    etDemandMm: crop.waterNeedMmDay * (0.5 + vpd * 0.5),
    targetDrybackPct: day.targetDrybackPct ?? vessel?.drybackPct,
  });
  const { ph, ecMsCm } = root.state;
  const phStress = clamp(Math.max(spec.optPh[0] - ph, ph - spec.optPh[1]) / 1.5);
  const ecTarget = flipped ? spec.targetEcFlower : spec.targetEcVeg;
  const nutrient = Math.max(root.nutrientStress01, root.phLockoutStress01, phStress, clamp((ecMsCm - ecTarget - 0.6) / 2));
  const stress = state.cumulativeStress;
  const cumulativeStress = {
    vpd: stress.vpd + vpdStress, water: stress.water + root.waterStress01,
    nutrient: stress.nutrient + nutrient, rootOxygen: stress.rootOxygen + root.rootOxygenStress01,
    heat: stress.heat + heat, cold: stress.cold + cold,
  };

  // Daily estimates. A half-saturation constant of 1/9 of the catalog
  // threshold gives 90% response there. Normalize CO2 response at 420 ppm.
  const ppfd = clamp(day.ppfdUmol, 0, 10000);
  const light = ppfd / (ppfd + spec.ppfdSaturationUmol / 9);
  const co2 = clamp(day.co2Ppm, 0, spec.co2MaxPpm, 420);
  const carbon = (co2 / (co2 + 300)) / (420 / 720);
  const trained = vessel?.training === 'scrog' || vessel?.training === 'lst';
  // Accumulated biomass closes the canopy, carrying early stress into bloom.
  const interception = clamp(0.2 + state.totalDryMatterGm2 / 350) * (trained ? 1.12 : 1);
  const response = (1 - heat) * (1 - cold) * (1 - 0.7 * vpdStress) * (1 - root.waterStress01)
    * (1 - 0.8 * nutrient) * (1 - 0.8 * root.rootOxygenStress01) * (1 - 0.6 * boltingRisk01);
  const gain = 18 * light * (hours / 12) * carbon * interception * response;
  const allocation = leafy ? 0.75 : !flipped ? 0 : stage === 'stretch' ? 0.2 : 0.65;
  const steering = flipped && root.steeringSignal === 'generative' ? 1.08 : 1;
  // Sink capacity tapers as reproductive tissue approaches its yield ceiling.
  const remaining = spec.maxDryYieldGm2 - state.harvestableDryMatterGm2;
  const harvestableDryMatterGm2 = state.harvestableDryMatterGm2
    + Math.min(remaining, gain * allocation * steering * Math.sqrt(remaining / spec.maxDryYieldGm2));
  const stretch = stage === 'stretch' ? spec.baseHeightM * (spec.stretchMultiplier - 1) / spec.stretchDays : 0;
  const elongation = flipped ? stretch : spec.baseHeightM / Math.max(1, spec.minVegDays);
  const heightFactor = trained ? 0.65 : 1;
  const canopyHeightM = Math.min(spec.maxHeightM * heightFactor,
    state.canopyHeightM + elongation * heightFactor * light * Math.min(1, hours / 12) * response);
  const alerts = [...root.alerts];
  if (boltingRisk01 > 0.4) alerts.push('Bolting risk from long days and warm air.');
  if (root.phLockoutStress01 > 0.3) alerts.push('Check substrate pH for nutrient lockout.');
  return {
    cropSlug: state.cropSlug, stage, ageDays, vegDays, flowerDaysElapsed, flipped, canopyHeightM,
    totalDryMatterGm2: state.totalDryMatterGm2 + gain, harvestableDryMatterGm2,
    qualityIndex01: clamp((state.qualityIndex01 * state.ageDays + response) / ageDays),
    boltingRisk01, rootZone: root.state, cumulativeStress, alerts,
  };
}

export function simulateCropV5(crop: Crop, days: readonly CropV5DayInput[], vessel?: VesselConfig) {
  let finalState = createCropV5State(crop, vessel);
  const daily: CropV5PlantState[] = [];
  const alerts = new Set<string>();
  let sumVpd = 0;
  let maxPythiumRisk01 = 0;
  for (const day of days) {
    finalState = stepCropV5Day(finalState, crop, day, vessel);
    daily.push(finalState);
    sumVpd += canopyVpd(day, meanTemperature(day));
    maxPythiumRisk01 = Math.max(maxPythiumRisk01, finalState.rootZone.pythiumRisk01);
    for (const alert of finalState.alerts) alerts.add(alert);
    if (finalState.stage === 'harvest') break;
  }
  const harvested = finalState.stage === 'harvest';
  return {
    finalState, daily,
    summary: {
      harvestDay: harvested ? finalState.ageDays : null, finalStage: finalState.stage,
      harvestableDryGm2: finalState.harvestableDryMatterGm2, canopyHeightM: finalState.canopyHeightM,
      qualityIndex01: finalState.qualityIndex01, meanCanopyVpdKPa: sumVpd / Math.max(1, daily.length),
      maxPythiumRisk01, dryCureTarget: harvested ? cropV5SpecFor(crop).dryCureTarget : undefined,
      alerts: [...alerts],
    },
  };
}
