# 02B · Daily enclosure and resource decisions

[Paired synthetic inputs](fixtures/environments/nine-worlds-paired.json) and
[executable checks](../../src/lib/sim/beta-02b-environments.test.ts) qualify software behavior only.
All nine rows use the existing assets-v1 replay. The separate assets-v2 calculation accepts mounted lights on any row. No saved run selects it implicitly.

## Geometry and capacity

Defaults from [archetypes and planning profiles](../../src/creative/archetypes.ts).
T is cover transmission, U is W/(m² K), ACH lists infiltration / vented exchanges per hour.
H is default usable height in metres. Open worlds bypass the envelope and report zero solved ACH.
Systems use B for soil beds, C for containers, H for hydro and R for racks.

| World | Kind | T | U | ACH | Rain enters | DLI mode | H | Systems |
|---|---|---:|---:|---|---|---|---:|---|
| open-field | open | 1 | 0 | 100 / 100 | yes | natural | — | B C |
| garden-beds | open | 1 | 0 | 100 / 100 | yes | natural | — | B C |
| greenhouse-glass | protected | .70 | 4 | 1 / 20 | no | natural+supplement | 2.9 | B C H |
| hoophouse | protected | .85 | 5.5 | 1.5 / 30 | no | natural+supplement | 3.2 | B C |
| cold-frame | protected | .65 | 5.5 | 1.5 / 20 | no | natural | .45 | B C |
| grow-tent | sealed | 0 | 2 | .2 / 30 | no | supplement-only | 2 | B C H |
| grow-room | sealed | 0 | 2.5 | .3 / 25 | no | supplement-only | 2.6 | B C H R |
| warehouse-vertical | sealed | 0 | 1.5 | .1 / 10 | no | supplement-only | 4 | R H C |
| container-farm | sealed | 0 | 1.8 | .1 / 8 | no | supplement-only | 2.3 | R H C |

The [catalogue](../../src/data/assets.ts) supplies installed capacities. HVAC provides 2 kW heating and 2.5 kW cooling at 1 kW electrical input. A heater adds 3 kW at 3 kW input. Exhaust adds up to 6 ACH subject to the three-times-infiltration boost cap. A dehumidifier rates 20 L/day with a 50% RH floor. A tank supplies up to 2 kg CO₂/day toward 1000 ppm. A channel has zero stored water. A separate nutrient reservoir adds 200 L. Diagnostics flag absent capacity and identify empty rack tiers. Access and service space confer no crop credit.

## Time and replay

[environmentDay](../../src/lib/sim/environment-climate.ts) solves one lumped room at daily minimum and maximum temperature. Solar gain enters the maximum. Envelope and air exchange conduct heat to ambient, including the host room for a tent. Passive night temperatures can equal ambient. Protected ventilation depends on cooling setpoint exceedance. Humidity sources use continuous mixing retention (1 − exp(−24 ACH))/(24 ACH), with limit 1 at zero. The existing dehumLpd exchange approximation uses that retention and an RH derating curve. It cannot resolve compressor cycling or condensate recovery. Daily forcing cannot constrain hourly controls, spatial airflow or CFD. No change to environment-v1, environment-v2 or crop-model-v1 through v4.

Unknown natural radiation remains unavailable without supplemental light. Sealed darkness is known zero. Target DLI can affect light stress. RH and VPD are climate estimates with existing ET/stress pathways only. CO₂ enrichment is output-only for crop production. Oyster mushroom uses the fungus light exemption and zero plant ET. Straw labels the substrate scenario only. Substrate conversion and mushroom yield remain unqualified. The garden depth comparison uses the bucket helper separately. Replay keeps 30 cm roots and varies available water capacity and planted cells.

## Photons and heat

assets-v1 multiplies maximum local PPFD by union coverage. assets-v2 uses a uniform rectangle at the catalogued area and mounted aspect ratio, centred on the fixture. It clips each unique fixture to one plane. Room lights address the floor. No height falloff, reflections, inter-tier leakage or shading model. Divide summed delivered µmol/s by full target m² for mean PPFD. Union coverage remains geometric. Only planted cells enter crop counts.

| Fixture case on 0.5 m² | Emitted µmol/s | Delivered | Spill | v1 / v2 mean µmol/m²/s | W |
|---|---:|---:|---:|---:|---:|
| One bar | 104 | 104 | 0 | 208 / 208 | 40 |
| Two coincident | 208 | 208 | 0 | 208 / 416 | 80 |
| Quarter outside | 104 | 78 | 26 | 156 / 156 | 40 |

A bar emits 40 W × 2.6 µmol/J. At 18 h the full electrical demand is 0.72 kWh. The existing 60% sensible fraction gives 24 W while lit or 18 W daily average. The remaining 16 W is a nominal PAR/other energy partition, excluded from room sensible gain. Transpiration latent cooling is separate. No second heat credit.

## resources-v1 daily handoff

[resources.ts](../../src/lib/sim/resources.ts) supplies demand and accepts per-world withdrawal caps from 02C. Peak kW assumes coincident active loads. Lighting kWh uses scheduled hours. Each passive temperature endpoint outside an actionable setpoint requests 12 h at installed aggregate HVAC electrical nameplate. This conservative estimate can overstate partial loads. Fan, pump and humidity equipment lack electrical ratings and are excluded. Sealed enrichment requests rated daily mass when target exceeds ambient. Electricity and gas shortages are accounting outputs only. Frozen simulation independently exercises actual hydro shortages and refills.

Only explicit inflows replenish stores, initially empty in this ledger. Callers bound accepted refill by physical capacity. Delivery precedes loss. No automatic recirculation, nutrient mass balance or uptake credit. Delivered water is gross supply. The legacy engine starts installed reservoirs full. Cost uses supplied kWh times a user tariff. Missing price and currency stay null.

| Check | Start | In | Delivered or used | Loss | End | Residual |
|---|---:|---:|---:|---:|---:|---:|
| Water refill L | 0 | 8 | 5 | 1 | 2 | 0 |
| Water depletion L | 2 | 0 | 2 | 0 | 0 | 0 |
| CO₂ refill kg | 0 | 3 | 2 | 0 | 1 | 0 |
| CO₂ depletion kg | 1 | 0 | 1 | 0 | 0 | 0 |

Residual = start + inflow − delivery − loss − end. Absolute tolerance 1e−12 in each native unit, also for photon balance.

## Acceptance

| ID | Evidence and scope |
|---|---|
| E-01 | PASS software · nine directional pairs and fungus boundary |
| E-02 | PASS software · absent, limited and sufficient thermal capacity, darkness and unknown radiation |
| E-03 | PASS software · overlap, spill, separated tiers and occupied harvest |
| E-04 | PASS software · bounded ledger and replay water checks, no site allocator |
| E-05 | PASS software · −40 to 50 °C, 0–500 mm, zero and 100 ACH |
| E-06 | PASS shared data checks · geometry, equipment, diagnostics and plan stats in 10.28 ms for ten pairs locally, below 5000 ms. Rendered UI and export parity remain unverified. |
| E-07 | UNVERIFIED · synthetic labels checked. Universidad de Antioquia’s [weekly tomato data](https://doi.org/10.5281/zenodo.16745911) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), [excerpt provenance](fixtures/observations/published-measured/zenodo-16745911-provenance.json)) lacks continuous daily forcing for this holdout. No measured error or independent reference agreement claimed. |
