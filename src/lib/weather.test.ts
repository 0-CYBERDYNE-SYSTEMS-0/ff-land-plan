import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() { return this.values.size; }
  clear() { this.values.clear(); }
  getItem(key: string) { return this.values.get(key) ?? null; }
  key(index: number) { return [...this.values.keys()][index] ?? null; }
  removeItem(key: string) { this.values.delete(key); }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
}

const payload = {
  current: {
    time: '2026-06-01T12:00',
    temperature_2m: 21.5,
    apparent_temperature: 20,
    relative_humidity_2m: 62,
    wind_speed_10m: 8,
    precipitation: 0,
    cloud_cover: 35,
    weather_code: 2,
  },
  hourly: {
    time: ['2026-06-01T12:00'],
    temperature_2m: [21.5],
    relative_humidity_2m: [62],
    soil_temperature_0cm: [16],
    soil_moisture_0_to_1cm: [0.25],
    uv_index: [3],
  },
  daily: {
    time: Array.from({ length: 8 }, (_, i) => `2026-06-0${i + 1}`),
    temperature_2m_max: Array.from({ length: 8 }, (_, i) => 24 + i),
    temperature_2m_min: Array.from({ length: 8 }, (_, i) => 12 + i),
    precipitation_sum: Array.from({ length: 8 }, (_, i) => i),
    weather_code: Array.from({ length: 8 }, () => 2),
  },
};

let storage: MemoryStorage;

beforeEach(() => {
  storage = new MemoryStorage();
  vi.stubGlobal('localStorage', storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function fetcher() {
  return (await import('./weather')).fetchFarmWeather;
}

describe('weather last-good cache', () => {
  it('serves the last good response after Open-Meteo rate-limits with 429', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => payload })
      .mockResolvedValueOnce({ ok: false, status: 429 });
    vi.stubGlobal('fetch', fetchMock);
    const fetchFarmWeather = await fetcher();

    const fresh = await fetchFarmWeather(45.5231, -122.6765);
    const cached = await fetchFarmWeather(45.5231, -122.6765);

    expect(fresh.weather.cached).toBe(false);
    expect(cached.weather.cached).toBe(true);
    expect(cached.weather.current.tempC).toBe(21.5);
    expect(cached.forecast).toHaveLength(7);
    expect(storage.getItem('ff-pro:weather:45.52,-122.68')).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('serves the last good response after an offline network failure, but surfaces uncached failure', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => payload })
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetchMock);
    let fetchFarmWeather = await fetcher();

    await fetchFarmWeather(45.5231, -122.6765);
    const cached = await fetchFarmWeather(45.5231, -122.6765);
    expect(cached.weather.cached).toBe(true);

    vi.resetModules();
    const uncachedFetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', uncachedFetchMock);
    storage.clear();
    fetchFarmWeather = await fetcher();
    await expect(fetchFarmWeather(45.5231, -122.6765)).rejects.toThrow('Failed to fetch');
  });
});

it('aligns extended fields and limits the nowcast to six hours in one request', async () => {
  const time = Array.from({ length: 27 }, (_, i) => new Date(Date.UTC(2026, 5, 1, 11, 45 + i * 15)).toISOString().slice(0, 16));
  const zeros = time.map(() => 0);
  const fetchMock = vi.fn(async (_url: URL) => Response.json({
    current: { ...payload.current, wind_direction_10m: 0, is_day: 0, surface_pressure: 998, wind_gusts_10m: 44 },
    hourly: { ...payload.hourly, visibility: [240], vapour_pressure_deficit: [1.2], cloud_cover_mid: [0],
      soil_moisture_3_to_9cm: [0.3], soil_moisture_9_to_27cm: [null] },
    daily: { ...payload.daily, wind_gusts_10m_max: [2, 75], sunrise: ['yesterday', 'today'] },
    minutely_15: { time, precipitation: zeros, rain: zeros, snowfall: zeros, wind_speed_10m: zeros, weather_code: zeros },
  }));
  vi.stubGlobal('fetch', fetchMock);
  const { weather, forecast } = await (await fetcher())(42, -120);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const params = fetchMock.mock.calls[0][0].searchParams;
  expect(params.get('hourly')).toContain('soil_temperature_18cm');
  expect(params.get('forecast_minutely_15')).toBe('24');
  expect(weather.current).toMatchObject({ windDirDeg: 0, isDay: false, pressureHpa: 998, windGustsKmh: 44,
    visibilityM: 240, vpdKPa: 1.2, cloudCoverMid: 0, soilMoisture3to9Pct: 60 });
  expect(weather.current.soilMoisture9to27Pct).toBeUndefined();
  expect(weather.nowcast15m).toHaveLength(24);
  expect(weather.nowcast15m?.[0].time).toBe(time[1]);
  expect(forecast[0]).toMatchObject({ windGustsMaxKmh: 75, sunrise: 'today' });
});

it('uses inclusive wind thresholds and gives hail its own stable alert', async () => {
  const { deriveAlerts } = await import('./weather');
  const days = [95, 96, 99, 99].map((weatherCode, i) => ({
    date: payload.daily.time[i], weatherCode, minTempC: 12, maxTempC: 20, precipMm: 1,
    windSpeedMaxKmh: [49, 50, 40, 80][i], windGustsMaxKmh: i === 2 ? 75 : undefined,
  }));
  const alerts = deriveAlerts(2, days, () => false);
  expect(alerts.filter(a => a.alertType === 'wind').map(a => a.severity)).toEqual(['warning', 'critical']);
  expect(alerts.filter(a => a.alertType === 'storm')).toHaveLength(3);
  expect(alerts.filter(a => a.alertType === 'hail')).toHaveLength(2);
  expect(new Set(alerts.map(a => a.id)).size).toBe(7);
  expect(deriveAlerts(2, days, id => id === alerts[0].id)[0].isRead).toBe(true);
});
