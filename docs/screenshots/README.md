# Screenshot Capture Guide

The repository ships without committed screenshots so every image reflects your own running build and downloaded Ember CSV.

## 1. Start the App Locally

In terminal 1 (PowerShell):

```powershell
$env:PYTHONPATH = (Resolve-Path backend).Path
python -m uvicorn app.api.main:app --host 127.0.0.1 --port 8000
```

In terminal 2 (PowerShell):

```powershell
Set-Location frontend
npm run dev
```

Open `http://localhost:5173`.

## 2. Recommended Captures (`docs/screenshots/`)

Capture desktop (`1440×900`) and at least one mobile (`390×844`) view in browser DevTools:

| Filename | View / State |
| --- | --- |
| `01-overview-world-2025.png` | Overview — World, 2025 provisional banner, KPI cards with definitions, fixed-panel summary |
| `02-mix-explorer-fuels.png` | Electricity Mix — 9 mutually exclusive fuels stacked area + data table toggle |
| `03-geography-map-rankings.png` | Geography — Countries mode, ISO-3 choropleth map open, paginated ranking table |
| `04-emissions-world.png` | Emissions — Total emissions & intensity vs generation + lifecycle caveat banner |
| `05-capacity-japan-bioenergy.png` | Capacity — Japan, snapshot year 2014, Bioenergy `>100% proxy` warning badge |
| `06-forecast-lab-germany.png` | Forecast Lab — Germany, series break auto-trimmed to 1990–2024, `insufficient_evidence` scorecard |
| `07-data-quality-register.png` | Data Quality — Coverage heatmap, reconciliation PASS table, and 20-item Issues Register |
| `08-ask-the-data-refusal.png` | Ask the Data — Deterministic answer + honest refusal card demo |
| `09-mobile-overview.png` | Overview at `390×844` mobile viewport |
