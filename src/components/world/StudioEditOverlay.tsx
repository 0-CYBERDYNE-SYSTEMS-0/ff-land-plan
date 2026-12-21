import { useMemo, useState, type RefObject } from 'react';
import {
  Box,
  DoorOpen,
  Eraser,
  Layers,
  Minus,
  MousePointer2,
  Paintbrush,
  PaintBucket,
  Pipette,
  Plus,
  Redo2,
  RotateCw,
  Search,
  Slash,
  Sprout,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

import type { PlanEditor, Tool } from '@/components/designer/usePlanEditor';
import { assetLibrary } from '@/data/assets';
import { buildMasterHomesteadCompound } from '@/data/nestedCompoundDemo';
import { growingTargetKey } from '@/lib/growingTargets';
import type { MovableStructure } from '@/lib/spatialMutations';
import { MAX_ENVIRONMENT_NESTING_DEPTH, type StructurePortalCandidate } from '@/lib/structurePortals';
import type { Inspected3DTarget } from '@/lib/worldInspection';
import type { Environment, GrowingSpace } from '@/types';
import { WorldInspectorDrawer } from './WorldInspectorDrawer';
import { WorldTreeDrawer } from './WorldTreeDrawer';

export interface StudioEditOverlayProps {
  editor: PlanEditor;
  studioMode: boolean;
  dimmed: boolean;
  ancestry: Environment[];
  hoveredPortal: StructurePortalCandidate | null;
  selectedStructure: MovableStructure | null;
  selectedPortal: StructurePortalCandidate | null;
  inspectedSpace: GrowingSpace | null;
  inspectedTarget?: Inspected3DTarget | null;
  worldTreeOpen?: boolean;
  studioPaletteTab: 'crops' | 'assets' | null;
  onStudioPaletteTabChange: (tab: 'crops' | 'assets' | null) => void;
  dragDimensionsLabel: string | null;
  topPx: number;
  leftStackBottomPx: number;
  rightDrawerTopPx: number;
  bottomPx: number;
  drawerBottomPx: number;
  containerW: number;
  rightDrawerWidthPx: number;
  rightDrawerMaxWidthPx: number;
  leftTreeWidthPx: number;
  leftTreeMaxWidthPx: number;
  drawerResizable: boolean;
  onRightDrawerWidthChange: (next: number) => void;
  onRightDrawerWidthReset: () => void;
  onLeftTreeWidthChange: (next: number) => void;
  onLeftTreeWidthReset: () => void;
  bottomBarRef?: RefObject<HTMLDivElement | null>;
  studioDockRef?: RefObject<HTMLDivElement | null>;
  leftInsetPx: number;
  onEnterPortal: (portal: StructurePortalCandidate) => void;
  onSelectAncestor: (environmentId: string) => void;
  onClearSelection: () => void;
  onClearInspected?: () => void;
  onToggleWorldTree?: () => void;
  onRotateSelected: () => void;
  onNudgeSizeSelected: (deltaWM: number, deltaHM: number) => void;
  onDeleteSelected: () => void;
  onInspectSpace: (space: GrowingSpace | null) => void;
  onPortalCardHoverChange?: (hovered: boolean) => void;
  onEnterStudio?: () => void;
}

const STUDIO_TOOLS: Array<{ id: Tool; label: string; keyHint: string; icon: typeof MousePointer2 }> = [
  { id: 'select', label: 'Select & Move', keyHint: '1 / V', icon: MousePointer2 },
  { id: 'brush', label: 'Paint Crop', keyHint: '2 / B', icon: Paintbrush },
  { id: 'asset', label: 'Place Asset', keyHint: '3', icon: Box },
  { id: 'rect', label: 'Rectangle', keyHint: '4 / R', icon: Square },
  { id: 'line', label: 'Line', keyHint: '5 / L', icon: Slash },
  { id: 'fill', label: 'Fill', keyHint: '6 / G', icon: PaintBucket },
  { id: 'pick', label: 'Eyedropper', keyHint: '7 / I', icon: Pipette },
  { id: 'erase', label: 'Erase', keyHint: '8', icon: Eraser },
];

function fmtM(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
}

export function StudioEditOverlay({
  editor,
  studioMode,
  dimmed,
  ancestry,
  hoveredPortal,
  selectedStructure,
  selectedPortal,
  inspectedSpace,
  inspectedTarget = null,
  worldTreeOpen = false,
  studioPaletteTab,
  onStudioPaletteTabChange,
  dragDimensionsLabel,
  topPx,
  leftStackBottomPx,
  rightDrawerTopPx,
  bottomPx,
  drawerBottomPx,
  containerW,
  rightDrawerWidthPx,
  rightDrawerMaxWidthPx,
  leftTreeWidthPx,
  leftTreeMaxWidthPx,
  drawerResizable,
  onRightDrawerWidthChange,
  onRightDrawerWidthReset,
  onLeftTreeWidthChange,
  onLeftTreeWidthReset,
  bottomBarRef,
  studioDockRef,
  leftInsetPx,
  onEnterPortal,
  onSelectAncestor,
  onClearSelection,
  onClearInspected,
  onToggleWorldTree,
  onRotateSelected,
  onNudgeSizeSelected,
  onDeleteSelected,
  onInspectSpace,
  onPortalCardHoverChange,
  onEnterStudio,
}: StudioEditOverlayProps) {
  const [search, setSearch] = useState('');

  const visibleCrops = useMemo(() => {
    const q = search.trim().toLowerCase();
    return editor.crops
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q))
      .slice(0, 40);
  }, [editor.crops, search]);

  const visibleAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    const surface = editor.surface;
    const allowedCategories = editor.paletteCategories;
    return assetLibrary.filter((a) => {
      if (allowedCategories && !allowedCategories.includes(a.category)) return false;
      if (a.surfaces && !a.surfaces.includes(surface)) return false;
      if (!q) return true;
      return a.label.toLowerCase().includes(q) || a.slug.toLowerCase().includes(q) || a.category.toLowerCase().includes(q);
    });
  }, [editor.paletteCategories, editor.surface, search]);

  const growingSpaces = editor.environment?.layout?.growingSpaces ?? [];
  const matchingSelectedSpace = useMemo<GrowingSpace | null>(() => {
    if (!selectedStructure || growingSpaces.length === 0) return null;
    if (selectedStructure.instanceId) {
      const byId = growingSpaces.find((s) => s.id === selectedStructure.instanceId);
      if (byId) return byId;
    }
    const cx = selectedStructure.xM + selectedStructure.widthM / 2;
    const cz = selectedStructure.yM + selectedStructure.heightM / 2;
    return growingSpaces.find(
      (s) => cx >= s.x - 0.15 && cx <= s.x + s.widthM + 0.15 && cz >= s.y - 0.15 && cz <= s.y + s.depthM + 0.15,
    ) ?? null;
  }, [growingSpaces, selectedStructure]);

  const inspectedSpaceIndex = inspectedSpace
    ? growingSpaces.findIndex((s) => s.id === inspectedSpace.id)
    : -1;

  const showRackBar = Boolean(inspectedSpace && !dimmed);
  const showSelectedBar = Boolean(selectedStructure && !inspectedSpace && !dimmed);
  const showPortalHoverCard = Boolean(
    hoveredPortal && !dimmed && !inspectedSpace && !selectedStructure,
  );
  const studioLeftOffsetPx = leftInsetPx;
  const paletteWidthPx = Math.min(256, Math.max(192, containerW - leftInsetPx - 12));

  return (
    <>
      {/* Live Drag Dimension Readout during 3D Move/Resize */}
      {dragDimensionsLabel && (
        <div
          style={{ top: `${topPx}px` }}
          className="pointer-events-none absolute left-1/2 z-30 -translate-x-1/2 rounded-full border border-primary/50 bg-background/95 px-3.5 py-1.5 font-mono text-xs font-semibold text-foreground shadow-lg backdrop-blur-md"
        >
          {dragDimensionsLabel}
        </div>
      )}

      {/* Full-Bleed 3D Studio Edit Mode — Floating Left Tool Dock + Quick Palette */}
      {studioMode && !dimmed && (
        <>
          <div
            ref={studioDockRef}
            data-testid="world-studio-dock"
            style={{
              top: `${topPx}px`,
              maxHeight: `calc(100% - ${topPx + drawerBottomPx}px)`,
            }}
            className="pointer-events-auto absolute left-3 z-20 flex flex-col items-center gap-1 overflow-y-auto rounded-xl border border-border/80 bg-background/95 p-1.5 shadow-xl backdrop-blur-md"
          >
            <div className="shrink-0 px-1 pb-1 text-center font-mono text-[9px] font-semibold uppercase tracking-wider text-primary">
              3D Edit
            </div>
            {STUDIO_TOOLS.map((t) => {
              const Icon = t.icon;
              const active = editor.tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  title={`${t.label} (${t.keyHint})`}
                  aria-label={t.label}
                  aria-pressed={active}
                  onClick={() => {
                    editor.setTool(t.id);
                    if (t.id === 'brush') onStudioPaletteTabChange('crops');
                    else if (t.id === 'asset') onStudioPaletteTabChange('assets');
                  }}
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
            <span aria-hidden className="my-0.5 h-px w-5 shrink-0 bg-border" />
            <button
              type="button"
              title="Pick Crop"
              aria-label="Pick Crop"
              aria-pressed={studioPaletteTab === 'crops'}
              onClick={() => {
                setSearch('');
                onStudioPaletteTabChange(studioPaletteTab === 'crops' ? null : 'crops');
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                studioPaletteTab === 'crops'
                  ? 'bg-emerald-600 text-white'
                  : 'text-emerald-700 hover:bg-accent dark:text-emerald-400'
              }`}
            >
              <Sprout className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Pick Structure or Equipment"
              aria-label="Pick Structure or Equipment"
              aria-pressed={studioPaletteTab === 'assets'}
              onClick={() => {
                setSearch('');
                onStudioPaletteTabChange(studioPaletteTab === 'assets' ? null : 'assets');
              }}
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                studioPaletteTab === 'assets'
                  ? 'bg-amber-600 text-white'
                  : 'text-amber-700 hover:bg-accent dark:text-amber-400'
              }`}
            >
              <Box className="h-4 w-4" />
            </button>
            <span aria-hidden className="my-0.5 h-px w-5 shrink-0 bg-border" />
            <button
              type="button"
              title="Undo (Ctrl/Cmd+Z)"
              disabled={editor.undoRef.current.length === 0}
              onClick={editor.undo}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              title="Redo (Ctrl/Cmd+Shift+Z)"
              disabled={editor.redoRef.current.length === 0}
              onClick={editor.redo}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-40"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          {/* Floating Quick Crop / Asset Picker Popover */}
          {studioPaletteTab && (
            <div
              data-testid="world-studio-palette"
              style={{
                top: `${leftStackBottomPx}px`,
                left: `${studioLeftOffsetPx}px`,
                width: `${paletteWidthPx}px`,
                maxHeight: `calc(100% - ${leftStackBottomPx + drawerBottomPx}px)`,
              }}
              className="pointer-events-auto absolute z-20 flex flex-col overflow-hidden rounded-xl border border-border/80 bg-background/95 shadow-2xl backdrop-blur-md"
            >
              <div className="flex items-center justify-between border-b border-border px-3 py-2">
                <span className="text-xs font-semibold text-foreground">
                  {studioPaletteTab === 'crops' ? 'Crops (Brush)' : 'Structures & Equipment'}
                </span>
                <button
                  type="button"
                  onClick={() => onStudioPaletteTabChange(null)}
                  aria-label="Close palette"
                  className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="border-b border-border px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-1">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={studioPaletteTab === 'crops' ? 'Filter crops…' : 'Filter structures…'}
                    className="w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
                  />
                </div>
              </div>
              <div className="flex-1 space-y-1 overflow-y-auto p-2">
                {studioPaletteTab === 'crops'
                  ? visibleCrops.map((crop) => {
                      const active = editor.activeCropId === crop.id;
                      return (
                        <button
                          key={crop.id}
                          type="button"
                          onClick={() => {
                            editor.setActiveCropId(crop.id);
                            editor.setTool('brush');
                          }}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'hover:bg-accent text-foreground'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                              style={{ backgroundColor: crop.colorHex }}
                            />
                            <span className="truncate font-medium">{crop.name}</span>
                          </span>
                          <span className={`font-mono text-[10px] ${active ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                            {crop.growthDays}d
                          </span>
                        </button>
                      );
                    })
                  : visibleAssets.map((asset) => {
                      const active = editor.activeAssetSlug === asset.slug;
                      return (
                        <button
                          key={asset.slug}
                          type="button"
                          onClick={() => {
                            editor.setActiveAssetSlug(asset.slug);
                            editor.setTool('asset');
                          }}
                          className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'hover:bg-accent text-foreground'
                          }`}
                        >
                          <span className="flex items-center gap-2 truncate">
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-sm border border-black/15"
                              style={{ backgroundColor: asset.colorHex }}
                            />
                            <span className="truncate font-medium">{asset.label}</span>
                          </span>
                          <span className={`font-mono text-[10px] ${active ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>
                            {fmtM(asset.defaultWM)}×{fmtM(asset.defaultHM)}m
                          </span>
                        </button>
                      );
                    })}
              </div>
            </div>
          )}
        </>
      )}

      {/* Single Mutually-Exclusive Bottom Contextual Bar Slot (Rack Inspector / Selected Structure / Portal Hover) */}
      {(showRackBar || showSelectedBar || showPortalHoverCard) && (
        <div
          ref={bottomBarRef}
          style={{ bottom: `${bottomPx}px` }}
          className={`pointer-events-none absolute inset-x-3 z-20 flex ${showPortalHoverCard ? 'justify-end' : 'justify-center'}`}
        >
          {showPortalHoverCard && hoveredPortal && (
            <div
              data-testid="world-portal-hover-card"
              onMouseEnter={() => onPortalCardHoverChange?.(true)}
              onMouseLeave={() => onPortalCardHoverChange?.(false)}
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2.5 rounded-xl border border-emerald-500/50 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <DoorOpen className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span className="truncate">{hoveredPortal.label}</span>
                </div>
                <div className="font-mono text-[11px] text-muted-foreground">
                  {fmtM(hoveredPortal.widthM)} × {fmtM(hoveredPortal.heightM)} m
                  {hoveredPortal.linkedEnvironmentId
                    ? ` · ${hoveredPortal.linkedPlantedCount} planted inside`
                    : ' · New proportionate interior'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onEnterPortal(hoveredPortal)}
                className="flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
              >
                <span>Enter</span>
                <kbd className="rounded bg-white/20 px-1 font-mono text-[10px]">
                  {studioMode ? '↵' : 'E'}
                </kbd>
              </button>
            </div>
          )}

          {showRackBar && inspectedSpace && (
            <div
              data-testid="world-rack-tier-bar"
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-sky-500/50 bg-background/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md"
            >
              <div className="mr-1 flex items-center gap-1.5">
                <Layers className="h-3.5 w-3.5 text-sky-600" />
                <div>
                  <div className="font-semibold text-foreground">{inspectedSpace.label}</div>
                  <div className="font-mono text-[10px] text-muted-foreground">
                    {fmtM(inspectedSpace.widthM)} × {fmtM(inspectedSpace.depthM)} m · {inspectedSpace.levels.length} tier{inspectedSpace.levels.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>

              {growingSpaces.length > 1 && (
                <button
                  type="button"
                  title="Cycle next growing system"
                  onClick={() => {
                    const nextIdx = (inspectedSpaceIndex + 1) % growingSpaces.length;
                    onInspectSpace(growingSpaces[nextIdx] ?? null);
                  }}
                  className="rounded-md border border-border bg-muted/50 px-2 py-1 font-mono text-[10.5px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  {inspectedSpaceIndex + 1}/{growingSpaces.length} ▸
                </button>
              )}

              <div className="flex flex-wrap items-center gap-1">
                {inspectedSpace.levels.map((level, idx) => {
                  const targetKey = growingTargetKey({
                    kind: 'growing-level',
                    growingSpaceId: inspectedSpace.id,
                    levelId: level.id,
                  });
                  const active = editor.activeTargetKey === targetKey;
                  const canonical = editor.canonicalPlanRef.current ?? editor.planRef.current;
                  const count = Object.keys(canonical?.targets?.[targetKey]?.planting ?? {}).length;
                  return (
                    <button
                      key={level.id}
                      type="button"
                      data-testid={`rack-tier-btn-${idx}`}
                      aria-pressed={active}
                      onClick={() => editor.selectTarget(targetKey)}
                      className={`flex items-center gap-1 rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-sky-600 text-white shadow-sm'
                          : 'border border-border bg-muted/50 text-foreground hover:bg-accent'
                      }`}
                    >
                      <span>T{idx + 1}</span>
                      <span className={`text-[10px] ${active ? 'text-white/80' : 'text-muted-foreground'}`}>
                        {fmtM(level.elevationM)}m
                      </span>
                      {count > 0 && (
                        <span className={`rounded px-1 text-[9.5px] ${active ? 'bg-white/20 text-white' : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'}`}>
                          {count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="rack-tier-exit-btn"
                onClick={() => onInspectSpace(null)}
                aria-label="Exit tier inspector"
                className="ml-1 flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1 text-xs font-medium text-foreground hover:bg-accent"
              >
                <span>Done</span>
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {showSelectedBar && selectedStructure && (
            <div
              data-testid="world-selected-structure-bar"
              className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-xl border border-primary/40 bg-background/95 px-3 py-2 text-xs shadow-xl backdrop-blur-md"
            >
              <div className="mr-1">
                <div className="font-semibold text-foreground">{selectedStructure.label}</div>
                <div className="font-mono text-[10.5px] text-muted-foreground">
                  {fmtM(selectedStructure.widthM)} × {fmtM(selectedStructure.heightM)} m
                  {studioMode
                    ? ` · Drag box to move${selectedStructure.resizable ? ' · Drag handles to resize' : ''}`
                    : ' · Read-only inspect'}
                </div>
              </div>

              {matchingSelectedSpace && (
                <button
                  type="button"
                  data-testid="world-inspect-tiers-btn"
                  onClick={() => onInspectSpace(matchingSelectedSpace)}
                  className="flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-sky-700"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>Inspect {matchingSelectedSpace.levels.length} Tiers</span>
                </button>
              )}

              {selectedPortal && (
                <button
                  type="button"
                  onClick={() => onEnterPortal(selectedPortal)}
                  className="flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-700"
                >
                  <DoorOpen className="h-3.5 w-3.5" />
                  <span>Enter Inside</span>
                  <kbd className="rounded bg-white/20 px-1 font-mono text-[10px]">
                    {studioMode ? '↵' : 'E'}
                  </kbd>
                </button>
              )}

              {!studioMode && onEnterStudio && (
                <button
                  type="button"
                  data-testid="world-enter-studio-from-selection"
                  onClick={onEnterStudio}
                  className="flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <span>Edit in 3D</span>
                </button>
              )}

              {studioMode && selectedStructure.kind === 'ground-region' && (
                <button
                  type="button"
                  onClick={onRotateSelected}
                  title="Rotate 90° clockwise"
                  className="flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>Rotate</span>
                </button>
              )}

              {studioMode && selectedStructure.resizable && (
                <div className="flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-1">
                  <span className="font-mono text-[10px] text-muted-foreground">W</span>
                  <button
                    type="button"
                    aria-label="Shrink width"
                    onClick={() => onNudgeSizeSelected(-0.5, 0)}
                    className="rounded p-0.5 hover:bg-accent"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Grow width"
                    onClick={() => onNudgeSizeSelected(0.5, 0)}
                    className="rounded p-0.5 hover:bg-accent"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                  <span aria-hidden className="mx-0.5 h-3 w-px bg-border" />
                  <span className="font-mono text-[10px] text-muted-foreground">D</span>
                  <button
                    type="button"
                    aria-label="Shrink depth"
                    onClick={() => onNudgeSizeSelected(0, -0.5)}
                    className="rounded p-0.5 hover:bg-accent"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    aria-label="Grow depth"
                    onClick={() => onNudgeSizeSelected(0, 0.5)}
                    className="rounded p-0.5 hover:bg-accent"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              )}

              {studioMode && !(selectedStructure.kind === 'equipment-instance' && selectedStructure.slug === 'plant-rack') && (
                <button
                  type="button"
                  onClick={onDeleteSelected}
                  title="Remove structure"
                  className="flex items-center gap-1 rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-xs font-medium text-destructive hover:bg-destructive hover:text-destructive-foreground"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClearSelection}
                aria-label="Deselect structure"
                className="rounded-md p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Contextual In-3D Inspector Drawer (Beds, Patches, Vessels, Hardware Faceplate, Nested Portals) */}
      {inspectedTarget && !inspectedSpace && !dimmed && (
        <WorldInspectorDrawer
          target={inspectedTarget}
          crops={editor.crops}
          environment={editor.environment}
          nestingDepth={Math.max(1, ancestry.length)}
          maxNestingDepth={MAX_ENVIRONMENT_NESTING_DEPTH}
          studioMode={studioMode}
          topPx={rightDrawerTopPx}
          bottomPx={drawerBottomPx}
          widthPx={rightDrawerWidthPx}
          maxWidthPx={rightDrawerMaxWidthPx}
          resizable={drawerResizable}
          onWidthChange={onRightDrawerWidthChange}
          onWidthReset={onRightDrawerWidthReset}
          onClose={() => {
            onClearInspected?.();
            onClearSelection();
          }}
          onEnterPortal={onEnterPortal}
          onInspectSpace={(space) => onInspectSpace(space)}
          onUpdateVesselConfig={(target, patch) => {
            if (target.kind === 'level') {
              void editor.updateVesselConfig({ spaceId: target.space.id }, patch);
            } else if (target.kind === 'structure') {
              void editor.updateVesselConfig(
                { spaceId: target.space?.id ?? null, vesselKey: target.vesselKey },
                patch,
              );
            } else {
              void editor.updateVesselConfig({ vesselKey: target.vesselKey }, patch);
            }
          }}
          onUpdateDeviceConfig={(instanceId, patch) => {
            void editor.updateEquipmentInstanceConfig(instanceId, patch);
          }}
          onUpdateEnvironmentSetpoints={(patch) => {
            void editor.updateEnvironmentSetpoints(patch);
          }}
          onPlantCrop={(cellKey, cropId, targetRef) => {
            void editor.plantCropAtCell(cellKey, cropId, targetRef);
          }}
        />
      )}

      {/* Collapsible Russian-Doll World Tree Drawer */}
      {!dimmed && (
        <WorldTreeDrawer
          open={worldTreeOpen}
          nodes={editor.environmentTree}
          activeEnvironmentId={editor.environment?.id ?? null}
          topPx={leftStackBottomPx}
          bottomPx={drawerBottomPx}
          leftPx={studioLeftOffsetPx}
          widthPx={leftTreeWidthPx}
          maxWidthPx={leftTreeMaxWidthPx}
          resizable={drawerResizable}
          onWidthChange={onLeftTreeWidthChange}
          onWidthReset={onLeftTreeWidthReset}
          onSelectEnvironment={(environmentId) => {
            onSelectAncestor(environmentId);
            onToggleWorldTree?.();
          }}
          onLoadMasterCompound={() => {
            void editor.loadSitePreset(buildMasterHomesteadCompound);
            onToggleWorldTree?.();
          }}
          onClose={() => onToggleWorldTree?.()}
          studioMode={studioMode}
        />
      )}
    </>
  );
}
