"""Chronological rolling-origin backtesting, model gating, LRU cache, and forecast pipeline."""

from __future__ import annotations

import threading
import time
from collections import OrderedDict

import numpy as np

from app.config import Settings
from app.ingestion import EmberRepository
from app.schemas import (
    ForecastPoint,
    ForecastRequest,
    ForecastResponse,
    ModelBenchmark,
)
from app.services.analytics_utils import build_coverage_info, safe_float

from .eligibility import extract_and_validate_series
from .models import CANDIDATE_MODELS, detect_engine, fit_predict_model

MIN_TRAIN_WINDOW = 10
FORECAST_DISCLAIMER = (
    "Exploratory trend projection only. Policy, weather, fuel prices, investment cycles, "
    "macroeconomic demand drivers, and unverified estimates for provisional 2025 are NOT modelled."
)

_CACHE_MAX_SIZE = 256
_FORECAST_CACHE: OrderedDict[tuple, ForecastResponse] = OrderedDict()
_FORECAST_CACHE_LOCK = threading.Lock()


def clear_forecast_cache() -> None:
    """Clear the bounded in-memory forecast cache."""
    with _FORECAST_CACHE_LOCK:
        _FORECAST_CACHE.clear()


def _cache_get(key: tuple) -> ForecastResponse | None:
    with _FORECAST_CACHE_LOCK:
        hit = _FORECAST_CACHE.get(key)
        if hit is not None:
            _FORECAST_CACHE.move_to_end(key)
        return hit


def _cache_set(key: tuple, value: ForecastResponse) -> None:
    with _FORECAST_CACHE_LOCK:
        _FORECAST_CACHE[key] = value
        _FORECAST_CACHE.move_to_end(key)
        while len(_FORECAST_CACHE) > _CACHE_MAX_SIZE:
            _FORECAST_CACHE.popitem(last=False)


def generate_chronological_origins(
    n_obs: int,
    requested_horizon: int,
    min_train_window: int = MIN_TRAIN_WINDOW,
) -> tuple[int, list[int]]:
    """Build strictly chronological expanding-window split indices (never shuffled).

    Each origin `idx` trains on `y[:idx]` and scores on `y[idx : idx + backtest_horizon]`.
    """
    available = n_obs - min_train_window
    if available < 1:
        raise ValueError(
            f"Series length ({n_obs}) must exceed min_train_window ({min_train_window})."
        )

    if available >= requested_horizon + 2:
        bt_horizon = requested_horizon
    else:
        bt_horizon = max(1, min(requested_horizon, max(1, available - 1)))

    origins = list(range(min_train_window, n_obs - bt_horizon + 1))
    return bt_horizon, origins


def compute_metrics(
    actuals: np.ndarray,
    preds: np.ndarray,
    full_train_scale: float,
) -> tuple[float, float | None, float | None]:
    """Compute MAE, MASE (vs in-sample naive MAE), and safe MAPE (only if min actual >= 1)."""
    mae = float(np.mean(np.abs(actuals - preds)))
    mase = (mae / full_train_scale) if full_train_scale > 1e-9 else None
    mape = (
        float(np.mean(np.abs((actuals - preds) / actuals)) * 100.0)
        if len(actuals) > 0 and float(np.min(actuals)) >= 1.0
        else None
    )
    return mae, mase, mape


def _evaluate_model(
    model_name: str,
    role: str,
    model_family: str,
    complexity_rank: int,
    y: np.ndarray,
    origins: list[int],
    bt_horizon: int,
    naive_scale: float,
) -> ModelBenchmark:
    actual_list: list[float] = []
    pred_list: list[float] = []
    for origin in origins:
        train = y[:origin]
        test = y[origin : origin + bt_horizon]
        # Skip prediction-interval computation during backtesting for huge speedups
        out = fit_predict_model(model_name, train, bt_horizon, include_intervals=False)
        actual_list.extend(test.tolist())
        pred_list.extend(np.asarray(out.point[: len(test)], dtype=np.float64).tolist())

    actuals = np.asarray(actual_list, dtype=np.float64)
    preds = np.asarray(pred_list, dtype=np.float64)
    mae, mase, mape = compute_metrics(actuals, preds, naive_scale)

    return ModelBenchmark(
        model_name=model_name,
        role=role,  # type: ignore[arg-type]
        model_family=model_family,  # type: ignore[arg-type]
        complexity_rank=complexity_rank,
        mae=round(mae, 4),
        mase=round(mase, 4) if mase is not None else None,
        mape=round(mape, 2) if mape is not None else None,
        origins_evaluated=len(origins),
    )


def _clip_non_negative(values: np.ndarray | None) -> tuple[np.ndarray | None, int]:
    if values is None:
        return None, 0
    clipped_cnt = int(np.sum(values < 0.0))
    return np.maximum(values, 0.0), clipped_cnt


def run_forecast_pipeline(
    repo: EmberRepository,
    settings: Settings,
    request: ForecastRequest,
) -> ForecastResponse:
    """Validate eligibility, run rolling-origin backtests, gate selection, and project."""
    t0 = time.perf_counter()
    sha = repo.get_provenance().sha256
    cache_key = (
        sha,
        request.area,
        request.target,
        request.fuel,
        int(request.horizon),
        bool(request.include_provisional_2025),
        round(float(request.min_improvement_margin), 4),
    )
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached.model_copy(
            update={
                "cache_hit": True,
                "compute_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            }
        )

    df = repo.get_dataframe()
    series = extract_and_validate_series(
        df,
        settings,
        area=request.area,
        target=request.target,
        fuel=request.fuel,
        include_provisional_2025=request.include_provisional_2025,
    )

    y = series.values
    yrs = series.years
    n_obs = len(y)
    bt_horizon, origins = generate_chronological_origins(
        n_obs=n_obs,
        requested_horizon=request.horizon,
        min_train_window=MIN_TRAIN_WINDOW,
    )

    naive_diffs = np.abs(np.diff(y))
    naive_scale = float(np.mean(naive_diffs)) if len(naive_diffs) > 0 else 0.0

    baselines = [
        _evaluate_model("Naive", "baseline", "Baseline", 0, y, origins, bt_horizon, naive_scale),
        _evaluate_model("Drift", "baseline", "Baseline", 0, y, origins, bt_horizon, naive_scale),
    ]
    best_baseline = min(baselines, key=lambda m: m.mae)

    candidates = [
        _evaluate_model(name, "candidate", family, rank, y, origins, bt_horizon, naive_scale)
        for name, rank, family in CANDIDATE_MODELS
    ]

    margin = request.min_improvement_margin
    threshold = best_baseline.mae * (1.0 - margin)

    selected_bench: ModelBenchmark | None = None
    for cand in sorted(candidates, key=lambda m: m.complexity_rank):
        if best_baseline.mae > 1e-9:
            cand.improvement_vs_best_baseline_pct = round(
                (best_baseline.mae - cand.mae) / best_baseline.mae * 100.0, 2
            )
        else:
            cand.improvement_vs_best_baseline_pct = 0.0
        if selected_bench is None and cand.mae <= threshold and best_baseline.mae > 1e-9:
            selected_bench = cand

    horizon_note = (
        f"scored at full {bt_horizon}-year horizon"
        if bt_horizon == request.horizon
        else (
            f"history allowed scoring at a shorter {bt_horizon}-year horizon "
            f"(requested {request.horizon})"
        )
    )

    forecast_points: list[ForecastPoint] = []
    clipping_applied = False
    clipped_points_count = 0
    clipping_note: str | None = None
    interval_method = "No forecast generated (insufficient evidence)"

    if selected_bench is not None:
        selected_bench.selected = True
        status = "forecast_ready"
        fc_out = fit_predict_model(
            selected_bench.model_name, y, request.horizon, include_intervals=True
        )
        interval_method = fc_out.interval_method

        pt_clipped, pt_clip_cnt = _clip_non_negative(fc_out.point)
        lo80_c, lo80_cnt = _clip_non_negative(fc_out.lo_80)
        hi80_c, _ = _clip_non_negative(fc_out.hi_80)
        lo95_c, lo95_cnt = _clip_non_negative(fc_out.lo_95)
        hi95_c, _ = _clip_non_negative(fc_out.hi_95)

        assert pt_clipped is not None
        clipped_points_count = pt_clip_cnt
        clipping_applied = (pt_clip_cnt + lo80_cnt + lo95_cnt) > 0
        if clipping_applied:
            clipping_note = (
                f"Clipped negative projection/interval bounds to 0 {series.metric_unit} "
                f"({pt_clip_cnt} point, {lo80_cnt} lo-80%, {lo95_cnt} lo-95% values)."
            )

        last_yr = int(yrs[-1])
        for idx in range(request.horizon):
            forecast_points.append(
                ForecastPoint(
                    year=last_yr + idx + 1,
                    point=round(float(pt_clipped[idx]), 3),
                    lo_80=safe_float(lo80_c[idx], 3) if lo80_c is not None else None,
                    hi_80=safe_float(hi80_c[idx], 3) if hi80_c is not None else None,
                    lo_95=safe_float(lo95_c[idx], 3) if lo95_c is not None else None,
                    hi_95=safe_float(hi95_c[idx], 3) if hi95_c is not None else None,
                    was_clipped=bool(fc_out.point[idx] < 0.0),
                )
            )

        selection_reason = (
            f"Selected {selected_bench.model_name} ({selected_bench.model_family}) — "
            f"simplest model beating best baseline {best_baseline.model_name} by "
            f"≥{margin * 100:.0f}% MAE ({selected_bench.improvement_vs_best_baseline_pct:+.1f}%, "
            f"{horizon_note})."
        )
        explanation = (
            f"Across {len(origins)} chronological rolling-origin splits ({horizon_note}), "
            f"{selected_bench.model_name} achieved MAE {selected_bench.mae:.2f} "
            f"{series.metric_unit} versus {best_baseline.model_name} "
            f"MAE {best_baseline.mae:.2f} {series.metric_unit}. "
            f"This exploratory trend projection extrapolates historical {series.source_row} "
            f"patterns from {int(yrs[0])}–{int(yrs[-1])} only."
        )
    else:
        status = "insufficient_evidence"
        best_cand = min(candidates, key=lambda m: m.mae)
        selection_reason = (
            f"Insufficient evidence for a useful forecast: no candidate beat best baseline "
            f"{best_baseline.model_name} (MAE {best_baseline.mae:.2f} {series.metric_unit}) "
            f"by the required {margin * 100:.0f}% margin ({horizon_note}). "
            f"Best candidate was {best_cand.model_name} "
            f"({best_cand.improvement_vs_best_baseline_pct:+.1f}% vs baseline)."
        )
        explanation = (
            "No confident projection line is shown because simpler baselines matched or "
            "outperformed the statistical and ML models on chronological out-of-sample history. "
            "Review the baseline and candidate MAE/MASE scores below."
        )

    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if series.area_type == "Country or economy" else 0,
        year_min=int(yrs[0]),
        year_max=settings.provisional_year if series.provisional_point else int(yrs[-1]),
        selected_year=int(yrs[-1]),
        area_last_years={
            series.area: int(series.full_history[-1].year) if series.full_history else int(yrs[-1])
        },
    )

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    response = ForecastResponse(
        status=status,
        area=series.area,
        area_type=series.area_type,
        target=series.target,
        source_row=series.source_row,
        metric_unit=series.metric_unit,
        engine_used=detect_engine(),
        interval_method=interval_method,
        fitted_window_start=int(yrs[0]),
        fitted_window_end=int(yrs[-1]),
        observations_used=n_obs,
        series_break_detected=series.series_break_detected,
        series_break_note=series.series_break_note,
        include_provisional_2025=request.include_provisional_2025,
        provisional_point=series.provisional_point,
        requested_horizon=request.horizon,
        backtest_horizon=bt_horizon,
        origins_evaluated=len(origins),
        min_train_window=MIN_TRAIN_WINDOW,
        selected_model=selected_bench.model_name if selected_bench else None,
        best_baseline_model=best_baseline.model_name,
        selection_margin_pct=round(margin * 100.0, 1),
        selection_reason=selection_reason,
        clipping_applied=clipping_applied,
        clipped_points_count=clipped_points_count,
        clipping_note=clipping_note,
        baselines=baselines,
        candidates=candidates,
        history=series.full_history,
        forecast=forecast_points,
        explanation=explanation,
        disclaimer=FORECAST_DISCLAIMER,
        compute_ms=elapsed_ms,
        cache_hit=False,
        coverage=coverage,
        units={series.target: series.metric_unit, "mae": series.metric_unit},
    )
    _cache_set(cache_key, response)
    return response
