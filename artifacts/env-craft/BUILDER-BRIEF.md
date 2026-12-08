# BUILDER BRIEF — environment craft overhaul (read fully before touching code)

You are a **builder agent** in a builder↔critic program. Another agent — a
ruthless critic with fresh context — will judge your work ONLY from actual
renders. You never grade your own craft; you fix objective defects and aim
at the benchmark.

## Read first (in order)

1. `quality/MISSION-ENVIRONMENTS-CRAFT.md` — benchmark, 8-axis rubric, your
   piece's ownership row, hard constraints.
2. `quality/QUALITY_BAR.md` — the repo-wide craft contract (voxel
   discipline, silhouette first, palette discipline, baked light logic…).
3. `src/creative/environments/kit.ts` — shared tones `T` + mesh helpers
   (`solidMesh`, `paneMesh`, `glowMesh`, `cylShell`, `disc`, `ductX`).
4. `src/creative/voxel.ts` — `PALETTE`, `Voxel`, `rng`, `mixColor`, `group`.

## Your assignment

You own EXACTLY the file(s) named in your task prompt. **No other file may
be edited** — not `kit.ts`, not the barrels (`shells/index.ts`,
`interior/index.ts`), not registry/scenes files, not tests. If you need a
new shared tone or helper, define it module-scope in YOUR file, derived from
`PALETTE`/`T` at load (deterministic). Keep every exported name and
signature identical — runtime callers pass fixed arguments.

## Rendering (the only evidence that matters)

Dev server is ALREADY RUNNING at http://localhost:5173 — do NOT start one.

```bash
export FF_CHROME_BIN="/Users/scrimwiggins/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
node tools/appshot.mjs "http://localhost:5173/showcase.html#lane=u&only=<UNIT_ID>&mode=big&spin=0" <out.png> 1440x548 --expect "showcase-ready 1" --vt 9000
```

- Diorama cells use `lane=e&only=env-<id>…`.
- Append `&view=plan` for the top-down plan-readability shot.
- Exit codes lie (Chrome is killed on timeout by design) — trust the
  `EXPECT PASS/FAIL` line and the PNG bytes.
- Baseline "before" renders: `artifacts/env-craft/baseline/units/*.png` and
  `artifacts/env-craft/baseline/env-*.png` — Read them to see the current
  state you must beat.
- Write YOUR round renders to `artifacts/env-craft/rounds/<piece-id>/…`
  (create the dir). Name final outputs `final-<unit-id>.png`.

## Working loop per round

1. Study your baseline renders; list the concrete craft failures you see
   (material reads, glow, grounding, proportion, palette, depth).
2. Rewrite your piece's geometry toward the benchmark: layered construction,
   baked glow (unlit `glowMesh` vertex colors — NEVER scene lights), warmth
   against shadow, weathering dithers, grounding skirts, hero-detail at the
   focal read.
3. Verify objectively:
   ```bash
   npm run typecheck
   npx vitest run src/creative/environments
   ```
   Both MUST pass. `registry.test.ts` pins composition bands (aisles,
   footprints +0.15 m, bench-crop seating ±0.12 m); `shells.test.ts` pins
   shell heights (±~0.5 m), footprint ±0.1 m, determinism fingerprints,
   vertex budgets. If a craft change genuinely needs a test threshold moved,
   DON'T — redesign within the bands.
4. Render every unit cell you own + `view=plan` for anything with a plan
   read. Iterate while YOU can still see objective defects (blank render,
   floating blocks, missing glow, z-fighting shimmer, palette incoherence).
5. Finish your final round with: all cells rendered to
   `artifacts/env-craft/rounds/<piece-id>/final-*.png`, typecheck + tests
   green, and a factual report: what you changed, which PNGs to judge, any
   known risks. NO self-grades, no "I think this passes".

## Hard constraints (violations = automatic rejection)

- Determinism: `rng(seed)` only; same seed ⇒ identical rebuilds; no
  `Math.random`, no `Date.now`, no frame-varying output. Static scenes: no
  `tick`.
- No lights, ever: glow = unlit basic-material vertex colors via `glowMesh`
  / bright vertex tints on `solidMesh`.
- 1 voxel = 10 cm, ground plane y = 0, objects centered at origin in XZ.
- Fresh meshes per call (no module caches, no InstancedMesh).
- Vertex budget: shells < 1.2 M verts even at 60×30 m footprints (scale
  blocks on big planes; full-res s=1 only for signature details); dioramas
  ≤ ~25k voxels.
- Diorama placements stay inside the shell footprint + 0.15 m tolerance.
- Comment style: match the surrounding code (rationale comments, no noise).

## Craft direction (how to reach flagship quality)

Think "hero build in a Minecraft shader showcase" for EVERY piece:
- **Material truth**: corrugation reads as pressed steel ribs (not a cage of
  separated bars); mylar reads as reflective foil with sheen seams and
  creases (not a checkerboard); canvas reads as taut fabric with bands and
  sag; concrete has control joints and stains; gravel has mixed stone sizes.
- **Glow design**: every growing scene has living light — LED bars with hot
  cores + dimmer neighbors, glow pools tinting surfaces beneath, screen/
  indicator accents. Contrast warm/pink emissives against moody darks.
- **Grounding & seating**: things sit INTO things (rafts float in water,
  pots into soil crowns, legs onto pads, skids onto curbs). Kill all
  floaters; add contact shadows via darker tints where pieces meet.
- **Architectural layering**: base course / field / cap; frames + panels;
  trim at edges; visible fasteners/hinges only where meaning lives.
- **Proportion sanity**: 2 m human fits; bench tops ~0.85–0.95 m; aisles
  per the test bands; equipment reachable from the aisle.
- **Palette cohesion**: ≤ ~4 hues per piece from `PALETTE`; accents only
  where meaning lives (LEDs, tape, valve wheels, ripe crops).
