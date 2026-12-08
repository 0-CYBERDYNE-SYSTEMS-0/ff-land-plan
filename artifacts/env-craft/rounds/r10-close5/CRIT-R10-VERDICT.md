# CRIT-R10-VERDICT — closing review of the 5 REVISE unit pieces

Critic: fresh context, renders only. Evidence: `rounds/r10-close5/r10-unit-*.png` +
matching `plan-unit-*.png`; before = `rounds/r9-close5/r9*-unit-*.png` and the R9
verdict. Evidence freshness verified: fresh re-renders shot by this critic
(`critic-shots/CRIT-R10/fresh-unit-*.png`, `fresh-plan-*.png`) are **md5-identical**
to all ten provided PNGs, all ten `EXPECT PASS` — the judged PNGs are the exact
current code state. Bar calibrated against already-PASSing cells
(`critic-shots/CRIT-R9/cal-unit-nft-bench.png`, `cal-unit-shell-greenhouse.png`).
Zoom crops shot by this critic live in `critic-shots/CRIT-R10/crop-*.png` (8x max).
Pixel counts per binding lesson 1 (saturated-hue pixels, background excluded).

**Tally: PASS 3 (bench, dwc-raft, coldframe), REVISE 2 (tent, indoor).**

---

PIECE: unit-bench (Cedar Bench 3.4 m)
VERDICT: PASS
SCORES (1-5): scale 5 silhouette 5 grounding 5 voxel-resolution 5 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. Regression check: pixel-diff vs R9d render = **104 changed px confined to bbox
   (296,288)-(472,353)** — exactly the tray/lamp cluster. The lamp's saturated-amber
   mass is byte-stable (431 amber px both rounds). Everything else (end rails, shelf,
   hose coil, pots, trays with green seedling specks) is the R9 PASS state untouched.
2. R9 polish item 1 DELIVERED: the stray pale twine cube now sits tucked between the
   lamp and the dark tray stack (`crop-bench-right-4x.png`) — it reads as part of the
   prop cluster (a twine ball/sack among pots), no longer a lone lump.
3. Fresh squint test still passes in both views: long low bench, thick top plate with
   plank seams + deterministic tone dither, walnut end rails wrapping the slab ends,
   middle shelf let into legs with grounded props (`crop-bench-left-4x.png`,
   `crop-bench-mid-5x.png`); plan view reads as one clean bench line with a bright
   lamp pool at the right end.
4. Weak spot unchanged from R9 (non-blocking): the lamp wash is still faint — the top
   plate's underside strip above the lamp measures **1 saturated-amber px** (R9: 1).
   The R9 polish (+20-30% wash depth) was not taken this round.
POLISH (non-blocking):
- Still owed from R9: deepen the amber wash ~20-30% so the top-plate underside and
  adjacent shelf planks visibly catch amber.

---

PIECE: unit-dwc-raft (DWC Raft Pond)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 5 grounding 4 voxel-resolution 4 palette 4 light 4 depth 4 wow 4
EVIDENCE:
1. Mast lollipop (R9 defect 1) FIXED. The R9 cluster was a bare green cube on a black
   stick with a loose red cube beside it (`crop-dwc-r9-cluster-8x.png`). R10 shows a
   hooded black instrument head with adjacent saturated green face lamps (124 green px
   in the corner-cluster region; strict-threshold 83 px) plus a slim pale-face gauge
   with a red indicator column on the same post (`crop-dwc-head-8x.png`,
   `crop-dwc-corner-5x.png`). At 1x the corner reads as hardware, not a sapling.
2. Thermometer bait (R9 defect 2) FIXED: the gauge is now a slim casing with a pale
   face stripe and red indicator voxels riding the post cluster (red px in the corner
   region up from R9's 7 to ~9-25 depending on threshold — visually it reads as a
   gauge column, not bait). In plan the cluster reads as one instrument pair
   (`crop-dwc-plan-right-6x.png`), no speck-pair reading.
3. Foam ice cubes (R9 defect 3) FIXED: the standing light-blue cube clusters are gone.
   The water now carries flat white disturbance streaks with a light-blue wash
   falloff, and 1-2 low half-voxel pale domes flush at the channel outlet
   (`crop-dwc-dome3-8x.png`, `crop-dwc-leftchannel-6x.png`). The water reads as moving.
4. Mast base (R9 defect 4) ACCEPTABLE: the post now rises from a plinth block cluster
   on the wall cap — contact is unambiguous, nothing floats (`crop-dwc-clusterbase-8x.png`).
5. Pond body remains the strong suit: raft boards with hole grids, varied lettuce
   clusters, coursing, dark skirt to grade, clear channels both ends. Calibration vs
   the PASSing NFT bench: parity or better on instrument anatomy and water story.
POLISH (non-blocking):
- The plinth blocks are cream/ivory against gray wall caps — at 5x they read as a pale
  lump rather than steel hardware. Recolor to dark steel or drop to half height.
- R10's claimed "warm work-light pool painted on the water beneath" is NOT in the
  render: 0 warm-tinted px on the water under the head (the water there is white/
  pale-blue streaks). Either paint 2-3 warm-tinted water tiles under the head and
  pixel-verify, or withdraw the claim.
- The featureless gray box on the west wall exterior (NW corner, protrudes ~2 voxels
  beyond the pond silhouette in plan; pre-existing since R9) has no anatomy — no lid
  seam, pipe stub, or indicator. Give it a function cue or remove it.

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 3 depth 4 wow 3
EVIDENCE:
1. Interior surface (R9 defect 1, form) IMPROVED: the sterile pale-gray slab is gone;
   the floor is now a dark woven mat with subtle grid seams (`crop-tent-interior-4x.png`).
   But the same defect's required CONTENT is still missing — see defect 1 below.
2. Slit (R9 defect 2) PARTIAL: the hem edge now catches alternating warm tints
   (specks visible along the slit's right edge, `crop-tent-slit-4x.png`; slit strip
   itself 271 warm px, R9: 287) and a small warm spill patch lands on the curb below
   the slit (32 warm px at x215-220, y362-374). The payoff is real but lands OUTSIDE
   the tent; see defect 1.
3. Roof (R9 defect 3) LARGELY FIXED: bays are now 2 rows wide with distinct rib seams
   and no per-voxel checker (`crop-tent-roof-3x.png`). Residual: bay-to-bay tone
   contrast is still strong enough that the plan view reads as a 2×2 pane checkerboard
   (`plan-unit-shell-tent.png`) rather than taut fabric.
4. Front bands (R9 defect 4) LARGELY FIXED: horizontal stitch seams, crease catches
   and lifted gray curtain valleys between the dark bands (`crop-tent-face-3x.png`);
   they now read as fabric panels, not holes. Still near-black at 1x — a tone step
   toward fabric remains available polish.
DEFECTS (biggest visual impact first):
1. The interior light story still pays off NOWHERE visible — the top-line R9 failure
   survives. Pixel proof: the entire visible mat region (x330-500, y290-440) contains
   **0 warm-ish pixels**; the mat is neutral dark (38,38,42) with no pool, no wedge,
   no gradient. The claimed "warm pool on the mat + warm wedge entering from the slit"
   is either fully occluded behind the south wall from the showcase camera or absent —
   either way it produces zero pixels, which per lesson 1 means the claim fails. The
   tent's one light event still leaks out of a corner and dies. FIX: paint the warm
   wedge and a dithered warm gradient ON the mat tiles that are VISIBLE through the
   east opening (a dim elongated wash running from the slit side across the mat), and
   tint the inner wall bases nearest the slit. Pixel-verify warm px on the mat in the
   showcase oblique before submitting.
2. Roof bay contrast (polish-grade, include in the same pass): reduce bay-to-bay tone
   alternation ~15-20% and let rib rows carry the structure, so plan-squint reads
   canvas-over-frame instead of a 2×2 pane checker.

---

PIECE: unit-shell-indoor (Indoor Room 4×4)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 3 depth 4 wow 3
EVIDENCE:
1. Raised cream blobs (R9 defect 1, geometry) FIXED: zero raised cream geometry on the
   floor in both views; the pools are now flat vertex-tint paint on the slab
   (`crop-indoor-rightwall-4x.png`, `crop-indoor-pool-left-8x.png` vs R9's
   `r9-indoor-pools-right-8x.png`).
2. Identical stamped blobs (R9 defect 3) FIXED: pool footprints differ per site — the
   right wall pool is an elongated strip along the panel run (229 warm-ish px at
   x430-480, y330-355), the left wall pool a smaller irregular wash (75 px at
   x214-245, y340-357).
3. Concrete slab (new) GOOD: expansion joints and sparse wear dither give the floor a
   real poured-concrete read (`crop-indoor-floor-4x.png`); tape stays a clean flush
   double line; wall racks, ceiling beams, dark door with warm edge sliver all grounded.
4. Panel→pool tie (R9 defect 2) DELIVERED BUT INAUDIBLE: the panels carry bright cream
   cores (1724 cream px) but the baked floor pools peak at only ~5% warmth contrast
   against the gray slab — at 1x the "panels cast pools" story requires hunting to
   find. The R9 fix direction specified "saturated at center, dither falloff"; the
   saturation half is not met.
DEFECTS (biggest visual impact first):
1. Voice the pools at 1x: deepen the warm tint 2-3x on the first 1-2 tile rows
   directly beneath each panel (clearly cream at 1x, still flat paint), then dither
   out over 3-4 tiles. Keep zero raised geometry.
2. Strengthen the wall bounce: give each lit panel a continuous 1-voxel warm band on
   the wall base across its full width (currently only a small cream patch under one
   panel). This is what sells the panel→pool→floor circuit at squint distance.

---

PIECE: unit-shell-coldframe (Cold Frame 2×1.5)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 5 grounding 5 voxel-resolution 4 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. Bar:pane ratio (R9 defect 1) FIXED: the R9 plan carried TWO proud bars with
   overhangs beyond the frame (`crop-cf-plan-r9-3x.png`); the R10 plan carries ONE
   continuous recessed mid bar ending flush between the frame edges
   (`crop-cf-plan-3x.png`), and its top sits below the pane tops in oblique
   (`crop-cf-bars-6x.png`). Pane fields now run 6-8 voxels wide; at squint the roof
   reads as glass with one timber bar. (The second brown band in the oblique is the
   back kerb cap, not a second glazing bar.)
2. Amber wash decals (R9 defect 2) FIXED: the sun-pool is now one coherent irregular
   shape with rng-jittered lobes and dithered falloff at every edge
   (`crop-cf-plan-3x.png`), strength varying across the pool — it reads as warmth on
   the soil seen THROUGH translucent panes, not grid-aligned stains.
3. Kerb cap (R9 defect 3) FIXED: the cap course is walnut, unified with the corner
   posts, over a mid-brown field with weathering dither and a darker base course
   (`crop-cf-front-4x.png`). No bleached strip.
4. Supporting craft: flush white glint tiles on the pane field (5 dots in plan),
   blue-gray hinge hardware seated on the frame cap, green seedlings readable through
   the glass. Squint test passes in oblique AND plan; palette is cohesive (walnut /
   gray-blue glass / amber sun / green seedlings).
POLISH (non-blocking):
- The sun-pool's right edge has a semi-straight vertical run for ~3 rows mid-roof in
  plan (crop x~510-545) — jitter that segment so no pool edge reads ruler-straight.

---

## Round summary

- Bench: PASS holds; the twine tuck landed (104-px diff, correctly scoped). The R9
  wash-depth polish is still open and non-blocking.
- DWC: closes. All three R9 corner-cluster defect drivers (lollipop, bait, ice cubes)
  verified fixed in render, plus a grounded post. Polish: plinth hue, undelivered
  warm-pool claim, NW box anatomy.
- Tent: narrows but does not close. Surface fixes are real (mat, hem tints, curb
  spill, roof bays, band anatomy) but the interior — the piece's whole reason to
  exist — still shows ZERO light. One focused defect remains.
- Indoor: geometry disease cured (flat varied pools on real concrete), but the light
  story is now whispered instead of told — pools exist yet register ~0 at 1x. One
  focused intensity defect remains.
- Coldframe: closes. Single recessed bar, organic sun-pool, walnut cap — the squint
  test reads a glazed, sun-warmed cold frame in both views.

Carry into wave 2: the coldframe's organic sun-pool falloff and the DWC disturbance
streaks are the patterns to reuse; the tent/indoor lesson is that baked light must be
pixel-verified IN THE SHOWCASE CAMERA, not just authored — occluded light is no light.
