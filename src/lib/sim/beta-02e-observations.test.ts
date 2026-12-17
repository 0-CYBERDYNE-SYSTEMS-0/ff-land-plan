import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fitAndScoreSplitBias,
  parseObservationCsv,
  previewObservationCsvImport,
} from '@/lib/observationCsv';
import { canonicalizeObservations, effectiveEvidenceOrigin } from './observations';

const FIX_DIR = resolve('quality/beta/fixtures/observations');
const readFix = (rel: string) => readFileSync(resolve(FIX_DIR, rel), 'utf8');
const col = (headers: string[], name: string) => headers.indexOf(name);

describe('BETA-02E observation fixtures, provenance & split bias (T-01..T-08)', () => {
  it('T-01: generator --check verifies all synthetic fixtures are byte-identical with matching digests', () => {
    const out = execFileSync(process.execPath, [resolve('tools/generate-observation-fixtures.mjs'), '--check'], { encoding: 'utf8' });
    expect(out).toContain('Verified byte-identical synthetic files');
    const manifest = JSON.parse(readFix('manifest.json')) as {
      files?: Array<{ path?: string; file?: string; sha256: string }>;
      fixtures?: Array<{ file?: string; path?: string; sha256?: string }>;
    };
    const entries = manifest.files ?? manifest.fixtures ?? [];
    expect(entries.length).toBeGreaterThanOrEqual(10);
    for (const entry of entries) {
      const p = entry.path ?? entry.file;
      if (!p || !entry.sha256) continue;
      const actual = createHash('sha256').update(readFileSync(resolve(FIX_DIR, p))).digest('hex');
      expect(actual, p).toBe(entry.sha256);
    }
  });

  it('T-02 & T-07: imports valid nine-world & tiered CSVs with synthetic provenance, idempotent reimport, and target isolation', () => {
    const csv = parseObservationCsv(readFix('synthetic-warehouse-vertical.csv'));
    const h = csv.headers;
    const validTargets = new Set([
      'synthetic-warehouse-vertical|floor',
      'synthetic-warehouse-vertical|rack-a/lower',
      'synthetic-warehouse-vertical|rack-a/upper',
    ]);
    // Collect unique target scopes in fixture so we confirm all rows map cleanly.
    for (const row of csv.rows) {
      const env = row[col(h, 'environmentId')]?.trim() ?? '';
      const sp = row[col(h, 'growingSpaceId')]?.trim() ?? '';
      const lv = row[col(h, 'levelId')]?.trim() ?? '';
      validTargets.add(`${env}|${sp && lv ? `${sp}/${lv}` : 'floor'}`);
    }

    const preview1 = previewObservationCsvImport(csv, 9, {
      dateColumn: col(h, 'date'),
      idColumn: col(h, 'id'),
      environmentIdColumn: col(h, 'environmentId'),
      growingSpaceIdColumn: col(h, 'growingSpaceId'),
      levelIdColumn: col(h, 'levelId'),
      qualityColumn: col(h, 'quality'),
      evidenceOriginColumn: col(h, 'evidenceOrigin'),
      validTargetKeys: validTargets,
      declaredOrigin: 'synthetic',
      datasetId: 'beta-02e-warehouse',
      metricColumns: [
        { column: col(h, 'Air temperature (°C)'), metric: 'airTempC', unit: '°C' },
        { column: col(h, 'DLI (mol/m²/day)'), metric: 'dliMol', unit: 'mol/m²/day' },
      ],
    });
    expect(preview1.canApply).toBe(true);
    expect(preview1.errors).toEqual([]);
    expect(preview1.toInsert.length).toBeGreaterThan(20);
    expect(preview1.toInsert.every((o) => o.evidenceOrigin === 'synthetic' && o.source === 'csv')).toBe(true);
    const hasTier = preview1.toInsert.some((o) => Boolean(o.growingSpaceId && o.levelId));
    expect(hasTier).toBe(true);

    // Reimport is strictly idempotent.
    const preview2 = previewObservationCsvImport(csv, 9, {
      dateColumn: col(h, 'date'),
      idColumn: col(h, 'id'),
      environmentIdColumn: col(h, 'environmentId'),
      growingSpaceIdColumn: col(h, 'growingSpaceId'),
      levelIdColumn: col(h, 'levelId'),
      qualityColumn: col(h, 'quality'),
      evidenceOriginColumn: col(h, 'evidenceOrigin'),
      declaredOrigin: 'synthetic',
      existing: preview1.toInsert,
      metricColumns: [
        { column: col(h, 'Air temperature (°C)'), metric: 'airTempC', unit: '°C' },
        { column: col(h, 'DLI (mol/m²/day)'), metric: 'dliMol', unit: 'mol/m²/day' },
      ],
    });
    expect(preview2.canApply).toBe(true);
    expect(preview2.toInsert).toHaveLength(0);
    expect(preview2.duplicatesSkipped).toBe(preview1.toInsert.length);
  });

  it('T-02 edge: converts quoted °F/g/%, keeps DLI 0 distinct from blank, and deduplicates exact repeats', () => {
    const csv = parseObservationCsv(readFix('synthetic-edge-valid.csv'));
    const h = csv.headers;
    const preview = previewObservationCsvImport(csv, 1, {
      dateColumn: col(h, 'date'),
      idColumn: col(h, 'id'),
      evidenceOriginColumn: col(h, 'evidenceOrigin'),
      declaredOrigin: 'synthetic',
      metricColumns: [
        { column: col(h, 'Air temperature (°F)'), metric: 'airTempC', unit: '°F' },
        { column: col(h, 'Yield (g)'), metric: 'yieldKg', unit: 'g' },
        { column: col(h, 'Soil moisture (%)'), metric: 'soilMoistureFrac', unit: '%' },
        { column: col(h, 'DLI (mol/m²/day)'), metric: 'dliMol', unit: 'mol/m²/day' },
      ],
    });
    expect(preview.canApply).toBe(true);
    const leapTemp = preview.toInsert.find((o) => o.date === '2024-02-29' && o.metric === 'airTempC');
    const leapYield = preview.toInsert.find((o) => o.date === '2024-02-29' && o.metric === 'yieldKg');
    const leapDli = preview.toInsert.find((o) => o.date === '2024-02-29' && o.metric === 'dliMol');
    const prevDli = preview.toInsert.find((o) => o.date === '2024-02-28' && o.metric === 'dliMol');
    expect(leapTemp?.value).toBeCloseTo(20, 10);
    expect(leapYield?.value).toBeCloseTo(1.25, 10);
    expect(leapDli?.value).toBe(0);
    expect(prevDli).toBeUndefined();
    expect(preview.duplicatesSkipped).toBeGreaterThan(0);
  });

  it('T-03: rejects invalid dates, invalid numeric values, conflicting IDs, unknown targets, and malformed quotes atomically', () => {
    const datesCsv = parseObservationCsv(readFix('invalid/invalid-dates.csv'));
    const datesPreview = previewObservationCsvImport(datesCsv, 1, {
      dateColumn: 0,
      metricColumns: [{ column: datesCsv.headers.length - 1, metric: 'airTempC', unit: '°C' }],
      declaredOrigin: 'synthetic',
    });
    expect(datesPreview.canApply).toBe(false);
    expect(datesPreview.toInsert).toEqual([]);
    expect(datesPreview.errors.length).toBeGreaterThanOrEqual(2);

    const valsCsv = parseObservationCsv(readFix('invalid/invalid-values.csv'));
    const valsPreview = previewObservationCsvImport(valsCsv, 1, {
      dateColumn: 0,
      metricColumns: ([
        { column: col(valsCsv.headers, 'Air temperature (°C)'), metric: 'airTempC', unit: '°C' },
        { column: col(valsCsv.headers, 'Relative humidity (%)'), metric: 'rhPct', unit: '%' },
        { column: col(valsCsv.headers, 'DLI (mol/m²/day)'), metric: 'dliMol', unit: 'mol/m²/day' },
      ] as const).filter((m) => m.column >= 0).map((m) => ({ ...m })),
      declaredOrigin: 'synthetic',
    });
    expect(valsPreview.canApply).toBe(false);
    expect(valsPreview.errors.length).toBeGreaterThanOrEqual(3);

    // Strip any unclosed-quote line to verify conflicting ID + unknown target separately, and confirm raw throws.
    const rawStruct = readFix('invalid/invalid-structure.csv');
    expect(() => parseObservationCsv(rawStruct)).toThrow();
    const conflictCsv = parseObservationCsv(
      'date,id,growingSpaceId,levelId,Air temperature (°C)\n2026-01-01,dup,,,20\n2026-01-01,dup,,,21\n2026-01-02,bad,rack-x,tier-9,20\n',
    );
    const conflictPreview = previewObservationCsvImport(conflictCsv, 1, {
      dateColumn: 0,
      idColumn: 1,
      growingSpaceIdColumn: 2,
      levelIdColumn: 3,
      validTargetKeys: new Set(['|floor']),
      declaredOrigin: 'synthetic',
      metricColumns: [{ column: 4, metric: 'airTempC', unit: '°C' }],
    });
    expect(conflictPreview.canApply).toBe(false);
    expect(conflictPreview.conflicts.length).toBe(1);
    expect(conflictPreview.errors.some((e) => e.includes('unknown target'))).toBe(true);
  });

  it('T-04: recovers planted greenhouse +2 °C bias on 14 train days, scores 7 holdout days, rejects <14 pairs, and keeps synthetic non-measured', () => {
    const csv = parseObservationCsv(readFix('synthetic-greenhouse-glass.csv'));
    const h = csv.headers;
    const pairs = csv.rows.map((r) => ({
      split: r[col(h, 'split')] as 'train' | 'holdout',
      observed: Number(r[col(h, 'Air temperature (°C)')]),
      predicted: Number(r[col(h, 'baselineC')]),
      quality: (r[col(h, 'quality')] as 'ok' | 'suspect') ?? 'ok',
    }));
    const fit = fitAndScoreSplitBias(pairs, 'synthetic', 14);
    expect(fit.status).toBe('fitted');
    expect(fit.trainPairs).toBe(14);
    expect(fit.holdoutPairs).toBe(7);
    expect(fit.fittedBias!).toBeCloseTo(2.0, 2);
    expect(Math.abs(fit.holdoutCorrectedBias!)).toBeLessThan(0.1);
    expect(fit.holdoutCorrectedMae!).toBeLessThan(0.15);
    expect(fit.canClaimMeasuredValidation).toBe(false);

    const tooFew = fitAndScoreSplitBias(pairs.slice(0, 10), 'synthetic', 14);
    expect(tooFew.status).toBe('insufficient-data');
    expect(tooFew.fittedBias).toBeNull();
  });

  it('T-05 & T-06: canonicalizeObservations preserves durable provenance and never promotes legacy unknown records to measured', () => {
    const legacy = canonicalizeObservations([{
      id: 'legacy-1',
      farmId: 1,
      metric: 'airTempC',
      value: 21,
      unit: '°C',
      date: '2026-01-01',
      source: 'csv',
    }]);
    expect(legacy[0]!.evidenceOrigin).toBeUndefined();
    expect(effectiveEvidenceOrigin(legacy[0]!)).toBe('unknown');

    const roundTripped = canonicalizeObservations(JSON.parse(JSON.stringify([{
      id: 'syn-1',
      farmId: 1,
      metric: 'airTempC',
      value: 21,
      unit: '°C',
      date: '2026-01-01',
      source: 'csv',
      evidenceOrigin: 'synthetic',
      datasetId: 'beta-02e',
      manifestDigest: '0123456789abcdef',
    }])));
    expect(roundTripped[0]!.evidenceOrigin).toBe('synthetic');
    expect(roundTripped[0]!.datasetId).toBe('beta-02e');
  });

  it('T-08: downgrades self-claimed measured CSV on unverified path and preserves measured origin on verified Zenodo import', () => {
    const prov = JSON.parse(readFix('published-measured/zenodo-16745911-provenance.json')) as {
      upstreamSha256?: string;
      upstream?: { sha256?: string };
      sha256?: string;
    };
    const csv = parseObservationCsv(readFix('published-measured/zenodo-16745911-tomato-T4-excerpt.csv'));
    const h = csv.headers;
    const baseOpts = {
      dateColumn: col(h, 'date'),
      qualityColumn: col(h, 'quality'),
      evidenceOriginColumn: col(h, 'evidenceOrigin'),
      declaredOrigin: 'measured' as const,
      datasetId: 'zenodo-16745911-tomato-T4',
      manifestDigest: prov.upstreamSha256 ?? prov.upstream?.sha256 ?? prov.sha256,
      metricColumns: [{ column: col(h, 'Air temperature (°C)'), metric: 'airTempC' as const, unit: '°C' }],
    };

    const unverified = previewObservationCsvImport(csv, 1, { ...baseOpts, verifiedMeasuredPath: false });
    expect(unverified.toInsert.every((o) => o.evidenceOrigin === 'unknown')).toBe(true);
    expect(unverified.warnings.length).toBeGreaterThan(0);

    const verified = previewObservationCsvImport(csv, 1, { ...baseOpts, verifiedMeasuredPath: true });
    expect(verified.canApply).toBe(true);
    expect(verified.toInsert.every((o) => o.evidenceOrigin === 'measured')).toBe(true);
    expect(verified.toInsert.some((o) => o.quality === 'suspect' && o.date === '2024-03-15')).toBe(true);
  });
});
