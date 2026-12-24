import React from "react";
import { getIso2Code } from "../data/iso3ToIso2";

const SOURCE_ICON_META = {
  Solar: { bg: "#fef3c7", color: "#d97706", path: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0-5v2.2m0 15.6V22M4.9 4.9l1.6 1.6m11 11 1.6 1.6M2 12h2.2m15.6 0H22M4.9 19.1l1.6-1.6m11-11 1.6-1.6" },
  Wind: { bg: "#e0f2fe", color: "#0284c7", path: "M12 12a1.8 1.8 0 1 0 0 .1V12Zm0-1.8c0-3.5-1.2-6.2 0-7.2 1.2 1 0 3.7 0 7.2Zm-1.5 2.8c-3 1.7-5.9 2.1-6.2.8.3-1.4 3.2-2.6 6.2-.8Zm3 0c3 1.7 5.9 2.1 6.2.8-.3-1.4-3.2-2.6-6.2-.8ZM12 13.8V21" },
  Hydro: { bg: "#dbeafe", color: "#2563eb", path: "M12 2.8C8.5 7.6 5.5 11.2 5.5 14.8a6.5 6.5 0 0 0 13 0c0-3.6-3-7.2-6.5-12Z" },
  Nuclear: { bg: "#ede9fe", color: "#7c3aed", path: "M12 12h.01M12 7c3.9 0 7 2.2 7 5s-3.1 5-7 5-7-2.2-7-5 3.1-5 7-5Zm-4.3-2.5c2 3.3 2 7.2 0 10.5m8.6-10.5c-2 3.3-2 7.2 0 10.5" },
  Bioenergy: { bg: "#dcfce7", color: "#15803d", path: "M19 4C11 4 5 9 5 17c8 0 14-5 14-13ZM5 17l7-7" },
  "Other renewables": { bg: "#d1fae5", color: "#059669", path: "M12 21V9m0 0c0-4 3.5-6 7-6 0 4-3 6-7 6Zm0 4c0-3-3-5-6-5 0 3.5 2.5 5 6 5Z" },
  Coal: { bg: "#e2e8f0", color: "#334155", path: "M4 15.5 9.5 10l4 3 6.5-6.5V19H4v-3.5Z" },
  Gas: { bg: "#ffedd5", color: "#ea580c", path: "M12 2.5c2.2 3.4 5.8 6.4 5.8 11.2a5.8 5.8 0 1 1-11.6 0c0-2.6 1.2-4.7 2.5-6.3.1 1.6 1 2.7 2.1 2.8-.6-2.9.2-5.5 1.2-7.7Z" },
  "Other fossil": { bg: "#f3e8e2", color: "#9a3412", path: "M6 19h12M8 19v-7a4 4 0 0 1 8 0v7M10 12h4" },
  Fossil: { bg: "#ffedd5", color: "#ea580c", path: "M12 2.5c2.2 3.4 5.8 6.4 5.8 11.2a5.8 5.8 0 1 1-11.6 0c0-2.6 1.2-4.7 2.5-6.3.1 1.6 1 2.7 2.1 2.8-.6-2.9.2-5.5 1.2-7.7Z" },
  Clean: { bg: "#d1fae5", color: "#059669", path: "M12 3 5 6v5.5c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Zm-2.5 9.2 1.8 1.8 3.7-4" },
  Renewables: { bg: "#dcfce7", color: "#16a34a", path: "M19 4C11 4 5 9 5 17c8 0 14-5 14-13ZM5 17l7-7" },
  "Wind and solar": { bg: "#e0f2fe", color: "#0284c7", path: "M13 2 4 14h6l-1 8 9-12h-6l1-8Z" },
  "Hydro, bioenergy and other renewables": { bg: "#d1fae5", color: "#059669", path: "M12 3C8.5 7.5 6 10.7 6 14a6 6 0 0 0 12 0c0-3.3-2.5-6.5-6-11Z" },
  "Total generation": { bg: "#e0f2fe", color: "#0284c7", path: "M13 2 4 14h6l-1 8 9-12h-6l1-8Z" },
  Demand: { bg: "#ffedd5", color: "#ea580c", path: "M13 2 4 14h6l-1 8 9-12h-6l1-8Z" },
  "Net imports": { bg: "#e2e8f0", color: "#475569", path: "M4 8h13m-3-3 3 3-3 3M20 16H7m3-3-3 3 3 3" },
};

const REGION_COLORS = {
  World: { bg: "#e0f2fe", color: "#0284c7" },
  Africa: { bg: "#fef3c7", color: "#d97706" },
  AU: { bg: "#fef3c7", color: "#b45309" },
  Asia: { bg: "#ffedd5", color: "#ea580c" },
  Europe: { bg: "#e0e7ff", color: "#4f46e5" },
  "North America": { bg: "#dbeafe", color: "#2563eb" },
  "Latin America and Caribbean": { bg: "#d1fae5", color: "#059669" },
  "Middle East": { bg: "#fce7f3", color: "#be185d" },
  MENA: { bg: "#fce7f3", color: "#be185d" },
  Oceania: { bg: "#cffafe", color: "#0891b2" },
  G20: { bg: "#f1f5f9", color: "#0f172a" },
  G7: { bg: "#ede9fe", color: "#6d28d9" },
  OECD: { bg: "#e0f2fe", color: "#0369a1" },
  ASEAN: { bg: "#dcfce7", color: "#15803d" },
};

/**
 * Circular badge icon for countries (real MIT `flag-icons` flags), regions (globe emblems),
 * electricity sources/fuels, calendar years, diagnostic checks, and forecast models.
 */
export default function EntityIcon({ type = "auto", name = "", iso3 = "", size = "md" }) {
  const cls = `entity-icon entity-icon--${size}`;

  // 1. Country flag logo via ISO-3 -> ISO-2
  const iso2 = getIso2Code(iso3);
  if (iso2 && type !== "source" && type !== "year" && type !== "issue" && type !== "model") {
    return (
      <span className={`${cls} entity-icon--flag`} aria-hidden="true">
        <span className={`fi fi-${iso2} fis`} />
      </span>
    );
  }

  // 2. EU official flag
  if ((type === "region" || type === "auto") && name === "EU") {
    return (
      <span className={`${cls} entity-icon--flag`} aria-hidden="true">
        <span className="fi fi-eu fis" />
      </span>
    );
  }

  // 3. Electricity source / fuel icon
  if (type === "source" || (type === "auto" && SOURCE_ICON_META[name])) {
    const meta = SOURCE_ICON_META[name] || {
      bg: "#f1f5f9",
      color: "#475569",
      path: "M13 2 4 14h6l-1 8 9-12h-6l1-8Z",
    };
    return (
      <span
        className={cls}
        style={{ background: meta.bg, color: meta.color }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d={meta.path} />
        </svg>
      </span>
    );
  }

  // 4. Region globe emblem
  if (type === "region" || (type === "auto" && REGION_COLORS[name])) {
    const theme = REGION_COLORS[name] || { bg: "#e0f2fe", color: "#0284c7" };
    return (
      <span
        className={cls}
        style={{ background: theme.bg, color: theme.color }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </svg>
      </span>
    );
  }

  // 5. Year badge
  if (type === "year") {
    return (
      <span
        className={cls}
        style={{ background: "#f1f5f9", color: "#475569" }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
          <path d="M8 3v4m8-4v4M3.5 10h17" />
        </svg>
      </span>
    );
  }

  // 6. Diagnostic issue / check badge
  if (type === "issue" || type === "check") {
    return (
      <span
        className={cls}
        style={{ background: "#ffedd5", color: "#ea580c" }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3 4 6.2v5.4c0 4.4 3.1 8 8 9.4 4.9-1.4 8-5 8-9.4V6.2L12 3Zm0 5.5v4m0 3.5h.01" />
        </svg>
      </span>
    );
  }

  // 7. Forecast model badge
  if (type === "model") {
    return (
      <span
        className={cls}
        style={{ background: "#ede9fe", color: "#7c3aed" }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 17 9 11l4 4 8-9m-5 0h5v5" />
        </svg>
      </span>
    );
  }

  // Generic crisp fallback circle
  return (
    <span
      className={cls}
      style={{ background: "#f1f5f9", color: "#64748b" }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="6" />
      </svg>
    </span>
  );
}
