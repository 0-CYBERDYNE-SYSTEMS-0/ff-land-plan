import { randomUUID } from 'node:crypto';
import { archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { environmentSnapshot } from '@/lib/environment-model';
import { climateEquipment, runAssetPhysicsSnapshot, soilCarryInputsForRun } from '@/lib/localApi';
import { SCENARIOS } from '@/lib/scenario-params';
import { buildEnvSeries, extractWeatherOverrides } from '@/lib/sim/environment';
import { simulateRun } from '@/lib/sim/engine';
import { freezeRunModelInputs } from '@/lib/sim/model-inputs';
import { canonicalizeObservations, observationMatchesRun } from '@/lib/sim/observations';
import { collectRunPredictionPairs, computeTwinScorecards } from '@/lib/sim/scorecard';
import { resolveSoilDefaults } from '@/lib/sim/soil-water';
import type { CreateSimRunInput, RunConfig, RunRecord } from '@/lib/sim/types';
import { check, environmentFor, farmFor, type FarmStore } from './store';

export async function createRun(store: FarmStore, input: CreateSimRunInput, fetchImpl: typeof fetch) {
  // Store writes replace the snapshot, so concurrent uploads cannot change this replay.
  const state = store.state;
  const farm = farmFor(state, input.farmId);
  const worlds = state.sites[farm.id]?.environments ?? [];
  const env = input.environmentId ? environmentFor(state, farm.id, input.environmentId)
    : worlds.length === 1 ? worlds[0] : undefined;
  check(env, 'Choose a growing world');
  const scenario = input.scenario ?? 'baseline';
  check(Object.hasOwn(SCENARIOS, scenario), 'Unknown scenario');
  const preset = SCENARIOS[scenario];
  const startDate = input.startDate ?? new Date().toISOString().slice(0, 10);
  check(/^\d{4}-\d{2}-\d{2}$/.test(startDate) && Number.isFinite(Date.parse(startDate))
    && new Date(startDate).toISOString().slice(0, 10) === startDate, 'Invalid start date');
  const cropModelVersion = input.cropModelVersion ?? 'crop-model-v1';
  check(cropModelVersion === 'crop-model-v1' || cropModelVersion === 'crop-model-v2');
  const assetPhysics = runAssetPhysicsSnapshot(env, env.plan);
  const carry = soilCarryInputsForRun(input.soilCarryByTarget, env);
  const calibration = state.calibrations.find(c => c.farmId === farm.id && c.environmentId === env.id);
  const config: RunConfig = {
    farmId: farm.id, lat: farm.lat, lng: farm.lng, startDate, cropModelVersion,
    basePlan: structuredClone(env.plan), environment: environmentSnapshot(env), assetPhysics,
    ...(archetypes[env.archetype].kind !== 'open' ? {
      climateModel: 'environment-v1',
      climateEquipment: climateEquipment(assetPhysics.room),
      climateTargetEquipment: Object.fromEntries(Object.entries(assetPhysics.targets).map(([k, t]) => [k, climateEquipment(t!)])),
    } : {}),
    dayCount: Math.min(3650, Math.max(1, Math.round(input.dayCount ?? 90))),
    scenario, seed: input.seed ?? 1, interventions: input.interventions ?? [],
    tempDeltaC: input.tempDeltaC ?? preset.tempDeltaC,
    precipMultiplier: input.precipMultiplier ?? preset.precipMultiplier,
    ...(input.soilOverride && { soilOverride: input.soilOverride }),
    ...(input.autoIrrigate && { autoIrrigate: input.autoIrrigate }),
    ...(carry && { soilCarryByTarget: carry }),
    ...(calibration && { calibration }),
  };
  check([config.dayCount, config.seed, config.tempDeltaC, config.precipMultiplier].every(Number.isFinite)
    && Array.isArray(config.interventions));
  const bias = state.siteWeatherBiasByFarm[farm.id];
  if (bias) {
    const { deltaTMinC, deltaTMaxC, deltaRhPct, windShelterFactor } = bias;
    config.siteWeatherBias = { deltaTMinC, deltaTMaxC, deltaRhPct, windShelterFactor };
  }
  const envSeries = await buildEnvSeries(startDate, config.dayCount, {
    lat: farm.lat, lng: farm.lng, siteBias: config.siteWeatherBias,
    tempDeltaC: config.tempDeltaC, precipMultiplier: config.precipMultiplier,
    weatherOverrides: extractWeatherOverrides(config.interventions), climateNormals: null, fetchImpl,
  });
  const ctx = { crops: [...cropLibrary, ...extendedCropLibrary, ...state.customCrops], soil: resolveSoilDefaults(null, farm.soilType, config.soilOverride) };
  config.modelInputs = freezeRunModelInputs(config, ctx);
  const end = envSeries[envSeries.length - 1].date;
  const readings = input.assimilateObservations === false ? [] : canonicalizeObservations(state.observations.filter(o =>
    o.date >= startDate && o.date <= end && observationMatchesRun(o, config)));
  const { summary } = simulateRun(config, envSeries, ctx, readings);
  const run: RunRecord = {
    id: 'run:' + randomUUID(), farmId: farm.id, createdAt: new Date().toISOString(),
    label: input.label?.trim() || [preset.label, startDate, config.dayCount + 'd'].join(' · '),
    config, envSeries, summary, status: 'complete',
  };
  if (readings.length) {
    run.observations = readings;
    summary.twinScorecards = computeTwinScorecards(collectRunPredictionPairs(run, ctx), end, config.dayCount);
  }
  return store.write(draft => {
    environmentFor(draft, farm.id, env.id);
    draft.simRuns.unshift(run);
    return run;
  });
}
