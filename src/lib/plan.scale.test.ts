import { describe, expect, it } from 'vitest';
import {
  MAX_DIM_M,
  MAX_ENCLOSED_DIM_M,
  MAX_OUTDOOR_DIM_M,
  maxDimForSurface,
  recommendedCellM,
} from './plan';

describe('plan scale helpers', () => {
  it('preserves legacy MAX_DIM_M and returns surface-specific limits', () => {
    expect(MAX_DIM_M).toBe(60);
    expect(MAX_OUTDOOR_DIM_M).toBe(400);
    expect(MAX_ENCLOSED_DIM_M).toBe(100);

    expect(maxDimForSurface()).toBe(400);
    expect(maxDimForSurface(null)).toBe(400);
    expect(maxDimForSurface('outdoor')).toBe(400);
    for (const surface of ['greenhouse', 'hoophouse', 'tent', 'indoor', 'warehouse'] as const) {
      expect(maxDimForSurface(surface)).toBe(100);
    }
  });

  it('scales recommendedCellM across outdoor thresholds and keeps enclosed at 0.25 m', () => {
    expect(recommendedCellM(20, 12)).toBe(0.25);
    expect(recommendedCellM(60, 40, 'outdoor')).toBe(0.25);
    expect(recommendedCellM(61, 40, 'outdoor')).toBe(0.5);
    expect(recommendedCellM(120, 80, 'outdoor')).toBe(0.5);
    expect(recommendedCellM(121, 80, 'outdoor')).toBe(1.0);
    expect(recommendedCellM(240, 200, 'outdoor')).toBe(1.0);
    expect(recommendedCellM(241, 200, 'outdoor')).toBe(2.0);
    expect(recommendedCellM(400, 400, 'outdoor')).toBe(2.0);

    // 400×400 m at recommended cell size stays <= 240 cells per axis.
    const cell400 = recommendedCellM(400, 400, 'outdoor');
    expect(Math.round(400 / cell400)).toBeLessThanOrEqual(240);

    // Enclosed surfaces remain at fine 0.25 m grid resolution.
    expect(recommendedCellM(100, 80, 'warehouse')).toBe(0.25);
    expect(recommendedCellM(40, 30, 'greenhouse')).toBe(0.25);
  });
});
