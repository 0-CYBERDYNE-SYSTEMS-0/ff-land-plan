// WGS84 transverse Mercator, Krüger series through fourth order in third flattening.
const rad = Math.PI / 180;
const f = 1 / 298.257223563;
const e = Math.sqrt(f * (2 - f));
const n = f / (2 - f);
const scale = 0.9996 * 6378137 / (1 + n) * (1 + n ** 2 / 4 + n ** 4 / 64);
const alpha = [
  n / 2 - 2 * n ** 2 / 3 + 5 * n ** 3 / 16 + 41 * n ** 4 / 180,
  13 * n ** 2 / 48 - 3 * n ** 3 / 5 + 557 * n ** 4 / 1440,
  61 * n ** 3 / 240 - 103 * n ** 4 / 140,
  49561 * n ** 4 / 161280,
];
const beta = [
  n / 2 - 2 * n ** 2 / 3 + 37 * n ** 3 / 96 - n ** 4 / 360,
  n ** 2 / 48 + n ** 3 / 15 - 437 * n ** 4 / 1440,
  17 * n ** 3 / 480 - 37 * n ** 4 / 840,
  4397 * n ** 4 / 161280,
];

function series(xi: number, eta: number, coefficients: number[], sign: number) {
  let x = eta;
  let y = xi;
  coefficients.forEach((c, i) => {
    const k = 2 * (i + 1);
    x += sign * c * Math.cos(k * xi) * Math.sinh(k * eta);
    y += sign * c * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return { x, y };
}

export function utmEpsg(lat: number, lng: number) {
  if (!Number.isFinite(lat) || Math.abs(lat) > 80) throw new Error('UTM requires latitude within ±80°');
  if (!Number.isFinite(lng) || Math.abs(lng) > 180) throw new Error('Invalid longitude');
  return (lat < 0 ? 32700 : 32600) + Math.min(60, Math.floor((lng + 180) / 6) + 1);
}

export function wgs84ToUtm(lat: number, lng: number) {
  const epsg = utmEpsg(lat, lng);
  const utmZone = epsg % 100;
  const hemisphere: 'N' | 'S' = lat < 0 ? 'S' : 'N';
  const lambda = (lng - (6 * utmZone - 183)) * rad;
  const phi = lat * rad;
  const t = Math.sinh(Math.asinh(Math.tan(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lambda));
  const eta = Math.asinh(Math.sin(lambda) / Math.hypot(t, Math.cos(lambda)));
  const { x, y } = series(xi, eta, alpha, 1);
  return {
    epsg, utmZone, hemisphere,
    easting: 500000 + scale * x,
    northing: (lat < 0 ? 10000000 : 0) + scale * y,
  };
}

export function utmToWgs84(easting: number, northing: number, epsg: number) {
  const zone = epsg % 100;
  if (!Number.isInteger(epsg) || zone < 1 || zone > 60 || ![32600, 32700].includes(epsg - zone)) {
    throw new Error('Invalid WGS84 UTM EPSG code');
  }
  const xi = (northing - (epsg > 32700 ? 10000000 : 0)) / scale;
  const { x, y } = series(xi, (easting - 500000) / scale, beta, -1);
  const psi = Math.asinh(Math.sin(y) / Math.hypot(Math.sinh(x), Math.cos(y)));
  let phi = Math.atan(Math.sinh(psi));
  for (let i = 0; i < 6; i++) {
    phi = Math.atan(Math.sinh(psi + e * Math.atanh(e * Math.sin(phi))));
  }
  return { lat: phi / rad, lng: 6 * zone - 183 + Math.atan2(Math.sinh(x), Math.cos(y)) / rad };
}

export function buildFootprintGridSpec(lat: number, lng: number, widthM: number, heightM: number) {
  if (![widthM, heightM].every(m => Number.isFinite(m) && m > 0)) throw new Error('Invalid footprint');
  const { easting, northing, ...projection } = wgs84ToUtm(lat, lng);
  const cells = (m: number) => Math.max(2, Math.min(256, Math.floor(m)));
  const width = cells(widthM);
  const height = cells(heightM);
  const xStepM = widthM / width;
  const yStepM = heightM / height;
  return {
    ...projection, originLat: lat, originLng: lng, originEasting: easting, originNorthing: northing,
    width, height, widthM, heightM, xStepM, yStepM,
    outerMinX: -widthM / 2, outerMaxX: widthM / 2,
    outerMinY: -heightM / 2, outerMaxY: heightM / 2,
    minX: (xStepM - widthM) / 2, maxX: (widthM - xStepM) / 2,
    minY: (yStepM - heightM) / 2, maxY: (heightM - yStepM) / 2,
  };
}
