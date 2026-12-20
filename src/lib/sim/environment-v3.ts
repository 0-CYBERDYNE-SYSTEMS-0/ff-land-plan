import { archetypes } from '@/creative/archetypes';
import { MAX_ENVIRONMENT_NESTING_DEPTH } from '@/lib/structurePortals';
import { saturationVaporPressureKPa } from '@/lib/worldInspection';
import type { Environment, EnvironmentArchetype, ExhaustRouting } from '@/types';
import {
  DEFAULT_OUTDOOR_CO2_PPM, DEFAULT_OUTDOOR_RH_PCT, effectivePhotoperiodH,
  type ClimateEquipmentInput, type EnvironmentClimateDay, type OutdoorClimateDay,
} from './environment-climate';
import { resolveInstanceExhaustRouting } from './equipment';

export const CLIMATE_MODEL_V3 = 'environment-v3';

export interface EnvironmentV3NodeInput {
  environment: Environment;
  equipment: ClimateEquipmentInput;
  exhaustRouting?: ExhaustRouting;
  leafTempOffsetC?: number;
  transpirationKgDay?: number;
  leafAreaIndex?: number;
  dehumElectricalKw?: number;
  modelOverrides?: Partial<Pick<EnvironmentArchetype, 'coverTransmission' | 'uValueWm2K'>>;
}

export interface EnvironmentV3DayResult extends EnvironmentClimateDay {
  model: typeof CLIMATE_MODEL_V3;
  parentEnvironmentId: string | null;
  nestingDepth: number;
  ambientSource: 'outdoor' | 'parent';
  airVpdKPa: number;
  canopyVpdKPa: number;
  leafTempOffsetC: number;
  dehumRemovedKgDay: number;
  dehumReheatW: number;
  rejectedSensibleToParentW: number;
  rejectedMoistureToParentKgDay: number;
  receivedChildSensibleW: number;
  receivedChildMoistureKgDay: number;
}

type Previous = Pick<EnvironmentClimateDay, 'tMinC' | 'tMaxC' | 'rhPct' | 'co2Ppm'>;
type OrderedNode = { input: EnvironmentV3NodeInput; parentId: string | null; depth: number };
type Loads = { watts: number; kgDay: number };

const LATENT_W_PER_KG_DAY = 2.45e6 / 86400;

function bound(value: number | undefined, fallback = 0, min = 0, max = 1e9): number {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value!)) : fallback;
}

function saturationKgM3(tempC: number): number {
  return 2.167 * saturationVaporPressureKPa(tempC) / (tempC + 273.15);
}

// Visit siblings in ID order. Break cycles at the smallest cycle member and
// start a new outdoor boundary for any fifth level, retaining every record.
function orderNodes(nodes: readonly EnvironmentV3NodeInput[]): OrderedNode[] {
  const byId = new Map(nodes.map((node) => [node.environment.id, node]));
  const ordered = new Map<string, OrderedNode>();
  for (const id of [...byId.keys()].sort()) {
    const path = new Map<string, number>();
    let cursor: string | undefined = id;
    while (cursor && byId.has(cursor) && !ordered.has(cursor)) {
      if (path.has(cursor)) {
        const root = [...path.keys()].slice(path.get(cursor)).sort()[0]!;
        ordered.set(root, { input: byId.get(root)!, parentId: null, depth: 1 });
        break;
      }
      path.set(cursor, path.size);
      cursor = byId.get(cursor)!.environment.parentEnvironmentId;
    }
    // Trace only to the chosen boundary. Any remaining cycle members
    // will be visited by the outer loop with that boundary already solved.
    const chain: string[] = [];
    for (const key of path.keys()) {
      if (ordered.has(key)) break;
      chain.push(key);
    }
    for (const child of chain.reverse()) {
      const input = byId.get(child)!;
      const parent = ordered.get(input.environment.parentEnvironmentId ?? '');
      const nested = parent && parent.depth < MAX_ENVIRONMENT_NESTING_DEPTH;
      ordered.set(child, {
        input, parentId: nested ? parent.input.environment.id : null, depth: nested ? parent.depth + 1 : 1,
      });
    }
  }
  return [...ordered.values()].sort((a, b) => a.depth - b.depth || a.input.environment.id.localeCompare(b.input.environment.id));
}

function solveNode(
  node: OrderedNode, ambient: OutdoorClimateDay, previous: Previous | undefined, received: Loads,
): EnvironmentV3DayResult {
  const { input, parentId, depth } = node;
  const { environment: env, equipment: eq, modelOverrides } = input;
  const type = archetypes[env.archetype];
  const open = type.kind === 'open';
  const sealed = type.kind === 'sealed';
  const setpoints = { ...type.setpoints, ...env.setpoints };
  const width = bound(env.widthM, type.defaultFootprint.wM, 0.1, 10000);
  const depthM = bound(env.heightM, type.defaultFootprint.hM, 0.1, 10000);
  const height = bound(env.layout?.usableHeightM, type.defaultUsableHeightM ?? type.volumePerM2, 0.1, 10000);
  const area = width * depthM;
  const volume = area * height;
  const uValue = bound(modelOverrides?.uValueWm2K, type.uValueWm2K, 0.01, 50);
  const ua = uValue * (2 * area + 2 * (width + depthM) * height);
  const baseAch = open ? 0 : type.achInfiltration + bound(eq.achBoost, 0, 0, 60);
  const lo = bound(ambient.tMinC, 20, -80, 80);
  const hi = bound(ambient.tMaxC, lo, lo, 80);
  const ambientRh = bound(ambient.rhPct, DEFAULT_OUTDOOR_RH_PCT, 0, 100);
  const ambientWater = saturationKgM3((lo + hi) / 2) * ambientRh / 100 * volume;
  const initialWater = previous
    ? saturationKgM3((bound(previous.tMinC, lo, -80, 80) + bound(previous.tMaxC, hi, -80, 80)) / 2)
      * bound(previous.rhPct, ambientRh, 0, 100) / 100 * volume
    : ambientWater;
  const transmission = sealed ? 0 : bound(modelOverrides?.coverTransmission, type.coverTransmission, 0, 1);
  const natural = bound(ambient.dliNaturalMol, 0, 0, 80) * transmission;
  const solarW = natural / 0.0864 * 0.6 * area;
  const hours = effectivePhotoperiodH(env, eq.photoperiodH);
  const lightHeatW = bound(eq.lightingW) * 0.6 * hours / 24;
  const supplemental = bound(eq.ppfdUmol) * hours * 0.0036;
  const transpiration = bound(input.transpirationKgDay);
  const passiveW = lightHeatW + received.watts - transpiration * LATENT_W_PER_KG_DAY;
  const heatC = bound(setpoints.heatC, -80, -80, 80);
  const coolC = bound(setpoints.coolC, 80, heatC, 80);

  function thermal(airC: number, loadW: number) {
    if (open) return { temp: airC, heatW: 0, ach: 0 };
    function atAch(ach: number) {
      const conductance = Math.max(1, ua + 1.2 * 1005 * volume * ach / 3600);
      const heatW = bound((heatC - airC) * conductance - loadW, 0, 0, bound(eq.heatingKw) * 1000);
      const coolW = bound(loadW - (coolC - airC) * conductance, 0, 0, bound(eq.coolingKw) * 1000);
      return { temp: bound(airC + (loadW + heatW - coolW) / conductance, airC, -80, 80), heatW, ach };
    }
    const result = atAch(baseAch);
    if (type.kind !== 'protected' || result.temp <= coolC) return result;
    return atAch(baseAch + Math.max(0, type.achVented - baseAch) * Math.min(1, (result.temp - coolC) / 5));
  }

  const capacity = open ? 0 : bound(eq.dehumLpd);
  const targetRh = bound(eq.dehumDerateBelowRh, 50, 1, 100);
  // Rated compressor power is duty-cycled with condensate production.
  const compressorW = bound(input.dehumElectricalKw) * 1000;
  function balance(removed: number) {
    const reheat = removed * LATENT_W_PER_KG_DAY + (capacity ? compressorW * (removed / capacity) : 0);
    const night = thermal(lo, passiveW + reheat);
    const day = thermal(hi, passiveW + reheat + solarW);
    const mean = (night.temp + day.temp) / 2;
    const ach = (night.ach + day.ach) / 2;
    const exchanges = ach * 24;
    const leakage = open ? 1 : -Math.expm1(-exchanges);
    const retention = open ? 0 : exchanges > 0 ? leakage / exchanges : 1;
    const saturated = saturationKgM3(mean) * volume;
    // Integrate constant kg/day sources and sinks over the same air exchanges.
    const available = initialWater * (1 - leakage) + ambientWater * leakage
      + (transpiration + received.kgDay) * retention;
    const humidifierTarget = saturated * bound(eq.humidifierTargetRh, 0, 0, 100) / 100;
    const added = retention ? bound((humidifierTarget - available) / retention, 0, 0, bound(eq.humidifierLpd)) : 0;
    const water = available + (added - removed) * retention;
    return { night, day, mean, ach, leakage, retention, removed, reheat, added,
      rh: 100 * water / saturated, excess: water - saturated * targetRh / 100 };
  }

  // Solve for the largest daily removal that still respects the humidistat
  // at the reheated temperature. Surplus above saturation condenses passively.
  let state = balance(0);
  if (capacity > 0 && state.excess > 0) {
    let upper = capacity;
    const full = balance(capacity);
    if (full.excess >= 0) state = full;
    else for (let i = 0; i < 48; i++) {
      const trial = balance((state.removed + upper) / 2);
      if (trial.excess >= 0) state = trial;
      else upper = trial.removed;
    }
  }
  const { night, day, mean, ach, leakage, retention, removed, reheat, added } = state;
  const rhPct = bound(state.rh, ambientRh, 0, 100);
  const leafTempOffsetC = bound(input.leafTempOffsetC, -1.5, -20, 20);
  const svp = saturationVaporPressureKPa(mean);
  const vapor = svp * rhPct / 100;
  const airVpdKPa = Math.max(0, svp - vapor);
  const canopyVpdKPa = Math.max(0, saturationVaporPressureKPa(mean + leafTempOffsetC) - vapor);
  const ambientCo2 = bound(ambient.co2Ppm, DEFAULT_OUTDOOR_CO2_PPM, 350, 1500);
  let co2Ppm = ambientCo2;
  if (sealed) {
    const initial = bound(previous?.co2Ppm, ambientCo2, 350, 1500);
    const passive = initial * (1 - leakage) + ambientCo2 * leakage - bound(input.leafAreaIndex) * 3 * retention;
    const target = bound(setpoints.co2Ppm ?? eq.co2TargetPpm ?? undefined, 350, 350, 1500);
    const supply = bound(eq.co2KgDay) * retention / (1.84e-6 * volume);
    co2Ppm = bound(passive + Math.min(supply, Math.max(0, target - passive)), ambientCo2, 350, 1500);
  }
  const returns = parentId && (input.exhaustRouting ?? resolveInstanceExhaustRouting(env)) === 'parent-room';
  const heatW = (night.heatW + day.heatW) / 2;
  const rainMm = open ? bound(ambient.precipMm, 0, 0, 500) : 0;
  const active = lightHeatW + supplemental + heatW + removed + added + bound(eq.achBoost) + bound(eq.coolingKw) + bound(eq.co2KgDay);
  return {
    model: CLIMATE_MODEL_V3, parentEnvironmentId: parentId, nestingDepth: depth,
    ambientSource: parentId ? 'parent' : 'outdoor',
    tMinC: night.temp, tMaxC: day.temp, rhPct, ach, co2Ppm, rainMm,
    airVpdKPa, canopyVpdKPa, leafTempOffsetC, vpdKPa: airVpdKPa,
    dliMol: Math.min(type.maxDliMol, natural + supplemental),
    dliAvailable: ambient.dliNaturalMol !== undefined || supplemental > 0 || sealed,
    leafWetHours: open ? (rainMm > 0 ? 24 : 0) : bound((rhPct - 80) * 1.2, 0, 0, 24),
    etFactor: open ? 1 : bound(1 + 0.15 * (airVpdKPa - 1) + 0.008 * ach, 1, 0.35, 1.3),
    provenance: { source: 'model-estimate', derivedFrom: active > 0 ? 'equipment' : 'archetype' },
    dehumRemovedKgDay: removed, dehumReheatW: reheat,
    rejectedSensibleToParentW: returns ? lightHeatW + reheat + heatW : 0,
    rejectedMoistureToParentKgDay: returns ? Math.max(0, transpiration + added - removed) : 0,
    receivedChildSensibleW: received.watts, receivedChildMoistureKgDay: received.kgDay,
  };
}

export function solveEnvironmentTreeDay(
  nodes: readonly EnvironmentV3NodeInput[], outdoor: OutdoorClimateDay,
  previousByEnvId: Readonly<Record<string, Previous>> = {},
): Record<string, EnvironmentV3DayResult> {
  const ordered = orderNodes(nodes);
  const results = new Map<string, EnvironmentV3DayResult>();
  const loads = new Map<string, Loads>();
  function solve(node: OrderedNode) {
    const id = node.input.environment.id;
    const parent = node.parentId ? results.get(node.parentId) : undefined;
    const ambient = parent ? {
      tMinC: parent.tMinC, tMaxC: parent.tMaxC, rhPct: parent.rhPct, co2Ppm: parent.co2Ppm,
      dliNaturalMol: parent.dliMol, precipMm: 0,
    } : outdoor;
    const day = solveNode(node, ambient, previousByEnvId[id], loads.get(id) ?? { watts: 0, kgDay: 0 });
    results.set(id, day);
    return day;
  }
  for (const node of ordered) solve(node);
  // One upward exchange, followed by a boundary refresh. Never feed the
  // refreshed child loads back into the same day a second time.
  for (const node of [...ordered].reverse()) {
    const id = node.input.environment.id;
    const day = loads.has(id) ? solve(node) : results.get(id)!;
    if (!node.parentId) continue;
    const load = loads.get(node.parentId) ?? { watts: 0, kgDay: 0 };
    load.watts += day.rejectedSensibleToParentW;
    load.kgDay += day.rejectedMoistureToParentKgDay;
    loads.set(node.parentId, load);
  }
  for (const node of ordered) {
    if (!node.parentId) continue;
    const sent = results.get(node.input.environment.id)!;
    const refreshed = solve(node);
    // Report the exchange already booked by the parent, not the hypothetical
    // next iteration under the new boundary conditions.
    refreshed.rejectedSensibleToParentW = sent.rejectedSensibleToParentW;
    refreshed.rejectedMoistureToParentKgDay = sent.rejectedMoistureToParentKgDay;
  }
  return Object.fromEntries(results);
}
