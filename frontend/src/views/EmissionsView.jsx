import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchTimeseries } from "../api/client";
import { formatNumber, formatSigned, FUEL_ORDER, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import { DeltaPill, FlipKpiCard } from "../components/BentoPrimitives";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

export default function EmissionsView({ filters }) {
  const [area, setArea] = useState("World");
  const [startYear, setStartYear] = useState(2000);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [subView, setSubView] = useState("total");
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
      fetchTimeseries(
        {
          mode: "emissions",
          areas: area,
          sources: subView === "total" ? ["Total generation"] : FUEL_ORDER,
          start_year: startYear,
          end_year: endYear,
          metric: "emissions_mtco2e",
          stacked: subView === "fuels",
        },
        signal
      ),
    [area, startYear, endYear, subView]
  );

  const summary = useMemo(() => {
    const pts = data?.points || [];
    if (pts.length === 0) return null;
    const latestPt = pts[pts.length - 1];
    const prevPt = pts.length > 1 ? pts[pts.length - 2] : null;
    const firstPt = pts[0];

    const numOrNull = (pt, key) =>
      pt && pt[key] !== null && pt[key] !== undefined ? Number(pt[key]) : null;
    const diff = (a, b) => (a !== null && b !== null ? a - b : null);

    if (subView === "total") {
      const emCur = numOrNull(latestPt, "emissions_mtco2e");
      const emPrev = numOrNull(prevPt, "emissions_mtco2e");
      const emFirst = numOrNull(firstPt, "emissions_mtco2e");
      const genCur = numOrNull(latestPt, "generation_twh");
      const genPrev = numOrNull(prevPt, "generation_twh");
      const genFirst = numOrNull(firstPt, "generation_twh");
      const intCur = numOrNull(latestPt, "emissions_intensity_gco2e_per_kwh");
      const intPrev = numOrNull(prevPt, "emissions_intensity_gco2e_per_kwh");
      const intFirst = numOrNull(firstPt, "emissions_intensity_gco2e_per_kwh");
      return {
        latestPt,
        firstPt,
        emCur,
        emDelta: diff(emCur, emPrev),
        emFirst,
        emShift: diff(emCur, emFirst),
        genCur,
        genDelta: diff(genCur, genPrev),
        genFirst,
        genShift: diff(genCur, genFirst),
        intCur,
        intDelta: diff(intCur, intPrev),
        intFirst,
        intShift: diff(intCur, intFirst),
      };
    }

    const sortedFuels = (data?.sources || [])
      .map((src) => {
        const val = numOrNull(latestPt, src);
        const prev = numOrNull(prevPt, src);
        const first = numOrNull(firstPt, src);
        return { src, val, delta: diff(val, prev), shift: diff(val, first) };
      })
      .sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));
    const totalEm = sortedFuels.reduce((acc, f) => acc + (f.val ?? 0), 0);
    const prevTotalEm = prevPt
      ? (data?.sources || []).reduce((acc, src) => acc + (numOrNull(prevPt, src) ?? 0), 0)
      : null;

    return {
      latestPt,
      firstPt,
      sortedFuels,
      totalEm,
      totalEmDelta: diff(totalEm, prevTotalEm),
    };
  }, [data, subView]);

  const kpiCards = useMemo(() => {
    if (!summary) return [];
    if (subView === "total") {
      return [
        {
          id: "em-intensity",
          label: "Emissions intensity",
          value: formatNumber(summary.intCur, 0),
          unit: "gCO2e/kWh",
          delta: summary.intDelta,
          deltaUnit: "g",
          deltaLabel: "YoY",
          formula: "sum(emissions) / sum(generation) × 1000",
          explanation:
            "Modelled greenhouse gas intensity per unit of electricity generated; blank when total generation is zero.",
        },
        {
          id: "em-shift",
          label: "Emissions shift",
          value: formatSigned(summary.emShift, 1),
          unit: "MtCO2e",
          subCaption: `${summary.firstPt.year}→${summary.latestPt.year}`,
          formula: `${formatNumber(summary.emFirst, 1)} → ${formatNumber(summary.emCur, 1)} MtCO2e`,
          explanation:
            "Net change in modelled lifecycle power-sector emissions across the selected year window.",
        },
        {
          id: "em-gen-shift",
          label: "Generation shift",
          value: formatSigned(summary.genShift, 1),
          unit: "TWh",
          subCaption: `${summary.firstPt.year}→${summary.latestPt.year}`,
          formula: `${formatNumber(summary.genFirst, 1)} → ${formatNumber(summary.genCur, 1)} TWh`,
          explanation:
            "Net change in domestic electricity generation over the same period for decoupling comparison.",
        },
        {
          id: "em-int-shift",
          label: "Intensity shift",
          value: formatSigned(summary.intShift, 0),
          unit: "gCO2e/kWh",
          subCaption: `${summary.firstPt.year}→${summary.latestPt.year}`,
          formula: `${formatNumber(summary.intFirst, 0)} → ${formatNumber(summary.intCur, 0)} gCO2e/kWh`,
          explanation:
            "Negative shift means less modelled GHG per kWh generated, though total MtCO2e can still rise if demand outpaces it.",
        },
      ];
    }

    return summary.sortedFuels.slice(0, 4).map((f) => ({
      id: `em-fuel-${f.src}`,
      label: f.src,
      value: formatNumber(f.val, 1),
      unit: "MtCO2e",
      delta: f.delta,
      deltaUnit: "Mt",
      deltaLabel: "YoY",
      formula: `${f.src} lifecycle emissions (${summary.latestPt.year})`,
      explanation:
        "Modelled lifecycle GHG estimate from Ember — not a direct stack measurement. Bioenergy factors may be understated.",
    }));
  }, [summary, subView]);

  return (
    <section aria-labelledby="emissions-heading">
      <div className="view-header view-header--with-action">
        <h2 id="emissions-heading" className="view-title">
          Emissions Explorer
        </h2>

        <div className="view-header-actions">
          {data?.coverage ? (
            <div className="filter-dropdown-wrap" ref={noteMenuRef}>
              <button
                type="button"
                className="filter-dropdown-btn note-dropdown-btn"
                aria-expanded={noteOpen}
                aria-controls="emissions-note-panel"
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
                  id="emissions-note-panel"
                  className="filter-dropdown-panel note-dropdown-panel"
                  role="region"
                  aria-label="Emissions coverage and lifecycle caveats"
                >
                  <CoverageBanner coverage={data.coverage} label={`${area} · Emissions`} />
                  <div
                    className="banner banner-info"
                    role="note"
                    style={{ marginTop: "10px", marginBottom: 0 }}
                  >
                    <strong>Lifecycle basis &amp; caveats:</strong> Ember&apos;s emissions figures
                    are modelled lifecycle estimates (not direct stack measurements), so wind and
                    solar show non-zero values. Bioenergy factors are flagged by Ember as likely
                    understated, gas uses 2017 factors with a 100-year methane GWP of 21, and CHP is
                    accounted for in gas but not coal. Group intensity always uses{" "}
                    <code>sum(emissions) / sum(generation) × 1000</code>. Co-movement with generation
                    does not prove causation.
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
              aria-controls="emissions-filters-panel"
              onClick={() => {
                setFiltersOpen((open) => !open);
                setNoteOpen(false);
              }}
            >
              <span>Filters</span>
              <span className="filter-dropdown-summary">
                {area} · {startYear}–{endYear}
              </span>
              <span className="filter-dropdown-caret" aria-hidden="true">
                {filtersOpen ? "▴" : "▾"}
              </span>
            </button>

            {filtersOpen ? (
              <div
                id="emissions-filters-panel"
                className="filter-dropdown-panel"
                role="region"
                aria-label="Emissions filters"
              >
                <div className="filter-dropdown-grid">
                  <AreaSelect id="em-area" value={area} onChange={setArea} filters={filters} />

                  <div className="control-group" style={{ gridColumn: "1 / -1" }}>
                    <span className="control-label">View</span>
                    <div className="segmented" role="group" aria-label="Emissions view mode">
                      <button
                        type="button"
                        aria-pressed={subView === "total"}
                        onClick={() => setSubView("total")}
                      >
                        Total &amp; intensity vs generation
                      </button>
                      <button
                        type="button"
                        aria-pressed={subView === "fuels"}
                        onClick={() => setSubView("fuels")}
                      >
                        Fuel breakdown
                      </button>
                    </div>
                  </div>

                  <div className="control-group">
                    <label htmlFor="em-start">From</label>
                    <select
                      id="em-start"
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
                    <label htmlFor="em-end">To</label>
                    <select
                      id="em-end"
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

      {loading && !data ? <LoadingState message="Loading emissions data…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && data && data.points.length === 0 ? <EmptyState /> : null}

      {data && data.points.length > 0 && summary ? (
        <div className="ov-bento-layout">
          {/* Left Main Column */}
          <div className="ov-bento-main">
            {/* Row 1: 4 Click-to-Flip KPI Cards */}
            <div className="ov-kpi-row" aria-label="Primary emissions KPIs">
              {kpiCards.map((card) => (
                <FlipKpiCard
                  key={card.id}
                  label={card.label}
                  value={card.value}
                  unit={card.unit}
                  delta={card.delta}
                  deltaUnit={card.deltaUnit}
                  deltaLabel={card.deltaLabel}
                  subCaption={card.subCaption}
                  formula={card.formula}
                  explanation={card.explanation}
                  flipped={Boolean(flippedCards[card.id])}
                  onToggle={() => toggleFlip(card.id)}
                />
              ))}
            </div>

            {/* Row 2: Charts */}
            {subView === "total" ? (
              <div className="ov-mid-row ov-mid-row--charts">
                <div className="card ov-chart-card">
                  <div className="chart-header">
                    <div>
                      <h3 className="card-title" style={{ marginBottom: "2px" }}>
                        Emissions (MtCO2e) vs generation (TWh)
                      </h3>
                      <p className="card-subtitle" style={{ marginBottom: 0 }}>
                        Dual-axis descriptive comparison — not causal proof.
                      </p>
                    </div>
                    <div className="segmented" role="group" aria-label="Quick emissions view toggle">
                      <button
                        type="button"
                        aria-pressed={subView === "total"}
                        onClick={() => setSubView("total")}
                      >
                        Total
                      </button>
                      <button
                        type="button"
                        aria-pressed={subView === "fuels"}
                        onClick={() => setSubView("fuels")}
                      >
                        Fuels
                      </button>
                    </div>
                  </div>
                  <div className="chart-container ov-chart-box">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 6 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                        <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined ? "—" : formatNumber(val, 1),
                            name,
                          ]}
                        />
                        <Legend />
                        <Line
                          yAxisId="left"
                          type="monotone"
                          dataKey="emissions_mtco2e"
                          name="Emissions (MtCO2e)"
                          stroke="#fb923c"
                          strokeWidth={2.2}
                          dot={false}
                        />
                        <Line
                          yAxisId="right"
                          type="monotone"
                          dataKey="generation_twh"
                          name="Generation (TWh)"
                          stroke="#38bdf8"
                          strokeWidth={2.2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="card ov-chart-card">
                  <div className="chart-header">
                    <div>
                      <h3 className="card-title" style={{ marginBottom: "2px" }}>
                        Emissions intensity (gCO2e/kWh)
                      </h3>
                      <p className="card-subtitle" style={{ marginBottom: 0 }}>
                        Blank when total generation is zero or missing.
                      </p>
                    </div>
                  </div>
                  <div className="chart-container ov-chart-box">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 6 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val) => [
                            val === null || val === undefined
                              ? "—"
                              : `${formatNumber(val, 0)} gCO2e/kWh`,
                            "Intensity",
                          ]}
                        />
                        <Line
                          type="monotone"
                          dataKey="emissions_intensity_gco2e_per_kwh"
                          name="Intensity (gCO2e/kWh)"
                          stroke="#38bdf8"
                          strokeWidth={2.3}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            ) : (
              <div className="ov-mid-row">
                <aside className="card ov-leaders-card" aria-label="Fuel emissions breakdown">
                  <div className="ov-rail-head">
                    <h3 className="card-title" style={{ margin: 0 }}>
                      Fuel emissions
                    </h3>
                    <span className="badge badge-muted num">{summary.latestPt.year}</span>
                  </div>

                  {summary.totalEm > 0 ? (
                    <div className="ov-mix-bar-wrap" aria-hidden="true">
                      <div className="ov-mix-bar">
                        {summary.sortedFuels
                          .filter((f) => (f.val ?? 0) > 0)
                          .map((f) => (
                            <span
                              key={f.src}
                              className="ov-mix-seg"
                              style={{
                                width: `${((f.val ?? 0) / summary.totalEm) * 100}%`,
                                background: SOURCE_COLORS[f.src] || "#64707d",
                              }}
                            />
                          ))}
                      </div>
                    </div>
                  ) : null}

                  <ul className="ov-leader-list ov-leader-list--scroll">
                    {summary.sortedFuels.map((f) => (
                      <li key={f.src} className="ov-leader-item">
                        <div className="ov-leader-name">
                          <span
                            className="swatch"
                            style={{ background: SOURCE_COLORS[f.src] || "#64707d" }}
                          />
                          <strong>{f.src}</strong>
                        </div>
                        <span className="ov-leader-val num">
                          {formatNumber(f.val, 1)} <span className="ov-leader-unit">Mt</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </aside>

                <div className="card ov-chart-card">
                  <div className="chart-header">
                    <div>
                      <h3 className="card-title" style={{ marginBottom: "2px" }}>
                        {area} — lifecycle emissions by fuel (MtCO2e)
                      </h3>
                      <p className="card-subtitle" style={{ marginBottom: 0 }}>
                        {data.level_label}
                      </p>
                    </div>
                    <div className="segmented" role="group" aria-label="Quick emissions view toggle">
                      <button
                        type="button"
                        aria-pressed={subView === "total"}
                        onClick={() => setSubView("total")}
                      >
                        Total
                      </button>
                      <button
                        type="button"
                        aria-pressed={subView === "fuels"}
                        onClick={() => setSubView("fuels")}
                      >
                        Fuels
                      </button>
                    </div>
                  </div>
                  <div className="chart-container ov-chart-box">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 8 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined
                              ? "—"
                              : `${formatNumber(val, 2)} MtCO2e`,
                            name,
                          ]}
                        />
                        <Legend />
                        {data.sources.map((src) => (
                          <Area
                            key={src}
                            type="monotone"
                            dataKey={src}
                            stackId="em"
                            stroke={SOURCE_COLORS[src] || "#64707d"}
                            fill={SOURCE_COLORS[src] || "#64707d"}
                            fillOpacity={0.85}
                          />
                        ))}
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {/* Row 3: Chart Explainer + Underlying Table */}
            <div className="card ov-bottom-card">
              <div style={{ marginBottom: "10px" }}>
                {subView === "total" ? (
                  <ChartExplainer
                    measures={`Modelled lifecycle power-sector emissions (MtCO2e), Total generation (TWh), and intensity (gCO2e/kWh) for ${area}.`}
                    solves="Tests descriptively whether electricity growth and emissions are moving together or flattening apart (decoupling check)."
                    shows={`Covers ${data.points.length} years from ${startYear} to ${endYear} on the Total generation row.`}
                    watchOuts="Co-movement on dual axes does not prove causation. Group intensity is always sum(emissions) / sum(generation) × 1000 — never averaged."
                  />
                ) : (
                  <ChartExplainer
                    measures={`Lifecycle emissions (MtCO2e) broken down across all 9 mutually exclusive fuels in ${area}.`}
                    solves="Pinpoints which fuels contribute the largest share of modelled power-sector greenhouse gases."
                    shows={`Stacks ${data.sources.length} non-overlapping fuels across ${startYear}–${endYear}.`}
                    watchOuts="Wind and solar show non-zero lifecycle emissions; Ember notes its bioenergy emission factor is likely a significant underestimate."
                  />
                )}
              </div>

              <h3 className="card-title">Underlying emissions data</h3>
              <AccessibleDataTable
                defaultExpanded
                caption={`${area} emissions series (${startYear}–${endYear})`}
                rows={[...data.points].reverse()}
                columns={
                  subView === "total"
                    ? [
                        { key: "year", label: "Year" },
                        {
                          key: "generation_twh",
                          label: "Generation (TWh)",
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
                      ]
                    : [
                        { key: "year", label: "Year" },
                        ...data.sources.map((s) => ({
                          key: s,
                          label: s,
                          format: "number",
                          decimals: 2,
                          align: "right",
                        })),
                      ]
                }
              />
            </div>
          </div>

          {/* Right Telemetry Rail */}
          <aside className="ov-bento-rail" aria-label="Emissions balance and lifecycle caveats">
            <button
              type="button"
              className={`ov-flip-btn ov-flip-btn--balance${flippedCards.balance ? " is-flipped" : ""}`}
              aria-pressed={Boolean(flippedCards.balance)}
              aria-label={`Modelled emissions balance. ${flippedCards.balance ? "Click to show metrics." : "Click for explanation."}`}
              onClick={() => toggleFlip("balance")}
            >
              <span className="ov-flip-inner">
                <span
                  className="ov-flip-face ov-flip-front ov-balance-card"
                  aria-hidden={Boolean(flippedCards.balance)}
                >
                  <span className="ov-rail-head">
                    <span className="ov-kpi-label">Modelled emissions</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                      <span className="badge badge-accent num">
                        {area} · {summary.latestPt.year}
                      </span>
                      <span className="ov-flip-hint" aria-hidden="true">
                        ⓘ
                      </span>
                    </span>
                  </span>
                  <span className="ov-balance-val-row">
                    <strong className="ov-balance-val num">
                      {subView === "total"
                        ? formatNumber(summary.emCur, 1)
                        : formatNumber(summary.totalEm, 1)}
                    </strong>
                    <span className="ov-balance-unit">MtCO2e</span>
                  </span>
                  <DeltaPill
                    value={subView === "total" ? summary.emDelta : summary.totalEmDelta}
                    unit="MtCO2e"
                  />

                  <span className="ov-balance-divider" />

                  <span className="ov-sub-metric">
                    <span className="ov-kpi-label">
                      {subView === "total" ? "Total generation" : "Leading fuel"}
                    </span>
                    <span className="ov-kpi-val-row" style={{ marginTop: "4px", marginBottom: "5px" }}>
                      <strong className="ov-sub-val num">
                        {subView === "total"
                          ? formatNumber(summary.genCur, 1)
                          : formatNumber(summary.sortedFuels[0]?.val, 1)}
                      </strong>
                      <span className="ov-kpi-unit">
                        {subView === "total" ? "TWh" : `Mt (${summary.sortedFuels[0]?.src})`}
                      </span>
                    </span>
                    {subView === "total" ? (
                      <DeltaPill value={summary.genDelta} unit="TWh" />
                    ) : null}
                  </span>
                </span>

                <span
                  className="ov-flip-face ov-flip-back ov-balance-back"
                  aria-hidden={!flippedCards.balance}
                >
                  <span className="ov-kpi-top">
                    <span className="ov-kpi-label" style={{ color: "#38bdf8" }}>
                      Lifecycle emissions basis
                    </span>
                    <span className="ov-flip-hint" aria-hidden="true">
                      ↺ Back
                    </span>
                  </span>
                  <span className="ov-flip-formula">
                    Modelled lifecycle estimates — not direct stack measurements.
                  </span>
                  <span className="ov-flip-explain">
                    Wind and solar carry non-zero lifecycle values. Gas factors are fixed to 2017
                    with a 100-year methane GWP of 21, and CHP is treated asymmetrically vs coal.
                  </span>
                  <span className="ov-flip-explain" style={{ marginTop: "4px" }}>
                    Ember flags its bioenergy emission factor as likely understated.
                  </span>
                </span>
              </span>
            </button>

            <div className="card ov-notes-card">
              <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Lifecycle caveats
                </h3>
                <span className="badge badge-muted">3 notes</span>
              </div>
              <div className="ov-note-list">
                <article className="ov-note-item">
                  <h4>Lifecycle vs stack basis</h4>
                  <p>
                    Values are modelled lifecycle estimates, so wind and solar are non-zero.
                  </p>
                </article>
                <article className="ov-note-item">
                  <h4>Methodology assumptions</h4>
                  <p>
                    Gas uses 2017 factors (methane 100-yr GWP 21); CHP is accounted for in gas but
                    not coal; bioenergy factors are likely understated.
                  </p>
                </article>
                <article className="ov-note-item">
                  <h4>Intensity &amp; causation</h4>
                  <p>
                    Group intensity always uses sum(emissions) / sum(generation) × 1000. Co-movement
                    does not prove causation.
                  </p>
                </article>
              </div>
            </div>

            <div className="card ov-panel-card">
              <div className="ov-rail-head" style={{ marginBottom: "4px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Window comparison
                </h3>
                <span className="badge badge-info num">
                  {summary.firstPt.year}→{summary.latestPt.year}
                </span>
              </div>
              <p className="ov-panel-sub">{data.points.length} annual observations</p>

              <dl className="ov-panel-list">
                {subView === "total" ? (
                  <>
                    <div className="ov-panel-row">
                      <dt>
                        Emissions
                        <span className="ov-leader-sub num">
                          {formatNumber(summary.emFirst, 1)} → {formatNumber(summary.emCur, 1)}
                        </span>
                      </dt>
                      <dd className="num">{formatSigned(summary.emShift, 1)} MtCO2e</dd>
                    </div>
                    <div className="ov-panel-row">
                      <dt>
                        Generation
                        <span className="ov-leader-sub num">
                          {formatNumber(summary.genFirst, 1)} → {formatNumber(summary.genCur, 1)}
                        </span>
                      </dt>
                      <dd className="num">{formatSigned(summary.genShift, 1)} TWh</dd>
                    </div>
                    <div className="ov-panel-row">
                      <dt>Intensity</dt>
                      <dd className="num">
                        {formatNumber(summary.intFirst, 0)} → {formatNumber(summary.intCur, 0)}{" "}
                        gCO2e/kWh
                      </dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="ov-panel-row">
                      <dt>Fuels stacked</dt>
                      <dd className="num">{data.sources.length}</dd>
                    </div>
                    <div className="ov-panel-row">
                      <dt>Total ({summary.latestPt.year})</dt>
                      <dd className="num">{formatNumber(summary.totalEm, 1)} MtCO2e</dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
