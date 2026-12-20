# SPEC: FarmFriend Land Studio v1 (Interactive Map Picker, Real 3D Sloped Terrain, Landscape Features & Storm/Earthwork Simulation)

- **Status:** Approved & In Progress (2026-12-20)
- **Baseline:** `land-sims` @ `ff613cb` (`restore-point/pre-land-studio-20261220`)
- **License:** `AGPL-3.0-only` (clean-room TypeScript from published algorithms and public APIs — zero copied code from third-party repos).
- **New npm dependencies:** **0** (zero-dep Esri/OSM slippy map, zero-dep TIFF/UTM/hydrology/Green-Ampt storm solver, zero-dep canvas canopy detector).

---

## 1. User-Facing Pillars

1. **Frictionless Parcel & Climate Picker (`#/farms/new`, `ParcelMapPicker.tsx`, `FarmForm.tsx`, `Dashboard.tsx`):**
   - Search street addresses (Nominatim), cities (Open-Meteo), OR paste raw `lat, lng` coordinates; click **Use My GPS**; OR pick from **8 Climate Sandbox Presets** (real US locations with dramatic/realistic terrain, soil, weather) + plain-English climate matcher (*"snowy mountain slope"*, *"mild wet valley"*), plus a flat blank sandbox toggle.
   - Interactive zero-dep slippy satellite map (**Esri World Imagery** + **OSM Streets** + **Hybrid**, all CORS `*`) where users click to move their parcel and drag handles to size it up to **400×400 m (~40 acres)** with automatic `cellM` scaling (`0.25 m` ≤60 m, `0.5 m` ≤120 m, `1.0 m` ≤240 m, `2.0 m` ≤400 m).
   - One-step **"Fetch real 3D terrain, satellite & treeline on create"** (ON by default for outdoor farms), plus a welcoming **"Start on Real Land"** CTA on Dashboard.

2. **Global Terrain, Satellite Aerial & Real Landscape Feature Detection (`terrainFetch.ts`, `satelliteTiles.ts`, `landscapeDetect.ts`):**
   - **Elevation:** US **USGS 3DEP (1 m)** primary → global **Open-Meteo Elevation API** (`10×10` grid, CORS `*`) automatic fallback so ANY coordinate on Earth gets real 3D slopes.
   - **Satellite Aerial:** US **USGS NAIP Plus** primary (12 s timeout) → global **stitched Esri World Imagery** (`crossOrigin="anonymous"`, CORS `*`) automatic fallback so EVERY parcel gets a crisp satellite drape in seconds.
   - **Landscape Features:** Best-effort OSM Overpass (`overpass-api.de` → `overpass.kumi.systems`, 8 s timeout) for forest edges, trees, roads, waterways, and buildings, ALWAYS paired with fast client-side satellite RGB canopy/treeline/road detection (`detectFeaturesFromRgba`) so forest edges and landmarks appear reliably even on unmapped rural acreage.

3. **Real Visible 3D Sloped Terrain & Satellite Drape (`terrainField.ts`, `realGround.ts`, `atmosphere.ts`, `structures.ts`, `plants.ts`, `animals.ts`, `dressing.ts`, `agronomicLens.ts`, `landscapeFeatures.ts`, `siteWorld.ts`, `World3D.tsx`):**
   - Shared `TerrainElevationField` (`FLAT_TERRAIN_FIELD` default when flat/enclosed → 100% backward compatible with all 709 existing tests).
   - Displaces outdoor `realGround.ts` heightfield mesh + smooth vertex normals + meadow grass + raised/in-ground beds (with hillside foundation skirts) + structures/barns/greenhouses (with hillside plinth skirts) + plants + animals + props + `agronomicLens.ts` drape + `SiteCampus3D` + seamless `atmosphere.ts` valley border taper (`borderOffsetAt`).
   - Instant 3D **Surface Mode** toggle: **Natural PBR** | **Satellite** | **Hybrid**, plus `1× / 2×` vertical relief toggle and toggleable **Detected Forest Lines, Roads & Waypoints** (instanced trees seated on DEM + draped road ribbons).
   - Sloped raycasting in `use3DEditor.ts` (`terrainField.raycastTerrain`) so 3D clicks, building placement, and earthwork brushes hit exact hills.

4. **Interactive Land Actions, Storm Runoff Simulator & Smart Advisor (`earthworks.ts`, `stormSim.ts`, `landAdvisor.ts`, `LandStudioPanel.tsx`):**
   - Non-destructive 3D earthwork brushes (**Cut Swale**, **Dig Pond**, **Raise Berm**, **Grade Flat Pad**, **Smooth**, **Plant/Clear Trees**) with live 3D mesh update, Undo/Redo/Reset, **Baseline / Planned / Difference** views, and cut/fill `m³` totals persisted inside `ff-pro-terrain` IndexedDB (never bloating `ff-pro:v1` `localStorage`).
   - Clean-room **Green-Ampt + D8 Runon Storm Simulator** (`stormSim.ts`) parameterized from the farm's real `SoilProfile` (`Ksat`, texture, `AWC`, restriction depth) with 5 presets (`1" Rain`, `3" Heavy Storm`, `5" Extreme`, `Snowmelt`, `Live Forecast`), mass-balance closure `< 0.5%`, shimmering animated 3D captured water surfaces (`buildStormWaterOverlay`), storm runoff/ponding lenses, and before-vs-after Baseline vs. Planned impact metrics (with ±50% screening uncertainty disclosure).
   - **Zero-Key Smart Site Advisor** (`landAdvisor.ts`) recommending the best building/greenhouse pad, contour swale, catchment pond, and windbreak with 1-click preview/apply + optional BYOK/Ollama Q&A.

---

## 2. Hard Invariants
1. **Zero changes** to `src/lib/sim/**`, `src/lib/renderPlan.ts`, `src/lib/db.ts`, `src/lib/workspaceBackup.ts`, `src/creative/**`, `package.json`, `MEDIA_DB_VERSION`, `countLocalMedia()`, or `ff-pro:v1` `localStorage` schema.
2. **All 709 existing unit tests & 4 golden sim snapshots remain green** (new 3D builder params strictly optional, defaulting to `FLAT_TERRAIN_FIELD`).
3. **Zero `Math.random()`** in `src/lib/geo/**` or new `src/three/**` builders; **zero `three` imports** in `src/lib/geo/**`; 100% Node/Vitest-safe.
4. **Lazy `three-*.js` and `World3D-*.js` chunks preserved** in production builds.
5. **No auto-fetch network calls on passive Blueprint route loads** (explicit click on `Fetch Satellite & Terrain` or explicit checkbox during `Create Farm`).

---

## 3. Parallel Team Execution Matrix (Herdr `hc`)

- **Wave A (3-way parallel, 0 file overlap):**
  - `t11j` (`codex` / `gpt-6.3-astra`): `src/lib/geocode.ts`, `src/lib/geo/climatePresets.ts`, `src/lib/geo/satelliteTiles.ts`, `src/lib/geo/landscapeDetect.ts`, `src/lib/geo/terrainFetch.ts` + unit tests.
  - `t125` (`agy` / `gemini-helium-high`): `src/lib/geo/earthworks.ts`, `src/lib/geo/stormSim.ts`, `src/lib/geo/landAdvisor.ts`, `src/lib/geo/terrainStore.ts` + unit tests.
  - `t129` (`agy` / `gemini-helium-high`): `src/three/terrainField.ts`, `src/three/landscapeFeatures.ts`, `src/three/realGround.ts`, `src/three/ground.ts`, `src/three/atmosphere.ts`, `src/three/structures.ts`, `src/three/plants.ts`, `src/three/animals.ts`, `src/three/dressing.ts`, `src/three/weather-fx.ts`, `src/three/siteWorld.ts`, `src/three/agronomicLens.ts` + unit tests.
- **Wave B (3-way parallel, 0 file overlap):**
  - `t11j`: `src/lib/plan.ts`, `src/components/farm/ParcelMapPicker.tsx`, `src/pages/FarmForm.tsx`, `src/pages/Dashboard.tsx`, `src/components/designer/GrowingWorldSetup.tsx`, `src/components/designer/SiteOverview.tsx` + tests.
  - `t125`: `src/components/designer/usePlanEditor.ts`, `src/components/designer/DesignerToolbar.tsx` + tests.
  - `t129`: `src/three/use3DEditor.ts`, `src/components/world/LandStudioPanel.tsx`, `src/components/world/World3D.tsx`, `src/components/designer/SiteCampus3D.tsx`.
- **Wave C (Validation & End-to-End Dogfooding):**
  - `t11k` (`prime-agent` / `glm-5.3-flash:max`, read-only): full Gate B/C/D audit (`typecheck`, `vitest`, `build`, `build:pages`, `build:beta`, `test:e2e`, `check:private`, `git diff --check`, lazy chunks, invariants).
  - `t11h` (Orchestrator): real blank-state Chrome-for-Testing dogfood walkthrough (Dashboard → Map Picker → Create Sloped Multi-Acre Farm → Real 3D Sloped Hills + Satellite Drape + Detected Treeline → Add Buildings → Land Studio Swale/Pad/Difference → 3" Storm Sim Water Fill), visual inspection of every capture, polish pass, final commits, and visual walkthrough guide.
