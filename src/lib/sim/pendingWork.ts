import type { DatedExperimentEvent } from './siteRun';

export interface PendingSimWorkSnapshot {
  revision: number;
  durableRevision: number;
  containsUnsavedChanges: boolean;
  pendingForks: unknown[];
  pendingEvents: DatedExperimentEvent[];
  pendingDrafts: unknown[];
  targetIdentities: string[];
  modelVersions: string[];
  activeWorkerGeneration: number;
  hasIncompleteAsyncRun: boolean;
}

export class WorkerGenerationToken {
  private generation = 0;
  nextGeneration() { return ++this.generation; }
  isCurrent(gen: number) { return gen > 0 && gen === this.generation; }
  invalidateAll() { this.generation++; }
}

export const simWorkerGeneration = new WorkerGenerationToken();
let provider: (() => PendingSimWorkSnapshot) | undefined;
let pauses = 0;

export function registerPendingSimWorkProvider(fn: () => PendingSimWorkSnapshot) {
  provider = fn;
  return () => { if (provider === fn) provider = undefined; };
}

export function capturePendingSimWorkSnapshot(): PendingSimWorkSnapshot {
  if (provider) return structuredClone(provider());
  return {
    revision: 0, durableRevision: 0, containsUnsavedChanges: false, pendingForks: [], pendingEvents: [],
    pendingDrafts: [], targetIdentities: [], modelVersions: [], activeWorkerGeneration: 0, hasIncompleteAsyncRun: false,
  };
}

export function pauseSimMutations() { pauses++; }
export function resumeSimMutations() { pauses = Math.max(0, pauses - 1); }
export function areSimMutationsPaused() { return pauses > 0; }
