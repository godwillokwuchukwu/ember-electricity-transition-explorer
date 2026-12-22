import React, { useMemo, useState } from "react";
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
import { formatNumber, formatPct, FUEL_ORDER } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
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

  const yearOptions = useMemo(() => filters?.years || [], [filters]);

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

  return (
    <section aria-labelledby="capacity-heading">
      <div className="view-header">
        <h2 id="capacity-heading" className="view-title">
          Capacity &amp; Generation
        </h2>
        <p className="view-lead">
          Inspect installed capacity (GW) alongside electricity generation (TWh) and flagged
          anomalies. The ratio <code>gen / (cap × 8.76)</code> is strictly a{" "}
          <strong>rough annual utilisation proxy</strong> — never a verified capacity factor.
        </p>
      </div>

      <div className="controls-bar" role="region" aria-label="Capacity filters">
        <AreaSelect id="cap-area" value={area} onChange={setArea} filters={filters} />

        <div className="control-group" style={{ minWidth: "105px" }}>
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

        <div className="control-group" style={{ minWidth: "160px" }}>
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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

      {loading && !data ? <LoadingState message="Loading capacity data…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && !data ? <EmptyState /> : null}

      {data ? (
        <>
          <CoverageBanner coverage={data.coverage} label={`${data.area} · Snapshot ${data.selected_year}`} />

          <div className="banner banner-warn" role="note">
            <strong>Methodology caveats:</strong>{" "}
            {(data.methodology_caveats || []).join(" ")}
          </div>

          <div className="three-col-grid" style={{ marginBottom: "16px" }}>
            <div className="kpi-card compact">
              <span className="kpi-label">Impossible CF (&gt;100%) rows</span>
              <div className="kpi-value-row">
                <span className="kpi-value num">{data.anomaly_counts.impossible_cf_rows}</span>
                <span className="kpi-unit">flagged rows</span>
              </div>
              <p className="kpi-definition">Rows in window with cap ≥ 0.1 GW and ratio &gt; 1.0.</p>
            </div>
            <div className="kpi-card compact">
              <span className="kpi-label">Generation with 0 GW capacity</span>
              <div className="kpi-value-row">
                <span className="kpi-value num">{data.anomaly_counts.gen_with_zero_cap_rows}</span>
                <span className="kpi-unit">flagged rows</span>
              </div>
              <p className="kpi-definition">Gen &gt; 0.05 TWh with exactly 0 GW capacity.</p>
            </div>
            <div className="kpi-card compact">
              <span className="kpi-label">Capacity missingness</span>
              <p className="kpi-definition" style={{ fontSize: "0.84rem", color: "var(--text-primary)" }}>
                Pre-2000:{" "}
                <strong className="num">
                  {formatPct(data.missingness_summary.missing_pct_pre_2000, 1)}
                </strong>{" "}
                · 2000–2024:{" "}
                <strong className="num">
                  {formatPct(data.missingness_summary.missing_pct_2000_2024, 1)}
                </strong>{" "}
                · 2025:{" "}
                <strong className="num">
                  {formatPct(data.missingness_summary.missing_pct_2025, 1)}
                </strong>
              </p>
            </div>
          </div>

          <div className="two-col-grid">
            <div className="card">
              <h3 className="card-title">
                {data.area} fuels — {data.selected_year} snapshot
              </h3>
              <p className="card-subtitle">Capacity (GW) beside Generation (TWh).</p>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.snapshot_by_fuel}
                    margin={{ top: 10, right: 16, bottom: 32, left: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                    <XAxis dataKey="source" tick={{ fontSize: 10 }} interval={0} angle={-25} textAnchor="end" />
                    <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
                    <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val, name) => [
                        val === null || val === undefined ? "—" : formatNumber(val, 2),
                        name,
                      ]}
                    />
                    <Legend verticalAlign="top" />
                    <Bar yAxisId="left" dataKey="capacity_gw" name="Capacity (GW)" fill="#1c5d63" />
                    <Bar yAxisId="right" dataKey="generation_twh" name="Generation (TWh)" fill="#d99b26" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <ChartExplainer
                measures={`Installed capacity (GW, left axis) beside annual generation (TWh, right axis) for each single fuel in ${data.area} (${data.selected_year}).`}
                solves="Reveals fuels where reported generation looks disproportionately high or low relative to installed plant capacity."
                shows={`${data.anomaly_counts.impossible_cf_rows} impossible-CF rows and ${data.anomaly_counts.gen_with_zero_cap_rows} zero-capacity-with-generation rows exist in the selected window.`}
                watchOuts="Coal/gas report gross capacity while others report net; solar mixes AC and DC ratings. Do not treat GW/TWh ratios as verified capacity factors."
              />
            </div>

            <div className="card">
              <h3 className="card-title">
                {data.area} — {focusFuel} trend
              </h3>
              <p className="card-subtitle">
                Installed capacity (GW) vs generation (TWh), {startYear}–{endYear}.
              </p>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={focusSeries} margin={{ top: 10, right: 16, bottom: 8, left: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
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
                      stroke="#1c5d63"
                      strokeWidth={2.2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="generation_twh"
                      name="Generation (TWh)"
                      stroke="#c77d4e"
                      strokeWidth={2.2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <ChartExplainer
                measures={`Historical installed capacity (GW) vs generation (TWh) for ${focusFuel} in ${data.area} (${startYear}–${endYear}).`}
                solves="Detects registry mismatches such as Japan Bioenergy where capacity drops sharply while generation surges."
                shows={`Plots ${focusSeries.length} annual observations for ${focusFuel}.`}
                watchOuts="Gaps mean missing capacity cells (never filled with 0). Check the snapshot table below for >100% proxy or 0 GW warnings."
              />
            </div>
          </div>

          <div className="card stack-gap">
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
              rows={data.snapshot_by_fuel.map((row) => ({
                ...row,
                _rowKey: `${row.source}-${row.year}`,
                _warning: row.flag_impossible_cf || row.flag_gen_with_zero_cap,
              }))}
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
        </>
      ) : null}
    </section>
  );
}
