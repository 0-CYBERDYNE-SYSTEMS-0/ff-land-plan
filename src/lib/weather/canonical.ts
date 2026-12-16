/**
 * Canonical Weather State Tensor & Deterministic Physical Solver.
 *
 * Single source of truth connecting real meteorological APIs (Open-Meteo, NWS,
 * NASA POWER, PWS bias-assimilated data), deterministic sim-run daily series,
 * and photoreal World3D rendering across all 28 WMO weather codes & 14 regimes.
 *
 * Laws (binding — quality/SPEC-WEATHER-SYSTEM.md):
 *  - PURE & DETERMINISTIC: zero Math.random(), zero wall-clock leaks when
 *    explicit date/timeOfDay are passed.
 *  - NODE/VITEST-SAFE: zero Three.js or DOM imports so sim, tests, and 2D/3D
 *    views share the exact same physical equations.
 */
import * as SunCalc from 'suncalc';
import type { WeatherCurrent } from '@/types';
import type { DailyEnvironment } from '@/lib/sim/types';

// ---------------------------------------------------------------------------
// Types & Enums
// ---------------------------------------------------------------------------

export type WeatherRegime =
  | 'clear'
  | 'partly-cloudy'
  | 'overcast'
  | 'dawn-dew'
  | 'hoarfrost'
  | 'fog'
  | 'rime-fog'
  | 'drizzle'
  | 'rain'
  | 'freezing-rain'
  | 'thunderstorm'
  | 'hail'
  | 'snow'
  | 'snowpack-clear'
  | 'heatwave-drought'
  | 'night';

export type PrecipKind = 'none' | 'drizzle' | 'rain' | 'freezing-rain' | 'snow' | 'sleet' | 'hail';

export type WeatherDebugMode =
  | 'final'
  | 'wetnessMask'
  | 'puddleRipples'
  | 'snowMask'
  | 'snowNormals'
  | 'frostMask'
  | 'cloudShadow'
  | 'veilAudit';

export const WEATHER_DEBUG_MODE_ID: Record<WeatherDebugMode, number> = {
  final: 0,
  wetnessMask: 1,
  puddleRipples: 2,
  snowMask: 3,
  snowNormals: 4,
  frostMask: 5,
  cloudShadow: 6,
  veilAudit: 7,
};

export type WeatherGauntletPresetId =
  | 'clear-noon'
  | 'golden-hour'
  | 'dawn-frost-dew'
  | 'dense-fog'
  | 'light-drizzle'
  | 'heavy-rainstorm'
  | 'thunderstorm-hail'
  | 'snowfall-accumulation'
  | 'freezing-rain-glaze'
  | 'heatwave-drought'
  | 'clear-night-fullmoon'
  | 'greenhouse-storm-interior';

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface CelestialState {
  /** Normalized world-space sun direction (North = -Z, East = +X, Up = +Y). */
  sunDir: Vec3Tuple;
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  /** Normalized world-space moon direction. */
  moonDir: Vec3Tuple;
  moonElevationDeg: number;
  /** Illuminated fraction 0..1 (1 = full moon, 0 = new moon). */
  moonPhaseFrac: number;
  /** Smooth atmospheric weights summing cleanly across diurnal cycle. */
  daylight01: number;
  twilight01: number;
  night01: number;
}

export interface CanonicalWeatherState {
  regime: WeatherRegime;
  weatherCode: number;
  description: string;
  /** Source label for UI/probe provenance ('live' | 'sim' | 'preset:<id>' | 'default'). */
  source: string;
  // Thermodynamics & Psychrometrics
  tempC: number;
  dewPointC: number;
  wetBulbC: number;
  rhPct: number;
  vpdKPa: number;
  pressureHpa: number;
  soilTempC: number;
  soilMoistureFrac: number;
  // Wind (meteorological "coming from" deg -> world-space "blowing toward" m/s)
  windSpeedKmh: number;
  windGustsKmh: number;
  windDirFromDeg: number;
  /** World-space horizontal advection velocity vector (m/s, +X = East, +Z = South). */
  windVecX: number;
  windVecZ: number;
  /** Normalized 0..1 gustiness envelope multiplier. */
  gustiness01: number;
  // Sky & 3-Layer Cloud Deck (0..1 each)
  cloudTotal01: number;
  cloudLow01: number;
  cloudMid01: number;
  cloudHigh01: number;
  /** Convective storm development 0..1 (cumulonimbus darkening & anvil height). */
  convective01: number;
  /** Atmospheric aerosol turbidity (2 = crisp clean air .. 10 = dusty heatwave haze). */
  turbidity: number;
  // Visibility & World-Space Fog/Mist
  visibilityM: number;
  /** Ground-hugging valley mist density 0..1 (distinct from deep radiation fog). */
  groundMist01: number;
  /** Deep advection/radiation fog density 0..1. */
  fogDensity01: number;
  /** Fog vertical scale height in metres. */
  fogHeightM: number;
  // Precipitation
  precipKind: PrecipKind;
  /** Instantaneous liquid-equivalent rate (mm/h). */
  precipRateMmH: number;
  /** Normalized precipitation visual density 0..1. */
  precipIntensity01: number;
  /** Hailstone intensity 0..1 (WMO 96/99). */
  hailIntensity01: number;
  // Coupled Surface States (shared by ground, structures, foliage, water, glazing)
  /** Porous material darkening & early roughness reduction (0..1). */
  surfaceWetness01: number;
  /** Standing puddle fill level activating flat reflection + ripple normals (0..1). */
  puddleFill01: number;
  /** Active raindrop impact ripple & splash rate (0..1). */
  rainImpact01: number;
  /** World-space snow coverage fraction (0..1). */
  snowCoverage01: number;
  /** Snowpack depth in metres (0..0.35 visual clamp, full mass tracked). */
  snowDepthM: number;
  /** Crystalline hoarfrost / rime rim intensity (0..1). */
  frostRime01: number;
  /** Morning dew micro-specular sheen on grass & foliage (0..1). */
  dewSheen01: number;
  /** Freezing rain clearcoat black-ice glaze (0..1). */
  iceGlaze01: number;
  /** Pond water surface ice crust freeze fraction (0..1). */
  pondIce01: number;
  /** Desiccated drought soil brightening / dust factor (0..1). */
  droughtDust01: number;
  // Storm Electrical & Radiative
  capeJkg: number;
  /** Expected lightning flashes per minute (0 = none, up to ~18 in severe storms). */
  lightningPerMin: number;
  /** Solar direct & diffuse flux estimates (W/m²). */
  directSolarWm2: number;
  diffuseSolarWm2: number;
  // Astronomical ephemeris
  celestial: CelestialState;
}

// ---------------------------------------------------------------------------
// Math & Psychrometric Primitives (Pure, Finite-Guarded)
// ---------------------------------------------------------------------------

const DEG2RAD = Math.PI / 180;

export function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

export function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** FAO-56 / Tetens saturation vapor pressure (kPa) at air temp T (°C). */
export function saturationVaporPressureKPa(tempC: number): number {
  const t = clamp(tempC, -60, 65);
  return 0.6108 * Math.exp((17.27 * t) / (t + 237.3));
}

/** Magnus-Tetens dew point (°C) given T (°C) and RH (%). Guaranteed <= T. */
export function dewPointMagnusC(tempC: number, rhPct: number): number {
  const t = clamp(tempC, -60, 65);
  const rh = clamp(rhPct, 1, 100);
  const gamma = Math.log(rh / 100) + (17.27 * t) / (237.3 + t);
  const td = (237.3 * gamma) / (17.27 - gamma);
  return Math.min(t, td);
}

/** Vapor Pressure Deficit (kPa), always >= 0. */
export function vaporPressureDeficitKPa(tempC: number, rhPct: number): number {
  const es = saturationVaporPressureKPa(tempC);
  const rh = clamp(rhPct, 0, 100);
  return Math.max(0, es * (1 - rh / 100));
}

/** Stull (2011) empirical wet-bulb temperature (°C), clamped to [Td, T]. */
export function wetBulbStullC(tempC: number, rhPct: number): number {
  const t = clamp(tempC, -60, 65);
  const rh = clamp(rhPct, 1, 100);
  const tw =
    t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(t + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035;
  const td = dewPointMagnusC(t, rh);
  return clamp(tw, td, t);
}

/** Convert meteorological wind (speed km/h, blowing FROM clockwise-from-North deg)
 *  into world-space horizontal advection velocity (m/s, +X = East, +Z = South). */
export function windToWorldVecMs(speedKmh: number, dirFromDeg: number): { x: number; z: number } {
  const speedMs = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0) / 3.6;
  // Wind FROM north (0°) blows TOWARD south (+Z); FROM east (90°) blows west (-X).
  const fromRad = ((Number.isFinite(dirFromDeg) ? dirFromDeg : 225) % 360) * DEG2RAD;
  const toX = -Math.sin(fromRad);
  const toZ = Math.cos(fromRad);
  return { x: toX * speedMs, z: toZ * speedMs };
}

// ---------------------------------------------------------------------------
// Astronomical Solar & Lunar Ephemeris (SunCalc)
// ---------------------------------------------------------------------------

/**
 * Compute world-space sun & moon directions + illumination weights from
 * `(dateISO, timeOfDay01, lat, lng)` using SunCalc.
 *
 * Coordinate convention: North = -Z, East = +X, South = +Z, West = -X, Up = +Y.
 * `timeOfDay01` is local solar-day fraction (`0.0` = midnight, `0.25` = 06:00,
 * `0.50` = solar noon, `0.75` = 18:00, `0.90` = twilight/dusk).
 *
 * When `pinClockToSolarArc` is true (default for interactive time-of-day scrub),
 * `timeOfDay01` maps onto the actual solar noon + real seasonal declination for
 * `(dateISO, lat, lng)` so `?fftime=0.5` is ALWAYS solar noon at that farm's
 * real seasonal elevation, `?fftime=0.05` is true night, and `?fftime=0.88..0.90`
 * lands in golden hour/dusk across every latitude!
 */
export function computeCelestialState(
  dateISO: string,
  timeOfDay01: number,
  lat = 45.5,
  lng = -122.7,
  opts?: { moonPhaseOverride?: number; forceLowGoldenDeg?: number },
): CelestialState {
  const t = clamp01(timeOfDay01);
  const safeLat = clamp(lat, -84, 84);
  const safeLng = clamp(lng, -180, 180);

  // Build UTC instant anchored on the calendar date's solar noon at `lng`
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateISO);
  const y = match ? Number(match[1]) : 2026;
  const m = match ? Number(match[2]) - 1 : 5;
  const d = match ? Number(match[3]) : 21;
  // Approximate solar midnight UTC = 00:00 UTC - (lng / 15) hours
  const baseUtcMs = Date.UTC(y, m, d, 0, 0, 0) - (safeLng / 15) * 3_600_000;
  const middayDate = new Date(baseUtcMs + 12 * 3_600_000);
  const times = SunCalc.getTimes(middayDate, safeLat, safeLng);
  const solarNoonMs = Number.isFinite(times.solarNoon?.getTime())
    ? times.solarNoon.getTime()
    : baseUtcMs + 12 * 3_600_000;

  // Map stylized scrub clock `t` onto real solar day centered at solarNoon:
  // If real sunrise/sunset exist, anchor t=0.22 -> sunrise, t=0.50 -> solarNoon,
  // t=0.88 -> sunset so existing World3D presets (0.28 morning, 0.48 noon,
  // 0.80 golden, 0.89 dusk, 0.05 night) stay physically authentic across seasons!
  let queryMs: number;
  const srMs = times.sunrise?.getTime();
  const ssMs = times.sunset?.getTime();
  if (typeof srMs === 'number' && typeof ssMs === 'number' && Number.isFinite(srMs) && Number.isFinite(ssMs) && ssMs > srMs) {
    const halfDayMs = (ssMs - srMs) * 0.5;
    if (t >= 0.22 && t <= 0.88) {
      const dayFrac = (t - 0.22) / (0.88 - 0.22); // 0=sunrise, 0.5=noon, 1=sunset
      queryMs = srMs + dayFrac * (ssMs - srMs);
    } else if (t < 0.22) {
      // Midnight (0) -> Sunrise (0.22)
      const nightHalf = 43_200_000 - halfDayMs;
      const frac = t / 0.22;
      queryMs = srMs - nightHalf * (1 - frac);
    } else {
      // Sunset (0.88) -> Midnight (1.0)
      const nightHalf = 43_200_000 - halfDayMs;
      const frac = (t - 0.88) / (1 - 0.88);
      queryMs = ssMs + nightHalf * frac;
    }
  } else {
    queryMs = solarNoonMs + (t - 0.5) * 86_400_000;
  }

  const instant = new Date(queryMs);
  const sunPos = SunCalc.getPosition(instant, safeLat, safeLng);
  const moonPos = SunCalc.getMoonPosition(instant, safeLat, safeLng);
  const moonIllum = SunCalc.getMoonIllumination(instant);

  // suncalc v2.1.4 returns altitude & azimuth in DEGREES (azimuth clockwise from North:
  // 0° = N, 90° = E, 180° = S, 270° = W). Convert to world (+X = E, +Z = S, +Y = Up):
  //   x = sin(az) * cos(alt),  y = sin(alt),  z = -cos(az) * cos(alt)
  const sunElevationDeg = opts?.forceLowGoldenDeg !== undefined
    ? opts.forceLowGoldenDeg
    : sunPos.altitude;
  const sunAzimuthDeg = ((sunPos.azimuth % 360) + 360) % 360;
  const altRad = sunElevationDeg * DEG2RAD;
  const azRad = sunAzimuthDeg * DEG2RAD;
  const cosAlt = Math.cos(altRad);
  const sunDir = normalizeVec3({
    x: Math.sin(azRad) * cosAlt,
    y: Math.sin(altRad),
    z: -Math.cos(azRad) * cosAlt,
  });

  // Ensure moon is visibly positioned during night tests if astronomical moon happens
  // to be below horizon when moonPhaseOverride is requested (e.g. full-moon preset)
  const moonElevationDeg = opts?.moonPhaseOverride !== undefined
    ? Math.max(moonPos.altitude, 34)
    : moonPos.altitude;
  const moonAzDeg = ((moonPos.azimuth % 360) + 360) % 360;
  const mAltRad = moonElevationDeg * DEG2RAD;
  const mAzRad = moonAzDeg * DEG2RAD;
  const mCos = Math.cos(mAltRad);
  const moonDir = normalizeVec3({
    x: Math.sin(mAzRad) * mCos,
    y: Math.sin(mAltRad),
    z: -Math.cos(mAzRad) * mCos,
  });

  const moonPhaseFrac = opts?.moonPhaseOverride !== undefined
    ? clamp01(opts.moonPhaseOverride)
    : clamp01(moonIllum.fraction);

  const daylight01 = smoothstep(-0.5, 16.0, sunElevationDeg);
  const twilightBand = Math.exp(-Math.pow((sunElevationDeg - 1.5) / 8.5, 2));
  const twilight01 = (1 - daylight01) * clamp01(twilightBand);
  const night01 = clamp01(1 - daylight01 - twilight01);

  return {
    sunDir,
    sunElevationDeg,
    sunAzimuthDeg,
    moonDir,
    moonElevationDeg,
    moonPhaseFrac,
    daylight01,
    twilight01,
    night01,
  };
}

function normalizeVec3(v: Vec3Tuple): Vec3Tuple {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

// ---------------------------------------------------------------------------
// Complete 28-Code WMO Classification
// ---------------------------------------------------------------------------

export interface WmoClassification {
  precipKind: PrecipKind;
  baseIntensity01: number;
  fog: boolean;
  rimeFog: boolean;
  thunder: boolean;
  hail: boolean;
  convective: boolean;
  desc: string;
}

export function classifyWmoCode(code: number): WmoClassification {
  switch (code) {
    case 0: return { precipKind: 'none', baseIntensity01: 0, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Clear sky' };
    case 1: return { precipKind: 'none', baseIntensity01: 0, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Mainly clear' };
    case 2: return { precipKind: 'none', baseIntensity01: 0, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Partly cloudy' };
    case 3: return { precipKind: 'none', baseIntensity01: 0, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Overcast' };
    case 45: return { precipKind: 'none', baseIntensity01: 0, fog: true, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Fog' };
    case 48: return { precipKind: 'none', baseIntensity01: 0, fog: true, rimeFog: true, thunder: false, hail: false, convective: false, desc: 'Depositing rime fog' };
    case 51: return { precipKind: 'drizzle', baseIntensity01: 0.25, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Light drizzle' };
    case 53: return { precipKind: 'drizzle', baseIntensity01: 0.45, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Drizzle' };
    case 55: return { precipKind: 'drizzle', baseIntensity01: 0.65, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Dense drizzle' };
    case 56: return { precipKind: 'freezing-rain', baseIntensity01: 0.35, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Freezing drizzle' };
    case 57: return { precipKind: 'freezing-rain', baseIntensity01: 0.60, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Dense freezing drizzle' };
    case 61: return { precipKind: 'rain', baseIntensity01: 0.35, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Light rain' };
    case 63: return { precipKind: 'rain', baseIntensity01: 0.65, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Rain' };
    case 65: return { precipKind: 'rain', baseIntensity01: 0.92, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Heavy rain' };
    case 66: return { precipKind: 'freezing-rain', baseIntensity01: 0.55, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Freezing rain' };
    case 67: return { precipKind: 'freezing-rain', baseIntensity01: 0.85, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Heavy freezing rain' };
    case 71: return { precipKind: 'snow', baseIntensity01: 0.35, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Light snow' };
    case 73: return { precipKind: 'snow', baseIntensity01: 0.65, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Snow' };
    case 75: return { precipKind: 'snow', baseIntensity01: 0.95, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Heavy snow' };
    case 77: return { precipKind: 'snow', baseIntensity01: 0.45, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Snow grains' };
    case 80: return { precipKind: 'rain', baseIntensity01: 0.40, fog: false, rimeFog: false, thunder: false, hail: false, convective: true, desc: 'Light showers' };
    case 81: return { precipKind: 'rain', baseIntensity01: 0.72, fog: false, rimeFog: false, thunder: false, hail: false, convective: true, desc: 'Showers' };
    case 82: return { precipKind: 'rain', baseIntensity01: 1.0, fog: false, rimeFog: false, thunder: false, hail: false, convective: true, desc: 'Violent showers' };
    case 85: return { precipKind: 'snow', baseIntensity01: 0.50, fog: false, rimeFog: false, thunder: false, hail: false, convective: true, desc: 'Snow showers' };
    case 86: return { precipKind: 'snow', baseIntensity01: 0.88, fog: false, rimeFog: false, thunder: false, hail: false, convective: true, desc: 'Heavy snow showers' };
    case 95: return { precipKind: 'rain', baseIntensity01: 0.90, fog: false, rimeFog: false, thunder: true, hail: false, convective: true, desc: 'Thunderstorm' };
    case 96: return { precipKind: 'hail', baseIntensity01: 0.92, fog: false, rimeFog: false, thunder: true, hail: true, convective: true, desc: 'Thunderstorm with hail' };
    case 99: return { precipKind: 'hail', baseIntensity01: 1.0, fog: false, rimeFog: false, thunder: true, hail: true, convective: true, desc: 'Thunderstorm with heavy hail' };
    default: return { precipKind: 'none', baseIntensity01: 0, fog: false, rimeFog: false, thunder: false, hail: false, convective: false, desc: 'Partly cloudy' };
  }
}

// ---------------------------------------------------------------------------
// Live WeatherCurrent -> CanonicalWeatherState
// ---------------------------------------------------------------------------

export interface ResolveWeatherOptions {
  dateISO?: string;
  timeOfDay01?: number;
  lat?: number;
  lng?: number;
  source?: string;
  moonPhaseOverride?: number;
  forceLowGoldenDeg?: number;
}

export function resolveCanonicalWeatherFromLive(
  current: WeatherCurrent,
  opts: ResolveWeatherOptions = {},
): CanonicalWeatherState {
  const dateISO = opts.dateISO ?? '2026-06-21';
  const timeOfDay01 = opts.timeOfDay01 ?? 0.5;
  const lat = opts.lat ?? 45.52;
  const lng = opts.lng ?? -122.68;

  const celestial = computeCelestialState(dateISO, timeOfDay01, lat, lng, {
    moonPhaseOverride: opts.moonPhaseOverride,
    forceLowGoldenDeg: opts.forceLowGoldenDeg,
  });

  const tempC = clamp(current.tempC, -55, 58);
  const rhPct = clamp(current.humidity, 2, 100);
  const dewPointC = current.dewPointC !== undefined && Number.isFinite(current.dewPointC)
    ? Math.min(tempC, current.dewPointC)
    : dewPointMagnusC(tempC, rhPct);
  const wetBulbC = current.wetBulbC !== undefined && Number.isFinite(current.wetBulbC)
    ? clamp(current.wetBulbC, dewPointC, tempC)
    : wetBulbStullC(tempC, rhPct);
  const vpdKPa = current.vpdKPa !== undefined && Number.isFinite(current.vpdKPa)
    ? Math.max(0, current.vpdKPa)
    : vaporPressureDeficitKPa(tempC, rhPct);
  const pressureHpa = clamp(current.pressureHpa ?? 1013.25, 920, 1060);
  const soilTempC = clamp(current.soilTempC ?? tempC - 1.5, -35, 55);
  const soilMoistureFrac = clamp01((current.soilMoisture ?? 40) / 100);

  const windSpeedKmh = Math.max(0, Number.isFinite(current.windSpeedKmh) ? current.windSpeedKmh : 0);
  const windGustsKmh = Math.max(windSpeedKmh, current.windGustsKmh ?? windSpeedKmh * 1.32);
  const windDirFromDeg = Number.isFinite(current.windDirDeg) ? ((current.windDirDeg! % 360) + 360) % 360 : 235;
  const windVec = windToWorldVecMs(windSpeedKmh, windDirFromDeg);
  const gustiness01 = clamp01((windGustsKmh - windSpeedKmh) / Math.max(8, windSpeedKmh + 12));

  const wmo = classifyWmoCode(current.weatherCode);
  const precipRateMmH = Math.max(0, Number.isFinite(current.precipMm) ? current.precipMm : 0);
  const snowfallCm = Math.max(0, current.snowfallCm ?? 0);
  let precipKind: PrecipKind = wmo.precipKind;
  if (precipKind === 'none' && (precipRateMmH > 0.1 || snowfallCm > 0.05)) {
    if (snowfallCm > 0.05 || (tempC <= 0.5 && wetBulbC <= 0.3)) precipKind = 'snow';
    else if (precipRateMmH < 0.6) precipKind = 'drizzle';
    else precipKind = 'rain';
  }
  const rateIntensity = precipKind === 'snow'
    ? clamp01(Math.max(snowfallCm / 2.2, precipRateMmH / 3.5))
    : precipKind === 'drizzle'
      ? clamp01(precipRateMmH / 1.5)
      : clamp01(precipRateMmH / 9.0);
  const precipIntensity01 = precipKind === 'none'
    ? 0
    : clamp01(Math.max(wmo.baseIntensity01, rateIntensity));
  const hailIntensity01 = wmo.hail ? clamp01(0.55 + precipIntensity01 * 0.45) : 0;

  // 3-layer cloud decomposition: use exact API layers when available, else derive physically
  const cloudTotal01 = clamp01((current.cloudCover ?? 0) / 100);
  const capeJkg = Math.max(0, current.capeJkg ?? (wmo.thunder ? 1400 : wmo.convective ? 550 : 0));
  const convective01 = clamp01(
    Math.max(
      wmo.thunder ? 0.92 : wmo.convective ? 0.62 : 0,
      smoothstep(250, 1800, capeJkg),
    ),
  );
  const cloudLow01 = current.cloudCoverLow !== undefined
    ? clamp01(current.cloudCoverLow / 100)
    : clamp01(
        wmo.fog
          ? Math.max(0.75, cloudTotal01)
          : precipKind !== 'none'
            ? Math.max(0.68, cloudTotal01 * 0.95)
            : cloudTotal01 * (0.65 + 0.30 * convective01),
      );
  const cloudMid01 = current.cloudCoverMid !== undefined
    ? clamp01(current.cloudCoverMid / 100)
    : clamp01(
        precipKind !== 'none'
          ? Math.max(0.55, cloudTotal01 * 0.85)
          : cloudTotal01 * 0.52,
      );
  const cloudHigh01 = current.cloudCoverHigh !== undefined
    ? clamp01(current.cloudCoverHigh / 100)
    : clamp01(0.10 + cloudTotal01 * 0.55);

  // Visibility & World-Space Fog / Ground Mist
  const dewSpread = Math.max(0, tempC - dewPointC);
  const defaultVisM = wmo.fog
    ? 140
    : precipKind === 'snow'
      ? Math.max(280, 4200 - precipIntensity01 * 3400)
      : precipKind === 'rain' || precipKind === 'hail'
        ? Math.max(600, 9500 - precipIntensity01 * 7200)
        : 24000;
  const visibilityM = clamp(current.visibilityM ?? defaultVisM, 40, 50000);
  const fogDensity01 = wmo.fog
    ? clamp01(smoothstep(1800, 90, visibilityM))
    : clamp01(smoothstep(1200, 120, visibilityM) * 0.85);
  const dawnQuiet = (1 - celestial.daylight01 * 0.72) * (1 - smoothstep(14, 28, windSpeedKmh));
  const groundMist01 = clamp01(
    Math.max(
      fogDensity01 * 0.9,
      smoothstep(3.0, 0.3, dewSpread) * smoothstep(78, 97, rhPct) * dawnQuiet * 0.78,
    ),
  );
  const fogHeightM = wmo.fog ? 16.0 : 5.5 + fogDensity01 * 12.0;

  // Surface Wetness, Puddles & Impact Ripples (staggered progress bands per skill contract!)
  const isLiquidPrecip = precipKind === 'drizzle' || precipKind === 'rain' || precipKind === 'hail' || precipKind === 'sleet';
  const isFreezingPrecip = precipKind === 'freezing-rain';
  const surfaceWetness01 = clamp01(
    isLiquidPrecip
      ? (precipKind === 'drizzle'
          ? 0.28 + precipIntensity01 * 0.34
          : 0.45 + precipIntensity01 * 0.55)
      : isFreezingPrecip
        ? 0.42 + precipIntensity01 * 0.38
        : wmo.fog && !wmo.rimeFog
          ? 0.26
          : smoothstep(86, 98, rhPct) * 0.18,
  );
  // Puddles do NOT appear in light drizzle — only when steady rain / showers / heavy wetness arrives
  const puddleFill01 = precipKind === 'rain' || precipKind === 'hail'
    ? clamp01(smoothstep(0.32, 0.88, precipIntensity01) * (0.45 + 0.55 * soilMoistureFrac))
    : 0;
  const rainImpact01 = precipKind === 'rain' || precipKind === 'hail'
    ? clamp01(smoothstep(0.20, 0.95, precipIntensity01))
    : precipKind === 'drizzle'
      ? clamp01(precipIntensity01 * 0.25)
      : 0;

  // Snowpack, Frost Rime, Dew Sheen & Freezing-Rain Ice Glaze
  const snowDepthM = Math.max(
    0,
    current.snowDepthM ?? (precipKind === 'snow' ? 0.04 + precipIntensity01 * 0.14 : 0),
  );
  const snowCoverage01 = clamp01(
    Math.max(
      smoothstep(0.004, 0.08, snowDepthM),
      precipKind === 'snow' ? 0.35 + precipIntensity01 * 0.65 : 0,
    ),
  );
  const iceGlaze01 = isFreezingPrecip
    ? clamp01(0.72 + precipIntensity01 * 0.28)
    : (tempC <= -0.5 && surfaceWetness01 > 0.2 && snowCoverage01 < 0.2 ? 0.35 : 0);
  const rawFrost = wmo.rimeFog
    ? 0.85
    : snowCoverage01 < 0.35 && tempC <= 1.2 && dewSpread < 2.2
      ? smoothstep(1.5, -1.5, tempC) * smoothstep(2.5, 0.2, dewSpread) * (1 - smoothstep(18, 34, windSpeedKmh))
      : 0;
  // Liquid supercooled freezing rain forms a transparent glassy black-ice clearcoat glaze — ZERO opaque matte white frost!
  const frostRime01 = isFreezingPrecip ? 0 : clamp01(rawFrost);
  const dewSheen01 = tempC > 1.0 && precipKind === 'none' && snowCoverage01 < 0.05
    ? clamp01(smoothstep(2.4, 0.2, dewSpread) * smoothstep(80, 96, rhPct) * dawnQuiet)
    : 0;
  const pondIce01 = clamp01(
    smoothstep(-0.5, -5.0, tempC) * 0.75 +
    smoothstep(0.02, 0.12, snowDepthM) * smoothstep(1.0, -2.0, tempC) * 0.45 +
    iceGlaze01 * 0.35,
  );

  // Heatwave / Drought Dust & Aerosol Turbidity
  const droughtDust01 = precipKind === 'none' && snowCoverage01 < 0.02
    ? clamp01(smoothstep(29, 40, tempC) * smoothstep(45, 18, rhPct) * smoothstep(0.45, 0.12, soilMoistureFrac))
    : 0;
  const turbidity = clamp(
    2.2 + droughtDust01 * 4.8 + fogDensity01 * 3.5 + cloudTotal01 * 1.4 - precipIntensity01 * 0.8,
    1.8,
    10.0,
  );

  // Electrical storm frequency
  const lightningPerMin = wmo.thunder
    ? clamp(4.5 + precipIntensity01 * 8.0 + convective01 * 5.0, 3, 18)
    : capeJkg > 1200 && precipKind === 'rain'
      ? clamp((capeJkg - 1200) / 300, 0, 6)
      : 0;

  // Direct & Diffuse Solar Flux (W/m²)
  const sinElev = Math.max(0, Math.sin(celestial.sunElevationDeg * DEG2RAD));
  const clearGhi = 980 * Math.pow(sinElev, 1.15);
  const fallbackDirect = clearGhi * (1 - 0.78 * cloudLow01 - 0.35 * cloudMid01) * (1 - fogDensity01 * 0.85);
  const fallbackDiffuse = clearGhi * (0.14 + 0.38 * cloudTotal01 * (1 - 0.45 * cloudLow01));
  const directSolarWm2 = Math.max(
    0,
    current.directNormalWm2 !== undefined ? current.directNormalWm2 * sinElev : fallbackDirect,
  );
  const diffuseSolarWm2 = Math.max(
    0,
    current.diffuseWm2 !== undefined ? current.diffuseWm2 : fallbackDiffuse,
  );

  // Regime classification (priority ordered for clear visual & HUD semantics)
  const regime = resolveRegime({
    wmo,
    precipKind,
    celestial,
    tempC,
    cloudTotal01,
    fogDensity01,
    frostRime01,
    dewSheen01,
    snowCoverage01,
    droughtDust01,
  });

  return {
    regime,
    weatherCode: current.weatherCode,
    description: current.weatherDesc || wmo.desc,
    source: opts.source ?? current.provider ?? 'live',
    tempC,
    dewPointC,
    wetBulbC,
    rhPct,
    vpdKPa,
    pressureHpa,
    soilTempC,
    soilMoistureFrac,
    windSpeedKmh,
    windGustsKmh,
    windDirFromDeg,
    windVecX: windVec.x,
    windVecZ: windVec.z,
    gustiness01,
    cloudTotal01,
    cloudLow01,
    cloudMid01,
    cloudHigh01,
    convective01,
    turbidity,
    visibilityM,
    groundMist01,
    fogDensity01,
    fogHeightM,
    precipKind,
    precipRateMmH,
    precipIntensity01,
    hailIntensity01,
    surfaceWetness01,
    puddleFill01,
    rainImpact01,
    snowCoverage01,
    snowDepthM,
    frostRime01,
    dewSheen01,
    iceGlaze01,
    pondIce01,
    droughtDust01,
    capeJkg,
    lightningPerMin,
    directSolarWm2,
    diffuseSolarWm2,
    celestial,
  };
}

function resolveRegime(args: {
  wmo: WmoClassification;
  precipKind: PrecipKind;
  celestial: CelestialState;
  tempC: number;
  cloudTotal01: number;
  fogDensity01: number;
  frostRime01: number;
  dewSheen01: number;
  snowCoverage01: number;
  droughtDust01: number;
}): WeatherRegime {
  if (args.wmo.hail || args.precipKind === 'hail') return 'hail';
  if (args.wmo.thunder) return 'thunderstorm';
  if (args.precipKind === 'freezing-rain') return 'freezing-rain';
  if (args.precipKind === 'snow' || args.precipKind === 'sleet') return 'snow';
  if (args.precipKind === 'rain') return 'rain';
  if (args.precipKind === 'drizzle') return 'drizzle';
  if (args.wmo.rimeFog) return 'rime-fog';
  if (args.wmo.fog || args.fogDensity01 > 0.45) return 'fog';
  if (args.snowCoverage01 > 0.25) return 'snowpack-clear';
  if (args.frostRime01 > 0.35) return 'hoarfrost';
  if (args.dewSheen01 > 0.35) return 'dawn-dew';
  if (args.droughtDust01 > 0.40) return 'heatwave-drought';
  if (args.celestial.night01 > 0.65 && args.cloudTotal01 < 0.6) return 'night';
  if (args.cloudTotal01 >= 0.78) return 'overcast';
  if (args.cloudTotal01 >= 0.28) return 'partly-cloudy';
  return 'clear';
}

// ---------------------------------------------------------------------------
// Sim DailyEnvironment Series -> Diurnal CanonicalWeatherState (Deterministic)
// ---------------------------------------------------------------------------

/**
 * Pure deterministic diurnal weather reconstruction for a sim run day.
 * Reconstructs:
 *  - Diurnal temperature wave (min near dawn t=0.22, max mid-afternoon t=0.62)
 *  - Diurnal RH / dew-point curve (peaks at dawn, dips mid-afternoon)
 *  - Multi-day snowpack accumulation & degree-day melt mass balance over trailing 14 days
 *  - Consistent cloud cover, solar radiation, wind direction, and precipitation
 */
export function resolveCanonicalWeatherFromSimDay(
  series: readonly DailyEnvironment[],
  dayIndex: number,
  timeOfDay01: number,
  opts: { lat?: number; lng?: number; soilMoisturePct?: number } = {},
): CanonicalWeatherState {
  const safeIdx = Math.max(0, Math.min(series.length - 1, Math.floor(dayIndex)));
  const day = series[safeIdx];
  if (!day) {
    return GAUNTLET_WEATHER_PRESETS['clear-noon'];
  }

  // Trailing 14-day snowpack accumulation & degree-day melt mass balance (pure!)
  // Melt factor ~3.5 mm water equiv / (°C·day) above 0 °C; fresh snow density ~100 kg/m³ (1 mm SWE ≈ 0.01 m snow)
  let snowWaterEqMm = 0;
  const startLookback = Math.max(0, safeIdx - 14);
  for (let i = startLookback; i <= safeIdx; i++) {
    const d = series[i]!;
    if (d.snowDepthM !== undefined && Number.isFinite(d.snowDepthM)) {
      snowWaterEqMm = d.snowDepthM * 100;
      continue;
    }
    const meanT = (d.tMinC + d.tMaxC) * 0.5;
    if (d.snowfallCm !== undefined && Number.isFinite(d.snowfallCm)) {
      snowWaterEqMm += Math.max(0, d.snowfallCm) * 1.0;
    } else if (d.precipMm > 0 && meanT <= 1.0) {
      const snowFrac = clamp01((1.5 - meanT) / 3.0);
      snowWaterEqMm += d.precipMm * snowFrac;
    }
    if (meanT > 0) {
      snowWaterEqMm = Math.max(0, snowWaterEqMm - meanT * 3.5);
    }
  }
  const snowDepthM = clamp(snowWaterEqMm / 100, 0, 0.8);

  // Diurnal temperature cycle: trough at dawn (t=0.22), peak at afternoon (t=0.62)
  const t = clamp01(timeOfDay01);
  const phase = ((t - 0.22 + 1) % 1);
  const diurnal01 = phase <= 0.40
    ? 0.5 - 0.5 * Math.cos((phase / 0.40) * Math.PI)
    : 0.5 + 0.5 * Math.cos(((phase - 0.40) / 0.60) * Math.PI);
  const tempC = day.tMinC + (day.tMaxC - day.tMinC) * diurnal01;

  const precipDay = Math.max(0, day.precipMm);
  const aridity = clamp01((day.etoMm - precipDay * 0.5) / 8);
  const baseRh = day.rhMeanPct ?? clamp(46 + precipDay * 4.5 - aridity * 22, 18, 95);
  // RH rises at dawn and drops during afternoon peak
  const rhPct = clamp(baseRh + (0.5 - diurnal01) * 22, 14, 99);
  const dewPointC = dewPointMagnusC(tempC, rhPct);

  const cloudCover = day.cloudCoverMeanPct ?? clamp(8 + precipDay * 7.2 - aridity * 6, 4, 98);
  const windSpeedKmh = day.windSpeedMaxKmh !== undefined
    ? Math.max(2, day.windSpeedMaxKmh * (0.55 + 0.45 * diurnal01))
    : 6 + precipDay * 1.8 + aridity * 3;
  // Deterministic wind direction rotation if absent from archive row
  const windDirDeg = day.windDirDominantDeg ?? ((210 + (safeIdx * 37) % 110) % 360);

  // Spread daily precipitation into an instantaneous equivalent rate (mm/h)
  const precipRateMmH = precipDay > 0.2 ? clamp(precipDay / 5.5, 0.2, 22) : 0;
  let weatherCode = day.weatherCode ?? 0;
  if (day.weatherCode === undefined) {
    if (precipDay >= 28 && day.tMaxC >= 20) weatherCode = 95;
    else if (precipDay > 0.3 && tempC <= 0.8) weatherCode = precipDay > 8 ? 75 : 73;
    else if (precipDay > 12) weatherCode = 65;
    else if (precipDay > 3) weatherCode = 63;
    else if (precipDay > 0.3) weatherCode = 51;
    else if (cloudCover >= 78) weatherCode = 3;
    else if (cloudCover >= 32) weatherCode = 2;
    else weatherCode = 0;
  }

  const syntheticCurrent: WeatherCurrent = {
    tempC,
    feelsLikeC: tempC,
    humidity: rhPct,
    dewPointC,
    windSpeedKmh,
    windGustsKmh: windSpeedKmh * (1.28 + (precipDay > 10 ? 0.35 : 0)),
    windDirDeg,
    precipMm: precipRateMmH,
    snowfallCm: tempC <= 0.8 ? precipRateMmH * 0.9 : 0,
    snowDepthM,
    uvIndex: diurnal01 * 7 * (1 - cloudCover / 130),
    cloudCover,
    soilTempC: (day.tMinC + day.tMaxC) * 0.5 - 1.2,
    soilMoisture: opts.soilMoisturePct ?? clamp(22 + precipDay * 3.5 + (1 - aridity) * 38, 6, 95),
    weatherCode,
    weatherDesc: `${classifyWmoCode(weatherCode).desc} (sim)`,
    shortwaveWm2: day.solarRadiationMJm2Day != null ? (day.solarRadiationMJm2Day * 1e6) / 86400 * 2.2 * diurnal01 : undefined,
    provider: 'sim',
  };

  return resolveCanonicalWeatherFromLive(syntheticCurrent, {
    dateISO: day.date,
    timeOfDay01: t,
    lat: opts.lat,
    lng: opts.lng,
    source: 'sim',
  });
}

// ---------------------------------------------------------------------------
// 12 Canonical Weather Gauntlet Presets (100% Deterministic)
// ---------------------------------------------------------------------------

function makePreset(
  id: WeatherGauntletPresetId,
  current: WeatherCurrent,
  opts: ResolveWeatherOptions,
): CanonicalWeatherState {
  return resolveCanonicalWeatherFromLive(current, {
    ...opts,
    source: `preset:${id}`,
  });
}

export const GAUNTLET_WEATHER_PRESETS: Record<WeatherGauntletPresetId, CanonicalWeatherState> = {
  'clear-noon': makePreset('clear-noon', {
    tempC: 22, feelsLikeC: 22, humidity: 48, dewPointC: 10.5, windSpeedKmh: 7, windGustsKmh: 10, windDirDeg: 245,
    precipMm: 0, uvIndex: 7.5, cloudCover: 24, cloudCoverLow: 24, cloudCoverMid: 10, cloudCoverHigh: 28,
    soilTempC: 18, soilMoisture: 46, visibilityM: 32000, weatherCode: 1, weatherDesc: 'Mainly clear',
  }, { dateISO: '2026-06-21', timeOfDay01: 0.50, lat: 45.52, lng: -122.68 }),

  'golden-hour': makePreset('golden-hour', {
    tempC: 20, feelsLikeC: 19.5, humidity: 56, dewPointC: 11.0, windSpeedKmh: 8, windGustsKmh: 12, windDirDeg: 260,
    precipMm: 0, uvIndex: 1.4, cloudCover: 28, cloudCoverLow: 16, cloudCoverMid: 18, cloudCoverHigh: 38,
    soilTempC: 19, soilMoisture: 44, visibilityM: 24000, weatherCode: 2, weatherDesc: 'Partly cloudy',
  }, { dateISO: '2026-07-18', timeOfDay01: 0.83, lat: 45.52, lng: -122.68, forceLowGoldenDeg: 8.5 }),

  'dawn-frost-dew': makePreset('dawn-frost-dew', {
    tempC: -0.6, feelsLikeC: -2.0, humidity: 96, dewPointC: -1.1, windSpeedKmh: 3, windGustsKmh: 5, windDirDeg: 65,
    precipMm: 0, uvIndex: 0.3, cloudCover: 12, cloudCoverLow: 8, cloudCoverMid: 4, cloudCoverHigh: 14,
    soilTempC: 1.0, soilMoisture: 58, visibilityM: 3800, weatherCode: 0, weatherDesc: 'Clear dawn frost',
  }, { dateISO: '2026-10-28', timeOfDay01: 0.25, lat: 45.52, lng: -122.68, forceLowGoldenDeg: 6.0 }),

  'dense-fog': makePreset('dense-fog', {
    tempC: 8.5, feelsLikeC: 7.5, humidity: 99, dewPointC: 8.3, windSpeedKmh: 4, windGustsKmh: 6, windDirDeg: 185,
    precipMm: 0, uvIndex: 0.8, cloudCover: 92, cloudCoverLow: 95, cloudCoverMid: 40, cloudCoverHigh: 20,
    soilTempC: 9.0, soilMoisture: 68, visibilityM: 120, weatherCode: 45, weatherDesc: 'Dense fog',
  }, { dateISO: '2026-11-08', timeOfDay01: 0.34, lat: 45.52, lng: -122.68 }),

  'light-drizzle': makePreset('light-drizzle', {
    tempC: 11.5, feelsLikeC: 10.5, humidity: 92, dewPointC: 10.2, windSpeedKmh: 10, windGustsKmh: 15, windDirDeg: 215,
    precipMm: 0.45, rainMm: 0.45, uvIndex: 1.2, cloudCover: 88, cloudCoverLow: 86, cloudCoverMid: 65, cloudCoverHigh: 30,
    soilTempC: 11.0, soilMoisture: 64, visibilityM: 4800, weatherCode: 51, weatherDesc: 'Light drizzle',
  }, { dateISO: '2026-04-14', timeOfDay01: 0.46, lat: 45.52, lng: -122.68 }),

  'heavy-rainstorm': makePreset('heavy-rainstorm', {
    tempC: 13.0, feelsLikeC: 11.0, humidity: 95, dewPointC: 12.2, windSpeedKmh: 28, windGustsKmh: 44, windDirDeg: 220,
    precipMm: 9.5, rainMm: 9.5, uvIndex: 0.7, cloudCover: 98, cloudCoverLow: 98, cloudCoverMid: 90, cloudCoverHigh: 65,
    soilTempC: 12.0, soilMoisture: 88, visibilityM: 1400, weatherCode: 65, weatherDesc: 'Heavy rain',
  }, { dateISO: '2026-05-09', timeOfDay01: 0.52, lat: 45.52, lng: -122.68 }),

  'thunderstorm-hail': makePreset('thunderstorm-hail', {
    tempC: 17.5, feelsLikeC: 16.0, humidity: 91, dewPointC: 16.0, windSpeedKmh: 42, windGustsKmh: 68, windDirDeg: 250,
    precipMm: 16.0, rainMm: 14.0, capeJkg: 2200, uvIndex: 0.4, cloudCover: 100, cloudCoverLow: 100, cloudCoverMid: 96, cloudCoverHigh: 92,
    soilTempC: 16.5, soilMoisture: 92, visibilityM: 950, weatherCode: 96, weatherDesc: 'Thunderstorm with hail',
  }, { dateISO: '2026-07-24', timeOfDay01: 0.64, lat: 45.52, lng: -122.68 }),

  'snowfall-accumulation': makePreset('snowfall-accumulation', {
    tempC: -3.2, feelsLikeC: -7.5, humidity: 89, dewPointC: -4.7, windSpeedKmh: 16, windGustsKmh: 25, windDirDeg: 35,
    precipMm: 2.8, snowfallCm: 2.6, snowDepthM: 0.14, uvIndex: 0.8, cloudCover: 94, cloudCoverLow: 92, cloudCoverMid: 82, cloudCoverHigh: 45,
    soilTempC: -0.5, soilMoisture: 72, visibilityM: 1100, weatherCode: 75, weatherDesc: 'Heavy snow',
  }, { dateISO: '2026-01-19', timeOfDay01: 0.48, lat: 45.52, lng: -122.68 }),

  'freezing-rain-glaze': makePreset('freezing-rain-glaze', {
    tempC: -1.4, feelsLikeC: -5.2, humidity: 94, dewPointC: -2.2, windSpeedKmh: 18, windGustsKmh: 28, windDirDeg: 75,
    precipMm: 5.8, rainMm: 5.8, snowDepthM: 0, uvIndex: 0.5, cloudCover: 96, cloudCoverLow: 94, cloudCoverMid: 84, cloudCoverHigh: 45,
    soilTempC: -0.8, soilMoisture: 80, visibilityM: 3200, weatherCode: 67, weatherDesc: 'Heavy freezing rain',
  }, { dateISO: '2026-01-24', timeOfDay01: 0.44, lat: 45.52, lng: -122.68 }),

  'heatwave-drought': makePreset('heatwave-drought', {
    tempC: 39.2, feelsLikeC: 38.5, humidity: 18, dewPointC: 10.6, windSpeedKmh: 19, windGustsKmh: 30, windDirDeg: 170,
    precipMm: 0, uvIndex: 10.5, cloudCover: 6, cloudCoverLow: 3, cloudCoverMid: 4, cloudCoverHigh: 10,
    soilTempC: 34.0, soilMoisture: 10, visibilityM: 28000, weatherCode: 0, weatherDesc: 'Extreme heat & drought',
  }, { dateISO: '2026-08-08', timeOfDay01: 0.56, lat: 38.54, lng: -121.74 }),

  'clear-night-fullmoon': makePreset('clear-night-fullmoon', {
    tempC: 11.0, feelsLikeC: 10.2, humidity: 68, dewPointC: 5.3, windSpeedKmh: 5, windGustsKmh: 8, windDirDeg: 295,
    precipMm: 0, uvIndex: 0, cloudCover: 10, cloudCoverLow: 4, cloudCoverMid: 6, cloudCoverHigh: 12,
    soilTempC: 13.0, soilMoisture: 48, visibilityM: 30000, weatherCode: 0, weatherDesc: 'Clear night (full moon)',
  }, { dateISO: '2026-06-29', timeOfDay01: 0.05, lat: 45.52, lng: -122.68, moonPhaseOverride: 0.98 }),

  'greenhouse-storm-interior': makePreset('greenhouse-storm-interior', {
    tempC: 11.0, feelsLikeC: 8.5, humidity: 95, dewPointC: 10.2, windSpeedKmh: 32, windGustsKmh: 52, windDirDeg: 230,
    precipMm: 11.0, rainMm: 11.0, uvIndex: 0.5, cloudCover: 99, cloudCoverLow: 98, cloudCoverMid: 92, cloudCoverHigh: 70,
    soilTempC: 11.5, soilMoisture: 86, visibilityM: 1200, weatherCode: 65, weatherDesc: 'Heavy rainstorm (greenhouse)',
  }, { dateISO: '2026-05-12', timeOfDay01: 0.50, lat: 45.52, lng: -122.68 }),
};

export const GAUNTLET_PRESET_IDS = Object.keys(GAUNTLET_WEATHER_PRESETS) as WeatherGauntletPresetId[];

export function isGauntletPresetId(value: string | null | undefined): value is WeatherGauntletPresetId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GAUNTLET_WEATHER_PRESETS, value);
}

export function isWeatherDebugMode(value: string | null | undefined): value is WeatherDebugMode {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(WEATHER_DEBUG_MODE_ID, value);
}

export interface WeatherUrlOverrides {
  preset: WeatherGauntletPresetId | null;
  debugMode: WeatherDebugMode;
  freezeClock: boolean;
  /** Optional 5-term veil audit bitmask (`?ffveil=11111`: aerial,fog,cloudHaze,bloom,grade). */
  veilFlags: {
    aerial: boolean;
    fog: boolean;
    cloudHaze: boolean;
    bloom: boolean;
    grade: boolean;
  };
}

export function parseWeatherUrlOverrides(search: string): WeatherUrlOverrides {
  const params = new URLSearchParams(search);
  const rawPreset = params.get('ffweather');
  const rawDbg = params.get('ffweatherDbg');
  const rawVeil = params.get('ffveil');
  const bit = (idx: number) => !rawVeil || rawVeil.length <= idx || rawVeil[idx] !== '0';

  return {
    preset: isGauntletPresetId(rawPreset) ? rawPreset : null,
    debugMode: isWeatherDebugMode(rawDbg) ? rawDbg : 'final',
    freezeClock: params.get('fffreeze') === '1',
    veilFlags: {
      aerial: bit(0),
      fog: bit(1),
      cloudHaze: bit(2),
      bloom: bit(3),
      grade: bit(4),
    },
  };
}
