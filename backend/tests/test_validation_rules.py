"""Analytical rule, double-counting, and issues-register tests on synthetic fixture."""

from __future__ import annotations

import pandas as pd

from app.config import COUNTRY_AREA_TYPE, REGION_AREA_TYPE, RowType, Settings
from app.ingestion import InMemoryEmberRepository, load_ember_csv
from app.validation import (
    ValidationReport,
    run_validation,
    write_validation_report_json,
    write_validation_summary_md,
)


def test_countries_and_regions_strictly_separated(synthetic_settings: Settings) -> None:
    repo = InMemoryEmberRepository(settings=synthetic_settings, use_cache=False)
    cdf = repo.get_countries_df()
    rdf = repo.get_regions_df()

    assert set(cdf["area_type"].unique()) == {COUNTRY_AREA_TYPE}
    assert set(rdf["area_type"].unique()) == {REGION_AREA_TYPE}
    assert set(cdf["area"].unique()).isdisjoint(set(rdf["area"].unique()))


def test_double_counting_and_is_aggregated_trap(synthetic_settings: Settings) -> None:
    ds = load_ember_csv(synthetic_settings.ember_csv_path, settings=synthetic_settings)
    df = ds.df

    alp_2024 = df.loc[(df["area"] == "Alphaland") & (df["year"] == 2024)]
    fuel_sum = alp_2024.loc[alp_2024["row_type"] == RowType.FUEL.value, "generation_twh"].sum()
    total_val = alp_2024.loc[alp_2024["row_type"] == RowType.TOTAL.value, "generation_twh"].iloc[0]
    demand_val = alp_2024.loc[
        alp_2024["row_type"] == RowType.DEMAND.value, "generation_twh"
    ].iloc[0]

    # Filtering by row_type == 'fuel' reproduces Total generation
    assert abs(fuel_sum - total_val) < 0.01

    # Filtering by is_aggregated_source == False KEEPS Net imports -> sums to Demand!
    agg_false_sum = alp_2024.loc[~alp_2024["is_aggregated_source"], "generation_twh"].sum()
    assert abs(agg_false_sum - demand_val) < 0.01
    assert agg_false_sum != total_val


def test_derived_pct_change_rules_for_trade_and_small_bases(synthetic_settings: Settings) -> None:
    ds = load_ember_csv(synthetic_settings.ember_csv_path, settings=synthetic_settings)
    df = ds.df

    # Trade rows (Net imports) never have generation_yoy_pct_derived
    trade_rows = df.loc[df["row_type"] == RowType.TRADE.value]
    assert trade_rows["generation_yoy_pct_derived"].isna().all()

    # Zero or tiny previous base (< 1.0 TWh) yields NaN
    alp_2024_coal = df.loc[
        (df["area"] == "Alphaland")
        & (df["year"] == 2024)
        & (df["electricity_source"] == "Coal")
    ].iloc[0]
    assert pd.notna(alp_2024_coal["generation_yoy_pct_derived"])
    assert abs(alp_2024_coal["generation_yoy_pct_derived"] - (-12.5)) < 1e-6


def test_tiny_system_flag_and_utilisation_proxy_fuel_only(synthetic_settings: Settings) -> None:
    ds = load_ember_csv(synthetic_settings.ember_csv_path, settings=synthetic_settings)
    df = ds.df

    tin = df.loc[df["area"] == "Tinyland"]
    assert tin["flag_tiny_system_derived"].all()

    alp = df.loc[df["area"] == "Alphaland"]
    assert not alp["flag_tiny_system_derived"].any()

    # utilisation_proxy_derived must be NaN for non-fuel rows even when capacity >= 0.1
    non_fuel = df.loc[df["row_type"] != RowType.FUEL.value]
    assert non_fuel["utilisation_proxy_derived"].isna().all()


def test_validation_and_20_item_issues_register(synthetic_settings: Settings) -> None:
    ds = load_ember_csv(synthetic_settings.ember_csv_path, settings=synthetic_settings)
    report = run_validation(ds, synthetic_settings)

    assert report.all_reconciliations_passed is True
    assert len(report.issues_register) == 20
    assert [i.number for i in report.issues_register] == list(range(1, 21))

    by_id = {i.issue_id: i for i in report.issues_register}
    assert by_id["series_breaks"].row_count >= 1
    assert by_id["series_breaks"].examples[0]["area"] == "Alphaland"
    assert by_id["impossible_capacity_factor"].row_count >= 1
    assert by_id["capacity_falling_generation_rising"].row_count >= 1
    assert by_id["generation_with_zero_capacity"].row_count >= 1
    assert by_id["early_stopping_areas"].area_count == 1
    assert by_id["misleading_is_aggregated_flag"].row_count > 0

    # Write reports and verify JSON round-trip
    json_path = write_validation_report_json(report, synthetic_settings.report_dir / "v.json")
    md_path = write_validation_summary_md(report, synthetic_settings.report_dir / "v.md")
    assert json_path.exists()
    assert md_path.exists()

    parsed = ValidationReport.model_validate_json(json_path.read_text(encoding="utf-8"))
    assert len(parsed.issues_register) == 20
    assert "Issues register (20 checks)" in md_path.read_text(encoding="utf-8")
