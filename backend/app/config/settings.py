"""Environment-backed application settings resolved relative to repository root."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field


def get_repo_root() -> Path:
    """Return the repository root directory dynamically (no hard-coded user paths)."""
    # backend/app/config/settings.py -> parents[3] == repo root
    return Path(__file__).resolve().parents[3]


def _resolve_path(raw: str, repo_root: Path) -> Path:
    p = Path(raw)
    return p if p.is_absolute() else (repo_root / p).resolve()


class Settings(BaseModel):
    """Runtime settings for ingestion, validation, and API configuration."""

    model_config = ConfigDict(arbitrary_types_allowed=True)

    ember_csv_path: Path
    ember_download_date: str = "2026-12-21"
    cache_dir: Path
    report_dir: Path
    latest_reported_year: int = 2024
    provisional_year: int = 2025
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # Analytical & data-quality thresholds
    tiny_system_threshold_twh: float = 1.0
    pct_change_min_base_twh: float = 1.0
    extreme_yoy_pct_threshold: float = 500.0
    capacity_min_gw_for_cf: float = 0.1
    gen_zero_cap_threshold_twh: float = 0.05
    generation_recon_tolerance_twh: float = 0.01
    yoy_recon_tolerance_twh: float = 0.005
    gen_share_recon_tolerance_pp: float = 0.15
    em_share_recon_tolerance_pp: float = 0.5


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Load settings from environment variables and optional repo-root .env file."""
    repo_root = get_repo_root()
    env_file = repo_root / ".env"
    if env_file.exists():
        load_dotenv(dotenv_path=env_file, override=False)

    csv_raw = os.getenv("EMBER_CSV_PATH", "./data/release_generation_yearly_global.csv")
    cache_raw = os.getenv("EMBER_CACHE_DIR", "./data/cache")
    report_raw = os.getenv("EMBER_REPORT_DIR", "./data/reports")
    cors_raw = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")

    return Settings(
        ember_csv_path=_resolve_path(csv_raw, repo_root),
        ember_download_date=os.getenv("EMBER_DOWNLOAD_DATE", "2026-12-21"),
        cache_dir=_resolve_path(cache_raw, repo_root),
        report_dir=_resolve_path(report_raw, repo_root),
        latest_reported_year=int(os.getenv("EMBER_LATEST_REPORTED_YEAR", "2024")),
        provisional_year=int(os.getenv("EMBER_PROVISIONAL_YEAR", "2025")),
        cors_origins=[origin.strip() for origin in cors_raw.split(",") if origin.strip()],
    )
