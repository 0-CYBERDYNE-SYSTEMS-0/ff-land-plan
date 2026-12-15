import { clamp, clamp01, vaporPressureDeficitKPa } from '@/lib/weather/canonical';
import type { Crop, PlanState } from '@/types';
import type { DailyEnvironment, EnvSourceTag } from './types';

const underground = new Set(['carrot', 'beet', 'radish', 'garlic', 'onion', 'potato', 'leek']);
const tall = new Set(['corn', 'sweet-corn', 'sunflower', 'tomato', 'pole-bean', 'pea', 'wheat',
  'winter-rye', 'raspberry', 'dill', 'eggplant', 'cucumber']);

function cropKey(crop: Crop): string {
  return crop.slug || crop.name.toLowerCase().replace(/\s+/g, '-');
}

export function hailDamageFrac(crop: Crop, code: number | undefined, precipMm: number, isSheltered: boolean): number {
  if (isSheltered || crop.category === 'fungus') return 0;
  const base = code === 99 ? 0.32 : code === 96 ? 0.18 : code === 95 && precipMm >= 35 ? 0.08 : 0;
  if (!base) return 0;
  const key = cropKey(crop);
  return base * (underground.has(key) ? 0.45 : crop.category === 'grain' || key === 'winter-rye' ? 0.65 : 1);
}

export function windEtMultiplier(windSpeedMaxKmh: number | undefined, etoProvenance: EnvSourceTag, isSheltered: boolean): number {
  if (isSheltered || windSpeedMaxKmh === undefined || !Number.isFinite(windSpeedMaxKmh)) return 1;
  // Provider FAO-56 already accounts for wind. Only add severe advection above 35 km/h.
  return etoProvenance === 'model-estimate'
    ? clamp(0.88 + 0.0085 * windSpeedMaxKmh, 0.88, 1.35)
    : 1 + clamp((windSpeedMaxKmh - 35) * 0.004, 0, 0.12);
}

export function windLodgingStress(crop: Crop, biomassFrac: number, windSpeedMaxKmh: number | undefined,
  hasSupport: boolean, isSheltered: boolean): number {
  if (isSheltered || windSpeedMaxKmh === undefined || !Number.isFinite(windSpeedMaxKmh)
    || windSpeedMaxKmh < 42 || biomassFrac < 0.45 || !tall.has(cropKey(crop))) return 0;
  return Math.min(0.85, 0.15 + (windSpeedMaxKmh - 42) * 0.025) * (hasSupport ? 0.2 : 1);
}

export function hasWindSupport(ground: PlanState['ground'], localKey: string): boolean {
  const [x, y] = localKey.split(',').map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      const item = ground[`${x + dx},${y + dy}`];
      if (item === 'trellis' || item === 'fence' || item === 'picket-fence') return true;
    }
  }
  return false;
}

export function nextSnowpackDepthM(previous: number, env: DailyEnvironment): number {
  const mean = (env.tMinC + env.tMaxC) / 2;
  return clamp(env.snowDepthM ?? previous + (env.snowfallCm ?? 0) * 0.01 - Math.max(0, mean) * 0.035, 0, 1.5);
}

export function snowInsulatedMinTempC(tMinC: number, snowDepthM: number, crop: Crop, isSheltered: boolean): number {
  if (isSheltered || snowDepthM < 0.04 || tMinC >= 0
    || (crop.frostTolerance !== 'hardy' && crop.frostTolerance !== 'half-hardy')) return tMinC;
  return tMinC * Math.exp(-snowDepthM / 0.14);
}

export function vpdMeanKPa(tMinC: number, tMaxC: number, rhMeanPct?: number): number | undefined {
  return rhMeanPct === undefined ? undefined : vaporPressureDeficitKPa((tMinC + tMaxC) / 2, rhMeanPct);
}

export function diseasePressureGain(tMeanC: number, rhMeanPct = 0, leafWetHours = 0, cropFamily?: string): number {
  if (tMeanC < 10 || tMeanC > 26 || (rhMeanPct < 82 && leafWetHours < 8)) return 0;
  const excess = clamp01(Math.max((rhMeanPct - 82) / 18, (leafWetHours - 8) / 16));
  const susceptible = cropFamily === 'Solanaceae' || cropFamily === 'Cucurbitaceae';
  return (0.012 + 0.033 * excess) * (susceptible ? 1.35 : 1);
}
