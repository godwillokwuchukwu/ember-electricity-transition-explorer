"""Pydantic schemas for the deterministic 'Ask the Data' guided analyst panel."""

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, Field

from .common import CoverageInfo


class AskDataRequest(BaseModel):
    """Structured query or free-text routing request for Ask the Data."""

    question_type: str | None = Field(
        default=None,
        description=(
            "Whitelisted question type: 6 core templates (largest_source_change, share_change_pp, "
            "top_areas_metric, year_to_year_comparison, intensity_trend, coverage_summary), "
            "20 energy transition analytical questions, or free_text."
        ),
    )
    free_text: str | None = Field(default=None, max_length=300)
    area: str = Field(default="World", description="Exact country/economy or region name.")
    area_scope: Literal["countries", "regions"] = Field(
        default="countries",
        description="Scope used for top_areas_metric rankings.",
    )
    source: str = Field(default="Coal", description="Source label for share or ranking questions.")
    metric: str = Field(
        default="generation_twh",
        description="Metric used for top_areas_metric rankings.",
    )
    start_year: int = Field(default=2000, description="Start year for comparisons.")
    end_year: int = Field(default=2024, description="End or target year.")
    top_n: int = Field(default=5, ge=1, le=20, description="Number of ranked areas to return.")
    include_tiny_systems: bool = Field(
        default=False,
        description="Include <1 TWh systems in share/percentage rankings.",
    )


class RowsUsedInfo(BaseModel):
    """Transparency metadata naming the exact role and sources used in an answer."""

    role: str
    sources: list[str]
    row_count: int
    area_scope: str


class AskPreset(BaseModel):
    """Clickable suggested question definition for the guided UI."""

    id: str
    label: str
    question_type: str
    defaults: dict[str, Any] = Field(default_factory=dict)
    number: int | None = None
    category: str = "quick"
    group: str | None = None
    guidance: str | None = None
    answerability: Literal["answered", "caveated", "external_data_required"] = "answered"


class AskDataResponse(BaseModel):
    """Deterministic, auditable answer or honest unanswerable refusal."""

    status: Literal["answered", "unanswerable"]
    question_type: str
    question_label: str
    answer_text: str
    calculation: str
    comparison_years: dict[str, int | None]
    geography: dict[str, str | None]
    rows_used: RowsUsedInfo
    fixed_panel_used: bool = False
    fixed_panel_country_count: int | None = None
    supporting_rows: list[dict[str, Any]] = Field(default_factory=list)
    missing_data_note: str | None = None
    suggested_question_types: list[str] = Field(default_factory=list)
    caveats: list[str] = Field(default_factory=list)
    coverage: CoverageInfo
    units: dict[str, str]
