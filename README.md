<p align="center">
  <img src="docs/readme/north-meadow.png" alt="North Meadow, drawn to scale. The gray strip is the path. The red crop is tomato. One cell is 25 cm." width="100%">
</p>

# FarmFriend Land Plan

FarmFriend is a browser-based farm planner and growing-world simulator for gardens and small farms. Draw beds to scale in 2D Blueprint, inspect and edit them in 3D World, and run deterministic seasonal or multi-year simulations. Your workspace stays in your browser by default; optional weather, soil, and location lookups query named public providers (see [Data sources & attribution](#data-sources--attribution)).

**New to FarmFriend?** Start with the step-by-step **[User Guide](docs/USER-GUIDE.md)** (setup, drawing tools, photo trace underlay, local photo log, 3D World, simulations, backups, and troubleshooting).

![Plot Designer, with North Meadow open. The header says 18 m by 12 m, 25 cm cells.](docs/readme/plot-designer.png)

You paint a bed, a path, and the crop. One cell is 25 cm on the ground, not a sticker. Open the same farm tomorrow and it is still there.

## What you can do

- Start from a salsa bed, a salad garden, or a tunnel of tomatoes. The sample farms are already loaded.
- See which plants are too close, and which ones grow well side by side.
- Keep a planting calendar and the frost dates for that place.
- Check the weather over the farm. It comes from [Open-Meteo](https://open-meteo.com). If the network is down, the last good reading stays.

## What it will not do

- It will not water, dose, or switch a pump.
- It does not need an account. Plans, runs, and observations are not automatically uploaded in the default/beta browser mode (optional external lookups send coordinates, place search text, or US ZIP codes directly to the named public providers below).
- Simulation results are planning estimates, not guarantees; zero measured-trial validation claims are made today (see [quality/beta/05-DELIVERY-PACKET.md](quality/beta/05-DELIVERY-PACKET.md)).

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```sh
git clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git
cd ff-land-plan
npm ci
npm run dev
```

Open the address it prints. North Meadow is the farm in the picture.

By default, all six core-loop feature flags (`VITE_FF_ENV_RECORDS`, `VITE_FF_ENV_CLIMATE`, `VITE_FF_ASSET_PHYSICS`, `VITE_FF_TIMELINE`, `VITE_FF_CAMPAIGN`, `VITE_FF_TWIN`) are enabled unless explicitly set to `'false'`.

Additional run/build profiles:
- `npm run dev:demo` / `npm run build:demo` — explicitly sets all six core-loop flags to `true` (Vite `--mode demo`).
- `npm run dev:beta` / `npm run build:beta` — local-only simulator beta profile (`VITE_FF_SIMULATOR_BETA=true`, all six core-loop flags required `true`, `VITE_API_BASE_URL` required empty). Vite fails closed on conflicting flags, and `build:beta` generates `dist/beta-manifest.json` with SHA-256 artifact digests (via `tools/generate-beta-manifest.mjs`).

## License

[GNU AGPLv3](LICENSE) (`AGPL-3.0-only`). Commercial dual-licensing for proprietary or closed-source deployments is available separately by contacting the repository maintainers.

Weather, soil, and climate readings come from [Open-Meteo](https://open-meteo.com) (CC BY 4.0 data; free API is non-commercial — commercial deployments should use an [Open-Meteo commercial plan](https://open-meteo.com/en/pricing) or self-hosted Open-Meteo), [NOAA National Weather Service](https://www.weather.gov/documentation/services-web-api) (public domain, US), [NASA POWER](https://power.larc.nasa.gov/) (public domain), ISRIC SoilGrids, and USDA soil data.

## For people changing the code

Setup and community rules: [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), [SECURITY.md](SECURITY.md).

The notes below are the developer contract. For day-to-day usage, read the [User Guide](docs/USER-GUIDE.md).

## Stack


- **React 19** + **TypeScript** + **Vite 8**
- **Tailwind CSS 3** (Plus Jakarta Sans + JetBrains Mono)
- **Wouter** — lightweight client-side router (hash mode)
- **TanStack Query v5** — data fetching & cache
- **Recharts** — charts (Area, Bar, Line, Radar)
- **Radix UI** primitives — accessible low-level components
- **shadcn/ui**-style local components (Card, Button, Badge, …)
- **react-hook-form** + **Zod** — forms & validation
- **Sonner** — toasts
- **Lucide React** — icons

## Pages

| Path                     | Component      | Description                                      |
| ------------------------ | -------------- | ------------------------------------------------ |
| `/`                      | `Dashboard`    | Farm list, live weather, alerts, plan summaries  |
| `/farms/new`             | `FarmForm`     | Create a farm with geocoding and frost dates     |
| `/farms/:id/edit`        | `FarmForm`     | Edit farm metadata, location, and frost dates    |
| `/farms/:id/map`         | `PlotDesigner` | Canvas plot designer with stats, pairings, export |
| `/farms/:id/calendar`    | `Calendar`     | Crop calendar generated from the current plan    |
| `/farms/:id/weather`     | `Weather`      | Live Open-Meteo weather + 7-day forecast         |
| `/farms/:id/simulations` | `Simulations`  | Simulation run manager (deterministic engine runs) |
| `/farms/:id/monitoring`  | `Monitoring`   | Sensors, NDVI, alerts, legacy cells              |
| `/crops`                 | `Crops`        | Crop library with agronomy filters               |
| `*`                      | `NotFound`     | 404                                              |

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

The API seam and optional backend (`src/server/app.ts`) expose these endpoints:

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

## Type-check

```bash
npm run typecheck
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

## Project layout

```
ff-voxel-twin/
├── index.html              # Vite entry; showcase.html = voxel asset browser
├── docs/
│   ├── USER-GUIDE.md       # Step-by-step farmer & beta-participant guide
│   └── readme/             # README screenshots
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

FarmFriend welcomes contributions! See [ROADMAP.md](ROADMAP.md) for priorities and open gaps, and [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines, setup, and verification steps. Our community is governed by the [Contributor Covenant](CODE_OF_CONDUCT.md). Report security vulnerabilities via [SECURITY.md](SECURITY.md).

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
