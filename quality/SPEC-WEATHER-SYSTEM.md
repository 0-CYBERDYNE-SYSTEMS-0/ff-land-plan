# SPEC: FarmFriend Photoreal Digital-Twin Weather System

**Status:** Approved & Active (Waves 0–5)  
**Baseline:** `feat/photoreal-world3d` @ `21662f7` (Three.js `r187`, WebGL2 `EffectComposer` + AgX + GTAO + UnrealBloom)  
**License:** `AGPL-3.0-only` (with commercial dual-licensing option; all new shaders authored clean-room in-house)  
**Locked Decisions:**
1. **Rendering Tier:** Option A — Native Three.js `EffectComposer` + Hillaire Rayleigh/Mie/Ozone sky + `suncalc` solar/lunar ephemeris + sun-stripped dynamic PMREM IBL + 3-layer weather clouds + clean-room coupled surface wetness/puddles/ripple-normals/single-source snow/model-locked snow capping/hoarfrost/ice-glaze/rain-on-glass + camera-wrapped GPU precipitation with enclosure exclusion + branching lightning + surface-aware procedural Web Audio.
2. **Weather APIs:** Tier-0 expanded Open-Meteo (full physical/radiation/cloud/soil variables, `minutely_15`, Ensemble, gapless archive→historical-forecast→forecast timeline) + NOAA NWS US severe alerts/METAR + NASA POWER fallback, behind pluggable `WeatherProvider` / `StationFeedAdapter` seams.
3. **Digital-Twin Ground Truth:** Local-first WeatherFlow Tempest / Ecowitt / Ambient CSV+JSON ingestion & deterministic site microclimate bias assimilation (`ΔT`, `ΔRH`, `windShelterFactor`), live cloud polling behind `VITE_API_BASE_URL`.
4. **Execution Protocol:** Herdr multi-agent Graph Engineering + 12-Scenario Weather Gauntlet + Recursive Self-Improvement (RSI) loop with monotonic metric ratchets and fresh-context independent validation.

---

## 1. Runtime Weather Computation Graph (DAG)

All meteorological data, sim drivers, and GPU uniforms flow strictly downstream through pure, deterministic transforms with zero hidden coupling or `Math.random()` in builders/sim:

1. **Sources (`src/lib/weather/providers/`):** Open-Meteo Forecast/15-min/Archive/Ensemble, NOAA NWS alerts, NASA POWER fallback, PWS/CSV observations, or Gauntlet preset override (`?ffweather=...`).
2. **Gapless Timeline & Bias Assimilation (`src/lib/weather/assimilation.ts`, `src/lib/sim/environment.ts`):**
   - 4-tier provenance ladder eliminating the 6-day ERA5 lag blind spot: `open-meteo-archive` (`<= today-6d`) → `open-meteo-historical-forecast` (`today-6d..today-1d`) → `open-meteo-forecast` (`today..today+15d`) → `era5-normals` / `nasa-power` / `default`.
   - Deterministic site microclimate bias fitting (`ΔT_min`, `ΔT_max`, `ΔRH`, `windShelterFactor`) from paired farm PWS/sensor observations vs NWP series, frozen into `RunConfig`.
3. **Canonical Weather Solver (`src/lib/weather/canonical.ts`):**
   - Pure function projecting live `WeatherCurrent` OR `(DailyEnvironment[], dayIndex, timeOfDay, lat, lng)` into ONE `CanonicalWeatherState` tensor covering all **28 WMO codes** across **14 visual/physical regimes**:
     `clear`, `partly-cloudy`, `overcast`, `dawn-dew`, `hoarfrost`, `fog`, `rime-fog`, `drizzle`, `rain`, `freezing-rain`, `thunderstorm`, `hail`, `snow`, `snowpack-clear`, `heatwave-drought`, `night`.
   - Computes real solar/lunar azimuth, altitude, and lunar illumination phase via `suncalc` (honoring `?fftime` override when specified for verification).
   - Computes Magnus-Tetens dew point, VPD, wet-bulb estimate, wind 2D vector `(windX, windZ)` + gust envelope, 3 cloud layers `(low, mid, high)` + convective storm index, snow accumulation/melt mass balance, surface porous wetness, puddle fill level, frost rime, ice glaze, and lightning strike frequency.
4. **9-World Enclosure Microclimate Router (`src/lib/weather/enclosure.ts`):**
   - Partitions `CanonicalWeatherState` into `(exterior, boundary, interior)` for `open-field | garden-beds | greenhouse-glass | hoophouse | cold-frame | grow-tent | grow-room | warehouse-vertical | container-farm`.
   - Exterior drives sky/clouds/outside precip/roof snow; boundary drives rain-on-glass droplets, dew-point glazing condensation, and muffled roof-rain acoustics; interior guarantees **0 indoor precipitation & 0 indoor puddles**, attenuated wind, and Vanthoor thermal coupling.
5. **World3D Synchronized Sinks (`src/three/`):**
   - `materials.ts`: expanded zero-alloc `WORLD_WEATHER_UNIFORMS` shared across ALL shaders (`uWorldTime`, `uSunDir`, `uSunColor`, `uMoonDir`, `uMoonIntensity`, `uWindVec`, `uGustPhase`, `uWindStrength`, `uCloudOffset`, `uCloudCover3`, `uConvective01`, `uCloudShadowStrength`, `uWetness`, `uPuddleFill`, `uRainRate`, `uSnowCoverage`, `uSnowDepthM`, `uFrostRime`, `uIceGlaze`, `uLightningFlash`, `uLightningDir`, `uExclusionRect`, `uHasExclusion`, `uWeatherDebugMode`).
   - `sky.ts` + `engine.ts`: Hillaire-inspired Rayleigh+Mie+Ozone sky dome + `0.53°` limb-darkened sun disc + moon disc + cloud-masked starfield + throttled sun-stripped dynamic PMREM IBL (Safari/SwiftShader fallback preserved) + 5-term veil audit toggles.
   - `clouds.ts`: 3 concentric weather-driven layers (cirrus / mid altostratus-altocumulus / low cumulus-stratus-cumulonimbus with storm darkening & internal lightning scatter) sharing exact `uCloudOffset` + `uWindVec` with terrain/foliage cloud shadows.
   - `weatherSurface.ts` + `realGround.ts` + `realStructures.ts` + `plants.ts` + `water.ts` + `atmosphere.ts` + `shells/{greenhouse,hoophouse,coldframe}.ts`:
     - Clean-room porous albedo darkening, staggered puddle roughness collapse + analytic expanding concentric ripple normals, single-source terrain snow displacement + finite-difference normals + crystal sparkle, model-locked upward-facing snow capping (zero snow on vertical walls!), hoarfrost rim & ice glaze, directional cohesive wind waves across grass/crops/trees, pond raindrop ripples + wind chop + winter ice crust, animated sliding raindrops + condensation fogging on greenhouse/hoophouse/coldframe glazing.
   - `weather-fx.ts`: Full rewrite — zero `Math.random()`, zero CPU particle loops, camera-wrapped GPU `InstancedBufferGeometry` for rain/drizzle/snow/hail with enclosure/roof exclusion mask, sky-occluded procedural crown splashes, altitude-decaying world-space ground mist/fog banks, and deterministic branching HDR lightning bolts + flash light.
   - `audio.ts`: Surface-aware procedural Web Audio (soil vs glass/poly vs metal rain resonance, wind gust formants, hail clicks, distance-delayed thunder crack + sub-bass roll, weather/time/season-gated birds & crickets).

---

## 2. Deterministic Test Hooks & 12-Scenario Weather Gauntlet

All query hooks are placed BEFORE `#` (wouter contract):
- `?ffweather=<presetId>` — forces one of the 12 canonical Gauntlet presets.
- `?ffweatherDbg=<mode>` — switches shader diagnostic view (`final | wetnessMask | puddleRipples | snowMask | snowNormals | frostMask | cloudShadow | veilAudit`).
- `?fffreeze=1` — freezes GPU weather clock at `t = 12.5 s` for deterministic captures.
- `#ff-weather-probe` (DEV-only hidden DOM span) — reports `regime`, `sunDir`, `windVec`, `wet`, `puddle`, `rain`, `snow`, `frost`, `ice`, `lightning`, `precipCount`, `excluded`, and provenance tags.

### Gauntlet Matrix (`tools/weather-gauntlet.mjs`)
1. `clear-noon` (Farm 1) — `diffuse/direct ~ 0.12–0.18`, crisp shadows, zero veil, 0 precip.
2. `golden-hour` (Farm 1) — low `suncalc` arc (`~8°`), warm transmittance, backlit leaf SSS.
3. `dawn-frost-dew` (Farm 1) — low valley mist + crystalline hoarfrost rim on upward turf/beds/leaves.
4. `dense-fog` (Farm 1) — `visibility = 120 m` altitude-decaying fog, preserved near-bed local contrast.
5. `light-drizzle` (Farm 1) — porous darkening & early roughness drop, **0% puddle ripple mask**.
6. `heavy-rainstorm` (Farm 1) — slanted GPU streaks, puddles + analytic ripples, sky-occluded splashes, pond ripples.
7. `thunderstorm-hail` (Farm 1) — dark cumulonimbus, branching HDR lightning + flash, hail bounce, strong gust sway.
8. `snowfall-accumulation` (Farm 1) — GPU swirling snow, displaced ground snow + non-flat normals, model-locked roof/bed caps, **0% vertical-wall snow**, frozen pond rim.
9. `freezing-rain-glaze` (Farm 1) — icy clearcoat specular glaze without white snow mask.
10. `heatwave-drought` (Farm 4, 4,000-cell field) — turbid dusty horizon, desiccated soil, dust motes, draw/FPS within budget.
11. `clear-night-fullmoon` (Farm 1) — real `suncalc` moon lighting, starfield, glowing lanterns.
12. `greenhouse-storm-interior` (Farm 7 Venlo Glass) — exterior storm + sliding raindrops & condensation on glass + roof snow outside; **0 indoor rain particles & 0 indoor puddles**.

---

## 3. Verification Gates & RSI Ratchet Laws

- **Gate A (Vitest):** `npm test` + `npm run typecheck` + `npm run build` + `npm run build:pages` + `npm run test:e2e`.
- **Gate B (Quantitative Telemetry):** Chrome-for-Testing CDP captures + `measure.py` (`p1`, `8×8` local contrast, radial glow, veil audit, diagnostic mask checks).
- **Gate C (Temporal Stability):** 6-frame stepped orbit + `0.3 px` flicker sweep (zero box-edge pop, zero snow slide, coherent wind direction).
- **Gate D (Perf & Safari Safety):** Worst-case draw-call delta `<= +8`, desktop `>= 55 FPS`, zero WebGL console warnings/errors, Safari/SwiftShader safe fallback, `three-*.js` lazy chunk preserved.
- **Gate E (Independent Blind Validator):** Separate Herdr validator (`agy-validator-ff`) inspects renders + metrics + diffs with zero author bias, emitting a typed defect graph `{scenario, owningLayer, defectClass, metricDelta, severity}`.
- **RSI Ratchet:** Own-layer fixes only (never mask lighting/fog defects in `CinemaGradeShader`); any regression on a previously passing scenario or test gate rejects the patch and records a permanent lesson below.

---

## 4. Lessons Ledger (Append-Only RSI Memory)

- *(L00)* Never copy GPL reference shaders verbatim into a clean-room codebase; derive ripples/wetness/droplets from first-principles physics/math.
- *(L01)* Never change `waterSurfaceLayout(cellM)` math (pinned by `voxelOptimize.test.ts`), never touch `src/creative/**`, and never pass `userData.photoreal === true` materials through `upgradeVoxelMaterial`.
- *(L02)* Keep `pbrAssets.ts` and all new `src/three/weather*.ts` modules 100% Node/Vitest-safe (no unguarded `document`/`window`/`Image` access).
- *(L03)* Open-Meteo soil/UV/visibility/cloud-layer variables are hourly-only (not `current=`); always align to `current.time` with `timezone=auto` and never inflate `ff-pro:v1` localStorage blob.
- *(L04)* **`suncalc@2.1.4` returns degrees, not radians:** `getPosition` / `getMoonPosition` return `altitude` and clockwise-from-North `azimuth` in degrees; never multiply by `180/PI` again.
- *(L05)* **Never leave `CountrysideTerrain` or distant trees uncoupled:** Applying weather shaders only to `PhotorealTerrain` creates a glaring rectangular "bathmat" seam in snow, frost, glaze, drought, and debug masks; couple `atmosphere.ts` valley terrain, hillside trees, and `orchardLeaf` to the exact same `WORLD_SHADER_UNIFORMS` + `WEATHER_SNOW_FIELD_GLSL`.
- *(L06)* **Freezing rain is dark wet clearcoat ice, NOT opaque matte white frost:** Always force `frostRime01 = 0` during `freezing-rain` and darken wet substrates under normal-perturbed clearcoat specular highlights (`roughness = 0.03`); never add a flat diffuse sky veil to `indirectSpecular` (collapses saturation into chalky grey).
- *(L07)* **Puddles require strict slope masking + sharp dark shorelines + pure Fresnel:** Allow standing puddles only on flat ground (`ny > 0.992` on valley hills, `ny > 0.965` on farm paths) with dark wet rims and Fresnel + concentric ripple reflections — never soft milky blotches across sloped hills.
- *(L08)* **Angular-cap GPU precipitation widths & widen interior-viewed exterior rain volumes:** Clamp rain streak width to `min(baseW, camDist * 0.00165)` with `nearFade = smoothstep(3.2, 6.8, camDist)` so foreground drops never turn into fat white ribbons; when camera stands inside an excluded glazed shell, adjust `uVolume` & `farFade` so exterior storm rain stays dense right outside the glass while keeping `0` drops inside `uExclusionRect`.
- *(L09)* **Never use low-frequency regular grids for rain-on-glass:** Domain-warp high-frequency columns (`vec2(11.5, 2.1)`) with sparse random drop-out (`step(0.46, colSeed)`), slender dark-refracting rivulets + crisp meniscus specular glints on BOTH sidewalls and pitched roof panes, and keep upper-pane condensation light so exterior storms stay visible.
- *(L10)* **Single-source snow drift normals must clear AgX/sRGB quantization:** Include macro dunes + wind-carved sastrugi crests with `reliefScale >= 10` in `ffSnowNormalAt` so finite-difference drift slopes read unmistakably in both `snowNormals` debug masks and low winter sunlight; add upward vertex snow pillow lift (`+4.8 cm` on `ny > 0.45`, strictly `0` on vertical walls) plus `uWeatherDebugMode` on glazing so roofs wear visible snow caps from oblique 3/4 angles.
- *(L11)* **Gate biological ambience & HUD chips on active canonical weather:** Suppress fireflies/pollen when `tempC < 10`, raining, snowing, frosted, foggy, or windy; keep `#ff-perf-hud` cleanly below the top toolbar (`top: 56px`), include every preset ID in `WEATHER_SANDBOX_OPTIONS`, and drive the bottom temperature chip from the active preset when not in `'live'` mode.
- *(L12)* **Keep Gauntlet telemetry zero-dependency and margin-dragged:** Decode PNGs natively in Node (`zlib.inflateSync`) for Gate B/C metrics (`p1/p50/p99/luma/c8`, `motionMetrics`, `flickerMetrics`), read `#ff-perf-hud` by ID, and start CDP orbit drags in the empty countryside canvas margin so raycasting never clicks planted cells or triggers crop tooltips.
- *(L13)* **Always synchronize dry-matter `rootZoneWaterMm` on fixed-root-depth cells during Twin moisture assimilation & gate NDVI on endpoint-only models:** Resolve root depth via `cell.rootZoneDepthCm ?? rootZone.rootDevelopment?.initialRootDepthCm ?? rootZone.effectiveRootDepthCm` so `stepFao56RootZone` does not overwrite assimilated moisture on the next day, exclude `quality === 'suspect'` readings from both state assimilation and scorecards, and gate both `stage` and `ndvi` to `predicted: null` on `crop-model-v3/v4` while sharing `isActiveNdviCanopyCell()` across assimilation and scoring.
- *(L14)* **Couple instanced moisture soil pads and backward-sloping roof eaves into `weatherSurface.ts`:** Uncoupled `soil-pads` punch bare brown holes through raised-bed snow/frost masks; apply `attachStructureWeatherShader(..., { worldSpaceNoise: true })` to soil pads and `RaisedBedSoil`, add upward-beveled roof eave lips and standing-seam ribs on `frontH > rearH` shed/coop roofs, and use inverse-transpose normal & world-Y snow lift so vertical walls stay strictly 0% snow.
- *(L15)* **Use hole-aware `NearestFilter` manual 4-tap `texelFetch` bilinear shaders for masked 3D agronomic overlays:** `LinearFilter` bleeds `[0,0,0,0]` masked roof/pond holes into adjacent valid cells and creates dark fringes and spurious isolines; pack valid cells into `alpha ∈ [3..255]`, exclude `a < 0.01` taps in the fragment shader, and evaluate `fwidth(level)` before discard.
- *(L16)* **Tighten and texel-snap the single directional sun frustum instead of stacking `CSM.js` over custom `onBeforeCompile` shaders:** `three/examples/jsm/csm/CSM.js` collides with custom `onBeforeCompile` hooks and adds extra directional lights; `sky.syncShadowToCamera()` tightens the single sun's ortho frustum around the camera target, brackets caster elevations for tight near/far depth, snaps light-space centers to whole world texels (`bias = 0`, texel-scaled `normalBias`), and holds Gate C `flickerMetrics.meanAbsDiff = 0.014` at 60 FPS across Farm 1 and 4,000-cell Farm 4.
