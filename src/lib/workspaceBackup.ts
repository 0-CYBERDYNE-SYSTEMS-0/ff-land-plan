/**
 * Recoverable, journaled workspace backup and restore (BETA-03 /
 * quality/beta/SPEC-03-BACKUP-RESTORE.md).
 *
 * File format v2 (`farmfriend-workspace`) bundles:
 *  - Complete canonical AppState (all 9 worlds, sites, plans, custom crops,
 *    counters, deletion markers, legacy records, weather bias calibrations).
 *  - Every authoritative `ff-pro-data` IndexedDB store (`runs`, `seasons`,
 *    `ensembles`, `observations`, `calibrations`) with explicit object-store
 *    keys and a manifest enumerating store schema versions and counts.
 *  - Pending unsaved plan edits (BETA-01 `planSaveQueue`) and pending sim work
 *    (BETA-02C `pendingWork`), never labeling partial async runs as complete.
 *  - `containsUnsavedChanges` and explicit `mediaExcludedNote` for
 *    `ff-pro-media` blobs (underlays, voice notes, photos).
 *
 * Also imports legacy v1 (`farmfriend-workspace-backup`) and raw `ff-pro:v1`
 * recovery snapshots. Rejects unknown/future versions, unknown required stores,
 * duplicates, missing references, NaN-equivalent values, over-limit files, and
 * unresolved legacy-vs-IDB run conflicts before any mutation.
 */

import {
  BACKUP_FORMAT_VERSION,
  getBuildIdentity,
  IDB_SCHEMA_VERSION,
  STORE_SCHEMA_VERSION,
  type ProductProfile,
} from '@/lib/betaProfile';
import {
  AUTHORITATIVE_DB_STORES,
  DB_SCHEMA_VERSION,
  deleteRestoreJournal,
  getRestoreJournal,
  putRestoreJournal,
  readAllAuthoritativeStores,
  replaceAuthoritativeStoresAtomic,
  type AuthoritativeStoreEntry,
  type AuthoritativeStoresSnapshot,
  type DbStore,
} from '@/lib/db';
import type { PendingPlanSaveSnapshot } from '@/lib/planSaveLedger';
import { cancelPendingPlanSaves, getPendingPlanWorkSnapshot } from '@/lib/planSaveQueue';
import {
  capturePendingSimWorkSnapshot,
  pauseSimMutations,
  resumeSimMutations,
  simWorkerGeneration,
  type PendingSimWorkSnapshot,
} from '@/lib/sim/pendingWork';
import { clearApiCaches } from '@/lib/storageCaches';
import {
  applyRestoredAppState,
  cancelPendingStorePersist,
  getCanonicalAppStateSnapshot,
  getStoreConflict,
  hasUnsavedStoreChanges,
  normalizeImportedAppState,
  pauseStoreMutations,
  RESTORE_MARKER_KEY,
  resumeStoreMutations,
  serializeAppStateForStorage,
  STORE_RUN_MIGRATION_KEY,
  STORE_STORAGE_KEY,
  storeRecovery,
  type AppState,
} from '@/lib/store';
import { drainDemoHistoryHydration, markDemoHistoryRestored } from '@/lib/demoHistoryHydration';

export const BACKUP_FORMAT_ID = 'farmfriend-workspace' as const;
export const LEGACY_BACKUP_FORMAT_ID = 'farmfriend-workspace-backup' as const;
export const RAW_RECOVERY_FORMAT_ID = 'farmfriend-raw-recovery' as const;
export const CURRENT_BACKUP_VERSION = BACKUP_FORMAT_VERSION;
export const MINIMUM_SUPPORTED_BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
export const MAX_RECORDS_PER_STORE = 50_000;
export const RESTORE_LOCK_KEY = 'ff-pro:restore-lock:v1';
export const RESTORE_LOCK_TTL_MS = 60_000;
export const MEDIA_EXCLUDED_NOTE =
  'Local ff-pro-media blobs (underlays, voice notes, and photos) are excluded from JSON backups.';

const TAB_ID = `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const KNOWN_STORE_SET = new Set<string>(AUTHORITATIVE_DB_STORES);

export class WorkspaceConflictError extends Error {
  readonly conflictingRunIds: string[];
  constructor(message: string, conflictingRunIds: string[] = []) {
    super(message);
    this.name = 'WorkspaceConflictError';
    this.conflictingRunIds = conflictingRunIds;
  }
}

export interface AuthoritativeStoreManifestEntry {
  store: DbStore;
  keyspace: 'ff-pro-data';
  schemaVersion: number;
  count: number;
}

export interface PendingWorkBundle {
  plans: PendingPlanSaveSnapshot[];
  sim: PendingSimWorkSnapshot;
}

export interface WorkspaceBackupV2 {
  format: typeof BACKUP_FORMAT_ID;
  version: number;
  exportedAt: string;
  appVersion: string;
  sourceSha: string;
  profile: ProductProfile;
  storeSchemaVersion: number;
  idbSchemaVersion: number;
  idbRunsAuthoritative: boolean;
  containsUnsavedChanges: boolean;
  mediaExcludedNote: string;
  authoritativeStoresManifest: AuthoritativeStoreManifestEntry[];
  appState: AppState;
  stores: AuthoritativeStoresSnapshot;
  pendingWork: PendingWorkBundle;
}

export interface ObservationOriginCounts {
  measured: number;
  synthetic: number;
  'reference-model': number;
  unknown: number;
}

export interface BackupSummary {
  format: string;
  version: number;
  exportedAt: string | null;
  sourceSha: string | null;
  profile: string | null;
  storeSchemaVersion: number | null;
  idbSchemaVersion: number | null;
  containsUnsavedChanges: boolean;
  farms: number;
  worlds: number;
  plantedTargets: number;
  runs: number;
  seasons: number;
  ensembles: number;
  observations: number;
  calibrations: number;
  observationOrigins: ObservationOriginCounts;
  evidenceReferences: number;
  pendingPlansCount: number;
  pendingSimHasIncomplete: boolean;
  warnings: string[];
  mediaExcludedNote: string;
}

interface NormalizedBackupPayload {
  appState: AppState;
  idbRunsAuthoritative: boolean;
  stores: AuthoritativeStoresSnapshot;
  pendingWork: PendingWorkBundle;
  summary: BackupSummary;
}

export type BackupPreviewResult =
  | { ok: true; summary: BackupSummary; _normalized: NormalizedBackupPayload }
  | { ok: false; errors: string[] };

export type RestoreJournalPhase = 'staging' | 'idb-committed' | 'local-committed';

interface StagedSide {
  serializedLocal: string | null;
  runMigrationMarker: string | null;
  stores: AuthoritativeStoresSnapshot;
}

export interface RestoreJournalRecord {
  id: string;
  state: RestoreJournalPhase;
  startedAt: string;
  incomingDigest: string;
  incoming: StagedSide & { serializedLocal: string };
  previous: StagedSide;
  summary: BackupSummary;
}

export interface RestoreFaultHooks {
  beforeStage?: () => void;
  insideIdbTx?: (transaction: IDBTransaction) => void;
  afterIdbCommit?: () => void;
  afterLocalCommit?: () => void;
}

export interface RestoreOptions {
  hooks?: RestoreFaultHooks;
  skipLockCheck?: boolean;
  /** Optional simulated caller tab identifier for multi-tab conflict tests. */
  tabId?: string;
}

export interface RestoreResult {
  summary: BackupSummary;
  restoredPendingWork: PendingWorkBundle;
  /** Backwards-compatible counts for legacy callers. */
  farms: number;
  runs: number;
  observations: number;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function emptyStores(): AuthoritativeStoresSnapshot {
  return {
    runs: [],
    seasons: [],
    ensembles: [],
    observations: [],
    calibrations: [],
  };
}

function isValidSerializedKey(key: unknown): key is string | number {
  if (typeof key === 'string') return key.length > 0;
  if (typeof key === 'number') return Number.isFinite(key);
  return false;
}

function keyTag(key: IDBValidKey): string {
  if (typeof key === 'string') return `s:${key}`;
  if (typeof key === 'number') return `n:${key}`;
  return `o:${JSON.stringify(key)}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** Deterministic synchronous dual-32-bit FNV-1a digest (no WebCrypto dependency). */
function quickDigest(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}:${text.length}`;
}

function computeSideDigest(
  serializedLocal: string,
  runMigrationMarker: string | null,
  stores: AuthoritativeStoresSnapshot,
): string {
  const parts: string[] = [serializedLocal, `mig=${runMigrationMarker ?? '0'}`];
  for (const name of AUTHORITATIVE_DB_STORES) {
    const sorted = [...stores[name]]
      .map((entry) => `${keyTag(entry.key)}=${canonicalJson(entry.value)}`)
      .sort();
    parts.push(`${name}[${sorted.length}]:${sorted.join('|')}`);
  }
  return quickDigest(parts.join('\n'));
}

function readLocalSafe(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalWithCacheRetry(key: string, value: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, value);
  } catch (firstErr) {
    if (clearApiCaches() > 0) {
      localStorage.setItem(key, value);
    } else {
      throw firstErr;
    }
  }
}

function writeRestoreMarker(phase: RestoreJournalPhase | null, journalId?: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (phase === null) {
      localStorage.removeItem(RESTORE_MARKER_KEY);
    } else {
      localStorage.setItem(RESTORE_MARKER_KEY, JSON.stringify({ id: journalId ?? '', state: phase }));
    }
  } catch {
    // Best-effort marker when storage is constrained; IDB journal remains authoritative.
  }
}

export function hasPendingRestoreJournalSync(): boolean {
  return readLocalSafe(RESTORE_MARKER_KEY) !== null;
}

export async function inspectPendingRestoreJournal(): Promise<RestoreJournalRecord | null> {
  if (typeof indexedDB !== 'undefined') {
    const record = await getRestoreJournal<RestoreJournalRecord>();
    if (record) return record;
  }
  return null;
}

function assertNoActiveForeignLock(tabId: string): void {
  const raw = readLocalSafe(RESTORE_LOCK_KEY);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw) as { tabId?: string; expiresAt?: number };
    if (
      typeof parsed.tabId === 'string' &&
      parsed.tabId !== tabId &&
      typeof parsed.expiresAt === 'number' &&
      parsed.expiresAt > Date.now()
    ) {
      throw new Error(
        'Restore blocked: another browser tab is currently restoring this workspace. Back up your work and close other FarmFriend tabs before retrying.',
      );
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Restore blocked:')) throw err;
  }
}

function acquireRestoreLock(tabId: string): boolean {
  if (typeof localStorage === 'undefined') return true;
  assertNoActiveForeignLock(tabId);
  try {
    localStorage.setItem(
      RESTORE_LOCK_KEY,
      JSON.stringify({ tabId, expiresAt: Date.now() + RESTORE_LOCK_TTL_MS }),
    );
    return true;
  } catch {
    // If localStorage is completely full we still allow restore staging/recovery attempts
    // because IDB + cache-eviction retry will govern actual quota enforcement.
    return false;
  }
}

function releaseRestoreLock(tabId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(RESTORE_LOCK_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { tabId?: string };
    if (parsed.tabId === tabId) localStorage.removeItem(RESTORE_LOCK_KEY);
  } catch {
    // Ignore cleanup errors.
  }
}

function checkLegacyVsIdbRunConflict(
  legacyRuns: unknown[],
  idbRunEntries: AuthoritativeStoreEntry[],
  idbRunsAuthoritative: boolean,
): { conflictingIds: string[]; warning: string | null } {
  if (legacyRuns.length === 0 || idbRunEntries.length === 0) {
    return { conflictingIds: [], warning: null };
  }
  const idbById = new Map<string, string>();
  for (const entry of idbRunEntries) {
    const id = isPlainRecord(entry.value) && typeof entry.value.id === 'string'
      ? entry.value.id
      : String(entry.key);
    idbById.set(id, canonicalJson(entry.value));
  }
  const legacyById = new Map<string, string>();
  const conflicts = new Set<string>();
  for (const run of legacyRuns) {
    if (!isPlainRecord(run) || typeof run.id !== 'string' || !run.id.trim()) {
      conflicts.add('<invalid-legacy-run>');
      continue;
    }
    const serialized = canonicalJson(run);
    const prev = legacyById.get(run.id);
    if (prev !== undefined && prev !== serialized) conflicts.add(run.id);
    legacyById.set(run.id, serialized);
    const idbMatch = idbById.get(run.id);
    if (idbMatch !== undefined && idbMatch !== serialized) conflicts.add(run.id);
    if (idbMatch === undefined && idbRunsAuthoritative) conflicts.add(run.id);
  }
  if (conflicts.size > 0) {
    return { conflictingIds: [...conflicts].sort(), warning: null };
  }
  return {
    conflictingIds: [],
    warning:
      'Legacy localStorage simRuns contained identical copies of IndexedDB runs; both are preserved without dropping records.',
  };
}

function containsNanSentinel(value: unknown): boolean {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === 'NaN' || trimmed === 'Infinity' || trimmed === '-Infinity';
  }
  return false;
}

function scanForNanSentinels(value: unknown, path: string, errors: string[], depth = 0): void {
  if (errors.length >= 12 || depth > 24) return;
  if (containsNanSentinel(value)) {
    errors.push(`Non-finite numeric value at ${path}.`);
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && errors.length < 12; i += 1) {
      scanForNanSentinels(value[i], `${path}[${i}]`, errors, depth + 1);
    }
    return;
  }
  if (isPlainRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (errors.length >= 12) break;
      scanForNanSentinels(v, `${path}.${k}`, errors, depth + 1);
    }
  }
}

function validateReferencesAndBounds(
  appState: AppState,
  stores: AuthoritativeStoresSnapshot,
  errors: string[],
): void {
  const farmIds = new Set<number>();
  for (let i = 0; i < appState.farms.length; i += 1) {
    const farm = appState.farms[i];
    if (!isPlainRecord(farm) || !Number.isInteger(farm.id) || farm.id < 0) {
      errors.push(`Farm at index ${i} is missing a valid integer id.`);
      continue;
    }
    if (farmIds.has(farm.id)) errors.push(`Duplicate farm id: ${farm.id}.`);
    farmIds.add(farm.id);
    if (typeof farm.name !== 'string' || !farm.name.trim()) {
      errors.push(`Farm ${farm.id} is missing a name.`);
    }
    if (typeof farm.lat !== 'number' || !Number.isFinite(farm.lat) || farm.lat < -90 || farm.lat > 90) {
      errors.push(`Farm ${farm.id} has an invalid latitude.`);
    }
    if (typeof farm.lng !== 'number' || !Number.isFinite(farm.lng) || farm.lng < -180 || farm.lng > 180) {
      errors.push(`Farm ${farm.id} has an invalid longitude.`);
    }
  }

  const cropIds = new Set<number>();
  for (let i = 0; i < appState.customCrops.length; i += 1) {
    const crop = appState.customCrops[i];
    if (!isPlainRecord(crop) || !Number.isInteger(crop.id)) {
      errors.push(`Custom crop at index ${i} is missing a valid integer id.`);
      continue;
    }
    if (cropIds.has(crop.id)) errors.push(`Duplicate custom crop id: ${crop.id}.`);
    cropIds.add(crop.id);
  }

  if (isPlainRecord(appState.counters)) {
    for (const [key, val] of Object.entries(appState.counters)) {
      if (typeof val !== 'number' || !Number.isInteger(val) || val < 0) {
        errors.push(`Counter "${key}" must be a non-negative integer.`);
      }
    }
  }

  for (const [key, plan] of Object.entries(appState.plans)) {
    const farmId = Number(key);
    if (!Number.isInteger(farmId) || !farmIds.has(farmId)) {
      errors.push(`Plan references missing farm id ${key}.`);
      continue;
    }
    if (
      !isPlainRecord(plan) ||
      typeof plan.widthM !== 'number' || !Number.isFinite(plan.widthM) || plan.widthM <= 0 ||
      typeof plan.heightM !== 'number' || !Number.isFinite(plan.heightM) || plan.heightM <= 0 ||
      typeof plan.cellM !== 'number' || !Number.isFinite(plan.cellM) || plan.cellM <= 0
    ) {
      errors.push(`Plan for farm ${farmId} has invalid dimensions.`);
    }
  }

  const envIdsByFarm = new Map<number, Set<string>>();
  for (const [key, site] of Object.entries(appState.sites)) {
    const farmId = Number(key);
    if (!Number.isInteger(farmId) || !farmIds.has(farmId)) {
      errors.push(`Site references missing farm id ${key}.`);
      continue;
    }
    if (!isPlainRecord(site) || !Array.isArray(site.environments)) {
      errors.push(`Site for farm ${farmId} is invalid.`);
      continue;
    }
    const envIds = new Set<string>();
    for (const env of site.environments) {
      if (!isPlainRecord(env) || typeof env.id !== 'string' || !env.id.trim()) {
        errors.push(`Site ${farmId} contains an environment without a valid id.`);
        continue;
      }
      if (envIds.has(env.id)) errors.push(`Site ${farmId} contains duplicate environment id "${env.id}".`);
      envIds.add(env.id);
      if (
        typeof env.widthM !== 'number' || !Number.isFinite(env.widthM) || env.widthM <= 0 ||
        typeof env.heightM !== 'number' || !Number.isFinite(env.heightM) || env.heightM <= 0
      ) {
        errors.push(`Environment "${env.id}" has invalid dimensions.`);
      }
    }
    envIdsByFarm.set(farmId, envIds);
  }

  for (const [key, envId] of Object.entries(appState.selectedEnvironmentIds)) {
    const farmId = Number(key);
    const envs = envIdsByFarm.get(farmId);
    if (typeof envId === 'string' && envId.length > 0 && envs && envs.size > 0 && !envs.has(envId)) {
      errors.push(`Selected environment "${envId}" for farm ${farmId} does not exist.`);
    }
  }

  const legacyRunIds = new Set<string>();
  for (let i = 0; i < appState.simRuns.length; i += 1) {
    const run = appState.simRuns[i];
    if (!isPlainRecord(run) || typeof run.id !== 'string' || !run.id.trim()) {
      errors.push(`Legacy sim run at index ${i} is missing an id.`);
      continue;
    }
    if (legacyRunIds.has(run.id)) errors.push(`Duplicate legacy sim run id "${run.id}".`);
    legacyRunIds.add(run.id);
    if (typeof run.farmId === 'number' && !farmIds.has(run.farmId)) {
      errors.push(`Legacy sim run "${run.id}" references missing farm id ${run.farmId}.`);
    }
  }

  for (const storeName of AUTHORITATIVE_DB_STORES) {
    const entries = stores[storeName];
    if (entries.length > MAX_RECORDS_PER_STORE) {
      errors.push(`Store "${storeName}" exceeds maximum supported record count (${MAX_RECORDS_PER_STORE}).`);
      continue;
    }
    const seenKeys = new Set<string>();
    const seenIds = new Set<string>();
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i]!;
      const tag = keyTag(entry.key);
      if (seenKeys.has(tag)) errors.push(`Duplicate key in store "${storeName}": ${String(entry.key)}.`);
      seenKeys.add(tag);
      if (isPlainRecord(entry.value)) {
        if (typeof entry.value.id === 'string' && entry.value.id.trim()) {
          if (seenIds.has(entry.value.id)) {
            errors.push(`Duplicate record id in store "${storeName}": ${entry.value.id}.`);
          }
          seenIds.add(entry.value.id);
        }
        if (
          typeof entry.value.farmId === 'number' &&
          Number.isInteger(entry.value.farmId) &&
          !farmIds.has(entry.value.farmId)
        ) {
          errors.push(`Record "${String(entry.key)}" in store "${storeName}" references missing farm id ${entry.value.farmId}.`);
        }
      }
    }
  }
}

function summarizeWorkspace(
  meta: {
    format: string;
    version: number;
    exportedAt: string | null;
    sourceSha: string | null;
    profile: string | null;
    storeSchemaVersion: number | null;
    idbSchemaVersion: number | null;
    containsUnsavedChanges: boolean;
  },
  appState: AppState,
  stores: AuthoritativeStoresSnapshot,
  pendingWork: PendingWorkBundle,
  warnings: string[],
): BackupSummary {
  let worlds = 0;
  let plantedTargets = 0;
  for (const site of Object.values(appState.sites)) {
    worlds += site.environments.length;
    for (const env of site.environments) {
      if (env.plan && Object.keys(env.plan.planting ?? {}).length > 0) plantedTargets += 1;
      if (env.plan?.targets) {
        for (const target of Object.values(env.plan.targets)) {
          if (Object.keys(target.planting ?? {}).length > 0) plantedTargets += 1;
        }
      }
    }
  }
  if (worlds === 0) {
    worlds = Object.keys(appState.plans).length;
    for (const plan of Object.values(appState.plans)) {
      if (Object.keys(plan.planting ?? {}).length > 0) plantedTargets += 1;
    }
  }

  const observationOrigins: ObservationOriginCounts = {
    measured: 0,
    synthetic: 0,
    'reference-model': 0,
    unknown: 0,
  };
  let evidenceReferences = 0;
  for (const entry of stores.observations) {
    if (!isPlainRecord(entry.value)) {
      observationOrigins.unknown += 1;
      continue;
    }
    const origin = entry.value.evidenceOrigin;
    if (origin === 'measured' || origin === 'synthetic' || origin === 'reference-model' || origin === 'unknown') {
      observationOrigins[origin] += 1;
    } else {
      observationOrigins.unknown += 1;
    }
    if (typeof entry.value.datasetId === 'string' && entry.value.datasetId.trim()) {
      evidenceReferences += 1;
    }
  }

  const runs = stores.runs.length > 0 ? stores.runs.length : appState.simRuns.length;

  return {
    ...meta,
    farms: appState.farms.length,
    worlds,
    plantedTargets,
    runs,
    seasons: stores.seasons.length,
    ensembles: stores.ensembles.length,
    observations: stores.observations.length,
    calibrations: stores.calibrations.length,
    observationOrigins,
    evidenceReferences,
    pendingPlansCount: pendingWork.plans.length,
    pendingSimHasIncomplete: Boolean(pendingWork.sim.hasIncompleteAsyncRun),
    warnings,
    mediaExcludedNote: MEDIA_EXCLUDED_NOTE,
  };
}

function legacyRecordKeyFor(store: DbStore, record: unknown, index: number): string {
  if (isPlainRecord(record)) {
    if (store === 'calibrations' && typeof record.environmentId === 'string' && record.environmentId.trim()) {
      return record.environmentId;
    }
    if (typeof record.id === 'string' && record.id.trim()) {
      return record.id;
    }
  }
  return `${store}:${index}`;
}

function defaultPendingSimWork(): PendingSimWorkSnapshot {
  return {
    revision: 0,
    durableRevision: 0,
    containsUnsavedChanges: false,
    pendingForks: [],
    pendingEvents: [],
    pendingDrafts: [],
    targetIdentities: [],
    modelVersions: [],
    activeWorkerGeneration: 0,
    hasIncompleteAsyncRun: false,
  };
}

function applyPendingPlansToAppState(appState: AppState, pendingPlans: PendingPlanSaveSnapshot[]): AppState {
  if (pendingPlans.length === 0) return appState;
  const next = structuredClone(appState);
  for (const entry of pendingPlans) {
    const farmId = entry.target.farmId;
    if (!next.farms.some((f) => f.id === farmId)) continue;
    const planCopy = structuredClone(entry.plan);
    if (entry.target.environmentId === null) {
      next.plans[farmId] = planCopy;
    } else {
      const site = next.sites[farmId];
      if (site) {
        const idx = site.environments.findIndex((env) => env.id === entry.target.environmentId);
        if (idx >= 0) {
          site.environments[idx] = { ...site.environments[idx]!, plan: planCopy };
          if (idx === 0) next.plans[farmId] = structuredClone(planCopy);
        }
      }
    }
  }
  return next;
}

/**
 * Parse, validate, and normalize a workspace backup JSON file without mutating
 * browser storage or in-memory workspace state.
 */
export function previewWorkspaceBackup(jsonText: string): BackupPreviewResult {
  const byteLength = new TextEncoder().encode(jsonText).byteLength;
  if (byteLength > MAX_BACKUP_BYTES) {
    return {
      ok: false,
      errors: [
        `Backup file is too large (${(byteLength / (1024 * 1024)).toFixed(1)} MB). Maximum supported size is ${MAX_BACKUP_BYTES / (1024 * 1024)} MB.`,
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, errors: ['Backup file is not valid JSON.'] };
  }
  if (!isPlainRecord(parsed)) {
    return { ok: false, errors: ['Backup file must contain a JSON object.'] };
  }

  if (parsed.format === RAW_RECOVERY_FORMAT_ID) {
    return {
      ok: false,
      errors: [
        'This file is a raw recovery bundle, not a validated workspace backup. Inspect and extract records manually before importing.',
      ],
    };
  }

  const errors: string[] = [];
  const warnings: string[] = [];
  let rawAppState: unknown;
  let idbRunsAuthoritative = false;
  const stores = emptyStores();
  let pendingWork: PendingWorkBundle = { plans: [], sim: defaultPendingSimWork() };
  let meta = {
    format: '',
    version: 0,
    exportedAt: null as string | null,
    sourceSha: null as string | null,
    profile: null as string | null,
    storeSchemaVersion: null as number | null,
    idbSchemaVersion: null as number | null,
    containsUnsavedChanges: false,
  };

  if (parsed.format === BACKUP_FORMAT_ID) {
    if (typeof parsed.version !== 'number' || !Number.isInteger(parsed.version)) {
      return { ok: false, errors: ['Workspace backup is missing a valid integer version.'] };
    }
    if (parsed.version > CURRENT_BACKUP_VERSION) {
      return {
        ok: false,
        errors: [
          `Unsupported future workspace backup version ${parsed.version} (this build supports up to v${CURRENT_BACKUP_VERSION}). Update FarmFriend before restoring; your current workspace is untouched.`,
        ],
      };
    }
    if (parsed.version !== CURRENT_BACKUP_VERSION) {
      return {
        ok: false,
        errors: [`Unsupported workspace backup version: ${parsed.version}.`],
      };
    }
    if (
      parsed.storeSchemaVersion !== undefined &&
      (typeof parsed.storeSchemaVersion !== 'number' || parsed.storeSchemaVersion > STORE_SCHEMA_VERSION)
    ) {
      return {
        ok: false,
        errors: [`Unsupported store schema version ${String(parsed.storeSchemaVersion)} (supported <= ${STORE_SCHEMA_VERSION}).`],
      };
    }
    if (
      parsed.idbSchemaVersion !== undefined &&
      (typeof parsed.idbSchemaVersion !== 'number' || parsed.idbSchemaVersion > IDB_SCHEMA_VERSION)
    ) {
      return {
        ok: false,
        errors: [`Unsupported IndexedDB schema version ${String(parsed.idbSchemaVersion)} (supported <= ${IDB_SCHEMA_VERSION}).`],
      };
    }
    if (!Array.isArray(parsed.authoritativeStoresManifest)) {
      return { ok: false, errors: ['Workspace backup is missing authoritativeStoresManifest.'] };
    }
    const manifestStores = new Map<string, number>();
    for (const item of parsed.authoritativeStoresManifest) {
      if (!isPlainRecord(item) || typeof item.store !== 'string' || typeof item.count !== 'number' || !Number.isInteger(item.count) || item.count < 0) {
        return { ok: false, errors: ['Workspace backup authoritativeStoresManifest contains an invalid entry.'] };
      }
      if (!KNOWN_STORE_SET.has(item.store)) {
        return {
          ok: false,
          errors: [
            `Unsupported required authoritative store "${item.store}" in backup manifest. Refusing partial restore; current workspace is untouched.`,
          ],
        };
      }
      if (item.schemaVersion !== undefined && (typeof item.schemaVersion !== 'number' || item.schemaVersion > DB_SCHEMA_VERSION)) {
        return {
          ok: false,
          errors: [`Unsupported schema version ${String(item.schemaVersion)} for store "${item.store}".`],
        };
      }
      if (manifestStores.has(item.store)) {
        return { ok: false, errors: [`Duplicate store "${item.store}" in authoritativeStoresManifest.`] };
      }
      manifestStores.set(item.store, item.count);
    }
    for (const required of AUTHORITATIVE_DB_STORES) {
      if (!manifestStores.has(required)) {
        return { ok: false, errors: [`Workspace backup manifest is missing required store "${required}".`] };
      }
    }
    if (!isPlainRecord(parsed.stores)) {
      return { ok: false, errors: ['Workspace backup is missing stores payload.'] };
    }
    for (const key of Object.keys(parsed.stores)) {
      if (!KNOWN_STORE_SET.has(key)) {
        return {
          ok: false,
          errors: [`Unsupported required store "${key}" in backup payload. Refusing partial restore.`],
        };
      }
    }
    for (const name of AUTHORITATIVE_DB_STORES) {
      const rawEntries = parsed.stores[name];
      if (!Array.isArray(rawEntries)) {
        return { ok: false, errors: [`Workspace backup store "${name}" must be an array of { key, value } entries.`] };
      }
      if (rawEntries.length !== manifestStores.get(name)) {
        return {
          ok: false,
          errors: [`Workspace backup store "${name}" count mismatch (manifest: ${manifestStores.get(name)}, actual: ${rawEntries.length}).`],
        };
      }
      if (rawEntries.length > MAX_RECORDS_PER_STORE) {
        return {
          ok: false,
          errors: [`Workspace backup store "${name}" exceeds limit of ${MAX_RECORDS_PER_STORE} records.`],
        };
      }
      for (let i = 0; i < rawEntries.length; i += 1) {
        const entry = rawEntries[i];
        if (!isPlainRecord(entry) || !isValidSerializedKey(entry.key) || !('value' in entry)) {
          return {
            ok: false,
            errors: [`Workspace backup store "${name}" entry ${i} must have a finite string/number key and value.`],
          };
        }
        stores[name].push({ key: entry.key, value: structuredClone(entry.value) });
      }
    }
    rawAppState = parsed.appState;
    idbRunsAuthoritative = Boolean(parsed.idbRunsAuthoritative);
    if (isPlainRecord(parsed.pendingWork)) {
      const plans = Array.isArray(parsed.pendingWork.plans)
        ? structuredClone(parsed.pendingWork.plans) as PendingPlanSaveSnapshot[]
        : [];
      const sim = isPlainRecord(parsed.pendingWork.sim)
        ? { ...defaultPendingSimWork(), ...structuredClone(parsed.pendingWork.sim) } as PendingSimWorkSnapshot
        : defaultPendingSimWork();
      pendingWork = { plans, sim };
    }
    meta = {
      format: BACKUP_FORMAT_ID,
      version: parsed.version,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      sourceSha: typeof parsed.sourceSha === 'string' ? parsed.sourceSha : null,
      profile: typeof parsed.profile === 'string' ? parsed.profile : null,
      storeSchemaVersion: typeof parsed.storeSchemaVersion === 'number' ? parsed.storeSchemaVersion : STORE_SCHEMA_VERSION,
      idbSchemaVersion: typeof parsed.idbSchemaVersion === 'number' ? parsed.idbSchemaVersion : IDB_SCHEMA_VERSION,
      containsUnsavedChanges: Boolean(parsed.containsUnsavedChanges),
    };
  } else if (parsed.format === LEGACY_BACKUP_FORMAT_ID) {
    if (parsed.version !== 1) {
      return { ok: false, errors: [`Unsupported workspace backup version: ${String(parsed.version)}.`] };
    }
    if (!isPlainRecord(parsed.stores)) {
      return { ok: false, errors: ['Workspace backup is missing IndexedDB store collections.'] };
    }
    const legacyStores = ['runs', 'seasons', 'observations', 'calibrations'] as const;
    for (const name of legacyStores) {
      const list = parsed.stores[name];
      if (!Array.isArray(list)) {
        return { ok: false, errors: [`Workspace backup store "${name}" must be an array.`] };
      }
      stores[name] = list.map((record, i) => ({
        key: legacyRecordKeyFor(name, record, i),
        value: structuredClone(record),
      }));
    }
    rawAppState = parsed.appState;
    idbRunsAuthoritative = Boolean(parsed.idbRunsAuthoritative);
    warnings.push('Legacy v1 workspace backup detected; it will be migrated to the current schema in memory before restore.');
    meta = {
      format: LEGACY_BACKUP_FORMAT_ID,
      version: 1,
      exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : null,
      sourceSha: null,
      profile: null,
      storeSchemaVersion: 1,
      idbSchemaVersion: 3,
      containsUnsavedChanges: false,
    };
  } else if (parsed.format === undefined && Array.isArray(parsed.farms) && isPlainRecord(parsed.plans)) {
    rawAppState = parsed;
    warnings.push('Raw localStorage snapshot detected; IndexedDB stores (runs, seasons, ensembles, observations, calibrations) are empty in raw snapshots.');
    meta = {
      format: 'ff-pro:v1-raw',
      version: 1,
      exportedAt: null,
      sourceSha: null,
      profile: null,
      storeSchemaVersion: 1,
      idbSchemaVersion: null,
      containsUnsavedChanges: false,
    };
  } else {
    return { ok: false, errors: ['Unrecognized backup file format. Choose a FarmFriend workspace backup JSON.'] };
  }

  scanForNanSentinels(rawAppState, 'appState', errors);
  scanForNanSentinels(stores, 'stores', errors);
  if (errors.length > 0) return { ok: false, errors };

  let normalizedState: AppState;
  try {
    normalizedState = normalizeImportedAppState(rawAppState);
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : 'Backup appState failed validation.'] };
  }

  validateReferencesAndBounds(normalizedState, stores, errors);
  if (errors.length > 0) return { ok: false, errors };

  const conflict = checkLegacyVsIdbRunConflict(normalizedState.simRuns, stores.runs, idbRunsAuthoritative);
  if (conflict.conflictingIds.length > 0) {
    return {
      ok: false,
      errors: [
        `Backup contains conflicting legacy and IndexedDB run copies (${conflict.conflictingIds.join(', ')}). Normal restore is blocked so neither copy is silently dropped.`,
      ],
    };
  }
  if (conflict.warning) warnings.push(conflict.warning);

  if (meta.containsUnsavedChanges) {
    warnings.push('This backup was exported while unsaved changes were pending in memory.');
  }
  if (pendingWork.plans.length > 0) {
    warnings.push(`Includes ${pendingWork.plans.length} unsaved plan draft(s) captured at export time; they will be recovered without modifying frozen simulation runs.`);
  }
  if (pendingWork.sim.hasIncompleteAsyncRun) {
    warnings.push('An async simulation run was still in progress at export time and is NOT stored as a completed run.');
  }

  const finalState = applyPendingPlansToAppState(normalizedState, pendingWork.plans);
  const summary = summarizeWorkspace(meta, finalState, stores, pendingWork, warnings);

  return {
    ok: true,
    summary,
    _normalized: {
      appState: finalState,
      idbRunsAuthoritative: idbRunsAuthoritative || stores.runs.length > 0,
      stores,
      pendingWork,
      summary,
    },
  };
}

async function readCurrentSideSnapshot(): Promise<{
  rawLocal: string | null;
  runMigrationMarker: string | null;
  dbVersion: number;
  stores: AuthoritativeStoresSnapshot;
  extraStoreNames: string[];
}> {
  const rawLocal = readLocalSafe(STORE_STORAGE_KEY);
  const runMigrationMarker = readLocalSafe(STORE_RUN_MIGRATION_KEY);
  if (typeof indexedDB === 'undefined') {
    return { rawLocal, runMigrationMarker, dbVersion: DB_SCHEMA_VERSION, stores: emptyStores(), extraStoreNames: [] };
  }
  const { dbVersion, stores, extraStoreNames } = await readAllAuthoritativeStores();
  return { rawLocal, runMigrationMarker, dbVersion, stores, extraStoreNames };
}

/**
 * Capture a coherent full workspace backup (format v2 `farmfriend-workspace`).
 * Works even when durable storage writes are failing by reading in-memory state
 * plus BETA-01 pending plan saves and BETA-02C pending simulator work.
 */
export async function exportWorkspaceBundle(): Promise<{
  json: string;
  filename: string;
  bundle: WorkspaceBackupV2;
  summary: BackupSummary;
}> {
  if (storeRecovery) {
    throw new Error('Current workspace store is in recovery mode; download the original raw data or a raw recovery bundle instead.');
  }
  await drainDemoHistoryHydration();
  const rawLocalBefore = readLocalSafe(STORE_STORAGE_KEY);
  pauseStoreMutations();
  pauseSimMutations();
  await drainDemoHistoryHydration();
  try {
    const pendingPlans = getPendingPlanWorkSnapshot();
    const pendingSim = capturePendingSimWorkSnapshot();
    const unsavedStore = hasUnsavedStoreChanges();
    const runMigrationMarker = readLocalSafe(STORE_RUN_MIGRATION_KEY);
    const idbRunsAuthoritative = runMigrationMarker === '1';

    let appState: AppState;
    if (unsavedStore || rawLocalBefore === null) {
      appState = getCanonicalAppStateSnapshot();
    } else {
      let parsedLocal: unknown;
      try {
        parsedLocal = JSON.parse(rawLocalBefore);
      } catch {
        throw new Error('Current localStorage workspace snapshot is corrupted; export a raw recovery bundle instead.');
      }
      if (!isPlainRecord(parsedLocal)) {
        throw new Error('Current localStorage workspace snapshot is corrupted; export a raw recovery bundle instead.');
      }
      appState = normalizeImportedAppState(parsedLocal);
    }

    let dbVersion = DB_SCHEMA_VERSION;
    let stores = emptyStores();
    let extraStoreNames: string[] = [];
    if (typeof indexedDB !== 'undefined') {
      const read = await readAllAuthoritativeStores();
      dbVersion = read.dbVersion;
      stores = read.stores;
      extraStoreNames = read.extraStoreNames;
    }

    if (extraStoreNames.length > 0) {
      throw new Error(
        `Export blocked: unsupported IndexedDB object store(s) detected (${extraStoreNames.join(', ')}). Refusing to emit a partial backup.`,
      );
    }

    const rawLocalAfter = readLocalSafe(STORE_STORAGE_KEY);
    if (rawLocalAfter !== rawLocalBefore) {
      throw new Error(
        'Export aborted because another tab modified workspace storage while capturing the snapshot. Close other FarmFriend tabs and retry.',
      );
    }

    const conflict = checkLegacyVsIdbRunConflict(appState.simRuns, stores.runs, idbRunsAuthoritative);
    if (conflict.conflictingIds.length > 0) {
      throw new WorkspaceConflictError(
        `Legacy localStorage runs and IndexedDB runs disagree for id(s): ${conflict.conflictingIds.join(', ')}. Download a raw recovery bundle to preserve both copies before resolving.`,
        conflict.conflictingIds,
      );
    }

    for (const name of AUTHORITATIVE_DB_STORES) {
      for (const entry of stores[name]) {
        if (!isValidSerializedKey(entry.key)) {
          throw new Error(`Export blocked: unsupported IndexedDB key type in store "${name}".`);
        }
      }
    }

    const identity = getBuildIdentity();
    const exportedAt = new Date().toISOString();
    const containsUnsavedChanges =
      unsavedStore || pendingPlans.length > 0 || Boolean(pendingSim.containsUnsavedChanges);

    const manifest: AuthoritativeStoreManifestEntry[] = AUTHORITATIVE_DB_STORES.map((store) => ({
      store,
      keyspace: 'ff-pro-data',
      schemaVersion: dbVersion,
      count: stores[store].length,
    }));

    const bundle: WorkspaceBackupV2 = {
      format: BACKUP_FORMAT_ID,
      version: CURRENT_BACKUP_VERSION,
      exportedAt,
      appVersion: identity.appVersion,
      sourceSha: identity.sourceSha,
      profile: identity.profile,
      storeSchemaVersion: STORE_SCHEMA_VERSION,
      idbSchemaVersion: IDB_SCHEMA_VERSION,
      idbRunsAuthoritative,
      containsUnsavedChanges,
      mediaExcludedNote: MEDIA_EXCLUDED_NOTE,
      authoritativeStoresManifest: manifest,
      appState,
      stores,
      pendingWork: { plans: pendingPlans, sim: pendingSim },
    };

    const json = JSON.stringify(bundle, null, 2);
    const preview = previewWorkspaceBackup(json);
    if (!preview.ok) {
      throw new Error(`Export validation failed: ${preview.errors[0]}`);
    }

    const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
    const filename = `farmfriend-workspace-${stamp}Z.json`;
    return { json, filename, bundle, summary: preview.summary };
  } finally {
    resumeSimMutations();
    resumeStoreMutations();
  }
}

/**
 * Best-effort raw recovery bundle preserving both localStorage and whichever
 * IndexedDB stores can be read. Distinctly labeled so it is never mistaken for
 * a verified complete workspace backup.
 */
export async function exportRawRecoveryBundle(reason = 'manual-recovery'): Promise<{
  json: string;
  filename: string;
}> {
  const exportedAt = new Date().toISOString();
  const idbStores: Partial<Record<DbStore, AuthoritativeStoreEntry[]>> = {};
  let idbError: string | null = null;
  let pendingJournal: unknown = null;
  if (typeof indexedDB !== 'undefined') {
    try {
      const read = await readAllAuthoritativeStores();
      Object.assign(idbStores, read.stores);
    } catch (err) {
      idbError = err instanceof Error ? err.message : String(err);
    }
    try {
      pendingJournal = (await getRestoreJournal()) ?? null;
    } catch {
      pendingJournal = null;
    }
  }
  const payload = {
    format: RAW_RECOVERY_FORMAT_ID,
    version: 1,
    warning: 'RAW RECOVERY BUNDLE — NOT a verified complete backup. Both legacy localStorage and readable IndexedDB copies are preserved verbatim.',
    reason,
    exportedAt,
    rawLocalStorage: readLocalSafe(STORE_STORAGE_KEY),
    rawCorruptBackup: readLocalSafe(`${STORE_STORAGE_KEY}:corrupt`),
    runMigrationMarker: readLocalSafe(STORE_RUN_MIGRATION_KEY),
    restoreMarker: readLocalSafe(RESTORE_MARKER_KEY),
    storeRecovery,
    inMemoryState: (() => {
      try { return getCanonicalAppStateSnapshot(); } catch { return null; }
    })(),
    pendingWork: {
      plans: getPendingPlanWorkSnapshot(),
      sim: capturePendingSimWorkSnapshot(),
    },
    idbStores,
    idbError,
    pendingJournal,
  };
  const stamp = exportedAt.replace(/[:.]/g, '-').slice(0, 19);
  return {
    json: JSON.stringify(payload, null, 2),
    filename: `farmfriend-raw-recovery-${stamp}Z.json`,
  };
}

function setRunMigrationMarker(authoritative: boolean): void {
  if (typeof localStorage === 'undefined') return;
  if (authoritative) {
    localStorage.setItem(STORE_RUN_MIGRATION_KEY, '1');
  } else {
    localStorage.removeItem(STORE_RUN_MIGRATION_KEY);
  }
}

/**
 * Restore a validated workspace backup using the deterministic journaled
 * protocol (`staging` -> `idb-committed` -> `local-committed` -> cleared).
 */
export async function restoreWorkspaceBackup(
  jsonText: string,
  options: RestoreOptions = {},
): Promise<RestoreResult> {
  const preview = previewWorkspaceBackup(jsonText);
  if (!preview.ok) {
    throw new Error(preview.errors[0]);
  }
  const normalized = preview._normalized;

  const conflictMessage = getStoreConflict();
  if (conflictMessage) {
    throw new Error(
      `Restore blocked: ${conflictMessage} Export a backup and close other FarmFriend tabs before retrying.`,
    );
  }

  const tabId = options.tabId ?? TAB_ID;
  if (!options.skipLockCheck) {
    assertNoActiveForeignLock(tabId);
  }

  const existingJournal = await inspectPendingRestoreJournal();
  if (existingJournal) {
    throw new Error(
      'An interrupted workspace restore is pending recovery. Complete recovery before starting another restore.',
    );
  }

  const hasIdb = typeof indexedDB !== 'undefined';
  const previous = await readCurrentSideSnapshot();
  if (previous.extraStoreNames.length > 0) {
    throw new Error(
      `Restore blocked: unsupported IndexedDB object store(s) detected (${previous.extraStoreNames.join(', ')}). Refusing destructive change.`,
    );
  }

  const incomingSerializedLocal = JSON.stringify(serializeAppStateForStorage(normalized.appState));
  const incomingMigrationMarker = normalized.idbRunsAuthoritative ? '1' : null;
  const incomingDigest = computeSideDigest(
    incomingSerializedLocal,
    incomingMigrationMarker,
    normalized.stores,
  );

  const journalId = `restore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const journal: RestoreJournalRecord = {
    id: journalId,
    state: 'staging',
    startedAt: new Date().toISOString(),
    incomingDigest,
    incoming: {
      serializedLocal: incomingSerializedLocal,
      runMigrationMarker: incomingMigrationMarker,
      stores: normalized.stores,
    },
    previous: {
      serializedLocal: previous.rawLocal,
      runMigrationMarker: previous.runMigrationMarker,
      stores: previous.stores,
    },
    summary: normalized.summary,
  };

  if (!options.skipLockCheck) acquireRestoreLock(tabId);
  pauseStoreMutations();
  pauseSimMutations();
  await drainDemoHistoryHydration();
  simWorkerGeneration.invalidateAll();
  cancelPendingStorePersist();
  cancelPendingPlanSaves();

  let keepJournalForCrash = false;

  try {
    options.hooks?.beforeStage?.();

    // 1. Durably stage incoming + previous workspace snapshots and journal.
    if (hasIdb) {
      await putRestoreJournal(journal);
    }
    writeRestoreMarker('staging', journalId);

    // 2. Atomically replace all authoritative IDB stores + advance journal to `idb-committed`.
    if (hasIdb) {
      const committedJournal: RestoreJournalRecord = { ...journal, state: 'idb-committed' };
      try {
        await replaceAuthoritativeStoresAtomic(normalized.stores, committedJournal, {
          onBeforeJournalWrite: options.hooks?.insideIdbTx,
        });
      } catch (idbErr) {
        // IDB transaction rolled back atomically; discard staging journal cleanly.
        try { await deleteRestoreJournal(); } catch { /* ignore */ }
        writeRestoreMarker(null);
        throw idbErr;
      }
    }

    if (options.hooks?.afterIdbCommit) {
      keepJournalForCrash = true;
      options.hooks.afterIdbCommit();
      keepJournalForCrash = false;
    }

    // 3. Commit localStorage snapshot + authority marker.
    try {
      writeLocalWithCacheRetry(STORE_STORAGE_KEY, incomingSerializedLocal);
      setRunMigrationMarker(normalized.idbRunsAuthoritative);
    } catch (localErr) {
      // Attempt immediate atomic rollback of IDB to previous snapshot.
      if (hasIdb) {
        try {
          await replaceAuthoritativeStoresAtomic(previous.stores, null);
          writeRestoreMarker(null);
          throw new Error(
            `Local storage commit failed (${localErr instanceof Error ? localErr.message : String(localErr)}). Previous workspace was restored automatically.`,
          );
        } catch (rollbackErr) {
          if (rollbackErr instanceof Error && rollbackErr.message.startsWith('Local storage commit failed')) {
            throw rollbackErr;
          }
          keepJournalForCrash = true;
          throw new Error(
            'Local storage commit failed and automatic IndexedDB rollback could not finish. Keep this tab open, download a raw recovery bundle, and run recovery.',
          );
        }
      }
      writeRestoreMarker(null);
      throw localErr;
    }

    if (hasIdb) {
      await putRestoreJournal<RestoreJournalRecord>({ ...journal, state: 'local-committed' });
    }
    writeRestoreMarker('local-committed', journalId);

    if (options.hooks?.afterLocalCommit) {
      keepJournalForCrash = true;
      options.hooks.afterLocalCommit();
      keepJournalForCrash = false;
    }

    // 4. Verify committed data before clearing recovery material.
    const verifiedLocal = readLocalSafe(STORE_STORAGE_KEY) ?? incomingSerializedLocal;
    const verifiedMarker = readLocalSafe(STORE_RUN_MIGRATION_KEY);
    const verifiedStores = hasIdb ? (await readAllAuthoritativeStores()).stores : normalized.stores;
    const verifiedDigest = computeSideDigest(verifiedLocal, verifiedMarker, verifiedStores);
    if (verifiedDigest !== incomingDigest) {
      keepJournalForCrash = true;
      throw new Error('Post-restore verification digest mismatch; recovery journal retained.');
    }

    if (hasIdb) await deleteRestoreJournal();
    writeRestoreMarker(null);

    // 5. Replace in-memory state only after verified durable commit.
    applyRestoredAppState(normalized.appState);
    markDemoHistoryRestored();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ff-workspace-restored', { detail: { summary: normalized.summary } }));
    }

    return {
      summary: normalized.summary,
      restoredPendingWork: normalized.pendingWork,
      farms: normalized.summary.farms,
      runs: normalized.summary.runs,
      observations: normalized.summary.observations,
    };
  } catch (err) {
    if (!keepJournalForCrash && hasIdb) {
      try {
        const current = await getRestoreJournal<RestoreJournalRecord>();
        if (current?.id === journalId && current.state === 'staging') {
          await deleteRestoreJournal();
          writeRestoreMarker(null);
        }
      } catch {
        // Leave recovery journal intact if cleanup itself fails.
      }
    }
    throw err;
  } finally {
    if (!options.skipLockCheck) releaseRestoreLock(tabId);
    resumeSimMutations();
    resumeStoreMutations();
  }
}

/**
 * Deterministically resolve an interrupted restore journal at reopen:
 *  - `staging`: roll back / discard staged copy, keep complete previous workspace.
 *  - `idb-committed`: roll forward `localStorage` + authority marker, verify, clear.
 *  - `local-committed`: verify committed digest, clear journal.
 */
export async function recoverInterruptedRestore(): Promise<{
  action: 'none' | 'rolled-back' | 'rolled-forward' | 'verified';
  summary?: BackupSummary;
}> {
  const hasIdb = typeof indexedDB !== 'undefined';
  const journal = hasIdb ? (await getRestoreJournal<RestoreJournalRecord>()) ?? null : null;

  if (!journal) {
    if (hasPendingRestoreJournalSync()) {
      writeRestoreMarker(null);
      return { action: 'rolled-back' };
    }
    return { action: 'none' };
  }

  pauseStoreMutations();
  pauseSimMutations();
  await drainDemoHistoryHydration();
  simWorkerGeneration.invalidateAll();
  cancelPendingStorePersist();
  cancelPendingPlanSaves();

  try {
    if (journal.state === 'staging') {
      if (journal.previous.serializedLocal !== null && readLocalSafe(STORE_STORAGE_KEY) !== journal.previous.serializedLocal) {
        writeLocalWithCacheRetry(STORE_STORAGE_KEY, journal.previous.serializedLocal);
      }
      setRunMigrationMarker(journal.previous.runMigrationMarker === '1');
      if (hasIdb) await deleteRestoreJournal();
      writeRestoreMarker(null);
      if (journal.previous.serializedLocal) {
        applyRestoredAppState(normalizeImportedAppState(JSON.parse(journal.previous.serializedLocal)));
      }
      return { action: 'rolled-back' };
    }

    if (journal.state === 'idb-committed') {
      writeLocalWithCacheRetry(STORE_STORAGE_KEY, journal.incoming.serializedLocal);
      setRunMigrationMarker(journal.incoming.runMigrationMarker === '1');
      if (hasIdb) {
        await putRestoreJournal<RestoreJournalRecord>({ ...journal, state: 'local-committed' });
      }
      writeRestoreMarker('local-committed', journal.id);
    }

    // Verify committed workspace (covers both rolled-forward `idb-committed` and `local-committed`).
    const verifiedLocal = readLocalSafe(STORE_STORAGE_KEY) ?? '';
    const verifiedMarker = readLocalSafe(STORE_RUN_MIGRATION_KEY);
    const verifiedStores = hasIdb ? (await readAllAuthoritativeStores()).stores : journal.incoming.stores;
    const digest = computeSideDigest(verifiedLocal, verifiedMarker, verifiedStores);
    if (digest !== journal.incomingDigest) {
      throw new Error('Recovery verification mismatch; retaining journal. Download a raw recovery bundle before retrying.');
    }

    if (hasIdb) await deleteRestoreJournal();
    writeRestoreMarker(null);
    applyRestoredAppState(normalizeImportedAppState(JSON.parse(journal.incoming.serializedLocal)));
    return {
      action: journal.state === 'idb-committed' ? 'rolled-forward' : 'verified',
      summary: journal.summary,
    };
  } finally {
    resumeSimMutations();
    resumeStoreMutations();
  }
}

/**
 * Strip transient export metadata so two exports of the same workspace can be
 * compared for semantic equality (B-01 / R-08).
 */
export function canonicalizeBackupForComparison(jsonText: string): string {
  const parsed = JSON.parse(jsonText) as Record<string, unknown>;
  const clone = structuredClone(parsed);
  delete clone.exportedAt;
  delete clone.sourceSha;
  delete clone.appVersion;
  delete clone.profile;
  return canonicalJson(clone);
}
