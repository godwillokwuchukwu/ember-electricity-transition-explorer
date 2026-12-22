"""FastAPI application factory, CORS middleware, lifespan caching, and error handlers."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import Settings, get_settings
from app.ingestion import EmberRepository, InMemoryEmberRepository
from app.schemas import ErrorResponse
from app.services import ApiValidationError

from .routes import router


def create_app(
    repository: EmberRepository | None = None,
    settings: Settings | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    cfg = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        if app.state.repository is None:
            app.state.repository = InMemoryEmberRepository(settings=cfg, use_cache=True)
        yield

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

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.cors_origins,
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

    app.include_router(router)
    return app


app = create_app()
