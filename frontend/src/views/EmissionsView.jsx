import React, { useMemo, useState } from "react";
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
import { formatNumber, FUEL_ORDER, SOURCE_COLORS } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

export default function EmissionsView({ filters }) {
  const [area, setArea] = useState("World");
  const [startYear, setStartYear] = useState(2000);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [subView, setSubView] = useState("total");

  const yearOptions = useMemo(() => filters?.years || [], [filters]);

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

  return (
    <section aria-labelledby="emissions-heading">
      <div className="view-header">
        <h2 id="emissions-heading" className="view-title">
          Emissions Explorer
        </h2>
        <p className="view-lead">
          Explore modelled lifecycle power-sector emissions (MtCO2e) and emissions intensity
          (gCO2e/kWh) alongside electricity generation.
        </p>
      </div>

      <div className="controls-bar" role="region" aria-label="Emissions filters">
        <AreaSelect id="em-area" value={area} onChange={setArea} filters={filters} />

        <div className="control-group">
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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

        <div className="control-group" style={{ minWidth: "96px" }}>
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

      <div className="banner banner-info" role="note">
        <strong>Lifecycle basis &amp; caveats:</strong> Ember&apos;s emissions figures are modelled
        lifecycle estimates (not direct stack measurements), so wind and solar show non-zero
        values. Bioenergy factors are flagged by Ember as likely understated, gas uses 2017 factors
        with a 100-year methane GWP of 21, and CHP is accounted for in gas but not coal. Group
        intensity always uses <code>sum(emissions) / sum(generation) × 1000</code>. Co-movement
        with generation does not prove causation.
      </div>

      {loading && !data ? <LoadingState message="Loading emissions data…" /> : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}
      {!loading && !error && data && data.points.length === 0 ? <EmptyState /> : null}

      {data && data.points.length > 0 ? (
        <>
          <CoverageBanner coverage={data.coverage} label={`${area} · Emissions`} />

          {subView === "total" ? (
            <div className="two-col-grid">
              <div className="card">
                <h3 className="card-title">Emissions (MtCO2e) vs generation (TWh)</h3>
                <p className="card-subtitle">Dual-axis descriptive comparison — not causal proof.</p>
                <div className="chart-container">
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
                <ChartExplainer
                  measures={`Modelled lifecycle power-sector emissions (MtCO2e) and Total generation (TWh) for ${area}.`}
                  solves="Tests descriptively whether electricity growth and emissions are moving together or flattening apart (decoupling check)."
                  shows={`Covers ${data.points.length} years from ${startYear} to ${endYear} on the Total generation row.`}
                  watchOuts="Co-movement on dual axes does not prove causation. Gas factors are fixed to 2017 (methane 100-yr GWP 21) and CHP is treated asymmetrically vs coal."
                />
              </div>

              <div className="card">
                <h3 className="card-title">Emissions intensity (gCO2e/kWh)</h3>
                <p className="card-subtitle">Blank when total generation is zero or missing.</p>
                <div className="chart-container">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 6 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                      <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip
                        formatter={(val) => [
                          val === null || val === undefined ? "—" : `${formatNumber(val, 0)} gCO2e/kWh`,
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
                <ChartExplainer
                  measures={`Annual emissions intensity (gCO2e/kWh = emissions / generation × 1000) for ${area}.`}
                  solves="Shows how much modelled greenhouse gas is emitted per unit of electricity generated regardless of system size."
                  shows={`Tracks intensity trajectory across ${data.points.length} years (${startYear}–${endYear}).`}
                  watchOuts="Group intensity is always sum(emissions) / sum(generation) × 1000 — never averaged across countries. Blank when generation is zero."
                />
              </div>
            </div>
          ) : (
            <div className="card">
              <h3 className="card-title">{area} — lifecycle emissions by fuel (MtCO2e)</h3>
              <p className="card-subtitle">{data.level_label}</p>
              <div className="chart-container">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={data.points} margin={{ top: 10, right: 20, bottom: 8, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                    <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val, name) => [
                        val === null || val === undefined ? "—" : `${formatNumber(val, 2)} MtCO2e`,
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
              <ChartExplainer
                measures={`Lifecycle emissions (MtCO2e) broken down across all 9 mutually exclusive fuels in ${area}.`}
                solves="Pinpoints which fuels contribute the largest share of modelled power-sector greenhouse gases."
                shows={`Stacks ${data.sources.length} non-overlapping fuels across ${startYear}–${endYear}.`}
                watchOuts="Wind and solar show non-zero lifecycle emissions; Ember notes its bioenergy emission factor is likely a significant underestimate."
              />
            </div>
          )}

          <div className="card stack-gap">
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
        </>
      ) : null}
    </section>
  );
}
