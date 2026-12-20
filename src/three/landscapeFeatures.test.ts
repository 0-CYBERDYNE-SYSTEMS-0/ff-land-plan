import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { PlanState } from '@/types';
import type { LandscapeFeatureSet, StormSimResult } from '@/lib/geo/landTypes';
import { createTerrainElevationField } from './terrainField';
import { buildLandscapeFeaturesLayer, buildStormWaterOverlay } from './landscapeFeatures';

const plan: PlanState = {
  farmId: 1,
  widthM: 40,
  heightM: 40,
  cellM: 0.5,
  allowOutsideBeds: true,
  ground: {},
  planting: {},
  updatedAt: '2026-12-20',
};

const features: LandscapeFeatureSet = {
  version: 1,
  detectedAt: '2026-12-20T00:00:00Z',
  provenance: ['satellite-canopy'],
  treeClusters: [
    { id: 'c1', xM: -10, zM: -10, radiusM: 4, heightM: 8, canopyDensity: 0.8, kind: 'conifer', source: 'satellite-canopy' },
    { id: 'b1', xM: 10, zM: -8, radiusM: 3, heightM: 7, canopyDensity: 0.7, kind: 'broadleaf', source: 'satellite-canopy' },
  ],
  roads: [
    { id: 'r1', kind: 'track', points: [[-20, 12], [0, 12], [20, 10]], widthM: 3, source: 'osm-overpass' },
  ],
  waterways: [
    { id: 'w1', kind: 'stream', points: [[-18, -18], [0, -2], [18, 18]], widthM: 2, source: 'osm-overpass' },
  ],
  buildings: [],
  waypoints: [
    { id: 'wp1', label: 'North treeline', kind: 'forest-edge', xM: -10, zM: -10 },
    { id: 'wp2', label: 'Driveway', kind: 'road-access', xM: 0, zM: 12 },
  ],
  hasForestEdge: true,
};

describe('landscapeFeatures', () => {
  it('renders instanced conifer + broadleaf trees in <= 2 draw calls, draped ribbons, and waypoints on sloped terrain', () => {
    const heights = new Float32Array([100, 108, 104, 112]);
    const terrainField = createTerrainElevationField({ heights, width: 2, height: 2, widthM: 40, heightM: 40 });
    const scene = new THREE.Scene();

    const layer = buildLandscapeFeaturesLayer(
      {
        features,
        terrainField,
        plan,
        showTrees: true,
        showRoads: true,
        showWaypoints: true,
        clearedZones: [{ xM: -10, zM: -10, radiusM: 2.5 }],
        plantedTrees: [
          { id: 'p1', xM: 14, zM: 14, radiusM: 1.5, heightM: 5, canopyDensity: 1, kind: 'conifer', source: 'earthwork-planted' },
        ],
        advisorPins: [
          { id: 'a1', label: 'Best Pad', kind: 'advisor', xM: 4, zM: 4 },
        ],
      },
      scene,
    );

    expect(layer.coniferCount).toBeGreaterThan(0);
    expect(layer.broadleafCount).toBeGreaterThan(0);
    expect(layer.roadCount).toBe(1);
    expect(layer.waterwayCount).toBe(1);
    expect(layer.waypointCount).toBe(3);

    const treeMeshes: THREE.Object3D[] = [];
    layer.root.traverse((o) => {
      if (o.name === 'LandscapeConifers' || o.name === 'LandscapeBroadleafs') treeMeshes.push(o);
    });
    expect(treeMeshes.length).toBeLessThanOrEqual(2);
    expect(layer.root.getObjectByName('LandscapeRoads')).toBeDefined();
    expect(layer.root.getObjectByName('LandscapeWaterways')).toBeDefined();
    expect(layer.root.getObjectByName('LandscapeWaypointHeads')).toBeDefined();

    layer.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('builds animated storm water mesh strictly over cells where pondedWaterM > 0.02 m', () => {
    const heights = new Float32Array([10, 12, 10, 14]);
    const terrainField = createTerrainElevationField({ heights, width: 2, height: 2, widthM: 40, heightM: 40 });
    const storm: StormSimResult = {
      input: { preset: 'heavy-storm', label: '3" Heavy Storm', totalDepthMm: 76, durationHours: 3, antecedentWetness01: 0.4 },
      width: 2,
      height: 2,
      runoffMm: new Float32Array([10, 20, 30, 40]),
      infiltrationMm: new Float32Array([10, 10, 10, 10]),
      pondedWaterM: new Float32Array([0.0, 0.02, 0.15, 0.42]),
      saturation01: new Float32Array([0.4, 0.6, 0.9, 1.0]),
      routedFlowM3: new Float32Array([1, 2, 5, 12]),
      totalInputM3: 100,
      infiltratedM3: 40,
      pondedCaptureM3: 25,
      outletOutflowM3: 35,
      peakDischargeLps: 4.2,
      maxPondedDepthM: 0.42,
      maxRunoffMm: 40,
      massBalanceErrorPct: 0.05,
      soilSummary: 'Loam',
      uncertaintyNote: 'Screening estimate',
    };

    const scene = new THREE.Scene();
    const overlay = buildStormWaterOverlay({ storm, terrainField, plan }, scene);
    expect(overlay.cellCount).toBe(2); // only 0.15 and 0.42 > 0.02
    expect(overlay.maxDepthM).toBeCloseTo(0.42, 5);
    expect(overlay.mesh).not.toBeNull();
    overlay.update(3.5);
    const mat = overlay.mesh!.material as THREE.ShaderMaterial;
    expect(mat.uniforms.uTime!.value).toBeCloseTo(3.5, 6);

    overlay.dispose();
    expect(scene.children).toHaveLength(0);
  });
});
