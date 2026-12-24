import React, { Suspense, lazy } from "react";
import { fetchMetadata, fetchOverview } from "../api/client";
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
  {
    id: "overview",
    title: "Overview",
    desc: "Headline KPIs, definitions, annotations & fixed-panel summary.",
  },
  {
    id: "mix",
    title: "Electricity Mix",
    desc: "Mutually exclusive 9-fuel or Fossil+Clean views without double counting.",
  },
  {
    id: "geography",
    title: "Geography",
    desc: "Countries vs regions separation, tiny-system toggle & lazy ISO-3 map.",
  },
  {
    id: "emissions",
    title: "Emissions",
    desc: "Modelled lifecycle MtCO₂e, intensity & methodology caveats.",
  },
  {
    id: "capacity",
    title: "Capacity",
    desc: "GW vs TWh with fuel-only rough annual utilisation proxy & anomaly flags.",
  },
  {
    id: "forecast",
    title: "Forecast Lab",
    desc: "Chronological backtesting with honest 'insufficient evidence' gating.",
  },
  {
    id: "quality",
    title: "20-Problem Diagnosis",
    desc: "Interactive Data Quality lab — click any of the 20 issues for charts & tables.",
  },
  {
    id: "ask",
    title: "Ask the Data",
    desc: "6 core templates + 20 interactive energy-transition questions with honest refusals.",
  },
];

export default function AboutEmberView({ onNavigate }) {
  const worldQuery = useApiQuery(
    (signal) => fetchOverview({ area: "World", fixed_panel: true }, signal),
    []
  );
  const metaQuery = useApiQuery((signal) => fetchMetadata(signal), []);

  const w = worldQuery.data;
  const k = w?.kpis;
  const meta = metaQuery.data;
  const countryCount = w?.fixed_panel_summary?.country_count ?? null;
  const latestYear = w?.year ?? meta?.provisional_year ?? null;
  const yearMin = meta?.year_range?.min ?? w?.coverage?.year_min ?? null;
  const totalAreas = meta?.area_counts?.total ?? null;
  const totalCountries = meta?.area_counts?.countries ?? null;

  return (
    <section aria-labelledby="about-heading">
      <div className="view-header">
        <h2 id="about-heading" className="view-title">
          About Ember &amp; How They Operate{" "}
          <span className="badge badge-accent" style={{ verticalAlign: "middle" }}>
            Independent · Ember CC BY 4.0 Data
          </span>
        </h2>
        <p className="view-lead">
          Ember is an independent global energy think tank that collects, harmonizes, and publishes
          open electricity data under CC BY 4.0 so researchers, journalists, and policymakers can
          track the shift from fossil fuels to clean power. This workspace is an{" "}
          <strong>independent portfolio exploration</strong> — not an official Ember product,
          endorsement, or audit.
        </p>
      </div>

      {/* Ember Mission & Original Editorial Artwork */}
      <div className="card">
        <div className="ember-showcase-split" style={{ marginBottom: 0 }}>
          <div>
            <h3 className="card-title">Open electricity data &amp; mission</h3>
            <p style={{ fontSize: "0.92rem", color: "var(--text-secondary)", marginTop: "6px" }}>
              Every figure in this explorer comes directly from Ember&apos;s Yearly Electricity Data
              release (
              {yearMin !== null && latestYear !== null ? `${yearMin}–${latestYear}` : "loading"},
              {" "}
              {totalAreas !== null ? `${totalAreas} countries and regions` : "all reported geographies"}
              ). Rather than hiding reporting gaps or rounding quirks, this workspace exposes source
              roles, fixed-panel coverage counts, provisional-year flags, and modelled emission
              assumptions side by side.
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginTop: "14px" }}>
              <a
                href="https://ember-energy.org/about/"
                target="_blank"
                rel="noreferrer"
                className="btn btn-primary"
              >
                Visit ember-energy.org ↗
              </a>
              <a
                href="https://ember-energy.org/data/yearly-electricity-data/"
                target="_blank"
                rel="noreferrer"
                className="btn"
              >
                Dataset Page (CC BY 4.0) ↗
              </a>
              <a
                href="https://x.com/ember_energy"
                target="_blank"
                rel="noreferrer"
                className="btn"
              >
                @ember_energy on X ↗
              </a>
            </div>
          </div>

          <div className="ember-artwork-frame">
            <img
              src="/images/ember-transition-hero.jpg"
              alt="Original editorial illustration of solar arrays, offshore wind turbines, hydroelectric dam, grid battery storage, transmission towers, and a modern city skyline representing the clean electricity transition"
              className="hero-image"
            />
            <span className="hero-caption">
              Original editorial illustration depicting solar, wind, hydro, storage &amp; grid flow
            </span>
          </div>
        </div>
      </div>

      {/* 5 Core Ember Research Pillars */}
      <div className="card stack-gap">
        <h3 className="card-title">Core areas Ember tracks &amp; publishes</h3>
        <p className="card-subtitle">
          Synthesized from public research themes at{" "}
          <a href="https://ember-energy.org/" target="_blank" rel="noreferrer">
            ember-energy.org
          </a>{" "}
          and{" "}
          <a href="https://x.com/ember_energy" target="_blank" rel="noreferrer">
            @ember_energy
          </a>
          .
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

      {/* Live World Snapshot Strip */}
      {w ? (
        <div className="home-kpi-strip" role="region" aria-label={`Live World ${latestYear} snapshot`}>
          <div className="home-stat">
            <span className="kpi-label">World {latestYear} generation*</span>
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
            <span className="kpi-label">
              *{latestYear !== null ? latestYear : "latest"} coverage
            </span>
            <strong className="num">
              {countryCount !== null && totalCountries !== null
                ? `${countryCount} of ${totalCountries} countries (provisional)`
                : "—"}
            </strong>
          </div>
        </div>
      ) : null}

      {/* Interactive 3D System Flow */}
      <div className="card stack-gap">
        <div className="chart-header">
          <div>
            <h3 className="card-title">
              Interactive 5D Electricity World — from wind &amp; sun to home lights
            </h3>
            <p className="card-subtitle" style={{ marginBottom: 0 }}>
              Orbit 360°, zoom right up to textured real-world machines, slide{" "}
              <strong>Time of day</strong> from Dawn to Night, adjust{" "}
              <strong>Wind speed</strong>, and click any machine to see how it is built and
              connected in plain English.
            </p>
          </div>
          <span className="badge badge-info">Interactive 5D Digital Twin · Free Navigation</span>
        </div>

        <Suspense fallback={<LoadingState message="Loading interactive 3D electricity flow…" />}>
          <ElectricityFlow3D overview={w} onNavigate={onNavigate} />
        </Suspense>

        <ChartExplainer
          measures="Conceptual 3D system flow linking the 9 mutually exclusive generation fuels (scaled loosely to live World shares) through grid flexibility/storage into Demand, Net imports, and modelled lifecycle emissions."
          solves="Helps non-specialists see why fuels, subtotals, trade, and demand cannot be added together in a single spreadsheet SUM."
          shows={
            w
              ? `World ${latestYear} provisional snapshot shows Clean at ${formatPct(k.clean_share_pct, 1)} (Renewables ${formatPct(k.renewables_share_pct, 1)} including Bioenergy) and Fossil at ${formatPct(k.fossil_share_pct, 1)}.`
              : "Connects generation sources through a central grid hub to demand, cross-border trade, and emissions."
          }
          watchOuts="This 3D scene is a conceptual educational diagram — use the analytical charts in Overview, Electricity Mix, and Data Quality for exact audited figures."
        />
      </div>

      {/* Workspace Module Directory */}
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
