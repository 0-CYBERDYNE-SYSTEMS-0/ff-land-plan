import { useEffect, useRef } from 'react';
import { AlertTriangle, Download, Upload, X } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { LocalMediaCounts } from '@/lib/underlayStore';
import type { BackupPreviewResult } from '@/lib/workspaceBackup';

interface WorkspaceRestoreDialogProps {
  open: boolean;
  filename: string;
  preview: BackupPreviewResult | null;
  localMediaCounts?: LocalMediaCounts | null;
  busy: boolean;
  onCancel: () => void;
  onDownloadCurrent: () => void;
  onConfirmRestore: () => void;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function WorkspaceRestoreDialog({
  open,
  filename,
  preview,
  localMediaCounts = null,
  busy,
  onCancel,
  onDownloadCurrent,
  onConfirmRestore,
}: WorkspaceRestoreDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = window.setTimeout(() => panelRef.current?.focus(), 0);
    return () => {
      window.clearTimeout(timer);
      previousFocusRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)];
      if (focusables.length === 0) return;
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
  }, [open, busy, onCancel]);

  if (!open || !preview) return null;

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 bg-black/60" aria-hidden="true" onClick={() => { if (!busy) onCancel(); }} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-dialog-title"
        tabIndex={-1}
        data-testid="workspace-restore-dialog"
        className="relative z-10 flex max-h-[90dvh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-xl focus:outline-none"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
          <div className="min-w-0">
            <h2 id="restore-dialog-title" className="text-base font-semibold truncate">
              {preview.ok ? 'Preview workspace restore' : 'Backup file could not be validated'}
            </h2>
            <p className="text-xs text-muted-foreground truncate">{filename}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close restore preview"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4 text-xs">
          {!preview.ok ? (
            <div className="space-y-3" role="alert">
              <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-destructive">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Your current workspace has not been changed.</p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {preview.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                </div>
              </div>
              <p className="text-muted-foreground">
                The selected file was left untouched. Verify you chose a FarmFriend workspace backup JSON (not a PNG image or CSV file).
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                <p>
                  <strong>Replaces local workspace in this browser; no account/sync.</strong> Existing local gardens, runs, seasons, ensembles, observations, and calibrations will be replaced (not merged). Download your current backup first if you may need it.
                </p>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ['Farms', preview.summary.farms],
                  ['Worlds', preview.summary.worlds],
                  ['Planted targets', preview.summary.plantedTargets],
                  ['Sim runs', preview.summary.runs],
                  ['Seasons', preview.summary.seasons],
                  ['Ensembles', preview.summary.ensembles],
                  ['Observations', preview.summary.observations],
                  ['Calibrations', preview.summary.calibrations],
                ].map(([label, value]) => (
                  <div key={String(label)} className="rounded-md border border-border bg-muted/30 p-2">
                    <dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt>
                    <dd className="text-sm font-semibold text-foreground">{value}</dd>
                  </div>
                ))}
              </dl>

              <div className="rounded-md border border-border bg-muted/20 p-3 space-y-1 text-muted-foreground">
                <div className="font-medium text-foreground">Format &amp; provenance</div>
                <p>
                  Format: <code>{preview.summary.format}</code> v{preview.summary.version}
                  {preview.summary.exportedAt ? ` · exported ${preview.summary.exportedAt}` : ''}
                  {preview.summary.sourceSha ? ` · commit ${preview.summary.sourceSha.slice(0, 12)}` : ''}
                </p>
                <p>
                  Observations by origin: <strong>{preview.summary.observationOrigins.measured}</strong> measured/site,{' '}
                  <strong>{preview.summary.observationOrigins.synthetic}</strong> synthetic (test-only),{' '}
                  <strong>{preview.summary.observationOrigins['reference-model']}</strong> reference-model,{' '}
                  <strong>{preview.summary.observationOrigins.unknown}</strong> origin unknown
                  {preview.summary.evidenceReferences > 0 ? ` · ${preview.summary.evidenceReferences} dataset reference(s)` : ''}.
                </p>
                <p>{preview.summary.mediaExcludedNote}</p>
                {localMediaCounts && localMediaCounts.total > 0 && (
                  <p className="text-foreground">
                    This browser currently holds <strong>{localMediaCounts.photos}</strong> saved photo(s),{' '}
                    <strong>{localMediaCounts.underlays}</strong> trace underlay(s), and{' '}
                    <strong>{localMediaCounts.voiceNotes}</strong> voice note(s) in <code>ff-pro-media</code>. They are stored separately and are not overwritten or carried inside JSON backups.
                  </p>
                )}
              </div>

              {preview.summary.warnings.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 space-y-1">
                  <div className="font-medium text-foreground">Warnings</div>
                  <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                    {preview.summary.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
          {preview.ok && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 mr-auto"
              disabled={busy}
              onClick={onDownloadCurrent}
              data-testid="btn-download-before-restore"
            >
              <Download className="h-3.5 w-3.5" /> Download current backup first
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={onCancel} data-testid="btn-cancel-restore">
            Cancel
          </Button>
          {preview.ok && (
            <Button
              type="button"
              size="sm"
              variant="destructive"
              className="gap-1.5"
              disabled={busy}
              onClick={onConfirmRestore}
              data-testid="btn-confirm-restore"
            >
              <Upload className="h-3.5 w-3.5" /> {busy ? 'Restoring…' : 'Replace local workspace'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
