import { expect, it } from 'vitest';
import { archetypes } from '@/creative/archetypes';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { extractStructurePortals } from '@/lib/structurePortals';
import { simulateCropV5 } from '@/lib/sim/crop-model-v5';
import { equipmentTermsFor, resolveInstanceExhaustRouting } from '@/lib/sim/equipment';
import { solveEnvironmentTreeDay } from '@/lib/sim/environment-v3';
import { extendedCropLibrary } from './cropsV5';
import { buildMedicalTentDemo } from './medicalTentDemo';

it('links an audited grow tent to the matching room instance', () => {
  const { hostRoom, medicalTent } = buildMedicalTentDemo(17);
  for (const env of [hostRoom, medicalTent]) {
    expect(env.farmId).toBe(17);
    expect(auditEnvironmentGeometry(env).filter((issue) => issue.severity === 'error')).toEqual([]);
  }
  expect(hostRoom).toMatchObject({ archetype: 'grow-room', widthM: 5, heightM: 4 });
  expect(medicalTent).toMatchObject({
    archetype: 'grow-tent', widthM: 1.25, heightM: 1.25, parentEnvironmentId: hostRoom.id,
    parentAnchor: { instanceId: hostRoom.instances![0]!.id, sourceKind: 'instance' },
  });
  expect(extractStructurePortals(hostRoom.plan, hostRoom.id, [hostRoom, medicalTent], hostRoom))
    .toMatchObject([{ slug: 'grow-tent', linkedEnvironmentId: medicalTent.id, linkedPlantedCount: 1 }]);
  expect(medicalTent.instances!.map((device) => device.config?.variantId)).toEqual([
    'led-bar-array', 'fan-inline-duct-6', 'dehum-compact-floor', 'humidifier-ultrasonic', 'controller-vpd-hub',
  ]);
});

it('changes the host climate through the installed exhaust routing', () => {
  const { hostRoom, medicalTent } = buildMedicalTentDemo(2);
  const solve = () => solveEnvironmentTreeDay([hostRoom, medicalTent].map((environment) => ({
    environment, equipment: equipmentTermsFor(environment.plan, archetypes[environment.archetype], environment),
    transpirationKgDay: environment === medicalTent ? 1 : 0,
  })), { tMinC: 20, tMaxC: 24, precipMm: 0, rhPct: 50 })[hostRoom.id]!;
  expect(resolveInstanceExhaustRouting(medicalTent)).toBe('parent-room');
  const recirculating = solve();
  medicalTent.instances!.find((inst) => inst.slug === 'exhaust-fan')!.config!.exhaustRouting = 'outdoor';
  const ducted = solve();
  expect(ducted.receivedChildSensibleW).toBe(0);
  expect(recirculating.tMaxC).toBeGreaterThan(ducted.tMaxC);
  expect(recirculating.receivedChildMoistureKgDay).toBeGreaterThan(ducted.receivedChildMoistureKgDay);
});

it('runs the planted bed from vegetative growth through harvest with the installed light', () => {
  const { medicalTent } = buildMedicalTentDemo(3);
  const { plan } = medicalTent;
  expect(plan.planting['1,1']).toBe(53);
  const crop = extendedCropLibrary.find((entry) => entry.id === plan.planting['1,1'])!;
  const vessel = plan.vesselConfigs!['living-soil-bed@0,0']!;
  expect(vessel.medium).toBe('living-soil');
  const terms = equipmentTermsFor(plan, archetypes['grow-tent'], medicalTent);
  const days = Array.from({ length: 130 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10),
    tMinC: 21, tMaxC: 26, rhPct: 55, ppfdUmol: terms.ppfdUmol,
    photoperiodH: i < 28 ? terms.photoperiodH : 12, co2Ppm: 420,
  }));
  const run = simulateCropV5(crop, days, vessel);
  expect(run.daily[27]!.stage).toBe('veg');
  expect(run.daily[28]!.stage).toBe('stretch');
  expect(run.summary.finalStage).toBe('harvest');
  expect(run.summary.harvestableDryGm2).toBeGreaterThan(0);
  expect(run.summary.alerts).toEqual([]);
});
