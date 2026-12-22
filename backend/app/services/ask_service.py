"""Deterministic, no-paid-API 'Ask the Data' service backed by whitelisted functions."""

from __future__ import annotations

import re
from typing import Any

import pandas as pd

from app.config import COUNTRY_AREA_TYPE, FUEL_SOURCES, SOURCE_ROLE_MAP, Settings
from app.ingestion import EmberRepository
from app.schemas import AskDataRequest, AskDataResponse, AskPreset, RowsUsedInfo

from .analytics_utils import (
    build_coverage_info,
    compute_fixed_panel_comparison,
    safe_float,
    validate_area,
    validate_source,
    validate_year,
    validate_year_range,
)
from .ask_questions_20 import (
    DEEP_DIVE_20_PRESETS,
    DEEP_DIVE_20_TYPES,
    dispatch_question_20,
)
from .errors import ApiValidationError
from .rankings_service import get_rankings

WHITELISTED_QUESTION_TYPES: tuple[str, ...] = (
    "largest_source_change",
    "share_change_pp",
    "top_areas_metric",
    "year_to_year_comparison",
    "intensity_trend",
    "coverage_summary",
    *DEEP_DIVE_20_TYPES,
)

SUGGESTED_QUESTIONS: tuple[AskPreset, ...] = (
    AskPreset(
        id="world_largest_growth",
        label="Which source grew the most in World (2015→2025)?",
        question_type="largest_source_change",
        defaults={"area": "World", "start_year": 2015, "end_year": 2025},
    ),
    AskPreset(
        id="world_coal_share_change",
        label="How did coal share change in World since 2000?",
        question_type="share_change_pp",
        defaults={"area": "World", "source": "Coal", "start_year": 2000, "end_year": 2024},
    ),
    AskPreset(
        id="top_solar_growth",
        label="Top 5 countries by solar TWh added (2015→2024)",
        question_type="top_areas_metric",
        defaults={
            "area_scope": "countries",
            "source": "Solar",
            "metric": "delta_twh",
            "start_year": 2015,
            "end_year": 2024,
            "top_n": 5,
        },
    ),
    AskPreset(
        id="world_2024_2025_compare",
        label="Compare World generation & emissions (2024→2025)",
        question_type="year_to_year_comparison",
        defaults={"area": "World", "start_year": 2024, "end_year": 2025},
    ),
    AskPreset(
        id="world_intensity_trend",
        label="How did World emissions intensity trend (2000→2024)?",
        question_type="intensity_trend",
        defaults={"area": "World", "start_year": 2000, "end_year": 2024},
    ),
    AskPreset(
        id="coverage_2025",
        label="How complete is 2025 country coverage?",
        question_type="coverage_summary",
        defaults={"area": "World", "start_year": 2024, "end_year": 2025},
    ),
)

_UNANSWERABLE_RULES: tuple[tuple[tuple[str, ...], str], ...] = (
    (
        ("why", "cause", "because", "reason", "policy", "subsidy", "tariff", "war"),
        (
            "This dataset reports annual electricity quantities and modelled emissions only; "
            "it contains no causal evidence, policy timelines, fuel prices, or weather drivers."
        ),
    ),
    (
        ("per capita", "population", "person", "gdp", "income"),
        "Population and macroeconomic (GDP) tables are not included in Ember's yearly CSV.",
    ),
    (
        ("price", "cost", "lcoe", "bill", "investment", "spending"),
        (
            "Electricity prices, technology costs (LCOE), and capital expenditure data "
            "are not included in this dataset."
        ),
    ),
    (
        ("weather", "rainfall", "drought", "temperature", "wind speed"),
        "Meteorological and hydrological variables are not included in this dataset.",
    ),
    (
        ("target", "pledge", "net zero", "2030", "2050", "will "),
        (
            "Policy targets and scenarios are not included. Use Forecast Lab for strictly "
            "exploratory univariate historical trend checks."
        ),
    ),
)


def get_ask_presets() -> list[AskPreset]:
    """Return clickable suggested question definitions (6 quick + 20 deep-dive)."""
    return [*SUGGESTED_QUESTIONS, *DEEP_DIVE_20_PRESETS]


def _unanswerable_response(
    *,
    settings: Settings,
    question_type: str,
    missing_data_note: str,
    area: str = "World",
    start_year: int | None = None,
    end_year: int | None = None,
) -> AskDataResponse:
    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=0,
        year_min=start_year,
        year_max=end_year,
    )
    return AskDataResponse(
        status="unanswerable",
        question_type=question_type,
        question_label="Question outside dataset scope",
        answer_text="This question can't be answered from this dataset.",
        calculation=(
            "No calculation performed (unsupported question type or missing external data)."
        ),
        comparison_years={"start_year": start_year, "end_year": end_year},
        geography={"area": area, "area_scope": None},
        rows_used=RowsUsedInfo(role="none", sources=[], row_count=0, area_scope="none"),
        missing_data_note=missing_data_note,
        suggested_question_types=list(WHITELISTED_QUESTION_TYPES),
        caveats=["No LLM or external data sources are queried in deterministic mode."],
        coverage=coverage,
        units={},
    )


def _contains_any_term(text: str, terms: tuple[str, ...]) -> bool:
    return any(re.search(rf"\b{re.escape(term)}\b", text) for term in terms)


def _route_free_text(text: str) -> tuple[str | None, str | None]:
    """Deterministically route free text or refuse unsupported domains."""
    lower = text.strip().lower()
    if not lower:
        return None, "Please select a question type or enter a specific data question."

    for keywords, missing_note in _UNANSWERABLE_RULES:
        if any(
            re.search(rf"\b{re.escape(kw.strip())}\b", lower)
            for kw in keywords
        ):
            return None, missing_note

    if any(
        p in lower for p in ("which source grew", "largest change", "grew the most", "fell most")
    ):
        return "largest_source_change", None
    if _contains_any_term(lower, ("share",)) and _contains_any_term(
        lower, ("change", "since", "pp")
    ):
        return "share_change_pp", None
    if _contains_any_term(lower, ("top", "highest", "ranked", "biggest")):
        return "top_areas_metric", None
    if _contains_any_term(lower, ("intensity",)):
        return "intensity_trend", None
    if _contains_any_term(lower, ("coverage", "missing", "complete", "completeness")) or (
        "how many countries" in lower
    ):
        return "coverage_summary", None
    if _contains_any_term(lower, ("compare", "between", "versus", "vs")):
        return "year_to_year_comparison", None
    if "keeping pace" in lower or ("clean" in lower and "demand" in lower):
        return "clean_vs_demand_growth", None
    if _contains_any_term(lower, ("decoupling", "decouple")):
        return "emissions_generation_decoupling", None
    if _contains_any_term(lower, ("bioenergy", "biomass")):
        return "bioenergy_materiality_in_clean", None
    if "import-dependent" in lower or "import dependent" in lower:
        return "import_dependent_systems", None
    if "fixed panel" in lower:
        return "progress_vs_coverage_effect", None
    if "emissions share" in lower and "generation share" in lower:
        return "gen_vs_emissions_share_alignment", None

    return (
        None,
        "Free-text phrasing did not match a verified question template. "
        "Choose one of the 6 whitelisted question types or rephrase clearly "
        "(e.g., 'which source grew the most', 'coal share change', 'intensity trend', 'coverage').",
    )


def _answer_largest_source_change(
    df: pd.DataFrame, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    if req.start_year == req.end_year:
        raise ApiValidationError(
            error_code="identical_years",
            message="start_year and end_year must differ to measure change.",
        )

    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(list(FUEL_SOURCES)))
        & (df["year"].isin([req.start_year, req.end_year]))
    ]
    area_type = str(df.loc[df["area"] == req.area, "area_type"].iloc[0])
    last_obs = int(df.loc[df["area"] == req.area, "year"].max())

    piv = sub.pivot_table(
        index="electricity_source",
        columns="year",
        values="generation_twh",
        aggfunc="first",
    )
    rows: list[dict[str, Any]] = []
    for fuel in FUEL_SOURCES:
        if fuel not in piv.index:
            continue
        v_start = (
            safe_float(piv.loc[fuel, req.start_year], 3)
            if req.start_year in piv.columns
            else None
        )
        v_end = (
            safe_float(piv.loc[fuel, req.end_year], 3)
            if req.end_year in piv.columns
            else None
        )
        delta = (
            round(v_end - v_start, 3)
            if (v_start is not None and v_end is not None)
            else None
        )
        rows.append(
            {
                "source": fuel,
                "start_twh": v_start,
                "end_twh": v_end,
                "change_twh": delta,
            }
        )

    comparable = [r for r in rows if r["change_twh"] is not None]
    if not comparable:
        return _unanswerable_response(
            settings=settings,
            question_type="largest_source_change",
            missing_data_note=(
                f"{req.area} lacks overlapping fuel rows in both "
                f"{req.start_year} and {req.end_year}."
            ),
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    comparable.sort(key=lambda r: r["change_twh"], reverse=True)
    top = comparable[0]
    bottom = comparable[-1]
    answer = (
        f"In {req.area} ({req.start_year}→{req.end_year}), {top['source']} had the largest "
        f"increase at {top['change_twh']:+,.1f} TWh "
        f"({top['start_twh']:,.1f}→{top['end_twh']:,.1f} TWh). "
        f"The smallest change / largest decline was {bottom['source']} at "
        f"{bottom['change_twh']:+,.1f} TWh."
    )
    caveats = [
        (
            "Calculated strictly over the 9 mutually exclusive fuel rows "
            "(no subtotals, no Net imports)."
        ),
        "Descriptive change only — no causal claim is made.",
    ]
    if req.end_year == settings.provisional_year:
        caveats.append(
            f"{settings.provisional_year} is provisional, partly estimated, and incomplete."
        )

    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if area_type == COUNTRY_AREA_TYPE else 0,
        year_min=req.start_year,
        year_max=req.end_year,
        area_last_years={req.area: last_obs},
    )
    return AskDataResponse(
        status="answered",
        question_type="largest_source_change",
        question_label="Largest generation change by fuel",
        answer_text=answer,
        calculation=(
            "change_twh = generation_twh(end_year) − generation_twh(start_year), "
            "evaluated across row_type == 'fuel' (9 fuels only)."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="fuel",
            sources=list(FUEL_SOURCES),
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=comparable,
        caveats=caveats,
        coverage=coverage,
        units={"generation": "TWh", "change": "TWh"},
    )


def _answer_share_change_pp(
    df: pd.DataFrame, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    validate_area(df, req.area)
    validate_source(req.source)
    validate_year_range(df, req.start_year, req.end_year)

    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"] == req.source)
        & (df["year"].isin([req.start_year, req.end_year]))
    ]
    area_type = str(df.loc[df["area"] == req.area, "area_type"].iloc[0])
    last_obs = int(df.loc[df["area"] == req.area, "year"].max())
    by_year = sub.drop_duplicates(subset=["year"]).set_index("year")

    if req.start_year not in by_year.index or req.end_year not in by_year.index:
        return _unanswerable_response(
            settings=settings,
            question_type="share_change_pp",
            missing_data_note=(
                f"{req.area} does not have '{req.source}' rows for both "
                f"{req.start_year} and {req.end_year}."
            ),
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    s_sh = safe_float(by_year.loc[req.start_year, "share_of_generation_pct"], 2)
    e_sh = safe_float(by_year.loc[req.end_year, "share_of_generation_pct"], 2)
    s_gen = safe_float(by_year.loc[req.start_year, "generation_twh"], 3)
    e_gen = safe_float(by_year.loc[req.end_year, "generation_twh"], 3)
    pp_delta = round(e_sh - s_sh, 2) if (s_sh is not None and e_sh is not None) else None
    twh_delta = round(e_gen - s_gen, 3) if (s_gen is not None and e_gen is not None) else None

    role = SOURCE_ROLE_MAP[req.source].value
    if pp_delta is None:
        return _unanswerable_response(
            settings=settings,
            question_type="share_change_pp",
            missing_data_note=(
                f"Share of generation (%) is null for '{req.source}' in {req.area} "
                f"in {req.start_year} or {req.end_year}."
            ),
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    twh_txt = f"{twh_delta:+,.1f} TWh" if twh_delta is not None else "n/a"
    answer = (
        f"In {req.area}, {req.source}'s share of generation changed by {pp_delta:+.2f} percentage "
        f"points between {req.start_year} ({s_sh:.2f}%) and {req.end_year} ({e_sh:.2f}%). "
        f"Absolute output changed by {twh_txt}."
    )
    caveats = [
        "Share changes are reported strictly in percentage points (pp), not percent.",
        (
            "Always check absolute TWh alongside share: "
            "a falling share can still accompany rising TWh."
        ),
    ]
    if req.source == "Clean":
        caveats.append("Clean = Renewables + Nuclear (includes Bioenergy).")
    elif req.source == "Renewables":
        caveats.append("Renewables includes Bioenergy, whose emissions factor may be understated.")

    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if area_type == COUNTRY_AREA_TYPE else 0,
        year_min=req.start_year,
        year_max=req.end_year,
        area_last_years={req.area: last_obs},
    )
    return AskDataResponse(
        status="answered",
        question_type="share_change_pp",
        question_label="Share change (percentage points)",
        answer_text=answer,
        calculation=(
            "delta_pp = share_of_generation_pct(end_year) − share_of_generation_pct(start_year)"
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role=role,
            sources=[req.source],
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        supporting_rows=[
            {
                "year": req.start_year,
                "source": req.source,
                "share_pct": s_sh,
                "generation_twh": s_gen,
            },
            {
                "year": req.end_year,
                "source": req.source,
                "share_pct": e_sh,
                "generation_twh": e_gen,
            },
        ],
        caveats=caveats,
        coverage=coverage,
        units={"share": "%", "share_change": "percentage points", "generation": "TWh"},
    )


def _answer_top_areas_metric(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    cmp_year = req.start_year if req.metric.startswith("delta_") else None
    rk = get_rankings(
        repo,
        settings,
        year=req.end_year,
        compare_year=cmp_year,
        fixed_panel=bool(cmp_year),
        source=req.source,
        metric=req.metric,
        area_scope=req.area_scope,
        include_tiny_systems=req.include_tiny_systems,
        sort_order="desc",
        limit=req.top_n,
        offset=0,
    )
    unit = rk.units.get(req.metric, "")
    top_summary = ", ".join(
        f"{item.rank}. {item.area} ({item.value:,.2f} {unit})"
        for item in rk.items
        if item.value is not None
    )
    scope_lbl = "countries/economies" if req.area_scope == "countries" else "regions/groups"
    period_lbl = f"{cmp_year}→{req.end_year}" if cmp_year else str(req.end_year)
    answer = (
        f"Top {len(rk.items)} {scope_lbl} for {req.source} ({req.metric}, {period_lbl}): "
        f"{top_summary or 'no non-null entries'}."
    )
    role = SOURCE_ROLE_MAP[req.source].value
    return AskDataResponse(
        status="answered",
        question_type="top_areas_metric",
        question_label="Top ranked areas",
        answer_text=answer,
        calculation=(
            f"Ranked {req.area_scope} descending on {req.metric} for '{req.source}'"
            + (
                f" across fixed panel ({cmp_year} & {req.end_year})."
                if cmp_year
                else f" in {req.end_year}."
            )
        ),
        comparison_years={"start_year": cmp_year, "end_year": req.end_year},
        geography={"area": None, "area_scope": req.area_scope},
        rows_used=RowsUsedInfo(
            role=role,
            sources=[req.source],
            row_count=rk.pagination.total_count,
            area_scope=req.area_scope,
        ),
        fixed_panel_used=rk.fixed_panel_applied,
        fixed_panel_country_count=rk.coverage.fixed_panel_country_count,
        supporting_rows=[
            {
                "rank": item.rank,
                "area": item.area,
                "last_observation_year": item.last_observation_year,
                "value": item.value,
                "generation_twh": item.generation_twh,
                "is_tiny_system": item.is_tiny_system,
            }
            for item in rk.items
        ],
        caveats=rk.notes,
        coverage=rk.coverage,
        units=rk.units,
    )


def _answer_year_to_year_comparison(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    area_type = str(df.loc[df["area"] == req.area, "area_type"].iloc[0])
    last_obs = int(df.loc[df["area"] == req.area, "year"].max())

    target_sources = ["Total generation", "Clean", "Renewables", "Fossil"]
    sub = df.loc[
        (df["area"] == req.area)
        & (df["electricity_source"].isin(target_sources))
        & (df["year"].isin([req.start_year, req.end_year]))
    ]
    rows: list[dict[str, Any]] = []
    lookup: dict[tuple[str, int], pd.Series] = {}
    for _, r in sub.iterrows():
        lookup[(str(r["electricity_source"]), int(r["year"]))] = r

    for src in target_sources:
        rs = lookup.get((src, req.start_year))
        re = lookup.get((src, req.end_year))
        col = "generation_twh" if src == "Total generation" else "share_of_generation_pct"
        unit = "TWh" if src == "Total generation" else "%"
        vs = safe_float(rs[col], 2) if rs is not None else None
        ve = safe_float(re[col], 2) if re is not None else None
        rows.append(
            {
                "metric": f"{src} ({unit})",
                "start_value": vs,
                "end_value": ve,
                "delta": round(ve - vs, 2) if (vs is not None and ve is not None) else None,
            }
        )

    t_s = lookup.get(("Total generation", req.start_year))
    t_e = lookup.get(("Total generation", req.end_year))
    em_s = safe_float(t_s["emissions_mtco2e"], 2) if t_s is not None else None
    em_e = safe_float(t_e["emissions_mtco2e"], 2) if t_e is not None else None
    rows.append(
        {
            "metric": "Emissions (MtCO2e)",
            "start_value": em_s,
            "end_value": em_e,
            "delta": round(em_e - em_s, 2) if (em_s is not None and em_e is not None) else None,
        }
    )

    fp = compute_fixed_panel_comparison(
        repo.get_countries_df(),
        start_year=req.start_year,
        end_year=req.end_year,
        source="Total generation",
    )
    gen_row = rows[0]
    gen_txt = (
        f"{gen_row['delta']:+,.1f} TWh ({gen_row['start_value']:,.1f}→{gen_row['end_value']:,.1f})"
        if gen_row["delta"] is not None
        else "n/a"
    )
    em_txt = (
        f"{em_e - em_s:+,.1f} MtCO2e" if (em_s is not None and em_e is not None) else "n/a"
    )
    answer = (
        f"{req.area} ({req.start_year}→{req.end_year}): Total generation changed {gen_txt} "
        f"and modelled lifecycle emissions changed {em_txt}. "
        f"Fixed-panel check ({fp['country_count']} shared countries): "
        f"generation {fp['generation_change_twh']:+,.1f} TWh."
        if fp["generation_change_twh"] is not None
        else f"{req.area} ({req.start_year}→{req.end_year}): Total generation changed {gen_txt}."
    )
    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=1 if area_type == COUNTRY_AREA_TYPE else 0,
        year_min=req.start_year,
        year_max=req.end_year,
        fixed_panel_applied=True,
        fixed_panel_country_count=fp["country_count"],
        area_last_years={req.area: last_obs},
    )
    return AskDataResponse(
        status="answered",
        question_type="year_to_year_comparison",
        question_label="Year-to-year comparison",
        answer_text=answer,
        calculation=(
            "Direct differences on fixed Ember rows (Total generation, Clean, Renewables, Fossil) "
            "plus country-only fixed-panel intersection for coverage-neutral context."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="total+subtotal",
            sources=target_sources,
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        fixed_panel_used=True,
        fixed_panel_country_count=fp["country_count"],
        supporting_rows=rows,
        caveats=[
            "Clean = Renewables + Nuclear (includes Bioenergy).",
            "Fixed-panel summary covers only countries present in both compared years.",
        ],
        coverage=coverage,
        units={"generation": "TWh", "share": "%", "emissions": "MtCO2e"},
    )


def _answer_intensity_trend(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    validate_area(df, req.area)
    validate_year_range(df, req.start_year, req.end_year)
    area_type = str(df.loc[df["area"] == req.area, "area_type"].iloc[0])
    last_obs = int(df.loc[df["area"] == req.area, "year"].max())

    sub = (
        df.loc[
            (df["area"] == req.area)
            & (df["electricity_source"] == "Total generation")
            & (df["year"] >= req.start_year)
            & (df["year"] <= req.end_year)
            & df["emissions_intensity_gco2e_per_kwh"].notna()
        ]
        .sort_values("year")
    )
    if sub.empty:
        return _unanswerable_response(
            settings=settings,
            question_type="intensity_trend",
            missing_data_note=(
                f"No emissions intensity rows available for {req.area} in that range."
            ),
            area=req.area,
            start_year=req.start_year,
            end_year=req.end_year,
        )

    first = sub.iloc[0]
    last = sub.iloc[-1]
    peak = sub.loc[sub["emissions_intensity_gco2e_per_kwh"].idxmax()]
    low = sub.loc[sub["emissions_intensity_gco2e_per_kwh"].idxmin()]
    delta = float(last["emissions_intensity_gco2e_per_kwh"]) - float(
        first["emissions_intensity_gco2e_per_kwh"]
    )
    answer = (
        f"In {req.area}, lifecycle emissions intensity moved from "
        f"{float(first['emissions_intensity_gco2e_per_kwh']):.1f} gCO2e/kWh ({int(first['year'])}) "
        f"to {float(last['emissions_intensity_gco2e_per_kwh']):.1f} gCO2e/kWh "
        f"({int(last['year'])}), a change of {delta:+.1f} gCO2e/kWh. "
        f"Peak was {float(peak['emissions_intensity_gco2e_per_kwh']):.1f} ({int(peak['year'])}); "
        f"lowest was {float(low['emissions_intensity_gco2e_per_kwh']):.1f} ({int(low['year'])})."
    )

    fp_used = False
    fp_cnt = None
    if req.area == "World":
        fp = compute_fixed_panel_comparison(
            repo.get_countries_df(),
            start_year=int(first["year"]),
            end_year=int(last["year"]),
            source="Total generation",
        )
        fp_used = True
        fp_cnt = fp["country_count"]

    coverage = build_coverage_info(
        settings=settings,
        area_scope="single_area",
        area_count=1,
        country_count=(
            fp_cnt if fp_cnt is not None else (1 if area_type == COUNTRY_AREA_TYPE else 0)
        ),
        year_min=int(first["year"]),
        year_max=int(last["year"]),
        fixed_panel_applied=fp_used,
        fixed_panel_country_count=fp_cnt,
        area_last_years={req.area: last_obs},
    )
    return AskDataResponse(
        status="answered",
        question_type="intensity_trend",
        question_label="Emissions intensity trend",
        answer_text=answer,
        calculation=(
            "emissions_intensity_gco2e_per_kwh = emissions_mtco2e / generation_twh × 1000 "
            "on Total generation row (never averaged across areas)."
        ),
        comparison_years={"start_year": int(first["year"]), "end_year": int(last["year"])},
        geography={"area": req.area, "area_type": area_type, "area_scope": "single_area"},
        rows_used=RowsUsedInfo(
            role="total",
            sources=["Total generation"],
            row_count=int(len(sub)),
            area_scope="single_area",
        ),
        fixed_panel_used=fp_used,
        fixed_panel_country_count=fp_cnt,
        supporting_rows=[
            {
                "year": int(r["year"]),
                "intensity_gco2e_per_kwh": safe_float(r["emissions_intensity_gco2e_per_kwh"], 2),
                "emissions_mtco2e": safe_float(r["emissions_mtco2e"], 2),
                "generation_twh": safe_float(r["generation_twh"], 2),
            }
            for _, r in sub.iloc[::-1].head(12).iterrows()
        ],
        caveats=[
            "Emissions are modelled lifecycle estimates; bioenergy factors may be understated.",
            "Descriptive trend only — does not prove causal drivers.",
        ],
        coverage=coverage,
        units={"intensity": "gCO2e/kWh", "emissions": "MtCO2e", "generation": "TWh"},
    )


def _answer_coverage_summary(
    repo: EmberRepository, settings: Settings, req: AskDataRequest
) -> AskDataResponse:
    df = repo.get_dataframe()
    countries_df = repo.get_countries_df()
    regions_df = repo.get_regions_df()
    validate_year(df, req.end_year)
    report = repo.get_validation_report()
    cov = report.coverage

    c_yr = countries_df.loc[
        (countries_df["year"] == req.end_year)
        & (countries_df["electricity_source"] == "Total generation")
        & countries_df["generation_twh"].notna()
    ]
    c_count = int(c_yr["area"].nunique())
    c_sum = float(c_yr["generation_twh"].sum())

    w_yr = regions_df.loc[
        (regions_df["area"] == "World")
        & (regions_df["year"] == req.end_year)
        & (regions_df["electricity_source"] == "Total generation")
    ]
    w_val = float(w_yr["generation_twh"].iloc[0]) if len(w_yr) > 0 else None
    gap = (w_val - c_sum) if w_val is not None else None
    gap_pct = (gap / w_val * 100.0) if (gap is not None and w_val) else None

    gap_clause = (
        f" Their generation sums to {c_sum:,.1f} TWh vs the World row of {w_val:,.1f} TWh "
        f"(gap of {gap:,.1f} TWh, {gap_pct:.1f}%)."
        if w_val is not None and gap is not None and gap_pct is not None
        else f" Their generation sums to {c_sum:,.1f} TWh (no World row for {req.end_year})."
    )
    answer = (
        f"In {req.end_year}, {c_count} of {cov.country_count} countries/economies have "
        f"Total generation rows.{gap_clause} Across the dataset, {len(cov.early_stopping_areas)} "
        f"areas stop before {settings.latest_reported_year}."
    )
    coverage = build_coverage_info(
        settings=settings,
        area_scope="countries",
        area_count=c_count,
        country_count=c_count,
        selected_year=req.end_year,
        year_min=cov.year_min,
        year_max=cov.year_max,
    )
    supporting = [
        {
            "metric": f"Countries present ({req.end_year})",
            "value": c_count,
        },
        {
            "metric": "Total countries/economies in file",
            "value": cov.country_count,
        },
        {
            "metric": f"Sum of country totals ({req.end_year}, TWh)",
            "value": round(c_sum, 3),
        },
        {
            "metric": f"World row ({req.end_year}, TWh)",
            "value": safe_float(w_val, 3),
        },
        {
            "metric": "Gap vs World (TWh)",
            "value": safe_float(gap, 3),
        },
        {
            "metric": f"Early-stopping areas (< {settings.latest_reported_year})",
            "value": len(cov.early_stopping_areas),
        },
    ]
    return AskDataResponse(
        status="answered",
        question_type="coverage_summary",
        question_label="Dataset coverage summary",
        answer_text=answer,
        calculation=(
            "Count distinct countries with non-null Total generation in end_year; "
            "compare sum(country totals) against World Total generation row."
        ),
        comparison_years={"start_year": req.start_year, "end_year": req.end_year},
        geography={"area": "World", "area_scope": "countries"},
        rows_used=RowsUsedInfo(
            role="total",
            sources=["Total generation"],
            row_count=c_count,
            area_scope="countries",
        ),
        supporting_rows=supporting,
        caveats=[
            "The CSV lacks a row-level reported-vs-estimated provenance column.",
        ],
        coverage=coverage,
        units={"generation": "TWh", "gap_pct": "%"},
    )


def answer_question(
    repo: EmberRepository,
    settings: Settings,
    request: AskDataRequest,
) -> AskDataResponse:
    """Route and answer a whitelisted deterministic data question or refuse honestly."""
    qtype = request.question_type
    if qtype is None or qtype == "free_text":
        routed, missing_note = _route_free_text(request.free_text or "")
        if routed is None:
            return _unanswerable_response(
                settings=settings,
                question_type="free_text",
                missing_data_note=missing_note or "Unsupported question.",
                area=request.area,
                start_year=request.start_year,
                end_year=request.end_year,
            )
        qtype = routed

    df = repo.get_dataframe()
    if qtype == "largest_source_change":
        return _answer_largest_source_change(df, settings, request)
    if qtype == "share_change_pp":
        return _answer_share_change_pp(df, settings, request)
    if qtype == "top_areas_metric":
        return _answer_top_areas_metric(repo, settings, request)
    if qtype == "year_to_year_comparison":
        return _answer_year_to_year_comparison(repo, settings, request)
    if qtype == "intensity_trend":
        return _answer_intensity_trend(repo, settings, request)
    if qtype == "coverage_summary":
        return _answer_coverage_summary(repo, settings, request)

    deep_resp = dispatch_question_20(repo, settings, request, qtype)
    if deep_resp is not None:
        return deep_resp

    return _unanswerable_response(
        settings=settings,
        question_type=str(qtype),
        missing_data_note=(
            f"Question type '{qtype}' is not in the deterministic whitelist. "
            f"Supported types: {', '.join(WHITELISTED_QUESTION_TYPES)}."
        ),
        area=request.area,
        start_year=request.start_year,
        end_year=request.end_year,
    )
