"""Annual univariate forecasting models (baselines + StatsForecast/statsmodels candidates)."""

from __future__ import annotations

import math
import warnings
from dataclasses import dataclass

import numpy as np
import pandas as pd
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.exponential_smoothing.ets import ETSModel
from statsmodels.tsa.forecasting.theta import ThetaModel

Z_80 = 1.2815515655446004
Z_95 = 1.959963984540054

# Ordered from simplest (rank 1) to most complex (rank 3)
CANDIDATE_MODELS: tuple[tuple[str, int], ...] = (
    ("Theta", 1),
    ("AutoETS", 2),
    ("AutoARIMA", 3),
)

_STATSFORECAST_AVAILABLE: bool | None = None


def detect_engine() -> str:
    """Return 'statsforecast' when installed and importable, else 'statsmodels'."""
    global _STATSFORECAST_AVAILABLE
    if _STATSFORECAST_AVAILABLE is None:
        try:
            import statsforecast  # noqa: F401

            _STATSFORECAST_AVAILABLE = True
        except Exception:
            _STATSFORECAST_AVAILABLE = False
    return "statsforecast" if _STATSFORECAST_AVAILABLE else "statsmodels"


@dataclass
class ForecastOutput:
    """Point forecast and optional 80%/95% prediction intervals."""

    point: np.ndarray
    lo_80: np.ndarray | None
    hi_80: np.ndarray | None
    lo_95: np.ndarray | None
    hi_95: np.ndarray | None
    interval_method: str


def _safe_gaussian_intervals(
    point: np.ndarray,
    se: np.ndarray,
    method: str,
) -> ForecastOutput:
    clean_se = np.maximum(np.nan_to_num(se, nan=0.0, posinf=0.0), 0.0)
    return ForecastOutput(
        point=point,
        lo_80=point - Z_80 * clean_se,
        hi_80=point + Z_80 * clean_se,
        lo_95=point - Z_95 * clean_se,
        hi_95=point + Z_95 * clean_se,
        interval_method=method,
    )


def fit_predict_naive(y: np.ndarray, horizon: int) -> ForecastOutput:
    """Last-value (naive random-walk) baseline."""
    last = float(y[-1])
    diffs = np.diff(y)
    sigma = float(np.std(diffs, ddof=1)) if len(diffs) > 1 else float(np.abs(diffs[0]))
    steps = np.arange(1, horizon + 1, dtype=np.float64)
    point = np.full(horizon, last, dtype=np.float64)
    se = sigma * np.sqrt(steps)
    return _safe_gaussian_intervals(
        point,
        se,
        "Analytical random-walk Gaussian intervals (σ₁·√h)",
    )


def fit_predict_drift(y: np.ndarray, horizon: int) -> ForecastOutput:
    """Random-walk with drift baseline."""
    n = len(y)
    slope = (float(y[-1]) - float(y[0])) / max(n - 1, 1)
    steps = np.arange(1, horizon + 1, dtype=np.float64)
    point = float(y[-1]) + steps * slope

    diffs = np.diff(y)
    residuals = diffs - slope
    dof = max(len(residuals) - 1, 1)
    sigma = math.sqrt(float(np.sum(residuals**2)) / dof)
    se = sigma * np.sqrt(steps * (1.0 + steps / max(n - 1, 1)))
    return _safe_gaussian_intervals(
        point,
        se,
        "Analytical drift Gaussian intervals (σ·√(h·(1 + h/(T−1))))",
    )


def _fit_predict_statsforecast(model_name: str, y: np.ndarray, horizon: int) -> ForecastOutput:
    from statsforecast import StatsForecast
    from statsforecast.models import AutoARIMA, AutoETS, Theta

    model_map = {
        "Theta": Theta(season_length=1),
        "AutoETS": AutoETS(season_length=1),
        "AutoARIMA": AutoARIMA(season_length=1),
    }
    model = model_map[model_name]
    df_in = pd.DataFrame(
        {
            "unique_id": ["s1"] * len(y),
            "ds": np.arange(1, len(y) + 1),
            "y": y.astype(np.float64),
        }
    )
    sf = StatsForecast(models=[model], freq=1, n_jobs=1)
    fc = sf.forecast(df=df_in, h=horizon, level=[80, 95])
    col = model_name
    return ForecastOutput(
        point=fc[col].to_numpy(dtype=np.float64),
        lo_80=fc[f"{col}-lo-80"].to_numpy(dtype=np.float64),
        hi_80=fc[f"{col}-hi-80"].to_numpy(dtype=np.float64),
        lo_95=fc[f"{col}-lo-95"].to_numpy(dtype=np.float64),
        hi_95=fc[f"{col}-hi-95"].to_numpy(dtype=np.float64),
        interval_method=f"StatsForecast {model_name} analytical prediction intervals (80%/95%)",
    )


def _fit_predict_theta_sm(y: np.ndarray, horizon: int) -> ForecastOutput:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        mod = ThetaModel(y, period=1, deseasonalize=False)
        res = mod.fit()
        pt = np.asarray(res.forecast(horizon), dtype=np.float64)
        try:
            pi80 = res.prediction_intervals(steps=horizon, theta=2.0)
            pi95 = res.prediction_intervals(steps=horizon, theta=2.0)
            # statsmodels ThetaModel.prediction_intervals returns 95% bounds by default (alpha=0.05)
            # Use alpha parameter when available for true 80%/95% widths.
            try:
                pi80 = res.prediction_intervals(steps=horizon, alpha=0.20)
                pi95 = res.prediction_intervals(steps=horizon, alpha=0.05)
                lo80 = pi80.iloc[:, 0].to_numpy(dtype=np.float64)
                hi80 = pi80.iloc[:, 1].to_numpy(dtype=np.float64)
                lo95 = pi95.iloc[:, 0].to_numpy(dtype=np.float64)
                hi95 = pi95.iloc[:, 1].to_numpy(dtype=np.float64)
            except TypeError:
                lo95 = pi95.iloc[:, 0].to_numpy(dtype=np.float64)
                hi95 = pi95.iloc[:, 1].to_numpy(dtype=np.float64)
                half95 = (hi95 - lo95) / 2.0
                half80 = half95 * (Z_80 / Z_95)
                lo80 = pt - half80
                hi80 = pt + half80
            if np.all(np.isfinite(lo80)) and np.all(np.isfinite(hi95)):
                return ForecastOutput(
                    point=pt,
                    lo_80=lo80,
                    hi_80=hi80,
                    lo_95=lo95,
                    hi_95=hi95,
                    interval_method="statsmodels ThetaModel analytical prediction intervals",
                )
        except Exception:
            pass

    # Fallback residual-based Gaussian intervals
    diffs = np.diff(y)
    sigma = float(np.std(diffs, ddof=1)) if len(diffs) > 1 else 0.0
    se = sigma * np.sqrt(np.arange(1, horizon + 1, dtype=np.float64))
    return _safe_gaussian_intervals(pt, se, "Residual-scale Gaussian intervals (σ·√h)")


def _fit_predict_ets_sm(y: np.ndarray, horizon: int) -> ForecastOutput:
    # statsmodels 0.15 ETSModel PredictionResults expects a pandas Series (not raw ndarray)
    y_series = pd.Series(np.asarray(y, dtype=np.float64), index=pd.RangeIndex(len(y)))
    specs = (
        {"error": "add", "trend": None, "damped_trend": False},
        {"error": "add", "trend": "add", "damped_trend": False},
        {"error": "add", "trend": "add", "damped_trend": True},
    )
    best_res = None
    best_aicc = float("inf")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for spec in specs:
            try:
                model = ETSModel(y_series, seasonal=None, **spec)
                res = model.fit(disp=False, maxiter=200)
                score = float(res.aicc) if np.isfinite(res.aicc) else float(res.aic)
                if np.isfinite(score) and score < best_aicc:
                    best_aicc = score
                    best_res = res
            except Exception:
                continue

        if best_res is None:
            return fit_predict_drift(y, horizon)

        start = len(y_series)
        end = start + horizon - 1
        pred = best_res.get_prediction(start=start, end=end)
        sf80 = pred.summary_frame(alpha=0.20)
        sf95 = pred.summary_frame(alpha=0.05)
        return ForecastOutput(
            point=sf95["mean"].to_numpy(dtype=np.float64),
            lo_80=sf80["pi_lower"].to_numpy(dtype=np.float64),
            hi_80=sf80["pi_upper"].to_numpy(dtype=np.float64),
            lo_95=sf95["pi_lower"].to_numpy(dtype=np.float64),
            hi_95=sf95["pi_upper"].to_numpy(dtype=np.float64),
            interval_method="statsmodels ETSModel (AICc-selected) prediction intervals",
        )


def _fit_predict_arima_sm(y: np.ndarray, horizon: int) -> ForecastOutput:
    orders = (
        (0, 1, 0),
        (1, 1, 0),
        (0, 1, 1),
        (1, 1, 1),
        (0, 2, 1),
    )
    best_res = None
    best_aicc = float("inf")
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        for order in orders:
            try:
                model = ARIMA(y, order=order, enforce_stationarity=True, enforce_invertibility=True)
                res = model.fit()
                aicc = float(getattr(res, "aicc", res.aic))
                if np.isfinite(aicc) and aicc < best_aicc:
                    best_aicc = aicc
                    best_res = res
            except Exception:
                continue

        if best_res is None:
            return fit_predict_drift(y, horizon)

        fc = best_res.get_forecast(steps=horizon)
        mean = np.asarray(fc.predicted_mean, dtype=np.float64)
        ci80 = np.asarray(fc.conf_int(alpha=0.20), dtype=np.float64)
        ci95 = np.asarray(fc.conf_int(alpha=0.05), dtype=np.float64)
        return ForecastOutput(
            point=mean,
            lo_80=ci80[:, 0],
            hi_80=ci80[:, 1],
            lo_95=ci95[:, 0],
            hi_95=ci95[:, 1],
            interval_method="statsmodels ARIMA (AICc-selected) prediction intervals",
        )


def fit_predict_model(model_name: str, y: np.ndarray, horizon: int) -> ForecastOutput:
    """Dispatch fitting/forecasting for any baseline or candidate model."""
    if model_name == "Naive":
        return fit_predict_naive(y, horizon)
    if model_name == "Drift":
        return fit_predict_drift(y, horizon)

    if detect_engine() == "statsforecast":
        try:
            return _fit_predict_statsforecast(model_name, y, horizon)
        except Exception:
            pass

    if model_name == "Theta":
        return _fit_predict_theta_sm(y, horizon)
    if model_name == "AutoETS":
        return _fit_predict_ets_sm(y, horizon)
    if model_name == "AutoARIMA":
        return _fit_predict_arima_sm(y, horizon)

    raise ValueError(f"Unknown model name: {model_name}")
