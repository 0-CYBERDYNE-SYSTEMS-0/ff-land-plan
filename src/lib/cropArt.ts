import { useEffect, useSyncExternalStore } from 'react';
import type { Crop } from '@/types';
import type { CropArtCell, CropArtManifest } from './cropArtManifest';

export type CropArtStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface DecodedCropArtAtlas {
  image: CanvasImageSource;
  manifest: CropArtManifest;
  atlasUrl: string;
}

export interface CropArtSnapshot {
  status: CropArtStatus;
  manifest: CropArtManifest | null;
  atlasUrl: string | null;
  image: HTMLImageElement | null;
  decodedAtlas: DecodedCropArtAtlas | null;
  cacheKey: string;
}

const listeners = new Set<() => void>();
let loadGeneration = 0;
let stateVersion = 0;
let inFlight: Promise<void> | null = null;

let state: CropArtSnapshot = {
  status: 'idle',
  manifest: null,
  atlasUrl: null,
  image: null,
  decodedAtlas: null,
  cacheKey: 'idle#0',
};

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCropArtSnapshot(): CropArtSnapshot {
  return state;
}

export function isCropArtDisabled(): boolean {
  if (typeof window === 'undefined' || !window.location?.search) return false;
  const value = new URLSearchParams(window.location.search).get('ffart')?.toLowerCase();
  return value === 'none' || value === 'no-crops';
}

export function resolveCropArtUrl(atlasPath: string): string {
  const base = (typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL) || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  const normalizedPath = atlasPath.startsWith('/') ? atlasPath.slice(1) : atlasPath;
  return `${normalizedBase}${normalizedPath}`;
}

export function getCropArtCell(
  manifest: CropArtManifest,
  crop: Pick<Crop, 'id' | 'isCustom' | 'slug'>,
): CropArtCell | null {
  if (crop.isCustom || crop.id >= 1000 || !crop.slug) return null;
  if (!Object.prototype.hasOwnProperty.call(manifest.bySlug, crop.slug)) return null;
  return manifest.bySlug[crop.slug] ?? null;
}

export function requestCropArt(): Promise<void> {
  if (isCropArtDisabled()) return Promise.resolve();
  if (state.status !== 'idle') return inFlight ?? Promise.resolve();
  if (typeof Image === 'undefined') return Promise.resolve();

  const gen = ++loadGeneration;
  state = {
    status: 'loading',
    manifest: null,
    atlasUrl: null,
    image: null,
    decodedAtlas: null,
    cacheKey: `loading#${++stateVersion}`,
  };
  emit();

  inFlight = new Promise<void>((resolve) => {
    import('./cropArtManifest')
      .then(({ CROP_ART_MANIFEST }) => {
        if (gen !== loadGeneration) {
          resolve();
          return;
        }
        const manifest = CROP_ART_MANIFEST;
        const atlasUrl = resolveCropArtUrl(manifest.atlasPath);
        const img = new Image();
        img.decoding = 'async';

        const handleReady = () => {
          if (gen !== loadGeneration) {
            resolve();
            return;
          }
          state = {
            status: 'ready',
            manifest,
            atlasUrl,
            image: img,
            decodedAtlas: { image: img, manifest, atlasUrl },
            cacheKey: `${atlasUrl}@ready#${++stateVersion}`,
          };
          inFlight = null;
          emit();
          resolve();
        };

        const handleError = () => {
          if (gen !== loadGeneration) {
            resolve();
            return;
          }
          state = {
            status: 'error',
            manifest,
            atlasUrl,
            image: null,
            decodedAtlas: null,
            cacheKey: `${atlasUrl}@error#${++stateVersion}`,
          };
          inFlight = null;
          emit();
          resolve();
        };

        img.onload = () => {
          if (gen !== loadGeneration) {
            resolve();
            return;
          }
          if (typeof img.decode === 'function') {
            img.decode().then(handleReady, handleError);
          } else {
            handleReady();
          }
        };
        img.onerror = handleError;
        img.src = atlasUrl;
      })
      .catch(() => {
        if (gen !== loadGeneration) {
          resolve();
          return;
        }
        state = {
          status: 'error',
          manifest: null,
          atlasUrl: null,
          image: null,
          decodedAtlas: null,
          cacheKey: `manifest@error#${++stateVersion}`,
        };
        inFlight = null;
        emit();
        resolve();
      });
  });

  return inFlight;
}

export function markCropArtError(): void {
  if (state.status === 'error') return;
  loadGeneration += 1;
  inFlight = null;
  state = {
    status: 'error',
    manifest: state.manifest,
    atlasUrl: state.atlasUrl,
    image: null,
    decodedAtlas: null,
    cacheKey: `${state.atlasUrl ?? 'none'}@error#${++stateVersion}`,
  };
  emit();
}

export function resetCropArtForTests(): void {
  loadGeneration += 1;
  inFlight = null;
  state = {
    status: 'idle',
    manifest: null,
    atlasUrl: null,
    image: null,
    decodedAtlas: null,
    cacheKey: `idle#${++stateVersion}`,
  };
  emit();
}

export function useCropArt(): CropArtSnapshot {
  const snapshot = useSyncExternalStore(subscribe, getCropArtSnapshot, getCropArtSnapshot);
  useEffect(() => {
    void requestCropArt();
  }, []);
  return snapshot;
}
