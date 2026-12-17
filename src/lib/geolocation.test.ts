import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatLocationLabel,
  requestBrowserLocation,
  sanitizeLocationLabel,
} from './geolocation';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('geolocation helpers', () => {
  it('sanitizes and caps location labels cleanly', () => {
    expect(sanitizeLocationLabel('  Portland,   Oregon  ')).toBe('Portland, Oregon');
    expect(sanitizeLocationLabel('   ')).toBeNull();
    expect(sanitizeLocationLabel(null)).toBeNull();
    expect(sanitizeLocationLabel(123)).toBeNull();
    expect(sanitizeLocationLabel('A'.repeat(160))?.length).toBe(120);
  });

  it('formats and deduplicates place label components', () => {
    expect(
      formatLocationLabel({ city: 'Portland', region: 'Oregon', country: 'United States' }),
    ).toBe('Portland, Oregon, United States');
    expect(
      formatLocationLabel({ city: 'Singapore', region: 'singapore', country: 'Singapore' }),
    ).toBe('Singapore');
    expect(
      formatLocationLabel({ city: null, region: 'Vermont', country: 'US' }),
    ).toBe('Vermont, US');
    expect(formatLocationLabel({ city: '', region: null, country: '  ' })).toBeNull();
  });

  it('resolves rounded browser coordinates and altitude when available', async () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) => {
      ok({
        coords: {
          latitude: 45.523064,
          longitude: -122.676483,
          altitude: 15.6,
          accuracy: 24.4,
          altitudeAccuracy: null,
          heading: null,
          speed: null,
          toJSON: () => ({}),
        },
        timestamp: Date.now(),
        toJSON: () => ({}),
      });
    });

    const fix = await requestBrowserLocation({ geolocation: { getCurrentPosition } });
    expect(fix).toEqual({
      lat: 45.5231,
      lng: -122.6765,
      elevationM: 16,
      accuracyM: 24,
    });
  });

  it('handles missing altitude and maps permission, timeout, unavailable, and invalid coordinate failures', async () => {
    const nullAltGeo = {
      getCurrentPosition: (ok: PositionCallback) => {
        ok({
          coords: {
            latitude: 37.77491,
            longitude: -122.41942,
            altitude: null,
            accuracy: 100,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      },
    };
    expect(await requestBrowserLocation({ geolocation: nullAltGeo })).toEqual({
      lat: 37.7749,
      lng: -122.4194,
      elevationM: null,
      accuracyM: 100,
    });

    await expect(requestBrowserLocation({ geolocation: null })).rejects.toThrow(/unavailable/i);

    const failWithCode = (code: number) => ({
      getCurrentPosition: (_ok: PositionCallback, err?: PositionErrorCallback | null) => {
        err?.({
          code,
          message: 'raw error',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        });
      },
    });
    await expect(requestBrowserLocation({ geolocation: failWithCode(1) })).rejects.toThrow(/permission denied/i);
    await expect(requestBrowserLocation({ geolocation: failWithCode(2) })).rejects.toThrow(/could not determine/i);
    await expect(requestBrowserLocation({ geolocation: failWithCode(3) })).rejects.toThrow(/timed out/i);

    const invalidCoordsGeo = {
      getCurrentPosition: (ok: PositionCallback) => {
        ok({
          coords: {
            latitude: 95,
            longitude: -122,
            altitude: null,
            accuracy: 10,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        });
      },
    };
    await expect(requestBrowserLocation({ geolocation: invalidCoordsGeo })).rejects.toThrow(/invalid coordinates/i);
  });

  it('sanitizes and persists locationLabel through localApi across reloads', async () => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });

    const { localApi } = await import('./localApi');
    const created = await localApi.createFarm({
      name: 'GPS Test Plot',
      description: null,
      lat: 45.5231,
      lng: -122.6765,
      locationLabel: '  Portland,  Oregon  ',
      elevationM: 16,
      areHa: 0.01,
      soilType: 'loam',
      lastFrost: '04-05',
      firstFrost: '11-01',
    });
    expect(created.locationLabel).toBe('Portland, Oregon');

    const cleared = await localApi.updateFarm(created.id, { locationLabel: '   ' });
    expect(cleared.locationLabel).toBeNull();

    const updated = await localApi.updateFarm(created.id, { locationLabel: 'Bend, Oregon' });
    expect(updated.locationLabel).toBe('Bend, Oregon');

    vi.resetModules();
    const { localApi: reloadedApi } = await import('./localApi');
    expect((await reloadedApi.getFarm(created.id)).locationLabel).toBe('Bend, Oregon');
  });
});
