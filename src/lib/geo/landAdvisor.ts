// Deterministic zero-key smart site advisor for FarmFriend Land Studio.
// Produces ready-to-apply non-destructive EarthworkStroke proposals plus a
// concise text brief for optional BYOK / Ollama Q&A.
// Zero Math.random(), zero three imports, 100% Node/Vitest-safe.

import type { SoilProfile } from '@/lib/soil';
import { draftContourSwale, type AppliedEarthworks } from './earthworks';
import type { HydrologyResult } from './hydrology';
import type {
  DetectedPolylineFeature,
  LandAdvisorSuggestion,
  LandscapeFeatureSet,
  StormSimResult,
} from './landTypes';
import type { StoredTerrain } from './terrainStore';

export interface LandAdvisorParams {
  terrain: StoredTerrain;
  effectiveHeights?: Float32Array;
  hydrology: HydrologyResult;
  soil?: SoilProfile | null;
  features?: LandscapeFeatureSet | null;
  widthM: number;
  heightM: number;
}

export interface LandBriefParams {
  farmName?: string;
  terrain: StoredTerrain;
  hydrology: HydrologyResult;
  soil?: SoilProfile | null;
  features?: LandscapeFeatureSet | null;
  storm?: StormSimResult | null;
  earthworks?: Pick<AppliedEarthworks, 'cutVolumeM3' | 'fillVolumeM3' | 'netVolumeM3' | 'affectedAreaM2' | 'plantedTrees'> | null;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function cellCenterXM(col: number, widthM: number, xStepM: number): number {
  return -widthM * 0.5 + (col + 0.5) * xStepM;
}

function cellCenterZM(row: number, heightM: number, yStepM: number): number {
  return -heightM * 0.5 + (row + 0.5) * yStepM;
}

function minDistanceToPolylines(
  xM: number,
  zM: number,
  polylines: ReadonlyArray<DetectedPolylineFeature>,
): number {
  let best = Number.POSITIVE_INFINITY;
  for (const line of polylines) {
    const pts = line.points;
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i]!;
      const d = Math.hypot(xM - ax, zM - az);
      if (d < best) best = d;
      if (i < pts.length - 1) {
        const [bx, bz] = pts[i + 1]!;
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz;
        if (lenSq > 1e-8) {
          const t = clamp(((xM - ax) * dx + (zM - az) * dz) / lenSq, 0, 1);
          const ds = Math.hypot(xM - (ax + t * dx), zM - (az + t * dz));
          if (ds < best) best = ds;
        }
      }
    }
  }
  return best;
}

function buildPadSuggestion(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  hydrology: HydrologyResult,
  features?: LandscapeFeatureSet | null,
): LandAdvisorSuggestion | null {
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const marginX = widthM * 0.12;
  const marginZ = heightM * 0.12;
  const roads = features?.roads ?? [];
  const hasRoads = roads.length > 0;
  const diagM = Math.hypot(widthM, heightM);

  let bestIdx = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestXM = 0;
  let bestZM = 0;

  for (let y = 0; y < height; y++) {
    const zM = cellCenterZM(y, heightM, yStepM);
    const inZ = Math.abs(zM) <= heightM * 0.5 - marginZ;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const elev = heights[i]!;
      const slope = hydrology.slopeDeg[i]!;
      const pond = hydrology.pondingDepthM[i]!;
      const twiPct = hydrology.twiPct[i]!;
      const relElev = hydrology.relElev01[i]!;
      if (!Number.isFinite(elev) || !Number.isFinite(slope) || !Number.isFinite(twiPct) || !Number.isFinite(relElev)) continue;

      const xM = cellCenterXM(x, widthM, xStepM);
      const inX = Math.abs(xM) <= widthM * 0.5 - marginX;
      const edgePenalty = inX && inZ ? 0 : 0.6;
      const slopeScore = clamp(1 - slope / 20, 0, 1);
      const dryScore = 1 - clamp(twiPct, 0, 1);
      const pondPenalty = Number.isFinite(pond) && pond > 0.01 ? clamp(pond * 2.5, 0, 1) : 0;
      const elevScore = 0.5 + 0.5 * clamp(relElev, 0, 1);
      const roadBonus = hasRoads
        ? 0.25 * clamp(1 - minDistanceToPolylines(xM, zM, roads) / Math.max(10, diagM * 0.35), 0, 1)
        : 0;

      const score = slopeScore * 0.45 + dryScore * 0.25 + elevScore * 0.2 - pondPenalty * 0.6 - edgePenalty + roadBonus;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestXM = xM;
        bestZM = zM;
      }
    }
  }

  if (bestIdx < 0) return null;
  const radiusM = clamp(Math.min(widthM, heightM) * 0.08, 4, 12);
  const elev = heights[bestIdx]!;
  const slope = hydrology.slopeDeg[bestIdx]!;
  const pondCm = Math.round((Number.isFinite(hydrology.pondingDepthM[bestIdx]!) ? hydrology.pondingDepthM[bestIdx]! : 0) * 100);
  const roadNote = hasRoads ? ' Near detected road access.' : '';

  return {
    id: 'advisor-building-pad',
    kind: 'building-pad',
    title: 'Best Building / Greenhouse Pad',
    summary: `High, dry, gentle bench ideal for a barn, greenhouse, or wash station.${roadNote}`,
    xM: bestXM,
    zM: bestZM,
    metrics: `${slope.toFixed(1)}° slope · ${pondCm} cm ponding · elev ${elev.toFixed(1)} m`,
    proposedStroke: {
      id: 'advisor-pad',
      tool: 'pad',
      points: [[bestXM, bestZM]],
      radiusM,
      depthOrHeightM: 0,
      targetElevationM: Math.round(elev * 100) / 100,
      createdAt: new Date().toISOString(),
      label: 'Advisor Building Pad',
    },
  };
}

function buildSwaleSuggestion(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  hydrology: HydrologyResult,
): LandAdvisorSuggestion | null {
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const marginX = widthM * 0.1;
  const marginZ = heightM * 0.1;

  let bestIdx = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestXM = 0;
  let bestZM = 0;
  const maxFlow = Math.max(1, hydrology.maxFlowAreaM2);

  for (let y = 0; y < height; y++) {
    const zM = cellCenterZM(y, heightM, yStepM);
    if (Math.abs(zM) > heightM * 0.5 - marginZ) continue;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const flow = hydrology.flowAreaM2[i]!;
      const relElev = hydrology.relElev01[i]!;
      const slope = hydrology.slopeDeg[i]!;
      if (!Number.isFinite(flow) || !Number.isFinite(relElev) || !Number.isFinite(slope)) continue;

      const xM = cellCenterXM(x, widthM, xStepM);
      if (Math.abs(xM) > widthM * 0.5 - marginX) continue;
      // Prefer mid-slope channel intersections over flat bottoms or ridges.
      const midBandBonus = relElev >= 0.25 && relElev <= 0.85 ? 1 : 0.25;
      const slopeBonus = slope >= 1 ? 1 : 0.4;
      const score = (flow / maxFlow) * midBandBonus * slopeBonus;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestXM = xM;
        bestZM = zM;
      }
    }
  }

  if (bestIdx < 0) return null;
  const swaleLen = clamp(Math.min(widthM, heightM) * 0.45, 10, 40);
  const swaleRadius = clamp(Math.min(widthM, heightM) * 0.035, 1.5, 3.0);
  const stroke = draftContourSwale(heights, width, height, widthM, heightM, bestXM, bestZM, swaleLen, 0.45, swaleRadius);
  stroke.id = 'advisor-swale';
  stroke.label = 'Advisor Contour Swale';

  const flowM2 = hydrology.flowAreaM2[bestIdx]!;
  const slope = hydrology.slopeDeg[bestIdx]!;
  return {
    id: 'advisor-contour-swale',
    kind: 'contour-swale',
    title: 'Best Contour Swale',
    summary: 'Level infiltration trench positioned to intercept peak mid-slope sheet flow and spread water across the contour.',
    xM: bestXM,
    zM: bestZM,
    metrics: `${Math.round(flowM2)} m² upslope · ${slope.toFixed(1)}° slope · ${Math.round(swaleLen)} m run`,
    proposedStroke: stroke,
  };
}

function buildPondSuggestion(
  heights: Float32Array,
  width: number,
  height: number,
  widthM: number,
  heightM: number,
  hydrology: HydrologyResult,
): LandAdvisorSuggestion | null {
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  const marginX = widthM * 0.1;
  const marginZ = heightM * 0.1;
  const maxFlow = Math.max(1, hydrology.maxFlowAreaM2);

  let bestIdx = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestXM = 0;
  let bestZM = 0;

  for (let y = 0; y < height; y++) {
    const zM = cellCenterZM(y, heightM, yStepM);
    if (Math.abs(zM) > heightM * 0.5 - marginZ) continue;
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const elev = heights[i]!;
      const pond = hydrology.pondingDepthM[i]!;
      const twiPct = hydrology.twiPct[i]!;
      const flow = hydrology.flowAreaM2[i]!;
      const relElev = hydrology.relElev01[i]!;
      if (!Number.isFinite(elev) || !Number.isFinite(twiPct) || !Number.isFinite(flow) || !Number.isFinite(relElev)) continue;

      const xM = cellCenterXM(x, widthM, xStepM);
      if (Math.abs(xM) > widthM * 0.5 - marginX) continue;
      const pondBonus = Number.isFinite(pond) && pond > 0.02 ? 1.0 + clamp(pond, 0, 1.5) : 0;
      const drawScore = twiPct * 0.45 + (flow / maxFlow) * 0.35 + (1 - relElev) * 0.2;
      const score = pondBonus + drawScore;
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
        bestXM = xM;
        bestZM = zM;
      }
    }
  }

  if (bestIdx < 0) return null;
  const radiusM = clamp(Math.min(widthM, heightM) * 0.09, 3.5, 10);
  const depthM = 1.2;
  const naturalPondCm = Math.round((Number.isFinite(hydrology.pondingDepthM[bestIdx]!) ? hydrology.pondingDepthM[bestIdx]! : 0) * 100);
  const flowM2 = hydrology.flowAreaM2[bestIdx]!;

  return {
    id: 'advisor-catchment-pond',
    kind: 'catchment-pond',
    title: 'Best Catchment Pond',
    summary: naturalPondCm > 2
      ? 'Natural depression already collecting runoff; deepening it turns soggy ground into reliable gravity storage.'
      : 'Lowest convergent draw on the parcel for capturing storm runoff and excess spring melt.',
    xM: bestXM,
    zM: bestZM,
    metrics: `${naturalPondCm} cm natural ponding · ${Math.round(flowM2)} m² drainage · ${depthM.toFixed(1)} m cut`,
    proposedStroke: {
      id: 'advisor-pond',
      tool: 'pond',
      points: [[bestXM, bestZM]],
      radiusM,
      depthOrHeightM: depthM,
      createdAt: new Date().toISOString(),
      label: 'Advisor Catchment Pond',
    },
  };
}

function buildWindbreakSuggestion(
  widthM: number,
  heightM: number,
  features?: LandscapeFeatureSet | null,
): LandAdvisorSuggestion {
  const halfW = widthM * 0.5;
  const halfH = heightM * 0.5;
  const bandX = widthM * 0.22;
  const bandZ = heightM * 0.22;
  const trees = features?.treeClusters ?? [];

  type Border = 'W' | 'N' | 'E' | 'S';
  // Deterministic priority order favors W then N (prevailing mid-latitude winds).
  const borders: Border[] = ['W', 'N', 'E', 'S'];
  const coverage: Record<Border, number> = { W: 0, N: 0, E: 0, S: 0 };

  for (const tree of trees) {
    const areaWeight = Math.max(1, tree.radiusM * tree.radiusM * Math.max(0.2, tree.canopyDensity));
    if (tree.xM <= -halfW + bandX) coverage.W += areaWeight;
    if (tree.xM >= halfW - bandX) coverage.E += areaWeight;
    if (tree.zM <= -halfH + bandZ) coverage.N += areaWeight;
    if (tree.zM >= halfH - bandZ) coverage.S += areaWeight;
  }

  let exposed: Border = 'W';
  let minCover = Number.POSITIVE_INFINITY;
  for (const b of borders) {
    if (coverage[b] < minCover) {
      minCover = coverage[b];
      exposed = b;
    }
  }

  const sheltered = borders.filter((b) => coverage[b] > 25);
  const insetX = clamp(widthM * 0.08, 3, 12);
  const insetZ = clamp(heightM * 0.08, 3, 12);
  const spanX = halfW * 0.65;
  const spanZ = halfH * 0.65;

  let points: Array<[number, number]>;
  let labelX = 0;
  let labelZ = 0;
  if (exposed === 'W') {
    labelX = -halfW + insetX;
    points = [[labelX, -spanZ], [labelX, 0], [labelX, spanZ]];
  } else if (exposed === 'E') {
    labelX = halfW - insetX;
    points = [[labelX, -spanZ], [labelX, 0], [labelX, spanZ]];
  } else if (exposed === 'N') {
    labelZ = -halfH + insetZ;
    points = [[-spanX, labelZ], [0, labelZ], [spanX, labelZ]];
  } else {
    labelZ = halfH - insetZ;
    points = [[-spanX, labelZ], [0, labelZ], [spanX, labelZ]];
  }

  const radiusM = clamp(Math.min(widthM, heightM) * 0.06, 3.5, 6);
  const shelterNote = sheltered.length > 0
    ? `Existing treeline helps shelter ${sheltered.join('/')}; `
    : 'No existing perimeter treeline detected; ';

  return {
    id: 'advisor-windbreak',
    kind: 'windbreak',
    title: `Plant ${exposed}-Edge Windbreak`,
    summary: `${shelterNote}a staggered native hedgerow along the ${exposed} border reduces crop transpiration and wind shear.`,
    xM: labelX,
    zM: labelZ,
    metrics: `${exposed} edge exposed · ${trees.length} detected clusters · ${Math.round(radiusM)} m spacing`,
    proposedStroke: {
      id: 'advisor-windbreak-stroke',
      tool: 'plant-trees',
      points,
      radiusM,
      depthOrHeightM: 0,
      createdAt: new Date().toISOString(),
      label: `${exposed} Edge Windbreak`,
    },
  };
}

export function buildLandAdvisorSuggestions({
  terrain,
  effectiveHeights,
  hydrology,
  features,
  widthM,
  heightM,
}: LandAdvisorParams): LandAdvisorSuggestion[] {
  const heights = effectiveHeights ?? terrain.heights;
  const out: LandAdvisorSuggestion[] = [];

  const pad = buildPadSuggestion(heights, terrain.width, terrain.height, widthM, heightM, hydrology, features);
  if (pad) out.push(pad);

  const swale = buildSwaleSuggestion(heights, terrain.width, terrain.height, widthM, heightM, hydrology);
  if (swale) out.push(swale);

  const pond = buildPondSuggestion(heights, terrain.width, terrain.height, widthM, heightM, hydrology);
  if (pond) out.push(pond);

  out.push(buildWindbreakSuggestion(widthM, heightM, features));
  return out;
}

/**
 * Format a compact structured site brief suitable for FarmFriend's optional
 * BYOK / Ollama advisor Q&A prompt.
 */
export function formatLandBriefForLlm(params: LandBriefParams): string {
  const { farmName, terrain, hydrology, soil, features, storm, earthworks } = params;
  const lines: string[] = [
    `Site: ${farmName ?? `Farm #${terrain.farmId}`} (${Math.round(terrain.georef.widthM)}×${Math.round(terrain.georef.heightM)} m, ${terrain.source})`,
    `Terrain: elev ${terrain.minElevationM.toFixed(1)}–${terrain.maxElevationM.toFixed(1)} m, max slope ${hydrology.maxSlopeDeg.toFixed(1)}°, max ponding ${(hydrology.maxPondingM * 100).toFixed(0)} cm, max flow area ${Math.round(hydrology.maxFlowAreaM2)} m²`,
  ];
  if (terrain.resolutionWarning) {
    lines.push(`Resolution note: ${terrain.resolutionWarning}`);
  }
  if (soil) {
    const bits: string[] = [soil.name];
    if (soil.soilType) bits.push(`type=${soil.soilType}`);
    if (soil.ph !== null) bits.push(`pH=${soil.ph.toFixed(1)}`);
    if (soil.ksatUmPerS !== null && soil.ksatUmPerS !== undefined) bits.push(`Ksat=${(soil.ksatUmPerS * 3.6).toFixed(1)} mm/hr`);
    if (soil.drainageClass) bits.push(`drainage=${soil.drainageClass}`);
    if (soil.bedrockDepthMinCm !== null && soil.bedrockDepthMinCm !== undefined) bits.push(`bedrock=${soil.bedrockDepthMinCm} cm`);
    lines.push(`Soil: ${bits.join(', ')}`);
  }
  if (features) {
    lines.push(
      `Features: ${features.treeClusters.length} tree clusters, ${features.roads.length} roads, ${features.waterways.length} waterways, ${features.buildings.length} buildings (forest edge: ${features.hasForestEdge ? 'yes' : 'no'})`,
    );
  }
  if (earthworks) {
    lines.push(
      `Earthworks: cut ${earthworks.cutVolumeM3.toFixed(1)} m³, fill ${earthworks.fillVolumeM3.toFixed(1)} m³, net ${earthworks.netVolumeM3.toFixed(1)} m³, affected ${Math.round(earthworks.affectedAreaM2)} m², planted ${earthworks.plantedTrees.length} trees`,
    );
  }
  if (storm) {
    lines.push(
      `Storm (${storm.input.label}): input ${storm.totalInputM3.toFixed(1)} m³, infiltrated ${storm.infiltratedM3.toFixed(1)} m³, ponded ${storm.pondedCaptureM3.toFixed(1)} m³, outflow ${storm.outletOutflowM3.toFixed(1)} m³, peak ${storm.peakDischargeLps.toFixed(1)} L/s [${storm.uncertaintyNote}]`,
    );
  }
  return lines.join('\n');
}
