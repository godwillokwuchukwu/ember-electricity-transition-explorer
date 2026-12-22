# Ember Electricity Transition Explorer

An independent, data-quality-first interactive explorer for [Ember's Yearly Electricity Data](https://ember-energy.org/data/yearly-electricity-data/) (CC BY 4.0).

Built to make honest energy-data analysis easy and wrong conclusions hard: every chart displays coverage, units, source-role boundaries, and provisional-year warnings, backed by a 20-item Issues Register, chronological forecasting backtests, and a deterministic "Ask the Data" analyst panel (no paid API required).

> **Independence notice:** This is an independent portfolio exploration with flagged questions, **not** an official Ember product, endorsement, or audit. Ember revises its published releases periodically.

---

## What It Helps Answer

- **Home (Landing Page):** Original editorial energy-transition artwork (`/images/ember-transition-hero.jpg`), live World 2025 snapshot strip, Ember's mission & focus pillars (`ember-energy.org` / `@ember_energy`), and a lazy-loaded interactive **Three.js 3D Electricity & Open-Data Flow** diagram.
- **Overview:** Headline generation, clean/renewables/fossil shares, lifecycle emissions, and intensity — each read directly from its documented Ember source row, with factual annotations and fixed-panel country checks.
- **Electricity Mix Explorer:** Mutually exclusive 9-fuel mix or Fossil + Clean subtotal split (TWh or %). Overlapping sources and `Net imports` are blocked from stacking.
- **Geography Comparison:** Ranked countries/economies kept strictly separate from overlapping regions/groups, with static current-membership labels, default exclusion of tiny systems (`< 1 TWh`) on share metrics, a lazy-loaded ISO-3 Plotly choropleth map, and multi-area comparisons flagging differing last observation years.
- **Emissions Explorer:** Modelled lifecycle emissions, share, and intensity alongside generation, with explicit caveats (bioenergy underestimate, 2017 gas factors, CHP asymmetry, non-causality).
- **Capacity:** Installed capacity (GW) beside generation (TWh) and a single-fuel **rough annual utilisation proxy** (`gen / (cap × 8.76)` when `cap >= 0.1` GW) flagging `>100%` ratios and `0 GW` generation anomalies.
- **Forecast Lab:** Annual univariate exploratory trend projections (`total_generation`, `total_emissions`, single fuels) with chronological rolling-origin backtesting, Naive/Drift baselines, Theta/AutoETS/AutoARIMA candidates, 10% MAE selection gate, series-break trimming, provisional `2025` holdout, and physical-range clipping.
- **Data Quality & Methodology:** File provenance, year × source coverage heatmap, accounting & YoY reconciliation checks, **clickable 20-Problem Diagnostic Lab** (`GET /api/data-quality/issues/{1..20}`) where each issue opens a full explanation, solution, tailored diagnostic chart + analyst storytelling, and evidence table, plus source-role table, KPI mapping, null-rate bars, documented single-year CSV extract download, and AI-use disclosure.
- **Analyst Storytelling (`ChartExplainer`):** Every chart across the explorer includes a 4-part analyst block explaining what it measures, the problem/question it solves, what the current data shows, and how to read it safely.
- **Ask the Data:** Deterministic guided analyst panel powered by 6 core templates + an interactive **20 Energy Transition Research Questions deck** (filterable by topic, all deterministic Python, no LLM, no paid API) with exact formulas, rows used, and honest refusals where external population, weather, or policy-target data is missing.

---

## Screenshots

Screenshots are intentionally not committed to keep the repo lightweight and reproducible against your own copy of the data. Follow [docs/screenshots/README.md](docs/screenshots/README.md) to capture desktop (`1440×900`) and mobile (`390×844`) views into `docs/screenshots/`.

---

## Architecture

```text
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI app factory, CORS, lifespan cache, OpenAPI routes
│   │   ├── config/         # Settings (.env), 24-col schema, 17-label SOURCE_ROLE_MAP
│   │   ├── forecasting/    # Eligibility, break trimming, Naive/Drift/Theta/ETS/ARIMA, backtest
│   │   ├── ingestion/      # Strict CSV loader, SHA-256 provenance, Parquet cache, repository ABC
│   │   ├── schemas/        # Pydantic v2 request/response envelopes (coverage + units)
│   │   ├── services/       # Overview, Mix, Rankings, Emissions, Capacity, Quality, Ask the Data
│   │   └── validation/     # 7 generation/demand identities, shares, YoY check, 20-item register
│   ├── tests/              # Synthetic unit/rule/API/forecast/ask tests + @pytest.mark.my_copy
│   ├── Dockerfile          # Container image for cloud deployment (auto-fetches open CSV if absent)
│   └── pyproject.toml
├── frontend/
│   ├── src/
│   │   ├── api/            # Centralized fetch client with shape checks + display-only formatters
│   │   ├── components/     # Accessible layout, banners, KPI cards, tables, ChartExplainer, 3D flow (`three-3d`), lazy Plotly map
│   │   ├── hooks/          # AbortController-safe useApiQuery hook
│   │   ├── styles/         # CSS variables design system & responsive breakpoints
│   │   └── views/          # Home landing page + all 8 explorer views
│   ├── tests/              # Vitest + Testing Library (states, a11y, views, Forecast Lab, Ask)
│   ├── vercel.json
│   └── vite.config.js
├── scripts/
│   ├── fetch_data.py       # Optional non-overwriting CC BY 4.0 CSV downloader + SHA-256 recorder
│   ├── build_cache.py      # Builds Parquet cache + validation_report.json / validation_summary.md
│   └── docker_entrypoint.sh
├── docs/
│   ├── METHODOLOGY.md
│   ├── ISSUES_REGISTER.md
│   └── screenshots/README.md
├── .github/workflows/ci.yml
├── render.yaml
└── .env.example
```

**Replaceable data layer:** All services depend on `EmberRepository` (`backend/app/ingestion/repository.py`). Version 1 uses `InMemoryEmberRepository` with content-addressed Parquet caching; DuckDB or BigQuery can be swapped in behind the same interface without changing routes or UI.

---

## Data Placement & Provenance

Never commit or edit the raw CSV (`.gitignore` excludes `data/`, `*.csv`, `*.parquet`, and `.env`).

Option A — Download via the optional helper script (never overwrites an existing file; verify the current URL on [Ember's dataset page](https://ember-energy.org/data/yearly-electricity-data/)):

```powershell
python scripts/fetch_data.py --output data/release_generation_yearly_global.csv
```

Option B — Place your downloaded `release_generation_yearly_global.csv` under `data/` (or point `EMBER_CSV_PATH` in `.env` to its location).

Verified snapshot used during development:
- **File:** `release_generation_yearly_global.csv` (`15,570,520` bytes)
- **SHA-256:** `e841035185215b4cfa5264b2574eb7445ce61edfc66ebf4a2bbf527340b955ed`
- **Download date:** `2026-12-21`
- **Licence:** CC BY 4.0

---

## Quickstart

### Windows PowerShell

```powershell
Copy-Item .env.example .env
# Edit .env if your CSV is outside ./data/release_generation_yearly_global.csv

# 1. Build Parquet cache and validation reports
python scripts/build_cache.py

# 2. Run FastAPI backend (terminal 1)
$env:PYTHONPATH = (Resolve-Path backend).Path
python -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000

# 3. Run React + Vite frontend (terminal 2)
Set-Location frontend
npm install
npm run dev
```

### macOS / Linux (bash)

```bash
cp .env.example .env
python scripts/build_cache.py

# Terminal 1
PYTHONPATH=backend python -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000

# Terminal 2
cd frontend && npm install && npm run dev
```

Open `http://localhost:5173`. API OpenAPI docs are at `http://127.0.0.1:8000/docs`.

> **Windows note on Rollup:** Windows Application Control may block Rollup's native `.node` binary (`rollup.win32-x64-msvc.node`). `frontend/package.json` therefore specifies `"overrides": { "rollup": "npm:@rollup/wasm-node@^4.71.1" }` so Vite and Vitest run portably without native addons.

---

## Source Role Table & Metric Definitions

See [docs/METHODOLOGY.md](docs/METHODOLOGY.md) for the complete reference.

| Role (`row_type`) | Source labels | Trap / note |
| --- | --- | --- |
| `fuel` (9) | `Coal`, `Gas`, `Other fossil`, `Nuclear`, `Hydro`, `Wind`, `Solar`, `Bioenergy`, `Other renewables` | Mutually exclusive; sum to `Total generation` within `0.002` TWh |
| `subtotal` (5) | `Fossil`, `Clean`, `Renewables`, `Wind and solar`, `Hydro, bioenergy and other renewables` | Overlap with fuels; `Clean = Renewables + Nuclear` (includes Bioenergy) |
| `total` (1) | `Total generation` | Headline generation, emissions (`MtCO2e`), and intensity (`gCO2e/kWh`) |
| `trade` (1) | `Net imports` | Marked `Is aggregated source = FALSE` by Ember — filtering `FALSE` alone yields **Demand**, not generation! Negative = net exporter |
| `demand` (1) | `Demand` | `Total generation + Net imports` |

Key units: `TWh` (generation, trade, demand), `%` (shares), `percentage points` (share changes), `GW` (installed capacity), `MtCO2e` (modelled lifecycle emissions), `gCO2e/kWh` (sum-over-sum emissions intensity).

---

## Issues Register & Forecast Limitations

- **20-item Interactive Issues Register:** Documented in [docs/ISSUES_REGISTER.md](docs/ISSUES_REGISTER.md), computed dynamically on every CSV load, and explorable interactively via `GET /api/data-quality/issues/{1..20}` (clicking any issue opens its explanation, solution, diagnostic chart, and evidence table). Anomalies are questions to investigate, not proof of an Ember error.
- **Forecasting limitations:** Univariate annual trend checks only. Policy, weather, fuel prices, investment, demand drivers, and provisional `2025` estimates are **not modelled**. On the verified snapshot, both World (`2000–2024`, Drift MAE `364.21` TWh) and Germany (`1990–2024` post-break, Naive MAE `28.40` TWh) honestly return **`insufficient_evidence`** rather than displaying overconfident projections.

---

## Public-Demo Deployment (Render + Vercel)

No credentials or local computer need to stay online:

1. **API (Render Blueprint via `render.yaml` + `backend/Dockerfile`):**
   - Deploy this repo as a Render Web Service using `render.yaml`.
   - At container startup, `scripts/docker_entrypoint.sh` checks `$EMBER_CSV_PATH`; if absent in the fresh container, it downloads Ember's open CC BY 4.0 CSV from `$EMBER_CSV_URL` via `scripts/fetch_data.py`, records its SHA-256, and starts `uvicorn` with `/api/health` health checks.
   - Set `CORS_ORIGINS` to your deployed frontend origin (e.g. `https://your-app.vercel.app`).
2. **Frontend (Vercel via `frontend/vercel.json`):**
   - Import the repo with Root Directory set to `frontend`.
   - Set build-time env var `VITE_API_BASE_URL` to your deployed Render API URL.
   - Vercel builds `dist/` and serves it globally as a static SPA.

---

## Verification & Tests Run

Tests use a small synthetic fixture so CI never needs the full CSV. Tests marked `@pytest.mark.my_copy` run automatically when the local CSV is present and verify known-answer values.

- **Lint:** `python -m ruff check backend scripts`
- **Backend suite:** `cd backend && pytest -v` (CI runs `pytest -m "not my_copy" -v`)
- **Frontend tests:** `cd frontend && npm test`
- **Frontend production build:** `cd frontend && npm run build` (Plotly geo bundle is split into a lazy chunk loaded only when clicking **Show world map**)

---

## AI-Use & Accuracy-Checking Statement

AI coding tools assisted in scaffolding and writing the ingestion pipeline, FastAPI endpoints, React UI, tests, and documentation. To check accuracy instead of trusting generated code:

1. **Independent reconciliation:** All 7 generation/demand identities (`max diff 0.002` TWh), share sums (tiny systems reported separately), non-negativity checks, and all `100,396` comparable published YoY TWh values (`0` mismatches) were executed against the real CSV.
2. **Known-answer tests (`my_copy`):** Verified row counts (`104,169`), areas (`224`), World 2024/2025 totals, 2025 95-country gap (`3.7%`), Germany 1989→1990 break, Japan Bioenergy 2014, UK 2025 shares, and exact diagnostic counts (`1,025`, `982`, `348`, `1,401`).
3. **Real bugs caught & fixed during testing:**
   - `statsmodels 0.15` `ETSModel` crashed on raw `numpy.ndarray` inputs — fixed by passing a `pandas.Series` with `RangeIndex`.
   - A white-noise forecast test fixture let ETS beat Naive (because white noise is mean-reverting) — switched to a true random walk (`np.cumsum`) to properly verify `insufficient_evidence`.
   - Substring matching in the Ask-the-Data free-text router matched `"complete"` inside `"completely"` — fixed with regex word boundaries (`\b`).
   - Windows Application Control blocked Rollup's native `.node` binary — switched cleanly to official `@rollup/wasm-node`.
4. **Lint, UI & build verification:** Ruff lint, backend pytest, frontend Vitest (including loading/empty/error states, keyboard navigation, and refusal states), and Vite production build all ran and passed.

---

## LinkedIn-Ready Summary

> I built an independent, open-source explorer for Ember's Yearly Electricity Data (104,000+ rows, 1985–2025, CC BY 4.0) focused on data quality and careful interpretation.
>
> Key engineering choices:
> - Strict ingestion & reconciliation layer (all 7 generation/demand identities reconcile within 0.002 TWh; 100,396 YoY rows match with 0 mismatches; nulls preserved; raw CSV untouched)
> - Interactive 20-item Issues Register surfacing incomplete 2025 country coverage (95 of 209 countries), impossible capacity-factor proxies (Japan Bioenergy 2014), the Germany 1989→1990 break, and the `Is aggregated source = FALSE` Net imports trap
> - Exploratory Forecast Lab using chronological rolling-origin backtesting that honestly reports "insufficient evidence" when candidates fail to beat Naive/Drift by 10% MAE (true for both World and Germany)
> - Deterministic "Ask the Data" panel (no paid API) that shows exact calculations and refuses causal or out-of-scope questions
>
> AI coding tools assisted development; outputs were checked with automated tests, known-answer verification, and linting. Data: Ember Yearly Electricity Data (CC BY 4.0), downloaded 2026-12-21 (SHA-256 `e84103518521...b955ed`). Repo: https://github.com/godwillokwuchukwu/ember-electricity-transition-explorer

---

## Known Limitations

- The CSV contains no row-level reported-vs-estimated status column or gross-vs-net generation flag; the entire latest year (`2025`) is therefore flagged provisional.
- Current EU/OECD/G20/G7/ASEAN membership flags are static across all years and do not rebuild published region rows.
- Local backend tests run with `statsmodels` (`statsforecast` is listed as an optional dependency in `backend/pyproject.toml` because it was not pre-installed locally on Python 3.14).
- External cloud deployment (`render.yaml`, `frontend/vercel.json`) and live `fetch_data.py` download require your cloud account / network access and have not been executed against live remote services here.
- External datasets (population, weather/hydrology, prices, policy targets) are out of scope for version 1.
