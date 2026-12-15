// Real weather via Open-Meteo (free, keyless, CORS-enabled).
// Trap (verified): soil temperature/moisture and UV are HOURLY-only variables —
// they are not available in `current=`. We request them hourly and read the
// array element matching `current.time` (requires `timezone=auto` so indices
// align with local time).

import type { Alert, ForecastDay, Weather, WeatherHistoryPoint } from '@/types';

const WMO_DESC: Record<number, string> = {
  0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Depositing rime fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
  56: 'Freezing drizzle', 57: 'Dense freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Heavy freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light showers', 81: 'Showers', 82: 'Violent showers',
  85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail',
};

const clampSoilMoisturePct = (volumetric: number | null | undefined): number =>
  Math.min(100, Math.max(0, Math.round((volumetric ?? 0) * 200)));

export const wmoDescription = (code: number): string => WMO_DESC[code] ?? 'Unknown';

interface OpenMeteoResponse {
  current: {
    time: string;
    temperature_2m: number;
    apparent_temperature: number;
    relative_humidity_2m: number;
    wind_speed_10m: number;
    precipitation: number;
    cloud_cover: number;
    weather_code: number;
    wind_direction_10m?: number | null;
    wind_gusts_10m?: number | null;
    dew_point_2m?: number | null;
    is_day?: number | null;
    rain?: number | null;
    showers?: number | null;
    snowfall?: number | null;
    surface_pressure?: number | null;
  };
  hourly: {
    time: string[];
    temperature_2m: number[];
    relative_humidity_2m: number[];
    soil_temperature_0cm: (number | null)[];
    soil_moisture_0_to_1cm: (number | null)[];
    uv_index: (number | null)[];
    cloud_cover_low?: (number | null)[];
    cloud_cover_mid?: (number | null)[];
    cloud_cover_high?: (number | null)[];
    visibility?: (number | null)[];
    vapour_pressure_deficit?: (number | null)[];
    wet_bulb_temperature_2m?: (number | null)[];
    snow_depth?: (number | null)[];
    freezing_level_height?: (number | null)[];
    cape?: (number | null)[];
    precipitation_probability?: (number | null)[];
    shortwave_radiation?: (number | null)[];
    direct_normal_irradiance?: (number | null)[];
    diffuse_radiation?: (number | null)[];
    et0_fao_evapotranspiration?: (number | null)[];
    soil_temperature_6cm?: (number | null)[];
    soil_temperature_18cm?: (number | null)[];
    soil_moisture_3_to_9cm?: (number | null)[];
    soil_moisture_9_to_27cm?: (number | null)[];
    precipitation?: (number | null)[];
    wind_speed_10m?: (number | null)[];
  };
  minutely_15?: {
    time?: string[];
    precipitation?: (number | null)[];
    rain?: (number | null)[];
    snowfall?: (number | null)[];
    weather_code?: (number | null)[];
    wind_speed_10m?: (number | null)[];
    wind_gusts_10m?: (number | null)[];
    visibility?: (number | null)[];
    shortwave_radiation?: (number | null)[];
  };
  daily: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    precipitation_sum: number[];
    weather_code: number[];
    precipitation_probability_max?: (number | null)[];
    wind_speed_10m_max?: (number | null)[];
    wind_gusts_10m_max?: (number | null)[];
    wind_direction_10m_dominant?: (number | null)[];
    shortwave_radiation_sum?: (number | null)[];
    et0_fao_evapotranspiration?: (number | null)[];
    snowfall_sum?: (number | null)[];
    uv_index_max?: (number | null)[];
    sunrise?: (string | null)[];
    sunset?: (string | null)[];
  };
}

export interface FarmWeather {
  weather: Weather;
  forecast: ForecastDay[];
  history: WeatherHistoryPoint[];
}

const lastGoodKey = (lat: number, lng: number) =>
  `ff-pro:weather:${lat.toFixed(2)},${lng.toFixed(2)}`;

function readLastGood(lat: number, lng: number): FarmWeather | null {
  try {
    const raw = localStorage.getItem(lastGoodKey(lat, lng));
    return raw ? (JSON.parse(raw) as FarmWeather) : null;
  } catch {
    return null;
  }
}

function writeLastGood(lat: number, lng: number, data: FarmWeather) {
  try {
    localStorage.setItem(lastGoodKey(lat, lng), JSON.stringify(data));
  } catch {
    // quota — last-good cache is best-effort
  }
}

export async function fetchFarmWeather(this: void | { fetchImpl: typeof fetch }, lat: number, lng: number): Promise<FarmWeather> {
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', String(lat));
  url.searchParams.set('longitude', String(lng));
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,precipitation,cloud_cover,weather_code,wind_direction_10m,wind_gusts_10m,dew_point_2m,is_day,rain,showers,snowfall,surface_pressure',
  );
  url.searchParams.set(
    'hourly',
    'temperature_2m,relative_humidity_2m,soil_temperature_0cm,soil_moisture_0_to_1cm,uv_index,cloud_cover_low,cloud_cover_mid,cloud_cover_high,visibility,vapour_pressure_deficit,wet_bulb_temperature_2m,snow_depth,freezing_level_height,cape,precipitation_probability,shortwave_radiation,direct_normal_irradiance,diffuse_radiation,et0_fao_evapotranspiration,soil_temperature_6cm,soil_temperature_18cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm,precipitation,wind_speed_10m',
  );
  url.searchParams.set(
    'daily',
    'temperature_2m_max,temperature_2m_min,precipitation_sum,weather_code,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant,shortwave_radiation_sum,et0_fao_evapotranspiration,snowfall_sum,uv_index_max,sunrise,sunset',
  );
  url.searchParams.set('minutely_15', 'precipitation,rain,snowfall,weather_code,wind_speed_10m,wind_gusts_10m,visibility,shortwave_radiation');
  url.searchParams.set('forecast_minutely_15', '24');
  url.searchParams.set('past_days', '1');
  url.searchParams.set('forecast_days', '7');
  url.searchParams.set('timezone', 'auto');

  let json: OpenMeteoResponse;
  try {
    const res = import.meta.env.SSR && this?.fetchImpl ? await this.fetchImpl(url) : await fetch(url);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    json = (await res.json()) as OpenMeteoResponse;
  } catch (err) {
    if (import.meta.env.SSR && this?.fetchImpl) throw err;
    const cached = readLastGood(lat, lng);
    if (cached) {
      return { ...cached, weather: { ...cached.weather, cached: true } };
    }
    throw err instanceof Error ? err : new Error('Weather fetch failed');
  }

  const { current, hourly, daily } = json;
  // Locate the current hour in the hourly arrays ("2026-06-11T14:23" → "2026-06-11T14:00").
  const hourIso = `${current.time.slice(0, 13)}:00`;
  let idx = hourly.time.indexOf(hourIso);
  if (idx === -1) idx = Math.max(0, hourly.time.length - 1);

  const weather: Weather = {
    current: {
      tempC: current.temperature_2m,
      feelsLikeC: current.apparent_temperature,
      humidity: current.relative_humidity_2m,
      windSpeedKmh: current.wind_speed_10m,
      precipMm: current.precipitation,
      uvIndex: hourly.uv_index[idx] ?? 0,
      cloudCover: current.cloud_cover,
      soilTempC: hourly.soil_temperature_0cm[idx] ?? current.temperature_2m,
      // Open-Meteo soil moisture is volumetric m³/m³ (~0–0.5+); express as clamped 0–100%.
      soilMoisture: clampSoilMoisturePct(hourly.soil_moisture_0_to_1cm[idx]),
      weatherCode: current.weather_code,
      weatherDesc: wmoDescription(current.weather_code),
      provider: 'open-meteo',
      cloudCoverLow: hourly.cloud_cover_low?.[idx] ?? undefined,
      cloudCoverMid: hourly.cloud_cover_mid?.[idx] ?? undefined,
      cloudCoverHigh: hourly.cloud_cover_high?.[idx] ?? undefined,
      visibilityM: hourly.visibility?.[idx] ?? undefined,
      vpdKPa: hourly.vapour_pressure_deficit?.[idx] ?? undefined,
      wetBulbC: hourly.wet_bulb_temperature_2m?.[idx] ?? undefined,
      snowDepthM: hourly.snow_depth?.[idx] ?? undefined,
      freezingLevelM: hourly.freezing_level_height?.[idx] ?? undefined,
      capeJkg: hourly.cape?.[idx] ?? undefined,
      precipProbPct: hourly.precipitation_probability?.[idx] ?? undefined,
      shortwaveWm2: hourly.shortwave_radiation?.[idx] ?? undefined,
      directNormalWm2: hourly.direct_normal_irradiance?.[idx] ?? undefined,
      diffuseWm2: hourly.diffuse_radiation?.[idx] ?? undefined,
      et0Mm: hourly.et0_fao_evapotranspiration?.[idx] ?? undefined,
      soilTemp6cmC: hourly.soil_temperature_6cm?.[idx] ?? undefined,
      soilTemp18cmC: hourly.soil_temperature_18cm?.[idx] ?? undefined,
      soilMoisture3to9Pct: hourly.soil_moisture_3_to_9cm?.[idx] == null ? undefined : clampSoilMoisturePct(hourly.soil_moisture_3_to_9cm?.[idx]),
      soilMoisture9to27Pct: hourly.soil_moisture_9_to_27cm?.[idx] == null ? undefined : clampSoilMoisturePct(hourly.soil_moisture_9_to_27cm?.[idx]),
      windDirDeg: current.wind_direction_10m ?? undefined,
      windGustsKmh: current.wind_gusts_10m ?? undefined,
      dewPointC: current.dew_point_2m ?? undefined,
      isDay: current.is_day == null ? undefined : current.is_day === 1,
      rainMm: current.rain ?? undefined,
      showersMm: current.showers ?? undefined,
      snowfallCm: current.snowfall ?? undefined,
      pressureHpa: current.surface_pressure ?? undefined,
    },
    provider: 'open-meteo',
    cached: false,
    timestamp: new Date().toISOString(),
  };

  const quarter = json.minutely_15;
  if (quarter?.time) {
    const end = Date.parse(current.time + 'Z') + 6 * 3600_000;
    weather.nowcast15m = quarter.time.flatMap((time, i) => {
      if (time < current.time || Date.parse(time + 'Z') >= end) return [];
      const precipMm = quarter.precipitation?.[i];
      const rainMm = quarter.rain?.[i];
      const snowfallCm = quarter.snowfall?.[i];
      const weatherCode = quarter.weather_code?.[i];
      const windSpeedKmh = quarter.wind_speed_10m?.[i];
      if (precipMm == null || rainMm == null || snowfallCm == null || weatherCode == null || windSpeedKmh == null) return [];
      return [{
        time, precipMm, rainMm, snowfallCm, weatherCode, windSpeedKmh,
        windGustsKmh: quarter.wind_gusts_10m?.[i] ?? undefined,
        visibilityM: quarter.visibility?.[i] ?? undefined,
        shortwaveWm2: quarter.shortwave_radiation?.[i] ?? undefined,
      }];
    }).slice(0, 24);
  }

  // Forecast: skip the past day (index 0), keep the next 7.
  const forecast: ForecastDay[] = daily.time
    .map((date, i) => ({
      date,
      maxTempC: daily.temperature_2m_max[i],
      minTempC: daily.temperature_2m_min[i],
      precipMm: daily.precipitation_sum[i],
      weatherCode: daily.weather_code[i],
      precipProbMaxPct: daily.precipitation_probability_max?.[i] ?? undefined,
      windSpeedMaxKmh: daily.wind_speed_10m_max?.[i] ?? undefined,
      windGustsMaxKmh: daily.wind_gusts_10m_max?.[i] ?? undefined,
      windDirDominantDeg: daily.wind_direction_10m_dominant?.[i] ?? undefined,
      shortwaveMJm2: daily.shortwave_radiation_sum?.[i] ?? undefined,
      et0Mm: daily.et0_fao_evapotranspiration?.[i] ?? undefined,
      snowfallCm: daily.snowfall_sum?.[i] ?? undefined,
      uvIndexMax: daily.uv_index_max?.[i] ?? undefined,
      sunrise: daily.sunrise?.[i] ?? undefined,
      sunset: daily.sunset?.[i] ?? undefined,
    }))
    .slice(1);

  // History: the trailing 24 completed hours.
  const history: WeatherHistoryPoint[] = [];
  for (let i = Math.max(0, idx - 24); i < idx; i++) {
    history.push({
      time: hourly.time[i],
      windSpeedKmh: hourly.wind_speed_10m?.[i] ?? undefined,
      precipMm: hourly.precipitation?.[i] ?? undefined,
      vpdKPa: hourly.vapour_pressure_deficit?.[i] ?? undefined,
      tempC: hourly.temperature_2m[i],
      humidity: hourly.relative_humidity_2m[i],
      soilMoisture: clampSoilMoisturePct(hourly.soil_moisture_0_to_1cm[i]),
    });
  }

  const result = { weather, forecast, history };
  if (!import.meta.env.SSR || !this?.fetchImpl) writeLastGood(lat, lng, result);
  return result;
}

// --- Real alerts, derived from the live forecast ---------------------------

function hashId(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

// Alert ids are deterministic hashes of farm:type:date, so read-state can be
// persisted against the id across recomputations.
export function deriveAlerts(
  farmId: number,
  forecast: ForecastDay[],
  isRead: (id: number) => boolean,
  soilMoisturePct?: number | null,
): Alert[] {
  const alerts: Alert[] = [];
  const push = (
    alertType: Alert['alertType'],
    severity: Alert['severity'],
    message: string,
    date: string,
  ) => {
    const id = hashId(`${farmId}:${alertType}:${date}`);
    alerts.push({
      id,
      farmId,
      alertType,
      severity,
      message,
      isRead: isRead(id),
      createdAt: new Date().toISOString(),
    });
  };

  forecast.slice(0, 3).forEach((d) => {
    const wind = Math.max(d.windSpeedMaxKmh ?? 0, d.windGustsMaxKmh ?? 0);
    if (wind >= 50) {
      push('wind', wind >= 75 ? 'critical' : 'warning', `Wind up to ${Math.round(wind)} km/h on ${d.date} — secure covers and supports.`, d.date);
    }
    if (d.weatherCode >= 95) push('storm', 'warning', `Thunderstorms forecast for ${d.date}.`, d.date);
    if (d.weatherCode === 96 || d.weatherCode === 99) {
      push('hail', 'critical', `Hail risk on ${d.date} — protect exposed crops.`, d.date);
    }
    if (d.minTempC <= -2) {
      push('frost', 'critical', `Hard freeze ${d.date}: low of ${Math.round(d.minTempC)}°C — protect or harvest tender crops.`, d.date);
    } else if (d.minTempC <= 2) {
      push('frost', 'warning', `Frost risk ${d.date}: low of ${Math.round(d.minTempC)}°C — cover tender plants overnight.`, d.date);
    }
    if (d.maxTempC >= 40) {
      push('heat', 'critical', `Extreme heat ${d.date}: high of ${Math.round(d.maxTempC)}°C — shade cloth and deep watering needed.`, d.date);
    } else if (d.maxTempC >= 35) {
      push('heat', 'warning', `Heat stress ${d.date}: high of ${Math.round(d.maxTempC)}°C — water early, watch transplants.`, d.date);
    }
    if (d.precipMm >= 50) {
      push('flood', 'critical', `Very heavy rain ${d.date}: ${Math.round(d.precipMm)} mm forecast — check drainage and low beds.`, d.date);
    } else if (d.precipMm >= 25) {
      push('flood', 'warning', `Heavy rain ${d.date}: ${Math.round(d.precipMm)} mm forecast — hold off on irrigation.`, d.date);
    }
  });

  const weekPrecip = forecast.reduce((s, d) => s + d.precipMm, 0);
  // Gate on current soil moisture when we have it (audit OPS-008): with wet
  // soil the Weather page correctly says Irrigation Need "Low" — the dashboard
  // must not contradict it with "plan irrigation". Same 40% threshold as the
  // Weather indicator.
  if (
    forecast.length >= 6 &&
    weekPrecip < 5 &&
    (soilMoisturePct == null || soilMoisturePct <= 40)
  ) {
    push('drought', 'info', `Dry week ahead: only ${weekPrecip.toFixed(1)} mm of rain forecast over ${forecast.length} days — plan irrigation.`, forecast[0].date);
  }

  return alerts;
}
