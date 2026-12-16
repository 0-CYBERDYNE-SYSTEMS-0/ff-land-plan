// Local media store (2D blueprint trace underlays, voice notes, field photos)
// in IndexedDB `ff-pro-media` with automatic in-memory fallback, plus full
// portable workspace backup/restore bundling `localStorage['ff-pro:v1']` and
// all `ff-pro-data` IndexedDB stores (`runs`, `seasons`, `observations`,
// `calibrations`).

import { clearRecords, getAllRecords, putRecord } from '@/lib/db';
import { clearApiCaches } from '@/lib/storageCaches';

const MEDIA_DB_NAME = 'ff-pro-media';
const MEDIA_DB_VERSION = 1;
const STORAGE_KEY = 'ff-pro:v1';
const RUN_MIGRATION_KEY = 'ff-pro:idb-runs-authoritative:v1';

type MediaStoreName = 'underlays' | 'voiceNotes' | 'photos';
const MEDIA_STORES: MediaStoreName[] = ['underlays', 'voiceNotes', 'photos'];

export interface UnderlayMeta {
  filename: string;
  opacity: number;
  scaleMetersPerPx: number;
  offsetXM: number;
  offsetYM: number;
  rotationDeg: number;
  locked: boolean;
  naturalWidth: number;
  naturalHeight: number;
}

export interface StoredUnderlay {
  farmId: number;
  blob: Blob;
  meta: UnderlayMeta;
  updatedAt: string;
}

export interface VoiceNoteInput {
  id: string;
  createdAt: string;
  transcript: string;
  audioBlob?: Blob;
  parsedSummary?: string;
}

export interface VoiceNoteRecord extends VoiceNoteInput {
  farmId: number;
}

export interface CapturedPhotoInput {
  id: string;
  createdAt: string;
  filename: string;
  blob: Blob;
  caption?: string;
  latitude?: number;
  longitude?: number;
}

export interface CapturedPhotoRecord extends CapturedPhotoInput {
  farmId: number;
}

export interface WorkspaceBackupPayload {
  format: 'farmfriend-workspace-backup';
  version: 1;
  exportedAt: string;
  idbRunsAuthoritative: boolean;
  appState: Record<string, unknown>;
  stores: {
    runs: unknown[];
    seasons: unknown[];
    observations: unknown[];
    calibrations: unknown[];
  };
}

// Graceful in-memory fallback when IndexedDB is unavailable or blocked.
const memoryStores: Record<MediaStoreName, Map<string, unknown>> = {
  underlays: new Map(),
  voiceNotes: new Map(),
  photos: new Map(),
};

let mediaDbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (mediaDbPromise) {
    return mediaDbPromise.catch(() => null);
  }
  mediaDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = indexedDB.open(MEDIA_DB_NAME, MEDIA_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of MEDIA_STORES) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          mediaDbPromise = null;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        mediaDbPromise = null;
        reject(request.error ?? new Error('Could not open media IndexedDB.'));
      };
      request.onblocked = () => {
        mediaDbPromise = null;
        reject(new Error('Media IndexedDB upgrade is blocked.'));
      };
    } catch (error) {
      mediaDbPromise = null;
      reject(error);
    }
  });
  return mediaDbPromise.catch(() => null);
}

async function mediaPut<T>(storeName: MediaStoreName, key: string, value: T): Promise<void> {
  const db = await openMediaDb();
  if (!db) {
    memoryStores[storeName].set(key, value);
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Failed writing ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Aborted writing ${storeName}`));
    });
  } catch {
    memoryStores[storeName].set(key, value);
  }
}

async function mediaGet<T>(storeName: MediaStoreName, key: string): Promise<T | null> {
  const db = await openMediaDb();
  if (!db) {
    return (memoryStores[storeName].get(key) as T | undefined) ?? null;
  }
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error(`Failed reading ${storeName}`));
      tx.onabort = () => reject(tx.error ?? req.error ?? new Error(`Aborted reading ${storeName}`));
    });
  } catch {
    return (memoryStores[storeName].get(key) as T | undefined) ?? null;
  }
}

async function mediaGetAll<T>(storeName: MediaStoreName): Promise<T[]> {
  const db = await openMediaDb();
  if (!db) {
    return [...memoryStores[storeName].values()] as T[];
  }
  try {
    return await new Promise<T[]>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) ?? []);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error(`Failed reading ${storeName}`));
      tx.onabort = () => reject(tx.error ?? req.error ?? new Error(`Aborted reading ${storeName}`));
    });
  } catch {
    return [...memoryStores[storeName].values()] as T[];
  }
}

async function mediaDelete(storeName: MediaStoreName, key: string): Promise<void> {
  memoryStores[storeName].delete(key);
  const db = await openMediaDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Failed deleting ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Aborted deleting ${storeName}`));
    });
  } catch {
    // Fallback already cleaned up.
  }
}

// --- 2D Blueprint Underlay Store ---------------------------------------------

const underlayKey = (farmId: number) => `farm:${farmId}`;

export async function saveUnderlayBlob(farmId: number, blob: Blob, meta: UnderlayMeta): Promise<void> {
  const record: StoredUnderlay = {
    farmId,
    blob,
    meta: { ...meta },
    updatedAt: new Date().toISOString(),
  };
  await mediaPut('underlays', underlayKey(farmId), record);
}

export async function loadUnderlayBlob(farmId: number): Promise<StoredUnderlay | null> {
  return mediaGet<StoredUnderlay>('underlays', underlayKey(farmId));
}

export async function updateUnderlayMeta(
  farmId: number,
  patch: Partial<UnderlayMeta>,
): Promise<UnderlayMeta | null> {
  const existing = await loadUnderlayBlob(farmId);
  if (!existing) return null;
  const nextMeta: UnderlayMeta = { ...existing.meta, ...patch };
  await saveUnderlayBlob(farmId, existing.blob, nextMeta);
  return nextMeta;
}

export async function deleteUnderlayBlob(farmId: number): Promise<void> {
  await mediaDelete('underlays', underlayKey(farmId));
}

// --- Voice Notes & Field Photos Store ----------------------------------------

export async function saveVoiceNote(farmId: number, note: VoiceNoteInput): Promise<VoiceNoteRecord> {
  const record: VoiceNoteRecord = {
    ...note,
    farmId,
  };
  await mediaPut('voiceNotes', record.id, record);
  return record;
}

export async function listVoiceNotes(farmId: number): Promise<VoiceNoteRecord[]> {
  const all = await mediaGetAll<VoiceNoteRecord>('voiceNotes');
  return all
    .filter((note) => note.farmId === farmId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export async function deleteVoiceNote(id: string): Promise<void> {
  await mediaDelete('voiceNotes', id);
}

export async function saveCapturedPhoto(
  farmId: number,
  photo: CapturedPhotoInput,
): Promise<CapturedPhotoRecord> {
  const record: CapturedPhotoRecord = {
    ...photo,
    farmId,
  };
  await mediaPut('photos', record.id, record);
  return record;
}

export async function listCapturedPhotos(farmId: number): Promise<CapturedPhotoRecord[]> {
  const all = await mediaGetAll<CapturedPhotoRecord>('photos');
  return all
    .filter((photo) => photo.farmId === farmId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

export async function deleteCapturedPhoto(id: string): Promise<void> {
  await mediaDelete('photos', id);
}

// --- Full Workspace Backup & Restore -----------------------------------------

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function safeGetAllDataRecords(store: 'runs' | 'seasons' | 'observations' | 'calibrations'): Promise<unknown[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    return await getAllRecords<unknown>(store);
  } catch {
    return [];
  }
}

/**
 * Bundle `localStorage['ff-pro:v1']` and all `ff-pro-data` IndexedDB stores
 * (`runs`, `seasons`, `observations`, `calibrations`) into one portable JSON
 * workspace backup string.
 */
export async function exportWorkspaceBackup(): Promise<string> {
  let appState: Record<string, unknown> = {};
  let idbRunsAuthoritative = false;

  if (typeof localStorage !== 'undefined') {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (!isPlainRecord(parsed)) {
        throw new Error('Current localStorage workspace snapshot is corrupted; use "Download original data" instead.');
      }
      appState = parsed;
    }
    idbRunsAuthoritative = localStorage.getItem(RUN_MIGRATION_KEY) === '1';
  }

  const [runs, seasons, observations, calibrations] = await Promise.all([
    safeGetAllDataRecords('runs'),
    safeGetAllDataRecords('seasons'),
    safeGetAllDataRecords('observations'),
    safeGetAllDataRecords('calibrations'),
  ]);

  const payload: WorkspaceBackupPayload = {
    format: 'farmfriend-workspace-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    idbRunsAuthoritative,
    appState,
    stores: {
      runs,
      seasons,
      observations,
      calibrations,
    },
  };

  return JSON.stringify(payload, null, 2);
}

function validateAppStateShape(value: unknown): asserts value is Record<string, unknown> {
  if (!isPlainRecord(value)) throw new Error('Backup appState must be a JSON object.');
  const arrayKeys = ['farms', 'customCrops', 'cells', 'sensors', 'simulations', 'simRuns', 'deletedSampleFarmIds'] as const;
  for (const key of arrayKeys) {
    if (value[key] !== undefined && !Array.isArray(value[key])) {
      throw new Error(`Backup field "${key}" must be an array.`);
    }
  }
  const recordKeys = ['readings', 'ndvi', 'plans', 'sites', 'selectedEnvironmentIds', 'alertReads', 'counters'] as const;
  for (const key of recordKeys) {
    if (value[key] !== undefined && !isPlainRecord(value[key])) {
      throw new Error(`Backup field "${key}" must be an object.`);
    }
  }
}

function recordKeyFor(store: 'runs' | 'seasons' | 'observations' | 'calibrations', record: unknown, index: number): string {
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

/**
 * Validate and restore a full FarmFriend workspace backup (or a raw `ff-pro:v1`
 * recovery snapshot) into `localStorage` and `ff-pro-data` IndexedDB stores.
 */
export async function importWorkspaceBackup(
  jsonText: string,
): Promise<{ farms: number; runs: number; observations: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (!isPlainRecord(parsed)) {
    throw new Error('Backup file must contain a JSON object.');
  }

  let appState: Record<string, unknown>;
  let idbRunsAuthoritative = false;
  let stores: WorkspaceBackupPayload['stores'] = {
    runs: [],
    seasons: [],
    observations: [],
    calibrations: [],
  };

  if (parsed.format === 'farmfriend-workspace-backup') {
    if (parsed.version !== 1) {
      throw new Error(`Unsupported workspace backup version: ${String(parsed.version)}.`);
    }
    validateAppStateShape(parsed.appState);
    if (!isPlainRecord(parsed.stores)) {
      throw new Error('Workspace backup is missing IndexedDB store collections.');
    }
    const storeNames = ['runs', 'seasons', 'observations', 'calibrations'] as const;
    for (const name of storeNames) {
      if (!Array.isArray(parsed.stores[name])) {
        throw new Error(`Workspace backup store "${name}" must be an array.`);
      }
    }
    appState = parsed.appState;
    idbRunsAuthoritative = Boolean(parsed.idbRunsAuthoritative);
    stores = {
      runs: parsed.stores.runs as unknown[],
      seasons: parsed.stores.seasons as unknown[],
      observations: parsed.stores.observations as unknown[],
      calibrations: parsed.stores.calibrations as unknown[],
    };
  } else if (Array.isArray(parsed.farms) && isPlainRecord(parsed.plans)) {
    // Allow direct restore of a raw `ff-pro:v1` recovery download as well.
    validateAppStateShape(parsed);
    appState = parsed;
  } else {
    throw new Error('Unrecognized backup file format. Choose a FarmFriend workspace backup JSON.');
  }

  if (typeof localStorage !== 'undefined') {
    const serialized = JSON.stringify(appState);
    try {
      localStorage.setItem(STORAGE_KEY, serialized);
    } catch (firstErr) {
      if (clearApiCaches() > 0) {
        localStorage.setItem(STORAGE_KEY, serialized);
      } else {
        throw firstErr;
      }
    }
    if (idbRunsAuthoritative || stores.runs.length > 0) {
      localStorage.setItem(RUN_MIGRATION_KEY, '1');
    } else {
      localStorage.removeItem(RUN_MIGRATION_KEY);
    }
  }

  if (typeof indexedDB !== 'undefined') {
    const storeOrder = ['runs', 'seasons', 'observations', 'calibrations'] as const;
    for (const name of storeOrder) {
      await clearRecords(name);
      const records = stores[name];
      for (let i = 0; i < records.length; i += 1) {
        const record = records[i];
        await putRecord(name, recordKeyFor(name, record, i), record);
      }
    }
  }

  const farms = Array.isArray(appState.farms) ? appState.farms.length : 0;
  const legacyRuns = Array.isArray(appState.simRuns) ? appState.simRuns.length : 0;
  const runs = stores.runs.length > 0 ? stores.runs.length : legacyRuns;
  const observations = stores.observations.length;

  return { farms, runs, observations };
}
