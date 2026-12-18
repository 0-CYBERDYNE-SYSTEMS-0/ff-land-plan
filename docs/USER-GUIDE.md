# FarmFriend User Guide

FarmFriend is a browser-based farm planner and growing-world simulator for backyard gardens, greenhouses, high tunnels, grow tents, indoor rooms, vertical farms, container farms, and open fields.

Everything you draw lives on a real-world **25 cm × 25 cm grid**, stays saved inside your browser (no account required), and opens directly in both a **2D Blueprint** editor and an interactive **3D World** viewer.

---

## Before You Start: Four Things to Know

1. **Your workspace stays in this browser.** There is no account and no automatic cloud sync or cross-device backup in the standard/beta browser mode. Clearing browser site data, switching browsers/profiles, or losing a device can erase your local work — download a **Full Backup JSON** regularly (see [Step 8](#step-8-exports-vs-full-backups--safe-restore)).
2. **External lookups are optional and read-only.** When you search a place, use GPS/photo EXIF location, check weather, or create a simulation, your browser sends coordinates (or search text / 5-digit US ZIP code) directly to named public providers. Your plans, runs, and observations are **not** uploaded automatically (see [Step 9](#step-9-privacy-external-data-providers--running-locally)).
3. **Simulation results are estimates, not guarantees.** Reference-model comparisons are not measured-trial accuracy, and synthetic fixtures are for software testing only. See [Step 7](#step-7-reading-results--evidence-labels) before trusting any yield number.
4. **Network is required to open the app.** Once loaded, editing and the built-in **Help & beta feedback** guide keep working even if external weather providers fail.

---

## Quick Start (5 Minutes)

If you want to try FarmFriend right away without changing any settings:

1. **Open the Dashboard.** You will see nine ready-made demo worlds (IDs 1–9), from **North Meadow** to **Vertical Greens Warehouse**, plus a dismissible **Welcome to the FarmFriend simulator beta** card.
2. **Open a world.** Click **1. Open Blueprint & 3D** on the welcome card (or click **Design** on any farm card). No sample IDs or special URL parameters are needed.
3. **Make one change.** Press `B` (**Plant**), pick a crop from the right-hand palette, and click or drag across a bed. Wait a moment until the header badge reads **Saved**.
4. **Inspect in 3D.** Click **World** in the top header. Drag to orbit and scroll to zoom.
5. **Run a simulation.** Click **Simulate** in the top header (or switch to **Simulations** in the sidebar), click **+ New Run**, pick a scenario such as **Normal Weather** or **Dry Summer**, choose a duration (default `120` days, or `90d` / `180d`), and click **Create Run**.
6. **Save a backup.** Click **Export Full Backup** in the bottom desktop footer (or open the mobile menu `☰` and tap **Backup**) to download a timestamped `farmfriend-workspace-*.json` file.

![Farm Dashboard showing active weather alerts, the Create your garden prompt, and the seeded demo world cards with Design, 3D World, and Simulate actions.](./readme/ui-dashboard.png)

---

## The Nine Represented Growing Worlds

FarmFriend includes 9 seeded demo farms (IDs 1–9) and supports 9 growing-world archetypes when creating or adding worlds:

| Archetype | Example demo world | Rain enters? | Lighting mode | Typical systems |
|---|---|---|---|---|
| **Open Field** (`open-field`) | North Meadow, South Wheat Field, Market Field | Yes | Natural sunlight | Beds, containers |
| **Garden Beds** (`garden-beds`) | Backyard Homestead | Yes | Natural sunlight | Beds, containers |
| **Glass Greenhouse** (`greenhouse-glass`) | Greenhouse Range | No | Natural + supplemental | Beds, containers, hydro |
| **Hoophouse / Tunnel** (`hoophouse`) | High Tunnel Tomatoes | No | Natural + supplemental | Beds, containers |
| **Cold Frame** (`cold-frame`) | _(add via Add world)_ | No | Natural | Beds, containers |
| **Grow Tent** (`grow-tent`) | Grow Tent — Room 1 | No | Supplemental only | Beds, containers, hydro |
| **Indoor Grow Room** (`grow-room`) | Mushroom Warehouse | No | Supplemental only | Beds, containers, hydro, racks |
| **Vertical Farm Warehouse** (`warehouse-vertical`) | Vertical Greens Warehouse | No | Supplemental only | Racks, hydro, containers |
| **Container Farm** (`container-farm`) | _(add via Add world)_ | No | Supplemental only | Racks, hydro, containers |

> **Tip:** Demo farms stay separate from personal gardens you create. Once you create your own garden, demo worlds collapse under a **Show Demo Worlds** toggle on the Dashboard.

---

## Step 1: Create or Edit a Garden

1. Click **Add Garden** on the Dashboard (or the **+** icon in the sidebar).
2. *(Optional)* Use **Quick Start from Photo or Voice** at the top of the form:
   - Click **Drop or pick yard/tent photo** to read JPEG/HEIC EXIF GPS coordinates and fill location, USDA zone, estimated frost window, and soil type automatically.
   - Or type/dictate a plain sentence like `"4x4 grow tent in Portland with basil and tomatoes"` and click **Fill**.
3. **Name your garden** and add an optional short note.
4. **Pick a space type** (**Backyard / Outdoor**, **Greenhouse**, **Hoophouse / Tunnel**, **Grow Tent**, **Indoor Grow Room**, or **Vertical Farm**).
   - Switch between metric (`m · °C`) and imperial (`ft · °F`) anytime using the unit toggle in the sidebar, mobile header, or plot-size card.
5. **Set the plot size.** Choose a quick-pick preset (or grow-tent preset like `4×4 ft`) or type **Width** and **Length** (`0.5 m` to `60 m`).
   - *Note:* Dimensions are stored internally in metres as your **editable garden footprint**. The hectare total shown on the Dashboard is site metadata derived from that footprint.
6. **Set the location.**
   - Type a town, city, or region in **Place search** and click **Search**, then select a result; **or**
   - Click **Use my location** to use browser GPS.
   - FarmFriend automatically queries external services for estimated frost dates (ERA5 10-year normals) and soil type (USDA NRCS SDA in the US, or ISRIC SoilGrids globally). These are **external estimates, not measured site data**.
7. *(Optional)* Expand **Customize coordinates, soil & frost dates** to enter exact latitude, longitude, elevation (`m`), soil type, or your own **Last spring frost** and **First fall frost** (`MM-DD`). Leave frost dates blank for frost-free climates, or click **Estimate from latitude**.
8. Click **Create garden**. You will land directly in the **Plot Designer** for your new garden.

To change these details later, click the pencil (**Edit**) icon on a farm card from the Dashboard.

---

## Step 2: Design Your Layout in 2D Blueprint

Open **Design & 3D** in the sidebar (or click **Design** on a Dashboard farm card) to enter the Plot Designer.

![2D Blueprint view of North Meadow showing drawing tools, Spacing and Companions toggles, Trace Photo, Capture, Export, and the Plan Stats panel under Insights.](./readme/plot-designer.png)

### Drawing tools

Select tools from the toolbar or press their single-letter shortcut keys:

| Tool | Key | What it does |
|---|---|---|
| **Select** | `V` | Inspect cells, plants, spacing, and structures without painting. |
| **Plant** | `B` | Paint the active crop from the right-hand palette. |
| **Structure** | `A` | Place beds, paths, ponds, fences, trees, sheds, or indoor CEA equipment (45 assets total). |
| **Erase** | `E` | Remove painted crops or ground cells. |
| **Rectangle** | `R` | Drag a filled or outlined rectangle of beds or crops. |
| **Line** | `L` | Draw a straight row, trench, fence, or trellis. |
| **Fill** | `G` | Flood-fill a contiguous region (for example, filling a whole raised bed with lettuce). |
| **Pick** | `I` | Eyedropper — sample any crop or ground cell on the canvas. |

- **Brush size:** Press `[` or `]` to cycle between `1×1`, `3×3`, and `5×5` cells.
- **Pan & zoom:** Hold `Space` and drag to pan; use scroll/pinch or the zoom buttons to zoom.
- **Undo / Redo:** Click **Undo** / **Redo** in the toolbar, or press `Ctrl+Z` / `Ctrl+Shift+Z` (`Cmd+Z` / `Cmd+Shift+Z` on Mac).
- **Overlays:** Toggle **Spacing** (flags overcrowded crops using real catalog math) and **Companions** (highlights helpful and competing neighbor pairings), plus **Plants** / **Ground** visibility layers.
- **Right-hand rail tabs:** Switch between **Build** (**Plants** and **Beds & Structures** palettes), **Insights** (live Plan Stats: planted area, bed area, estimated yield, water use, and crop families), and **Starters**.

### Using Starter Templates

Open the **Starters** tab in the right-hand rail to load one of 12 measured starter layouts (matched to your world type):
- **Outdoor:** Salad Garden, Salsa Bed, Pollinator Strip, Four-Bed Rotation, Three Sisters Field
- **Protected:** Tunnel Tomatoes, Cold Frame Salads, Greenhouse Benches
- **Enclosed / Indoor:** Tent Starters, Grow Room Bench, Warehouse Greens, Container Farm Greens

Applying a template resolves crop names against your catalog and can be undone as a single action.

### Multiple worlds & tiered racks

If a farm has multiple growing worlds (for example, a backyard plus a greenhouse or container farm):
- Click **Site** in the header to view the whole site layout.
- Click **Add world** to add another growing world archetype to the same farm.
- Use the **Selected growing world** dropdown in the header to jump between worlds.
- For vertical racks and multi-level benches, use the **Selected growing level** dropdown to paint crops separately on the floor vs. each rack tier.
- Check the **Layout readiness** audit inside the Growing Systems panel after moving racks, levels, or equipment — it flags out-of-bounds footprints, overlaps, collisions, and tier-clearance issues.

### Resizing & Settings

Click **Settings** in the toolbar to adjust **Width**, **Length**, or **Allow planting outside beds**, then click **Apply**. If shrinking the plot would remove existing crops, ground cells, or equipment, FarmFriend warns you with exact counts before applying it as one undoable step.

### Save status badge

The top-right badge shows your real save state:
- **Ready** — no unsaved changes since opening.
- **Unsaved** — edits are queued (autosave runs ~600 ms after you stop drawing).
- **Saving…** — writing to browser storage.
- **Saved `<time>`** — browser accepted the latest snapshot.
- **Save failed** — storage rejected the write (for example, quota exceeded). Click **Retry save** and see [Troubleshooting](#troubleshooting-save-failures--recovery).

> **Keyboard limitation:** Core non-canvas controls (creating gardens, settings, save status, backups, exports, and Help) work by keyboard. Full keyboard painting on the pointer-based 2D Blueprint canvas is **not** implemented yet.

---

## Step 3: Photos, Trace Underlays, Voice Notes & Sensor CSVs

FarmFriend gives you two toolbar tools in Plot Designer — **Trace Photo** and **Capture** — plus **Quick Capture** on the **Sensors (Optional)** (Monitoring) page.

![Quick Context Capture panel open above the 2D Blueprint with Photo / EXIF, Voice / Note, and Sensor / Soil CSV tabs plus the backup-exclusion notice.](./readme/ui-quick-capture.png)

### A. Trace over a real photo (2-Point Scale)

Use a drone photo, satellite screenshot, yard snapshot, or grow-room floor sketch to draw beds to exact scale:

1. In Plot Designer (Blueprint view), click **Trace Photo** → **Upload photo** (or upload a photo inside **Capture** and click **Trace on 2D Blueprint**).
2. Adjust **Opacity** so you can clearly see both your photo and the 25 cm grid.
3. Use **Offset X (m)**, **Offset Y (m)**, and **Rotate (°)** to line up edges with the grid.
4. Click **2-Point Scale** to calibrate exact size:
   - Click **point 1** at one end of a known straight edge (for example, a 4 m raised bed or 10 ft fence).
   - Click **point 2** at the other end.
   - Enter the **real length** and confirm — FarmFriend rescales the image automatically.
5. Click the **Lock** icon inside the **Trace Photo** popover so you don't nudge the photo while drawing, then trace your beds and crops over it.
6. Use the **Eye** icon to hide/show the underlay anytime, or **Clear** to remove it.

*Note:* Trace underlays are stored **one per farm** in this browser (`ff-pro-media`) and do **not** appear in PNG exports unless drawn as an opt-in underlay option.

### B. Photo / EXIF & the Saved Local Photo Log

1. Click **Capture** in Plot Designer (or **Quick Capture** on Monitoring) and choose the **Photo / EXIF** tab.
2. Drag and drop a photo or click **Choose photo** (supports JPEG, PNG, WebP, and iPhone HEIC/HEIF).
3. FarmFriend reads EXIF metadata locally. If GPS coordinates are present, it looks up place name, USDA hardiness zone, 10-year ERA5 frost estimates, soil estimates, and solar daylight. *(Note: many messaging apps strip GPS metadata from photos.)*
4. Choose what to do with the photo:
   - **Apply to farm** — updates the farm's coordinates, label, elevation, estimated frost dates, and soil type.
   - **Trace on 2D Blueprint** — loads the photo directly as your calibrated trace underlay.
   - **Save photo locally** — saves the original photo into this farm's **Saved local photos** log in `ff-pro-media`.
5. **Manage your saved photos** directly below in the **Saved local photos** list:
   - Click a thumbnail or the **Eye** icon to open a larger preview (press `Esc` to close).
   - Click the **Layers** icon to load a saved photo onto the 2D Blueprint for tracing *(when opened from Plot Designer)*.
   - Click **Download** to save the original photo file back to your computer.
   - Click the **Trash** icon to delete it permanently from browser storage.

> **Important about saved photos, trace underlays & voice notes:**
> - They live in a separate browser database (`ff-pro-media`) **on this device only**.
> - They are **excluded from JSON workspace backups** (to keep backups fast and portable). Use each photo's **Download** button if you need a copy elsewhere.
> - Deleting a farm automatically deletes its saved photos, trace underlay, and voice notes.
> - If your browser's media storage is full or unavailable (for example, strict private mode), FarmFriend warns you that the photo was saved **for this session only** — it will not survive a reload unless you download it.
> - iPhone HEIC previews may not render inside non-Safari browsers, even though EXIF reading works; use **Download** to open the original file.

### C. Voice / Text Notes

1. Open **Capture → Voice / Note**.
2. Click **Dictate Note** (where your browser supports the Web Speech API) or type/paste a plain note, e.g.:
   `"4x4 grow tent in Portland, OR with basil and tomatoes, 76F 58% RH, VPD 1.1 kPa, watered 1 inch, harvested 3.5 lbs tomatoes"`
3. Review the live parsed chips (space, dimensions, crops, temperature, RH, VPD, irrigation, harvest).
4. Click **Save N observations** to store measurements into your farm's observation log (with `manual` source), **Apply parsed details** to fill Blueprint dimensions/crop, or **Save note** (optionally with recorded audio) to keep it in **Saved local notes** (`ff-pro-media`).

### D. Sensor / Soil Lab CSV Import

1. Open **Capture → Sensor / Soil CSV**.
2. Drop a `.csv` file or click **Choose CSV**.
   - Auto-detects presets for **AC Infinity**, **Govee**, **SensorPush**, **Inkbird**, **Ecowitt**, and soil lab reports (**Logan Labs**, **Waypoint**, **MySoil**), plus generic observation CSVs.
3. Verify the mapped date column, metric columns, units, and optional VPD derivation, then import.
4. Imported observations appear with explicit **provenance badges** (`measured`, `synthetic`, `reference`, or `origin unknown`). Note: unverified `"measured"` labels in generic CSV imports are downgraded to `origin unknown` rather than trusted blindly; legacy records without an origin remain `origin unknown`.

### E. Optional AI Photo/Note Scan (BYOK — Off by Default)

At the bottom of **Quick Capture**, you can optionally expand **AI settings** and configure your own API key (or a local Ollama server at `http://localhost:11434`). This feature is **off by default** and never sends data unless you explicitly click **AI Photo Scan (BYOK)** or **Enhance with AI**.

---

## Step 4: Explore & Edit in 3D World

Click **World** in the Plot Designer header (or **3D World** on a Dashboard farm card).

![Backyard Homestead rendered in photoreal 3D World showing the top control pill (3D Edit, X-Ray, Brainstorm, Cinema, weather, Forecast, Lens, History) and bottom navigation dock.](./readme/hero-homestead-3d.jpg)

- **Read-only by default:** 3D opens without accidental click-to-paint changes. Drag to orbit, right-drag (or two-finger drag) to pan, scroll to zoom.
- **Navigation & views:**
  - `H` / **Cinema** — fade the bottom navigation dock for a cleaner 3D view.
  - `X` / **X-Ray** — toggle **X-Ray** roof cutaway to look inside enclosed structures.
  - **Tiers** *(on worlds with multi-level racks)* — open the exploded Rack Tier Inspector to isolate and focus individual levels (for example `T1`–`T4`).
  - `WASD` + `Esc` (or **Walk** / **Fly**) — first-person navigation (great for walking inside greenhouses, hoophouses, grow rooms, and vertical warehouses).
  - **1:1 Structure portals:** Click a greenhouse, hoophouse, shed, or container farm portal to step inside its linked child world (and exit back via the breadcrumb).
  - **Site Campus:** Click **Site** in the header and switch to **3D Campus** to see your parcel and structures together.
- **`3D Edit` Studio Mode (`Tab`):** Press `Tab` (or click **3D Edit** / **Edit**) to unlock the floating Studio dock (`1` Select & Move, `2` Paint Crop, `3` Place Asset, `4` Rectangle, `5` Line, `6` Fill, `7` Eyedropper, `8` Erase) with transform gizmos, rotate, resize, and remove controls.
- **Brainstorm:** Open the **Brainstorm Overlay** to drop non-destructive 3D spatial pins, sketch ground chalk loops, toggle Companion & Spacing 3D auras, run a **Solstice Shadow Sweep**, or compare **A/B Wipe** layout variants without overwriting your main plan.
- **Weather, time & lenses:** Use the top pill bar to pick a weather preset, toggle **Forecast** time-lapse playback, view **History**, or turn on draped 3D **agronomic lenses** (moisture, VPD, frost, snowpack — off by default).

![3D Edit Studio mode with the floating left dock and the Brainstorm Overlay panel on the right showing spatial pins, companion auras, and Solstice Shadow Sweep.](./readme/world-studio-brainstorm.jpg)

![Vertical Greens Warehouse with the exploded Rack Tier Inspector highlighting level T3 at 1.1 m.](./readme/world-rack-tiers.jpg)

---

## Step 5: Run & Compare Simulations

1. Open **Simulations** from the sidebar, Dashboard card, or the **Simulate** button in Plot Designer, then click **+ New Run**.
2. Select the **Growing world for this run** (if the farm has multiple worlds) and optionally choose a saved season under **Soil input for this run (optional)**.
3. Choose a **weather scenario** preset:
   - **Normal Weather** (`baseline` — `0 °C`, `100%` precip, `0` fertilizer boost)
   - **Dry Summer** (`drought` — `+2 °C`, `50%` precip)
   - **Heatwave** (`heat_stress` — `+3 °C`, `90%` precip)
   - **Optimal Care** (`optimal` — `0 °C`, `120%` precip, `+2` fertilizer boost)
   - **Warmer Climate (+2°C)** (`climate_change` — `+2 °C`, `80%` precip)
4. Pick a **Watering** mode (**Auto-water when dry** or **Rain / manual only**), a **Start date** (with **Next Spring** and **Today** shortcuts), and **Days (60–3650)** — default `120` days, quick buttons `90d`, `180d`, `365d`, `730d` (up to a 10-year single-run cap of `3650` days).
5. *(Optional)* Expand **Customize weather & random seed** to dial **Temp delta** (`-10` to `+10 °C`), **Precipitation** (`0%` to `300%`), or a fixed integer **Seed** for reproducible weather/pest variation.
6. Click **Create Run**.
   - Every run **freezes** its plan snapshot, environment/equipment, crop inputs, soil profile, observations, and daily weather series. Editing your live Blueprint later will **never** rewrite a saved run.
   - Ordinary new runs default to `crop-model-v1` (fresh-weight estimate basis).

   ![Configure Run form on the Simulations page showing world selector, soil input, five weather scenario presets, watering mode, start date, and 60 to 3650 day horizon.](./readme/ui-simulations.png)

7. **Play back in 3D:** Click **Open in world** on any completed run card to launch its frozen scene and use Play/Pause, speed, and the day-seek slider.

   ![Completed Normal Weather simulation run card showing estimated yield, rain, irrigated depth, water loss, stress, mature cell count, Open in world, and Create twin copy.](./readme/ui-simulations-done.png)
   - Load a second run from the same farm as a semi-transparent **Ghost** comparison to scrub two scenarios side by side.
   - Authoring an in-world intervention (watering, fertilizing, or refilling a water store) refolds the active session in memory without overwriting the saved baseline record.
8. **What if a run says "Replay unavailable"?** Historical or partial records created with missing or unsupported frozen model inputs (for example, incomplete `environment-v2` inputs or an unsupported lifecycle) intentionally **fail closed**: playback controls are disabled so FarmFriend never guesses, while your **saved summary is preserved unchanged**.

---

## Step 6: Calendar, Weather, Crop Library & Monitoring

- **Calendar:** Auto-generated from your farm's frost dates and planted crops (sow, transplant, and harvest windows).
- **Weather:** Current conditions, 7-day forecast, and active alerts (NOAA NWS in the US). If you own a personal weather station or imported observations, you can save a per-farm **SiteWeatherBias** calibration (temperature, RH, wind shelter) applied to both live weather and new runs. If the network drops, the last cached reading stays visible.
- **Crop Library (`/crops`):** Browse all **50** built-in crops with spacing, frost tolerance, sun/water needs, yield, companion, and rotation metadata, or create **custom crops** (custom IDs start at `1000` and are never renumbered).
- **Sensors (Optional) / Monitoring:** Shows plan-based soil moisture, nitrogen, NDVI estimates, alerts, optional manual sensors/readings, and **Quick Capture**. Numbers on Monitoring are **rough estimates from your plan, not live sensor telemetry**, unless you log manual readings or import a CSV.

![Planting Calendar showing seasonal sow, transplant, and harvest windows relative to last and first frost dates.](./readme/ui-calendar.png)

![Live Weather page showing current conditions, VPD, soil temperature and moisture by depth, and 15-minute precipitation intervals.](./readme/ui-weather.png)

![Crop Library showing the 50 built-in crops with category, family, and frost-tolerance filters.](./readme/ui-crops.png)

---

## Step 7: Reading Results & Evidence Labels

FarmFriend strictly separates **four** kinds of evidence so software tests are never mistaken for proven real-world accuracy:

| Evidence class | What it means | Current status in this beta |
|---|---|---|
| **Measured-trial validation** | Model output compared against independent, published measured trials with continuous daily forcing. Required for general accuracy claims. | **0 claims (`UNVERIFIED`)** — no general crop/environment accuracy is claimed yet. |
| **Reference-model agreement** | Model-to-model comparison against another published model or equation. **Not** measured-trial accuracy. | **0 claims (`UNVERIFIED`)**. |
| **Site-held-out observations** | Your own manual or CSV site records held out from calibration (`>= 14` training days; `suspect` rows excluded). | Supports held-out accuracy for **that site only**; never generalizes to other sites. |
| **Synthetic fixtures** | Deterministic test data used strictly to check software math, determinism, and import/backup code. | **Never** scientific accuracy evidence. |

- **Species defaults vs. cultivars:** `src/data/cultivars.ts` includes 10 cited **reference-only** cultivar entries across 5 crops (metadata only — they do not override production parameters). Unknown cultivar IDs fall back safely to species defaults.
- **External weather ≠ measured site data:** Open-Meteo, ERA5, NASA POWER, SoilGrids, and USDA SDA are modeled/gridded third-party inputs.
- **No live vendor promise:** The initial observation path is **manual entry or CSV import**. No specific live hardware or vendor integration is promised in the browser beta. (An optional self-hosted Node backend in `src/server/` adds token-guarded Tempest/Ecowitt/MQTT webhook endpoints and a Sentinel-2 STAC NDVI seam for advanced users.)

---

## Step 8: Exports vs. Full Backups & Safe Restore

Different buttons produce **very different** files. Use this table before sending or saving a file:

| Action | Where to find it | What it saves | Can restore full workspace? |
|---|---|---|---|
| **Export PNG image** | Plot Designer → **Export** | Static picture of the current 2D plan | No |
| **Export CSV schedule** | Plot Designer → **Export** | Planting & supply schedule for the current plan | No |
| **Export plan JSON** | Plot Designer → **Export** | Single plan only (use **Import plan JSON…** to replace that one farm's plan) | No (one plan only) |
| **Observation CSV** | Capture → **Sensor / Soil CSV** (or Twin panel) | Site measurement rows with provenance | No (observations only) |
| **Export Full Backup** | Bottom footer (desktop) or `☰` menu (mobile) | **Entire workspace** (`farmfriend-workspace` v2 JSON): all farms, 9 worlds, sites, plans, custom crops, deleted-sample markers, weather-bias calibrations, all 5 IndexedDB stores (`runs`, `seasons`, `ensembles`, `observations`, `calibrations`) with exact keys, plus any unsaved pending edits | **Yes** (except `ff-pro-media` blobs) |

### What a Full Backup excludes
- **Local binary media (`ff-pro-media`):** saved photos, trace photo underlays, and voice notes. *(The export toast tells you how many items were excluded; download individual photos from **Capture → Photo / EXIF** if you need them elsewhere.)*
- Weather/API caches (automatically refetchable), light/dark theme, and unrelated browser keys.

> **Privacy reminder:** A Full Backup JSON can contain exact farm coordinates, names, and observations. Share it deliberately.

### How to restore a Full Backup

1. Click **Restore Backup** in the bottom footer (or `☰` menu → **Restore** on mobile) and choose a `.json` backup file.
   - Supported inputs: current v2 `farmfriend-workspace`, legacy v1 `farmfriend-workspace-backup`, and raw `ff-pro:v1` recovery snapshots.
   - Unsupported future versions, corrupted JSON, duplicate IDs, missing references, unknown required stores, and files over **25 MB** are rejected **before** any existing data is touched.
2. **Inspect the Preview dialog.** Check counts for farms, worlds, planted targets, sim runs, seasons, ensembles, observations (broken down by `measured/site`, `synthetic`, `reference-model`, and `origin unknown`), and any warnings (such as unsaved drafts or existing `ff-pro-media` items).
3. Click **Download current backup first** if you want a safety copy of what's currently in your browser.
4. Click **Cancel** to walk away with zero changes, or **Replace local workspace** to proceed.
   - *Restoring replaces your entire local workspace — it does not merge two workspaces.*
   - All 5 IndexedDB stores replace together inside one atomic transaction with a recovery journal, then `localStorage` commits and the page reloads cleanly.

### Troubleshooting Save Failures & Recovery

**Never clear browser site data as your first troubleshooting step.**

- **`Save failed` / Quota exceeded:** Keep the tab open. Click **Clear caches & Retry** in the red alert bar (this removes only refetchable weather/soil caches, not your plans), then click **Export Full Backup** so even pending unsaved edits are captured.
- **Changed in another tab:** Multi-tab edits are not merged. Keep both tabs open, click **Export Full Backup** in the tab whose edits you want to keep, close the other FarmFriend tabs, then reload or restore.
- **Corrupt saved data / recovery mode:** If FarmFriend cannot open your saved data on boot, it pauses editing and will **not** silently wipe your data with a fresh sample. Click **Download original data**, then **Restore Backup JSON** from a prior backup (or click **Help & recovery guide**).
- **Interrupted restore screen:** If the browser closed mid-restore, FarmFriend opens an **An interrupted workspace restore needs recovery** screen and blocks editing/autosave. Click **Download raw recovery** first if you want an extra safety copy, then click **Complete safe recovery** — FarmFriend deterministically finishes a committed restore or rolls back to your complete previous workspace.

---

## Step 9: Privacy, External Data Providers & Running Locally

### External network requests (local browser mode)

| Provider | When called | Input sent |
|---|---|---|
| **Open-Meteo** (forecast, archive, geocoding, ensemble, flood, climate, air quality) | Place search, weather, frost normals, simulations | Latitude/longitude or place search text |
| **NOAA / NWS** (`api.weather.gov`) | Active US severe weather alerts | Latitude/longitude (rounded to 4 decimals) |
| **NASA POWER** (`power.larc.nasa.gov`) | Historical ensemble weather fallback | Latitude/longitude |
| **USDA NRCS SDA & ISRIC SoilGrids** | Optional soil lookup during setup | Latitude/longitude |
| **BigDataCloud** (`api.bigdatacloud.net`) | Reverse geocode (GPS / photo EXIF) | Latitude/longitude |
| **PHZM API** (`phzmapi.org`) | Hardiness zone lookup | 5-digit US ZIP code (when present) |
| **Optional BYOK AI endpoint** | Only when you enter a key and click an AI scan button | User-supplied prompt/photo only (off by default) |

### Running FarmFriend on your own computer

Requires **Node.js 20 or newer**:

```sh
git clone https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan.git
cd ff-land-plan
npm ci
npm run dev       # Standard dev server (http://localhost:5173)
```

Other common commands:
- `npm run dev:beta` / `npm run build:beta` — local-only simulator beta profile (all 6 core-loop flags enforced `true`, `VITE_API_BASE_URL` required empty; `build:beta` writes `dist/beta-manifest.json` with SHA-256 digests).
- `npm run build:server` then `npm run start:server` — optional self-hosted Node 20+ backend (default `http://127.0.0.1:8787/api`) for multi-device sync, token-guarded Tempest/Ecowitt/MQTT webhooks, or commercial Open-Meteo proxy. See [README.md](../README.md) for configuration.

### Built-in Help & reporting a problem

Click **Help & feedback** in the bottom footer (or the `?` icon on mobile, or inside the `☰` menu and recovery screens):
- **Help & limits** — bundled, offline-readable reference plus your exact build **Version**, **Profile**, **Commit**, and schema versions.
- **Report a problem** — choose a severity, write what happened, and inspect the **exact read-only diagnostic JSON preview**. It uses a fixed allowlist and automatically excludes/redacts coordinates, full URLs/queries, emails, tokens, record IDs, plan contents, crop dates, raw storage, CSV observations, and screenshots. Click **Copy summary** (if clipboard access is blocked, copy straight from the selected text box) or **Download .json**. Nothing is sent automatically.

---

## Step 10: Keyboard Shortcuts Cheat Sheet

### 2D Blueprint
| Keys | Action |
|---|---|
| `V` | Select |
| `B` | Plant (Brush) |
| `A` | Structure / Asset |
| `E` | Erase |
| `R` | Rectangle |
| `L` | Line |
| `G` | Fill |
| `I` | Pick (Eyedropper) |
| `[` / `]` | Smaller / larger brush (`1×1`, `3×3`, `5×5`) |
| `Space + Drag` | Pan canvas |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` | Redo |

### 3D World
| Keys | Action |
|---|---|
| `H` | Toggle Cinema mode (fade bottom 3D dock) |
| `X` | Toggle X-Ray roof cutaway |
| `Tab` | Toggle `3D Edit` Studio mode |
| `1`–`8` *(in 3D Edit)* | Select, Paint, Asset, Rectangle, Line, Fill, Eyedropper, Erase |
| `WASD` + `Esc` | Walk / Fly navigation (exit with `Esc`) |
