"""FastAPI application factory, CORS middleware, lifespan caching, and error handlers."""

from __future__ import annotations

import asyncio
import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import Settings, get_repo_root, get_settings
from app.forecasting import run_forecast_pipeline
from app.ingestion import EmberRepository, InMemoryEmberRepository, sync_with_ember_api
from app.schemas import ErrorResponse, ForecastRequest
from app.services import ApiValidationError, get_filters, get_metadata, get_overview

from .routes import router


def _prewarm_sync(repo: EmberRepository, cfg: Settings) -> None:
    """Warm core metadata, overview, and default Forecast Lab caches off the event loop."""
    eff = repo.get_effective_settings() if hasattr(repo, "get_effective_settings") else cfg
    get_filters(repo, eff)
    get_metadata(repo, eff)
    get_overview(repo, eff, area="World")
    run_forecast_pipeline(
        repo,
        eff,
        ForecastRequest(area="World", target="total_generation", horizon=5),
    )


async def _prewarm_caches(app: FastAPI, cfg: Settings) -> None:
    """Run non-blocking startup warm-up so first page loads feel instantaneous."""
    try:
        await asyncio.to_thread(_prewarm_sync, app.state.repository, cfg)
    except asyncio.CancelledError:
        raise
    except Exception:
        pass


async def _auto_sync_loop(app: FastAPI, cfg: Settings) -> None:
    """Periodically check Ember's live API and hot-reload when new data arrives."""
    interval_seconds = max(3600, cfg.auto_sync_interval_hours * 3600)
    await asyncio.sleep(2.0)
    while True:
        try:
            async with app.state.sync_lock:
                status = await asyncio.to_thread(sync_with_ember_api, cfg)
                if status.status == "synced" and hasattr(app.state.repository, "reload"):
                    await asyncio.to_thread(app.state.repository.reload)
                db = getattr(app.state.repository, "get_database", lambda: None)()
                if db is not None:
                    await asyncio.to_thread(db.save_sync_event, status.model_dump(mode="json"))
        except asyncio.CancelledError:
            raise
        except Exception:
            # Never crash the background loop; errors are persisted in sync_state.json
            pass
        await asyncio.sleep(interval_seconds)


def create_app(
    repository: EmberRepository | None = None,
    settings: Settings | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        injected_repo = app.state.repository is not None
        if not injected_repo:
            app.state.repository = InMemoryEmberRepository(settings=cfg, use_cache=True)

        sync_task: asyncio.Task[None] | None = None
        prewarm_task: asyncio.Task[None] | None = None
        if not injected_repo:
            prewarm_task = asyncio.create_task(_prewarm_caches(app, cfg))
        if not injected_repo and cfg.auto_sync_enabled and cfg.ember_api_key:
            sync_task = asyncio.create_task(_auto_sync_loop(app, cfg))

        try:
            yield
        finally:
            if prewarm_task is not None:
                prewarm_task.cancel()
                with suppress(asyncio.CancelledError):
                    await prewarm_task
            if sync_task is not None:
                sync_task.cancel()
                with suppress(asyncio.CancelledError):
                    await sync_task

    app = FastAPI(
        title="Ember Electricity Transition Explorer API",
        version="0.1.0",
        description=(
            "Independent analytical API built on Ember's Yearly Electricity Data (CC BY 4.0). "
            "Enforces strict source-role separation, sum-over-sum group intensity, "
            "country/region separation, and explicit provisional-year coverage warnings."
        ),
        lifespan=lifespan,
    )
    app.state.settings = cfg
    app.state.repository = repository
    app.state.sync_lock = asyncio.Lock()

    app.add_middleware(GZipMiddleware, minimum_size=1000)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
        allow_origin_regex=(
            r"^https://([a-zA-Z0-9-]+\.)*(vercel\.app|netlify\.app|pages\.dev|onrender\.com)$"
        ),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.exception_handler(ApiValidationError)
    async def handle_api_validation_error(
        _request: Request, exc: ApiValidationError
    ) -> JSONResponse:
        payload = ErrorResponse(
            error_code=exc.error_code,
            message=exc.message,
            allowed_values=exc.allowed_values,
        )
        return JSONResponse(status_code=exc.status_code, content=payload.model_dump())

    @app.exception_handler(RequestValidationError)
    async def handle_request_validation_error(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = [
            {
                "loc": [str(part) for part in err.get("loc", ())],
                "msg": err.get("msg", ""),
                "type": err.get("type", ""),
            }
            for err in exc.errors()
        ]
        payload = ErrorResponse(
            error_code="invalid_request_parameters",
            message="One or more request parameters failed validation.",
            details=details,
        )
        return JSONResponse(status_code=422, content=payload.model_dump())

    serve_frontend_flag = os.getenv("SERVE_FRONTEND", "").strip().lower() in {
        "1",
        "true",
        "yes",
        "on",
    }
    dist_dir = get_repo_root() / "frontend" / "dist"
    index_html = dist_dir / "index.html"
    serve_ui = serve_frontend_flag and index_html.exists()

    app.include_router(router)

    if serve_ui:
        assets_dir = dist_dir / "assets"
        images_dir = dist_dir / "images"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")
        if images_dir.exists():
            app.mount("/images", StaticFiles(directory=str(images_dir)), name="images")

        @app.get("/", include_in_schema=False)
        async def serve_spa_root() -> FileResponse:
            return FileResponse(str(index_html))
    else:

        @app.get("/", tags=["root"])
        async def root() -> dict[str, str]:
            return {
                "service": "Ember Electricity Transition Explorer API",
                "status": "ok",
                "docs": "/docs",
                "health": "/api/health",
                "frontend_dev_url": "http://localhost:5173",
            }

    return app


app = create_app()
