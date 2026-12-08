/**
 * Shell spec + shared parametric helpers used by every shell maker
 * (split out of the former monolithic shells.ts — see shells/index.ts).
 */
export interface ShellSpec {
  /** plan canvas width in meters (X extent). */
  widthM: number;
  /** plan canvas depth in meters (Z extent). */
  depthM: number;
  /**
   * Optional saved usable interior height in meters
   * (environment.layout.usableHeightM). When finite and positive, each
   * maker's principal interior height follows it (1 voxel = 10 cm), clamped
   * to a safe minimum so tiny layouts still build; fixed construction
   * details keep their footprint-proportional scale. When absent, makers
   * keep today's default construction heights exactly.
   */
  heightM?: number;
}

/**
 * Saved usable height → interior height in voxels (1 voxel = 10 cm), or
 * null when the spec carries no usable height (or a non-finite /
 * non-positive one, which keeps the default behavior). Clamped to `minV` —
 * the maker's existing safe minimum — so tiny layouts still build.
 */
export function explicitHeightVoxels(spec: ShellSpec, minV: number): number | null {
  const h = spec.heightM;
  if (h === undefined || !Number.isFinite(h) || h <= 0) return null;
  return Math.max(minV, Math.round(h * 10));
}

/**
 * Spec → voxel extents + proportional scale. Clamped to 5 voxels (0.5 m) so
 * small setup footprints render at their requested size, not at a 2 m
 * minimum. `scale` = min(1, minDim / 20) shrinks fixed construction heights
 * on small canvases while leaving normal (≥ 2 m) sizes untouched.
 */
export function shellVoxels(spec: ShellSpec): { wV: number; dV: number; scale: number } {
  const wV = Math.max(5, Math.round(spec.widthM * 10));
  const dV = Math.max(5, Math.round(spec.depthM * 10));
  const scale = Math.min(1, Math.min(wV, dV) / 20);
  return { wV, dV, scale };
}

/**
 * Even block layout across [-half, half]: `n = round(span/step)` blocks,
 * evenly spaced so the last block edge lands on the boundary whatever the
 * canvas size. Step-aligned spans reproduce the legacy `i*step` centers
 * exactly, so ≥ 2 m canvases keep their previous geometry; only small odd
 * footprints (5-voxel minimum) get reflowed instead of poking a block past
 * the requested footprint.
 */
export function spanBlocks(
  half: number,
  step: number,
): { n: number; sp: number; at: (i: number) => number } {
  const n = Math.max(1, Math.round((half * 2) / step));
  const sp = (half * 2) / n;
  return { n, sp, at: (i: number): number => -half + (i + 0.5) * sp };
}

/**
 * Even row layout across [0, h] — the vertical counterpart of spanBlocks for
 * heights that rise from the ground plane (walls, skirts): `n = round(h/step)`
 * rows, `sp = h/n`, centers at (i+0.5)*sp, so the top row's edge lands on `h`.
 * Rows must NEVER be laid with a spanBlocks(h, step) count — that models a
 * [-h, +h] span (2h rows) and doubles the shell height.
 */
export function riseBlocks(h: number, step: number): { n: number; sp: number } {
  const n = Math.max(1, Math.round(h / step));
  return { n, sp: h / n };
}
