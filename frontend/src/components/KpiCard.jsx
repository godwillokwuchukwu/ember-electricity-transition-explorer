import React from "react";
import { formatNumber, formatSigned } from "../api/formatters";

export default function KpiCard({
  label,
  value,
  unit,
  decimals = 1,
  delta = null,
  deltaUnit = "",
  deltaLabel = "YoY",
  definition = null,
  isProvisional = false,
  compact = false,
}) {
  return (
    <article className={`kpi-card${compact ? " compact" : ""}`}>
      <div className="kpi-header">
        <span className="kpi-label">{label}</span>
        {isProvisional ? <span className="badge badge-warn">Provisional</span> : null}
      </div>
      <div className="kpi-value-row">
        <span className="kpi-value num">{formatNumber(value, decimals)}</span>
        {unit ? <span className="kpi-unit">{unit}</span> : null}
      </div>
      {delta !== null && delta !== undefined ? (
        <div className="kpi-delta num">
          {formatSigned(delta, decimals)} {deltaUnit} {deltaLabel}
        </div>
      ) : null}
      {definition ? <p className="kpi-definition">{definition}</p> : null}
    </article>
  );
}
