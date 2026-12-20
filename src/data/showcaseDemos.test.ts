import { describe, expect, it } from 'vitest';
import { archetypes } from '@/creative/archetypes';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { extractStructurePortals } from '@/lib/structurePortals';
import { seedDemoSites } from '@/data/demoWorlds';
import { isSeedDemoFarm, seedFarms, seedPlans } from '@/data/seed';
import { buildShowcaseDemoSites, SHOWCASE_DEMO_FARMS } from '@/data/showcaseDemos';
import type { ArchetypeId } from '@/types';

describe('showcase demo worlds (Farms 101..112)', () => {
  it('exposes all 19 archetypes across seeded demo worlds with zero geometry errors', () => {
    const sites = seedDemoSites();
    const seenArchetypes = new Set<ArchetypeId>();

    for (const farm of SHOWCASE_DEMO_FARMS) {
      expect(isSeedDemoFarm(farm.id)).toBe(true);
      expect(seedFarms.some((f) => f.id === farm.id)).toBe(true);
      expect(seedPlans[farm.id]).toBeDefined();
      const site = sites[farm.id];
      expect(site, `farm ${farm.id} site`).toBeDefined();
      for (const env of site!.environments) {
        const errors = auditEnvironmentGeometry(env).filter((issue) => issue.severity === 'error');
        expect(errors, `farm ${farm.id} / ${env.id}`).toEqual([]);
      }
    }

    for (const site of Object.values(sites)) {
      for (const env of site.environments) seenArchetypes.add(env.archetype);
    }
    expect(seenArchetypes).toEqual(new Set(Object.keys(archetypes) as ArchetypeId[]));
  });

  it('wires Farm 102 Garage with two clickable 4x4 Medical Grow Tents (Living Soil + RDWC)', () => {
    const site = buildShowcaseDemoSites()[102]!;
    expect(site.environments).toHaveLength(3);
    const garage = site.environments[0]!;
    expect(garage.archetype).toBe('garage');
    const portals = extractStructurePortals(garage.plan, garage.id, site.environments, garage);
    expect(portals).toHaveLength(2);
    expect(portals.every((p) => p.linkedEnvironmentId !== null)).toBe(true);
    expect(portals.every((p) => p.linkedPlantedCount > 0)).toBe(true);

    const livingSoilTent = site.environments[1]!;
    const rdwcTent = site.environments[2]!;
    expect(Object.values(livingSoilTent.plan.vesselConfigs ?? {})[0]?.medium).toBe('living-soil');
    expect(Object.values(rdwcTent.plan.vesselConfigs ?? {})[0]?.medium).toBe('dwc-rdwc');
  });

  it('keeps Farm 101 Master Homestead Compound compact with 9 nested worlds and mid-season dates', () => {
    const site = buildShowcaseDemoSites()[101]!;
    expect(site.environments).toHaveLength(9);
    const medicalTent = site.environments.find((e) => e.id === 'compound:medical-tent')!;
    expect(Object.keys(medicalTent.plan.plantedAt ?? {}).length).toBeGreaterThan(0);
    expect(JSON.stringify(site).length).toBeLessThan(48_000);
  });
});
