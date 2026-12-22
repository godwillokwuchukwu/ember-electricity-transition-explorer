"""Replaceable repository abstraction with in-memory + Parquet cache implementation."""

from __future__ import annotations

import json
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


class InMemoryEmberRepository(EmberRepository):
    """In-memory repository backed by optional content-addressed Parquet caching."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        use_cache: bool = True,
        force_rebuild: bool = False,
    ) -> None:
        self.settings = settings or get_settings()
        self._dataset: EmberDataset | None = None
        self._countries_df: pd.DataFrame | None = None
        self._regions_df: pd.DataFrame | None = None
        self._report: ValidationReport | None = None
        self._load(use_cache=use_cache, force_rebuild=force_rebuild)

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
        csv_path = self.settings.ember_csv_path
        probe_prov = compute_file_provenance(csv_path, self.settings.ember_download_date)
        paths = self._cache_paths(probe_prov.sha256)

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

            self._dataset = EmberDataset(
                df=df,
                provenance=provenance,
                capacity_fp_noise_count=int(meta["capacity_fp_noise_count"]),
                duplicate_key_rows=dup_rows,
            )
            self._countries_df = countries_df
            self._regions_df = regions_df
            self._report = report
            return

        dataset = load_ember_csv(
            csv_path=csv_path,
            download_date=self.settings.ember_download_date,
            settings=self.settings,
        )
        countries_df = dataset.df.loc[dataset.df["area_type"] == COUNTRY_AREA_TYPE].copy()
        regions_df = dataset.df.loc[dataset.df["area_type"] == REGION_AREA_TYPE].copy()
        report = run_validation(dataset, self.settings)

        self._dataset = dataset
        self._countries_df = countries_df
        self._regions_df = regions_df
        self._report = report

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
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )
            paths["report"].write_text(
                report.model_dump_json(indent=2),
                encoding="utf-8",
            )

    def get_dataframe(self) -> pd.DataFrame:
        assert self._dataset is not None
        return self._dataset.df

    def get_countries_df(self) -> pd.DataFrame:
        assert self._countries_df is not None
        return self._countries_df

    def get_regions_df(self) -> pd.DataFrame:
        assert self._regions_df is not None
        return self._regions_df

    def get_provenance(self) -> ProvenanceInfo:
        assert self._dataset is not None
        return self._dataset.provenance

    def get_validation_report(self) -> ValidationReport:
        assert self._report is not None
        return self._report

    def get_source_dimension(self) -> list[dict[str, Any]]:
        return [dict(item) for item in SOURCE_DIMENSION]
