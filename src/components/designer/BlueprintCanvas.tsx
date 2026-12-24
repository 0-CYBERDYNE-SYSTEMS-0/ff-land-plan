import { useState } from 'react';
import { Hand, Layers, Ruler, Sprout } from 'lucide-react';

import { effectivePlantingArea } from '@/lib/plan';
import { useUnits } from '@/hooks/useUnits';
import { feetToMeters, metersToFeet } from '@/lib/units';
import { cn } from '@/lib/utils';
import { assetBySlug } from '@/data/assets';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { PlanEditor } from './usePlanEditor';

export function BlueprintCanvas({ editor, onOpenStarters }: { editor: PlanEditor; onOpenStarters?: () => void }) {
  const {
    canvasRef,
    shellRef,
    planRef,
    viewportRef,
    viewportVersion,
    planVersion,
    environment,
    activeTarget,
    placementMessage,
    handlePointerDown,
    handlePointerMove,
    finishStroke,
    setHoverKey,
    hoverKey,
    activeCrop,
    activeAsset,
    rectMode,
    rectPreview,
    zoomLabel,
    zoomPct,
    zoomIn,
    zoomOut,
    zoomReset,
    zoomFit,
    showPlants,
    togglePlantsLayer,
    showGround,
    toggleGroundLayer,
    spaceHeld,
    isPanning,
    cropById,
    setActiveAssetSlug,
    setTool,
    underlayMeta,
    calibratingUnderlay,
    cancelUnderlayCalibration,
    applyUnderlayCalibration,
  } = editor;
  const { units } = useUnits();
  const [calibDistance, setCalibDistance] = useState('');
  const [calibUnit, setCalibUnit] = useState<'ft' | 'm'>(() => (units === 'imperial' ? 'ft' : 'm'));

  // P0-4: cursor derives from STATE (re-renders live), not bare refs.
  const grabCursor = spaceHeld || isPanning;
  const plan = planRef.current;
  const layout = environment?.layout;
  const meterScale = plan ? viewportRef.current.cellPx / plan.cellM : 1;
  const hasTargetCrops = Object.values(plan?.targets ?? {}).some((t) => Object.keys(t.planting ?? {}).length > 0);
  const hasSpacesOrInstances =
    (environment?.layout?.growingSpaces.length ?? 0) > 0 || (environment?.instances?.length ?? 0) > 0;
  const blankPlan = !!plan &&
    !underlayMeta &&
    !calibratingUnderlay &&
    !hasTargetCrops &&
    !hasSpacesOrInstances &&
    Object.keys(plan.planting).length === 0 &&
    Object.keys(plan.ground).length === 0;

  // Always-on cell readout: the 2D map should explain itself at any zoom and
  // with any tool selected, not only while the Select tool is active.
  let hoverReadout: string | null = null;
  if (hoverKey && plan) {
    const crop = plan.planting[hoverKey] !== undefined ? cropById.get(plan.planting[hoverKey]) : undefined;
    const groundSlug = plan.ground[hoverKey];
    const asset = groundSlug ? assetBySlug(groundSlug) : undefined;
    if (crop && asset) hoverReadout = `${crop.emoji ?? '🌱'} ${crop.name} · ${asset.label}`;
    else if (crop) hoverReadout = `${crop.emoji ?? '🌱'} ${crop.name}`;
    else if (asset) hoverReadout = `${asset.emoji} ${asset.label}`;
    else hoverReadout = 'Empty soil';
  }

  // P1-10: rect HUD chip — reuses the shared area/plants helpers.
  let rectHud: string | null = null;
  if (rectPreview) {
    const w = Math.abs(rectPreview.x1 - rectPreview.x0) + 1;
    const h = Math.abs(rectPreview.y1 - rectPreview.y0) + 1;
    const cells = w * h;
    const cellM = plan?.cellM ?? 0.25;
    const areaM2 = Number((cells * cellM * cellM).toFixed(2));
    if (rectMode === 'plants' && activeCrop) {
      rectHud = `${w}×${h} · ${areaM2} m² · ≈${effectivePlantingArea(activeCrop, [{ cells, cellM }])} plants`;
    } else if (rectMode === 'asset' && activeAsset) {
      rectHud = `${w}×${h} · ${areaM2} m² · ${activeAsset.emoji} ${activeAsset.label}`;
    } else {
      rectHud = `${w}×${h} · ${areaM2} m²`;
    }
  }

  return (
    <div ref={shellRef} className="relative h-[60dvh] min-h-[320px] bg-muted/30 xl:h-auto xl:min-h-0 xl:flex-1">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        className={cn(
          'block h-full w-full touch-none outline-none',
          grabCursor ? 'cursor-grabbing' : 'cursor-crosshair',
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        onPointerLeave={() => setHoverKey(null)}
        onContextMenu={(e) => e.preventDefault()}
      />

      {blankPlan && (
        <div className="absolute left-1/2 top-1/2 z-10 w-[min(92%,22rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-background/95 p-4 text-center shadow-lg backdrop-blur">
          <div className="text-sm font-semibold text-foreground">Start designing your garden</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Place a bed, open a starter layout, or paint your first crop.
          </p>
          <div className="mt-3 grid gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveAssetSlug('raised-bed');
                setTool('asset');
              }}
            >
              Place a Raised Bed
            </Button>
            <Button size="sm" variant="outline" onClick={() => onOpenStarters?.()}>
              Use a Starter Layout
            </Button>
            <Button size="sm" onClick={() => setTool('brush')}>
              Paint Crops
            </Button>
          </div>
        </div>
      )}

      {plan && layout && (
        <svg
          key={`${planVersion}:${viewportVersion}`}
          viewBox={`0 0 ${viewportRef.current.viewW} ${viewportRef.current.viewH}`}
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full"
          aria-hidden="true"
        >
          <g transform={`translate(${viewportRef.current.offsetX} ${viewportRef.current.offsetY}) scale(${meterScale})`}>
            {layout.growingSpaces.map((space) => {
              const selected = activeTarget.kind === 'growing-level' && activeTarget.growingSpaceId === space.id;
              const selectedLevel = selected ? space.levels.find((level) => level.id === activeTarget.levelId) : null;
              return (
                <g key={space.id}>
                  <rect
                    x={space.x}
                    y={space.y}
                    width={space.widthM}
                    height={space.depthM}
                    fill={selected ? '#8b5cf6' : '#64748b'}
                    fillOpacity={selected ? '.12' : '.05'}
                    stroke={selected ? '#7c3aed' : '#475569'}
                    strokeDasharray={selected ? '.08 .04' : '.04 .06'}
                    strokeWidth={plan.cellM * .08}
                  />
                  <text x={space.x + .05} y={space.y + .16} fill={selected ? '#6d28d9' : '#334155'} fontSize={plan.cellM * .42}>
                    {space.label}{selectedLevel ? ` · ${selectedLevel.label} (${selectedLevel.elevationM.toFixed(2)} m)` : ''}
                  </text>
                </g>
              );
            })}
            {(environment?.instances ?? [])
              .filter((instance) => instance.mount.kind === 'environment' ||
                (activeTarget.kind === 'floor' && instance.mount.kind === 'floor') ||
                (activeTarget.kind === 'growing-level' && instance.mount.kind === 'growing-level' &&
                  instance.mount.growingSpaceId === activeTarget.growingSpaceId && instance.mount.levelId === activeTarget.levelId))
              .map((instance) => {
                const asset = assetBySlug(instance.slug);
                if (!asset) return null;
                return (
                  <g key={instance.id}>
                    <rect
                      x={instance.x}
                      y={instance.y}
                      width={instance.widthM}
                      height={instance.depthM}
                      fill={asset.colorHex}
                      fillOpacity=".22"
                      stroke={asset.colorHex}
                      strokeWidth={plan.cellM * .08}
                    />
                    <text x={instance.x + .04} y={instance.y + Math.min(instance.depthM, .18)} fill="#0f172a" fontSize={plan.cellM * .38}>
                      {asset.emoji} {asset.label}
                    </text>
                  </g>
                );
              })}
            {layout.reservations.map((reservation) => (
              <g key={reservation.id}>
                <rect
                  x={reservation.x}
                  y={reservation.y}
                  width={reservation.widthM}
                  height={reservation.depthM}
                  fill="#f59e0b"
                  fillOpacity=".18"
                  stroke="#b45309"
                  strokeOpacity=".8"
                  strokeDasharray=".12 .08"
                  strokeWidth=".025"
                />
              </g>
            ))}
            {layout.access.map((access) => {
              const horizontal = access.edge === 'north' || access.edge === 'south';
              const x = horizontal ? access.offsetM : access.edge === 'east' ? environment!.widthM : 0;
              const y = horizontal ? access.edge === 'south' ? environment!.heightM : 0 : access.offsetM;
              return (
                <line
                  key={access.id}
                  x1={x}
                  y1={y}
                  x2={x + (horizontal ? access.widthM : 0)}
                  y2={y + (horizontal ? 0 : access.widthM)}
                  stroke="#dc2626"
                  strokeWidth={plan.cellM * .7}
                  strokeOpacity=".85"
                />
              );
            })}
          </g>
        </svg>
      )}

      {/* 2-point underlay scale calibration overlay */}
      {plan && calibratingUnderlay && (
        <>
          <svg
            key={`calib:${viewportVersion}`}
            viewBox={`0 0 ${viewportRef.current.viewW} ${viewportRef.current.viewH}`}
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          >
            <g transform={`translate(${viewportRef.current.offsetX} ${viewportRef.current.offsetY}) scale(${meterScale})`}>
              {calibratingUnderlay.p1 && calibratingUnderlay.p2 && (
                <line
                  x1={calibratingUnderlay.p1.xM}
                  y1={calibratingUnderlay.p1.yM}
                  x2={calibratingUnderlay.p2.xM}
                  y2={calibratingUnderlay.p2.yM}
                  stroke="#0ea5e9"
                  strokeWidth={Math.max(0.03, 2 / Math.max(meterScale, 1))}
                  strokeDasharray={`${Math.max(0.08, 6 / Math.max(meterScale, 1))} ${Math.max(0.06, 4 / Math.max(meterScale, 1))}`}
                />
              )}
              {[calibratingUnderlay.p1, calibratingUnderlay.p2].map((pt, index) => pt ? (
                <g key={index}>
                  <circle
                    cx={pt.xM}
                    cy={pt.yM}
                    r={Math.max(0.08, 6 / Math.max(meterScale, 1))}
                    fill="#0ea5e9"
                    stroke="#ffffff"
                    strokeWidth={Math.max(0.02, 2 / Math.max(meterScale, 1))}
                  />
                </g>
              ) : null)}
            </g>
          </svg>
          <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col items-center gap-1.5">
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-lg border border-sky-500/40 bg-background/95 px-3 py-2 text-xs shadow-lg backdrop-blur">
              <Ruler className="h-3.5 w-3.5 text-sky-500 shrink-0" />
              {!calibratingUnderlay.p1 ? (
                <span>Click point 1 of a known distance on the photo</span>
              ) : !calibratingUnderlay.p2 ? (
                <span>Click point 2 of that known distance</span>
              ) : (
                <>
                  <span className="text-muted-foreground">
                    Measured {calibUnit === 'ft'
                      ? `${metersToFeet(Math.hypot(calibratingUnderlay.p2.xM - calibratingUnderlay.p1.xM, calibratingUnderlay.p2.yM - calibratingUnderlay.p1.yM)).toFixed(1)} ft`
                      : `${Math.hypot(calibratingUnderlay.p2.xM - calibratingUnderlay.p1.xM, calibratingUnderlay.p2.yM - calibratingUnderlay.p1.yM).toFixed(2)} m`} → Real length:
                  </span>
                  <Input
                    type="number"
                    step="0.1"
                    min="0.1"
                    placeholder={calibUnit === 'ft' ? '12' : '4'}
                    value={calibDistance}
                    onChange={(e) => setCalibDistance(e.target.value)}
                    className="h-7 w-20 text-xs"
                    aria-label="Real distance between calibration points"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={() => setCalibUnit((u) => (u === 'ft' ? 'm' : 'ft'))}
                  >
                    {calibUnit}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      const parsed = Number.parseFloat(calibDistance);
                      if (!Number.isFinite(parsed) || parsed <= 0) return;
                      const meters = calibUnit === 'ft' ? feetToMeters(parsed) : parsed;
                      applyUnderlayCalibration(meters);
                      setCalibDistance('');
                    }}
                  >
                    Apply scale
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-xs"
                onClick={() => {
                  cancelUnderlayCalibration();
                  setCalibDistance('');
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Top-center status chips (rect-drag HUD + placement feedback) stacked cleanly */}
      {(rectHud || placementMessage) && !calibratingUnderlay && (
        <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex flex-col items-center gap-1.5">
          {rectHud && (
            <div className="rounded-md border border-border bg-background/90 px-2.5 py-1 text-xs font-medium tabular-nums text-foreground shadow-sm">
              {rectHud}
            </div>
          )}
          {placementMessage && (
            <div role="status" className="rounded-md border border-terracotta-border bg-card/95 px-3 py-1.5 text-xs font-medium text-terracotta-ink shadow-sm">
              {placementMessage}
            </div>
          )}
        </div>
      )}

      {/* Unified bottom overlay bar — never collides on narrow viewports */}
      <div className="pointer-events-none absolute inset-x-2 bottom-2 z-10 flex flex-wrap-reverse items-end justify-between gap-1.5 sm:inset-x-3 sm:bottom-3 sm:gap-2">
        <div
          data-testid="blueprint-status-pill"
          className="flex min-w-0 max-w-full items-center gap-1.5 truncate rounded-md border border-card-border/80 bg-card/95 px-2 py-1 text-[11px] text-muted-foreground shadow-xs backdrop-blur-sm sm:gap-2 sm:px-2.5 sm:py-1.5 sm:text-xs"
        >
          <span className="hidden items-center gap-1 2xl:flex"><Hand className="w-3 h-3" /> Space/middle drag pans</span>
          <span className="hidden 2xl:inline">Wheel zooms around cursor</span>
          <span className="truncate text-foreground">{hoverReadout ?? zoomLabel}</span>
          {hoverReadout && <span className="hidden shrink-0 sm:inline">{zoomLabel}</span>}
        </div>

        {/* P0-2 + P1-8: layer toggles & zoom cluster */}
        <div
          data-testid="blueprint-zoom-cluster"
          className="pointer-events-auto ml-auto flex shrink-0 items-center gap-0.5 rounded-md border border-card-border bg-card/95 p-0.5 shadow-xs backdrop-blur-sm sm:gap-1"
        >
        <Button
          variant={showPlants ? 'secondary' : 'ghost'}
          size="sm"
          className={cn('h-7 w-7 p-0', !showPlants && 'opacity-40')}
          aria-pressed={showPlants}
          title={showPlants ? 'Hide plants layer' : 'Show plants layer'}
          onClick={togglePlantsLayer}
        >
          <Sprout className="w-3.5 h-3.5" />
        </Button>
        <Button
          variant={showGround ? 'secondary' : 'ghost'}
          size="sm"
          className={cn('h-7 w-7 p-0', !showGround && 'opacity-40')}
          aria-pressed={showGround}
          title={showGround ? 'Hide ground layer' : 'Show ground layer'}
          onClick={toggleGroundLayer}
        >
          <Layers className="w-3.5 h-3.5" />
        </Button>
        <div className="mx-0.5 h-5 w-px bg-border" />
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-6 p-0 text-base leading-none sm:w-7"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={zoomOut}
        >
          −
        </Button>
        <button
          type="button"
          className="h-7 min-w-[2.5rem] rounded-sm px-1 text-[11px] font-medium tabular-nums text-muted-foreground hover:bg-accent hover:text-foreground sm:min-w-[3rem] sm:text-xs"
          title="Reset zoom to 100%"
          onClick={zoomReset}
        >
          {zoomPct}%
        </button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-1.5 text-[11px] sm:px-2 sm:text-xs"
          title="Fit to view"
          onClick={zoomFit}
        >
          Fit
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 w-6 p-0 text-base leading-none sm:w-7"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={zoomIn}
        >
          +
        </Button>
        </div>
      </div>
    </div>
  );
}
