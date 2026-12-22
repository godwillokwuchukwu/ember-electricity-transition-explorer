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
  Coal: "#3d444d",
  Gas: "#c77d4e",
  "Other fossil": "#8c6d62",
  Nuclear: "#6b5b95",
  Hydro: "#2b7a9b",
  Wind: "#3b9ab2",
  Solar: "#d99b26",
  Bioenergy: "#5b8c5a",
  "Other renewables": "#82a88a",
  Fossil: "#7a4b3a",
  Clean: "#1c7c6e",
  Renewables: "#2d8a68",
  "Wind and solar": "#3b9ab2",
  "Hydro, bioenergy and other renewables": "#5b8c5a",
  "Total generation": "#1c5d63",
  "Net imports": "#64707d",
  Demand: "#1a2129",
};

export const COMPARISON_PALETTE = [
  "#1c5d63",
  "#c77d4e",
  "#6b5b95",
  "#d99b26",
  "#2b7a9b",
  "#8b1e1e",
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
