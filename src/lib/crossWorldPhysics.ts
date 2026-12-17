import { archetypes } from '@/creative/archetypes';
import { assetBySlug } from '@/data/assets';
import { extractMovableStructures } from '@/lib/spatialMutations';
import { resolveEnvironmentAncestry } from '@/lib/structurePortals';
import type { Crop, Environment } from '@/types';

export type SolsticePreset = 'winter' | 'equinox' | 'summer';

export interface CrossWorldCouplingReport {
  /** Number of nested enclosures (1 = root world, 2 = inside 1 structure, 3 = Russian-doll). */
  nestingDepth: number;
  ancestryLabels: string[];
  /** Geometric shadow fraction (0..1) cast onto this child structure by taller parent neighbors. */
  shadeFactor01: number;
  /** Effective solar DLI transmission multiplier after enclosure glazing + neighbor shading. */
  effectiveDliFactor: number;
  /** Names of parent structures/trees currently shading this structure at the active sun angle. */
  shadingNeighbors: string[];
  /** Compounded passive thermal delta (°C) from stacked enclosures. */
  stackedThermalDeltaC: number;
  /** Effective series U-value (W/m²·K) across nested shells (null if outdoor). */
  effectiveUValueWm2K: number | null;
  /** Total roof catchment footprint across parent + child worlds (m²). */
  roofCatchmentM2: number;
  /** Total rainwater storage capacity across rain barrels (200 L) + IBC totes (1000 L). */
  cisternCapacityL: number;
  /** Estimated rainwater harvest (L/week) at reference precipitation. */
  weeklyHarvestL: number;
  /** Estimated daily crop water demand (L/day) in the active world. */
  dailyCropDemandL: number;
  /** Days of irrigation autonomy from cistern storage alone (null when demand is 0). */
  cisternRunwayDays: number | null;
}

const ROOF_CATCHMENT_SLUGS = new Set(['barn', 'shed', 'greenhouse', 'polytunnel', 'chicken-coop', 'container-farm']);

/** Compute approximate solar elevation (deg) and azimuth (rad, 0 = East, PI/2 = South, PI = West). */
export function solarAnglesFor(timeOfDay01: number, solstice: SolsticePreset): {
  elevationDeg: number;
  azimuthRad: number;
} {
  // Daylight window centered around 0.50 (solar noon)
  const clamped = Math.max(0, Math.min(1, timeOfDay01));
  const dayFrac = (clamped - 0.22) / 0.56; // 0 at dawn (~0.22), 0.5 at noon (0.50), 1 at dusk (~0.78)
  if (dayFrac <= 0 || dayFrac >= 1) {
    return { elevationDeg: 0, azimuthRad: dayFrac <= 0 ? 0 : Math.PI };
  }
  const peakDeg = solstice === 'winter' ? 24 : solstice === 'summer' ? 68 : 46;
  const elevationDeg = Math.max(3, peakDeg * Math.sin(dayFrac * Math.PI));
  const azimuthRad = dayFrac * Math.PI;
  return { elevationDeg, azimuthRad };
}

function rectOverlapArea(
  a: { minX: number; maxX: number; minZ: number; maxZ: number },
  b: { minX: number; maxX: number; minZ: number; maxZ: number },
): number {
  const ox = Math.min(a.maxX, b.maxX) - Math.max(a.minX, b.minX);
  const oz = Math.min(a.maxZ, b.maxZ) - Math.max(a.minZ, b.minZ);
  return ox > 1e-4 && oz > 1e-4 ? ox * oz : 0;
}

function collectRoofAndCisternMetrics(env: Environment): { roofM2: number; cisternL: number } {
  const cellArea = env.cellM * env.cellM;
  let roofM2 = 0;
  let cisternL = 0;

  for (const slug of Object.values(env.plan.ground)) {
    if (ROOF_CATCHMENT_SLUGS.has(slug)) roofM2 += cellArea;
  }

  // Count distinct cistern structures (1 barrel = 200 L, 1 IBC tote = 1000 L per contiguous region)
  const movables = extractMovableStructures(env.plan, env);
  for (const item of movables) {
    const phys = assetBySlug(item.slug)?.physics;
    if (phys?.kind === 'water-store') {
      cisternL += phys.litres;
    }
  }

  // If this environment itself is an enclosed roofed building without explicit ground roof cells,
  // its own shell footprint catches rain unless it's already counted in its parent's ground map.
  if (!env.parentEnvironmentId && archetypes[env.archetype].kind !== 'open') {
    roofM2 += env.widthM * env.heightM;
  }

  return { roofM2, cisternL };
}

/**
 * Pure deterministic cross-world physics bridge: couples solar shadow casting
 * from parent neighbors onto child roofs, stacked thermal buffering across
 * Russian-doll enclosures, and roof-to-cistern rainwater irrigation autonomy.
 */
export function computeCrossWorldCoupling(
  activeEnvironment: Environment | null | undefined,
  allEnvironments: readonly Environment[],
  options: {
    timeOfDay01?: number;
    solstice?: SolsticePreset;
    weeklyRainMm?: number;
    cropById?: ReadonlyMap<number, Crop>;
  } = {},
): CrossWorldCouplingReport | null {
  if (!activeEnvironment) return null;

  const ancestry = resolveEnvironmentAncestry(activeEnvironment, allEnvironments);
  const ancestryLabels = ancestry.map((e) => e.label);
  const nestingDepth = ancestry.length;
  const timeOfDay01 = options.timeOfDay01 ?? 0.45;
  const solstice = options.solstice ?? 'equinox';
  const weeklyRainMm = options.weeklyRainMm ?? 18;

  // 1. Solar Shadow Attenuation from Parent Environment Neighbors
  let shadeFactor01 = 0;
  const shadingNeighbors: string[] = [];
  const parent = ancestry.length >= 2 ? ancestry[ancestry.length - 2] : null;
  const anchor = activeEnvironment.parentAnchor;

  if (parent && anchor) {
    const { elevationDeg, azimuthRad } = solarAnglesFor(timeOfDay01, solstice);
    if (elevationDeg > 0) {
      const tanElev = Math.tan((elevationDeg * Math.PI) / 180);
      // Sun comes from (cos(az) east→west, sin(az) south), so shadow projects opposite:
      // East sun (az=0) casts shadow West (-X); South sun (az=PI/2) casts shadow North (-Z).
      const dirX = -Math.cos(azimuthRad);
      const dirZ = -Math.sin(azimuthRad);

      const targetRect = {
        minX: anchor.xM,
        maxX: anchor.xM + anchor.widthM,
        minZ: anchor.yM,
        maxZ: anchor.yM + anchor.heightM,
      };
      const targetArea = Math.max(0.01, anchor.widthM * anchor.heightM);
      const childRoofH = activeEnvironment.layout?.usableHeightM
        ?? archetypes[activeEnvironment.archetype].defaultUsableHeightM
        ?? 2.6;

      const parentStructures = extractMovableStructures(parent.plan, parent);
      let shadedAreaSum = 0;

      for (const neighbor of parentStructures) {
        if (neighbor.regionKey && neighbor.regionKey === anchor.regionKey) continue;
        // Shadow only falls onto the child roof if neighbor rises above mid-wall height
        const effectiveDropH = neighbor.approxHeightM - childRoofH * 0.45;
        if (effectiveDropH <= 0.15) continue;

        const shadowLen = Math.min(18, effectiveDropH / Math.max(0.08, tanElev));
        const shiftX = dirX * shadowLen;
        const shiftZ = dirZ * shadowLen;

        const shadowBox = {
          minX: Math.min(neighbor.xM, neighbor.xM + shiftX),
          maxX: Math.max(neighbor.xM + neighbor.widthM, neighbor.xM + neighbor.widthM + shiftX),
          minZ: Math.min(neighbor.yM, neighbor.yM + shiftZ),
          maxZ: Math.max(neighbor.yM + neighbor.heightM, neighbor.yM + neighbor.heightM + shiftZ),
        };
        const overlap = rectOverlapArea(targetRect, shadowBox);
        if (overlap > 0.05) {
          shadedAreaSum += overlap;
          shadingNeighbors.push(neighbor.label);
        }
      }
      shadeFactor01 = Math.min(0.85, Math.round((shadedAreaSum / targetArea) * 100) / 100);
    }
  }

  // 2. Stacked Thermal Buffering & Glazing Transmission across nested shells
  let combinedTransmission = 1;
  let totalRValue = 0; // m²·K/W
  let enclosedLayers = 0;

  for (const env of ancestry) {
    const arch = archetypes[env.archetype];
    if (arch.kind === 'open') continue;
    enclosedLayers += 1;
    combinedTransmission *= arch.coverTransmission > 0 ? arch.coverTransmission : 1;
    if (arch.uValueWm2K > 0) {
      totalRValue += 1 / arch.uValueWm2K;
    }
  }

  const effectiveUValueWm2K = totalRValue > 0 ? Math.round((1 / totalRValue) * 100) / 100 : null;
  // Passive daytime/nighttime buffer grows cleanly with nested insulated shells
  const stackedThermalDeltaC = enclosedLayers === 0
    ? 0
    : Math.round((enclosedLayers * 2.4 + Math.min(6, totalRValue * 3.8)) * 10) / 10;
  const effectiveDliFactor = Math.round(combinedTransmission * (1 - shadeFactor01 * 0.72) * 100) / 100;

  // 3. Roof-to-Cistern-to-Drip Water Budget (across ancestry + active world)
  let roofCatchmentM2 = 0;
  let cisternCapacityL = 0;
  const seenIds = new Set<string>();
  for (const env of ancestry) {
    if (seenIds.has(env.id)) continue;
    seenIds.add(env.id);
    const m = collectRoofAndCisternMetrics(env);
    roofCatchmentM2 += m.roofM2;
    cisternCapacityL += m.cisternL;
  }
  roofCatchmentM2 = Math.round(roofCatchmentM2 * 10) / 10;

  // 1 mm rain over 1 m² = 1 L; assume 82% gutter capture efficiency
  const weeklyHarvestL = Math.round(roofCatchmentM2 * weeklyRainMm * 0.82);

  // Active crop daily water demand (L/day)
  const cellArea = activeEnvironment.cellM * activeEnvironment.cellM;
  const etFactor = archetypes[activeEnvironment.archetype].etFactor;
  let dailyCropDemandL = 0;
  const addPlantingDemand = (planting: Record<string, number>) => {
    for (const cropId of Object.values(planting)) {
      const mmDay = options.cropById?.get(cropId)?.waterNeedMmDay ?? 3.5;
      dailyCropDemandL += mmDay * cellArea * etFactor;
    }
  };
  addPlantingDemand(activeEnvironment.plan.planting);
  for (const target of Object.values(activeEnvironment.plan.targets ?? {})) {
    addPlantingDemand(target.planting);
  }
  dailyCropDemandL = Math.round(dailyCropDemandL * 10) / 10;

  const cisternRunwayDays = dailyCropDemandL > 0 && cisternCapacityL > 0
    ? Math.round((cisternCapacityL / dailyCropDemandL) * 10) / 10
    : null;

  return {
    nestingDepth,
    ancestryLabels,
    shadeFactor01,
    effectiveDliFactor,
    shadingNeighbors,
    stackedThermalDeltaC,
    effectiveUValueWm2K,
    roofCatchmentM2,
    cisternCapacityL,
    weeklyHarvestL,
    dailyCropDemandL,
    cisternRunwayDays,
  };
}
