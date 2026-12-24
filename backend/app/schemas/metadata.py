"""Schemas for health, dataset metadata, and filter option endpoints."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Service liveness and loaded-dataset summary."""

    status: str
    dataset_loaded: bool
    row_count: int
    year_min: int
    year_max: int
    sha256_short: str
    database_backend: str = "sqlite"
    database_persisted: bool = True


class DatabaseStatusResponse(BaseModel):
    """Live persistent SQLite database summary and recent saved activity."""

    engine: str = "sqlite"
    db_file: str
    db_exists: bool
    db_size_bytes: int
    electricity_records_count: int
    dataset_sha256: str | None = None
    active_csv_name: str | None = None
    updated_utc: str | None = None
    saved_forecast_runs: int
    saved_ask_queries: int
    saved_sync_events: int
    recent_forecasts: list[dict[str, Any]] = Field(default_factory=list)
    recent_asks: list[dict[str, Any]] = Field(default_factory=list)
    recent_syncs: list[dict[str, Any]] = Field(default_factory=list)


class KpiRowMappingItem(BaseModel):
    """Documents the exact Ember source row and formula behind each KPI."""

    kpi: str
    source_row: str
    row_type: str
    column: str
    unit: str
    definition: str


class MetadataResponse(BaseModel):
    """Dataset provenance, methodology links, source dimension, and KPI mappings."""

    provenance: dict[str, Any]
    dataset_url: str
    methodology_url: str
    license: str
    disclaimer: str
    latest_reported_year: int
    provisional_year: int
    source_dimension: list[dict[str, Any]]
    kpi_row_mapping: list[KpiRowMappingItem]
    area_counts: dict[str, int]
    year_range: dict[str, int]


class AreaOption(BaseModel):
    """Selectable area option with coverage bounds and static current-membership flags."""

    area: str
    area_type: str
    iso3_code: str | None = None
    continent: str | None = None
    ember_region: str | None = None
    first_year: int
    last_year: int
    has_provisional_year: bool
    eu_member: bool
    oecd_member: bool
    g20_member: bool
    g7_member: bool
    asean_member: bool


class MembershipFlagOption(BaseModel):
    """Metadata for a static current-membership filter flag."""

    key: str
    label: str
    note: str = Field(
        default=(
            "Current membership applied statically across all years; "
            "does not rebuild published region totals."
        )
    )


class FiltersResponse(BaseModel):
    """All valid filter options, keeping countries and regions strictly separated."""

    countries: list[AreaOption]
    regions: list[AreaOption]
    years: list[int]
    sources: list[dict[str, Any]]
    continents: list[str]
    ember_regions: list[str]
    membership_flags: list[MembershipFlagOption]
    latest_reported_year: int
    provisional_year: int
