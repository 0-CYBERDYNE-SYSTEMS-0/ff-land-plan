import { ArrowLeft, BarChart3, Check, LayoutGrid, Map as MapIcon, Palette, Play, Redo2, Undo2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import { missingUpdatedDemoWorlds } from '@/data/demoWorlds';
import { buildSeasonPreview, makeSeasonRecord, rotationCellKey, rotationHint, rotationIndexFromSeasons } from '@/lib/campaign';
import { CAMPAIGN_ENABLED, ENV_RECORDS_ENABLED, TIMELINE_ENABLED } from '@/lib/featureFlags';
import { fetchSeasonEnsembles } from '@/lib/ensembles';
import { growingTargetKey, parseTargetCellKey } from '@/lib/growingTargets';
import { isInputCaptured } from '@/lib/inputArbiter';
import { ensembleConfigKey, forkRun, runEnsembleInWorker } from '@/lib/sim';
import type { Intervention, RunRecord, SimEvent, SimState } from '@/lib/sim';
import { runDateISO, runDayEnv } from '@/hooks/useSimRun';
import { effectiveStress, projectPlant, stageCountFor } from '@/lib/sim/view';
import type { SimOverlayChannels } from '@/lib/renderPlan';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { Skeleton } from '@/components/ui/skeleton';
import { useNavigation } from '@/hooks/useNavigation';
import { usePaneLayout } from '@/hooks/usePaneLayout';
import { useSimRun } from '@/hooks/useSimRun';
import { useUnits } from '@/hooks/useUnits';
import { clampPaneSize, PANE_SPECS } from '@/lib/paneLayout';
import { formatDim } from '@/lib/units';
import { cn } from '@/lib/utils';
import { archetypes } from '@/creative/archetypes';
import type { ArchetypeId, SeasonRecord } from '@/types';
import { AssetPalette } from '@/components/designer/AssetPalette';
import { BlueprintCanvas } from '@/components/designer/BlueprintCanvas';
import { CropPalette } from '@/components/designer/CropPalette';
import { DesignerToolbar } from '@/components/designer/DesignerToolbar';
import { PairingsPanel } from '@/components/designer/PairingsPanel';
import { SelectionPanel } from '@/components/designer/SelectionPanel';
import { StatsPanel } from '@/components/designer/StatsPanel';
import { TemplatesCard } from '@/components/designer/TemplatesCard';
import { ViewToggle } from '@/components/designer/ViewToggle';
import { FILL_CONFIRM_THRESHOLD, usePlanEditor } from '@/components/designer/usePlanEditor';
import { GrowingWorldSetup } from '@/components/designer/GrowingWorldSetup';
import { GrowingSystemsPanel } from '@/components/designer/GrowingSystemsPanel';
import { CampaignPanel, type CampaignCloseInput, type CampaignPreview } from '@/components/designer/CampaignPanel';
import { QuickCapturePanel } from '@/components/context/QuickCapturePanel';
import { SiteOverview } from '@/components/designer/SiteOverview';
import type { RunEnsemblePanelState } from '@/components/world/SimDrawer';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

const World3D = lazy(() => import('@/components/world/World3D'));

function interventionDate(intervention: Intervention): string {
  return intervention.kind === 'weather' ? intervention.fromDate : intervention.date;
}

function isForkManagementIntervention(intervention: Intervention): boolean {
  return intervention.kind === 'irrigate'
    || intervention.kind === 'fertilize'
    || intervention.kind === 'plant'
    || intervention.kind === 'harvest'
    || intervention.kind === 'refill-water';
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function PlotDesigner({ farmId }: { farmId: number }) {
  const navigate = useNavigation();
  const { units } = useUnits();
  const { layout, setPaneSize, resetPaneSize } = usePaneLayout();
  const designerSplitRef = useRef<HTMLDivElement | null>(null);
  const [splitWidthPx, setSplitWidthPx] = useState(1200);
  const editor = usePlanEditor(farmId);
  const queryClient = useQueryClient();
  const { farm, isLoading, planRef, saveState, savedAt } = editor;

  // --- Sim run lifecycle (SPEC-SIM-ECOSYSTEM Phase 1/2) ---
  // Mounted HERE because this page owns both the world and the drawer. The
  // event sink is a ref relay: useSimRun fires it from its own rAF loop and
  // World3D binds it to the harvest celebration without prop-drilling state.
  const runEventsRef = useRef<((events: SimEvent[], state: SimState) => void) | null>(null);
  const simRun = useSimRun({
    onEvents: (events, state) => runEventsRef.current?.(events, state),
    farmCoords: farm ? { lat: farm.lat, lng: farm.lng } : undefined,
  });
  const [forkSaving, setForkSaving] = useState(false);
  const [runEnsemble, setRunEnsemble] = useState<RunEnsemblePanelState>({ status: 'idle', completed: 0, total: 0 });
  const ensembleAbortRef = useRef<AbortController | null>(null);

  // DEV-only launch param (wave 5): ?ffvis2d=drought|baseline composes a REAL
  // run through the same createSimRun path the Simulations page uses, seeks it
  // to a mid-season day and switches all three blueprint sim overlays ON —
  // appshot can't seed localStorage runs, so this is the only headless way to
  // exercise the 2D overlay path end to end. Never active outside DEV.
  const vis2d = import.meta.env.DEV
    ? new URLSearchParams(window.location.search).get('ffvis2d')
    : null;
  // Companion param: which day the demo seeks to (day 25 = living stressed
  // field on farm 1's September-start drought runs; default 25).
  const vis2dDay = import.meta.env.DEV
    ? Number(new URLSearchParams(window.location.search).get('ffvis2dDay')) || 25
    : 25;

  // Sim-run 2D overlay channels (SPEC-GROWTH-VISUAL wave 5): the SAME
  // projection layer as the 3D world (projectPlant), re-derived day-keyed
  // (dayIndex, not the throttled tick), then pushed into the editor for the
  // blueprint canvas's opt-in overlays. Undefined when no run is active —
  // the toolbar hides the toggles and drawPlan stays byte-identical.
  const simChannels = useMemo<SimOverlayChannels | undefined>(() => {
    const rec = simRun.record;
    const st = rec ? simRun.simStateRef.current : null;
    const plan = editor.planRef.current;
    if (!rec || !st || !plan) return undefined;
    const activeTargetKey = growingTargetKey(editor.activeTarget);
    const moisture = new Map<string, number>();
    const stress = new Map<string, number>();
    const ready = new Set<string>();
    const env = runDayEnv(rec, st.dayIndex);
    for (const [stateKey, cell] of Object.entries(st.cells)) {
      const { target, localCellKey } = parseTargetCellKey(stateKey);
      if (growingTargetKey(target) !== activeTargetKey || plan.planting[localCellKey] === undefined) continue;
      const crop = editor.cropById.get(cell.cropId);
      if (!crop) continue;
      const view = projectPlant({ cell, crop, env, dayIndex: st.dayIndex, cellKey: localCellKey, stageCount: stageCountFor(crop.name) });
      if (view.moisture !== null) moisture.set(localCellKey, view.moisture);
      const s = effectiveStress(cell);
      if (s > 0.15) stress.set(localCellKey, s);
      // Ripe = biomass already crossed 1.0 (readyAtDay is set at crossing)
      // and still standing: the engine auto-harvests at readyAtDay, so the
      // alive window IS the pick-me window (engine.ts HARVEST_GRACE_DAYS).
      if (view.lifecycle === 'alive' && cell.readyAtDay !== undefined) {
        ready.add(localCellKey);
      }
    }
    return { moisture, stress, ready };
  }, [simRun.record, simRun.dayIndex, simRun.simStateRef, editor.planVersion, editor.cropById, editor.planRef, editor.activeTarget]);

  useEffect(() => {
    editor.setSimChannels(simChannels);
    if (!vis2d) return;
    // #ff-plan-channels DOM probe (wave 5, same pattern as the world's
    // #ff-env-bridge): hidden span written whenever channels re-derive so
    // headless gates can assert run day + channel sizes machine-readably.
    let el = document.getElementById('ff-plan-channels') as HTMLSpanElement | null;
    if (!el) {
      el = document.createElement('span');
      el.id = 'ff-plan-channels';
      el.style.display = 'none';
      document.body.appendChild(el);
    }
    el.textContent = simChannels
      ? `ff-plan-channels day=${simRun.dayIndex} m=${simChannels.moisture?.size ?? 0} s=${simChannels.stress?.size ?? 0} r=${simChannels.ready?.size ?? 0}`
      : 'ff-plan-channels off';
  }, [simChannels, editor.setSimChannels, vis2d, simRun.dayIndex]);

  // ?ffrun=<id> launch param (BEFORE the hash, like ?ffview): load the
  // RunRecord once per mount and hand it to the run controller. The attempt
  // marker is set only AFTER the load resolves — marking synchronously would
  // swallow the run under StrictMode's effect double-invoke (first pass is
  // cancelled, second pass must still be allowed to start it).
  // ?ffghost=<id> (Phase 4, same before-the-hash pattern): with ?ffrun
  // present, also load that run as the GHOST comparison (alone it is inert —
  // ghosts exist only against an active primary run).
  const launchRunId = useMemo(() => new URLSearchParams(window.location.search).get('ffrun'), []);
  const launchGhostId = useMemo(() => new URLSearchParams(window.location.search).get('ffghost'), []);
  const launchRunDoneRef = useRef<Set<string>>(new Set());
  // Latest-controller ref (handlersRef convention): simRun's identity changes
  // every throttled commit while a run plays — it must not be an effect dep or
  // the launch load re-fires each commit.
  const simRunRef = useRef(simRun);
  simRunRef.current = simRun;
  useEffect(() => {
    const record = simRun.record;
    const cache = record?.ensembleCache;
    const result = cache?.result;
    const expectedKey = record ? ensembleConfigKey(record.config, simRun.ctx ?? undefined) : null;
    setRunEnsemble(result && cache?.configKey === expectedKey
      ? { status: 'ready', completed: result.years.length, total: result.years.length, result, persisted: true }
      : { status: 'idle', completed: 0, total: 0 });
  }, [simRun.record, simRun.ctx]);
  const runInputIdentity = simRun.record
    ? `${simRun.record.id}:${ensembleConfigKey(simRun.record.config, simRun.ctx ?? undefined)}`
    : '';
  useEffect(() => () => {
    ensembleAbortRef.current?.abort();
    ensembleAbortRef.current = null;
  }, [runInputIdentity]);
  useEffect(() => {
    if (!launchRunId && !launchGhostId) return;
    const launchKey = `${launchRunId ?? ''}|${launchGhostId ?? ''}`;
    if (launchRunDoneRef.current.has(launchKey)) return;
    if (launchRunId && simRunRef.current.record?.id === launchRunId) return; // already active
    let cancelled = false;
    apiFetch
      .listSimRuns(farmId)
      .then((runs) => {
        if (cancelled) return;
        launchRunDoneRef.current.add(launchKey); // hit or miss: one resolved attempt wins
        const rec = launchRunId ? runs.find((r) => r.id === launchRunId) : undefined;
        const ghost = launchGhostId ? runs.find((r) => r.id === launchGhostId) : undefined;
        if (rec) simRunRef.current.startRun(rec);
        // loadGhost guards identity (same farm, not the primary) and defers
        // its fold until the replay context lands inside startRun.
        if (rec && ghost && ghost.id !== rec.id) simRunRef.current.loadGhost(ghost);
      })
      .catch(() => {
        // Missing/failed run load is a silent no-op — the world stays legacy.
      });
    return () => {
      cancelled = true;
    };
  }, [launchRunId, launchGhostId, farmId]);

  // ?ffvis2d activation (DEV only): one STARTED demo per mount — the done
  // marker is set only after the create resolves, so StrictMode's cancelled
  // first pass can't swallow the second (same contract as the launch effect
  // above; the first pass's persisted record is a harmless dev artifact).
  const vis2dDoneRef = useRef(false);
  useEffect(() => {
    if (!vis2d || vis2dDoneRef.current) return;
    const environmentId = editor.scope.kind === 'env' ? editor.environment?.id : undefined;
    if (ENV_RECORDS_ENABLED && !environmentId) return;
    let cancelled = false;
    apiFetch
      .createSimRun({
        farmId,
        ...(ENV_RECORDS_ENABLED && environmentId ? { environmentId } : {}),
        scenario: vis2d === 'baseline' ? 'baseline' : 'drought',
        dayCount: 90,
        seed: 7,
        startDate: '2026-09-01',
      })
      .then((rec) => {
        if (cancelled) return;
        vis2dDoneRef.current = true;
        simRunRef.current.startRun(rec);
        // seekDay before the replay context lands is safe: the controller
        // stashes it as pendingSeek and folds when the context arrives.
        simRunRef.current.seekDay(vis2dDay);
        editor.toggleSimMoisture();
        editor.toggleSimStress();
        editor.toggleSimReady();
      })
      .catch(() => {
        // Best-effort demo: a failed compose leaves the plain blueprint.
      });
    return () => {
      cancelled = true;
    };
    // Launch params are read once per mount; the toggles are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.environment?.id, editor.scope.kind, farmId, vis2d]);

  // Run list for the in-world Compare picker (Phase 4): explicit queryFn —
  // the QueryClient's hostile default + staleTime:Infinity make casual
  // queries a trap (HANDOFF trap). Shares the Simulations page's cache key,
  // so a run created there appears here on the next mount.
  const { data: allRuns = [] } = useQuery({
    queryKey: ['sim-runs', farmId],
    queryFn: () => apiFetch.listSimRuns(farmId),
  });
  const { data: seasons = [] } = useQuery<SeasonRecord[]>({
    queryKey: ['seasons', farmId],
    queryFn: () => apiFetch.listSeasons(farmId),
    enabled: CAMPAIGN_ENABLED,
  });
  const rotationIndex = useMemo(
    () => rotationIndexFromSeasons(seasons, allRuns),
    [allRuns, seasons],
  );
  const rotationWarnings = useMemo(() => Object.fromEntries(seasons.map((season) => {
    const warnedCells = new Set<string>();
    for (const harvest of season.harvests ?? []) {
      const environmentId = harvest.environmentId ?? season.environmentIds[0] ?? '';
      const target = harvest.target ?? { kind: 'floor' as const };
      const hint = rotationHint(rotationIndex, environmentId, target, harvest.cell, harvest.family, season.year);
      if (hint?.warning) warnedCells.add(rotationCellKey(environmentId, target, harvest.cell));
    }
    return [season.id, warnedCells.size];
  })), [rotationIndex, seasons]);
  const campaignYear = Math.max(
    new Date().getUTCFullYear(),
    ...seasons.map((season) => season.year + 1),
  );
  const currentRotationHint = CAMPAIGN_ENABLED && editor.environment && editor.hoverKey && editor.activeCrop?.family
    ? rotationHint(rotationIndex, editor.environment.id, editor.activeTarget, editor.hoverKey, editor.activeCrop.family, campaignYear)
    : null;
  const previewSeason = async (input: CampaignCloseInput): Promise<CampaignPreview> => {
    if (input.startDate.slice(0, 4) !== String(input.year) || input.endDate.slice(0, 4) !== String(input.year)) {
      throw new Error('The season dates must fall within its selected calendar year.');
    }
    const selected = input.runIds.map((id) => allRuns.find((run) => run.id === id));
    if (selected.some((run) => !run)) throw new Error('A selected run is no longer available.');
    const selectedRuns = selected.filter((run): run is RunRecord => run !== undefined);
    const outsideWindow = selectedRuns.find((run) =>
      run.config.startDate < input.startDate || runDateISO(run, run.config.dayCount - 1) > input.endDate,
    );
    if (outsideWindow) throw new Error(`${outsideWindow.label} does not fit inside ${input.startDate}–${input.endDate}.`);
    return buildSeasonPreview(selectedRuns, { compostAppsByScope: input.compostAppsByScope });
  };
  const saveSeason = async (input: CampaignCloseInput, preview: CampaignPreview): Promise<SeasonRecord> => {
    if (!CAMPAIGN_ENABLED) throw new Error('Campaign features are disabled.');
    const saved = await apiFetch.saveSeason(makeSeasonRecord({
      farmId,
      year: input.year,
      label: input.label,
      startDate: input.startDate,
      endDate: input.endDate,
      updatedAt: new Date().toISOString(),
    }, preview));
    await queryClient.invalidateQueries({ queryKey: ['seasons', farmId] });
    return saved;
  };
  const startNextPlan = (season: SeasonRecord) => editor.startNextPlan(season.environmentIds);
  const cacheSavedRun = (saved: RunRecord) => {
    queryClient.setQueryData<RunRecord[]>(['sim-runs', farmId], (current) =>
      [saved, ...(current ?? allRuns).filter((run) => run.id !== saved.id)].slice(0, 40),
    );
  };
  const saveFork = async () => {
    if (!TIMELINE_ENABLED) return;
    const controller = simRunRef.current;
    const parent = controller.record;
    if (!parent) return;
    controller.pause();
    const afterDayCount = controller.simStateRef.current?.dayIndex ?? controller.dayIndex;
    const parentConfigSnapshot = JSON.stringify(parent.config);
    const firstUncompletedDate = runDateISO(parent, afterDayCount);
    const futureInterventions = parent.config.interventions.filter((intervention) =>
      isForkManagementIntervention(intervention) && interventionDate(intervention) >= firstUncompletedDate,
    );
    setForkSaving(true);
    try {
      const fork = forkRun(parent, afterDayCount, { interventions: futureInterventions }, controller.ctx ?? undefined);
      const saved = await apiFetch.saveSimRun(fork);
      cacheSavedRun(saved);
      const currentController = simRunRef.current;
      const currentParent = currentController.record;
      const currentDay = currentController.simStateRef.current?.dayIndex ?? currentController.dayIndex;
      if (currentParent?.id === parent.id && JSON.stringify(currentParent.config) === parentConfigSnapshot && currentDay === afterDayCount) {
        const ghost = currentController.ghostRecord;
        currentController.startRun(saved);
        currentController.seekDay(afterDayCount);
        if (ghost) currentController.loadGhost(ghost);
      }
      toast.success(`Saved ${saved.label}`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setForkSaving(false);
    }
  };
  const calculateEnsemble = async () => {
    if (!TIMELINE_ENABLED || !farm) return;
    const controller = simRunRef.current;
    const active = controller.record;
    if (!active) return;
    ensembleAbortRef.current?.abort();
    const abortController = new AbortController();
    ensembleAbortRef.current = abortController;
    const configSnapshot = JSON.stringify(active.config);
    const activeId = active.id;
    const isCurrentRequest = () => ensembleAbortRef.current === abortController && !abortController.signal.aborted;
    const isCurrentRun = () => {
      const current = simRunRef.current.record;
      return current?.id === activeId && JSON.stringify(current.config) === configSnapshot;
    };
    setRunEnsemble({ status: 'loading-weather', completed: 0, total: 0 });
    try {
      const seasons = await fetchSeasonEnsembles(farm.lat, farm.lng);
      if (!isCurrentRequest() || !isCurrentRun()) return;
      if (!seasons) {
        if (isCurrentRun()) {
          setRunEnsemble({ status: 'unavailable', completed: 0, total: 0, message: 'Fewer than three complete historical weather windows are available for this location.' });
        }
        return;
      }
      const { key, result, unavailableReason } = await runEnsembleInWorker(active.config, seasons, {
        maxYears: 10,
        ctx: controller.ctx ?? undefined,
        persistedConfig: true,
        signal: abortController.signal,
        onProgress: (completed, total) => {
          if (isCurrentRequest() && isCurrentRun()) {
            setRunEnsemble({ status: 'running', completed, total });
          }
        },
      });
      if (!isCurrentRequest()) return;
      if (!result) {
        if (isCurrentRun()) {
          setRunEnsemble({ status: 'unavailable', completed: 0, total: 0, message: unavailableReason ?? 'Fewer than three complete historical weather windows are available for this location.' });
        }
        return;
      }
      const current = simRunRef.current.record;
      if (!current || !isCurrentRun()) {
        if (current?.id === activeId) setRunEnsemble({ status: 'idle', completed: 0, total: 0 });
        return;
      }
      if (simRunRef.current.unsavedChanges) {
        setRunEnsemble({ status: 'ready', completed: result.years.length, total: result.years.length, result, persisted: false });
        return;
      }
      setRunEnsemble({ status: 'saving', completed: result.years.length, total: result.years.length, result });
      const saved = await apiFetch.saveSimRun({
        ...current,
        ensembleCache: { key, configKey: ensembleConfigKey(current.config, controller.ctx ?? undefined), result },
      });
      cacheSavedRun(saved);
      if (isCurrentRequest() && isCurrentRun()) {
        setRunEnsemble({ status: 'ready', completed: result.years.length, total: result.years.length, result: saved.ensembleCache?.result ?? result, persisted: true });
      }
    } catch (error) {
      if (isCurrentRequest() && isCurrentRun()) {
        if ((error as Error).name === 'AbortError') {
          setRunEnsemble({ status: 'idle', completed: 0, total: 0 });
        } else {
          setRunEnsemble({ status: 'error', completed: 0, total: 0, message: (error as Error).message });
        }
      }
    } finally {
      if (ensembleAbortRef.current === abortController) ensembleAbortRef.current = null;
    }
  };
  const cancelEnsemble = () => {
    if (!ensembleAbortRef.current) return;
    ensembleAbortRef.current.abort();
    ensembleAbortRef.current = null;
    setRunEnsemble({ status: 'cancelled', completed: 0, total: 0 });
  };
  const runCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const run of allRuns) {
      const environmentId = run.config.environment?.id;
      if (environmentId) counts[environmentId] = (counts[environmentId] ?? 0) + 1;
    }
    return counts;
  }, [allRuns]);

  const [viewMode, setViewMode] = useState<'blueprint' | 'world'>(() => {
    // Test hook for headless verification (tools/appshot.mjs): ?ffview=world
    // opens the 3D view immediately, no click required. Harmless in normal use.
    const ffview = new URLSearchParams(window.location.search).get('ffview');
    if (ffview === 'world') return 'world';
    if (ffview === 'blueprint') return 'blueprint';
    try {
      if (sessionStorage.getItem('ff-open-world-once') === String(farmId)) {
        sessionStorage.removeItem('ff-open-world-once');
        return 'world';
      }
    } catch { /* ignore private/restricted storage */ }
    return 'blueprint';
  });

  const [cinema, setCinema] = useState(false);
  const [studioMode, setStudioMode] = useState(false);
  const [railTab, setRailTab] = useState<'build' | 'insights' | 'starters'>('build');
  const [buildTab, setBuildTab] = useState<'plants' | 'structures'>('plants');
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupArchetype, setSetupArchetype] = useState<ArchetypeId>('open-field');
  const [creatingWorld, setCreatingWorld] = useState(false);
  const [captureOpen, setCaptureOpen] = useState(false);

  // Measure the desktop split container so the resizable inspector rail always leaves >=360px for the canvas.
  useEffect(() => {
    const el = designerSplitRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const w = Math.round(el.getBoundingClientRect().width);
      if (w > 0) setSplitWidthPx(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isLoading, viewMode, editor.scope.kind]);

  // Keep the Build sub-tab synced with the active tool so clicking "Place a
  // Raised Bed" or picking Structure/Plant switches directly to that palette.
  useEffect(() => {
    if (editor.tool === 'asset' || ((editor.tool === 'rect' || editor.tool === 'line' || editor.tool === 'fill') && editor.rectMode === 'asset')) {
      setBuildTab('structures');
    } else if (editor.tool === 'brush' || ((editor.tool === 'rect' || editor.tool === 'line' || editor.tool === 'fill') && editor.rectMode === 'plants')) {
      setBuildTab('plants');
    }
  }, [editor.tool, editor.rectMode]);

  // The 3D world claims left-drag for the camera only while the Select tool is
  // active (paint tools bind drag for strokes). The editor defaults to Brush,
  // which would leave the world view unrotatable on arrival — so entering the
  // world always resets to Select; the guard keeps an in-view tool switch from
  // being snapped back on re-render. Picking a paint tool afterwards re-claims
  // the drag for painting, in 3D as in blueprint. `setTool` is a useState
  // setter (stable), so this runs exactly on view switches.
  useEffect(() => {
    if (viewMode === 'world') {
      if (editor.tool !== 'select') editor.setTool('select');
    } else {
      setCinema(false);
      setStudioMode(false);
    }
  }, [viewMode, farmId, editor.setTool]);

  // `h` toggles cinema and `Tab` toggles full-bleed 3D Studio Edit mode in the world view;
  // Escape stays reserved for flight/walk.
  useEffect(() => {
    if (viewMode !== 'world') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (isInputCaptured()) return; // flight owns the keyboard
      if (e.key.toLowerCase() === 'h') {
        e.preventDefault();
        setStudioMode(false);
        setCinema((c) => !c);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        setCinema(false);
        setStudioMode((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode]);

  if (isLoading) {
    return <div className="p-6"><Skeleton className="h-[75vh] w-full" /></div>;
  }
  if (!farm) return <div className="p-6">Farm not found.</div>;
  const currentPlan = planRef.current;
  const siteScope = editor.featureEnabled && editor.scope.kind === 'site';
  if (siteScope) {
    const empty = editor.environments.length === 0;
    const hasUpdatedDemoWorlds = missingUpdatedDemoWorlds(farmId, editor.sitePlan).length > 0;
    const createWorld = async (input: Parameters<typeof editor.createWorld>[0], starter: Parameters<typeof editor.createWorld>[1]) => {
      setCreatingWorld(true);
      try {
        await editor.createWorld(input, starter);
        setSetupOpen(false);
        setViewMode('blueprint');
      } finally {
        setCreatingWorld(false);
      }
    };
    const openSetup = (initialArchetype: ArchetypeId = 'open-field') => {
      setSetupArchetype(initialArchetype);
      setSetupOpen(true);
    };
    return (
      <div className="flex flex-col gap-4 p-4 lg:p-6 xl:h-full xl:min-h-0" data-testid="site-planner">
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => navigate('/')}><ArrowLeft className="w-4 h-4" /></Button>
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-2 text-xl font-bold"><MapIcon className="h-5 w-5 text-primary" /> Site · {farm.name}</h1>
            <p className="truncate text-sm text-muted-foreground">Choose a growing world or arrange the site footprint.</p>
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="Site edit history">
            <Button variant="outline" size="sm" className="gap-1.5" onClick={editor.undo} disabled={editor.undoRef.current.length === 0} aria-label="Undo site change" title="Undo (Ctrl+Z)">
              <Undo2 className="h-3.5 w-3.5" /><span>Undo</span>
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={editor.redo} disabled={editor.redoRef.current.length === 0} aria-label="Redo site change" title="Redo (Ctrl+Shift+Z)">
              <Redo2 className="h-3.5 w-3.5" /><span>Redo</span>
            </Button>
          </div>
          {!empty && <Button size="sm" onClick={() => openSetup()}>Add growing world</Button>}
          {!empty && hasUpdatedDemoWorlds && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => { void editor.loadUpdatedDemoWorlds().catch((error) => toast.error((error as Error).message)); }}
            >
              Load updated demo worlds
            </Button>
          )}
        </div>
        {editor.staleSelectionId && (
          <div className="rounded-md border border-amber-600/40 bg-amber-500/10 px-3 py-2 text-sm" role="status">
            The previously selected world “{editor.staleSelectionId}” is no longer on this site. Choose an existing world below.
          </div>
        )}
        {empty ? (
          <GrowingWorldSetup farmId={farmId} onCreate={createWorld} creating={creatingWorld} />
        ) : (
          <>
            {setupOpen && <GrowingWorldSetup key={setupArchetype} farmId={farmId} onCreate={createWorld} onCancel={() => setSetupOpen(false)} creating={creatingWorld} initialArchetype={setupArchetype} />}
            <SiteOverview
              site={editor.sitePlan}
              environments={editor.environments}
              selectedEnvironmentId={editor.selectedEnvironmentId}
              runCounts={runCounts}
              onAddWorld={(initialArchetype) => openSetup(initialArchetype)}
              onEnterWorld={editor.selectEnvironment}
              onMoveWorld={editor.moveWorld}
              onSaveWorld={editor.saveWorld}
              onDuplicateWorld={editor.duplicateWorld}
              onDeleteWorld={editor.deleteWorld}
            />
            {!empty && (
              <CampaignPanel
                runs={allRuns}
                seasons={seasons}
                rotationWarnings={rotationWarnings}
                onPreview={previewSeason}
                onSaveSeason={saveSeason}
                onStartNextPlan={startNextPlan}
              />
            )}
          </>
        )}
      </div>
    );
  }
  if (!currentPlan) return <div className="p-6">Plan not found.</div>;
  const cinemaOn = cinema && viewMode === 'world';
  const studioOn = studioMode && viewMode === 'world';
  // Keep 3D world views cleanly full-bleed so default 3D stays strictly read-only
  // (no 2D draw toolbar or click-to-paint crop/structure palettes leaking beside 3D);
  // clicking "3D Edit" (Tab) opens the dedicated floating 3D Studio dock & palettes.
  const fullBleedWorld = viewMode === 'world' || cinemaOn || studioOn;
  const openSimulation = () => {
    if (viewMode === 'world') {
      // The world owns its Simulation drawer; open it through its trigger so
      // the path Design → 3D → Simulate stays one click from the header.
      const simButton = document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"][title*="Date, time"]');
      simButton?.click();
      return;
    }
    navigate(`/farms/${farmId}/simulations`);
  };

  const railDynamicMax = Math.max(
    PANE_SPECS.designerRailWidthPx.min,
    Math.min(PANE_SPECS.designerRailWidthPx.max, splitWidthPx - 372),
  );
  const railWidthPx = clampPaneSize('designerRailWidthPx', layout.designerRailWidthPx, railDynamicMax);

  return (
    <div className="flex flex-col space-y-3 p-3 sm:space-y-4 sm:p-4 lg:p-6 xl:h-full xl:min-h-0">
      <div className="flex flex-col gap-2">
        {/* Row 1: Identity + Primary View Switcher & Save Status (fixed left/right anchors across worlds) */}
        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" aria-label="Back to dashboard" onClick={() => navigate('/')}>
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <div className="min-w-0 flex-1 overflow-hidden">
              <h1 className="flex items-center gap-1.5 text-lg font-bold leading-tight sm:gap-2 sm:text-xl">
                <MapIcon className="h-4 w-4 shrink-0 text-primary sm:h-5 sm:w-5" />
                <span className="truncate">{editor.environment?.label ?? 'Plot Designer'}</span>
              </h1>
              <p className="truncate text-xs text-muted-foreground sm:text-sm">
                {editor.environment
                  ? `${farm.name} · ${archetypes[editor.environment.archetype].label} · ${formatDim(editor.environment.widthM, editor.environment.heightM, units)} · ${editor.activeTargetLabel} · ${editor.environment.cellM * 100} cm cells`
                  : `${farm.name} · ${formatDim(currentPlan.widthM, currentPlan.heightM, units)} · 25 cm cells`}
                {editor.environment && !editor.environment.layout?.growingSpaces.length &&
                  (editor.archetype === 'warehouse-vertical' || editor.archetype === 'container-farm') && ' · Tier planning unavailable'}
                {cinemaOn && ' · Cinema (H to exit)'}
                {studioOn && ' · 3D Edit Mode (Tab to exit)'}
              </p>
            </div>
          </div>
          <div className="flex w-full shrink-0 items-center justify-between gap-2 sm:w-auto sm:justify-end">
            <ViewToggle mode={viewMode} onChange={setViewMode} />
            <div className="flex items-center gap-2">
              <Badge
                variant={saveState === 'error' ? 'destructive' : saveState === 'dirty' ? 'terracotta' : 'secondary'}
                role={saveState === 'error' ? 'alert' : undefined}
                className="gap-1 whitespace-nowrap"
              >
                {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? `Saved ${savedAt ?? ''}` : saveState === 'dirty' ? 'Unsaved' : saveState === 'error' ? 'Save failed' : 'Ready'}
                {saveState === 'saved' && <Check className="w-3 h-3" />}
              </Badge>
              {saveState === 'error' && (
                <Button size="sm" variant="outline" title={editor.saveError ?? undefined} onClick={() => { void editor.flushAutosave(); }}>
                  Retry save
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Disciplined Context & Action Strip (Site/World/Level left · Add world/Simulate right) */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {editor.featureEnabled && editor.scope.kind === 'env' && editor.environment && (
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 sm:flex-nowrap sm:gap-2">
              <Button size="sm" variant="outline" className="h-8 shrink-0 px-2.5 text-xs sm:h-9 sm:px-3" onClick={editor.showSite}>
                Site
              </Button>
              <Select value={editor.environment.id} onValueChange={editor.selectEnvironment}>
                <SelectTrigger className="h-8 min-w-0 flex-1 text-xs sm:h-9 sm:w-[200px] sm:flex-none [&>span]:truncate" aria-label="Selected growing world">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {editor.environments.map((environment) => (
                    <SelectItem key={environment.id} value={environment.id}>{environment.label} · {archetypes[environment.archetype].label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={editor.activeTargetKey} onValueChange={editor.selectTarget}>
                <SelectTrigger className="h-8 w-[108px] shrink-0 text-xs sm:h-9 sm:w-[160px] [&>span]:truncate" aria-label="Selected growing level">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {editor.targetOptions.map((option) => (
                    <SelectItem key={option.key} value={option.key}>{option.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
            {editor.featureEnabled && editor.scope.kind === 'env' && editor.environment && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 px-2.5 text-xs sm:h-9 sm:px-3"
                onClick={() => { editor.showSite(); setSetupArchetype('open-field'); setSetupOpen(true); }}
              >
                Add world
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-2.5 text-xs sm:h-9 sm:px-3"
              onClick={openSimulation}
              title={viewMode === 'world' ? 'Open simulation controls' : 'Open the Simulations page'}
            >
              <Play className="h-3.5 w-3.5 text-terracotta" /> Simulate
            </Button>
          </div>
        </div>
      </div>

      {captureOpen && !fullBleedWorld && (
        <QuickCapturePanel
          farmId={farmId}
          environmentId={editor.environment?.id}
          crops={editor.crops}
          onClose={() => setCaptureOpen(false)}
          onTracePhoto={(file) => {
            void editor.uploadUnderlay(file);
            setViewMode('blueprint');
            setCaptureOpen(false);
          }}
          onApplyParsedContext={(ctx) => {
            if (ctx.mentionedCrops[0]) {
              editor.setActiveCropId(ctx.mentionedCrops[0].cropId);
              editor.setTool('brush');
            }
            if (ctx.dimensionsM) {
              editor.setDraftWidth(ctx.dimensionsM.widthM);
              editor.setDraftHeight(ctx.dimensionsM.heightM);
              editor.setSettingsOpen(true);
            }
            if (ctx.surface && editor.scope.kind === 'legacy') {
              editor.setDraftSurface(ctx.surface);
            }
          }}
        />
      )}

      <div
        ref={designerSplitRef}
        className={cn(
          'grid gap-4 xl:flex-1 xl:min-h-0',
          !fullBleedWorld && 'xl:gap-0 xl:grid-cols-[minmax(0,1fr)_12px_var(--designer-rail-w,360px)]',
        )}
        style={
          !fullBleedWorld
            ? ({ '--designer-rail-w': `${railWidthPx}px` } as React.CSSProperties)
            : undefined
        }
      >
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-card-border bg-card shadow-card">
          {!fullBleedWorld && (
            <DesignerToolbar
              editor={editor}
              viewMode={viewMode}
              captureOpen={captureOpen}
              onToggleCapture={() => setCaptureOpen((open) => !open)}
            />
          )}
          {viewMode === 'blueprint' ? (
            <BlueprintCanvas editor={editor} onOpenStarters={() => setRailTab('starters')} />
          ) : (
            <Suspense fallback={
              <div className="flex h-[60dvh] min-h-[320px] items-center justify-center bg-muted/30 xl:h-auto xl:min-h-0 xl:flex-1">
                <div className="text-center space-y-2">
                  <Skeleton className="mx-auto h-8 w-8 rounded-full" />
                  <p className="text-sm text-muted-foreground">Loading 3D world…</p>
                </div>
              </div>
            }>
              <World3D
                editor={editor}
                cinema={cinema}
                onToggleCinema={() => {
                  setStudioMode(false);
                  setCinema((c) => !c);
                }}
                studioMode={studioMode}
                onToggleStudioMode={() => {
                  setCinema(false);
                  setStudioMode((s) => !s);
                }}
                simRun={simRun}
                compareRuns={allRuns}
                onSaveFork={saveFork}
                forkSaving={forkSaving}
                runEnsemble={runEnsemble}
                onCalculateEnsemble={calculateEnsemble}
                onCancelEnsemble={cancelEnsemble}
                runEventsRef={runEventsRef}
              />
            </Suspense>
          )}
        </div>

        {!fullBleedWorld && (
          <ResizeHandle
            orientation="vertical"
            invert
            value={railWidthPx}
            min={PANE_SPECS.designerRailWidthPx.min}
            max={railDynamicMax}
            defaultValue={PANE_SPECS.designerRailWidthPx.default}
            label="Resize inspector rail"
            testId="designer-rail-resize-handle"
            className="hidden xl:flex"
            onChange={(next) => setPaneSize('designerRailWidthPx', next, railDynamicMax)}
            onReset={() => resetPaneSize('designerRailWidthPx')}
          />
        )}

        {!fullBleedWorld && (
          <div data-testid="designer-rail" className="flex min-h-0 min-w-0 flex-col gap-3">
            {/* Compact 3-tab inspector rail: keeps Crops + Assets immediately visible
                above the fold without burying them beneath starter templates or
                forcing endless vertical scroll. */}
            <div
              className="grid grid-cols-3 gap-1 rounded-xl border border-sidebar-border bg-sidebar p-1"
              role="tablist"
              aria-label="Designer panels"
            >
              <button
                type="button"
                role="tab"
                aria-selected={railTab === 'build'}
                onClick={() => setRailTab('build')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  railTab === 'build'
                    ? 'border border-card-border bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Palette className="h-3.5 w-3.5 text-primary" /> Build
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === 'insights'}
                onClick={() => setRailTab('insights')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  railTab === 'insights'
                    ? 'border border-card-border bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5 text-teal" />
                <span>Insights</span>
                {editor.stats && editor.stats.perCrop.length > 0 && (
                  <span className="rounded-full bg-terracotta-muted px-1.5 text-[10px] font-semibold tabular-nums text-terracotta-ink">
                    {editor.stats.perCrop.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={railTab === 'starters'}
                onClick={() => setRailTab('starters')}
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  railTab === 'starters'
                    ? 'border border-card-border bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5 text-terracotta" /> Starters
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
              {railTab === 'build' && (
                <>
                  <div className="grid grid-cols-2 gap-1 rounded-lg border border-sidebar-border bg-sidebar p-0.5" role="tablist" aria-label="Build palette">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={buildTab === 'plants'}
                      onClick={() => {
                        setBuildTab('plants');
                        if (editor.tool === 'asset') editor.setTool('brush');
                      }}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                        buildTab === 'plants'
                          ? 'border border-card-border bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Plants
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={buildTab === 'structures'}
                      onClick={() => {
                        setBuildTab('structures');
                        if (editor.tool === 'brush') editor.setTool('asset');
                      }}
                      className={`rounded-md px-2 py-1 text-xs font-medium transition-colors ${
                        buildTab === 'structures'
                          ? 'border border-card-border bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Beds & Structures
                    </button>
                  </div>
                  {buildTab === 'plants' ? <CropPalette editor={editor} /> : <AssetPalette editor={editor} />}
                  <SelectionPanel editor={editor} />
                </>
              )}
              {railTab === 'insights' && (
                <>
                  <StatsPanel editor={editor} />
                  <PairingsPanel editor={editor} />
                  <GrowingSystemsPanel editor={editor} />
                  <CampaignPanel
                    runs={allRuns}
                    seasons={seasons}
                    rotationHint={currentRotationHint}
                    rotationWarnings={rotationWarnings}
                    onPreview={previewSeason}
                    onSaveSeason={saveSeason}
                    onStartNextPlan={startNextPlan}
                  />
                </>
              )}
              {railTab === 'starters' && (
                <TemplatesCard editor={editor} />
              )}
            </div>
          </div>
        )}
      </div>

      {/* DES-009: oversized fills confirm before committing, matching the
          template-apply bar (a 400-cell fill is more destructive than a
          24-cell template). */}
      <AlertDialog
        open={editor.pendingFill !== null}
        onOpenChange={(open) => {
          if (!open) editor.cancelFill();
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fill {editor.pendingFill?.region.length ?? 0} cells?</AlertDialogTitle>
            <AlertDialogDescription>
              The flood fill touched {editor.pendingFill?.region.length ?? 0} cells — above the
              {' '}{FILL_CONFIRM_THRESHOLD}-cell confirm threshold. This replaces the whole connected
              region; Undo (Ctrl/Cmd+Z) restores it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={editor.cancelFill}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={editor.confirmFill}>Fill region</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
