"""Tests for persistent SQLite storage of Ember records and user progress."""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings
from app.ingestion import InMemoryEmberRepository
from tests.conftest import _emit_full_area_year, write_rows_to_csv


def _make_synth_settings(tmp_path) -> Settings:
    rows: list[dict] = []
    for i, y in enumerate(range(2005, 2026)):
        _emit_full_area_year(
            rows,
            area="World",
            iso3="WLD",
            year=y,
            area_type="Region",
            fuels={"Coal": 100.0 + i * 1.5, "Solar": 10.0 + i * 2.0, "Wind": 15.0 + i * 1.8},
        )
        _emit_full_area_year(
            rows,
            area="Testland",
            iso3="TST",
            year=y,
            area_type="Country or economy",
            fuels={"Coal": 40.0 + i, "Solar": 5.0 + i * 0.8},
            continent="Europe",
            ember_region="Europe",
        )
    csv_path = write_rows_to_csv(tmp_path / "synth_db.csv", rows)
    return Settings(
        ember_csv_path=csv_path,
        ember_download_date="2026-12-21",
        cache_dir=tmp_path / "cache",
        report_dir=tmp_path / "reports",
        latest_reported_year=2024,
        provisional_year=2025,
    )


def test_sqlite_persists_records_and_reloads_with_bool_dtypes(tmp_path) -> None:
    settings = _make_synth_settings(tmp_path)
    repo1 = InMemoryEmberRepository(settings=settings, use_cache=True)
    db_path = settings.resolved_db_path()
    assert db_path.exists()
    df1 = repo1.get_dataframe()

    # Second instance must load directly from SQLite matching SHA-256
    repo2 = InMemoryEmberRepository(settings=settings, use_cache=True)
    df2 = repo2.get_dataframe()
    assert len(df2) == len(df1)
    assert df2["is_aggregated_source"].dtype == bool
    assert df2["flag_tiny_system_derived"].dtype == bool
    assert df2["flag_provisional_year_derived"].dtype == bool
    assert repo2.get_database().has_matching_dataset(repo1.get_provenance().sha256)


def test_api_persists_forecast_ask_and_exposes_database_status(tmp_path) -> None:
    settings = _make_synth_settings(tmp_path)
    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    app = create_app(repository=repo, settings=settings)

    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        hb = health.json()
        assert hb["database_backend"] == "sqlite"
        assert hb["database_persisted"] is True

        fc = client.post(
            "/api/forecast",
            json={"area": "World", "target": "total_generation", "horizon": 5},
        )
        assert fc.status_code == 200

        ask = client.post(
            "/api/ask-data",
            json={
                "question_type": "compare_two_areas",
                "area": "World",
                "compare_area": "Testland",
                "year": 2024,
            },
        )
        # Accept either answered or clean 400 validation refusal; only answered saves
        assert ask.status_code in (200, 400)

        ask_refusal = client.post(
            "/api/ask-data",
            json={
                "question_type": "free_text",
                "question": "Why did solar drop because of policy?",
            },
        )
        assert ask_refusal.status_code == 200

        status = client.get("/api/database/status")
        assert status.status_code == 200
        sb = status.json()
        assert sb["engine"] == "sqlite"
        assert sb["db_exists"] is True
        assert sb["electricity_records_count"] == len(repo.get_dataframe())
        assert sb["saved_forecast_runs"] >= 1
        assert sb["saved_ask_queries"] >= 1
        assert len(sb["recent_forecasts"]) >= 1
        assert sb["recent_forecasts"][0]["area"] == "World"
