import { describe, expect, it } from 'vitest';
import { templates } from './templates';
import { cropLibrary } from './crops';
import { computeStats, findPairings } from '@/lib/plan';

describe('starter templates quality invariants', () => {
  const byName = new Map(cropLibrary.map((c) => [c.name, c.id]));
  const backyardStarters = ['salad-garden', 'salsa-bed', 'pollinator-strip', 'four-bed-rotation', 'three-sisters-field'];

  for (const id of backyardStarters) {
    it(`${id} has >= 1 plant for every planted crop and zero antagonist conflicts`, () => {
      const tpl = templates.find((t) => t.id === id);
      expect(tpl).toBeDefined();
      const planting: Record<string, number> = {};
      for (const [key, name] of Object.entries(tpl!.planting)) {
        const cropId = byName.get(name);
        expect(cropId, `unknown crop ${name}`).toBeDefined();
        planting[key] = cropId!;
      }
      const plan = {
        farmId: 1,
        widthM: tpl!.widthM ?? 20,
        heightM: tpl!.heightM ?? 12,
        cellM: 0.25,
        allowOutsideBeds: true,
        ground: tpl!.ground,
        planting,
        updatedAt: '2026-01-01',
      };
      const stats = computeStats(plan, cropLibrary);
      const zeroCrops = stats.perCrop.filter((c) => c.plants === 0).map((c) => c.crop.name);
      expect(zeroCrops, `${id} crops rounding to 0 plants`).toEqual([]);

      const conflicts = findPairings(plan, cropLibrary)
        .filter((p) => p.kind === 'antagonist')
        .map((p) => `${p.a.name} vs ${p.b.name}`);
      expect(conflicts, `${id} antagonist conflicts`).toEqual([]);
    });
  }
});
