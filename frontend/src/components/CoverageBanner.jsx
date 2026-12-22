import React from "react";

export default function CoverageBanner({ coverage, label }) {
  if (!coverage) return null;

  const yearLabel =
    coverage.selected_year !== null && coverage.selected_year !== undefined
      ? String(coverage.selected_year)
      : coverage.year_min && coverage.year_max
        ? `${coverage.year_min}–${coverage.year_max}`
        : "—";

  const scopeText =
    coverage.area_scope === "countries"
      ? `${coverage.country_count ?? coverage.area_count} countries/economies`
      : coverage.area_scope === "regions"
        ? `${coverage.area_count} overlapping regions/groups`
        : `${coverage.area_count} selected area${coverage.area_count === 1 ? "" : "s"}`;

  return (
    <div className="coverage-strip" role="region" aria-label="Data coverage and caveats">
      <div className="coverage-meta">
        {label ? (
          <span>
            <strong>View:</strong> {label}
          </span>
        ) : null}
        <span>
          <strong>Coverage:</strong> {scopeText}
        </span>
        <span>
          <strong>Period:</strong> <span className="num">{yearLabel}</span>
        </span>
        {coverage.fixed_panel_applied ? (
          <span className="badge badge-info">
            Fixed panel ({coverage.fixed_panel_country_count ?? coverage.area_count} shared areas)
          </span>
        ) : null}
        {coverage.includes_provisional_year ? (
          <span className="badge badge-warn">
            {coverage.provisional_year} provisional &amp; incomplete
          </span>
        ) : null}
      </div>

      {coverage.provisional_banner ? (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 0 }}>
          <strong>Provisional data notice:</strong> {coverage.provisional_banner}
        </div>
      ) : null}

      {coverage.pre_2000_warning ? (
        <div className="banner banner-info" role="note" style={{ marginBottom: 0 }}>
          <strong>Historical coverage note:</strong> {coverage.pre_2000_warning}
        </div>
      ) : null}

      {coverage.differing_last_years_warning ? (
        <div className="banner banner-warn" role="note" style={{ marginBottom: 0 }}>
          <strong>Comparability warning:</strong> {coverage.differing_last_years_warning}
        </div>
      ) : null}
    </div>
  );
}
