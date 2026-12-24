"""Schemas for overview, timeseries, rankings, capacity, and data-quality endpoints."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from app.validation.schemas import IssueRecord, ValidationReport

from .common import CoverageInfo, PaginationInfo
from .metadata import KpiRowMappingItem


class FixedPanelComparison(BaseModel):
    """Comparison across two years restricted strictly to countries present in both."""

    start_year: int
    end_year: int
    source: str
    country_count: int
    start_generation_twh: float | None = None
    end_generation_twh: float | None = None
    generation_change_twh: float | None = None
    start_emissions_mtco2e: float | None = None
    end_emissions_mtco2e: float | None = None
    emissions_change_mtco2e: float | None = None
    start_intensity_gco2e_per_kwh: float | None = None
    end_intensity_gco2e_per_kwh: float | None = None
    intensity_change_gco2e_per_kwh: float | None = None
    note: str


class OverviewKpis(BaseModel):
    """Headline KPIs drawn strictly from fixed Ember source rows."""

    total_generation_twh: float | None = None
    total_generation_yoy_twh: float | None = None
    total_generation_yoy_pct_derived: float | None = None
    clean_share_pct: float | None = None
    clean_share_yoy_pp: float | None = None
    renewables_share_pct: float | None = None
    renewables_share_yoy_pp: float | None = None
    fossil_share_pct: float | None = None
    fossil_share_yoy_pp: float | None = None
    solar_share_pct: float | None = None
    wind_share_pct: float | None = None
    coal_share_pct: float | None = None
    emissions_mtco2e: float | None = None
    emissions_yoy_mtco2e: float | None = None
    emissions_intensity_gco2e_per_kwh: float | None = None
    net_imports_twh: float | None = None
    demand_twh: float | None = None
    definitions: dict[str, str] = Field(default_factory=dict)


class OverviewTrendPoint(BaseModel):
    """One annual point in the Overview trend series."""

    year: int
    total_generation_twh: float | None = None
    clean_share_pct: float | None = None
    renewables_share_pct: float | None = None
    fossil_share_pct: float | None = None
    solar_share_pct: float | None = None
    wind_share_pct: float | None = None
    coal_share_pct: float | None = None
    emissions_mtco2e: float | None = None
    emissions_intensity_gco2e_per_kwh: float | None = None
    is_provisional: bool = False


class OverviewResponse(BaseModel):
    """Payload for the Overview / story landing view."""

    area: str
    area_type: str
    year: int
    compare_year: int | None = None
    last_observation_year: int
    is_tiny_system: bool
    kpis: OverviewKpis
    trend: list[OverviewTrendPoint]
    annotations: list[dict[str, Any]]
    fixed_panel_summary: FixedPanelComparison | None = None
    coverage: CoverageInfo
    units: dict[str, str]


class TimeseriesResponse(BaseModel):
    """Payload for electricity mix, emissions, and multi-area comparison charts."""

    mode: str
    stackable: bool
    level_label: str
    metric: str
    areas: list[str]
    sources: list[str]
    points: list[dict[str, Any]]
    series_metadata: list[dict[str, Any]]
    coverage: CoverageInfo
    units: dict[str, str]
    notes: list[str] = Field(default_factory=list)


class RankingGroupSummary(BaseModel):
    """Country-only aggregate metrics using sum-over-sum intensity."""

    country_count: int
    total_generation_twh: float | None = None
    total_emissions_mtco2e: float | None = None
    group_intensity_gco2e_per_kwh: float | None = None
    note: str = (
        "Group intensity is computed as sum(emissions) / sum(generation) * 1000 "
        "on matching rows; never averaged across areas."
    )


class RankingRow(BaseModel):
    """One ranked country or region row."""

    rank: int
    area: str
    area_type: str
    iso3_code: str | None = None
    continent: str | None = None
    ember_region: str | None = None
    year: int
    last_observation_year: int
    value: float | None = None
    generation_twh: float | None = None
    share_of_generation_pct: float | None = None
    emissions_mtco2e: float | None = None
    emissions_intensity_gco2e_per_kwh: float | None = None
    delta_value: float | None = None
    delta_unit: str | None = None
    is_tiny_system: bool = False
    is_provisional: bool = False
    yearly_trend: list[float] = Field(default_factory=list)


class RankingsResponse(BaseModel):
    """Payload for ranked country/economy or region tables and choropleth maps."""

    area_scope: Literal["countries", "regions"]
    year: int
    compare_year: int | None = None
    source: str
    metric: str
    sort_order: Literal["asc", "desc"]
    fixed_panel_applied: bool
    include_tiny_systems: bool
    excluded_tiny_systems_count: int
    group_summary: RankingGroupSummary | None = None
    items: list[RankingRow]
    pagination: PaginationInfo
    coverage: CoverageInfo
    units: dict[str, str]
    notes: list[str] = Field(default_factory=list)


class CapacityPoint(BaseModel):
    """Capacity vs generation point with fuel-only rough annual utilisation proxy."""

    year: int
    source: str
    row_type: str
    capacity_gw: float | None = None
    generation_twh: float | None = None
    utilisation_proxy_derived: float | None = None
    flag_impossible_cf: bool = False
    flag_gen_with_zero_cap: bool = False
    warning_message: str | None = None
    is_provisional: bool = False


class CapacityResponse(BaseModel):
    """Payload for the Capacity view."""

    area: str
    area_type: str
    year_min: int
    year_max: int
    selected_year: int
    sources: list[str]
    series: list[CapacityPoint]
    snapshot_by_fuel: list[CapacityPoint]
    missingness_summary: dict[str, float | None]
    anomaly_counts: dict[str, int]
    methodology_caveats: list[str]
    coverage: CoverageInfo
    units: dict[str, str]


class DataQualityResponse(BaseModel):
    """Payload for the Data quality and methodology view."""

    validation: ValidationReport
    source_dimension: list[dict[str, Any]]
    kpi_row_mapping: list[KpiRowMappingItem]
    extract_transformations: list[str]
    coverage: CoverageInfo
    units: dict[str, str]


class IssueDiagnosticChart(BaseModel):
    """Chart payload plus business-analyst storytelling for one problem diagnostic."""

    title: str
    subtitle: str
    chart_type: Literal["bar", "line", "composed"]
    x_key: str
    unit: str
    series: list[dict[str, Any]]
    data: list[dict[str, Any]]
    story: dict[str, str]


class IssueDetailResponse(BaseModel):
    """Full diagnosis, solution, chart, and formatted evidence table for one of the 20 issues."""

    issue: IssueRecord
    what_happens: str
    why_it_matters: str
    solution_implemented: str
    methodology_context: str
    chart: IssueDiagnosticChart
    table_caption: str
    table_columns: list[dict[str, Any]]
    table_rows: list[dict[str, Any]]
    coverage: CoverageInfo
    units: dict[str, str]
