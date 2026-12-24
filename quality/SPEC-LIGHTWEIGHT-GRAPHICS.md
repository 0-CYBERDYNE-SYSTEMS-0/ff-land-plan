# FarmFriend lightweight graphics

Design proposal · 2026-12-23 · baseline `a9b8c58`

**Decision.** Start with three source images and one garden. Expand only when the improvement survives a blind comparison at normal viewing size and fits the budgets below. Fifteen masters is a ceiling. An unused slot costs nothing.

A grower should recognize the same tomato, basil and marigold in the library, the planting palette and North Meadow’s first raised bed. At walking height, backlit leaves should reveal their veins and the grass along the bed should break up the uniform lawn. From across the field, the planting pattern and simulation overlays should remain the strongest visual signals.

[Current library](../docs/readme/ui-crops.png) · [Blueprint](../docs/readme/plot-designer.png) · [World](../docs/readme/world-north-meadow.jpg)

## First decision point

1. Capture the unmodified build first. Use the same clean demo store, viewport, device scale, quality setting, date, weather, camera pose and animation time for each paired capture. Record the build SHA and device. Keep raw art and captures outside the shipped app.
2. Make one illustrated crop sheet, one leaf detail sheet and one meadow detail sheet. Pilot tomato, basil and marigold from [Bed 1](../src/data/seed.ts#L182). Include parsley and rosemary as distractors for basil. Start with a single reference composition and review it at actual display size before filling a grid.
3. Show the library, palette, zoomed Blueprint and the same bed under clear noon, low side light and rain. Include a short moving orbit and a wind cycle. Compare with each enhancement switched off individually. Avoid changing exposure or camera framing between alternatives.
4. Ask three reviewers to identify basil among the herbs without labels and choose which bed looks more natural from randomized pairs. Require at least two correct identifications and two preferences for the new bed. Reject any clipping, halos, unstable wind, unreadable status overlays or budget failure. Keep only the improvements that pass. Record failures as well as wins.

This decision covers artwork inside existing screens. A dashboard redesign, new controls, new simulation behavior, additional weather systems and changes to the voxel showcase are out of scope.

## Art direction and production

Use finely drawn botanical silhouettes with a clear dominant shape, transparent edges, muted shadows and natural color. A tomato has a green calyx and red fruit, basil has broad opposed leaves, and marigold has a dense gold bloom. Keep names and metrics in accessible HTML. In 3D, use neutral, evenly lit detail with no baked sun, perspective, contact shadow or weather.

| Use | Master slots | Preparation and reuse |
|---|---:|---|
| Crop illustrations | 4 | Up to 25 isolated icons per sheet. Select 70 distinct crops and reserve spare cells for corrections. Repack small runtime icons independently of source grids. |
| Leaf detail | 2 | Separate broad and narrow leaf patterns. Reuse grayscale vein and surface variation across compatible curved meshes. |
| Meadow | 1 | Blade striations and tip variation on existing grass. Test in motion before adding detail to flowers. |
| Orchard and woodland | 1 | Share canopy edge detail across existing leaf cards. Check the horizon for repetition. |
| Ground litter and surface wear | 2 | One sheet each for scattered organic detail and subtle wear. Restrict placement to compatible surfaces. |
| Water and mist | 1 | Reuse masks for existing effects. Drive intensity from weather and enclosure state. |
| Distant landscapes | 2 | Optional far silhouettes for demo scenes only. Preserve the procedural sky, parallax and mapped terrain. |
| Wildlife | 2 | Optional distant wing cycles. Keep nearby animated rigs. Render from existing rigs first if that avoids new art. |
| **Maximum** | **15** | **Pilot masters count toward the total.** |

Use the private MFLUX service for development trials when available. Confirm authenticated inference and usable grid size on one sheet before estimating throughput. A healthy endpoint alone proves neither. No automatic cloud fallback. A paid generation run requires an agreed spending cap. Track attempts, including rejects, separately from accepted masters. Never submit grower photos, coordinates or plans.

Use a fixed guide grid, isolated subjects, gutters and a common scale. Check each cell for identity, missing parts, overlap and unintended text. Regroup rejects on a correction sheet. For animated strips, fix the pivot, pose guides and frame order, then inspect the loop and seam. Trim, normalize, pad against mip bleed and preview against light and dark backgrounds. Keep a source record with model, seed when available, rights, approved mapping, processing and final bytes. Ship only optimized derivatives and attribution.

## Integration boundaries

- **Crop art.** Map built-in crops by stable slug, independent of sort order. Keep names, color and current fallback for custom or unavailable art. Start with [Crops](../src/pages/Crops.tsx) and [CropPalette](../src/components/designer/CropPalette.tsx). Reuse the same images wherever possible. Cover both the grid and Recent row. Keep the mapping separate from crop records and frozen replays. Ship no full-resolution originals. Require zero icon requests or embedded icon payload on Dashboard.
- **Blueprint.** Preserve colored cells below the current 16 px icon threshold. Use an optional, default-off [render option](../src/lib/renderPlan.ts) for same-origin decoded art in the interactive view only. Invalidate the [static layer](../src/components/designer/usePlanEditor.ts#L1010) when art becomes ready or changes. Never request an image per cell. Keep dashboard miniatures, PNG export and 3D ground tiles unchanged. Exercise fallback before decode, after failure and offline.
- **Plants.** In [plants.ts](../src/three/plants.ts#L200), modulate existing leaf detail only. Preserve the [UV channel contract](../src/three/realPlants.ts#L11) for fruit, wood and flowers. Avoid double-strength procedural veins. Use a stable template lookup and keep wind, stress, moisture, snow, stage and distant silhouettes intact.
- **Meadow.** Keep blade UV height intact for rooted wind in [realGround.ts](../src/three/realGround.ts#L1229). Compute separate sampling coordinates. Isolate the tuft material from wildflowers sharing the shader helper. Fade fine detail with distance. No new geometry per blade or material per instance.
- **Trees and terrain.** Reuse the [leaf card cache](../src/three/pbrAssets.ts#L430) for orchard and valley trees. Inset tile UVs and preserve sRGB color and alpha coverage across mip levels. Leave the matching ground detail on both sides of the plot boundary intact.
- **Loading.** Resolve URLs through Vite’s base path. Load world art only in relevant scenes and reuse shared resources. Preserve the no-DOM path, current first frame and procedural fallback. Dispose owned resources on teardown. Never put art in plan data, backups or browser storage records. No runtime AI, new service, model download or client dependency.

## Release gates

These are proposed limits on **additional** resources, measured against the baseline with identical dependencies, flags, server and cache settings. A smaller result is better. The pilot earns no automatic allocation for later sheets.

| Measure | Pilot | Full rollout |
|---|---:|---:|
| Added initial transfer per Dashboard, Crop Library or Blueprint cold visit | < 100,000 bytes | < 300,000 bytes |
| Added shipped files plus growth of existing bundles | ≤ 750,000 bytes | ≤ 8,000,000 bytes |
| Additional resident World textures including mipmaps | ≤ 12 MiB | ≤ 32 MiB |
| New World texture requests in 2D | 0 | 0 |
| New draw calls for leaf and tuft detail | 0 | 0 |

- Extend the [Pages smoke](../tests/pages-smoke.spec.ts#L227) beyond JS and CSS status to verify decoded images and encoded byte counts. Build each revision under `/ff-land-plan/`. Measure each entry route separately in a fresh Chromium context, cache disabled, with external weather stubbed identically. Capture same-origin HTTP response bytes via CDP from before navigation through visible content, image decode and two seconds of network quiet. Include HTML, CSS, JS, fonts, atlases and lazy imports. Compare the median of three visits per route. Record a separate direct World load and first usable frame. Report raw preview and compressed delivery separately.
- Compare the [beta file inventory](../tools/generate-beta-manifest.mjs#L118) with the runtime art mapping. Reject unused files, duplicate copies and source grids. Count shipped bytes from production output, including files under public. Sum new art plus positive bundle growth by logical entry, ignoring renamed hashes. Exclude unrelated deletions from the credit. Retain a file list and byte totals. The [R-11 timing test](../tests/beta-qualification-extended.spec.ts#L271) cannot establish the byte limit.
- Estimate texture allocation from dimensions, format and mip levels. Two 1024-square RGBA8 sheets with full mip chains take about 10.7 MiB together. A smaller download alone does not reduce that allocation. Check disposal after five World switches. Reject growth after warm-up.
- On the same hardware compare three warmed 30-second camera runs in North Meadow and Market Field. Record frame time, draws and triangles. Require median p95 frame time within 10% of baseline. Verify real WebGL Chrome and Safari, including a mobile device. Headless timings do not qualify.

## Implementation checks and rollback

Run `npm run typecheck`, `npm test`, `npm run build`, `npm run build:beta`, `npm run test:e2e` and `npm run check:private`. Add tests for catalog mapping, failed decoding, cache refresh, route byte deltas and unchanged PNG exports. At 390 and 1440 CSS pixels, check keyboard selection, both themes, 15/16 px zoom boundaries, overlays, editing, undo and an offline reload. Check greenhouse interiors for stray outdoor detail. Verify no shader warnings, texture 404s or simulation snapshot changes.

If a sheet fails, remove its reference and derivative from the build and repeat the same checks. Existing rendering remains available throughout. Expand first to the remaining crop icons, then the single most visible outdoor improvement. Reassess the remaining slots against measured benefit before each release.
