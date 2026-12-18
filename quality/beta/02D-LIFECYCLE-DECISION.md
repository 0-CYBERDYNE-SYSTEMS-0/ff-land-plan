# BETA-02D — Crop Cycles, Rotations & Perennial Lifecycle Decision Record

Date: 2026-12-17 · Contract: `quality/beta/SPEC-02D-SEASONS-PERENNIALS.md`

## Scope and version isolation

Adds an explicit, versioned, hemisphere-agnostic lifecycle state machine (`lifecycle-v1` in `src/lib/sim/lifecycle.ts`), lifts the single-run horizon cap from `365` to `MAX_SIM_HORIZON_DAYS = 3650` (10 years) in `localApi.ts`, `src/server/runs.ts`, and `src/pages/Simulations.tsx`, and extends `src/lib/campaign.ts` additively with idempotent season close, observed harvest corrections preserving original predictions, explicit topology-change carryover disposition, and deduplicated site season totals. Legacy `v1`–`v4` single-cycle reducers and existing `campaign.soil.test.ts` / `campaign.storage.test.ts` remain unchanged.

## Lifecycle state transitions (`lifecycle-v1`)

| Lifecycle kind | Phases | Year-boundary behavior | Harvest / mass rule |
|---|---|---|---|
| `annual` | `vegetative` → `reproductive` → `senesced` (or `dead`) | No reset | Single withdrawal from `harvestableOrganGM2`; blocks duplicate harvest |
| `repeat-harvest` | `vegetative` → `reproductive` (or `dead`) | No reset | Withdraws fraction of `harvestableOrganGM2`, debits cut reserve cost, requires `netAssimilationGM2 > 0` to regrow |
| `biennial` | `vegetative` (chilling) → `reproductive` → `senesced` (or `dead`) | No reset | Requires `requiredChillHours` (`vernalized`) before entering `reproductive` |
| `perennial` | `vegetative` ↔ `dormant` → `reproductive` (after `juvenileDays`) | No reset; age & reserves persist | Dormancy driven by temperature/photoperiod cues (works in N & S hemispheres); breaks after chill requirement + warm forcing |
| `fungus` | `colonizing` → `reproductive` → `exhausted` (or `dead`) | No reset | Ignores `dliMol` and `netAssimilationGM2`; withdraws strictly from finite `substrateRemainingGM2` with conservation residual `<= 1e-12 g DM/m²` |

## Limitations & honest claims

- All six built-in representative profiles in `REPRESENTATIVE_LIFECYCLE_PROFILES` are explicitly tagged `unvalidated-estimate`; generic fruit crops do not inherit an orchard yield curve.
- `describeMultiYearHorizon` explicitly discloses when a single source weather year is looped (`weatherYearLooped: true`).
- Existing `campaign.ts` soil organic-matter carryover remains a coarse heuristic and is NOT validated soil carbon sequestration.

## Acceptance matrix

| ID | Status | Evidence |
|---|---|---|
| L-01 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` |
| L-02 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` |
| L-03 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` |
| L-04 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` (leap day `2024-02-29`, looped-weather note, Southern Hemisphere June dormancy) |
| L-05 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` + `src/lib/campaign.ts` (`closeSeasonIdempotent`, `SeasonHarvestCorrection`) |
| L-06 | PASS (synthetic software) | `src/lib/sim/beta-02d-lifecycle.test.ts` + `src/lib/campaign.ts` (`applyTopologyDisposition`, `reconcileSiteSeasonTotals`) |
| L-07 | UNVERIFIED (empirical) | Synthetic boundary & fungus mass-balance tests pass; published independent multi-year/perennial measured-trial fixture with daily forcing not yet acquired |
