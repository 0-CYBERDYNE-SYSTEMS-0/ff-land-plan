// Brand-neutral CEA, indoor, and aquaculture hardware archetype catalog.
// Strictly free of trademarked model or manufacturer names; all default specs
// reflect generic published university extension / industry engineering ranges
// and are overridden compactly via `EnvironmentAssetInstance.config`.

import type { EquipmentInstanceConfig } from '@/types';

export type HardwareVisualStyle =
  | 'humidifier-ultrasonic'
  | 'humidifier-wick'
  | 'humidifier-fogger'
  | 'led-bar-array'
  | 'led-quantum-board'
  | 'led-strip-rack'
  | 'led-clone-bar'
  | 'fan-inline-duct'
  | 'fan-louver-exhaust'
  | 'fan-oscillating-clip'
  | 'fan-wall-circulator'
  | 'dehum-compact-floor'
  | 'dehum-commercial-overhead'
  | 'hvac-mini-split'
  | 'hvac-commercial-rtu'
  | 'heater-ceramic'
  | 'heater-forced-air'
  | 'co2-cylinder'
  | 'co2-burner'
  | 'reservoir-sump'
  | 'reservoir-chilled-rdwc'
  | 'reservoir-bulk'
  | 'controller-vpd-hub'
  | 'sensor-canopy-probe'
  | 'tank-round-ras'
  | 'tank-biofloc-raceway';

export interface HardwareSpecRanges {
  watts?: [number, number];
  ppfUmolS?: [number, number];
  efficacyUmolJ?: [number, number];
  cfm?: [number, number];
  litresPerDay?: [number, number];
  heatingKw?: [number, number];
  coolingKw?: [number, number];
  reservoirL?: [number, number];
}

export interface HardwareVariantSpec {
  id: string;
  slug: string;
  label: string;
  visualStyle: HardwareVisualStyle;
  summary: string;
  footprintM2?: number;
  defaultConfig: EquipmentInstanceConfig;
  specRanges: HardwareSpecRanges;
  provenance: 'extension-reference' | 'explicit-assumption';
}

export interface TentSizePreset {
  id: string;
  label: string;
  widthM: number;
  depthM: number;
  heightM: number;
}

export const TENT_SIZE_PRESETS: readonly TentSizePreset[] = [
  { id: 'tent-2x2', label: '2×2 ft Compact Tent', widthM: 0.75, depthM: 0.75, heightM: 1.6 },
  { id: 'tent-2x4', label: '2×4 ft Veg / Herb Tent', widthM: 1.25, depthM: 0.75, heightM: 1.8 },
  { id: 'tent-3x3', label: '3×3 ft Square Tent', widthM: 1.0, depthM: 1.0, heightM: 1.8 },
  { id: 'tent-4x4', label: '4×4 ft Standard Tent', widthM: 1.25, depthM: 1.25, heightM: 2.0 },
  { id: 'tent-4x8', label: '4×8 ft Double-Bay Tent', widthM: 2.5, depthM: 1.25, heightM: 2.0 },
  { id: 'tent-5x5', label: '5×5 ft Pro Canopy Tent', widthM: 1.5, depthM: 1.5, heightM: 2.1 },
  { id: 'tent-8x8', label: '8×8 ft Walk-In Tent', widthM: 2.5, depthM: 2.5, heightM: 2.2 },
];

export const HARDWARE_VARIANTS: readonly HardwareVariantSpec[] = [
  // --- Humidifiers (3 visually distinct brand-neutral types) ---
  {
    id: 'humidifier-ultrasonic',
    slug: 'humidifier',
    label: 'Ultrasonic Mist Tower',
    visualStyle: 'humidifier-ultrasonic',
    summary: 'Fine-droplet piezoelectric mist humidifier for tents & propagation.',
    defaultConfig: { variantId: 'humidifier-ultrasonic', watts: 65, litresPerDay: 18, targetRhPct: 68 },
    specRanges: { watts: [15, 250], litresPerDay: [4, 45] },
    provenance: 'extension-reference',
  },
  {
    id: 'humidifier-wick',
    slug: 'humidifier',
    label: 'Evaporative Wick Console',
    visualStyle: 'humidifier-wick',
    summary: 'Mineral-free evaporative wick humidifier (no white dust on filters).',
    defaultConfig: { variantId: 'humidifier-wick', watts: 40, litresPerDay: 12, targetRhPct: 62 },
    specRanges: { watts: [15, 180], litresPerDay: [3, 32] },
    provenance: 'extension-reference',
  },
  {
    id: 'humidifier-fogger',
    slug: 'humidifier',
    label: 'Centrifugal Duct Fogger',
    visualStyle: 'humidifier-fogger',
    summary: 'High-output commercial fogger for mushroom fruiting rooms (90–98% RH).',
    defaultConfig: { variantId: 'humidifier-fogger', watts: 180, litresPerDay: 48, targetRhPct: 92 },
    specRanges: { watts: [60, 600], litresPerDay: [16, 160] },
    provenance: 'extension-reference',
  },

  // --- Grow Lights (4 visually distinct brand-neutral topologies) ---
  {
    id: 'led-bar-array',
    slug: 'grow-light',
    label: 'Multi-Bar Spider LED Array',
    visualStyle: 'led-bar-array',
    summary: 'Uniform high-PPFD folding multi-bar canopy array for 4×4 / 5×5 bays.',
    footprintM2: 1.44,
    defaultConfig: {
      variantId: 'led-bar-array',
      watts: 650,
      ppfUmolS: 1755,
      efficacyUmolJ: 2.7,
      dimmerPct: 80,
      photoperiodH: 18,
      leafTempOffsetC: -1.5,
    },
    specRanges: { watts: [150, 1200], ppfUmolS: [350, 3400], efficacyUmolJ: [1.8, 3.4] },
    provenance: 'extension-reference',
  },
  {
    id: 'led-quantum-board',
    slug: 'grow-light',
    label: 'Finned Quantum Panel LED',
    visualStyle: 'led-quantum-board',
    summary: 'Flat aluminum heatsink panel LED for 2×4 / 3×3 tents and benches.',
    footprintM2: 0.81,
    defaultConfig: {
      variantId: 'led-quantum-board',
      watts: 300,
      ppfUmolS: 780,
      efficacyUmolJ: 2.6,
      dimmerPct: 85,
      photoperiodH: 18,
      leafTempOffsetC: -1.5,
    },
    specRanges: { watts: [65, 650], ppfUmolS: [150, 1800], efficacyUmolJ: [1.8, 3.3] },
    provenance: 'extension-reference',
  },
  {
    id: 'led-strip-rack',
    slug: 'grow-light',
    label: 'Low-Profile Rack Strip LED',
    visualStyle: 'led-strip-rack',
    summary: 'Close-canopy dual-strip bar engineered for multi-tier vertical racks.',
    footprintM2: 0.5,
    defaultConfig: {
      variantId: 'led-strip-rack',
      watts: 42,
      ppfUmolS: 113,
      efficacyUmolJ: 2.7,
      dimmerPct: 100,
      photoperiodH: 18,
      leafTempOffsetC: -1.2,
    },
    specRanges: { watts: [12, 160], ppfUmolS: [25, 460], efficacyUmolJ: [1.8, 3.3] },
    provenance: 'extension-reference',
  },
  {
    id: 'led-clone-bar',
    slug: 'grow-light',
    label: 'Propagation Clone / Houseplant Bar',
    visualStyle: 'led-clone-bar',
    summary: 'Gentle full-spectrum strip for seedlings, cuttings, and houseplant shelves.',
    footprintM2: 0.45,
    defaultConfig: {
      variantId: 'led-clone-bar',
      watts: 24,
      ppfUmolS: 55,
      efficacyUmolJ: 2.3,
      dimmerPct: 100,
      photoperiodH: 16,
      leafTempOffsetC: -1.0,
    },
    specRanges: { watts: [8, 80], ppfUmolS: [15, 220], efficacyUmolJ: [1.5, 3.1] },
    provenance: 'extension-reference',
  },

  // --- Exhaust & Inline Fans ---
  {
    id: 'fan-inline-duct-4',
    slug: 'exhaust-fan',
    label: '4" EC Inline Duct Fan',
    visualStyle: 'fan-inline-duct',
    summary: 'Quiet EC mixed-flow duct fan (205 CFM) for 2×2–3×3 grow tents.',
    defaultConfig: { variantId: 'fan-inline-duct-4', watts: 28, cfm: 205, exhaustRouting: 'parent-room', dayTempC: 25, targetRhPct: 60 },
    specRanges: { watts: [10, 80], cfm: [80, 260] },
    provenance: 'extension-reference',
  },
  {
    id: 'fan-inline-duct-6',
    slug: 'exhaust-fan',
    label: '6" EC Inline Duct Fan',
    visualStyle: 'fan-inline-duct',
    summary: 'Mid-capacity EC inline fan (402 CFM) for 4×4–5×5 tents & filter runs.',
    defaultConfig: { variantId: 'fan-inline-duct-6', watts: 38, cfm: 402, exhaustRouting: 'parent-room', dayTempC: 25, targetRhPct: 60 },
    specRanges: { watts: [15, 140], cfm: [200, 520] },
    provenance: 'extension-reference',
  },
  {
    id: 'fan-inline-duct-8',
    slug: 'exhaust-fan',
    label: '8" EC Inline Duct Fan',
    visualStyle: 'fan-inline-duct',
    summary: 'High-static-pressure 8" inline fan (807 CFM) for multi-light rooms.',
    defaultConfig: { variantId: 'fan-inline-duct-8', watts: 70, cfm: 807, exhaustRouting: 'outdoor', dayTempC: 25, targetRhPct: 60 },
    specRanges: { watts: [30, 260], cfm: [450, 1100] },
    provenance: 'extension-reference',
  },
  {
    id: 'fan-louver-exhaust',
    slug: 'exhaust-fan',
    label: 'Shuttered Wall Louver Exhaust',
    visualStyle: 'fan-louver-exhaust',
    summary: 'Direct-drive shuttered wall exhaust fan for greenhouses & tunnels.',
    defaultConfig: { variantId: 'fan-louver-exhaust', watts: 120, cfm: 1200, exhaustRouting: 'outdoor', dayTempC: 27, targetRhPct: 75 },
    specRanges: { watts: [50, 750], cfm: [600, 5000] },
    provenance: 'extension-reference',
  },

  // --- Circulation Fans ---
  {
    id: 'fan-oscillating-clip',
    slug: 'clip-fan',
    label: 'Oscillating Canopy Clip Fan',
    visualStyle: 'fan-oscillating-clip',
    summary: 'Pole-clamped EC oscillating canopy fan reducing microclimate boundary layers.',
    defaultConfig: { variantId: 'fan-oscillating-clip', watts: 12, cfm: 180 },
    specRanges: { watts: [4, 40], cfm: [60, 350] },
    provenance: 'extension-reference',
  },
  {
    id: 'fan-wall-circulator',
    slug: 'clip-fan',
    label: 'Wall-Mount Air Circulator',
    visualStyle: 'fan-wall-circulator',
    summary: 'High-throw horizontal air-flow (HAF) circulator for larger rooms.',
    defaultConfig: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 },
    specRanges: { watts: [20, 150], cfm: [300, 1800] },
    provenance: 'extension-reference',
  },

  // --- Dehumidifiers ---
  {
    id: 'dehum-compact-floor',
    slug: 'dehumidifier',
    label: 'Compact Floor Dehumidifier',
    visualStyle: 'dehum-compact-floor',
    summary: 'Compressor floor unit (22 L/day @ 60% RH) for lung rooms & single bays.',
    defaultConfig: { variantId: 'dehum-compact-floor', watts: 380, litresPerDay: 22, targetRhPct: 55 },
    specRanges: { watts: [180, 900], litresPerDay: [8, 45] },
    provenance: 'extension-reference',
  },
  {
    id: 'dehum-commercial-overhead',
    slug: 'dehumidifier',
    label: 'Overhead Ducted Commercial Dehumidifier',
    visualStyle: 'dehum-commercial-overhead',
    summary: 'High-efficiency overhead refrigerant dehumidifier (72 L/day @ 60% RH).',
    defaultConfig: { variantId: 'dehum-commercial-overhead', watts: 960, litresPerDay: 72, targetRhPct: 55 },
    specRanges: { watts: [450, 2800], litresPerDay: [35, 240] },
    provenance: 'extension-reference',
  },

  // --- HVAC & Heaters ---
  {
    id: 'hvac-mini-split-12k',
    slug: 'hvac-unit',
    label: '1-Ton Inverter Mini-Split',
    visualStyle: 'hvac-mini-split',
    summary: 'Variable-speed ductless heat pump (3.5 kW cool / 3.8 kW heat).',
    defaultConfig: { variantId: 'hvac-mini-split-12k', watts: 1050, coolingKw: 3.5, heatingKw: 3.8, dayTempC: 24, nightTempC: 20, leafTempOffsetC: -1.5 },
    specRanges: { watts: [400, 3500], coolingKw: [1.5, 10], heatingKw: [1.5, 10] },
    provenance: 'extension-reference',
  },
  {
    id: 'hvac-commercial-rtu',
    slug: 'hvac-unit',
    label: '3-Ton Commercial Air Handler',
    visualStyle: 'hvac-commercial-rtu',
    summary: 'Commercial CEA thermal package (10.5 kW cool/heat) for warehouses.',
    defaultConfig: { variantId: 'hvac-commercial-rtu', watts: 3100, coolingKw: 10.5, heatingKw: 10.5, dayTempC: 23, nightTempC: 19, leafTempOffsetC: -1.5 },
    specRanges: { watts: [1500, 12000], coolingKw: [5, 35], heatingKw: [5, 35] },
    provenance: 'extension-reference',
  },
  {
    id: 'heater-ceramic-1500',
    slug: 'heater-unit',
    label: '1.5 kW PTC Ceramic Heater',
    visualStyle: 'heater-ceramic',
    summary: 'Thermostatic ceramic space heater for tents & small propagation rooms.',
    defaultConfig: { variantId: 'heater-ceramic-1500', watts: 1500, heatingKw: 1.5, nightTempC: 20 },
    specRanges: { watts: [300, 2000], heatingKw: [0.3, 2.0] },
    provenance: 'extension-reference',
  },
  {
    id: 'heater-forced-air-5k',
    slug: 'heater-unit',
    label: '5 kW Forced-Air Greenhouse Heater',
    visualStyle: 'heater-forced-air',
    summary: 'Suspended unit heater protecting greenhouses against winter lows.',
    defaultConfig: { variantId: 'heater-forced-air-5k', watts: 5000, heatingKw: 5.0, nightTempC: 14 },
    specRanges: { watts: [1500, 15000], heatingKw: [1.5, 15.0] },
    provenance: 'extension-reference',
  },

  // --- CO2 Enrichment ---
  {
    id: 'co2-cylinder-regulator',
    slug: 'co2-tank',
    label: '20 lb CO₂ Cylinder + Solenoid Regulator',
    visualStyle: 'co2-cylinder',
    summary: 'Bottled compressed CO₂ injection with fuzzy-logic controller.',
    defaultConfig: { variantId: 'co2-cylinder-regulator', watts: 8 },
    specRanges: { watts: [2, 30] },
    provenance: 'extension-reference',
  },
  {
    id: 'co2-burner-commercial',
    slug: 'co2-tank',
    label: 'Clean-Burn CO₂ Generator',
    visualStyle: 'co2-burner',
    summary: 'High-output sealed-room CO₂ enrichment burner.',
    defaultConfig: { variantId: 'co2-burner-commercial', watts: 35, heatingKw: 1.8 },
    specRanges: { watts: [10, 120], heatingKw: [0.5, 6.0] },
    provenance: 'extension-reference',
  },

  // --- Reservoirs, Chillers & Sensors ---
  {
    id: 'reservoir-sump-100',
    slug: 'nutrient-reservoir',
    label: '100 L Recirculating Sump + Doser',
    visualStyle: 'reservoir-sump',
    summary: 'Compact hydro sump with peristaltic EC/pH dosing manifold.',
    defaultConfig: { variantId: 'reservoir-sump-100', reservoirL: 100, targetEcMsCm: 1.6, targetPh: 5.8, waterTempC: 20, watts: 45 },
    specRanges: { reservoirL: [20, 300], watts: [15, 200] },
    provenance: 'extension-reference',
  },
  {
    id: 'reservoir-chilled-rdwc-250',
    slug: 'nutrient-reservoir',
    label: '250 L Chilled RDWC Control Tank (1/4 HP Chiller)',
    visualStyle: 'reservoir-chilled-rdwc',
    summary: 'Recirculating deep-water culture control reservoir paired with inline water chiller.',
    defaultConfig: { variantId: 'reservoir-chilled-rdwc-250', reservoirL: 250, targetEcMsCm: 1.8, targetPh: 5.8, waterTempC: 19, watts: 260 },
    specRanges: { reservoirL: [80, 600], watts: [120, 900] },
    provenance: 'extension-reference',
  },
  {
    id: 'reservoir-bulk-600',
    slug: 'nutrient-reservoir',
    label: '600 L Commercial Batch Tank (1 HP Chiller)',
    visualStyle: 'reservoir-bulk',
    summary: 'Commercial batch fertigation tank with 1 HP chiller & circulation pump.',
    defaultConfig: { variantId: 'reservoir-bulk-600', reservoirL: 600, targetEcMsCm: 2.0, targetPh: 5.8, waterTempC: 19, watts: 850 },
    specRanges: { reservoirL: [250, 5000], watts: [300, 2400] },
    provenance: 'extension-reference',
  },
  {
    id: 'controller-vpd-hub',
    slug: 'sensor-node',
    label: 'Digital VPD / Climate Controller Hub',
    visualStyle: 'controller-vpd-hub',
    summary: 'Multi-channel temp/RH/VPD environmental controller with probe display.',
    defaultConfig: { variantId: 'controller-vpd-hub', dayTempC: 25, nightTempC: 20, targetRhPct: 60, targetVpdKPa: 1.1, leafTempOffsetC: -1.5 },
    specRanges: {},
    provenance: 'extension-reference',
  },
  {
    id: 'sensor-canopy-probe',
    slug: 'sensor-node',
    label: 'Wireless Canopy PAR / Substrate Probe',
    visualStyle: 'sensor-canopy-probe',
    summary: 'Battery telemetry stake logging canopy PAR, temp, RH, and substrate VWC.',
    defaultConfig: { variantId: 'sensor-canopy-probe', leafTempOffsetC: -1.5 },
    specRanges: {},
    provenance: 'extension-reference',
  },
  {
    id: 'tank-round-ras-1200',
    slug: 'fish-tank',
    label: '1,200 L Round Aquaponics / RAS Tank',
    visualStyle: 'tank-round-ras',
    summary: 'Cylindrical fiberglass culture tank with center swirl drain & air stones.',
    defaultConfig: { variantId: 'tank-round-ras-1200', reservoirL: 1200, waterTempC: 26, salinityPpt: 0, targetDoMgL: 6.5, targetPh: 7.2, feedingRatePctBw: 3, watts: 90 },
    specRanges: { reservoirL: [300, 10000], watts: [30, 800] },
    provenance: 'extension-reference',
  },
  {
    id: 'tank-biofloc-raceway-4000',
    slug: 'fish-tank',
    label: '4,000 L Biofloc Shrimp Raceway + Blower',
    visualStyle: 'tank-biofloc-raceway',
    summary: 'Insulated oblong RAS raceway with regenerative blower airlift manifold.',
    defaultConfig: { variantId: 'tank-biofloc-raceway-4000', reservoirL: 4000, waterTempC: 28.5, salinityPpt: 15, targetDoMgL: 6.2, targetPh: 7.8, feedingRatePctBw: 4, watts: 380 },
    specRanges: { reservoirL: [1000, 50000], watts: [100, 3000] },
    provenance: 'extension-reference',
  },
];

const VARIANT_BY_ID = new Map(HARDWARE_VARIANTS.map((v) => [v.id, v]));

export function hardwareVariantById(id: string | undefined | null): HardwareVariantSpec | undefined {
  if (!id) return undefined;
  return VARIANT_BY_ID.get(id);
}

export function hardwareVariantsForSlug(slug: string): HardwareVariantSpec[] {
  return HARDWARE_VARIANTS.filter((v) => v.slug === slug);
}

export function defaultVariantForSlug(slug: string): HardwareVariantSpec | undefined {
  return HARDWARE_VARIANTS.find((v) => v.slug === slug);
}
