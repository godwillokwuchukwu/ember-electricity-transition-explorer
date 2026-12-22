"""FastAPI dependencies for repository and settings injection."""

from __future__ import annotations

from fastapi import Request

from app.config import Settings
from app.ingestion import EmberRepository


def get_repository(request: Request) -> EmberRepository:
    """Return the app-scoped EmberRepository loaded at startup."""
    return request.app.state.repository


def get_app_settings(request: Request) -> Settings:
    """Return effective Settings adjusted dynamically for the latest loaded dataset year."""
    repo = request.app.state.repository
    if repo is not None and hasattr(repo, "get_effective_settings"):
        return repo.get_effective_settings()
    return request.app.state.settings
