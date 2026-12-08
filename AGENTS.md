# AGENTS.md

This file provides guidance to AI coding agents (Codex / Claude Code / ZCode)
when working with code in this repository. Last refreshed 2026-11-21 against
`4345378` on `feat/env-flagship-craft` (flagship environments craft overhaul,
8 builder↔critic rounds; see the section below before touching Lane E).

## Project

FarmFriend — a React 19 + TypeScript + Vite 8 SPA for farm
planning (voxel crop map, weather, sensors, simulations) with a procedural
voxel 3D world. The directory is `ff-land-plan` but the package name is
`ff-voxel-twin`; both refer to this project.

## Commands

```bash
npm run dev        # Vite dev server on http://localhost:5173
npm test           # Vitest unit tests
npm run test:e2e   # Playwright production smoke at /ff-land-plan/
npm run build      # tsc -b && vite build → dist/
npm run build:pages   # static build with /ff-land-plan/ base path
npm run preview:pages # serve the Pages-path build locally
npm run preview    # serve the production build on port 4173
npm run typecheck  # tsc --noEmit — the primary verification gate
npm run check:private  # filename guard against committing env/keys/data exports
```

## CI/CD

GitHub Actions (`.github/workflows/`) gates every PR to `main` and every push
to `main` with three parallel jobs: `test + typecheck + build` (uploads `dist/`
as an artifact), the Playwright production Pages-path smoke (`npm run test:e2e`),
and `secret + private-file scan` (gitleaks over full git history, pinned binary,
plus `tools/check-private-files.mjs` — locally: `npm run check:private`). The
Playwright job validates the static build under `/ff-land-plan/` and uploads its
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

Caveats:

- No linter configured; `npm run typecheck` is the gate. TS strict +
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
  `src/lib/store.ts` + real Open-Meteo weather in `src/lib/weather.ts`). Set
  `VITE_API_BASE_URL` (see `.env.example`) to swap in the typed fetch client
  `src/lib/restApi.ts` — no page changes. The `Api` interface (in
  `localApi.ts`) mirrors the README endpoint contract; keep all three in sync.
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
   directional sun + moon fill (engine adds ambient only — never add a second
   sun). Time-of-day/date-scrub test hooks: `?ffview=world&fftime=<0..1>&ffdebug=1`
   placed BEFORE the hash (`/?params#/farms/1/map`) — params inside the hash
   fragment break wouter matching. Seed ships farms 1–9 (`src/data/seed.ts`;
   8 = hoophouse, 9 = warehouse), but a browser with an older localStorage
   store may lack the newer ones.
3. **Creative asset library** (`src/creative/`): 170+ deterministic voxel
   builders across five registries — terrain (14 tiles), crops (17
   archetypes × 6 growth stages covering ALL catalog crops via
   `crops/map.ts`), structures (33), creatures/tools/atmosphere (20),
   environments (9 indoor-farm dioramas + the parametric surface-shell kit;
   the former `environments/shells.ts` / `interior.ts` monoliths are split
   per-piece under `environments/shells/{spec,glasshouse,tunnels,enclosed,
   industrial}.ts`, `environments/interior/{benches,racks,tanks,climate,
   ground}.ts` and `environments/scenes/*.ts`, behind API-stable barrels
   `shells/index.ts` + `interior/index.ts` — consumed by `src/three/shell.ts`
   and `structures/envEquipment.ts`; makers build the requested footprint
   from `ShellSpec {widthM, depthM, heightM?}`, and the adapter caches one
   shell keyed `archetype|widthM|depthM|heightKey` where `heightKey` comes
   from the saved `layout.usableHeightM`). Built on
   `src/creative/voxel.ts` (palette, baked face shading, seeded PRNG — same
   seed ⇒ identical rebuilds; NEVER use `Math.random` there). Consumed by thin
   adapters: `src/three/plants.ts` (InstancedMesh per crop+stage,
   `makeCropFor(name, stage)`), `ground.ts` (tile builders by ground slug),
   `structures.ts` (one instance per contiguous region at size derived from
   `assetLibrary` records; linear items per-cell), `shell.ts` (per-archetype
   enclosure shells, module-cached by `archetype|widthM|depthM|heightKey`),
   `animals.ts`
   (coop→hens+rooster, beehive→bees, pond→ducks, barn→cow+pig+sheep, planted
   cells→butterflies), `dressing.ts` (tool props near sheds/taps/bed edges).
   One voxel = 10 cm world scale. Preview surface: `showcase.html`
   (`#lane=a|b|c|d|e|u`, `only=id`, `mode=sheet|big`, `view=plan` — lane `u`
   renders every environment shell/equipment maker as an isolated unit cell
   for craft review). Plan surfaces are
   `outdoor | greenhouse | hoophouse | tent | indoor | warehouse`
   (`PlanSurface`, per-canvas via Settings drawer); enclosed surfaces swap
   shell/floor/ambient and shelter the sim (see `quality/MISSION-ENVIRONMENTS.md`
   + `quality/RESEARCH-CEA-ENVIRONMENTS.md`).
   Environment readiness (2026-11-11): equipment mounts carry explicit
   `elevationM` (`ENV_MOUNT_DEFAULT_ELEVATION_M` in `three/structures.ts`),
   racks render real saved level elevations and pin scaleY, and
   `src/lib/environmentPhysics.ts` exports the pure
   `auditEnvironmentGeometry(environment)` check (shown as "Layout readiness"
   in the Growing systems panel) for footprint bounds, space overlap, instance
   collisions, mount resolution, level clearance vs `usableHeightM` and access
   records. Run it after moving spaces, targets, levels or equipment. Shell
   access openings are still authored per maker, not derived from saved
   `layout.access`.
   Interior-first navigation (2026-11-11): `src/three/cameraFrame.ts` decides
   between the exterior dollhouse fit and an `interiorFrame` (stand inside at
   `interiorEyeHeightM`, look down the long axis) for the enclosed surfaces,
   and supplies matching `cameraLimits` (5 cm near plane) and `interiorBounds`
   (navigation rectangle + ceiling). `World3D` consumes that through
   `resolveWorldFraming` / `worldNavBounds` (re-applied only when the framing
   identity key changes) and `three/flight.ts` exposes `fly` and an eye-height
   `walk` mode, both clamped to the interior rect and floor/ceiling band.
   `three/ground.ts` bakes each tile with `cullVoxelFaces` (drops faces hidden
   inside a tile; `floorOnly` also drops the interior floors' below-grade
   skirt) because the ground layer is ~95% of a world's triangles — 3.4-3.9×
   fewer after the cull. That cull assumes no camera ever gets below a room's
   floor plane (polar <= 88 deg, fly clamped to the interior band); revisit it
   before adding free-look below grade.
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
GDD approximation. Observation assimilation and scorecards exist with model-
specific limits. Consult `model-inputs.ts` and tests for supported combinations.
Never change existing versioned replay behavior in place: introduce a new
version and regression-test old persisted runs before changing climate physics.
The dehumidifier exchange calculation remains a known limitation that still
needs a versioned replacement. Generic CSV observations are supported; vendor
polling and a Growlink adapter are not implemented.

Layout invariants of PlotDesigner (don't regress): page root `xl:h-full` flex
column; canvas card `flex min-h-0 flex-col` absorbing toolbar wrap; below xl
canvas is `h-[60dvh]` with panels on page scroll; canvas sizing effect keyed on
`isLoading`.

## Flagship environments craft overhaul (IN PROGRESS — read before touching Lane E)

An 8-round builder↔critic program overhauled every environment piece toward
a flagship voxel-craft bar. **Start here, in this order:**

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

**Where to resume:** the 5 REVISE unit pieces are CLOSED (R9-R16, 21/21
PASS — see the "State of record" in `MISSION-ENVIRONMENTS-CRAFT.md`). Next:
**wave 2** — scene-level composition passes over the composed dioramas
(`environments/scenes/{protected,enclosed,industrial}.ts`), which are
untouched by the program so far. Loop mechanics:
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

- `HANDOFF.md` — current status, code map, traps, verification gates.
- `README.md` — REST endpoint contract + backend swap instructions.
- `SPEC.md` — product spec/scope (Amendments section binding for the designer).
- `quality/SPEC-*.md` + `quality/MISSION-*.md` — specs, mission contracts
  and verification logs (e.g. `MISSION-ENVIRONMENTS.md`,
  `MISSION-ENVIRONMENTS-CRAFT.md`, `SPEC-SIM-ECOSYSTEM.md`,
  `SPEC-GROWTH-VISUAL.md`).
- `quality/ASSETS.md` + `quality/QUALITY_BAR.md` — asset inventory and the
  builder↔critic quality bar ("best Minecraft farm build" standard).
- `implementation-notes.md` — incremental decisions ledger; keep appending.
- `ROADMAP.md` — current priorities and open gaps beyond this milestone log.
