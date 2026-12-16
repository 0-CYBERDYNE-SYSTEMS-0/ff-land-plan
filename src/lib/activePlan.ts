import { apiFetch } from '@/lib/api';
import { ENV_RECORDS_ENABLED } from '@/lib/featureFlags';
import type { Environment, PlanState } from '@/types';

/** Resolve the currently selected (or first) growing world for a farm when
 * environment records are enabled. Returns null when disabled or empty. */
export async function getActiveEnvironment(farmId: number): Promise<Environment | null> {
  if (!ENV_RECORDS_ENABLED) return null;
  const site = await apiFetch.getSitePlan(farmId);
  if (!site || site.environments.length === 0) return null;
  const selectedId = await apiFetch.getSelectedEnvironmentId?.(farmId);
  return (selectedId
    ? site.environments.find((env) => env.id === selectedId)
    : undefined) ?? site.environments[0] ?? null;
}

/** Resolve the active plan for a farm across single-world and multi-world
 * sites, so non-editor views (Dashboard, Calendar, Weather, Simulations) never
 * drop to "Empty plot" when a farm has multiple growing worlds. */
export async function getActiveFarmPlan(farmId: number): Promise<PlanState | null> {
  if (ENV_RECORDS_ENABLED) {
    const env = await getActiveEnvironment(farmId);
    if (env) {
      return apiFetch.getPlan(farmId, env.id);
    }
  }
  return apiFetch.getPlan(farmId);
}
