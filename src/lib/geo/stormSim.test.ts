import { describe, expect, it } from 'vitest';
import type { SoilProfile } from '@/lib/soil';
import {
  compareStormRuns,
  deriveStormSoilParams,
  getStormPreset,
  runStormSimulation,
  STORM_PRESETS,
  STORM_UNCERTAINTY_NOTE,
} from './stormSim';

function makeSoil(overrides: Partial<SoilProfile>): SoilProfile {
  return {
    source: 'usda-sda',
    name: 'Test Soil',
    texture: null,
    ph: 6.5,
    organicMatterPct: 3.0,
    cecCmolKg: 14,
    awcMmPerCm: 1.5,
    soilType: 'loam',
    ...overrides,
  };
}

describe('stormSim', () => {
  it('ships all 5 required storm presets', () => {
    expect(STORM_PRESETS.map((p) => p.preset)).toEqual([
      'gentle-rain',
      'heavy-storm',
      'extreme-storm',
      'spring-snowmelt',
      'live-forecast',
    ]);
    expect(getStormPreset('heavy-storm').totalDepthMm).toBe(75);
    expect(getStormPreset('spring-snowmelt').isSnowmelt).toBe(true);
  });

  it('derives Green-Ampt soil params from Rawls defaults and honors real Ksat and restrictions', () => {
    const def = deriveStormSoilParams(null, 0.5);
    expect(def.textureLabel).toBe('loam');
    expect(def.ksatMmHr).toBeCloseTo(13.2, 2);

    const sandy = deriveStormSoilParams(makeSoil({ soilType: 'sandy' }), 0.5);
    const clay = deriveStormSoilParams(makeSoil({ soilType: 'clay' }), 0.5);
    expect(sandy.ksatMmHr).toBeGreaterThan(clay.ksatMmHr * 10);

    const measured = deriveStormSoilParams(makeSoil({
      soilType: 'loam',
      ksatUmPerS: 10, // 36 mm/hr
      bedrockDepthMinCm: 45,
      awcMmPerCm: 1.2,
    }), 0.5);
    expect(measured.ksatMmHr).toBeCloseTo(36.0, 2);
    expect(measured.effectiveDepthCm).toBe(45);
    expect(measured.maxStorageMm).toBeLessThan(def.maxStorageMm);
    expect(measured.summary).toMatch(/measured Ksat/i);
    expect(measured.summary).toMatch(/45 cm/);
  });

  it('closes mass balance < 0.5% on tilted plane, closed bowl, sandy and clay soils', () => {
    const w = 12;
    const h = 12;
    const step = 2;
    const plane = new Float32Array(w * h);
    const bowl = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        plane[y * w + x] = 100 + (w - 1 - x) * 0.2;
        const border = x === 0 || x === w - 1 || y === 0 || y === h - 1;
        bowl[y * w + x] = border ? 102 : 100;
      }
    }
    bowl[0 * w + 6] = 100.4; // low spillway notch
    bowl[6 * w + 6] = 99.6;

    const heavy = getStormPreset('heavy-storm');
    const sandySoil = makeSoil({ soilType: 'sandy' });
    const claySoil = makeSoil({ soilType: 'clay' });

    const rPlaneSandy = runStormSimulation({ heights: plane, width: w, height: h, xStepM: step, yStepM: step, input: heavy, soil: sandySoil });
    const rPlaneClay = runStormSimulation({ heights: plane, width: w, height: h, xStepM: step, yStepM: step, input: heavy, soil: claySoil });
    const rBowlClay = runStormSimulation({ heights: bowl, width: w, height: h, xStepM: step, yStepM: step, input: heavy, soil: claySoil });

    for (const r of [rPlaneSandy, rPlaneClay, rBowlClay]) {
      expect(r.massBalanceErrorPct).toBeLessThan(0.5);
      expect(r.uncertaintyNote).toBe(STORM_UNCERTAINTY_NOTE);
    }

    // Sandy soil infiltrates substantially more than clay; clay sheds more outflow & higher peak.
    expect(rPlaneSandy.infiltratedM3).toBeGreaterThan(rPlaneClay.infiltratedM3);
    expect(rPlaneClay.outletOutflowM3).toBeGreaterThan(rPlaneSandy.outletOutflowM3);
    expect(rPlaneClay.peakDischargeLps).toBeGreaterThan(rPlaneSandy.peakDischargeLps);

    // Closed bowl captures ponded water and reduces outlet outflow relative to tilted plane.
    expect(rBowlClay.pondedCaptureM3).toBeGreaterThan(1);
    expect(rBowlClay.maxPondedDepthM).toBeGreaterThan(0.1);
    const cmp = compareStormRuns(rPlaneClay, rBowlClay);
    expect(cmp.deltaOutletOutflowM3).toBeLessThan(0);
    expect(cmp.deltaOutletPct).toBeLessThan(0);
    expect(cmp.deltaPondedCaptureM3).toBeGreaterThan(0);
  });

  it('handles NaN cells cleanly and produces deterministic results', () => {
    const heights = new Float32Array([
      Number.NaN, 100, 100,
      101, 100, 99.5,
      101, 100.5, 100,
    ]);
    const input = getStormPreset('gentle-rain');
    const a = runStormSimulation({ heights, width: 3, height: 3, xStepM: 2, yStepM: 2, input });
    const b = runStormSimulation({ heights, width: 3, height: 3, xStepM: 2, yStepM: 2, input });
    expect(Number.isNaN(a.runoffMm[0])).toBe(true);
    expect(a.massBalanceErrorPct).toBeLessThan(0.5);
    expect(a.outletOutflowM3).toBe(b.outletOutflowM3);
    expect(a.infiltratedM3).toBe(b.infiltratedM3);
    expect(Array.from(a.pondedWaterM.slice(1))).toEqual(Array.from(b.pondedWaterM.slice(1)));
  });
});
