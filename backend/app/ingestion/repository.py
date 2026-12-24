"""Replaceable repository abstraction with in-memory + Parquet cache implementation."""

from __future__ import annotations

import json
import threading
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import pandas as pd

from app.config import (
    COUNTRY_AREA_TYPE,
    REGION_AREA_TYPE,
    SOURCE_DIMENSION,
    Settings,
    get_settings,
)
from app.validation.checks import run_validation
from app.validation.schemas import ValidationReport

from .api_sync import resolve_active_csv_path
from .database import EmberDatabase
from .loader import EmberDataset, ProvenanceInfo, compute_file_provenance, load_ember_csv


class EmberRepository(ABC):
    """Abstract data access interface (allows swapping in DuckDB or BigQuery later)."""

    @abstractmethod
    def get_dataframe(self) -> pd.DataFrame:
        """Return the full curated DataFrame."""

    @abstractmethod
    def get_countries_df(self) -> pd.DataFrame:
        """Return only country/economy rows."""

    @abstractmethod
    def get_regions_df(self) -> pd.DataFrame:
        """Return only region/group rows."""

    @abstractmethod
    def get_provenance(self) -> ProvenanceInfo:
        """Return raw CSV provenance metadata."""

    @abstractmethod
    def get_validation_report(self) -> ValidationReport:
        """Return the validation report and 20-item issues register."""

    @abstractmethod
    def get_source_dimension(self) -> list[dict[str, Any]]:
        """Return the source dimension table with role and eligibility flags."""

    def get_database(self) -> EmberDatabase | None:
        """Return the backing persistent SQLite database when configured."""
        return None


class InMemoryEmberRepository(EmberRepository):
    """Repository backed by persistent SQLite storage + fast in-memory DataFrame cache."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        use_cache: bool = True,
        force_rebuild: bool = False,
    ) -> None:
        self.settings = settings or get_settings()
        self._lock = threading.RLock()
        self._use_cache = use_cache
        self._db = EmberDatabase(self.settings.resolved_db_path())
        self._effective_settings: Settings = self.settings
        self._using_synced_dataset: bool = False
        self._dataset: EmberDataset | None = None
        self._countries_df: pd.DataFrame | None = None
        self._regions_df: pd.DataFrame | None = None
        self._report: ValidationReport | None = None
        self._load(use_cache=use_cache, force_rebuild=force_rebuild)

    def _compute_effective_settings(self, data_max_year: int) -> Settings:
        if self.settings.auto_detect_years and data_max_year > self.settings.provisional_year:
            return self.settings.model_copy(
                update={
                    "provisional_year": data_max_year,
                    "latest_reported_year": data_max_year - 1,
                }
            )
        return self.settings

    def _cache_paths(self, sha256: str) -> dict[str, Path]:
        tag = sha256[:12]
        cache_dir = self.settings.cache_dir
        return {
            "curated": cache_dir / f"curated_{tag}.parquet",
            "countries": cache_dir / f"countries_{tag}.parquet",
            "regions": cache_dir / f"regions_{tag}.parquet",
            "meta": cache_dir / f"meta_{tag}.json",
            "report": cache_dir / f"validation_{tag}.json",
        }

    def _load(self, *, use_cache: bool, force_rebuild: bool) -> None:
        csv_path, using_synced = resolve_active_csv_path(self.settings)
        probe_prov = compute_file_provenance(csv_path, self.settings.ember_download_date)
        paths = self._cache_paths(probe_prov.sha256)

        # Primary persistent path: load curated records & metadata directly from SQLite
        if use_cache and not force_rebuild and self._db.has_matching_dataset(probe_prov.sha256):
            dataset, report, meta = self._db.load_dataset()
            df = dataset.df
            countries_df = df.loc[df["area_type"] == COUNTRY_AREA_TYPE].copy()
            regions_df = df.loc[df["area_type"] == REGION_AREA_TYPE].copy()
            eff_settings = self.settings.model_copy(
                update={
                    "provisional_year": int(meta["effective_provisional_year"]),
                    "latest_reported_year": int(meta["effective_latest_reported_year"]),
                }
            )
            with self._lock:
                self._dataset = dataset
                self._countries_df = countries_df
                self._regions_df = regions_df
                self._report = report
                self._effective_settings = eff_settings
                self._using_synced_dataset = using_synced
            return

        cache_ready = all(p.exists() for p in paths.values())
        if use_cache and not force_rebuild and cache_ready:
            df = pd.read_parquet(paths["curated"])
            countries_df = pd.read_parquet(paths["countries"])
            regions_df = pd.read_parquet(paths["regions"])
            meta = json.loads(paths["meta"].read_text(encoding="utf-8"))
            provenance = ProvenanceInfo.model_validate(meta["provenance"])
            report = ValidationReport.model_validate_json(
                paths["report"].read_text(encoding="utf-8")
            )
            dup_rows = df.loc[df["is_duplicate_key_derived"]].copy()

            data_max_year = int(meta.get("year_max", df["year"].max())) if len(df) else 0
            eff_settings = self._compute_effective_settings(data_max_year)
            if "effective_provisional_year" in meta and "effective_latest_reported_year" in meta:
                eff_settings = eff_settings.model_copy(
                    update={
                        "provisional_year": int(meta["effective_provisional_year"]),
                        "latest_reported_year": int(meta["effective_latest_reported_year"]),
                    }
                )

            dataset = EmberDataset(
                df=df,
                provenance=provenance,
                capacity_fp_noise_count=int(meta["capacity_fp_noise_count"]),
                duplicate_key_rows=dup_rows,
            )
            self._db.save_dataset(
                dataset,
                report,
                eff_settings,
                active_csv_name=csv_path.name,
                using_synced_dataset=using_synced,
            )
            with self._lock:
                self._dataset = dataset
                self._countries_df = countries_df
                self._regions_df = regions_df
                self._report = report
                self._effective_settings = eff_settings
                self._using_synced_dataset = using_synced
            return

        dataset = load_ember_csv(
            csv_path=csv_path,
            download_date=self.settings.ember_download_date,
            settings=self.settings,
        )
        data_max_year = int(dataset.df["year"].max()) if len(dataset.df) else 0
        eff_settings = self._compute_effective_settings(data_max_year)
        countries_df = dataset.df.loc[dataset.df["area_type"] == COUNTRY_AREA_TYPE].copy()
        regions_df = dataset.df.loc[dataset.df["area_type"] == REGION_AREA_TYPE].copy()
        report = run_validation(dataset, eff_settings)

        # Persist curated records & metadata into SQLite immediately
        self._db.save_dataset(
            dataset,
            report,
            eff_settings,
            active_csv_name=csv_path.name,
            using_synced_dataset=using_synced,
        )

        with self._lock:
            self._dataset = dataset
            self._countries_df = countries_df
            self._regions_df = regions_df
            self._report = report
            self._effective_settings = eff_settings
            self._using_synced_dataset = using_synced

        if use_cache:
            self.settings.cache_dir.mkdir(parents=True, exist_ok=True)
            dataset.df.to_parquet(paths["curated"], index=False)
            countries_df.to_parquet(paths["countries"], index=False)
            regions_df.to_parquet(paths["regions"], index=False)
            paths["meta"].write_text(
                json.dumps(
                    {
                        "provenance": dataset.provenance.model_dump(mode="json"),
                        "capacity_fp_noise_count": dataset.capacity_fp_noise_count,
                        "year_max": data_max_year,
                        "effective_provisional_year": eff_settings.provisional_year,
                        "effective_latest_reported_year": eff_settings.latest_reported_year,
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )
            paths["report"].write_text(
                report.model_dump_json(indent=2),
                encoding="utf-8",
            )

    def reload(self, *, force_rebuild: bool = False) -> None:
        """Hot-reload the active CSV (baseline or newly synced overlay) and clear caches."""
        from app.forecasting import clear_forecast_cache
        from app.services import clear_all_service_caches

        self._load(use_cache=self._use_cache, force_rebuild=force_rebuild)
        clear_forecast_cache()
        clear_all_service_caches()

    def get_database(self) -> EmberDatabase:
        """Return the persistent SQLite database instance backing this repository."""
        return self._db

    def get_effective_settings(self) -> Settings:
        """Return settings adjusted dynamically for the latest year present in the loaded data."""
        with self._lock:
            return self._effective_settings

    def is_using_synced_dataset(self) -> bool:
        """Return True when the active dataset is the live-synced overlay CSV."""
        with self._lock:
            return self._using_synced_dataset

    def get_dataframe(self) -> pd.DataFrame:
        with self._lock:
            assert self._dataset is not None
            return self._dataset.df

    def get_countries_df(self) -> pd.DataFrame:
        with self._lock:
            assert self._countries_df is not None
            return self._countries_df

    def get_regions_df(self) -> pd.DataFrame:
        with self._lock:
            assert self._regions_df is not None
            return self._regions_df

    def get_provenance(self) -> ProvenanceInfo:
        with self._lock:
            assert self._dataset is not None
            return self._dataset.provenance

    def get_validation_report(self) -> ValidationReport:
        with self._lock:
            assert self._report is not None
            return self._report

    def get_source_dimension(self) -> list[dict[str, Any]]:
        return [dict(item) for item in SOURCE_DIMENSION]
