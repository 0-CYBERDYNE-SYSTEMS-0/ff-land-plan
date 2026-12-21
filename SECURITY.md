# Security Policy

## Reporting a vulnerability

If you discover a security vulnerability, please report it privately via GitHub's [Security tab](https://github.com/0-CYBERDYNE-SYSTEMS-0/ff-land-plan/security) using "Report a vulnerability."

**Do not open a public issue for security bugs.** Private vulnerability reporting helps us address vulnerabilities responsibly before disclosure.

## Supported versions

- **Latest `main` branch** — receives all updates and security fixes.
- Previous releases are not actively maintained.

## Security notes

### Local-first architecture

By default, FarmFriend keeps workspace state in localStorage (`ff-pro:v1`), simulation runs and observations in IndexedDB (`ff-pro-data`, schema v4), and media in a separate IndexedDB database (`ff-pro-media`). Back up your workspace and save media separately before clearing site data. Workspace backups exclude the media database.

Setting `VITE_API_BASE_URL` routes API requests to a backend. The optional Node.js 20+ server in `src/server/` has no runtime package dependencies and persists data on disk. Clearing browser storage leaves server records intact.

### External requests

Location and weather features can send coordinates, place names or ZIP codes to external services, even in local mode.

- Open-Meteo provides weather, climate and geocoding data. Its [free API](https://open-meteo.com/en/pricing) is limited to non-commercial use. Commercial deployments need a commercial plan.
- NOAA NWS and NASA POWER provide weather and climate data. Soil lookups use USDA NRCS and ISRIC SoilGrids.
- BigDataCloud performs reverse geocoding. PHZM looks up USDA plant hardiness zones by ZIP code.

### Optional AI scan

Bring-your-own-key (BYOK) AI scanning is off by default. When you enable it and run a scan, the selected provider receives the submitted image and prompt. Review images for sensitive details and keep keys out of issues, screenshots and logs.

## Keep your deployment secure

- Run `npm run check:private` before committing to flag private filenames and exports.
- If deploying to a custom domain with a backend, secure your API endpoint and verify CORS headers.
- Use HTTPS in production.
