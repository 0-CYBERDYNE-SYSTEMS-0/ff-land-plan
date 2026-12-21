import { describe, expect, it } from 'vitest';
import {
  BETA_SUPPORT_DESTINATION,
  BETA_SUPPORT_DESTINATION_VERIFIED,
  buildDiagnosticSummary,
  formatDiagnosticText,
  sanitizeDiagnosticText,
  toCoarsePage,
} from './betaDiagnostics';

describe('betaDiagnostics allowlist and sanitization (O-04)', () => {
  it('routes beta feedback to the FarmFriend public issue tracker marked pending O-06 verification', () => {
    expect(BETA_SUPPORT_DESTINATION).toBe('https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/issues');
    expect(BETA_SUPPORT_DESTINATION_VERIFIED).toBe(false);
  });

  it('maps routes to coarse page labels without record IDs or query strings', () => {
    expect(toCoarsePage('#/')).toBe('dashboard');
    expect(toCoarsePage('#/crops')).toBe('crop-library');
    expect(toCoarsePage('#/farms/new')).toBe('farm-create');
    expect(toCoarsePage('https://example.test/ff-land-plan/?secret=1#/farms/42/map?foo=bar')).toBe('plot-designer');
    expect(toCoarsePage('#/farms/999/simulations')).toBe('simulations');
    expect(toCoarsePage('#/farms/7/weather')).toBe('weather');
    expect(toCoarsePage('#/farms/7/calendar')).toBe('calendar');
    expect(toCoarsePage('#/farms/7/monitoring')).toBe('monitoring');
    expect(toCoarsePage('#/farms/7/edit')).toBe('farm-edit');
    expect(toCoarsePage('#/unknown/path/123')).toBe('other');
  });

  it('redacts URLs, emails, coordinates, secrets, query strings, and record IDs', () => {
    const raw =
      'Failed GET https://api.open-meteo.com/v1/forecast?latitude=45.5231&longitude=-122.6765 ' +
      'at 45.5231, -122.6765 lat=45.52 for grower@example.org with Bearer abc123xyz ' +
      'api_key=sk-live-999 on /farms/42 run:42:secret';
    const sanitized = sanitizeDiagnosticText(raw, 400);
    expect(sanitized).not.toContain('open-meteo.com');
    expect(sanitized).not.toContain('45.5231');
    expect(sanitized).not.toContain('-122.6765');
    expect(sanitized).not.toContain('45.52');
    expect(sanitized).not.toContain('grower@example.org');
    expect(sanitized).not.toContain('abc123xyz');
    expect(sanitized).not.toContain('sk-live-999');
    expect(sanitized).not.toContain('/farms/42');
    expect(sanitized).not.toContain('run:42:secret');
    expect(sanitized).toContain('[redacted-url]');
    expect(sanitized).toContain('[redacted-email]');
    expect(sanitized).toContain('[redacted-coord]');
    expect(sanitized).toContain('[redacted-secret]');
    expect(sanitized).toContain('/farms/:id');
    expect(sanitized).toContain('[redacted-id]');
  });

  it('emits only allowlisted keys and ignores unexpected runtime properties', () => {
    const noisyInput = {
      severity: 'cannot-continue',
      locationPath: 'https://example.test/?ffdebug=1#/farms/17/map',
      userNote: 'Tried saving bed near 40.7128, -74.0060',
      errorCategory: 'IndexedDB write',
      errorMessage: 'Quota exceeded fetching https://secret.example.test/x?token=abc',
      viewport: { width: 390, height: 844 },
      userAgent: 'TestBrowser/1.0',
      utcTime: '2026-12-17T12:00:00.000Z',
      coordinates: { lat: 40.7128, lng: -74.006 },
      planContents: { planting: { '1,1': 1 } },
      localStorage: { 'ff-pro:v1': 'raw' },
      csvObservations: 'date,value\n2026-01-01,20',
      apiKey: 'should-never-appear',
    };

    const summary = buildDiagnosticSummary(noisyInput as Parameters<typeof buildDiagnosticSummary>[0]);
    const text = formatDiagnosticText(summary);

    expect(summary.coarsePage).toBe('plot-designer');
    expect(summary.severity).toBe('cannot-continue');
    expect(Object.keys(summary).sort()).toEqual([
      'apiMode',
      'appVersion',
      'backupFormatVersion',
      'buildUtc',
      'coarsePage',
      'errorCategory',
      'errorMessage',
      'excludedByDefault',
      'flags',
      'format',
      'idbSchemaVersion',
      'profile',
      'severity',
      'sourceSha',
      'storeSchemaVersion',
      'userAgent',
      'userNote',
      'utcTime',
      'version',
      'viewport',
    ]);
    expect('planContents' in summary).toBe(false);
    expect(text).not.toContain('40.7128');
    expect(text).not.toContain('"planting"');
    expect(text).not.toContain('ff-pro:v1');
    expect(text).not.toContain('should-never-appear');
    expect(text).not.toContain('secret.example.test');
    expect(text).not.toContain('/farms/17');
  });

  it('bounds user notes and error messages and defaults invalid severity to confusing', () => {
    const summary = buildDiagnosticSummary({
      severity: 'not-a-severity' as 'confusing',
      userNote: 'x'.repeat(2000),
      errorMessage: 'e'.repeat(1000),
    });
    expect(summary.severity).toBe('confusing');
    expect(summary.userNote.length).toBeLessThanOrEqual(1200);
    expect(summary.errorMessage?.length ?? 0).toBeLessThanOrEqual(320);
  });
});
