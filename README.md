<p align="center">
  <img src="docs/readme/hero-homestead-3d.jpg" alt="FarmFriend Land Plan showing Backyard Homestead in photoreal 3D with a cedar picket fence, glass greenhouse, chicken coop, pond, orchard tree, and floating 3D Edit, X-Ray, Brainstorm, Weather, and Lens controls." width="100%">
</p>

# FarmFriend Land Plan

[![CI](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/workflows/ci.yml/badge.svg)](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/workflows/ci.yml)
&nbsp;`AGPL-3.0-only` · `Node 20+` · `Local-first` · `No account required`

FarmFriend is a browser-based, local-first farm planner and deterministic growing-world simulator for backyard gardens, greenhouses, high tunnels, grow tents, indoor rooms, vertical farms, container farms, and open fields. Draw beds to exact scale in **2D Blueprint**, walk and edit **9 growing worlds** in **photoreal Three.js 3D**, and run frozen seasonal or multi-year simulations. Your workspace stays in your browser by default; optional weather, soil, and location lookups query named public providers (see [Data sources & attribution](#data-sources--attribution)).

**New to FarmFriend?** Start with the illustrated, step-by-step **[User Guide](docs/USER-GUIDE.md)**.<br>
Jump to: [2D → 3D](#draw-in-2d-walk-in-3d) · [9 Growing Worlds](#nine-growing-worlds) · [Weather & 3D Studio](#live-3d-weather-lighting--spatial-studio) · [Operations](#planning--operations) · [Run it](#run-it) · [Architecture](#architecture) · [API & Backend](#data)

## Draw in 2D. Walk in 3D.

Every cell is **25 cm × 25 cm** on the ground—not a sticker. The same 18 × 12 m **North Meadow** layout opens simultaneously in the 2D Blueprint editor and the photoreal 3D World viewer:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/plot-designer.png" alt="North Meadow in 2D Blueprint with Spacing and Companions overlays and Plan Stats (25.9 m² planted, 154 kg estimated yield, 108 L/day water, 10 families)." width="100%">
      <br><sub><b>2D Blueprint</b> — 25 cm grid, 8 drawing tools, Spacing &amp; Companions overlays, and live Plan Stats.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-north-meadow.jpg" alt="North Meadow in photoreal 3D World at clear noon with raised beds, polytunnel, glass greenhouse, shed, chicken coop, and apple tree." width="100%">
      <br><sub><b>3D World</b> — the exact same plan rendered with PBR materials, daylight HDRI, and single-sun shadows.</sub>
    </td>
  </tr>
</table>

## What you can do

- **Plan on a true 25 cm grid:** 8 drawing tools (`V` Select, `B` Plant, `A` Structure, `E` Erase, `R` Rectangle, `L` Line, `G` Fill, `I` Pick), `1×1`/`3×3`/`5×5` brushes, undo/redo, **Spacing** and **Companions** overlays, **12** starter templates, **50** built-in crops (plus custom crops), **45** placeable structures and CEA equipment assets, and a **Layout readiness** geometry audit.
- **Trace real photos & capture field context:** Calibrate a drone, yard, or floor-plan photo beneath the grid with **2-Point Scale** (`Trace Photo`). Use **Quick Context Capture** to read JPEG/HEIC EXIF GPS locally, manage a **saved local photo log** (preview, trace, download original, delete), dictate/parse voice or text notes, and import Sensor or Soil Lab CSVs (optional BYOK AI scan is off by default).
- **Explore and edit in photoreal 3D:** Orbit, pan, zoom, or **Walk / Fly** at eye height through enclosed interiors. Step through 1:1 structure portals, inspect the whole **Site Campus 3D**, press `X` for **X-Ray** roof cutaway, press `Tab` for the **`3D Edit` Studio** dock, use **Brainstorm** for non-destructive 3D spatial pins, **Solstice Shadow Sweep**, and **A/B Split Wipe** layout comparisons, or explode multi-level vertical racks with **Tiers**.
- **Preview live 3D weather & agronomic lenses:** Switch weather presets or connect live forecasts with coupled rain streaks, puddles/ripples, snowfall accumulation and roof caps (with strict enclosure exclusion), dawn frost, fog, full-moon night lighting, rain on greenhouse glass, an opt-in **Forecast** time-lapse, and draped **moisture / VPD / frost / snowpack** lenses.
- **Run deterministic simulations (`60–3650` days):** Choose from 5 presets (**Normal Weather**, **Dry Summer**, **Heatwave**, **Optimal Care**, **Warmer Climate (+2°C)**) or custom weather deltas and fixed seeds. Every run freezes its plan snapshot, inputs, and daily weather series for reproducible 3D playback and **Ghost** side-by-side comparison.
- **Track operations & keep portable backups:** Frost-aware **Planting Calendar**, live **Weather** (Open-Meteo + NOAA NWS US alerts + per-farm `SiteWeatherBias` calibration with cached offline fallback), **Crop Library**, optional manual/CSV **Sensors**, and **atomic, journaled v2 full-workspace JSON backups** (`Export Full Backup` / `Restore Backup`) with preview and interrupted-restore recovery.

## What it will not do

- It will not water, dose, or switch a pump.
- It does not need an account. Plans, runs, and observations are not automatically uploaded in default/beta browser mode (optional external lookups send coordinates, place search text, or US ZIP codes directly to the named public providers below).
- Simulation results are planning estimates, not guarantees; **zero measured-trial validation claims** are made today (see [quality/beta/05-DELIVERY-PACKET.md](quality/beta/05-DELIVERY-PACKET.md)).
- No live third-party hardware/vendor connection is promised in the browser beta; the initial observation path is manual entry or CSV import (the optional self-hosted Node backend adds token-guarded webhooks).
- Full-workspace JSON backups intentionally exclude binary local media (`ff-pro-media`: saved photos, trace underlays, and voice notes) and show concrete excluded counts on export/restore.

## Nine growing worlds

FarmFriend ships **9 ready-made demo farms** (IDs 1–9) and supports **9 growing-world archetypes** (**Open Field**, **Garden Beds**, **Glass Greenhouse**, **Hoophouse / Tunnel**, **Cold Frame**, **Grow Tent**, **Indoor Grow Room**, **Vertical Farm Warehouse**, and **Container Farm**), each with independent plans and multi-level rack support:

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-greenhouse.jpg" alt="Venlo glass greenhouse interior with multi-bay roof framing, central floor drain, NFT channels, and grow benches." width="100%">
      <br><sub><b>Glass Greenhouse</b> — Venlo multi-bay shell, actuated vents, benches &amp; NFT runs.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-hoophouse.jpg" alt="High tunnel hoophouse interior with arched polycarbonate roof, cedar tomato trellises, furrowed loam beds, and weed-barrier aisle." width="100%">
      <br><sub><b>Hoophouse / Tunnel</b> — arched ribs, trellised rows, and furrowed loam beds.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-warehouse.jpg" alt="36 by 20 meter vertical greens warehouse with tiered LED racks, overhead trusses, HVAC ducting, and CO2 tanks." width="100%">
      <br><sub><b>Vertical Warehouse</b> — 36 × 20 m multi-tier LED rack facility.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-mushroom.jpg" alt="Indoor mushroom grow room with epoxy floor, yellow aisle striping, trench drain, and tiered steel fruiting racks." width="100%">
      <br><sub><b>Indoor Grow Room</b> — mushroom fruiting racks, trench drain, and HVAC.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-tent.jpg" alt="Cutaway residential grow tent showing inline ducting, carbon filter, clip fans, LED bar light, digital controller, and diamond Mylar floor." width="100%">
      <br><sub><b>Grow Tent</b> — cutaway shell with carbon filter, ducting, LEDs &amp; controller.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-rack-tiers.jpg" alt="Vertical Greens Warehouse showing the exploded Rack Tier Inspector selecting T3 at 1.1 m." width="100%">
      <br><sub><b>Rack Tier Inspector</b> — isolate and paint individual rack levels (T1–T4).</sub>
    </td>
  </tr>
</table>

## Live 3D weather, lighting & spatial studio

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-snow.jpg" alt="North Meadow covered in snowfall accumulation with snow-capped roofs and dry ground sheltered under the chicken coop run." width="100%">
      <br><sub><b>Snowfall &amp; shelter</b> — snow accumulation, roof caps, and sheltered ground exclusion.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-rain.jpg" alt="North Meadow during a heavy rainstorm with falling rain streaks, reflective puddles, and surface ripple rings." width="100%">
      <br><sub><b>Heavy rainstorm</b> — rain streaks, reflective puddles, and surface ripple normals.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-night.jpg" alt="North Meadow under a starry full-moon night sky with warm interior lighting glowing inside the polytunnel and glass greenhouse." width="100%">
      <br><sub><b>Full-moon night</b> — starry sky, fireflies, and warm interior structure lighting.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-studio-brainstorm.jpg" alt="North Meadow in 3D Edit Studio mode with the floating tool dock and Brainstorm Overlay showing 3D spatial pins, companion auras, and Solstice Shadow Sweep." width="100%">
      <br><sub><b>3D Edit &amp; Brainstorm</b> — floating 3D dock, spatial pins, auras, and Solstice Shadow Sweep.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>More visuals:</b> Greenhouse storm interior &amp; 170+ deterministic voxel showcase (<code>showcase.html</code>)</summary>
<br>
<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/world-greenhouse-storm.jpg" alt="Inside Greenhouse Range during a storm showing rain falling outside the glazing while the concrete interior stays dry." width="100%">
      <br><sub><b>Greenhouse storm interior</b> — rain streaks stay strictly outside the glass envelope.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/voxel-dioramas.jpg" alt="Nine deterministic voxel environment dioramas rendered in showcase.html." width="100%">
      <br><sub><b>Voxel asset showcase</b> — 170+ deterministic builders preserved in <code>showcase.html</code> and <code>gallery.html</code>.</sub>
    </td>
  </tr>
</table>
</details>

## Planning & operations

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-calendar.png" alt="Planting Calendar showing 44 seasonal sow, transplant, and harvest windows aligned to last and first frost dates." width="100%">
      <br><sub><b>Planting Calendar</b> — sow, transplant, and harvest bars aligned to frost dates.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-weather.png" alt="Live Weather page displaying temperature, VPD, dew point, solar radiation, soil temperature and moisture by depth, and 15-minute precipitation intervals." width="100%">
      <br><sub><b>Live Weather</b> — VPD, soil temperature/moisture by depth, and 15-minute intervals.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-quick-capture.png" alt="Quick Context Capture panel with Photo/EXIF, Voice/Note, and Sensor/Soil CSV tabs plus backup-exclusion notice." width="100%">
      <br><sub><b>Quick Context Capture</b> — EXIF photo log, voice/text notes, and Sensor/Soil CSV import.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-simulations-done.png" alt="Completed deterministic Normal Weather simulation run card showing estimated yield, rain, water loss, stress, mature cells, and Open in world." width="100%">
      <br><sub><b>Simulation Runs</b> — frozen deterministic runs ready to open and scrub in 3D World.</sub>
    </td>
  </tr>
</table>

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git
cd ff-land-plan
npm ci
npm run dev
```

Open `http://localhost:5173` (or the address Vite prints). All 9 demo worlds load automatically—no account, API key, or seed script needed. The standalone voxel asset browsers are also served locally at `/showcase.html` and `/gallery.html`.

By default, all six core-loop feature flags (`VITE_FF_ENV_RECORDS`, `VITE_FF_ENV_CLIMATE`, `VITE_FF_ASSET_PHYSICS`, `VITE_FF_TIMELINE`, `VITE_FF_CAMPAIGN`, `VITE_FF_TWIN`) are enabled unless explicitly set to `'false'`.

Additional run/build profiles:
- `npm run dev:demo` / `npm run build:demo` — explicitly sets all six core-loop flags to `true` (Vite `--mode demo`).
- `npm run dev:beta` / `npm run build:beta` — local-only simulator beta profile (`VITE_FF_SIMULATOR_BETA=true`, all six core-loop flags required `true`, `VITE_API_BASE_URL` required empty). Vite fails closed on conflicting flags, and `build:beta` generates `dist/beta-manifest.json` with SHA-256 artifact digests (via `tools/generate-beta-manifest.mjs`).
- `npm run build:pages` / `npm run preview:pages` — static build under `/ff-land-plan/`.

*(The repository's custom `1280×640` GitHub social-preview image lives at [docs/readme/social-preview.png](docs/readme/social-preview.png).)*

## Architecture

Many frontends share one typed `apiFetch` seam (`localApi` by default, or `restApi` against the optional Node 20+ server when `VITE_API_BASE_URL` is set) and one mutation seam (`usePlanEditor`):

```mermaid
flowchart LR
  subgraph UI["Frontends (React 19 + Vite 8)"]
    BP["2D Blueprint Canvas"]
    W3["Photoreal 3D World (Three.js, lazy)"]
    OPS["Dashboard, Calendar, Weather, Sims, Sensors"]
    VX["Voxel Showcase (showcase.html / gallery.html)"]
  end

  subgraph Core["Seams & Pure Engine"]
    ED["usePlanEditor (undo/redo, 600 ms autosave)"]
    API["apiFetch (src/lib/api.ts)"]
    SIM["Deterministic Sim Engine (src/lib/sim/)"]
    CRE["Voxel Builders (src/creative/)"]
  end

  subgraph Local["Browser Storage (default / beta)"]
    LS["localStorage: ff-pro:v1 (plans, worlds, settings)"]
    IDB["IndexedDB: ff-pro-data v4 (runs, seasons, obs, journal)"]
    MED["IndexedDB: ff-pro-media v1 (photos, underlays, voice — excluded from JSON backup)"]
    BK["v2 Workspace Backup JSON"]
  end

  SRV["Optional Node 20+ Backend (src/server/)"]
  EXT["Optional Public Providers (Open-Meteo, NOAA NWS, NASA POWER, SoilGrids, USDA)"]

  BP --> ED --> API
  W3 --> ED
  W3 --> API
  OPS --> API
  VX --> CRE

  API --> SIM
  API --> LS
  API --> IDB
  API -. "media only" .-> MED
  API -. "VITE_API_BASE_URL" .-> SRV
  API -. "read-only lookups" .-> EXT
  LS --- BK
  IDB --- BK
```

## License

[GNU AGPLv3](LICENSE) (`AGPL-3.0-only`). Commercial dual-licensing for proprietary or closed-source deployments is available separately by contacting the repository maintainers.

Weather, soil, and climate readings come from [Open-Meteo](https://open-meteo.com) (CC BY 4.0 data; free API is non-commercial — commercial deployments should use an [Open-Meteo commercial plan](https://open-meteo.com/en/pricing) or self-hosted Open-Meteo), [NOAA National Weather Service](https://www.weather.gov/documentation/services-web-api) (public domain, US), [NASA POWER](https://power.larc.nasa.gov/) (public domain), ISRIC SoilGrids, and USDA soil data.

## For people changing the code

Setup and community rules: [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md).

The notes below are the developer contract. For day-to-day usage, read the [User Guide](docs/USER-GUIDE.md).

## Stack

- **React 19** (`^19.3.1`) + **TypeScript 7** (`^7.0.2`) + **Vite 8** (`^8.4.2`)
- **Three.js** (`^0.187.0`) + **camera-controls** — lazy-loaded vanilla Three.js photoreal 3D world (`AgXToneMapping`, daylight HDRI IBL, PBR materials, selective bloom) and voxel showcase
- **Tailwind CSS 3** (Plus Jakarta Sans + JetBrains Mono)
- **Wouter** — lightweight client-side router (hash mode)
- **TanStack Query v5** — data fetching & cache
- **Recharts** — charts (Area, Bar, Line, Radar)
- **Radix UI** primitives — accessible low-level components
- **shadcn/ui**-style local components (Card, Button, Badge, …)
- **react-hook-form** + **Zod** — forms & validation
- **exifr** & **suncalc** — local photo EXIF metadata parsing and solar geometry
- **Sonner** — toasts
- **Lucide React** — icons
- **Vitest 5** & **Playwright** — unit/integration suite, golden simulation snapshots, and production-browser E2E + WebGL gauntlets

## Pages

| Path                     | Component      | Description                                                                 |
| ------------------------ | -------------- | --------------------------------------------------------------------------- |
| `/`                      | `Dashboard`    | Farm list, 9 demo worlds, live weather/alerts, plan summaries, welcome card |
| `/farms/new`             | `FarmForm`     | Create a garden with photo/voice quick start, geocoding, soil & frost dates |
| `/farms/:id/edit`        | `FarmForm`     | Edit farm metadata, location, and frost dates                               |
| `/farms/:id/map`         | `PlotDesigner` | `Design & 3D`: 2D Blueprint, trace underlay, Quick Capture, 3D World, `3D Edit` Studio, and Site Campus |
| `/farms/:id/calendar`    | `Calendar`     | Planting calendar (sow, transplant, harvest) generated from frost dates     |
| `/farms/:id/weather`     | `Weather`      | Live Open-Meteo weather, 15-min/7-day forecast, NOAA NWS US alerts, `SiteWeatherBias` |
| `/farms/:id/simulations` | `Simulations`  | Deterministic simulation run manager (`60–3650` days, frozen snapshots)     |
| `/farms/:id/monitoring`  | `Monitoring`   | `Sensors (Optional)`: plan estimates, manual/CSV observations, Quick Capture |
| `/crops`                 | `Crops`        | Crop library (50 built-in + custom crops) with agronomy filters             |
| `*`                      | `NotFound`     | 404                                                                         |

## Data

The app runs without a server. `src/lib/api.ts` exports the single API seam used
by pages; it currently points at `src/lib/localApi.ts`, backed by:

- `src/lib/store.ts` — persistent `localStorage` state under `ff-pro:v1` (schema v1; payload version 2 contains site plans with independent growing worlds, custom crops, deleted-sample markers, and compact per-farm `SiteWeatherBiasRecord` calibrations).
- `src/lib/db.ts` — IndexedDB database `ff-pro-data` (schema v4) holding five authoritative object stores (`runs`, `seasons`, `ensembles`, `observations`, `calibrations`) plus the transient `restoreJournal` store used for single-transaction atomic restore recovery.
- `src/lib/workspaceBackup.ts` — portable workspace backup format v2 (`farmfriend-workspace`) with manifest, explicit object-store keys, pending unsaved plan/sim snapshots, legacy v1 and raw `ff-pro:v1` import compatibility, legacy-vs-IDB conflict detection (`farmfriend-raw-recovery`), and deterministic journaled restore (`staging` → `idb-committed` → `local-committed`).
- `src/lib/underlayStore.ts` — separate IndexedDB database `ff-pro-media` (schema v1, with explicit session-only memory fallback reporting) storing local binary media: per-farm 2D trace photo underlays, voice notes/audio, and saved field photos (viewable, traceable, downloadable, and deletable in `QuickCapturePanel`; cleaned up on farm deletion; **excluded from JSON workspace backups**).
- `src/data/crops.ts` & `src/data/cultivars.ts` — 50 built-in crops (custom crops start at ID 1000) plus 10 cited **reference-only** cultivar entries across 5 crops (metadata only; no production-parameter overrides).
- `src/data/assets.ts` — 45 placeable garden, ground, structure, and commercial CEA equipment assets with real-world footprints.
- `src/lib/weather.ts` & `src/lib/weather/` — live Open-Meteo weather/forecast/history and NOAA NWS US alerts with local last-good fallback.

Legacy cell, sensor, and NDVI APIs remain for Monitoring and Dashboard. The
Simulations page is a run manager over the deterministic engine (`src/lib/sim/`):
old slider-`Simulation` records stay readable/deletable, but creation is gone —
new what-ifs are `createSimRun` runs. Plot Designer uses `getSitePlan` and
environment-targeted plan reads/writes; every growing world owns a sparse
`PlanState` independent of the other worlds on its farm.

<details>
<summary><b>REST API endpoint contract (60 routes)</b> — shared by <code>localApi.ts</code>, <code>restApi.ts</code>, and <code>src/server/app.ts</code></summary>

- `GET    /api/health`
- `GET    /api/farms`
- `GET    /api/farms/:id`
- `POST   /api/farms`
- `PATCH  /api/farms/:id`
- `DELETE /api/farms/:id`
- `GET    /api/farms/:id/weather`
- `GET    /api/farms/:farmId/weather-bias` returns the saved `SiteWeatherBiasRecord` or 404 when unset.
- `PUT    /api/farms/:farmId/weather-bias` saves `deltaTMinC`, `deltaTMaxC`, `deltaRhPct`, nonnegative `windShelterFactor`, optional `pairedDays` and `source`, and returns the timestamped record.
- `DELETE /api/farms/:farmId/weather-bias` clears the calibration.
- `GET    /api/farms/:id/forecast`
- `GET    /api/farms/:id/weather/history?limit=24`
- `GET    /api/farms/:id/weather/alerts` (NOAA NWS severe/extreme weather alerts proxy)
- `GET    /api/farms/:id/alerts`
- `PATCH  /api/alerts/:id/read`
- `POST   /api/farms/:id/alerts/read-all`
- `GET    /api/farms/:id/sensors`
- `POST   /api/farms/:id/sensors`
- `PATCH  /api/sensors/:id` (sensor world association)
- `DELETE /api/sensors/:id`
- `GET    /api/sensors/:id/readings?limit=20`
- `POST   /api/sensors/:id/readings`
- `GET    /api/farms/:id/observations?environmentId=...` (environment filter optional)
- `POST   /api/observations`
- `PATCH  /api/observations/:id`
- `DELETE /api/observations/:id`
- `POST   /api/farms/:id/webhooks/tempest` (Tempest station telemetry ingest; token-guarded when `FF_WEBHOOK_TOKEN` is set)
- `POST   /api/farms/:id/webhooks/ecowitt` (Ecowitt JSON, CSV, or `application/x-www-form-urlencoded` ingest; token-guarded)
- `POST   /api/farms/:id/webhooks/mqtt` (MQTT JSON bridge ingest; token-guarded)
- `GET    /api/farms/:id/calibrations`
- `PUT    /api/calibrations/:environmentId`
- `GET    /api/farms/:id/cells`
- `POST   /api/farms/:id/cells`
- `GET    /api/farms/:id/plan`
- `POST   /api/farms/:id/plan`
- `GET    /api/farms/:id/site-plan`
- `POST   /api/farms/:id/site-plan`
- `GET    /api/farms/:id/environments`
- `POST   /api/farms/:id/environments`
- `GET    /api/farms/:id/environments/:environmentId`
- `PATCH  /api/farms/:id/environments/:environmentId` (persists optional `parentEnvironmentId`, `parentAnchor`, and non-destructive `brainstorm` layer)
- `DELETE /api/farms/:id/environments/:environmentId`
- `POST   /api/farms/:id/environments/:environmentId/duplicate`
- `GET    /api/farms/:id/environments/:environmentId/plan`
- `POST   /api/farms/:id/environments/:environmentId/plan`
- `GET    /api/farms/:id/selected-environment`
- `PATCH  /api/farms/:id/selected-environment`
- `GET    /api/farms/:id/ndvi-estimate`
- `POST   /api/farms/:id/ndvi/ingest` (NDVI grid + optional canonical `ndvi` observation ingest; token-guarded)
- `GET    /api/farms/:id/simulations` (legacy records, read-only)
- `DELETE /api/simulations/:id` (legacy records)
- `GET    /api/farms/:id/sim-runs`
- `POST   /api/farms/:id/sim-runs`
- `PUT    /api/sim-runs/:id` (persist a forked or ensemble-enriched RunRecord)
- `DELETE /api/sim-runs/:id`
- `GET    /api/farms/:id/seasons`
- `PUT    /api/seasons/:id`
- `DELETE /api/seasons/:id`
- `GET    /api/crops`
- `POST   /api/crops`

</details>

The farm-level `/plan` routes remain a compatibility adapter for farms with
exactly one growing world: `getPlan(farmId)` returns `null` when a farm has
several worlds, and `savePlan(plan)` rejects an ambiguous target. New planner
code always supplies an explicit `environmentId`; it never chooses an
arbitrary world. Environment metadata owns canonical dimensions, and its
nested plan mirrors those extents on save. A run freezes environment
metadata plus one `basePlan` snapshot. Each run targets one growing world.

### Running the optional backend

To share state across devices, ingest live weather-station webhooks (Tempest, Ecowitt, MQTT), or proxy commercial Open-Meteo / NOAA NWS requests with a server-side API key, build and start the built-in Node 20+ server:

```bash
npm run build:server
npm run start:server
```

By default it listens on `http://127.0.0.1:8787/api` and persists atomically to `.farmfriend-data/farmfriend.json`. Configure server variables (`FF_SERVER_PORT`, `FF_SERVER_HOST`, `FF_SERVER_DATA_DIR`, `FF_WEBHOOK_TOKEN`, `FF_OPEN_METEO_BASE_URL`, `FF_OPEN_METEO_API_KEY`, `FF_CORS_ORIGIN`, `FF_SENTINEL_STAC_URL` — see `.env.example`), then point the frontend at it by setting `VITE_API_BASE_URL=http://localhost:8787/api` in `.env.local` before running `npm run dev` or `npm run build`.

### Swapping in a backend

Set `VITE_API_BASE_URL` (see `.env.example`) to a base URL serving the endpoint
contract above — including its prefix, e.g. `http://localhost:8787/api` — and
`src/lib/api.ts` swaps `apiFetch` to `createRestApi(base)` from
`src/lib/restApi.ts`: a dependency-free `fetch` client covering every seam
method (farms CRUD, weather/forecast/history, alerts, sensors + readings,
observations + calibrations, legacy cells + NDVI, plans, simulations, sim runs,
crops). One mapping
assumption: assigning a cell's crop posts to `/api/farms/:id/cells` with
`{ id, cropId }`, since the table defines only GET/POST on that collection.
Sim runs (`src/lib/sim/`) are deterministic engine runs over a forked plan:
`POST /sim-runs` takes a `CreateSimRunInput` (farm, dates, scenario,
interventions, optional `cropModelVersion` — never a full plan) and the server
composes + replays the run,
returning a `RunRecord` (config + frozen daily env series + summary; per-tick
state is never stored — replay rebuilds it). `PUT /sim-runs/:id` accepts the
complete frozen record to persist a management fork or its small cached
ensemble result without recomposing weather or reading the current plan.
The returned and persisted `RunRecord.config` must round-trip `cropModelVersion`
and `modelInputs` without dropping or rewriting them. `cropModelVersion` names
the crop equations (`crop-model-v1`, `crop-model-v2`, `crop-model-v3`, or
`crop-model-v4`; absent on older records). Additional versioned additive
contracts cover `environment-v1`/`environment-v2` (enclosure climate),
`assets-v1`/`assets-v2` (photon-conserving lighting in `src/lib/sim/resources.ts`),
`resources-v1` (daily demand & conservation ledger), and `lifecycle-v1`
(`src/lib/sim/lifecycle.ts`, with single-run `dayCount` up to `3650`).
Observations carry a durable `evidenceOrigin` (`synthetic | measured |
reference-model | unknown`) separate from acquisition `source`; legacy records
without `evidenceOrigin` stay `unknown` and are never promoted to `measured`. `modelInputs.model` is a separate schema tag: `run-inputs-v1` freezes
the crop records and soil fields used by v1, while `run-inputs-v2` also carries
`parameterSetVersion`, per-crop parameters and explicit qualification status.
Current v2 replay requires `parameterSetVersion: 'crop-parameters-v3'`, which
freezes source-supported sowing/transplant event choices and initial above-ground
dry matter. `RunConfig.cropStartEvents` is keyed by canonical `targetCellKey`;
its event is associated with the date in `basePlan.plantedAt`, and v2 plant
interventions carry their own `startEvent`. A `crop-parameters-v2` record is
unsupported and preserves its stored summary because it lacks those frozen
inputs. Direct-sown v2 crops currently begin thermal accumulation, light-driven
production, and root-zone transpiration on the sowing date; emergence delay,
seed reserves, and emergence-dependent canopy are not modeled, so this behavior
is qualified and unvalidated. The shape tag does not choose the equations. Complete v1 inputs on an older
record with no `cropModelVersion` retain v1 replay semantics; a missing model
version plus missing frozen inputs, or an unknown version, must preserve the
stored summary and must not be replayed from the current catalog or caller
context. `CreateSimRunInput.cropModelVersion` accepts `crop-model-v1` and
`crop-model-v2`; omission keeps ordinary local run creation on v1, while an
explicit v2 request freezes `run-inputs-v2` with
`parameterSetVersion: 'crop-parameters-v3'`. Selecting v2 does not qualify a
crop run: incomplete or out-of-domain v2 inputs are
unsupported and preserve their stored summary; complete v2 inputs remain
qualified and expose their assumptions rather than being represented as
zero-valued estimates.
Campaign mode stores season summaries separately: `GET /farms/:id/seasons` lists a farm's seasons,
`PUT /seasons/:id` upserts a complete `SeasonRecord`, and `DELETE /seasons/:id` removes it.
Local-first remains the default — with the variable unset or empty, the local store plus live
Open-Meteo weather (`src/lib/localApi.ts`) stays exactly as before.

## Develop

Requires Node 20+.

```bash
npm ci
npm run dev
```

Open <http://localhost:5173>.

## Tests & type-check

```bash
npm run typecheck      # tsc --noEmit (primary gate; strict + noUnusedLocals)
npm test               # Vitest unit/integration suite (golden sim snapshots)
npm run check:private  # guard against committing env/keys/private exports
```

## Production build

```bash
npm run build
npm run preview
```

Build artifacts land in `dist/` (and `dist-server/cli.js` for `npm run build:server`).

### GitHub Pages

The repository-project deployment uses `/ff-land-plan/` as Vite's base path:

```bash
npm run build:pages
npm run preview:pages
```

`npm run test:e2e` builds that production variant, serves it under the project path
(honoring `PORT`, default `4173`), and runs the Playwright acceptance suites
(`tests/pages-smoke.spec.ts` and `tests/beta-qualification.spec.ts`). The Pages workflow is manual-only; its
`deploy_to_pages` input defaults to false. Pages must be enabled separately in
repository settings, and deployment requires an explicit approved workflow run.

## Smoke-testing (headless)

With the dev server running, screenshot any route and gate on runtime errors:

```bash
node tools/appshot.mjs "http://localhost:5173/#/farms/1/map" out.png 1440x900 --gate --expect "25 cm cells"
```

`--gate` fails on console errors / unhandled rejections; `--expect` asserts page
content. Dev-only URL hooks on the map page: `?ffview=world`, `?fftime=<0..1>`,
`?ffdebug=1` — placed in the real query string BEFORE the hash.

For full WebGL 3D verification against the dev server (using Playwright's full Chromium / Google Chrome for Testing):

```bash
node tools/spatial-gauntlet.mjs --out "$TMPDIR/ff-spatial-gauntlet" --base http://localhost:5173
node tools/weather-gauntlet.mjs --out "$TMPDIR/ff-weather-gauntlet" --base http://localhost:5173
```

## Project layout

```
ff-voxel-twin/
├── index.html              # Vite entry; showcase.html & gallery.html = voxel asset browsers
├── docs/
│   ├── USER-GUIDE.md       # Illustrated step-by-step farmer & beta-participant guide
│   └── readme/             # Optimized README/guide screenshots & 1280x640 social-preview.png
├── public/                 # Static assets & CC0 PBR textures / daylight HDRI
├── src/
│   ├── main.tsx            # App bootstrap (+ DEV-only boot-probe wiring)
│   ├── App.tsx             # Theme + QueryClient + router
│   ├── index.css           # Tailwind + design tokens
│   ├── lib/                # api seam (localApi ⇄ restApi), store, db (IDB v4),
│   │                       #   workspaceBackup (v2), underlayStore (ff-pro-media),
│   │                       #   betaProfile, betaDiagnostics, sim/, weather/,
│   │                       #   observationCsv, calendar, plan helpers, renderPlan
│   ├── server/             # Optional zero-dep Node 20+ backend (build:server)
│   ├── data/               # 50 crops, 10 reference-only cultivars, 45 assets,
│   │                       #   9 seed farms, 12 starter templates
│   ├── creative/           # 170+ deterministic voxel builders (showcase/gallery)
│   ├── three/              # Photoreal World3D systems: engine, sky (single sun),
│   │                       #   real*, shells/, weatherSurface, agronomicLens, studio
│   ├── components/
│   │   ├── ui/             # shadcn-style primitives
│   │   ├── layout/         # AppShell, Sidebar, Logo
│   │   ├── context/        # QuickCapturePanel (photo/EXIF log, voice, CSV)
│   │   ├── designer/       # usePlanEditor seam + BlueprintCanvas, toolbar,
│   │   │                   #   palettes, panels, TemplatesCard, ViewToggle
│   │   ├── world/          # World3D lazy island + StudioEditOverlay
│   │   └── shared/         # BetaHelpDialog, BetaWelcomeCard, WorkspaceRestoreDialog
│   ├── pages/              # One file per route
│   ├── hooks/              # useTheme, useFarms, useNavigation, useSimRun
│   └── types/              # Shared TypeScript types
├── tests/                  # Playwright production suites (pages-smoke, beta-qualification)
├── quality/                # Specs, RFCs, and beta/ qualification package (02A–05)
└── tools/                  # appshot.mjs, preview-pages.mjs, check-private-files.mjs,
                            #   beta-02a-report.mjs, generate-observation-fixtures.mjs,
                            #   generate-beta-manifest.mjs, *-gauntlet.mjs
```

## Contributing

FarmFriend welcomes contributions! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, setup, and verification steps, [HANDOFF.md](HANDOFF.md) and [quality/beta/05-DELIVERY-PACKET.md](quality/beta/05-DELIVERY-PACKET.md) for current status and open beta gaps, and [ROADMAP.md](ROADMAP.md) for the historical `2026-09-30` roadmap snapshot. Our community is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md). Report security vulnerabilities via [SECURITY.md](SECURITY.md).

## Data sources & attribution

FarmFriend queries the following public providers directly from the browser when optional lookups run (sending coordinates, place search text, or a 5-digit US ZIP code):

- **Weather, forecast, archive, geocoding, ensemble, flood, air quality, and climate data**: [Open-Meteo](https://open-meteo.com) (CC BY 4.0)
  - The Open-Meteo free API is for non-commercial use only. Commercial deployments require an [Open-Meteo API plan](https://open-meteo.com/en/pricing) or self-hosted Open-Meteo.
- **US active weather alerts**: [NOAA National Weather Service](https://www.weather.gov/documentation/services-web-api) (public domain; coordinates rounded to 4 decimals)
- **Historical meteorological ensemble fallback**: [NASA POWER](https://power.larc.nasa.gov) (public domain)
- **Soil properties**: [ISRIC SoilGrids](https://soilgrids.org) (CC BY 4.0) and [USDA NRCS Soil Data Access](https://sdmdataaccess.nrcs.usda.gov)
- **Reverse geocoding & US hardiness zone**: BigDataCloud client reverse-geocode (`api.bigdatacloud.net`) and PHZM API (`phzmapi.org`, 5-digit US ZIP)
- **Optional bring-your-own AI provider** (Quick Capture): off by default; only contacted if you explicitly enter your own API key (or local Ollama URL) and trigger an AI scan.

In local/beta browser mode, no data is sent to FarmFriend servers, and plans, runs, and observations are never uploaded automatically. See [LICENSE](LICENSE) (`AGPL-3.0-only`) at the top of this file for licensing terms.
