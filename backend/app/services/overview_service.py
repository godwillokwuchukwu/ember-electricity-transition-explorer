"""Overview / story landing analytics service."""

from __future__ import annotations

from typing import Any

from app.config import Settings
from app.ingestion import EmberRepository
from app.schemas import (
    FixedPanelComparison,
    OverviewKpis,
    OverviewResponse,
    OverviewTrendPoint,
)

from .analytics_utils import (
    DatasetCache,
    build_coverage_info,
    compute_fixed_panel_comparison,
    safe_float,
    validate_area,
    validate_year,
)
from .errors import ApiValidationError

_OVERVIEW_CACHE = DatasetCache(maxsize=256)

OVERVIEW_UNITS: dict[str, str] = {
    "generation": "TWh",
    "share": "%",
    "share_change": "percentage points",
    "emissions": "MtCO2e",
    "intensity": "gCO2e/kWh",
}

KPI_DEFINITIONS: dict[str, str] = {
    "clean_share": "Clean = Renewables + Nuclear (includes Bioenergy).",
    "renewables_share": "Renewables = Hydro + Wind + Solar + Bioenergy + Other renewables.",
    "fossil_share": "Fossil = Coal + Gas + Other fossil.",
    "emissions": (
        "Modelled lifecycle greenhouse gas emissions (not directly measured). "
        "Wind and solar have non-zero lifecycle values."
    ),
    "intensity": "Total emissions divided by total generation (gCO2e/kWh).",
}


def _build_annotations(
    area: str,
    selected_year: int,
    compare_year: int | None,
    by_year_source: dict[int, dict[str, dict[str, Any]]],
    provisional_year: int,
) -> list[dict[str, Any]]:
    """Produce 2–3 strictly factual, non-causal pattern notes from backend rows."""
    notes: list[dict[str, Any]] = []
    cur = by_year_source.get(selected_year, {})

    if compare_year is not None and compare_year in by_year_source:
        prev = by_year_source[compare_year]
        tot_cur = safe_float(cur.get("Total generation", {}).get("generation_twh"))
        tot_prev = safe_float(prev.get("Total generation", {}).get("generation_twh"))
        sol_cur = safe_float(cur.get("Solar", {}).get("generation_twh"))
        sol_prev = safe_float(prev.get("Solar", {}).get("generation_twh"))
        wnd_cur = safe_float(cur.get("Wind", {}).get("generation_twh"))
        wnd_prev = safe_float(prev.get("Wind", {}).get("generation_twh"))
        if (
            tot_cur is not None
            and tot_prev is not None
            and sol_cur is not None
            and sol_prev is not None
            and wnd_cur is not None
            and wnd_prev is not None
        ):
            tot_delta = tot_cur - tot_prev
            ws_delta = (sol_cur - sol_prev) + (wnd_cur - wnd_prev)
            notes.append(
                {
                    "id": "wind_solar_vs_total_delta",
                    "title": (
                        f"Wind + solar change vs total change ({compare_year}→{selected_year})"
                    ),
                    "year": selected_year,
                    "text": (
                        f"In {area}, wind and solar changed by {ws_delta:+,.1f} TWh between "
                        f"{compare_year} and {selected_year}, while total generation changed by "
                        f"{tot_delta:+,.1f} TWh."
                    ),
                }
            )

        em_cur = safe_float(cur.get("Total generation", {}).get("emissions_mtco2e"))
        em_prev = safe_float(prev.get("Total generation", {}).get("emissions_mtco2e"))
        if (
            em_cur is not None
            and em_prev is not None
            and tot_cur is not None
            and tot_prev is not None
        ):
            notes.append(
                {
                    "id": "emissions_vs_generation_move",
                    "title": f"Emissions and generation move ({compare_year}→{selected_year})",
                    "year": selected_year,
                    "text": (
                        f"Modelled lifecycle emissions changed by {em_cur - em_prev:+,.1f} MtCO2e "
                        f"({em_prev:,.1f}→{em_cur:,.1f}) alongside a "
                        f"{tot_cur - tot_prev:+,.1f} TWh change in generation."
                    ),
                }
            )

    if selected_year == provisional_year:
        notes.append(
            {
                "id": "provisional_status",
                "title": f"{provisional_year} figures are provisional",
                "year": selected_year,
                "text": (
                    f"Ember estimates missing {provisional_year} national data from monthly "
                    "series. Treat headline shifts as provisional pending full annual reporting."
                ),
            }
        )

    return notes[:3]


def get_overview(
    repo: EmberRepository,
    settings: Settings,
    *,
    area: str = "World",
    year: int | None = None,
    compare_year: int | None = None,
    fixed_panel: bool = False,
) -> OverviewResponse:
    """Compute Overview KPIs, annual trend series, annotations, and optional fixed panel."""
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
        area,
        year,
        compare_year,
        bool(fixed_panel),
    )
    cached = _OVERVIEW_CACHE.get(cache_key)
    if cached is not None:
        return cached

    df = repo.get_dataframe()
    validate_area(df, area)

    area_df = df.loc[df["area"] == area].copy()
    area_type = str(area_df["area_type"].iloc[0])
    available_years = sorted(int(y) for y in area_df["year"].unique().tolist())
    last_obs_year = available_years[-1]

    if year is None:
        selected_year = last_obs_year
    else:
        validate_year(df, year)
        if year not in available_years:
            raise ApiValidationError(
                error_code="year_not_available_for_area",
                message=(
                    f"Area '{area}' has no rows for {year}. "
                    f"Available range: {available_years[0]}–{last_obs_year}."
                ),
                allowed_values=[str(available_years[0]), str(last_obs_year)],
            )
        selected_year = year

    if compare_year is not None:
        validate_year(df, compare_year)
        cmp_year: int | None = compare_year
    else:
        cmp_year = (selected_year - 1) if (selected_year - 1) in available_years else None

    # Build fast O(N) lookup across area years without iterrows()
    by_year_source: dict[int, dict[str, dict[str, Any]]] = {}
    for rec in area_df.to_dict(orient="records"):
        yr_key = int(rec["year"])
        src_key = str(rec["electricity_source"])
        by_year_source.setdefault(yr_key, {})[src_key] = rec

    cur = by_year_source[selected_year]
    tot_row = cur.get("Total generation")
    clean_row = cur.get("Clean")
    ren_row = cur.get("Renewables")
    fos_row = cur.get("Fossil")
    sol_row = cur.get("Solar")
    wnd_row = cur.get("Wind")
    coal_row = cur.get("Coal")
    ni_row = cur.get("Net imports")
    dem_row = cur.get("Demand")

    def _get(row: dict[str, Any] | None, col: str, digits: int = 3) -> float | None:
        if row is None:
            return None
        return safe_float(row.get(col), digits)

    kpis = OverviewKpis(
        total_generation_twh=_get(tot_row, "generation_twh", 3),
        total_generation_yoy_twh=_get(tot_row, "generation_yoy_twh", 3),
        total_generation_yoy_pct_derived=_get(tot_row, "generation_yoy_pct_derived", 2),
        clean_share_pct=_get(clean_row, "share_of_generation_pct", 2),
        clean_share_yoy_pp=_get(clean_row, "share_of_generation_yoy_pp", 2),
        renewables_share_pct=_get(ren_row, "share_of_generation_pct", 2),
        renewables_share_yoy_pp=_get(ren_row, "share_of_generation_yoy_pp", 2),
        fossil_share_pct=_get(fos_row, "share_of_generation_pct", 2),
        fossil_share_yoy_pp=_get(fos_row, "share_of_generation_yoy_pp", 2),
        solar_share_pct=_get(sol_row, "share_of_generation_pct", 2),
        wind_share_pct=_get(wnd_row, "share_of_generation_pct", 2),
        coal_share_pct=_get(coal_row, "share_of_generation_pct", 2),
        emissions_mtco2e=_get(tot_row, "emissions_mtco2e", 3),
        emissions_yoy_mtco2e=_get(tot_row, "emissions_yoy_mtco2e", 3),
        emissions_intensity_gco2e_per_kwh=_get(tot_row, "emissions_intensity_gco2e_per_kwh", 2),
        net_imports_twh=_get(ni_row, "generation_twh", 3),
        demand_twh=_get(dem_row, "generation_twh", 3),
        definitions=dict(KPI_DEFINITIONS),
    )

    trend: list[OverviewTrendPoint] = []
    for yr in available_years:
        ymap = by_year_source[yr]
        t_r = ymap.get("Total generation")
        trend.append(
            OverviewTrendPoint(
                year=yr,
                total_generation_twh=_get(t_r, "generation_twh", 3),
                clean_share_pct=_get(ymap.get("Clean"), "share_of_generation_pct", 2),
                renewables_share_pct=_get(ymap.get("Renewables"), "share_of_generation_pct", 2),
                fossil_share_pct=_get(ymap.get("Fossil"), "share_of_generation_pct", 2),
                solar_share_pct=_get(ymap.get("Solar"), "share_of_generation_pct", 2),
                wind_share_pct=_get(ymap.get("Wind"), "share_of_generation_pct", 2),
                coal_share_pct=_get(ymap.get("Coal"), "share_of_generation_pct", 2),
                emissions_mtco2e=_get(t_r, "emissions_mtco2e", 3),
                emissions_intensity_gco2e_per_kwh=_get(
                    t_r, "emissions_intensity_gco2e_per_kwh", 2
                ),
                is_provisional=(yr == settings.provisional_year),
            )
        )

    is_tiny = bool(tot_row["flag_tiny_system_derived"]) if tot_row is not None else False
    annotations = _build_annotations(
        area=area,
        selected_year=selected_year,
        compare_year=cmp_year,
        by_year_source=by_year_source,
        provisional_year=settings.provisional_year,
    )

    fixed_panel_summary: FixedPanelComparison | None = None
    fp_country_count: int | None = None
    if cmp_year is not None and (fixed_panel or area == "World"):
        fp_dict = compute_fixed_panel_comparison(
            repo.get_countries_df(),
            start_year=cmp_year,
            end_year=selected_year,
            source="Total generation",
        )
        fixed_panel_summary = FixedPanelComparison(**fp_dict)
        fp_country_count = fp_dict["country_count"]

    country_cnt = fp_country_count if (fixed_panel_summary is not None and area == "World") else 1
    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=country_cnt,
        year_min=available_years[0],
        year_max=last_obs_year,
        selected_year=selected_year,
        fixed_panel_applied=fixed_panel and fixed_panel_summary is not None,
        fixed_panel_country_count=fp_country_count,
        area_last_years={area: last_obs_year},
    )

    response = OverviewResponse(
        area=area,
        area_type=area_type,
        year=selected_year,
        compare_year=cmp_year,
        last_observation_year=last_obs_year,
        is_tiny_system=is_tiny,
        kpis=kpis,
        trend=trend,
        annotations=annotations,
        fixed_panel_summary=fixed_panel_summary,
        coverage=coverage,
        units=dict(OVERVIEW_UNITS),
    )
    _OVERVIEW_CACHE.set(cache_key, response)
    return response
