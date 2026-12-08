# CRIT-R16-VERDICT — review of the R15b tent roof fix (R14's three named defects)

Critic: fresh context, renders only. Evidence: `rounds/r15-close5/r15-unit-shell-tent.png`
+ `plan-unit-shell-tent.png`; before = `rounds/r14-close5/*.png` and the R14 verdict.
Evidence freshness verified: fresh re-renders shot by this critic
(`critic-shots/CRIT-R16/fresh-r15b-unit-shell-tent.png`, `fresh-plan-unit-shell-tent.png`,
both `EXPECT PASS`) are **md5-identical to both provided PNGs** — the judged renders are
the exact current code state and determinism holds. All crops, tone samples, transects
and counts below are this critic's own measurements (decoder: zlib inflate + unfilter,
per-channel max delta; "changed px" = @thr5 unless stated). Critic crops saved to
`artifacts/env-craft/critic-shots/CRIT-R16/`.

**Tally: PASS — all three R14 defects are delivered in pixels, not just claims.** The
plan roof went from five flat slabs to a taut canvas sheet with two thin continuous
lit crest lines and a shadowed rear hem; the oblique roof now shows the same story; the
mat light story, gold pool core and silhouette survived intact (verified independently,
see E7 — which matters because the builder's "no other change" claim was again
pixel-false, E8).

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: PASS
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 4 depth 5 wow 4

EVIDENCE:

1. RIB CADENCE FIXED — the plan now shows exactly two mid-field ribs, per the R14 fix
   direction. Per-row tone profile of the plan roof (x245-475): rear band y168-204 =
   (88,85,81); field y206-221 = (109,105,98); crest 1 y222-226 = (157,152,140); field
   y228-333; crest 2 y334-338 = (157,152,140) (y334/339 are AA shoulders (133-145));
   field y340-354; front hem y355-393 = (139,135,125). Crest centers y224 / y336.5 are
   symmetric about the field center y280, each 16-17 plan-rows clear of the rear band
   (y204) and the front hem (y355) — periodic structure, no orphan, no hem-swallowed rib.
2. RIB TONE FIXED — the crest renders (157,152,140), L≈152, well above both the field
   (109,105,98) L≈105 and the R14 target ≥(125,121,110). Width contrast carries the
   tube read: ~5-px light core (+1 AA row each side) on a ~148-row field with 107 bare
   rows between crests — a thin ridge on a wide sheet, which a row-wide recolor could
   never give. Continuity: sampling every 2nd px over x230-480, both crest rows are a
   SINGLE run of 114/126 light px — full-width continuous lines, no gaps.
3. TENSION READ IN OBLIQUE — the crest survives projection: a light-line scan of the
   oblique top face finds a thin 2-3-px lit diagonal at constant slope (+7y per +25x)
   marching x275y207 → x425y249, tone (157,152,140) at every sample vs field
   (109,105,98) — one clean tube line; the second crest reads parallel to it, and both
   stay distinct from the front hem band (`r16-oblique-roof-2x.png`). The optional dark
   crease flanks were skipped, but width contrast + the hem logic carry the
   canvas-over-tube read; the dish would deepen it, not rescue it.
4. REAR BAND FIXED — plan y168-204 measures (88,85,81), L≈85.3 (R14: (38,38,42),
   L≈38); the step to the field is now a 20-L shade, not a 68-L hole, and the
   rear-corner crop (`r16-oblique-rear-corner-3x.png`) reads as canvas wrapping a
   shaded rear edge. Note: this lands above the R14 numeric suggestion (L 60-75), but
   the visual goal ("shadowed rear hem, not a hole") is met — the band reads as shade
   with the light front hem completing the wrap logic.
5. THE OLD DEFECTS STAY DEAD — plan adjacent-bay |dL|: horizontal 0.05 (R14 0.0),
   vertical 1.08 (R14 0.59; the rise is only the crest AA shoulders). No checker, no
   grout, no seams; the faint 1-px field slivers from R14 persist and still read as
   stitch marks. The roof reads as one sheet: field + two ribs + two hem wraps.
6. SILHOUETTE + GROUNDING UNCHANGED — piece bbox delta ≤2 px between rounds in both
   views (oblique bottom y471→469 is the declared spill-tray rim-cap slimming 2.3→2.0;
   plan y421→422 a 1-px sliver). Crest cubes kiss the field top; no floaters, no
   coplanar shimmer in either static render; tray, curb and blob shadow intact
   (plan strip y410-427: 420 changed px, matching the declared rim change only).
7. NON-REGRESSION VERIFIED BY MY OWN COUNTS, not the builder's: gold pool core intact —
   max r-b 139 at (391,418) with tone (242,203,103) (R14: 139 at (391,417), same tone;
   a 1-px rng shift); mat region (x407-486, y313-395) warm@8 4592→4578, warm@30 0→0,
   dark 1218→1212; mouth r-b ramp y315 15.5 → y395 15.8 (R14: 15.7 → 15.8). The
   strongest asset survived the round untouched in substance.
8. CLAIM DISCIPLINE — builder claim 4 ("No other change to the piece") is pixel-false
   in the strict sense: R14→R15b diff = 22,788 oblique px (roof band y148-240 11,264;
   y240-300 4,269; y300-360 3,431; y360-471 4,030) and 25,187 plan px. The non-roof
   deltas are a broad rng dither re-roll (stepped-tone deltas of 10-40 spread ~25-40
   px per row across y300-449), with distributions preserved: lintel mean
   (88,85,79) vs (89,86,79), walls (156,152,140) vs (156,152,141), warm/dark counts
   within ~1.5%; strip crops `r15b-strip-341-347-3x.png` vs `r14-strip-341-347-3x.png`
   show identical structure, re-rolled dither cells only. Third demonstration of the
   R13/R14 carry-forward lesson (any draw-count change re-rolls downstream dither and
   must be named in the claim). No visual harm this round — but the lesson is now
   demonstrated three times and should be treated as a standing rule, not a reminder.

Round summary: the R14 defect family is closed on pixels. Cadence (two mid-field ribs),
tone (crest L152 vs field L105 — light voice, thin), and the rear hem (L85 shade, not
an L38 hole) all verify in my own measurements, in plan AND oblique; the roof finally
reads as canvas sheet over frame tubes with a coherent wrap-and-shade light logic
(depth 5), while the mat wash + gold core (light 4), grounding (5) and silhouette
hold. Wow lands at 4: for an isolated shell on a plain backdrop this is calm, credible
trailer craft — the mouth glow + gold core give it the keep-looking hook, and the roof
now earns its construction story — but the exterior spectacle ceiling for a plain tent
box keeps it off 5. PASS.

Carry into wave 2: (1) the rng re-roll lesson graduates to a standing rule — ANY change
to draw count in a shared stream (adding OR removing geometry/dither draws) must be
declared in the claim with a changed-px diff on every named region (third offense
logged, E8). (2) The optional rib dish (dark crease flanks) remains the one unexploited
upgrade if wave 2 wants a deeper ridge read on tent/hoophouse roofs — not required for
PASS here.
