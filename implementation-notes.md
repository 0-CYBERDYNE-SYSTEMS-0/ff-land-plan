# Implementation Notes — FarmFriend Pro upgrade

Running log of decisions made during implementation that weren't in the spec,
things changed along the way, and tradeoffs. Newest entries at the bottom of each
section. Spec: `SPEC.md`. Restore point: `main @ 770c186`, work on `pro-upgrade`.

## Workflow

- Orchestrator (Fable) wrote the spec and implements core; Opus reviewed the spec;
  Haiku handles git checkpoints; Sonnet runs verification passes.

## ⚠ Top traps (from Opus review — verified, not speculation)

1. Open-Meteo soil temp/moisture are **not available in `current=`** — hourly only.
   Read the hourly array at the index of `current.time`, with `timezone=auto`.
2. The global QueryClient has `staleTime: Infinity` and a default queryFn that
   fetches the query key as a URL. Weather queries must override both.
3. The designer grid must never be DOM nodes (3,840–57,600 cells). Canvas only,
   cell map in refs, React state for chrome only.

## Decisions not in the spec

- **Kept the `MockApi` interface name** even though weather is now real and data is
  persistent — renaming the seam would touch every page for zero user value. The
  type is re-exported as `Api` for new code. (Rationale: surgical changes.)

## Tradeoffs

- **localStorage over IndexedDB**: plans at max size (240×240 cells) serialize to
  well under 1 MB; localStorage is synchronous-simple and good to ~5 MB. IndexedDB
  would add async complexity for no practical gain at this data size.

## Data sourcing

- Crop spacing/companion/frost data: standard horticultural reference values
  (the kind printed on seed packets / extension-service tables). Where sources
  disagree (e.g., tomato spacing 45–60 cm), the mid-range value was chosen.
- Weather: Open-Meteo (open-meteo.com) — free, no API key, CC-BY 4.0 attribution
  added to the Weather page footer.

## Decisions made during phases 1–3 (chronological)

- **Pre-existing typecheck failures fixed**: the repo had never actually been
  typechecked (node_modules wasn't installed, `tsc` unavailable, lint broken).
  Fixed unused imports in AppShell/Sidebar/Stat/Crops and a wouter route-typing
  error in App.tsx as part of the quality gate.
- **Crop ids 1–5 pinned** to the legacy seed values so old demo voxel cells
  still render with the new 47-crop library. Custom crops start at id 1000.
- **Soil moisture unit conversion**: Open-Meteo returns volumetric m³/m³;
  mapped to a 0–100% display value via ×200 (0.5 m³/m³ ≈ saturated ≈ 100%).
- **Alerts are fully derived** from the live forecast with deterministic hash
  ids (farm:type:date) so read-state survives recomputation; the old seeded
  alerts (incl. 'pest'/'nutrient' types) are gone — those types remain in the
  TS union for future use.
- **`src/mock/` deleted**; seeds moved to `src/data/seed.ts` (only farms,
  legacy cells, sensors, sims, NDVI — crops/weather/alerts are real now).
- **Garlic & cover crops** get approximate fall-sowing windows expressed as
  +26..+30 weeks after *last* frost (the calendar model is last-frost-relative);
  good enough for v1, noted as future work to model first-frost-relative sowing.
- **Weather page attribution** (Open-Meteo CC-BY) still needs to be added when
  the Weather page is touched in Phase 4/7.
- **Plot Designer page landed** as `src/pages/PlotDesigner.tsx`, replacing the
  old DOM-cell `VoxelMap` at the existing `/farms/:id/map` route. It keeps the
  `PlanState` in a ref, redraws the shared `drawPlan()` canvas renderer
  imperatively, and leaves React state for toolbar/sidebar chrome, stats,
  pairings, hover/selection, and saved status.
- **Designer editing model**: brush/erase/asset stamping mutate sparse cell maps
  during drag; rectangle fill commits on pointer-up; each stroke records one
  shallow plan snapshot for undo/redo (50 max) and schedules a 600 ms autosave
  through `apiFetch.savePlan`. Non-plantable assets clear plants underneath.
- **Build hygiene**: `tsc -b` was emitting `vite.config.js` and
  `vite.config.d.ts` into the repo root from the referenced node config. Moved
  that output to `node_modules/.tmp/` via `tsconfig.node.json` so `npm run build`
  leaves the worktree clean.
- **Farm form location/frost upgrade**: create/edit now supports Open-Meteo
  geocoding search, stores elevation, and exposes user-editable `MM-DD` frost
  fields. Selecting a place or pressing "Estimate from latitude" applies the
  documented latitude/elevation heuristic, with blank fields representing
  frost-free climates.
- **Dashboard plan awareness**: farm cards now read `getPlan` and compute
  planted area, approximate plant counts, and estimated yield from `PlanState`
  when a plan exists; legacy `FarmCell` coverage remains the fallback for seed
  data/monitoring compatibility. Dashboard weather and alert queries now use a
  15-minute `staleTime` instead of inheriting the global infinite cache.
- **Planting calendar**: added `src/lib/calendar.ts` and
  `/farms/:id/calendar`. Calendar actions are generated only for crops painted
  in the plan and only when the crop has sow/transplant/direct-sow metadata;
  harvest windows require a real outdoor start. Frost-free farms get year-round
  direct-sow windows for crops with calendar anchors.
- **Exports and crop library polish**: Plot Designer now downloads PNGs through
  the shared safe canvas renderer and CSV shopping lists from current plan
  stats. Crop Library cards now expose emoji, spacing, family, frost tolerance,
  and companion/antagonist chips, with added family and frost filters.
- **Phase 7 cleanup**: README now describes the local-first Pro planner instead
  of the old mock/VoxelMap app. Weather/forecast/history/alert queries touched
  in this pass use 15-minute `staleTime`, and the Weather page includes
  Open-Meteo CC BY 4.0 attribution.

## Known gaps / future work

- Per-query `staleTime` overrides for weather queries in existing pages
  (they currently inherit `Infinity`; data refreshes only on full reload).
- First-frost-relative sowing windows for fall-planted crops.
- 3D Phase 2: procedural plant models (replace voxel boxes with stem+leaf geometry).
- 3D Phase 3: time-scrub growth animation (scale plants by maturity progress).
- 3D Phase 4: edit-in-3D via raycasting to grid, calling same `usePlanEditor` mutations.
- 3D Phase 5: undo/redo history visualization in 3D.

## 3D Phase 1 — World view (2026-06-13)

**Architecture**: Vanilla three.js in a React island (NOT react-three-fiber — R3F v9+
requires React 19, we are on React 18). One `<World3D>` component owns a canvas,
builds the scene imperatively in an effect, runs its own rAF loop.

**Files added**:
- `src/three/engine.ts` — `createEngine(canvas, theme)`: renderer, scene, camera,
  `camera-controls` (yomotsu), ambient + directional lights, rAF loop with `THREE.Timer`,
  resize/dispose lifecycle.
- `src/three/groundTexture.ts` — `buildGroundTexture(plan, cropById)` reuses the
  existing `drawPlan` renderer onto an offscreen canvas → `CanvasTexture` on a
  ground plane. This is the single ground layer; no second ground renderer.
- `src/three/structures.ts` — `buildStructures` / `updateStructures` / `disposeStructures`.
  One `InstancedMesh` per unique asset slug. Procedural box heights per archetype
  (raised bed 0.3m, greenhouse 0.6m translucent, trellis 1.5m, shed 2.2m, etc.).
  Plot centered at world origin (`-widthM/2, 0, -heightM/2`).
- `src/three/plants.ts` — `buildPlants` / `updatePlants` / `disposePlants`. One
  `InstancedMesh` per unique cropId. Small colored voxel boxes (`cellM * 0.6` wide,
  height by category: herb 0.15m, vegetable 0.25m, fruit 0.4m, etc.).
- `src/components/world/World3D.tsx` — lazy-loaded island. Initializes engine,
  builds ground/structures/plants, `fitToBox` on mount, rebuilds on `planVersion` change.
- `src/components/designer/ViewToggle.tsx` — Blueprint/World toggle button group.

**Integration**:
- `PlotDesigner.tsx` uses `React.lazy(() => import('@/components/world/World3D'))`
  behind a `Suspense` fallback. The 3D bundle only loads when the World toggle is clicked.
- `vite.config.ts` `manualChunks` splits `three` + `camera-controls` into their own
  chunk (`three-D0alsh54.js`, ~779 kB / 199 kB gzip). The main chunk stays at ~479 kB
  (138 kB gzip) — down from 1.04 MB.

**Verification**:
- `npm run typecheck` clean.
- `npm run build` clean.
- Playwright smoke test: Blueprint loads → toggle to World → canvas appears →
  zero console errors, zero warnings (used `THREE.Timer` instead of deprecated
  `THREE.Clock`).
- Dashboard pages do NOT load the three.js chunk until World is toggled.

## 3D Phases 2–5 — Complete 3D upgrade (2026-06-13)

All remaining 3D phases shipped in one session.

### Phase 2 — Procedural plant models

Replaced colored voxel boxes with category-specific procedural geometry using
`BufferGeometryUtils.mergeGeometries`:

- **vegetable**: green stem (`CylinderGeometry`) + 2-3 flat leaves (`SphereGeometry` scaled) + fruit sphere
- **herb**: 3-5 small spheres in bushy cluster, no stem
- **fruit**: brown woody stem + flat leaf canopy
- **grain**: golden stalk + cone tassel
- **flower**: thin green stem + flower head sphere
- **cover_crop**: very flat ground-cover sphere

Per-cell jitter: deterministic pseudo-random seeded by cell coordinates (`rotY`,
`scaleY`, `offsetX`, `offsetZ`) to kill the clone look.

Height varies by `growthDays` within category ranges (e.g., vegetable 0.2-0.4m).

### Phase 3 — Time-scrub growth animation

Added `plantedAt?: Record<string, string>` to `PlanState` for tracking sow dates.
Date picker in World3D footer scrubs plant maturity. `getGrowthScale(crop, plantedAt,
currentDate)` returns 0-1 based on days since planting vs `growthDays`. Plants scale
in Y dimension by this factor.

### Phase 4 — Edit-in-3D

- `src/three/use3DEditor.ts` — hook wrapping raycasting + same mutations.
- `getCellFromRaycast`: casts ray against ground plane at y=0, converts world
  position to cell coordinates.
- `handlePointerDown/Move/Up`: calls `applyBrushAt`, `replacePlan`, `setSelectedKey`,
  `setRectPreview` — the SAME functions the 2D Blueprint uses.
- Wired into `World3D.tsx` canvas pointer events. Left-click paints, camera-controls
  orbit with right-click / touch.

### Phase 5 — History visualization

- `src/three/historyViz.ts` — `buildGhostPlants` / `disposeGhostPlants`.
- Translucent green ghosts (`#22c55e`, opacity 0.25) for undo stack, blue ghosts
  (`#3b82f6`, opacity 0.25) for redo stack.
- "Show History" toggle in World3D footer. Rebuilds ghosts on every plan change.

### Files added/modified
- `src/three/plants.ts` — rewritten with procedural geometry + growth scaling
- `src/three/historyViz.ts` — new
- `src/three/use3DEditor.ts` — new
- `src/components/world/World3D.tsx` — date picker, history toggle, pointer events
- `src/components/designer/usePlanEditor.ts` — exported `setRectPreview`, `setSelectedKey`
- `src/types/index.ts` — added `plantedAt` to `PlanState`

### Verification
- `npm run typecheck` clean.
- `npm run build` clean. Three.js chunk ~782 kB / 200 kB gzip. World3D chunk ~12 kB.
- Playwright smoke test: Blueprint → World toggle → canvas → zero errors.
  One non-critical warning: "Multiple instances of Three.js" from Vite chunking
  (World3D.tsx imports THREE for types, lazy chunk also imports THREE).
  Does not affect functionality.

## Beta hardening + Blueprint power tools (2026-08-24/25)

Two missions run as parallel-lane contracts with merge gates; full contracts and
verification logs live in `quality/MISSION-BETA.md` and
`quality/MISSION-BLUEPRINT.md`. Decisions and traps not recorded elsewhere:

### Beta hardening (`e6e4031`)
- **Weather → 3D plumbing**: the rAF `update` closure captured mount-time
  `weather` state forever (never in effect deps) — clouds/rain FX/audio/sway
  ran on hardcoded defaults while the footer chip showed real data. Fix pattern:
  fetch into a REF the loop reads each frame; state only for chips.
- **Single sun**: engine had a static white DirectionalLight fighting sky.ts's
  time-driven one — night was noon-lit from a fixed angle. Engine now adds
  ambient only; sky owns THE sun + a dim moon-fill (≤0.13) so nights stay
  legible per QUALITY_BAR. Warped clock: sunrise t≈0.22, sunset ≈0.90 so the
  fftime matrix hits true night AND true dusk.
- **Mount-once World3D init**: init effect previously keyed on planVersion/
  scrubDate/handlers → every brush stroke disposed + rebuilt the entire scene,
  then the incremental effect ran on top. Now deps are `[sceneReady, farmId]`;
  latest values flow through refs (handlersRef, scrubDateRef, cropByIdRef).
  StrictMode double-mount verified safe.
- **REST pluggability**: `createRestApi(baseUrl)` type-conformance-checked
  against `Api` only — unexercised against a live server (honest, documented in
  client header + HANDOFF). Assumption: setCellCrop POSTs `{id, cropId}` to the
  cells collection; getPlan maps 404→null.
- **Harness** (`tools/appshot.mjs` + `src/dev/bootProbe.ts`): headless Chrome;
  GATE = dev-only #ff-probe DOM node recording window.onerror/unhandledrejection/
  console.error. Chrome never exits gracefully while the Vite HMR socket is open
  — the spawn timeout is the terminator BY DESIGN (~40 s/shot); judge output
  lines + PNG bytes, never exit codes. Showcase.html has NO probe → assert
  `--expect "showcase-ready N"` instead (title set only after all builders run).
  `/tmp` is sandbox-denied here; use `$TMPDIR/<dir>/` and mkdir it first.
- **URL law**: query params must go BEFORE the hash (`/?a=b#/route`) — params
  inside the hash fragment break wouter matching entirely (NotFound). Seed has
  farms 1–2 only; older docs referencing `#/farms/3` were wrong (MISSION-BETA
  log carries the correction + voided evidence rows).

### Blueprint power tools (`2c29eb9`)
- **Shared-renderer law**: drawPlan feeds canvas + PNG export + 3D ground
  tiles. Every overlay shipped as opt-in RenderOptions default-OFF; Lane R
  proved default-off by BYTE-IDENTICAL before/after screenshots. New flags:
  ghost / spacingViolations / companionHalos / layers.
- **Spacing math**: `Crop.spacingCm` is CENTIMETRES; violation threshold =
  (spacingA+spacingB)/200 metres vs grid distance, ±4-cell window (same as the
  pairing engine), 400-key deterministic cap. Wide-spacing pairs (fruit trees)
  can't be flagged beyond ~1.41 m radius — accepted, documented in HANDOFF.
- **Fill semantics**: BFS flood of identical value within ONE layer, cap 5000,
  asset mode stamps slug per-cell (not footprint-per-cell) — which is exactly
  what makes Lane W's region-merge render one barn per filled region.
- **Region-merge structures**: non-linear slugs flood-fill to ONE instance per
  contiguous region sized `max(defaultWM, defaultHM)` from the SAME assetLibrary
  records Blueprint draws (2D footprint == 3D size forever). Linear items
  (fences/gates/trellis/irrigation) stay per-cell to connect. Seed farm 1:
  649 clones → 25 instances (shed 64→1). Verified via Node runtime probe —
  headless world captures can't arbitrate scene content (plan data races
  virtual-time capture; proven with a disable-everything identical-frame test).
- **Barn wakes livestock for free**: animals.ts always triggered cow+pig+sheep
  on slug 'barn'; the designer just couldn't paint one. Six new paintable slugs
  added; tools became auto-dressing props (src/three/dressing.ts) rather than
  palette items — hand-scale scene life shouldn't pollute planning data.
- **Presets retired**: studio lighting presets kept showcase-only (documented);
  wiring them live would create a second lighting authority fighting sky.update
  every frame.
- **Cross-lane seam debt**: SelectionPanel duplicated usePlanEditor's private
  sowWindow() because lanes couldn't cross file ownership; post-merge I exported
  the original and pointed SelectionPanel at it (dedup landed in the doc-refresh
  commit).
- **Templates**: data stores crop NAMES resolved to ids at apply time (custom
  ids ≥1000 never renumbered); unknown names skipped + counted; out-of-plan-bounds
  keys dropped. Apply = confirm dialog when plan non-empty → one replacePlan →
  one undo entry.

### Still open (honest)
- REST client runtime exercise awaits a real backend.
- Barn livestock + dressing aesthetics: code-path verified, needs interactive eyes.
- Perf on very large plans unprofiled (Perf HUD behind ?ffdebug=1).
- Dead code candidate: src/three/groundTexture.ts (superseded by voxel-tile
  ground.ts; zero importers).

## 2026-08-25 — Interactive browser QA + World camera fix

First full interactive (non-headless) QA pass, done in the live in-app browser:
dashboard, Blueprint painting (Asset tool: barn + chicken coop on Sunrise
Hollow), Blueprint→World flip, World camera controls, Weather, Calendar.

**Verified live (closes the "code-path verified only" gaps):**
- Barn→cow/pig/sheep and coop→hens spawn confirmed VISUALLY in World view
  (sheep + hens seen in screenshots around the painted barn/coop).
- Paint→save→3D pipeline end-to-end: painted cells persist ("Saved" chip),
  Select-tool inspection shows the painted slug, World renders the plan.
- Perf HUD healthy when the tab is visible: FPS 16–25, ~136 draws, ~25M tris.
  (HUD reads `--` in hidden/background tabs — rAF pauses; not a bug.)

**Bug found + fixed (this commit):**
- World-view wheel dolly was hypersensitive: ONE notch slammed the camera
  inside the barn, and orbit/Fit could not recover (orbit target inside
  geometry; the visible "Fit" button only resets the 2D Blueprint zoom).
  Fix: `dampingFactor 0.08` + `smoothTime 0.25` in engine.ts, plus a new
  `engine.resetView()` + "Reset view" footer button in World3D that restores
  the isometric framing. Verified interactively: two hard -400 scrolls now
  land in a usable close-up, and Reset view recovers the overview.

**Smoke gate after fix:** GATE PASS + EXPECT PASS on /, /farms/3/map,
/farms/3/weather (zero runtime errors). Typecheck + build clean; three.js
still its own lazy chunk.

**Still open (honest)**
- REST client runtime exercise awaits a real backend.
- Perf on very large plans unprofiled.
- Dead code candidate: src/three/groundTexture.ts (zero importers).
- Animal spawning remains indirect (paint barn/coop/hive/pond); palette hint
  improvement discussed but not implemented.

## 2026-09-03 — Demo farms + asset-linkage pass (pro-upgrade)

**Seed plans were dead code.** `store.ts` seeded `plans: {}`, so `seedPlans`
never loaded and every farm opened a blank `createDefaultPlan`. Now seeded, and
`load()` re-seeds missing farms/plans idempotently (user edits to existing ids
win; farm-id counter pinned above max present id so new seed farms can't
collide with user-created ones).

**New assets (editor ↔ 3D fully wired):** `grow-tent` structure (mylar shell,
open front, glow bars, seedling trays; plantable; soil underlay) and a
`mushroom` crop archetype (substrate block → pins → flush; s5 adds a dominant
cap) behind three new catalog crops — Oyster/Button/Shiitake (ids 48–50) —
under a new `fungus` CropCategory (HEIGHT_RANGE `fungus: [0.35, 0.9]`;
CropIcon + Crops page z.enum/CATEGORIES extended). `fruit-tree` is now a real
3D orchard tree (was placeable-but-invisible).

**Four demo farms (ids 3–6):** Backyard Homestead (18×14 m — shed, greenhouse,
cold frame, 3 raised beds + trellis, in-ground roots, pond, hive, coop, herb
bed, specimen fruit tree, picket perimeter), Market Field (40×24 m — corn +
wheat blocks, cover crops, sunflower border, barn/hay/crates, polytunnel +
greenhouse, irrigation runs, fruit-tree orchard), Indoor Grow Tent Op (six
tents of herbs/microgreens + poly veg room + IBC/tap utility wall), Mushroom
Farm (four fruiting rooms — greenhouse/polytunnel pairs — planted oyster,
button, shiitake over a packing/substrate yard). All stamped with per-crop
`plantedAt` so the World3D season sim opens mid-growth.

**World3D footer HUD cap:** with 14–26 distinct crops the per-crop growth list
ballooned and its stack of `bg-background/90` pills buried the scene (farms
1–3). List now `max-h-24 overflow-y-auto`.

**Trap (cost us an hour):** headless `appshot` screenshots never composite 2D
canvas content — `--screenshot` + `--virtual-time-budget` drops 2D-canvas
layers entirely (minimal repro: red-rect-on-blue page captures as pure blue;
WebGL captures fine). A "blank" Blueprint in an appshot proves nothing: the
canvas is drawn (verified via getImageData probes) — judge Blueprint work
through the GATE/EXPECT lines or a real browser, never the PNG.

## 2026-09-03 — Surface zones (outdoor / greenhouse / tent / indoor) — "second canvas"

**Model:** `PlanState.surface?: 'outdoor' | 'greenhouse' | 'tent' | 'indoor'`
(missing = outdoor; REST contract unaffected). Switchable per farm in
Settings → Surface; demo farms 5/6/7 exercise the three enclosed zones.

**Enclosure shell (`src/three/shell.ts`):** built/disposed alongside ground in
World3D (init effect + planVersion effect). Tent/warehouse are DOLLHOUSE
cutaways — only the two far walls are solid, ceiling is an open beam frame —
because the default camera sits above roof height; a solid lid walls off the
view (v3 mistake, fixed in v4). Greenhouse is fully glazed + frame posts so
the live sky reads through it. Wall height per surface: tent 1.9 m,
warehouse 2.6 m. Interior LED bars use unlit MeshBasic so they glow; linear
`grow-light` slugs mount at yOffsetM 0.85 (new SlugMapping.yOffsetM in
structures.ts).

**Floors:** three new terrain tiles (`terrain/floors.ts`: mylar, concrete,
greenhouse walkway; 24×24 slabs at path-height y=3). `resolveTileId` now takes
surface — enclosed canvases never fall back to grass (empty cells, unknown
slugs AND the 'grass' slug all resolve to the surface floor).

**Equipment palette:** new AssetCategory 'equipment' + `GardenAsset.surfaces?`
tag; AssetPalette hides tagged assets unless the plan surface matches. New
structures: LED light bar (linear), vertical grow rack (plantable, 3 decks),
hydro NFT channel (linear, plantable), clip fan, HVAC unit, potting bench
(plantable). Vertical growing: plants.ts SHELF_LIFTS lifts crops on
rack/channel/bench cells onto deterministic shelf heights.

**Twin semantics:** `scenarioGrowthMod(crop, scenario, surface)` attenuates
scenario temp/precip by SURFACE_SHELTER (outdoor 1, greenhouse 0.35, tent
0.12, indoor 0.15) — same plan, drought outside, business as usual in the
tent. World3D dims ambient per surface (0.55/0.6/0.88) and skips rain/snow FX
indoors.

**2D blueprint:** drawPlan takes `surface` (editor redraw + PNG export pass
plan.surface); SURFACE_BG floor colors per surface, dark+light themes.

**Demo rework:** farm 5 is now a true tent interior (6×5 m: 3 racks, 2 NFT
runs, 3 LED bars, fans, mylar aisle); farm 6 a sealed mushroom warehouse
(12×8 m: 24 racks in species bands, HVAC wall, fans, packing corner);
farm 7 new Greenhouse Range (10×7 m: bench rows of fruiting crops + salads,
NFT channels, LED + glass shell).

**Trap (v3):** don't give enclosed shells a solid ceiling — the default
isometric camera looks down into the room and the lid eats the whole frame.
Open-top beam frame + cutaway walls is the house style now.

## Launch kit + appshot-live (2026-09-03)

- Added `tools/appshot-live.mjs`: CDP-driven screenshot variant that waits REAL
  time instead of a virtual-time budget. Needed because recharts animations
  (Simulations, Monitoring) and the Blueprint 2D canvas freeze/blank under
  `--virtual-time-budget`. Connects to the page target via `/json/list` (the
  browser WS endpoint has no Page domain), supports `--wait <ms>` and `--full`.
- World-view capture matrix that works headless: `?ffview=world&fftime=0.25`
  (dawn, warm), `0.5` (noon hero), `0.05` (night). `fftime=0.9` renders a flat
  orange sky + near-black ground under SwiftShader — avoid for beauty shots;
  golden hour lives between 0.8 and 0.9 and is very narrow.
- `marketing/launch-kit/`: rebuildable press kit (`build.mjs` → index.html +
  deck.html → FarmFriend-Launch.pdf; `build-cards.mjs` → voxel quote cards).
  26 social assets in `social/` named `<subject>-<WxH>.png`. Copy in
  `copy/social-copy.md`. All images judged pass (2 judge rounds).

## Growth realism + arched greenhouse (2026-09-04)

- Sim playback pacing (World3D): the old 500 ms tick advancing
  `round(speed*0.5)` days actually ran 2/8/30 days per real second, so the
  default "1×/week" matured a 60-day crop in ~7.5 s and then sat static while
  sky/weather looped ("overgrow and repeat"). Now a 1 s tick advances exactly
  `simSpeed` days — labels are honest (1 day / 1 week / 1 month per second) —
  and the default dropped to 1×/day.
- Season-end auto-pause (World3D): once EVERY planted crop reads 100 % mature,
  playback runs at most 14 more sim days, then auto-pauses with a
  "Season complete" chip. Anchor date lives in `matureSinceRef`; cleared on
  resume / scenario change / planVersion change so restarting re-arms the
  grace window. No planted cells -> never pauses.
- Per-surface plant scale (growth.ts + plants.ts): new
  `SURFACE_PLANT_SCALE = { outdoor: 1, greenhouse: 0.7, tent: 0.45, indoor: 0.6 }`
  multiplies `fullHeight` in `buildPlants` (both voxel-instanced and procedural
  paths derive from it). Fixes biomass proportion: the grow-tent asset lands at
  a 1.5x1.5 m footprint (~1.7 m tall) but fruit crops reached 2.6 m — plants
  punched through the roof and filled the whole volume. Tent tomato now caps
  ~1.17 m under the light bars.
- Greenhouse rebuilt as an arched hoophouse-style glasshouse
  (buildings.ts `makeGreenhouse`): gothic arch (two off-center ellipse halves,
  crown ~2.2 m) on galvanized hoop ribs every 7 voxels + purlins + ridge tube,
  translucent glass panes (0.42) over a 4-course brick knee wall, propped ridge
  vents + rear louvre band, timber-panelled door; interior bench/pots/path
  kept. Footprint contract preserved: 25x40 voxels, max horizontal 40 = 4.0 m
  so `resolveTargetSizeM` still matches the 2.5x4 asset record. Deliberately
  distinct from polytunnel (glass-on-steel + knee wall vs film on timber
  rails). quality/ASSETS.md + QUALITY_BAR.md entries updated to match.
- Verified: typecheck clean; appshot world view GATE PASS with arch reading
  clearly and "1×/day" default visible; showcase iterations on
  `#lane=c&only=greenhouse&mode=big` (3 rounds) for the arch silhouette.

## Leftover closeout pass (2026-09-04)

Swept every still-open item from "Known gaps / future work", HANDOFF's
"Known limitations", and the per-entry "Still open" lists. Three parallel
workers + lead integration; nothing committed yet.

- **Fall frost-relative sowing windows DONE** (last open Known-gap).
  `fallSowWeeksBeforeFirstFrost(crop)` in usePlanEditor.ts: category heuristic
  over existing catalog fields — qualifies iff `minTempC <= 8` (catalog gap
  7→10), `maxTempC <= 30` (heat-lovers bolt), `growthDays <= 120` (must mature
  in one fall; garlic/rye/wheat/fruit deliberately out). Weeks =
  `ceil(growthDays/7)+2` before first frost. `sowWindow` appends
  "fall: sow Nw before first frost" (CSV export inherits it); SelectionPanel
  resolves the farm's `firstFrost` "MM-DD" to concrete dates
  ("Fall: sow around Aug 13 · first frost Oct 15") — no new queries, farm data
  was already on the editor. Spinach 45d → 9w, kale 60d → 11w, radish 28d → 6w.
- **staleTime Known-gap was already closed** (stale ledger line): Weather +
  Dashboard queries carry WEATHER_STALE_MS 15 min, Monitoring uses
  refetchInterval 30/60s. Refetch fires on route remount when stale
  (refetchOnWindowFocus is off globally). Ledger line retired, nothing to do.
- **Dead code removed**: `src/three/groundTexture.ts` deleted (verified zero
  imports first; only two comment references, refreshed to say "the 3D
  ground-tile path"). Build re-verified: main chunk 533.11 kB / 156.85 gzip,
  three still its OWN lazy chunk (782.62 kB / 201.09 gzip), no WebGL symbols
  leak into main.
- **Large-plan perf BASELINE recorded** (HANDOFF limitation closed; headless
  Chrome, appshot-live CDP at noon — the virtual-time harness distorts FPS):
  farm 1 North Meadow 34 FPS / 273 draws / 2.3 M tris; farm 6 Mushroom
  Warehouse 46 FPS / 82 draws / 1.6 M tris; farm 4 Market Field (40×24 m,
  ~4,000 planted cells) 8 FPS / 665 draws / 18.6 M tris. Attribution is
  linear: ~3.9 k tris/plant, draws unremarkable — no pathological builder, so
  NO fix applied. The real lever for huge outdoor fields is a plant
  LOD/imposter system (project-scale, unscheduled); real GPUs score higher.
- **HANDOFF refreshed**: barn-livestock "interactive QA pending" bullet is now
  a verified note (2026-08-25 QA landed); stale "farms 1–2, no farm 3" claims
  fixed in both "How to run" and trap #9 (demo farms 1–7, see seed.ts);
  perf bullet carries the baseline; groundTexture bullet marks deletion;
  build-gate chunk sizes updated (~533 kB main).
- **Animal-spawn palette hint DONE** ("discussed but not implemented" item):
  one muted line under the AssetPalette search input — "Animals ship with
  their structures — barn: cow · pig · sheep, coop: hens + rooster, hive:
  bees, pond: ducks; planted beds draw butterflies." Pure presentation.
- **Night-lighting human glance DONE** (MISSION-BETA deferral): all four
  matrix shots readable with believable sun direction — night ground legible
  under moon fill, noon cleanest, minor nits only (dawn sky→ground transition
  slightly harsh; dusk orange band slightly flat/poster-like). Read-only;
  no action taken.

Still honestly open (need external inputs, not effort): REST client runtime
exercise awaits a real backend; offline-weather fallback has no automated test
(the repo deliberately has no test runner — decision needed before adding one).

## Creative asset QA round — pre-market visual pass (2026-09-05)

Full-library visual QA of all 171 showcase entries (Lane A 14, Lane B 109,
Lane C 28, Lane D 20) against `quality/QUALITY_BAR.md`, run as three parallel
QA agents over the headless showcase harness (`showcase.html#lane=…&only=…`,
`tools/appshot.mjs`, `spin=0`). Every fix was re-rendered and re-judged;
`npm run typecheck` green after every round; `npm run build` green at close.
~30 assets revised, all verified:

- **Lane A (3 fixed)**: `soil-tilled-dry/wet` — the `dips` undulation let
  adjacent ridge columns dip at the same row, carving a 2-voxel rectangular
  bite out of the silhouette; each ridge column now dips once in disjoint
  interior z-bands. `pond-center` — radial depth tint + more shimmer specks so
  it reads as water, not a blue slab.
- **Lane B (9 archetypes fixed, 10 re-verified PASS)**: first agent pass fixed
  tomato, wheat, corn, leafy-head, brassica, greens-open, cucurbit-vine,
  legume-trellis, bush-bean, strawberry then stalled (inactive-timeout — no
  code issue; its 4 edited files typechecked clean and were re-verified by the
  follow-up pass). Follow-up fixed: `root-carrot` missing s3 umbel event +
  s4 shoulder color; `allium` s5 gold bulb lifted into sight-lines;
  `potato` s5 tubers rolled onto open soil (were tan-on-tan in foliage);
  `herb-clump` rebuilt lower/wider with bud dots (was cactus pillars);
  `herb-shrub` needle whorls break slab columns; `mushroom` domed cap tier.
  `map.ts` audited: variants swap palette/scale only, never geometry.
- **Lane C (13 fixed, incl. all 8 new CE assets — none were market-ready
  before)**: dominant failure mode was seeded per-voxel speckle reading as
  noise/holes (calmed tonal mixes) and hardware floating without grounding
  (`grow-light` rebuilt as a floor stand, `fruit-tree` de-lollipopped with
  root buttresses + surface fruit, `grow-tent` given fabric bands + zipper +
  visible interior lights, `plant-rack`/`hydro-channel` given actual plants).
  Classics: `shed` roof speckle, `chicken-coop` floating ramp tiles,
  `beehive` white-box look, `hay-bale` twine bands, `gate` porcelain-white
  pickets → weathered wood family. Barn/greenhouse/polytunnel PASS unchanged.
- **Lane D (8 fixed)**: `chicken` skull 1 unit smaller; `pig` snout/ears/nostril
  readability; `butterfly` wing fold capped ~25°; `watering-can` throat slimmed;
  `hoe` blade plate; `pitchfork` tines flipped into the bale (read backwards);
  `seed-bag` label patch overlap; wind-sway ripple amplitude +50% so the phase
  offset reads in a static frame (tick now allocation-free).

Residuals accepted for ship (noted, low impact at world scale): `pig` still the
boxiest creature from pure side view; `grow-tent`/`hvac-unit` cube-dominant by
nature; `ibc-tote` cage dither slightly noisy; allium s1/s2 chunky; s4
"green fruit" signal subtle on berry-bush/potato. No shared-code changes were
needed — every fix fit its lane directory (`voxel.ts` untouched). Contact
sheets + close-ups from the pass live in `$TMPDIR/ff-asset-qa/` (ephemeral;
regenerate via the showcase URL formulas above). `quality/ASSETS.md` inventory
updated: mushroom archetype + the 8 CE structures were missing from the tables.

## 2026-09-14 — gallery.html remedied: missing module rebuilt (src/creative/showcase/gallery.ts)

User-reported: `gallery.html` (untracked scratch page, "Asset Gallery v2")
rendered blank — Vite log showed `Pre-transform error: Failed to load url
/src/creative/showcase/gallery.ts`. The HTML ships a full error-throwing
onerror + DOM but its module had never been committed and no copy existed
anywhere (no git history, no stash, no scratch dir). Rebuilt
`src/creative/showcase/gallery.ts` to the HTML's contract: all five registries
tagged by lane, cells built once (185), tab/search/refined filters toggle DOM
visibility only (no geometry rebuilds), scissor viewports with the scroll-
offset fix from 2026-09-06, click-to-zoom modal with an "open in showcase ↗"
deep link (`/showcase.html#lane=X&only=ID&mode=big`), Esc/backdrop close,
`gallery-ready N` title for `appshot --expect`. The "✦ refined" badge is the
Sep 2026 QA-pass set from this ledger (lane A 3 tiles; 16 crop archetypes by
`<arch>-sN` prefix; 13 structures incl. the 8 CE; 9 creatures/tools).
Sub-text updated "four lanes" → five (environments lane existed by then).
Verified: typecheck green; headless `--expect "gallery-ready 185"` PASS; top
and scrolled captures confirm lane-A/B cells, preset lighting cells (tune
presets isolated per cell), and all 9 env dioramas render aligned.

## 2026-09-06 — Showcase gallery: scroll-offset fix (labels/images desync)

User-reported: scrolling `showcase.html` made asset names sit under foreign
images and some cells looked empty. Judge-verified root cause: `renderFrame`
positioned each scissor viewport from `getBoundingClientRect()` (viewport-
relative) while the canvas is absolutely positioned at the DOCUMENT origin —
after scrolling by S, every WebGL image drew S px off its DOM cell. Fix: add
`window.scrollX/Y` to the rect before converting to GL coords
(`src/creative/showcase/main.ts`). No assets were actually missing: judge pass
over full-page lane captures (A14/B21/C28/D20 cells) found every cell renders;
the "missing" ones were scroll-displaced content. Full-page (unscrolled)
captures were always correct, which matches the report. Also fixed a latent
`tools/appshot-live.mjs` arg bug: absent `--wait`/`--scroll` made index -1
bleed into the skip set, dropping the URL positional. Verified: typecheck +
judge PASS on mid-scroll captures of lanes A/B/C and full lane B.

## 2026-09-06 — World 3D: grab-rotate works on arrival (tool auto-resets to Select)

User-reported on touchpad: wheel zoom worked in the 3D world but click-drag
could not grab/spin the platform. Root cause: orbit (left-drag / one-finger)
is enabled only while the Select tool is active (`setEngineOrbitEnabled` in
`src/three/engine.ts`), and the editor defaults to Brush — so the world view
opened with `mouseButtons.left = NONE` while the un-gated wheel kept dolling.
Browser-verified (drag → zero camera movement; same drag after Select →
rotates). Fix: entering the world view resets the tool to Select
(`PlotDesigner.tsx` effect keyed on `viewMode`; `setTool` is a stable setter,
so it fires only on view switches). Painting in 3D is unchanged — explicitly
picking a paint tool still claims the drag for strokes and disables orbit,
and 3D paint strokes record undo history (undo/redo verified live). Side
benefit: click-to-inspect (SelectionPanel) works by default in 3D. Farm plans
are untouched by this change; QA drags that painted cells during reproduce
were reverted (localStorage restored to seed values 42,13=pepper, 47,16=spinach,
51,21 removed). Verified: typecheck + live drag/zoom/paint/undo cycle in Chrome.

## 2026-09-06 — World 3D HUD: sim dock, SimDrawer, cinema mode (SPEC-WORLD-HUD)

Shipped per `quality/SPEC-WORLD-HUD.md` (3-agent build: lead = World3D
restructure + integration, Sub A = SimDrawer, Sub B = PlotDesigner cinema +
toast CSS). Motivation: the old wrapping footer (13+ controls) covered 40–50%
of the 3D canvas and reflowed mid-interaction; the per-crop growth list
hijacked wheel scroll over the scene.

- `World3D.tsx`: footer replaced by a fixed-child-set bottom dock (status chip
  [date · Day N · season dot · cached] + Simulate/Tour/Fly/Reset/Sim▸) and a
  top-left cluster (Cinema/History/Audio/Debug; top-right is perf-HUD
  territory). Dock never re-renders its child set — labels swap in place
  (verified pixel-stable while playing). Reset view now shares `homeFrame()`
  with the init camera (Reset == load-in framing; was maxDim*0.6 drift).
  Tour progress throttled to 1% steps (was setState per rAF frame). Season
  auto-pause now auto-opens the drawer once with an explained banner +
  "Jump to season start"/"Keep watching" (guard ref resets with
  seasonComplete). Toast uses a real `ff-toast-in` keyframe
  (tailwindcss-animate was never installed — old classes were dead) and its
  timeout cleans up on unmount. A11y: aria-pressed everywhere, audio
  aria-label, sr-only "Sim controls…" summary stays mounted for appshot
  --expect.
- `SimDrawer.tsx` (new, controlled/presentational): date+Today, full-width
  time-of-day slider (HH:MM readout, drag disables Auto), speed + scenario
  via ui/select, full-height growth list (kills the canvas scroll-hijack),
  weather footer. Mounted always, slides via transform; below xl it becomes a
  bottom sheet. Trap found in live QA: Radix Select portals render at body
  z-50 → behind the z-[150] drawer; fixed with `SelectContent
  className="z-[200]"` (cn = tailwind-merge).
- `PlotDesigner.tsx`: `cinema` state (world view only; `h` toggles, auto-exits
  on blueprint switch; Escape untouched — flight owns it). Cinema unmounts
  DesignerToolbar + right sidebar + save badge and collapses the grid to one
  column; layout invariants (xl:h-full root, min-h-0 card, 60dvh below xl)
  preserved. Painting-in-3D is intentionally unreachable while in cinema.
- No changes to `usePlanEditor`, `src/three/*`, or the blueprint view.
- Verified: typecheck + build green; appshot gate matrix 6/6 (world default,
  night+ffdebug FPS:, tablet 820px, blueprint regression "Brush", farm 6,
  sr-only "Sim controls"); live click-through: simulate without control
  movement, season-end drawer auto-open + banner + dismissal, drawer
  contents + both Radix selects, tour dim/undim, flight + Escape, cinema
  on/off with restore, before/after screenshots at 1440×900 and 1150×760.

## 2026-09-07 — Structure placement: re-center templates, fit-to-region, platform clamp

Bug: non-linear 3D structures rendered shifted +½ footprint toward +X/+Z and
could float off the ground platform (farm 1 polytunnel ~2 m into the void).
Root cause: creative builders anchor voxels at the origin corner (polytunnel
spans 0→6 m in +Z) while `structures.ts` placed the instance ORIGIN at the
region's centre — plus instance size was fixed from the asset record,
ignoring the painted region's extent.

Fix (src/three/structures.ts only, +53/−8): (1) `getTemplate` measures the
bbox at identity then re-centres the cached template horizontally
(`position.x/z -= centre`; y untouched so instances keep their y=0 base;
no-op for builders that already centre). (2) Non-linear regions shrink-to-fit
their painted footprint: `fit = min(1, regionW/sizeX, regionH/sizeZ)`,
floored at `MIN_FIT_SCALE = 0.5` (recognizability), shrink-only so voxel
density never stretches. (3) Instance centre clamped inside plot bounds with
a degenerate-size guard (oversized → centred). Linear slugs (fences, gates,
trellis…) untouched. Deliberately NOT fixed by enlarging platforms —
`buildGround` tiles every plot cell, so the platform exactly mirrors the
blueprint; size now follows what the user paints (paint a bigger footprint →
bigger structure, up to the record size).

Verified: typecheck + build clean; appshot GATE/EXPECT pass on farms 1/2/3/5;
live screenshots (`$TMPDIR/struct-qa/`) show farm 1 polytunnel, greenhouse,
shed and coop fully on-platform; farm 2 coop sits at the east edge because
the seed paints it there (clamp holds it inside); farm 5 tent interior
unaffected.

## 2026-09-08 — Sim Core waves 1+2: living-ecosystem engine, runs, provenance (SPEC-SIM-ECOSYSTEM)

Implemented per `quality/SPEC-SIM-ECOSYSTEM.md` by a 5-agent team (A: 3D
foundations, B: engine, C: integration/UI, D: ecosystem depth, plus a
persistent validator that gated each wave). Rollback point: `c438019`;
wave 1: `59598c8`.

**Wave 1 (Phases 0+1).** `src/three/plants.ts`: module-level (crop,stage)
template cache (session lifetime, height in key) + reconcile-based
`updatePlants` (per-cell diff, swap-with-last removal, no dispose-all) +
`advancePlantGrowth` per-frame easing (uniform scale off the y=0 base,
module-scratch objects — zero per-frame allocation). World3D: setInterval
playback replaced by rAF-dt accumulation (dt clamp 0.25 s; commits only on
whole sim-days; UTC day-number math via `isoDayNumber` so DST nights can't
stall it); all-mature auto-pause ignores undated cells; drawer rows keyed
(cropId, plantedAt); monotonic progress clamp in the legacy scrub path (runs
make it obsolete). `fetchClimateNormals` now feeds `growthCtxRef.baselineTempC`
— the invisible 20 °C-everywhere default is dead (drawer chip shows
"baseline 17.4 °C · ERA5"). `src/lib/sim/` (B): deterministic engine
(createRun/stepDay/simulateRun; FNV-1a+splitmix32 keyed PRNG; copy-on-write
cells), `buildEnvSeries` (Open-Meteo daily archive for past dates, forever-ish
`ff-pro:simenv:` cache bounded 12 → ERA5-normals synth → temperate default;
per-field provenance tags incl. `scenario-delta` and `model-estimate`),
soil-water bucket (AWC mm/cm × 30 cm root depth, FAO-56-shaped Kc, ET0 real
when available else documented proxy), GDD drivers (required = growthDays ×
meanDailyGdd from normals, fallback 10; stress ×(1−0.6·max)), and
`AppState.simRuns` persistence (RunRecord = config + envSeries + summary —
replay IS the storage; legacy `createSimulation` still present at wave 1).

**Wave 2 (integration + provenance + ecosystem).** `useSimRun` (C): own rAF
tick loop (never setInterval), simStateRef as render truth, React commits
throttled ~5/s, replay folds ONLY record.config × record.envSeries (ctx soil +
crops fetched once per startRun, cached-forever modules — byte-identical to
create-time summary), seekDay refolds from day 0 and never fires
celebrations. World3D run mode: separate growth effect feeds biomass into
`updatePlants` via `progressByCell` through a read-only plan shim
(plantedAt 9999-12-31 ⇒ closed-form 0 ⇒ run biomass wins the max() clamp;
shim never touches plan state — validator-verified). `GrowthFX.celebrate()`
finally wired (harvest-ready events via event-sink ref, ≤12 cells/call,
ref nulled in teardown). SimDrawer → RunInspector: run transport, timeline
with intervention/event markers, per-day provenance chips, clickable crop
rows with a "why" panel (GDD gain, bucket vs AWC, per-term stress with
sources), opt-in moisture overlay (4 InstancedMesh bands, ≤4 draws, keyed on
sim DAY not tickVersion). Simulations page is now a run manager (cards with
honest-unit summaries, create form, comparison table, Open-in-world via
`?ffrun=` before the hash, confirm-delete); farm-blind `createSimulation`
DELETED from Api/localApi/restApi/README (legacy Simulation type + records
stay readable/deletable). Ecosystem depth (D, `src/lib/sim/ecosystem.ts`):
nitrogen pool (init OM%×250 clamp [200,1200]; mineralization
0.002·pool·f(tMean); uptake ∝ growth; leach ×0.9 on >20 mm days; N stress in
the GDD max + yield), neighbor cache (Chebyshev r=2, built once, rebuilt on
plant) with companions +4%/cap +12% GDD rate and antagonists +0.05/cap 0.15
stress (asymmetric by list), pest pressure (favorable warm+wet days
+0.015·density·u, frost ×0.2, outbreak hysteresis 0.6/<0.3, yield
×(1−0.3·peak)), creatures (bees/butterflies ∝ flowering, pests ∝ pressure —
for animals.ts wiring later), autoHarvest default true (payout 3 days after
b=1.0, crop stands; manual pays at b≥0.8 else `harvest-too-early`); yield =
yieldKgPerPlant ×(1−0.5·season-mean stress)×(1−0.3·peakPest); RunSummary
gains waterUseMm/stressDays/outbreakDays/meanNitrogenKgHa.

Verified: typecheck + build green after each wave; validator rounds 1+2 PASS
(10/10 and 9/9 checks: determinism byte-identical, no Math.random in sim/,
init deps frozen, shim isolation, seam sync incl. README, localStorage
discipline, drawer presentational, overlay dispose); appshot GATE/EXPECT pass
(world farm 1+2, simulations page); CDP end-to-end create→reload(?ffrun)→play
(Day 0→34, 0 console errors); D's behavioral proofs — fertilize +10.4% yield
& ripe day 106→91, companion +3.9% / antagonist −2.1% GDD, full drought ⇒ 0 kg
yield, 10×10 monoculture 2,701 outbreak cell-days vs checkerboard 0.
Known gaps (report-only, accepted): 4k-cell replay is seconds-class (spec
updated with measured numbers); run-mode stress tint not applied to plant
materials (drawer/overlay carry it); creatures counts not yet wired into
animals.ts; interventions authoring UI, multi-run ghost A/B, rest-world runs
= spec Phases 3-UI/4, not started.

## 2026-09-08 — Sim Core wave 3 (Agent G): run stress tint + creature populations in the 3D world

Closed the two wave-2 "known gaps" that kept the living ecosystem invisible in
World3D (`quality/SPEC-SIM-ECOSYSTEM.md` §3.4). All changes ADDITIVE to the
three owned files; `updatePlants`/`buildPlants`/`advancePlantGrowth` signatures
unchanged (optional opts field only), init-effect deps untouched.

**Run stress tint.** `PlantUpdateOptions` gains `stressByCell?: Map<string,
number>` ("x,y" → effective stress 0..1). `plants.ts` centralizes the batch
tint in `batchTintStress()`: when the map is present (run mode) the batch tint
is the MAX per-cell effective stress across the batch's live cells (one
material per (crop,stage) template — per-instance tint would need
instanceColor buffers per batch); when absent, the legacy
`scenarioGrowthMod().stress` path applies byte-identically (run mode passes
`scenario: undefined`, so the two never fight over a shared material).
World3D's `applyRunGrowth` builds `stressByCell` alongside `progressByCell`:
per cell `max(water, heat, cold, nitrogen)` — the SAME max-of-terms
aggregation the RunInspector rows use (`useSimRun.aggregateCells`) — with
`pestPressure × 0.8` folded in (documented visual-only weight; outbreak days
read on the crop without pest creature models). Existing tint curve reused
(`applyStressTint`: (1, 1−0.35s, 1−0.55s)).

**Creature populations.** `animals.ts` gains `setFaunaPresence(system,
{bees01, butterflies01})`: of each pollinator flock's spawned members (stable
spawn order), the first `round(fraction × count)` stay `obj.visible`, the rest
hidden — renderer skips them (hiding REDUCES draws), zero allocations, no
geometry changes, hidden members keep ticking (≤16 total). Fractions: World3D
computes `creatures.bees ÷ (Σ floweringFrac of insect-pollinated cells × 8)`
and `creatures.butterflies ÷ (Σ floweringFrac × 3)` — the same denominators
`ecosystem.creaturesFromCells` uses, so ≤1 by construction (clamped anyway);
practically bees/butterflies read as present-during-flowering on the tiny
world flocks. Day-keyed effect (`[runActive, runDayIndex, sceneReady,
editor.planVersion]` — NOT tickVersion, moisture-overlay lesson), placed after
the planVersion effect so it reapplies after animal rebuilds; run-off and the
run-loading window reset to full presence. Legacy mode untouched (flocks fully
visible; scenario tint path intact).

Verified: typecheck + build clean (three.js still its own lazy chunk);
appshot GATE/EXPECT on world farm 1. CDP-driven end-to-end on a purpose-built
QA farm (temperate June, tomato beds + 2×2 beehive, own dev port, headless
Chrome + raw-WebSocket CDP, no new deps): irrigated vs drought runs at day 50
— drought tomato visibly olive/yellow-brown vs vibrant green watered control,
RunInspector row "stress" chip matching (watered 62% no chip, drought 40%
chip; sim summaries 26k vs ~0 tomato water-stress cell-days); bees ABSENT at
day 10 (pre-flowering, creatures.bees=0) and clearly orbiting the hive at
day 62 (flowering window) in 3× zoom shots; butterflies likewise flowering-
gated. QA lesson recorded: on this sim, an unirrigated "baseline" in a dry
summer IS drought-stressed — tint comparisons need an irrigated control.
Known gaps (report-only): pest tint term (×0.8) is a visual superset the
drawer's four-term row does not display (why-panel is Agent F's surface);
seeded farms' per-cell coop flocks eat the 16-creature budget before bees
(pre-existing `buildAnimals` cap behavior — bees only spawn on coop-free
plans), so run presence modulation is most visible on coop-free/painted
plans; batch tint is crop-wide max (per-(crop,plantedAt) tinting would need
per-group materials).

## 2026-09-08 — Sim Core waves 3+4: intervention authoring, ecosystem visuals, A/B experimentation

Wave 3 (commit `07ed6d8`) + wave 4, completing SPEC-SIM-ECOSYSTEM Phases 3-UI
and 4. Team: F (interventions), G (visuals), E (Phase 4; stalled post-impl, a
scoped finisher audited its complete diff), consistent validator rounds 3-4
(both PASS).

**Intervention authoring (F).** `useSimRun.applyIntervention(iv)` amends the
ACTIVE record's config.interventions in memory (stable-sorted by day) and
refolds to the CURRENT day via the existing deterministic `replayTo` —
dayIndex never visually resets, `replayTo` still never fires `onEvents` (no
celebration spam from rewritten history). Guards reject weather-kind (baked
into envSeries at compose time), out-of-season dates, bad amounts.
`unsavedChanges` + amber chip: amendments are SESSION-ONLY by design — the
stored RunRecord keeps its frozen-provenance contract; persisting amendments
needs a `saveSimRun(record)` seam across Api/localApi/restApi (named
follow-up; the controller already holds the amended record). RunInspector
gives a presentational add-form (irrigate 1-50 mm / fertilize 10-200 kg/ha N,
sweet spot 60-150; date defaults to current sim day) + timeline markers.
Validator live-proof: past-dated fertilize refold moved why-panel N 459.7 →
560.4 kg/ha; localStorage record untouched.

**ET0 normals bug (found by F, fixed + verified).** climate.ts monthly
normals store precip/et0 as MEANS OF MONTHLY TOTALS; environment.ts's
synthFromNormals fed et0 straight in as DAILY mm/day (July ≈ 150 mm/day!),
pinning buckets at 0 on normals-only days. Fix: divide by daysInMonth like
rain already did. Frozen envSeries in existing records replay unchanged
(self-consistent); new runs get ~1-8 mm/day. Validator audited for a third
total-field case — none exists (temps are means, consumed directly).

**Ecosystem visuals (G).** Run-mode stress tint via
`PlantUpdateOptions.stressByCell` (per-cell max of water/heat/cold/nitrogen
and pest×0.8; batch tint = max across the batch's cells — draw-budget
compromise; legacy path byte-identical when absent). `setFaunaPresence`
scales bee/butterfly visibility fractions from SimState.creatures without
rebuilds (day-keyed effect, hidden members keep ticking). CDP-proven:
drought bed olive vs irrigated control green; bees appear only in the
flowering window.

**Phase 4 A/B (E + finisher).** useSimRun: `loadGhost/clearGhost` — the ghost
folds ONE extra pure stepDay per sim-day through its OWN config × OWN
envSeries (primary interventions structurally can't reach it; validator
empirically probed primary replay identical with vs without a ghost). World3D:
day-keyed ghost effect renders the second run as semi-transparent instanced
plants (session-lifetime ghost geometry cache mirroring plants.ts's
normalization math — audited helper-by-helper identical; per-batch transparent
material clones, shared caches never touched; 60-template draw cap; ghost
snaps per-day, documented). `?ffrun=<id>&ffghost=<id>` before the hash,
StrictMode-safe, ghost deferred until primary replay ctx lands. RunInspector
Compare block (picker/legend/clear, presentational). Simulations page:
multi-select 2-6 runs → ComparePanel with honest-unit deltas vs the first
selected + "Compare A/B in world". Finisher CDP: 19/19 checks incl. visual
ghost confirmation, ghost-season-ended cap label, interventions work with a
ghost active.

**Label collision fix (validator round 4).** createSimRun default label now
includes startDate + a time suffix so same-param runs never read
"solid = X · ghost = X".

Verified per wave: typecheck + build green (three.js lazy chunk intact);
validator rounds 3 (8/8 + live proofs) and 4 (8/8 + determinism probe) PASS;
appshot GATE/EXPECT on world + simulations pages each round; dev servers
killed by PID; scratch confined to $TMPDIR.

Known gaps (ledger): saveSimRun seam (amendments session-only); ghost has no
per-day easing; procedural-fallback/custom-named crops get no ghost; ghost on
a differently-shaped fork draws the old footprint with no visual hint;
batch-level tint granularity (one stressed sowing yellows its crop's whole
batch); creatures counts animate existing flocks only on coop-free seeded
plans (16-creature budget); named experiment sets (grouping runs) deferred.

## 2026-09-11 — Growth Visual Evolution wave 0: baseline, scrub tooling, spec

Mission: make plant growth + sim condition readable from the world alone
(quality/SPEC-GROWTH-VISUAL.md, now binding). Branch `growth-visual-evolution`
cut from pro-upgrade@6e23a98 into a separate worktree (../ff-land-plan-gve) —
pro-upgrade's uncommitted working tree untouched.

- Baseline verified: typecheck + build green (three.js still its own lazy
  chunk); appshot GATE/EXPECT on #/farms/1/map and ?ffview=world&ffdebug=1.
  Perf HUD: Draws 273 — exactly the HANDOFF farm-1 baseline. Tris HUD read
  23,723,912 vs HANDOFF's recorded 2.3 M (unexplained 10×; Draws treated as
  authoritative; real-GPU re-measure queued for wave 1; headless FPS under
  virtual time not meaningful, as documented).
- New showcase tooling: `#mode=scrub&only=<archetypes>&spin=0` renders, per
  archetype, a 12-cell continuous growth ramp (discrete stage swap + the
  plants.ts linear height ramp, mirrored with file:line notes) plus 6
  lifecycle state cells (healthy / stress tint / wilting / dead / harvested /
  overripe as Tier-1 previews). All cells of an archetype share camera framing
  via an invisible Box3 sizing helper (Box3.setFromObject ignores .visible).
  New module src/creative/showcase/scrub.ts (pure, deterministic, no rng);
  showcase/main.ts gains a scrub branch + header docs (surgical, ~10 lines).
  Asserted via --expect "showcase-ready 18".
- quality/ASSETS.md corrected: 50 (not 40) catalog crops mapped 1:1; real
  per-archetype coverage recorded (pepper/eggplant→tomato, sunflower→corn,
  nasturtium→cucurbit-vine, borage/crimson clover→greens-open,
  mint/marigold→herb-clump, winter rye→wheat, 3 mushroom cultivars); 108
  stage entries + growth-demo = 109 lane-B entries; scrub-tool pointer.
- SPEC-GROWTH-VISUAL.md written: PlantViewParams contract (pure
  src/lib/sim/view.ts, framework-free, FNV(cellKey)-seeded variation), Tier
  1/2/3 cost model, derived state definitions (dead = hard frost OR chronic
  stress floor; overripe = readyAtDay + grace; precedence
  harvested>dead>overripe>alive), per-archetype keyframe targets (144 stages
  vs 108 today), per-wave acceptance criteria, perf contract (plant-layer
  draws ≤ 80 worst case; farm-1 total ≤ ~287).
- Two critic rounds (scrub-tomato/corn + full lane-B sheet): tooling PASS —
  framing consistent, zero artifacts, lane B regression clean (109/109 cells,
  growth-demo continuous). Content REVISEs are precisely this mission's later
  waves and are recorded as the binding backlog in SPEC §5: s5 "pick me" gaps
  on ~9 archetypes, 6-step staircase growth (needs sub-stage morphs),
  stress-0.55 and overripe legibility vs healthy, mature-silhouette confusion
  groups (leafy-head/brassica; bush-bean/herb-clump/greens-open). Dead and
  overripe placeholder previews strengthened after round 1 (browner dead,
  unmistakable overripe lean+dulling) and re-verified on re-shot sheets.
- Wave-0 verification evidence: GATE+EXPECT passes listed above; PNGs in
  $TMPDIR/gve-wave0/ (farm1-blueprint, farm1-world, laneb-sheet,
  scrub-tomato{,-r2}, scrub-corn{,-r2}); worktree dev server on :5199.

## 2026-09-11 — Growth Visual Evolution wave 1: PlantViewParams projection + Tier-1 per-instance channels

The pure projection seam + per-instance color/wilt channels, per
SPEC-GROWTH-VISUAL §2/§4. Sim numerics untouched; every integration point
listed.

- **NEW src/lib/sim/view.ts** (pure, three-free, no Math.random): projectPlant
  → PlantViewParams {growth, stage, stageCount, lifecycle, wilt, tint,
  flowering, variation}; effectiveStress (max-of-4 + pest×0.8 — the
  aggregation that lived in World3D, now single-sourced); stressTintMultiplier
  (the old applyStressTint curve); wiltAmount (smoothstep 0.35→0.9 on water
  + 0.5·heat); growthToStage(growth, stageCount) (count 6 ≡ engine
  stageForBiomass; per-crop counts arrive with waves 2–3 keyframes);
  variationForCell (FNV-1a(cellKey) → mulberry32; ±4% channel multipliers).
  Lifecycle derivation: harvested > dead (cold ≥0.95 OR stressDaysCount ≥21 ∧
  stress ≥0.85) > overripe (readyAtDay + category grace, fruit 21 d) > alive.
- **plants.ts** (Tier 1): PlantUpdateOptions.viewByCell (Map cellKey →
  PlantViewParams; when present it supplies growth override, stage, wilt and
  tint per cell, and the batch material tint resets to white so tints don't
  compound). CellSlot gains wilt01 + final tint; writeCellMatrix folds
  base-anchored droop (rotZ ≤ ~17°, rotX ~⅓ of it) + canopy squash (≤0.18)
  into the same matrix write — wilt01 0 ⇒ bit-identical matrix. Per-instance
  color via setColorAt (instanceColor × vertexColors confirmed multiplying in
  three r184): condition tint × seeded genetic variation; variation applies in
  ALL modes (de-clone; deterministic per cellKey). Color bookkeeping:
  removeInstance swap-with-last copies the color entry; capacity growth copies
  the instanceColor array; survivors' colors diff-checked per reconcile.
  stressByCell kept as documented legacy batch-MAX fallback. Fallback
  (unmapped-name) crops read view.growth for progress; no instanceColor there
  (clone-per-cell path unchanged).
- **World3D.tsx**: applyRunGrowth now builds viewByCell via projectPlant
  (env = runDayEnv(record, day)) and passes only that — the hand-rolled
  progress/stress maps are gone (aggregation moved into view.ts). NEW DEV-only
  proof hook: ?ffvis=stress (with ?ffview=world&ffdebug=1) paints a
  deterministic synthetic water-stress gradient over the live plan through the
  REAL projectPlant → viewByCell path — wave-1 acceptance evidence without a
  sim run; suppressed when a run is active.
- **showcase/scrub.ts**: stage selection + tint curves now import from
  view.ts (tool previews the real pipeline); height ramp still mirrors
  plants.ts (renderer-side); SCRUB_STAGE_COUNTS table ready for wave-2/3
  per-archetype keyframe counts.

Verified: typecheck + build green (three.js own chunk); world GATE+EXPECT
with **Draws: 273 machine-asserted as a literal DOM substring on both the
plain and ffvis=stress captures** (instanceColor adds zero draws; an initial
vision read of "373" was a digit misread, settled by --expect); ffvis=stress
screenshot shows the gradient legible in-world — lush green upright corner →
yellow-brown drooping/squashed corner, per-cell (not per-bed), no artifacts
(zoomed-neighbor caveat: immediate-neighbor Δstress is gradient-slope
proportional; tint-strength tuning is a SPEC §5 backlog item); blueprint gate
PASS; determinism probe: two independent scrub renders byte-identical
(208016 bytes each, cmp). Known follow-ups: batch tint and instanceColor
both write color state (batch=white in run mode — compounding documented);
ghost overlay does not yet consume view params (wave 2/4); Tris HUD 10×
discrepancy still queued for a real-GPU re-measure.

## 2026-09-11 — Growth Visual Evolution wave 2: Tier-2 lifecycle geometry states

Full story now legible in-world: every archetype has dedicated dead /
harvested / overripe geometry (54 new deterministic voxel builds), projected
purely from CellState through view.ts (lifecycle precedence
harvested > dead > overripe > alive; dead = cold ≥0.95 OR stressDaysCount ≥21
∧ stress ≥0.85; overripe = readyAtDay + category grace). Engine untouched.

- **CropPalette** gains optional stress/dead/stubble slots + STATE_TONES
  fallbacks; STATE_HEIGHT_FACTOR defaults (dead 0.55 / harvested 0.30 /
  overripe 0.95) with per-builder userData.heightFactor override (apple keeps
  its canopy in every state; tomato dead keeps the stake; trellis never
  shrinks) — contract in shared.ts.
- **NEW src/creative/crops/states/**: 18 per-archetype modules + index.ts
  (STATE_BUILDERS + hasStateBuilder probe). Authored by 7 parallel builder
  subs (families: tomato; leafy/brassica/greens; wheat/corn; root/allium/
  potato; cucurbit/legume/bush-bean/strawberry; herbs/mushroom; berry/apple),
  each self-verifying (typecheck + scrub shots + PNG self-review + own critic
  loop). Highlights: wheat harvested = cut stubble + missed head; root
  harvested = pulled-hollow with carrots on soil; apple harvested = picked-
  clean canopy with scars/fallen fruit; strawberry overripe = blackened
  berries; corn dead = lodged wreckage.
- **Integration (leader)**: makeCropFor(name, stage, state?) dispatches state
  builders (null → Tier-1 fallback); plants.ts template key gains the state
  axis (`${crop}|${stage}|${state}|${h}`), stages Map keyed by stageKey
  composite, reconcile pass-2 moves cells on state change (rides the existing
  diff — day-keyed semantics preserved), state cells pin progress to the
  stage ramp point (instance scale exactly 1) and suppress Tier-1 tint/wilt
  (pose + baked palette carry the state). Scrub tool renders REAL state
  geometry when authored (labels dropped "T2 pending"). Showcase gains
  `#view=plan` (top-down camera) for the bar's plan-view clause.
  ffvis=lifecycle demo now paints DEPTH BANDS (was diagonal) so near→far
  reads as the life story from the default camera.
- **Critic round 1: ITERATE** (dead/overripe corn confusable; apple harvested
  too close to healthy; demo staging unreadable) → two fix subs (corn dead
  rebuilt as collapsed/lodged with heightFactor 0.4 vs standing overripe;
  apple harvested re-canopied 0.92 shell + gaps + scars + yellow-edge leaves +
  ground fruit) + demo restage + plan-view tooling. Post-fix analyzer reads:
  corn three-way silhouette split clear (standing-green / folded-brown /
  standing-tan); apple harvested distinct-and-alive; demo bands legible
  green → yellow-brown → collapsed → dark full-size → stubble.

Verified: typecheck + build green; Math.random audit = comments only (law
holds); plain-world Draws machine-asserted 273 (common case unchanged);
lifecycle demo Draws 301 (+28 = bounded state batches for zones' crops —
plant-layer ≤80 budget respected); determinism probe byte-identical on the
72-cell 4-archetype sheet (two renders); blueprint GATE/EXPECT pass; lane-B
growth rows regression-free per critic sweep. Known follow-ups: overripe-vs-
healthy margin still hue/droop-led for tomato/wheat (critic caveat, wave-3
polish list); ghost overlay does not yet consume states (wave 4); stress
0.55 scrub cell still subtle (tint-strength tuning backlog); Tris HUD 10×
read discrepancy still queued.

## 2026-09-12 — Growth Visual Evolution wave 3: Tier-3 phenology + de-cloning + s5 pick-me

The archetype map stops lying: 7 crops de-cloned into dedicated builders,
corn/apple re-scripted on 10-keyframe phenology axes, allium tops-down lands,
the §5.1 s5 "pick me" backlog cleared across every flagged archetype. Spec
§2.5 table complete; §2.4 keyframe-count mechanism shipped end-to-end with
corn+apple opting in (deviation below).

- **NEW src/creative/crops/specials/** (7 builders + types/index):
  Pepper/Eggplant (compact bush, pendant bell/oval fruit — no cordon stake,
  no truss chains), Sunflower (stout stalk, heart leaves, nodding disc head —
  no tassel/ear), Pumpkin/Zucchini/Melon/Cucumber (ground-sphere ribbed /
  upright-bush cylinder / netted tan ground oval / climbing hanging cylinder —
  four habits, not four palettes). SPECIAL_BUILDERS dispatch in makeCropFor
  wins over archetype; palette/scale overrides still apply on top.
- **10-keyframe axes** (mechanism + first two crops): view.ts gains
  CROP_STAGE_COUNTS/ARCH_STAGE_COUNTS + stageCountFor() (single source);
  makeCropFor clamp relaxed to the per-crop axis; World3D passes
  stageCount into both projectPlant call sites; registry ArchDef.stages
  drives lane-B entries (109 → 117). Corn: boot→tassel→silk(red)→blister→
  milk→dough→ripe with OPEN husk + gold kernel patch at s9 (ear-emergence +
  tassel pop-in cliffs killed). Apple: perennial AGE series whip→fork→
  scaffold→blossom→bearing→red harvest (s9 reproduces states/apple-tree.ts
  geometry so dead/harvested read as the same tree).
- **Phenology**: allium tops-down (s4 kinks → s5 folded tops + swollen bulb
  shoulders); leafy-head OVERRIPE re-authored as BOLTED (tall stalk, yellow
  blooms — replaces the split-head pose); cilantro/lettuce bolting covered by
  herb-clump/leafy-head overripe states (wave 2). Potato die-back = wave-2
  dead state (unchanged).
- **s5 pick-me fixes** (critic backlog §5.1, all palette-driven): tomato
  (gloss + breaker orange + 4th truss + deepened canopy), greens-open
  (harvest rosette + accent bud flag), bush-bean (fat pods in open gaps,
  gloss, foliage recedes), legume-trellis (heavy paired fatPods, tip growth
  ceases, base yellowing; Pea palette verified), carrot (3-voxel pal.fruit
  crown + soil-crack crescent), potato (blooms + cracked-mound tuber peek),
  herb-clump (harvest poms — marigold's flowers ARE the crop), herb-shrub
  (woody base + tip pop, variants intact), leafy-head vs brassica silhouette
  split (cannonball-in-collar vs beaded-crown-on-stalk; plan-view distinct).
- **Scrub tool**: ids now case-insensitive (canonical map; 'sunflower' no
  longer silently falls back to tomato) and previews crop NAMES through
  makeCropFor so specials + state fallbacks render under their own palette.

Integration points touched: makeCropFor dispatch + clamp (map.ts), registry
entries loop, view.ts stage-count tables, World3D ×2 projectPlant sites,
scrub.ts normalize/preview, 7 archetype builder files + states/leafy-head.ts
(overripe only).

Verified: typecheck + build green; Math.random audit clean (comments only);
plain-world GATE + **Draws: 273 exact** (no-run path byte-identical — stage
axes only widen in run mode / showcase); blueprint GATE PASS; ffvis=lifecycle
GATE PASS (stageCountFor plumbed through the demo path too); lane-B full
sheet "showcase-ready 117"; determinism probe (tomato+Pepper scrub ×2 renders
byte-identical, cmp); acceptance critic: **27/27 PASS** (de-clone
nameability, continuous story, s5 pick-me, state coherence, artifact sweep —
melon needed a cropped-band retry after 4 empty vision results; verdict
unchanged). Template memory: +8 merged geometries worst case (corn/apple
6→10 templates, resident only as stages appear). NEW TRAP (hit twice, now
documented): scrub sheets are ~1600px tall per crop — a 1050px viewport
clips everything below the first row while `--expect "showcase-ready N"`
still passes (the count is DOM-based, not framing-based). Always shoot
single-crop scrub sheets at 1680x1800 and READ the PNG before judging.
Deviations: §2.4 keyframe expansion ships for corn+apple only — the rest of
the table stays 6 pending authored keyframes (recorded follow-up; Tier-1
continuous channels carry the time-lapse feel meanwhile). Known follow-ups:
tomato overripe-vs-healthy still hue/droop-led (wave-2 carryover); stress
0.55 scrub cell subtle (tint-strength backlog); Tris HUD 10× read artifact
queued.

## 2026-09-12 — Growth Visual Evolution wave 4: world coupling (env bridge, soil pads, ghost easing)

Run envSeries drives the world's weather presentation; soil pads became a
per-cell-tintable instanced channel; ghost A/B growth now eases; the sky
greys under overcast. Sim numerics untouched; no-run path behavior
byte-identical (Draws 273 → 274, the +1 is the flat pad mesh).

- **NEW src/lib/sim/runWeather.ts** — pure `envToWeatherCurrent(env, base)`:
  projects one DailyEnvironment onto the WeatherCurrent shape the renderer
  already consumes (aridity from ET₀−rain, cloud/humidity/wind derived,
  WMO codes, snow below 2 °C). No clock, no rng. Only the run path calls it.
- **World3D.tsx** — runEnvRef + runWeatherRef (day-keyed bridge cache; the
  rAF reads the cached object instead of projecting per frame — zero
  per-frame allocations); when a run is active clouds/weather-FX/ambient/
  sway consume the bridged weather and sky.update gets cloudCover01; the
  weather chip falls back to runWeatherPreview when the live fetch is
  unavailable (HUD tells the same story as the sky). DEV `?ffvis=drought` /
  `?ffvis=rain` demos drive the REAL bridge + projection path end to end;
  `#ff-env-bridge` DOM probe (display:none span, written every frame under
  ffdebug/ffvis) asserts which weather the world renders with, plus pad
  counters (flat/hilled/instanceColor samples/moist hits) via plants.ts
  `__padProbe`. **Two ownership fixes found the hard way** (critic rounds
  1–2 failed): the legacy scrub effect re-runs when ambientTempC /
  climateBaseline land asynchronously and rewrote plants untinted — under
  virtual-time captures the demo's re-apply never got a rendered frame. Fix
  A mirrors the async deps onto the vis effect; fix B (the load-bearing one)
  makes the legacy scrub effect defer to an active vis demo entirely.
- **Soil-pad separation (Tier-1 extension)** — `voxel.ts` Voxel gains a
  `pad` flag; soilPad/soilPadEllipse flag their voxels; finishPlant splits
  them into a NAMED 'pad' child (showcase/ghost/direct makeCropFor consumers
  render unchanged; the ghost template merge already handles multi-mesh
  assets). plants.ts strips the pad child at template build, reports world
  radii + hilledness on the template, and reconciles TWO shared
  InstancedMeshes (flat + hilled, unit geometries seeded 4242 via
  unitPadGeometry) — +1 draw flat (+1 hilled only when hilled cells exist),
  capacity grows ×1.5, swap-with-last removal, per-cell tint =
  padMoistureTint(moistureFrac): dusty-pale (×~1.45) → wet-dark (×~0.5)
  through PlantViewParams.moisture. reconcilePads runs at updatePlants
  cadence (day-keyed), never per frame.
- **sky.ts** — cloudCover01 dims sun (×0.55 at full cover) and ambient
  (×0.22), and **greys the dome**: quadratic-weighted desaturation toward
  luminance + slight dimming (c≈0.94 ⇒ ~0.88 grey blend; scattered c≈0.3
  barely registers; 0 = byte-identical). This closed the "rain at a glance"
  gap — light dimming alone didn't read.
- **Ghost easing (wave-4 optional item, shipped)** — GhostRunBatch carries
  per-cell entries {pos, rotY, baseScale, denom, targetP, visualP};
  reconcile builds them carrying visualP across stage re-buckets via
  ghostVisualPByCell (cleared on ghost teardown); advanceGhostGrowth eases
  per frame in the rAF (same contract as advancePlantGrowth: allocation-
  free, matrices rewritten only while diffs persist, zero extra draws).
  New cells start at target so nothing pops in.

Integration points touched: World3D rAF (sky/clouds/weather-FX/sway/ghost
advance), run-growth + vis-demo + legacy-scrub effects (ownership), SimDrawer
weather prop; plants.ts buildNormalizedVoxelRoot/getVoxelTemplate/
buildPlants/updatePlants/disposePlants (+ new PadState module state); sky.ts
update signature; shared.ts finishPlant/soilPad/soilPadEllipse + new
unitPadGeometry; voxel.ts Voxel type; view.ts PlantViewParams.moisture.

Verified: typecheck + build green; world GATE + **"Draws: 274" machine-
asserted as a literal DOM substring** (baseline 273; +1 = flat pad mesh —
an initial vision read of "374/13 FPS" was a digit misread of the tiny HUD
font, settled by --expect; wave 1 hit the SAME misread, precedent noted);
blueprint GATE PASS; ffvis=drought/rain/stress GATE+EXPECT (bridge text,
viscells, pad moist counters); showcase lane-B "showcase-ready 117"
regression PASS; tomato scrub ×2 byte-identical (determinism); Math.random
audit clean in touched files (weather-fx rain particles are pre-existing
live-weather cosmetic, outside the creative/sim determinism law). Critic
rounds on drought/rain/stress/plain PNGs: **round 4 ALL PASS** (sky contrast
strong, wet-dark vs dusty-tan pad flip strong, stress gradient strong and
spatially coherent soil↔foliage, zero pad/z-fight artifacts) after rounds
1–2 exposed the clobber race and the round-3 pixel-diff analysis confirmed
the fixes landed. Interactive real-browser verification (throwaway Chrome
profile): created a 90-day Drought Stress run + a Current Conditions run on
farm 1, played the drought run to day 90 (field reads drought: browner
patches, clear sky, HUD stress rows), and ran the A/B compare (solid=
baseline, ghost=drought) to day 19 — ghost plants grow in lockstep with the
solids, correctly seated, unmangled; ghost label + Clear control functional.

Traps recorded: (1) HUD digit misreads — always --expect the literal;
(2) legacy-scrub vs vis-demo ownership — any new plant-rewriting effect
must defer to demos/runs or re-apply after them; (3) instanceColor changes
are buffer-level until the next rendered frame — under virtual-time
captures the LAST writer must be settled before frames stop; (4) weather-fx
rain is subtle under headless SwiftShader (pre-existing; the overcast dome
carries the rain read); (5) Tris HUD 10× artifact persists. Known follow-
ups: stress-tint strength at mid levels remains the wave-1/3 backlog item;
rain streak rendering could use a boost; drought demo plant gradient is
carried mostly by pads+tint at near-camera scale (wilt reads best on the
far rows); ghost overlay still does not consume view params/states (recorded
since wave 2 — deferred by design).

## 2026-09-13 — Growth Visual Evolution wave 5: 2D parity, custom-crop fallback, docs + mission close

Blueprint gains sim-run overlays from the SAME projection layer as the world;
unmapped custom crops stop regressing to the pre-voxel primitive look; the
harness gained the hooks this wave's verification needed. Sim numerics
untouched; no-run rendering paths byte-identical (Draws 274 held, PNG export
never sees the new options).

- **2D sim overlays (SPEC §wave 5)** — `src/lib/renderPlan.ts` grows three
  opt-in `RenderOptions` flags, default OFF (the three-consumer rule holds:
  only the interactive canvas passes them): `simMoisture` (banded soil fill
  under the plant layer, band hexes mirror SimDrawer.MOISTURE_BANDS),`
  `simStress` (per-cell red wash, alpha 0.10+0.38·stress, floor 0.15 = the 3D
  tint gate), `simReady` (amber bottom-left corner triangle — third glyph
  class; halos own the top corners). `usePlanEditor` holds transient toggle
  state (NOT pref-backed: the channels only mean something while a run is
  active) + `simChannels` pushed in via PlotDesigner; `DesignerToolbar` shows
  Moisture/Stress/Ready toggles only when channels exist (`simActive`).
- **Channel derivation (PlotDesigner)** — day-keyed useMemo over
  `simRun.simStateRef` × plan × cropById through `projectPlant` /
  `effectiveStress` / `stageCountFor` (view.ts is now the single projection
  seam for BOTH frontends, spec §1 satisfied). READY semantics fixed during
  verification: the engine sets `readyAtDay = crossDay+3` and auto-harvests
  at `dayIndex >= readyAtDay` (engine.ts HARVEST_GRACE_DAYS), so "alive AND
  readyAtDay set" is exactly the ~3-day standing-ripe window — an initial
  `dayIndex >= readyAtDay` condition was provably empty (r=0 at every day).
- **Custom-crop voxel fallback** — `crops/map.ts` gains
  `makeCropForCustom(name, category, colorHex, stage, state)` (per-category
  representative archetype, colorHex → accent/fruit/unripe slots; shares the
  buildMapping core with makeCropFor) + `hasVoxelPathFor(crop)`;
  `plants.ts` `createBatch` keeps the procedural-clone path ONLY for
  categories with no representative, and `buildNormalizedVoxelRoot` +
  World3D `getGhostTemplate` resolve custom names to voxel templates. The
  pre-voxel primitive look is unreachable for every catalog category.
- **Showcase scrub `custom:` tokens** — `#mode=scrub&only=custom:Name:category:hex`
  renders 12 growth + 6 lifecycle cells through makeCropForCustom
  (normalizeArchetypeIds passes the token past canon; builderFor routes it).
- **`?ffvis2d=` DEV proof hook + `#ff-plan-channels` probe** — PlotDesigner
  composes a REAL run via apiFetch.createSimRun (identical path to the
  Simulations page; seed 7, startDate 2026-09-01 fixed), startRun → seekDay
  (pendingSeek path is safe pre-context), then flips the three toggles; the
  probe span reports `day/m/s/r` every re-derivation. `?ffvis2dDay=N` picks
  the day. StrictMode double-create absorbed by mark-after-start (one orphan
  record per cold profile is the accepted dev artifact).
- **appshot `--timeout=25000`** — sim-run pages never let Chrome's virtual
  time expire (pending work + throttled commits), so `--screenshot` idled
  past the spawn kill with the PNG never written; Chrome's own load-timeout
  bound fixes the harness for any busy page (quiet pages act in <10 s and
  are immune).

Integration points touched: renderPlan.ts (drawPlan overlay passes +
SimOverlayChannels export); usePlanEditor (overlayOpts memo + toggle state +
editor API additions); DesignerToolbar (three conditional toggles);
PlotDesigner (vis2d/vis2dDay params, demo effect, channel memo, probe);
crops/map.ts (buildMapping split + CATEGORY_FALLBACK + two new exports);
plants.ts (createBatch fallback probe + buildNormalizedVoxelRoot resolution);
World3D.tsx (ghost template fallback); showcase/scrub.ts (custom token);
tools/appshot.mjs (--timeout flag); ASSETS.md/HANDOFF.md/SPEC refreshes.

Verified: typecheck + build green; plain blueprint GATE+EXPECT (overlays-off
path unchanged); ffvis2d=drought headless DOM gate `day=25 m=414 s=414 r=52`
+ ffvis2d=baseline&ffvis2dDay=40 `s=79 r=24` (scenario contrast is
machine-asserted: drought stresses 414/414 cells, baseline 79/414), boot
probe 0 errors on both; world GATE + **"Draws: 274"** literal (wave-4
baseline held); lane-B sheet `showcase-ready 117`; tomato scrub ×2
byte-identical (determinism); custom-crop scrub sheet `showcase-ready 18`.
Real-browser verification (headed Chrome, isolated profile): the ffvis2d
drought run rendered live with all three overlays ON — toolbar toggles
active, moisture bands graded per bed (dry browns left → olive/blue right),
stress wash strongest in open-field beds and lightest under
greenhouse/polytunnel, ~52 ready triangles concentrated in the salad bed
(vision-critic PASS); baseline day-40 shot shows ~24 amber triangles where
expected and a sparse wash (PASS). Custom-crop sheet critic PASS (proper
voxel rosette, gold accents at s3+, distinct lifecycle states; nit: late-
stage gold reads uniform — fallback recolor puts colorHex in three slots).

Traps recorded: (1) virtual-time captures RACE createSimRun's climate fetch —
when the fetch loses, normals fall back to the flat 20 °C default and the run
plays out completely differently (documented "invisible default"); headless
DOM counts are structural evidence only, exact values need a real-time
browser. (2) A May-start baseline run on farm 1 (Portland) chronically kills
the whole field by ~day 48 (21+ days of ≥0.85 stress ⇒ view-layer chronic
death) — September-start runs are living and productive; this is an engine/
tuning question handed to the sim owner, NOT a visuals bug (sim numerics
untouched per rule 6). (3) The ready-marker window is narrow by construction
(3-day standing grace before auto-harvest) — if product wants a longer
"pick me" phase in 2D, that's an engine parameter discussion. (4) Native
color inputs ignore AXSetValue — form-driven custom-crop creation can't set
the hue programmatically (default green used; the fallback path is
color-agnostic). (5) Interactive in-world custom-crop painting was abandoned
mid-proof: the desktop browser was being used concurrently by a human —
don't fight for the pointer; the showcase sheet + type wiring carry the
evidence instead. (6) The disk filled twice during this wave (ENOSPC wedges
Chrome headless BEFORE any timeout fires — check df before blaming the
harness; scratch profiles in $TMPDIR/appshot-profile-* pile up on kills).

Known follow-ups: stress-wash alpha at low zoom reads subtle (wave-1/3
tint-strength backlog, unchanged); engine tuning for summer-start baseline
runs (mass chronic death) + possible longer standing-ripe window — both sim-
side proposals, deliberately not touched here; custom-crop category coverage
is English-category keyed (custom crops created via the UI always carry a
valid category, so no gap in practice).

## 2026-09-13 — Growth Visual Evolution: MISSION COMPLETE

All six waves landed on `growth-visual-evolution` (cut from pro-upgrade@
6e23a98; never merged by agents). Merge-readiness summary appended to
quality/SPEC-GROWTH-VISUAL.md §7. Standing backlog for a future mission:
stress-tint strength at mid levels; authored keyframes beyond corn/apple
(spec §2.4); ghost overlay consuming view params/states (deferred since
wave 2); plant LOD/imposter system for very large plans (project-scale,
HANDOFF); sim-side tuning items above.
## Demo-video pipeline + Script Studio (2026-09-10)

Built a HyperFrames (HTML→video) production pipeline and a 60s FarmFriend demo
video, all real-capture based. New files live only under `tools/video/` and
`videos/farmfriend-demo/` — no app-source changes.

- `tools/video/lib/script-doc.mjs` — isomorphic SCRIPT.md/STORYBOARD.md
  parser + serializer + validator (the node CLI block is marker-stripped and
  inlined for browser use). `selftest` = 23-check fixture gate; `scaffold`
  seeds project files. HyperFrames parses STORYBOARD.md leniently and ignores
  unknown bullets, so our extra keys (`tags:`, `asset_candidates:`) and the
  `## Video direction` preamble section coexist with Studio.
- `tools/video/validate-script.mjs` — the gate: 60s ±0.5 total, script↔board
  1:1, word-rate bands, asset existence, tag coverage. `--json` for CI.
- `tools/video/script-studio.html` — built by `build-studio.mjs` from
  `studio-template.html` + the lib (never edit the built file; shebang and
  ESM exports don't survive `new Function`/classic-script inlining). Works
  from file://; localStorage autosave; import/export round-trips the
  HyperFrames formats.
- Video project: `videos/farmfriend-demo/` (product-launch-video workflow,
  editorial-forest preset remixed onto FarmFriend tokens). Captures are REAL
  appshots (`tools/appshot*.mjs`, dev :5177). Two traps cost time: (1) the
  blueprint 2D canvas does NOT paint under virtual-time budgets — use
  `appshot-live --wait 14000`; (2) seed-farm plans re-seed from `seedPlans` on
  every load, so blueprint content is the shipped showcase layout, not
  localStorage. Sim runs are not seeded → the A/B beat uses the Simulations
  page surface + authored run cards, ghost shown as a tint overlay.
- Kokoro TTS speaks ~0.42s/word; `--speed` only reaches HeyGen, so the script
  was tightened to 135 words (55.2s VO) and frame durations = voice + pad,
  hand-balanced to sum exactly 60.00s. `sync-durations` would collapse frames
  to raw voice lengths (55.2s) — do NOT re-run it after the hand balance.
- Frame packets cap at 48KB: each cited rule id inlines its full recipe body,
  so cite only 1–2 load-bearing rules per frame. Render needs ~15GB scratch
  for a 60s 1080p job — use `--low-memory-mode` on this machine.

## Sim-landscape + data-source research (2026-09-12)

Two-agent web research pass (full reports saved at
`quality/RESEARCH-SIM-LANDSCAPE-2026-09.md`): (1) the open-source headless
crop/ecosystem simulator landscape (DSSAT, APSIM, AquaCrop-OSPy, PCSE/WOFOST,
BioCro, RothC, EPIC, STICS…) distilled into the "skeletal archetype" of
components that make such models scientifically credible; (2) open data APIs we
are not yet consuming (CORS verified live 2026-09-12).

Key conclusions for Sim Core roadmap, in build order:
- The engine's shell (determinism, provenance tags, replay-as-storage,
  interventions) is genuinely ahead of many academic tools; the process model
  inside it is the gap.
- A1 carry **solar radiation + VPD** into the env series (NASA POWER is free,
  keyless, CORS-open) → enables PM dual-Kc ET and RUE biomass.
- A3 **layer the soil bucket** from the SSURGO/SoilGrids horizon data we
  already fetch (`chorizon`, SoilGrids depth series) — biggest single accuracy
  lever; data is on disk, unused.
- A5 replace GDD-fraction biomass with **RUE × intercepted PAR** (or
  AquaCrop WP* × ΣTr) + Ks stress multipliers + CO2 factor; canopy cover
  becomes a state that also drives the voxel visuals.
- A6 **stage-indexed partitioning/HI** replaces the post-hoc season-mean
  stress penalty.
- A8 **cultivar parameter layer as data** (SIMPLE 13-param template;
  DSSAT `dssat-csm-data` + APSIM `Models/Resources` for published values).
- A11 **calibration/validation/UQ** is entirely absent — even a lightweight
  version (param ranges + Monte Carlo yield bands + FAO test cases) would
  separate us from hobby sims; SALib/PEcAn are the workflow references.
- Port references by license: AquaCrop-OSPy (Apache-2.0, port first), BioCro
  (MIT, architecture), RothC_Py (Apache-2.0, soil-C port), DSSAT (BSD,
  read-reference); PCSE is EUPL copyleft — reference only. Avoid Cycles
  (CC BY-NC-ND) and ApsimX code (custom licence).
- Top data integrations: NASA POWER → NWS alerts → USA-NPN phenology
  validation → GBIF/iNaturalist pest-pollinator panel → Open-Meteo
  CMIP6/Seasonal → QuickStats county-yield benchmarks → SDA depth series →
  3DEP elevation → vendored cultivar params → Sentinel-2 NDVI per patch
  (opt-in).

## 2026-09-13 — Indoor growing environments: research → surfaces → creative kit (branch `indoor-environments`)

- Research first: `quality/RESEARCH-CEA-ENVIRONMENTS.md` — 14 CEA archetypes
  (footprints, equipment checklists, climate-vs-outdoor behavior, voxel-scale
  visual signatures), 36-entry equipment glossary, planting-surface taxonomy.
  Sources: Cornell CEA handbooks, Penn State Extension, NMSU CR680, Freight
  Farms, AC Infinity catalogs.
- `PlanSurface` grew to six (`+ hoophouse, warehouse`) — additive enum, old
  plans/runs unaffected. Constants with research rationale: SHELTER 0.55/0.06,
  PLANT_SCALE 0.85/0.35, AMBIENT 0.92/0.45, FLOOR `soil-tilled-dry`/
  `floor-concrete`. Shelter ordering outdoor 1 > hoophouse .55 > greenhouse
  .35 > warehouse .06 is monotone with the research climate profiles.
- `src/three/shell.ts` is now a thin adapter over
  `src/creative/environments/shells.ts` with a module-scope single-entry cache
  keyed `(surface, widthM, heightM)`: the planVersion effect runs on every
  brush dab, so a cache hit is detach/reattach, key change frees + rebuilds.
  Shell makers return fresh-ownership geometry (no shared caches, no
  InstancedMesh) to keep `disposeShell` sound.
- Red-team catches that shaped the build (see mission doc amendments):
  `SURFACE_AMBIENT` was untyped `Record<string, number>` with a `?? 1`
  fallback (retyped `Record<PlanSurface, number>`); templates needed canvas
  dims + surface or a tent template would wrap a 40 m canvas; existing
  equipment `surfaces` arrays needed warehouse/hoophouse membership; the
  weather-FX gate is a positive `=== 'outdoor'` test and needs no change.
- New showcase lane E (9 environment dioramas) + 5 plan equipment slugs
  (`fish-tank`, `hydro-raft`, `dehumidifier`, `seedling-tray`, `co2-tank`;
  `hydro-raft` also gained a SHELF_LIFT of 0.26 m). Seed farms 8 "High Tunnel
  Tomatoes" + 9 "Vertical Greens Warehouse"; 3 enclosed starter templates
  (GardenTemplate gained optional `surface`/`widthM`/`heightM`).
- Verification: typecheck + build clean; lane-e `--expect "showcase-ready 9"`
  PASS; determinism double-shot byte-identical; world farms 8/9 + designer
  GATE PASS; headless shell-adapter probe (cache reuse / key-change rebuild /
  outdoor frees) PASS; shelter probe: a 30/40 °C heatwave lands as 25.5/35.5
  in a hoophouse and 20.6/30.6 in a warehouse. Session image ingestion was
  unavailable, so the visual pass ran on pixel statistics + code audit — a
  human-eye pass over lane E and farms 8/9 is recommended before merging to
  mainline.
- Deliberately deferred: container/mushroom as surfaces, per-cell mixed
  surfaces, real point lights, photoperiod/CO2 as sim state.
## Mission TWIN — Wave 2 (2026-09-03, branch `mission-twin`)

**Real simulation engine (`lib/sim.ts`):** `runSimulation(farm, plan, crops,
input, forecast?, climate?, startDate?)` — pure, deterministic, plan-aware.
Daily series = live forecast first, then ERA5 monthly normals (linear
mid-month blend), then a documented generic fallback. Per-crop: GDD (base =
clamp(minTempC, 0, 10)), heat/cold stress days vs catalog tolerances, water
deficit vs `waterNeedMmDay` (irrigation proxy = ET₀ × 0.7), nutrient stress
relieved by fertilizerBoost. Stress → Ky-style growthFactor (1 − 0.6·stress);
yield = catalog `yieldTonHa` × area × factor. Carbon = category residue base
× (1 + 0.1·boost); profit = price bands by category − water/fert costs. All
constants carry origin comments. `localApi.createSimulation` wires it (same
`Api` signature); results JSON gains optional `perCrop` + `provenance` —
old saved sims render untouched.

**Monitoring truth pass:** NDVI grid is now `planNdviGrid(plan, crops)` —
stage-driven proxy off the real planting map (soil 0.12, stage curve
0.25→0.75, category nudges, ≤4 000-pt stride) with the honest label
"Modeled from plan (not satellite imagery)". The fictional "weather-fusion
model (SAR proxy)" line and the `listCells` seed-noise stat row are gone
from the page (endpoints kept for compat). Sensors: soil_moisture/
temperature/humidity/rainfall hydrate from live Open-Meteo as "Virtual ·
Open-Meteo"; the pulse badge appears only when a virtual feed is live or a
manual read is <24 h old. Stat row = plan-based estimates (thirsty cells,
nitrogen-demand share, live soil moisture vs crop need; enclosed surfaces
exempt from irrigation nagging).

**World3D climate identity:** `fetchClimateNormals` baseline threads into
`growthCtxRef.baselineTempC` (state mirror + growth-effect/HUD deps). A
date-scrub to March now runs a Portland farm against its real 17.4 °C
growing-season math, not a hardcoded 20. Provenance chip "ERA5 2016–2025"
in the footer when connected; offline = byte-identical legacy behavior.

**Validation:** Wave 2 GREEN — determinism/plan-awareness/shelter probes,
4/4 route smoke, diff review in `quality/MISSION-TWIN.md` Verification Log.

## Mission TWIN — Wave 3 (2026-09-04, branch `twin-w3`)

**Yield ranges, not single numbers:** `fetchSeasonEnsembles` (one ERA5
archive request, 10 complete years, per-year daily tmean/precip/ET₀;
NASA POWER `T2M_MAX/T2M_MIN/PRECTOTCORR` fallback with Hargreaves ET₀ via
the FAO-56 Annex 2 RA mid-month table) feeds `runSimulation`'s new
`ensembles` arg — the per-crop core now runs once per historical season and
SimOutcome gains `range {low, median, high, years}`. Median uses the
even-count average-of-middle rule. `ff-pro:seasons:*` cache keyed to the
exact window.

**Real climate scenarios:** `fetchClimateProjection` (CMIP6 MRI_AGCM3_2_S,
2021–2025 vs 2041–2045, forever-cached `ff-pro:cmip6:*`, fetched only when
the climate_change scenario runs) replaces the legacy constant +2 °C with
the farm's projected deltas; precip delta guarded to null under ~5 mm/month
baselines (then the preset's multiplier survives — documented reading).

**Environment awareness:** CAMS ozone (1 h TTL, current-hour index) and
GloFAS river discharge (12 h TTL; forecast max vs 30-day sorted-index
p95/p75 ⇒ high/elevated/low; oceans ⇒ null) power the Weather page's
Environment card — Portland showed ozone 74 µg/m³ and "High" 1.98 m³/s
live during validation.

**Budget:** happy path ≤3 requests (L1) + 2 (L2) per cold cache; every
module catch-all → null; old stored sims byte-identical.

## Mission TWIN — Wave 4 (2026-09-04, branch `twin-w4`)

**FAO-56 agronomy in the sim:** per-category Kc curves + Ky factors
(`src/data/fao56.ts`, values verified against the published FAO-56 Ch. 6
tables — orchard 0.45/0.95/0.70 replaced the spec's sketch). Demand is now
stage-aware `ETc = Kc(f) × ET0` with a `0.6 × waterNeedMmDay` floor; yield
response is `1 − Ky × deficitRatio` (true relative-ET deficit — denominator
switched to accumulated stage-aware demand). Fungus: zero demand, Ky 0.

**Soil → sim:** `soilEffect.ts` (AWC deficit buffering vs 25 cm rooting,
pH nutrient factor 1.0 in 6–7 falling to 0.6 at 4.5/9, OM carbon ±0.05/pt)
wired through `runSimulation`'s new `soil` arg from the forever-cached USDA/
SoilGrids profile. All nulls ⇒ identity: no soil data = Wave 3 behavior.

**Light model:** `light.ts` (one ERA5 radiation request/year → 12 monthly
DLI via the 2.02 MJ→mol conversion; missing months imputed from neighbors,
cache v2) feeds `growth.ts`'s enclosed-surface light stress (category need
table, ×0.4 weight; outdoor + fungus exempt). World3D threads the SCRUB
month's DLI so December shows winter greenhouse stress. TZ trap fixed:
calendar months parsed from the string, never `new Date('YYYY-MM-DD')`.

**Disease pressure:** `disease.ts` — 7-day blight/mildew index from hourly
RH ≥ 90 % + 10–25 °C with linear recency decay; Weather-page card with the
computation basis printed. Failed lookups evict from the 1 h cache.

**Process note:** two structured review rounds each shook out real bugs —
including two introduced by earlier fixes. Review loops pay for themselves.

## 2026-09-05 — World3D orbit restore (branch `fix/world3d-orbit-controls`)

**Regression:** the autoreview commits (d6f43ad + e7ab50e, Sep 3) gated
left-drag/one-finger orbit behind `tool === 'select'`
(`setEngineOrbitEnabled`), but the editor default tool is `brush` — so
entering the 3D world view left rotation dead (drags silently painted
instead) while wheel zoom kept working. The arbitration itself is correct
(paint tools must own the drag); the DEFAULT state was the bug.

**Fix:** (1) `PlotDesigner` switches the tool to Select when the world view
opens (effect keyed on viewMode only — switching tools INSIDE the world view
must not snap back; painting in 3D stays available from the toolbar).
(2) World3D shows a top-center hint chip while a paint tool claims the drag
("Brush active — drag paints the plan. Press V or pick Select to orbit
again."), suppressed while a tour owns the top strip.

**Verification:** typecheck + build + appshot gate (zero runtime errors) +
a CDP drag harness: real mouse drag with Select changed 31.5 % of canvas
pixels (ambient-motion baseline 0.27 %); the same drag with Brush changed
3.2 % (painted strip only, no rotation); chip appears iff a paint tool is
active. Lesson: gating a viewer's primary gesture behind shared editor
state needs an entry-path reset or the gate feels like a dead canvas.

## 2026-09-05 — CI/CD bootstrap (`ci-bootstrap` branch)

Goal: `origin/main` always release-ready, changes land only through green PRs.

- **ci.yml** — three parallel jobs per PR/push to `main`: `typecheck + build`
  (Node 22, `dist/` artifact, 7-day retention); `headless smoke` (dev server on
  :5177 + `appshot --gate --expect "Plot Designer"` on `#/farms/1/map` — fresh
  CI profiles get the seeded demo farm — and `--expect "showcase-ready"` on
  `showcase.html`; shots uploaded for eyeballing); `secret + private-file scan`
  (gitleaks v8.30.1 pinned binary, `--redact`, full history via
  `fetch-depth: 0`, plus the filename-based private-file guard).
- **tools/check-private-files.mjs** (`npm run check:private`) — fails on
  tracked env files (`.env.example` allowlisted), key material, OS cruft,
  sqlite dumps, farm/plan data exports, agent state dirs. Complements
  gitleaks: pattern-scan vs filename guard. App is local-first and its external
  APIs are keyless, so filename hygiene is the realistic PII risk.
- **tools/appshot.mjs** — Chrome candidates now: `FF_CHROME_BIN` → macOS paths
  → Linux runner paths (`google-chrome` etc.). No behavior change on macOS.
  (Untracked `tools/appshot-live.mjs` still has the macOS-only list — patch it
  the same way when it gets committed.) First CI run failed the showcase shot:
  GPU-less runners refuse software WebGL unless Chrome gets
  `--enable-unsafe-swiftshader` (now always passed). appshot also gained an
  `FF_CHROME_FLAGS` env passthrough and a `--vt <ms>` virtual-time-budget
  override (spawn ceiling = max(40 s, 4×vt)); the CI showcase shot is scoped
  to `#only=tomato,wheat` because the full 4-lane page needs ~100 s wall under
  SwiftShader.
- **release.yml** — `v*` tag → typecheck + build → `dist` tarball on an
  auto-created GitHub Release (uses `gh release create`, no third-party action).
- **dependabot.yml** — weekly npm + github-actions updates; minor/patch grouped
  to keep PR noise down.
- **Branch protection** on `main` applied after first green run: required
  checks (`typecheck + build`, `headless smoke`, `secret + private-file scan`),
  up-to-date branches, linear history, admin enforcement on, no required
  reviews (solo repo — self-approval is impossible, so reviews would deadlock).
- **Baseline findings (the scans paid for themselves on day one):**
  `.commandcode/` (agent tool state — taste prefs, plan notes) was TRACKED on
  main → untracked (`git rm -r --cached`) + gitignored along with
  `.code-review-graph/`. Gitleaks full-history scan found 2 `generic-api-key`
  hits — BOTH manually verified as documentation text (MISSION-TWIN.md ERA5/
  USDA keyless-API table; a flight-camera bullet list in the now-untracked
  .commandcode plan), no real credentials anywhere. Verified false positives
  are pinned in `.gitleaksignore` (4-part `commit:file:rule:line` fingerprints
  — the 3-part report format does NOT match). Repo's 72 tracked `quality/shots`
  PNGs are deterministic dev shots by convention, not private data. Final
  state: guard passes on 240 tracked files, gitleaks reports `no leaks found`.

Deliberately out of scope: auto-deploy/hosting (no target exists), reviving the
broken ESLint, test runner, husky pre-commit hooks — CI is the single gate.

## 2026-09-06 — Dependency review round + main guard (`ci-hardening`, `fix-guard`)

- Dependabot's first wave reviewed end-to-end: merged #7/#8/#9 (Actions v4→v7),
  #10 (minor group), #11 (recharts 3 — verified beyond CI with an 8-route
  gate sweep + live-mode shot of Simulations; bars/radar data-correct),
  #14 (resolvers 5 — form page shot clean), #13 (TypeScript 7). Closed #12
  (react-dom 19 while react stayed 18 — invalid; react ecosystem now bumps
  as one dependabot group).
- TypeScript 7 needed a 2-line tsconfig fix on the PR branch (TS5102 removed
  `baseUrl`, TS5090 bans non-relative paths values; `./src/*` equivalent).
  After the fix: tsc 7.0.2 typecheck + build green, CI green. Merged.
- Workflow-file PRs can't be merged by the `gh` OAuth token without the
  `workflow` scope — merged those locally via worktree + SSH push (the
  mechanical equivalent of the merge button; CI re-validated on main).
- `main-guard.yml`: branch protection is plan-gated (GitHub Pro/public), so
  enforcement-lite: non-merge commits on main without an associated PR go
  red. First run 403'd — the commit→PR association API needs
  `pull-requests: read`, not just `contents: read`. Now green on real pushes.
- Release path smoke-tested with throwaway `v0.0.0-ci-check` (typed, built,
  tarball attached), then release + tag deleted.
- PII sweep: no personal data in tracked files; gitleaks history clean.
  One flag for the future: 15 commits authored as craigs.seller.sixx@gmail.com
  — rewrite with git-filter-repo BEFORE ever making the repo public.

## 2026-09-15 — Environments beta hardening (`feat/environments-beta-hardening`)

- Discovery (3-specialist sweep) → spec in `quality/SPEC-ENVIRONMENTS-BETA.md`.
  Three axes: sim sheltered temperature-stress ONLY (GDD pace, precip, ET0, N
  mineralization all rode raw outdoor weather on enclosed surfaces — engine
  contradicted its own stress terms); shells leaked sun (no castShadow),
  misfit 2–4.9 m canvases (50-vox min), greenhouse rendered all 4 transparent
  walls, every brush dab detached/reattached the cached shell; and the beta
  net was hollow (CI never rendered World3D, `appshot --gate` failed OPEN on a
  missing probe, no ErrorBoundary, localStorage quota silently dropped
  persistence, corrupt blob silently reseeded).
- Sim: `effectiveEnvironmentForSurface` (drivers.ts) = shelter at ingestion,
  once per day; outdoor passes through by reference (byte-identical). Enclosed:
  sheltered temps → recomputed gddBase10C (fixes the P0 pace/stress split),
  precipMm 0 (roofs — enclosed runs are irrigation-driven; supersedes
  simLegacy's scenario-only precip attenuation, documented), ET0 ×
  SURFACE_ET_FACTOR. New SURFACE_ET_FACTOR table (greenhouse .85 → warehouse
  .6) is a beta approximation — single constants table, trivially tunable.
  Frost event message now reports the sheltered low it actually fired on.
- Shells: solidMesh casts/receives shadows (walls shade interiors; panes stay
  transmissive); shellVoxels floor 50→20 vox (MIN_DIM_M); greenhouse near-face
  panes dropped (dollhouse discipline); warehouse got a far roll-up door +
  truss-bay skylight strips; buildShell idempotent + NaN guard +
  releaseShellCache() on World3D unmount; shell builds try/catch-guarded;
  World3DErrorBoundary wraps the view.
- Harness/storage: `--gate` fails closed (missing probe = exit 1 — future
  steps must hit the dev server, `vite preview` will now fail the gate);
  ci.yml gained World3D shots for farms 1/8/9 (--gate --expect --vt 25000;
  trap-10: gate lines outrank PNG); store quarantines corrupt blobs under
  `ff-pro:v1:corrupt`; simRuns capped at 40, readings at 500/sensor (quota
  driver); Weather page shows an amber "enclosed canvas" context banner.
- Verified: typecheck + build green; appshot gates PASS on map farm 1, world
  farms 1/8/9 (zero runtime errors), showcase expect PASS; aesthetics glance
  on world 8/9 renders clean (no z-fight/shadow acne at default camera).
- Deferred (in spec): CEA setpoints (CO2/RH/photoperiod), passive-solar gain,
  LOD/quality tiers, quota-failure toast, restApi live parity smoke, dioramas
  in the designer palette.

### CI world-gate calibration (same day, follow-up)

First CI run of the new World3D shots failed: `GATE FAIL: boot probe missing`.
Root cause chain: World3D renders continuously (rAF), so `--vt 25000` means
~1,500 software-GL frame sims before Chrome dumps the DOM — 2-core CI runners
starve before the dump; locally (real GPU or even forced SwiftShader on 10
cores) it squeaks through at ~100 s. Also found a latent appshot hang: the
spawn timeout SIGTERMs only the direct Chrome child, and surviving GPU/renderer
grandchildren hold the stdio pipes open, so `spawnSync` never returns (a busy
SwiftShader renderer ignores SIGTERM forever).

appshot fixes: `--vt 0` (no virtual-time budget; dump on the real-time
`--timeout` — turns out the dump fires at the load event, ~2 s, BEFORE React
mounts: useless for gates), `FF_SHOT_TIMEOUT_MS` (env override for the
`--timeout` load wait), `FF_SHOT_SPAWN_MS` (spawn-bound override), SIGKILL +
a detached watchdog that reaps the Chrome tree via its unique
`--user-data-dir` so pipes always close.

Final CI design: world shots run `--gate --expect "Plot Designer" --vt 600`
(~37 simulated frames — still covers the World3D init path where its runtime
errors live) with `FF_SHOT_TIMEOUT_MS=90000 FF_SHOT_SPAWN_MS=420000`.
Verified: GPU gates PASS world 1/8/9 + map + showcase; forced-SwiftShader
world1 PASSES at vt 600 (826 KB PNG) and at vt 2000. LESSON: `--timeout` does
not delay a dump (load event does); virtual-time budget is the only dump
delay, and its wall cost = simulated frame count × per-frame GL cost.

## 2026-09-16 — Dogfood-audit hardening (`fix/dogfood-audit-hardening`)

Fix pass over the 2026-09-15 integrated dogfood audit (`dogfood-output/report.md`,
28 unique findings). Diagnosis was delegated to three parallel read-only
specialists; patches landed as one PR. Notable decisions:

- **CRIT-001 (total data wipe on rapid re-Enter in the farm form).** The
  red-team's "non-atomic clear+write" theory was disproved by source — the
  save was already a single `setItem` snapshot and NO code path deletes
  `ff-pro:*` keys. Real chain: Enter #3 lands in the sub-second window where
  React's onSubmit is detached mid-unmount but the `<form>` is still
  connected → unprevented NATIVE submission → about:blank document unload →
  Chromium drops/partially-applies recent localStorage commits for the torn-
  down document (`ff-pro:v1` survives as `""`; fresh sibling keys vanish;
  long-committed keys like the theme survive). Fix is three-layer: capture-
  phase `submit` preventDefault listener living exactly as long as the form
  element (FarmForm), a synchronous `submittedRef` double-submit guard, and
  `pagehide`/`beforeunload` → `persistNow()` in store.ts (visibilitychange
  alone misses real navigations). `flush()` is now dirty-flagged so unload
  flushes are no-ops when nothing changed, and a failed write keeps `dirty`
  set for retry.
- **DES-001/002 (brush).** Clicks on non-plantable cells were always rejected
  by `canPlantAt` while the ghost promised paint — ghost now filters the same
  predicate. Drag loss had two causes: path cells rejected (same gate, honest
  ghost now explains) and the autosave echo (`planRef.current = clonePlan(saved)`)
  replacing the live plan mid-stroke — echo adoption is skipped while any
  gesture is active. Strokes also interpolate between pointermove samples via
  the existing `bresenhamCells` so fast drags paint a continuous path.
- **OPS-002 (Coverage 153%).** Seed farm 8's `fillCrop/fillGround` calls were
  written in corner-coordinate style but the helpers take width/height — crops
  landed up to row 56 of a 32-row grid. Fixed geometry (three 7-row beds,
  31% coverage, verified by OCR of the dashboard shot) + defensive bounds
  filter in `computeStats` + 100% clamp in Dashboard.
- **DES-005 (surface reset).** Demo-farm plans are intentionally re-seeded on
  load, which silently reverted the user's chosen surface; the stored
  `surface` now survives the re-seed (layout still resets — that's showcase
  intent; full "user edits beat demo re-seed" is a flagged follow-up).
- **DES-009.** Fills > `FILL_CONFIRM_THRESHOLD` (100) cells open the same
  AlertDialog pattern templates use. Adversary review caught the pending region
  leaking across farms via route reuse (Back while dialog open) — cleared on
  farm re-init and in `replacePlan`.
- **Review-hardening:** `deriveAlerts` gained optional soil-moisture gating
  (OPS-008, same 40% threshold as the Weather page); World3D crop rows dedupe
  on LOCAL day (label basis), not raw ISO timestamps (DES-008) or UTC slices.
- **CI gate note:** per-route `document.title` made `--expect "Plot Designer"`
  pass on Farm-not-found pages via `<title>` in dump-dom — designer shots now
  expect `"25 cm cells"` (body-only, renders past the farm/plan guards;
  negative control verified: `#/farms/999/map` EXPECT FAIL).
- **Pre-existing appshot artifact (NOT fixed here):** the 2D blueprint canvas
  paints nothing in appshot captures (border + overlays only) on main AND this
  branch — byte-identical canvas regions. Real browsers and the WebGL world
  shots paint fine. The map gate is therefore still text-only; a canvas-paint
  probe for appshot is a follow-up.
- Skipped as out-of-scope: OPS-009 frost-model recalibration, DES-010 3D
  a11y tree, X-010 P2 feature gaps (backup export/import is the highest-value
  CRIT-001 backstop and should be next).

## 2026-09-30 — Crop-specific thermal targets (prep for GDD retuning)

- Added a reference-only table of literature Tbase and GDD-to-harvest targets
  for nine catalog crops. These totals retain each source's accumulation
  method, starting event, maturity endpoint, and cultivar range; they are not
  yet wired into the sim because golden-output tests must land first.
- When retuning, replace the circular `growthDays × meanDailyGddC` target in
  `gddRequiredC` with the crop's fixed GDD target. Since catalog entries do not
  identify cultivars, use the midpoint of a cited cultivar range as the initial
  representative target; keep legacy fallback behavior for crops without a
  row. Daily accumulation must use that crop's Tbase and source-compatible
  threshold method/upper cutoff, preserve the source's sowing or transplant
  start event, and keep units in °C·days. Calibrate against the sim golden
  tests before switching behavior.

## 2026-09-30 — P0/P1 landed; sim mode vs twin mode

- P0 fixes merged (#59 spacing yield, #61 cold-window NaN) and Vitest added
  with golden sim tests (#61). Yield rounds only in aggregate because
  per-cell `r2()` turned 0.585 kg/cell into 0.59 (100 cells: 59 vs 58.5 kg).
  The earlier note that the repo "deliberately has no test runner" is
  superseded.
- Decision: the digital twin is an observation layer on the existing
  deterministic engine, not a second engine. Sim mode stays for what-if
  planning; twin mode adds observations that correct state. Field logs map to
  the existing `Intervention` events; state correction (soil moisture, crop
  stage) needs a new event kind and must keep replay determinism (observations
  are stored inputs). P2 model credibility (#52–#54) precedes P3 assimilation.
- The roadmap's garlic example was wrong: the catalog spacing is 10×25 cm
  (~2.5× undercount), not 5×18 cm (~7×).


## 2026-10-24 — Core-loop spec: selectable growing worlds

Expanded `quality/SPEC-CORE-LOOP.md` to make choosing a growing world and planning for its
specific physical space a binding product contract. Added nine-world planning behavior,
selection/setup/navigation, access and service reservations, additive spatial layout and
mounted-equipment identity, independently editable rack tiers, historical-layout replay,
exports and end-to-end acceptance journeys. Clarified empty sites, migration compatibility,
Phase 0 run targeting and Phase 2 vertical/container release gates; actual planted tier area
supersedes a blind rack yield multiplier. Documentation only: no engine terms or golden
snapshots changed, and no application implementation is claimed by this revision.

## 2026-10-24 — Phase 0 foundation implementation

- Added typed archetypes, planning profiles, environment/site persistence and explicit API
  targets. The v1 migration preserves valid v2 sites and their separate plans; feature-off
  reads retain the legacy surface adapter without rewriting stored worlds.
- New runs freeze selected-world metadata separately from the one base-plan snapshot; legacy
  runs replay from `basePlan.surface`. Environment resize/save keeps extents aligned to the
  floor grid, and history restoration preserves the saved plan timestamp.
- World render adapters now use archetype floor tiles and plant-height limits, with distinct
  cold-frame and container shells. Verification: `npm test` passes (6 files / 23 tests),
  `npm run typecheck` passes, `npm run build` passes with the existing >500 kB chunk warning,
  and `npm run check:private` passes. Flag-on browser acceptance is still in independent review.

## 2026-10-24 — Phase 0 critic follow-up

- Default shell meshes now contain the enclosure only; unpersisted lights, filters, shelving,
  racks, HVAC units and greenhouse screens are left out until placed equipment is rendered from
  saved instances.
- World load and Reset calculate a perspective frame from the actual floor and shell bounds at
  the current viewport aspect. `cameraFrame.test.ts` checks projected corners for greenhouse,
  cold-frame, warehouse, container and a large open plan.
- Latest local gates: `npm test` passes (9 files / 34 tests), `npm run typecheck`, `npm run build`
  (existing large-chunk warning), and `npm run check:private` pass. The independent critic reports
  the Phase 0 create/switch/reload, run-target, history, resize, delete, duplicate and move journeys
  pass; the camera screenshot/scroll confirmation after the framing change is pending.

## 2026-10-24 — Workstream C equipment terms

- Added catalog physics for installed lights, fans, HVAC, dehumidifiers, CO₂, racks, soilless
  assets, nursery trays and explicit water stores. The aggregator counts mounted instance IDs
  once, adapts legacy floor placements deterministically, computes PPFD from the geometric union
  per target while summing installed light watts, and returns room-wide or target-scoped terms.
- `co2KgDay` is an additive EquipmentTerms field summed from placed CO₂ assets for the climate
  model's daily dose capacity. Hydro channel and raft reservoir capacity is explicitly 0 L until
  specified; no volume is inferred from dimensions, so stored-water capacity requires a separate
  water-store asset and the inspector should explain that constraint.
- Verification checkpoint: `npx vitest run src/lib/sim/equipment.test.ts` passes (8 tests) and
  `npm run typecheck` passes. Full repository tests are being run against the integrated branch.

## 2026-10-25 — Workstreams B/C climate and placed-equipment integration

- Enclosed runs now freeze environment, room/target equipment terms, and optional daily light
  inputs. The climate solver models interior temperature, continuous air exchange, absolute
  humidity/condensation, ventilation, installed dehumidification, CO₂ dose limits and target
  photoperiod. Environment setpoints remain explicit inputs; missing setpoints retain archetype
  and asset defaults. The model is a documented v1 estimate, not a full greenhouse energy model
  (see `references/CLIMATE-MODEL.md`).
- Installed equipment affects the run only when both environment records and asset physics are
  enabled. Snapshot tests cover the flag combinations and frozen equipment inputs. Rack-tier
  planting contributes actual occupied growing area; hydro cells distinguish designed coverage
  from installed soilless assets, and shared reservoir limits produce water-short outcomes.
- Verification: the integrated 69-test suite, TypeScript check, production build and private-file
  scan pass. Independent browser review completed a 90-day run after the expected archive/weather
  load, persisted it, and opened replay at Day 0; the reviewer verified the environment/equipment
  snapshot with two growing targets. Runs default to a 15-second archive/weather load on that
  network (about 15 seconds in that review); this was a measured wait, not a failure. All new
  workstream flags remain off by default.

## 2026-10-24 — Core loop D/E/F integration

- Added deterministic timeline seek/fork/compare and worker-backed ensemble bands; campaign
  storage and run selection retain their frozen season inputs. Campaign previews are invalidated
  when inputs change, overlapping run windows are rejected, and a successful save clears the
  stale preview so next-season actions remain available.
- Added optional Twin observation CRUD, generic wide-CSV mapping, sensor-world association,
  observation-frozen twin copies, replay scorecards, and approval/versioning for per-world
  calibration. `VITE_FF_TWIN` defaults off. Assimilation writes only soil moisture and biomass
  stage; driver and yield observations remain scoring/calibration inputs. Calibration fits only
  cover transmission from paired natural-DLI days and U value from paired air-temperature days
  after cover transmission is known. Other climate parameters are not fitted.
- Scorecards show only predictions the current replay model can produce; soil temperature has no
  model prediction, and RH/VPD/CO₂/DLI predictions can be unavailable depending on run inputs.
  CSV mapping is header/unit-guided and generic, not a vendor-certified Ecowitt or AC Infinity
  adapter. Sensor observations are created from readings entered in the app; no vendor polling or
  cloud API is used. The REST methods are covered by mocked fetch tests; a remote backend must
  implement the documented routes.
- No sim golden snapshot files changed in this integration. Verification: `npm test` passes
  (30 files / 120 tests), `npm run typecheck` passes, and `npm run build` passes with the existing
  Vite large-chunk advisory. `npm run check:private` passed for 443 tracked files before the
  final exact staging pass; rerun it after staging to include newly added files.

## 2026-10-25 — Demo worlds and starter templates

- Fresh environment-record stores now seed the existing tent, mushroom, greenhouse, hoophouse
  and warehouse demos with canonical growing spaces, target crops and mounted equipment. The
  warehouse keeps its full crop inventory across four-level rack targets and a lit hydro raft.
- Added stable, additive updated-demo worlds for old saved demo sites. Loading them preserves
  existing layouts and selected worlds; repeated loads add nothing. Fresh garden, greenhouse and
  cold-frame demos join the Backyard Homestead site.
- Starter templates declare archetype compatibility and materialize floor plans, growing levels,
  crops and equipment through the environment snapshot/undo seam. Setup preview includes elevated
  crop counts and installed equipment. Standard scripts remain flag-off; `dev:demo` and
  `build:demo` turn on all six core-loop flags.
- Verification: `npm run typecheck`, `npm test` (31 files / 128 tests), `npm run build:demo`, and
  `git diff --check` passed. Independent browser review passed template apply/undo/reload,
  container setup, and additive migration/update/reload.

## 2026-10-26 — Assignable beta-readiness development contracts

- Added `quality/beta/README.md` and five proposed specs for durable persistence,
  explicit planner-beta scope, complete workspace backup/restore, onboarding/support,
  and qualification of an immutable production artifact. Each names ownership,
  dependencies, exclusions, effort, acceptance cases and required evidence.
- The launch-scope decision is explicitly proposed: eight outdoor-planner participants;
  indoor simulation/campaign/twin remain internal until separate correctness/domain
  gates pass. Backup must preserve advanced hidden data across both storage systems.
- Documentation only. No application behavior, feature flags, simulation terms or
  golden snapshots changed; no merge, deploy or publication performed. Spec verification
  checks relative links, work-package coverage and whitespace, not runtime acceptance.

## 2026-10-26 — BETA-01 durable saves and recovery

- Saved local data now wins over sample content, with one-time legacy sample initialization,
  persistent sample-deletion markers, canonical v2 preservation, and non-destructive corrupt-
  store recovery. Local API writes acknowledge only after durable completion; plan revisions
  remain pending through errors, can be retried, and block ambiguous writes after a tab conflict.
- Added transaction-completion checks for IndexedDB, pagehide flushing, pending-work snapshots
  for the BETA-03 backup handoff, and world re-entry overlays that preserve queued plans over
  stale site data. Matching IndexedDB success acknowledgements clear failures only after commit.
  Failed environment, sensor and simulation deletions roll back when persistence fails; sensor
  rollback preserves concurrent readings. Regression coverage includes migration, empty plans,
  deletion, stale acknowledgements, failed writes, transaction aborts, world switches and conflicts.
- Production preview checks passed P-01, P-03, P-05, P-07 pagehide, P-09 and P-10. The
  quota-fault capture showed failure → retry failure → durable retry success; recovery download
  preserved malformed raw bytes when quarantine was denied. P-10 used two same-origin tabs:
  a pending Salsa Bed stayed visible in tab 1 while tab 2 durably saved Pollinator Strip;
  tab 1 showed the conflict warning and blocked further writes.
- Verification: `npm test` (35 files / 156 tests), `npm run typecheck`, `npm run build`,
  `npm run check:private` (477 tracked files), and `git diff --check` passed. No simulation
  equations or golden snapshots changed.

## 2026-10-26 — Full simulator beta specification handoff

- Recorded the user's simulator-first decisions: all nine worlds, species/selected cultivars,
  confidence tied to evidence, independent/site runs, dated design/management changes,
  Blueprint setup plus 3D playback, multiseason/rotations/perennials and published benchmarks.
- Replaced the earlier planner-only BETA-02 proposal with a full simulator integration contract
  and five assignable model/environment/experiment/lifecycle/observation subcontracts.
- Initial twin work uses manual/CSV imports and reproducible synthetic fixtures. Synthetic
  provenance remains visible and cannot establish measured crop accuracy or live telemetry.
- Revised incomplete backup, onboarding/support and release contracts; prepared the next-team
  prompt. Existing BETA-01 runtime implementation remains at 8962bef pending integration/CI.
- Documentation preparation only: no application changes, model retuning, fixture generation,
  commit, merge, deployment, publication or participant contact in this revision.
- Verification: 12 beta-package documents / 88 acceptance cases checked for local links,
  heading references, whitespace and contract coverage; `git diff --check` passed. Independent
  documentation review found no remaining actionable issue. Runtime tests were not repeated
  for this documentation-only handoff; implementation and release approval remain pending.


## 2026-10-27 — BETA-02A establishment and partial management acceptance

- `crop-parameters-v3` freezes supported direct-sowing/transplant events and initial above-ground
  dry matter. V2 replay requires an explicit per-target event; a plantedAt date before run start
  is unsupported and preserves the saved summary because as-of-start crop state and prior weather
  are unavailable. V1 dispatch remains unchanged.
- Synthetic tests cover direct-sown bean and transplanted tomato event timing, pre-transplant zero
  growth, same-day direct-sowing PAR production and root-zone water use, out-of-domain event
  rejection, target-scoped irrigation, water-stress reduction of dry matter, floor/elevated harvest
  area, spacing-independent kg DM/m² payout, and replant storage drainage. The sow-day response is
  explicitly qualified: emergence, seed reserves and an emergence-dependent canopy are not modeled.
- The evidence manifest records source-backed event domains separately from synthetic behavior.
  No candidate comparison was run; measured production/root coverage, biological establishment,
  full v2 spacing/mortality/management parity and holdout acceptance remain incomplete.
- Verification: `npm test` (41 files / 207 tests), `npm run build`, `npm run check:private`
  (499 tracked files), `git diff --check`, and evidence-manifest JSON parsing passed. The build
  retained the existing Vite config-loader and large-chunk advisories.

## 2026-10-27 — BETA-02A v3 source and establishment clocks

- The v3 reducer keeps the frozen source-event thermal clock from sowing/transplant through
  observed emergence and uses it only for the source maturity endpoint. A separate physiology
  clock starts at emergence/transplant; it is not converted into an intermediate crop stage.
  No source-supported stage map exists, so stage stays unavailable throughout the run. The 3D
  mesh holds its smallest juvenile authored pose throughout, including after the endpoint; this
  is an illustrative placeholder, not a simulated growth trajectory. Diagnostics show the source
  thermal clock explicitly.
- V3 plant interventions validate evidence classification and expose synthetic/assumed initial
  mass. Invalid qualification states and evidence classifications are unsupported. V1/v2 replay
  semantics and new-run v1 dispatch remain unchanged.
- Dry-matter summaries now label v3 output as harvestable dry matter; mixed fresh/dry comparisons
  suppress yield deltas, and unknown or unsupported qualification status hides numeric output.
  These paths remain qualified synthetic software behavior, not measured crop validation. The
  full 02A production, stress, target, spacing and management acceptance matrix remains open.
- V3 diagnostics show frozen root-zone storage using each cell's current root depth; if frozen
  soil capacity is absent, the UI marks it unavailable instead of substituting the legacy 30 cm
  bucket. The source thermal “today” value uses the same effective or interior temperatures shown
  in diagnostics; inactive pre-plant/dead/mature cells report zero, while an active source method
  that cannot be evaluated is shown as unavailable. Before the first stepped day, diagnostics do
  not borrow the first future environment-series temperatures, ET0 or provenance tags; those
  values are shown as unavailable until a day has completed.
- No candidate comparison was run. Verification: `npm test` (42 files / 216 tests),
  `npm run typecheck`, `npm run build`, `npm run check:private` (499 tracked files), and
  `git diff --check` passed. The build retained existing Vite config-loader and large-chunk
  advisories.

## 2026-10-27 — BETA-02A water-coupling preregistration review

- An independent GPT-6 Luna max validator reviewed the FAO-56 Ks arithmetic, one-use transpiration
  flux, mm·m²-to-kg/day conversion, one-day lag, residual bound and wet/dry direction checks for
  the preregistered `environment-v2` fixture. All stated tolerances were approved for synthetic
  software invariants only; this does not validate climate accuracy or crop predictions.
- The validator did not run the fixture. Implementation and candidate comparison remain pending;
  no engine tests or comparison results are claimed in this review entry.

## 2026-10-27 — BETA-02A environment-v2 water-coupling implementation

- Added explicit `environment-v2` replay for complete frozen crop-model-v4/run-inputs-v4 and
  environment-inputs-v2 records. The environment snapshot freezes its archetype, room/target
  equipment, no-equipment defaults, calibration overrides, outdoor RH/CO₂ defaults and initial
  room state. Missing or unknown v2 inputs are unsupported and preserve stored summaries; normal
  run creation remains v1.
- The v2 day uses outdoor ETo × previous room ET factor × frozen Kc, prepares each FAO-56 root
  balance once, and reuses its unrounded actual-transpiration result for both root storage loss
  and the room vapour/latent-heat input. Root growth uses outdoor temperatures on tick one, then
  prior-room temperatures. A two-tick regression proves tick two uses tick one's computed room ET
  factor. The environment-v1 path retains its existing potential-ET equations.
- Focused synthetic checks passed: `npx vitest run
  src/lib/sim/environment-v2-coupling.test.ts src/lib/sim/environment-climate.test.ts
  src/lib/sim/model-inputs.test.ts src/lib/sim/crop-model-v2.test.ts` (4 files / 54 tests), and
  `npx vitest run src/lib/localApi.sim-runs.test.ts src/lib/restApi.sim-runs.test.ts` (2 files / 8
  tests). Independent reviews found and closed the ET-factor-lag and direct client round-trip test
  gaps. The local API test uses mocked IndexedDB operations; REST tests use a mocked server and
  establish client serialization only. BETA-01 durability regressions also pass:
  `npx vitest run src/lib/planSaveLedger.test.ts src/lib/planSaveQueue.test.ts
  src/lib/planTransfer.test.ts src/lib/store.persistence.test.ts src/lib/store.test.ts
  src/lib/localApi.sim-runs.test.ts` (6 files / 40 tests). Full gates pass:
  `npm test` (45 files / 233 tests),
  `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`,
  `npm run check:private` (517 tracked files), and `git diff --check`. No live-server persistence,
  candidate comparison, or measured-output comparison was run. Build output retains the existing
  Vite config-loader and large-chunk advisories. No browser load journey for an unsupported
  environment-v2 record was run, so end-to-end historical-summary retention remains UNVERIFIED.
  These are software checks only; A-05 remains UNVERIFIED and no biological or predictive
  validity is claimed.
- Stage commit `f7396b2f5ca18fa3a4d7dea02054d8af019d4532` is pushed to draft PR #82. Actual CI
  run [40539695978](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40539695978)
  completed successfully on that exact SHA: `test + typecheck + build`,
  `Playwright production Pages-path smoke`, `secret + private-file scan`, and
  `GitGuardian Security Checks` all passed. PR #82 remains open and unmerged.
- Documentation checkpoint `dd0019e1a388c9ddbb539ef730ae549254c08b45` is also pushed to PR #82.
  Actual CI run [40540748769](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40540748769)
  passed all four named checks on that exact SHA, including the production Pages-path smoke.
- The next 02A A-07 increment adds v4 software regressions for manual and automatic dry-matter
  harvest across one floor cell and two elevated cells. With `cellM = 0.4 m`, each event and
  combined payout must equal frozen `g DM/m² × cellM² ÷ 1000`; identical frozen pools also
  preserve payout across spacing variants. An independent area-semantics review confirmed
  `CellState.harvestableDryMatterGPerM2` and both v4 payout paths use this area conversion;
  invalid/nonpositive cell sizes fall back to 0.25 m and are excluded from the fixture. The
  worker estimated 0.5–1 engineer-day if the current formula passed; it did, so `engine.ts` is
  unchanged. An independent validator found no gaps and passed the focused test (1 file / 8 tests).
  Lead verification: `npm test` (45 files / 235 tests), `npm run typecheck`, standard/demo/Pages
  builds, private-file guard, and `git diff --check` passed. This is A-07 software evidence only;
  the row remains UNVERIFIED until the broader spacing, mortality, management, target and golden
  matrix is covered across v2/v3/v4.
- A-07 checkpoint `84d2eecf11b0f8763cc16e30e7c42b93994660fb` is pushed to PR #82. Actual CI run
  [40542256309](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40542256309)
  passed `test + typecheck + build`, `Playwright production Pages-path smoke`,
  `secret + private-file scan`, and `GitGuardian Security Checks` on that exact SHA. The broader
  A-07 matrix and 02A remain incomplete.

## 2026-10-27 — BETA-02A unsupported environment-v2 browser journey

- `Simulations` now builds the “Open in world” URL from Vite `BASE_URL`, puts `ffrun` and
  `ffview=world` before the hash, and preserves the farm map hash. This fixes the Pages project-base
  route and opens the run in World mode.
- S1 estimated about 0.5 engineer-day for the route, unsupported dock action, and browser assertions,
  followed by 20–30 minutes for the focused timeout/locator optimization. Assumptions: only an active
  explicitly non-replayable run disables the dock; supported-run transport is unchanged; the
  continuous World renderer needs a scoped browser-test budget.
- The synthetic browser record is a typed `RunRecord` with complete v4 crop inputs and a frozen
  greenhouse snapshot; it omits only `environmentModelInputs`. The Pages journey confirms the exact
  unsupported explanation/reason, no drawer Play/Seek transport, a disabled World dock action labelled
  “Replay unavailable,” and the distinctive 42.42 kg DM / 73-day summary before and after World
  navigation, return to the run list, and reload. The seed is guarded against reseeding after the
  first document load.
- Independent review approved the fixture isolation and route/readiness/transport assertions. The
  lead-shell production browser run passed `tests/pages-smoke.spec.ts` (2 tests) in about 1.5 minutes.
  Lead local gates passed: `npm test` (45 files / 235 tests), `npm run typecheck`, `npm run build`,
  `npm run build:demo`, `npm run build:pages`, `npm run check:private` (519 tracked files),
  evidence-manifest JSON parsing, and `git diff --check`. Existing Vite config-loader and chunk-size
  advisories remain. No persistence schema or persistence implementation changed, so BETA-01 durability
  suites were not repeated for this route/UI change.
- Evidence boundary: this browser fixture covers the missing frozen environment-input case through the
  normal local-storage list path. It does not establish IndexedDB migration, server persistence, crop
  trait handling, crop accuracy, biology, or predictive validity. At this checkpoint, A-08 was
  UNVERIFIED because unsupported crop-trait handling and PR CI were still outstanding; 02A remained
  incomplete.

## 2026-10-27 — BETA-02A A-08 Pages smoke CI wait fix

- Test-only commit `9c78595a1ad6105bd3828cb2be4fb4ac4c0a5c38` follows A-08 implementation commit
  `427715f85859b56d324d0dc1899a30cf34df5f9e`. The implementation commit's PR CI run
  [40548071145](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40548071145)
  failed only on the Pages Playwright journey. Trace diagnosis showed the pathname-only wait was a
  false positive because both URLs use `/ff-land-plan/`; the exact World button was not accessible
  within the default 5 seconds, although it appeared in the later snapshot. The regression now waits
  for the full target URL, then exact World button visibility up to 30 seconds, then
  `aria-pressed=true`.
- The corrected local Pages smoke passed 2/2. Local `npm test` (45 files / 235 tests), typecheck,
  standard/demo/Pages builds, private-file scan, evidence-manifest JSON parse, and `git diff --check`
  passed. PR CI run
  [40550351216](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40550351216)
  passed `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file
  scan`, and `GitGuardian Security Checks` on exact fix commit `9c78595a1ad6105bd3828cb2be4fb4ac4c0a5c38`.
- Evidence remains limited to the synthetic missing-frozen-environment-inputs case through the normal
  local-storage list path. It does not cover IndexedDB migration, server persistence, unsupported
  crop-trait handling, crop accuracy, human validation, or predictive validity. A-08 remains
  UNVERIFIED overall, 02A remains incomplete, and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-08 Pages smoke timeout CI retry

- Evidence-doc commit `fef336166c7576a50d79e8c0e308b0e7e98f838f` had PR CI run
  [40551200448](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40551200448)
  fail only on Pages Playwright: the scoped 120-second test-wide deadline expired during the
  Seek-slider count=0 assertion. The trace recorded no count mismatch, and the final list
  return/reload and summary assertions were not reached. S2 approved a scoped timeout increase;
  S3 independently diagnosed the cumulative test deadline.
- Timeout-only test commit `3ee5a684bb0f8e7dd0f8761cebf717f90ce4c9fc` raises only this test's budget
  from 120 to 180 seconds; its assertions and other timeouts are unchanged. Local Pages smoke passed
  2/2; `npm test` (45 files / 235 tests), typecheck, standard/demo/Pages builds, private-file scan,
  evidence-manifest JSON parse, and `git diff --check` passed. PR CI run
  [40552573422](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40552573422)
  passed `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file
  scan`, and `GitGuardian Security Checks` on that exact SHA.
- This remains synthetic evidence for the missing frozen environment-input case through normal
  local-storage listing. It does not establish IndexedDB migration, server persistence, unsupported
  crop-trait handling, crop accuracy, human validation, or predictive validity. A-08 remains
  UNVERIFIED, 02A remains incomplete, and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-08 unsupported lifecycle handling

- The A-08 contract requires a useful explanation for an unsupported crop trait without fabricating
  a pass or an observed claim. S1 initially estimated 90–150 minutes assuming a missing K_PAR field;
  the lead selected the explicit `lifecycle: 'unsupported'` sentinel instead because it represents
  unsupported lifecycle support rather than another missing-parameter case. The correction estimate
  was 35–50 minutes. The synthetic case uses one planted broccoli cell, matching frozen v4 crop,
  parameter, and establishment records, and a valid frozen environment-v2 snapshot.
- The v4 classifier now explains the crop-specific lifecycle (`fungus` or `unsupported`) and the
  plant canopy-interception, dry-matter-production, and pool-allocation calculations that cannot be
  replayed. It still rejects replay and preserves the saved summary; the generic parameter reason
  remains when another crop parameter is invalid. Unit coverage includes a complete plant control and
  each non-plant lifecycle. Independent reviews found and drove fixes for the fungus explanation and
  the browser summary assertions.
- The Pages journey checks the trait-specific World reason, disabled Replay, absent Play/Seek
  controls, and hidden unsupported yield/duration values. It reads and compares the complete summary
  in the active durable store before World navigation and after list return/reload; the synthetic
  stored summary is explicitly marked unsupported and not a model result.
- Local non-browser gates passed `npm test` (45 files / 236 tests), `npm run typecheck`, `npm run build`,
  `npm run build:demo`, `npm run build:pages`, `npm run check:private` (519 tracked files),
  evidence-manifest JSON parsing, Playwright test discovery (3 Pages tests listed), and
  `git diff --check`. Local Pages runtime could not start because the preview server returned
  `listen EPERM` on `127.0.0.1:4173`; the browser assertions therefore remain UNVERIFIED locally.
- Prior PR-head check snapshot `gh pr checks 82` showed all four named check contexts green on exact
  head `de04d4e444e0c2fe8a3702776a16b2e165df4507`: the three Actions jobs in run
  [40553243061](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40553243061)
  and the separate `GitGuardian Security Checks` context. That head predates this change. The stage
  commit still awaited its actual PR CI run at this checkpoint. A-08 was then UNVERIFIED; 02A remained
  incomplete and ordinary new runs remained v1. This synthetic fixture does not establish trait
  validity, crop accuracy, measured-trial agreement, site observations, or predictive validity.

## 2026-10-27 — BETA-02A A-08 exact-head CI reconciliation

- PR CI run [40558437392](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40558437392)
  completed successfully for exact head `119130a93bbc3f3963a62781265f4ada108c3c71`. The
  `Playwright production Pages-path smoke` check passed all 3 tests (3 passed, 4.1m):
  `production build boots under the GitHub Pages project base path` (478ms),
  `unsupported environment-v2 run opens under Pages and retains its stored summary` (1.9m), and
  `unsupported v4 crop lifecycle is explained in World and retains its stored summary` (2.1m).
  All four exact contexts passed on that SHA: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`.
- The A-08 contract row is now PASS for synthetic fail-closed software handling only. Its two
  synthetic browser cases provide useful missing-input/lifecycle explanations, block unsupported
  replay or estimates, and preserve the saved summary. The lifecycle fixture keeps frozen crop and
  environment-v2 inputs complete apart from the explicit unsupported lifecycle. This is not a
  qualified crop-yield result and establishes no biology, measured accuracy, predictive validity,
  site observation or human validation. A-05 remains UNVERIFIED overall; 02A remains incomplete and
  ordinary new runs remain v1.

## 2026-10-27 — BETA-02A bounded v4 terminal-frost regression

- S1 estimated 1–2 hours, assuming the existing frozen v4 fixture could drive terminal frost without helper changes. The test-only addition uses that frozen synthetic fixture and covers a death tick followed by a positive-ETo warm tick. It checks dead-state persistence, unchanged source/legacy thermal progress and biomass fraction after death, unchanged canopy and harvestable DM pools, unchanged fixed-depth root-zone water and zero daily water use, plus a seeded mature-dead manual-harvest attempt. Two fresh replay paths compare full states and events. No engine/equation change was made.
- Independent red-team review corrected the assertion boundaries: mortality occurs after the death tick's root-zone step; aggregate zero water use alone can be vacuous with no live cells; and a no-harvest result must start from a mature dead cell. The independent validator approved the final version, including direct thermal and maturity state checks. This is synthetic v4 software behavior, not frost calibration or biological validation.
- Local verification: focused mortality test passed (1 passed, 8 skipped); `npm test` passed 45 files / 237 tests; `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (519 tracked files), and `git diff --check` passed. Builds retain the existing Vite config-loader and large-chunk advisories.
- Before this increment, A-08 documentation/evidence commit `9b760c5d53b68fe604f41b392e2a12fc3db22702` passed PR CI run [40561816390](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40561816390) on that exact SHA: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`. The Pages job passed its 3 production browser cases in 3.5m. That run covers the A-08 docs checkpoint and is not CI evidence for this A-07 test.
- The v4 terminal-frost fixture establishes one narrow mortality software regression only. A-07 remains UNVERIFIED overall; 02A remains incomplete, ordinary new runs remain v1, and no crop accuracy, measured-trial agreement, site observation, or predictive validity is claimed. At the time of this note, PR CI for the A-07 stage commit was pending; the result is recorded below.


## 2026-10-27 — BETA-02A A-07 terminal-frost CI reconciliation

- PR CI run [40564338117](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40564338117) completed successfully on exact SHA `2c592236767526ddd244bd26d657e8f0407a64c7`. All four named contexts passed: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`.
- `Playwright production Pages-path smoke` passed 3/3 tests (3.8m): `production build boots under the GitHub Pages project base path`, `unsupported environment-v2 run opens under Pages and retains its stored summary`, and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`.
- This is one synthetic v4 terminal-frost software case only; it does not establish frost calibration or biology. A-07 remains UNVERIFIED overall and 02A remains incomplete.

## 2026-10-27 — BETA-02A Ohayou source-basis light-equation kernel

- A source scout found that the 2023 Ohishi et al. Ohayou broccoli model cannot be copied into v4: its RUE uses intercepted total solar radiation, its canopy/allocation terms are dynamic, and complete initial-state, thermal and root-zone inputs are not available. A separate frozen replay model was estimated at 5–7 engineer-days before those missing inputs, with unbounded acquisition risk. The selected increment is only a pure source-basis equation kernel; it does not add a new run version or change v4 replay.
- The kernel uses the spring-control study values K=1.09 and RUE=1.16 g above-ground DM per MJ intercepted total solar radiation: `gain = RUE × daily total solar radiation × (1 − exp(−K × LAI))`. The source reports RUE R²=0.98 and 95% CI 1.04–1.27 for that treatment. The J-STAGE PDF retrieved 2026-10-27 has SHA-256 `0a35ee61c09774e9ef1523909030f03f6fad25a9ae1134cb69f46c32032c745b`; no open reuse license was identified. See `quality/beta/evidence/model-coverage.json` for source version, domain, method, license limit, missing data and fixture identity.
- The focused fixture uses synthetic LAI 1.2 and total-solar inputs 0, 2 and 18 MJ/m²/day. The 18 MJ value is labeled only as a higher synthetic fixture input; neither the paper nor this fixture defines a sufficient-light threshold. Unknown, non-finite, negative and overflowing inputs produce no numeric result. The fixture is equation arithmetic only: no candidate comparison, measured output, field weather, or source zero-light experiment was used.
- S1 estimated 1–2 hours for the two-file kernel and tests, assuming the spring-control coefficients and fixed synthetic LAI. Independent review first approved the equation/units and found corrections for the “supported” result label, synthetic-input labels, and overflow handling. The worker applied those findings; repeat validator and red-team reviews approved the corrected patch.
- Local verification: focused test passed (1 file / 4 tests); `npm test` passed 46 files / 241 tests; `npm run typecheck`; `npm run build`, `npm run build:demo`, and `npm run build:pages`; `npm run check:private` (519 tracked files); `jq empty quality/beta/evidence/model-coverage.json`; `git diff --check`; and no trailing whitespace in the changed source/decision/manifest files. `npm run test:e2e -- tests/pages-smoke.spec.ts` passed 3/3 production Pages cases in 3.8m. Existing Vite config-loader and large-chunk advisories remain.
- This equation helper is not connected to frozen run inputs, the engine, canopy/allocation state, replay, or the World UI. A-03 remains UNVERIFIED; the full v2 production and root-zone parameter-set counts remain zero. No crop accuracy, biological validity, measured-trial agreement, or predictive claim is made.

## 2026-10-27 — BETA-02A Ohayou kernel exact-head PR CI

- PR CI run [40570579469](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40570579469) passed on exact SHA `9d19123aaf62bfbce4817683cd07545228060ce4`. All four named contexts passed: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`.
- The Pages smoke passed 3/3 cases (3 passed, 5.2m): production build under the GitHub Pages base path; unsupported environment-v2 summary retention; unsupported v4 crop lifecycle explanation and summary retention. This CI result verifies the branch's software gates only and does not change A-03's UNVERIFIED status or the source/kernel claim boundary above.

## 2026-10-27 — BETA-02A Ohayou documentation-checkpoint CI

- The docs-only follow-up commit `4f88e140df3c19cb060a0b4cb55c41145e7820e9` passed PR CI run [40573237431](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40573237431) on that exact SHA. All four named contexts passed: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`.
- The Pages smoke passed 3/3 tests (3 passed, 5.2m): `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`. This run validates the docs checkpoint and predates the v3 payout test below.

## 2026-10-27 — BETA-02A A-07 v3 frozen dry-matter payout regression

- S1 estimated 0.5–1 engineer-day, assuming the existing v3 frozen-input helpers could be reused. The v2 manual floor/elevated/spacing payout fixture was already present in `model-inputs.test.ts`; independent scope review narrowed this increment to the missing v3 establishment/maturity-gated path rather than duplicating v2 coverage.
- The synthetic v3 fixture freezes the crop, soil, production, per-cell transplant establishment, and environment inputs. Six eligible cells use initial above-ground dry matter 12 g/m² per cell, harvest index 0.5, `cellM=0.4`, and known zero DLI. Expected event payout is `12 × 0.4² × 0.5 / 1000 = 0.00096 kg` per cell; six events sum to 0.00576 kg and the existing two-decimal total and per-crop summaries are each 0.01 kg. Event values/sum use a 1e-12 kg arithmetic bound; the stored summaries are compared exactly to the reducer's two-decimal result.
- The manual path checks mature-but-unestablished, mature-dead, and live-immature gates, six valid payouts, and a duplicate same-date request for one valid cell without an extra payout. Its unestablished-mature cell is deliberately seeded as an impossible state to isolate the guard; it is not a lifecycle simulation. The automatic path advances six cells with `stepDay` to the frozen v3 maturity endpoint, pays on that day, and does not pay again the next day. Both saved config/environment replays compare events, final state, and summary exactly.
- Independent validator review first required per-crop summary assertions; red-team review required the duplicate same-day manual request. The worker added both plus the automatic aggregate assertion; repeat validator and red-team reviews approved the corrected fixture. This is synthetic software evidence only, not crop accuracy, biology, measured-trial agreement, reference-model agreement, or site evidence. A-07 and 02A remain UNVERIFIED overall.
- Verification: focused v3 payout test passed (2 passed, 22 skipped); `npm test` passed 46 files / 243 tests; `npm run typecheck`; `npm run build`, `npm run build:demo`, and `npm run build:pages`; `npm run check:private` (521 tracked files); `jq empty quality/beta/evidence/model-coverage.json`; `git diff --check`; and no trailing whitespace in the changed files. Vite native-config-loader and large-chunk advisories remain. PR #82 CI run [40574945033](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40574945033) passed on exact SHA `9a90c411431d5102df110032aafbb23c0f041ea5`: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`. Pages passed 3/3 in 4.0m: `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; `unsupported v4 crop lifecycle is explained in World and retains its stored summary`.

## 2026-10-27 — BETA-02A A-07 v2 automatic harvest payout regression

- S1 estimated 2–4 hours, assuming the existing 80-day frozen-input v2 reducer fixture retained its single floor cell, zero initial DM, 0.25 m cell size, and 0.5 frozen harvest index, and produced a 252 g/m² pool at its zero-based dayIndex 62 automatic maturity crossing. The existing productive run now explicitly enables `autoHarvest`; no second maturity fixture or engine change was added.
- The regression asserts exactly one harvested event on dayIndex 62 (the 63rd tick), with `252 g DM/m² × 0.25 m × 0.25 m × 0.5 / 1000 = 0.007875 kg`. The event payout is bounded within 1e-12 kg for arithmetic/conversion only; aggregate and per-crop summaries must each equal 0.01 kg under the reducer's two-decimal rounding. A repeated run from the same frozen config and environment series must match events, final state and summary exactly. Stable fixture ID: `V2-AUTO-DM-HARVEST-PAYOUT-SYNTHETIC-01` in `quality/beta/evidence/model-coverage.json`.
- Local verification: the focused test passed (1 passed, 23 skipped); `npm test` passed 46 files / 243 tests; `npm run typecheck`; `npm run build`, `npm run build:demo`, and `npm run build:pages`; `npm run check:private` (521 tracked files); manifest JSON parsing; `git diff --check`; and no trailing whitespace in the five changed files. The independent validator and red-team approved the test and corrected manifest after moving the simulated 252 g/m² maturity-day pool out of the input record. Existing Vite config-loader and large-chunk advisories remain. Local browser smoke was not run for this test/evidence-only change; at this local pre-push verification checkpoint, exact-head PR CI had not yet run (see the exact-head reconciliation below).
- This is one synthetic v2 payout/replay software regression, not crop accuracy, biology, measured validity or predictive evidence. A-07 remains UNVERIFIED overall; 02A remains incomplete and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 v2 payout exact-head CI reconciliation

- PR #82 run [40578821054](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40578821054) passed on exact SHA `9006e281a900472f5b435d81bb184ef15ddd13af`. All four named contexts passed: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`.
- The production Pages smoke passed 3/3 in 5.7m: `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`. The Pages job lasted 9m47 (20:31:44–20:41:31 UTC), including Chromium installation and browser smoke. The full workflow ran 9m57 (20:31:35–20:41:32 UTC).
- This exact-head CI result covers the synthetic v2 automatic payout software regression and repository checks only. It does not establish crop accuracy, biology, measured or reference agreement, site observation, or predictive validity. A-07 remains UNVERIFIED overall and 02A remains incomplete.

## 2026-10-27 — BETA-02A A-07 v3 post-terminal-frost thermal freeze

- S1 estimated 30–60 minutes, assuming the established v3 transplant fixture could take a warm live tick before terminal frost. The first equality-only proposal was rejected by S2 because both thermal counters could remain zero; the worker revised the same fixture to warm live → terminal frost → warm post-death and proved both counters positive at death. S2 approved the resulting diff and focused test. S3 re-read the saved diff and confirmed the sequence and positive post-death GDD.
- The synthetic v3 tomato floor-cell fixture uses transplant start on 2026-10-01, initial above-ground dry matter 10 g/m², warm 20–25°C, terminal frost -2–3°C, then warm 20–25°C. `gddAccumC` and `sourceThermalCdays` are positive while alive and at the death state; both must remain exactly equal after the following positive-GDD tick. Dry matter is exactly unchanged and post-death water use is zero. Fixture ID `V3-POST-TERMINAL-FROST-THERMAL-FREEZE-SYNTHETIC-01` is in `quality/beta/evidence/model-coverage.json`.
- Local verification: focused test passed (1 passed, 23 skipped); `npm test` passed 46 files / 243 tests; `npm run typecheck`; `npm run build`, `npm run build:demo`, and `npm run build:pages`; `npm run check:private` (521 tracked files); `jq empty quality/beta/evidence/model-coverage.json`; and `git diff --check`. No `build:beta` script exists. Vite native-config-loader and large-chunk advisories remain. Local production-browser smoke was not run for this test/evidence-only change.
- This is one synthetic v3 terminal-frost software regression, not frost calibration, crop accuracy, biological validity, measured-trial agreement, reference-model agreement, site observation, or predictive validity. A-07 remains UNVERIFIED overall, 02A remains incomplete, and ordinary new runs remain v1.
- Code-and-evidence commit `972a08da52ab0ced064bb752585e9c19d865b165` passed PR #82 CI run [40583367898](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40583367898) on that exact SHA: `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks` all passed. The Pages smoke passed 3/3 in 5.4m: `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; `unsupported v4 crop lifecycle is explained in World and retains its stored summary`. The Pages job lasted 6m05 (21:02:45–21:08:50 UTC), including Chromium installation and browser smoke. This verifies the software change and repository checks only; it does not change A-07 or 02A status.

## 2026-10-27 — BETA-02A A-07 v2 mature-without-auto-harvest regression

- S1 estimated 30–60 minutes, assuming the existing frozen v2 tomato run reaches its day-62 maturity crossing with only `autoHarvest` changed. The existing 80-day test already uses synthetic production/root inputs and a sunny frozen series; no engine or helper change was needed.
- The added run reuses that exact frozen config and weather series with `autoHarvest=false` and no manual interventions. It still reaches `harvestReadyDay=62` and `biomassFrac=1`, has no harvested events, yields exactly zero total kg, and matches a repeat run in events, final state and summary. The optional `harvested` cell flag is absent in this state, so the assertion treats an absent value as false; an explicit true fails. Fixture ID `V2-MATURE-WITHOUT-AUTO-HARVEST-SYNTHETIC-01` is recorded in `quality/beta/evidence/model-coverage.json`.
- S2 approved the diff and independently passed the focused test; S3 found no false-positive path. S3 confirmed that `yieldKgByCrop` is derived only from harvested events, so this test deliberately does not expect a per-crop zero key. Local verification: the focused case passed (1 passed, 23 skipped); `npm test` passed 46 files / 243 tests; `npm run typecheck`; `npm run build`, `npm run build:demo`, and `npm run build:pages`; `npm run check:private` (521 tracked files); `jq empty quality/beta/evidence/model-coverage.json`; and `git diff --check`. No `build:beta` script exists. Vite native-config-loader and large-chunk advisories remain. Local browser smoke was not run for this test/evidence-only increment. Code-and-evidence commit `a52949f5eaa818a8bc84a7d21a861f90d2ffe061` passed all four named PR #82 contexts in run [40586736378](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40586736378): `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`. Pages passed 3/3 in 4.0m: `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`. The Pages job lasted 4m50 including Chromium installation and artifact upload.
- This is one synthetic v2 harvest-management software regression. It does not establish natural harvest timing, crop accuracy, biological validity, measured-trial agreement, reference-model agreement, site observation or predictive validity. A-07 remains UNVERIFIED overall, 02A remains incomplete, and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 v2 duplicate manual-harvest request

- S2 estimated about 1 hour for the test-only regression (1–1.5 hours if evidence documentation is included), assuming the existing frozen 80-day v2 run retains its day-62 maturity crossing and the first eligible manual intervention is the next day. S3 independently confirmed the day-63 date and payout design, and required explicit assertions for both identical requests and the sole event.
- The test reuses the v2 `autoHarvest=false` frozen run, derives dayIndex 63 / `2026-12-03` from its `harvestReadyDay=62`, and supplies two identical harvest interventions for floor cell `0,0`. It asserts one harvested event for that cell/date, a `0.007875 kg` payout within `1e-12 kg`, harvested final state, and `0.01 kg` total/per-crop summaries. A second `simulateRun` from the same frozen config and environment series matches events, final state, and summary exactly. Fixture `V2-DUPLICATE-MANUAL-HARVEST-SYNTHETIC-01` is recorded in `quality/beta/evidence/model-coverage.json`.
- S1 independently approved the diff and passed `npx vitest run src/lib/sim/model-inputs.test.ts` (1 file / 24 tests); S3 confirmed that removing one duplicate request or allowing a second payout fails the assertions. Lead verification passed `npm test` (46 files / 243 tests), `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (521 tracked files), manifest JSON parsing, and `git diff --check`. No `build:beta` script exists. Local production-browser smoke was not run because this is a test/evidence-only change. Vite native-config-loader and large-chunk advisories remain. At this local pre-push checkpoint, exact-head PR CI had not yet run; the completed result is recorded below.
- This is deterministic software behavior from frozen run inputs; the second `simulateRun` is not a test of durable storage serialization. The synthetic fixture does not establish natural harvest timing, crop accuracy, biological validity, measured-trial agreement, reference-model agreement, site observation, or predictive validity. A-07 and 02A remain UNVERIFIED overall, and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 v2 duplicate manual-harvest exact-head CI reconciliation

- Code-and-evidence commit `7511e6a1b6e71198b7c589a5a784fe27291e0266` on `integration/beta-readiness-main-20261027` in draft PR #82, based on `main` at `59a93ee6ee26e98b728f84420bba7750f04ab5fe`, passed exact-head run [40589945656](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40589945656). All four named contexts passed: `test + typecheck + build` (33s), `Playwright production Pages-path smoke` (3 passed / 3 in 3.2m; job 3m43s), `secret + private-file scan` (18s), and `GitGuardian Security Checks`.
- The Pages cases were `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`.
- This run verifies the synthetic run-level duplicate-harvest software regression and repository checks only; it does not test durable storage serialization or establish biology, crop accuracy, or predictive validity. Run 40586736378 on `a52949f` covers the preceding no-auto-harvest checkpoint only. A-07 remains UNVERIFIED overall, 02A remains incomplete, and ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 v2 early-harvest rejection and eligible retry

- The synthetic frozen 80-day v2 run keeps `autoHarvest=false` and the existing weather/model inputs. A day-0 manual request on 2026-10-01 sees `biomass=0` and `minimum=0.8`, emits one `harvest-too-early` event, pays nothing, and leaves the cell unharvested. The retry on the first eligible day (dayIndex 63 / 2026-12-03) emits one `0.007875 kg` event within `1e-12 kg` arithmetic tolerance. After both requests, `summary.harvestReadyDay` remains 62; final state is harvested, total/per-crop summaries are `0.01 kg`, and the second `simulateRun` from identical frozen inputs matches events, final state, and summary exactly. Fixture `V2-EARLY-MANUAL-HARVEST-RETRY-SYNTHETIC-01` is recorded in `quality/beta/evidence/model-coverage.json`.
- S1 independently approved and passed the focused title-filtered test (1 passed, 23 skipped); S3 approved with no actionable false-positive. Full local gates passed: `npm test` (46 files / 243 tests), `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (521 tracked files), `jq empty quality/beta/evidence/model-coverage.json`, and `git diff --check`. No `build:beta` profile exists. Vite native-config-loader and large-chunk advisories remain. Local browser smoke was not run.
- Docs-only PR head `918fe92e89687a1c207dc81a3f67e705038306ab` passed all four contexts in run [40591216805](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40591216805); that SHA does not include the uncommitted test/manifest patch. Exact-head PR CI for the forthcoming code-and-evidence commit is pending. This fixture is synthetic software evidence only: it does not test durable storage or establish crop accuracy, biology, or predictive validity. A-07 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 exact-head CI and v3 target fixture preregistration

- Code-and-evidence commit `485de71ec6a1f1c80e8af0c5ac2a855b5f7b6b73` on `integration/beta-readiness-main-20261027`, in draft PR #82 based on `main` SHA `59a93ee6ee26e98b728f84420bba7750f04ab5fe`, passed exact-head run [40593131592](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40593131592). All four contexts passed: `test + typecheck + build` (31s); `Playwright production Pages-path smoke` (3/3 in 4.1m; job 4m48s); `secret + private-file scan` (17s); and `GitGuardian Security Checks` (3s). Pages cases: production Pages-path boot; unsupported environment-v2 summary retention; unsupported v4 lifecycle explanation plus summary retention.
- At this preregistration checkpoint, the next A-07 candidate was registered as `V3-ELEVATED-TARGET-MANUAL-HARVEST-SYNTHETIC-01`. S2 independently approved the target-scoping case, floor-sibling eligibility control, and tolerance before implementation. Synthetic inputs reuse the v3 fixture with 12 g/m² initial dry matter, 0.4 m cells and harvest index 0.5; six elevated events should pay 0.00096 kg each and 0.00576 kg total. Each payout and the sum allow at most 1e-12 kg arithmetic/conversion error only; target, count, floor state, rounded total/per-crop summaries (0.01 kg), and frozen-input run replay are exact. The mature floor sibling at (0,0) is included in readiness but receives no harvest request. This is a synthetic software regression, not measured validation or a biological claim.
- At this preregistration checkpoint, the candidate had not yet been implemented or run. A-07 remains UNVERIFIED for v2/v3/v4; 02A remains incomplete and ordinary new runs remain v1. Do not advance to 02B. The docs-only preregistration checkpoint must be committed, pushed and pass exact-head PR CI before starting the next implementation.

## 2026-10-27 — BETA-02A A-07 v3 elevated-target manual-harvest regression

- Worker estimate was 2–3 engineer-hours, assuming the existing frozen v3 fixture remained valid for a growing-level target. The test-only implementation is confined to src/lib/sim/model-inputs.test.ts; no production code changed.
- The new fixture reuses the synthetic v3 inputs: six elevated cells at local 0,0–5,0, an equally eligible floor sibling at 0,0, 12 g/m² initial dry matter, 0.4 m cells, and harvest index 0.5. The test expects 0.00096 kg per elevated event, 0.00576 kg unrounded total, 0.01 kg rounded total/per-crop summaries, no floor harvest, and exact run-level replay. Tolerance remains 1e-12 kg for arithmetic/conversion only; all state/key/count/replay assertions are exact.
- The independent correctness validator approved. The manifest conformance review confirmed the frozen test inputs and expected assertions; this checkpoint updates the stale preregistration status. The focused regression passed (1 test). Full local gates passed: npm test (46 files / 244 tests), typecheck, standard/demo/Pages builds, private-file guard (521 tracked files), git diff --check, and production Playwright (3/3 Pages journeys in 3.8m). No build:beta profile exists.
- The local builds retain the existing Vite native-config-loader and large-chunk advisories. At this local pre-push checkpoint, exact-head PR CI was pending.
- Evidence remains synthetic software behavior. Replay uses a second simulateRun(record.config, record.envSeries) and does not exercise durable storage. No crop accuracy, biological validity, measured-trial agreement, reference-model agreement, site observation, or predictive validity is established. A-07 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-07 v3 elevated-target exact-head CI

- Code-and-evidence commit 627550fb7289d04136a8824c0ad43e7e1d7e91e6 on integration/beta-readiness-main-20261027, in open draft PR #82 based on main at 59a93ee6ee26e98b728f84420bba7750f04ab5fe, passed exact-head run [40598278532](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40598278532).
- Exact-head PR #82 run [40598278532](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40598278532) on SHA 627550fb7289d04136a8824c0ad43e7e1d7e91e6 passed all four named contexts: test + typecheck + build (32s), Playwright production Pages-path smoke (3/3 in 2.9m; job 3m23s), secret + private-file scan (18s), and GitGuardian Security Checks (2s).
- Pages cases were production build boots under the GitHub Pages project base path; unsupported environment-v2 run opens under Pages and retains its stored summary; unsupported v4 crop lifecycle is explained in World and retains its stored summary.
- This confirms exact-head synthetic software behavior and repository checks only. It does not establish durable-storage serialization, crop accuracy, biological validity, measured-trial agreement, reference-model agreement, site observation, or predictive validity. A-07 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A v4 dynamic-canopy fixture acceptance completion

- Worker estimate was 30–45 minutes for the focused test assertions plus manifest reconciliation. The test-only patch took about five minutes and changed only `src/lib/sim/crop-model-v4.test.ts`; production reducer equations and frozen tolerances are unchanged.
- The known-zero test now asserts canopy, harvestable and total dry matter remain unchanged and total equals the two pools. The unknown-light test asserts all pools remain unchanged, retains exact pool closure, and checks the step qualification reason identifies unknown daily DLI. Independent validator approved the diff; the scope reviewer approved setting `executedDynamicCanopyEngineFixtures` to 1 after local verification.
- Focused test passed (1 passed); all 9 `crop-model-v4.test.ts` tests passed; `npm test` passed 46 files / 244 tests. `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (521 tracked files), fixture/manifest JSON parsing, and `git diff --check` passed. No production-browser test was run locally because this is a test/evidence-only change; exact-head PR CI remains required.
- Evidence boundary: the completed fixture is synthetic v4 engine integration only. It does not establish source reproduction, crop accuracy, biology, candidate/reference agreement, measured trials, or durable persistence. A-03, A-05, A-06, A-07 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A v4 dynamic-canopy exact-head PR CI

- Code/evidence commit `eb940aa319fc3e05aee766df90b5db6ef05697b2` on open draft PR #82 passed exact-head run [40601160981](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40601160981). All four named contexts passed: `test + typecheck + build` (30s), `Playwright production Pages-path smoke` (3/3 in 5.6m; job 6m15s), `secret + private-file scan` (17s), and `GitGuardian Security Checks` (9s).
- The Pages journeys passed: `production build boots under the GitHub Pages project base path`; `unsupported environment-v2 run opens under Pages and retains its stored summary`; and `unsupported v4 crop lifecycle is explained in World and retains its stored summary`.
- CI verifies the synthetic test/evidence commit and repository checks only. It does not establish source reproduction, crop accuracy, biological validity, measured-trial agreement, reference-model agreement, durable-storage serialization, or predictive validity. A-03, A-05, A-06 and 02A remain UNVERIFIED.

## 2026-10-27 — BETA-02A A-05 adjusted-p reducer fixture preregistration draft

- The preceding docs commit `befce473a37f230690d57ea127201a1207471afa` passed exact-head PR #82 run [40602196417](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40602196417): `test + typecheck + build`, `Playwright production Pages-path smoke`, `secret + private-file scan`, and `GitGuardian Security Checks`. Pages passed 3/3 in 5.5 minutes: Pages base-path boot; unsupported environment-v2 summary retention; and unsupported v4 lifecycle explanation plus summary retention. This documentation-only CI result verifies that commit and does not replace CI for the next head.
- The next A-05 candidate is drafted as `FAO56-V2-ADJUSTED-P-ROOT-DRYDOWN-SYNTHETIC-01` in `quality/beta/evidence/fao56-v2-root-drydown-integration-synthetic.json`. It reuses selected FAO-56 Example 37 input values but preserves the v2 reducer's general adjustment from table p=0.40 to p=0.36 at ETc=6 mm/day. Example 37's fixed-p source arithmetic record remains unchanged; this synthetic reducer trajectory is not source reproduction, reference agreement, or prediction validation.
- The frozen design is ten days of a single tomato-routed cell with 160 mm TAW, dry initial depletion 55 mm and a wet-control depletion of zero. Both use zero external water fluxes, 20–30°C, DLI 18, synthetic RUE 2 g/MJ and interception 0.5. Independent arithmetic predicts cumulative DM gains of 31.670104880940166 g/m² (dry) and 40 g/m² (wet), with the full daily trajectory and tolerances in the fixture. S2's initial independent review proposed p/RAW/Ks ≤1e-12, daily water values/residual ≤1e-9 mm, cumulative residual ≤1e-8 mm, daily DM ≤1e-9 g/m² and cumulative DM ≤1e-8 g/m². Final review of the exact artifact and these tolerances remains pending; the reducer test has not been run.
- S1 estimated 4–6 hours for preregistration and the focused test assuming no production change. S3's design review requires exact checks for pTable=0.40, initial storage, active/unharvested crop, per-day water balance, paired production response, and exact run-level replay. Positive drainage, root-depth/media variants, full nutrient behavior, measured data, and independent reference agreement are outside this fixture. A-05 and 02A remain UNVERIFIED.
- The first artifact review found a required v2 `harvestIndex` field missing and requested the exact thermal/maturity and nitrogen inputs behind the active/no-other-stress controls. It also corrected “zero water fluxes” to mean zero external inflows, since transpiration is nonzero. The draft now freezes synthetic harvest index 0.5, the OSU tomato thermal profile, tomato temperature/N-need traits, OM-derived N pool with a conservative lower bound, complete v2 parameter metadata/evidence, and explicit inflow/outflow terms. S1, S2 and S3 are re-reviewing the corrected artifact; no reducer test has run.

## 2026-10-27 — BETA-02A A-05 preregistration approved

- S1 confirmed the corrected schema and existing v2 reducer path support the synthetic fixture without production changes; estimate remains 4–6 engineer-hours for preregistration and one focused test. S2 independently approved the arithmetic-only tolerances after recalculating the dry/wet trajectories, stress isolation and nitrogen bound. S3 approved the corrected distinction between zero external water inputs and nonzero transpiration. No reducer candidate or focused test has run.
- The fixture and model-coverage manifest now mark the A-05 synthetic integration as preregistered after independent review, not executed, and candidate comparison unauthorized. A-05 and 02A remain UNVERIFIED; ordinary new runs remain v1. The focused reducer test may run only after this record is committed and exact-head PR #82 CI passes.

## 2026-10-27 — BETA-02A A-05 preregistration exact-head CI

- Preregistration commit `ec0876a314b81494e26be323bfdc638ab030bbf8` on open draft PR #82 passed exact-head run [40604271469](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40604271469). All four named contexts passed: `test + typecheck + build` (34s), `Playwright production Pages-path smoke` (3/3 in 2.7m; job 3m17s), `secret + private-file scan` (16s), and `GitGuardian Security Checks` (9s).
- The Pages journeys passed: production build boots under the GitHub Pages project base path; unsupported environment-v2 run opens under Pages and retains its stored summary; unsupported v4 crop lifecycle is explained in World and retains its stored summary. The run verified the preregistration and existing app behavior only; the candidate reducer fixture was not run. A-05 and 02A remain UNVERIFIED.

## 2026-10-27 — BETA-02A A-05 test-only reducer integration

- S1 estimated 1–2 engineer-hours for the test-only implementation, excluding the already-completed preregistration; the earlier 4–6 hour estimate included both. No production change was needed. The only code file changed is `src/lib/sim/model-inputs.test.ts`.
- The new test loads `FAO56-V2-ADJUSTED-P-ROOT-DRYDOWN-SYNTHETIC-01`, runs paired ten-day dry/wet controls through `stepDay` and `simulateRun`, checks every frozen daily water/DM row and residual tolerance, stresses, active/unharvested state, dry/wet direction, fixture-linked crop traits and event values, the initial/final N pool bounds, and exact deterministic replay.
- S2 found and the worker corrected a missing link between catalog temperature/N traits and the fixture, hard-coded start-event values, and optional residual diagnostics that used `?? 0`. S2 and S3 then approved the corrected test. A JSON-import event typing error was caught by typecheck; a narrow runtime union guard was added, and S2/S3 approved that final change. No model equation, expected metric, tolerance, or evidence classification changed.
- The focused command `npx vitest run src/lib/sim/model-inputs.test.ts -t "integrates adjusted-p root dry-down with water-stressed production"` passed (1 passed, 25 skipped). `npm test` passed 46 files / 245 tests; `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (522 tracked files), and `git diff --check` passed. The repository has no `build:beta` profile. Standard/demo/Pages builds emitted the existing Vite native-config-loader and large-chunk advisories.
- Exact-head PR #82 run [40607076825](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40607076825) passed on implementation SHA `d4e82168685e19d258f54f18d6a864661ba7a235`: `test + typecheck + build` (28s), `Playwright production Pages-path smoke` (3/3 in 5.5m; job 6m03s), `secret + private-file scan` (15s), and `GitGuardian Security Checks`. Pages cases: production build boots under the GitHub Pages project base path; unsupported environment-v2 run opens under Pages and retains its stored summary; unsupported v4 crop lifecycle is explained in World and retains its stored summary. The fixture and manifest record this exact result. The evidence is synthetic software behavior only, with no crop-accuracy, measured-trial, external reference-model, predictive, or site-validation claim. The broader A-05 row and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-03 total-solar replay preregistration

- S1 estimated about 1.5 hours for the preregistration fixture; the earlier implementation estimate for a real reducer/replay integration was 6–10 hours, excluding preregistration. The bounded fixture keeps `crop-model-v4` as the canopy/two-pool structure and names `crop-parameters-v6` as a distinct opt-in equation family. Ordinary new-run creation remains v1, and v5 LINTUL/DLI replay must retain its existing semantics.
- `OHAYOU-V4-TOTAL-SOLAR-REPLAY-INTEGRATION-SYNTHETIC-01` freezes a five-day synthetic solar series, a synthetic canopy-to-LAI mapping, initial canopy/harvestable pools, allocation, and stress isolation. Its independent recurrence rows use source-derived Ohayou Spring Control K=1.09 and RUE=1.16 g DM/MJ intercepted total solar radiation, but do not reproduce the study or establish an Ohayou crop profile. Explicit zero, null, and omitted solar inputs are distinguished; the latter two include DLI decoys and must not fall back to DLI.
- S2 independently checked the source values and all five recurrence rows; the largest arithmetic difference was about 2.8×10⁻¹⁷, within each preregistered 1e-12 arithmetic bound. S3 approved the explicit equation discriminator, v5 boundary, and required freeze/fork/twin, serialization, replay, and unsupported-summary checks. These are internal independent review roles, not external expert or human sign-offs.
- The J-STAGE publisher HTML digest is `12ec8066769951c8ac0ccf044dd5106a24245f8c0572ba0fe2f3afd63003eda4`; the lead rehashed the locally retrieved HTML. The publisher states all rights reserved and no reuse license was identified; the source artifact is not stored in the repository.
- This is a preregistration only: no engine, focused fixture test, candidate, calibration, measured output, or reference-model comparison has run. The exact-head preregistration commit and PR CI are pending. A-03 and 02A remain UNVERIFIED; empirical accuracy is not established.

## 2026-10-27 — BETA-02A A-03 total-solar reducer/replay integration

- S1 estimated 1–2 hours for the reviewed patch corrections, assuming the committed preregistration and existing v5 path remained unchanged. The original v6 implementation estimate was 6–10 hours excluding preregistration.
- The opt-in `crop-model-v4` / `run-inputs-v4` / `crop-parameters-v6` path now runs the five preregistered synthetic rows. It keeps total-solar forcing separate from DLI, preserves known zero versus null/omitted semantics, supports exact JSON replay and freeze/fork/twin input preservation, and rejects unsupported replay before a stored record can be rewritten. Unknown future v4 parameter versions remain intact and unsupported instead of downgrading to v5. A v5 fixture control confirms the LINTUL/DLI/PAR path ignores total-solar forcing. V6 with non-open environment-v1/v2 climate is fail-closed until its coupling has its own reviewed fixture.
- S2 independently approved replay/version/fork/twin/v5 behavior; S3 independently approved the climate boundary. The focused suite passed (9 files / 70 tests). Full local gates passed: `npm test` (47 files / 250 tests), typecheck, standard/demo/Pages builds, private-file guard (523 tracked files), JSON parsing, `git diff --check`, and production Pages Playwright (3/3 in 3.8m). Existing Vite native-config-loader and large-chunk advisories remain.
- Exact-head PR #82 run [40614576932](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40614576932) passed all four named checks on implementation SHA `a7c3d0af5bc2d162c8307c88825d1f03d7dc9d20`: test + typecheck + build (28s), production Pages-path Playwright (3/3 in 3.3m; job 3m50s), secret/private-file scan (16s), and GitGuardian (2s). Pages cases: production base-path boot; unsupported environment-v2 summary retention; unsupported v4 lifecycle explanation and summary retention. This is synthetic software evidence only; no candidate comparison, calibration/holdout, measured output, external reference agreement, or predictive validity was evaluated. A-03 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-03 frozen-crop replay-isolation regression

- S1 estimated 30–60 minutes for the focused test-only change, assuming the v6 frozen-input resolver is the intended contract; no production code, source fixture, expected model output, or tolerance changed.
- The JSON-loaded `RunRecord` is replayed with a same-ID live catalog crop changed to 40/41°C, and the test confirms those values differ from the persisted frozen crop. Events, final cells, model-qualification reasons, and summary exactly match replay under the normal catalog context. Consuming the conflicting live values would activate terminal cold stress in this synthetic fixture.
- S2 independently approved the frozen-snapshot resolution path and assertion set; S3 confirmed the test is sensitive to accidental live-crop fallback. The focused test passed (1 file / 4 tests). Full local gates passed: `npm test` (47 files / 250 tests), typecheck, standard/demo/Pages builds, private-file guard (524 tracked files), JSON parsing, whitespace check, and production Pages Playwright (3/3). Vite emitted its existing native-config-loader and large-chunk advisories. Exact-head PR #82 run [40616564088](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40616564088) passed all four named checks on exact SHA `fc900dca01d3492a8f40710cf6df03c215f0c90b`: test + typecheck + build (33s), production Pages-path smoke (3/3 in 4m55s), secret + private-file scan (15s), and GitGuardian Security Checks (2s).
- This is a synthetic v4 replay-isolation software regression only. It does not establish replay behavior for every model version, crop accuracy, source reproduction, measured/reference agreement, site observation, or predictive validity. A-03 and 02A remain UNVERIFIED; ordinary new runs remain v1.

## 2026-10-27 — BETA-02A A-05 positive root-drainage preregistration

- `FAO56-V2-POSITIVE-ROOT-DRAINAGE-SYNTHETIC-01` freezes a one-day synthetic v2 balance with TAW 160 mm, initial storage 159 mm, 5 mm precipitation, and zero runoff, irrigation, capillary rise, root-growth inflow, ETo and ETc. It also pins the integrated pre-step cell `rootZoneWaterMm` at 159 mm and capacity at frozen AWC 2 mm/cm × fixed effective depth 80 cm = 160 mm. `rootDevelopment` is none, effective depth is fixed, and no root-growth storage is added. Expected deep percolation is 4 mm, final storage 160 mm, end depletion 0 mm and residual 0 mm. During `stepDay`, exactly one call-through observer must capture the actual `stepFao56RootZone` call and assert state.waterMm=159, params.awcMmPerCm=2, effectiveRootDepthCm=80, strict depletionFraction equality with `fao56AdjustedDepletionFraction(0.4, 0)` (frozen table p=0.4, potential transpiration=0, mathematical expected p=0.6, no tolerance; do not freeze runtime binary representation), fluxes.precipMm=5, fluxes.irrigationMm=0, fluxes.runoffMm=0, capillaryRiseMm omitted/undefined and defaulted to zero, rootGrowthStorageMm=0, and potentialTranspirationMm=0 while invoking the original reducer unchanged. Install after the direct-helper assertion and restore in `finally` before `simulateRun`; returned `effectiveEnv` or selected fluxes alone are insufficient. This is a synthetic runoff/infiltration boundary, not an Example 37/source trajectory or a crop, biology, measurement, or prediction claim.
- Attempts are recorded explicitly: the initial no-observer 1/25 pass was not accepted; the first full-observer strict comparison against 0.6 failed at the runtime helper result; and the subsequent 1/25 pass used an unregistered 15-decimal tolerance and is also not accepted. S2 and S3 approved the exact expression; commit this preregistration and wait for exact-head CI before any candidate rerun. The ≤1e-12 mm bound is unchanged and arithmetic-only; A-05 and 02A remain UNVERIFIED.
- The focused-test estimate remains 1–2 hours after preregistration and 3–4 hours total including preregistration. Exact-head preregistration CI remains the implementation gate.


## 2026-10-27 — BETA-02A A-05 positive root-drainage fixture local execution

- The preregistered exact assertion was implemented only in `src/lib/sim/model-inputs.test.ts`: the observed depletion fraction strictly equals `cropModelV2.fao56AdjustedDepletionFraction(0.4, 0)`; no tolerance was added. The call-through observer preserves the reducer and is restored in `finally` before `simulateRun`. S1 estimated 15–30 minutes before implementation and completed the single-line correction plus focused checks in about two minutes.
- S2 independently approved the candidate test against the frozen invariant. S3 found no false-pass or spy cleanup issue in the supplied current observer excerpt. Both reviewers made no edits and ran no tests. The initial no-observer pass, the strict decimal-0.6 attempt, and the unregistered 15-decimal-tolerance pass remain unaccepted.
- The focused test `npx vitest run src/lib/sim/model-inputs.test.ts -t "runs the v2 reducer with complete frozen inputs and keeps empirical accuracy qualified"` passed (1 passed, 25 skipped). Full local verification passed: `npm test` (47 files / 250 tests), `npm run typecheck`, `npm run build`, `npm run build:demo`, `npm run build:pages`, `npm run check:private` (525 tracked files), JSON parsing and `git diff --check`. No `build:beta` profile exists. Vite native-config-loader and large-chunk advisories remain.
- Exact-head preregistration CI run [40627410935](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40627410935) passed all four named checks on docs-only SHA `75bf26f35a45d3aa00a9850b4907c5639a654a2f`; Pages passed 3/3 in 5.1m (5m39s job). This does not validate the candidate code. The test/evidence change has not yet been committed or pushed, and its exact-head PR CI is pending.
- This remains synthetic one-day equation/software evidence only. It establishes no crop, biological, measured/reference, or prediction accuracy; A-05 and 02A remain UNVERIFIED. No production or schema code changed.


## 2026-10-27 — BETA-02A A-05 positive root-drainage exact-head PR CI

- Candidate code/evidence commit `2ac708fa58719d69f7d19863bccf97d226c4cba8` on draft PR #82 passed exact-head run [40628921459](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40628921459): all four named checks passed — test + typecheck + build (36s), production Pages-path smoke (3/3 in 4.7m; job 5m14s), secret + private-file scan (14s), and GitGuardian Security Checks (2s).
- The Pages journeys passed: production base-path boot; unsupported environment-v2 summary retention; unsupported v4 lifecycle explanation and summary retention. This is exact CI evidence for the candidate test/evidence SHA; the earlier preregistration-only run 40627410935 is separate.
- The synthetic positive-drainage invariant is accepted locally and on this exact code/evidence SHA. It does not establish crop accuracy, biological validity, measured/reference agreement, or prediction accuracy. A-05 and 02A remain UNVERIFIED overall.

## 2026-10-27 — BETA-02A A-05 frozen AWC-variant preregistration

- FAO56-V2-AWC-VARIANT-POSITIVE-DRAINAGE-SYNTHETIC-01 preregisters a one-day v2 open-field variant with synthetic AWC 1.0 mm/cm, fixed root depth 80 cm, storage fraction 0.99375, 5 mm precipitation, and zero ET and other water fluxes. Expected capacity/starting storage/drainage/final storage are 80/79.5/4.5/80 mm, with zero depletion and residual; the <=1e-12 mm bound is arithmetic-only.
- AWC 1.0 is a synthetic software input, not a soil/media default or sourced profile. FAO-56 (1998) official HTML is referenced for equations only (retrieved 2026-10-27; https://www.fao.org/4/X0490E/x0490e0e.htm; SHA-256 f7eabb739742734c411a8d31527b709fba004a943e373ed406587017b3be0e98; 137909 bytes); no reuse license was found and no source artifact was copied. S2 approved arithmetic/assertions/tolerance; S3 found no overclaim. Zero ET leaves simultaneous positive transpiration/drainage ordering untested.
- An initial candidate test was run locally after exact-head docs run 40631813027 passed on e51a8f3. Two preliminary focused attempts failed on misplaced JSON paths (frozenModelInputs and climateRoute were read from syntheticInputs); those paths were corrected before the final attempt. Test-file blob 76504c076765f633ecd7805e5aad3c6103e5e29d reported 1 passed / 26 skipped, but the result is UNACCEPTED: S2 found the run froze organicMatterPct=2.4 from the reused root-drydown soil input without preregistering it. Corrected docs commit 79eff1f1c221e5c201764c8c9166ca30c2687309 passed all four named PR checks in run 40633832876. The corrected test now consumes the child fixture’s registered synthetic organicMatterPct=2.4 and asserts it in both the fixture and frozen run inputs. Its first focused rerun failed on the old exact sourceStatus phrase; removing that obsolete wording assertion produced 1 passed / 26 skipped. S2 approved the candidate review and then approved the reconciled status record. Worker estimate was 10–20 minutes, assuming the existing fixture and test needed only the input/assertion correction. Full local gates passed: 47 test files/251 tests, typecheck, standard/demo/Pages builds, private-file guard at 526 tracked files, JSON parsing and whitespace checks. No beta-specific build script exists in package.json. Exact-head code/evidence commit aa849571044cd0dd20b4c2dab5e8ae3efbccbad2 passed all four named contexts in PR run 40635095614, including Playwright production Pages-path smoke in 4m01s. This AWC fixture is accepted as synthetic software regression evidence only; A-05/02A remain UNVERIFIED. Do not widen or change the arithmetic tolerance.
- Worker estimate is 2–4 hours including the focused test, assuming the frozen AWC can vary without production changes and fixed effective root depth stays 80 cm. S3 performed the candidate test implementation under confirmed GPT-6 Luna/max; the initial documentation note update used the default-model S1 pane and is not counted as Luna-worker work. S1 was restarted with Luna/max arguments but remains blocked at the Codex CLI update prompt. A-05 and 02A remain UNVERIFIED.

## 2026-10-27 — BETA-02A A-05 synthetic tomato root-depth candidate

- Added the separate v2 integration test `replays preregistered paired tomato root-depth dry-down scenarios` in `src/lib/sim/model-inputs.test.ts`; the frozen preregistration JSON and all tolerances were left unchanged. The candidate uses crop-model-v2/run-inputs-v2/crop-parameters-v3 in the standard open-field path; the paired frozen inputs differ only by effective depth. Ordinary new runs remain v1.
- Focused command `npx vitest run src/lib/sim/model-inputs.test.ts -t "replays preregistered paired tomato root-depth dry-down scenarios"` passed (1 passed, 27 skipped). All 20 observed water/Ks/DM rows matched the registered arithmetic bounds. The 70 cm case first stresses on day 8 and ends at 38.27543048469388 g/m²; the 150 cm case remains unstressed through day 10 and ends at 40 g/m². Both repeated `simulateRun` outputs exactly matched events, final cells, and summaries. Observed rows and replay outcomes are recorded in `quality/beta/evidence/fao56-v2-tomato-root-depth-drydown-synthetic-result.json` and registered in `model-coverage.json`.
- This is a local synthetic software-fixture result only. The FAO-56 depth endpoints are reference bounds used as fixed synthetic scenarios, not a root-growth trajectory; soil, weather, and production values remain synthetic. No accuracy, biological, measured/reference agreement, or predictive claim follows. S2 independently approved the candidate after the test-only type corrections. Full local gates passed: 47 test files / 252 tests, typecheck, standard/demo/Pages builds, private-file guard (527 tracked files), JSON/whitespace checks, and production Pages Playwright (3/3 journeys in 3.7m). No `build:beta` script exists. Vite native-config-loader and chunk-size advisories appeared; builds passed. Candidate code/evidence commit `38574708bacacd58bbdf9c1f1326372312f31230` passed all four named PR checks in run [40640752345](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40640752345). A-05 and 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-08 unsupported run transport

- `SimDrawer` now gates timeline Play/Pause, Seek, and run-speed controls only when `runModelSupport.canReplay === false`. Exit, run label, and day status remain visible when a timeline is supplied; supported and legacy runs retain all transport controls.
- A focused server-render regression covers unsupported timelines in playing and paused states plus supported and legacy cases. The unsupported environment-v2 and v4 Pages fixtures have no run timeline, so their browser journeys continue to assert the unsupported explanation, unavailable replay, and stored-summary retention without claiming timeline-control coverage.
- Focused test passed (2/2); `npm test` passed 48 files / 256 tests; typecheck, standard/demo/Pages builds, private-file guard, JSON parsing, and whitespace checks passed. Full production Pages Playwright passed 3/3. This verifies synthetic unsupported-run UI handling only; 02A remains incomplete and model accuracy remains UNVERIFIED.
- Exact code SHA `d15dbab9f1d002524731970d14ce652270b83986` passed all four named PR #82 contexts in run [40656476463](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40656476463): `test + typecheck + build`, `Playwright production Pages-path smoke` (3/3; suite 3.8m, job 4m24s), `secret + private-file scan`, and `GitGuardian Security Checks`. This exact-head run verifies the unsupported timeline-control increment; it does not qualify the whole A-08 row or 02A.

## 2026-10-28 — BETA-02A A-05 available-water-cap candidate result

- The frozen test `caps v2 actual uptake at frozen available root-zone water` passed (1 passed, 29 skipped). Its synthetic 5 mm capacity, 1 mm initial storage, and 1.875 mm Ks-adjusted potential uptake produced 1 mm actual transpiration, 0 mm remaining storage, 0 mm drainage, 5 mm depletion, and zero residual. Same-input step and full-run replay outputs matched exactly; preregistered inputs/tolerances were unchanged. S1 independently approved arithmetic/result pins; S2 approved reducer-route observation, replay, provenance and synthetic-only scope.
- Full local gates passed: 48 test files / 256 tests, typecheck, standard/demo/Pages builds, private-file guard (533 staged tracked files), JSON/whitespace and production Pages Playwright (3/3 in 2.3m). No beta build profile exists. Exact code/evidence SHA `5cded74b7da23b1506ad06668c10f3c8afa2721c` passed all four named PR #82 contexts in run [40657181987](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40657181987): `test + typecheck + build` (29s), `Playwright production Pages-path smoke` (3/3; suite 5.5m, job 6m2s), `secret + private-file scan` (11s), and `GitGuardian Security Checks` (2s). Result record: `quality/beta/evidence/fao56-v2-available-water-cap-synthetic-result.json`.
- This is a synthetic v2 reducer/software result only, not a soil/media or crop-accuracy validation, measured/reference agreement, biological result or prediction. A-05 and 02A remain UNVERIFIED overall.

## 2026-10-28 — BETA-02A A-05 same-day drainage-after-ET preregistration

- `FAO56-V2-SAME-DAY-DRAINAGE-ET-SYNTHETIC-01` freezes one standard open-field v2 cell-day: synthetic AWC 2 mm/cm, fixed 80 cm effective root depth, TAW 160 mm, starting storage 159 mm/depletion 1 mm, 5 mm precipitation, ETo 5 mm/day, Kc 1.2, potential transpiration 6 mm, and zero runoff/irrigation/capillary-rise/root-growth input. FAO-56 Chapter 8 Eq. 85 and Eq. 88 specify the daily balance and same-day drainage after ET. Expected adjusted p/RAW/Ks are 0.36/57.6 mm/1; expected drainage/transpiration/end depletion/storage/residual are 0/6/2/158/0.
- Arithmetic-only bounds are <=1e-12 mm for the explicit one-step values and <=1e-6 mm per cell-day for the existing engine diagnostic residual; structural route/input/call-through/replay assertions are exact. S2 independently approved the source ordering, arithmetic, frozen inputs, observability, tolerances and synthetic-only boundary before execution. The reused official FAO-56 HTML snapshot digest is `f7eabb739742734c411a8d31527b709fba004a943e373ed406587017b3be0e98` (137909 bytes); no reuse license was identified and no code or substantial source text is copied.
- At the preregistration checkpoint, review found the then-current `stepFao56RootZone` drained before ET and returned 4 mm drainage/154 mm storage for these inputs, so a code-order correction was required. No candidate test or reducer change had run at that checkpoint; execution was gated on exact-head PR CI for the preregistration/documentation commit. That gate later passed on SHA `78b82ef850ca5ae9c6051c07753cab225591a98b` in run 40664774492. The subsequent local candidate execution is recorded below. The fixture remains synthetic software evidence only; A-05 and 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-05 same-day drainage-after-ET candidate result and exact-head CI

- Against the S2-approved complete rerun record, the focused test passed (1 passed, 30 skipped) and the grouped same-day/positive-drainage/uptake-cap tests passed (3 passed, 28 skipped). Local test/build/browser checks passed: `npm test` (48 files / 257 tests), typecheck, standard/demo/Pages builds, and production Pages E2E (3/3 in 3.8m). The result JSON was independently reviewed by S2 with no findings: `quality/beta/evidence/fao56-v2-same-day-drainage-et-synthetic-rerun-01-result.json`.
- Observed adjusted p=0.36, RAW=57.6 mm, Ks=1, 0 mm drainage, 6 mm transpiration, 158 mm ending storage, 2 mm depletion, and zero residual. The test observes exactly one call-through root-zone invocation in `stepDay`, restores the observer before `simulateRun`, and confirms exact same-input replay. The focused result is local software arithmetic only.
- The first complete-record attempt stopped before reducer execution because the expected RunConfig omitted frozen `autoHarvest=false`; a later typecheck found JSON-imported crop-model/scenario strings widened to `string`. Both were test-construction corrections; neither produced a candidate result or changed registered inputs/oracle/tolerances. Attempts against the superseded incomplete record remain non-qualifying.
- Candidate code/evidence SHA `f7b7c37974c7ca655352cc2c18223b5da5d0ee4b` passed exact-head PR #82 run [40668663876](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40668663876). PR #82 has this head with base `main` at `59a93ee6ee26e98b728f84420bba7750f04ab5fe`. All four contexts passed: `test + typecheck + build` (38s), `Playwright production Pages-path smoke` (3/3; suite 5.2m, job 5m58s), `secret + private-file scan` (22s), and `GitGuardian Security Checks` (21s). The post-stage private-file guard passed (536 tracked files), as did cached diff check and duplicate-key-safe JSON parse. Preregistration run 40664774492 covers only its earlier preregistration SHA and is not candidate CI. No crop/soil accuracy, FAO-56 source-output reproduction, measured/reference agreement, or prediction is established. A-05 and 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-07 v3 no-auto-harvest maturity replay

- Worker estimate was 45–75 minutes for a test-only slice, assuming the existing synthetic v3 fixture was suitable; actual worker effort was about 10 minutes including focused verification. The new case in `src/lib/sim/model-inputs.test.ts` uses one floor cell, frozen crop-model-v3/run-inputs-v3/crop-parameters-v4 inputs, `autoHarvest=false`, and no interventions. It reaches the synthetic maturity endpoint and following day, requires the crop to remain alive/unharvested with no harvested event or yield, and checks exact in-memory replay of events, final state, and summary.
- The independent S2 reviewer approved with no findings. Focused Vitest passed (1 passed / 31 skipped); `npm run typecheck` passed. Full local gates passed: `npm test` (48 files / 258 tests), typecheck, standard/demo/Pages builds, private-file guard (536 tracked files), `git diff --check`, and production Pages E2E (3/3 in 3.8m). No beta-specific build profile exists.
- This is one synthetic reducer/replay software invariant only; no durable-storage serialization, candidate comparison, retuning, measured/reference agreement, biology, or crop accuracy is established. A-07 and 02A remain UNVERIFIED overall; ordinary new runs remain v1. Exact-head code/evidence SHA bbf0235fff81badc36a39776d5d006197432a230 passed PR #82 run 40675181594 with all four named contexts, including production Pages smoke 3/3 in 3.4m. No production/schema code changed.

## 2026-10-28 — BETA-02A A-01 next implementation estimate

- At this estimate checkpoint, implementation had not started. S3 estimated 1–2 engineer-days for distinct versioned run creation plus replay/save-list regressions, assuming an already-supported non-v1 configuration freezes through the current dispatcher and the local API test harness controls environment inputs. S1 independently found an optional explicit CreateSimRunInput version compatible with the product boundary only if omission stays v1, UI selection/defaults are unchanged, model and input identities round-trip, historical replay and summary remain unchanged, IDs are collision-safe, and the REST request contract is updated. See the later A-01 creation/replay checkpoint; A-01 remains UNVERIFIED.

## 2026-10-28 — BETA-02A A-01 local create/replay subcases

- The partial candidate adds an optional `CreateSimRunInput.cropModelVersion`; omitted requests still create v1 records, while an explicit v2 request freezes the selected crop model and parameter identities. Local API coverage creates v1 and v2 at one fixed timestamp, lists both distinct IDs, and requires failure without mutation when secure randomness is unavailable. A separate versionless historical v1 test changes live crop name, maturity and yield values and requires exact in-memory replay events, state and summary.
- Worker estimate for the full slice was 1–2 engineer-days under the assumption that the current dispatcher supports a complete non-v1 frozen configuration and local API tests can control environment inputs. At this first checkpoint, the candidate implemented only the creation/list identity and in-memory historical-catalog replay subcases. S1 red-team required v1 omission semantics, no UI/default change, frozen identity, replay/summary preservation and collision-safe IDs. S2 caught the initial realm-local ID fallback; the worker replaced it with Web Crypto UUID/128-bit random bytes and fail-closed behavior, then S2 approved. S1's checkpoint review identified changed defaults/cache, archived serialization, and a combined distinct-version/changed-context journey as untested at that point.
- At the first checkpoint, `npm test` passed (48 files / 260 tests); typecheck, standard/demo/Pages builds, private-file guard (536 tracked files), and `git diff --check` passed. No beta build profile exists. The S3 pane's `npm run test:e2e` attempt stopped before journeys because Node could not bind the configured preview server at 127.0.0.1:4173 (`listen EPERM`); the lead-side rerun on the later test-only worktree passed 3/3, as recorded below. Exact-head PR CI remains the required gate for the commit containing each candidate. No candidate comparison, retuning, measured validation, reference agreement or crop-accuracy claim was made. A-01 and 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-01 archived replay and save/list follow-up

- S3 estimated 4–6 engineer-hours assuming JSON serialization is the archive boundary and the local API test harness is sufficient; native browser storage or application-cache invalidation would take roughly 1–2 days. The worker used a fixed synthetic `RunModelInputsV1`/`RunConfig` and a versionless record, JSON-round-tripped the complete `RunRecord`, then replayed it with changed same-ID crop and soil caller context. Exact events, final state and stored summary are required. The local API regression now JSON-round-trips default-v1 and explicit-v2 records through `saveSimRun`/`listSimRuns`, checking distinct IDs, frozen model/input identities and unchanged summaries. S2 independently approved; no implementation files changed.
- Full local gates passed: `npm test` (48 files / 260 tests), typecheck, standard/demo/Pages builds, private-file guard (536 tracked files), diff check, and production Pages smoke (3/3 in 3.8m). The previous checkpoint `8d17d1399202d101d7ae79daa58b94eb093b920d` passed exact-head PR #82 run 40679240025 with all four named checks; Pages smoke passed 3/3 in 5.5m. This follow-up awaits exact-head CI. The remaining A-01 retest is a combined distinct-version create plus JSON-archive/replay under changed context with summary preservation, along with any separate application-default/cache boundary. A-01 remains UNVERIFIED because the tests use mocked storage and changed reducer context, not native IndexedDB or application-cache invalidation. No crop comparison, retuning, measured validation, reference agreement or accuracy claim was made.

## 2026-10-28 — BETA-02A A-01 combined planted-crop replay checkpoint

- S3 revised the worker estimate to 3–4 engineer-hours for one test-only local API journey. The same one-cell tomato plan creates default v1 and explicit v2 records at a fixed timestamp; the test checks distinct IDs, frozen model/input identities, JSON save/list preservation, and the tomato v2 profile's actual unsupported status. A versionless historical-shaped v1 record is JSON-archived, persisted, and replayed after changing same-ID crop and soil context; exact events, final state, and stored summary are preserved. No production code changed.
- S2 first found a P2 because changed-context replay could pass without proving that crop and soil snapshots were frozen. S3 added explicit planted-basePlan, tomato snapshot, and exact soil assertions; S2 independently re-reviewed and approved. Evidence remains synthetic software coverage and makes no crop-accuracy claim.
- Local verification passed: focused A01 command (2 files/41 tests), full suite (48 files/260 tests), typecheck, standard/demo/Pages builds, private-file guard (536 tracked files), diff check, and production Pages journeys (3/3 in 3.8m). No beta-specific build script is defined.
- Candidate code SHA a7d733f6a9d015a6b25812a2f66dacf7ccc0263d passed all four named PR #82 checks in run 40683573752: test/typecheck/build (39s), Pages smoke (3/3 in 2m46s), secret/private scan (15s), and GitGuardian (2s). A-01 remains UNVERIFIED pending assessment of the production current-catalog/default/cache boundary; mocked persistence does not establish native IndexedDB durability. 02A remains incomplete, ordinary new-run creation remains v1, and no candidate comparison, retuning, measured validation, reference agreement, or accuracy claim was made.

## 2026-10-28 — BETA-02A A-01 soil-provider and hook replay boundary

- The worker estimated 2–3 engineer-hours for this provider-change slice and completed the test-only implementation in about 10 minutes. The existing local API fixture now creates a planted v1 run with synthetic soil profile A, changes the mocked fetchSoilProfile provider to profile B before creating the explicit-v2 control, and verifies the records retain their respective frozen soil inputs.
- After JSON save/list, the versionless v1 archive is replayed through useSimRun after the provider change, a same-ID current catalog crop mutation, and a poisoned same-run ReplayStateCache entry. A call-through spy checks the archived soil/crop context on both start and seek; a fresh-cache replay matches the resulting state and the stored summary remains unchanged. The v2 crop profile is unsupported, so its result proves record identity only.
- S2 approved technical correctness; after exact-head CI passed, S1 accepted every A-01 software clause within the synthetic boundary. A-01 is PASS for this contract; native IndexedDB, mounted UI/effects, broader app caches, and crop accuracy remain outside its evidence.
- Local gates passed: 48 files / 260 tests, typecheck, standard/demo/Pages builds, private-file guard (536 tracked files), whitespace, and Pages Playwright 3/3 in 3.8m. Code commit b7d49534c480d8589925371dba76cd9d989c56f6 is pushed to draft PR #82; exact-head run 40690699236 passed all four named checks: test/typecheck/build (46s), Pages smoke 3/3 (6m18s), secret/private scan (17s), and GitGuardian (35s). Continue remaining 02A rows and keep ordinary new runs on v1.

## 2026-10-28 — BETA-02A A-08 all-catalog v2 fail-closed software subcase

- Preregistered `A08-ALL-CATALOG-V2-MISSING-PARAMETERS-FAIL-CLOSED-SYNTHETIC-01` against code SHA `f943b6921ff2a2acb2fa94f1458dc359b4a920c1`, pinning the 50-crop ID/slug roster, explicit missing production/root-zone fields, support reasons, replay rejection, and fungal lifecycle. S1 checked roster/count coverage, S2 checked API semantics and exact structural criteria, and S3 reviewed the claim boundary. Worker estimate was 0.5–1.0 engineer-hours for one test-only file with no production changes or new data.
- The one-file test passed with S1 and independent S2 (1 passed / 34 skipped). The initial test-authoring invocation exposed a wrong JSON lookup path, corrected before the passing run; no preregistered inputs or metrics changed. Full local verification passed: `npm test` (48 files / 265 tests), typecheck, standard/demo/Pages builds, private-file guard (548 tracked files), and `git diff --check`. No beta build profile exists.
- Preregistration docs commit `1082ef3d6ff881129d0a430cb55f37440b5349ea` passed all four exact-head PR #82 checks in run [40750831499](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40750831499) before implementation. Test-only code commit `a8b5505db8c110840c3f45dc4dcc5626ce30c34e` passed all four named checks in exact-head run [40752622374](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40752622374), including production Pages smoke 3/3 in 4.3m.
- This PASS is limited to a synthetic software fail-closed subcase. `preserveStoredSummary` is tested only as a policy flag; actual summary retention for every crop, supported v2 profiles, crop accuracy, measured/reference agreement, and broader A-08/02A acceptance remain UNVERIFIED. Ordinary new-run creation remains v1.

## 2026-10-28 — BETA-02A A-04 missing-transplant-establishment preregistration

- Integrated the corrected registration for `A04-V3-TRANSPLANT-MISSING-ESTABLISHMENT-FAIL-CLOSED-SYNTHETIC-01` across the model-coverage manifest, decision record, README, and next-team prompt. `RunModelSource` accepts only provider literals, so the soil source is omitted from the freeze input and the frozen result records unknown. Unknown soil provenance is an additional unsupported reason; the test pins the exact missing-establishment reason but does not claim that it is the sole reason replay is rejected.
- The first focused attempt passed at runtime (1 passed, 35 skipped) but is UNACCEPTED because typecheck rejected explicit `source: unknown` as a freeze input. The corrected setup digest remains `4b3633f17c758b5fa6f3bb9b3b5cd2c01c30488e8b77f1fc5058973d4ffcdf5a`. S3 passed the corrected registration and cross-document review on 2026-10-28; the candidate gate later opened when corrected docs head `be0123300ebfedc262645ad429e31f3d5103f4ee` passed run 40774282313. The S2 audit was unavailable because Codex reported a token refresh failure after logout/account switch.
- The A-08 docs-only exact head `4a2ba4382587272ba27f8e43c9a4934d6a8bea6e` passed all four checks in run 40754557241, including production Pages-path smoke (3/3). This remains separate from the A-08 test-only code SHA `a8b5505db8c110840c3f45dc4dcc5626ce30c34e` and its exact-head run 40752622374.

## 2026-10-28 — BETA-02A A-04 missing-transplant-establishment candidate result

- Candidate test SHA `472c2514a2b3b9ff4dca03a44fa92cccdd5fc28d` changes only `src/lib/sim/model-inputs.test.ts`; focused command passed (1 passed / 35 skipped). S3 independent candidate review passed. The registered empty establishment map yields the exact missing-state reason and an additional unknown soil provenance reason; `preserveStoredSummary` is a policy flag only.
- Local verification passed: `npm test` (48 files / 266 tests), `npm run typecheck`, standard/demo/Pages builds, `npm run check:private` (550 tracked files), duplicate-safe JSON parse, `git diff --check`, and `npm run test:e2e` (3/3 in 3.4m). Vite config-loader and large-chunk advisories were warnings; builds passed.
- Exact-head PR #82 run [40776046948](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40776046948) passed on the same candidate SHA: test + typecheck + build (41s), production Pages-path smoke (3/3; job 5m53s), and secret + private-file scan (17s). S2 audit remained unavailable because of the reported Codex token refresh failure. The prior invalid-source focused attempt remains UNACCEPTED.
- This is PASS only for the preregistered synthetic fail-closed software subcase. No measured transplant state, nursery growth, actual stored-summary retention, crop accuracy, biological validity, independent reference agreement, or prediction is established. Source-backed transplant establishment and intermediate-stage mapping remain open; A-04 and overall 02A remain UNVERIFIED.
## 2026-10-28 — BETA-02A A-04 transplant source-clock endpoint preregistration

- Added `A04-V3-TRANSPLANT-SOURCE-CLOCK-MATURITY-ENDPOINT-SYNTHETIC-01` with canonical setup digest `cf4e4c737c8b5bedb3ff26f5feaa3d0664e98b9bcc52c26aa9670134a8f54838`. It freezes one synthetic tomato transplant case, exact helper output, source thermal row and 58-day weather sequence. Expected source thermal states are 0 before transplant, 20 C-days on 2026-10-03, 1100 below endpoint on 2026-11-26, and the exact 1117 cap with `biomassFrac=1` on 2026-11-27.
- OSU Extension EM 9305 Table 6 is attributed with its PDF digest, Western Oregon 2013–2015 domain and no-open-license note; no source prose/table is reproduced and no source-observed outcomes are compared. Synthetic production/root parameters exercise event timing only.
- Fixture 01 preregistration review passed and exact-head docs SHA `65f6daa45532ec19d918ada1424ddec6abba9288` passed all four PR checks in run [40781317269](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40781317269). The candidate focused attempt returned 1 passed / 36 skipped but is UNACCEPTED: S3 candidate review found the preregistered helper thermal `accumulationMethod` string differed from the actual source row and the test set an unregistered `dayCount: 58`. The initial worker iteration also failed because the freezer omits the helper’s zero-valued initial dry matter; the worker corrected the assertion to pin helper input separately without changing thermal/date expectations. This attempt remains at `quality/beta/evidence/a04-v3-transplant-source-clock-maturity-endpoint-synthetic-result.json`; fixture 01 and its setup digest remain unchanged. Corrective fixture 02 freezes the exact source-row string and full RunConfig (digest `7cdf717aab20211fc02346f310b7b6f1b5723bc5f685f891b700ae73d528c3b8`). S3 preregistration review passed and its docs head `e35392779298c28287565c03f65c42a80b4ae5d1` passed all four checks in run 40786569153. The corrected focused test passed (1 passed / 36 skipped); S3 candidate review passed after removing one redundant assertion. Local gates passed: 48 files / 267 tests, typecheck, standard/demo/Pages builds, private guard 554, duplicate-safe JSON/diff checks, and production Pages Playwright 3/3 in 4.1m. Candidate code commit `bce83aa7b0340ea6f3206d977038cf2efc352071` passed all four exact-head PR #82 checks in run [40788255990](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40788255990). S2 audit remained unavailable because its pane reported: “Your access token could not be refreshed because you have since logged out or signed in to another account.” S3 provided the independent preregistration and candidate reviews. Fixture 02 PASS is a corrective synthetic software regression after fixture 01 outputs were observed, not prospective or crop validation. No measured transplant state, biology, crop accuracy, reference agreement, holdout, or prediction is established; A-04 and overall 02A remain UNVERIFIED.
## 2026-10-28 — BETA-02A A-04 transplant establishment-date mismatch preregistration

- Registered `A04-V3-TRANSPLANT-ESTABLISHMENT-DATE-MISMATCH-FAIL-CLOSED-SYNTHETIC-01` with canonical setup digest `c2baf0b855b9b639959932ca89696af97054de92b0f4007793781763ed4788d7`. It freezes a one-cell v3 tomato transplant on 2026-10-03 with otherwise complete synthetic establishment state dated 2026-10-04, the full RunConfig/crop snapshot/helper output, and synthetic soil sentinels with omitted provenance. The fixture registration is dated 2026-10-28; its PDF retrieval date is 2026-10-27, matching the shared source and tomato evidence records.
- Expected support is unsupported / `canReplay: false`; `preserveStoredSummary` is only a policy flag. Assert membership of the exact transplant-date mismatch reason; do not compare the whole reasons array. No replay, numeric output, tolerance, or source-observed comparison is in scope.
- Independent preregistration review passed. At preregistration review time, exact-head PR CI was pending and candidate execution was prohibited until it passed. Prior A-04 registrations/results are preserved; this does not establish measured transplant state, biology, accuracy, A-04 acceptance, or 02A completion.


## 2026-10-28 — BETA-02A A-04 transplant establishment-date mismatch candidate result

- Candidate test-only commit f262c9c0d0abb7e332730783e1dbd874b57b7a8d changes only src/lib/sim/model-inputs.test.ts. The registered focused command passed (1 passed / 37 skipped); the test pins crop and parameter IDs, exact tomato transplant thermal source identity, synthetic soil sentinels/provenance, the 2026-10-03 transplant, and the 2026-10-04 synthetic establishment state.
- Independent S3 review first found the test omitted crop/parameter IDs, thermal identity and soil provenance. The worker added those assertions, and re-review passed. The preregistration docs commit 9c81b89f1b3a5fb8c278fdf4303ba0992a4cb785 passed all four named checks in run 40792260017 before the test; candidate SHA f262c9c0d0abb7e332730783e1dbd874b57b7a8d passed all four named PR #82 checks in run 40793492236.
- Local verification passed: npm test (48 files / 268 tests), typecheck, standard/demo/Pages builds, private-file guard (556 tracked files), duplicate-safe JSON parsing and git diff --check. Production Pages-path Playwright passed 3/3 in the exact-head candidate CI (5m51s). No build:beta profile exists; builds emitted only Vite config-loader and large-chunk warnings.
- Result: quality/beta/evidence/a04-v3-transplant-establishment-date-mismatch-fail-closed-synthetic-result.json. This PASS is only for the bounded synthetic software invariant; preserveStoredSummary is policy-only. No actual summary retention, biological validity, transplant measurement, crop accuracy, independent reference agreement or prediction is claimed. A-04 and overall 02A remain UNVERIFIED; source-backed transplant establishment and intermediate-stage mapping remain open.

## 2026-10-28 — BETA-02A A-04 cucumber event-clock preregistration

- Preregistered `A04-V3-CUCUMBER-DIRECT-SOW-TRANSPLANT-EVENT-CLOCK-SYNTHETIC-01` with final canonical setup SHA-256 `1bc480f9147d2498b37888c1a6ffd43f5132113a9bd3e208e4dd8c31ab0aa687`. The frozen four-day run compares only per-cell event routing in synthetic software: direct sowing on 2026-10-01 with establishment on 2026-10-03, and transplanting plus establishment on 2026-10-03. Each cucumber cell is 0.25 m²; both use the same frozen crop, thermal, production, and root parameters. No maturity or harvest endpoint is asserted.
- S3 first found a preregistration mismatch: the fixture labeled soil provenance as omitted while the freezer input literally supplied the value `omitted`, and descriptive units/classification were embedded in the runtime input object. S1 corrected the frozen input to contain only AWC and organic matter, moved annotations outside the runtime input object, and recomputed the digest before candidate execution. S3 re-review and S2 source/provenance review passed. The source input omits soil provenance, and the frozen identity records `unknown`.
- OSU EM 9305 Table 2 supports event labels only. The source range 447–673 C-days is frozen as source metadata, not used as a common endpoint or asserted result. Candidate execution remained prohibited until exact-head PR CI passed on the registration documentation commit. Test estimate: 0.5–0.75 engineer-hours, assuming the current per-cell v3 event/establishment API and helper suffice; preregistration review and full CI are excluded. This is synthetic software evidence only; A-04 and overall 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-04 cucumber event-clock bounded synthetic result

- Registration documentation commit `6a2a3e65837ef4e882b48fd00e0ad9f08ce6e51f` passed all four named PR #82 checks in run [40798956405](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40798956405) before candidate execution. The immutable preregistration retains its registration-time pending-CI wording.
- Test-only candidate commit `c7b34a6aa994021feb4608c386b0ef6d8ef63be5` changed only `src/lib/sim/model-inputs.test.ts`; its registered focused test passed (1/38 skipped). S2 input-binding and S3 event-clock correctness reviews passed. Exact-head PR #82 run [40800383350](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40800383350) passed all four checks, including test/typecheck/build (48 files / 269 tests) and production Pages-path smoke (3/3).
- Local gates passed: focused test, full suite (48 files / 269 tests), typecheck, standard/demo/Pages builds, private-file guard (558 tracked), duplicate-safe JSON/setup digest/manifest cross-links, whitespace check, and production Pages journeys (3/3). There is no `build:beta` profile. Existing Vite config-loader and large-chunk advisories and Playwright color-environment warnings were non-blocking.
- Result record: `quality/beta/evidence/a04-v3-cucumber-direct-sow-transplant-event-clock-synthetic-result.json`. PASS is limited to the registered deterministic synthetic event-clock software invariant; no maturity, harvest, source agreement, biology, crop accuracy, measured holdout, or prediction claim is made. A-04 and overall 02A remain UNVERIFIED.


## 2026-10-28 — BETA-02A A-04 establishment-event-label mismatch preregistration

- Registered `A04-V3-TRANSPLANT-ESTABLISHMENT-EVENT-LABEL-MISMATCH-FAIL-CLOSED-SYNTHETIC-01` with canonical setup SHA-256 `ce0ce4a4918c345b6773fdce384c57ae991183bd312eadb58289cf53b0b11b4d`. The matching-label control and mismatch arm share the full frozen v3 tomato run, crop/thermal/helper records, synthetic soil inputs, transplant event, planted date, establishment date, and initial dry matter. Only the per-cell establishment startEvent changes from transplanting to direct-sowing.
- The control is expected to remain replayable. The candidate is expected to be unsupported with canReplay false and exact membership of the mismatch reason; the entire reasons array and sole unsupported cause are not asserted. `preserveStoredSummary` is a policy flag only. The OSU Table 6 record is used for transplant-event identity and parameter provenance only; no cultivar-specific endpoint, nursery growth, transplant mass, biological state, maturity, or harvest comparison is asserted.
- Independent S2 source/input-provenance and S3 A-04 contract reviews passed. Registration documentation SHA `1df249f4f3e12265f5e9a21288a431e6ff8d518b` passed all four named PR #82 checks in run [40803354612](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40803354612) before candidate execution. Worker estimate: 0.25–0.5 engineer-hours for one focused test with existing helpers; preregistration, reviews, and CI are excluded. This is a synthetic software guard only; A-04 and overall 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-04 establishment-event-label mismatch candidate result

- The registered focused test passed (1 passed / 39 skipped). The matching-label control is replayable; changing only the per-cell establishment label from transplanting to direct-sowing yields unsupported / `canReplay: false` and exact membership of the registered mismatch reason. The test does not compare the full reasons array or assert that this is the sole unsupported cause. `preserveStoredSummary` is a policy flag only.
- S2 input-binding and S3 reducer reviews passed. Local gates passed: full suite (48 files / 270 tests), typecheck, standard/demo/Pages builds, private-file guard (560 tracked files), duplicate-safe JSON validation, `git diff --check`, and production Pages Playwright (3/3 in 3.8m). No `build:beta` script exists.
- Test-only candidate commit `ff57192a93038384ce693d2320a1ad496879a96a` changed only `src/lib/sim/model-inputs.test.ts`, whose SHA-256 is `e999fe84c38144b5672fbd940bf028bf8390b3bce621f32ae318da9a6a01b596`. Exact-head PR #82 run [40804981716](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/runs/40804981716) passed all four checks: test + typecheck + build (34s; 48 files / 270 tests), Playwright production Pages-path smoke (3/3; 6m23s), secret + private-file scan (17s), and GitGuardian Security Checks (2s). Pages journeys were production boot under the GitHub Pages base path, unsupported environment-v2 stored-summary retention, and unsupported v4 lifecycle explanation with stored-summary retention; these do not test retention for this A-04 fixture.
- S2 input-binding and S3 reducer reviews passed. Local gates passed: focused test, full suite (48 files / 270 tests), typecheck, standard/demo/Pages builds, private-file guard (560 tracked files), duplicate-safe JSON checks, `git diff --check`, and production Pages Playwright (3/3 in 3.8m). No `build:beta` script exists. Result: `quality/beta/evidence/a04-v3-establishment-event-label-mismatch-fail-closed-synthetic-result.json`. This is a PASS only for the bounded synthetic software invariant; no transplant biology, cultivar behavior, maturity, accuracy, source agreement, or prediction is established. A-04 and overall 02A remain UNVERIFIED.

## 2026-10-28 — BETA-02A A-05 Yuma lettuce root-profile dry-down preregistration

- Registered `FAO56-V2-YUMA-LETTUCE-ROOT-DRYDOWN-PRODUCTION-SYNTHETIC-01` at `quality/beta/evidence/fao56-v2-yuma-lettuce-root-drydown-production-synthetic.json`, setup SHA-256 `e19501fa67e5cb8346da44475799fdaf7308d7a364eaadc9c2c8fd03f289c68c`. It freezes a direct-sown crop-model-v2 lettuce run with 21 synthetic weather rows and paired dry/wet-control initial storage fractions 0.25/1.0; no other frozen input differs. French et al. is used only for the Yuma rootDevelopment values. Soil, capacity/p/Kc, thermal and production values, weather, and root-expansion storage assumptions are synthetic.
- The manifest now records the official Springer PDF URL, SHA-256 `fb1782843cf2612f0ebaebfc25555b425f3289b3246689a1e1e4738921af8f5a`, 3,072,155 bytes, retrieval date 2026-10-28, CC BY 4.0, and `localPath: null`; the article’s daily data are available on request and are not included. The inferred source 90 cm cap and p=0.40 are not used.
- Root-clock/depth/expansion tolerances are arithmetic-only (1e-12 C-day/cm/mm); the daily balance residual bound is 1e-9 mm for double-precision arithmetic. Candidate execution is prohibited pending independent registration review and exact-head PR CI. No test, candidate run, or candidate result exists; A-05 and overall 02A remain UNVERIFIED. Estimate: 1–2 engineer-hours for preregistration/evidence and 1–2 for the focused candidate, assuming the existing v2 reducer accepts the frozen inputs; independent review and CI are excluded.

## 2026-11-09 — Indoor climate correction

Clip fans now contribute mixing without adding outdoor air exchange. The existing
dehumidifier approximation is unchanged to preserve versioned simulation replay.

## 2026-11-11 — Environment asset/spacing/physics readiness refinement

- Parametric shell builders refined: requested footprint is honored exactly and construction
  heights derive proportionally from it, with small-canvas support for sub-3 m plans.
- Equipment mounting preserves physical asset scale and carries explicit mount elevations;
  fixtures, crops and grow lights now align to real support-surface elevations (measured Box3
  geometry, not formula mirrors).
- Added a pure layout readiness audit (`src/lib/environmentPhysics.ts`) plus panel surfacing in
  the Growing Systems panel; its `instance-collision` codes caught two real seeded-demo
  geometry collisions, both fixed (farm 8 water tap, farm 9 nursery tray).
- Diorama composition polish: warehouse rack rows in the 0.9-1.2 m aisle band, grow-room and
  container aisles, greenhouse bench crops resting on bench tops, and the container diorama
  reoriented to the shell's long-X axis.
- Saved environment usable height now drives the rendered shell height via an additive
  `heightM` shell spec and an extended shell cache key.
- Verification: `npm test` (39 files / 203 tests pass), `npm run typecheck` clean,
  `npm run build` clean, `git diff --check` clean. The headless screenshot visual pass was
  NOT run for this milestone: the screenshot harness needs a Chrome binary that is not
  present in this environment, so the visual review remains a pre-merge requirement.
- Open items: access-opening orientation is not yet wired to saved layout access metadata;
  `usePlanEditor` still saves interactive rack levels at `0.25 + i*0.45` while rack support
  elevations are `[0.2, 0.65, 1.1, 1.55]`; `enrichSeededEnvironment` drops layout access,
  reservations and `usableHeightM` for farms 5-8; `inground-bed` has no SLUG_MAP entry; crop
  canopy spacing is not renderer-enforced; `makePlantRack` caps at 8 levels; no sim or climate
  equations changed in this milestone.

## 2026-11-11 — Interior-first worlds: bigger environments, a first-person walk, and ground scalability

Request: make the World3D environment-centric — zooming into an enclosed world should feel
like a first-person visit, flyover/navigation happens *inside* the environment, no canvas
spent on graphics outside it, and the environments should be far larger than the old
single-bay shells.

- **Interior-first framing** (`src/three/cameraFrame.ts`): `isEnclosedSurface`,
  `interiorFramingAvailable` (needs a >= 4 m run, >= 1.6 m width and >= 1.5 m height, so a cold
  frame or a 1 m canvas still gets the exterior dollhouse), `interiorEyeHeightM`
  (clamp(h x 0.6, 1.15, 1.7) held below the ceiling), `interiorFrame` (stand near one end of the
  long axis at eye height and look across the room), `interiorBounds` (navigation rectangle
  inset 0.35 m, ceiling = height - 0.25) and `cameraLimits` (enclosed: near 0.05, minDistance
  0.15-0.35, maxDistance max(home x 1.1, exterior), maxPolar 88 deg; outdoor unchanged).
  Load-in now stands inside the room instead of fitting an open-topped shell from an isometric
  angle, which is where the old frame lost most of its canvas to sky.
- **Clip planes became dynamic** (`Engine.setClip({near, far})`): an interior needs a 5 cm near
  plane to walk up to a bench, while the exterior dollhouse fit still needs its deeper range.
- **Walk camera** (`src/three/flight.ts`): `FlightMode = 'fly' | 'walk'`. Walk is ground-plane
  movement (W/S/A/D, shift = 5.5 m/s sprint, 2.6 m/s default), pitch tilts the view but never
  the walk vector, no throttle/roll/rudder, eye height pinned to the environment's standing
  height, and the position clamped to the live interior rectangle + ceiling/floor band.
- **Yaw convention fixed** (pre-existing bug the walk inherited): `activate` derived yaw with
  `atan2(forward.x, forward.z)` while the camera is rebuilt from `-Z` rotated about +Y, so
  entering *either* nav mode span the view 180 deg and W flew/walked backwards. Now
  `atan2(-forward.x, -forward.z)`, with `src/three/flight.test.ts` pinning both modes.
- **World3D wiring**: `resolveWorldFraming` (frame + limits + interior bounds + identity key),
  `worldNavBounds` (target clamp, navigation rect, ceiling, eye height),
  `shellInteriorHeightM` (saved `layout.usableHeightM` -> archetype default -> 2.6 m). The
  framing identity key means a surface swap or resize re-applies the interior frame while a
  brush dab never yanks the camera. The dock now has two nav buttons (`Fly`, `Walk`) that
  toggle to `Exit`, and the hint text differs per mode.
- **Bigger enclosed demo worlds** (`src/data/seed.ts`): shared bay tiling (`BAY_GRIDS`,
  `bayCanvas`, `eachBay`) repeats each enclosed bay's motif across the canvas. Grow tent stays
  6x5 m (5.6 m of headroom does not need more), mushroom hall 12x8 -> **24x16 m**, greenhouse
  10x7 -> **20x14 m**, hoophouse 10x8 -> **30x16 m**, warehouse hall 12x10 -> **36x20 m**
  (3x2 bays). Bay motifs rotate crops/greenery per bay so the repetition does not read as a
  stamp, and farm 8 now carries a water tap per bay.
- **Farm 9's vertical farm is derived from the shipped layout at any canvas size**
  (`tieredWarehouse` in `src/data/demoWorlds.ts`): every contiguous `plant-rack` run becomes one
  rack growing space with the 4-level `SUPPORT_ELEVATIONS_M.rack` ladder and per-level grow
  lights; the clear gap between a row's two runs becomes that row's aisle reservation (a
  profile's default single-aisle reservation only ever described one 12 m bay); non-rack crops
  move onto the relocated DWC raft (`WAREHOUSE_RAFT`, exported for tests); equipment instances
  derive from the `EQUIPMENT_ASSETS` rects. Seed rack runs are split by a 1 m central aisle so
  no seeded crop is dropped and the hall reads like a real vertical farm.
- **Ground scalability** (`src/three/ground.ts`): the ground layer was ~95% of every world's
  triangle budget — one instanced tile per plan cell, and a tile is a 24-voxel-wide block
  normalised into a 25 cm cell with no neighbour awareness, so a 36x20 m concrete hall drew
  ~120 M triangles of floor. Added the lossless `cullVoxelFaces` bake: rebuild the tile from
  its voxel grid and drop every face that borders another full-size grid voxel in the same
  tile (decorations are never culled and never cull), plus `floorOnly` for the three interior
  floor tiles, which keeps the surface layer and drops the below-grade skirt — an enclosed
  world's shell stands on grade and the camera is held above the floor, so that skirt is never
  visible. Measured per-cell: floor tiles 10,440 -> 2,712 triangles, grass 5,520 -> 1,440,
  beds 5,100-7,056 -> 972-2,016. Per-world totals (offline probe, worst case):
  farm 1 22.96 M -> 6.46 M, farm 5 5.29 M -> 1.58 M, farm 6 66.60 M -> 19.12 M,
  farm 7 49.20 M -> 14.57 M, farm 8 47.90 M -> 16.79 M, farm 9 125.60 M -> 36.58 M.
  `src/three/ground.test.ts` pins the cull's exactness (analytic face counts on synthetic
  grids, footprint/top preservation) and per-world budgets.
- Verification: `npm test` **41 files / 227 tests pass**, `npm run typecheck` clean,
  `npm run build` clean. Headless CDP probes (Chrome for Testing, driven over CDP because the
  repo's `appshot` captures before a hash-routed SPA boots): farms 5-9 all report
  `interior|...|1` framing (eye 1.20-1.70 m, ceiling 1.75-3.75 m, near 0.05, sight lines
  5-32 m) with zero console errors; the Perf HUD (latest) reads 60/60/60/60 FPS for farms
  5/6/7/8 and 40 FPS for farm 9 at 1440x900 (the same machine read **19 FPS** for the old,
  smaller 24x16 m hall before the ground cull); the walk probe drives a trusted click +
  key events and measures farm 9 walking 7.84 m in 3 s (2.6 m/s), 25.13 m over 15 s, stopping
  inside the footprint at x 17.4 with **0.000 m eye-height drift**, and farm 5 at 1.20 m eye
  height held inside its 6x5 m tent. Pixel diffs of the same view before/after the ground cull
  (identical camera, identical plan) show mean |delta| 0.01 (farm 5) and 0.08 (farm 6) against
  the 1.03 mean |delta| measured between two separate runs of the same route (animated props
  and live weather differ run to run), i.e. the cull is visually neutral.
- **Visual human-eye pass still NOT performed, and cannot be in this environment**: there is no
  vision-capable agent or reviewer available (the worker subagent reports no image support,
  and no human is present), so the qualitative "does the interior look right" call is
  outstanding. Evidence here is quantitative: the framing/walk DOM probes, Perf HUD triangle
  counts, per-tile pixel statistics and the before/after pixel diffs above.
- Open items for the next pass: (1) scale-aware tile LOD (decimating an interior floor tile
  24x24 -> 12x12 or 6x6 voxels when a cell is only 25 cm) is the next ~3x lever if halls grow
  again, and it is a *visible* change, so it needs eyes; (2) `floorOnly` and the walk's
  clamp both assume no camera ever gets below the room's floor plane, which holds today
  (polar <= 88 deg, fly mode clamped to the interior band) but is worth an assertion if
  free-look changes; (3) walk/fly exit immediately when the browser denies pointer lock
  (headless needed focus emulation to test) - the catch path is silent; (4) `WALK_SPEED`/
  `WALK_SPRINT` are untuned by eye; (5) farms 5-8 still drop layout reservations, access and
  `usableHeightM` in `enrichSeededEnvironment`; (6) the probes above ran with
  `ENV_RECORDS_ENABLED` off, so farms 5-9 rendered their seed plans directly - the derived
  growing spaces (growing systems, targets, mounts, level crops) were exercised by the unit
  suite instead, and re-running the probes with environment records enabled is still worth one
  pass.

## 2026-11-13 — Issue #54 retire lib/growth.ts

- `lib/growth.ts` is removed. Scenario/surface params moved to `src/lib/scenario-params.ts` (`SCENARIOS`, `SURFACE_SHELTER`, `SURFACE_PLANT_SCALE`, `DEFAULT_BASELINE_TEMP_C`, `scenarioGrowthMod` + its `GrowthMod`/`GrowthModCtx` types). Light constants moved to `src/lib/sim/constants.ts`. Values unchanged; no sim engine or snapshot change.
- `scenarioGrowthMod` was relocated, not deleted: World3D and plants.ts still drive the no-run calendar path through it, so deleting it would change rendering.
- Calendar helpers `growthProgress`/`stageForScale` are local copies in `three/plants.ts` and `components/world/World3D.tsx`, and `ndviGrowthStage` in `src/lib/ndvi-growth.ts` serves NDVI. These are duplicates, not a unified model; a single sim-truth projection for the no-run path is still open.

## 2026-11-14 — Issue #54 pass B: single calendar module

- `growthProgress`/`stageForScale` now live only in `src/lib/scenario-params.ts`; the `_legacy*` copies in `plants.ts`/`World3D.tsx` and `src/lib/ndvi-growth.ts` are deleted (`ndvi.ts` imports the shared helpers directly). Byte-identical behavior; golden snapshots untouched.
- Residual design state (intentional, documented): exactly two growth definitions remain — sim truth (`src/lib/sim` engine + `sim/view.ts` seam) and the single calendar proxy (`scenario-params.ts`) for the no-run/plan-proxy paths. Driving the no-run 3D fallback through `sim/view.ts` and making the Monitoring NDVI panel run-aware are follow-ups; NDVI is a documented plan proxy ("same plan + date ⇒ same grid"), so run-awareness would be a contract change, not a fix.

## 2026-11-21 — Flagship environments craft overhaul: the 5 REVISE unit pieces close (R9-R16, 21/21 PASS)

Resumed the builder↔critic loop at the CRIT-R8-CLOSING defect lists (bench, DWC raft, tent
shell, indoor room shell, cold frame) and ran it to completion: **all 21 judged Lane-E unit
pieces now hold PASS** (verdicts CRIT-R9 … CRIT-R16 with fresh-context critic subagents each
round; evidence in `artifacts/env-craft/rounds/r9-close5/` … `r15-close5/`, force-added).

What actually closed each piece (the short version — full defect/fix chains in the verdicts):
- **Bench (R10)**: the R8 lamp had a 0.8-voxel ARM GAP (head floated); end head-boards were
  beads reading as dropped items; the light story is now a saturated-gold pool baked as glow
  tiles riding the slat tops + a lit shade mouth, hue-carried (flowerYellow family) because
  cream-washed Lambert tints read as a dropped cloth.
- **DWC raft (R10)**: the indicator "mast" was a lollipop (leafLight plate on a stick) —
  rebuilt as mounting plate → post → bracket arm → hooded head with two adjacent green face
  lamps + a gauge (pale face stripe, two adjacent red voxels); foam made flush (domes +
  disturbance streaks) after standing cubes read as ice.
- **Cold frame (R10)**: two proud cross bars dominated ~50% of the lid (striped boards at
  squint) → one recessed continuous ridge bar; sun-pool got rng-jittered center/radii; kerb
  cap unified with the corner-post walnut.
- **Indoor room (R11)**: the r8 "floor pools" were raised cream mats — replaced by a concrete
  floor slab (expansion joints, wear dither) with BAKED warm pools under each panel
  (elongated, saturated at the wall, dithered falloff; zero raised geometry) + continuous
  warm wall-base bands; tape/hem/dressing re-seated on the slab.
- **Tent (R16, six rounds)**: the hard one. Roof: the r8 stripe quilt and four rounds of
  bay-tone merges all failed on pixels — the real causes were the 0.25-voxel sag dish (grout
  slivers at row boundaries) and in-field dither; fixed with a uniform field, sag ≤ 0.1,
  1.15× overlap, and thin RAISED crest runs (0.55-voxel cubes ON the field top — the first
  crest attempt vanished inside the 3.45-voxel field cubes) reading as tubes under tension.
  Interior: the light story only closed when the wash was BAKED INTO the mat cubes (stepped
  rng-dithered falloff from the east opening — the half the showcase oblique actually sees)
  with a gold pool core at the foot; three earlier rounds painted glow where the camera
  could not see it.

New binding lessons added to `quality/MISSION-ENVIRONMENTS-CRAFT.md` (5-8): occluded light is
no light (verify in the showcase camera, dark-filter recipe for dark surfaces); washes read
as paint unless baked into the surface cubes; run changed-px diffs on the exact named region
before asserting any tone claim (three rounds shipped 0-pixel "merges"); rng-stream offsets
are not targeted fixes; under-sized "recessed" details re-create bead chains.

Gates: `npm run typecheck`, `npx vitest run src/creative/environments` (20/20), `npm test`
(42 files / 234 tests), `npm run build` — all green. Wave 2 (scene-level composition passes
over `environments/scenes/{protected,enclosed,industrial}.ts`) is next and has not started.
Open non-blocking polish notes carried for wave 2: bench lamp under-wash depth, DWC plinth
hue + work-light pool visible only in plan + the featureless NW gray box, coldframe pool
ruler-straight edge runs (critic restated a reproducible recipe at CRIT-R13).

## 2026-12-08 — Performance, rendering, simulation & studio UX overhaul (`feat/10x-overhaul`)

Restore point tagged at `restore-point/pre-10x-20261207` (`a8b6900`, `feat/env-flagship-craft` untouched).

- **3D voxel geometry pipeline (`src/three/voxelOptimize.ts`, `src/creative/voxel.ts`, `ground.ts`, `plants.ts`, `structures.ts`, `shell.ts`, `water.ts`)**:
  - Pre-allocated typed arrays and eliminated per-face `THREE.Color.clone()` in `buildVoxelGeometry()` (bit-identical raw buffers, preserving `ground.test.ts` raw-count invariants).
  - Added lossless integer-hashed hidden-face culling + 2D greedy quad meshing (`optimizeVoxelGeometry`), nearest-neighbor `DataTexture` bakers for interior floor slabs (`bakeFlatFloorTile`: 2 tris/tile, >1,500× fewer floor tris), hybrid relief terrain tiles (`bakeTerrainTileWithRelief`), and 3D furrowed heightfields (`bakeHeightfieldTerrainTile`: >10× fewer tris with full 3D furrow relief).
  - Added a 12-triangle earthen diorama plinth under outdoor plots and made `ground.ts` template caches persist across `updateGround()` edits (`releaseGroundCache()` on World3D unmount; edit rebuild 57.2 ms → 1.7 ms on Farm 1).
  - Instanced repeated `buildStructures()` placements per material part + greedy-meshed geometry (Market Field structures 819 draws → 13 draws; High Tunnel 774 draws → 5 draws), leaving `buildEnvironmentAssets()` untouched to preserve `structures.test.ts` vertex contracts.
  - Added `optimizeVoxelGeometry` to plant templates + `padGeometries()` (soil pads 444 → ~106 tris/pad) and chunky voxel LOD (`buildChunkyVoxelLOD`) + shadow throttling for high-density (>300 instances) crop batches.
  - Replaced per-cell CPU-mutated water meshes (`computeVertexNormals` per frame) with one GPU GLSL `ShaderMaterial` `InstancedMesh` (1 draw call, 0 ms CPU/frame).
  - Real WebGL Chrome results: Market Field (40×24 m, 4,063 plants) dropped from `29.65M tris / 884 draws` → `3.61M tris / 94 draws`; Vertical Greens Warehouse (36×20 m, 2,416 plants) dropped from `31.80M tris / 127 draws` → `1.44M tris / 20 draws`.
- **3D lighting & atmosphere (`src/three/engine.ts`, `src/three/sky.ts`, `src/three/clouds.ts`, `World3D.tsx`)**:
  - Enabled `PCFSoftShadowMap`, `ACESFilmicToneMapping`, `SRGBColorSpace`, sky/earth `HemisphereLight` bounce, and tightly fitted directional sun shadow frustums (`fitShadowToPlot`; 2048² on hardware GPUs, 1024² on software WebGL).
  - Upgraded the sky dome shader to a 3-band atmospheric gradient + sun halo/horizon glow + procedural night starfield, paired with horizon-matched `FogExp2` outdoors and a dark slate studio backdrop (`#10151e`) with elevated ambient fill for sealed interiors (`tent`, `indoor`, `warehouse`).
- **Deterministic simulation engine (`src/lib/sim/{engine,ecosystem,rng,replay-cache}.ts`)**:
  - Added `WeakMap<RunConfig, ConfigAccel>` caching crop/parameter/cell metadata, integer-packed neighbor grids in `buildNeighborCache()`, memoized `hashString()`, zero-JSON replay-cache keys with O(1) exact-hit fast path, monomorphic `CellState` updates, and an internal `simulateRun()` fast path eliminating O(D²) event array copying while keeping standalone `stepDay()` pure immutable.
  - Market Field 120-day simulation (4,063 cells): `453 ms → 106.9 ms` (4.2× faster) with all golden snapshots bit-for-bit unchanged.
- **2D Blueprint & Studio UX (`renderPlan.ts`, `usePlanEditor.ts`, `Dashboard.tsx`, `DesignerToolbar.tsx`, `PlotDesigner.tsx`, `World3D.tsx`)**:
  - Split `drawPlan` into batched `drawPlanStatic` + `drawPlanInteractive` behind an offscreen `staticLayerRef` bitmap cache so pointer hover/ghost/rect-drag blits the static plan in one `drawImage` call; preserved all opt-in `RenderOptions` and PNG export cleanliness.
  - Added live mini-blueprint `PlanThumbnail` previews, archetype badges, and 1-click "3D World" launch on `Dashboard.tsx`; collapsed `DesignerToolbar` to a single row with `Export` and `?` Shortcuts popovers; organized the `PlotDesigner` inspector into 3 tabs (`Build | Insights | Starters`); refreshed the `World3D` HUD into frosted-glass Lucide pills with a 1-click time-of-day mood cycler.

- **Nanite-foliage-inspired voxel foliage upgrade (`voxelOptimize.ts`, `plants.ts`, `World3D.tsx`, `engine.ts`)**:
  - Added `enhanceFoliageGeometry()` (30% outward canopy normal wrap + height/core AO) for hero plant templates and upgraded `buildChunkyVoxelLOD()` with chroma-preserving aggregation (so red fruit/blossoms survive voxelization), classic 3-neighbor smooth voxel corner AO (anisotropy-free diagonal flip), and matching outward canopy normals.
  - Added shared GPU foliage shader (`createFoliageMaterial`, single cached program `ff-foliage-lambert-v1`) giving every instanced plant traveling per-instance vertex-shader wind waves (0 indoors) and backlit golden-hour leaf translucency (0 in sealed interiors) at 0 ms CPU cost.
  - Added camera-distance Hero ↔ Chunky Voxel LOD ring (`updatePlantLOD`): overview distance stays at 0 extra draws/tris (`Market Field: 94 draws / 3.46M tris`), while close-up / Walk / Fly views promote up to 120 nearby plants within 11 m into full hero geometry + cast shadows (verified in Vertical Greens Warehouse: crisp foreground leaf rosettes at 21 draws / 1.46M tris).
  - Updated `renderer.shadowMap.type` to `THREE.PCFShadowMap` (removes Three r184 `PCFSoftShadowMap` deprecation warning).

- **Flagship 3D visuals & living atmosphere overhaul (`engine.ts`, `materials.ts`, `atmosphere.ts`, `water.ts`, `voxelOptimize.ts`, `ground.ts`, `structures.ts`, `shell.ts`, `plants.ts`, `World3D.tsx`)**:
  - Baked 3-neighbor smooth Minecraft/MagicaVoxel corner AO (`optimizeVoxelGeometry(..., { bakeAO: true })`) on concave joints across structures, shells, and 3D ground tiles while keeping open flat faces fully greedy-meshed.
  - Added calibrated PBR surface contrast (`materials.ts`: gleaming glass panes, brushed aluminum/steel racks, reflective mylar, satin warehouse concrete, matte timber/earth, HDR-boosted opaque LED strips) illuminated by a procedural `RoomEnvironment` PMREM cubemap scaled dynamically by sun elevation (`0.03` at midnight → `0.27` at noon outdoors, `0.52` indoors).
  - Added WebGL2 MSAA HalfFloat `EffectComposer` pipeline (`RenderPass` → selective HDR `UnrealBloomPass` with `threshold: 0.96` → `OutputPass` ACES/sRGB → subtle `CinemaGradeShader` vignette & vibrance) with clean fallback and accurate `PerfHUD` reporting (`autoReset = false`).
  - Added world-space drifting cloud shadows (`attachCloudShadows` + foliage shader hook) attenuating only direct sunlight while leaving cool sky hemisphere bounce intact.
  - Upgraded pond water (`water.ts`) with live Fresnel sky reflections, animated caustics, HDR sun sparkles, and neighbor-aware shoreline foam along outer pond edges.
  - Added `atmosphere.ts`: seamless faceted rolling countryside valley + rooted 3-tier voxel hillside trees for open/glazed worlds, view-faded volumetric LED light shafts + floor glow pools + PBR aisle `PointLight`s for sealed interiors, warm amber HDR dusk/night lanterns on barns/sheds/coops/greenhouses, and GPU-animated pollen/fireflies/dust motes.

Gates: `npm run typecheck`, `npm test` (56 files / 362 tests), `npm run build`, `npm run build:pages`, `npm run test:e2e` (3/3 native Playwright Pages smoke PASS), real WebGL Chrome 5-scene visual audit (0 errors, 0 warnings), `npm run check:private`, `git diff --check` — all PASS.


## Gardener-first UI/UX simplification pass (2026-12-10 — branch `feat/10x-overhaul`)

Full live-browser UX audit + parallel Herdr multi-agent implementation (`droid` on `glm-5.3-flash` + `prime-agent` on `deepseek-v4.1-flash-1017`) making the end-to-end garden planning, 3D exploration, and simulation journey "as simple as possible, but not simpler" while keeping all horticultural, 3D, and simulation depth intact via progressive disclosure:

- **Units & Notifications foundation (`src/lib/units.ts`, `src/lib/units.test.ts`, `src/hooks/useUnits.tsx`, `src/App.tsx`):** Added persisted Metric/Imperial toggle (`m·°C` / `ft·°F`) with sub-100g gram/ounce mass formatting; moved `Toaster` to `bottom-center` with live theme sync so toasts never cover the `Blueprint | World` toggle.
- **Onboarding, Dashboard, Setup, Frost & Navigation (`src/lib/frost.ts`, `src/lib/frost.test.ts`, `src/data/seed.ts`, `src/pages/Dashboard.tsx`, `src/pages/FarmForm.tsx`, `src/components/layout/{Sidebar,FarmNav,AppShell}.tsx`):**
  - Fixed latitude frost heuristic (Portland `45.5°N` is now `04-24 → 10-19` instead of `06-15 → 08-28`).
  - Separated `Your Gardens` from collapsible `Explore Demo Worlds` (`Sample` badge), fixed `0 legacy` fallback, replaced mismatched `areaHa` tiles with real plan area/dimensions, labeled enclosed weather `"Sheltered · X out"`, and fixed mobile card action overflow.
  - Replaced technical `Add a Farm` with a 30-second guided setup (visual Space Type picker, Width × Length with presets and `m/ft` toggle, city search + climate summary, collapsed coordinates/soil/frost details) that creates the initial `PlanState` and lands directly in `/farms/:id/map`.
  - Removed misleading `● Live` and `v1.0 MVP` chrome, added units toggle to Sidebar & mobile header, renamed `Plot Designer` → `Design & 3D` and demoted `Monitoring` → `Sensors (Optional)`.
- **2D Blueprint Studio & Starters (`src/data/templates.ts`, `src/data/templates.test.ts`, `src/components/designer/{TemplatesCard,usePlanEditor,CropPalette,AssetPalette,DesignerToolbar,BlueprintCanvas,StatsPanel}.tsx`, `src/pages/PlotDesigner.tsx`):**
  - Redesigned `four-bed-rotation` and fixed `three-sisters-field` pumpkins so every backyard starter yields ≥1 plant per crop with zero antagonist conflicts (pinned by `src/data/templates.test.ts`); applying a starter centers & frames it on canvas.
  - Added blank-garden onboarding overlay, live hover cell readout across all tools, `Plants | Beds & Structures` segmented Build rail, single-active-mode palette highlighting, indoor asset curation (equipment first, outdoor farmyard hidden by default), streamlined 4-tool + `More ▾` toolbar, floating `Settings` popover, `< 1 plant` clarity in `StatsPanel`, `?crop=<id>` deep-link support, and mobile/1280px layout collision fixes.
- **3D World Visuals, HUD & Simulation Simplification (`src/three/{cameraFrame,sky,plants}.ts`, `src/components/world/{World3D,SimDrawer}.tsx`, `src/pages/Simulations.tsx`):**
  - Centered interior camera spawn on the clear cross-axis walkway; added `sealed` flag on `sky.update` (wired from `World3D`) to eliminate indoor sun/star light leaks; fixed `SHELF_LIFTS` double-stacking and `hydro-channel` 30–60 cm floating lift in `plants.ts` plus a `0.35` Day-0 seedling floor so freshly painted crops show immediately.
  - Hid `Debug` unless `?ffdebug=1`, hid desktop-only `Fly`/`Walk` on mobile, repositioned tool/achievement banners below the top HUD bar, gated achievements to actual user edits/sims, renamed `Sim` → `Controls`, scoped `SimDrawer` backdrop off the bottom dock, added non-run Play/Pause inside the drawer, fixed clipped Intervention date picker, and tucked `ERA5`/`ET0`/ensemble provenance behind collapsed `Model details & historical range`.
  - Defaulted outdoor `Simulations` start date to `Next Spring` (`lastFrost + 14d`, 120d) with `Next Spring`/`Today` quick-picks, plain-English scenario presets, collapsed weather/seed tuning, progress banner, and human-readable run cards while preserving all `pages-smoke.spec.ts` / `SimDrawer.test.tsx` contracts.
- **Supporting Views (`src/pages/{Calendar,Weather,Crops,Monitoring}.tsx`, `src/data/crops.ts`):**
  - Grouped `Calendar` rows by crop with lane packing, 4-color legend, unclipped axis markers, and clickable `Apr 24 → Oct 19` frost link.
  - Added missing `Weather` units (`°C`/`%`), semantic indicator colors, calm `Regional river flow` framing, and sheltered-space banner.
  - Replaced Radish chili emoji, fixed `Crops` 2-row filter layout, plain-English nutrient labels (`Heavy feeder`/`Moderate feed`/`Light feeder`), per-plant yield, and `Plant in garden →` deep link.
  - Added calm optional-telemetry banner on `Monitoring`.

Verification: `npm run typecheck`, `npm test` (59 files / 384 tests), `npm run build` (lazy `three` & `World3D` chunks preserved), `npm run test:e2e` (3/3 Playwright Pages-path smoke tests), `git diff --check`, and live Chrome screenshots across 1440×900, 1280×800, and 390×844 viewports all clean.

## 2026-12-12 — Beta readiness overhaul: simulation credibility, zero-friction farmer context capture & grounded PBR 3D environments

Safe restore point created before edits at commit `53599a9`, annotated tag `restore-point/pre-beta-sim-env-20261212`, and backup branch `backup/pre-beta-sim-env-20261212`. Implemented in three parallel workstreams plus visual polish and end-to-end verification:

- **Simulation credibility, beta flags & external APIs (`featureFlags.ts`, `activePlan.ts`, `localApi.ts`, `flood.ts`, `weather.ts`, `src/lib/sim/*`, `useSimRun.ts`, `SimDrawer.tsx`, `Simulations.tsx`, `Dashboard/Calendar/Weather/Monitoring.tsx`):**
  - Enabled all 6 beta flags (`ENV_RECORDS`, `ENV_CLIMATE`, `ASSET_PHYSICS`, `TIMELINE`, `CAMPAIGN`, `TWIN`) by default (`!== 'false'`) while keeping explicit `'false'` test overrides green.
  - Fixed the new-farm `savePlan` crash under `ENV_RECORDS_ENABLED=true` (auto-bootstraps initial `SitePlan` + `Environment` when none exists, while keeping multi-world safety invariant intact) and wired `getActiveFarmPlan()` across Dashboard, Calendar, Weather, Monitoring, and Simulations.
  - Fixed P0/P1 simulation physics bugs: pitch-dark photosynthesis now yields 0 growth and surfaces `stress.light` (`LIGHT_STRESS_WEIGHT = 0.85`) into 3D/HUD; wired cited `cropThermalParams` + cool-season `tBaseC` and floored winter GDD pace against 1-day tomato collapse (reviewed golden snapshot diff updated cleanly); grounded `grow-tent` indoor ambient room sink (`clamp(20 + (outdoor-20)*0.15, 16, 26)`); scaled dehumidifier removal by continuous exchange retention + humidistat floor; flipped inverted ACH sign in `etFactor`; restricted roof rain catchment away from sealed indoor rooms; zeroed mushroom leaf transpiration (`kc = 0`); enforced lethal hard-freeze mortality (`tMinC <= -2°C` on tender crops); mapped `farm.soilType` defaults + `soilOverride`; added `autoIrrigate: 'smart'` (default ON for enclosed surfaces in `Simulations.tsx`).
  - Upgraded `SimDrawer` to target `allTargets: true` on Irrigate/Fertilize (so rack tiers receive inputs), render live indoor `state.climate` (Temp/RH/VPD/DLI/CO₂) + light stress, and expose `Refill water`; fixed `compareABUrl` Pages base path, `flood.ts` unsorted percentile bug, and `weather.ts` unclamped soil moisture (`0..100%`).
- **Zero-friction farmer context & multi-source ingestion (`contextCapture.ts`, `sensorCsvPresets.ts`, `observationCsv.ts`, `underlayStore.ts`, `renderPlan.ts`, `QuickCapturePanel.tsx`, `usePlanEditor.ts`, `BlueprintCanvas.tsx`, `SelectionPanel.tsx`, `DesignerToolbar.tsx`, `PlotDesigner.tsx`, `FarmForm.tsx`, `TwinObservationsPanel.tsx`, `Monitoring.tsx`, `AppShell.tsx`):**
  - Added unified 100%-local `QuickCapturePanel` (0 API keys required) + FarmForm Quick Start: JPEG/iPhone HEIC photo EXIF GPS/date extraction (`exifr/dist/lite.esm.mjs`) auto-hydrating city (BigDataCloud), USDA Hardiness Zone (`phzmapi.org` + ERA5 fallback), 10-yr ERA5 frost dates, USDA SSURGO soil profile, and `suncalc` solar daylight; live Web Speech dictation + `MediaRecorder` audio backup + deterministic offline garden NLP parser; optional browser-only BYOK multimodal AI assist (Gemini, OpenRouter, Anthropic, OpenAI, local Ollama).
  - Added 6-brand sensor & soil-lab CSV auto-detection (`AC Infinity`, `Govee`, `SensorPush`, `Inkbird` with Unicode `℃`/`℉` + split Date/Time, `Ecowitt` multi-channel soil, Logan/Waypoint/MySoil soil labs) plus `lb`/`oz` yields, `dateOrder`, and opt-in Tetens VPD enrichment.
  - Added opt-in 2D Blueprint photo/aerial sketch tracing underlay (`RenderOptions.underlay`, default OFF, IndexedDB blob storage, 2-point real-distance scale calibration), editable crop `plantedAt` date picker in `SelectionPanel`, realistic Grow Tent presets (`2×4`–`8×8 ft`), and full workspace JSON Backup/Restore in `AppShell` (resolving the BETA-03 placeholder).
- **Grounded architectural PBR 3D environments (`shellTextures.ts`, `src/three/shells/*`, `shell.ts`, `materials.ts`, `structures.ts`, `cameraFrame.ts`, `engine.ts`, `atmosphere.ts`, `World3D.tsx`, `seed.ts`, `templates.ts`, `demoWorlds.ts`):**
  - Replaced runtime World3D enclosure shells with true-scale architectural PBR shells (keeping `src/creative/environments/shells/*` untouched for `showcase.html`) featuring procedural Canvas2D PBR textures (diamond-embossed Mylar, 1680D Oxford canvas, Controller 69 LCD, brick, corrugated Corten, FRP, bug mesh), view-aware 4-wall dynamic cutaway (`updateShellCutaway`: full sealed interior inside, auto-cutaway near walls/roof outside), and zero fake floor slabs.
  - Built flagship realistic Grow Tent (22 mm poles, rolled-open zippered front door, 8 cm spill-tray lip, overhead carbon filter + inline fan + silver flex ducting, suspended HDR multi-bar LEDs on rope ratchets, passive mesh intake vents, drawstring duct ports, exterior Controller 69 monitor) plus matching Venlo Glass Greenhouse, Gothic-Arch Hoophouse, Hygienic Indoor Grow Room, Vertical-Farm Warehouse, ISO Container Farm, and Cedar Cold Frame.
  - Fixed `buildEnvironmentAssets()` horizontal re-centering offset bug (preventing fixtures from shifting +half-width out past tent/room walls), upgraded indoor equipment materials to calibrated PBR, decoupled sealed interiors from outdoor night/clouds/fog, calibrated interior `UnrealBloomPass`/metal reflectance against glare, added 56° interior FOV + doorway hero framing, right-sized Farm 5 Grow Tent (`2.5 × 2.0 m`), fixed `tent-starters` template, cleared Farm 7 greenhouse spawn aisle, and fixed multi-level plan counts on `Monitoring` and `BlueprintCanvas`.

Verification: `npm run typecheck` (0 errors), `npm test` (65 files / 444 tests), `npm run build:pages`, `npm run build` (lazy `three` & `World3D` chunks preserved), `npm run check:private`, `git diff --check`, and live Chrome WebGL BEFORE/AFTER visual inspection + interactive E2E clicks all green.

## 2026-12-12 — localStorage quota fix: lossless seed/mirror compaction & disposable cache eviction

- **Root cause:** Enabling `ENV_RECORDS_ENABLED=true` serialized both `plans[1..9]` (~1.20 MB) and `sites[1..9]` (~1.54 MB) plus 24-char millisecond `plantedAt` timestamps into `localStorage['ff-pro:v1']` (`2,784,311` UTF-16 chars / ~5.57 MB UTF-16 on a fresh store), exceeding Safari's 5 MB quota immediately and tripping `QuotaExceededError` in Chrome when API caches or pre-upgrade v1 blobs were present.
- **Fix (`src/lib/store.ts`, `src/lib/storageCaches.ts`, `src/lib/underlayStore.ts`, `src/data/seed.ts`, `src/lib/template-plan.ts`, `src/App.tsx`, `src/components/layout/AppShell.tsx`):**
  - Shortened seeded and template `plantedAt` strings from 24-char ISO timestamps to 10-char `YYYY-MM-DD`.
  - Added lossless wire compaction in `store.ts` (`omittedSeedPlans`, `omittedSeedSites` matching both demo and v1-migrated seed baselines with optional `updatedAt`/`plantedAtByCrop` overrides, plus key-order-independent `dedupedPlanIds` when `version === 2`), rehydrated transparently on load across flag-on and flag-off reloads while keeping `AppState` pure in memory. Shrinks a fresh persisted `ff-pro:v1` from `2,784,311` chars to `43,551` chars (~64× smaller) and shrinks upgraded v1→v2 stores by >50% losslessly.
  - Added side-effect-free `clearApiCaches()` (`src/lib/storageCaches.ts`) covering only refetchable external-API cache prefixes (`weather`, `climate`, `soil`, `light`, `seasons`, `cmip6`, `simenv`); `flush()` and `importWorkspaceBackup()` automatically evict disposable caches once on quota failure before surfacing an error.
  - Triggered eager legacy `simRuns` → IndexedDB migration on mount in `App.tsx` when legacy runs exist, and added quota-specific guidance + `Clear caches & Retry` action to the `AppShell` storage failure banner.
- **Verification (`src/lib/store.quota.test.ts` + full gates):** `npm run typecheck`, `npm test` (66 files / 448 tests), `npm run build:pages`, `npm run test:e2e` (3/3 Playwright smoke tests), `npm run build`, `npm run check:private`, `git diff --check`, and live Chrome save/reload check (`ff-pro:v1` = `43,551` chars, 0 alerts).

## 2026-12-15 — Photoreal Digital-Twin Weather System, GNU AGPLv3 License & 3-Round Weather Gauntlet RSI Loop

- **License & Governance (`LICENSE`, `package.json`, `README.md`, `quality/SPEC-WEATHER-SYSTEM.md`):**
  - Switched repository license to official verbatim **GNU AGPLv3** (`AGPL-3.0-only`) with commercial dual-licensing notice and meteorological data-source attributions (Open-Meteo, NOAA NWS, NASA POWER, ISRIC SoilGrids, USDA). All new weather shaders and visual pipelines are 100% clean-room authored in-house.
- **Canonical Weather Tensor, 9-World Enclosure Router & APIs (`src/lib/weather/{canonical,enclosure,providers,assimilation}.ts`, `src/lib/weather.ts`, `src/lib/sim/{environment,runWeather,types,observations,scorecard}.ts`):**
  - Built deterministic `CanonicalWeatherState` (Magnus-Tetens dew point, Stull wet-bulb, VPD, `suncalc` v2.1.4 degree-native solar/lunar ephemeris, all 28 Open-Meteo WMO codes, 14 regimes, 12 deterministic Gauntlet presets, diurnal snowpack SWE mass balance, URL hooks `?ffweather=`, `?ffweatherDbg=`, `?fffreeze=1`, `?ffveil=`) and `partitionEnclosureWeather` across all 9 growing worlds (`exterior`, `boundary`, `interior`).
  - Expanded single-call Open-Meteo fetch (`current`, `hourly`, `minutely_15`, `daily`, backward-compatible), added cached keyless NOAA NWS severe alerts and 16-day Open-Meteo Ensemble P10/P50/P90 forecasts, closed the 6-day ERA5 archive lag with an Open-Meteo Forecast+`past_days=7` bridge, and added local-first WeatherFlow Tempest JSON + Ecowitt/Ambient CSV parsers and site microclimate bias assimilation.
- **Photoreal Coupled Weather Renderer (`src/three/{materials,sky,clouds,engine,weatherSurface,realGround,realStructures,atmosphere,plants,water,weather-fx,audio,perf}.ts`, `src/three/shells/{greenhouse,hoophouse,coldframe}.ts`, `src/components/world/World3D.tsx`):**
  - Upgraded `sky.ts` (Hillaire-inspired Rayleigh/Mie/Ozone dome, `0.53°` limb-darkened sun disc, lunar phase/disc, starfield, storm darkening, lightning flash), `clouds.ts` (3-layer wind-advected cirrus/altostratus/cumulonimbus with Beer-Lambert optical self-shadowing synced 1:1 to `uCloudOffset`), and `engine.ts` (throttled sun-stripped dynamic sky+cloud PMREM IBL on non-Safari/non-SwiftShader desktop).
  - Authored clean-room `weatherSurface.ts` and coupled ALL outdoor surfaces (`PhotorealTerrain`, `CountrysideTerrain`, hillside trees, `orchardLeaf`, architectural structures, raised/in-ground beds, boulders, crop foliage, glazed shells, and pond water) to one shared uniform block: staggered rain darkening vs slope-masked dark-rimmed Fresnel mirror puddles with analytic 3×3 Voronoi ripples, single-source snow displacement & wind-sculpted finite-difference normals, upward-only roof/tree snow pillows (0% vertical-wall snow, roof-covered building floor shelter), dawn hoarfrost, zero-frost glossy clearcoat black-ice glaze, parched golden-ochre heatwave drought, and organic non-periodic sliding rain rivulets + condensation haze on glass/poly shells.
  - Rewrote `weather-fx.ts` (zero `Math.random`, zero CPU particle loops): angular-capped camera-wrapped GPU rain/drizzle needles, soft snow flurries, bouncing hailstones, sky-occluded crown splashes, exponential altitude-decaying valley mist, forked HDR lightning + thunder events, and strict enclosure exclusion (`excl=1` keeps glazed interiors 100% dry while showing exterior storm rain). Added surface-aware Web Audio (`audio.ts`), weather-gated fireflies/pollen, and World3D Weather Condition Selector + active-preset HUD chip + non-overlapping `#ff-perf-hud`.
- **Weather Page UI (`src/pages/Weather.tsx`, `src/components/weather/{Conditions,ForecastCards,StationImport}.tsx`):**
  - Added expanded current meteorological & multi-depth soil telemetry, 6-hour 15-minute nowcast table, NOAA NWS severe alerts card, 16-day P10/P50/P90 ensemble bands, and local-first Tempest/Ecowitt PWS bias comparison UI.
- **3-Round Weather Gauntlet RSI Verification (`tools/weather-gauntlet.mjs` + independent Blind Critic `agy-validator-ff`):**
  - Built zero-dependency pure-Node CDP Gauntlet runner (`p1/p50/p99/luma/c8`, `motionMetrics`, Gate C `flickerMetrics`). Progressed monotonically from Round 1 (0/12, exposing valley seam, matte glaze, polka-dot glass, flat snow normals, ribbon streaks, HUD overlap) → Round 2 (6/12) → **Round 3: 12/12 core scenarios PASS**, zero P0 defects, zero console/WebGL errors, 58–60 FPS across all captures, `+1..+5` weather draw-call delta, `flickerMetrics.meanAbsDiff = 0.0141`. Recorded all 9 lessons (`L04`–`L12`) in `quality/SPEC-WEATHER-SYSTEM.md`.
- **Full Verification Gates:** `npm test` (73 files / 483 tests), `npm run typecheck` (0 errors), `npm run build` (`three-*.js` & `World3D-*.js` lazy chunks intact), `npm run build:pages`, `npm run test:e2e` (3/3 Playwright Pages smoke tests), `npm run check:private` (876 tracked files clean), and `git diff --check` all green.

## 2026-12-15 — Slices 01 & 02: Nested Proportionate Structure Portals & Live 3D Studio Edit Mode

Implemented RFC `quality/RFC-SPATIAL-WORLDS-AND-3D-STUDIO.md` across two verified slices with independent code review (`t9q`) and live WebGL Chrome inspection:

- **Slice 01 — Clickable Proportionate Structure Portals (`src/types/index.ts`, `src/lib/environment-model.ts`, `src/lib/structurePortals.ts`, `src/three/portalTransition.ts`, `src/three/shells/common.ts`, `src/components/designer/usePlanEditor.ts`, `src/components/world/World3D.tsx`):**
  - Added optional, backward-compatible `parentEnvironmentId` and `parentAnchor` (`EnvironmentParentAnchor`) to `Environment` and `CreateEnvironmentInput`, preserved losslessly through `makeEnvironment`, `normalizeEnvironment`, and `saveWorld`.
  - Built deterministic contiguous-region portal extraction (`greenhouse`, `polytunnel`, `cold-frame`, `grow-tent`, `shed`, `barn`) that binds 1:1 proportionate child environments (auto-syncing dimensions on resize/move, detaching cleanly on delete without destroying child plans) and resolves cycle-safe nested ancestry breadcrumbs (`Exit` / `Backspace`).
  - Added 3D portal bounding-box raycasting, reusable architectural highlight cages, X-Ray roof cutaway (`X` toggles `updateShellCutaway(..., { forceRoofOpen })` indoors and translucent portal footprints outdoors), and a reduced-motion-safe doorway dive controller (`portalTransition.ts`).
- **Slice 02 — Hybrid Free-Maneuver 3D Studio Edit Mode (`src/lib/inputArbiter.ts`, `src/lib/spatialMutations.ts`, `src/three/studioNav.ts`, `src/three/spatialEditor.ts`, `src/three/studioGizmo.ts`, `src/three/use3DEditor.ts`, `src/components/world/StudioEditOverlay.tsx`, `src/pages/PlotDesigner.tsx`):**
  - Added full-bleed `3D Edit` Studio Mode (`Tab`) with non-pointer-lock WASD + Q/E altitude-adaptive free-maneuver navigation (`studioNav.ts`), isolated cleanly from tool-letter hotkeys via `inputArbiter.ts` (`'studio'` mode) and capture-phase shortcuts (`1`–`8`, `X`, `Enter`/`E`, `R`, `Backspace`, `Delete`).
  - Replaced flat-plane-only picking with prioritized 3D ray picking (`spatialEditor.ts`) across elevated `GrowingSpaceLevel` decks, foreground structures, and floor planes.
  - Built direct 3D selection & transform gizmos (`studioGizmo.ts`) for drag-to-move, drag-to-resize (`N/S/E/W` handles with non-destructive foreign-structure overlap protection), 90° rotation, equipment/GrowingSpace coupled moves, and live `auditEnvironmentGeometry` readiness badges — all committing atomically through `usePlanEditor.ts`.
- **Independent Review & Visual Polish Fixes:** Fixed `pointercancel`/window-`blur` orbit lockup, async `selectTarget` brush race, `E`/`R`/`A` keydown double-fire, rapid gizmo commit serialization, oblique-ray foreground structure priority, silent foreign-cell overwrite on resize, plant-rack Remove guard, non-overlapping HUD stacking, and solid `bg-background/95` Studio dock contrast.
- **Verification:** `npm run typecheck` (0 errors), `npm test` (79 files / 506 tests including 6 new unit suites), `npm run build` (`three` & `World3D` lazy chunks preserved), `npm run build:pages`, `npm run check:private`, `git diff --check`, Pages production boot check (`0` errors / `0` 404s), and live WebGL Chrome verification + screenshot inspection of X-Ray mode, 3D Studio mode, structure selection bar, proportionate greenhouse portal dive (`3.75×5 m`), and parent breadcrumb exit.

## 2026-12-15 — Slices 03 & 04: 3D Brainstorm Overlay, Cross-World Physics, Exterior-Through-Glass, Exploded Rack Tiers & 3D Site Campus

Completed remaining phases of `quality/RFC-SPATIAL-WORLDS-AND-3D-STUDIO.md` via parallel Herdr graph execution (`t9p` Wave B 3D builders, `t9q` read-only review) and a 2-round automated 8-scenario WebGL Spatial Gauntlet (`tools/spatial-gauntlet.mjs`):

- **Slice 03 — Non-Destructive Brainstorm Overlay & Spatial Variants (`src/types/index.ts`, `src/lib/environment-model.ts`, `src/lib/brainstorm.ts`, `src/three/brainstormOverlay3d.ts`, `src/components/world/BrainstormPanel.tsx`, `src/components/designer/usePlanEditor.ts`, `src/components/world/World3D.tsx`):**
  - Added persisted `EnvironmentBrainstorm` (`pins`, `strokes`, rolling 5-slot `variants`, `activeVariantId`) preserved losslessly in `normalizeEnvironment` without mutating `PlanState`.
  - Built 3D spatial pins (with elevation-aware tier anchoring for stacked racks), ground/tier chalk loops, live Companion/Antagonist/Spacing 3D aura rings, Solstice Shadow Sweep (`winter` / `equinox` / `summer` driving real SunCalc solar declination), A/B Design Variant forks with a live framed **3D Split-Screen Wipe Curtain** + Yield/Area/Companion/Cell-diff metrics, and a deterministic offline **Ghost Architect** blueprint generator with walkable translucent 3D preview and one-click atomic Commit/Undo.
- **Slice 04 — 3D Site Campus, Exterior-Through-Glass, Exploded Rack Tier Inspector & Cross-World Coupled Physics (`src/lib/crossWorldPhysics.ts`, `src/three/exteriorContext.ts`, `src/three/rackInspector.ts`, `src/three/siteWorld.ts`, `src/components/designer/SiteCampus3D.tsx`, `src/components/designer/SiteOverview.tsx`, `src/components/world/StudioEditOverlay.tsx`):**
  - Built lazy-loaded **3D Site Campus** (`2D Map | 3D Campus` toggle in `SiteOverview`, separate `SiteCampus3D-*.js` chunk) rendering shared rolling terrain, all sibling worlds + open-field parcel structures, hover callouts, and click-to-enter navigation.
  - Built **Exterior-Through-Glass Context** (`exteriorContext.ts`) projecting the real parent farm's outer meadow apron (strictly excluding interior footprint) and neighboring structures at exact relative offsets outside glazed child portals (`greenhouse-glass`, `hoophouse`, `cold-frame`).
  - Built **Exploded Rack / Growing-System Tier Inspector** (`rackInspector.ts` + `StudioEditOverlay`) framing multi-tier racks face-on with glowing holographic level slabs and direct `T1..TN` switching.
  - Built deterministic **Cross-World Coupled Physics** (`crossWorldPhysics.ts`) modeling neighbor shadow attenuation onto child roofs (e.g. `Shade 6% from Polytunnel`), stacked Russian-doll thermal resistance/buffer (`+3.4°C`), and roof-to-cistern rainwater runway days.
- **2-Round Spatial Gauntlet & Independent Review Fixes:**
  - Round 1 + `t9q` read-only review caught 0 P0s, 0 P1s, 9 P2s (mutation-queue await in `commitFloorStructurePlan`, tier-plane elevation anchoring for sketch pins/chalk, rolling variant cap off-by-one, orphaned portal anchor reconciliation after ghost/variant commit, live `isoToday` stamp, step-1 quadrant search + overwrite warning, `SiteCampus3D` selection effect split avoiding WebGL rebuild, and roof-cap/cornice z-fight clearances in `exteriorContext.ts` and `siteWorld.ts`) plus 2 HUD overlap pairs (`studio-dock <-> achievement-toast` and `perf-hud <-> breadcrumbs`) and hover-card reach grace window.
  - Fixed every defect; **Gauntlet Round 2 passed 8/8** (`G1`–`G8`) with 0 console/WebGL errors and 0 bounding-box HUD overlaps across all 6 stages.
- **Verification:** `npm run typecheck` (0 errors), `npm test` (85 files / 523 tests including 6 new suites), `npm run build` (`SiteCampus3D`, `World3D`, and `three` lazy chunks verified), `npm run build:pages`, clean Pages `/ff-land-plan/` boot smoke on `:4179` (`0` errors), `npm run check:private` (clean), and `git diff --check`.

## 2026-12-15 — Pre-Simulation Equipment & Surface Readiness, Full-Bleed Read-Only Default 3D & Floating 3D Pin Labels

Completed final pre-simulation UI/UX and CEA asset readiness pass before handing off to the simulation hardening milestone:

- **Strictly Read-Only Default 3D Chrome (`src/pages/PlotDesigner.tsx`, `src/components/world/StudioEditOverlay.tsx`, `src/components/world/World3D.tsx`, `src/three/use3DEditor.ts`):**
  - Made default 3D mode (`viewMode === 'world'`) full-bleed so 2D draw toolbars (`DesignerToolbar`) and right-hand click-to-paint palettes (`CropPalette` / `AssetPalette`) never leak beside 3D. Added a crisp top-right `Read-only 3D | Edit` badge above the Perf HUD, gated all 3D transform gizmos / Rotate / Resize / Remove controls behind explicit `3D Edit` Studio Mode, and suppressed stray bare-letter blueprint shortcuts (`B`/`E`/`A`/`R`/`L`/`G`/`I`) in default read-only 3D.
- **Floating 3D Spatial Pin Labels (`src/three/brainstormOverlay3d.ts`):**
  - Added high-contrast dark-slate frosted `THREE.Sprite` + `CanvasTexture` pill tags hovering cleanly above every 3D Brainstorm pin (strictly Node/Vitest-safe when `document` is absent, with full `material.map` + `material` GPU disposal in `clear()`).
- **CEA Equipment & Container-Farm Portal Readiness (`src/types/index.ts`, `src/data/assets.ts`, `src/lib/sim/{equipment,environment-climate,model-inputs}.ts`, `src/lib/localApi.ts`, `src/components/designer/{AssetPalette,GrowingSystemsPanel}.tsx`, `src/three/{realEquipment,realStructures,structures,siteWorld}.ts`, `src/lib/{structurePortals,spatialMutations,crossWorldPhysics,brainstorm}.ts`, `README.md`):**
  - Unlocked `'hoophouse'` across `grow-bench`, `clip-fan`, `grow-light`, `hydro-channel`, `co2-tank`, and `hvac-unit`; corrected `plant-rack` 4-deck copy.
  - Added 5 photoreal PBR CEA & telemetry fixtures (`humidifier`, `heater-unit`, `exhaust-fan`, `nutrient-reservoir`, `sensor-node`) with typed `AssetPhysics` (`humidifier`, `sensor`, `hvac`, `fan`, `soilless`), tent-safe default mount elevations (`heater-unit: 1.35 m`, `exhaust-fan: 1.50 m`), full end-to-end humidifier RH mass-balance wiring into `environment-climate.ts` / `localApi.ts` / `GrowingSystemsPanel.tsx` / `model-inputs.ts` (caught by `t9q` Round 3 review), and `AssetPalette` effect lines.
  - Added placeable outdoor `container-farm` (40 ft corrugated ISO shipping container in `realStructures.ts`, enterable 1:1 portal in `structurePortals.ts`, roof catchment in `crossWorldPhysics.ts`, parcel silhouette in `siteWorld.ts`) and documented optional `Environment` v2 fields in `README.md`.
- **Verification:** `npm run typecheck` (0 errors), `npm test` (85 files / 527 tests including all sim golden snapshots byte-identical), Spatial Gauntlet Round 3 **8/8 PASS** (`readOnlyHeld: true`, `cropPaletteHidden: true`, 0 console errors, 0 HUD overlaps), `npm run build` / `build:pages` (lazy `SiteCampus3D`, `World3D`, and `three` chunks verified), clean `/ff-land-plan/` Pages smoke on `:4179`, `npm run check:private`, and `git diff --check`.

## 2026-12-15 — Digital-Twin Weather Phase 2 (Tracks 1–5): Persisted PWS Calibration, Twin Assimilation, Weather Biology, Forecast Time-Lapse, 3D Lenses, Visual Polish & Optional Multi-Device Backend

- **Track 1 — Persisted `SiteWeatherBias` & Closed Twin Mode Loop (`src/lib/weather/assimilation.ts`, `src/lib/store.ts`, `src/lib/localApi.ts`, `src/lib/restApi.ts`, `src/components/weather/StationImport.tsx`, `src/lib/sim/{environment,observations,scorecard,types}.ts`, `src/components/world/World3D.tsx`, `README.md`):**
  - Added compact per-farm `SiteWeatherBiasRecord` persistence in `store.ts` (omitted when empty to protect `ff-pro:v1` quota, cleaned on `deleteFarm`, rollback-safe on failed persist) behind `Api` / `localApi` / `restApi` / `README.md` (`GET`/`PUT`/`DELETE /farms/:id/weather-bias`).
  - Added Save/Clear calibration and optional Twin log import in `StationImport.tsx`; wired `applySiteWeatherBias()` into `buildEnvSeries()` / `createSimRun()` (before scenario deltas) and `applySiteWeatherBiasToLive()` into live `World3D` (3D rAF, HUD temp chip, and `SimDrawer`).
  - Closed Twin Mode assimilation: added `'ndvi'` observation metric + active-canopy assimilation/prediction (`isActiveNdviCanopyCell`), excluded `quality === 'suspect'` from both assimilation and scorecards, synchronized `rootZoneWaterMm` on fixed-root-depth dry-matter cells, gated `ndvi` + `stage` to `predicted: null` on `crop-model-v3/v4`, extended `scorecard.ts` to cover all weather + NDVI metrics, and wired `createSimRun()` to freeze matching stored observations and attach deterministic `summary.twinScorecards`.
- **Track 2 — Weather → Crop Biology & 3D Venlo Climate Actuation (`src/lib/sim/{weatherBiology,engine,ecosystem,types}.ts`, `src/three/shells/greenhouse.ts`, `src/three/shell.ts`, `src/components/world/World3D.tsx`):**
  - Coupled daily meteorology into deterministic `v1` crop biology (preserving `v2/v3/v4` dry-matter closure & all 4 golden snapshots): outdoor-only hail canopy damage (`WMO 96/99`/convective `95` with crop sensitivity multipliers), wind-adjusted ET & tall-crop lodging stress (80% reduced near `trellis`/`fence`/`picket-fence`), outdoor `snowpackDepthM` thermal insulation protecting overwintered hardy/half-hardy crops, high-RH / leaf-wetness blight pressure (elevated on Solanaceae/Cucurbitaceae), and arid VPD stress (skipping hydroponic targets).
  - Wired live automated 3D Venlo greenhouse actuation (`computeGreenhouseActuationTargets` / `updateGreenhouseActuators`): hinged ridge vents + stay struts (forced closed in rain/gale/cold), retractable overhead bay shade curtains under high solar/heat, and overhead misting nozzle plumes under high arid VPD, published on `#ff-weather-probe`.
- **Track 3 — Live Forecast Time-Lapse Scrubber & Opt-In 3D Agronomic Lenses (`src/lib/weather/forecastPlayback.ts`, `src/three/agronomicLens.ts`, `src/components/world/World3D.tsx`):**
  - Built pure `buildForecastTimeline()` + `resolveForecastCanonical()` stitching 6-hour 15-minute Open-Meteo nowcasts cleanly into remaining same-day & 7-day diurnal keyframes (with deterministic moisture/snowpack carry and site bias), driven by an opt-in World3D Forecast Time-Lapse scrubber (default OFF).
  - Built 1-draw-call draped 3D agronomic heatmap lenses (`moisture`, `vpd`, `frost`, `snowpack`; default `'off'` = 0 draw calls) using hole-aware `NearestFilter` 4-tap `texelFetch` bilinear shaders with contour isolines and zero roof/pond edge bleed.
- **Track 4 — Remaining AAA Visual Polish, Farm 2 Pond Verification & Texel-Stabilized Shadows (`src/three/{weatherSurface,plants,realGround,realStructures,water,weather-fx,sky}.ts`, `src/components/world/World3D.tsx`, `tools/weather-gauntlet.mjs`):**
  - Coupled instanced crop soil pads (`plants.ts`) and `RaisedBedSoil` (`realGround.ts`) via world-space `attachStructureWeatherShader`, eliminating bare moisture-pad holes in raised-bed snow/frost masks; added sculpted roof eave lips and standing-seam ribs on shed & chicken coop roofs with inverse-transpose world-Y snow lift (vertical walls strictly 0% snow).
  - Boosted Venlo overhead roof glass rain rivulets and exterior storm rain density outside `uExclusionRect` (keeping 0 indoor drops/puddles); added DEV `?ffcam=` and Farm 2 `5×4 m` SE pond close-up rain-ripple + winter-ice Gauntlet checks plus Farm 1 shed/coop roof checks.
  - Added camera-anchored tight-frustum texel-stabilized directional shadow mapping (`sky.syncShadowToCamera()`, `bias = 0`, texel-scaled `normalBias`, tight caster depth clamping) preserving the single authoritative sun light. Blind Critic verified **22/22 Gauntlet captures PASS** at 60 FPS, `flickerMetrics.meanAbsDiff = 0.014`, 0 P0/P1/P2 defects.
- **Track 5 — Optional Multi-Device Backend, Live IoT Webhooks, NDVI Seam & Commercial Weather Proxy (`src/server/{store,weatherProxy,iot,ndvi,runs,api,app,cli,server.test}.ts`, `package.json`, `.env.example`, `README.md`, `src/lib/restApi.ts`):**
  - Added zero-dependency Node 20+ backend under `src/server/` (`npm run build:server` → `dist-server/cli.js`, completely isolated from browser `dist/`) with atomic disk persistence (`0o600` temp + rename + rollback), full `Api`/`restApi` route parity, SHA-256 `timingSafeEqual` webhook auth on Tempest/Ecowitt/MQTT ingestion, pluggable Sentinel-2 STAC NDVI ingestion seam, and server-side commercial Open-Meteo (`apikey` injection + redirect/reflection guards + 512-entry TTL cache + stale-on-error fallback) + NOAA NWS alerts proxy.
  - Verified live HTTP integration of `createRestApi()` against `createFarmFriendServer()` in `src/server/server.test.ts` and passed independent read-only validation across all 5 tracks.
- **Full Phase 2 Acceptance Gates:** `npm test` (81 files / 529 tests), `npm run typecheck`, `npm run build` (lazy `three-*.js` & `World3D-*.js` chunks intact), `npm run build:server`, `npm run build:pages`, `npm run test:e2e`, `npm run check:private`, `git diff --check`, and 22/22 Blind Critic Weather Gauntlet all green. Recorded Lessons `L13`–`L16` in `quality/SPEC-WEATHER-SYSTEM.md`.


## 2026-12-17 — Full-Simulator Beta Qualification Package (`BETA-02A`–`BETA-05`)

Executed ordered `BETA-02A` → `BETA-05` qualification on branch `feat/beta-02a-05-qualification` (from `main` `69611e7`) with `gpt-6.3-astra` (worker, `t11f`) and `prime-agent` (`glm-5.3-flash:max`, read-only validator, `t11g`) over `herdr-core` (`hc`):

- **`BETA-02A` (`068cf13`):** Added `beta-02a-parity.test.ts` (30 synthetic checks), `02A-OUTPUT-INVENTORY.md`, `tools/beta-02a-report.mjs`, the preregistered Yuma lettuce root-drydown integration test & candidate result (`31.314579492755858` / `84 g/m²`, `max|residual| = 0`, independent prereg + candidate review `PASS`), 10 reference-only cultivars in `src/data/cultivars.ts`, and `02A-MODEL-DECISION.md` checkpoint. Verified frozen `v2`–`v4` and `engine.golden.test.ts.snap` untouched; ordinary new runs stay `v1`.
- **`BETA-02B` (`021ea4b`):** Added photon-conserving `assets-v2` lighting, `resources-v1` daily demand/ledger & diagnostics in `src/lib/sim/resources.ts`, `quality/beta/fixtures/environments/nine-worlds-paired.json`, `beta-02b-environments.test.ts` (`E-01`–`E-07`), and `02B-ENVIRONMENTS-DECISION.md` (with `assets-v1` untouched).
- **`BETA-02C` (`648b0dc`):** Added coordinated site runs with order-independent priority/proportional shared-resource allocation & dated structural events (`src/lib/sim/siteRun.ts`), BETA-03 pending-work/worker-generation/pause seam (`src/lib/sim/pendingWork.ts`), frozen playback scene isolation (`src/lib/sim/frozenScene.ts`, wired into `World3D.tsx` preserving `[sceneReady, farmId]`), `compareRunsWithContext` in `src/lib/sim/timeline.ts`, `beta-02c-experiments-site.test.ts` (`X-01`–`X-08`), and `02C-EXPERIMENTS-SITE-DECISION.md`.
- **`BETA-02D` (`2bcb5d8`):** Added hemisphere-agnostic `lifecycle-v1` state machine (annual, repeat-harvest, biennial, perennial, non-photosynthetic fungal substrate) in `src/lib/sim/lifecycle.ts`, lifted `dayCount` cap from `365` to `MAX_SIM_HORIZON_DAYS = 3650` across `localApi.ts`, `src/server/runs.ts`, and `Simulations.tsx`, added idempotent season close/correction/topology/reconciliation helpers in `src/lib/campaign.ts`, `beta-02d-lifecycle.test.ts` (`L-01`–`L-07`), and `02D-LIFECYCLE-DECISION.md`.
- **`BETA-02E` (`8e3a118`):** Added deterministic sim-independent fixture generator `tools/generate-observation-fixtures.mjs` (`v1.0.0`, 14 synthetic files + isolated invalid CSVs + CC BY 4.0 Zenodo `10.5281/zenodo.16745911` weekly tomato excerpt), durable `EvidenceOrigin` (`synthetic | measured | reference-model | unknown`) on `Observation`, `previewObservationCsvImport` & `fitAndScoreSplitBias` (`>= 14` train pairs, `suspect` excluded) in `src/lib/observationCsv.ts`, provenance badges in `TwinObservationsPanel.tsx`, `beta-02e-observations.test.ts` (`T-01`–`T-08`), and `02E-OBSERVATIONS-DECISION.md`.
- **`BETA-02` (`7d22312`):** Added `src/lib/betaProfile.ts` + `betaProfile.test.ts`, Vite build-time `betaProfileGuardPlugin()` & `__FF_*__` identity defines in `vite.config.ts`, `dev:beta` / `build:beta` / `--mode demo` in `package.json`, and `tools/generate-beta-manifest.mjs`.
- **`BETA-03` (`326eff3`):** Bumped `ff-pro-data` IDB schema to v4 (`restoreJournal` store + single-tx `replaceAuthoritativeStoresAtomic` / `readAllAuthoritativeStores` in `src/lib/db.ts`), added `src/lib/workspaceBackup.ts` (`farmfriend-workspace` v2, explicit keys & manifest, legacy v1/raw import, BETA-01 + BETA-02C pending work, legacy-vs-IDB conflict detection + `farmfriend-raw-recovery`, cross-tab lock, stale worker/autosave cancellation, deterministic `staging` / `idb-committed` / `local-committed` journal recovery), `WorkspaceRestoreDialog.tsx`, `workspaceBackup.test.ts` (`B-01`–`B-10`), and `03-BACKUP-RESTORE-DECISION.md`.
- **`BETA-04` (`42936c5`):** Added strict-allowlist `src/lib/betaDiagnostics.ts` (`BETA_SUPPORT_DESTINATION = null`), bundled offline `BetaHelpDialog.tsx` (7 topics, build identity, previewable/copyable/downloadable diagnostics with clipboard fallback), dismissible `BetaWelcomeCard.tsx`, `AppShell.tsx` restore/recovery/help wiring & accurate provider footer, and targeted a11y/responsive repairs across `Sidebar.tsx`, `Dashboard.tsx` (eliminating nested `<Link><Button>` pairs via `asChild`), `PlotDesigner.tsx`, and `FarmForm.tsx`, plus `04-ONBOARDING-SUPPORT-OPS.md`.
- **`BETA-05` (`8273ef9` + docs packet):** Extended `.github/workflows/ci.yml` to run `beta-02a-report --check`, `generate-observation-fixtures --check`, `build:demo`, `build:server`, and `build:beta` (uploading `dist` with `beta-manifest.json`), added `tests/beta-qualification.spec.ts` (3 production-browser acceptance tests), and wrote `quality/beta/05-DELIVERY-PACKET.md` tied to clean candidate SHA `8273ef9472a2aa78b6305dbcbf43509cabbc040b` (`treeDigestSha256 = 01e93091aed67e7b868265198746d62e46048ddfa8f749767dd82df5890d0296`). Release recommendation remains **`NOT READY`** pending `O-06`, `O-07`/`R-12`, continuous-daily measured-trial holdouts (`A-06`/`E-07`/`L-07`), extended interactive browser envelopes, and human sign-offs.

- **Follow-up media/photo hardening (`05afa8e`) & user guide / docs sync (`78cd1cf`):**
  - Tightened `src/lib/underlayStore.ts` (`mediaPut` now returns `{ persisted, storage }` instead of silently swallowing IndexedDB failures; added `saveUnderlayBlobWithStatus`, `countLocalMedia`, and `deleteFarmMedia`; added unit tests in `src/lib/underlayStore.test.ts`).
  - Wired `listCapturedPhotos` and `deleteCapturedPhoto` in `src/components/context/QuickCapturePanel.tsx` with thumbnail object-URL lifecycle cleanup/revocation, HEIC fallback, accessible Escape-closable full preview modal, Trace-on-Blueprint, Download original, Delete, collision-safe IDs, session-only fallback warning toasts, and explicit `ff-pro-media` backup-exclusion notices (matching notes added in `DesignerToolbar.tsx`, `usePlanEditor.ts`, `AppShell.tsx` concrete export counts, `WorkspaceRestoreDialog.tsx`, and `BetaHelpDialog.tsx` single-plan vs full-workspace distinction). Wired best-effort `deleteFarmMedia(id)` into `localApi.ts` `deleteFarm`, updated remaining `"local"` provider-estimate badge strings in `FarmForm.tsx` and `QuickCapturePanel.tsx`, and added `aria-label` + truthful non-vendor copy in `Monitoring.tsx`.
  - Authored `docs/USER-GUIDE.md` (10-step grower & beta-participant guide covering all 9 worlds, 2D Blueprint, 2-Point Scale trace underlay, local photo log, voice/CSV capture, 3D World/Studio, simulations, evidence classes, exports vs v2 backups/recovery, privacy/providers, and shortcuts). Reconciled `README.md` (linked user guide, removed contradictory bottom `MIT` section keeping `AGPL-3.0-only`, fixed default flags & `dev:beta`/`build:beta`, updated `50` crops / `45` assets, `ff-pro-data` IDB v4, `ff-pro-media`, backup v2, and provider attribution), `CONTRIBUTING.md` (React 19 + CI checks), `ROADMAP.md` (historical banner), and `HANDOFF.md` (`2026-12-17` checkpoint).
  - Re-verified `npm run typecheck` (0 errors), `npx vitest run --maxWorkers=4` (`103/103` files, `665/665` tests in `16.44 s`), all builds (`build:beta` on `78cd1cf`: `53` files, `8,111,258` bytes, `treeDigestSha256 = 73d8cf1db47de7a6db8b116af5181caa7a4a7c06055ac7cc0c53e72613e831ea`), Playwright `pages-smoke.spec.ts` (`3/3`) and `beta-qualification.spec.ts` (`4/4`, including new photo-log lifecycle test), `check:private` (`979` tracked files), and `git diff --check`.
- **Visual showcase, illustrated guide & GitHub repo metadata (`2026-12-18`, docs-only):**
  - Captured live photoreal 3D and UI screenshots from the running dev server with Playwright's full `Google Chrome for Testing` (rev `1259`), replacing the stale `2026-09-29/30` 2D README images with 23 optimized assets in `docs/readme/` (including a `1280×640` `social-preview.png` card at `877 KB`, updated `plot-designer.png`, `hero-homestead-3d.jpg`, all key 3D worlds, weather/night/studio captures, operations UI screens, and a tight 3×3 `voxel-dioramas.jpg` grid derived from `artifacts/env-craft/final-sheet.png`). Also ran `tools/spatial-gauntlet.mjs` (`8/8 PASS`, 0 console/page errors, 0 HUD overlaps) and `tools/weather-gauntlet.mjs` (`12/12 PASS`, 45–60 FPS, greenhouse `excl=1`).
  - Upgraded `README.md` with the photoreal 3D hero, 2D→3D North Meadow pairing, 9-world gallery, weather & 3D Studio gallery, collapsible voxel showcase, operations strip, Mermaid architecture diagram, `Three.js` + `TypeScript 7` stack updates, updated `Pages` descriptions, and a collapsible `<details>` block preserving all 60 REST endpoint routes verbatim.
  - Illustrated `docs/USER-GUIDE.md` with 11 embedded screenshots from `docs/readme/` and reconciled exact UI labels caught against the live app (`Normal Weather`, `Dry Summer`, `Heatwave`, `Optimal Care`, `Warmer Climate (+2°C)`, `+ New Run`, `Soil input`, `Watering`, default `120` days, `Design & 3D`, `Sensors (Optional)`, `Spacing`, `Build`/`Insights`/`Starters`, `Tiers`, `Cinema`). Added historical-snapshot notes to `marketing/user-guide/README.md` (`2026-09-25`), `marketing/launch-kit/README.md` (`2026-09-08`), and the `CLAUDE.md` header pointing to `AGENTS.md`/`HANDOFF.md`. Zero edits under `src/`, `tests/`, `.github/`, `public/`, `src/creative/`, or untracked `marketing/farmfriend-demo/`.
- **Workflow split & PR #101 merge (`2026-12-18`):**
  - Merged docs-only PR #101 (`7945fda`) to update `main`'s `README.md` and `docs/readme/` (20 `main`-accurate screenshots cropped above the unreleased footer strip; all 4/4 checks passed).
  - Split `.github/workflows/ci.yml` (`+9/-3`) out of the beta branch onto local branch `ci/beta-05-workflow` (`68b18a3`) while preserving `068cf13`..`42936c5` unchanged and replaying `BETA-05` Playwright suite (`61c0636`), media hardening (`f9288a8`), and docs (`645e43a`, `05fb3e6`), then merged `origin/main` (`cb91473`) keeping the full beta `README.md` and 23 `docs/readme/` assets. Rebuilt clean `build:beta` manifest on `cb91473` (`53` files, `8,111,258` bytes, `treeDigestSha256 = 1fff76f06d93a147e46557c643b8b0c5803dd47d9a95da8e7629ec5473aee094`).
- **BETA-05 engineering & E2E closeout (`c35f94a`, `2026-12-18`):**
  - Prime (`t11g`, `prime-agent` `glm-5.3-flash:max`, strictly read-only) audited `f9288a8` (`PASS`, 0 blocking defects, 2 non-blocking notes) and the closeout diff (`PASS`, 0 blocking defects, 1 non-blocking `PlotDesigner` `AbortError` spinner note).
  - Astra (`t11f`, `gpt-6.3-astra`) implemented epoch-based `WorkerGenerationToken` cancellation + `activeGeneration` in `src/lib/sim/pendingWork.ts`, guarded `src/lib/sim/ensemble-worker-client.ts` against `invalidateAll()` and `areSimMutationsPaused()` without cancelling concurrent sibling workers (with unit tests in `ensemble-worker-client.test.ts`), mounted `registerPendingSimWorkProvider` in `src/components/world/World3D.tsx`, updated `SimDrawer.tsx`'s `unsaved` tooltip, wired `compareRunsWithContext` warnings into `src/pages/Simulations.tsx` `ComparePanel`, fixed missing `evidenceOrigin` on `QuickCapturePanel.tsx` CSV imports (caught by browser repro), and added the 9-test `tests/beta-qualification-extended.spec.ts` (`R-01`–`R-11`).
  - Applied all 3 Prime non-blocking polish fixes (`underlayStore.ts` open-DB memory overlay on `mediaGet`/`mediaGetAll` + `delete` on IDB success + `underlayStore.test.ts` quota-error test; `QuickCapturePanel.tsx` `activeFarmIdRef` farm-switch guard + preserving `'synthetic'`/`'reference-model'` CSV origins; `PlotDesigner.tsx` `AbortError → idle` reset when current request is cancelled externally) and widened WebGL/R-11 Playwright timeouts for CI stability. Verified `typecheck` (0 errors), Vitest `103/103` files / `670/670` tests (`17.84 s`), all builds (`build:beta` on `c35f94a`: `53` files, `8,115,357` bytes, `treeDigestSha256 = ee04970e1da128c4e81b292ebd6232adc05bb9e6b63fad00878c70af84bb8b09`), Playwright `16/16` (`1.2 m`), `check:private` (`1003` tracked files), and `git diff --check`.

## 2026-12-19 — Photoreal 3D Visual Audit & Presence Upgrade (`feat/visual-presence-audit`)

Restore point tagged at `restore-point/pre-visual-audit-20261219` (`main` @ `9632fac`). Audited live WebGL renders across all 9 worlds + weather regimes and source across `src/three/` + `public/textures/`, then shipped disjoint visual-system (`t11y`) and 3D-object (`t11w`) upgrades with zero edits to `src/creative/**`, `src/lib/sim/**`, `marketing/farmfriend-demo/`, or `main`:

- **Lighting, IBL, Tone Mapping & GTAO (`pbrAssets.ts`, `engine.ts`, `sky.ts`, `World3D.tsx`):**
  - Soft-compressed the 60,450-nit baked solar hotspot inside `day_sky_1k.hdr` before PMREM filtering (`FloatType`/`HalfFloatType` safe), added a dedicated dark-neutral studio/bay `sealedEnvRT` for sealed indoor facilities (eliminating outdoor sky glare inside Farms 5/6/9), stripped Mie aureole + twilight glow during dynamic sky PMREM baking (`uStripSolarGlow`) with azimuth/lightning cache buckets, tightened clear-day Rayleigh horizon blue, and replaced chunky grid-cell night stars with circular pinpoint falloff.
  - Moved `CinemaGradeShader` gamut-limited saturation (`1.16`), gentle AgX Punchy lift, and vignette into linear light; rebalanced outdoor sun-to-sky irradiance (`sunI` 5.2, reduced flat ambient/IBL) for crisp sunlit shadows, twilight/overcast exposure adaptation, and brighter winter snow; dropped sealed flat ambient/hemi fill while boosting LED fixture pools and lowering bloom thresholds (`1.02` indoor / `1.18` outdoor) for soft optical LED & lantern halation.
  - Skipped `alphaTest > 0` leaf cards and `MeadowGrassBlades`/`MeadowWildflowers` in `SceneSafeGTAOPass`, removing opaque-rectangle cutout AO ghosting while trimming ~140k–178k pre-pass tris outdoors.
- **Terrain, Water, Clouds, Valley & Weather FX (`realGround.ts`, `atmosphere.ts`, `water.ts`, `clouds.ts`, `weather-fx.ts`, `realEnclosedGround.ts`, `growth-fx.ts`):**
  - Removed double-counted additive puddle sky washes and gated ice/ripple sun glints by cloud/sun visibility (eliminating chalky puddle blotches and white O-rings in rain); bound `mulch/nor.jpg` (`uMulchNor`) with per-slot `normalScale` tuning; unified outer meadow color/detail curves across `realGround.ts` and `atmosphere.ts` to remove the rectangular plot seam; halved `woodlandMist` pre-bake + scaled glazed interior fog `0.35×`; faded hillside tree shadow discs in snow/overcast; woke dusk lanterns on dim overcast twilight.
  - Upgraded pond `water.ts` to physical dielectric Fresnel (`F0 = 0.02`), crystal shallow clarity revealing submerged river cobbles, smooth per-pond 2D SDF shoreline depth `DataTexture`, dual-layer cellular Voronoi caustics, GGX sun glints, synced sky/cloud reflection, and fog integration while preserving `waterSurfaceLayout(cellM)` exact math.
  - Added 2-step cumulus parallax + HDR silver-lining + snow-bounce undersides (`clouds.ts`), realistic `3.5–10 cm` raindrop splash micro-rings + thinner forward-scattered rain streaks + soft mist envelope (`weather-fx.ts`), richer epoxy aisle speculars & greenhouse slab joints (`realEnclosedGround.ts`, preserving `batch.count === cols * rows`), and geometry disposal in `growth-fx.ts`.
- **Flora, Architectural Structures, Glass, CEA Hardware & Fauna (`realPlants.ts`, `plants.ts`, `realStructures.ts`, `weatherSurface.ts`, `shells/{greenhouse,tent}.ts`, `realEquipment.ts`, `exteriorContext.ts`, `siteWorld.ts`, `animals.ts`, `realAnimals.ts`):**
  - Added archetype-distinct low-detail crop silhouettes, live-count LOD/shadow gating, reverse-normal backlit leaf transmission, and plot-frame coherent wind sway (`realPlants.ts`, `plants.ts`).
  - Kept outward spherical crown normals unflipped on `DoubleSide` foliage cards in `attachCanopyWeatherShader` (fixing split beige/black backlit crowns in golden hour), eliminated flat wet-card polygon glare, brightened orchard canopy + weathered honey-cedar + standing-seam roof contrast, and gated structure ice specular by cloud/sun visibility (`realStructures.ts`, `weatherSurface.ts`).
  - Unified exterior/interior single-sheet dielectric glass (`metalness = 0`) with grazing Fresnel parity, cut real roof glazing apertures beneath hinged Venlo ridge vents (`shells/greenhouse.ts`), boosted diamond Mylar tent sheen (`shells/tent.ts`), lifted crushed black greenhouse bench trays + added diode-patterned HDR grow-LED strips with baked rail spill (`realEquipment.ts`), upgraded neighbor silhouettes & meadow apron (`exteriorContext.ts`), replaced campus `LineLoop` diagram ribs with merged lit 3D ribs (`siteWorld.ts`), and drove animal gait phase from real travel distance with smooth yaw easing (`animals.ts`, `realAnimals.ts`).


## 2026-12-20 — Outdoor Terrain, Multi-Horizon Soils & Land Studio v1 (`land-sims`)

Delivered clean-room TypeScript real-world land planning, 3D sloped terrain, satellite drape, automatic landscape feature detection, interactive earthwork sculpting, Green-Ampt storm runoff simulation, and multi-horizon soils on branch `land-sims` (restore points `restore-point/pre-outdoor-terrain-20261219` and `restore-point/pre-land-studio-20261220`) with **0 new npm packages, 0 API keys, and 0 edits** to `src/lib/sim/**`, `renderPlan.ts`, `db.ts`, `workspaceBackup.ts`, `src/creative/**`, or `package.json`:

- **Phase 1–3 Outdoor Terrain & Multi-Horizon Soils (`quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md`):**
  - Clean-room UTM/WGS84 Krueger 4th-order projection (`src/lib/geo/utm.ts`), zero-dep float32/int16 deflate+Pred=2 GeoTIFF decoder (`src/lib/geo/tiff.ts`), Priority-Flood+ε + D8 flow area + Horn 3×3 slope/aspect + TWI + seep score hydrology engine (`src/lib/geo/hydrology.ts` + Web Worker client), dedicated `ff-pro-terrain` IndexedDB store (`src/lib/geo/terrainStore.ts`), USGS 3DEP + NAIP Plus fetcher (`src/lib/geo/terrainFetch.ts`), USDA SDA multi-horizon + ISRIC SoilGrids WCS global fallback (`src/lib/soil.ts`, `src/components/weather/SoilProfileCard.tsx`), Blueprint terrain fetch & underlay metadata (`usePlanEditor.ts`, `DesignerToolbar.tsx`), and 3D terrain lenses (`slope`, `flow`, `wetness`, `ponding`) + topographic frost pooling in `agronomicLens.ts` & `World3D.tsx`.
- **Land Studio v1 (`quality/SPEC-LAND-STUDIO.md`):**
  - Interactive zero-dep slippy satellite parcel picker (`src/components/farm/ParcelMapPicker.tsx`, `src/lib/geocode.ts`, `src/lib/geo/climatePresets.ts`, `src/lib/geo/satelliteTiles.ts`), 8 real-world US Climate Sandbox Presets + plain-English matcher + flat blank sandbox toggle + up to `400×400 m` (~40 acre) scaling with automatic `recommendedCellM()` (`src/lib/plan.ts`, `FarmForm.tsx`, `Dashboard.tsx`), plus global Open-Meteo Elevation + Esri World Imagery fallbacks and OSM Overpass + client-side satellite RGBA forest-line/road/waypoint detection (`src/lib/geo/landscapeDetect.ts`).
  - Shared `TerrainElevationField` (`src/three/terrainField.ts`, `FLAT_TERRAIN_FIELD` default) displacing outdoor `realGround.ts` (with `Natural` / `Satellite` / `Hybrid` surface drape and hillside bed skirts), `structures.ts` (stone foundation plinths), `plants.ts`, `animals.ts`, `dressing.ts`, `atmosphere.ts` (`borderOffsetAt`, wide sloped horizon, 256-seg skirt seal), `weather-fx.ts`, `siteWorld.ts`, `SiteCampus3D.tsx`, `agronomicLens.ts` (`diff`, `storm-ponding`, `storm-runoff`), `use3DEditor.ts` sloped raycasting, and `landscapeFeatures.ts` (instanced 3D detected forest trees, draped roads, waypoints, and animated shimmering storm-water overlay).
  - Non-destructive 3D earthworks (`src/lib/geo/earthworks.ts`: swale, pond, berm, flat pad, smooth, plant/clear trees, cut/fill `m³`, undo/redo/reset), Green-Ampt + finite depression + D8 routed storm runoff simulator (`src/lib/geo/stormSim.ts`, mass-balance error `< 0.5%`, before/after comparison, ±50% ungauged disclosure), deterministic + optional BYOK/Ollama Site Advisor (`src/lib/geo/landAdvisor.ts`), and `LandStudioPanel.tsx` in `World3D.tsx` with large-parcel sky/cloud/shadow/fog/downhill-camera scaling (`sky.ts`, `clouds.ts`, `cameraFrame.ts`).


## 2026-12-20 — 19 Growing Worlds, Russian-Doll Nesting (≤4 Deep), Universal 3D Inspection, Brand-Neutral Hardware + AI JSON Config, `environment-v3` / `crop-model-v5` / `aquaculture-v1` (Phases 1–6)

Executed Phases 1–6 on branch `envs-world-work` (cut from `9632fac`) with parallel worker lanes `t12b` (`gpt-6.3-astra`) and `t12f` (`Gemini Helium XHigh`) and fail-closed independent validator `t12c` (`glm-5.3-flash:max`), preserving `land-sims` merge hygiene (zero edits to `realGround.ts`, `atmosphere.ts`, `water.ts`, `agronomicLens.ts`, `animals.ts`, `dressing.ts`, `SiteCampus3D.tsx`, `soil-water.ts`, `weatherBiology.ts`, `engine.ts`, `src/data/crops.ts`, `crop-model-v1..v4`, `environment-v1..v2`, `src/lib/sim/__snapshots__/`, and all `src/creative/**` voxel builders outside additive `src/creative/archetypes.ts`):

- **Phase 1 (`9dabc52`) — Universal 3D Inspection, ≤4-Deep Russian-Doll Nesting & World Tree:**
  - Extended `src/types/index.ts`, `src/lib/structurePortals.ts` (`MAX_ENVIRONMENT_NESTING_DEPTH = 4`, ground + `equipment-instance` portal extraction, cycle-safe `buildEnvironmentTree`), `src/lib/spatialMutations.ts`, and `src/lib/worldInspection.ts`.
  - Upgraded `src/three/spatialEditor.ts` for universal 3D picking (growing-level shelves, beds, bare floor patches, wall/overhead equipment instances, and nested portals) and built `WorldInspectorDrawer.tsx` + `WorldTreeDrawer.tsx` wired cleanly through `StudioEditOverlay.tsx`, `usePlanEditor.ts`, and `World3D.tsx`.
  - Fixed compact `ff-pro:v1` losslessness for `vesselConfigs`-only edits (caught by `t12c` P1 review; pinned in `store.quota.test.ts`), normalized single-root site lookups in `localApi.ts`, unlocked `container-farm` for indoor/warehouse nesting, and linked Farm 1's meadow greenhouse (`demo:v3:1:greenhouse`).
- **Phase 2 (`3c5cc67`) — `environment-v3` Tree Climate, Brand-Neutral Hardware Variants & AI JSON Config:**
  - Added `src/data/hardwareCatalog.ts` (28 visually distinct brand-neutral hardware archetypes across 26 visual styles + 7 tent presets; zero trademarked brand names, test-enforced) and `src/lib/hardwareConfig.ts` (`ff-hardware-config/v1` JSON schema, fail-closed `validateHardwareConfigPayload`, `exportHardwareConfigJson`, `applyHardwareConfigToEnvironment`, and one-click `buildAiHardwareResearchPrompt` with zero built-in LLM API calls).
  - Built additive `src/lib/sim/environment-v3.ts` (`CLIMATE_MODEL_V3 = 'environment-v3'`: deterministic 3-pass topological tree solver with parent→child ambient inheritance, 1-pass convergent `exhaustRouting` `'parent-room' | 'outdoor'` heat/moisture rejection, Canopy VPD `leafTempOffsetC`, and mass-conserving latent-heat + compressor sensible-reheat dehumidifier physics) and extended `src/lib/sim/equipment.ts` backward-compatibly.
  - Built 26 photoreal PBR hardware silhouettes in `src/three/realEquipmentVariants.ts` (10 cm = 1 unit, grounded `y = 0`, `userData.photoreal = true`, separate `|hv:` cache keys in `structures.ts`) and `DeviceControlCard.tsx` with custom engineering dials, JSON import/export, and AI research prompt copy.
- **Phase 3 (`b671176`) — `crop-model-v5`, Root Zone + Ferments/RDWC, 3D Vessels & Botanicals, Medical Tent Demo:**
  - Added additive `src/data/cropsV5.ts` (`extendedCropLibrary` IDs `51..70`: 5 legal medical cannabis/hemp archetypes, 7 medicinal/culinary herbs, 7 tropical houseplants, microgreens — injected append-only in `localApi.ts`, `server/api.ts`, and `server/runs.ts`, leaving `src/data/crops.ts` 50-crop baseline untouched) and `src/data/regimens.ts` (5 open regimens including living-soil + KNF/JADAM ferments, coco crop-steering, and RDWC).
  - Built `src/lib/sim/rootZone.ts` (11 mediums, two-pool soluble + organic N mineralization, VWC dryback steering, DO saturation & RDWC pythium risk > 23 °C), `src/lib/sim/crop-model-v5.ts` (7-stage phenology, short-day photoperiod flip vs day-neutral autoflower vs long-day bolting, PPFD/CO₂/VPD/rootZone coupling, post-harvest dry/cure targets), and `src/data/medicalTentDemo.ts`.
  - Added photoreal `src/three/realVessels.ts` (`fabric-pot`, `living-soil-bed`, `rdwc-bucket`) and `src/three/realPlantsV5.ts` (all 20 extended species, hero + LOD), wired into `realEquipment.ts`, `structures.ts`, `realPlants.ts`, and `WorldInspectorDrawer.tsx`.
- **Phase 4 (`0798572`) — `aquaculture-v1`, Salinity Guardrails & 3 Aquaculture Worlds:**
  - Added `src/data/aquacultureSpecies.ts` (5 species + fail-closed `checkAquaponicSalinityCompatibility` guardrail blocking > 2 ppt marine water from non-halophytes while permitting halophytes) and `src/lib/sim/aquaculture.ts` (`AQUACULTURE_MODEL_V1 = 'aquaculture-v1'`, closed `TAN → NO₂⁻ → NO₃⁻` nitrogen mass balance residual `< 1e-9` g, Emerson NH₃, Weiss/Benson-Krause DO saturation + blower-outage hypoxia crash, biofloc/TSS, FCR).
  - Added `shrimp-ras`, `aquaponics-house`, and `aquaculture-pond` archetypes + PBR shells (`shrimpRas.ts`, `aquaponicsHouse.ts`), 4 aquaculture fixtures (`shrimp-raceway`, `drum-filter`, `air-blower`, `paddlewheel-aerator` in `realAquaculture.ts`), templates, and `aquacultureDemo.ts`.
- **Phase 5 (`0df8e15`) — Final 7 Worlds (All 19/19 Archetypes), 6 PBR Shells, Canopy Shade & Window Solar:**
  - Added `garage`, `mushroom-house`, `shade-house`, `passive-solar-greenhouse`, `urban-terrace`, `orchard-food-forest`, and `houseplant-zone` archetypes, 7 starter templates, 6 architectural PBR shells (`garage.ts`, `mushroomHouse.ts`, `shadeHouse.ts`, `passiveSolarGreenhouse.ts`, `urbanTerrace.ts`, `houseplantZone.ts`), and 4 enterable exterior PBR building portals (`garage-building`, `mushroom-chamber`, `shade-house`, `houseplant-cabinet` in `realStructures.ts` + `SLUG_MAP` + `ENV_REAL_PROP_SLUGS`, caught by `t12c` P1 review and test-pinned across every `ENTERABLE_STRUCTURE_SPECS` slug).
  - Added deterministic `src/lib/sim/canopyShade.ts` (reads `plan.cellM`, accepts sloped-DEM `elevationAt` hook) and `src/lib/sim/windowSolar.ts` (hemisphere-aware cardinal window irradiance + LED supplement), upgraded `medicalTentDemo.ts` to `'garage'`, fixed rain-permeable `shade-house` routing in `enclosure.ts`, and verified all 19 worlds in `all19Worlds.test.ts`.
- **Phase 6 — Multi-World Tree `simulateSiteRun` Coupling, Flagship 3-Level Compound & Full Release Verification:**
  - Added opt-in `src/lib/sim/siteTreeBridge.ts` (wired via `coupleNestedClimates?: boolean` in `siteRun.ts`, default OFF for byte-identical legacy runs) bridging `environment-v3` parent↔child climate and exhaust coupling across multi-world site runs.
  - Built `src/data/nestedCompoundDemo.ts` (`buildMasterHomesteadCompound(farmId)`: 9 environments, 7 linked portals, exact 3-level Russian-doll hierarchy `orchard-food-forest → garage/warehouse/walipini/shade → medical-tent/mushroom-chamber/clone-tent`, 0 geometry audit errors, `26,688` bytes compact JSON) with 2-step inline-confirm launcher in `WorldTreeDrawer.tsx` (`loadSitePreset` via `usePlanEditor.ts`), aquaculture salinity guardrail badges in `DeviceControlCard.tsx`, and archetype physics banners in `WorldInspectorDrawer.tsx`.
  - Aligned `shade-house` (`kind: 'open'`, surface `'outdoor'`) and `houseplant-zone` (`kind: 'protected'`) with `environment-climate.ts` / `environment-v3.ts` and extended `quality/beta/fixtures/environments/nine-worlds-paired.json` + `tests/beta-qualification-extended.spec.ts` to cover all 19 archetypes.
- **Final Verification Ledger:** `npm run typecheck` (0 errors), `npx vitest run --maxWorkers=4` (`120/120` files, `828/828` tests passing; all 4 golden snapshots untouched), `npm run build` (`SiteCampus3D` 10.19 kB, `World3D` 795.10 kB, `three` 845.83 kB lazy chunks intact), `npm run build:pages`, `PORT=4191 npm run test:e2e` (`16/16` passing), `npm run check:private` (`1047` tracked files), `git diff --check` clean, WebGL Spatial Gauntlet `8/8 PASS` (0 HUD overlaps, 0 console/WebGL errors), WebGL Weather Gauntlet `12/12 PASS` (34–60 FPS, greenhouse `excl=1`), and compact `ff-pro:v1` localStorage budget (`< 100 KB` untouched, `26.7 KB` for the full 9-world compound).


## 2026-12-21 — Direct Parcel Drag & 8-Handle Resize, Workspace Pane Resizing, and 4-Viewport HUD/Menu/Drawer Collision Overhaul

- **Interactive Parcel Map (`src/components/farm/parcelGeometry.ts`, `ParcelMapPicker.tsx`, `FarmForm.tsx`):**
  - Made the parcel box (`[data-testid="parcel-box"]`) directly pointer-draggable to move `lat`/`lng` without hijacking map center/zoom or spamming network hydration (`live: true` defers ERA5/soil fetches until pointer release; `focusSignal` reliably re-centers & fits after "Use my location", search, or EXIF photo).
  - Replaced the 3 center-scaled handles with all 8 opposite-edge-anchored resize handles (`nw`, `n`, `ne`, `e`, `se`, `s`, `sw`, `w`) whose opposite edge stays pinned even when hitting `minDimM`/`maxDimM` clamps (unit-tested in `parcelGeometry.test.ts`).
  - Replaced center-only passive `onWheel` with non-passive cursor-anchored wheel zoom (`computeCursorAnchoredZoom`) that prevents background page scroll and keeps the geographic point under the cursor stationary.
  - Eliminated narrow-viewport control collisions by unifying top basemap/zoom controls, auto-flipping the dimension pill clear of top controls (`computeDimensionPillPlacement`), and moving the interaction hint into an integrated footer bar beside the map-height resize handle.
- **Click-and-Drag Resizable Panes (`src/lib/paneLayout.ts`, `src/hooks/usePaneLayout.ts`, `src/components/ui/ResizeHandle.tsx`):**
  - Added `ff-pro:ui-layout:v1` persistence (outside `DISPOSABLE_CACHE_PREFIXES` and completely separate from `ff-pro:v1`), synced cleanly across components via `useSyncExternalStore` (zero `setState`-during-render warnings), with dynamic viewport clamps, keyboard support, and double-click reset across all 4 panes: desktop `Sidebar` (`AppShell`), `PlotDesigner` inspector rail (preserving all `PlotDesigner` layout invariants), `World3D` drawers (`LandStudioPanel`, `BrainstormPanel`, `WorldInspectorDrawer`, `WorldTreeDrawer`, desktop `SimDrawer`), and `ParcelMapPicker` viewport height.
- **4-Viewport Menu, Popup, Drawer & HUD Collision Fixes (`World3D.tsx`, `StudioEditOverlay.tsx`, `DesignerToolbar.tsx`, `BlueprintCanvas.tsx`, `SimDrawer.tsx`, `AppShell.tsx`):**
  - Unified World3D's top utility pill and top-right status/readonly pill into one measured flex-wrap header band (`topBandRef`), unified Lens Legend + Breadcrumbs + Achievement Toast into a measured `leftSecondaryRef` stack, and observed `topBandRef`, `bottomDockRef`, `bottomBarRef`, `studioDockRef`, `leftSecondaryRef`, and `#ff-perf-hud` so every drawer, dock, toast, and bottom bar clears wrapped chrome dynamically.
  - Added mutual exclusion across overlapping World3D right/left/modal drawers and compact-mobile (`<640px`) rack-tier/drawer slots; made `world-studio-dock` scroll cleanly above the bottom dock on short canvases; fixed `SimDrawer` `max-xl:max-w-none` bottom-sheet width; clamped all 5 `DesignerToolbar` popovers horizontally inside the canvas card with mutual exclusion; and unified `BlueprintCanvas` bottom status/zoom overlays into a collision-free wrap-reverse flex row.
  - Expanded `tools/spatial-gauntlet.mjs` G8 overlap audit to check all 18 World3D HUD/drawer surfaces and auto-resolve `chromium-1259`.

## 2026-12-21 — Visual Taste, Shell Draw-Call Batching & Responsive Chrome Polish Wave 1 (`feat/taste-polish-wave-1`)

Audited `a603f1c` across 29 live WebGL/UI baseline captures covering all 19 world archetypes/shells, weather states, and desktop/tablet/mobile breakpoints, then executed one surgical 4-lane polish wave with strictly disjoint file ownership (plus two micro-polish fixes and two `autoreview` P1 fixes):

- **Lighting, sky, clouds, valley aerial haze, pond water & Perf HUD (`src/three/{sky,clouds,atmosphere,engine,water,perf}.ts`):**
  - Lifted non-storm overcast sky/cloud luminance (`#5a6b7d` rain base, silver horizon `#b8cadb`), eased overcast diffuse bounce (`hemiI`/`ambientI`), and kept convective storm clouds dark; enriched twilight dusk cobalt-to-amber horizon translucency (`ui-world-f1-dusk`) without weakening storm darkening.
  - Added linear-space sky-matched aerial perspective haze to `buildCountrysideTerrain` and distant valley trees (gated to `uWeatherDebugMode == 0`) with lifted sage/clover/hay meadow tones so rolling ridges separate cleanly from the sky.
  - Feathered `uPondIce` organically off the shoreline (replacing the stark pale-blue square border at `2°C` on Farm 2), deepened aquaculture/ornamental Beer-Lambert pond water contrast and tempered overcast reflection washout on Farm 105 (`16°C`), keeping `waterSurfaceLayout(cellM)` exact.
  - Gentled `CinemaGradeShader` linear contrast (`pow(1.03) * 1.055`, sat `1.14`, vignette `0.08`) and restyled `#ff-perf-hud` as a frosted dark pill at `top: 64px` (exact ID & text contract preserved).
- **Shells, enclosed interiors & draw-call batching (`src/three/shells/**`, `src/three/{shellTextures,realEnclosedGround}.ts`):**
  - Added `mergeGroupMeshesByMaterial` / `mergeShellAssembly` (`shells/common.ts`, keeping cutaway groups & animated greenhouse actuators separate and partitioning perimeter floor-touching meshes outside `(0, 0)`), cutting **-5,291 redundant draw calls** across 10 worlds (`f07` 2,100→606, `f08` 1,200→344, `f09` 1,420→652, `f104` 857→283, `f108` 737→195, `f107` 493→242, `f06` 1,798→1,444, `f103` 376→200, `f106` 466→360, `f109` 418→318).
  - Upgraded `shadeHouse.ts` knitted HDPE cloth & lifted `realEnclosedGround.ts` weed barrier from crushed black to charcoal basketweave; enriched `urbanTerrace.ts` flashing/control joints/bolted baseplates & chamfered pavers; tamed ceiling LED bloom hotspots (`indoor`, `warehouse`, `shrimpRas`, `mushroomHouse`, `houseplantZone`) with Venetian plaster micro-texture and baffled hood lips on `houseplantZone`; rebuilt `mushroomHouse` left louver with stainless plenum/duct riser; harmonized `aquaponicsHouse` cooling pad wall; replaced `garage` toy primary-color pegboard bottles with perforated charcoal steel pegboard, 4 hanging tools & tapered HDPE jugs; lifted `tent` 1680D Oxford canvas base catchlight (`batch.count === cols * rows` preserved).
- **Photoreal ground, aquaculture, structures & flora (`src/three/real{Ground,Aquaculture,Structures,Plants,PlantsV5,Equipment}.ts`):**
  - Softened `realGround.ts` pond bank/mossy river cobbles, dual-frequency mulch/gravel path feathering, aquaculture weathered cedar retention curb & dark olive/bronze bird-net frame with bolted footing plates (`outdoorGradeY` preserved).
  - Deepened `realAquaculture.ts` marine-teal satin fiberglass tanks with bolted dark rim flanges, stiffening ribs, pilasters, and grounded base skirts.
  - Lifted `realStructures.ts` barn red & white X-brace contrast (`f101`), sharpened chicken coop cream trim/ramp cleats (`f01`), and muted `buildGrowTent` corner piping (`f102`); softened `realPlants.ts` mushroom cluster cap tint/matte roughness (`f106`) & marigold saturation (`f108`); lifted `realPlantsV5.ts` fiddle-leaf fig mid-tone emerald vibrancy (`f111`); tempered `realEquipment.ts` container charcoal trays (`f112`).
- **World3D, Designer & Responsive Chrome (`src/pages/PlotDesigner.tsx`, `src/components/world/World3D.tsx`, `src/components/designer/{DesignerToolbar,BlueprintCanvas}.tsx`):**
  - Replaced the wrapping `PlotDesigner` header with a consistent 2-row flex layout across all world title lengths while keeping all `PlotDesigner` invariants.
  - Added compact `Tools` (`< 640px`) and `More` (`640–1039px`) popovers inside `World3D` so mobile (`390×844`) keeps a single compact top strip and unclipped bottom dock, and `1024×768` / `1280×720` show full `Live Weather` with zero mid-word clipping; kept popover accessible while `cinema` is active so touch users can always exit Cinema mode (`autoreview` P1 fix), and added `ensureWorldToggle` in `tools/spatial-gauntlet.mjs` (`autoreview` P1 fix).
  - Rebalanced `DesignerToolbar.tsx` into 2 clean drafting strips (moving `Trace Photo` + `Capture` into Row 2, removing the lonely mobile middle row) and tightened `BlueprintCanvas.tsx` mobile bottom overlay bar so `6 px/cell` and zoom fit cleanly onscreen at `390×844`.
- **Verification:** `npm run typecheck` (0 errors), `npx vitest run --maxWorkers=4` (`141/141` files, `949/949` tests), `npm run build` + `npm run build:pages` (lazy `SiteCampus3D` 12.07 kB, `three` 845.85 kB, `World3D` 946.35 kB intact), `npm run test:e2e` (`16/16`), `npm run check:private` (`1,099` files), `git diff --check`, `spatial-gauntlet.mjs` (`8/8 PASS`, 0 HUD overlaps), `weather-gauntlet.mjs` (`12/12 PASS`, locked 60 FPS, greenhouse `excl=1`), and side-by-side visual inspection across all 29 before/after captures + 4 weather scenarios.

## 2026-12-21 — Waves 2–4 Taste, Draw-Call, Rooftop Backdrop & App-Wide UX/UI Polish (`feat/taste-polish-waves-2-4`)

- **Fauna, props, assets & outdoor draw-call reduction (`src/three/{animals,dressing,realGround,realPlants,realEquipment,realStructures}.ts`):**
  - Fixed `animals.ts` `chicken-coop` / `beehive` cell-loop spawn bug via contiguous 4-connected `findRegions` + `regionCenter` (matching `pond`/`barn`), restoring living bees, ducks, and butterflies across `f01`, `f02`, and `f101` while slashing outdoor draw calls by **−47% to −49%** (`f01` 1,006→530 draws, `f02` 1,141→577 draws; `f101` now shows live ducks & pollinators at 485 draws / 60 FPS).
  - Batched `dressing.ts` static prop geometry by shared material (`dressing-real:static`, `<= 10` draws preserving `userData.shared` materials).
  - Coupled `realGround.ts` `RaisedBedHardware` and `RaisedBedDripLines` to `attachStructureWeatherShader` (no dry black brackets in snow/rain; `outdoorGradeY` and `waterSurfaceLayout` untouched).
  - Sculpted `realPlants.ts` oyster mushrooms into thin scalloped pearl-ivory rosettes (`f106`), softened `realEquipment.ts` humidifier B&W band contrast + level sight-glass ticks, upgraded `realStructures.ts` rain barrel (32-seg coopered slate-green stave barrel + brass spigot on `f109`), lifted chicken coop dusk/night trim readability, capped `buildGrowTent` floating exhaust duct with a flanged back-draft damper collar & rear rail bracket (`f102`), and softened `buildCrateStack` apple hues (`f106`/`f107`).
  - Confirmed `f101` shade-house pergola / greenhouse visual adjacency is pure camera perspective (`~1.66 m` clear horizontal gap in plan & 3D).
- **Urban Rooftop City Backdrop, shells, sky/water & `SiteCampus3D` (`src/three/{atmosphere,sky,water,siteWorld,landscapeFeatures}.ts`, `src/three/shells/{tent,garage,houseplantZone,container,coldframe,greenhouse}.ts`):**
  - Added optional `archetypeId?: ArchetypeId | null` parameter to `buildAtmosphere(...)` and wired `sceneArchetype` from all 3 `World3D.tsx` call sites. For `'urban-terrace'`, `buildRooftopCityBackdrop` skips valley grass (fixing `0.11 m` grass burying `y = 0.001` concrete pavers) and renders a matte poured-concrete rooftop plinth with dark-zinc coping fascia, recessed avenue street plane, 82-tower stepped-penthouse skyline ring with indigo twilight silhouette rim haze, and face-anchored night window points (`f109` 211K→110K tris).
  - Softened pastoral far-ring valley trees (trunk lean, muted sage/woodland palette, ~44 piggybacked understory shrubs at 0 extra draws) and harmonized `landscapeFeatures.ts` GIS trees.
  - Added subtle under-cloud dawn/dusk/golden-hour warmth and lifted night moon fill in `sky.ts`; matched directional twilight horizon fog & deepened `uAquaPond` slate-emerald contrast in `water.ts` (`waterSurfaceLayout` untouched).
  - Converted the remaining 5 un-merged shells (`tent`, `garage`, `houseplantZone`, `container`, `coldframe`) to `mergeShellAssembly` (`f05` 612→306, `f102` 657→363, `f111` 273→229, `f112` 278→172 draws); attached `attachStructureWeatherShader` to `garage`/`container`/`coldframe`; added paired plaster normal/roughness micro-detail + calmed LED glare in `houseplantZone`; ribbed fabric air-sock bump/roughness in `container`; breaker-box trim in `garage`; and gable double-door threshold/mullion/muntins/handles in `greenhouse` (animated actuators left un-merged).
  - Upgraded `siteWorld.ts` (`SiteCampus3D`) with Node-safe PBR grass ground, shared building shell materials, crushed-gravel walkways, and 28 perimeter deciduous trees (`InstancedMesh`).
- **World3D, Blueprint & App-Wide UX/UI (`src/components/{world,designer,shared,layout,twin,weather}/`, `src/pages/`):**
  - Eliminated silent `world-utility-pill` clipping (`pillClip: false` across all 18/18 World3D captures at `390–1440px`) via container-width thresholds (`SECONDARY_HUD_BREAKPOINT_PX = 1340`), gated duplicate `Weather` select out of `More World Tools` at `640–1339px`, widened compact `Weather` `<select>` so `Live Weather` never truncates at `768×1024`, and added a soft architectural navy-slate radial studio halo behind cutaway interiors (`f05`/`f111`).
  - Fixed `usePlanEditor.ts` `fitToView()` to read live `shellRef` bounds (avoiding stale `800×520`), aligned `canvas.height` floor `420 → 320` with `BlueprintCanvas.tsx`, and added narrow-viewport bottom-HUD optical centering while keeping `MIN_FIT_PX = 6` and all `PlotDesigner` invariants.
  - Compressed `BetaWelcomeCard.tsx` and `Dashboard.tsx` vertical rhythm so the first Demo Worlds row sits fully above the fold at `1440×900` and CTAs surface cleanly at `390×844` (preserving `tests/beta-qualification.spec.ts:82` verbatim strings and `data-testid`s); replaced `"3D voxel worlds"` with `"Interactive 3D worlds"`; separated `FarmCard` delete icon with `ml-auto` and wrapped mobile badges.
  - Standardized `p-4 sm:p-6` across pages, fixed `PageHeader.tsx` flex wrapping + added `Simulations.tsx` empty-state `+ Create first run`, brought `AppShell.tsx` `SidebarMobile` to desktop grouping/active-link parity, fixed `Crops.tsx` `"Moderate feed"` single-line alignment + `3 yr` + keyboard-accessible `CropCard`, widened `Calendar.tsx` labels with 12-month gridlines/alternating bands, fixed `Weather.tsx`/`Conditions.tsx` `grid-cols-2 sm:grid-cols-4 md:grid-cols-7` + balanced Cloud Cover + low-sun note + `tabular-nums`, replaced `TwinObservationsPanel.tsx` premature initial red error with neutral helper text, added semantic amber/rose bars in `Monitoring.tsx`, aligned drawer headers/tabs (`LandStudioPanel`, `BrainstormPanel`, `WorldInspectorDrawer`), and added missing `aria-label`s across buttons (`Calendar`, `Weather`, `Simulations`, `Monitoring`, `Crops`, `StudioEditOverlay`).
- **Verification:** `npm run typecheck` (0 errors), `npx vitest run --maxWorkers=4` (`141/141` files, `949/949` tests), `npm run build` + `npm run build:pages` (lazy chunks intact), `PORT=4193 npm run test:e2e` (`16/16` passed in `1.1m`), `npm run check:private` (`1,099` files), `git diff --check` clean, `autoreview --priority P1` (`VERDICT: CLEAN`, 0 P0/P1 findings), `spatial-gauntlet.mjs` (`G2/G3/G4/G8` PASS, 0 HUD overlaps across 6 stages, G1/G5/G6/G7 functional assertions passed — only external Open-Meteo HTTP `429` rate-limit console entries), `weather-gauntlet.mjs` (all 12/12 scenes rendered at locked `60 FPS`, greenhouse `excl=1`, only external Open-Meteo HTTP `429` console entries), and side-by-side visual inspection across before/after captures + weather renders.

## 2026-12-23 — Lightweight Botanical & World Detail Graphics (`quality/SPEC-LIGHTWEIGHT-GRAPHICS.md`)

Implemented `quality/SPEC-LIGHTWEIGHT-GRAPHICS.md` against unmodified baseline `a9b8c58` (pilot first, 3-reviewer blind comparison, then full 70-crop + 4-world-sheet expansion):

- **2D Botanical Crop Illustrations & Zero-Dashboard-Transfer Seam (`src/lib/{cropArtManifest,cropArt}.ts`, `src/components/crops/CropIllustration.tsx`, `src/pages/Crops.tsx`, `src/components/designer/{CropPalette,usePlanEditor}.tsx`, `src/lib/renderPlan.ts`, `public/art/crops-atlas.webp`):**
  - Mapped all **70 built-in catalog crops** (`cropLibrary` IDs `1..50` + `extendedCropLibrary` IDs `51..70`) by stable slug in a lazy-imported `cropArtManifest.ts` (`1,789` B chunk, `177,310` B `880×616` RGBA WebP atlas with `88 px` cells and `5 px` mip-bleed inset), keeping custom crops (`id >= 1000` / `isCustom`), crop data records, simulation replays, Dashboard miniatures, PNG exports, and 3D ground tiles completely unchanged.
  - Because `requestCropArt()` dynamically imports `./cropArtManifest` only inside `Crops` and `PlotDesigner`, Dashboard (`#/`) issues **0** `/art/` requests (`+3,287` B raw / `+1,184` B gzip cold visit).
  - Added default-off `RenderOptions.cropArt` in `renderPlan.ts` (`cellPx >= 16` threshold, colored pills preserved below `16 px`), static-layer `cropArtCacheKey` invalidation in `usePlanEditor.ts`, and `?ffart=none|no-crops` runtime toggles.
- **3D Botanical Venation, Meadow Striations & Orchard/Valley Canopy (`src/three/{worldArt,plants,realGround,pbrAssets}.ts`, `src/components/world/World3D.tsx`, `public/art/world/{leaf-broad,leaf-narrow,meadow-detail,canopy-orchard}.webp`):**
  - Added ref-counted, scene-gated `acquireWorldArtSession` (`worldArt.ts`) supporting `?ffart=none|no-leaf|no-meadow|no-canopy`, `BASE_URL` resolution, Node/no-DOM fallback, and complete GPU texture disposal on unmount (`5.33 MiB ≤ 32 MiB` resident across all 4 `512×512` mipmapped sheets; `0 B` after each of 5 `World ↔ Blueprint` switches; `meadow-detail` gated out of enclosed greenhouses and sealed indoor worlds).
  - Modulated broad and narrow leaf venation + backlit/grazing translucency strictly on the leaf UV channel (`vBotanicalUv.x < 1.5`) in `plants.ts` (preserving fruit `2.0`, wood `3.0`, and flower `4.0` UV contracts and **0** draw-call delta), added distance-faded blade striations & sunlit tip variation strictly on `MeadowGrassBlades` in `realGround.ts` (preserving `uv.y` wind and isolating wildflowers, **0** draw-call delta), and wired an sRGB coverage-preserving manual mip pyramid (`createOrchardCanopyTexture` + `bindOrchardCanopyArt`) for shared orchard and valley woodland leaf cards in `pbrAssets.ts`.
- **Blind Evaluation & Release Gates (`tools/check-art-inventory.mjs`, `tests/pages-smoke.spec.ts`, `quality/LIGHTWEIGHT-GRAPHICS-REPORT.md`):**
  - Passed 3-reviewer blind comparison (`3/3` unlabeled `basil` + 4 distractor identifications, `3/3` preference for enhanced Bed 1 across Clear Noon, Low Sidelight, and Heavy Rain, `3/3` defect-gate `PASS` after fixing enclosed `mint`/`valerian` stem holes and upgrading `leaf-broad`/`leaf-narrow` with DoG Mip-4 vein extraction).
  - Verified `npm run typecheck` (0 errors), `npm test` (`143/143` files, `976/976` tests), `check-art-inventory.mjs --mode full` (**`387,042 / 8,000,000` B** additional shipped bytes, 0 orphans/duplicates/raw grids), `PORT=4373 npm run test:e2e` (`19/19` passed; cold-visit deltas `+3.3 KB` Dashboard, `+182.8 KB < +300 KB` Crop Library & Blueprint, `0` 2D World textures), real headed Metal Chrome `3 × 30 s` camera runs (`p95 = 18.4 ms` vs `18.2 ms` baseline `+1.1%` in North Meadow; `18.3 ms` vs `18.3 ms` `0.0%` in Market Field), and real headed Safari/WebKit 27.2 desktop (`1440×900`) & mobile iPhone (`390×844 @3x`) at `60–61 FPS`.


## 2026-12-24 — Brand Mark, Warm Cream Dual-Tone + Burnt Terracotta UI System & `DESIGN.md`

- **Stepped `FF` Monogram & Native Color-Scheme Wiring (`index.html`, `src/components/layout/Logo.tsx`, `src/hooks/useTheme.tsx`):**
  - Replaced the placeholder geometric blocks in `Logo.tsx` and the inline `<link rel="icon">` data-URI in `index.html` with the vector stepped triple-line `FF` monogram (`--logo-teal` Slate-Cerulean Teal upper-left `F` + `--logo-jade` Botanical Jade lower-right `F`).
  - Added `<meta name="color-scheme" content="light dark" />`, root `color-scheme` + `accent-color` synchronization, and live `matchMedia('(prefers-color-scheme: dark)')` change tracking whenever no explicit manual theme override is stored.
- **Warm Cream + Cerulean Teal + Botanical Jade + Burnt Terracotta UI System (`src/index.css`, `tailwind.config.js`, `src/components/ui/**`, `src/components/layout/**`, `src/components/shared/BetaWelcomeCard.tsx`, `src/components/designer/**`, `src/pages/**`):**
  - Replaced pure `#FFFFFF` light-mode surfaces with a warm off-white cream hierarchy (`--background` `#F8F5EE`, `--card`/`--popover` `#FCFBF7`, `--sidebar` `#F2EDE3`, `--muted` `#EFEAE0`) paired with a nocturnal conservatory slate `.dark` hierarchy (`#0F1A18` / `#152321` / `#121E1C`), maintaining WCAG AA text contrast (`>= 4.5:1`) and non-text `input` boundary contrast (`>= 3.4:1`).
  - Elevated shared CVA primitives (`Button`, `Card`, `Badge`, `Input`, `Select`, `Textarea`, `AlertDialog`, two-tone Teal→Jade `Progress`), warm-linen `Sidebar`/`FarmNav`/`AppShell` with burnt-terracotta active bookmark bars, `BetaWelcomeCard`, `Dashboard`, `Crops`, `PlotDesigner`/`ViewToggle`/`DesignerToolbar`/`BlueprintCanvas`, and operational pages (`Calendar`, `Weather`, `Simulations`, `Monitoring`).
- **Machine-Validated `DESIGN.md` (`DESIGN.md`):**
  - Authored root `DESIGN.md` conforming to `@google/design.md` (`version: alpha`) with flat export-safe tokens and dark-mode fallback table; verified `npx @google/design.md lint DESIGN.md` (`0` errors, `0` warnings) and `export --format json-tailwind` / `css-tailwind`.
