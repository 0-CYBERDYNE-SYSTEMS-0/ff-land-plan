import { describe, expect, it } from 'vitest';
import { computeHydrology, sampleGridBilinear } from './hydrology';
import { computeHydrologyAsync } from './hydrologyClient';

describe('hydrology', () => {
  it('handles a tilted plane at 1600 m with accurate Horn slope/aspect, increasing flow, and zero ponding', () => {
    const width = 8;
    const height = 6;
    const xStepM = 2;
    const yStepM = 2;
    const slope = 0.25; // rise/run descending toward east (+col)
    const dem = new Float32Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        // High on west (x=0), low on east (x=width-1)
        dem[y * width + x] = 1600 + (width - 1 - x) * xStepM * slope;
      }
    }

    const res = computeHydrology(dem, width, height, xStepM, yStepM);
    const expectedSlopeDeg = Math.atan(slope) * (180 / Math.PI);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        expect(res.slopeDeg[i]).toBeCloseTo(expectedSlopeDeg, 3);
        // Downslope points East = 90 deg compass azimuth
        expect(res.aspectDeg[i]).toBeCloseTo(90, 3);
        expect(res.pondingDepthM[i]).toBe(0);
        // Every cell along a row drains east, accumulating cellArea per step
        expect(res.flowAreaM2[i]).toBeCloseTo((x + 1) * xStepM * yStepM, 4);
      }
    }

    expect(res.maxPondingM).toBe(0);
    expect(res.maxFlowAreaM2).toBeCloseTo(width * xStepM * yStepM, 4);
    expect(res.maxSlopeDeg).toBeCloseTo(expectedSlopeDeg, 3);
    expect(res.seepScore).toBeNull();

    // West edge is highest (1), east edge is lowest (0)
    expect(res.relElev01[0]).toBeCloseTo(1, 5);
    expect(res.relElev01[width - 1]).toBeCloseTo(0, 5);
  });

  it('computes cardinal compass aspects accurately (N=0, S=180, W=270)', () => {
    const w = 5;
    const h = 5;
    const step = 1;

    // Descending North (row 0 lowest)
    const north = new Float32Array(w * h);
    // Descending South (row h-1 lowest)
    const south = new Float32Array(w * h);
    // Descending West (col 0 lowest)
    const west = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        north[y * w + x] = 100 + y * 0.5;
        south[y * w + x] = 100 + (h - 1 - y) * 0.5;
        west[y * w + x] = 100 + x * 0.5;
      }
    }

    const center = 2 * w + 2;
    expect(computeHydrology(north, w, h, step, step).aspectDeg[center]).toBeCloseTo(0, 3);
    expect(computeHydrology(south, w, h, step, step).aspectDeg[center]).toBeCloseTo(180, 3);
    expect(computeHydrology(west, w, h, step, step).aspectDeg[center]).toBeCloseTo(270, 3);
  });

  it('preserves Float64 epsilon drainage across a flat plateau at 1600 m (no Float32 ULP collapse)', () => {
    const w = 10;
    const h = 10;
    const dem = new Float32Array(w * h);
    // Uniform 1600 m plateau with one slightly lower outlet cell on the east rim.
    // Float32 ULP at 1600 m is ~1.22e-4 m >> 1e-6 m, so Float32 fill would fail here.
    dem.fill(1600);
    const outletIdx = 5 * w + (w - 1);
    dem[outletIdx] = 1599.5;

    const res = computeHydrology(dem, w, h, 2, 2);

    // Every cell is strictly flat except near the outlet; ponding must remain 0.
    expect(res.maxPondingM).toBe(0);
    expect(Number.isNaN(res.aspectDeg[0])).toBe(true);
    expect(res.slopeDeg[0]).toBe(0);

    // Flow must accumulate cleanly out through the grid with no deadlocks or NaNs.
    for (let i = 0; i < w * h; i++) {
      expect(Number.isFinite(res.flowAreaM2[i])).toBe(true);
      expect(res.flowAreaM2[i]!).toBeGreaterThanOrEqual(4);
    }
    expect(res.flowAreaM2[outletIdx]!).toBeGreaterThan(4);
  });

  it('computes exact rim-minus-floor pondingDepthM and drains a closed bowl through its lowest rim notch', () => {
    const w = 9;
    const h = 9;
    const cellArea = 4; // 2x2 m
    const dem = new Float32Array(w * h);
    const rimElev = 105;
    const notchElev = 102;
    const floorElev = 97;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const isBorder = x === 0 || x === w - 1 || y === 0 || y === h - 1;
        dem[y * w + x] = isBorder ? rimElev : 100;
      }
    }
    // Lowest rim notch at top center (4, 0)
    const notchIdx = 0 * w + 4;
    dem[notchIdx] = notchElev;
    // Deepest floor at center (4, 4)
    const centerIdx = 4 * w + 4;
    dem[centerIdx] = floorElev;

    const res = computeHydrology(dem, w, h, 2, 2);

    // Ponding must be EXACTLY notchElev - floorElev without +epsilon contamination.
    expect(res.pondingDepthM[centerIdx]).toBe(notchElev - floorElev);
    expect(res.maxPondingM).toBe(notchElev - floorElev);
    // Other interior cells at 100 m pond by 102 - 100 = 2 m exactly.
    expect(res.pondingDepthM[2 * w + 2]).toBe(notchElev - 100);
    // Rim cells have 0 ponding.
    expect(res.pondingDepthM[notchIdx]).toBe(0);
    expect(res.pondingDepthM[0]).toBe(0);

    // Entire 7x7 interior basin (49 cells) must drain through the lowest rim notch.
    expect(res.flowAreaM2[notchIdx]!).toBeGreaterThanOrEqual(49 * cellArea);
    // Higher rim cells on opposite side should only carry their own cell area.
    expect(res.flowAreaM2[(h - 1) * w + 4]).toBeCloseTo(cellArea, 4);
  });

  it('concentrates flowAreaM2 and twiPct along a V-shaped valley centerline', () => {
    const w = 11;
    const h = 11;
    const centerX = 5;
    const dem = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        // Slopes down toward south (+y) and inward toward x = centerX.
        dem[y * w + x] = 200 + Math.abs(x - centerX) * 2.0 + (h - 1 - y) * 0.5;
      }
    }

    const res = computeHydrology(dem, w, h, 2, 2);
    const valleyMid = 8 * w + centerX;
    const flankLeft = 8 * w + 2;
    const flankRight = 8 * w + 8;

    expect(res.flowAreaM2[valleyMid]!).toBeGreaterThan(res.flowAreaM2[flankLeft]! * 5);
    expect(res.flowAreaM2[valleyMid]!).toBeGreaterThan(res.flowAreaM2[flankRight]! * 5);
    expect(res.twiPct[valleyMid]!).toBeGreaterThan(res.twiPct[flankLeft]!);
    expect(res.twiPct[valleyMid]!).toBeGreaterThan(res.twiPct[flankRight]!);
    expect(res.twiPct[valleyMid]!).toBeGreaterThanOrEqual(0.8);
  });

  it('handles NaN borders and interior NaN holes cleanly without infinite loops or false draining', () => {
    const w = 9;
    const h = 9;
    const dem = new Float32Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const outerNan = x === 0 || x === w - 1 || y === 0 || y === h - 1;
        if (outerNan) {
          dem[y * w + x] = Number.NaN;
          continue;
        }
        const rim = x === 1 || x === w - 2 || y === 1 || y === h - 2;
        dem[y * w + x] = rim ? 110 : 100;
      }
    }
    // Interior notch on valid border (4, 1) and an isolated interior NaN hole (3, 3)
    dem[1 * w + 4] = 104;
    dem[4 * w + 4] = 98;
    const holeIdx = 3 * w + 3;
    dem[holeIdx] = Number.NaN;

    const res = computeHydrology(dem, w, h, 1, 1);

    // Invalid cells produce NaN outputs.
    expect(Number.isNaN(res.slopeDeg[0])).toBe(true);
    expect(Number.isNaN(res.flowAreaM2[0])).toBe(true);
    expect(Number.isNaN(res.pondingDepthM[holeIdx])).toBe(true);
    expect(Number.isNaN(res.twiPct[holeIdx])).toBe(true);

    // Interior hole does NOT drain the bowl — ponding still references the 104 m rim notch.
    expect(res.pondingDepthM[4 * w + 4]).toBe(6);
    expect(Number.isFinite(res.flowAreaM2[4 * w + 4])).toBe(true);

    // All-NaN grid terminates cleanly with zero summaries.
    const allNan = new Float32Array(16).fill(Number.NaN);
    const emptyRes = computeHydrology(allNan, 4, 4, 1, 1);
    expect(emptyRes.maxSlopeDeg).toBe(0);
    expect(emptyRes.maxPondingM).toBe(0);
    expect(emptyRes.maxFlowAreaM2).toBe(0);
  });

  it('produces identical deterministic results across repeated runs', () => {
    const w = 12;
    const h = 10;
    const dem = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        dem[y * w + x] = 500 + Math.sin(x * 0.7) * 2 + Math.cos(y * 0.5) * 1.5 - y * 0.2;
      }
    }

    const a = computeHydrology(dem, w, h, 1.5, 1.5, { restrictionDepthCm: 60 });
    const b = computeHydrology(dem, w, h, 1.5, 1.5, { restrictionDepthCm: 60 });

    expect(a.maxSlopeDeg).toBe(b.maxSlopeDeg);
    expect(a.maxPondingM).toBe(b.maxPondingM);
    expect(a.maxFlowAreaM2).toBe(b.maxFlowAreaM2);
    expect(Array.from(a.slopeDeg)).toEqual(Array.from(b.slopeDeg));
    expect(Array.from(a.aspectDeg)).toEqual(Array.from(b.aspectDeg));
    expect(Array.from(a.flowAreaM2)).toEqual(Array.from(b.flowAreaM2));
    expect(Array.from(a.twi)).toEqual(Array.from(b.twi));
    expect(Array.from(a.twiPct)).toEqual(Array.from(b.twiPct));
    expect(Array.from(a.pondingDepthM)).toEqual(Array.from(b.pondingDepthM));
    expect(Array.from(a.relElev01)).toEqual(Array.from(b.relElev01));
    expect(Array.from(a.seepScore!)).toEqual(Array.from(b.seepScore!));
  });

  it('gates seepScore strictly to finite restrictionDepthCm < 120 cm', () => {
    const dem = new Float32Array([
      10, 9, 8,
      10, 8, 7,
      9, 7, 6,
    ]);

    expect(computeHydrology(dem, 3, 3, 1, 1).seepScore).toBeNull();
    expect(computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: null }).seepScore).toBeNull();
    expect(computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: Number.NaN }).seepScore).toBeNull();
    expect(computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: 120 }).seepScore).toBeNull();
    expect(computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: 150 }).seepScore).toBeNull();

    const seep60 = computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: 60 }).seepScore!;
    const seep30 = computeHydrology(dem, 3, 3, 1, 1, { restrictionDepthCm: 30 }).seepScore!;
    expect(seep60).toHaveLength(9);
    for (let i = 0; i < 9; i++) {
      expect(seep60[i]!).toBeGreaterThanOrEqual(0);
      expect(seep60[i]!).toBeLessThanOrEqual(1);
      expect(seep30[i]!).toBeGreaterThanOrEqual(seep60[i]!);
    }
  });

  it('samples grids bilinearly at half-cell centers with clamping and NaN handling', () => {
    const grid = new Float32Array([
      10, 20,
      30, 40,
    ]);

    // Exact cell centers: (0.25, 0.25), (0.75, 0.25), (0.25, 0.75), (0.75, 0.75)
    expect(sampleGridBilinear(grid, 2, 2, 0.25, 0.25)).toBeCloseTo(10, 6);
    expect(sampleGridBilinear(grid, 2, 2, 0.75, 0.25)).toBeCloseTo(20, 6);
    expect(sampleGridBilinear(grid, 2, 2, 0.25, 0.75)).toBeCloseTo(30, 6);
    expect(sampleGridBilinear(grid, 2, 2, 0.75, 0.75)).toBeCloseTo(40, 6);

    // Grid center interpolates all 4 corners equally.
    expect(sampleGridBilinear(grid, 2, 2, 0.5, 0.5)).toBeCloseTo(25, 6);
    // Out-of-range coordinates clamp to edge centers.
    expect(sampleGridBilinear(grid, 2, 2, -1, -1)).toBeCloseTo(10, 6);
    expect(sampleGridBilinear(grid, 2, 2, 2, 2)).toBeCloseTo(40, 6);

    // One NaN corner renormalizes across the 3 finite corners.
    const partialNan = new Float32Array([10, 20, 30, Number.NaN]);
    expect(sampleGridBilinear(partialNan, 2, 2, 0.5, 0.5)).toBeCloseTo(20, 6);

    // All NaN or invalid inputs return NaN.
    expect(Number.isNaN(sampleGridBilinear(new Float32Array([Number.NaN]), 1, 1, 0.5, 0.5))).toBe(true);
    expect(Number.isNaN(sampleGridBilinear(grid, 0, 2, 0.5, 0.5))).toBe(true);
    expect(Number.isNaN(sampleGridBilinear(grid, 2, 2, Number.NaN, 0.5))).toBe(true);
  });

  it('supports computeHydrologyAsync sync path, Node fallback, and AbortSignal', async () => {
    const small = new Float32Array([10, 9, 8, 9, 8, 7, 8, 7, 6]);
    const syncRes = await computeHydrologyAsync(small, 3, 3, 1, 1);
    const directRes = computeHydrology(small, 3, 3, 1, 1);
    expect(Array.from(syncRes.flowAreaM2)).toEqual(Array.from(directRes.flowAreaM2));

    // > 4096 cells still succeeds in Node where Worker is undefined.
    const large = new Float32Array(65 * 65);
    for (let y = 0; y < 65; y++) {
      for (let x = 0; x < 65; x++) {
        large[y * 65 + x] = 100 + x * 0.1 + y * 0.1;
      }
    }
    const largeRes = await computeHydrologyAsync(large, 65, 65, 1, 1);
    expect(largeRes.maxFlowAreaM2).toBeGreaterThan(1000);

    // Pre-aborted signal rejects with AbortError.
    const controller = new AbortController();
    controller.abort();
    await expect(
      computeHydrologyAsync(small, 3, 3, 1, 1, { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
