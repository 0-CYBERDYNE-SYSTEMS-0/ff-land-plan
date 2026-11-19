/**
 * Interior equipment builders for the environments lane — barrel re-exporting
 * the per-family maker files (split from the former monolithic interior.ts
 * for per-piece craft ownership).
 *
 * Shared construction language (see ../kit.ts): benches, flood tables, rack
 * rows, DWC rafts, fish tanks, NFT benches, ducting, climate and control
 * boxes — sized from quality/RESEARCH-CEA-ENVIRONMENTS.md Part B. Every
 * maker returns a fresh THREE.Object3D centered at the origin in XZ with
 * the ground plane at y = 0 (1 voxel = 10 cm), built from seeded rng +
 * PALETTE-derived tones + merged voxel geometry. No lights, no caches, no
 * InstancedMesh; glow reads via unlit basic-material vertex colors.
 *
 * File layout (per-piece ownership):
 * - ./benches   makeBench, makeFloodTable, makeNftBench, makeDwcRaft
 * - ./racks     makeRackRow (+ RackOpts), makeWireShelf
 * - ./tanks     makeFishTank, makeSwirlFilter, makeDosingBarrels,
 *               makeStorageTank, makeCo2Tank
 * - ./climate   makeDuctRun, makeDehumidifier, makeControllerPanel,
 *               makeFabricPot
 * - ./ground    FloorStyle, makeFloorPlate, makeTapeLines
 */
export { makeBench, makeFloodTable, makeNftBench, makeDwcRaft } from './benches';
export { makeRackRow, type RackOpts, makeWireShelf } from './racks';
export { makeFishTank, makeSwirlFilter, makeDosingBarrels, makeStorageTank, makeCo2Tank } from './tanks';
export { makeDuctRun, makeDehumidifier, makeControllerPanel, makeFabricPot } from './climate';
export { makeFloorPlate, makeTapeLines, type FloorStyle } from './ground';
