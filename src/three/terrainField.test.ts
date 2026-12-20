import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FLAT_TERRAIN_FIELD, createTerrainElevationField } from './terrainField';
import { cameraLimits, pickDownhillAzimuth } from './cameraFrame';

describe('terrainField', () => {
  it('returns zero offsets, flat normal, and exact flat plane intersection for FLAT_TERRAIN_FIELD', () => {
    expect(FLAT_TERRAIN_FIELD.isSloped).toBe(false);
    expect(FLAT_TERRAIN_FIELD.offsetAt(12.5, -8.3)).toBe(0);
    expect(FLAT_TERRAIN_FIELD.borderOffsetAt(100, -100)).toBe(0);
    expect(FLAT_TERRAIN_FIELD.normalAt(3, 4)).toEqual([0, 1, 0]);

    const ray = new THREE.Ray(new THREE.Vector3(2, 10, -3), new THREE.Vector3(0, -1, 0));
    const hit = FLAT_TERRAIN_FIELD.raycastTerrain(ray, 0.11);
    expect(hit).not.toBeNull();
    expect(hit!.wx).toBeCloseTo(2, 6);
    expect(hit!.wz).toBeCloseTo(-3, 6);
    expect(hit!.wy).toBeCloseTo(0.11, 6);

    const parallel = new THREE.Ray(new THREE.Vector3(0, 5, 0), new THREE.Vector3(1, 0, 0));
    expect(FLAT_TERRAIN_FIELD.raycastTerrain(parallel, 0.11)).toBeNull();

    const away = new THREE.Ray(new THREE.Vector3(0, 5, 0), new THREE.Vector3(0, 1, 0));
    expect(FLAT_TERRAIN_FIELD.raycastTerrain(away, 0.11)).toBeNull();
  });

  it('bilinearly samples row 0 = north (-heightM/2), col 0 = west (-widthM/2) with exaggeration', () => {
    // 2x2 grid: NW=100, NE=110, SW=120, SE=130
    const heights = new Float32Array([100, 110, 120, 130]);
    const field = createTerrainElevationField({
      heights,
      width: 2,
      height: 2,
      widthM: 40,
      heightM: 40,
      exaggeration: 2,
      key: 'test-2x2',
    });

    expect(field.isSloped).toBe(true);
    expect(field.key).toBe('test-2x2');
    expect(field.minRelM).toBeCloseTo(0, 6);
    expect(field.maxRelM).toBeCloseTo(60, 6);
    expect(field.exaggeration).toBe(2);

    // Cell centers: NW (-10, -10) -> 0; NE (+10, -10) -> 20; SW (-10, +10) -> 40; SE (+10, +10) -> 60
    expect(field.offsetAt(-10, -10)).toBeCloseTo(0, 5);
    expect(field.offsetAt(10, -10)).toBeCloseTo(20, 5);
    expect(field.offsetAt(-10, 10)).toBeCloseTo(40, 5);
    expect(field.offsetAt(10, 10)).toBeCloseTo(60, 5);
    // Plot center (0, 0) -> average (115 - 100) * 2 = 30
    expect(field.offsetAt(0, 0)).toBeCloseTo(30, 5);

    // Upward normal tilts toward NW (negative X, negative Z) since terrain rises toward SE
    const [nx, ny, nz] = field.normalAt(0, 0);
    expect(ny).toBeGreaterThan(0);
    expect(nx).toBeLessThan(0);
    expect(nz).toBeLessThan(0);
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
  });

  it('decays borderOffsetAt smoothly outside plot bounds with zero cliff discontinuity', () => {
    const heights = new Float32Array([10, 18, 12, 20]);
    const field = createTerrainElevationField({
      heights,
      width: 2,
      height: 2,
      widthM: 40,
      heightM: 40,
    });

    const atEastEdge = field.offsetAt(20, 0);
    expect(field.borderOffsetAt(20, 0)).toBeCloseTo(atEastEdge, 6);
    expect(field.borderOffsetAt(20.1, 0)).toBeCloseTo(atEastEdge, 1);

    const decayScale = Math.max(24, 40 * 0.45);
    expect(field.borderOffsetAt(20 + decayScale, 0)).toBeCloseTo(atEastEdge * Math.exp(-1), 5);
    expect(field.borderOffsetAt(200, 0)).toBeLessThan(0.01);
  });

  it('raycasts sloped terrain with < 1 cm precision', () => {
    const width = 9;
    const height = 9;
    const heights = new Float32Array(width * height);
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        // Gentle mound centered on the plot, peaking ~6 m above base
        const nx = (c / (width - 1)) * 2 - 1;
        const nz = (r / (height - 1)) * 2 - 1;
        heights[r * width + c] = 50 + 6 * Math.exp(-(nx * nx + nz * nz) * 2.2);
      }
    }
    const field = createTerrainElevationField({
      heights,
      width,
      height,
      widthM: 40,
      heightM: 40,
    });

    const baseGradeY = 0.11;
    // Oblique ray crossing the mound
    const dir = new THREE.Vector3(-0.6, -0.5, -0.4).normalize();
    const ray = new THREE.Ray(new THREE.Vector3(18, 16, 12), dir);
    const hit = field.raycastTerrain(ray, baseGradeY);
    expect(hit).not.toBeNull();
    const expectedY = baseGradeY + field.offsetAt(hit!.wx, hit!.wz);
    expect(Math.abs(hit!.wy - expectedY)).toBeLessThan(0.01);

    // Check hit actually lies on the ray within 1 cm
    const t = (hit!.wx - ray.origin.x) / ray.direction.x;
    expect(t).toBeGreaterThan(0);
    expect(Math.abs(ray.origin.y + ray.direction.y * t - hit!.wy)).toBeLessThan(0.01);
    expect(Math.abs(ray.origin.z + ray.direction.z * t - hit!.wz)).toBeLessThan(0.01);

    // Ray missing the plot AABB returns null
    const miss = new THREE.Ray(new THREE.Vector3(50, 10, 50), new THREE.Vector3(0, -1, 0));
    expect(field.raycastTerrain(miss, baseGradeY)).toBeNull();
  });

  it('falls back to FLAT_TERRAIN_FIELD on empty/invalid height buffers', () => {
    const nanField = createTerrainElevationField({
      heights: new Float32Array([Number.NaN, Number.NaN, Number.NaN, Number.NaN]),
      width: 2,
      height: 2,
      widthM: 10,
      heightM: 10,
    });
    expect(nanField.isSloped).toBe(false);
    expect(nanField.offsetAt(0, 0)).toBe(0);
  });

  it('pickDownhillAzimuth falls back for flat terrain and points toward the lowest corner on sloped parcels', () => {
    expect(pickDownhillAzimuth(FLAT_TERRAIN_FIELD, 100, 100)).toBeCloseTo(Math.PI / 4.2, 6);

    // Nearly flat (< 0.25 m relief across corners) falls back
    const nearlyFlat = createTerrainElevationField({
      heights: new Float32Array([10, 10.1, 10.05, 10.15]),
      width: 2,
      height: 2,
      widthM: 80,
      heightM: 80,
    });
    expect(pickDownhillAzimuth(nearlyFlat, 80, 80)).toBeCloseTo(Math.PI / 4.2, 6);

    // Lowest corner at NW (-x, -z)
    const nwLow = createTerrainElevationField({
      heights: new Float32Array([50, 90, 80, 120]),
      width: 2,
      height: 2,
      widthM: 120,
      heightM: 80,
    });
    expect(pickDownhillAzimuth(nwLow, 120, 80)).toBeCloseTo(Math.atan2(-120 * 0.42, -80 * 0.42), 5);
  });

  it('cameraLimits keeps small <=60m outdoor defaults unchanged and scales far/near/maxDistance for large parcels', () => {
    const small = cameraLimits('outdoor', 40, 40);
    expect(small.near).toBe(0.1);
    expect(small.far).toBe(500);
    expect(small.minDistance).toBe(2);
    expect(small.maxDistance).toBe(160);
    expect(small.maxPolarAngle).toBeCloseTo(THREE.MathUtils.degToRad(82), 6);

    const large = cameraLimits('outdoor', 320, 320, 420);
    expect(large.near).toBe(0.5);
    expect(large.far).toBeGreaterThan(1500);
    expect(large.minDistance).toBe(2);
    expect(large.maxDistance).toBeGreaterThanOrEqual(320 * 2.2);
    expect(large.maxPolarAngle).toBeCloseTo(THREE.MathUtils.degToRad(82), 6);
  });
});
