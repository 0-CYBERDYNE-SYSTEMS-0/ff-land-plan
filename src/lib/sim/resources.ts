import { archetypes } from '@/creative/archetypes';
import { assetLibrary } from '@/data/assets';
import { growingTargetKey } from '@/lib/growingTargets';
import type { Environment, GrowingTargetRef, PlanState } from '@/types';
import type { EquipmentTerms } from './equipment';
import { effectivePhotoperiodH, environmentDay, type OutdoorClimateDay } from './environment-climate';

export interface WorldResourceDemand {
  worldId: string;
  waterL: number;
  electricityKwh: number;
  peakPowerKw: number;
  co2Kg: number;
}

export interface WorldResourceAllocation {
  worldId: string;
  waterL: number;
  electricityKwh: number;
  co2Kg: number;
  waterShortL: number;
  electricityShortKwh: number;
  co2ShortKg: number;
}

type Rect = { left: number; right: number; top: number; bottom: number };

// Integrate merged vertical strips between successive footprint edges.
function unionArea(rects: Rect[]): number {
  const edges = [...new Set(rects.flatMap(r => [r.left, r.right]))].sort((a, b) => a - b);
  let area = 0;
  for (let i = 1; i < edges.length; i++) {
    const x = edges[i - 1]!;
    const next = edges[i]!;
    let end = -Infinity;
    for (const r of rects.filter(r => r.left <= x && r.right >= next).sort((a, b) => a.top - b.top)) {
      area += (next - x) * Math.max(0, r.bottom - Math.max(end, r.top));
      end = Math.max(end, r.bottom);
    }
  }
  return area;
}

/** Mounted lights only. An environment lamp addresses the floor once. */
export function conservedTargetLightingV2(environment: Environment, target: GrowingTargetRef = { kind: 'floor' }) {
  const plane = target.kind === 'floor'
    ? { x: 0, y: 0, widthM: environment.widthM, depthM: environment.heightM }
    : environment.layout?.growingSpaces.find(s => s.id === target.growingSpaceId && s.levels.some(l => l.id === target.levelId));
  if (!plane || !(plane.widthM > 0 && plane.depthM > 0)) throw new RangeError('Missing or empty target plane');
  const targetAreaM2 = plane.widthM * plane.depthM;
  const seen = new Set<string>();
  const rectangles: Rect[] = [];
  let emittedPpfUmolS = 0;
  let deliveredPpfUmolS = 0;
  let lightingElectricalW = 0;
  for (const light of environment.instances ?? []) {
    if (seen.has(light.id)) continue;
    seen.add(light.id);
    const mount = light.mount.kind === 'environment' ? { kind: 'floor' } as const : light.mount;
    if (growingTargetKey(mount) !== growingTargetKey(target)) continue;
    const p = assetLibrary.find(a => a.slug === light.slug)?.physics;
    if (p?.kind !== 'light') continue;
    const photons = p.watts * p.efficacyUmolJ;
    emittedPpfUmolS += photons;
    lightingElectricalW += p.watts;
    const footprint = p.footprintM2 > 0 && Number.isFinite(p.footprintM2) ? p.footprintM2 : 0;
    if (footprint <= 0) continue;
    const aspect = light.widthM > 0 && light.depthM > 0 && Number.isFinite(light.widthM / light.depthM)
      ? light.widthM / light.depthM
      : 1;
    const w = Math.sqrt(footprint * aspect);
    const h = footprint / w;
    const cx = light.x + light.widthM / 2;
    const cy = light.y + light.depthM / 2;
    const left = Math.max(plane.x, cx - w / 2);
    const right = Math.min(plane.x + plane.widthM, cx + w / 2);
    const top = Math.max(plane.y, cy - h / 2);
    const bottom = Math.min(plane.y + plane.depthM, cy + h / 2);
    if (right > left && bottom > top) {
      rectangles.push({ left, right, top, bottom });
      deliveredPpfUmolS += photons * Math.min(1, (right - left) * (bottom - top) / footprint);
    }
  }
  const sensibleW = lightingElectricalW * 0.6;
  return {
    model: 'assets-v2' as const, targetAreaM2, emittedPpfUmolS, deliveredPpfUmolS,
    spilloverPpfUmolS: emittedPpfUmolS - deliveredPpfUmolS,
    meanPpfdUmol: deliveredPpfUmolS / targetAreaM2,
    coveredFraction: Math.min(1, unionArea(rectangles) / targetAreaM2),
    lightingElectricalW, sensibleW, parHeatW: lightingElectricalW - sensibleW, lightHeatW: sensibleW,
  };
}

function quantity(n: number): number {
  if (!Number.isFinite(n) || n < 0) throw new RangeError('Expected a finite non-negative resource quantity');
  return n;
}

export function computeDailyResourceDemand(
  environment: Environment, outdoor: OutdoorClimateDay, equipment: EquipmentTerms, waterDemandL: number,
  opts: { tariffPerKwh?: number; currency?: string } = {},
) {
  const a = archetypes[environment.archetype];
  const points = { ...a.setpoints, ...environment.setpoints };
  const passive = environmentDay(environment, outdoor, { ...equipment, heatingKw: 0, coolingKw: 0 });
  const lightingKw = quantity(equipment.lightingW) / 1000;
  const hours = effectivePhotoperiodH(environment, equipment.photoperiodH);
  const lightingKwh = lightingKw * hours;
  // Two 12-hour calls at nameplate input. Combined HVAC nameplates count once.
  const calls = [passive.tMinC, passive.tMaxC].filter(t => a.kind !== 'open' && (
    (equipment.heatingKw > 0 && points.heatC !== undefined && t < points.heatC)
    || (equipment.coolingKw > 0 && points.coolC !== undefined && t > points.coolC)
  ));
  const hvacKw = calls.length ? quantity(equipment.coolingElectricalKw) : 0;
  const hvacKwh = hvacKw * 12 * calls.length;
  const tariffPerKwh = opts.tariffPerKwh === undefined ? null : quantity(opts.tariffPerKwh);
  const target = points.co2Ppm ?? equipment.co2TargetPpm;
  return {
    model: 'resources-v1' as const, worldId: environment.id, waterL: quantity(waterDemandL),
    electricityKwh: quantity(lightingKwh + hvacKwh), peakPowerKw: (hours ? lightingKw : 0) + hvacKw,
    co2Kg: a.kind === 'sealed' && target !== null && target > (outdoor.co2Ppm ?? 420) ? quantity(equipment.co2KgDay) : 0,
    lightingKwh, hvacKwh, tariffPerKwh, currency: opts.currency ?? null,
    tariffIsUserSupplied: tariffPerKwh !== null, co2FertilizationAppliedToCrop: false as const,
  } satisfies WorldResourceDemand & Record<string, unknown>;
}

type Demand = ReturnType<typeof computeDailyResourceDemand>;
export interface DailyResourceLedger {
  worldId: string;
  water: { startL: number; inflowL: number; deliveredL: number; lossL: number; endL: number; residualL: number; shortL: number };
  electricity: {
    demandKwh: number; suppliedKwh: number; peakDemandKw: number; lightingKwh: number; hvacKwh: number;
    estimatedCost: number | null; currency: string | null; shortKwh: number;
  };
  co2: { startKg: number; suppliedKg: number; usedKg: number; endKg: number; residualKg: number; shortKg: number };
  tariffIsUserSupplied: boolean;
  co2FertilizationAppliedToCrop: false;
}

/** Allocations cap withdrawals. Only explicit inflows restock a store. */
export function stepResourceLedger(
  prev: DailyResourceLedger | null, demand: Demand, allocation: WorldResourceAllocation,
  inflow: { waterL: number; co2Kg: number; lossL?: number },
): DailyResourceLedger {
  if (allocation.worldId !== demand.worldId || (prev && prev.worldId !== demand.worldId)) throw new Error('World mismatch');
  const startL = prev?.water.endL ?? 0;
  const inflowL = quantity(inflow.waterL);
  const available = quantity(startL + inflowL);
  const deliveredL = Math.min(available, quantity(allocation.waterL), quantity(demand.waterL));
  const lossL = Math.min(available - deliveredL, quantity(inflow.lossL ?? 0));
  const endL = available - deliveredL - lossL;
  const startKg = prev?.co2.endKg ?? 0;
  const suppliedKg = quantity(inflow.co2Kg);
  const usedKg = Math.min(quantity(startKg + suppliedKg), quantity(allocation.co2Kg), quantity(demand.co2Kg));
  const endKg = startKg + suppliedKg - usedKg;
  const suppliedKwh = Math.min(quantity(allocation.electricityKwh), quantity(demand.electricityKwh));
  return {
    worldId: demand.worldId, tariffIsUserSupplied: demand.tariffIsUserSupplied, co2FertilizationAppliedToCrop: false,
    water: { startL, inflowL, deliveredL, lossL, endL, residualL: startL + inflowL - deliveredL - lossL - endL,
      shortL: demand.waterL - deliveredL },
    electricity: { demandKwh: demand.electricityKwh, suppliedKwh, peakDemandKw: demand.peakPowerKw,
      lightingKwh: demand.lightingKwh, hvacKwh: demand.hvacKwh, currency: demand.currency,
      estimatedCost: demand.tariffPerKwh === null ? null : quantity(suppliedKwh * demand.tariffPerKwh),
      shortKwh: demand.electricityKwh - suppliedKwh },
    co2: { startKg, suppliedKg, usedKg, endKg, residualKg: startKg + suppliedKg - usedKg - endKg,
      shortKg: demand.co2Kg - usedKg },
  };
}

export function buildEnvironmentDiagnostics(environment: Environment, plan: PlanState, equipment: EquipmentTerms) {
  const a = archetypes[environment.archetype];
  const points = { ...a.setpoints, ...environment.setpoints };
  const warnings: string[] = [];
  const spaces = environment.layout?.growingSpaces ?? [];
  if (a.dliMode === 'supplement-only' && !equipment.lightingW) warnings.push('No lamps for photosynthetic crops');
  if ((equipment.soilless || spaces.some(s => s.kind === 'hydro')) && !equipment.waterStoreL) warnings.push('Hydro needs a reservoir');
  if (points.heatC !== undefined && !equipment.heatingKw) warnings.push('No active heating');
  if (points.coolC !== undefined && !equipment.coolingKw) warnings.push('No active cooling');
  if (points.rhMaxPct !== undefined && !equipment.dehumLpd) warnings.push('No dehumidifier');
  if (points.co2Ppm !== undefined && !equipment.co2KgDay) warnings.push('No CO2 supply');
  for (const space of spaces) {
    if (space.kind !== 'rack') continue;
    for (const level of space.levels) {
      const key = growingTargetKey({ kind: 'growing-level', growingSpaceId: space.id, levelId: level.id });
      if (!Object.keys(plan.targets?.[key]?.planting ?? level.planting ?? {}).length) warnings.push('Unplanted tier ' + key);
    }
  }
  return { worldId: environment.id, widthM: plan.widthM, heightM: plan.heightM,
    usableHeightM: environment.layout?.usableHeightM ?? a.defaultUsableHeightM, equipment, warnings };
}
