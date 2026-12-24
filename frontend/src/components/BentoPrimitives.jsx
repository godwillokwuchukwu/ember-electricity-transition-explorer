import React from "react";
import { formatSigned } from "../api/formatters";

export function DeltaPill({ value, unit = "", decimals = 1, label = "YoY" }) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return null;
  const num = Number(value);
  const cls = num > 0 ? "pos" : num < 0 ? "neg" : "flat";
  const arrow = num > 0 ? "▲ " : num < 0 ? "▼ " : "";
  return (
    <span className={`ov-delta-pill ${cls} num`}>
      {arrow}
      {formatSigned(value, decimals)}
      {unit ? ` ${unit}` : ""}
      {label ? ` ${label}` : ""}
    </span>
  );
}

export function FlipKpiCard({
  label,
  value,
  unit,
  delta = null,
  deltaUnit = "",
  deltaLabel = "YoY",
  subCaption = null,
  formula,
  explanation,
  flipped,
  onToggle,
}) {
  return (
    <button
      type="button"
      className={`ov-flip-btn ov-flip-btn--kpi${flipped ? " is-flipped" : ""}`}
      aria-pressed={flipped}
      aria-label={`${label}: ${value} ${unit || ""}. ${flipped ? "Click to show metric." : "Click for explanation."}`}
      onClick={onToggle}
    >
      <span className="ov-flip-inner">
        <span className="ov-flip-face ov-flip-front" aria-hidden={flipped}>
          <span className="ov-kpi-top">
            <span className="ov-kpi-label">{label}</span>
            <span className="ov-flip-hint" aria-hidden="true">
              ⓘ
            </span>
          </span>
          <span className="ov-kpi-val-row">
            <strong className="ov-kpi-val num">{value}</strong>
            {unit ? <span className="ov-kpi-unit">{unit}</span> : null}
          </span>
          {delta !== null && delta !== undefined ? (
            <DeltaPill value={delta} unit={deltaUnit} label={deltaLabel} />
          ) : subCaption ? (
            <span className="ov-kpi-subcaption">{subCaption}</span>
          ) : (
            <span className="ov-kpi-subcaption" aria-hidden="true" />
          )}
        </span>

        <span className="ov-flip-face ov-flip-back" aria-hidden={!flipped}>
          <span className="ov-kpi-top">
            <span className="ov-kpi-label" style={{ color: "#ea580c" }}>
              {label}
            </span>
            <span className="ov-flip-hint" aria-hidden="true">
              ↺ Back
            </span>
          </span>
          {formula ? <span className="ov-flip-formula">{formula}</span> : null}
          {explanation ? <span className="ov-flip-explain">{explanation}</span> : null}
        </span>
      </span>
    </button>
  );
}
