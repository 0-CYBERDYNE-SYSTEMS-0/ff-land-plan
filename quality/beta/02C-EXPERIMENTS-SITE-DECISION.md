# 02C · Experiments, site runs and historical playback

## Identity and time

A design change before starting creates a distinct baseline with its own plan, crop inputs, equipment and weather. The saved record owns its plan and environment even when the live environment is missing. World3D uses the saved crop catalogue, shell, usable height, mounts, target elevations and dimensions when available. A legacy record without an environment uses its saved surface. Changing run ID triggers incremental reconciliation. Camera framing still depends on framing identity and the renderer mounts once per farm.

A boundary of N means N completed local calendar days. Dates are Gregorian YYYY-MM-DD with UTC day arithmetic, independent of host timezone or daylight saving. Day zero precedes the first weather row. A patch must come after the last completed date. Existing weather, observations, inherited interventions and events stay intact. A weather or surface rewrite needs another baseline. The new fork path uses a cloned parent and stable event ordering. Creation time is metadata only.

[siteRun.ts](../../src/lib/sim/siteRun.ts) orders events by date, then layout, equipment removal, installation, movement, capacity, schedule, crop removal, harvest and planting. Equal kinds use lexical event ID. IDs must be unique within a world. Invalid dates, unknown planes and competing crop events at one address fail closed. Structural changes happen before demand. Crop commands enter the existing stepDay intervention pass after observations. Existing management retains its original sequence. Rebuilding equipment from instances recalculates catalogue capacity, so explicit capacity overrides belong after physical changes.

Ground edits address a floor cell. Retain preserves its state. Moving requires an empty in-bounds destination on the same plane and preserves the cell object. Removal records the date, address and removed state without inventing yield. Destructive changes require confirmation. An occupied layout change without a disposition is rejected. Equipment and schedules retain crop identity. Structural replay uses replayExperimentToDay, including after serialization. The ordinary replay cache has no dated structural event interpreter. No new remote or browser storage format is enabled here.

## Shared resources

One site day has four phases.

1. Validate participant support, horizon and references. Sort worlds by lexical world ID. Apply boundary events to private copies.
2. Collect every demand from that day's starting state before advancing any world. Requested soil irrigation uses mm × occupied m² = L, including projected smart pulses. Hydro uses the larger of explicit delivery and the catalogue daily water requirement. Electricity and enrichment use the 02B demand estimates. No iteration or shared air exchange occurs.
3. Allocate each connected resource independently. Unconnected worlds retain their own model. Water is a finite site store with start-of-day inflow. Electricity (kWh) and CO₂ (kg) are daily budgets. Missing connected budgets supply zero. Priority uses the configured order then lexical ID. Proportional allocation uses available × demand / total when oversubscribed. Canonical ordering fixes rounding and caps each withdrawal by the remainder. Absolute balance tolerance is 1e−12 in the native unit.
4. Record the daily 02B ledger and step each world once. The power ratio scales lighting, PPFD and HVAC capacity. Gas limits enrichment only. Water shortage caps the day's store and zero allocation disables irrigation to avoid the legacy unlimited-soil fallback. Local hydro coverage and the engine's binary reservoir availability rule still apply. Ledger deliveries are gross allocations to worlds, not measured uptake. Count planted area by crop and growing system once. Mixed fresh/dry mass has no aggregate yield. A failed or cancelled step discards the entire aggregate and leaves caller inputs intact.

The synchronous API checks cancellation between steps. Long jobs need an external worker. A local synthetic run of nine two-cell rooms over 70 days took 10.11 ms, excluding test startup. This is a small-case timing only.

## Restore and comparison boundaries

BETA-03 can pause mutations, capture a cloned provider snapshot, invalidate the shared worker generation, restore and resume. A provider owns the revision pair, drafts, forks, events, target and model identities, active generation and incomplete flag. Callers must check the pause gate before writes and generation before publishing. No provider returns clean empty state. The interface alone does not mount a provider or persist a checkpoint.

compareRunsWithContext preserves nullable comparison metrics and flags unmatched drivers, crops, scope, model and horizon. Benchmark deltas alone do not identify a cause. The independent lib/growth.ts clock was retired in d883ea1.

## Acceptance evidence

[Executable software cases](../../src/lib/sim/beta-02c-experiments-site.test.ts) are synthetic. Production journeys require separate evidence.

| ID | Software result | Remaining boundary |
|---|---|---|
| X-01 | PASS saved scene selection after live edit, switch and deletion | Browser deep-link and rendered visual checks unverified |
| X-02 | PASS independent baseline inputs and differences | Design creation UI unverified |
| X-03 | PASS identical completed prefix, ordered suffix, move and removal accounting | Dedicated experiment helper only, no structural editing UI |
| X-04 | PASS reducer, seek and comparison agreement | Cross-view browser and export journey unverified |
| X-05 | PASS independent parity, nonzero harvest, mixed-basis rejection | Small synthetic rooms |
| X-06 | PASS both policies, reversed order, shortages, refill and balance | No shared-air or subdaily dispatch model |
| X-07 | PASS context warnings and incompatible mass unavailable | Comparison UI unverified |
| X-08 | PASS atomic failure, cancellation, cloned draft capture and stale-token rejection | Durable site save/reopen and mounted worker restore unverified |
