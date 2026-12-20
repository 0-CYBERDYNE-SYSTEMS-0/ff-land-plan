// Shared pure TypeScript contracts for FarmFriend Land Studio (soils, terrain,
// landscape detection, earthworks, and parcel storm-runoff simulation).
// Zero Three.js or DOM imports so all geo/sim/worker modules stay Node-safe.

export type TerrainSource = 'usgs-3dep' | 'open-meteo-dem' | 'synthetic-demo';
export type AerialSource = 'usgs-naip' | 'esri-world-imagery';
export type TerrainSurfaceMode = 'pbr' | 'satellite' | 'hybrid';
export type LandViewMode = 'baseline' | 'planned' | 'difference';

export interface DetectedTreeCluster {
  id: string;
  /** Scene-local meters relative to plot center (+x east, +z south). */
  xM: number;
  zM: number;
  radiusM: number;
  heightM: number;
  canopyDensity: number; // 0..1
  kind: 'conifer' | 'broadleaf' | 'mixed';
  source: 'osm-overpass' | 'satellite-canopy' | 'earthwork-planted';
}

export interface DetectedPolylineFeature {
  id: string;
  name?: string;
  kind: string;
  /** Scene-local [xM, zM] vertices relative to plot center. */
  points: Array<[number, number]>;
  widthM: number;
  source: 'osm-overpass' | 'satellite-canopy';
}

export interface DetectedBuildingFootprint {
  id: string;
  name?: string;
  xM: number;
  zM: number;
  widthM: number;
  depthM: number;
  source: 'osm-overpass';
}

export interface DetectedWaypoint {
  id: string;
  label: string;
  kind: 'forest-edge' | 'road-access' | 'waterway' | 'high-point' | 'low-spot' | 'building';
  xM: number;
  zM: number;
  detail?: string;
}

export interface LandscapeFeatureSet {
  version: 1;
  detectedAt: string;
  provenance: Array<'osm-overpass' | 'satellite-canopy'>;
  treeClusters: DetectedTreeCluster[];
  roads: DetectedPolylineFeature[];
  waterways: DetectedPolylineFeature[];
  buildings: DetectedBuildingFootprint[];
  waypoints: DetectedWaypoint[];
  /** True when the satellite image or OSM showed a clear forest/tree border. */
  hasForestEdge: boolean;
}

export type EarthworkTool =
  | 'swale'
  | 'pond'
  | 'berm'
  | 'pad'
  | 'smooth'
  | 'plant-trees'
  | 'clear-trees';

export interface EarthworkStroke {
  id: string;
  tool: EarthworkTool;
  /** Scene-local [xM, zM] polyline points (single point for pond/pad). */
  points: Array<[number, number]>;
  radiusM: number;
  /** Positive meters for berm/pad target offset, depth in meters for swale/pond. */
  depthOrHeightM: number;
  /** Optional explicit elevation target (meters) for 'pad' grading. */
  targetElevationM?: number;
  createdAt: string;
  label?: string;
}

export interface EarthworkPlanState {
  version: 1;
  strokes: EarthworkStroke[];
  redoStack: EarthworkStroke[];
  updatedAt: string;
}

export type StormPresetId =
  | 'gentle-rain'
  | 'heavy-storm'
  | 'extreme-storm'
  | 'spring-snowmelt'
  | 'live-forecast';

export interface StormScenarioInput {
  preset: StormPresetId;
  label: string;
  totalDepthMm: number;
  durationHours: number;
  antecedentWetness01: number; // 0..1 initial effective saturation
  isSnowmelt?: boolean;
}

export interface StormSimResult {
  input: StormScenarioInput;
  width: number;
  height: number;
  runoffMm: Float32Array;
  infiltrationMm: Float32Array;
  pondedWaterM: Float32Array;
  saturation01: Float32Array;
  routedFlowM3: Float32Array;
  totalInputM3: number;
  infiltratedM3: number;
  pondedCaptureM3: number;
  outletOutflowM3: number;
  peakDischargeLps: number;
  maxPondedDepthM: number;
  maxRunoffMm: number;
  massBalanceErrorPct: number;
  soilSummary: string;
  uncertaintyNote: string;
}

export interface StormComparison {
  deltaOutletOutflowM3: number;
  deltaOutletPct: number;
  deltaPondedCaptureM3: number;
  deltaPeakDischargeLps: number;
  deltaInfiltratedM3: number;
}

export interface LandAdvisorSuggestion {
  id: string;
  kind: 'building-pad' | 'contour-swale' | 'catchment-pond' | 'windbreak';
  title: string;
  summary: string;
  xM: number;
  zM: number;
  metrics: string;
  /** Ready-to-apply non-destructive earthwork stroke preview. */
  proposedStroke: EarthworkStroke;
}
