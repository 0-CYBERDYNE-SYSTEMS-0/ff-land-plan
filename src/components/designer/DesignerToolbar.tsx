import { useEffect, useRef, useState } from 'react';
import {
  BoxSelect,
  Brush,
  Camera,
  ChevronDown,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  HelpCircle,
  Image as ImageIcon,
  Lock,
  Map as MapIcon,
  MousePointer2,
  PaintBucket,
  Pipette,
  Redo2,
  Ruler,
  Settings,
  Slash,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Upload,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useUnits } from '@/hooks/useUnits';
import { feetToMeters, metersToFeet } from '@/lib/units';
import { ASSET_PHYSICS_ENABLED } from '@/lib/featureFlags';
import type { PlanSurface } from '@/types';
import { DESIGNER_CONSTANTS, type EraseLayer, type PlanEditor, type RectMode, type Tool } from './usePlanEditor';

const { MIN_DIM_M, maxDimForSurface } = DESIGNER_CONSTANTS;
const featureCount = (count: number, label: string) => `${count} ${label}${count === 1 ? '' : 's'}`;

const SURFACE_OPTIONS: { value: PlanSurface; label: string }[] = [
  { value: 'outdoor', label: 'Backyard / Outdoor' },
  { value: 'greenhouse', label: 'Greenhouse' },
  { value: 'hoophouse', label: 'Hoophouse' },
  { value: 'tent', label: 'Grow Tent' },
  { value: 'indoor', label: 'Indoor Grow Room' },
  { value: 'warehouse', label: 'Vertical Warehouse' },
];

type ToolOption = { tool: Tool; label: string; key: string; icon: typeof MousePointer2 };

const PRIMARY_TOOLS: ToolOption[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: MousePointer2 },
  { tool: 'brush', label: 'Plant', key: 'B', icon: Brush },
  { tool: 'asset', label: 'Structure', key: 'A', icon: MapIcon },
  { tool: 'erase', label: 'Erase', key: 'E', icon: Eraser },
];

const POWER_TOOLS: ToolOption[] = [
  { tool: 'rect', label: 'Rectangle', key: 'R', icon: BoxSelect },
  { tool: 'line', label: 'Line', key: 'L', icon: Slash },
  { tool: 'fill', label: 'Fill', key: 'G', icon: PaintBucket },
  { tool: 'pick', label: 'Pick', key: 'I', icon: Pipette },
];

const SHORTCUTS: Array<[string, string]> = [
  ['V / B / L / R', 'Select · Brush · Line · Rect'],
  ['G / I / A / E', 'Fill · Pick · Asset · Erase'],
  ['[ / ]', 'Cycle brush size (1×1 · 3×3 · 5×5)'],
  ['Space + Drag', 'Pan Blueprint canvas'],
  ['Ctrl/Cmd + Z', 'Undo (Shift+Z to Redo)'],
  ['H (in 3D)', 'Toggle distraction-free Cinema mode'],
  ['WASD + Esc', 'Walk / Fly navigation in 3D World'],
];

export function DesignerToolbar({
  editor,
  viewMode = 'blueprint',
  captureOpen = false,
  onToggleCapture,
}: {
  editor: PlanEditor;
  viewMode?: 'blueprint' | 'world';
  captureOpen?: boolean;
  onToggleCapture?: () => void;
}) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const traceInputRef = useRef<HTMLInputElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const traceBtnRef = useRef<HTMLButtonElement>(null);
  const ioBtnRef = useRef<HTMLButtonElement>(null);
  const helpBtnRef = useRef<HTMLButtonElement>(null);
  const [ioMenuOpen, setIoMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [traceOpen, setTraceOpen] = useState(false);
  const [popoverLeftPx, setPopoverLeftPx] = useState<number>(8);
  const { units } = useUnits();

  const {
    tool, setTool,
    brushSize, setBrushSize,
    eraseLayer, setEraseLayer,
    rectMode, setRectMode,
    undo, redo, exportPng, exportCsv, exportJson, importJson,
    settingsOpen, setSettingsOpen,
    stats,
    draftWidth, setDraftWidth,
    draftHeight, setDraftHeight,
    draftAllowOutsideBeds, setDraftAllowOutsideBeds,
    draftSurface, setDraftSurface,
    applySettings,
    pendingResize,
    cancelResize,
    confirmResize,
    scope,
    showSpacing, toggleSpacing,
    showCompanions, toggleCompanions,
    showSimMoisture, toggleSimMoisture,
    showSimStress, toggleSimStress,
    showSimReady, toggleSimReady,
    simChannels,
    terrain, terrainLoading, terrainError, terrainStale,
    fetchSiteTerrainAndAerial, cancelSiteTerrainFetch, clearSiteTerrain, importDetectedFeaturesToBlueprint,
    underlayMeta,
    underlayVisible,
    setUnderlayVisible,
    calibratingUnderlay,
    uploadUnderlay,
    setUnderlayMeta,
    clearUnderlay,
    startUnderlayCalibration,
  } = editor;

  const maxDim = maxDimForSurface(scope.kind === 'legacy' ? draftSurface : editor.surface);
  const features = terrain?.features;
  const aerialSource = underlayMeta?.source;
  const simActive = simChannels !== undefined;
  const undoRef = editor.undoRef;
  const redoRef = editor.redoRef;
  const isWorld = viewMode === 'world';
  const powerTool = POWER_TOOLS.find((option) => option.tool === tool) ?? null;
  const lengthUnit = units === 'imperial' ? 'ft' : 'm';
  const displayLength = (meters: number) => units === 'imperial' ? Number(metersToFeet(meters).toFixed(2)) : meters;
  const fromDisplayLength = (value: number) => units === 'imperial' ? feetToMeters(value) : value;

  const computeSafeLeft = (trigger: HTMLElement | null, popoverWidth: number, preferRightAlign = false) => {
    const bar = toolbarRef.current;
    if (!bar || !trigger) return 8;
    const barRect = bar.getBoundingClientRect();
    const trigRect = trigger.getBoundingClientRect();
    const margin = 8;
    const effectiveW = Math.min(popoverWidth, Math.max(120, barRect.width - margin * 2));
    const desired = preferRightAlign
      ? trigRect.right - barRect.left - effectiveW
      : trigRect.left - barRect.left;
    const maxLeft = Math.max(margin, barRect.width - effectiveW - margin);
    return Math.round(Math.min(maxLeft, Math.max(margin, desired)));
  };

  // Close other popovers whenever Settings is toggled on externally (e.g. QuickCapturePanel).
  useEffect(() => {
    if (!settingsOpen) return;
    setMoreOpen(false);
    setTraceOpen(false);
    setIoMenuOpen(false);
    setHelpOpen(false);
  }, [settingsOpen]);

  // Recompute clamped popover X if toolbar resizes while a popover is open.
  useEffect(() => {
    const active = moreOpen
      ? { el: moreBtnRef.current, w: 176, right: false }
      : traceOpen
        ? { el: traceBtnRef.current, w: 288, right: false }
        : ioMenuOpen
          ? { el: ioBtnRef.current, w: 192, right: true }
          : helpOpen
            ? { el: helpBtnRef.current, w: 288, right: true }
            : null;
    if (!active) return;
    const update = () => setPopoverLeftPx(computeSafeLeft(active.el, active.w, active.right));
    update();
    const bar = toolbarRef.current;
    if (!bar || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(bar);
    return () => ro.disconnect();
  }, [moreOpen, traceOpen, ioMenuOpen, helpOpen]);

  // Close popovers on outside click or Escape.
  useEffect(() => {
    if (!ioMenuOpen && !helpOpen && !moreOpen && !traceOpen && !settingsOpen) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-radix-popper-content-wrapper]')) return;
      if (toolbarRef.current && !toolbarRef.current.contains(target)) {
        setIoMenuOpen(false);
        setHelpOpen(false);
        setMoreOpen(false);
        setTraceOpen(false);
        if (settingsOpen) setSettingsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIoMenuOpen(false);
        setHelpOpen(false);
        setMoreOpen(false);
        setTraceOpen(false);
        if (settingsOpen) setSettingsOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ioMenuOpen, helpOpen, moreOpen, traceOpen, settingsOpen, setSettingsOpen]);

  const modeOptions: RectMode[] =
    tool === 'line' ? ['plants', 'asset', 'erase'] : ['plants', 'asset'];
  const modeLabel = (mode: RectMode) =>
    mode === 'plants' ? 'Plants' : mode === 'asset' ? 'Asset' : 'Erase';

  return (
    <div ref={toolbarRef} className="relative" data-testid="designer-toolbar">
      {/* Row 1: Create & Edit tools (left) + Photo Trace / Capture (right) */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-border/60 bg-card/90 px-2 py-1.5">
        {/* Primary tools — four everyday actions, always labelled on desktop. */}
        <div className="flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/30 p-0.5" role="group" aria-label="Tools">
          {PRIMARY_TOOLS.map((option) => {
            const active = tool === option.tool;
            return (
              <Button
                key={option.tool}
                variant={active ? 'default' : 'ghost'}
                size="sm"
                className={cn('h-7 gap-1 px-1.5 text-xs sm:px-2', !active && 'text-muted-foreground hover:text-foreground')}
                title={`${option.label} (${option.key})`}
                aria-label={option.label}
                aria-pressed={active}
                onClick={() => setTool(option.tool)}
              >
                <option.icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline font-medium">{option.label}</span>
              </Button>
            );
          })}
        </div>

        {/* Power tools live behind one compact More menu; the trigger shows the
            active power tool so a shortcut-key user still sees their mode. */}
        <Button
          ref={moreBtnRef}
          variant={powerTool ? 'secondary' : 'ghost'}
          size="sm"
          className={cn(
            'h-7 gap-1 px-1.5 text-xs sm:px-2',
            powerTool
              ? 'border border-primary/40 bg-primary/10 text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
          aria-haspopup="menu"
          aria-expanded={moreOpen}
          aria-label={powerTool ? `${powerTool.label} tool — more tools` : 'More tools'}
          title="Rectangle (R), Line (L), Fill (G), Pick (I)"
          onClick={() => {
            const next = !moreOpen;
            setMoreOpen(next);
            setTraceOpen(false);
            setIoMenuOpen(false);
            setHelpOpen(false);
            if (next) {
              setSettingsOpen(false);
              setPopoverLeftPx(computeSafeLeft(moreBtnRef.current, 176, false));
            }
          }}
        >
          {powerTool ? <powerTool.icon className="w-3.5 h-3.5" /> : null}
          <span>{powerTool ? powerTool.label : 'More'}</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </Button>

        {/* Contextual tool modifier — appears only when active tool uses it */}
        {(tool === 'brush' || tool === 'erase') && (
          <>
            <span aria-hidden className="hidden h-4 w-px bg-border/80 sm:block" />
            <div className="flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/30 p-0.5" role="group" aria-label="Brush size">
              {([1, 3, 5] as const).map((sz) => (
                <Button
                  key={sz}
                  variant={brushSize === sz ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 px-1 text-[11px] tabular-nums sm:px-1.5"
                  title={`Brush ${sz}×${sz} ([ / ] cycles)`}
                  onClick={() => setBrushSize(sz)}
                >
                  {sz}×{sz}
                </Button>
              ))}
            </div>
          </>
        )}

        {tool === 'erase' && (
          <Select value={eraseLayer} onValueChange={(v) => setEraseLayer(v as EraseLayer)}>
            <SelectTrigger className="h-7 w-28 text-xs" title="Erase layer">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="plants">Plants</SelectItem>
              <SelectItem value="ground">Ground</SelectItem>
              {editor.scope.kind === 'env' && ASSET_PHYSICS_ENABLED && <SelectItem value="equipment">Equipment</SelectItem>}
            </SelectContent>
          </Select>
        )}

        {(tool === 'rect' || tool === 'line' || tool === 'fill') && (
          <Select value={rectMode} onValueChange={(v) => setRectMode(v as RectMode)}>
            <SelectTrigger className="h-7 w-24 text-xs" title={`${tool === 'rect' ? 'Rectangle' : tool === 'line' ? 'Line' : 'Fill'} payload`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {modeOptions.map((mode) => (
                <SelectItem key={mode} value={mode}>{modeLabel(mode)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

      </div>

      {/* Row 2: Overlays + Photo Trace/Capture (left) + History, Export, Settings, Shortcuts (right) */}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 border-b border-border bg-muted/20 px-2 py-1 sm:gap-x-2">
        {/* 2D Overlays — hidden in 3D World mode where 2D overlays don't apply */}
        {!isWorld && (
          <div className="flex flex-wrap items-center gap-0.5 rounded-md border border-border/80 bg-background/80 p-0.5" role="group" aria-label="Overlays">
            <Button
              variant="outline"
              size="sm"
              className={cn(
                'h-7 gap-1.5 px-2 text-xs transition-colors',
                showSpacing
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-600 hover:bg-amber-500/20 dark:text-amber-300'
                  : 'border-border/70 text-muted-foreground opacity-70 hover:opacity-100',
              )}
              aria-pressed={showSpacing}
              title={showSpacing ? 'Hide spacing violations' : 'Show spacing violations'}
              onClick={toggleSpacing}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', showSpacing ? 'bg-amber-500' : 'bg-muted-foreground/40')} />
              <span className="hidden md:inline">Spacing</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={cn(
                'h-7 gap-1.5 px-2 text-xs transition-colors',
                showCompanions
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-600 hover:bg-emerald-500/20 dark:text-emerald-300'
                  : 'border-border/70 text-muted-foreground opacity-70 hover:opacity-100',
              )}
              aria-pressed={showCompanions}
              title={showCompanions ? 'Hide companion halos' : 'Show companion halos'}
              onClick={toggleCompanions}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', showCompanions ? 'bg-emerald-500' : 'bg-muted-foreground/40')} />
              <span className="hidden md:inline">Companions</span>
            </Button>
            {simActive && (
              <>
                <Button
                  variant={showSimMoisture ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  aria-pressed={showSimMoisture}
                  title={showSimMoisture ? 'Hide soil-moisture bands (sim run)' : 'Show soil-moisture bands (sim run)'}
                  onClick={toggleSimMoisture}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', showSimMoisture ? 'bg-blue-500' : 'bg-muted-foreground/35')} />
                  Moisture
                </Button>
                <Button
                  variant={showSimStress ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  aria-pressed={showSimStress}
                  title={showSimStress ? 'Hide stress severity (sim run)' : 'Show stress severity (sim run)'}
                  onClick={toggleSimStress}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', showSimStress ? 'bg-red-500' : 'bg-muted-foreground/35')} />
                  Stress
                </Button>
                <Button
                  variant={showSimReady ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-7 gap-1 px-2 text-xs"
                  aria-pressed={showSimReady}
                  title={showSimReady ? 'Hide harvest-ready markers (sim run)' : 'Show harvest-ready markers (sim run)'}
                  onClick={toggleSimReady}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-full', showSimReady ? 'bg-amber-500' : 'bg-muted-foreground/35')} />
                  Ready
                </Button>
              </>
            )}
          </div>
        )}

        {/* 2D Trace Photo underlay popover + Quick Capture trigger */}
        {!isWorld && (
          <div className="flex items-center gap-1">
            <Button
              ref={traceBtnRef}
              variant={traceOpen || underlayMeta || calibratingUnderlay ? 'secondary' : 'outline'}
              size="sm"
              className={cn(
                'h-7 gap-1 px-1.5 text-xs sm:px-2',
                underlayMeta && 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300',
              )}
              aria-expanded={traceOpen}
              aria-label="Trace Photo"
              title="Trace over a yard, aerial, or grow-tent photo"
              onClick={() => {
                const next = !traceOpen;
                setTraceOpen(next);
                setIoMenuOpen(false);
                setHelpOpen(false);
                setMoreOpen(false);
                if (next) {
                  setSettingsOpen(false);
                  setPopoverLeftPx(computeSafeLeft(traceBtnRef.current, 288, true));
                }
              }}
            >
              <Camera className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Trace Photo</span>
            </Button>
            {onToggleCapture && (
              <Button
                variant={captureOpen ? 'secondary' : 'outline'}
                size="sm"
                className="h-7 gap-1 px-1.5 text-xs sm:px-2"
                aria-pressed={captureOpen}
                aria-label="Capture"
                title="Capture from photo EXIF, voice note, or sensor CSV"
                onClick={onToggleCapture}
              >
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                <span className="hidden sm:inline">Capture</span>
              </Button>
            )}
            <input
              ref={traceInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              tabIndex={-1}
              aria-label="Choose a photo to trace on the 2D blueprint"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = '';
                if (file) void uploadUnderlay(file);
              }}
            />
          </div>
        )}

        {/* Right utility cluster — history, export/import dropdown, settings, shortcuts */}
        <div className="ml-auto flex items-center gap-1.5">
          <div className="flex items-center rounded-md border border-border/80 bg-background/80 p-0.5">
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={undo} disabled={undoRef.current.length === 0} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={redo} disabled={redoRef.current.length === 0} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Redo2 className="w-3.5 h-3.5" />
            </Button>
          </div>

          <span aria-hidden className="hidden h-4 w-px bg-border/80 sm:block" />

          <Button
            ref={ioBtnRef}
            variant={ioMenuOpen ? 'secondary' : 'outline'}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-expanded={ioMenuOpen}
            aria-haspopup="menu"
            title="Export or import plan"
            onClick={() => {
              const next = !ioMenuOpen;
              setIoMenuOpen(next);
              setHelpOpen(false);
              setMoreOpen(false);
              setTraceOpen(false);
              if (next) {
                setSettingsOpen(false);
                setPopoverLeftPx(computeSafeLeft(ioBtnRef.current, 192, true));
              }
            }}
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
            <ChevronDown className="w-3 h-3 opacity-60" />
          </Button>

          <Button
            variant={settingsOpen ? 'secondary' : 'outline'}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-expanded={settingsOpen}
            aria-label="Settings"
            onClick={() => {
              const next = !settingsOpen;
              setSettingsOpen(next);
              if (next) {
                setIoMenuOpen(false);
                setHelpOpen(false);
                setMoreOpen(false);
                setTraceOpen(false);
              }
            }}
            title="Plot dimensions and settings"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Settings</span>
          </Button>

          <Button
            ref={helpBtnRef}
            variant={helpOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            aria-label="Keyboard shortcuts"
            aria-expanded={helpOpen}
            title="Keyboard shortcuts"
            onClick={() => {
              const next = !helpOpen;
              setHelpOpen(next);
              setIoMenuOpen(false);
              setMoreOpen(false);
              setTraceOpen(false);
              if (next) {
                setSettingsOpen(false);
                setPopoverLeftPx(computeSafeLeft(helpBtnRef.current, 288, true));
              }
            }}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </Button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a FarmFriend plan JSON file"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (file && window.confirm('Replace this farm’s current plan with the imported plan?')) {
                void importJson(file);
              }
            }}
          />
        </div>
      </div>

      {/* Clamped Toolbar Popovers — anchored below the entire wrapped toolbar & horizontally clamped inside the card */}
      {moreOpen && (
        <div
          role="menu"
          data-testid="toolbar-more-menu"
          aria-label="Power tools"
          style={{ left: `${popoverLeftPx}px` }}
          className="absolute top-full z-40 mt-1 w-44 max-w-[calc(100%-1rem)] rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          {POWER_TOOLS.map((option) => (
            <button
              key={option.tool}
              type="button"
              role="menuitem"
              aria-pressed={tool === option.tool}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent',
                tool === option.tool && 'bg-accent/60 font-medium',
              )}
              onClick={() => {
                setTool(option.tool);
                setMoreOpen(false);
              }}
            >
              <span className="flex items-center gap-2">
                <option.icon className="w-3.5 h-3.5 text-muted-foreground" /> {option.label}
              </span>
              <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">{option.key}</kbd>
            </button>
          ))}
        </div>
      )}

      {!isWorld && traceOpen && (
        <div
          data-testid="toolbar-trace-popover"
          style={{ left: `${popoverLeftPx}px` }}
          className="absolute top-full z-40 mt-1 w-72 max-w-[calc(100%-1rem)] max-h-[min(56dvh,calc(100dvh-14rem))] overflow-y-auto rounded-lg border border-border bg-popover p-3 text-xs shadow-lg space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">Trace Photo Underlay</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 gap-1 text-xs"
              disabled={terrainLoading}
              onClick={() => traceInputRef.current?.click()}
            >
              <Upload className="h-3 w-3" /> {underlayMeta ? 'Replace' : 'Upload photo'}
            </Button>
          </div>
          {(editor.surface ?? 'outdoor') === 'outdoor' && (
            <section className="space-y-2 border-y py-2">
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold">Real Land Data</span>
                {terrainStale && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px]">Stale — refetch</span>}
              </div>
              <div className="flex items-center gap-1">
                <Button
                  type="button" size="sm" variant="outline" className="h-7 flex-1 px-2 text-xs"
                  onClick={() => terrainLoading ? cancelSiteTerrainFetch() : void fetchSiteTerrainAndAerial()}
                >
                  {terrainLoading ? 'Cancel' : 'Fetch Satellite & Terrain'}
                </Button>
                {terrain && (
                  <Button type="button" size="sm" variant="ghost" className="h-7 px-1 text-xs"
                    disabled={terrainLoading} onClick={() => void clearSiteTerrain()}>
                    Clear terrain
                  </Button>
                )}
              </div>
              {underlayMeta && !terrainLoading && (
                <p className="text-[11px] text-muted-foreground">Fetching replaces the current trace photo.</p>
              )}
              {terrainError && <p role="status" className="text-[11px] leading-snug">{terrainError}</p>}
              <div className="flex flex-wrap gap-1 text-[10px] font-medium empty:hidden">
                {terrain && (
                  <span className="rounded-full bg-muted px-2 py-0.5">
                    {terrain.source === 'usgs-3dep' ? 'USGS 3DEP' : terrain.source === 'open-meteo-dem' ? 'Open-Meteo DEM' : 'Demo terrain'}
                  </span>
                )}
                {(aerialSource === 'usgs-naip' || aerialSource === 'esri-world-imagery') && (
                  <span className="rounded-full bg-muted px-2 py-0.5">
                    {aerialSource === 'usgs-naip' ? 'NAIP' : 'Esri Satellite'}
                  </span>
                )}
              </div>
              {terrain && (
                <p className="text-[10px] tracking-tight tabular-nums">
                  Elev {terrain.minElevationM.toFixed(1)}–{terrain.maxElevationM.toFixed(1)} m · Max slope {Math.round(terrain.hydrology.maxSlopeDeg)}° · Max ponding {Math.round(terrain.hydrology.maxPondingM * 100)} cm
                </p>
              )}
              {terrain?.resolutionWarning === 'small-plot' && (
                <p className="rounded-lg bg-muted px-2 py-1 text-[10px] leading-snug">
                  {terrain.source === 'usgs-3dep'
                    ? 'Best for plots ≥ 40 m. Vertical RMSE ~10 cm where LiDAR was flown.'
                    : 'Small plot · Interpolated elevation may miss local slopes and low spots.'}
                </p>
              )}
              {features && (
                <p className="text-[11px] text-muted-foreground">
                  {featureCount(features.treeClusters.length, 'tree stand')} · {featureCount(features.roads.length, 'road')}
                  {features.waterways.length > 0 && ` · ${featureCount(features.waterways.length, 'waterway')}`}
                  {features.buildings.length > 0 && ` · ${featureCount(features.buildings.length, 'building')}`}
                </p>
              )}
              {features && (features.treeClusters.length > 0 || features.roads.length > 0) && (
                <Button
                  type="button" size="sm" variant="outline" className="h-7 w-full text-xs"
                  disabled={terrainLoading || terrainStale || editor.activeTarget.kind !== 'floor'}
                  title="Add fruit trees and gravel paths to empty floor cells in one undoable edit"
                  onClick={importDetectedFeaturesToBlueprint}
                >
                  Import trees &amp; paths
                </Button>
              )}
            </section>
          )}
          {underlayMeta ? (
            <>
              <div className="flex items-center justify-between gap-2 rounded bg-muted/50 px-2 py-1 text-[11px]">
                <span className="truncate" title={underlayMeta.filename}>{underlayMeta.filename}</span>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    aria-label={underlayVisible ? 'Hide trace photo' : 'Show trace photo'}
                    title={underlayVisible ? 'Hide trace photo' : 'Show trace photo'}
                    onClick={() => setUnderlayVisible((v) => !v)}
                  >
                    {underlayVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-6 w-6"
                    aria-label={underlayMeta.locked ? 'Unlock trace photo position' : 'Lock trace photo position'}
                    title={underlayMeta.locked ? 'Unlock position' : 'Lock position'}
                    onClick={() => setUnderlayMeta({ locked: !underlayMeta.locked })}
                  >
                    {underlayMeta.locked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                  </Button>
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span>Opacity</span>
                  <span className="tabular-nums text-muted-foreground">{Math.round(underlayMeta.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(underlayMeta.opacity * 100)}
                  onChange={(e) => setUnderlayMeta({ opacity: Number(e.target.value) / 100 })}
                  className="w-full accent-primary"
                  aria-label="Trace photo opacity"
                />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <div className="space-y-0.5">
                  <Label className="text-[10px]">Offset X (m)</Label>
                  <Input
                    type="number"
                    step="0.25"
                    disabled={underlayMeta.locked}
                    value={Number(underlayMeta.offsetXM.toFixed(2))}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value);
                      if (Number.isFinite(val)) setUnderlayMeta({ offsetXM: val });
                    }}
                    className="h-7 text-xs"
                  />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-[10px]">Offset Y (m)</Label>
                  <Input
                    type="number"
                    step="0.25"
                    disabled={underlayMeta.locked}
                    value={Number(underlayMeta.offsetYM.toFixed(2))}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value);
                      if (Number.isFinite(val)) setUnderlayMeta({ offsetYM: val });
                    }}
                    className="h-7 text-xs"
                  />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-[10px]">Rotate (°)</Label>
                  <Input
                    type="number"
                    step="1"
                    min={-180}
                    max={180}
                    disabled={underlayMeta.locked}
                    value={Math.round(underlayMeta.rotationDeg)}
                    onChange={(e) => {
                      const val = Number.parseFloat(e.target.value);
                      if (Number.isFinite(val)) setUnderlayMeta({ rotationDeg: val });
                    }}
                    className="h-7 text-xs"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={underlayMeta.locked}
                  onClick={() => {
                    startUnderlayCalibration();
                    setTraceOpen(false);
                  }}
                >
                  <Ruler className="h-3.5 w-3.5" /> 2-Point Scale
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 text-xs text-destructive hover:text-destructive"
                  onClick={() => {
                    void clearUnderlay();
                    setTraceOpen(false);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" /> Clear
                </Button>
              </div>
              <p className="text-[10px] text-muted-foreground leading-snug">
                Stored in this browser only (<code>ff-pro-media</code>); excluded from JSON workspace backups.
              </p>
            </>
          ) : (
            <p className="text-[11px] text-muted-foreground">
              Upload a yard photo, aerial map screenshot, or rough sketch. Scale it with 2 points on a known edge and trace your beds right onto the plot grid. Stored in this browser only (excluded from JSON backups).
            </p>
          )}
        </div>
      )}

      {ioMenuOpen && (
        <div
          role="menu"
          data-testid="toolbar-export-menu"
          style={{ left: `${popoverLeftPx}px` }}
          className="absolute top-full z-40 mt-1 w-48 max-w-[calc(100%-1rem)] rounded-lg border border-border bg-popover p-1 shadow-lg"
        >
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent"
            onClick={() => { exportPng(); setIoMenuOpen(false); }}
          >
            <ImageIcon className="w-3.5 h-3.5 text-muted-foreground" /> Export PNG image
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!stats || stats.perCrop.length === 0}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent disabled:opacity-40"
            onClick={() => { exportCsv(); setIoMenuOpen(false); }}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground" /> Export CSV schedule
          </button>
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent"
            onClick={() => { exportJson(); setIoMenuOpen(false); }}
          >
            <FileJson className="w-3.5 h-3.5 text-muted-foreground" /> Export plan JSON
          </button>
          <div className="my-1 border-t border-border" />
          <button
            type="button"
            role="menuitem"
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs hover:bg-accent"
            onClick={() => { importInputRef.current?.click(); setIoMenuOpen(false); }}
          >
            <Upload className="w-3.5 h-3.5 text-muted-foreground" /> Import plan JSON…
          </button>
        </div>
      )}

      {helpOpen && (
        <div
          data-testid="toolbar-help-popover"
          style={{ left: `${popoverLeftPx}px` }}
          className="absolute top-full z-40 mt-1 w-72 max-w-[calc(100%-1rem)] max-h-[min(56dvh,calc(100dvh-14rem))] overflow-y-auto rounded-lg border border-border bg-popover p-3 shadow-lg"
        >
          <div className="mb-2 text-xs font-semibold text-foreground">Keyboard Shortcuts</div>
          <div className="space-y-1.5">
            {SHORTCUTS.map(([keys, desc]) => (
              <div key={keys} className="flex items-center justify-between gap-2 text-[11px]">
                <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                  {keys}
                </kbd>
                <span className="text-right text-muted-foreground">{desc}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {settingsOpen && (
        <div
          data-testid="toolbar-settings-popover"
          className="absolute right-2 top-full z-40 mt-1 w-[min(calc(100%-1rem),24rem)] max-h-[min(56dvh,calc(100dvh-14rem))] overflow-y-auto rounded-lg border border-border bg-popover p-3 shadow-lg"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label className="text-xs">Width ({lengthUnit})</Label>
              <Input
                type="number"
                min={units === 'imperial' ? Math.round(metersToFeet(MIN_DIM_M)) : MIN_DIM_M}
                max={units === 'imperial' ? Math.round(metersToFeet(maxDim)) : maxDim}
                step="0.25"
                value={displayLength(draftWidth)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next) && next > 0) setDraftWidth(fromDisplayLength(next));
                }}
                className="h-8"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Length ({lengthUnit})</Label>
              <Input
                type="number"
                min={units === 'imperial' ? Math.round(metersToFeet(MIN_DIM_M)) : MIN_DIM_M}
                max={units === 'imperial' ? Math.round(metersToFeet(maxDim)) : maxDim}
                step="0.25"
                value={displayLength(draftHeight)}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  if (Number.isFinite(next) && next > 0) setDraftHeight(fromDisplayLength(next));
                }}
                className="h-8"
              />
            </div>
            {scope.kind === 'legacy' && (
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs">Space Type</Label>
                <Select value={draftSurface} onValueChange={(v) => setDraftSurface(v as PlanSurface)}>
                  <SelectTrigger className="h-8 text-xs" title="Space Type — swaps floor, enclosure shell, weather and equipment palette">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SURFACE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={draftAllowOutsideBeds}
                onChange={(e) => setDraftAllowOutsideBeds(e.target.checked)}
              />
              Allow planting outside beds
            </label>
            <Button size="sm" className="h-8 sm:col-span-2" onClick={() => applySettings()}>Apply</Button>
            {pendingResize && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-600/40 bg-amber-500/10 p-2 text-xs sm:col-span-2" role="alert">
                <span>Resize to {pendingResize.widthM} × {pendingResize.heightM} m merges or removes {pendingResize.crops} crop cells, {pendingResize.ground} ground cells and {pendingResize.equipment} equipment footprints. Apply as one undoable change?</span>
                <span className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={cancelResize}>Cancel</Button>
                  <Button size="sm" onClick={confirmResize}>Confirm resize</Button>
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
