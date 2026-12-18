# BETA-05 — Full-Simulator Beta Qualification Delivery Packet

- **Date:** `2026-12-18`
- **Branch:** `feat/beta-02a-05-qualification` (branched from `main` at `69611e7`, merged `origin/main` PR #101 `7945fda` at `cb91473`)
- **Release recommendation:** **`NOT READY`** — all autonomous engineering, fixture, build-profile, backup/recovery, offline-help/a11y, CI-gate, and independent read-only validation work (`BETA-02A`–`BETA-05`) is complete and passing locally; per `SPEC-05` line 69, unverified required human, operational, empirical-measured-trial, and extended browser-envelope gates leave the candidate unapproved for external launch until closed below.

---

## 1. Candidate Identity & Artifact Digest

- **Code/test candidate SHA:** `f9288a8d30451ee587f836f40d3faec3404e820e` (`feat(media): tighten local photo log, persistence warnings and farm-delete cleanup`; preceded by `BETA-05` Playwright suite `61c0636219f82e4dc5e3db47b210e10fcd856b30`)
- **Manifest build SHA:** `cb91473b1866cfe3672c5448a8807f86b4188199` (merge of `origin/main` PR #101 `7945fda` after docs/showcase commits `645e43a` and `05fb3e6`; zero `src/`/`tests/` changes from `f9288a8`)
- **Workflow split note:** The `.github/workflows/ci.yml` gate expansion (`+9/-3`: `beta-02a-report --check`, `generate-observation-fixtures --check`, `build:demo`, `build:server`, `build:beta`, `test -f dist/beta-manifest.json`, timeouts `10→15m` / `15→20m`) was intentionally split out onto local branch `ci/beta-05-workflow` (`68b18a3`) so this draft PR pushes under the `repo` OAuth scope without requiring `workflow` scope. `tests/beta-qualification.spec.ts` still runs automatically on `main`'s existing `npm run test:e2e` job; the 6 extra build-job checks can be applied via the GitHub web editor or by pushing `ci/beta-05-workflow` after `gh auth refresh -h github.com -s workflow`.
- **Clean tracked checkout:** `true` (pre-existing untracked `marketing/farmfriend-demo/` — 121 files — strictly excluded from git and from `dist/`)
- **Build command:** `npm run build:beta` (`mode: beta`, `VITE_FF_SIMULATOR_BETA=true`, `VITE_API_BASE_URL=""`)
- **Build UTC:** `2026-12-18T21:00:40.776Z`
- **App:** `ff-voxel-twin` `1.0.0` (`AGPL-3.0-only`)
- **Profile / API mode:** `beta` / `local` (no backend URL or secrets)
- **Interactive 3D role:** `required-blueprint-integrated-threejs-playback-and-comparison`
- **Artifact file count / size:** `53` files / `8,111,258` bytes (excluding `dist/beta-manifest.json` itself)
- **Artifact SHA-256 tree digest (`treeDigestSha256`):** `1fff76f06d93a147e46557c643b8b0c5803dd47d9a95da8e7629ec5473aee094`
- **Chunk isolation (beta build):** `main-DDmXPbPB.js` (1,512.38 kB), `three-C5LkomqL.js` (845.83 kB, lazy), `World3D-BOq0wX22.js` (665.60 kB, lazy), `recharts-gtDWysUq.js` (436.14 kB, lazy), `SiteCampus3D-C0BolCMR.js` (9.98 kB, lazy).
- **Schema versions:** `storeSchemaVersion = 1`, `backupFormatVersion = 2`, `idbSchemaVersion = 4`
- **Simulator contracts:** `crop-model-v1`..`v4` (ordinary new-run default remains `crop-model-v1`), `environment-v1`..`v2`, `assets-v1`..`v2`, `resources-v1`, `lifecycle-v1`
- **Docs-only packet commit note:** Adding this delivery packet, `quality/beta/README.md` checkpoint, and `implementation-notes.md` entry changes zero bytes under `src/`, `public/`, `index.html`, `package.json`, `vite.config.ts`, `.github/`, or `tests/`. Because `vite.config.ts` injects `__FF_SOURCE_SHA__` from `HEAD`, GitHub Actions CI uploads the exact PR-head `dist` artifact + `dist/beta-manifest.json` (see the draft PR description for exact PR/CI run URLs).
- **Offline availability statement:** *Network is required to open the app; editing and bundled Help may continue after provider failure.*

### Stage commit chain (`main..HEAD`)

| Stage | Commit | Independent validation |
|---|---|---|
| `BETA-02A` | `068cf13` | `PASS` (Prereg audit + Batch 1 + Batch 2 Item 1) |
| `BETA-02B` | `021ea4b` | `PASS` (Batch 1 + Batch 2 Item 2) |
| `BETA-02C` | `648b0dc` | `PASS` (Batch 3 Item 1) |
| `BETA-02D` | `2bcb5d8` | `PASS` (Batch 2 Item 3) |
| `BETA-02E` | `8e3a118` | `PASS` (Batch 1 fixtures + Batch 3 Item 2 TS/UI) |
| `BETA-02` | `7d22312` | `PASS` (Batch 2 Item 4) |
| `BETA-03` | `326eff3` | `PASS` (Batch 3 Item 3) |
| `BETA-04` | `42936c5` | `PASS` (Batch 3 Item 4) |
| `BETA-05` | `61c0636` | Playwright qualification suite (`PASS` locally; runs via `main`'s `npm run test:e2e`; `.github/workflows/ci.yml` `+9/-3` split to `ci/beta-05-workflow` `68b18a3`) |
| `Media/UX` | `f9288a8` | Local photo log (view/trace/download/delete), `persisted` fallback warnings, concrete `ff-pro-media` backup exclusion counts, farm-delete cleanup, Playwright test #4 (`PASS` locally; independent review pending) |
| `Docs` | `645e43a`, `05fb3e6` | Illustrated `docs/USER-GUIDE.md` (11 screenshots + live UI label reconciliation), `README.md` 3D showcase + 23 `docs/readme/` assets, `CONTRIBUTING.md` / `ROADMAP.md` / legacy snapshot notes |
| `Main sync` | `cb91473` | Merge `origin/main` PR #101 (`7945fda`) keeping full beta `README.md` and 23 `docs/readme/` images |

**Team model note:** Per project honesty rules, this qualification cycle used `gpt-6.3-astra` (worker, `t11f`) and `prime-agent` (`glm-5.3-flash:max`, strictly read-only independent validator, `t11g`) coordinated over `herdr-core` (`hc`), rather than the historical `GPT-6 Luna max` assignment in `NEXT-TEAM-PROMPT.md`.

---

## 2. Profile & Effective Flag Matrix

| Profile | Script | `VITE_FF_SIMULATOR_BETA` | Six core-loop flags (`ENV_RECORDS`, `ENV_CLIMATE`, `ASSET_PHYSICS`, `TIMELINE`, `CAMPAIGN`, `TWIN`) | `VITE_API_BASE_URL` |
|---|---|---|---|---|
| `standard` | `npm run dev` / `build` | unset/`false` | default `true` unless set `'false'` | optional |
| `demo` | `npm run build:demo` | unset/`false` | all explicitly `true` | optional |
| `beta` | `npm run dev:beta` / `build:beta` | `true` | all explicitly `true` (build fails if any missing/disabled) | **must be empty** (local-only; build fails otherwise) |

Negative config check executed locally: `VITE_FF_SIMULATOR_BETA=true VITE_FF_TWIN=false npx vite build --mode beta` exited non-zero with `Conflicting beta configuration: required core-loop flag(s) disabled: VITE_FF_TWIN.`

---

## 3. Local Verification Evidence

- **Environment:** macOS `27.0` (`Darwin 27.0.0 arm64`), Node `v26.10.0`, Playwright `1.66.0` (Chromium rev `1259`), headless desktop `1440×900`, mobile `390×844`, 200%-zoom equivalent `720×450`, origin `http://127.0.0.1:4188/ff-land-plan/`.
- **`npm run typecheck` (`tsc --noEmit`):** PASS (0 errors).
- **Unit/integration suite (`npx vitest run --maxWorkers=4`):** PASS — **103/103** files, **665/665** tests in `16.44 s` (0 failed, 0 skipped; all 4 `engine.golden.test.ts` snapshots byte-identical). _(Note: unbounded worker concurrency on this host previously caused 5000 ms contention timeouts on 5 `vi.resetModules()` storage tests at baseline; `--maxWorkers=4` clears cleanly without editing `vitest.config.ts`.)_
- **Production builds:** `npm run build` (`1.28 s`), `npm run build:demo` (`1.23 s`), `npm run build:server` (`47 ms`), `npm run build:beta` (`1.28 s`, clean checkout SHA `cb91473`), `npm run build:pages` — all PASS.
- **Playwright production-browser suite (`PORT=4188`):**
  - `tests/pages-smoke.spec.ts`: PASS — **3/3** in `21.1 s` (Pages base-path boot, unsupported `environment-v2` stored-summary retention in World 3D, unsupported `v4` crop lifecycle explanation & stored-summary retention in World 3D).
  - `tests/beta-qualification.spec.ts`: PASS — **4/4** in `9.0 s` (`O-01`/`O-03`/`O-04`/`R-09` welcome card dismiss + offline bundled Help + allowlisted diagnostics + clipboard-denied fallback; `B-01`/`B-04`/`B-05`/`R-06` real download → byte inspection → invalid reject → preview cancel → fresh isolated context restore → reload → IDB non-`id` key & provenance retention; `O-02`/`O-05`/`R-05`/`R-10`/`R-11` zero unnamed controls, zero nested interactives, non-overlapping `390×844` and `720×450` headers, no dev query strings; local photo log save/preview/reload/backup-exclusion-count/delete).
- **WebGL 3D gauntlets (2026-12-18, full Chromium rev `1259`):** `tools/spatial-gauntlet.mjs` PASS — **8/8** (`0` console/page errors, `0` HUD overlaps across 6 active stages); `tools/weather-gauntlet.mjs` PASS — **12/12** (`45–60 FPS`, greenhouse storm `excl=1` strict rain exclusion).
- **Evidence & hygiene checks:** `node tools/beta-02a-report.mjs --check` PASS (18 synthetic results, 0 measured validation claims, 0 reference agreement claims); `node tools/generate-observation-fixtures.mjs --check` PASS (14 byte-identical files); `npm run check:private` PASS (`1002` tracked files); `git diff --check main...HEAD` PASS; `src/creative/**` untouched; zero `Math.random` calls under `src/lib/sim/` or `src/creative/`.

---

## 4. Evidence-Class Separation Matrix

| Evidence class | Current count / status | Artifacts & SHA-256 | What it supports | What it does NOT support |
|---|---|---|---|---|
| **Measured-trial validation** | **0 claims** (`UNVERIFIED`) | — | Required for general crop/environment scientific accuracy claims | Not yet satisfied; requires continuous daily forcing + independent holdout outcomes |
| **Published measured observation excerpt** | 1 excerpt (provenance only) | `quality/beta/fixtures/observations/published-measured/zenodo-16745911-provenance.json` (`4b2a373d...`) — CC BY 4.0, DOI `10.5281/zenodo.16745911`, 17 weekly sampling dates (35 rows), `2024-03-15` flagged `suspect` | `T-08` measured-origin ingestion & `suspect` exclusion workflow | Not continuous daily forcing; not a full crop-model holdout validation |
| **Published literature / parameter metadata** | 10 reference-only cultivars; 9 thermal rows; 1 LUE synthesis (DOI `10.5281/zenodo.14640245`, reference-only) | `src/data/cultivars.ts`, `quality/beta/evidence/model-coverage.json` (`944a4a2e...`) | Explicit labeling of species defaults vs sourced references; catalog gap tracking (0/50 complete v2 production parameter sets) | No executable cultivar parameter override; no measured validation |
| **Reference-model agreement** | **0 claims** (`UNVERIFIED`) | — | Model-to-model comparison when executed | Never substitutes for measured-trial accuracy |
| **Site-held-out observations** | Workflow implemented (`fitAndScoreSplitBias`, `>= 14` train pairs, `suspect` excluded) | `src/lib/observationCsv.ts` | Held-out calibration for **that site only** once real site data are supplied | Never generalizes accuracy to other sites |
| **Synthetic software fixtures** | 31 02A fixtures (18 results incl. Yuma); 9-world 02B paired JSON; 14 02E deterministic files; `B-01`..`B-10` fault tests | `nine-worlds-paired.json` (`7c9bfb04...`), `observations/manifest.json` (`397d80f1...`), `model-coverage.json` (`944a4a2e...`) | Deterministic software behavior, conservation, isolation, fail-closed checks | **Never** scientific accuracy evidence |

---

## 5. Full Acceptance Roll-Up (`PASS` / `FAIL` / `UNVERIFIED`)

### BETA-02 Scope (`S-01`–`S-11`)
| ID | Status | Summary / linked evidence |
|---|---|---|
| S-01 | UNVERIFIED (partial PASS) | 9-world paired software fixtures pass (`02B`); full interactive 9-world browser authoring for every archetype not yet recorded |
| S-02 | PASS (software + Pages smoke) | `frozenScene.ts`, `pages-smoke.spec.ts` unsupported replay retention, `02A` A-01 |
| S-03 | PASS | `betaProfile.ts`, `betaProfile.test.ts` (5/5), `vite.config.ts`, negative flag build rejection, `build:standard/demo/beta` + manifest |
| S-04 | PASS (unit + Pages smoke) | `store.persistence.test.ts` (17/17), `workspaceBackup.test.ts` (v1/v2/raw, no reseeding), `pages-smoke.spec.ts` |
| S-05 | PASS (software) | `siteRun.ts`, `frozenScene.ts`, `timeline.ts`, `beta-02c-experiments-site.test.ts` (14/14); dedicated structural edit UI & deep-link browser visuals remain `UNVERIFIED` |
| S-06 | PASS (software) | `siteRun.ts` independent parity, priority/proportional allocation, reversed-world invariance, `<= 1e-12` balance |
| S-07 | PASS (software; empirical UNVERIFIED) | `02A` + `02B` synthetic suites pass; empirical accuracy `UNVERIFIED` |
| S-08 | PASS (software; empirical UNVERIFIED) | `lifecycle.ts` + `campaign.ts` + `beta-02d-lifecycle.test.ts` (6/6); empirical multi-year `UNVERIFIED` |
| S-09 | PASS | `beta-02e-observations.test.ts` (7/7), `TwinObservationsPanel.tsx`, `workspaceBackup.test.ts` + Playwright provenance retention |
| S-10 | PASS (report/gap) / UNVERIFIED (measured) | `tools/beta-02a-report.mjs --check`, `02A-OUTPUT-INVENTORY.md`, `cultivars.ts`; full measured holdouts pending |
| S-11 | PASS (unit + Playwright offline) | `store.persistence.test.ts`, `workspaceBackup.test.ts` `B-03`, `beta-qualification.spec.ts` offline Help & diagnostics |

### BETA-02A (`A-01`–`A-08`) — details in `quality/beta/02A-MODEL-DECISION.md`
`A-01` PASS (software) · `A-02` PASS (software) · `A-03` PASS (software) · `A-04` PASS (software, cultivar registry reference-only) · `A-05` PASS (software, incl. Yuma candidate `31.314579492755858` / `84 g/m²`, independent review PASS; empirical `UNVERIFIED`) · `A-06` **`UNVERIFIED`** (no continuous-daily measured-trial holdout or reference-model comparison) · `A-07` PASS (software, within documented frozen-v2 limits) · `A-08` PASS (software fail-closed).

### BETA-02B (`E-01`–`E-07`) — details in `quality/beta/02B-ENVIRONMENTS-DECISION.md`
`E-01`..`E-06` PASS (synthetic software; 10 pairs in `10.28 ms`; rendered UI/export parity noted unverified) · `E-07` **`UNVERIFIED`** (no continuous-daily measured-trial holdout).

### BETA-02C (`X-01`–`X-08`) — details in `quality/beta/02C-EXPERIMENTS-SITE-DECISION.md`
`X-01`..`X-08` PASS (synthetic software; 9 two-cell rooms × 70 days in `10.11 ms`; browser deep-link visuals, structural editing UI, and mounted worker persistence remain noted boundaries).

### BETA-02D (`L-01`–`L-07`) — details in `quality/beta/02D-LIFECYCLE-DECISION.md`
`L-01`..`L-06` PASS (synthetic software; leap day `2024-02-29`, Southern Hemisphere June dormancy, 3650-day cap, fungus substrate balance `<= 1e-12`, idempotent season close) · `L-07` **`UNVERIFIED`** (empirical multi-year/perennial measured-trial holdout).

### BETA-02E (`T-01`–`T-08`) — details in `quality/beta/02E-OBSERVATIONS-DECISION.md`
`T-01`..`T-08` PASS (`T-04` synthetic only, `canClaimMeasuredValidation: false`; `T-08` verified-measured ingestion provenance only using CC BY 4.0 Zenodo excerpt, not full daily forcing).

### BETA-03 (`B-01`–`B-10`) — details in `quality/beta/03-BACKUP-RESTORE-DECISION.md`
`B-01` PASS (unit + Playwright fresh-profile restore) · `B-02` PASS (unit) · `B-03` PASS (unit) · `B-04` PASS (unit + Playwright) · `B-05` PASS (unit + Playwright) · `B-06` PASS (unit) · `B-07` PASS (unit: `staging`, `idb-committed`, `local-committed`) · `B-08` PASS (unit) · `B-09` PASS (unit) · `B-10` PASS (unit).

### BETA-04 (`O-01`–`O-07`) — details in `quality/beta/04-ONBOARDING-SUPPORT-OPS.md`
`O-01`..`O-05` PASS (unit + local Playwright) · `O-06` **`UNVERIFIED`** (awaiting PM-supplied verified feedback destination & QA synthetic submission) · `O-07` **`UNVERIFIED`** (awaiting 5 observed first-time human usability sessions).

### BETA-05 Production Acceptance Matrix (`R-01`–`R-12`)
| ID | Status | Evidence / remaining gap |
|---|---|---|
| R-01 | UNVERIFIED (software PASS) | 02B `E-01` 9 paired fixtures pass; interactive browser walk of all 9 worlds in Blueprint + 3D not yet captured |
| R-02 | UNVERIFIED (software PASS) | `02A` cultivar/model-version & `02C` baseline/comparison tests pass; full UI journey recording pending |
| R-03 | UNVERIFIED (software PASS) | `02C` shared-resource & `02E` CSV provenance tests pass; full UI journey recording pending |
| R-04 | UNVERIFIED (software PASS) | `02C` dated events & `02D` perennial/season tests pass; full UI journey recording pending |
| R-05 | PASS (partial) / UNVERIFIED (full) | `beta-qualification.spec.ts` navigates Blueprint & Simulations without dev query strings; `pages-smoke.spec.ts` opens World 3D; side-by-side 2D/3D diff capture pending |
| R-06 | PASS (JSON backup) / UNVERIFIED (PNG & shopping CSV inspection) | Playwright downloads actual `farmfriend-workspace-*.json`, verifies bytes/manifest/keys/provenance, restores into fresh isolated context; PNG & shopping CSV download-byte checks pending |
| R-07 | PASS (unit + Pages smoke) | `store.persistence.test.ts` (17/17), `workspaceBackup.test.ts` (`B-03`/`B-06`/`B-07`/`B-10`), `pages-smoke.spec.ts` |
| R-08 | PASS (unit + Pages smoke) | v1/v2/raw import & `store.environment-flag.test.ts` pass; explicit demo-mode reopen browser run pending |
| R-09 | PASS (offline Help/disclosure) / UNVERIFIED (measured + delayed/warm-cache matrix) | External-aborted Help & provenance separation verified; controlled delayed-response & populated-cache-vs-empty-cache browser run + measured trials pending |
| R-10 | PASS (automated) / manual limits noted | `beta-qualification.spec.ts` `1440×900`, `390×844`, `720×450` zero unnamed controls, zero nested interactives, zero header overlap; full manual screen-reader/WCAG sweep not claimed; canvas painting keyboard limit documented |
| R-11 | UNVERIFIED (provisional local sample PASS) | Measured locally: `dashboardOfflineColdMs = 459–596 ms`, `blueprintNavMs = 145 ms`, 02B 10 pairs `10.28 ms`, 02C 9-room 70-day `10.11 ms` (all well under 5 s load / 2 s save provisional budgets). Modest-network throttling & maximum 10-year 9-world browser latency sweep pending |
| R-12 | **`UNVERIFIED`** | Blocked on `O-06` (verified support destination & named triage owners) and `O-07` (5 observed first-time human sessions) |

---

## 6. Upgrade & Rollback Runbook (Draft)

- **Upgrade path:** Prior `ff-pro:v1` stores, `ff-pro-data` IDB v3, and v1 `farmfriend-workspace-backup` files upgrade automatically and idempotently in memory (IDB opens at v4 and adds the empty transient `restoreJournal` store; `backupFormatVersion` becomes `2`). Legacy `evidenceOrigin: undefined` stays `'unknown'`.
- **Minimum compatible reader:** This build (`backupFormatVersion = 2`, `idbSchemaVersion = 4`).
- **Unsupported downgrade behavior:** Rolling back static files alone does **not** downgrade IndexedDB v4 to v3 or teach older v1 readers to parse v2 `farmfriend-workspace` backups. Never delete v2/v4 user records to force an older build to start.
- **Rollback decision checklist (for authorized release owner — do not execute or message users during this task):**
  1. On any confirmed `P0` (data loss, silent overwrite, or broken restore), immediately pause new invitations.
  2. Instruct affected participants via the named support owner **not** to clear browser data and to click **Export Full Backup** (or **Download raw recovery** if in recovery mode) first.
  3. Identify the target compatible artifact digest (must support `idbSchemaVersion >= 4` / `backupFormatVersion >= 2`, or fix forward on a hotfix branch).
  4. Re-run `npm run test`, `npm run typecheck`, `npm run build:beta`, and `npm run test:e2e` on the candidate fix, verify a fresh-profile restore of a saved v2 backup, and obtain release-owner approval before resuming invitations.

---

## 7. Known Remaining Issues & Non-Blocking Notes

1. `O-06` / `O-07` / `R-12`: `BETA_SUPPORT_DESTINATION` is intentionally `null`; triage owners are unassigned; 5 observed first-time human sessions are not yet scheduled/run.
2. Empirical measured-trial coverage (`A-06`, `E-07`, `L-07`): 0/50 built-in crops have complete executable `v2` production parameter sets; continuous-daily published measured-trial holdouts are still needed before making general accuracy claims.
3. Frozen-`v2` documented limits (`v3`/`v4` differ): nonterminal frost, manual harvest allowed at `0.8` biomass, nitrogen stress recorded without reducing PAR dry matter.
4. `MAX_SIM_HORIZON_DAYS = 3650` is a round single-run cap (2–3 days shy of 10 calendar years with leap days); multi-run campaigns cover arbitrary spans.
5. `resources.ts` estimates HVAC kWh at installed aggregate electrical nameplate for 12 h per passive endpoint breach (conservative upper bound) and excludes unrated fans/pumps/dehumidifiers.
6. Pre-existing non-blocking build/test advisories: Vite native-config-loader warning (`vitest.config.ts:2:24`), Vite large-chunk warning (`three`/`World3D`/`main`), and `INEFFECTIVE_DYNAMIC_IMPORT` for `workspaceBackup.ts` inside `underlayStore.ts` (deliberate to avoid eager `store.ts` boot side effects in media-only tests).

---

## 8. Human Sign-Off Table (DO NOT PREFILL)

| Role | Name | Decision | Date | Linked evidence |
|---|---|---|---|---|
| Product Manager (scope & truthful claims) | _PENDING_ | _PENDING_ | — | — |
| Independent QA (production journeys & `O-07`) | _PENDING_ | _PENDING_ | — | — |
| Independent Domain Reviewer (measured-trial claims) | _PENDING_ | _PENDING_ | — | — |
| Storage Owner (restore/migration integrity) | _PENDING_ | _PENDING_ | — | — |
| Support Owner (destination `O-06` & triage) | _PENDING_ | _PENDING_ | — | — |
| Release Owner (final `READY` recommendation) | _PENDING_ | **`NOT READY`** (pre-sign-off) | `2026-12-17` | This packet |

_Publication, Pages deployment, and external participant invitations require separate explicit authorization from the user._
