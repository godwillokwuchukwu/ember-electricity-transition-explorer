"""Known-answer verification tests against the local Ember CSV copy (my_copy only)."""

from __future__ import annotations

import pytest

from app.config import get_settings
from app.ingestion import load_ember_csv
from app.validation import run_validation


@pytest.mark.my_copy
def test_known_answers_my_copy() -> None:
    settings = get_settings()
    if not settings.ember_csv_path.exists():
        pytest.skip(f"Local Ember CSV not found at {settings.ember_csv_path}")

    dataset = load_ember_csv(settings.ember_csv_path, settings=settings)
    df = dataset.df
    report = run_validation(dataset, settings)
    cov = report.coverage

    # Dataset dimensions & counts
    assert cov.row_count == 104_169
    assert cov.column_count == 24
    assert cov.area_count == 224
    assert cov.country_count == 209
    assert cov.region_count == 15
    assert cov.country_row_count == 97_903
    assert cov.region_row_count == 6_266
    assert cov.year_min == 1985
    assert cov.year_max == 2025
    assert cov.source_count == 17
    assert cov.duplicate_key_row_count == 0

    # Areas per year
    for y in range(1985, 1990):
        assert cov.areas_per_year[y] == 22
    for y in range(1990, 2000):
        assert cov.areas_per_year[y] == 52
    for y in range(2000, 2023):
        assert 222 <= cov.areas_per_year[y] <= 224
    assert cov.areas_per_year[2023] == 223
    assert cov.areas_per_year[2024] == 209
    assert cov.areas_per_year[2025] == 110

    # World totals
    world_tot = df.loc[
        (df["area"] == "World") & (df["electricity_source"] == "Total generation")
    ].set_index("year")["generation_twh"]
    assert abs(float(world_tot.loc[2024]) - 31120.779) < 0.001
    assert abs(float(world_tot.loc[2025]) - 31984.537) < 0.001

    # Sum of country totals in 2025
    c2025 = df.loc[
        (df["area_type"] == "Country or economy")
        & (df["year"] == 2025)
        & (df["electricity_source"] == "Total generation")
    ]
    assert int(c2025["area"].nunique()) == 95
    assert abs(float(c2025["generation_twh"].sum()) - 30796.852) < 0.001

    # Germany 1989 / 1990 series break
    de_tot = df.loc[
        (df["area"] == "Germany") & (df["electricity_source"] == "Total generation")
    ].set_index("year")["generation_twh"]
    assert abs(float(de_tot.loc[1989]) - 38.58) < 0.01
    assert abs(float(de_tot.loc[1990]) - 542.26) < 0.01

    # Japan bioenergy 2014
    jp_bio = df.loc[
        (df["area"] == "Japan")
        & (df["year"] == 2014)
        & (df["electricity_source"] == "Bioenergy")
    ].iloc[0]
    assert abs(float(jp_bio["generation_twh"]) - 23.628) < 0.001
    assert abs(float(jp_bio["capacity_gw"]) - 0.17) < 0.001

    # Diagnostic counts
    assert int(df["flag_impossible_cf_derived"].sum()) == 1025
    assert int(df["flag_gen_with_zero_cap_derived"].sum()) == 982
    assert int(df["flag_extreme_yoy_pct_derived"].sum()) == 348
    neg_imports = df.loc[
        (df["electricity_source"] == "Net imports") & (df["generation_twh"] < 0)
    ]
    assert len(neg_imports) == 1401

    # Reconciliations
    assert report.all_reconciliations_passed is True
    assert report.yoy_reconciliation.comparable_count == 100_396
    assert report.yoy_reconciliation.mismatch_count == 0
    assert len(report.issues_register) == 20

    # Germany break detected by Issue #3
    breaks_issue = next(i for i in report.issues_register if i.issue_id == "series_breaks")
    assert any(
        b["area"] == "Germany" and b["from_year"] == 1989 and b["to_year"] == 1990
        for b in breaks_issue.examples
    )
