import { describe, expect, it } from 'vitest';
import { latLngToWorldPx } from '@/lib/geo/satelliteTiles';
import {
  computeCursorAnchoredZoom,
  computeDimensionPillPlacement,
  computeParcelMove,
  computeParcelResize,
  pxPerMeterAt,
  type ResizeHandleKind,
} from './parcelGeometry';

function parcelEdgesPx(lat: number, lng: number, widthM: number, heightM: number, zoom: number) {
  const center = latLngToWorldPx(lat, lng, zoom);
  const pxPerM = pxPerMeterAt(lat, zoom);
  const halfW = (widthM * pxPerM) / 2;
  const halfH = (heightM * pxPerM) / 2;
  return {
    left: center.x - halfW,
    right: center.x + halfW,
    top: center.y - halfH,
    bottom: center.y + halfH,
    cx: center.x,
    cy: center.y,
  };
}

describe('parcelGeometry', () => {
  const startLat = 45.368;
  const startLng = -122.792;
  const startWidthM = 40;
  const startHeightM = 30;
  const zoom = 18;

  it('moves the parcel lat/lng by the exact pixel drag delta', () => {
    const startPx = latLngToWorldPx(startLat, startLng, zoom);
    const moved = computeParcelMove({ startLat, startLng, zoom, dxPx: 80, dyPx: -50 });
    const nextPx = latLngToWorldPx(moved.lat, moved.lng, zoom);
    expect(nextPx.x - startPx.x).toBeCloseTo(80, 0);
    expect(nextPx.y - startPx.y).toBeCloseTo(-50, 0);
  });

  it.each<
    [ResizeHandleKind, number, number, Array<'left' | 'right' | 'top' | 'bottom'>]
  >([
    ['e', 60, 0, ['left', 'top', 'bottom']],
    ['w', -60, 0, ['right', 'top', 'bottom']],
    ['s', 0, 50, ['top', 'left', 'right']],
    ['n', 0, -50, ['bottom', 'left', 'right']],
    ['se', 60, 50, ['left', 'top']],
    ['nw', -60, -50, ['right', 'bottom']],
    ['ne', 60, -50, ['left', 'bottom']],
    ['sw', -60, 50, ['right', 'top']],
  ])('resizes via handle %s while anchoring opposite edge(s)', (kind, dxPx, dyPx, anchoredEdges) => {
    const before = parcelEdgesPx(startLat, startLng, startWidthM, startHeightM, zoom);
    const next = computeParcelResize({
      kind,
      startLat,
      startLng,
      startWidthM,
      startHeightM,
      zoom,
      dxPx,
      dyPx,
      minDimM: 4,
      maxDimM: 400,
    });
    const after = parcelEdgesPx(next.lat, next.lng, next.widthM, next.heightM, zoom);

    if (kind.includes('e') || kind.includes('w')) {
      expect(next.widthM).toBeGreaterThan(startWidthM);
    } else {
      expect(next.widthM).toBe(startWidthM);
    }
    if (kind.includes('n') || kind.includes('s')) {
      expect(next.heightM).toBeGreaterThan(startHeightM);
    } else {
      expect(next.heightM).toBe(startHeightM);
    }

    for (const edge of anchoredEdges) {
      expect(Math.abs(after[edge] - before[edge])).toBeLessThan(1.0);
    }
  });

  it('keeps the opposite edge anchored even when clamped at minDimM or maxDimM', () => {
    const before = parcelEdgesPx(startLat, startLng, startWidthM, startHeightM, zoom);
    const shrunk = computeParcelResize({
      kind: 'w',
      startLat,
      startLng,
      startWidthM,
      startHeightM,
      zoom,
      dxPx: 5000,
      dyPx: 0,
      minDimM: 4,
      maxDimM: 100,
    });
    expect(shrunk.widthM).toBe(4);
    const afterShrink = parcelEdgesPx(shrunk.lat, shrunk.lng, shrunk.widthM, shrunk.heightM, zoom);
    expect(Math.abs(afterShrink.right - before.right)).toBeLessThan(1.0);

    const grown = computeParcelResize({
      kind: 'n',
      startLat,
      startLng,
      startWidthM,
      startHeightM,
      zoom,
      dxPx: 0,
      dyPx: -5000,
      minDimM: 4,
      maxDimM: 100,
    });
    expect(grown.heightM).toBe(100);
    const afterGrow = parcelEdgesPx(grown.lat, grown.lng, grown.widthM, grown.heightM, zoom);
    expect(Math.abs(afterGrow.bottom - before.bottom)).toBeLessThan(1.0);
  });

  it('preserves opposite-edge anchoring at zoomed-out scales (lat 0, zoom 15, sub-24px projected footprint)', () => {
    const zOut = 15;
    const eqLat = 0;
    const eqLng = 0;
    const pxPerM = pxPerMeterAt(eqLat, zOut);
    expect(40 * pxPerM).toBeLessThan(24);
    const before = parcelEdgesPx(eqLat, eqLng, 40, 30, zOut);
    const dxPx = 60 * pxPerM;
    const next = computeParcelResize({
      kind: 'e',
      startLat: eqLat,
      startLng: eqLng,
      startWidthM: 40,
      startHeightM: 30,
      zoom: zOut,
      dxPx,
      dyPx: 0,
      minDimM: 4,
      maxDimM: 400,
    });
    expect(next.widthM).toBe(100);
    const after = parcelEdgesPx(next.lat, next.lng, next.widthM, next.heightM, zOut);
    expect(Math.abs(after.left - before.left)).toBeLessThan(0.5);
    expect(after.right - before.right).toBeCloseTo(dxPx, 0);
  });

  it('keeps the geographic coordinate under the cursor pinned during cursor-anchored wheel zoom', () => {
    const viewCenter = { lat: startLat, lng: startLng };
    const viewportW = 640;
    const viewportH = 340;
    const cursorX = 510;
    const cursorY = 90;

    const beforeCenterPx = latLngToWorldPx(viewCenter.lat, viewCenter.lng, 16);
    const beforeCursorWorld = {
      x: beforeCenterPx.x + (cursorX - viewportW / 2),
      y: beforeCenterPx.y + (cursorY - viewportH / 2),
    };

    const zoomed = computeCursorAnchoredZoom({
      viewCenter,
      zoom: 16,
      nextZoom: 18,
      cursorX,
      cursorY,
      viewportW,
      viewportH,
    });
    expect(zoomed.zoom).toBe(18);

    // Same geographic point should map back to the exact same screen coordinates at zoom 18.
    const afterCenterPx = latLngToWorldPx(zoomed.viewCenter.lat, zoomed.viewCenter.lng, 18);
    const expectedWorldAt18 = { x: beforeCursorWorld.x * 4, y: beforeCursorWorld.y * 4 };
    const actualScreenX = expectedWorldAt18.x - afterCenterPx.x + viewportW / 2;
    const actualScreenY = expectedWorldAt18.y - afterCenterPx.y + viewportH / 2;
    expect(actualScreenX).toBeCloseTo(cursorX, 2);
    expect(actualScreenY).toBeCloseTo(cursorY, 2);
  });

  it('chooses non-colliding dimension pill placement near top controls', () => {
    expect(
      computeDimensionPillPlacement({
        screenX: 320,
        screenY: 180,
        boxW: 120,
        boxH: 80,
        viewportW: 640,
        viewportH: 340,
      }),
    ).toBe('above');

    expect(
      computeDimensionPillPlacement({
        screenX: 320,
        screenY: 95,
        boxW: 120,
        boxH: 90,
        viewportW: 640,
        viewportH: 340,
      }),
    ).toBe('inside-top');

    expect(
      computeDimensionPillPlacement({
        screenX: 320,
        screenY: 45,
        boxW: 100,
        boxH: 36,
        viewportW: 640,
        viewportH: 340,
      }),
    ).toBe('below');
  });
});
