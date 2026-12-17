# Observation fixtures

From the repository root, use Node 20+ to regenerate or verify the synthetic set offline.

```sh
node tools/generate-observation-fixtures.mjs --seed 20260101 --out quality/beta/fixtures/observations
node tools/generate-observation-fixtures.mjs --check
```

The commands use the same defaults. Supply the same seed and output directory to both for a custom set. The generator owns the ten top-level synthetic CSVs, three rejection probes under `invalid/`, and `manifest.json`. The manifest records SHA-256 digests, units, formulas, site and target labels, quality flags and expected outcomes. This README and the separate published excerpt are static.

## Synthetic examples only

Use an isolated example site. Match each environment and growing-level label explicitly. Floor rows leave space and level empty. Grow room, warehouse and container each include two rack tiers as well as the floor. Use the date and the measurement columns listed in the manifest. Keep `baselineC` and `outdoorMol` for comparison only. A blank value means unknown. Never infer evidence origin solely from a filename or a CSV field.

The current wide CSV mapper converts dates and units for a selected environment. It does not itself route tiers, retain row IDs and quality/origin metadata or deduplicate. The manifest describes the intended integration contract. Split by target before mapping, preserve metadata separately, exclude suspect rows from scoring and collapse identical repeats by dataset, row ID and metric. The edge file has 15 parsed values and 11 unique observations, including a leap day with zero DLI.

For greenhouse glass, train on Dec 18–31, 2025 UTC and reserve Jan 1–7, 2026. Fit the mean air reading minus `baselineC` on the first 14 dates. With the default seed, subtracting +2.00 °C gives holdout bias 0.00 °C and MAE 0.08 °C. This arithmetic tests offset recovery separately from the enclosure fitter. For its cover transmission check, pair observed DLI with `outdoorMol` as natural DLI and no supplemental light. The planted ratio is 0.70. No empirical accuracy claim follows.

## Rejection probes

Keep `invalid/` out of normal imports. Preview errors and apply no rows from a rejected file. The unclosed quote prevents parsing the whole structure file. Inspect its header and first three data rows separately for the conflicting ID and unknown tier. Those semantic checks require the integration layer.

## Published measured excerpt

Import `published-measured/` separately. Universidad de Antioquia (2025-08-05), *Mobile and Manual Dataset for Greenhouse Tomato Crop*, [Zenodo, DOI 10.5281/zenodo.16745911](https://doi.org/10.5281/zenodo.16745911), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Retrieved 2026-12-17. The provenance JSON records source and excerpt hashes and transformations.

For treatment T4_N0P1K0, 35 paired source records were aggregated into 17 sampling-date means. Sampling was roughly weekly with gaps. Dates retain the original calendar day. The March 15, 2024 row carries an editorial suspect flag. Exclude it from scoring. These measurements cannot serve as continuous daily forcing or an independent crop-model holdout.
