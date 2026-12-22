import React, { Suspense, lazy } from "react";
import { fetchOverview } from "../api/client";
import { formatNumber, formatPct } from "../api/formatters";
import ChartExplainer from "../components/ChartExplainer";
import { LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const ElectricityFlow3D = lazy(() => import("../components/ElectricityFlow3D"));

const EMBER_PILLARS = [
  {
    title: "Global & Regional Electricity Reviews",
    body: "Aggregates official generation, demand, and emissions data across 200+ countries from 70+ national TSOs, statistical offices, ENTSO-E, Eurostat, EIA, and Energy Institute.",
  },
  {
    title: "Solar & Wind Momentum",
    body: "Tracks how rapidly scaling solar and wind meet net global electricity demand growth — including behind-the-meter distributed solar capacity scaling and AC vs DC distinctions.",
  },
  {
    title: "Grids, Batteries & Clean Flexibility",
    body: "Highlights the shift beyond generation alone: transmission interconnections, utility-scale battery storage, and shifting daytime solar into round-the-clock clean electricity.",
  },
  {
    title: "Electrification & Weather Context",
    body: "Separates structural electrification demand (EVs, heat pumps, data centres) from weather-driven temperature spikes like cooling loads during heatwaves.",
  },
  {
    title: "Coal Mine Methane & Lifecycle Emissions",
    body: "Models CO₂-equivalent power emissions across fuel lifecycles and tracks coal mine methane — one of the fastest levers to slow near-term global heating.",
  },
];

const MODULE_CARDS = [
  { id: "overview", title: "Overview", desc: "Headline KPIs, definitions, annotations & fixed-panel summary." },
  { id: "mix", title: "Electricity Mix", desc: "Mutually exclusive 9-fuel or Fossil+Clean views without double counting." },
  { id: "geography", title: "Geography", desc: "Countries vs regions separation, tiny-system toggle & lazy ISO-3 map." },
  { id: "emissions", title: "Emissions", desc: "Modelled lifecycle MtCO₂e, intensity & methodology caveats." },
  { id: "capacity", title: "Capacity", desc: "GW vs TWh with fuel-only rough annual utilisation proxy & anomaly flags." },
  { id: "forecast", title: "Forecast Lab", desc: "Chronological backtesting with honest 'insufficient evidence' gating." },
  { id: "quality", title: "20-Problem Diagnosis", desc: "Interactive Data Quality lab — click any of the 20 issues for charts & tables." },
  { id: "ask", title: "Ask the Data", desc: "Deterministic analyst panel with exact formulas & honest refusals." },
];

export default function HomeView({ onNavigate }) {
  const worldQuery = useApiQuery(
    (signal) =>
      fetchOverview(
        { area: "World", year: 2025, compare_year: 2024, fixed_panel: true },
        signal
      ),
    []
  );

  const w = worldQuery.data;
  const k = w?.kpis;

  return (
    <section aria-labelledby="home-heading">
      {/* Editorial Hero */}
      <div className="hero-panel">
        <div className="hero-copy">
          <span className="badge badge-accent">Independent Explorer · Ember CC BY 4.0 Data</span>
          <h2 id="home-heading" className="hero-title">
            Understanding the global electricity transition — honestly and transparently
          </h2>
          <p className="hero-lead">
            An interactive analytics workspace built on Ember&apos;s open Yearly Electricity Data
            (1985–2025, 104,169 rows). Every chart explains what it measures, the problem it solves,
            and how to read it safely — paired with a clickable{" "}
            <strong>20-problem diagnostic lab</strong>.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate("overview")}
            >
              Explore World Overview
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("quality")}>
              Open 20-Problem Diagnosis
            </button>
            <button type="button" className="btn" onClick={() => onNavigate("ask")}>
              Ask the Data
            </button>
          </div>
          <p className="hero-disclaimer">
            Independent portfolio project — <strong>not</strong> an official Ember product,
            endorsement, or audit. Data:{" "}
            <a href="https://ember-energy.org/" target="_blank" rel="noreferrer">
              ember-energy.org
            </a>{" "}
            ·{" "}
            <a href="https://x.com/ember_energy" target="_blank" rel="noreferrer">
              @ember_energy on X
            </a>
            .
          </p>
        </div>
        <div className="hero-media">
          <img
            src="/images/ember-transition-hero.jpg"
            alt="Original editorial illustration of solar arrays, offshore wind turbines, hydroelectric dam, grid battery storage, transmission towers, and a modern city skyline representing the clean electricity transition"
            className="hero-image"
          />
          <span className="hero-caption">
            Original editorial artwork depicting solar, wind, hydro, storage &amp; grid flow
          </span>
        </div>
      </div>

      {/* Live World Snapshot Strip */}
      {w ? (
        <div className="home-kpi-strip" role="region" aria-label="Live World 2025 snapshot">
          <div className="home-stat">
            <span className="kpi-label">World 2025 generation*</span>
            <strong className="num">{formatNumber(k.total_generation_twh, 0)} TWh</strong>
          </div>
          <div className="home-stat">
            <span className="kpi-label">Renewables vs Coal</span>
            <strong className="num">
              {formatPct(k.renewables_share_pct, 1)} vs {formatPct(k.coal_share_pct, 1)}
            </strong>
          </div>
          <div className="home-stat">
            <span className="kpi-label">Solar vs Wind</span>
            <strong className="num">
              {formatPct(k.solar_share_pct, 1)} vs {formatPct(k.wind_share_pct, 1)}
            </strong>
          </div>
          <div className="home-stat">
            <span className="kpi-label">Lifecycle intensity</span>
            <strong className="num">
              {formatNumber(k.emissions_intensity_gco2e_per_kwh, 0)} gCO₂e/kWh
            </strong>
          </div>
          <div className="home-stat">
            <span className="kpi-label">*2025 coverage</span>
            <strong className="num">
              {w.fixed_panel_summary?.country_count ?? 95} of 209 countries (provisional)
            </strong>
          </div>
        </div>
      ) : null}

      {/* Interactive 3D Electricity Flow */}
      <div className="card stack-gap">
        <div className="chart-header">
          <div>
            <h3 className="card-title">How electricity &amp; Ember&apos;s open data flow (Interactive 3D)</h3>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              Drag horizontally to rotate the 3D scene, pause/resume animation, or click any of the
              5 stages below to see how physical power flow maps to Ember&apos;s 17 source labels.
            </p>
          </div>
          <span className="badge badge-info">Three.js · Lazy-loaded</span>
        </div>

        <Suspense fallback={<LoadingState message="Loading interactive 3D electricity flow…" />}>
          <ElectricityFlow3D overview={w} onNavigate={onNavigate} />
        </Suspense>

        <ChartExplainer
          measures="Conceptual 3D system flow linking the 9 mutually exclusive generation fuels (scaled loosely to live World shares) through grid flexibility/storage into Demand, Net imports, and modelled lifecycle emissions."
          solves="Helps non-specialists see why fuels, subtotals, trade, and demand cannot be added together in a single spreadsheet SUM."
          shows={
            w
              ? `World 2025 provisional snapshot shows Clean at ${formatPct(k.clean_share_pct, 1)} (Renewables ${formatPct(k.renewables_share_pct, 1)} including Bioenergy) and Fossil at ${formatPct(k.fossil_share_pct, 1)}.`
              : "Connects generation sources through a central grid hub to demand, cross-border trade, and emissions."
          }
          watchOuts="This 3D scene is a conceptual educational diagram — use the analytical charts in Overview, Electricity Mix, and Data Quality for exact audited figures."
        />
      </div>

      {/* What Ember Does & How They Operate */}
      <div className="card stack-gap">
        <h3 className="card-title">About Ember &amp; how they operate</h3>
        <p className="card-subtitle">
          Summary synthesized from{" "}
          <a href="https://ember-energy.org/about/" target="_blank" rel="noreferrer">
            ember-energy.org
          </a>{" "}
          and public themes shared via{" "}
          <a href="https://x.com/ember_energy" target="_blank" rel="noreferrer">
            @ember_energy
          </a>
          . Ember publishes open, CC BY 4.0 data and research to accelerate the clean energy
          transition.
        </p>
        <div className="pillars-grid">
          {EMBER_PILLARS.map((pillar) => (
            <article key={pillar.title} className="pillar-card">
              <h4>{pillar.title}</h4>
              <p>{pillar.body}</p>
            </article>
          ))}
        </div>
      </div>

      {/* Explorer Directory */}
      <div className="card stack-gap">
        <h3 className="card-title">Explore the workspace</h3>
        <p className="card-subtitle">
          Jump straight into any analytical module — every chart includes structured business-analyst
          commentary and an accessible data table.
        </p>
        <div className="module-grid">
          {MODULE_CARDS.map((mod) => (
            <button
              key={mod.id}
              type="button"
              className="module-card"
              onClick={() => onNavigate(mod.id)}
            >
              <strong>{mod.title}</strong>
              <span>{mod.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
