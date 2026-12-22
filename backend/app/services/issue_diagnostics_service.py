"""Tailored diagnostic charts, tables, explanations, and solutions for all 20 issues."""

from __future__ import annotations

from typing import Any

import pandas as pd

from app.config import (
    FUEL_SOURCES,
    GROUP_FLAG_COLUMNS,
    RowType,
    Settings,
)
from app.ingestion import EmberRepository
from app.schemas import IssueDetailResponse, IssueDiagnosticChart
from app.validation.checks import _detect_cap_falling_gen_rising, _detect_series_breaks
from app.validation.schemas import IssueRecord

from .analytics_utils import build_coverage_info, safe_float
from .errors import ApiValidationError

_GROUP_REGION_MAP: tuple[tuple[str, str, str], ...] = (
    ("g20_member", "G20", "G20 (19 member countries vs region row)"),
    ("eu_member", "EU", "EU (static current membership vs region row)"),
    ("oecd_member", "OECD", "OECD (static current membership vs region row)"),
    ("g7_member", "G7", "G7 (7 countries vs region row)"),
    ("asean_member", "ASEAN", "ASEAN (10 countries; Timor-Leste absent)"),
)

_CAPACITY_BASIS: dict[str, str] = {
    "Coal": "Gross capacity",
    "Gas": "Gross capacity",
    "Other fossil": "Net / mixed",
    "Nuclear": "Net capacity",
    "Hydro": "Net capacity",
    "Wind": "Net capacity",
    "Solar": "Mixed AC & DC ratings",
    "Bioenergy": "Net capacity",
    "Other renewables": "Net capacity",
}


def _story(measures: str, solves: str, shows: str, watch_outs: str) -> dict[str, str]:
    return {
        "measures": measures,
        "solves": solves,
        "shows": shows,
        "watch_outs": watch_outs,
    }


def _col(
    key: str,
    label: str,
    *,
    align: str = "left",
    fmt: str | None = None,
    dec: int = 1,
) -> dict:
    d: dict[str, Any] = {"key": key, "label": label, "align": align}
    if fmt:
        d["format"] = fmt
        d["decimals"] = dec
    return d


def _latest_common_year(countries_df: pd.DataFrame, preferred: int) -> int:
    years = sorted(int(y) for y in countries_df["year"].dropna().unique().tolist())
    return preferred if preferred in years else years[-1]


def _build_detail_payload(
    issue: IssueRecord,
    repo: EmberRepository,
    settings: Settings,
) -> IssueDetailResponse:
    df = repo.get_dataframe()
    cdf = repo.get_countries_df()
    rdf = repo.get_regions_df()
    report = repo.get_validation_report()
    cov = report.coverage
    prov_yr = settings.provisional_year
    rep_yr = _latest_common_year(cdf, settings.latest_reported_year)
    num = issue.number

    what_happens = issue.description
    why_it_matters = "Without explicit handling, analysts can draw misleading conclusions."
    solution_implemented = issue.recommendation or "Flagged cleanly without altering source data."
    methodology_context = (
        "Grounded in Ember's CC BY 4.0 Yearly Electricity Data and published methodology PDF. "
        "Anomalies are questions to investigate, not proof of an Ember error."
    )
    chart: IssueDiagnosticChart
    table_caption = f"Evidence table for Issue #{num}: {issue.title}"
    table_columns: list[dict[str, Any]] = []
    table_rows: list[dict[str, Any]] = []
    units: dict[str, str] = {"generation": "TWh"}

    if num == 1:
        c_rep = cdf.loc[
            (cdf["year"] == rep_yr) & (cdf["electricity_source"] == "Total generation")
        ]
        c_prov = cdf.loc[
            (cdf["year"] == prov_yr) & (cdf["electricity_source"] == "Total generation")
        ]
        w_prov = rdf.loc[
            (rdf["area"] == "World")
            & (rdf["year"] == prov_yr)
            & (rdf["electricity_source"] == "Total generation")
        ]
        w_rep = rdf.loc[
            (rdf["area"] == "World")
            & (rdf["year"] == rep_yr)
            & (rdf["electricity_source"] == "Total generation")
        ]
        rep_sum = float(c_rep["generation_twh"].sum()) if len(c_rep) else 0.0
        prov_sum = float(c_prov["generation_twh"].sum()) if len(c_prov) else 0.0
        w_rep_v = float(w_rep["generation_twh"].iloc[0]) if len(w_rep) else rep_sum
        w_prov_v = float(w_prov["generation_twh"].iloc[0]) if len(w_prov) else prov_sum
        present_prov = set(c_prov["area"].astype(str).tolist())
        missing_df = (
            c_rep.loc[~c_rep["area"].astype(str).isin(present_prov)]
            .sort_values("generation_twh", ascending=False)
            .head(15)
        )
        gap_twh = round(w_prov_v - prov_sum, 1)
        what_happens = (
            f"Only {c_prov['area'].nunique()} of {cov.country_count} countries/economies have "
            f"{prov_yr} rows in the file, yet the World row includes Ember's estimates for "
            f"missing countries (creating a {gap_twh:,.1f} TWh gap against summed country rows)."
        )
        why_it_matters = (
            f"Naive country sums for {prov_yr} understate global electricity generation and make "
            f"year-on-year comparisons look distorted when countries drop out of the panel."
        )
        solution_implemented = (
            f"Every view displaying {prov_yr} shows a prominent provisional banner, and "
            "year-over-year comparisons support fixed-panel mode (shared countries only)."
        )
        chart = IssueDiagnosticChart(
            title=f"Sum of country rows vs World row ({rep_yr} vs {prov_yr})",
            subtitle="Missing countries create a gap between summed country rows and World.",
            chart_type="bar",
            x_key="label",
            unit="TWh",
            series=[
                {"key": "countries_sum", "label": "Sum of country rows (TWh)", "color": "#3b9ab2"},
                {"key": "world_total", "label": "World row (TWh)", "color": "#1c5d63"},
            ],
            data=[
                {
                    "label": f"{rep_yr} ({c_rep['area'].nunique()} countries)",
                    "countries_sum": round(rep_sum, 1),
                    "world_total": round(w_rep_v, 1),
                },
                {
                    "label": f"{prov_yr} ({c_prov['area'].nunique()} countries)",
                    "countries_sum": round(prov_sum, 1),
                    "world_total": round(w_prov_v, 1),
                },
            ],
            story=_story(
                f"Compares summed country Total generation against Ember's World row "
                f"in {rep_yr} and {prov_yr}.",
                f"Prevents treating partial {prov_yr} country sums as complete global output.",
                f"In {prov_yr}, summed countries lag the World row by {gap_twh:,.1f} TWh.",
                "Always check fixed-panel country counts before citing global annual deltas.",
            ),
        )
        table_caption = f"Largest economies present in {rep_yr} but missing in {prov_yr}"
        table_columns = [
            _col("area", "Country / Economy"),
            _col("ember_region", "Ember region"),
            _col("gen_twh", f"{rep_yr} Generation (TWh)", align="right", fmt="number", dec=1),
            _col("last_year", "Last year", align="right"),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "ember_region": str(r["ember_region"]) if pd.notna(r["ember_region"]) else None,
                "gen_twh": safe_float(r["generation_twh"], 2),
                "last_year": int(r["area_last_year_derived"]),
            }
            for _, r in missing_df.iterrows()
        ]
        if not table_rows:
            table_rows = [
                {"area": "None missing", "ember_region": "—", "gen_twh": 0.0, "last_year": prov_yr}
            ]

    elif num == 2:
        last_by_area = (
            df.groupby(["area", "area_type"], sort=True)["year"].max().reset_index()
        )
        counts = last_by_area.groupby("year")["area"].count().sort_index()
        early_rows = last_by_area.loc[last_by_area["year"] < rep_yr].sort_values(["year", "area"])
        what_happens = (
            f"{len(early_rows)} areas terminate before {rep_yr} (for example Ukraine stops in "
            "2022 because official data publication paused after November 2022)."
        )
        why_it_matters = (
            "Comparing the 'latest available' year across countries silently compares different "
            "calendar years, masking missing recent shocks or clean-energy additions."
        )
        solution_implemented = (
            "Every Geography row and multi-area comparison displays each area's exact "
            "last_observation_year and emits a warning banner when compared areas differ."
        )
        chart = IssueDiagnosticChart(
            title="Number of areas by final observation year",
            subtitle="Shows which areas stopped updating prior to the latest reported year.",
            chart_type="bar",
            x_key="last_year",
            unit="areas",
            series=[{"key": "area_count", "label": "Areas ending in year", "color": "#c77d4e"}],
            data=[{"last_year": str(int(y)), "area_count": int(c)} for y, c in counts.items()],
            story=_story(
                "Counts how many countries/regions have their very last row in each calendar year.",
                "Exposes stale country series hidden inside cross-country tables.",
                f"{len(early_rows)} areas stop prior to {rep_yr}, led by Ukraine (2022).",
                "Never compare country totals without checking the 'Last yr' column.",
            ),
        )
        table_caption = f"Areas whose data series ends before {rep_yr}"
        table_columns = [
            _col("area", "Area"),
            _col("area_type", "Area type"),
            _col("last_year", "Last observation year", align="right"),
        ]
        table_rows = [
            {"area": str(r["area"]), "area_type": str(r["area_type"]), "last_year": int(r["year"])}
            for _, r in early_rows.iterrows()
        ]
        units = {"areas": "count"}

    elif num == 3:
        breaks = _detect_series_breaks(df)
        target_area = breaks[0]["area"] if breaks else str(cdf["area"].iloc[0])
        break_to = breaks[0]["to_year"] if breaks else rep_yr
        sub = (
            df.loc[
                (df["area"] == target_area)
                & (df["electricity_source"] == "Total generation")
                & (df["year"] >= break_to - 4)
                & (df["year"] <= break_to + 5)
            ]
            .sort_values("year")
        )
        what_happens = (
            "Germany jumps from 38.58 TWh (gas only) in 1989 to 542.26 TWh across many fuels in "
            "1990 — a false +1,306% surge caused by coverage expansion rather than real build-out."
        )
        why_it_matters = (
            "Trend lines, growth rankings, and forecasting models that cross a structural break "
            "dramatically distort slope estimates and prediction intervals."
        )
        solution_implemented = (
            "Our general break detector (>300% consecutive-year Total generation jump with fuels "
            "appearing/disappearing) automatically trims Forecast Lab fitting to post-break years."
        )
        chart = IssueDiagnosticChart(
            title=f"{target_area} Total generation around detected break",
            subtitle="Pre-break vs post-break jump showing the reporting discontinuity.",
            chart_type="bar",
            x_key="year",
            unit="TWh",
            series=[
                {
                    "key": "generation_twh",
                    "label": "Total generation (TWh)",
                    "color": "#8b1e1e",
                }
            ],
            data=[
                {"year": str(int(r["year"])), "generation_twh": safe_float(r["generation_twh"], 2)}
                for _, r in sub.iterrows()
            ],
            story=_story(
                f"Annual Total generation for {target_area} around the detected break year.",
                "Distinguishes reporting-scope jumps from real power-system growth.",
                f"A step jump occurs into {break_to} accompanied by fuel rows appearing.",
                "Fit historical trends and forecasts only on post-break segments.",
            ),
        )
        table_caption = "All detected structural series breaks"
        table_columns = [
            _col("area", "Area"),
            _col("span", "Jump span"),
            _col("prev_gen_twh", "Before (TWh)", align="right", fmt="number", dec=2),
            _col("curr_gen_twh", "After (TWh)", align="right", fmt="number", dec=2),
            _col("pct_change", "Jump (%)", align="right", fmt="number", dec=1),
            _col("appeared", "Fuels appeared"),
        ]
        table_rows = [
            {
                "area": b["area"],
                "span": f"{b['from_year']}→{b['to_year']}",
                "prev_gen_twh": b["prev_gen_twh"],
                "curr_gen_twh": b["curr_gen_twh"],
                "pct_change": b["pct_change"],
                "appeared": ", ".join(b["fuels_appeared"]) or "—",
            }
            for b in breaks
        ]

    elif num == 4:
        apy = cov.areas_per_year
        years = sorted(apy.keys())
        what_happens = (
            "Before 2000, the file covers only 22 areas (1985–1989) and 52 areas (1990–1999), "
            "has no World row, and reports zero installed capacity records."
        )
        why_it_matters = (
            "Summing available countries before 2000 creates a massive fake jump in the year 2000 "
            "when ~170 more economies enter the dataset simultaneously."
        )
        solution_implemented = (
            "Any view touching years < 2000 displays an explicit historical coverage warning, "
            "and default chart windows start at 2000."
        )
        chart = IssueDiagnosticChart(
            title="Distinct areas reporting per calendar year (1985–2025)",
            subtitle="Notice the step changes in 1990, 2000, and the provisional drop in 2025.",
            chart_type="line",
            x_key="year",
            unit="areas",
            series=[{"key": "areas", "label": "Areas present", "color": "#1c5d63"}],
            data=[{"year": str(y), "areas": apy[y]} for y in years],
            story=_story(
                "Tracks the number of distinct countries and regions present each year.",
                "Stops analysts from misinterpreting 1999→2000 entry jumps as demand growth.",
                "Coverage jumps from a few dozen areas pre-2000 to >220 in 2000, "
                "then dips in 2025.",
                "Use 2000+ for global totals and fixed-panel mode across coverage cliffs.",
            ),
        )
        eras = [
            (
                "1985–1989",
                [apy[y] for y in years if 1985 <= y <= 1989],
                "No World row, no capacity",
            ),
            (
                "1990–1999",
                [apy[y] for y in years if 1990 <= y <= 1999],
                "No World row, no capacity",
            ),
            (
                "2000–2023",
                [apy[y] for y in years if 2000 <= y <= 2023],
                "Near-complete global panel",
            ),
            ("2024", [apy[y] for y in years if y == 2024], "Latest reported year"),
            ("2025", [apy[y] for y in years if y == 2025], "Provisional & partial"),
        ]
        table_caption = "Coverage eras across the dataset"
        table_columns = [
            _col("era", "Period"),
            _col("min_areas", "Min areas", align="right"),
            _col("max_areas", "Max areas", align="right"),
            _col("note", "Analytical status"),
        ]
        table_rows = [
            {
                "era": label,
                "min_areas": min(vals) if vals else 0,
                "max_areas": max(vals) if vals else 0,
                "note": note,
            }
            for label, vals, note in eras
        ]
        units = {"areas": "count"}

    elif num == 5:
        ay = df.groupby(["area", "year"])["electricity_source"].nunique().reset_index()
        inc = ay.loc[ay["electricity_source"] < 17]
        by_yr = inc.groupby("year")["area"].count().sort_index()
        what_happens = (
            f"{len(inc)} of {len(ay)} area-years contain fewer than 17 source rows. "
            "An absent row indicates missing reporting rather than a confirmed zero."
        )
        why_it_matters = (
            "Coercing missing rows to zero fabricates fake zeros in fuel charts and breaks "
            "missingness diagnostics."
        )
        solution_implemented = (
            "Ingestion preserves missing rows and nulls separately from reported zeros; "
            "all UI tables render missing values as '—' (em dash)."
        )
        chart = IssueDiagnosticChart(
            title="Area-years with fewer than 17 source rows by year",
            subtitle="Counts incomplete area-year panels where one or more source rows are absent.",
            chart_type="bar",
            x_key="year",
            unit="area-years",
            series=[{"key": "incomplete", "label": "Incomplete area-years", "color": "#3b9ab2"}],
            data=[{"year": str(int(y)), "incomplete": int(c)} for y, c in by_yr.items()],
            story=_story(
                "Counts area-year pairs missing at least one of the 17 expected source labels.",
                "Highlights structural gaps so missing rows are never mistaken for zeros.",
                f"{len(inc)} area-years have incomplete source rows across the file.",
                "Always keep missing rows distinct from reported 0.0 TWh values.",
            ),
        )
        lowest = inc.sort_values(["electricity_source", "year", "area"]).head(15)
        table_caption = "Sample area-years with the fewest source rows"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("source_count", "Sources present (of 17)", align="right"),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "source_count": int(r["electricity_source"]),
            }
            for _, r in lowest.iterrows()
        ]
        units = {"area-years": "count"}

    elif num == 6:
        bad = df.loc[df["flag_impossible_cf_derived"]].sort_values(
            "capacity_factor_ratio_derived", ascending=False
        )
        top = bad.head(15)
        what_happens = (
            f"{len(bad)} rows (with capacity ≥ 0.1 GW) report more electricity generated in a year "
            "than plants could produce running at 100% capacity for all 8,760 hours."
        )
        why_it_matters = (
            "Computing standard capacity factors blindly yields physically impossible values "
            "(up to >1,500%) and corrupts technology-efficiency comparisons."
        )
        solution_implemented = (
            "Capacity view restricts ratios strictly to single-fuel rows ≥ 0.1 GW, renames it "
            "'rough annual utilisation proxy', flags >100% rows, and never averages across areas."
        )
        chart = IssueDiagnosticChart(
            title="Top flagged rows where generation exceeds annual capacity maximum",
            subtitle=(
                "Rough annual utilisation proxy (%) — 100% equals running full output "
                "8,760 hrs/yr."
            ),
            chart_type="bar",
            x_key="label",
            unit="%",
            series=[{"key": "proxy_pct", "label": "Rough proxy (%)", "color": "#c53030"}],
            data=[
                {
                    "label": f"{r['area']} {r['electricity_source']} ({int(r['year'])})",
                    "proxy_pct": round(float(r["capacity_factor_ratio_derived"]) * 100.0, 1),
                }
                for _, r in top.head(10).iterrows()
            ],
            story=_story(
                "Shows gen / (cap × 8.76) × 100% for the most extreme flagged rows.",
                "Surfaces physically impossible capacity-vs-generation pairs immediately.",
                f"{len(bad)} rows exceed 100%, including single-fuel rows and subtotals.",
                "Investigate capacity scope (CHP, captive plants, co-firing) first.",
            ),
        )
        table_caption = "Top 15 flagged impossible-utilisation rows (capacity ≥ 0.1 GW)"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("source", "Source"),
            _col("generation_twh", "Gen (TWh)", align="right", fmt="number", dec=3),
            _col("capacity_gw", "Cap (GW)", align="right", fmt="number", dec=2),
            _col("proxy_pct", "Proxy (%)", align="right", fmt="number", dec=1),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "source": str(r["electricity_source"]),
                "generation_twh": safe_float(r["generation_twh"], 3),
                "capacity_gw": safe_float(r["capacity_gw"], 2),
                "proxy_pct": round(float(r["capacity_factor_ratio_derived"]) * 100.0, 1),
            }
            for _, r in top.iterrows()
        ]
        units = {"proxy": "%", "generation": "TWh", "capacity": "GW"}

    elif num == 7:
        findings = _detect_cap_falling_gen_rising(df)
        jp = df.loc[
            (df["area"] == "Japan")
            & (df["electricity_source"] == "Bioenergy")
            & (df["year"] >= 2000)
        ].sort_values("year")
        if len(jp) >= 2:
            series_df = jp
            label_name = "Japan Bioenergy"
        elif findings:
            f0 = findings[0]
            series_df = df.loc[
                (df["area"] == f0["area"])
                & (df["electricity_source"] == f0["source"])
            ].sort_values("year")
            label_name = f"{f0['area']} {f0['source']}"
        else:
            series_df = df.iloc[0:0]
            label_name = "No divergent series"
        what_happens = (
            "In Japan Bioenergy, reported capacity falls from 0.37 GW (2000) to 0.17 GW (2014) "
            "while generation rises to 23.628 TWh (~16× physical max), then hits 6.06 GW in 2025."
        )
        why_it_matters = (
            "Diverging capacity and generation trends suggest inconsistent plant-boundary "
            "reporting between generation surveys and capacity registries."
        )
        solution_implemented = (
            "Automated detector flags single-fuel series where capacity drops ≥25% while "
            "generation rises ≥25%, and Capacity view plots both metrics side by side."
        )
        chart = IssueDiagnosticChart(
            title=f"{label_name}: Capacity (GW) vs Generation (TWh)",
            subtitle=(
                "Classic divergence where reported capacity falls sharply while generation rises."
            ),
            chart_type="composed",
            x_key="year",
            unit="TWh / GW",
            series=[
                {
                    "key": "generation_twh",
                    "label": "Generation (TWh)",
                    "color": "#d99b26",
                    "type": "bar",
                },
                {
                    "key": "capacity_gw",
                    "label": "Capacity (GW)",
                    "color": "#1c5d63",
                    "type": "line",
                },
            ],
            data=[
                {
                    "year": str(int(r["year"])),
                    "generation_twh": safe_float(r["generation_twh"], 3),
                    "capacity_gw": safe_float(r["capacity_gw"], 2),
                }
                for _, r in series_df.iterrows()
            ],
            story=_story(
                f"Plots installed capacity (GW) alongside generation (TWh) for {label_name}.",
                "Flags registry/reporting mismatches that static snapshots hide.",
                f"Detected {len(findings)} divergent fuel series across the dataset.",
                "Do not infer efficiency breakthroughs from registry-scope jumps.",
            ),
        )
        table_caption = "Top detected capacity-falling / generation-rising fuel series"
        table_columns = [
            _col("area", "Area"),
            _col("source", "Fuel"),
            _col("span", "Span"),
            _col("cap_change", "Capacity (GW)"),
            _col("gen_change", "Generation (TWh)"),
            _col("to_cf_ratio", "End ratio", align="right", fmt="number", dec=2),
        ]
        table_rows = [
            {
                "area": f["area"],
                "source": f["source"],
                "span": f"{f['from_year']}→{f['to_year']}",
                "cap_change": f"{f['from_capacity_gw']} → {f['to_capacity_gw']}",
                "gen_change": f"{f['from_generation_twh']} → {f['to_generation_twh']}",
                "to_cf_ratio": f["to_cf_ratio"],
            }
            for f in findings[:15]
        ]

    elif num == 8:
        gz = df.loc[df["flag_gen_with_zero_cap_derived"]].sort_values(
            "generation_twh", ascending=False
        )
        top = gz.head(15)
        what_happens = (
            f"{len(gz)} rows report meaningful generation (>0.05 TWh) against exactly 0 GW "
            "capacity — for example Iran Other fossil reaches 101.6 TWh with 0 GW."
        )
        why_it_matters = (
            "Zero denominators crash naive capacity-factor calculations and suggest co-firing "
            "or multi-fuel plants are booked entirely under gas capacity."
        )
        solution_implemented = (
            "Our pipeline suppresses utilisation proxy on 0 GW rows (never dividing by zero) and "
            "flags every affected row in Capacity view with a badge and likely-cause note."
        )
        chart = IssueDiagnosticChart(
            title="Top rows reporting generation (>0.05 TWh) with 0 GW capacity",
            subtitle="Co-firing plants are often booked under a single primary fuel capacity.",
            chart_type="bar",
            x_key="label",
            unit="TWh",
            series=[
                {
                    "key": "generation_twh",
                    "label": "Generation with 0 GW cap (TWh)",
                    "color": "#d99b26",
                }
            ],
            data=[
                {
                    "label": f"{r['area']} {r['electricity_source']} ({int(r['year'])})",
                    "generation_twh": safe_float(r["generation_twh"], 2),
                }
                for _, r in top.head(10).iterrows()
            ],
            story=_story(
                "Ranks rows with positive generation above 0.05 TWh and exactly 0 GW capacity.",
                "Prevents division-by-zero errors and exposes multi-fuel capacity booking quirks.",
                f"{len(gz)} affected rows across {gz['area'].nunique()} areas.",
                "Treat 0 GW capacity beside large TWh as a classification question, "
                "not a phantom plant.",
            ),
        )
        table_caption = "Top 15 generation-with-zero-capacity rows"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("source", "Source"),
            _col("generation_twh", "Generation (TWh)", align="right", fmt="number", dec=3),
            _col("capacity_gw", "Capacity (GW)", align="right", fmt="number", dec=2),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "source": str(r["electricity_source"]),
                "generation_twh": safe_float(r["generation_twh"], 3),
                "capacity_gw": safe_float(r["capacity_gw"], 2),
            }
            for _, r in top.iterrows()
        ]

    elif num == 9:
        cap_el = df.loc[~df["row_type"].isin([RowType.TRADE.value, RowType.DEMAND.value])]
        pre = cap_el.loc[cap_el["year"] < 2000]
        mid = cap_el.loc[(cap_el["year"] >= 2000) & (cap_el["year"] <= rep_yr)]
        prv = cap_el.loc[cap_el["year"] == prov_yr]
        p_pre = round(float(pre["capacity_gw"].isna().mean()) * 100.0, 2) if len(pre) else 0.0
        p_mid = round(float(mid["capacity_gw"].isna().mean()) * 100.0, 2) if len(mid) else 0.0
        p_prv = round(float(prv["capacity_gw"].isna().mean()) * 100.0, 2) if len(prv) else 0.0
        what_happens = (
            f"Excluding trade and demand rows, capacity is {p_pre:.1f}% missing pre-2000, "
            f"{p_mid:.1f}% missing in 2000–{rep_yr}, and {p_prv:.1f}% missing in {prov_yr}."
        )
        why_it_matters = (
            "Replacing blank capacity with zero understates installed fleets and creates false "
            "spikes when missing data is filled in subsequent years."
        )
        solution_implemented = (
            "Missing capacity stays null (renders as '—') and the Capacity view prints period "
            "missingness percentages beside every area chart."
        )
        chart = IssueDiagnosticChart(
            title="Capacity missingness rate by period (%)",
            subtitle="Excludes Net imports and Demand rows (which have no capacity by definition).",
            chart_type="bar",
            x_key="period",
            unit="%",
            series=[{"key": "missing_pct", "label": "Missing capacity (%)", "color": "#1c5d63"}],
            data=[
                {"period": "Pre-2000", "missing_pct": p_pre},
                {"period": f"2000–{rep_yr}", "missing_pct": p_mid},
                {"period": str(prov_yr), "missing_pct": p_prv},
            ],
            story=_story(
                "Share of eligible rows whose Capacity (GW) cell is empty across three eras.",
                "Prevents false 'zero GW' assumptions in historical or provisional charts.",
                f"Capacity is absent pre-2000 ({p_pre:.0f}%) and roughly twice as sparse "
                f"in {prov_yr} vs 2000–{rep_yr}.",
                "Check missingness before summing capacity across countries.",
            ),
        )
        fuel_rows = []
        for f in FUEL_SOURCES:
            f_sub = mid.loc[mid["electricity_source"] == f]
            f_prv = prv.loc[prv["electricity_source"] == f]
            fuel_rows.append(
                {
                    "fuel": f,
                    "miss_mid": round(float(f_sub["capacity_gw"].isna().mean()) * 100.0, 1)
                    if len(f_sub)
                    else None,
                    "miss_prov": round(float(f_prv["capacity_gw"].isna().mean()) * 100.0, 1)
                    if len(f_prv)
                    else None,
                }
            )
        table_caption = "Capacity missingness by fuel source"
        table_columns = [
            _col("fuel", "Fuel"),
            _col("miss_mid", f"Missing 2000–{rep_yr} (%)", align="right", fmt="number", dec=1),
            _col("miss_prov", f"Missing {prov_yr} (%)", align="right", fmt="number", dec=1),
        ]
        table_rows = fuel_rows
        units = {"missing": "%"}

    elif num == 10:
        cap_f = df.loc[df["row_type"].eq(RowType.FUEL.value) & df["capacity_gw"].notna()]
        counts = cap_f.groupby("electricity_source")["capacity_gw"].count().to_dict()
        what_happens = (
            "Per Ember's methodology, coal and gas report gross capacity while most other fuels "
            "report net capacity, and solar mixes AC inverter and DC panel ratings."
        )
        why_it_matters = (
            "Mixed rating definitions introduce systematic cross-fuel and cross-country bias in "
            "capacity totals and derived utilisation proxies."
        )
        solution_implemented = (
            "Capacity view explicitly surfaces the gross/net and AC/DC caveats and warns against "
            "using utilisation proxies as verified cross-country benchmarks."
        )
        chart = IssueDiagnosticChart(
            title="Capacity-bearing rows by fuel (basis varies by technology)",
            subtitle=(
                "Number of non-null capacity observations subject to Ember's rating definitions."
            ),
            chart_type="bar",
            x_key="fuel",
            unit="rows",
            series=[{"key": "rows", "label": "Non-null capacity rows", "color": "#3b9ab2"}],
            data=[{"fuel": f, "rows": int(counts.get(f, 0))} for f in FUEL_SOURCES],
            story=_story(
                "Counts non-null capacity observations for each single fuel alongside its basis.",
                "Highlights that capacity numbers are not all measured on the same yardstick.",
                "Coal/gas use gross capacity; Solar mixes AC and DC ratings across countries.",
                "Avoid naive DC-to-AC capacity-factor comparisons across solar markets.",
            ),
        )
        table_caption = "Ember capacity measurement basis by fuel"
        table_columns = [
            _col("fuel", "Fuel"),
            _col("basis", "Reported basis"),
            _col("rows", "Non-null rows", align="right"),
        ]
        table_rows = [
            {"fuel": f, "basis": _CAPACITY_BASIS[f], "rows": int(counts.get(f, 0))}
            for f in FUEL_SOURCES
        ]
        units = {"rows": "count"}

    elif num == 11:
        w_bio = (
            rdf.loc[(rdf["area"] == "World") & (rdf["electricity_source"] == "Bioenergy")]
            .sort_values("year")
        )
        if w_bio.empty:
            w_bio = (
                cdf.loc[cdf["electricity_source"] == "Bioenergy"]
                .groupby("year", as_index=False)[["generation_twh", "emissions_mtco2e"]]
                .sum()
            )
        top_bio = (
            cdf.loc[(cdf["year"] == rep_yr) & (cdf["electricity_source"] == "Bioenergy")]
            .sort_values("generation_twh", ascending=False)
            .head(12)
        )
        what_happens = (
            "Ember's methodology states its bioenergy lifecycle emission factor is very likely a "
            "significant underestimate — yet Bioenergy sits inside both Renewables and Clean."
        )
        why_it_matters = (
            "Readers may assume 'Clean' or 'Renewables' implies near-zero emissions even in grids "
            "heavily reliant on woody biomass combustion."
        )
        solution_implemented = (
            "Every Clean and Renewables KPI card explicitly states that Bioenergy is included, "
            "and Emissions view carries the bioenergy caveat banner."
        )
        chart = IssueDiagnosticChart(
            title="Bioenergy generation (TWh) vs modelled emissions (MtCO2e)",
            subtitle="Emissions scale linearly from an understated lifecycle factor.",
            chart_type="composed",
            x_key="year",
            unit="TWh / MtCO2e",
            series=[
                {
                    "key": "generation_twh",
                    "label": "Generation (TWh)",
                    "color": "#5b8c5a",
                    "type": "bar",
                },
                {
                    "key": "emissions_mtco2e",
                    "label": "Modelled emissions (MtCO2e)",
                    "color": "#7a4b3a",
                    "type": "line",
                },
            ],
            data=[
                {
                    "year": str(int(r["year"])),
                    "generation_twh": safe_float(r["generation_twh"], 1),
                    "emissions_mtco2e": safe_float(r["emissions_mtco2e"], 1),
                }
                for _, r in w_bio.iterrows()
            ],
            story=_story(
                "Plots Bioenergy generation beside modelled lifecycle emissions over time.",
                "Makes visible how heavily 'Clean' and 'Renewables' lean on Bioenergy assumptions.",
                "Modelled bioenergy emissions follow generation closely via a fixed factor.",
                "Always read Bioenergy separately from Wind/Solar when evaluating decarbonisation.",
            ),
        )
        table_caption = f"Top Bioenergy-generating countries in {rep_yr}"
        table_columns = [
            _col("area", "Country / Economy"),
            _col("generation_twh", "Generation (TWh)", align="right", fmt="number", dec=2),
            _col("emissions_mtco2e", "Emissions (MtCO2e)", align="right", fmt="number", dec=2),
            _col("intensity", "Intensity (gCO2e/kWh)", align="right", fmt="number", dec=1),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "generation_twh": safe_float(r["generation_twh"], 2),
                "emissions_mtco2e": safe_float(r["emissions_mtco2e"], 2),
                "intensity": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
            }
            for _, r in top_bio.iterrows()
        ]

    elif num == 12:
        w_gas = (
            rdf.loc[(rdf["area"] == "World") & (rdf["electricity_source"] == "Gas")]
            .sort_values("year")
        )
        if w_gas.empty:
            w_gas = (
                cdf.loc[cdf["electricity_source"] == "Gas"]
                .groupby("year", as_index=False)[["generation_twh", "emissions_mtco2e"]]
                .sum()
            )
            w_gas["emissions_intensity_gco2e_per_kwh"] = (
                w_gas["emissions_mtco2e"] / w_gas["generation_twh"].replace(0, pd.NA) * 1000.0
            )
        top_gas = (
            cdf.loc[(cdf["year"] == rep_yr) & (cdf["electricity_source"] == "Gas")]
            .sort_values("generation_twh", ascending=False)
            .head(12)
        )
        what_happens = (
            "Natural gas emission factors are fixed to 2017 values and upstream methane leakage "
            "uses a 100-year GWP multiplier of 21 rather than higher 20-year warming factors."
        )
        why_it_matters = (
            "Near-term climate impact of gas power (over a 20-year horizon) is substantially "
            "higher than static 100-year GWP factors imply."
        )
        solution_implemented = (
            "Emissions view clearly documents that emissions are modelled lifecycle estimates "
            "inheriting static 2017 gas and 100-year methane GWP assumptions."
        )
        chart = IssueDiagnosticChart(
            title="Gas generation (TWh) vs implied intensity (gCO2e/kWh)",
            subtitle="Relatively flat global gas intensity reflects static factor assumptions.",
            chart_type="composed",
            x_key="year",
            unit="TWh / gCO2e/kWh",
            series=[
                {
                    "key": "generation_twh",
                    "label": "Gas gen (TWh)",
                    "color": "#c77d4e",
                    "type": "bar",
                },
                {
                    "key": "intensity",
                    "label": "Intensity (gCO2e/kWh)",
                    "color": "#1a2129",
                    "type": "line",
                },
            ],
            data=[
                {
                    "year": str(int(r["year"])),
                    "generation_twh": safe_float(r["generation_twh"], 1),
                    "intensity": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
                }
                for _, r in w_gas.iterrows()
            ],
            story=_story(
                "Tracks global Gas generation alongside its modelled lifecycle intensity.",
                "Shows emissions trends inherit factor assumptions, not direct metering.",
                "Implied gas intensity barely moves because factors are fixed to 2017.",
                "Consult 20-year methane GWP literature for near-term gas climate impact.",
            ),
        )
        table_caption = f"Top Gas-generating countries in {rep_yr}"
        table_columns = [
            _col("area", "Country / Economy"),
            _col("generation_twh", "Generation (TWh)", align="right", fmt="number", dec=1),
            _col("emissions_mtco2e", "Emissions (MtCO2e)", align="right", fmt="number", dec=1),
            _col("intensity", "Intensity (gCO2e/kWh)", align="right", fmt="number", dec=1),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "generation_twh": safe_float(r["generation_twh"], 1),
                "emissions_mtco2e": safe_float(r["emissions_mtco2e"], 1),
                "intensity": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
            }
            for _, r in top_gas.iterrows()
        ]

    elif num == 13:
        fuel_stats = []
        for f in ("Coal", "Gas", "Other fossil", "Bioenergy"):
            vals = df.loc[
                (df["electricity_source"] == f) & df["emissions_intensity_gco2e_per_kwh"].notna(),
                "emissions_intensity_gco2e_per_kwh",
            ]
            if len(vals):
                fuel_stats.append(
                    {
                        "fuel": f,
                        "min": round(float(vals.min()), 1),
                        "median": round(float(vals.median()), 1),
                        "max": round(float(vals.max()), 1),
                    }
                )
        what_happens = (
            "Per Ember's methodology, gas emission factors allocate part of emissions to "
            "combined heat and power (CHP) heat output, whereas coal factors do not."
        )
        why_it_matters = (
            "Asymmetric CHP treatment slightly biases direct gas-versus-coal lifecycle "
            "intensity comparisons in regions with major district-heating coal fleets."
        )
        solution_implemented = (
            "Emissions view flags this CHP asymmetry explicitly whenever users explore fuel "
            "emissions and intensities."
        )
        chart = IssueDiagnosticChart(
            title="Observed emissions intensity spread by fuel (gCO2e/kWh)",
            subtitle="Min, median, and max values across all rows with non-null intensity.",
            chart_type="bar",
            x_key="fuel",
            unit="gCO2e/kWh",
            series=[
                {"key": "min", "label": "Min", "color": "#82a88a"},
                {"key": "median", "label": "Median", "color": "#1c5d63"},
                {"key": "max", "label": "Max", "color": "#7a4b3a"},
            ],
            data=fuel_stats,
            story=_story(
                "Compares the full min/median/max intensity span of major thermal fuels.",
                "Contextualizes coal-vs-gas comparisons where CHP rules differ.",
                "Unexpectedly, the highest Gas intensity rows exceed the highest Coal rows.",
                "Avoid treating small coal-vs-gas intensity differences as exact physical ratios.",
            ),
        )
        table_caption = "Emissions intensity quantiles by thermal fuel (gCO2e/kWh)"
        table_columns = [
            _col("fuel", "Fuel"),
            _col("min", "Min", align="right", fmt="number", dec=1),
            _col("median", "Median", align="right", fmt="number", dec=1),
            _col("max", "Max", align="right", fmt="number", dec=1),
        ]
        table_rows = fuel_stats
        units = {"intensity": "gCO2e/kWh"}

    elif num == 14:
        gas_hi = df.loc[
            (df["electricity_source"] == "Gas")
            & df["emissions_intensity_gco2e_per_kwh"].notna()
            & (df["emissions_intensity_gco2e_per_kwh"] > 1100.0)
        ].sort_values("emissions_intensity_gco2e_per_kwh", ascending=False)
        coal_max = df.loc[
            (df["electricity_source"] == "Coal")
            & df["emissions_intensity_gco2e_per_kwh"].notna(),
            "emissions_intensity_gco2e_per_kwh",
        ]
        c_max_val = round(float(coal_max.max()), 1) if len(coal_max) else None
        max_gas_val = safe_float(gas_hi["emissions_intensity_gco2e_per_kwh"].max(), 1)
        what_happens = (
            f"Gas intensity spans up to {max_gas_val} gCO2e/kWh, "
            f"with {len(gas_hi)} rows exceeding 1,100 — above the highest Coal value "
            f"({c_max_val} gCO2e/kWh)."
        )
        why_it_matters = (
            "Outlier gas factors can distort emissions attributions in specific countries and "
            "raise reasonable data-quality questions worth sharing with Ember."
        )
        solution_implemented = (
            "Automatically tracked in the Issues Register with top outlier rows surfaced for "
            "review without capping or editing Ember's published numbers."
        )
        chart = IssueDiagnosticChart(
            title="Top Gas intensity outliers (>1,100 gCO2e/kWh)",
            subtitle=(
                f"For reference, max Coal intensity anywhere in the file is {c_max_val} gCO2e/kWh."
            ),
            chart_type="bar",
            x_key="label",
            unit="gCO2e/kWh",
            series=[{"key": "intensity", "label": "Gas intensity (gCO2e/kWh)", "color": "#c53030"}],
            data=[
                {
                    "label": f"{r['area']} ({int(r['year'])})",
                    "intensity": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
                }
                for _, r in gas_hi.head(10).iterrows()
            ],
            story=_story(
                "Plots the highest Gas intensity rows exceeding 1,100 gCO2e/kWh.",
                "Flags outlier emission-factor assignments for courteous review with Ember.",
                f"{len(gas_hi)} Gas rows exceed 1,100 gCO2e/kWh (above max Coal {c_max_val}).",
                "Check whether low-efficiency turbines or small-base rounding explain each row.",
            ),
        )
        table_caption = "Top Gas rows exceeding 1,100 gCO2e/kWh"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("intensity", "Gas intensity (gCO2e/kWh)", align="right", fmt="number", dec=1),
            _col("generation_twh", "Generation (TWh)", align="right", fmt="number", dec=3),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "intensity": safe_float(r["emissions_intensity_gco2e_per_kwh"], 1),
                "generation_twh": safe_float(r["generation_twh"], 3),
            }
            for _, r in gas_hi.head(15).iterrows()
        ]
        units = {"intensity": "gCO2e/kWh", "generation": "TWh"}

    elif num == 15:
        w24 = rdf.loc[(rdf["area"] == "World") & (rdf["year"] == rep_yr)]
        if w24.empty:
            w24 = cdf.loc[cdf["year"] == rep_yr]
        by_role = w24.groupby("row_type")["generation_twh"].sum().to_dict()
        true_tot = float(by_role.get("total", by_role.get("fuel", 0.0)))
        naive_all = float(w24["generation_twh"].sum())
        what_happens = (
            "All 17 source labels (9 fuels, 5 subtotals, Total generation, Net imports, Demand) "
            "live in one column. Summing everything counts the same electricity several times."
        )
        why_it_matters = (
            f"A naive SUM across all 17 labels yields {naive_all:,.1f} TWh instead of the true "
            f"{true_tot:,.1f} TWh — overcounting by {naive_all / max(true_tot, 1):.1f}×!"
        )
        solution_implemented = (
            "Every backend endpoint enforces single-level row_type filtering and rejects "
            "overlapping stacked source combinations with HTTP 400."
        )
        chart = IssueDiagnosticChart(
            title=f"True generation vs naive SUM of all 17 labels ({rep_yr})",
            subtitle="Demonstrates the scale of accidental double-counting.",
            chart_type="bar",
            x_key="method",
            unit="TWh",
            series=[{"key": "twh", "label": "Summed TWh", "color": "#1c5d63"}],
            data=[
                {"method": "9 fuels only (true)", "twh": round(float(by_role.get("fuel", 0.0)), 1)},
                {"method": "Total row (true)", "twh": round(true_tot, 1)},
                {"method": "Naive SUM (all 17!)", "twh": round(naive_all, 1)},
            ],
            story=_story(
                "Compares valid single-level sums against a naive sum of every source label.",
                "Makes the single biggest beginner mistake in long-format Ember data unmistakable.",
                f"Naive summing inflates {true_tot:,.0f} TWh to {naive_all:,.0f} TWh.",
                "Always filter to row_type == 'fuel' OR a single documented subtotal pair.",
            ),
        )
        table_caption = f"Generation totals grouped by row_type ({rep_yr})"
        table_columns = [
            _col("role", "row_type"),
            _col("sum_twh", "Sum (TWh)", align="right", fmt="number", dec=2),
            _col("safe", "Safe to sum with fuels?"),
        ]
        table_rows = [
            {
                "role": k,
                "sum_twh": round(float(v), 2),
                "safe": "Yes (mutually exclusive)" if k == "fuel" else "No (overlaps / separate)",
            }
            for k, v in sorted(by_role.items())
        ]

    elif num == 16:
        c24 = cdf.loc[cdf["year"] == rep_yr]
        fuel_s = c24.loc[c24["row_type"] == "fuel"].groupby("area")["generation_twh"].sum()
        flag_s = c24.loc[~c24["is_aggregated_source"]].groupby("area")["generation_twh"].sum()
        diff_df = pd.DataFrame({"fuel_sum": fuel_s, "flag_false_sum": flag_s}).dropna()
        diff_df["diff_twh"] = (diff_df["flag_false_sum"] - diff_df["fuel_sum"]).abs()
        top_d = diff_df.sort_values("diff_twh", ascending=False).head(10).reset_index()
        what_happens = (
            "Ember sets Is aggregated source = FALSE for Net imports. Filtering "
            "FALSE keeps Net imports, summing to Demand instead of Generation."
        )
        why_it_matters = (
            "Even experienced analysts trust boolean aggregate flags; here, doing so silently "
            "shifts net importers upward and net exporters downward by tens of TWh."
        )
        solution_implemented = (
            "We ignore Is aggregated source for filtering and rely strictly on our explicit "
            "row_type mapping, keeping Ember's flag only as a cross-check on Data Quality."
        )
        max_diff_val = float(top_d["diff_twh"].max()) if len(top_d) else 0.0
        chart = IssueDiagnosticChart(
            title=f"Error from filtering Is aggregated source = FALSE ({rep_yr})",
            subtitle="Absolute TWh gap (= |Net imports|) between flag-based sum and true fuel sum.",
            chart_type="bar",
            x_key="area",
            unit="TWh",
            series=[{"key": "diff_twh", "label": "Absolute error (TWh)", "color": "#c77d4e"}],
            data=[
                {"area": str(r["area"]), "diff_twh": round(float(r["diff_twh"]), 2)}
                for _, r in top_d.iterrows()
            ],
            story=_story(
                "Shows |sum(is_aggregated_source == FALSE) − sum(9 fuels)| for top traders.",
                "Proves why trusting Ember's boolean flag alone produces Demand, not Generation.",
                f"Largest single-country discrepancies reach {max_diff_val:.1f} TWh.",
                "Always filter by row_type == 'fuel' in SQL, pandas, and dashboards.",
            ),
        )
        table_caption = (
            f"Top countries distorted by Is aggregated source = FALSE ({rep_yr})"
        )
        table_columns = [
            _col("area", "Country / Economy"),
            _col("fuel_sum", "True fuel sum (TWh)", align="right", fmt="number", dec=2),
            _col("flag_false_sum", "Flag=FALSE sum (TWh)", align="right", fmt="number", dec=2),
            _col("gap", "Signed gap (Net imports)", align="right", fmt="number", dec=2),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "fuel_sum": round(float(r["fuel_sum"]), 2),
                "flag_false_sum": round(float(r["flag_false_sum"]), 2),
                "gap": round(float(r["flag_false_sum"] - r["fuel_sum"]), 2),
            }
            for _, r in top_d.iterrows()
        ]

    elif num == 17:
        ext = df.loc[df["flag_extreme_yoy_pct_derived"]].copy()
        ext["abs_pct"] = ext["generation_yoy_pct"].abs()
        top_e = ext.sort_values("abs_pct", ascending=False).head(15)
        neg_by_yr = (
            df.loc[(df["row_type"] == "trade") & (df["generation_twh"] < 0)]
            .groupby("year")["area"]
            .count()
            .sort_index()
        )
        what_happens = (
            f"{len(ext)} rows exceed 500% in |Generation YoY %| — including Norway Net imports "
            "2020 (−51,275%) caused by crossing zero between importing and exporting."
        )
        why_it_matters = (
            "Percent changes across sign flips or tiny bases explode mathematically and dominate "
            "chart scales and naive averages."
        )
        solution_implemented = (
            "Derived generation_yoy_pct_derived suppresses percent change on all Net imports rows "
            "and whenever the prior year base is below 1.0 TWh."
        )
        chart = IssueDiagnosticChart(
            title="Negative Net imports rows (net exporters) by year",
            subtitle="Sign flips between importing and exporting make % change meaningless.",
            chart_type="bar",
            x_key="year",
            unit="rows",
            series=[{"key": "count", "label": "Net exporter rows", "color": "#6b5b95"}],
            data=[{"year": str(int(y)), "count": int(c)} for y, c in neg_by_yr.items()],
            story=_story(
                "Counts negative Net imports rows each year (net electricity exporters).",
                "Shows why percent-change math breaks frequently on trade series.",
                f"Over {int(neg_by_yr.sum())} rows are negative, producing extreme YoY % swings.",
                "Always report Net imports changes in absolute TWh, never percent.",
            ),
        )
        table_caption = "Top extreme |Generation YoY %| rows (>500%)"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("source", "Source"),
            _col("yoy_pct", "Published YoY (%)", align="right", fmt="number", dec=1),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "source": str(r["electricity_source"]),
                "yoy_pct": safe_float(r["generation_yoy_pct"], 1),
            }
            for _, r in top_e.iterrows()
        ]
        units = {"rows": "count", "yoy_pct": "%"}

    elif num == 18:
        tiny_ay = df.loc[df["flag_tiny_system_derived"], ["area", "year"]].drop_duplicates()
        tiny_by_yr = tiny_ay.groupby("year")["area"].count().sort_index()
        dem_tiny = (
            df.loc[df["flag_tiny_system_derived"] & (df["electricity_source"] == "Demand")]
            .sort_values("share_of_generation_pct", ascending=False)
            .head(15)
        )
        what_happens = (
            f"{len(tiny_ay)} area-years generate under 1.0 TWh total. Small denominators make "
            "imports and rounding explode shares (e.g., Palestine 2000 Demand = 7,633% of gen)."
        )
        why_it_matters = (
            "Tiny power systems are genuine, yet leaving them in default percentage rankings "
            "breaks chart axes and misleads global comparisons."
        )
        solution_implemented = (
            "Geography share/percentage rankings exclude systems <1.0 TWh by default, display the "
            "excluded count, and offer an explicit checkbox toggle to include them."
        )
        chart = IssueDiagnosticChart(
            title="Tiny power systems (<1 TWh total generation) by year",
            subtitle="Area-years flagged as susceptible to extreme rounding & import share ratios.",
            chart_type="bar",
            x_key="year",
            unit="areas",
            series=[{"key": "count", "label": "Tiny systems (<1 TWh)", "color": "#d99b26"}],
            data=[{"year": str(int(y)), "count": int(c)} for y, c in tiny_by_yr.items()],
            story=_story(
                "Counts distinct areas generating below 1.0 TWh each year.",
                "Explains why default share rankings filter tiny systems cleanly.",
                f"{len(tiny_ay)} area-years fall below 1.0 TWh.",
                "Toggle 'Include tiny systems' in Geography view for small islands/territories.",
            ),
        )
        table_caption = "Extreme Demand share (%) examples in tiny systems (<1 TWh)"
        table_columns = [
            _col("area", "Area"),
            _col("year", "Year", align="right"),
            _col("total_gen", "Total gen (TWh)", align="right", fmt="number", dec=3),
            _col("demand_share", "Demand % of gen", align="right", fmt="number", dec=1),
        ]
        table_rows = [
            {
                "area": str(r["area"]),
                "year": int(r["year"]),
                "total_gen": safe_float(r["area_total_generation_twh_derived"], 3),
                "demand_share": safe_float(r["share_of_generation_pct"], 1),
            }
            for _, r in dem_tiny.iterrows()
        ]
        units = {"areas": "count", "share": "%"}

    elif num == 19:
        c_tot = cdf.loc[(cdf["year"] == rep_yr) & (cdf["electricity_source"] == "Total generation")]
        r_tot = rdf.loc[(rdf["year"] == rep_yr) & (rdf["electricity_source"] == "Total generation")]
        chart_data = []
        table_rows = []
        for flag_col, reg_name, desc in _GROUP_REGION_MAP:
            f_sum = (
                float(c_tot.loc[c_tot[flag_col], "generation_twh"].sum())
                if flag_col in GROUP_FLAG_COLUMNS
                else 0.0
            )
            r_match = r_tot.loc[r_tot["area"] == reg_name, "generation_twh"]
            r_val = float(r_match.iloc[0]) if len(r_match) else None
            gap = round(r_val - f_sum, 2) if r_val is not None else None
            chart_data.append(
                {
                    "group": reg_name,
                    "flagged_sum": round(f_sum, 1),
                    "region_row": round(r_val, 1) if r_val is not None else 0.0,
                }
            )
            table_rows.append(
                {
                    "group": reg_name,
                    "note": desc,
                    "flagged_sum": round(f_sum, 2),
                    "region_row": round(r_val, 2) if r_val is not None else None,
                    "gap_twh": gap,
                }
            )
        what_happens = (
            "Membership flags (EU, OECD, G20, G7, ASEAN) apply current membership statically to "
            "every historical year (e.g., Croatia is flagged EU in 1990) and do not sum to the "
            "published region rows (e.g., 19 G20-flagged countries lag the G20 row)."
        )
        why_it_matters = (
            "Summing flagged countries yields different totals than Ember's official region row "
            "and misrepresents historical membership changes."
        )
        solution_implemented = (
            "UI explicitly labels every flag 'current membership', separates countries from "
            "published regions, and directs historical group totals to published region rows."
        )
        chart = IssueDiagnosticChart(
            title=f"Sum of flagged member countries vs published region row ({rep_yr})",
            subtitle="Static membership flags do not always rebuild official group rows.",
            chart_type="bar",
            x_key="group",
            unit="TWh",
            series=[
                {"key": "flagged_sum", "label": "Sum of flagged countries", "color": "#3b9ab2"},
                {"key": "region_row", "label": "Published region row", "color": "#1c5d63"},
            ],
            data=chart_data,
            story=_story(
                f"Compares flagged member sums against official region rows in {rep_yr}.",
                "Prevents erroneous EU/G20/OECD/ASEAN totals built from boolean flags.",
                "G20 shows the largest gap between 19 flagged countries and the G20 row.",
                "Use the published region row for official group totals.",
            ),
        )
        table_caption = f"Flagged country sums vs published region rows ({rep_yr})"
        table_columns = [
            _col("group", "Group"),
            _col("flagged_sum", "Flagged sum (TWh)", align="right", fmt="number", dec=1),
            _col("region_row", "Region row (TWh)", align="right", fmt="number", dec=1),
            _col("gap_twh", "Gap (TWh)", align="right", fmt="number", dec=1),
            _col("note", "Membership note"),
        ]

    else:  # num == 20
        c_rep = cdf.loc[(cdf["year"] == rep_yr) & (cdf["electricity_source"] == "Total generation")]
        c_prv = cdf.loc[
            (cdf["year"] == prov_yr) & (cdf["electricity_source"] == "Total generation")
        ]
        regions_list = sorted(c_rep["ember_region"].dropna().astype(str).unique().tolist())
        present_prv = set(c_prv["area"].astype(str).tolist())
        chart_data = []
        table_rows = []
        for reg in regions_list:
            sub_r = c_rep.loc[c_rep["ember_region"] == reg]
            tot_c = len(sub_r)
            has_p = int(sub_r["area"].astype(str).isin(present_prv).sum())
            miss_p = tot_c - has_p
            chart_data.append({"region": reg, "present": has_p, "missing": miss_p})
            table_rows.append(
                {
                    "region": reg,
                    "countries_2024": tot_c,
                    "present_2025": has_p,
                    "missing_2025": miss_p,
                }
            )
        what_happens = (
            "The CSV includes no row-level column marking whether a value is officially reported, "
            "estimated from monthly data, carried forward, or gross vs net generation."
        )
        why_it_matters = (
            "Users cannot programmatically distinguish high-confidence annual submissions from "
            "estimated cells inside the same table."
        )
        solution_implemented = (
            "As a product suggestion for Ember, we flag the entire provisional latest year in the "
            "UI and avoid pretending individual cells are reported vs estimated."
        )
        chart = IssueDiagnosticChart(
            title=f"{prov_yr} country row availability by Ember region",
            subtitle=(
                "Because row-level provenance is absent, regional completeness highlights risk."
            ),
            chart_type="bar",
            x_key="region",
            unit="countries",
            series=[
                {"key": "present", "label": f"Present in {prov_yr}", "color": "#1c5d63"},
                {"key": "missing", "label": f"Missing in {prov_yr}", "color": "#d99b26"},
            ],
            data=chart_data,
            story=_story(
                f"Breaks down {prov_yr} country-row presence vs absence by Ember region.",
                "Shows where missing provenance tags create the highest estimation uncertainty.",
                "Regions with many missing countries rely heavily on Ember's top-down estimates.",
                "Treat all 2025 regional figures as provisional until full annual reporting lands.",
            ),
        )
        table_caption = f"Proposed provenance coverage gap by Ember region ({prov_yr})"
        table_columns = [
            _col("region", "Ember region"),
            _col("countries_2024", f"In {rep_yr}", align="right"),
            _col("present_2025", f"Present {prov_yr}", align="right"),
            _col("missing_2025", f"Missing {prov_yr}", align="right"),
        ]
        units = {"countries": "count"}

    coverage = build_coverage_info(
        settings=settings,
        area_scope="countries" if num in (1, 2, 16, 19, 20) else "single_area",
        area_count=cov.country_count if num in (1, 2, 16, 19, 20) else cov.area_count,
        country_count=cov.country_count,
        year_min=cov.year_min,
        year_max=cov.year_max,
    )
    return IssueDetailResponse(
        issue=issue,
        what_happens=what_happens,
        why_it_matters=why_it_matters,
        solution_implemented=solution_implemented,
        methodology_context=methodology_context,
        chart=chart,
        table_caption=table_caption,
        table_columns=table_columns,
        table_rows=table_rows,
        coverage=coverage,
        units=units,
    )


def get_issue_detail(
    repo: EmberRepository,
    settings: Settings,
    issue_number: int,
) -> IssueDetailResponse:
    """Return full diagnostic explanation, solution, chart, and table for issue 1..20."""
    if issue_number < 1 or issue_number > 20:
        raise ApiValidationError(
            error_code="invalid_issue_number",
            message=f"Issue number {issue_number} is invalid. Must be between 1 and 20.",
            allowed_values=[str(i) for i in range(1, 21)],
        )
    report = repo.get_validation_report()
    match = next((i for i in report.issues_register if i.number == issue_number), None)
    if match is None:
        raise ApiValidationError(
            error_code="issue_not_found",
            message=f"Issue #{issue_number} not found in the validation report.",
        )
    return _build_detail_payload(match, repo, settings)
