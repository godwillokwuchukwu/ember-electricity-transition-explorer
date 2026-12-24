import React, { Suspense, lazy, useEffect, useState } from "react";
import { formatNumber, formatPct } from "../api/formatters";
import { JOURNEY_STEPS, MACHINES, STAGES } from "../data/electricityFlowData";

const InteractivePowerGrid3D = lazy(() => import("./InteractivePowerGrid3D"));

function detectWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") || canvas.getContext("webgl"))
    );
  } catch {
    return false;
  }
}

function getEmberReadout(key, overview) {
  const k = overview?.kpis;
  const yr = overview?.year;
  const yrSuffix = yr ? ` (${yr}*)` : "";
  switch (key) {
    case "wind":
      return {
        label: `World Wind Share${yrSuffix}`,
        value: k ? formatPct(k.wind_share_pct, 1) : "—",
        note: "Mutually exclusive fuel row in Ember's 9-fuel mix.",
      };
    case "solar":
      return {
        label: `World Solar Share${yrSuffix}`,
        value: k ? formatPct(k.solar_share_pct, 1) : "—",
        note: "Fastest-growing electricity source globally (DC/AC capacity caveats apply).",
      };
    case "clean":
      return {
        label: `World Clean Share${yrSuffix}`,
        value: k ? formatPct(k.clean_share_pct, 1) : "—",
        note: "Clean = Renewables + Nuclear (includes Bioenergy).",
      };
    case "renewables":
      return {
        label: `World Renewables Share${yrSuffix}`,
        value: k ? formatPct(k.renewables_share_pct, 1) : "—",
        note: "Hydro, Wind, Solar, Bioenergy, and Other renewables combined.",
      };
    case "intensity":
      return {
        label: `Lifecycle Intensity${yrSuffix}`,
        value: k ? `${formatNumber(k.emissions_intensity_gco2e_per_kwh, 0)} gCO₂e/kWh` : "—",
        note: "Modelled lifecycle emissions divided by total generation (never stack sensors).",
      };
    case "demand":
    case "total":
    default:
      return {
        label: `World Total Generation${yrSuffix}`,
        value: k ? `${formatNumber(k.total_generation_twh, 0)} TWh` : "—",
        note: "Aggregates the 9 mutually exclusive fuel rows (never subtotals).",
      };
  }
}

export default function ElectricityFlow3D({ overview, onNavigate }) {
  const [webglOk] = useState(() => (typeof window !== "undefined" ? detectWebGL() : false));
  const [viewMode, setViewMode] = useState(() => (detectWebGL() ? "3d" : "photo"));
  const [activeStageIdx, setActiveStageIdx] = useState(0);
  const [activeNodeId, setActiveNodeId] = useState("wind");
  const [paused, setPaused] = useState(false);
  const [autoTour, setAutoTour] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [timeOfDay, setTimeOfDay] = useState(13.5);
  const [windSpeed, setWindSpeed] = useState(10);
  const [dayCycle, setDayCycle] = useState(false);

  useEffect(() => {
    if (!dayCycle || paused) return undefined;
    const id = window.setInterval(() => {
      setTimeOfDay((prev) => {
        const next = prev + 0.12;
        return next > 22.5 ? 6.0 : Number(next.toFixed(2));
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [dayCycle, paused]);

  const solarFactor = Math.max(0, Math.sin(((timeOfDay - 6) / 12) * Math.PI));
  const batteryCharging = solarFactor > 0.35;
  const isEvening = timeOfDay < 7.2 || timeOfDay >= 17.8;
  const formattedHour = `${String(Math.floor(timeOfDay)).padStart(2, "0")}:${
    timeOfDay % 1 >= 0.5 ? "30" : "00"
  }`;

  useEffect(() => {
    if (!autoTour || paused) return undefined;
    const id = window.setInterval(() => {
      setActiveNodeId((prev) => {
        const idx = MACHINES.findIndex((n) => n.id === prev);
        const next = MACHINES[(idx + 1) % MACHINES.length];
        setActiveStageIdx(next.stageIdx);
        return next.id;
      });
    }, 5200);
    return () => window.clearInterval(id);
  }, [autoTour, paused]);

  const activeStage = STAGES[activeStageIdx];
  const activeNodeIdx = Math.max(0, MACHINES.findIndex((n) => n.id === activeNodeId));
  const activeNode = MACHINES[activeNodeIdx];
  const readout = getEmberReadout(activeNode.emberKey, overview);
  const isCableActive = (group) => activeStage.activeCables.includes(group);

  const handleStageSelect = (idx) => {
    setActiveStageIdx(idx);
    setActiveNodeId(STAGES[idx].defaultNode);
    setAutoTour(false);
  };

  const handleNodeSelectById = (id) => {
    const found = MACHINES.find((n) => n.id === id);
    if (!found) return;
    setActiveNodeId(found.id);
    setActiveStageIdx(found.stageIdx);
    setAutoTour(false);
  };

  const stepNode = (delta) => {
    const nextIdx = (activeNodeIdx + delta + MACHINES.length) % MACHINES.length;
    const next = MACHINES[nextIdx];
    setActiveNodeId(next.id);
    setActiveStageIdx(next.stageIdx);
    setAutoTour(false);
  };

  return (
    <div className="flow-scene-wrapper">
      {/* Top Toolbar */}
      <div className="flow3d-toolbar">
        <div
          className="chip-row"
          style={{ marginTop: 0 }}
          role="tablist"
          aria-label="Electricity system stages"
        >
          {STAGES.map((st, idx) => (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={activeStageIdx === idx}
              className={`chip${activeStageIdx === idx ? " active-tab" : ""}`}
              aria-pressed={activeStageIdx === idx}
              onClick={() => handleStageSelect(idx)}
            >
              <span className="swatch" style={{ backgroundColor: st.color }} />
              {st.label}
            </button>
          ))}
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
          {webglOk ? (
            <div className="segmented" role="group" aria-label="Scene view mode">
              <button
                type="button"
                aria-pressed={viewMode === "3d"}
                onClick={() => setViewMode("3d")}
              >
                Interactive 5D World
              </button>
              <button
                type="button"
                aria-pressed={viewMode === "photo"}
                onClick={() => setViewMode("photo")}
              >
                Photorealistic View
              </button>
            </div>
          ) : null}

          <button
            type="button"
            className={`btn${autoTour && !paused ? " btn-primary" : ""}`}
            aria-pressed={autoTour}
            onClick={() => {
              setPaused(false);
              setAutoTour((prev) => !prev);
            }}
          >
            {autoTour && !paused ? "Stop tour" : "Auto-tour"}
          </button>
          <button type="button" className="btn" onClick={() => setPaused((p) => !p)}>
            {paused ? "Resume flow" : "Pause flow"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setActiveStageIdx(0);
              setActiveNodeId("wind");
              setPaused(false);
              setAutoTour(false);
              setResetSignal((n) => n + 1);
            }}
          >
            Reset view
          </button>
        </div>
      </div>

      {/* 4D Time-of-Day & 5D Wind/Battery Physics Control Bar */}
      {viewMode === "3d" && webglOk ? (
        <div className="flow5d-controls-bar" role="region" aria-label="4D time of day and 5D wind physics controls">
          <div className="flow5d-slider-group">
            <label htmlFor="flow5d-time">
              <strong>Time of day</strong> <span className="num">{formattedHour}</span>
            </label>
            <input
              id="flow5d-time"
              type="range"
              min="6"
              max="22.5"
              step="0.5"
              value={timeOfDay}
              onChange={(e) => {
                setDayCycle(false);
                setTimeOfDay(Number(e.target.value));
              }}
            />
            <div className="flow5d-preset-row">
              {[
                { label: "Dawn", val: 6.5 },
                { label: "Midday", val: 12.5 },
                { label: "Sunset", val: 18.0 },
                { label: "Night", val: 21.5 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`flow5d-preset-btn${Math.abs(timeOfDay - p.val) < 0.8 ? " is-active" : ""}`}
                  onClick={() => {
                    setDayCycle(false);
                    setTimeOfDay(p.val);
                  }}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                className={`flow5d-preset-btn${dayCycle ? " is-active" : ""}`}
                onClick={() => setDayCycle((prev) => !prev)}
              >
                {dayCycle ? "Stop Cycle" : "Cycle Day/Night"}
              </button>
            </div>
          </div>

          <div className="flow5d-slider-group">
            <label htmlFor="flow5d-wind">
              <strong>Wind speed</strong> <span className="num">{windSpeed} m/s</span>
            </label>
            <input
              id="flow5d-wind"
              type="range"
              min="2"
              max="18"
              step="1"
              value={windSpeed}
              onChange={(e) => setWindSpeed(Number(e.target.value))}
            />
            <span className="flow5d-sim-note">Educational live physics simulation</span>
          </div>

          <div className="flow5d-status-strip">
            <span className={`flow5d-pill${solarFactor > 0.15 ? " is-solar" : ""}`}>
              Solar: {solarFactor > 0.65 ? "Peak" : solarFactor > 0.15 ? "Active" : "Sleeping"}
            </span>
            <span className="flow5d-pill is-wind">Wind: {windSpeed} m/s</span>
            <span className={`flow5d-pill${batteryCharging ? " is-charge" : " is-discharge"}`}>
              Battery: {batteryCharging ? "Charging" : "Discharging"}
            </span>
            <span className={`flow5d-pill${isEvening ? " is-lights" : ""}`}>
              Home Lights: {isEvening ? "Evening Glow" : "Daylight"}
            </span>
          </div>
        </div>
      ) : null}

      {/* Mode A: True Freely Navigable Daylight 5D Digital Twin */}
      {viewMode === "3d" && webglOk ? (
        <Suspense
          fallback={
            <div className="flow3d-world-stage flow3d-loading">
              Loading interactive 5D electricity world…
            </div>
          }
        >
          <InteractivePowerGrid3D
            activeMachineId={activeNodeId}
            activeCables={activeStage.activeCables}
            paused={paused}
            resetSignal={resetSignal}
            timeOfDay={timeOfDay}
            windSpeed={windSpeed}
            onSelectMachine={handleNodeSelectById}
          />
        </Suspense>
      ) : (
        /* Mode B: Companion Photorealistic Animated View (also graceful fallback without WebGL) */
        <div
          className={`flow-scene-stage${paused ? " is-paused" : ""}`}
          role="region"
          aria-label="Photorealistic animated electricity flow from wind turbines and solar farm through transformer, battery storage, transmission towers, and substation into home lights"
        >
          <img
            src="/images/electricity-grid-scene.jpg"
            alt="Photorealistic daylight landscape showing wind turbines and solar panels connected through a step-up transformer, utility battery storage, high-voltage transmission towers, and a neighborhood distribution substation to a modern cutaway house with glowing interior lights and an EV charger"
            className="flow-scene-img"
          />

          <svg
            viewBox="0 0 1000 562"
            preserveAspectRatio="xMidYMid slice"
            className="flow-svg-overlay"
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="flowSunGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fde047" stopOpacity="0.65" />
                <stop offset="55%" stopColor="#fbbf24" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="flowRoomGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fde68a" stopOpacity="0.72" />
                <stop offset="50%" stopColor="#f59e0b" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="flowEvGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
              </radialGradient>
              <filter id="flowSoftGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="2.6" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            <g className="flow-sun-group">
              <circle cx="94" cy="434" r="46" fill="url(#flowSunGlow)" className="flow-sun-pulse" />
              <line x1="18" y1="24" x2="88" y2="420" stroke="#fef08a" strokeWidth="14" strokeOpacity="0.11" />
              <line x1="56" y1="0" x2="148" y2="425" stroke="#fde047" strokeWidth="10" strokeOpacity="0.09" />
            </g>

            <g className="flow-breeze-group" fill="none" strokeLinecap="round">
              <path d="M -20 112 Q 70 96 165 118 T 290 108" className="flow-wind-streak s1" />
              <path d="M -10 148 Q 85 130 185 152 T 310 138" className="flow-wind-streak s2" />
              <path d="M -30 186 Q 75 170 175 190 T 305 178" className="flow-wind-streak s3" />
              <path d="M 10 226 Q 95 212 190 230 T 285 216" className="flow-wind-streak s1" />
            </g>

            <g className="flow-turbine-spin" style={{ transformOrigin: "103px 155px" }}>
              <path d="M 103 88 A 67 67 0 0 1 162 124" fill="none" stroke="rgba(255,255,255,0.65)" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M 162 186 A 67 67 0 0 1 103 222" fill="none" stroke="rgba(186,230,253,0.55)" strokeWidth="2" strokeLinecap="round" />
              <path d="M 44 186 A 67 67 0 0 1 44 124" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="2" strokeLinecap="round" />
            </g>
            <g className="flow-turbine-spin fast" style={{ transformOrigin: "196px 180px" }}>
              <path d="M 196 128 A 52 52 0 0 1 242 155" fill="none" stroke="rgba(255,255,255,0.58)" strokeWidth="2" strokeLinecap="round" />
              <path d="M 240 208 A 52 52 0 0 1 196 232" fill="none" stroke="rgba(186,230,253,0.48)" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M 152 204 A 52 52 0 0 1 152 156" fill="none" stroke="rgba(255,255,255,0.48)" strokeWidth="1.8" strokeLinecap="round" />
            </g>

            <g filter="url(#flowSoftGlow)" fill="none" strokeLinecap="round">
              <path d="M 96 294 Q 150 315 215 335 T 255 348" stroke="#0ea5e9" strokeWidth={isCableActive("wind") ? "3.2" : "1.8"} opacity={isCableActive("wind") ? "0.95" : "0.35"} />
              <path d="M 96 294 Q 150 315 215 335 T 255 348" stroke="#e0f2fe" strokeWidth={isCableActive("wind") ? "2.6" : "1.2"} className="flow-wire-pulse" opacity={isCableActive("wind") ? "1" : "0.3"} />
              <path d="M 140 422 Q 190 398 228 380 T 262 365" stroke="#f59e0b" strokeWidth={isCableActive("solar") ? "3.4" : "1.8"} opacity={isCableActive("solar") ? "0.95" : "0.35"} />
              <path d="M 140 422 Q 190 398 228 380 T 262 365" stroke="#fef9c3" strokeWidth={isCableActive("solar") ? "2.6" : "1.2"} className="flow-wire-pulse" opacity={isCableActive("solar") ? "1" : "0.3"} />
              <path d="M 336 376 Q 372 396 406 408" stroke="#10b981" strokeWidth={isCableActive("battery") ? "3.4" : "2"} opacity={isCableActive("battery") ? "0.95" : "0.4"} />
              <path d="M 336 376 Q 372 396 406 408" stroke="#d1fae5" strokeWidth={isCableActive("battery") ? "2.6" : "1.4"} className="flow-wire-pulse" opacity={isCableActive("battery") ? "1" : "0.35"} />
              <path d="M 594 398 Q 626 384 656 368" stroke="#10b981" strokeWidth={isCableActive("battery") ? "3.2" : "1.9"} opacity={isCableActive("battery") ? "0.95" : "0.4"} />
              <path d="M 594 398 Q 626 384 656 368" stroke="#d1fae5" strokeWidth={isCableActive("battery") ? "2.4" : "1.3"} className="flow-wire-pulse slow" opacity={isCableActive("battery") ? "1" : "0.35"} />
              <path d="M 256 310 Q 360 328 461 232 Q 512 272 562 240 Q 608 294 654 318" stroke="#0284c7" strokeWidth={isCableActive("hv") ? "3.2" : "1.9"} opacity={isCableActive("hv") ? "0.95" : "0.4"} />
              <path d="M 256 310 Q 360 328 461 232 Q 512 272 562 240 Q 608 294 654 318" stroke="#bae6fd" strokeWidth={isCableActive("hv") ? "2.6" : "1.3"} className="flow-wire-pulse fast" opacity={isCableActive("hv") ? "1" : "0.35"} />
              <path d="M 676 332 Q 696 316 713 305 Q 748 318 776 340" stroke="#f97316" strokeWidth={isCableActive("dist") || isCableActive("house") ? "3.4" : "2"} opacity={isCableActive("dist") || isCableActive("house") ? "0.95" : "0.42"} />
              <path d="M 676 332 Q 696 316 713 305 Q 748 318 776 340" stroke="#fef08a" strokeWidth={isCableActive("dist") || isCableActive("house") ? "2.6" : "1.3"} className="flow-wire-pulse fast" opacity={isCableActive("dist") || isCableActive("house") ? "1" : "0.38"} />
              <path d="M 776 340 L 801 376 M 801 356 L 863 378 M 776 340 L 795 438 M 826 416 L 863 444 L 916 446" stroke="#fbbf24" strokeWidth={isCableActive("house") ? "2.4" : "1.3"} opacity={isCableActive("house") ? "0.85" : "0.32"} />
              <path d="M 776 340 L 801 376 M 801 356 L 863 378 M 776 340 L 795 438 M 826 416 L 863 444 L 916 446" stroke="#fefce8" strokeWidth={isCableActive("house") ? "1.9" : "0.9"} className="flow-wire-pulse" opacity={isCableActive("house") ? "0.95" : "0.25"} />
            </g>

            <g className="flow-house-lights">
              <circle cx="801" cy="376" r="24" fill="url(#flowRoomGlow)" className="flow-room-pulse" />
              <circle cx="863" cy="378" r="24" fill="url(#flowRoomGlow)" className="flow-room-pulse d2" />
              <circle cx="795" cy="438" r="28" fill="url(#flowRoomGlow)" className="flow-room-pulse d1" />
              <circle cx="863" cy="444" r="24" fill="url(#flowRoomGlow)" className="flow-room-pulse" />
              <circle cx="916" cy="446" r="14" fill="url(#flowEvGlow)" className="flow-room-pulse d2" />
            </g>
          </svg>

          {MACHINES.map((node) => {
            const isSelected = node.id === activeNodeId;
            const isInStage = activeStage.activeNodes.includes(node.id);
            return (
              <button
                key={node.id}
                type="button"
                className={`flow-hotspot${isSelected ? " is-active" : ""}${isInStage ? " is-stage-lit" : ""}`}
                style={{ left: `${node.xPct}%`, top: `${node.yPct}%`, "--hs-color": node.color }}
                aria-pressed={isSelected}
                aria-label={`Inspect ${node.name}: ${node.nickname}`}
                onClick={() => handleNodeSelectById(node.id)}
              >
                <span className="flow-hotspot-dot">{node.num}</span>
                <span className="flow-hotspot-label">{node.shortName}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Connection Path Strip */}
      <div className="flow-path-strip" aria-label="Electricity flow connection path">
        {JOURNEY_STEPS.map((step, i) => (
          <React.Fragment key={step}>
            <span className="flow-path-pill">{step}</span>
            {i < JOURNEY_STEPS.length - 1 ? (
              <span className="flow-path-arrow" aria-hidden="true">
                →
              </span>
            ) : null}
          </React.Fragment>
        ))}
      </div>

      {/* Layman-Friendly Step-by-Step Machine & Build Explanation Panel */}
      <div className="flow-explain-grid">
        <div className="flow-explain-left">
          <div className="flow-explain-head-row">
            <div className="flow-explain-head">
              <span
                className="flow-explain-num"
                style={{ background: activeNode.color }}
                aria-hidden="true"
              >
                {activeNode.num}
              </span>
              <div>
                <strong className="flow-explain-title">{activeNode.name}</strong>
                <span className="flow-explain-role">“{activeNode.nickname}”</span>
              </div>
            </div>

            <div className="flow-step-nav" aria-label="Step through machines">
              <button type="button" className="btn flow-step-btn" onClick={() => stepNode(-1)}>
                ← Prev
              </button>
              <span className="flow-step-count num">
                {activeNode.num} / {MACHINES.length}
              </span>
              <button type="button" className="btn flow-step-btn" onClick={() => stepNode(1)}>
                Next →
              </button>
            </div>
          </div>

          <h4 className="flow-subhead">In plain English (how it works)</h4>
          <p className="flow-explain-body">{activeNode.laymanExplanation}</p>

          <h4 className="flow-subhead">How this machine is built</h4>
          <ul className="flow-built-list">
            {activeNode.builtFrom.map((part) => (
              <li key={part}>{part}</li>
            ))}
          </ul>

          <div className="flow-conn-row">
            <span className="flow-conn-pill">
              <strong>Receives from:</strong> {activeNode.connectsFrom}
            </span>
            <span className="flow-conn-pill is-out">
              <strong>Sends to:</strong> {activeNode.connectsTo}
            </span>
          </div>

          <p className="flow-explain-stage-note">
            <strong style={{ color: "var(--text-primary)" }}>{activeStage.label}:</strong>{" "}
            {activeStage.summary}
          </p>
        </div>

        <div className="flow-explain-right">
          <div className="flow-live-badge">
            <span className="ov-kpi-label">{readout.label}</span>
            <strong className="num">{readout.value}</strong>
            <span>{readout.note}</span>
          </div>
          {onNavigate ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => onNavigate(activeStage.viewId)}
            >
              {activeStage.cta} →
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
