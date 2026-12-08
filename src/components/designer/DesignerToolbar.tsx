import { useEffect, useRef, useState } from 'react';
import {
  BoxSelect,
  Brush,
  ChevronDown,
  Download,
  Eraser,
  FileJson,
  FileSpreadsheet,
  HelpCircle,
  Image as ImageIcon,
  Map as MapIcon,
  MousePointer2,
  PaintBucket,
  Pipette,
  Redo2,
  Ruler,
  Settings,
  Slash,
  Undo2,
  Upload,
} from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { ASSET_PHYSICS_ENABLED } from '@/lib/featureFlags';
import type { PlanSurface } from '@/types';
import { DESIGNER_CONSTANTS, type EraseLayer, type PlanEditor, type RectMode, type Tool } from './usePlanEditor';

const { MIN_DIM_M, MAX_DIM_M } = DESIGNER_CONSTANTS;

const SURFACE_OPTIONS: { value: PlanSurface; label: string }[] = [
  { value: 'outdoor', label: 'Outdoor Plot' },
  { value: 'greenhouse', label: 'Greenhouse' },
  { value: 'hoophouse', label: 'Hoop House' },
  { value: 'tent', label: 'Grow Tent' },
  { value: 'indoor', label: 'Indoor grow room' },
  { value: 'warehouse', label: 'Warehouse farm' },
];

const TOOL_OPTIONS: { tool: Tool; label: string; key: string; icon: typeof MousePointer2 }[] = [
  { tool: 'select', label: 'Select', key: 'V', icon: MousePointer2 },
  { tool: 'brush', label: 'Brush', key: 'B', icon: Brush },
  { tool: 'line', label: 'Line', key: 'L', icon: Slash },
  { tool: 'rect', label: 'Rectangle', key: 'R', icon: BoxSelect },
  { tool: 'fill', label: 'Fill', key: 'G', icon: PaintBucket },
  { tool: 'pick', label: 'Pick', key: 'I', icon: Pipette },
  { tool: 'asset', label: 'Asset', key: 'A', icon: MapIcon },
  { tool: 'erase', label: 'Erase', key: 'E', icon: Eraser },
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
}: {
  editor: PlanEditor;
  viewMode?: 'blueprint' | 'world';
}) {
  const importInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [ioMenuOpen, setIoMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const {
    tool, setTool,
    brushSize, setBrushSize,
    eraseLayer, setEraseLayer,
    rectMode, setRectMode,
    undo, redo, fitToView, exportPng, exportCsv, exportJson, importJson,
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
  } = editor;

  const simActive = simChannels !== undefined;
  const undoRef = editor.undoRef;
  const redoRef = editor.redoRef;
  const isWorld = viewMode === 'world';

  // Close popovers on outside click or Escape.
  useEffect(() => {
    if (!ioMenuOpen && !helpOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setIoMenuOpen(false);
        setHelpOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIoMenuOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [ioMenuOpen, helpOpen]);

  const modeOptions: RectMode[] =
    tool === 'line' ? ['plants', 'asset', 'erase'] : ['plants', 'asset'];
  const modeLabel = (mode: RectMode) =>
    mode === 'plants' ? 'Plants' : mode === 'asset' ? 'Asset' : 'Erase';

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-card/80 px-2 py-1.5">
        {/* Primary tools — compact icon-first rail with crisp tooltips */}
        <div className="flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/30 p-0.5" role="group" aria-label="Tools">
          {TOOL_OPTIONS.map((option) => {
            const active = tool === option.tool;
            return (
              <Button
                key={option.tool}
                variant={active ? 'default' : 'ghost'}
                size="sm"
                className={cn('h-7 gap-1 px-2 text-xs', !active && 'text-muted-foreground hover:text-foreground')}
                title={`${option.label} (${option.key})`}
                aria-label={option.label}
                aria-pressed={active}
                onClick={() => setTool(option.tool)}
              >
                <option.icon className="w-3.5 h-3.5" />
                {active && <span className="hidden md:inline font-medium">{option.label}</span>}
              </Button>
            );
          })}
        </div>

        {/* Contextual tool modifier — appears only when active tool uses it */}
        {(tool === 'brush' || tool === 'erase') && (
          <div className="flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/30 p-0.5" role="group" aria-label="Brush size">
            {([1, 3, 5] as const).map((sz) => (
              <Button
                key={sz}
                variant={brushSize === sz ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 px-1.5 text-[11px] tabular-nums"
                title={`Brush ${sz}×${sz} ([ / ] cycles)`}
                onClick={() => setBrushSize(sz)}
              >
                {sz}×{sz}
              </Button>
            ))}
          </div>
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

        {/* 2D Overlays — hidden in 3D World mode where 2D overlays don't apply */}
        {!isWorld && (
          <div className="flex items-center gap-0.5 rounded-md border border-border/80 bg-muted/30 p-0.5" role="group" aria-label="Overlays">
            <Button
              variant={showSpacing ? 'secondary' : 'ghost'}
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              aria-pressed={showSpacing}
              title={showSpacing ? 'Hide spacing violations' : 'Show spacing violations'}
              onClick={toggleSpacing}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', showSpacing ? 'bg-red-500' : 'bg-muted-foreground/35')} />
              Spacing
            </Button>
            <Button
              variant={showCompanions ? 'secondary' : 'ghost'}
              size="sm"
              className="h-7 gap-1 px-2 text-xs"
              aria-pressed={showCompanions}
              title={showCompanions ? 'Hide companion halos' : 'Show companion halos'}
              onClick={toggleCompanions}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', showCompanions ? 'bg-emerald-500' : 'bg-muted-foreground/35')} />
              Companions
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

        {/* Right utility cluster — history, fit, export/import dropdown, settings, shortcuts */}
        <div ref={menuRef} className="relative ml-auto flex items-center gap-1">
          <div className="flex items-center rounded-md border border-border/80 bg-muted/30 p-0.5">
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={undo} disabled={undoRef.current.length === 0} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={redo} disabled={redoRef.current.length === 0} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
              <Redo2 className="w-3.5 h-3.5" />
            </Button>
          </div>

          {!isWorld && (
            <Button variant="outline" size="sm" className="h-7 gap-1 px-2 text-xs" onClick={fitToView} title="Fit plan to view">
              <Ruler className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Fit</span>
            </Button>
          )}

          <Button
            variant={ioMenuOpen ? 'secondary' : 'outline'}
            size="sm"
            className="h-7 gap-1 px-2 text-xs"
            aria-expanded={ioMenuOpen}
            aria-haspopup="menu"
            title="Export or import plan"
            onClick={() => {
              setIoMenuOpen((o) => !o);
              setHelpOpen(false);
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
            onClick={() => setSettingsOpen((o) => !o)}
            title="Plot dimensions and settings"
          >
            <Settings className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Settings</span>
          </Button>

          <Button
            variant={helpOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            aria-label="Keyboard shortcuts"
            aria-expanded={helpOpen}
            title="Keyboard shortcuts"
            onClick={() => {
              setHelpOpen((o) => !o);
              setIoMenuOpen(false);
            }}
          >
            <HelpCircle className="w-3.5 h-3.5" />
          </Button>

          {ioMenuOpen && (
            <div
              role="menu"
              className="absolute right-0 top-9 z-40 w-48 rounded-lg border border-border bg-popover p-1 shadow-lg"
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
            <div className="absolute right-0 top-9 z-40 w-72 rounded-lg border border-border bg-popover p-3 shadow-lg">
              <div className="mb-2 text-xs font-semibold text-foreground">Keyboard Shortcuts</div>
              <div className="space-y-1.5">
                {SHORTCUTS.map(([keys, desc]) => (
                  <div key={keys} className="flex items-center justify-between gap-2 text-[11px]">
                    <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                      {keys}
                    </kbd>
                    <span className="text-right text-muted-foreground">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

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

      {settingsOpen && (
        <div className="grid gap-3 border-b border-border bg-muted/40 p-3 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto]">
          <div className="space-y-1">
            <Label className="text-xs">Width (m)</Label>
            <Input type="number" min={MIN_DIM_M} max={MAX_DIM_M} step="0.25" value={draftWidth} onChange={(e) => setDraftWidth(Number(e.target.value))} className="h-8" />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Height (m)</Label>
            <Input type="number" min={MIN_DIM_M} max={MAX_DIM_M} step="0.25" value={draftHeight} onChange={(e) => setDraftHeight(Number(e.target.value))} className="h-8" />
          </div>
          {scope.kind === 'legacy' && (
            <div className="space-y-1">
              <Label className="text-xs">Surface</Label>
              <Select value={draftSurface} onValueChange={(v) => setDraftSurface(v as PlanSurface)}>
                <SelectTrigger className="h-8 text-xs" title="Canvas surface — swaps floor, enclosure shell, weather and equipment palette">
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
          <label className="flex items-center gap-2 pt-5 text-sm">
            <input
              type="checkbox"
              checked={draftAllowOutsideBeds}
              onChange={(e) => setDraftAllowOutsideBeds(e.target.checked)}
            />
            Allow planting outside beds
          </label>
          <Button size="sm" className="mt-5 h-8" onClick={() => applySettings()}>Apply</Button>
          {pendingResize && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-600/40 bg-amber-500/10 p-2 text-xs sm:col-span-full" role="alert">
              <span>Resize to {pendingResize.widthM} × {pendingResize.heightM} m removes {pendingResize.crops} crop cells, {pendingResize.ground} ground cells and {pendingResize.equipment} equipment footprints. Apply as one undoable change?</span>
              <span className="flex gap-2">
                <Button size="sm" variant="ghost" onClick={cancelResize}>Cancel</Button>
                <Button size="sm" onClick={confirmResize}>Confirm resize</Button>
              </span>
            </div>
          )}
        </div>
      )}
    </>
  );
}
