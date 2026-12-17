export interface BrowserLocationFix {
  lat: number;
  lng: number;
  elevationM: number | null;
  accuracyM: number | null;
}

export interface BrowserLocationOptions {
  timeoutMs?: number;
  maximumAgeMs?: number;
  enableHighAccuracy?: boolean;
  geolocation?: Pick<Geolocation, 'getCurrentPosition'> | null;
}

export interface LocationLabelParts {
  city?: string | null;
  region?: string | null;
  country?: string | null;
}

const MAX_LOCATION_LABEL_LEN = 120;

export function sanitizeLocationLabel(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.length > MAX_LOCATION_LABEL_LEN
    ? cleaned.slice(0, MAX_LOCATION_LABEL_LEN).trimEnd()
    : cleaned;
}

export function formatLocationLabel(parts: LocationLabelParts): string | null {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of [parts.city, parts.region, parts.country]) {
    const cleaned = sanitizeLocationLabel(raw);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(cleaned);
  }
  return unique.length > 0 ? sanitizeLocationLabel(unique.join(', ')) : null;
}

function mapGeolocationError(err: { code?: number; message?: string }): Error {
  switch (err.code) {
    case 1:
      return new Error('Location permission denied — enable location access in your browser or use Place search.');
    case 2:
      return new Error('Could not determine your location right now — try Place search instead.');
    case 3:
      return new Error('Location lookup timed out — try again or use Place search.');
    default:
      return new Error(err.message?.trim() || 'Could not read your browser location — try Place search.');
  }
}

export function requestBrowserLocation(options: BrowserLocationOptions = {}): Promise<BrowserLocationFix> {
  const geo = options.geolocation !== undefined
    ? options.geolocation
    : (typeof navigator !== 'undefined' ? navigator.geolocation : null);

  if (!geo || typeof geo.getCurrentPosition !== 'function') {
    return Promise.reject(
      new Error('Browser location is unavailable on this connection — try Place search instead.'),
    );
  }

  return new Promise<BrowserLocationFix>((resolve, reject) => {
    geo.getCurrentPosition(
      (position) => {
        const { latitude, longitude, altitude, accuracy } = position.coords;
        if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
          reject(new Error('Browser returned invalid coordinates — try Place search instead.'));
          return;
        }
        resolve({
          lat: Number(latitude.toFixed(4)),
          lng: Number(longitude.toFixed(4)),
          elevationM: typeof altitude === 'number' && Number.isFinite(altitude) ? Math.round(altitude) : null,
          accuracyM: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? Math.round(accuracy) : null,
        });
      },
      (err) => {
        reject(mapGeolocationError(err));
      },
      {
        enableHighAccuracy: options.enableHighAccuracy ?? false,
        timeout: options.timeoutMs ?? 10_000,
        maximumAge: options.maximumAgeMs ?? 60_000,
      },
    );
  });
}
