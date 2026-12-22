"""Tests for live Ember Data API synchronization, dynamic 2026+ ingestion, and secret redaction."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi.testclient import TestClient

from app.api.main import create_app
from app.config import (
    FUEL_SOURCES,
    RAW_COLUMNS,
    SOURCE_DIMENSION,
    Settings,
)
from app.ingestion import (
    InMemoryEmberRepository,
    load_ember_csv,
    sanitize_error,
    sync_with_ember_api,
)
from app.validation import run_validation

_AGG_MAP: dict[str, bool] = {
    str(item["source"]): bool(item["expected_is_aggregated"]) for item in SOURCE_DIMENSION
}

_FAKE_TEST_KEY = "test-secret-placeholder-key-do-not-leak"


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def _make_area_year_rows(
    *,
    area: str,
    iso3: str,
    area_type: str,
    year: int,
    continent: str,
    ember_region: str,
    scale: float,
    g20: bool = False,
    oecd: bool = False,
    eu: bool = False,
) -> list[dict[str, str]]:
    """Build 17 internally consistent Ember rows for one area-year."""
    fuel_gen: dict[str, float] = {
        "Coal": 30.0 * scale,
        "Gas": 20.0 * scale,
        "Other fossil": 2.0 * scale,
        "Nuclear": 10.0 * scale,
        "Hydro": 15.0 * scale,
        "Wind": 10.0 * scale,
        "Solar": 8.0 * scale,
        "Bioenergy": 4.0 * scale,
        "Other renewables": 1.0 * scale,
    }
    fuel_em: dict[str, float] = {
        "Coal": 24.0 * scale,
        "Gas": 10.0 * scale,
        "Other fossil": 1.5 * scale,
        "Nuclear": 0.1 * scale,
        "Hydro": 0.3 * scale,
        "Wind": 0.15 * scale,
        "Solar": 0.35 * scale,
        "Bioenergy": 0.9 * scale,
        "Other renewables": 0.05 * scale,
    }
    fuel_cap: dict[str, float] = {
        "Coal": 8.0 * scale,
        "Gas": 6.0 * scale,
        "Other fossil": 1.0 * scale,
        "Nuclear": 2.0 * scale,
        "Hydro": 5.0 * scale,
        "Wind": 4.0 * scale,
        "Solar": 5.0 * scale,
        "Bioenergy": 1.0 * scale,
        "Other renewables": 0.3 * scale,
    }
    total_gen = sum(fuel_gen.values())
    total_em = sum(fuel_em.values())
    net_imports = 0.0 if area == "World" else 1.5 * scale
    demand = total_gen + net_imports

    fossil_gen = fuel_gen["Coal"] + fuel_gen["Gas"] + fuel_gen["Other fossil"]
    renew_gen = (
        fuel_gen["Hydro"]
        + fuel_gen["Wind"]
        + fuel_gen["Solar"]
        + fuel_gen["Bioenergy"]
        + fuel_gen["Other renewables"]
    )
    clean_gen = renew_gen + fuel_gen["Nuclear"]
    ws_gen = fuel_gen["Wind"] + fuel_gen["Solar"]
    hbo_gen = fuel_gen["Hydro"] + fuel_gen["Bioenergy"] + fuel_gen["Other renewables"]

    fossil_em = fuel_em["Coal"] + fuel_em["Gas"] + fuel_em["Other fossil"]
    renew_em = (
        fuel_em["Hydro"]
        + fuel_em["Wind"]
        + fuel_em["Solar"]
        + fuel_em["Bioenergy"]
        + fuel_em["Other renewables"]
    )
    clean_em = renew_em + fuel_em["Nuclear"]
    ws_em = fuel_em["Wind"] + fuel_em["Solar"]
    hbo_em = fuel_em["Hydro"] + fuel_em["Bioenergy"] + fuel_em["Other renewables"]

    gen_map: dict[str, float] = {
        **fuel_gen,
        "Fossil": fossil_gen,
        "Renewables": renew_gen,
        "Clean": clean_gen,
        "Wind and solar": ws_gen,
        "Hydro, bioenergy and other renewables": hbo_gen,
        "Total generation": total_gen,
        "Net imports": net_imports,
        "Demand": demand,
    }
    em_map: dict[str, float] = {
        **fuel_em,
        "Fossil": fossil_em,
        "Renewables": renew_em,
        "Clean": clean_em,
        "Wind and solar": ws_em,
        "Hydro, bioenergy and other renewables": hbo_em,
        "Total generation": total_em,
    }

    rows: list[dict[str, str]] = []
    for source, g in gen_map.items():
        em = em_map.get(source)
        is_share_row = source not in {"Net imports", "Demand"}
        share_gen = (g / total_gen * 100.0) if is_share_row else None
        share_em = (em / total_em * 100.0) if (em is not None and is_share_row) else None
        intensity = (em / g * 1000.0) if (em is not None and g > 0) else None
        cap = fuel_cap.get(source)
        rows.append(
            {
                "Area": area,
                "ISO 3 code": iso3,
                "Year": str(year),
                "Area type": area_type,
                "Electricity source": source,
                "Is aggregated source": "TRUE" if _AGG_MAP[source] else "FALSE",
                "Generation (TWh)": f"{g:.2f}",
                "Generation YoY change (TWh)": "",
                "Generation YoY change (%)": "",
                "Share of generation (%)": f"{share_gen:.2f}" if share_gen is not None else "",
                "Share of generation YoY change (% points)": "",
                "Capacity (GW)": f"{cap:.2f}" if cap is not None else "",
                "Emissions (MtCO2e)": f"{em:.2f}" if em is not None else "",
                "Emissions YoY change (MtCO2e)": "",
                "Emissions YoY change (%)": "",
                "Share of emissions (%)": f"{share_em:.2f}" if share_em is not None else "",
                "Emissions intensity (gCO2e/kWh)": (
                    f"{intensity:.2f}" if intensity is not None else ""
                ),
                "Continent": continent,
                "Ember region": ember_region,
                "EU member": "TRUE" if eu else "FALSE",
                "OECD member": "TRUE" if oecd else "FALSE",
                "G20 member": "TRUE" if g20 else "FALSE",
                "G7 member": "FALSE",
                "ASEAN member": "FALSE",
            }
        )
    return rows


def _write_baseline_csv(path: Path) -> None:
    rows: list[dict[str, str]] = []
    for yr, mult in ((2024, 1.0), (2025, 1.05)):
        rows.extend(
            _make_area_year_rows(
                area="World",
                iso3="",
                area_type="Region",
                year=yr,
                continent="",
                ember_region="",
                scale=100.0 * mult,
            )
        )
        rows.extend(
            _make_area_year_rows(
                area="United Kingdom",
                iso3="GBR",
                area_type="Country or economy",
                year=yr,
                continent="Europe",
                ember_region="Europe",
                scale=3.0 * mult,
                g20=True,
                oecd=True,
            )
        )
        rows.extend(
            _make_area_year_rows(
                area="Germany",
                iso3="DEU",
                area_type="Country or economy",
                year=yr,
                continent="Europe",
                ember_region="Europe",
                scale=5.0 * mult,
                g20=True,
                oecd=True,
                eu=True,
            )
        )
    pd.DataFrame(rows, columns=list(RAW_COLUMNS)).to_csv(path, index=False, encoding="utf-8")


def _rows_to_api_payloads(rows: list[dict[str, str]]) -> dict[str, list[dict[str, Any]]]:
    gen: list[dict[str, Any]] = []
    em: list[dict[str, Any]] = []
    ci: list[dict[str, Any]] = []
    dem: list[dict[str, Any]] = []

    for r in rows:
        is_agg_ent = r["Area type"] == "Region"
        ent_code = r["ISO 3 code"] or None
        is_agg_src = r["Is aggregated source"] == "TRUE"
        series = r["Electricity source"]
        gen.append(
            {
                "entity": r["Area"],
                "entity_code": ent_code,
                "is_aggregate_entity": is_agg_ent,
                "date": r["Year"],
                "series": series,
                "is_aggregate_series": is_agg_src,
                "generation_twh": float(r["Generation (TWh)"]),
                "share_of_generation_pct": (
                    float(r["Share of generation (%)"]) if r["Share of generation (%)"] else None
                ),
            }
        )
        if r["Emissions (MtCO2e)"]:
            em.append(
                {
                    "entity": r["Area"],
                    "entity_code": ent_code,
                    "is_aggregate_entity": is_agg_ent,
                    "date": r["Year"],
                    "series": series,
                    "is_aggregate_series": is_agg_src,
                    "emissions_mtco2": float(r["Emissions (MtCO2e)"]),
                    "share_of_emissions_pct": (
                        float(r["Share of emissions (%)"]) if r["Share of emissions (%)"] else None
                    ),
                }
            )
        if series == "Total generation":
            ci.append(
                {
                    "entity": r["Area"],
                    "entity_code": ent_code,
                    "is_aggregate_entity": is_agg_ent,
                    "date": r["Year"],
                    "emissions_intensity_gco2_per_kwh": float(r["Emissions intensity (gCO2e/kWh)"]),
                }
            )
        if series == "Demand":
            dem.append(
                {
                    "entity": r["Area"],
                    "entity_code": ent_code,
                    "is_aggregate_entity": is_agg_ent,
                    "date": r["Year"],
                    "demand_twh": float(r["Generation (TWh)"]),
                    "demand_kwh_per_capita": 4000.0,
                }
            )
    return {"gen": gen, "em": em, "ci": ci, "dem": dem}


class _FakeEmberClient:
    """In-memory mock Ember Data API client."""

    def __init__(
        self,
        *,
        years: list[int],
        payloads_by_year: dict[int, dict[str, list[dict[str, Any]]]],
        cap_months: list[str] | None = None,
        cap_by_month: dict[str, list[dict[str, Any]]] | None = None,
        error: Exception | None = None,
    ) -> None:
        self._years = years
        self._payloads = payloads_by_year
        self._cap_months = cap_months or []
        self._cap_by_month = cap_by_month or {}
        self._error = error

    def get_available_generation_years(self) -> list[int]:
        if self._error is not None:
            raise self._error
        return list(self._years)

    def get_available_capacity_months(self) -> list[str]:
        return list(self._cap_months)

    def get_yearly_generation(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        return list(self._payloads.get(start_year, {}).get("gen", []))

    def get_yearly_emissions(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        return list(self._payloads.get(start_year, {}).get("em", []))

    def get_yearly_carbon_intensity(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        return list(self._payloads.get(start_year, {}).get("ci", []))

    def get_yearly_demand(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        return list(self._payloads.get(start_year, {}).get("dem", []))

    def get_monthly_capacity_snapshot(self, year_month: str) -> list[dict[str, Any]]:
        return list(self._cap_by_month.get(year_month, []))


def _make_settings(
    tmp_path: Path, csv_path: Path, *, api_key: str | None = _FAKE_TEST_KEY
) -> Settings:
    return Settings(
        ember_csv_path=csv_path,
        ember_download_date="2026-12-21",
        cache_dir=tmp_path / "cache",
        report_dir=tmp_path / "reports",
        live_sync_dir=tmp_path / "live_sync",
        ember_api_key=api_key,
        auto_sync_enabled=False,
        auto_detect_years=True,
        use_live_synced_csv=True,
        latest_reported_year=2024,
        provisional_year=2025,
    )


def test_sync_ingests_future_2026_year_and_advances_api_years(tmp_path: Path) -> None:
    """When Ember publishes 2026, sync merges it cleanly and API views advance automatically."""
    base_csv = tmp_path / "release_generation_yearly_global.csv"
    _write_baseline_csv(base_csv)
    base_hash_before = _sha256(base_csv)

    settings = _make_settings(tmp_path, base_csv)
    repo = InMemoryEmberRepository(settings=settings, use_cache=True)
    assert repo.get_effective_settings().provisional_year == 2025
    assert int(repo.get_dataframe()["year"].max()) == 2025

    rows_2026 = (
        _make_area_year_rows(
            area="World",
            iso3="",
            area_type="Region",
            year=2026,
            continent="",
            ember_region="",
            scale=112.0,
        )
        + _make_area_year_rows(
            area="United Kingdom",
            iso3="GBR",
            area_type="Country or economy",
            year=2026,
            continent="Europe",
            ember_region="Europe",
            scale=3.4,
            g20=True,
            oecd=True,
        )
        + _make_area_year_rows(
            area="Germany",
            iso3="DEU",
            area_type="Country or economy",
            year=2026,
            continent="Europe",
            ember_region="Europe",
            scale=5.6,
            g20=True,
            oecd=True,
            eu=True,
        )
    )
    cap_2026_12 = [
        {"entity": "World", "series": "Solar", "capacity_gw": 3200.0},
        {"entity": "World", "series": "Onshore wind", "capacity_gw": 1200.0},
        {"entity": "World", "series": "Offshore wind", "capacity_gw": 150.0},
    ]
    fake_client = _FakeEmberClient(
        years=[2024, 2025, 2026],
        payloads_by_year={2026: _rows_to_api_payloads(rows_2026)},
        cap_months=["2026-11-01T00:00:00", "2026-12-01T00:00:00"],
        cap_by_month={"2026-12": cap_2026_12},
    )

    status = sync_with_ember_api(settings, client=fake_client)
    assert status.status == "synced"
    assert status.local_year_max == 2026
    assert status.api_latest_year == 2026
    assert 2026 in status.synced_years
    assert status.rows_added == 51  # 3 areas * 17 sources
    assert status.using_synced_dataset is True

    # Baseline CSV MUST remain byte-for-byte untouched
    assert _sha256(base_csv) == base_hash_before

    # Synced overlay passes strict loader + validation checks
    synced_csv = settings.live_sync_dir / "ember_synced_global.csv"
    assert synced_csv.exists()
    ds = load_ember_csv(synced_csv, settings=settings)
    eff_settings = settings.model_copy(
        update={"provisional_year": 2026, "latest_reported_year": 2025}
    )
    report = run_validation(ds, eff_settings)
    assert report.all_reconciliations_passed is True

    # Verify Wind capacity summed Onshore + Offshore and YoY delta computed vs 2025
    world_2026 = ds.df.loc[(ds.df["area"] == "World") & (ds.df["year"] == 2026)]
    wind_2026 = world_2026.loc[world_2026["electricity_source"] == "Wind"].iloc[0]
    assert abs(float(wind_2026["capacity_gw"]) - 1350.0) < 0.01
    assert abs(float(wind_2026["generation_yoy_twh"]) - 70.0) < 0.05  # (112-105)*10
    assert bool(wind_2026["flag_provisional_year_derived"]) is True

    # Hot-reload repository & verify FastAPI endpoints immediately serve 2026
    repo.reload()
    assert repo.is_using_synced_dataset() is True
    assert repo.get_effective_settings().provisional_year == 2026
    assert repo.get_effective_settings().latest_reported_year == 2025

    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        filters_res = client.get("/api/filters")
        assert filters_res.status_code == 200
        filters_body = filters_res.json()
        assert 2026 in filters_body["years"]
        assert filters_body["provisional_year"] == 2026
        assert filters_body["latest_reported_year"] == 2025

        meta_res = client.get("/api/metadata")
        assert meta_res.status_code == 200
        assert meta_res.json()["provisional_year"] == 2026

        ov_res = client.get("/api/overview", params={"area": "World"})
        assert ov_res.status_code == 200
        assert ov_res.json()["year"] == 2026

        sync_res = client.get("/api/sync/status")
        assert sync_res.status_code == 200
        assert sync_res.json()["local_year_max"] == 2026
        assert _FAKE_TEST_KEY not in sync_res.text


def test_sync_merges_new_country_in_provisional_year_non_destructively(tmp_path: Path) -> None:
    """Adding a brand-new country in 2025 preserves all existing baseline rows."""
    base_csv = tmp_path / "release_generation_yearly_global.csv"
    _write_baseline_csv(base_csv)
    settings = _make_settings(tmp_path, base_csv)

    france_2025 = _make_area_year_rows(
        area="France",
        iso3="FRA",
        area_type="Country or economy",
        year=2025,
        continent="Europe",
        ember_region="Europe",
        scale=4.5,
        g20=True,
        oecd=True,
        eu=True,
    )
    fake_client = _FakeEmberClient(
        years=[2024, 2025],
        payloads_by_year={2025: _rows_to_api_payloads(france_2025)},
    )
    status = sync_with_ember_api(settings, client=fake_client)
    assert status.status == "synced"
    assert status.rows_added == len(FUEL_SOURCES) + 8  # 17 sources for France

    repo = InMemoryEmberRepository(settings=settings, use_cache=False)
    areas_2025 = set(repo.get_dataframe().loc[repo.get_dataframe()["year"] == 2025, "area"])
    assert {"World", "United Kingdom", "Germany", "France"}.issubset(areas_2025)


def test_secret_redaction_and_offline_error_handling(tmp_path: Path) -> None:
    """API key never leaks in repr, sync_state.json, API responses, or error strings."""
    base_csv = tmp_path / "release_generation_yearly_global.csv"
    _write_baseline_csv(base_csv)
    settings = _make_settings(tmp_path, base_csv, api_key=_FAKE_TEST_KEY)

    assert _FAKE_TEST_KEY not in repr(settings)
    assert _FAKE_TEST_KEY not in sanitize_error(
        f"GET https://api.ember-energy.org/v1/options?api_key={_FAKE_TEST_KEY}&foo=1 failed"
    )

    failing_client = _FakeEmberClient(
        years=[],
        payloads_by_year={},
        error=RuntimeError(
            f"HTTP 503 for https://api.ember-energy.org/v1/options?api_key={_FAKE_TEST_KEY}"
        ),
    )
    status = sync_with_ember_api(settings, client=failing_client)
    assert status.status == "error"
    assert status.last_error is not None
    assert "api_key=***" in status.last_error
    assert _FAKE_TEST_KEY not in status.last_error

    state_file = settings.live_sync_dir / "sync_state.json"
    raw_state = state_file.read_text(encoding="utf-8")
    assert _FAKE_TEST_KEY not in raw_state
    parsed_state = json.loads(raw_state)
    assert "api_key" not in parsed_state

    # App still serves baseline CSV cleanly even after a failed sync
    repo = InMemoryEmberRepository(settings=settings, use_cache=False)
    app = create_app(repository=repo, settings=settings)
    with TestClient(app) as client:
        res = client.get("/api/sync/status")
        assert res.status_code == 200
        assert res.json()["status"] == "error"
        assert _FAKE_TEST_KEY not in res.text
        assert client.get("/api/health").status_code == 200


def test_sync_preserves_higher_precision_csv_when_api_only_rounds(tmp_path: Path) -> None:
    """2-decimal JSON API values matching 3-decimal CSV values must not trigger overwrites."""
    base_csv = tmp_path / "release_generation_yearly_global.csv"
    _write_baseline_csv(base_csv)

    # Inject a 3-decimal CSV value matching the real World 2025 precision quirk
    df = pd.read_csv(base_csv, dtype=str, keep_default_na=False)
    mask = (
        (df["Area"] == "World")
        & (df["Year"] == "2025")
        & (df["Electricity source"] == "Total generation")
    )
    df.loc[mask, "Generation (TWh)"] = "31984.537"
    df.to_csv(base_csv, index=False, encoding="utf-8")

    rows_2025 = df.loc[df["Year"] == "2025"].to_dict(orient="records")
    payloads_2025 = _rows_to_api_payloads(rows_2025)
    for item in payloads_2025["gen"]:
        if item["entity"] == "World" and item["series"] == "Total generation":
            item["generation_twh"] = 31984.54  # API 2-decimal rounded value

    settings = _make_settings(tmp_path, base_csv)
    fake_client = _FakeEmberClient(
        years=[2024, 2025],
        payloads_by_year={2025: payloads_2025},
    )
    status = sync_with_ember_api(settings, client=fake_client)
    assert status.status == "up_to_date"
    assert status.rows_added == 0
    assert status.rows_updated == 0

    repo = InMemoryEmberRepository(settings=settings, use_cache=False)
    w_tot = repo.get_dataframe().loc[
        (repo.get_dataframe()["area"] == "World")
        & (repo.get_dataframe()["year"] == 2025)
        & (repo.get_dataframe()["electricity_source"] == "Total generation"),
        "generation_twh",
    ].iloc[0]
    assert abs(float(w_tot) - 31984.537) < 0.0001
