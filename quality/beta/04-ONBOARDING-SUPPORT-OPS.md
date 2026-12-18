# BETA-04 — Onboarding, Support Operations & Usability Checklist

Status: **Engineering complete; external support route (`O-06`) and observed human usability sessions (`O-07`) remain `UNVERIFIED` pending launch owner & QA.**
Date: `2026-12-17`
Spec: `quality/beta/SPEC-04-ONBOARDING-SUPPORT.md`

## Delivered in-app surfaces

- `src/components/shared/BetaWelcomeCard.tsx`: dismissible first-run card mounted on `Dashboard.tsx` (`localStorage` key `ff-beta:welcome-dismissed:v1` guarded in `try/catch` so write failure never blocks editing). Links directly to Blueprint/3D, Simulations, and bundled Help without sample IDs or developer query strings.
- `src/components/shared/BetaHelpDialog.tsx`: bundled, offline-readable Help & feedback modal (`role="dialog"`, `aria-modal="true"`, Tab focus trap, Escape close, focus restore). Covers all 7 `SPEC-04` topics and displays immutable build identity (`appVersion`, `sourceSha`, `buildUtc`, `profile`, `apiMode`, store/backup/IDB schema versions). Accessible from the desktop footer, mobile drawer, Dashboard welcome card, and storage-recovery screens.
- `src/lib/betaDiagnostics.ts`: fixed allowlist diagnostic summary builder (`BETA_SUPPORT_DESTINATION = null` until PM supplies and verifies a destination). Strips URLs, query strings, emails, coordinates, secrets/tokens, and record IDs; never includes plans, crop dates, raw localStorage/IndexedDB, CSV observations, or screenshots. Provides clipboard copy with selectable-text fallback and `.json` download.
- Targeted accessibility & responsive fixes:
  - `src/components/layout/Sidebar.tsx`: replaced nested `<Link><Button>` with `<Button asChild><Link aria-label="Create new farm">`, added dynamic `aria-label` on theme toggle.
  - `src/components/layout/AppShell.tsx`: added `aria-label` on mobile menu and mobile theme buttons; updated footer wording to avoid claiming no inputs leave the browser when optional weather/location lookups run; wired persistent `Help & feedback` trigger and recovery-screen Help access.
  - `src/pages/PlotDesigner.tsx`: added `aria-label="Back to dashboard"`, added `role="alert"` strictly when `saveState === 'error'` (never on routine autosaves), stacked the title row and made world/level `SelectTrigger` widths responsive (`w-full sm:w-[190px]`) so headers do not overlap at `390 px` or desktop `200%` zoom.
  - `src/pages/FarmForm.tsx`: added `aria-label="Back to dashboard"`, `aria-label="Soil type"`, `htmlFor="place-search"`, labeled editable garden footprint vs derived site hectares, and clarified that latitude/ERA5/soil lookups are external estimates rather than measured site data.
  - `src/pages/Dashboard.tsx`: replaced nested `<Link><Button>` on primary action buttons and `FarmCard` action links (`Design`, `3D World`, `Simulate`, `Calendar`, `Weather`, `Edit`) with `<Button asChild><Link>` / `<Button asChild><a>`, eliminating 80+ nested/unnamed interactive elements, and mounted `<BetaWelcomeCard />`.

## Data-flow & privacy audit (verified against `src/lib/`)

| Provider | Module(s) | Trigger | Input sent |
|---|---|---|---|
| Open-Meteo (`api`, `archive-api`, `geocoding-api`, `ensemble-api`, `flood-api`, `climate-api`, `air-quality-api`) | `weather.ts`, `climate.ts`, `disease.ts`, `geocode.ts`, `weather/providers.ts`, `light.ts`, `flood.ts`, `ensembles.ts`, `cmip6.ts`, `airquality.ts`, `sim/environment.ts` | Weather/climate/place lookup | Latitude/longitude or place search text |
| NOAA / NWS (`api.weather.gov`) | `weather/providers.ts` | Active US alerts | Latitude/longitude (4 decimal places) |
| NASA POWER (`power.larc.nasa.gov`) | `ensembles.ts` | Historical ensemble fallback | Latitude/longitude |
| USDA NRCS SDA & ISRIC SoilGrids | `soil.ts` | Optional soil lookup | Latitude/longitude |
| BigDataCloud (`api.bigdatacloud.net`) | `contextCapture.ts` | Reverse geocode on GPS fix | Latitude/longitude |
| PHZM API (`phzmapi.org`) | `contextCapture.ts` | Hardiness zone lookup | 5-digit US ZIP code |
| Optional BYOK AI endpoint | `contextCapture.ts` | Explicit user API key + submit | User-supplied prompt/photo only (disabled by default) |

No automatic upload of plans, runs, or observations occurs in the local beta profile (`VITE_API_BASE_URL=""`).

## Keyboard & accessibility boundary

- Core non-canvas controls (dashboard navigation, farm creation/editing, save status, backup/restore preview, exports, Help/feedback dialog) are keyboard operable.
- Full keyboard painting on the pointer-based 2D Blueprint canvas is **not** implemented in this beta and must not be advertised as supported.
- Automated Playwright checks verify accessible names and header non-overlap at `1440×900`, `390×844`, and `200%` zoom; they do **not** establish full WCAG conformance.

## Operational triage checklist draft (launch owner / PM action required)

Do **not** invite external participants until every unchecked item is signed:

- [ ] **Primary triage owner:** _UNASSIGNED_
- [ ] **Backup triage owner:** _UNASSIGNED_
- [ ] **Verified contact destination (`O-06`):** _UNCONFIGURED_ — update `BETA_SUPPORT_DESTINATION` in `src/lib/betaDiagnostics.ts` and submit one synthetic QA test report verifying receipt of `sourceSha`, `profile`, schema versions, and reproduction steps.
- [ ] **Acknowledgement target:** 1 business day (confirm or adjust before launch).
- [ ] **Daily triage buckets:** `P0` data loss / silent overwrite, `P1` core blocking failure, `P2` misleading output / evidence label, `P3` usability suggestion.
- [ ] **P0 pause rule:** any confirmed `P0` immediately pauses new invitations until recovery guidance and a verified fix are published.
- [ ] **Known-issues template:** Date | Build SHA | Severity | Affected workflow | Workaround (never "clear browser data" first) | Status.

## `O-07` Five-session observed usability protocol (independent QA)

Recruit 5 target users who did not implement FarmFriend. Record consent and redact identifiers before sharing. Give the task only (no click instructions); moderator-rescued tasks do **not** count as independent success. Test restore in an expendable browser profile.

**Task prompt:** "Pick one of the growing worlds, run a baseline simulation, change one crop or management choice, compare the result in Blueprint and 3D, download a workspace backup, and reopen it."

**Comprehension questions (record pass/fail per participant):**
1. Where is your workspace saved, and what happens if you clear browser data?
2. What does restoring a backup do to existing local work?
3. What is the difference between reference-model agreement, measured-trial accuracy, site-held-out observations, and synthetic fixtures?
4. Does FarmFriend promise a live sensor/vendor connection today?

**Pass threshold:** `>= 4/5` independently complete the task within 15 minutes and answer all comprehension questions accurately.

| Participant (redacted) | Date | Independent completion (<=15m) | Time to first comparison | Moderator rescues | Backup/reopen ok | Comprehension ok | Notes |
|---|---|---|---|---|---|---|---|
| P1 | pending | UNVERIFIED | — | — | — | — | — |
| P2 | pending | UNVERIFIED | — | — | — | — | — |
| P3 | pending | UNVERIFIED | — | — | — | — | — |
| P4 | pending | UNVERIFIED | — | — | — | — | — |
| P5 | pending | UNVERIFIED | — | — | — | — | — |

## Acceptance matrix

| ID | Status | Evidence |
|---|---|---|
| O-01 | PASS (local Playwright; PR CI pending) | `BetaWelcomeCard.tsx` + Playwright `tests/beta-qualification.spec.ts` dismiss/reload check |
| O-02 | PASS (local Playwright; PR CI pending) | Direct links in `BetaWelcomeCard.tsx` + Playwright navigation check without dev query strings |
| O-03 | PASS (local Playwright; PR CI pending) | Bundled offline `BetaHelpDialog.tsx` reachable from footer, mobile drawer, welcome card, and recovery screen |
| O-04 | PASS (local Playwright; PR CI pending) | `src/lib/betaDiagnostics.test.ts` + Playwright preview/fallback check |
| O-05 | PASS (local Playwright; PR CI pending) | Targeted aria-label/nesting/responsive fixes + Playwright `1440×900`, `390×844`, `200%` zoom checks |
| O-06 | UNVERIFIED | Requires PM-supplied verified feedback destination and authorized QA synthetic submission |
| O-07 | UNVERIFIED | Requires 5 observed first-time human (non-implementer) usability sessions |
