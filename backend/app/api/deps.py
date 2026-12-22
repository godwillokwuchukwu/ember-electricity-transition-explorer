"""FastAPI dependencies for repository and settings injection."""

from __future__ import annotations

from fastapi import Request

from app.config import Settings
from app.ingestion import EmberRepository


def get_repository(request: Request) -> EmberRepository:
    """Return the app-scoped EmberRepository loaded at startup."""
    return request.app.state.repository


def get_app_settings(request: Request) -> Settings:
    """Return the app-scoped Settings instance."""
    return request.app.state.settings
