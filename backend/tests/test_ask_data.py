"""Tests for the deterministic Ask the Data question engine and endpoints."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings, get_settings
from app.ingestion import InMemoryEmberRepository


@pytest.fixture()
def ask_client(synthetic_settings: Settings) -> TestClient:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    app = create_app(repository=repo, settings=synthetic_settings)
    with TestClient(app) as client:
        yield client


def test_presets_and_openapi_registration(ask_client: TestClient) -> None:
    res = ask_client.get("/api/ask-data/presets")
    assert res.status_code == 200
    presets = res.json()
    assert len(presets) == 26
    assert any(p["question_type"] == "largest_source_change" for p in presets)
    deep = [p for p in presets if p.get("category") == "deep_dive_20"]
    assert [p["number"] for p in deep] == list(range(1, 21))

    spec = ask_client.get("/openapi.json")
    assert spec.status_code == 200
    assert "/api/ask-data" in spec.json()["paths"]
    assert "/api/ask-data/presets" in spec.json()["paths"]


def test_all_20_analytical_questions_synthetic(ask_client: TestClient) -> None:
    presets = ask_client.get("/api/ask-data/presets").json()
    deep = [p for p in presets if p.get("category") == "deep_dive_20"]
    assert len(deep) == 20

    for p in deep:
        qtype = p["question_type"]
        num = p["number"]
        payload = {
            "question_type": qtype,
            "area": "Alphaland" if num in (1, 4, 5, 7, 11, 12, 17, 19) else "World",
            "area_scope": p["defaults"].get("area_scope", "countries"),
            "source": p["defaults"].get("source", "Coal"),
            "start_year": 2023 if num in (1, 4, 5, 7, 11, 12, 17, 19) else 2024,
            "end_year": 2025 if num in (1, 4, 5, 7, 11, 12, 17, 19, 18) else 2024,
            "top_n": 5,
        }
        if num in (2, 3, 6, 9, 10, 14, 20):
            payload["start_year"] = 2023
            payload["end_year"] = 2024
        if num == 18:
            payload["start_year"] = 2024
            payload["end_year"] = 2025
        if num in (8, 13, 15, 16, 17, 19):
            payload["end_year"] = 2024

        res = ask_client.post("/api/ask-data", json=payload)
        assert res.status_code == 200, f"Q{num} ({qtype}) failed: {res.text}"
        body = res.json()
        assert body["question_type"] == qtype
        assert body["answer_text"]
        assert body["calculation"]
        assert body["caveats"]
        if num in (15, 20):
            assert body["status"] == "unanswerable"
            assert body["missing_data_note"]
        else:
            assert body["status"] == "answered", f"Q{num} ({qtype}) unexpected: {body}"


def test_all_six_whitelisted_question_types(ask_client: TestClient) -> None:
    # 1. Largest source change (9 fuels only; never subtotals or Net imports)
    r1 = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "largest_source_change",
            "area": "Alphaland",
            "start_year": 2023,
            "end_year": 2025,
        },
    )
    assert r1.status_code == 200
    b1 = r1.json()
    assert b1["status"] == "answered"
    assert b1["rows_used"]["role"] == "fuel"
    assert "Net imports" not in b1["rows_used"]["sources"]
    assert "Fossil" not in b1["rows_used"]["sources"]
    assert b1["supporting_rows"][0]["source"] == "Solar"
    assert b1["supporting_rows"][0]["change_twh"] == 10.0

    # 2. Share change in percentage points
    r2 = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "share_change_pp",
            "area": "Alphaland",
            "source": "Coal",
            "start_year": 2023,
            "end_year": 2025,
        },
    )
    assert r2.status_code == 200
    b2 = r2.json()
    assert b2["status"] == "answered"
    assert "percentage points" in b2["answer_text"]
    assert b2["units"]["share_change"] == "percentage points"

    # 3. Top areas metric (countries only, excludes tiny systems on share metrics)
    r3 = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "top_areas_metric",
            "area_scope": "countries",
            "source": "Demand",
            "metric": "share_of_generation_pct",
            "end_year": 2024,
            "top_n": 5,
            "include_tiny_systems": False,
        },
    )
    assert r3.status_code == 200
    b3 = r3.json()
    assert b3["status"] == "answered"
    areas = [row["area"] for row in b3["supporting_rows"]]
    assert "Tinyland" not in areas
    assert "World" not in areas

    # 4. Year-to-year comparison (includes fixed-panel summary)
    r4 = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "year_to_year_comparison",
            "area": "World",
            "start_year": 2024,
            "end_year": 2025,
        },
    )
    assert r4.status_code == 200
    b4 = r4.json()
    assert b4["status"] == "answered"
    assert b4["fixed_panel_used"] is True
    assert b4["fixed_panel_country_count"] == 1

    # 5. Intensity trend
    r5 = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "intensity_trend",
            "area": "Alphaland",
            "start_year": 2023,
            "end_year": 2025,
        },
    )
    assert r5.status_code == 200
    b5 = r5.json()
    assert b5["status"] == "answered"
    assert any("lifecycle" in c.lower() for c in b5["caveats"])

    # 6. Coverage summary
    r6 = ask_client.post(
        "/api/ask-data",
        json={"question_type": "coverage_summary", "end_year": 2025},
    )
    assert r6.status_code == 200
    b6 = r6.json()
    assert b6["status"] == "answered"
    assert b6["rows_used"]["row_count"] == 1


def test_unanswerable_refusals_and_parameter_validation(ask_client: TestClient) -> None:
    for text in (
        "Why did coal generation fall?",
        "What is electricity generation per capita in Alphaland?",
        "What were solar electricity prices in 2024?",
        "Will wind hit 50% by 2030?",
        "Completely unrelated poetry question",
    ):
        r = ask_client.post(
            "/api/ask-data",
            json={"question_type": "free_text", "free_text": text},
        )
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "unanswerable"
        assert "can't be answered from this dataset" in body["answer_text"]
        assert body["missing_data_note"]

    # Unrecognized whitelisted type -> unanswerable
    r_unk = ask_client.post(
        "/api/ask-data",
        json={"question_type": "causal_policy_attribution"},
    )
    assert r_unk.status_code == 200
    assert r_unk.json()["status"] == "unanswerable"

    # Bad area / inverted years -> HTTP 400
    r_bad_area = ask_client.post(
        "/api/ask-data",
        json={"question_type": "largest_source_change", "area": "Atlantis"},
    )
    assert r_bad_area.status_code == 400
    assert r_bad_area.json()["error_code"] == "unknown_area"

    r_inv = ask_client.post(
        "/api/ask-data",
        json={
            "question_type": "share_change_pp",
            "area": "Alphaland",
            "source": "Coal",
            "start_year": 2025,
            "end_year": 2023,
        },
    )
    assert r_inv.status_code == 400
    assert r_inv.json()["error_code"] == "invalid_year_range"


@pytest.mark.my_copy
def test_ask_data_real_dataset() -> None:
    settings = get_settings()
    if not settings.ember_csv_path.exists():
        pytest.skip(f"Local Ember CSV not found at {settings.ember_csv_path}")

    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        r_growth = client.post(
            "/api/ask-data",
            json={
                "question_type": "largest_source_change",
                "area": "World",
                "start_year": 2015,
                "end_year": 2025,
            },
        )
        assert r_growth.status_code == 200
        assert r_growth.json()["supporting_rows"][0]["source"] == "Solar"

        r_coal = client.post(
            "/api/ask-data",
            json={
                "question_type": "share_change_pp",
                "area": "World",
                "source": "Coal",
                "start_year": 2000,
                "end_year": 2025,
            },
        )
        assert r_coal.status_code == 200
        assert "38.1" in r_coal.json()["answer_text"] or "38.0" in r_coal.json()["answer_text"]

        r_cov = client.post(
            "/api/ask-data",
            json={"question_type": "coverage_summary", "end_year": 2025},
        )
        assert r_cov.status_code == 200
        assert "95 of 209" in r_cov.json()["answer_text"]
        assert "1,187.7" in r_cov.json()["answer_text"]

        # Verify all 20 energy transition analytical questions with real defaults
        presets = client.get("/api/ask-data/presets").json()
        deep = [p for p in presets if p.get("category") == "deep_dive_20"]
        assert len(deep) == 20
        for p in deep:
            payload = {"question_type": p["question_type"], **p["defaults"]}
            r = client.post("/api/ask-data", json=payload)
            assert r.status_code == 200, f"Q{p['number']} failed: {r.text}"
            body = r.json()
            if p["number"] in (15, 20):
                assert body["status"] == "unanswerable"
                assert body["missing_data_note"]
            else:
                assert body["status"] == "answered", f"Q{p['number']} body: {body}"
                assert len(body["supporting_rows"]) > 0, f"Q{p['number']} empty rows"
