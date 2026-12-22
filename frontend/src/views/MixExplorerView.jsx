import React, { useMemo, useState } from "react";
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
import { formatNumber, FUEL_ORDER, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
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

export default function MixExplorerView({ filters }) {
  const [area, setArea] = useState("World");
  const [mode, setMode] = useState("mix_fuels");
  const [metric, setMetric] = useState("generation_twh");
  const [chartType, setChartType] = useState("area");
  const [startYear, setStartYear] = useState(2000);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [customSources, setCustomSources] = useState(["Coal", "Gas", "Wind", "Solar"]);

  const yearOptions = useMemo(() => filters?.years || [], [filters]);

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
  const canStack = Boolean(data?.stackable);
  const effectiveChartType = canStack ? chartType : "line";

  return (
    <section aria-labelledby="mix-heading">
      <div className="view-header">
        <h2 id="mix-heading" className="view-title">
          Electricity Mix Explorer
        </h2>
        <p className="view-lead">
          Compare mutually exclusive fuels or Ember&apos;s Fossil + Clean split. Overlapping
          categories and Net imports are never stacked together.
        </p>
      </div>

      <div className="controls-bar" role="region" aria-label="Electricity mix filters">
        <AreaSelect id="mix-area" value={area} onChange={setArea} filters={filters} />

        <div className="control-group">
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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
        <div className="card" style={{ marginBottom: "16px", padding: "12px 16px" }}>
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

      {loading && !data ? <LoadingState message="Loading electricity mix…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && data && data.points.length === 0 ? <EmptyState /> : null}

      {data && data.points.length > 0 ? (
        <>
          <CoverageBanner coverage={data.coverage} label={`${area} · ${mode}`} />

          <div className="card">
            <div className="chart-header">
              <div>
                <h3 className="card-title">
                  {area} — electricity mix ({unitLabel})
                </h3>
                <p className="card-subtitle" style={{ marginBottom: 0 }}>
                  <span
                    className={`badge ${canStack ? "badge-ok" : "badge-warn"}`}
                    style={{ marginRight: "8px" }}
                  >
                    {canStack ? "Stackable (non-overlapping)" : "Unstacked (non-additive)"}
                  </span>
                  {data.level_label}
                </p>
              </div>
            </div>

            {data.notes && data.notes.length > 0 ? (
              <div className="banner banner-info" style={{ marginTop: "10px" }}>
                {data.notes.join(" ")}
              </div>
            ) : null}

            <div className="chart-container">
              <ResponsiveContainer width="100%" height="100%">
                {effectiveChartType === "area" ? (
                  <AreaChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                    <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} unit={metric === "share_of_generation_pct" ? "%" : ""} />
                    <Tooltip
                      formatter={(val, name) => [
                        val === null || val === undefined ? "—" : `${formatNumber(val, 1)} ${unitLabel}`,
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
                  <BarChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                    <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} unit={metric === "share_of_generation_pct" ? "%" : ""} />
                    <Tooltip
                      formatter={(val, name) => [
                        val === null || val === undefined ? "—" : `${formatNumber(val, 1)} ${unitLabel}`,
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
                  <LineChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                    <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} unit={metric === "share_of_generation_pct" ? "%" : ""} />
                    <Tooltip
                      formatter={(val, name) => [
                        val === null || val === undefined ? "—" : `${formatNumber(val, 1)} ${unitLabel}`,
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
                        strokeWidth={2}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                )}
              </ResponsiveContainer>
            </div>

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
        </>
      ) : null}
    </section>
  );
}
