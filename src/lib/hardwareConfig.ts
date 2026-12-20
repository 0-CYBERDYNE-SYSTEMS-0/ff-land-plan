// Self-describing AI-friendly JSON configuration schema, fail-closed validator,
// import/export serializer, one-click external AI research prompt generator,
// and pure programmatic apply/validate seam for future agents.
// Zero built-in LLM API calls — pure deterministic TypeScript.

import {
  HARDWARE_VARIANTS,
  hardwareVariantById,
  hardwareVariantsForSlug,
} from '@/data/hardwareCatalog';
import { updateEquipmentInstanceConfigInEnv } from '@/lib/spatialMutations';
import type {
  Environment,
  EnvironmentAssetInstance,
  EquipmentInstanceConfig,
  ExhaustRouting,
} from '@/types';

export const HARDWARE_CONFIG_SCHEMA_VERSION = 'ff-hardware-config/v1' as const;

export interface HardwareConfigDocument {
  schemaVersion: typeof HARDWARE_CONFIG_SCHEMA_VERSION;
  slug?: string;
  variantId?: string;
  label?: string;
  specs: {
    watts?: number;
    ppfUmolS?: number;
    efficacyUmolJ?: number;
    cfm?: number;
    litresPerDay?: number;
    heatingKw?: number;
    coolingKw?: number;
    reservoirL?: number;
  };
  controls: {
    dimmerPct?: number;
    photoperiodH?: number;
    autoFlipDate?: string;
    dayTempC?: number;
    nightTempC?: number;
    targetRhPct?: number;
    targetVpdKPa?: number;
    leafTempOffsetC?: number;
    exhaustRouting?: ExhaustRouting;
    targetEcMsCm?: number;
    targetPh?: number;
    waterTempC?: number;
    salinityPpt?: number;
    targetDoMgL?: number;
    feedingRatePctBw?: number;
  };
  specSource?: 'default' | 'custom' | 'json-import';
}

export const HARDWARE_CONFIG_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'FarmFriend Hardware Configuration (ff-hardware-config/v1)',
  description:
    'Brand-neutral equipment configuration document for FarmFriend 3D digital-twin hardware instances. Omit unused fields.',
  type: 'object',
  additionalProperties: false,
  required: ['schemaVersion'],
  properties: {
    schemaVersion: { const: HARDWARE_CONFIG_SCHEMA_VERSION },
    slug: { type: 'string', description: 'Equipment asset slug (e.g. grow-light, humidifier, exhaust-fan, dehumidifier, hvac-unit, nutrient-reservoir, fish-tank).' },
    variantId: {
      type: 'string',
      enum: HARDWARE_VARIANTS.map((v) => v.id),
      description: 'Brand-neutral visual & default physics archetype ID.',
    },
    label: { type: 'string', maxLength: 64, description: 'Optional user-visible display name.' },
    specs: {
      type: 'object',
      additionalProperties: false,
      properties: {
        watts: { type: 'number', minimum: 0, maximum: 25000, description: 'Rated electrical draw (W).' },
        ppfUmolS: { type: 'number', minimum: 0, maximum: 10000, description: 'Total photosynthetic photon flux (µmol/s).' },
        efficacyUmolJ: { type: 'number', minimum: 0.2, maximum: 5.0, description: 'Fixture photon efficacy (µmol/J).' },
        cfm: { type: 'number', minimum: 0, maximum: 25000, description: 'Rated airflow (CFM).' },
        litresPerDay: { type: 'number', minimum: 0, maximum: 2000, description: 'Moisture removal or addition rate (L/day at operating RH).' },
        heatingKw: { type: 'number', minimum: 0, maximum: 200, description: 'Thermal heating capacity (kW).' },
        coolingKw: { type: 'number', minimum: 0, maximum: 200, description: 'Thermal cooling capacity (kW).' },
        reservoirL: { type: 'number', minimum: 0, maximum: 250000, description: 'Tank / reservoir liquid volume (L).' },
      },
    },
    controls: {
      type: 'object',
      additionalProperties: false,
      properties: {
        dimmerPct: { type: 'number', minimum: 0, maximum: 100 },
        photoperiodH: { type: 'number', minimum: 0, maximum: 24 },
        autoFlipDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        dayTempC: { type: 'number', minimum: -10, maximum: 55 },
        nightTempC: { type: 'number', minimum: -10, maximum: 55 },
        targetRhPct: { type: 'number', minimum: 5, maximum: 100 },
        targetVpdKPa: { type: 'number', minimum: 0.1, maximum: 4.5 },
        leafTempOffsetC: { type: 'number', minimum: -8, maximum: 5 },
        exhaustRouting: { enum: ['parent-room', 'outdoor'] },
        targetEcMsCm: { type: 'number', minimum: 0, maximum: 12 },
        targetPh: { type: 'number', minimum: 3.0, maximum: 10.0 },
        waterTempC: { type: 'number', minimum: 2, maximum: 40 },
        salinityPpt: { type: 'number', minimum: 0, maximum: 45 },
        targetDoMgL: { type: 'number', minimum: 1, maximum: 16 },
        feedingRatePctBw: { type: 'number', minimum: 0, maximum: 15 },
      },
    },
    specSource: { enum: ['default', 'custom', 'json-import'] },
  },
} as const;

const SPEC_BOUNDS: Readonly<Record<keyof HardwareConfigDocument['specs'], [number, number]>> = {
  watts: [0, 25000],
  ppfUmolS: [0, 10000],
  efficacyUmolJ: [0.2, 5.0],
  cfm: [0, 25000],
  litresPerDay: [0, 2000],
  heatingKw: [0, 200],
  coolingKw: [0, 200],
  reservoirL: [0, 250000],
};

const CONTROL_NUMERIC_BOUNDS: Readonly<Record<string, [number, number]>> = {
  dimmerPct: [0, 100],
  photoperiodH: [0, 24],
  dayTempC: [-10, 55],
  nightTempC: [-10, 55],
  targetRhPct: [5, 100],
  targetVpdKPa: [0.1, 4.5],
  leafTempOffsetC: [-8, 5],
  targetEcMsCm: [0, 12],
  targetPh: [3.0, 10.0],
  waterTempC: [2, 40],
  salinityPpt: [0, 45],
  targetDoMgL: [1, 16],
  feedingRatePctBw: [0, 15],
};

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const parsed = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

export type HardwareConfigValidationResult =
  | { ok: true; value: HardwareConfigDocument; config: EquipmentInstanceConfig }
  | { ok: false; errors: string[] };

/**
 * Fail-closed validator accepting either a parsed object or a raw JSON string.
 * Checks schema version, allowed keys, numeric bounds, variant compatibility,
 * and emits a compact `EquipmentInstanceConfig` ready for persistence.
 */
export function validateHardwareConfigPayload(
  input: unknown,
  expectedSlug?: string,
): HardwareConfigValidationResult {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (input.length > 32_000) {
      return { ok: false, errors: ['JSON payload exceeds maximum allowed size (32 KB).'] };
    }
    try {
      raw = JSON.parse(input);
    } catch (err) {
      return { ok: false, errors: [`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`] };
    }
  }

  if (!isPlainRecord(raw)) {
    return { ok: false, errors: ['Hardware config payload must be a JSON object.'] };
  }

  const errors: string[] = [];
  const allowedRootKeys = new Set(['schemaVersion', 'slug', 'variantId', 'label', 'specs', 'controls', 'specSource']);
  for (const key of Object.keys(raw)) {
    if (UNSAFE_KEYS.has(key) || !allowedRootKeys.has(key)) {
      errors.push(`Unknown or disallowed root key "${key}".`);
    }
  }

  if (raw.schemaVersion !== HARDWARE_CONFIG_SCHEMA_VERSION) {
    errors.push(`schemaVersion must equal "${HARDWARE_CONFIG_SCHEMA_VERSION}".`);
  }

  let slug: string | undefined;
  if (raw.slug !== undefined) {
    if (typeof raw.slug !== 'string' || raw.slug.trim().length === 0 || raw.slug.length > 48) {
      errors.push('slug must be a non-empty string (<= 48 chars).');
    } else {
      slug = raw.slug.trim();
      if (expectedSlug && slug !== expectedSlug) {
        errors.push(`Payload slug "${slug}" does not match target equipment slug "${expectedSlug}".`);
      }
    }
  }

  let variantId: string | undefined;
  if (raw.variantId !== undefined) {
    if (typeof raw.variantId !== 'string') {
      errors.push('variantId must be a string.');
    } else {
      const variant = hardwareVariantById(raw.variantId);
      if (!variant) {
        errors.push(`Unknown brand-neutral variantId "${raw.variantId}".`);
      } else {
        const targetSlug = expectedSlug ?? slug;
        if (targetSlug && variant.slug !== targetSlug) {
          errors.push(`variantId "${variant.id}" belongs to "${variant.slug}", not "${targetSlug}".`);
        }
        variantId = variant.id;
      }
    }
  }

  let label: string | undefined;
  if (raw.label !== undefined) {
    if (typeof raw.label !== 'string' || raw.label.trim().length === 0 || raw.label.trim().length > 64) {
      errors.push('label must be a non-empty string up to 64 characters.');
    } else {
      label = raw.label.trim();
    }
  }

  const specs: HardwareConfigDocument['specs'] = {};
  if (raw.specs !== undefined) {
    if (!isPlainRecord(raw.specs)) {
      errors.push('specs must be an object.');
    } else {
      for (const [key, val] of Object.entries(raw.specs)) {
        if (UNSAFE_KEYS.has(key) || !Object.prototype.hasOwnProperty.call(SPEC_BOUNDS, key)) {
          errors.push(`Unknown spec field "${key}".`);
          continue;
        }
        if (val === undefined) continue;
        const [min, max] = SPEC_BOUNDS[key as keyof HardwareConfigDocument['specs']];
        if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
          errors.push(`specs.${key} must be a finite number between ${min} and ${max}.`);
        } else {
          specs[key as keyof HardwareConfigDocument['specs']] = val;
        }
      }
    }
  }

  const controls: HardwareConfigDocument['controls'] = {};
  if (raw.controls !== undefined) {
    if (!isPlainRecord(raw.controls)) {
      errors.push('controls must be an object.');
    } else {
      for (const [key, val] of Object.entries(raw.controls)) {
        if (UNSAFE_KEYS.has(key)) {
          errors.push(`Disallowed control field "${key}".`);
          continue;
        }
        if (val === undefined) continue;
        if (key === 'autoFlipDate') {
          if (typeof val !== 'string' || !isValidIsoDate(val)) {
            errors.push('controls.autoFlipDate must be a valid YYYY-MM-DD date.');
          } else {
            controls.autoFlipDate = val;
          }
          continue;
        }
        if (key === 'exhaustRouting') {
          if (val !== 'parent-room' && val !== 'outdoor') {
            errors.push('controls.exhaustRouting must be "parent-room" or "outdoor".');
          } else {
            controls.exhaustRouting = val;
          }
          continue;
        }
        if (!Object.prototype.hasOwnProperty.call(CONTROL_NUMERIC_BOUNDS, key)) {
          errors.push(`Unknown control field "${key}".`);
          continue;
        }
        const [min, max] = CONTROL_NUMERIC_BOUNDS[key]!;
        if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
          errors.push(`controls.${key} must be a finite number between ${min} and ${max}.`);
        } else {
          (controls as Record<string, number>)[key] = val;
        }
      }
    }
  }

  let specSource: HardwareConfigDocument['specSource'] = 'json-import';
  if (raw.specSource !== undefined) {
    if (raw.specSource !== 'default' && raw.specSource !== 'custom' && raw.specSource !== 'json-import') {
      errors.push('specSource must be "default", "custom", or "json-import".');
    } else {
      specSource = raw.specSource;
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const value: HardwareConfigDocument = {
    schemaVersion: HARDWARE_CONFIG_SCHEMA_VERSION,
    ...(slug ? { slug } : {}),
    ...(variantId ? { variantId } : {}),
    ...(label ? { label } : {}),
    specs,
    controls,
    specSource,
  };

  const config: EquipmentInstanceConfig = {
    ...(variantId ? { variantId } : {}),
    ...(label ? { label } : {}),
    ...specs,
    ...controls,
    specSource,
  };

  return { ok: true, value, config };
}

export function exportHardwareConfigDocument(
  instance: Pick<EnvironmentAssetInstance, 'slug' | 'config'>,
): HardwareConfigDocument {
  const cfg = instance.config ?? {};
  const specs: HardwareConfigDocument['specs'] = {};
  const controls: HardwareConfigDocument['controls'] = {};

  for (const key of Object.keys(SPEC_BOUNDS) as Array<keyof HardwareConfigDocument['specs']>) {
    const val = cfg[key];
    if (typeof val === 'number' && Number.isFinite(val)) specs[key] = val;
  }
  for (const key of Object.keys(CONTROL_NUMERIC_BOUNDS)) {
    const val = (cfg as Record<string, unknown>)[key];
    if (typeof val === 'number' && Number.isFinite(val)) (controls as Record<string, number>)[key] = val;
  }
  if (cfg.autoFlipDate) controls.autoFlipDate = cfg.autoFlipDate;
  if (cfg.exhaustRouting) controls.exhaustRouting = cfg.exhaustRouting;

  return {
    schemaVersion: HARDWARE_CONFIG_SCHEMA_VERSION,
    slug: instance.slug,
    ...(cfg.variantId ? { variantId: cfg.variantId } : {}),
    ...(cfg.label ? { label: cfg.label } : {}),
    specs,
    controls,
    specSource: cfg.specSource ?? 'custom',
  };
}

export function exportHardwareConfigJson(
  instance: Pick<EnvironmentAssetInstance, 'slug' | 'config'>,
): string {
  return JSON.stringify(exportHardwareConfigDocument(instance), null, 2);
}

/**
 * Pure programmatic apply/validate seam for UI imports AND future automated
 * coding/planning agents. Returns a new immutable `Environment` on success or
 * structured validation errors on failure (fail-closed).
 */
export function applyHardwareConfigToEnvironment(
  environment: Environment,
  instanceId: string,
  payload: unknown,
):
  | { ok: true; environment: Environment; appliedConfig: EquipmentInstanceConfig }
  | { ok: false; errors: string[] } {
  const target = (environment.instances ?? []).find((inst) => inst.id === instanceId);
  if (!target) {
    return { ok: false, errors: [`Equipment instance "${instanceId}" was not found in environment "${environment.id}".`] };
  }
  const validated = validateHardwareConfigPayload(payload, target.slug);
  if (!validated.ok) return validated;

  const variantDefaults = validated.config.variantId
    ? hardwareVariantById(validated.config.variantId)?.defaultConfig ?? {}
    : {};
  const mergedPatch: Partial<EquipmentInstanceConfig> = {
    ...variantDefaults,
    ...validated.config,
  };
  const nextEnv = updateEquipmentInstanceConfigInEnv(environment, instanceId, mergedPatch);
  const updatedInstance = (nextEnv.instances ?? []).find((inst) => inst.id === instanceId);
  return {
    ok: true,
    environment: nextEnv,
    appliedConfig: updatedInstance?.config ?? mergedPatch,
  };
}

/**
 * Builds a clean, copy-pasteable prompt for an external AI assistant to look
 * up published datasheet specs for whatever real-world equipment the grower
 * owns and emit ONLY validated `ff-hardware-config/v1` JSON.
 */
export function buildAiHardwareResearchPrompt(
  slug: string,
  currentConfig?: EquipmentInstanceConfig,
  userDeviceDescription?: string,
): string {
  const variants = hardwareVariantsForSlug(slug);
  const variantLines = variants.length > 0
    ? variants.map((v) => `- "${v.id}": ${v.label} — ${v.summary}`).join('\n')
    : `- (no preset variants for "${slug}"; omit variantId)`;
  const currentExample = exportHardwareConfigJson({ slug, config: currentConfig });
  const deviceLine = userDeviceDescription?.trim()
    ? `Target equipment to research: ${userDeviceDescription.trim()}`
    : 'Target equipment to research: [REPLACE WITH YOUR REAL EQUIPMENT MODEL / DATASHEET]';

  return [
    'Research the published manufacturer datasheet specifications for the agricultural/CEA hardware described below and return ONLY a single valid JSON block matching FarmFriend schema "ff-hardware-config/v1".',
    '',
    deviceLine,
    `Equipment category slug: "${slug}"`,
    '',
    'Pick the closest brand-neutral visual/engineering variantId from:',
    variantLines,
    '',
    'Rules:',
    '1. Output ONLY raw JSON (no markdown commentary outside the JSON block).',
    '2. Set "schemaVersion": "ff-hardware-config/v1", "slug": "' + slug + '", and "specSource": "json-import".',
    '3. Use metric SI / horticultural units: watts (W), ppfUmolS (µmol/s), efficacyUmolJ (µmol/J), cfm (CFM), litresPerDay (L/day at 60% RH / operating spec), heatingKw / coolingKw (kW), reservoirL (L), temperatures in °C, RH in %, VPD in kPa.',
    '4. Omit any spec or control field that does not apply to this hardware.',
    '5. If a datasheet figure is unavailable, estimate conservatively from published class specs and omit uncertain fields.',
    '',
    'Current JSON template:',
    currentExample,
  ].join('\n');
}
