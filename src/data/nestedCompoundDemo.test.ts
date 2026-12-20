import { expect, it } from 'vitest';
import { cropLibrary } from '@/data/crops';
import { extendedCropLibrary } from '@/data/cropsV5';
import { auditEnvironmentGeometry } from '@/lib/environmentPhysics';
import { simulateSiteRun } from '@/lib/sim/siteRun';
import { buildEnvironmentTree, extractStructurePortals, MAX_ENVIRONMENT_NESTING_DEPTH } from '@/lib/structurePortals';
import { buildMasterHomesteadCompound } from './nestedCompoundDemo';

it('builds a deterministic compact compound with clear service areas and separate root plots', () => {
  const site = buildMasterHomesteadCompound(1);
  const encoded = JSON.stringify(site);
  expect(encoded).toBe(JSON.stringify(buildMasterHomesteadCompound(1)));
  expect(new TextEncoder().encode(encoded).length).toBeLessThan(45000);
  expect(site.environments).toHaveLength(9);
  for (const env of site.environments) {
    expect(auditEnvironmentGeometry(env).filter(issue => issue.severity === 'error'), env.id).toEqual([]);
    const occupied = [
      ...env.layout!.growingSpaces,
      ...(env.instances ?? []).filter(i => i.mount.kind === 'floor'),
      ...Object.keys(env.plan.ground).map(key => {
        const [x, y] = key.split(',').map(Number);
        return { x: x! * env.cellM, y: y! * env.cellM, widthM: env.cellM, depthM: env.cellM };
      }),
    ];
    for (const r of env.layout!.reservations) {
      expect(occupied.filter(o => o.x < r.x + r.widthM && r.x < o.x + o.widthM &&
        o.y < r.y + r.depthM && r.y < o.y + o.depthM), env.id).toEqual([]);
    }
  }
  const [root, shrimp] = site.environments.filter(env => !env.parentEnvironmentId);
  expect(shrimp!.x).toBeGreaterThanOrEqual(root!.x + root!.widthM);
});

it('links all seven nested worlds through matching portal footprints without cycles', () => {
  const { environments } = buildMasterHomesteadCompound(1);
  const roots = buildEnvironmentTree(environments);
  const middle = roots.flatMap(node => node.children);
  const leaves = middle.flatMap(node => node.children);
  const ids = (nodes: typeof roots) => nodes.map(n => n.environment.id).sort();
  expect(ids(roots)).toEqual(['compound:homestead', 'compound:shrimp']);
  expect(ids(middle)).toEqual(['compound:garage', 'compound:shade', 'compound:walipini', 'compound:warehouse']);
  expect(ids(leaves)).toEqual(['compound:clone-tent', 'compound:medical-tent', 'compound:mushrooms']);
  expect(leaves.map(n => n.depth)).toEqual([3, 3, 3]);
  expect(leaves.every(n => !n.children.length && n.depth <= MAX_ENVIRONMENT_NESTING_DEPTH)).toBe(true);
  const links = new Set<string>();
  for (const parent of environments) {
    for (const portal of extractStructurePortals(parent.plan, parent.id, environments, parent)) {
      const child = environments.find(env => env.id === portal.linkedEnvironmentId)!;
      expect(child.parentEnvironmentId).toBe(parent.id);
      expect(child.parentAnchor).toMatchObject({
        sourceKind: portal.instanceId ? 'instance' : 'ground', regionKey: portal.regionKey,
        xM: portal.xM, yM: portal.yM, widthM: child.widthM, heightM: child.heightM,
      });
      expect(child.parentAnchor?.instanceId).toBe(portal.instanceId);
      expect([portal.widthM, portal.heightM]).toEqual([child.widthM, child.heightM]);
      links.add(child.id);
    }
  }
  expect([...links].sort()).toEqual(ids([...middle, ...leaves]));
});

it('runs the planted homestead, garage and medical tent for one coupled week', () => {
  const { environments } = buildMasterHomesteadCompound(1);
  const chain = environments.filter(e => ['compound:homestead', 'compound:garage', 'compound:medical-tent'].includes(e.id));
  const startDate = '2026-01-01';
  const run = simulateSiteRun({
    siteId: 'compound', startDate, dayCount: 7, allocationPolicy: 'proportional', coupleNestedClimates: true,
    worlds: chain.map(environment => ({
      worldId: environment.id, environment, ctx: { crops: [...cropLibrary, ...extendedCropLibrary] },
      config: {
        farmId: 1, basePlan: environment.plan, startDate, dayCount: 7, seed: 11, scenario: 'baseline',
        tempDeltaC: 0, precipMultiplier: 1, interventions: [],
      },
      envSeries: Array.from({ length: 7 }, (_, i) => ({
        date: `2026-01-0${i + 1}`, tMinC: 2, tMaxC: 10, precipMm: 3, etoMm: 2, gddBase10C: 0,
        provenance: { tMinC: 'default', tMaxC: 'default', precipMm: 'default', etoMm: 'default' },
      })),
    })),
  });
  if (run.status !== 'complete') throw new Error(run.error);
  expect(run.days).toHaveLength(7);
  expect(Number.isFinite(run.summary.totalYieldKg)).toBe(true);
  expect(run.worlds.every(w => Number.isFinite(w.summary.totalYieldKg))).toBe(true);
  for (const day of run.days) {
    expect(day.treeClimate!['compound:medical-tent']!.nestingDepth).toBe(3);
    expect(day.treeClimate!['compound:garage']!.receivedChildSensibleW).toBeGreaterThan(0);
    for (const climate of Object.values(day.treeClimate!)) {
      for (const value of Object.values(climate)) if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true);
    }
  }
});
