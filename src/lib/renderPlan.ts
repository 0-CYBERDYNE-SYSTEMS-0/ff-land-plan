// Shared plan renderer: the interactive designer canvas and the PNG export
// both draw through here. Pure text/vector drawing only — never drawImage from
// a remote URL, or the export canvas taints and toBlob() throws.

import type { Crop, Environment, GrowingTargetRef, PlanState, PlanSurface } from '@/types';
import type { DecodedCropArtAtlas } from '@/lib/cropArt';
import { assetBySlug } from '@/data/assets';
import { cellKey, parseKey, planCols, planRows } from '@/lib/plan';

/** Plan-canvas floor colors per surface (2D blueprint + PNG export). Hoophouse
 * is a warm tan harmonized with tilled soil; warehouse a dark slate hall. */
export const SURFACE_BG: Record<PlanSurface, { dark: string; light: string }> = {
  outdoor: { dark: '#1a2419', light: '#efe9df' },
  greenhouse: { dark: '#20302a', light: '#e8eee4' },
  hoophouse: { dark: '#3a2f1e', light: '#8a6f4d' },
  tent: { dark: '#26232c', light: '#d4d0da' },
  indoor: { dark: '#282a2d', light: '#d8dadb' },
  warehouse: { dark: '#191b1f', light: '#2a2d33' },
};

export interface UnderlayRenderOptions {
  image: CanvasImageSource;
  opacity: number;
  widthM: number;
  heightM: number;
  offsetXM: number;
  offsetYM: number;
  rotationDeg?: number;
}

export interface RenderOptions {
  cellPx: number;
  offsetX: number;
  offsetY: number;
  cropById: Map<number, Crop>;
  conflictCells?: Set<string>;
  hoverKey?: string | null;
  rectPreview?: { x0: number; y0: number; x1: number; y1: number; color: string } | null;
  viewW: number;
  viewH: number;
  theme: 'light' | 'dark';
  /** Plan canvas surface — picks the floor color. Default 'outdoor'. */
  surface?: PlanSurface;
  /** Archetype-specific floor colors; takes precedence over the legacy alias. */
  background?: { dark: string; light: string };
  // --- Opt-in overlays (risk #1, shared-renderer leakage) ---------------------
  // Every field below defaults to OFF/undefined so drawPlan's pixels are
  // byte-identical for callers that don't pass it:
  //   • BlueprintCanvas (interactive, Lane E): may pass ALL of them —
  //     `ghost` hover/brush/asset footprint preview, `spacingViolations`
  //     spacing toggle, `companionHalos` companions toggle, `layers` visibility.
  //   • renderPlanToPng (PNG export, below): passes NONE — exports stay clean.
  //   • the 3D ground-tile path (src/three/ground.ts): passes NONE — do not add.
  /** Ghost footprint preview: per-cell 35% fill + solid 1px union outline. */
  ghost?: { cells: Array<[number, number]>; colorHex: string } | null;
  /** 'x,y' keys drawn as a ~28% red tint BEHIND plant emoji/icons. */
  spacingViolations?: Set<string> | null;
  /** Small corner triangles: good = green top-left, bad = red top-right. */
  companionHalos?: { good?: Set<string>; bad?: Set<string> } | null;
  /** false skips a layer entirely; undefined = visible (current behaviour). */
  layers?: { plants?: boolean; ground?: boolean };
  // --- Sim-run overlays (SPEC-GROWTH-VISUAL wave 5, opt-in, default OFF) ------
  // Fed by the same projection layer as the 3D world (src/lib/sim/view.ts);
  // only the interactive canvas passes them, only while a run is active.
  /** cellKey → moistureFrac 0..1: banded soil tint under the plant layer. */
  simMoisture?: Map<string, number> | null;
  /** cellKey → effective stress 0..1: severity tint under the plant layer. */
  simStress?: Map<string, number> | null;
  /** Harvest-ready cellKeys: amber corner triangle over the plant layer. */
  simReady?: Set<string> | null;
  /** Opt-in local photo/aerial sketch trace underlay (default OFF; never passed to PNG export or 3D ground tiles). */
  underlay?: UnderlayRenderOptions | null;
  /** Opt-in decoded crop illustration atlas for interactive view only (default OFF; never passed to thumbnails, PNG export, or 3D ground tiles). */
  cropArt?: DecodedCropArtAtlas | null;
}

/** 2D moisture band fills — mirror SimDrawer.MOISTURE_BANDS (keep in sync). */
const SIM_MOISTURE_BAND_HEX = ['#92400e', '#ca8a04', '#65a30d', '#2563eb'];

export interface SimOverlayChannels {
  moisture?: Map<string, number> | null;
  stress?: Map<string, number> | null;
  ready?: Set<string> | null;
}

export interface PlanExportContext {
  environment: Environment;
  target: GrowingTargetRef;
}

function drawEnvironmentOverlay(ctx: CanvasRenderingContext2D, plan: PlanState, context: PlanExportContext, offsetX: number, offsetY: number, cellPx: number): void {
  const { environment, target } = context;
  const meterPx = cellPx / plan.cellM;
  ctx.save();
  ctx.translate(offsetX, offsetY);
  ctx.scale(meterPx, meterPx);
  for (const space of environment.layout?.growingSpaces ?? []) {
    const selected = target.kind === 'growing-level' && target.growingSpaceId === space.id;
    ctx.fillStyle = selected ? 'rgba(139, 92, 246, 0.12)' : 'rgba(100, 116, 139, 0.05)';
    ctx.strokeStyle = selected ? '#7c3aed' : '#475569';
    ctx.lineWidth = Math.max(0.015, plan.cellM * 0.08);
    ctx.setLineDash(selected ? [0.08, 0.04] : [0.04, 0.06]);
    ctx.fillRect(space.x, space.y, space.widthM, space.depthM);
    ctx.strokeRect(space.x, space.y, space.widthM, space.depthM);
  }
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
  ctx.strokeStyle = 'rgba(180, 83, 9, 0.8)';
  ctx.lineWidth = 0.025;
  for (const area of environment.layout?.reservations ?? []) {
    ctx.fillRect(area.x, area.y, area.widthM, area.depthM);
    ctx.strokeRect(area.x, area.y, area.widthM, area.depthM);
  }
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = plan.cellM * 0.7;
  for (const access of environment.layout?.access ?? []) {
    const horizontal = access.edge === 'north' || access.edge === 'south';
    const x = horizontal ? access.offsetM : access.edge === 'east' ? environment.widthM : 0;
    const y = horizontal ? access.edge === 'south' ? environment.heightM : 0 : access.offsetM;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (horizontal ? access.widthM : 0), y + (horizontal ? 0 : access.widthM));
    ctx.stroke();
  }
  for (const instance of environment.instances ?? []) {
    const visible = instance.mount.kind === 'environment' ||
      (target.kind === 'floor' && instance.mount.kind === 'floor') ||
      (target.kind === 'growing-level' && instance.mount.kind === 'growing-level' &&
        instance.mount.growingSpaceId === target.growingSpaceId && instance.mount.levelId === target.levelId);
    if (!visible) continue;
    const asset = assetBySlug(instance.slug);
    if (!asset) continue;
    ctx.fillStyle = `${asset.colorHex}33`;
    ctx.strokeStyle = asset.colorHex;
    ctx.lineWidth = Math.max(0.015, plan.cellM * 0.08);
    ctx.fillRect(instance.x, instance.y, instance.widthM, instance.depthM);
    ctx.strokeRect(instance.x, instance.y, instance.widthM, instance.depthM);
  }
  ctx.restore();
}

const EMOJI_MIN_PX = 16;

/**
 * Draw the static base plan layers (background, ground, patterns, plants,
 * static overlays, grid, border). Separated from `drawPlanInteractive` so the
 * interactive Blueprint canvas can cache this bitmap offscreen and blit it in
 * <0.2ms on pointermove / ghost / rect-drag updates instead of re-rasterizing
 * thousands of cells 60 times a second.
 */
export function drawPlanStatic(ctx: CanvasRenderingContext2D, plan: PlanState, opts: RenderOptions): void {
  const { cellPx, offsetX, offsetY, cropById, conflictCells, viewW, viewH, theme } = opts;
  const surface = opts.surface ?? plan.surface ?? 'outdoor';
  const cols = planCols(plan);
  const rows = planRows(plan);
  const dark = theme === 'dark';

  ctx.clearRect(0, 0, viewW, viewH);

  // Plot background — the surface floor with subtle architectural frame shadow.
  const planW = cols * cellPx;
  const planH = rows * cellPx;
  const bg = opts.background ?? (Object.prototype.hasOwnProperty.call(SURFACE_BG, surface) ? SURFACE_BG[surface] : SURFACE_BG.outdoor);
  ctx.save();
  ctx.shadowColor = dark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.12)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = dark ? bg.dark : bg.light;
  ctx.fillRect(offsetX, offsetY, planW, planH);
  ctx.restore();

  // Layer visibility (opt-in `layers`): hiding the ground layer leaves a
  // neutral flat base so plants stay readable without bed/path colours.
  const showGround = opts.layers?.ground !== false;
  if (!showGround) {
    ctx.fillStyle = dark ? '#242e24' : '#e8e0d0';
    ctx.fillRect(offsetX, offsetY, planW, planH);
  }

  // Opt-in local trace underlay (photo / aerial sketch): drawn directly over
  // the plot background and strictly beneath beds, plants, and grid lines.
  const underlay = opts.underlay;
  if (underlay && underlay.opacity > 0 && underlay.widthM > 0 && underlay.heightM > 0) {
    const pxPerM = cellPx / (plan.cellM > 0 ? plan.cellM : 0.25);
    const drawW = underlay.widthM * pxPerM;
    const drawH = underlay.heightM * pxPerM;
    const drawX = offsetX + underlay.offsetXM * pxPerM;
    const drawY = offsetY + underlay.offsetYM * pxPerM;
    ctx.save();
    ctx.beginPath();
    ctx.rect(offsetX, offsetY, planW, planH);
    ctx.clip();
    ctx.globalAlpha = Math.min(1, Math.max(0, underlay.opacity));
    if (underlay.rotationDeg) {
      const cx = drawX + drawW / 2;
      const cy = drawY + drawH / 2;
      ctx.translate(cx, cy);
      ctx.rotate((underlay.rotationDeg * Math.PI) / 180);
      ctx.drawImage(underlay.image, -drawW / 2, -drawH / 2, drawW, drawH);
    } else {
      ctx.drawImage(underlay.image, drawX, drawY, drawW, drawH);
    }
    ctx.restore();
  }

  // Visible cell range only.
  const x0 = Math.max(0, Math.floor(-offsetX / cellPx));
  const y0 = Math.max(0, Math.floor(-offsetY / cellPx));
  const x1 = Math.min(cols - 1, Math.ceil((viewW - offsetX) / cellPx));
  const y1 = Math.min(rows - 1, Math.ceil((viewH - offsetY) / cellPx));

  // Ground layer — batched by fill color AND batched pattern paths (eliminates
  // thousands of redundant fillStyle switches and per-cell save/restore calls).
  if (showGround) {
    const drawPatterns = cellPx >= 10;
    const cellsByColor = new Map<string, number[]>();
    const stripesCoords: number[] = [];
    const dotsCoords: number[] = [];
    const crossCoords: number[] = [];

    for (const key in plan.ground) {
      const comma = key.indexOf(',');
      const x = Number(key.slice(0, comma));
      const y = Number(key.slice(comma + 1));
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const asset = assetBySlug(plan.ground[key]!);
      if (!asset) continue;
      const px = offsetX + x * cellPx;
      const py = offsetY + y * cellPx;
      let bucket = cellsByColor.get(asset.colorHex);
      if (!bucket) {
        bucket = [];
        cellsByColor.set(asset.colorHex, bucket);
      }
      bucket.push(px, py);
      if (drawPatterns) {
        if (asset.pattern === 'stripes') stripesCoords.push(px, py);
        else if (asset.pattern === 'dots') dotsCoords.push(px, py);
        else if (asset.pattern === 'cross') crossCoords.push(px, py);
      }
    }

    // One fillStyle set per unique asset color.
    for (const [colorHex, coords] of cellsByColor) {
      ctx.fillStyle = colorHex;
      for (let i = 0; i < coords.length; i += 2) {
        ctx.fillRect(coords[i]!, coords[i + 1]!, cellPx, cellPx);
      }
    }

    // Batched pattern passes — at most 3 draw calls total instead of 1 per cell!
    if (drawPatterns && (stripesCoords.length || dotsCoords.length || crossCoords.length)) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0,0,0,0.18)';
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.lineWidth = 1;
      if (stripesCoords.length > 0) {
        ctx.beginPath();
        for (let i = 0; i < stripesCoords.length; i += 2) {
          const px = stripesCoords[i]!;
          const py = stripesCoords[i + 1]!;
          ctx.moveTo(px, py + cellPx);
          ctx.lineTo(px + cellPx, py);
        }
        ctx.stroke();
      }
      if (crossCoords.length > 0) {
        const half = cellPx / 2;
        ctx.beginPath();
        for (let i = 0; i < crossCoords.length; i += 2) {
          const px = crossCoords[i]!;
          const py = crossCoords[i + 1]!;
          ctx.moveTo(px + half, py + 2);
          ctx.lineTo(px + half, py + cellPx - 2);
          ctx.moveTo(px + 2, py + half);
          ctx.lineTo(px + cellPx - 2, py + half);
        }
        ctx.stroke();
      }
      if (dotsCoords.length > 0) {
        const half = cellPx / 2;
        const r = Math.max(1, cellPx / 8);
        ctx.beginPath();
        for (let i = 0; i < dotsCoords.length; i += 2) {
          const cx = dotsCoords[i]! + half;
          const cy = dotsCoords[i + 1]! + half;
          ctx.moveTo(cx + r, cy);
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  // Spacing-violation tint (opt-in): translucent red UNDER the plant layer so
  // emoji/icons stay readable on top of it.
  if (opts.spacingViolations && opts.spacingViolations.size > 0) {
    ctx.save();
    ctx.fillStyle = 'rgba(220, 38, 38, 0.28)';
    for (const key of opts.spacingViolations) {
      const [x, y] = parseKey(key);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      ctx.fillRect(offsetX + x * cellPx, offsetY + y * cellPx, cellPx, cellPx);
    }
    ctx.restore();
  }

  // Sim-run overlays (SPEC-GROWTH-VISUAL wave 5) — UNDER the plant layer like
  // the spacing tint: moisture as banded soil color (same bands as the 3D
  // overlay legend), stress as a severity-weighted red wash on top of it.
  if (opts.simMoisture && opts.simMoisture.size > 0) {
    ctx.save();
    ctx.globalAlpha = 0.55;
    for (const [key, m] of opts.simMoisture) {
      const [x, y] = parseKey(key);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const band = m < 0.25 ? 0 : m < 0.5 ? 1 : m < 0.75 ? 2 : 3;
      ctx.fillStyle = SIM_MOISTURE_BAND_HEX[band]!;
      ctx.fillRect(offsetX + x * cellPx, offsetY + y * cellPx, cellPx, cellPx);
    }
    ctx.restore();
  }
  if (opts.simStress && opts.simStress.size > 0) {
    ctx.save();
    for (const [key, s] of opts.simStress) {
      if (s <= 0.15) continue; // floor: match the 3D tint gate
      const [x, y] = parseKey(key);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      ctx.fillStyle = `rgba(220, 38, 38, ${(0.10 + 0.38 * Math.min(1, s)).toFixed(3)})`;
      ctx.fillRect(offsetX + x * cellPx, offsetY + y * cellPx, cellPx, cellPx);
    }
    ctx.restore();
  }

  // Planting layer — batched by crop color to minimize state changes & path calls.
  if (opts.layers?.plants !== false) {
    const showIcons = cellPx >= EMOJI_MIN_PX;
    const cropArt = showIcons ? opts.cropArt ?? null : null;
    const inset = Math.max(0.5, cellPx * 0.06);
    const pillSize = cellPx - inset * 2;
    const r = Math.min(3, cellPx * 0.18);
    const useRounded = cellPx >= 8 && r >= 0.75;

    const plantsByCrop = new Map<Crop, number[]>();
    for (const key in plan.planting) {
      const comma = key.indexOf(',');
      const x = Number(key.slice(0, comma));
      const y = Number(key.slice(comma + 1));
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const crop = cropById.get(plan.planting[key]!);
      if (!crop) continue;
      let coords = plantsByCrop.get(crop);
      if (!coords) {
        coords = [];
        plantsByCrop.set(crop, coords);
      }
      coords.push(offsetX + x * cellPx, offsetY + y * cellPx);
    }

    if (showIcons) {
      ctx.font = `${Math.floor(cellPx * 0.62)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
    }
    const half = cellPx / 2;
    const emojiOffsetY = half + cellPx * 0.04;
    const artDrawSize = Math.round(cellPx * 0.78);
    const artOffset = (cellPx - artDrawSize) / 2;

    for (const [crop, coords] of plantsByCrop) {
      ctx.fillStyle = crop.colorHex;
      if (useRounded) {
        ctx.beginPath();
        for (let i = 0; i < coords.length; i += 2) {
          ctx.roundRect(coords[i]! + inset, coords[i + 1]! + inset, pillSize, pillSize, r);
        }
        ctx.fill();
      } else {
        for (let i = 0; i < coords.length; i += 2) {
          ctx.fillRect(coords[i]! + inset, coords[i + 1]! + inset, pillSize, pillSize);
        }
      }
      if (!showIcons) continue;
      const artCell = cropArt && !crop.isCustom && crop.id < 1000 && crop.slug &&
        Object.prototype.hasOwnProperty.call(cropArt.manifest.bySlug, crop.slug)
        ? cropArt.manifest.bySlug[crop.slug]
        : null;
      if (cropArt && artCell) {
        const { cellPx: srcCellPx, insetPx } = cropArt.manifest;
        const srcSize = srcCellPx - insetPx * 2;
        const sx = artCell.col * srcCellPx + insetPx;
        const sy = artCell.row * srcCellPx + insetPx;
        for (let i = 0; i < coords.length; i += 2) {
          ctx.drawImage(
            cropArt.image,
            sx,
            sy,
            srcSize,
            srcSize,
            coords[i]! + artOffset,
            coords[i + 1]! + artOffset,
            artDrawSize,
            artDrawSize,
          );
        }
      } else if (crop.emoji) {
        for (let i = 0; i < coords.length; i += 2) {
          ctx.fillText(crop.emoji, coords[i]! + half, coords[i + 1]! + emojiOffsetY);
        }
      }
    }
  }

  // Conflict highlights (amber outline).
  if (conflictCells && conflictCells.size > 0) {
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = Math.max(1.5, cellPx * 0.1);
    for (const key of conflictCells) {
      const [x, y] = parseKey(key);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      ctx.strokeRect(
        offsetX + x * cellPx + 1,
        offsetY + y * cellPx + 1,
        cellPx - 2,
        cellPx - 2,
      );
    }
    ctx.restore();
  }

  // Companion halos (opt-in): small filled corner triangles — green top-left
  // = helpful neighbour, red top-right = antagonistic neighbour.
  const halos = opts.companionHalos;
  if (halos && ((halos.good && halos.good.size > 0) || (halos.bad && halos.bad.size > 0))) {
    const t = Math.max(3, Math.round(cellPx * 0.3));
    const drawHalo = (set: Set<string>, color: string, topRight: boolean) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (const key of set) {
        const [x, y] = parseKey(key);
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const px = offsetX + x * cellPx;
        const py = offsetY + y * cellPx;
        if (topRight) {
          ctx.moveTo(px + cellPx - t, py);
          ctx.lineTo(px + cellPx, py);
          ctx.lineTo(px + cellPx, py + t);
        } else {
          ctx.moveTo(px, py);
          ctx.lineTo(px + t, py);
          ctx.lineTo(px, py + t);
        }
        ctx.closePath();
      }
      ctx.fill();
    };
    if (halos.good && halos.good.size > 0) drawHalo(halos.good, '#16a34a', false);
    if (halos.bad && halos.bad.size > 0) drawHalo(halos.bad, '#dc2626', true);
  }

  // Harvest-ready markers (opt-in, wave 5): amber BOTTOM-left corner triangle.
  if (opts.simReady && opts.simReady.size > 0) {
    const t = Math.max(3, Math.round(cellPx * 0.3));
    ctx.fillStyle = '#f59e0b';
    ctx.beginPath();
    for (const key of opts.simReady) {
      const [x, y] = parseKey(key);
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const px = offsetX + x * cellPx;
      const py = offsetY + y * cellPx;
      ctx.moveTo(px, py + cellPx);
      ctx.lineTo(px + t, py + cellPx);
      ctx.lineTo(px, py + cellPx - t);
      ctx.closePath();
    }
    ctx.fill();
  }

  // Grid: faint cell lines at high zoom, 1 m lines always (every 4 cells).
  ctx.save();
  if (cellPx >= 10) {
    ctx.strokeStyle = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = x0; x <= x1 + 1; x++) {
      ctx.moveTo(offsetX + x * cellPx, Math.max(offsetY, 0));
      ctx.lineTo(offsetX + x * cellPx, Math.min(offsetY + planH, viewH));
    }
    for (let y = y0; y <= y1 + 1; y++) {
      ctx.moveTo(Math.max(offsetX, 0), offsetY + y * cellPx);
      ctx.lineTo(Math.min(offsetX + planW, viewW), offsetY + y * cellPx);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = Math.ceil(x0 / 4) * 4; x <= x1 + 1; x += 4) {
    ctx.moveTo(offsetX + x * cellPx, Math.max(offsetY, 0));
    ctx.lineTo(offsetX + x * cellPx, Math.min(offsetY + planH, viewH));
  }
  for (let y = Math.ceil(y0 / 4) * 4; y <= y1 + 1; y += 4) {
    ctx.moveTo(Math.max(offsetX, 0), offsetY + y * cellPx);
    ctx.lineTo(Math.min(offsetX + planW, viewW), offsetY + y * cellPx);
  }
  ctx.stroke();
  ctx.restore();

  // Plot border + crisp architectural meter scale labels along the top/left rim.
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.32)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(offsetX, offsetY, planW, planH);

  const cellsPerMeter = Math.max(1, Math.round(1 / plan.cellM));
  const meterPx = cellsPerMeter * cellPx;
  if (meterPx >= 18 && offsetY >= 14 && offsetX >= 22) {
    const strideM = meterPx >= 44 ? 1 : meterPx >= 24 ? 2 : 5;
    ctx.save();
    ctx.font = '500 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = dark ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.45)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const maxM = Math.floor(plan.widthM);
    for (let m = 0; m <= maxM; m += strideM) {
      const lx = offsetX + m * meterPx;
      if (lx < 4 || lx > viewW - 4) continue;
      ctx.fillText(`${m}m`, lx, offsetY - 4);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const maxH = Math.floor(plan.heightM);
    for (let m = 0; m <= maxH; m += strideM) {
      const ly = offsetY + m * meterPx;
      if (ly < 4 || ly > viewH - 4) continue;
      ctx.fillText(`${m}m`, offsetX - 5, ly);
    }
    ctx.restore();
  }
}

/**
 * Draw ONLY transient cursor/interaction overlays (hover highlight, rect drag
 * preview, ghost footprint). Runs in <0.1ms on top of a cached static layer.
 */
export function drawPlanInteractive(ctx: CanvasRenderingContext2D, plan: PlanState, opts: RenderOptions): void {
  const { cellPx, offsetX, offsetY, viewW, viewH, theme } = opts;
  const cols = planCols(plan);
  const rows = planRows(plan);
  const dark = theme === 'dark';

  const x0 = Math.max(0, Math.floor(-offsetX / cellPx));
  const y0 = Math.max(0, Math.floor(-offsetY / cellPx));
  const x1 = Math.min(cols - 1, Math.ceil((viewW - offsetX) / cellPx));
  const y1 = Math.min(rows - 1, Math.ceil((viewH - offsetY) / cellPx));

  // Hover highlight.
  if (opts.hoverKey) {
    const [hx, hy] = parseKey(opts.hoverKey);
    if (hx >= 0 && hy >= 0 && hx < cols && hy < rows) {
      ctx.strokeStyle = dark ? '#86efac' : '#16a34a';
      ctx.lineWidth = 2;
      ctx.strokeRect(offsetX + hx * cellPx, offsetY + hy * cellPx, cellPx, cellPx);
    }
  }

  // Rectangle-tool preview.
  if (opts.rectPreview) {
    const { x0: rx0, y0: ry0, x1: rx1, y1: ry1, color } = opts.rectPreview;
    const px = offsetX + Math.min(rx0, rx1) * cellPx;
    const py = offsetY + Math.min(ry0, ry1) * cellPx;
    const pw = (Math.abs(rx1 - rx0) + 1) * cellPx;
    const ph = (Math.abs(ry1 - ry0) + 1) * cellPx;
    ctx.save();
    ctx.fillStyle = color + '55';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(px, py, pw, ph);
    ctx.restore();
  }

  // Ghost footprint (opt-in) — drawn AFTER everything so it always reads as a
  // placement preview.
  const ghost = opts.ghost;
  if (ghost && ghost.cells.length > 0) {
    const members = new Set<string>(ghost.cells.map(([gx, gy]) => cellKey(gx, gy)));
    const snap = (v: number) => Math.round(v) + 0.5;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = ghost.colorHex;
    for (const gk of members) {
      const [gx, gy] = parseKey(gk);
      if (gx < x0 - 1 || gx > x1 + 1 || gy < y0 - 1 || gy > y1 + 1) continue;
      ctx.fillRect(offsetX + gx * cellPx, offsetY + gy * cellPx, cellPx, cellPx);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ghost.colorHex;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const gk of members) {
      const [gx, gy] = parseKey(gk);
      if (gx < x0 - 1 || gx > x1 + 1 || gy < y0 - 1 || gy > y1 + 1) continue;
      const left = offsetX + gx * cellPx;
      const top = offsetY + gy * cellPx;
      const right = left + cellPx;
      const bottom = top + cellPx;
      if (!members.has(cellKey(gx, gy - 1))) {
        ctx.moveTo(snap(left), snap(top));
        ctx.lineTo(snap(right), snap(top));
      }
      if (!members.has(cellKey(gx, gy + 1))) {
        ctx.moveTo(snap(left), snap(bottom));
        ctx.lineTo(snap(right), snap(bottom));
      }
      if (!members.has(cellKey(gx - 1, gy))) {
        ctx.moveTo(snap(left), snap(top));
        ctx.lineTo(snap(left), snap(bottom));
      }
      if (!members.has(cellKey(gx + 1, gy))) {
        ctx.moveTo(snap(right), snap(top));
        ctx.lineTo(snap(right), snap(bottom));
      }
    }
    ctx.stroke();
    ctx.restore();
  }
}

export function drawPlan(ctx: CanvasRenderingContext2D, plan: PlanState, opts: RenderOptions): void {
  drawPlanStatic(ctx, plan, opts);
  drawPlanInteractive(ctx, plan, opts);
}

/**
 * Ultra-fast mini-blueprint thumbnail renderer for Dashboard farm cards.
 * Draws the scaled plot footprint, ground assets, and planted crops in <0.3ms.
 */
export function drawPlanThumbnail(
  ctx: CanvasRenderingContext2D,
  plan: PlanState,
  cropById: Map<number, Crop>,
  viewW: number,
  viewH: number,
  dark: boolean,
): void {
  const cols = Math.max(1, planCols(plan));
  const rows = Math.max(1, planRows(plan));
  const pad = 10;
  const cellPx = Math.min((viewW - pad * 2) / cols, (viewH - pad * 2) / rows);
  const planW = cols * cellPx;
  const planH = rows * cellPx;
  const offsetX = (viewW - planW) / 2;
  const offsetY = (viewH - planH) / 2;

  ctx.clearRect(0, 0, viewW, viewH);

  // Subtle architectural dot grid backdrop
  ctx.fillStyle = dark ? '#111715' : '#f4f6f3';
  ctx.fillRect(0, 0, viewW, viewH);

  const surface = plan.surface ?? 'outdoor';
  const bg = Object.prototype.hasOwnProperty.call(SURFACE_BG, surface) ? SURFACE_BG[surface] : SURFACE_BG.outdoor;
  ctx.save();
  ctx.shadowColor = dark ? 'rgba(0,0,0,0.4)' : 'rgba(15,23,42,0.10)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = dark ? bg.dark : bg.light;
  ctx.fillRect(offsetX, offsetY, planW, planH);
  ctx.restore();

  // Ground layer (batched by color)
  const groundByColor = new Map<string, number[]>();
  for (const key in plan.ground) {
    const comma = key.indexOf(',');
    const x = Number(key.slice(0, comma));
    const y = Number(key.slice(comma + 1));
    if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
    const asset = assetBySlug(plan.ground[key]!);
    if (!asset) continue;
    let bucket = groundByColor.get(asset.colorHex);
    if (!bucket) { bucket = []; groundByColor.set(asset.colorHex, bucket); }
    bucket.push(offsetX + x * cellPx, offsetY + y * cellPx);
  }
  const gw = Math.max(1, cellPx + 0.35);
  for (const [colorHex, coords] of groundByColor) {
    ctx.fillStyle = colorHex;
    for (let i = 0; i < coords.length; i += 2) {
      ctx.fillRect(coords[i]!, coords[i + 1]!, gw, gw);
    }
  }

  // Planting layer (batched by crop color)
  const plantsByColor = new Map<string, number[]>();
  for (const key in plan.planting) {
    const comma = key.indexOf(',');
    const x = Number(key.slice(0, comma));
    const y = Number(key.slice(comma + 1));
    if (x < 0 || x >= cols || y < 0 || y >= rows) continue;
    const crop = cropById.get(plan.planting[key]!);
    if (!crop) continue;
    let bucket = plantsByColor.get(crop.colorHex);
    if (!bucket) { bucket = []; plantsByColor.set(crop.colorHex, bucket); }
    bucket.push(offsetX + x * cellPx, offsetY + y * cellPx);
  }
  const pw = Math.max(1, cellPx * 0.9);
  const pOff = (cellPx - pw) / 2;
  for (const [colorHex, coords] of plantsByColor) {
    ctx.fillStyle = colorHex;
    for (let i = 0; i < coords.length; i += 2) {
      ctx.fillRect(coords[i]! + pOff, coords[i + 1]! + pOff, pw, pw);
    }
  }

  // Crisp border
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(offsetX, offsetY, planW, planH);
}

// --- PNG export ---------------------------------------------------------------

export function renderPlanToPng(
  plan: PlanState,
  crops: Crop[],
  title: string,
  background?: { dark: string; light: string },
  context?: PlanExportContext,
): Promise<Blob> {
  const cols = planCols(plan);
  const rows = planRows(plan);
  const cellPx = Math.max(8, Math.min(24, Math.floor(1600 / cols)));
  const margin = 40;
  const headerH = 64;

  const cropById = new Map(crops.map((c) => [c.id, c]));
  const usedCropIds = new Set(Object.values(plan.planting));
  const usedAssets = new Set(Object.values(plan.ground));
  const legendEntries = [
    ...[...usedCropIds].map((id) => cropById.get(id)).filter((c): c is Crop => !!c)
      .map((c) => ({ color: c.colorHex, label: `${c.emoji ?? ''} ${c.name}`.trim() })),
    ...[...usedAssets].map((slug) => assetBySlug(slug)).filter((a) => !!a)
      .map((a) => ({ color: a!.colorHex, label: `${a!.emoji} ${a!.label}` })),
  ];
  const legendRows = Math.ceil(legendEntries.length / 4);
  const legendH = legendEntries.length > 0 ? legendRows * 26 + 24 : 0;

  const planW = cols * cellPx;
  const planH = rows * cellPx;
  const W = planW + margin * 2;
  const H = headerH + planH + legendH + 48 + margin;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D unavailable'));

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, H);

  // Title + meta.
  ctx.fillStyle = '#1a2e1a';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(title, margin, 34);
  ctx.font = '13px sans-serif';
  ctx.fillStyle = '#5a6b5a';
  ctx.fillText(
    `${plan.widthM} m × ${plan.heightM} m · ${new Date().toLocaleDateString()} · FarmFriend`,
    margin,
    54,
  );

  // drawPlan clears its full viewport; clip it to the plot so the export
  // header and title above remain intact.
  ctx.save();
  ctx.beginPath();
  ctx.rect(margin, headerH, planW, planH + 2);
  ctx.clip();
  drawPlan(ctx, plan, {
    cellPx,
    offsetX: margin,
    offsetY: headerH,
    cropById,
    viewW: W,
    viewH: headerH + planH + 2,
    theme: 'light',
    surface: plan.surface ?? 'outdoor',
    background,
  });
  ctx.restore();
  if (context) drawEnvironmentOverlay(ctx, plan, context, margin, headerH, cellPx);

  // Scale bar: 1 m.
  const sbY = headerH + planH + 22;
  ctx.strokeStyle = '#1a2e1a';
  ctx.fillStyle = '#1a2e1a';
  ctx.lineWidth = 2;
  const oneMeter = cellPx * 4;
  ctx.beginPath();
  ctx.moveTo(margin, sbY);
  ctx.lineTo(margin + oneMeter, sbY);
  ctx.moveTo(margin, sbY - 4);
  ctx.lineTo(margin, sbY + 4);
  ctx.moveTo(margin + oneMeter, sbY - 4);
  ctx.lineTo(margin + oneMeter, sbY + 4);
  ctx.stroke();
  ctx.font = '12px sans-serif';
  ctx.fillText('1 m', margin + oneMeter + 8, sbY + 4);

  // Legend.
  legendEntries.forEach((entry, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const lx = margin + col * ((W - margin * 2) / 4);
    const ly = sbY + 24 + row * 26;
    ctx.fillStyle = entry.color;
    ctx.beginPath();
    ctx.roundRect(lx, ly, 16, 16, 3);
    ctx.fill();
    ctx.fillStyle = '#1a2e1a';
    ctx.font = '13px sans-serif';
    ctx.fillText(entry.label, lx + 22, ly + 13);
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
  });
}
