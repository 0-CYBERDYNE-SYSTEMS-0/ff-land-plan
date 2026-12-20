import { cropLibrary } from '@/data/crops';
import { templates } from '@/data/templates';
import { makeEnvironment } from '@/lib/environment-model';
import { environmentForTemplate } from '@/lib/template-plan';
import type { Environment } from '@/types';

function fromTemplate(farmId: number, templateId: string): Environment {
  const template = templates.find((item) => item.id === templateId)!;
  const environment = makeEnvironment(farmId, {
    archetype: template.archetypes![0]!, label: template.name,
    widthM: template.widthM, heightM: template.heightM, cellM: 0.25,
  }, `demo:aquaculture:${farmId}:${templateId}`);
  return environmentForTemplate(environment, template, cropLibrary).environment;
}

export function buildShrimpRasDemo(farmId: number): Environment {
  return fromTemplate(farmId, 'shrimp-ras-raceways');
}

export function buildAquaponicsHouseDemo(farmId: number): Environment {
  return fromTemplate(farmId, 'aquaponics-raft-house');
}

export function buildAquaculturePondDemo(farmId: number): Environment {
  return fromTemplate(farmId, 'aquaculture-pond-layout');
}
