import { expect, it } from 'vitest';
import { buildFootprintGridSpec, utmEpsg, utmToWgs84, wgs84ToUtm } from './utm';

it.each([
  [45.5101, -122.6901, 32610], [40, -105.29, 32613],
  [48.4, 2.6, 32631], [-33.86, 151.21, 32756],
])('round trips %s, %s within 5 mm', (lat, lng, epsg) => {
  const p = wgs84ToUtm(lat, lng);
  expect(p.epsg).toBe(epsg);
  const q = utmToWgs84(p.easting, p.northing, epsg);
  expect(Math.hypot(lat - q.lat, lng - q.lng) * 112000).toBeLessThan(0.005);
});

it('anchors the central meridian and limits zone selection', () => {
  expect(wgs84ToUtm(0, 3)).toMatchObject({ easting: 500000, northing: 0 });
  expect(utmEpsg(80, 180)).toBe(32660);
  expect(() => utmEpsg(-81, 0)).toThrow(/latitude/);
});

it('keeps local imagery edges half a sample outside DEM centers', () => {
  const g = buildFootprintGridSpec(40, -105, 512, 25.5);
  expect(g.width).toBe(256);
  expect(g.outerMaxX - g.outerMinX).toBe(g.widthM);
  expect(g.maxX - g.minX).toBe((g.width - 1) * g.xStepM);
  expect(g.minX).toBe(g.outerMinX + g.xStepM / 2);
  expect(g.maxY).toBe(g.outerMaxY - g.yStepM / 2);
  expect(g.minY).toBe(g.outerMinY + g.yStepM / 2);
});
