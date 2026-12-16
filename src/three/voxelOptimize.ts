/**
 * Deterministic voxel geometry optimization pipeline for World3D.
 *
 * Creative builders author crisp 10 cm voxel models via `buildVoxelGeometry`,
 * emitting 6 independent quads (24 verts, 12 tris) per voxel. That raw format
 * is ideal for showcase/authoring simplicity and exact test contracts, while
 * runtime worlds instance thousands of tiles, plants, and structures.
 *
 * This module provides three lossless / visually-exact runtime optimizations:
 *
 * 1. `optimizeVoxelGeometry(source, opts)` — Integer-hashed hidden-face culling
 *    + 2D greedy quad meshing per (axis, direction, slice, exact RGB color).
 *    Preserves off-grid / fractional detail voxels verbatim. Reduces triangle
 *    count 3x–25x with 100% identical silhouette, normals, and vertex colors.
 *
 * 2. `bakeFlatFloorTile(source)` — For flat-topped interior floor tiles
 *    (`floor-concrete`, `floor-mylar`, `floor-greenhouse`), extracts the top
 *    voxel layer's exact grid colors into a crisp `NearestFilter` DataTexture
 *    mapped onto ONE 2-triangle quad (with tiny top speckles baked directly
 *    into the texel grid). Cuts a 24×24 floor tile from ~3,170 tris → 2 tris
 *    (>1,500x reduction) while eliminating sub-pixel triangle shimmer.
 *
 * 3. `bakeTerrainTileWithRelief(source)` — For outdoor terrain tiles whose
 *    surface has a uniform grid cap plus 3D relief above it (grass tufts,
 *    flowers, pebbles, stones), bakes the flat cap into a crisp `NearestFilter`
 *    DataTexture quad and greedy-meshes ONLY the 3D relief above it, dropping
 *    inter-cell hidden dirt skirts and unseen underside faces.
 */
import * as THREE from 'three';

const VOXEL_VERTEX_COUNT = 24;
const GRID_EPSILON = 1e-3;

/** Face order emitted by buildVoxelGeometry: +X, -X, +Y, -Y, +Z, -Z. */
const FACE_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

/**
 * Axis-aligned plane descriptors matching buildVoxelGeometry's exact winding:
 *   axis = normal axis (0=X, 1=Y, 2=Z)
 *   uAxis, vAxis = in-plane greedy-merge axes
 *   sign = +1 or -1 along normal axis
 */
interface FacePlane {
  axis: 0 | 1 | 2;
  uAxis: 0 | 1 | 2;
  vAxis: 0 | 1 | 2;
  sign: 1 | -1;
  nx: number;
  ny: number;
  nz: number;
  /** Four corner offsets (du, dv) in [0,1]×[0,1] matching CCW front-face winding. */
  quad: ReadonlyArray<readonly [0 | 1, 0 | 1]>;
}

// Verified winding: cross(p1 - p0, p2 - p0) aligns with (nx, ny, nz).
const FACE_PLANES: ReadonlyArray<FacePlane> = [
  // 0: +X (u=Y, v=Z): (y0,z0)->(y1,z0)->(y1,z1)->(y0,z1) => (0,1,0)x(0,0,1)=(+1,0,0)
  { axis: 0, uAxis: 1, vAxis: 2, sign: 1, nx: 1, ny: 0, nz: 0, quad: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  // 1: -X (u=Y, v=Z): (y0,z1)->(y1,z1)->(y1,z0)->(y0,z0) => (0,1,0)x(0,0,-1)=(-1,0,0)
  { axis: 0, uAxis: 1, vAxis: 2, sign: -1, nx: -1, ny: 0, nz: 0, quad: [[0, 1], [1, 1], [1, 0], [0, 0]] },
  // 2: +Y (u=X, v=Z): (x0,z0)->(x0,z1)->(x1,z1)->(x1,z0) => (0,0,1)x(1,0,0)=(0,+1,0)
  { axis: 1, uAxis: 0, vAxis: 2, sign: 1, nx: 0, ny: 1, nz: 0, quad: [[0, 0], [0, 1], [1, 1], [1, 0]] },
  // 3: -Y (u=X, v=Z): (x0,z1)->(x0,z0)->(x1,z0)->(x1,z1) => (0,0,-1)x(1,0,0)=(0,-1,0)
  { axis: 1, uAxis: 0, vAxis: 2, sign: -1, nx: 0, ny: -1, nz: 0, quad: [[0, 1], [0, 0], [1, 0], [1, 1]] },
  // 4: +Z (u=X, v=Y): (x0,y0)->(x1,y0)->(x1,y1)->(x0,y1) => (1,0,0)x(0,1,0)=(0,0,+1)
  { axis: 2, uAxis: 0, vAxis: 1, sign: 1, nx: 0, ny: 0, nz: 1, quad: [[0, 0], [1, 0], [1, 1], [0, 1]] },
  // 5: -Z (u=X, v=Y): (x1,y0)->(x0,y0)->(x0,y1)->(x1,y1) => (-1,0,0)x(0,1,0)=(0,0,-1)
  { axis: 2, uAxis: 0, vAxis: 1, sign: -1, nx: 0, ny: 0, nz: -1, quad: [[1, 0], [0, 0], [0, 1], [1, 1]] },
];

/** Pack integer grid coordinates in [-512, 511] into one safe 32-bit int key. */
const BIAS = 512;
function packCoord(ix: number, iy: number, iz: number): number {
  return ((ix + BIAS) << 20) | ((iy + BIAS) << 10) | (iz + BIAS);
}

/** Quantize linear RGB [0..1] into a 24-bit int key for exact color matching. */
function packColor(r: number, g: number, b: number): number {
  const ri = Math.min(255, Math.max(0, Math.round(r * 255)));
  const gi = Math.min(255, Math.max(0, Math.round(g * 255)));
  const bi = Math.min(255, Math.max(0, Math.round(b * 255)));
  return (ri << 16) | (gi << 8) | bi;
}

export interface OptimizeVoxelOptions {
  /** Drop -Y bottom faces of grid voxels (safe for grade-anchored tiles). */
  dropBottom?: boolean;
  /** Keep only the topmost grid layer (interior floor tiles). */
  floorOnly?: boolean;
  /** Drop outer perimeter side faces below the top layer (for tiled ground). */
  dropSideSkirt?: boolean;
  /** Bake 3-neighbor smooth Minecraft/MagicaVoxel corner ambient occlusion into
   *  concave joints while keeping open flat surfaces fully greedy-meshed. */
  bakeAO?: boolean;
}

/**
 * Lossless hidden-face culling + 2D greedy quad meshing for voxel geometries.
 *
 * Works on any `BufferGeometry` emitted by `buildVoxelGeometry` (including
 * uniformly scaled / translated merged geometries!). Automatically detects
 * the uniform voxel pitch `step` from the first uniform cube so scaled assets
 * (e.g. plants normalized to world meters!) greedy-mesh cleanly too.
 */
export function optimizeVoxelGeometry(
  source: THREE.BufferGeometry,
  options: OptimizeVoxelOptions = {},
): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const color = source.getAttribute('color');
  const index = source.getIndex();
  if (!index || !position || !normal || !color) return source;

  const vertexCount = position.count;
  if (vertexCount === 0 || vertexCount % VOXEL_VERTEX_COUNT !== 0) return source;
  const boxCount = vertexCount / VOXEL_VERTEX_COUNT;
  if (boxCount <= 1 && !options.dropBottom) return source;

  const posArr = position.array as Float32Array;
  const normArr = normal.array as Float32Array;
  const colArr = color.array as Float32Array;

  // Step 1: measure every box's AABB and detect canonical unit voxel step.
  const bMinX = new Float32Array(boxCount);
  const bMaxX = new Float32Array(boxCount);
  const bMinY = new Float32Array(boxCount);
  const bMaxY = new Float32Array(boxCount);
  const bMinZ = new Float32Array(boxCount);
  const bMaxZ = new Float32Array(boxCount);
  const isCube = new Uint8Array(boxCount);

  // Find the modal (most common) axis-aligned cube size — that's the voxel pitch.
  const sizeCounts = new Map<number, number>();
  let modalSizeKey = 0;
  let modalCount = 0;

  for (let b = 0; b < boxCount; b++) {
    const vStart = b * VOXEL_VERTEX_COUNT * 3;
    const vEnd = vStart + VOXEL_VERTEX_COUNT * 3;
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let o = vStart; o < vEnd; o += 3) {
      const x = posArr[o]!;
      const y = posArr[o + 1]!;
      const z = posArr[o + 2]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    bMinX[b] = minX; bMaxX[b] = maxX;
    bMinY[b] = minY; bMaxY[b] = maxY;
    bMinZ[b] = minZ; bMaxZ[b] = maxZ;
    const sx = maxX - minX;
    const sy = maxY - minY;
    const sz = maxZ - minZ;
    const eps = Math.max(1e-4, sx * 2e-3);
    if (sx > 1e-6 && Math.abs(sx - sy) <= eps && Math.abs(sx - sz) <= eps) {
      isCube[b] = 1;
      const key = Math.round(sx * 10000);
      const next = (sizeCounts.get(key) ?? 0) + 1;
      sizeCounts.set(key, next);
      if (next > modalCount) {
        modalCount = next;
        modalSizeKey = key;
      }
    }
  }

  if (modalCount === 0) return source;
  const step = modalSizeKey / 10000;
  const stepEps = Math.max(1e-4, step * 5e-3);

  // Pick a grid origin anchored to the first modal cube's min corner so shifted
  // or normalized assets (e.g. centered plants / tiles) align cleanly on integers.
  let originX = 0, originY = 0, originZ = 0;
  let hasOrigin = false;
  for (let b = 0; b < boxCount; b++) {
    if (!isCube[b]) continue;
    const sx = bMaxX[b]! - bMinX[b]!;
    if (Math.abs(sx - step) <= stepEps) {
      originX = bMinX[b]!;
      originY = bMinY[b]!;
      originZ = bMinZ[b]!;
      hasOrigin = true;
      break;
    }
  }
  if (!hasOrigin) return source;

  // Verify every cube's alignment to (origin + integer * step) and also check
  // that its face normals are standard axis-aligned (unrotated meshes only).
  const isGrid = new Uint8Array(boxCount);
  const gx = new Int32Array(boxCount);
  const gy = new Int32Array(boxCount);
  const gz = new Int32Array(boxCount);
  let gridCount = 0;
  let minGX = Infinity, maxGX = -Infinity;
  let minGY = Infinity, maxGY = -Infinity;
  let minGZ = Infinity, maxGZ = -Infinity;

  for (let b = 0; b < boxCount; b++) {
    if (!isCube[b]) continue;
    const sx = bMaxX[b]! - bMinX[b]!;
    if (Math.abs(sx - step) > stepEps) continue;
    // Quick check: first face normal must be +X (unrotated buildVoxelGeometry).
    const n0 = b * VOXEL_VERTEX_COUNT * 3;
    if (Math.abs(normArr[n0]! - 1) > 1e-2 || Math.abs(normArr[n0 + 1]!) > 1e-2 || Math.abs(normArr[n0 + 2]!) > 1e-2) {
      continue;
    }
    const fx = (bMinX[b]! - originX) / step;
    const fy = (bMinY[b]! - originY) / step;
    const fz = (bMinZ[b]! - originZ) / step;
    const ix = Math.round(fx);
    const iy = Math.round(fy);
    const iz = Math.round(fz);
    if (
      Math.abs(fx - ix) > 0.015 ||
      Math.abs(fy - iy) > 0.015 ||
      Math.abs(fz - iz) > 0.015
    ) {
      continue;
    }
    if (ix < -BIAS || ix >= BIAS || iy < -BIAS || iy >= BIAS || iz < -BIAS || iz >= BIAS) {
      continue;
    }
    isGrid[b] = 1;
    gx[b] = ix;
    gy[b] = iy;
    gz[b] = iz;
    gridCount++;
    if (ix < minGX) minGX = ix;
    if (ix > maxGX) maxGX = ix;
    if (iy < minGY) minGY = iy;
    if (iy > maxGY) maxGY = iy;
    if (iz < minGZ) minGZ = iz;
    if (iz > maxGZ) maxGZ = iz;
  }

  if (gridCount === 0) return source;

  // Optional floorOnly / side-skirt filtering.
  const kept = new Uint8Array(boxCount).fill(1);
  if (options.floorOnly) {
    for (let b = 0; b < boxCount; b++) {
      if (isGrid[b] && gy[b]! < maxGY) kept[b] = 0;
    }
  }

  // Build integer occupancy set of kept grid voxels.
  const occupied = new Set<number>();
  for (let b = 0; b < boxCount; b++) {
    if (!kept[b] || !isGrid[b]) continue;
    occupied.add(packCoord(gx[b]!, gy[b]!, gz[b]!));
  }

  const outPositions: number[] = [];
  const outNormals: number[] = [];
  const outColors: number[] = [];
  const outIndices: number[] = [];

  // Step 2: Emit off-grid / decorative / rotated boxes verbatim (preserving exact appearance).
  const srcIdx = index.array;
  const idxPerBox = 36; // 6 faces × 2 tris × 3 indices
  let nonGridCount = 0;
  for (let b = 0; b < boxCount; b++) {
    if (!kept[b] || isGrid[b]) continue;
    nonGridCount++;
    const baseVert = outPositions.length / 3;
    const vStart = b * VOXEL_VERTEX_COUNT * 3;
    for (let v = 0; v < VOXEL_VERTEX_COUNT; v++) {
      const o = vStart + v * 3;
      outPositions.push(posArr[o]!, posArr[o + 1]!, posArr[o + 2]!);
      outNormals.push(normArr[o]!, normArr[o + 1]!, normArr[o + 2]!);
      outColors.push(colArr[o]!, colArr[o + 1]!, colArr[o + 2]!);
    }
    const iStart = b * idxPerBox;
    const boxVertOffset = b * VOXEL_VERTEX_COUNT;
    for (let k = 0; k < idxPerBox; k++) {
      outIndices.push(baseVert + (srcIdx[iStart + k]! - boxVertOffset));
    }
  }

  // Step 3: Greedy-mesh exposed grid faces per (faceDir 0..5, sliceCoordinate).
  // Store exact linear RGB per face color key so vertex colors stay 100% lossless.
  const colorRGB = new Map<number, [number, number, number]>();

  const dims: [number, number, number] = [
    maxGX - minGX + 1,
    maxGY - minGY + 1,
    maxGZ - minGZ + 1,
  ];
  const mins: [number, number, number] = [minGX, minGY, minGZ];

  for (let face = 0; face < 6; face++) {
    if (options.dropBottom && face === 3) continue; // -Y underside unseen on ground
    const plane = FACE_PLANES[face]!;
    const dir = FACE_DIRS[face]!;
    const sliceAxis = plane.axis;
    const uAxis = plane.uAxis;
    const vAxis = plane.vAxis;
    const uMin = mins[uAxis];
    const vMin = mins[vAxis];
    const uLen = dims[uAxis];
    const vLen = dims[vAxis];
    const sliceMin = mins[sliceAxis];
    const sliceLen = dims[sliceAxis];

    // Bucket exposed faces by slice index (plus optional 4-corner AO mask per cell).
    const slices = new Map<number, Int32Array>();
    const aoSlices = options.bakeAO ? new Map<number, Uint8Array>() : null;
    const nCoord: [number, number, number] = [0, 0, 0];

    for (let b = 0; b < boxCount; b++) {
      if (!kept[b] || !isGrid[b]) continue;
      const ix = gx[b]!;
      const iy = gy[b]!;
      const iz = gz[b]!;

      // Optional side-skirt drop for tiled ground cells (drops outer side faces
      // at the tile's perimeter below top layer — buried against neighbor tiles).
      if (options.dropSideSkirt && face !== 2 && face !== 3 && iy < maxGY) {
        continue;
      }

      const ox = ix + dir[0];
      const oy = iy + dir[1];
      const oz = iz + dir[2];
      if (occupied.has(packCoord(ox, oy, oz))) {
        continue; // hidden internal face!
      }

      const coords: [number, number, number] = [ix, iy, iz];
      const sIdx = coords[sliceAxis] - sliceMin;
      let grid = slices.get(sIdx);
      if (!grid) {
        grid = new Int32Array(uLen * vLen);
        grid.fill(-1);
        slices.set(sIdx, grid);
      }

      // Sample exact face color from the first vertex of this face on box `b`.
      const colOff = (b * VOXEL_VERTEX_COUNT + face * 4) * 3;
      const r = colArr[colOff]!;
      const g = colArr[colOff + 1]!;
      const bl = colArr[colOff + 2]!;
      const cKey = packColor(r, g, bl);
      if (!colorRGB.has(cKey)) colorRGB.set(cKey, [r, g, bl]);

      const u = coords[uAxis] - uMin;
      const v = coords[vAxis] - vMin;
      const cellIdx = v * uLen + u;
      grid[cellIdx] = cKey;

      if (aoSlices) {
        let aoGrid = aoSlices.get(sIdx);
        if (!aoGrid) {
          aoGrid = new Uint8Array(uLen * vLen);
          aoSlices.set(sIdx, aoGrid);
        }
        let aoPack = 0;
        for (let q = 0; q < 4; q++) {
          const [qu, qv] = plane.quad[q]!;
          const su = qu === 0 ? -1 : 1;
          const sv = qv === 0 ? -1 : 1;
          nCoord[0] = ox; nCoord[1] = oy; nCoord[2] = oz;
          nCoord[uAxis] = nCoord[uAxis]! + su;
          const s1 = occupied.has(packCoord(nCoord[0], nCoord[1], nCoord[2]));
          nCoord[uAxis] = nCoord[uAxis]! - su;
          nCoord[vAxis] = nCoord[vAxis]! + sv;
          const s2 = occupied.has(packCoord(nCoord[0], nCoord[1], nCoord[2]));
          nCoord[uAxis] = nCoord[uAxis]! + su;
          const diag = occupied.has(packCoord(nCoord[0], nCoord[1], nCoord[2]));
          const occ = s1 && s2 ? 3 : (s1 ? 1 : 0) + (s2 ? 1 : 0) + (diag ? 1 : 0);
          aoPack |= occ << (q * 2);
        }
        aoGrid[cellIdx] = aoPack;
      }
    }

    // Run greedy 2D rectangle merge on each populated slice.
    const aoMul = [1.0, 0.88, 0.78, 0.68] as const;
    for (const [sIdx, grid] of slices) {
      const aoGrid = aoSlices?.get(sIdx);
      const sliceCoord = sliceMin + sIdx + (plane.sign > 0 ? 1 : 0);
      for (let v = 0; v < vLen; v++) {
        for (let u = 0; u < uLen; u++) {
          const cellIdx = v * uLen + u;
          const cKey = grid[cellIdx]!;
          if (cKey < 0) continue;
          const aoPack = aoGrid ? aoGrid[cellIdx]! : 0;

          let w = 1;
          let h = 1;
          if (aoPack === 0) {
            // Unoccluded open surface: greedy-merge full rectangles cleanly.
            while (
              u + w < uLen &&
              grid[v * uLen + (u + w)] === cKey &&
              (!aoGrid || aoGrid[v * uLen + (u + w)] === 0)
            ) {
              w++;
            }
            outer: while (v + h < vLen) {
              const rowOff = (v + h) * uLen;
              for (let k = 0; k < w; k++) {
                if (grid[rowOff + u + k] !== cKey || (aoGrid && aoGrid[rowOff + u + k] !== 0)) {
                  break outer;
                }
              }
              h++;
            }
          }

          // Clear merged rectangle
          for (let dv = 0; dv < h; dv++) {
            const rowOff = (v + dv) * uLen;
            for (let du = 0; du < w; du++) {
              grid[rowOff + u + du] = -1;
            }
          }

          // Emit ONE quad for the merged (w × h) rectangle!
          const rgb = colorRGB.get(cKey)!;
          const baseVert = outPositions.length / 3;
          const u0 = uMin + u;
          const v0 = vMin + v;
          const p = [0, 0, 0];
          const ao0 = aoMul[(aoPack >> 0) & 3]!;
          const ao1 = aoMul[(aoPack >> 2) & 3]!;
          const ao2 = aoMul[(aoPack >> 4) & 3]!;
          const ao3 = aoMul[(aoPack >> 6) & 3]!;
          const quadAo = [ao0, ao1, ao2, ao3] as const;

          for (let q = 0; q < 4; q++) {
            const [qu, qv] = plane.quad[q]!;
            p[sliceAxis] = sliceCoord;
            p[uAxis] = u0 + qu * w;
            p[vAxis] = v0 + qv * h;
            outPositions.push(
              originX + p[0]! * step,
              originY + p[1]! * step,
              originZ + p[2]! * step,
            );
            outNormals.push(plane.nx, plane.ny, plane.nz);
            const k = quadAo[q]!;
            outColors.push(rgb[0] * k, rgb[1] * k, rgb[2] * k);
          }
          if (aoPack !== 0 && ao0 + ao2 < ao1 + ao3) {
            outIndices.push(
              baseVert, baseVert + 1, baseVert + 3,
              baseVert + 1, baseVert + 2, baseVert + 3,
            );
          } else {
            outIndices.push(
              baseVert, baseVert + 1, baseVert + 2,
              baseVert, baseVert + 2, baseVert + 3,
            );
          }
        }
      }
    }
    void sliceLen;
  }

  // If greedy meshing somehow did not shrink triangles (e.g. single voxel), return original.
  if (nonGridCount === boxCount || outIndices.length >= srcIdx.length) {
    return source;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(outNormals, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(outColors, 3));
  out.setIndex(outIndices);
  return out;
}

export interface BakedFloorTile {
  geometry: THREE.BufferGeometry;
  texture: THREE.DataTexture;
  /** Uniform scale mapping tile width → 1 plan cell (matches buildTemplate). */
  tileWidth: number;
}

/**
 * Bake a flat-topped floor voxel tile (`floor-concrete`, `floor-mylar`,
 * `floor-greenhouse`) into ONE 2-triangle horizontal quad with a crisp
 * pixel-exact `NearestFilter` DataTexture sampled directly from the tile's
 * top voxel layer (and any tiny top surface speckles/stains).
 *
 * Returns null if the source geometry doesn't match a regular flat grid.
 */
export function bakeFlatFloorTile(source: THREE.BufferGeometry): BakedFloorTile | null {
  const position = source.getAttribute('position');
  const color = source.getAttribute('color');
  if (!position || !color) return null;
  const vertexCount = position.count;
  if (vertexCount === 0 || vertexCount % VOXEL_VERTEX_COUNT !== 0) return null;
  const boxCount = vertexCount / VOXEL_VERTEX_COUNT;
  const posArr = position.array as Float32Array;
  const colArr = color.array as Float32Array;

  // Locate unit grid voxels and find top grid layer.
  const isUnit = new Uint8Array(boxCount);
  const cxArr = new Float32Array(boxCount);
  const cyArr = new Float32Array(boxCount);
  const czArr = new Float32Array(boxCount);
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let topGridY = -Infinity;

  for (let b = 0; b < boxCount; b++) {
    const vStart = b * VOXEL_VERTEX_COUNT * 3;
    let bMinX = Infinity, bMaxX = -Infinity;
    let bMinY = Infinity, bMaxY = -Infinity;
    let bMinZ = Infinity, bMaxZ = -Infinity;
    for (let o = vStart; o < vStart + VOXEL_VERTEX_COUNT * 3; o += 3) {
      const x = posArr[o]!;
      const y = posArr[o + 1]!;
      const z = posArr[o + 2]!;
      if (x < bMinX) bMinX = x;
      if (x > bMaxX) bMaxX = x;
      if (y < bMinY) bMinY = y;
      if (y > bMaxY) bMaxY = y;
      if (z < bMinZ) bMinZ = z;
      if (z > bMaxZ) bMaxZ = z;
    }
    const cx = (bMinX + bMaxX) / 2;
    const cy = (bMinY + bMaxY) / 2;
    const cz = (bMinZ + bMaxZ) / 2;
    cxArr[b] = cx;
    cyArr[b] = cy;
    czArr[b] = cz;
    const unit = Math.abs(bMaxX - bMinX - 1) < GRID_EPSILON
      && Math.abs(bMaxY - bMinY - 1) < GRID_EPSILON
      && Math.abs(bMaxZ - bMinZ - 1) < GRID_EPSILON;
    if (unit) {
      isUnit[b] = 1;
      if (cy > topGridY) topGridY = cy;
      if (bMinX < minX) minX = bMinX;
      if (bMaxX > maxX) maxX = bMaxX;
      if (bMinZ < minZ) minZ = bMinZ;
      if (bMaxZ > maxZ) maxZ = bMaxZ;
    }
  }

  if (!Number.isFinite(topGridY)) return null;
  const spanX = Math.round(maxX - minX);
  const spanZ = Math.round(maxZ - minZ);
  if (spanX < 2 || spanZ < 2 || spanX > 128 || spanZ > 128) return null;

  // Bake linear vertex colors → sRGB RGBA texture (three.js MeshStandardMaterial
  // with texture.colorSpace = THREE.SRGBColorSpace decodes back to identical
  // linear radiance as vertexColors).
  const data = new Uint8Array(spanX * spanZ * 4);
  const scratchColor = new THREE.Color();
  const topSurfaceY = topGridY + 0.5;

  // Pass 1: top layer grid voxels.
  for (let b = 0; b < boxCount; b++) {
    if (!isUnit[b] || Math.abs(cyArr[b]! - topGridY) > GRID_EPSILON) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    // Top face (+Y) is face index 2 in buildVoxelGeometry.
    const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3;
    scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
    const out = (tz * spanX + tx) * 4;
    const srgb = scratchColor.clone().convertLinearToSRGB();
    data[out] = Math.min(255, Math.max(0, Math.round(srgb.r * 255)));
    data[out + 1] = Math.min(255, Math.max(0, Math.round(srgb.g * 255)));
    data[out + 2] = Math.min(255, Math.max(0, Math.round(srgb.b * 255)));
    data[out + 3] = 255;
  }

  // Pass 2: bake surface speckles / stains sitting right on top into the texels.
  for (let b = 0; b < boxCount; b++) {
    if (isUnit[b]) continue;
    if (cyArr[b]! < topGridY - 0.5) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3;
    scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
    const srgb = scratchColor.convertLinearToSRGB();
    const out = (tz * spanX + tx) * 4;
    // Blend 65% speckle onto base texel so sub-voxel stains stay subtle & faithful.
    data[out] = Math.min(255, Math.round(data[out]! * 0.35 + srgb.r * 255 * 0.65));
    data[out + 1] = Math.min(255, Math.round(data[out + 1]! * 0.35 + srgb.g * 255 * 0.65));
    data[out + 2] = Math.min(255, Math.round(data[out + 2]! * 0.35 + srgb.b * 255 * 0.65));
    data[out + 3] = 255;
  }

  const texture = new THREE.DataTexture(data, spanX, spanZ, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  // Single 2-triangle horizontal quad matching exact (minX..maxX, topSurfaceY, minZ..maxZ).
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array([
    minX, topSurfaceY, minZ,
    minX, topSurfaceY, maxZ,
    maxX, topSurfaceY, maxZ,
    maxX, topSurfaceY, minZ,
  ]);
  const normals = new Float32Array([
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ]);
  const uvs = new Float32Array([
    0, 0,
    0, 1,
    1, 1,
    1, 0,
  ]);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  geometry.computeBoundingBox();

  return {
    geometry,
    texture,
    tileWidth: Math.max(maxX - minX, maxZ - minZ, 1e-6),
  };
}

/**
 * Hybrid textured-cap + 3D voxel-relief baker for outdoor terrain tiles
 * (`grass-01..03`, `grass-flower`, `path-gravel`, `path-woodchip`, `path-stone`).
 *
 * Builds ONE single `BufferGeometry` + ONE `DataTexture` (width = 2 * padSpan,
 * height = padSpan):
 * - Left half holds the exact pixel-art voxel cap colors (nearest-neighbor
 *   crisp, clamped edge-padding so mipmaps never bleed).
 * - Right half is solid opaque white `#ffffff`.
 *
 * The horizontal terrain cap becomes ONE 2-triangle textured quad (vertex color
 * white, UV on left half), while ALL 3D relief above the cap (grass blades,
 * wildflower stems & petals, cobblestones, pebbles) stays genuine 3D voxel
 * geometry with exact vertex colors and UVs targeting the solid white right
 * half! Buried underground dirt layers and inter-cell hidden skirts are
 * dropped (the world border receives one clean diorama rim skirt instead).
 */
export function bakeTerrainTileWithRelief(source: THREE.BufferGeometry): BakedFloorTile | null {
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  const color = source.getAttribute('color');
  const index = source.getIndex();
  if (!position || !normal || !color || !index) return null;

  const vertexCount = position.count;
  if (vertexCount === 0 || vertexCount % VOXEL_VERTEX_COUNT !== 0) return null;
  const boxCount = vertexCount / VOXEL_VERTEX_COUNT;
  const posArr = position.array as Float32Array;
  const normArr = normal.array as Float32Array;
  const colArr = color.array as Float32Array;
  const srcIdx = index.array;

  const isUnit = new Uint8Array(boxCount);
  const cxArr = new Float32Array(boxCount);
  const cyArr = new Float32Array(boxCount);
  const czArr = new Float32Array(boxCount);
  const bMinYArr = new Float32Array(boxCount);
  const bMaxYArr = new Float32Array(boxCount);
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let topGridY = -Infinity;

  for (let b = 0; b < boxCount; b++) {
    const vStart = b * VOXEL_VERTEX_COUNT * 3;
    let bMinX = Infinity, bMaxX = -Infinity;
    let bMinY = Infinity, bMaxY = -Infinity;
    let bMinZ = Infinity, bMaxZ = -Infinity;
    for (let o = vStart; o < vStart + VOXEL_VERTEX_COUNT * 3; o += 3) {
      const x = posArr[o]!;
      const y = posArr[o + 1]!;
      const z = posArr[o + 2]!;
      if (x < bMinX) bMinX = x;
      if (x > bMaxX) bMaxX = x;
      if (y < bMinY) bMinY = y;
      if (y > bMaxY) bMaxY = y;
      if (z < bMinZ) bMinZ = z;
      if (z > bMaxZ) bMaxZ = z;
    }
    const cx = (bMinX + bMaxX) / 2;
    const cy = (bMinY + bMaxY) / 2;
    const cz = (bMinZ + bMaxZ) / 2;
    cxArr[b] = cx;
    cyArr[b] = cy;
    czArr[b] = cz;
    bMinYArr[b] = bMinY;
    bMaxYArr[b] = bMaxY;
    const unit = Math.abs(bMaxX - bMinX - 1) < GRID_EPSILON
      && Math.abs(bMaxY - bMinY - 1) < GRID_EPSILON
      && Math.abs(bMaxZ - bMinZ - 1) < GRID_EPSILON;
    if (unit) {
      isUnit[b] = 1;
      if (cy > topGridY) topGridY = cy;
      if (bMinX < minX) minX = bMinX;
      if (bMaxX > maxX) maxX = bMaxX;
      if (bMinZ < minZ) minZ = bMinZ;
      if (bMaxZ > maxZ) maxZ = bMaxZ;
    }
  }

  if (!Number.isFinite(topGridY)) return null;
  const spanX = Math.round(maxX - minX);
  const spanZ = Math.round(maxZ - minZ);
  if (spanX < 2 || spanZ < 2 || spanX > 64 || spanZ > 64) return null;

  // Verify the top grid layer is a complete flat cap (at least 95% coverage).
  const capMask = new Uint8Array(spanX * spanZ);
  let capCount = 0;
  for (let b = 0; b < boxCount; b++) {
    if (!isUnit[b] || Math.abs(cyArr[b]! - topGridY) > GRID_EPSILON) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    const idx = tz * spanX + tx;
    if (!capMask[idx]) {
      capMask[idx] = 1;
      capCount++;
    }
  }
  if (capCount < spanX * spanZ * 0.95) return null;

  // Atlas: power-of-two height `halfW`, total width `2 * halfW`.
  // Left half [0..halfW) stores the tile cap stretched/padded cleanly to the
  // nearest PoT; right half [halfW..2*halfW) is solid white (255,255,255,255).
  let halfW = 16;
  const maxSpan = Math.max(spanX, spanZ);
  while (halfW < maxSpan) halfW *= 2;
  const texW = halfW * 2;
  const texH = halfW;
  const data = new Uint8Array(texW * texH * 4);

  // Fill right half with pure opaque white.
  for (let z = 0; z < texH; z++) {
    for (let x = halfW; x < texW; x++) {
      const o = (z * texW + x) * 4;
      data[o] = 255;
      data[o + 1] = 255;
      data[o + 2] = 255;
      data[o + 3] = 255;
    }
  }

  // Write top cap voxel colors into left half [0..spanX, 0..spanZ].
  const scratchColor = new THREE.Color();
  const capColors = new Uint8Array(spanX * spanZ * 3);
  for (let b = 0; b < boxCount; b++) {
    if (!isUnit[b] || Math.abs(cyArr[b]! - topGridY) > GRID_EPSILON) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3; // +Y top face
    scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
    scratchColor.convertLinearToSRGB();
    const cOff = (tz * spanX + tx) * 3;
    capColors[cOff] = Math.min(255, Math.max(0, Math.round(scratchColor.r * 255)));
    capColors[cOff + 1] = Math.min(255, Math.max(0, Math.round(scratchColor.g * 255)));
    capColors[cOff + 2] = Math.min(255, Math.max(0, Math.round(scratchColor.b * 255)));
  }

  // Clamp-pad [0..spanX, 0..spanZ] across the entire left half [0..halfW, 0..texH]
  // so mipmap levels never blend in black or white gutter texels.
  for (let z = 0; z < texH; z++) {
    const sz = Math.min(spanZ - 1, z);
    for (let x = 0; x < halfW; x++) {
      const sx = Math.min(spanX - 1, x);
      const cOff = (sz * spanX + sx) * 3;
      const o = (z * texW + x) * 4;
      data[o] = capColors[cOff]!;
      data[o + 1] = capColors[cOff + 1]!;
      data[o + 2] = capColors[cOff + 2]!;
      data[o + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, texW, texH, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  // Build merged BufferGeometry:
  //   1) 2-triangle horizontal cap quad at topSurfaceY (UV on left half, vertex color white)
  //   2) All 3D relief boxes strictly protruding ABOVE topSurfaceY (e.g., grass tufts,
  //      flowers, pebbles, pavers), keeping every non-bottom face, UV on white right half!
  const topSurfaceY = topGridY + 0.5;
  const uMax = spanX / texW;
  const vMax = spanZ / texH;
  const whiteU = 0.75;
  const whiteV = 0.5;

  const outPos: number[] = [
    minX, topSurfaceY, minZ,
    minX, topSurfaceY, maxZ,
    maxX, topSurfaceY, maxZ,
    maxX, topSurfaceY, minZ,
  ];
  const outNorm: number[] = [
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
    0, 1, 0,
  ];
  const outCol: number[] = [
    1, 1, 1,
    1, 1, 1,
    1, 1, 1,
    1, 1, 1,
  ];
  const outUv: number[] = [
    0, 0,
    0, vMax,
    uMax, vMax,
    uMax, 0,
  ];
  const outIdx: number[] = [0, 1, 2, 0, 2, 3];

  // Emit proud 3D relief voxels rising meaningfully above the flat surface cap
  // (flowers, pebbles, taller tuft tips), while baking low micro-speckles right
  // onto the cap texture so a 25 cm tile never burns 200+ triangles on 5mm stubs.
  for (let b = 0; b < boxCount; b++) {
    const bMaxY = bMaxYArr[b]!;
    const bMinY = bMinYArr[b]!;
    if (bMaxY <= topSurfaceY + 0.02) continue;
    if (bMinY < topSurfaceY - 0.65) continue;

    // Low micro-relief (e.g. flat base stubble/speckles <= 0.48 voxels above cap)
    // bakes cleanly into the cap texel grid at zero triangle cost.
    if (bMaxY <= topSurfaceY + 0.48) {
      const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
      const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
      const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3;
      scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
      scratchColor.convertLinearToSRGB();
      const o = (tz * texW + tx) * 4;
      data[o] = Math.min(255, Math.round(data[o]! * 0.45 + scratchColor.r * 255 * 0.55));
      data[o + 1] = Math.min(255, Math.round(data[o + 1]! * 0.45 + scratchColor.g * 255 * 0.55));
      data[o + 2] = Math.min(255, Math.round(data[o + 2]! * 0.45 + scratchColor.b * 255 * 0.55));
      continue;
    }

    const boxVertStart = b * VOXEL_VERTEX_COUNT;
    const boxIdxStart = b * 36;
    for (let f = 0; f < 6; f++) {
      if (f === 3) continue; // skip -Y underside on surface-resting relief
      const baseVert = outPos.length / 3;
      for (let corner = 0; corner < 4; corner++) {
        const sv = boxVertStart + f * 4 + corner;
        const o = sv * 3;
        outPos.push(posArr[o]!, posArr[o + 1]!, posArr[o + 2]!);
        outNorm.push(normArr[o]!, normArr[o + 1]!, normArr[o + 2]!);
        outCol.push(colArr[o]!, colArr[o + 1]!, colArr[o + 2]!);
        outUv.push(whiteU, whiteV);
      }
      const fIdxStart = boxIdxStart + f * 6;
      const fVertBase = boxVertStart + f * 4;
      for (let k = 0; k < 6; k++) {
        outIdx.push(baseVert + (srcIdx[fIdxStart + k]! - fVertBase));
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(outCol, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  geometry.setIndex(outIdx);
  geometry.computeBoundingBox();

  return {
    geometry,
    texture,
    tileWidth: Math.max(maxX - minX, maxZ - minZ, 1e-6),
  };
}

/**
 * Heightfield-textured baker for undulating voxel ground tiles like
 * `soil-tilled-dry` (furrow ridges & valleys).
 *
 * Extracts the exact top voxel height `h(x, z)` and top-face voxel color at
 * every (x, z) column, bakes the dithered colors into a crisp `NearestFilter`
 * DataTexture, and emits ONE greedy-merged heightfield shell (top quads merged
 * across equal-height rectangles + vertical step faces ONLY where adjacent
 * columns differ in height!). Keeps 100% genuine 3D furrow relief & crisp
 * clod texels at ~15-20x fewer triangles than individual dithered cubes.
 */
export function bakeHeightfieldTerrainTile(source: THREE.BufferGeometry): BakedFloorTile | null {
  const position = source.getAttribute('position');
  const color = source.getAttribute('color');
  if (!position || !color) return null;
  const vertexCount = position.count;
  if (vertexCount === 0 || vertexCount % VOXEL_VERTEX_COUNT !== 0) return null;
  const boxCount = vertexCount / VOXEL_VERTEX_COUNT;
  const posArr = position.array as Float32Array;
  const colArr = color.array as Float32Array;

  // Pass 1: find horizontal grid span across all unit voxels.
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  const isUnit = new Uint8Array(boxCount);
  const cxArr = new Float32Array(boxCount);
  const cyArr = new Float32Array(boxCount);
  const czArr = new Float32Array(boxCount);

  for (let b = 0; b < boxCount; b++) {
    const vStart = b * VOXEL_VERTEX_COUNT * 3;
    let bMinX = Infinity, bMaxX = -Infinity;
    let bMinY = Infinity, bMaxY = -Infinity;
    let bMinZ = Infinity, bMaxZ = -Infinity;
    for (let o = vStart; o < vStart + VOXEL_VERTEX_COUNT * 3; o += 3) {
      const x = posArr[o]!;
      const y = posArr[o + 1]!;
      const z = posArr[o + 2]!;
      if (x < bMinX) bMinX = x;
      if (x > bMaxX) bMaxX = x;
      if (y < bMinY) bMinY = y;
      if (y > bMaxY) bMaxY = y;
      if (z < bMinZ) bMinZ = z;
      if (z > bMaxZ) bMaxZ = z;
    }
    cxArr[b] = (bMinX + bMaxX) / 2;
    cyArr[b] = (bMinY + bMaxY) / 2;
    czArr[b] = (bMinZ + bMaxZ) / 2;
    if (
      Math.abs(bMaxX - bMinX - 1) < GRID_EPSILON
      && Math.abs(bMaxY - bMinY - 1) < GRID_EPSILON
      && Math.abs(bMaxZ - bMinZ - 1) < GRID_EPSILON
    ) {
      isUnit[b] = 1;
      if (bMinX < minX) minX = bMinX;
      if (bMaxX > maxX) maxX = bMaxX;
      if (bMinZ < minZ) minZ = bMinZ;
      if (bMaxZ > maxZ) maxZ = bMaxZ;
    }
  }

  const spanX = Math.round(maxX - minX);
  const spanZ = Math.round(maxZ - minZ);
  if (spanX < 2 || spanZ < 2 || spanX > 64 || spanZ > 64) return null;

  // Pass 2: record max grid height & top voxel index per column (tx, tz).
  const colMaxY = new Int32Array(spanX * spanZ).fill(-9999);
  const colTopBox = new Int32Array(spanX * spanZ).fill(-1);
  for (let b = 0; b < boxCount; b++) {
    if (!isUnit[b]) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    const iy = Math.round(cyArr[b]!);
    const idx = tz * spanX + tx;
    if (iy > colMaxY[idx]!) {
      colMaxY[idx] = iy;
      colTopBox[idx] = b;
    }
  }

  // Ensure every column is populated.
  for (let i = 0; i < spanX * spanZ; i++) {
    if (colTopBox[i]! < 0) return null;
  }

  // Build crisp NearestFilter RGBA texture of exact top-face voxel colors.
  const data = new Uint8Array(spanX * spanZ * 4);
  const scratchColor = new THREE.Color();
  for (let tz = 0; tz < spanZ; tz++) {
    for (let tx = 0; tx < spanX; tx++) {
      const b = colTopBox[tz * spanX + tx]!;
      const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3; // +Y top face
      scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
      scratchColor.convertLinearToSRGB();
      const o = (tz * spanX + tx) * 4;
      data[o] = Math.min(255, Math.max(0, Math.round(scratchColor.r * 255)));
      data[o + 1] = Math.min(255, Math.max(0, Math.round(scratchColor.g * 255)));
      data[o + 2] = Math.min(255, Math.max(0, Math.round(scratchColor.b * 255)));
      data[o + 3] = 255;
    }
  }

  // Blend top soil clod micro-speckles into the texture too.
  for (let b = 0; b < boxCount; b++) {
    if (isUnit[b]) continue;
    const tx = Math.min(spanX - 1, Math.max(0, Math.floor(cxArr[b]! - minX)));
    const tz = Math.min(spanZ - 1, Math.max(0, Math.floor(czArr[b]! - minZ)));
    const colOff = (b * VOXEL_VERTEX_COUNT + 2 * 4) * 3;
    scratchColor.setRGB(colArr[colOff]!, colArr[colOff + 1]!, colArr[colOff + 2]!, THREE.LinearSRGBColorSpace);
    scratchColor.convertLinearToSRGB();
    const o = (tz * spanX + tx) * 4;
    data[o] = Math.min(255, Math.round(data[o]! * 0.5 + scratchColor.r * 255 * 0.5));
    data[o + 1] = Math.min(255, Math.round(data[o + 1]! * 0.5 + scratchColor.g * 255 * 0.5));
    data[o + 2] = Math.min(255, Math.round(data[o + 2]! * 0.5 + scratchColor.b * 255 * 0.5));
  }

  const texture = new THREE.DataTexture(data, spanX, spanZ, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outUv: number[] = [];
  const outIdx: number[] = [];

  const pushQuad = (
    p0: [number, number, number],
    p1: [number, number, number],
    p2: [number, number, number],
    p3: [number, number, number],
    n: [number, number, number],
    uv0: [number, number],
    uv1: [number, number],
    uv2: [number, number],
    uv3: [number, number],
  ) => {
    const base = outPos.length / 3;
    outPos.push(...p0, ...p1, ...p2, ...p3);
    outNorm.push(...n, ...n, ...n, ...n);
    outUv.push(...uv0, ...uv1, ...uv2, ...uv3);
    outIdx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Greedy-merge equal-height horizontal top quads (UV interpolates cleanly across merged quads!).
  const visited = new Uint8Array(spanX * spanZ);
  for (let tz = 0; tz < spanZ; tz++) {
    for (let tx = 0; tx < spanX; tx++) {
      const idx = tz * spanX + tx;
      if (visited[idx]) continue;
      const h = colMaxY[idx]!;
      let w = 1;
      while (tx + w < spanX && !visited[tz * spanX + tx + w] && colMaxY[tz * spanX + tx + w] === h) w++;
      let d = 1;
      outer: while (tz + d < spanZ) {
        for (let k = 0; k < w; k++) {
          const ni = (tz + d) * spanX + tx + k;
          if (visited[ni] || colMaxY[ni] !== h) break outer;
        }
        d++;
      }
      for (let dz = 0; dz < d; dz++) {
        for (let dx = 0; dx < w; dx++) visited[(tz + dz) * spanX + tx + dx] = 1;
      }
      const x0 = minX + tx;
      const x1 = minX + tx + w;
      const z0 = minZ + tz;
      const z1 = minZ + tz + d;
      const y = h + 0.5;
      pushQuad(
        [x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0],
        [0, 1, 0],
        [tx / spanX, tz / spanZ],
        [tx / spanX, (tz + d) / spanZ],
        [(tx + w) / spanX, (tz + d) / spanZ],
        [(tx + w) / spanX, tz / spanZ],
      );
    }
  }

  // Emit vertical furrow side-step quads where adjacent columns differ in height
  // (merged along contiguous runs!).
  // X-steps (+X / -X faces between tx and tx+1)
  for (let tx = 0; tx < spanX - 1; tx++) {
    let tz = 0;
    while (tz < spanZ) {
      const hL = colMaxY[tz * spanX + tx]!;
      const hR = colMaxY[tz * spanX + tx + 1]!;
      if (hL === hR) { tz++; continue; }
      let run = 1;
      while (
        tz + run < spanZ
        && colMaxY[(tz + run) * spanX + tx] === hL
        && colMaxY[(tz + run) * spanX + tx + 1] === hR
      ) run++;
      const x = minX + tx + 1;
      const z0 = minZ + tz;
      const z1 = minZ + tz + run;
      const yLo = Math.min(hL, hR) + 0.5;
      const yHi = Math.max(hL, hR) + 0.5;
      const u = (hL > hR ? tx + 0.5 : tx + 1.5) / spanX;
      const v0 = tz / spanZ;
      const v1 = (tz + run) / spanZ;
      if (hL > hR) {
        // +X face
        pushQuad([x, yLo, z0], [x, yHi, z0], [x, yHi, z1], [x, yLo, z1], [1, 0, 0], [u, v0], [u, v0], [u, v1], [u, v1]);
      } else {
        // -X face
        pushQuad([x, yLo, z1], [x, yHi, z1], [x, yHi, z0], [x, yLo, z0], [-1, 0, 0], [u, v1], [u, v1], [u, v0], [u, v0]);
      }
      tz += run;
    }
  }

  // Z-steps (+Z / -Z faces between tz and tz+1)
  for (let tz = 0; tz < spanZ - 1; tz++) {
    let tx = 0;
    while (tx < spanX) {
      const hN = colMaxY[tz * spanX + tx]!;
      const hS = colMaxY[(tz + 1) * spanX + tx]!;
      if (hN === hS) { tx++; continue; }
      let run = 1;
      while (
        tx + run < spanX
        && colMaxY[tz * spanX + tx + run] === hN
        && colMaxY[(tz + 1) * spanX + tx + run] === hS
      ) run++;
      const z = minZ + tz + 1;
      const x0 = minX + tx;
      const x1 = minX + tx + run;
      const yLo = Math.min(hN, hS) + 0.5;
      const yHi = Math.max(hN, hS) + 0.5;
      const v = (hN > hS ? tz + 0.5 : tz + 1.5) / spanZ;
      const u0 = tx / spanX;
      const u1 = (tx + run) / spanX;
      if (hN > hS) {
        // +Z face
        pushQuad([x0, yLo, z], [x1, yLo, z], [x1, yHi, z], [x0, yHi, z], [0, 0, 1], [u0, v], [u1, v], [u1, v], [u0, v]);
      } else {
        // -Z face
        pushQuad([x1, yLo, z], [x0, yLo, z], [x0, yHi, z], [x1, yHi, z], [0, 0, -1], [u1, v], [u0, v], [u0, v], [u1, v]);
      }
      tx += run;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
  geometry.setIndex(outIdx);
  geometry.computeBoundingBox();

  return {
    geometry,
    texture,
    tileWidth: Math.max(maxX - minX, maxZ - minZ, 1e-6),
  };
}

/**
 * Apply Nanite-Foliage-inspired directional shading to a voxel plant hero mesh:
 *   1. Soft canopy-outward normal blending (30%) so directional sun + sky/earth
 *      hemisphere bounce wrap organically around foliage silhouettes while
 *      keeping crisp voxel facets.
 *   2. Height + core self-shadowing (canopy AO) darkening deep inner/lower
 *      foliage gently (~0.78) and lifting exposed crown tips (~1.05).
 *
 * Zero extra vertices, zero extra triangles, exact bounding box preserved.
 */
export function enhanceFoliageGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const color = geometry.getAttribute('color');
  if (!position || !normal || !color) return geometry;

  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  if (!bb) return geometry;

  const sx = bb.max.x - bb.min.x;
  const sy = bb.max.y - bb.min.y;
  const sz = bb.max.z - bb.min.z;
  if (sy < 1e-5) return geometry;

  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = bb.min.y + sy * 0.42;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  const maxR = Math.max(1e-4, Math.hypot(sx * 0.5, sy * 0.58, sz * 0.5));

  const posArr = position.array as Float32Array;
  const normArr = normal.array as Float32Array;
  const colArr = color.array as Float32Array;
  const count = position.count;

  for (let i = 0; i < count; i++) {
    const o = i * 3;
    const px = posArr[o]!;
    const py = posArr[o + 1]!;
    const pz = posArr[o + 2]!;

    const dx = px - cx;
    const dy = py - cy;
    const dz = pz - cz;
    const dist = Math.hypot(dx, dy, dz);

    // 1. Soft outward canopy normal wrap (preserves voxel crispness while removing flatness)
    if (dist > 1e-5) {
      const invD = 1 / dist;
      const nx = normArr[o]! * 0.70 + dx * invD * 0.30;
      const ny = normArr[o + 1]! * 0.70 + dy * invD * 0.30;
      const nz = normArr[o + 2]! * 0.70 + dz * invD * 0.30;
      const nLen = Math.hypot(nx, ny, nz);
      if (nLen > 1e-5) {
        normArr[o] = nx / nLen;
        normArr[o + 1] = ny / nLen;
        normArr[o + 2] = nz / nLen;
      }
    }

    // 2. Subtle height + radial core canopy AO (deep lower core shaded, sunlit outer crown lifted)
    const h01 = Math.max(0, Math.min(1, (py - bb.min.y) / sy));
    const r01 = Math.max(0, Math.min(1, dist / maxR));
    const ao = 0.78 + h01 * 0.16 + r01 * 0.11;
    colArr[o] = Math.min(1, colArr[o]! * ao);
    colArr[o + 1] = Math.min(1, colArr[o + 1]! * ao);
    colArr[o + 2] = Math.min(1, colArr[o + 2]! * ao);
  }

  normal.needsUpdate = true;
  color.needsUpdate = true;
  return geometry;
}

const VOXEL_AO_CURVE = [1.0, 0.87, 0.76, 0.65] as const;

/**
 * Chunky voxel LOD baker for high-density crop batches (e.g. >300 identical
 * plants in Market Field / Vertical Warehouse).
 *
 * Re-voxelizes a dense multi-scale voxel plant onto a clean, crisp `gridRes`
 * voxel grid (preserving exact bounding box, silhouette, vivid fruit/flower
 * accents via chroma-weighted aggregation, per-voxel 3-neighbor corner AO,
 * and soft canopy-outward normal blending matching `enhanceFoliageGeometry`).
 */
export function buildChunkyVoxelLOD(
  source: THREE.BufferGeometry,
  gridRes = 7,
): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const color = source.getAttribute('color');
  const index = source.getIndex();
  if (!position || !color || !index) return source;
  const srcTris = index.count / 3;
  if (srcTris <= 140) return source;

  source.computeBoundingBox();
  const bb = source.boundingBox;
  if (!bb) return source;
  const sx = bb.max.x - bb.min.x;
  const sy = bb.max.y - bb.min.y;
  const sz = bb.max.z - bb.min.z;
  const maxDim = Math.max(sx, sy, sz);
  if (maxDim < 1e-6) return source;

  const step = maxDim / gridRes;
  const nx = Math.max(1, Math.min(gridRes, Math.ceil(sx / step)));
  const ny = Math.max(1, Math.min(gridRes + 2, Math.ceil(sy / step)));
  const nz = Math.max(1, Math.min(gridRes, Math.ceil(sz / step)));

  const totalCells = nx * ny * nz;
  const rSum = new Float32Array(totalCells);
  const gSum = new Float32Array(totalCells);
  const bSum = new Float32Array(totalCells);
  const wSum = new Float32Array(totalCells);

  const posArr = position.array as Float32Array;
  const colArr = color.array as Float32Array;
  const vCount = position.count;

  // Rasterize source vertices with chroma-preserving weighting so red fruit and
  // bright flowers pop cleanly instead of washing into muddy olive averages.
  for (let i = 0; i < vCount; i++) {
    const o = i * 3;
    const gx = Math.min(nx - 1, Math.max(0, Math.floor((posArr[o]! - bb.min.x) / step)));
    const gy = Math.min(ny - 1, Math.max(0, Math.floor((posArr[o + 1]! - bb.min.y) / step)));
    const gz = Math.min(nz - 1, Math.max(0, Math.floor((posArr[o + 2]! - bb.min.z) / step)));
    const idx = (gy * nz + gz) * nx + gx;
    const r = colArr[o]!;
    const g = colArr[o + 1]!;
    const b = colArr[o + 2]!;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const weight = 1.0 + sat * sat * 16.0;
    rSum[idx]! += r * weight;
    gSum[idx]! += g * weight;
    bSum[idx]! += b * weight;
    wSum[idx]! += weight;
  }

  // Emit face-culled chunky voxels with baked directional shade, 3-neighbor
  // smooth corner AO, and soft canopy-outward normal blending.
  const faceShades = [0.86, 0.86, 1.08, 0.60, 0.96, 0.77] as const;
  const outPos: number[] = [];
  const outNorm: number[] = [];
  const outCol: number[] = [];
  const outIdx: number[] = [];

  const cellFilled = (x: number, y: number, z: number): boolean => {
    if (x < 0 || x >= nx || y < 0 || y >= ny || z < 0 || z >= nz) return false;
    return wSum[(y * nz + z) * nx + x]! > 0;
  };

  const cx = (bb.min.x + bb.max.x) * 0.5;
  const cy = bb.min.y + sy * 0.42;
  const cz = (bb.min.z + bb.max.z) * 0.5;
  const invSy = sy > 1e-5 ? 1 / sy : 0;

  const cornerAos = [1, 1, 1, 1];
  const nCoord = [0, 0, 0];

  for (let y = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++) {
        const idx = (y * nz + z) * nx + x;
        const weight = wSum[idx]!;
        if (weight <= 0) continue;
        // Source colors already had average face shade (~0.83) and hero AO baked in;
        // normalize gently before applying per-face shade + voxel corner AO so
        // LOD brightness matches hero templates seamlessly across swaps.
        const inv = 1.15 / weight;
        const baseR = Math.min(1, rSum[idx]! * inv);
        const baseG = Math.min(1, gSum[idx]! * inv);
        const baseB = Math.min(1, bSum[idx]! * inv);

        for (let face = 0; face < 6; face++) {
          const dir = FACE_DIRS[face]!;
          const ox = x + dir[0];
          const oy = y + dir[1];
          const oz = z + dir[2];
          if (cellFilled(ox, oy, oz)) continue;
          if (face === 3 && y === 0) continue; // bottom of plant rests on soil

          const plane = FACE_PLANES[face]!;
          const shade = faceShades[face]!;
          const baseVert = outPos.length / 3;
          const coords = [x, y, z];
          const sliceCoord = coords[plane.axis]! + (plane.sign > 0 ? 1 : 0);
          const p = [0, 0, 0];

          for (let q = 0; q < 4; q++) {
            const [qu, qv] = plane.quad[q]!;
            p[plane.axis] = sliceCoord;
            p[plane.uAxis] = coords[plane.uAxis]! + qu;
            p[plane.vAxis] = coords[plane.vAxis]! + qv;

            // Classic 3-neighbor Minecraft voxel corner AO in the outward plane.
            const su = qu === 0 ? -1 : 1;
            const sv = qv === 0 ? -1 : 1;
            nCoord[0] = ox; nCoord[1] = oy; nCoord[2] = oz;
            nCoord[plane.uAxis] = nCoord[plane.uAxis]! + su;
            const side1 = cellFilled(nCoord[0]!, nCoord[1]!, nCoord[2]!);
            nCoord[plane.uAxis] = nCoord[plane.uAxis]! - su;
            nCoord[plane.vAxis] = nCoord[plane.vAxis]! + sv;
            const side2 = cellFilled(nCoord[0]!, nCoord[1]!, nCoord[2]!);
            nCoord[plane.uAxis] = nCoord[plane.uAxis]! + su;
            const diag = cellFilled(nCoord[0]!, nCoord[1]!, nCoord[2]!);
            const occ = side1 && side2 ? 3 : (side1 ? 1 : 0) + (side2 ? 1 : 0) + (diag ? 1 : 0);
            const cornerAo = VOXEL_AO_CURVE[occ]!;
            cornerAos[q] = cornerAo;

            const vx = bb.min.x + p[0]! * step;
            const vy = bb.min.y + p[1]! * step;
            const vz = bb.min.z + p[2]! * step;
            outPos.push(vx, vy, vz);

            // Soft outward canopy normal blending (matches hero foliage wrap)
            const dx = vx - cx;
            const dy = vy - cy;
            const dz = vz - cz;
            const dLen = Math.hypot(dx, dy, dz);
            if (dLen > 1e-5) {
              const bnx = plane.nx * 0.70 + (dx / dLen) * 0.30;
              const bny = plane.ny * 0.70 + (dy / dLen) * 0.30;
              const bnz = plane.nz * 0.70 + (dz / dLen) * 0.30;
              const nLen = Math.hypot(bnx, bny, bnz);
              outNorm.push(bnx / nLen, bny / nLen, bnz / nLen);
            } else {
              outNorm.push(plane.nx, plane.ny, plane.nz);
            }

            const hLift = 0.93 + Math.max(0, Math.min(1, (vy - bb.min.y) * invSy)) * 0.11;
            const factor = shade * cornerAo * hLift;
            outCol.push(
              Math.min(1, baseR * factor),
              Math.min(1, baseG * factor),
              Math.min(1, baseB * factor),
            );
          }

          // Flip quad diagonal when opposing AO corners disagree to avoid
          // interpolation anisotropy creases.
          if (cornerAos[0]! + cornerAos[2]! < cornerAos[1]! + cornerAos[3]!) {
            outIdx.push(baseVert, baseVert + 1, baseVert + 3, baseVert + 1, baseVert + 2, baseVert + 3);
          } else {
            outIdx.push(baseVert, baseVert + 1, baseVert + 2, baseVert, baseVert + 2, baseVert + 3);
          }
        }
      }
    }
  }

  if (outIdx.length === 0 || outIdx.length >= index.count) return source;

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(outCol, 3));
  out.setIndex(outIdx);
  out.computeBoundingBox();
  return out;
}
