# Lightweight Graphics — Provenance, Blind Evaluation & Release Gate Report

Spec: `quality/SPEC-LIGHTWEIGHT-GRAPHICS.md` · Baseline SHA: `a9b8c588620fd4b2a4b55733f858126f323f5e7c` · Date: `2026-12-23`

## 1. Baseline & Hardware Environment

- **Device:** Apple M4, 16 GiB RAM, macOS 27.0 (`ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)` on Chrome; `WebKit WebGL` on Safari/WebKit 27.2).
- **External Staging & Captures (never shipped in `public/` or `dist/`):** `~/.cache/ff-lightweight-graphics/{baseline,trials,masters,pilot-captures,full-captures}/`.
- **Unmodified `a9b8c58` Beta Artifact Baseline:** `59` files, `8,692,238` bytes (`sha256: 80d023c429075b8bae597b269508d77171dcbf9d46908e7e50489e50286c8a4c`).

## 2. Generation Ledger, MFLUX Trial & Master Source Record

- **Private MFLUX Development Trial (`$0.00`):** Authenticated Bearer-token inference verified on private M2 bridge (`http://100.72.41.118:4030/generate`, `FLUX.1-schnell` 4-bit, `1024×768`, `16` steps, `seed=42`, `104.3 s`), archived externally at `~/.cache/ff-lightweight-graphics/trials/mflux-trial-pilot-3x2.png` and reviewed at `36 px`, `20 px`, and `16 px` display sizes on light and dark backgrounds before multi-crop grid production. No grower photos, coordinates, or farm plans were ever submitted.
- **Accepted Production Masters (`8 / 15` master ceiling used; `~$1.12` of `$5.00` Nano Banana cap):** All production masters were generated via Google Gemini Nano Banana (`image-generator`, first-party redistribution rights compatible with `AGPL-3.0-only`, documented in `public/textures/LICENSES.md`):

| Master # | External Raw Grid (`~/.cache/ff-lightweight-graphics/masters/`) | Processing & Normalization | Shipped Runtime Derivative (`public/art/`) | Shipped Bytes |
|---:|---|---|---|---:|
| 1 | `master-01-crops-sheet1-raw.jpg` (`5×4`, 20 North Meadow & herb pilot crops) | Valley-gutter cut, border flood-fill + interior paper-pocket knockout, RGB de-fringing, `88 px` cell / `5 px` mip-bleed inset | `art/crops-atlas.webp` (rows `0..1`) | *(repacked below)* |
| 2 | `master-02-leaf-broad-raw.jpg` (`1:1` pinnate venation) | `512×512` Difference-of-Gaussians (`r=2.5..13 px`) major-vein extraction + `7 px` ridge dilation, exact `128.1` neutral mean (`@32×32 std=31.7`) | `art/world/leaf-broad.webp` | `37,504` |
| 3 | `master-03-meadow-detail-raw.jpg` (`1:1` blade striations) | `512×512` multi-octave (`r=9 px` ridge + longitudinal blade grain), exact `127.8` neutral mean (`@32×32 std=35.8`) | `art/world/meadow-detail.webp` | `87,112` |
| 4 | `master-04-crops-sheet2-raw.jpg` (`6×3`, 18 vegetable/grain/fruit crops) | Repacked into unified `10×7` `880×616` RGBA WebP (`cwebp -q 82 -alpha_q 90 -m 6`) | `art/crops-atlas.webp` (rows `2..3`) | *(repacked below)* |
| 5 | `master-05-crops-sheet3-raw.jpg` (`6×3`, 17 herb/flower/fungi/v5 crops + 1 spare) | Repacked into unified `10×7` `880×616` RGBA WebP | `art/crops-atlas.webp` (rows `3..5`) | *(repacked below)* |
| 6 | `master-06-crops-sheet4-raw.jpg` (`5×3`, 15 medicinal/houseplant/microgreen crops) | Repacked into unified `10×7` `880×616` RGBA WebP (all **70/70** built-in crops mapped by stable slug) | `art/crops-atlas.webp` (`880×616` total) | `177,310` |
| 7 | `master-07-leaf-narrow-raw.jpg` (`1:1` parallel grass/grain/allium veins) | `512×512` DoG (`r=1.6..9 px`) parallel-rib extraction, exact `127.9` neutral mean (`@32×32 std=20.5`) | `art/world/leaf-narrow.webp` | `24,266` |
| 8 | `master-08-canopy-orchard-raw.jpg` (`2×2` deciduous apple/woodland sprays) | Radially composited full-crown `512×512` sRGB RGBA cluster (`51.4%` coverage, `24 px` border inset, dark-leaf RGB de-fringe, manual alpha-coverage-preserving mip pyramid) | `art/world/canopy-orchard.webp` | `45,170` |
| **Total** | **8 masters (`7` spare slots unused at `$0` cost)** | **5 shipped runtime files** | `public/art/**` | **`371,362`** |

## 3. Pilot Blind 3-Reviewer Evaluation (Failures Recorded & Fixed Before Expansion)

Three independent reviewers in isolated terminals (`t13n` Gemini Helium, `t13j` GLM-5.3-Flash, `t13d` GPT-6.2-Sol/Codex) evaluated unlabeled herb lineups (`basil`, `parsley`, `rosemary`, `mint`, `thyme` on light & dark badges) and randomized `OPTION LEFT` vs `OPTION RIGHT` Bed 1 captures across Clear Noon, Low Sidelight, and Heavy Rain, plus zoomed Blueprint and 4-frame moving orbit/wind sequences:

1. **Round 1 (Failure Caught & Fixed):**
   - **Herb ID:** `3/3` (`100%`) identified `D = sweet basil` and all 4 distractors.
   - **Defects Caught:** Reviewer `t13n` rejected a tiny enclosed white background hole trapped between stems inside `Mint`; reviewers `t13j` and `t13n` caught a `4 px` panel crop offset and reported that single-band high-pass `leaf-broad` veins (`~3 px` wide at `512×512`) collapsed below perceptual contrast (`~1.5/255`) at Mip Level 4 (`32×32`) after AgX tone mapping.
2. **Round 2 (Intermediate Diagnostic Caught & Fixed):**
   - **Fixes Verified:** Enclosed stem-pocket knockout in `process-crop-sheet.py` resolved `Mint` (`3/3` icon cutout pass; `3/3` identified `E = sweet basil` under re-seed `20261224`, and `t13d` correctly picked `pilot_new` on `3/3` bed pairs).
   - **Remaining Issue Caught:** Camera pose looked NW out of the plot (framing bare exterior terrain instead of North Meadow's `MeadowGrassBlades` and placing the sun behind the camera so backlit leaf translucency `ffThrough` was `0`), and `MaxFilter` without pre-blur dilated 1 px capillaries instead of major secondary veins. Also fixed a `valerian` stem-pocket hole spotted during 70-crop dark-theme QA.
3. **Round 3 (Unanimous `3/3` Pass — Sealed Seed `20261225`):**
   - Upgraded `leaf-broad.webp` / `leaf-narrow.webp` with DoG primary/secondary vein isolation (`@32×32` diagonal lateral veins clearly resolved), pinned `performance.now()` across paired captures for bit-locked raindrops/wind/fauna, and framed Bed 1 across foreground `MeadowGrassBlades` into the Tomato + Basil + Marigold guild (`2272 px` symmetrical split).
   - **Unlabeled Herb ID:** **`3/3` (`100%`)** identified `D = sweet basil` (`A=rosemary, B=thyme, C=parsley, D=sweet basil, E=mint`).
   - **Randomized Bed 1 Preference:** **`3/3` (`100%`)** preferred `pilot_new` on **Clear Noon (`RIGHT`)**, **`3/3` (`100%`)** on **Low Sidelight (`LEFT`)**, and **`3/3` (`100%`)** on **Heavy Rain (`LEFT`)**.
   - **Defect Gate:** **`3/3` (`100%`) `PASS`** (0 clipping, 0 cutout halos, 0 wind/geometry tearing across `orbit-0..3`, crisp UI overlays).

## 4. Release Gates Summary (Pilot & Full Rollout vs `a9b8c58`)

### A. Cold-Visit Initial Transfer (`/ff-land-plan/`, Median of 3 Fresh Contexts, Cache Disabled)

| Entry Route | Baseline Raw | Full Rollout Raw | Raw Delta (Gate `< +300,000` B) | Baseline Gzip | Full Rollout Gzip | Gzip Delta | `/art/` Reqs | 2D World Tex Reqs (Gate `0`) | First Usable |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Dashboard (`#/`) | `2,262,395` B | `2,265,682` B | **`+3,287` B** | `665,401` B | `666,585` B | **`+1,184` B** | **`0`** | **`0`** | `250 ms` |
| Crop Library (`#/crops`) | `2,262,395` B | `2,445,155` B | **`+182,760` B** | `665,401` B | `845,040` B | **`+179,639` B** | `1` (`70/70` decoded) | **`0`** | `219 ms` |
| Blueprint (`#/farms/1/map`) | `2,262,395` B | `2,445,155` B | **`+182,760` B** | `665,401` B | `845,040` B | **`+179,639` B** | `1` (`70/70` decoded) | **`0`** | `238 ms` |
| Direct World (`/?ffview=world#/farms/1/map`) | `8,131,264` B | `8,518,088` B | `+386,824` B | `5,042,152` B | `5,420,064` B | `+377,912` B | `5` | `35` (3D World) | `916 ms` |

*(Pilot cold-visit deltas also passed `< +100,000` B: Dashboard `+3,764` B with `0` art requests; Crop Library & Blueprint `+62,711` B.)*

### B. Production File Inventory (`node tools/check-art-inventory.mjs --baseline ~/.cache/ff-lightweight-graphics/baseline/beta-manifest.json --mode full`)

- **Added `art/**` bytes:** `371,362` B (`5` files, `5` referenced, `0` orphans, `0` duplicate SHA-256s, `0` raw/master/source/trial grids).
- **Positive logical bundle growth (zero credit for deletions):** `+15,680` B (`cropArtManifest.js` `+1,789`, `main.js` `+719`, `main.css` `+27`, `slider.js` `+2,519`, `terrainField.js` `+2,350`, `World3D.js` `+6,941`, `SiteCampus3D.js` `+5`, `textures/LICENSES.md` `+1,330`).
- **Total additional shipped bytes:** **`387,042` B / `8,000,000` B (`4.8%` of Full Rollout ceiling; Pilot was `229,509` B / `750,000` B)**.

### C. World GPU VRAM, Draw Calls, 5× Disposal & Real Headed WebGL Performance

- **Resident World GPU Textures (including `4/3` mip chains):** `4 × 512 × 512 × 4 × (4/3)` = **`5,592,404` B (`5.33 MiB ≤ 32 MiB`** Full gate; Pilot `2.67 MiB ≤ 12 MiB`). Enclosed Greenhouse (`farm 7`) gates out `meadow-detail` (`4.00 MiB`); Mushroom Room (`farm 6`) loads `0 B`; 5× consecutive `World ↔ Blueprint` switches dispose all textures cleanly back to `0` resident bytes with `0` post-warmup growth.
- **New Draw Calls for Leaf & Tuft Detail:** **`0`** (North Meadow holds at `533` draws / `959,338` tris; Market Field holds at `390` draws / `1,400,963` tris).
- **3 × 30-Second Warmed Real Headed Metal WebGL Camera Runs (`1440×900`, non-headless):**
  - **North Meadow (`farm 1`):** Baseline median `16.7 ms` / median p95 **`18.2 ms`** vs Full Rollout median `16.7 ms` / median p95 **`18.4 ms`** (**`+1.1%`**, within `10%` gate; `60 FPS`, `0` shader/WebGL warnings).
  - **Market Field (`farm 4`):** Baseline median `16.7 ms` / median p95 **`18.3 ms`** vs Full Rollout median `16.7 ms` / median p95 **`18.3 ms`** (**`0.0%`**, within `10%` gate; `60 FPS`, `0` shader/WebGL warnings).
- **Real Headed Safari / WebKit 27.2 (`Desktop 1440×900 @2x` & `Mobile iPhone 390×844 @3x`):**
  - Desktop Safari/WebKit: `70/70` crop icons decoded, `60 FPS` (`median 17.0 ms`, `p95 20.0 ms`, `287` draws, `5.33 MiB`, `0` WebGL warnings).
  - Mobile iPhone Safari/WebKit (`390×844 @3x`, touch): `70/70` crop icons decoded, `61 FPS` (`median 17.0 ms`, `p95 19.0 ms`, `287` draws, `5.33 MiB`, `0` WebGL warnings).
- **Responsive & Functional Checks (`390 px` & `1440 px`, Light & Dark):** Verified keyboard selection, `15 px / 16 px` Blueprint zoom boundary, spacing/companion/sim overlays, brush editing + undo, unchanged PNG export, unchanged simulation snapshots (`143/143` Vitest files, `976/976` tests; `19/19` Playwright E2E tests), and offline reload.
