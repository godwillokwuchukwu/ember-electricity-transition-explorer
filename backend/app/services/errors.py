"""Typed service-layer errors translated to structured 4xx API responses."""

from __future__ import annotations


class ApiValidationError(Exception):
    """Raised when an API query violates analytical rules or allowed parameter values."""

    def __init__(
        self,
        *,
        error_code: str,
        message: str,
        status_code: int = 400,
        allowed_values: list[str] | dict[str, list[str]] | None = None,
    ) -> None:
        super().__init__(message)
        self.error_code = error_code
        self.message = message
        self.status_code = status_code
        self.allowed_values = allowed_values
