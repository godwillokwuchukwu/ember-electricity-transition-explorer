"""FastAPI route definitions for Ember Electricity Transition Explorer."""

from __future__ import annotations

import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response

from app.config import Settings
from app.forecasting import run_forecast_pipeline
from app.ingestion import (
    EmberRepository,
    SyncStatus,
    build_sync_status_response,
    sync_with_ember_api,
)
from app.schemas import (
    AskDataRequest,
    AskDataResponse,
    AskPreset,
    CapacityResponse,
    DatabaseStatusResponse,
    DataQualityResponse,
    ErrorResponse,
    FiltersResponse,
    ForecastRequest,
    ForecastResponse,
    HealthResponse,
    IssueDetailResponse,
    MetadataResponse,
    OverviewResponse,
    RankingsResponse,
    TimeseriesResponse,
)
from app.services import (
    answer_question,
    build_documented_extract_csv,
    get_ask_presets,
    get_capacity,
    get_data_quality,
    get_filters,
    get_health,
    get_issue_detail,
    get_metadata,
    get_overview,
    get_rankings,
    get_timeseries,
)

from .deps import get_app_settings, get_repository

router = APIRouter(
    prefix="/api",
    responses={
        400: {"model": ErrorResponse, "description": "Invalid query or analytical rule violation"},
        422: {"model": ErrorResponse, "description": "Parameter validation error"},
    },
)


RepoDep = Annotated[EmberRepository, Depends(get_repository)]
SettingsDep = Annotated[Settings, Depends(get_app_settings)]


def _split_csv_param(raw: str | None) -> list[str] | None:
    if raw is None or not raw.strip():
        return None
    return [part.strip() for part in raw.split(",") if part.strip()]


@router.get("/health", response_model=HealthResponse, tags=["system"])
def health_check(repo: RepoDep) -> HealthResponse:
    """Check service health and confirm the curated Ember dataset is loaded."""
    return get_health(repo)


@router.get("/database/status", response_model=DatabaseStatusResponse, tags=["system"])
def database_status(repo: RepoDep) -> DatabaseStatusResponse:
    """Return live persistent SQLite database metrics and recently saved progress."""
    db = repo.get_database()
    if db is None:
        df = repo.get_dataframe()
        return DatabaseStatusResponse(
            engine="memory",
            db_file="none",
            db_exists=False,
            db_size_bytes=0,
            electricity_records_count=int(len(df)),
            dataset_sha256=repo.get_provenance().sha256,
            saved_forecast_runs=0,
            saved_ask_queries=0,
            saved_sync_events=0,
        )
    return DatabaseStatusResponse(**db.get_status_summary(limit=10))


@router.get("/sync/status", response_model=SyncStatus, tags=["system"])
def sync_status(repo: RepoDep, request: Request) -> SyncStatus:
    """Return live Ember Data API synchronization status (never exposes API keys)."""
    df = repo.get_dataframe()
    year_min = int(df["year"].min()) if len(df) else None
    year_max = int(df["year"].max()) if len(df) else None
    base_settings: Settings = request.app.state.settings
    return build_sync_status_response(
        base_settings,
        local_year_min=year_min,
        local_year_max=year_max,
    )


@router.post("/sync/refresh", response_model=SyncStatus, tags=["system"])
async def sync_refresh(
    repo: RepoDep,
    request: Request,
    force: bool = Query(
        default=False,
        description="When true, rewrite the synced overlay CSV even if no values changed.",
    ),
) -> SyncStatus:
    """Trigger an immediate sync with the live Ember Data API and hot-reload the dataset."""
    base_settings: Settings = request.app.state.settings
    sync_lock: asyncio.Lock = request.app.state.sync_lock
    async with sync_lock:
        status = await asyncio.to_thread(sync_with_ember_api, base_settings, force=force)
        if (status.status == "synced" or force) and hasattr(repo, "reload"):
            await asyncio.to_thread(repo.reload)
    df = repo.get_dataframe()
    year_min = int(df["year"].min()) if len(df) else None
    year_max = int(df["year"].max()) if len(df) else None
    final_status = build_sync_status_response(
        base_settings,
        local_year_min=year_min,
        local_year_max=year_max,
    )
    db = repo.get_database()
    if db is not None:
        db.save_sync_event(final_status.model_dump(mode="json"))
    return final_status


@router.get("/metadata", response_model=MetadataResponse, tags=["metadata"])
def metadata(repo: RepoDep, settings: SettingsDep) -> MetadataResponse:
    """Return dataset provenance, license attribution, source roles, and KPI row mappings."""
    return get_metadata(repo, settings)


@router.get("/filters", response_model=FiltersResponse, tags=["metadata"])
def filters(repo: RepoDep, settings: SettingsDep) -> FiltersResponse:
    """Return separated countries and regions, years, sources, and regional filters."""
    return get_filters(repo, settings)


@router.get("/overview", response_model=OverviewResponse, tags=["analytics"])
def overview(
    repo: RepoDep,
    settings: SettingsDep,
    area: str = Query(default="World", description="Exact country/economy or region name."),
    year: int | None = Query(default=None, description="Selected year (defaults to latest)."),
    compare_year: int | None = Query(
        default=None,
        description="Optional comparison year for delta annotations and fixed-panel summary.",
    ),
    fixed_panel: bool = Query(
        default=False,
        description="When true, include a fixed-panel country comparison summary.",
    ),
) -> OverviewResponse:
    """Return headline KPIs, trend series, factual annotations, and coverage info."""
    return get_overview(
        repo,
        settings,
        area=area,
        year=year,
        compare_year=compare_year,
        fixed_panel=fixed_panel,
    )


@router.get("/timeseries", response_model=TimeseriesResponse, tags=["analytics"])
def timeseries(
    repo: RepoDep,
    settings: SettingsDep,
    mode: str = Query(
        default="mix_fuels",
        description="Chart mode: mix_fuels, mix_fossil_clean, sources, emissions, compare_areas.",
    ),
    areas: str | None = Query(
        default="World",
        description="Comma-separated area names (all countries or all regions).",
    ),
    sources: str | None = Query(
        default=None,
        description="Comma-separated Electricity source labels.",
    ),
    start_year: int = Query(default=2000, description="Inclusive start year."),
    end_year: int | None = Query(default=None, description="Inclusive end year (default latest)."),
    metric: str = Query(default="generation_twh", description="Metric to return."),
    stacked: bool = Query(
        default=False,
        description="Enforce mutually exclusive stackability check when true.",
    ),
) -> TimeseriesResponse:
    """Return validated, server-aggregated timeseries points for charts."""
    return get_timeseries(
        repo,
        settings,
        mode=mode,
        areas=_split_csv_param(areas),
        sources=_split_csv_param(sources),
        start_year=start_year,
        end_year=end_year,
        metric=metric,
        stacked=stacked,
    )


@router.get("/rankings", response_model=RankingsResponse, tags=["analytics"])
def rankings(
    repo: RepoDep,
    settings: SettingsDep,
    year: int | None = Query(
        default=None,
        description="Target year for ranking (defaults to latest reported year).",
    ),
    source: str = Query(default="Total generation", description="Single Electricity source label."),
    metric: str = Query(default="generation_twh", description="Metric to rank by."),
    area_scope: Literal["countries", "regions"] = Query(
        default="countries",
        description="Strictly separate 'countries' (default) from 'regions'.",
    ),
    continent: str | None = Query(default=None, description="Continent filter (countries only)."),
    ember_region: str | None = Query(
        default=None, description="Ember region filter (countries only)."
    ),
    membership: str | None = Query(
        default=None,
        description="Static current-membership flag (countries only).",
    ),
    compare_year: int | None = Query(
        default=None,
        description="Optional comparison year; automatically enforces fixed-panel intersection.",
    ),
    fixed_panel: bool = Query(
        default=False,
        description="Explicitly flag fixed-panel mode when compare_year is provided.",
    ),
    include_tiny_systems: bool = Query(
        default=False,
        description="Include areas generating < 1 TWh in share/percentage rankings.",
    ),
    sort_order: Literal["asc", "desc"] = Query(default="desc", description="Sort direction."),
    limit: int = Query(default=50, ge=1, le=250, description="Page size (1–250)."),
    offset: int = Query(default=0, ge=0, description="Row offset for pagination."),
) -> RankingsResponse:
    """Return paginated country or region rankings with sum-over-sum country group summary."""
    return get_rankings(
        repo,
        settings,
        year=year if year is not None else settings.latest_reported_year,
        source=source,
        metric=metric,
        area_scope=area_scope,
        continent=continent,
        ember_region=ember_region,
        membership=membership,
        compare_year=compare_year,
        fixed_panel=fixed_panel,
        include_tiny_systems=include_tiny_systems,
        sort_order=sort_order,
        limit=limit,
        offset=offset,
    )


@router.get("/capacity", response_model=CapacityResponse, tags=["analytics"])
def capacity(
    repo: RepoDep,
    settings: SettingsDep,
    area: str = Query(default="World", description="Exact country/economy or region name."),
    sources: str | None = Query(
        default=None,
        description="Comma-separated source labels (defaults to 9 single fuels).",
    ),
    start_year: int = Query(default=2000, description="Inclusive start year."),
    end_year: int | None = Query(default=None, description="Inclusive end year."),
    selected_year: int | None = Query(default=None, description="Year for fuel snapshot table."),
) -> CapacityResponse:
    """Return capacity (GW), generation (TWh), and fuel-only rough annual utilisation proxy."""
    return get_capacity(
        repo,
        settings,
        area=area,
        sources=_split_csv_param(sources),
        start_year=start_year,
        end_year=end_year,
        selected_year=selected_year,
    )


@router.get("/data-quality", response_model=DataQualityResponse, tags=["data-quality"])
def data_quality(repo: RepoDep, settings: SettingsDep) -> DataQualityResponse:
    """Return full validation report, coverage heatmap data, and 20-item issues register."""
    return get_data_quality(repo, settings)


@router.get(
    "/data-quality/issues/{issue_number}",
    response_model=IssueDetailResponse,
    tags=["data-quality"],
)
def data_quality_issue_detail(
    issue_number: int,
    repo: RepoDep,
    settings: SettingsDep,
) -> IssueDetailResponse:
    """Return full diagnosis, solution, chart, and table for one of the 20 issues (1–20)."""
    return get_issue_detail(repo, settings, issue_number)


@router.get("/data-quality/extract", tags=["data-quality"])
def data_quality_extract(
    repo: RepoDep,
    settings: SettingsDep,
    area_scope: Literal["countries", "regions"] = Query(
        default="countries",
        description="Scope to export ('countries' or 'regions').",
    ),
    year: int | None = Query(
        default=None,
        description="Single year to export (defaults to latest reported year).",
    ),
) -> Response:
    """Download a documented single-year, single-scope curated CSV extract."""
    target_year = year if year is not None else settings.latest_reported_year
    filename, csv_text = build_documented_extract_csv(repo, area_scope=area_scope, year=target_year)
    return Response(
        content=csv_text,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/forecast", response_model=ForecastResponse, tags=["forecasting"])
def forecast(
    payload: ForecastRequest,
    repo: RepoDep,
    settings: SettingsDep,
) -> ForecastResponse:
    """Run chronological rolling-origin backtesting and persist the run to SQLite."""
    response = run_forecast_pipeline(repo, settings, payload)
    db = repo.get_database()
    if db is not None and (not response.cache_hit or db.count_forecast_runs() == 0):
        db.save_forecast_run(
            payload.model_dump(mode="json"),
            response.model_dump(mode="json"),
            repo.get_provenance().sha256,
        )
    return response


@router.get("/ask-data/presets", response_model=list[AskPreset], tags=["ask-data"])
def ask_data_presets() -> list[AskPreset]:
    """Return clickable suggested questions for the deterministic Ask the Data panel."""
    return get_ask_presets()


@router.post("/ask-data", response_model=AskDataResponse, tags=["ask-data"])
def ask_data(
    payload: AskDataRequest,
    repo: RepoDep,
    settings: SettingsDep,
) -> AskDataResponse:
    """Answer a whitelisted deterministic data question and save query history to SQLite."""
    response = answer_question(repo, settings, payload)
    db = repo.get_database()
    if db is not None:
        db.save_ask_run(
            payload.model_dump(mode="json"),
            response.model_dump(mode="json"),
            repo.get_provenance().sha256,
        )
    return response
