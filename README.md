<p align="center">
  <img src="docs/readme/hero-showcase-banner.jpg" alt="FarmFriend showcase of farm planning and the 3D growing world." width="100%">
</p>

<h1 align="center">FarmFriend Land Plan</h1>

<p align="center">
  <strong>Draw any farm in 2D. Walk it in photoreal 3D. Simulate every season locally in your browser.</strong>
</p>

<p align="center">
  <a href="https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/workflows/ci.yml"><img src="https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <img src="https://img.shields.io/badge/release-v0.1.0--beta.1-emerald" alt="v0.1.0-beta.1">
  <img src="https://img.shields.io/badge/worlds-19_archetypes_·_21_demos-2563eb" alt="19 archetypes, 21 demos">
  <img src="https://img.shields.io/badge/crops-70_built--in-16a34a" alt="70 built-in crops">
  <img src="https://img.shields.io/badge/license-AGPL--3.0--only-slate" alt="AGPL-3.0-only">
  <img src="https://img.shields.io/badge/node-%E2%89%A520-339933" alt="Node 20+">
</p>

<p align="center">
  <b>No account · Local-first browser workspace · Optional public data lookups</b>
</p>

<p align="center">
  <a href="docs/USER-GUIDE.md"><b>User Guide</b></a> ·
  <a href="#1-minute-tour">1-Minute Tour</a> ·
  <a href="#all-19-growing-worlds">19 Growing Worlds</a> ·
  <a href="#install--run-locally">Quickstart / Install</a> ·
  <a href="#weather-land-studio--3d-edit">Land Studio &amp; Weather</a> ·
  <a href="#pull-request-artifacts--visual-reviews">PR Artifacts</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

---

## What is FarmFriend?

FarmFriend is an **open-source, local-first farm planner and deterministic growing-world simulator**. It turns a rough backyard sketch, commercial greenhouse bay, stacked indoor rack, rooftop terrace, or aquaculture pond into a **true-scale 25 cm grid** that opens instantly in **photoreal Three.js 3D** — complete with coupled weather, real sloped terrain, solar shadows, and reproducible simulations up to **3,650 days**.

> **Honest Beta Note (`v0.1.0-beta.1`):** Your plans live locally in your browser. Simulation numbers are **planning estimates, not guarantees** — zero measured-trial accuracy claims are made yet. Browser mode promises no live vendor hardware connection; optional weather/soil/location lookups query public providers directly. Found a bug or idea? **[Open an issue](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/issues)**.

---

## 1-Minute Tour

### Draw in 2D. Walk in 3D.

Every square on the Blueprint is **25 cm × 25 cm on the ground**. Edit a bed in 2D and the exact same layout stands up in photoreal 3D — zero conversion step:

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/plot-designer.png" alt="North Meadow in 2D Blueprint with the Spacing overlay and botanical crop palette." width="100%">
      <br><sub><b>2D Blueprint</b> — 25 cm grid, 8 drafting tools, spacing &amp; companion overlays, trace-photo underlay, and live Plan Stats.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-north-meadow.jpg" alt="North Meadow rendered in photoreal 3D World at clear noon with raised beds, polytunnel, greenhouse, coop, shed, and apple tree." width="100%">
      <br><sub><b>Photoreal 3D World</b> — PBR textures, daylight HDRI, single-sun shadows, ducks, bees, butterflies, and interior walk-throughs.</sub>
    </td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/readme/demo-blueprint-to-3d.jpg" alt="From a 2D blueprint to the same farm in 3D." width="100%"><br><sub><b>From blueprint to world</b> — one plan, two views.</sub></td>
    <td width="50%"><img src="docs/readme/demo-season-compare.jpg" alt="Comparing seasonal views of a growing world." width="100%"><br><sub><b>Compare seasons</b> — explore possible outcomes as planning estimates.</sub></td>
  </tr>
</table>

### What makes it different

| Capability | What you actually get |
| --- | --- |
| **True-scale 2D drafting** | 8 tools (`V` Select, `B` Plant, `A` Structure, `E` Erase, `R` Rect, `L` Line, `G` Fill, `I` Pick), `1×1`/`3×3`/`5×5` brushes, undo/redo, **22** starter templates, **56** placeable assets, **70** crops (50 baseline + 20 v5 medicinal/herbs/houseplants/microgreens), and live geometry readiness checks. |
| **19 growing worlds (nestable)** | Open fields, orchards, glass greenhouses, hoophouses, walipinis, shade houses, urban rooftops, garages, grow tents, mushroom houses, vertical warehouses, ISO containers, houseplant cabinets, shrimp RAS, aquaponics rafts, and outdoor fish ponds — **Russian-doll nestable up to 4 levels deep** with 1:1 walk-in portals. |
| **3D Land Studio & real terrain** | Search an address on a satellite map, **drag your parcel box or pull any of 8 resize handles** (opposite edge pinned), pull real 3D slopes and treelines, shape earthworks, and inspect multi-horizon soil profiles. |
| **Coupled 3D weather & lenses** | Rain streaks, reflective puddles/ripples, snowfall accumulation and roof caps (strictly excluded from roofs/interiors), frost, drought, full-moon nights, **Forecast** time-lapse playback, and draped **Moisture / VPD / Frost / Snowpack** lenses. |
| **Deterministic simulations** | Run **60–3,650-day** scenarios for one selected world with a frozen plan and weather series. Ordinary new UI runs use `crop-model-v1` and optionally `environment-v1`; other versioned models remain in the engine for supported records. |
| **Hardware & Quick Capture** | **28** brand-neutral hardware archetypes with import/export JSON config (plus an AI research prompt), EXIF photo log, voice/text notes, and Sensor / Soil Lab CSV import. Browser mode does not connect live hardware. |
| **Portable & responsive UX** | Click-and-drag **resizable workspace panes** (saved cleanly outside your plan blob), mobile-friendly responsive chrome (`390px–1440px+`), and **atomic journaled v2 JSON backups** with conflict detection & recovery. |

---

## Install & run locally

FarmFriend runs on your computer; no FarmFriend account, API key, or database is needed. Choose the path that feels comfortable. The setup downloads software and packages from the internet; optional weather, maps, and other lookups may contact public providers when you use them.

### 1. New to coding? Ask a free AI chat for help

Open a free AI chat such as ChatGPT, Claude, or Gemini and paste the prompt below. You will run the commands yourself on your computer.

```text
Help me install and run the open-source FarmFriend app locally. I have no coding experience. First ask whether I use macOS, Windows, or Linux, then guide me one small step at a time and wait for my result before proceeding.

Help me install an official Node.js LTS release, version 20 or newer, from https://nodejs.org/ and Git from https://git-scm.com/. Prefer a current LTS release at least 22.12 so the test tools are supported. Show how to open Terminal on macOS/Linux or PowerShell on Windows, and check node --version, npm --version, and git --version. If Node is older than 20, guide me to upgrade it.

Help me choose a local folder and run these commands, explaining each one:
git clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git
cd ff-land-plan
npm ci
npm run dev

Then help me open http://localhost:5173 in my browser and stop the server with Ctrl+C when finished. If port 5173 is busy, use the local URL Vite prints or show me how to choose another localhost port. If Windows PowerShell blocks npm scripts, explain a safe session-only workaround or use Command Prompt; do not permanently weaken my system settings. On macOS, explain how to install Apple's Command Line Tools if Git asks for them.

Keep the app and development server local to my computer. Do not ask for API keys, accounts, passwords, or other secrets. Do not ask me to upload my files or share private paths. Explain any error in plain language and suggest only the next safe troubleshooting step.
```

### 2. Using an AI coding agent?

Open Codex, Claude Code, Cursor, Antigravity, or another coding agent in the local folder where you want the project, and paste:

```text
Install and run FarmFriend locally. Check that Git and Node.js 20 or newer are available, and tell me if a prerequisite is missing. Clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git, enter ff-land-plan, run npm ci, and start npm run dev on localhost. Verify that the local URL responds and report the URL and any blockers. Do not edit repository files, deploy, expose the server to the network, or ask for secrets, API keys, passwords, or accounts.
```

### 3. Terminal quickstart

Install a current [Node.js LTS](https://nodejs.org/) and [Git](https://git-scm.com/). The package declares Node 20+, but Vite requires Node 20.19+ within the 20.x line or Node 22.12+; Vitest 5 supports Node 22.12+ within the 22.x line, 24.x, or 26+. Choose a current supported LTS to run the full toolchain. In Terminal (macOS/Linux), PowerShell, or Command Prompt (Windows), run:

```sh
git clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git
cd ff-land-plan
npm ci
npm run dev
```

Open [http://localhost:5173](http://localhost:5173), or the localhost address printed by Vite if that port is busy. Stop it with `Ctrl+C`. macOS may offer to install Command Line Tools when Git first runs; on Windows, use Command Prompt if PowerShell's execution policy blocks `npm`. All 21 demo farms are available without an account. The voxel browsers are at `/showcase.html` and `/gallery.html`.

| Profile | Command | What it does |
| --- | --- | --- |
| Standard development | `npm run dev` | Local-first app; all six core-loop flags default to on. |
| Demo development | `npm run dev:demo` | Development server with all six flags explicitly on. |
| Beta development | `npm run dev:beta` | Local browser beta profile with an empty API base. |
| Standard build | `npm run build` | Type-check and build the standard production app. |
| Demo build | `npm run build:demo` | Type-check and build with the six flags explicitly on. |
| Beta build | `npm run build:beta` | Build the browser beta and its manifest. |
| GitHub Pages | `npm run build:pages` / `npm run preview:pages` | Build for `/ff-land-plan/` and preview that build locally. |
| Experimental server | `npm run build:server && npm run start:server` | Build and start the optional unauthenticated API on `127.0.0.1:8787`; outside the browser beta. |

On Windows, the demo and beta profile scripts use POSIX-style environment assignments; run those profiles in Git Bash. The standard quickstart works in PowerShell or Command Prompt.

The optional server has **no general authentication**; `FF_WEBHOOK_TOKEN` protects webhook and NDVI ingest routes only. Do not expose it to an untrusted network. See [Security](SECURITY.md).

---

## All 19 growing worlds

FarmFriend ships **21 ready-made demo farms** (`1–9` core + `101–112` showcase) covering **all 19 growing-world archetypes** — load and explore every single one the moment the app opens:

### Outdoor, Protected & Urban Worlds

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-food-forest.jpg" alt="Food Forest Orchard with multi-layer canopy trees, understory beds, and woodland valley horizon." width="100%">
      <br><sub><b>Orchard / Food Forest</b> — multi-layer canopy shade &amp; perennial beds.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-urban-terrace.jpg" alt="Urban Rooftop Terrace sitting on a poured-concrete rooftop plinth surrounded by a distant stepped city skyline." width="100%">
      <br><sub><b>Urban Rooftop Terrace</b> — concrete plinth, coping parapet, coopered barrel &amp; city skyline.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-walipini.jpg" alt="Passive-solar earth-bermed walipini greenhouse with south glazing and raised beds." width="100%">
      <br><sub><b>Passive Solar / Walipini</b> — earth-bermed winter greenhouse.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-greenhouse.jpg" alt="Venlo multi-bay glass greenhouse interior with actuated ridge vents, concrete drain trench, and NFT channels." width="100%">
      <br><sub><b>Glass Greenhouse</b> — multi-bay Venlo frame, actuated vents &amp; NFT runs.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-hoophouse.jpg" alt="Arched polycarbonate hoophouse interior with trellised tomatoes and weed-barrier aisles." width="100%">
      <br><sub><b>Hoophouse / Tunnel</b> — arched ribs, furrowed loam &amp; trellised rows.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-shade-house.jpg" alt="50 percent knitted HDPE shade cloth nursery with cedar timber framing and herb benches." width="100%">
      <br><sub><b>Shade / Lath House</b> — 50% knitted HDPE shade cloth &amp; misting benches.</sub>
    </td>
  </tr>
</table>

### Indoor CEA, Specialty & Residential Worlds

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-warehouse.jpg" alt="36 by 20 meter vertical greens warehouse with tiered LED racks and HVAC ducting." width="100%">
      <br><sub><b>Vertical Farm Warehouse</b> — multi-tier LED facility &amp; Rack Tier Inspector.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-container.jpg" alt="40 ft ISO shipping container farm interior with ribbed air sock, LEDs, and stacked racks." width="100%">
      <br><sub><b>Container Farm</b> — 40 ft ISO interior, ribbed air-sock &amp; high-density racks.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-mushroom-house.jpg" alt="Mushroom fruiting house with stainless misting rails, pearl oyster rosettes, shiitake logs, and drain trench." width="100%">
      <br><sub><b>Mushroom Fruiting House</b> — sculpted oyster rosettes, shiitakes &amp; mist rails.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-garage.jpg" alt="Garage lung room housing dual 4x4 medical grow tents with flanged exhaust damper, mini-split HVAC, and pegboard." width="100%">
      <br><sub><b>Garage / Lung Room</b> — dual nested 4×4 tents, flanged duct &amp; tool pegboard.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-tent.jpg" alt="Cutaway residential grow tent with carbon filter, inline fan, LED bar light, and diamond Mylar floor against a soft studio halo." width="100%">
      <br><sub><b>Grow Tent</b> — cutaway shell, ducting, Mylar spill tray &amp; controller.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-houseplant.jpg" alt="Venetian-plaster houseplant glass cabinet and shelving rack with LED hoods and fiddle-leaf fig." width="100%">
      <br><sub><b>Houseplant Cabinet</b> — Venetian plaster, baffled LED hoods &amp; tropicals.</sub>
    </td>
  </tr>
</table>

### Aquaculture & Living Water Worlds

<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-shrimp-ras.jpg" alt="Indoor whiteleg shrimp RAS hall with bolted marine-teal fiberglass tanks and drum filter." width="100%">
      <br><sub><b>Shrimp RAS Hall</b> — marine-teal tanks and a drum filter layout.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-aquaponics.jpg" alt="Aquaponics raft house with cooling-pad wall shadows and deep-water lettuce rafts." width="100%">
      <br><sub><b>Aquaponics Raft House</b> — deep-water rafts, fish tanks and evaporative pad.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-aqua-pond.jpg" alt="Outdoor aquaculture pond with bird-net frame, cedar curb, paddlewheel aerator, and raised beds." width="100%">
      <br><sub><b>Outdoor Aquaculture Pond</b> — bird-net frame, aerator, IBC tote &amp; bank beds.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>More worlds:</b> Open Field, Garden Beds, Cold Frame, Indoor Mushroom Room &amp; 170+ Voxel Dioramas</summary>
<br>
<table>
  <tr>
    <td width="33%" valign="top">
      <img src="docs/readme/world-mushroom.jpg" alt="Mushroom Warehouse grow room with epoxy floor and yellow safety striping." width="100%">
      <br><sub><b>Indoor Grow Room</b> — epoxy floor, aisle drain &amp; steel fruiting racks.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/world-rack-tiers.jpg" alt="Exploded Rack Tier Inspector selecting level T3 inside Vertical Greens Warehouse." width="100%">
      <br><sub><b>Rack Tier Inspector</b> — isolate &amp; paint individual rack levels.</sub>
    </td>
    <td width="33%" valign="top">
      <img src="docs/readme/voxel-dioramas.jpg" alt="Nine deterministic voxel environment dioramas rendered in showcase.html." width="100%">
      <br><sub><b>Voxel showcase</b> — 170+ deterministic builders in <code>showcase.html</code> &amp; <code>gallery.html</code>.</sub>
    </td>
  </tr>
</table>
<p><i>All 19 archetypes:</i> <code>open-field</code>, <code>garden-beds</code>, <code>greenhouse-glass</code>, <code>hoophouse</code>, <code>cold-frame</code>, <code>grow-tent</code>, <code>grow-room</code>, <code>warehouse-vertical</code>, <code>container-farm</code>, <code>shrimp-ras</code>, <code>aquaponics-house</code>, <code>aquaculture-pond</code>, <code>garage</code>, <code>mushroom-house</code>, <code>shade-house</code>, <code>passive-solar-greenhouse</code>, <code>urban-terrace</code>, <code>orchard-food-forest</code>, and <code>houseplant-zone</code>.</p>
</details>

---

## Weather, Land Studio & 3D Edit

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-snow.jpg" alt="North Meadow under heavy snowfall accumulation with snow-capped roofs and dry ground sheltered under the coop run." width="100%">
      <br><sub><b>Snowfall &amp; shelter</b> — snow displacement, roof caps &amp; dry sheltered ground.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-rain.jpg" alt="North Meadow during a heavy rainstorm with falling rain streaks, reflective puddles, and surface ripples." width="100%">
      <br><sub><b>Heavy rainstorm</b> — rain streaks, reflective puddles &amp; ripple normals.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/world-weather-night.jpg" alt="North Meadow under a starry full-moon night sky with fireflies and warm glowing structure interiors." width="100%">
      <br><sub><b>Full-moon night</b> — starry sky, fireflies &amp; warm glowing structure interiors.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/world-studio-brainstorm.jpg" alt="North Meadow in 3D Edit Studio mode with Brainstorm spatial pins, companion auras, and Solstice Shadow Sweep." width="100%">
      <br><sub><b>3D Edit &amp; Brainstorm</b> — non-destructive pins, companion auras &amp; Solstice Shadow Sweep.</sub>
    </td>
  </tr>
</table>

In Blueprint, use `[` / `]` to change brush size and Space-drag to pan. In World, `Tab` toggles 3D Edit, `X` toggles X-Ray, `W A S D` moves in Walk, Fly, or Studio, and `Esc` exits.

---

## Clean, everyday planning screens

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-dashboard.png" alt="Farm Dashboard showing alerts, Start on Real Land, and blueprint thumbnails of demo worlds." width="100%">
      <br><sub><b>Dashboard</b> — live blueprint previews, alerts, and 21 demo worlds ready to explore.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-crops.png" alt="Crop Library showing 70 crops with aligned metadata rows, frost tolerance, feeder class, and spacing." width="100%">
      <br><sub><b>Crop Library</b> — 70 searchable, filterable crops (plus your own custom crops).</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-calendar.png" alt="Planting Calendar showing 44 seasonal sow, transplant, and harvest bars aligned to last and first frost dates." width="100%">
      <br><sub><b>Planting Calendar</b> — frost-aligned sow, transplant &amp; harvest timeline.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-weather.png" alt="Live Weather page displaying temperature, VPD, dew point, solar radiation, soil temp/moisture by depth, and 15-minute intervals." width="100%">
      <br><sub><b>Live Weather</b> — VPD, soil depth profiles, NWS alerts &amp; 15-minute nowcast.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-quick-capture.png" alt="Quick Context Capture panel open in Blueprint." width="100%">
      <br><sub><b>Quick Capture</b> — record photos, notes, and imported observations.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/ui-simulations-done.png" alt="Completed 120-day Normal Weather simulation with estimated yield and water use." width="100%">
      <br><sub><b>Simulation results</b> — compare planning estimates for a selected world.</sub>
    </td>
  </tr>
</table>

---

## Pull Request Artifacts & visual reviews

FarmFriend adopts GitHub's **[Pull Request Artifacts (public preview, Dec 2026)](https://blog.github.com/changelog/2026-12-15-pull-request-artifacts-public-preview/)** so visual proof lives in each PR's dedicated **Artifacts tab** (tied to the exact head commit) instead of getting buried in comment threads.

Contributors and coding agents can attach **Markdown reports** (with embedded screenshots/videos) or **self-contained interactive HTML dashboards** (e.g., before/after 3D comparisons, draw-call deltas, gauntlet scorecards) right from the terminal:

```sh
# Install once (preview extension)
gh extension install github/gh-pr-artifact

# Publish a Markdown verification report + screenshot
gh pr-artifact publish <PR_NUMBER> visual-report.md --attach ./after.png

# Publish a self-contained interactive HTML review report
gh pr-artifact publish <PR_NUMBER> release-verification.html#Beta-0.1-Visual-Report
```

To view the **Artifacts** tab on GitHub.com: **Profile picture → Feature preview → Pull Request Artifacts → Enable**. See [CONTRIBUTING.md](CONTRIBUTING.md) for the full review checklist.

*(Repo social-preview card: [docs/readme/social-preview.png](docs/readme/social-preview.png), `1280×640`.)*

---

## What it will not do (honest beta scope)

- It will not water, dose, or switch a pump.
- It requires no account and does **not** upload plans, runs, or observations in default/beta browser mode (optional external lookups send coordinates, search text, or US ZIP codes directly to the public providers listed under [Data sources & attribution](#data-sources--attribution)).
- Simulation outputs are **planning estimates, not guarantees** — zero measured-trial validation claims are made today (see [quality/beta/05-DELIVERY-PACKET.md](quality/beta/05-DELIVERY-PACKET.md)).
- No live third-party hardware/vendor connection is promised in the browser beta; observations use manual entry or CSV import (the optional Node server adds token-guarded webhooks).
- Full-workspace JSON backups exclude local binary media (`ff-pro-media`: photos, trace underlays, voice notes) and the refetchable terrain and satellite tile cache (`ff-pro-terrain`).

---

## Architecture

One typed `apiFetch` seam (`localApi` by default, or `restApi` when `VITE_API_BASE_URL` is set) and one mutation seam (`usePlanEditor`) serve every view:

```mermaid
flowchart LR
  subgraph UI["Frontends (React 19 + Vite 8)"]
    BP["2D Blueprint Canvas"]
    W3["Photoreal 3D World (Three.js, lazy)"]
    LS3["3D Land Studio & Site Campus"]
    OPS["Dashboard · Crops · Calendar · Weather · Sims · Sensors"]
    VX["Voxel Showcase (showcase.html / gallery.html)"]
  end

  subgraph Core["Seams & Pure Engine"]
    ED["usePlanEditor (undo/redo, 600 ms autosave)"]
    API["apiFetch (src/lib/api.ts)"]
    SIM["Deterministic Sim Engine (src/lib/sim/)"]
    CRE["Voxel Builders (src/creative/)"]
  end

  subgraph Local["Browser Storage (default / beta)"]
    ST["localStorage: ff-pro:v1 (plans, worlds, bias)"]
    UIX["localStorage: ff-pro:ui-layout:v1 (pane sizes)"]
    IDB["IndexedDB: ff-pro-data v4 (runs, seasons, obs, journal)"]
    MED["IndexedDB: ff-pro-media v1 (photos, underlays, voice)"]
    TER["IndexedDB: ff-pro-terrain v1 (refetchable terrain and satellite tiles)"]
    BK["Atomic v2 Backup JSON"]
  end

  SRV["Experimental Node 20+ Backend (unauthenticated, localhost by default)"]
  EXT["Optional providers: Open-Meteo, NOAA NWS, NASA POWER, SoilGrids, USDA, BigDataCloud, PHZM, USGS, Esri, OpenStreetMap / Overpass"]
  AI["Optional BYOK provider or local Ollama AI scan"]

  BP --> ED --> API
  W3 --> ED
  W3 --> API
  LS3 --> API
  OPS --> API
  VX --> CRE

  API --> SIM
  API --> ST
  API --> IDB
  API -. "media only" .-> MED
  LS3 -. "terrain tile cache" .-> TER
  LS3 -. "terrain, imagery and maps" .-> EXT
  OPS -. "opt-in AI scan" .-> AI
  API -. "VITE_API_BASE_URL" .-> SRV
  API -. "read-only lookups" .-> EXT
  ST --- BK
  IDB --- BK
```

---

## Developer reference

Community & release docs: **[User Guide](docs/USER-GUIDE.md)** · **[CHANGELOG](CHANGELOG.md)** · **[CONTRIBUTING](CONTRIBUTING.md)** · **[SECURITY](SECURITY.md)** · **[DESIGN](DESIGN.md)** · **[CODE_OF_CONDUCT](CODE_OF_CONDUCT.md)** · **[Issues & Beta Feedback](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/issues)**

<details>
<summary><b>Tech stack, pages &amp; project layout</b></summary>
<br>

- **Stack:** React 19 (`^19.3.1`), TypeScript (`^7.1.2`), Vite 8 (`^8.4.5`), Three.js (`^0.187.0`, `AgXToneMapping`, daylight HDRI IBL, PBR materials, selective bloom), `camera-controls`, Tailwind CSS 3, Wouter `^3.13.0` (hash routing), TanStack Query `^5.108.9`, Recharts `^3.11.3`, Radix UI, `react-hook-form` `^7.94.0` + Zod, `exifr`, `suncalc`, Sonner, Lucide React `^1.95.0`, Vitest `5.1.2`, Playwright `^1.66.0`.
- **Routes:** `/` (`Dashboard`), `/crops` (`Crops`), `/farms/new` & `/farms/:id/edit` (`FarmForm`), `/farms/:id/map` (`PlotDesigner` — 2D Blueprint + 3D World + Land Studio + Site Campus), `/farms/:id/calendar` (`Calendar`), `/farms/:id/weather` (`Weather`), `/farms/:id/simulations` (`Simulations`), `/farms/:id/monitoring` (`Monitoring`).
- **Verification commands:** `npm run typecheck` · `npm test` (`143` files / `976` tests at the main checkpoint) · `npm run build` · `npm run build:beta` · `npm run build:pages` · `npm run test:e2e` (`19` Playwright specs in `3` files) · `npm run check:private` · `tools/spatial-gauntlet.mjs` · `tools/weather-gauntlet.mjs`.
- **Key directories:** `src/three/` (photoreal `real*.ts`, `shells/`, `atmosphere.ts`, `sky.ts`, `water.ts`, `weatherSurface.ts`, `siteWorld.ts`), `src/creative/` (preserved 170+ voxel builders), `src/lib/sim/` (pure deterministic engine: `crop-model-v1..v5`, `environment-v1..v3`, `aquaculture-v1`, `lifecycle-v1`, `resources-v1`), `src/data/` (70 crops, 10 reference cultivars, 56 assets, 22 templates, 28 hardware archetypes, 21 demo worlds), `public/art/` (botanical crop graphics), `src/server/` (experimental Node 20+ backend), `quality/` (specs, RFCs, `beta/05-DELIVERY-PACKET.md`).
- **URL hooks (DEV / QA, place BEFORE `#`):** `/?ffview=world&fftime=<0..1>&ffweather=<preset>&ffdebug=1#/farms/1/map`.

</details>

<details>
<summary><b>REST API endpoint contract (60 routes)</b> — shared by <code>localApi.ts</code>, <code>restApi.ts</code>, and <code>src/server/app.ts</code></summary>
<br>

- `GET    /api/health`
- `GET    /api/farms`
- `GET    /api/farms/:id`
- `POST   /api/farms`
- `PATCH  /api/farms/:id`
- `DELETE /api/farms/:id`
- `GET    /api/farms/:id/weather`
- `GET    /api/farms/:farmId/weather-bias` (returns saved `SiteWeatherBiasRecord` or 404 when unset)
- `PUT    /api/farms/:farmId/weather-bias` (saves `deltaTMinC`, `deltaTMaxC`, `deltaRhPct`, nonnegative `windShelterFactor`, optional `pairedDays`/`source`)
- `DELETE /api/farms/:farmId/weather-bias`
- `GET    /api/farms/:id/forecast`
- `GET    /api/farms/:id/weather/history?limit=24`
- `GET    /api/farms/:id/weather/alerts` (NOAA NWS severe/extreme alerts proxy)
- `GET    /api/farms/:id/alerts`
- `PATCH  /api/alerts/:id/read`
- `POST   /api/farms/:id/alerts/read-all`
- `GET    /api/farms/:id/sensors`
- `POST   /api/farms/:id/sensors`
- `PATCH  /api/sensors/:id`
- `DELETE /api/sensors/:id`
- `GET    /api/sensors/:id/readings?limit=20`
- `POST   /api/sensors/:id/readings`
- `GET    /api/farms/:id/observations?environmentId=...`
- `POST   /api/observations`
- `PATCH  /api/observations/:id`
- `DELETE /api/observations/:id`
- `POST   /api/farms/:id/webhooks/tempest` (token-guarded when `FF_WEBHOOK_TOKEN` is set)
- `POST   /api/farms/:id/webhooks/ecowitt` (JSON, CSV, or form-urlencoded; token-guarded)
- `POST   /api/farms/:id/webhooks/mqtt` (token-guarded)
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
- `PATCH  /api/farms/:id/environments/:environmentId` (persists `parentEnvironmentId`, `parentAnchor`, `brainstorm`)
- `DELETE /api/farms/:id/environments/:environmentId`
- `POST   /api/farms/:id/environments/:environmentId/duplicate`
- `GET    /api/farms/:id/environments/:environmentId/plan`
- `POST   /api/farms/:id/environments/:environmentId/plan`
- `GET    /api/farms/:id/selected-environment`
- `PATCH  /api/farms/:id/selected-environment`
- `GET    /api/farms/:id/ndvi-estimate`
- `POST   /api/farms/:id/ndvi/ingest` (token-guarded)
- `GET    /api/farms/:id/simulations` (legacy records, read-only)
- `DELETE /api/simulations/:id`
- `GET    /api/farms/:id/sim-runs`
- `POST   /api/farms/:id/sim-runs`
- `PUT    /api/sim-runs/:id`
- `DELETE /api/sim-runs/:id`
- `GET    /api/farms/:id/seasons`
- `PUT    /api/seasons/:id`
- `DELETE /api/seasons/:id`
- `GET    /api/crops`
- `POST   /api/crops`

</details>

<details>
<summary><b>Optional backend swap &amp; simulator contract notes</b></summary>
<br>

- Set `VITE_API_BASE_URL=http://localhost:8787/api` in `.env.local` to swap `apiFetch` from `localApi` to `createRestApi(base)` (`src/lib/restApi.ts`) against the built-in Node 20+ server (`FF_SERVER_PORT`, `FF_SERVER_HOST`, `FF_SERVER_DATA_DIR`, `FF_WEBHOOK_TOKEN`, `FF_OPEN_METEO_BASE_URL`, `FF_OPEN_METEO_API_KEY`, `FF_CORS_ORIGIN`, `FF_SENTINEL_STAC_URL` — see `.env.example`).
- Sim runs are deterministic and replay-backed: `POST /sim-runs` takes `CreateSimRunInput`, composes + replays, and returns a frozen `RunRecord` (config + daily weather series + summary). `PUT /sim-runs/:id` persists a management fork or cached ensemble without recomposing weather.
- Versioned additive contracts: `crop-model-v1..v5` (ordinary new runs default to `crop-model-v1`), `environment-v1..v3`, `aquaculture-v1`, `assets-v1..v2`, `resources-v1`, `lifecycle-v1` (up to `3,650` days per run). Unsupported/legacy records preserve their stored summary rather than replaying against current catalogs.
- Observations carry durable `evidenceOrigin` (`synthetic | measured | reference-model | unknown`); legacy records stay `unknown` and are never promoted to `measured`.
- Farm-level `/plan` routes are a single-world compatibility adapter; multi-world farms always target an explicit `environmentId`.
- Storage keys: `ff-pro:v1` (plans/worlds/settings), `ff-pro:ui-layout:v1` (resizable pane sizes), `ff-pro-data` IDB v4 (`runs`, `seasons`, `ensembles`, `observations`, `calibrations`, `restoreJournal`), `ff-pro-media` IDB v1 (local binary media), `ff-pro-terrain` IDB v1 (refetchable terrain and satellite tiles). Media and terrain caches are excluded from JSON backups.

</details>

## Data sources & attribution

In browser-local / beta mode, optional lookups call these public providers directly (sending coordinates, place search text, or a 5-digit US ZIP code):

- **Weather, forecast, archive, geocoding, ensemble, flood, air quality & climate:** [Open-Meteo](https://open-meteo.com) (CC BY 4.0). **Free tier is non-commercial** — commercial deployments require an [Open-Meteo commercial plan](https://open-meteo.com/en/pricing) or self-hosted Open-Meteo (proxyable via `src/server/weatherProxy.ts`).
- **US active weather alerts:** [NOAA National Weather Service](https://www.weather.gov/documentation/services-web-api) (public domain; coordinates rounded to 4 decimals).
- **Historical meteorological ensemble fallback:** [NASA POWER](https://power.larc.nasa.gov) (public domain).
- **Soil properties:** [ISRIC SoilGrids](https://soilgrids.org) (CC BY 4.0) and [USDA NRCS Soil Data Access](https://sdmdataaccess.nrcs.usda.gov).
- **Reverse geocoding & US hardiness zone:** BigDataCloud client reverse-geocode (`api.bigdatacloud.net`) and PHZM API (`phzmapi.org`).
- **Terrain, imagery & maps:** USGS 3DEP elevation and NAIP imagery, Esri World Imagery, and OpenStreetMap tiles and Overpass.
- **Optional bring-your-own AI scan** (Quick Capture): off by default; only contacted if you enter your own API key or local Ollama URL and trigger a scan.

## License

[GNU AGPLv3](LICENSE) (`AGPL-3.0-only`). Commercial dual-licensing is available separately by contacting the repository maintainers.
