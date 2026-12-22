"""Unit tests for Phase 2 analytical services and hard analytical rules."""

from __future__ import annotations

import pandas as pd
import pytest

from app.config import Settings
from app.ingestion import InMemoryEmberRepository
from app.services import (
    ApiValidationError,
    get_capacity,
    get_overview,
    get_rankings,
)
from app.services.analytics_utils import (
    compute_fixed_panel_comparison,
    compute_group_intensity,
    validate_stackable_sources,
)


def test_group_intensity_uses_sum_over_sum_not_mean() -> None:
    df = pd.DataFrame(
        {
            "generation_twh": [100.0, 1.0],
            "emissions_mtco2e": [50.0, 0.1],
            "emissions_intensity_gco2e_per_kwh": [500.0, 100.0],
        }
    )
    weighted = compute_group_intensity(df)
    simple_mean = float(df["emissions_intensity_gco2e_per_kwh"].mean())

    assert weighted is not None
    # (50.1 / 101.0) * 1000 = 496.0396 gCO2e/kWh (distinct from simple mean 300.0)
    assert abs(weighted - (50.1 / 101.0 * 1000.0)) < 1e-6
    assert abs(weighted - simple_mean) > 100.0


def test_fixed_panel_comparison_uses_shared_countries_only(
    synthetic_settings: Settings,
) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    fp = compute_fixed_panel_comparison(
        repo.get_countries_df(),
        start_year=2024,
        end_year=2025,
        source="Total generation",
    )
    # Only Alphaland is present in both 2024 and 2025 (Tinyland stops 2024, Earlyland stops 2022)
    assert fp["country_count"] == 1
    assert fp["start_generation_twh"] == 143.0
    assert fp["end_generation_twh"] == 146.0
    assert fp["generation_change_twh"] == 3.0


def test_rankings_tiny_system_exclusion_and_region_separation(
    synthetic_settings: Settings,
) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)

    # Share ranking excludes Tinyland (< 1 TWh) by default
    res_default = get_rankings(
        repo,
        synthetic_settings,
        year=2024,
        source="Demand",
        metric="share_of_generation_pct",
        area_scope="countries",
        include_tiny_systems=False,
    )
    areas_default = [item.area for item in res_default.items]
    assert "Tinyland" not in areas_default
    assert res_default.excluded_tiny_systems_count == 1
    assert all(item.area_type == "Country or economy" for item in res_default.items)
    assert res_default.group_summary is not None

    # Toggle includes Tinyland
    res_all = get_rankings(
        repo,
        synthetic_settings,
        year=2024,
        source="Demand",
        metric="share_of_generation_pct",
        area_scope="countries",
        include_tiny_systems=True,
    )
    areas_all = [item.area for item in res_all.items]
    assert "Tinyland" in areas_all
    assert res_all.excluded_tiny_systems_count == 0

    # Region scope never includes countries and never computes group_summary sum
    res_regions = get_rankings(
        repo,
        synthetic_settings,
        year=2024,
        source="Total generation",
        metric="generation_twh",
        area_scope="regions",
    )
    assert all(item.area_type == "Region" for item in res_regions.items)
    assert res_regions.group_summary is None


def test_validate_stackable_sources_blocks_overlaps_and_trade() -> None:
    assert "9 fuels" in validate_stackable_sources(["Coal", "Gas", "Solar"])
    assert "Fossil + Clean" in validate_stackable_sources(["Fossil", "Clean"])

    for bad in (
        ["Coal", "Fossil"],
        ["Coal", "Net imports"],
        ["Total generation", "Demand"],
        ["Renewables", "Solar"],
    ):
        with pytest.raises(ApiValidationError) as exc_info:
            validate_stackable_sources(bad)
        assert exc_info.value.error_code == "non_stackable_sources"


def test_capacity_proxy_fuel_only_and_anomaly_flags(synthetic_settings: Settings) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)

    cap = get_capacity(
        repo,
        synthetic_settings,
        area="Alphaland",
        sources=["Bioenergy", "Other fossil", "Total generation"],
        start_year=2023,
        end_year=2024,
        selected_year=2024,
    )
    # Non-fuel Total generation never gets utilisation_proxy_derived
    tot_points = [p for p in cap.series if p.source == "Total generation"]
    assert len(tot_points) > 0
    assert all(p.utilisation_proxy_derived is None for p in tot_points)

    # Bioenergy 2024 has impossible CF (>100%) and warning
    bio_2024 = next(p for p in cap.series if p.source == "Bioenergy" and p.year == 2024)
    assert bio_2024.flag_impossible_cf is True
    assert bio_2024.utilisation_proxy_derived is not None
    assert bio_2024.utilisation_proxy_derived > 1.0
    assert bio_2024.warning_message is not None

    # Other fossil has gen > 0.05 with cap == 0
    of_2024 = next(p for p in cap.series if p.source == "Other fossil" and p.year == 2024)
    assert of_2024.flag_gen_with_zero_cap is True
    assert of_2024.utilisation_proxy_derived is None
    assert of_2024.warning_message is not None

    assert cap.anomaly_counts["impossible_cf_rows"] >= 1
    assert cap.anomaly_counts["gen_with_zero_cap_rows"] >= 1


def test_overview_provisional_banner_and_fixed_panel(synthetic_settings: Settings) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    ov = get_overview(repo, synthetic_settings, area="World", year=2025, compare_year=2024)
    assert ov.coverage.includes_provisional_year is True
    assert ov.coverage.provisional_banner is not None
    assert ov.fixed_panel_summary is not None
    assert ov.fixed_panel_summary.country_count == 1
    assert len(ov.annotations) >= 1
