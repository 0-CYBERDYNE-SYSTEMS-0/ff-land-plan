# SPEC: Minimal Outdoor Soils, Terrain & Hydrology (Phases 1–3 MVP)

- **Status:** Implemented & Verified (Phases 1–3 MVP; 2026-12-19)
- **Date:** 2026-12-18 (implemented & validated 2026-12-19)
- **Baseline:** `land-sims` @ `cb91473` (`restore-point/pre-outdoor-terrain-20261219`)
- **License:** `AGPL-3.0-only` (preserving FarmFriend's commercial dual-licensing option per `SPEC-WEATHER-SYSTEM.md`). **All new code MUST be authored clean-room in TypeScript** from published algorithms and public API docs below — do **not** copy or directly translate code from `zymazza/mazzap` (MIT), which serves strictly as architectural inspiration.
- **Dependencies added:** **0** npm packages, **0** Python/GDAL/Docker dependencies, **0** accounts, **0** API keys, **0** external CLIs.

---

## 0. Goal, Non-Goals & Locked Decisions

### Goal
Give outdoor FarmFriend plots the highest-value real-world site intelligence using minimal, idiomatic TypeScript that preserves FarmFriend's zero-install, local-first browser SPA:

1. **Phase 1 — Richer soils:** Upgrade `src/lib/soil.ts` from a single surface horizon to full multi-horizon + drainage/restriction USDA SDA/SSURGO records, add ISRIC SoilGrids WCS as a real global property fallback (while REST properties remain paused), and display the new read-only metrics in `SoilProfileCard.tsx`.
2. **Phase 2 — On-demand US aerial & DEM:** Add a pure-TS UTM + minimal classic TIFF decoder, a dedicated IndexedDB cache (`ff-pro-terrain`), and a one-click **Fetch US Aerial & Terrain** action inside the existing Blueprint Trace Photo popover (USGS NAIP Plus → existing `underlayStore.ts`; USGS 3DEP F32 DEM → `ff-pro-terrain`).
3. **Phase 3 — Pure-TS Tier-1 hydrology & real 3D lenses:** Compute deterministic Priority-Flood+ε, D8 flow direction/accumulation, Horn slope/aspect, TWI, and ponding depth (in a Web Worker with sync fallback), and wire them into `src/three/agronomicLens.ts` + `World3D.tsx` as 4 new lenses (`slope`, `flow`, `wetness`, `ponding`) plus terrain-driven `frost` pooling.

### Explicit Non-Goals (Deferred Beyond This MVP)
- **No `v1`–`v4` simulation changes:** Do not alter `src/lib/sim/*` replay, `soil-water.ts`, or golden snapshots. Keep `SoilProfile.awcMmPerCm` (shallowest surface horizon) and `SoilProfile.organicMatterPct` semantics unchanged for existing `usda-sda` callers.
- **No `ff-pro:v1` `localStorage` or `ff-pro-data` IDB schema changes:** Do not add rasters to `localStorage`, do not bump `DB_SCHEMA_VERSION` (`4`), and do not touch `workspaceBackup.ts` v2 or `Farm` / `PlanState` types.
- **No `renderPlan.ts` changes:** NAIP aerials reuse the existing opt-in `underlay` slot (already excluded from `renderPlanToPng` and 3D ground tiles, and loaded via local `Blob` URLs so exports can never taint). 2D heatmap rendering of hydrology grids is deferred.
- **No map-drawing library (Leaflet/MapLibre):** Phase 2 centers on the farm's saved `(farm.lat, farm.lng)` and `(plan.widthM, plan.heightM)` rectangle; users can already unlock/nudge/rotate/calibrate the trace underlay in Blueprint.
- **No sloped 3D terrain mesh displacement yet:** `realGround.ts` and `siteWorld.ts` stay flat in this MVP (deferred to Phase 5).
- **No `mupolygon` rasterization yet:** Raw `STIntersects` timed out at 15 s in live probing (deferred to Phase 1b using `SDA_Get_Mupolygonkey_from_intersection_with_WktWgs84`).
- **No CORS-blocked external APIs in browser:** `Copernicus GLO-30` S3 (global 30 m DEM) and `Daymet` (1 km North America daily weather) omit CORS headers and are deferred to Phase 4/6 via `src/server/`.
- **No `src/creative/**`, wildfire, LiDAR point-cloud, Meshtastic, QField, astronomy, or remote auto-fetch on page boot.**

### Locked Decisions & Open Tradeoffs
| # | Decision | Chosen Default | Alternative (if user prefers) |
|---|---|---|---|
| D1 | TIFF decoding | Zero-dep `src/lib/geo/tiff.ts` (~160 LOC) handling 3DEP uncompressed tiled F32 & SoilGrids deflate+predictor tiled I16 via `DecompressionStream('deflate')` | Add `geotiff` npm package (heavier bundle; defer unless Phase 4 needs LZW/COG range reads) |
| D2 | AOI selection | Single-click rectangle centered on `(farm.lat, farm.lng)` matching `(plan.widthM, plan.heightM)` | Embedded map polygon picker (Leaflet/MapLibre) — deferred |
| D3 | Terrain persistence | Separate refetchable IndexedDB `ff-pro-terrain` v1 with in-memory fallback; deleted on `deleteFarmMedia(farmId)` | Bump `ff-pro-media` v1 → v2 (risks `onblocked` tab upgrade and mixing user media with refetchable cache) |
| D4 | Global soil fallback | Include ISRIC SoilGrids WCS (`phh2o`, `sand`, `silt`, `clay`, `soc`, 0–5 cm) with fallback to existing classification-only REST | US-only USDA SDA expansion in Phase 1; add SoilGrids WCS later |
| D5 | License provenance | 100% clean-room TS from published literature (keeps dual-licensing clean, zero third-party notices required) | Direct MIT translation of `mazzap` routines (requires preserving MIT copyright notice) |

### Hard Invariants (Never Break)
1. **Zero `Math.random()`** in `src/lib/geo/*` or `src/three/agronomicLens.ts`.
2. **Node/Vitest-safe:** Every module under `src/lib/geo/*` and `src/three/agronomicLens.ts` guards `indexedDB`, `Worker`, `window`, and `document`.
3. **Byte-identical defaults:** When no terrain is loaded (`terrain` is `null`/`undefined`), `computeAgronomicLensField` for `moisture`, `vpd`, `frost`, and `snowpack` MUST produce identical output to `cb91473`.
4. **Explicit user gesture for GIS fetches:** Never fetch 3DEP or NAIP automatically on mount/route load. (`fetchSoilProfile` keeps its existing lazy React Query / run-creation trigger.)
5. **Local media contract intact:** `countLocalMedia()` in `src/lib/underlayStore.ts` keeps `{ underlays, voiceNotes, photos, total }` unchanged (pinned by `underlayStore.test.ts:177`).
6. **Lazy chunk boundary intact:** `three-*.js` and `World3D-*.js` stay lazy; do not import `three` anywhere in `src/lib/geo/*`.
7. **TS strict + zero unused locals/params:** `npm run typecheck` and `npm run check:private` stay green.
8. **Branch/PR hygiene:** Target `land-sims` (derived from `cb91473`); land on `main` only via green PR. Never touch untracked `marketing/farmfriend-demo/`.

---

## 1. Live-Verified External APIs & Credentials (2026-12-18)

**Accounts / keys / CLIs required:** None. All active Phase 1–3 endpoints below are free, keyless, and CORS-open (`*`).

| Source | Endpoint | Auth / Key | CORS (verified `Origin: https://example.com`) | Verified Payload & Quirks | Timeout / Retry | Terms |
|---|---|---|---|---|---|---|
| **USDA NRCS SDA** (US soils) | `POST https://sdmdataaccess.nrcs.usda.gov/Tabular/SDMTabularService/post.rest` | None | `access-control-allow-origin: *` | `HTTP/2 200`. Send `URLSearchParams({ format: 'JSON+COLUMNNAME', query })` so `+` encodes as `%2B` (unencoded `+` fails with XML 400). Errors return XML even when JSON requested. Multiple major components can match a `mukey` — filter client-side to the highest `comppct_r` `cokey` (tie-break: lowest numeric `cokey`). | 20 s, 1 retry | Public domain (US federal) |
| **ISRIC SoilGrids WCS v2.0.1** (global soils) | `GET https://maps.isric.org/mapserv?map=/map/<prop>.map&SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=<prop>_0-5cm_mean&FORMAT=image/tiff&SUBSET=Long(min,max)&SUBSET=Lat(min,max)&SUBSETTINGCRS=...4326&OUTPUTCRS=...4326` | None | `access-control-allow-origin: *` | `HTTP 200`, ~605 B for 2×2 tile. Classic LE TIFF, **tiled 256×256**, `BPS=16`, `Comp=8` (deflate), `Pred=2` (16-bit horizontal diff), `SampleFmt=2` (int16). MapServer `DescribeCoverage` reports dummy `uom="W.m-2.Sr-1"`; use official ISRIC v2.0 divisors (`÷ 10`): `phh2o` → pH, `sand`/`silt`/`clay` → `%` (`g/100g`), `soc` → `g/kg`. Verified Fontainebleau `(48.40, 2.60)` → `[53, 53, 54, 52]` = pH 5.2–5.4. | 15 s, 0 retries (falls back to classification REST) | CC-BY 4.0 (display attribution in UI) |
| **USGS 3DEP Elevation** (US DEM) | `GET https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage` | None | `access-control-allow-origin: *` | `HTTP/2 200`, ~66.7 KB for `≤128×128`. Classic LE TIFF, **tiled 128×128**, `BPS=32`, `Comp=1` (uncompressed), `SampleFmt=3` (IEEE float32). Works with `bboxSR=<utm>&imageSR=<utm>`. Measured 2.35 s, with occasional >15 s timeouts. | 25 s, 2 retries (exp. backoff 1.5 s, 3 s) + `AbortSignal` | Public domain (US federal) |
| **USGS NAIP Plus** (US aerial) | `GET https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage` | None | `access-control-allow-origin: *` | `HTTP/2 200`, JPEG (`format=jpgpng`), 7.8 KB for 256×154. Measured up to 20.2 s (occasional >15 s timeouts). Fetch as `Blob` and persist locally. | 30 s, 2 retries (exp. backoff 1.5 s, 3 s) + `AbortSignal` | Public domain (US federal) |
| *Deferred: Copernicus GLO-30* | `copernicus-dem-30m.s3.amazonaws.com` | None | **None** (blocked in browser) | `HTTP 200` COG (`Accept-Ranges: bytes`). Deferred to Phase 4/6 via `src/server/`. | — | Copernicus open (attribution) |
| *Deferred: Daymet* | `daymet.ornl.gov/single-pixel/api/data` | None | **None** (blocked in browser) | `HTTP 200` CSV. Deferred to Phase 6 via `src/server/`. | — | Public domain (ORNL/NASA) |

---

## 2. Module & File Plan

### New Files (all under `src/lib/geo/`, zero external deps)

| File | Responsibility | Approx. Size |
|---|---|---|
| `src/lib/geo/utm.ts` | WGS84 ↔ UTM forward/inverse projection (published Transverse Mercator series, WGS84 `a = 6378137`, `f = 1/298.257223563`), UTM EPSG selection (`32600 + zone` N / `32700 + zone` S; standard Norway/Svalbard exceptions optional, reject `|lat| > 80`), and `buildFootprintGridSpec(lat, lng, widthM, heightM)` returning the cell-edge (`outer*`) and cell-center (`min*/max*`) geometry. | ~90 LOC |
| `src/lib/geo/tiff.ts` | Minimal async classic TIFF 6.0 decoder (`decodeSingleBandTiff(buffer: ArrayBuffer): Promise<DecodedTiff>`). Supports little/big endian (`II`/`MM`), magic `42`, single sample/pixel (`SPP=1`), striped (`273/278/279`) and tiled (`322/323/324/325`), `Comp=1` (none) & `Comp=8` (deflate via `DecompressionStream('deflate')`), `Pred=1` (none) & `Pred=2` (16-bit horizontal sample differencing per tile/strip row), `BPS=16|32`, `SampleFmt=1|2|3` (uint/int/float), and `GDAL_NODATA` ASCII tag `42113`. Rejects BigTIFF (`43`), multi-band, LZW, or out-of-bounds offsets with a descriptive `Error`. | ~180 LOC |
| `src/lib/geo/hydrology.ts` | Pure deterministic Tier-1 terrain hydrology (`computeHydrology(dem: Float32Array, width: number, height: number, xStepM: number, yStepM: number, options?: { restrictionDepthCm?: number | null }): HydrologyResult`) plus `sampleGridBilinear(values, width, height, u, v)`. Uses published algorithms: Priority-Flood+ε (Barnes, Lehman & Mulla 2014) in **`Float64Array`** (`epsilon = 1e-6` m, preventing `float32` ULP loss at high elevations like 1,600 m!) with separate true flat spill height for `pondingDepthM`; D8 steepest descent (O'Callaghan & Mark 1984); Kahn `O(n)` topological flow accumulation; Horn 3×3 slope/aspect on the **unfilled** DEM (clamped valid neighbors on edges); TWI `ln(a_spec / max(tan(slope), 1e-4))` (Beven & Kirkby 1979) + rank percentile `twiPct ∈ [0, 1]`; `relElev01 ∈ [0, 1]` across valid cells; optional `seepScore` (`Float32Array | null`) only when `restrictionDepthCm` is finite and `< 120`. | ~240 LOC |
| `src/lib/geo/hydrology.worker.ts` | Module Web Worker mirroring `src/lib/sim/ensemble.worker.ts` (`{ type: 'run', ... }` → `{ type: 'result', ... }` / `{ type: 'error', message }`), transferring typed-array buffers back cleanly. | ~40 LOC |
| `src/lib/geo/hydrologyClient.ts` | `computeHydrologyAsync(...)`: runs synchronously when `width * height <= 4096` or `typeof Worker === 'undefined'`, otherwise spawns `hydrology.worker.ts` with `AbortSignal` and terminates on settle/abort. | ~55 LOC |
| `src/lib/geo/terrainFetch.ts` | `fetchUsTerrainAndAerial(params, { signal, fetchImpl })`: checks broad US bbox (`lat ∈ [17, 72]`, `lng ∈ [-180, -64]`, returning `{ status: 'outside-coverage' }` without throwing when outside), fetches 3DEP F32 DEM + NAIP Plus JPEG `Blob` in parallel (`Promise.allSettled` so partial success works), applies timeout + retry backoff (2 retries on network/5xx/429), clamps DEM to `2..256` per axis at `>= 1.0 m/cell` and NAIP to `64..1024` per axis preserving aspect ratio, validates finite elevations (`-500 <= z <= 9000`), and assigns `resolutionWarning: 'small-plot' | null` when `Math.max(widthM, heightM) < 40 || Math.max(xStepM, yStepM) >= Math.min(widthM, heightM) / 10`. | ~190 LOC |
| `src/lib/geo/terrainStore.ts` | Refetchable IndexedDB cache (`ff-pro-terrain`, schema v1, store `terrain`, key `farm:${farmId}`) with automatic `Map` fallback when `indexedDB` is unavailable. Exports `saveTerrain`, `loadTerrain`, `deleteTerrain`, `clearTerrainCache`, `isTerrainStale(record, lat, lng, widthM, heightM)`, and dispatches `window.dispatchEvent(new CustomEvent('ff-terrain-updated', { detail: { farmId } }))` when saved/deleted (guarded for Node). | ~130 LOC |

### Existing Files Modified (Surgical Only)

| File | Exact Change |
|---|---|
| `src/lib/soil.ts` | Add additive optional fields to `SoilProfile` (`mukey?`, `horizons?`, `rootZoneAwcMmPerCm?`, `hydrologicGroup?`, `drainageClass?`, `aws0150Cm?`, `bedrockDepthMinCm?`, `waterTableDepthAnnMinCm?`, `waterTableDepthAprJunMinCm?`, `floodingFrequency?`, `hydricPct?`, `ksatUmPerS?`, `organicCarbonGkg?`, `propertiesSource?: 'usda-sda' \| 'soilgrids-wcs' \| 'soilgrids-class-only'`). Combine SDA lookup into one `URLSearchParams({ format: 'JSON+COLUMNNAME', query })` query joining `mapunit`, `muaggatt`, `component` (`majcompflag = 'Yes'`), and `chorizon`; group to top `comppct_r` `cokey`; keep `awcMmPerCm` and `organicMatterPct` populated from the shallowest surface horizon (unchanged!). Add pure helper `integrateRootZoneAwcMm(horizons, rootDepthCm)`. Bump localStorage `CacheBlob.v` from `1` → `2` (transparently re-fetching stale `v: 1` entries on next visit). For non-US points, run `fetchSoilgridsWcs` (`phh2o`, `sand`, `silt`, `clay`, `soc` at `0-5cm_mean` over a `±0.0025°` box, using `decodeSingleBandTiff` and dividing by `10`, ignoring values `<= 0` for `phh2o` and all-zero texture; leaving `organicMatterPct: null` and `awcMmPerCm: null`) in parallel with existing classification-only lookup so name + properties merge cleanly. |
| `src/components/weather/SoilProfileCard.tsx` | Render a compact read-only "Hydrology & depth" grid (hydrologic group, drainage class, flooding frequency, hydric %, bedrock depth, water table annual / Apr–Jun, surface `Ksat` in `mm/hr` = `ksatUmPerS * 3.6`, `0–150 cm AWS`, and `Organic carbon (g/kg)` for SoilGrids) showing only non-null rows; add a collapsible horizon depth table (`depth`, `texture`, `AWC`, `Ksat`, `pH`, `OM`); append honest provenance (`ISRIC SoilGrids (250 m modeled, 0–5 cm)` when `propertiesSource === 'soilgrids-wcs'`). |
| `src/lib/underlayStore.ts` | Add optional fields `source?: 'upload' \| 'usgs-naip'`, `georefEpsg?: number`, `fetchedAt?: string` to `UnderlayMeta`. Inside `deleteFarmMedia(farmId)`, lazily call `const { deleteTerrain } = await import('@/lib/geo/terrainStore'); await deleteTerrain(farmId);`. Do **not** change `MEDIA_DB_VERSION` or `LocalMediaCounts`. |
| `src/components/designer/usePlanEditor.ts` | Add `applyUnderlayBlob(blob: Blob, meta: UnderlayMeta, toastMessage?: string)` sharing the object-URL + `saveUnderlayBlobWithStatus` code with `uploadUnderlay`, plus `terrain`, `terrainLoading`, `terrainError`, `terrainStale`, `fetchSiteTerrainAndAerial()`, `cancelSiteTerrainFetch()`, and `clearSiteTerrain()`. Load `StoredTerrain` on `[farmId]` mount (and recompute stale flag when `plan.widthM/heightM` or `farm.lat/lng` shifts by `> 0.5 m` or `> 0.0001°`). |
| `src/components/designer/DesignerToolbar.tsx` | Inside the existing `Trace Photo Underlay` popover (only when `surface === 'outdoor'`), add a compact **US Site Data** block: `Fetch US aerial & terrain` button (turns into `Cancel` while fetching), inline partial-success/error/outside-US note, `Stale — refetch` pill when footprint/coords changed, `resolutionWarning` pill when small plot, compact 1-line summary (`elev min–max m · max slope ° · max ponding cm`), and `Clear terrain` button. |
| `src/three/agronomicLens.ts` | Extend `AgronomicLensMode` with `'slope' \| 'flow' \| 'wetness' \| 'ponding'`. Add optional `terrain?: TerrainLensData \| null` to `AgronomicLensInput` and include `terrain?.key ?? ''` in `update()`'s signature. Sample `terrain` bilinearly at plan cell centers `(x + 0.5) / cols, (y + 0.5) / rows`. Keep `moisture`/`vpd`/`frost`/`snowpack` **byte-for-byte identical** when `terrain` is absent; when `terrain` is present outdoors, replace the `frost` `drift` term with deterministic terrain cold-air pooling `clamp01((1 - relElev01) * 0.65 + twiPct * 0.35 + (pondingDepthM > 0.02 ? 0.15 : 0))` (still `0` when `temp > 4` and attenuated on enclosed surfaces). Suppress the 4 terrain lenses on enclosed surfaces and `roofs`. Update alpha encoding `scale` for `slope` (`35`), `flow` (`Math.max(2, terrain.maxLogFlowArea)`), `wetness` (`1`), `ponding` (`0.5`). |
| `src/components/world/World3D.tsx` | Add `slope`, `flow`, `wetness`, `ponding` entries to `LENSES` (reusing the existing `?fflens=` DEV hook and legend bar). Load `StoredTerrain` on `[farmId]` and `ff-terrain-updated` events (or synthesize a deterministic tilted bowl with a central depression when `import.meta.env.DEV && readLaunchParams().get('ffterrain') === 'demo'`). Pass `terrain` into `lensOverlayRef.current.update(...)` and include `terrainKey` in its effect deps. Disable the 4 terrain `<option>` items when enclosed or no terrain is loaded (with `title="Fetch US terrain in Blueprint (outdoor) first"`). Emit a hidden DEV-only `#ff-terrain-probe` span reporting `source,w,h,minElev,maxElev,maxSlopeDeg,maxPondingM,warning,lens`. |

---

## 3. Core Contracts & Coordinate Conventions

### 3.1 Frozen Half-Cell Grid Contract (`src/lib/geo/utm.ts`)
- World/scene axes match `World3D` and `renderPlan.ts`: `+x = east`, `-z` (2D `-y`) `= north`, `row 0 = northernmost row`, `col 0 = westernmost col`.
- **Cell-edge footprint (`outer*`)** — passed as `bbox` to both USGS 3DEP and NAIP `exportImage` (`bboxSR = epsg`, `imageSR = epsg`):
  - `outerMinX = -widthM / 2`, `outerMaxX = widthM / 2`, `outerMinY = -heightM / 2`, `outerMaxY = heightM / 2` (in UTM: add `originEasting`, `originNorthing`).
- **Cell-center grid (`min*/max*`)** — for a DEM of `(width, height)` cells:
  - `xStepM = widthM / width`, `yStepM = heightM / height`.
  - Vertex `(col, row)` center sits at `(outerMinX + (col + 0.5) * xStepM, outerMaxY - (row + 0.5) * yStepM)`.
  - `minX = outerMinX + xStepM / 2`, `maxX = outerMaxX - xStepM / 2`, `minY = outerMinY + yStepM / 2`, `maxY = outerMaxY - yStepM / 2`.
- **Invariant:** Never set `minX === outerMinX` or map imagery to `minX..maxX` (avoids a half-cell registration shift).

### 3.2 `StoredTerrain` (`src/lib/geo/terrainStore.ts`)
```ts
export interface TerrainGeoref {
  epsg: number; // e.g. 32610
  utmZone: number;
  hemisphere: 'N' | 'S';
  originLat: number;
  originLng: number;
  originEasting: number;
  originNorthing: number;
  widthM: number;
  heightM: number;
  xStepM: number;
  yStepM: number;
}

export interface StoredTerrain {
  version: 1;
  farmId: number;
  source: 'usgs-3dep';
  fetchedAt: string;
  georef: TerrainGeoref;
  width: number;
  height: number;
  /** Row-major (row 0 = north), absolute meters (NAVD88/3DEP), NaN for nodata. */
  heights: Float32Array;
  minElevationM: number;
  maxElevationM: number;
  nodataCount: number;
  resolutionWarning: 'small-plot' | null;
  hydrology: {
    slopeDeg: Float32Array;
    aspectDeg: Float32Array;
    flowAreaM2: Float32Array;
    twi: Float32Array;
    twiPct: Float32Array;
    pondingDepthM: Float32Array;
    relElev01: Float32Array;
    seepScore: Float32Array | null;
    maxSlopeDeg: number;
    maxPondingM: number;
    maxFlowAreaM2: number;
  };
}
```

### 3.3 `SoilProfile` Additive Contract (`src/lib/soil.ts`)
```ts
export interface SoilHorizon {
  topCm: number;
  bottomCm: number;
  awcMmPerCm: number | null; // awc_r (cm/cm) * 10
  ksatUmPerS: number | null;
  sandPct: number | null;
  siltPct: number | null;
  clayPct: number | null;
  ph: number | null;
  organicMatterPct: number | null;
  cecCmolKg: number | null;
}
```
`integrateRootZoneAwcMm(horizons, rootDepthCm)` sums `max(0, min(bottomCm, rootDepthCm) - topCm) * awcMmPerCm` over valid overlapping horizons, returning `null` if no overlapping horizon has finite `awcMmPerCm`. (Does **not** alter `soil-water.ts` in this MVP.)

### 3.4 Resolution & Uncertainty Framing
- **3DEP:** Note `"1 m–10 m USGS 3DEP (~10 cm vertical RMSE where LiDAR-flown)"`. Show the `small-plot` warning pill whenever `max(widthM, heightM) < 40` or `max(xStepM, yStepM) >= min(widthM, heightM) / 10`.
- **Hydrology:** Screen-grade bare-earth geometry only (no infiltration, storm duration, or culvert/backwater routing in this MVP); flow paths and low spots are directional indicators, not engineered drainage volumes.
- **SoilGrids WCS:** Label `"250 m modeled (0–5 cm), CC-BY 4.0 ISRIC"`.

---

## 4. Implementation Waves & Verification Gates

### Wave Order (Sequential — Single Writer on `land-sims`)
- **Wave 1 (Geo primitives + Soils):** `utm.ts`, `tiff.ts`, `soil.ts`, `SoilProfileCard.tsx`, plus unit tests (`utm.test.ts`, `tiff.test.ts`, `soil.test.ts`).
- **Wave 2 (Terrain fetch + store + Blueprint UI):** `hydrology.ts`, `hydrology.worker.ts`, `hydrologyClient.ts`, `terrainFetch.ts`, `terrainStore.ts`, `underlayStore.ts`, `usePlanEditor.ts`, `DesignerToolbar.tsx`, plus unit tests (`hydrology.test.ts`, `terrainFetch.test.ts`, `terrainStore.test.ts`).
- **Wave 3 (3D lenses + DEV probe + Polish):** `agronomicLens.ts`, `World3D.tsx`, plus extended `agronomicLens.test.ts`.
- **Wave 4 (Breather & Independent Validation):** Full automated gates + live API smoke + Chrome-for-Testing CDP visual capture of `slope`, `flow`, `wetness`, `ponding`, and terrain-driven `frost` lenses. Stop and present to user before starting Phases 4–6.

### Required Verification Gates (Every Gate Must Pass Before Done)
- **Gate A — Unit Tests (offline, 0 network):**
  - `utm.test.ts`: round-trip accuracy `< 0.005 m` at Portland `(45.5101, -122.6901)`, Boulder `(40.00, -105.29)`, Paris `(48.40, 2.60)`, and Southern Hemisphere `(-33.86, 151.21)`; half-cell identity `maxX - minX === (width - 1) * xStepM` and `outerMaxX - outerMinX === widthM`.
  - `tiff.test.ts`: synthetic fixtures for (1) LE uncompressed tiled F32 with partial edge tile (matching 3DEP 64×64 inside 128×128 tile), (2) LE striped F32, (3) BE F32, (4) LE deflate + `Pred=2` tiled I16 (matching SoilGrids WCS), (5) `GDAL_NODATA` tag mapped to `NaN`, (6) rejection of BigTIFF / LZW / multi-band / truncated buffer.
  - `soil.test.ts`: mocked SDA single-request response with 2 major components ensures only top `comppct_r` `cokey` horizons are kept; `awcMmPerCm` still equals shallowest horizon; `integrateRootZoneAwcMm` clips cleanly across horizon boundaries; `v: 1` cache is ignored/replaced; XML error body returns `null`/fallback; mocked SoilGrids WCS applies `÷ 10` factors and merges with classification name; WCS failure falls back to classification-only without throwing.
  - `hydrology.test.ts`: (1) tilted plane at 1,600 m base elevation (verifies `Float64Array` `+1e-6` precision!), exact Horn slope/aspect, flow accumulation increases linearly downslope, `pondingDepthM === 0`; (2) closed bowl / pit produces exact `pondingDepthM` equal to rim-minus-floor (uncontaminated by `+ε`) and drains out through the lowest rim cell; (3) V-shaped valley concentrates `flowAreaM2` and `twiPct` along centerline; (4) `NaN` border/hole handling without infinite loops; (5) identical output across two runs (determinism); (6) `seepScore` is `null` when restriction absent or `>= 120 cm`, populated when `< 120 cm`.
  - `terrainFetch.test.ts` & `terrainStore.test.ts`: mocked `fetchImpl` tests outside-US coverage, partial success (3DEP succeeds, NAIP fails), retry on 503, `AbortSignal` cancellation, nodata/out-of-range elevation clamping, `small-plot` warning threshold, `fake-indexeddb` round-trip, in-memory fallback when `indexedDB` is `undefined`, `isTerrainStale`, and `deleteFarmMedia(farmId)` removing terrain while `countLocalMedia()` shape stays unchanged.
  - `agronomicLens.test.ts`: existing assertions untouched and passing; terrain-absent `frost` snapshot unchanged; terrain-present `slope`/`flow`/`wetness`/`ponding` mask roofs and enclosed surfaces, emit expected units/ranges, and terrain-present `frost` ranks a bowl bottom higher than its rim at `tempC = 1`.
- **Gate B — Repo Build & Static Gates:**
  - `npm run typecheck` (0 errors)
  - `npm test` (100% pass, all 4 golden snapshots unchanged)
  - `npm run build` (`three-*.js` and `World3D-*.js` remain lazy chunks)
  - `npm run build:pages`
  - `npm run build:beta` (manifest clean)
  - `npm run test:e2e` (Playwright smoke)
  - `npm run check:private`
  - `git diff --check`
- **Gate C — Clean-Room & Boundary Audit:**
  - Confirm `src/lib/sim/**`, `src/lib/renderPlan.ts`, `src/lib/db.ts`, `src/lib/workspaceBackup.ts`, `src/creative/**`, and `package.json` are unmodified (or any accidental touch is reverted).
  - Confirm `git diff` contains no copied code from `mazzap`, no `Math.random()`, and no `localStorage['ff-pro:v1']` writes.
- **Gate D — Visual Verification (Chrome-for-Testing CDP):**
  - Chrome binary verified at `~/Library/Caches/ms-playwright/chromium-1259/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`.
  - Start local Vite dev server (do not reuse/disturb `t9y` preview on `:4173`), navigate to `/?ffview=world&ffterrain=demo&fflens=<mode>&fffreeze=1#/farms/4/map` for `slope`, `flow`, `wetness`, `ponding`, and `frost` (plus `&ffweather=dawn-frost-dew` for `frost`), read `#ff-terrain-probe` + console errors (must be 0), and capture PNGs into `$(mktemp -d "${TMPDIR:-/tmp}/ff-terrain-qa.XXXXXX")` (never `/tmp` root). Inspect screenshots visually before declaring PASS.
- **Gate E — Optional Live-Endpoint Smoke (Manual/Node):**
  - One non-CI check hitting real Portland Farm 4 `(45.5101, -122.6901)` through `fetchSoilProfile` and `fetchUsTerrainAndAerial`, plus Paris `(48.40, 2.60)` through `fetchSoilProfile`, confirming non-null horizons, elevation `min < max`, NAIP `Blob.size > 0`, and non-null SoilGrids WCS pH/texture. (Skip/warn cleanly if offline or USGS transiently slow.)

---

## 5. Teammate Roles & `herdr-core` (`hc`) Execution Protocol

> **Environment note (2026-12-18):** Legacy `HERDR_ENV` is unset (`herdr` CLI is not active). This workspace runs under **`herdr-core` (`hc`)** with `HC_TERMINAL_ID=t11h` and two live, idle sibling terminals in `/Users/scrimwiggins/.herdr/worktrees/ff-land-plan/land-sims`. Do **not** launch extra subagents or touch unrelated terminals (e.g. `t9y`).

| Terminal | Role | Agent / Model | Permissions & Ownership |
|---|---|---|---|
| `t11h` | **Orchestrator** (Lead) | Antigravity | Owns this spec, dispatches waves sequentially, resolves ambiguities, inspects diffs/screenshots, runs final commit/checkpoint and reports to user. |
| `t11j` | **Implementer** (Worker) | `codex` (`gpt-6.3-astra`) | Single writer on `src/` during Waves 1–3. Implements only the files listed in §2 for the assigned wave, writes unit tests, runs `npm run typecheck` + targeted `vitest`. Does **not** run `git commit`, does **not** spawn subagents, does **not** install npm packages. |
| `t11k` | **Independent Validator** | `prime-agent` (`glm-5.3-flash`, `--thinking max`) | Strictly **read-only** on tracked repo files (writes scratch PNGs only under `$TMPDIR/ff-terrain-qa.*/`). Reviews `git diff` against §§0–4, runs Gate B/C/D checks, and replies with `PASS` or a typed defect list `{gate, file, line, severity, issue, repro}`. |

### Coordination Mechanics
1. Dispatch **one wave at a time** to `t11j` via `hc send t11j "..."`, then `hc wait t11j` (never `sleep`/poll; never run `t11k` until `t11j` finishes a wave).
2. Remind both `t11j` and `t11k` on first contact that they were resumed sessions — ignore prior conversation state and ground strictly in `quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md` and `git status` at `cb91473`.
3. After each wave, `t11h` reads `hc read --lines 120 t11j` + checks `git diff --stat`, fixes/routes defects if any, then sends Wave 1–3 combined diff to `t11k` for fresh independent validation.
4. Any `t11k` defect loops back to `t11j` with exact file/line + test proof, then re-validates on `t11k` before `t11h` summarizes for the user.

### Ready-to-Send Dispatch Briefs

**Wave 1 (`t11j`):**
> Fresh task in `/Users/scrimwiggins/.herdr/worktrees/ff-land-plan/land-sims` (ignore prior session context). Read `AGENTS.md` and `quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md`. Implement **Wave 1 only** (clean-room TypeScript, 0 new npm deps, no copied code from `mazzap`): `src/lib/geo/utm.ts`, `src/lib/geo/tiff.ts`, `src/lib/soil.ts`, `src/components/weather/SoilProfileCard.tsx`, and unit tests (`utm.test.ts`, `tiff.test.ts`, `soil.test.ts`). Keep `SoilProfile.awcMmPerCm` and `organicMatterPct` semantics unchanged for existing `usda-sda` callers and do not touch `src/lib/sim/**`. Run `npm run typecheck` and targeted `npx vitest run` on your tests plus `src/lib/localApi.sim-runs.test.ts`. Do not commit or spawn subagents. When done or blocked, notify `hc send t11h`.

**Wave 2 (`t11j`):**
> Continue `quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md` — implement **Wave 2 only** (clean-room TS, 0 new npm deps): `src/lib/geo/hydrology.ts` (Float64Array Priority-Flood+ε with separate flat spill height), `hydrology.worker.ts`, `hydrologyClient.ts`, `terrainFetch.ts`, `terrainStore.ts` (`ff-pro-terrain` v1), and surgical wiring in `src/lib/underlayStore.ts`, `src/components/designer/usePlanEditor.ts`, and `src/components/designer/DesignerToolbar.tsx`, plus `hydrology.test.ts`, `terrainFetch.test.ts`, and `terrainStore.test.ts`. Do not alter `LocalMediaCounts`, `MEDIA_DB_VERSION`, `renderPlan.ts`, `db.ts`, or `ff-pro:v1` `localStorage`. Explicit click only — never auto-fetch 3DEP/NAIP on boot. Run `npm run typecheck` and targeted vitest (including `underlayStore.test.ts`). Do not commit or spawn subagents. Notify `hc send t11h`.

**Wave 3 (`t11j`):**
> Continue `quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md` — implement **Wave 3 only**: surgical wiring in `src/three/agronomicLens.ts` and `src/components/world/World3D.tsx` (`slope`, `flow`, `wetness`, `ponding` lenses + terrain-driven `frost` pooling + disabled tooltips when unavailable + DEV `?ffterrain=demo` + `#ff-terrain-probe`), plus extended `src/three/agronomicLens.test.ts`. Preserve byte-identical behavior when `terrain` is absent and do not import `three` from `src/lib/geo/*`. Run `npm run typecheck` and `npx vitest run src/three/agronomicLens.test.ts`. Do not commit or spawn subagents. Notify `hc send t11h`.

**Wave 4 (`t11k`):**
> Fresh independent validation task in `/Users/scrimwiggins/.herdr/worktrees/ff-land-plan/land-sims` (ignore prior session context). Read `quality/SPEC-OUTDOOR-TERRAIN-AND-SOILS.md` and `AGENTS.md`. Stay strictly read-only on tracked repo files (put scratch PNGs under `$TMPDIR/ff-terrain-qa.*/`). Audit `git diff` against §§0–4 (clean-room, zero `src/lib/sim/**`/`renderPlan.ts`/`db.ts`/`src/creative/**`/`package.json` edits, half-cell math, Float64 Priority-Flood+ε, `countLocalMedia` intact, no `Math.random()`, no auto-fetch). Run Gate B commands (`typecheck`, `npm test`, `build`, `build:pages`, `build:beta`, `test:e2e`, `check:private`, `git diff --check`) and Gate D CDP capture via Chrome-for-Testing (`chromium-1259`) across `slope`, `flow`, `wetness`, `ponding`, `frost` (do not disturb port 4173). Report `PASS` or a typed defect list `{gate, file, line, severity, issue, repro}` via `hc send t11h`.
