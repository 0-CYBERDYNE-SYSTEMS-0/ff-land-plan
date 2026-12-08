# CRIT-R13-VERDICT — review of the R13 fixes for the R12 verdict

Critic: fresh context, renders only. Evidence: `rounds/r13-close5/r13-unit-*.png`
+ matching `plan-unit-*.png`; before = `rounds/r12-close5/*.png` and the R11/R12
verdicts. Evidence freshness verified: fresh re-renders shot by this critic
(`critic-shots/CRIT-R13/fresh-*.png`) are **md5-identical to all four provided
PNGs**, all four `EXPECT PASS` — the judged PNGs are the exact current code
state and determinism holds. Zoom crops, diff maps and amber-mask boundary
measurements shot/derived by this critic live in `critic-shots/CRIT-R13/`.
Pixel counts follow binding lesson 1; for the tent mat the R10–R12
**dark-filter recipe** is used (pixels with max(r,g,b) ≤ 100 only) so bright
lining/curb pixels cannot inflate a mat claim. Every changed-pixel claim below
comes from this critic's own full-canvas R12→R13 diffs.

**Tally: PASS 1 held (coldframe), REVISE 1 (tent — the mat light story closes
at last; the roof claim fails on pixels for the fourth consecutive round).**

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 4 depth 4 wow 3
EVIDENCE:
1. THE R12 BLOCKING DEFECT IS CLOSED — the mat wash now reads as ILLUMINATION,
   not decals. Dark-filter recipe on the R11-named mat region (x407-486,
   y313-395; dark = max(r,g,b) ≤ 100): warm@8 = 72 (R12) → **1437**, warm@15 =
   0 → **351**, warm@30 = 0 → 0, max r-b = 11 → 17. The builder's reported
   numbers (350 / 1419) reproduce within tolerance — first round the mat
   claims are honest. Per-row mean r-b on dark px is a clean monotonic ramp
   from the opening's foot INTO the room: **+15.1 (y393) → +13.8 → +10.1
   (y386) → +8.3 (y365) → +5.0 (y355) → +1.3 (y340) → ~0 (y328-338)**, where
   R12 measured −3.9..−4.0 across the same rows. The ramp spans ~5-6 tile rows
   with a visibly ragged, rng-dithered boundary (warm-dark map in
   `critic-shots/CRIT-R13/`: the warm band runs diagonally with o/O/# dither
   edges, no straight runs). At 4x (`tent-r13-interior-4x.png` vs R12's
   `tent-r12-interior-4x.png`) the flat cream paint blob is gone; the mat's
   near rows read warm dark-brown dying into cool black — the indoor-piece
   pattern, finally applied where the showcase camera looks.
2. Zero raised geometry confirmed: the R12→R13 oblique diff (4369 px @thr5,
   bbox (211,315)-(481,447)) contains **0 changed px touching the background**
   — tone-only; lining, bands, slit spill, silhouette all unchanged. No
   regression anywhere outside the interior/curb.
3. The gold pool core reads as lamplight, distinct from the curb. R12's strong-
   warm interior selection (r-b ≥ 30, n=695) was tone (234,219,190), r-b ≈ 44 —
   byte-kin to the curb cream (196,192,177), r-b = 19, hence "pale rug". R13's
   selection (n=39) is tone (197,170,106), **r-b ≈ 91** — saturated gold, 27 px
   at r-b ≥ 60 clustered at the opening's foot (x385-399, y410-434). At 1x it
   reads as a small gold glint at the zipper-post foot where the wash is
   strongest (`tent-r13-mouth-1x.png` vs R12's cream edge); clearly NOT curb
   material. The brightest interior pixel went (242,229,202) → (224,223,217) —
   the pale-cream peak is gone, replaced by hue contrast.
4. Plan read genuinely improved — but as a wash byproduct, not a roof change:
   cream through-seam leak inside the roof interior collapsed **r-b ≥ 40:
   767 → 32 px**, r-b ≥ 25: 1704 → 769 (remaining 32 px are one small patch at
   x428-438, y354-357). The seams no longer blaze as holes at 1x.
5. Roof: "bay tones fully MERGED (bayA = roofField, bayB = field+0.1 fold)" is
   NOT DELIVERED — fourth consecutive round with zero roof pixels. Oblique roof:
   **0 changed px above y300 (R11, R12, R13 running)**. Plan: 12 bay-point
   samples byte-identical to R12 (max delta 1); transect mean adjacent-bay
   |dL| = **28.1 horizontal / 33.5 vertical** (same grid on R12: 29.4 / 38.8 —
   the small shift is the leak strips crossing the transects, not bay tones).
   The plan still squints as a tri-tone pane checker — bay fields at L≈104,
   90, 82 AND 62 separated by dark seam/rib strips (L≈38.5) with cream glints —
   "solar array", not canvas-over-frame. If bayA/bayB are truly merged in code,
   the visible alternation is coming from OTHER sources (see DEFECTS).
6. Minor benign change: one south-curb sample darkened (159,152,137) →
   (149,142,129) continuing R12's curb-stone toning; tone-only, no regression.
DEFECTS (biggest visual impact first):
1. ROOF — the last defect, now four verdicts old (R10-2, R11-2, R12-2, R13):
   plan-squint reads a pane checker, not taut canvas over a frame. STOP
   re-claiming bayA/bayB merges — the pixels say the render never changes. The
   residual checker has at least three candidate sources to hunt: (i) the
   `r < 0.12 → roofFold` per-cube dither clustering into tone patches inside
   bays; (ii) the sag dish (`sin(mid·π)·0.25` voxel) with only 1.08× overlap —
   0.25-voxel row drops leave dark side-face slivers at row boundaries in plan,
   i.e. real grout lines; (iii) whatever still produces the 82/62-L bay tones.
   FIX: set bayB literally equal to roofField with NO fold; cap or remove the
   in-bay dither (or confine it to rib rows); reduce sag to ≤ 0.1 voxel or
   raise overlap to ≥ 1.15 so no grout slivers; then give the ribs a LIGHT
   voice (lift rib tone above the bay field or raise rib cubes 0.1-0.2 voxel so
   top-face shading catches light) so the grid reads as fabric draped over
   tubes. VERIFY WITH PIXELS in both views: adjacent-bay |dL| before/after in
   plan AND a changed-px count above y300 in the oblique — any real roof change
   must show there; 0 changed px = the claim fails again. Alternatively,
   withdraw the roof claim permanently and state the roof ships as-is.
2. Claim discipline: the mat wash claims reproduced exactly this round (351 vs
   350, 1437 vs 1419) — that is the standard. The roof claim again shipped 0
   pixels. Every claim next round names its region, filter, and before/after
   counts, or is withdrawn.

---

PIECE: unit-shell-coldframe (Cold Frame 2×1.5)
VERDICT: PASS (holds)
SCORES (1-5): scale 4 silhouette 5 grounding 5 voxel-resolution 4 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. The R12→R13 oblique diff is **0 px @thr5** (77 px @thr1 in a 30×27 patch at
   (415,302)-(444,328) — a ±1-4 tone dither re-roll, invisible at 1x). The PASS
   state the R10/R11/R12 critics approved is visually intact: single recessed
   mid bar, walnut cap, flush glints, hinge hardware, seedlings through the
   glass, organic amber pool (`cf-r13-full-2x.png`).
2. "Pool-center/radius offsets widened (center ±1.2 voxels, radii ±17.5%)":
   the code carries exactly those values, but the render's amber pool mask
   (r-b ≥ 40, r ≥ 140, plan x250-470 / y195-380) is **byte-identical to R12** —
   the widening moved no pool pixel at mask level. The only plan delta is 42 px
   @thr5 in a 3-px-wide strip (x420-422, y319-343) plus ~2.1k px of ±1-4 dither
   in (397,245)-(447,344) — a downstream-stream re-roll, consistent with the
   builder's own withdrawal of the polish claim. PASS holds trivially.
3. The R12-named x=355-357 / y223-229 "pool" segment: tone samples there
   ((227,206,156), (193,172,125) between (104,80,40) pane amber) sit under the
   pane sun-catch streaks — this critic agrees with the builder that the R12
   mask caught the SUN-CATCH, not the pool boundary, on that segment. The real
   straight segments live elsewhere — see the restated polish note.
POLISH (non-blocking, open since R10 — RESTATED PRECISELY, now with this
critic's measurement recipe and numbers, byte-identical in R12 and R13):
- Recipe: amber pool mask = r-b ≥ 40 AND r ≥ 140 on the plan render; per row,
  take the first/last mask x (west/east boundary); report the longest run of
  constant boundary x. Measured longest runs (R13 = R12, byte-identical):
  WEST x=261 × 20 rows (y344-363, SW lobe), x=311 × 17 rows (y283-299, mid
  lobe), x=291 × 15 rows (y245-259, main pool); EAST x=391 × 16 rows (y245-260),
  x=340 × 12 rows (y300-311). These are ~1.5-2.3 voxels of dead-straight edge.
- To move a SPECIFIC lobe, change that lobe's own radius/center inputs rather
  than offsetting the rng stream (an offset re-rolls every downstream draw —
  demonstrated again this round: wood dither/seedlings shifted ±1-4 tones while
  the flagged edges did not move). One caveat before editing: confirm the
  flagged edge is the lobe's own quantized boundary and not a pane-seam overlay
  darkening the mask (check the boundary x against the seam-grid columns on a
  seam-free strip). Close the note when the longest run drops to ≤ ~8 rows and
  the plan render shows it (report the run counts before/after).

---

Not in scope this round: unit-dwc-raft and unit-bench — untouched since their
R12 PASS states, no R13 renders provided, PASS stands.

## Round summary

- Tent: the four-round mat saga CLOSES. The wash is baked into the mat cubes
  (flat vertex tint, zero raised geometry — verified tone-only diff), with a
  monotonic stepped falloff (+15 → 0 over ~5-6 tile rows) that rng-dithers out,
  and the pool core re-hued gold (r-b ≈ 91 vs curb 19) so it reads as lamplight,
  not curb material. The builder's dark-filter numbers reproduced for the first
  time. What keeps the piece at REVISE is the roof: "bay tones fully MERGED"
  shipped 0 roof pixels for the fourth consecutive round (oblique roof
  byte-identical above y300 across R11/R12/R13; plan bay tones byte-identical;
  alternation ~28/34 |dL| unchanged), and the plan still squints as a tri-tone
  pane checker with dark seam strips. One defect remains; the fix direction now
  names the actual residual tone sources (in-bay dither, sag/overlap grout
  slivers, rib tone) instead of the bayA/bayB lever that has done nothing.
- Coldframe: PASS holds; the re-rolled offsets changed no pool pixel at mask
  level (oblique 0 px @thr5; amber mask and boundary runs byte-identical). The
  polish note is restated with a reproducible recipe, exact run coordinates,
  and the sun-catch-vs-pool clarification the builder's withdrawal needed.

Carry into wave 2: (1) the R11 lesson stands and now has its success case — the
tent closed only when the light was authored where the showcase camera sees and
measured with the honest dark-filter recipe; the indoor piece and now the tent
mat are the patterns. (2) NEW lesson, four data points: a code-level claim
about tones ("merged", "eased ~20%") with 0 changed pixels in the named region
is a failed claim — builders must run the changed-px count on the exact region
before asserting any tone change. (3) rng-stream offsets are not targeted
fixes; per-lobe inputs are.
