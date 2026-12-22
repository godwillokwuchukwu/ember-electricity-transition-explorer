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
import KpiCard from "../components/KpiCard";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

export default function OverviewView({ filters }) {
  const [area, setArea] = useState("World");
  const [year, setYear] = useState(filters?.provisional_year || 2025);
  const [compareYear, setCompareYear] = useState(filters?.latest_reported_year || 2024);
  const [fixedPanel, setFixedPanel] = useState(true);
  const [chartMode, setChartMode] = useState("shares");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const filterMenuRef = useRef(null);
  const noteMenuRef = useRef(null);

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
        <>
          <div className="kpi-grid kpi-grid--six" aria-label="Primary headline KPIs">
            <KpiCard
              label="Total generation"
              value={data.kpis.total_generation_twh}
              unit="TWh"
              decimals={1}
              delta={data.kpis.total_generation_yoy_twh}
              deltaUnit="TWh"
              definition="From Ember's 'Total generation' row (sum of the 9 fuels)."
              isProvisional={data.year === data.coverage.provisional_year}
            />
            <KpiCard
              label="Clean share"
              value={data.kpis.clean_share_pct}
              unit="%"
              decimals={1}
              delta={data.kpis.clean_share_yoy_pp}
              deltaUnit="pp"
              definition={data.kpis.definitions?.clean_share}
              isProvisional={data.year === data.coverage.provisional_year}
            />
            <KpiCard
              label="Renewables share"
              value={data.kpis.renewables_share_pct}
              unit="%"
              decimals={1}
              delta={data.kpis.renewables_share_yoy_pp}
              deltaUnit="pp"
              definition={data.kpis.definitions?.renewables_share}
              isProvisional={data.year === data.coverage.provisional_year}
            />
            <KpiCard
              label="Fossil share"
              value={data.kpis.fossil_share_pct}
              unit="%"
              decimals={1}
              delta={data.kpis.fossil_share_yoy_pp}
              deltaUnit="pp"
              definition={data.kpis.definitions?.fossil_share}
              isProvisional={data.year === data.coverage.provisional_year}
            />
            <KpiCard
              label="Power emissions"
              value={data.kpis.emissions_mtco2e}
              unit="MtCO2e"
              decimals={1}
              delta={data.kpis.emissions_yoy_mtco2e}
              deltaUnit="MtCO2e"
              definition={data.kpis.definitions?.emissions}
              isProvisional={data.year === data.coverage.provisional_year}
            />
            <KpiCard
              label="Emissions intensity"
              value={data.kpis.emissions_intensity_gco2e_per_kwh}
              unit="gCO2e/kWh"
              decimals={0}
              definition={data.kpis.definitions?.intensity}
              isProvisional={data.year === data.coverage.provisional_year}
            />
          </div>

          <div className="secondary-kpi-grid" aria-label="Additional context KPIs">
            <KpiCard compact label="Solar share" value={data.kpis.solar_share_pct} unit="%" />
            <KpiCard compact label="Wind share" value={data.kpis.wind_share_pct} unit="%" />
            <KpiCard compact label="Coal share" value={data.kpis.coal_share_pct} unit="%" />
            <KpiCard
              compact
              label="Net imports"
              value={data.kpis.net_imports_twh}
              unit="TWh"
              definition="Negative = net exporter."
            />
            <KpiCard
              compact
              label="Demand"
              value={data.kpis.demand_twh}
              unit="TWh"
              definition="Generation + net imports."
            />
          </div>

          {data.annotations && data.annotations.length > 0 ? (
            <div className="annotations-grid" aria-label="Factual data annotations">
              {data.annotations.map((ann) => (
                <article key={ann.id} className="annotation-card">
                  <h3>{ann.title}</h3>
                  <p>{ann.text}</p>
                </article>
              ))}
            </div>
          ) : null}

          {data.fixed_panel_summary ? (
            <div className="banner banner-info" role="region" aria-label="Fixed-panel summary">
              <strong>
                Fixed-panel comparison ({data.fixed_panel_summary.start_year}→
                {data.fixed_panel_summary.end_year},{" "}
                {data.fixed_panel_summary.country_count} shared countries):
              </strong>{" "}
              Generation {formatSigned(data.fixed_panel_summary.generation_change_twh, 1)} TWh (
              {formatNumber(data.fixed_panel_summary.start_generation_twh, 1)} →{" "}
              {formatNumber(data.fixed_panel_summary.end_generation_twh, 1)}) · Emissions{" "}
              {formatSigned(data.fixed_panel_summary.emissions_change_mtco2e, 1)} MtCO2e · Group
              intensity {formatNumber(data.fixed_panel_summary.start_intensity_gco2e_per_kwh, 0)} →{" "}
              {formatNumber(data.fixed_panel_summary.end_intensity_gco2e_per_kwh, 0)} gCO2e/kWh
              (sum/sum).
            </div>
          ) : null}

          <div className="card">
            <div className="chart-header">
              <div>
                <h3 className="card-title">{data.area}: historical trend</h3>
                <p className="card-subtitle" style={{ marginBottom: 0 }}>
                  Vertical dashed marker indicates provisional year ({data.coverage.provisional_year}
                  ).
                </p>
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

            <div className="chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.trend} margin={{ top: 12, right: 20, bottom: 8, left: 8 }}>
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
                      label={{ value: "Provisional", position: "top", fontSize: 11, fill: "#fde68a" }}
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

            <ChartExplainer
              measures={
                chartMode === "shares"
                  ? `Annual shares (%) of Clean, Fossil, Renewables, Solar, and Wind electricity in ${data.area}.`
                  : `Annual Total generation (TWh) plotted against modelled lifecycle emissions (MtCO2e) for ${data.area}.`
              }
              solves="Tracks whether clean electricity is growing fast enough to bend fossil generation and power-sector emissions over time."
              shows={
                `${data.area} in ${data.year}: Total generation ${formatNumber(data.kpis.total_generation_twh, 1)} TWh, Clean ${formatNumber(data.kpis.clean_share_pct, 1)}%, Fossil ${formatNumber(data.kpis.fossil_share_pct, 1)}%, Intensity ${formatNumber(data.kpis.emissions_intensity_gco2e_per_kwh, 0)} gCO2e/kWh.`
              }
              watchOuts={`Clean = Renewables + Nuclear (includes Bioenergy). Years before 2000 have sparse coverage, and ${data.coverage.provisional_year} is provisional and partly estimated.`}
            />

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
        </>
      ) : null}
    </section>
  );
}
