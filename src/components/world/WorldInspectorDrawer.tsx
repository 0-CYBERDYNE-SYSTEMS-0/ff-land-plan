import {
  DoorOpen,
  Layers,
  Sprout,
  X,
} from 'lucide-react';

import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { DeviceControlCard } from '@/components/world/DeviceControlCard';
import { assetBySlug } from '@/data/assets';
import { cropV5SpecFor } from '@/data/cropsV5';
import {
  defaultRegimenForMedium,
  REGIMEN_PRESETS,
  type RegimenId,
} from '@/data/regimens';
import { PANE_SPECS } from '@/lib/paneLayout';
import {
  GROWING_MEDIUM_OPTIONS,
  TRAINING_METHOD_OPTIONS,
  type Inspected3DTarget,
} from '@/lib/worldInspection';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import type {
  ArchetypeId,
  Crop,
  Environment,
  EquipmentInstanceConfig,
  GrowingMediumKind,
  GrowingSpace,
  GrowingTargetRef,
  PlantTrainingMethod,
  VesselConfig,
} from '@/types';

const WORLD_PHYSICS_BANNERS: Partial<Record<ArchetypeId, string>> = {
  'orchard-food-forest': 'Food Forest · Canopy-shade understory attenuation active',
  'houseplant-zone': 'Houseplant Zone · Cardinal window solar attenuation active',
  'shrimp-ras': 'Shrimp RAS · Biofloc N-cycle & DO blower monitoring',
  'aquaponics-house': 'Aquaponics · Closed TAN→NO₃⁻ loop with salinity guardrail',
  'aquaculture-pond': 'Aquaculture Pond · Surface aeration & thermal buffering',
  'shade-house': 'Shade House · Rain-permeable 50% knitted shade cloth',
  'passive-solar-greenhouse': 'Passive Solar · North thermal mass wall & winter gain',
  'mushroom-house': 'Mushroom House · High-RH fruiting & HEPA fresh-air exchange',
};

export interface WorldInspectorDrawerProps {
  target: Inspected3DTarget | null;
  crops: Crop[];
  environment: Environment | null;
  nestingDepth: number;
  maxNestingDepth: number;
  studioMode: boolean;
  onClose: () => void;
  onEnterPortal: (portal: StructurePortalCandidate) => void;
  onInspectSpace: (space: GrowingSpace) => void;
  onUpdateVesselConfig: (target: Inspected3DTarget, patch: Partial<VesselConfig>) => void;
  onUpdateDeviceConfig: (instanceId: string, patch: Partial<EquipmentInstanceConfig>) => void;
  onUpdateEnvironmentSetpoints: (patch: NonNullable<Environment['setpoints']>) => void;
  onPlantCrop?: (cellKey: string, cropId: number | null, targetRef?: GrowingTargetRef) => void;
  topPx?: number;
  bottomPx?: number;
  widthPx?: number;
  maxWidthPx?: number;
  resizable?: boolean;
  onWidthChange?: (nextWidth: number) => void;
  onWidthReset?: () => void;
}

const SELECT_CLS =
  'h-7 w-full rounded-md border border-border/80 bg-background px-2 text-xs text-foreground focus:border-primary focus:outline-none';
const INPUT_CLS =
  'h-7 w-full rounded-md border border-border/80 bg-background px-2 text-xs tabular-nums text-foreground focus:border-primary focus:outline-none';
const LABEL_CLS = 'text-[10px] font-medium uppercase tracking-wide text-muted-foreground';

function fmtM(v: number): string {
  const r = Math.round(v * 100) / 100;
  return Number.isInteger(r) ? `${r}` : r.toFixed(2).replace(/0$/, '');
}

function formatSlug(slug: string): string {
  return assetBySlug(slug)?.label ?? slug
    .split('-')
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join(' ');
}

function parseOptionalNumber(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : undefined;
}

export function WorldInspectorDrawer({
  target,
  crops,
  environment,
  nestingDepth,
  maxNestingDepth,
  studioMode,
  onClose,
  onEnterPortal,
  onInspectSpace,
  onUpdateVesselConfig,
  onUpdateDeviceConfig,
  onUpdateEnvironmentSetpoints,
  onPlantCrop,
  topPx = 56,
  bottomPx = 72,
  widthPx = PANE_SPECS.worldDrawerWidthPx.default,
  maxWidthPx = PANE_SPECS.worldDrawerWidthPx.max,
  resizable = false,
  onWidthChange,
  onWidthReset,
}: WorldInspectorDrawerProps) {
  if (!target) return null;

  const headerTitle =
    target.kind === 'structure'
      ? (target.instance?.config?.label || target.structure.label)
      : target.kind === 'level'
        ? `${target.space.label} · ${target.levelLabel}`
        : (target.groundSlug ? formatSlug(target.groundSlug) : 'Bare Soil Patch');

  const headerSubtitle =
    target.kind === 'structure'
      ? `${fmtM(target.structure.widthM)} × ${fmtM(target.structure.heightM)} m · Cell ${target.cellKey}${
          target.structure.elevationM > 0 ? ` · +${fmtM(target.structure.elevationM)} m` : ''
        }`
      : target.kind === 'level'
        ? `${fmtM(target.space.widthM)} × ${fmtM(target.space.depthM)} m · Elev ${fmtM(target.elevationM)} m · Cell ${target.cellKey}`
        : `Cell ${target.cellKey} (${target.x}, ${target.y}) · Elev ${fmtM(target.elevationM)} m`;

  const portal = target.kind === 'structure' ? target.portal : null;
  const maxDepthReached = nestingDepth >= maxNestingDepth;

  const showVessel =
    target.kind === 'patch' ||
    target.kind === 'level' ||
    (target.kind === 'structure' && target.isVessel);

  const showDevice =
    target.kind === 'structure' &&
    target.isDevice &&
    target.instance !== null;

  const currentCrop = target.cropId !== null ? crops.find((c) => c.id === target.cropId) ?? null : null;
  const dryCureTarget = currentCrop ? cropV5SpecFor(currentCrop).dryCureTarget ?? null : null;
  const currentTargetRef: GrowingTargetRef =
    target.kind === 'level' ? target.target : { kind: 'floor' };

  const activeMediumOption = showVessel
    ? GROWING_MEDIUM_OPTIONS.find((opt) => opt.id === target.vesselConfig.medium) ?? GROWING_MEDIUM_OPTIONS[0]
    : null;

  const deviceInstance = showDevice && target.kind === 'structure' ? target.instance : null;
  const worldPhysicsBanner = environment ? WORLD_PHYSICS_BANNERS[environment.archetype] ?? null : null;

  return (
    <aside
      data-testid="world-inspector-drawer"
      aria-label="3D target inspector"
      style={{
        top: `${topPx}px`,
        width: `${widthPx}px`,
        maxHeight: `calc(100% - ${topPx + bottomPx}px)`,
      }}
      className="pointer-events-auto absolute right-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-col overflow-hidden rounded-xl border border-border/80 bg-background/95 text-xs shadow-2xl backdrop-blur-md"
    >
      {resizable && onWidthChange && (
        <ResizeHandle
          orientation="vertical"
          invert
          value={widthPx}
          min={PANE_SPECS.worldDrawerWidthPx.min}
          max={maxWidthPx}
          defaultValue={PANE_SPECS.worldDrawerWidthPx.default}
          label="Resize 3D inspector drawer"
          testId="world-drawer-resize-handle"
          className="absolute inset-y-0 left-0 z-10 w-2.5"
          onChange={onWidthChange}
          onReset={onWidthReset}
        />
      )}
      <div className="flex items-start justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-xs font-semibold text-foreground">{headerTitle}</h2>
            {studioMode && (
              <span className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
                Studio
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[11px] tabular-nums text-muted-foreground">{headerSubtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-3 overflow-y-auto p-3">
        {worldPhysicsBanner && (
          <div
            data-testid="world-inspector-physics-banner"
            className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-[10px] font-medium text-sky-900 dark:text-sky-200"
          >
            {worldPhysicsBanner}
          </div>
        )}
        {portal && (
          <section className="rounded-lg border border-sky-500/35 bg-sky-500/10 p-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-sky-900 dark:text-sky-200">
              <DoorOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Enterable Structure</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px]">
              <div className="rounded bg-background/70 px-1.5 py-1">
                <div className="text-muted-foreground">Footprint</div>
                <div className="font-semibold tabular-nums text-foreground">
                  {fmtM(portal.widthM)}×{fmtM(portal.heightM)} m
                </div>
              </div>
              <div className="rounded bg-background/70 px-1.5 py-1">
                <div className="text-muted-foreground">Nesting</div>
                <div className="font-semibold tabular-nums text-foreground">
                  Depth {nestingDepth}/{maxNestingDepth}
                </div>
              </div>
              <div className="rounded bg-background/70 px-1.5 py-1">
                <div className="text-muted-foreground">Interior</div>
                <div className="font-semibold tabular-nums text-foreground">
                  {portal.linkedEnvironmentId ? `${portal.linkedPlantedCount} planted` : 'Empty'}
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={maxDepthReached}
              onClick={() => onEnterPortal(portal)}
              className="mt-2.5 flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-sky-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-sky-700 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
            >
              <DoorOpen className="h-3.5 w-3.5" />
              <span>Enter Inside</span>
            </button>
            {maxDepthReached && (
              <p className="mt-1.5 text-center text-[10px] font-medium text-amber-700 dark:text-amber-300">
                Max nesting depth ({maxNestingDepth}) reached
              </p>
            )}
          </section>
        )}

        {showVessel && (
          <section className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/25 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                <Sprout className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Crop &amp; Root Zone</span>
              </div>
              {target.kind === 'structure' && target.plantedCells > 0 && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-emerald-700 dark:text-emerald-300">
                  {target.plantedCells} planted
                </span>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <span className={LABEL_CLS}>Current Crop</span>
              <div className="flex items-center gap-2 rounded-md border border-border/60 bg-background/80 px-2 py-1.5">
                {currentCrop ? (
                  <>
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/15"
                      style={{ backgroundColor: currentCrop.colorHex }}
                    />
                    <span className="truncate font-medium text-foreground">
                      {currentCrop.emoji ? `${currentCrop.emoji} ` : ''}{currentCrop.name}
                    </span>
                    <span className="ml-auto shrink-0 text-[10px] text-muted-foreground">
                      {currentCrop.growthDays}d
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">Empty / Unplanted</span>
                )}
              </div>
              {onPlantCrop && (
                <select
                  aria-label="Swap crop"
                  className={SELECT_CLS}
                  value={target.cropId ?? ''}
                  onChange={(e) => {
                    const nextId = e.target.value === '' ? null : Number(e.target.value);
                    onPlantCrop(
                      target.cellKey,
                      nextId !== null && Number.isFinite(nextId) ? nextId : null,
                      currentTargetRef,
                    );
                  }}
                >
                  <option value="">None (Clear cell)</option>
                  {crops.map((crop) => (
                    <option key={crop.id} value={crop.id}>
                      {crop.emoji ? `${crop.emoji} ` : ''}{crop.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-medium" className={LABEL_CLS}>Growing Medium</label>
              <select
                id="inspector-medium"
                className={SELECT_CLS}
                value={target.vesselConfig.medium ?? 'living-soil'}
                onChange={(e) =>
                  onUpdateVesselConfig(target, { medium: e.target.value as GrowingMediumKind })
                }
              >
                {GROWING_MEDIUM_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-regimen" className={LABEL_CLS}>Feeding Regimen</label>
              <select
                id="inspector-regimen"
                className={SELECT_CLS}
                value={target.vesselConfig.regimenId ?? defaultRegimenForMedium(target.vesselConfig.medium).id}
                onChange={(e) =>
                  onUpdateVesselConfig(target, { regimenId: e.target.value as RegimenId })
                }
              >
                {REGIMEN_PRESETS.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            {dryCureTarget && (
              <div
                title={dryCureTarget.notes}
                className="flex items-center justify-between gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1 text-[10px]"
              >
                <span className="font-medium text-amber-900 dark:text-amber-200">Post-Harvest Dry/Cure</span>
                <span className="shrink-0 font-semibold tabular-nums text-foreground">
                  {dryCureTarget.tempC} °C / {dryCureTarget.rhPct}% RH · {dryCureTarget.days} d
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="inspector-volume" className={LABEL_CLS}>Vessel Volume (L)</label>
                <input
                  id="inspector-volume"
                  type="number"
                  min={0}
                  step="0.5"
                  placeholder="e.g. 20"
                  className={INPUT_CLS}
                  value={target.vesselConfig.volumeL ?? ''}
                  onChange={(e) =>
                    onUpdateVesselConfig(target, { volumeL: parseOptionalNumber(e.target.value) })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="inspector-dryback" className={LABEL_CLS}>Dryback %</label>
                <input
                  id="inspector-dryback"
                  type="number"
                  min={0}
                  max={100}
                  step="1"
                  placeholder={String(activeMediumOption?.defaultDrybackPct ?? 0)}
                  className={INPUT_CLS}
                  value={target.vesselConfig.drybackPct ?? ''}
                  onChange={(e) =>
                    onUpdateVesselConfig(target, { drybackPct: parseOptionalNumber(e.target.value) })
                  }
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-training" className={LABEL_CLS}>Training Method</label>
              <select
                id="inspector-training"
                className={SELECT_CLS}
                value={target.vesselConfig.training ?? 'none'}
                onChange={(e) =>
                  onUpdateVesselConfig(target, { training: e.target.value as PlantTrainingMethod })
                }
              >
                {TRAINING_METHOD_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="inspector-flip-date" className={LABEL_CLS}>Photoperiod Flip Date</label>
              <input
                id="inspector-flip-date"
                type="date"
                className={INPUT_CLS}
                value={target.vesselConfig.flipDate ?? ''}
                onChange={(e) =>
                  onUpdateVesselConfig(target, { flipDate: e.target.value || undefined })
                }
              />
            </div>

            {target.kind === 'structure' && target.space && (
              <button
                type="button"
                onClick={() => onInspectSpace(target.space!)}
                className="mt-1 flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-border/80 bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Inspect Tiers</span>
              </button>
            )}
          </section>
        )}

        {showDevice && deviceInstance && (
          <DeviceControlCard
            instance={deviceInstance}
            environment={environment}
            onUpdateConfig={onUpdateDeviceConfig}
            onUpdateEnvironmentSetpoints={onUpdateEnvironmentSetpoints}
          />
        )}

        {target.kind === 'structure' && !portal && !showVessel && !showDevice && (
          <section className="rounded-lg border border-border/70 bg-muted/25 p-2.5 text-[11px] text-muted-foreground">
            {target.isDevice && !target.instance
              ? 'This equipment block is painted on the floor map and has no saved hardware instance config yet.'
              : 'No editable vessel, portal, or device controls are attached to this structure.'}
          </section>
        )}
      </div>
    </aside>
  );
}
