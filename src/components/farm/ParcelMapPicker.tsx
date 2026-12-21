import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  Maximize2,
  Minus,
  Move,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { usePaneLayout } from '@/hooks/usePaneLayout';
import { CLIMATE_PRESETS, matchClimatePrompt, type ClimatePreset } from '@/lib/geo/climatePresets';
import {
  esriImageryTileUrl,
  latLngToWorldPx,
  osmStreetTileUrl,
  worldPxToLatLng,
  zoomForExtentM,
} from '@/lib/geo/satelliteTiles';
import { searchPlaces, type GeocodeResult } from '@/lib/geocode';
import { PANE_SPECS } from '@/lib/paneLayout';
import {
  clamp,
  clampLat,
  computeCursorAnchoredZoom,
  computeDimensionPillPlacement,
  computeParcelMove,
  computeParcelResize,
  MAX_ZOOM,
  MIN_ZOOM,
  pxPerMeterAt,
  roundCoord,
  TILE_SIZE,
  wrapLng,
  type ParcelHandleKind,
  type ResizeHandleKind,
} from './parcelGeometry';

export interface ParcelMapPickerProps {
  lat: number;
  lng: number;
  widthM: number;
  heightM: number;
  maxDimM: number;
  units: 'metric' | 'imperial';
  /** Increment to force re-centering & fitting the parcel (e.g. after Use My GPS). */
  focusSignal?: number;
  onChangeLocation: (next: {
    lat: number;
    lng: number;
    label?: string;
    elevationM?: number | null;
    /** True during continuous pointer drags so callers can defer network lookups until release. */
    live?: boolean;
  }) => void;
  onChangeDimensions: (widthM: number, heightM: number) => void;
  onSelectPreset?: (preset: ClimatePreset) => void;
}

type BasemapMode = 'satellite' | 'streets' | 'hybrid';

const DEFAULT_MIN_DIM_M = 4;
const DRAG_THRESHOLD_PX = 4;

const RESIZE_HANDLES: ReadonlyArray<{
  kind: ResizeHandleKind;
  label: string;
  corner: boolean;
  positionClass: string;
  cursorClass: string;
}> = [
  { kind: 'nw', label: 'Resize parcel northwest corner', corner: true, positionClass: '-left-2 -top-2', cursorClass: 'cursor-nwse-resize' },
  { kind: 'n', label: 'Resize parcel north edge', corner: false, positionClass: 'left-1/2 -top-1.5 -translate-x-1/2', cursorClass: 'cursor-ns-resize' },
  { kind: 'ne', label: 'Resize parcel northeast corner', corner: true, positionClass: '-right-2 -top-2', cursorClass: 'cursor-nesw-resize' },
  { kind: 'e', label: 'Resize parcel east edge', corner: false, positionClass: '-right-1.5 top-1/2 -translate-y-1/2', cursorClass: 'cursor-ew-resize' },
  { kind: 'se', label: 'Resize parcel southeast corner', corner: true, positionClass: '-bottom-2 -right-2', cursorClass: 'cursor-nwse-resize' },
  { kind: 's', label: 'Resize parcel south edge', corner: false, positionClass: '-bottom-1.5 left-1/2 -translate-x-1/2', cursorClass: 'cursor-ns-resize' },
  { kind: 'sw', label: 'Resize parcel southwest corner', corner: true, positionClass: '-bottom-2 -left-2', cursorClass: 'cursor-nesw-resize' },
  { kind: 'w', label: 'Resize parcel west edge', corner: false, positionClass: '-left-1.5 top-1/2 -translate-y-1/2', cursorClass: 'cursor-ew-resize' },
];

function formatParcelLabel(widthM: number, heightM: number, units: 'metric' | 'imperial'): string {
  const areaM2 = widthM * heightM;
  if (units === 'imperial') {
    const wFt = Math.round(widthM * 3.28084);
    const hFt = Math.round(heightM * 3.28084);
    const acres = areaM2 / 4046.8564224;
    return `${wFt} × ${hFt} ft · ${acres.toFixed(2)} ac`;
  }
  const ha = areaM2 / 10000;
  const fmtSide = (m: number) => (m < 4 && !Number.isInteger(m) ? m.toFixed(2).replace(/0$/, '') : String(Math.round(m)));
  return `${fmtSide(widthM)} × ${fmtSide(heightM)} m · ${ha >= 0.1 ? ha.toFixed(2) : ha.toFixed(3)} ha`;
}

function formatPlaceSubtitle(hit: GeocodeResult): string {
  return [hit.admin1, hit.country].filter(Boolean).join(', ') || `${hit.latitude.toFixed(4)}, ${hit.longitude.toFixed(4)}`;
}

export function ParcelMapPicker({
  lat,
  lng,
  widthM,
  heightM,
  maxDimM,
  units,
  focusSignal = 0,
  onChangeLocation,
  onChangeDimensions,
  onSelectPreset,
}: ParcelMapPickerProps) {
  const { layout, setPaneSize, resetPaneSize } = usePaneLayout();
  const mapHeightPx = layout.parcelMapHeightPx;

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 640, h: mapHeightPx });
  const [basemap, setBasemap] = useState<BasemapMode>('satellite');
  const [viewCenter, setViewCenter] = useState({ lat, lng });
  const [zoom, setZoom] = useState(() => clamp(zoomForExtentM(lat, widthM, heightM, 260), MIN_ZOOM, MAX_ZOOM));
  const [failedTiles, setFailedTiles] = useState<ReadonlySet<string>>(() => new Set());
  const [activeInteraction, setActiveInteraction] = useState<ParcelHandleKind | null>(null);

  // Search state (explicit submit only — avoids Nominatim spam)
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Climate sandbox strip
  const [sandboxOpen, setSandboxOpen] = useState(true);
  const [climatePrompt, setClimatePrompt] = useState('');

  const viewStateRef = useRef({ viewCenter, zoom, viewportSize });
  viewStateRef.current = { viewCenter, zoom, viewportSize };

  const dragRef = useRef<{
    kind: ParcelHandleKind;
    pointerId: number;
    startX: number;
    startY: number;
    startCenterPx: { x: number; y: number };
    startLat: number;
    startLng: number;
    startWidthM: number;
    startHeightM: number;
    startZoom: number;
    minDimM: number;
    lastLat: number;
    lastLng: number;
    lastWidthM: number;
    lastHeightM: number;
    moved: boolean;
  } | null>(null);

  // Measure viewport cleanly with ResizeObserver (safe in environments without it)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setViewportSize({ w: Math.round(rect.width), h: Math.round(rect.height) });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitParcel = useCallback(
    (targetLat = lat, targetLng = lng, targetW = widthM, targetH = heightM) => {
      const { w, h } = viewStateRef.current.viewportSize;
      setViewCenter({ lat: targetLat, lng: targetLng });
      // Target ~54% of the smaller viewport dimension so all 8 handles & dimension pill stay clear of controls.
      const fitPx = Math.max(120, Math.min(w * 0.56, h * 0.52));
      setZoom(clamp(zoomForExtentM(targetLat, targetW, targetH, fitPx), MIN_ZOOM, MAX_ZOOM));
    },
    [lat, lng, widthM, heightM],
  );

  // Re-center viewport when external lat/lng changes meaningfully (e.g. GPS button, manual input)
  // without fighting internal drag/resize updates.
  const lastKnownLocationRef = useRef({ lat, lng });
  const lastFocusSignalRef = useRef(focusSignal);
  useEffect(() => {
    const prev = lastKnownLocationRef.current;
    const forcedFocus = focusSignal !== lastFocusSignalRef.current;
    if (forcedFocus) lastFocusSignalRef.current = focusSignal;
    if (forcedFocus || Math.abs(prev.lat - lat) > 0.0001 || Math.abs(prev.lng - lng) > 0.0001) {
      lastKnownLocationRef.current = { lat, lng };
      fitParcel(lat, lng, widthM, heightM);
    }
  }, [lat, lng, widthM, heightM, focusSignal, fitParcel]);

  // Cursor-anchored wheel zoom using a non-passive listener so scrolling over the map never scrolls the page.
  const wheelAccumRef = useRef(0);
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { viewCenter: curCenter, zoom: curZoom, viewportSize: curSize } = viewStateRef.current;
      let step = 0;
      if (Math.abs(event.deltaY) >= 40) {
        wheelAccumRef.current = 0;
        step = event.deltaY < 0 ? 1 : -1;
      } else {
        wheelAccumRef.current += event.deltaY;
        if (Math.abs(wheelAccumRef.current) >= 32) {
          step = wheelAccumRef.current < 0 ? 1 : -1;
          wheelAccumRef.current = 0;
        }
      }
      if (step === 0) return;
      const rect = el.getBoundingClientRect();
      const cursorX = clamp(event.clientX - rect.left, 0, curSize.w);
      const cursorY = clamp(event.clientY - rect.top, 0, curSize.h);
      const next = computeCursorAnchoredZoom({
        viewCenter: curCenter,
        zoom: curZoom,
        nextZoom: curZoom + step,
        cursorX,
        cursorY,
        viewportW: curSize.w,
        viewportH: curSize.h,
      });
      setZoom(next.zoom);
      setViewCenter(next.viewCenter);
    };
    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleWheel);
  }, []);

  const visibleTiles = useMemo(() => {
    const centerPx = latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom);
    const halfW = viewportSize.w * 0.5;
    const halfH = viewportSize.h * 0.5;
    const left = centerPx.x - halfW;
    const top = centerPx.y - halfH;
    const right = centerPx.x + halfW;
    const bottom = centerPx.y + halfH;
    const maxTileIdx = 2 ** zoom;

    const minTx = Math.floor(left / TILE_SIZE);
    const maxTx = Math.floor(right / TILE_SIZE);
    const minTy = Math.max(0, Math.floor(top / TILE_SIZE));
    const maxTy = Math.min(maxTileIdx - 1, Math.floor(bottom / TILE_SIZE));

    const tiles: Array<{ key: string; x: number; y: number; screenX: number; screenY: number; satUrl: string; osmUrl: string }> = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        tiles.push({
          key: `${zoom}:${tx}:${ty}`,
          x: tx,
          y: ty,
          screenX: Math.round(tx * TILE_SIZE - left),
          screenY: Math.round(ty * TILE_SIZE - top),
          satUrl: esriImageryTileUrl(zoom, tx, ty),
          osmUrl: osmStreetTileUrl(zoom, tx, ty),
        });
      }
    }
    return tiles;
  }, [viewCenter.lat, viewCenter.lng, zoom, viewportSize.w, viewportSize.h]);

  const markTileFailed = useCallback((url: string) => {
    setFailedTiles((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const parcelOverlay = useMemo(() => {
    const centerPx = latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom);
    const parcelPx = latLngToWorldPx(lat, lng, zoom);
    const pxPerM = pxPerMeterAt(lat, zoom);
    // Keep true projected geographic dimensions (2 px visibility floor only) so
    // opposite-edge-anchored resizing never visually shifts both edges when zoomed out.
    const boxW = Math.max(2, widthM * pxPerM);
    const boxH = Math.max(2, heightM * pxPerM);
    const screenX = parcelPx.x - centerPx.x + viewportSize.w * 0.5;
    const screenY = parcelPx.y - centerPx.y + viewportSize.h * 0.5;
    const pillPlacement = computeDimensionPillPlacement({
      screenX,
      screenY,
      boxW,
      boxH,
      viewportW: viewportSize.w,
      viewportH: viewportSize.h,
    });
    return { screenX, screenY, boxW, boxH, pxPerM, pillPlacement };
  }, [viewCenter.lat, viewCenter.lng, zoom, lat, lng, widthM, heightM, viewportSize.w, viewportSize.h]);

  const filteredPresets = useMemo(() => {
    if (!climatePrompt.trim()) return CLIMATE_PRESETS;
    const hits = matchClimatePrompt(climatePrompt);
    return hits.length > 0 ? hits : CLIMATE_PRESETS;
  }, [climatePrompt]);

  const runSearch = async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const hits = await searchPlaces(trimmed);
      setResults(hits);
      if (hits.length === 0) setSearchError('No matching place found. Try a city, address, or "lat, lng".');
    } catch {
      setResults([]);
      setSearchError('Search unavailable offline — paste coordinates directly as "lat, lng".');
    } finally {
      setSearching(false);
    }
  };

  const applySearchHit = (hit: GeocodeResult) => {
    const label = [hit.name, hit.admin1, hit.country].filter(Boolean).slice(0, 2).join(', ');
    lastKnownLocationRef.current = { lat: hit.latitude, lng: hit.longitude };
    onChangeLocation({ lat: hit.latitude, lng: hit.longitude, label, elevationM: hit.elevation });
    fitParcel(hit.latitude, hit.longitude, widthM, heightM);
    setResults([]);
    setSearchError(null);
  };

  const applyPreset = (preset: ClimatePreset) => {
    const nextW = clamp(preset.suggestedWidthM, DEFAULT_MIN_DIM_M, maxDimM);
    const nextH = clamp(preset.suggestedHeightM, DEFAULT_MIN_DIM_M, maxDimM);
    lastKnownLocationRef.current = { lat: preset.lat, lng: preset.lng };
    onChangeLocation({ lat: preset.lat, lng: preset.lng, label: preset.region });
    onChangeDimensions(nextW, nextH);
    fitParcel(preset.lat, preset.lng, nextW, nextH);
    onSelectPreset?.(preset);
  };

  const startDrag = (kind: ParcelHandleKind, event: React.PointerEvent) => {
    if (dragRef.current || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const captureTarget = viewportRef.current ?? (event.currentTarget as HTMLElement);
    try {
      captureTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointer events in tests may not support capture.
    }
    const minDimM = Math.max(0.5, Math.min(DEFAULT_MIN_DIM_M, widthM, heightM));
    dragRef.current = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startCenterPx: latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom),
      startLat: lat,
      startLng: lng,
      startWidthM: widthM,
      startHeightM: heightM,
      startZoom: zoom,
      minDimM,
      lastLat: lat,
      lastLng: lng,
      lastWidthM: widthM,
      lastHeightM: heightM,
      moved: false,
    };
    setActiveInteraction(kind);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) drag.moved = true;
    if (!drag.moved) return;

    if (drag.kind === 'pan') {
      const next = worldPxToLatLng(drag.startCenterPx.x - dx, drag.startCenterPx.y - dy, drag.startZoom);
      setViewCenter({ lat: clampLat(next.lat), lng: wrapLng(next.lng) });
      return;
    }

    if (drag.kind === 'move') {
      const next = computeParcelMove({
        startLat: drag.startLat,
        startLng: drag.startLng,
        zoom: drag.startZoom,
        dxPx: dx,
        dyPx: dy,
      });
      if (next.lat !== drag.lastLat || next.lng !== drag.lastLng) {
        drag.lastLat = next.lat;
        drag.lastLng = next.lng;
        lastKnownLocationRef.current = next;
        onChangeLocation({ lat: next.lat, lng: next.lng, live: true });
      }
      return;
    }

    const next = computeParcelResize({
      kind: drag.kind,
      startLat: drag.startLat,
      startLng: drag.startLng,
      startWidthM: drag.startWidthM,
      startHeightM: drag.startHeightM,
      zoom: drag.startZoom,
      dxPx: dx,
      dyPx: dy,
      minDimM: drag.minDimM,
      maxDimM,
    });
    if (next.widthM !== drag.lastWidthM || next.heightM !== drag.lastHeightM) {
      drag.lastWidthM = next.widthM;
      drag.lastHeightM = next.heightM;
      onChangeDimensions(next.widthM, next.heightM);
    }
    if (next.lat !== drag.lastLat || next.lng !== drag.lastLng) {
      drag.lastLat = next.lat;
      drag.lastLng = next.lng;
      lastKnownLocationRef.current = { lat: next.lat, lng: next.lng };
      onChangeLocation({ lat: next.lat, lng: next.lng, live: true });
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.stopPropagation();
    dragRef.current = null;
    setActiveInteraction(null);

    if (drag.kind === 'pan' && !drag.moved && viewportRef.current) {
      const rect = viewportRef.current.getBoundingClientRect();
      const clickX = event.clientX - rect.left;
      const clickY = event.clientY - rect.top;
      const centerPx = latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom);
      const next = worldPxToLatLng(
        centerPx.x + (clickX - viewportSize.w * 0.5),
        centerPx.y + (clickY - viewportSize.h * 0.5),
        zoom,
      );
      const nextLat = roundCoord(clampLat(next.lat));
      const nextLng = roundCoord(wrapLng(next.lng));
      lastKnownLocationRef.current = { lat: nextLat, lng: nextLng };
      onChangeLocation({ lat: nextLat, lng: nextLng });
      return;
    }

    if (drag.kind !== 'pan' && drag.moved && (drag.lastLat !== drag.startLat || drag.lastLng !== drag.startLng)) {
      lastKnownLocationRef.current = { lat: drag.lastLat, lng: drag.lastLng };
      onChangeLocation({ lat: drag.lastLat, lng: drag.lastLng, live: false });
    }
  };

  const dimensionPillClass =
    parcelOverlay.pillPlacement === 'above'
      ? '-top-7'
      : parcelOverlay.pillPlacement === 'below'
        ? '-bottom-7'
        : 'top-2';

  const compactEdgeHandles = parcelOverlay.boxW < 52 || parcelOverlay.boxH < 52;
  const tinyProjectedBox = parcelOverlay.boxW < 24 || parcelOverlay.boxH < 24;
  const isResizing = activeInteraction !== null && activeInteraction !== 'pan' && activeInteraction !== 'move';

  return (
    <div className="space-y-2.5" data-testid="parcel-map-picker">
      {/* Integrated Search Bar */}
      <div className="relative">
        <div className="flex gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runSearch();
                }
              }}
              aria-label="Search address, city, ZIP, or coordinates"
              placeholder='Search address, city, ZIP, or paste "45.25, -122.94"'
              className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-3 text-xs outline-none focus:border-primary"
            />
          </div>
          <button
            type="button"
            disabled={searching || query.trim().length < 2}
            onClick={() => void runSearch()}
            className="flex shrink-0 items-center gap-1 rounded-md border border-border bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-secondary/80 disabled:opacity-50"
          >
            {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
            <span>Find</span>
          </button>
        </div>

        {searchError && (
          <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">{searchError}</p>
        )}

        {results.length > 0 && (
          <ul
            role="listbox"
            className="absolute left-0 right-0 top-full z-30 mt-1 max-h-52 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg"
          >
            {results.map((hit) => (
              <li key={`${hit.id}-${hit.latitude}-${hit.longitude}`}>
                <button
                  type="button"
                  onClick={() => applySearchHit(hit)}
                  className="w-full rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                >
                  <div className="truncate text-xs font-medium text-foreground">{hit.name}</div>
                  <div className="truncate text-[10.5px] text-muted-foreground">{formatPlaceSubtitle(hit)}</div>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Resizable Slippy Satellite / Street Map Frame */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        <div
          ref={viewportRef}
          data-testid="parcel-map-viewport"
          data-zoom={zoom}
          onPointerDown={(e) => startDrag('pan', e)}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="application"
          aria-label="Interactive parcel map. Drag the green parcel to move it, drag any of the 8 edge or corner handles to resize, drag map to pan, scroll to zoom at cursor."
          className="relative w-full cursor-grab select-none overflow-hidden bg-slate-900 active:cursor-grabbing"
          style={{
            height: `${mapHeightPx}px`,
            touchAction: 'none',
            backgroundImage:
              'linear-gradient(to right, rgba(148,163,184,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.14) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        >
          {/* Tile Layers */}
          {visibleTiles.map((tile) => {
            const showSat = (basemap === 'satellite' || basemap === 'hybrid') && !failedTiles.has(tile.satUrl);
            const showOsm = (basemap === 'streets' || basemap === 'hybrid') && !failedTiles.has(tile.osmUrl);
            return (
              <div
                key={tile.key}
                className="pointer-events-none absolute"
                style={{ left: tile.screenX, top: tile.screenY, width: TILE_SIZE, height: TILE_SIZE }}
              >
                {showSat && (
                  <img
                    src={tile.satUrl}
                    alt=""
                    draggable={false}
                    crossOrigin="anonymous"
                    onError={() => markTileFailed(tile.satUrl)}
                    className="absolute inset-0 h-full w-full object-cover"
                  />
                )}
                {showOsm && (
                  <img
                    src={tile.osmUrl}
                    alt=""
                    draggable={false}
                    crossOrigin="anonymous"
                    onError={() => markTileFailed(tile.osmUrl)}
                    className={`absolute inset-0 h-full w-full object-cover ${basemap === 'hybrid' ? 'opacity-45 mix-blend-screen' : ''}`}
                  />
                )}
              </div>
            );
          })}

          {/* Directly Draggable Parcel Footprint Rectangle + 8 Opposite-Edge-Anchored Resize Handles */}
          <div
            data-testid="parcel-box"
            role="group"
            aria-label="Selected parcel boundary — drag to move"
            onPointerDown={(e) => startDrag('move', e)}
            className={`pointer-events-auto absolute z-10 -translate-x-1/2 -translate-y-1/2 border-2 border-emerald-400 bg-emerald-500/18 shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_0_18px_rgba(16,185,129,0.45)] transition-colors ${
              activeInteraction === 'move' ? 'cursor-grabbing bg-emerald-500/28' : 'cursor-move hover:bg-emerald-500/24'
            }`}
            style={{
              left: parcelOverlay.screenX,
              top: parcelOverlay.screenY,
              width: parcelOverlay.boxW,
              height: parcelOverlay.boxH,
            }}
          >
            {/* Expanded invisible drag target when zoomed far out so small footprints remain easy to move */}
            {tinyProjectedBox && (
              <div aria-hidden className="pointer-events-auto absolute -inset-2.5" />
            )}

            {/* Center drag indicator */}
            {parcelOverlay.boxW >= 28 && parcelOverlay.boxH >= 28 && (
              <div className="pointer-events-none absolute left-1/2 top-1/2 flex h-5 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/90 bg-emerald-500/90 text-slate-950 shadow">
                <Move className="h-2.5 w-2.5" />
              </div>
            )}

            {/* Dimension Pill — automatically flips inside/below when near top controls */}
            <div
              data-testid="parcel-dimension-pill"
              className={`pointer-events-none absolute left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-950/85 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-emerald-300 shadow backdrop-blur-sm ${dimensionPillClass}`}
            >
              {formatParcelLabel(widthM, heightM, units)}
            </div>

            {/* 8 Opposite-Edge-Anchored Resize Handles (when zoomed far out, keep only an offset SE handle outside the move center) */}
            {RESIZE_HANDLES.map((handle) => {
              if (tinyProjectedBox && !isResizing && handle.kind !== 'se') return null;
              const offsetTinySe = tinyProjectedBox && !isResizing && handle.kind === 'se';
              const sizeClass = handle.corner
                ? offsetTinySe
                  ? 'h-3.5 w-3.5 rounded-full'
                  : compactEdgeHandles
                    ? 'h-3 w-3 rounded-full'
                    : 'h-4 w-4 rounded-full'
                : compactEdgeHandles
                  ? 'h-2.5 w-2.5 rounded-full'
                  : handle.kind === 'n' || handle.kind === 's'
                    ? 'h-3 w-5 rounded-full'
                    : 'h-5 w-3 rounded-full';
              const posClass = offsetTinySe ? '-bottom-3.5 -right-3.5' : handle.positionClass;
              return (
                <button
                  key={handle.kind}
                  type="button"
                  data-parcel-handle={handle.kind}
                  data-testid={`parcel-handle-${handle.kind}`}
                  aria-label={handle.label}
                  onPointerDown={(e) => startDrag(handle.kind, e)}
                  onClick={(e) => e.stopPropagation()}
                  className={`pointer-events-auto absolute z-10 border-2 border-white shadow-md transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                    handle.corner ? 'bg-emerald-400' : 'bg-emerald-500'
                  } ${sizeClass} ${posClass} ${handle.cursorClass}`}
                />
              );
            })}
          </div>

          {/* Unified Top Map Controls Row (Basemap Pills + Zoom/Fit) — never collide on narrow viewports */}
          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex items-start justify-between gap-2">
            <div
              data-testid="parcel-basemap-toggle"
              className="pointer-events-auto flex items-center gap-0.5 rounded-lg border border-white/15 bg-slate-950/80 p-0.5 text-[11px] backdrop-blur-md"
              onPointerDown={(e) => e.stopPropagation()}
            >
              {([
                ['satellite', 'Satellite'],
                ['streets', 'Streets'],
                ['hybrid', 'Hybrid'],
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={basemap === id}
                  onClick={() => setBasemap(id)}
                  className={`rounded-md px-2 py-1 font-medium transition-colors ${
                    basemap === id ? 'bg-emerald-500 text-slate-950' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div
              data-testid="parcel-zoom-controls"
              className="pointer-events-auto flex flex-col gap-1"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="Zoom in"
                onClick={() => setZoom((z) => clamp(z + 1, MIN_ZOOM, MAX_ZOOM))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/80 text-white backdrop-blur-md hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Zoom out"
                onClick={() => setZoom((z) => clamp(z - 1, MIN_ZOOM, MAX_ZOOM))}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/80 text-white backdrop-blur-md hover:bg-slate-800"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Fit parcel"
                title="Fit parcel"
                onClick={() => fitParcel()}
                className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/80 text-white backdrop-blur-md hover:bg-slate-800"
              >
                <Maximize2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Compact Attribution Footer (Bottom-Right) — clear of interaction hint below the map */}
          <div
            data-testid="parcel-map-attribution"
            className="pointer-events-none absolute bottom-2 right-2 z-20 rounded bg-slate-950/75 px-2 py-0.5 text-[10px] text-slate-300 backdrop-blur-sm"
          >
            <span className="hidden sm:inline">Imagery © Esri · Map © OpenStreetMap</span>
            <span className="sm:hidden">© Esri · © OSM</span>
          </div>
        </div>

        {/* Outside-the-map Hint Bar + Bottom Vertical Resize Handle (never collides with attribution) */}
        <div className="border-t border-border bg-muted/35 px-2.5 pt-1.5 pb-0.5">
          <div
            data-testid="parcel-map-hint"
            className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-muted-foreground"
          >
            <span>Drag green parcel to move · 8 handles resize opposite edge · Drag map to pan · Scroll zooms at cursor</span>
            <span className="shrink-0 tabular-nums text-[10px] opacity-80">{mapHeightPx} px</span>
          </div>
          <ResizeHandle
            orientation="horizontal"
            value={mapHeightPx}
            min={PANE_SPECS.parcelMapHeightPx.min}
            max={PANE_SPECS.parcelMapHeightPx.max}
            defaultValue={PANE_SPECS.parcelMapHeightPx.default}
            label="Resize parcel map height"
            testId="parcel-map-resize-handle"
            className="w-full"
            onChange={(next) => setPaneSize('parcelMapHeightPx', next)}
            onReset={() => resetPaneSize('parcelMapHeightPx')}
          />
        </div>
      </div>

      {/* Climate Sandbox Preset Strip */}
      <div className="rounded-lg border border-border/80 bg-muted/25">
        <button
          type="button"
          onClick={() => setSandboxOpen((open) => !open)}
          className="flex w-full items-center justify-between px-3 py-2 text-xs font-medium text-foreground"
        >
          <span className="flex items-center gap-1.5">
            <Compass className="h-3.5 w-3.5 text-primary" />
            Climate Sandbox Presets ({CLIMATE_PRESETS.length})
          </span>
          {sandboxOpen ? <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />}
        </button>

        {sandboxOpen && (
          <div className="space-y-2 border-t border-border/60 p-2.5">
            <div className="relative">
              <Sparkles className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={climatePrompt}
                onChange={(e) => setClimatePrompt(e.target.value)}
                aria-label="Describe a climate or terrain to match presets"
                placeholder='Describe land: e.g. "snowy mountain slope" or "mild wet valley"'
                className="w-full rounded-md border border-input bg-background py-1.5 pl-8 pr-2.5 text-[11px] outline-none focus:border-primary"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {filteredPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  title={`${preset.region} — ${preset.summary}`}
                  className="rounded-full border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:border-primary/60 hover:bg-primary/10"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
