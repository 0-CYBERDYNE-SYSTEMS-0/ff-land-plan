# AGENTS.md

This file provides guidance to AI coding agents (Codex / Claude Code / ZCode)
when working with code in this repository. Refreshed for `0.1.0-beta.1` against `origin/main`
`26e9a79` after PR #118 (botanical art, atelier brand and `DESIGN.md`) and
PR #119 (dependency updates). Historical milestones below are dated records.

## Project

FarmFriend — a React 19 + TypeScript + Vite 8 SPA (`AGPL-3.0-only`) for farm
planning (2D crop blueprint, coupled weather & forecasting, sensors,
simulations, zero-friction farmer context capture) with a photoreal
architectural Three.js 3D digital-twin world (`src/three/`), an optional
experimental, unauthenticated Node 20+ backend (`src/server/`, localhost-only
by default), and a deterministic voxel
creative showcase library (`src/creative/`). The directory is `ff-land-plan`
and the package name is `ff-voxel-twin`; both refer to this project.

The browser beta includes 19 growing-world archetypes, 21 demo farms (1–9 and
101–112), 70 crops (50 baseline + 20 v5), 10 reference-only cultivars, 56
placeable assets, 22 starter templates, and 28 brand-neutral hardware types.
Ordinary new runs use `crop-model-v1` and optionally `environment-v1` for one
selected world over 60–3,650 days. Other versioned modules in `src/lib/sim/`
serve supported records; do not claim measured-trial accuracy, guaranteed
harvests, or live hardware connectivity.

The five browser stores are `ff-pro:v1` (plans, worlds, settings, weather bias)
and `ff-pro:ui-layout:v1` (pane sizes) in localStorage; IndexedDB `ff-pro-data`
v4 (runs, seasons, ensembles, observations, calibrations, restore journal),
`ff-pro-media` v1 (photos, underlays, voice) and `ff-pro-terrain` v1
(refetchable terrain and satellite tiles). JSON backups exclude media and terrain.
Optional lookups contact public providers; optional BYOK/local Ollama AI scans
are off by default. The server has no general authentication; `FF_WEBHOOK_TOKEN`
protects webhook/NDVI ingest routes only. See `SECURITY.md`.

`DESIGN.md` defines the warm cream atelier UI and stepped FF monogram;
`public/art/` contains the lightweight botanical crop illustrations.

## Commands

```bash
npm run dev            # standard Vite dev server
npm run dev:demo       # demo development profile
npm run dev:beta       # browser beta development profile
npm run build          # typecheck and standard production build
npm run build:demo     # demo production build
npm run build:beta     # beta production build and manifest
npm run build:pages    # build for /ff-land-plan/
npm run preview        # preview the production build
npm run preview:pages  # preview the Pages-path build
npm run build:server   # build the experimental Node server
npm run start:server   # start the server on 127.0.0.1:8787 by default
npm test               # Vitest unit suite
npm run test:e2e       # Playwright Pages-path suite
npm run typecheck      # TypeScript gate
npm run check:private  # private filename/content guard
```

## CI/CD

GitHub Actions (`.github/workflows/`) gates every PR to `main` and every push
to `main` with three parallel jobs: `test + typecheck + build` (uploads `dist/`
as an artifact), the Playwright production Pages-path smoke (`npm run test:e2e`),
and `secret + private-file scan` (gitleaks over full git history, pinned binary,
plus `tools/check-private-files.mjs` — locally: `npm run check:private`). The
Playwright job runs 19 specs in three files against `/ff-land-plan/` and uploads its
smoke screenshot/trace artifacts. Use `tools/appshot.mjs` locally for additional
route-specific screenshots. `.github/workflows/pages.yml` is manually dispatched;
its `deploy_to_pages` boolean defaults to false and the deploy job runs only when
it is explicitly true. Pages must be enabled separately in repository settings;
do not enable Pages or deploy without approval.
Pushing a `v*` tag triggers `release.yml` → typed + built tarball attached to
an auto-created GitHub Release. Dependabot opens weekly npm/Actions bump PRs
(react/react-dom/@types/* bump as one unit). `tools/appshot.mjs` resolves
Chrome via `FF_CHROME_BIN`, then macOS paths, then Linux paths; it passes
`--enable-unsafe-swiftshader` for GPU-less machines and accepts `--vt <ms>`
and `FF_CHROME_FLAGS`. Branch protection is plan-gated, so `guard-main.yml`
is the enforcement: any non-merge commit landing on `main` without an
associated PR turns that run red — land ALL changes via green PRs.
GitHub `deleteBranchOnMerge` is enabled so merged PR head branches are removed
automatically.

Caveats:

- No Biome or ESLint linter is configured, and no `npm run lint` script exists;
  `npm run typecheck` is the gate. TS strict +
  `noUnusedLocals`/`noUnusedParameters`: an unused import fails the build.
- `npm test` runs the Vitest unit suite. `npm run test:e2e` runs the Playwright
  production Pages-path smoke. Verification = tests + typecheck + build; use the
  headless screenshot harness below for additional UI route checks. With no
  Chrome bundle installed, set `FF_CHROME_BIN` to Playwright's
  `chrome-headless-shell`, and pass `--vt <ms>` on SPA routes: with `--vt 0`
  the DOM dump can land before boot, so `--expect`/`--gate` fail on a page that
  renders fine.
- Headless smoke: start the dev server, then
  `node tools/appshot.mjs "<url>" <out.png> [WxH] [--gate] [--expect "<text>"]`
  (~40 s/shot; Chrome is killed on a timeout BY DESIGN after the page settles —
  trust the GATE/EXPECT output lines and PNG bytes, never exit codes).
  `--gate` fails on console errors/unhandled rejections captured by a dev-only
  boot probe (`src/dev/bootProbe.ts`, wired in `main.tsx` under DEV only);
  `--expect` asserts page content so a clean gate on a NotFound page can't
  pass silently. On `showcase.html` there is no boot probe — assert
  `--expect "showcase-ready N"` instead. Scratch PNGs go in `$TMPDIR/<dir>/`
  (create it first; Chrome won't mkdir), never `/tmp` root.
  Continuously rendering pages (World3D, sim runs) never quiesce under
  virtual time; appshot then dumps on its Chrome `--timeout` (25 s with
  `--vt`, 8 s with `--vt 0` = real-time dump; override via
  `FF_SHOT_TIMEOUT_MS`). DEV `?ffvis2d=drought|baseline[&ffvis2dDay=N]` loads
  a real sim run into the Blueprint (with a `#ff-plan-channels` DOM probe) for
  headless gates.
- World-view gates need a real WebGL Chrome, not `chrome-headless-shell` (it
  draws blank canvases) and not `appshot` (it captures before a hash-routed SPA
  boots). Point `FF_CHROME_BIN` at Playwright's full
  `chromium-<rev>/chrome-mac-arm64/"Google Chrome for Testing".app/Contents/
  MacOS/Google Chrome for Testing`, drive it over CDP (navigate, wait a real
  delay, read the DEV `#ff-world-framing` probe + the Perf HUD text, then
  `Page.captureScreenshot`), and call
  `Emulation.setFocusEmulationEnabled` + `Page.bringToFront` before
  `Input.dispatchMouseEvent`/`Input.dispatchKeyEvent`: without them Chrome
  refuses pointer lock, and the Fly/Walk modes exit the moment a lock request
  fails. A synthetic `.click()` is not a user gesture — dispatch real input.
  (`appshot` itself cannot synthesize trusted events.)

## Architecture

**Many frontends, one backend.** `PlanState` (`{ground:{'x,y':slug},
planting:{'x,y':cropId}}` sparse maps) plus two seams serve every view:

- **Data seam:** `src/lib/api.ts` exports `apiFetch: Api`. Default is the
  local-first client (`src/lib/localApi.ts`: persistent localStorage store via
  `src/lib/store.ts` with lossless compaction and quota recovery via
  `src/lib/storageCaches.ts` + real Open-Meteo/NOAA NWS weather in
  `src/lib/weather.ts` and `src/lib/weather/`). Persisted `SiteWeatherBiasRecord`
  calibrations are omitted when empty, cleaned on farm delete, and rolled back
  on failed writes; browser geolocation lookup and sanitized `Farm.locationLabel`
  helpers live in `src/lib/geolocation.ts`. Keep seed/template dates in compact
  `YYYY-MM-DD` format and never inflate the `ff-pro:v1` localStorage blob. Set
  `VITE_API_BASE_URL` (see `.env.example`) to swap in the typed fetch client
  `src/lib/restApi.ts` — no page changes — optionally backed by the built-in
  Node 20+ server under `src/server/` (atomic disk persistence, token-guarded
  Tempest/Ecowitt/MQTT webhooks, Sentinel-2 STAC NDVI ingest seam, and server-
  side Open-Meteo/NWS proxy). The `Api` interface (in `localApi.ts`),
  `restApi.ts`, `src/server/api.ts`, and the README endpoint contract mirror
  each other; keep all of them in sync.
- **Mutation seam:** `src/components/designer/usePlanEditor.ts` (~1,300 lines)
  owns ALL plan editing state/mutations (undo/redo snapshots, 600 ms autosave,
  pointer/pinch/wheel, zoom API, tools). Never fork mutation logic or write
  `planRef.current` ad hoc outside its snapshot paths.

Frontends consuming those seams:

1. **Blueprint** (`#/farms/:id/map`, 2D canvas editor): tools Select(V),
   Brush(B), Rect(R), Asset(A), Erase(E), Pick(I), Fill(G), Line(L); brush
   1×1/3×3/5×5; ghost previews; Spacing-violation + Companions overlays;
   plants/ground layer toggles; zoom cluster; starter templates
   (`src/data/templates.ts` → crop NAMES resolved to ids at apply time;
   custom crop ids start at 1000 and are never renumbered).
   **`drawPlan` (`src/lib/renderPlan.ts`) has three consumers** (interactive
   canvas, PNG export, 3D ground tiles) — any new visual layer MUST be an
   opt-in `RenderOptions` flag defaulting OFF (`ghost`, `spacingViolations`,
   `companionHalos`, `layers`, and the sim overlays `simMoisture`/`simStress`/
   `simReady` are shipped examples). Keep renderPlan free of
   remote `drawImage` (export taint).
2. **World3D** (lazy island, vanilla three.js — NOT react-three-fiber): init
   effect runs ONCE per mount/farm (deps `[sceneReady,
   farmId]`; everything else flows through refs or the incremental-update
   effect keyed on `planVersion`). Live weather reaches the rAF loop through a
   ref (graceful offline fallback + "cached" chip). `src/three/sky.ts` owns THE
   directional sun + moon fill with camera-anchored texel-stabilized shadows
   (`sky.syncShadowToCamera()` — do not call the removed `fitShadowToPlot()`;
   engine adds ambient + hemisphere bounce only — never add a second sun). Time-of-day/date-scrub test hooks:
   `?ffview=world&fftime=<0..1>&ffdebug=1` placed BEFORE the hash
   (`/?params#/farms/1/map`) — params inside the hash fragment break wouter
   matching. Seed ships 21 demo farms (`1–9` core in `src/data/seed.ts` plus
   `101–112` showcase in `src/data/showcaseDemos.ts`, covering all 19
   growing-world archetypes), though an older localStorage store may lack newer
   ones.
   - **Photoreal Architectural World3D layer (`src/three/real*.ts` + `pbrAssets.ts`):**
     All 19 growing-world archetypes render with smooth architectural PBR
     geometry and
     11 CC0 Poly Haven PBR texture sets (`grass`, `soil`, `mulch`, `gravel`,
     `cedar`, `roof`, `stone`, `bark`, `concrete`, `metal`, `fabric`) plus a
     1K daylight sky HDRI (`public/textures/hdri/day_sky_1k.hdr`; see
     `public/textures/LICENSES.md`). Always resolve texture/HDRI URLs via
     `${import.meta.env.BASE_URL}textures/...` so GitHub Pages `/ff-land-plan/`
     works without 404s. `pbrAssets.ts` is strictly Node/Vitest-safe (returns
     `null` maps without DOM/`Image`) and guards `needsUpdate` / cloned texture
     `version = 0` until image decode completes (zero WebGL console warnings).
   - **Shared outdoor elevation datum (`src/three/pbrAssets.ts`):**
     `outdoorGradeY(cellM)` (`cellM * 0.44`, `0.11 m` at `cellM = 0.25`) is the
     single source of truth across `realGround.ts`, `realStructures.ts`,
     `plants.ts`, `atmosphere.ts`, `animals.ts`, and `dressing.ts`, keeping
     pond water (`waterSurfaceLayout(cellM).baseY = 0.096 m`) recessed below
     lawn grade (`RAISED_BED_SOIL_LIFT_M = 0.29 m`, `INGROUND_BED_SOIL_LIFT_M =
     0.085 m`). Never change `waterSurfaceLayout(cellM)` math (`voxelOptimize.test.ts`).
   - **Photoreal runtime modules (keep `src/creative/**` untouched!):**
     - `realGround.ts`: feathered RGBA `DataTexture` PBR splat terrain (grass,
       woodchip mulch, crushed gravel, loam, recessed river-stone pond basin),
       up to 9,000 instanced 3-blade curved 3D meadow grass tufts + wildflowers
       with cohesive world-space wind, contiguous Western Red Cedar raised beds,
       furrowed in-ground beds, and pond boulders/reeds/lily pads.
     - `realEnclosedGround.ts`: 1-draw-call seamless world-space PBR floors
       (`InstancedMesh` of 2-tri cell quads preserving `batch.count === cols *
       rows` for `ground.test.ts` while cutting floor tris 170×–500×) for
       Venlo concrete pavers, epoxy warehouse slabs, diamond Mylar spill trays,
       and hoophouse furrowed loam + woven polypropylene weed-barrier aisles.
     - `realStructures.ts` + `realEquipment.ts` (wired via `structures.ts`):
       smooth outdoor structures (including `container-farm`, plus standing-seam
       roof ribs on shed & chicken coop) + pipe-model orchard apple tree +
       neighbor-connected linear trellises/fences (`seedPlans[4]` stays `<= 25`
       draw calls), plus all 16 commercial CEA fixtures (`plant-rack`,
       `grow-bench`, `hydro-channel`, `hydro-raft`, `grow-light`, `clip-fan`,
       `hvac-unit`, `dehumidifier`, `humidifier`, `heater-unit`, `exhaust-fan`,
       `nutrient-reservoir`, `sensor-node`, `co2-tank`, `fish-tank`,
       `seedling-tray`) authored in `10 cm = 1 unit` scale and GPU-instanced in
       `buildEnvironmentAssets` (preserving every `structures.test.ts`
       deck-band, post-run, clearance, and footprint contract). Never pass
       `userData.photoreal === true` materials through `upgradeVoxelMaterial`
       or `optimizeVoxelGeometry`.
     - `realPlants.ts` + `realPlantsV5.ts` (wired via `plants.ts`): sculpted
       single-draw-call botanical crops for all 70 catalog crops (50 baseline +
       20 v5, stages 0–5 + lifecycle states + silhouette `lodGeometry` for
       `:hero` LOD promotion), UV-encoded multi-finish PBR foliage shader,
       smooth organic moisture soil pads, and physical tier-ceiling height caps
       (`resolvePhotorealBatchHeight`) so enclosed crops never double-shrink
       below realistic scale.
     - `realAnimals.ts` (`animals.ts`) & `realDressing.ts` (`dressing.ts`):
       sculpted animated fauna rigs and PBR galvanized/cedar/burlap garden props.
     - `shells/*.ts` (`aquaponicsHouse`, `coldframe`, `container`, `garage`,
       `greenhouse`, `hoophouse`, `houseplantZone`, `indoor`, `mushroomHouse`,
       `passiveSolarGreenhouse`, `shadeHouse`, `shrimpRas`, `tent`,
       `urbanTerrace`, `warehouse`) + `shellTextures.ts`: architectural PBR
       enclosed, rooftop, and aquaculture shells with 4-wall + roof cutaway
       (`shells.test.ts`). Multi-bay `greenhouse.ts` and
       `hoophouse.ts` orient odd bay counts along the long axis so central
       walkways stay unobstructed at eye height.
     - `clouds.ts` + `atmosphere.ts` + `water.ts`: deterministic 3-layer domed
       volumetric FBM sky clouds (zero `Math.random`), rolling pastoral valley
       hills & woodland groves (`avgNy > 0.8`), high-CRI indoor CEA lighting,
       and Schlick-Fresnel pond optics.
     - `weatherSurface.ts` + `weather-fx.ts` + `agronomicLens.ts` (spec
       `quality/SPEC-WEATHER-SYSTEM.md`, harness `tools/weather-gauntlet.mjs`):
       coupled PBR puddles/ripples, snow displacement & roof caps, frost,
       glaze, drought, rain-on-glass, GPU precipitation with strict enclosure
       exclusion, live Venlo ridge-vent/shade/misting actuation in
       `shells/greenhouse.ts`, opt-in forecast time-lapse playback
       (`src/lib/weather/forecastPlayback.ts`), and 1-draw-call draped
       agronomic lenses (`moisture`, `vpd`, `frost`, `snowpack`; default `'off'`).
   - **Spatial worlds, 3D Studio & Site Campus** (RFC
     `quality/RFC-SPATIAL-WORLDS-AND-3D-STUDIO.md`, harness
     `tools/spatial-gauntlet.mjs`): default 3D view is full-bleed read-only
     until `3D Edit` Studio mode (`Tab`) is active (`StudioEditOverlay.tsx`,
     `studioNav.ts`, `spatialEditor.ts`, `studioGizmo.ts`). Includes 1:1
     proportionate structure portals + `portalTransition.ts` +
     `exteriorContext.ts`, X-Ray roof cutaway (`X`), non-destructive 3D
     Brainstorm overlay (`BrainstormPanel.tsx`, `brainstormOverlay3d.ts` with
     floating pin sprites, solstice sweep, A/B wipe variants, Ghost
     Architect), `crossWorldPhysics.ts`, `rackInspector.ts`, and the lazy
     `SiteCampus3D` chunk (`src/components/designer/SiteCampus3D.tsx`,
     `siteWorld.ts`).
   - **Renderer & Safari/WebKit guardrails (`src/three/engine.ts`):**
     Uses `THREE.AgXToneMapping`, async `HDRLoader` + `PMREMGenerator` daylight
     IBL (`RoomEnvironment` fallback), half-res `SceneSafeGTAOPass` (skipping
     `SkyDome`, transparent meshes, software renderers, and Safari/mobile
     WebKit), selective `UnrealBloomPass` (outdoor threshold `1.38`),
     gamut-limited `CinemaGradeShader`, and a first-frame WebGL framebuffer
     error fallback so Safari/iOS never renders blank. `gallery.html` and
     `showcase.html` use viewport-sized `position: fixed` scissor canvases to
     stay within Metal/WebKit max framebuffer height limits.
3. **Creative voxel asset library** (`src/creative/`): 170+ deterministic voxel
   builders across five registries — terrain (14 tiles), crops (17
   archetypes × 6 growth stages covering ALL catalog crops via
   `crops/map.ts`), structures (33), creatures/tools/atmosphere (20),
   environments (9 indoor-farm dioramas + the parametric surface-shell kit;
   split under `environments/shells/`, `environments/interior/`, and
   `environments/scenes/` behind API-stable barrels). Built on
   `src/creative/voxel.ts` (NEVER use `Math.random` there). Kept intact for
   `showcase.html` (`#lane=a|b|c|d|e|u`, `only=id`, `mode=sheet|big`,
   `view=plan`), `gallery.html`, and all creative unit tests — do NOT break
   `src/creative/**` when iterating on photoreal `World3D`.
   Plan surfaces are `outdoor | greenhouse | hoophouse | tent | indoor |
   warehouse` (`PlanSurface`, per-canvas via Settings drawer); enclosed surfaces
   swap shell/floor/ambient and shelter the sim (see
   `quality/MISSION-ENVIRONMENTS.md` + `quality/RESEARCH-CEA-ENVIRONMENTS.md`).
   Environment readiness: equipment mounts carry explicit `elevationM`
   (`ENV_MOUNT_DEFAULT_ELEVATION_M` in `three/structures.ts`), racks render real
   saved level elevations and pin `scale.y = 0.1`, and
   `src/lib/environmentPhysics.ts` exports the pure
   `auditEnvironmentGeometry(environment)` check (shown as "Layout readiness"
   in the Growing systems panel) for footprint bounds, space overlap, instance
   collisions, mount resolution, level clearance vs `usableHeightM` and access
   records. Run it after moving spaces, targets, levels or equipment.
   Interior-first navigation: `src/three/cameraFrame.ts` decides between the
   exterior architectural 3/4 oblique fit (outdoor `maxPolarAngle = 82°`,
   target `y >= 0.24` to prevent below-grade clipping) and an `interiorFrame`
   (stand inside at `interiorEyeHeightM`, look down the long axis) for enclosed
   surfaces, supplying matching `cameraLimits` (5 cm near plane) and
   `interiorBounds`. `three/flight.ts` exposes `fly` and eye-height `walk`
   modes clamped to the interior rect and floor/ceiling band. `cullVoxelFaces`
   in `src/three/ground.ts` remains exported and pinned by `ground.test.ts`.
4. **Ops views**: Dashboard/Calendar/Weather/Simulations/Monitoring pages
   (TanStack Query v5, Wouter hash routing, shadcn-style local UI primitives).

**Sim engine** (`src/lib/sim/`, spec `quality/SPEC-SIM-ECOSYSTEM.md`): pure
daily-tick reducer (`createRun` / `stepDay` / `simulateRun`). Replay is the
storage, so every outcome must be a function of (config, envSeries) — no
`Math.random`; stochastic bites are keyed draws via `rng.ts`. `sim/view.ts` is
the projection seam to 2D overlays and 3D. `simLegacy.ts` still feeds the
legacy simulations list.

**Sim tests and model changes**: `src/lib/sim/*.test.ts` (Vitest) pin the
engine: golden snapshots for baseline/drought/greenhouse/cold-window on
synthetic weather, a cold-window finiteness test, and a spacing-yield test.
Any retuning must update `__snapshots__/` as a deliberate, reviewed diff
(`npx vitest run -u`). Yield is `yieldKgPerPlant × plantsForArea` spread over
occupied cells and rounded only in aggregate. Newer versioned crop models use
frozen, source-backed thermal parameters; the legacy model retains its original
GDD approximation. Observation assimilation (including `ndvi`, excluding
`quality === 'suspect'`) and `summary.twinScorecards` exist with model-specific
limits; deterministic `v1` weather-coupled biology lives in
`src/lib/sim/weatherBiology.ts` while preserving `v2/v3/v4` dry-matter closure
and golden snapshots. Consult `model-inputs.ts` and tests for supported combinations.
Never change existing versioned replay behavior in place: introduce a new
version and regression-test old persisted runs before changing climate physics.
The dehumidifier exchange calculation remains a known limitation that still
needs a versioned replacement. Generic CSV observations plus optional
server-side Tempest/Ecowitt/MQTT webhook ingestion and a Sentinel-2 STAC NDVI
seam are supported; active vendor polling and a Growlink adapter are not
implemented.

Layout invariants of PlotDesigner (don't regress): page root `xl:h-full` flex
column; canvas card `flex min-h-0 flex-col` absorbing toolbar wrap; below xl
canvas is `h-[60dvh]` with panels on page scroll; canvas sizing effect keyed on
`isLoading`.

## Flagship environments craft overhaul (Lane E voxel showcase — reference)

An 8-round builder↔critic program + Wave 2 scene composition passes (`eb58f9b`)
overhauled the Lane E voxel diorama library (`src/creative/environments/`).
Runtime `World3D` now uses the photoreal architectural PBR modules under
`src/three/` (see Architecture above), while `src/creative/environments/`
remains the tested source of truth for `showcase.html` and `gallery.html`.
**Before touching Lane E (`src/creative/environments/`), start here:**

1. `quality/MISSION-ENVIRONMENTS-CRAFT.md` — the contract: benchmark,
   8-axis rubric, per-piece file ownership, loop protocol, hard constraints,
   binding lessons (READ THE LESSONS — they encode the failure classes that
   cost rounds: sub-voxel/occluded emissives produce zero pixels; glow must
   paint something; hue contrast carries light events where Lambert shading
   caps luminance; bounded loops only; footprint clamps at all sizes).
2. `quality/QUALITY_BAR.md` + `quality/MISSION-ENVIRONMENTS.md` — the general
   craft contract and the functional (non-visual) contract.
3. `artifacts/env-craft/` — the committed evidence chain (the dir is
   gitignored; only the curated subset below is tracked — keep it that way
   and `git add -f` new evidence):
   - `BUILDER-BRIEF.md` / `CRITIC-BRIEF.md` — the two operating manuals
     (rendering commands, verification loop, verdict format). Builders never
     grade their own work; critics judge renders only, fresh context each round.
   - `revisions/round2-defects.md` — the round-1 defect lists (historical).
   - `critic-shots/CRIT-R8-CLOSING/` — the round-8 defect crops that seeded
     rounds R9-R16 (historical; all 5 pieces now PASS).
   - `rounds/r9-close5/` … `r15-close5/` — the R9-R16 verdicts
     (CRIT-R9…CRIT-R16) + the closing renders per piece (bench/dwc/coldframe
     in r10-r12, indoor r11, tent r15) — **the record of how the last 5
     pieces closed**.
   - `baseline/` (pre-overhaul), `round1/` + `round1-plan/` (first verdicts),
     `round5/`–`round8/` (later states), `final-sheet.png` (all 9 dioramas),
     `lists/*.txt` + `render-batch.mjs` (the batch render harness).

**Lane E status:** all 21/21 unit pieces (R9-R16) and Wave 2 scene composition
passes (`eb58f9b`) are complete. If iterating further on Lane E dioramas, keep
dev server on :5173 (do not start a second one); render a piece with
`FF_CHROME_BIN=<Chrome-for-Testing path> node tools/appshot.mjs
"http://localhost:5173/showcase.html#lane=u&only=<cell>&mode=big&spin=0"
<out.png> 1440x548 --expect "showcase-ready 1" --vt 9000` (add `&view=plan`
for top-down; exit codes lie — trust EXPECT lines and PNG bytes); gate every
light claim with a pixel count in the asset bbox (background excluded) before
submitting; `npm run typecheck` + `npx vitest run src/creative/environments`
must stay green; `registry.test.ts`/`shells.test.ts` pin composition bands —
redesign within them, never edit tests; orchestrator commits, builders don't.

## Related docs (read before changing sensitive areas)

- `DESIGN.md` — warm cream atelier palette, stepped monogram and botanical UI.
- `HANDOFF.md` — current status, code map, traps, verification gates.
- `README.md` — REST endpoint contract + backend swap instructions.
- `SPEC.md` — product spec/scope (Amendments section binding for the designer).
- `quality/SPEC-*.md` + `quality/MISSION-*.md` + `quality/RFC-*.md` — specs,
  RFCs, mission contracts and verification logs (e.g. `MISSION-ENVIRONMENTS.md`,
  `MISSION-ENVIRONMENTS-CRAFT.md`, `SPEC-SIM-ECOSYSTEM.md`,
  `SPEC-GROWTH-VISUAL.md`, `SPEC-WEATHER-SYSTEM.md`,
  `RFC-SPATIAL-WORLDS-AND-3D-STUDIO.md`).
- `quality/ASSETS.md` + `quality/QUALITY_BAR.md` — asset inventory and the
  builder↔critic quality bar ("best Minecraft farm build" standard).
- `implementation-notes.md` — incremental decisions ledger; keep appending.
- `ROADMAP.md` — current priorities and open gaps beyond this milestone log.
