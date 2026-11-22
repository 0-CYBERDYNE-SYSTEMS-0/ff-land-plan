# CRIT-R9-VERDICT — closing review of the 5 REVISE unit pieces

Critic: fresh context, renders only. Evidence: `rounds/r9-close5/r9d-unit-bench.png`,
`r9b-unit-dwc-raft.png`, `r9d-unit-shell-tent.png`, `r9c-unit-shell-indoor.png`,
`r9c-unit-shell-coldframe.png` + matching `plan-unit-*.png`; before = `round8/unit-*.png`
and the `critic-shots/CRIT-R8-CLOSING/*` crops. Evidence freshness verified: fresh
re-renders shot by this critic (`critic-shots/CRIT-R9/fresh-unit-*.png`) are
**byte-identical** (md5) to the five provided current renders — the judged PNGs are the
exact current code state. Bar calibrated against already-PASSing unit cells re-shot for
this review (`critic-shots/CRIT-R9/cal-unit-rack-row.png`, `cal-unit-nft-bench.png`,
`cal-unit-shell-greenhouse.png`). Pixel counts per binding lesson 1 (saturated-hue pixels
in the asset bbox, background excluded).

**Tally: PASS 1 (bench), REVISE 4 (dwc-raft, tent, indoor, coldframe).**

---

PIECE: unit-bench (Cedar Bench 3.4 m)
VERDICT: PASS
SCORES (1-5): scale 5 silhouette 5 grounding 5 voxel-resolution 5 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. Silhouette reads instantly at 1x in both views: long low bench, thick top plate,
   end caps, shelf level, legs (`r9d-unit-bench.png` full frame; `plan-unit-bench.png`).
   Squint test passes — it is a potting bench, not a slab.
2. Head-boards (R8 defect) FIXED: the dark walnut caps now wrap the ends of the top
   slab as integrated end rails (left cap crop `critic-shots/CRIT-R9/r9-bench-leftcap-6x.png`
   shows cap wrapping over the top face and down the end, fused to the top run), no
   longer loose dark items sitting near the ends. Compare `CRIT-R8-CLOSING/bench-left-item-6x.png`.
3. Lamp (R8 defect) FIXED: the lamp is now a coherent object — amber body, dark head,
   sitting on the middle shelf at the right end (`r9-bench-lamp-6x.png`), no broken
   arm, no floating head. Pixel check: 431 saturated-amber px in the asset bbox — the
   lamp clearly registers.
4. Glow paints something (lesson 3): the amber wash tints the shelf planks around the
   lamp and the leg column (`r9-bench-rightend-3x.png`), and from plan the lamp reads
   as a bright pool on the bench (`r9-bench-plan-right-5x.png`). The R8 "paper scrap"
   under-plate reading is gone — the pale area right of the lamp now connects visually
   to the lamp wash. Weakness: the wash is faint (only 45 px pass a strict warm-cream
   threshold) and the top plate's underside barely catches it — a polish item, not a
   defect driver.
5. Construction logic is real: plank seams and deterministic tone dither on the top
   field, leg-to-top bracket blocks (`r9-bench-leftcap-6x.png`), middle shelf let into
   legs, lower rail. Props carry meaning: seedling trays (green specks), terracotta
   pots with rims, dark hose coil, all grounded on the shelf plane.
6. Plan view clean: props read as distinct items, lamp pool reads, no stray floating
   marks on the top field (`plan-unit-bench.png`).
POLISH (non-blocking):
- One 1-voxel pale-yellow cube sits alone on the middle shelf under the lamp's left
  edge (`r9-bench-underplate-6x.png`, left third) — it reads as a stray lump (soap? a
  dropped knob). Either give it context (tuck it into a tray/pot cluster) or remove it.
- Deepen the lamp wash 20-30% so the top-plate underside visibly catches amber.

---

PIECE: unit-dwc-raft (DWC Raft Pond)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 3 voxel-resolution 4 palette 3 light 2 depth 3 wow 3
EVIDENCE:
1. The pond body is genuinely good: gray block walls with coursing and a dark skirt
   reaching grade, two white raft boards with believable hole grids, lettuce clusters
   of varied size and tone, clear water channels at both ends, readable walk lane
   (`r9-dwc-full-2x.png`, `plan-unit-dwc-raft.png`). Oblique and plan silhouettes both
   read "raft system".
2. Indicator mast (R8 defect) NOT FIXED — still a lollipop. R8→R9b only moved it:
   R7 stood in the channel (`CRIT-R8-CLOSING/dwc-r7-mast-6x.png`), R8 stood in-channel
   with a bigger cap (`dwc-r8-mast-6x.png`), R9b is the same black stick + bright green
   1-voxel cap planted on the wall cap (`critic-shots/CRIT-R9/r9-dwc-mast-6x.png`).
   At squint distance it reads as a sapling/stick, not an instrument. Pixel check:
   only 82 bright-green px in the whole pond bbox — the mast cap is effectively the
   most saturated green in the scene, so the eye lands exactly on the thing that reads
   as a sprout.
3. Thermometer (R8 defect) NOT FIXED — consolidated, not legible. It is now a white
   2-voxel cluster with a red cap on the wall cap (`r9-dwc-mast-6x.png`); pixel check:
   7 red px. It reads as a red-capped mushroom / bait pile, not a gauge. In plan it is
   a red-and-white speck pair on the walk lane edge (`r9-dwc-plan-rightchannel-6x.png`)
   — the "scattered bait" reading survives in plan.
4. Aeration foam (R8 defect) PARTIAL. The white surface streaks on the water are new
   and good — they read as disturbance lines. But the foam itself is now light-blue
   1-voxel cube clusters standing IN the water at the channel heads
   (`r9-dwc-leftchannel-5x.png`, `r9-dwc-rightchannel-6x.png`) — same "dropped cubes"
   reading as R8's cream sugar cubes, recolored. Cubes standing in a flat water plane
   read as ice, not aeration.
5. Mast base grounding is ambiguous: the black post emerges from a seam between wall
   cap blocks (`r9-dwc-mast-6x.png`) with no dedicated mount block — reads planted-ish
   but not resolved.
DEFECTS (biggest visual impact first):
1. Mast anatomy: rebuild the indicator as an instrument, not a stick — a bracket arm
   off the wall cap into a 2-voxel indicator head with a hooded cap and a saturated
   emissive face (or a small 3-lamp indicator panel). It must survive the squint test
   as "hardware", not "sapling". Pixel-verify ≥1 voxel of saturated hue in the head.
2. Thermometer anatomy: mount a slim gauge on the mast post or wall — dark casing,
   pale face stripe, one red indicator column (or a dial plate with contrast ring).
   7 red px cannot carry the story; give the face ≥2 adjacent red voxels.
3. Foam semantics: delete the standing light-blue cube clusters; keep and extend the
   flush white surface streaks with deterministic dither falloff, and if bubbles are
   wanted, 1-2 half-voxel domes flush with the water plane near the outlet only.
4. Plant the mast post into a dedicated cap block so its base is unambiguous.

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 3 palette 4 light 2 depth 3 wow 2
EVIDENCE:
1. Roof stripes (R8 defect) FIXED: R8's black diagonal stripe patches across the roof
   (`CRIT-R8-CLOSING/tent-r8-top-3x.png`) are gone — R9d's roof field is a uniform
   tan/gray tile grid with dark tiles confined to the border row
   (`critic-shots/CRIT-R9/r9-tent-roof-3x.png`).
2. But the roof still reads as a quilt, not taut canvas: it is a per-voxel checker of
   alternately-toned 1-voxel tiles with light grout seams (`r9-tent-roof-3x.png`) —
   each tile reads as a stitched pad. Fabric-over-frame needs subtle intra-bay dither
   plus distinct rib lines every ~5 voxels; the current grid is a pane-roof idiom.
3. Light slit (R8 defect) FIXED as a floater: the warm strip now runs full height
   between the corner post and the wall panel, sill to eave
   (`r9-tent-slit-5x.png`; 287 warm px) — no longer a floating stick.
4. But the slit paints nothing (lesson 3 violation): the adjacent post and panel stay
   neutral dark (`r9-tent-slit-5x.png`) and no light enters the interior.
5. Interior (R8 defect) NOT FIXED — unchanged since R8: compare
   `CRIT-R8-CLOSING/tent-r8-interior-3x.png` with `critic-shots/CRIT-R9/r9-tent-interior-5x.png`.
   The visible interior floor is a sterile pale-gray slab with faint seams and sparse
   speckle; inner walls are flat dark; no warm pool from the slit, no tone gradient,
   no rib shadowing. The one light story in the piece leaks out of a corner and pays
   off nowhere.
6. Front face carries two tall featureless black vertical bands (`r9-tent-face-3x.png`,
   left half) — they read as holes/voids, not zipper doors: no pull, no seam line, no
   fabric edge. The right corner zipper rail (pale strip with dark teeth) is good
   detail and shows what these bands are missing.
DEFECTS (biggest visual impact first):
1. Interior flatness: bake a warm cream pool across the interior floor entering from
   the slit (vertex-tint, dither falloff), tint the interior wall bases nearest the
   slit, and give the interior floor subtle bay banding so it reads as a floor under
   a light leak, not a gray slab.
2. Slit payoff: add amber vertex tint to the two faces flanking the slit (post edge +
   panel edge) and a small spill wedge on the floor at the slit base.
3. Roof canvas reading: reduce per-tile tone alternation to subtle dither within 2-3
   voxel bays and add a distinct darker rib seam every ~5 voxels so the top reads as
   stretched fabric over a frame.
4. Front black bands: give them zipper anatomy (pull tab voxel, stitch line, slightly
   non-black fabric tone) or drop them.

---

PIECE: unit-shell-indoor (Indoor Room 4×4)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 4 voxel-resolution 3 palette 4 light 3 depth 3 wow 3
EVIDENCE:
1. Walk-lane tape (R8 defect) FIXED — genuinely good: R8's diagonal trail of discrete
   gold cubes (`CRIT-R8-CLOSING/indoor-r8-tape-8x.png`) is now two continuous, thin,
   flush tape lines with darker wear segments
   (`critic-shots/CRIT-R9/r9-indoor-tape-5x.png`; clean double line in
   `plan-unit-shell-indoor.png`). Reads as real safety marking.
2. Floor pools (R8 defect) NOT FIXED — reshaped, same reading. R8's rectangular mats
   (`CRIT-R8-CLOSING/indoor-r8-floor-3x.png`) are now ROUNDED cream blobs — but they
   are still raised relief geometry with shaded side faces sitting ON the floor
   (`critic-shots/CRIT-R9/r9-indoor-pools-right-8x.png`, `r9-indoor-pools-left-5x.png`).
   With side faces they read as objects (mats/clumps), exactly the named failure.
   Pixel check: 948 cream px in the floor region — the strongest color mass on the
   floor is the thing that reads wrong.
3. The pools are module-stamped: the same rounded cluster silhouette repeats at each
   site (`r9-indoor-pools-right-8x.png` shows three near-identical blobs) —
   "identical repetitive modules" defect class.
4. Pools do not align with the light sources: the lit wall panels (cream centers in
   the gray racks, `r9-indoor-walls-3x.png`) sit offset from the pool sites, and the
   panels themselves read as inert pale slabs — no wash beneath them to tie
   panel→pool, so the "light pool" story is never established.
5. Otherwise the room reads well: layered wall racks with panel framing, dark ceiling
   beams with fixtures, cream base course, dark door with a warm edge sliver, tape
   lane carrying the plan composition (`r9-indoor-walls-3x.png`, plan view).
DEFECTS (biggest visual impact first):
1. Pools must stop being geometry: delete the raised blobs and paint flat cream
   vertex tints directly on the floor tiles beneath each lit panel — elongated to the
   panel's width, saturated at center, deterministic dither falloff to sparse at the
   rim — so they read as cast light on concrete, not mats.
2. Tie panel→pool: give each lit panel a warmer/brighter core (hue contrast per
   lesson 2) and a subtle warm wash on the wall directly beneath it.
3. If any pool geometry survives anywhere, vary footprint per instance (seeded rng) —
   no more identical stamped blobs.

---

PIECE: unit-shell-coldframe (Cold Frame 2×1.5)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 3 palette 4 light 3 depth 4 wow 3
EVIDENCE:
1. Ridge glints (R8 defect) FIXED: R8's proud cream sugar cubes standing off the roof
   (`CRIT-R8-CLOSING/coldframe-r8-top-6x.png`) are gone; R9c shows flush pale glint
   tiles embedded in the pane field with amber wash around them
   (`critic-shots/CRIT-R9/r9-cf-ridge-8x.png`). They read as sun glints on glass.
2. Panes are genuinely translucent with warmth inside: pale gray-blue panes over amber
   soil, green seedling specks visible through the glass
   (`r9-cf-panes-3x.png`, `r9-cf-front-3x.png`) — the interior story is there.
3. Pane field (R8 defect) NOT FIXED at squint distance — still striped boards. The
   glazing bars dominate the roof (~50%+ of area; bays are only 2-3 voxels wide),
   so at 1x the top reads as brown striped boards with pale slivers
   (`r9c-unit-shell-coldframe.png` full frame; compare R8
   `CRIT-R8-CLOSING/coldframe-r8-top-6x.png` — the ratio barely moved).
4. Amber interior wash reads as hard-edged tan stain patches: in plan the amber
   clusters are rectangles aligned to the pane grid with abrupt edges
   (`critic-shots/CRIT-R9/r9-cf-plan-4x.png`) — they read as decals/stains on the
   glass, not as soil warmth seen THROUGH it.
5. Front kerb (R8 defect) PARTIAL: R9c added a mid-brown field band under the pale cap
   (`r9-cf-front-3x.png` vs `CRIT-R8-CLOSING/coldframe-r8-front-3x.png`) — proper
   base/field/cap layering now exists — but the cap band itself is still a desaturated
   pale strip that reads bleached against the warm browns.
DEFECTS (biggest visual impact first):
1. Bar:pane ratio: halve the bar runs (2 full-width bays instead of 3-4), recess bars
   half a voxel where possible, and let continuous 4-6 voxel pane fields carry the
   roof so the squint test reads glass, not boards. Keep one ridge bar.
2. Soften the amber wash: dither-falloff edges on every amber patch, shapes varied by
   seeded rng (no grid-aligned rectangles) so they read as glow through translucent
   panes.
3. De-bleach the kerb cap: warm the cap tone toward ochre/walnut with sparse
   weathering dither, or unify it with the corner-post walnut to tie the frame.

---

## Round summary

- Bench closes: all three R8 defects verified fixed in render; PASS.
- DWC: pond body strong, but all three corner-prop defects (mast lollipop, thermometer
  bait, foam cubes) are cosmetic moves of the same failures — corner cluster needs
  real instrument anatomy, not repositioning.
- Tent: two of three defects fixed (roof stripes, floating slit) but the interior is
  byte-for-byte the R8 sterile gray slab and the slit pays off nowhere.
- Indoor: tape is the best fix of the round; the floor pools remain raised cream
  blobs — the exact named defect, just rounded.
- Coldframe: flush-streak fix lands; the roof is still bar-dominated boards at squint
  distance and the amber wash reads as decals.

Wave-2 note for the orchestrator: bench's lamp wash, indoor's tape and coldframe's
glint streaks are the patterns to carry into the scene-composition passes.
