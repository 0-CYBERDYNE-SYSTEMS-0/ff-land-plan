import type { ForecastDay, Weather, WeatherCurrent } from '@/types';
import { wmoDescription } from '../weather';
import { applySiteWeatherBiasToLive, type SiteWeatherBias } from './assimilation';
import { clamp, clamp01, resolveCanonicalWeatherFromLive, type CanonicalWeatherState } from './canonical';

export interface ForecastTimelineFrame {
  id: string;
  horizon: 'nowcast15m' | 'daily7d';
  label: string;
  subLabel: string;
  dateISO: string;
  timeOfDay01: number;
  current: WeatherCurrent;
  puddleFill01?: number;
}

function cloudTarget(code: number) {
  return [8, 26, 58, 90][code] ?? 96;
}

const phases = [[6, 'Dawn'], [13, 'Peak'], [19, 'Dusk']] as const;

export function buildForecastTimeline(weather: Weather | null | undefined,
  forecast: readonly ForecastDay[] | null | undefined): ForecastTimelineFrame[] {
  const frames: ForecastTimelineFrame[] = [];
  const live = weather?.current;
  const first = forecast?.[0];
  let moisture = live?.soilMoisture ?? 40;
  let snow = live?.snowDepthM ?? 0;
  let puddles = 0;

  // Carry water stores forward in chronological order, independent of the playback speed or seek direction.
  function append(horizon: ForecastTimelineFrame['horizon'], dateISO: string, clock: string, label: string,
    current: WeatherCurrent, hours: number, liquidMm: number, snowCm: number, etMm: number) {
    const meltM = Math.min(snow + snowCm / 100, Math.max(0, current.tempC) * 0.035 * hours / 24);
    snow = clamp(snow + snowCm / 100 - meltM, 0, 1.5);
    const water = liquidMm + meltM * 100;
    moisture = clamp(moisture + 1.8 * (water - etMm) - Math.max(0, moisture - 55) * (1 - Math.exp(-hours / 24)), 0, 100);
    puddles = clamp01(puddles * Math.exp(-hours / 5) + water / 10 * (0.3 + moisture / 100));
    current.soilMoisture = moisture;
    current.snowDepthM = snow;
    const timeOfDay01 = (Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))) / 1440;
    frames.push({ id: horizon + ':' + dateISO + 'T' + clock, horizon, label, subLabel: dateISO + ' ' + clock,
      dateISO, timeOfDay01, current, puddleFill01: puddles });
  }

  const points = weather?.nowcast15m?.slice(0, 24) ?? [];
  if (live) points.forEach((point, i) => {
    const date = point.time.slice(0, 10);
    const clock = point.time.slice(11, 16);
    const hour = Number(clock.slice(0, 2)) + Number(clock.slice(3)) / 60;
    const daylight = clamp01(1 - Math.abs(hour - 13) / 7);
    const mix = i / Math.max(1, points.length - 1);
    const target = first ? first.minTempC + daylight * (first.maxTempC - first.minTempC) : live.tempC;
    const tempC = live.tempC + (target - live.tempC) * mix;
    const cloudCover = live.cloudCover + (cloudTarget(point.weatherCode) - live.cloudCover) * mix;
    const humidity = clamp(live.humidity - 2 * (tempC - live.tempC) + (cloudCover - live.cloudCover) * 0.2, 1, 100);
    append('nowcast15m', date, clock, clock, {
      tempC, feelsLikeC: tempC + live.feelsLikeC - live.tempC, humidity, cloudCover,
      soilTempC: live.soilTempC, soilMoisture: moisture, uvIndex: live.uvIndex * daylight,
      weatherCode: point.weatherCode, weatherDesc: wmoDescription(point.weatherCode),
      precipMm: point.precipMm * 4, rainMm: point.rainMm * 4, snowfallCm: point.snowfallCm * 4,
      windSpeedKmh: point.windSpeedKmh, windGustsKmh: point.windGustsKmh, windDirDeg: live.windDirDeg,
      visibilityM: point.visibilityM, shortwaveWm2: point.shortwaveWm2,
    }, 0.25, Math.max(point.rainMm, point.precipMm - point.snowfallCm), point.snowfallCm, (first?.et0Mm ?? 2) / 96);
  });

  const lastNowcast = frames.at(-1);
  for (const day of (forecast ?? []).filter(d => !lastNowcast || d.date >= lastNowcast.dateISO).slice(0, 7)) {
    const mean = (day.minTempC + day.maxTempC) / 2;
    const cloudCover = cloudTarget(day.weatherCode);
    const snowCm = day.snowfallCm ?? (mean <= 0 ? day.precipMm : 0);
    const rainMm = Math.max(0, day.precipMm - snowCm);
    // Each daily sample represents a third of the day's water budget.
    for (const [hour, label] of phases) {
      if (day.date === lastNowcast?.dateISO && hour / 24 <= lastNowcast.timeOfDay01) continue;
      const tempC = hour === 6 ? day.minTempC : hour === 13 ? day.maxTempC : mean;
      const humidity = clamp((live?.humidity ?? 65) + (mean - tempC) * 2 + (day.precipMm > 0 ? 15 : 0), 1, 100);
      append('daily7d', day.date, hour === 6 ? '06:00' : hour + ':00', label, {
        tempC, feelsLikeC: tempC, humidity, cloudCover, soilMoisture: moisture, soilTempC: mean,
        uvIndex: hour === 13 ? day.uvIndexMax ?? 0 : 0, weatherCode: day.weatherCode,
        weatherDesc: wmoDescription(day.weatherCode), precipMm: day.precipMm / 24, rainMm: rainMm / 24,
        snowfallCm: snowCm / 24, precipProbPct: day.precipProbMaxPct, windDirDeg: day.windDirDominantDeg,
        windSpeedKmh: day.windSpeedMaxKmh ?? live?.windSpeedKmh ?? 0, windGustsKmh: day.windGustsMaxKmh,
      }, 8, rainMm / 3, snowCm / 3, (day.et0Mm ?? 2) / 3);
    }
  }
  return frames;
}

export function resolveForecastCanonical(frame: ForecastTimelineFrame,
  opts: { lat: number; lng: number; siteBias?: SiteWeatherBias | null }): CanonicalWeatherState {
  const state = resolveCanonicalWeatherFromLive(applySiteWeatherBiasToLive(frame.current, opts.siteBias), {
    lat: opts.lat, lng: opts.lng, dateISO: frame.dateISO, timeOfDay01: frame.timeOfDay01, source: 'forecast',
  });
  state.puddleFill01 = Math.max(state.puddleFill01, frame.puddleFill01 ?? 0);
  state.surfaceWetness01 = Math.max(state.surfaceWetness01, state.puddleFill01);
  return state;
}
