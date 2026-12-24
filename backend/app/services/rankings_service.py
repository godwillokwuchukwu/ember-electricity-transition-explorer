"""Rankings and geography-comparison service with strict country/region separation."""

from __future__ import annotations

from typing import Literal

import pandas as pd

from app.config import Settings
from app.ingestion import EmberRepository
from app.schemas import PaginationInfo, RankingGroupSummary, RankingRow, RankingsResponse

from .analytics_utils import (
    MEMBERSHIP_LABELS,
    DatasetCache,
    build_coverage_info,
    compute_group_intensity,
    safe_float,
    safe_str,
    validate_continent,
    validate_ember_region,
    validate_membership,
    validate_source,
    validate_year,
)
from .errors import ApiValidationError

_RANKINGS_CACHE = DatasetCache(maxsize=256)

RANKING_METRICS: dict[str, tuple[str | None, str, bool]] = {
    # metric_name -> (df_column or None for compare delta, unit, is_share_or_pct)
    "generation_twh": ("generation_twh", "TWh", False),
    "share_of_generation_pct": ("share_of_generation_pct", "%", True),
    "share_of_generation_yoy_pp": ("share_of_generation_yoy_pp", "percentage points", True),
    "generation_yoy_twh": ("generation_yoy_twh", "TWh", False),
    "generation_yoy_pct_derived": ("generation_yoy_pct_derived", "%", True),
    "emissions_mtco2e": ("emissions_mtco2e", "MtCO2e", False),
    "share_of_emissions_pct": ("share_of_emissions_pct", "%", True),
    "emissions_intensity_gco2e_per_kwh": ("emissions_intensity_gco2e_per_kwh", "gCO2e/kWh", False),
    "capacity_gw": ("capacity_gw", "GW", False),
    "delta_twh": (None, "TWh", False),
    "delta_pp": (None, "percentage points", True),
    "delta_emissions_mtco2e": (None, "MtCO2e", False),
}


def get_rankings(
    repo: EmberRepository,
    settings: Settings,
    *,
    year: int = 2024,
    source: str = "Total generation",
    metric: str = "generation_twh",
    area_scope: Literal["countries", "regions"] = "countries",
    continent: str | None = None,
    ember_region: str | None = None,
    membership: str | None = None,
    compare_year: int | None = None,
    fixed_panel: bool = False,
    include_tiny_systems: bool = False,
    sort_order: Literal["asc", "desc"] = "desc",
    limit: int = 50,
    offset: int = 0,
) -> RankingsResponse:
    """Return paginated ranked countries or regions without ever mixing scopes."""
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
        year,
        source,
        metric,
        area_scope,
        continent,
        ember_region,
        membership,
        compare_year,
        bool(fixed_panel),
        bool(include_tiny_systems),
        sort_order,
        int(limit),
        int(offset),
    )
    cached = _RANKINGS_CACHE.get(cache_key)
    if cached is not None:
        return cached
    if area_scope not in ("countries", "regions"):
        raise ApiValidationError(
            error_code="invalid_area_scope",
            message=f"Invalid area_scope '{area_scope}'.",
            allowed_values=["countries", "regions"],
        )

    validate_source(source)
    if metric not in RANKING_METRICS:
        raise ApiValidationError(
            error_code="unknown_metric",
            message=f"Unknown ranking metric '{metric}'.",
            allowed_values=sorted(RANKING_METRICS.keys()),
        )

    all_df = repo.get_dataframe()
    validate_year(all_df, year)
    if compare_year is not None:
        validate_year(all_df, compare_year)
    if metric.startswith("delta_") and compare_year is None:
        raise ApiValidationError(
            error_code="compare_year_required",
            message=f"Metric '{metric}' requires compare_year to be specified.",
        )

    notes: list[str] = []
    if area_scope == "regions":
        if continent or ember_region or membership:
            raise ApiValidationError(
                error_code="invalid_region_filter",
                message=(
                    "Filters continent, ember_region, and membership apply only to "
                    "area_scope='countries', never to overlapping regions."
                ),
            )
        base_df = repo.get_regions_df()
        notes.append(
            "Regions overlap (e.g., G20, OECD, EU, Asia, World) and are never summed together."
        )
    else:
        base_df = repo.get_countries_df()
        if continent:
            validate_continent(base_df, continent)
            base_df = base_df.loc[base_df["continent"] == continent]
        if ember_region:
            validate_ember_region(base_df, ember_region)
            base_df = base_df.loc[base_df["ember_region"] == ember_region]
        if membership:
            validate_membership(membership)
            base_df = base_df.loc[base_df[membership]]
            notes.append(
                f"Filtered by {MEMBERSHIP_LABELS[membership]}. Current membership applies "
                "statically across all years and does not rebuild published region totals."
            )

    src_df = base_df.loc[base_df["electricity_source"] == source]
    cur_df = (
        src_df.loc[src_df["year"] == year]
        .drop_duplicates(subset=["area"], keep="first")
        .copy()
    )

    df_col, unit_label, is_pct_or_share = RANKING_METRICS[metric]
    delta_col_map = {
        "delta_twh": ("generation_twh", "TWh"),
        "delta_pp": ("share_of_generation_pct", "percentage points"),
        "delta_emissions_mtco2e": ("emissions_mtco2e", "MtCO2e"),
    }

    delta_series: pd.Series | None = None
    delta_unit: str | None = None
    fp_applied = False
    fp_country_count: int | None = None

    if compare_year is not None:
        prev_df = (
            src_df.loc[src_df["year"] == compare_year]
            .drop_duplicates(subset=["area"], keep="first")
            .set_index("area")
        )
        # Fixed panel intersection when compare_year is requested
        shared = set(cur_df["area"]).intersection(set(prev_df.index))
        cur_df = cur_df.loc[cur_df["area"].isin(shared)].copy()
        prev_aligned = prev_df.reindex(cur_df["area"])

        target_col, target_unit = delta_col_map.get(metric, ("generation_twh", "TWh"))
        delta_series = cur_df[target_col].to_numpy() - prev_aligned[target_col].to_numpy()
        cur_df["_delta_value"] = delta_series
        delta_unit = target_unit
        fp_applied = True or fixed_panel
        fp_country_count = int(len(cur_df)) if area_scope == "countries" else None
        if fixed_panel:
            notes.append(
                f"Fixed-panel mode active: {len(cur_df)} areas present in both "
                f"{compare_year} and {year}."
            )

    if metric.startswith("delta_"):
        cur_df["_rank_value"] = cur_df["_delta_value"]
    else:
        assert df_col is not None
        cur_df["_rank_value"] = cur_df[df_col]

    # Tiny-system exclusion by default for share and percentage rankings
    excluded_tiny = 0
    if is_pct_or_share and not include_tiny_systems and area_scope == "countries":
        tiny_mask = cur_df["flag_tiny_system_derived"].astype(bool)
        excluded_tiny = int(tiny_mask.sum())
        if excluded_tiny > 0:
            cur_df = cur_df.loc[~tiny_mask].copy()
            notes.append(
                f"Excluded {excluded_tiny} tiny systems (< "
                f"{settings.tiny_system_threshold_twh} TWh total generation) from percentage/share "
                "ranking. Toggle include_tiny_systems=true to include them."
            )

    # Group summary strictly for countries only (NEVER sum overlapping regions!)
    group_summary: RankingGroupSummary | None = None
    if area_scope == "countries":
        gen_valid = cur_df["generation_twh"].dropna()
        em_valid = cur_df["emissions_mtco2e"].dropna()
        group_summary = RankingGroupSummary(
            country_count=int(len(cur_df)),
            total_generation_twh=safe_float(gen_valid.sum(), 3) if len(gen_valid) else None,
            total_emissions_mtco2e=safe_float(em_valid.sum(), 3) if len(em_valid) else None,
            group_intensity_gco2e_per_kwh=safe_float(compute_group_intensity(cur_df), 2),
        )

    # Drop rows with null rank metric value from sorted positions (append nulls at end)
    ascending = sort_order == "asc"
    sorted_df = cur_df.sort_values(
        by=["_rank_value", "area"],
        ascending=[ascending, True],
        na_position="last",
        kind="mergesort",
    ).reset_index(drop=True)

    total_count = int(len(sorted_df))
    page_df = sorted_df.iloc[offset : offset + limit]

    # Build real trailing multi-year sparkline series (up to 12 years <= selected year) per area
    if metric.startswith("delta_"):
        trend_col = delta_col_map.get(metric, ("generation_twh", "TWh"))[0]
    else:
        trend_col = df_col or "generation_twh"
    page_areas = set(page_df["area"].astype(str).tolist())
    trend_by_area: dict[str, list[float]] = {}
    if page_areas and trend_col in src_df.columns:
        hist_df = (
            src_df.loc[(src_df["area"].isin(page_areas)) & (src_df["year"] <= year)]
            .dropna(subset=[trend_col])
            .sort_values(["area", "year"], kind="mergesort")
        )
        for area_name, grp in hist_df.groupby("area", sort=False):
            tail_vals = grp[trend_col].tail(12).tolist()
            trend_by_area[str(area_name)] = [round(float(v), 3) for v in tail_vals]

    items: list[RankingRow] = []
    for idx, row in page_df.iterrows():
        rank_num = int(idx) + 1
        d_val = safe_float(row["_delta_value"], 3) if compare_year is not None else None
        area_key = str(row["area"])
        items.append(
            RankingRow(
                rank=rank_num,
                area=area_key,
                area_type=str(row["area_type"]),
                iso3_code=safe_str(row["iso3_code"]),
                continent=safe_str(row["continent"]),
                ember_region=safe_str(row["ember_region"]),
                year=int(row["year"]),
                last_observation_year=int(row["area_last_year_derived"]),
                value=safe_float(row["_rank_value"], 3),
                generation_twh=safe_float(row["generation_twh"], 3),
                share_of_generation_pct=safe_float(row["share_of_generation_pct"], 2),
                emissions_mtco2e=safe_float(row["emissions_mtco2e"], 3),
                emissions_intensity_gco2e_per_kwh=safe_float(
                    row["emissions_intensity_gco2e_per_kwh"], 2
                ),
                delta_value=d_val,
                delta_unit=delta_unit,
                is_tiny_system=bool(row["flag_tiny_system_derived"]),
                is_provisional=(int(row["year"]) == settings.provisional_year),
                yearly_trend=trend_by_area.get(area_key, []),
            )
        )

    coverage = build_coverage_info(
        settings=settings,
        area_scope=area_scope,
        area_count=total_count,
        country_count=total_count if area_scope == "countries" else 0,
        year_min=min(year, compare_year) if compare_year is not None else year,
        year_max=max(year, compare_year) if compare_year is not None else year,
        selected_year=year,
        fixed_panel_applied=fp_applied,
        fixed_panel_country_count=fp_country_count,
    )

    response = RankingsResponse(
        area_scope=area_scope,
        year=year,
        compare_year=compare_year,
        source=source,
        metric=metric,
        sort_order=sort_order,
        fixed_panel_applied=fp_applied,
        include_tiny_systems=include_tiny_systems,
        excluded_tiny_systems_count=excluded_tiny,
        group_summary=group_summary,
        items=items,
        pagination=PaginationInfo(
            total_count=total_count,
            limit=limit,
            offset=offset,
            returned_count=len(items),
        ),
        coverage=coverage,
        units={
            metric: unit_label,
            "generation_twh": "TWh",
            "emissions_mtco2e": "MtCO2e",
            "emissions_intensity_gco2e_per_kwh": "gCO2e/kWh",
        },
        notes=notes,
    )
    _RANKINGS_CACHE.set(cache_key, response)
    return response
