import { buildPortalEnvironmentInput, extractStructurePortals } from '@/lib/structurePortals';
import { cropLibrary } from '@/data/crops';
import { templates } from '@/data/templates';
import { archetypes } from '@/creative/archetypes';
import { environmentForTemplate } from '@/lib/template-plan';
import { growingTargetKey } from '@/lib/growingTargets';
import { makeEnvironment, siteForEnvironments } from '@/lib/environment-model';
import type { ArchetypeId, BrainstormPin, Environment, EnvironmentAssetInstance, GrowingSpace, GrowingTargetPlan, PlanState, SitePlan } from '@/types';
import { ARCHETYPE_FOR_SURFACE } from '@/creative/archetypes';
import { seedPlans } from '@/data/seed';
import { buildShowcaseDemoSites } from '@/data/showcaseDemos';

const DEMO_PREFIX = 'demo:v3';
const DEMO_PIN_STAMP = '2026-12-20T00:00:00.000Z';

function makePin(
  id: string,
  xM: number,
  yM: number,
  elevationM: number,
  color: BrainstormPin['color'],
  text: string,
): BrainstormPin {
  return { id, xM, yM, elevationM, color, text, createdAt: DEMO_PIN_STAMP };
}

const FARM1_PINS: BrainstormPin[] = [
  makePin('pin:1:1', 2.25, 2.35, 1.0, 'emerald', 'Bed 1 Companion Triad — Tomato, basil & marigold suppress root-knot nematodes while drawing hoverflies and bees.'),
  makePin('pin:1:2', 6.75, 2.35, 1.0, 'rose', 'Bed 3 Rotation Watch — Tomato beside kale flags antagonist pairing; rotate Brassicas into Bed 4 next season.'),
  makePin('pin:1:3', 11.6, 3.75, 2.2, 'sky', 'Glasshouse Portal — Enterable cedar-and-glass starter house buffers spring peppers & tomatoes +5 °C overnight.'),
  makePin('pin:1:4', 15.5, 6.25, 0.9, 'amber', 'Creek Pond & Coop — Wildlife pond, beehive, rain barrel & compost bays close the plot nutrient and pollination loop.'),
];

const FARM2_PINS: BrainstormPin[] = [
  makePin('pin:2:1', 5.0, 5.5, 1.1, 'emerald', 'Zone A Brassicas — 4-year family rotation with onion & garlic border breaks clubroot inoculum cycle on clay loam.'),
  makePin('pin:2:2', 14.2, 5.5, 1.2, 'amber', 'Zone B Nightshades — High-N trellised tomatoes & peppers follow prior-year legume nitrogen fixation.'),
  makePin('pin:2:3', 17.5, 20.0, 1.0, 'sky', 'Wheat & Clover Strip — Swap winter wheat and crimson clover blocks annually for balanced C:N green manure.'),
  makePin('pin:2:4', 36.5, 21.5, 0.9, 'sky', 'SE Retention Pond — Buffers Amity clay winter drainage into gravity irrigation during dry July grain finish.'),
];

const FARM3_PINS: BrainstormPin[] = [
  makePin('pin:3:1', 12.1, 1.85, 1.4, 'emerald', '3-Bed Cedar Kitchen — North pole-bean trellis triples vertical legume yield per m² without shading south beds.'),
  makePin('pin:3:2', 2.25, 7.0, 2.0, 'sky', 'Glasshouse + Cold Frame — 4-season homestead pipeline from February winter spinach to October greenhouse peppers.'),
  makePin('pin:3:3', 15.5, 11.5, 1.3, 'amber', 'Coop to Compost Loop — Four hens supply ~60 kg/yr aged bedding compost holding raised-bed organic matter near 4.9%.'),
  makePin('pin:3:4', 11.2, 9.75, 0.9, 'emerald', 'Wildlife Pond & Hive — Marigold, borage & nasturtium pollinator guild boosts fruit set across beds and orchard.'),
];

const FARM4_PINS: BrainstormPin[] = [
  makePin('pin:4:1', 9.75, 4.25, 2.2, 'amber', 'NW Sweet Corn Block — 4×4+ wind-pollination geometry planted into terminated crimson-clover nitrogen pool.'),
  makePin('pin:4:2', 26.25, 4.25, 1.5, 'amber', 'NE Grain Wheat Block — Sentinel-2 NDVI peaks at 0.83 during May heading then drops rapidly at July dry-down.'),
  makePin('pin:4:3', 16.0, 9.25, 1.0, 'emerald', 'Cover & Sunflower Belt — Crimson clover + winter rye strips hold C:N ~22:1 while sunflowers shelter beneficials.'),
  makePin('pin:4:4', 5.25, 21.0, 2.1, 'sky', 'Protected SW Cluster — Polytunnel, glasshouse & 1,000 L IBC cistern shield melons, tomatoes & basil from summer wind.'),
  makePin('pin:4:5', 34.75, 2.0, 3.2, 'rose', 'Barn & Staging Pad — Keep hay bales and fresh manure >5 m clear of corn/wheat drip-irrigation intakes.'),
];

const OUTDOOR_FARM_PINS: Partial<Record<number, BrainstormPin[]>> = {
  1: FARM1_PINS,
  2: FARM2_PINS,
  3: FARM3_PINS,
  4: FARM4_PINS,
};

const FARM5_PINS: BrainstormPin[] = [
  makePin('pin:5:1', 0.5, 0.25, 1.15, 'emerald', 'Basil Rack Light Gap — Keep 42 W strip LEDs 22–28 cm above basil tips (~250 µmol/m²/s, 14.5 DLI); pinch nodes every 14 d.'),
  makePin('pin:5:2', 1.25, 0.88, 0.35, 'sky', 'NFT Slope & DO Drop — Hold 1:40 channel slope (2.5% grade) at 1.2 L/min, EC 1.4 / pH 5.8; cascade drop keeps DO >7.5 mg/L.'),
  makePin('pin:5:3', 0.15, 1.0, 1.15, 'amber', 'Tipburn Airflow Sweep — Cross-flow clip fans sweep 0.35 m/s across NFT lettuce crowns to sustain Ca²⁺ uptake above 14 DLI.'),
  makePin('pin:5:4', 2.0, 0.25, 0.7, 'emerald', 'Cooler Herb Microzone — Mint and chives sit closest to the passive intake flap where incoming air runs 1.5 °C cooler.'),
  makePin('pin:5:5', 1.25, 1.65, 0.45, 'rose', 'Service Apron & Exhaust — Keep this 0.75 m south entry clear for sump swaps; top 4" EC inline fan + carbon filter vents heat.'),
];

const FARM6_PINS: BrainstormPin[] = [
  makePin('pin:6:1', 5.5, 0.45, 1.65, 'sky', 'North Perimeter HVAC — Wall air handlers hold 16.5–17.5 °C to strip metabolic heat from dense fruiting blocks (~10 W/kg).'),
  makePin('pin:6:2', 12.0, 8.0, 1.55, 'amber', 'CO2 Stratification — Fungal CO₂ sinks along the floor; run low-wall exhaust plenums (6–8 ACH) so lower Oyster tiers stay <800 ppm.'),
  makePin('pin:6:3', 4.5, 4.0, 1.15, 'rose', 'Species Zone Split — Button (compost casing) and Oyster/Shiitake (sawdust blocks) prefer separate hygiene & CO₂ caps.'),
  makePin('pin:6:4', 22.8, 14.5, 1.25, 'emerald', '1,000 L RO Fogger Tank — Supplies mineral-free RO water for ultrasonic humidifiers so calcite dust never coats fruiting caps.'),
  makePin('pin:6:5', 19.5, 14.2, 0.85, 'sky', 'Cold-Chain Pack Bay — Staged harvest crates near SE exit let crews pick oysters before cap margins flatten and chill to 2 °C.'),
];

const FARM9_PINS: BrainstormPin[] = [
  makePin('pin:9:1', 8.2, 3.6, 0.75, 'sky', 'DWC Raft Finisher — 2.4×1.2 m deep-water raft buffers root temp at 20 °C (EC 1.3 / pH 5.8 / DO >7.5 mg/L) for 150 g heads.'),
  makePin('pin:9:2', 18.0, 8.25, 1.75, 'emerald', 'Vertical Airflow Slots — Each 5 m rack canyon runs 0.35 m/s horizontal micro-fans per tier to stop lettuce tipburn at 16.5 DLI.'),
  makePin('pin:9:3', 35.2, 0.45, 1.55, 'amber', '1,100 ppm CO2 Bank — East-wall cylinder manifold doses pure CO₂ during 16 h photoperiod; sealed 0.1 ACH shell curbs loss.'),
  makePin('pin:9:4', 14.5, 0.35, 2.35, 'sky', 'Commercial RTU + Dehum — Perimeter handlers strip ~45 kW LED heat + 1,250 L/d transpiration, routing condensate back to sump.'),
  makePin('pin:9:5', 35.1, 17.6, 0.95, 'emerald', '11-Day Nursery Stage — East seedling trays run 180 µmol/m²/s & 72% RH before transplanting on Mon/Wed/Fri rolling cadence.'),
];

const FARM7_PINS: BrainstormPin[] = [
  makePin('pin:gh:vents', 10.0, 7.0, 2.65, 'sky', 'Ridge Vent Drive — Hinged Venlo sashes open above 22 °C or VPD <0.45 kPa, and lock shut below 12 °C, in >45 km/h wind, or moderate/heavy rain (>0.25).'),
  makePin('pin:gh:haf', 9.0, 2.2, 2.25, 'sky', 'HAF Racetrack Loop — 8 truss-hung 650 CFM circulators (2 CFM/ft²) hold 0.35 m/s canopy flow and ΔT ≤1.1 °C.'),
  makePin('pin:gh:nft', 5.5, 4.1, 0.35, 'emerald', 'NFT Gully Slope — 1:60 fall at 0.75 L/min per channel (EC 1.3 mS/cm, pH 5.8) turns 150 g butterhead in 35 days.'),
  makePin('pin:gh:sump', 0.7, 5.8, 0.9, 'amber', '600 L Chilled Sump — Central EC/pH dosing tank holds 19.5 °C root-zone water to prevent Pythium across 8 gullies.'),
  makePin('pin:gh:highwire', 14.5, 9.5, 1.55, 'emerald', 'High-Wire Fruiting — Indeterminate tomatoes & cucumbers train to overhead wires; 24% coco dryback steers generative set.'),
  makePin('pin:gh:mist', 15.0, 11.2, 2.4, 'rose', 'High-VPD Mist Rail — Fog pulses fire above 1.65 kPa & 25 °C while keeping foliage dry before dusk to block Botrytis.'),
];

const FARM8_PINS: BrainstormPin[] = [
  makePin('pin:ht:curtain', 15.0, 0.35, 1.35, 'sky', 'Roll-Up Side Curtain — Manual crank opens 1.4 m sidewall above 22 °C to flush heat without creating tunnel dead zones.'),
  makePin('pin:ht:header', 29.2, 15.4, 0.55, 'sky', 'Filtered Drip Header — 12-psi pressure reducer + injector feeds 0.5 GPM/100 ft drip tape down all 18 in-ground beds.'),
  makePin('pin:ht:trellis', 12.0, 3.4, 1.95, 'emerald', 'Overhead Crop Wire — Gothic purlin wire supports indeterminate tomato strings clear of the 1.2 m walking aisles.'),
  makePin('pin:ht:salinity', 15.0, 9.2, 0.3, 'amber', 'Salt-Leach Monitor — Rain-excluded beds accumulate fertility salts; flush 60 mm water each winter when EC >2.0 mS/cm.'),
  makePin('pin:ht:exhaust', 0.35, 8.0, 2.55, 'rose', 'Gable Exhaust Fan — 1,200 CFM shuttered fan kicks on above 28 °C to prevent pollen-sterilizing heat spikes.'),
];

const FARM3_COLDFRAME_PINS: BrainstormPin[] = [
  makePin('pin:cf:lid', 1.0, 0.75, 0.52, 'sky', 'Twin-Wall Vent Lid — Sloped ribs shed winter rain; prop open above 16 °C so sunny midday heat never cooks greens.'),
  makePin('pin:cf:soil', 1.65, 0.30, 0.25, 'amber', 'Soil Thermal Sink — Banked earth & cedar box hold 10 cm soil 4–6 °C warmer than open ground through -8 °C frosts.'),
  makePin('pin:cf:back', 0.75, 0.35, 0.32, 'emerald', 'Tall Back Row — 0.48 m headroom fits winter butterhead lettuce & mature Savoy spinach without touching chilled glazing.'),
  makePin('pin:cf:front', 1.25, 0.85, 0.24, 'emerald', 'Low Front Edge — 0.35 m clearance strictly reserved for crisp 28-day radishes and baby-cut arugula.'),
];
const RACK_GROUND_ASSETS = new Set([
  'plant-rack', 'grow-light', 'clip-fan', 'hvac-unit', 'co2-tank', 'seedling-tray',
  'hydro-raft', 'crate-stack',
]);
const SPACE_ASSETS: Record<string, GrowingSpace['kind']> = {
  'plant-rack': 'rack',
  'grow-bench': 'bench',
  'hydro-channel': 'hydro',
  'inground-bed': 'bed',
};
const EQUIPMENT_ASSETS = new Set([
  'grow-light', 'clip-fan', 'hvac-unit', 'co2-tank', 'seedling-tray', 'hydro-raft',
  'crate-stack', 'water-tap', 'ibc-tote', 'signpost', 'irrigation-line',
]);

/**
 * Saved level elevations are the actual crop support surfaces of the fixture
 * that renders the space: rack decks on the rack ladder, the grow-bench deck
 * top (voxel 6 → 0.6 m), the NFT channel top band mid-slope (~0.3 m of its
 * 0.26–0.33 m run) and grade for in-ground beds.
 */
const SUPPORT_ELEVATIONS_M: Record<GrowingSpace['kind'], number[]> = {
  rack: [0.2, 0.65, 1.1, 1.55],
  bench: [0.6],
  hydro: [0.3],
  bed: [0],
};

function cleanPlan(plan: PlanState): PlanState {
  const next = structuredClone(plan);
  delete next.surface;
  return next;
}

function seededEnvironment(
  farmId: number,
  id: string,
  label: string,
  archetype: ArchetypeId,
  sourcePlan: PlanState,
): Environment {
  const plan = cleanPlan(sourcePlan);
  const environment = makeEnvironment(farmId, {
    archetype,
    label,
    widthM: plan.widthM,
    heightM: plan.heightM,
    cellM: plan.cellM,
  }, id, plan.updatedAt);
  // Existing demo canvases are legacy interiors. Their exact painted cells
  // stay usable; new worlds created from profiles receive access defaults.
  delete environment.layout;
  return { ...environment, plan };
}

/**
 * Group the ground cells of one slug into contiguous rectangles (top-left,
 * size and member cells). Exported so tests can derive layout expectations from
 * the shipped plan instead of hard-coding coordinates.
 */
export function groundRectangles(plan: PlanState, slug: string) {
  const remaining = new Map<string, [number, number]>();
  for (const [key, value] of Object.entries(plan.ground)) {
    if (value !== slug) continue;
    const comma = key.indexOf(',');
    if (comma < 0) continue;
    const cx = Number(key.slice(0, comma));
    const cy = Number(key.slice(comma + 1));
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
    remaining.set(key, [cx, cy]);
  }
  const rectangles: Array<{ cells: string[]; x: number; y: number; width: number; height: number }> = [];
  while (remaining.size > 0) {
    let start = '';
    let startX = Infinity;
    let startY = Infinity;
    for (const [key, [cx, cy]] of remaining) {
      if (start === '' || cy < startY || (cy === startY && cx < startX)) {
        start = key;
        startX = cx;
        startY = cy;
      }
    }
    const cells: string[] = [];
    const queue: Array<[string, number, number]> = [[start, startX, startY]];
    remaining.delete(start);
    let minX = startX;
    let minY = startY;
    let maxX = startX;
    let maxY = startY;
    while (queue.length > 0) {
      const [key, x, y] = queue.pop()!;
      cells.push(key);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      const neighbors: Array<[number, number]> = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
      for (const [nx, ny] of neighbors) {
        const nk = `${nx},${ny}`;
        if (remaining.delete(nk)) queue.push([nk, nx, ny]);
      }
    }
    rectangles.push({ cells, x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 });
  }
  return rectangles;
}

function enrichSeededEnvironment(farmId: number, environment: Environment, sourcePlan: PlanState): Environment {
  if (![5, 6, 7, 8].includes(farmId)) return environment;
  const plan = cleanPlan(sourcePlan);
  const spaces: GrowingSpace[] = [];
  const targets: Record<string, GrowingTargetPlan> = {};
  const instances: EnvironmentAssetInstance[] = [];
  const cellM = plan.cellM;
  const hasGrowLights = Object.values(plan.ground).includes('grow-light');
  let spaceIndex = 0;
  let instanceIndex = 0;
  const addSpace = (slug: string, rect: ReturnType<typeof groundRectangles>[number]) => {
    const kind = SPACE_ASSETS[slug]!;
    const id = `${DEMO_PREFIX}:${farmId}:space:${slug}:${++spaceIndex}`;
    const rack = kind === 'rack';
    const levels = SUPPORT_ELEVATIONS_M[kind].map((elevationM, index) => ({
      id: `${id}:level:${index + 1}`,
      label: rack ? `Level ${index + 1}` : kind === 'bench' ? 'Bench top' : kind === 'hydro' ? 'Channel' : 'Bed',
      elevationM,
    }));
    const space: GrowingSpace = {
      id,
      label: `${kind === 'rack' ? 'Rack' : kind === 'bench' ? 'Bench' : kind === 'hydro' ? 'Hydro channel' : 'Soil bed'} ${spaceIndex}`,
      kind,
      x: rect.x * cellM,
      y: rect.y * cellM,
      widthM: rect.width * cellM,
      depthM: rect.height * cellM,
      levels,
    };
    spaces.push(space);
    addInstance(instances, `${id}:structure`, slug, space.x, space.y, space.widthM, space.depthM, { kind: 'floor' });
    for (const key of rect.cells) {
      delete plan.ground[key];
      const cropId = plan.planting[key];
      if (cropId === undefined) continue;
      delete plan.planting[key];
      const [localCol, localRow] = key.split(',').map(Number);
      // Distribute rack crops across all 4 vertical heights while keeping draw calls
      // lean in large multi-rack rooms (2 alternating tiers per rack in Farm 6; all 4 in compact tents).
      const tierIdx = rack
        ? farmId === 6
          ? ((localRow! - rect.y) % 2 === 0 ? (spaceIndex % 2 === 0 ? 0 : 1) : (spaceIndex % 2 === 0 ? 2 : 3))
          : ((localRow! - rect.y) * 2 + (localCol! - rect.x)) % levels.length
        : 0;
      const level = levels[tierIdx]!;
      const targetRef = { kind: 'growing-level' as const, growingSpaceId: id, levelId: level.id };
      const targetKey = growingTargetKey(targetRef);
      const target = targets[targetKey] ?? (targets[targetKey] = { growingSpaceId: id, levelId: level.id, planting: {} });
      target.planting[key] = cropId;
      const plantedAt = sourcePlan.plantedAt?.[key];
      if (plantedAt) (target.plantedAt ??= {})[key] = plantedAt;
      delete plan.plantedAt?.[key];
    }
    if (hasGrowLights && (rack || kind === 'bench' || kind === 'hydro')) {
      for (const level of levels) {
        if (rack || Object.values(targets).some((target) => target.growingSpaceId === id && target.levelId === level.id)) {
          const lightsPerLevel = Math.ceil((space.widthM * space.depthM) / 0.5);
          const segmentWidthM = space.widthM / lightsPerLevel;
          for (let lightIndex = 0; lightIndex < lightsPerLevel; lightIndex += 1) {
          addInstance(
            instances,
            `${id}:light:${level.id}:${lightIndex + 1}`,
            'grow-light',
            space.x + lightIndex * segmentWidthM,
            space.y,
            segmentWidthM,
            space.depthM,
            { kind: 'growing-level', growingSpaceId: id, levelId: level.id },
          );
          }
        }
      }
    }
    return rect;
  };

  const presentSlugs = new Set(Object.values(plan.ground));
  for (const slug of Object.keys(SPACE_ASSETS)) {
    if (!presentSlugs.has(slug)) continue;
    for (const rect of groundRectangles(plan, slug)) addSpace(slug, rect);
  }
  for (const slug of EQUIPMENT_ASSETS) {
    if (!presentSlugs.has(slug)) continue;
    for (const rect of groundRectangles(plan, slug)) {
      for (const key of rect.cells) delete plan.ground[key];
      if (slug === 'grow-light') continue;
      addInstance(
        instances,
        `${DEMO_PREFIX}:${farmId}:instance:${slug}:${++instanceIndex}`,
        slug,
        rect.x * cellM,
        rect.y * cellM,
        rect.width * cellM,
        rect.height * cellM,
        { kind: slug === 'clip-fan' || slug === 'hvac-unit' || slug === 'co2-tank' || slug === 'signpost' ? 'environment' : 'floor' },
      );
    }
  }
  plan.targets = targets;
  // Enrich Farm 7 (Venlo glasshouse) & Farm 8 (Gothic high tunnel) with real CEA
  // fertigation, HAF truss fans, climate controllers, vessel regimens, and 3D pins.
  let brainstorm: Environment['brainstorm'];
  if (farmId === 5) {
    brainstorm = { pins: FARM5_PINS, strokes: [], variants: [] };
  } else if (farmId === 6) {
    brainstorm = { pins: FARM6_PINS, strokes: [], variants: [] };
  } else if (farmId === 7) {
    for (const space of spaces) {
      if (space.kind === 'hydro') {
        space.vessel = { medium: 'nft', regimenId: 'dwc-rdwc-bucket', training: 'none', volumeL: 600 };
      } else if (space.kind === 'bench') {
        const innerFruiting = (space.y % 7) > 1.8;
        space.vessel = innerFruiting
          ? { medium: 'coco-perlite', regimenId: 'mineral-coco-steering', training: 'trellis', volumeL: 18, drybackPct: 24 }
          : { medium: 'peat-soil', regimenId: 'organic-dry-amendments', training: 'none', volumeL: 12, drybackPct: 14 };
      }
    }
    for (const inst of instances) {
      if (inst.slug === 'clip-fan') {
        inst.mount = { kind: 'environment', elevationM: 2.35 };
        inst.config = { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 };
      } else if (inst.slug === 'grow-light') {
        inst.config = { variantId: 'led-strip-rack', watts: 42, ppfUmolS: 113, efficacyUmolJ: 2.7, dimmerPct: 75, photoperiodH: 14 };
      }
    }
    instances.push(
      { id: `${DEMO_PREFIX}:7:sump:1`, slug: 'nutrient-reservoir', x: 0.25, y: 5.5, widthM: 0.9, depthM: 0.7, mount: { kind: 'floor' }, config: { variantId: 'reservoir-bulk-600', reservoirL: 600, targetEcMsCm: 1.3, targetPh: 5.8, waterTempC: 19.5, watts: 850 } },
      { id: `${DEMO_PREFIX}:7:co2:1`, slug: 'co2-tank', x: 0.25, y: 6.4, widthM: 0.5, depthM: 0.5, mount: { kind: 'floor' }, config: { variantId: 'co2-cylinder-regulator' } },
      { id: `${DEMO_PREFIX}:7:heater:nw`, slug: 'heater-unit', x: 0.25, y: 0.4, widthM: 0.6, depthM: 0.5, mount: { kind: 'environment', elevationM: 2.2 }, config: { variantId: 'heater-forced-air-5k', heatingKw: 5.0, nightTempC: 16 } },
      { id: `${DEMO_PREFIX}:7:heater:sw`, slug: 'heater-unit', x: 0.25, y: 12.8, widthM: 0.6, depthM: 0.5, mount: { kind: 'environment', elevationM: 2.2 }, config: { variantId: 'heater-forced-air-5k', heatingKw: 5.0, nightTempC: 16 } },
      { id: `${DEMO_PREFIX}:7:hub:1`, slug: 'sensor-node', x: 18.8, y: 5.2, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub', dayTempC: 23, nightTempC: 17, targetRhPct: 70, targetVpdKPa: 0.95 } },
      { id: `${DEMO_PREFIX}:7:probe:canopy`, slug: 'sensor-node', x: 10.0, y: 9.2, widthM: 0.25, depthM: 0.25, mount: { kind: 'environment', elevationM: 1.15 }, config: { variantId: 'sensor-canopy-probe' } },
    );
    brainstorm = { pins: FARM7_PINS, strokes: [], variants: [] };
  } else if (farmId === 8) {
    for (const space of spaces) {
      space.vessel = { medium: 'living-soil', regimenId: 'living-soil-knf', training: 'trellis', drybackPct: 12 };
    }
    instances.push(
      { id: `${DEMO_PREFIX}:8:haf:nw`, slug: 'clip-fan', x: 7.5, y: 4.0, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.45 }, config: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 } },
      { id: `${DEMO_PREFIX}:8:haf:ne`, slug: 'clip-fan', x: 22.5, y: 4.0, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.45 }, config: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 } },
      { id: `${DEMO_PREFIX}:8:haf:se`, slug: 'clip-fan', x: 22.5, y: 12.0, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.45 }, config: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 } },
      { id: `${DEMO_PREFIX}:8:haf:sw`, slug: 'clip-fan', x: 7.5, y: 12.0, widthM: 0.35, depthM: 0.35, mount: { kind: 'environment', elevationM: 2.45 }, config: { variantId: 'fan-wall-circulator', watts: 45, cfm: 650 } },
      { id: `${DEMO_PREFIX}:8:exhaust:n`, slug: 'exhaust-fan', x: 0.1, y: 3.5, widthM: 0.5, depthM: 0.4, mount: { kind: 'environment', elevationM: 2.55 }, config: { variantId: 'fan-louver-exhaust', watts: 120, cfm: 1200, exhaustRouting: 'outdoor', dayTempC: 28 } },
      { id: `${DEMO_PREFIX}:8:exhaust:s`, slug: 'exhaust-fan', x: 0.1, y: 12.0, widthM: 0.5, depthM: 0.4, mount: { kind: 'environment', elevationM: 2.55 }, config: { variantId: 'fan-louver-exhaust', watts: 120, cfm: 1200, exhaustRouting: 'outdoor', dayTempC: 28 } },
      { id: `${DEMO_PREFIX}:8:hub:1`, slug: 'sensor-node', x: 29.6, y: 7.2, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 1.45 }, config: { variantId: 'controller-vpd-hub', dayTempC: 25, nightTempC: 12, targetRhPct: 68 } },
      { id: `${DEMO_PREFIX}:8:probe:soil`, slug: 'sensor-node', x: 15.0, y: 8.5, widthM: 0.2, depthM: 0.2, mount: { kind: 'environment', elevationM: 0.25 }, config: { variantId: 'sensor-canopy-probe' } },
    );
    brainstorm = { pins: FARM8_PINS, strokes: [], variants: [] };
  }
  return {
    ...environment,
    plan,
    ...(brainstorm ? { brainstorm } : {}),
    layout: {
      ...(farmId === 5 ? { usableHeightM: 2.1 } : {}),
      access: [],
      reservations: [],
      growingSpaces: spaces,
    },
    instances,
  };
}

function baseDemoEnvironment(farmId: number, plan: PlanState): Environment {
  const archetype = ARCHETYPE_FOR_SURFACE[plan.surface ?? 'outdoor'];
  const environment = seededEnvironment(farmId, `${DEMO_PREFIX}:${farmId}:base`, archetypes[archetype].label, archetype, plan);
  const enriched = enrichSeededEnvironment(farmId, environment, plan);
  const outdoorPins = OUTDOOR_FARM_PINS[farmId];
  if (outdoorPins && outdoorPins.length > 0 && !enriched.brainstorm) {
    return { ...enriched, brainstorm: { pins: outdoorPins, strokes: [], variants: [] } };
  }
  return enriched;
}

function templateEnvironment(
  farmId: number,
  id: string,
  label: string,
  archetype: ArchetypeId,
  templateId: string,
): Environment {
  const template = templates.find((entry) => entry.id === templateId);
  if (!template) throw new Error(`Missing demo template: ${templateId}`);
  const environment = makeEnvironment(farmId, {
    archetype,
    label,
    widthM: template.widthM ?? archetypes[archetype].defaultFootprint.wM,
    heightM: template.heightM ?? archetypes[archetype].defaultFootprint.hM,
    cellM: 0.25,
  }, id);
  return environmentForTemplate(environment, template, cropLibrary).environment;
}

function addInstance(
  instances: EnvironmentAssetInstance[],
  id: string,
  slug: string,
  x: number,
  y: number,
  widthM: number,
  depthM: number,
  mount: EnvironmentAssetInstance['mount'],
): void {
  instances.push({ id, slug, x, y, widthM, depthM, mount });
}

/**
 * The relocated DWC raft: one clear aisle stall in the first bay, sized to the
 * seeded raft crop block. Kept as data so the demo test can assert against it.
 */
export const WAREHOUSE_RAFT = {
  x: 7,
  y: 3,
  widthM: 2.4,
  depthM: 1.2,
  levelElevationM: 0.22,
  cropColumns: 4,
} as const;

/**
 * The vertical-farm hall: every contiguous rack run painted in the seed plan
 * becomes a rack growing space, and the clear gap between the two runs of a row
 * becomes the hall's aisle reservation. Spaces therefore follow the shipped
 * layout at any canvas size (3 x 2 bays = 36 x 20 m) instead of being pinned to
 * one 12 m hall, and no seeded crop is dropped.
 */
function tieredWarehouse(): Environment {
  const farmId = 9;
  const source = seedPlans[farmId]!;
  const plan = cleanPlan(source);
  const cellM = plan.cellM;

  const rackRects = groundRectangles(plan, 'plant-rack');
  const spaces: GrowingSpace[] = [];
  const targets: NonNullable<PlanState['targets']> = {};
  const instances: EnvironmentAssetInstance[] = [];
  const rackCellKeys = new Set<string>();
  const reservations: NonNullable<Environment['layout']>['reservations'] = [];
  let instanceIndex = 0;

  rackRects.forEach((rect, rectIndex) => {
    for (const key of rect.cells) rackCellKeys.add(key);
    const id = `${DEMO_PREFIX}:9:rack:${rectIndex + 1}`;
    const levels = SUPPORT_ELEVATIONS_M.rack.map((elevationM, index) => ({
      id: `${id}:level:${index + 1}`,
      label: `Level ${index + 1}`,
      elevationM,
    }));
    const space: GrowingSpace = {
      id,
      label: `Rack run ${rectIndex + 1}`,
      kind: 'rack',
      x: rect.x * cellM,
      y: rect.y * cellM,
      widthM: rect.width * cellM,
      depthM: rect.height * cellM,
      levels,
    };
    spaces.push(space);
    addInstance(instances, `${id}:equipment`, 'plant-rack', space.x, space.y, space.widthM, space.depthM, { kind: 'floor' });
    for (const level of levels) {
      const lightsPerLevel = Math.ceil((space.widthM * space.depthM) / 0.5);
      const segmentWidthM = space.widthM / lightsPerLevel;
      for (let lightIndex = 0; lightIndex < lightsPerLevel; lightIndex += 1) {
        addInstance(
          instances,
          `${id}:led:${level.id}:${lightIndex + 1}`,
          'grow-light',
          space.x + lightIndex * segmentWidthM,
          space.y,
          segmentWidthM,
          space.depthM,
          { kind: 'growing-level', growingSpaceId: id, levelId: level.id },
        );
      }
    }

    // Distribute seeded cells cleanly across all 4 rack levels so every tier in the
    // vertical-farm hall shows lush illuminated canopies while keeping exact cropCounts.
    const perLevelPlanting = levels.map(() => ({} as Record<string, number>));
    const perLevelPlantedAt = levels.map(() => ({} as Record<string, string>));
    for (const key of rect.cells) {
      const cropId = plan.planting[key];
      if (cropId === undefined) continue;
      const [localCol, localRow] = key.split(',').map(Number);
      const tierIdx = ((localRow! - rect.y) * 2 + (localCol! - rect.x) + rectIndex) % levels.length;
      perLevelPlanting[tierIdx]![key] = cropId;
      const at = plan.plantedAt?.[key];
      if (at) perLevelPlantedAt[tierIdx]![key] = at;
    }
    levels.forEach((level, tierIdx) => {
      const planting = perLevelPlanting[tierIdx]!;
      const plantedAt = perLevelPlantedAt[tierIdx]!;
      if (Object.keys(planting).length > 0) {
        targets[growingTargetKey({ kind: 'growing-level', growingSpaceId: id, levelId: level.id })] = {
          growingSpaceId: id,
          levelId: level.id,
          planting,
          ...(Object.keys(plantedAt).length > 0 ? { plantedAt } : {}),
        };
      }
    });
  });

  // The gap between the two rack runs of a row is the walkway down that row.
  const runsByRow = new Map<number, typeof rackRects>();
  for (const rect of rackRects) {
    const row = runsByRow.get(rect.y);
    if (row) row.push(rect);
    else runsByRow.set(rect.y, [rect]);
  }
  for (const [y, runs] of runsByRow) {
    const sorted = [...runs].sort((a, b) => a.x - b.x);
    for (let index = 0; index + 1 < sorted.length; index += 2) {
      const left = sorted[index]!;
      const right = sorted[index + 1]!;
      const gapCells = right.x - (left.x + left.width);
      if (gapCells <= 0) continue;
      reservations.push({
        id: `${DEMO_PREFIX}:9:aisle:${y}:${index / 2 + 1}`,
        kind: 'aisle',
        x: (left.x + left.width) * cellM,
        y: y * cellM,
        widthM: gapCells * cellM,
        depthM: left.height * cellM,
      });
    }
  }

  // Everything that was not on a rack row is the seeded raft bed; it moves onto
  // the relocated DWC raft in the first bay.
  const raftSpaceId = `${DEMO_PREFIX}:9:hydro-raft`;
  const raftLevelId = `${raftSpaceId}:level:1`;
  const raftCrops = Object.entries(plan.planting)
    .filter(([key]) => !rackCellKeys.has(key))
    .map(([key, cropId]) => ({ key, cropId, plantedAt: plan.plantedAt?.[key] }))
    .sort((a, b) => {
      const [ax, ay] = a.key.split(',').map(Number);
      const [bx, by] = b.key.split(',').map(Number);
      return ay! - by! || ax! - bx!;
    });
  const originX = Math.round(WAREHOUSE_RAFT.x / cellM);
  const originY = Math.round(WAREHOUSE_RAFT.y / cellM);
  const raftPlanting: Record<string, number> = {};
  const raftPlantedAt: Record<string, string> = {};
  raftCrops.forEach((entry, index) => {
    const key = `${originX + (index % WAREHOUSE_RAFT.cropColumns)},${originY + Math.floor(index / WAREHOUSE_RAFT.cropColumns)}`;
    raftPlanting[key] = entry.cropId;
    if (entry.plantedAt) raftPlantedAt[key] = entry.plantedAt;
  });
  if (Object.keys(raftPlanting).length > 0) {
    targets[growingTargetKey({ kind: 'growing-level', growingSpaceId: raftSpaceId, levelId: raftLevelId })] = {
      growingSpaceId: raftSpaceId,
      levelId: raftLevelId,
      planting: raftPlanting,
      ...(Object.keys(raftPlantedAt).length > 0 ? { plantedAt: raftPlantedAt } : {}),
    };
  }

  const raftSpace: GrowingSpace = {
    id: raftSpaceId,
    label: 'Deep-water raft',
    kind: 'hydro',
    x: WAREHOUSE_RAFT.x,
    y: WAREHOUSE_RAFT.y,
    widthM: WAREHOUSE_RAFT.widthM,
    depthM: WAREHOUSE_RAFT.depthM,
    // Raft boards float at 0.22 m — crops root through the board top, not
    // the pond liner below it.
    levels: [{ id: raftLevelId, label: 'Raft surface', elevationM: WAREHOUSE_RAFT.levelElevationM }],
  };
  const raftLightCount = Math.ceil((raftSpace.widthM * raftSpace.depthM) / 0.5);
  const raftLightWidth = raftSpace.widthM / raftLightCount;
  for (let index = 0; index < raftLightCount; index += 1) {
    addInstance(
      instances,
      `${raftSpaceId}:light:${index + 1}`,
      'grow-light',
      raftSpace.x + index * raftLightWidth,
      raftSpace.y,
      raftLightWidth,
      raftSpace.depthM,
      { kind: 'growing-level', growingSpaceId: raftSpaceId, levelId: raftLevelId },
    );
  }
  addInstance(instances, `${DEMO_PREFIX}:9:raft`, 'hydro-raft', raftSpace.x, raftSpace.y, raftSpace.widthM, raftSpace.depthM, { kind: 'floor' });

  // Wall and service equipment derived from the painted equipment rectangles:
  // fans, HVAC and CO2 keep their mounts (environment) and floors stay floors.
  const environmentMounted = new Set(['clip-fan', 'hvac-unit', 'co2-tank', 'signpost']);
  const warehouseSlugs = new Set(Object.values(plan.ground));
  for (const slug of EQUIPMENT_ASSETS) {
    if (slug === 'grow-light' || slug === 'hydro-raft' || !warehouseSlugs.has(slug)) continue;
    for (const rect of groundRectangles(plan, slug)) {
      addInstance(
        instances,
        `${DEMO_PREFIX}:9:instance:${slug}:${++instanceIndex}`,
        slug,
        rect.x * cellM,
        rect.y * cellM,
        rect.width * cellM,
        rect.height * cellM,
        { kind: environmentMounted.has(slug) ? 'environment' : 'floor' },
      );
    }
  }

  // The plan itself becomes an empty hall floor: ground equipment and crops
  // live on growing levels now.
  for (const [key, slug] of Object.entries(plan.ground)) {
    if (RACK_GROUND_ASSETS.has(slug)) delete plan.ground[key];
  }
  for (const key of Object.keys(plan.planting)) delete plan.planting[key];
  delete plan.plantedAt;
  plan.targets = targets;

  const environment = makeEnvironment(farmId, {
    archetype: 'warehouse-vertical',
    label: 'Vertical Greens Warehouse',
    widthM: plan.widthM,
    heightM: plan.heightM,
    usableHeightM: 4,
    cellM: plan.cellM,
  }, `${DEMO_PREFIX}:9:warehouse-tiered`, plan.updatedAt);
  return {
    ...environment,
    plan,
    brainstorm: { pins: FARM9_PINS, strokes: [], variants: [] },
    layout: {
      ...environment.layout!,
      growingSpaces: [...spaces, raftSpace],
      reservations,
    },
    instances,
  };
}

const farm3ColdFrame = templateEnvironment(3, `${DEMO_PREFIX}:3:cold-frame`, 'Backyard Cold Frame', 'cold-frame', 'cold-frame-salads');
farm3ColdFrame.brainstorm = { pins: FARM3_COLDFRAME_PINS, strokes: [], variants: [] };

const farm3Updates = [
  templateEnvironment(3, `${DEMO_PREFIX}:3:garden`, 'Backyard Garden Beds', 'garden-beds', 'salad-garden'),
  templateEnvironment(3, `${DEMO_PREFIX}:3:greenhouse`, 'Backyard Glasshouse', 'greenhouse-glass', 'greenhouse-benches'),
  farm3ColdFrame,
];

const farm9Updates = [
  tieredWarehouse(),
  templateEnvironment(9, `${DEMO_PREFIX}:9:container`, 'Container Farm Greens', 'container-farm', 'container-farm-greens'),
];

export const updatedDemoWorlds: Record<number, Environment[]> = {
  3: farm3Updates,
  5: [baseDemoEnvironment(5, seedPlans[5]!)],
  6: [baseDemoEnvironment(6, seedPlans[6]!)],
  7: [baseDemoEnvironment(7, seedPlans[7]!)],
  8: [baseDemoEnvironment(8, seedPlans[8]!)],
  9: farm9Updates,
};

/** Missing, versioned demo worlds only. Existing world content is never replaced. */
export function missingUpdatedDemoWorlds(farmId: number, site: SitePlan | null | undefined): Environment[] {
  const existing = new Set(site?.environments.map((environment) => environment.id) ?? []);
  const right = Math.max(0, ...(site?.environments.map((environment) => environment.x + environment.widthM) ?? []));
  let x = right > 0 ? right + 0.25 : 0;
  return (updatedDemoWorlds[farmId] ?? [])
    .filter((environment) => !existing.has(environment.id))
    .map((environment) => {
      const placed = { ...structuredClone(environment), x, y: 0 };
      x += placed.widthM + 0.25;
      return placed;
    });
}

function meadowGreenhouse(parent: Environment): Environment {
  const portal = extractStructurePortals(parent.plan).find((p) => p.regionKey === 'greenhouse@39,5')!;
  const child = makeEnvironment(1, {
    ...buildPortalEnvironmentInput(parent, portal),
    label: 'North Meadow Greenhouse',
  }, `${DEMO_PREFIX}:1:greenhouse`);
  const template = structuredClone(templates.find((entry) => entry.id === 'greenhouse-benches')!);
  const sx = child.widthM / template.widthM!;
  const sy = child.heightM / template.heightM!;
  for (const rect of [...template.growingSpaces!, ...template.instances!]) {
    rect.x *= sx;
    rect.y *= sy;
    rect.widthM *= sx;
    rect.depthM *= sy;
  }
  for (const target of template.targets!) {
    target.planting = Object.fromEntries(Object.entries(target.planting).map(([key, crop]) => {
      const [x, y] = key.split(',').map(Number);
      return [`${Math.floor((x! + 0.5) * sx)},${Math.floor((y! + 0.5) * sy)}`, crop];
    }));
  }
  return environmentForTemplate(child, template, cropLibrary).environment;
}

export function seedDemoSites(): Record<number, SitePlan> {
  const environmentsByFarm = new Map<number, Environment[]>();
  for (const [key, plan] of Object.entries(seedPlans)) {
    const farmId = Number(key);
    if (farmId >= 9) continue;
    const prebuilt = farmId >= 5 ? updatedDemoWorlds[farmId] : undefined;
    environmentsByFarm.set(
      farmId,
      prebuilt ? prebuilt.map((env) => structuredClone(env)) : [baseDemoEnvironment(farmId, plan)],
    );
  }
  const meadow = environmentsByFarm.get(1)!;
  meadow.push(meadowGreenhouse(meadow[0]!));
  const backyard = environmentsByFarm.get(3)![0]!;
  let nextBackyardX = backyard.x + backyard.widthM + 0.25;
  environmentsByFarm.set(3, [
    structuredClone(backyard),
    ...farm3Updates.map((environment) => {
      const placed = { ...structuredClone(environment), x: nextBackyardX, y: 0 };
      nextBackyardX += placed.widthM + 0.25;
      return placed;
    }),
  ]);
  // Farm 9 holds the vertical-farm hall plus the container farm beside it; the
  // container's x follows the hall's real width so a bigger hall cannot overlap.
  const warehouse = structuredClone(farm9Updates[0]!);
  environmentsByFarm.set(9, [
    warehouse,
    { ...structuredClone(farm9Updates[1]!), x: warehouse.x + warehouse.widthM + 0.25, y: 0 },
  ]);

  return {
    ...Object.fromEntries([...environmentsByFarm].map(([farmId, environments]) => [
      farmId,
      siteForEnvironments(farmId, environments),
    ])),
    ...buildShowcaseDemoSites(),
  };
}
