import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { parseEcowitt } from '@/lib/weather/assimilation';
import type { DailyEnvironment } from '@/lib/sim/types';
import { Conditions, Nowcast } from './Conditions';
import { stationComparison } from './StationImport';

const current = {
  tempC: 18, feelsLikeC: 17, humidity: 62, windSpeedKmh: 0, precipMm: 0, uvIndex: 0,
  cloudCover: 0, soilTempC: 12, soilMoisture: 32, weatherCode: 0, weatherDesc: 'Clear',
};

it('keeps zero readings and hides absent fields and zero snow', () => {
  const html = renderToStaticMarkup(<Conditions current={{ ...current, windDirDeg: 0, snowDepthM: 0,
    soilTemp6cmC: 0, soilMoisture3to9Pct: 0, cloudCoverMid: 0, shortwaveWm2: 0 }} />);
  expect(html).toContain('From N · 0°');
  expect(html).toContain('Mid 0%');
  expect(html).toContain('0 W/m²');
  expect(html).toContain('3–9 cm');
  expect(html).not.toMatch(/Snow depth|Dew point|9–27 cm|undefined|NaN/);
});

it.each([[0.39, 'Low'], [0.4, 'Optimal'], [1.2, 'Optimal'], [1.21, 'High']] as const)(
  'labels VPD %s as %s', (vpdKPa, label) => {
    expect(renderToStaticMarkup(<Conditions current={{ ...current, vpdKPa }} />)).toContain('>' + label + '<');
  },
);

it('shows local quarter hours without a visibility row if unavailable', () => {
  const html = renderToStaticMarkup(<Nowcast points={[{ time: '2026-06-01T23:45', rainMm: 0, snowfallCm: 0,
    weatherCode: 0, windSpeedKmh: 12, precipMm: 0 }]} />);
  expect(html).toContain('23:45');
  expect(html).toContain('12 km/h');
  expect(html).not.toContain('Visibility');
});

it('shows measured differences only for matched provider days', () => {
  const readings = parseEcowitt('Date,tempf,humidity\n2026-06-01,68,55', 1);
  const tag = 'open-meteo-archive';
  const day: DailyEnvironment = {
    date: '2026-06-01', tMinC: 10, tMaxC: 20, precipMm: 0, etoMm: 1, gddBase10C: 5, rhMeanPct: 50,
    provenance: { tMinC: tag, tMaxC: tag, precipMm: tag, etoMm: tag },
  };
  expect(stationComparison([day], readings)).toEqual([['Relative humidity', '+5.0 pp']]);
  expect(stationComparison([{ ...day, provenance: { ...day.provenance, tMinC: 'default' } }], readings)).toEqual([]);
});
