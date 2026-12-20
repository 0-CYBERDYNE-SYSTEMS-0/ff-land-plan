import {
  Cpu,
  DoorOpen,
  Droplets,
  Gauge,
  Layers,
  Sprout,
  Sun,
  Thermometer,
  X,
} from 'lucide-react';

import { assetBySlug } from '@/data/assets';
import {
  computeLeafVpdKPa,
  defaultDeviceConfigForSlug,
  estimateLedPpfdAndDli,
  GROWING_MEDIUM_OPTIONS,
  TRAINING_METHOD_OPTIONS,
  type Inspected3DTarget,
} from '@/lib/worldInspection';
import type { StructurePortalCandidate } from '@/lib/structurePortals';
import type {
  Crop,
  Environment,
  EquipmentInstanceConfig,
  ExhaustRouting,
  GrowingMediumKind,
  GrowingSpace,
  GrowingTargetRef,
  PlantTrainingMethod,
  VesselConfig,
} from '@/types';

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
}

const CLIMATE_DEVICE_SLUGS = new Set([
  'hvac-unit',
  'heater-unit',
  'dehumidifier',
  'humidifier',
  'exhaust-fan',
  'clip-fan',
  'co2-tank',
  'sensor-node',
]);

const EXHAUST_ROUTING_SLUGS = new Set(['exhaust-fan', 'clip-fan', 'hvac-unit']);
const HYDRO_DEVICE_SLUGS = new Set(['nutrient-reservoir', 'fish-tank']);
const PHOTOPERIOD_PRESETS: ReadonlyArray<{ label: string; hours: number }> = [
  { label: '24/0', hours: 24 },
  { label: '18/6', hours: 18 },
  { label: '12/12', hours: 12 },
];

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

function vpdToneClass(vpdKPa: number): string {
  if (vpdKPa < 0.4) return 'border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300';
  if (vpdKPa <= 1.6) return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  return 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300';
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
  const currentTargetRef: GrowingTargetRef =
    target.kind === 'level' ? target.target : { kind: 'floor' };

  const activeMediumOption = showVessel
    ? GROWING_MEDIUM_OPTIONS.find((opt) => opt.id === target.vesselConfig.medium) ?? GROWING_MEDIUM_OPTIONS[0]
    : null;

  const deviceInstance = showDevice && target.kind === 'structure' ? target.instance : null;
  const deviceSlug = showDevice && target.kind === 'structure' ? target.structure.slug : '';
  const deviceConfig: EquipmentInstanceConfig = deviceInstance
    ? {
        ...defaultDeviceConfigForSlug(deviceSlug, environment?.setpoints),
        ...(deviceInstance.config ?? {}),
      }
    : {};

  const isLightDevice = deviceSlug === 'grow-light';
  const isClimateDevice = CLIMATE_DEVICE_SLUGS.has(deviceSlug);
  const isHydroDevice = HYDRO_DEVICE_SLUGS.has(deviceSlug);
  const hasExhaustRouting = EXHAUST_ROUTING_SLUGS.has(deviceSlug);

  const lightPhysics = isLightDevice ? assetBySlug(deviceSlug)?.physics : undefined;
  const ledFootprintM2 =
    lightPhysics?.kind === 'light'
      ? lightPhysics.footprintM2
      : Math.max(0.25, (deviceInstance?.widthM ?? 0.5) * (deviceInstance?.depthM ?? 0.5));
  const ledMetrics = isLightDevice
    ? estimateLedPpfdAndDli(
        deviceConfig.watts ?? 0,
        deviceConfig.efficacyUmolJ ?? 0,
        ledFootprintM2,
        deviceConfig.dimmerPct ?? 100,
        deviceConfig.photoperiodH ?? 18,
      )
    : null;

  const dayTempC = deviceConfig.dayTempC ?? environment?.setpoints?.coolC ?? 24;
  const nightTempC = deviceConfig.nightTempC ?? environment?.setpoints?.heatC ?? 20;
  const targetRhPct = deviceConfig.targetRhPct ?? environment?.setpoints?.rhMaxPct ?? 60;
  const leafTempOffsetC = deviceConfig.leafTempOffsetC ?? -1.5;
  const canopyVpdKPa = isClimateDevice
    ? computeLeafVpdKPa(dayTempC, targetRhPct, leafTempOffsetC)
    : 0;

  const syncRoomSetpoints = () => {
    const patch: NonNullable<Environment['setpoints']> = {};
    if (deviceConfig.dayTempC !== undefined) patch.coolC = deviceConfig.dayTempC;
    else patch.coolC = dayTempC;
    if (deviceConfig.nightTempC !== undefined) patch.heatC = deviceConfig.nightTempC;
    else patch.heatC = nightTempC;
    if (deviceConfig.targetRhPct !== undefined) patch.rhMaxPct = deviceConfig.targetRhPct;
    else patch.rhMaxPct = targetRhPct;
    if (deviceSlug === 'co2-tank' && environment?.setpoints?.co2Ppm !== undefined) {
      patch.co2Ppm = environment.setpoints.co2Ppm;
    }
    onUpdateEnvironmentSetpoints(patch);
  };

  return (
    <aside
      data-testid="world-inspector-drawer"
      aria-label="3D target inspector"
      className="pointer-events-auto absolute right-3 top-28 z-20 flex max-h-[calc(100%-12rem)] w-80 flex-col overflow-hidden rounded-xl border border-border/80 bg-background/95 text-xs shadow-2xl backdrop-blur-md"
    >
      <div className="flex items-start justify-between gap-2 border-b border-border/70 px-3 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="truncate text-sm font-semibold text-foreground">{headerTitle}</h2>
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
          <section className="flex flex-col gap-2.5 rounded-lg border border-border/70 bg-muted/25 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                {isLightDevice ? (
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                ) : isHydroDevice ? (
                  <Droplets className="h-3.5 w-3.5 text-cyan-500" />
                ) : isClimateDevice ? (
                  <Thermometer className="h-3.5 w-3.5 text-rose-500" />
                ) : (
                  <Cpu className="h-3.5 w-3.5 text-primary" />
                )}
                <span>Hardware Control Faceplate</span>
              </div>
              <span className="rounded bg-background/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {deviceSlug}
              </span>
            </div>

            {isLightDevice && ledMetrics && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="inspector-led-dimmer" className={LABEL_CLS}>LED Dimmer</label>
                    <span className="font-mono text-[11px] font-semibold tabular-nums text-foreground">
                      {Math.round(deviceConfig.dimmerPct ?? 100)}%
                    </span>
                  </div>
                  <input
                    id="inspector-led-dimmer"
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={deviceConfig.dimmerPct ?? 100}
                    onChange={(e) =>
                      onUpdateDeviceConfig(deviceInstance.id, { dimmerPct: Number(e.target.value) })
                    }
                    className="h-1.5 w-full cursor-pointer accent-amber-500"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <span className={LABEL_CLS}>Photoperiod</span>
                  <div className="grid grid-cols-3 gap-1">
                    {PHOTOPERIOD_PRESETS.map((preset) => {
                      const active = (deviceConfig.photoperiodH ?? 18) === preset.hours;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() =>
                            onUpdateDeviceConfig(deviceInstance.id, { photoperiodH: preset.hours })
                          }
                          className={`h-7 rounded-md border text-[11px] font-semibold tabular-nums transition-colors ${
                            active
                              ? 'border-amber-500/70 bg-amber-500/20 text-amber-800 dark:text-amber-200'
                              : 'border-border/70 bg-background text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="inspector-auto-flip" className={LABEL_CLS}>Auto-Flip Date</label>
                  <input
                    id="inspector-auto-flip"
                    type="date"
                    className={INPUT_CLS}
                    value={deviceConfig.autoFlipDate ?? ''}
                    onChange={(e) =>
                      onUpdateDeviceConfig(deviceInstance.id, {
                        autoFlipDate: e.target.value || undefined,
                      })
                    }
                  />
                </div>

                <div className="grid grid-cols-2 gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 p-2">
                  <div>
                    <div className="text-[10px] text-amber-800/80 dark:text-amber-200/80">PPFD</div>
                    <div className="text-xs font-semibold tabular-nums text-foreground">
                      {ledMetrics.ppfdUmol} <span className="text-[10px] font-normal text-muted-foreground">µmol/m²/s</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-amber-800/80 dark:text-amber-200/80">DLI</div>
                    <div className="text-xs font-semibold tabular-nums text-foreground">
                      {ledMetrics.dliMol} <span className="text-[10px] font-normal text-muted-foreground">mol/m²/d</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {isClimateDevice && (
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between rounded-md border px-2 py-1.5 text-[11px] font-semibold">
                  <span className="flex items-center gap-1 text-muted-foreground">
                    <Gauge className="h-3.5 w-3.5" />
                    Canopy VPD
                  </span>
                  <span className={`rounded border px-1.5 py-0.5 tabular-nums ${vpdToneClass(canopyVpdKPa)}`}>
                    {canopyVpdKPa.toFixed(2)} kPa
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="inspector-day-temp" className={LABEL_CLS}>Day Temp (°C)</label>
                    <input
                      id="inspector-day-temp"
                      type="number"
                      step="0.5"
                      className={INPUT_CLS}
                      value={deviceConfig.dayTempC ?? ''}
                      onChange={(e) =>
                        onUpdateDeviceConfig(deviceInstance.id, {
                          dayTempC: parseOptionalNumber(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="inspector-night-temp" className={LABEL_CLS}>Night Temp (°C)</label>
                    <input
                      id="inspector-night-temp"
                      type="number"
                      step="0.5"
                      className={INPUT_CLS}
                      value={deviceConfig.nightTempC ?? ''}
                      onChange={(e) =>
                        onUpdateDeviceConfig(deviceInstance.id, {
                          nightTempC: parseOptionalNumber(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="inspector-target-rh" className={LABEL_CLS}>Target RH %</label>
                    <input
                      id="inspector-target-rh"
                      type="number"
                      min={0}
                      max={100}
                      step="1"
                      className={INPUT_CLS}
                      value={deviceConfig.targetRhPct ?? ''}
                      onChange={(e) =>
                        onUpdateDeviceConfig(deviceInstance.id, {
                          targetRhPct: parseOptionalNumber(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="inspector-leaf-offset" className={LABEL_CLS}>Leaf Offset (°C)</label>
                    <input
                      id="inspector-leaf-offset"
                      type="number"
                      step="0.5"
                      className={INPUT_CLS}
                      value={deviceConfig.leafTempOffsetC ?? -1.5}
                      onChange={(e) =>
                        onUpdateDeviceConfig(deviceInstance.id, {
                          leafTempOffsetC: parseOptionalNumber(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>

                {hasExhaustRouting && (
                  <div className="flex flex-col gap-1">
                    <span className={LABEL_CLS}>Exhaust Routing</span>
                    <div className="grid grid-cols-2 gap-1">
                      {(['parent-room', 'outdoor'] as const satisfies readonly ExhaustRouting[]).map((route) => {
                        const active = (deviceConfig.exhaustRouting ?? 'parent-room') === route;
                        return (
                          <button
                            key={route}
                            type="button"
                            onClick={() =>
                              onUpdateDeviceConfig(deviceInstance.id, { exhaustRouting: route })
                            }
                            className={`h-7 rounded-md border text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-primary/70 bg-primary/15 text-foreground'
                                : 'border-border/70 bg-background text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {route === 'parent-room' ? 'Parent Room' : 'Outdoor'}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={syncRoomSetpoints}
                  className="h-7 w-full rounded-md border border-border/80 bg-background px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-accent"
                >
                  Sync to Room Setpoints
                </button>
              </div>
            )}

            {isHydroDevice && (
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <label htmlFor="inspector-ec" className={LABEL_CLS}>Target EC (mS/cm)</label>
                  <input
                    id="inspector-ec"
                    type="number"
                    min={0}
                    step="0.1"
                    className={INPUT_CLS}
                    value={deviceConfig.targetEcMsCm ?? ''}
                    onChange={(e) =>
                      onUpdateDeviceConfig(deviceInstance.id, {
                        targetEcMsCm: parseOptionalNumber(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="inspector-ph" className={LABEL_CLS}>Target pH</label>
                  <input
                    id="inspector-ph"
                    type="number"
                    min={0}
                    max={14}
                    step="0.1"
                    className={INPUT_CLS}
                    value={deviceConfig.targetPh ?? ''}
                    onChange={(e) =>
                      onUpdateDeviceConfig(deviceInstance.id, {
                        targetPh: parseOptionalNumber(e.target.value),
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="inspector-water-temp" className={LABEL_CLS}>Water Temp (°C)</label>
                  <input
                    id="inspector-water-temp"
                    type="number"
                    step="0.5"
                    className={INPUT_CLS}
                    value={deviceConfig.waterTempC ?? ''}
                    onChange={(e) =>
                      onUpdateDeviceConfig(deviceInstance.id, {
                        waterTempC: parseOptionalNumber(e.target.value),
                      })
                    }
                  />
                </div>

                {deviceSlug === 'fish-tank' && (
                  <>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="inspector-salinity" className={LABEL_CLS}>Salinity (ppt)</label>
                      <input
                        id="inspector-salinity"
                        type="number"
                        min={0}
                        step="0.5"
                        className={INPUT_CLS}
                        value={deviceConfig.salinityPpt ?? ''}
                        onChange={(e) =>
                          onUpdateDeviceConfig(deviceInstance.id, {
                            salinityPpt: parseOptionalNumber(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="inspector-do" className={LABEL_CLS}>Target DO (mg/L)</label>
                      <input
                        id="inspector-do"
                        type="number"
                        min={0}
                        step="0.1"
                        className={INPUT_CLS}
                        value={deviceConfig.targetDoMgL ?? ''}
                        onChange={(e) =>
                          onUpdateDeviceConfig(deviceInstance.id, {
                            targetDoMgL: parseOptionalNumber(e.target.value),
                          })
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label htmlFor="inspector-feed" className={LABEL_CLS}>Feed Rate (% BW/d)</label>
                      <input
                        id="inspector-feed"
                        type="number"
                        min={0}
                        step="0.1"
                        className={INPUT_CLS}
                        value={deviceConfig.feedingRatePctBw ?? ''}
                        onChange={(e) =>
                          onUpdateDeviceConfig(deviceInstance.id, {
                            feedingRatePctBw: parseOptionalNumber(e.target.value),
                          })
                        }
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </section>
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
