export type UnitSystem = 'metric' | 'imperial';

const M_TO_FT = 3.28084;
const M2_TO_FT2 = 10.7639;
const KG_TO_LB = 2.20462;
const L_TO_GAL = 0.264172;
const CM_TO_IN = 0.393701;
const KMH_TO_MPH = 0.621371;
const MM_TO_IN = 0.0393701;

export const metersToFeet = (m: number): number => m * M_TO_FT;
export const feetToMeters = (ft: number): number => ft / M_TO_FT;
export const cToF = (c: number): number => (c * 9) / 5 + 32;

function trimNum(v: number, digits = 1): string {
  const fixed = v.toFixed(digits);
  return fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed;
}

export function formatLength(m: number, units: UnitSystem, digits = 1): string {
  if (units === 'imperial') return `${trimNum(m * M_TO_FT, digits)} ft`;
  return `${trimNum(m, digits)} m`;
}

export function formatDim(widthM: number, heightM: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const w = Math.round(widthM * M_TO_FT);
    const h = Math.round(heightM * M_TO_FT);
    return `${w}×${h} ft`;
  }
  return `${trimNum(widthM)}×${trimNum(heightM)} m`;
}

export function formatArea(areaM2: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const ft2 = areaM2 * M2_TO_FT2;
    return `${ft2 >= 100 ? Math.round(ft2).toLocaleString() : trimNum(ft2, 1)} sq ft`;
  }
  return `${areaM2 >= 100 ? Math.round(areaM2).toLocaleString() : trimNum(areaM2, 1)} m²`;
}

export function formatTemp(c: number, units: UnitSystem, digits = 1): string {
  if (units === 'imperial') return `${digits === 0 ? Math.round(cToF(c)) : cToF(c).toFixed(digits)}°F`;
  return `${digits === 0 ? Math.round(c) : c.toFixed(digits)}°C`;
}

export function formatTempRange(minC: number, maxC: number, units: UnitSystem): string {
  if (units === 'imperial') {
    return `${Math.round(cToF(minC))}–${Math.round(cToF(maxC))}°F`;
  }
  return `${Math.round(minC)}–${Math.round(maxC)}°C`;
}

export function formatMass(kg: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const lb = kg * KG_TO_LB;
    if (lb > 0 && lb < 0.25) {
      const oz = lb * 16;
      return `${trimNum(oz, oz < 1 ? 1 : 0)} oz`;
    }
    return `${lb >= 10 ? Math.round(lb).toLocaleString() : trimNum(lb, 1)} lb`;
  }
  if (kg > 0 && kg < 0.1) {
    return `${Math.round(kg * 1000)} g`;
  }
  return `${kg >= 10 ? Math.round(kg).toLocaleString() : trimNum(kg, 1)} kg`;
}

export function formatVolume(liters: number, units: UnitSystem): string {
  if (units === 'imperial') {
    const gal = liters * L_TO_GAL;
    return `${gal >= 10 ? Math.round(gal).toLocaleString() : trimNum(gal, 1)} gal`;
  }
  return `${liters >= 10 ? Math.round(liters).toLocaleString() : trimNum(liters, 1)} L`;
}

export function formatSpacing(spacingCm: number, rowSpacingCm: number | undefined, units: UnitSystem): string {
  const row = rowSpacingCm ?? spacingCm;
  if (units === 'imperial') {
    return `${Math.round(spacingCm * CM_TO_IN)}×${Math.round(row * CM_TO_IN)} in`;
  }
  return `${spacingCm}×${row} cm`;
}

export function formatWind(kmh: number, units: UnitSystem): string {
  if (units === 'imperial') return `${Math.round(kmh * KMH_TO_MPH)} mph`;
  return `${Math.round(kmh)} km/h`;
}

export function formatRain(mm: number, units: UnitSystem): string {
  if (units === 'imperial') return `${(mm * MM_TO_IN).toFixed(2)} in`;
  return `${mm.toFixed(1)} mm`;
}
