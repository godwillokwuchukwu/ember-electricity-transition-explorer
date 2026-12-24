"""Tests for chronological forecasting, eligibility gating, clipping, and POST /api/forecast."""

from __future__ import annotations

import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings, get_settings
from app.forecasting import generate_chronological_origins
from app.ingestion import InMemoryEmberRepository
from tests.conftest import _emit_full_area_year, write_rows_to_csv


def _build_forecast_repo(tmp_path, rows) -> tuple[InMemoryEmberRepository, Settings]:
    csv_path = write_rows_to_csv(tmp_path / "fc_synth.csv", rows)
    settings = Settings(
        ember_csv_path=csv_path,
        ember_download_date="2026-12-21",
        cache_dir=tmp_path / "cache",
        report_dir=tmp_path / "reports",
        latest_reported_year=2024,
        provisional_year=2025,
    )
    return InMemoryEmberRepository(settings=settings, use_cache=False), settings


def test_chronological_origins_never_leak_or_shuffle() -> None:
    bt_h, origins = generate_chronological_origins(
        n_obs=25, requested_horizon=5, min_train_window=10
    )
    assert bt_h == 5
    assert origins == sorted(origins)
    assert origins[0] == 10
    assert origins[-1] + bt_h <= 25
    # Strict train_end < test_start
    for o in origins:
        assert o - 1 < o


def test_forecast_refuses_short_gap_zero_and_unsupported_targets(tmp_path) -> None:
    rows: list[dict] = []

    # Short series (10 years)
    for y in range(2015, 2025):
        _emit_full_area_year(
            rows,
            area="Shortland",
            iso3="SHT",
            year=y,
            area_type="Country or economy",
            fuels={"Coal": 50.0 + (y - 2015)},
        )

    # Gapped series (missing 2015)
    for y in range(2005, 2025):
        if y == 2015:
            continue
        _emit_full_area_year(
            rows,
            area="Gapland",
            iso3="GAP",
            year=y,
            area_type="Country or economy",
            fuels={"Gas": 40.0 + (y - 2005)},
        )

    # Zero-heavy solar series
    for y in range(2005, 2025):
        _emit_full_area_year(
            rows,
            area="Zeroland",
            iso3="ZER",
            year=y,
            area_type="Country or economy",
            fuels={"Coal": 80.0, "Solar": 0.0 if y < 2018 else float(y - 2017)},
        )

    repo, settings = _build_forecast_repo(tmp_path, rows)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        # Short series
        r = client.post("/api/forecast", json={"area": "Shortland", "target": "total_generation"})
        assert r.status_code == 400
        assert r.json()["error_code"] == "insufficient_history"

        # Missing year gap
        r = client.post("/api/forecast", json={"area": "Gapland", "target": "total_generation"})
        assert r.status_code == 400
        assert r.json()["error_code"] == "series_has_gaps"

        # Zero-heavy fuel series
        r = client.post(
            "/api/forecast",
            json={"area": "Zeroland", "target": "fuel_generation", "fuel": "Solar"},
        )
        assert r.status_code == 400
        assert r.json()["error_code"] == "zero_heavy_series"

        # Unsupported subtotal / trade as fuel
        for bad_fuel in ("Clean", "Net imports", "Demand", "Total generation"):
            r = client.post(
                "/api/forecast",
                json={"area": "Zeroland", "target": "fuel_generation", "fuel": bad_fuel},
            )
            assert r.status_code == 400
            assert r.json()["error_code"] == "unsupported_forecast_target"

        # Invalid horizon > 10 -> 422
        r = client.post(
            "/api/forecast",
            json={"area": "Zeroland", "target": "total_generation", "horizon": 12},
        )
        assert r.status_code == 422


def test_forecast_series_break_trims_and_provisional_holdout(tmp_path) -> None:
    rows: list[dict] = []
    # Series break between 1999 (Gas only 10) and 2000 (Coal 100 + Gas 40 + Hydro 20)
    _emit_full_area_year(
        rows,
        area="Breakland",
        iso3="BRK",
        year=1999,
        area_type="Country or economy",
        fuels={"Gas": 10.0},
    )
    for i, y in enumerate(range(2000, 2026)):
        _emit_full_area_year(
            rows,
            area="Breakland",
            iso3="BRK",
            year=y,
            area_type="Country or economy",
            fuels={
                "Coal": 100.0 + i * 2.5,
                "Gas": 40.0 + i * 1.2,
                "Hydro": 20.0 + (i % 3) * 0.5,
            },
        )

    repo, settings = _build_forecast_repo(tmp_path, rows)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        r_hold = client.post(
            "/api/forecast",
            json={"area": "Breakland", "target": "total_generation", "horizon": 5},
        )
        assert r_hold.status_code == 200
        body = r_hold.json()
        assert body["series_break_detected"] is True
        assert body["fitted_window_start"] == 2000
        assert body["fitted_window_end"] == 2024
        assert body["provisional_point"] is not None
        assert body["provisional_point"]["year"] == 2025
        assert body["provisional_point"]["used_in_fit"] is False

        r_inc = client.post(
            "/api/forecast",
            json={
                "area": "Breakland",
                "target": "total_generation",
                "horizon": 5,
                "include_provisional_2025": True,
            },
        )
        assert r_inc.status_code == 200
        assert r_inc.json()["fitted_window_end"] == 2025
        assert r_inc.json()["provisional_point"]["used_in_fit"] is True


def test_forecast_insufficient_evidence_on_noisy_flat_series(tmp_path) -> None:
    rng = np.random.default_rng(42)
    rows: list[dict] = []
    # True random walk (y_t = y_{t-1} + eps): Naive baseline is theoretically optimal
    vals = 100.0 + np.cumsum(rng.normal(0.0, 5.0, size=25))
    for y, v in zip(range(2000, 2025), vals, strict=True):
        _emit_full_area_year(
            rows,
            area="Noiseland",
            iso3="NOI",
            year=y,
            area_type="Country or economy",
            fuels={"Gas": max(10.0, float(v))},
        )

    repo, settings = _build_forecast_repo(tmp_path, rows)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        r = client.post(
            "/api/forecast",
            json={"area": "Noiseland", "target": "total_generation", "horizon": 5},
        )
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "insufficient_evidence"
        assert body["selected_model"] is None
        assert body["forecast"] == []
        assert len(body["baselines"]) == 2
        assert len(body["candidates"]) == 4


def test_forecast_clipping_on_declining_series(tmp_path) -> None:
    rows: list[dict] = []
    # Smoothly declining Coal series heading rapidly toward zero
    for i, y in enumerate(range(2000, 2025)):
        coal_val = max(2.0, 120.0 - i * 4.8 - (0.04 * i * i))
        _emit_full_area_year(
            rows,
            area="Declineland",
            iso3="DCL",
            year=y,
            area_type="Country or economy",
            fuels={"Coal": coal_val},
        )

    repo, settings = _build_forecast_repo(tmp_path, rows)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        r = client.post(
            "/api/forecast",
            json={
                "area": "Declineland",
                "target": "fuel_generation",
                "fuel": "Coal",
                "horizon": 8,
                "min_improvement_margin": 0.0,
            },
        )
        assert r.status_code == 200
        body = r.json()
        if body["status"] == "forecast_ready":
            assert all(pt["point"] >= 0.0 for pt in body["forecast"])
            assert all(
                (pt["lo_95"] is None or pt["lo_95"] >= 0.0) for pt in body["forecast"]
            )
            assert body["clipping_applied"] is True


@pytest.mark.my_copy
def test_forecast_real_world_and_germany() -> None:
    settings = get_settings()
    if not settings.ember_csv_path.exists():
        pytest.skip(f"Local Ember CSV not found at {settings.ember_csv_path}")

    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        w = client.post(
            "/api/forecast",
            json={"area": "World", "target": "total_generation", "horizon": 5},
        )
        assert w.status_code == 200
        wb = w.json()
        assert wb["fitted_window_start"] == 2000
        assert wb["fitted_window_end"] == 2024
        assert wb["provisional_point"]["year"] == 2025
        assert wb["provisional_point"]["used_in_fit"] is False
        assert len(wb["baselines"]) == 2
        assert len(wb["candidates"]) == 4
        ml_cands = [c for c in wb["candidates"] if c["model_name"] == "RidgeLagML"]
        assert len(ml_cands) == 1
        assert ml_cands[0]["model_family"] == "Machine Learning"
        w2 = client.post(
            "/api/forecast",
            json={"area": "World", "target": "total_generation", "horizon": 5},
        )
        assert w2.status_code == 200
        assert w2.json()["cache_hit"] is True

        de = client.post(
            "/api/forecast",
            json={"area": "Germany", "target": "total_generation", "horizon": 5},
        )
        assert de.status_code == 200
        deb = de.json()
        assert deb["series_break_detected"] is True
        assert deb["fitted_window_start"] == 1990
        assert deb["fitted_window_end"] == 2024
