import React, { useId } from "react";

/**
 * Compact SVG yearly trend sparkline matching the crisp emerald/coral trend aesthetic.
 * Uses 100% real multi-year series values; renders an em dash when fewer than 2 numeric points exist.
 */
export default function TrendSparkline({
  values = [],
  invertColor = false,
  width = 86,
  height = 24,
  label = "Yearly trend",
}) {
  const gradId = useId().replace(/:/g, "");
  const clean = Array.isArray(values)
    ? values.map((v) => (v === null || v === undefined || v === "" ? NaN : Number(v))).filter(Number.isFinite)
    : [];

  if (clean.length < 2) {
    return (
      <span className="trend-empty" aria-label="No trend data">
        —
      </span>
    );
  }

  const minVal = Math.min(...clean);
  const maxVal = Math.max(...clean);
  const span = maxVal - minVal;
  const padX = 2;
  const padY = 3;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const coords = clean.map((val, idx) => {
    const x = padX + (clean.length === 1 ? innerW / 2 : (idx / (clean.length - 1)) * innerW);
    const y = span === 0 ? padY + innerH / 2 : padY + (1 - (val - minVal) / span) * innerH;
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });

  const linePoints = coords.map(([x, y]) => `${x},${y}`).join(" ");
  const firstX = coords[0][0];
  const lastX = coords[coords.length - 1][0];
  const lastY = coords[coords.length - 1][1];
  const areaPath = `M ${firstX},${height - 1} L ${coords
    .map(([x, y]) => `${x},${y}`)
    .join(" L ")} L ${lastX},${height - 1} Z`;

  const delta = clean[clean.length - 1] - clean[0];
  let stroke = "#94a3b8";
  let directionWord = "flat";
  if (Math.abs(delta) > 1e-6) {
    const isGood = invertColor ? delta < 0 : delta > 0;
    stroke = isGood ? "#10b981" : "#ef4444";
    directionWord = delta > 0 ? "rising" : "falling";
  }

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className="trend-spark-svg"
      role="img"
      aria-label={`${label}: ${directionWord} across ${clean.length} years`}
    >
      <defs>
        <linearGradient id={`tsg-${gradId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.24" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#tsg-${gradId})`} />
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
      />
      <circle cx={lastX} cy={lastY} r="2.2" fill={stroke} />
    </svg>
  );
}
