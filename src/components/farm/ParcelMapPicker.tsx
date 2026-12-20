import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Loader2,
  Maximize2,
  Minus,
  Plus,
  Search,
  Sparkles,
} from 'lucide-react';
import { CLIMATE_PRESETS, matchClimatePrompt, type ClimatePreset } from '@/lib/geo/climatePresets';
import {
  esriImageryTileUrl,
  latLngToWorldPx,
  osmStreetTileUrl,
  worldPxToLatLng,
  zoomForExtentM,
} from '@/lib/geo/satelliteTiles';
import { searchPlaces, type GeocodeResult } from '@/lib/geocode';

export interface ParcelMapPickerProps {
  lat: number;
  lng: number;
  widthM: number;
  heightM: number;
  maxDimM: number;
  units: 'metric' | 'imperial';
  onChangeLocation: (next: { lat: number; lng: number; label?: string; elevationM?: number | null }) => void;
  onChangeDimensions: (widthM: number, heightM: number) => void;
  onSelectPreset?: (preset: ClimatePreset) => void;
}

type BasemapMode = 'satellite' | 'streets' | 'hybrid';
type HandleKind = 'pan' | 'e' | 's' | 'se';

const TILE_SIZE = 256;
const MIN_ZOOM = 4;
const MAX_ZOOM = 19;
const MIN_DIM_M = 4;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * 6378137;
const DEG_TO_RAD = Math.PI / 180;
const DRAG_THRESHOLD_PX = 5;

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function clampLat(lat: number): number {
  return clamp(lat, -85.05112878, 85.05112878);
}

function wrapLng(lng: number): number {
  return ((((lng + 180) % 360) + 360) % 360) - 180;
}

function pxPerMeterAt(lat: number, zoom: number): number {
  const cosLat = Math.max(0.05, Math.cos(clampLat(lat) * DEG_TO_RAD));
  return (TILE_SIZE * 2 ** zoom) / (EARTH_CIRCUMFERENCE_M * cosLat);
}

function formatParcelLabel(widthM: number, heightM: number, units: 'metric' | 'imperial'): string {
  const areaM2 = widthM * heightM;
  if (units === 'imperial') {
    const wFt = Math.round(widthM * 3.28084);
    const hFt = Math.round(heightM * 3.28084);
    const acres = areaM2 / 4046.8564224;
    return `${wFt} × ${hFt} ft · ${acres.toFixed(2)} ac`;
  }
  const ha = areaM2 / 10000;
  return `${Math.round(widthM)} × ${Math.round(heightM)} m · ${ha >= 0.1 ? ha.toFixed(2) : ha.toFixed(3)} ha`;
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
  onChangeLocation,
  onChangeDimensions,
  onSelectPreset,
}: ParcelMapPickerProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 640, h: 340 });
  const [basemap, setBasemap] = useState<BasemapMode>('satellite');
  const [viewCenter, setViewCenter] = useState({ lat, lng });
  const [zoom, setZoom] = useState(() => clamp(zoomForExtentM(lat, widthM, heightM, 420), MIN_ZOOM, MAX_ZOOM));
  const [failedTiles, setFailedTiles] = useState<ReadonlySet<string>>(() => new Set());

  // Search state (explicit submit only — avoids Nominatim spam)
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Climate sandbox strip
  const [sandboxOpen, setSandboxOpen] = useState(true);
  const [climatePrompt, setClimatePrompt] = useState('');

  const dragRef = useRef<{
    kind: HandleKind;
    pointerId: number;
    startX: number;
    startY: number;
    startCenterPx: { x: number; y: number };
    startWidthM: number;
    startHeightM: number;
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

  // Re-center viewport when external lat/lng changes meaningfully (e.g. GPS button)
  const lastExternalRef = useRef({ lat, lng });
  useEffect(() => {
    const prev = lastExternalRef.current;
    if (Math.abs(prev.lat - lat) > 0.0005 || Math.abs(prev.lng - lng) > 0.0005) {
      lastExternalRef.current = { lat, lng };
      setViewCenter({ lat, lng });
      setZoom(clamp(zoomForExtentM(lat, widthM, heightM, Math.min(viewportSize.w, viewportSize.h) * 0.72), MIN_ZOOM, MAX_ZOOM));
    }
  }, [lat, lng, widthM, heightM, viewportSize.w, viewportSize.h]);

  const fitParcel = useCallback(
    (targetLat = lat, targetLng = lng, targetW = widthM, targetH = heightM) => {
      setViewCenter({ lat: targetLat, lng: targetLng });
      const fitPx = Math.max(180, Math.min(viewportSize.w, viewportSize.h) * 0.72);
      setZoom(clamp(zoomForExtentM(targetLat, targetW, targetH, fitPx), MIN_ZOOM, MAX_ZOOM));
    },
    [lat, lng, widthM, heightM, viewportSize.w, viewportSize.h],
  );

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
    const boxW = Math.max(18, widthM * pxPerM);
    const boxH = Math.max(18, heightM * pxPerM);
    const screenX = parcelPx.x - centerPx.x + viewportSize.w * 0.5;
    const screenY = parcelPx.y - centerPx.y + viewportSize.h * 0.5;
    return { screenX, screenY, boxW, boxH, pxPerM };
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
    lastExternalRef.current = { lat: hit.latitude, lng: hit.longitude };
    onChangeLocation({ lat: hit.latitude, lng: hit.longitude, label, elevationM: hit.elevation });
    fitParcel(hit.latitude, hit.longitude, widthM, heightM);
    setResults([]);
    setSearchError(null);
  };

  const applyPreset = (preset: ClimatePreset) => {
    const nextW = clamp(preset.suggestedWidthM, MIN_DIM_M, maxDimM);
    const nextH = clamp(preset.suggestedHeightM, MIN_DIM_M, maxDimM);
    lastExternalRef.current = { lat: preset.lat, lng: preset.lng };
    onChangeLocation({ lat: preset.lat, lng: preset.lng, label: preset.region });
    onChangeDimensions(nextW, nextH);
    fitParcel(preset.lat, preset.lng, nextW, nextH);
    onSelectPreset?.(preset);
  };

  const startDrag = (kind: HandleKind, event: React.PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    dragRef.current = {
      kind,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startCenterPx: latLngToWorldPx(viewCenter.lat, viewCenter.lng, zoom),
      startWidthM: widthM,
      startHeightM: heightM,
      moved: false,
    };
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) drag.moved = true;

    if (drag.kind === 'pan') {
      if (!drag.moved) return;
      const next = worldPxToLatLng(drag.startCenterPx.x - dx, drag.startCenterPx.y - dy, zoom);
      setViewCenter({ lat: clampLat(next.lat), lng: wrapLng(next.lng) });
      return;
    }

    const pxPerM = Math.max(1e-4, pxPerMeterAt(lat, zoom));
    let nextW = drag.startWidthM;
    let nextH = drag.startHeightM;
    if (drag.kind === 'e' || drag.kind === 'se') {
      nextW = clamp(Math.round(drag.startWidthM + (dx * 2) / pxPerM), MIN_DIM_M, maxDimM);
    }
    if (drag.kind === 's' || drag.kind === 'se') {
      nextH = clamp(Math.round(drag.startHeightM + (dy * 2) / pxPerM), MIN_DIM_M, maxDimM);
    }
    if (nextW !== widthM || nextH !== heightM) {
      onChangeDimensions(nextW, nextH);
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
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
      const nextLat = clampLat(Number(next.lat.toFixed(6)));
      const nextLng = wrapLng(Number(next.lng.toFixed(6)));
      lastExternalRef.current = { lat: nextLat, lng: nextLng };
      onChangeLocation({ lat: nextLat, lng: nextLng });
    }
  };

  const onWheel = (event: React.WheelEvent) => {
    event.preventDefault();
    setZoom((z) => clamp(z + (event.deltaY < 0 ? 1 : -1), MIN_ZOOM, MAX_ZOOM));
  };

  return (
    <div className="space-y-2.5" data-testid="parcel-map-picker">
      {/* Integrated Search Bar */}
      <div className="relative">
        <div className="flex gap-1.5">
          <div className="relative flex-1">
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

      {/* Slippy Satellite / Street Map Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={(e) => startDrag('pan', e)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        role="application"
        aria-label="Interactive parcel map. Click to place parcel, drag to pan, drag corner handle to resize."
        className="relative h-[340px] w-full cursor-grab select-none overflow-hidden rounded-lg border border-border bg-slate-900 active:cursor-grabbing"
        style={{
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

        {/* Parcel Footprint Rectangle + Resize Handles */}
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 border-2 border-emerald-400 bg-emerald-500/15 shadow-[0_0_0_1px_rgba(0,0,0,0.6),0_0_18px_rgba(16,185,129,0.5)]"
          style={{
            left: parcelOverlay.screenX,
            top: parcelOverlay.screenY,
            width: parcelOverlay.boxW,
            height: parcelOverlay.boxH,
          }}
        >
          {/* Center crosshair */}
          <div className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white bg-emerald-400 shadow" />

          {/* Dimension Pill */}
          <div className="absolute -top-7 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-950/85 px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-emerald-300 shadow backdrop-blur-sm">
            {formatParcelLabel(widthM, heightM, units)}
          </div>

          {/* East Handle */}
          {parcelOverlay.boxW >= 44 && (
            <button
              type="button"
              aria-label="Resize parcel width"
              onPointerDown={(e) => startDrag('e', e)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="pointer-events-auto absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 cursor-ew-resize rounded-full border-2 border-white bg-emerald-500 shadow"
            />
          )}
          {/* South Handle */}
          {parcelOverlay.boxH >= 44 && parcelOverlay.boxW >= 44 && (
            <button
              type="button"
              aria-label="Resize parcel height"
              onPointerDown={(e) => startDrag('s', e)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              className="pointer-events-auto absolute -bottom-2 left-1/2 h-4 w-4 -translate-x-1/2 cursor-ns-resize rounded-full border-2 border-white bg-emerald-500 shadow"
            />
          )}
          {/* SE Corner Handle */}
          <button
            type="button"
            aria-label="Resize parcel width and height"
            onPointerDown={(e) => startDrag('se', e)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="pointer-events-auto absolute -bottom-2.5 -right-2.5 h-5 w-5 cursor-nwse-resize rounded-full border-2 border-white bg-emerald-400 shadow-md"
          />
        </div>

        {/* Basemap Toggle Pills (Top-Left) */}
        <div
          className="absolute left-2.5 top-2.5 flex items-center gap-0.5 rounded-lg border border-white/15 bg-slate-950/75 p-0.5 text-[11px] backdrop-blur-md"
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

        {/* Zoom & Fit Controls (Top-Right) */}
        <div
          className="absolute right-2.5 top-2.5 flex flex-col gap-1"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => clamp(z + 1, MIN_ZOOM, MAX_ZOOM))}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/75 text-white backdrop-blur-md hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => clamp(z - 1, MIN_ZOOM, MAX_ZOOM))}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/75 text-white backdrop-blur-md hover:bg-slate-800"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Fit parcel"
            title="Fit parcel"
            onClick={() => fitParcel()}
            className="flex h-7 w-7 items-center justify-center rounded-md border border-white/15 bg-slate-950/75 text-white backdrop-blur-md hover:bg-slate-800"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Interaction Hint (Bottom-Left) */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 rounded bg-slate-950/70 px-2 py-0.5 text-[10px] text-slate-200 backdrop-blur-sm">
          Click to move parcel · Drag to pan · Drag green handles to resize
        </div>

        {/* Attribution Footer (Bottom-Right) */}
        <div className="pointer-events-none absolute bottom-2 right-2.5 rounded bg-slate-950/70 px-2 py-0.5 text-[10px] text-slate-300 backdrop-blur-sm">
          Imagery © Esri · Map © OpenStreetMap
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
