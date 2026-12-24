"""Capacity vs generation service with fuel-only rough annual utilisation proxy."""

from __future__ import annotations

from app.config import FUEL_SOURCES, RowType, Settings
from app.ingestion import EmberRepository
from app.schemas import CapacityPoint, CapacityResponse

from .analytics_utils import (
    DatasetCache,
    build_coverage_info,
    get_source_role,
    safe_float,
    validate_area,
    validate_source,
    validate_year,
    validate_year_range,
)
from .errors import ApiValidationError

_CAPACITY_CACHE = DatasetCache(maxsize=256)

CAPACITY_CAVEATS: tuple[str, ...] = (
    "Generation / (capacity × 8.76) is labelled a 'rough annual utilisation proxy', "
    "NOT a verified capacity factor.",
    "The utilisation proxy is shown ONLY for single-fuel rows with capacity ≥ 0.1 GW "
    "and is never averaged across areas.",
    "Per Ember's methodology, coal and gas report gross capacity while other sources "
    "report net capacity, and solar mixes AC and DC ratings.",
    "Capacity is absent before 2000 and has higher missingness in provisional 2025 data.",
)


def _to_capacity_point(row, provisional_year: int) -> CapacityPoint:
    flag_cf = bool(row["flag_impossible_cf_derived"])
    flag_zero = bool(row["flag_gen_with_zero_cap_derived"])
    warnings: list[str] = []
    if flag_cf:
        ratio = safe_float(row["capacity_factor_ratio_derived"], 2)
        warnings.append(
            f"Rough utilisation proxy ({ratio:.2f} / >100%) exceeds annual physical maximum."
        )
    if flag_zero:
        warnings.append(
            "Meaningful generation (>0.05 TWh) reported with 0 GW capacity "
            "(possibly co-firing capacity booked under gas)."
        )
    is_fuel = str(row["row_type"]) == RowType.FUEL.value
    util_proxy = safe_float(row["utilisation_proxy_derived"], 4) if is_fuel else None

    return CapacityPoint(
        year=int(row["year"]),
        source=str(row["electricity_source"]),
        row_type=str(row["row_type"]),
        capacity_gw=safe_float(row["capacity_gw"], 2),
        generation_twh=safe_float(row["generation_twh"], 3),
        utilisation_proxy_derived=util_proxy,
        flag_impossible_cf=flag_cf,
        flag_gen_with_zero_cap=flag_zero,
        warning_message=" ".join(warnings) if warnings else None,
        is_provisional=(int(row["year"]) == provisional_year),
    )


def get_capacity(
    repo: EmberRepository,
    settings: Settings,
    *,
    area: str = "World",
    sources: list[str] | None = None,
    start_year: int = 2000,
    end_year: int | None = None,
    selected_year: int | None = None,
) -> CapacityResponse:
    """Return capacity (GW) beside generation (TWh) and fuel-only utilisation proxy."""
    norm_sources = tuple(s.strip() for s in sources if s.strip()) if sources else None
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
        area,
        norm_sources,
        int(start_year),
        end_year,
        selected_year,
    )
    cached = _CAPACITY_CACHE.get(cache_key)
    if cached is not None:
        return cached
    df = repo.get_dataframe()
    validate_area(df, area)

    resolved_sources = [s.strip() for s in (sources or list(FUEL_SOURCES)) if s.strip()]
    if not resolved_sources:
        resolved_sources = list(FUEL_SOURCES)
    for s in resolved_sources:
        validate_source(s)
        role = get_source_role(s)
        if role in (RowType.TRADE, RowType.DEMAND):
            raise ApiValidationError(
                error_code="source_has_no_capacity",
                message=(
                    f"Source '{s}' ({role.value}) has no installed capacity in Ember's dataset."
                ),
                allowed_values=list(FUEL_SOURCES),
            )

    y_max_data = int(df["year"].max())
    resolved_end = y_max_data if end_year is None else end_year
    validate_year_range(df, start_year, resolved_end)

    area_df = df.loc[df["area"] == area].copy()
    area_type = str(area_df["area_type"].iloc[0])
    last_obs_year = int(area_df["year"].max())

    if selected_year is None:
        snap_year = min(resolved_end, last_obs_year)
    else:
        validate_year(df, selected_year)
        snap_year = selected_year

    sub = area_df.loc[
        area_df["electricity_source"].isin(resolved_sources)
        & (area_df["year"] >= start_year)
        & (area_df["year"] <= resolved_end)
    ].sort_values(["year", "electricity_source"])

    series = [_to_capacity_point(r, settings.provisional_year) for r in sub.to_dict("records")]

    snap_df = area_df.loc[
        (area_df["year"] == snap_year)
        & area_df["electricity_source"].isin(list(FUEL_SOURCES))
    ].sort_values("electricity_source")
    snapshot_by_fuel = [
        _to_capacity_point(r, settings.provisional_year) for r in snap_df.to_dict("records")
    ]

    # Missingness summary for this area (excluding trade and demand)
    cap_elig = area_df.loc[~area_df["row_type"].isin([RowType.TRADE.value, RowType.DEMAND.value])]
    pre_df = cap_elig.loc[cap_elig["year"] < 2000]
    mid_df = cap_elig.loc[
        (cap_elig["year"] >= 2000) & (cap_elig["year"] <= settings.latest_reported_year)
    ]
    prov_df = cap_elig.loc[cap_elig["year"] == settings.provisional_year]

    missingness_summary = {
        "missing_pct_pre_2000": (
            round(float(pre_df["capacity_gw"].isna().mean()) * 100.0, 2) if len(pre_df) else None
        ),
        f"missing_pct_2000_{settings.latest_reported_year}": (
            round(float(mid_df["capacity_gw"].isna().mean()) * 100.0, 2) if len(mid_df) else None
        ),
        f"missing_pct_{settings.provisional_year}": (
            round(float(prov_df["capacity_gw"].isna().mean()) * 100.0, 2) if len(prov_df) else None
        ),
    }

    anomaly_counts = {
        "impossible_cf_rows": int(sub["flag_impossible_cf_derived"].sum()),
        "gen_with_zero_cap_rows": int(sub["flag_gen_with_zero_cap_derived"].sum()),
    }

    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if area_type == "Country or economy" else 0,
        year_min=start_year,
        year_max=resolved_end,
        selected_year=snap_year,
        area_last_years={area: last_obs_year},
    )

    response = CapacityResponse(
        area=area,
        area_type=area_type,
        year_min=start_year,
        year_max=resolved_end,
        selected_year=snap_year,
        sources=resolved_sources,
        series=series,
        snapshot_by_fuel=snapshot_by_fuel,
        missingness_summary=missingness_summary,
        anomaly_counts=anomaly_counts,
        methodology_caveats=list(CAPACITY_CAVEATS),
        coverage=coverage,
        units={
            "capacity_gw": "GW",
            "generation_twh": "TWh",
            "utilisation_proxy_derived": "ratio (0–1 typical; >1 flagged)",
        },
    )
    _CAPACITY_CACHE.set(cache_key, response)
    return response
