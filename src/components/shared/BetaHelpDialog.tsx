import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, HelpCircle, MessageSquareWarning, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { getBuildIdentity } from '@/lib/betaProfile';
import {
  BETA_SUPPORT_DESTINATION,
  BETA_SUPPORT_DESTINATION_VERIFIED,
  BETA_SUPPORT_STATUS,
  buildDiagnosticSummary,
  FEEDBACK_SEVERITIES,
  formatDiagnosticText,
  type FeedbackSeverity,
} from '@/lib/betaDiagnostics';
import { cn } from '@/lib/utils';

interface BetaHelpDialogProps {
  open: boolean;
  initialTab?: 'help' | 'feedback';
  initialError?: { category: string; message: string } | null;
  onClose: () => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BetaHelpDialog({
  open,
  initialTab = 'help',
  initialError = null,
  onClose,
}: BetaHelpDialogProps) {
  const [tab, setTab] = useState<'help' | 'feedback'>(initialTab);
  const [severity, setSeverity] = useState<FeedbackSeverity>('confusing');
  const [userNote, setUserNote] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'denied'>('idle');
  const [downloadNote, setDownloadNote] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLTextAreaElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setCopyState('idle');
    setDownloadNote(null);
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusTimer = window.setTimeout(() => {
      panelRef.current?.focus();
    }, 0);
    return () => {
      window.clearTimeout(focusTimer);
      previousFocusRef.current?.focus?.();
    };
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
      if (focusables.length === 0) {
        event.preventDefault();
        panelRef.current.focus();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const identity = useMemo(() => getBuildIdentity(), []);
  const diagnosticText = useMemo(() => {
    if (!open) return '';
    return formatDiagnosticText(
      buildDiagnosticSummary({
        severity,
        userNote,
        errorCategory: initialError?.category ?? null,
        errorMessage: initialError?.message ?? null,
      }),
    );
  }, [open, severity, userNote, initialError?.category, initialError?.message]);

  if (!open) return null;

  const handleCopy = async () => {
    setDownloadNote(null);
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard API unavailable');
      await navigator.clipboard.writeText(diagnosticText);
      setCopyState('copied');
    } catch {
      setCopyState('denied');
      summaryRef.current?.focus();
      summaryRef.current?.select();
    }
  };

  const handleDownload = () => {
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `farmfriend-diagnostics-${stamp}Z.json`;
      const url = URL.createObjectURL(new Blob([diagnosticText], { type: 'application/json;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownloadNote(`Download started: ${filename}`);
    } catch {
      setDownloadNote('Download was blocked. Select and copy the diagnostic text above instead.');
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/60" aria-hidden="true" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="beta-help-title"
        tabIndex={-1}
        data-testid="beta-help-dialog"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <HelpCircle className="h-4 w-4 shrink-0 text-primary" />
            <h2 id="beta-help-title" className="text-base font-semibold truncate">
              FarmFriend Help &amp; Beta Feedback
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={onClose}
            aria-label="Close help dialog"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex gap-1 border-b border-border bg-muted/40 px-4 py-2" role="tablist" aria-label="Help sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'help'}
            onClick={() => setTab('help')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              tab === 'help' ? 'bg-background text-foreground shadow-xs border border-border' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <HelpCircle className="h-3.5 w-3.5" /> Help &amp; limits
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'feedback'}
            data-testid="tab-beta-feedback"
            onClick={() => setTab('feedback')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
              tab === 'feedback' ? 'bg-background text-foreground shadow-xs border border-border' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <MessageSquareWarning className="h-3.5 w-3.5" /> Report a problem
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 text-sm space-y-4">
          {tab === 'help' ? (
            <>
              <p className="text-xs text-muted-foreground">
                This guide is bundled inside the app and remains readable even when external weather or network requests fail.
              </p>

              <section className="space-y-1">
                <h3 className="font-semibold">1. Supported browsers, workflows &amp; keyboard limits</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Use a current desktop or mobile browser (Chromium, Firefox, or Safari) with JavaScript, localStorage, and IndexedDB enabled.
                  Choose any of the 19 represented growing worlds or create a garden, lay out beds and crops in Blueprint (Select V, Brush B, Rect R, Asset A, Erase E, Pick I, Fill G, Line L; Undo/Redo in the toolbar),
                  switch to World for 3D playback and comparison, and open Simulations to run or compare scenarios.
                  Core non-canvas controls (creating gardens, settings, save status, backup/restore, export, and help) work by keyboard.
                  <strong> Keyboard limitation:</strong> full keyboard painting on the pointer-based 2D Blueprint canvas is not yet implemented.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-semibold">2. Save status &amp; recovery steps</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <strong>Saving…</strong> means a write is in progress; <strong>Saved</strong> confirms the browser accepted the last snapshot;
                  <strong> Unsaved</strong> means an edit is queued; <strong>Save failed</strong> means durable storage rejected a write (often quota or privacy mode).
                  If a save fails, keep this tab open, click <strong>Retry</strong> or <strong>Clear caches &amp; Retry</strong>, and download a full workspace backup JSON so uncommitted edits are preserved.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-semibold">3. Exports vs. workspace backups</h3>
                <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1 leading-relaxed">
                  <li><strong>PNG export:</strong> static picture of your plan; cannot be reopened for editing.</li>
                  <li><strong>Export CSV schedule:</strong> plant/supply schedule and quantities from Plot Designer&apos;s Export menu; not an observation file or backup.</li>
                  <li><strong>Export / Import plan JSON:</strong> in Plot Designer&apos;s Export menu; saves or replaces only <em>one</em> farm&apos;s plan (not other farms, runs, seasons, or observations).</li>
                  <li><strong>Observation CSV import:</strong> site measurements imported into a run or world with explicit provenance tags.</li>
                  <li><strong>Workspace backup JSON:</strong> full editable workspace (plans, sites, environments, custom crops, runs, seasons, ensembles, observations, calibrations, and provenance) from the bottom bar or mobile menu. Local binary media in <code>ff-pro-media</code> (blueprint trace underlays, voice notes, and saved photos — manageable under <strong>Capture → Photo / EXIF</strong>) are excluded from JSON backups.</li>
                </ul>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Restoring a workspace backup replaces the entire local workspace in this browser after a preview and confirmation step (it does not merge two workspaces). Download your current backup first whenever in doubt.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-semibold">4. Storage locality &amp; what not to do first</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Workspace data stays in this browser on this device in this beta. There is no account and no automatic cloud sync or cross-device backup.
                  Demo worlds (IDs 1–9) are kept separate from personal gardens; deleting a garden permanently removes its local records.
                  <strong> Never clear browser site data as your first troubleshooting step</strong>—clearing storage, switching browser profiles/origins, or storage failures can permanently erase local work. Download a workspace backup first.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-semibold">5. External network providers &amp; data sent</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  In this local beta profile, FarmFriend does not automatically upload your plans, runs, or observations. However, optional weather, soil, and location lookups send the stated inputs directly from your browser to public providers:
                </p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1 leading-relaxed">
                  <li><strong>Open-Meteo</strong> (forecast, archive, geocoding, ensemble, flood, climate, air quality): receives latitude/longitude or place search text.</li>
                  <li><strong>NOAA / National Weather Service</strong> (US active alerts): receives latitude/longitude (rounded to 4 decimals).</li>
                  <li><strong>NASA POWER</strong> (ensemble weather fallback): receives latitude/longitude.</li>
                  <li><strong>USDA NRCS Soil Data Access &amp; ISRIC SoilGrids</strong> (optional soil lookup): receives latitude/longitude.</li>
                  <li><strong>BigDataCloud</strong> (reverse geocoding): receives latitude/longitude when resolving a place name.</li>
                  <li><strong>PHZM API</strong> (hardiness zone lookup): receives a 5-digit US ZIP code when present.</li>
                  <li><strong>Optional bring-your-own AI provider</strong> (Quick Capture): used only if you explicitly enter your own API key and submit a photo/note; off by default.</li>
                </ul>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  External weather, climate, and soil responses are modeled or gridded third-party inputs, never measured on-site observations.
                </p>
              </section>

              <section className="space-y-1">
                <h3 className="font-semibold">6. Simulation scope, evidence &amp; confidence classes</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  FarmFriend supports independent scenario runs and site-context runs across 19 represented worlds, shared water/power assumptions, multiseason/perennial timelines, and fungal substrate cycles.
                  Species defaults and selected reference-only cultivars are labeled explicitly with their model version. Results are estimates, not guarantees:
                </p>
                <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1 leading-relaxed">
                  <li><strong>Reference-model agreement:</strong> comparison against another model or published equation; this is <em>not</em> measured-trial accuracy.</li>
                  <li><strong>Measured-trial evidence:</strong> comparisons against independent published measured trial outcomes with continuous forcing; required for general accuracy claims.</li>
                  <li><strong>Site observations (held-out):</strong> your manual or CSV site records; may support held-out accuracy for <em>that site only</em> and never generalize to other sites.</li>
                  <li><strong>Synthetic fixtures:</strong> deterministic test data used strictly to verify software behavior; never scientific accuracy evidence.</li>
                </ul>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  The initial observation path is manual entry or CSV import. No particular live hardware or vendor connection has been selected or promised; any future live integration requires its own implemented and qualified adapter.
                </p>
              </section>

              <section className="space-y-1 rounded-md border border-border bg-muted/30 p-3">
                <h3 className="font-semibold">7. Contact route &amp; build identity</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {BETA_SUPPORT_DESTINATION ? (
                    <>
                      Report issues to the public tracker at{' '}
                      <a href={BETA_SUPPORT_DESTINATION} target="_blank" rel="noreferrer" className="underline text-primary">
                        {BETA_SUPPORT_DESTINATION}
                      </a>
                      {BETA_SUPPORT_DESTINATION_VERIFIED
                        ? '. Proposed acknowledgement target: one business day.'
                        : ' (O-06 triage verification pending; do not post private data or secrets). Proposed acknowledgement target once staffed: one business day.'}
                    </>
                  ) : (
                    <>
                      {BETA_SUPPORT_STATUS} Proposed acknowledgement target once launched: one business day.
                    </>
                  )}
                </p>
                <dl className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                  <div><dt className="font-medium text-foreground inline">Version:</dt> <dd className="inline">{identity.appVersion}</dd></div>
                  <div><dt className="font-medium text-foreground inline">Profile:</dt> <dd className="inline">{identity.profile} ({identity.apiMode})</dd></div>
                  <div><dt className="font-medium text-foreground inline">Commit:</dt> <dd className="inline font-mono">{identity.sourceSha.slice(0, 12)}</dd></div>
                  <div><dt className="font-medium text-foreground inline">Store schema:</dt> <dd className="inline">v{identity.storeSchemaVersion}</dd></div>
                  <div><dt className="font-medium text-foreground inline">Backup schema:</dt> <dd className="inline">v{identity.backupFormatVersion}</dd></div>
                  <div><dt className="font-medium text-foreground inline">IndexedDB:</dt> <dd className="inline">v{identity.idbSchemaVersion}</dd></div>
                </dl>
              </section>
            </>
          ) : (
            <div className="space-y-4">
              {BETA_SUPPORT_DESTINATION ? (
                <div className="rounded-md border border-border bg-muted/30 p-3 text-xs space-y-1">
                  <p className="font-medium">
                    {BETA_SUPPORT_DESTINATION_VERIFIED
                      ? 'Submit through the verified beta channel (user-initiated — nothing is sent automatically):'
                      : 'Public issue tracker (O-06 triage verification pending; user-initiated — do not post private data or secrets):'}
                  </p>
                  <a href={BETA_SUPPORT_DESTINATION} target="_blank" rel="noreferrer" className="underline text-primary break-all">
                    {BETA_SUPPORT_DESTINATION}
                  </a>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-foreground" role="note">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <p>{BETA_SUPPORT_STATUS}</p>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="beta-feedback-severity" className="text-xs">Severity (optional)</Label>
                <select
                  id="beta-feedback-severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as FeedbackSeverity)}
                  className="flex h-9 w-full sm:w-64 rounded-md border border-input bg-background px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  {FEEDBACK_SEVERITIES.map((entry) => (
                    <option key={entry.value} value={entry.value}>{entry.label}</option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="beta-feedback-note" className="text-xs">
                  What happened? (Include what you were trying to do, what happened, what you expected, and steps to repeat.)
                </Label>
                <Textarea
                  id="beta-feedback-note"
                  value={userNote}
                  onChange={(e) => setUserNote(e.target.value)}
                  rows={4}
                  placeholder={'Trying to do:\nWhat happened:\nExpected:\nSteps to repeat:'}
                  className="text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="beta-diagnostic-preview" className="text-xs">
                  Preview of exact allowlisted diagnostic summary (read-only)
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Coordinates, full URLs/queries, record IDs, plan contents, crop dates, raw localStorage/IndexedDB, CSV observations, credentials, and screenshots are excluded by default. URLs, emails, tokens, and coordinate pairs typed above are redacted automatically.
                </p>
                <Textarea
                  ref={summaryRef}
                  id="beta-diagnostic-preview"
                  readOnly
                  value={diagnosticText}
                  rows={11}
                  data-testid="diagnostic-preview-text"
                  className="font-mono text-[11px] bg-muted/40"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" className="gap-1.5" onClick={() => void handleCopy()} data-testid="btn-copy-diagnostics">
                  {copyState === 'copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copyState === 'copied' ? 'Copied summary' : 'Copy summary'}
                </Button>
                <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={handleDownload} data-testid="btn-download-diagnostics">
                  <Download className="h-3.5 w-3.5" /> Download .json
                </Button>
              </div>

              {copyState === 'denied' && (
                <p className="text-xs text-amber-700 dark:text-amber-400" role="status">
                  Clipboard access was denied. The diagnostic text above is selected — press Ctrl/Cmd+C to copy it, or use Download .json.
                </p>
              )}
              {downloadNote && (
                <p className="text-xs text-muted-foreground" role="status">{downloadNote}</p>
              )}

              <p className="text-[11px] text-muted-foreground border-t border-border pt-3">
                <strong>Optional attachments:</strong> FarmFriend never captures a screenshot or attaches your workspace automatically. If you separately choose to attach a screenshot or a workspace backup JSON, remember it may contain garden names, exact coordinates, and uploaded observations.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
