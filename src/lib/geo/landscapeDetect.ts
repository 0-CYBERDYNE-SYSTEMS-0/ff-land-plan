import type { LandscapeFeatureSet } from './landTypes';
import type { StoredTerrain, TerrainGeoref } from './terrainStore';

interface Site {
  lat: number;
  lng: number;
  widthM: number;
  heightM: number;
  georef: TerrainGeoref;
}

interface Options {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}

type Point = [number, number];

function empty(): LandscapeFeatureSet {
  return {
    version: 1, detectedAt: new Date().toISOString(), provenance: [],
    treeClusters: [], roads: [], waterways: [], buildings: [], waypoints: [], hasForestEdge: false,
  };
}

function landmarks(set: LandscapeFeatureSet) {
  const tree = set.treeClusters[0];
  if (set.hasForestEdge && tree) {
    set.waypoints.push({ id: 'forest-edge', label: 'Forest edge', kind: 'forest-edge', xM: tree.xM, zM: tree.zM });
  }
  const road = set.roads[0];
  if (road) {
    // Project the parcel center onto each segment. OSM often has no vertex
    // inside the parcel even when a long straight road passes through it.
    let [xM, zM] = road.points[0];
    for (let i = 1; i < road.points.length; i++) {
      const [x, z] = road.points[i - 1];
      const dx = road.points[i][0] - x, dz = road.points[i][1] - z;
      const length2 = dx * dx + dz * dz;
      if (!length2) continue;
      const t = Math.max(0, Math.min(1, -(x * dx + z * dz) / length2));
      if (Math.hypot(x + t * dx, z + t * dz) < Math.hypot(xM, zM)) {
        xM = x + t * dx;
        zM = z + t * dz;
      }
    }
    set.waypoints.push({ id: 'road-access', label: road.name || 'Possible road access', kind: 'road-access', xM, zM });
  }
  return set;
}

export function detectFeaturesFromRgba(
  rgba: Uint8ClampedArray, imgW: number, imgH: number, widthM: number, heightM: number,
): LandscapeFeatureSet {
  const result = empty();
  if (!imgW || !imgH || rgba.length < imgW * imgH * 4) return result;
  result.provenance.push('satellite-canopy');
  // Aggregate crown-colored pixels in meter-scaled blocks. Retain the centroid
  // rather than placing every tree at the center of a regular lattice.
  const cols = Math.min(imgW, 32, Math.max(4, Math.ceil(widthM / 7)));
  const rows = Math.min(imgH, 32, Math.max(4, Math.ceil(heightM / 7)));
  const cells = Array.from({ length: cols * rows }, () => ({ total: 0, green: 0, dark: 0, x: 0, y: 0 }));
  const bright = new Uint8Array(imgW * imgH);
  for (let y = 0; y < imgH; y++) {
    for (let x = 0; x < imgW; x++) {
      const i = y * imgW + x;
      if (rgba[4 * i + 3] < 128) continue;
      const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2];
      const cell = cells[Math.floor(y * rows / imgH) * cols + Math.floor(x * cols / imgW)];
      cell.total++;
      if (2 * g - r - b > 24 && g > r && g > b && g < 180) {
        cell.green++;
        if (g < 115) cell.dark++;
        cell.x += x + 0.5;
        cell.y += y + 0.5;
      }
      if (r + g + b > 495 && Math.max(r, g, b) - Math.min(r, g, b) < 48) bright[i] = 1;
    }
  }
  const forest = cells.map(c => c.green > 0 && c.green >= c.total * 0.28 && c.dark >= c.green * 0.12);
  const crowns: LandscapeFeatureSet['treeClusters'] = [];
  for (const [i, c] of cells.entries()) {
    if (!forest[i]) continue;
    const density = c.green / c.total;
    const border = (i % cols > 0 && !forest[i - 1]) || (i % cols < cols - 1 && !forest[i + 1])
      || (i >= cols && !forest[i - cols]) || (i + cols < cells.length && !forest[i + cols]);
    const tree = {
      id: `canopy-${i}`, xM: (c.x / c.green / imgW - 0.5) * widthM,
      zM: (c.y / c.green / imgH - 0.5) * heightM,
      radiusM: Math.sqrt(widthM * heightM / cells.length * density / Math.PI),
      heightM: 5 + 10 * c.dark / c.green, canopyDensity: density,
      kind: 'mixed' as const, source: 'satellite-canopy' as const,
    };
    if (border && !result.hasForestEdge) crowns.unshift(tree);
    else crowns.push(tree);
    result.hasForestEdge ||= border;
  }
  result.hasForestEdge &&= crowns.length >= 2;
  const count = Math.min(60, crowns.length);
  result.treeClusters = Array.from({ length: count }, (_, i) => crowns[Math.floor(i * crowns.length / count)]);

  // Long, narrow bands of low-saturation bright pixels suggest a track.
  for (const horizontal of [true, false]) {
    const length = horizontal ? imgW : imgH;
    const breadth = horizontal ? imgH : imgW;
    const start = new Int32Array(breadth);
    const run = new Int32Array(breadth);
    for (let j = 0; j < breadth; j++) {
      let streak = 0;
      for (let i = 0; i < length; i++) {
        streak = bright[horizontal ? j * imgW + i : i * imgW + j] ? streak + 1 : 0;
        if (streak > run[j]) {
          run[j] = streak;
          start[j] = i + 1 - streak;
        }
      }
    }
    for (let j = 0; j < breadth; j++) {
      if (run[j] < length * 0.45) continue;
      const first = j;
      while (j + 1 < breadth && run[j + 1] >= length * 0.45) j++;
      if (j - first + 1 > Math.max(1, breadth * 0.18)) continue;
      const mid = Math.floor((first + j) / 2);
      const point = (i: number): Point => {
        const along = i / length - 0.5;
        const across = (first + j + 1) / (2 * breadth) - 0.5;
        return horizontal ? [along * widthM, across * heightM] : [across * widthM, along * heightM];
      };
      result.roads.push({
        id: `track-${horizontal ? 'x' : 'z'}-${first}`, kind: 'track', source: 'satellite-canopy',
        points: [point(start[mid]), point(start[mid] + run[mid])],
        widthM: Math.min(8, (j - first + 1) / breadth * (horizontal ? heightM : widthM)),
      });
      break;
    }
  }
  return landmarks(result);
}

interface Coordinate { lat: number; lon: number }
interface Element extends Coordinate {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Coordinate[];
}

function fromOsm(site: Site, elements: Element[], mx: number, mz: number) {
  const set = empty();
  set.provenance.push('osm-overpass');
  for (const el of elements) {
    const tags = el.tags;
    if (!tags) continue;
    const id = `osm-${el.type}-${el.id}`;
    const points = (el.geometry ?? [el]).filter(Boolean).map<Point>(p => [(p.lon - site.lng) * mx, (site.lat - p.lat) * mz])
      .filter(([x, z]) => Number.isFinite(x) && Number.isFinite(z));
    if (!points.length) continue;
    if (tags.highway || tags.waterway) {
      if (points.length < 2) continue;
      const lines = tags.highway ? set.roads : set.waterways;
      lines.push({
        id, name: tags.name, kind: tags.highway || tags.waterway, points, source: 'osm-overpass',
        widthM: Number(tags.width) || (tags.highway === 'track' || tags.waterway ? 2 : 5),
      });
    } else if (tags.building) {
      const xs = points.map(p => p[0]), zs = points.map(p => p[1]);
      const left = Math.min(...xs), top = Math.min(...zs);
      const widthM = Math.max(...xs) - left, depthM = Math.max(...zs) - top;
      set.buildings.push({ id, name: tags.name, source: 'osm-overpass', widthM, depthM, xM: left + widthM / 2, zM: top + depthM / 2 });
    } else if (tags.natural === 'tree' || tags.natural === 'wood' || tags.landuse === 'forest' || tags.natural === 'tree_row') {
      const single = tags.natural === 'tree';
      for (const [i, [xM, zM]] of points.entries()) {
        if (set.treeClusters.length >= 60) break;
        if (Math.abs(xM) > site.widthM / 2 + 30 || Math.abs(zM) > site.heightM / 2 + 30) continue;
        set.hasForestEdge ||= !single;
        set.treeClusters.push({
          id: `${id}-${i}`, source: 'osm-overpass', kind: 'mixed', xM, zM, radiusM: single ? 2 : 5,
          heightM: Number(tags.height) || 10, canopyDensity: single ? 0.5 : 0.85,
        });
      }
    }
  }
  return landmarks(set);
}

export async function fetchOsmLandscapeFeatures(site: Site, opts: Options = {}): Promise<LandscapeFeatureSet> {
  const { lat, lng, widthM, heightM } = site;
  const mz = 111320;
  const mx = mz * Math.max(0.00001, Math.cos(lat * Math.PI / 180));
  const dx = (widthM / 2 + 30) / mx, dy = (heightM / 2 + 30) / mz;
  const box = [lat - dy, lng - dx, lat + dy, lng + dx].join(',');
  const query = `[out:json][timeout:8][bbox:${box}];(node[natural=tree];way[natural~"^(wood|tree_row)$"];way[landuse=forest];way[highway];way[waterway];way[building];);out geom(${box});`;
  for (const host of ['overpass-api.de', 'overpass.kumi.systems']) {
    if (opts.signal?.aborted) break;
    try {
      const timeout = AbortSignal.timeout(8000);
      const res = await (opts.fetchImpl ?? fetch)(`https://${host}/api/interpreter?${new URLSearchParams({ data: query })}`, {
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
      });
      if (!res.ok || !/application\/(?:[\w.-]+\+)?json\b/i.test(res.headers.get('content-type') ?? '')) continue;
      const data = await res.json();
      if (Array.isArray(data?.elements) && !data.remark) return fromOsm(site, data.elements, mx, mz);
    } catch {
      // Overpass may return HTML, time out, or reject a busy endpoint.
    }
  }
  return empty();
}

interface DetectionInput extends Site {
  aerialBlob?: Blob;
  heights?: Float32Array;
  width?: number;
  height?: number;
  hydrology?: StoredTerrain['hydrology'];
}

async function satellite(site: DetectionInput) {
  if (!site.aerialBlob || typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return empty();
  const image = await createImageBitmap(site.aerialBlob);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 512 / Math.max(image.width, image.height));
    const w = canvas.width = Math.max(1, Math.round(image.width * scale));
    const h = canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return empty();
    ctx.drawImage(image, 0, 0, w, h);
    return detectFeaturesFromRgba(ctx.getImageData(0, 0, w, h).data, w, h, site.widthM, site.heightM);
  } finally {
    image.close();
  }
}

export async function detectLandscapeFeatures(site: DetectionInput, opts: Options = {}): Promise<LandscapeFeatureSet> {
  const [set, photo] = await Promise.all([fetchOsmLandscapeFeatures(site, opts), satellite(site).catch(empty)]);
  set.provenance.push(...photo.provenance);
  set.treeClusters.push(...photo.treeClusters.slice(0, 60 - set.treeClusters.length));
  set.hasForestEdge ||= photo.hasForestEdge;
  set.roads.push(...photo.roads);
  for (const waypoint of photo.waypoints) {
    if (!set.waypoints.some(w => w.kind === waypoint.kind)) set.waypoints.push(waypoint);
  }
  const { width, height, heights = site.hydrology?.relElev01 } = site;
  if (width && height && heights) {
    let low = -1, high = -1;
    for (let i = 0; i < heights.length; i++) {
      if (!Number.isFinite(heights[i])) continue;
      if (low < 0 || heights[i] < heights[low]) low = i;
      if (high < 0 || heights[i] > heights[high]) high = i;
    }
    if (low !== high) {
      for (const [kind, i] of [['high-point', high], ['low-spot', low]] as const) {
        set.waypoints.push({
          id: kind, kind, label: kind === 'high-point' ? 'High point' : 'Low spot',
          xM: ((i % width + 0.5) / width - 0.5) * site.widthM,
          zM: ((Math.floor(i / width) + 0.5) / height - 0.5) * site.heightM,
        });
      }
    }
  }
  return set;
}
