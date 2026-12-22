"""Exploratory annual forecasting package."""

from .backtest import (
    compute_metrics,
    generate_chronological_origins,
    run_forecast_pipeline,
)
from .eligibility import EligibleSeries, extract_and_validate_series
from .models import CANDIDATE_MODELS, detect_engine, fit_predict_model

__all__ = [
    "CANDIDATE_MODELS",
    "EligibleSeries",
    "compute_metrics",
    "detect_engine",
    "extract_and_validate_series",
    "fit_predict_model",
    "generate_chronological_origins",
    "run_forecast_pipeline",
]
