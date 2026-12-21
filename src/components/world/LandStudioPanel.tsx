import { useState } from 'react';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { PANE_SPECS } from '@/lib/paneLayout';
import {
  CloudRain,
  Compass,
  Crosshair,
  Download,
  Eraser,
  Layers,
  Loader2,
  MapPin,
  Mountain,
  MousePointer2,
  Redo2,
  RefreshCw,
  RotateCcw,
  Route,
  Send,
  Sparkles,
  Trees,
  Undo2,
  Waves,
  X,
} from 'lucide-react';
import type {
  EarthworkTool,
  LandAdvisorSuggestion,
  LandViewMode,
  StormComparison,
  StormPresetId,
  StormSimResult,
  TerrainSurfaceMode,
} from '@/lib/geo/landTypes';
import type { StoredTerrain } from '@/lib/geo/terrainStore';

export interface LandStudioPanelProps {
  terrain: StoredTerrain | null;
  surfaceMode: TerrainSurfaceMode;
  onSurfaceModeChange: (mode: TerrainSurfaceMode) => void;
  hasSatellite: boolean;
  reliefExaggeration: 1 | 2;
  onReliefChange: (value: 1 | 2) => void;
  showDetectedTrees: boolean;
  onToggleDetectedTrees: () => void;
  showDetectedRoads: boolean;
  onToggleDetectedRoads: () => void;
  showWaypoints: boolean;
  onToggleWaypoints: () => void;
  viewMode: LandViewMode;
  onViewModeChange: (mode: LandViewMode) => void;
  activeTool: EarthworkTool | null;
  onSelectTool: (tool: EarthworkTool | null) => void;
  brushRadiusM: number;
  onBrushRadiusChange: (value: number) => void;
  brushDepthM: number;
  onBrushDepthChange: (value: number) => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onResetEarthworks: () => void;
  cutVolumeM3: number;
  fillVolumeM3: number;
  affectedAreaM2: number;
  strokeCount: number;
  activeStorm: StormSimResult | null;
  stormComparison: StormComparison | null;
  runningStormPreset: StormPresetId | null;
  onRunStorm: (preset: StormPresetId) => void;
  onClearStorm: () => void;
  suggestions: LandAdvisorSuggestion[];
  onApplySuggestion: (suggestion: LandAdvisorSuggestion) => void;
  onFocusPoint?: (xM: number, zM: number) => void;
  onFetchTerrain?: () => void;
  onLoadDemoHills?: () => void;
  fetchingTerrain?: boolean;
  onImportFeaturesToBlueprint?: () => void;
  onClose: () => void;
  aiQuestion?: string;
  aiAnswer?: string | null;
  aiLoading?: boolean;
  onAskLandAi?: (question: string) => void;
  topPx?: number;
  bottomPx?: number;
  widthPx?: number;
  maxWidthPx?: number;
  resizable?: boolean;
  onWidthChange?: (nextWidth: number) => void;
  onWidthReset?: () => void;
}

type StudioTab = 'look' | 'sculpt' | 'storm' | 'advisor';

const SURFACE_OPTIONS: Array<{ id: TerrainSurfaceMode; label: string }> = [
  { id: 'pbr', label: 'Natural' },
  { id: 'satellite', label: 'Satellite' },
  { id: 'hybrid', label: 'Hybrid' },
];

const VIEW_MODE_OPTIONS: Array<{ id: LandViewMode; label: string }> = [
  { id: 'baseline', label: 'Baseline' },
  { id: 'planned', label: 'Planned' },
  { id: 'difference', label: 'Difference' },
];

const EARTHWORK_TOOLS: Array<{ id: EarthworkTool | null; label: string; icon: typeof MousePointer2 }> = [
  { id: null, label: 'Orbit / Pan', icon: MousePointer2 },
  { id: 'swale', label: 'Cut Swale', icon: Waves },
  { id: 'pond', label: 'Dig Pond', icon: CloudRain },
  { id: 'berm', label: 'Raise Berm', icon: Mountain },
  { id: 'pad', label: 'Flat Pad', icon: Layers },
  { id: 'smooth', label: 'Smooth', icon: RefreshCw },
  { id: 'plant-trees', label: 'Plant Trees', icon: Trees },
  { id: 'clear-trees', label: 'Clear Trees', icon: Eraser },
];

const STORM_BUTTONS: Array<{ id: StormPresetId; label: string; sub: string }> = [
  { id: 'gentle-rain', label: '1" Rain', sub: '25 mm / 6h' },
  { id: 'heavy-storm', label: '3" Storm', sub: '75 mm / 3h' },
  { id: 'extreme-storm', label: '5" Extreme', sub: '125 mm / 12h' },
  { id: 'spring-snowmelt', label: 'Snowmelt', sub: '60 mm / 48h' },
  { id: 'live-forecast', label: 'Live Forecast', sub: 'Next window' },
];

function fmtSigned(value: number, decimals = 1, unit = ''): string {
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(decimals)}${unit}`;
}

export function LandStudioPanel({
  terrain,
  surfaceMode,
  onSurfaceModeChange,
  hasSatellite,
  reliefExaggeration,
  onReliefChange,
  showDetectedTrees,
  onToggleDetectedTrees,
  showDetectedRoads,
  onToggleDetectedRoads,
  showWaypoints,
  onToggleWaypoints,
  viewMode,
  onViewModeChange,
  activeTool,
  onSelectTool,
  brushRadiusM,
  onBrushRadiusChange,
  brushDepthM,
  onBrushDepthChange,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onResetEarthworks,
  cutVolumeM3,
  fillVolumeM3,
  affectedAreaM2,
  strokeCount,
  activeStorm,
  stormComparison,
  runningStormPreset,
  onRunStorm,
  onClearStorm,
  suggestions,
  onApplySuggestion,
  onFocusPoint,
  onFetchTerrain,
  onLoadDemoHills,
  fetchingTerrain,
  onImportFeaturesToBlueprint,
  onClose,
  aiQuestion,
  aiAnswer,
  aiLoading,
  onAskLandAi,
  topPx = 56,
  bottomPx = 72,
  widthPx = PANE_SPECS.worldDrawerWidthPx.default,
  maxWidthPx = PANE_SPECS.worldDrawerWidthPx.max,
  resizable = false,
  onWidthChange,
  onWidthReset,
}: LandStudioPanelProps) {
  const [tab, setTab] = useState<StudioTab>('look');
  const [draftQuestion, setDraftQuestion] = useState(aiQuestion ?? '');

  const treeCount = terrain?.features?.treeClusters.length ?? 0;
  const roadCount = terrain?.features?.roads.length ?? 0;
  const waypointCount = terrain?.features?.waypoints.length ?? 0;

  const submitQuestion = () => {
    const trimmed = draftQuestion.trim();
    if (!trimmed || !onAskLandAi || aiLoading) return;
    onAskLandAi(trimmed);
  };

  return (
    <aside
      data-testid="world-land-studio-panel"
      aria-label="Land Studio"
      style={{
        top: `${topPx}px`,
        width: `${widthPx}px`,
        maxHeight: `calc(100% - ${topPx + bottomPx}px)`,
      }}
      className="pointer-events-auto absolute right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-border/80 bg-background/95 shadow-2xl backdrop-blur-md"
    >
      {resizable && onWidthChange && (
        <ResizeHandle
          orientation="vertical"
          invert
          value={widthPx}
          min={PANE_SPECS.worldDrawerWidthPx.min}
          max={maxWidthPx}
          defaultValue={PANE_SPECS.worldDrawerWidthPx.default}
          label="Resize Land Studio drawer"
          testId="world-drawer-resize-handle"
          className="absolute inset-y-0 left-0 z-10 w-2.5"
          onChange={onWidthChange}
          onReset={onWidthReset}
        />
      )}
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Mountain className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate text-xs font-semibold text-foreground">Land Studio</span>
          {terrain && (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
              {terrain.source === 'usgs-3dep' ? '3DEP' : terrain.source === 'open-meteo-dem' ? 'Global DEM' : 'Demo'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Land Studio"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-0.5 border-b border-border bg-muted/40 p-1 text-[10.5px] font-semibold">
        {([
          ['look', 'Terrain'],
          ['sculpt', 'Sculpt'],
          ['storm', 'Storm'],
          ['advisor', 'Advisor'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`min-w-0 truncate whitespace-nowrap rounded-md px-1 py-1 transition-colors ${
              tab === id ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {!terrain && (onFetchTerrain || onLoadDemoHills) && (
          <div
            data-testid="world-land-studio-empty-cta"
            className="space-y-2 rounded-lg border border-primary/40 bg-primary/5 p-2.5 text-[11px]"
          >
            <div className="font-semibold text-foreground">No 3D terrain loaded yet</div>
            <p className="text-muted-foreground">
              Fetch real elevation &amp; satellite imagery for this parcel, or load demo sloped hills to try sculpting and storm runoff right away.
            </p>
            <div className="flex flex-col gap-1.5">
              {onFetchTerrain && (
                <button
                  type="button"
                  disabled={fetchingTerrain}
                  onClick={onFetchTerrain}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
                >
                  {fetchingTerrain ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  <span>{fetchingTerrain ? 'Fetching Terrain & Aerial…' : 'Fetch Real 3D Terrain & Satellite'}</span>
                </button>
              )}
              {onLoadDemoHills && (
                <button
                  type="button"
                  onClick={onLoadDemoHills}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <Mountain className="h-3.5 w-3.5 text-emerald-600" />
                  <span>Load Demo Sloped Hills</span>
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'look' && (
          <>
            {terrain ? (
              <div className="rounded-lg border border-border/70 bg-muted/30 p-2 text-[11px]">
                <div className="flex items-center justify-between font-medium text-foreground">
                  <span>{Math.round(terrain.georef.widthM)}×{Math.round(terrain.georef.heightM)} m parcel</span>
                  <span>{terrain.minElevationM.toFixed(1)}–{terrain.maxElevationM.toFixed(1)} m</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-muted-foreground">
                  <span>Max slope {terrain.hydrology.maxSlopeDeg.toFixed(1)}°</span>
                  <span>Max pond {(terrain.hydrology.maxPondingM * 100).toFixed(0)} cm</span>
                </div>
                {terrain.resolutionWarning && (
                  <p className="mt-1 text-[10.5px] text-amber-600 dark:text-amber-400">
                    Coarse elevation resolution for a small plot.
                  </p>
                )}
              </div>
            ) : !onFetchTerrain && !onLoadDemoHills ? (
              <div className="rounded-lg border border-dashed border-border bg-muted/20 p-2.5 text-[11px] text-muted-foreground">
                No real-world terrain fetched yet. Fetch elevation &amp; satellite imagery to enable 3D hills, sculpting, and storm runoff.
              </div>
            ) : null}

            {terrain && onFetchTerrain && (
              <button
                type="button"
                disabled={fetchingTerrain}
                onClick={onFetchTerrain}
                className="flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
              >
                {fetchingTerrain ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                <span>{fetchingTerrain ? 'Fetching Terrain & Aerial…' : 'Refresh Terrain & Satellite'}</span>
              </button>
            )}

            {/* Surface Mode */}
            <div className="space-y-1.5">
              <span className="font-semibold text-foreground">Surface Look</span>
              <div className="grid grid-cols-3 gap-1">
                {SURFACE_OPTIONS.map((opt) => {
                  const needsSat = opt.id !== 'pbr' && !hasSatellite;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={needsSat}
                      title={needsSat ? 'Fetch satellite imagery first' : undefined}
                      aria-pressed={surfaceMode === opt.id}
                      onClick={() => onSurfaceModeChange(opt.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        surfaceMode === opt.id
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vertical Relief */}
            <div className="space-y-1.5">
              <span className="font-semibold text-foreground">Vertical Relief</span>
              <div className="grid grid-cols-2 gap-1">
                {([1, 2] as const).map((factor) => (
                  <button
                    key={factor}
                    type="button"
                    aria-pressed={reliefExaggeration === factor}
                    onClick={() => onReliefChange(factor)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      reliefExaggeration === factor
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                    }`}
                  >
                    {factor}× {factor === 1 ? 'True Scale' : 'Exaggerated'}
                  </button>
                ))}
              </div>
            </div>

            {/* Detected Features */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Detected Features</span>
                {onImportFeaturesToBlueprint && terrain?.features && (
                  <button
                    type="button"
                    onClick={onImportFeaturesToBlueprint}
                    className="text-[10.5px] font-medium text-primary hover:underline"
                  >
                    Import to 2D
                  </button>
                )}
              </div>
              <div className="space-y-1">
                <button
                  type="button"
                  aria-pressed={showDetectedTrees}
                  onClick={onToggleDetectedTrees}
                  className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                    showDetectedTrees
                      ? 'border-emerald-500/60 bg-emerald-500/10 text-foreground'
                      : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="flex items-center gap-1.5"><Trees className="h-3.5 w-3.5" /> Forest Lines</span>
                  <span className="font-semibold">{treeCount}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={showDetectedRoads}
                  onClick={onToggleDetectedRoads}
                  className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                    showDetectedRoads
                      ? 'border-amber-500/60 bg-amber-500/10 text-foreground'
                      : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="flex items-center gap-1.5"><Route className="h-3.5 w-3.5" /> Roads &amp; Paths</span>
                  <span className="font-semibold">{roadCount}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={showWaypoints}
                  onClick={onToggleWaypoints}
                  className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-[11px] transition-colors ${
                    showWaypoints
                      ? 'border-sky-500/60 bg-sky-500/10 text-foreground'
                      : 'border-border bg-muted/30 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5" /> Waypoints</span>
                  <span className="font-semibold">{waypointCount}</span>
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'sculpt' && (
          <>
            {/* View Mode */}
            <div className="space-y-1.5">
              <span className="font-semibold text-foreground">Terrain View</span>
              <div className="grid grid-cols-3 gap-1">
                {VIEW_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={viewMode === opt.id}
                    onClick={() => onViewModeChange(opt.id)}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                      viewMode === opt.id
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Earthwork Brush Grid */}
            <div className="space-y-1.5">
              <span className="font-semibold text-foreground">Earthwork Brush</span>
              <div className="grid grid-cols-2 gap-1.5">
                {EARTHWORK_TOOLS.map(({ id, label, icon: Icon }) => {
                  const selected = activeTool === id;
                  return (
                    <button
                      key={id ?? 'orbit'}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => onSelectTool(id)}
                      className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors ${
                        selected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
              <p className="text-[10.5px] text-muted-foreground">
                Drag on hills to sculpt · Hold Shift to orbit
              </p>
            </div>

            {/* Sliders */}
            <div className="space-y-2">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Brush Radius</span>
                  <span className="font-medium text-foreground">{brushRadiusM.toFixed(1)} m</span>
                </div>
                <input
                  type="range"
                  aria-label="Brush radius in meters"
                  min={1}
                  max={20}
                  step={0.5}
                  value={brushRadiusM}
                  onChange={(e) => onBrushRadiusChange(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-primary"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Cut / Fill Depth</span>
                  <span className="font-medium text-foreground">{brushDepthM.toFixed(2)} m</span>
                </div>
                <input
                  type="range"
                  aria-label="Cut or fill depth in meters"
                  min={0.1}
                  max={2.5}
                  step={0.05}
                  value={brushDepthM}
                  onChange={(e) => onBrushDepthChange(Number(e.target.value))}
                  className="h-1.5 w-full cursor-pointer accent-primary"
                />
              </label>
            </div>

            {/* Undo / Redo / Reset */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={!canUndo}
                onClick={onUndo}
                className="flex items-center justify-center gap-1 rounded-md border border-border bg-muted/40 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-45"
              >
                <Undo2 className="h-3.5 w-3.5" /> Undo
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={onRedo}
                className="flex items-center justify-center gap-1 rounded-md border border-border bg-muted/40 py-1 text-[11px] font-medium hover:bg-accent disabled:opacity-45"
              >
                <Redo2 className="h-3.5 w-3.5" /> Redo
              </button>
              <button
                type="button"
                disabled={strokeCount === 0}
                onClick={onResetEarthworks}
                className="flex items-center justify-center gap-1 rounded-md border border-border bg-muted/40 py-1 text-[11px] font-medium hover:bg-destructive/10 hover:text-destructive disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset
              </button>
            </div>

            {/* Cut/Fill Volume Readout */}
            <div className="rounded-lg border border-border/70 bg-muted/30 p-2 text-[11px]">
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <div className="text-[10px] text-muted-foreground">Cut Volume</div>
                  <div className="font-semibold text-amber-600 dark:text-amber-400">{cutVolumeM3.toFixed(1)} m³</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Fill Volume</div>
                  <div className="font-semibold text-emerald-600 dark:text-emerald-400">{fillVolumeM3.toFixed(1)} m³</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Affected Area</div>
                  <div className="font-medium text-foreground">{Math.round(affectedAreaM2)} m²</div>
                </div>
                <div>
                  <div className="text-[10px] text-muted-foreground">Edits</div>
                  <div className="font-medium text-foreground">{strokeCount}</div>
                </div>
              </div>
            </div>
          </>
        )}

        {tab === 'storm' && (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Runoff Scenario</span>
                {activeStorm && (
                  <button
                    type="button"
                    onClick={onClearStorm}
                    className="text-[10.5px] text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {STORM_BUTTONS.map((btn) => {
                  const isRunning = runningStormPreset === btn.id;
                  const isActive = activeStorm?.input.preset === btn.id;
                  return (
                    <button
                      key={btn.id}
                      type="button"
                      disabled={runningStormPreset !== null || !terrain}
                      onClick={() => onRunStorm(btn.id)}
                      className={`rounded-md border px-2 py-1.5 text-left transition-colors disabled:opacity-50 ${
                        isActive
                          ? 'border-sky-500 bg-sky-500/15 text-foreground'
                          : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                      }`}
                    >
                      <div className="flex items-center gap-1 text-[11px] font-semibold">
                        {isRunning && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>{btn.label}</span>
                      </div>
                      <div className="text-[10px] text-muted-foreground">{btn.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {activeStorm ? (
              <div className="space-y-2 rounded-lg border border-border/70 bg-muted/30 p-2.5 text-[11px]">
                <div className="font-semibold text-foreground">{activeStorm.input.label}</div>
                <div className="text-[10px] text-muted-foreground">{activeStorm.soilSummary}</div>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <div className="text-[10px] text-muted-foreground">Total Water In</div>
                    <div className="font-semibold">{activeStorm.totalInputM3.toFixed(1)} m³</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Infiltrated</div>
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">{activeStorm.infiltratedM3.toFixed(1)} m³</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Ponded Capture</div>
                    <div className="font-semibold text-sky-600 dark:text-sky-400">{activeStorm.pondedCaptureM3.toFixed(1)} m³</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-muted-foreground">Peak Discharge</div>
                    <div className="font-semibold">{activeStorm.peakDischargeLps.toFixed(1)} L/s</div>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-border/60 pt-1.5 text-[10px] text-muted-foreground">
                  <span>Outflow {activeStorm.outletOutflowM3.toFixed(1)} m³</span>
                  <span>Mass err {activeStorm.massBalanceErrorPct.toFixed(3)}%</span>
                </div>

                {stormComparison && strokeCount > 0 && (
                  <div className="space-y-1 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-2 text-[10.5px]">
                    <div className="font-semibold text-foreground">Baseline → Planned Impact</div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Outflow</span>
                      <span className="font-medium">{fmtSigned(stormComparison.deltaOutletOutflowM3, 1, ' m³')} ({fmtSigned(stormComparison.deltaOutletPct, 0, '%')})</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Ponded capture</span>
                      <span className="font-medium">{fmtSigned(stormComparison.deltaPondedCaptureM3, 1, ' m³')}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-muted-foreground">Peak discharge</span>
                      <span className="font-medium">{fmtSigned(stormComparison.deltaPeakDischargeLps, 1, ' L/s')}</span>
                    </div>
                  </div>
                )}

                <p className="text-[10px] text-muted-foreground">
                  {activeStorm.uncertaintyNote}
                </p>
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Run a storm preset to simulate infiltration, surface runoff, and ponding depth using your parcel&apos;s real soil data.
              </p>
            )}
          </>
        )}

        {tab === 'advisor' && (
          <>
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <Compass className="h-3.5 w-3.5 text-primary" />
                <span>Smart Site Suggestions</span>
              </div>
              {suggestions.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Fetch terrain first to generate pad, contour swale, pond, and windbreak proposals.
                </p>
              ) : (
                suggestions.map((s) => (
                  <div
                    key={s.id}
                    className="space-y-1.5 rounded-lg border border-border/70 bg-muted/30 p-2.5 text-[11px]"
                  >
                    <div className="font-semibold text-foreground">{s.title}</div>
                    <p className="text-muted-foreground">{s.summary}</p>
                    <div className="text-[10px] font-medium text-foreground/80">{s.metrics}</div>
                    <div className="flex gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => onApplySuggestion(s)}
                        className="flex flex-1 items-center justify-center gap-1 rounded-md bg-primary px-2 py-1 text-[11px] font-medium text-primary-foreground hover:bg-primary/90"
                      >
                        <Sparkles className="h-3 w-3" /> Apply
                      </button>
                      {onFocusPoint && (
                        <button
                          type="button"
                          onClick={() => onFocusPoint(s.xM, s.zM)}
                          aria-label={`Focus camera on ${s.title}`}
                          className="flex items-center justify-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium hover:bg-accent"
                        >
                          <Crosshair className="h-3 w-3" /> Focus
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            {onAskLandAi && (
              <div className="space-y-1.5 border-t border-border pt-2.5">
                <span className="font-semibold text-foreground">Ask Land Architect</span>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={draftQuestion}
                    onChange={(e) => setDraftQuestion(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') submitQuestion();
                    }}
                    placeholder="Where should rainwater go?"
                    className="min-w-0 flex-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs outline-none focus:border-primary"
                  />
                  <button
                    type="button"
                    disabled={aiLoading || !draftQuestion.trim()}
                    onClick={submitQuestion}
                    aria-label="Ask Land Architect"
                    className="flex shrink-0 items-center justify-center rounded-md bg-primary px-2 py-1 text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                  >
                    {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </div>
                {aiAnswer && (
                  <p className="rounded-md border border-border/60 bg-muted/30 p-2 text-[11px] leading-relaxed text-foreground">
                    {aiAnswer}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
