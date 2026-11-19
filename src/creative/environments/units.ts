/**
 * Lane U — Environment Units: one showcaseable cell per shell maker and per
 * interior equipment maker, so the craft-overhaul critics can judge each
 * piece in isolation (and in `view=plan`) instead of only inside a composed
 * diorama. NOT part of lane E's `entries` — the diorama composition tests
 * iterate those, and these units are a judging harness only.
 *
 * Footprints/sizes mirror the diorama compose() calls and shells.test.ts
 * `typical` specs. Deterministic: same makers, same seeds.
 */
import * as THREE from 'three';
import { group } from '@/creative/voxel';
import type { AssetEntry } from '@/creative/registry-types';
import {
  makeGreenhouseShell, makeHoophouseShell, makeColdFrameShell, makeTentShell,
  makeIndoorShell, makeWarehouseShell, makeContainerShell,
} from './shells';
import {
  makeBench, makeFloodTable, makeNftBench, makeDwcRaft,
  makeRackRow, makeWireShelf,
  makeFishTank, makeSwirlFilter, makeDosingBarrels, makeStorageTank, makeCo2Tank,
  makeDuctRun, makeDehumidifier, makeControllerPanel, makeFabricPot,
  makeFloorPlate, makeTapeLines,
} from './interior';

/** Four floor styles side by side so one cell shows the whole plate family. */
function unitFloorStyles(): THREE.Object3D {
  return group([
    makeFloorPlate({ wM: 2.4, dM: 2, style: 'soil' }),
    (() => { const o = makeFloorPlate({ wM: 2.4, dM: 2, style: 'concrete' }); o.position.x = 26; return o; })(),
    (() => { const o = makeFloorPlate({ wM: 2.4, dM: 2, style: 'gravel' }); o.position.x = -26; return o; })(),
    (() => { const o = makeFloorPlate({ wM: 2.4, dM: 2, style: 'mylar' }); o.position.z = 22; return o; })(),
  ]);
}

export const unitEntries: AssetEntry[] = [
  // shells (typical diorama footprints)
  { id: 'unit-shell-greenhouse', label: 'Shell — Glass Greenhouse (4.2×6.4)', make: () => makeGreenhouseShell({ widthM: 4.2, depthM: 6.4 }) },
  { id: 'unit-shell-hoophouse', label: 'Shell — Hoophouse (4.2×7)', make: () => makeHoophouseShell({ widthM: 4.2, depthM: 7 }) },
  { id: 'unit-shell-coldframe', label: 'Shell — Cold Frame (2×1.5)', make: () => makeColdFrameShell({ widthM: 2, depthM: 1.5 }) },
  { id: 'unit-shell-tent', label: 'Shell — Grow Tent (2.8×2.8)', make: () => makeTentShell({ widthM: 2.8, depthM: 2.8 }) },
  { id: 'unit-shell-indoor', label: 'Shell — Indoor Room (4×4)', make: () => makeIndoorShell({ widthM: 4, depthM: 4 }) },
  { id: 'unit-shell-warehouse', label: 'Shell — Warehouse Hall (6×8)', make: () => makeWarehouseShell({ widthM: 6, depthM: 8 }) },
  { id: 'unit-shell-container', label: 'Shell — Container ISO (6.4×2.4)', make: () => makeContainerShell({ widthM: 6.4, depthM: 2.4 }) },
  // growing surfaces
  { id: 'unit-bench', label: 'Unit — Cedar Bench 3.4 m', make: () => makeBench({ wM: 3.4 }) },
  { id: 'unit-flood-table', label: 'Unit — Flood Table 2.5 m', make: () => makeFloodTable({ wM: 2.5 }) },
  { id: 'unit-nft-bench', label: 'Unit — NFT Gully Bench 3.6 m', make: () => makeNftBench({ wM: 3.6, rows: 3 }) },
  { id: 'unit-dwc-raft', label: 'Unit — DWC Raft Pond', make: () => makeDwcRaft({ wM: 2.8, dM: 1.5 }) },
  // racks + shelves
  { id: 'unit-rack-row', label: 'Unit — Rack Row (warm, 4 tiers)', make: () => makeRackRow({ wM: 5.2, tiers: 4, glow: 'warm' }) },
  { id: 'unit-rack-row-pink', label: 'Unit — Rack Row (pink, 4 tiers)', make: () => makeRackRow({ wM: 5.2, tiers: 4, glow: 'pink' }) },
  { id: 'unit-wire-shelf', label: 'Unit — Wire Grow Shelf', make: () => makeWireShelf() },
  // vessels
  { id: 'unit-fish-tank', label: 'Unit — Fish Tank 1.2 m', make: () => makeFishTank({ diaM: 1.2 }) },
  { id: 'unit-swirl-filter', label: 'Unit — Swirl Separator', make: () => makeSwirlFilter() },
  { id: 'unit-dosing-barrels', label: 'Unit — Dosing Barrels ×2', make: () => makeDosingBarrels({ count: 2 }) },
  { id: 'unit-storage-tank', label: 'Unit — Water Storage Tank', make: () => makeStorageTank() },
  { id: 'unit-co2-tank', label: 'Unit — CO2 Tank', make: () => makeCo2Tank() },
  // climate + utility
  { id: 'unit-duct-run', label: 'Unit — Flex Duct Run 3 m', make: () => makeDuctRun({ wM: 3 }) },
  { id: 'unit-dehumidifier', label: 'Unit — Dehumidifier', make: () => makeDehumidifier() },
  { id: 'unit-controller-panel', label: 'Unit — Controller Panel', make: () => makeControllerPanel() },
  { id: 'unit-fabric-pot', label: 'Unit — Fabric Pots', make: () => {
    const g = group([makeFabricPot({ size: 1.1 }), (() => { const o = makeFabricPot({ size: 0.85 }); o.position.x = 6.5; return o; })()]);
    return g;
  } },
  // ground dressing
  { id: 'unit-floor-styles', label: 'Unit — Floor Plates (soil/concrete/gravel/mylar)', make: unitFloorStyles },
  { id: 'unit-tape-lines', label: 'Unit — Aisle Tape 4×3 m', make: () => makeTapeLines({ wM: 4, dM: 3 }) },
];
