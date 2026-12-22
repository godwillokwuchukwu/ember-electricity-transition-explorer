"""Deterministic handlers for the 20 energy-transition analytical questions."""

from __future__ import annotations

import math
from typing import Any

import pandas as pd

from app.config import (
    COUNTRY_AREA_TYPE,
    FUEL_SOURCES,
    GROUP_FLAG_COLUMNS,
    SOURCE_ROLE_MAP,
    RowType,
    Settings,
)
from app.ingestion import EmberRepository
from app.schemas import AskDataRequest, AskDataResponse, AskPreset, RowsUsedInfo

from .analytics_utils import (
    build_coverage_info,
    compute_fixed_panel_comparison,
    safe_float,
    validate_area,
    validate_year,
    validate_year_range,
)
from .errors import ApiValidationError

_CLEAN_FUELS: tuple[str, ...] = (
    "Hydro",
    "Wind",
    "Solar",
    "Bioenergy",
    "Other renewables",
    "Nuclear",
)

DEEP_DIVE_20_PRESETS: tuple[AskPreset, ...] = (
    AskPreset(
        id="q01_clean_vs_demand",
        number=1,
        category="deep_dive_20",
        group="Transition & Mix",
        answerability="answered",
        label="Is clean generation growth keeping pace with demand?",
        guidance=(
            "Compare absolute clean-generation gains with demand growth, "
            "by year and geography."
        ),
        question_type="clean_vs_demand_growth",
        defaults={"area": "World", "start_year": 2015, "end_year": 2024},
    ),
    AskPreset(
        id="q02_fossil_growing_abs",
        number=2,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="answered",
        label="Where is fossil generation still growing in absolute terms?",
        guidance="Share can fall while TWh rises; separate scale from mix.",
        question_type="fossil_growing_absolute",
        defaults={"area_scope": "countries", "start_year": 2015, "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q03_emissions_drivers",
        number=3,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="answered",
        label="Which countries are driving global emissions change?",
        guidance=(
            "Decompose the net change into area and source contributions; "
            "avoid summing regional rows with countries."
        ),
        question_type="emissions_change_drivers",
        defaults={"area_scope": "countries", "start_year": 2015, "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q04_coal_persistence",
        number=4,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="answered",
        label="Are coal declines persistent or temporary?",
        guidance="Identify trend breaks and recoveries, and compare generation against capacity.",
        question_type="coal_decline_persistence",
        defaults={"area": "World", "start_year": 2000, "end_year": 2024},
    ),
    AskPreset(
        id="q05_gas_vs_coal",
        number=5,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="caveated",
        label="Does gas displace coal or add to total fossil generation?",
        guidance=(
            "Test both source-level changes and total fossil output; "
            "causal claims need additional evidence."
        ),
        question_type="gas_vs_coal_displacement",
        defaults={"area": "World", "start_year": 2015, "end_year": 2024},
    ),
    AskPreset(
        id="q06_solar_abs_vs_pct",
        number=6,
        category="deep_dive_20",
        group="Transition & Mix",
        answerability="answered",
        label="Where is solar growth fastest in TWh versus percentage terms?",
        guidance=(
            "Present absolute and relative rankings together and "
            "suppress tiny-baseline distortions."
        ),
        question_type="solar_growth_abs_vs_pct",
        defaults={"area_scope": "countries", "start_year": 2015, "end_year": 2024, "top_n": 5},
    ),
    AskPreset(
        id="q07_wind_solar_intensity",
        number=7,
        category="deep_dive_20",
        group="Transition & Mix",
        answerability="answered",
        label="Is wind/solar growth translating into lower power-sector intensity?",
        guidance=(
            "Compare mix changes with weighted emissions intensity, "
            "while accounting for hydro and nuclear changes."
        ),
        question_type="wind_solar_vs_intensity",
        defaults={"area": "World", "start_year": 2015, "end_year": 2024},
    ),
    AskPreset(
        id="q08_high_re_high_em",
        number=8,
        category="deep_dive_20",
        group="Transition & Mix",
        answerability="answered",
        label="Which regions have the largest renewable shares but still high emissions?",
        guidance="Separate share from total system size and source composition.",
        question_type="high_renewable_high_emissions",
        defaults={"area_scope": "regions", "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q09_cap_vs_gen_growth",
        number=9,
        category="deep_dive_20",
        group="Capacity & Grid",
        answerability="caveated",
        label="Where is installed capacity growing faster than generation?",
        guidance=(
            "Examine implied capacity factors carefully; "
            "align definitions and annual capacity timing first."
        ),
        question_type="capacity_vs_generation_growth",
        defaults={
            "area_scope": "countries",
            "source": "Solar",
            "start_year": 2015,
            "end_year": 2024,
            "top_n": 10,
        },
    ),
    AskPreset(
        id="q10_cap_added_fossil_up",
        number=10,
        category="deep_dive_20",
        group="Capacity & Grid",
        answerability="caveated",
        label="Are countries adding capacity without reducing fossil generation?",
        guidance=(
            "Compare clean capacity additions and fossil TWh; "
            "this is a planning question, not proof of curtailment."
        ),
        question_type="capacity_added_fossil_unchanged",
        defaults={"area_scope": "countries", "start_year": 2015, "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q11_hydro_variability",
        number=11,
        category="deep_dive_20",
        group="Capacity & Grid",
        answerability="caveated",
        label="How much does hydropower variability explain annual clean-share volatility?",
        guidance="Compare hydro and weather-related external data where possible.",
        question_type="hydro_variability_clean_volatility",
        defaults={"area": "World", "start_year": 2000, "end_year": 2024},
    ),
    AskPreset(
        id="q12_decoupling",
        number=12,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="answered",
        label="Are power-sector emissions decoupling from electricity generation?",
        guidance=(
            "Track emissions per TWh and total output; "
            "distinguish intensity improvement from absolute reductions."
        ),
        question_type="emissions_generation_decoupling",
        defaults={"area": "World", "start_year": 2015, "end_year": 2024},
    ),
    AskPreset(
        id="q13_import_dependent",
        number=13,
        category="deep_dive_20",
        group="Capacity & Grid",
        answerability="caveated",
        label="How do import-dependent systems appear in the transition?",
        guidance=(
            "Use Net imports and Demand alongside domestic generation; "
            "imported electricity emissions may be allocated differently."
        ),
        question_type="import_dependent_systems",
        defaults={"area_scope": "countries", "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q14_oecd_g20_blocs",
        number=14,
        category="deep_dive_20",
        group="Data & Scope",
        answerability="caveated",
        label="Do OECD/non-OECD or G20/non-G20 patterns differ?",
        guidance=(
            "First establish the membership flags' time semantics "
            "and avoid current-membership bias."
        ),
        question_type="bloc_patterns_oecd_g20",
        defaults={"start_year": 2015, "end_year": 2024},
    ),
    AskPreset(
        id="q15_transition_inequality",
        number=15,
        category="deep_dive_20",
        group="Data & Scope",
        answerability="external_data_required",
        label="How unequal is the transition across geographies?",
        guidance=(
            "Compare per-capita or demand-normalized measures using "
            "population/demand data not present here."
        ),
        question_type="transition_inequality_per_capita",
        defaults={"end_year": 2024},
    ),
    AskPreset(
        id="q16_high_clean_headroom",
        number=16,
        category="deep_dive_20",
        group="Capacity & Grid",
        answerability="caveated",
        label="Which countries have high clean shares but low clean capacity headroom?",
        guidance=(
            "Pair source shares and capacity; validate source completeness "
            "and operational constraints externally."
        ),
        question_type="high_clean_low_headroom",
        defaults={"area_scope": "countries", "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q17_bioenergy_materiality",
        number=17,
        category="deep_dive_20",
        group="Data & Scope",
        answerability="answered",
        label=(
            "Are bioenergy emissions intensity and accounting assumptions "
            "material to clean totals?"
        ),
        guidance=(
            "Explain the category definition; report bioenergy separately "
            "rather than assume zero-carbon."
        ),
        question_type="bioenergy_materiality_in_clean",
        defaults={"area": "World", "end_year": 2024, "top_n": 10},
    ),
    AskPreset(
        id="q18_progress_vs_coverage",
        number=18,
        category="deep_dive_20",
        group="Data & Scope",
        answerability="answered",
        label="How much of apparent recent progress is estimation or release coverage?",
        guidance=(
            "Recompute global/regional trends on a fixed panel of areas "
            "and compare with full-coverage totals."
        ),
        question_type="progress_vs_coverage_effect",
        defaults={"start_year": 2024, "end_year": 2025},
    ),
    AskPreset(
        id="q19_gen_vs_em_share",
        number=19,
        category="deep_dive_20",
        group="Emissions & Coal/Gas",
        answerability="answered",
        label="Are generation shares and emissions shares aligned by fuel?",
        guidance=(
            "Identify fuels whose emissions share exceeds generation share, "
            "then inspect definitions and mix."
        ),
        question_type="gen_vs_emissions_share_alignment",
        defaults={"area": "World", "end_year": 2024},
    ),
    AskPreset(
        id="q20_target_alignment",
        number=20,
        category="deep_dive_20",
        group="Data & Scope",
        answerability="external_data_required",
        label="Do target-setting regions appear on track?",
        guidance=(
            "Targets are not in this file; join a dated target source and test "
            "whether observed trajectories align, with uncertainty clearly stated."
        ),
        question_type="target_alignment_check",
        defaults={"start_year": 2015, "end_year": 2024},
    ),
)

DEEP_DIVE_20_TYPES: tuple[str, ...] = tuple(p.question_type for p in DEEP_DIVE_20_PRESETS)


def _area_meta(df: pd.DataFrame, area: str) -> tuple[str, int]:
    sub = df.loc[df["area"] == area]
    return str(sub["area_type"].iloc[0]), int(sub["year"].max())


def _single_cov(
    df: pd.DataFrame,
    settings: Settings,
    area: str,
    start_year: int | None,
    end_year: int | None,
    *,
    fp_used: bool = False,
    fp_cnt: int | None = None,
) -> tuple[Any, str]:
    area_type, last_obs = _area_meta(df, area)
    cov = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if area_type == COUNTRY_AREA_TYPE else 0,
        year_min=start_year,
        year_max=end_year,
        fixed_panel_applied=fp_used,
        fixed_panel_country_count=fp_cnt,
        area_last_years={area: last_obs},
    )
    return cov, area_type


def _clean_cap_by_area_year(cdf: pd.DataFrame, year: int) -> tuple[pd.Series, str]:
    """Return Clean capacity (GW) indexed by area, falling back to clean fuels sum."""
    clean_rows = cdf.loc[
        (cdf["year"] == year)
        & (cdf["electricity_source"] == "Clean")
        & cdf["capacity_gw"].notna()
    ]
    if not clean_rows.empty:
        return (
            clean_rows.drop_duplicates("area").set_index("area")["capacity_gw"].astype(float),
            "Ember Clean subtotal capacity_gw",
        )
    fuel_rows = cdf.loc[
        (cdf["year"] == year)
        & (cdf["electricity_source"].isin(list(_CLEAN_FUELS)))
        & cdf["capacity_gw"].notna()
    ]
    if fuel_rows.empty:
        return pd.Series(dtype=float), "no non-null clean capacity rows"
    return (
        fuel_rows.groupby("area")["capacity_gw"].sum().astype(float),
        "sum of non-null clean fuel capacity_gw (Clean subtotal null)",
    )


def _check_diff_years(start_year: int, end_year: int) -> None:
    if start_year == end_year:
        raise ApiValidationError(
            error_code="identical_years",
            message="start_year and end_year must differ to measure change.",
        )


def _no_data(
    settings: Settings,
    qtype: str,
    label: str,
    note: str,
    *,
    area: str = "World",
    start_year: int | None = None,
    end_year: int | None = None,
) -> AskDataResponse:
    cov = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=0,
        year_min=start_year,
        year_max=end_year,
    )
    return AskDataResponse(
        status="unanswerable",
        question_type=qtype,
        question_label=label,
        answer_text="This question can't be answered for the selected parameters.",
        calculation="No calculation performed due to missing overlapping observations.",
        comparison_years={"start_year": start_year, "end_year": end_year},
        geography={"area": area, "area_scope": None},
        rows_used=RowsUsedInfo(role="none", sources=[], row_count=0, area_scope="none"),
        missing_data_note=note,
        caveats=["Try expanding the year range or selecting a different area."],
        coverage=cov,
        units={},
    )


def _q01_clean_vs_demand(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(["Clean", "Demand"]))
        & (df["year"] >= req.start_year)
        & (df["year"] <= req.end_year)
    ]
    piv = sub.pivot_table(
        index="year", columns="electricity_source", values="generation_twh", aggfunc="first"
    ).sort_index()
    if (
        "Clean" not in piv.columns
        or "Demand" not in piv.columns
        or req.start_year not in piv.index
        or req.end_year not in piv.index
    ):
        return _no_data(
            settings,
            "clean_vs_demand_growth",
            "Clean vs demand growth",
            f"{req.area} lacks Clean and Demand rows for {req.start_year} and {req.end_year}.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    c_start = float(piv.loc[req.start_year, "Clean"])
    c_end = float(piv.loc[req.end_year, "Clean"])
    d_start = float(piv.loc[req.start_year, "Demand"])
    d_end = float(piv.loc[req.end_year, "Demand"])
    d_clean = c_end - c_start
    d_dem = d_end - d_start
    ratio = (d_clean / d_dem * 100.0) if d_dem > 0 else None

    rows: list[dict[str, Any]] = []
    kept_pace = 0
    yoy_years = 0
    years = sorted(int(y) for y in piv.index.tolist())
    for i in range(1, len(years)):
        y0, y1 = years[i - 1], years[i]
        cy0, cy1 = piv.loc[y0, "Clean"], piv.loc[y1, "Clean"]
        dy0, dy1 = piv.loc[y0, "Demand"], piv.loc[y1, "Demand"]
        if pd.isna(cy0) or pd.isna(cy1) or pd.isna(dy0) or pd.isna(dy1):
            continue
        dc = float(cy1 - cy0)
        dd = float(dy1 - dy0)
        pace = dc >= dd
        if pace:
            kept_pace += 1
        yoy_years += 1
        rows.append(
            {
                "year": y1,
                "clean_yoy_twh": round(dc, 2),
                "demand_yoy_twh": round(dd, 2),
                "gap_twh": round(dc - dd, 2),
                "clean_covered_demand": pace,
            }
        )

    ratio_txt = f"{ratio:.1f}% of demand growth" if ratio is not None else "n/a (non-positive)"
    verdict = "kept pace with or outpaced" if d_clean >= d_dem else "lagged"
    answer = (
        f"In {req.area} ({req.start_year}→{req.end_year}), Clean grew {d_clean:+,.1f} TWh vs "
        f"Demand {d_dem:+,.1f} TWh ({ratio_txt}) — clean growth {verdict} demand. "
        f"Year by year, clean gains met or exceeded demand gains in {kept_pace} of {yoy_years} "
        "annual transitions."
    )
    cov, area_type = _single_cov(df, settings, req.area, req.start_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="clean_vs_demand_growth",
        question_label="Clean generation vs demand growth",
        answer_text=answer,
        calculation=(
            "delta_clean = Clean(end) − Clean(start); delta_demand = Demand(end) − Demand(start); "
            "coverage_ratio_pct = delta_clean / delta_demand × 100 (when delta_demand > 0)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="subtotal+demand",
            sources=["Clean", "Demand"],
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows[::-1],
        caveats=[
            "Clean = Renewables + Nuclear (includes Bioenergy).",
            "Demand = Total generation + Net imports (equals Total generation for World).",
        ],
        coverage=cov,
        units={"generation": "TWh", "coverage_ratio": "%"},
    )


def _q02_fossil_growing_abs(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    sub = cdf.loc[
        (cdf["electricity_source"] == "Fossil")
        & (cdf["year"].isin([req.start_year, req.end_year]))
    ]
    s_df = sub.loc[sub["year"] == req.start_year].drop_duplicates("area").set_index("area")
    e_df = sub.loc[sub["year"] == req.end_year].drop_duplicates("area").set_index("area")
    shared = sorted(set(s_df.index) & set(e_df.index))
    rows: list[dict[str, Any]] = []
    paradox_cnt = 0
    for area in shared:
        g0, g1 = s_df.loc[area, "generation_twh"], e_df.loc[area, "generation_twh"]
        if pd.isna(g0) or pd.isna(g1):
            continue
        dg = float(g1 - g0)
        if dg <= 0:
            continue
        sh0 = safe_float(s_df.loc[area, "share_of_generation_pct"], 2)
        sh1 = safe_float(e_df.loc[area, "share_of_generation_pct"], 2)
        dsh = round(sh1 - sh0, 2) if (sh0 is not None and sh1 is not None) else None
        paradox = bool(dsh is not None and dsh < 0)
        if paradox:
            paradox_cnt += 1
        rows.append(
            {
                "area": area,
                "start_fossil_twh": round(float(g0), 2),
                "end_fossil_twh": round(float(g1), 2),
                "delta_fossil_twh": round(dg, 2),
                "delta_fossil_share_pp": dsh,
                "share_fell_while_twh_rose": paradox,
            }
        )

    rows.sort(key=lambda r: r["delta_fossil_twh"], reverse=True)
    top_rows = rows[: req.top_n]
    top_txt = ", ".join(f"{r['area']} (+{r['delta_fossil_twh']:,.1f} TWh)" for r in top_rows[:5])
    answer = (
        f"Across {len(shared)} fixed-panel countries ({req.start_year}→{req.end_year}), "
        f"{len(rows)} increased absolute Fossil generation. In {paradox_cnt} of them, Fossil "
        f"share (%) fell even while Fossil TWh rose. Largest increases: {top_txt or 'none'}."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(shared),
        country_count=len(shared),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=len(shared),
    )
    return AskDataResponse(
        status="answered",
        question_type="fossil_growing_absolute",
        question_label="Countries with rising absolute fossil generation",
        answer_text=answer,
        calculation=(
            "Fixed-panel intersection of countries with Fossil rows in both years; "
            "delta_fossil_twh = Fossil(end) − Fossil(start) > 0; "
            "share_fell_while_twh_rose = (delta_pp < 0 and delta_twh > 0)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="subtotal",
            sources=["Fossil"],
            row_count=int(len(sub)),
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=len(shared),
        supporting_rows=top_rows,
        caveats=[
            "Countries only — regions/groups are excluded to prevent double counting.",
            "Falling share does not guarantee falling emissions when total demand expands.",
        ],
        coverage=cov,
        units={"generation": "TWh", "share_change": "percentage points"},
    )


def _q03_emissions_drivers(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    tot = cdf.loc[
        (cdf["electricity_source"] == "Total generation")
        & (cdf["year"].isin([req.start_year, req.end_year]))
        & cdf["emissions_mtco2e"].notna()
    ]
    s_tot = tot.loc[tot["year"] == req.start_year].drop_duplicates("area").set_index("area")
    e_tot = tot.loc[tot["year"] == req.end_year].drop_duplicates("area").set_index("area")
    shared = sorted(set(s_tot.index) & set(e_tot.index))

    fuels = cdf.loc[
        (cdf["row_type"] == RowType.FUEL.value)
        & (cdf["year"].isin([req.start_year, req.end_year]))
        & cdf["area"].isin(shared)
    ]
    f_piv = fuels.pivot_table(
        index=["area", "electricity_source"],
        columns="year",
        values="emissions_mtco2e",
        aggfunc="first",
    )
    deltas: list[dict[str, Any]] = []
    for area in shared:
        de = float(e_tot.loc[area, "emissions_mtco2e"] - s_tot.loc[area, "emissions_mtco2e"])
        drv_fuel = "n/a"
        drv_val = 0.0
        if area in f_piv.index.get_level_values(0):
            sub_a = f_piv.loc[area]
            if req.start_year in sub_a.columns and req.end_year in sub_a.columns:
                diff = (sub_a[req.end_year] - sub_a[req.start_year]).dropna()
                if not diff.empty:
                    idx = diff.abs().idxmax()
                    drv_fuel = str(idx)
                    drv_val = float(diff.loc[idx])
        deltas.append(
            {
                "area": area,
                "delta_emissions_mtco2e": round(de, 2),
                "primary_fuel_driver": drv_fuel,
                "primary_fuel_delta_mtco2e": round(drv_val, 2),
            }
        )

    net_change = sum(r["delta_emissions_mtco2e"] for r in deltas)
    half = max(3, req.top_n // 2)
    inc = sorted(deltas, key=lambda r: r["delta_emissions_mtco2e"], reverse=True)[:half]
    dec = sorted(deltas, key=lambda r: r["delta_emissions_mtco2e"])[:half]
    inc_txt = ", ".join(f"{r['area']} ({r['delta_emissions_mtco2e']:+,.1f})" for r in inc[:3])
    dec_txt = ", ".join(f"{r['area']} ({r['delta_emissions_mtco2e']:+,.1f})" for r in dec[:3])
    answer = (
        f"Across {len(shared)} fixed-panel countries ({req.start_year}→{req.end_year}), "
        f"net power emissions changed by {net_change:+,.1f} MtCO2e. "
        f"Top increasers: {inc_txt or 'none'}. Largest decliners: {dec_txt or 'none'}."
    )
    supporting = [
        {"direction": "Increase", **r} for r in inc if r["delta_emissions_mtco2e"] >= 0
    ] + [{"direction": "Decline", **r} for r in dec if r["delta_emissions_mtco2e"] < 0]
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(shared),
        country_count=len(shared),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=len(shared),
    )
    return AskDataResponse(
        status="answered",
        question_type="emissions_change_drivers",
        question_label="Country & fuel drivers of emissions change",
        answer_text=answer,
        calculation=(
            "Fixed-panel sum of country Total generation emissions deltas "
            "(never mixing region rows); primary fuel driver = fuel with max |ΔMtCO2e| "
            "across row_type == 'fuel'."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="total+fuel",
            sources=["Total generation", *FUEL_SOURCES],
            row_count=int(len(tot) + len(fuels)),
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=len(shared),
        supporting_rows=supporting,
        caveats=[
            "Emissions are modelled lifecycle estimates, not direct stack measurements.",
            "Countries not present in both years are excluded from the fixed panel.",
        ],
        coverage=cov,
        units={"emissions": "MtCO2e"},
    )


def _q04_coal_persistence(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    sub = (
        df.loc[
            (df["area"] == req.area)
            & (df["electricity_source"] == "Coal")
            & (df["year"] >= req.start_year)
            & (df["year"] <= req.end_year)
            & df["generation_twh"].notna()
        ]
        .sort_values("year")
        .reset_index(drop=True)
    )
    if len(sub) < 2:
        return _no_data(
            settings,
            "coal_decline_persistence",
            "Coal decline persistence",
            f"{req.area} needs at least 2 Coal years between {req.start_year} and {req.end_year}.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    peak_idx = int(sub["generation_twh"].idxmax())
    peak_yr = int(sub.loc[peak_idx, "year"])
    peak_val = float(sub.loc[peak_idx, "generation_twh"])
    last_yr = int(sub.iloc[-1]["year"])
    last_val = float(sub.iloc[-1]["generation_twh"])
    pct_vs_peak = ((last_val - peak_val) / peak_val * 100.0) if peak_val > 0 else None

    declines = 0
    rebounds = 0
    streak = 0
    max_streak = 0
    rows: list[dict[str, Any]] = []
    for i in range(1, len(sub)):
        yr = int(sub.loc[i, "year"])
        dg = float(sub.loc[i, "generation_twh"] - sub.loc[i - 1, "generation_twh"])
        if dg < 0:
            streak += 1
            max_streak = max(max_streak, streak)
            if yr > peak_yr:
                declines += 1
        else:
            streak = 0
            if yr > peak_yr and dg > 0:
                rebounds += 1
        rows.append(
            {
                "year": yr,
                "coal_twh": round(float(sub.loc[i, "generation_twh"]), 2),
                "yoy_twh": round(dg, 2),
                "capacity_gw": safe_float(sub.loc[i, "capacity_gw"], 2),
            }
        )

    pk_txt = f"{pct_vs_peak:+.1f}%" if pct_vs_peak is not None else "n/a"
    answer = (
        f"In {req.area} ({req.start_year}–{req.end_year}), Coal peaked in {peak_yr} at "
        f"{peak_val:,.1f} TWh and stood at {last_val:,.1f} TWh in {last_yr} ({pk_txt} vs peak). "
        f"Longest consecutive decline streak: {max_streak} year(s); post-peak years showed "
        f"{declines} decline(s) and {rebounds} rebound(s)."
    )
    cov, area_type = _single_cov(df, settings, req.area, int(sub.iloc[0]["year"]), last_yr)
    return AskDataResponse(
        status="answered",
        question_type="coal_decline_persistence",
        question_label="Coal decline persistence vs rebounds",
        answer_text=answer,
        calculation=(
            "Tracks annual YoY changes on Coal row_type == 'fuel', peak year, "
            "longest consecutive negative streak, and Coal capacity_gw side by side."
        ),
        comparison_years={"start_year": int(sub.iloc[0]["year"]), "end_year": last_yr},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel",
            sources=["Coal"],
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows[::-1][:15],
        caveats=[
            "Coal capacity is reported on a gross basis per Ember methodology.",
            "Short declines can reverse during demand surges or low hydro years.",
        ],
        coverage=cov,
        units={"generation": "TWh", "capacity": "GW", "pct_vs_peak": "%"},
    )


def _q05_gas_vs_coal(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    srcs = ["Coal", "Gas", "Other fossil", "Fossil"]
    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(srcs))
        & (df["year"] >= req.start_year)
        & (df["year"] <= req.end_year)
    ]
    piv = sub.pivot_table(
        index="year", columns="electricity_source", values="generation_twh", aggfunc="first"
    ).sort_index()
    if req.start_year not in piv.index or req.end_year not in piv.index:
        return _no_data(
            settings,
            "gas_vs_coal_displacement",
            "Gas vs coal co-movement",
            f"{req.area} lacks observations in both {req.start_year} and {req.end_year}.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    def _d(col: str) -> float | None:
        if col not in piv.columns:
            return None
        v0, v1 = piv.loc[req.start_year, col], piv.loc[req.end_year, col]
        return float(v1 - v0) if (pd.notna(v0) and pd.notna(v1)) else None

    d_coal, d_gas, d_oth, d_fos = _d("Coal"), _d("Gas"), _d("Other fossil"), _d("Fossil")
    gas_up_coal_down = 0
    both_up = 0
    fos_up = 0
    years = sorted(int(y) for y in piv.index.tolist())
    for i in range(1, len(years)):
        y0, y1 = years[i - 1], years[i]
        dg = piv.loc[y1, "Gas"] - piv.loc[y0, "Gas"] if "Gas" in piv.columns else 0
        dc = piv.loc[y1, "Coal"] - piv.loc[y0, "Coal"] if "Coal" in piv.columns else 0
        dfos = piv.loc[y1, "Fossil"] - piv.loc[y0, "Fossil"] if "Fossil" in piv.columns else 0
        if pd.notna(dg) and pd.notna(dc):
            if dg > 0 and dc < 0:
                gas_up_coal_down += 1
            elif dg > 0 and dc > 0:
                both_up += 1
        if pd.notna(dfos) and dfos > 0:
            fos_up += 1

    answer = (
        f"In {req.area} ({req.start_year}→{req.end_year}), Gas changed "
        f"{d_gas if d_gas is not None else 0:+,.1f} TWh, Coal changed "
        f"{d_coal if d_coal is not None else 0:+,.1f} TWh, and total Fossil changed "
        f"{d_fos if d_fos is not None else 0:+,.1f} TWh. Annual co-movement: "
        f"{gas_up_coal_down} year(s) Gas up / Coal down, {both_up} year(s) both up, "
        f"{fos_up} year(s) total Fossil rose."
    )
    rows = [
        {"source": "Coal", "delta_twh": safe_float(d_coal, 2)},
        {"source": "Gas", "delta_twh": safe_float(d_gas, 2)},
        {"source": "Other fossil", "delta_twh": safe_float(d_oth, 2)},
        {"source": "Fossil (total)", "delta_twh": safe_float(d_fos, 2)},
    ]
    cov, area_type = _single_cov(df, settings, req.area, req.start_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="gas_vs_coal_displacement",
        question_label="Gas vs coal co-movement & total fossil",
        answer_text=answer,
        calculation=(
            "Compares period TWh deltas for Coal, Gas, Other fossil, and Fossil subtotal "
            "plus annual direction co-movement counts."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel+subtotal",
            sources=srcs,
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows,
        caveats=[
            "Descriptive co-movement only — NOT proof of causal gas-for-coal displacement.",
            "Establishing substitution requires dispatch, fuel-price, and policy evidence.",
        ],
        coverage=cov,
        units={"generation": "TWh"},
    )


def _q06_solar_abs_vs_pct(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    sub = cdf.loc[
        (cdf["electricity_source"] == "Solar")
        & (cdf["year"].isin([req.start_year, req.end_year]))
    ]
    s_df = sub.loc[sub["year"] == req.start_year].drop_duplicates("area").set_index("area")
    e_df = sub.loc[sub["year"] == req.end_year].drop_duplicates("area").set_index("area")
    shared = sorted(set(s_df.index) & set(e_df.index))

    items: list[dict[str, Any]] = []
    suppressed = 0
    for area in shared:
        g0, g1 = s_df.loc[area, "generation_twh"], e_df.loc[area, "generation_twh"]
        if pd.isna(g0) or pd.isna(g1):
            continue
        v0, v1 = float(g0), float(g1)
        pct = ((v1 - v0) / v0 * 100.0) if v0 >= 1.0 else None
        if v0 < 1.0 and (v1 - v0) > 0:
            suppressed += 1
        items.append(
            {
                "area": area,
                "start_twh": round(v0, 2),
                "end_twh": round(v1, 2),
                "delta_twh": round(v1 - v0, 2),
                "pct_growth": round(pct, 1) if pct is not None else None,
            }
        )

    abs_top = sorted(items, key=lambda r: r["delta_twh"], reverse=True)[: req.top_n]
    pct_elig = [r for r in items if r["pct_growth"] is not None]
    pct_top = sorted(pct_elig, key=lambda r: r["pct_growth"], reverse=True)[: req.top_n]
    supporting = [
        {"ranking": "Absolute (TWh)", **r} for r in abs_top
    ] + [{"ranking": "Relative (% ≥1 TWh base)", **r} for r in pct_top]

    abs_txt = ", ".join(f"{r['area']} (+{r['delta_twh']:,.1f} TWh)" for r in abs_top[:3])
    pct_txt = ", ".join(f"{r['area']} (+{r['pct_growth']:,.0f}%)" for r in pct_top[:3])
    answer = (
        f"Solar growth ({req.start_year}→{req.end_year}, {len(shared)} fixed-panel countries): "
        f"Fastest in TWh: {abs_txt or 'none'}. Fastest in % (base ≥1.0 TWh): "
        f"{pct_txt or 'none'}. Suppressed {suppressed} tiny-baseline (<1.0 TWh) country rows."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(shared),
        country_count=len(shared),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=len(shared),
    )
    return AskDataResponse(
        status="answered",
        question_type="solar_growth_abs_vs_pct",
        question_label="Solar growth: absolute TWh vs percentage",
        answer_text=answer,
        calculation=(
            "Ranks fixed-panel countries on delta_twh and pct_growth "
            "(strictly requiring start_twh >= 1.0 TWh for % ranking)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="fuel",
            sources=["Solar"],
            row_count=int(len(sub)),
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=len(shared),
        supporting_rows=supporting,
        caveats=[
            "Tiny starting bases (<1.0 TWh) are suppressed from % rankings to avoid spikes.",
            "Countries only — overlapping regional totals are excluded.",
        ],
        coverage=cov,
        units={"generation": "TWh", "pct_growth": "%"},
    )


def _q07_wind_solar_intensity(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    srcs = ["Wind and solar", "Hydro", "Nuclear", "Fossil", "Total generation"]
    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(srcs))
        & (df["year"] >= req.start_year)
        & (df["year"] <= req.end_year)
    ]
    sh_piv = sub.pivot_table(
        index="year",
        columns="electricity_source",
        values="share_of_generation_pct",
        aggfunc="first",
    ).sort_index()
    int_piv = (
        sub.loc[sub["electricity_source"] == "Total generation"]
        .drop_duplicates("year")
        .set_index("year")["emissions_intensity_gco2e_per_kwh"]
        .sort_index()
    )
    if req.start_year not in sh_piv.index or req.end_year not in sh_piv.index:
        return _no_data(
            settings,
            "wind_solar_vs_intensity",
            "Wind/solar share vs emissions intensity",
            f"{req.area} lacks overlapping mix rows in {req.start_year} and {req.end_year}.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    def _dsh(col: str) -> float | None:
        if col not in sh_piv.columns:
            return None
        a, b = sh_piv.loc[req.start_year, col], sh_piv.loc[req.end_year, col]
        return float(b - a) if (pd.notna(a) and pd.notna(b)) else None

    d_ws, d_hy, d_nu, d_fo = _dsh("Wind and solar"), _dsh("Hydro"), _dsh("Nuclear"), _dsh("Fossil")
    i0 = safe_float(int_piv.get(req.start_year), 1)
    i1 = safe_float(int_piv.get(req.end_year), 1)
    di = round(i1 - i0, 1) if (i0 is not None and i1 is not None) else None

    rows = [
        {
            "year": int(y),
            "wind_solar_pct": safe_float(sh_piv.loc[y, "Wind and solar"], 2)
            if "Wind and solar" in sh_piv.columns
            else None,
            "hydro_pct": safe_float(sh_piv.loc[y, "Hydro"], 2)
            if "Hydro" in sh_piv.columns
            else None,
            "nuclear_pct": safe_float(sh_piv.loc[y, "Nuclear"], 2)
            if "Nuclear" in sh_piv.columns
            else None,
            "fossil_pct": safe_float(sh_piv.loc[y, "Fossil"], 2)
            if "Fossil" in sh_piv.columns
            else None,
            "intensity_gco2e_kwh": safe_float(int_piv.get(y), 1),
        }
        for y in sorted(sh_piv.index.tolist())
    ]
    answer = (
        f"In {req.area} ({req.start_year}→{req.end_year}), Wind & Solar share changed "
        f"{d_ws if d_ws is not None else 0:+.2f} pp, Hydro "
        f"{d_hy if d_hy is not None else 0:+.2f} pp, Nuclear "
        f"{d_nu if d_nu is not None else 0:+.2f} pp, and Fossil "
        f"{d_fo if d_fo is not None else 0:+.2f} pp. Weighted intensity shifted "
        f"{di if di is not None else 0:+.1f} gCO2e/kWh ({i0}→{i1})."
    )
    cov, area_type = _single_cov(df, settings, req.area, req.start_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="wind_solar_vs_intensity",
        question_label="Wind/solar growth vs intensity (with hydro & nuclear)",
        answer_text=answer,
        calculation=(
            "Compares share_of_generation_pct changes (pp) for Wind and solar, Hydro, Nuclear, "
            "and Fossil beside weighted Total generation intensity (gCO2e/kWh)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="subtotal+fuel+total",
            sources=srcs,
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows[::-1],
        caveats=[
            "Hydro swings and nuclear retirements/restarts can offset or amplify wind/solar gains.",
            "Emissions intensity uses Ember's modelled lifecycle factors.",
        ],
        coverage=cov,
        units={"share": "%", "share_change": "percentage points", "intensity": "gCO2e/kWh"},
    )


def _q08_high_re_high_em(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    target_df = repo.get_regions_df() if req.area_scope == "regions" else repo.get_countries_df()
    validate_year(target_df, req.end_year)
    yr = target_df.loc[target_df["year"] == req.end_year]
    re_df = (
        yr.loc[yr["electricity_source"] == "Renewables"]
        .drop_duplicates("area")
        .set_index("area")
    )
    tot_df = (
        yr.loc[yr["electricity_source"] == "Total generation"]
        .drop_duplicates("area")
        .set_index("area")
    )
    coal_df = (
        yr.loc[yr["electricity_source"] == "Coal"].drop_duplicates("area").set_index("area")
    )
    bio_df = (
        yr.loc[yr["electricity_source"] == "Bioenergy"].drop_duplicates("area").set_index("area")
    )
    rows: list[dict[str, Any]] = []
    for area in sorted(set(re_df.index) & set(tot_df.index)):
        re_sh = safe_float(re_df.loc[area, "share_of_generation_pct"], 2)
        em = safe_float(tot_df.loc[area, "emissions_mtco2e"], 2)
        gen = safe_float(tot_df.loc[area, "generation_twh"], 2)
        if re_sh is None or em is None:
            continue
        rows.append(
            {
                "area": area,
                "renewables_share_pct": re_sh,
                "emissions_mtco2e": em,
                "generation_twh": gen,
                "intensity_gco2e_kwh": safe_float(
                    tot_df.loc[area, "emissions_intensity_gco2e_per_kwh"], 1
                ),
                "coal_share_pct": safe_float(coal_df.loc[area, "share_of_generation_pct"], 2)
                if area in coal_df.index
                else None,
                "bioenergy_share_pct": safe_float(bio_df.loc[area, "share_of_generation_pct"], 2)
                if area in bio_df.index
                else None,
            }
        )

    rows.sort(key=lambda r: r["renewables_share_pct"], reverse=True)
    top = rows[: req.top_n]
    hi_em = max(top, key=lambda r: r["emissions_mtco2e"]) if top else None
    answer = (
        f"Top {len(top)} {req.area_scope} by Renewables share in {req.end_year}"
        + (
            f": highest absolute emissions among them is {hi_em['area']} "
            f"({hi_em['emissions_mtco2e']:,.1f} MtCO2e despite "
            f"{hi_em['renewables_share_pct']:.1f}% renewables)."
            if hi_em
            else ": no matching rows."
        )
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope=req.area_scope,
        area_count=len(rows),
        country_count=len(rows) if req.area_scope == "countries" else 0,
        selected_year=req.end_year,
        year_min=req.end_year,
        year_max=req.end_year,
    )
    return AskDataResponse(
        status="answered",
        question_type="high_renewable_high_emissions",
        question_label="High renewable share vs absolute emissions",
        answer_text=answer,
        calculation=(
            "Orders selected scope by Renewables share_of_generation_pct descending and pairs "
            "each row with Total generation emissions (MtCO2e), system size, Coal %, and Bio %."
        ),
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": None, "area_scope": req.area_scope},
        rows_used=RowsUsedInfo(
            role="subtotal+total+fuel",
            sources=["Renewables", "Total generation", "Coal", "Bioenergy"],
            row_count=int(len(yr)),
            area_scope=req.area_scope,
        ),
        supporting_rows=top,
        caveats=[
            "Regions overlap and are never summed together.",
            "Large grids can post high renewable % while still emitting heavily from coal/gas.",
        ],
        coverage=cov,
        units={"share": "%", "emissions": "MtCO2e", "generation": "TWh", "intensity": "gCO2e/kWh"},
    )


def _q09_cap_vs_gen_growth(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    fuel = req.source if req.source in FUEL_SOURCES else "Solar"
    sub = cdf.loc[
        (cdf["electricity_source"] == fuel)
        & (cdf["year"].isin([req.start_year, req.end_year]))
    ]
    s_df = sub.loc[sub["year"] == req.start_year].drop_duplicates("area").set_index("area")
    e_df = sub.loc[sub["year"] == req.end_year].drop_duplicates("area").set_index("area")
    shared = sorted(set(s_df.index) & set(e_df.index))
    rows: list[dict[str, Any]] = []
    for area in shared:
        r0, r1 = s_df.loc[area], e_df.loc[area]
        if bool(r0["flag_impossible_cf_derived"]) or bool(r1["flag_impossible_cf_derived"]):
            continue
        c0 = r0["capacity_gw"]
        c1 = r1["capacity_gw"]
        g0 = r0["generation_twh"]
        g1 = r1["generation_twh"]
        if any(pd.isna(x) for x in (c0, c1, g0, g1)):
            continue
        c0, c1, g0, g1 = float(c0), float(c1), float(g0), float(g1)
        if c0 < 1.0 or g0 < 1.0:
            continue
        cg = (c1 - c0) / c0 * 100.0
        gg = (g1 - g0) / g0 * 100.0
        if cg > gg:
            rows.append(
                {
                    "area": area,
                    "cap_growth_pct": round(cg, 1),
                    "gen_growth_pct": round(gg, 1),
                    "gap_pp": round(cg - gg, 1),
                    "start_proxy_pct": round(g0 / (c0 * 8.76) * 100.0, 1),
                    "end_proxy_pct": round(g1 / (c1 * 8.76) * 100.0, 1),
                }
            )

    rows.sort(key=lambda r: r["gap_pp"], reverse=True)
    top = rows[: req.top_n]
    note_fb = (
        f" (defaulted to Solar because '{req.source}' is not a single fuel)"
        if req.source != fuel
        else ""
    )
    answer = (
        f"For {fuel}{note_fb} ({req.start_year}→{req.end_year}), {len(rows)} countries "
        "(with start cap ≥1.0 GW, start gen ≥1.0 TWh, and no impossible-CF flags) grew "
        "installed capacity faster than annual generation."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(shared),
        country_count=len(shared),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=len(shared),
    )
    return AskDataResponse(
        status="answered",
        question_type="capacity_vs_generation_growth",
        question_label="Capacity growth outpacing generation growth",
        answer_text=answer,
        calculation=(
            "Single-fuel fixed panel requiring start cap ≥1.0 GW, start gen ≥1.0 TWh, and "
            "excluding flag_impossible_cf_derived; rough annual utilisation proxy = gen/(cap×8.76)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="fuel",
            sources=[fuel],
            row_count=int(len(sub)),
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=len(shared),
        supporting_rows=top,
        caveats=[
            "Utilisation ratio is strictly a rough annual proxy, not a verified capacity factor.",
            "Year-end capacity additions add only partial-year generation in the build year.",
            "Solar capacity mixes AC and DC ratings across countries; coal/gas use gross capacity.",
        ],
        coverage=cov,
        units={"growth": "%", "utilisation_proxy": "%"},
    )


def _q10_cap_added_fossil_up(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    c0_ser, basis0 = _clean_cap_by_area_year(cdf, req.start_year)
    c1_ser, basis1 = _clean_cap_by_area_year(cdf, req.end_year)
    f0 = (
        cdf.loc[(cdf["year"] == req.start_year) & (cdf["electricity_source"] == "Fossil")]
        .drop_duplicates("area")
        .set_index("area")["generation_twh"]
    )
    f1 = (
        cdf.loc[(cdf["year"] == req.end_year) & (cdf["electricity_source"] == "Fossil")]
        .drop_duplicates("area")
        .set_index("area")["generation_twh"]
    )
    d0 = (
        cdf.loc[(cdf["year"] == req.start_year) & (cdf["electricity_source"] == "Demand")]
        .drop_duplicates("area")
        .set_index("area")["generation_twh"]
    )
    d1 = (
        cdf.loc[(cdf["year"] == req.end_year) & (cdf["electricity_source"] == "Demand")]
        .drop_duplicates("area")
        .set_index("area")["generation_twh"]
    )
    shared = sorted(set(c0_ser.index) & set(c1_ser.index) & set(f0.index) & set(f1.index))
    rows: list[dict[str, Any]] = []
    for area in shared:
        dc = float(c1_ser.loc[area] - c0_ser.loc[area])
        dfos = float(f1.loc[area] - f0.loc[area])
        if dc > 0 and dfos > 0:
            dd = (
                round(float(d1.loc[area] - d0.loc[area]), 2)
                if (area in d0.index and area in d1.index)
                else None
            )
            rows.append(
                {
                    "area": area,
                    "clean_cap_added_gw": round(dc, 2),
                    "fossil_delta_twh": round(dfos, 2),
                    "demand_delta_twh": dd,
                }
            )
    rows.sort(key=lambda r: r["fossil_delta_twh"], reverse=True)
    top = rows[: req.top_n]
    answer = (
        f"Across {len(shared)} fixed-panel countries ({req.start_year}→{req.end_year}), "
        f"{len(rows)} added positive Clean capacity (GW) while Fossil generation (TWh) also rose."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(shared),
        country_count=len(shared),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=len(shared),
    )
    return AskDataResponse(
        status="answered",
        question_type="capacity_added_fossil_unchanged",
        question_label="Clean capacity added while fossil TWh rose",
        answer_text=answer,
        calculation=(
            f"Clean capacity basis: {basis0} / {basis1}. "
            "Filters countries where ΔClean_cap_gw > 0 AND ΔFossil_twh > 0."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="subtotal+demand",
            sources=["Clean", "Fossil", "Demand"],
            row_count=len(shared) * 2,
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=len(shared),
        supporting_rows=top,
        caveats=[
            "This is a planning/demand-growth diagnostic — NOT proof of curtailment.",
            "Clean includes Bioenergy and Nuclear; verify grid congestion externally.",
        ],
        coverage=cov,
        units={"capacity": "GW", "generation": "TWh"},
    )


def _q11_hydro_variability(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    srcs = ["Hydro", "Clean", "Wind and solar"]
    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(srcs))
        & (df["year"] >= req.start_year)
        & (df["year"] <= req.end_year)
    ]
    piv = sub.pivot_table(
        index="year",
        columns="electricity_source",
        values="share_of_generation_pct",
        aggfunc="first",
    ).sort_index()
    if "Hydro" not in piv.columns or "Clean" not in piv.columns or len(piv) < 3:
        return _no_data(
            settings,
            "hydro_variability_clean_volatility",
            "Hydro variability vs clean-share swings",
            f"{req.area} needs at least 3 years of Hydro & Clean share data in that range.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    diff = piv.diff().dropna(subset=["Hydro", "Clean"])
    hx = diff["Hydro"].astype(float).tolist()
    cy = diff["Clean"].astype(float).tolist()
    r_val: float | None = None
    r2_val: float | None = None
    if len(hx) >= 3:
        mx, my = sum(hx) / len(hx), sum(cy) / len(cy)
        vx = sum((x - mx) ** 2 for x in hx)
        vy = sum((y - my) ** 2 for y in cy)
        if vx > 0 and vy > 0:
            r_val = sum((x - mx) * (y - my) for x, y in zip(hx, cy, strict=True)) / math.sqrt(
                vx * vy
            )
            r2_val = r_val**2

    rows = [
        {
            "year": int(y),
            "hydro_yoy_pp": round(float(r["Hydro"]), 2),
            "clean_yoy_pp": round(float(r["Clean"]), 2),
            "wind_solar_yoy_pp": safe_float(r.get("Wind and solar"), 2)
            if "Wind and solar" in diff.columns
            else None,
        }
        for y, r in diff.iterrows()
    ]
    rows.sort(key=lambda item: abs(item["hydro_yoy_pp"]), reverse=True)
    corr_txt = (
        f"Pearson r = {r_val:.2f} (R² = {r2_val * 100:.0f}%)"
        if (r_val is not None and r2_val is not None)
        else "correlation n/a (insufficient variance or <3 YoY transitions)"
    )
    answer = (
        f"In {req.area} ({req.start_year}–{req.end_year}, {len(diff)} YoY transitions), "
        f"annual Hydro share swings vs Clean share swings show {corr_txt}."
    )
    cov, area_type = _single_cov(df, settings, req.area, req.start_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="hydro_variability_clean_volatility",
        question_label="Hydro variability vs clean-share volatility",
        answer_text=answer,
        calculation=(
            "Computes YoY share changes (pp) for Hydro, Clean, and Wind and solar; "
            "Pearson r and R² between Hydro YoY pp and Clean YoY pp."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel+subtotal",
            sources=srcs,
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows[:12],
        caveats=[
            "Weather, rainfall, snowpack, and drought data are NOT in this dataset.",
            "Correlation reflects statistical co-movement, not weather-normalized attribution.",
        ],
        coverage=cov,
        units={"share_change": "percentage points"},
    )


def _q12_decoupling(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)
    sub = (
        df.loc[
            (df["area"] == req.area)
            & (df["electricity_source"] == "Total generation")
            & (df["year"] >= req.start_year)
            & (df["year"] <= req.end_year)
            & df["generation_twh"].notna()
            & df["emissions_mtco2e"].notna()
        ]
        .sort_values("year")
        .reset_index(drop=True)
    )
    if len(sub) < 2:
        return _no_data(
            settings,
            "emissions_generation_decoupling",
            "Emissions vs generation decoupling",
            f"{req.area} lacks ≥2 years of generation & emissions data in that range.",
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    r0, r1 = sub.iloc[0], sub.iloc[-1]
    g_pct = (
        (float(r1["generation_twh"]) - float(r0["generation_twh"]))
        / float(r0["generation_twh"])
        * 100.0
        if float(r0["generation_twh"]) > 0
        else 0.0
    )
    e_pct = (
        (float(r1["emissions_mtco2e"]) - float(r0["emissions_mtco2e"]))
        / float(r0["emissions_mtco2e"])
        * 100.0
        if float(r0["emissions_mtco2e"]) > 0
        else 0.0
    )
    di = float(r1["emissions_intensity_gco2e_per_kwh"]) - float(
        r0["emissions_intensity_gco2e_per_kwh"]
    )
    if e_pct < 0 and g_pct > 0:
        status_lbl = "Absolute decoupling"
    elif di < 0:
        status_lbl = "Relative (intensity) decoupling"
    else:
        status_lbl = "No decoupling"

    rows: list[dict[str, Any]] = []
    for i in range(1, len(sub)):
        a, b = sub.iloc[i - 1], sub.iloc[i]
        dg = float(b["generation_twh"] - a["generation_twh"])
        de = float(b["emissions_mtco2e"] - a["emissions_mtco2e"])
        dint = float(
            b["emissions_intensity_gco2e_per_kwh"] - a["emissions_intensity_gco2e_per_kwh"]
        )
        cls = (
            "Absolute"
            if (de < 0 and dg > 0)
            else ("Relative" if dint < 0 else "None")
        )
        rows.append(
            {
                "year": int(b["year"]),
                "gen_yoy_twh": round(dg, 2),
                "em_yoy_mtco2e": round(de, 2),
                "intensity_yoy": round(dint, 2),
                "decoupling": cls,
            }
        )

    answer = (
        f"In {req.area} ({int(r0['year'])}→{int(r1['year'])}): {status_lbl}. "
        f"Generation moved {g_pct:+.1f}%, modelled emissions moved {e_pct:+.1f}%, "
        f"and intensity changed {di:+.1f} gCO2e/kWh."
    )
    cov, area_type = _single_cov(df, settings, req.area, int(r0["year"]), int(r1["year"]))
    return AskDataResponse(
        status="answered",
        question_type="emissions_generation_decoupling",
        question_label="Emissions vs generation decoupling",
        answer_text=answer,
        calculation=(
            "Absolute = emissions fell while generation rose; "
            "Relative = intensity (gCO2e/kWh) fell while total emissions rose or stayed flat."
        ),
        comparison_years={"start_year": int(r0["year"]), "end_year": int(r1["year"])},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="total",
            sources=["Total generation"],
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows[::-1],
        caveats=[
            "Relative decoupling lowers intensity per kWh without cutting absolute emissions.",
            "Emissions are modelled lifecycle estimates.",
        ],
        coverage=cov,
        units={"change_pct": "%", "intensity": "gCO2e/kWh"},
    )


def _q13_import_dependent(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year(cdf, req.end_year)
    yr = cdf.loc[cdf["year"] == req.end_year]
    ni = yr.loc[yr["electricity_source"] == "Net imports"].drop_duplicates("area").set_index("area")
    dem = yr.loc[yr["electricity_source"] == "Demand"].drop_duplicates("area").set_index("area")
    tot = (
        yr.loc[yr["electricity_source"] == "Total generation"]
        .drop_duplicates("area")
        .set_index("area")
    )
    cln = yr.loc[yr["electricity_source"] == "Clean"].drop_duplicates("area").set_index("area")

    rows: list[dict[str, Any]] = []
    excluded_tiny = 0
    for area in sorted(set(ni.index) & set(dem.index) & set(tot.index)):
        imp = float(ni.loc[area, "generation_twh"])
        dm = float(dem.loc[area, "generation_twh"])
        gn = float(tot.loc[area, "generation_twh"])
        if imp <= 0 or dm <= 0:
            continue
        if not req.include_tiny_systems and gn < 1.0:
            excluded_tiny += 1
            continue
        rows.append(
            {
                "area": area,
                "import_share_of_demand_pct": round(imp / dm * 100.0, 2),
                "net_imports_twh": round(imp, 2),
                "demand_twh": round(dm, 2),
                "domestic_gen_twh": round(gn, 2),
                "domestic_clean_pct": safe_float(cln.loc[area, "share_of_generation_pct"], 1)
                if area in cln.index
                else None,
            }
        )
    rows.sort(key=lambda r: r["import_share_of_demand_pct"], reverse=True)
    top = rows[: req.top_n]
    top_txt = ", ".join(
        f"{r['area']} ({r['import_share_of_demand_pct']:.1f}%)" for r in top[:4]
    )
    answer = (
        f"In {req.end_year}, most import-dependent countries (net imports / demand): "
        f"{top_txt or 'none'}. Excluded {excluded_tiny} tiny systems (<1.0 TWh domestic gen)."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(rows),
        country_count=len(rows),
        selected_year=req.end_year,
        year_min=req.end_year,
        year_max=req.end_year,
    )
    return AskDataResponse(
        status="answered",
        question_type="import_dependent_systems",
        question_label="Import-dependent electricity systems",
        answer_text=answer,
        calculation="import_share_of_demand_pct = Net imports / Demand × 100 (net importers only).",
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="trade+demand+total+subtotal",
            sources=["Net imports", "Demand", "Total generation", "Clean"],
            row_count=int(len(ni) + len(dem)),
            area_scope="countries",
        ),
        supporting_rows=top,
        caveats=[
            "Net imports uses production-based accounting: imported power emissions sit in "
            "the exporting country's generation rows, not the importer's.",
            "Toggle 'Include tiny (<1 TWh)' to view very small grids and territories.",
        ],
        coverage=cov,
        units={"import_share": "%", "generation": "TWh", "demand": "TWh"},
    )


def _q14_bloc_patterns(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    rdf = repo.get_regions_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    def _summarize_countries(flag: str, inside: bool, label: str) -> dict[str, Any] | None:
        if flag not in GROUP_FLAG_COLUMNS:
            return None
        mask = cdf[flag].astype(bool) if inside else ~cdf[flag].astype(bool)
        sub = cdf.loc[
            mask
            & (cdf["electricity_source"] == "Total generation")
            & (cdf["year"].isin([req.start_year, req.end_year]))
        ]
        s0 = sub.loc[sub["year"] == req.start_year].drop_duplicates("area").set_index("area")
        s1 = sub.loc[sub["year"] == req.end_year].drop_duplicates("area").set_index("area")
        sh = sorted(set(s0.index) & set(s1.index))
        if not sh:
            return None
        g0 = float(s0.loc[sh, "generation_twh"].sum())
        g1 = float(s1.loc[sh, "generation_twh"].sum())
        e0 = float(s0.loc[sh, "emissions_mtco2e"].sum())
        e1 = float(s1.loc[sh, "emissions_mtco2e"].sum())
        return {
            "bloc": label,
            "basis": "Static flag (fixed panel)",
            "area_count": len(sh),
            "gen_delta_twh": round(g1 - g0, 1),
            "em_delta_mtco2e": round(e1 - e0, 1),
            "end_intensity": round(e1 / g1 * 1000.0, 1) if g1 > 0 else None,
        }

    rows: list[dict[str, Any]] = []
    for reg in ("World", "OECD", "G20"):
        sr = rdf.loc[
            (rdf["area"] == reg)
            & (rdf["electricity_source"] == "Total generation")
            & (rdf["year"].isin([req.start_year, req.end_year]))
        ].drop_duplicates("year").set_index("year")
        if req.start_year in sr.index and req.end_year in sr.index:
            g0, g1 = float(sr.loc[req.start_year, "generation_twh"]), float(
                sr.loc[req.end_year, "generation_twh"]
            )
            e0, e1 = float(sr.loc[req.start_year, "emissions_mtco2e"]), float(
                sr.loc[req.end_year, "emissions_mtco2e"]
            )
            rows.append(
                {
                    "bloc": f"{reg} (region row)",
                    "basis": "Official region row",
                    "area_count": 1,
                    "gen_delta_twh": round(g1 - g0, 1),
                    "em_delta_mtco2e": round(e1 - e0, 1),
                    "end_intensity": round(e1 / g1 * 1000.0, 1) if g1 > 0 else None,
                }
            )
    for flag, lbl_in, lbl_out in (
        ("oecd_member", "OECD-flagged", "Non-OECD-flagged"),
        ("g20_member", "G20-flagged (19)", "Non-G20-flagged"),
    ):
        a = _summarize_countries(flag, True, lbl_in)
        b = _summarize_countries(flag, False, lbl_out)
        if a:
            rows.append(a)
        if b:
            rows.append(b)

    answer = (
        f"Bloc comparison ({req.start_year}→{req.end_year}): computed both published region "
        "rows (World/OECD/G20) and fixed-panel static-flag splits. Use published region rows "
        "for official totals because membership flags reflect current membership statically "
        "(Issue #19 — e.g., 19 G20-flagged countries lag the published G20 row)."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=int(cdf["area"].nunique()),
        country_count=int(cdf["area"].nunique()),
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
    )
    return AskDataResponse(
        status="answered",
        question_type="bloc_patterns_oecd_g20",
        question_label="OECD/non-OECD & G20/non-G20 patterns",
        answer_text=answer,
        calculation=(
            "Weighted sum-over-sum intensity = sum(emissions_mtco2e)/sum(generation_twh)×1000; "
            "static flags kept separate from official region rows."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="total",
            sources=["Total generation"],
            row_count=len(rows),
            area_scope="countries",
        ),
        fixed_panel_used=True,
        supporting_rows=rows,
        caveats=[
            "Static current-membership bias: EU/OECD/G20 flags apply today's list to all years.",
            "Official region rows and flagged country sums are reported separately.",
        ],
        coverage=cov,
        units={"generation": "TWh", "emissions": "MtCO2e", "intensity": "gCO2e/kWh"},
    )


def _q15_transition_inequality(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    rdf = repo.get_regions_df()
    yr = rdf.loc[rdf["year"] == req.end_year]
    cln = yr.loc[yr["electricity_source"] == "Clean"].drop_duplicates("area").set_index("area")
    dem = yr.loc[yr["electricity_source"] == "Demand"].drop_duplicates("area").set_index("area")
    ctx_rows = [
        {
            "region_context_only": area,
            "clean_share_pct": safe_float(cln.loc[area, "share_of_generation_pct"], 1),
            "demand_twh_unnormalized": safe_float(dem.loc[area, "generation_twh"], 1)
            if area in dem.index
            else None,
        }
        for area in sorted(cln.index.tolist())
    ]
    cov = build_coverage_info(
        settings=settings,
        area_scope="regions",
        area_count=len(ctx_rows),
        selected_year=req.end_year,
        year_min=req.end_year,
        year_max=req.end_year,
    )
    return AskDataResponse(
        status="unanswerable",
        question_type="transition_inequality_per_capita",
        question_label="Transition inequality (per-capita requires external data)",
        answer_text=(
            "This question can't be answered from this dataset for per-capita inequality "
            "because population data is absent."
        ),
        calculation=(
            "No per-capita calculation performed. Supporting table shows unnormalized regional "
            "Clean share (%) and Demand (TWh) as in-file context only."
        ),
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": None, "area_scope": "regions"},
        rows_used=RowsUsedInfo(
            role="subtotal+demand",
            sources=["Clean", "Demand"],
            row_count=len(ctx_rows),
            area_scope="regions",
        ),
        supporting_rows=ctx_rows,
        missing_data_note=(
            "Join annual country population data (e.g., World Bank WDI or UN World Population "
            "Prospects) to compute per-capita electricity, clean TWh/person, or emissions/person."
        ),
        caveats=[
            "Unnormalized regional shares cannot measure per-capita equity or energy access.",
            "No synthetic or external population numbers are invented.",
        ],
        coverage=cov,
        units={"clean_share": "%", "demand": "TWh"},
    )


def _q16_high_clean_headroom(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    validate_year(cdf, req.end_year)
    yr = cdf.loc[cdf["year"] == req.end_year]
    cap_ser, basis = _clean_cap_by_area_year(cdf, req.end_year)
    cln = yr.loc[yr["electricity_source"] == "Clean"].drop_duplicates("area").set_index("area")
    tot = (
        yr.loc[yr["electricity_source"] == "Total generation"]
        .drop_duplicates("area")
        .set_index("area")
    )

    rows: list[dict[str, Any]] = []
    excluded_tiny = 0
    for area in sorted(set(cln.index) & set(tot.index) & set(cap_ser.index)):
        sh = safe_float(cln.loc[area, "share_of_generation_pct"], 2)
        gen_tot = float(tot.loc[area, "generation_twh"])
        if sh is None or sh < 60.0:
            continue
        if not req.include_tiny_systems and gen_tot < 1.0:
            excluded_tiny += 1
            continue
        c_gen = float(cln.loc[area, "generation_twh"])
        c_cap = float(cap_ser.loc[area])
        if c_cap < 0.1:
            continue
        util_pct = c_gen / (c_cap * 8.76) * 100.0
        if util_pct > 100.0:
            continue
        rows.append(
            {
                "area": area,
                "clean_share_pct": sh,
                "clean_gen_twh": round(c_gen, 2),
                "clean_cap_gw": round(c_cap, 2),
                "implied_util_proxy_pct": round(util_pct, 1),
            }
        )
    rows.sort(key=lambda r: r["implied_util_proxy_pct"], reverse=True)
    top = rows[: req.top_n]
    answer = (
        f"In {req.end_year}, {len(rows)} countries with ≥60% Clean share and valid capacity "
        f"(excluding impossible >100% proxy rows and {excluded_tiny} tiny systems) were ranked "
        "by highest rough annual utilisation proxy."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=len(rows),
        country_count=len(rows),
        selected_year=req.end_year,
        year_min=req.end_year,
        year_max=req.end_year,
    )
    return AskDataResponse(
        status="answered",
        question_type="high_clean_low_headroom",
        question_label="High clean share & implied clean headroom",
        answer_text=answer,
        calculation=(
            f"Clean capacity basis: {basis}. Filters Clean share ≥60%, cap ≥0.1 GW, proxy ≤100%; "
            "implied_util_proxy_pct = clean_gen / (clean_cap × 8.76) × 100."
        ),
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": None, "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="subtotal+total",
            sources=["Clean", "Total generation"],
            row_count=int(len(cln)),
            area_scope="countries",
        ),
        supporting_rows=top,
        caveats=[
            "Rough annual utilisation proxy is NOT reserve margin, peak headroom, or reliability.",
            "Validate operational constraints, transmission, and storage externally.",
        ],
        coverage=cov,
        units={"share": "%", "generation": "TWh", "capacity": "GW", "proxy": "%"},
    )


def _q17_bioenergy_materiality(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    cdf = repo.get_countries_df()
    validate_area(df, req.area)
    validate_year(df, req.end_year)
    yr_a = df.loc[(df["area"] == req.area) & (df["year"] == req.end_year)].set_index(
        "electricity_source"
    )
    if "Clean" not in yr_a.index or "Bioenergy" not in yr_a.index:
        return _no_data(
            settings,
            "bioenergy_materiality_in_clean",
            "Bioenergy materiality in Clean totals",
            f"{req.area} lacks Clean or Bioenergy rows in {req.end_year}.",
            area=req.area,
            end_year=req.end_year,
        )

    c_gen = float(yr_a.loc["Clean", "generation_twh"])
    b_gen = float(yr_a.loc["Bioenergy", "generation_twh"])
    b_em = safe_float(yr_a.loc["Bioenergy", "emissions_mtco2e"], 2)
    b_int = safe_float(yr_a.loc["Bioenergy", "emissions_intensity_gco2e_per_kwh"], 1)
    b_pct = (b_gen / c_gen * 100.0) if c_gen > 0 else 0.0

    c_yr = cdf.loc[cdf["year"] == req.end_year]
    cc = c_yr.loc[c_yr["electricity_source"] == "Clean"].drop_duplicates("area").set_index("area")
    bc = (
        c_yr.loc[c_yr["electricity_source"] == "Bioenergy"]
        .drop_duplicates("area")
        .set_index("area")
    )
    tc = (
        c_yr.loc[c_yr["electricity_source"] == "Total generation"]
        .drop_duplicates("area")
        .set_index("area")
    )
    rows: list[dict[str, Any]] = []
    for area in sorted(set(cc.index) & set(bc.index) & set(tc.index)):
        tg = float(tc.loc[area, "generation_twh"])
        cg = float(cc.loc[area, "generation_twh"])
        bg = float(bc.loc[area, "generation_twh"])
        if tg < 1.0 or cg <= 0 or bg <= 0:
            continue
        rows.append(
            {
                "area": area,
                "bioenergy_twh": round(bg, 2),
                "clean_excl_bio_twh": round(cg - bg, 2),
                "bio_pct_of_clean": round(bg / cg * 100.0, 1),
                "bio_emissions_mtco2e": safe_float(bc.loc[area, "emissions_mtco2e"], 2),
            }
        )
    rows.sort(key=lambda r: r["bio_pct_of_clean"], reverse=True)
    answer = (
        f"In {req.area} ({req.end_year}), Bioenergy is {b_gen:,.1f} TWh — {b_pct:.1f}% of "
        f"Clean ({c_gen:,.1f} TWh; Clean excl. Bioenergy = {c_gen - b_gen:,.1f} TWh), "
        f"contributing {b_em} MtCO2e at {b_int} gCO2e/kWh (modelled)."
    )
    cov, area_type = _single_cov(df, settings, req.area, req.end_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="bioenergy_materiality_in_clean",
        question_label="Bioenergy materiality inside 'Clean' totals",
        answer_text=answer,
        calculation=(
            "Clean = Renewables + Nuclear (includes Bioenergy); "
            "bio_pct_of_clean = Bioenergy / Clean × 100; "
            "country ranking requires Total generation ≥1.0 TWh."
        ),
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel+subtotal",
            sources=["Clean", "Bioenergy", "Total generation"],
            row_count=int(len(yr_a)),
            area_scope="single_area",
        ),
        supporting_rows=rows[: req.top_n],
        caveats=[
            "Ember's methodology states its bioenergy lifecycle factor is very likely "
            "a significant underestimate.",
            "Report Bioenergy separately rather than assuming zero-carbon status.",
        ],
        coverage=cov,
        units={"generation": "TWh", "share": "%", "emissions": "MtCO2e", "intensity": "gCO2e/kWh"},
    )


def _q18_progress_vs_coverage(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cdf = repo.get_countries_df()
    rdf = repo.get_regions_df()
    validate_year_range(cdf, req.start_year, req.end_year)
    _check_diff_years(req.start_year, req.end_year)

    fp = compute_fixed_panel_comparison(
        cdf, start_year=req.start_year, end_year=req.end_year, source="Total generation"
    )
    fp_cln = compute_fixed_panel_comparison(
        cdf, start_year=req.start_year, end_year=req.end_year, source="Clean"
    )

    def _raw_sum(year: int, src: str) -> tuple[int, float, float]:
        sub = cdf.loc[(cdf["year"] == year) & (cdf["electricity_source"] == src)]
        return (
            int(sub["area"].nunique()),
            float(sub["generation_twh"].sum()),
            float(sub["emissions_mtco2e"].sum()),
        )

    c0_n, c0_g, c0_e = _raw_sum(req.start_year, "Total generation")
    c1_n, c1_g, c1_e = _raw_sum(req.end_year, "Total generation")
    _, cl0_g, _ = _raw_sum(req.start_year, "Clean")
    _, cl1_g, _ = _raw_sum(req.end_year, "Clean")

    rows: list[dict[str, Any]] = []
    w_tot = rdf.loc[
        (rdf["area"] == "World")
        & (rdf["electricity_source"] == "Total generation")
        & (rdf["year"].isin([req.start_year, req.end_year]))
    ].drop_duplicates("year").set_index("year")
    w_cln = rdf.loc[
        (rdf["area"] == "World")
        & (rdf["electricity_source"] == "Clean")
        & (rdf["year"].isin([req.start_year, req.end_year]))
    ].drop_duplicates("year").set_index("year")
    if req.start_year in w_tot.index and req.end_year in w_tot.index:
        wg0, wg1 = float(w_tot.loc[req.start_year, "generation_twh"]), float(
            w_tot.loc[req.end_year, "generation_twh"]
        )
        we0, we1 = float(w_tot.loc[req.start_year, "emissions_mtco2e"]), float(
            w_tot.loc[req.end_year, "emissions_mtco2e"]
        )
        wi0, wi1 = float(w_tot.loc[req.start_year, "emissions_intensity_gco2e_per_kwh"]), float(
            w_tot.loc[req.end_year, "emissions_intensity_gco2e_per_kwh"]
        )
        wcd = (
            round(
                float(w_cln.loc[req.end_year, "generation_twh"])
                - float(w_cln.loc[req.start_year, "generation_twh"]),
                1,
            )
            if (req.start_year in w_cln.index and req.end_year in w_cln.index)
            else None
        )
        rows.append(
            {
                "basis": "Published World row (incl. estimates)",
                "countries": "All (est.)",
                "gen_delta_twh": round(wg1 - wg0, 1),
                "clean_delta_twh": wcd,
                "em_delta_mtco2e": round(we1 - we0, 1),
                "intensity_delta": round(wi1 - wi0, 1),
            }
        )

    rows.append(
        {
            "basis": "Raw unmatched country sum",
            "countries": f"{c0_n}→{c1_n}",
            "gen_delta_twh": round(c1_g - c0_g, 1),
            "clean_delta_twh": round(cl1_g - cl0_g, 1),
            "em_delta_mtco2e": round(c1_e - c0_e, 1),
            "intensity_delta": round(
                (c1_e / c1_g * 1000.0 if c1_g > 0 else 0)
                - (c0_e / c0_g * 1000.0 if c0_g > 0 else 0),
                1,
            ),
        }
    )
    fp_id = (
        round(fp["end_intensity_gco2e_per_kwh"] - fp["start_intensity_gco2e_per_kwh"], 1)
        if (
            fp["end_intensity_gco2e_per_kwh"] is not None
            and fp["start_intensity_gco2e_per_kwh"] is not None
        )
        else None
    )
    rows.append(
        {
            "basis": "Fixed-panel shared countries",
            "countries": str(fp["country_count"]),
            "gen_delta_twh": safe_float(fp["generation_change_twh"], 1),
            "clean_delta_twh": safe_float(fp_cln["generation_change_twh"], 1),
            "em_delta_mtco2e": safe_float(fp["emissions_change_mtco2e"], 1),
            "intensity_delta": fp_id,
        }
    )
    answer = (
        f"Coverage check ({req.start_year}→{req.end_year}): raw country counts moved "
        f"{c0_n}→{c1_n}, while the fixed panel keeps {fp['country_count']} shared countries "
        f"(gen delta {safe_float(fp['generation_change_twh'], 1)} TWh)."
    )
    cov = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=fp["country_count"],
        country_count=fp["country_count"],
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=fp["country_count"],
    )
    return AskDataResponse(
        status="answered",
        question_type="progress_vs_coverage_effect",
        question_label="Progress vs release-coverage & estimation effect",
        answer_text=answer,
        calculation=(
            "Side-by-side deltas on Published World row, Raw unmatched country sum, "
            "and Fixed-panel shared countries intersection."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": "World", "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="total+subtotal",
            sources=["Total generation", "Clean"],
            row_count=c0_n + c1_n,
            area_scope="countries",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=fp["country_count"],
        supporting_rows=rows,
        caveats=[
            "The CSV lacks a row-level reported-vs-estimated provenance flag.",
            "Always compare unmatched country sums against fixed-panel results.",
        ],
        coverage=cov,
        units={"generation": "TWh", "emissions": "MtCO2e", "intensity": "gCO2e/kWh"},
    )


def _q19_gen_vs_em_share(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year(df, req.end_year)
    sub = df.loc[
        (df["area"] == req.area)
        & (df["year"] == req.end_year)
        & (df["row_type"] == RowType.FUEL.value)
    ].copy()
    if sub.empty:
        return _no_data(
            settings,
            "gen_vs_emissions_share_alignment",
            "Generation share vs emissions share by fuel",
            f"{req.area} lacks single-fuel rows in {req.end_year}.",
            area=req.area,
            end_year=req.end_year,
        )

    tot_gen = float(sub["generation_twh"].sum())
    tot_em = float(sub["emissions_mtco2e"].fillna(0.0).sum())
    rows: list[dict[str, Any]] = []
    over_em: list[str] = []
    for _, r in sub.iterrows():
        gen = float(r["generation_twh"]) if pd.notna(r["generation_twh"]) else 0.0
        em = float(r["emissions_mtco2e"]) if pd.notna(r["emissions_mtco2e"]) else 0.0
        gs = (gen / tot_gen * 100.0) if tot_gen > 0 else 0.0
        es = (em / tot_em * 100.0) if tot_em > 0 else 0.0
        gap = es - gs
        if gap > 0.05:
            over_em.append(str(r["electricity_source"]))
        rows.append(
            {
                "fuel": str(r["electricity_source"]),
                "gen_share_pct": round(gs, 2),
                "emissions_share_pct": round(es, 2),
                "gap_pp": round(gap, 2),
                "intensity_gco2e_kwh": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
            }
        )
    rows.sort(key=lambda r: r["gap_pp"], reverse=True)
    answer = (
        f"In {req.area} ({req.end_year}), fuels whose emissions share exceeds generation share "
        f"(by >0.05 pp): {', '.join(over_em) if over_em else 'none'}."
    )
    cov, area_type = _single_cov(df, settings, req.area, req.end_year, req.end_year)
    return AskDataResponse(
        status="answered",
        question_type="gen_vs_emissions_share_alignment",
        question_label="Generation share vs emissions share by fuel",
        answer_text=answer,
        calculation=(
            "Evaluated strictly across row_type == 'fuel' (9 fuels): "
            "gap_pp = (fuel_em / sum(fuel_em) − fuel_gen / sum(fuel_gen)) × 100."
        ),
        comparison_years={"start_year": None, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel",
            sources=list(FUEL_SOURCES),
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=rows,
        caveats=[
            "Coal/Gas carry CHP and 2017-factor caveats; Bioenergy factor may be understated.",
        ],
        coverage=cov,
        units={"share": "%", "gap_pp": "percentage points", "intensity": "gCO2e/kWh"},
    )


def _q20_target_alignment(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    rdf = repo.get_regions_df()
    sub = rdf.loc[
        (rdf["electricity_source"].isin(["Clean", "Renewables"]))
        & (rdf["year"].isin([req.start_year, req.end_year]))
    ]
    piv = sub.pivot_table(
        index=["area", "electricity_source"],
        columns="year",
        values="share_of_generation_pct",
        aggfunc="first",
    )
    ctx_rows: list[dict[str, Any]] = []
    if req.start_year in piv.columns and req.end_year in piv.columns:
        for (area, src), r in piv.iterrows():
            v0, v1 = safe_float(r[req.start_year], 2), safe_float(r[req.end_year], 2)
            if v0 is None or v1 is None:
                continue
            ctx_rows.append(
                {
                    "region_context_only": str(area),
                    "source": str(src),
                    "start_share_pct": v0,
                    "end_share_pct": v1,
                    "observed_change_pp": round(v1 - v0, 2),
                }
            )
    ctx_rows = ctx_rows[:16]
    cov = build_coverage_info(
        settings=settings,
        area_scope="regions",
        area_count=len(ctx_rows),
        year_min=req.start_year,
        year_max=req.end_year,
    )
    return AskDataResponse(
        status="unanswerable",
        question_type="target_alignment_check",
        question_label="Target alignment check (external targets required)",
        answer_text=(
            "This question can't be answered from this dataset because climate and energy "
            "targets are not included."
        ),
        calculation=(
            "No target-gap calculation performed. Supporting table shows observed historical "
            "Clean & Renewables share shifts strictly as non-target baseline context."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": "regions"},
        rows_used=RowsUsedInfo(
            role="subtotal",
            sources=["Clean", "Renewables"],
            row_count=len(ctx_rows),
            area_scope="regions",
        ),
        supporting_rows=ctx_rows,
        missing_data_note=(
            "Join a dated external target registry (e.g., national NDCs, EU 2030 renewable goals, "
            "or COP28 tripling pledges) to test observed generation/capacity trajectories "
            "against policy benchmarks with uncertainty stated clearly."
        ),
        caveats=[
            "Observed historical trajectories alone cannot tell whether a region is 'on track'.",
            "Use Forecast Lab only for exploratory univariate trend checks (not policy targets).",
        ],
        coverage=cov,
        units={"share": "%", "observed_change": "percentage points"},
    )


def dispatch_question_20(
    repo: EmberRepository,
    settings: Settings,
    request: AskDataRequest,
    qtype: str,
) -> AskDataResponse | None:
    """Dispatch any of the 20 analytical questions, or return None if unrecognized."""
    handlers = {
        "clean_vs_demand_growth": _q01_clean_vs_demand,
        "fossil_growing_absolute": _q02_fossil_growing_abs,
        "emissions_change_drivers": _q03_emissions_drivers,
        "coal_decline_persistence": _q04_coal_persistence,
        "gas_vs_coal_displacement": _q05_gas_vs_coal,
        "solar_growth_abs_vs_pct": _q06_solar_abs_vs_pct,
        "wind_solar_vs_intensity": _q07_wind_solar_intensity,
        "high_renewable_high_emissions": _q08_high_re_high_em,
        "capacity_vs_generation_growth": _q09_cap_vs_gen_growth,
        "capacity_added_fossil_unchanged": _q10_cap_added_fossil_up,
        "hydro_variability_clean_volatility": _q11_hydro_variability,
        "emissions_generation_decoupling": _q12_decoupling,
        "import_dependent_systems": _q13_import_dependent,
        "bloc_patterns_oecd_g20": _q14_bloc_patterns,
        "transition_inequality_per_capita": _q15_transition_inequality,
        "high_clean_low_headroom": _q16_high_clean_headroom,
        "bioenergy_materiality_in_clean": _q17_bioenergy_materiality,
        "progress_vs_coverage_effect": _q18_progress_vs_coverage,
        "gen_vs_emissions_share_alignment": _q19_gen_vs_em_share,
        "target_alignment_check": _q20_target_alignment,
    }
    handler = handlers.get(qtype)
    if handler is None:
        return None
    return handler(repo, settings, request)


__all__ = [
    "DEEP_DIVE_20_PRESETS",
    "DEEP_DIVE_20_TYPES",
    "SOURCE_ROLE_MAP",
    "dispatch_question_20",
]
