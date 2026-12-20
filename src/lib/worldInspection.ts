import { assetBySlug } from '@/data/assets';
import { growingTargetKey } from '@/lib/growingTargets';
import type { MovableStructure } from '@/lib/spatialMutations';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import type { SpatialPickResult } from '@/three/spatialEditor';
import type {
  Environment,
  EnvironmentAssetInstance,
  EquipmentInstanceConfig,
  GrowingMediumKind,
  GrowingSpace,
  GrowingTargetRef,
  PlanState,
  PlantTrainingMethod,
  VesselConfig,
} from '@/types';

export interface GrowingMediumOption {
  id: GrowingMediumKind;
  label: string;
  category: 'soil' | 'soilless' | 'hydro' | 'specialty';
  defaultDrybackPct: number;
}

export const GROWING_MEDIUM_OPTIONS: readonly GrowingMediumOption[] = [
  { id: 'living-soil', label: 'Living Soil / No-Till', category: 'soil', defaultDrybackPct: 8 },
  { id: 'peat-soil', label: 'Peat / Potting Soil', category: 'soil', defaultDrybackPct: 14 },
  { id: 'coco-perlite', label: 'Coco / Perlite', category: 'soilless', defaultDrybackPct: 24 },
  { id: 'rockwool', label: 'Rockwool Slab / Cube', category: 'soilless', defaultDrybackPct: 30 },
  { id: 'dwc-rdwc', label: 'DWC / RDWC Bucket', category: 'hydro', defaultDrybackPct: 0 },
  { id: 'nft', label: 'NFT Channel', category: 'hydro', defaultDrybackPct: 0 },
  { id: 'aeroponic', label: 'Aeroponic Mist', category: 'hydro', defaultDrybackPct: 0 },
  { id: 'aquaponic-raft', label: 'Aquaponic Raft', category: 'hydro', defaultDrybackPct: 0 },
  { id: 'substrate-block', label: 'Mushroom Substrate Block', category: 'specialty', defaultDrybackPct: 5 },
  { id: 'aroid-bark', label: 'Aroid Chunky Bark Mix', category: 'specialty', defaultDrybackPct: 28 },
  { id: 'semi-hydro-leca', label: 'Semi-Hydro LECA', category: 'specialty', defaultDrybackPct: 10 },
];

export const TRAINING_METHOD_OPTIONS: ReadonlyArray<{ id: PlantTrainingMethod; label: string }> = [
  { id: 'none', label: 'Natural / Untrained' },
  { id: 'lst', label: 'LST (Low-Stress)' },
  { id: 'scrog', label: 'SCROG Net' },
  { id: 'trellis', label: 'Vertical Trellis' },
  { id: 'pruned', label: 'Pruned / Topped' },
];

const CONTROLLABLE_DEVICE_SLUGS = new Set([
  'grow-light',
  'hvac-unit',
  'heater-unit',
  'dehumidifier',
  'humidifier',
  'exhaust-fan',
  'clip-fan',
  'co2-tank',
  'nutrient-reservoir',
  'fish-tank',
  'sensor-node',
  'shrimp-raceway',
  'drum-filter',
  'air-blower',
  'paddlewheel-aerator',
]);

const VESSEL_OR_BED_SLUGS = new Set([
  'raised-bed',
  'inground-bed',
  'plant-rack',
  'grow-bench',
  'hydro-channel',
  'hydro-raft',
  'seedling-tray',
  'fish-tank',
  'fabric-pot',
  'living-soil-bed',
  'rdwc-bucket',
  'shrimp-raceway',
  'aquaculture-pond',
]);

export function isControllableDeviceSlug(slug: string): boolean {
  return CONTROLLABLE_DEVICE_SLUGS.has(slug);
}

export function isVesselOrBedSlug(slug: string): boolean {
  return VESSEL_OR_BED_SLUGS.has(slug);
}

export function saturationVaporPressureKPa(tempC: number): number {
  return 0.6108 * Math.exp((17.27 * tempC) / (tempC + 237.3));
}

/**
 * Canopy VPD (kPa) accounting for leaf temperature offset (default -1.5 °C under LED).
 * Clamped to non-negative finite kPa rounded to 2 decimals.
 */
export function computeLeafVpdKPa(
  airTempC: number,
  rhPct: number,
  leafTempOffsetC = -1.5,
): number {
  if (!Number.isFinite(airTempC) || !Number.isFinite(rhPct)) return 0;
  const clampedRh = Math.min(100, Math.max(0, rhPct));
  const offset = Number.isFinite(leafTempOffsetC) ? leafTempOffsetC : -1.5;
  const leafTempC = airTempC + offset;
  const svpLeaf = saturationVaporPressureKPa(leafTempC);
  const avpAir = saturationVaporPressureKPa(airTempC) * (clampedRh / 100);
  return Math.round(Math.max(0, svpLeaf - avpAir) * 100) / 100;
}

export function estimateLedPpfdAndDli(
  watts: number,
  efficacyUmolJ: number,
  footprintM2: number,
  dimmerPct = 100,
  photoperiodH = 18,
): { ppfdUmol: number; dliMol: number; effectiveWatts: number } {
  const safeW = Number.isFinite(watts) && watts > 0 ? watts : 0;
  const safeEff = Number.isFinite(efficacyUmolJ) && efficacyUmolJ > 0 ? efficacyUmolJ : 0;
  const safeArea = Number.isFinite(footprintM2) && footprintM2 > 0 ? footprintM2 : 1;
  const safeDim = Number.isFinite(dimmerPct) ? Math.min(100, Math.max(0, dimmerPct)) : 100;
  const safePhoto = Number.isFinite(photoperiodH) ? Math.min(24, Math.max(0, photoperiodH)) : 18;
  const effectiveWatts = Math.round(safeW * (safeDim / 100) * 10) / 10;
  const ppfdUmol = Math.round(((effectiveWatts * safeEff) / safeArea) * 10) / 10;
  const dliMol = Math.round(((ppfdUmol * safePhoto * 3600) / 1e6) * 10) / 10;
  return { ppfdUmol, dliMol, effectiveWatts };
}

export function defaultMediumForSlug(slug: string | null): GrowingMediumKind {
  if (!slug) return 'living-soil';
  if (slug === 'hydro-channel') return 'nft';
  if (slug === 'hydro-raft') return 'aquaponic-raft';
  if (slug === 'rdwc-bucket') return 'dwc-rdwc';
  if (slug === 'raised-bed' || slug === 'inground-bed' || slug === 'living-soil-bed') return 'living-soil';
  if (slug === 'grow-bench' || slug === 'seedling-tray') return 'peat-soil';
  return 'living-soil';
}

export function defaultDeviceConfigForSlug(
  slug: string,
  envSetpoints?: Environment['setpoints'],
): EquipmentInstanceConfig {
  const phys = assetBySlug(slug)?.physics;
  if (phys?.kind === 'light') {
    return {
      dimmerPct: 100,
      photoperiodH: envSetpoints?.photoperiodH ?? phys.photoperiodH ?? 18,
      watts: phys.watts,
      efficacyUmolJ: phys.efficacyUmolJ,
    };
  }
  if (phys?.kind === 'hvac') {
    return {
      dayTempC: envSetpoints?.coolC ?? 24,
      nightTempC: envSetpoints?.heatC ?? 20,
      leafTempOffsetC: -1.5,
      heatingKw: phys.heatingKw,
      coolingKw: phys.coolingKw,
    };
  }
  if (phys?.kind === 'dehumidifier') {
    return {
      targetRhPct: envSetpoints?.rhMaxPct ?? 60,
      litresPerDay: phys.litresPerDay,
    };
  }
  if (phys?.kind === 'humidifier') {
    return {
      targetRhPct: phys.targetRhPct,
      litresPerDay: phys.litresPerDay,
    };
  }
  if (phys?.kind === 'fan') {
    return {
      exhaustRouting: slug === 'exhaust-fan' ? 'parent-room' : undefined,
      dayTempC: envSetpoints?.coolC ?? 26,
      targetRhPct: envSetpoints?.rhMaxPct ?? 65,
    };
  }
  if (slug === 'nutrient-reservoir') {
    return {
      targetEcMsCm: 1.6,
      targetPh: 5.8,
      waterTempC: 20,
      reservoirL: phys?.kind === 'soilless' ? phys.reservoirL : 200,
    };
  }
  if (slug === 'fish-tank') {
    return {
      waterTempC: 26,
      salinityPpt: 0,
      targetDoMgL: 6.5,
      feedingRatePctBw: 3,
      targetPh: 7.2,
    };
  }
  return {};
}

export type Inspected3DTarget =
  | {
      kind: 'structure';
      structure: MovableStructure;
      portal: StructurePortalCandidate | null;
      space: GrowingSpace | null;
      instance: EnvironmentAssetInstance | null;
      isDevice: boolean;
      isVessel: boolean;
      vesselKey: string | null;
      vesselConfig: VesselConfig;
      cellKey: string;
      cropId: number | null;
      plantedCells: number;
    }
  | {
      kind: 'level';
      target: Extract<GrowingTargetRef, { kind: 'growing-level' }>;
      space: GrowingSpace;
      levelId: string;
      levelLabel: string;
      elevationM: number;
      cellKey: string;
      cropId: number | null;
      vesselConfig: VesselConfig;
    }
  | {
      kind: 'patch';
      cellKey: string;
      x: number;
      y: number;
      elevationM: number;
      groundSlug: string | null;
      cropId: number | null;
      vesselKey: string;
      vesselConfig: VesselConfig;
    };

function findMatchingSpace(
  structure: MovableStructure,
  environment: Environment | null | undefined,
): GrowingSpace | null {
  const spaces = environment?.layout?.growingSpaces ?? [];
  if (spaces.length === 0) return null;
  if (structure.instanceId) {
    const byId = spaces.find((s) => s.id === structure.instanceId);
    if (byId) return byId;
  }
  const cx = structure.xM + structure.widthM / 2;
  const cz = structure.yM + structure.heightM / 2;
  return spaces.find(
    (s) => cx >= s.x - 0.15 && cx <= s.x + s.widthM + 0.15 && cz >= s.y - 0.15 && cz <= s.y + s.depthM + 0.15,
  ) ?? null;
}

export function resolveInspectedTarget(
  pick: SpatialPickResult | null,
  plan: PlanState | null | undefined,
  environment: Environment | null | undefined,
  portals: readonly StructurePortalCandidate[] = [],
): Inspected3DTarget | null {
  if (!pick || !plan) return null;

  if (pick.kind === 'growing-level') {
    const space = environment?.layout?.growingSpaces.find((s) => s.id === pick.target.growingSpaceId);
    if (!space) return null;
    const tKey = growingTargetKey(pick.target);
    const cropId = plan.targets?.[tKey]?.planting[pick.cell.key] ?? null;
    return {
      kind: 'level',
      target: pick.target,
      space,
      levelId: pick.target.levelId,
      levelLabel: pick.levelLabel,
      elevationM: pick.elevationM,
      cellKey: pick.cell.key,
      cropId,
      vesselConfig: {
        medium: defaultMediumForSlug(space.kind === 'hydro' ? 'hydro-channel' : space.kind === 'bench' ? 'grow-bench' : 'raised-bed'),
        ...space.vessel,
      },
    };
  }

  if (pick.kind === 'structure') {
    const s = pick.structure;
    const portal = portals.find((p) =>
      (s.instanceId && p.instanceId === s.instanceId) || (s.regionKey && p.regionKey === s.regionKey),
    ) ?? null;
    const space = findMatchingSpace(s, environment);
    const instance = s.instanceId
      ? (environment?.instances ?? []).find((inst) => inst.id === s.instanceId) ?? null
      : null;
    const isDevice = isControllableDeviceSlug(s.slug);
    const isVessel = isVesselOrBedSlug(s.slug) || Boolean(space);
    const vesselKey = s.regionKey ?? (s.instanceId ? `instance:${s.instanceId}` : pick.cell.key);
    const savedVessel = space?.vessel ?? (vesselKey ? plan.vesselConfigs?.[vesselKey] : undefined);
    let plantedCells = 0;
    if (s.cells.length > 0) {
      for (const k of s.cells) {
        if (plan.planting[k] !== undefined) plantedCells += 1;
      }
    } else if (space) {
      for (const level of space.levels) {
        const tk = growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: level.id });
        plantedCells += Object.keys(plan.targets?.[tk]?.planting ?? {}).length;
      }
    }
    const directCropId = plan.planting[pick.cell.key] ?? (
      s.cells.length > 0
        ? (s.cells.map((k) => plan.planting[k]).find((id) => id !== undefined) ?? null)
        : null
    );
    return {
      kind: 'structure',
      structure: s,
      portal,
      space,
      instance,
      isDevice,
      isVessel,
      vesselKey,
      vesselConfig: {
        medium: defaultMediumForSlug(s.slug),
        ...savedVessel,
      },
      cellKey: pick.cell.key,
      cropId: directCropId,
      plantedCells,
    };
  }

  const groundSlug = plan.ground[pick.cell.key] ?? null;
  const cropId = plan.planting[pick.cell.key] ?? null;
  const vesselKey = pick.cell.key;
  return {
    kind: 'patch',
    cellKey: pick.cell.key,
    x: pick.cell.x,
    y: pick.cell.y,
    elevationM: pick.elevationM,
    groundSlug,
    cropId,
    vesselKey,
    vesselConfig: {
      medium: defaultMediumForSlug(groundSlug),
      ...plan.vesselConfigs?.[vesselKey],
    },
  };
}
