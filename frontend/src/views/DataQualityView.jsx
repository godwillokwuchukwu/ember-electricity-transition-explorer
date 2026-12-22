import React, { useMemo, useState } from "react";
import { fetchDataQuality, getExtractDownloadUrl } from "../api/client";
import { formatBytes, formatNumber } from "../api/formatters";
import CoverageHeatmap from "../components/CoverageHeatmap";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const ISSUE_TYPE_BADGE = {
  Anomaly: "badge-danger",
  Limitation: "badge-warn",
  "User trap": "badge-info",
  "Anomaly (product idea)": "badge-muted",
};

export default function DataQualityView() {
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [extractScope, setExtractScope] = useState("countries");
  const [extractYear, setExtractYear] = useState(2024);

  const { data, loading, error, refetch } = useApiQuery((signal) => fetchDataQuality(signal), []);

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

  return (
    <section aria-labelledby="dq-heading">
      <div className="view-header">
        <h2 id="dq-heading" className="view-title">
          Data Quality &amp; Methodology
        </h2>
        <p className="view-lead">
          Transparency is a headline feature of this explorer. Every reconciliation, coverage gap,
          source role, and flagged anomaly is surfaced here without deleting or inventing values.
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
          the sharp jump in 2000 and the partial coverage cliff in 2025.
        </p>
        <CoverageHeatmap sourcesPerYear={cov.sources_per_year} sources={data.source_dimension} />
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
                    <code>{chk.check_id}</code>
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

      {/* 20-item Issues Register */}
      <div className="card stack-gap">
        <div className="chart-header">
          <div>
            <h3 className="card-title">Issues Register (20 named checks)</h3>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              Showing {filteredIssues.length} of {val.issues_register.length} items.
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

        <div style={{ marginTop: "12px" }}>
          {filteredIssues.map((item) => (
            <article key={item.issue_id} className="issue-card">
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
              {item.recommendation ? (
                <p className="issue-desc" style={{ marginTop: "4px" }}>
                  <strong>Handling:</strong> {item.recommendation}
                </p>
              ) : null}
              {(item.examples && item.examples.length > 0) ||
              (item.metrics && Object.keys(item.metrics).length > 0) ? (
                <details className="issue-details">
                  <summary>View metrics &amp; example rows</summary>
                  <pre className="code-block">
                    {JSON.stringify(
                      { metrics: item.metrics, examples: item.examples },
                      null,
                      2
                    )}
                  </pre>
                </details>
              ) : null}
            </article>
          ))}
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
          and test code. Every number and rule was verified via automated checks: all 104,169 rows
          reconciled against Ember&apos;s totals and published YoY values, known-answer tests,
          synthetic edge-case tests (double counting, series breaks, tiny systems, random-walk
          forecast gating, and free-text refusals), Ruff linting, Vitest UI tests, and manual
          review of outputs.
        </p>
      </div>
    </section>
  );
}
