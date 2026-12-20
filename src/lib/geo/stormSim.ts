// Clean-room parcel rainstorm & snowmelt event hydrology solver:
// - Green-Ampt (1911) / Mein-Larson (1973) infiltration capacity
// - Rawls, Brakensiek & Miller (1983) soil hydraulic defaults
// - Priority-Flood+epsilon finite depression storage (Barnes et al. 2014)
// - D8 topological runon routing with exact mass-balance closure (< 0.5%)
// Zero Math.random(), zero three imports, 100% Node/Vitest-safe.

import type { SoilProfile } from '@/lib/soil';
import type { HydrologyResult } from './hydrology';
import type {
  StormComparison,
  StormPresetId,
  StormScenarioInput,
  StormSimResult,
} from './landTypes';

export interface StormSoilParams {
  textureLabel: string;
  ksatMmHr: number;
  psiMm: number;
  porosity: number;
  residualTheta: number;
  awcMmPerCm: number;
  effectiveDepthCm: number;
  deltaTheta: number;
  maxStorageMm: number;
  summary: string;
}

export interface RunStormParams {
  heights: Float32Array;
  hydrology?: HydrologyResult;
  width: number;
  height: number;
  xStepM: number;
  yStepM: number;
  input: StormScenarioInput;
  soil?: SoilProfile | null;
}

export const STORM_UNCERTAINTY_NOTE = 'Screening-grade ungauged estimate (±50% discharge band)';

export const STORM_PRESETS: ReadonlyArray<StormScenarioInput> = [
  {
    preset: 'gentle-rain',
    label: '1" Gentle Rain (25 mm / 6h)',
    totalDepthMm: 25,
    durationHours: 6,
    antecedentWetness01: 0.35,
  },
  {
    preset: 'heavy-storm',
    label: '3" Heavy Storm (75 mm / 3h)',
    totalDepthMm: 75,
    durationHours: 3,
    antecedentWetness01: 0.5,
  },
  {
    preset: 'extreme-storm',
    label: '5" Extreme Event (125 mm / 12h)',
    totalDepthMm: 125,
    durationHours: 12,
    antecedentWetness01: 0.65,
  },
  {
    preset: 'spring-snowmelt',
    label: 'Spring Snowmelt (60 mm / 48h)',
    totalDepthMm: 60,
    durationHours: 48,
    antecedentWetness01: 0.75,
    isSnowmelt: true,
  },
  {
    preset: 'live-forecast',
    label: 'Live Forecast Window',
    totalDepthMm: 30,
    durationHours: 12,
    antecedentWetness01: 0.45,
  },
];

export function getStormPreset(id: StormPresetId): StormScenarioInput {
  return STORM_PRESETS.find((p) => p.preset === id) ?? STORM_PRESETS[0]!;
}

// Published Rawls, Brakensiek & Miller (1983) representative Green-Ampt parameters.
const RAWLS_BY_TYPE: Record<
  'sandy' | 'loam' | 'silt' | 'clay',
  { ksatMmHr: number; psiMm: number; porosity: number; residualTheta: number; awcMmPerCm: number }
> = {
  sandy: { ksatMmHr: 60.0, psiMm: 55, porosity: 0.437, residualTheta: 0.035, awcMmPerCm: 0.7 },
  loam: { ksatMmHr: 13.2, psiMm: 110, porosity: 0.463, residualTheta: 0.027, awcMmPerCm: 1.5 },
  silt: { ksatMmHr: 6.8, psiMm: 167, porosity: 0.501, residualTheta: 0.015, awcMmPerCm: 1.9 },
  clay: { ksatMmHr: 1.3, psiMm: 290, porosity: 0.475, residualTheta: 0.075, awcMmPerCm: 1.4 },
};

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Derive Green-Ampt soil parameters from a `SoilProfile`, falling back cleanly
 * to published Rawls et al. (1983) defaults by simplified USDA texture class.
 */
export function deriveStormSoilParams(
  soil?: SoilProfile | null,
  antecedentWetness01 = 0.5,
): StormSoilParams {
  const kind = soil?.soilType ?? 'loam';
  const base = RAWLS_BY_TYPE[kind];

  const hasRealKsat =
    soil?.ksatUmPerS !== null &&
    soil?.ksatUmPerS !== undefined &&
    Number.isFinite(soil.ksatUmPerS) &&
    soil.ksatUmPerS > 0;
  // Exact unit conversion: 1 µm/s = 3.6 mm/hr.
  const ksatMmHr = hasRealKsat ? clamp(soil!.ksatUmPerS! * 3.6, 0.05, 500) : base.ksatMmHr;

  const awcMmPerCm =
    soil?.awcMmPerCm !== null &&
    soil?.awcMmPerCm !== undefined &&
    Number.isFinite(soil.awcMmPerCm) &&
    soil.awcMmPerCm > 0
      ? clamp(soil.awcMmPerCm, 0.2, 4.0)
      : base.awcMmPerCm;

  const bedrock = soil?.bedrockDepthMinCm;
  const wt = soil?.waterTableDepthAnnMinCm;
  const candidates: number[] = [];
  if (bedrock !== null && bedrock !== undefined && Number.isFinite(bedrock) && bedrock > 0) {
    candidates.push(bedrock);
  }
  if (wt !== null && wt !== undefined && Number.isFinite(wt) && wt > 0) {
    candidates.push(wt);
  }
  const hasRestriction = candidates.length > 0;
  const effectiveDepthCm = clamp(hasRestriction ? Math.min(...candidates) : 150, 10, 200);

  const se = clamp(antecedentWetness01, 0.05, 0.98);
  const availPorosity = Math.max(0.05, base.porosity - base.residualTheta);
  const deltaTheta = Math.max(0.01, availPorosity * (1 - se));
  // Drainable pore storage capped by restrictive depth and scaled mildly by AWC.
  const awcFactor = clamp(awcMmPerCm / base.awcMmPerCm, 0.65, 1.35);
  const maxStorageMm = Math.max(5, effectiveDepthCm * 10 * deltaTheta * awcFactor);

  const sourceTag = hasRealKsat ? 'measured Ksat' : 'Rawls 1983';
  const restrTag = hasRestriction ? ` · restr. ${Math.round(effectiveDepthCm)} cm` : '';
  const summary = `${soil?.name ? `${soil.name} (${kind})` : `Default ${kind}`} · Ksat ${ksatMmHr.toFixed(1)} mm/hr (${sourceTag})${restrTag}`;

  return {
    textureLabel: kind,
    ksatMmHr,
    psiMm: base.psiMm,
    porosity: base.porosity,
    residualTheta: base.residualTheta,
    awcMmPerCm,
    effectiveDepthCm,
    deltaTheta,
    maxStorageMm,
    summary,
  };
}

const FILL_EPSILON_M = 1e-6;
const DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;

class CellMinHeap {
  private readonly items: number[] = [];
  private readonly priorities: Float64Array;

  constructor(priorities: Float64Array) {
    this.priorities = priorities;
  }

  get size(): number {
    return this.items.length;
  }

  push(cell: number): void {
    const items = this.items;
    let i = items.length;
    items.push(cell);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.less(items[i]!, items[parent]!)) {
        const tmp = items[i]!;
        items[i] = items[parent]!;
        items[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  pop(): number {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      const len = items.length;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < len && this.less(items[left]!, items[smallest]!)) smallest = left;
        if (right < len && this.less(items[right]!, items[smallest]!)) smallest = right;
        if (smallest === i) break;
        const tmp = items[i]!;
        items[i] = items[smallest]!;
        items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    const pa = this.priorities[a]!;
    const pb = this.priorities[b]!;
    return pa < pb || (pa === pb && a < b);
  }
}

function markExteriorNodata(valid: Uint8Array, width: number, height: number): Uint8Array {
  const n = width * height;
  const exterior = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const enqueue = (idx: number) => {
    if (!valid[idx] && !exterior[idx]) {
      exterior[idx] = 1;
      queue[tail++] = idx;
    }
  };
  for (let x = 0; x < width; x++) {
    enqueue(x);
    enqueue((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueue(y * width);
    enqueue(y * width + (width - 1));
  }
  while (head < tail) {
    const idx = queue[head++]!;
    const cx = idx % width;
    const cy = (idx - cx) / width;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k]!;
      const ny = cy + DY[k]!;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      enqueue(ny * width + nx);
    }
  }
  return exterior;
}

function buildRoutingGraph(
  heights: Float32Array,
  valid: Uint8Array,
  width: number,
  height: number,
  xStepM: number,
  yStepM: number,
): {
  receiver: Int32Array;
  topoOrder: Int32Array;
  topoLen: number;
  depCapM: Float64Array;
} {
  const n = width * height;
  const exteriorNodata = markExteriorNodata(valid, width, height);
  const filled = new Float64Array(n);
  const spillElev = new Float64Array(n);
  filled.fill(Number.NaN);
  spillElev.fill(Number.NaN);
  const visited = new Uint8Array(n);
  const heap = new CellMinHeap(filled);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!valid[idx]) continue;
      let isEdge = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      if (!isEdge) {
        for (let k = 0; k < 8; k++) {
          if (exteriorNodata[(y + DY[k]!) * width + (x + DX[k]!)]) {
            isEdge = true;
            break;
          }
        }
      }
      if (isEdge) {
        const z = heights[idx]!;
        visited[idx] = 1;
        filled[idx] = z;
        spillElev[idx] = z;
        heap.push(idx);
      }
    }
  }

  while (heap.size > 0) {
    const idx = heap.pop();
    const cFill = filled[idx]!;
    const cSpill = spillElev[idx]!;
    const cx = idx % width;
    const cy = (idx - cx) / width;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k]!;
      const ny = cy + DY[k]!;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nb = ny * width + nx;
      if (!valid[nb] || visited[nb]) continue;
      visited[nb] = 1;
      const z = heights[nb]!;
      if (z <= cFill) {
        filled[nb] = cFill + FILL_EPSILON_M;
        spillElev[nb] = cSpill;
      } else {
        filled[nb] = z;
        spillElev[nb] = z;
      }
      heap.push(nb);
    }
  }

  const depCapM = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    if (!visited[i]) {
      const z = heights[i]!;
      filled[i] = z;
      spillElev[i] = z;
      depCapM[i] = 0;
    } else {
      depCapM[i] = Math.max(0, spillElev[i]! - heights[i]!);
    }
  }

  const stepDist = new Float64Array(8);
  for (let k = 0; k < 8; k++) {
    stepDist[k] = Math.hypot(DX[k]! * xStepM, DY[k]! * yStepM);
  }

  const receiver = new Int32Array(n);
  receiver.fill(-1);
  const indegree = new Int32Array(n);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!valid[idx]) continue;
      const z0 = filled[idx]!;
      let bestDrop = 0;
      let bestNb = -1;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX[k]!;
        const ny = y + DY[k]!;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nb = ny * width + nx;
        if (!valid[nb]) continue;
        const drop = (z0 - filled[nb]!) / stepDist[k]!;
        if (drop > bestDrop) {
          bestDrop = drop;
          bestNb = nb;
        }
      }
      if (bestNb >= 0) {
        receiver[idx] = bestNb;
        indegree[bestNb] = indegree[bestNb]! + 1;
      }
    }
  }

  // Kahn upslope -> downslope topological order.
  const topoOrder = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i++) {
    if (valid[i] && indegree[i] === 0) topoOrder[tail++] = i;
  }
  while (head < tail) {
    const idx = topoOrder[head++]!;
    const r = receiver[idx]!;
    if (r >= 0) {
      indegree[r] = indegree[r]! - 1;
      if (indegree[r] === 0) topoOrder[tail++] = r;
    }
  }

  return { receiver, topoOrder, topoLen: tail, depCapM };
}

function buildHyetographMm(input: StormScenarioInput, steps: number): Float64Array {
  const weights = new Float64Array(steps);
  let wSum = 0;
  for (let s = 0; s < steps; s++) {
    const frac = (s + 0.5) / steps;
    const w = input.isSnowmelt
      ? 0.7 + 0.6 * Math.sin(frac * Math.PI)
      : Math.max(0.15, 1 - Math.abs(frac - 0.38) * 1.6);
    weights[s] = w;
    wSum += w;
  }
  const totalMm = Math.max(0, Number.isFinite(input.totalDepthMm) ? input.totalDepthMm : 0);
  const rainMm = new Float64Array(steps);
  if (wSum > 0 && totalMm > 0) {
    for (let s = 0; s < steps; s++) {
      rainMm[s] = (weights[s]! / wSum) * totalMm;
    }
  }
  return rainMm;
}

export function runStormSimulation({
  heights,
  width,
  height,
  xStepM,
  yStepM,
  input,
  soil,
}: RunStormParams): StormSimResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`Invalid storm grid dimensions: ${width}x${height}`);
  }
  const n = width * height;
  if (heights.length < n) {
    throw new RangeError(`heights length ${heights.length} < ${n}`);
  }
  if (!Number.isFinite(xStepM) || !Number.isFinite(yStepM) || xStepM <= 0 || yStepM <= 0) {
    throw new RangeError(`Invalid storm cell steps: xStepM=${xStepM}, yStepM=${yStepM}`);
  }

  const valid = new Uint8Array(n);
  let validCount = 0;
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(heights[i])) {
      valid[i] = 1;
      validCount += 1;
    }
  }

  const soilParams = deriveStormSoilParams(soil, input.antecedentWetness01);
  const cellAreaM2 = xStepM * yStepM;
  const runoffMm = new Float32Array(n);
  const infiltrationMm = new Float32Array(n);
  const pondedWaterM = new Float32Array(n);
  const saturation01 = new Float32Array(n);
  const routedFlowM3 = new Float32Array(n);

  runoffMm.fill(Number.NaN);
  infiltrationMm.fill(Number.NaN);
  pondedWaterM.fill(Number.NaN);
  saturation01.fill(Number.NaN);
  routedFlowM3.fill(Number.NaN);

  if (validCount === 0) {
    return {
      input,
      width,
      height,
      runoffMm,
      infiltrationMm,
      pondedWaterM,
      saturation01,
      routedFlowM3,
      totalInputM3: 0,
      infiltratedM3: 0,
      pondedCaptureM3: 0,
      outletOutflowM3: 0,
      peakDischargeLps: 0,
      maxPondedDepthM: 0,
      maxRunoffMm: 0,
      massBalanceErrorPct: 0,
      soilSummary: soilParams.summary,
      uncertaintyNote: STORM_UNCERTAINTY_NOTE,
    };
  }

  const { receiver, topoOrder, topoLen, depCapM } = buildRoutingGraph(
    heights,
    valid,
    width,
    height,
    xStepM,
    yStepM,
  );

  const durationHours = Math.max(0.5, Number.isFinite(input.durationHours) ? input.durationHours : 6);
  const steps = Math.max(12, Math.min(48, Math.round(durationHours * 2)));
  const dtHours = durationHours / steps;
  const dtSec = dtHours * 3600;
  const rainStepMm = buildHyetographMm(input, steps);

  // Float64 accumulators guarantee tight mass-balance closure.
  const cumInfilMm = new Float64Array(n);
  const cumRunoffMm = new Float64Array(n);
  const pondedM = new Float64Array(n);
  const routedM3 = new Float64Array(n);
  const pendingRunonM = new Float64Array(n);

  let outletOutflowM3 = 0;
  let peakDischargeLps = 0;
  const wetBase = clamp(input.antecedentWetness01, 0.05, 0.98);
  const psiDeltaTheta = soilParams.psiMm * soilParams.deltaTheta;

  for (let s = 0; s < steps; s++) {
    const rainM = rainStepMm[s]! * 0.001;
    pendingRunonM.fill(0);
    let stepOutletM3 = 0;

    for (let k = 0; k < topoLen; k++) {
      const i = topoOrder[k]!;
      const poolM = pondedM[i]! + rainM + pendingRunonM[i]!;
      const capRateMmHr = soilParams.ksatMmHr * (1 + psiDeltaTheta / Math.max(cumInfilMm[i]! + 5, 5));
      const remainingStorageMm = Math.max(0, soilParams.maxStorageMm - cumInfilMm[i]!);
      const potInfilMm = Math.min(capRateMmHr * dtHours, remainingStorageMm);
      const infilM = Math.min(poolM, potInfilMm * 0.001);
      cumInfilMm[i] = cumInfilMm[i]! + infilM * 1000;

      const remainingM = poolM - infilM;
      const nextPondM = Math.min(remainingM, depCapM[i]!);
      const spillM = Math.max(0, remainingM - nextPondM);
      pondedM[i] = nextPondM;
      cumRunoffMm[i] = cumRunoffMm[i]! + spillM * 1000;

      const spillVolM3 = spillM * cellAreaM2;
      routedM3[i] = routedM3[i]! + spillVolM3;

      const r = receiver[i]!;
      if (r >= 0) {
        pendingRunonM[r] = pendingRunonM[r]! + spillM;
      } else {
        stepOutletM3 += spillVolM3;
        outletOutflowM3 += spillVolM3;
      }
    }

    const qLps = (stepOutletM3 / dtSec) * 1000;
    if (qLps > peakDischargeLps) peakDischargeLps = qLps;
  }

  let infiltratedM3 = 0;
  let pondedCaptureM3 = 0;
  let maxPondedDepthM = 0;
  let maxRunoffMm = 0;

  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const infMm = cumInfilMm[i]!;
    const runMm = cumRunoffMm[i]!;
    const pM = pondedM[i]!;
    infiltrationMm[i] = infMm;
    runoffMm[i] = runMm;
    pondedWaterM[i] = pM;
    routedFlowM3[i] = routedM3[i]!;
    saturation01[i] = clamp(wetBase + (1 - wetBase) * (infMm / Math.max(1, soilParams.maxStorageMm)), 0, 1);

    infiltratedM3 += infMm * 0.001 * cellAreaM2;
    pondedCaptureM3 += pM * cellAreaM2;
    if (pM > maxPondedDepthM) maxPondedDepthM = pM;
    if (runMm > maxRunoffMm) maxRunoffMm = runMm;
  }

  const totalInputM3 = validCount * Math.max(0, Number.isFinite(input.totalDepthMm) ? input.totalDepthMm : 0) * 0.001 * cellAreaM2;
  const accountedM3 = infiltratedM3 + pondedCaptureM3 + outletOutflowM3;
  const massBalanceErrorPct = totalInputM3 > 1e-9
    ? (Math.abs(accountedM3 - totalInputM3) / totalInputM3) * 100
    : 0;

  return {
    input,
    width,
    height,
    runoffMm,
    infiltrationMm,
    pondedWaterM,
    saturation01,
    routedFlowM3,
    totalInputM3,
    infiltratedM3,
    pondedCaptureM3,
    outletOutflowM3,
    peakDischargeLps,
    maxPondedDepthM,
    maxRunoffMm,
    massBalanceErrorPct,
    soilSummary: soilParams.summary,
    uncertaintyNote: STORM_UNCERTAINTY_NOTE,
  };
}

export function compareStormRuns(
  baseline: StormSimResult,
  planned: StormSimResult,
): StormComparison {
  const deltaOutletOutflowM3 = planned.outletOutflowM3 - baseline.outletOutflowM3;
  const deltaOutletPct = baseline.outletOutflowM3 > 1e-6
    ? (deltaOutletOutflowM3 / baseline.outletOutflowM3) * 100
    : 0;
  return {
    deltaOutletOutflowM3,
    deltaOutletPct,
    deltaPondedCaptureM3: planned.pondedCaptureM3 - baseline.pondedCaptureM3,
    deltaPeakDischargeLps: planned.peakDischargeLps - baseline.peakDischargeLps,
    deltaInfiltratedM3: planned.infiltratedM3 - baseline.infiltratedM3,
  };
}
