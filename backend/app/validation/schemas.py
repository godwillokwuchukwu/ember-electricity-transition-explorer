"""Pydantic schemas for validation results, coverage summaries, and the issues register."""

from __future__ import annotations

from enum import StrEnum
from typing import Any

from pydantic import BaseModel, Field


class IssueType(StrEnum):
    """Category of a data-quality issue register entry."""

    ANOMALY = "Anomaly"
    LIMITATION = "Limitation"
    USER_TRAP = "User trap"
    PRODUCT_IDEA = "Anomaly (product idea)"


class Severity(StrEnum):
    """Operational severity of a data-quality check."""

    INFO = "info"
    LOW = "low"
    MEDIUM = "medium"
    HIGH = "high"


class ReconciliationCheck(BaseModel):
    """Result of a single accounting or share reconciliation check."""

    check_id: str
    description: str
    unit: str
    tolerance: float
    checked_count: int
    exception_count: int
    max_abs_diff: float | None = None
    passed: bool
    excluded_tiny_count: int = 0
    notes: str = ""
    examples: list[dict[str, Any]] = Field(default_factory=list)


class YoYReconciliationResult(BaseModel):
    """Comparison between Ember's published Generation YoY (TWh) and derived recalculation."""

    comparable_count: int
    mismatch_count: int
    tolerance_twh: float
    max_abs_diff: float | None = None
    passed: bool
    examples: list[dict[str, Any]] = Field(default_factory=list)


class IssueRecord(BaseModel):
    """One named entry in the 20-item Issues Register."""

    number: int
    issue_id: str
    issue_type: IssueType
    severity: Severity
    title: str
    description: str
    row_count: int | None = None
    area_count: int | None = None
    metrics: dict[str, Any] = Field(default_factory=dict)
    examples: list[dict[str, Any]] = Field(default_factory=list)
    recommendation: str = ""


class CoverageSummary(BaseModel):
    """Dataset-wide coverage, null-rate, and temporal completeness summary."""

    row_count: int
    column_count: int
    country_row_count: int
    region_row_count: int
    area_count: int
    country_count: int
    region_count: int
    source_count: int
    year_min: int
    year_max: int
    duplicate_key_row_count: int
    capacity_fp_noise_count: int
    areas_per_year: dict[int, int]
    countries_per_year: dict[int, int]
    sources_per_year: dict[int, dict[str, int]]
    null_rates_by_column: dict[str, float]
    early_stopping_areas: list[dict[str, Any]]


class ValidationReport(BaseModel):
    """Complete machine-readable validation output for a loaded Ember CSV."""

    provenance: dict[str, Any]
    generated_at_utc: str
    methodology_url: str
    dataset_url: str
    license: str
    disclaimer: str
    coverage: CoverageSummary
    reconciliation_checks: list[ReconciliationCheck]
    yoy_reconciliation: YoYReconciliationResult
    non_negativity_checks: list[ReconciliationCheck]
    issues_register: list[IssueRecord]
    all_reconciliations_passed: bool
