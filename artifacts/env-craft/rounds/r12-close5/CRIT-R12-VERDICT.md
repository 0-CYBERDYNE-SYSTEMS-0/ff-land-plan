# CRIT-R12-VERDICT — review of the R12 fixes for the R11 verdict

Critic: fresh context, renders only. Evidence: `rounds/r12-close5/r12-unit-*.png`
+ matching `plan-unit-*.png`; before = `rounds/r11-close5/*.png` and the R11
verdict. Evidence freshness verified: fresh re-renders shot by this critic
(`critic-shots/CRIT-R12/fresh-unit-*.png`, `fresh-plan-*.png`) are
**md5-identical** to all six provided PNGs, all six `EXPECT PASS` — the judged
PNGs are the exact current code state. Zoom crops, diff visualizations and
pool-mask maps shot/derived by this critic live in `critic-shots/CRIT-R12/`.
Pixel counts follow binding lesson 1 (saturated-hue pixels, background
excluded); for the tent mat the R10/R11 **dark-filter recipe** is used
(pixels with max(r,g,b) ≤ 100 only) so bright lining/curb/cream pixels cannot
inflate a mat claim. Every changed-pixel claim below comes from this critic's
own full-canvas R11→R12 diffs.

**Tally: PASS 2 held (dwc-raft, coldframe), REVISE 1 (tent — narrowed to a
single remaining defect class, but the core miss survives a fourth round).**

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 3 depth 4 wow 3
EVIDENCE:
1. The light pool finally landed IN THE SHOWCASE CAMERA — first time in four
   rounds. Oblique interior strong-warm px (r-b ≥ 30) went **45 → 695**
   (bbox (390,339)-(476,429)); at 1x a bright cream patch is now visible at
   the mat's near edge inside the east opening
   (`crop-r12-tent-4x.png`, `crop-r12-tent-1x.png` vs R11's
   `crop-r11-tent-interior3x.png`, where the same tones measured 45 px). The
   R11→R12 oblique diff (1690 px @thr5, all in (224,323)-(480,430)) confirms
   the change is scoped to the interior/curb; roof, bands, lining, slit spill
   are byte-identical — no regression.
2. But the pool is PAINT, not light. It is a single flat tone (242,226,195)
   with a hard scalloped boundary against the mat — 1-2 px of mid transition,
   no gradient, no dither field
   (`crop-r12-tent-blob8x.png`: cream → black with a lobed edge, nothing
   between). Its tone is byte-identical to the curb-cap cream, so at 1x it
   reads as a pale rug/decals laid on the floor edge, not illumination.
   Contrast with the PASSing indoor piece: its pools peak r-b +44 against
   concrete +11 and step +44 → +31 → +24 → +18 → +12 across 4 tile rows.
3. The mat body — the piece's dominant visible interior surface — is
   UNCHANGED for the fourth round. Dark-filter recipe on the R11-named region
   (x407-486, y313-395): warm@8 = 29 (R11) → 72 (R12), warm@15 = 0,
   warm@30 = 0, max r-b on dark px = 11; per-row means y325-385 run
   −3.9..+1.3 (the mat is still slightly COOL); remaining dark mat pixels are
   tone-identical (38,38,42). The 454 mat-tone px that did change are all at
   the pool's scalloped boundary (eaten by the pool), leaving zero tint on
   any dark pixel that remains. The R11 fix direction — strongest ≥ +15 r-b
   on the first 2-3 rows, **dithering out across the visible half** — is
   half-delivered: the "strongest" half exists as the pool, the "dithering
   out" half shipped **0 pixels**.
4. Builder measurement recipe critique: the claimed "3624 warm px at r-b≥8,
   2307 at ≥15, max r-b 47" reproduces (my counts 3813 / 2414 / 47) ONLY
   without the dark filter — the max-r-b 47 px is the cream pool at (470,339),
   and the bulk of the warm@8/15 counts are the pale lining/curb pixels
   (198,195,186)/(196,192,177) that were already there in R11. Counting the
   tent's own pre-existing bright hardware as "mat wash" is the same failure
   class as R11's plan-only verification.
5. "Secondary lobe at the west slit edge": NOT DELIVERED — slit-curb region
   (x205-235, y355-385) warm@8 = 666 → 665 (unchanged); the 634 changed px
   nearby are the SW curb stones DARKENING slightly ((198,195,186) →
   (185,183,175)).
6. "Roof bay tones nearly merged so the RIB rows alone carry structure": NOT
   DELIVERED — oblique roof byte-identical (0 changed px above y323, third
   round running); plan bay patches moved by 0-2 RGB (sampled 12 bay patches;
   deltas 0,0,0,+1,+2). One real side-effect in plan: the through-seam cream
   leak shrank 2318 → 1691 px at r-b≥25 and 1390 → 761 at r-b≥40 — a genuine
   improvement to the plan read, but it is a byproduct of re-keying the wash,
   not a roof change, and the bay alternation the R10/R11 verdicts asked to
   reduce is untouched.
DEFECTS (biggest visual impact first):
1. The wash/falloff onto the mat — the actual R11 instruction — is still
   missing, so the pool reads as paint and the interior floor remains ~80%
   cool-black void. FIX: keep the pool; add a stepped, rng-dithered falloff
   ON the mat tiles north/west of the pool boundary (indoor-piece pattern:
   e.g. +25 → +18 → +12 → mat tone across 3-4 tile rows; flat vertex tint,
   zero raised geometry), and either shift the pool core hue a step warmer
   than the curb cream or deepen the first-row tint so the pool stops reading
   as curb material. Pixel-verify with the dark-filter recipe in
   x407-486/y313-395: require warm@15 dark px in the hundreds (not 0) and
   per-row mean r-b > +5 on the first 2-3 rows before submitting.
2. Roof bay alternation (owed since R10-2/R11-2): reduce bay-to-bay tone
   alternation so plan-squint reads canvas-over-frame; the oblique roof has
   now shipped 0 pixels for three consecutive rounds. Ship it with a measured
   adjacent-bay |dL| delta, or strike the claim from the round report
   permanently.
3. Claim discipline: three of four R12 claim elements ("dithering west and
   with depth", "secondary lobe at the west slit edge", "roof bay tones
   nearly merged") shipped 0 pixels, and the headline mat numbers count
   non-mat bright pixels. Every claim in the next report must name its
   measurement region, the dark-filter, and the before/after counts — or be
   withdrawn.

---

PIECE: unit-dwc-raft (DWC Raft Pond)
VERDICT: PASS (holds)
SCORES (1-5): scale 4 silhouette 5 grounding 4 voxel-resolution 4 palette 4 light 4 depth 4 wow 4
EVIDENCE:
1. The oblique is byte-identical to R11 except **15 px**: a small cream glint
   (242,231,209) appeared on the instrument-head cluster at (430-437,
   356-359) — the work-light's lit lens face now reads at the head itself
   (`crop-r12-dwc-corner4x.png`). Real, grounded, tiny.
2. The polish claim ("pool runs deeper along the open lane, 109 warm px in
   the R11-named region oblique ≈x480-540/y335-350") is again TRUE IN PLAN
   ONLY: the pool tiles moved west/deeper (plan diff 134 px,
   bbox (471,350)-(493,366); sample (486,357) cream → water, (489,358) cream
   → dark water, (478,353) coping → bright cream — `crop-r12-dwc-plan6x.png`;
   pond-NE strong cream 88 → 47 px, mid-warm 115 → 128). In the SHOWCASE
   OBLIQUE the named region is byte-identical to R11 (warm@8 = 223 both
   rounds, warm@15 = 139, warm@30 = 0, max r-b = 19 — the pale coping tone at
   (539,335), pre-existing). The "109 warm px" are pre-existing coping/wall
   tones, not pool. Third consecutive round the pool fails the
   showcase-camera test (R10, R11, R12).
3. No regression anywhere else: pond body, raft boards with hole grids,
   lettuce variation, disturbance streaks, channel outlets, instrument
   anatomy — all unchanged from the R10/R11 PASS state.
POLISH (non-blocking, open):
- Work-light pool visible in the oblique (open since R10, attempted 3x,
  plan-only every time): the only oblique-visible option left is the outlet
  face below the coping lip or 1-2 warm tiles on the water run the camera
  actually sees, pixel-verified in the oblique — otherwise withdraw the
  claim in future reports.
- Plinth hue (open since R10): mast plinth still cream/ivory against gray
  wall caps.
- NW gray box (open since R10): still a featureless gray box protruding past
  the pond silhouette (`crop-r12-dwc-nwbox5x.png`) — no lid seam, pipe stub
  or indicator.

---

PIECE: unit-shell-coldframe (Cold Frame 2×1.5)
VERDICT: PASS (holds)
SCORES (1-5): scale 4 silhouette 5 grounding 5 voxel-resolution 4 palette 5 light 4 depth 4 wow 4
EVIDENCE:
1. The one-shot rng offset re-rolled the ENTIRE downstream rng stream, not
   just the pool: plan diff 11,997 px @thr5, oblique 7,281 px. Max delta 51;
   the change set is tone/placement only — pool lobes, wood weathering dither
   (5,241 frame-tone px moved by +8..+16), seedling placements (oblique green
   px 4,316 → 4,152), pane glints. Zero geometry change (no silhouette-edge
   deltas); determinism verified stable (md5-identical re-render).
2. The pool lobes DID move in the mid-band (~7% of the warm mass swapped:
   949 px only-R11 / 762 px only-R12 of ~14k pool px; mask map
   `cf-pool-masks.png`). Visual parity of the PASS state holds —
   `crop-r12-cf-pool3x.png` vs `crop-r11-cf-pool3x.png` read the same at 3x:
   organic amber pool through glass, glint dots, seedlings, walnut cap.
3. BUT the two ruler-straight segments flagged in R10/R11 are
   BYTE-IDENTICAL in this build: the left-edge vertical boundary at x=288
   (pool's west boundary constant over y245-269, a 25-row = 5-tile straight
   run; identical rows in R11), and the right-edge segment at x=355-357,
   y223-229 (7-row straight run, unchanged since R10). The offset draw
   sequence moved OTHER lobes but not the edges the polish note names —
   those edges are evidently not controlled by the draws that were offset.
4. Builder's own hedge is accurate ("not verifiable against a single build's
   straightness except that the edge pattern changed") — the edge pattern
   changed, the named straight edges did not.
POLISH (non-blocking, open since R10 — now with exact targets):
- The lobe radii/centers controlling the x=288 west boundary (y245-269) and
  the x=355-357 / y223-229 east boundary must be re-rolled specifically.
  Measure and report the longest straight boundary run before/after (current:
  25 rows left, 7 rows right). Note for the builder: an rng-sequence offset
  re-rolls every downstream draw (this round it re-rolled wood dither and
  seedlings too) — to move a SPECIFIC lobe, change the radius/center inputs
  for that lobe rather than offsetting the stream.

---

## Round summary

- Tent: narrows again but does not close — fourth round on the same defect,
  now in its final form. The pool finally exists where the camera looks
  (45 → 695 strong-warm px in the oblique interior — real, visible, no
  regression), but it is a flat cream shape with a hard edge, tone-identical
  to the curb material, and the mat body beyond it shipped 0 tint pixels.
  The claim set again contained three undelivered elements measured with an
  inflated recipe. One focused defect remains: the dithered falloff onto the
  mat.
- DWC: PASS holds unchanged; the polish pool movement is plan-only for the
  third straight attempt; only oblique-visible change is a 15 px lit lens
  glint on the head. All three older polish notes remain open and untouched.
- Coldframe: PASS holds; the re-roll moved other lobes but left the two
  flagged straight edges byte-identical; polish note now carries exact
  segment coordinates.

Carry into wave 2: the R11 closing lesson stands and now has a fourth data
point — half a light claim (a pool at the entrance) is not the light story
(wash with depth across the visible surface). The indoor piece remains the
pattern: stepped falloff + wall bands, authored where the camera sees, with
the honest dark-filter recipe reported per region. The coldframe lesson is
new and worth keeping: rng-stream offsets are not targeted fixes — they
re-roll everything downstream and can leave the flagged defect untouched.
