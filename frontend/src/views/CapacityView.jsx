import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchCapacity } from "../api/client";
import { formatNumber, formatPct, FUEL_ORDER, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import { FlipKpiCard } from "../components/BentoPrimitives";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

export default function CapacityView({ filters }) {
  const [area, setArea] = useState("World");
  const [startYear, setStartYear] = useState(2000);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [selectedYear, setSelectedYear] = useState(filters?.latest_reported_year || 2024);
  const [focusFuel, setFocusFuel] = useState("Bioenergy");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [flippedCards, setFlippedCards] = useState({});
  const filterMenuRef = useRef(null);
  const noteMenuRef = useRef(null);

  const yearOptions = useMemo(() => filters?.years || [], [filters]);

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

  const { data, loading, error, refetch } = useApiQuery(
    (signal) =>
      fetchCapacity(
        {
          area,
          start_year: startYear,
          end_year: endYear,
          selected_year: selectedYear,
        },
        signal
      ),
    [area, startYear, endYear, selectedYear]
  );

  const focusSeries = useMemo(() => {
    if (!data?.series) return [];
    return data.series.filter((p) => p.source === focusFuel);
  }, [data, focusFuel]);

  const snapSummary = useMemo(() => {
    const rows = data?.snapshot_by_fuel || [];
    const totalCapGw = rows.reduce(
      (acc, r) => acc + (r.capacity_gw !== null && r.capacity_gw !== undefined ? Number(r.capacity_gw) : 0),
      0
    );
    const totalGenTwh = rows.reduce(
      (acc, r) =>
        acc + (r.generation_twh !== null && r.generation_twh !== undefined ? Number(r.generation_twh) : 0),
      0
    );
    const sortedByCap = [...rows].sort((a, b) => (b.capacity_gw ?? -1) - (a.capacity_gw ?? -1));
    return { totalCapGw, totalGenTwh, sortedByCap };
  }, [data]);

  const hasAnomalies =
    Boolean(data?.anomaly_counts?.impossible_cf_rows) ||
    Boolean(data?.anomaly_counts?.gen_with_zero_cap_rows);

  return (
    <section aria-labelledby="capacity-heading">
      <div className="view-header view-header--with-action">
        <h2 id="capacity-heading" className="view-title">
          Capacity &amp; Generation
        </h2>

        <div className="view-header-actions">
          {data?.coverage ? (
            <div className="filter-dropdown-wrap" ref={noteMenuRef}>
              <button
                type="button"
                className="filter-dropdown-btn note-dropdown-btn"
                aria-expanded={noteOpen}
                aria-controls="capacity-note-panel"
                onClick={() => {
                  setNoteOpen((open) => !open);
                  setFiltersOpen(false);
                }}
              >
                {data.coverage.includes_provisional_year || hasAnomalies ? (
                  <span className="note-dot" aria-hidden="true" />
                ) : null}
                <span>Note</span>
                <span className="filter-dropdown-caret" aria-hidden="true">
                  {noteOpen ? "▴" : "▾"}
                </span>
              </button>

              {noteOpen ? (
                <div
                  id="capacity-note-panel"
                  className="filter-dropdown-panel note-dropdown-panel"
                  role="region"
                  aria-label="Capacity coverage and methodology caveats"
                >
                  <CoverageBanner
                    coverage={data.coverage}
                    label={`${data.area} · Snapshot ${data.selected_year}`}
                  />
                  <div
                    className="banner banner-warn"
                    role="note"
                    style={{ marginTop: "10px", marginBottom: 0 }}
                  >
                    <strong>Methodology caveats:</strong>{" "}
                    {(data.methodology_caveats || []).join(" ")}
                  </div>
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
              aria-controls="capacity-filters-panel"
              onClick={() => {
                setFiltersOpen((open) => !open);
                setNoteOpen(false);
              }}
            >
              <span>Filters</span>
              <span className="filter-dropdown-summary">
                {area} · {selectedYear} · {focusFuel}
              </span>
              <span className="filter-dropdown-caret" aria-hidden="true">
                {filtersOpen ? "▴" : "▾"}
              </span>
            </button>

            {filtersOpen ? (
              <div
                id="capacity-filters-panel"
                className="filter-dropdown-panel"
                role="region"
                aria-label="Capacity filters"
              >
                <div className="filter-dropdown-grid">
                  <AreaSelect id="cap-area" value={area} onChange={setArea} filters={filters} />

                  <div className="control-group">
                    <label htmlFor="cap-snap">Snapshot year</label>
                    <select
                      id="cap-snap"
                      value={selectedYear}
                      onChange={(e) => setSelectedYear(Number(e.target.value))}
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="cap-focus">Focus fuel (trend)</label>
                    <select
                      id="cap-focus"
                      value={focusFuel}
                      onChange={(e) => setFocusFuel(e.target.value)}
                    >
                      {FUEL_ORDER.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="cap-start">From</label>
                    <select
                      id="cap-start"
                      value={startYear}
                      onChange={(e) => setStartYear(Number(e.target.value))}
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="control-group">
                    <label htmlFor="cap-end">To</label>
                    <select
                      id="cap-end"
                      value={endYear}
                      onChange={(e) => setEndYear(Number(e.target.value))}
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="filter-dropdown-footer" style={{ justifyContent: "flex-end" }}>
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

      {loading && !data ? <LoadingState message="Loading capacity data…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && !data ? <EmptyState /> : null}

      {data ? (
        <div className="ov-bento-layout">
          {/* Left Main Column */}
          <div className="ov-bento-main">
            {/* Row 1: 4 Click-to-Flip KPI Cards */}
            <div className="ov-kpi-row" aria-label="Capacity anomaly and missingness KPIs">
              <FlipKpiCard
                label="Impossible CF (>100%)"
                value={formatNumber(data.anomaly_counts.impossible_cf_rows, 0)}
                unit="rows"
                subCaption="Flagged in window"
                formula="cap ≥ 0.1 GW & gen / (cap × 8.76) > 1.0"
                explanation="Rough annual utilisation proxy exceeding 100% indicates registry timing, co-firing, or definition mismatches."
                flipped={Boolean(flippedCards.cf)}
                onToggle={() => toggleFlip("cf")}
              />
              <FlipKpiCard
                label="Gen with 0 GW cap"
                value={formatNumber(data.anomaly_counts.gen_with_zero_cap_rows, 0)}
                unit="rows"
                subCaption="Flagged in window"
                formula="gen > 0.05 TWh with cap = 0 GW"
                explanation="Meaningful generation reported with zero installed capacity — often multi-fuel or co-firing plants booked elsewhere."
                flipped={Boolean(flippedCards.zero)}
                onToggle={() => toggleFlip("zero")}
              />
              <FlipKpiCard
                label="2000–2024 missing"
                value={formatPct(data.missingness_summary.missing_pct_2000_2024, 1)}
                unit=""
                subCaption="Capacity cells blank"
                formula={`Pre-2000: ${formatPct(data.missingness_summary.missing_pct_pre_2000, 1)} missing`}
                explanation="Missing capacity cells are never filled with zero, preventing distorted utilisation proxy calculations."
                flipped={Boolean(flippedCards.missHist)}
                onToggle={() => toggleFlip("missHist")}
              />
              <FlipKpiCard
                label="Latest yr missing"
                value={formatPct(data.missingness_summary.missing_pct_2025, 1)}
                unit=""
                subCaption="Provisional reporting lag"
                formula="Annual capacity arrives after monthly generation"
                explanation="Higher missingness in the provisional year reflects partial annual reporting from national registries."
                flipped={Boolean(flippedCards.missLatest)}
                onToggle={() => toggleFlip("missLatest")}
              />
            </div>

            {/* Row 2: Two Side-by-Side Charts */}
            <div className="ov-mid-row ov-mid-row--charts">
              <div className="card ov-chart-card">
                <div className="chart-header">
                  <div>
                    <h3 className="card-title" style={{ marginBottom: "2px" }}>
                      {data.area} fuels — {data.selected_year} snapshot
                    </h3>
                    <p className="card-subtitle" style={{ marginBottom: 0 }}>
                      Capacity (GW) beside Generation (TWh).
                    </p>
                  </div>
                </div>
                <div className="chart-container ov-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.snapshot_by_fuel}
                      margin={{ top: 10, right: 16, bottom: 32, left: 6 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="source"
                        tick={{ fontSize: 10 }}
                        interval={0}
                        angle={-25}
                        textAnchor="end"
                      />
                      <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 2),
                          name,
                        ]}
                      />
                      <Legend verticalAlign="top" />
                      <Bar yAxisId="left" dataKey="capacity_gw" name="Capacity (GW)" fill="#0284c7" />
                      <Bar
                        yAxisId="right"
                        dataKey="generation_twh"
                        name="Generation (TWh)"
                        fill="#f97316"
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="card ov-chart-card">
                <div className="chart-header">
                  <div>
                    <h3 className="card-title" style={{ marginBottom: "2px" }}>
                      {data.area} — {focusFuel} trend
                    </h3>
                    <p className="card-subtitle" style={{ marginBottom: 0 }}>
                      Installed capacity (GW) vs generation (TWh), {startYear}–{endYear}.
                    </p>
                  </div>
                  <select
                    aria-label="Quick focus fuel selector"
                    className="ov-inline-select"
                    value={focusFuel}
                    onChange={(e) => setFocusFuel(e.target.value)}
                  >
                    {FUEL_ORDER.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="chart-container ov-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={focusSeries} margin={{ top: 10, right: 16, bottom: 8, left: 6 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 2),
                          name,
                        ]}
                      />
                      <Legend verticalAlign="top" />
                      <Line
                        yAxisId="left"
                        type="monotone"
                        dataKey="capacity_gw"
                        name="Capacity (GW)"
                        stroke="#0284c7"
                        strokeWidth={2.2}
                        dot={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="generation_twh"
                        name="Generation (TWh)"
                        stroke="#f97316"
                        strokeWidth={2.2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Row 3: Chart Explainer + Snapshot Table */}
            <div className="card ov-bottom-card">
              <div style={{ marginBottom: "12px" }}>
                <ChartExplainer
                  measures={`Installed capacity (GW) vs generation (TWh) and rough annual utilisation proxy for single fuels in ${data.area} (${data.selected_year}).`}
                  solves="Reveals registry mismatches such as Japan Bioenergy where capacity drops sharply while generation rises."
                  shows={`${data.anomaly_counts.impossible_cf_rows} impossible-CF rows and ${data.anomaly_counts.gen_with_zero_cap_rows} zero-capacity-with-generation rows exist in the selected window.`}
                  watchOuts="The ratio gen / (cap × 8.76) is strictly a rough annual utilisation proxy — NOT a verified capacity factor. Coal/gas report gross capacity while others report net; solar mixes AC and DC ratings."
                />
              </div>

              <h3 className="card-title">
                Single-fuel snapshot table ({data.selected_year}) — rough annual utilisation proxy
              </h3>
              <p className="card-subtitle">
                Proxy is displayed only for single fuels with capacity ≥ 0.1 GW. Rows exceeding 100%
                or reporting generation with 0 GW capacity are highlighted.
              </p>
              <AccessibleDataTable
                defaultExpanded
                caption={`${data.area} fuel capacity and rough annual utilisation proxy (${data.selected_year})`}
                rows={data.snapshot_by_fuel.map((row) => {
                  const fuelPts = (data.series || [])
                    .filter((pt) => pt.source === row.source && pt.generation_twh !== null && pt.generation_twh !== undefined)
                    .sort((a, b) => a.year - b.year)
                    .slice(-12)
                    .map((pt) => pt.generation_twh);
                  return {
                    ...row,
                    yearly_trend: fuelPts,
                    _rowKey: `${row.source}-${row.year}`,
                    _warning: row.flag_impossible_cf || row.flag_gen_with_zero_cap,
                  };
                })}
                columns={[
                  { key: "source", label: "Fuel" },
                  {
                    key: "capacity_gw",
                    label: "Capacity (GW)",
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "generation_twh",
                    label: "Generation (TWh)",
                    format: "number",
                    decimals: 3,
                    align: "right",
                  },
                  {
                    key: "yearly_trend",
                    label: "Yearly Trend",
                    format: "sparkline",
                    align: "right",
                  },
                  {
                    key: "utilisation_proxy_derived",
                    label: "Rough utilisation proxy",
                    align: "right",
                    render: (val) =>
                      val === null || val === undefined ? "—" : `${formatNumber(val * 100, 1)}%`,
                  },
                  {
                    key: "warning_message",
                    label: "Flags & warnings",
                    render: (val, row) => {
                      if (row.flag_impossible_cf) {
                        return <span className="badge badge-danger">&gt;100% proxy</span>;
                      }
                      if (row.flag_gen_with_zero_cap) {
                        return <span className="badge badge-warn">0 GW w/ gen</span>;
                      }
                      return val || "—";
                    },
                  },
                ]}
              />
            </div>
          </div>

          {/* Right Telemetry Rail */}
          <aside className="ov-bento-rail" aria-label="Capacity balance and caveats">
            <button
              type="button"
              className={`ov-flip-btn ov-flip-btn--balance${flippedCards.balance ? " is-flipped" : ""}`}
              aria-pressed={Boolean(flippedCards.balance)}
              aria-label={`Snapshot capacity and generation. ${flippedCards.balance ? "Click to show totals." : "Click for explanation."}`}
              onClick={() => toggleFlip("balance")}
            >
              <span className="ov-flip-inner">
                <span
                  className="ov-flip-face ov-flip-front ov-balance-card"
                  aria-hidden={Boolean(flippedCards.balance)}
                >
                  <span className="ov-rail-head">
                    <span className="ov-kpi-label">Snapshot fuel capacity</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <span className="badge badge-accent num">
                        {data.area} · {data.selected_year}
                      </span>
                      <span className="ov-flip-hint" aria-hidden="true">
                        ⓘ
                      </span>
                    </span>
                  </span>
                  <span className="ov-balance-val-row">
                    <strong className="ov-balance-val num">
                      {formatNumber(snapSummary.totalCapGw, 1)}
                    </strong>
                    <span className="ov-balance-unit">GW</span>
                  </span>
                  <span className="ov-kpi-subcaption">
                    Sum of reported single-fuel capacities
                  </span>

                  <span className="ov-balance-divider" />

                  <span className="ov-sub-metric">
                    <span className="ov-kpi-label">Snapshot generation</span>
                    <span className="ov-kpi-val-row" style={{ marginTop: "4px" }}>
                      <strong className="ov-sub-val num">
                        {formatNumber(snapSummary.totalGenTwh, 1)}
                      </strong>
                      <span className="ov-kpi-unit">TWh</span>
                    </span>
                  </span>
                </span>

                <span
                  className="ov-flip-face ov-flip-back ov-balance-back"
                  aria-hidden={!flippedCards.balance}
                >
                  <span className="ov-kpi-top">
                    <span className="ov-kpi-label" style={{ color: "#38bdf8" }}>
                      Rough annual utilisation proxy
                    </span>
                    <span className="ov-flip-hint" aria-hidden="true">
                      ↺ Back
                    </span>
                  </span>
                  <span className="ov-flip-formula">gen / (cap × 8.76)</span>
                  <span className="ov-flip-explain">
                    Strictly a rough annual utilisation proxy — NOT a verified capacity factor.
                    Shown only for single fuels with capacity ≥ 0.1 GW.
                  </span>
                  <span className="ov-flip-explain" style={{ marginTop: "4px" }}>
                    Coal and gas report gross capacity while other sources report net; solar mixes
                    AC and DC ratings.
                  </span>
                </span>
              </span>
            </button>

            <div className="card ov-leaders-card" aria-label="Fuel snapshot ranking">
              <div className="ov-rail-head">
                <h3 className="card-title" style={{ margin: 0 }}>
                  Fuel snapshot
                </h3>
                <span className="badge badge-muted num">{data.selected_year}</span>
              </div>

              {snapSummary.totalCapGw > 0 ? (
                <div className="ov-mix-bar-wrap" aria-hidden="true">
                  <div className="ov-mix-bar">
                    {snapSummary.sortedByCap
                      .filter((r) => (r.capacity_gw ?? 0) > 0)
                      .map((r) => (
                        <span
                          key={r.source}
                          className="ov-mix-seg"
                          style={{
                            width: `${((r.capacity_gw ?? 0) / snapSummary.totalCapGw) * 100}%`,
                            background: SOURCE_COLORS[r.source] || "#64707d",
                          }}
                        />
                      ))}
                  </div>
                </div>
              ) : null}

              <ul className="ov-leader-list ov-leader-list--scroll">
                {snapSummary.sortedByCap.map((row) => (
                  <li key={row.source} className="ov-leader-item">
                    <div className="ov-leader-name">
                      <span
                        className="swatch"
                        style={{ background: SOURCE_COLORS[row.source] || "#64707d" }}
                      />
                      <div>
                        <strong>{row.source}</strong>
                        <span className="ov-leader-sub num">
                          {row.utilisation_proxy_derived !== null &&
                          row.utilisation_proxy_derived !== undefined
                            ? `Proxy ${formatNumber(row.utilisation_proxy_derived * 100, 1)}%`
                            : "Proxy —"}
                        </span>
                      </div>
                    </div>
                    <span className="ov-leader-val num">
                      {formatNumber(row.capacity_gw, 1)}{" "}
                      <span className="ov-leader-unit">GW</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card ov-notes-card">
              <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Methodology caveats
                </h3>
                <span className="badge badge-muted">
                  {(data.methodology_caveats || []).length} notes
                </span>
              </div>
              <div className="ov-note-list">
                {(data.methodology_caveats || []).map((caveat, idx) => (
                  <article key={idx} className="ov-note-item">
                    <p>{caveat}</p>
                  </article>
                ))}
              </div>
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
