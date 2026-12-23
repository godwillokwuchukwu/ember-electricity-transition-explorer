import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchOverview } from "../api/client";
import { formatNumber, formatSigned, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

function DeltaPill({ value, unit, decimals = 1, label = "YoY" }) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const num = Number(value);
  const cls = num > 0 ? "pos" : num < 0 ? "neg" : "flat";
  const arrow = num > 0 ? "▲ " : num < 0 ? "▼ " : "";
  return (
    <span className={`ov-delta-pill ${cls} num`}>
      {arrow}
      {formatSigned(value, decimals)} {unit} {label}
    </span>
  );
}

function FlipKpiCard({
  label,
  value,
  unit,
  delta = null,
  deltaUnit = "",
  subCaption = null,
  formula,
  explanation,
  flipped,
  onToggle,
}) {
  return (
    <button
      type="button"
      className={`ov-flip-btn ov-flip-btn--kpi${flipped ? " is-flipped" : ""}`}
      aria-pressed={flipped}
      aria-label={`${label}: ${value} ${unit || ""}. ${flipped ? "Click to show metric." : "Click for explanation."}`}
      onClick={onToggle}
    >
      <span className="ov-flip-inner">
        <span className="ov-flip-face ov-flip-front" aria-hidden={flipped}>
          <span className="ov-kpi-top">
            <span className="ov-kpi-label">{label}</span>
            <span className="ov-flip-hint" aria-hidden="true">
              ⓘ
            </span>
          </span>
          <span className="ov-kpi-val-row">
            <strong className="ov-kpi-val num">{value}</strong>
            {unit ? <span className="ov-kpi-unit">{unit}</span> : null}
          </span>
          {delta !== null && delta !== undefined ? (
            <DeltaPill value={delta} unit={deltaUnit} />
          ) : subCaption ? (
            <span className="ov-kpi-subcaption">{subCaption}</span>
          ) : (
            <span className="ov-kpi-subcaption" aria-hidden="true" />
          )}
        </span>

        <span className="ov-flip-face ov-flip-back" aria-hidden={!flipped}>
          <span className="ov-kpi-top">
            <span className="ov-kpi-label" style={{ color: "#38bdf8" }}>
              {label}
            </span>
            <span className="ov-flip-hint" aria-hidden="true">
              ↺ Back
            </span>
          </span>
          {formula ? <span className="ov-flip-formula">{formula}</span> : null}
          {explanation ? <span className="ov-flip-explain">{explanation}</span> : null}
        </span>
      </span>
    </button>
  );
}

export default function OverviewView({ filters }) {
  const [area, setArea] = useState("World");
  const [year, setYear] = useState(filters?.provisional_year || 2025);
  const [compareYear, setCompareYear] = useState(filters?.latest_reported_year || 2024);
  const [fixedPanel, setFixedPanel] = useState(true);
  const [chartMode, setChartMode] = useState("shares");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [flippedCards, setFlippedCards] = useState({});
  const filterMenuRef = useRef(null);
  const noteMenuRef = useRef(null);

  const toggleFlip = (id) => {
    setFlippedCards((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  useEffect(() => {
    if (!filtersOpen && !noteOpen) return undefined;
    const onMouseDown = (event) => {
      if (filtersOpen && filterMenuRef.current && !filterMenuRef.current.contains(event.target)) {
        setFiltersOpen(false);
      }
      if (noteOpen && noteMenuRef.current && !noteMenuRef.current.contains(event.target)) {
        setNoteOpen(false);
      }
    };
    const onKeyDown = (event) => {
      if (event.key === "Escape") {
        setFiltersOpen(false);
        setNoteOpen(false);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [filtersOpen, noteOpen]);

  const availableYears = useMemo(() => {
    const yrs = filters?.years || [];
    return [...yrs].sort((a, b) => b - a);
  }, [filters]);

  const { data, loading, error, refetch } = useApiQuery(
    (signal) =>
      fetchOverview(
        {
          area,
          year,
          compare_year: compareYear || undefined,
          fixed_panel: fixedPanel,
        },
        signal
      ),
    [area, year, compareYear, fixedPanel]
  );

  const handleAreaChange = (nextArea) => {
    setArea(nextArea);
    const allAreas = [...(filters?.regions || []), ...(filters?.countries || [])];
    const meta = allAreas.find((a) => a.area === nextArea);
    if (meta && (year > meta.last_year || year < meta.first_year)) {
      setYear(meta.last_year);
      if (compareYear >= meta.last_year && meta.last_year - 1 >= meta.first_year) {
        setCompareYear(meta.last_year - 1);
      }
    }
  };

  return (
    <section aria-labelledby="overview-heading">
      <div className="view-header view-header--with-action">
        <h2 id="overview-heading" className="view-title">
          Overview
        </h2>

        <div className="view-header-actions">
          {data?.coverage ? (
            <div className="filter-dropdown-wrap" ref={noteMenuRef}>
              <button
                type="button"
                className="filter-dropdown-btn note-dropdown-btn"
                aria-expanded={noteOpen}
                aria-controls="overview-note-panel"
                onClick={() => {
                  setNoteOpen((open) => !open);
                  setFiltersOpen(false);
                }}
              >
                {data.coverage.includes_provisional_year ? (
                  <span className="note-dot" aria-hidden="true" />
                ) : null}
                <span>Note</span>
                <span className="filter-dropdown-caret" aria-hidden="true">
                  {noteOpen ? "▴" : "▾"}
                </span>
              </button>

              {noteOpen ? (
                <div
                  id="overview-note-panel"
                  className="filter-dropdown-panel note-dropdown-panel"
                  role="region"
                  aria-label="Coverage and data notes"
                >
                  <CoverageBanner
                    coverage={data.coverage}
                    label={`${data.area} (${data.year})`}
                  />
                  {data.is_tiny_system ? (
                    <div
                      className="banner banner-warn"
                      role="note"
                      style={{ marginTop: "10px", marginBottom: 0 }}
                    >
                      <strong>Tiny system notice:</strong> {data.area} generated under 1 TWh in{" "}
                      {data.year}. Shares and percentage changes can be strongly affected by rounding
                      and imports.
                    </div>
                  ) : null}
                  <div className="filter-dropdown-footer" style={{ justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setNoteOpen(false)}
                    >
                      Close
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="filter-dropdown-wrap" ref={filterMenuRef}>
            <button
              type="button"
              className="filter-dropdown-btn"
              aria-expanded={filtersOpen}
              aria-controls="overview-filters-panel"
              onClick={() => {
                setFiltersOpen((open) => !open);
                setNoteOpen(false);
              }}
            >
              <span>Filters</span>
              <span className="filter-dropdown-summary">
                {area} · {year}
                {compareYear ? ` vs ${compareYear}` : ""}
              </span>
              <span className="filter-dropdown-caret" aria-hidden="true">
                {filtersOpen ? "▴" : "▾"}
              </span>
            </button>

          {filtersOpen ? (
            <div
              id="overview-filters-panel"
              className="filter-dropdown-panel"
              role="region"
              aria-label="Overview filters"
            >
              <div className="filter-dropdown-grid">
                <AreaSelect
                  id="overview-area"
                  value={area}
                  onChange={handleAreaChange}
                  filters={filters}
                />

                <div className="control-group">
                  <label htmlFor="overview-year">Year</label>
                  <select
                    id="overview-year"
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                  >
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                        {y === filters?.provisional_year ? " (provisional)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="control-group">
                  <label htmlFor="overview-compare">Compare with</label>
                  <select
                    id="overview-compare"
                    value={compareYear}
                    onChange={(e) => setCompareYear(e.target.value ? Number(e.target.value) : "")}
                  >
                    <option value="">None</option>
                    {availableYears.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="filter-dropdown-footer">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={fixedPanel}
                    onChange={(e) => setFixedPanel(e.target.checked)}
                  />
                  Include fixed-panel country summary
                </label>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setFiltersOpen(false)}
                >
                  Done
                </button>
              </div>
            </div>
          ) : null}
          </div>
        </div>
      </div>

      {loading && !data ? <LoadingState message="Loading overview metrics…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && !data ? <EmptyState /> : null}

      {data ? (
        <div className="ov-bento-layout">
          {/* Left Main Column */}
          <div className="ov-bento-main">
            {/* Row 1: 4 Primary Click-to-Flip KPI Cards */}
            <div className="ov-kpi-row" aria-label="Primary headline KPIs">
              <FlipKpiCard
                label="Clean share"
                value={formatNumber(data.kpis.clean_share_pct, 1)}
                unit="%"
                delta={data.kpis.clean_share_yoy_pp}
                deltaUnit="pp"
                formula={data.kpis.definitions?.clean_share}
                explanation="Read directly from Ember's Clean subtotal row divided by Total generation — never summed across overlapping rows."
                flipped={Boolean(flippedCards.clean)}
                onToggle={() => toggleFlip("clean")}
              />
              <FlipKpiCard
                label="Renewables share"
                value={formatNumber(data.kpis.renewables_share_pct, 1)}
                unit="%"
                delta={data.kpis.renewables_share_yoy_pp}
                deltaUnit="pp"
                formula={data.kpis.definitions?.renewables_share}
                explanation="Read from Ember's Renewables subtotal row as a percentage of Total generation, excluding Nuclear."
                flipped={Boolean(flippedCards.renewables)}
                onToggle={() => toggleFlip("renewables")}
              />
              <FlipKpiCard
                label="Fossil share"
                value={formatNumber(data.kpis.fossil_share_pct, 1)}
                unit="%"
                delta={data.kpis.fossil_share_yoy_pp}
                deltaUnit="pp"
                formula={data.kpis.definitions?.fossil_share}
                explanation="Read from Ember's Fossil subtotal row (Coal + Gas + Other fossil) as a percentage of Total generation."
                flipped={Boolean(flippedCards.fossil)}
                onToggle={() => toggleFlip("fossil")}
              />
              <FlipKpiCard
                label="Emissions intensity"
                value={formatNumber(data.kpis.emissions_intensity_gco2e_per_kwh, 0)}
                unit="gCO2e/kWh"
                subCaption="Modelled lifecycle intensity"
                formula={data.kpis.definitions?.intensity}
                explanation="Computed as total modelled lifecycle emissions divided by total generation (sum/sum for regions, never averaged)."
                flipped={Boolean(flippedCards.intensity)}
                onToggle={() => toggleFlip("intensity")}
              />
            </div>

            {/* Row 2: Split Source Breakdown + Historical Trend Chart */}
            <div className="ov-mid-row">
              <aside className="card ov-leaders-card" aria-label="Additional context KPIs">
                <div className="ov-rail-head">
                  <h3 className="card-title" style={{ margin: 0 }}>
                    Source breakdown
                  </h3>
                  <span className="badge badge-muted num">{data.year}</span>
                </div>

                {(() => {
                  const solar = Math.max(0, Number(data.kpis.solar_share_pct) || 0);
                  const wind = Math.max(0, Number(data.kpis.wind_share_pct) || 0);
                  const coal = Math.max(0, Number(data.kpis.coal_share_pct) || 0);
                  const total = solar + wind + coal;
                  if (total <= 0) return null;
                  return (
                    <div className="ov-mix-bar-wrap" aria-hidden="true">
                      <div className="ov-mix-bar">
                        <span
                          className="ov-mix-seg"
                          style={{
                            width: `${(coal / total) * 100}%`,
                            background: SOURCE_COLORS.Coal,
                          }}
                        />
                        <span
                          className="ov-mix-seg"
                          style={{
                            width: `${(solar / total) * 100}%`,
                            background: SOURCE_COLORS.Solar,
                          }}
                        />
                        <span
                          className="ov-mix-seg"
                          style={{
                            width: `${(wind / total) * 100}%`,
                            background: SOURCE_COLORS.Wind,
                          }}
                        />
                      </div>
                    </div>
                  );
                })()}

                <ul className="ov-leader-list">
                  <li className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span className="swatch" style={{ background: SOURCE_COLORS.Solar }} />
                      <div>
                        <strong>Solar share</strong>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(data.kpis.solar_share_pct, 1)}%
                    </span>
                  </li>
                  <li className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span className="swatch" style={{ background: SOURCE_COLORS.Wind }} />
                      <div>
                        <strong>Wind share</strong>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(data.kpis.wind_share_pct, 1)}%
                    </span>
                  </li>
                  <li className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span className="swatch" style={{ background: SOURCE_COLORS.Coal }} />
                      <div>
                        <strong>Coal share</strong>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(data.kpis.coal_share_pct, 1)}%
                    </span>
                  </li>
                  <li className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span className="swatch" style={{ background: SOURCE_COLORS["Net imports"] }} />
                      <div>
                        <strong>Net imports</strong>
                        <span className="ov-leader-sub">Negative = net exporter.</span>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(data.kpis.net_imports_twh, 1)}{" "}
                      <span className="ov-leader-unit">TWh</span>
                    </span>
                  </li>
                  <li className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span className="swatch" style={{ background: "#38bdf8" }} />
                      <div>
                        <strong>Demand</strong>
                        <span className="ov-leader-sub">Generation + net imports.</span>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(data.kpis.demand_twh, 1)}{" "}
                      <span className="ov-leader-unit">TWh</span>
                    </span>
                  </li>
                </ul>
              </aside>

              <div className="card ov-chart-card">
                <div className="chart-header" style={{ alignItems: "flex-start" }}>
                  <div>
                    <h3 className="card-title" style={{ marginBottom: "2px" }}>
                      {data.area}: historical trend
                    </h3>
                    <div className="ov-chart-hero-row">
                      <strong className="ov-chart-hero-val num">
                        {chartMode === "shares"
                          ? `Clean ${formatNumber(data.kpis.clean_share_pct, 1)}%`
                          : `${formatNumber(data.kpis.total_generation_twh, 1)} TWh`}
                      </strong>
                      <span className="ov-chart-hero-sub">
                        Vertical dashed marker indicates provisional year (
                        {data.coverage.provisional_year}).
                      </span>
                    </div>
                  </div>
                  <div className="segmented" role="group" aria-label="Trend metric toggle">
                    <button
                      type="button"
                      aria-pressed={chartMode === "shares"}
                      onClick={() => setChartMode("shares")}
                    >
                      Shares (%)
                    </button>
                    <button
                      type="button"
                      aria-pressed={chartMode === "totals"}
                      onClick={() => setChartMode("totals")}
                    >
                      Generation &amp; Emissions
                    </button>
                  </div>
                </div>

                <div className="chart-container ov-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.trend} margin={{ top: 18, right: 38, bottom: 8, left: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                      <YAxis
                        yAxisId="left"
                        tick={{ fontSize: 12 }}
                        unit={chartMode === "shares" ? "%" : ""}
                      />
                      {chartMode === "totals" ? (
                        <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                      ) : null}
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 1),
                          name,
                        ]}
                      />
                      {data.coverage.includes_provisional_year ? (
                        <ReferenceLine
                          x={data.coverage.provisional_year}
                          yAxisId="left"
                          stroke="#fbbf24"
                          strokeDasharray="4 4"
                          label={{
                            value: "Provisional",
                            position: "insideTopRight",
                            fontSize: 11,
                            fill: "#fde68a",
                          }}
                        />
                      ) : null}
                      {chartMode === "shares" ? (
                        <>
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="clean_share_pct"
                            name="Clean share (%)"
                            stroke={SOURCE_COLORS.Clean}
                            strokeWidth={2.2}
                            dot={false}
                          />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="fossil_share_pct"
                            name="Fossil share (%)"
                            stroke={SOURCE_COLORS.Fossil}
                            strokeWidth={2.2}
                            dot={false}
                          />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="renewables_share_pct"
                            name="Renewables share (%)"
                            stroke={SOURCE_COLORS.Renewables}
                            strokeWidth={1.8}
                            strokeDasharray="4 3"
                            dot={false}
                          />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="solar_share_pct"
                            name="Solar share (%)"
                            stroke={SOURCE_COLORS.Solar}
                            strokeWidth={1.8}
                            dot={false}
                          />
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="wind_share_pct"
                            name="Wind share (%)"
                            stroke={SOURCE_COLORS.Wind}
                            strokeWidth={1.8}
                            dot={false}
                          />
                        </>
                      ) : (
                        <>
                          <Line
                            yAxisId="left"
                            type="monotone"
                            dataKey="total_generation_twh"
                            name="Total generation (TWh)"
                            stroke="#38bdf8"
                            strokeWidth={2.3}
                            dot={false}
                          />
                          <Line
                            yAxisId="right"
                            type="monotone"
                            dataKey="emissions_mtco2e"
                            name="Emissions (MtCO2e)"
                            stroke="#fbbf24"
                            strokeWidth={2.1}
                            dot={false}
                          />
                        </>
                      )}
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Row 3: Chart Explainer + Full Annual Series Table */}
            <div className="card ov-bottom-card">
              <div style={{ marginBottom: "10px" }}>
                <ChartExplainer
                  measures={
                    chartMode === "shares"
                      ? `Annual shares (%) of Clean, Fossil, Renewables, Solar, and Wind electricity in ${data.area}.`
                      : `Annual Total generation (TWh) plotted against modelled lifecycle emissions (MtCO2e) for ${data.area}.`
                  }
                  solves="Tracks whether clean electricity is growing fast enough to bend fossil generation and power-sector emissions over time."
                  shows={`${data.area} in ${data.year}: Total generation ${formatNumber(data.kpis.total_generation_twh, 1)} TWh, Clean ${formatNumber(data.kpis.clean_share_pct, 1)}%, Fossil ${formatNumber(data.kpis.fossil_share_pct, 1)}%, Intensity ${formatNumber(data.kpis.emissions_intensity_gco2e_per_kwh, 0)} gCO2e/kWh.`}
                  watchOuts={`Clean = Renewables + Nuclear (includes Bioenergy). Years before 2000 have sparse coverage, and ${data.coverage.provisional_year} is provisional and partly estimated.`}
                />
              </div>

              <AccessibleDataTable
                caption={`${data.area} annual overview series (${data.coverage.year_min}–${data.coverage.year_max})`}
                rows={[...data.trend].reverse()}
                columns={[
                  { key: "year", label: "Year" },
                  {
                    key: "total_generation_twh",
                    label: "Generation (TWh)",
                    format: "number",
                    decimals: 1,
                    align: "right",
                  },
                  {
                    key: "clean_share_pct",
                    label: "Clean (%)",
                    format: "number",
                    decimals: 1,
                    align: "right",
                  },
                  {
                    key: "renewables_share_pct",
                    label: "Renewables (%)",
                    format: "number",
                    decimals: 1,
                    align: "right",
                  },
                  {
                    key: "fossil_share_pct",
                    label: "Fossil (%)",
                    format: "number",
                    decimals: 1,
                    align: "right",
                  },
                  {
                    key: "emissions_mtco2e",
                    label: "Emissions (MtCO2e)",
                    format: "number",
                    decimals: 1,
                    align: "right",
                  },
                  {
                    key: "emissions_intensity_gco2e_per_kwh",
                    label: "Intensity (gCO2e/kWh)",
                    format: "number",
                    decimals: 0,
                    align: "right",
                  },
                ]}
              />
            </div>
          </div>

          {/* Right Telemetry Rail */}
          <aside className="ov-bento-rail" aria-label="System balance, highlights, and panel summary">
            {/* Hero Balance Click-to-Flip Card: Total Generation + Power Emissions */}
            <button
              type="button"
              className={`ov-flip-btn ov-flip-btn--balance${flippedCards.balance ? " is-flipped" : ""}`}
              aria-pressed={Boolean(flippedCards.balance)}
              aria-label={`Total generation ${formatNumber(data.kpis.total_generation_twh, 1)} TWh and Power emissions ${formatNumber(data.kpis.emissions_mtco2e, 1)} MtCO2e. ${flippedCards.balance ? "Click to show metrics." : "Click for explanation."}`}
              onClick={() => toggleFlip("balance")}
            >
              <span className="ov-flip-inner">
                <span
                  className="ov-flip-face ov-flip-front ov-balance-card"
                  aria-hidden={Boolean(flippedCards.balance)}
                >
                  <span className="ov-rail-head">
                    <span className="ov-kpi-label">Total generation</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <span className="badge badge-accent num">
                        {data.area} · {data.year}
                      </span>
                      <span className="ov-flip-hint" aria-hidden="true">
                        ⓘ
                      </span>
                    </span>
                  </span>
                  <span className="ov-balance-val-row">
                    <strong className="ov-balance-val num">
                      {formatNumber(data.kpis.total_generation_twh, 1)}
                    </strong>
                    <span className="ov-balance-unit">TWh</span>
                  </span>
                  <DeltaPill value={data.kpis.total_generation_yoy_twh} unit="TWh" />

                  <span className="ov-balance-divider" />

                  <span className="ov-sub-metric">
                    <span className="ov-rail-head">
                      <span className="ov-kpi-label">Power emissions</span>
                    </span>
                    <span className="ov-kpi-val-row" style={{ marginTop: "4px", marginBottom: "5px" }}>
                      <strong className="ov-sub-val num">
                        {formatNumber(data.kpis.emissions_mtco2e, 1)}
                      </strong>
                      <span className="ov-kpi-unit">MtCO2e</span>
                    </span>
                    <DeltaPill value={data.kpis.emissions_yoy_mtco2e} unit="MtCO2e" />
                  </span>
                </span>

                <span
                  className="ov-flip-face ov-flip-back ov-balance-back"
                  aria-hidden={!flippedCards.balance}
                >
                  <span className="ov-kpi-top">
                    <span className="ov-kpi-label" style={{ color: "#38bdf8" }}>
                      How these are measured
                    </span>
                    <span className="ov-flip-hint" aria-hidden="true">
                      ↺ Back
                    </span>
                  </span>

                  <span className="ov-flip-block">
                    <span className="ov-flip-formula">
                      Total generation: From Ember&apos;s &apos;Total generation&apos; row (sum of the 9 fuels).
                    </span>
                    <span className="ov-flip-explain">
                      Sums all 9 mutually exclusive fuel rows without double counting subtotals or trade.
                    </span>
                  </span>

                  <span className="ov-balance-divider" style={{ margin: "6px 0" }} />

                  <span className="ov-flip-block">
                    <span className="ov-flip-formula">
                      Power emissions: {data.kpis.definitions?.emissions || "Modelled lifecycle GHG emissions."}
                    </span>
                    <span className="ov-flip-explain">
                      Modelled across full fuel lifecycles using IPCC-aligned emission factors.
                    </span>
                  </span>
                </span>
              </span>
            </button>

            {/* Key Highlights (Annotations) */}
            {data.annotations && data.annotations.length > 0 ? (
              <div className="card ov-notes-card" aria-label="Factual data annotations">
                <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    Key highlights
                  </h3>
                  <span className="badge badge-muted">{data.annotations.length} notes</span>
                </div>
                <div className="ov-note-list">
                  {data.annotations.map((ann) => (
                    <article key={ann.id} className="ov-note-item">
                      <h4>{ann.title}</h4>
                      <p>{ann.text}</p>
                    </article>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Fixed-Panel Comparison */}
            {data.fixed_panel_summary ? (
              <div
                className="card ov-panel-card"
                role="region"
                aria-label="Fixed-panel summary"
              >
                <div className="ov-rail-head" style={{ marginBottom: "4px" }}>
                  <h3 className="card-title" style={{ margin: 0 }}>
                    Fixed-panel comparison
                  </h3>
                  <span className="badge badge-info num">
                    {data.fixed_panel_summary.start_year}→{data.fixed_panel_summary.end_year}
                  </span>
                </div>
                <p className="ov-panel-sub">
                  {data.fixed_panel_summary.country_count} shared countries
                </p>

                <dl className="ov-panel-list">
                  <div className="ov-panel-row">
                    <dt>
                      Generation
                      <span className="ov-leader-sub num">
                        {formatNumber(data.fixed_panel_summary.start_generation_twh, 1)} →{" "}
                        {formatNumber(data.fixed_panel_summary.end_generation_twh, 1)}
                      </span>
                    </dt>
                    <dd className="num">
                      {formatSigned(data.fixed_panel_summary.generation_change_twh, 1)} TWh
                    </dd>
                  </div>
                  <div className="ov-panel-row">
                    <dt>Emissions</dt>
                    <dd className="num">
                      {formatSigned(data.fixed_panel_summary.emissions_change_mtco2e, 1)} MtCO2e
                    </dd>
                  </div>
                  <div className="ov-panel-row">
                    <dt>
                      Group intensity
                      <span className="ov-leader-sub">(sum/sum)</span>
                    </dt>
                    <dd className="num">
                      {formatNumber(data.fixed_panel_summary.start_intensity_gco2e_per_kwh, 0)} →{" "}
                      {formatNumber(data.fixed_panel_summary.end_intensity_gco2e_per_kwh, 0)}{" "}
                      gCO2e/kWh
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </aside>
        </div>
      ) : null}
    </section>
  );
}
