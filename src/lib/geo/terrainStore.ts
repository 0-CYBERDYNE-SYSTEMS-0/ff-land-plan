import type {
  AerialSource,
  EarthworkPlanState,
  LandscapeFeatureSet,
  TerrainSource,
} from './landTypes';

// Refetchable IndexedDB cache (`ff-pro-terrain`, schema v1) with automatic
// in-memory Map fallback for Node/Vitest and blocked-IDB browsers.

const TERRAIN_DB_NAME = 'ff-pro-terrain';
const TERRAIN_DB_VERSION = 1;
const TERRAIN_STORE_NAME = 'terrain';

const STALE_COORD_TOLERANCE_DEG = 0.0001;
const STALE_SIZE_TOLERANCE_M = 0.5;

export const TERRAIN_UPDATED_EVENT = 'ff-terrain-updated';

export interface TerrainGeoref {
  epsg: number; // e.g. 32610
  utmZone: number;
  hemisphere: 'N' | 'S';
  originLat: number;
  originLng: number;
  originEasting: number;
  originNorthing: number;
  widthM: number;
  heightM: number;
  xStepM: number;
  yStepM: number;
}

export interface StoredTerrain {
  version: 1;
  farmId: number;
  source: TerrainSource;
  aerialSource?: AerialSource;
  fetchedAt: string;
  georef: TerrainGeoref;
  width: number;
  height: number;
  /** Row-major (row 0 = north), absolute meters (NAVD88/3DEP or Copernicus DEM), NaN for nodata. */
  heights: Float32Array;
  minElevationM: number;
  maxElevationM: number;
  nodataCount: number;
  resolutionWarning: 'small-plot' | null;
  features?: LandscapeFeatureSet | null;
  earthworks?: EarthworkPlanState | null;
  hydrology: {
    slopeDeg: Float32Array;
    aspectDeg: Float32Array;
    flowAreaM2: Float32Array;
    twi: Float32Array;
    twiPct: Float32Array;
    pondingDepthM: Float32Array;
    relElev01: Float32Array;
    seepScore: Float32Array | null;
    maxSlopeDeg: number;
    maxPondingM: number;
    maxFlowAreaM2: number;
  };
}

const memoryTerrain = new Map<string, StoredTerrain>();
let terrainDbPromise: Promise<IDBDatabase> | null = null;

const terrainKey = (farmId: number): string => `farm:${farmId}`;

function openTerrainDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (terrainDbPromise) {
    return terrainDbPromise.catch(() => null);
  }
  terrainDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    try {
      const request = indexedDB.open(TERRAIN_DB_NAME, TERRAIN_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(TERRAIN_STORE_NAME)) {
          db.createObjectStore(TERRAIN_STORE_NAME);
        }
      };
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          terrainDbPromise = null;
        };
        resolve(request.result);
      };
      request.onerror = () => {
        terrainDbPromise = null;
        reject(request.error ?? new Error('Could not open terrain IndexedDB.'));
      };
      request.onblocked = () => {
        terrainDbPromise = null;
        reject(new Error('Terrain IndexedDB upgrade is blocked.'));
      };
    } catch (error) {
      terrainDbPromise = null;
      reject(error);
    }
  });
  return terrainDbPromise.catch(() => null);
}

function dispatchTerrainUpdated(farmId: number): void {
  if (
    typeof window !== 'undefined' &&
    typeof CustomEvent !== 'undefined' &&
    typeof window.dispatchEvent === 'function'
  ) {
    window.dispatchEvent(new CustomEvent(TERRAIN_UPDATED_EVENT, { detail: { farmId } }));
  }
}

export async function saveTerrain(record: StoredTerrain): Promise<void> {
  const key = terrainKey(record.farmId);
  const db = await openTerrainDb();
  if (!db) {
    memoryTerrain.set(key, record);
    dispatchTerrainUpdated(record.farmId);
    return;
  }
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TERRAIN_STORE_NAME, 'readwrite');
      tx.objectStore(TERRAIN_STORE_NAME).put(record, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed writing terrain record.'));
      tx.onabort = () => reject(tx.error ?? new Error('Aborted writing terrain record.'));
    });
    memoryTerrain.delete(key);
  } catch {
    memoryTerrain.set(key, record);
  }
  dispatchTerrainUpdated(record.farmId);
}

export async function loadTerrain(farmId: number): Promise<StoredTerrain | null> {
  const key = terrainKey(farmId);
  const db = await openTerrainDb();
  if (!db) {
    return memoryTerrain.get(key) ?? null;
  }
  try {
    return await new Promise<StoredTerrain | null>((resolve, reject) => {
      const tx = db.transaction(TERRAIN_STORE_NAME, 'readonly');
      const req = tx.objectStore(TERRAIN_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as StoredTerrain | undefined) ?? null);
      tx.onerror = () => reject(tx.error ?? req.error ?? new Error('Failed reading terrain record.'));
      tx.onabort = () => reject(tx.error ?? req.error ?? new Error('Aborted reading terrain record.'));
    });
  } catch {
    return memoryTerrain.get(key) ?? null;
  }
}

export async function deleteTerrain(farmId: number): Promise<void> {
  const key = terrainKey(farmId);
  memoryTerrain.delete(key);
  const db = await openTerrainDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(TERRAIN_STORE_NAME, 'readwrite');
        tx.objectStore(TERRAIN_STORE_NAME).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed deleting terrain record.'));
        tx.onabort = () => reject(tx.error ?? new Error('Aborted deleting terrain record.'));
      });
    } catch {
      // Fallback already cleaned up.
    }
  }
  dispatchTerrainUpdated(farmId);
}

export async function clearTerrainCache(): Promise<void> {
  memoryTerrain.clear();
  const db = await openTerrainDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TERRAIN_STORE_NAME, 'readwrite');
      tx.objectStore(TERRAIN_STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed clearing terrain cache.'));
      tx.onabort = () => reject(tx.error ?? new Error('Aborted clearing terrain cache.'));
    });
  } catch {
    // Fallback already cleared.
  }
}

export async function saveTerrainEarthworks(
  farmId: number,
  earthworks: EarthworkPlanState | null,
): Promise<StoredTerrain | null> {
  const existing = await loadTerrain(farmId);
  if (!existing) return null;
  const updated: StoredTerrain = { ...existing, earthworks };
  await saveTerrain(updated);
  return updated;
}

export async function saveTerrainFeatures(
  farmId: number,
  features: LandscapeFeatureSet | null,
): Promise<StoredTerrain | null> {
  const existing = await loadTerrain(farmId);
  if (!existing) return null;
  const updated: StoredTerrain = { ...existing, features };
  await saveTerrain(updated);
  return updated;
}

/**
 * Returns true when a cached terrain record no longer matches the farm's
 * saved origin (`> 0.0001°`) or plan footprint (`> 0.5 m`).
 */
export function isTerrainStale(
  record: StoredTerrain,
  lat: number,
  lng: number,
  widthM: number,
  heightM: number,
): boolean {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lng) ||
    !Number.isFinite(widthM) ||
    !Number.isFinite(heightM)
  ) {
    return true;
  }
  const { georef } = record;
  return (
    Math.abs(georef.originLat - lat) > STALE_COORD_TOLERANCE_DEG ||
    Math.abs(georef.originLng - lng) > STALE_COORD_TOLERANCE_DEG ||
    Math.abs(georef.widthM - widthM) > STALE_SIZE_TOLERANCE_M ||
    Math.abs(georef.heightM - heightM) > STALE_SIZE_TOLERANCE_M
  );
}
