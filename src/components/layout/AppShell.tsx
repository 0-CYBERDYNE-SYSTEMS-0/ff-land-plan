import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Download, HelpCircle, Menu, Moon, Sun, Upload, X } from 'lucide-react';
import { toast } from 'sonner';

import { usePaneLayout } from '@/hooks/usePaneLayout';
import { useTheme } from '@/hooks/useTheme';
import { useUnits } from '@/hooks/useUnits';
import { clampPaneSize, PANE_SPECS } from '@/lib/paneLayout';
import { getLastStorageFailure, type StorageFailureDetail, type StorageSavedDetail } from '@/lib/db';
import { countLocalMedia, type LocalMediaCounts } from '@/lib/underlayStore';
import { queryClient } from '@/lib/queryClient';
import { clearApiCaches, getStoreConflict, retryStorageWrite, storeRecovery } from '@/lib/store';
import {
  exportRawRecoveryBundle,
  exportWorkspaceBundle,
  hasPendingRestoreJournalSync,
  inspectPendingRestoreJournal,
  previewWorkspaceBackup,
  recoverInterruptedRestore,
  restoreWorkspaceBackup,
  WorkspaceConflictError,
  type BackupPreviewResult,
  type RestoreJournalRecord,
} from '@/lib/workspaceBackup';
import { Button } from '@/components/ui/button';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { BetaHelpDialog } from '@/components/shared/BetaHelpDialog';
import { WorkspaceRestoreDialog } from '@/components/shared/WorkspaceRestoreDialog';
import { Logo } from './Logo';
import { Sidebar } from './Sidebar';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [storageFailure, setStorageFailure] = useState<StorageFailureDetail | null>(() => getLastStorageFailure());
  const [storageConflict, setStorageConflict] = useState<string | null>(() => getStoreConflict());
  const [failureDetailsOpen, setFailureDetailsOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [restoreDraft, setRestoreDraft] = useState<{
    filename: string;
    text: string;
    preview: BackupPreviewResult;
    localMediaCounts: LocalMediaCounts | null;
  } | null>(null);
  const [pendingRestoreBlocked, setPendingRestoreBlocked] = useState<boolean>(() => hasPendingRestoreJournalSync());
  const [pendingJournal, setPendingJournal] = useState<RestoreJournalRecord | null>(null);
  const [restoreRecoveryError, setRestoreRecoveryError] = useState<string | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<'help' | 'feedback'>('help');
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const { theme, isManualOverride, toggle, resetToSystem } = useTheme();
  const { units, toggleUnits } = useUnits();
  const { layout, setPaneSize, resetPaneSize } = usePaneLayout();
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const sidebarDynamicMax = Math.max(PANE_SPECS.sidebarWidthPx.min, Math.min(PANE_SPECS.sidebarWidthPx.max, viewportWidth - 480));
  const sidebarWidthPx = clampPaneSize('sidebarWidthPx', layout.sidebarWidthPx, sidebarDynamicMax);

  useEffect(() => {
    setStorageFailure(getLastStorageFailure());
    setStorageConflict(getStoreConflict());
    const onStorageFailure = (event: Event) => {
      setStorageFailure((event as CustomEvent<StorageFailureDetail>).detail);
    };
    const onStorageSaved = (event: Event) => {
      const { operation } = (event as CustomEvent<StorageSavedDetail>).detail;
      setStorageFailure((current) => current?.operation === operation ? null : current);
    };
    const onStorageConflict = (event: Event) => {
      setStorageConflict((event as CustomEvent<{ message: string }>).detail.message);
    };
    const onOpenHelp = (event: Event) => {
      const requested = (event as CustomEvent<{ tab?: 'help' | 'feedback' }>).detail?.tab;
      setHelpTab(requested === 'feedback' ? 'feedback' : 'help');
      setHelpOpen(true);
    };
    let cancelled = false;
    void inspectPendingRestoreJournal()
      .then((journal) => {
        if (cancelled) return;
        if (journal) {
          setPendingJournal(journal);
          setPendingRestoreBlocked(true);
        } else if (hasPendingRestoreJournalSync()) {
          setPendingRestoreBlocked(true);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (hasPendingRestoreJournalSync()) {
          setRestoreRecoveryError(err instanceof Error ? err.message : String(err));
          setPendingRestoreBlocked(true);
        }
      });
    window.addEventListener('storage-failed', onStorageFailure);
    window.addEventListener('storage-saved', onStorageSaved);
    window.addEventListener('storage-conflict', onStorageConflict);
    window.addEventListener('ff-open-help', onOpenHelp);
    return () => {
      cancelled = true;
      window.removeEventListener('storage-failed', onStorageFailure);
      window.removeEventListener('storage-saved', onStorageSaved);
      window.removeEventListener('storage-conflict', onStorageConflict);
      window.removeEventListener('ff-open-help', onOpenHelp);
    };
  }, []);

  const retryStorage = async (evictCaches = false) => {
    setRetrying(true);
    try {
      if (evictCaches) {
        const cleared = clearApiCaches();
        if (cleared > 0) {
          toast.info(`Cleared ${cleared} cached weather/soil ${cleared === 1 ? 'entry' : 'entries'}. Retrying save…`);
        }
      }
      const saved = await retryStorageWrite();
      if (saved) toast.success('Pending changes saved.');
    } catch {
      // The persistent alert carries the current failure details.
    } finally {
      setRetrying(false);
    }
  };

  const downloadOriginalData = () => {
    if (storeRecovery?.raw === null || storeRecovery?.raw === undefined) return;
    const url = URL.createObjectURL(new Blob([storeRecovery.raw], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'farmfriend-recovery-raw.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const triggerJsonDownload = (json: string, filename: string) => {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadRawRecovery = async (reason = 'manual-recovery') => {
    setBackupBusy(true);
    try {
      const { json, filename } = await exportRawRecoveryBundle(reason);
      triggerJsonDownload(json, filename);
      toast.info(`Raw recovery download started (${filename}). Keep this file safe; it is not a verified complete backup.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not download raw recovery bundle.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleExportFullBackup = async () => {
    setBackupBusy(true);
    try {
      const [{ json, filename }, mediaCounts] = await Promise.all([
        exportWorkspaceBundle(),
        countLocalMedia().catch(() => null),
      ]);
      triggerJsonDownload(json, filename);
      const mediaNote = mediaCounts && mediaCounts.total > 0
        ? ` Excluded local media: ${mediaCounts.photos} photo(s), ${mediaCounts.underlays} trace underlay(s), ${mediaCounts.voiceNotes} voice note(s) in ff-pro-media.`
        : ' Excludes ff-pro-media blobs.';
      toast.success(`Download started: ${filename} (verify the saved file; may contain coordinates/observations).${mediaNote}`);
    } catch (error) {
      if (error instanceof WorkspaceConflictError) {
        toast.error(`${error.message} Use "Download raw recovery" to preserve both copies.`);
      } else {
        toast.error(error instanceof Error ? error.message : 'Could not export workspace backup.');
      }
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreFullBackup = async (file: File) => {
    setBackupBusy(true);
    try {
      const [text, localMediaCounts] = await Promise.all([
        file.text(),
        countLocalMedia().catch(() => null),
      ]);
      const preview = previewWorkspaceBackup(text);
      setRestoreDraft({ filename: file.name, text, preview, localMediaCounts });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not read backup file.');
    } finally {
      setBackupBusy(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreDraft || !restoreDraft.preview.ok) return;
    setBackupBusy(true);
    try {
      const result = await restoreWorkspaceBackup(restoreDraft.text);
      setRestoreDraft(null);
      queryClient.clear();
      toast.success(`Restored ${result.farms} farm(s), ${result.runs} run(s), ${result.observations} observation(s). Reloading…`);
      window.setTimeout(() => window.location.reload(), 200);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not restore backup file.');
      setBackupBusy(false);
    }
  };

  const handleRecoverInterruptedRestore = async () => {
    setBackupBusy(true);
    setRestoreRecoveryError(null);
    try {
      const outcome = await recoverInterruptedRestore();
      setPendingJournal(null);
      setPendingRestoreBlocked(false);
      queryClient.clear();
      toast.success(
        outcome.action === 'rolled-forward' || outcome.action === 'verified'
          ? 'Interrupted restore completed and verified. Reloading…'
          : 'Interrupted restore safely rolled back to your previous workspace. Reloading…',
      );
      window.setTimeout(() => window.location.reload(), 200);
    } catch (error) {
      setRestoreRecoveryError(error instanceof Error ? error.message : String(error));
      setBackupBusy(false);
    }
  };

  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Skip link (audit X-002: 110 focusables before content). The click is
          prevented — href would change the HASH ROUTE, not scroll. */}
      <a
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main-content')?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:top-2 focus:left-2 focus:rounded-md focus:border focus:border-border focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:text-foreground"
      >
        Skip to main content
      </a>
      <Sidebar widthPx={sidebarWidthPx} />
      <ResizeHandle
        orientation="vertical"
        value={sidebarWidthPx}
        min={PANE_SPECS.sidebarWidthPx.min}
        max={sidebarDynamicMax}
        defaultValue={PANE_SPECS.sidebarWidthPx.default}
        label="Resize navigation sidebar"
        testId="sidebar-resize-handle"
        className="hidden lg:flex w-2 bg-transparent hover:bg-primary/10"
        onChange={(next) => setPaneSize('sidebarWidthPx', next, sidebarDynamicMax)}
        onReset={() => resetPaneSize('sidebarWidthPx')}
      />

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-[1px]" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex w-64 max-w-[85vw] flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
            <div className="flex items-center justify-between gap-2 border-b border-sidebar-border px-3 py-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-card-border bg-card shadow-xs">
                  <Logo size={20} />
                </div>
                <span className="truncate text-sm font-bold tracking-tight">FarmFriend</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0"
                aria-label="Close navigation menu"
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="lg:hidden flex-1 overflow-y-auto">
              <SidebarMobile onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="border-t border-sidebar-border bg-card/40 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 flex-1 gap-1 text-xs"
                  disabled={backupBusy}
                  onClick={() => void handleExportFullBackup()}
                >
                  <Download className="h-3 w-3" /> Backup
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 flex-1 gap-1 text-xs"
                  disabled={backupBusy}
                  onClick={() => restoreInputRef.current?.click()}
                >
                  <Upload className="h-3 w-3" /> Restore
                </Button>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 w-full justify-start gap-1.5 text-xs"
                onClick={() => {
                  setMobileOpen(false);
                  setHelpTab('help');
                  setHelpOpen(true);
                }}
              >
                <HelpCircle className="h-3.5 w-3.5" /> Help &amp; beta feedback
              </Button>
            </div>
          </aside>
        </div>
      )}

      <div className="min-w-0 flex-1 flex flex-col overflow-hidden">
        <header className="lg:hidden flex items-center gap-2.5 border-b border-sidebar-border bg-sidebar px-3 py-2">
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Open navigation menu" onClick={() => setMobileOpen(true)}>
            <Menu className="w-4 h-4" />
          </Button>
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-card-border bg-card shadow-xs">
            <Logo size={20} />
          </div>
          <span className="font-bold text-sm tracking-tight truncate">FarmFriend</span>
          <div className="ml-auto flex shrink-0 items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              onClick={toggleUnits}
              aria-label="Toggle measurement units"
            >
              {units === 'imperial' ? 'ft · °F' : 'm · °C'}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label="Open help and beta feedback"
              onClick={() => {
                setHelpTab('help');
                setHelpOpen(true);
              }}
            >
              <HelpCircle className="w-4 h-4" />
            </Button>
            {isManualOverride && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-1.5 text-[11px] text-muted-foreground"
                aria-label="Auto (use system theme)"
                title="Clear manual theme override and follow system light/dark preference"
                onClick={resetToSystem}
              >
                Auto
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={
                isManualOverride
                  ? 'Switch theme (or tap Auto to follow system theme)'
                  : 'Following system theme — tap to override'
              }
              onClick={(event) => {
                if (event.shiftKey) resetToSystem();
                else toggle();
              }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </Button>
          </div>
        </header>
        {storageFailure && (
          <div role="alert" className="flex flex-wrap items-start gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">Persistent storage failed · {storageFailure.operation}</div>
              <p className="text-xs">
                {/quota/i.test(storageFailure.message)
                  ? 'Browser localStorage reached its quota limit. Uncommitted changes remain in this tab — clear refetchable API caches and retry.'
                  : storageFailure.operation === 'localStorage persist'
                    ? 'Uncommitted changes remain pending. Keep this tab open and retry after resolving the problem.'
                    : storageFailure.operation === 'plan save'
                      ? 'Uncommitted plan edits remain pending. Keep this tab open and retry the save after resolving the problem.'
                      : 'A durable storage operation failed. Keep this tab open and review the details before retrying the related action.'}
              </p>
              {failureDetailsOpen && <p className="mt-1 text-xs">{storageFailure.message}</p>}
            </div>
            {(storageFailure.operation === 'localStorage persist' || storageFailure.operation === 'plan save') && !storageConflict && !storeRecovery && (
              <div className="flex items-center gap-1.5 shrink-0">
                <Button type="button" size="sm" variant="outline" disabled={retrying} onClick={() => { void retryStorage(true); }}>
                  {retrying ? 'Retrying…' : 'Clear caches & Retry'}
                </Button>
                <Button type="button" size="sm" variant="outline" disabled={retrying} onClick={() => { void retryStorage(false); }}>
                  {retrying ? 'Retrying…' : 'Retry'}
                </Button>
              </div>
            )}
            <button type="button" aria-expanded={failureDetailsOpen} onClick={() => setFailureDetailsOpen((open) => !open)} className="shrink-0 rounded px-2 py-1 text-xs font-medium hover:bg-destructive/10">
              {failureDetailsOpen ? 'Hide details' : 'Details'}
            </button>
          </div>
        )}
        {storageConflict && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive">
            <div className="min-w-0 flex-1">
              <div className="font-semibold">FarmFriend data changed in another tab</div>
              <p className="text-xs">{storageConflict} Export a full backup from this tab if you want to preserve its state before reloading; multi-tab edits are not merged.</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={backupBusy} onClick={() => void handleExportFullBackup()}>
                <Download className="h-3 w-3" /> Export Full Backup
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs" disabled={backupBusy} onClick={() => restoreInputRef.current?.click()}>
                <Upload className="h-3 w-3" /> Restore Backup
              </Button>
            </div>
          </div>
        )}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto focus:outline-none">
          {pendingRestoreBlocked ? (
            <section className="mx-auto my-10 max-w-2xl space-y-4 rounded-xl border border-terracotta/45 bg-card p-6 shadow-card" role="alert" data-testid="interrupted-restore-screen">
              <h1 className="text-xl font-semibold">An interrupted workspace restore needs recovery</h1>
              <p className="text-sm text-muted-foreground">
                Normal editing and autosave are paused so partial old and new records cannot be mixed or overwritten by sample data.
                {pendingJournal ? ` Recorded journal phase: ${pendingJournal.state}.` : ''}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" disabled={backupBusy} onClick={() => void handleRecoverInterruptedRestore()}>
                  {backupBusy ? 'Recovering…' : 'Complete safe recovery'}
                </Button>
                <Button type="button" variant="outline" disabled={backupBusy} onClick={() => void handleDownloadRawRecovery('interrupted-restore')}>
                  <Download className="h-4 w-4 mr-1.5" /> Download raw recovery
                </Button>
                <Button type="button" variant="ghost" onClick={() => { setHelpTab('help'); setHelpOpen(true); }}>
                  <HelpCircle className="h-4 w-4 mr-1.5" /> Help &amp; recovery guide
                </Button>
              </div>
              {restoreRecoveryError && (
                <p className="text-xs text-destructive">{restoreRecoveryError}</p>
              )}
              <p className="text-xs text-muted-foreground">
                Do not clear browser site data. If recovery cannot verify automatically, download the raw recovery bundle and contact your launch owner.
              </p>
            </section>
          ) : storeRecovery ? (
            <section className="mx-auto my-10 max-w-2xl space-y-4 rounded-lg border border-destructive/30 bg-card p-6" role="alert">
              <h1 className="text-xl font-semibold">Your saved FarmFriend data could not be opened</h1>
              <p className="text-sm text-muted-foreground">FarmFriend is in recovery mode. It has not replaced the original data with a fresh sample profile, and editing is paused until you restore a backup.</p>
              <div className="flex flex-wrap items-center gap-2">
                {storeRecovery.raw !== null && (
                  <Button type="button" onClick={downloadOriginalData}>Download original data</Button>
                )}
                <Button type="button" variant="outline" className="gap-1.5" disabled={backupBusy} onClick={() => restoreInputRef.current?.click()}>
                  <Upload className="h-4 w-4" /> Restore Backup JSON
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="gap-1.5"
                  onClick={() => {
                    setHelpTab('help');
                    setHelpOpen(true);
                  }}
                >
                  <HelpCircle className="h-4 w-4" /> Help &amp; recovery guide
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {storeRecovery.raw === null
                  ? 'FarmFriend could not read the original store. Do not clear this browser profile; restore a previous backup JSON above.'
                  : storeRecovery.quarantineFailed
                    ? 'A safety copy could not be written. Download the original data before restoring or closing this tab.'
                    : 'A best-effort safety copy was attempted. Download the original data before restoring a backup.'}
              </p>
              <details>
                <summary className="cursor-pointer text-xs font-medium">Technical detail</summary>
                <p className="mt-2 break-words text-xs text-muted-foreground">{storeRecovery.message}</p>
              </details>
            </section>
          ) : children}
        </main>
        <footer className="hidden lg:flex items-center justify-between gap-2 border-t border-sidebar-border bg-sidebar/80 px-4 py-1.5 text-[11px] text-muted-foreground min-w-0">
          <span className="min-w-0 truncate">Browser-local workspace · no cloud sync · optional weather/location lookups query named public providers</span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              data-testid="btn-open-help-footer"
              onClick={() => {
                setHelpTab('help');
                setHelpOpen(true);
              }}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-muted hover:text-foreground"
            >
              <HelpCircle className="h-3 w-3" /> Help &amp; feedback
            </button>
            <button
              type="button"
              data-testid="btn-export-backup-footer"
              disabled={backupBusy}
              onClick={() => void handleExportFullBackup()}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <Download className="h-3 w-3" /> Export Full Backup
            </button>
            <button
              type="button"
              data-testid="btn-restore-backup-footer"
              disabled={backupBusy}
              onClick={() => restoreInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <Upload className="h-3 w-3" /> Restore Backup
            </button>
          </div>
        </footer>
        <input
          ref={restoreInputRef}
          type="file"
          accept=".json,application/json"
          data-testid="input-restore-backup-file"
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose a FarmFriend workspace backup JSON file"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void handleRestoreFullBackup(file);
          }}
        />
        <WorkspaceRestoreDialog
          open={restoreDraft !== null}
          filename={restoreDraft?.filename ?? ''}
          preview={restoreDraft?.preview ?? null}
          localMediaCounts={restoreDraft?.localMediaCounts ?? null}
          busy={backupBusy}
          onCancel={() => setRestoreDraft(null)}
          onDownloadCurrent={() => void handleExportFullBackup()}
          onConfirmRestore={() => void handleConfirmRestore()}
        />
        <BetaHelpDialog
          open={helpOpen}
          initialTab={helpTab}
          initialError={
            storeRecovery
              ? { category: 'stored data recovery', message: storeRecovery.message }
              : storageFailure
                ? { category: storageFailure.operation, message: storageFailure.message }
                : storageConflict
                  ? { category: 'storage conflict', message: storageConflict }
                  : null
          }
          onClose={() => setHelpOpen(false)}
        />
      </div>
    </div>
  );
}

import { Link, useLocation } from 'wouter';
import { CalendarDays, ChevronRight, CloudSun, FlaskConical, LayoutDashboard, Leaf, Map, Plus, Activity } from 'lucide-react';
import { isSeedDemoFarm } from '@/data/seed';
import { useFarms } from '@/hooks/useFarms';
import { cn } from '@/lib/utils';

const PRIMARY_LINKS = [
  { href: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { href: '/crops', icon: Leaf, label: 'Crop Library' },
] as const;

const MOBILE_FARM_LINKS = (farmId: number) => [
  { href: `/farms/${farmId}/map`, icon: Map, label: 'Design & 3D' },
  { href: `/farms/${farmId}/calendar`, icon: CalendarDays, label: 'Calendar' },
  { href: `/farms/${farmId}/weather`, icon: CloudSun, label: 'Weather' },
  { href: `/farms/${farmId}/simulations`, icon: FlaskConical, label: 'Simulations' },
  // Muted so regular home gardeners aren't drawn into the IoT/LoRa/NDVI
  // screens before they add sensors (still fully reachable).
  { href: `/farms/${farmId}/monitoring`, icon: Activity, label: 'Sensors (Optional)', muted: true },
];

function SidebarMobile({ onNavigate }: { onNavigate: () => void }) {
  const [location] = useLocation();
  const { data: farms = [] } = useFarms();
  const userFarms = farms.filter((farm) => !isSeedDemoFarm(farm.id));
  const demoFarms = farms.filter((farm) => isSeedDemoFarm(farm.id));
  const hasUserGardens = userFarms.length > 0;
  const demoActive = demoFarms.some((farm) => MOBILE_FARM_LINKS(farm.id).some((link) => link.href === location));

  const renderFarmGroup = (list: typeof farms) =>
    list.map((farm) => {
      const links = MOBILE_FARM_LINKS(farm.id);
      const farmActive = links.some((link) => link.href === location);
      return (
        <details key={farm.id} className="mt-1 group" open={farmActive}>
          <summary className="mx-2 px-3 py-1.5 flex items-center justify-between gap-2 rounded-md text-xs font-semibold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-muted list-none [&::-webkit-details-marker]:hidden">
            <span className="truncate">{farm.name}</span>
            <ChevronRight className="w-3 h-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
          </summary>
          {links.map((link) => {
            const active = location === link.href;
            const muted = 'muted' in link && link.muted && !active;
            return (
              <Link
                key={link.href}
                href={link.href}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex items-center gap-2.5 mx-2 px-3 py-2 rounded-lg text-sm transition-colors',
                  active
                    ? 'border border-card-border bg-card font-semibold text-foreground shadow-xs before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-full before:bg-terracotta'
                    : 'text-muted-foreground hover:bg-card/65 hover:text-foreground',
                  muted && 'opacity-65 text-xs',
                )}
              >
                <link.icon className="w-4 h-4 flex-shrink-0" />
                <span className="truncate">{link.label}</span>
                {active && <ChevronRight className="w-3 h-3 ml-auto opacity-60" />}
              </Link>
            );
          })}
        </details>
      );
    });

  return (
    <nav className="py-3 space-y-0.5">
      {PRIMARY_LINKS.map((link) => {
        const active = location === link.href;
        return (
          <Link
            key={link.href}
            href={link.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'relative flex items-center gap-2.5 mx-2 px-3 py-2 rounded-lg text-sm transition-colors',
              active
                ? 'border border-card-border bg-card font-semibold text-foreground shadow-xs before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r-full before:bg-terracotta'
                : 'text-muted-foreground hover:bg-card/65 hover:text-foreground',
            )}
          >
            <link.icon className="w-4 h-4 flex-shrink-0" />
            {link.label}
          </Link>
        );
      })}
      <div className="mx-2 my-2 border-t border-border" />
      <div className="px-3 py-1.5 flex items-center justify-between gap-2 min-w-0">
        <span className="truncate text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          {hasUserGardens ? 'My Gardens' : 'Gardens & Examples'}
        </span>
      </div>
      {hasUserGardens && renderFarmGroup(userFarms)}
      {hasUserGardens && demoFarms.length > 0 && (
        <details className="group mt-1" open={demoActive}>
          <summary className="mx-2 px-3 py-1.5 flex items-center justify-between gap-2 rounded-md text-xs font-semibold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-muted list-none [&::-webkit-details-marker]:hidden">
            Examples
            <ChevronRight className="w-3 h-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
          </summary>
          {renderFarmGroup(demoFarms)}
        </details>
      )}
      {!hasUserGardens && demoFarms.length > 0 && (
        <details className="group mt-1" open={demoActive || farms.length <= 9}>
          <summary className="mx-2 px-3 py-1.5 flex items-center justify-between gap-2 rounded-md text-xs font-semibold text-muted-foreground uppercase tracking-wider cursor-pointer hover:bg-muted list-none [&::-webkit-details-marker]:hidden">
            Examples ({demoFarms.length})
            <ChevronRight className="w-3 h-3 flex-shrink-0 opacity-60 transition-transform group-open:rotate-90" />
          </summary>
          {renderFarmGroup(demoFarms)}
        </details>
      )}
      <Link href="/farms/new" onClick={onNavigate} className="mx-2 mt-2 flex items-center gap-2 px-3 py-2 text-sm text-primary">
        <Plus className="w-4 h-4" /> New Farm
      </Link>
    </nav>
  );
}
