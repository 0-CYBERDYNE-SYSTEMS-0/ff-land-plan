// Brand-neutral, open-source nutrient, living-soil/KNF/JADAM ferment,
// coco crop-steering, RDWC, and aquaponic regimen presets for rootZone.ts
// and crop-model-v5.

import type { GrowingMediumKind } from '@/types';

export type RegimenId =
  | 'living-soil-knf'
  | 'organic-dry-amendments'
  | 'mineral-coco-steering'
  | 'dwc-rdwc-bucket'
  | 'aquaponic-biofilter';

export interface RegimenPreset {
  id: RegimenId;
  label: string;
  summary: string;
  compatibleMediums: readonly GrowingMediumKind[];
  /** Immediately plant-available mineral feed added daily (mg N-eq/L substrate/day). */
  dailySolubleFeedMgPerL: number;
  /** Periodic organic/amendment pool recharge rate (mg N-eq/L substrate/day). */
  dailyOrganicFeedMgPerL: number;
  /** Fraction of organic pool mineralizing per day at optimal 22 °C & moisture. */
  baseMineralizationRateDay: number;
  /** Baseline soil food-web activity multiplier (0..1.5); KNF/JADAM ferments raise this. */
  microbialActivityFactor: number;
  /** Target irrigation dryback % per day (vegetative vs generative steering). */
  targetDrybackVegPct: number;
  targetDrybackFlowerPct: number;
  /** Target root-zone EC (mS/cm) in veg & flower. */
  targetEcVegMsCm: number;
  targetEcFlowerMsCm: number;
  /** Target root-zone pH band. */
  targetPhRange: readonly [number, number];
  /** Root-zone water temperature guardrail (°C) for hydro/RDWC pythium prevention. */
  maxSafeRootTempC: number;
  /** Whether active dissolved-oxygen monitoring applies. */
  requiresDissolvedOxygen: boolean;
  /** Open-source inputs/ferments included in this regimen. */
  inputsSummary: readonly string[];
  provenance: 'extension-reference' | 'explicit-assumption';
}

export const REGIMEN_PRESETS: readonly RegimenPreset[] = [
  {
    id: 'living-soil-knf',
    label: 'Living Soil / No-Till + KNF & JADAM Ferments',
    summary: 'Microbe-driven two-pool humus fertility buffered by cover crop mulch and botanical ferments.',
    compatibleMediums: ['living-soil', 'peat-soil', 'aroid-bark'],
    dailySolubleFeedMgPerL: 2.5,
    dailyOrganicFeedMgPerL: 16.0,
    baseMineralizationRateDay: 0.045,
    microbialActivityFactor: 1.25,
    targetDrybackVegPct: 8,
    targetDrybackFlowerPct: 10,
    targetEcVegMsCm: 0.9,
    targetEcFlowerMsCm: 1.15,
    targetPhRange: [6.2, 6.8],
    maxSafeRootTempC: 27,
    requiresDissolvedOxygen: false,
    inputsSummary: [
      'FPJ (Fermented Plant Juice) & FFJ (Fermented Fruit Juice)',
      'LAB (Lactic Acid Bacteria) & OHN (Oriental Herbal Nutrient)',
      'JADAM JLF (Liquid Fertilizer) & JMS (Microorganism Solution)',
      'Worm castings, kelp meal, neem/karanja, malted barley, gypsum top-dress',
      'Living clover cover-crop mulch',
    ],
    provenance: 'extension-reference',
  },
  {
    id: 'organic-dry-amendments',
    label: 'Organic Dry Amendments (Top-Dress)',
    summary: 'Balanced dry organic veg/bloom top-dress schedule with 10–14 day microbial mineralization lag.',
    compatibleMediums: ['living-soil', 'peat-soil', 'coco-perlite'],
    dailySolubleFeedMgPerL: 4.0,
    dailyOrganicFeedMgPerL: 14.0,
    baseMineralizationRateDay: 0.032,
    microbialActivityFactor: 0.95,
    targetDrybackVegPct: 14,
    targetDrybackFlowerPct: 16,
    targetEcVegMsCm: 1.1,
    targetEcFlowerMsCm: 1.4,
    targetPhRange: [6.1, 6.8],
    maxSafeRootTempC: 27,
    requiresDissolvedOxygen: false,
    inputsSummary: [
      '4-4-4 balanced vegetative dry blend + 2-8-4 bloom top-dress',
      'Compost / vermicompost tea bi-weekly',
      'Dolomitic lime / gypsum Ca-Mg buffer',
    ],
    provenance: 'extension-reference',
  },
  {
    id: 'mineral-coco-steering',
    label: 'Mineral Hydro / Coco Crop-Steering',
    summary: 'Open 3-part mineral salt feed with vegetative vs generative VWC dryback & EC steering.',
    compatibleMediums: ['coco-perlite', 'rockwool', 'nft', 'aeroponic', 'semi-hydro-leca'],
    dailySolubleFeedMgPerL: 22.0,
    dailyOrganicFeedMgPerL: 0,
    baseMineralizationRateDay: 0,
    microbialActivityFactor: 0.25,
    targetDrybackVegPct: 14,
    targetDrybackFlowerPct: 28,
    targetEcVegMsCm: 1.8,
    targetEcFlowerMsCm: 2.6,
    targetPhRange: [5.6, 6.1],
    maxSafeRootTempC: 25,
    requiresDissolvedOxygen: false,
    inputsSummary: [
      'Open 3-part calcium nitrate + magnesium sulfate + NPK micro salt formulation',
      'Vegetative steering: 12–16% dryback, EC 1.6–2.0 mS/cm',
      'Generative steering: 25–34% dryback, EC 2.4–3.0 mS/cm',
    ],
    provenance: 'extension-reference',
  },
  {
    id: 'dwc-rdwc-bucket',
    label: 'DWC / RDWC Bucket Regimen (Chilled)',
    summary: 'Recirculating deep-water culture with air stones and 18–21 °C chilled root-temp guardrail.',
    compatibleMediums: ['dwc-rdwc', 'nft', 'aeroponic'],
    dailySolubleFeedMgPerL: 24.0,
    dailyOrganicFeedMgPerL: 0,
    baseMineralizationRateDay: 0,
    microbialActivityFactor: 0.2,
    targetDrybackVegPct: 0,
    targetDrybackFlowerPct: 0,
    targetEcVegMsCm: 1.4,
    targetEcFlowerMsCm: 1.9,
    targetPhRange: [5.6, 6.0],
    maxSafeRootTempC: 22.5,
    requiresDissolvedOxygen: true,
    inputsSummary: [
      'Recirculating mineral hydro nutrient solution (weekly reservoir refresh)',
      'Water chiller setpoint 18–20 °C (pythium alert > 23 °C)',
      'Continuous air-stone oxygenation (target DO >= 7.0 mg/L)',
    ],
    provenance: 'extension-reference',
  },
  {
    id: 'aquaponic-biofilter',
    label: 'Aquaponic Biofilter Coupling',
    summary: 'Direct nitrate & mineral supply from coupled fish/freshwater-prawn biofilter loop.',
    compatibleMediums: ['aquaponic-raft', 'nft', 'dwc-rdwc', 'semi-hydro-leca'],
    dailySolubleFeedMgPerL: 14.0,
    dailyOrganicFeedMgPerL: 4.0,
    baseMineralizationRateDay: 0.05,
    microbialActivityFactor: 1.1,
    targetDrybackVegPct: 0,
    targetDrybackFlowerPct: 0,
    targetEcVegMsCm: 0.85,
    targetEcFlowerMsCm: 1.1,
    targetPhRange: [6.6, 7.2],
    maxSafeRootTempC: 26,
    requiresDissolvedOxygen: true,
    inputsSummary: [
      'Nitrified fish/prawn effluent (NO3- from MBBR biofilter)',
      'Chelated iron (Fe-DTPA) & potassium bicarbonate pH buffer',
      'Freshwater salinity guardrail (<= 1.5 ppt for non-halophytes)',
    ],
    provenance: 'extension-reference',
  },
];

const REGIMEN_BY_ID = new Map(REGIMEN_PRESETS.map((r) => [r.id, r]));

export function regimenById(id: string | undefined | null): RegimenPreset | undefined {
  if (!id) return undefined;
  return REGIMEN_BY_ID.get(id as RegimenId);
}

export function defaultRegimenForMedium(medium: GrowingMediumKind | undefined): RegimenPreset {
  switch (medium) {
    case 'living-soil':
    case 'aroid-bark':
      return REGIMEN_BY_ID.get('living-soil-knf')!;
    case 'peat-soil':
      return REGIMEN_BY_ID.get('organic-dry-amendments')!;
    case 'coco-perlite':
    case 'rockwool':
    case 'semi-hydro-leca':
      return REGIMEN_BY_ID.get('mineral-coco-steering')!;
    case 'dwc-rdwc':
    case 'nft':
    case 'aeroponic':
      return REGIMEN_BY_ID.get('dwc-rdwc-bucket')!;
    case 'aquaponic-raft':
      return REGIMEN_BY_ID.get('aquaponic-biofilter')!;
    default:
      return REGIMEN_BY_ID.get('living-soil-knf')!;
  }
}
