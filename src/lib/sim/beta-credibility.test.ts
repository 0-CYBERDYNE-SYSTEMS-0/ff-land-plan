import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cropLibrary } from '@/data/crops';
import { makeEnvironment } from '@/lib/environment-model';
import type { PlanState } from '@/types';
import { LIGHT_STRESS_WEIGHT } from './constants';
import { cropBaseTempC, gddRequiredC } from './drivers';
import { createRun, simulateRun, stepDay } from './engine';
import { environmentDay, NO_CLIMATE_EQUIPMENT } from './environment-climate';
import { resolveSoilDefaults, SOIL_TYPE_DEFAULTS } from './soil-water';
import type { DailyEnvironment, RunConfig } from './types';
import { effectiveStress } from './view';

const PROVENANCE = {
  tMinC: 'default',
  tMaxC: 'default',
  precipMm: 'default',
  etoMm: 'default',
} as const;

const tomato = cropLibrary.find((c) => c.slug === 'tomato')!;
const lettuce = cropLibrary.find((c) => c.slug === 'lettuce')!;
const broccoli = cropLibrary.find((c) => c.slug === 'broccoli')!;
const pea = cropLibrary.find((c) => c.slug === 'pea')!;
const oysterMushroom = cropLibrary.find((c) => c.category === 'fungus')!;

function makePlan(cropId: number, overrides: Partial<PlanState> = {}): PlanState {
  return {
    farmId: 1,
    widthM: 2,
    heightM: 2,
    cellM: 0.25,
    allowOutsideBeds: true,
    ground: {},
    planting: { '0,0': cropId },
    updatedAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeDay(date: string, overrides: Partial<DailyEnvironment> = {}): DailyEnvironment {
  const tMinC = overrides.tMinC ?? 15;
  const tMaxC = overrides.tMaxC ?? 25;
  return {
    date,
    tMinC,
    tMaxC,
    precipMm: 0,
    etoMm: 2.5,
    gddBase10C: Math.max(0, (tMinC + tMaxC) / 2 - 10),
    provenance: PROVENANCE,
    ...overrides,
  };
}

function makeSeries(startDate: string, days: number, overrides: Partial<DailyEnvironment> = {}): DailyEnvironment[] {
  const start = new Date(`${startDate}T00:00:00.000Z`);
  return Array.from({ length: days }, (_, idx) => {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + idx);
    return makeDay(d.toISOString().slice(0, 10), overrides);
  });
}

function makeConfig(cropId: number, overrides: Partial<RunConfig> = {}): RunConfig {
  return {
    farmId: 1,
    basePlan: makePlan(cropId),
    startDate: '2026-05-01',
    dayCount: 10,
    seed: 1,
    scenario: 'baseline',
    tempDeltaC: 0,
    precipMultiplier: 1,
    interventions: [],
    ...overrides,
  };
}

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('beta simulation credibility & physics fixes', () => {
  it('blocks growth and applies severe visual stress in pitch darkness, while fungi thrive without transpiration drought', () => {
    const tent = makeEnvironment(1, { archetype: 'grow-tent', widthM: 2, heightM: 2 }, 'env:1:tent');
    const darkConfig = makeConfig(tomato.id, {
      basePlan: { ...makePlan(tomato.id), planting: { '0,0': tomato.id, '1,0': oysterMushroom.id } },
      environment: { ...tent, plan: undefined } as unknown as RunConfig['environment'],
      climateModel: 'environment-v1',
      climateEquipment: { ...NO_CLIMATE_EQUIPMENT },
      climateTargetEquipment: { floor: { ...NO_CLIMATE_EQUIPMENT } },
      dayCount: 20,
    });
    const result = simulateRun(darkConfig, makeSeries('2026-05-01', 20, { tMinC: 18, tMaxC: 24, etoMm: 3 }));
    const tomatoCell = result.finalState.cells['0,0']!;
    const mushroomCell = result.finalState.cells['1,0']!;

    // Pitch-dark tomato: zero growth, severe light stress reflected in view projection.
    expect(tomatoCell.gddAccumC).toBe(0);
    expect(tomatoCell.biomassFrac).toBe(0);
    expect(tomatoCell.stress.light).toBe(LIGHT_STRESS_WEIGHT);
    expect(LIGHT_STRESS_WEIGHT).toBe(0.85);
    expect(effectiveStress(tomatoCell)).toBeGreaterThanOrEqual(0.85);

    // Mushroom: grows in the dark and suffers zero leaf transpiration drawdown.
    expect(mushroomCell.biomassFrac).toBeGreaterThan(0);
    expect(mushroomCell.stress.light).toBeUndefined();
    expect(mushroomCell.moistureFrac).toBe(0.7);
    expect(mushroomCell.stress.water).toBe(0);
  });

  it('prevents winter GDD collapse so a January tomato never ripens to 100% on one warm day', () => {
    const winterConfig = makeConfig(tomato.id, {
      startDate: '2026-01-01',
      dayCount: 5,
      meanDailyGddC: 0,
    });
    const days = [
      makeDay('2026-01-01', { tMinC: 0, tMaxC: 4 }),
      makeDay('2026-01-02', { tMinC: 1, tMaxC: 5 }),
      // One freak warm January day (mean 16 °C → 8.8 GDD above 7.2 °C base)
      makeDay('2026-01-03', { tMinC: 12, tMaxC: 20 }),
      makeDay('2026-01-04', { tMinC: 0, tMaxC: 4 }),
      makeDay('2026-01-05', { tMinC: 1, tMaxC: 5 }),
    ];
    const result = simulateRun(winterConfig, days);
    const cell = result.finalState.cells['0,0']!;

    expect(gddRequiredC(tomato, 0)).toBeGreaterThan(900);
    expect(cell.biomassFrac).toBeLessThan(0.05);
    expect(cell.readyAtDay).toBeUndefined();
    expect(result.summary.totalYieldKg).toBe(0);

    // Non-cited custom crop also never collapses on meanDailyGddC < 4.
    const customCrop = { ...tomato, id: 1005, slug: undefined, isCustom: true, growthDays: 60 };
    expect(gddRequiredC(customCrop, 0)).toBeGreaterThanOrEqual(600);
    expect(gddRequiredC(customCrop, 1.5)).toBeGreaterThanOrEqual(600);
  });

  it('uses per-crop base temperatures so cool-season lettuce grows at 7 °C', () => {
    expect(cropBaseTempC(tomato)).toBe(7.2);
    expect(cropBaseTempC(lettuce)).toBe(4);
    expect(cropBaseTempC(broccoli)).toBe(0);
    expect(cropBaseTempC(pea)).toBe(2.9);
    expect(cropBaseTempC(oysterMushroom)).toBe(5);

    const coolDays = makeSeries('2026-04-01', 15, { tMinC: 5, tMaxC: 9, precipMm: 2, etoMm: 1 });
    const lettuceResult = simulateRun(makeConfig(lettuce.id, { startDate: '2026-04-01', dayCount: 15 }), coolDays);
    const tomatoResult = simulateRun(makeConfig(tomato.id, { startDate: '2026-04-01', dayCount: 15 }), coolDays);

    expect(lettuceResult.finalState.cells['0,0']!.gddAccumC).toBeGreaterThan(30);
    expect(lettuceResult.finalState.cells['0,0']!.biomassFrac).toBeGreaterThan(0.04);
    expect(tomatoResult.finalState.cells['0,0']!.gddAccumC).toBe(0);
  });

  it('keeps residential grow tents in conditioned room temperatures during winter freezes', () => {
    const tent = makeEnvironment(1, { archetype: 'grow-tent', widthM: 2, heightM: 2 }, 'env:1:tent');
    const harshWinter = { tMinC: -20, tMaxC: -10, precipMm: 5, dliNaturalMol: 4, rhPct: 60 };
    const indoorDay = environmentDay(tent, harshWinter, {
      ...NO_CLIMATE_EQUIPMENT,
      ppfdUmol: 350,
      lightingW: 200,
      photoperiodH: 18,
    });

    expect(indoorDay.tMinC).toBeGreaterThanOrEqual(16);
    expect(indoorDay.tMaxC).toBeLessThanOrEqual(28);
    expect(indoorDay.rainMm).toBe(0);

    // Explicit ambientTempC override is still respected (e.g. unheated garage).
    const garageDay = environmentDay(
      { ...tent, setpoints: { ...tent.setpoints, ambientTempC: 8 } },
      harshWinter,
      NO_CLIMATE_EQUIPMENT,
    );
    expect(garageDay.tMinC).toBeCloseTo(8, 3);
  });

  it('prevents a 20 L/day dehumidifier from slamming room RH to 0% and increases ET with higher ACH', () => {
    const room = makeEnvironment(1, { archetype: 'grow-room', widthM: 4, heightM: 3 }, 'env:1:room');
    const weather = { tMinC: 20, tMaxC: 24, precipMm: 0, dliNaturalMol: 0, rhPct: 75 };
    const noDehum = environmentDay(room, weather, NO_CLIMATE_EQUIPMENT, { rhPct: 80, co2Ppm: 420 }, { transpirationKgDay: 2 });
    const withDehum = environmentDay(
      room,
      weather,
      { ...NO_CLIMATE_EQUIPMENT, dehumLpd: 20, dehumDerateBelowRh: 50 },
      { rhPct: 80, co2Ppm: 420 },
      { transpirationKgDay: 2 },
    );

    expect(withDehum.rhPct).toBeLessThan(noDehum.rhPct);
    expect(withDehum.rhPct).toBeGreaterThanOrEqual(49.5);

    // Higher airflow (achBoost) increases ET factor instead of decreasing it.
    const stillAir = environmentDay(room, { ...weather, rhPct: 60 }, NO_CLIMATE_EQUIPMENT);
    const boostedAir = environmentDay(room, { ...weather, rhPct: 60 }, { ...NO_CLIMATE_EQUIPMENT, achBoost: 0.9 });
    expect(boostedAir.ach).toBeGreaterThan(stillAir.ach);
    expect(boostedAir.etFactor).toBeGreaterThan(stillAir.etFactor);
  });

  it('prevents sealed rooms from harvesting outdoor rain while protected roofs and open barrels collect rain', () => {
    const emptyTerms = {
      ppfdUmol: 0, lightingW: 0, photoperiodH: 0, achBoost: 0, mixing: 0,
      heatingKw: 0, coolingKw: 0, coolingElectricalKw: 0, dehumLpd: 0,
      dehumDerateBelowRh: 50, co2TargetPpm: null, co2KgDay: 0, tiers: 1,
      soilless: false, waterStoreL: 100, nursery: false,
    };
    const makeStoreConfig = (archetype: 'grow-room' | 'greenhouse-glass' | 'open-field') => {
      const env = makeEnvironment(1, { archetype, widthM: 10, heightM: 10 }, `env:1:${archetype}`);
      return makeConfig(tomato.id, {
        environment: { ...env, plan: undefined } as unknown as RunConfig['environment'],
        assetPhysics: { model: 'assets-v1', room: emptyTerms, targets: {}, soillessCells: {}, hydroRequiredCells: {} },
      });
    };
    const rainyDay = makeDay('2026-05-01', { precipMm: 10 });

    const sealedCfg = makeStoreConfig('grow-room');
    const sealedStep = stepDay({ ...createRun(sealedCfg), waterStoreL: 0 }, rainyDay, sealedCfg);
    expect(sealedStep.state.waterStoreL).toBe(0);

    const greenhouseCfg = makeStoreConfig('greenhouse-glass');
    const greenhouseStep = stepDay({ ...createRun(greenhouseCfg), waterStoreL: 0 }, rainyDay, greenhouseCfg);
    expect(greenhouseStep.state.waterStoreL).toBe(100); // 10 mm × 100 m² capped at 100 L

    const openCfg = makeStoreConfig('open-field');
    const openStep = stepDay({ ...createRun(openCfg), waterStoreL: 0 }, makeDay('2026-05-01', { precipMm: 1 }), openCfg);
    expect(openStep.state.waterStoreL).toBe(40); // 1 mm × capped 40 m² catchment
  });

  it('kills tender crops permanently on hard freeze (<= -2 °C) in v1', () => {
    const cfg = makeConfig(tomato.id, { dayCount: 15 });
    const days = [
      ...makeSeries('2026-05-01', 5, { tMinC: 14, tMaxC: 24, precipMm: 3 }),
      makeDay('2026-05-06', { tMinC: -4, tMaxC: 6 }),
      ...makeSeries('2026-05-07', 9, { tMinC: 16, tMaxC: 26, precipMm: 3 }),
    ];
    const result = simulateRun(cfg, days);
    const afterFreeze = stepDay(
      simulateRun(cfg, days.slice(0, 5)).finalState,
      days[5]!,
      cfg,
    ).state.cells['0,0']!;
    const finalCell = result.finalState.cells['0,0']!;

    expect(afterFreeze.dead).toBe(true);
    expect(finalCell.dead).toBe(true);
    // Dead crop never resumes growth or pays harvest yield.
    expect(finalCell.gddAccumC).toBe(afterFreeze.gddAccumC);
    expect(result.summary.totalYieldKg).toBe(0);
  });

  it('auto-irrigates enclosed tent crops when smart mode is on and respects finite water stores', () => {
    const tent = makeEnvironment(1, { archetype: 'grow-tent', widthM: 2, heightM: 2 }, 'env:1:tent');
    const litEquipment = { ...NO_CLIMATE_EQUIPMENT, ppfdUmol: 350, lightingW: 200, photoperiodH: 18 };
    const baseCfg = makeConfig(lettuce.id, {
      basePlan: makePlan(lettuce.id, {
        planting: { '0,0': lettuce.id, '1,0': lettuce.id, '0,1': lettuce.id, '1,1': lettuce.id },
      }),
      environment: { ...tent, plan: undefined } as unknown as RunConfig['environment'],
      climateModel: 'environment-v1',
      climateEquipment: litEquipment,
      climateTargetEquipment: { floor: litEquipment },
      dayCount: 60,
    });
    const days = makeSeries('2026-05-01', 60, { tMinC: 18, tMaxC: 22, precipMm: 0, etoMm: 3 });

    const dryRun = simulateRun({ ...baseCfg, autoIrrigate: 'off' }, days);
    const smartRun = simulateRun({ ...baseCfg, autoIrrigate: 'smart' }, days);

    expect(dryRun.summary.irrigatedMm).toBe(0);
    expect(dryRun.summary.stressDays.water).toBeGreaterThan(20);
    expect(smartRun.summary.irrigatedMm).toBeGreaterThan(0);
    expect(smartRun.summary.stressDays.water).toBe(0);
    expect(smartRun.finalState.cells['0,0']!.moistureFrac).toBeGreaterThanOrEqual(0.45);
    expect(smartRun.summary.totalYieldKg).toBeGreaterThan(dryRun.summary.totalYieldKg);

    // Finite waterStoreL is respected: a tiny 1 L tank runs dry and emits water-short.
    const emptyTerms = {
      ppfdUmol: 0, lightingW: 0, photoperiodH: 0, achBoost: 0, mixing: 0,
      heatingKw: 0, coolingKw: 0, coolingElectricalKw: 0, dehumLpd: 0,
      dehumDerateBelowRh: 50, co2TargetPpm: null, co2KgDay: 0, tiers: 1,
      soilless: false, waterStoreL: 1, nursery: false,
    };
    const finiteStoreRun = simulateRun({
      ...baseCfg,
      autoIrrigate: 'smart',
      assetPhysics: { model: 'assets-v1', room: emptyTerms, targets: {}, soillessCells: {}, hydroRequiredCells: {} },
    }, days);
    expect(finiteStoreRun.finalState.waterStoreL).toBe(0);
    expect(finiteStoreRun.events.some((ev) => ev.kind === 'water-short')).toBe(true);
    expect(finiteStoreRun.summary.irrigatedMm).toBeLessThan(smartRun.summary.irrigatedMm);
  });

  it('maps farm.soilType defaults and soilOverride for non-US farms when SSURGO is null', () => {
    expect(resolveSoilDefaults(null, 'sandy')).toEqual(SOIL_TYPE_DEFAULTS.sandy);
    expect(resolveSoilDefaults(null, 'peat')).toEqual(SOIL_TYPE_DEFAULTS.peat);
    expect(resolveSoilDefaults({ awcMmPerCm: null, organicMatterPct: null }, 'clay')).toEqual({
      awcMmPerCm: 1.8,
      organicMatterPct: 3.5,
    });
    expect(resolveSoilDefaults({ awcMmPerCm: 1.7, organicMatterPct: 3.0 }, 'sandy')).toEqual({
      awcMmPerCm: 1.7,
      organicMatterPct: 3.0,
    });
    expect(resolveSoilDefaults(null, 'sandy', { awcMmPerCm: 2.2, organicMatterPct: 6.5 })).toEqual({
      awcMmPerCm: 2.2,
      organicMatterPct: 6.5,
    });

    // Sandy soil dries out faster than peat soil under identical weather.
    const dryWeather = makeSeries('2026-05-01', 12, { tMinC: 15, tMaxC: 25, precipMm: 0, etoMm: 3.5 });
    const sandy = simulateRun(makeConfig(tomato.id, { dayCount: 12, soilOverride: SOIL_TYPE_DEFAULTS.sandy }), dryWeather);
    const peat = simulateRun(makeConfig(tomato.id, { dayCount: 12, soilOverride: SOIL_TYPE_DEFAULTS.peat }), dryWeather);
    expect(sandy.finalState.cells['0,0']!.moistureFrac).toBeLessThan(peat.finalState.cells['0,0']!.moistureFrac);
  });

  it('auto-creates a SitePlan on savePlan for new farms and resolves active plan for multi-world farms', async () => {
    const storage = new MemoryStorage();
    vi.stubGlobal('localStorage', storage);
    vi.resetModules();

    const [{ localApi }, { getActiveEnvironment, getActiveFarmPlan }, { ENV_RECORDS_ENABLED }] = await Promise.all([
      import('@/lib/localApi'),
      import('@/lib/activePlan'),
      import('@/lib/featureFlags'),
    ]);
    expect(ENV_RECORDS_ENABLED).toBe(true);

    // 1. New farm creation + savePlan with ENV_RECORDS_ENABLED=true must not throw!
    const createdFarm = await localApi.createFarm({
      name: 'Brand New Tent Farm',
      description: 'Test farm',
      lat: 51.5,
      lng: -0.1,
      areHa: 0.01,
      soilType: 'sandy',
    });
    const saved = await localApi.savePlan(makePlan(lettuce.id, {
      farmId: createdFarm.id,
      surface: 'tent',
      widthM: 2,
      heightM: 2,
      planting: { '1,1': lettuce.id },
    }));
    expect(saved.planting).toEqual({ '1,1': lettuce.id });
    const site = await localApi.getSitePlan(createdFarm.id);
    expect(site?.environments).toHaveLength(1);
    expect(site?.environments[0]?.archetype).toBe('grow-tent');
    expect(await localApi.getSelectedEnvironmentId(createdFarm.id)).toBe(site?.environments[0]?.id);

    // 2. Multi-world farm: bare getPlan returns null, getActiveFarmPlan returns the selected world's plan!
    const secondEnv = await localApi.createEnvironment(createdFarm.id, {
      archetype: 'greenhouse-glass',
      label: 'Backyard Glasshouse',
      widthM: 6,
      heightM: 4,
    });
    await localApi.savePlan(makePlan(tomato.id, {
      farmId: createdFarm.id,
      widthM: 6,
      heightM: 4,
      planting: { '2,2': tomato.id },
    }), secondEnv.id);

    expect(await localApi.getPlan(createdFarm.id)).toBeNull();
    await expect(localApi.savePlan(saved, undefined)).rejects.toThrow('Choose a growing world');

    const activeEnv = await getActiveEnvironment(createdFarm.id);
    const activePlan = await getActiveFarmPlan(createdFarm.id);
    expect(activeEnv?.id).toBe(secondEnv.id);
    expect(activePlan?.planting).toEqual({ '2,2': tomato.id });
    expect(activePlan?.surface).toBe('greenhouse');
  });

  it('clamps Open-Meteo volumetric soil moisture above 0.5 m3/m3 to <= 100%', async () => {
    vi.stubGlobal('localStorage', new MemoryStorage());
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        current: {
          time: '2026-06-01T12:00',
          temperature_2m: 18,
          apparent_temperature: 18,
          relative_humidity_2m: 80,
          wind_speed_10m: 5,
          precipitation: 12,
          cloud_cover: 90,
          weather_code: 63,
        },
        hourly: {
          time: ['2026-06-01T11:00', '2026-06-01T12:00'],
          temperature_2m: [17, 18],
          relative_humidity_2m: [82, 80],
          soil_temperature_0cm: [15, 16],
          soil_moisture_0_to_1cm: [0.68, 0.72],
          uv_index: [1, 2],
        },
        daily: {
          time: ['2026-05-31', '2026-06-01'],
          temperature_2m_max: [19, 20],
          temperature_2m_min: [11, 12],
          precipitation_sum: [5, 12],
          weather_code: [61, 63],
        },
      }),
    }));
    const { fetchFarmWeather } = await import('@/lib/weather');
    const result = await fetchFarmWeather(47.6, -122.3);
    expect(result.weather.current.soilMoisture).toBe(100);
    expect(result.history[0]?.soilMoisture).toBe(100);
  });

  it('renders indoor climate card, light stress diagnostics, and refill water control in SimDrawer', async () => {
    const { SimDrawer } = await import('@/components/world/SimDrawer');
    const markup = renderToStaticMarkup(createElement(SimDrawer, {
      open: true,
      onClose: () => {},
      scrubDate: '2026-05-05',
      onScrubDate: () => {},
      onToday: () => {},
      seasonDay: null,
      seasonComplete: false,
      onJumpSeasonStart: () => {},
      onDismissSeason: () => {},
      timeOfDay: 0.5,
      onTimeOfDay: () => {},
      autoTime: false,
      onAutoTime: () => {},
      playing: false,
      simSpeed: 1,
      onSimSpeed: () => {},
      scenario: 'baseline',
      onScenario: () => {},
      weather: null,
      weatherCached: false,
      cropProgress: [{
        id: tomato.id,
        name: tomato.name,
        plantedAt: '2026-05-01',
        targetKey: 'floor',
        targetLabel: 'Floor',
        stage: 0,
        pct: 0,
        stress: 0.85,
      }],
      selectedRowKey: `${tomato.id}|2026-05-01|floor|`,
      cellDiagnostics: [{
        cropId: tomato.id,
        targetKey: 'floor',
        targetLabel: 'Floor',
        plantedAt: '2026-05-01',
        cropName: tomato.name,
        gddLabel: 'GDD',
        gddAccumC: 0,
        gddRequiredC: 1070.5,
        moistureFrac: 0.65,
        awcMmPerCm: 1.5,
        rootDepthCm: 30,
        awcCapMm: 45,
        bucketMm: 29.3,
        nitrogenKgHa: 480,
        stress: { water: 0, heat: 0, cold: 0, nitrogen: 0, light: 0.85 },
        todayGddC: 10,
        todayEtMm: 2,
        todayTMinC: 19,
        todayTMaxC: 23,
        cropMinTempC: 10,
        cropMaxTempC: 32,
        sources: { temp: 'model-estimate', precip: 'default', eto: 'default' },
      }],
      runTimeline: {
        dayIndex: 4,
        days: 30,
        interventions: [],
        events: [],
        climate: {
          tMinC: 19,
          tMaxC: 23,
          rhPct: 62,
          vpdKPa: 0.94,
          dliMol: 14.2,
          dliAvailable: true,
          co2Ppm: 820,
          leafWetHours: 0,
          etFactor: 0.85,
          rainMm: 0,
          ach: 0.4,
          provenance: { source: 'model-estimate', derivedFrom: 'equipment' },
        },
        waterStoreL: 45,
        waterStoreCapacityL: 200,
      },
      onAddIntervention: () => ({ ok: true, day: 4 }),
    }));

    expect(markup).toContain('Indoor climate');
    expect(markup).toContain('62%');
    expect(markup).toContain('0.94 kPa');
    expect(markup).toContain('14.2 mol');
    expect(markup).toContain('820 ppm');
    expect(markup).toContain('light stress 0.9');
    expect(markup).toContain('Refill water');
    expect(markup).toContain('45 / 200 L');
  });
});
