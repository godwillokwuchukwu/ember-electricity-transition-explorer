import React, { Suspense, lazy, useMemo, useState } from "react";
import { fetchOverview } from "../api/client";
import { formatNumber, formatPct } from "../api/formatters";
import ChartExplainer from "../components/ChartExplainer";
import { LoadingState } from "../components/StateBlocks";
import { useApiQuery } from "../hooks/useApiQuery";

const HeroTurbine3D = lazy(() => import("../components/HeroTurbine3D"));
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

function TrendSparkline({ trend }) {
  const geom = useMemo(() => {
    const pts = Array.isArray(trend)
      ? trend.filter(
          (d) =>
            typeof d?.total_generation_twh === "number" &&
            Number.isFinite(d.total_generation_twh)
        )
      : [];
    if (pts.length < 2) return null;

    const w = 316;
    const h = 68;
    const padX = 6;
    const padTop = 10;
    const padBottom = 8;
    const vals = pts.map((d) => d.total_generation_twh);
    const minV = Math.min(...vals);
    const maxV = Math.max(...vals);
    const span = Math.max(1, maxV - minV);

    const coords = pts.map((d, idx) => {
      const x = padX + (idx / (pts.length - 1)) * (w - padX * 2);
      const y =
        padTop + (1 - (d.total_generation_twh - minV) / span) * (h - padTop - padBottom);
      return { x, y, year: d.year };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? "M" : "L"}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(" ");
    const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h} L${coords[0].x.toFixed(1)},${h} Z`;
    const last = coords[coords.length - 1];
    const firstYr = pts[0].year;
    const lastYr = pts[pts.length - 1].year;
    const mid1 = pts[Math.floor(pts.length * 0.35)]?.year;
    const mid2 = pts[Math.floor(pts.length * 0.7)]?.year;

    return { linePath, areaPath, last, ticks: [firstYr, mid1, mid2, lastYr].filter(Boolean) };
  }, [trend]);

  if (!geom) {
    return (
      <div className="hero-spark-placeholder" aria-hidden="true">
        Loading global generation trend…
      </div>
    );
  }

  return (
    <div className="hero-spark-wrap">
      <svg
        viewBox="0 0 316 68"
        className="hero-spark-svg"
        role="img"
        aria-label="World annual electricity generation trend"
      >
        <defs>
          <linearGradient id="heroSparkStroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="65%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#6ee7b7" />
          </linearGradient>
          <linearGradient id="heroSparkFill" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#0f172a" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={geom.areaPath} fill="url(#heroSparkFill)" />
        <path
          d={geom.linePath}
          fill="none"
          stroke="url(#heroSparkStroke)"
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={geom.last.x} cy={geom.last.y} r="6.5" fill="#34d399" opacity="0.28" />
        <circle
          cx={geom.last.x}
          cy={geom.last.y}
          r="3.2"
          fill="#ecfdf5"
          stroke="#34d399"
          strokeWidth="1.5"
        />
      </svg>
      <div className="hero-spark-ticks" aria-hidden="true">
        {geom.ticks.map((yr, idx) => (
          <span key={`${yr}-${idx}`}>{yr}</span>
        ))}
      </div>
    </div>
  );
}

export default function HomeView({ onNavigate }) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [turbinePaused, setTurbinePaused] = useState(false);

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
  const countryCount = w?.fixed_panel_summary?.country_count ?? 95;

  const hudSlides = useMemo(() => {
    const cleanShare = k?.clean_share_pct ?? 42.1;
    const cleanDelta = k?.clean_share_yoy_pp;
    const renShare = k?.renewables_share_pct ?? 33.7;
    const coalShare = k?.coal_share_pct ?? 33.1;
    const solarShare = k?.solar_share_pct ?? 9.0;
    const windShare = k?.wind_share_pct ?? 8.5;
    const intensity = k?.emissions_intensity_gco2e_per_kwh ?? 459;

    return [
      {
        num: "01",
        label: "Clean Share · World 2025*",
        value: formatPct(cleanShare, 1),
        pct: Math.max(0, Math.min(100, cleanShare)),
        sub:
          typeof cleanDelta === "number"
            ? `${cleanDelta >= 0 ? "▲ +" : "▼ "}${cleanDelta.toFixed(1)} pp YoY`
            : `Renewables ${formatPct(renShare, 1)} · Coal ${formatPct(coalShare, 1)}`,
        detail: `Renewables ${formatPct(renShare, 1)} · Coal ${formatPct(coalShare, 1)}`,
      },
      {
        num: "02",
        label: "Wind & Solar Combined",
        value: formatPct(solarShare + windShare, 1),
        pct: Math.max(0, Math.min(100, solarShare + windShare)),
        sub: `Solar ${formatPct(solarShare, 1)} · Wind ${formatPct(windShare, 1)}`,
        detail: "Fastest-growing electricity sources",
      },
      {
        num: "03",
        label: "Lifecycle Intensity",
        value: `${formatNumber(intensity, 0)} g`,
        pct: Math.max(0, Math.min(100, (intensity / 1000) * 100)),
        sub: "gCO₂e / kWh (modelled)",
        detail: `Provisional · ${countryCount}/209 countries`,
      },
    ];
  }, [k, countryCount]);

  const currentHud = hudSlides[activeSlide] || hudSlides[0];
  const ringRadius = 28;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - currentHud.pct / 100);

  return (
    <section aria-labelledby="home-heading">
      {/* Dark Cinematic Hero Stage */}
      <div className="hero-cinematic">
        <img
          src="/images/ember-hero-horizon.jpg"
          alt="Moody twilight mountain horizon and valley river at sunrise"
          className="hero-backdrop-img"
        />
        <div className="hero-vignette" aria-hidden="true" />

        {/* Rotating Three.js 3D Wind Turbine Layer */}
        <div className="hero-turbine-layer">
          <Suspense fallback={null}>
            <HeroTurbine3D paused={turbinePaused} />
          </Suspense>
        </div>

        {/* Foreground Content Grid */}
        <div className="hero-cinematic-grid">
          <div className="hero-cinematic-left">
            <span className="hero-eyebrow">
              OPEN ELECTRICITY INTELLIGENCE · EMBER CC BY 4.0
            </span>

            <h2 id="home-heading" className="hero-display-title">
              Global Electricity.
              <br />
              <span className="hero-gradient-text">Verified Data.</span>
            </h2>

            <p className="hero-cinematic-lead">
              An independent analytics explorer built on Ember&apos;s Yearly Electricity Data
              (1985–2025, 104,169 rows, 224 geographies) — pairing transparent charts with{" "}
              <strong>20 diagnostic checks</strong> and{" "}
              <strong>20 interactive transition questions</strong>.
            </p>

            <div className="hero-cinematic-actions">
              <button
                type="button"
                className="hero-btn-glow"
                onClick={() => onNavigate("overview")}
              >
                <span className="hero-btn-icon" aria-hidden="true">
                  →
                </span>
                Explore Overview
              </button>
              <button
                type="button"
                className="hero-btn-glass"
                onClick={() => onNavigate("quality")}
              >
                20-Problem Diagnosis
              </button>
              <button
                type="button"
                className="hero-btn-glass"
                onClick={() => onNavigate("ask")}
              >
                Ask 20 Questions
              </button>
            </div>

            {/* Glassmorphism Live Generation Trend Card */}
            <div className="hero-glass-chart" role="region" aria-label="World generation trend">
              <div className="hero-glass-chart-head">
                <span className="hero-chart-label">World Generation Trend</span>
                <span className="hero-live-pill">
                  <span className="hero-live-dot" aria-hidden="true" />
                  2025*
                </span>
              </div>
              <div className="hero-glass-chart-metric">
                <strong className="num">
                  {k ? `${formatNumber(k.total_generation_twh, 0)} TWh` : "— TWh"}
                </strong>
                {typeof k?.total_generation_yoy_twh === "number" ? (
                  <span className="hero-delta-pos num">
                    {k.total_generation_yoy_twh >= 0 ? "↑ +" : "↓ "}
                    {formatNumber(k.total_generation_yoy_twh, 0)} TWh YoY
                  </span>
                ) : null}
              </div>
              <TrendSparkline trend={w?.trend} />
            </div>
          </div>

          {/* Right Floating Glassmorphism Telemetry HUD */}
          <div className="hero-cinematic-right">
            <div className="hero-hud-card" role="region" aria-label="Live telemetry readout">
              <div className="hero-hud-connector" aria-hidden="true" />
              <div className="hero-hud-ring-wrap">
                <svg
                  viewBox="0 0 72 72"
                  className="hero-hud-ring"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="hudRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#38bdf8" />
                      <stop offset="100%" stopColor="#34d399" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="36"
                    cy="36"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.25)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="36"
                    cy="36"
                    r={ringRadius}
                    fill="none"
                    stroke="url(#hudRingGrad)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    transform="rotate(-90 36 36)"
                  />
                </svg>
                <span className="hero-hud-ring-num num">{currentHud.num}</span>
              </div>
              <div className="hero-hud-copy">
                <span className="hero-hud-label">{currentHud.label}</span>
                <strong className="hero-hud-value num">{currentHud.value}</strong>
                <span className="hero-hud-sub num">{currentHud.sub}</span>
                <span className="hero-hud-detail">{currentHud.detail}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Hero Bar */}
        <div className="hero-bottom-bar">
          <div className="hero-feature-strip">
            <span>
              <strong>104,169</strong> Verified Rows
            </span>
            <span>
              <strong>20</strong> Diagnostic Checks
            </span>
            <span>
              <strong>20</strong> Transition Questions
            </span>
          </div>

          <div className="hero-slide-controls">
            <button
              type="button"
              className="hero-spin-toggle"
              onClick={() => setTurbinePaused((p) => !p)}
              aria-pressed={turbinePaused}
            >
              {turbinePaused ? "Spin 3D" : "Pause 3D"}
            </button>
            <div className="hero-slide-nav" role="group" aria-label="Telemetry HUD slides">
              {hudSlides.map((s, idx) => (
                <button
                  key={s.num}
                  type="button"
                  className={`hero-slide-btn num${activeSlide === idx ? " active" : ""}`}
                  aria-pressed={activeSlide === idx}
                  aria-label={`Slide ${s.num}: ${s.label}`}
                  onClick={() => setActiveSlide(idx)}
                >
                  {s.num}
                </button>
              ))}
              <span className="hero-slide-track" aria-hidden="true">
                <span
                  className="hero-slide-fill"
                  style={{ width: `${((activeSlide + 1) / hudSlides.length) * 100}%` }}
                />
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Honest Independence Disclaimer Strip */}
      <p className="hero-independence-bar">
        Independent portfolio explorer built on Ember&apos;s open CC BY 4.0 data (
        <a href="https://ember-energy.org/" target="_blank" rel="noreferrer">
          ember-energy.org
        </a>{" "}
        ·{" "}
        <a href="https://x.com/ember_energy" target="_blank" rel="noreferrer">
          @ember_energy
        </a>
        ) — <strong>not</strong> an official Ember product, endorsement, or audit. *2025 is
        provisional and incomplete.
      </p>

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
            <strong className="num">{countryCount} of 209 countries (provisional)</strong>
          </div>
        </div>
      ) : null}

      {/* Interactive 3D Electricity Flow */}
      <div className="card stack-gap">
        <div className="chart-header">
          <div>
            <h3 className="card-title">
              How electricity &amp; Ember&apos;s open data flow (Interactive 3D)
            </h3>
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

      {/* What Ember Does & How They Operate + Original Editorial Artwork */}
      <div className="card stack-gap">
        <div className="ember-showcase-split">
          <div>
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
