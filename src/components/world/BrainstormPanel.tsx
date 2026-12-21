import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Droplets,
  GitCompare,
  Layers,
  MapPin,
  PenLine,
  Sparkles,
  Sun,
  Thermometer,
  Trash2,
  X,
} from 'lucide-react';

import type { PlanEditor } from '@/components/designer/usePlanEditor';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import {
  computeVariantComparison,
  generateGhostProposal,
  type GhostArchitectProposal,
} from '@/lib/brainstorm';
import type { CrossWorldCouplingReport, SolsticePreset } from '@/lib/crossWorldPhysics';
import { PANE_SPECS } from '@/lib/paneLayout';
import type { BrainstormAccent } from '@/types';

export type BrainstormSketchTool = 'none' | 'pin' | 'chalk';

export interface BrainstormPanelProps {
  editor: PlanEditor;
  open: boolean;
  onClose: () => void;
  sketchTool: BrainstormSketchTool;
  onSketchToolChange: (tool: BrainstormSketchTool) => void;
  pinDraftText: string;
  onPinDraftTextChange: (text: string) => void;
  pinColor: BrainstormAccent;
  onPinColorChange: (color: BrainstormAccent) => void;
  chalkPointCount: number;
  onFinishChalk: () => void;
  onCancelChalk: () => void;
  showCompanionAuras: boolean;
  onToggleCompanionAuras: () => void;
  solstice: SolsticePreset;
  onSolsticeChange: (s: SolsticePreset) => void;
  timeOfDay: number;
  onTimeOfDayChange: (t: number) => void;
  compareVariantId: string | null;
  onCompareVariantChange: (id: string | null) => void;
  wipeSplit01: number;
  onWipeSplitChange: (split01: number) => void;
  ghostProposal: GhostArchitectProposal | null;
  onGhostProposalChange: (proposal: GhostArchitectProposal | null) => void;
  coupling: CrossWorldCouplingReport | null;
  topPx?: number;
  bottomPx?: number;
  widthPx?: number;
  maxWidthPx?: number;
  resizable?: boolean;
  onWidthChange?: (nextWidth: number) => void;
  onWidthReset?: () => void;
}

const PIN_COLORS: Array<{ id: BrainstormAccent; label: string; dot: string }> = [
  { id: 'amber', label: 'Amber', dot: 'bg-amber-500' },
  { id: 'sky', label: 'Sky', dot: 'bg-sky-500' },
  { id: 'emerald', label: 'Emerald', dot: 'bg-emerald-500' },
  { id: 'rose', label: 'Rose', dot: 'bg-rose-500' },
];

const QUICK_PROMPTS = [
  'Add a 4x6 m greenhouse in the northwest corner',
  'Add 2 raised beds of tomatoes',
  'Wrap south border with pollinator flowers',
  'Add a drip irrigation line',
];

function fmtSigned(v: number, unit = ''): string {
  const sign = v > 0 ? '+' : '';
  return `${sign}${v}${unit}`;
}

export function BrainstormPanel({
  editor,
  open,
  onClose,
  sketchTool,
  onSketchToolChange,
  pinDraftText,
  onPinDraftTextChange,
  pinColor,
  onPinColorChange,
  chalkPointCount,
  onFinishChalk,
  onCancelChalk,
  showCompanionAuras,
  onToggleCompanionAuras,
  solstice,
  onSolsticeChange,
  timeOfDay,
  onTimeOfDayChange,
  compareVariantId,
  onCompareVariantChange,
  wipeSplit01,
  onWipeSplitChange,
  ghostProposal,
  onGhostProposalChange,
  coupling,
  topPx = 56,
  bottomPx = 72,
  widthPx = PANE_SPECS.worldDrawerWidthPx.default,
  maxWidthPx = PANE_SPECS.worldDrawerWidthPx.max,
  resizable = false,
  onWidthChange,
  onWidthReset,
}: BrainstormPanelProps) {
  const [tab, setTab] = useState<'sketch' | 'variants' | 'ghost'>('sketch');
  const [variantName, setVariantName] = useState('');
  const [promptText, setPromptText] = useState('');

  const activePlan = editor.canonicalPlanRef.current ?? editor.planRef.current;
  const activeVariant = useMemo(
    () => editor.brainstorm.variants.find((v) => v.id === compareVariantId) ?? null,
    [compareVariantId, editor.brainstorm.variants],
  );

  const variantDelta = useMemo(() => {
    if (!activePlan || !activeVariant) return null;
    return computeVariantComparison(activePlan, activeVariant.plan, editor.crops);
  }, [activePlan, activeVariant, editor.crops]);

  if (!open) return null;

  const runPrompt = (text: string) => {
    const plan = editor.canonicalPlanRef.current ?? editor.planRef.current;
    if (!plan || !text.trim()) return;
    const proposal = generateGhostProposal(text, plan, editor.crops, editor.surface);
    onGhostProposalChange(proposal);
    setTab('ghost');
  };

  return (
    <aside
      data-testid="world-brainstorm-panel"
      aria-label="3D Brainstorm Studio"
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
          label="Resize Brainstorm drawer"
          testId="world-drawer-resize-handle"
          className="absolute inset-y-0 left-0 z-10 w-2.5"
          onChange={onWidthChange}
          onReset={onWidthReset}
        />
      )}
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
          <span className="truncate text-xs font-semibold text-foreground">Brainstorm Overlay</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close brainstorm overlay"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-border bg-muted/40 p-1 text-[10.5px] font-semibold">
        <button
          type="button"
          onClick={() => setTab('sketch')}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors ${tab === 'sketch' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Sketch &amp; Sun
        </button>
        <button
          type="button"
          onClick={() => setTab('variants')}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors ${tab === 'variants' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          A/B Wipe ({editor.brainstorm.variants.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('ghost')}
          className={`min-w-0 flex-1 whitespace-nowrap rounded-md px-1.5 py-1 transition-colors ${tab === 'ghost' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
        >
          Ghost AI
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {tab === 'sketch' && (
          <>
            {/* Spatial Sticky Pins */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">3D Spatial Pins ({editor.brainstorm.pins.length})</span>
                {editor.brainstorm.pins.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { void editor.clearBrainstormPins(); }}
                    className="text-[10.5px] text-muted-foreground hover:text-destructive"
                  >
                    Clear all
                  </button>
                )}
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={pinDraftText}
                  onChange={(e) => onPinDraftTextChange(e.target.value)}
                  placeholder="Note text (e.g. Frost pocket)"
                  className="min-w-0 flex-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs outline-none focus:border-primary"
                />
                <button
                  type="button"
                  data-testid="brainstorm-pin-toggle"
                  aria-pressed={sketchTool === 'pin'}
                  onClick={() => onSketchToolChange(sketchTool === 'pin' ? 'none' : 'pin')}
                  className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    sketchTool === 'pin'
                      ? 'bg-amber-600 text-white'
                      : 'border border-border bg-muted/60 text-foreground hover:bg-accent'
                  }`}
                >
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{sketchTool === 'pin' ? 'Click 3D' : 'Drop'}</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                {PIN_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-label={c.label}
                    onClick={() => onPinColorChange(c.id)}
                    className={`h-4 w-4 rounded-full ${c.dot} ${pinColor === c.id ? 'ring-2 ring-foreground ring-offset-1 ring-offset-background' : 'opacity-65 hover:opacity-100'}`}
                  />
                ))}
                <span className="ml-auto text-[10.5px] text-muted-foreground">Non-destructive notes</span>
              </div>
              {editor.brainstorm.pins.length > 0 && (
                <div className="max-h-24 space-y-1 overflow-y-auto pt-1">
                  {editor.brainstorm.pins.map((pin) => (
                    <div
                      key={pin.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-2 py-1"
                    >
                      <span className="truncate font-medium text-foreground">{pin.text}</span>
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {pin.xM}m,{pin.yM}m
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove pin ${pin.text}`}
                        onClick={() => { void editor.removeBrainstormPin(pin.id); }}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Ground Chalk Loops */}
            <div className="space-y-1.5 border-t border-border pt-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">Ground Chalk Loops ({editor.brainstorm.strokes.length})</span>
                {editor.brainstorm.strokes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => { void editor.clearBrainstormStrokes(); }}
                    className="text-[10.5px] text-muted-foreground hover:text-destructive"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="brainstorm-chalk-toggle"
                  aria-pressed={sketchTool === 'chalk'}
                  onClick={() => onSketchToolChange(sketchTool === 'chalk' ? 'none' : 'chalk')}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors ${
                    sketchTool === 'chalk'
                      ? 'bg-sky-600 text-white'
                      : 'border border-border bg-muted/60 text-foreground hover:bg-accent'
                  }`}
                >
                  <PenLine className="h-3.5 w-3.5" />
                  <span>{sketchTool === 'chalk' ? `Sketching (${chalkPointCount} pts)` : 'Sketch Zone Loop'}</span>
                </button>
                {sketchTool === 'chalk' && chalkPointCount >= 2 && (
                  <button
                    type="button"
                    onClick={onFinishChalk}
                    className="rounded-md bg-emerald-600 px-2 py-1.5 font-semibold text-white hover:bg-emerald-700"
                  >
                    Done
                  </button>
                )}
                {sketchTool === 'chalk' && chalkPointCount > 0 && (
                  <button
                    type="button"
                    onClick={onCancelChalk}
                    className="rounded-md border border-border px-2 py-1.5 text-muted-foreground hover:text-foreground"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            {/* Companion & Spacing 3D Aura Rings */}
            <div className="space-y-1.5 border-t border-border pt-2.5">
              <button
                type="button"
                data-testid="brainstorm-auras-toggle"
                aria-pressed={showCompanionAuras}
                onClick={onToggleCompanionAuras}
                className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 font-medium transition-colors ${
                  showCompanionAuras
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                    : 'border-border bg-muted/40 text-foreground hover:bg-accent'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5" />
                  Companion &amp; Spacing 3D Auras
                </span>
                <span className="font-mono text-[10px] uppercase">{showCompanionAuras ? 'ON' : 'OFF'}</span>
              </button>
              {showCompanionAuras && (
                <div className="flex items-center gap-3 text-[10.5px] text-muted-foreground">
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-500" />Companion</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-rose-500" />Antagonist</span>
                  <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" />Crowded</span>
                </div>
              )}
            </div>

            {/* Solstice Shadow Sweep */}
            <div className="space-y-1.5 border-t border-border pt-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 font-semibold text-foreground">
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  Solstice Shadow Sweep
                </span>
                <span className="font-mono text-[10.5px] text-muted-foreground">{Math.round(timeOfDay * 24)}:00</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['winter', 'equinox', 'summer'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => onSolsticeChange(s)}
                    className={`rounded-md py-1 text-[11px] font-medium capitalize transition-colors ${
                      solstice === s
                        ? 'bg-amber-600 text-white'
                        : 'border border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
              <input
                type="range"
                aria-label="Shadow sweep time of day"
                min={0.22}
                max={0.82}
                step={0.01}
                value={Math.max(0.22, Math.min(0.82, timeOfDay))}
                onChange={(e) => onTimeOfDayChange(Number.parseFloat(e.target.value))}
                className="w-full accent-amber-600"
              />
            </div>
          </>
        )}

        {tab === 'variants' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-muted-foreground">
              Save non-destructive layout forks, scrub the 3D split curtain to compare changes, and commit the winner.
            </p>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={variantName}
                onChange={(e) => setVariantName(e.target.value)}
                placeholder={`Option ${String.fromCharCode(65 + editor.brainstorm.variants.length)}`}
                className="min-w-0 flex-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs outline-none focus:border-primary"
              />
              <button
                type="button"
                data-testid="brainstorm-fork-btn"
                onClick={() => {
                  const name = variantName.trim() || `Option ${String.fromCharCode(65 + editor.brainstorm.variants.length)}`;
                  void editor.saveBrainstormVariant(name).then((id) => {
                    if (id) onCompareVariantChange(id);
                    setVariantName('');
                  });
                }}
                className="flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 font-semibold text-primary-foreground hover:opacity-90"
              >
                <Copy className="h-3 w-3" />
                Fork
              </button>
            </div>

            {editor.brainstorm.variants.length > 0 && (
              <div className="space-y-1.5">
                {editor.brainstorm.variants.map((v) => {
                  const active = compareVariantId === v.id;
                  return (
                    <div
                      key={v.id}
                      className={`rounded-lg border p-2 transition-colors ${
                        active ? 'border-sky-500 bg-sky-500/10' : 'border-border bg-muted/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => onCompareVariantChange(active ? null : v.id)}
                          className="flex min-w-0 flex-1 items-center gap-1.5 text-left font-semibold text-foreground"
                        >
                          <GitCompare className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                          <span className="truncate">{v.label}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => { void editor.commitBrainstormVariant(v.id); }}
                          className="rounded bg-emerald-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Apply
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete variant ${v.label}`}
                          onClick={() => {
                            if (active) onCompareVariantChange(null);
                            void editor.deleteBrainstormVariant(v.id);
                          }}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {activeVariant && variantDelta && (
              <div className="space-y-2 rounded-lg border border-sky-500/40 bg-sky-500/10 p-2.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-foreground">3D Split Wipe Curtain</span>
                  <span className="font-mono text-sky-700 dark:text-sky-300">{Math.round(wipeSplit01 * 100)}%</span>
                </div>
                <input
                  type="range"
                  data-testid="brainstorm-wipe-slider"
                  aria-label="3D variant split wipe curtain"
                  min={0}
                  max={1}
                  step={0.02}
                  value={wipeSplit01}
                  onChange={(e) => onWipeSplitChange(Number.parseFloat(e.target.value))}
                  className="w-full accent-sky-600"
                />
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                  <div className="rounded bg-background/80 px-2 py-1">
                    <div className="text-muted-foreground">Est. Yield</div>
                    <div className="font-semibold text-foreground">{fmtSigned(variantDelta.deltaYieldKg, ' kg')}</div>
                  </div>
                  <div className="rounded bg-background/80 px-2 py-1">
                    <div className="text-muted-foreground">Planted Area</div>
                    <div className="font-semibold text-foreground">{fmtSigned(variantDelta.deltaPlantedAreaM2, ' m²')}</div>
                  </div>
                  <div className="rounded bg-background/80 px-2 py-1">
                    <div className="text-muted-foreground">Companions</div>
                    <div className="font-semibold text-foreground">{fmtSigned(variantDelta.deltaCompanions)}</div>
                  </div>
                  <div className="rounded bg-background/80 px-2 py-1">
                    <div className="text-muted-foreground">Cell Diff</div>
                    <div className="font-semibold text-foreground">
                      {variantDelta.changedGroundCells + variantDelta.changedPlantCells} cells
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'ghost' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-muted-foreground">
              Describe a layout idea offline — it renders as a walkable translucent 3D blueprint before you commit.
            </p>
            <div className="flex gap-1.5">
              <input
                type="text"
                data-testid="ghost-architect-input"
                value={promptText}
                onChange={(e) => setPromptText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && promptText.trim()) runPrompt(promptText);
                }}
                placeholder="e.g. 4x6 m greenhouse north..."
                className="min-w-0 flex-1 rounded-md border border-border bg-muted/40 px-2 py-1 text-xs outline-none focus:border-primary"
              />
              <button
                type="button"
                data-testid="ghost-architect-preview-btn"
                onClick={() => runPrompt(promptText)}
                className="rounded-md bg-sky-600 px-2.5 py-1 font-semibold text-white hover:bg-sky-700"
              >
                Ghost
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {QUICK_PROMPTS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => {
                    setPromptText(preset);
                    runPrompt(preset);
                  }}
                  className="rounded-md border border-border bg-muted/40 px-2 py-1 text-[10.5px] text-foreground hover:border-sky-500 hover:bg-sky-500/10"
                >
                  {preset}
                </button>
              ))}
            </div>

            {ghostProposal && (
              <div
                data-testid="ghost-proposal-card"
                className="space-y-2 rounded-lg border border-sky-500/50 bg-sky-500/10 p-2.5"
              >
                <div className="font-semibold text-foreground">{ghostProposal.summary}</div>
                <div className="font-mono text-[10.5px] text-muted-foreground">
                  +{ghostProposal.addedGround.length} structure cells · +{ghostProposal.addedPlanting.length} crop cells · {fmtSigned(ghostProposal.comparison.deltaYieldKg, ' kg')}
                </div>
                {ghostProposal.warnings.map((w) => (
                  <div key={w} className="text-[10.5px] text-amber-700 dark:text-amber-300">{w}</div>
                ))}
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="ghost-proposal-commit"
                    disabled={ghostProposal.addedGround.length === 0 && ghostProposal.addedPlanting.length === 0}
                    onClick={() => {
                      void editor.applyGhostProposal(ghostProposal)
                        .then(() => onGhostProposalChange(null))
                        .catch(() => undefined);
                    }}
                    className="flex flex-1 items-center justify-center gap-1 rounded-md bg-emerald-600 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Commit to Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => onGhostProposalChange(null)}
                    className="rounded-md border border-border bg-background px-2.5 py-1.5 font-medium text-muted-foreground hover:text-foreground"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Coupled Cross-World Physics Strip */}
      {coupling && (
        <div
          data-testid="cross-world-physics-strip"
          className="border-t border-border bg-muted/40 px-3 py-2 text-[10.5px]"
        >
          <div className="mb-1 flex items-center justify-between font-mono uppercase tracking-wide text-muted-foreground">
            <span>Coupled Physics · Depth {coupling.nestingDepth}</span>
            <span>DLI ×{coupling.effectiveDliFactor.toFixed(2)}</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 font-mono text-foreground">
            <div className="flex items-center gap-1">
              <Thermometer className="h-3 w-3 text-amber-600" />
              <span>
                {coupling.stackedThermalDeltaC > 0
                  ? `+${coupling.stackedThermalDeltaC}°C buffer`
                  : 'Open air'}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <Droplets className="h-3 w-3 text-sky-600" />
              <span>
                {coupling.cisternCapacityL > 0
                  ? `${coupling.cisternCapacityL}L${coupling.cisternRunwayDays ? ` (${coupling.cisternRunwayDays}d)` : ''}`
                  : `${coupling.roofCatchmentM2}m² roof`}
              </span>
            </div>
          </div>
          {coupling.shadeFactor01 > 0 && (
            <div className="mt-1 font-mono text-[10px] text-amber-700 dark:text-amber-300">
              Shade {Math.round(coupling.shadeFactor01 * 100)}% from {coupling.shadingNeighbors.join(', ')}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
