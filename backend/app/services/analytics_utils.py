"""Shared pure analytics helpers, coverage builders, and strict input validators."""

from __future__ import annotations

import math
import threading
from collections import OrderedDict
from typing import Any, Literal

import pandas as pd

from app.config import (
    FUEL_SOURCES,
    GROUP_FLAG_COLUMNS,
    SOURCE_ROLE_MAP,
    RowType,
    Settings,
)
from app.schemas import CoverageInfo

from .errors import ApiValidationError


class DatasetCache:
    """Thread-safe bounded LRU cache keyed by dataset SHA-256 + request args."""

    def __init__(self, maxsize: int = 256) -> None:
        self._maxsize = maxsize
        self._lock = threading.Lock()
        self._store: OrderedDict[tuple[Any, ...], Any] = OrderedDict()

    def get(self, key: tuple[Any, ...]) -> Any | None:
        with self._lock:
            hit = self._store.get(key)
            if hit is not None:
                self._store.move_to_end(key)
            return hit

    def set(self, key: tuple[Any, ...], value: Any) -> None:
        with self._lock:
            self._store[key] = value
            self._store.move_to_end(key)
            while len(self._store) > self._maxsize:
                self._store.popitem(last=False)

    def clear(self) -> None:
        with self._lock:
            self._store.clear()


MEMBERSHIP_LABELS: dict[str, str] = {
    "eu_member": "EU member (current membership)",
    "oecd_member": "OECD member (current membership)",
    "g20_member": "G20 member (current membership)",
    "g7_member": "G7 member (current membership)",
    "asean_member": "ASEAN member (current membership)",
}

PROVISIONAL_BANNER_TEMPLATE = (
    "{year} is provisional, partly estimated from monthly data, and has incomplete "
    "country coverage. Use fixed-panel mode for year-over-year comparisons."
)
PRE_2000_WARNING = (
    "Pre-2000 data covers only 22–52 areas, has no World row, and reports no capacity. "
    "Do not treat pre-2000 sums as global totals."
)


def safe_float(val: Any, digits: int | None = None) -> float | None:
    """Convert numeric values to JSON-safe Python floats, mapping nulls/non-finite to None."""
    if val is None or pd.isna(val):
        return None
    f = float(val)
    if not math.isfinite(f):
        return None
    return round(f, digits) if digits is not None else f


def safe_int(val: Any) -> int | None:
    """Convert integer-like values cleanly, returning None for nulls."""
    if val is None or pd.isna(val):
        return None
    return int(val)


def safe_str(val: Any) -> str | None:
    """Convert string-like values cleanly, returning None for nulls."""
    if val is None or pd.isna(val):
        return None
    return str(val)


def compute_group_intensity(df: pd.DataFrame) -> float | None:
    """Compute sum(emissions_mtco2e) / sum(generation_twh) * 1000 (gCO2e/kWh).

    Only includes rows where BOTH emissions and generation are non-null.
    Never averages area-level intensities.
    """
    if df.empty:
        return None
    valid = df.loc[df["emissions_mtco2e"].notna() & df["generation_twh"].notna()]
    if valid.empty:
        return None
    total_gen = float(valid["generation_twh"].sum())
    if total_gen <= 0.0:
        return None
    total_em = float(valid["emissions_mtco2e"].sum())
    return (total_em / total_gen) * 1000.0


def compute_fixed_panel_comparison(
    countries_df: pd.DataFrame,
    start_year: int,
    end_year: int,
    source: str = "Total generation",
) -> dict[str, Any]:
    """Compare two years strictly over countries with non-null generation in both years."""
    src_df = countries_df.loc[countries_df["electricity_source"] == source]
    start_rows = (
        src_df.loc[(src_df["year"] == start_year) & src_df["generation_twh"].notna()]
        .drop_duplicates(subset=["area"], keep="first")
        .set_index("area")
    )
    end_rows = (
        src_df.loc[(src_df["year"] == end_year) & src_df["generation_twh"].notna()]
        .drop_duplicates(subset=["area"], keep="first")
        .set_index("area")
    )

    shared_areas = sorted(set(start_rows.index).intersection(set(end_rows.index)))
    s_panel = start_rows.loc[shared_areas] if shared_areas else start_rows.iloc[0:0]
    e_panel = end_rows.loc[shared_areas] if shared_areas else end_rows.iloc[0:0]

    s_gen = float(s_panel["generation_twh"].sum()) if shared_areas else None
    e_gen = float(e_panel["generation_twh"].sum()) if shared_areas else None
    gen_chg = (e_gen - s_gen) if (s_gen is not None and e_gen is not None) else None

    s_em_valid = s_panel["emissions_mtco2e"].dropna()
    e_em_valid = e_panel["emissions_mtco2e"].dropna()
    s_em = float(s_em_valid.sum()) if len(s_em_valid) > 0 else None
    e_em = float(e_em_valid.sum()) if len(e_em_valid) > 0 else None
    em_chg = (e_em - s_em) if (s_em is not None and e_em is not None) else None

    s_int = compute_group_intensity(s_panel)
    e_int = compute_group_intensity(e_panel)
    int_chg = (e_int - s_int) if (s_int is not None and e_int is not None) else None

    return {
        "start_year": start_year,
        "end_year": end_year,
        "source": source,
        "country_count": len(shared_areas),
        "start_generation_twh": safe_float(s_gen, 3),
        "end_generation_twh": safe_float(e_gen, 3),
        "generation_change_twh": safe_float(gen_chg, 3),
        "start_emissions_mtco2e": safe_float(s_em, 3),
        "end_emissions_mtco2e": safe_float(e_em, 3),
        "emissions_change_mtco2e": safe_float(em_chg, 3),
        "start_intensity_gco2e_per_kwh": safe_float(s_int, 2),
        "end_intensity_gco2e_per_kwh": safe_float(e_int, 2),
        "intensity_change_gco2e_per_kwh": safe_float(int_chg, 2),
        "note": (
            f"Fixed panel of {len(shared_areas)} countries/economies with non-null "
            f"{source} in both {start_year} and {end_year}. "
            "Intensity uses sum(emissions) / sum(generation) * 1000."
        ),
    }


def build_coverage_info(
    *,
    settings: Settings,
    area_scope: Literal["countries", "regions", "single_area", "mixed_selection"],
    area_count: int,
    country_count: int | None = None,
    year_min: int | None = None,
    year_max: int | None = None,
    selected_year: int | None = None,
    fixed_panel_applied: bool = False,
    fixed_panel_country_count: int | None = None,
    area_last_years: dict[str, int] | None = None,
) -> CoverageInfo:
    """Build standardized coverage, provisional banner, and warning metadata."""
    prov = settings.provisional_year
    includes_prov = bool(
        (selected_year is not None and selected_year >= prov)
        or (year_max is not None and year_max >= prov)
    )
    prov_banner = PROVISIONAL_BANNER_TEMPLATE.format(year=prov) if includes_prov else None

    pre_2000 = bool(
        (selected_year is not None and selected_year < 2000)
        or (year_min is not None and year_min < 2000)
    )
    pre_2000_warning = PRE_2000_WARNING if pre_2000 else None

    last_map = area_last_years or {}
    diff_warning: str | None = None
    if len(set(last_map.values())) > 1:
        summary = ", ".join(f"{k}: {v}" for k, v in sorted(last_map.items()))
        diff_warning = (
            f"Selected areas have different last observation years ({summary}). "
            "Compare common years carefully."
        )

    return CoverageInfo(
        area_scope=area_scope,
        area_count=area_count,
        country_count=country_count,
        year_min=year_min,
        year_max=year_max,
        selected_year=selected_year,
        includes_provisional_year=includes_prov,
        provisional_year=prov,
        provisional_banner=prov_banner,
        pre_2000_warning=pre_2000_warning,
        fixed_panel_applied=fixed_panel_applied,
        fixed_panel_country_count=fixed_panel_country_count,
        area_last_years=last_map,
        differing_last_years_warning=diff_warning,
    )


def validate_area(df: pd.DataFrame, area: str) -> str:
    """Verify area exists in dataset, returning exact canonical name."""
    valid_areas = sorted(df["area"].dropna().astype(str).unique().tolist())
    if area not in valid_areas:
        raise ApiValidationError(
            error_code="unknown_area",
            message=f"Unknown area '{area}'. Use GET /api/filters to list valid areas.",
            allowed_values=valid_areas[:50],
        )
    return area


def validate_source(source: str) -> str:
    """Verify source label is one of the 17 mapped Ember sources."""
    allowed = sorted(SOURCE_ROLE_MAP.keys())
    if source not in SOURCE_ROLE_MAP:
        raise ApiValidationError(
            error_code="unknown_source",
            message=f"Unknown electricity source '{source}'.",
            allowed_values=allowed,
        )
    return source


def validate_year(df: pd.DataFrame, year: int) -> int:
    """Verify year is present in the dataset."""
    years = sorted(int(y) for y in df["year"].dropna().unique().tolist())
    if year not in years:
        raise ApiValidationError(
            error_code="invalid_year",
            message=f"Year {year} is outside the dataset range ({years[0]}–{years[-1]}).",
            allowed_values=[str(years[0]), str(years[-1])],
        )
    return year


def validate_year_range(df: pd.DataFrame, start_year: int, end_year: int) -> tuple[int, int]:
    """Verify start_year <= end_year and both fall within dataset bounds."""
    y_min = int(df["year"].min())
    y_max = int(df["year"].max())
    if start_year > end_year:
        raise ApiValidationError(
            error_code="invalid_year_range",
            message=f"start_year ({start_year}) cannot be greater than end_year ({end_year}).",
            allowed_values=[str(y_min), str(y_max)],
        )
    if start_year < y_min or end_year > y_max:
        raise ApiValidationError(
            error_code="year_out_of_range",
            message=(
                f"Requested year range ({start_year}–{end_year}) is outside "
                f"dataset bounds ({y_min}–{y_max})."
            ),
            allowed_values=[str(y_min), str(y_max)],
        )
    return start_year, end_year


def validate_continent(countries_df: pd.DataFrame, continent: str) -> str:
    """Verify continent filter value exists."""
    allowed = sorted(countries_df["continent"].dropna().astype(str).unique().tolist())
    if continent not in allowed:
        raise ApiValidationError(
            error_code="unknown_continent",
            message=f"Unknown continent '{continent}'.",
            allowed_values=allowed,
        )
    return continent


def validate_ember_region(countries_df: pd.DataFrame, ember_region: str) -> str:
    """Verify Ember region filter value exists."""
    allowed = sorted(countries_df["ember_region"].dropna().astype(str).unique().tolist())
    if ember_region not in allowed:
        raise ApiValidationError(
            error_code="unknown_ember_region",
            message=f"Unknown Ember region '{ember_region}'.",
            allowed_values=allowed,
        )
    return ember_region


def validate_membership(membership: str) -> str:
    """Verify current-membership flag key."""
    allowed = list(GROUP_FLAG_COLUMNS)
    if membership not in allowed:
        raise ApiValidationError(
            error_code="unknown_membership_flag",
            message=f"Unknown membership flag '{membership}'.",
            allowed_values=allowed,
        )
    return membership


def validate_stackable_sources(sources: list[str]) -> str:
    """Verify a source selection is mutually exclusive and safe to stack.

    Allowed stackable sets:
    - Any subset of the 9 fuel sources
    - Exact pair {"Fossil", "Clean"} (or single member)
    """
    unique_sources = set(sources)
    fuel_set = set(FUEL_SOURCES)
    if not unique_sources:
        raise ApiValidationError(
            error_code="empty_sources",
            message="At least one source must be selected.",
            allowed_values=sorted(SOURCE_ROLE_MAP.keys()),
        )
    if unique_sources.issubset(fuel_set):
        return "Mutually exclusive fuels (subset of the 9 fuels = Total generation)"
    if unique_sources.issubset({"Fossil", "Clean"}):
        return "Mutually exclusive subtotals (Fossil + Clean = Total generation)"

    disallowed = sorted(unique_sources)
    raise ApiValidationError(
        error_code="non_stackable_sources",
        message=(
            f"Cannot stack overlapping or non-generation sources: {disallowed}. "
            "Use either a subset of the 9 fuels OR Fossil + Clean."
        ),
        allowed_values={
            "fuels": list(FUEL_SOURCES),
            "subtotals": ["Fossil", "Clean"],
        },
    )


def get_source_role(source: str) -> RowType:
    """Return canonical RowType for a validated source."""
    return SOURCE_ROLE_MAP[source]
