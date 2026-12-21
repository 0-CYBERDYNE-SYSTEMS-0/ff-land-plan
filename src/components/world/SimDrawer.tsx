import { X } from 'lucide-react';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { SCENARIOS } from '@/lib/scenario-params';
import { TIMELINE_ENABLED } from '@/lib/featureFlags';
import { clampPaneSize, PANE_SPECS } from '@/lib/paneLayout';
import type { ScenarioType, WeatherCurrent } from '@/types';
import type { ComparisonMetric, DailyEnvironment, EnsembleBand, EnvSourceTag, Intervention, RunComparison, RunEnsembleResult } from '@/lib/sim';
import type { EnvironmentClimateDay } from '@/lib/sim/environment-climate';
import { yieldMassUnit } from '@/lib/sim';
import type { ApplyInterventionResult, CellDiagnosticRow, SimRunTimeline } from '@/hooks/useSimRun';
import type { RunModelSupport } from '@/lib/sim/model-inputs';
import { cn } from '@/lib/utils';
import { formatRain, formatTemp } from '@/lib/units';
import { usePaneLayout } from '@/hooks/usePaneLayout';
import { useUnits } from '@/hooks/useUnits';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';

export interface CropProgressRow {
  id: number;
  name: string;
  /** Optional display label disambiguating sow dates, e.g. "Tomato · Mar 2". */
  label?: string;
  /** Raw sow date ("" when undated); part of the React key so same-name rows stay unique. */
  plantedAt?: string;
  targetKey?: string;
  targetLabel?: string;
  stage: number;
  /** False when the run has only an endpoint and no sourced intermediate stage map. */
  stageAvailable?: boolean;
  pct: number;
  stress: number;
}

/** Provenance for the growth model's seasonal baseline temperature. */
export interface ClimateBaselineInfo {
  tempC: number;
  source: 'era5-normals' | 'default-20c';
}

/** Moisture-band tint shared by the 3D overlay and this legend (spec §3.3:
 * overlays respect the draw budget — one batch per band, ≤4 draws). */
export const MOISTURE_BANDS: { maxFrac: number; color: string; label: string }[] = [
  { maxFrac: 0.25, color: '#92400e', label: 'dry < 25%' },
  { maxFrac: 0.5, color: '#ca8a04', label: '25–50%' },
  { maxFrac: 0.75, color: '#65a30d', label: '50–75%' },
  { maxFrac: 1.01, color: '#2563eb', label: 'wet > 75%' },
];

/** Short provenance labels for environment source tags (chip pattern). */
const TAG_LABEL: Record<EnvSourceTag, string> = {
  'open-meteo-archive': 'ERA5 archive',
  'open-meteo-historical-forecast': 'NWP recent',
  'nasa-power': 'NASA POWER',
  'open-meteo-forecast': 'forecast',
  'nws-observation': 'NWS METAR',
  'pws-assimilated': 'PWS calibrated',
  'era5-normals': 'ERA5 normals',
  'model-estimate': 'estimate',
  'scenario-delta': 'scenario',
  default: 'default',
};

const TAG_TITLE: Record<EnvSourceTag, string> = {
  'open-meteo-archive': 'Observed ERA5 reanalysis value (Open-Meteo archive)',
  'open-meteo-historical-forecast': 'Recent NWP bridge covering the 6-day ERA5 ingest lag',
  'nasa-power': 'NASA POWER daily temperature or precipitation input',
  'open-meteo-forecast': 'Live 16-day forecast-backed day (Open-Meteo)',
  'nws-observation': 'NOAA National Weather Service nearby station observation',
  'pws-assimilated': 'NWP weather bias-calibrated against on-farm weather station observations',
  'era5-normals': 'Synthesized from ERA5 climate normals (monthly means)',
  'model-estimate': 'Documented v1 proxy formula',
  'scenario-delta': 'Run scenario applied on top of the raw source',
  default: 'Built-in documented fallback (no site data)',
};

function SourceTag({ tag }: { tag: EnvSourceTag | null }) {
  if (tag === null) return null;
  return (
    <span
      title={TAG_TITLE[tag]}
      className="ml-1 inline-block rounded bg-muted px-1 py-px text-[9px] uppercase tracking-wide text-muted-foreground"
    >
      {TAG_LABEL[tag]}
    </span>
  );
}

const r1 = (v: number) => Math.round(v * 10) / 10;

export interface RunEnsemblePanelState {
  status: 'idle' | 'loading-weather' | 'running' | 'saving' | 'ready' | 'unavailable' | 'error' | 'cancelled';
  completed: number;
  total: number;
  message?: string;
  result?: RunEnsembleResult;
  persisted?: boolean;
}

function signedDelta(metric: ComparisonMetric, unit: string, digits = 1): string {
  if (metric.delta === null) return 'Unavailable';
  const sign = metric.delta > 0 ? '+' : '';
  return `${sign}${metric.delta.toFixed(digits)} ${unit}`;
}

function EnsembleBandMetric({ label, band, unit, digits = 1 }: {
  label: string;
  band: EnsembleBand;
  unit: string;
  digits?: number;
}) {
  if (band.samples < 3) {
    return (
      <div className="rounded bg-muted/50 px-2 py-1">
        <div className="text-[10px] text-muted-foreground">{label}</div>
        <div className="mt-1 text-[9px] text-muted-foreground">Fewer than 3 values · n={band.samples}</div>
      </div>
    );
  }
  const fmt = (value: number | null) => value === null ? '—' : value.toFixed(digits);
  const marker = band.p10 === null || band.p50 === null || band.p90 === null || band.p10 === band.p90
    ? 50
    : Math.min(100, Math.max(0, ((band.p50 - band.p10) / (band.p90 - band.p10)) * 100));
  const bandLabel = `p10 ${fmt(band.p10)} to p90 ${fmt(band.p90)} ${unit}; p50 ${fmt(band.p50)} ${unit}`;
  return (
    <div className="rounded bg-muted/50 px-2 py-1">
      <div className="text-[10px] text-muted-foreground">{label}</div>
      <div className="mt-1 flex items-center gap-1 text-[9px] tabular-nums">
        <span>p10 {fmt(band.p10)}</span>
        <div className="relative h-1.5 min-w-0 flex-1 rounded-full bg-muted" role="img" aria-label={bandLabel}>
          <span className="absolute inset-0 rounded-full bg-primary/30" />
          <span className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-primary" style={{ left: `${marker}%` }} />
        </div>
        <span>p90 {fmt(band.p90)} {unit} · n={band.samples}</span>
      </div>
      <div className="text-[9px] text-muted-foreground">p50 {fmt(band.p50)} {unit}</div>
    </div>
  );
}

function EnsemblePanel({ state, onRun, onCancel }: { state?: RunEnsemblePanelState; onRun?: () => void; onCancel?: () => void }) {
  if (!onRun) return null;
  const status = state?.status ?? 'idle';
  const busy = status === 'loading-weather' || status === 'running' || status === 'saving';
  const result = state?.result;
  const progressPct = state?.total ? Math.min(100, Math.round((state.completed / state.total) * 100)) : 0;
  const source = result?.source === 'era5' ? 'ERA5 archive' : result?.source === 'nasa-power' ? 'NASA POWER' : null;

  return (
    <div className="mt-3 border-t border-primary/20 pt-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-foreground/80">Historical range</span>
        <span className="flex items-center gap-1">
          {busy && status !== 'saving' && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-destructive"
            >
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={onRun}
            disabled={busy}
            className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-primary hover:text-primary-foreground disabled:opacity-50"
          >
            {busy ? 'Working…' : result ? 'Recalculate' : 'Calculate'}
          </button>
        </span>
      </div>
      {status === 'loading-weather' && <p className="mt-1 text-[10px] text-muted-foreground">Loading historical weather…</p>}
      {status === 'running' && (
        <div className="mt-1" role="progressbar" aria-label="Historical ensemble progress" aria-valuemin={0} aria-valuemax={state?.total ?? 0} aria-valuenow={state?.completed ?? 0}>
          <div className="h-1.5 overflow-hidden rounded bg-muted">
            <div className="h-full bg-primary transition-[width]" style={{ width: `${progressPct}%` }} />
          </div>
          <p className="mt-1 text-[10px] text-muted-foreground">Year {state?.completed ?? 0} of {state?.total ?? 0}</p>
        </div>
      )}
      {status === 'saving' && <p className="mt-1 text-[10px] text-muted-foreground">Saving range with this run…</p>}
      {status === 'cancelled' && <p role="status" className="mt-1 text-[10px] text-muted-foreground">Historical calculation cancelled.</p>}
      {(status === 'unavailable' || status === 'error') && (
        <p role="status" className="mt-1 text-[10px] text-muted-foreground">
          {state?.message ?? (status === 'error' ? 'Could not calculate the historical range.' : 'Fewer than three complete historical windows are available.')}
        </p>
      )}
      {result && (
        <>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <EnsembleBandMetric label="Yield" band={result.totalYieldKg} unit="kg" />
            <EnsembleBandMetric label="Harvest-ready day" band={result.harvestReadyDay} unit="days" digits={0} />
            <EnsembleBandMetric label="Water use" band={result.waterUseMm} unit="mm" />
          </div>
          <p className="mt-1 text-[9px] leading-snug text-muted-foreground">
            p50 is the typical year. The p10–p90 band covers {result.years.length} historical weather years under the same management; this is not a forecast. Source: {source}.
          </p>
          {result.limitations && result.limitations.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-3 text-[9px] leading-snug text-muted-foreground">
              {result.limitations.map((limitation) => <li key={limitation}>{limitation}</li>)}
            </ul>
          )}
          {state?.persisted === false && (
            <p className="mt-1 text-[9px] text-amber-700 dark:text-amber-300">Session-only while run changes are unsaved. Save as a fork to preserve the run; calculate again to store its range.</p>
          )}
        </>
      )}
    </div>
  );
}

// --- In-world intervention authoring (spec §3.2/§3.3, presentational) ------
// All form state is UNCONTROLLED DOM state (FormData at submit time); the
// date input re-defaults to the current sim day via a keyed remount. The
// transient status flash writes textContent imperatively — no hooks here.

const MS_DAY = 86_400_000;

function dayNumberOf(iso: string): number {
  const t = new Date(`${iso}T00:00:00Z`).getTime();
  return Number.isFinite(t) ? Math.floor(t / MS_DAY) : NaN;
}

function isoOfDayNumber(n: number): string {
  return new Date(n * MS_DAY).toISOString().slice(0, 10);
}

/** Documented authoring ranges shown as the form hint (ecosystem.ts: nKgHa
 * 60–150 lands visibly; irrigation 1–50 mm moves the bucket). */
const IRRIGATE_MM_RANGE = { min: 1, max: 50, fallback: 20 } as const;
const FERTILIZE_NKGHA_RANGE = { min: 10, max: 200, sweet: '60–150', fallback: 100 } as const;

function interventionLabel(m: { kind: string; mm?: number; nKgHa?: number; litres?: number }): string {
  switch (m.kind) {
    case 'irrigate':
      return `irrigate · ${m.mm} mm`;
    case 'fertilize':
      return `fertilize · ${m.nKgHa} kg/ha N`;
    case 'refill-water':
      return `refill water · ${m.litres ?? 0} L`;
    case 'plant':
      return 'plant';
    case 'harvest':
      return 'harvest';
    case 'surface':
      return 'surface change';
    case 'weather':
      return 'weather shift';
    default:
      return m.kind;
  }
}

let ivStatusTimer: ReturnType<typeof setTimeout> | undefined;

export interface SimDrawerProps {
  open: boolean;
  onClose: () => void;
  scrubDate: string;
  onScrubDate: (iso: string) => void;
  onToday: () => void;
  seasonDay: number | null;
  seasonComplete: boolean;
  onJumpSeasonStart: () => void;
  onDismissSeason: () => void;
  timeOfDay: number;
  onTimeOfDay: (v: number) => void;
  autoTime: boolean;
  onAutoTime: (v: boolean) => void;
  playing: boolean;
  simSpeed: 1 | 7 | 30;
  onSimSpeed: (v: 1 | 7 | 30) => void;
  scenario: ScenarioType;
  onScenario: (s: ScenarioType) => void;
  /** Run mode pins the scenario (it is baked into the RunRecord). */
  scenarioLocked?: boolean;
  weather: WeatherCurrent | null;
  weatherCached: boolean;
  /** Optional provenance chip: seasonal baseline temp the growth model uses. */
  climateBaseline?: ClimateBaselineInfo;
  cropProgress: CropProgressRow[];
  // --- Run transport (RunInspector, spec §3.3) — all presentational ---
  runLabel?: string;
  runModelSupport?: RunModelSupport;
  runTimeline?: SimRunTimeline;
  runPlaying?: boolean;
  runEnded?: boolean;
  /** Simulated days per real second while a run plays. */
  runSpeed?: number;
  onRunPlay?: () => void;
  onRunPause?: () => void;
  onRunStop?: () => void;
  onRunSeek?: (day: number) => void;
  onRunSpeed?: (daysPerSec: number) => void;
  /** Env provenance for the day that produced the current state. */
  dayProvenance?: DailyEnvironment['provenance'];
  /** Per-row driver breakdown, keyed cropId|plantedAt (run mode). */
  cellDiagnostics?: CellDiagnosticRow[];
  selectedRowKey?: string | null;
  onSelectRow?: (key: string | null) => void;
  /** Moisture-band overlay toggle (run mode, ≤4 extra draw calls). */
  showMoisture?: boolean;
  onToggleMoisture?: (v: boolean) => void;
  /** True when the in-session amended config diverges from the stored
   * RunRecord; it can be promoted into a saved fork while timeline is enabled. */
  runUnsaved?: boolean;
  onSaveFork?: () => void;
  forkSaving?: boolean;
  runComparison?: RunComparison;
  runEnsemble?: RunEnsemblePanelState;
  onCalculateEnsemble?: () => void;
  onCancelEnsemble?: () => void;
  /** Author an intervention on the active run — present only in run mode;
   * the whole Interventions section renders only when set. Returns the
   * controller's verdict so the form can flash a confirmation or reason. */
  onAddIntervention?: (iv: Intervention) => ApplyInterventionResult;
  /** Live Play/Pause transport for NON-run mode (World3D's dock state).
   * Optional: when absent the in-drawer toggle simply does not render, so
   * existing callers and the static tests need no changes. */
  onTogglePlay?: () => void;
  /** The run's daily environment — readable weather row in Today's
   * environment (run mode; World3D passes runDayEnv's result). */
  todayEnv?: DailyEnvironment;
  /** Optional explicit live interior climate (otherwise read from todayEnv/runTimeline). */
  indoorClimate?: EnvironmentClimateDay;
  /** Optional explicit live water store level in litres (otherwise read from runTimeline). */
  waterStoreL?: number;
  /** Optional physical water store capacity in litres (otherwise read from runTimeline). */
  waterStoreCapacityL?: number;
  // --- Compare block (spec §3.5 Phase 4, presentational) ---
  /** Other runs of the same farm offered as ghost candidates (the active
   * primary already filtered out by World3D). */
  compareRuns?: { id: string; label: string; scenario: string; dateRange: string }[];
  /** Label of the active ghost comparison, if any. */
  ghostLabel?: string;
  /** True when the ghost's season ended before the primary's current day. */
  ghostCapped?: boolean;
  onLoadGhost?: (id: string) => void;
  onClearGhost?: () => void;
  containerWidthPx?: number;
}

export function formatTimeOfDay(t: number): string {
  const hours = Math.floor(t * 24) % 24;
  const minutes = Math.floor(((t * 24) % 1) * 60);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function DiagnosticsPanel({ diag }: { diag: CellDiagnosticRow }) {
  const s = diag.stress;
  const lightStress = s.light ?? 0;
  const stressed = s.water > 0 || s.heat > 0 || s.cold > 0 || s.nitrogen > 0 || lightStress > 0.1;
  const gddPct = Math.round((diag.gddAccumC / Math.max(1, diag.gddRequiredC)) * 100);
  return (
    <div className="mt-1 rounded-md border border-border bg-muted/30 p-2 text-[11px] leading-relaxed">
      <div className="font-medium text-foreground">{diag.cropName} · {diag.targetLabel} — drivers today</div>
      <ul className="mt-1 space-y-0.5 text-muted-foreground">
        <li>
          {diag.gddLabel} {r1(diag.gddAccumC)} / {r1(diag.gddRequiredC)} °C·day ({gddPct}%)
          · +{diag.todayGddC === null ? '—' : r1(diag.todayGddC)} today
          <SourceTag tag={diag.sources.temp} />
        </li>
        <li>
          {diag.bucketMm === null || diag.awcCapMm === null || diag.awcMmPerCm === null
            || diag.rootDepthCm === null || diag.moistureFrac === null
            ? 'root-zone storage unavailable'
            : <>bucket {r1(diag.bucketMm)} / {r1(diag.awcCapMm)} mm · AWC {diag.awcMmPerCm} mm/cm × {diag.rootDepthCm} cm ({Math.round(diag.moistureFrac * 100)}%)</>}
        </li>
        <li>
          ET0 {diag.todayEtMm === null ? '—' : r1(diag.todayEtMm)} mm
          <SourceTag tag={diag.sources.eto} />
          · rain source
          <SourceTag tag={diag.sources.precip} />
        </li>
        <li>nitrogen {r1(diag.nitrogenKgHa)} kg/ha</li>
        {s.heat > 0 && (
          <li className="text-amber-600">
            heat stress {r1(s.heat)} · tMax {diag.todayTMaxC === null ? '—' : r1(diag.todayTMaxC)} °C &gt; max {diag.cropMaxTempC} °C
          </li>
        )}
        {s.cold > 0 && (
          <li className="text-sky-600">
            cold stress {r1(s.cold)} · tMin {diag.todayTMinC === null ? '—' : r1(diag.todayTMinC)} °C &lt; min {diag.cropMinTempC} °C
          </li>
        )}
        {s.water > 0 && (
          <li className="text-amber-600">
            water stress {r1(s.water)} · bucket {diag.moistureFrac === null ? 'unavailable' : `${Math.round(diag.moistureFrac * 100)}% full`}
          </li>
        )}
        {s.nitrogen > 0 && <li className="text-amber-600">nitrogen stress {r1(s.nitrogen)}</li>}
        {lightStress > 0.1 && (
          <li className="text-amber-600">
            light stress {r1(lightStress)} · low DLI (add or brighten grow lights)
          </li>
        )}
        {!stressed && <li className="text-muted-foreground/80">no stress — weather inside the crop's bands</li>}
      </ul>
    </div>
  );
}

export function SimDrawer({
  open,
  onClose,
  scrubDate,
  onScrubDate,
  onToday,
  seasonComplete,
  onJumpSeasonStart,
  onDismissSeason,
  timeOfDay,
  onTimeOfDay,
  autoTime,
  onAutoTime,
  playing,
  simSpeed,
  onSimSpeed,
  scenario,
  onScenario,
  scenarioLocked,
  weather,
  weatherCached,
  climateBaseline,
  cropProgress,
  runLabel,
  runModelSupport,
  runTimeline,
  runPlaying,
  runEnded,
  runSpeed,
  onRunPlay,
  onRunPause,
  onRunStop,
  onRunSeek,
  onRunSpeed,
  dayProvenance,
  cellDiagnostics,
  selectedRowKey,
  onSelectRow,
  showMoisture,
  onToggleMoisture,
  runUnsaved,
  onSaveFork,
  forkSaving,
  runComparison,
  runEnsemble,
  onCalculateEnsemble,
  onCancelEnsemble,
  onAddIntervention,
  onTogglePlay,
  todayEnv,
  indoorClimate,
  waterStoreL,
  waterStoreCapacityL,
  compareRuns,
  ghostLabel,
  ghostCapped,
  onLoadGhost,
  onClearGhost,
  containerWidthPx = 1280,
}: SimDrawerProps) {
  const { units } = useUnits();
  const { layout, setPaneSize, resetPaneSize } = usePaneLayout();
  const drawerMaxWidth = Math.max(
    PANE_SPECS.worldDrawerWidthPx.min,
    Math.min(PANE_SPECS.worldDrawerWidthPx.max, containerWidthPx - 200),
  );
  const drawerWidthPx = clampPaneSize('worldDrawerWidthPx', layout.worldDrawerWidthPx, drawerMaxWidth);

  const handleTimeOfDay = ([v]: number[]) => {
    onTimeOfDay(v);
    onAutoTime(false);
  };

  const days = Math.max(1, runTimeline?.days ?? 1);
  const runTransportAvailable = runModelSupport?.canReplay !== false;
  const comparisonYieldUnit = yieldMassUnit(runComparison?.yieldBasis);
  const comparisonYieldLabel = comparisonYieldUnit === 'kg DM' ? 'Harvestable dry matter' : 'Yield';
  const cropModelLabel = runModelSupport?.model === 'crop-model-v2' ? 'v2'
    : runModelSupport?.model === 'crop-model-v3' ? 'v3'
      : runModelSupport?.model === 'crop-model-v4' ? 'v4' : undefined;
  const eventDots = (runTimeline?.events ?? []).filter(
    (e) => e.kind === 'stress-onset' || e.kind === 'harvest-ready',
  );
  const assimilationEvents = (runTimeline?.events ?? []).filter((event) => event.kind === 'assimilated');
  // With a single growing target (outdoor floor is the common case) the
  // target label adds nothing to every row — strip the " · Floor" suffix.
  const singleTarget =
    cropProgress.length > 0 &&
    cropProgress.every((row) => (row.targetKey ?? 'floor') === (cropProgress[0]?.targetKey ?? 'floor'));
  const liveClimate = indoorClimate ?? todayEnv?.climate ?? runTimeline?.climate;
  const liveWaterStoreL = waterStoreL ?? runTimeline?.waterStoreL;
  const liveWaterStoreCapacityL = waterStoreCapacityL ?? runTimeline?.waterStoreCapacityL;
  const canRefillWater =
    liveWaterStoreL !== undefined &&
    (liveWaterStoreCapacityL === undefined || liveWaterStoreCapacityL > 0);

  // Intervention form season bounds: in run mode `scrubDate` IS the current
  // sim date (World3D passes runDateISO), so the season starts dayIndex days
  // earlier and spans runTimeline.days. The form date defaults to the current
  // sim day, clamped into the season (an ended run's scrubDate sits one past
  // the end — hence the clamp rather than a raw pass-through).
  const ivSeasonStartDay = runTimeline ? dayNumberOf(scrubDate) - runTimeline.dayIndex : 0;
  const ivSeasonEndDay = ivSeasonStartDay + days - 1;
  const ivStartISO = isoOfDayNumber(ivSeasonStartDay);
  const ivEndISO = isoOfDayNumber(ivSeasonEndDay);
  const ivDefaultDate = (() => {
    const cur = dayNumberOf(scrubDate);
    if (!Number.isFinite(cur)) return ivStartISO;
    return isoOfDayNumber(Math.min(ivSeasonEndDay, Math.max(ivSeasonStartDay, cur)));
  })();

  return (
    <>
      {open && (
        <div
          className="absolute inset-0 z-[140] bg-black/25"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <div
        role="dialog"
        aria-label="Simulation controls"
        aria-hidden={!open}
        data-testid="world-sim-drawer"
        style={{ '--sim-drawer-w': `${drawerWidthPx}px` } as React.CSSProperties}
        className={cn(
          'absolute inset-y-0 right-0 z-[150] flex w-72 sm:w-80 xl:w-[var(--sim-drawer-w,320px)] max-w-[85%] flex-col border-l border-border bg-background/95 shadow-lg backdrop-blur-sm transition-transform duration-200',
          'max-xl:inset-x-0 max-xl:bottom-0 max-xl:top-auto max-xl:max-h-[60dvh] max-xl:w-full max-xl:max-w-none max-xl:rounded-t-xl max-xl:border-l-0 max-xl:border-t',
          open
            ? 'pointer-events-auto translate-x-0 max-xl:translate-y-0'
            : 'pointer-events-none translate-x-full max-xl:translate-x-0 max-xl:translate-y-full',
        )}
      >
        <ResizeHandle
          orientation="vertical"
          invert
          value={drawerWidthPx}
          min={PANE_SPECS.worldDrawerWidthPx.min}
          max={drawerMaxWidth}
          defaultValue={PANE_SPECS.worldDrawerWidthPx.default}
          label="Resize simulation drawer"
          testId="sim-drawer-resize-handle"
          className="hidden xl:flex absolute inset-y-0 left-0 z-10 w-2.5"
          onChange={(next) => setPaneSize('worldDrawerWidthPx', next, drawerMaxWidth)}
          onReset={() => resetPaneSize('worldDrawerWidthPx')}
        />
        {runModelSupport && (!runModelSupport.canReplay || runModelSupport.status === 'qualified') && (
          <div role="status" className="shrink-0 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-900 dark:text-amber-100">
            <div className="font-semibold">
              {cropModelLabel && runModelSupport.canReplay
                ? `Qualified ${cropModelLabel} estimate`
                : cropModelLabel
                  ? 'Crop estimate unavailable'
                  : 'Saved summary preserved'}
            </div>
            <p className="mt-0.5">
              {cropModelLabel && runModelSupport.canReplay
                ? `This ${cropModelLabel} dry-matter estimate is qualified; independent measured accuracy remains UNVERIFIED.`
                : cropModelLabel
                  ? 'This model version cannot replay these frozen inputs; its saved summary is left unchanged.'
                : 'This saved record has no supported frozen model version or complete inputs; its stored summary is unchanged.'}
            </p>
            {runModelSupport.reasons.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {runModelSupport.reasons.map((reason) => <li key={reason}>{reason}</li>)}
              </ul>
            )}
          </div>
        )}
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">Simulation</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close simulation controls"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 p-4">
          {!runTimeline && onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              aria-pressed={playing}
              title={playing ? 'Pause the growing season' : 'Play the growing season forward'}
              className={cn(
                'flex w-full shrink-0 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors',
                playing
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-primary/12 text-primary hover:bg-primary hover:text-primary-foreground',
              )}
            >
              {playing ? '⏸ Pause' : '▶ Simulate'}
            </button>
          )}
          {seasonComplete && (
            <div className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <p>Every planted crop has matured — playback paused 14 sim days after full maturity.</p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={onJumpSeasonStart}
                  className="flex-1 rounded bg-amber-500 px-2 py-1 text-xs font-medium text-white hover:bg-amber-600"
                >
                  Jump to season start
                </button>
                <button
                  type="button"
                  onClick={onDismissSeason}
                  className="flex-1 rounded bg-muted px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Keep watching
                </button>
              </div>
            </div>
          )}

          {runTimeline && (
            <div className="shrink-0 rounded-lg border border-primary/30 bg-primary/5 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-semibold" title={runLabel}>
                  {runLabel ?? 'Simulation run'}
                </span>
                {runEnded ? (
                  <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                    complete
                  </span>
                ) : (
                  <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-primary">
                    run
                  </span>
                )}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                {runTransportAvailable && (
                  <button
                    type="button"
                    onClick={runPlaying ? onRunPause : onRunPlay}
                    disabled={runEnded}
                    title={runEnded ? 'Run complete' : runPlaying ? 'Pause the run' : 'Play the run'}
                    className={cn(
                      'min-w-[72px] rounded px-2 py-1 text-xs font-medium',
                      runEnded
                        ? 'bg-muted text-muted-foreground/60'
                        : runPlaying
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:bg-primary hover:text-primary-foreground',
                    )}
                  >
                    {runPlaying ? '⏸ Pause' : '▶ Play'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRunStop}
                  title="Exit the run — back to the live season projection"
                  className="rounded bg-muted px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  ⏹ Exit
                </button>
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                  Day {Math.min(runTimeline.dayIndex, runTimeline.days)} of {runTimeline.days}
                </span>
              </div>
              <div className="relative mt-3">
                {runTransportAvailable && (
                  <Slider
                    aria-label="Seek to run day"
                    value={[Math.min(runTimeline.dayIndex, runTimeline.days)]}
                    min={0}
                    max={runTimeline.days}
                    step={1}
                    onValueChange={(v) => onRunSeek?.(v[0] ?? 0)}
                  />
                )}
                <div className="pointer-events-none absolute inset-x-2 top-1/2 h-0 -translate-y-1/2">
                  {runTimeline.interventions.map((m, i) => (
                    <span
                      key={`iv-${i}`}
                      title={`Day ${m.day}: ${m.kind}`}
                      style={{ left: `${(Math.min(m.day, days) / days) * 100}%` }}
                      className="absolute h-2 w-px -translate-x-1/2 bg-foreground/40"
                    />
                  ))}
                  {eventDots.map((m, i) => (
                    <span
                      key={`ev-${i}`}
                      title={`Day ${m.day}: ${m.kind.replace('-', ' ')}`}
                      style={{ left: `${(Math.min(m.day, days) / days) * 100}%` }}
                      className={cn(
                        'absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-background',
                        m.kind === 'harvest-ready' ? 'bg-green-500' : 'bg-amber-500',
                      )}
                    />
                  ))}
                </div>
              </div>
              {eventDots.length > 0 && (
                <div className="mt-1 flex items-center gap-2 text-[9px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-green-500" />Harvest
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-amber-500" />Stress
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden className="h-2 w-px bg-foreground/40" />Watered
                  </span>
                </div>
              )}
              {assimilationEvents.length > 0 && (
                <details className="mt-2 rounded-md border border-border/70 bg-muted/30 px-2 py-1.5">
                  <summary className="cursor-pointer text-[10px] font-medium text-foreground/80">
                    Observation corrections · {assimilationEvents.length}
                  </summary>
                  <p className="mt-1 text-[9px] text-muted-foreground">Innovation = observation minus the model before correction.</p>
                  <ul className="mt-1 max-h-28 space-y-1 overflow-y-auto text-[10px]">
                    {assimilationEvents.slice(-8).reverse().map((event, index) => (
                      <li key={`${event.day}:${event.metric ?? 'observation'}:${index}`} className="border-t border-border/50 pt-1">
                        <span className="font-medium">Day {event.day + 1} · {(event.metric ?? 'measurement').replace(/([A-Z])/g, ' $1').toLowerCase()}</span>
                        {event.innovation !== undefined && <span className="ml-1 text-muted-foreground tabular-nums">innovation {event.innovation > 0 ? '+' : ''}{event.innovation.toFixed(3)}</span>}
                        <span className="block text-[9px] text-muted-foreground">{event.message}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {runTransportAvailable && (
                <div className="mt-1.5 flex items-center gap-2">
                  <span id="ff-run-speed-label" className="shrink-0 text-xs text-muted-foreground">
                    Speed
                  </span>
                  <Select
                    value={String(runSpeed != null && runSpeed >= 15 ? 30 : runSpeed != null && runSpeed >= 4 ? 7 : 1)}
                    onValueChange={(v) => onRunSpeed?.(Number(v))}
                  >
                    <SelectTrigger
                      aria-labelledby="ff-run-speed-label"
                      title="Simulated days per real second"
                      className="h-7 min-w-0 flex-1 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    {/* Portal renders at body level: lift above the z-[150] drawer */}
                    <SelectContent className="z-[200]">
                      <SelectItem value="1">1 day/s</SelectItem>
                      <SelectItem value="7">1 week/s</SelectItem>
                      <SelectItem value="30">1 month/s</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              )}
              {onToggleMoisture && (
                <div className="mt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">Moisture overlay</span>
                    <button
                      type="button"
                      onClick={() => onToggleMoisture(!showMoisture)}
                      aria-pressed={showMoisture}
                      title="Tint planted cells by soil-water bucket fill (4 bands)"
                      className={cn(
                        'rounded px-1.5 py-0.5 text-[10px] font-medium',
                        showMoisture ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                      )}
                    >
                      {showMoisture ? 'On' : 'Off'}
                    </button>
                  </div>
                  {showMoisture && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                      {MOISTURE_BANDS.map((b) => (
                        <span key={b.label} className="flex items-center gap-0.5">
                          <span
                            aria-hidden
                            className="inline-block h-2 w-2 rounded-sm"
                            style={{ backgroundColor: b.color }}
                          />
                          {b.label}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {(compareRuns || ghostLabel) && (
                <div className="mt-3 border-t border-primary/20 pt-2">
                  <span className="text-xs font-medium text-foreground/80">Compare</span>
                  {ghostLabel ? (
                    <div className="mt-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-[11px] text-muted-foreground" title={ghostLabel}>
                          👻 ghost · {ghostLabel}
                        </span>
                        <button
                          type="button"
                          onClick={onClearGhost}
                          title="Remove the ghost comparison and its plants"
                          className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-primary hover:text-primary-foreground"
                        >
                          Clear
                        </button>
                      </div>
                      <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                        solid = {runLabel ?? 'primary run'} · ghost = {ghostLabel}
                        {ghostCapped && ' · ghost season ended'}
                      </p>
                      {TIMELINE_ENABLED && runComparison && (
                        <div className="mt-2 rounded-md bg-muted/50 p-2" title={`${runComparison.b.label} minus ${runComparison.a.label}`}>
                          <div className="mb-1 text-[10px] font-medium text-foreground/80">Delta · B − A ({runComparison.b.label} − {runComparison.a.label})</div>
                          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                            <span className="text-muted-foreground">{comparisonYieldUnit ? `${comparisonYieldLabel} (${comparisonYieldUnit})` : 'Yield (not comparable)'}</span><span className="text-right tabular-nums">{signedDelta(runComparison.totalYieldKg, comparisonYieldUnit ?? '')}</span>
                            <span className="text-muted-foreground">Water</span><span className="text-right tabular-nums">{signedDelta(runComparison.waterUseMm, 'mm')}</span>
                            <span className="text-muted-foreground">Stress cell-days</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressCellDays, 'days', 0)}</span>
                            <span className="text-muted-foreground">Harvest-ready day</span><span className="text-right tabular-nums">{signedDelta(runComparison.harvestReadyDay, 'days', 0)}</span>
                            <span className="text-muted-foreground">Outbreak days</span><span className="text-right tabular-nums">{signedDelta(runComparison.outbreakDays, 'days', 0)}</span>
                          </div>
                          <details className="mt-1 border-t border-border/60 pt-1">
                            <summary className="cursor-pointer text-[9px] font-medium text-muted-foreground">Stress by cause · B − A</summary>
                            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[9px]">
                              <span className="text-muted-foreground">Water</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressDays.water, 'cell-days', 0)}</span>
                              <span className="text-muted-foreground">Heat</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressDays.heat, 'cell-days', 0)}</span>
                              <span className="text-muted-foreground">Cold</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressDays.cold, 'cell-days', 0)}</span>
                              <span className="text-muted-foreground">Nitrogen</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressDays.nitrogen, 'cell-days', 0)}</span>
                              <span className="text-muted-foreground">Light</span><span className="text-right tabular-nums">{signedDelta(runComparison.stressDays.light, 'cell-days', 0)}</span>
                            </div>
                          </details>
                        </div>
                      )}
                    </div>
                  ) : compareRuns && compareRuns.length > 0 ? (
                    // Native select (the drawer's uncontrolled-form pattern):
                    // fires the load and resets — it is an action, not a state.
                    <select
                      key={compareRuns.map((r) => r.id).join(',')}
                      defaultValue=""
                      aria-label="Compare against another run"
                      title="Overlay another run of this farm as a ghost in the world"
                      onChange={(e) => {
                        const id = e.target.value;
                        e.target.value = '';
                        if (id) onLoadGhost?.(id);
                      }}
                      className="mt-1 h-7 w-full rounded-md border border-input bg-background px-1 text-xs"
                    >
                      <option value="">Compare against…</option>
                      {compareRuns.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label} · {r.scenario} · {r.dateRange}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="mt-1 text-[10px] leading-snug text-muted-foreground">
                      No replayable comparison runs are available. Saved runs without compatible frozen model inputs cannot be loaded as ghosts.
                    </p>
                  )}
                </div>
              )}
              {onAddIntervention && (
                <div className="mt-3 border-t border-primary/20 pt-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-foreground/80">Interventions</span>
                    {runUnsaved && (
                      <span
                        title="Session-only what-if: changes stay in this session until you click Save as fork"
                        className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-amber-600"
                      >
                        unsaved
                      </span>
                    )}
                    {TIMELINE_ENABLED && runUnsaved && onSaveFork && (
                      <button
                        type="button"
                        onClick={onSaveFork}
                        disabled={forkSaving}
                        title="Save the current what-if as a new run, frozen at this day"
                        className="rounded bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground disabled:opacity-50"
                      >
                        {forkSaving ? 'Saving…' : 'Save as fork'}
                      </button>
                    )}
                  </div>
                  {(runTimeline?.interventions.length ?? 0) > 0 ? (
                    <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto pr-1 text-[11px] text-muted-foreground">
                      {runTimeline?.interventions.map((m, i) => (
                        <li key={`${m.day}-${m.kind}-${i}`} className="flex items-center gap-1.5">
                          <span className="shrink-0 tabular-nums text-foreground/70">D{m.day}</span>
                          <span className="min-w-0 flex-1 truncate">{interventionLabel(m)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-1 text-[11px] text-muted-foreground">None yet — add water or fertilizer.</p>
                  )}
                  <form
                    className="mt-2 space-y-1.5"
                    onSubmit={(e) => {
                      const form = e.currentTarget;
                      e.preventDefault();
                      const data = new FormData(form);
                      const kind = String(data.get('ff-iv-kind') ?? 'irrigate');
                      const picked = dayNumberOf(String(data.get('ff-iv-date') ?? ''));
                      const day = Math.min(
                        ivSeasonEndDay,
                        Math.max(ivSeasonStartDay, Number.isFinite(picked) ? picked : ivSeasonStartDay + runTimeline.dayIndex),
                      );
                      const raw = Number(data.get('ff-iv-amount'));
                      const base = Number.isFinite(raw)
                        ? raw
                        : kind === 'fertilize'
                          ? FERTILIZE_NKGHA_RANGE.fallback
                          : IRRIGATE_MM_RANGE.fallback;
                      const amount =
                        kind === 'fertilize'
                          ? Math.min(FERTILIZE_NKGHA_RANGE.max, Math.max(FERTILIZE_NKGHA_RANGE.min, base))
                          : Math.min(IRRIGATE_MM_RANGE.max, Math.max(IRRIGATE_MM_RANGE.min, base));
                      const iv: Intervention =
                        kind === 'fertilize'
                          ? { kind: 'fertilize', date: isoOfDayNumber(day), nKgHa: amount, allTargets: true }
                          : { kind: 'irrigate', date: isoOfDayNumber(day), mm: amount, allTargets: true };
                      const res = onAddIntervention(iv);
                      const el = form.querySelector<HTMLParagraphElement>('[data-ff-iv-status]');
                      if (el) {
                        if (res.ok) {
                          el.textContent =
                            runTimeline.dayIndex >= runTimeline.days
                              ? `Added at day ${res.day} — the run has ended; seek back to watch it apply.`
                              : res.affectsPastDays
                                ? `Added at day ${res.day} — history re-folded; that's the point of a twin.`
                                : `Added at day ${res.day} — applies when the run reaches it.`;
                          el.className = 'text-[10px] leading-snug text-primary';
                        } else {
                          el.textContent = res.error ?? 'Could not add the intervention.';
                          el.className = 'text-[10px] leading-snug text-destructive';
                        }
                        if (ivStatusTimer !== undefined) clearTimeout(ivStatusTimer);
                        ivStatusTimer = setTimeout(() => {
                          el.textContent = '';
                        }, 6000);
                      }
                      // Keep kind/amount/date for repeat entries — resetting
                      // made back-to-back fertilizing re-type everything. The
                      // date re-defaults on day change via the key remount.
                    }}
                  >
                    {/* Two clean rows: kind+amount, then date+Add — a single
                        row clipped the MM/DD/YYYY picker in the narrow drawer. */}
                    <div className="flex items-center gap-1.5">
                      <select
                        name="ff-iv-kind"
                        defaultValue="irrigate"
                        aria-label="Intervention kind"
                        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1 text-xs"
                      >
                        <option value="irrigate">Irrigate</option>
                        <option value="fertilize">Fertilize</option>
                      </select>
                      <input
                        name="ff-iv-amount"
                        type="number"
                        defaultValue={IRRIGATE_MM_RANGE.fallback}
                        min="1"
                        step="any"
                        aria-label="Amount (mm water or kg/ha N)"
                        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs tabular-nums"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        key={runTimeline.dayIndex}
                        name="ff-iv-date"
                        type="date"
                        defaultValue={ivDefaultDate}
                        min={ivStartISO}
                        max={ivEndISO}
                        aria-label="Intervention date"
                        className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-1 text-xs"
                      />
                      <button
                        type="submit"
                        title="Amend this run's interventions and replay to the current day"
                        className="h-7 shrink-0 rounded bg-primary px-2 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        Add
                      </button>
                    </div>
                    <p className="text-[10px] leading-snug text-muted-foreground">
                      Add extra watering ({IRRIGATE_MM_RANGE.min}–{IRRIGATE_MM_RANGE.max} mm) or fertilizer on any day of the season.
                    </p>
                    <p data-ff-iv-status aria-live="polite" className="text-[10px] leading-snug" />
                  </form>
                  {canRefillWater && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded border border-border/60 bg-background/60 px-2 py-1 text-[11px]">
                      <span className="tabular-nums text-muted-foreground">
                        Water store:{' '}
                        <span className="font-medium text-foreground">
                          {Math.round(liveWaterStoreL)}
                          {liveWaterStoreCapacityL !== undefined ? ` / ${Math.round(liveWaterStoreCapacityL)}` : ''} L
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const cap = liveWaterStoreCapacityL;
                          const litres =
                            cap !== undefined && cap > 0
                              ? Math.max(1, Math.ceil(cap - liveWaterStoreL) || cap)
                              : 100;
                          onAddIntervention({ kind: 'refill-water', date: ivDefaultDate, litres });
                        }}
                        className="shrink-0 rounded bg-primary/15 px-2 py-0.5 text-[10px] font-medium text-primary hover:bg-primary hover:text-primary-foreground"
                      >
                        Refill water
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex shrink-0 items-center gap-2">
            <label htmlFor="ff-sim-date" className="w-20 shrink-0 text-xs text-muted-foreground">
              Date
            </label>
            <input
              id="ff-sim-date"
              type="date"
              value={scrubDate}
              onChange={(e) => onScrubDate(e.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs"
            />
            <button
              type="button"
              onClick={onToday}
              className="rounded bg-muted px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              {runTimeline ? 'Start' : 'Today'}
            </button>
          </div>

          <div className="shrink-0">
            <div className="flex items-center justify-between">
              <span id="ff-sim-time-label" className="text-xs text-muted-foreground">
                Time of day
              </span>
              <span className="text-xs tabular-nums text-muted-foreground">
                {formatTimeOfDay(timeOfDay)}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <Slider
                aria-labelledby="ff-sim-time-label"
                value={[timeOfDay]}
                onValueChange={handleTimeOfDay}
                min={0}
                max={1}
                step={0.01}
              />
              <button
                type="button"
                onClick={() => onAutoTime(!autoTime)}
                aria-pressed={autoTime}
                title={autoTime ? 'Time follows the simulation clock' : 'Time set manually'}
                className={cn(
                  'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium',
                  autoTime ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {autoTime ? 'Auto' : 'Manual'}
              </button>
            </div>
          </div>

          {!runTimeline && (
            <div className="flex shrink-0 items-center gap-2">
              <span id="ff-sim-speed-label" className="w-20 shrink-0 text-xs text-muted-foreground">
                Speed
              </span>
              <Select value={String(simSpeed)} onValueChange={(v) => onSimSpeed(Number(v) as 1 | 7 | 30)}>
                <SelectTrigger
                  aria-labelledby="ff-sim-speed-label"
                  title="Simulated days per real second"
                  className="h-8 min-w-0 flex-1 text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                {/* Portal renders at body level: lift above the z-[150] drawer */}
                <SelectContent className="z-[200]">
                  <SelectItem value="1">1×/day</SelectItem>
                  <SelectItem value="7">1×/week</SelectItem>
                  <SelectItem value="30">1×/month</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          {!runTimeline && (
            <div className="flex shrink-0 items-center gap-2">
              <span id="ff-sim-scenario-label" className="w-20 shrink-0 text-xs text-muted-foreground">
                Scenario
              </span>
              <Select value={scenario} onValueChange={(v) => onScenario(v as ScenarioType)} disabled={scenarioLocked}>
                <SelectTrigger
                  aria-labelledby="ff-sim-scenario-label"
                  title={scenarioLocked ? 'Fixed by the active run' : 'Stress scenario'}
                  className="h-8 min-w-0 flex-1 text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[200]">
                  {(Object.keys(SCENARIOS) as ScenarioType[]).map((s) => (
                    <SelectItem key={s} value={s}>
                      {SCENARIOS[s].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {liveClimate && (
            <div
              className="shrink-0 rounded-md border border-border/70 bg-muted/40 p-2"
              data-testid="indoor-climate-card"
            >
              <div className="mb-1 flex items-center justify-between text-[10px] font-medium text-foreground/80">
                <span>Indoor climate</span>
                <span className="text-[9px] uppercase tracking-wide text-muted-foreground">
                  {liveClimate.provenance.derivedFrom}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                <span className="text-muted-foreground">Indoor Temp</span>
                <span className="text-right font-medium text-foreground">
                  {formatTemp(liveClimate.tMinC, units, 0)}–{formatTemp(liveClimate.tMaxC, units, 0)}
                </span>
                <span className="text-muted-foreground">RH</span>
                <span className="text-right font-medium text-foreground">
                  {Math.round(liveClimate.rhPct)}%
                </span>
                <span className="text-muted-foreground">VPD</span>
                <span className="text-right font-medium text-foreground">
                  {liveClimate.vpdKPa.toFixed(2)} kPa
                </span>
                <span className="text-muted-foreground">DLI</span>
                <span className="text-right font-medium text-foreground">
                  {liveClimate.dliAvailable ? `${liveClimate.dliMol.toFixed(1)} mol` : '—'}
                </span>
                <span className="text-muted-foreground">CO₂</span>
                <span className="text-right font-medium text-foreground">
                  {Math.round(liveClimate.co2Ppm)} ppm
                </span>
              </div>
            </div>
          )}

          {(dayProvenance || (runTimeline && TIMELINE_ENABLED && onCalculateEnsemble)) && (
            <div className="shrink-0">
              <span className="text-xs text-muted-foreground">Today's environment</span>
              {todayEnv && (
                <div className="mt-1 text-[11px] tabular-nums text-foreground/80">
                  High {formatTemp(todayEnv.tMaxC, units, 0)} · Low {formatTemp(todayEnv.tMinC, units, 0)} · Rain{' '}
                  {formatRain(todayEnv.precipMm, units)}
                </div>
              )}
              <details className="mt-1 rounded-md border border-border/60 bg-muted/30 px-2 py-1.5">
                <summary className="cursor-pointer text-[10px] font-medium text-foreground/80">
                  Model details &amp; historical range
                </summary>
                {dayProvenance && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {(
                      [
                        ['tmin', dayProvenance.tMinC],
                        ['tmax', dayProvenance.tMaxC],
                        ['rain', dayProvenance.precipMm],
                        ['ET0', dayProvenance.etoMm],
                      ] as [string, EnvSourceTag][]
                    ).map(([label, tag]) => (
                      <span
                        key={label}
                        title={`${label}: ${TAG_TITLE[tag]}`}
                        className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground"
                      >
                        {label} · {TAG_LABEL[tag]}
                      </span>
                    ))}
                  </div>
                )}
                {runTimeline && TIMELINE_ENABLED && (
                  <EnsemblePanel state={runEnsemble} onRun={onCalculateEnsemble} onCancel={onCancelEnsemble} />
                )}
              </details>
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center justify-between gap-2">
              <span className="text-xs text-muted-foreground">
                Crop growth{runTimeline ? ' (run state)' : ''}
              </span>
              {climateBaseline && (
                <span
                  title="Seasonal baseline temperature the growth model uses for this farm"
                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground"
                >
                  baseline {climateBaseline.tempC.toFixed(climateBaseline.source === 'era5-normals' ? 1 : 0)} °C ·{' '}
                  {climateBaseline.source === 'era5-normals' ? 'ERA5' : 'default'}
                </span>
              )}
            </div>
            <div className="mt-1 min-h-0 flex-1 overflow-y-auto rounded-md border border-border p-2">
              {cropProgress.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nothing planted yet.</p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {cropProgress.map((row) => {
                    const targetKey = row.targetKey ?? 'floor';
                    const fullLabel = row.label ?? row.name;
                    const displayLabel =
                      singleTarget && row.targetLabel && fullLabel.endsWith(` · ${row.targetLabel}`)
                        ? fullLabel.slice(0, fullLabel.length - (row.targetLabel.length + 3))
                        : fullLabel;
                    const rowKey = `${row.id}|${row.plantedAt ?? ''}|${targetKey}|${row.label ?? ''}`;
                    const selected = selectedRowKey === rowKey;
                    const diag = cellDiagnostics?.find((d) =>
                      d.cropId === row.id && d.plantedAt === (row.plantedAt ?? '') && d.targetKey === targetKey,
                    );
                    return (
                      <div key={rowKey}>
                        <button
                          type="button"
                          onClick={() => onSelectRow?.(selected ? null : rowKey)}
                          title={cellDiagnostics ? 'Click for the driver breakdown' : undefined}
                          className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-xs text-muted-foreground hover:bg-muted/60"
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {displayLabel}
                          </span>
                          {row.stageAvailable === false ? (
                            <span className="text-[10px] text-muted-foreground" title="No source-supported intermediate crop-stage map is available.">stage —</span>
                          ) : (
                            <span className="tracking-tighter text-foreground">
                              {'●'.repeat(row.stage)}{'○'.repeat(5 - row.stage)}
                            </span>
                          )}
                          <span className="tabular-nums">{row.stageAvailable === false ? '—' : `${row.pct}%`}</span>
                          {row.stress > 0.2 && <span className="text-amber-500">stress</span>}
                        </button>
                        {selected && diag && <DiagnosticsPanel diag={diag} />}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {weather && (
          <div className="shrink-0 border-t border-border px-4 py-2">
            <div className="flex items-center gap-2">
              <span className="truncate text-xs text-muted-foreground">
                {weather.weatherDesc} {weather.tempC}°C
              </span>
              {weatherCached && (
                <span
                  title="Live fetch failed earlier — showing last-good cached weather"
                  className="ml-auto shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground"
                >
                  cached
                </span>
              )}
            </div>
            <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>💨 {weather.windSpeedKmh} km/h</span>
              <span>🌧 {weather.precipMm} mm</span>
              <span>💧 {weather.humidity}%</span>
              <span>☁ {weather.cloudCover}%</span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
