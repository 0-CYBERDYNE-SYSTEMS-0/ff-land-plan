import { expect, it } from 'vitest';
import { archetypes } from '@/creative/archetypes';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { simulateAquaculture } from '@/lib/sim/aquaculture';
import { solveEnvironmentTreeDay } from '@/lib/sim/environment-v3';
import { equipmentTermsFor } from '@/lib/sim/equipment';
import { buildAquaculturePondDemo, buildAquaponicsHouseDemo, buildShrimpRasDemo } from './aquacultureDemo';

it.each([
  [buildShrimpRasDemo, 'shrimp-ras', 'whiteleg-shrimp', 'biofloc'],
  [buildAquaponicsHouseDemo, 'aquaponics-house', 'nile-tilapia', 'aquaponics'],
  [buildAquaculturePondDemo, 'aquaculture-pond', 'ornamental-koi', 'pond'],
] as const)('audits and runs the %s template through both daily solvers', (build, archetype, speciesId, systemType) => {
  const environment = build(7);
  expect(environment).toMatchObject({ farmId: 7, archetype });
  expect(auditEnvironmentGeometry(environment).filter((issue) => issue.severity === 'error')).toEqual([]);
  const equipment = equipmentTermsFor(environment.plan, archetypes[archetype], environment);
  const climate = solveEnvironmentTreeDay([{ environment, equipment }], {
    tMinC: 18, tMaxC: 26, rhPct: 60, precipMm: 0, dliNaturalMol: 15,
  })[environment.id]!;
  expect(climate.ambientSource).toBe('outdoor');
  const ambientTempC = (climate.tMinC + climate.tMaxC) / 2;
  expect(Number.isFinite(ambientTempC)).toBe(true);
  const tank = environment.instances!.find((i) => i.slug === 'shrimp-raceway' || i.slug === 'fish-tank')?.config;
  if (systemType === 'pond') expect(Object.values(environment.plan.ground)).toContain('pond');
  else expect(tank?.reservoirL).toBeGreaterThan(0);
  const run = simulateAquaculture({
    speciesId, systemType, volumeL: tank?.reservoirL ?? 40000, stockedCount: 100,
    targetWaterTempC: tank?.waterTempC, salinityPpt: tank?.salinityPpt, ph: tank?.targetPh,
    feedingRatePctBw: tank?.feedingRatePctBw,
    ...(systemType === 'aquaponics' ? { coupledCropSlugs: ['lettuce', 'basil'], coupledPlantDemandMgNDay: 500 } : {}),
  }, [{ date: '2026-06-01', ambientTempC }, { date: '2026-06-02', ambientTempC }]);
  expect(run.summary.alerts).toEqual([]);
  expect(run.summary.maxNitrogenResidualG).toBeLessThan(1e-9);
  expect(run.summary.harvestBiomassKg).toBeGreaterThan(0);
  if (systemType === 'aquaponics') {
    expect(Object.keys(environment.plan.targets!)).toHaveLength(2);
    expect(run.summary.totalNitrateToPlantsG).toBeGreaterThan(0);
  }
});
