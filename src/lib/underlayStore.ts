// Local media store (2D blueprint trace underlays, voice notes, field photos)
// in IndexedDB `ff-pro-media` with automatic in-memory fallback, plus full
// portable workspace backup/restore bundling `localStorage['ff-pro:v1']` and
// all `ff-pro-data` IndexedDB stores (`runs`, `seasons`, `observations`,
// `calibrations`).


const MEDIA_DB_NAME = 'ff-pro-media';
const MEDIA_DB_VERSION = 1;

type MediaStoreName = 'underlays' | 'voiceNotes' | 'photos';
const MEDIA_STORES: MediaStoreName[] = ['underlays', 'voiceNotes', 'photos'];

export interface UnderlayMeta {
  source?: 'upload' | 'usgs-naip' | 'esri-world-imagery';
  georefEpsg?: number;
  fetchedAt?: string;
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

export interface MediaWriteResult {
  persisted: boolean;
  storage: 'indexeddb' | 'memory';
}

export interface LocalMediaCounts {
  underlays: number;
  voiceNotes: number;
  photos: number;
  total: number;
}

export type SavedVoiceNoteRecord = VoiceNoteRecord & MediaWriteResult;
export type SavedCapturedPhotoRecord = CapturedPhotoRecord & MediaWriteResult;

async function mediaPut<T>(storeName: MediaStoreName, key: string, value: T): Promise<MediaWriteResult> {
  const db = await openMediaDb();
  if (!db) {
    memoryStores[storeName].set(key, value);
    return { persisted: false, storage: 'memory' };
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error(`Failed writing ${storeName}`));
      tx.onabort = () => reject(tx.error ?? new Error(`Aborted writing ${storeName}`));
    });
    memoryStores[storeName].delete(key);
    return { persisted: true, storage: 'indexeddb' };
  } catch {
    memoryStores[storeName].set(key, value);
    return { persisted: false, storage: 'memory' };
  }
}

async function mediaGet<T>(storeName: MediaStoreName, key: string): Promise<T | null> {
  if (memoryStores[storeName].has(key)) {
    return memoryStores[storeName].get(key) as T;
  }
  const db = await openMediaDb();
  if (!db) {
    return null;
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
  const mem = memoryStores[storeName];
  try {
    if (mem.size === 0) {
      return await new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve((req.result as T[]) ?? []);
        tx.onerror = () => reject(tx.error ?? req.error ?? new Error(`Failed reading ${storeName}`));
        tx.onabort = () => reject(tx.error ?? req.error ?? new Error(`Aborted reading ${storeName}`));
      });
    }
    const merged = new Map<string, T>();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const os = tx.objectStore(storeName);
      const keysReq = os.getAllKeys();
      const valsReq = os.getAll();
      tx.oncomplete = () => {
        const keys = keysReq.result ?? [];
        const vals = (valsReq.result as T[]) ?? [];
        for (let i = 0; i < keys.length; i++) merged.set(String(keys[i]), vals[i]!);
        resolve();
      };
      tx.onerror = () => reject(tx.error ?? keysReq.error ?? valsReq.error ?? new Error(`Failed reading ${storeName}`));
      tx.onabort = () => reject(tx.error ?? keysReq.error ?? valsReq.error ?? new Error(`Aborted reading ${storeName}`));
    });
    for (const [k, v] of mem.entries()) merged.set(k, v as T);
    return [...merged.values()];
  } catch {
    return [...mem.values()] as T[];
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

export async function saveUnderlayBlobWithStatus(
  farmId: number,
  blob: Blob,
  meta: UnderlayMeta,
): Promise<MediaWriteResult> {
  const record: StoredUnderlay = {
    farmId,
    blob,
    meta: { ...meta },
    updatedAt: new Date().toISOString(),
  };
  return mediaPut('underlays', underlayKey(farmId), record);
}

export async function saveUnderlayBlob(farmId: number, blob: Blob, meta: UnderlayMeta): Promise<void> {
  await saveUnderlayBlobWithStatus(farmId, blob, meta);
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

export async function saveVoiceNote(farmId: number, note: VoiceNoteInput): Promise<SavedVoiceNoteRecord> {
  const record: VoiceNoteRecord = {
    ...note,
    farmId,
  };
  const status = await mediaPut('voiceNotes', record.id, record);
  return { ...record, ...status };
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
): Promise<SavedCapturedPhotoRecord> {
  const record: CapturedPhotoRecord = {
    ...photo,
    farmId,
  };
  const status = await mediaPut('photos', record.id, record);
  return { ...record, ...status };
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

/** Count binary media items currently held in `ff-pro-media` (or memory fallback). */
export async function countLocalMedia(): Promise<LocalMediaCounts> {
  const [underlays, voiceNotes, photos] = await Promise.all([
    mediaGetAll<unknown>('underlays'),
    mediaGetAll<unknown>('voiceNotes'),
    mediaGetAll<unknown>('photos'),
  ]);
  return {
    underlays: underlays.length,
    voiceNotes: voiceNotes.length,
    photos: photos.length,
    total: underlays.length + voiceNotes.length + photos.length,
  };
}

/** Remove local terrain, trace underlays, voice notes, and photos belonging to a deleted farm. */
export async function deleteFarmMedia(farmId: number): Promise<void> {
  const { deleteTerrain } = await import('@/lib/geo/terrainStore');
  await Promise.all([deleteUnderlayBlob(farmId), deleteTerrain(farmId)]);
  const [notes, photos] = await Promise.all([
    listVoiceNotes(farmId),
    listCapturedPhotos(farmId),
  ]);
  await Promise.all([
    ...notes.map((note) => deleteVoiceNote(note.id)),
    ...photos.map((photo) => deleteCapturedPhoto(photo.id)),
  ]);
}

// --- Full Workspace Backup & Restore -----------------------------------------

/**
 * Bundle `localStorage['ff-pro:v1']` and all `ff-pro-data` IndexedDB stores
 * (`runs`, `seasons`, `ensembles`, `observations`, `calibrations`) into one
 * portable v2 JSON workspace backup string via `workspaceBackup.ts`.
 */
export async function exportWorkspaceBackup(): Promise<string> {
  const { exportWorkspaceBundle } = await import('@/lib/workspaceBackup');
  const { json } = await exportWorkspaceBundle();
  return json;
}

/**
 * Validate and restore a full FarmFriend workspace backup (v2, legacy v1, or
 * raw `ff-pro:v1` recovery snapshot) via the journaled atomic restore protocol.
 */
export async function importWorkspaceBackup(
  jsonText: string,
): Promise<{ farms: number; runs: number; observations: number }> {
  // Reject malformed/unrecognized JSON before lazily loading the app store
  // so legacy callers cannot trigger store initialization writes on bad files.
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Backup file must contain a JSON object.');
  }
  const rec = parsed as Record<string, unknown>;
  const recognized =
    rec.format === 'farmfriend-workspace' ||
    rec.format === 'farmfriend-workspace-backup' ||
    (rec.format === undefined && Array.isArray(rec.farms) && typeof rec.plans === 'object' && rec.plans !== null && !Array.isArray(rec.plans));
  if (!recognized) {
    throw new Error('Unrecognized backup file format. Choose a FarmFriend workspace backup JSON.');
  }
  const { restoreWorkspaceBackup } = await import('@/lib/workspaceBackup');
  const result = await restoreWorkspaceBackup(jsonText);
  return { farms: result.farms, runs: result.runs, observations: result.observations };
}
