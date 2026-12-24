"""Domain analytics services package."""

from .ask_service import answer_question, get_ask_presets
from .capacity_service import get_capacity
from .errors import ApiValidationError
from .issue_diagnostics_service import get_issue_detail
from .metadata_service import get_filters, get_health, get_metadata
from .overview_service import get_overview
from .quality_service import build_documented_extract_csv, get_data_quality
from .rankings_service import get_rankings
from .timeseries_service import get_timeseries


def clear_all_service_caches() -> None:
    """Clear all bounded in-memory service caches (called after dataset reload)."""
    from .capacity_service import _CAPACITY_CACHE
    from .metadata_service import _FILTERS_CACHE, _METADATA_CACHE
    from .overview_service import _OVERVIEW_CACHE
    from .rankings_service import _RANKINGS_CACHE
    from .timeseries_service import _TIMESERIES_CACHE

    for cache in (
        _OVERVIEW_CACHE,
        _TIMESERIES_CACHE,
        _RANKINGS_CACHE,
        _CAPACITY_CACHE,
        _METADATA_CACHE,
        _FILTERS_CACHE,
    ):
        cache.clear()


__all__ = [
    "ApiValidationError",
    "answer_question",
    "build_documented_extract_csv",
    "clear_all_service_caches",
    "get_ask_presets",
    "get_capacity",
    "get_data_quality",
    "get_filters",
    "get_health",
    "get_issue_detail",
    "get_metadata",
    "get_overview",
    "get_rankings",
    "get_timeseries",
]
