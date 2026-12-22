"""Tests for the interactive 20-problem diagnostic endpoint GET /api/data-quality/issues/{n}."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.config import Settings, get_settings
from app.ingestion import InMemoryEmberRepository


def test_all_20_issue_diagnostics_synthetic(synthetic_settings: Settings) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    app = create_app(repository=repo, settings=synthetic_settings)
    with TestClient(app) as client:
        for num in range(1, 21):
            r = client.get(f"/api/data-quality/issues/{num}")
            assert r.status_code == 200, f"Issue #{num} failed: {r.text}"
            body = r.json()
            assert body["issue"]["number"] == num
            assert body["what_happens"]
            assert body["why_it_matters"]
            assert body["solution_implemented"]
            assert body["chart"]["title"]
            assert body["chart"]["story"]["measures"]
            assert body["chart"]["story"]["solves"]
            assert isinstance(body["table_columns"], list) and len(body["table_columns"]) >= 2
            assert isinstance(body["table_rows"], list)

        # Out-of-range issue numbers -> structured 400
        for bad in (0, 21):
            r = client.get(f"/api/data-quality/issues/{bad}")
            assert r.status_code == 400
            assert r.json()["error_code"] == "invalid_issue_number"


@pytest.mark.my_copy
def test_all_20_issue_diagnostics_real_dataset() -> None:
    settings = get_settings()
    if not settings.ember_csv_path.exists():
        pytest.skip(f"Local Ember CSV not found at {settings.ember_csv_path}")

    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        for num in range(1, 21):
            r = client.get(f"/api/data-quality/issues/{num}")
            assert r.status_code == 200, f"Real CSV issue #{num} failed: {r.text}"
            body = r.json()
            assert len(body["chart"]["data"]) >= 1, f"Empty chart data for issue #{num}"
            assert len(body["table_rows"]) >= 1, f"Empty table rows for issue #{num}"
