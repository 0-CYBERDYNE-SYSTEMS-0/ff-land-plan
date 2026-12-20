import { expect, it } from 'vitest';
import { HARDWARE_VARIANTS, hardwareVariantsForSlug } from '@/data/hardwareCatalog';
import { makeEnvironment } from './environment-model';
import {
  applyHardwareConfigToEnvironment, buildAiHardwareResearchPrompt, exportHardwareConfigJson,
  HARDWARE_CONFIG_SCHEMA_VERSION, validateHardwareConfigPayload,
} from './hardwareConfig';

const doc = {
  schemaVersion: HARDWARE_CONFIG_SCHEMA_VERSION,
  slug: 'grow-light', variantId: 'led-bar-array', label: 'West array',
  specs: { watts: 500, ppfUmolS: 1350, efficacyUmolJ: 2.7 },
  controls: { dimmerPct: 55, photoperiodH: 16, autoFlipDate: '2028-02-29' },
  specSource: 'json-import',
};

it('keeps catalog identifiers, names and descriptions brand-neutral', () => {
  const brands = /\b(?:ac[ -]?infinity|hlg|quest|spider[ -]?farmer|gorilla|fluence|gavita|mars[ -]?hydro|freight[ -]?farms|blumat|netafim)\b/i;
  for (const { id, label, summary } of HARDWARE_VARIANTS) {
    expect([id, label, summary].join('\n')).not.toMatch(brands);
  }
});

it('validates a complete document and round-trips the exported settings', () => {
  const result = validateHardwareConfigPayload(doc);
  expect(result).toMatchObject({ ok: true, value: doc });
  if (!result.ok) throw new Error(result.errors.join(', '));
  const json = exportHardwareConfigJson({ slug: doc.slug, config: result.config });
  expect(JSON.parse(json)).toEqual(doc);
  expect(validateHardwareConfigPayload(json, doc.slug)).toEqual(result);
});

it.each<Record<string, unknown>>([
  { schemaVersion: 'v0' }, { specs: { watts: 25001 } }, { specs: { ppfUmolS: -1 } },
  { specs: { cfm: 25001 } }, { controls: { targetRhPct: 101 } }, { controls: { dimmerPct: -1 } },
  { controls: { autoFlipDate: '2027-02-29' } }, { variantId: 'humidifier-wick' },
  { variantId: 'unknown' }, { slug: 'heater-unit' }, { extra: true }, { specs: { power: 10 } },
  { controls: { timer: 12 } }, { ['__proto__']: {} }, { specs: { constructor: {} } },
  { controls: { prototype: {} } },
])('rejects invalid or unsafe fields %j', (patch) => {
  expect(validateHardwareConfigPayload(JSON.stringify({ ...doc, ...patch })).ok).toBe(false);
});

it('applies catalog defaults with explicit overrides immutably and fails closed', () => {
  const env = makeEnvironment(1, { archetype: 'grow-room' }, 'room');
  env.instances = [{ id: 'led', slug: doc.slug, x: 0, y: 0, widthM: 1, depthM: 1, mount: { kind: 'floor' } }];
  const before = structuredClone(env);
  const result = applyHardwareConfigToEnvironment(env, 'led', doc);
  expect(result).toMatchObject({ ok: true, appliedConfig: { watts: 500, leafTempOffsetC: -1.5, dimmerPct: 55 } });
  if (!result.ok) throw new Error(result.errors.join(', '));
  expect(result.environment.instances![0]!.config).toEqual(result.appliedConfig);
  for (const failure of [
    applyHardwareConfigToEnvironment(env, 'missing', doc),
    applyHardwareConfigToEnvironment(env, 'led', '{'),
    applyHardwareConfigToEnvironment(env, 'led', { ...doc, slug: 'clip-fan' }),
  ]) {
    expect(failure.ok).toBe(false);
    expect(failure).not.toHaveProperty('environment');
  }
  expect(env).toStrictEqual(before);
});

it('includes schema, slug, neutral options and a machine-readable template in the prompt', () => {
  const prompt = buildAiHardwareResearchPrompt(doc.slug);
  expect(prompt).toContain('brand-neutral');
  for (const variant of hardwareVariantsForSlug(doc.slug)) {
    expect(prompt).toContain(variant.id);
    expect(prompt).toContain(variant.label);
  }
  expect(JSON.parse(prompt.split('Current JSON template:')[1]!)).toMatchObject({
    schemaVersion: 'ff-hardware-config/v1', slug: doc.slug, specs: {}, controls: {},
  });
});
