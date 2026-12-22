"""Validation engine, reconciliation checks, and 20-item issues register."""

from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

import pandas as pd

from app.config import (
    COUNTRY_AREA_TYPE,
    EMBER_DATASET_URL,
    EMBER_LICENSE,
    EMBER_METHODOLOGY_URL,
    FUEL_SOURCES,
    GROUP_FLAG_COLUMNS,
    RECONCILIATION_FORMULAS,
    REGION_AREA_TYPE,
    RowType,
    Settings,
)

from .schemas import (
    CoverageSummary,
    IssueRecord,
    IssueType,
    ReconciliationCheck,
    Severity,
    ValidationReport,
    YoYReconciliationResult,
)

if TYPE_CHECKING:
    from app.ingestion.loader import EmberDataset

DISCLAIMER = (
    "Flagged anomalies are questions to investigate, not proof of an Ember error. "
    "This report is an independent exploration of published CC BY 4.0 data."
)


def _safe_float(val: Any, digits: int | None = None) -> float | None:
    if val is None or pd.isna(val):
        return None
    f = float(val)
    if not math.isfinite(f):
        return None
    return round(f, digits) if digits is not None else f


def _safe_int(val: Any) -> int | None:
    if val is None or pd.isna(val):
        return None
    return int(val)


def _safe_str(val: Any) -> str | None:
    if val is None or pd.isna(val):
        return None
    return str(val)


def _build_reconciliation_checks(
    df: pd.DataFrame,
    settings: Settings,
) -> list[ReconciliationCheck]:
    """Run all 7 generation/demand identities plus share reconciliations."""
    checks: list[ReconciliationCheck] = []
    gen_tol = settings.generation_recon_tolerance_twh

    # Pivot generation_twh once for fast vectorized reconciliation
    pivot_gen = df.pivot_table(
        index=["area", "year"],
        columns="electricity_source",
        values="generation_twh",
        aggfunc="first",
    )

    for check_id, parent, children in RECONCILIATION_FORMULAS:
        if parent not in pivot_gen.columns:
            checks.append(
                ReconciliationCheck(
                    check_id=check_id,
                    description=f"{parent} == sum({', '.join(children)})",
                    unit="TWh",
                    tolerance=gen_tol,
                    checked_count=0,
                    exception_count=0,
                    max_abs_diff=None,
                    passed=True,
                    notes=f"Parent source '{parent}' not present in dataset.",
                )
            )
            continue

        present_children = [c for c in children if c in pivot_gen.columns]
        parent_s = pivot_gen[parent]
        if not present_children:
            checks.append(
                ReconciliationCheck(
                    check_id=check_id,
                    description=f"{parent} == sum({', '.join(children)})",
                    unit="TWh",
                    tolerance=gen_tol,
                    checked_count=0,
                    exception_count=0,
                    max_abs_diff=None,
                    passed=True,
                    notes="No child sources present in dataset.",
                )
            )
            continue

        child_frame = pivot_gen[present_children]
        has_any_child = child_frame.notna().any(axis=1)
        valid_mask = parent_s.notna() & has_any_child
        child_sum = child_frame.loc[valid_mask].sum(axis=1, min_count=1)
        diffs = (parent_s.loc[valid_mask] - child_sum).abs()
        exc_mask = diffs > gen_tol

        examples: list[dict[str, Any]] = []
        if exc_mask.any():
            top_exc = diffs.loc[exc_mask].sort_values(ascending=False).head(5)
            for (area, year), diff_val in top_exc.items():
                examples.append(
                    {
                        "area": str(area),
                        "year": int(year),
                        "parent_twh": _safe_float(parent_s.loc[(area, year)], 4),
                        "children_sum_twh": _safe_float(child_sum.loc[(area, year)], 4),
                        "abs_diff_twh": _safe_float(diff_val, 6),
                    }
                )

        max_diff = _safe_float(diffs.max(), 6) if len(diffs) > 0 else None
        checks.append(
            ReconciliationCheck(
                check_id=check_id,
                description=f"{parent} == sum({', '.join(children)})",
                unit="TWh",
                tolerance=gen_tol,
                checked_count=int(valid_mask.sum()),
                exception_count=int(exc_mask.sum()),
                max_abs_diff=max_diff,
                passed=bool(int(exc_mask.sum()) == 0),
                examples=examples,
            )
        )

    # Share of generation reconciliation (9 fuels sum to 100%, excluding tiny systems < 1 TWh)
    pivot_gen_share = df.pivot_table(
        index=["area", "year"],
        columns="electricity_source",
        values="share_of_generation_pct",
        aggfunc="first",
    )
    present_fuels = [f for f in FUEL_SOURCES if f in pivot_gen_share.columns]
    if "Total generation" in pivot_gen.columns and present_fuels:
        tot_gen = pivot_gen["Total generation"].reindex(pivot_gen_share.index)
        fuel_share_sum = pivot_gen_share[present_fuels].sum(axis=1, min_count=1)
        has_sum = fuel_share_sum.notna() & tot_gen.notna()
        standard_mask = has_sum & (tot_gen >= settings.tiny_system_threshold_twh)
        tiny_mask = has_sum & (tot_gen > 0) & (tot_gen < settings.tiny_system_threshold_twh)

        std_diffs = (fuel_share_sum.loc[standard_mask] - 100.0).abs()
        exc_mask = std_diffs > settings.gen_share_recon_tolerance_pp
        tiny_vals = fuel_share_sum.loc[tiny_mask]
        tiny_note = (
            f"Excluded {int(tiny_mask.sum())} tiny area-years (0 < Total gen < "
            f"{settings.tiny_system_threshold_twh} TWh)"
        )
        if len(tiny_vals) > 0:
            tiny_note += f"; observed sum range [{tiny_vals.min():.3f}%, {tiny_vals.max():.3f}%]."
        else:
            tiny_note += "."

        examples = []
        if exc_mask.any():
            top_std = std_diffs.loc[exc_mask].sort_values(ascending=False).head(5)
            for (area, year), diff_val in top_std.items():
                examples.append(
                    {
                        "area": str(area),
                        "year": int(year),
                        "fuel_share_sum_pct": _safe_float(fuel_share_sum.loc[(area, year)], 3),
                        "abs_diff_pp": _safe_float(diff_val, 3),
                    }
                )

        checks.append(
            ReconciliationCheck(
                check_id="gen_share_sum_9_fuels",
                description="Sum of 9 fuel Share of generation (%) == 100% (Total gen >= 1 TWh)",
                unit="percentage points",
                tolerance=settings.gen_share_recon_tolerance_pp,
                checked_count=int(standard_mask.sum()),
                exception_count=int(exc_mask.sum()),
                max_abs_diff=_safe_float(std_diffs.max(), 4) if len(std_diffs) > 0 else None,
                passed=bool(int(exc_mask.sum()) == 0),
                excluded_tiny_count=int(tiny_mask.sum()),
                notes=tiny_note,
                examples=examples,
            )
        )

    # Share of emissions reconciliation (9 fuels == 100%, excluding tiny systems & emissions)
    pivot_em_share = df.pivot_table(
        index=["area", "year"],
        columns="electricity_source",
        values="share_of_emissions_pct",
        aggfunc="first",
    )
    pivot_em = df.pivot_table(
        index=["area", "year"],
        columns="electricity_source",
        values="emissions_mtco2e",
        aggfunc="first",
    )
    present_em_fuels = [f for f in FUEL_SOURCES if f in pivot_em_share.columns]
    if (
        "Total generation" in pivot_gen.columns
        and "Total generation" in pivot_em.columns
        and present_em_fuels
    ):
        tot_gen_e = pivot_gen["Total generation"].reindex(pivot_em_share.index)
        tot_em_e = pivot_em["Total generation"].reindex(pivot_em_share.index)
        em_share_sum = pivot_em_share[present_em_fuels].sum(axis=1, min_count=1)
        has_em_sum = em_share_sum.notna() & tot_gen_e.notna() & tot_em_e.notna() & (tot_em_e > 0)
        std_em_mask = (
            has_em_sum
            & (tot_gen_e >= settings.tiny_system_threshold_twh)
            & (tot_em_e >= 1.0)
        )
        excluded_em_mask = has_em_sum & ~std_em_mask

        std_em_diffs = (em_share_sum.loc[std_em_mask] - 100.0).abs()
        exc_em_mask = std_em_diffs > settings.em_share_recon_tolerance_pp
        excl_vals = em_share_sum.loc[excluded_em_mask]
        em_note = (
            f"Excluded {int(excluded_em_mask.sum())} tiny area-years "
            f"(Total gen < {settings.tiny_system_threshold_twh} TWh "
            "or Total emissions < 1.0 MtCO2e)"
        )
        if len(excl_vals) > 0:
            em_note += f"; observed max sum {excl_vals.max():.3f}%."
        else:
            em_note += "."

        examples = []
        if exc_em_mask.any():
            for (area, year), diff_val in (
                std_em_diffs.loc[exc_em_mask].sort_values(ascending=False).head(5).items()
            ):
                examples.append(
                    {
                        "area": str(area),
                        "year": int(year),
                        "fuel_em_share_sum_pct": _safe_float(em_share_sum.loc[(area, year)], 3),
                        "abs_diff_pp": _safe_float(diff_val, 3),
                    }
                )

        checks.append(
            ReconciliationCheck(
                check_id="emissions_share_sum_9_fuels",
                description=(
                    "Sum of 9 fuel Share of emissions (%) == 100% "
                    "(Total gen >= 1 TWh, em >= 1 MtCO2e)"
                ),
                unit="percentage points",
                tolerance=settings.em_share_recon_tolerance_pp,
                checked_count=int(std_em_mask.sum()),
                exception_count=int(exc_em_mask.sum()),
                max_abs_diff=_safe_float(std_em_diffs.max(), 4) if len(std_em_diffs) > 0 else None,
                passed=bool(int(exc_em_mask.sum()) == 0),
                excluded_tiny_count=int(excluded_em_mask.sum()),
                notes=em_note,
                examples=examples,
            )
        )

    return checks


def _build_yoy_reconciliation(
    df: pd.DataFrame,
    settings: Settings,
) -> YoYReconciliationResult:
    """Compare published Generation YoY change (TWh) against consecutive-year derived diff."""
    mask = df["generation_yoy_twh"].notna() & df["generation_yoy_twh_derived"].notna()
    comparable = df.loc[mask]
    diffs = (comparable["generation_yoy_twh"] - comparable["generation_yoy_twh_derived"]).abs()
    mismatch_mask = diffs > settings.yoy_recon_tolerance_twh

    examples: list[dict[str, Any]] = []
    if mismatch_mask.any():
        bad_idx = diffs.loc[mismatch_mask].sort_values(ascending=False).head(5).index
        for idx in bad_idx:
            row = df.loc[idx]
            examples.append(
                {
                    "area": _safe_str(row["area"]),
                    "year": _safe_int(row["year"]),
                    "source": _safe_str(row["electricity_source"]),
                    "published_yoy_twh": _safe_float(row["generation_yoy_twh"], 4),
                    "derived_yoy_twh": _safe_float(row["generation_yoy_twh_derived"], 4),
                    "abs_diff_twh": _safe_float(diffs.loc[idx], 6),
                }
            )

    return YoYReconciliationResult(
        comparable_count=int(len(comparable)),
        mismatch_count=int(mismatch_mask.sum()),
        tolerance_twh=settings.yoy_recon_tolerance_twh,
        max_abs_diff=_safe_float(diffs.max(), 6) if len(diffs) > 0 else None,
        passed=bool(int(mismatch_mask.sum()) == 0),
        examples=examples,
    )


def _build_non_negativity_checks(df: pd.DataFrame) -> list[ReconciliationCheck]:
    """Ensure generation (excluding Net imports) and capacity are never negative."""
    non_trade = df.loc[df["row_type"] != RowType.TRADE.value]
    neg_gen = non_trade.loc[non_trade["generation_twh"].notna() & (non_trade["generation_twh"] < 0)]
    neg_cap = df.loc[df["capacity_gw"].notna() & (df["capacity_gw"] < 0)]

    return [
        ReconciliationCheck(
            check_id="non_negative_generation_excl_trade",
            description="Generation (TWh) >= 0 for all rows except Net imports",
            unit="TWh",
            tolerance=0.0,
            checked_count=int(non_trade["generation_twh"].notna().sum()),
            exception_count=int(len(neg_gen)),
            max_abs_diff=_safe_float(neg_gen["generation_twh"].abs().max(), 6)
            if len(neg_gen) > 0
            else 0.0,
            passed=len(neg_gen) == 0,
            examples=[
                {
                    "area": _safe_str(r["area"]),
                    "year": _safe_int(r["year"]),
                    "source": _safe_str(r["electricity_source"]),
                    "generation_twh": _safe_float(r["generation_twh"], 4),
                }
                for _, r in neg_gen.head(5).iterrows()
            ],
        ),
        ReconciliationCheck(
            check_id="non_negative_capacity",
            description="Capacity (GW) >= 0 for all rows",
            unit="GW",
            tolerance=0.0,
            checked_count=int(df["capacity_gw"].notna().sum()),
            exception_count=int(len(neg_cap)),
            max_abs_diff=_safe_float(neg_cap["capacity_gw"].abs().max(), 6)
            if len(neg_cap) > 0
            else 0.0,
            passed=len(neg_cap) == 0,
            examples=[
                {
                    "area": _safe_str(r["area"]),
                    "year": _safe_int(r["year"]),
                    "source": _safe_str(r["electricity_source"]),
                    "capacity_gw": _safe_float(r["capacity_gw"], 4),
                }
                for _, r in neg_cap.head(5).iterrows()
            ],
        ),
    ]


def _build_coverage_summary(
    dataset: EmberDataset,
    settings: Settings,
) -> CoverageSummary:
    df = dataset.df
    countries_df = df.loc[df["area_type"] == COUNTRY_AREA_TYPE]
    regions_df = df.loc[df["area_type"] == REGION_AREA_TYPE]

    areas_per_year = {
        int(y): int(n) for y, n in df.groupby("year")["area"].nunique().sort_index().items()
    }
    countries_per_year = {
        int(y): int(n)
        for y, n in countries_df.groupby("year")["area"].nunique().sort_index().items()
    }

    sources_per_year: dict[int, dict[str, int]] = {}
    sp_grp = df.groupby(["year", "electricity_source"])["area"].nunique()
    for (year, source), cnt in sp_grp.items():
        y_int = int(year)
        sources_per_year.setdefault(y_int, {})[str(source)] = int(cnt)

    null_rates: dict[str, float] = {}
    skip_cols = {
        "electricity_source_raw",
        "area_type_raw",
        "capacity_gw_raw",
    }
    for col in df.columns:
        if col in skip_cols or col.endswith("_derived"):
            continue
        null_rates[col] = round(float(df[col].isna().mean()) * 100.0, 2)

    # Early-stopping areas (last year < latest_reported_year)
    area_last = (
        df.groupby(["area", "area_type"], sort=True)["year"]
        .max()
        .reset_index()
        .rename(columns={"year": "last_year"})
    )
    early_df = area_last.loc[area_last["last_year"] < settings.latest_reported_year].sort_values(
        ["last_year", "area"]
    )
    early_stopping = [
        {
            "area": str(r["area"]),
            "area_type": str(r["area_type"]),
            "last_year": int(r["last_year"]),
        }
        for _, r in early_df.iterrows()
    ]

    return CoverageSummary(
        row_count=int(len(df)),
        column_count=int(dataset.provenance.column_count),
        country_row_count=int(len(countries_df)),
        region_row_count=int(len(regions_df)),
        area_count=int(df["area"].nunique()),
        country_count=int(countries_df["area"].nunique()),
        region_count=int(regions_df["area"].nunique()),
        source_count=int(df["electricity_source"].nunique()),
        year_min=int(df["year"].min()),
        year_max=int(df["year"].max()),
        duplicate_key_row_count=int(len(dataset.duplicate_key_rows)),
        capacity_fp_noise_count=int(dataset.capacity_fp_noise_count),
        areas_per_year=areas_per_year,
        countries_per_year=countries_per_year,
        sources_per_year=sources_per_year,
        null_rates_by_column=null_rates,
        early_stopping_areas=early_stopping,
    )


def _detect_series_breaks(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Detect total-generation jumps > 300% accompanied by fuels appearing or disappearing."""
    totals = (
        df.loc[df["electricity_source"] == "Total generation", ["area", "year", "generation_twh"]]
        .sort_values(["area", "year"])
        .copy()
    )
    totals["prev_year"] = totals.groupby("area")["year"].shift(1)
    totals["prev_gen"] = totals.groupby("area")["generation_twh"].shift(1)
    totals["is_consec"] = (totals["year"] - totals["prev_year"]) == 1

    valid = totals.loc[
        totals["is_consec"]
        & totals["prev_gen"].notna()
        & (totals["prev_gen"] > 0)
        & totals["generation_twh"].notna()
    ].copy()
    valid["pct_change"] = (
        (valid["generation_twh"] - valid["prev_gen"]) / valid["prev_gen"]
    ) * 100.0
    candidates = valid.loc[valid["pct_change"].abs() > 300.0]

    # Map (area, year) -> set of fuel sources with positive generation
    fuels_df = df.loc[
        (df["row_type"] == RowType.FUEL.value)
        & df["generation_twh"].notna()
        & (df["generation_twh"] > 0),
        ["area", "year", "electricity_source"],
    ]
    fuels_by_ay: dict[tuple[str, int], set[str]] = {}
    for area, year, src in fuels_df.itertuples(index=False):
        fuels_by_ay.setdefault((str(area), int(year)), set()).add(str(src))

    breaks: list[dict[str, Any]] = []
    for _, row in candidates.sort_values("pct_change", ascending=False).iterrows():
        area = str(row["area"])
        year = int(row["year"])
        prev_year = int(row["prev_year"])
        prev_fuels = fuels_by_ay.get((area, prev_year), set())
        curr_fuels = fuels_by_ay.get((area, year), set())
        appeared = sorted(curr_fuels - prev_fuels)
        disappeared = sorted(prev_fuels - curr_fuels)
        if appeared or disappeared:
            breaks.append(
                {
                    "area": area,
                    "from_year": prev_year,
                    "to_year": year,
                    "prev_gen_twh": _safe_float(row["prev_gen"], 3),
                    "curr_gen_twh": _safe_float(row["generation_twh"], 3),
                    "pct_change": _safe_float(row["pct_change"], 1),
                    "fuels_appeared": appeared,
                    "fuels_disappeared": disappeared,
                }
            )
    return breaks


def _detect_cap_falling_gen_rising(df: pd.DataFrame) -> list[dict[str, Any]]:
    """Detect single-fuel series where capacity drops >= 25% while generation rises >= 25%."""
    fuels = df.loc[
        (df["row_type"] == RowType.FUEL.value)
        & df["capacity_gw"].notna()
        & (df["capacity_gw"] >= 0.1)
        & df["generation_twh"].notna()
        & (df["generation_twh"] > 0),
        ["area", "year", "electricity_source", "capacity_gw", "generation_twh"],
    ].sort_values(["area", "electricity_source", "year"])

    findings: list[dict[str, Any]] = []
    for (area, src), g in fuels.groupby(["area", "electricity_source"], sort=False):
        if len(g) < 2:
            continue
        # Find peak historical capacity followed by a later lower capacity with higher generation
        max_cap_so_far = -1.0
        max_cap_year = None
        max_cap_gen = None
        best: dict[str, Any] | None = None
        for row in g.itertuples(index=False):
            yr = int(row.year)
            cap = float(row.capacity_gw)
            gen = float(row.generation_twh)
            if max_cap_so_far >= 0.1 and max_cap_gen is not None and max_cap_gen > 0:
                cap_change = (cap - max_cap_so_far) / max_cap_so_far
                gen_change = (gen - max_cap_gen) / max_cap_gen
                if cap_change <= -0.25 and gen_change >= 0.25 and gen >= 1.0:
                    ratio = gen / (cap * 8.76)
                    score = ratio
                    if best is None or score > best["_score"]:
                        best = {
                            "area": str(area),
                            "source": str(src),
                            "from_year": max_cap_year,
                            "to_year": yr,
                            "from_capacity_gw": round(max_cap_so_far, 2),
                            "to_capacity_gw": round(cap, 2),
                            "from_generation_twh": round(max_cap_gen, 3),
                            "to_generation_twh": round(gen, 3),
                            "to_cf_ratio": round(ratio, 2),
                            "_score": score,
                        }
            if cap > max_cap_so_far:
                max_cap_so_far = cap
                max_cap_year = yr
                max_cap_gen = gen
        if best is not None:
            best.pop("_score", None)
            findings.append(best)

    findings.sort(key=lambda x: x["to_cf_ratio"], reverse=True)
    return findings


def _build_issues_register(
    dataset: EmberDataset,
    coverage: CoverageSummary,
    settings: Settings,
) -> list[IssueRecord]:
    """Compute all 20 named checks in the Issues Register."""
    df = dataset.df
    countries_df = df.loc[df["area_type"] == COUNTRY_AREA_TYPE]
    regions_df = df.loc[df["area_type"] == REGION_AREA_TYPE]
    prov_year = settings.provisional_year
    rep_year = settings.latest_reported_year

    issues: list[IssueRecord] = []

    # 1. Incomplete latest year
    c_prov = countries_df.loc[
        (countries_df["year"] == prov_year)
        & (countries_df["electricity_source"] == "Total generation")
        & countries_df["generation_twh"].notna()
    ]
    c_rep = countries_df.loc[
        (countries_df["year"] == rep_year)
        & (countries_df["electricity_source"] == "Total generation")
        & countries_df["generation_twh"].notna()
    ]
    w_prov = regions_df.loc[
        (regions_df["area"] == "World")
        & (regions_df["year"] == prov_year)
        & (regions_df["electricity_source"] == "Total generation")
    ]
    c_prov_count = int(c_prov["area"].nunique())
    c_prov_sum = float(c_prov["generation_twh"].sum())
    w_prov_val = float(w_prov["generation_twh"].iloc[0]) if len(w_prov) > 0 else None
    gap_twh = (w_prov_val - c_prov_sum) if w_prov_val is not None else None
    gap_pct = (gap_twh / w_prov_val * 100.0) if (gap_twh is not None and w_prov_val) else None
    present_prov_countries = set(c_prov["area"].astype(str).tolist())
    missing_prov = (
        c_rep.loc[~c_rep["area"].astype(str).isin(present_prov_countries)]
        .sort_values("generation_twh", ascending=False)
        .head(6)
    )
    issues.append(
        IssueRecord(
            number=1,
            issue_id="latest_year_coverage",
            issue_type=IssueType.LIMITATION,
            severity=Severity.HIGH,
            title=f"Incomplete {prov_year} country coverage",
            description=(
                f"{prov_year} has country rows for only {c_prov_count} of {coverage.country_count} "
                f"countries/economies, while the World row includes Ember's estimates for the rest."
            ),
            row_count=int(len(df.loc[df["year"] == prov_year])),
            area_count=c_prov_count,
            metrics={
                "provisional_year": prov_year,
                "countries_present": c_prov_count,
                "countries_total": coverage.country_count,
                "countries_sum_twh": round(c_prov_sum, 3),
                "world_total_twh": _safe_float(w_prov_val, 3),
                "gap_twh": _safe_float(gap_twh, 3),
                "gap_pct": _safe_float(gap_pct, 2),
            },
            examples=[
                {
                    "area": str(r["area"]),
                    "last_year": rep_year,
                    f"gen_{rep_year}_twh": _safe_float(r["generation_twh"], 3),
                }
                for _, r in missing_prov.iterrows()
            ],
            recommendation=(
                f"Label {prov_year} as provisional, partly estimated, and incomplete. "
                "Use fixed-panel mode for year-over-year country comparisons."
            ),
        )
    )

    # 2. Countries/areas that stop early
    early = coverage.early_stopping_areas
    by_last_year: dict[int, int] = {}
    for item in early:
        by_last_year[item["last_year"]] = by_last_year.get(item["last_year"], 0) + 1
    issues.append(
        IssueRecord(
            number=2,
            issue_id="early_stopping_areas",
            issue_type=IssueType.LIMITATION,
            severity=Severity.MEDIUM,
            title="Areas whose series stop early",
            description=(
                f"{len(early)} areas end before {rep_year}. "
                "For example, Ukraine ends in 2022 because national data publication paused."
            ),
            area_count=len(early),
            metrics={"counts_by_last_year": dict(sorted(by_last_year.items()))},
            examples=early[:10],
            recommendation="Always display each area's last observation year in comparisons.",
        )
    )

    # 3. Series breaks
    breaks = _detect_series_breaks(df)
    issues.append(
        IssueRecord(
            number=3,
            issue_id="series_breaks",
            issue_type=IssueType.ANOMALY,
            severity=Severity.HIGH,
            title="Structural series breaks (>300% jump with fuel changes)",
            description=(
                "Consecutive-year Total generation jumps exceeding 300% accompanied by fuels "
                "appearing or disappearing indicate coverage/definition discontinuities "
                "(e.g., Germany 1989→1990)."
            ),
            row_count=len(breaks),
            area_count=len({b["area"] for b in breaks}),
            examples=breaks[:10],
            recommendation="Fit trends and forecasts only on the post-break segment.",
        )
    )

    # 4. Pre-2000 thin coverage
    pre_2000_df = df.loc[df["year"] < 2000]
    world_pre_2000 = int(
        pre_2000_df.loc[pre_2000_df["area"] == "World", "year"].nunique()
    )
    areas_85_89 = sorted(
        {coverage.areas_per_year[y] for y in range(1985, 1990) if y in coverage.areas_per_year}
    )
    areas_90_99 = sorted(
        {coverage.areas_per_year[y] for y in range(1990, 2000) if y in coverage.areas_per_year}
    )
    issues.append(
        IssueRecord(
            number=4,
            issue_id="pre_2000_thin_coverage",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.MEDIUM,
            title="Pre-2000 coverage too thin for global totals",
            description=(
                "Before 2000 the dataset covers only 22–52 areas, has no World row, "
                "and reports no capacity data."
            ),
            row_count=int(len(pre_2000_df)),
            metrics={
                "areas_1985_1989": areas_85_89,
                "areas_1990_1999": areas_90_99,
                "world_years_pre_2000": world_pre_2000,
            },
            recommendation="Do not present summed pre-2000 countries as world totals.",
        )
    )

    # 5. Incomplete source rows (<17 sources per area-year)
    ay_counts = df.groupby(["area", "year"])["electricity_source"].nunique()
    incomplete_ay = ay_counts.loc[ay_counts < 17]
    issues.append(
        IssueRecord(
            number=5,
            issue_id="incomplete_source_rows",
            issue_type=IssueType.LIMITATION,
            severity=Severity.LOW,
            title="Area-years with fewer than 17 source rows",
            description=(
                f"{int(len(incomplete_ay))} of {int(len(ay_counts))} area-years have fewer than "
                "17 source rows. A missing row is not the same as a reported zero."
            ),
            row_count=int(len(incomplete_ay)),
            metrics={
                "total_area_years": int(len(ay_counts)),
                "incomplete_area_years": int(len(incomplete_ay)),
                "pct_incomplete": round(len(incomplete_ay) / len(ay_counts) * 100.0, 2)
                if len(ay_counts) > 0
                else 0.0,
            },
            examples=[
                {"area": str(area), "year": int(year), "source_count": int(cnt)}
                for (area, year), cnt in incomplete_ay.sort_values().head(5).items()
            ],
            recommendation="Preserve nulls and absent rows separately from reported zeros.",
        )
    )

    # 6. Impossible capacity factor (>100%, cap >= 0.1 GW)
    cf_bad = df.loc[df["flag_impossible_cf_derived"]].copy()
    cf_fuel_cnt = int((cf_bad["row_type"] == RowType.FUEL.value).sum())
    cf_sub_cnt = int((cf_bad["row_type"] == RowType.SUBTOTAL.value).sum())
    cf_tot_cnt = int((cf_bad["row_type"] == RowType.TOTAL.value).sum())
    cf_top = cf_bad.sort_values("capacity_factor_ratio_derived", ascending=False).head(6)
    issues.append(
        IssueRecord(
            number=6,
            issue_id="impossible_capacity_factor",
            issue_type=IssueType.ANOMALY,
            severity=Severity.HIGH,
            title="Generation exceeds annual capacity maximum (CF > 100%)",
            description=(
                f"{int(len(cf_bad))} rows (with capacity >= {settings.capacity_min_gw_for_cf} GW) "
                "report more generation than running full capacity all 8,760 hours of the year."
            ),
            row_count=int(len(cf_bad)),
            area_count=int(cf_bad["area"].nunique()),
            metrics={
                "fuel_rows": cf_fuel_cnt,
                "subtotal_rows": cf_sub_cnt,
                "total_rows": cf_tot_cnt,
            },
            examples=[
                {
                    "area": str(r["area"]),
                    "year": int(r["year"]),
                    "source": str(r["electricity_source"]),
                    "generation_twh": _safe_float(r["generation_twh"], 3),
                    "capacity_gw": _safe_float(r["capacity_gw"], 2),
                    "utilisation_ratio": _safe_float(r["capacity_factor_ratio_derived"], 2),
                }
                for _, r in cf_top.iterrows()
            ],
            recommendation=(
                "Flag these rows and call the metric a 'rough annual utilisation proxy', "
                "never a verified capacity factor."
            ),
        )
    )

    # 7. Capacity falling while generation rises
    cap_fall = _detect_cap_falling_gen_rising(df)
    issues.append(
        IssueRecord(
            number=7,
            issue_id="capacity_falling_generation_rising",
            issue_type=IssueType.ANOMALY,
            severity=Severity.MEDIUM,
            title="Capacity falls while generation rises strongly",
            description=(
                "Single-fuel series where capacity falls >=25% from an earlier peak (>=0.1 GW) "
                "while generation rises >=25% (to >=1.0 TWh), e.g., Japan Bioenergy (2000→2014)."
            ),
            row_count=len(cap_fall),
            area_count=len({x["area"] for x in cap_fall}),
            examples=cap_fall[:6],
            recommendation="Cross-check national capacity reporting scope before interpreting.",
        )
    )

    # 8. Generation with zero capacity
    gz = df.loc[df["flag_gen_with_zero_cap_derived"]].copy()
    gz_top = gz.sort_values("generation_twh", ascending=False).head(6)
    issues.append(
        IssueRecord(
            number=8,
            issue_id="generation_with_zero_capacity",
            issue_type=IssueType.ANOMALY,
            severity=Severity.HIGH,
            title=f"Generation > {settings.gen_zero_cap_threshold_twh} TWh with zero capacity",
            description=(
                f"{int(len(gz))} rows report meaningful generation against exactly 0 GW capacity. "
                "A likely cause is multi-fuel/co-firing capacity booked under gas."
            ),
            row_count=int(len(gz)),
            area_count=int(gz["area"].nunique()),
            examples=[
                {
                    "area": str(r["area"]),
                    "year": int(r["year"]),
                    "source": str(r["electricity_source"]),
                    "generation_twh": _safe_float(r["generation_twh"], 3),
                    "capacity_gw": _safe_float(r["capacity_gw"], 2),
                }
                for _, r in gz_top.iterrows()
            ],
            recommendation="Exclude zero-capacity rows from utilisation ratios and flag in UI.",
        )
    )

    # 9. Capacity missingness
    cap_eligible = df.loc[~df["row_type"].isin([RowType.TRADE.value, RowType.DEMAND.value])]
    miss_pre2000 = (
        float(cap_eligible.loc[cap_eligible["year"] < 2000, "capacity_gw"].isna().mean()) * 100.0
    )
    miss_2000_rep = float(
        cap_eligible.loc[
            (cap_eligible["year"] >= 2000) & (cap_eligible["year"] <= rep_year), "capacity_gw"
        ]
        .isna()
        .mean()
    ) * 100.0
    miss_prov = (
        float(cap_eligible.loc[cap_eligible["year"] == prov_year, "capacity_gw"].isna().mean())
        * 100.0
    )
    issues.append(
        IssueRecord(
            number=9,
            issue_id="capacity_missingness",
            issue_type=IssueType.LIMITATION,
            severity=Severity.MEDIUM,
            title=f"Capacity absent pre-2000 and higher missingness in {prov_year}",
            description=(
                f"Excluding trade and demand rows, capacity is {miss_pre2000:.1f}% missing "
                f"pre-2000, {miss_2000_rep:.1f}% missing in 2000–{rep_year}, "
                f"and {miss_prov:.1f}% missing in {prov_year}."
            ),
            row_count=int(cap_eligible["capacity_gw"].isna().sum()),
            metrics={
                "missing_pct_pre_2000": round(miss_pre2000, 2),
                f"missing_pct_2000_{rep_year}": round(miss_2000_rep, 2),
                f"missing_pct_{prov_year}": round(miss_prov, 2),
            },
            recommendation=(
                "Never fill missing capacity with zero; display missingness alongside charts."
            ),
        )
    )

    # 10–13: Documented methodology limitations
    issues.append(
        IssueRecord(
            number=10,
            issue_id="mixed_capacity_definitions",
            issue_type=IssueType.LIMITATION,
            severity=Severity.MEDIUM,
            title="Mixed capacity definitions (gross vs net, AC vs DC)",
            description=(
                "Per Ember's methodology, coal and gas report gross capacity while other sources "
                "report net capacity, and solar mixes AC and DC ratings across countries."
            ),
            recommendation="Avoid ranking countries on capacity factors without caveats.",
        )
    )
    issues.append(
        IssueRecord(
            number=11,
            issue_id="bioenergy_emissions_understated",
            issue_type=IssueType.LIMITATION,
            severity=Severity.MEDIUM,
            title="Bioenergy lifecycle emissions likely understated",
            description=(
                "Ember documents that its bioenergy emission factor is very likely a significant "
                "underestimate. Bioenergy is included in both Renewables and Clean."
            ),
            recommendation="Always clarify whether Clean/Renewables KPIs include bioenergy.",
        )
    )
    issues.append(
        IssueRecord(
            number=12,
            issue_id="static_gas_factors_methane_gwp",
            issue_type=IssueType.LIMITATION,
            severity=Severity.MEDIUM,
            title="Static 2017 gas factors and 100-year methane GWP of 21",
            description=(
                "Gas emission factors are fixed to 2017 values and upstream methane uses a "
                "100-year multiplier of 21; shorter-term climate impact would be higher."
            ),
            recommendation="Note modelled lifecycle factor assumptions in the Emissions view.",
        )
    )
    issues.append(
        IssueRecord(
            number=13,
            issue_id="chp_asymmetry_gas_vs_coal",
            issue_type=IssueType.LIMITATION,
            severity=Severity.LOW,
            title="Combined heat and power (CHP) treated differently for gas vs coal",
            description=(
                "Gas emission factors account for combined heat and power, whereas coal factors "
                "do not, which can bias direct gas-versus-coal intensity comparisons."
            ),
            recommendation="Reference methodology caveats when comparing gas and coal intensities.",
        )
    )

    # 14. Wide gas intensity range
    gas_ei = df.loc[
        (df["electricity_source"] == "Gas") & df["emissions_intensity_gco2e_per_kwh"].notna()
    ]
    coal_ei = df.loc[
        (df["electricity_source"] == "Coal") & df["emissions_intensity_gco2e_per_kwh"].notna()
    ]
    gas_gt_1100 = gas_ei.loc[gas_ei["emissions_intensity_gco2e_per_kwh"] > 1100.0]
    gas_top = gas_gt_1100.sort_values("emissions_intensity_gco2e_per_kwh", ascending=False).head(5)
    issues.append(
        IssueRecord(
            number=14,
            issue_id="wide_gas_intensity_range",
            issue_type=IssueType.ANOMALY,
            severity=Severity.MEDIUM,
            title="Wide gas emissions intensity range (>1,100 gCO2e/kWh)",
            description=(
                "Gas intensity spans "
                f"{_safe_float(gas_ei['emissions_intensity_gco2e_per_kwh'].min(), 1)} to "
                f"{_safe_float(gas_ei['emissions_intensity_gco2e_per_kwh'].max(), 1)} gCO2e/kWh; "
                f"{int(len(gas_gt_1100))} gas rows exceed 1,100, above the highest coal value "
                f"({_safe_float(coal_ei['emissions_intensity_gco2e_per_kwh'].max(), 1)})."
            ),
            row_count=int(len(gas_gt_1100)),
            area_count=int(gas_gt_1100["area"].nunique()),
            metrics={
                "gas_min": _safe_float(gas_ei["emissions_intensity_gco2e_per_kwh"].min(), 3),
                "gas_max": _safe_float(gas_ei["emissions_intensity_gco2e_per_kwh"].max(), 3),
                "gas_rows_gt_1100": int(len(gas_gt_1100)),
                "coal_max": _safe_float(coal_ei["emissions_intensity_gco2e_per_kwh"].max(), 3),
            },
            examples=[
                {
                    "area": str(r["area"]),
                    "year": int(r["year"]),
                    "gas_intensity": _safe_float(r["emissions_intensity_gco2e_per_kwh"], 2),
                    "generation_twh": _safe_float(r["generation_twh"], 3),
                }
                for _, r in gas_top.iterrows()
            ],
            recommendation="Highlight high-intensity gas outliers as questions for Ember.",
        )
    )

    # 15. Double counting source hierarchy
    non_fuel_rows = df.loc[df["row_type"] != RowType.FUEL.value]
    issues.append(
        IssueRecord(
            number=15,
            issue_id="double_counting_source_hierarchy",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.HIGH,
            title="Overlapping fuels, subtotals, total, trade and demand in one column",
            description=(
                "Summing all 17 Electricity source labels counts the same electricity many times. "
                "Always select exactly one level (e.g., the 9 fuels, or Fossil + Clean)."
            ),
            row_count=int(len(non_fuel_rows)),
            recommendation="Enforce row_type filtering in every backend query.",
        )
    )

    # 16. Misleading Is aggregated source flag
    net_imp_false = df.loc[
        (df["electricity_source"] == "Net imports") & (~df["is_aggregated_source"])
    ]
    issues.append(
        IssueRecord(
            number=16,
            issue_id="misleading_is_aggregated_flag",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.HIGH,
            title="Is aggregated source = FALSE still keeps Net imports",
            description=(
                f"All {int(len(net_imp_false))} Net imports rows are marked FALSE. "
                "Filtering on FALSE alone sums fuels + Net imports = Demand, not Total generation."
            ),
            row_count=int(len(net_imp_false)),
            recommendation=(
                "Always filter by row_type == 'fuel', never by Is aggregated source alone."
            ),
        )
    )

    # 17. Extreme or negative-base percent changes
    extreme_yoy = df.loc[df["flag_extreme_yoy_pct_derived"]]
    neg_imports = df.loc[
        (df["row_type"] == RowType.TRADE.value)
        & df["generation_twh"].notna()
        & (df["generation_twh"] < 0)
    ]
    norway_2020 = df.loc[
        (df["area"] == "Norway")
        & (df["year"] == 2020)
        & (df["electricity_source"] == "Net imports")
    ]
    examples_17 = [
        {
            "area": str(r["area"]),
            "year": int(r["year"]),
            "source": str(r["electricity_source"]),
            "yoy_pct": _safe_float(r["generation_yoy_pct"], 1),
        }
        for _, r in extreme_yoy.reindex(
            extreme_yoy["generation_yoy_pct"].abs().sort_values(ascending=False).index
        )
        .head(4)
        .iterrows()
    ]
    if len(norway_2020) > 0:
        nr = norway_2020.iloc[0]
        examples_17.append(
            {
                "area": "Norway",
                "year": 2020,
                "source": "Net imports",
                "yoy_pct": _safe_float(nr["generation_yoy_pct"], 1),
                "note": "Sign-flip example",
            }
        )
    issues.append(
        IssueRecord(
            number=17,
            issue_id="extreme_or_negative_base_yoy_pct",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.MEDIUM,
            title="Extreme percent changes (>500%) and negative-base Net imports",
            description=(
                f"{int(len(extreme_yoy))} rows exceed 500% in |Generation YoY %| and "
                f"{int(len(neg_imports))} Net imports rows are negative (net exporters)."
            ),
            row_count=int(len(extreme_yoy)),
            metrics={
                "rows_abs_yoy_pct_gt_500": int(len(extreme_yoy)),
                "negative_net_imports_rows": int(len(neg_imports)),
                "blank_gen_yoy_pct_rows": int(df["generation_yoy_pct"].isna().sum()),
            },
            examples=examples_17,
            recommendation="Suppress percent change when base < 1 TWh or on Net imports.",
        )
    )

    # 18. Tiny systems distort shares
    tiny_ay = df.loc[df["flag_tiny_system_derived"], ["area", "year"]].drop_duplicates()
    palestine_2000 = df.loc[
        (df["area"] == "Palestine")
        & (df["year"] == 2000)
        & (df["electricity_source"] == "Demand")
    ]
    examples_18: list[dict[str, Any]] = []
    if len(palestine_2000) > 0:
        pr = palestine_2000.iloc[0]
        examples_18.append(
            {
                "area": "Palestine",
                "year": 2000,
                "source": "Demand",
                "demand_share_pct": _safe_float(pr["share_of_generation_pct"], 1),
                "total_gen_twh": _safe_float(pr["area_total_generation_twh_derived"], 3),
            }
        )
    issues.append(
        IssueRecord(
            number=18,
            issue_id="tiny_system_share_distortion",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.MEDIUM,
            title=f"Tiny systems (< {settings.tiny_system_threshold_twh} TWh) distort shares",
            description=(
                f"{int(len(tiny_ay))} area-years generate under "
                f"{settings.tiny_system_threshold_twh} TWh. "
                "Rounding and imports produce extreme shares and percentages."
            ),
            row_count=int(len(tiny_ay)),
            area_count=int(tiny_ay["area"].nunique()),
            examples=examples_18,
            recommendation=(
                "Exclude tiny systems from default percentage/share rankings with a toggle."
            ),
        )
    )

    # 19. Group flags do not rebuild group totals & are static over time
    non_static_flags: list[str] = []
    for flag_col in GROUP_FLAG_COLUMNS:
        nunique_per_area = countries_df.groupby("area")[flag_col].nunique()
        if (nunique_per_area > 1).any():
            non_static_flags.append(flag_col)

    g20_c_2024 = countries_df.loc[
        (countries_df["year"] == rep_year)
        & (countries_df["electricity_source"] == "Total generation")
        & countries_df["g20_member"]
    ]
    g20_r_2024 = regions_df.loc[
        (regions_df["area"] == "G20")
        & (regions_df["year"] == rep_year)
        & (regions_df["electricity_source"] == "Total generation")
    ]
    g20_c_sum = float(g20_c_2024["generation_twh"].sum()) if len(g20_c_2024) > 0 else None
    g20_r_val = float(g20_r_2024["generation_twh"].iloc[0]) if len(g20_r_2024) > 0 else None
    timor_present = bool((df["area"] == "Timor-Leste").any())
    croatia_eu_1990 = df.loc[
        (df["area"] == "Croatia") & (df["year"] == 1990), "eu_member"
    ]
    croatia_1990_val = bool(croatia_eu_1990.iloc[0]) if len(croatia_eu_1990) > 0 else None
    issues.append(
        IssueRecord(
            number=19,
            issue_id="group_flags_vs_region_totals",
            issue_type=IssueType.USER_TRAP,
            severity=Severity.HIGH,
            title="Group flags are static current membership and do not rebuild region rows",
            description=(
                "EU, OECD, G20, G7, and ASEAN flags apply current membership to every year "
                "and do not sum to the published region rows."
            ),
            metrics={
                "non_static_flag_columns": non_static_flags,
                "g20_flagged_country_count": int(g20_c_2024["area"].nunique()),
                f"g20_countries_sum_{rep_year}_twh": _safe_float(g20_c_sum, 3),
                f"g20_region_row_{rep_year}_twh": _safe_float(g20_r_val, 3),
                "timor_leste_present": timor_present,
                "croatia_eu_member_in_1990": croatia_1990_val,
            },
            recommendation=(
                "Always label membership flags as 'current membership' and use published "
                "region rows for historical group totals."
            ),
        )
    )

    # 20. Missing provenance status column (product idea)
    issues.append(
        IssueRecord(
            number=20,
            issue_id="missing_provenance_status_column",
            issue_type=IssueType.PRODUCT_IDEA,
            severity=Severity.INFO,
            title="No row-level provenance status column",
            description=(
                "The CSV has no column marking whether each value is reported, estimated, "
                "or carried forward, or whether generation is gross vs net."
            ),
            recommendation=(
                "Suggest adding row-level provenance tags to future Ember releases; "
                "meanwhile, mark the entire latest year as provisional."
            ),
        )
    )

    return issues


def run_validation(dataset: EmberDataset, settings: Settings) -> ValidationReport:
    """Run all reconciliation, non-negativity, coverage, and issues-register checks."""
    df = dataset.df
    reconciliation_checks = _build_reconciliation_checks(df, settings)
    yoy_reconciliation = _build_yoy_reconciliation(df, settings)
    non_negativity_checks = _build_non_negativity_checks(df)
    coverage = _build_coverage_summary(dataset, settings)
    issues_register = _build_issues_register(dataset, coverage, settings)

    all_passed = (
        all(c.passed for c in reconciliation_checks)
        and yoy_reconciliation.passed
        and all(c.passed for c in non_negativity_checks)
    )

    return ValidationReport(
        provenance=dataset.provenance.model_dump(mode="json"),
        generated_at_utc=datetime.now(UTC).isoformat(),
        methodology_url=EMBER_METHODOLOGY_URL,
        dataset_url=EMBER_DATASET_URL,
        license=EMBER_LICENSE,
        disclaimer=DISCLAIMER,
        coverage=coverage,
        reconciliation_checks=reconciliation_checks,
        yoy_reconciliation=yoy_reconciliation,
        non_negativity_checks=non_negativity_checks,
        issues_register=issues_register,
        all_reconciliations_passed=all_passed,
    )
