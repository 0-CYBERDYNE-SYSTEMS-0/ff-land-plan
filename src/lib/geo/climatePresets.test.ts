import { expect, it } from 'vitest';
import { CLIMATE_PRESETS, matchClimatePrompt } from './climatePresets';

it('has eight distinct US map windows within the editor size limit', () => {
  expect(new Set(CLIMATE_PRESETS.map(p => p.id)).size).toBe(8);
  for (const p of CLIMATE_PRESETS) {
    expect(p.lng).toBeLessThan(-64);
    expect(Math.max(p.suggestedWidthM, p.suggestedHeightM)).toBeLessThanOrEqual(400);
  }
});

it('ranks climate keywords deterministically without substring hits', () => {
  expect(matchClimatePrompt('Snowy mountain slope')[0].id).toBe('boulder');
  expect(matchClimatePrompt('mild wet valley')[0].id).toBe('willamette');
  expect(matchClimatePrompt('HOT dry desert')[0].id).toBe('mesa');
  expect(matchClimatePrompt('valleyland')).toEqual([]);
});
