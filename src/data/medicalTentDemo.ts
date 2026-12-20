import { extendedCropBySlug } from '@/data/cropsV5';
import { hardwareVariantById, TENT_SIZE_PRESETS } from '@/data/hardwareCatalog';
import { makeEnvironment } from '@/lib/environment-model';
import { buildPortalEnvironmentInput, extractStructurePortals } from '@/lib/structurePortals';
import type { Environment, EnvironmentAssetInstance } from '@/types';

export function buildMedicalTentDemo(farmId: number): { hostRoom: Environment; medicalTent: Environment } {
  const prefix = `demo:v5:${farmId}`;
  const size = TENT_SIZE_PRESETS.find((entry) => entry.id === 'tent-4x4')!;
  const hostRoom = makeEnvironment(farmId, {
    archetype: 'grow-room', label: 'Lung Room', widthM: 5, heightM: 4, cellM: 0.25,
  }, `${prefix}:room`);
  hostRoom.instances = [{
    id: `${prefix}:shell`, slug: 'grow-tent', x: 1, y: 1,
    widthM: size.widthM, depthM: size.depthM, mount: { kind: 'floor' },
  }];
  const portal = extractStructurePortals(hostRoom.plan, hostRoom.id, [], hostRoom)[0]!;
  const medicalTent = makeEnvironment(farmId, {
    ...buildPortalEnvironmentInput(hostRoom, portal), label: '4×4 ft Medical Grow Tent', usableHeightM: size.heightM,
  }, `${prefix}:tent`);

  function device(
    variantId: string, x: number, y: number, widthM: number, depthM: number, elevationM?: number,
  ): EnvironmentAssetInstance {
    const variant = hardwareVariantById(variantId)!;
    return {
      id: `${prefix}:${variantId}`, slug: variant.slug, x, y, widthM, depthM,
      mount: elevationM === undefined ? { kind: 'floor' } : { kind: 'environment', elevationM },
      config: { ...variant.defaultConfig },
    };
  }
  medicalTent.instances = [
    device('led-bar-array', 0.075, 0.075, 1.1, 1.1, 1.6),
    device('fan-inline-duct-6', 0.8, 0.05, 0.4, 0.2, 1.85),
    device('dehum-compact-floor', 0.8, 0, 0.4, 0.35),
    device('humidifier-ultrasonic', 0.85, 0.45, 0.25, 0.25),
    device('controller-vpd-hub', 0, 0.85, 0.1, 0.2, 1.2),
  ];
  // Keep the south doorway and floor appliances clear of the bed.
  for (let x = 0; x < 3; x++) {
    for (let y = 0; y < 3; y++) medicalTent.plan.ground[`${x},${y}`] = 'living-soil-bed';
  }
  medicalTent.plan.vesselConfigs = {
    'living-soil-bed@0,0': { medium: 'living-soil', volumeL: 120, regimenId: 'living-soil-knf' },
  };
  medicalTent.plan.planting['1,1'] = extendedCropBySlug('cannabis-hybrid')!.id;
  return { hostRoom, medicalTent };
}
