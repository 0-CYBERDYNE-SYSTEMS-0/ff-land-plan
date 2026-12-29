# Security Policy

## Reporting a vulnerability

If you discover a security vulnerability, please report it privately via GitHub's [Security tab](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/security) using "Report a vulnerability."

**Do not open a public issue for security bugs.** Private vulnerability reporting helps us address vulnerabilities responsibly before disclosure.

## Supported versions

- **Latest `main` branch** — receives all updates and security fixes.
- Previous releases are not actively maintained.

## Security notes

### Local-first architecture

The browser uses five stores:

- localStorage `ff-pro:v1`: plans, worlds, settings, and weather bias.
- localStorage `ff-pro:ui-layout:v1`: pane sizes.
- IndexedDB `ff-pro-data` v4: runs, seasons, ensembles, observations, calibrations, and restore journal.
- IndexedDB `ff-pro-media` v1: local photos, underlays, and voice recordings.
- IndexedDB `ff-pro-terrain` v1: refetchable 3D terrain and satellite tiles.

Back up your workspace and save media separately before clearing site data. JSON backups exclude media and the refetchable terrain cache.

Setting `VITE_API_BASE_URL` routes API requests to a backend. The optional Node.js 20+ server in `src/server/` is experimental, unauthenticated and outside the browser beta; it binds to `127.0.0.1:8787` by default and persists data on disk. `FF_WEBHOOK_TOKEN` guards webhook and NDVI ingest routes only, not the general API. Do not expose the server to untrusted networks. Clearing browser storage leaves server records intact.

### External requests

Location and weather features can send coordinates, place names or ZIP codes to external services, even in local mode.

- Open-Meteo provides weather, climate and geocoding data. Its [free API](https://open-meteo.com/en/pricing) is limited to non-commercial use. Commercial deployments need a commercial plan.
- NOAA NWS and NASA POWER provide weather and climate data. Soil lookups use USDA NRCS and ISRIC SoilGrids.
- BigDataCloud performs reverse geocoding. PHZM looks up USDA plant hardiness zones by ZIP code.
- USGS 3DEP and NAIP provide elevation and imagery; Esri provides World Imagery; OpenStreetMap tiles and Overpass provide maps and geographic features.

### Optional AI scan

Bring-your-own-key (BYOK) or local Ollama AI scanning is off by default. When you enable it and run a scan, the selected provider receives the submitted image and prompt. Review images for sensitive details and keep keys out of issues, screenshots and logs.

## Keep your deployment secure

- Run `npm run check:private` before committing to flag private filenames and exports.
- The experimental server has no general authentication; do not expose it to an untrusted network.
- Use HTTPS in production.
