import React, { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { fetchCapacity, fetchDataQuality, fetchOverview } from "../api/client";
import { formatNumber, formatPct } from "../api/formatters";
import { useApiQuery } from "../hooks/useApiQuery";

const HeroTurbine3D = lazy(() => import("../components/HeroTurbine3D"));

function OverviewBentoArt() {
  return (
    <svg viewBox="0 0 88 88" className="hero-bento-art" aria-hidden="true">
      <defs>
        <linearGradient id="ovRing" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#34d399" stopOpacity="0.2" />
        </linearGradient>
      </defs>
      <circle cx="50" cy="48" r="28" fill="none" stroke="url(#ovRing)" strokeWidth="2.5" />
      <ellipse cx="50" cy="48" rx="14" ry="28" fill="none" stroke="#38bdf8" strokeWidth="1.4" opacity="0.38" />
      <line x1="22" y1="48" x2="78" y2="48" stroke="#34d399" strokeWidth="1.4" opacity="0.32" />
      <path
        d="M52 29 L41 50 H50 L46 67 L61 44 H51 Z"
        fill="#38bdf8"
        opacity="0.82"
      />
    </svg>
  );
}

function SolarBentoArt() {
  return (
    <svg viewBox="0 0 88 88" className="hero-bento-art" aria-hidden="true">
      <defs>
        <linearGradient id="solFrame" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#4ade80" />
          <stop offset="100%" stopColor="#16a34a" />
        </linearGradient>
        <linearGradient id="solCell" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="100%" stopColor="#0284c7" />
        </linearGradient>
      </defs>
      {/* Pedestal base */}
      <rect x="44" y="62" width="8" height="14" rx="2" fill="#475569" />
      <ellipse cx="48" cy="77" rx="16" ry="5" fill="#334155" />
      {/* Tilted green frame */}
      <path d="M18 32 L66 24 L80 56 L32 64 Z" fill="url(#solFrame)" stroke="#15803d" strokeWidth="1.5" />
      {/* Blue photovoltaic panel */}
      <path d="M24 35 L63 29 L74 52 L35 58 Z" fill="url(#solCell)" />
      {/* Grid lines */}
      <path d="M37 33 L48 56 M50 31 L61 54 M29 44 L68 38 M32 51 L71 45" stroke="#e0f2fe" strokeWidth="1.3" opacity="0.65" />
    </svg>
  );
}

function WindBentoArt() {
  return (
    <svg viewBox="0 0 88 88" className="hero-bento-art" aria-hidden="true">
      <defs>
        <linearGradient id="wdBlade" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#86efac" />
          <stop offset="100%" stopColor="#22c55e" />
        </linearGradient>
      </defs>
      {/* Pedestal */}
      <ellipse cx="48" cy="78" rx="15" ry="4.5" fill="#334155" />
      <path d="M44 40 L42 77 L54 77 L52 40 Z" fill="#cbd5e1" />
      {/* Green blades */}
      <g transform="translate(48 39)">
        <path d="M0 0 C-7 -12 -5 -26 0 -30 C5 -26 7 -12 0 0 Z" fill="url(#wdBlade)" />
        <path d="M0 0 C-7 -12 -5 -26 0 -30 C5 -26 7 -12 0 0 Z" fill="url(#wdBlade)" transform="rotate(120)" />
        <path d="M0 0 C-7 -12 -5 -26 0 -30 C5 -26 7 -12 0 0 Z" fill="url(#wdBlade)" transform="rotate(240)" />
        <circle cx="0" cy="0" r="6" fill="#ecfdf5" stroke="#16a34a" strokeWidth="1.6" />
      </g>
    </svg>
  );
}

function ReportBentoArt() {
  return (
    <svg viewBox="0 0 88 88" className="hero-bento-art" aria-hidden="true">
      <defs>
        <linearGradient id="rpBar" x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#16a34a" />
          <stop offset="100%" stopColor="#4ade80" />
        </linearGradient>
      </defs>
      {/* Back sheet */}
      <rect x="26" y="18" width="44" height="52" rx="6" fill="#e2e8f0" transform="rotate(-6 48 44)" />
      {/* Front folder/report card */}
      <rect x="22" y="28" width="52" height="44" rx="7" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.2" />
      <rect x="30" y="52" width="7" height="14" rx="2" fill="url(#rpBar)" />
      <rect x="41" y="45" width="7" height="21" rx="2" fill="#38bdf8" />
      <rect x="52" y="38" width="7" height="28" rx="2" fill="url(#rpBar)" />
      <rect x="63" y="49" width="7" height="17" rx="2" fill="#f59e0b" />
      <path d="M29 44 L44 37 L55 41 L66 34" fill="none" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
    </svg>
  );
}

export default function HomeView({ onNavigate }) {
  const [activeSlide, setActiveSlide] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % 3);
    }, 5000);
    return () => window.clearInterval(id);
  }, []);

  const worldQuery = useApiQuery(
    (signal) => fetchOverview({ area: "World", fixed_panel: true }, signal),
    []
  );
  const capQuery = useApiQuery(
    (signal) => fetchCapacity({ area: "World", sources: "Solar,Wind" }, signal),
    []
  );
  const dqQuery = useApiQuery((signal) => fetchDataQuality(signal), []);

  const w = worldQuery.data;
  const k = w?.kpis;
  const apiError = worldQuery.error || capQuery.error || dqQuery.error;
  const retryAll = () => {
    worldQuery.refetch();
    capQuery.refetch();
    dqQuery.refetch();
  };
  const countryCount = w?.fixed_panel_summary?.country_count ?? null;
  const solarSnap = capQuery.data?.snapshot_by_fuel?.find((r) => r.source === "Solar");
  const windSnap = capQuery.data?.snapshot_by_fuel?.find((r) => r.source === "Wind");
  const dqCov = dqQuery.data?.validation?.coverage;
  const issueCount = dqQuery.data?.validation?.issues_register?.length ?? null;
  const latestYear = w?.year ?? dqCov?.year_max ?? null;
  const yearMin = dqCov?.year_min ?? null;
  const totalCountries = dqCov?.country_count ?? null;
  const totalAreas = dqCov?.area_count ?? null;
  const totalRows = dqCov?.row_count ?? null;

  const hudSlides = useMemo(() => {
    const cleanShare = typeof k?.clean_share_pct === "number" ? k.clean_share_pct : null;
    const cleanDelta = k?.clean_share_yoy_pp;
    const renShare = typeof k?.renewables_share_pct === "number" ? k.renewables_share_pct : null;
    const coalShare = typeof k?.coal_share_pct === "number" ? k.coal_share_pct : null;
    const solarShare = typeof k?.solar_share_pct === "number" ? k.solar_share_pct : null;
    const windShare = typeof k?.wind_share_pct === "number" ? k.wind_share_pct : null;
    const wsCombined =
      solarShare !== null && windShare !== null ? solarShare + windShare : null;
    const intensity =
      typeof k?.emissions_intensity_gco2e_per_kwh === "number"
        ? k.emissions_intensity_gco2e_per_kwh
        : null;

    return [
      {
        num: "01",
        label: latestYear !== null ? `Clean Share · World ${latestYear}*` : "Clean Share · World",
        value: cleanShare !== null ? formatPct(cleanShare, 1) : "—",
        pct: cleanShare !== null ? Math.max(0, Math.min(100, cleanShare)) : 0,
        sub:
          typeof cleanDelta === "number"
            ? `${cleanDelta >= 0 ? "▲ +" : "▼ "}${cleanDelta.toFixed(1)} pp YoY`
            : renShare !== null && coalShare !== null
              ? `Renewables ${formatPct(renShare, 1)} · Coal ${formatPct(coalShare, 1)}`
              : "Loading live database…",
        detail:
          renShare !== null && coalShare !== null
            ? `Renewables ${formatPct(renShare, 1)} · Coal ${formatPct(coalShare, 1)}`
            : "Source: Ember SQLite database",
      },
      {
        num: "02",
        label: "Wind & Solar Combined",
        value: wsCombined !== null ? formatPct(wsCombined, 1) : "—",
        pct: wsCombined !== null ? Math.max(0, Math.min(100, wsCombined)) : 0,
        sub:
          solarShare !== null && windShare !== null
            ? `Solar ${formatPct(solarShare, 1)} · Wind ${formatPct(windShare, 1)}`
            : "Loading live database…",
        detail: "Fastest-growing electricity sources",
      },
      {
        num: "03",
        label: "Lifecycle Intensity",
        value: intensity !== null ? `${formatNumber(intensity, 0)} g` : "—",
        pct: intensity !== null ? Math.max(0, Math.min(100, (intensity / 1000) * 100)) : 0,
        sub: "gCO₂e / kWh (modelled)",
        detail:
          countryCount !== null && totalCountries !== null
            ? `Provisional · ${countryCount}/${totalCountries} countries`
            : "Source: Ember SQLite database",
      },
    ];
  }, [k, countryCount, latestYear, totalCountries]);

  const currentHud = hudSlides[activeSlide] || hudSlides[0];
  const ringRadius = 28;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - currentHud.pct / 100);

  return (
    <section aria-labelledby="home-heading" className="home-fullscreen">
      <div className="hero-cinematic hero-cinematic--full">
        <div className="hero-light-studio-bg" aria-hidden="true" />

        {/* Rotating Three.js 3D Wind Turbine Layer */}
        <div className="hero-turbine-layer">
          <Suspense fallback={null}>
            <HeroTurbine3D />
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
              An independent analytics explorer built on Ember&apos;s Yearly Electricity Data (
              {yearMin !== null && latestYear !== null ? `${yearMin}–${latestYear}` : "live"},{" "}
              {totalRows !== null ? `${formatNumber(totalRows, 0)} rows` : "— rows"},{" "}
              {totalAreas !== null ? `${formatNumber(totalAreas, 0)} geographies` : "— geographies"}
              ), pairing transparent charts with{" "}
              <strong>{issueCount !== null ? `${issueCount} diagnostic checks` : "diagnostic checks"}</strong>{" "}
              and <strong>20 interactive transition questions</strong>.
            </p>
          </div>

          {/* Right Floating Glassmorphism Telemetry HUD */}
          <div className="hero-cinematic-right">
            <div className="hero-hud-card" role="region" aria-label="Live telemetry readout">
              <div className="hero-hud-connector" aria-hidden="true" />
              <div className="hero-hud-ring-wrap">
                <svg viewBox="0 0 72 72" className="hero-hud-ring" aria-hidden="true">
                  <defs>
                    <linearGradient id="hudRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#f97316" />
                      <stop offset="100%" stopColor="#10b981" />
                    </linearGradient>
                  </defs>
                  <circle
                    cx="36"
                    cy="36"
                    r={ringRadius}
                    fill="none"
                    stroke="#e2e8f0"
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
                {apiError ? (
                  <button
                    type="button"
                    className="btn"
                    style={{ marginTop: "6px", padding: "3px 10px", fontSize: "0.75rem" }}
                    onClick={retryAll}
                  >
                    API unavailable — click to retry
                  </button>
                ) : (
                  <span className="hero-hud-detail">{currentHud.detail}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 4-Card Bento Summary Row (Overview, Solar, Wind, Report) */}
        <div
          className="hero-bento-grid"
          role="region"
          aria-label="Global electricity summary cards"
        >
          <button
            type="button"
            className="hero-bento-card"
            onClick={() => onNavigate?.("overview")}
          >
            <div className="hero-bento-copy">
              <span className="hero-bento-title">Overview</span>
              <div className="hero-bento-stat">
                <strong className="num">
                  {k ? `${formatNumber(k.total_generation_twh, 0)} TWh` : "—"}
                </strong>
                <span>Total Generation ({latestYear !== null ? `${latestYear}*` : "latest"})</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">
                  {k ? `${formatNumber(k.emissions_intensity_gco2e_per_kwh, 0)} gCO₂e` : "—"}
                </strong>
                <span>Intensity per kWh</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">{k ? formatPct(k.clean_share_pct, 1) : "—"}</strong>
                <span>Clean Share</span>
              </div>
            </div>
            <OverviewBentoArt />
          </button>

          <button
            type="button"
            className="hero-bento-card"
            onClick={() => onNavigate?.("mix")}
          >
            <div className="hero-bento-copy">
              <span className="hero-bento-title">Solar</span>
              <div className="hero-bento-stat">
                <strong className="num">
                  {solarSnap ? `${formatNumber(solarSnap.generation_twh, 0)} TWh` : "—"}
                </strong>
                <span>Total Generation ({latestYear !== null ? `${latestYear}*` : "latest"})</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">
                  {solarSnap ? `${formatNumber(solarSnap.capacity_gw, 0)} GW` : "—"}
                </strong>
                <span>Installed Capacity</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">{k ? formatPct(k.solar_share_pct, 1) : "—"}</strong>
                <span>Share of Generation</span>
              </div>
            </div>
            <SolarBentoArt />
          </button>

          <button
            type="button"
            className="hero-bento-card"
            onClick={() => onNavigate?.("capacity")}
          >
            <div className="hero-bento-copy">
              <span className="hero-bento-title">Wind</span>
              <div className="hero-bento-stat">
                <strong className="num">
                  {windSnap ? `${formatNumber(windSnap.generation_twh, 0)} TWh` : "—"}
                </strong>
                <span>Total Generation ({latestYear !== null ? `${latestYear}*` : "latest"})</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">
                  {windSnap ? `${formatNumber(windSnap.capacity_gw, 0)} GW` : "—"}
                </strong>
                <span>Installed Capacity</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">{k ? formatPct(k.wind_share_pct, 1) : "—"}</strong>
                <span>Share of Generation</span>
              </div>
            </div>
            <WindBentoArt />
          </button>

          <button
            type="button"
            className="hero-bento-card"
            onClick={() => onNavigate?.("quality")}
          >
            <div className="hero-bento-copy">
              <span className="hero-bento-title">Report</span>
              <div className="hero-bento-stat">
                <strong className="num">{issueCount ?? "—"}</strong>
                <span>Diagnostic Checks</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">
                  {dqCov ? formatNumber(dqCov.area_count, 0) : "—"}
                </strong>
                <span>Geographies Covered</span>
              </div>
              <div className="hero-bento-stat">
                <strong className="num">
                  {dqCov ? formatNumber(dqCov.row_count, 0) : "—"}
                </strong>
                <span>Audited Data Rows</span>
              </div>
            </div>
            <ReportBentoArt />
          </button>
        </div>

        {/* Bottom Attribution Bar */}
        <div className="hero-bottom-bar hero-bottom-bar--minimal">
          <span className="hero-micro-note">
            Independent · CC BY 4.0{latestYear !== null ? ` · *${latestYear} provisional` : ""}
          </span>
          <span className="hero-dev-credit">
            Developed by <strong>Godwill Okwuchukwu Tochukwu</strong>
          </span>
        </div>
      </div>
    </section>
  );
}
