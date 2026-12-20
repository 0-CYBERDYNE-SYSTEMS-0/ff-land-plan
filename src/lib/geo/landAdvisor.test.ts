import { describe, expect, it } from 'vitest';
import { computeHydrology } from './hydrology';
import { buildLandAdvisorSuggestions, formatLandBriefForLlm } from './landAdvisor';
import { getStormPreset, runStormSimulation } from './stormSim';
import type { LandscapeFeatureSet } from './landTypes';
import type { StoredTerrain } from './terrainStore';

function makeHillTerrain(): StoredTerrain {
  const width = 20;
  const height = 20;
  const widthM = 80;
  const heightM = 80;
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const heights = new Float32Array(width * height);
  let minElevationM = Infinity;
  let maxElevationM = -Infinity;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Gentle dry bench in NW, converging valley down center toward SE with a low depression.
      const nx = (x + 0.5) / width - 0.5;
      const ny = (y + 0.5) / height - 0.5;
      const tilt = 120 - nx * 8 - ny * 4;
      const draw = Math.abs(nx - 0.1) * 3.0;
      const d2 = (nx - 0.15) ** 2 + (ny - 0.15) ** 2;
      const pondDip = Math.pow(Math.max(0, 1 - d2 / (0.18 ** 2)), 2) * 2.2;
      const z = tilt + draw - pondDip;
      heights[y * width + x] = z;
      minElevationM = Math.min(minElevationM, z);
      maxElevationM = Math.max(maxElevationM, z);
    }
  }

  return {
    version: 1,
    farmId: 4,
    source: 'usgs-3dep',
    fetchedAt: '2026-12-20T00:00:00Z',
    georef: {
      epsg: 32610, utmZone: 10, hemisphere: 'N',
      originLat: 45.5, originLng: -122.6, originEasting: 500000, originNorthing: 5000000,
      widthM, heightM, xStepM, yStepM,
    },
    width, height, heights, minElevationM, maxElevationM, nodataCount: 0, resolutionWarning: null,
    hydrology: computeHydrology(heights, width, height, xStepM, yStepM),
  };
}

describe('landAdvisor', () => {
  it('returns 4 deterministic actionable suggestions with ready-to-apply strokes', () => {
    const terrain = makeHillTerrain();
    const features: LandscapeFeatureSet = {
      version: 1,
      detectedAt: '2026-12-20T00:00:00Z',
      provenance: ['satellite-canopy'],
      // Dense forest covering W and N borders -> exposed border must be E or S.
      treeClusters: [
        { id: 'w1', xM: -34, zM: -15, radiusM: 6, heightM: 12, canopyDensity: 0.9, kind: 'conifer', source: 'satellite-canopy' },
        { id: 'w2', xM: -34, zM: 10, radiusM: 6, heightM: 12, canopyDensity: 0.9, kind: 'conifer', source: 'satellite-canopy' },
        { id: 'n1', xM: -10, zM: -34, radiusM: 6, heightM: 12, canopyDensity: 0.9, kind: 'conifer', source: 'satellite-canopy' },
        { id: 'n2', xM: 12, zM: -34, radiusM: 6, heightM: 12, canopyDensity: 0.9, kind: 'conifer', source: 'satellite-canopy' },
      ],
      roads: [
        { id: 'r1', kind: 'track', widthM: 4, points: [[-35, -20], [-20, -25]], source: 'osm-overpass' },
      ],
      waterways: [],
      buildings: [],
      waypoints: [],
      hasForestEdge: true,
    };

    const a = buildLandAdvisorSuggestions({
      terrain,
      hydrology: terrain.hydrology,
      features,
      widthM: terrain.georef.widthM,
      heightM: terrain.georef.heightM,
    });
    const b = buildLandAdvisorSuggestions({
      terrain,
      hydrology: terrain.hydrology,
      features,
      widthM: terrain.georef.widthM,
      heightM: terrain.georef.heightM,
    });

    expect(a).toHaveLength(4);
    expect(a.map((s) => s.kind)).toEqual([
      'building-pad',
      'contour-swale',
      'catchment-pond',
      'windbreak',
    ]);
    expect(a.map((s) => s.proposedStroke.tool)).toEqual([
      'pad',
      'swale',
      'pond',
      'plant-trees',
    ]);
    expect(a.map((s) => [s.xM, s.zM])).toEqual(b.map((s) => [s.xM, s.zM]));

    // Pad should favor the higher NW bench near the road, away from the SE pond depression.
    const pad = a[0]!;
    const pond = a[2]!;
    expect(pad.zM).toBeLessThan(pond.zM);
    expect(pad.summary).toMatch(/road/i);

    // Windbreak should pick the exposed E border (W and N are forested).
    const windbreak = a[3]!;
    expect(windbreak.title).toContain('E-Edge');
  });

  it('formats a crisp structured LLM brief with terrain, soil, features, and storm metrics', () => {
    const terrain = makeHillTerrain();
    const storm = runStormSimulation({
      heights: terrain.heights,
      width: terrain.width,
      height: terrain.height,
      xStepM: terrain.georef.xStepM,
      yStepM: terrain.georef.yStepM,
      input: getStormPreset('heavy-storm'),
    });
    const brief = formatLandBriefForLlm({
      farmName: 'Cedar Ridge',
      terrain,
      hydrology: terrain.hydrology,
      storm,
      soil: {
        source: 'usda-sda', name: 'Jory silty clay loam', texture: null,
        ph: 5.8, organicMatterPct: 4.1, cecCmolKg: 16, awcMmPerCm: 1.6, soilType: 'loam',
        ksatUmPerS: 4.0, drainageClass: 'Well drained', bedrockDepthMinCm: 110,
      },
      features: {
        version: 1, detectedAt: '2026-12-20T00:00:00Z', provenance: ['satellite-canopy'],
        treeClusters: [], roads: [], waterways: [], buildings: [], waypoints: [], hasForestEdge: false,
      },
    });
    expect(brief).toContain('Cedar Ridge');
    expect(brief).toContain('Jory silty clay loam');
    expect(brief).toContain('Ksat=14.4 mm/hr');
    expect(brief).toContain('3" Heavy Storm');
    expect(brief).toContain('±50%');
  });
});
