"""Persistent SQLite database layer for Ember records, metadata, and saved progress."""

from __future__ import annotations

import json
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pandas as pd

from app.config import Settings
from app.validation.schemas import ValidationReport

from .loader import EmberDataset, ProvenanceInfo

_BOOLEAN_COLUMNS: tuple[str, ...] = (
    "is_aggregated_source",
    "eu_member",
    "oecd_member",
    "g20_member",
    "g7_member",
    "asean_member",
    "is_duplicate_key_derived",
    "flag_impossible_cf_derived",
    "flag_gen_with_zero_cap_derived",
    "flag_tiny_system_derived",
    "flag_extreme_yoy_pct_derived",
    "flag_pre_2000_derived",
    "flag_provisional_year_derived",
)


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


class EmberDatabase:
    """Thread-safe SQLite store backing dataset records and persisted user progress."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = Path(db_path)
        self._lock = threading.RLock()
        self.init_schema()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def init_schema(self) -> None:
        """Create metadata and progress-persistence tables if missing."""
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS dataset_metadata (
                    id INTEGER PRIMARY KEY CHECK (id = 1),
                    source_sha256 TEXT NOT NULL,
                    active_csv_name TEXT NOT NULL,
                    using_synced_dataset INTEGER NOT NULL DEFAULT 0,
                    row_count INTEGER NOT NULL,
                    year_min INTEGER,
                    year_max INTEGER,
                    effective_provisional_year INTEGER NOT NULL,
                    effective_latest_reported_year INTEGER NOT NULL,
                    capacity_fp_noise_count INTEGER NOT NULL DEFAULT 0,
                    provenance_json TEXT NOT NULL,
                    validation_report_json TEXT NOT NULL,
                    updated_utc TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS forecast_runs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_utc TEXT NOT NULL,
                    area TEXT NOT NULL,
                    target TEXT NOT NULL,
                    fuel TEXT,
                    horizon INTEGER NOT NULL,
                    include_provisional_2025 INTEGER NOT NULL DEFAULT 0,
                    status TEXT NOT NULL,
                    selected_model TEXT,
                    best_baseline_model TEXT,
                    engine_used TEXT,
                    compute_ms REAL,
                    dataset_sha256 TEXT NOT NULL,
                    response_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS ask_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    created_utc TEXT NOT NULL,
                    question_type TEXT NOT NULL,
                    question_text TEXT,
                    status TEXT NOT NULL,
                    answer_text TEXT NOT NULL,
                    dataset_sha256 TEXT NOT NULL,
                    response_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS sync_history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    checked_utc TEXT NOT NULL,
                    status TEXT NOT NULL,
                    api_latest_year INTEGER,
                    rows_added INTEGER NOT NULL DEFAULT 0,
                    rows_updated INTEGER NOT NULL DEFAULT 0,
                    synced_years_json TEXT NOT NULL DEFAULT '[]',
                    error_message TEXT
                );
                """
            )

    def has_matching_dataset(self, source_sha256: str) -> bool:
        """Return True if SQLite holds electricity_records matching source_sha256."""
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT source_sha256 FROM dataset_metadata WHERE id = 1"
            ).fetchone()
            if row is None or str(row["source_sha256"]) != source_sha256:
                return False
            tbl = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='electricity_records'"
            ).fetchone()
            return tbl is not None

    def save_dataset(
        self,
        dataset: EmberDataset,
        report: ValidationReport,
        eff_settings: Settings,
        *,
        active_csv_name: str,
        using_synced_dataset: bool,
    ) -> None:
        """Atomically persist curated records and metadata while keeping progress tables."""
        df = dataset.df
        year_min = int(df["year"].min()) if len(df) else None
        year_max = int(df["year"].max()) if len(df) else None
        updated = _utc_now_iso()

        with self._lock, self._connect() as conn:
            df.to_sql(
                "electricity_records_tmp",
                conn,
                if_exists="replace",
                index=False,
                chunksize=5000,
            )
            conn.execute("DROP TABLE IF EXISTS electricity_records")
            conn.execute("ALTER TABLE electricity_records_tmp RENAME TO electricity_records")
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_records_area_year "
                "ON electricity_records (area, year)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_records_year_type_src "
                "ON electricity_records (year, area_type, electricity_source)"
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_records_source "
                "ON electricity_records (electricity_source)"
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO dataset_metadata (
                    id, source_sha256, active_csv_name, using_synced_dataset,
                    row_count, year_min, year_max,
                    effective_provisional_year, effective_latest_reported_year,
                    capacity_fp_noise_count, provenance_json, validation_report_json,
                    updated_utc
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    1,
                    dataset.provenance.sha256,
                    active_csv_name,
                    1 if using_synced_dataset else 0,
                    int(len(df)),
                    year_min,
                    year_max,
                    int(eff_settings.provisional_year),
                    int(eff_settings.latest_reported_year),
                    int(dataset.capacity_fp_noise_count),
                    dataset.provenance.model_dump_json(),
                    report.model_dump_json(),
                    updated,
                ),
            )

    def load_dataset(self) -> tuple[EmberDataset, ValidationReport, dict[str, Any]]:
        """Load curated Ember records, validation report, and metadata from SQLite."""
        with self._lock, self._connect() as conn:
            meta_row = conn.execute(
                "SELECT * FROM dataset_metadata WHERE id = 1"
            ).fetchone()
            if meta_row is None:
                raise RuntimeError("SQLite dataset_metadata table is empty.")
            df = pd.read_sql_query("SELECT * FROM electricity_records", conn)

        for col in _BOOLEAN_COLUMNS:
            if col in df.columns:
                df[col] = df[col].fillna(0).astype(bool)

        provenance = ProvenanceInfo.model_validate_json(str(meta_row["provenance_json"]))
        report = ValidationReport.model_validate_json(str(meta_row["validation_report_json"]))
        dup_rows = df.loc[df["is_duplicate_key_derived"]].copy()

        dataset = EmberDataset(
            df=df,
            provenance=provenance,
            capacity_fp_noise_count=int(meta_row["capacity_fp_noise_count"]),
            duplicate_key_rows=dup_rows,
        )
        meta = {
            "source_sha256": str(meta_row["source_sha256"]),
            "active_csv_name": str(meta_row["active_csv_name"]),
            "using_synced_dataset": bool(meta_row["using_synced_dataset"]),
            "year_min": int(meta_row["year_min"]) if meta_row["year_min"] is not None else None,
            "year_max": int(meta_row["year_max"]) if meta_row["year_max"] is not None else None,
            "effective_provisional_year": int(meta_row["effective_provisional_year"]),
            "effective_latest_reported_year": int(meta_row["effective_latest_reported_year"]),
            "updated_utc": str(meta_row["updated_utc"]),
        }
        return dataset, report, meta

    def save_forecast_run(
        self,
        request_dict: dict[str, Any],
        response_dict: dict[str, Any],
        dataset_sha256: str,
    ) -> int:
        """Persist a forecast execution and response JSON into SQLite."""
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO forecast_runs (
                    created_utc, area, target, fuel, horizon,
                    include_provisional_2025, status, selected_model,
                    best_baseline_model, engine_used, compute_ms,
                    dataset_sha256, response_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    _utc_now_iso(),
                    str(request_dict.get("area", "")),
                    str(request_dict.get("target", "")),
                    request_dict.get("fuel"),
                    int(request_dict.get("horizon", 5)),
                    1 if request_dict.get("include_provisional_2025") else 0,
                    str(response_dict.get("status", "")),
                    response_dict.get("selected_model"),
                    response_dict.get("best_baseline_model"),
                    response_dict.get("engine_used"),
                    response_dict.get("compute_ms"),
                    dataset_sha256,
                    json.dumps(response_dict),
                ),
            )
            return int(cur.lastrowid or 0)

    def save_ask_run(
        self,
        request_dict: dict[str, Any],
        response_dict: dict[str, Any],
        dataset_sha256: str,
    ) -> int:
        """Persist an Ask the Data query and deterministic response into SQLite."""
        q_text = request_dict.get("question") or request_dict.get("question_text")
        if not q_text:
            q_text = request_dict.get("area")
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO ask_history (
                    created_utc, question_type, question_text, status,
                    answer_text, dataset_sha256, response_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    _utc_now_iso(),
                    str(response_dict.get("question_type", request_dict.get("question_type", ""))),
                    str(q_text) if q_text is not None else None,
                    str(response_dict.get("status", "")),
                    str(response_dict.get("answer_text", "")),
                    dataset_sha256,
                    json.dumps(response_dict),
                ),
            )
            return int(cur.lastrowid or 0)

    def save_sync_event(self, status_dict: dict[str, Any]) -> int:
        """Persist an Ember API sync check/refresh event into SQLite."""
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                """
                INSERT INTO sync_history (
                    checked_utc, status, api_latest_year, rows_added,
                    rows_updated, synced_years_json, error_message
                ) VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    str(status_dict.get("last_checked_utc") or _utc_now_iso()),
                    str(status_dict.get("status", "idle")),
                    status_dict.get("api_latest_year"),
                    int(status_dict.get("rows_added") or 0),
                    int(status_dict.get("rows_updated") or 0),
                    json.dumps(status_dict.get("synced_years") or []),
                    status_dict.get("last_error"),
                ),
            )
            return int(cur.lastrowid or 0)

    def count_forecast_runs(self) -> int:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) AS cnt FROM forecast_runs").fetchone()
            return int(row["cnt"]) if row else 0

    def get_status_summary(self, limit: int = 10) -> dict[str, Any]:
        """Return live SQLite row counts, file metadata, and recent persisted activity."""
        exists = self.db_path.exists()
        size_bytes = int(self.db_path.stat().st_size) if exists else 0

        with self._lock, self._connect() as conn:
            meta = conn.execute("SELECT * FROM dataset_metadata WHERE id = 1").fetchone()
            tbl = conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table' AND name='electricity_records'"
            ).fetchone()
            rec_cnt = 0
            if tbl is not None:
                rec_cnt = int(
                    conn.execute(
                        "SELECT COUNT(*) AS cnt FROM electricity_records"
                    ).fetchone()["cnt"]
                )
            fc_cnt = int(
                conn.execute("SELECT COUNT(*) AS cnt FROM forecast_runs").fetchone()["cnt"]
            )
            ask_cnt = int(
                conn.execute("SELECT COUNT(*) AS cnt FROM ask_history").fetchone()["cnt"]
            )
            sync_cnt = int(
                conn.execute("SELECT COUNT(*) AS cnt FROM sync_history").fetchone()["cnt"]
            )
            fc_rows = conn.execute(
                """
                SELECT id, created_utc, area, target, fuel, horizon,
                       include_provisional_2025, status, selected_model,
                       best_baseline_model, engine_used, compute_ms
                FROM forecast_runs
                ORDER BY id DESC
                LIMIT ?
                """,
                (int(limit),),
            ).fetchall()
            ask_rows = conn.execute(
                """
                SELECT id, created_utc, question_type, question_text, status
                FROM ask_history
                ORDER BY id DESC
                LIMIT ?
                """,
                (int(limit),),
            ).fetchall()
            sync_rows = conn.execute(
                """
                SELECT id, checked_utc, status, api_latest_year,
                       rows_added, rows_updated, synced_years_json, error_message
                FROM sync_history
                ORDER BY id DESC
                LIMIT ?
                """,
                (int(limit),),
            ).fetchall()

        return {
            "engine": "sqlite",
            "db_file": self.db_path.name,
            "db_exists": exists,
            "db_size_bytes": size_bytes,
            "electricity_records_count": rec_cnt,
            "dataset_sha256": str(meta["source_sha256"]) if meta else None,
            "active_csv_name": str(meta["active_csv_name"]) if meta else None,
            "updated_utc": str(meta["updated_utc"]) if meta else None,
            "saved_forecast_runs": fc_cnt,
            "saved_ask_queries": ask_cnt,
            "saved_sync_events": sync_cnt,
            "recent_forecasts": [
                {
                    "id": int(r["id"]),
                    "created_utc": str(r["created_utc"]),
                    "area": str(r["area"]),
                    "target": str(r["target"]),
                    "fuel": r["fuel"],
                    "horizon": int(r["horizon"]),
                    "include_provisional_2025": bool(r["include_provisional_2025"]),
                    "status": str(r["status"]),
                    "selected_model": r["selected_model"],
                    "best_baseline_model": r["best_baseline_model"],
                    "engine_used": r["engine_used"],
                    "compute_ms": r["compute_ms"],
                }
                for r in fc_rows
            ],
            "recent_asks": [
                {
                    "id": int(r["id"]),
                    "created_utc": str(r["created_utc"]),
                    "question_type": str(r["question_type"]),
                    "question_text": r["question_text"],
                    "status": str(r["status"]),
                }
                for r in ask_rows
            ],
            "recent_syncs": [
                {
                    "id": int(r["id"]),
                    "checked_utc": str(r["checked_utc"]),
                    "status": str(r["status"]),
                    "api_latest_year": r["api_latest_year"],
                    "rows_added": int(r["rows_added"]),
                    "rows_updated": int(r["rows_updated"]),
                    "synced_years": json.loads(str(r["synced_years_json"] or "[]")),
                    "error_message": r["error_message"],
                }
                for r in sync_rows
            ],
        }
