"""Unit tests for strict CSV ingestion, dtypes, null preservation, and derived fields."""

from __future__ import annotations

import csv
from pathlib import Path

import pandas as pd
import pytest

from app.config import RAW_COLUMNS, Settings
from app.ingestion import (
    InMemoryEmberRepository,
    MalformedBooleanError,
    SchemaValidationError,
    UnknownAreaTypeError,
    UnknownSourceLabelError,
    load_ember_csv,
)


def _copy_and_mutate_csv(src: Path, dst: Path, mutate_fn) -> Path:
    with src.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        rows = list(reader)
        fieldnames = list(reader.fieldnames or RAW_COLUMNS)
    rows, fieldnames = mutate_fn(rows, fieldnames)
    with dst.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return dst


def test_load_synthetic_csv_schema_and_provenance(
    synthetic_csv_path: Path, synthetic_settings: Settings
) -> None:
    ds = load_ember_csv(synthetic_csv_path, settings=synthetic_settings)
    assert ds.provenance.file_name == "synthetic_ember.csv"
    assert ds.provenance.size_bytes > 0
    assert len(ds.provenance.sha256) == 64
    assert ds.provenance.column_count == 24
    assert ds.provenance.row_count == len(ds.df)

    # Derived fields never overwrite Ember columns and all end with _derived
    expected_derived = {
        "generation_yoy_twh_derived",
        "generation_yoy_pct_derived",
        "emissions_yoy_mtco2e_derived",
        "emissions_yoy_pct_derived",
        "area_total_generation_twh_derived",
        "area_last_year_derived",
        "capacity_factor_ratio_derived",
        "utilisation_proxy_derived",
        "flag_impossible_cf_derived",
        "flag_gen_with_zero_cap_derived",
        "flag_tiny_system_derived",
        "flag_extreme_yoy_pct_derived",
        "flag_pre_2000_derived",
        "flag_provisional_year_derived",
        "is_duplicate_key_derived",
    }
    assert expected_derived.issubset(set(ds.df.columns))

    # Capacity floating-point noise rounded while raw preserved
    assert ds.capacity_fp_noise_count == 1
    fp_row = ds.df.loc[
        (ds.df["area"] == "Alphaland")
        & (ds.df["year"] == 2023)
        & (ds.df["electricity_source"] == "Coal")
    ].iloc[0]
    assert fp_row["capacity_gw"] == 10.0
    assert fp_row["capacity_gw_raw"] != 10.0

    # Nulls preserved (not filled with 0)
    sub_row = ds.df.loc[
        (ds.df["area"] == "Alphaland")
        & (ds.df["year"] == 2023)
        & (ds.df["electricity_source"] == "Fossil")
    ].iloc[0]
    assert pd.isna(sub_row["capacity_gw"])
    assert pd.isna(sub_row["emissions_mtco2e"])

    # Regions have null ISO codes (never fabricated)
    assert ds.regions_df["iso3_code"].isna().all()
    assert ds.countries_df["iso3_code"].notna().all()


def test_unknown_source_label_fails(synthetic_csv_path: Path, tmp_path: Path) -> None:
    def mutate(rows, cols):
        rows[0]["Electricity source"] = "Fusion"
        return rows, cols

    bad = _copy_and_mutate_csv(synthetic_csv_path, tmp_path / "bad_src.csv", mutate)
    with pytest.raises(UnknownSourceLabelError, match="Fusion"):
        load_ember_csv(bad)


def test_malformed_boolean_fails(synthetic_csv_path: Path, tmp_path: Path) -> None:
    def mutate(rows, cols):
        rows[0]["EU member"] = "YES"
        return rows, cols

    bad = _copy_and_mutate_csv(synthetic_csv_path, tmp_path / "bad_bool.csv", mutate)
    with pytest.raises(MalformedBooleanError, match="eu_member"):
        load_ember_csv(bad)


def test_unknown_area_type_fails(synthetic_csv_path: Path, tmp_path: Path) -> None:
    def mutate(rows, cols):
        rows[0]["Area type"] = "Planet"
        return rows, cols

    bad = _copy_and_mutate_csv(synthetic_csv_path, tmp_path / "bad_atype.csv", mutate)
    with pytest.raises(UnknownAreaTypeError, match="Planet"):
        load_ember_csv(bad)


def test_schema_mismatch_fails(synthetic_csv_path: Path, tmp_path: Path) -> None:
    def mutate(rows, cols):
        cols = [*cols, "Extra col"]
        for r in rows:
            r["Extra col"] = ""
        return rows, cols

    bad = _copy_and_mutate_csv(synthetic_csv_path, tmp_path / "bad_schema.csv", mutate)
    with pytest.raises(SchemaValidationError, match="Extra col"):
        load_ember_csv(bad)


def test_duplicate_keys_reported_not_dropped(
    synthetic_csv_path: Path, tmp_path: Path, synthetic_settings: Settings
) -> None:
    def mutate(rows, cols):
        rows.append(dict(rows[0]))
        return rows, cols

    dup_csv = _copy_and_mutate_csv(synthetic_csv_path, tmp_path / "dup.csv", mutate)
    ds = load_ember_csv(dup_csv, settings=synthetic_settings)
    assert len(ds.duplicate_key_rows) == 2
    assert int(ds.df["is_duplicate_key_derived"].sum()) == 2
    assert ds.provenance.row_count == len(ds.df)


def test_parquet_cache_round_trip(synthetic_settings: Settings) -> None:
    repo1 = InMemoryEmberRepository(
        settings=synthetic_settings, use_cache=True, force_rebuild=True
    )
    # Second load reads from Parquet cache
    repo2 = InMemoryEmberRepository(
        settings=synthetic_settings, use_cache=True, force_rebuild=False
    )
    assert len(repo1.get_dataframe()) == len(repo2.get_dataframe())
    assert len(repo1.get_countries_df()) == len(repo2.get_countries_df())
    assert len(repo1.get_regions_df()) == len(repo2.get_regions_df())
    assert repo1.get_provenance().sha256 == repo2.get_provenance().sha256
    assert (
        repo1.get_validation_report().all_reconciliations_passed
        == repo2.get_validation_report().all_reconciliations_passed
    )
