"""Eligibility, target validation, and series-break trimming for forecasting."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

from app.config import FUEL_SOURCES, Settings
from app.schemas import HistoryPoint
from app.services.analytics_utils import safe_float, validate_area
from app.services.errors import ApiValidationError
from app.validation.checks import _detect_series_breaks

MIN_OBSERVATIONS = 15
ZERO_HEAVY_MAX_FRACTION = 0.30


@dataclass
class EligibleSeries:
    """Validated, contiguous annual series ready for chronological backtesting."""

    area: str
    area_type: str
    target: str
    source_row: str
    metric_unit: str
    years: np.ndarray
    values: np.ndarray
    full_history: list[HistoryPoint]
    provisional_point: HistoryPoint | None
    series_break_detected: bool
    series_break_note: str | None


def _resolve_target(target: str, fuel: str | None) -> tuple[str, str, str]:
    """Map request target to (source_row, df_column, unit)."""
    if target == "total_generation":
        return "Total generation", "generation_twh", "TWh"
    if target == "total_emissions":
        return "Total generation", "emissions_mtco2e", "MtCO2e"
    if target == "fuel_generation":
        if not fuel or fuel not in FUEL_SOURCES:
            raise ApiValidationError(
                error_code="unsupported_forecast_target",
                message=(
                    f"Target fuel '{fuel}' is not supported. "
                    "Only the 9 single mutually exclusive fuels may be forecast individually."
                ),
                allowed_values=list(FUEL_SOURCES),
            )
        return fuel, "generation_twh", "TWh"

    raise ApiValidationError(
        error_code="unsupported_forecast_target",
        message=(
            f"Unsupported target '{target}'. Shares, percentages, and intensity "
            "cannot be forecast directly."
        ),
        allowed_values=["total_generation", "total_emissions", "fuel_generation"],
    )


def extract_and_validate_series(
    df: pd.DataFrame,
    settings: Settings,
    *,
    area: str,
    target: str,
    fuel: str | None = None,
    include_provisional_2025: bool = False,
) -> EligibleSeries:
    """Extract, break-trim, and validate an annual series without silent interpolation."""
    validate_area(df, area)
    source_row, col_name, unit = _resolve_target(target, fuel)

    area_df = df.loc[df["area"] == area].copy()
    area_type = str(area_df["area_type"].iloc[0])

    # Detect structural breaks on the area's Total generation series (Issue #3 rule)
    area_breaks = _detect_series_breaks(area_df)
    break_year: int | None = None
    break_note: str | None = None
    if area_breaks:
        latest_break = max(area_breaks, key=lambda b: b["to_year"])
        break_year = int(latest_break["to_year"])
        break_note = (
            f"Series break detected ({latest_break['from_year']}→{latest_break['to_year']}, "
            f"{latest_break['pct_change']:+.1f}% jump with fuel changes). "
            f"Fitting uses only years ≥ {break_year}."
        )

    sub = (
        area_df.loc[area_df["electricity_source"] == source_row, ["year", col_name]]
        .drop_duplicates(subset=["year"], keep="first")
        .sort_values("year")
    )

    if sub.empty:
        raise ApiValidationError(
            error_code="missing_series",
            message=f"No rows exist for area '{area}' and source '{source_row}'.",
        )

    prov_year = settings.provisional_year
    provisional_point: HistoryPoint | None = None
    prov_rows = sub.loc[sub["year"] == prov_year]
    if len(prov_rows) > 0:
        pval = safe_float(prov_rows[col_name].iloc[0], 3)
        provisional_point = HistoryPoint(
            year=prov_year,
            value=pval,
            used_in_fit=include_provisional_2025 and (pval is not None),
            is_provisional=True,
        )

    # Filter candidate rows for fitting
    fit_candidates = sub.copy()
    if not include_provisional_2025:
        fit_candidates = fit_candidates.loc[fit_candidates["year"] != prov_year]
    if break_year is not None:
        fit_candidates = fit_candidates.loc[fit_candidates["year"] >= break_year]

    # Trim leading/trailing nulls only outside the observed span; reject internal gaps!
    non_null_idx = fit_candidates.loc[fit_candidates[col_name].notna()].index
    if len(non_null_idx) == 0:
        raise ApiValidationError(
            error_code="insufficient_history",
            message=f"No non-null observations available for '{area}' ({source_row}).",
        )

    first_yr = int(fit_candidates.loc[non_null_idx[0], "year"])
    last_yr = int(fit_candidates.loc[non_null_idx[-1], "year"])
    span = fit_candidates.loc[
        (fit_candidates["year"] >= first_yr) & (fit_candidates["year"] <= last_yr)
    ]

    # Check for missing calendar years or internal NaN values — NEVER interpolate silently
    expected_count = last_yr - first_yr + 1
    if len(span) != expected_count or span[col_name].isna().any():
        present_yrs = set(
            int(y) for y in span.loc[span[col_name].notna(), "year"].tolist()
        )
        missing_yrs = sorted(set(range(first_yr, last_yr + 1)) - present_yrs)
        raise ApiValidationError(
            error_code="series_has_gaps",
            message=(
                f"Series for '{area}' ({source_row}) has missing year(s) {missing_yrs[:8]} "
                f"inside {first_yr}–{last_yr}. Forecasting never interpolates silently."
            ),
        )

    years_arr = span["year"].to_numpy(dtype=np.int64)
    values_arr = span[col_name].to_numpy(dtype=np.float64)

    if len(values_arr) < MIN_OBSERVATIONS:
        extra = f" after series break at {break_year}" if break_year is not None else ""
        raise ApiValidationError(
            error_code="insufficient_history",
            message=(
                f"Only {len(values_arr)} valid contiguous observations found for "
                f"'{area}' ({source_row}){extra}; at least {MIN_OBSERVATIONS} are required."
            ),
        )

    zero_fraction = float(np.mean(values_arr <= 1e-9))
    if zero_fraction > ZERO_HEAVY_MAX_FRACTION or float(np.std(values_arr)) < 1e-6:
        raise ApiValidationError(
            error_code="zero_heavy_series",
            message=(
                f"Series for '{area}' ({source_row}) is zero-heavy ({zero_fraction * 100:.0f}% "
                "near zero) or constant, making univariate trend forecasting unreliable."
            ),
        )

    used_years = set(int(y) for y in years_arr.tolist())
    full_history: list[HistoryPoint] = []
    for row in sub.itertuples(index=False):
        yr = int(row.year)
        raw_v = safe_float(getattr(row, col_name), 3)
        full_history.append(
            HistoryPoint(
                year=yr,
                value=raw_v,
                used_in_fit=(yr in used_years),
                is_provisional=(yr == prov_year),
            )
        )

    return EligibleSeries(
        area=area,
        area_type=area_type,
        target=target,
        source_row=source_row,
        metric_unit=unit,
        years=years_arr,
        values=values_arr,
        full_history=full_history,
        provisional_point=provisional_point,
        series_break_detected=(break_year is not None),
        series_break_note=break_note,
    )
