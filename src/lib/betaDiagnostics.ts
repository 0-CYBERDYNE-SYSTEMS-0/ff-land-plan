/**
 * Strict allowlist diagnostic summary builder for BETA-04
 * (quality/beta/SPEC-04-ONBOARDING-SUPPORT.md).
 *
 * Excludes coordinates, full URLs/queries, record IDs, plan contents, crop
 * dates, raw storage, CSV observations, credentials, and screenshots by default.
 */

import { getBuildIdentity, type EffectiveFlags, type ProductProfile } from '@/lib/betaProfile';

/**
 * Operational feedback destination. Configured to the public GitHub issue tracker;
 * O-06 triage verification & named owners remain pending until launch sign-off.
 */
export const BETA_SUPPORT_DESTINATION: string | null = 'https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/issues';

/** Set true only after O-06 triage owners and a QA test submission are verified. */
export const BETA_SUPPORT_DESTINATION_VERIFIED: boolean = false;

export const BETA_SUPPORT_STATUS =
  'No verified support destination is configured yet. Save or copy your diagnostic summary below and send it only through the route provided by your launch owner.';

export type FeedbackSeverity = 'work-missing' | 'cannot-continue' | 'confusing' | 'suggestion';

export const FEEDBACK_SEVERITIES: ReadonlyArray<{ value: FeedbackSeverity; label: string }> = [
  { value: 'work-missing', label: 'Work missing' },
  { value: 'cannot-continue', label: 'Cannot continue' },
  { value: 'confusing', label: 'Confusing' },
  { value: 'suggestion', label: 'Suggestion' },
];

export const EXCLUDED_DIAGNOSTIC_FIELDS = [
  'coordinates',
  'fullUrlsAndQueries',
  'recordIds',
  'planContents',
  'cropDates',
  'localStorageAndIndexedDB',
  'csvObservations',
  'credentials',
  'screenshots',
] as const;

export interface DiagnosticSummary {
  format: 'farmfriend-diagnostic-summary';
  version: 1;
  appVersion: string;
  sourceSha: string;
  buildUtc: string;
  profile: ProductProfile;
  apiMode: 'local' | 'remote';
  storeSchemaVersion: number;
  backupFormatVersion: number;
  idbSchemaVersion: number;
  flags: EffectiveFlags;
  userAgent: string;
  viewport: { width: number; height: number };
  coarsePage: string;
  utcTime: string;
  severity: FeedbackSeverity;
  userNote: string;
  errorCategory: string | null;
  errorMessage: string | null;
  excludedByDefault: typeof EXCLUDED_DIAGNOSTIC_FIELDS;
}

export interface DiagnosticInput {
  severity?: FeedbackSeverity;
  userNote?: string;
  errorCategory?: string | null;
  errorMessage?: string | null;
  locationPath?: string;
  userAgent?: string;
  viewport?: { width: number; height: number };
  utcTime?: string;
}

const VALID_SEVERITIES = new Set<string>(FEEDBACK_SEVERITIES.map((entry) => entry.value));

const MAX_USER_AGENT_LEN = 180;
const MAX_USER_NOTE_LEN = 1200;
const MAX_ERROR_CATEGORY_LEN = 64;
const MAX_ERROR_MESSAGE_LEN = 320;

export function sanitizeDiagnosticText(raw: string, maxLen: number): string {
  const cleaned = raw
    .replace(/\r\n?/g, '\n')
    .replace(/\b(?:https?|wss?|file):\/\/[^\s"'<>)]+/gi, '[redacted-url]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted-secret]')
    .replace(/\b(api[_-]?key|token|secret|password|authorization)\s*[:=]\s*[^\s,"';&]+/gi, '$1=[redacted-secret]')
    .replace(/\b(lat|lng|lon|latitude|longitude)\s*[:=]\s*[-+]?\d+(?:\.\d+)?/gi, '$1=[redacted-coord]')
    .replace(/[-+]?\d{1,3}\.\d{3,}\s*,\s*[-+]?\d{1,3}\.\d{3,}/g, '[redacted-coord]')
    .replace(/\/farms\/\d+/gi, '/farms/:id')
    .replace(/\b(?:run|obs|env|season|cal|site|space|level):[^\s,"')]+/gi, '[redacted-id]')
    .replace(/\?[^\s"'<>)]+/g, '')
    .trim();

  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function toCoarsePage(rawLocation: string): string {
  const stripped = rawLocation
    .replace(/^[^#]*#/, (match) => (rawLocation.includes('#') ? '' : match))
    .replace(/^[a-z]+:\/\/[^/?#]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '') || '/';

  if (stripped === '/') return 'dashboard';
  if (stripped === '/crops') return 'crop-library';
  if (stripped === '/farms/new') return 'farm-create';
  if (/^\/farms\/[^/]+\/edit$/.test(stripped)) return 'farm-edit';
  if (/^\/farms\/[^/]+\/map$/.test(stripped)) return 'plot-designer';
  if (/^\/farms\/[^/]+\/simulations$/.test(stripped)) return 'simulations';
  if (/^\/farms\/[^/]+\/weather$/.test(stripped)) return 'weather';
  if (/^\/farms\/[^/]+\/calendar$/.test(stripped)) return 'calendar';
  if (/^\/farms\/[^/]+\/monitoring$/.test(stripped)) return 'monitoring';
  if (/^\/farms\/[^/]+$/.test(stripped)) return 'farm-detail';
  return 'other';
}

function sanitizeErrorCategory(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/[^a-zA-Z0-9 .:/_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_ERROR_CATEGORY_LEN);
}

function safeDimension(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : fallback;
}

export function buildDiagnosticSummary(input: DiagnosticInput = {}): DiagnosticSummary {
  const identity = getBuildIdentity();
  const severity: FeedbackSeverity =
    typeof input.severity === 'string' && VALID_SEVERITIES.has(input.severity)
      ? (input.severity as FeedbackSeverity)
      : 'confusing';

  const rawLocation =
    typeof input.locationPath === 'string'
      ? input.locationPath
      : typeof window !== 'undefined'
        ? (window.location.hash || window.location.pathname || '/')
        : '/';

  const rawUa =
    typeof input.userAgent === 'string'
      ? input.userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent
        : 'unknown';

  const fallbackW = typeof window !== 'undefined' ? window.innerWidth : 0;
  const fallbackH = typeof window !== 'undefined' ? window.innerHeight : 0;

  const errorMessage =
    typeof input.errorMessage === 'string' && input.errorMessage.trim().length > 0
      ? sanitizeDiagnosticText(input.errorMessage, MAX_ERROR_MESSAGE_LEN)
      : null;

  return {
    format: 'farmfriend-diagnostic-summary',
    version: 1,
    appVersion: identity.appVersion,
    sourceSha: identity.sourceSha,
    buildUtc: identity.buildUtc,
    profile: identity.profile,
    apiMode: identity.apiMode,
    storeSchemaVersion: identity.storeSchemaVersion,
    backupFormatVersion: identity.backupFormatVersion,
    idbSchemaVersion: identity.idbSchemaVersion,
    flags: {
      envRecords: Boolean(identity.flags.envRecords),
      envClimate: Boolean(identity.flags.envClimate),
      assetPhysics: Boolean(identity.flags.assetPhysics),
      timeline: Boolean(identity.flags.timeline),
      campaign: Boolean(identity.flags.campaign),
      twin: Boolean(identity.flags.twin),
    },
    userAgent: sanitizeDiagnosticText(rawUa, MAX_USER_AGENT_LEN),
    viewport: {
      width: safeDimension(input.viewport?.width, fallbackW),
      height: safeDimension(input.viewport?.height, fallbackH),
    },
    coarsePage: toCoarsePage(rawLocation),
    utcTime: typeof input.utcTime === 'string' ? input.utcTime : new Date().toISOString(),
    severity,
    userNote: typeof input.userNote === 'string' ? sanitizeDiagnosticText(input.userNote, MAX_USER_NOTE_LEN) : '',
    errorCategory: sanitizeErrorCategory(input.errorCategory),
    errorMessage,
    excludedByDefault: EXCLUDED_DIAGNOSTIC_FIELDS,
  };
}

export function formatDiagnosticText(summary: DiagnosticSummary): string {
  return JSON.stringify(summary, null, 2);
}

export function dispatchOpenBetaHelp(tab: 'help' | 'feedback' = 'help'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<{ tab: 'help' | 'feedback' }>('ff-open-help', { detail: { tab } }));
}
