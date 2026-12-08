# CRIT-R14-VERDICT — review of the R14 roof rebuild (single R13 defect)

Critic: fresh context, renders only. Evidence: `rounds/r14-close5/r14-unit-shell-tent.png`
+ `plan-unit-shell-tent.png`; before = `rounds/r13-close5/*.png` and the R13 verdict.
Evidence freshness verified: fresh re-renders shot by this critic
(`critic-shots/CRIT-R14/fresh-r14-unit-shell-tent.png`, `fresh-plan-unit-shell-tent.png`,
both `EXPECT PASS`) are **md5-identical to both provided PNGs** — the judged renders are
the exact current code state and determinism holds. All crops, diff maps and counts
below are this critic's own full-canvas measurements (decoder: zlib, per-channel max
delta; "changed px" = @thr5 unless stated).

**Tally: REVISE 1 (tent) — the four-round pane-checker saga is CLOSED on pixels; the
roof claim finally shipped (22.2k oblique / 36.4k plan changed px). But the named goal
"ribs read as structure" is not delivered: the render shows ONE rib stripe (a cadence
bug swallows the second), its tone renders DARKER than the field despite the "lifted
tone" claim, and plan-squint reads five flat tone slabs, not canvas over tubes.**

---

PIECE: unit-shell-tent (Grow Tent 2.8×2.8)
VERDICT: REVISE
SCORES (1-5): scale 4 silhouette 4 grounding 5 voxel-resolution 4 palette 4 light 4 depth 4 wow 3

EVIDENCE:

1. THE ROOF MOVED THIS ROUND — first time in five rounds. Full-canvas R13→R14 diffs:
   oblique 36,483 px @thr5, bbox (172,148)-(526,471); plan 36,150 px @thr5. Roof
   region only: **oblique y<300 = 22,199 changed px** (builder claimed 5,532 sampled
   every 2nd px; 22,199/4 ≈ 5,550 — reproduces), **plan = 36,434 @thr2** (builder
   claimed 9,128; /4 ≈ 9,109 — reproduces). The R13 failure mode (claims with 0
   changed pixels) is broken.
2. PANE CHECKER + GROUT ARE DEAD (the R13 defect's visual core). Plan mean adjacent
   |dL|: horizontal 5.9 → **0.0**, vertical 4.3 → **1.4** (same transects on both
   renders). The per-row tone profile of the plan roof (x245-475) is piecewise-FLAT:
   y168-204 = (38,38,42) exactly, y206-241 = (109,105,98), y243-280 = (85,84,79),
   y282-354 = (109,105,98), y355-393 = (139,135,125). No vertical seams, no
   tri-tone panes, no grout cross-lines. The sag/overlap fix worked: row boundaries
   show only isolated ≤1-px sliver specks (`r14-dots-6x.png`) that read as faint
   stitch dots, not grout.
3. "LIFTED TONE / TOP FACES CATCH LIGHT" IS FALSE IN THE RENDER. The rib stripe
   renders **(85,84,79) — DARKER than the field (109,105,98)** (plan rows y243-280
   vs y206-241). Code check (`shells/enclosed.ts:395`): `roofRib =
   mixColor(roofDeep, mixColor(canvasFold, PALETTE.wool, 0.35), 0.45)` mixes 45% of
   the near-black deep tone into the rib — the tone went DOWN, not up. In this
   baked-shading engine the 0.15-voxel raise brightens nothing (top-face shading is
   orientation-based, not height-based); the material tone was the only lever and it
   was pulled the wrong way. The R13 fix asked for the rib ABOVE the bay field.
4. "RIB CADENCE EVERY 3RD ROW" DELIVERS ONE RIB — construction bug, confirmed in
   render and code. Rows run ix0..5 (pz 0,4,8,12,16,20); `isRib = ix % 3 === 2`
   hits ix2 and ix5, but ix5 (pz=20) is swallowed by the front-hem branch
   (`pz >= roofSpanZ - roofStep*0.5`, checked first, line 404). Render: the band
   y282-354 is 73 px ≈ TWO rows of identical field tone (109,105,98) — the second
   rib renders as plain field. Plan-squint sees one dark stripe among five slabs.
5. PLAN-SQUINT READ: the solar-array checker is gone; what remains is a **layered
   lid — five flat horizontal slabs of unrelated tones** (near-black rear slab 4.6
   voxels wide at L≈38, field 3.4v at L≈106, rib slab 4.6v at L≈84, an 8-voxel
   double-wide field slab, light hem 4v at L≈137) with hard straight boundaries
   (`r14-plan-roof-3x.png`). Calm, yes; taut canvas, partially; **fabric draped over
   tubes, no** — nothing on the top reads as a tube under tension (no thin ridge
   line, no dish-and-crest contrast in width). The near-black rear slab (L38 against
   L106 field, a 68-L step on one straight line) reads as a hole at the north edge,
   not a shadowed hem.
6. OBLIQUE READ: roof is broad flat slabs with a faint raised step where the rib is
   (`r14-ridge-5x.png`) — the step is visible but reads as a seam, not a tube. The
   eave story is genuinely better: the roof plane dropped to H-0.7 and now tucks
   UNDER the proud pipe frame (`r14-eave-4x.png`) — canvas tied under rails, real
   construction logic, the best structural read on the piece.
7. NON-REGRESSION HOLDS IN SUBSTANCE, FAILS AS A CLAIM. "No other change… all
   byte-stable from R13's closed state" is pixel-false: **2,377 changed px inside the
   R13-named mat region (x407-486, y313-395)**; mat tones re-rolled ±3-6 per pixel
   (e.g. (465,345) (91,85,74)→(75,70,64)) because removing the roof's per-cube
   `rand()` dither draws re-rolled the shared rng stream — exactly the carry-forward
   lesson from R13. The light story SURVIVES the re-roll: dark-filter recipe on the
   mat region gives warm@8 1437→**1453**, warm@30 0→0, dark 3109→3112 (warm@15
   351→54 purely from re-rolled pixels straddling the threshold); the per-row mean
   r-b ramp still rises from ~1 into the room to **15.0 at the mouth foot** (R13:
   17.3), and the gold pool core is intact — max r-b **139 at (391,417)** vs R13's
   (391,416), bright (242,203,103)-family tones persisting at the zipper-post foot.
   Spill-tray strip (plan y410-427, 344 px @thr5) shows only the declared rim move;
   curb, tray corners, shadow all intact (`r13-tray-3x.png` vs `r14-tray-3x.png`).
8. SILHOUETTE UNCHANGED: piece bbox thr25 — oblique (172,150)-(526,470) →
   (173,148)-(525,471) (≤2 px), plan (222,158)-(489,427) → (223,159)-(488,426)
   (≤1 px). No floaters introduced: the dropped roof connects to the wall top course
   under the pipe run at every eave checked; rib cubes overlap the field rows.

DEFECTS (one family; sub-items ordered by impact):

1. RIBS DO NOT READ AS STRUCTURE — the roof's own claim ("fabric draped over tubes,
   structure carried by the ribs alone") is not in the pixels. The plan shows zero
   rib identity: one 4.6-voxel-wide dark stripe, indistinguishable from an arbitrary
   panel band, on a field of flat slabs. Fix, all three parts:
   a. Fix the cadence bug — the second rib row (ix5/pz20) is overridden by the hem
      branch. For this 6-row roof land two ribs mid-field explicitly (e.g. ribs at
      ix2 and ix4: `roofRowIx % 2 === 0 && roofRowIx > 0`), so the plan shows a
      periodic structure, not one orphan stripe.
   b. Give ribs the LIGHT voice R13 asked for and make them THIN: keep rib-row cubes
      at field tone (or +5-8% lift max) and add a thin raised crest per rib row —
      cubes s≈1.2-1.6 at rowTop+0.15 with a lifted tone (pixel target: rib top face
      ≥ (125,121,110), i.e. LIGHTER than the 109 field) → a ~1-1.5-voxel bright line
      in plan with wide field around it. Optional but recommended: 0.5-1v darker
      crease flanks beside each crest for the ridge-and-dish signature. Contrast in
      WIDTH (thin ridge, wide field) is what "draped over a tube" needs — a
      row-wide recolor can never read as a tube.
   c. Soften the rear black slab: mix `roofDeep` further toward `canvasField`
      (0.5 → ~0.75) or narrow it to a ~1.5-2v edge band; target plan L ≈ 60-75 so
      it reads as a shadowed rear hem, not a 68-L hole.
   VERIFY WITH PIXELS (both views, named region + filter): the plan per-row profile
   should show exactly two narrow light rows (width ≤ ~1.5v) on an otherwise uniform
   field, rear band L ≥ 60; oblique changed-px count in the roof region reported.
2. Claim discipline (binding, second offense class this round): "lifted tone" and
   "byte-stable" were both pixel-false. Run the changed-px diff on the named region
   before asserting any tone/stability claim; when removing `rand()` draws mid-file,
   name the downstream rng-stream re-roll in the claim (R13 carry-forward lesson,
   now demonstrated twice).

Round summary: the roof finally changed (22k/36k px) and the checker+grout defect
named in R10-R13 is verifiably dead — plan horizontal |dL| 5.9→0.0, no seams, no
slivers beyond 1-px stitch specks. What keeps the piece at REVISE is narrow and now
fully diagnosed: the ribs (one, not two — cadence bug; darker, not lighter — tone
mix) don't exist as structure, and the top reads as five flat slabs with a stark
black rear band instead of one canvas sheet over tubes. The interior light story
(ramp + gold core) survived the rng re-roll and remains the piece's strongest asset.

Carry into wave 2: (1) the R13 pixel-claim lesson needs one more line — REMOVING
rng draws is as disruptive as offsetting them; any change to the draw count in a
shared stream re-rolls every downstream dither and must be claimed as such. (2)
"Raised geometry catches light" is not a lever in a baked-shading engine — tone is
the only plan-visible voice a raised cube gets.
