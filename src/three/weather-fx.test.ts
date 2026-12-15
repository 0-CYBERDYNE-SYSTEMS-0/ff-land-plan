import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { seedPlans } from '@/data/seed';
import { GAUNTLET_WEATHER_PRESETS } from '@/lib/weather/canonical';
import { partitionEnclosureWeather } from '@/lib/weather/enclosure';
import { createWeatherFX } from './weather-fx';

describe('GPU WeatherFX system (deterministic & Node-safe)', () => {
  it('activates exact precipitation classes per weather regime and suppresses splashes inside enclosures', () => {
    const scene = new THREE.Scene();
    const fx = createWeatherFX(scene);
    const farm1 = seedPlans[1]!;
    const camPos = new THREE.Vector3(8, 6, 8);

    fx.setPlanContext(farm1, false);

    // 1. Clear noon -> zero particles
    const clearPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['clear-noon'], 'outdoor', 'open-field');
    const clearRes = fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: clearPart, cameraPos: camPos, skyLuminance: 0.95, freezeClock: true });
    expect(clearRes.lightningFlash).toBe(0);
    expect(fx.getDiagnostics().activeRainCount).toBe(0);
    expect(fx.getDiagnostics().activeSnowCount).toBe(0);
    expect(fx.getDiagnostics().activeHailCount).toBe(0);
    expect(fx.getDiagnostics().activeSplashCount).toBe(0);

    // 2. Heavy rainstorm -> rain streaks + sky-occluded splashes, zero snow/hail
    const rainPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['heavy-rainstorm'], 'outdoor', 'open-field');
    fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: rainPart, cameraPos: camPos, skyLuminance: 0.55, freezeClock: true });
    const rainDiag = fx.getDiagnostics();
    expect(rainDiag.activeRainCount).toBeGreaterThan(1000);
    expect(rainDiag.activeSplashCount).toBeGreaterThan(50);
    expect(rainDiag.activeSnowCount).toBe(0);
    expect(rainDiag.activeHailCount).toBe(0);
    expect(rainDiag.excluded).toBe(false);

    // 3. Thunderstorm + hail -> rain + hail + deterministic lightning flash under freezeClock
    const stormPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['thunderstorm-hail'], 'outdoor', 'open-field');
    const stormRes = fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: stormPart, cameraPos: camPos, skyLuminance: 0.35, freezeClock: true });
    expect(stormRes.lightningFlash).toBeGreaterThan(0.2);
    expect(fx.getDiagnostics().activeHailCount).toBeGreaterThan(300);

    // 4. Snowfall -> swirling snowflakes, zero rain/hail
    const snowPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['snowfall-accumulation'], 'outdoor', 'open-field');
    fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: snowPart, cameraPos: camPos, skyLuminance: 0.65, freezeClock: true });
    const snowDiag = fx.getDiagnostics();
    expect(snowDiag.activeSnowCount).toBeGreaterThan(1000);
    expect(snowDiag.activeRainCount).toBe(0);
    expect(snowDiag.activeSplashCount).toBe(0);

    // 5. Greenhouse storm interior -> enclosure excluded, ZERO indoor splashes, exterior rain remains visible outside glass
    const farm7 = seedPlans[7]!;
    fx.setPlanContext(farm7, true);
    const ghPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['greenhouse-storm-interior'], 'greenhouse', 'greenhouse-glass');
    fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: ghPart, cameraPos: new THREE.Vector3(0, 1.7, 0), skyLuminance: 0.5, freezeClock: true });
    const ghDiag = fx.getDiagnostics();
    expect(ghDiag.excluded).toBe(true);
    expect(ghDiag.activeSplashCount).toBe(0);
    expect(ghDiag.activeRainCount).toBeGreaterThan(0);

    // 6. Sealed warehouse -> completely disabled
    const whPart = partitionEnclosureWeather(GAUNTLET_WEATHER_PRESETS['heavy-rainstorm'], 'warehouse', 'warehouse-vertical');
    fx.updateFromWeather({ dt: 0.016, time: 12.5, partitioned: whPart, cameraPos: new THREE.Vector3(0, 1.7, 0), skyLuminance: 0.5, freezeClock: true });
    expect(fx.getDiagnostics().activeRainCount).toBe(0);
    expect(fx.getDiagnostics().activeSplashCount).toBe(0);

    fx.dispose();
  });
});
