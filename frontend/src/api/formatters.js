/**
 * Display-only formatters. Never perform analytical calculations in UI components.
 * Null/missing values ALWAYS render as "—" (em dash), never "0".
 */

export function formatNumber(val, decimals = 1) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "—";
  return Number(val).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSigned(val, decimals = 1) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "—";
  const num = Number(val);
  const absFormatted = Math.abs(num).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (num > 0) return `+${absFormatted}`;
  if (num < 0) return `−${absFormatted}`;
  return absFormatted;
}

export function formatPct(val, decimals = 1) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return "—";
  return `${formatNumber(val, decimals)}%`;
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || Number.isNaN(Number(bytes))) return "—";
  const num = Number(bytes);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export const SOURCE_COLORS = {
  Coal: "#94a3b8",
  Gas: "#fb923c",
  "Other fossil": "#b89486",
  Nuclear: "#a78bfa",
  Hydro: "#60a5fa",
  Wind: "#38bdf8",
  Solar: "#fbbf24",
  Bioenergy: "#4ade80",
  "Other renewables": "#86efac",
  Fossil: "#f97316",
  Clean: "#34d399",
  Renewables: "#4ade80",
  "Wind and solar": "#22d3ee",
  "Hydro, bioenergy and other renewables": "#4ade80",
  "Total generation": "#38bdf8",
  "Net imports": "#cbd5e1",
  Demand: "#f8fafc",
};

export const COMPARISON_PALETTE = [
  "#38bdf8",
  "#fb923c",
  "#a78bfa",
  "#fbbf24",
  "#34d399",
  "#f87171",
];

export const FUEL_ORDER = [
  "Coal",
  "Gas",
  "Other fossil",
  "Nuclear",
  "Hydro",
  "Bioenergy",
  "Other renewables",
  "Wind",
  "Solar",
];
