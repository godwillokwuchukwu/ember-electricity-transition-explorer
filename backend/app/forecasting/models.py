"""Annual univariate forecasting models (baselines + fast Statistical & ML candidates)."""

from __future__ import annotations

import math
import warnings
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.optimize import minimize
from statsmodels.tsa.arima.model import ARIMA
from statsmodels.tsa.exponential_smoothing.ets import ETSModel

Z_80 = 1.2815515655446004
Z_95 = 1.959963984540054

# Ordered from simplest (rank 1) to most complex (rank 4)
# Tuple: (model_name, complexity_rank, model_family)
CANDIDATE_MODELS: tuple[tuple[str, int, str], ...] = (
    ("Theta", 1, "Statistical"),
    ("AutoETS", 2, "Statistical"),
    ("AutoARIMA", 3, "Statistical"),
    ("RidgeLagML", 4, "Machine Learning"),
)

_STATSFORECAST_AVAILABLE: bool | None = None


def detect_engine() -> str:
    """Return 'statsforecast' when installed and importable, else 'numpy-ml-hybrid'."""
    global _STATSFORECAST_AVAILABLE
    if _STATSFORECAST_AVAILABLE is None:
        try:
            import statsforecast  # noqa: F401

            _STATSFORECAST_AVAILABLE = True
        except Exception:
            _STATSFORECAST_AVAILABLE = False
    return "statsforecast" if _STATSFORECAST_AVAILABLE else "numpy-ml-hybrid"


@dataclass
class ForecastOutput:
    """Point forecast and optional 80%/95% prediction intervals."""

    point: np.ndarray
    lo_80: np.ndarray | None
    hi_80: np.ndarray | None
    lo_95: np.ndarray | None
    hi_95: np.ndarray | None
    interval_method: str


def _point_only(point: np.ndarray, method: str) -> ForecastOutput:
    return ForecastOutput(
        point=point,
        lo_80=None,
        hi_80=None,
        lo_95=None,
        hi_95=None,
        interval_method=method,
    )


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


def _fit_predict_theta_fast(
    y: np.ndarray,
    horizon: int,
    *,
    include_intervals: bool = True,
) -> ForecastOutput:
    """Fast Assimakopoulos-Nikolopoulos (2000) Theta method (SES + 0.5*OLS slope drift)."""
    y_arr = np.asarray(y, dtype=np.float64)
    n = len(y_arr)
    t = np.arange(n, dtype=np.float64)
    t_mean = (n - 1) / 2.0
    y_mean = float(np.mean(y_arr))
    denom = float(np.sum((t - t_mean) ** 2))
    slope = float(np.sum((t - t_mean) * (y_arr - y_mean)) / denom) if denom > 0.0 else 0.0

    # 25-point grid search over SES smoothing alpha
    best_alpha = 0.5
    best_sse = float("inf")
    for alpha in np.linspace(0.05, 0.99, 25):
        lvl = float(y_arr[0])
        sse = 0.0
        for val in y_arr[1:]:
            err = float(val) - lvl
            sse += err * err
            lvl = float(alpha) * float(val) + (1.0 - float(alpha)) * lvl
        if sse < best_sse:
            best_sse = sse
            best_alpha = float(alpha)

    # Local refinement around grid optimum
    step_sz = (0.99 - 0.05) / 24.0
    lo_a = max(0.02, best_alpha - step_sz)
    hi_a = min(0.995, best_alpha + step_sz)
    for alpha in np.linspace(lo_a, hi_a, 9):
        lvl = float(y_arr[0])
        sse = 0.0
        for val in y_arr[1:]:
            err = float(val) - lvl
            sse += err * err
            lvl = float(alpha) * float(val) + (1.0 - float(alpha)) * lvl
        if sse < best_sse:
            best_sse = sse
            best_alpha = float(alpha)

    # Final pass for smoothed level and residual variance
    lvl = float(y_arr[0])
    resid_sq = 0.0
    for val in y_arr[1:]:
        err = float(val) - lvl
        resid_sq += err * err
        lvl = best_alpha * float(val) + (1.0 - best_alpha) * lvl

    steps = np.arange(1, horizon + 1, dtype=np.float64)
    drift_term = (
        0.5
        * slope
        * (steps - 1.0 + (1.0 / best_alpha) * (1.0 - (1.0 - best_alpha) ** n))
    )
    point = lvl + drift_term

    if not include_intervals:
        return _point_only(point, "Theta (fast SES + 0.5·OLS drift)")

    dof = max(n - 2, 1)
    sigma = math.sqrt(resid_sq / dof)
    se = sigma * np.sqrt(1.0 + (steps - 1.0) * (best_alpha**2))
    return _safe_gaussian_intervals(
        point,
        se,
        "Analytical Theta SES-drift Gaussian intervals (σ·√(1+(h−1)·α²))",
    )


def _eval_ets_sse(
    y: np.ndarray,
    alpha: float,
    beta: float,
    phi: float,
    has_trend: bool,
    l0: float,
    b0: float,
) -> tuple[float, float, float]:
    lvl = l0
    trend = b0
    sse = 0.0
    for val in y:
        yhat = lvl + (phi * trend if has_trend else 0.0)
        err = float(val) - yhat
        sse += err * err
        l_new = alpha * float(val) + (1.0 - alpha) * yhat
        if has_trend:
            trend = beta * (l_new - lvl) + (1.0 - beta) * phi * trend
        lvl = l_new
    return sse, lvl, trend


def _fit_predict_ets_fast(
    y: np.ndarray,
    horizon: int,
    *,
    include_intervals: bool = True,
) -> ForecastOutput:
    """Fast pure-NumPy AICc-selected AutoETS (A,N,N), (A,A,N), (A,Ad,N)."""
    y_arr = np.asarray(y, dtype=np.float64)
    n = len(y_arr)
    k0 = min(6, n)
    t0 = np.arange(k0, dtype=np.float64)
    if k0 >= 2:
        slope0, intercept0 = np.polyfit(t0, y_arr[:k0], 1)
        l0_init, b0_init = float(intercept0), float(slope0)
    else:
        l0_init, b0_init = float(y_arr[0]), 0.0

    best_aicc = float("inf")
    best_fc: np.ndarray | None = None
    best_sse = 0.0
    best_alpha = 0.6
    best_spec = "ANN"

    opts = {"maxiter": 35}

    # 1. SES (A,N,N) — k=2
    r1 = minimize(
        lambda p: _eval_ets_sse(y_arr, float(p[0]), 0.0, 1.0, False, float(y_arr[0]), 0.0)[0],
        [0.6],
        bounds=[(0.02, 0.99)],
        method="L-BFGS-B",
        options=opts,
    )
    a1 = float(r1.x[0])
    sse1, l1, _ = _eval_ets_sse(y_arr, a1, 0.0, 1.0, False, float(y_arr[0]), 0.0)
    k1 = 2
    aicc1 = n * math.log(max(sse1 / n, 1e-12)) + 2 * k1 + (2 * k1 * (k1 + 1)) / max(n - k1 - 1, 1)
    if np.isfinite(aicc1) and aicc1 < best_aicc:
        best_aicc = aicc1
        best_sse = sse1
        best_alpha = a1
        best_spec = "ANN"
        best_fc = np.full(horizon, l1, dtype=np.float64)

    # 2. Holt Linear (A,A,N) — k=4
    r2 = minimize(
        lambda p: _eval_ets_sse(y_arr, float(p[0]), float(p[1]), 1.0, True, l0_init, b0_init)[0],
        [0.6, 0.25],
        bounds=[(0.02, 0.99), (0.005, 0.95)],
        method="L-BFGS-B",
        options=opts,
    )
    a2, b2 = float(r2.x[0]), float(r2.x[1])
    sse2, l2, tr2 = _eval_ets_sse(y_arr, a2, b2, 1.0, True, l0_init, b0_init)
    k2 = 4
    aicc2 = n * math.log(max(sse2 / n, 1e-12)) + 2 * k2 + (2 * k2 * (k2 + 1)) / max(n - k2 - 1, 1)
    if np.isfinite(aicc2) and aicc2 < best_aicc:
        best_aicc = aicc2
        best_sse = sse2
        best_alpha = a2
        best_spec = "AAN"
        best_fc = l2 + np.arange(1, horizon + 1, dtype=np.float64) * tr2

    # 3. Holt Damped (A,Ad,N) — k=5
    r3 = minimize(
        lambda p: _eval_ets_sse(
            y_arr, float(p[0]), float(p[1]), float(p[2]), True, l0_init, b0_init
        )[0],
        [0.6, 0.25, 0.92],
        bounds=[(0.02, 0.99), (0.005, 0.95), (0.80, 0.98)],
        method="L-BFGS-B",
        options=opts,
    )
    a3, b3, phi3 = float(r3.x[0]), float(r3.x[1]), float(r3.x[2])
    sse3, l3, tr3 = _eval_ets_sse(y_arr, a3, b3, phi3, True, l0_init, b0_init)
    k3 = 5
    aicc3 = n * math.log(max(sse3 / n, 1e-12)) + 2 * k3 + (2 * k3 * (k3 + 1)) / max(n - k3 - 1, 1)
    if np.isfinite(aicc3) and aicc3 < best_aicc:
        best_aicc = aicc3
        best_sse = sse3
        best_alpha = a3
        best_spec = "AAdN"
        damp_sums = np.cumsum(phi3 ** np.arange(1, horizon + 1, dtype=np.float64))
        best_fc = l3 + damp_sums * tr3

    if best_fc is None:
        return fit_predict_drift(y_arr, horizon)

    if not include_intervals:
        return _point_only(best_fc, f"AutoETS({best_spec}) AICc-selected")

    # On the single winning full-series call, try analytical statsmodels ETS intervals first
    try:
        y_series = pd.Series(y_arr, index=pd.RangeIndex(n))
        spec_map = {
            "ANN": {"error": "add", "trend": None, "damped_trend": False},
            "AAN": {"error": "add", "trend": "add", "damped_trend": False},
            "AAdN": {"error": "add", "trend": "add", "damped_trend": True},
        }
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            sm_res = ETSModel(y_series, seasonal=None, **spec_map[best_spec]).fit(
                disp=False, maxiter=200
            )
            pred = sm_res.get_prediction(start=n, end=n + horizon - 1)
            sf80 = pred.summary_frame(alpha=0.20)
            sf95 = pred.summary_frame(alpha=0.05)
            lo80 = sf80["pi_lower"].to_numpy(dtype=np.float64)
            hi80 = sf80["pi_upper"].to_numpy(dtype=np.float64)
            lo95 = sf95["pi_lower"].to_numpy(dtype=np.float64)
            hi95 = sf95["pi_upper"].to_numpy(dtype=np.float64)
            if np.all(np.isfinite(lo95)) and np.all(np.isfinite(hi95)):
                return ForecastOutput(
                    point=sf95["mean"].to_numpy(dtype=np.float64),
                    lo_80=lo80,
                    hi_80=hi80,
                    lo_95=lo95,
                    hi_95=hi95,
                    interval_method=f"statsmodels ETS({best_spec}) analytical prediction intervals",
                )
    except Exception:
        pass

    dof = max(n - 3, 1)
    sigma = math.sqrt(best_sse / dof)
    steps = np.arange(1, horizon + 1, dtype=np.float64)
    se = sigma * np.sqrt(1.0 + (steps - 1.0) * (best_alpha**2 + 0.15))
    return _safe_gaussian_intervals(
        best_fc,
        se,
        f"AutoETS({best_spec}) residual-scale Gaussian intervals",
    )


def _fit_predict_arima_fast(
    y: np.ndarray,
    horizon: int,
    *,
    include_intervals: bool = True,
) -> ForecastOutput:
    """Fast pure-NumPy AICc-selected stationary ARIMA(p,1,0)+c (p in {0, 1, 2})."""
    y_arr = np.asarray(y, dtype=np.float64)
    d = np.diff(y_arr)
    n_d = len(d)

    # Candidate p=0: Random walk with drift ARIMA(0,1,0)+c
    c0 = float(np.mean(d))
    sse0 = float(np.sum((d - c0) ** 2))
    k0 = 2
    best_aicc = n_d * math.log(max(sse0 / max(n_d, 1), 1e-12)) + 2 * k0 + (
        2 * k0 * (k0 + 1)
    ) / max(n_d - k0 - 1, 1)
    best_order = (0, 1, 0)
    best_fc = float(y_arr[-1]) + np.arange(1, horizon + 1, dtype=np.float64) * c0
    best_sigma = math.sqrt(sse0 / max(n_d - 1, 1))
    best_ar: np.ndarray = np.array([], dtype=np.float64)

    for p in (1, 2):
        if n_d <= p + 4:
            continue
        x_mat = np.column_stack(
            [np.ones(n_d - p)] + [d[p - lag - 1 : n_d - lag - 1] for lag in range(p)]
        )
        target = d[p:]
        coef, *_ = np.linalg.lstsq(x_mat, target, rcond=None)
        ar_coefs = coef[1:]
        if float(np.sum(np.abs(ar_coefs))) >= 0.98:
            continue
        resid = target - x_mat @ coef
        sse = float(np.sum(resid**2))
        m = len(target)
        kp = p + 2
        aicc = m * math.log(max(sse / max(m, 1), 1e-12)) + 2 * kp + (
            2 * kp * (kp + 1)
        ) / max(m - kp - 1, 1)
        if np.isfinite(aicc) and aicc < best_aicc:
            best_aicc = aicc
            best_order = (p, 1, 0)
            best_ar = ar_coefs
            best_sigma = math.sqrt(sse / max(m - kp, 1))
            hist = list(d)
            cur = float(y_arr[-1])
            fc = np.empty(horizon, dtype=np.float64)
            for step in range(horizon):
                dh = float(coef[0]) + sum(
                    float(ar_coefs[j]) * hist[-1 - j] for j in range(p)
                )
                cur += dh
                fc[step] = cur
                hist.append(dh)
            best_fc = fc

    if not include_intervals:
        return _point_only(best_fc, f"AutoARIMA{best_order}+c (AICc-selected)")

    # On the single winning full-series call, try analytical statsmodels ARIMA intervals
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            sm_res = ARIMA(
                y_arr,
                order=best_order,
                trend="t" if best_order[0] == 0 else "t",
                enforce_stationarity=True,
                enforce_invertibility=True,
            ).fit()
            fc_obj = sm_res.get_forecast(steps=horizon)
            mean = np.asarray(fc_obj.predicted_mean, dtype=np.float64)
            ci80 = np.asarray(fc_obj.conf_int(alpha=0.20), dtype=np.float64)
            ci95 = np.asarray(fc_obj.conf_int(alpha=0.05), dtype=np.float64)
            if np.all(np.isfinite(ci95)):
                return ForecastOutput(
                    point=mean,
                    lo_80=ci80[:, 0],
                    hi_80=ci80[:, 1],
                    lo_95=ci95[:, 0],
                    hi_95=ci95[:, 1],
                    interval_method=(
                        f"statsmodels ARIMA{best_order}+drift analytical prediction intervals"
                    ),
                )
    except Exception:
        pass

    steps = np.arange(1, horizon + 1, dtype=np.float64)
    ar_scale = 1.0 + 0.5 * float(np.sum(np.maximum(best_ar, 0.0)))
    se = best_sigma * ar_scale * np.sqrt(steps)
    return _safe_gaussian_intervals(
        best_fc,
        se,
        f"AutoARIMA{best_order}+c residual-scale Gaussian intervals",
    )


def _fit_predict_ridge_ml(
    y: np.ndarray,
    horizon: int,
    *,
    alpha: float = 5.0,
    include_intervals: bool = True,
) -> ForecastOutput:
    """L2-regularized Ridge regression on lagged first-differences (pure NumPy)."""
    y_arr = np.asarray(y, dtype=np.float64)
    diffs = np.diff(y_arr)
    if len(diffs) < 6:
        return fit_predict_drift(y_arr, horizon)

    x_rows = []
    targets = []
    for i in range(3, len(diffs)):
        x_rows.append(
            [
                diffs[i - 1],
                diffs[i - 2],
                float(np.mean(diffs[max(0, i - 3) : i])),
                float(np.mean(diffs[:i])),
            ]
        )
        targets.append(diffs[i])

    x_mat = np.asarray(x_rows, dtype=np.float64)
    y_tgt = np.asarray(targets, dtype=np.float64)
    mu = x_mat.mean(axis=0)
    raw_sd = x_mat.std(axis=0)
    sd = np.where(raw_sd > 1e-9, raw_sd, 1.0)
    xs = (x_mat - mu) / sd
    y_mu = float(y_tgt.mean())
    weights = np.linalg.solve(xs.T @ xs + alpha * np.eye(xs.shape[1]), xs.T @ (y_tgt - y_mu))

    hist = list(diffs)
    cur = float(y_arr[-1])
    preds = np.empty(horizon, dtype=np.float64)
    for step in range(horizon):
        feat = np.array(
            [hist[-1], hist[-2], float(np.mean(hist[-3:])), float(np.mean(hist))],
            dtype=np.float64,
        )
        d_hat = y_mu + float(((feat - mu) / sd) @ weights)
        cur += d_hat
        preds[step] = cur
        hist.append(d_hat)

    if not include_intervals:
        return _point_only(preds, "RidgeLagML (L2-regularized lag features)")

    resid = y_tgt - (y_mu + xs @ weights)
    dof = max(len(resid) - 2, 1)
    sigma = math.sqrt(float(np.sum(resid**2)) / dof)
    steps = np.arange(1, horizon + 1, dtype=np.float64)
    se = sigma * np.sqrt(steps * (1.0 + steps / max(len(y_tgt), 1)))
    return _safe_gaussian_intervals(
        preds,
        se,
        "RidgeLagML residual-scale Gaussian intervals (σ·√(h·(1 + h/N)))",
    )


def fit_predict_model(
    model_name: str,
    y: np.ndarray,
    horizon: int,
    *,
    include_intervals: bool = True,
) -> ForecastOutput:
    """Dispatch fitting/forecasting for any baseline, statistical, or ML candidate model."""
    if model_name == "Naive":
        return fit_predict_naive(y, horizon)
    if model_name == "Drift":
        return fit_predict_drift(y, horizon)
    if model_name == "RidgeLagML":
        return _fit_predict_ridge_ml(y, horizon, include_intervals=include_intervals)

    if detect_engine() == "statsforecast" and include_intervals:
        try:
            return _fit_predict_statsforecast(model_name, y, horizon)
        except Exception:
            pass

    if model_name == "Theta":
        return _fit_predict_theta_fast(y, horizon, include_intervals=include_intervals)
    if model_name == "AutoETS":
        return _fit_predict_ets_fast(y, horizon, include_intervals=include_intervals)
    if model_name == "AutoARIMA":
        return _fit_predict_arima_fast(y, horizon, include_intervals=include_intervals)

    raise ValueError(f"Unknown model name: {model_name}")
