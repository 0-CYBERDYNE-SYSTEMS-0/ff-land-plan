/**
 * Parametric environment shells — barrel re-exporting the per-family makers.
 *
 * One maker per enclosed growing-world shell type. Meters in (1 voxel = 10 cm
 * internally), centered at origin in XZ, ground plane y = 0. Dollhouse
 * discipline: the default camera looks from the +X/+Z corner, so the FAR
 * walls (-X, -Z) carry the material and the near faces are glass, open or
 * omitted. Greenhouse + hoophouse get translucent glazing roofs; cold frames
 * get a shallow glazed lid; tent / indoor / warehouse / container stay
 * open-topped (the warehouse reads "hall" via 4 m far walls + truss beams —
 * never a solid ceiling).
 *
 * Ownership: every call returns freshly built meshes (no cached templates, no
 * InstancedMesh) because the runtime disposeShell() traverses and disposes
 * everything. Voxel budget ≤ ~25k per shell — large planes use scaled blocks
 * (s 2–4), full-res s=1 only for signature details. No lights: glow reads via
 * unlit MeshBasicMaterial vertex colors. Deterministic seeds throughout.
 *
 * Small canvases: the growing-world setup accepts footprints down to 0.5 m
 * (5 voxels). shellVoxels() clamps to 5 (not 20) and derives a `scale`
 * factor so fixed construction heights shrink proportionally — a 0.5 m tent
 * is 0.5 m tall, not a 2 m tent on a 0.5 m floor. At ≥ 2 m footprints scale
 * is 1 and every maker matches the previous behaviour exactly.
 *
 * File layout (per-piece ownership for the craft-overhaul fan-out):
 * - ./spec        ShellSpec + shared parametric helpers
 * - ./glasshouse  makeGreenhouseShell
 * - ./tunnels     makeHoophouseShell + makeColdFrameShell
 * - ./enclosed    makeTentShell + makeIndoorShell
 * - ./industrial  makeWarehouseShell + makeContainerShell
 */
export type { ShellSpec } from './spec';
export { makeGreenhouseShell } from './glasshouse';
export { makeHoophouseShell, makeColdFrameShell } from './tunnels';
export { makeTentShell, makeIndoorShell } from './enclosed';
export { makeWarehouseShell, makeContainerShell } from './industrial';
