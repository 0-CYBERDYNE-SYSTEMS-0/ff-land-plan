// Shared domain types for FarmFriend.
// Names match the API contract used by the original backend so a real server
// can drop in behind the in-memory mock with no client changes.

export type SoilType = 'loam' | 'clay' | 'sandy' | 'silt' | 'peat' | 'chalky';

export interface Farm {
  id: number;
  name: string;
  description: string | null;
  lat: number;
  lng: number;
  areHa: number;
  soilType: SoilType | null;
  createdAt: string;
  locationLabel?: string | null;
  elevationM?: number | null;
  // "MM-DD", user-overridable; defaulted from the latitude heuristic in lib/frost.ts.
  // null = frost-free climate (|lat| < 10).
  lastFrost?: string | null;
  firstFrost?: string | null;
}

export interface WeatherCurrent {
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windSpeedKmh: number;
  precipMm: number;
  uvIndex: number;
  cloudCover: number;
  soilTempC: number;
  soilMoisture: number;
  weatherCode: number;
  weatherDesc: string;
  // Extended meteorological & agrometeorological fields (optional for backward compatibility)
  windDirDeg?: number;
  windGustsKmh?: number;
  dewPointC?: number;
  vpdKPa?: number;
  wetBulbC?: number;
  pressureHpa?: number;
  visibilityM?: number;
  isDay?: boolean;
  cloudCoverLow?: number;
  cloudCoverMid?: number;
  cloudCoverHigh?: number;
  rainMm?: number;
  showersMm?: number;
  snowfallCm?: number;
  snowDepthM?: number;
  freezingLevelM?: number;
  capeJkg?: number;
  precipProbPct?: number;
  shortwaveWm2?: number;
  directNormalWm2?: number;
  diffuseWm2?: number;
  et0Mm?: number;
  soilTemp6cmC?: number;
  soilTemp18cmC?: number;
  soilMoisture3to9Pct?: number;
  soilMoisture9to27Pct?: number;
  provider?: string;
}

export interface WeatherNowcastPoint {
  time: string;
  precipMm: number;
  rainMm: number;
  snowfallCm: number;
  weatherCode: number;
  windSpeedKmh: number;
  windGustsKmh?: number;
  visibilityM?: number;
  shortwaveWm2?: number;
}

export interface Weather {
  current: WeatherCurrent;
  cached: boolean;
  timestamp: string;
  nowcast15m?: WeatherNowcastPoint[];
  provider?: string;
}

export interface WeatherHistoryPoint {
  tempC: number;
  humidity: number;
  soilMoisture: number;
  time?: string;
  precipMm?: number;
  windSpeedKmh?: number;
  vpdKPa?: number;
}

export interface ForecastDay {
  date: string;
  maxTempC: number;
  minTempC: number;
  precipMm: number;
  weatherCode: number;
  precipProbMaxPct?: number;
  windSpeedMaxKmh?: number;
  windGustsMaxKmh?: number;
  windDirDominantDeg?: number;
  shortwaveMJm2?: number;
  et0Mm?: number;
  snowfallCm?: number;
  uvIndexMax?: number;
  sunrise?: string;
  sunset?: string;
}

export type AlertSeverity = 'critical' | 'warning' | 'info';
export type AlertType = 'frost' | 'heat' | 'drought' | 'flood' | 'pest' | 'nutrient' | 'wind' | 'storm' | 'hail';

export interface Alert {
  id: number;
  farmId: number;
  alertType: AlertType;
  severity: AlertSeverity;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export type SensorType = 'soil_moisture' | 'temperature' | 'humidity' | 'ndvi_proxy' | 'rainfall';

export interface Sensor {
  id: number;
  farmId: number;
  name: string;
  sensorType: SensorType;
  environmentId?: string;
  isActive: boolean;
  lastValue: number | null;
  lastUnit: string | null;
  lastReadingAt: string | null;
}

export interface SensorReading {
  id: number;
  sensorId: number;
  value: number;
  recordedAt: string;
}

export type ObservationMetric =
  | 'airTempC' | 'rhPct' | 'vpdKPa' | 'co2Ppm' | 'dliMol'
  | 'soilMoistureFrac' | 'soilTempC' | 'yieldKg' | 'stage'
  | 'precipMm' | 'windSpeedKmh' | 'windDirDeg' | 'leafWetness01' | 'snowDepthCm' | 'ndvi';

export type EvidenceOrigin = 'synthetic' | 'measured' | 'reference-model' | 'unknown';

export interface Observation {
  id: string;
  farmId: number;
  environmentId?: string;
  growingSpaceId?: string;
  levelId?: string;
  metric: ObservationMetric;
  value: number;
  unit: string;
  date: string;
  at?: string;
  source: 'manual' | 'csv' | 'sensor' | 'lab' | 'photo';
  /** Durable evidence origin kept separate from acquisition `source`.
   * Legacy records without this field remain `unknown` (never inferred as `measured`). */
  evidenceOrigin?: EvidenceOrigin;
  /** Optional dataset identifier when imported from a fixture or published source. */
  datasetId?: string;
  /** Optional SHA-256 digest of the source manifest/file. */
  manifestDigest?: string;
  quality?: 'ok' | 'suspect';
}

export type ObservationInput = Omit<Observation, 'id'>;
export type ObservationPatch = Partial<Omit<ObservationInput, 'farmId' | 'environmentId' | 'growingSpaceId' | 'levelId'>> & {
  environmentId?: string | null;
  growingSpaceId?: string | null;
  levelId?: string | null;
};

export interface FarmCell {
  id: number;
  farmId: number;
  x: number;
  y: number;
  z: number;
  cropId: number | null;
  soilMoisture: number;
  nitrogenLevel: number;
}

export interface NdviCell {
  x: number;
  y: number;
  ndvi: number;
}

export interface NdviEstimate {
  farmId: number;
  ndviGrid: NdviCell[];
  timestamp: string;
}

export type ScenarioType =
  | 'baseline'
  | 'drought'
  | 'heat_stress'
  | 'optimal'
  | 'climate_change';

export type SimulationStatus = 'pending' | 'running' | 'complete' | 'failed';

export interface SimulationResults {
  yieldTonHa: number;
  waterUseMm: number;
  carbonKgHa: number;
  profitUsdHa: number;
  stressScore: number;
  summary: string;
}

export interface Simulation {
  id: number;
  farmId: number;
  name: string;
  scenarioType: ScenarioType;
  durationDays: number;
  tempDeltaC: number;
  precipMultiplier: number;
  fertilizerBoost: number;
  status: SimulationStatus;
  results: string | null;
  createdAt: string;
}

export type CropCategory = 'vegetable' | 'grain' | 'fruit' | 'herb' | 'cover_crop' | 'flower' | 'fungus';

export type FrostTolerance = 'tender' | 'half-hardy' | 'hardy';

export interface Crop {
  id: number;
  name: string;
  scientificName: string | null;
  category: CropCategory;
  growthDays: number;
  waterNeedMmDay: number;
  nitrogenNeed: 'low' | 'medium' | 'high';
  sunRequirement: 'full' | 'partial' | 'shade';
  minTempC: number;
  maxTempC: number;
  yieldTonHa: number;
  colorHex: string;
  description: string | null;
  isCustom: boolean;
  // Agronomy fields (optional so legacy/custom crops stay valid; helpers in
  // lib/plan.ts fall back to defaults when absent).
  slug?: string;
  family?: string;
  spacingCm?: number;
  rowSpacingCm?: number;
  sowDepthCm?: number;
  frostTolerance?: FrostTolerance;
  // Calendar offsets in weeks relative to the farm's last spring frost.
  sowIndoorsWeeksBeforeLastFrost?: number | null;
  transplantWeeksAfterLastFrost?: number | null;
  directSowStartWeeks?: number | null;
  directSowEndWeeks?: number | null;
  harvestWindowDays?: number;
  yieldKgPerPlant?: number;
  companions?: string[]; // crop slugs
  antagonists?: string[]; // crop slugs
  emoji?: string;
}

// --- Plot plan (sparse, replaces FarmCell for the designer) -----------------

export type AssetCategory = 'growing' | 'equipment' | 'infrastructure' | 'life';
export type AssetPattern = 'solid' | 'stripes' | 'dots' | 'cross';

/**
 * Simulation surface of a plan canvas. Enclosed surfaces swap the 3D floor +
 * add an enclosure shell, gate weather, and dampen climate stress in the
 * growth model (see lib/scenario-params.ts). Missing/undefined = 'outdoor'.
 * `hoophouse` = passive unheated poly high tunnel (tracks outdoor nights),
 * `warehouse` = sealed weather-blind vertical-farm hall.
 */
export type PlanSurface = 'outdoor' | 'greenhouse' | 'hoophouse' | 'tent' | 'indoor' | 'warehouse';

export type ArchetypeId =
  | 'open-field'
  | 'garden-beds'
  | 'greenhouse-glass'
  | 'hoophouse'
  | 'cold-frame'
  | 'grow-tent'
  | 'grow-room'
  | 'warehouse-vertical'
  | 'container-farm'
  | 'shrimp-ras'
  | 'aquaponics-house'
  | 'aquaculture-pond'
  | 'garage'
  | 'mushroom-house'
  | 'shade-house'
  | 'passive-solar-greenhouse'
  | 'urban-terrace'
  | 'orchard-food-forest'
  | 'houseplant-zone';
export type EnvKind = 'open' | 'protected' | 'sealed';
export type PlanningProfileId =
  | 'field'
  | 'garden'
  | 'glasshouse'
  | 'tunnel'
  | 'cold-frame'
  | 'compact-enclosed'
  | 'grow-room'
  | 'vertical'
  | 'container'
  | 'shrimp-ras'
  | 'aquaponics'
  | 'aquaculture-pond'
  | 'garage'
  | 'mushroom-house'
  | 'shade-house'
  | 'passive-solar'
  | 'urban-terrace'
  | 'orchard'
  | 'houseplant-zone';
export type GrowingSystem = 'soil-beds' | 'containers' | 'hydro' | 'racks';
export type SiteEdge = 'north' | 'east' | 'south' | 'west';

export interface PlanningProfile {
  id: PlanningProfileId;
  label: string;
  supportedSystems: GrowingSystem[];
  allowOutsideBeds: boolean;
  compatibleTemplates: string[];
  accessDefaults: { edge: SiteEdge; offsetM: number; widthM: number }[];
  reservationDefaults: {
    id: string;
    kind: 'aisle' | 'service';
    x: number;
    y: number;
    widthM: number;
    depthM: number;
    edge?: SiteEdge;
    offsetM?: number;
  }[];
  warningRules: string[];
  tierPlanningAvailable: boolean;
}

export interface EnvironmentArchetype {
  id: ArchetypeId;
  label: string;
  purpose: string;
  previewAssetId: string;
  kind: EnvKind;
  defaultFootprint: { wM: number; hM: number };
  defaultUsableHeightM?: number;
  coverTransmission: number;
  uValueWm2K: number;
  achInfiltration: number;
  achVented: number;
  volumePerM2: number;
  thermalMassKJm2K: number;
  etFactor: number;
  plantScale: number;
  maxDliMol: number;
  rainEnters: boolean;
  dliMode: 'natural' | 'natural+supplement' | 'supplement-only';
  floorTile: string | null;
  shell:
    | 'none'
    | 'greenhouse'
    | 'hoophouse'
    | 'cold-frame'
    | 'tent'
    | 'room'
    | 'warehouse'
    | 'container'
    | 'shrimp-ras'
    | 'aquaponics-house'
    | 'garage'
    | 'mushroom-house'
    | 'shade-house'
    | 'passive-solar-greenhouse'
    | 'urban-terrace'
    | 'houseplant-zone';
  bg: { dark: string; light: string };
  planningProfile: PlanningProfileId;
  palette: AssetCategory[];
  tierPlanningAvailable: boolean;
  setpoints?: { heatC?: number; coolC?: number; rhMaxPct?: number; photoperiodH?: number };
}

export interface EnvironmentAccess {
  id: string;
  edge: SiteEdge;
  offsetM: number;
  widthM: number;
}

export interface EnvironmentReservation {
  id: string;
  kind: 'aisle' | 'service';
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  edge?: SiteEdge;
  offsetM?: number;
}

export interface GrowingSpaceLevel {
  id: string;
  label: string;
  elevationM: number;
  clearanceM?: number;
  /** @deprecated Read-only migration input; normalized plans store crops in PlanState.targets. */
  planting?: Record<string, number>;
  /** @deprecated Read-only migration input; normalized plans store dates in PlanState.targets. */
  plantedAt?: Record<string, string>;
}

export type GrowingMediumKind =
  | 'living-soil'
  | 'peat-soil'
  | 'coco-perlite'
  | 'rockwool'
  | 'dwc-rdwc'
  | 'nft'
  | 'aeroponic'
  | 'aquaponic-raft'
  | 'substrate-block'
  | 'aroid-bark'
  | 'semi-hydro-leca';

export type PlantTrainingMethod = 'none' | 'lst' | 'scrog' | 'trellis' | 'pruned';

export interface VesselConfig {
  medium?: GrowingMediumKind;
  volumeL?: number;
  regimenId?: string;
  drybackPct?: number;
  training?: PlantTrainingMethod;
  /** Optional ISO YYYY-MM-DD photoperiod flip date (e.g. 18/6 -> 12/12). */
  flipDate?: string;
  cultivarId?: string;
  /** Optional aquaculture / aquaponics species & water coupling overrides. */
  speciesId?: string;
  salinityPpt?: number;
  stockingCount?: number;
}

export type ExhaustRouting = 'parent-room' | 'outdoor';

export interface EquipmentInstanceConfig {
  /** Brand-neutral hardware archetype/variant ID from hardwareCatalog. */
  variantId?: string;
  /** Optional custom display label for this device instance. */
  label?: string;
  /** LED dimmer 0..100%. */
  dimmerPct?: number;
  /** Daily photoperiod hours (0..24). */
  photoperiodH?: number;
  /** Optional ISO YYYY-MM-DD auto-flip schedule trigger. */
  autoFlipDate?: string;
  /** Climate & controller setpoints. */
  dayTempC?: number;
  nightTempC?: number;
  targetRhPct?: number;
  targetVpdKPa?: number;
  leafTempOffsetC?: number;
  /** Inline exhaust routing for nested Russian-doll spaces. */
  exhaustRouting?: ExhaustRouting;
  /** Reservoir / hydro / aquaculture targets. */
  targetEcMsCm?: number;
  targetPh?: number;
  waterTempC?: number;
  salinityPpt?: number;
  targetDoMgL?: number;
  feedingRatePctBw?: number;
  /** User-tuned physics overrides (compact numbers only). */
  watts?: number;
  ppfUmolS?: number;
  efficacyUmolJ?: number;
  cfm?: number;
  litresPerDay?: number;
  heatingKw?: number;
  coolingKw?: number;
  reservoirL?: number;
  /** Provenance tag for imported or custom hardware specs. */
  specSource?: 'default' | 'custom' | 'json-import';
}

export interface GrowingSpace {
  id: string;
  label: string;
  kind: 'bed' | 'bench' | 'rack' | 'hydro';
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  levels: GrowingSpaceLevel[];
  /** Optional root-zone vessel / medium configuration for this growing space. */
  vessel?: VesselConfig;
}

export interface EnvironmentLayout {
  usableHeightM?: number;
  access: EnvironmentAccess[];
  reservations: EnvironmentReservation[];
  growingSpaces: GrowingSpace[];
}

export type GrowingTargetRef =
  | { kind: 'floor' }
  | { kind: 'growing-level'; growingSpaceId: string; levelId: string };

/** Crop establishment event represented by a run's frozen start date. */
export type CropStartEvent = 'direct-sowing' | 'transplanting';

/** Stable, encoded key for a non-floor crop target. */
export type GrowingTargetKey = string;

export interface GrowingTargetPlan {
  growingSpaceId: string;
  levelId: string;
  /** Environment-local cell keys (`x,y`), restricted to the parent space. */
  planting: Record<string, number>;
  plantedAt?: Record<string, string>;
}

export type EnvironmentAssetMount =
  | { kind: 'floor' }
  | { kind: 'environment'; /** Deliberate mount height above the floor, in metres. */ elevationM?: number }
  | { kind: 'growing-level'; growingSpaceId: string; levelId: string };

export interface EnvironmentAssetInstance {
  id: string;
  slug: string;
  x: number;
  y: number;
  widthM: number;
  depthM: number;
  mount: EnvironmentAssetMount;
  /** Optional compact hardware variant ID + setpoint/physics overrides (omitted when default). */
  config?: EquipmentInstanceConfig;
}

export interface EnvironmentParentAnchor {
  /** Asset slug of the structure on the parent plan (e.g. 'greenhouse', 'polytunnel', 'shed', 'grow-tent'). */
  slug: string;
  /** Top-left footprint corner on the parent plan, in metres. */
  xM: number;
  yM: number;
  /** Exterior structure footprint dimensions on the parent plan, in metres. */
  widthM: number;
  heightM: number;
  /** Deterministic contiguous-region identifier (`${slug}@${minCx},${minCz}` or `instance:${id}`). */
  regionKey: string;
  /** Whether the portal comes from `plan.ground` cells or a placed `environment.instances` entry. */
  sourceKind?: 'ground' | 'instance';
  /** Backing instance id when `sourceKind === 'instance'`. */
  instanceId?: string;
}

export type BrainstormAccent = 'amber' | 'sky' | 'emerald' | 'rose';

export interface BrainstormPin {
  id: string;
  /** Pin X coordinate in plan metres (0..widthM). */
  xM: number;
  /** Pin Y/Z coordinate in plan metres (0..heightM). */
  yM: number;
  /** Optional vertical mount elevation in metres. */
  elevationM?: number;
  text: string;
  color?: BrainstormAccent;
  createdAt: string;
}

export interface BrainstormStroke {
  id: string;
  label?: string;
  color?: BrainstormAccent;
  elevationM?: number;
  points: Array<{ xM: number; yM: number }>;
}

export interface BrainstormVariant {
  id: string;
  label: string;
  plan: PlanState;
  createdAt: string;
}

export interface EnvironmentBrainstorm {
  pins: BrainstormPin[];
  strokes: BrainstormStroke[];
  variants: BrainstormVariant[];
  activeVariantId?: string | null;
}

export interface Environment {
  id: string;
  farmId: number;
  archetype: ArchetypeId;
  label: string;
  x: number;
  y: number;
  widthM: number;
  heightM: number;
  /** Canonical grid resolution; nested plan dimensions mirror this record. */
  cellM: number;
  plan: PlanState;
  layout?: EnvironmentLayout;
  instances?: EnvironmentAssetInstance[];
  setpoints?: { heatC?: number; coolC?: number; rhMaxPct?: number; co2Ppm?: number; photoperiodH?: number };
  /** Optional parent world when this environment is entered through a structure portal. */
  parentEnvironmentId?: string;
  /** Proportionate footprint & anchor inside the parent environment's plan. */
  parentAnchor?: EnvironmentParentAnchor;
  /** Optional non-destructive 3D brainstorming layer (pins, chalk strokes, A/B design variants). */
  brainstorm?: EnvironmentBrainstorm;
}

export interface EnvironmentSnapshot extends Omit<Environment, 'plan'> {}

export interface EnvironmentTreeAlert {
  severity: 'error' | 'warning' | 'info';
  label: string;
}

export interface EnvironmentTreeNode {
  environment: Environment;
  depth: number;
  plantedCount: number;
  equipmentCount: number;
  alerts: EnvironmentTreeAlert[];
  children: EnvironmentTreeNode[];
}

export interface CreateEnvironmentInput {
  archetype: ArchetypeId;
  label?: string;
  x?: number;
  y?: number;
  widthM?: number;
  heightM?: number;
  usableHeightM?: number;
  cellM?: number;
  layout?: EnvironmentLayout;
  parentEnvironmentId?: string;
  parentAnchor?: EnvironmentParentAnchor;
}

export interface SitePlan {
  farmId: number;
  widthM: number;
  heightM: number;
  cellM: number;
  environments: Environment[];
  updatedAt: string;
}

export interface SoilCarry {
  organicMatterPct: number;
  nPoolKgHa: number;
  ph?: number;
  inoculum: Record<string, number>;
}

export interface SeasonHarvest {
  date: string;
  cropId: number;
  kg: number;
  cell: string;
  family: string;
  /** Absent only for legacy/outdoor records that had no growing-world id. */
  environmentId?: string;
  /** Legacy cell-only harvests resolve to the floor target when loaded. */
  target: GrowingTargetRef;
}

export interface SeasonSoilCarry {
  environmentId: string;
  target: GrowingTargetRef;
  soilIn: SoilCarry;
  soilOut: SoilCarry;
}

export interface SeasonRecord {
  id: string;
  farmId: number;
  year: number;
  label: string;
  startDate: string;
  endDate: string;
  environmentIds: string[];
  runIds: string[];
  /** One carry per soil-growing surface; hydro targets never inherit soil carry. */
  soil: SeasonSoilCarry[];
  /** Legacy adapter for records written before carry was target-scoped. */
  soilIn?: SoilCarry;
  soilOut?: SoilCarry;
  harvests: SeasonHarvest[];
  updatedAt: string;
}

export interface GardenAsset {
  slug: string;
  label: string;
  category: AssetCategory;
  defaultWM: number;
  defaultHM: number;
  colorHex: string;
  pattern: AssetPattern;
  emoji: string;
  plantable: boolean;
  /** Optional documented physical contribution; absent means zero contribution. */
  physics?: AssetPhysics;
  description: string;
  /** Surfaces this asset is offered on. Omitted = available everywhere. */
  surfaces?: PlanSurface[];
}

export type AssetPhysics =
  | { kind: 'light'; watts: number; efficacyUmolJ: number; photoperiodH?: number; footprintM2: number }
  | { kind: 'fan'; achBoost: number; mixing: number }
  | { kind: 'hvac'; heatingKw: number; coolingKw: number; electricalKw: number }
  | { kind: 'dehumidifier'; litresPerDay: number; derateBelowRh: number }
  | { kind: 'humidifier'; litresPerDay: number; targetRhPct: number }
  | { kind: 'co2'; targetPpm: number; kgPerDay: number }
  | { kind: 'rack'; tiers: number }
  | { kind: 'soilless'; reservoirL: number }
  | { kind: 'water-store'; litres: number }
  | { kind: 'sensor'; channels: ReadonlyArray<'temp' | 'rh' | 'soil-moisture' | 'par' | 'co2'> }
  | { kind: 'nursery' };

export interface PlanState {
  farmId: number;
  widthM: number;
  heightM: number;
  cellM: number;
  allowOutsideBeds: boolean;
  /** Simulation surface (canvas zone). Missing = 'outdoor'. */
  surface?: PlanSurface;
  planting: Record<string, number>; // "x,y" -> cropId
  /** Per-level crop maps; floor planting remains in `planting` for legacy replay compatibility. */
  targets?: Record<GrowingTargetKey, GrowingTargetPlan>;
  ground: Record<string, string>; // "x,y" -> asset slug
  updatedAt: string;
  // Optional: when each cell was planted (ISO date). Fallback: derive from calendar.
  plantedAt?: Record<string, string>;
  // Optional compact per-region / per-cell vessel & root-zone medium config (omitted when empty).
  vesselConfigs?: Record<string, VesselConfig>;
}
