"""FastAPI endpoint tests (synthetic fixture) and real-data my_copy smoke tests."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings, get_settings
from app.ingestion import InMemoryEmberRepository


@pytest.fixture()
def api_client(synthetic_settings: Settings) -> TestClient:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    app = create_app(repository=repo, settings=synthetic_settings)
    with TestClient(app) as client:
        yield client


def test_root_returns_helpful_links(api_client: TestClient) -> None:
    resp = api_client.get("/")
    assert resp.status_code == 200
    body = resp.json()
    assert body["service"] == "Ember Electricity Transition Explorer API"
    assert body["status"] == "ok"
    assert body["docs"] == "/docs"
    assert body["health"] == "/api/health"
    assert body["frontend_dev_url"] == "http://localhost:5173"


def test_cors_allows_vercel_frontend_origin(api_client: TestClient) -> None:
    origin = "https://ember-electricity-transition-explorer.vercel.app"
    resp = api_client.options(
        "/api/overview",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "GET",
        },
    )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == origin


def test_metadata_health_filters_and_openapi(api_client: TestClient) -> None:
    health = api_client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"
    assert health.json()["dataset_loaded"] is True

    meta = api_client.get("/api/metadata")
    assert meta.status_code == 200
    body = meta.json()
    assert body["license"] == "CC BY 4.0"
    assert len(body["source_dimension"]) == 17
    assert len(body["kpi_row_mapping"]) >= 6

    filters = api_client.get("/api/filters")
    assert filters.status_code == 200
    fbody = filters.json()
    assert all(c["area_type"] == "Country or economy" for c in fbody["countries"])
    assert all(r["area_type"] == "Region" for r in fbody["regions"])
    assert all("current membership" in m["label"].lower() for m in fbody["membership_flags"])

    spec = api_client.get("/openapi.json")
    assert spec.status_code == 200
    paths = spec.json()["paths"]
    for expected in (
        "/api/health",
        "/api/metadata",
        "/api/filters",
        "/api/overview",
        "/api/timeseries",
        "/api/rankings",
        "/api/capacity",
        "/api/data-quality",
    ):
        assert expected in paths


def test_overview_timeseries_rankings_capacity_and_quality(api_client: TestClient) -> None:
    ov = api_client.get("/api/overview", params={"area": "World", "year": 2025})
    assert ov.status_code == 200
    ov_data = ov.json()
    assert "coverage" in ov_data and "units" in ov_data
    assert ov_data["coverage"]["includes_provisional_year"] is True

    ts_fuels = api_client.get(
        "/api/timeseries",
        params={"mode": "mix_fuels", "areas": "Alphaland", "start_year": 2023, "end_year": 2025},
    )
    assert ts_fuels.status_code == 200
    assert ts_fuels.json()["stackable"] is True
    assert len(ts_fuels.json()["sources"]) == 9

    ts_fc = api_client.get(
        "/api/timeseries",
        params={"mode": "mix_fossil_clean", "areas": "Alphaland", "start_year": 2023},
    )
    assert ts_fc.status_code == 200
    assert ts_fc.json()["sources"] == ["Fossil", "Clean"]

    ts_em = api_client.get(
        "/api/timeseries",
        params={"mode": "emissions", "areas": "Alphaland", "start_year": 2023},
    )
    assert ts_em.status_code == 200
    assert "emissions_mtco2e" in ts_em.json()["units"]

    ts_cmp = api_client.get(
        "/api/timeseries",
        params={"mode": "compare_areas", "areas": "Alphaland,Tinyland", "start_year": 2023},
    )
    assert ts_cmp.status_code == 200
    assert ts_cmp.json()["coverage"]["differing_last_years_warning"] is not None

    rk = api_client.get(
        "/api/rankings",
        params={"year": 2024, "area_scope": "countries", "limit": 2, "offset": 0},
    )
    assert rk.status_code == 200
    rk_data = rk.json()
    assert rk_data["pagination"]["returned_count"] == 2
    assert rk_data["group_summary"] is not None
    assert isinstance(rk_data["items"][0]["yearly_trend"], list)

    cap = api_client.get(
        "/api/capacity",
        params={"area": "Alphaland", "start_year": 2023, "end_year": 2024},
    )
    assert cap.status_code == 200
    assert cap.json()["anomaly_counts"]["impossible_cf_rows"] >= 1

    dq = api_client.get("/api/data-quality")
    assert dq.status_code == 200
    assert len(dq.json()["validation"]["issues_register"]) == 20

    ext = api_client.get(
        "/api/data-quality/extract",
        params={"area_scope": "countries", "year": 2024},
    )
    assert ext.status_code == 200
    assert "text/csv" in ext.headers["content-type"]
    assert "row_type" in ext.text.splitlines()[0]


def test_api_refusals_return_structured_4xx(api_client: TestClient) -> None:
    # Unknown area
    r = api_client.get("/api/overview", params={"area": "Atlantis"})
    assert r.status_code == 400
    assert r.json()["error_code"] == "unknown_area"
    assert r.json()["allowed_values"]

    # Unknown source
    r = api_client.get("/api/rankings", params={"source": "Fusion"})
    assert r.status_code == 400
    assert r.json()["error_code"] == "unknown_source"

    # Unknown metric
    r = api_client.get("/api/rankings", params={"metric": "made_up_metric"})
    assert r.status_code == 400
    assert r.json()["error_code"] == "unknown_metric"

    # Out-of-range year
    r = api_client.get("/api/rankings", params={"year": 1950})
    assert r.status_code == 400
    assert r.json()["error_code"] == "invalid_year"

    # Mixing country and region
    r = api_client.get(
        "/api/timeseries",
        params={"mode": "compare_areas", "areas": "Alphaland,World", "start_year": 2024},
    )
    assert r.status_code == 400
    assert r.json()["error_code"] == "mixed_area_types"

    # Overlapping stacked sources
    r = api_client.get(
        "/api/timeseries",
        params={
            "mode": "sources",
            "areas": "Alphaland",
            "sources": "Coal,Fossil",
            "start_year": 2023,
            "stacked": "true",
        },
    )
    assert r.status_code == 400
    assert r.json()["error_code"] == "non_stackable_sources"

    # Stacked Net imports refused
    r = api_client.get(
        "/api/timeseries",
        params={
            "mode": "sources",
            "areas": "Alphaland",
            "sources": "Coal,Net imports",
            "start_year": 2023,
            "stacked": "true",
        },
    )
    assert r.status_code == 400
    assert r.json()["error_code"] == "non_stackable_sources"

    # Region scope combined with country-only filter
    r = api_client.get(
        "/api/rankings",
        params={"area_scope": "regions", "continent": "Europe"},
    )
    assert r.status_code == 400
    assert r.json()["error_code"] == "invalid_region_filter"

    # Capacity request for Net imports refused
    r = api_client.get("/api/capacity", params={"area": "Alphaland", "sources": "Net imports"})
    assert r.status_code == 400
    assert r.json()["error_code"] == "source_has_no_capacity"

    # Pagination bounds validation -> structured 422
    r = api_client.get("/api/rankings", params={"limit": 1000})
    assert r.status_code == 422
    assert r.json()["error_code"] == "invalid_request_parameters"

    r = api_client.get("/api/rankings", params={"offset": -1})
    assert r.status_code == 422
    assert r.json()["error_code"] == "invalid_request_parameters"


@pytest.mark.my_copy
def test_api_smoke_real_dataset() -> None:
    settings = get_settings()
    if not settings.ember_csv_path.exists():
        pytest.skip(f"Local Ember CSV not found at {settings.ember_csv_path}")

    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        world = client.get("/api/overview", params={"area": "World", "year": 2025})
        assert world.status_code == 200
        wb = world.json()
        assert abs(wb["kpis"]["total_generation_twh"] - 31984.537) < 0.001
        assert wb["coverage"]["includes_provisional_year"] is True
        assert wb["fixed_panel_summary"]["country_count"] == 95

        uk = client.get("/api/overview", params={"area": "United Kingdom", "year": 2025})
        assert uk.status_code == 200
        ukb = uk.json()
        assert abs(ukb["kpis"]["clean_share_pct"] - 64.2) < 0.1
        assert abs(ukb["kpis"]["coal_share_pct"] - 0.1) < 0.1
        assert abs(ukb["kpis"]["net_imports_twh"] - 17.9) < 0.1

        rk = client.get(
            "/api/rankings",
            params={"year": 2025, "area_scope": "countries", "limit": 5},
        )
        assert rk.status_code == 200
        rkb = rk.json()
        assert rkb["pagination"]["total_count"] == 95
        assert all(item["area_type"] == "Country or economy" for item in rkb["items"])
