// Brand-neutral aquaculture species catalog for aquaculture-v1 (RAS, Biofloc,
// Outdoor Pond, and Aquaponics coupling). Parameters reflect published university
// aquaculture extension & FAO production literature ranges.

export type AquacultureSpeciesId =
  | 'whiteleg-shrimp'
  | 'freshwater-prawn'
  | 'nile-tilapia'
  | 'rainbow-trout'
  | 'ornamental-koi';

export type AquacultureSystemType = 'ras' | 'biofloc' | 'pond' | 'aquaponics';

export interface AquacultureSpeciesSpec {
  id: AquacultureSpeciesId;
  commonName: string;
  scientificName: string;
  systemHints: readonly AquacultureSystemType[];
  /** Optimal water temperature band (°C). */
  optTempC: readonly [number, number];
  /** Lethal / severe stress temperature bounds (°C). */
  lethalTempC: readonly [number, number];
  /** Tolerated salinity band (ppt). */
  salinityRangePpt: readonly [number, number];
  /** Recommended default salinity (ppt). */
  defaultSalinityPpt: number;
  /** Minimum safe dissolved oxygen (mg/L); below this causes mortality & appetite crash. */
  minDoMgL: number;
  /** Safe upper un-ionized ammonia NH3-N threshold (mg/L). */
  maxSafeNh3MgL: number;
  /** Safe upper nitrite NO2-N threshold (mg/L). */
  maxSafeNo2MgL: number;
  /** Optimal water pH band. */
  optPh: readonly [number, number];
  /** Baseline feed conversion ratio (kg dry feed / kg wet biomass gain) under optimal conditions. */
  baselineFcr: number;
  /** Typical daily feed rate as % of total stocked wet biomass. */
  dailyFeedRatePctBw: number;
  /** Crude protein fraction of standard diet (0..1) — drives TAN excretion mass balance. */
  dietProteinFrac: number;
  /** Typical juvenile stocking weight (g) and target harvest weight (g). */
  stockingWeightG: number;
  harvestWeightG: number;
  /** Recommended max biomass density (kg/m³) before crowding stress rises. */
  maxDensityKgM3: number;
  /** Typical grow-out cycle duration (days). */
  cycleDays: number;
  /** Whether freshwater aquaponics with standard leafy/fruiting crops is compatible at default salinity. */
  freshwaterAquaponicsSafe: boolean;
  provenance: 'extension-reference' | 'explicit-assumption';
}

export const AQUACULTURE_SPECIES: Readonly<Record<AquacultureSpeciesId, AquacultureSpeciesSpec>> = {
  'whiteleg-shrimp': {
    id: 'whiteleg-shrimp',
    commonName: 'Pacific Whiteleg Shrimp',
    scientificName: 'Litopenaeus vannamei',
    systemHints: ['biofloc', 'ras', 'pond'],
    optTempC: [27, 30.5],
    lethalTempC: [15, 36],
    salinityRangePpt: [2, 35],
    defaultSalinityPpt: 15,
    minDoMgL: 4.5,
    maxSafeNh3MgL: 0.08,
    maxSafeNo2MgL: 1.0,
    optPh: [7.5, 8.3],
    baselineFcr: 1.35,
    dailyFeedRatePctBw: 4.0,
    dietProteinFrac: 0.36,
    stockingWeightG: 0.5,
    harvestWeightG: 22,
    maxDensityKgM3: 4.5,
    cycleDays: 105,
    freshwaterAquaponicsSafe: false,
    provenance: 'extension-reference',
  },
  'freshwater-prawn': {
    id: 'freshwater-prawn',
    commonName: 'Giant Freshwater Prawn',
    scientificName: 'Macrobrachium rosenbergii',
    systemHints: ['aquaponics', 'ras', 'pond'],
    optTempC: [26, 30],
    lethalTempC: [14, 35],
    salinityRangePpt: [0, 3],
    defaultSalinityPpt: 0,
    minDoMgL: 4.5,
    maxSafeNh3MgL: 0.06,
    maxSafeNo2MgL: 0.8,
    optPh: [7.0, 8.0],
    baselineFcr: 1.6,
    dailyFeedRatePctBw: 3.5,
    dietProteinFrac: 0.32,
    stockingWeightG: 1.0,
    harvestWeightG: 45,
    maxDensityKgM3: 2.5,
    cycleDays: 135,
    freshwaterAquaponicsSafe: true,
    provenance: 'extension-reference',
  },
  'nile-tilapia': {
    id: 'nile-tilapia',
    commonName: 'Nile Tilapia',
    scientificName: 'Oreochromis niloticus',
    systemHints: ['aquaponics', 'ras', 'biofloc', 'pond'],
    optTempC: [25, 30],
    lethalTempC: [11, 38],
    salinityRangePpt: [0, 10],
    defaultSalinityPpt: 0,
    minDoMgL: 4.0,
    maxSafeNh3MgL: 0.1,
    maxSafeNo2MgL: 1.2,
    optPh: [6.8, 7.6],
    baselineFcr: 1.4,
    dailyFeedRatePctBw: 3.0,
    dietProteinFrac: 0.32,
    stockingWeightG: 25,
    harvestWeightG: 600,
    maxDensityKgM3: 40,
    cycleDays: 180,
    freshwaterAquaponicsSafe: true,
    provenance: 'extension-reference',
  },
  'rainbow-trout': {
    id: 'rainbow-trout',
    commonName: 'Rainbow Trout',
    scientificName: 'Oncorhynchus mykiss',
    systemHints: ['ras', 'aquaponics', 'pond'],
    optTempC: [12, 16],
    lethalTempC: [1, 23],
    salinityRangePpt: [0, 5],
    defaultSalinityPpt: 0,
    minDoMgL: 6.5,
    maxSafeNh3MgL: 0.025,
    maxSafeNo2MgL: 0.3,
    optPh: [6.8, 7.8],
    baselineFcr: 1.15,
    dailyFeedRatePctBw: 2.2,
    dietProteinFrac: 0.42,
    stockingWeightG: 30,
    harvestWeightG: 450,
    maxDensityKgM3: 35,
    cycleDays: 180,
    freshwaterAquaponicsSafe: true,
    provenance: 'extension-reference',
  },
  'ornamental-koi': {
    id: 'ornamental-koi',
    commonName: 'Ornamental Koi',
    scientificName: 'Cyprinus rubrofuscus',
    systemHints: ['aquaponics', 'pond', 'ras'],
    optTempC: [16, 25],
    lethalTempC: [2, 32],
    salinityRangePpt: [0, 3],
    defaultSalinityPpt: 0,
    minDoMgL: 5.0,
    maxSafeNh3MgL: 0.05,
    maxSafeNo2MgL: 0.5,
    optPh: [6.8, 7.8],
    baselineFcr: 1.8,
    dailyFeedRatePctBw: 2.0,
    dietProteinFrac: 0.34,
    stockingWeightG: 40,
    harvestWeightG: 800,
    maxDensityKgM3: 15,
    cycleDays: 240,
    freshwaterAquaponicsSafe: true,
    provenance: 'extension-reference',
  },
};

export const AQUACULTURE_SPECIES_LIST: readonly AquacultureSpeciesSpec[] =
  Object.values(AQUACULTURE_SPECIES);

/** Halophyte crop slugs that tolerate brackish/marine aquaculture water. */
export const HALOPHYTE_CROP_SLUGS: ReadonlySet<string> = new Set([
  'salicornia',
  'sea-beans',
  'sea-fennel',
  'halophyte-greens',
]);

export interface SalinityCompatibilityCheck {
  compatible: boolean;
  severity: 'ok' | 'warning' | 'error';
  message: string;
}

/**
 * Guardrail checking whether aquaculture loop water of `salinityPpt` can safely
 * irrigate a coupled plant bed growing `cropSlug`.
 */
export function checkAquaponicSalinityCompatibility(
  salinityPpt: number,
  cropSlug: string,
): SalinityCompatibilityCheck {
  const safeSal = Number.isFinite(salinityPpt) ? Math.max(0, salinityPpt) : 0;
  const isHalophyte = HALOPHYTE_CROP_SLUGS.has(cropSlug.toLowerCase());
  if (isHalophyte) {
    if (safeSal <= 32) {
      return {
        compatible: true,
        severity: 'ok',
        message: `Halophyte crop "${cropSlug}" tolerates ${safeSal.toFixed(1)} ppt brackish/marine loop water.`,
      };
    }
    return {
      compatible: false,
      severity: 'error',
      message: `Salinity ${safeSal.toFixed(1)} ppt exceeds halophyte tolerance (32 ppt) for "${cropSlug}".`,
    };
  }
  if (safeSal <= 1.0) {
    return {
      compatible: true,
      severity: 'ok',
      message: `Freshwater loop (${safeSal.toFixed(1)} ppt) is safe for "${cropSlug}".`,
    };
  }
  if (safeSal <= 2.0) {
    return {
      compatible: true,
      severity: 'warning',
      message: `Mild salinity (${safeSal.toFixed(1)} ppt) may cause osmotic stress in "${cropSlug}"; keep <= 1.0 ppt.`,
    };
  }
  return {
    compatible: false,
    severity: 'error',
    message: `Salinity guardrail blocked: ${safeSal.toFixed(1)} ppt water is incompatible with non-halophyte "${cropSlug}" (use freshwater 0 ppt species like freshwater prawn/tilapia or halophyte crops).`,
  };
}
