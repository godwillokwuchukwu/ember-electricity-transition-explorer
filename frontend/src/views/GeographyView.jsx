import React, { Suspense, lazy, useMemo, useState } from "react";
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchRankings, fetchTimeseries } from "../api/client";
import { COMPARISON_PALETTE, formatNumber } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import { EmptyState, ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const ChoroplethMap = lazy(() => import("../components/ChoroplethMap"));

const METRIC_OPTIONS = [
  { key: "generation_twh", label: "Generation (TWh)" },
  { key: "share_of_generation_pct", label: "Share of generation (%)" },
  { key: "share_of_generation_yoy_pp", label: "Share YoY change (pp)" },
  { key: "generation_yoy_twh", label: "Generation YoY change (TWh)" },
  { key: "generation_yoy_pct_derived", label: "Generation YoY % (base ≥1 TWh)" },
  { key: "emissions_mtco2e", label: "Emissions (MtCO2e)" },
  { key: "emissions_intensity_gco2e_per_kwh", label: "Emissions intensity (gCO2e/kWh)" },
  { key: "capacity_gw", label: "Capacity (GW)" },
  { key: "delta_twh", label: "Change vs compare year (TWh)" },
  { key: "delta_pp", label: "Change vs compare year (pp)" },
];

export default function GeographyView({ filters }) {
  const [areaScope, setAreaScope] = useState("countries");
  const [year, setYear] = useState(filters?.latest_reported_year || 2024);
  const [compareYear, setCompareYear] = useState("");
  const [source, setSource] = useState("Total generation");
  const [metric, setMetric] = useState("generation_twh");
  const [sortOrder, setSortOrder] = useState("desc");
  const [continent, setContinent] = useState("");
  const [emberRegion, setEmberRegion] = useState("");
  const [membership, setMembership] = useState("");
  const [includeTiny, setIncludeTiny] = useState(false);
  const [offset, setOffset] = useState(0);
  const [showMap, setShowMap] = useState(false);
  const [selectedAreas, setSelectedAreas] = useState([]);
  const limit = 25;

  const yearOptions = useMemo(() => [...(filters?.years || [])].sort((a, b) => b - a), [filters]);
  const sourceOptions = useMemo(() => (filters?.sources || []).map((s) => s.source), [filters]);

  const effectiveCompare =
    metric.startsWith("delta_") && !compareYear ? 2015 : compareYear ? Number(compareYear) : undefined;

  const handleScopeChange = (nextScope) => {
    setAreaScope(nextScope);
    setOffset(0);
    setSelectedAreas([]);
    if (nextScope === "regions") {
      setContinent("");
      setEmberRegion("");
      setMembership("");
      setShowMap(false);
    }
  };

  const rankingsQuery = useApiQuery(
    (signal) =>
      fetchRankings(
        {
          area_scope: areaScope,
          year,
          compare_year: effectiveCompare,
          fixed_panel: Boolean(effectiveCompare),
          source,
          metric,
          sort_order: sortOrder,
          continent: areaScope === "countries" ? continent : undefined,
          ember_region: areaScope === "countries" ? emberRegion : undefined,
          membership: areaScope === "countries" ? membership : undefined,
          include_tiny_systems: includeTiny,
          limit,
          offset,
        },
        signal
      ),
    [
      areaScope,
      year,
      effectiveCompare,
      source,
      metric,
      sortOrder,
      continent,
      emberRegion,
      membership,
      includeTiny,
      offset,
    ]
  );

  // Separate full-country payload only when user opens the map
  const mapQuery = useApiQuery(
    (signal) =>
      fetchRankings(
        {
          area_scope: "countries",
          year,
          compare_year: effectiveCompare,
          fixed_panel: Boolean(effectiveCompare),
          source,
          metric,
          continent,
          ember_region: emberRegion,
          membership,
          include_tiny_systems: includeTiny,
          limit: 250,
          offset: 0,
        },
        signal
      ),
    [year, effectiveCompare, source, metric, continent, emberRegion, membership, includeTiny],
    showMap && areaScope === "countries"
  );

  const compareMetric =
    metric === "emissions_mtco2e" ||
    metric === "emissions_intensity_gco2e_per_kwh" ||
    metric === "share_of_generation_pct" ||
    metric === "capacity_gw"
      ? metric
      : "generation_twh";

  const compareQuery = useApiQuery(
    (signal) =>
      fetchTimeseries(
        {
          mode: "compare_areas",
          areas: selectedAreas,
          sources: [source],
          start_year: 2000,
          end_year: filters?.provisional_year || 2025,
          metric: compareMetric,
        },
        signal
      ),
    [selectedAreas.join(","), source, compareMetric],
    selectedAreas.length > 0
  );

  const toggleSelectedArea = (areaName) => {
    setSelectedAreas((prev) => {
      if (prev.includes(areaName)) return prev.filter((a) => a !== areaName);
      if (prev.length >= 5) return prev;
      return [...prev, areaName];
    });
  };

  const data = rankingsQuery.data;
  const metricLabel = METRIC_OPTIONS.find((m) => m.key === metric)?.label || metric;
  const unit = data?.units?.[metric] || "";

  return (
    <section aria-labelledby="geo-heading">
      <div className="view-header">
        <h2 id="geo-heading" className="view-title">
          Geography Comparison
        </h2>
        <p className="view-lead">
          Rank countries/economies separately from overlapping regions/groups. Every row shows its
          last observation year so gaps are never hidden.
        </p>
      </div>

      <div className="controls-bar" role="region" aria-label="Geography comparison filters">
        <div className="control-group">
          <span className="control-label">Scope</span>
          <div className="segmented" role="group" aria-label="Area scope switch">
            <button
              type="button"
              aria-pressed={areaScope === "countries"}
              onClick={() => handleScopeChange("countries")}
            >
              Countries only
            </button>
            <button
              type="button"
              aria-pressed={areaScope === "regions"}
              onClick={() => handleScopeChange("regions")}
            >
              Regions &amp; groups
            </button>
          </div>
        </div>

        <div className="control-group" style={{ minWidth: "100px" }}>
          <label htmlFor="geo-year">Year</label>
          <select
            id="geo-year"
            value={year}
            onChange={(e) => {
              setYear(Number(e.target.value));
              setOffset(0);
            }}
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
                {y === filters?.provisional_year ? " (prov.)" : ""}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group" style={{ minWidth: "110px" }}>
          <label htmlFor="geo-compare">Compare yr</label>
          <select
            id="geo-compare"
            value={compareYear}
            onChange={(e) => {
              setCompareYear(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">None</option>
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group" style={{ minWidth: "160px" }}>
          <label htmlFor="geo-source">Source</label>
          <select
            id="geo-source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setOffset(0);
            }}
          >
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group" style={{ minWidth: "200px" }}>
          <label htmlFor="geo-metric">Metric</label>
          <select
            id="geo-metric"
            value={metric}
            onChange={(e) => {
              setMetric(e.target.value);
              setOffset(0);
            }}
          >
            {METRIC_OPTIONS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div className="control-group" style={{ minWidth: "105px" }}>
          <label htmlFor="geo-sort">Order</label>
          <select
            id="geo-sort"
            value={sortOrder}
            onChange={(e) => {
              setSortOrder(e.target.value);
              setOffset(0);
            }}
          >
            <option value="desc">Highest first</option>
            <option value="asc">Lowest first</option>
          </select>
        </div>

        {areaScope === "countries" ? (
          <>
            <div className="control-group">
              <label htmlFor="geo-continent">Continent</label>
              <select
                id="geo-continent"
                value={continent}
                onChange={(e) => {
                  setContinent(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">All continents</option>
                {(filters?.continents || []).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-group">
              <label htmlFor="geo-ember-region">Ember region</label>
              <select
                id="geo-ember-region"
                value={emberRegion}
                onChange={(e) => {
                  setEmberRegion(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">All Ember regions</option>
                {(filters?.ember_regions || []).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-group">
              <label htmlFor="geo-membership">Membership flag (current)</label>
              <select
                id="geo-membership"
                value={membership}
                onChange={(e) => {
                  setMembership(e.target.value);
                  setOffset(0);
                }}
              >
                <option value="">None</option>
                {(filters?.membership_flags || []).map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>

            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={includeTiny}
                onChange={(e) => {
                  setIncludeTiny(e.target.checked);
                  setOffset(0);
                }}
              />
              Include tiny systems (&lt; 1 TWh)
            </label>

            <button
              type="button"
              className="btn"
              aria-pressed={showMap}
              onClick={() => setShowMap((prev) => !prev)}
            >
              {showMap ? "Hide world map" : "Show world map"}
            </button>
          </>
        ) : null}
      </div>

      {rankingsQuery.loading && !data ? <LoadingState message="Loading rankings…" /> : null}
      {rankingsQuery.error ? (
        <ErrorState error={rankingsQuery.error} onRetry={rankingsQuery.refetch} />
      ) : null}

      {data ? (
        <>
          <CoverageBanner coverage={data.coverage} label={`${areaScope} · ${source}`} />

          {data.notes && data.notes.length > 0 ? (
            <div className="banner banner-info" role="note">
              {data.notes.join(" ")}
            </div>
          ) : null}

          {areaScope === "countries" && data.group_summary ? (
            <div className="banner" role="region" aria-label="Filtered countries group summary">
              <strong>Filtered countries total ({data.group_summary.country_count} countries):</strong>{" "}
              Generation <span className="num">{formatNumber(data.group_summary.total_generation_twh, 1)}</span> TWh · Emissions{" "}
              <span className="num">{formatNumber(data.group_summary.total_emissions_mtco2e, 1)}</span> MtCO2e · Group intensity{" "}
              <span className="num">
                {formatNumber(data.group_summary.group_intensity_gco2e_per_kwh, 0)}
              </span>{" "}
              gCO2e/kWh (sum/sum)
            </div>
          ) : (
            <div className="banner banner-warn" role="note">
              <strong>No group total shown:</strong> Regions overlap (e.g., G20, OECD, EU, Asia,
              World) and are never added together.
            </div>
          )}

          {showMap && areaScope === "countries" ? (
            <div className="card" style={{ marginBottom: "16px" }}>
              <h3 className="card-title">
                World map — {source}: {metricLabel} ({year})
              </h3>
              <p className="card-subtitle">
                Plotly geo bundle loaded lazily on demand. Hover over a country for exact values
                and last observation year.
              </p>
              {mapQuery.loading ? (
                <LoadingState message="Loading map data…" />
              ) : mapQuery.error ? (
                <ErrorState error={mapQuery.error} onRetry={mapQuery.refetch} />
              ) : (
                <Suspense fallback={<LoadingState message="Loading interactive world map…" />}>
                  <ChoroplethMap
                    items={mapQuery.data?.items || []}
                    metricLabel={metricLabel}
                    unit={unit}
                    year={year}
                  />
                </Suspense>
              )}
              <ChartExplainer
                measures={`Country-level ${source} mapped by ISO-3 code using ${metricLabel} in ${year}.`}
                solves="Reveals geographic concentration and regional leaders across up to 209 countries/economies without mixing in overlapping region rows."
                shows={`Maps ${mapQuery.data?.items?.filter((i) => i.iso3_code && i.value !== null).length ?? 0} countries with valid ISO-3 codes and reported values.`}
                watchOuts="Missing grey countries mean no reported row (not zero). Static EU/G20/OECD/ASEAN filters reflect current membership across all years."
              />
            </div>
          ) : null}

          {data.items.length === 0 ? (
            <EmptyState />
          ) : (
            <div className="card">
              <div className="chart-header">
                <div>
                  <h3 className="card-title">
                    Ranked {areaScope === "countries" ? "countries & economies" : "regions & groups"}
                  </h3>
                  <p className="card-subtitle" style={{ marginBottom: 0 }}>
                    Select up to 5 rows using the checkboxes to plot a multi-area trend comparison
                    below.
                  </p>
                </div>
                {selectedAreas.length > 0 ? (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setSelectedAreas([])}
                  >
                    Clear comparison ({selectedAreas.length})
                  </button>
                ) : null}
              </div>

              <div className="table-scroll">
                <table className="data-table">
                  <caption>
                    {source} ranked by {metricLabel} ({year})
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Compare</th>
                      <th scope="col" className="align-right">
                        Rank
                      </th>
                      <th scope="col">Area</th>
                      <th scope="col">ISO-3</th>
                      <th scope="col" className="align-right">
                        Last yr
                      </th>
                      <th scope="col" className="align-right">
                        {metricLabel}
                      </th>
                      <th scope="col" className="align-right">
                        Generation (TWh)
                      </th>
                      <th scope="col" className="align-right">
                        Intensity (gCO2e/kWh)
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row) => {
                      const checked = selectedAreas.includes(row.area);
                      return (
                        <tr key={row.area} className={row.is_tiny_system ? "row-warning" : undefined}>
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`Compare ${row.area}`}
                              checked={checked}
                              disabled={!checked && selectedAreas.length >= 5}
                              onChange={() => toggleSelectedArea(row.area)}
                            />
                          </td>
                          <td className="align-right num">{row.rank}</td>
                          <td>
                            <strong>{row.area}</strong>{" "}
                            {row.is_tiny_system ? (
                              <span className="badge badge-warn">Tiny &lt;1 TWh</span>
                            ) : null}
                          </td>
                          <td className="num">{row.iso3_code || "—"}</td>
                          <td className="align-right num">{row.last_observation_year}</td>
                          <td className="align-right num">
                            {formatNumber(row.value, 2)} {unit && row.value !== null ? "" : ""}
                          </td>
                          <td className="align-right num">{formatNumber(row.generation_twh, 1)}</td>
                          <td className="align-right num">
                            {formatNumber(row.emissions_intensity_gco2e_per_kwh, 0)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="pagination-bar">
                <span>
                  Showing {data.pagination.offset + 1}–
                  {data.pagination.offset + data.pagination.returned_count} of{" "}
                  {data.pagination.total_count}
                </span>
                <div style={{ display: "flex", gap: "8px" }}>
                  <button
                    type="button"
                    className="btn"
                    disabled={offset === 0}
                    onClick={() => setOffset((o) => Math.max(0, o - limit))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={offset + limit >= data.pagination.total_count}
                    onClick={() => setOffset((o) => o + limit)}
                  >
                    Next
                  </button>
                </div>
              </div>
            </div>
          )}

          {selectedAreas.length > 0 ? (
            <div className="card stack-gap">
              <h3 className="card-title">
                Multi-area comparison: {source} ({compareMetric})
              </h3>
              {compareQuery.loading ? <LoadingState message="Loading comparison chart…" /> : null}
              {compareQuery.error ? (
                <ErrorState error={compareQuery.error} onRetry={compareQuery.refetch} />
              ) : null}
              {compareQuery.data ? (
                <>
                  <CoverageBanner
                    coverage={compareQuery.data.coverage}
                    label={selectedAreas.join(", ")}
                  />
                  <div className="chart-container">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={compareQuery.data.points}
                        margin={{ top: 10, right: 20, bottom: 8, left: 8 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                        <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                        <YAxis tick={{ fontSize: 12 }} />
                        <Tooltip
                          formatter={(val, name) => [
                            val === null || val === undefined ? "—" : formatNumber(val, 2),
                            name,
                          ]}
                        />
                        <Legend />
                        {compareQuery.data.areas.map((a, idx) => (
                          <Line
                            key={a}
                            type="monotone"
                            dataKey={a}
                            stroke={COMPARISON_PALETTE[idx % COMPARISON_PALETTE.length]}
                            strokeWidth={2.2}
                            dot={false}
                          />
                        ))}
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <ChartExplainer
                    measures={`Side-by-side trend of ${source} (${compareMetric}) across ${selectedAreas.join(", ")}.`}
                    solves="Lets analysts benchmark trajectories directly while surfacing differing final reporting years."
                    shows={`Tracks ${compareQuery.data.points.length} calendar years across ${compareQuery.data.areas.length} selected ${areaScope}.`}
                    watchOuts="Check the banner above if selected areas end in different years (e.g., Ukraine 2022 vs others 2024/2025). Never mix countries and regions."
                  />
                  <AccessibleDataTable
                    caption={`Multi-area comparison (${source}, ${compareMetric})`}
                    rows={[...compareQuery.data.points].reverse()}
                    columns={[
                      { key: "year", label: "Year" },
                      ...compareQuery.data.areas.map((a) => ({
                        key: a,
                        label: a,
                        format: "number",
                        decimals: 2,
                        align: "right",
                      })),
                    ]}
                  />
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
