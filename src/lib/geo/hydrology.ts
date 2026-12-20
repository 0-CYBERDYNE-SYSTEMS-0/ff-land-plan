// Pure deterministic Tier-1 terrain hydrology.
// Clean-room TypeScript from published textbook algorithms:
// - Priority-Flood+epsilon depression filling (Barnes, Lehman & Mulla 2014)
// - D8 steepest-descent flow direction (O'Callaghan & Mark 1984)
// - Kahn O(n) topological flow accumulation
// - Horn (1981) 3x3 finite-difference slope & aspect on the unfilled DEM
// - Topographic Wetness Index (Beven & Kirkby 1979)

export interface HydrologyOptions {
  /** Depth to a restrictive soil layer in cm. `seepScore` is computed only when finite and < 120. */
  restrictionDepthCm?: number | null;
}

export interface HydrologyResult {
  slopeDeg: Float32Array;
  aspectDeg: Float32Array;
  flowAreaM2: Float32Array;
  twi: Float32Array;
  twiPct: Float32Array;
  pondingDepthM: Float32Array;
  relElev01: Float32Array;
  seepScore: Float32Array | null;
  maxSlopeDeg: number;
  maxPondingM: number;
  maxFlowAreaM2: number;
}

// Epsilon step (m) for Priority-Flood+epsilon in Float64Array so high-elevation
// DEMs (e.g. 1600 m+) retain strict monotonic descent without precision loss.
const FILL_EPSILON_M = 1e-6;
const MIN_TAN_SLOPE = 1e-4;
const FLAT_GRADIENT_EPS = 1e-12;
const RESTRICTION_SEEP_THRESHOLD_CM = 120;
const RAD_TO_DEG = 180 / Math.PI;

// Deterministic 8-neighbor traversal order: E, SE, S, SW, W, NW, N, NE.
const DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const DY = [0, 1, 1, 1, 0, -1, -1, -1] as const;

/**
 * Deterministic binary min-heap ordered by `(elevations[cell], cell)` so ties
 * always resolve identically across runs and JS engines.
 */
class CellMinHeap {
  private readonly items: number[] = [];
  private readonly priorities: Float64Array;

  constructor(priorities: Float64Array) {
    this.priorities = priorities;
  }

  get size(): number {
    return this.items.length;
  }

  push(cell: number): void {
    const items = this.items;
    let i = items.length;
    items.push(cell);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.less(items[i]!, items[parent]!)) {
        const tmp = items[i]!;
        items[i] = items[parent]!;
        items[parent] = tmp;
        i = parent;
      } else {
        break;
      }
    }
  }

  pop(): number {
    const items = this.items;
    const top = items[0]!;
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      const len = items.length;
      while (true) {
        const left = (i << 1) + 1;
        const right = left + 1;
        let smallest = i;
        if (left < len && this.less(items[left]!, items[smallest]!)) smallest = left;
        if (right < len && this.less(items[right]!, items[smallest]!)) smallest = right;
        if (smallest === i) break;
        const tmp = items[i]!;
        items[i] = items[smallest]!;
        items[smallest] = tmp;
        i = smallest;
      }
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    const pa = this.priorities[a]!;
    const pb = this.priorities[b]!;
    return pa < pb || (pa === pb && a < b);
  }
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * Sample a row-major raster (row 0 = north, col 0 = west) bilinearly at
 * normalized cell-edge coordinates `(u, v)` in `[0, 1]`, matching the
 * half-cell center contract where cell `(c, r)` sits at
 * `((c + 0.5) / width, (r + 0.5) / height)`.
 *
 * Non-finite corners are ignored and remaining valid weights are renormalized;
 * returns `NaN` if no contributing corner is finite or inputs are invalid.
 */
export function sampleGridBilinear(
  values: Float32Array,
  width: number,
  height: number,
  u: number,
  v: number,
): number {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    values.length < width * height ||
    !Number.isFinite(u) ||
    !Number.isFinite(v)
  ) {
    return Number.NaN;
  }

  const gx = clamp(u * width - 0.5, 0, width - 1);
  const gy = clamp(v * height - 0.5, 0, height - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = gx - x0;
  const fy = gy - y0;

  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;

  const v00 = values[y0 * width + x0]!;
  const v10 = values[y0 * width + x1]!;
  const v01 = values[y1 * width + x0]!;
  const v11 = values[y1 * width + x1]!;

  if (
    Number.isFinite(v00) &&
    Number.isFinite(v10) &&
    Number.isFinite(v01) &&
    Number.isFinite(v11)
  ) {
    return v00 * w00 + v10 * w10 + v01 * w01 + v11 * w11;
  }

  let acc = 0;
  let wSum = 0;
  if (Number.isFinite(v00) && w00 > 0) { acc += v00 * w00; wSum += w00; }
  if (Number.isFinite(v10) && w10 > 0) { acc += v10 * w10; wSum += w10; }
  if (Number.isFinite(v01) && w01 > 0) { acc += v01 * w01; wSum += w01; }
  if (Number.isFinite(v11) && w11 > 0) { acc += v11 * w11; wSum += w11; }
  return wSum > 0 ? acc / wSum : Number.NaN;
}

/**
 * Flood-fill invalid (`NaN`) cells connected to the grid perimeter so clipped
 * borders act as outlets while isolated interior nodata holes do not act as
 * artificial sinkhole drains.
 */
function markExteriorNodata(valid: Uint8Array, width: number, height: number): Uint8Array {
  const n = width * height;
  const exterior = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;

  const enqueueIfInvalid = (idx: number) => {
    if (!valid[idx] && !exterior[idx]) {
      exterior[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < width; x++) {
    enqueueIfInvalid(x);
    enqueueIfInvalid((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y++) {
    enqueueIfInvalid(y * width);
    enqueueIfInvalid(y * width + (width - 1));
  }

  while (head < tail) {
    const idx = queue[head++]!;
    const cx = idx % width;
    const cy = (idx - cx) / width;
    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k]!;
      const ny = cy + DY[k]!;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      enqueueIfInvalid(ny * width + nx);
    }
  }
  return exterior;
}

/**
 * Compute Horn-weighted 1D slope across a 3-row or 3-column window, falling
 * back to one-sided differences when a border/nodata neighbor is absent so
 * planar slopes stay unbiased at grid edges.
 */
function axisGradient(
  dem: Float32Array,
  valid: Uint8Array,
  width: number,
  height: number,
  cx: number,
  cy: number,
  stepM: number,
  horizontal: boolean,
): number {
  const centerIdx = cy * width + cx;
  const centerVal = dem[centerIdx]!;
  let acc = 0;
  let weightSum = 0;

  for (let off = -1; off <= 1; off++) {
    const weight = off === 0 ? 2 : 1;
    const negX = horizontal ? cx - 1 : cx + off;
    const negY = horizontal ? cy + off : cy - 1;
    const posX = horizontal ? cx + 1 : cx + off;
    const posY = horizontal ? cy + off : cy + 1;
    const midX = horizontal ? cx : cx + off;
    const midY = horizontal ? cy + off : cy;

    const hasNeg = negX >= 0 && negX < width && negY >= 0 && negY < height && valid[negY * width + negX] === 1;
    const hasPos = posX >= 0 && posX < width && posY >= 0 && posY < height && valid[posY * width + posX] === 1;
    const hasMid = midX >= 0 && midX < width && midY >= 0 && midY < height && valid[midY * width + midX] === 1;

    if (hasNeg && hasPos) {
      acc += weight * ((dem[posY * width + posX]! - dem[negY * width + negX]!) / (2 * stepM));
      weightSum += weight;
    } else if (hasPos && hasMid) {
      acc += weight * ((dem[posY * width + posX]! - dem[midY * width + midX]!) / stepM);
      weightSum += weight;
    } else if (hasNeg && hasMid) {
      acc += weight * ((dem[midY * width + midX]! - dem[negY * width + negX]!) / stepM);
      weightSum += weight;
    } else if (hasPos) {
      acc += weight * ((dem[posY * width + posX]! - centerVal) / stepM);
      weightSum += weight;
    } else if (hasNeg) {
      acc += weight * ((centerVal - dem[negY * width + negX]!) / stepM);
      weightSum += weight;
    }
  }

  return weightSum > 0 ? acc / weightSum : 0;
}

/**
 * Compute deterministic Tier-1 terrain hydrology products for a row-major DEM
 * (`row 0 = north`, `col 0 = west`, elevations in meters, `NaN` = nodata).
 */
export function computeHydrology(
  dem: Float32Array,
  width: number,
  height: number,
  xStepM: number,
  yStepM: number,
  options: HydrologyOptions = {},
): HydrologyResult {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new RangeError(`Invalid DEM dimensions: ${width}x${height}`);
  }
  const n = width * height;
  if (dem.length < n) {
    throw new RangeError(`DEM buffer length ${dem.length} is smaller than ${width}x${height} (${n})`);
  }
  if (!Number.isFinite(xStepM) || !Number.isFinite(yStepM) || xStepM <= 0 || yStepM <= 0) {
    throw new RangeError(`Invalid DEM cell steps: xStepM=${xStepM}, yStepM=${yStepM}`);
  }

  const cellAreaM2 = xStepM * yStepM;
  const cellSizeM = Math.sqrt(cellAreaM2);

  const valid = new Uint8Array(n);
  let validCount = 0;
  let minElev = Number.POSITIVE_INFINITY;
  let maxElev = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < n; i++) {
    const z = dem[i]!;
    if (Number.isFinite(z)) {
      valid[i] = 1;
      validCount += 1;
      if (z < minElev) minElev = z;
      if (z > maxElev) maxElev = z;
    }
  }

  const slopeDeg = new Float32Array(n);
  const aspectDeg = new Float32Array(n);
  const flowAreaM2 = new Float32Array(n);
  const twi = new Float32Array(n);
  const twiPct = new Float32Array(n);
  const pondingDepthM = new Float32Array(n);
  const relElev01 = new Float32Array(n);

  slopeDeg.fill(Number.NaN);
  aspectDeg.fill(Number.NaN);
  flowAreaM2.fill(Number.NaN);
  twi.fill(Number.NaN);
  twiPct.fill(Number.NaN);
  pondingDepthM.fill(Number.NaN);
  relElev01.fill(Number.NaN);

  const restrictionDepthCm = options.restrictionDepthCm;
  const includeSeep =
    restrictionDepthCm !== null &&
    restrictionDepthCm !== undefined &&
    Number.isFinite(restrictionDepthCm) &&
    restrictionDepthCm < RESTRICTION_SEEP_THRESHOLD_CM;

  if (validCount === 0) {
    return {
      slopeDeg,
      aspectDeg,
      flowAreaM2,
      twi,
      twiPct,
      pondingDepthM,
      relElev01,
      seepScore: includeSeep ? new Float32Array(n).fill(Number.NaN) : null,
      maxSlopeDeg: 0,
      maxPondingM: 0,
      maxFlowAreaM2: 0,
    };
  }

  const elevRange = maxElev - minElev;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    relElev01[i] = elevRange > 0 ? clamp((dem[i]! - minElev) / elevRange, 0, 1) : 0;
  }

  // 1. Priority-Flood+epsilon in Float64Array, tracking true flat spill height
  //    separately so pondingDepthM is exact rim-minus-floor without +epsilon drift.
  const exteriorNodata = markExteriorNodata(valid, width, height);
  const filled = new Float64Array(n);
  const spillElev = new Float64Array(n);
  filled.fill(Number.NaN);
  spillElev.fill(Number.NaN);
  const visited = new Uint8Array(n);
  const heap = new CellMinHeap(filled);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!valid[idx]) continue;
      let isOutletEdge = x === 0 || x === width - 1 || y === 0 || y === height - 1;
      if (!isOutletEdge) {
        for (let k = 0; k < 8; k++) {
          const nx = x + DX[k]!;
          const ny = y + DY[k]!;
          if (exteriorNodata[ny * width + nx]) {
            isOutletEdge = true;
            break;
          }
        }
      }
      if (isOutletEdge) {
        const z = dem[idx]!;
        visited[idx] = 1;
        filled[idx] = z;
        spillElev[idx] = z;
        heap.push(idx);
      }
    }
  }

  while (heap.size > 0) {
    const idx = heap.pop();
    const cFill = filled[idx]!;
    const cSpill = spillElev[idx]!;
    const cx = idx % width;
    const cy = (idx - cx) / width;

    for (let k = 0; k < 8; k++) {
      const nx = cx + DX[k]!;
      const ny = cy + DY[k]!;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nb = ny * width + nx;
      if (!valid[nb] || visited[nb]) continue;
      visited[nb] = 1;
      const z = dem[nb]!;
      if (z <= cFill) {
        filled[nb] = cFill + FILL_EPSILON_M;
        spillElev[nb] = cSpill;
      } else {
        filled[nb] = z;
        spillElev[nb] = z;
      }
      heap.push(nb);
    }
  }

  let maxPondingM = 0;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    if (!visited[i]) {
      // Isolated valid island completely encircled by interior nodata holes.
      const z = dem[i]!;
      filled[i] = z;
      spillElev[i] = z;
      pondingDepthM[i] = 0;
    } else {
      const depth = Math.max(0, spillElev[i]! - dem[i]!);
      pondingDepthM[i] = depth;
      if (depth > maxPondingM) maxPondingM = depth;
    }
  }

  // 2. D8 steepest descent on the epsilon-filled Float64Array surface.
  const stepDist = new Float64Array(8);
  for (let k = 0; k < 8; k++) {
    stepDist[k] = Math.hypot(DX[k]! * xStepM, DY[k]! * yStepM);
  }

  const receiver = new Int32Array(n);
  receiver.fill(-1);
  const indegree = new Int32Array(n);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!valid[idx]) continue;
      const z0 = filled[idx]!;
      let bestDrop = 0;
      let bestNb = -1;
      for (let k = 0; k < 8; k++) {
        const nx = x + DX[k]!;
        const ny = y + DY[k]!;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nb = ny * width + nx;
        if (!valid[nb]) continue;
        const drop = (z0 - filled[nb]!) / stepDist[k]!;
        if (drop > bestDrop) {
          bestDrop = drop;
          bestNb = nb;
        }
      }
      if (bestNb >= 0) {
        receiver[idx] = bestNb;
        indegree[bestNb] = indegree[bestNb]! + 1;
      }
    }
  }

  // 3. Kahn O(n) topological flow accumulation (includes self cell area).
  const queue = new Int32Array(n);
  let qHead = 0;
  let qTail = 0;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    flowAreaM2[i] = cellAreaM2;
    if (indegree[i] === 0) queue[qTail++] = i;
  }

  while (qHead < qTail) {
    const idx = queue[qHead++]!;
    const r = receiver[idx]!;
    if (r >= 0) {
      flowAreaM2[r] = flowAreaM2[r]! + flowAreaM2[idx]!;
      indegree[r] = indegree[r]! - 1;
      if (indegree[r] === 0) queue[qTail++] = r;
    }
  }

  let maxFlowAreaM2 = 0;
  for (let i = 0; i < n; i++) {
    if (!valid[i]) continue;
    const area = flowAreaM2[i]!;
    if (area > maxFlowAreaM2) maxFlowAreaM2 = area;
  }

  // 4. Horn 3x3 slope & aspect on the UNFILLED DEM + TWI.
  let maxSlopeDeg = 0;
  const validIndices = new Int32Array(validCount);
  let vi = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (!valid[idx]) continue;

      const dzdx = axisGradient(dem, valid, width, height, x, y, xStepM, true);
      const dzdy = axisGradient(dem, valid, width, height, x, y, yStepM, false);
      const gradMag = Math.hypot(dzdx, dzdy);
      const slopeRad = Math.atan(gradMag);
      const sDeg = slopeRad * RAD_TO_DEG;

      slopeDeg[idx] = sDeg;
      if (sDeg > maxSlopeDeg) maxSlopeDeg = sDeg;

      if (gradMag <= FLAT_GRADIENT_EPS) {
        aspectDeg[idx] = Number.NaN;
      } else {
        // Compass azimuth clockwise from North of the steepest downslope vector.
        // Row index grows south, so elevation gain going north is -dzdy.
        const downEast = -dzdx;
        const downNorth = dzdy;
        let az = Math.atan2(downEast, downNorth) * RAD_TO_DEG;
        if (az < 0) az += 360;
        if (az >= 360 || Object.is(az, -0)) az = 0;
        aspectDeg[idx] = az;
      }

      const specificArea = flowAreaM2[idx]! / cellSizeM;
      const tanSlope = Math.max(Math.tan(slopeRad), MIN_TAN_SLOPE);
      twi[idx] = Math.log(specificArea / tanSlope);
      validIndices[vi++] = idx;
    }
  }

  // 5. Tie-aware normalized rank percentile for TWI across valid cells in [0, 1].
  if (validCount === 1) {
    twiPct[validIndices[0]!] = 0;
  } else {
    validIndices.sort((a, b) => {
      const ta = twi[a]!;
      const tb = twi[b]!;
      return ta < tb ? -1 : ta > tb ? 1 : a - b;
    });
    const denom = validCount - 1;
    let start = 0;
    while (start < validCount) {
      const val = twi[validIndices[start]!]!;
      let end = start + 1;
      while (end < validCount && twi[validIndices[end]!] === val) end += 1;
      const avgRank = (start + end - 1) * 0.5;
      const pct = avgRank / denom;
      for (let j = start; j < end; j++) {
        twiPct[validIndices[j]!] = pct;
      }
      start = end;
    }
  }

  // 6. Optional seep propensity score when a shallow restrictive layer (< 120 cm) exists.
  let seepScore: Float32Array | null = null;
  if (includeSeep) {
    seepScore = new Float32Array(n);
    seepScore.fill(Number.NaN);
    const depthFactor = clamp(1 - restrictionDepthCm / RESTRICTION_SEEP_THRESHOLD_CM, 0, 1);
    for (let i = 0; i < n; i++) {
      if (!valid[i]) continue;
      const slopeFactor = clamp(slopeDeg[i]! / 25, 0, 1);
      seepScore[i] = clamp(depthFactor * (0.65 * twiPct[i]! + 0.35 * slopeFactor), 0, 1);
    }
  }

  return {
    slopeDeg,
    aspectDeg,
    flowAreaM2,
    twi,
    twiPct,
    pondingDepthM,
    relElev01,
    seepScore,
    maxSlopeDeg,
    maxPondingM,
    maxFlowAreaM2,
  };
}
