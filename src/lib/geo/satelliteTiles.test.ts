import { expect, it } from 'vitest';
import {
  esriImageryTileUrl, latLngToTile, latLngToWorldPx, osmStreetTileUrl,
  stitchEsriAerialBlob, worldPxToLatLng, zoomForExtentM,
} from './satelliteTiles';

it('round trips Mercator world pixels and wraps date-line tiles', () => {
  expect(latLngToWorldPx(0, 0, 0)).toEqual({ x: 128, y: 128 });
  const p = latLngToWorldPx(-33.86, 151.21, 15);
  const q = worldPxToLatLng(p.x, p.y, 15);
  expect(q.lat).toBeCloseTo(-33.86, 8);
  expect(q.lng).toBeCloseTo(151.21, 8);
  expect(latLngToTile(90, 180, 3)).toEqual({ x: 0, y: 0 });
  expect(zoomForExtentM(45, 100, 200)).toBeGreaterThan(zoomForExtentM(45, 400, 200));
});

it('orders tile indices by provider and guards Node', async () => {
  expect(esriImageryTileUrl(5, -1, 2)).toContain('/tile/5/2/31');
  expect(osmStreetTileUrl(5, 3, 2)).toContain('/5/3/2.png');
  await expect(stitchEsriAerialBlob({ lat: 40, lng: -105, widthM: 60, heightM: 40 })).rejects.toThrow(/canvas/);
});
