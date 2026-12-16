# RFC: Nested Proportionate Structure Portals & Live 3D Studio Edit Mode

**Status:** Active Implementation (Slices 01 & 02)  
**Branch:** `feat/photoreal-world3d`  
**Date:** 2026-12-15

## 1. Problem Statement

Following the photoreal PBR World3D overhaul (`src/three/real*.ts`), outdoor fields render realistic architectural structures (`greenhouse`, `polytunnel`, `cold-frame`, `grow-tent`, `shed`, `barn`), and `SitePlan` already models nine enclosed growing-world archetypes. However, two major gaps remain:

1. **Structures are non-enterable props:** Painted buildings on an outdoor plot cannot be hovered, selected, or entered into a proportionate interior `Environment` matching their exact `widthM × heightM` footprint.
2. **3D editing is constrained to flat-plane painting with modal camera navigation:** `use3DEditor.ts` raycasts only against a single horizontal plane (`y = elevationM`), `Walk`/`Fly` lock the pointer and block editing, and there is no full-bleed 3D edit overlay for moving, rotating, or parametrically resizing structures and equipment directly in the 3D scene.

## 2. Architectural Invariants (Non-Negotiable)

- **Single mutation seam:** Every spatial edit (move, rotate, resize, portal creation/sync) MUST flow through `src/components/designer/usePlanEditor.ts` with atomic undo/redo snapshots and debounced autosave.
- **Additive, backward-compatible schema:** New fields (`parentEnvironmentId`, `parentAnchor`) are strictly optional on `Environment` and `CreateEnvironmentInput` so existing `ff-pro:v1` localStorage stores and `restApi.ts` stay 100% compatible.
- **Preserve `src/creative/**` and all existing test contracts:** Zero edits to creative voxel showcase assets or existing test assertions (`structures.test.ts`, `shell.test.ts`, `flight.test.ts`, `cameraFrame.test.ts`, `ground.test.ts`, `environmentPhysics.test.ts`).
- **GPU & bundle hygiene:** Every 3D highlight cage, gizmo, and X-Ray outline uses bounded reusable geometry disposed cleanly on unmount; `World3D` remains a lazy chunk.

## 3. Slice 01 — Clickable Proportionate Structure Portals

### Data Model (`src/types/index.ts`, `src/lib/environment-model.ts`)
- Add `EnvironmentParentAnchor { slug, xM, yM, widthM, heightM, regionKey }`.
- Add optional `parentEnvironmentId?: string` and `parentAnchor?: EnvironmentParentAnchor` to `Environment` and `CreateEnvironmentInput`.
- Preserve both in `normalizeEnvironment()` and `makeEnvironment()`.

### Portal Resolution (`src/lib/structurePortals.ts`)
- Deterministic 4-connected BFS (matching `src/three/structures.ts`) extracts enterable structures (`greenhouse` → `greenhouse-glass`, `polytunnel` → `hoophouse`, `cold-frame` → `cold-frame`, `grow-tent` → `grow-tent`, `shed` → `grow-room`, `barn` → `warehouse-vertical`).
- Entering a structure binds an existing child `Environment` (syncing dimensions if resized on the parent plot) or creates a new proportionate child `Environment` whose `widthM × heightM` matches the structure's exterior footprint 1:1.
- `resolveEnvironmentAncestry()` builds a cycle-safe breadcrumb trail for nested worlds (`Parent Field › Greenhouse › ...`) and `Backspace` / Exit button returns to the parent environment.

### 3D Interaction & X-Ray Cutaway (`src/three/portalTransition.ts`, `src/three/shells/common.ts`)
- 3D bounding-box raycasting highlights hovered enterable buildings with a clean architectural wireframe + ground perimeter frame and displays an actionable telemetry pill.
- Double-clicking an enterable building (or pressing `E` / clicking **Enter**) plays a smooth cubic-eased camera dive toward the building doorway (skipped under `prefers-reduced-motion`) before activating the child environment.
- `updateShellCutaway()` gains an additive `options?: { forceRoofOpen?: boolean }` flag; pressing `X` toggles X-Ray Roof Cutaway (hiding enclosed shell roofs from inside, and showing glowing portal interior footprints on outdoor plots).

## 4. Slice 02 — Hybrid Free-Maneuver + Live 3D World Edit Mode ("Studio Mode")

### Hybrid Free-Maneuver Navigation (`src/three/studioNav.ts`)
- Engages without pointer lock: **WASD** glides horizontally relative to camera yaw, **Q/E** adjusts camera elevation smoothly, **Shift** sprints, and movement speed auto-scales with camera height (`1.8–16 m/s`).
- Right-drag orbits/looks via `CameraControls` while the pointer remains completely live for 3D selection, painting, and gizmo dragging; bounds clamp cleanly inside `worldNavBounds`.

### True 3D Surface Picking (`src/three/spatialEditor.ts`)
- Replaces flat-plane-only raycasting with prioritized 3D ray picking:
  1. Elevated `GrowingSpaceLevel` decks (racks, benches, hydro channels) at their physical `elevationM` — allowing direct 3D shelf selection/painting.
  2. Movable structure & equipment 3D bounding volumes (`plan.ground` regions and `environment.instances`).
  3. Ground / active-level floor plane fallback.

### Live 3D Manipulation & Studio Overlay (`src/lib/spatialMutations.ts`, `src/three/studioGizmo.ts`, `src/components/world/StudioEditOverlay.tsx`)
- Full-bleed **3D Edit / Studio Mode** (`Tab` or World3D toolbar toggle) hides the cramped 2D side rail and opens a translucent floating tool dock, inline crop/asset picker, and contextual selection action bar.
- Selecting any structure or equipment piece renders a 3D transform cage with 4 edge-resize handles (`N/S/E/W`) and center drag-to-move ghost snapping cleanly to `cellM` (0.25 m) cells.
- All moves, 90° rotations, and parametric resizes commit through `usePlanEditor` as atomic undoable snapshots, sync any linked child portal's `parentAnchor` & proportionate dimensions, and surface live `auditEnvironmentGeometry` collision/clearance readiness.

## 5. Verification Plan

1. Unit tests: `structurePortals.test.ts`, `spatialMutations.test.ts`, `portalTransition.test.ts`, `studioNav.test.ts`, `spatialEditor.test.ts`, `studioGizmo.test.ts` + full `npm test`.
2. Static gates: `npm run typecheck`, `npm run build`, `npm run check:private`.
3. Independent code review via linked validator pane (`t9q`) covering GPU disposal, mutation seam integrity, and edge cases.
4. Real WebGL headless Chrome CDP verification of World3D load, portal interaction, X-Ray toggle, and Studio Edit Mode overlay with zero console errors.
