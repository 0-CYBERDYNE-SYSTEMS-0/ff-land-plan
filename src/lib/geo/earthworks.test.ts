import { describe, expect, it } from 'vitest';
import { computeHydrology } from './hydrology';
import {
  applyEarthworks,
  computeEffectiveTerrainState,
  draftContourSwale,
  emptyEarthworks,
  filterEffectiveTrees,
  pushEarthworkStroke,
  redoEarthwork,
  undoEarthwork,
} from './earthworks';
import type { DetectedTreeCluster, EarthworkStroke } from './landTypes';
import type { StoredTerrain } from './terrainStore';

function makeSlopeHeights(width: number, height: number, widthM: number, _heightM: number, slopeX = 0.1): Float32Array {
  const heights = new Float32Array(width * height);
  const xStepM = widthM / width;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // High on west, low on east.
      heights[y * width + x] = 100 + (width - 1 - x) * xStepM * slopeX;
    }
  }
  return heights;
}

describe('earthworks', () => {
  it('supports immutable push, undo, and redo history', () => {
    const s0 = emptyEarthworks();
    expect(s0.strokes).toEqual([]);
    expect(s0.redoStack).toEqual([]);

    const strokeA: EarthworkStroke = {
      id: 'a', tool: 'pond', points: [[0, 0]], radiusM: 4, depthOrHeightM: 1, createdAt: '2026-12-20T00:00:00Z',
    };
    const strokeB: EarthworkStroke = {
      id: 'b', tool: 'berm', points: [[-5, 0], [5, 0]], radiusM: 2, depthOrHeightM: 0.6, createdAt: '2026-12-20T00:00:01Z',
    };

    const s1 = pushEarthworkStroke(s0, strokeA);
    const s2 = pushEarthworkStroke(s1, strokeB);
    expect(s0.strokes).toHaveLength(0);
    expect(s2.strokes.map((s) => s.id)).toEqual(['a', 'b']);

    const u1 = undoEarthwork(s2);
    expect(u1.strokes.map((s) => s.id)).toEqual(['a']);
    expect(u1.redoStack.map((s) => s.id)).toEqual(['b']);

    const r1 = redoEarthwork(u1);
    expect(r1.strokes.map((s) => s.id)).toEqual(['a', 'b']);
    expect(r1.redoStack).toHaveLength(0);

    // Pushing a new stroke clears redoStack.
    const u2 = undoEarthwork(r1);
    const strokeC: EarthworkStroke = { ...strokeA, id: 'c' };
    const s3 = pushEarthworkStroke(u2, strokeC);
    expect(s3.redoStack).toHaveLength(0);
    expect(s3.strokes.map((s) => s.id)).toEqual(['a', 'c']);
    expect(undoEarthwork(s0)).toBe(s0);
    expect(redoEarthwork(s0)).toBe(s0);
  });

  it('applies swale, pond, berm, pad, and smooth strokes with accurate cut/fill volumes', () => {
    const w = 20;
    const h = 20;
    const widthM = 40;
    const heightM = 40;
    const base = makeSlopeHeights(w, h, widthM, heightM, 0.12);

    const pond = applyEarthworks(base, w, h, widthM, heightM, [
      { id: 'p1', tool: 'pond', points: [[0, 0]], radiusM: 6, depthOrHeightM: 1.5, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(pond.cutVolumeM3).toBeGreaterThan(0);
    expect(pond.fillVolumeM3).toBe(0);
    expect(pond.netVolumeM3).toBeCloseTo(-pond.cutVolumeM3, 5);
    expect(pond.maxCutM).toBeGreaterThan(1.2);
    expect(pond.affectedAreaM2).toBeGreaterThan(50);

    const berm = applyEarthworks(base, w, h, widthM, heightM, [
      { id: 'b1', tool: 'berm', points: [[0, -10], [0, 10]], radiusM: 4, depthOrHeightM: 0.8, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(berm.fillVolumeM3).toBeGreaterThan(0);
    expect(berm.cutVolumeM3).toBe(0);
    expect(berm.maxFillM).toBeGreaterThan(0.6);

    const swale = applyEarthworks(base, w, h, widthM, heightM, [
      { id: 'sw1', tool: 'swale', points: [[0, -10], [0, 10]], radiusM: 3, depthOrHeightM: 0.5, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(swale.cutVolumeM3).toBeGreaterThan(0);
    expect(swale.maxCutM).toBeGreaterThan(0.3);

    // Pad creates a flat level plateau with both cut (upslope) and fill (downslope).
    const padTarget = 102.4;
    const pad = applyEarthworks(base, w, h, widthM, heightM, [
      { id: 'pad1', tool: 'pad', points: [[0, 0]], radiusM: 8, depthOrHeightM: 0, targetElevationM: padTarget, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(pad.cutVolumeM3).toBeGreaterThan(0);
    expect(pad.fillVolumeM3).toBeGreaterThan(0);
    // Center cell (10, 10) sits inside flatR = 8 * 0.72 = 5.76 m.
    expect(pad.effectiveHeights[10 * w + 10]).toBeCloseTo(padTarget, 4);

    // Smooth lowers a sharp spike cleanly.
    const spiky = new Float32Array(base);
    spiky[10 * w + 10] = base[10 * w + 10]! + 5;
    const smoothed = applyEarthworks(spiky, w, h, widthM, heightM, [
      { id: 'sm1', tool: 'smooth', points: [[0, 0]], radiusM: 6, depthOrHeightM: 1, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(smoothed.effectiveHeights[10 * w + 10]!).toBeLessThan(spiky[10 * w + 10]! - 2);
  });

  it('handles plant-trees and clear-trees deterministically via filterEffectiveTrees', () => {
    const base = new Float32Array(16).fill(100);
    const baseTrees: DetectedTreeCluster[] = [
      { id: 'd1', xM: -8, zM: 0, radiusM: 3, heightM: 10, canopyDensity: 0.8, kind: 'conifer', source: 'satellite-canopy' },
      { id: 'd2', xM: 8, zM: 0, radiusM: 3, heightM: 10, canopyDensity: 0.8, kind: 'broadleaf', source: 'osm-overpass' },
    ];
    const strokes: EarthworkStroke[] = [
      { id: 'pl1', tool: 'plant-trees', points: [[-10, -10], [10, -10]], radiusM: 4, depthOrHeightM: 0, createdAt: '2026-12-20T00:00:00Z' },
      { id: 'cl1', tool: 'clear-trees', points: [[-8, 0]], radiusM: 3, depthOrHeightM: 0, createdAt: '2026-12-20T00:00:01Z' },
    ];

    const a = applyEarthworks(base, 4, 4, 40, 40, strokes);
    const b = applyEarthworks(base, 4, 4, 40, 40, strokes);
    expect(a.plantedTrees).toEqual(b.plantedTrees);
    expect(a.plantedTrees.length).toBeGreaterThanOrEqual(4);
    expect(a.plantedTrees.every((t) => t.source === 'earthwork-planted')).toBe(true);

    const effective = filterEffectiveTrees(baseTrees, a);
    // d1 was cleared, d2 remains, planted trees appended.
    expect(effective.some((t) => t.id === 'd1')).toBe(false);
    expect(effective.some((t) => t.id === 'd2')).toBe(true);
    expect(effective.length).toBe(1 + a.plantedTrees.length);
  });

  it('drafts level contour swales perpendicular to slope gradient', () => {
    const w = 24;
    const h = 24;
    const widthM = 48;
    const heightM = 48;
    // Pure E-W slope: contours must run straight N-S (constant xM, varying zM).
    const base = makeSlopeHeights(w, h, widthM, heightM, 0.15);
    const swale = draftContourSwale(base, w, h, widthM, heightM, 0, 0, 20, 0.45, 2.0);
    expect(swale.tool).toBe('swale');
    expect(swale.points.length).toBeGreaterThanOrEqual(5);
    for (const [xM] of swale.points) {
      expect(Math.abs(xM)).toBeLessThan(0.5);
    }
    const zVals = swale.points.map(([, zM]) => zM);
    expect(Math.max(...zVals) - Math.min(...zVals)).toBeGreaterThan(10);
  });

  it('computes effective terrain state with hydrology deltas relative to baseline', () => {
    const w = 16;
    const h = 16;
    const widthM = 32;
    const heightM = 32;
    const heights = makeSlopeHeights(w, h, widthM, heightM, 0.1);
    const terrain: StoredTerrain = {
      version: 1,
      farmId: 1,
      source: 'usgs-3dep',
      fetchedAt: '2026-12-20T00:00:00Z',
      georef: {
        epsg: 32610, utmZone: 10, hemisphere: 'N',
        originLat: 45.5, originLng: -122.6, originEasting: 500000, originNorthing: 5000000,
        widthM, heightM, xStepM: widthM / w, yStepM: heightM / h,
      },
      width: w, height: h, heights, minElevationM: 97, maxElevationM: 100,
      nodataCount: 0, resolutionWarning: null,
      hydrology: computeHydrology(heights, w, h, widthM / w, heightM / h),
    };

    const state = computeEffectiveTerrainState(terrain, [
      { id: 'p', tool: 'pond', points: [[0, 0]], radiusM: 6, depthOrHeightM: 2.0, createdAt: '2026-12-20T00:00:00Z' },
    ]);
    expect(state.cutVolumeM3).toBeGreaterThan(0);
    expect(state.deltaMaxPondingM).toBeGreaterThan(0.5);
    expect(state.hydrology.maxPondingM).toBeGreaterThan(terrain.hydrology.maxPondingM);
  });
});
