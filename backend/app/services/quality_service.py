"""Data-quality report and documented derived-extract CSV export service."""

from __future__ import annotations

import io
from typing import Literal

from app.config import Settings
from app.ingestion import EmberRepository
from app.schemas import DataQualityResponse

from .analytics_utils import build_coverage_info, validate_year
from .errors import ApiValidationError
from .metadata_service import KPI_ROW_MAPPING

EXTRACT_TRANSFORMATIONS: tuple[str, ...] = (
    "Renamed 24 raw CSV columns to snake_case while keeping raw labels alongside.",
    "Added row_type using the single-source-of-truth 17-label role map.",
    "Separated countries/economies and regions into non-overlapping extracts.",
    "Rounded capacity_gw to 2 decimal places (raw unrounded value preserved as capacity_gw_raw).",
    "Added *_derived quality flags and consecutive-year YoY metrics without altering Ember values.",
    "Preserved nulls as empty cells (never filled with zero) and kept negative Net imports.",
)

EXTRACT_COLUMNS: tuple[str, ...] = (
    "area",
    "iso3_code",
    "year",
    "area_type",
    "electricity_source",
    "row_type",
    "is_aggregated_source",
    "generation_twh",
    "share_of_generation_pct",
    "capacity_gw",
    "emissions_mtco2e",
    "emissions_intensity_gco2e_per_kwh",
    "continent",
    "ember_region",
    "eu_member",
    "oecd_member",
    "g20_member",
    "g7_member",
    "asean_member",
    "area_last_year_derived",
    "utilisation_proxy_derived",
    "flag_impossible_cf_derived",
    "flag_gen_with_zero_cap_derived",
    "flag_tiny_system_derived",
    "flag_extreme_yoy_pct_derived",
    "flag_provisional_year_derived",
)


def get_data_quality(repo: EmberRepository, settings: Settings) -> DataQualityResponse:
    """Return full validation report, source dimension, KPI mapping, and coverage."""
    report = repo.get_validation_report()
    cov = report.coverage
    coverage = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=cov.area_count,
        country_count=cov.country_count,
        year_min=cov.year_min,
        year_max=cov.year_max,
    )
    return DataQualityResponse(
        validation=report,
        source_dimension=repo.get_source_dimension(),
        kpi_row_mapping=list(KPI_ROW_MAPPING),
        extract_transformations=list(EXTRACT_TRANSFORMATIONS),
        coverage=coverage,
        units={
            "generation": "TWh",
            "capacity": "GW",
            "emissions": "MtCO2e",
            "intensity": "gCO2e/kWh",
            "null_rates": "%",
        },
    )


def build_documented_extract_csv(
    repo: EmberRepository,
    *,
    area_scope: Literal["countries", "regions"] = "countries",
    year: int = 2024,
) -> tuple[str, str]:
    """Generate a single-year, single-scope CSV extract with documented columns."""
    if area_scope not in ("countries", "regions"):
        raise ApiValidationError(
            error_code="invalid_area_scope",
            message=f"Invalid area_scope '{area_scope}'.",
            allowed_values=["countries", "regions"],
        )

    validate_year(repo.get_dataframe(), year)
    scope_df = repo.get_countries_df() if area_scope == "countries" else repo.get_regions_df()
    extract_df = scope_df.loc[scope_df["year"] == year, list(EXTRACT_COLUMNS)].sort_values(
        ["area", "electricity_source"]
    )
    buf = io.StringIO()
    extract_df.to_csv(buf, index=False)
    filename = f"ember_extract_{area_scope}_{year}.csv"
    return filename, buf.getvalue()
