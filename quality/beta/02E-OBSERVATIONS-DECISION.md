# BETA-02E — Observation Loop, Provenance & Synthetic CSV Decision Record

Date: 2026-12-17 · Contract: `quality/beta/SPEC-02E-OBSERVATIONS-SYNTHETIC-CSV.md`

## Durable provenance vs acquisition source

`Observation.source` (`manual | csv | sensor | lab | photo`) records **how** a record arrived. `Observation.evidenceOrigin` (`synthetic | measured | reference-model | unknown`), paired with optional `datasetId` and `manifestDigest`, records **what kind of evidence** it represents. Legacy records omitting `evidenceOrigin` stay `unknown` (`effectiveEvidenceOrigin`) and are never promoted to `measured`. `previewObservationCsvImport` never infers provenance from filenames and downgrades unverified `"measured"` CSV claims to `"unknown"` with a warning unless imported via an explicit `verifiedMeasuredPath: true` workflow (`T-08`). `TwinObservationsPanel` renders an explicit `synthetic` / `measured` / `reference` / `origin unknown` badge beside every row.

## Supported metric, correction & calibration matrix

| Metric | Units accepted | Canonical unit | Assimilated (state correction) | Scored in scorecard | Calibration fit |
|---|---|---|---|---|---|
| `airTempC` | `°C`, `°F` | `°C` | No | Yes | `coverTransmission`/`uValue` (≥14 paired days) + `SiteWeatherBias` + `fitAndScoreSplitBias` |
| `rhPct` | `%`, `fraction` | `%` | No | Yes | `SiteWeatherBias` |
| `vpdKPa` | `kPa`, `hPa`, `Pa` | `kPa` | No | Yes | Score only |
| `co2Ppm` | `ppm` | `ppm` | No | Yes | Score only |
| `dliMol` | `mol/m²/day` | `mol/m²/day` | No | Yes | `coverTransmission` |
| `soilMoistureFrac` | `fraction`, `%` | `fraction` | Yes (`v1`–`v4`, excluding `suspect`) | Yes | Score / state only |
| `stage` | `fraction`, `%` | `fraction` | `v1`/`v2` only (ignored on `v3`/`v4` — no stage map) | `v1`/`v2` only | Score / state only |
| `ndvi` | `index`, `fraction` | `index`/`fraction` | `v1`/`v2` only (clamped `0..1`) | `v1`/`v2` only | Score / state only |
| `yieldKg` | `kg`, `g`, `tonne`, `lb`, `oz` | `kg` | No | `v1` fresh basis only (excluded for `v2`–`v4` DM) | Score only |
| `soilTempC`, `precipMm`, `windSpeedKmh`, `windDirDeg`, `leafWetness01`, `snowDepthCm` | Per `observationUnits()` | Canonical | No | Where predicted; excluded when unmodeled | Score only |

## Generator & fixtures

- Generator: `tools/generate-observation-fixtures.mjs` (`v1.0.0`, seed `20260101`, Mulberry32, strictly independent of `src/lib/sim/`). Verify with `node tools/generate-observation-fixtures.mjs --check`.
- Valid synthetic CSVs: 9 worlds (21 UTC days each, 14 train / 7 holdout, floor + lower/upper rack tiers for enclosed tiered worlds) + `synthetic-edge-valid.csv`.
- Isolated invalid CSVs: `quality/beta/fixtures/observations/invalid/` (`invalid-dates.csv`, `invalid-values.csv`, `invalid-structure.csv`).
- Published measured excerpt (`T-08`): `quality/beta/fixtures/observations/published-measured/zenodo-16745911-tomato-T4-excerpt.csv` (Universidad de Antioquia, 2025-08-05, DOI `10.5281/zenodo.16745911`, CC BY 4.0, 17 weekly sampling-date means from 35 rows; NOT continuous daily forcing or a full crop-model holdout).

## Acceptance matrix

| ID | Status | Evidence |
|---|---|---|
| T-01 | PASS | `beta-02e-observations.test.ts` (`--check` byte-identical + SHA-256) |
| T-02 | PASS | `beta-02e-observations.test.ts` (valid import, idempotent reimport, edge conversions, DLI 0 vs blank) |
| T-03 | PASS | `beta-02e-observations.test.ts` (atomic rejection of invalid dates/values/conflicts/unknown targets/quotes) |
| T-04 | PASS (synthetic) | `beta-02e-observations.test.ts` (+2.00 °C bias recovery on 14 train, 7 holdout, `<14` rejected, `canClaimMeasuredValidation: false`) |
| T-05 | PASS | `beta-02e-observations.test.ts` + existing `twin.replay.test.ts` |
| T-06 | PASS | `beta-02e-observations.test.ts` (JSON round-trip retains `evidenceOrigin`/`datasetId`/`manifestDigest`; backup verified in BETA-03) |
| T-07 | PASS | `beta-02e-observations.test.ts` (9-world CSVs + tier isolation + blank kept missing) |
| T-08 | PASS (provenance) | `beta-02e-observations.test.ts` (CC BY 4.0 Zenodo import via `verifiedMeasuredPath: true`; unverified downgraded to `unknown`; not a full daily-forcing crop holdout) |
