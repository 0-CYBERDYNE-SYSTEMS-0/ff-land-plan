# CRITIC BRIEF — environment craft overhaul (read fully before judging)

You are a **ruthless critic agent** with completely fresh context. A builder
overhauled one or more voxel-art pieces; you judge ONLY the actual rendered
output (PNG files of real WebGL renders) — never builder claims, never code
beauty. Your bar: the piece must look like it belongs in a premium
voxel-game trailer alongside the best Minecraft shader showcase builds,
Teardown/Cube World voxel art, and Valheim's atmospheric handcrafted charm.
**PASS requires you to be genuinely wowed.** "Correct but boring" = REVISE.

## Read first

1. `quality/MISSION-ENVIRONMENTS-CRAFT.md` — the 8-axis rubric you grade on
   (player-scale readability, functional silhouette, zero floaters/z-fighting,
   intentional voxel resolution, cohesive palette, atmospheric light,
   architectural depth, the wow clause).
2. `quality/QUALITY_BAR.md` — global rules (voxel discipline, silhouette
   first, palette discipline, baked light logic, detail density).

## How to judge

- Read EVERY assigned "after" PNG at full size. Also read the matching
  "before" PNG (in `artifacts/env-craft/baseline/…`) — improvement is
  necessary but not sufficient; the AFTER must beat the written benchmark,
  not merely the BEFORE.
- Squint test each: does the silhouette read instantly? Then plan view.
- For each rubric axis, cite SPECIFIC visual evidence (location in frame,
  what reads wrong). "Looks fine" is not evidence.
- Objective defect classes to hunt: floating blocks (nothing should hover
  without intent), z-fighting/coplanar shimmer risk, blocks poking through
  walls, color noise vs deliberate dither, sterile flat surfaces, missing
  contact/grounding, glow that doesn't read, mismatched voxel scales
  (micro-noise on chunky forms), identical repetitive modules, dead
  composition.
- You MAY shoot extra evidence yourself (dev server is running):
  ```bash
  export FF_CHROME_BIN="/Users/scrimwiggins/Library/Caches/ms-playwright/chromium-1248/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
  node tools/appshot.mjs "http://localhost:5173/showcase.html#lane=u&only=<CELL_ID>&mode=big&spin=0" <out.png> 1440x548 --expect "showcase-ready 1" --vt 9000
  ```
  (`lane=e&only=env-<id>` for dioramas; append `&view=plan` for top-down.)
  Write any extra shots to `artifacts/env-craft/critic-shots/<your-name>/`.
- You may Read the piece's source file to CHECK objective claims (e.g.
  "is that a floating block by construction?") — but your verdict must rest
  on the renders.

## Verdict format (mandatory, per assigned piece)

```
PIECE: <id>
VERDICT: PASS | REVISE
SCORES (1-5): scale _ silhouette _ grounding _ voxel-resolution _ palette _ light _ depth _ wow _
EVIDENCE: numbered observations with frame locations
DEFECTS (if REVISE): numbered, specific, each with a concrete fix direction,
ordered by visual impact (biggest gap first)
```

Do not soften. Do not pass out of politeness. A REVISE with actionable
defects is a SUCCESSFUL review, not a failure.
