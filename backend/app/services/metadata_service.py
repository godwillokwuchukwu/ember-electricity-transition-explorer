"""Health, metadata, KPI-row mapping, and filter-option services."""

from __future__ import annotations

from app.config import (
    EMBER_DATASET_URL,
    EMBER_LICENSE,
    EMBER_METHODOLOGY_URL,
    GROUP_FLAG_COLUMNS,
    Settings,
)
from app.ingestion import EmberRepository
from app.schemas import (
    AreaOption,
    FiltersResponse,
    HealthResponse,
    KpiRowMappingItem,
    MembershipFlagOption,
    MetadataResponse,
)

from .analytics_utils import MEMBERSHIP_LABELS, DatasetCache, safe_str

_METADATA_CACHE = DatasetCache(maxsize=16)
_FILTERS_CACHE = DatasetCache(maxsize=16)

KPI_ROW_MAPPING: tuple[KpiRowMappingItem, ...] = (
    KpiRowMappingItem(
        kpi="Total generation",
        source_row="Total generation",
        row_type="total",
        column="generation_twh",
        unit="TWh",
        definition="Sum of all 9 mutually exclusive fuel rows (reported directly by Ember).",
    ),
    KpiRowMappingItem(
        kpi="Clean share",
        source_row="Clean",
        row_type="subtotal",
        column="share_of_generation_pct",
        unit="%",
        definition="Renewables + Nuclear divided by Total generation. Includes Bioenergy.",
    ),
    KpiRowMappingItem(
        kpi="Renewables share",
        source_row="Renewables",
        row_type="subtotal",
        column="share_of_generation_pct",
        unit="%",
        definition="Hydro + Wind + Solar + Bioenergy + Other renewables / Total generation.",
    ),
    KpiRowMappingItem(
        kpi="Fossil share",
        source_row="Fossil",
        row_type="subtotal",
        column="share_of_generation_pct",
        unit="%",
        definition="Coal + Gas + Other fossil divided by Total generation.",
    ),
    KpiRowMappingItem(
        kpi="Power-sector emissions",
        source_row="Total generation",
        row_type="total",
        column="emissions_mtco2e",
        unit="MtCO2e",
        definition="Modelled lifecycle greenhouse gas emissions across power generation.",
    ),
    KpiRowMappingItem(
        kpi="Emissions intensity",
        source_row="Total generation",
        row_type="total",
        column="emissions_intensity_gco2e_per_kwh",
        unit="gCO2e/kWh",
        definition="Emissions divided by generation (sum/sum for groups; never averaged).",
    ),
    KpiRowMappingItem(
        kpi="Net imports",
        source_row="Net imports",
        row_type="trade",
        column="generation_twh",
        unit="TWh",
        definition="Imports minus exports; negative values indicate net exporters.",
    ),
    KpiRowMappingItem(
        kpi="Demand",
        source_row="Demand",
        row_type="demand",
        column="generation_twh",
        unit="TWh",
        definition="Total generation + Net imports.",
    ),
)


def get_health(repo: EmberRepository) -> HealthResponse:
    """Return service liveness, loaded-dataset fingerprint, and SQLite persistence state."""
    df = repo.get_dataframe()
    prov = repo.get_provenance()
    db = repo.get_database()
    return HealthResponse(
        status="ok",
        dataset_loaded=True,
        row_count=int(len(df)),
        year_min=int(df["year"].min()),
        year_max=int(df["year"].max()),
        sha256_short=prov.sha256[:12],
        database_backend="sqlite" if db is not None else "memory",
        database_persisted=bool(db is not None and db.db_path.exists()),
    )


def get_metadata(repo: EmberRepository, settings: Settings) -> MetadataResponse:
    """Return dataset provenance, source dimension table, and KPI mappings."""
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
    )
    cached = _METADATA_CACHE.get(cache_key)
    if cached is not None:
        return cached
    report = repo.get_validation_report()
    cov = report.coverage
    response = MetadataResponse(
        provenance=repo.get_provenance().model_dump(mode="json"),
        dataset_url=EMBER_DATASET_URL,
        methodology_url=EMBER_METHODOLOGY_URL,
        license=EMBER_LICENSE,
        disclaimer=report.disclaimer,
        latest_reported_year=settings.latest_reported_year,
        provisional_year=settings.provisional_year,
        source_dimension=repo.get_source_dimension(),
        kpi_row_mapping=list(KPI_ROW_MAPPING),
        area_counts={
            "total": cov.area_count,
            "countries": cov.country_count,
            "regions": cov.region_count,
        },
        year_range={"min": cov.year_min, "max": cov.year_max},
    )
    _METADATA_CACHE.set(cache_key, response)
    return response


def _build_area_options(df, provisional_year: int) -> list[AreaOption]:
    grouped = (
        df.groupby("area", sort=True)
        .agg(
            area_type=("area_type", "first"),
            iso3_code=("iso3_code", "first"),
            continent=("continent", "first"),
            ember_region=("ember_region", "first"),
            first_year=("year", "min"),
            last_year=("year", "max"),
            eu_member=("eu_member", "first"),
            oecd_member=("oecd_member", "first"),
            g20_member=("g20_member", "first"),
            g7_member=("g7_member", "first"),
            asean_member=("asean_member", "first"),
        )
        .reset_index()
    )
    options: list[AreaOption] = []
    for row in grouped.itertuples(index=False):
        last_y = int(row.last_year)
        options.append(
            AreaOption(
                area=str(row.area),
                area_type=str(row.area_type),
                iso3_code=safe_str(row.iso3_code),
                continent=safe_str(row.continent),
                ember_region=safe_str(row.ember_region),
                first_year=int(row.first_year),
                last_year=last_y,
                has_provisional_year=last_y >= provisional_year,
                eu_member=bool(row.eu_member),
                oecd_member=bool(row.oecd_member),
                g20_member=bool(row.g20_member),
                g7_member=bool(row.g7_member),
                asean_member=bool(row.asean_member),
            )
        )
    return options


def get_filters(repo: EmberRepository, settings: Settings) -> FiltersResponse:
    """Return all valid filter options with countries and regions kept separate."""
    cache_key = (
        repo.get_provenance().sha256,
        settings.latest_reported_year,
        settings.provisional_year,
    )
    cached = _FILTERS_CACHE.get(cache_key)
    if cached is not None:
        return cached
    df = repo.get_dataframe()
    countries_df = repo.get_countries_df()
    regions_df = repo.get_regions_df()

    continents = sorted(countries_df["continent"].dropna().astype(str).unique().tolist())
    ember_regions = sorted(countries_df["ember_region"].dropna().astype(str).unique().tolist())
    years = sorted(int(y) for y in df["year"].dropna().unique().tolist())

    membership_flags = [
        MembershipFlagOption(key=col, label=MEMBERSHIP_LABELS[col])
        for col in GROUP_FLAG_COLUMNS
    ]

    response = FiltersResponse(
        countries=_build_area_options(countries_df, settings.provisional_year),
        regions=_build_area_options(regions_df, settings.provisional_year),
        years=years,
        sources=repo.get_source_dimension(),
        continents=continents,
        ember_regions=ember_regions,
        membership_flags=membership_flags,
        latest_reported_year=settings.latest_reported_year,
        provisional_year=settings.provisional_year,
    )
    _FILTERS_CACHE.set(cache_key, response)
    return response
