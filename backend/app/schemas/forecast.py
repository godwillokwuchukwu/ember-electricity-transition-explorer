"""Pydantic schemas for exploratory annual forecasting."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from .common import CoverageInfo


class ForecastRequest(BaseModel):
    """Request parameters for annual, univariate exploratory forecasting."""

    area: str = Field(default="World", description="Exact country/economy or region name.")
    target: Literal["total_generation", "total_emissions", "fuel_generation"] = Field(
        default="total_generation",
        description="Supported target series. Shares, percentages, and intensity are refused.",
    )
    fuel: str | None = Field(
        default=None,
        description="Required when target='fuel_generation'; must be one of the 9 single fuels.",
    )
    horizon: int = Field(default=5, ge=1, le=10, description="Forecast horizon in years (1–10).")
    include_provisional_2025: bool = Field(
        default=False,
        description="Include provisional 2025 data in fitting and backtesting when true.",
    )
    min_improvement_margin: float = Field(
        default=0.10,
        ge=0.0,
        le=0.50,
        description="Minimum MAE improvement over the best baseline required to select a model.",
    )


class ModelBenchmark(BaseModel):
    """Rolling-origin chronological backtest score for one baseline or candidate model."""

    model_name: str
    role: Literal["baseline", "candidate"]
    model_family: Literal["Baseline", "Statistical", "Machine Learning"] = "Statistical"
    complexity_rank: int
    mae: float
    mase: float | None = None
    mape: float | None = None
    improvement_vs_best_baseline_pct: float | None = None
    origins_evaluated: int
    selected: bool = False
    notes: str | None = None


class HistoryPoint(BaseModel):
    """Historical observation point returned alongside the forecast."""

    year: int
    value: float | None = None
    used_in_fit: bool
    is_provisional: bool = False


class ForecastPoint(BaseModel):
    """Single forecasted annual point with optional 80% and 95% prediction intervals."""

    year: int
    point: float
    lo_80: float | None = None
    hi_80: float | None = None
    lo_95: float | None = None
    hi_95: float | None = None
    was_clipped: bool = False


class ForecastResponse(BaseModel):
    """Complete result from chronological backtesting and exploratory trend projection."""

    status: Literal["forecast_ready", "insufficient_evidence"]
    label: str = "Exploratory trend projection"
    area: str
    area_type: str
    target: str
    source_row: str
    metric_unit: str
    engine_used: str
    interval_method: str
    fitted_window_start: int
    fitted_window_end: int
    observations_used: int
    series_break_detected: bool
    series_break_note: str | None = None
    include_provisional_2025: bool
    provisional_point: HistoryPoint | None = None
    requested_horizon: int
    backtest_horizon: int
    origins_evaluated: int
    min_train_window: int
    selected_model: str | None = None
    best_baseline_model: str
    selection_margin_pct: float
    selection_reason: str
    clipping_applied: bool
    clipped_points_count: int
    clipping_note: str | None = None
    baselines: list[ModelBenchmark]
    candidates: list[ModelBenchmark]
    history: list[HistoryPoint]
    forecast: list[ForecastPoint]
    explanation: str
    disclaimer: str
    compute_ms: float | None = None
    cache_hit: bool = False
    coverage: CoverageInfo
    units: dict[str, str]
