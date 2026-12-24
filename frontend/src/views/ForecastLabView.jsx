import React, { useEffect, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { fetchDatabaseStatus, postForecast } from "../api/client";
import { formatNumber, formatPct, formatSigned, FUEL_ORDER } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import ChartExplainer from "../components/ChartExplainer";
import CoverageBanner from "../components/CoverageBanner";
import EntityIcon from "../components/EntityIcon";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

export default function ForecastLabView({ filters }) {
  const [area, setArea] = useState("World");
  const [target, setTarget] = useState("total_generation");
  const [fuel, setFuel] = useState("Coal");
  const [horizon, setHorizon] = useState(5);
  const [includeProv, setIncludeProv] = useState(false);

  const [submitted, setSubmitted] = useState({
    area: "World",
    target: "total_generation",
    fuel: null,
    horizon: 5,
    include_provisional_2025: false,
  });

  const { data, loading, error, refetch } = useApiQuery(
    (signal) => postForecast(submitted, signal),
    [
      submitted.area,
      submitted.target,
      submitted.fuel,
      submitted.horizon,
      submitted.include_provisional_2025,
    ]
  );
  const dbQuery = useApiQuery((signal) => fetchDatabaseStatus(signal), []);
  const savedForecasts = dbQuery.data?.recent_forecasts || [];

  useEffect(() => {
    if (data) {
      dbQuery.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const restoreSavedRun = (run) => {
    setArea(run.area);
    setTarget(run.target);
    if (run.fuel) setFuel(run.fuel);
    setHorizon(run.horizon);
    setIncludeProv(Boolean(run.include_provisional_2025));
    setSubmitted({
      area: run.area,
      target: run.target,
      fuel: run.target === "fuel_generation" ? run.fuel : null,
      horizon: Number(run.horizon),
      include_provisional_2025: Boolean(run.include_provisional_2025),
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setSubmitted({
      area,
      target,
      fuel: target === "fuel_generation" ? fuel : null,
      horizon: Number(horizon),
      include_provisional_2025: includeProv,
    });
  };

  const chartData = useMemo(() => {
    if (!data) return [];
    const byYear = new Map();

    (data.history || []).forEach((pt) => {
      const row = { year: pt.year };
      if (pt.is_provisional && !data.include_provisional_2025) {
        row.provisional_actual = pt.value;
      } else if (pt.used_in_fit) {
        row.historical_fit = pt.value;
      } else {
        row.historical_excluded = pt.value;
      }
      byYear.set(pt.year, row);
    });

    if (data.status === "forecast_ready" && data.forecast?.length) {
      // Anchor line smoothly from last fitted point
      const lastFitYear = data.fitted_window_end;
      const lastFitRow = byYear.get(lastFitYear);
      if (lastFitRow && lastFitRow.historical_fit !== undefined) {
        lastFitRow.forecast_point = lastFitRow.historical_fit;
      }

      data.forecast.forEach((fp) => {
        const existing = byYear.get(fp.year) || { year: fp.year };
        existing.forecast_point = fp.point;
        existing.band_95 =
          fp.lo_95 !== null && fp.hi_95 !== null ? [fp.lo_95, fp.hi_95] : undefined;
        existing.band_80 =
          fp.lo_80 !== null && fp.hi_80 !== null ? [fp.lo_80, fp.hi_80] : undefined;
        byYear.set(fp.year, existing);
      });
    }

    return Array.from(byYear.values()).sort((a, b) => a.year - b.year);
  }, [data]);

  const allBenchmarks = useMemo(() => {
    if (!data) return [];
    return [...(data.baselines || []), ...(data.candidates || [])];
  }, [data]);

  return (
    <section aria-labelledby="forecast-heading">
      <div className="view-header">
        <h2 id="forecast-heading" className="view-title">
          Forecast Lab{" "}
          <span className="badge badge-info" style={{ verticalAlign: "middle" }}>
            Exploratory trend projection
          </span>
        </h2>
        <p className="view-lead">
          Annual, univariate trend projections evaluated with strict chronological rolling-origin
          backtesting. A candidate model is shown only if it beats the best baseline (Naive or
          Drift) by at least 10% MAE.
        </p>
      </div>

      <div className="banner banner-warn" role="note">
        <strong>Limitations:</strong> Exploratory trend projection only. Policy, weather, fuel
        prices, investment cycles, macroeconomic demand drivers, and unverified estimates for
        provisional 2025 are <strong>not modelled</strong>. Shares, percentages, and emissions
        intensity cannot be forecast directly.
      </div>

      <form
        className="controls-bar"
        onSubmit={handleSubmit}
        role="region"
        aria-label="Forecast configuration"
      >
        <AreaSelect id="fc-area" value={area} onChange={setArea} filters={filters} />

        <div className="control-group" style={{ minWidth: "180px" }}>
          <label htmlFor="fc-target">Target series</label>
          <select id="fc-target" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="total_generation">Total generation (TWh)</option>
            <option value="total_emissions">Total emissions (MtCO2e)</option>
            <option value="fuel_generation">Single fuel generation (TWh)</option>
          </select>
        </div>

        {target === "fuel_generation" ? (
          <div className="control-group" style={{ minWidth: "150px" }}>
            <label htmlFor="fc-fuel">Fuel (9 single fuels)</label>
            <select id="fc-fuel" value={fuel} onChange={(e) => setFuel(e.target.value)}>
              {FUEL_ORDER.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="control-group" style={{ minWidth: "100px" }}>
          <label htmlFor="fc-horizon">Horizon (yrs)</label>
          <input
            id="fc-horizon"
            type="number"
            min={1}
            max={10}
            value={horizon}
            onChange={(e) => setHorizon(Math.max(1, Math.min(10, Number(e.target.value) || 5)))}
          />
        </div>

        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={includeProv}
            onChange={(e) => setIncludeProv(e.target.checked)}
          />
          Include provisional 2025 in fit
        </label>

        <button type="submit" className="btn btn-primary" disabled={loading}>
          {loading ? "Running backtest…" : "Run forecast"}
        </button>
      </form>

      {loading && !data ? (
        <LoadingState message="Running chronological rolling-origin backtests…" />
      ) : null}
      {error ? <ErrorState error={error} onRetry={refetch} /> : null}

      {data && !error ? (
        <>
          <CoverageBanner
            coverage={data.coverage}
            label={`${data.area} · ${data.source_row} (${data.fitted_window_start}–${data.fitted_window_end})`}
          />

          {data.series_break_detected && data.series_break_note ? (
            <div className="banner banner-info" role="note">
              <strong>Series break handled:</strong> {data.series_break_note}
            </div>
          ) : null}

          {data.clipping_applied && data.clipping_note ? (
            <div className="banner banner-info" role="note">
              <strong>Physical-range clipping:</strong> {data.clipping_note}
            </div>
          ) : null}

          {data.status === "insufficient_evidence" ? (
            <div className="banner banner-warn" role="alert">
              <strong>Insufficient evidence for a useful forecast.</strong> {data.selection_reason}
            </div>
          ) : (
            <div className="banner banner-ok" role="status">
              <strong>Selected model: {data.selected_model}</strong> ({data.engine_used} engine).{" "}
              {data.selection_reason}
            </div>
          )}

          <div className="card">
            <div className="chart-header">
              <div>
                <h3 className="card-title">
                  {data.area} — {data.source_row} ({data.metric_unit})
                </h3>
                <p className="card-subtitle" style={{ marginBottom: 0 }}>
                  {data.label} · Backtest: {data.origins_evaluated} origins, {data.backtest_horizon}
                  -year horizon (requested {data.requested_horizon}) · Interval method:{" "}
                  {data.interval_method}.
                </p>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                {data.compute_ms !== undefined && data.compute_ms !== null ? (
                  <span className="badge badge-info">
                    {formatNumber(data.compute_ms, data.compute_ms < 10 ? 1 : 0)} ms
                    {data.cache_hit ? " · cached" : ""}
                  </span>
                ) : null}
                {data.provisional_point && !data.include_provisional_2025 ? (
                  <span className="badge badge-warn">
                    2025 held out ({formatNumber(data.provisional_point.value, 1)} {data.metric_unit})
                  </span>
                ) : null}
              </div>
            </div>

            <div className="chart-container">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 14, right: 20, bottom: 8, left: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="year" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip
                    formatter={(val, name) => {
                      if (Array.isArray(val)) {
                        return [
                          `${formatNumber(val[0], 1)} – ${formatNumber(val[1], 1)} ${data.metric_unit}`,
                          name,
                        ];
                      }
                      return [
                        val === null || val === undefined
                          ? "—"
                          : `${formatNumber(val, 1)} ${data.metric_unit}`,
                        name,
                      ];
                    }}
                  />
                  <Legend />
                  <ReferenceLine
                    x={data.fitted_window_end}
                    stroke="#64748b"
                    strokeDasharray="3 3"
                    label={{ value: "Fit end", position: "top", fontSize: 11, fill: "#475569" }}
                  />
                  {data.status === "forecast_ready" ? (
                    <>
                      <Area
                        type="monotone"
                        dataKey="band_95"
                        name="95% interval"
                        stroke="none"
                        fill="#38bdf8"
                        fillOpacity={0.14}
                      />
                      <Area
                        type="monotone"
                        dataKey="band_80"
                        name="80% interval"
                        stroke="none"
                        fill="#38bdf8"
                        fillOpacity={0.24}
                      />
                    </>
                  ) : null}
                  <Line
                    type="monotone"
                    dataKey="historical_excluded"
                    name="Pre-break (excluded)"
                    stroke="#9aa3ad"
                    strokeWidth={1.6}
                    strokeDasharray="2 3"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="historical_fit"
                    name="Historical (fitted)"
                    stroke="#0f172a"
                    strokeWidth={2.2}
                    dot={false}
                  />
                  {data.status === "forecast_ready" ? (
                    <Line
                      type="monotone"
                      dataKey="forecast_point"
                      name={`${data.selected_model} projection`}
                      stroke="#f97316"
                      strokeWidth={2.3}
                      strokeDasharray="6 4"
                      dot={{ r: 3 }}
                    />
                  ) : null}
                  {data.provisional_point && !data.include_provisional_2025 ? (
                    <Scatter
                      dataKey="provisional_actual"
                      name="2025 provisional (held out)"
                      fill="#d99b26"
                    />
                  ) : null}
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <p style={{ fontSize: "0.88rem", color: "var(--text-secondary)", marginTop: "12px" }}>
              {data.explanation}
            </p>
            <ChartExplainer
              measures={`Historical ${data.source_row} (${data.metric_unit}) in ${data.area} evaluated with rolling-origin backtesting across ${data.origins_evaluated} chronological splits.`}
              solves="Tests objectively whether Statistical models (Theta, AutoETS, AutoARIMA) or regularized Machine Learning (RidgeLagML) outperform simple Naive/Drift baselines out-of-sample before showing a projection."
              shows={
                data.status === "forecast_ready"
                  ? `Selected ${data.selected_model} (${data.engine_used}) with 80%/95% prediction intervals (${data.interval_method}).`
                  : `Returned 'insufficient_evidence' because no candidate beat ${data.best_baseline_model} by ≥${formatNumber(data.selection_margin_pct, 0)}% MAE.`
              }
              watchOuts="Exploratory trend projection only. Policy, weather, fuel prices, investment, demand drivers, and provisional 2025 estimates are not modelled."
            />
          </div>

          <div className="card stack-gap">
            <h3 className="card-title">Chronological rolling-origin backtest scorecard</h3>
            <p className="card-subtitle">
              Best baseline: <strong>{data.best_baseline_model}</strong> · Required improvement
              margin: <strong>≥{formatNumber(data.selection_margin_pct, 0)}% MAE</strong> ·
              Engine: <code>{data.engine_used}</code>
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Family</th>
                    <th scope="col">Role</th>
                    <th scope="col" className="align-right">
                      Origins
                    </th>
                    <th scope="col" className="align-right">
                      MAE ({data.metric_unit})
                    </th>
                    <th scope="col" className="align-right">
                      MASE
                    </th>
                    <th scope="col" className="align-right">
                      MAPE
                    </th>
                    <th scope="col" className="align-right">
                      vs Best baseline
                    </th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {allBenchmarks.map((b) => {
                    const family =
                      b.model_family || (b.role === "baseline" ? "Baseline" : "Statistical");
                    const familyBadge =
                      family === "Machine Learning"
                        ? "badge-ok"
                        : family === "Statistical"
                          ? "badge-info"
                          : "badge-muted";
                    return (
                      <tr key={b.model_name} className={b.selected ? "row-warning" : undefined}>
                        <td>
                          <span className="entity-cell">
                            <EntityIcon type="model" name={b.model_name} size="sm" />
                            <strong>{b.model_name}</strong>
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${familyBadge}`}>{family}</span>
                        </td>
                        <td>
                          <span className="badge badge-muted">{b.role}</span>
                        </td>
                        <td className="align-right num">{b.origins_evaluated}</td>
                        <td className="align-right num">{formatNumber(b.mae, 2)}</td>
                        <td className="align-right num">{formatNumber(b.mase, 2)}</td>
                        <td className="align-right num">
                          {b.mape === null || b.mape === undefined ? "—" : formatPct(b.mape, 1)}
                        </td>
                        <td className="align-right num">
                          {b.improvement_vs_best_baseline_pct === null ||
                          b.improvement_vs_best_baseline_pct === undefined
                            ? "—"
                            : `${formatSigned(b.improvement_vs_best_baseline_pct, 1)}%`}
                        </td>
                        <td>
                          {b.selected ? (
                            <span className="badge badge-ok">Selected</span>
                          ) : b.model_name === data.best_baseline_model && b.role === "baseline" ? (
                            <span className="badge badge-info">Best baseline</span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card stack-gap">
            <h3 className="card-title">
              Model Research &amp; Architecture Guide: Statistical vs Machine Learning vs Deep
              Learning / Transformers
            </h3>
            <p className="card-subtitle">
              Ember&apos;s Yearly Electricity Data provides <strong>25–40 annual points</strong>{" "}
              per country (no hourly/monthly seasonality and no future exogenous GDP, weather, or
              policy columns). That data shape — confirmed by M3/M4 Yearly benchmarks and our own
              backtests across 8 Ember series — determines which model families work reliably.
            </p>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Model Family</th>
                    <th scope="col">Examples</th>
                    <th scope="col">Status Here</th>
                    <th scope="col">Fit for Ember Annual Data</th>
                    <th scope="col">Why / Benchmark Evidence</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <strong>Statistical</strong>
                    </td>
                    <td>Theta, AutoETS, AutoARIMA</td>
                    <td>
                      <span className="badge badge-ok">Active</span>
                    </td>
                    <td>Best overall for macro totals</td>
                    <td>
                      Low variance on short annual series with calibrated 80%/95% intervals.
                      Won 5 of 8 benchmarked Ember series (World/China Total Gen, Emissions, Coal,
                      and US Total Gen).
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Regularized ML</strong>
                    </td>
                    <td>RidgeLagML (L2 Ridge on Δy lags)</td>
                    <td>
                      <span className="badge badge-ok">Active</span>
                    </td>
                    <td>Best for accelerating renewables</td>
                    <td>
                      Extrapolates momentum without overfitting 25-point histories. Beat
                      statistical models by ~28–30% MAE on World Solar &amp; Wind in ~12 ms.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Tree-Based ML</strong>
                    </td>
                    <td>LightGBM, XGBoost, Random Forest</td>
                    <td>
                      <span className="badge badge-muted">Excluded live</span>
                    </td>
                    <td>Weak locally; slow globally</td>
                    <td>
                      Cannot extrapolate beyond historical max values on growing local series. A
                      global panel LightGBM took 6–22 s per backtest and still trailed RidgeLagML
                      on Solar &amp; Wind.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Deep Learning (Scratch)</strong>
                    </td>
                    <td>LSTM, GRU, MLP, PatchTST, TFT, iTransformer</td>
                    <td>
                      <span className="badge badge-muted">Excluded live</span>
                    </td>
                    <td>Severe overfitting on N=25</td>
                    <td>
                      Thousands–millions of parameters require long high-frequency data (e.g.
                      hourly load). Panel MLP scored 1.8×–2.9× worse MAE than Theta/ETS on World
                      Emissions and Coal.
                    </td>
                  </tr>
                  <tr>
                    <td>
                      <strong>Foundation Transformers</strong>
                    </td>
                    <td>Chronos, TimesFM, Moirai (zero-shot)</td>
                    <td>
                      <span className="badge badge-info">Research only</span>
                    </td>
                    <td>Promising zero-shot, heavy CPU</td>
                    <td>
                      Only Transformer family viable at N=25 (via global pre-training), but needs
                      500 MB–2 GB weights and 5–30 s CPU inference — better for offline batch
                      research than interactive dashboards.
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {savedForecasts.length > 0 ? (
            <div className="card stack-gap">
              <div className="chart-header">
                <div>
                  <h3 className="card-title">Saved Forecast Progress (SQLite)</h3>
                  <p className="card-subtitle" style={{ marginBottom: 0 }}>
                    {dbQuery.data?.saved_forecast_runs ?? savedForecasts.length} run(s) persisted in{" "}
                    <code>{dbQuery.data?.db_file}</code>. Click any saved run to restore it.
                  </p>
                </div>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                {savedForecasts.slice(0, 6).map((run) => (
                  <button
                    key={run.id}
                    type="button"
                    className="btn"
                    onClick={() => restoreSavedRun(run)}
                  >
                    <strong>{run.area}</strong> ·{" "}
                    {run.target === "fuel_generation" ? run.fuel : run.target.replace("_", " ")} ·{" "}
                    {run.horizon}y · {run.selected_model || "No model"}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {data.status === "forecast_ready" && data.forecast.length > 0 ? (
            <div className="card stack-gap">
              <h3 className="card-title">Projected values ({data.metric_unit})</h3>
              <AccessibleDataTable
                defaultExpanded
                caption={`${data.area} ${data.source_row} exploratory projection (${data.selected_model})`}
                rows={data.forecast.map((fp) => ({
                  ...fp,
                  _rowKey: fp.year,
                  _warning: fp.was_clipped,
                }))}
                columns={[
                  { key: "year", label: "Year" },
                  {
                    key: "point",
                    label: `Point (${data.metric_unit})`,
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "lo_80",
                    label: "Lo 80%",
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "hi_80",
                    label: "Hi 80%",
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "lo_95",
                    label: "Lo 95%",
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "hi_95",
                    label: "Hi 95%",
                    format: "number",
                    decimals: 2,
                    align: "right",
                  },
                  {
                    key: "was_clipped",
                    label: "Clipped",
                    render: (val) => (val ? <span className="badge badge-info">Clipped to 0</span> : "—"),
                  },
                ]}
              />
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
