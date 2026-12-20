import { expect, it } from 'vitest';
import { archetypes, planningProfiles } from '@/creative/archetypes';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { templates } from '@/data/templates';
import { legacyPlanForEnvironment, makeEnvironment } from './environment-model';
import { auditEnvironmentGeometry } from './environmentPhysics';
import { solveEnvironmentTreeDay } from './sim/environment-v3';
import { equipmentTermsFor } from './sim/equipment';
import { environmentForTemplate } from './template-plan';
import { GAUNTLET_WEATHER_PRESETS } from './weather/canonical';
import { partitionEnclosureWeather } from './weather/enclosure';

const exposed = new Set(['shade-house', 'urban-terrace', 'orchard-food-forest', 'aquaculture-pond', 'open-field', 'garden-beds']);

it('registers all 19 growing worlds', () => {
  expect(Object.keys(archetypes)).toHaveLength(19);
  expect(Object.keys(planningProfiles)).toHaveLength(19);
});

it.each(Object.values(archetypes))('materializes, audits and solves $id with its starter template', (arch) => {
  const profile = planningProfiles[arch.planningProfile];
  const template = templates.find((t) => t.id === profile.compatibleTemplates[0])!;
  expect(template.archetypes).toContain(arch.id);
  const base = makeEnvironment(1, {
    archetype: arch.id, widthM: template.widthM, heightM: template.heightM, cellM: 0.25,
  }, arch.id);
  const { environment, skippedCrops } = environmentForTemplate(base, template, [...cropLibrary, ...extendedCropLibrary]);
  expect(skippedCrops).toBe(0);
  expect(auditEnvironmentGeometry(environment).filter((issue) => issue.severity === 'error')).toEqual([]);
  const equipment = equipmentTermsFor(environment.plan, arch, environment);
  for (const preset of ['heavy-rainstorm', 'snowfall-accumulation'] as const) {
    const storm = GAUNTLET_WEATHER_PRESETS[preset];
    const { interior } = partitionEnclosureWeather(storm, legacyPlanForEnvironment(environment).surface!, arch.id);
    expect.soft(interior.precipAllowed, preset).toBe(exposed.has(arch.id));
    expect.soft(interior.groundSnowAllowed, preset).toBe(exposed.has(arch.id));
    const climate = solveEnvironmentTreeDay([{ environment, equipment }], {
      tMinC: storm.tempC - 2, tMaxC: storm.tempC + 2, rhPct: storm.rhPct, precipMm: 20, dliNaturalMol: 10,
    })[environment.id]!;
    expect(climate.model).toBe('environment-v3');
    for (const [key, value] of Object.entries(climate)) {
      if (typeof value === 'number') expect(Number.isFinite(value), key).toBe(true);
    }
  }
});
