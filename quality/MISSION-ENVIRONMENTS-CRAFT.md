# MISSION-ENVIRONMENTS-CRAFT.md — Flagship craft overhaul for the environments lane

Status: 8 review rounds complete, 16 of 21 judged pieces hold PASS
(2026-11-21). Branch `feat/env-flagship-craft`. Companion to `QUALITY_BAR.md`
(general contract) and `MISSION-ENVIRONMENTS.md` (functional contract). This
file owns the **visual craft bar, the piece decomposition, and the
builder↔critic loop protocol** for the flagship overhaul of Lane E.

## State of record (after CRIT-R8-CLOSING)

**PASS (16):** container shell, warehouse shell, hoophouse, glasshouse,
dehumidifier, fabric pot pair, fish tank, dosing barrels, storage tank, CO2
tank, swirl filter, wire shelf, flood table, NFT bench, rack row (warm),
rack row (pink).

**REVISE (5, narrowing):** bench, DWC raft, tent shell, indoor room shell,
cold frame — each carries round-over-round verified improvement and a short,
named defect list in `artifacts/env-craft/critic-shots/CRIT-R8-CLOSING/`.

**Hard-won loop lessons (binding for any future round):**
1. Emissive voxels smaller than ~1 voxel or occluded by their own hardware
   produce zero visible pixels — every light claim must be pixel-verified at
   1x (count saturated-hue pixels in the asset bbox, background excluded)
   before submission. The `glowMesh` unlit material is the only way to read
   full vertex brightness; Lambert face-shading caps any cube geometry below
   the page backdrop on side faces.
2. Hue contrast carries light events where luminance cannot (amber sun-catch
   on glass reads by warmth against cool panes, not by brightness).
3. Glowing geometry must paint something (pools/tints on adjacent surfaces)
   — "glow that paints nothing" was the top-line failure of rounds 4-7.
4. Bounded loops only (an unbounded y-walk OOM'd the suite once); every block
   center clamped so center ± s/2 stays inside footprint + 0.45 voxels at all
   tested sizes (0.5×0.5 … 60×30).

## Loop log

- **R1** (9 fresh critics): PASS ×4 (container, dehumidifier, fish tank,
  dosing barrels); 15 REVISE with named defects.
- **R2** (builders re-dispatched): OOM + footprint overflows rescued
  (computed-count fills, size-aware clamps).
- **R3**: coldframe leak fixes verified; new hinge-legibility defects.
- **R4**: LED root causes fixed (proud fixtures, value-lifting pools);
  pixel-diff discipline introduced after a claimed fix measured 0 changed px.
- **R5**: glasshouse PASS (pane-tint no-op root cause found — `paneMesh`
  lacked `vertexColors`, worked around per-piece with `tintedPaneMesh`);
  storage/CO2 PASS; hoophouse PASS (film rebuilt as continuous pane sheet).
- **R6**: emissive pattern overhaul — all point glows rebuilt as ≥1-voxel
  lit plates/masts with pixel measurement per piece.
- **R7**: fixture silhouettes, dressing rows, harvest-wave zoning; 4 more
  PASS (flood, NFT, both racks).
- **R8 (closing)**: under-plate/mast-plate/tide/roof-panel/flush-streak
  fixes; bench warm px 42→121, DWC green px 123→354; tent roof closed.

Wave 2 (scene-level composition passes over the composed dioramas in
`scenes/`) is the next milestone and has not started.

## Goal

Every growing environment — the 9 lane-E dioramas, the 7 parametric shells,
the 16 interior equipment makers and the ground dressing — must read as a
flagship, master-crafted stylized voxel environment: on par with high-end
Minecraft shader showcase builds, Teardown / Cube World voxel artistry, and
Valheim's atmospheric lighting and handcrafted structural charm. Not
"correct" — **craft**.

## Benchmark (what "flagship" means here)

Judge every piece blind against this written spec (no builder summaries):

1. **Player-scale readability** — a 2 m human silhouette would fit and move
   believably: doors ≥ 2 m, bench tops 0.8–0.95 m, aisles 0.6–1.2 m by
   archetype, hardware reachable. Nothing reads as furniture for giants or
   dolls. (Test bands are pinned in `registry.test.ts` / `shells.test.ts` —
   the audit and the tests must agree.)
2. **Functional silhouette** — squint test at the showcase cell AND in plan
   view: the piece is identifiable from outline alone (ISO container, A-frame
   greenhouse, quonset hoop, rack canyon, flood table, fish tank…).
3. **Zero floaters / zero z-fighting** — every cube kisses or grounds; no
   coplanar faces shimmering; skirts reach grade; nothing hovers.
4. **Intentional voxel resolution** — chunky macro-shapes stay chunky; fine
   detail (handles, hinges, gauges, seams) is sparingly sub-voxel and only
   where meaning lives. No mismatched micro-noise on macro forms, no
   accidentally smooth silhouettes.
5. **Cohesive palette** — ≤ ~4 base hues per piece + deliberate accents from
   `PALETTE`; earthy Minecraft mid-tones; accents only where meaning lives
   (LED glow, ripe fruit, safety tape, valve wheels). Deterministic dither,
   never noise.
6. **Atmospheric light** — warm emissives (grow LEDs, screens, indicator
   lamps) contrast against moody ambient shadow; glow pools color nearby
   surfaces via baked vertex tints (NO scene lights — sky.ts owns THE light);
   every scene has a mood, not studio flatness.
7. **Architectural depth** — real construction logic: frames, trims, seams,
   weathering, wear paths, layering (base course / field / cap). No lazy
   primitive blockouts, no sterile untextured slabs.
8. **The wow clause** — the critic must genuinely want to keep looking.
   "Correct but boring" = REVISE.

## Piece decomposition + ownership (one builder owns one file)

Runtime API barrels (`shells/index.ts`, `interior/index.ts`,
`registry.ts` → `scenes/*`) must keep their exported names/signatures —
`three/shell.ts`, `structures/envEquipment.ts` and both test files consume
them. `kit.ts` is frozen during the fan-out (define new tones locally in the
piece file, module-scope, PALETTE-derived).

| Piece | File | Judgeable cells (`showcase.html#…`) |
|---|---|---|
| Greenhouse shell | `shells/glasshouse.ts` | `unit-shell-greenhouse` |
| Hoophouse + cold frame shells | `shells/tunnels.ts` | `unit-shell-hoophouse`, `unit-shell-coldframe` |
| Tent + indoor shells | `shells/enclosed.ts` | `unit-shell-tent`, `unit-shell-indoor` |
| Warehouse + container shells | `shells/industrial.ts` | `unit-shell-warehouse`, `unit-shell-container` |
| Growing surfaces (bench, flood, NFT, DWC) | `interior/benches.ts` | `unit-bench`, `unit-flood-table`, `unit-nft-bench`, `unit-dwc-raft` |
| Racks + shelves | `interior/racks.ts` | `unit-rack-row`, `unit-rack-row-pink`, `unit-wire-shelf` |
| Vessels (tanks, drums, CO2) | `interior/tanks.ts` | `unit-fish-tank`, `unit-swirl-filter`, `unit-dosing-barrels`, `unit-storage-tank`, `unit-co2-tank` |
| Climate + utility (duct, dehumidifier, controller, pots) | `interior/climate.ts` | `unit-duct-run`, `unit-dehumidifier`, `unit-controller-panel`, `unit-fabric-pot` |
| Ground dressing (floor plates, tape) | `interior/ground.ts` | `unit-floor-styles`, `unit-tape-lines` |
| Protected scenes (greenhouse, aquaponics, NFT gully) | `scenes/protected.ts` | `env-greenhouse`, `env-aquaponics`, `env-nft-gully` |
| Enclosed scenes (tent, room, shelf corner) | `scenes/enclosed.ts` | `env-grow-tent`, `env-grow-room`, `env-grow-shelf` |
| Industrial scenes (hoophouse, warehouse, container farm) | `scenes/industrial.ts` | `env-hoophouse`, `env-warehouse`, `env-container-farm` |

## Loop protocol (per piece)

1. **Builder** (owns the file): reads the brief + baseline render, overhauls
   geometry/props/light, self-verifies objectively (`npm run typecheck`,
   pinned vitest files, non-blank render) and renders its own piece cells.
   Builders never grade their own craft — quality verdicts come only from
   critics.
2. **Render** (the only evidence):
   `node tools/appshot.mjs "http://localhost:5173/showcase.html#lane=u&only=<unit-id>&mode=big&spin=0[&view=plan]" <out.png> 1440x548 --expect "showcase-ready 1" --vt 9000`
   (lane `e` + `env-*` ids for composed dioramas). Renders live outside git.
3. **Critic** (fresh context every round, never the builder): Reads the PNGs
   (oblique + plan), grades every rubric axis per piece, compares against the
   benchmark, returns per-piece **PASS (wowed)** or **REVISE** with numbered,
   specific visual defects + concrete fix directions. Critics may shoot their
   own extra angles.
4. **REVISE** → builder resumes with the defect list → re-render → NEW fresh
   critic. Loop until PASS. Cross-file root causes route through the
   orchestrator (no builder edits another's file).

## Hard constraints (all builders)

- Determinism: seeded `rng` only, `same seed ⇒ identical rebuilds`, no
  `Math.random` anywhere; `tick` omitted for static scenes.
- No scene lights; emissives are unlit basic-material vertex colors.
- Footprints: every diorama stays inside its shell footprint + 0.15 m;
  ergonomics bands pinned by tests (warehouse aisles 0.9–1.2 m, container
  aisle 0.6–0.8 m, grow-room aisle ≥ 0.5 m) — keep them green.
- Vertex budget: shells < 1.2 M verts even at 60×30 m (scale blocks on big
  planes); dioramas ~≤ 25k voxels.
- 1 voxel = 10 cm; ground plane y = 0; fresh meshes per call (dispose-safe).
- `npm run typecheck` + `npx vitest run src/creative/environments` must pass
  before handing renders to a critic.

## Verification gates (close-out)

1. `npm run typecheck` && `npm test` (full suite) && `npm run build`.
2. appshot `--expect "showcase-ready 9"` sheet + all 9 `env-*` big cells
   gate-clean; unit cells render non-blank.
3. Final blind critic pass per diorama after integration.
