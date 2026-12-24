"""Timeseries service for electricity mix, emissions, and multi-area comparisons."""

from __future__ import annotations

from typing import Any

from app.config import (
    COUNTRY_AREA_TYPE,
    FUEL_SOURCES,
    SOURCE_ROLE_MAP,
    Settings,
)
from app.ingestion import EmberRepository
from app.schemas import TimeseriesResponse

from .analytics_utils import (
    DatasetCache,
    build_coverage_info,
    safe_float,
    validate_area,
    validate_source,
    validate_stackable_sources,
    validate_year_range,
)
from .errors import ApiValidationError

_TIMESERIES_CACHE = DatasetCache(maxsize=256)

ALLOWED_MODES = ("mix_fuels", "mix_fossil_clean", "sources", "emissions", "compare_areas")

METRIC_COLUMN_MAP: dict[str, tuple[str, str]] = {
    "generation_twh": ("generation_twh", "TWh"),
    "share_of_generation_pct": ("share_of_generation_pct", "%"),
    "emissions_mtco2e": ("emissions_mtco2e", "MtCO2e"),
    "share_of_emissions_pct": ("share_of_emissions_pct", "%"),
    "emissions_intensity_gco2e_per_kwh": ("emissions_intensity_gco2e_per_kwh", "gCO2e/kWh"),
    "capacity_gw": ("capacity_gw", "GW"),
}


def _validate_metric(metric: str) -> tuple[str, str]:
    if metric not in METRIC_COLUMN_MAP:
        raise ApiValidationError(
            error_code="unknown_metric",
            message=f"Unknown metric '{metric}'.",
            allowed_values=sorted(METRIC_COLUMN_MAP.keys()),
        )
    return METRIC_COLUMN_MAP[metric]


def get_timeseries(
    repo: EmberRepository,
    settings: Settings,
    *,
    mode: str = "mix_fuels",
    areas: list[str] | None = None,
    sources: list[str] | None = None,
    start_year: int = 2000,
    end_year: int | None = None,
    metric: str = "generation_twh",
    stacked: bool = False,
) -> TimeseriesResponse:
    """Return validated, server-aggregated timeseries data for charting."""
    if mode not in ALLOWED_MODES:
        raise ApiValidationError(
            error_code="invalid_timeseries_mode",
            message=f"Unknown timeseries mode '{mode}'.",
            allowed_values=list(ALLOWED_MODES),
        )

    df = repo.get_dataframe()
    y_max_data = int(df["year"].max())
    resolved_end = y_max_data if end_year is None else end_year
    validate_year_range(df, start_year, resolved_end)

    col_name, unit_label = _validate_metric(metric)

    norm_areas = tuple(a.strip() for a in (areas or ["World"]) if a.strip()) or ("World",)
    norm_sources = (
        tuple(s.strip() for s in sources if s.strip()) if sources else None
    )
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
        mode,
        norm_areas,
        norm_sources,
        int(start_year),
        int(resolved_end),
        metric,
        bool(stacked),
    )
    cached = _TIMESERIES_CACHE.get(cache_key)
    if cached is not None:
        return cached

    selected_areas = list(norm_areas)
    for a in selected_areas:
        validate_area(df, a)

    # Check area types and forbid mixing countries and regions
    area_types = (
        df.loc[df["area"].isin(selected_areas), ["area", "area_type"]]
        .drop_duplicates()
        .set_index("area")["area_type"]
        .to_dict()
    )
    unique_types = set(area_types.values())
    if len(unique_types) > 1:
        raise ApiValidationError(
            error_code="mixed_area_types",
            message=(
                "Cannot mix countries and regions in the same comparison. "
                "Select countries only or regions only."
            ),
            allowed_values=["Country or economy", "Region"],
        )
    only_type = next(iter(unique_types))
    area_scope = (
        "single_area"
        if len(selected_areas) == 1
        else ("countries" if only_type == COUNTRY_AREA_TYPE else "regions")
    )

    notes: list[str] = []
    stackable = False
    level_label = ""
    resolved_sources: list[str]

    if mode == "mix_fuels":
        primary_area = selected_areas[0]
        selected_areas = [primary_area]
        area_scope = "single_area"
        resolved_sources = list(FUEL_SOURCES)
        stackable = metric in ("generation_twh", "share_of_generation_pct", "emissions_mtco2e")
        level_label = "Mutually exclusive fuels (9 fuels = Total generation)"
    elif mode == "mix_fossil_clean":
        primary_area = selected_areas[0]
        selected_areas = [primary_area]
        area_scope = "single_area"
        resolved_sources = ["Fossil", "Clean"]
        stackable = metric in ("generation_twh", "share_of_generation_pct")
        level_label = "Mutually exclusive subtotals (Fossil + Clean = Total generation)"
        notes.append("Clean = Renewables + Nuclear (includes Bioenergy).")
    elif mode == "sources":
        primary_area = selected_areas[0]
        selected_areas = [primary_area]
        area_scope = "single_area"
        resolved_sources = [s.strip() for s in (sources or list(FUEL_SOURCES)) if s.strip()]
        for s in resolved_sources:
            validate_source(s)
        if stacked:
            level_label = validate_stackable_sources(resolved_sources)
            stackable = True
        else:
            # Determine if selection happens to be safely stackable
            try:
                level_label = validate_stackable_sources(resolved_sources)
                stackable = True
            except ApiValidationError:
                stackable = False
                level_label = "Unstacked multi-source view (overlapping or non-additive labels)"
                notes.append(
                    "Selected sources overlap or include trade/demand; do not stack or sum them."
                )
    elif mode == "emissions":
        primary_area = selected_areas[0]
        selected_areas = [primary_area]
        area_scope = "single_area"
        resolved_sources = [s.strip() for s in (sources or ["Total generation"]) if s.strip()]
        for s in resolved_sources:
            validate_source(s)
        if stacked:
            level_label = validate_stackable_sources(resolved_sources)
            stackable = True
        else:
            level_label = "Emissions lifecycle series (modelled factors)"
        notes.append(
            "Emissions are lifecycle estimates from emission factors, not direct measurements. "
            "Co-movement with generation does not prove causation."
        )
    else:  # compare_areas
        if len(selected_areas) > 10:
            raise ApiValidationError(
                error_code="too_many_areas",
                message="Compare at most 10 areas at once.",
            )
        chosen_src = (sources[0].strip() if sources else "Total generation")
        validate_source(chosen_src)
        resolved_sources = [chosen_src]
        stackable = False
        level_label = f"Area comparison on single source: {chosen_src}"

    sub = df.loc[
        df["area"].isin(selected_areas)
        & df["electricity_source"].isin(resolved_sources)
        & (df["year"] >= start_year)
        & (df["year"] <= resolved_end)
    ].sort_values(["year", "area", "electricity_source"])

    last_years = (
        df.loc[df["area"].isin(selected_areas)]
        .groupby("area")["year"]
        .max()
        .to_dict()
    )
    last_years_clean = {str(k): int(v) for k, v in last_years.items()}

    # Build wide chart-ready points list in a single O(N) pass (no per-year .loc slicing)
    years_present = sorted(int(y) for y in sub["year"].unique().tolist())
    points: list[dict[str, Any]] = []

    if mode == "compare_areas":
        lookup: dict[tuple[int, str], float | None] = {}
        for yr_val, area_val, metric_val in zip(
            sub["year"].tolist(),
            sub["area"].tolist(),
            sub[col_name].tolist(),
            strict=False,
        ):
            key = (int(yr_val), str(area_val))
            if key not in lookup:
                lookup[key] = safe_float(metric_val, 3)

        for yr in years_present:
            row_dict: dict[str, Any] = {
                "year": yr,
                "is_provisional": (yr == settings.provisional_year),
            }
            for area_name in selected_areas:
                row_dict[area_name] = lookup.get((yr, area_name))
            points.append(row_dict)
        series_metadata = [
            {
                "key": a,
                "label": a,
                "area_type": str(area_types[a]),
                "last_observation_year": last_years_clean.get(a),
            }
            for a in selected_areas
        ]
    elif mode == "emissions" and len(resolved_sources) == 1:
        src_name = resolved_sources[0]
        seen_years: set[int] = set()
        for yr_val, gen_val, em_val, sh_val, int_val in zip(
            sub["year"].tolist(),
            sub["generation_twh"].tolist(),
            sub["emissions_mtco2e"].tolist(),
            sub["share_of_emissions_pct"].tolist(),
            sub["emissions_intensity_gco2e_per_kwh"].tolist(),
            strict=False,
        ):
            yr = int(yr_val)
            if yr in seen_years:
                continue
            seen_years.add(yr)
            points.append(
                {
                    "year": yr,
                    "source": src_name,
                    "generation_twh": safe_float(gen_val, 3),
                    "emissions_mtco2e": safe_float(em_val, 3),
                    "share_of_emissions_pct": safe_float(sh_val, 2),
                    "emissions_intensity_gco2e_per_kwh": safe_float(int_val, 2),
                    "is_provisional": (yr == settings.provisional_year),
                }
            )
        series_metadata = [
            {
                "key": src_name,
                "label": src_name,
                "row_type": SOURCE_ROLE_MAP[src_name].value,
                "last_observation_year": last_years_clean.get(selected_areas[0]),
            }
        ]
    else:
        src_lookup: dict[tuple[int, str], float | None] = {}
        for yr_val, src_val, metric_val in zip(
            sub["year"].tolist(),
            sub["electricity_source"].tolist(),
            sub[col_name].tolist(),
            strict=False,
        ):
            key = (int(yr_val), str(src_val))
            if key not in src_lookup:
                src_lookup[key] = safe_float(metric_val, 3)

        for yr in years_present:
            row_dict = {
                "year": yr,
                "is_provisional": (yr == settings.provisional_year),
            }
            for src_name in resolved_sources:
                row_dict[src_name] = src_lookup.get((yr, src_name))
            points.append(row_dict)
        series_metadata = [
            {
                "key": s,
                "label": s,
                "row_type": SOURCE_ROLE_MAP[s].value,
            }
            for s in resolved_sources
        ]

    coverage = build_coverage_info(
        settings=settings,
        area_scope=area_scope,
        area_count=len(selected_areas),
        country_count=len(selected_areas) if only_type == COUNTRY_AREA_TYPE else 0,
        year_min=years_present[0] if years_present else start_year,
        year_max=years_present[-1] if years_present else resolved_end,
        area_last_years=last_years_clean,
    )

    units = (
        {
            "generation_twh": "TWh",
            "emissions_mtco2e": "MtCO2e",
            "share_of_emissions_pct": "%",
            "emissions_intensity_gco2e_per_kwh": "gCO2e/kWh",
        }
        if mode == "emissions" and len(resolved_sources) == 1
        else {metric: unit_label}
    )

    response = TimeseriesResponse(
        mode=mode,
        stackable=stackable,
        level_label=level_label,
        metric=metric,
        areas=selected_areas,
        sources=resolved_sources,
        points=points,
        series_metadata=series_metadata,
        coverage=coverage,
        units=units,
        notes=notes,
    )
    _TIMESERIES_CACHE.set(cache_key, response)
    return response
