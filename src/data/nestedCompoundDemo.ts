import { hardwareVariantById } from '@/data/hardwareCatalog';
import { makeEnvironment, siteForEnvironments } from '@/lib/environment-model';
import { growingTargetKey } from '@/lib/growingTargets';
import { buildPortalAnchor, extractStructurePortals } from '@/lib/structurePortals';
import type { ArchetypeId, BrainstormPin, Environment, EnvironmentAssetInstance, EquipmentInstanceConfig, SitePlan } from '@/types';

const stamp = '2026-01-01T00:00:00.000Z';

function pin(id: string, xM: number, yM: number, elevationM: number, color: BrainstormPin['color'], text: string): BrainstormPin {
  return { id, xM, yM, elevationM, color, text, createdAt: stamp };
}

// The portal extractor uses the bounds of a connected region. Paint the
// perimeter so large buildings do not store thousands of identical cells.
function paint(env: Environment, slug: string, x: number, y: number, width: number, depth: number, outline = false) {
  const { cellM, ground } = env.plan;
  for (let i = 0; i < width / cellM; i++) {
    for (let j = 0; j < depth / cellM; j++) {
      if (!outline || !i || !j || i === width / cellM - 1 || j === depth / cellM - 1) {
        ground[`${x / cellM + i},${y / cellM + j}`] = slug;
      }
    }
  }
}

function bed(env: Environment, x: number, y: number, cropId: number, companionId?: number) {
  paint(env, 'raised-bed', x, y, 1.5, 0.75);
  for (const [idx, offset] of ([0.25, 0.5, 0.75, 1.0, 1.25] as const).entries()) {
    env.plan.planting[`${(x + offset) / env.cellM},${(y + 0.25) / env.cellM}`] =
      companionId !== undefined && idx % 2 === 1 ? companionId : cropId;
  }
}

function floor(id: string, slug: string, x: number, y: number, widthM: number, depthM: number): EnvironmentAssetInstance {
  return { id, slug, x, y, widthM, depthM, mount: { kind: 'floor' } };
}

function fixture(id: string, variantId: string, x: number, y: number, elevationM: number,
  overrides: EquipmentInstanceConfig = {}): EnvironmentAssetInstance {
  const variant = hardwareVariantById(variantId)!;
  const light = variant.slug === 'grow-light';
  return {
    id, slug: variant.slug, x, y, widthM: light ? 1 : 0.4, depthM: light ? 1 : 0.25,
    mount: { kind: 'environment', elevationM }, config: { variantId, ...overrides },
  };
}

function rack(env: Environment, id: string, x: number, y: number, crops: number[]) {
  const levels = crops.map((crop, index) => {
    const levelId = String(index + 1);
    const key = growingTargetKey({ kind: 'growing-level', growingSpaceId: id, levelId });
    const targets = env.plan.targets ??= {};
    targets[key] = {
      growingSpaceId: id, levelId,
      planting: { [`${x / env.cellM + 1},${y / env.cellM + 1}`]: crop },
    };
    return { id: levelId, label: `Tier ${levelId}`, elevationM: 0.3 + index * 0.6 };
  });
  env.layout!.growingSpaces.push({ id, label: 'Growing rack', kind: 'rack', x, y, widthM: 1.25, depthM: 0.75, levels });
  env.instances!.push(floor(id, 'plant-rack', x, y, 1.25, 0.75));
}

export function buildMasterHomesteadCompound(farmId: number): SitePlan {
  const root = makeEnvironment(farmId, {
    archetype: 'orchard-food-forest', label: 'Master Homestead & CEA Compound', widthM: 20, heightM: 16, cellM: 0.25,
  }, 'compound:homestead', stamp);
  paint(root, 'barn', 0, 0, 14, 10, true);
  paint(root, 'garage-building', 14, 0, 6, 6, true);
  paint(root, 'greenhouse', 0, 10, 10, 6, true);
  paint(root, 'shade-house', 10, 10, 8, 6, true);
  for (const x of [14.5, 17.5]) paint(root, 'fruit-tree', x, 7, 2, 2);
  paint(root, 'path-woodchip', 14, 6.25, 5.75, 0.5);
  paint(root, 'pond', 14.5, 9.0, 2.75, 0.75);
  paint(root, 'beehive', 18.25, 15.0, 0.75, 0.75);
  paint(root, 'compost-bin', 19.0, 15.0, 0.75, 0.75);
  bed(root, 18.25, 9.75, 5, 42);
  bed(root, 18.25, 11.25, 1, 5);
  bed(root, 18.25, 13.0, 2, 30);
  root.brainstorm = {
    pins: [
      pin('pin:101:1', 7.0, 5.0, 4.2, 'sky', 'Barn Vertical Farm — 14×10 m portal hosting 4-tier hydro greens, nested 94% RH mushroom chamber & 18/6 clone tent.'),
      pin('pin:101:2', 17.0, 3.0, 3.2, 'emerald', 'Garage Lung Room — Mini-split + 50 L/d overhead dehum pre-condition intake air for the Level-2 4×4 living-soil medical tent.'),
      pin('pin:101:3', 5.0, 13.0, 2.8, 'amber', 'Winter Walipini — Earth-bermed north thermal wall + black water drums hold beds +6 °C above freezing through winter.'),
      pin('pin:101:4', 14.0, 13.0, 2.6, 'emerald', '50% Shade Nursery — Rain-permeable lath cools chamomile, echinacea, valerian & lemon balm by -4.5 °C in July heatwaves.'),
      pin('pin:101:5', 16.0, 8.2, 2.2, 'amber', 'Courtyard Guild & Pond — Fruit trees, wildlife pond, beehive & compost bays close the homestead pollination & nutrient loop.'),
      pin('pin:101:6', 19.6, 4.0, 1.9, 'rose', 'Brackish RAS Corridor — East wing runs 15 ppt whiteleg shrimp; keep saline discharge isolated from freshwater orchard lines.'),
    ],
    strokes: [],
    variants: [],
  };

  function child(parent: Environment, slug: string, key: string, archetype: ArchetypeId, label: string) {
    const portal = extractStructurePortals(parent.plan, parent.id, [], parent).find((p) => p.slug === slug)!;
    return makeEnvironment(farmId, {
      archetype, label, cellM: parent.plan.cellM, widthM: portal.widthM, heightM: portal.heightM,
      parentEnvironmentId: parent.id,
      parentAnchor: buildPortalAnchor({ ...portal, sourceKind: portal.sourceKind ?? 'ground' }),
    }, `compound:${key}`, stamp);
  }

  const garage = child(root, 'garage-building', 'garage', 'garage', 'Garage lung room');
  garage.instances = [
    floor('tent', 'grow-tent', 1, 1, 1.25, 1.25),
    fixture('dry', 'dehum-commercial-overhead', 3, 1, 2.2, { litresPerDay: 50 }),
    fixture('air', 'hvac-mini-split-12k', 4, 0, 2.1),
    fixture('vpd', 'controller-vpd-hub', 0, 3, 1.4),
  ];
  const warehouse = child(root, 'barn', 'warehouse', 'warehouse-vertical', 'Vertical farm');
  warehouse.instances = [
    floor('chamber', 'mushroom-chamber', 1.5, 1, 4, 4),
    floor('clone', 'grow-tent', 8, 1, 1.25, 1.25),
    fixture('light', 'led-bar-array', 10, 4, 2.65),
    fixture('air', 'hvac-commercial-rtu', 12, 0, 3),
  ];
  rack(warehouse, 'rack', 10, 4, [2, 5, 2, 5]);
  const walipini = child(root, 'greenhouse', 'walipini', 'passive-solar-greenhouse', 'Winter walipini');
  bed(walipini, 2, 1, 1, 5);
  bed(walipini, 4.5, 1, 18, 6);
  bed(walipini, 2, 3.25, 15, 2);
  bed(walipini, 4.5, 3.25, 5, 16);
  const shade = child(root, 'shade-house', 'shade', 'shade-house', '50% shade medicinal nursery');
  bed(shade, 1, 1, 56, 60);
  bed(shade, 5, 1, 59, 57);
  bed(shade, 1, 3, 58, 61);
  bed(shade, 5, 3, 60, 56);

  const shrimp = makeEnvironment(farmId, {
    archetype: 'shrimp-ras', label: 'Whiteleg shrimp RAS', x: root.widthM + 1, y: 0,
    widthM: 12, heightM: 8, cellM: root.plan.cellM,
  }, 'compound:shrimp', stamp);
  shrimp.instances = [
    { ...floor('race', 'shrimp-raceway', 1, 1, 4, 1.5), config: { salinityPpt: 15, reservoirL: 4000, waterTempC: 28.5 } },
    floor('drum', 'drum-filter', 1, 4, 1.25, 0.75),
    floor('air', 'air-blower', 8, 4, 0.75, 0.5),
    fixture('probe', 'sensor-canopy-probe', 9, 1, 1.4),
  ];

  const medical = child(garage, 'grow-tent', 'medical-tent', 'grow-tent', 'Medical tent');
  medical.instances = [
    fixture('light', 'led-bar-array', 0.125, 0.125, 1.6, { dimmerPct: 80, photoperiodH: 12 }),
    fixture('fan', 'fan-inline-duct-6', 0.75, 0, 1.85, { exhaustRouting: 'parent-room' }),
    fixture('mist', 'humidifier-ultrasonic', 0, 0.85, 0.4, { litresPerDay: 18, targetRhPct: 68 }),
  ];
  paint(medical, 'living-soil-bed', 0, 0, 1, 0.75);
  medical.plan.planting['1,1'] = 51;
  medical.plan.vesselConfigs = { 'living-soil-bed@0,0': { medium: 'living-soil', regimenId: 'living-soil-knf', training: 'scrog' } };
  medical.brainstorm = {
    pins: [
      pin('pin:101:med:1', 0.62, 0.5, 1.35, 'emerald', 'No-Till Living Soil — 340 L KNF SCROG bed exhausting latent moisture into the Garage Lung Room 50 L/d dehumidifier.'),
    ],
    strokes: [],
    variants: [],
  };

  const mushrooms = child(warehouse, 'mushroom-chamber', 'mushrooms', 'mushroom-house', 'Oyster & shiitake fruiting room');
  mushrooms.instances = [
    fixture('mist', 'humidifier-fogger', 0, 0, 1.5),
    fixture('fan', 'fan-inline-duct-6', 3, 0, 2.4, { exhaustRouting: 'outdoor' }),
  ];
  rack(mushrooms, 'oyster', 0.25, 0.5, [48, 48, 48]);
  rack(mushrooms, 'shiitake', 0.25, 2, [50, 50, 50]);

  const clone = child(warehouse, 'grow-tent', 'clone-tent', 'grow-tent', 'Propagation tent');
  clone.instances = [
    fixture('light', 'led-quantum-board', 0.125, 0.125, 1.6, { dimmerPct: 50, photoperiodH: 18 }),
    fixture('fan', 'fan-inline-duct-6', 0.75, 0, 1.85, { exhaustRouting: 'parent-room' }),
    floor('tray', 'seedling-tray', 0.25, 0.25, 0.75, 0.5),
  ];
  const site = siteForEnvironments(farmId, [root, garage, warehouse, walipini, shade, shrimp, medical, mushrooms, clone]);
  return { ...site, updatedAt: stamp };
}
