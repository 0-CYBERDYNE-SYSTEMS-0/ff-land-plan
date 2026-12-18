export const AUTHORITATIVE_DB_STORES = ['runs', 'seasons', 'ensembles', 'observations', 'calibrations'] as const;
export type DbStore = (typeof AUTHORITATIVE_DB_STORES)[number];
export const RESTORE_JOURNAL_STORE = 'restoreJournal' as const;
const RESTORE_JOURNAL_KEY = 'active';
export const DB_SCHEMA_VERSION = 4;

export interface AuthoritativeStoreEntry {
  key: IDBValidKey;
  value: unknown;
}

export type AuthoritativeStoresSnapshot = Record<DbStore, AuthoritativeStoreEntry[]>;

export interface StorageFailureDetail {
  operation: string;
  message: string;
}

export interface StorageSavedDetail {
  operation: string;
  revision?: number;
}

export interface StorageConflictDetail {
  message: string;
}

const DB_NAME = 'ff-pro-data';
const DB_VERSION = DB_SCHEMA_VERSION;
const STORE_NAMES: DbStore[] = [...AUTHORITATIVE_DB_STORES];

let databasePromise: Promise<IDBDatabase> | null = null;
let lastStorageFailure: StorageFailureDetail | null = null;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function dispatchStorageFailed(operation: string, error: unknown): void {
  const detail: StorageFailureDetail = { operation, message: errorMessage(error) };
  lastStorageFailure = detail;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<StorageFailureDetail>('storage-failed', { detail }));
}

export function getLastStorageFailure(): StorageFailureDetail | null {
  return lastStorageFailure;
}

export function dispatchStorageSaved(operation: string, revision?: number): void {
  if (lastStorageFailure?.operation === operation) lastStorageFailure = null;
  if (typeof window === 'undefined') return;
  const detail: StorageSavedDetail = { operation, ...(revision === undefined ? {} : { revision }) };
  window.dispatchEvent(new CustomEvent<StorageSavedDetail>('storage-saved', { detail }));
}

export function dispatchStorageConflict(message: string): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<StorageConflictDetail>('storage-conflict', { detail: { message } }));
}

function database(): Promise<IDBDatabase> {
  if (databasePromise) return databasePromise;
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }

  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const name of STORE_NAMES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name);
      }
      if (!db.objectStoreNames.contains(RESTORE_JOURNAL_STORE)) {
        db.createObjectStore(RESTORE_JOURNAL_STORE);
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close();
        databasePromise = null;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      databasePromise = null;
      reject(request.error ?? new Error('Could not open IndexedDB.'));
    };
    request.onblocked = () => {
      databasePromise = null;
      reject(new Error('IndexedDB upgrade is blocked by another open tab.'));
    };
  });
  return databasePromise;
}

async function withStore<T>(
  name: DbStore,
  mode: IDBTransactionMode,
  operation: string,
  requestFor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  try {
    const db = await database();
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(name, mode);
      let result: T;
      let request: IDBRequest<T>;
      try {
        request = requestFor(transaction.objectStore(name));
      } catch (error) {
        transaction.abort();
        reject(error);
        return;
      }
      request.onsuccess = () => { result = request.result; };
      transaction.oncomplete = () => {
        dispatchStorageSaved(`IndexedDB ${operation}`);
        resolve(result);
      };
      transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error(`IndexedDB ${operation} failed.`));
      transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error(`IndexedDB ${operation} was aborted.`));
    });
  } catch (error) {
    dispatchStorageFailed(`IndexedDB ${operation}`, error);
    throw error;
  }
}

export function getRecord<T>(name: DbStore, key: IDBValidKey): Promise<T | undefined> {
  return withStore<T | undefined>(name, 'readonly', 'read', (store) => store.get(key));
}

export function getAllRecords<T>(name: DbStore): Promise<T[]> {
  return withStore<T[]>(name, 'readonly', 'read', (store) => store.getAll());
}

export function putRecord<T>(name: DbStore, key: IDBValidKey, value: T): Promise<void> {
  return withStore(name, 'readwrite', 'write', (store) => store.put(value, key)).then(() => undefined);
}

/** Insert only when absent so an interrupted legacy migration never overwrites a newer run. */
export async function putRecordIfAbsent<T>(name: DbStore, key: IDBValidKey, value: T): Promise<boolean> {
  try {
    const db = await database();
    return await new Promise<boolean>((resolve, reject) => {
      const transaction = db.transaction(name, 'readwrite');
      const store = transaction.objectStore(name);
      let inserted = false;
      const read = store.get(key);
      read.onsuccess = () => {
        if (read.result === undefined) {
          inserted = true;
          store.put(value, key);
        }
      };
      transaction.oncomplete = () => {
        dispatchStorageSaved(`IndexedDB migrate ${name}`);
        resolve(inserted);
      };
      transaction.onerror = () => reject(transaction.error ?? read.error ?? new Error('IndexedDB migration write failed.'));
      transaction.onabort = () => reject(transaction.error ?? read.error ?? new Error('IndexedDB migration write was aborted.'));
    });
  } catch (error) {
    dispatchStorageFailed(`IndexedDB migrate ${name}`, error);
    throw error;
  }
}

export function deleteRecord(name: DbStore, key: IDBValidKey): Promise<void> {
  return withStore(name, 'readwrite', 'delete', (store) => store.delete(key)).then(() => undefined);
}

export function clearRecords(name: DbStore): Promise<void> {
  return withStore(name, 'readwrite', 'clear', (store) => store.clear()).then(() => undefined);
}

/**
 * Read every authoritative IndexedDB store in one coherent readonly transaction,
 * preserving exact object-store keys and surfacing any unknown object stores.
 */
export async function readAllAuthoritativeStores(): Promise<{
  dbVersion: number;
  stores: AuthoritativeStoresSnapshot;
  extraStoreNames: string[];
}> {
  const db = await database();
  const known = new Set<string>([...AUTHORITATIVE_DB_STORES, RESTORE_JOURNAL_STORE]);
  const extraStoreNames = Array.from(db.objectStoreNames).filter((name) => !known.has(name)).sort();
  const stores: AuthoritativeStoresSnapshot = {
    runs: [],
    seasons: [],
    ensembles: [],
    observations: [],
    calibrations: [],
  };
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(STORE_NAMES, 'readonly');
    for (const name of AUTHORITATIVE_DB_STORES) {
      const request = transaction.objectStore(name).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return;
        stores[name].push({ key: cursor.key, value: cursor.value });
        cursor.continue();
      };
    }
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB authoritative read failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB authoritative read was aborted.'));
  });
  return { dbVersion: db.version, stores, extraStoreNames };
}

export async function getRestoreJournal<T>(): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await database();
  return new Promise<T | undefined>((resolve, reject) => {
    const transaction = db.transaction(RESTORE_JOURNAL_STORE, 'readonly');
    const request = transaction.objectStore(RESTORE_JOURNAL_STORE).get(RESTORE_JOURNAL_KEY);
    let result: T | undefined;
    request.onsuccess = () => { result = request.result as T | undefined; };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error('Failed to read restore journal.'));
    transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Restore journal read aborted.'));
  });
}

export async function putRestoreJournal<T>(record: T): Promise<void> {
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(RESTORE_JOURNAL_STORE, 'readwrite');
    const request = transaction.objectStore(RESTORE_JOURNAL_STORE).put(record, RESTORE_JOURNAL_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error('Failed to stage restore journal.'));
    transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Restore journal write aborted.'));
  });
}

export async function deleteRestoreJournal(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await database();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(RESTORE_JOURNAL_STORE, 'readwrite');
    const request = transaction.objectStore(RESTORE_JOURNAL_STORE).delete(RESTORE_JOURNAL_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error('Failed to clear restore journal.'));
    transaction.onabort = () => reject(transaction.error ?? request.error ?? new Error('Restore journal clear aborted.'));
  });
}

/**
 * Replace every authoritative IndexedDB store and update the restore journal in
 * one single abortable readwrite transaction.
 */
export async function replaceAuthoritativeStoresAtomic<TJournal>(
  stores: AuthoritativeStoresSnapshot,
  journalRecord: TJournal | null,
  hooks?: { onBeforeJournalWrite?: (transaction: IDBTransaction) => void },
): Promise<void> {
  const db = await database();
  const scope = [...AUTHORITATIVE_DB_STORES, RESTORE_JOURNAL_STORE];
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(scope, 'readwrite');
    try {
      for (const name of AUTHORITATIVE_DB_STORES) {
        const objectStore = transaction.objectStore(name);
        objectStore.clear();
        for (const entry of stores[name]) {
          objectStore.put(entry.value, entry.key);
        }
      }
      const journalStore = transaction.objectStore(RESTORE_JOURNAL_STORE);
      if (journalRecord !== null) {
        journalStore.put(journalRecord, RESTORE_JOURNAL_KEY);
      } else {
        journalStore.delete(RESTORE_JOURNAL_KEY);
      }
      hooks?.onBeforeJournalWrite?.(transaction);
    } catch (error) {
      try { transaction.abort(); } catch { /* already aborting */ }
      reject(error);
      return;
    }
    transaction.oncomplete = () => {
      dispatchStorageSaved('IndexedDB atomic restore');
      resolve();
    };
    transaction.onerror = (event) => {
      const reqErr = (event.target as IDBRequest | null)?.error;
      reject(transaction.error ?? reqErr ?? new Error('IndexedDB atomic restore failed.'));
    };
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB atomic restore was aborted.'));
  });
}

/** Delete every IndexedDB row owned by a farm in one abortable transaction. */
export async function deleteFarmRecords(
  farmId: number,
  includeRuns: boolean,
  beforeTransaction: () => void = () => undefined,
): Promise<void> {
  const stores: DbStore[] = [
    ...(includeRuns ? ['runs' as const] : []),
    'seasons',
    'observations',
    'calibrations',
  ];
  try {
    const db = await database();
    beforeTransaction();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(stores, 'readwrite');
      for (const name of stores) {
        const request = transaction.objectStore(name).openCursor();
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const value = cursor.value as { farmId?: number };
          if (value.farmId === farmId) cursor.delete();
          cursor.continue();
        };
      }
      transaction.oncomplete = () => {
        dispatchStorageSaved('IndexedDB delete farm');
        resolve();
      };
      transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB farm deletion failed.'));
      transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB farm deletion was aborted.'));
    });
  } catch (error) {
    dispatchStorageFailed('IndexedDB delete farm', error);
    throw error;
  }
}
