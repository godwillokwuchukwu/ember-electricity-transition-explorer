"""Common API envelope schemas: errors, coverage banners, and pagination."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    """Consistent JSON error shape for all 4xx API responses."""

    error_code: str
    message: str
    allowed_values: list[str] | dict[str, list[str]] | None = None
    details: list[dict[str, Any]] | None = None


class CoverageInfo(BaseModel):
    """Coverage, provisionality, and comparability metadata attached to data responses."""

    area_scope: Literal["countries", "regions", "single_area", "mixed_selection"]
    area_count: int
    country_count: int | None = None
    year_min: int | None = None
    year_max: int | None = None
    selected_year: int | None = None
    includes_provisional_year: bool = False
    provisional_year: int = 2025
    provisional_banner: str | None = None
    pre_2000_warning: str | None = None
    fixed_panel_applied: bool = False
    fixed_panel_country_count: int | None = None
    area_last_years: dict[str, int] = Field(default_factory=dict)
    differing_last_years_warning: str | None = None


class PaginationInfo(BaseModel):
    """Pagination metadata for ranked or tabular list responses."""

    total_count: int
    limit: int
    offset: int
    returned_count: int
