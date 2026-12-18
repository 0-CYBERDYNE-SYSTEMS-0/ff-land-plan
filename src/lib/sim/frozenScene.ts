import { ARCHETYPE_FOR_SURFACE, LEGACY_SURFACE_FOR_ARCHETYPE } from '@/creative/archetypes';
import type { ArchetypeId, Environment, PlanState, PlanSurface } from '@/types';
import type { RunRecord } from './types';

export function resolvePlaybackScene(record: RunRecord | null, live: {
  plan?: PlanState | null; environment?: Environment | null; archetype?: ArchetypeId | null; surface?: PlanSurface;
}) {
  const plan = record ? record.config.basePlan : live.plan;
  const environment = record ? record.config.environment : live.environment;
  const surface = environment ? LEGACY_SURFACE_FOR_ARCHETYPE[environment.archetype]
    : (record ? plan?.surface : live.surface ?? plan?.surface) ?? 'outdoor';
  const archetype = record ? environment?.archetype ?? ARCHETYPE_FOR_SURFACE[surface] : live.archetype ?? environment?.archetype;
  const hasLivePlanDrift = !!record && (
    JSON.stringify(plan?.planting) !== JSON.stringify(live.plan?.planting ?? {})
    || environment?.id !== live.environment?.id || environment?.archetype !== live.environment?.archetype
    || JSON.stringify(environment?.layout) !== JSON.stringify(live.environment?.layout)
    || JSON.stringify(environment?.instances) !== JSON.stringify(live.environment?.instances)
    || plan?.widthM !== live.plan?.widthM || plan?.heightM !== live.plan?.heightM
    || JSON.stringify(plan?.targets) !== JSON.stringify(live.plan?.targets)
    || JSON.stringify(plan?.ground) !== JSON.stringify(live.plan?.ground)
  );
  return { plan, environment, surface, archetype, isFrozenHistorical: !!record, hasLivePlanDrift };
}
