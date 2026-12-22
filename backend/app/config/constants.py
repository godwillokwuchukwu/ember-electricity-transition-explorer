"""Single source of truth for schema, source roles, and dataset constants."""

from __future__ import annotations

from enum import StrEnum
from typing import Any


class RowType(StrEnum):
    """Mutually exclusive semantic role assigned to every Ember electricity source."""

    FUEL = "fuel"
    SUBTOTAL = "subtotal"
    TOTAL = "total"
    TRADE = "trade"
    DEMAND = "demand"


RAW_COLUMNS: tuple[str, ...] = (
    "Area",
    "ISO 3 code",
    "Year",
    "Area type",
    "Electricity source",
    "Is aggregated source",
    "Generation (TWh)",
    "Generation YoY change (TWh)",
    "Generation YoY change (%)",
    "Share of generation (%)",
    "Share of generation YoY change (% points)",
    "Capacity (GW)",
    "Emissions (MtCO2e)",
    "Emissions YoY change (MtCO2e)",
    "Emissions YoY change (%)",
    "Share of emissions (%)",
    "Emissions intensity (gCO2e/kWh)",
    "Continent",
    "Ember region",
    "EU member",
    "OECD member",
    "G20 member",
    "G7 member",
    "ASEAN member",
)

COLUMN_RENAME_MAP: dict[str, str] = {
    "Area": "area",
    "ISO 3 code": "iso3_code",
    "Year": "year",
    "Area type": "area_type",
    "Electricity source": "electricity_source",
    "Is aggregated source": "is_aggregated_source",
    "Generation (TWh)": "generation_twh",
    "Generation YoY change (TWh)": "generation_yoy_twh",
    "Generation YoY change (%)": "generation_yoy_pct",
    "Share of generation (%)": "share_of_generation_pct",
    "Share of generation YoY change (% points)": "share_of_generation_yoy_pp",
    "Capacity (GW)": "capacity_gw",
    "Emissions (MtCO2e)": "emissions_mtco2e",
    "Emissions YoY change (MtCO2e)": "emissions_yoy_mtco2e",
    "Emissions YoY change (%)": "emissions_yoy_pct",
    "Share of emissions (%)": "share_of_emissions_pct",
    "Emissions intensity (gCO2e/kWh)": "emissions_intensity_gco2e_per_kwh",
    "Continent": "continent",
    "Ember region": "ember_region",
    "EU member": "eu_member",
    "OECD member": "oecd_member",
    "G20 member": "g20_member",
    "G7 member": "g7_member",
    "ASEAN member": "asean_member",
}

NATURAL_KEY_COLUMNS: tuple[str, ...] = ("area", "year", "electricity_source")

COUNTRY_AREA_TYPE = "Country or economy"
REGION_AREA_TYPE = "Region"
ALLOWED_AREA_TYPES: tuple[str, ...] = (COUNTRY_AREA_TYPE, REGION_AREA_TYPE)

SOURCE_ROLE_MAP: dict[str, RowType] = {
    # 9 mutually exclusive fuel sources
    "Coal": RowType.FUEL,
    "Gas": RowType.FUEL,
    "Other fossil": RowType.FUEL,
    "Nuclear": RowType.FUEL,
    "Hydro": RowType.FUEL,
    "Wind": RowType.FUEL,
    "Solar": RowType.FUEL,
    "Bioenergy": RowType.FUEL,
    "Other renewables": RowType.FUEL,
    # 5 overlapping subtotals
    "Fossil": RowType.SUBTOTAL,
    "Clean": RowType.SUBTOTAL,
    "Renewables": RowType.SUBTOTAL,
    "Wind and solar": RowType.SUBTOTAL,
    "Hydro, bioenergy and other renewables": RowType.SUBTOTAL,
    # 1 total generation row
    "Total generation": RowType.TOTAL,
    # 1 trade row (Note: Ember marks Is aggregated source = FALSE!)
    "Net imports": RowType.TRADE,
    # 1 demand row
    "Demand": RowType.DEMAND,
}

FUEL_SOURCES: tuple[str, ...] = (
    "Coal",
    "Gas",
    "Other fossil",
    "Nuclear",
    "Hydro",
    "Wind",
    "Solar",
    "Bioenergy",
    "Other renewables",
)

SUBTOTAL_SOURCES: tuple[str, ...] = (
    "Fossil",
    "Clean",
    "Renewables",
    "Wind and solar",
    "Hydro, bioenergy and other renewables",
)

_SOURCE_DEFINITIONS: dict[str, str] = {
    "Coal": "Electricity generated from coal (single fuel).",
    "Gas": "Electricity generated from natural gas (single fuel).",
    "Other fossil": "Electricity generated from oil and other non-coal, non-gas fossil fuels.",
    "Nuclear": "Electricity generated from nuclear power (single fuel).",
    "Hydro": "Electricity generated from hydro power (single fuel).",
    "Wind": "Electricity generated from wind power (single fuel).",
    "Solar": "Electricity generated from solar power (single fuel).",
    "Bioenergy": "Electricity generated from bioenergy (single fuel).",
    "Other renewables": "Electricity generated from geothermal, tidal, wave and other renewables.",
    "Fossil": "Subtotal: Coal + Gas + Other fossil.",
    "Clean": "Subtotal: Renewables + Nuclear (includes Bioenergy).",
    "Renewables": "Subtotal: Hydro + Wind + Solar + Bioenergy + Other renewables.",
    "Wind and solar": "Subtotal: Wind + Solar.",
    "Hydro, bioenergy and other renewables": "Subtotal: Hydro + Bioenergy + Other renewables.",
    "Total generation": "Sum of all 9 mutually exclusive fuel sources.",
    "Net imports": (
        "Cross-border trade balance (imports minus exports). Negative means net exporter. "
        "Note: Ember flags Is aggregated source = FALSE for this row."
    ),
    "Demand": "Total generation + Net imports.",
}

_EXPECTED_IS_AGGREGATED: dict[str, bool] = {
    **{s: False for s in FUEL_SOURCES},
    **{s: True for s in SUBTOTAL_SOURCES},
    "Total generation": True,
    "Net imports": False,
    "Demand": True,
}

SOURCE_DIMENSION: tuple[dict[str, Any], ...] = tuple(
    {
        "source": source,
        "row_type": role.value,
        "is_fuel": role == RowType.FUEL,
        "is_subtotal": role == RowType.SUBTOTAL,
        "is_total": role == RowType.TOTAL,
        "is_trade": role == RowType.TRADE,
        "is_demand": role == RowType.DEMAND,
        "expected_is_aggregated": _EXPECTED_IS_AGGREGATED[source],
        "dashboard_eligible": role in (RowType.FUEL, RowType.SUBTOTAL, RowType.TOTAL),
        "definition": _SOURCE_DEFINITIONS[source],
    }
    for source, role in SOURCE_ROLE_MAP.items()
)

RECONCILIATION_FORMULAS: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("total_vs_9_fuels", "Total generation", FUEL_SOURCES),
    ("fossil_vs_3_fossil", "Fossil", ("Coal", "Gas", "Other fossil")),
    (
        "renewables_vs_5_renew",
        "Renewables",
        ("Hydro", "Wind", "Solar", "Bioenergy", "Other renewables"),
    ),
    ("clean_vs_renew_plus_nuclear", "Clean", ("Renewables", "Nuclear")),
    ("wind_and_solar_vs_parts", "Wind and solar", ("Wind", "Solar")),
    (
        "hydro_bio_other_vs_parts",
        "Hydro, bioenergy and other renewables",
        ("Hydro", "Bioenergy", "Other renewables"),
    ),
    ("demand_vs_total_plus_net_imports", "Demand", ("Total generation", "Net imports")),
)

GROUP_FLAG_COLUMNS: tuple[str, ...] = (
    "eu_member",
    "oecd_member",
    "g20_member",
    "g7_member",
    "asean_member",
)

BOOL_COLUMNS: tuple[str, ...] = (
    "is_aggregated_source",
    *GROUP_FLAG_COLUMNS,
)

NUMERIC_COLUMNS: tuple[str, ...] = (
    "generation_twh",
    "generation_yoy_twh",
    "generation_yoy_pct",
    "share_of_generation_pct",
    "share_of_generation_yoy_pp",
    "capacity_gw",
    "emissions_mtco2e",
    "emissions_yoy_mtco2e",
    "emissions_yoy_pct",
    "share_of_emissions_pct",
    "emissions_intensity_gco2e_per_kwh",
)

HOURS_PER_YEAR_TWH_PER_GW = 8.76

EMBER_DATASET_URL = "https://ember-energy.org/data/yearly-electricity-data/"
EMBER_METHODOLOGY_URL = (
    "https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf"
)
EMBER_LICENSE = "CC BY 4.0"
