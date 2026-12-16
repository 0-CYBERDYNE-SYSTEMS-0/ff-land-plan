import { describe, expect, it } from 'vitest';
import type { WeatherCurrent } from '@/types';
import type { DailyEnvironment } from '@/lib/sim/types';
import {
  GAUNTLET_PRESET_IDS,
  GAUNTLET_WEATHER_PRESETS,
  classifyWmoCode,
  computeCelestialState,
  dewPointMagnusC,
  parseWeatherUrlOverrides,
  resolveCanonicalWeatherFromLive,
  resolveCanonicalWeatherFromSimDay,
  vaporPressureDeficitKPa,
  wetBulbStullC,
  windToWorldVecMs,
} from './canonical';
import { partitionEnclosureWeather } from './enclosure';

const ALL_28_WMO_CODES = [
  0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57,
  61, 63, 65, 66, 67, 71, 73, 75, 77,
  80, 81, 82, 85, 86, 95, 96, 99,
] as const;

describe('canonical weather psychrometrics & vectors', () => {
  it('enforces physical psychrometric inequalities (Td <= Tw <= T and VPD >= 0)', () => {
    for (const t of [-15, -2, 0, 12, 24, 38]) {
      for (const rh of [15, 45, 75, 95, 100]) {
        const td = dewPointMagnusC(t, rh);
        const tw = wetBulbStullC(t, rh);
        const vpd = vaporPressureDeficitKPa(t, rh);
        expect(td).toBeLessThanOrEqual(t + 1e-6);
        expect(tw).toBeGreaterThanOrEqual(td - 1e-6);
        expect(tw).toBeLessThanOrEqual(t + 1e-6);
        expect(vpd).toBeGreaterThanOrEqual(0);
        if (rh === 100) expect(vpd).toBeCloseTo(0, 5);
      }
    }
  });

  it('converts meteorological wind FROM direction to world-space blowing TOWARD velocity', () => {
    // Wind FROM North (0 deg) blows South (+Z) at 10 m/s (36 km/h)
    const north = windToWorldVecMs(36, 0);
    expect(north.x).toBeCloseTo(0, 5);
    expect(north.z).toBeCloseTo(10, 5);
    // Wind FROM West (270 deg) blows East (+X)
    const west = windToWorldVecMs(36, 270);
    expect(west.x).toBeCloseTo(10, 5);
    expect(west.z).toBeCloseTo(0, 5);
  });

  it('computes real astronomical solar elevation differences across seasons & latitudes via suncalc', () => {
    const summerNoon = computeCelestialState('2026-06-21', 0.5, 45.52, -122.68);
    const winterNoon = computeCelestialState('2026-12-21', 0.5, 45.52, -122.68);
    const midnight = computeCelestialState('2026-06-21', 0.05, 45.52, -122.68);

    expect(summerNoon.sunElevationDeg).toBeGreaterThan(60);
    expect(winterNoon.sunElevationDeg).toBeGreaterThan(15);
    expect(winterNoon.sunElevationDeg).toBeLessThan(30);
    expect(summerNoon.sunElevationDeg - winterNoon.sunElevationDeg).toBeGreaterThan(40);
    expect(midnight.sunElevationDeg).toBeLessThan(0);
    expect(midnight.night01).toBeGreaterThan(0.6);
    expect(Math.hypot(summerNoon.sunDir.x, summerNoon.sunDir.y, summerNoon.sunDir.z)).toBeCloseTo(1, 5);
  });
});

describe('28-code WMO classification & live canonical resolution', () => {
  it('classifies all 28 standard Open-Meteo WMO codes cleanly', () => {
    for (const code of ALL_28_WMO_CODES) {
      const c = classifyWmoCode(code);
      expect(c.desc.length).toBeGreaterThan(2);
      const live: WeatherCurrent = {
        tempC: code >= 71 && code <= 86 ? -2 : code >= 56 && code <= 67 && code !== 61 && code !== 63 && code !== 65 ? -1 : 16,
        feelsLikeC: 15,
        humidity: code === 45 || code === 48 ? 99 : 75,
        windSpeedKmh: 12,
        precipMm: c.precipKind === 'none' ? 0 : 4,
        uvIndex: 3,
        cloudCover: code === 0 ? 5 : 85,
        soilTempC: 12,
        soilMoisture: 55,
        weatherCode: code,
        weatherDesc: c.desc,
      };
      const resolved = resolveCanonicalWeatherFromLive(live, { dateISO: '2026-05-15', timeOfDay01: 0.5 });
      expect(Number.isFinite(resolved.surfaceWetness01)).toBe(true);
      expect(Number.isFinite(resolved.puddleFill01)).toBe(true);
      expect(Number.isFinite(resolved.snowCoverage01)).toBe(true);
    }
  });

  it('keeps staggered rain progression: drizzle darkens surfaces with zero puddles, heavy rain activates puddles', () => {
    const drizzle = GAUNTLET_WEATHER_PRESETS['light-drizzle'];
    const rainstorm = GAUNTLET_WEATHER_PRESETS['heavy-rainstorm'];

    expect(drizzle.regime).toBe('drizzle');
    expect(drizzle.surfaceWetness01).toBeGreaterThan(0.25);
    expect(drizzle.puddleFill01).toBe(0);

    expect(rainstorm.regime).toBe('rain');
    expect(rainstorm.surfaceWetness01).toBeGreaterThan(0.8);
    expect(rainstorm.puddleFill01).toBeGreaterThan(0.5);
    expect(rainstorm.rainImpact01).toBeGreaterThan(0.7);
  });

  it('produces all 12 deterministic Gauntlet presets with distinct regimes and invariants', () => {
    expect(GAUNTLET_PRESET_IDS).toHaveLength(12);
    expect(GAUNTLET_WEATHER_PRESETS['clear-noon'].precipIntensity01).toBe(0);
    expect(GAUNTLET_WEATHER_PRESETS['golden-hour'].celestial.sunElevationDeg).toBeCloseTo(8.5, 1);
    expect(GAUNTLET_WEATHER_PRESETS['dawn-frost-dew'].frostRime01).toBeGreaterThan(0.4);
    expect(GAUNTLET_WEATHER_PRESETS['dense-fog'].fogDensity01).toBeGreaterThan(0.7);
    expect(GAUNTLET_WEATHER_PRESETS['thunderstorm-hail'].lightningPerMin).toBeGreaterThan(5);
    expect(GAUNTLET_WEATHER_PRESETS['thunderstorm-hail'].hailIntensity01).toBeGreaterThan(0.6);
    expect(GAUNTLET_WEATHER_PRESETS['snowfall-accumulation'].snowCoverage01).toBeGreaterThan(0.8);
    expect(GAUNTLET_WEATHER_PRESETS['freezing-rain-glaze'].iceGlaze01).toBeGreaterThan(0.6);
    expect(GAUNTLET_WEATHER_PRESETS['heatwave-drought'].droughtDust01).toBeGreaterThan(0.5);
    expect(GAUNTLET_WEATHER_PRESETS['clear-night-fullmoon'].celestial.moonPhaseFrac).toBeGreaterThan(0.9);
  });

  it('parses URL override flags cleanly', () => {
    const o = parseWeatherUrlOverrides('?ffweather=heavy-rainstorm&ffweatherDbg=puddleRipples&fffreeze=1&ffveil=10110');
    expect(o.preset).toBe('heavy-rainstorm');
    expect(o.debugMode).toBe('puddleRipples');
    expect(o.freezeClock).toBe(true);
    expect(o.veilFlags).toEqual({ aerial: true, fog: false, cloudHaze: true, bloom: true, grade: false });
  });
});

describe('sim daily-to-diurnal snowpack mass balance & determinism', () => {
  const makeDay = (date: string, tMinC: number, tMaxC: number, precipMm: number): DailyEnvironment => ({
    date,
    tMinC,
    tMaxC,
    precipMm,
    etoMm: 1.5,
    gddBase10C: Math.max(0, (tMinC + tMaxC) / 2 - 10),
    provenance: {
      tMinC: 'open-meteo-archive',
      tMaxC: 'open-meteo-archive',
      precipMm: 'open-meteo-archive',
      etoMm: 'open-meteo-archive',
    },
  });

  it('accumulates snowpack over cold wet days and melts it gradually on warm clear days', () => {
    const series: DailyEnvironment[] = [
      makeDay('2026-01-10', -6, -1, 10),
      makeDay('2026-01-11', -5, -1, 8),
      makeDay('2026-01-12', -4, -1, 0), // clear post-storm snowpack
      makeDay('2026-01-13', 2, 10, 0),  // warm melt day (mean +6 -> -21 mm SWE)
    ];

    const storm = resolveCanonicalWeatherFromSimDay(series, 1, 0.5);
    const clearSnowpack = resolveCanonicalWeatherFromSimDay(series, 2, 0.5);
    const melted = resolveCanonicalWeatherFromSimDay(series, 3, 0.6);

    expect(storm.precipKind).toBe('snow');
    expect(clearSnowpack.precipKind).toBe('none');
    expect(clearSnowpack.snowDepthM).toBeGreaterThan(0.10);
    expect(clearSnowpack.regime).toBe('snowpack-clear');
    expect(melted.snowDepthM).toBeLessThan(clearSnowpack.snowDepthM);
    // Exact determinism
    expect(resolveCanonicalWeatherFromSimDay(series, 2, 0.5)).toEqual(clearSnowpack);
  });
});

describe('9-world enclosure weather partitioning', () => {
  it('blocks all indoor precipitation, puddles, and ground snow in glazed & sealed worlds while driving glazing effects', () => {
    const storm = GAUNTLET_WEATHER_PRESETS['greenhouse-storm-interior'];
    const snow = GAUNTLET_WEATHER_PRESETS['snowfall-accumulation'];

    const outdoor = partitionEnclosureWeather(storm, 'outdoor', 'open-field');
    expect(outdoor.interior.precipAllowed).toBe(true);
    expect(outdoor.interior.puddlesAllowed).toBe(true);
    expect(outdoor.boundary.glassRaindrops01).toBe(0);

    const greenhouse = partitionEnclosureWeather(storm, 'greenhouse', 'greenhouse-glass', { tempC: 22, rhPct: 84 });
    expect(greenhouse.interior.precipAllowed).toBe(false);
    expect(greenhouse.interior.puddlesAllowed).toBe(false);
    expect(greenhouse.interior.groundSnowAllowed).toBe(false);
    expect(greenhouse.interior.glazedTranslucent).toBe(true);
    expect(greenhouse.boundary.glassRaindrops01).toBeGreaterThan(0.7);
    expect(greenhouse.boundary.glassCondensation01).toBeGreaterThan(0.2);
    expect(greenhouse.boundary.acousticSurface).toBe('glass');

    const greenhouseSnow = partitionEnclosureWeather(snow, 'greenhouse', 'greenhouse-glass', { tempC: 18, rhPct: 75 });
    expect(greenhouseSnow.interior.groundSnowAllowed).toBe(false);
    expect(greenhouseSnow.boundary.roofSnowCap01).toBeGreaterThan(0.5);
    expect(greenhouseSnow.boundary.glassFrost01).toBeGreaterThan(0.3);

    const warehouse = partitionEnclosureWeather(storm, 'warehouse', 'warehouse-vertical');
    expect(warehouse.interior.sealedOpaque).toBe(true);
    expect(warehouse.interior.precipAllowed).toBe(false);
    expect(warehouse.boundary.glassRaindrops01).toBe(0);
    expect(warehouse.boundary.acousticSurface).toBe('metal');
  });
});
