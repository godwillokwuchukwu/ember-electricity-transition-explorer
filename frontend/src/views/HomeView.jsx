import React, { Suspense, lazy, useMemo, useState } from "react";
import { fetchOverview } from "../api/client";
import { formatNumber, formatPct } from "../api/formatters";
import { useApiQuery } from "../hooks/useApiQuery";

const HeroTurbine3D = lazy(() => import("../components/HeroTurbine3D"));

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
    <section aria-labelledby="home-heading" className="home-fullscreen">
      <div className="hero-cinematic hero-cinematic--full">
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
                onClick={() => onNavigate("about")}
              >
                About Ember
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
                <svg viewBox="0 0 72 72" className="hero-hud-ring" aria-hidden="true">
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

        {/* Bottom Interactive Button Bar */}
        <div className="hero-bottom-bar">
          <div className="hero-bottom-links" role="group" aria-label="Quick page navigation">
            <button
              type="button"
              className="hero-bottom-btn"
              onClick={() => onNavigate("about")}
            >
              About Ember
            </button>
            <button
              type="button"
              className="hero-bottom-btn"
              onClick={() => onNavigate("overview")}
            >
              <strong>104,169</strong> Verified Rows
            </button>
            <button
              type="button"
              className="hero-bottom-btn"
              onClick={() => onNavigate("quality")}
            >
              <strong>20</strong> Diagnostic Checks
            </button>
            <button
              type="button"
              className="hero-bottom-btn"
              onClick={() => onNavigate("ask")}
            >
              <strong>20</strong> Transition Questions
            </button>
            <button
              type="button"
              className="hero-bottom-btn"
              onClick={() => onNavigate("forecast")}
            >
              Forecast Lab
            </button>
          </div>

          <div className="hero-slide-controls">
            <span className="hero-micro-note">Independent · CC BY 4.0 · *2025 provisional</span>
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
    </section>
  );
}
