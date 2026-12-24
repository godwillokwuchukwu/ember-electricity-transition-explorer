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
  Coal: "#475569",
  Gas: "#f97316",
  "Other fossil": "#9a6b55",
  Nuclear: "#7c3aed",
  Hydro: "#0284c7",
  Wind: "#0ea5e9",
  Solar: "#eab308",
  Bioenergy: "#16a34a",
  "Other renewables": "#059669",
  Fossil: "#f97316",
  Clean: "#10b981",
  Renewables: "#16a34a",
  "Wind and solar": "#0284c7",
  "Hydro, bioenergy and other renewables": "#10b981",
  "Total generation": "#0284c7",
  "Net imports": "#64748b",
  Demand: "#0f172a",
};

export const COMPARISON_PALETTE = [
  "#f97316",
  "#0284c7",
  "#10b981",
  "#7c3aed",
  "#eab308",
  "#ef4444",
];

export const LIGHT_TOOLTIP_STYLE = {
  background: "#ffffff",
  border: "1px solid #e6eaf1",
  borderRadius: "10px",
  color: "#0f172a",
  fontSize: "0.8rem",
  boxShadow: "0 10px 26px rgba(15, 23, 42, 0.1)",
};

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
