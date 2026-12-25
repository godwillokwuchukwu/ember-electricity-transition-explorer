# Ember Electricity Transition Explorer

**Live App:** [ember-electricity-transition-explorer.onrender.com](https://ember-electricity-transition-explorer.onrender.com) · **API Docs (OpenAPI):** [/docs](https://ember-electricity-transition-explorer.onrender.com/docs) · **Executive Brief (.docx):** [Ember_Electricity_Transition_Explorer_Executive_Brief.docx](docs/Ember_Electricity_Transition_Explorer_Executive_Brief.docx)

An independent, data-quality-first interactive web platform exploring [Ember's Yearly Electricity Data](https://ember-energy.org/data/yearly-electricity-data/) (**104,169 rows · 224 geographies · 1985–2025 · CC BY 4.0**), built by **Godwill Okwuchukwu Tochukwu** as a full-stack analytical showcase alongside applying for the **Remote Data Analyst** role at Ember Energy.

> **Independence notice:** This is an independent portfolio exploration built on Ember's open CC BY 4.0 release — **not** an official Ember product, endorsement, or audit. Ember revises its published releases periodically.

![Ember Electricity Transition Explorer — Home](screenshots/01_home.png)

---

## Why This Project Exists

Energy datasets often invite silent analytical mistakes: double-counting subtotals alongside fuels, mixing overlapping regional groups (`World`, `G20`, `EU`) with individual countries, averaging emissions intensities instead of computing sum-over-sum ratios, or treating provisional latest-year estimates as complete totals.

**Ember Electricity Transition Explorer** enforces these rules in Python on the backend, persists all records and user progress in **SQLite**, auto-syncs with **Ember's live Data API v1** for `2026+` releases, and pairs every chart with plain-English **4-part analyst storytelling (`ChartExplainer`)** and an accessible data table.

---

## Live 10-Page Walkthrough

| # | Page | What It Does & Key Verified Figures |
| --- | --- | --- |
| 1 | **Home** | Crisp light-studio full-viewport hero with an auto-rotating **Three.js 3D wind turbine**, live telemetry HUD, and 4 database-driven bento cards (`31,985 TWh` total generation, `2,875 TWh` / `2,391 GW` Solar, `2,703 TWh` / `1,291 GW` Wind, `104,169` audited rows). |
| 2 | **Overview** | Executive KPI row (click any KPI card to flip its exact formula/source row), source breakdown bar, historical Clean/Renewables/Fossil trend, factual change highlights, and a **95-country fixed-panel comparison** (`2024–2025`). |
| 3 | **Electricity Mix** | Mutually exclusive **9-fuel** or **Fossil + Clean** stacked Area/Bar views (`TWh` or `%`). Automatically blocks overlapping subtotals and `Net imports` from stacking. |
| 4 | **Geography** | Dual-engine interactive **Leaflet world map** (`Light` / `Dark` / `Satellite` Esri tiles, 194 country pins, Region-to-Country drilldown, search), Right-Rail country profile + Clean donut (`38%` for China), **209/209 country flag SVGs** (`flag-icons`), and trailing 12-year sparklines. |
| 5 | **Emissions** | Modelled lifecycle emissions (`14,679.5 MtCO₂e` in 2025*), generation decoupling dual-axis chart, weighted intensity (`459 gCO₂e/kWh`), methodology caveats, and full 26-year table with sparklines. |
| 6 | **Capacity & Generation** | Installed capacity (`GW`) beside generation (`TWh`), single-fuel **rough annual utilisation proxy** (`gen / (cap × 8.76)` for `cap >= 0.1 GW`), and automatic anomaly flags (`>100%` CF & `0 GW` generation). |
| 7 | **Forecast Lab** | Ultra-fast `numpy-ml-hybrid` engine (`~8.6 s → 428 ms cold / 0.05 ms cached`), chronological rolling-origin backtesting across **Statistical** (`Theta`, `AutoETS`, `AutoARIMA`) and **Regularized ML** (`RidgeLagML`, beating statistical models by **~28–30% MAE** on World Solar & Wind), 10% MAE selection gate, **Model Research & Architecture Guide** (Statistical vs. ML vs. Deep Learning / Transformers), and clickable **Saved Forecast Progress (SQLite)**. |
| 8 | **Data Quality & 20-Problem Lab** | Live Ember Data API v1 auto-sync (`2026+` ready), **Persistent SQLite Database status card**, SHA-256 provenance, year × source coverage heatmap, accounting & YoY reconciliation checks, documented single-year CSV extract download, and **20 clickable diagnostic panels** (`GET /api/data-quality/issues/{1..20}`). |
| 9 | **Ask the Data** | 6 deterministic templates + **20 interactive Energy Transition Research Questions** (no LLM, no paid API) showing exact formulas, supporting rows + sparklines, and honest refusals when external population, weather, or policy-target data is missing. |
| 10 | **About Ember & 5D Electricity World** | Ember's mission & 5 research pillars, original editorial illustration, live World snapshot strip, and a freely navigable **Interactive 5D Electricity World** (3D PBR textured machines, 4D Dawn-to-Night cycle, 5D live wind/solar/battery/home physics, companion Photorealistic View, and plain-English guides for all 7 grid components). |

---

## Screenshot Gallery (All 10 Verified Pages)

Full-page screenshots captured at `1440px` width are committed under [`screenshots/`](screenshots/):

<details open>
<summary><strong>Overview, Electricity Mix & Geography</strong></summary>

![Overview](screenshots/02_overview.png)
![Electricity Mix](screenshots/03_electricity_mix.png)
![Geography](screenshots/04_geography.png)

</details>

<details>
<summary><strong>Emissions, Capacity & Forecast Lab</strong></summary>

![Emissions](screenshots/05_emissions.png)
![Capacity](screenshots/06_capacity.png)
![Forecast Lab](screenshots/07_forecast_lab.png)

</details>

<details>
<summary><strong>Data Quality (20-Problem Lab), Ask the Data & About Ember (5D Digital Twin)</strong></summary>

![Data Quality](screenshots/08_data_quality.png)
![Ask the Data](screenshots/09_ask_the_data.png)
![About Ember & 5D Electricity World](screenshots/10_about_ember.png)

</details>

---

## Performance & Database Highlights

Every metric shown on the frontend comes directly from the live backend API backed by **SQLite (`ember_electricity.db`, WAL mode)** — zero hardcoded metric fallbacks.

**SQLite tables persisted in `backend/app/ingestion/database.py`:**
- `electricity_records` — all 104,169 curated Ember rows (indexed by `(area, year)`, `(year, area_type, electricity_source)`, and `(electricity_source)`)
- `dataset_metadata` — SHA-256 fingerprint, provenance, validation report, and active year window
- `forecast_runs` — saved Forecast Lab requests, selected models, latency, and responses
- `ask_history` — saved Ask-the-Data queries and deterministic outputs
- `sync_history` — persisted Ember API sync checks and refresh outcomes

**Measured speed optimizations:**

| Endpoint / Asset | Before | After (Cold) | After (Cached) |
| --- | ---: | ---: | ---: |
| `POST /api/forecast` (World Total Gen) | ~8,605 ms | **428 ms** (20× faster) | **0.05 ms** |
| `POST /api/forecast` (Solar / Wind / Emissions) | ~4–9 s | **264–406 ms** | **< 0.1 ms** |
| `GET /api/timeseries` (World Mix) | 746.8 ms | **82.9 ms** (9× faster) | **2.00 ms** |
| `GET /api/overview` (World) | 205.9 ms | **132.7 ms** | **0.03 ms** |
| Initial Frontend JS bundle (`index.js`) | 212.82 kB | **30.29 kB** (`9.71 kB` gzip) | Client LRU cached |

---

## Forecast Lab Model Research

Ember's Yearly Electricity Data contains **25–40 annual rows per country** with **no monthly/hourly seasonality** and **no future exogenous drivers** (GDP, weather, policy). Our empirical 8-series benchmark confirmed M3/M4 Yearly findings:

- **Statistical (`Theta`, `AutoETS`, `AutoARIMA`):** Won **5 of 8** series (World/China Total Gen, World Emissions, World Coal, US Total Gen) with calibrated 80%/95% intervals.
- **Regularized ML (`RidgeLagML`):** L2 Ridge regression on lagged first-differences (`Δy`). Beat statistical models by **~28–30% MAE on World Solar & Wind** in **~12 ms**.
- **Excluded live:** Tree models (`LightGBM`/`XGBoost`) cannot extrapolate beyond historical max values and took 6–22 s globally; scratch-trained Deep Learning / Transformers (`LSTM`, `MLP`, `PatchTST`, `TFT`) overfit 25-row series (`1.8×–2.9×` worse MAE). Zero-shot Foundation Transformers (`Chronos`, `TimesFM`) are documented as research-only due to 500 MB–2 GB weights and 5–30 s CPU inference.

---

## Architecture

```text
├── Dockerfile              # Multi-stage full-stack build (Vite frontend + FastAPI/SQLite)
├── .dockerignore
├── render.yaml             # Render Web Service blueprint (auto-fetches wide-format CC BY 4.0 CSV)
├── .env.example
├── screenshots/            # 10 verified full-page screenshots (01_home.png .. 10_about_ember.png)
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI factory, GZip, regex CORS, startup pre-warm, static SPA serving
│   │   ├── config/         # Settings (.env), resolved_db_path(), 24-col schema, 17-label roles
│   │   ├── forecasting/    # Fast numpy-ml-hybrid solvers, RidgeLagML, backtesting, LRU cache
│   │   ├── ingestion/      # Strict CSV loader, SQLite database.py, live API sync, repository ABC
│   │   ├── schemas/        # Pydantic v2 envelopes (coverage, units, DatabaseStatusResponse)
│   │   ├── services/       # Overview, Mix, Rankings, Emissions, Capacity, Quality, Ask (20 Qs)
│   │   └── validation/     # 7 identities, share & YoY checks, 20-item Issues Register
│   ├── tests/              # 45 pytest tests (synthetic CI suite + SQLite + @pytest.mark.my_copy)
│   ├── Dockerfile          # Backend-only container option
│   └── pyproject.toml
├── frontend/
│   ├── public/images/      # Editorial hero illustration & photorealistic grid scene
│   ├── src/
│   │   ├── api/            # Smart API base routing, cold-start retries, client LRU cache
│   │   ├── components/     # Layout, ChartExplainer, InteractiveWorldMap, InteractivePowerGrid3D, TrendSparkline, EntityIcon
│   │   ├── data/           # ISO-3 coordinates (209/209), flag map, PBR textures, 5D flow metadata
│   │   ├── styles/         # Harmonized crisp light theme tokens & responsive styles
│   │   └── views/          # 10 lazy-loaded pages (Home .. About Ember)
│   ├── tests/              # 27 Vitest + Testing Library tests (6 suites)
│   └── vite.config.js
├── scripts/
│   ├── fetch_data.py       # Non-overwriting downloader (verified 24-col Ember CC BY 4.0 CSV)
│   ├── build_cache.py      # Builds cache + validation reports
│   └── docker_entrypoint.sh
└── docs/
    ├── Ember_Electricity_Transition_Explorer_Executive_Brief.docx
    ├── METHODOLOGY.md
    └── ISSUES_REGISTER.md
```

---

## Quickstart

### Option 1 — Run Locally (Windows PowerShell)

```powershell
Copy-Item .env.example .env

# 1. Start FastAPI backend (Terminal 1)
$env:PYTHONPATH = (Resolve-Path backend).Path
python -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000

# 2. Start React + Vite frontend (Terminal 2)
Set-Location frontend
npm install
npm run dev
```

Open `http://localhost:5173` (API docs at `http://127.0.0.1:8000/docs`).

### Option 2 — Docker / Render (Full-Stack Single Origin)

The root [`Dockerfile`](Dockerfile) builds both the React/Vite bundle and FastAPI backend in one image (`SERVE_FRONTEND=true`). On first boot, `scripts/docker_entrypoint.sh` fetches Ember's verified 24-column wide-format CC BY 4.0 CSV if absent, loads all rows into SQLite, and serves the full UI + `/api/*` from the same origin.

- **Optional live sync:** Set `EMBER_API_KEY` to enable automatic daily checks against `https://api.ember-energy.org/v1` for `2026+` releases.
- **Optional separate frontend (Vercel / Netlify / Cloudflare Pages):** Set `Root Directory` to `frontend` and `VITE_API_BASE_URL=https://ember-electricity-transition-explorer.onrender.com`. Both the backend CORS regex and frontend auto-routing support `*.vercel.app`, `*.netlify.app`, `*.pages.dev`, and `*.onrender.com`.

---

## Source Role Rules & Metric Definitions

See [docs/METHODOLOGY.md](docs/METHODOLOGY.md) for the complete reference.

| Role (`row_type`) | Source Labels | Analytical Rule |
| --- | --- | --- |
| `fuel` (9) | `Coal`, `Gas`, `Other fossil`, `Nuclear`, `Hydro`, `Wind`, `Solar`, `Bioenergy`, `Other renewables` | Mutually exclusive; sum to `Total generation` within `0.002` TWh |
| `subtotal` (5) | `Fossil`, `Clean`, `Renewables`, `Wind and solar`, `Hydro, bioenergy and other renewables` | Overlap with fuels; `Clean = Renewables + Nuclear` (includes Bioenergy) |
| `total` (1) | `Total generation` | Headline generation, emissions (`MtCO₂e`), and intensity (`gCO₂e/kWh`) |
| `trade` (1) | `Net imports` | Marked `Is aggregated source = FALSE` by Ember — filtering `FALSE` alone yields **Demand**, not generation |
| `demand` (1) | `Demand` | `Total generation + Net imports` |

---

## Verification & Automated Checks

All checks pass cleanly across backend and frontend:

- **Backend Lint:** `python -m ruff check backend scripts` → **All checks passed**
- **Backend Tests:** `cd backend && pytest -m "not my_copy" -v` → **41 passed** (full local suite including `my_copy`: **45 passed**)
- **Frontend Tests:** `cd frontend && npm test` → **27/27 passed (6/6 test files)**
- **Frontend Production Build:** `cd frontend && npm run build` → **Clean build** (`index.js`: `32.9 kB` / `10.4 kB` gzip)
- **Live Render Health:** `GET /api/health` → `status=ok`, `database_backend=sqlite`, `database_persisted=true`, `row_count=104169`

---

## AI-Use & Accuracy-Checking Statement

AI coding tools assisted in scaffolding and developing pipeline, API, UI, 3D/5D, and test code. Every analytical output was verified independently via:
1. Full reconciliation of all 7 generation/demand identities (`max diff 0.002` TWh) and all `100,396` comparable published YoY TWh values (`0` mismatches).
2. Automated known-answer tests (`my_copy`), SQLite persistence round-trip tests, CORS preflight checks, Ruff lint, and 27 Vitest UI tests.
3. Live visual inspection of all 10 full-page screenshots (`screenshots/01_home.png`–`10_about_ember.png`).

---

## Known Limitations

- The CSV lacks a row-level reported-vs-estimated column or gross-vs-net generation flag; the entire latest year (`2025`) is therefore flagged provisional.
- Current EU/OECD/G20/G7/ASEAN membership flags apply statically across all years and do not rebuild published regional totals.
- External datasets (population, weather/hydrology, prices, policy targets) are intentionally out of scope and trigger honest refusals in Ask the Data.
- Render's free tier uses an ephemeral disk that refreshes on redeploy unless a Persistent Disk is mounted at `/app/data`.

---

## Author

**Godwill Okwuchukwu Tochukwu** — Built as an independent energy-data analytics showcase alongside applying for the **Remote Data Analyst** role at **Ember Energy**.

*Data attribution: Ember Yearly Electricity Data (CC BY 4.0) — [ember-energy.org/data/yearly-electricity-data](https://ember-energy.org/data/yearly-electricity-data/).*
