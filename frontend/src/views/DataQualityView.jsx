import React, { useEffect, useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  fetchDatabaseStatus,
  fetchDataQuality,
  fetchIssueDetail,
  fetchSyncStatus,
  getExtractDownloadUrl,
  postSyncRefresh,
} from "../api/client";
import { formatBytes, formatNumber } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import ChartExplainer from "../components/ChartExplainer";
import EntityIcon from "../components/EntityIcon";
import CoverageHeatmap from "../components/CoverageHeatmap";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const ISSUE_TYPE_BADGE = {
  Anomaly: "badge-danger",
  Limitation: "badge-warn",
  "User trap": "badge-info",
  "Anomaly (product idea)": "badge-muted",
};

function IssueDiagnosticPanel({ issueNumber, onSelectIssue, onClose }) {
  const detailQuery = useApiQuery(
    (signal) => fetchIssueDetail(issueNumber, signal),
    [issueNumber],
    issueNumber !== null
  );

  if (issueNumber === null) return null;

  const d = detailQuery.data;
  const chart = d?.chart;

  return (
    <div
      className="issue-diag-panel"
      role="region"
      aria-label={`Full diagnosis for issue number ${issueNumber}`}
    >
      <div className="chart-header">
        <div>
          <h4 className="card-title" style={{ marginBottom: "2px" }}>
            {d ? `Issue #${d.issue.number}: ${d.issue.title}` : `Loading Issue #${issueNumber}…`}
          </h4>
          {d ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "4px" }}>
              <span className={`badge ${ISSUE_TYPE_BADGE[d.issue.issue_type] || "badge-muted"}`}>
                {d.issue.issue_type}
              </span>
              <span className="badge badge-muted">{d.issue.severity}</span>
              <code>{d.issue.issue_id}</code>
            </div>
          ) : null}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
          <button
            type="button"
            className="btn"
            disabled={issueNumber <= 1}
            onClick={() => onSelectIssue(issueNumber - 1)}
          >
            ← Prev
          </button>
          <button
            type="button"
            className="btn"
            disabled={issueNumber >= 20}
            onClick={() => onSelectIssue(issueNumber + 1)}
          >
            Next →
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {detailQuery.loading && !d ? <LoadingState message={`Loading diagnosis for #${issueNumber}…`} /> : null}
      {detailQuery.error ? <ErrorState error={detailQuery.error} onRetry={detailQuery.refetch} /> : null}

      {d && !detailQuery.error ? (
        <>
          <div className="diag-meta-grid">
            <div className="diag-box">
              <h4>What happens in the data</h4>
              <p>{d.what_happens}</p>
            </div>
            <div className="diag-box">
              <h4>Why it matters</h4>
              <p>{d.why_it_matters}</p>
            </div>
            <div className="diag-box">
              <h4>How this explorer solves it</h4>
              <p>{d.solution_implemented}</p>
            </div>
            <div className="diag-box">
              <h4>Methodology &amp; context</h4>
              <p>{d.methodology_context}</p>
            </div>
          </div>

          {chart && chart.data?.length > 0 ? (
            <div className="card" style={{ padding: "14px 16px" }}>
              <h5 className="card-title">{chart.title}</h5>
              <p className="card-subtitle">{chart.subtitle}</p>
              <div className="chart-container" style={{ height: "300px" }}>
                <ResponsiveContainer width="100%" height="100%">
                  {chart.chart_type === "line" ? (
                    <LineChart data={chart.data} margin={{ top: 10, right: 16, bottom: 16, left: 6 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                      <XAxis dataKey={chart.x_key} tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 2),
                          name,
                        ]}
                      />
                      <Legend />
                      {chart.series.map((s) => (
                        <Line
                          key={s.key}
                          type="monotone"
                          dataKey={s.key}
                          name={s.label}
                          stroke={s.color || "#38bdf8"}
                          strokeWidth={2.2}
                          dot={false}
                        />
                      ))}
                    </LineChart>
                  ) : chart.chart_type === "composed" ? (
                    <ComposedChart data={chart.data} margin={{ top: 10, right: 16, bottom: 16, left: 6 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                      <XAxis dataKey={chart.x_key} tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="left" tick={{ fontSize: 11 }} />
                      <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 2),
                          name,
                        ]}
                      />
                      <Legend />
                      {chart.series.map((s, idx) =>
                        s.type === "line" ? (
                          <Line
                            key={s.key}
                            yAxisId={idx === 0 ? "left" : "right"}
                            type="monotone"
                            dataKey={s.key}
                            name={s.label}
                            stroke={s.color || "#38bdf8"}
                            strokeWidth={2.2}
                            dot={false}
                          />
                        ) : (
                          <Bar
                            key={s.key}
                            yAxisId="left"
                            dataKey={s.key}
                            name={s.label}
                            fill={s.color || "#d99b26"}
                          />
                        )
                      )}
                    </ComposedChart>
                  ) : (
                    <BarChart data={chart.data} margin={{ top: 10, right: 16, bottom: 34, left: 6 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d6" />
                      <XAxis
                        dataKey={chart.x_key}
                        tick={{ fontSize: 10 }}
                        interval={0}
                        angle={chart.data.length > 5 ? -22 : 0}
                        textAnchor={chart.data.length > 5 ? "end" : "middle"}
                      />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        formatter={(val, name) => [
                          val === null || val === undefined ? "—" : formatNumber(val, 2),
                          name,
                        ]}
                      />
                      <Legend />
                      {chart.series.map((s) => (
                        <Bar
                          key={s.key}
                          dataKey={s.key}
                          name={s.label}
                          fill={s.color || "#38bdf8"}
                        />
                      ))}
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
              <ChartExplainer
                measures={chart.story.measures}
                solves={chart.story.solves}
                shows={chart.story.shows}
                watchOuts={chart.story.watch_outs}
              />
            </div>
          ) : null}

          {d.table_rows && d.table_rows.length > 0 ? (
            <AccessibleDataTable
              defaultExpanded
              caption={d.table_caption}
              columns={d.table_columns}
              rows={d.table_rows}
            />
          ) : null}
        </>
      ) : null}
    </div>
  );
}

export default function DataQualityView({ onDataSynced } = {}) {
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [extractScope, setExtractScope] = useState("countries");
  const [extractYear, setExtractYear] = useState(2024);
  const [extractYearInitialized, setExtractYearInitialized] = useState(false);
  const [selectedIssue, setSelectedIssue] = useState(1);
  const [syncing, setSyncing] = useState(false);
  const [syncActionError, setSyncActionError] = useState(null);
  const [syncOverride, setSyncOverride] = useState(null);

  const { data, loading, error, refetch } = useApiQuery((signal) => fetchDataQuality(signal), []);
  const syncQuery = useApiQuery((signal) => fetchSyncStatus(signal), []);
  const dbQuery = useApiQuery((signal) => fetchDatabaseStatus(signal), []);

  const syncInfo = syncOverride || syncQuery.data;
  const dbInfo = dbQuery.data;

  useEffect(() => {
    const covYearMax = data?.validation?.coverage?.year_max;
    if (!extractYearInitialized && typeof covYearMax === "number") {
      setExtractYear(covYearMax - 1);
      setExtractYearInitialized(true);
    }
  }, [data, extractYearInitialized]);

  const handleSyncNow = async () => {
    setSyncing(true);
    setSyncActionError(null);
    try {
      const updated = await postSyncRefresh();
      setSyncOverride(updated);
      refetch();
      syncQuery.refetch();
      dbQuery.refetch();
      if (updated.status === "synced") {
        onDataSynced?.();
      }
    } catch (err) {
      setSyncActionError(err?.message || "Sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  const filteredIssues = useMemo(() => {
    const items = data?.validation?.issues_register || [];
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (typeFilter !== "ALL" && item.issue_type !== typeFilter) return false;
      if (
        q &&
        !item.title.toLowerCase().includes(q) &&
        !item.description.toLowerCase().includes(q) &&
        !item.issue_id.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, typeFilter, search]);

  if (loading && !data) return <LoadingState message="Loading validation report…" />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;
  if (!data) return null;

  const val = data.validation;
  const prov = val.provenance;
  const cov = val.coverage;
  const yoy = val.yoy_reconciliation;

  const SYNC_STATUS_BADGE = {
    synced: { cls: "badge-ok", label: "Synced" },
    up_to_date: { cls: "badge-ok", label: "Up to date" },
    idle: { cls: "badge-info", label: "Ready" },
    not_configured: { cls: "badge-warn", label: "Key not configured" },
    error: { cls: "badge-danger", label: "Sync error" },
  };
  const syncBadge = SYNC_STATUS_BADGE[syncInfo?.status] || {
    cls: "badge-muted",
    label: syncQuery.loading ? "Checking…" : "Unavailable",
  };

  return (
    <section aria-labelledby="dq-heading">
      <div className="view-header">
        <h2 id="dq-heading" className="view-title">
          Data Quality &amp; 20-Problem Diagnostic Lab
        </h2>
        <p className="view-lead">
          Transparency is a headline feature of this explorer. Click any of the 20 problems below
          for its full diagnosis, engineering solution, live diagnostic chart, and evidence table.
        </p>
      </div>

      <div className="banner banner-info" role="note">
        <strong>Notice:</strong> {val.disclaimer}{" "}
        <a href={val.dataset_url} target="_blank" rel="noreferrer">
          Dataset page
        </a>{" "}
        ·{" "}
        <a href={val.methodology_url} target="_blank" rel="noreferrer">
          Methodology PDF
        </a>{" "}
        · Licence: <strong>{val.license}</strong>
      </div>

      {/* Live Ember Data API Sync */}
      <div className="card" style={{ marginBottom: "18px" }} role="region" aria-label="Live Ember API sync status">
        <div className="chart-header">
          <div>
            <h3 className="card-title">
              Live Ember API Sync{" "}
              <span className={`badge ${syncBadge.cls}`} style={{ verticalAlign: "middle", marginLeft: "6px" }}>
                {syncBadge.label}
              </span>
            </h3>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              {syncInfo?.auto_sync_enabled
                ? `Automatically checks Ember's live API on startup and every ${syncInfo.interval_hours}h so new annual releases (such as ${cov.year_max + 1}+) ingest automatically.`
                : "Manual sync mode enabled. Trigger a check below to fetch newly published years from Ember."}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleSyncNow}
            disabled={syncing}
          >
            {syncing ? "Syncing…" : "Sync with Ember API Now"}
          </button>
        </div>

        {syncActionError ? (
          <div className="banner banner-warn" role="alert" style={{ marginTop: "10px" }}>
            <strong>Sync request failed:</strong> {syncActionError}
          </div>
        ) : null}

        {syncInfo?.last_error ? (
          <div className="banner banner-warn" role="note" style={{ marginTop: "10px" }}>
            <strong>Last sync note:</strong> {syncInfo.last_error}
          </div>
        ) : null}

        {syncInfo ? (
          <div className="secondary-kpi-grid" style={{ marginTop: "12px", marginBottom: 0 }}>
            <div className="diag-box">
              <h4>Local dataset years</h4>
              <p className="num">
                {syncInfo.local_year_min ?? cov.year_min}–{syncInfo.local_year_max ?? cov.year_max}
                {syncInfo.using_synced_dataset ? " (live overlay active)" : " (baseline CSV)"}
              </p>
            </div>
            <div className="diag-box">
              <h4>Ember API latest year</h4>
              <p className="num">
                {syncInfo.api_latest_year ?? "Not checked yet"}
                {syncInfo.api_available_years?.length
                  ? ` (${syncInfo.api_available_years.length} years)`
                  : ""}
              </p>
            </div>
            <div className="diag-box">
              <h4>Last checked (UTC)</h4>
              <p className="num">{syncInfo.last_checked_utc || "—"}</p>
            </div>
            <div className="diag-box">
              <h4>Last sync changes</h4>
              <p className="num">
                +{syncInfo.rows_added} added · {syncInfo.rows_updated} updated
                {syncInfo.last_synced_utc ? ` · ${syncInfo.last_synced_utc}` : ""}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* Persistent SQLite Database & Saved Progress */}
      {dbInfo ? (
        <div className="card" style={{ marginBottom: "18px" }}>
          <div className="chart-header">
            <div>
              <h3 className="card-title" style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                Persistent Database &amp; Saved Progress
                <span className={`badge ${dbInfo.db_exists ? "badge-ok" : "badge-info"}`}>
                  {dbInfo.engine.toUpperCase()}
                </span>
              </h3>
              <p className="card-subtitle" style={{ marginBottom: 0 }}>
                All electricity records, forecast runs, Ask-the-Data queries, and Ember API sync
                events are persisted locally in <code>{dbInfo.db_file}</code>.
              </p>
            </div>
          </div>
          <div className="diag-grid">
            <div className="diag-box">
              <h4>Electricity records stored</h4>
              <p className="num">{formatNumber(dbInfo.electricity_records_count, 0)} rows</p>
            </div>
            <div className="diag-box">
              <h4>Database file size</h4>
              <p className="num">{formatBytes(dbInfo.db_size_bytes)}</p>
            </div>
            <div className="diag-box">
              <h4>Saved forecast runs</h4>
              <p className="num">{formatNumber(dbInfo.saved_forecast_runs, 0)}</p>
            </div>
            <div className="diag-box">
              <h4>Saved Ask queries &amp; syncs</h4>
              <p className="num">
                {formatNumber(dbInfo.saved_ask_queries, 0)} asks ·{" "}
                {formatNumber(dbInfo.saved_sync_events, 0)} syncs
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Provenance & counts */}
      <div className="two-col-grid" style={{ marginBottom: "18px" }}>
        <div className="card">
          <h3 className="card-title">File provenance</h3>
          <table className="data-table">
            <tbody>
              <tr>
                <th scope="row">File name</th>
                <td className="num">{prov.file_name}</td>
              </tr>
              <tr>
                <th scope="row">Size</th>
                <td className="num">
                  {formatBytes(prov.size_bytes)} ({formatNumber(prov.size_bytes, 0)} bytes)
                </td>
              </tr>
              <tr>
                <th scope="row">SHA-256</th>
                <td style={{ fontFamily: "var(--font-mono)", fontSize: "0.75rem", wordBreak: "break-all" }}>
                  {prov.sha256}
                </td>
              </tr>
              <tr>
                <th scope="row">Download date</th>
                <td className="num">{prov.download_date}</td>
              </tr>
              <tr>
                <th scope="row">Loaded at (UTC)</th>
                <td className="num">{prov.loaded_at_utc}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3 className="card-title">Dataset summary</h3>
          <table className="data-table">
            <tbody>
              <tr>
                <th scope="row">Rows / Columns</th>
                <td className="num">
                  {formatNumber(cov.row_count, 0)} / {cov.column_count}
                </td>
              </tr>
              <tr>
                <th scope="row">Areas (countries / regions)</th>
                <td className="num">
                  {cov.area_count} ({cov.country_count} / {cov.region_count})
                </td>
              </tr>
              <tr>
                <th scope="row">Year range / sources</th>
                <td className="num">
                  {cov.year_min}–{cov.year_max} / {cov.source_count} sources
                </td>
              </tr>
              <tr>
                <th scope="row">Duplicate natural keys</th>
                <td className="num">{cov.duplicate_key_row_count}</td>
              </tr>
              <tr>
                <th scope="row">Capacity FP-noise rounded</th>
                <td className="num">{formatNumber(cov.capacity_fp_noise_count, 0)}</td>
              </tr>
              <tr>
                <th scope="row">All reconciliations</th>
                <td>
                  <span className={`badge ${val.all_reconciliations_passed ? "badge-ok" : "badge-danger"}`}>
                    {val.all_reconciliations_passed ? "PASS" : "CHECK EXCEPTIONS"}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Coverage heatmap */}
      <div className="card">
        <h3 className="card-title">Coverage heatmap (year × electricity source)</h3>
        <p className="card-subtitle">
          Hover or focus any cell to inspect how many areas report that source in that year. Notice
          the sharp jump in 2000 and the partial coverage cliff in {cov.year_max}.
        </p>
        <CoverageHeatmap sourcesPerYear={cov.sources_per_year} sources={data.source_dimension} />
        <ChartExplainer
          measures={`Count of distinct countries and regions reporting each of the 17 electricity sources per calendar year (${cov.year_min}–${cov.year_max}).`}
          solves="Makes panel-coverage cliffs visible immediately so analysts never confuse new countries joining the file with real electricity growth."
          shows={`Spans ${cov.year_min}–${cov.year_max} across ${cov.area_count} areas (${cov.country_count} countries, ${cov.region_count} regions).`}
          watchOuts={`Darker cells mean fuller coverage; pale cells pre-2000 and in ${cov.year_max} signal incomplete panels where fixed-panel mode should be used.`}
        />
      </div>

      {/* 20-item Interactive Issues Register */}
      <div className="card stack-gap">
        <div className="chart-header">
          <div>
            <h3 className="card-title">Issues Register (20 named checks)</h3>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              Showing {filteredIssues.length} of {val.issues_register.length} items. Click any card
              to open its full diagnosis, chart, solution, and evidence table.
            </p>
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px" }}>
            <div className="control-group" style={{ minWidth: "160px" }}>
              <label htmlFor="issue-type-filter">Filter by type</label>
              <select
                id="issue-type-filter"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
              >
                <option value="ALL">All types</option>
                <option value="Anomaly">Anomaly</option>
                <option value="Limitation">Limitation</option>
                <option value="User trap">User trap</option>
                <option value="Anomaly (product idea)">Product idea</option>
              </select>
            </div>
            <div className="control-group" style={{ minWidth: "190px" }}>
              <label htmlFor="issue-search">Search issues</label>
              <input
                id="issue-search"
                type="search"
                placeholder="e.g. bioenergy, Net imports…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>

        <IssueDiagnosticPanel
          issueNumber={selectedIssue}
          onSelectIssue={setSelectedIssue}
          onClose={() => setSelectedIssue(null)}
        />

        <div style={{ marginTop: "12px" }}>
          {filteredIssues.map((item) => {
            const isSelected = selectedIssue === item.number;
            return (
              <article
                key={item.issue_id}
                className={`issue-card clickable${isSelected ? " selected" : ""}`}
                onClick={() => setSelectedIssue(item.number)}
              >
                <div className="issue-head">
                  <span className="num" style={{ fontWeight: 700, color: "var(--text-muted)" }}>
                    #{item.number}
                  </span>
                  <span className={`badge ${ISSUE_TYPE_BADGE[item.issue_type] || "badge-muted"}`}>
                    {item.issue_type}
                  </span>
                  <span className="badge badge-muted">{item.severity}</span>
                  {item.row_count !== null && item.row_count !== undefined ? (
                    <span className="badge badge-accent num">
                      {formatNumber(item.row_count, 0)} rows
                    </span>
                  ) : null}
                  {item.area_count !== null && item.area_count !== undefined ? (
                    <span className="badge badge-accent num">
                      {formatNumber(item.area_count, 0)} areas
                    </span>
                  ) : null}
                  <span className="issue-title">{item.title}</span>
                </div>
                <p className="issue-desc">{item.description}</p>
                <div style={{ marginTop: "8px" }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedIssue(item.number);
                    }}
                    aria-pressed={isSelected}
                  >
                    {isSelected
                      ? "Showing full diagnosis above"
                      : "Inspect full diagnosis, chart & table →"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Reconciliation checks */}
      <div className="card stack-gap">
        <h3 className="card-title">Accounting &amp; YoY reconciliation checks</h3>
        <p className="card-subtitle">
          Published Generation YoY (TWh): <strong>{formatNumber(yoy.comparable_count, 0)}</strong>{" "}
          comparable rows, <strong>{yoy.mismatch_count}</strong> mismatches, max diff{" "}
          <strong>{formatNumber(yoy.max_abs_diff, 6)}</strong> TWh (
          <strong>{yoy.passed ? "PASS" : "FAIL"}</strong>).
        </p>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Check</th>
                <th scope="col">Description</th>
                <th scope="col" className="align-right">
                  Checked
                </th>
                <th scope="col" className="align-right">
                  Exceptions
                </th>
                <th scope="col" className="align-right">
                  Max |diff|
                </th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {[...val.reconciliation_checks, ...val.non_negativity_checks].map((chk) => (
                <tr key={chk.check_id}>
                  <td>
                    <span className="entity-cell">
                      <EntityIcon type="check" name={chk.check_id} size="sm" />
                      <code>{chk.check_id}</code>
                    </span>
                  </td>
                  <td>
                    {chk.description}
                    {chk.notes ? (
                      <div style={{ fontSize: "0.78rem", color: "var(--text-muted)" }}>{chk.notes}</div>
                    ) : null}
                  </td>
                  <td className="align-right num">{formatNumber(chk.checked_count, 0)}</td>
                  <td className="align-right num">{chk.exception_count}</td>
                  <td className="align-right num">
                    {chk.max_abs_diff === null ? "—" : `${formatNumber(chk.max_abs_diff, 4)} ${chk.unit}`}
                  </td>
                  <td>
                    <span className={`badge ${chk.passed ? "badge-ok" : "badge-danger"}`}>
                      {chk.passed ? "PASS" : "FAIL"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Source role dimension & KPI mapping */}
      <div className="two-col-grid stack-gap">
        <div className="card">
          <h3 className="card-title">Source role dimension (17 labels)</h3>
          <p className="card-subtitle">
            Single source of truth used in every query. Note that <code>Net imports</code> is marked{" "}
            <code>FALSE</code> in Ember&apos;s <code>Is aggregated source</code> column.
          </p>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Role</th>
                  <th scope="col">Ember is_agg</th>
                </tr>
              </thead>
              <tbody>
                {data.source_dimension.map((s) => (
                  <tr key={s.source} className={s.source === "Net imports" ? "row-warning" : undefined}>
                    <td>
                      <strong>{s.source}</strong>
                    </td>
                    <td>
                      <code>{s.row_type}</code>
                    </td>
                    <td>
                      <code>{String(s.expected_is_aggregated)}</code>
                      {s.source === "Net imports" ? (
                        <span className="badge badge-warn" style={{ marginLeft: "6px" }}>
                          Trap
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title">KPI row mapping &amp; null rates</h3>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">KPI</th>
                  <th scope="col">Row used</th>
                  <th scope="col">Unit</th>
                </tr>
              </thead>
              <tbody>
                {data.kpi_row_mapping.map((k) => (
                  <tr key={k.kpi}>
                    <td>
                      <strong>{k.kpi}</strong>
                    </td>
                    <td>
                      <code>{k.source_row}</code>
                    </td>
                    <td>{k.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h4 style={{ margin: "16px 0 8px", fontSize: "0.9rem" }}>Column null rates (%)</h4>
          {Object.entries(cov.null_rates_by_column).map(([col, pct]) => (
            <div key={col} className="null-bar-row">
              <code>{col}</code>
              <div className="null-bar-track" aria-hidden="true">
                <div className="null-bar-fill" style={{ width: `${Math.min(100, pct)}%` }} />
              </div>
              <span className="num" style={{ textAlign: "right" }}>
                {formatNumber(pct, 1)}%
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Documented derived extract download */}
      <div className="card stack-gap">
        <h3 className="card-title">Download documented derived extract</h3>
        <p className="card-subtitle">
          Exports a single-year, single-scope curated CSV. Transformations applied to this extract:
        </p>
        <ul style={{ margin: "0 0 14px", paddingLeft: "20px", fontSize: "0.86rem", color: "var(--text-secondary)" }}>
          {data.extract_transformations.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <div className="controls-bar" style={{ marginBottom: 0 }}>
          <div className="control-group">
            <label htmlFor="ext-scope">Scope</label>
            <select
              id="ext-scope"
              value={extractScope}
              onChange={(e) => setExtractScope(e.target.value)}
            >
              <option value="countries">Countries only</option>
              <option value="regions">Regions only</option>
            </select>
          </div>
          <div className="control-group" style={{ minWidth: "100px" }}>
            <label htmlFor="ext-year">Year</label>
            <input
              id="ext-year"
              type="number"
              min={cov.year_min}
              max={cov.year_max}
              value={extractYear}
              onChange={(e) => setExtractYear(Number(e.target.value))}
            />
          </div>
          <a
            className="btn btn-primary"
            href={getExtractDownloadUrl({ area_scope: extractScope, year: extractYear })}
            download
          >
            Download CSV extract
          </a>
        </div>
      </div>

      {/* About & AI-use disclosure */}
      <div className="card stack-gap">
        <h3 className="card-title">About this explorer &amp; AI-use disclosure</h3>
        <p className="issue-desc" style={{ marginBottom: "8px" }}>
          This is an independent, open-source portfolio exploration of{" "}
          <a href={val.dataset_url} target="_blank" rel="noreferrer">
            Ember&apos;s Yearly Electricity Data
          </a>{" "}
          ({val.license}). It is <strong>not</strong> an official Ember product, endorsement, or
          audit, and Ember revises its published releases over time.
        </p>
        <p className="issue-desc">
          <strong>AI-use statement:</strong> AI coding tools assisted in writing pipeline, API, UI,
          and test code. Every number and rule was verified via automated checks: all{" "}
          {formatNumber(cov.row_count, 0)} rows
          reconciled against Ember&apos;s totals and published YoY values, known-answer tests,
          synthetic edge-case tests (double counting, series breaks, tiny systems, random-walk
          forecast gating, and free-text refusals), Ruff linting, Vitest UI tests, headless Chrome
          rendering checks, and manual review of outputs.
        </p>
      </div>
    </section>
  );
}
