"""Strict CSV loader, provenance tracker, and derived-field computation."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
from pydantic import BaseModel

from app.config import (
    ALLOWED_AREA_TYPES,
    BOOL_COLUMNS,
    COLUMN_RENAME_MAP,
    COUNTRY_AREA_TYPE,
    HOURS_PER_YEAR_TWH_PER_GW,
    NATURAL_KEY_COLUMNS,
    NUMERIC_COLUMNS,
    RAW_COLUMNS,
    REGION_AREA_TYPE,
    SOURCE_ROLE_MAP,
    RowType,
    Settings,
    get_settings,
)

from .exceptions import (
    MalformedBooleanError,
    MalformedNumericError,
    SchemaValidationError,
    UnknownAreaTypeError,
    UnknownSourceLabelError,
)


class ProvenanceInfo(BaseModel):
    """Immutable metadata describing the ingested raw CSV snapshot."""

    file_name: str
    size_bytes: int
    sha256: str
    loaded_at_utc: str
    download_date: str
    row_count: int
    column_count: int


@dataclass
class EmberDataset:
    """In-memory representation of the curated Ember dataset plus provenance."""

    df: pd.DataFrame
    provenance: ProvenanceInfo
    capacity_fp_noise_count: int
    duplicate_key_rows: pd.DataFrame

    @property
    def countries_df(self) -> pd.DataFrame:
        """Return only country/economy rows (never mixed with regions)."""
        return self.df.loc[self.df["area_type"] == COUNTRY_AREA_TYPE].copy()

    @property
    def regions_df(self) -> pd.DataFrame:
        """Return only region/group rows (never mixed with countries)."""
        return self.df.loc[self.df["area_type"] == REGION_AREA_TYPE].copy()


def compute_file_provenance(
    csv_path: Path,
    download_date: str,
    row_count: int = 0,
    column_count: int = 0,
) -> ProvenanceInfo:
    """Compute file size and SHA-256 without modifying the raw CSV."""
    raw_bytes = csv_path.read_bytes()
    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    return ProvenanceInfo(
        file_name=csv_path.name,
        size_bytes=len(raw_bytes),
        sha256=sha256,
        loaded_at_utc=datetime.now(UTC).isoformat(),
        download_date=download_date,
        row_count=row_count,
        column_count=column_count,
    )


def _parse_strict_bool_series(series: pd.Series, column_name: str) -> pd.Series:
    """Parse boolean strings strictly (case-insensitive true/false only)."""
    normalized = series.astype(str).str.strip().str.lower()
    valid_mask = normalized.isin(["true", "false"])
    if not valid_mask.all():
        bad_values = sorted(set(series.loc[~valid_mask].astype(str).tolist()))[:10]
        raise MalformedBooleanError(
            f"Column '{column_name}' contains malformed boolean values: {bad_values}"
        )
    return (normalized == "true").astype(bool)


def _parse_strict_float_series(series: pd.Series, column_name: str) -> pd.Series:
    """Parse numeric strings strictly; blanks become NaN, never 0."""
    stripped = series.astype(str).str.strip()
    non_empty = stripped != ""
    parsed = pd.Series(np.nan, index=series.index, dtype="float64")
    if non_empty.any():
        converted = pd.to_numeric(stripped.loc[non_empty], errors="coerce")
        bad_mask = converted.isna()
        if bad_mask.any():
            bad_values = sorted(set(stripped.loc[non_empty].loc[bad_mask].tolist()))[:10]
            raise MalformedNumericError(
                f"Column '{column_name}' contains non-numeric values: {bad_values}"
            )
        parsed.loc[non_empty] = converted.astype("float64")
    return parsed


def _parse_strict_int_series(series: pd.Series, column_name: str) -> pd.Series:
    """Parse integer strings strictly (no blanks, no fractional parts)."""
    stripped = series.astype(str).str.strip()
    converted = pd.to_numeric(stripped, errors="coerce")
    invalid = converted.isna() | (converted % 1 != 0)
    if invalid.any():
        bad_values = sorted(set(stripped.loc[invalid].tolist()))[:10]
        raise MalformedNumericError(
            f"Column '{column_name}' contains invalid integer values: {bad_values}"
        )
    return converted.astype("int64")


def _clean_optional_str_series(series: pd.Series) -> pd.Series:
    """Convert empty strings to pd.NA while preserving valid string values."""
    stripped = series.astype(str).str.strip()
    return stripped.where(stripped != "", other=pd.NA).astype("string")


def _add_derived_columns(df: pd.DataFrame, settings: Settings) -> pd.DataFrame:
    """Add separately named *_derived columns without overwriting Ember values."""
    out = df.copy()

    # Sort deterministically for consecutive-year diffs
    sorted_df = out.sort_values(["area", "electricity_source", "year"], kind="mergesort")
    grp = sorted_df.groupby(["area", "electricity_source"], sort=False)

    prev_year = grp["year"].shift(1)
    prev_gen = grp["generation_twh"].shift(1)
    prev_em = grp["emissions_mtco2e"].shift(1)

    is_consecutive = (sorted_df["year"] - prev_year) == 1
    is_not_trade = sorted_df["row_type"] != RowType.TRADE.value

    gen_yoy_twh = pd.Series(np.nan, index=sorted_df.index, dtype="float64")
    valid_gen_diff = is_consecutive & sorted_df["generation_twh"].notna() & prev_gen.notna()
    gen_yoy_twh.loc[valid_gen_diff] = (
        sorted_df.loc[valid_gen_diff, "generation_twh"] - prev_gen.loc[valid_gen_diff]
    )

    gen_yoy_pct = pd.Series(np.nan, index=sorted_df.index, dtype="float64")
    valid_gen_pct = (
        valid_gen_diff
        & is_not_trade
        & (prev_gen >= settings.pct_change_min_base_twh)
        & (prev_gen > 0.0)
    )
    gen_yoy_pct.loc[valid_gen_pct] = (
        (sorted_df.loc[valid_gen_pct, "generation_twh"] - prev_gen.loc[valid_gen_pct])
        / prev_gen.loc[valid_gen_pct]
    ) * 100.0

    em_yoy_mt = pd.Series(np.nan, index=sorted_df.index, dtype="float64")
    valid_em_diff = is_consecutive & sorted_df["emissions_mtco2e"].notna() & prev_em.notna()
    em_yoy_mt.loc[valid_em_diff] = (
        sorted_df.loc[valid_em_diff, "emissions_mtco2e"] - prev_em.loc[valid_em_diff]
    )

    em_yoy_pct = pd.Series(np.nan, index=sorted_df.index, dtype="float64")
    valid_em_pct = (
        valid_em_diff
        & is_not_trade
        & (prev_em > 0.0)
        & prev_gen.notna()
        & (prev_gen >= settings.pct_change_min_base_twh)
    )
    em_yoy_pct.loc[valid_em_pct] = (
        (sorted_df.loc[valid_em_pct, "emissions_mtco2e"] - prev_em.loc[valid_em_pct])
        / prev_em.loc[valid_em_pct]
    ) * 100.0

    # Reindex back to original order
    out["generation_yoy_twh_derived"] = gen_yoy_twh.reindex(out.index)
    out["generation_yoy_pct_derived"] = gen_yoy_pct.reindex(out.index)
    out["emissions_yoy_mtco2e_derived"] = em_yoy_mt.reindex(out.index)
    out["emissions_yoy_pct_derived"] = em_yoy_pct.reindex(out.index)

    # Area-year total generation (from Total generation row only, never summed)
    totals = (
        out.loc[out["electricity_source"] == "Total generation", ["area", "year", "generation_twh"]]
        .drop_duplicates(subset=["area", "year"], keep="first")
        .rename(columns={"generation_twh": "area_total_generation_twh_derived"})
    )
    out = out.merge(totals, on=["area", "year"], how="left")

    # Last observation year per area
    last_years = (
        out.groupby("area", sort=False)["year"]
        .max()
        .rename("area_last_year_derived")
        .reset_index()
    )
    out = out.merge(last_years, on="area", how="left")

    # Capacity factor ratio (diagnostics across all rows with capacity >= threshold)
    cf_eligible = out["capacity_gw"].notna() & (
        out["capacity_gw"] >= settings.capacity_min_gw_for_cf
    )
    cf_ratio = pd.Series(np.nan, index=out.index, dtype="float64")
    cf_valid = cf_eligible & out["generation_twh"].notna()
    cf_ratio.loc[cf_valid] = out.loc[cf_valid, "generation_twh"] / (
        out.loc[cf_valid, "capacity_gw"] * HOURS_PER_YEAR_TWH_PER_GW
    )
    out["capacity_factor_ratio_derived"] = cf_ratio

    # Rough annual utilisation proxy (strictly single-fuel rows, capacity >= 0.1 GW)
    util_proxy = pd.Series(np.nan, index=out.index, dtype="float64")
    util_valid = cf_valid & (out["row_type"] == RowType.FUEL.value)
    util_proxy.loc[util_valid] = cf_ratio.loc[util_valid]
    out["utilisation_proxy_derived"] = util_proxy

    # Quality flags (flag and separate, never delete or invent)
    out["flag_impossible_cf_derived"] = (cf_valid & (cf_ratio > 1.0)).astype(bool)
    out["flag_gen_with_zero_cap_derived"] = (
        out["generation_twh"].notna()
        & (out["generation_twh"] > settings.gen_zero_cap_threshold_twh)
        & out["capacity_gw"].notna()
        & (out["capacity_gw"] == 0.0)
    ).astype(bool)
    out["flag_tiny_system_derived"] = (
        out["area_total_generation_twh_derived"].notna()
        & (out["area_total_generation_twh_derived"] < settings.tiny_system_threshold_twh)
    ).astype(bool)
    out["flag_extreme_yoy_pct_derived"] = (
        out["generation_yoy_pct"].notna()
        & (out["generation_yoy_pct"].abs() > settings.extreme_yoy_pct_threshold)
    ).astype(bool)
    out["flag_pre_2000_derived"] = (out["year"] < 2000).astype(bool)
    out["flag_provisional_year_derived"] = (out["year"] == settings.provisional_year).astype(bool)

    return out


def load_ember_csv(
    csv_path: Path,
    download_date: str | None = None,
    settings: Settings | None = None,
) -> EmberDataset:
    """Read, strictly validate, normalize, and enrich Ember's yearly electricity CSV.

    The raw CSV file is only read, never modified.
    """
    cfg = settings or get_settings()
    dl_date = download_date if download_date is not None else cfg.ember_download_date

    if not csv_path.exists():
        raise FileNotFoundError(
            f"Ember CSV not found at '{csv_path}'. "
            "Place release_generation_yearly_global.csv there or set EMBER_CSV_PATH."
        )

    raw_df = pd.read_csv(
        csv_path,
        dtype=str,
        keep_default_na=False,
        encoding="utf-8-sig",
    )

    actual_cols = list(raw_df.columns)
    expected_cols = list(RAW_COLUMNS)
    if actual_cols != expected_cols:
        missing = [c for c in expected_cols if c not in actual_cols]
        extra = [c for c in actual_cols if c not in expected_cols]
        raise SchemaValidationError(
            f"CSV column contract mismatch. Missing={missing}, Extra={extra}, "
            f"Expected count={len(expected_cols)}, Actual count={len(actual_cols)}"
        )

    provenance = compute_file_provenance(
        csv_path=csv_path,
        download_date=dl_date,
        row_count=len(raw_df),
        column_count=len(actual_cols),
    )

    df = raw_df.rename(columns=COLUMN_RENAME_MAP).copy()

    # Preserve raw categorical labels alongside normalized columns
    df["electricity_source_raw"] = df["electricity_source"].astype("string")
    df["area_type_raw"] = df["area_type"].astype("string")

    # Trim key string columns
    df["area"] = df["area"].astype(str).str.strip().astype("string")
    df["area_type"] = df["area_type"].astype(str).str.strip().astype("string")
    df["electricity_source"] = df["electricity_source"].astype(str).str.strip().astype("string")

    # Strict validation of Area type
    bad_area_types = sorted(set(df["area_type"].dropna().tolist()) - set(ALLOWED_AREA_TYPES))
    if bad_area_types:
        raise UnknownAreaTypeError(
            f"Unexpected Area type values: {bad_area_types}. Allowed: {list(ALLOWED_AREA_TYPES)}"
        )

    # Strict validation of Electricity source labels (unknown label stops the run)
    unknown_sources = sorted(
        set(df["electricity_source"].dropna().tolist()) - set(SOURCE_ROLE_MAP.keys())
    )
    if unknown_sources:
        raise UnknownSourceLabelError(
            f"Unknown Electricity source labels found: {unknown_sources}. "
            f"Allowed labels: {sorted(SOURCE_ROLE_MAP.keys())}"
        )

    # Map semantic role from single source of truth
    role_str_map = {k: v.value for k, v in SOURCE_ROLE_MAP.items()}
    df["row_type"] = df["electricity_source"].map(role_str_map).astype("string")

    # Strict parsing of year, booleans, and numeric columns
    df["year"] = _parse_strict_int_series(df["year"], "year")
    for bool_col in BOOL_COLUMNS:
        df[bool_col] = _parse_strict_bool_series(df[bool_col], bool_col)
    for num_col in NUMERIC_COLUMNS:
        df[num_col] = _parse_strict_float_series(df[num_col], num_col)

    # Preserve raw unrounded capacity and round normalized capacity to 2 decimals
    df["capacity_gw_raw"] = df["capacity_gw"].copy()
    raw_cap = df["capacity_gw_raw"]
    rounded_cap = raw_cap.round(2)
    capacity_fp_noise_count = int((raw_cap.notna() & ((raw_cap - rounded_cap).abs() > 0)).sum())
    df["capacity_gw"] = rounded_cap

    # Convert blank optional metadata fields to pd.NA (never fabricate ISO codes)
    for opt_col in ("iso3_code", "continent", "ember_region"):
        df[opt_col] = _clean_optional_str_series(df[opt_col])

    # Detect duplicate natural keys WITHOUT dropping them
    dup_mask = df.duplicated(subset=list(NATURAL_KEY_COLUMNS), keep=False)
    df["is_duplicate_key_derived"] = dup_mask.astype(bool)
    duplicate_key_rows = df.loc[dup_mask].copy()

    # Add derived analytical and data-quality columns (*_derived)
    eff_cfg = cfg
    if cfg.auto_detect_years and len(df) > 0:
        data_max_year = int(df["year"].max())
        if data_max_year > cfg.provisional_year:
            eff_cfg = cfg.model_copy(
                update={
                    "provisional_year": data_max_year,
                    "latest_reported_year": data_max_year - 1,
                }
            )
    df = _add_derived_columns(df, eff_cfg)

    return EmberDataset(
        df=df,
        provenance=provenance,
        capacity_fp_noise_count=capacity_fp_noise_count,
        duplicate_key_rows=duplicate_key_rows,
    )
