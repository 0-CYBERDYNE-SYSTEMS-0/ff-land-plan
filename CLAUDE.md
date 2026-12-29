# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with
code in this repository. Refreshed for `0.1.0-beta.1` against `origin/main` `26e9a79`. See
[`AGENTS.md`](AGENTS.md), [`HANDOFF.md`](HANDOFF.md), and
[`DESIGN.md`](DESIGN.md) for architecture, checkpoint and visual guidance.

## Project

FarmFriend is a React 19 + TypeScript + Vite local-first farm planner with
2D Blueprint, photoreal Three.js 3D worlds and deterministic simulations. The
separate `src/creative/` library powers the voxel showcase. The directory is
`ff-land-plan`; the package name is `ff-voxel-twin`.

There are 19 world archetypes, 21 demo farms (1–9 and 101–112), 70 crops plus
10 reference-only cultivars, 56 assets, 22 templates and 28 hardware archetypes.
Ordinary new runs use `crop-model-v1` and optionally `environment-v1` for one
selected world; they are estimates, with no measured-trial accuracy claim or
live hardware connection. `public/art/` holds botanical illustrations; PR #118
introduced the cream atelier palette, stepped monogram and `DESIGN.md`.

Five browser stores: localStorage `ff-pro:v1` and `ff-pro:ui-layout:v1`;
IndexedDB `ff-pro-data` v4, `ff-pro-media` v1 and `ff-pro-terrain` v1. JSON
backups exclude media and the refetchable terrain cache. Optional lookups contact
public providers. `src/server/` is experimental, unauthenticated and bound to
localhost by default; `FF_WEBHOOK_TOKEN` guards webhook/NDVI routes only.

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

Caveats:

- No Biome/ESLint linter or `npm run lint` script is configured; `npm run typecheck` is the gate. TS strict +
  `noUnusedLocals`/`noUnusedParameters`: an unused import fails the build.
- `npm test` runs the Vitest unit suite (143 files / 976 tests at the
  `26e9a79` checkpoint); `npm run test:e2e` runs 19 Playwright specs in 3 files. Verification = tests + typecheck +
  build; use the headless screenshot harness for UI smoke checks:
  `node tools/appshot.mjs "<url>" <out.png>
  [WxH] [--gate] [--expect "<text>"] [--vt <ms>]` (~40 s/shot; Chrome killed
  on timeout BY DESIGN — trust GATE/EXPECT lines, not exit codes; scratch PNGs
  in `$TMPDIR/<dir>/`, create dirs first). `--gate` fails on console errors
  caught by the DEV-only boot probe (`src/dev/bootProbe.ts`); always pair it
  with `--expect` (CI uses `"25 cm cells"`) so a NotFound page can't pass.
  Showcase pages have no boot probe — assert `--expect "showcase-ready"`.
  With no Chrome bundle installed, point `FF_CHROME_BIN` at Playwright's
  `chrome-headless-shell`, and pass `--vt <ms>` on SPA routes: with `--vt 0`
  several routes serialize the DOM before boot, so `--expect` fails on a page
  that renders fine.

## CI

`.github/workflows/ci.yml` runs on every PR/push to `main`: tests+typecheck+build
the Playwright production Pages-path smoke, and gitleaks +
`check-private-files.mjs`. Run appshot locally for additional route checks. `guard-main.yml` turns red for any non-merge commit on
`main` without a PR — land ALL changes via PRs. `v*` tags trigger
`release.yml`.

## Architecture

**Many frontends, one backend.** `PlanState` (sparse `{ground:{'x,y':slug},
planting:{'x,y':cropId}}`) plus two seams serve every view:

- **Data seam** — `src/lib/api.ts` exports `apiFetch: Api`. Default:
  local-first (`localApi.ts`: localStorage store via `store.ts` + real
  Open-Meteo weather). Set `VITE_API_BASE_URL` to swap in `restApi.ts`; no
  page changes. Keep the `Api` interface, localApi, restApi and the README
  endpoint list in sync.
- **Mutation seam** — `usePlanEditor.ts` owns ALL plan editing (undo
  snapshots, 600 ms autosave, tools, zoom API). Never fork it or write
  `planRef.current` outside its snapshot paths.

Frontends:

1. **Blueprint** (2D editor): Select(V)/Brush(B)/Rect(R)/Asset(A)/Erase(E)/
   Pick(I)/Fill(G)/Line(L), ghost previews, Spacing + Companions overlays,
   layer toggles, zoom cluster, starter templates (`src/data/templates.ts`;
   crop NAMES resolved at apply time; custom ids ≥1000 never renumbered).
   **Law:** `drawPlan` feeds canvas + PNG export + 3D ground tiles — new
   visual layers (incl. the `simMoisture`/`simStress`/`simReady` overlays)
   must be opt-in `RenderOptions` flags defaulting OFF.
2. **World3D** (vanilla three.js island, lazy-loaded): mount-once init effect
   (`[sceneReady, farmId]` deps; refs or the `planVersion` effect elsewhere);
   sky.ts owns THE single sun; live weather reaches rAF via a ref. `Tab` toggles
   3D Edit Studio and `X` toggles X-Ray. Test hooks
   BEFORE the hash: `/?ffview=world&fftime=<0..1>&ffdebug=1#/farms/1/map`.
3. **Creative library** (`src/creative/`): 170+ deterministic voxel builders
   in five registries (terrain / crops×6 stages / structures /
   creatures+tools / environments — the shell/interior monoliths are split
   per-piece under `environments/shells/`, `interior/`, `scenes/` behind
   API-stable barrels), used by the voxel showcase. Runtime `World3D` uses
   photoreal `src/three/real*.ts` modules. Seeded PRNG only —
   never `Math.random`. One voxel = 10 cm. Preview:
   `showcase.html#lane=a|b|c|d|e|u` (`only=id`, `mode=sheet|big`, `view=plan`
   — lane `u` renders environment pieces as isolated unit cells).
4. **Ops views**: Dashboard/Calendar/Weather/Simulations/Monitoring.

**Sim engine** (`src/lib/sim/`, spec `quality/SPEC-SIM-ECOSYSTEM.md`): pure
daily-tick reducer (`createRun` / `stepDay` / `simulateRun`); replay is the
storage, so every outcome must be a function of (config, envSeries) — no
`Math.random`, keyed draws via `rng.ts`. `sim/view.ts` is the projection seam
to 2D/3D. `simLegacy.ts` still feeds the old simulations list.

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

**Plan surfaces**: `outdoor | greenhouse | hoophouse | tent | indoor |
warehouse` (`PlanSurface`, per canvas via Settings drawer). Enclosed surfaces
swap shell/floor/ambient and shelter the sim — see
`quality/MISSION-ENVIRONMENTS.md`.

**Environment readiness**: archetypes drive shells, spaces and equipment through
`src/three/{shell,structures,plants}.ts`. Shell makers take an additive
`ShellSpec.heightM`, and `src/three/shell.ts` caches one shell keyed
`archetype|widthM|depthM|heightKey` where `heightKey` comes from the saved
`layout.usableHeightM`; an absent height keeps the old defaults. Environment
mounts carry an explicit `elevationM` (`ENV_MOUNT_DEFAULT_ELEVATION_M`), racks
render their real saved level elevations, and `SUPPORT_ELEVATIONS_M` pins the
support ladders. The pure `auditEnvironmentGeometry` in
`src/lib/environmentPhysics.ts` is the readiness check (surfaced as "Layout
readiness" in the Growing systems panel): run it after moving a growing space,
target, level, mount or access record. Shells own no lights — glow reads are
unlit `MeshBasicMaterial`. Access openings are still authored per maker, not
derived from saved `layout.access`.

Layout invariants of PlotDesigner (don't regress): `xl:h-full` flex column;
canvas card absorbs toolbar wrap; below-xl `h-[60dvh]` + page scroll;
sizing effect keyed on `isLoading`.

## Traps that will bite you

1. Open-Meteo soil/UV are hourly-only (`weather.ts` handles it — don't
   "simplify" into `current=`).
2. QueryClient defaults: `staleTime: Infinity` + URL-joining default queryFn —
   pass explicit `queryFn`s; override staleTime for weather queries.
3. Soil moisture m³/m³ → % via ×200 in `weather.ts`.
4. Keep `renderPlan.ts` free of remote `drawImage` (export taint).
5. Custom crop ids start at 1000; plans persist ids in localStorage.
6. World3D uses vanilla three.js; preserve its existing lifecycle and adapters.
7. Query params go BEFORE the hash; params inside the hash break wouter
   (NotFound). Seed ships farms 1–9 and 101–112 (`src/data/seed.ts`; 8 = hoophouse,
   9 = warehouse), but an older localStorage store may lack newer farms.
8. Continuously rendering pages (World3D, sim runs) never quiesce under
   virtual time; appshot falls back to its Chrome `--timeout` (25 s with
   `--vt`, `--vt 0` = real-time dump, override via `FF_SHOT_TIMEOUT_MS`).
   DEV `?ffvis2d=drought|baseline[&ffvis2dDay=N]` loads a real sim run into
   the Blueprint for headless gates.
9. Environment geometry has a pure audit: `auditEnvironmentGeometry`
   (`src/lib/environmentPhysics.ts`, panel "Layout readiness") — run it after
   moving a growing space, level, mount or access record. Shell height comes
   from saved `layout.usableHeightM`, and `three/shell.ts` caches one shell
   keyed `archetype|widthM|depthM|heightKey`.

## Flagship environments craft overhaul (complete)

Lane E went through an 8-round builder↔critic craft program. **Read
`quality/MISSION-ENVIRONMENTS-CRAFT.md` first** (rubric, per-piece file
ownership, loop protocol, binding lessons — e.g. emissives < 1 voxel or
occluded by their own hardware produce zero visible pixels: pixel-verify
every light claim at 1x). Then `quality/QUALITY_BAR.md` +
`quality/MISSION-ENVIRONMENTS.md`. Evidence + defect lists:
`artifacts/env-craft/` (gitignored; curated subset tracked — force-add new
evidence). **All 21 unit pieces now PASS** (the 5 REVISE pieces closed in
rounds R9-R16; verdicts + closing renders in `artifacts/env-craft/rounds/
r9-close5/` … `r15-close5/`). **Wave 2 is complete** — scene-level composition passes landed in `eb58f9b`. Loop mechanics (dev server
:5173, appshot incantation, FF_CHROME_BIN, orchestrator-commits) are in the
"Flagship environments craft overhaul" section of `AGENTS.md`.

## Related docs

`HANDOFF.md` (status/code map/traps) · `README.md` (endpoints + backend swap)
· `SPEC.md` · `quality/SPEC-*.md` + `quality/MISSION-*.md` (incl.
`MISSION-ENVIRONMENTS-CRAFT.md` — craft program contract) ·
`quality/ASSETS.md` · `quality/QUALITY_BAR.md` ·
`implementation-notes.md` (decisions ledger — keep appending) ·
`ROADMAP.md` (priorities and open gaps).
