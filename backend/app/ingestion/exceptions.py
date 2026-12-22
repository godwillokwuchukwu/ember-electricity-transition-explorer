"""Typed exceptions raised during strict Ember CSV ingestion."""


class IngestionError(ValueError):
    """Base exception for ingestion and schema contract violations."""


class SchemaValidationError(IngestionError):
    """Raised when CSV columns do not match the expected 24-column contract."""


class UnknownSourceLabelError(IngestionError):
    """Raised when an unmapped Electricity source label appears in the CSV."""


class UnknownAreaTypeError(IngestionError):
    """Raised when an unexpected Area type appears in the CSV."""


class MalformedBooleanError(IngestionError):
    """Raised when a boolean column contains values other than true/false."""


class MalformedNumericError(IngestionError):
    """Raised when a numeric column contains non-empty unparseable values."""
