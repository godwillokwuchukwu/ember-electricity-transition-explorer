import React, { useMemo, useRef, useState } from "react";
import { fetchAskPresets, postAskData } from "../api/client";
import { formatNumber } from "../api/formatters";
import AccessibleDataTable from "../components/AccessibleDataTable";
import AreaSelect from "../components/AreaSelect";
import CoverageBanner from "../components/CoverageBanner";
import { ErrorState, LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const CORE_QUESTION_TYPES = [
  { key: "largest_source_change", label: "Largest change by fuel (TWh)" },
  { key: "share_change_pp", label: "Share change (percentage points)" },
  { key: "top_areas_metric", label: "Top ranked areas for a metric" },
  { key: "year_to_year_comparison", label: "Year-to-year comparison (fixed panel)" },
  { key: "intensity_trend", label: "Emissions intensity trend" },
  { key: "coverage_summary", label: "Dataset coverage summary" },
  { key: "free_text", label: "Free-text question (strict router)" },
];

const DEEP_GROUPS = [
  "All",
  "Transition & Mix",
  "Emissions & Coal/Gas",
  "Capacity & Grid",
  "Data & Scope",
];

const RANKING_TYPES = new Set([
  "top_areas_metric",
  "fossil_growing_absolute",
  "emissions_change_drivers",
  "solar_growth_abs_vs_pct",
  "high_renewable_high_emissions",
  "capacity_vs_generation_growth",
  "capacity_added_fossil_unchanged",
  "import_dependent_systems",
  "bloc_patterns_oecd_g20",
  "transition_inequality_per_capita",
  "high_clean_low_headroom",
  "progress_vs_coverage_effect",
  "target_alignment_check",
]);

const SOURCE_TYPES = new Set([
  "share_change_pp",
  "top_areas_metric",
  "capacity_vs_generation_growth",
]);

const SCOPE_TYPES = new Set(["top_areas_metric", "high_renewable_high_emissions"]);

const TOPN_TYPES = new Set([
  "top_areas_metric",
  "fossil_growing_absolute",
  "emissions_change_drivers",
  "solar_growth_abs_vs_pct",
  "high_renewable_high_emissions",
  "capacity_vs_generation_growth",
  "capacity_added_fossil_unchanged",
  "import_dependent_systems",
  "high_clean_low_headroom",
  "bioenergy_materiality_in_clean",
]);

const TINY_TYPES = new Set([
  "top_areas_metric",
  "import_dependent_systems",
  "high_clean_low_headroom",
]);

const ANSWERABILITY_BADGE = {
  answered: { cls: "badge-ok", text: "Answerable in-file" },
  caveated: { cls: "badge-info", text: "Caveated / Descriptive" },
  external_data_required: { cls: "badge-warn", text: "Needs external data" },
};

export default function AskDataView({ filters }) {
  const answerRef = useRef(null);
  const [questionType, setQuestionType] = useState("largest_source_change");
  const [activePresetId, setActivePresetId] = useState(null);
  const [selectedGroup, setSelectedGroup] = useState("All");
  const [freeText, setFreeText] = useState("");
  const [area, setArea] = useState("World");
  const [areaScope, setAreaScope] = useState("countries");
  const [source, setSource] = useState("Coal");
  const [metric, setMetric] = useState("delta_twh");
  const [startYear, setStartYear] = useState(2015);
  const [endYear, setEndYear] = useState(filters?.provisional_year || 2025);
  const [topN, setTopN] = useState(5);
  const [includeTiny, setIncludeTiny] = useState(false);

  const [submitted, setSubmitted] = useState({
    question_type: "largest_source_change",
    free_text: null,
    area: "World",
    area_scope: "countries",
    source: "Coal",
    metric: "delta_twh",
    start_year: 2015,
    end_year: filters?.provisional_year || 2025,
    top_n: 5,
    include_tiny_systems: false,
  });

  const presetsQuery = useApiQuery((signal) => fetchAskPresets(signal), []);
  const answerQuery = useApiQuery(
    (signal) => postAskData(submitted, signal),
    [JSON.stringify(submitted)]
  );

  const { quickPresets, deepDivePresets } = useMemo(() => {
    const all = presetsQuery.data || [];
    return {
      quickPresets: all.filter((p) => p.category !== "deep_dive_20"),
      deepDivePresets: all.filter((p) => p.category === "deep_dive_20"),
    };
  }, [presetsQuery.data]);

  const filteredDeepDive = useMemo(() => {
    if (selectedGroup === "All") return deepDivePresets;
    return deepDivePresets.filter((p) => p.group === selectedGroup);
  }, [deepDivePresets, selectedGroup]);

  const yearOptions = useMemo(() => filters?.years || [], [filters]);
  const sourceOptions = useMemo(() => (filters?.sources || []).map((s) => s.source), [filters]);

  const applyPreset = (preset, shouldScroll = false) => {
    const d = preset.defaults || {};
    const next = {
      question_type: preset.question_type,
      free_text: d.free_text || null,
      area: d.area || area,
      area_scope: d.area_scope || areaScope,
      source: d.source || source,
      metric: d.metric || metric,
      start_year: d.start_year ?? startYear,
      end_year: d.end_year ?? endYear,
      top_n: d.top_n ?? topN,
      include_tiny_systems: Boolean(d.include_tiny_systems),
    };
    setActivePresetId(preset.id || null);
    setQuestionType(next.question_type);
    setFreeText(next.free_text || "");
    setArea(next.area);
    setAreaScope(next.area_scope);
    setSource(next.source);
    setMetric(next.metric);
    setStartYear(next.start_year);
    setEndYear(next.end_year);
    setTopN(next.top_n);
    setIncludeTiny(next.include_tiny_systems);
    setSubmitted(next);
    if (shouldScroll && typeof answerRef.current?.scrollIntoView === "function") {
      answerRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setActivePresetId(null);
    setSubmitted({
      question_type: questionType,
      free_text: questionType === "free_text" ? freeText : null,
      area,
      area_scope: areaScope,
      source,
      metric,
      start_year: Number(startYear),
      end_year: Number(endYear),
      top_n: Number(topN),
      include_tiny_systems: includeTiny,
    });
  };

  const data = answerQuery.data;

  const dynamicColumns = useMemo(() => {
    const rows = data?.supporting_rows || [];
    if (rows.length === 0) return [];
    return Object.keys(rows[0]).map((key) => {
      const sample = rows.find((r) => r[key] !== null && r[key] !== undefined)?.[key];
      const isNum =
        typeof sample === "number" &&
        key !== "year" &&
        key !== "last_observation_year" &&
        key !== "rank" &&
        key !== "area_count";
      const isRight =
        isNum ||
        key === "rank" ||
        key === "year" ||
        key === "last_observation_year" ||
        key === "area_count";
      return {
        key,
        label: key.replace(/_/g, " "),
        align: isRight ? "right" : "left",
        render: (val) => {
          if (val === null || val === undefined || val === "") return "—";
          if (typeof val === "boolean") return val ? "Yes" : "No";
          if (isNum) return formatNumber(val, 2);
          return String(val);
        },
      };
    });
  }, [data]);

  return (
    <section aria-labelledby="ask-heading">
      <div className="view-header">
        <h2 id="ask-heading" className="view-title">
          Ask the Data{" "}
          <span className="badge badge-ok" style={{ verticalAlign: "middle" }}>
            Deterministic · No paid API
          </span>
        </h2>
        <p className="view-lead">
          Guided analyst panel powered strictly by tested backend functions. Every answer includes
          its exact calculation, rows used, coverage, and fixed-panel status. Questions requiring
          missing external data (population, weather, or policy targets) are refused honestly.
        </p>
      </div>

      {/* Quick suggested clickable questions */}
      <div className="card" style={{ marginBottom: "16px", padding: "14px 16px" }}>
        <span className="control-label">Quick suggested questions</span>
        <div className="chip-row" role="group" aria-label="Suggested data questions">
          {quickPresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="chip"
              aria-pressed={activePresetId === preset.id}
              onClick={() => applyPreset(preset)}
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            className="chip"
            onClick={() =>
              applyPreset({
                id: "refusal_demo",
                question_type: "free_text",
                defaults: { free_text: "Why did coal generation fall?" },
              })
            }
          >
            Test refusal: &ldquo;Why did coal fall?&rdquo;
          </button>
        </div>
      </div>

      {/* 20 Energy Transition Analytical Questions Deck */}
      {deepDivePresets.length > 0 ? (
        <div className="card" style={{ marginBottom: "16px", padding: "16px 18px" }}>
          <div className="chart-header" style={{ marginBottom: "6px" }}>
            <div>
              <h3 className="card-title">
                20 Energy Transition Research Questions ({deepDivePresets.length})
              </h3>
              <p className="card-subtitle" style={{ marginBottom: 0 }}>
                Click any question card below to run a live, deterministic diagnosis directly on the
                loaded Ember dataset — complete with caveats, formulas, and honest refusals where
                external data is required.
              </p>
            </div>
            <div className="chip-row" role="group" aria-label="Filter 20 questions by topic">
              {DEEP_GROUPS.map((grp) => {
                const count =
                  grp === "All"
                    ? deepDivePresets.length
                    : deepDivePresets.filter((p) => p.group === grp).length;
                return (
                  <button
                    key={grp}
                    type="button"
                    className="chip"
                    aria-pressed={selectedGroup === grp}
                    onClick={() => setSelectedGroup(grp)}
                  >
                    {grp} ({count})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="ask-deck-grid" role="group" aria-label="20 analytical questions">
            {filteredDeepDive.map((preset) => {
              const badge =
                ANSWERABILITY_BADGE[preset.answerability] || ANSWERABILITY_BADGE.answered;
              const isActive = activePresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`ask-q-card ${isActive ? "active" : ""}`}
                  aria-pressed={isActive}
                  onClick={() => applyPreset(preset, true)}
                >
                  <div className="ask-q-head">
                    <span className="ask-q-num">Q{preset.number}</span>
                    <span className={`badge ${badge.cls}`}>{badge.text}</span>
                  </div>
                  <span className="ask-q-title">{preset.label}</span>
                  {preset.guidance ? <span className="ask-q-guidance">{preset.guidance}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <form
        className="controls-bar"
        onSubmit={handleSubmit}
        role="region"
        aria-label="Ask the Data controls"
      >
        <div className="control-group" style={{ minWidth: "270px" }}>
          <label htmlFor="ask-qtype">Question type</label>
          <select
            id="ask-qtype"
            value={questionType}
            onChange={(e) => setQuestionType(e.target.value)}
          >
            <optgroup label="Core templates">
              {CORE_QUESTION_TYPES.map((q) => (
                <option key={q.key} value={q.key}>
                  {q.label}
                </option>
              ))}
            </optgroup>
            {deepDivePresets.length > 0 ? (
              <optgroup label="20 Energy Transition Questions">
                {deepDivePresets.map((p) => (
                  <option key={p.id} value={p.question_type}>
                    #{p.number} · {p.label}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
        </div>

        {questionType === "free_text" ? (
          <div className="control-group" style={{ flex: "1 1 260px" }}>
            <label htmlFor="ask-text">Your question</label>
            <input
              id="ask-text"
              type="text"
              placeholder="e.g. Which source grew the most? or Why did coal fall?"
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
            />
          </div>
        ) : null}

        {!RANKING_TYPES.has(questionType) ? (
          <AreaSelect id="ask-area" value={area} onChange={setArea} filters={filters} />
        ) : null}

        {SCOPE_TYPES.has(questionType) ? (
          <div className="control-group">
            <label htmlFor="ask-scope">Scope</label>
            <select
              id="ask-scope"
              value={areaScope}
              onChange={(e) => setAreaScope(e.target.value)}
            >
              <option value="countries">Countries only</option>
              <option value="regions">Regions &amp; groups</option>
            </select>
          </div>
        ) : null}

        {SOURCE_TYPES.has(questionType) ? (
          <div className="control-group" style={{ minWidth: "150px" }}>
            <label htmlFor="ask-source">Source</label>
            <select id="ask-source" value={source} onChange={(e) => setSource(e.target.value)}>
              {sourceOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {questionType === "top_areas_metric" ? (
          <div className="control-group" style={{ minWidth: "160px" }}>
            <label htmlFor="ask-metric">Metric</label>
            <select id="ask-metric" value={metric} onChange={(e) => setMetric(e.target.value)}>
              <option value="generation_twh">Generation (TWh)</option>
              <option value="share_of_generation_pct">Share (%)</option>
              <option value="delta_twh">Change (TWh)</option>
              <option value="delta_pp">Change (pp)</option>
              <option value="emissions_mtco2e">Emissions (MtCO2e)</option>
              <option value="emissions_intensity_gco2e_per_kwh">Intensity (gCO2e/kWh)</option>
            </select>
          </div>
        ) : null}

        {TOPN_TYPES.has(questionType) ? (
          <div className="control-group" style={{ minWidth: "78px" }}>
            <label htmlFor="ask-topn">Top N</label>
            <input
              id="ask-topn"
              type="number"
              min={1}
              max={20}
              value={topN}
              onChange={(e) => setTopN(Math.max(1, Math.min(20, Number(e.target.value) || 5)))}
            />
          </div>
        ) : null}

        {TINY_TYPES.has(questionType) ? (
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={includeTiny}
              onChange={(e) => setIncludeTiny(e.target.checked)}
            />
            Include tiny (&lt;1 TWh)
          </label>
        ) : null}

        <div className="control-group" style={{ minWidth: "92px" }}>
          <label htmlFor="ask-start">Start yr</label>
          <select
            id="ask-start"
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

        <div className="control-group" style={{ minWidth: "92px" }}>
          <label htmlFor="ask-end">End yr</label>
          <select
            id="ask-end"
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

        <button type="submit" className="btn btn-primary" disabled={answerQuery.loading}>
          {answerQuery.loading ? "Computing…" : "Ask"}
        </button>
      </form>

      <div ref={answerRef}>
        {answerQuery.loading && !data ? (
          <LoadingState message="Computing deterministic answer…" />
        ) : null}
        {answerQuery.error ? (
          <ErrorState error={answerQuery.error} onRetry={answerQuery.refetch} />
        ) : null}

        {data && !answerQuery.error ? (
          <>
            <CoverageBanner coverage={data.coverage} label={data.question_label} />

            <div
              className={`card ${data.status === "unanswerable" ? "banner-warn" : ""}`}
              role={data.status === "unanswerable" ? "alert" : "region"}
              aria-label="Analyst answer"
            >
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
                <span
                  className={`badge ${data.status === "answered" ? "badge-ok" : "badge-warn"}`}
                >
                  {data.status === "answered" ? "Answered deterministically" : "Out of scope"}
                </span>
                <span className="badge badge-muted">
                  <code>{data.question_type}</code>
                </span>
                {data.fixed_panel_used ? (
                  <span className="badge badge-info">
                    Fixed panel ({data.fixed_panel_country_count ?? "—"} countries)
                  </span>
                ) : null}
              </div>

              <p style={{ fontSize: "1.05rem", fontWeight: 600, margin: "4px 0 12px" }}>
                {data.answer_text}
              </p>

              {data.missing_data_note ? (
                <p style={{ fontSize: "0.9rem", margin: "0 0 12px" }}>
                  <strong>What is missing from this dataset:</strong> {data.missing_data_note}
                </p>
              ) : null}

              <div className="code-block" style={{ marginBottom: "12px" }}>
                <strong>Calculation:</strong> {data.calculation}
              </div>

              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "10px 20px",
                  fontSize: "0.84rem",
                  color: "var(--text-secondary)",
                }}
              >
                <span>
                  <strong>Geography:</strong>{" "}
                  {data.geography?.area || data.geography?.area_scope || "—"}
                </span>
                <span>
                  <strong>Comparison years:</strong>{" "}
                  {data.comparison_years?.start_year ?? "—"} →{" "}
                  {data.comparison_years?.end_year ?? "—"}
                </span>
                <span>
                  <strong>Rows used role:</strong> <code>{data.rows_used?.role}</code> (
                  {data.rows_used?.row_count} rows)
                </span>
                <span>
                  <strong>Sources:</strong>{" "}
                  {data.rows_used?.sources?.length ? data.rows_used.sources.join(", ") : "none"}
                </span>
              </div>

              {data.caveats && data.caveats.length > 0 ? (
                <ul
                  style={{
                    margin: "12px 0 0",
                    paddingLeft: "20px",
                    fontSize: "0.84rem",
                    color: "var(--text-secondary)",
                  }}
                >
                  {data.caveats.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              ) : null}
            </div>

            {data.supporting_rows && data.supporting_rows.length > 0 ? (
              <div className="card stack-gap">
                <h3 className="card-title">Supporting rows</h3>
                <AccessibleDataTable
                  defaultExpanded
                  caption={`${data.question_label} supporting data`}
                  columns={dynamicColumns}
                  rows={data.supporting_rows}
                />
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}
