import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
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
import { fetchTimeseries } from "../api/client";
import { formatNumber, formatSigned, FUEL_ORDER, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import { DeltaPill, FlipKpiCard } from "../components/BentoPrimitives";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const ALL_SOURCE_OPTIONS = [
  ...FUEL_ORDER,
  "Fossil",
  "Clean",
  "Renewables",
  "Wind and solar",
  "Hydro, bioenergy and other renewables",
  "Total generation",
  "Net imports",
  "Demand",
];

const SOURCE_EXPLANATIONS = {
  Coal: "Single fuel row covering coal-fired power generation; mutually exclusive with the other 8 fuels.",
  Gas: "Single fuel row covering natural gas generation; mutually exclusive with the other 8 fuels.",
  "Other fossil": "Single fuel row for oil and other non-coal, non-gas fossil electricity.",
  Nuclear: "Single fuel row for nuclear generation; included in Clean but excluded from Renewables.",
  Hydro: "Single fuel row for hydroelectric generation; part of both Renewables and Clean.",
  Wind: "Single fuel row for onshore and offshore wind generation; part of Renewables and Clean.",
  Solar: "Single fuel row for solar PV and thermal generation; part of Renewables and Clean.",
  Bioenergy: "Single fuel row for bioenergy electricity; included inside Ember's Clean and Renewables totals.",
  "Other renewables": "Single fuel row for geothermal, tidal, wave, and other renewables.",
  Fossil: "Subtotal row equal to Coal + Gas + Other fossil. Never stacked beside individual fuels.",
  Clean: "Subtotal row equal to Renewables + Nuclear (includes Bioenergy).",
  Renewables: "Subtotal row equal to Hydro + Wind + Solar + Bioenergy + Other renewables.",
  "Wind and solar": "Subtotal row equal to Wind + Solar. Overlaps with Clean and Renewables.",
  "Hydro, bioenergy and other renewables": "Subtotal row equal to Hydro + Bioenergy + Other renewables.",
  "Total generation": "Sum of all 9 mutually exclusive fuel rows (reported directly by Ember).",
  "Net imports": "Cross-border trade balance (imports minus exports). Negative indicates a net exporter.",
  Demand: "Total generation plus Net imports; never stacked with generation sources.",
};

export default function MixExplorerView({ filters }) {
  const [area, setArea] = useState("World");
  const [mode, setMode] = useState("mix_fuels");
  const [metric, setMetric] = useState("generation_twh");
  const [chartType, setChartType] = useState("area");
  const [startYear, setStartYear] = useState(2000);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [customSources, setCustomSources] = useState(["Coal", "Gas", "Wind", "Solar"]);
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

  const toggleSource = (src) => {
    setCustomSources((prev) =>
      prev.includes(src) ? (prev.length > 1 ? prev.filter((s) => s !== src) : prev) : [...prev, src]
    );
  };

  const { data, loading, error, refetch } = useApiQuery(
    (signal) =>
      fetchTimeseries(
        {
          mode,
          areas: area,
          sources: mode === "sources" ? customSources : undefined,
          start_year: startYear,
          end_year: endYear,
          metric,
          stacked: false,
        },
        signal
      ),
    [area, mode, metric, startYear, endYear, customSources.join(",")]
  );

  const unitLabel = data?.units?.[metric] || (metric === "generation_twh" ? "TWh" : "%");
  const deltaUnitLabel = metric === "share_of_generation_pct" ? "pp" : "TWh";
  const canStack = Boolean(data?.stackable);
  const effectiveChartType = canStack ? chartType : "line";

  const summary = useMemo(() => {
    const pts = data?.points || [];
    const srcs = data?.sources || [];
    if (pts.length === 0 || srcs.length === 0) return null;

    const latestPt = pts[pts.length - 1];
    const prevPt = pts.length > 1 ? pts[pts.length - 2] : null;
    const firstPt = pts[0];

    const sortedSources = [...srcs]
      .map((src) => {
        const val =
          latestPt[src] === null || latestPt[src] === undefined ? null : Number(latestPt[src]);
        const prev =
          prevPt && prevPt[src] !== null && prevPt[src] !== undefined ? Number(prevPt[src]) : null;
        const first =
          firstPt && firstPt[src] !== null && firstPt[src] !== undefined
            ? Number(firstPt[src])
            : null;
        return {
          src,
          val,
          delta: val !== null && prev !== null ? val - prev : null,
          windowDelta: val !== null && first !== null ? val - first : null,
        };
      })
      .sort((a, b) => (b.val ?? -Infinity) - (a.val ?? -Infinity));

    const stackTotal = canStack
      ? sortedSources.reduce((acc, item) => acc + (item.val ?? 0), 0)
      : null;
    const prevStackTotal =
      canStack && prevPt
        ? srcs.reduce(
            (acc, src) => acc + (prevPt[src] !== null && prevPt[src] !== undefined ? Number(prevPt[src]) : 0),
            0
          )
        : null;

    const biggestMover = [...sortedSources]
      .filter((item) => item.windowDelta !== null)
      .sort((a, b) => Math.abs(b.windowDelta) - Math.abs(a.windowDelta))[0];

    return {
      latestPt,
      prevPt,
      firstPt,
      sortedSources,
      stackTotal,
      stackDelta:
        stackTotal !== null && prevStackTotal !== null ? stackTotal - prevStackTotal : null,
      biggestMover: biggestMover || null,
    };
  }, [data, canStack]);

  const kpiCards = useMemo(() => {
    if (!summary || !data) return [];
    const items = summary.sortedSources.slice(0, 4).map((item) => ({
      id: `src-${item.src}`,
      label: item.src,
      value: formatNumber(item.val, 1),
      unit: unitLabel,
      delta: item.delta,
      deltaUnit: deltaUnitLabel,
      deltaLabel: "YoY",
      formula: `${item.src} (${summary.latestPt.year})`,
      explanation:
        SOURCE_EXPLANATIONS[item.src] ||
        "Reported directly from Ember's yearly electricity dataset.",
    }));

    if (items.length < 4) {
      items.push({
        id: "mix-series-count",
        label: "Series shown",
        value: String(data.sources.length),
        unit: "series",
        subCaption: canStack ? "Safe to stack" : "Unstacked mode",
        formula: data.level_label,
        explanation: canStack
          ? "Selected categories are mutually exclusive and add up cleanly without double counting."
          : "Selected categories overlap or include trade/demand, so they remain unstacked.",
      });
    }
    if (items.length < 4 && summary.biggestMover) {
      items.push({
        id: "mix-biggest-mover",
        label: "Largest shift",
        value: formatSigned(summary.biggestMover.windowDelta, 1),
        unit: deltaUnitLabel,
        subCaption: `${summary.biggestMover.src} (${summary.firstPt.year}→${summary.latestPt.year})`,
        formula: `${summary.biggestMover.src}: ${summary.firstPt.year} → ${summary.latestPt.year}`,
        explanation:
          "Largest absolute change across the displayed series between the start and end years.",
      });
    }
    return items.slice(0, 4);
  }, [summary, data, unitLabel, deltaUnitLabel, canStack]);

  return (
    <section aria-labelledby="mix-heading">
      <div className="view-header view-header--with-action">
        <h2 id="mix-heading" className="view-title">
          Electricity Mix Explorer
        </h2>

        <div className="view-header-actions">
          {data?.coverage ? (
            <div className="filter-dropdown-wrap" ref={noteMenuRef}>
              <button
                type="button"
                className="filter-dropdown-btn note-dropdown-btn"
                aria-expanded={noteOpen}
                aria-controls="mix-note-panel"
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
                  id="mix-note-panel"
                  className="filter-dropdown-panel note-dropdown-panel"
                  role="region"
                  aria-label="Electricity mix coverage and notes"
                >
                  <CoverageBanner coverage={data.coverage} label={`${area} · ${mode}`} />
                  {data.notes && data.notes.length > 0 ? (
                    <div
                      className="banner banner-info"
                      role="note"
                      style={{ marginTop: "10px", marginBottom: 0 }}
                    >
                      {data.notes.join(" ")}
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
              aria-controls="mix-filters-panel"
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
                id="mix-filters-panel"
                className="filter-dropdown-panel"
                role="region"
                aria-label="Electricity mix filters"
              >
                <div className="filter-dropdown-grid">
                  <AreaSelect id="mix-area" value={area} onChange={setArea} filters={filters} />

                  <div className="control-group" style={{ gridColumn: "1 / -1" }}>
                    <label htmlFor="mix-mode">Hierarchy level</label>
                    <select id="mix-mode" value={mode} onChange={(e) => setMode(e.target.value)}>
                      <option value="mix_fuels">9 mutually exclusive fuels</option>
                      <option value="mix_fossil_clean">Fossil + Clean subtotal</option>
                      <option value="sources">Custom sources (unstacked if overlapping)</option>
                    </select>
                  </div>

                  <div className="control-group">
                    <span className="control-label">Metric</span>
                    <div className="segmented" role="group" aria-label="Metric toggle">
                      <button
                        type="button"
                        aria-pressed={metric === "generation_twh"}
                        onClick={() => setMetric("generation_twh")}
                      >
                        TWh
                      </button>
                      <button
                        type="button"
                        aria-pressed={metric === "share_of_generation_pct"}
                        onClick={() => setMetric("share_of_generation_pct")}
                      >
                        Share (%)
                      </button>
                    </div>
                  </div>

                  <div className="control-group">
                    <span className="control-label">Chart</span>
                    <div className="segmented" role="group" aria-label="Chart type toggle">
                      <button
                        type="button"
                        aria-pressed={chartType === "area"}
                        onClick={() => setChartType("area")}
                        disabled={!canStack && Boolean(data)}
                      >
                        Area
                      </button>
                      <button
                        type="button"
                        aria-pressed={chartType === "bar"}
                        onClick={() => setChartType("bar")}
                        disabled={!canStack && Boolean(data)}
                      >
                        Bar
                      </button>
                    </div>
                  </div>

                  <div className="control-group">
                    <label htmlFor="mix-start">From</label>
                    <select
                      id="mix-start"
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
                    <label htmlFor="mix-end">To</label>
                    <select
                      id="mix-end"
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

                {mode === "sources" ? (
                  <div style={{ marginTop: "12px" }}>
                    <span className="control-label">Select sources</span>
                    <div className="chip-row" role="group" aria-label="Custom electricity source toggles">
                      {ALL_SOURCE_OPTIONS.map((src) => {
                        const selected = customSources.includes(src);
                        return (
                          <button
                            key={src}
                            type="button"
                            className="chip"
                            aria-pressed={selected}
                            onClick={() => toggleSource(src)}
                          >
                            <span
                              className="swatch"
                              style={{ backgroundColor: SOURCE_COLORS[src] || "#64707d" }}
                            />
                            {src}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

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

      {loading && !data ? <LoadingState message="Loading electricity mix…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && data && data.points.length === 0 ? <EmptyState /> : null}

      {data && data.points.length > 0 && summary ? (
        <div className="ov-bento-layout">
          {/* Left Main Column */}
          <div className="ov-bento-main">
            {/* Row 1: 4 Click-to-Flip KPI Cards */}
            <div className="ov-kpi-row" aria-label="Top mix sources">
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

            {/* Row 2: Split Latest Mix + Main Chart */}
            <div className="ov-mid-row">
              <aside className="card ov-leaders-card" aria-label="Latest mix breakdown">
                <div className="ov-rail-head">
                  <h3 className="card-title" style={{ margin: 0 }}>
                    Latest mix
                  </h3>
                  <span className="badge badge-muted num">{summary.latestPt.year}</span>
                </div>

                {canStack && summary.stackTotal > 0 ? (
                  <div className="ov-mix-bar-wrap" aria-hidden="true">
                    <div className="ov-mix-bar">
                      {summary.sortedSources
                        .filter((item) => (item.val ?? 0) > 0)
                        .map((item) => (
                          <span
                            key={item.src}
                            className="ov-mix-seg"
                            style={{
                              width: `${((item.val ?? 0) / summary.stackTotal) * 100}%`,
                              background: SOURCE_COLORS[item.src] || "#64707d",
                            }}
                          />
                        ))}
                    </div>
                  </div>
                ) : null}

                <ul className="ov-leader-list ov-leader-list--scroll">
                  {summary.sortedSources.map((item) => (
                    <li key={item.src} className="ov-leader-item">
                      <div className="ov-leader-name">
                        <span
                          className="swatch"
                          style={{ background: SOURCE_COLORS[item.src] || "#64707d" }}
                        />
                        <div>
                          <strong>{item.src}</strong>
                        </div>
                      </div>
                      <span className="ov-leader-val num">
                        {formatNumber(item.val, 1)}{" "}
                        <span className="ov-leader-unit">{unitLabel}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </aside>

              <div className="card ov-chart-card">
                <div className="chart-header">
                  <div>
                    <h3 className="card-title" style={{ marginBottom: "4px" }}>
                      {area} — electricity mix ({unitLabel})
                    </h3>
                    <div className="ov-chart-hero-row">
                      <span className={`badge ${canStack ? "badge-ok" : "badge-warn"}`}>
                        {canStack ? "Stackable (non-overlapping)" : "Unstacked (non-additive)"}
                      </span>
                      <span className="ov-chart-hero-sub">{data.level_label}</span>
                    </div>
                  </div>

                  <div className="ov-chart-controls">
                    <div className="segmented" role="group" aria-label="Quick metric toggle">
                      <button
                        type="button"
                        aria-pressed={metric === "generation_twh"}
                        onClick={() => setMetric("generation_twh")}
                      >
                        TWh
                      </button>
                      <button
                        type="button"
                        aria-pressed={metric === "share_of_generation_pct"}
                        onClick={() => setMetric("share_of_generation_pct")}
                      >
                        %
                      </button>
                    </div>
                    <div className="segmented" role="group" aria-label="Quick chart type toggle">
                      <button
                        type="button"
                        aria-pressed={chartType === "area"}
                        onClick={() => setChartType("area")}
                        disabled={!canStack}
                      >
                        Area
                      </button>
                      <button
                        type="button"
                        aria-pressed={chartType === "bar"}
                        onClick={() => setChartType("bar")}
                        disabled={!canStack}
                      >
                        Bar
                      </button>
                    </div>
                  </div>
                </div>

                <div className="chart-container ov-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    {effectiveChartType === "area" ? (
                      <AreaChart data={data.points} margin={{ top: 12, right: 20, bottom: 8, left: 6 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis
                          tick={{ fontSize: 12 }}
                          unit={metric === "share_of_generation_pct" ? "%" : ""}
                        />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined
                              ? "—"
                              : `${formatNumber(val, 1)} ${unitLabel}`,
                            name,
                          ]}
                        />
                        <Legend />
                        {data.sources.map((src) => (
                          <Area
                            key={src}
                            type="monotone"
                            dataKey={src}
                            stackId="mix"
                            stroke={SOURCE_COLORS[src] || "#64707d"}
                            fill={SOURCE_COLORS[src] || "#64707d"}
                            fillOpacity={0.85}
                          />
                        ))}
                      </AreaChart>
                    ) : effectiveChartType === "bar" ? (
                      <BarChart data={data.points} margin={{ top: 12, right: 20, bottom: 8, left: 6 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis
                          tick={{ fontSize: 12 }}
                          unit={metric === "share_of_generation_pct" ? "%" : ""}
                        />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined
                              ? "—"
                              : `${formatNumber(val, 1)} ${unitLabel}`,
                            name,
                          ]}
                        />
                        <Legend />
                        {data.sources.map((src) => (
                          <Bar
                            key={src}
                            dataKey={src}
                            stackId="mix"
                            fill={SOURCE_COLORS[src] || "#64707d"}
                          />
                        ))}
                      </BarChart>
                    ) : (
                      <LineChart data={data.points} margin={{ top: 12, right: 20, bottom: 8, left: 6 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis
                          tick={{ fontSize: 12 }}
                          unit={metric === "share_of_generation_pct" ? "%" : ""}
                        />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined
                              ? "—"
                              : `${formatNumber(val, 1)} ${unitLabel}`,
                            name,
                          ]}
                        />
                        <Legend />
                        {data.sources.map((src) => (
                          <Line
                            key={src}
                            type="monotone"
                            dataKey={src}
                            stroke={SOURCE_COLORS[src] || "#64707d"}
                            strokeWidth={2.2}
                            dot={false}
                          />
                        ))}
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Row 3: Chart Explainer + Table */}
            <div className="card ov-bottom-card">
              <div style={{ marginBottom: "10px" }}>
                <ChartExplainer
                  measures={`${area}'s annual electricity mix in ${unitLabel} under the selected hierarchy (${data.level_label}).`}
                  solves="Prevents double-counting by separating mutually exclusive fuels (9 fuels = Total generation) from overlapping subtotals and trade rows."
                  shows={
                    canStack
                      ? `Displays ${data.sources.length} non-overlapping series safe to stack across ${startYear}–${endYear}.`
                      : `Displays ${data.sources.length} custom series in unstacked line mode because selected labels overlap or include trade/demand.`
                  }
                  watchOuts="Never sum Net imports or subtotals alongside fuels. Use Share (%) alongside TWh because a falling share can still hide rising absolute TWh."
                />
              </div>

              <AccessibleDataTable
                caption={`${area} electricity mix table (${unitLabel})`}
                rows={[...data.points].reverse()}
                columns={[
                  { key: "year", label: "Year" },
                  ...data.sources.map((src) => ({
                    key: src,
                    label: src,
                    format: "number",
                    decimals: 1,
                    align: "right",
                  })),
                ]}
              />
            </div>
          </div>

          {/* Right Telemetry Rail */}
          <aside className="ov-bento-rail" aria-label="Mix summary and rules">
            <button
              type="button"
              className={`ov-flip-btn ov-flip-btn--balance${flippedCards.balance ? " is-flipped" : ""}`}
              aria-pressed={Boolean(flippedCards.balance)}
              aria-label={`Electricity mix summary. ${flippedCards.balance ? "Click to show totals." : "Click for explanation."}`}
              onClick={() => toggleFlip("balance")}
            >
              <span className="ov-flip-inner">
                <span
                  className="ov-flip-face ov-flip-front ov-balance-card"
                  aria-hidden={Boolean(flippedCards.balance)}
                >
                  <span className="ov-rail-head">
                    <span className="ov-kpi-label">
                      {canStack ? "Displayed mix total" : "Leading source"}
                    </span>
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
                      {canStack
                        ? formatNumber(summary.stackTotal, 1)
                        : formatNumber(summary.sortedSources[0]?.val, 1)}
                    </strong>
                    <span className="ov-balance-unit">{unitLabel}</span>
                  </span>
                  {canStack ? (
                    <DeltaPill value={summary.stackDelta} unit={deltaUnitLabel} />
                  ) : (
                    <span className="ov-kpi-subcaption">
                      Unstacked mode ({summary.sortedSources[0]?.src})
                    </span>
                  )}

                  <span className="ov-balance-divider" />

                  <span className="ov-sub-metric">
                    <span className="ov-kpi-label">Active hierarchy</span>
                    <span className="ov-kpi-val-row" style={{ marginTop: "4px" }}>
                      <strong className="ov-sub-val num">{data.sources.length} series</strong>
                      <span className="ov-kpi-unit">{canStack ? "Stackable" : "Unstacked"}</span>
                    </span>
                  </span>
                </span>

                <span
                  className="ov-flip-face ov-flip-back ov-balance-back"
                  aria-hidden={!flippedCards.balance}
                >
                  <span className="ov-kpi-top">
                    <span className="ov-kpi-label" style={{ color: "#38bdf8" }}>
                      Why stacking rules matter
                    </span>
                    <span className="ov-flip-hint" aria-hidden="true">
                      ↺ Back
                    </span>
                  </span>
                  <span className="ov-flip-formula">{data.level_label}</span>
                  <span className="ov-flip-explain">
                    The 9 single fuels and the Fossil + Clean subtotal partition generation cleanly,
                    so stacking them equals 100% / Total generation.
                  </span>
                  <span className="ov-flip-explain" style={{ marginTop: "4px" }}>
                    Custom selections with overlapping subtotals, Net imports, or Demand are never
                    summed — they switch automatically to unstacked lines.
                  </span>
                </span>
              </span>
            </button>

            <div className="card ov-notes-card">
              <div className="ov-rail-head" style={{ marginBottom: "8px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Mix rules &amp; notes
                </h3>
                <span className="badge badge-muted">{canStack ? "Additive" : "Line only"}</span>
              </div>
              <div className="ov-note-list">
                <article className="ov-note-item">
                  <h4>Hierarchy rule</h4>
                  <p>{data.level_label}</p>
                </article>
                <article className="ov-note-item">
                  <h4>Scale vs share</h4>
                  <p>
                    Use Share (%) alongside TWh because a falling share can still mask rising
                    absolute generation.
                  </p>
                </article>
                {data.notes && data.notes.length > 0 ? (
                  <article className="ov-note-item">
                    <h4>Dataset note</h4>
                    <p>{data.notes.join(" ")}</p>
                  </article>
                ) : null}
              </div>

              {mode === "sources" ? (
                <div style={{ marginTop: "12px", paddingTop: "10px", borderTop: "1px solid var(--border-subtle)" }}>
                  <span className="control-label">Quick source toggles</span>
                  <div className="chip-row" role="group" aria-label="Quick custom source toggles">
                    {ALL_SOURCE_OPTIONS.map((src) => (
                      <button
                        key={src}
                        type="button"
                        className="chip"
                        aria-pressed={customSources.includes(src)}
                        onClick={() => toggleSource(src)}
                      >
                        <span
                          className="swatch"
                          style={{ backgroundColor: SOURCE_COLORS[src] || "#64707d" }}
                        />
                        {src}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="card ov-panel-card">
              <div className="ov-rail-head" style={{ marginBottom: "4px" }}>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Window summary
                </h3>
                <span className="badge badge-info num">
                  {summary.firstPt.year}→{summary.latestPt.year}
                </span>
              </div>
              <p className="ov-panel-sub">{data.points.length} annual observations</p>

              <dl className="ov-panel-list">
                <div className="ov-panel-row">
                  <dt>Metric unit</dt>
                  <dd>{unitLabel}</dd>
                </div>
                <div className="ov-panel-row">
                  <dt>Series count</dt>
                  <dd className="num">{data.sources.length}</dd>
                </div>
                {summary.biggestMover ? (
                  <div className="ov-panel-row">
                    <dt>
                      Biggest mover
                      <span className="ov-leader-sub">{summary.biggestMover.src}</span>
                    </dt>
                    <dd className="num">
                      {formatSigned(summary.biggestMover.windowDelta, 1)} {deltaUnitLabel}
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
