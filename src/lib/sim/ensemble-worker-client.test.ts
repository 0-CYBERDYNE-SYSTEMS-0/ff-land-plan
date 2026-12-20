import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SeasonEnsembles } from '@/lib/ensembles';
import { ensembleCacheKey, ensembleResultCache } from './ensemble';
import { runEnsembleInWorker } from './ensemble-worker-client';
import { pauseSimMutations, resumeSimMutations, simWorkerGeneration } from './pendingWork';
import type { RunConfig, RunEnsembleResult } from './types';

const seasons: SeasonEnsembles = { source: 'era5', years: [{ year: 2020, source: 'era5', daily: [
  { date: '2020-05-01', tminC: 10, tmaxC: 20, tmeanC: 15, precipMm: 0, et0Mm: 3 },
] }] };
const band = { p10: 1, p50: 1, p90: 1, samples: 1 };
const result: RunEnsembleResult = { source: 'era5', years: [2020], totalYieldKg: band, harvestReadyDay: band, waterUseMm: band };
function config(seed: number): RunConfig {
  return { seed, farmId: 1, startDate: '2026-05-01', dayCount: 1, interventions: [], scenario: 'baseline',
    tempDeltaC: 0, precipMultiplier: 1, basePlan: { farmId: 1, cellM: 0.25, widthM: 1, heightM: 1,
      planting: { '0,0': 2 }, ground: {}, allowOutsideBeds: true, updatedAt: '2026-05-01' } };
}
const workers: StubWorker[] = [];
class StubWorker {
  constructor() { workers.push(this); }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage!: (event: { data: unknown }) => void;
  complete() { this.onmessage({ data: { type: 'result', result } }); }
}
beforeEach(() => { vi.stubGlobal('Worker', StubWorker); });
afterEach(() => {
  simWorkerGeneration.invalidateAll();
  workers.length = 0;
  vi.unstubAllGlobals();
});

it('caches a completed calculation', async () => {
  const promise = runEnsembleInWorker(config(1), seasons);
  workers[0]!.complete();
  const key = ensembleCacheKey(config(1), seasons);
  expect(await promise).toEqual({ key, result });
  expect(ensembleResultCache.get(key)).toEqual(result);
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
});

it('stops workers on invalidation and ignores queued progress and results', async () => {
  const onProgress = vi.fn();
  const promise = runEnsembleInWorker(config(2), seasons, { onProgress });
  simWorkerGeneration.invalidateAll();
  const worker = workers[0]!;
  worker.onmessage({ data: { type: 'progress', completed: 1, total: 1 } });
  worker.complete();
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(onProgress).not.toHaveBeenCalled();
  expect(ensembleResultCache.get(ensembleCacheKey(config(2), seasons))).toBeUndefined();
  await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
});

it('refuses new work and rejects late results during a mutation pause', async () => {
  const pending = runEnsembleInWorker(config(3), seasons);
  pauseSimMutations();
  try {
    workers[0]!.complete();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(ensembleResultCache.get(ensembleCacheKey(config(3), seasons))).toBeUndefined();
    await expect(runEnsembleInWorker(config(4), seasons)).rejects.toMatchObject({ name: 'AbortError' });
    expect(workers).toHaveLength(1);
  } finally { resumeSimMutations(); }
});

it('allows concurrent keys and invalidates every outstanding worker together', async () => {
  const first = [5, 6].map(seed => runEnsembleInWorker(config(seed), seasons));
  simWorkerGeneration.nextGeneration();
  workers[1]!.complete();
  expect(simWorkerGeneration.activeGeneration).toBeGreaterThan(0);
  workers[0]!.complete();
  const done = await Promise.all(first);
  expect(simWorkerGeneration.activeGeneration).toBe(0);
  expect(done[0]!.key).not.toBe(done[1]!.key);
  const pending = [7, 8].map(seed => runEnsembleInWorker(config(seed), seasons));
  simWorkerGeneration.invalidateAll();
  for (const w of workers.slice(2)) {
    w.complete();
    expect(w.terminate).toHaveBeenCalledOnce();
  }
  for (const promise of pending) await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
});

it('terminates the worker and rejects with AbortError when cancelled', async () => {
  const controller = new AbortController();
  const promise = runEnsembleInWorker(config(10), seasons, { signal: controller.signal });
  controller.abort();
  await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  expect(workers[0]!.terminate).toHaveBeenCalledOnce();
});
