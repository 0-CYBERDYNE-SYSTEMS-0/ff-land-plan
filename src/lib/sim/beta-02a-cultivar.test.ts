import { expect, it } from 'vitest';
import { cropLibrary } from '@/data/crops';
import { cultivarRegistry, cultivarsForCrop, resolveCropProfile } from '@/data/cultivars';

it('A-04 separates species defaults, sourced references and unknown selections', () => {
  const before = structuredClone(cropLibrary);
  const lettuce = cropLibrary.find(c => c.id === 2)!;
  expect(resolveCropProfile(lettuce)).toMatchObject({
    selectionStatus: 'species-default', evidenceClass: 'unvalidated-default', cultivar: null,
  });
  expect(cultivarsForCrop(2).map(c => c.cultivarId)).toEqual(['green-wave', 'rosalba']);
  expect(cultivarsForCrop(19).map(c => c.cultivarId).sort()).toEqual(['ohayou', 'parthenon', 'star-2204']);
  for (const id of ['missing', 'ohayou', '']) {
    expect(resolveCropProfile(lettuce, id)).toMatchObject({
      crop: lettuce, selectionStatus: 'unknown-cultivar', evidenceClass: 'unvalidated-default', cultivar: null,
    });
  }
  expect(new Set(cultivarRegistry.map(c => c.cultivarId)).size).toBe(cultivarRegistry.length);
  for (const reference of cultivarRegistry) {
    const crop = cropLibrary.find(c => c.id === reference.cropId);
    expect(crop).toBeDefined();
    expect(reference.cultivarId.trim()).not.toBe('');
    expect(reference.sourceCitation.trim()).not.toBe('');
    expect(reference.evidenceClass).toBe('reference-only');
    const profile = resolveCropProfile(crop!, reference.cultivarId);
    expect(profile).toMatchObject({ crop, cultivar: reference, selectionStatus: 'sourced-cultivar-reference',
      evidenceClass: 'reference-only' });
    expect(profile.limitations).toContain(reference.scope);
  }
  expect(cropLibrary).toStrictEqual(before);
});
