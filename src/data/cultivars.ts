import type { Crop } from '@/types';
import { lettuceRosalbaRUEReference } from './cropModelV2LettuceReferences';
import { cropThermalParams } from './cropThermalParams';

export interface CultivarReference {
  readonly cropId: number;
  readonly cultivarId: string;
  readonly name: string;
  readonly sourceCitation: string;
  readonly evidenceClass: 'reference-only';
  readonly scope: string;
}

const waterSa = 'Vahrmeijer et al. (2018), Water SA 44(4), 528–538, vegetable parameter references, Tables 5–6.';
const thermal = cropThermalParams.find(p => p.cropId === 2)!;

export const cultivarRegistry: readonly CultivarReference[] = [
  { cropId: 2, cultivarId: 'green-wave', name: 'Green Wave', evidenceClass: 'reference-only',
    sourceCitation: thermal.sourceCitation, scope: 'Yezin field transplant to harvest thermal reference only.' },
  { cropId: 2, cultivarId: 'rosalba', name: 'Rosalba', evidenceClass: 'reference-only',
    sourceCitation: lettuceRosalbaRUEReference.sourceCitation,
    scope: 'Greenhouse butterhead above-ground RUE, 2.71 g DM/MJ intercepted PAR only.' },
  { cropId: 19, cultivarId: 'ohayou', name: 'OHAYOU', evidenceClass: 'reference-only',
    sourceCitation: 'Ohishi et al. (2023), Developing a Growth Model to Predict Dry Matter Production in Broccoli.',
    scope: 'Total solar K = 1.09 and RUE = 1.16 g DM/MJ intercepted total solar. Do not substitute for PAR.' },
  { cropId: 19, cultivarId: 'parthenon', name: 'Parthenon', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Winter broccoli only. Tables 5 and 6 disagree on extinction coefficient.' },
  { cropId: 19, cultivarId: 'star-2204', name: 'Star 2204', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Summer broccoli only.' },
  { cropId: 20, cultivarId: 'tenacity', name: 'Tenacity', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Summer cabbage only.' },
  { cropId: 20, cultivarId: 'grandslam', name: 'Grandslam', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Winter cabbage only.' },
  { cropId: 10, cultivarId: 'red-ace', name: 'Red Ace', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Season-specific beetroot references.' },
  { cropId: 9, cultivarId: 'star-3006', name: 'Star 3006', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Summer carrot only.' },
  { cropId: 9, cultivarId: 'dordogne', name: 'Dordogne', evidenceClass: 'reference-only',
    sourceCitation: waterSa, scope: 'Winter carrot only.' },
];

export function cultivarsForCrop(cropId: number) {
  return cultivarRegistry.filter(entry => entry.cropId === cropId);
}

export function resolveCropProfile(crop: Crop, cultivarId?: string): {
  crop: Crop;
  cultivar: CultivarReference | null;
  selectionStatus: 'species-default' | 'sourced-cultivar-reference' | 'unknown-cultivar';
  evidenceClass: 'reference-only' | 'unvalidated-default';
  limitations: string[];
} {
  const cultivar = cultivarsForCrop(crop.id).find(entry => entry.cultivarId === cultivarId) ?? null;
  if (cultivar) {
    return { crop, cultivar, selectionStatus: 'sourced-cultivar-reference', evidenceClass: cultivar.evidenceClass,
      limitations: [cultivar.scope, 'Reference metadata only. No simulation parameters are replaced.'] };
  }
  const unknown = cultivarId !== undefined;
  return { crop, cultivar, selectionStatus: unknown ? 'unknown-cultivar' : 'species-default',
    evidenceClass: 'unvalidated-default',
    limitations: [unknown ? 'Unknown cultivar for this crop. Only species defaults are available.' : 'No cultivar selected.'] };
}
