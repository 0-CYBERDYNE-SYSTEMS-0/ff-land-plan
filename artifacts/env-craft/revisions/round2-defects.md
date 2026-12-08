# ROUND-2 DEFECT LISTS (from fresh critic reviews of round-1 renders)

Builders: your piece failed its blind craft review. Fix the numbered defects
(bigger visual impact = lower number = do it first), re-render, and hand back
for a NEW fresh critic. Constraints from BUILDER-BRIEF.md still apply in full
(determinism, no lights, tests green, bounded loops, footprint clamps).

---

## shell-tunnels (src/creative/environments/shells/tunnels.ts)

### unit-shell-hoophouse — REVISE
1. Film skin reads as a perforated waffle quilt with random brightness noise
   (every ~2-voxel cube edge visible; brightness flickers between
   double-layer bright and single-layer gray). FIX: make the skin continuous —
   overlap film cubes (size ≥ pitch*1.25) or one flat pane patch per bay;
   uniform single-layer coverage so brightness stops flickering; keep sag as
   deliberate per-bay scallop only.
2. Interior bleeds through the 0.32-opacity film as large brown blotches over
   half the roof (end-wall planks + soil read as dirt streaks). FIX: raise
   opacity toward 0.55 and/or brighten the film tint so interior reads as
   faint silhouette (hoops/purlins yes, soil/planks no).
3. Roll-up vent reads as a missing-film hole: roll bar invisible, gathered
   bundles read as 3-4 scattered lumps. FIX: continuous roll-bar tube,
   unbroken gathered-film bundle cylinder along the whole edge, unbroken dark
   crease strip; narrow the slot to a deliberate vent band.
4. Sterile flat light. FIX: baked warm tint on sun-facing film cubes, cooler
   tint on shaded flank, faint warm pool tint on beds under the ridge
   (vertex tints only).

### unit-shell-coldframe — REVISE
1. Lid cross glazing bars are dotted lines of separated cubes (step ~1.4 vs
   cube 0.9) and pitch rails read crenellated. FIX: continuous members —
   step ≤ cube size (s ≈ step), unbroken wooden lines riding the pitch.
2. Plan view: interior is gray murk — tilled bed doesn't read from above.
   FIX: lighten/warm the soil mix under glass + visible furrow-row banding
   (alternating light/dark rows along bed length).
3. No mood. FIX: warm tint on sun-facing glass cubes, cooler toward hinge
   side, faint bright band along the ridge (vertex tints only).
4. Vent gap under-reads. FIX: prop lid slightly higher; darken/brighten slot
   faces so the open gap casts a readable shadow band along the front wall.

---

## shell-enclosed (src/creative/environments/shells/enclosed.ts)

### unit-shell-tent — REVISE
1. Mylar lining reads as randomly sized gray blotches (camouflage), no
   crease direction or seam cadence. FIX: vertical order — crease striations
   aligned along Y with fixed period, taped seam columns on regular cadence
   (proud, brighter, cross-tabs), tone variance capped to 2 close silver
   tones; hot flecks small and rare.
2. Zipper column is a bare dark pole connected to nothing (in plan it's an
   unexplained black blob outside the curb). FIX: horizontal rolled-canvas
   bundle along the full mouth edge at floor level so the pole lands on
   fabric; widen/brighten the slider; push the peel flap INTO the room with
   deeper curl + bright lining underside; plan mouth should show one clear
   interrupted edge.
3. Roof/outer canvas reads as sterile flat black slab; open top is a void.
   FIX: raise tone separation (canvasFold/canvasDeep/seam visible), proud
   top hem ridge, visible corner webbing straps, pole crossbar/light rail
   under the open top.
4. No atmospheric light. FIX: enlarge glow flecks ~2x, cluster them upper
   center where a lamp would hang, faint unlit warm/pink wash row on upper
   foil.
5. Plan-view debris: merge pole foot pads + corner caps with the curb into
   one continuous outline; consistent flap block sizes so it reads as one
   hanging sheet.

### unit-shell-indoor — REVISE
1. Reflector panels read as drywall spackle patches / taped paper (the
   grow identity carrier!). FIX: proud header strip or frame edge per panel,
   brighter specular field with fixed-period crease striation, tape-tab
   crosses at seams, glow flecks clustered ON the panels.
2. Blackout curtain reads as a painted black hole. FIX: fold depth ±1.2
   voxels with strong crest/valley tone separation, thicker brighter header
   rail with brackets, hem-weight blocks, curtain slightly proud of the
   wall with an AO shadow line (also fixes plan-view lumps).
3. Glow seam reads as floating dots. FIX: continuous thin bright line
   hugging the curtain edge + short warm falloff onto adjacent floor/wall;
   enlarge junction-box LED.
4. Conduit circuit sub-readable, roughens silhouette. FIX: continuous
   thicker tube (s ≥ 1.2) clearly below the top plate, regular proud saddle
   clips, visible drop into the junction box.
5. Outlet plate is sub-pixel specks. FIX: enlarge/recontrast or relocate.

---

## shell-industrial (src/creative/environments/shells/industrial.ts)

### unit-shell-warehouse — REVISE (container PASSED — preserve it!)
1. Hall's only door is invisible from outside: roll-up assembly is an
   interior appliqué on a fully solid -X wall (no opening cut). FIX: skip
   the wall cubes across the door span (|z| ≤ doorHalf) so curtain/frame
   read as a real opening from both sides, or carry curtain + yellow frame
   + lintel through to the exterior wall plane.
2. Floor tape floats by construction (y=1.9, s=0.85 → bottom ≈1.48, ~15 cm
   above grade) — hard-axis violation in walk mode. FIX: drop tape to the
   grounded band (center y ≈ 1.0-1.2) like the wear/oil cubes.
3. Wall field crushes to black at distance (tone jitter only registers at
   3x zoom). FIX: lift panel field lightness ~8-10% or add a lighter break
   course so cladding reads as metal panels, not voids.
4. Skylight strips read as opaque cream boards from the interior oblique
   (read correctly in plan). FIX: shift pane tone cooler/more translucent
   (raise glass ratio, drop white mix).

---

## int-benches (src/creative/environments/interior/benches.ts)

### unit-bench — REVISE
1. Lower shelf reads as a rubble pile (~40 gappy half-size cubes with air
   between). FIX: continuous board runs like the top (pitch ≤ cube size),
   sitting visibly ON steel cross bearers.
2. Slat top drainage gaps read in BOTH axes → waffle grid. FIX: each slat
   run continuous along x (pitch ≤ s); honest gaps only between runs in z.
3. Sterile vitrine. FIX: dress as a working potting bench — seed tray, a
   few pots on top, pots/tools on the shelf, one soil-spill or twine
   accent. Sparse and meaningful.

### unit-flood-table — REVISE
1. Water sheet is a perforated digital-camo mosaic (s 1.1 at 1.5 pitch).
   FIX: continuous water (size ≥ pitch); rib read via subtle tone band IN
   the water, not holes through it.
2. Floaters: downpipe bottoms ~0.5 voxel above floor; "suction hose" is 3
   detached specks. FIX: extend downpipe to a floor elbow / pump inlet;
   one continuous hose run touching both ends.
3. Water tone spatially random. FIX: tone by distance-to-wall (deep center
   → lighter edge); cluster glints along one light direction.
4. Sterile empty tray. FIX: a few net pots or seedling trays seated in the
   water.

### unit-nft-bench — REVISE
1. Collector gutter hangs cantilevered past the bench end; black return
   stub stops ~1.2 voxels short of the barrel lid (return path ends in
   mid-air). FIX: support the gutter on brackets rising from end frame or
   barrel skids; extend the stub to land on the drum lid.
2. Pump LED is one s-0.35 voxel hidden behind the drum — invisible; no
   light story at all. FIX: readable LED on the camera-facing side;
   subtle unlit water-glint strip inside each gully slot (the nutrient
   film).
3. Lettuce is a uniform studded carpet at identical pitch; the ~2.5% slope
   is invisible. FIX: vary plant height/width (a few large harvest-ready
   heads, 1-2 empty net pots); make the slope read (~1.6 voxels fall over
   the span or exaggerated manifold drop).
4. Gully field: occasional scuffed/dirty channel cube for weathering.

### unit-dwc-raft — REVISE
1. Liner is a monolithic black slab dominating ~30% of the footprint;
   outer faces have zero construction logic. FIX: rib relief stepping
   proud in lighter charcoal, UV-faded sheen band under the lip, corner
   return folds; consider thinning the wall ring ~0.5 voxel so white
   decks dominate.
2. Lip/wall dither lands as irregular gray blotches. FIX: structured
   bands — bright rolled lip, mid wall field, darker base course, ribs
   as deliberate rhythm.
3. Air-pump LED invisible (s 0.3, side face). FIX: camera-facing side,
   ~0.5 voxel bigger; let one foam pocket carry a brighter unlit glint
   cluster.
4. Vary raft board tone per board (one weathered board); 1-2 lettuce
   heads larger/harvest-ready.

---

## int-racks (src/creative/environments/interior/racks.ts)

ROOT CAUSES (fix these two and most defects die):
(A) LED lit voxels are constructed UNDER their own dark channel/deck, so
from any above-horizon camera the fixtures read as dark hardware —
canopy bar = "dashed line of black blobs"; inter-tier bars ~70% dark.
(B) The grow-spectrum pool mixes HUE without lifting VALUE: warm tiers
turn crops khaki/olive; pink tiers turn them dusty rose-BROWN (dead).
Plan view is materially worse than baseline (baseline had a vivid green
grid; now pale beige blocks + black spine line).

### unit-rack-row (warm) — REVISE
1. Drop the lit diffuser/core fully proud BELOW the channel (diffuser
   y-0.1/s0.6, core y-0.45/s0.35, protruding ≥ half a voxel) so bright
   pixels dominate the dark hardware from above; narrow dark module
   joints so the run reads as one continuous lamp.
2. Saturate the spectrum: glowWarm → amber (~0.35 white mix; core
   near-white). Pool must LIFT luminance with visible falloff (bright
   center under bar, dim at aisle edge); keep base greens saturated
   (drop extra leafDark mix) — warm tiers read sunlit-golden and vivid.
3. Canopy bar: expose glow + add mid standoff or visible top rail so the
   top edge reads as a line of light, not floating blobs.
4. Deck edge trim: continuous folded-edge tone with rare flecks (stop the
   alternating dark/light dash pattern).
5. Plan: lit bar = brightest continuous line in the footprint; tray tops
   carry a visible bright-center gradient; restore crop/pan contrast.

### unit-rack-row-pink — REVISE
1. Cap pool strength on greens (~0.3-0.35) and bias toward a BRIGHT
   pink-tinted green (lift value) — vivid magenta-washed lettuce, never
   brown.
2. Spectrum: push diffuser toward saturated red-violet/fuchsia; core
   near-white pink, wide and proud of the channel (per root cause A).
3. Sow tray sprouts take the same pool tint (slightly weaker) so
   everything glows magenta coherently.
4. Canopy black-blob read — same fix as warm defect 3.

### unit-wire-shelf — REVISE
1. LED exposure on all three runs (diffuser/core proud below the
   channel); saturate glowWarm toward real amber (cut white mix ~half).
2. Visible warm pool on the trays (value lift + falloff) so the shelf
   glows as a unit.
3. Reduce black mass: sleeves s≈0.45 in steel (not steelDark); castors
   dark gray — glow becomes the highest-contrast element.
4. Tray read: lower/flatten rim lips; raise mound fill → full green
   canopy in a white pan.

---

## int-climate (src/creative/environments/interior/climate.ts)
(dehumidifier PASSED — preserve it exactly)

### unit-duct-run — REVISE
1. Hanger straps terminate in bolted collar plates… in empty air ("three
   floating squares on sticks"). FIX: span the three collar plates with
   one galvanized unistrut/cable-tray channel (single long bar at
   strap-top height) so hangers visibly fix to shared structure.
2. Tube is perfectly straight; real flex duct sags. FIX: shallow catenary
   on ring centers (~0.3 voxel drop mid-span between straps, ~0.5 at the
   unsupported mouth, zero at straps) keeping segmentation.
3. Louver plate under-reads (slat rows near-invisible, plate outweighs
   the tube). FIX: slat x-step ~0.25 with size ~0.7 + dark shadow gap
   behind blades; trim plate half-extent toward ~1.5.
4. Damper accent too quiet. FIX: dark mounting plate behind the lever;
   bump knob beads ~0.45.

### unit-controller-panel — REVISE
1. Backplate renders as separated bricks (0.85 cubes on 0.9 pitch — gaps
   shimmer apart). FIX: overlap plate cubes (size ≥ pitch, e.g. 0.95 on
   0.9) or continuous per-row slabs with deliberate darker joint seams;
   keep corner bolts proud.
2. Silhouette reads as a dark box on sticks. FIX: weatherhood/sloped cap
   or cable-gland bundle where conduits enter; hub fitting where conduit
   meets the junction box.
3. Status LEDs sub-pixel. FIX: size ~0.42 with a dark recess ring per LED.
4. No glow spill. FIX: dim screen-tinted voxels on the bezel lip and the
   enclosure face below the screen.

### unit-fabric-pot — REVISE
1. Value compression: feltDark/feltMid/feltLight all black↔charcoal —
   reads as speckled black blob. FIX: bias tones by angle (sun half
   feltLight → true mid-grey, shaded half feltDark), deterministic dither
   only at the transition — must read as a LIT cylinder.
2. Handles are nubs half-buried in the rim. FIX: true arcs — 5-6 beads in
   a semicircle rising ~0.8 above the rim, bead size ≥ 1.1.
3. Seam invisible. FIX: stitch tone ≥2 value steps lighter, proud seam
   column full wall height, catching the light side.
4. Wow/cloned pair. FIX: stage the pair — wet-dark drip patch on the big
   bag's soil, or an ID tag on a handle loop, or a settle-lean on the
   small bag.

---

## int-ground (src/creative/environments/interior/ground.ts)

### unit-floor-styles — REVISE (per-style)
- SOIL (near-pass): plan reads as wood planks (uniform crest height,
  regular rows). FIX: vary crest height per run (+1/+0.5/dug-out), taper
  1-2 crest runs out mid-length, wobble ±1.5 with per-row phase drift.
  Wet blotch: weight darkening into valley cells + densify damp sheen
  specks inside blotch radius.
- CONCRETE: reads as dark asphalt; oil stains invisible on it. FIX: lift
  base slab to concreteLight-centered; continuous bead ribbons (overlap
  ≥ bead size) so joints read unbroken in plan; widen crack cubes to
  0.35-0.45 with darker halo cells at bends.
- GRAVEL (biggest gap): plan reads as tile mosaic (one centered stone per
  cell, flat binder squares between) with a cool blue-lilac cast; worn
  path unreadable; boulders read as dropped dice. FIX: cluster stones 2-4
  per cell with overlap, leave some cells bare; warm-shift stone tones
  (mix toward gravel/warm 0.2-0.3); real worn path = lighter binder +
  smaller flusher stones + transition rows; sink boulders ~20% and
  cluster near rim/path bends.
- MYLAR: reads as a white tray with raised rim (seams land 1.5 voxels from
  the rim, closing a rectangle); field ~85% empty flat pale gray; hot
  flecks sub-pixel. FIX: distribute seams to subdivide the FIELD (centered
  offsets, ≥2 voxels open foil each side); per-panel tone steps ±8-10%
  luminance + 2-3 broad sheen bands along the long axis; 15-20 flecks at
  0.4-0.6 voxels clustered near seams; sparse crease lines + one
  scuffed/corner-lifted area + mid-field tape patches.

### unit-tape-lines — REVISE
1. Dashes are square cubes → read as gold LEGO studs, and end caps make
   barbells. FIX: flatten to strips (length ~1.4-1.8, width ~0.5-0.6,
   height ~0.15-0.25 — sub-voxel thin plates are allowed); cap inline
   (narrower same-height continuation), keep wear variance + drift;
   bump chipped fragments to ~0.25-0.35 so they still read.
