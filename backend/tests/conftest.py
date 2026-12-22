"""Shared synthetic CSV fixtures for fast, deterministic Phase 1 tests."""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any

import pytest

from app.config import (
    FUEL_SOURCES,
    RAW_COLUMNS,
    Settings,
)


def _blank_row(
    *,
    area: str,
    iso3: str,
    year: int,
    area_type: str,
    source: str,
    is_agg: str,
    gen: float | None = 0.0,
    gen_yoy_twh: float | None = None,
    gen_yoy_pct: float | None = None,
    share_gen: float | None = None,
    share_gen_yoy_pp: float | None = None,
    cap: float | str | None = None,
    em: float | None = None,
    em_yoy_mt: float | None = None,
    em_yoy_pct: float | None = None,
    share_em: float | None = None,
    intensity: float | None = None,
    continent: str = "",
    ember_region: str = "",
    eu: str = "FALSE",
    oecd: str = "FALSE",
    g20: str = "FALSE",
    g7: str = "FALSE",
    asean: str = "FALSE",
) -> dict[str, Any]:
    def fmt(val: Any) -> str:
        if val is None:
            return ""
        return str(val)

    return {
        "Area": area,
        "ISO 3 code": iso3,
        "Year": str(year),
        "Area type": area_type,
        "Electricity source": source,
        "Is aggregated source": is_agg,
        "Generation (TWh)": fmt(gen),
        "Generation YoY change (TWh)": fmt(gen_yoy_twh),
        "Generation YoY change (%)": fmt(gen_yoy_pct),
        "Share of generation (%)": fmt(share_gen),
        "Share of generation YoY change (% points)": fmt(share_gen_yoy_pp),
        "Capacity (GW)": fmt(cap),
        "Emissions (MtCO2e)": fmt(em),
        "Emissions YoY change (MtCO2e)": fmt(em_yoy_mt),
        "Emissions YoY change (%)": fmt(em_yoy_pct),
        "Share of emissions (%)": fmt(share_em),
        "Emissions intensity (gCO2e/kWh)": fmt(intensity),
        "Continent": continent,
        "Ember region": ember_region,
        "EU member": eu,
        "OECD member": oecd,
        "G20 member": g20,
        "G7 member": g7,
        "ASEAN member": asean,
    }


def _emit_full_area_year(
    rows: list[dict[str, Any]],
    *,
    area: str,
    iso3: str,
    year: int,
    area_type: str,
    fuels: dict[str, float],
    caps: dict[str, float | str | None] | None = None,
    net_imports: float = 0.0,
    prev_total: float | None = None,
    prev_net_imports: float | None = None,
    continent: str = "",
    ember_region: str = "",
    g20: str = "FALSE",
    eu: str = "FALSE",
) -> None:
    caps = caps or {}
    total = sum(fuels.get(f, 0.0) for f in FUEL_SOURCES)
    fossil = fuels.get("Coal", 0.0) + fuels.get("Gas", 0.0) + fuels.get("Other fossil", 0.0)
    renew = sum(
        fuels.get(f, 0.0)
        for f in ("Hydro", "Wind", "Solar", "Bioenergy", "Other renewables")
    )
    clean = renew + fuels.get("Nuclear", 0.0)
    ws = fuels.get("Wind", 0.0) + fuels.get("Solar", 0.0)
    hbo = fuels.get("Hydro", 0.0) + fuels.get("Bioenergy", 0.0) + fuels.get("Other renewables", 0.0)
    demand = total + net_imports

    # Simple synthetic emissions factors
    ef = {
        "Coal": 0.9,
        "Gas": 0.45,
        "Other fossil": 0.7,
        "Nuclear": 0.01,
        "Hydro": 0.02,
        "Wind": 0.01,
        "Solar": 0.04,
        "Bioenergy": 0.23,
        "Other renewables": 0.03,
    }
    total_em = sum(fuels.get(f, 0.0) * ef[f] for f in FUEL_SOURCES)

    for f in FUEL_SOURCES:
        g = fuels.get(f, 0.0)
        em = g * ef[f]
        rows.append(
            _blank_row(
                area=area,
                iso3=iso3,
                year=year,
                area_type=area_type,
                source=f,
                is_agg="FALSE",
                gen=round(g, 3),
                share_gen=round(g / total * 100, 3) if total > 0 else None,
                cap=caps.get(f, None),
                em=round(em, 3),
                share_em=round(em / total_em * 100, 3) if total_em > 0 else None,
                intensity=round(em / g * 1000, 3) if g > 0 else None,
                continent=continent,
                ember_region=ember_region,
                g20=g20,
                eu=eu,
            )
        )

    subtotals = [
        ("Fossil", fossil),
        ("Clean", clean),
        ("Renewables", renew),
        ("Wind and solar", ws),
        ("Hydro, bioenergy and other renewables", hbo),
    ]
    for name, val in subtotals:
        rows.append(
            _blank_row(
                area=area,
                iso3=iso3,
                year=year,
                area_type=area_type,
                source=name,
                is_agg="TRUE",
                gen=round(val, 3),
                share_gen=round(val / total * 100, 3) if total > 0 else None,
                cap=None,
                em=None,
                continent=continent,
                ember_region=ember_region,
                g20=g20,
                eu=eu,
            )
        )

    tot_yoy_twh = round(total - prev_total, 3) if prev_total is not None else None
    tot_yoy_pct = (
        round((total - prev_total) / prev_total * 100, 3)
        if (prev_total is not None and prev_total > 0)
        else None
    )
    rows.append(
        _blank_row(
            area=area,
            iso3=iso3,
            year=year,
            area_type=area_type,
            source="Total generation",
            is_agg="TRUE",
            gen=round(total, 3),
            gen_yoy_twh=tot_yoy_twh,
            gen_yoy_pct=tot_yoy_pct,
            share_gen=100.0 if total > 0 else None,
            cap=caps.get("Total generation", None),
            em=round(total_em, 3),
            share_em=100.0 if total_em > 0 else None,
            intensity=round(total_em / total * 1000, 3) if total > 0 else None,
            continent=continent,
            ember_region=ember_region,
            g20=g20,
            eu=eu,
        )
    )

    ni_yoy_twh = round(net_imports - prev_net_imports, 3) if prev_net_imports is not None else None
    ni_yoy_pct = (
        round((net_imports - prev_net_imports) / prev_net_imports * 100, 3)
        if (prev_net_imports is not None and prev_net_imports != 0)
        else None
    )
    rows.append(
        _blank_row(
            area=area,
            iso3=iso3,
            year=year,
            area_type=area_type,
            source="Net imports",
            is_agg="FALSE",  # Mirrors Ember's real flag trap!
            gen=round(net_imports, 3),
            gen_yoy_twh=ni_yoy_twh,
            gen_yoy_pct=ni_yoy_pct,
            share_gen=round(net_imports / total * 100, 3) if total > 0 else None,
            cap=None,
            em=None,
            continent=continent,
            ember_region=ember_region,
            g20=g20,
            eu=eu,
        )
    )

    rows.append(
        _blank_row(
            area=area,
            iso3=iso3,
            year=year,
            area_type=area_type,
            source="Demand",
            is_agg="TRUE",
            gen=round(demand, 3),
            share_gen=round(demand / total * 100, 3) if total > 0 else None,
            cap=None,
            em=None,
            continent=continent,
            ember_region=ember_region,
            g20=g20,
            eu=eu,
        )
    )


def write_rows_to_csv(
    path: Path,
    rows: list[dict[str, Any]],
    columns: tuple[str, ...] = RAW_COLUMNS,
) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(columns))
        writer.writeheader()
        writer.writerows(rows)
    return path


@pytest.fixture()
def synthetic_csv_path(tmp_path: Path) -> Path:
    """Create a small, rich synthetic CSV covering all analytical edge cases."""
    rows: list[dict[str, Any]] = []

    # Country A: Alphaland — has a series break between 1989 (gas only) and 1990 (multi-fuel),
    # plus FP noise in capacity, impossible CF in 2024 Bioenergy, zero-cap gen in Other fossil,
    # negative net imports (exporter) in 2024->2025, and capacity falling while gen rises.
    _emit_full_area_year(
        rows,
        area="Alphaland",
        iso3="ALP",
        year=1989,
        area_type="Country or economy",
        fuels={"Gas": 10.0},
        net_imports=0.0,
        continent="Europe",
        ember_region="Europe",
        g20="TRUE",
        eu="TRUE",
    )
    _emit_full_area_year(
        rows,
        area="Alphaland",
        iso3="ALP",
        year=1990,
        area_type="Country or economy",
        fuels={"Coal": 60.0, "Gas": 20.0, "Hydro": 20.0},
        prev_total=10.0,
        prev_net_imports=0.0,
        continent="Europe",
        ember_region="Europe",
        g20="TRUE",
        eu="TRUE",
    )
    _emit_full_area_year(
        rows,
        area="Alphaland",
        iso3="ALP",
        year=2023,
        area_type="Country or economy",
        fuels={
            "Coal": 40.0,
            "Gas": 30.0,
            "Other fossil": 5.0,
            "Nuclear": 10.0,
            "Hydro": 15.0,
            "Wind": 20.0,
            "Solar": 10.0,
            "Bioenergy": 2.0,
            "Other renewables": 1.0,
        },
        caps={
            "Coal": "10.000000000000002",  # FP noise
            "Gas": 8.0,
            "Other fossil": 0.0,  # Gen > 0.05 with cap == 0
            "Bioenergy": 0.5,
            "Total generation": 40.0,
        },
        net_imports=-2.0,
        continent="Europe",
        ember_region="Europe",
        g20="TRUE",
        eu="TRUE",
    )
    _emit_full_area_year(
        rows,
        area="Alphaland",
        iso3="ALP",
        year=2024,
        area_type="Country or economy",
        fuels={
            "Coal": 35.0,
            "Gas": 32.0,
            "Other fossil": 5.0,
            "Nuclear": 10.0,
            "Hydro": 15.0,
            "Wind": 25.0,
            "Solar": 15.0,
            "Bioenergy": 5.0,  # CF = 5 / (0.2 * 8.76) = 2.85 > 1.0, cap fell from 0.5 to 0.2
            "Other renewables": 1.0,
        },
        caps={
            "Coal": 9.5,
            "Gas": 8.5,
            "Other fossil": 0.0,
            "Bioenergy": 0.2,
            "Total generation": 42.0,
        },
        net_imports=1.0,
        prev_total=133.0,
        prev_net_imports=-2.0,
        continent="Europe",
        ember_region="Europe",
        g20="TRUE",
        eu="TRUE",
    )
    _emit_full_area_year(
        rows,
        area="Alphaland",
        iso3="ALP",
        year=2025,
        area_type="Country or economy",
        fuels={
            "Coal": 30.0,
            "Gas": 32.0,
            "Other fossil": 4.0,
            "Nuclear": 10.0,
            "Hydro": 16.0,
            "Wind": 28.0,
            "Solar": 20.0,
            "Bioenergy": 5.0,
            "Other renewables": 1.0,
        },
        caps={
            "Coal": 9.0,
            "Gas": 8.5,
            "Other fossil": 0.0,
            "Bioenergy": 0.2,
            "Total generation": None,
        },
        net_imports=-3.0,
        prev_total=143.0,
        prev_net_imports=1.0,
        continent="Europe",
        ember_region="Europe",
        g20="TRUE",
        eu="TRUE",
    )

    # Country B: Tinyland — tiny system (< 1 TWh), stops at 2024 (missing in 2025)
    _emit_full_area_year(
        rows,
        area="Tinyland",
        iso3="TIN",
        year=2024,
        area_type="Country or economy",
        fuels={"Other fossil": 0.03, "Solar": 0.01},
        caps={"Other fossil": 0.02, "Solar": 0.01},
        net_imports=2.0,  # Demand share >> 100%
        continent="Asia",
        ember_region="Middle East",
    )

    # Country C: Earlyland — stops in 2022
    _emit_full_area_year(
        rows,
        area="Earlyland",
        iso3="ERL",
        year=2022,
        area_type="Country or economy",
        fuels={"Gas": 20.0, "Hydro": 10.0},
        caps={"Gas": 5.0, "Hydro": 3.0},
        continent="Europe",
        ember_region="Europe",
    )

    # Region: World (2024 and 2025) — larger than Alphaland in 2025 to create gap
    _emit_full_area_year(
        rows,
        area="World",
        iso3="",
        year=2024,
        area_type="Region",
        fuels={
            "Coal": 35.0,
            "Gas": 32.0,
            "Other fossil": 5.03,
            "Nuclear": 10.0,
            "Hydro": 15.0,
            "Wind": 25.0,
            "Solar": 15.01,
            "Bioenergy": 5.0,
            "Other renewables": 1.0,
        },
        net_imports=0.0,
    )
    _emit_full_area_year(
        rows,
        area="World",
        iso3="",
        year=2025,
        area_type="Region",
        fuels={
            "Coal": 40.0,
            "Gas": 35.0,
            "Other fossil": 5.0,
            "Nuclear": 10.0,
            "Hydro": 16.0,
            "Wind": 28.0,
            "Solar": 20.0,
            "Bioenergy": 5.0,
            "Other renewables": 1.0,
        },
        net_imports=0.0,
        prev_total=143.04,
        prev_net_imports=0.0,
    )

    # Region: G20 (2024) — intentionally differs from flagged country sum
    _emit_full_area_year(
        rows,
        area="G20",
        iso3="",
        year=2024,
        area_type="Region",
        fuels={"Coal": 50.0, "Gas": 50.0, "Wind": 50.0},
        net_imports=0.0,
    )

    return write_rows_to_csv(tmp_path / "synthetic_ember.csv", rows)


@pytest.fixture()
def synthetic_settings(synthetic_csv_path: Path, tmp_path: Path) -> Settings:
    return Settings(
        ember_csv_path=synthetic_csv_path,
        ember_download_date="2026-12-21",
        cache_dir=tmp_path / "cache",
        report_dir=tmp_path / "reports",
        latest_reported_year=2024,
        provisional_year=2025,
    )
