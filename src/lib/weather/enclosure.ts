/**
 * 9-World Enclosure Microclimate Partition Router.
 *
 * Partitions `CanonicalWeatherState` into `(exterior, boundary, interior)` so
 * every one of FarmFriend's 9 growing worlds responds physically and honestly:
 *  - Open worlds (`open-field`, `garden-beds`): full outdoor weather + surfaces.
 *  - Protected glazed worlds (`greenhouse-glass`, `hoophouse`, `cold-frame`):
 *    exterior weather remains visible outside glazing; ZERO indoor rain, snow,
 *    or puddles; glass/poly panes gain sliding raindrops, dew-point interior
 *    condensation fogging, frost crystals, and roof snow accumulation.
 *  - Sealed indoor worlds (`grow-tent`, `grow-room`, `warehouse-vertical`,
 *    `container-farm`): isolated visually (studio backdrop, zero sky/precip),
 *    optional muffled exterior storm acoustic attenuation on warehouse/container roofs.
 */
import { archetypes, ARCHETYPE_FOR_SURFACE } from '@/creative/archetypes';
import type { ArchetypeId, EnvKind, PlanSurface } from '@/types';
import { clamp01, dewPointMagnusC, smoothstep, type CanonicalWeatherState } from './canonical';

export type AcousticRoofSurface = 'soil' | 'glass' | 'poly' | 'metal' | 'sealed';

export interface EnclosureBoundaryWeather {
  /** Sliding animated raindrop intensity on exterior glass/poly panes (0..1). */
  glassRaindrops01: number;
  /** Interior dew-point condensation fogging on cool glazing (0..1). */
  glassCondensation01: number;
  /** Crystalline frost/ice rim on exterior glazing (0..1). */
  glassFrost01: number;
  /** Exterior snow load resting on pitched greenhouse/hoophouse roof (0..1). */
  roofSnowCap01: number;
  /** Acoustic timbre for rainfall impacts in procedural Web Audio. */
  acousticSurface: AcousticRoofSurface;
  /** Sound muffling multiplier for exterior rain/wind heard from inside (0..1). */
  rainMuffleFactor: number;
}

export interface EnclosureInteriorWeather {
  envKind: EnvKind;
  archetypeId: ArchetypeId;
  /** True only for open outdoor worlds. */
  precipAllowed: boolean;
  /** True only for open outdoor worlds. */
  puddlesAllowed: boolean;
  /** True only for open outdoor worlds. */
  groundSnowAllowed: boolean;
  /** True for tent / grow-room / warehouse / container (opaque walls & roof). */
  sealedOpaque: boolean;
  /** True for greenhouse / hoophouse / cold-frame (transparent glazing sees sky/storm). */
  glazedTranslucent: boolean;
  /** Wind speed multiplier experienced by interior foliage (0..1). */
  interiorWindScale: number;
  /** Direct/diffuse solar transmittance through enclosure cover (0..1). */
  solarTransmission: number;
  /** Estimated interior air temperature (°C) if not supplied by Vanthoor climate. */
  interiorTempC: number;
  /** Estimated interior relative humidity (%) if not supplied by Vanthoor climate. */
  interiorRhPct: number;
}

export interface PartitionedEnclosureWeather {
  exterior: CanonicalWeatherState;
  boundary: EnclosureBoundaryWeather;
  interior: EnclosureInteriorWeather;
}

const SEALED_ARCHETYPES: ReadonlySet<ArchetypeId> = new Set([
  'grow-tent',
  'grow-room',
  'warehouse-vertical',
  'container-farm',
  'shrimp-ras',
  'garage',
  'mushroom-house',
  'houseplant-zone',
]);

const GLAZED_ARCHETYPES: ReadonlySet<ArchetypeId> = new Set([
  'greenhouse-glass',
  'hoophouse',
  'cold-frame',
  'aquaponics-house',
  'passive-solar-greenhouse',
]);

export function resolveArchetypeId(surface: PlanSurface, archetype?: ArchetypeId | null): ArchetypeId {
  if (archetype && Object.prototype.hasOwnProperty.call(archetypes, archetype)) {
    return archetype;
  }
  return ARCHETYPE_FOR_SURFACE[surface] ?? 'open-field';
}

export function partitionEnclosureWeather(
  exterior: CanonicalWeatherState,
  surface: PlanSurface,
  archetype?: ArchetypeId | null,
  indoorTelemetry?: { tempC?: number; rhPct?: number },
): PartitionedEnclosureWeather {
  const archetypeId = resolveArchetypeId(surface, archetype);
  const arch = archetypes[archetypeId];
  const rainPermeable = arch.rainEnters;
  const sealedOpaque = !rainPermeable && (SEALED_ARCHETYPES.has(archetypeId) || surface === 'tent' || surface === 'indoor' || surface === 'warehouse');
  const glazedTranslucent = !rainPermeable && !sealedOpaque && (GLAZED_ARCHETYPES.has(archetypeId) || surface === 'greenhouse' || surface === 'hoophouse');
  const isOpen = rainPermeable || (!sealedOpaque && !glazedTranslucent);

  // Estimate interior microclimate when explicit telemetry/Vanthoor day isn't passed
  const defaultIndoorTempC = isOpen
    ? exterior.tempC
    : sealedOpaque
      ? 21.5
      : Math.max(exterior.tempC + 4.5, archetypeId === 'greenhouse-glass' ? 14.0 : 6.0);
  const defaultIndoorRhPct = isOpen
    ? exterior.rhPct
    : sealedOpaque
      ? 62
      : Math.min(92, Math.max(58, exterior.rhPct * 0.65 + 28));

  const interiorTempC = indoorTelemetry?.tempC ?? defaultIndoorTempC;
  const interiorRhPct = indoorTelemetry?.rhPct ?? defaultIndoorRhPct;

  // Boundary glazing physics: interior pane temperature approximates average of indoor & outdoor air,
  // while exterior pane edges & mullions track cold exterior air tightly (0.20*in + 0.80*out).
  // Condensation forms when interior dew point exceeds interior glass temperature; exterior frost
  // rims glass when exterior glass temperature drops below freezing in humid or snowy air.
  const glassTempC = 0.52 * interiorTempC + 0.48 * exterior.tempC;
  const outerGlassTempC = 0.20 * interiorTempC + 0.80 * exterior.tempC;
  const interiorDewC = dewPointMagnusC(interiorTempC, interiorRhPct);
  const condensationMarginC = interiorDewC - glassTempC;

  const glassRaindrops01 = glazedTranslucent
    ? clamp01(
        exterior.precipKind === 'rain' || exterior.precipKind === 'hail'
          ? 0.35 + exterior.precipIntensity01 * 0.65
          : exterior.precipKind === 'drizzle'
            ? 0.18 + exterior.precipIntensity01 * 0.32
            : exterior.precipKind === 'freezing-rain'
              ? 0.28 + exterior.precipIntensity01 * 0.45
              : 0,
      )
    : 0;

  const rainChilledPaneBonus = exterior.rainImpact01 * smoothstep(1.0, 5.5, interiorTempC - exterior.tempC) * 0.44;
  const glassCondensation01 = glazedTranslucent
    ? clamp01(
        Math.max(
          smoothstep(-0.8, 4.5, condensationMarginC) * (0.45 + 0.55 * smoothstep(55, 88, interiorRhPct)),
          rainChilledPaneBonus * smoothstep(55, 85, interiorRhPct),
        ),
      )
    : 0;

  const glassFrost01 = glazedTranslucent
    ? clamp01(
        Math.max(
          exterior.frostRime01 * 0.9,
          exterior.iceGlaze01 * 0.85,
          exterior.snowCoverage01 * smoothstep(1.5, -2.0, exterior.tempC) * 0.65,
          smoothstep(0.5, -3.5, outerGlassTempC) * smoothstep(55, 85, Math.max(interiorRhPct, exterior.rhPct)) * 0.78,
        ),
      )
    : 0;

  // Steep glass sheds snow faster than flat hoophouse crowns, still visibly accumulates on eaves
  const roofSnowCap01 = glazedTranslucent
    ? clamp01(exterior.snowCoverage01 * (archetypeId === 'greenhouse-glass' ? 0.72 : 0.86))
    : 0;

  let acousticSurface: AcousticRoofSurface = 'soil';
  let rainMuffleFactor = 1.0;
  if (archetypeId === 'greenhouse-glass' || archetypeId === 'cold-frame') {
    acousticSurface = 'glass';
    rainMuffleFactor = 0.72;
  } else if (archetypeId === 'hoophouse') {
    acousticSurface = 'poly';
    rainMuffleFactor = 0.82;
  } else if (archetypeId === 'warehouse-vertical' || archetypeId === 'container-farm') {
    acousticSurface = 'metal';
    rainMuffleFactor = 0.28;
  } else if (sealedOpaque) {
    acousticSurface = 'sealed';
    rainMuffleFactor = 0.14;
  }

  return {
    exterior,
    boundary: {
      glassRaindrops01,
      glassCondensation01,
      glassFrost01,
      roofSnowCap01,
      acousticSurface,
      rainMuffleFactor,
    },
    interior: {
      envKind: arch.kind,
      archetypeId,
      precipAllowed: isOpen,
      puddlesAllowed: isOpen,
      groundSnowAllowed: isOpen,
      sealedOpaque,
      glazedTranslucent,
      interiorWindScale: isOpen ? 1.0 : glazedTranslucent ? 0.08 : 0.02,
      solarTransmission: isOpen ? 1.0 : arch.coverTransmission,
      interiorTempC,
      interiorRhPct,
    },
  };
}
