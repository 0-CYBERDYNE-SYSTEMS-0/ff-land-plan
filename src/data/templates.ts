// Starter layouts for the Plot Designer. Crop names resolve against the loaded
// catalog at apply time; equipment and growing-level ids stay local to each
// template so a template is deterministic and replaceable as one edit.

import type {
  ArchetypeId,
  EnvironmentAssetInstance,
  GrowingSpace,
  PlanSurface,
} from '@/types';

export interface TemplateTargetPlanting {
  growingSpaceId: string;
  levelId: string;
  /** "x,y" -> crop name exactly as spelled in the catalog. */
  planting: Record<string, string>;
  plantedAtDaysAgo?: number;
}

export interface GardenTemplate {
  id: string;
  name: string;
  description: string;
  /** Archetypes this layout was measured and placed for. */
  archetypes: ArchetypeId[];
  /** Canvas surface stamped only on legacy single-plan canvases. */
  surface?: PlanSurface;
  /** Canvas dimensions stamped on legacy plans and used for setup sizing. */
  widthM?: number;
  heightM?: number;
  /** "x,y" -> asset slug. */
  ground: Record<string, string>;
  /** "x,y" -> crop name exactly as spelled in the catalog. */
  planting: Record<string, string>;
  plantedAtDaysAgo?: Record<string, number>;
  /** Physical growing surfaces and installed equipment for world templates. */
  growingSpaces?: GrowingSpace[];
  instances?: EnvironmentAssetInstance[];
  /** Crop maps on elevated levels. Floor crops remain in `planting`. */
  targets?: TemplateTargetPlanting[];
}

const levelSet = (spaceId: string) => [
  { id: `${spaceId}:level:1`, label: 'Level 1', elevationM: 0.2 },
  { id: `${spaceId}:level:2`, label: 'Level 2', elevationM: 0.65 },
  { id: `${spaceId}:level:3`, label: 'Level 3', elevationM: 1.1 },
  { id: `${spaceId}:level:4`, label: 'Level 4', elevationM: 1.55 },
];
function rackTemplateSpace(
  id: string,
  label: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): { space: GrowingSpace; instances: EnvironmentAssetInstance[]; targets: TemplateTargetPlanting[] } {
  const cellM = 0.25;
  const widthM = (x1 - x0 + 1) * cellM;
  const depthM = (y1 - y0 + 1) * cellM;
  const space: GrowingSpace = {
    id,
    label,
    kind: 'rack',
    x: x0 * cellM,
    y: y0 * cellM,
    widthM,
    depthM,
    levels: levelSet(id),
  };
  const instances: EnvironmentAssetInstance[] = [{
    id: `${id}:rack`,
    slug: 'plant-rack',
    x: space.x,
    y: space.y,
    widthM,
    depthM,
    mount: { kind: 'floor' },
  }];
  const lightsPerLevel = Math.ceil((widthM * depthM) / 0.5);
  const segmentWidthM = widthM / lightsPerLevel;
  for (const level of space.levels) {
    for (let index = 0; index < lightsPerLevel; index += 1) {
      instances.push({
        id: `${id}:light:${level.id}:${index + 1}`,
        slug: 'grow-light',
        x: space.x + index * segmentWidthM,
        y: space.y,
        widthM: segmentWidthM,
        depthM,
        mount: { kind: 'growing-level', growingSpaceId: id, levelId: level.id },
      });
    }
  }
  const cropCells = (crop: string, y: number): Record<string, string> => row(crop, x0 + 1, y, x1 - 1);
  return {
    space,
    instances,
    targets: [
      { growingSpaceId: id, levelId: space.levels[0]!.id, planting: cropCells('Lettuce', y0), plantedAtDaysAgo: 18 },
      { growingSpaceId: id, levelId: space.levels[1]!.id, planting: cropCells('Spinach', y1), plantedAtDaysAgo: 20 },
      { growingSpaceId: id, levelId: space.levels[2]!.id, planting: cropCells('Basil', y0), plantedAtDaysAgo: 26 },
      { growingSpaceId: id, levelId: space.levels[3]!.id, planting: cropCells('Arugula', y1), plantedAtDaysAgo: 15 },
    ],
  };
}

function bed(slug: string, x0: number, y0: number, x1: number, y1: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) out[`${x},${y}`] = slug;
  }
  return out;
}

function row(cropName: string, x0: number, y: number, x1: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (let x = x0; x <= x1; x++) out[`${x},${y}`] = cropName;
  return out;
}

function block(cropName: string, x0: number, y0: number, x1: number, y1: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) out[`${x},${y}`] = cropName;
  }
  return out;
}

function spacedColumn(cropName: string, x: number, y0: number, y1: number, step = 2): Record<string, string> {
  const out: Record<string, string> = {};
  for (let y = y0; y <= y1; y += step) out[`${x},${y}`] = cropName;
  return out;
}

const warehouseRacks = [
  rackTemplateSpace('rack-west-1', 'West rack 1', 5, 2, 18, 3),
  rackTemplateSpace('rack-east-1', 'East rack 1', 28, 2, 45, 3),
  rackTemplateSpace('rack-west-2', 'West rack 2', 5, 12, 18, 13),
  rackTemplateSpace('rack-east-2', 'East rack 2', 28, 12, 45, 13),
  rackTemplateSpace('rack-west-3', 'West rack 3', 5, 22, 18, 23),
  rackTemplateSpace('rack-east-3', 'East rack 3', 28, 22, 45, 23),
  rackTemplateSpace('rack-west-4', 'West rack 4', 5, 32, 18, 33),
  rackTemplateSpace('rack-east-4', 'East rack 4', 28, 32, 45, 33),
];

const containerRacks = [
  rackTemplateSpace('container-rack-north', 'North cultivation wall', 6, 0, 36, 1),
  rackTemplateSpace('container-rack-south', 'South cultivation wall', 6, 7, 36, 8),
];

const greenhouseBench = (id: string, label: string, x: number, y: number, crop: string): {
  space: GrowingSpace;
  instances: EnvironmentAssetInstance[];
  target: TemplateTargetPlanting;
} => {
  const space: GrowingSpace = {
    id,
    label,
    kind: 'bench',
    x,
    y,
    widthM: 3,
    depthM: 0.75,
    // Grow-bench deck top: voxel 6 → 0.6 m, the actual crop support surface.
    levels: [{ id: `${id}:bench-top`, label: 'Bench top', elevationM: 0.6 }],
  };
  const level = space.levels[0]!;
  const lightCount = Math.ceil((space.widthM * space.depthM) / 0.5);
  const lightWidthM = space.widthM / lightCount;
  return {
    space,
    instances: [
      { id: `${id}:bench`, slug: 'grow-bench', x, y, widthM: 3, depthM: 0.75, mount: { kind: 'floor' } },
      ...Array.from({ length: lightCount }, (_, index) => ({
        id: `${id}:light:${index + 1}`,
        slug: 'grow-light',
        x: x + index * lightWidthM,
        y,
        widthM: lightWidthM,
        depthM: space.depthM,
        mount: { kind: 'growing-level' as const, growingSpaceId: id, levelId: level.id },
      })),
    ],
    target: {
      growingSpaceId: id,
      levelId: space.levels[0]!.id,
      planting: row(crop, Math.round(x / 0.25) + 1, Math.round(y / 0.25) + 1, Math.round((x + space.widthM) / 0.25) - 2),
      plantedAtDaysAgo: 18,
    },
  };
};

const greenhouseBenches = [
  greenhouseBench('bench-west', 'West bench', 0.75, 1.5, 'Tomato'),
  greenhouseBench('bench-east', 'East bench', 4.75, 1.5, 'Lettuce'),
];

const roomBench = greenhouseBench('room-bench', 'Grow bench', 0.5, 1, 'Lettuce');

export const templates: GardenTemplate[] = [
  {
    id: 'salad-garden',
    name: 'Salad Garden',
    description: 'Two raised beds and a gravel path — cut-and-come-again salads ready in weeks.',
    archetypes: ['garden-beds', 'greenhouse-glass'],
    ground: {
      ...bed('raised-bed', 0, 0, 3, 4),
      ...bed('raised-bed', 6, 0, 9, 4),
      ...bed('path-gravel', 4, 0, 5, 4),
    },
    planting: {
      ...row('Lettuce', 0, 0, 3),
      ...row('Spinach', 0, 2, 3),
      ...row('Radish', 0, 4, 3),
      ...row('Arugula', 6, 0, 9),
      ...row('Lettuce', 6, 2, 9),
      ...row('Spinach', 6, 4, 9),
    },
  },
  {
    id: 'salsa-bed',
    name: 'Salsa Bed',
    description: 'Tomato, pole beans climbing a trellis, onions and cilantro beside the compost bays.',
    archetypes: ['open-field', 'garden-beds'],
    ground: {
      ...bed('inground-bed', 0, 0, 6, 4),
      '7,0': 'trellis', '7,1': 'trellis', '7,2': 'trellis', '7,4': 'inground-bed',
      '9,0': 'compost-bin', '9,1': 'compost-bin',
    },
    planting: {
      ...row('Onion', 0, 0, 2),
      // A 3 × 3 tomato block yields one full plant (50 × 90 cm spacing).
      ...block('Tomato', 3, 1, 5, 3),
      ...row('Cilantro', 0, 4, 2),
      '7,0': 'Pole Bean', '7,1': 'Pole Bean', '7,2': 'Pole Bean',
    },
  },
  {
    id: 'pollinator-strip',
    name: 'Pollinator Strip',
    description: 'Marigold and borage with flowering herbs along a woodchip path — bee heaven.',
    archetypes: ['open-field', 'garden-beds'],
    ground: {
      ...bed('inground-bed', 0, 0, 11, 1),
      ...bed('path-woodchip', 0, 2, 11, 2),
    },
    planting: {
      // Every flower/herb keeps at least one full plant's spacing area:
      // borage (30 × 45 cm) needs 3 cells, oregano/thyme (25 × 30 cm) need 2.
      '0,0': 'Marigold',
      '2,0': 'Borage', '4,0': 'Borage', '6,0': 'Borage',
      '1,1': 'Chives', '4,1': 'Dill',
      '7,1': 'Oregano', '9,1': 'Oregano',
      '10,1': 'Thyme', '11,1': 'Thyme',
    },
  },
  {
    id: 'four-bed-rotation',
    name: 'Four-Bed Rotation',
    description: 'Four 1.25 × 2.5 m raised beds rotate families — legumes, brassicas, roots, fruiting — with gravel paths and a bean trellis.',
    archetypes: ['open-field', 'garden-beds'],
    widthM: 8,
    heightM: 6,
    ground: {
      ...bed('raised-bed', 0, 0, 4, 9),
      ...bed('raised-bed', 8, 0, 12, 9),
      ...bed('raised-bed', 16, 0, 20, 9),
      ...bed('raised-bed', 24, 0, 28, 9),
      ...bed('path-gravel', 5, 0, 7, 9),
      ...bed('path-gravel', 13, 0, 15, 9),
      ...bed('path-gravel', 21, 0, 23, 9),
    },
    planting: {
      // Legumes: pole-bean trellis on the outside edge, peas and bush beans inside.
      ...block('Pole Bean', 0, 0, 0, 9),
      ...block('Pea', 1, 0, 2, 4),
      ...block('Bush Bean', 1, 5, 2, 9),
      // Brassicas on spaced columns keep every plant at least one spacing area.
      ...spacedColumn('Kale', 8, 0, 8),
      ...spacedColumn('Broccoli', 10, 0, 8),
      ...spacedColumn('Cabbage', 12, 0, 8),
      // Fruiting: tomato needs ≥8 cells, pepper ≥5; both sit clear of the cabbage edge.
      ...spacedColumn('Tomato', 17, 0, 8),
      ...spacedColumn('Tomato', 19, 0, 6),
      ...spacedColumn('Pepper', 20, 0, 8),
      // Roots tolerate dense blocks.
      ...block('Carrot', 24, 0, 26, 2),
      ...block('Beet', 24, 4, 26, 6),
      ...block('Radish', 24, 8, 26, 9),
    },
  },
  {
    id: 'three-sisters-field',
    name: 'Three Sisters Field',
    description: 'A 6 m field of corn, pole beans and pumpkin — three crops growing together, ready to simulate.',
    archetypes: ['open-field'],
    ground: { ...bed('inground-bed', 0, 0, 23, 23) },
    planting: {
      ...block('Sweet Corn', 2, 2, 21, 3),
      ...block('Sweet Corn', 2, 10, 21, 11),
      ...block('Sweet Corn', 2, 18, 21, 19),
      ...row('Pole Bean', 2, 4, 21),
      ...row('Pole Bean', 2, 12, 21),
      ...row('Pole Bean', 2, 20, 21),
      ...block('Pumpkin', 2, 7, 3, 8),
      ...block('Pumpkin', 6, 7, 7, 8),
      ...block('Pumpkin', 10, 7, 11, 8),
      ...block('Pumpkin', 14, 7, 15, 8),
      ...block('Pumpkin', 18, 7, 19, 8),
      ...block('Pumpkin', 2, 15, 3, 16),
      ...block('Pumpkin', 6, 15, 7, 16),
      ...block('Pumpkin', 10, 15, 11, 16),
      ...block('Pumpkin', 14, 15, 15, 16),
      ...block('Pumpkin', 18, 15, 19, 16),
    },
    plantedAtDaysAgo: { 'Sweet Corn': 40, 'Pole Bean': 30, 'Pumpkin': 15 },
  },
  {
    id: 'tunnel-tomatoes',
    name: 'Tunnel Tomatoes',
    description: 'Three in-ground beds under trellis lines — tomatoes, peppers and heat-loving herbs.',
    archetypes: ['hoophouse'],
    surface: 'hoophouse',
    widthM: 10,
    heightM: 8,
    ground: {
      ...bed('inground-bed', 1, 2, 38, 8),
      ...bed('inground-bed', 1, 13, 38, 19),
      ...bed('inground-bed', 1, 24, 38, 26),
      ...bed('trellis', 1, 2, 38, 2),
      ...bed('trellis', 1, 13, 38, 13),
      ...bed('trellis', 1, 24, 38, 24),
    },
    planting: {
      ...row('Tomato', 2, 3, 37),
      ...row('Pepper', 2, 6, 37),
      ...row('Tomato', 2, 14, 37),
      ...row('Basil', 2, 17, 37),
      ...row('Pepper', 2, 25, 37),
      ...row('Spinach', 2, 26, 37),
    },
    plantedAtDaysAgo: { Tomato: 35, Pepper: 28, Basil: 21, Spinach: 14 },
  },
  {
    id: 'cold-frame-salads',
    name: 'Cold Frame Salads',
    description: 'Overwintered four-season salad succession (winter butterhead lettuce, Savoy spinach, arugula, and 28-day radishes) graded back-to-front under the sloped twin-wall sash, with an under-sash frost probe and clear south access.',
    archetypes: ['cold-frame'],
    widthM: 2,
    heightM: 1.5,
    ground: { ...bed('inground-bed', 1, 1, 6, 3) },
    planting: {
      ...row('Lettuce', 1, 1, 3),
      ...row('Spinach', 4, 1, 6),
      ...row('Spinach', 1, 2, 3),
      ...row('Arugula', 4, 2, 6),
      ...row('Radish', 1, 3, 3),
      ...row('Arugula', 4, 3, 6),
    },
    plantedAtDaysAgo: { Lettuce: 38, Spinach: 34, Arugula: 24, Radish: 22 },
    instances: [
      {
        id: 'cf:probe:soil',
        slug: 'sensor-node',
        x: 1.65,
        y: 0.30,
        widthM: 0.18,
        depthM: 0.18,
        mount: { kind: 'environment', elevationM: 0.18 },
        config: { variantId: 'sensor-canopy-probe', leafTempOffsetC: -0.8 },
      },
    ],
  },
  {
    id: 'greenhouse-benches',
    name: 'Greenhouse Benches',
    description: 'Two accessible bench tops with a door aisle and protected tomatoes and greens.',
    archetypes: ['greenhouse-glass'],
    widthM: 8,
    heightM: 6,
    ground: {},
    planting: {},
    growingSpaces: greenhouseBenches.map(({ space }) => space),
    instances: greenhouseBenches.flatMap(({ instances }) => instances),
    targets: greenhouseBenches.map(({ target }) => target),
  },
  {
    id: 'tent-starters',
    name: 'Tent Starters',
    description: 'A 2.5×2.0 m pro grow tent fitted with an herb bench, NFT hydro channel, mounted LED bars and corner clip fans, keeping the south doorway clear.',
    archetypes: ['grow-tent'],
    surface: 'tent',
    widthM: 2.5,
    heightM: 2,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'tent-bench',
        label: 'Herb bench',
        kind: 'bench',
        x: 0.25,
        y: 0.25,
        widthM: 2,
        depthM: 0.5,
        levels: [{ id: 'tent-bench:bench-top', label: 'Bench top', elevationM: 0.6 }],
      },
      {
        id: 'tent-hydro',
        label: 'Hydro channel',
        kind: 'hydro',
        x: 0.25,
        y: 1,
        widthM: 2,
        depthM: 0.25,
        levels: [{ id: 'tent-hydro:channel', label: 'Channel', elevationM: 0.3 }],
      },
    ],
    instances: [
      { id: 'tent:bench', slug: 'grow-bench', x: 0.25, y: 0.25, widthM: 2, depthM: 0.5, mount: { kind: 'floor' } },
      { id: 'tent:bench:light:1', slug: 'grow-light', x: 0.25, y: 0.25, widthM: 1, depthM: 0.5, mount: { kind: 'growing-level', growingSpaceId: 'tent-bench', levelId: 'tent-bench:bench-top' } },
      { id: 'tent:bench:light:2', slug: 'grow-light', x: 1.25, y: 0.25, widthM: 1, depthM: 0.5, mount: { kind: 'growing-level', growingSpaceId: 'tent-bench', levelId: 'tent-bench:bench-top' } },
      { id: 'tent:hydro', slug: 'hydro-channel', x: 0.25, y: 1, widthM: 2, depthM: 0.25, mount: { kind: 'floor' } },
      { id: 'tent:hydro:light:1', slug: 'grow-light', x: 0.25, y: 1, widthM: 1, depthM: 0.25, mount: { kind: 'growing-level', growingSpaceId: 'tent-hydro', levelId: 'tent-hydro:channel' } },
      { id: 'tent:hydro:light:2', slug: 'grow-light', x: 1.25, y: 1, widthM: 1, depthM: 0.25, mount: { kind: 'growing-level', growingSpaceId: 'tent-hydro', levelId: 'tent-hydro:channel' } },
      { id: 'tent:fan:west', slug: 'clip-fan', x: 0, y: 0.75, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.2 } },
      { id: 'tent:fan:east', slug: 'clip-fan', x: 2.2, y: 0.75, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.2 } },
    ],
    targets: [
      {
        growingSpaceId: 'tent-bench',
        levelId: 'tent-bench:bench-top',
        planting: {
          ...row('Basil', 1, 1, 4),
          ...row('Chives', 5, 1, 8),
          ...row('Mint', 1, 2, 4),
          ...row('Parsley', 5, 2, 8),
        },
        plantedAtDaysAgo: 21,
      },
      {
        growingSpaceId: 'tent-hydro',
        levelId: 'tent-hydro:channel',
        planting: {
          ...row('Lettuce', 1, 4, 4),
          ...row('Spinach', 5, 4, 8),
        },
        plantedAtDaysAgo: 16,
      },
    ],
  },
  {
    id: 'grow-room-benches',
    name: 'Grow Room Bench',
    description: 'An installed bench with lettuce and basil targets inside a serviceable grow room.',
    archetypes: ['grow-room'],
    widthM: 4,
    heightM: 3,
    ground: {},
    planting: {},
    growingSpaces: [roomBench.space],
    instances: roomBench.instances,
    targets: [roomBench.target],
  },
  {
    id: 'warehouse-greens',
    name: 'Warehouse Greens',
    description: 'Four rack rows with four selectable tiers, aisle clearance, mounted LEDs, HVAC and CO₂ equipment.',
    archetypes: ['warehouse-vertical'],
    surface: 'warehouse',
    widthM: 12,
    heightM: 10,
    ground: {
      '47,0': 'crate-stack',
    },
    planting: {},
    growingSpaces: warehouseRacks.map(({ space }) => space),
    instances: [
      ...warehouseRacks.flatMap(({ instances }) => instances),
      { id: 'warehouse:fan:west', slug: 'clip-fan', x: 0.25, y: 1.5, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.5 } },
      { id: 'warehouse:fan:east', slug: 'clip-fan', x: 11.25, y: 3.5, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.5 } },
      { id: 'warehouse:hvac:west', slug: 'hvac-unit', x: 0, y: 8.75, widthM: 1, depthM: 0.4, mount: { kind: 'environment', elevationM: 1.8 } },
      { id: 'warehouse:hvac:east', slug: 'hvac-unit', x: 10.75, y: 8.75, widthM: 1, depthM: 0.4, mount: { kind: 'environment', elevationM: 1.8 } },
      { id: 'warehouse:co2', slug: 'co2-tank', x: 11.25, y: 0, widthM: 0.5, depthM: 0.5, mount: { kind: 'floor' } },
      { id: 'warehouse:nursery', slug: 'seedling-tray', x: 11, y: 7.5, widthM: 0.6, depthM: 0.3, mount: { kind: 'floor' } },
    ],
    targets: warehouseRacks.flatMap(({ targets }) => targets),
  },
  {
    id: 'container-farm-greens',
    name: 'Container Farm Greens',
    description: 'Dual opposing 4-tier hydroponic LED cultivation walls flanking a clear central operator aisle with rear fertigation sump, CO₂, dehumidifier, and seedling nursery.',
    archetypes: ['container-farm'],
    widthM: 11.5,
    heightM: 2.25,
    ground: {},
    planting: {},
    growingSpaces: containerRacks.map(({ space }) => space),
    instances: [
      ...containerRacks.flatMap(({ instances }) => instances),
      { id: 'container:sump', slug: 'nutrient-reservoir', x: 9.6, y: 0.05, widthM: 0.75, depthM: 0.65, mount: { kind: 'floor' }, config: { variantId: 'reservoir-sump-100', reservoirL: 100, targetEcMsCm: 1.6, targetPh: 5.8 } },
      { id: 'container:co2', slug: 'co2-tank', x: 10.65, y: 0.05, widthM: 0.45, depthM: 0.45, mount: { kind: 'floor' }, config: { variantId: 'co2-cylinder-regulator' } },
      { id: 'container:dehum', slug: 'dehumidifier', x: 10.6, y: 1.65, widthM: 0.45, depthM: 0.45, mount: { kind: 'floor' }, config: { variantId: 'dehum-compact-floor', targetRhPct: 58 } },
      { id: 'container:nursery', slug: 'seedling-tray', x: 9.6, y: 1.7, widthM: 0.75, depthM: 0.45, mount: { kind: 'floor' } },
      { id: 'container:hvac', slug: 'hvac-unit', x: 10.4, y: 0.9, widthM: 0.95, depthM: 0.35, mount: { kind: 'environment', elevationM: 1.78 }, config: { variantId: 'hvac-mini-split-12k', dayTempC: 21, nightTempC: 18 } },
      { id: 'container:hub', slug: 'sensor-node', x: 1.3, y: 0.05, widthM: 0.16, depthM: 0.16, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub' } },
    ],
    targets: containerRacks.flatMap(({ targets }) => targets),
  },
  {
    id: 'shrimp-ras-raceways',
    name: 'Biofloc Shrimp RAS Bay',
    description: 'Two insulated 4,000 L biofloc shrimp raceways flanking a clear central service aisle with dual drum-filter/foam-fractionator skids, 600 L alkalinity dosing tank, redundant regenerative air blowers, overhead dehumidifier & RTU HVAC.',
    archetypes: ['shrimp-ras'],
    widthM: 14,
    heightM: 8,
    ground: {},
    planting: {},
    instances: [
      {
        id: 'shrimp:raceway:west', slug: 'shrimp-raceway', x: 1, y: 1.5, widthM: 4, depthM: 1.5, mount: { kind: 'floor' },
        config: { variantId: 'tank-biofloc-raceway-4000', reservoirL: 4000, waterTempC: 28.5, salinityPpt: 15, targetDoMgL: 6.2, targetPh: 7.8, feedingRatePctBw: 4 },
      },
      {
        id: 'shrimp:raceway:east', slug: 'shrimp-raceway', x: 9, y: 1.5, widthM: 4, depthM: 1.5, mount: { kind: 'floor' },
        config: { variantId: 'tank-biofloc-raceway-4000', reservoirL: 4000, waterTempC: 28.5, salinityPpt: 15, targetDoMgL: 6.4, targetPh: 7.8, feedingRatePctBw: 3.5 },
      },
      { id: 'shrimp:drum:west', slug: 'drum-filter', x: 1, y: 4.5, widthM: 1.25, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'shrimp:drum:east', slug: 'drum-filter', x: 11.75, y: 4.5, widthM: 1.25, depthM: 0.75, mount: { kind: 'floor' } },
      {
        id: 'shrimp:reservoir:alk', slug: 'nutrient-reservoir', x: 3.0, y: 4.5, widthM: 1.0, depthM: 0.85, mount: { kind: 'floor' },
        config: { variantId: 'reservoir-bulk-600', reservoirL: 600, salinityPpt: 15, targetPh: 7.9, waterTempC: 28 },
      },
      { id: 'shrimp:blower:east', slug: 'air-blower', x: 9, y: 4.5, widthM: 0.75, depthM: 0.5, mount: { kind: 'floor' } },
      { id: 'shrimp:blower:standby', slug: 'air-blower', x: 10.1, y: 4.5, widthM: 0.75, depthM: 0.5, mount: { kind: 'floor' } },
      { id: 'shrimp:crates:feed', slug: 'crate-stack', x: 1.0, y: 6.25, widthM: 0.75, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'shrimp:hvac:north', slug: 'hvac-unit', x: 2, y: 0.25, widthM: 1, depthM: 0.4, mount: { kind: 'environment', elevationM: 2.3 }, config: { variantId: 'hvac-commercial-rtu', dayTempC: 29, nightTempC: 28 } },
      { id: 'shrimp:dehum:north', slug: 'dehumidifier', x: 9.5, y: 0.25, widthM: 0.85, depthM: 0.55, mount: { kind: 'environment', elevationM: 2.4 }, config: { variantId: 'dehum-commercial-overhead', targetRhPct: 76 } },
      { id: 'shrimp:sensor:north', slug: 'sensor-node', x: 12.5, y: 0.5, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.4 }, config: { variantId: 'controller-vpd-hub', dayTempC: 29, nightTempC: 28, targetRhPct: 76 } },
      { id: 'shrimp:probe:west', slug: 'sensor-node', x: 3.0, y: 2.1, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 1.05 }, config: { variantId: 'sensor-canopy-probe' } },
    ],
  },
  {
    id: 'aquaponics-raft-house',
    name: 'Freshwater Aquaponics Raft House',
    description: 'Twin 1,200 L freshwater tilapia & prawn culture tanks feeding two full-bay staggered DWC lettuce, greens & herb rafts with swirl clarifier skid, air blower, evaporative cooling exhaust, and overhead LED supplement bars.',
    archetypes: ['aquaponics-house'],
    widthM: 10,
    heightM: 6,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'aqua:raft:1',
        label: 'North DWC Lettuce & Greens Raft',
        kind: 'hydro',
        x: 3.5,
        y: 1.0,
        widthM: 5.75,
        depthM: 1.5,
        levels: [{ id: 'aqua:raft:1:l1', label: 'Raft surface', elevationM: 0.22 }],
        vessel: { medium: 'aquaponic-raft', regimenId: 'aquaponic-biofilter', salinityPpt: 0 },
      },
      {
        id: 'aqua:raft:2',
        label: 'South DWC Basil & Culinary Herb Raft',
        kind: 'hydro',
        x: 3.5,
        y: 3.25,
        widthM: 5.75,
        depthM: 1.5,
        levels: [{ id: 'aqua:raft:2:l1', label: 'Raft surface', elevationM: 0.22 }],
        vessel: { medium: 'aquaponic-raft', regimenId: 'aquaponic-biofilter', salinityPpt: 0 },
      },
    ],
    instances: [
      {
        id: 'aqua:tank:1', slug: 'fish-tank', x: 0.75, y: 0.75, widthM: 1.4, depthM: 1.4, mount: { kind: 'floor' },
        config: { variantId: 'tank-round-ras-1200', reservoirL: 1200, waterTempC: 26, salinityPpt: 0, targetDoMgL: 6.5, targetPh: 7.1, feedingRatePctBw: 3 },
      },
      {
        id: 'aqua:tank:2', slug: 'fish-tank', x: 0.75, y: 3.85, widthM: 1.4, depthM: 1.4, mount: { kind: 'floor' },
        config: { variantId: 'tank-round-ras-1200', reservoirL: 1200, waterTempC: 26, salinityPpt: 0, targetDoMgL: 6.5, targetPh: 7.1, feedingRatePctBw: 3 },
      },
      { id: 'aqua:raft:1:struct', slug: 'hydro-raft', x: 3.5, y: 1.0, widthM: 5.75, depthM: 1.5, mount: { kind: 'floor' } },
      { id: 'aqua:raft:2:struct', slug: 'hydro-raft', x: 3.5, y: 3.25, widthM: 5.75, depthM: 1.5, mount: { kind: 'floor' } },
      { id: 'aqua:drum:1', slug: 'drum-filter', x: 0.75, y: 2.55, widthM: 1.25, depthM: 0.85, mount: { kind: 'floor' } },
      { id: 'aqua:blower:1', slug: 'air-blower', x: 2.35, y: 2.65, widthM: 0.75, depthM: 0.55, mount: { kind: 'floor' } },
      { id: 'aqua:nursery:se', slug: 'seedling-tray', x: 8.25, y: 5.05, widthM: 1.0, depthM: 0.55, mount: { kind: 'floor' } },
      { id: 'aqua:crates:sw', slug: 'crate-stack', x: 2.5, y: 5.05, widthM: 0.75, depthM: 0.65, mount: { kind: 'floor' } },
      { id: 'aqua:exhaust:w', slug: 'exhaust-fan', x: 0.05, y: 2.65, widthM: 0.45, depthM: 0.45, mount: { kind: 'environment', elevationM: 2.05 }, config: { variantId: 'fan-louver-exhaust', cfm: 1200, exhaustRouting: 'outdoor' } },
      { id: 'aqua:led:1a', slug: 'grow-light', x: 3.85, y: 1.35, widthM: 2.25, depthM: 0.8, mount: { kind: 'environment', elevationM: 2.0 }, config: { variantId: 'led-strip-rack', watts: 210, photoperiodH: 16 } },
      { id: 'aqua:led:1b', slug: 'grow-light', x: 6.65, y: 1.35, widthM: 2.25, depthM: 0.8, mount: { kind: 'environment', elevationM: 2.0 }, config: { variantId: 'led-strip-rack', watts: 210, photoperiodH: 16 } },
      { id: 'aqua:led:2a', slug: 'grow-light', x: 3.85, y: 3.6, widthM: 2.25, depthM: 0.8, mount: { kind: 'environment', elevationM: 2.0 }, config: { variantId: 'led-strip-rack', watts: 210, photoperiodH: 16 } },
      { id: 'aqua:led:2b', slug: 'grow-light', x: 6.65, y: 3.6, widthM: 2.25, depthM: 0.8, mount: { kind: 'environment', elevationM: 2.0 }, config: { variantId: 'led-strip-rack', watts: 210, photoperiodH: 16 } },
      { id: 'aqua:fan:n', slug: 'clip-fan', x: 6.2, y: 2.85, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.38 }, config: { variantId: 'fan-wall-circulator', cfm: 650 } },
      { id: 'aqua:hub:n', slug: 'sensor-node', x: 3.1, y: 0.15, widthM: 0.25, depthM: 0.25, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub', dayTempC: 27, nightTempC: 20, targetRhPct: 70 } },
    ],
    targets: [
      {
        growingSpaceId: 'aqua:raft:1',
        levelId: 'aqua:raft:1:l1',
        planting: {
          ...block('Lettuce', 14, 4, 24, 9),
          ...block('Arugula', 25, 4, 30, 9),
          ...block('Spinach', 31, 4, 36, 9),
        },
        plantedAtDaysAgo: 34,
      },
      {
        growingSpaceId: 'aqua:raft:2',
        levelId: 'aqua:raft:2:l1',
        planting: {
          ...block('Basil', 14, 13, 24, 18),
          ...block('Mint', 25, 13, 30, 18),
          ...block('Parsley', 31, 13, 36, 18),
        },
        plantedAtDaysAgo: 42,
      },
    ],
  },
  {
    id: 'aquaculture-pond-layout',
    name: 'Lined Outdoor Aquaculture Pond',
    description: 'Solar-coupled HDPE-lined aquaculture pond with paddlewheel aerator, Monk Drain, bird-netting posts, floating treatment rafts, compacted gravel service dike, rainwater cistern, and East bankside riparian fertigation beds.',
    archetypes: ['aquaculture-pond'],
    widthM: 16,
    heightM: 10,
    ground: {
      ...bed('path-gravel', 4, 4, 46, 6),
      ...bed('path-gravel', 4, 31, 46, 33),
      ...bed('path-gravel', 4, 7, 6, 30),
      ...bed('path-gravel', 45, 7, 46, 30),
      ...bed('pond', 8, 8, 43, 29),
      ...bed('raised-bed', 49, 6, 58, 13),
      ...bed('inground-bed', 49, 19, 58, 28),
      ...bed('fruit-tree', 1, 1, 3, 3),
      ...bed('fruit-tree', 54, 33, 58, 37),
      ...bed('ibc-tote', 58, 2, 61, 5),
      ...bed('crate-stack', 1, 10, 3, 12),
      ...bed('beehive', 1, 34, 3, 36),
    },
    planting: {
      ...block('Tomato', 50, 7, 53, 12),
      ...block('Pepper', 54, 7, 56, 12),
      ...block('Basil', 57, 7, 57, 10),
      ...block('Marigold', 57, 11, 57, 12),
      ...block('Zucchini', 50, 20, 52, 27),
      ...block('Bush Bean', 53, 20, 55, 27),
      ...block('Borage', 56, 20, 57, 23),
      ...block('Sunflower', 56, 24, 57, 27),
    },
    plantedAtDaysAgo: {
      Tomato: 58, Pepper: 55, Basil: 42, Marigold: 48,
      Zucchini: 46, 'Bush Bean': 40, Borage: 45, Sunflower: 62,
    },
    growingSpaces: [
      {
        id: 'pond:raft:north',
        label: 'North Floating Treatment Island',
        kind: 'hydro',
        x: 2.75,
        y: 2.5,
        widthM: 2.5,
        depthM: 1.0,
        levels: [{ id: 'pond:raft:north:l1', label: 'Raft surface', elevationM: 0.14 }],
        vessel: { medium: 'aquaponic-raft', regimenId: 'aquaponic-biofilter', salinityPpt: 0 },
      },
      {
        id: 'pond:raft:south',
        label: 'South Floating Bio-Filter Island',
        kind: 'hydro',
        x: 7.75,
        y: 5.75,
        widthM: 2.5,
        depthM: 1.0,
        levels: [{ id: 'pond:raft:south:l1', label: 'Raft surface', elevationM: 0.14 }],
        vessel: { medium: 'aquaponic-raft', regimenId: 'aquaponic-biofilter', salinityPpt: 0 },
      },
    ],
    instances: [
      { id: 'pond:aerator:1', slug: 'paddlewheel-aerator', x: 5.5, y: 4.25, widthM: 1.5, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'pond:raft:north:struct', slug: 'hydro-raft', x: 2.75, y: 2.5, widthM: 2.5, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'pond:raft:south:struct', slug: 'hydro-raft', x: 7.75, y: 5.75, widthM: 2.5, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'pond:sensor:1', slug: 'sensor-node', x: 11.75, y: 3.0, widthM: 0.3, depthM: 0.3, mount: { kind: 'floor' } },
    ],
    targets: [
      {
        growingSpaceId: 'pond:raft:north',
        levelId: 'pond:raft:north:l1',
        planting: {
          ...block('Basil', 11, 10, 15, 13),
          ...block('Lettuce', 16, 10, 20, 13),
        },
        plantedAtDaysAgo: 38,
      },
      {
        growingSpaceId: 'pond:raft:south',
        levelId: 'pond:raft:south:l1',
        planting: {
          ...block('Mint', 31, 23, 35, 26),
          ...block('Swiss Chard', 36, 23, 40, 26),
        },
        plantedAtDaysAgo: 44,
      },
    ],
  },
  {
    id: 'garage-lung-room',
    name: 'Garage Lung Room + 4×4 Tent Bay',
    description: 'Concrete-slab garage hosting an enterable 4×4 grow tent, lung-room dehumidifier, mini-split, and potting bench.',
    archetypes: ['garage'],
    widthM: 6,
    heightM: 5,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'garage:bench:1',
        label: 'Propagation Bench',
        kind: 'bench',
        x: 3.5,
        y: 1.25,
        widthM: 1.5,
        depthM: 0.75,
        levels: [{ id: 'garage:bench:1:l1', label: 'Bench top', elevationM: 0.6 }],
      },
    ],
    instances: [
      { id: 'garage:tent:1', slug: 'grow-tent', x: 0.75, y: 0.75, widthM: 1.25, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'garage:dehum:1', slug: 'dehumidifier', x: 2.5, y: 0.75, widthM: 0.6, depthM: 0.6, mount: { kind: 'floor' }, config: { variantId: 'dehum-compact-floor', targetRhPct: 52 } },
      { id: 'garage:bench:1:struct', slug: 'grow-bench', x: 3.5, y: 1.25, widthM: 1.5, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'garage:hvac:1', slug: 'hvac-unit', x: 4.5, y: 0.25, widthM: 1, depthM: 0.4, mount: { kind: 'environment', elevationM: 2.0 }, config: { variantId: 'hvac-mini-split-12k', dayTempC: 21, nightTempC: 19 } },
    ],
    targets: [
      { growingSpaceId: 'garage:bench:1', levelId: 'garage:bench:1:l1', planting: block('Basil', 14, 5, 19, 7) },
    ],
  },
  {
    id: 'mushroom-fruiting-house',
    name: 'Dutch-Rack Mushroom Fruiting House',
    description: 'Insulated 94% RH fruiting room with four full-tier Dutch mushroom racks flanking a wide central fruiting aisle, centrifugal fogger, PVC laminar manifold, and wall-mounted exhaust/VPD controls.',
    archetypes: ['mushroom-house'],
    widthM: 8,
    heightM: 5,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'mush:rack:nw',
        label: 'NW Dutch Rack',
        kind: 'rack',
        x: 0.5,
        y: 0.25,
        widthM: 2.75,
        depthM: 1.0,
        levels: levelSet('mush:rack:nw'),
        vessel: { medium: 'substrate-block' },
      },
      {
        id: 'mush:rack:sw',
        label: 'SW Dutch Rack',
        kind: 'rack',
        x: 0.5,
        y: 3.75,
        widthM: 2.75,
        depthM: 1.0,
        levels: levelSet('mush:rack:sw'),
        vessel: { medium: 'substrate-block' },
      },
      {
        id: 'mush:rack:ne',
        label: 'NE Dutch Rack',
        kind: 'rack',
        x: 4.75,
        y: 0.25,
        widthM: 2.75,
        depthM: 1.0,
        levels: levelSet('mush:rack:ne'),
        vessel: { medium: 'substrate-block' },
      },
      {
        id: 'mush:rack:se',
        label: 'SE Dutch Rack',
        kind: 'rack',
        x: 4.75,
        y: 3.75,
        widthM: 2.75,
        depthM: 1.0,
        levels: levelSet('mush:rack:se'),
        vessel: { medium: 'substrate-block' },
      },
    ],
    instances: [
      { id: 'mush:rack:nw:struct', slug: 'plant-rack', x: 0.5, y: 0.25, widthM: 2.75, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'mush:rack:sw:struct', slug: 'plant-rack', x: 0.5, y: 3.75, widthM: 2.75, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'mush:rack:ne:struct', slug: 'plant-rack', x: 4.75, y: 0.25, widthM: 2.75, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'mush:rack:se:struct', slug: 'plant-rack', x: 4.75, y: 3.75, widthM: 2.75, depthM: 1.0, mount: { kind: 'floor' } },
      { id: 'mush:fogger:1', slug: 'humidifier', x: 7.05, y: 2.15, widthM: 0.65, depthM: 0.65, mount: { kind: 'floor' }, config: { variantId: 'humidifier-fogger', targetRhPct: 94 } },
      { id: 'mush:crates:1', slug: 'crate-stack', x: 6.95, y: 1.35, widthM: 0.75, depthM: 0.65, mount: { kind: 'floor' } },
      { id: 'mush:exhaust:1', slug: 'exhaust-fan', x: 6.4, y: 0.05, widthM: 0.55, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.3 }, config: { variantId: 'fan-inline-duct-6', exhaustRouting: 'outdoor' } },
      { id: 'mush:fan:west', slug: 'clip-fan', x: 0.05, y: 1.65, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.85 }, config: { variantId: 'fan-wall-circulator' } },
      { id: 'mush:fan:east', slug: 'clip-fan', x: 7.65, y: 3.15, widthM: 0.3, depthM: 0.3, mount: { kind: 'environment', elevationM: 1.85 }, config: { variantId: 'fan-wall-circulator' } },
      { id: 'mush:sensor:1', slug: 'sensor-node', x: 7.75, y: 2.85, widthM: 0.18, depthM: 0.18, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub' } },
    ],
    targets: [
      { growingSpaceId: 'mush:rack:nw', levelId: 'mush:rack:nw:level:1', planting: { ...row('Oyster Mushroom', 2, 1, 12), ...row('Oyster Mushroom', 2, 3, 12) } },
      { growingSpaceId: 'mush:rack:nw', levelId: 'mush:rack:nw:level:2', planting: { ...row('Shiitake', 2, 2, 12), ...row('Shiitake', 2, 4, 12) } },
      { growingSpaceId: 'mush:rack:nw', levelId: 'mush:rack:nw:level:3', planting: { ...row('Oyster Mushroom', 2, 1, 12), ...row('Oyster Mushroom', 2, 3, 12) } },
      { growingSpaceId: 'mush:rack:nw', levelId: 'mush:rack:nw:level:4', planting: { ...row('Shiitake', 2, 2, 12), ...row('Shiitake', 2, 4, 12) } },
      { growingSpaceId: 'mush:rack:sw', levelId: 'mush:rack:sw:level:1', planting: { ...row('Shiitake', 2, 15, 12), ...row('Shiitake', 2, 17, 12) } },
      { growingSpaceId: 'mush:rack:sw', levelId: 'mush:rack:sw:level:2', planting: { ...row('Oyster Mushroom', 2, 16, 12), ...row('Oyster Mushroom', 2, 18, 12) } },
      { growingSpaceId: 'mush:rack:sw', levelId: 'mush:rack:sw:level:3', planting: { ...row('Shiitake', 2, 15, 12), ...row('Shiitake', 2, 17, 12) } },
      { growingSpaceId: 'mush:rack:sw', levelId: 'mush:rack:sw:level:4', planting: { ...row('Oyster Mushroom', 2, 16, 12), ...row('Oyster Mushroom', 2, 18, 12) } },
      { growingSpaceId: 'mush:rack:ne', levelId: 'mush:rack:ne:level:1', planting: { ...row('Button Mushroom', 19, 1, 29), ...row('Button Mushroom', 19, 3, 29) } },
      { growingSpaceId: 'mush:rack:ne', levelId: 'mush:rack:ne:level:2', planting: { ...row('Oyster Mushroom', 19, 2, 29), ...row('Oyster Mushroom', 19, 4, 29) } },
      { growingSpaceId: 'mush:rack:ne', levelId: 'mush:rack:ne:level:3', planting: { ...row('Button Mushroom', 19, 1, 29), ...row('Button Mushroom', 19, 3, 29) } },
      { growingSpaceId: 'mush:rack:ne', levelId: 'mush:rack:ne:level:4', planting: { ...row('Oyster Mushroom', 19, 2, 29), ...row('Oyster Mushroom', 19, 4, 29) } },
      { growingSpaceId: 'mush:rack:se', levelId: 'mush:rack:se:level:1', planting: { ...row('Oyster Mushroom', 19, 15, 29), ...row('Oyster Mushroom', 19, 17, 29) } },
      { growingSpaceId: 'mush:rack:se', levelId: 'mush:rack:se:level:2', planting: { ...row('Button Mushroom', 19, 16, 29), ...row('Button Mushroom', 19, 18, 29) } },
      { growingSpaceId: 'mush:rack:se', levelId: 'mush:rack:se:level:3', planting: { ...row('Oyster Mushroom', 19, 15, 29), ...row('Oyster Mushroom', 19, 17, 29) } },
      { growingSpaceId: 'mush:rack:se', levelId: 'mush:rack:se:level:4', planting: { ...row('Button Mushroom', 19, 16, 29), ...row('Button Mushroom', 19, 18, 29) } },
    ],
  },
  {
    id: 'shade-house-nursery',
    name: '50% Shade-Cloth Medicinal Nursery',
    description: 'Four commercial wire-mesh medicinal herb benches under 50% knitted HDPE shade cloth — mist propagation, apothecary stock, hardening-off, and plug-flat succession with intermittent misting and VPD monitoring.',
    archetypes: ['shade-house'],
    widthM: 10,
    heightM: 6,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'shade:bench:nw',
        label: 'NW Mist Propagation Bench',
        kind: 'bench',
        x: 1.0,
        y: 1.0,
        widthM: 2.75,
        depthM: 1.25,
        levels: [{ id: 'shade:bench:nw:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'peat-soil', regimenId: 'organic-dry-amendments', training: 'pruned', volumeL: 4, drybackPct: 12 },
      },
      {
        id: 'shade:bench:ne',
        label: 'NE Flowering Apothecary Bench',
        kind: 'bench',
        x: 6.0,
        y: 1.0,
        widthM: 2.75,
        depthM: 1.25,
        levels: [{ id: 'shade:bench:ne:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'living-soil', regimenId: 'living-soil-knf', training: 'none', volumeL: 12, drybackPct: 14 },
      },
      {
        id: 'shade:bench:sw',
        label: 'SW Hardening-Off Bench',
        kind: 'bench',
        x: 1.0,
        y: 3.25,
        widthM: 2.75,
        depthM: 1.25,
        levels: [{ id: 'shade:bench:sw:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'living-soil', regimenId: 'organic-dry-amendments', training: 'none', volumeL: 8, drybackPct: 16 },
      },
      {
        id: 'shade:bench:se',
        label: 'SE Succession Plug Bench',
        kind: 'bench',
        x: 6.0,
        y: 3.25,
        widthM: 2.75,
        depthM: 1.25,
        levels: [{ id: 'shade:bench:se:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'peat-soil', regimenId: 'organic-dry-amendments', training: 'none', volumeL: 4, drybackPct: 14 },
      },
    ],
    instances: [
      { id: 'shade:bench:nw:struct', slug: 'grow-bench', x: 1.0, y: 1.0, widthM: 2.75, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'shade:bench:ne:struct', slug: 'grow-bench', x: 6.0, y: 1.0, widthM: 2.75, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'shade:bench:sw:struct', slug: 'grow-bench', x: 1.0, y: 3.25, widthM: 2.75, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'shade:bench:se:struct', slug: 'grow-bench', x: 6.0, y: 3.25, widthM: 2.75, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'shade:mist:1', slug: 'humidifier', x: 0.25, y: 1.25, widthM: 0.5, depthM: 0.5, mount: { kind: 'floor' }, config: { variantId: 'humidifier-ultrasonic', watts: 65, litresPerDay: 18, targetRhPct: 78 } },
      { id: 'shade:tap:nw', slug: 'water-tap', x: 0.25, y: 0.25, widthM: 0.25, depthM: 0.25, mount: { kind: 'floor' } },
      { id: 'shade:trays:se', slug: 'seedling-tray', x: 9.1, y: 3.5, widthM: 0.6, depthM: 0.3, mount: { kind: 'floor' } },
      { id: 'shade:crates:sw', slug: 'crate-stack', x: 0.25, y: 4.85, widthM: 0.75, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'shade:hub:1', slug: 'sensor-node', x: 4.1, y: 0.2, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 1.5 }, config: { variantId: 'controller-vpd-hub', dayTempC: 27, nightTempC: 16, targetRhPct: 62, targetVpdKPa: 1.1 } },
      { id: 'shade:probe:mist', slug: 'sensor-node', x: 2.25, y: 1.5, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 0.85 }, config: { variantId: 'sensor-canopy-probe' } },
    ],
    targets: [
      {
        growingSpaceId: 'shade:bench:nw',
        levelId: 'shade:bench:nw:l1',
        planting: {
          ...block('English Lavender', 4, 4, 7, 8),
          ...block('Lemon Balm', 8, 4, 10, 8),
          ...block('Holy Basil (Tulsi)', 11, 4, 14, 8),
        },
        plantedAtDaysAgo: 46,
      },
      {
        growingSpaceId: 'shade:bench:ne',
        levelId: 'shade:bench:ne:l1',
        planting: {
          ...block('German Chamomile', 24, 4, 27, 8),
          ...block('Pot Marigold (Calendula)', 28, 4, 30, 8),
          ...block('Purple Coneflower', 31, 4, 34, 8),
        },
        plantedAtDaysAgo: 58,
      },
      {
        growingSpaceId: 'shade:bench:sw',
        levelId: 'shade:bench:sw:l1',
        planting: {
          ...block('Valerian', 4, 13, 7, 17),
          ...block('Lemon Balm', 8, 13, 10, 17),
          ...block('Purple Coneflower', 11, 13, 14, 17),
        },
        plantedAtDaysAgo: 68,
      },
      {
        growingSpaceId: 'shade:bench:se',
        levelId: 'shade:bench:se:l1',
        planting: {
          ...block('German Chamomile', 24, 13, 27, 17),
          ...block('Pot Marigold (Calendula)', 28, 13, 30, 17),
          ...block('Holy Basil (Tulsi)', 31, 13, 34, 17),
        },
        plantedAtDaysAgo: 24,
      },
    ],
  },
  {
    id: 'passive-solar-beds',
    name: 'Passive Solar Thermal-Wall Beds',
    description: 'Deep thermal-mass north masonry wall + black water barrels backing two full-width four-season beds: warm-microzone trellised tomatoes/peppers/chard north and cold-hardy winter greens south.',
    archetypes: ['passive-solar-greenhouse'],
    widthM: 10,
    heightM: 5,
    ground: {},
    planting: {},
    growingSpaces: [
      {
        id: 'solar:bed:north',
        label: 'North Thermal Bed',
        kind: 'bed',
        x: 2.0,
        y: 0.75,
        widthM: 6.0,
        depthM: 1.25,
        levels: [{ id: 'solar:bed:north:l1', label: 'Bed surface', elevationM: 0 }],
        vessel: { medium: 'living-soil', regimenId: 'living-soil-knf', training: 'trellis', drybackPct: 10 },
      },
      {
        id: 'solar:bed:south',
        label: 'South Glazed Bed',
        kind: 'bed',
        x: 2.0,
        y: 3.0,
        widthM: 6.0,
        depthM: 1.25,
        levels: [{ id: 'solar:bed:south:l1', label: 'Bed surface', elevationM: 0 }],
        vessel: { medium: 'living-soil', regimenId: 'living-soil-knf', training: 'none', drybackPct: 8 },
      },
    ],
    instances: [
      { id: 'solar:bed:north:struct', slug: 'inground-bed', x: 2.0, y: 0.75, widthM: 6.0, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'solar:bed:south:struct', slug: 'inground-bed', x: 2.0, y: 3.0, widthM: 6.0, depthM: 1.25, mount: { kind: 'floor' } },
      { id: 'solar:barrel:1', slug: 'rain-barrel', x: 8.5, y: 0.75, widthM: 0.75, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'solar:barrel:2', slug: 'rain-barrel', x: 8.5, y: 1.65, widthM: 0.75, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'solar:heater:frostguard', slug: 'heater-unit', x: 8.5, y: 3.3, widthM: 0.55, depthM: 0.45, mount: { kind: 'floor' }, config: { variantId: 'heater-ceramic-1500', heatingKw: 1.5, nightTempC: 4 } },
      { id: 'solar:fan:destrat', slug: 'clip-fan', x: 9.4, y: 0.4, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.2 }, config: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 } },
      { id: 'solar:exhaust:chinook', slug: 'exhaust-fan', x: 9.4, y: 2.1, widthM: 0.5, depthM: 0.4, mount: { kind: 'environment', elevationM: 2.3 }, config: { variantId: 'fan-louver-exhaust', cfm: 900, exhaustRouting: 'outdoor', dayTempC: 25 } },
      { id: 'solar:hub:1', slug: 'sensor-node', x: 1.4, y: 0.35, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub', dayTempC: 22, nightTempC: 6, targetRhPct: 70 } },
      { id: 'solar:probe:bed', slug: 'sensor-node', x: 5.0, y: 3.6, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 0.25 }, config: { variantId: 'sensor-canopy-probe' } },
    ],
    targets: [
      {
        growingSpaceId: 'solar:bed:north',
        levelId: 'solar:bed:north:l1',
        planting: {
          ...block('Tomato', 8, 3, 15, 6),
          ...block('Pepper', 16, 3, 20, 6),
          ...block('Swiss Chard', 21, 3, 25, 6),
          ...block('Basil', 26, 3, 28, 6),
          ...block('Parsley', 29, 3, 31, 6),
          ...row('Marigold', 8, 7, 31),
        },
        plantedAtDaysAgo: 48,
      },
      {
        growingSpaceId: 'solar:bed:south',
        levelId: 'solar:bed:south:l1',
        planting: {
          ...block('Spinach', 8, 12, 13, 16),
          ...block('Kale', 14, 12, 19, 16),
          ...block('Lettuce', 20, 12, 25, 16),
          ...block('Arugula', 26, 12, 28, 16),
          ...block('Radish', 29, 12, 31, 16),
        },
        plantedAtDaysAgo: 32,
      },
    ],
  },
  {
    id: 'urban-terrace-containers',
    name: 'Rooftop Container & Fabric-Pot Deck',
    description: 'Pedestal-paver urban rooftop terrace with four trellised breathable fabric pots, rooftop cold-frame portal, twin culinary herb & salad benches, 200 L rainwater barrel, and clear south door landing.',
    archetypes: ['urban-terrace'],
    widthM: 6,
    heightM: 4,
    ground: {
      ...bed('trellis', 2, 1, 9, 1),
      ...bed('fabric-pot', 2, 2, 3, 3),
      ...bed('fabric-pot', 5, 2, 6, 3),
      ...bed('fabric-pot', 8, 2, 9, 3),
      ...bed('fabric-pot', 11, 2, 12, 3),
      ...bed('cold-frame', 15, 2, 19, 4),
    },
    planting: {
      ...block('Tomato', 2, 2, 3, 3),
      ...block('Tomato', 5, 2, 6, 3),
      ...block('Pepper', 8, 2, 9, 3),
      ...block('Basil', 11, 2, 12, 3),
    },
    plantedAtDaysAgo: { Tomato: 54, Pepper: 52, Basil: 40 },
    growingSpaces: [
      {
        id: 'terrace:bench:herb',
        label: 'West Culinary Herb Bench',
        kind: 'bench',
        x: 0.5,
        y: 2.0,
        widthM: 1.5,
        depthM: 0.75,
        levels: [{ id: 'terrace:bench:herb:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'peat-soil', volumeL: 14, regimenId: 'organic-dry-amendments', training: 'pruned', drybackPct: 20 },
      },
      {
        id: 'terrace:bench:salad',
        label: 'East Salad & Pollinator Bench',
        kind: 'bench',
        x: 3.75,
        y: 2.0,
        widthM: 1.5,
        depthM: 0.75,
        levels: [{ id: 'terrace:bench:salad:l1', label: 'Bench top', elevationM: 0.6 }],
        vessel: { medium: 'living-soil', volumeL: 16, regimenId: 'living-soil-knf', training: 'none', drybackPct: 20 },
      },
    ],
    instances: [
      { id: 'terrace:bench:herb:struct', slug: 'grow-bench', x: 0.5, y: 2.0, widthM: 1.5, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'terrace:bench:salad:struct', slug: 'grow-bench', x: 3.75, y: 2.0, widthM: 1.5, depthM: 0.75, mount: { kind: 'floor' } },
      { id: 'terrace:barrel:ne', slug: 'rain-barrel', x: 5.05, y: 0.55, widthM: 0.7, depthM: 0.7, mount: { kind: 'floor' } },
      { id: 'terrace:tap:n', slug: 'water-tap', x: 0.25, y: 1.35, widthM: 0.25, depthM: 0.25, mount: { kind: 'floor' } },
      { id: 'terrace:hub:w', slug: 'sensor-node', x: 0.18, y: 2.2, widthM: 0.18, depthM: 0.18, mount: { kind: 'environment', elevationM: 1.05 }, config: { variantId: 'controller-vpd-hub', dayTempC: 27, nightTempC: 20, targetRhPct: 58 } },
      { id: 'terrace:probe:pot', slug: 'sensor-node', x: 0.75, y: 0.75, widthM: 0.18, depthM: 0.18, mount: { kind: 'environment', elevationM: 0.55 }, config: { variantId: 'sensor-canopy-probe' } },
    ],
    targets: [
      {
        growingSpaceId: 'terrace:bench:herb',
        levelId: 'terrace:bench:herb:l1',
        planting: {
          ...block('Mint', 2, 8, 3, 10),
          '4,8': 'Rosemary', '4,9': 'Rosemary', '4,10': 'Thyme',
          '5,8': 'Oregano', '5,9': 'Chives', '5,10': 'Chives',
          ...block('Parsley', 6, 8, 6, 10),
          ...block('Cilantro', 7, 8, 7, 10),
        },
        plantedAtDaysAgo: 48,
      },
      {
        growingSpaceId: 'terrace:bench:salad',
        levelId: 'terrace:bench:salad:l1',
        planting: {
          ...block('Lettuce', 15, 8, 16, 10),
          ...block('Strawberry', 17, 8, 18, 10),
          '19,8': 'Marigold', '19,9': 'Marigold', '19,10': 'Nasturtium',
          '20,8': 'Nasturtium', '20,9': 'Marigold', '20,10': 'Nasturtium',
        },
        plantedAtDaysAgo: 38,
      },
    ],
  },
  {
    id: 'orchard-food-forest-guild',
    name: 'Four-Strata Foothills Food Forest Orchard',
    description: 'Four semi-dwarf apple canopy guilds over an isolated acidified blueberry raised bed, trellised raspberry canes, strawberry carpet, contour woodchip swales, N-fixing & medicinal herb guilds, west Chinook windbreak, and apiary.',
    archetypes: ['orchard-food-forest'],
    widthM: 24,
    heightM: 16,
    ground: {
      // Stratum 1: Overstory fruit-tree canopy guilds across mid-slope thermal belt
      ...bed('fruit-tree', 8, 6, 19, 17),
      ...bed('fruit-tree', 32, 6, 43, 17),
      ...bed('fruit-tree', 56, 6, 67, 17),
      ...bed('fruit-tree', 78, 6, 87, 15),
      // Contour woodchip swale paths
      ...bed('path-woodchip', 7, 19, 87, 20),
      ...bed('path-woodchip', 7, 32, 87, 33),
      ...bed('path-woodchip', 7, 48, 84, 49),
      ...bed('path-woodchip', 23, 21, 24, 47),
      ...bed('path-woodchip', 53, 21, 54, 47),
      // Stratum 2: Berry shrub understory (West isolated acid cedar bed + central & East trellised canes)
      ...bed('raised-bed', 8, 22, 21, 29),
      ...bed('inground-bed', 26, 22, 51, 29),
      ...bed('trellis', 56, 22, 84, 22),
      ...bed('inground-bed', 56, 23, 84, 29),
      // Stratum 3: South swale berm N-fixing & medicinal herbaceous guilds
      ...bed('inground-bed', 8, 36, 45, 45),
      ...bed('inground-bed', 49, 36, 84, 45),
      // Stratum 4: West Chinook xeric windbreak & South contour cover strip
      ...bed('inground-bed', 2, 6, 5, 52),
      ...bed('inground-bed', 8, 52, 78, 57),
      // Permeable south fence (cold-air katabatic drainage) + support infrastructure
      ...bed('picket-fence', 4, 61, 42, 61),
      ...bed('picket-fence', 50, 61, 91, 61),
      ...bed('compost-bin', 88, 2, 93, 5),
      ...bed('ibc-tote', 90, 17, 93, 20),
      ...bed('beehive', 88, 44, 91, 47),
      ...bed('crate-stack', 88, 52, 91, 55),
      '88,20': 'water-tap',
    },
    planting: {
      // West acidified raised bed (pH 5.0 Blueberry pocket + Garlic pest border)
      ...block('Blueberry', 9, 23, 19, 27),
      ...row('Garlic', 9, 28, 20),
      // Central berry bed (Raspberry canes + Strawberry living carpet + Chives)
      ...block('Raspberry', 27, 23, 38, 25),
      ...block('Strawberry', 27, 26, 50, 28),
      ...block('Chives', 39, 23, 50, 25),
      // East trellised cane row + Strawberry carpet
      ...block('Raspberry', 57, 24, 83, 26),
      ...block('Strawberry', 57, 27, 83, 28),
      // West swale N-fixing & dynamic accumulator guild
      ...block('Crimson Clover', 9, 37, 22, 44),
      ...block('Borage', 23, 37, 32, 44),
      ...block('Valerian', 33, 37, 38, 44),
      ...block('Lemon Balm', 39, 37, 44, 44),
      // East swale medicinal & pollinator guild
      ...block('Purple Coneflower', 50, 37, 60, 44),
      ...block('German Chamomile', 61, 37, 70, 44),
      ...block('Pot Marigold (Calendula)', 71, 37, 78, 44),
      ...block('Nasturtium', 79, 37, 83, 44),
      // West Chinook xeric windbreak berm
      ...block('English Lavender', 3, 7, 4, 20),
      ...block('Sage', 3, 21, 4, 30),
      ...block('Thyme', 3, 31, 4, 38),
      ...block('Oregano', 3, 39, 4, 45),
      ...block('Sunflower', 3, 46, 4, 51),
      // South contour cover-crop & pollinator strip
      ...block('Winter Rye', 9, 53, 36, 56),
      ...block('Crimson Clover', 37, 53, 58, 56),
      ...block('Pot Marigold (Calendula)', 59, 53, 68, 56),
      ...block('Sunflower', 69, 53, 77, 56),
    },
    plantedAtDaysAgo: {
      Blueberry: 140, Raspberry: 120, Strawberry: 95, Garlic: 110, Chives: 90,
      'Crimson Clover': 55, Borage: 48, Valerian: 95, 'Lemon Balm': 82,
      'Purple Coneflower': 92, 'German Chamomile': 52, 'Pot Marigold (Calendula)': 46,
      Nasturtium: 44, 'English Lavender': 120, Sage: 110, Thyme: 105, Oregano: 100,
      Sunflower: 65, 'Winter Rye': 90,
    },
  },
  {
    id: 'houseplant-cabinet-shelf',
    name: 'Illuminated Houseplant Glass Cabinet & Rack',
    description: 'Four-tier illuminated botanical vitrine displaying Calathea, Philodendron, Golden Pothos, Moth Orchid, Monstera Deliciosa, and Jade Succulent under slim LED strips, paired with a sunlit SE floor Fiddle-Leaf Fig and mineral-free wick humidifier.',
    archetypes: ['houseplant-zone'],
    widthM: 2.5,
    heightM: 1.5,
    ground: {
      ...bed('fabric-pot', 8, 3, 9, 4),
    },
    planting: {
      ...block('Fiddle-Leaf Fig', 8, 3, 9, 4),
    },
    plantedAtDaysAgo: { 'Fiddle-Leaf Fig': 195 },
    growingSpaces: [
      {
        id: 'hp:shelf:1',
        label: 'Botanical Display Vitrine',
        kind: 'rack',
        x: 0.5,
        y: 0.25,
        widthM: 1.5,
        depthM: 0.5,
        levels: levelSet('hp:shelf:1'),
        vessel: { medium: 'aroid-bark', regimenId: 'living-soil-knf', volumeL: 4 },
      },
    ],
    instances: [
      { id: 'hp:shelf:1:struct', slug: 'plant-rack', x: 0.5, y: 0.25, widthM: 1.5, depthM: 0.5, mount: { kind: 'floor' } },
      { id: 'hp:hum:1', slug: 'humidifier', x: 0.05, y: 0.25, widthM: 0.4, depthM: 0.4, mount: { kind: 'floor' }, config: { variantId: 'humidifier-wick', watts: 40, litresPerDay: 12, targetRhPct: 70 } },
      { id: 'hp:led:1', slug: 'grow-light', x: 0.5, y: 0.25, widthM: 1.5, depthM: 0.25, mount: { kind: 'growing-level', growingSpaceId: 'hp:shelf:1', levelId: 'hp:shelf:1:level:1' }, config: { variantId: 'led-clone-bar', watts: 24, ppfUmolS: 55, photoperiodH: 14, dimmerPct: 75 } },
      { id: 'hp:led:2', slug: 'grow-light', x: 0.5, y: 0.25, widthM: 1.5, depthM: 0.25, mount: { kind: 'growing-level', growingSpaceId: 'hp:shelf:1', levelId: 'hp:shelf:1:level:2' }, config: { variantId: 'led-clone-bar', watts: 24, ppfUmolS: 55, photoperiodH: 14, dimmerPct: 90 } },
      { id: 'hp:led:3', slug: 'grow-light', x: 0.5, y: 0.25, widthM: 1.5, depthM: 0.25, mount: { kind: 'growing-level', growingSpaceId: 'hp:shelf:1', levelId: 'hp:shelf:1:level:3' }, config: { variantId: 'led-clone-bar', watts: 24, ppfUmolS: 55, photoperiodH: 14, dimmerPct: 100 } },
      { id: 'hp:fan:1', slug: 'clip-fan', x: 0.55, y: 0.25, widthM: 0.22, depthM: 0.22, mount: { kind: 'environment', elevationM: 1.35 }, config: { variantId: 'fan-oscillating-clip', watts: 8, cfm: 90 } },
      { id: 'hp:sensor:1', slug: 'sensor-node', x: 2.1, y: 0.25, widthM: 0.18, depthM: 0.18, mount: { kind: 'environment', elevationM: 1.1 }, config: { variantId: 'controller-vpd-hub', dayTempC: 23.5, nightTempC: 19.5, targetRhPct: 70, targetVpdKPa: 0.85 } },
      { id: 'hp:probe:1', slug: 'sensor-node', x: 1.25, y: 0.45, widthM: 0.14, depthM: 0.14, mount: { kind: 'environment', elevationM: 0.85 }, config: { variantId: 'sensor-canopy-probe' } },
    ],
    targets: [
      {
        growingSpaceId: 'hp:shelf:1',
        levelId: 'hp:shelf:1:level:1',
        planting: {
          ...row('Prayer Plant (Calathea)', 2, 1, 4),
          ...row('Heartleaf Philodendron', 5, 1, 7),
        },
        plantedAtDaysAgo: 92,
      },
      {
        growingSpaceId: 'hp:shelf:1',
        levelId: 'hp:shelf:1:level:2',
        planting: {
          ...row('Golden Pothos', 2, 2, 4),
          ...row('Moth Orchid', 5, 2, 7),
        },
        plantedAtDaysAgo: 112,
      },
      {
        growingSpaceId: 'hp:shelf:1',
        levelId: 'hp:shelf:1:level:3',
        planting: {
          ...row('Monstera Deliciosa', 2, 1, 4),
          ...row('Heartleaf Philodendron', 5, 1, 6),
          '7,1': 'Moth Orchid',
        },
        plantedAtDaysAgo: 110,
      },
      {
        growingSpaceId: 'hp:shelf:1',
        levelId: 'hp:shelf:1:level:4',
        planting: {
          ...row('Monstera Deliciosa', 2, 2, 4),
          ...row('Jade Succulent', 5, 2, 7),
        },
        plantedAtDaysAgo: 142,
      },
    ],
  },
];
