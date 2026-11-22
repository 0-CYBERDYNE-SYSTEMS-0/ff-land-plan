# CRIT-R11-VERDICT — review of the R11 fixes for the R10 defect lists

Critic: fresh context, renders only. Evidence: `rounds/r11-close5/r11-unit-*.png` +
matching `plan-unit-*.png`; before = `rounds/r10-close5/*.png` (R10 state) and
`rounds/r9-close5/*.png`. Evidence freshness verified: fresh re-renders shot by this
critic (`critic-shots/CRIT-R11/fresh-unit-*.png`, `fresh-plan-*.png`) are
**md5-identical** to all eight provided PNGs, all eight `EXPECT PASS` — the judged
PNGs are the exact current code state. Zoom crops + diff visualizations shot by this
critic live in `critic-shots/CRIT-R11/` (max 5x). Pixel counts follow binding
lesson 1 (saturated-hue pixels in the asset bbox, background excluded); every
changed-pixel claim below comes from full-canvas R10→R11 pixel diffs of this
critic's own fresh renders, not builder claims.

**Tally: PASS 3 (indoor closes; dwc-raft and coldframe hold), REVISE 1 (tent).**

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 3 depth 4 wow 3
EVIDENCE:
1. The R10 blocking defect is UNCHANGED — the mat still shows ZERO warm light in the
   showcase oblique, third round running. Strict pixel proof on the mat body (rows
   y313-395, x407-486, dark px only): warm px (r-b≥8) = 66 (R10) → 65 (R11), all of
   them boundary noise from the lining/curb edge rows at y313-314. The mat proper is
   byte-identical to R10: scanlines at y350 and y380 return the same values to the
   byte, tone (38,38,42), r-b = **-4** (still slightly COOL). No pool, no wedge, no
   gradient on the visible mat (`crop-r11-tent-mat3x.png` vs `crop-r10-tent-mat3x.png`).
2. The wash WAS painted — on the wrong half. The R10→R11 oblique diff (1297 changed
   px) contains nothing above y306; the mat body contributes 0 new warm px. In the
   PLAN view, however, cream px inside the roof footprint interior (x255-450,
   y205-365) jumped 1397 → 3096 (+122%): the new mat wash shows only from directly
   above, through the roof vent/seam gaps at the south half (`crop-r11-tent-plan3x.png`
   vs `crop-r10-tent-plan3x.png`). The showcase oblique sees the mat's EAST half
   (right of the zipper post) — that half got no wash. Per binding lesson 1
   ("occluded light is no light", restated in R10's closing summary), the claim fails
   exactly as R10's did.
3. Claim 2 (warm patches on the foil lining's lowest course near the slit) DELIVERED
   but small: the cream blob at the zipper foot grew upward (oblique diff blocks
   (388-420, 388-406) at +78..+127 RGB deltas; visible in `crop-r11-tent-mat3x.png`
   at the opening's bottom-left corner). Real, grounded, but it is now the ONLY
   interior light event visible in the oblique — a ~30 px blob cannot carry the piece.
   A faint +5..+8 warm sliver also landed on the mat's top edge rows y310-330
   (blocks (388-420, 310)) — 1-2 px deep, invisible at 1x.
4. Claim 3 (roof bay-to-bay contrast eased ~20%) NOT DELIVERED: the oblique roof is
   byte-identical (0 changed px above y300 at diff threshold 5). In plan, bay patch
   tones moved by ≤1-2 RGB steps; adjacent-bay mean |dL| went 28.9 → 30.2 horizontal
   (worse) and 36.2 → 33.9 vertical (-6%, not 20%). The plan still squints as a 2×2
   pane checker, and the enlarged cream leak blazing through the south seams
   (`crop-r11-tent-plan3x.png`, patch spanning ≈x297-413, y313-374) now draws even
   MORE attention to the seams-as-holes read instead of taut fabric.
5. Everything outside the light story remains at the R10 state: fabric band anatomy,
   hem tints, curb spill, mat weave seams all unchanged and still good.
DEFECTS (biggest visual impact first):
1. Same defect as R10-1, now three rounds old: the mat tiles VISIBLE through the east
   opening in the showcase oblique carry no light. FIX: paint the dithered warm wash
   and the slit wedge on the mat's east half — the parallelogram right of the zipper
   post, oblique region ≈x407-486 / y313-395 — strongest (≥ +15 r-b) on the first
   2-3 tile rows nearest the zipper, dithering out across the visible half. Then
   pixel-verify warm px on the mat BODY in the showcase oblique at 1x (the R10/R11
   measurement recipe above) before submitting. Painting where the plan camera sees
   (through roof gaps) is worthless for the trailer shot.
2. Roof: reduce bay-to-bay tone alternation so plan-squint reads canvas-over-frame
   (still owed from R10-2; no pixel moved this round), and tone the through-seam
   cream spill down or make the vent read as an intentional fixture so the roof stops
   reading as disjoint panes with light leaking through gaps.
3. Withdraw the "roof bay contrast eased ~20%" claim or actually ship it — currently
   no pixel in either view supports it.

---

PIECE: unit-shell-indoor (Indoor Room 4×4)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 4 depth 4 wow 4
EVIDENCE:
1. R10 defect 1 (pool voice at 1x) DELIVERED. The first 1-2 tile rows beneath each
   panel now measure (191,180,160)/(194,182,162), r-b = +31..+32 against concrete at
   +11..+12 — roughly 3x the R10 warmth (R10 first rows: +20..+25) and slightly
   BRIGHTER than the slab, so the pools read as cast light, not stains. Column scans
   (x465 right panel, x230 left panel) show the R10-requested stepped falloff:
   +44 (base band) → +31 → +24 → +18 → +12 across ~4 tile rows, each row flat paint.
   At 1x the pools are clearly visible warm washes under all four panels
   (`crop-r11-indoor-1x.png` vs `crop-r10-indoor-1x.png`; close-ups
   `crop-r11-indoor-right3x.png`, `crop-r11-indoor-full2x.png`).
2. R10 defect 2 (continuous wall-base band) DELIVERED. The base rows now run warm
   across each panel's full width: right wall base continuous from x400 to x505
   (the previously dark gap at x430 filled: (67,61,54) → (149,134,105)); left wall
   base continuous from x185 to x285 (dark gap at x245-250 filled: (98,90,78) →
   (135,124,101)). Band tones r-b = +31..+44. The panel → band → pool circuit now
   closes at squint distance.
3. Zero raised geometry: the R10→R11 diff is tone-only (1247 px, all confined to the
   two wall-base/floor regions x196-484, y294-358); no new geometry anywhere; the
   pools remain flat vertex-tint paint on the poured slab (2x crop confirms).
4. Region warm totals confirm the deepening: right region d20 3271→4192, d30
   2090→3047; left region d20 3529→4282, d30 1076→1869.
5. The rest of the R10 PASS-grade craft is untouched: expansion-jointed concrete,
   clean flush tape, cream panel cores (brightest pixels in frame), grounded racks,
   ceiling beams, dark door with warm edge sliver. Squint test passes in oblique and
   plan; the room finally has a mood instead of a whisper.

---

PIECE: unit-dwc-raft (DWC Raft Pond)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 5 grounding 4 voxel-resolution 4 palette 4 light 4 depth 4 wow 4
EVIDENCE:
1. Claim "pool shifted one tile into the pond" TRUE in plan view only: pixel-exact
   diff shows the cream pool tile column (242,226,195) moved from x486-492 to
   x485-491 (y353-358), with the vacated strip correctly reverting to water
   (65,126,175). In plan the work-light pool now sits on the pond's first tile.
2. But in the SHOWCASE OBLIQUE the pool is still invisible: the water strip near the
   head (scanlines y348/y354, x440-480) is byte-identical to R10 — the coping lip
   still occludes it. New visible warm px in the oblique corner: **0**. The binding
   lesson ("occluded light is no light", pixel-verify in the showcase camera) applies
   to this polish claim a second time.
3. "No other change" is false in a minor, benign way: the cream patch that sat on the
   WALL FACE below the head in R10 (56 px at (452-464, 370-385), (242,226,195)) was
   removed and now reads as blue water in the channel outlet (62,95,119)/(76,92,104).
   The outlet reads cleaner for it — accepted.
4. Claim "124 warm px in the corner region" not reproducible in the showcase
   camera: oblique corner warm counts went DOWN (d30 173 → 137) because the wall blob
   was removed; the ~260 cream px exist in plan only.
5. The piece otherwise retains its R10 PASS state byte-for-byte (56 changed px in the
   oblique + 111 in plan, all in the corner cluster area). Pond body, raft boards,
   lettuce variation, instrument anatomy, disturbance streaks — all unchanged and
   still at PASS quality.
POLISH (non-blocking, open since R10):
- Make the work-light pool visible where the trailer camera looks: paint 2-3
  warm-tinted tiles on the channel surface the oblique actually sees (the run NE of
  the head, oblique ≈x480-540 / y335-350) or on the outlet face below the lip, then
  pixel-verify in the oblique — or withdraw the claim.

---

PIECE: unit-shell-coldframe (Cold Frame 2×1.5)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 5 grounding 5 voxel-resolution 4 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. The oblique render is byte-identical to R10 (0 changed px at diff threshold 1
   above noise). Whatever the jitter parameter did, it changed nothing the trailer
   camera sees.
2. The plan-view change is an interior dither re-roll, not an edge change: ~4.9k px
   differ at ±1-3 RGB tones (plus ~6 full-tile flips of ±4 near the pool's right
   falloff, x422-460 / y222-245 and y300-368 — see `cf-plan-diffviz.png`). The pool's
   hard edges are byte-identical row-by-row: longest internal straight runs are
   UNCHANGED (left edge x=288 × 14 rows ≈ 4-5 tile rows; the R10-flagged right-edge
   segment y223-240 at x=357 unchanged in both rounds).
3. So the polish claim ("radius jitter 0.3→0.42 so no pool edge reads ruler-straight")
   is NOT delivered in any perceptible way — the R10 polish note technically stays
   open. It remains non-blocking: R10 passed the piece with that note, and the R11
   state is visually identical to the R10 PASS state (`crop-r11-cf-plan3x.png` vs
   `crop-r10-cf-plan3x.png` read the same at 3x).
4. All R10 PASS-bearing craft unchanged: single recessed mid bar, organic multi-lobe
   pool with strength variation, walnut cap, flush glints, hinge hardware, seedlings
   through the glass.
POLISH (non-blocking, open since R10):
- If the ruler-straight edge note is to be closed, the pool's edge LOBES must move
  (re-roll the lobe radius/center offsets, not the interior dither), and the change
  must be visible in the plan render — measure the longest straight edge run before
  and after and report the delta.

---

## Round summary

- Indoor: closes. Both R10 defects delivered with clear pixel evidence — pools at 3x
  warmth with stepped falloff, continuous wall-base bands, still flat paint. The
  panel→band→pool circuit finally reads at 1x.
- Tent: does NOT close, third round on the same single defect. The wash was again
  authored where the showcase camera cannot see it — this time visible only from
  top-down through the roof vent/seam gaps (cream 1397→3096 px in plan, +122%),
  while the visible mat is byte-identical to R10 and still slightly COOL
  ((38,38,42), r-b -4). The roof-contrast claim shipped zero pixels in both views.
- DWC: PASS holds. The polish attempt moved the pool one tile into the pond — visible
  in plan only; the coping lip still hides it in the oblique. Side effect (wall-face
  blob removed, outlet reads as water) is an improvement.
- Coldframe: PASS holds. The jitter change produced an imperceptible interior dither
  re-roll; pool edges byte-identical in plan, oblique byte-identical.

Carry into wave 2: the same closing lesson, now demonstrated three times — baked
light MUST be pixel-verified in the showcase oblique camera, and a "plan-view-only"
verification proves nothing about the trailer shot. The indoor piece is the pattern
to copy: it authored its light on surfaces the showcase camera sees and measured the
exact regions it claimed.
