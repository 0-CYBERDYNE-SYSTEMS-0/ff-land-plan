// Seeded showcase demo farms (IDs 101..112, reserved above legacy user farm IDs
// 10..99 so existing personal gardens never collide) exposing every new world
// archetype, 3-level Russian-doll nesting, dual medical grow tents (living soil
// + RDWC), shrimp RAS, aquaponics, mushroom fruiting, shade nursery, Walipini,
// urban terrace, food-forest orchard, houseplant glass cabinet, and 40 ft container.

import { archetypes } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { extendedCropBySlug, extendedCropLibrary } from '@/data/cropsV5';
import { hardwareVariantById, TENT_SIZE_PRESETS } from '@/data/hardwareCatalog';
import { buildMedicalTentDemo } from '@/data/medicalTentDemo';
import { buildMasterHomesteadCompound } from '@/data/nestedCompoundDemo';
import { templates } from '@/data/templates';
import { legacyPlanForEnvironment, makeEnvironment, siteForEnvironments } from '@/lib/environment-model';
import { buildPortalEnvironmentInput, extractStructurePortals } from '@/lib/structurePortals';
import { environmentForTemplate } from '@/lib/template-plan';
import type { ArchetypeId, BrainstormPin, Crop, Environment, EnvironmentAssetInstance, Farm, PlanState, SitePlan } from '@/types';

const ALL_CROPS: Crop[] = [...cropLibrary, ...extendedCropLibrary];
const CROP_BY_ID = new Map(ALL_CROPS.map((crop) => [crop.id, crop]));
const DAY_MS = 86_400_000;
const SHOWCASE_STAMP = '2026-12-20T00:00:00.000Z';

function makeShowcasePin(
  id: string,
  xM: number,
  yM: number,
  elevationM: number,
  color: BrainstormPin['color'],
  text: string,
): BrainstormPin {
  return { id, xM, yM, elevationM, color, text, createdAt: SHOWCASE_STAMP };
}

const SHOWCASE_PINS: Partial<Record<number, BrainstormPin[]>> = {
  103: [
    makeShowcasePin('pin:103:1', 3.0, 2.25, 1.35, 'sky', 'West Biofloc Cohort A — 4 m³ raceway at 29.0 °C, 16.5 ppt, 6.4 mg/L DO; Day-75 harvest holds density ≤4.5 kg/m³.'),
    makeShowcasePin('pin:103:2', 11.0, 2.25, 1.35, 'emerald', 'East Biofloc Cohort B — 49-day stocking stagger flattens MBBR TAN peak load by 34% vs synchronous stocking.'),
    makeShowcasePin('pin:103:3', 1.65, 4.85, 1.2, 'amber', 'Drum + Foam Skimmer — 60 µm microscreen + foam fractionator + 600 L NaHCO₃ tank dose 7.14 g alk/g TAN oxidized.'),
    makeShowcasePin('pin:103:4', 9.5, 4.75, 1.1, 'rose', 'Redundant Air Blowers — Main + standby 1.5 kW regenerative blowers + pure-O₂ header prevent <40 min hypoxia events.'),
    makeShowcasePin('pin:103:5', 12.5, 0.5, 1.65, 'sky', 'VPD & Dehum Interlock — Overhead dehumidifier holds 76% RH to protect steel purlins from 29 °C raceway evaporation.'),
  ],
  104: [
    makeShowcasePin('pin:104:1', 1.45, 1.45, 1.15, 'sky', 'Tilapia & Prawn Tanks — Twin 1,200 L freshwater tanks (0.2 ppt, 26 °C) supply UVI 78 g/m²/d feed-to-raft nutrient balance.'),
    makeShowcasePin('pin:104:2', 1.45, 3.0, 0.95, 'amber', 'Clarifier & Biofilter — Removes settleable solids (<1 d HRT) so DWC lettuce roots stay bright white and fully aerated.'),
    makeShowcasePin('pin:104:3', 6.35, 1.75, 0.85, 'emerald', 'North DWC Greens Raft — 4-week staggered butterhead lettuce, arugula & spinach buffered by 2,375 L thermal flywheel.'),
    makeShowcasePin('pin:104:4', 6.35, 4.0, 0.85, 'emerald', 'South DWC Herb Raft — Genovese basil, mint & parsley thrive in 26–28 °C water through hot Phoenix summer peaks.'),
    makeShowcasePin('pin:104:5', 0.35, 2.85, 1.75, 'rose', 'Evap Cooling & RO Cap — Switch to 70% RO makeup whenever loop conductivity nears 1.4 mS/cm (1.0 ppt freshwater guardrail).'),
  ],
  105: [
    makeShowcasePin('pin:105:1', 6.25, 4.62, 0.85, 'sky', 'Paddlewheel Aerator — 0.55 kW twin-pontoon unit kicks ON below 5.0 mg/L DO (22:00–07:00) + 14:00 destratification.'),
    makeShowcasePin('pin:105:2', 4.0, 3.0, 0.7, 'emerald', 'Floating Bio-Islands — Basil, lettuce, mint & chard shade 18% of water, cut summer evap 14% & shelter benthic prawns.'),
    makeShowcasePin('pin:105:3', 11.9, 3.15, 1.1, 'amber', 'Optical DO Telemetry — Tracks 05:00 dawn DO sag vs 15:00 phytoplankton supersaturation (12.8 mg/L, pH 8.5).'),
    makeShowcasePin('pin:105:4', 13.5, 5.25, 0.9, 'emerald', 'Riparian Drip Beds — Gravity Monk-Drain drawdown delivers mineralized NO₃⁻ & P to bankside tomatoes, peppers & squash.'),
    makeShowcasePin('pin:105:5', 14.9, 1.0, 1.4, 'rose', '1,000 L IBC Rain Tank — Offsets 8–10 mm/day Central TX summer evaporation without chlorinated municipal makeup water.'),
  ],
  106: [
    makeShowcasePin('pin:106:1', 7.2, 2.35, 0.95, 'sky', '94% RH Centrifugal Fog — 48 L/d fogger feeds overhead perforated PVC plenum to blanket all 4 Dutch racks in <5 µm dry fog.'),
    makeShowcasePin('pin:106:2', 6.55, 0.25, 2.05, 'rose', 'Spore-Filtered Exhaust — 6" inline fan pulls dense fungal CO₂ outdoors (5.7 ACH) through a MERV-13 pre-filter.'),
    makeShowcasePin('pin:106:3', 1.85, 0.75, 1.45, 'emerald', 'NW Oyster & Shiitake — Four-tier Dutch rack holds 2.27 kg Master\'s Mix blocks at 62% moisture under 6000K 700-lux pinning LEDs.'),
    makeShowcasePin('pin:106:4', 0.3, 1.8, 1.75, 'amber', 'Laminar Wall Mixing — Opposing wall circulators turn air gently (0.2 m/s) down the central 2.5 m aisle without drying pins.'),
    makeShowcasePin('pin:106:5', 7.55, 2.85, 1.45, 'sky', 'NDIR CO2 + Capacitive — Mid-aisle probe triggers exhaust purge at 780 ppm and fogger burst below 91.5% RH.'),
  ],
  107: [
    makeShowcasePin('pin:sh:cloth', 5.0, 3.0, 2.65, 'sky', '50% Knitted HDPE — Transmits 52% PAR (~29 mol/d Valley summer), trims air temp 5.5 °C and ET 28% while passing rain.'),
    makeShowcasePin('pin:sh:mist', 2.35, 1.6, 0.95, 'sky', 'Intermittent Mist Bench — Phase 1 cuttings fire 5 s every 6 min (78% RH); wean to 30 min by Day 14 before hardening.'),
    makeShowcasePin('pin:sh:bloom', 7.4, 1.6, 0.95, 'emerald', 'Apothecary Stock — Chamomile, Calendula & Echinacea stock benches hold cool root media (<24 °C) for continuous flushes.'),
    makeShowcasePin('pin:sh:harden', 2.35, 3.85, 0.85, 'amber', 'Hardening-Off Zone — Reduced irrigation & open south breeze toughen Valerian & Lemon Balm cuticles prior to field planting.'),
    makeShowcasePin('pin:sh:valve', 0.45, 0.45, 0.7, 'rose', 'Mist Header Shutoff — Accessible ball valve + 150-mesh filter prevents Valley hard-water mineral clogging in fog nozzles.'),
  ],
  108: [
    makeShowcasePin('pin:wal:wall', 5.0, 0.45, 1.65, 'amber', 'North Thermal Mass — Insulated masonry wall + black 208 L barrels (~110 L/m² glazing) store 140 kWh daytime solar heat.'),
    makeShowcasePin('pin:wal:glaze', 5.0, 4.75, 1.45, 'sky', '52° South Glazing — Steep polycarbonate pitch matches 40°N winter sun altitude and sheds Front Range snow fast.'),
    makeShowcasePin('pin:wal:northbed', 4.5, 1.35, 0.65, 'emerald', 'Warm Microzone Bed — Re-radiated barrel warmth keeps root soil ≥11 °C for early trellised tomatoes & peppers.'),
    makeShowcasePin('pin:wal:southbed', 5.5, 3.65, 0.3, 'emerald', 'Cold-Hardy Greens — Spinach, kale, winter lettuce & arugula thrive at 6–18 °C under full low-angle south sun.'),
    makeShowcasePin('pin:wal:louver', 9.4, 2.1, 2.3, 'rose', 'Chinook Dump Louver — Auto exhaust above 25 °C prevents mid-winter cooking during sudden +15 °C downslope winds.'),
  ],
  109: [
    makeShowcasePin('pin:urb:pots', 1.1, 0.75, 0.65, 'emerald', '15-Gal Fabric Pots — Breathable walls air-prune tomato roots; 2×/day drip pulses counter 26% windy rooftop dryback.'),
    makeShowcasePin('pin:urb:trellis', 1.5, 0.35, 1.2, 'amber', 'Parapet Wind Trellis — Anchored cable trellis protects tall stems against 1.32× accelerated rooftop gusts.'),
    makeShowcasePin('pin:urb:barrel', 5.4, 0.9, 0.95, 'sky', '200 L Rain Barrel — Harvests rooftop runoff for drip lines and mitigates Brooklyn Combined Sewer Overflow (CSO) peaks.'),
    makeShowcasePin('pin:urb:cf', 4.35, 0.85, 0.55, 'sky', 'Rooftop Cold Frame — Portal box extends spinach & arugula harvest through NYC winter, boosted +2.6 °C by urban heat island.'),
    makeShowcasePin('pin:urb:scupper', 5.75, 3.75, 0.25, 'rose', 'Corner Roof Scupper — Keep parapet drainage throats 100% clear of pots and soil spills to avoid standing roof membrane loads.'),
  ],
  110: [
    makeShowcasePin('pin:110:1', 9.5, 3.0, 3.4, 'emerald', 'Thermal-Belt Apples — Mid-slope 1,710 m bench runs +2.6 °C warmer than valley frost pockets; 40% shade cools understory berries.'),
    makeShowcasePin('pin:110:2', 3.5, 6.5, 1.1, 'rose', 'Acid Blueberry Bed — Isolated pH 5.0 sulfur/pine-bark raised bed prevents iron chlorosis in alkaline pH 7.4 foothills loam.'),
    makeShowcasePin('pin:110:3', 10.5, 10.5, 0.95, 'amber', 'Contour Mulch Swale — Woodchip swale + crimson clover, borage & valerian harvest snowmelt without damming cold-air drainage.'),
    makeShowcasePin('pin:110:4', 1.0, 7.5, 1.5, 'sky', 'Chinook Windbreak — West berm of lavender, sage, thyme & sunflower cuts 60+ km/h foothills gusts by 32% ahead of blossoms.'),
    makeShowcasePin('pin:110:5', 22.2, 11.5, 1.2, 'emerald', 'Apiary & Frost Exit — Permeable south picket boundary lets dense katabatic air drain unhindered downslope past orchard trees.'),
  ],
  111: [
    makeShowcasePin('pin:hp:led', 1.25, 0.48, 1.05, 'amber', 'Under-Shelf LEDs — 24 W full-spectrum bars (14 h) deliver 115–210 µmol/m²/s per tier (6–11 mol DLI) with rear drip-loop wiring.'),
    makeShowcasePin('pin:hp:hum', 0.25, 0.45, 0.55, 'sky', 'Mineral-Free Wick — Evaporative humidifier holds 70% RH (0.8 kPa VPD) for Calathea without white dust on glass panes.'),
    makeShowcasePin('pin:hp:leca', 0.95, 0.55, 0.72, 'emerald', 'LECA & Bark Tiers — Tier 2 pairs semi-hydro LECA Pothos (EC 0.7) with coarse-bark Phalaenopsis orchids on saucer trays.'),
    makeShowcasePin('pin:hp:se', 2.25, 1.0, 1.15, 'emerald', 'SE Sunlit Corner — Architectural Fiddle-Leaf Fig stands on the floor outside the rack for 12–16 mol window DLI & full height.'),
    makeShowcasePin('pin:hp:vent', 1.75, 0.55, 1.65, 'rose', 'Dry Top Vent Zone — Jade succulent sits in the brightest, driest upper SE vent zone (60% RH) to prevent root rot & edema.'),
  ],
  112: [
    makeShowcasePin('pin:112:1', 5.4, 0.25, 1.35, 'emerald', '4-Tier Thermal Strat — Warm-loving Basil on Tier 3 (22.5 °C) and cool Lettuce/Spinach on Tiers 1–2 (20 °C) exploit heat rise.'),
    makeShowcasePin('pin:112:2', 10.6, 1.05, 1.45, 'sky', 'R-28 + Reverse Photo — Sealed ISO container rejects LED heat; run 18:00–12:00 reverse photoperiod to heat Boston winter nights.'),
    makeShowcasePin('pin:112:3', 9.95, 0.35, 0.65, 'sky', '100 L Closed Sump — Automated EC 1.55 / pH 5.8 dosing + dehum condensate return keeps net makeup water near ~21 L/day.'),
    makeShowcasePin('pin:112:4', 10.85, 0.3, 0.95, 'amber', '1,000 ppm CO2 Inject — Solenoid cylinder doses into HVAC return air during LED hours; 0.1 ACH shell preserves gas efficiency.'),
    makeShowcasePin('pin:112:5', 1.35, 1.12, 1.25, 'rose', 'Air-Curtain Vestibule — Keep the west 1.25 m service bay clear for harvest carts; strip curtain blocks CO₂ dump & cold shock.'),
  ],
};

const FARM102_HOST_PINS: BrainstormPin[] = [
  makeShowcasePin('pin:102r:1', 4.25, 0.25, 1.95, 'sky', 'Inverter Mini-Split — 1-ton (3.5 kW) heat pump holds lung room at 21 °C day / 19 °C night; deflect louvers off tent intakes.'),
  makeShowcasePin('pin:102r:2', 4.15, 3.45, 1.95, 'amber', 'Overhead 72 L/d Dehum — Hung at 2.1 m to clear walkway and gravity-drain condensate; removes ~16 L/d latent vapor at 50% RH.'),
  makeShowcasePin('pin:102r:3', 1.12, 0.9, 1.95, 'emerald', 'Tent A Exhaust Return — Living Soil tent exhausts back into lung room so KNF soil CO₂ & heat stay captured via carbon filter.'),
  makeShowcasePin('pin:102r:4', 2.78, 0.9, 1.95, 'rose', 'Tent B Outdoor Vent — RDWC tent vents directly outdoors to purge continuous LED heat and hold negative pressure across intakes.'),
  makeShowcasePin('pin:102r:5', 4.4, 1.65, 0.7, 'sky', 'RO & Chiller Utility — 100 L RO tank feeds Blumat gravity line (Tent A) and RDWC float top-off (Tent B).'),
];

const FARM102_SOIL_PINS: BrainstormPin[] = [
  makeShowcasePin('pin:102a:1', 0.62, 0.62, 1.52, 'amber', '650 W Bar LED Height — Run 80% dimmer (520 W, ~900 µmol/m²/s) at 35 cm above SCROG net for uniform 39 mol/m²/d flower DLI.'),
  makeShowcasePin('pin:102a:2', 0.38, 0.38, 0.42, 'emerald', 'Living Soil + Blumat — Keep 120 L no-till bed at 36–43% VWC (90–120 mbar); never run >15% drybacks or KNF microbes stall.'),
  makeShowcasePin('pin:102a:3', 1.0, 0.15, 1.65, 'sky', '6" Exhaust + Carbon — Top-mounted 402 CFM EC duct fan scrubs warm humid canopy air back into the conditioned lung room.'),
  makeShowcasePin('pin:102a:4', 0.12, 0.95, 1.15, 'sky', 'Leaf-Offset VPD Probe — Crown probe uses -1.5 °C IR leaf offset; 25.4 °C / 53% RH holds 1.25 kPa true leaf VPD.'),
  makeShowcasePin('pin:102a:5', 0.98, 0.96, 1.02, 'rose', 'Cross-Canopy Airflow — Opposing NW/SE oscillating clip fans sweep above and below SCROG net to stop Botrytis pockets.'),
];

const FARM102_RDWC_PINS: BrainstormPin[] = [
  makeShowcasePin('pin:102b:1', 0.62, 0.62, 1.5, 'amber', '20/4 Auto DLI Tuning — 450 W quantum board delivers ~43 mol/m²/d over 20 h for flat 0.80 m day-neutral autoflower crowns.'),
  makeShowcasePin('pin:102b:2', 0.14, 0.14, 0.35, 'sky', 'Chilled 19 °C RDWC — External chiller holds 18.5–19.5 °C across 4 buckets (DO >8.2 mg/L); >23 °C triggers Pythium root rot.'),
  makeShowcasePin('pin:102b:3', 0.62, 0.14, 0.4, 'emerald', 'Light Autoflower EC — Hold EC 1.4–1.7 mS/cm and pH 5.8 (5.6–6.1 drift); autos tip-burn above 1.9 EC.'),
  makeShowcasePin('pin:102b:4', 1.0, 0.15, 1.65, 'rose', 'Outdoor 6" Exhaust — Routes 20/4 LED heat outside the garage while drawing cool 21 °C / 49% RH makeup air inside.'),
  makeShowcasePin('pin:102b:5', 0.14, 0.62, 0.55, 'emerald', 'LST Canopy Shaping — Low-stress training (no high-stress topping past Day 18) keeps all 4 autoflowers uniform under LED.'),
];

function daysAgoIso(days: number): string {
  return new Date(Date.now() - Math.round(days) * DAY_MS).toISOString().slice(0, 10);
}

/** Stamp lush mid-season (~70% maturity) plantedAt dates onto any planted cell
 *  that lacks one so every showcase world opens visually rich in 3D. */
function stampMidSeasonDates(env: Environment): Environment {
  const stampMap = (
    planting: Record<string, number>,
    existing?: Record<string, string>,
  ): Record<string, string> | undefined => {
    const keys = Object.keys(planting);
    if (keys.length === 0) return existing;
    const out: Record<string, string> = { ...(existing ?? {}) };
    for (const key of keys) {
      if (out[key]) continue;
      const crop = CROP_BY_ID.get(planting[key]!);
      const growthDays = crop?.growthDays ?? 60;
      const targetDaysAgo = Math.max(12, Math.min(240, Math.round(growthDays * 0.72)));
      out[key] = daysAgoIso(targetDaysAgo);
    }
    return out;
  };

  const floorPlantedAt = stampMap(env.plan.planting, env.plan.plantedAt);
  if (floorPlantedAt) env.plan.plantedAt = floorPlantedAt;
  if (env.plan.targets) {
    for (const target of Object.values(env.plan.targets)) {
      const targetPlantedAt = stampMap(target.planting, target.plantedAt);
      if (targetPlantedAt) target.plantedAt = targetPlantedAt;
    }
  }
  return env;
}

function buildDualMedicalGarageSite(farmId: number): SitePlan {
  const { hostRoom, medicalTent } = buildMedicalTentDemo(farmId);
  hostRoom.label = 'Garage Lung Room (Dual Tents)';
  medicalTent.label = '4×4 Living Soil + KNF Medical Tent';

  // Position both 4×4 grow tents side-by-side along the North wall so the
  // central 1.5 m garage walkway stays wide open for real lung-room service.
  const size = TENT_SIZE_PRESETS.find((entry) => entry.id === 'tent-4x4')!;
  const prefix = `demo:v5:${farmId}`;
  const firstTent = hostRoom.instances?.[0];
  if (firstTent) {
    firstTent.x = 0.5;
    firstTent.y = 0.25;
    if (medicalTent.parentAnchor) {
      medicalTent.parentAnchor = {
        ...medicalTent.parentAnchor,
        xM: firstTent.x,
        yM: firstTent.y,
        widthM: firstTent.widthM,
        heightM: firstTent.depthM,
      };
    }
  }

  const addDevice = (
    id: string,
    variantId: string,
    x: number,
    y: number,
    widthM: number,
    depthM: number,
    elevationM?: number,
    extraConfig?: Record<string, unknown>,
  ): EnvironmentAssetInstance => {
    const variant = hardwareVariantById(variantId)!;
    return {
      id,
      slug: variant.slug,
      x,
      y,
      widthM,
      depthM,
      mount: elevationM === undefined ? { kind: 'floor' } : { kind: 'environment', elevationM },
      config: { ...variant.defaultConfig, ...(extraConfig ?? {}) },
    };
  };

  hostRoom.instances = [
    ...(hostRoom.instances ?? []),
    {
      id: `${prefix}:rdwc-shell`,
      slug: 'grow-tent',
      x: 2.15,
      y: 0.25,
      widthM: size.widthM,
      depthM: size.depthM,
      mount: { kind: 'floor' },
    },
    addDevice(`${prefix}:garage-hvac`, 'hvac-mini-split-12k', 3.75, 0.0, 1.0, 0.35, 2.05, {
      dayTempC: 21,
      nightTempC: 19,
    }),
    addDevice(`${prefix}:garage-dehum`, 'dehum-commercial-overhead', 3.8, 3.2, 0.75, 0.5, 2.1, {
      targetRhPct: 50,
    }),
    addDevice(`${prefix}:garage-ro-sump`, 'reservoir-sump-100', 4.05, 1.35, 0.75, 0.65),
    {
      id: `${prefix}:garage-work-bench`,
      slug: 'grow-bench',
      x: 3.65,
      y: 0.25,
      widthM: 1.15,
      depthM: 0.65,
      mount: { kind: 'floor' },
    },
    addDevice(`${prefix}:garage-hub`, 'controller-vpd-hub', 0.0, 2.15, 0.16, 0.16, 1.42),
  ];

  // Extract the second tent portal and wire a complete 5-Gal RDWC Autoflower interior
  const rdwcPortal = extractStructurePortals(hostRoom.plan, hostRoom.id, [medicalTent], hostRoom)
    .find((p) => p.instanceId === `${prefix}:rdwc-shell`)!;
  const rdwcTent = makeEnvironment(
    farmId,
    {
      ...buildPortalEnvironmentInput(hostRoom, rdwcPortal),
      label: '4×4 RDWC Hydro Autoflower Tent',
      usableHeightM: size.heightM,
    },
    `${prefix}:rdwc-tent`,
    SHOWCASE_STAMP,
  );
  rdwcTent.instances = [
    addDevice(`${prefix}:rdwc:led`, 'led-quantum-board', 0.125, 0.125, 1.0, 1.0, 1.58, {
      watts: 450,
      ppfUmolS: 1170,
      dimmerPct: 100,
      photoperiodH: 20,
    }),
    addDevice(`${prefix}:rdwc:fan`, 'fan-inline-duct-6', 0.8, 0.05, 0.4, 0.2, 1.85, {
      exhaustRouting: 'outdoor',
    }),
    addDevice(`${prefix}:rdwc:clip-nw`, 'fan-oscillating-clip', 0.02, 0.04, 0.22, 0.22, 1.08),
    addDevice(`${prefix}:rdwc:clip-se`, 'fan-oscillating-clip', 1.0, 0.96, 0.22, 0.22, 1.08),
    addDevice(`${prefix}:rdwc:dehum`, 'dehum-compact-floor', 0.8, 0, 0.4, 0.35),
    addDevice(`${prefix}:rdwc:hub`, 'controller-vpd-hub', 0, 0.92, 0.14, 0.14, 1.25),
  ];
  // 2x2 RDWC 5-gal buckets in the back-left corner, clear of floor appliances & doorway
  rdwcTent.plan.ground['0,0'] = 'rdwc-bucket';
  rdwcTent.plan.ground['2,0'] = 'rdwc-bucket';
  rdwcTent.plan.ground['0,2'] = 'rdwc-bucket';
  rdwcTent.plan.ground['2,2'] = 'rdwc-bucket';
  const autoId = extendedCropBySlug('cannabis-autoflower')!.id;
  rdwcTent.plan.planting['0,0'] = autoId;
  rdwcTent.plan.planting['2,0'] = autoId;
  rdwcTent.plan.planting['0,2'] = autoId;
  rdwcTent.plan.planting['2,2'] = autoId;
  rdwcTent.plan.vesselConfigs = {
    'rdwc-bucket@0,0': { medium: 'dwc-rdwc', volumeL: 20, regimenId: 'dwc-rdwc-bucket', training: 'lst' },
    'rdwc-bucket@2,0': { medium: 'dwc-rdwc', volumeL: 20, regimenId: 'dwc-rdwc-bucket', training: 'lst' },
    'rdwc-bucket@0,2': { medium: 'dwc-rdwc', volumeL: 20, regimenId: 'dwc-rdwc-bucket', training: 'lst' },
    'rdwc-bucket@2,2': { medium: 'dwc-rdwc', volumeL: 20, regimenId: 'dwc-rdwc-bucket', training: 'lst' },
  };

  // Refine Tent 1 rigging: sleek pole-mounted VPD hub + diagonal oscillating canopy clip fans
  // + full 4-plant living-soil SCROG canopy inside the 3×3 bed
  const hubInst = medicalTent.instances?.find((inst) => inst.slug === 'sensor-node');
  if (hubInst) {
    hubInst.widthM = 0.14;
    hubInst.depthM = 0.14;
    hubInst.y = 0.92;
  }
  medicalTent.instances = [
    ...(medicalTent.instances ?? []),
    addDevice(`${prefix}:soil:clip-nw`, 'fan-oscillating-clip', 0.02, 0.04, 0.22, 0.22, 1.05),
    addDevice(`${prefix}:soil:clip-se`, 'fan-oscillating-clip', 1.0, 0.96, 0.22, 0.22, 1.05),
  ];
  const hybridId = extendedCropBySlug('cannabis-hybrid')!.id;
  const indicaId = extendedCropBySlug('cannabis-indica')!.id;
  medicalTent.plan.planting['0,0'] = indicaId;
  medicalTent.plan.planting['2,0'] = hybridId;
  medicalTent.plan.planting['0,2'] = hybridId;
  medicalTent.plan.planting['2,2'] = indicaId;

  hostRoom.brainstorm = { pins: FARM102_HOST_PINS, strokes: [], variants: [] };
  medicalTent.brainstorm = { pins: FARM102_SOIL_PINS, strokes: [], variants: [] };
  rdwcTent.brainstorm = { pins: FARM102_RDWC_PINS, strokes: [], variants: [] };

  return siteForEnvironments(farmId, [
    stampMidSeasonDates(hostRoom),
    stampMidSeasonDates(medicalTent),
    stampMidSeasonDates(rdwcTent),
  ]);
}

function buildTemplateShowcaseSite(
  farmId: number,
  archetype: ArchetypeId,
  templateId: string,
  label: string,
  idSuffix: string,
): SitePlan {
  const template = templates.find((entry) => entry.id === templateId);
  if (!template) throw new Error(`Missing showcase template: ${templateId}`);
  const empty = makeEnvironment(
    farmId,
    {
      archetype,
      label,
      widthM: template.widthM ?? archetypes[archetype].defaultFootprint.wM,
      heightM: template.heightM ?? archetypes[archetype].defaultFootprint.hM,
      cellM: 0.25,
    },
    `demo:v4:${farmId}:${idSuffix}`,
    SHOWCASE_STAMP,
  );
  const env = environmentForTemplate(empty, template, ALL_CROPS, new Date(SHOWCASE_STAMP)).environment;
  const pins = SHOWCASE_PINS[farmId];
  if (pins && pins.length > 0) {
    env.brainstorm = { pins, strokes: [], variants: [] };
  }
  return siteForEnvironments(farmId, [stampMidSeasonDates(env)]);
}

export const SHOWCASE_DEMO_FARMS: Farm[] = [
  {
    id: 101,
    name: 'Master Homestead & CEA Compound',
    description: '3-level Russian-doll showcase: Orchard → Garage, Warehouse, Walipini & Shade House → Medical Tent, Mushroom Chamber & Clone Tent + Shrimp RAS',
    lat: 45.5231,
    lng: -122.6765,
    areHa: 0.045,
    soilType: 'loam',
    locationLabel: 'Willamette Valley, OR',
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 102,
    name: 'Garage + Dual 4×4 Medical Tents',
    description: '2-level lung-room garage hosting a 4×4 Living Soil + KNF Medical Tent and a 4×4 5-Gal RDWC Hydro Autoflower Tent with live VPD & exhaust controls',
    lat: 45.5295,
    lng: -122.6585,
    areHa: 0.002,
    soilType: null,
    locationLabel: 'Portland, OR',
    createdAt: '2026-12-02T00:00:00.000Z',
  },
  {
    id: 103,
    name: 'Whiteleg Shrimp RAS Hall',
    description: 'Closed-loop brackish (15 ppt) biofloc shrimp raceways with drum filter, air blower, VPD controller, and live salinity guardrail',
    lat: 29.7604,
    lng: -95.3698,
    areHa: 0.011,
    soilType: null,
    locationLabel: 'Gulf Coast, TX',
    createdAt: '2026-12-03T00:00:00.000Z',
  },
  {
    id: 104,
    name: 'Aquaponics Raft House',
    description: 'Freshwater (0 ppt) recirculating fish/prawn tank coupled to dual DWC lettuce & basil rafts inside a polycarbonate gable house',
    lat: 33.4484,
    lng: -112.074,
    areHa: 0.006,
    soilType: null,
    locationLabel: 'Phoenix, AZ',
    createdAt: '2026-12-04T00:00:00.000Z',
  },
  {
    id: 105,
    name: 'Outdoor Aquaculture Pond',
    description: 'Lined outdoor aquaculture pond with paddlewheel aerator, floating rafts, and bankside beds under live solar & weather optics',
    lat: 30.2672,
    lng: -97.7431,
    areHa: 0.025,
    soilType: 'clay',
    locationLabel: 'Central Texas',
    createdAt: '2026-12-05T00:00:00.000Z',
  },
  {
    id: 106,
    name: 'Mushroom Fruiting House',
    description: 'Dedicated white-FRP fruiting room at 94% RH with overhead ultrasonic fogger, cool-blue pinning LEDs, and multi-tier oyster/shiitake racks',
    lat: 47.6062,
    lng: -122.3321,
    areHa: 0.005,
    soilType: null,
    locationLabel: 'Puget Sound, WA',
    createdAt: '2026-12-06T00:00:00.000Z',
  },
  {
    id: 107,
    name: '50% Shade Medicinal Nursery',
    description: 'Rain-permeable cedar & shade-cloth nursery protecting chamomile, lavender, lemon balm, echinacea, and calendula from summer heat peaks',
    lat: 38.5816,
    lng: -121.4944,
    areHa: 0.006,
    soilType: 'loam',
    locationLabel: 'Sacramento Valley, CA',
    createdAt: '2026-12-07T00:00:00.000Z',
  },
  {
    id: 108,
    name: 'Winter Walipini Greenhouse',
    description: 'Passive-solar earth-bermed greenhouse with masonry north thermal wall, black water barrels, and pitched south glazing for 4-season growing',
    lat: 40.015,
    lng: -105.2705,
    areHa: 0.006,
    soilType: 'loam',
    locationLabel: 'Boulder, CO',
    createdAt: '2026-12-08T00:00:00.000Z',
  },
  {
    id: 109,
    name: 'Urban Rooftop Terrace',
    description: 'Parapet balcony & rooftop deck planted in breathable fabric pots and elevated benches — container & micro-hydro urban growing',
    lat: 40.7128,
    lng: -74.006,
    areHa: 0.002,
    soilType: null,
    locationLabel: 'Brooklyn, NY',
    createdAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 110,
    name: 'Food Forest Orchard',
    description: 'Multi-strata perennial orchard guild on foothills terrain (fetch live 3D DEM slopes in Land Studio!) with tree canopy shading understory berries & herbs',
    lat: 40.015,
    lng: -105.2928,
    areHa: 0.06,
    soilType: 'loam',
    locationLabel: 'Rocky Mountain Foothills, CO',
    createdAt: '2026-12-10T00:00:00.000Z',
  },
  {
    id: 111,
    name: 'Houseplant Glass Cabinet & Rack',
    description: 'Illuminated matte-black glass display cabinet & shelf for Monstera, Pothos, Fiddle-Leaf Fig, Calathea, Orchid, and Jade with cardinal window DLI',
    lat: 45.5231,
    lng: -122.6765,
    areHa: 0.0005,
    soilType: null,
    locationLabel: 'Indoor Living Room',
    createdAt: '2026-12-11T00:00:00.000Z',
  },
  {
    id: 112,
    name: '40 ft ISO Container Farm',
    description: 'Standalone 40 ft insulated vertical hydroponic shipping container with 4-tier LED racks, CO₂ cylinder, HVAC, and narrow service aisle',
    lat: 42.3601,
    lng: -71.0589,
    areHa: 0.003,
    soilType: null,
    locationLabel: 'Boston, MA',
    createdAt: '2026-12-12T00:00:00.000Z',
  },
];

let cachedShowcaseSites: Record<number, SitePlan> | null = null;

export function buildShowcaseDemoSites(): Record<number, SitePlan> {
  if (!cachedShowcaseSites) {
    const compound = buildMasterHomesteadCompound(101);
    for (const env of compound.environments) stampMidSeasonDates(env);

    cachedShowcaseSites = {
      101: compound,
      102: buildDualMedicalGarageSite(102),
      103: buildTemplateShowcaseSite(103, 'shrimp-ras', 'shrimp-ras-raceways', 'Whiteleg Shrimp RAS Hall', 'shrimp-ras'),
      104: buildTemplateShowcaseSite(104, 'aquaponics-house', 'aquaponics-raft-house', 'Aquaponics Raft House', 'aquaponics'),
      105: buildTemplateShowcaseSite(105, 'aquaculture-pond', 'aquaculture-pond-layout', 'Outdoor Aquaculture Pond', 'aqua-pond'),
      106: buildTemplateShowcaseSite(106, 'mushroom-house', 'mushroom-fruiting-house', 'Mushroom Fruiting House', 'mushroom-house'),
      107: buildTemplateShowcaseSite(107, 'shade-house', 'shade-house-nursery', '50% Shade Medicinal Nursery', 'shade-house'),
      108: buildTemplateShowcaseSite(108, 'passive-solar-greenhouse', 'passive-solar-beds', 'Winter Walipini Greenhouse', 'walipini'),
      109: buildTemplateShowcaseSite(109, 'urban-terrace', 'urban-terrace-containers', 'Urban Rooftop Terrace', 'urban-terrace'),
      110: buildTemplateShowcaseSite(110, 'orchard-food-forest', 'orchard-food-forest-guild', 'Food Forest Orchard', 'orchard'),
      111: buildTemplateShowcaseSite(111, 'houseplant-zone', 'houseplant-cabinet-shelf', 'Houseplant Glass Cabinet & Rack', 'houseplant'),
      112: buildTemplateShowcaseSite(112, 'container-farm', 'container-farm-greens', '40 ft ISO Container Farm', 'container'),
    };
  }
  return structuredClone(cachedShowcaseSites);
}

export function buildShowcaseSeedPlans(): Record<number, PlanState> {
  const sites = buildShowcaseDemoSites();
  const out: Record<number, PlanState> = {};
  for (const [id, site] of Object.entries(sites)) {
    out[Number(id)] = legacyPlanForEnvironment(site.environments[0]!);
  }
  return out;
}
