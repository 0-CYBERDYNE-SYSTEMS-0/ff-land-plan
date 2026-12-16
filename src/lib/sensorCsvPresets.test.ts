import { describe, expect, it } from 'vitest';
import { mapObservationCsv, parseObservationCsv } from './observationCsv';
import {
  computeVpdKPa,
  detectSensorCsvPreset,
  enrichObservationsWithVpd,
} from './sensorCsvPresets';

describe('sensor CSV auto-detection presets', () => {
  it('detects AC Infinity Controller 69 exports and infers °F when header lacks unit', () => {
    const csv = [
      'Time,Temperature,Relative Humidity,VPD',
      '05/04/2026 08:00 AM,76.4,58.2,1.29',
      '05/04/2026 09:00 AM,78.1,55.0,1.47',
      '05/04/2026 10:00 AM,79.5,52.8,1.62',
    ].join('\n');

    const parsed = parseObservationCsv(csv);
    const preset = detectSensorCsvPreset(parsed);
    expect(preset).not.toBeNull();
    expect(preset!.id).toBe('ac-infinity');
    expect(preset!.kind).toBe('timeseries');
    expect(preset!.inferredFahrenheit).toBe(true);
    expect(preset!.dateOrder).toBe('mdy');
    expect(preset!.metricColumns).toEqual([
      { column: 1, metric: 'airTempC', unit: '°F' },
      { column: 2, metric: 'rhPct', unit: '%' },
      { column: 3, metric: 'vpdKPa', unit: 'kPa' },
    ]);

    const mapped = mapObservationCsv(parsed, 1, {
      dateColumn: preset!.dateColumn,
      dateOrder: preset!.dateOrder,
      metricColumns: preset!.metricColumns,
    });
    expect(mapped.errors).toEqual([]);
    expect(mapped.observations).toHaveLength(9);
    expect(mapped.observations[0]!.date).toBe('2026-05-04');
    expect(mapped.observations[0]!.value).toBeCloseTo((76.4 - 32) * 5 / 9, 4);
  });

  it('detects Govee H5075/H5179 exports and maps Temperature_Fahrenheit + Relative_Humidity', () => {
    const csv = [
      'Timestamp for sample frequency every 1 min min,Temperature_Fahrenheit,Relative_Humidity',
      '2026-06-10 08:00:00,73.4,61.5',
      '2026-06-10 08:01:00,73.6,61.2',
    ].join('\n');

    const parsed = parseObservationCsv(csv);
    const preset = detectSensorCsvPreset(parsed);
    expect(preset?.id).toBe('govee');
    expect(preset?.inferredFahrenheit).toBe(false);
    expect(preset?.metricColumns).toEqual([
      { column: 1, metric: 'airTempC', unit: '°F' },
      { column: 2, metric: 'rhPct', unit: '%' },
    ]);

    const mapped = mapObservationCsv(parsed, 2, {
      dateColumn: preset!.dateColumn,
      dateOrder: preset!.dateOrder,
      metricColumns: preset!.metricColumns,
    });
    expect(mapped.errors).toEqual([]);
    expect(mapped.observations).toHaveLength(4);
    expect(mapped.observations[0]!.value).toBeCloseTo(23, 2);
  });

  it('detects SensorPush exports with Dewpoint separately from AC Infinity', () => {
    const csv = [
      'Timestamp,Temperature (°F),Humidity (%),Dewpoint (°F),VPD (kPa)',
      '2026-06-11 12:00:00,77.0,50.0,56.8,1.58',
      '2026-06-11 13:00:00,78.8,48.0,57.4,1.74',
    ].join('\n');

    const parsed = parseObservationCsv(csv);
    const preset = detectSensorCsvPreset(parsed);
    expect(preset?.id).toBe('sensorpush');
    expect(preset?.metricColumns.map((c) => c.metric)).toEqual(['airTempC', 'rhPct', 'vpdKPa']);
  });

  it('detects Inkbird exports with split Date + Time columns and Unicode ℃/℉', () => {
    const csv = [
      'Date,Time,Temperature(℃),Humidity(%)',
      '2026-06-12,08:15:00,22.5℃,64.0%',
      '2026-06-12,08:30:00,23.0℃,63.5%',
    ].join('\n');

    const parsed = parseObservationCsv(csv);
    const preset = detectSensorCsvPreset(parsed);
    expect(preset?.id).toBe('inkbird');
    expect(preset?.dateColumn).toBe(0);
    expect(preset?.timeColumn).toBe(1);
    expect(preset?.metricColumns).toEqual([
      { column: 2, metric: 'airTempC', unit: '°C' },
      { column: 3, metric: 'rhPct', unit: '%' },
    ]);

    const mapped = mapObservationCsv(parsed, 1, {
      dateColumn: preset!.dateColumn,
      timeColumn: preset!.timeColumn,
      dateOrder: preset!.dateOrder,
      metricColumns: preset!.metricColumns,
    });
    expect(mapped.errors).toEqual([]);
    expect(mapped.observations).toHaveLength(4);
    expect(mapped.observations[0]!.value).toBeCloseTo(22.5, 4);
  });

  it('detects Ecowitt multi-channel soil moisture and outdoor weather columns', () => {
    const csv = [
      'Time,Outdoor Temperature(°F),Outdoor Humidity(%),Soilmoisture1(%),Soilmoisture2(%),Soil Temp 1(°F)',
      '2026-06-13 07:00:00,68.0,70,42,38,60.8',
      '2026-06-13 08:00:00,71.6,65,41,37,62.6',
    ].join('\n');

    const parsed = parseObservationCsv(csv);
    const preset = detectSensorCsvPreset(parsed);
    expect(preset?.id).toBe('ecowitt');
    expect(preset?.metricColumns).toEqual([
      { column: 1, metric: 'airTempC', unit: '°F' },
      { column: 2, metric: 'rhPct', unit: '%' },
      { column: 3, metric: 'soilMoistureFrac', unit: '%' },
      { column: 4, metric: 'soilMoistureFrac', unit: '%' },
      { column: 5, metric: 'soilTempC', unit: '°F' },
    ]);

    const mapped = mapObservationCsv(parsed, 4, {
      dateColumn: preset!.dateColumn,
      dateOrder: preset!.dateOrder,
      metricColumns: preset!.metricColumns,
    });
    expect(mapped.errors).toEqual([]);
    expect(mapped.observations).toHaveLength(10);
    expect(mapped.observations.filter((o) => o.metric === 'soilMoistureFrac').map((o) => o.value)).toEqual([
      0.42, 0.38, 0.41, 0.37,
    ]);
  });

  it('detects Soil Test Lab reports and converts lbs/acre nutrients to approximate ppm', () => {
    const wideLab = [
      'Lab,Sample ID,Soil pH,Organic Matter (%),CEC (meq/100g),Sand (%),Silt (%),Clay (%),P (lbs/acre),K (lbs/acre),Ca (ppm),Mg (ppm)',
      'Logan Labs,Bed A,6.4,5.2,14.8,42,40,18,120,380,1850,210',
    ].join('\n');

    const parsedWide = parseObservationCsv(wideLab);
    const presetWide = detectSensorCsvPreset(parsedWide);
    expect(presetWide?.id).toBe('soil-lab');
    expect(presetWide?.kind).toBe('soil-lab');
    expect(presetWide?.soilLabSnapshot).toEqual({
      labLabel: 'Logan Labs Soil Test',
      ph: 6.4,
      organicMatterPct: 5.2,
      cecCmolKg: 14.8,
      sandPct: 42,
      siltPct: 40,
      clayPct: 18,
      pPpm: 60,
      kPpm: 190,
      caPpm: 1850,
      mgPpm: 210,
    });

    const kvLab = [
      'Analyte,Result,Unit',
      'pH,6.7,SU',
      'Organic Matter,4.1,%',
      'Phosphorus,90,lbs/acre',
      'Potassium,240,ppm',
      'Calcium,1600,ppm',
    ].join('\n');
    const presetKv = detectSensorCsvPreset(parseObservationCsv(kvLab));
    expect(presetKv?.id).toBe('soil-lab');
    expect(presetKv?.soilLabSnapshot?.ph).toBe(6.7);
    expect(presetKv?.soilLabSnapshot?.organicMatterPct).toBe(4.1);
    expect(presetKv?.soilLabSnapshot?.pPpm).toBe(45);
    expect(presetKv?.soilLabSnapshot?.kPpm).toBe(240);
  });

  it('computes Tetens VPD and enriches Temp+RH observations when VPD is absent', () => {
    expect(computeVpdKPa(25, 50)).toBeCloseTo(1.584, 3);
    expect(computeVpdKPa(20, 100)).toBe(0);

    const parsed = parseObservationCsv('Timestamp,Temperature_Celsius,Relative_Humidity\n2026-06-10 08:00:00,25,50');
    const preset = detectSensorCsvPreset(parsed)!;
    const mapped = mapObservationCsv(parsed, 1, {
      dateColumn: preset.dateColumn,
      metricColumns: preset.metricColumns,
    });
    const enriched = enrichObservationsWithVpd(mapped.observations);
    expect(enriched).toHaveLength(3);
    expect(enriched[2]).toMatchObject({
      farmId: 1,
      metric: 'vpdKPa',
      unit: 'kPa',
      date: '2026-06-10',
      source: 'csv',
    });
    expect(enriched[2]!.value).toBeCloseTo(1.584, 3);

    // Calling again does not duplicate existing VPD.
    expect(enrichObservationsWithVpd(enriched)).toHaveLength(3);
  });
});
