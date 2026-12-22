# Methodology — Ember Electricity Transition Explorer

This document explains the data contract, source-role mapping, analytical guardrails, forecasting pipeline, and deterministic "Ask the Data" rules used by this project.

## Attribution & Data Provenance

- **Source:** [Ember Yearly Electricity Data](https://ember-energy.org/data/yearly-electricity-data/)
- **Methodology reference:** [Ember Electricity Data Methodology (PDF)](https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf)
- **Licence:** CC BY 4.0 (credit Ember when sharing or adapting the data)
- **Verified local snapshot used during development:**
  - File: `release_generation_yearly_global.csv`
  - Size: `15,570,520` bytes
  - SHA-256: `e841035185215b4cfa5264b2574eb7445ce61edfc66ebf4a2bbf527340b955ed`
  - Download date: `2026-12-21`
  - Note: Ember updates and revises this release periodically. Your downloaded copy may have a different SHA-256 and revised historical rows.

This project is an **independent exploration** with flagged questions, not an official Ember product or an audit of Ember.

---

## Grain & Schema

- **Grain:** One row per `Area × Year × Electricity source`.
- **Dimensions (verified snapshot):** `104,169` rows, `24` columns, `224` areas (`209` countries/economies, `15` regions/groups), `41` years (`1985–2025`), `17` source labels, `0` duplicate keys.
- **Immutability:** The raw CSV is never edited. Normalized `snake_case` columns and derived fields (always suffixed `_derived`) live only in memory and content-addressed Parquet caches under `data/cache/`.

---

## Source Role Dimension (Single Source of Truth)

Defined once in `backend/app/config/constants.py` (`SOURCE_ROLE_MAP`). Any unknown source label stops ingestion immediately.

| Electricity source | `row_type` | Ember `Is aggregated source` | Notes |
| --- | --- | --- | --- |
| `Coal`, `Gas`, `Other fossil`, `Nuclear`, `Hydro`, `Wind`, `Solar`, `Bioenergy`, `Other renewables` | `fuel` | `FALSE` | 9 mutually exclusive fuels; sum to `Total generation` (max diff `0.002` TWh) |
| `Fossil` | `subtotal` | `TRUE` | `Coal + Gas + Other fossil` |
| `Renewables` | `subtotal` | `TRUE` | `Hydro + Wind + Solar + Bioenergy + Other renewables` (includes Bioenergy) |
| `Clean` | `subtotal` | `TRUE` | `Renewables + Nuclear` (includes Bioenergy) |
| `Wind and solar` | `subtotal` | `TRUE` | `Wind + Solar` |
| `Hydro, bioenergy and other renewables` | `subtotal` | `TRUE` | `Hydro + Bioenergy + Other renewables` |
| `Total generation` | `total` | `TRUE` | Total electricity generated |
| **`Net imports`** | **`trade`** | **`FALSE` (trap!)** | Imports minus exports; negative = net exporter. Filtering `is_aggregated_source = FALSE` keeps this row and sums to `Demand`, not generation! |
| `Demand` | `demand` | `TRUE` | `Total generation + Net imports` |

---

## Metric Definitions & KPI Row Mapping

| KPI / Measure | Ember row used | Column | Unit | Definition |
| --- | --- | --- | --- | --- |
| Total generation | `Total generation` | `generation_twh` | TWh | Total electricity generated across all 9 fuels |
| Clean share | `Clean` | `share_of_generation_pct` | % | `(Renewables + Nuclear) / Total generation` (includes Bioenergy) |
| Renewables share | `Renewables` | `share_of_generation_pct` | % | `(Hydro + Wind + Solar + Bioenergy + Other renewables) / Total generation` |
| Fossil share | `Fossil` | `share_of_generation_pct` | % | `(Coal + Gas + Other fossil) / Total generation` |
| Power emissions | `Total generation` | `emissions_mtco2e` | MtCO2e | Modelled lifecycle greenhouse gas emissions (not stack measurements) |
| Emissions intensity | `Total generation` | `emissions_intensity_gco2e_per_kwh` | gCO2e/kWh | `emissions / generation × 1000` (group values always sum/sum) |
| Net imports | `Net imports` | `generation_twh` | TWh | Cross-border trade balance (negative = net exporter) |
| Demand | `Demand` | `generation_twh` | TWh | `Total generation + Net imports` |
| Share YoY change | Any | `share_of_generation_yoy_pp` | percentage points (pp) | Difference in share, not relative percent |
| Rough annual utilisation proxy | Single `fuel` rows only | `utilisation_proxy_derived` | ratio (`0–1` typical) | `generation_twh / (capacity_gw × 8.76)` when `capacity_gw >= 0.1` GW; **not** a verified capacity factor |

---

## Hard Analytical Rules

1. **No double counting:** Never sum all 17 source labels. Stackable views allow only a subset of the 9 fuels OR `Fossil + Clean`.
2. **Countries vs regions:** Never mix countries and overlapping regions (`ASEAN`, `AU`, `Africa`, `Asia`, `EU`, `Europe`, `G20`, `G7`, `Latin America and Caribbean`, `MENA`, `Middle East`, `North America`, `OECD`, `Oceania`, `World`) in totals or rankings. Never sum regions together.
3. **Null is not zero:** Unknown generation, capacity, emissions, and intensity remain `null` and render as `—` in the UI.
4. **Last observation year:** Displayed on every ranked row and multi-area comparison, with explicit warnings when selected areas end in different years.
5. **Provisional 2025:** Only `95` of `209` countries have `2025` rows; the World row includes Ember's estimates for the remainder. Because the CSV has no row-level status column, all `2025` views carry a provisional banner.
6. **Fixed-panel mode:** Year-to-year group comparisons intersect only countries with non-null data in both compared years.
7. **Pre-2000 coverage:** Only `22–52` areas exist before `2000`, with no World row and no capacity data.
8. **Sum-over-sum group intensity:** Computed as `sum(emissions_mtco2e) / sum(generation_twh) × 1000`, never averaged across areas.
9. **Safe percent changes:** Derived percent change (`_derived`) is suppressed when previous value `< 1.0` TWh, zero, or on `Net imports`.
10. **Tiny systems (`< 1 TWh`):** Flagged and excluded by default from share and percentage rankings (toggleable).
11. **Derived field isolation:** Every computed column ends in `_derived`; Ember's published values are never overwritten.

---

## Exploratory Forecasting Methodology

- **Scope:** Annual, univariate trend projections only. Policy, weather, prices, investment, demand drivers, and provisional `2025` estimates are **not modelled**.
- **Supported targets:** `total_generation` (TWh), `total_emissions` (MtCO2e), and single-fuel `fuel_generation` (TWh). Shares, percentages, subtotals, intensity, trade, and demand are refused.
- **Eligibility:** Holds out `2025` by default; detects and trims structural series breaks (`>300%` jump with fuel changes); requires `>= 15` contiguous observations (never interpolates silently); refuses zero-heavy (`>30%` near zero) or constant series.
- **Models & engine:** Baselines are `Naive` and `Drift`. Candidates are `Theta` (rank 1), `AutoETS` (rank 2), and `AutoARIMA` (rank 3). Uses `statsforecast` if installed, otherwise `statsmodels` (`ThetaModel`, AICc-selected `ETSModel`, compact AICc-selected `ARIMA`), always reporting `engine_used` and `interval_method`.
- **Backtesting & selection:** Strictly chronological expanding-window rolling-origin splits (min train window `10` years). Selects the simplest candidate beating the best baseline by `>= 10%` MAE; otherwise returns `insufficient_evidence` with no projection line.
- **Physical clipping:** Negative forecast points and interval bounds are clipped to `0` and explicitly flagged.

---

## Deterministic "Ask the Data"

- Powered strictly by **6 whitelisted Python functions** (no paid API, no LLM by default): `largest_source_change`, `share_change_pp`, `top_areas_metric`, `year_to_year_comparison`, `intensity_trend`, and `coverage_summary`.
- Free-text queries use word-boundary matching to route clear questions or refuse causal, per-capita/GDP, price/cost, weather, policy-target, and unrecognized questions with `"This question can't be answered from this dataset."` plus what data is missing.
