"""Live Ember Data API synchronization engine with atomic, schema-validated overlays."""

from __future__ import annotations

import json
import os
import re
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import httpx
import pandas as pd
from pydantic import BaseModel, Field

from app.config import (
    COUNTRY_AREA_TYPE,
    RAW_COLUMNS,
    REGION_AREA_TYPE,
    SOURCE_DIMENSION,
    SOURCE_ROLE_MAP,
    Settings,
)

from .loader import compute_file_provenance, load_ember_csv

SYNCED_CSV_FILENAME = "ember_synced_global.csv"
SYNC_STATE_FILENAME = "sync_state.json"

_EXPECTED_AGG_MAP: dict[str, bool] = {
    str(item["source"]): bool(item["expected_is_aggregated"]) for item in SOURCE_DIMENSION
}
_API_KEY_PATTERN = re.compile(r"api_key=[^&\s'\"]+", re.IGNORECASE)
_WIND_CAPACITY_PARTS = frozenset({"Onshore wind", "Offshore wind", "Unknown wind"})
_VALUE_DIFF_TOLERANCE = 0.0051

SyncStateLiteral = Literal["not_configured", "idle", "up_to_date", "synced", "error"]


class SyncStatus(BaseModel):
    """Public sync status payload (never includes API credentials)."""

    configured: bool
    auto_sync_enabled: bool
    interval_hours: int
    api_base_url: str
    status: SyncStateLiteral
    using_synced_dataset: bool
    active_csv_name: str
    base_csv_sha256: str | None = None
    local_year_min: int | None = None
    local_year_max: int | None = None
    api_latest_year: int | None = None
    api_available_years: list[int] = Field(default_factory=list)
    synced_years: list[int] = Field(default_factory=list)
    rows_added: int = 0
    rows_updated: int = 0
    last_checked_utc: str | None = None
    last_synced_utc: str | None = None
    last_error: str | None = None


def sanitize_error(exc: Exception | str) -> str:
    """Scrub any API key query parameter from exception or error strings."""
    return _API_KEY_PATTERN.sub("api_key=***", str(exc))


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat()


def _format_num(value: Any, decimals: int = 4) -> str:
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return ""
    try:
        num = float(value)
    except (TypeError, ValueError):
        return ""
    if pd.isna(num):
        return ""
    rounded = round(num, decimals)
    if rounded == 0.0:
        return "0"
    text = f"{rounded:.{decimals}f}".rstrip("0").rstrip(".")
    return "0" if text in {"", "-0"} else text


def _parse_float(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if text == "":
        return None
    try:
        num = float(text)
    except ValueError:
        return None
    return None if pd.isna(num) else num


def _values_differ(old_val: str, new_val: str, tol: float = _VALUE_DIFF_TOLERANCE) -> bool:
    if new_val == "":
        return False
    old_num = _parse_float(old_val)
    new_num = _parse_float(new_val)
    if old_num is None and new_num is None:
        return False
    if old_num is None or new_num is None:
        return True
    if round(old_num, 2) == round(new_num, 2):
        return False
    return abs(old_num - new_num) > tol


def _atomic_write_text(target: Path, content: str) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = target.with_name(f"{target.name}.tmp")
    tmp_path.write_text(content, encoding="utf-8")
    os.replace(tmp_path, target)


def get_sync_paths(settings: Settings) -> tuple[Path, Path]:
    """Return (synced_csv_path, sync_state_path) inside settings.live_sync_dir."""
    sync_dir = settings.live_sync_dir
    return sync_dir / SYNCED_CSV_FILENAME, sync_dir / SYNC_STATE_FILENAME


def read_sync_state(settings: Settings) -> dict[str, Any]:
    """Read persisted sync_state.json if present and valid JSON."""
    _, state_path = get_sync_paths(settings)
    if not state_path.exists():
        return {}
    try:
        data = json.loads(state_path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _write_sync_state(settings: Settings, state: dict[str, Any]) -> None:
    """Atomically write secret-free sync_state.json."""
    _, state_path = get_sync_paths(settings)
    sanitized = dict(state)
    sanitized.pop("api_key", None)
    sanitized.pop("ember_api_key", None)
    if sanitized.get("last_error"):
        sanitized["last_error"] = sanitize_error(str(sanitized["last_error"]))
    _atomic_write_text(state_path, json.dumps(sanitized, indent=2))


def resolve_active_csv_path(settings: Settings) -> tuple[Path, bool]:
    """Choose live synced CSV only when enabled and matched to the baseline CSV SHA-256."""
    base_csv = settings.ember_csv_path
    if not settings.use_live_synced_csv:
        return base_csv, False
    synced_csv, state_path = get_sync_paths(settings)
    if not synced_csv.exists() or not state_path.exists() or not base_csv.exists():
        return base_csv, False
    state = read_sync_state(settings)
    if not state.get("base_csv_sha256"):
        return base_csv, False
    base_prov = compute_file_provenance(base_csv, settings.ember_download_date)
    if state.get("base_csv_sha256") != base_prov.sha256:
        return base_csv, False
    return synced_csv, True


class EmberApiClient:
    """Thin HTTPS client for the official Ember Data API v1 with retry & key redaction."""

    def __init__(
        self,
        api_key: str,
        base_url: str = "https://api.ember-energy.org/v1",
        *,
        timeout: float = 30.0,
        max_attempts: int = 3,
    ) -> None:
        self._api_key = api_key
        self.base_url = base_url.rstrip("/")
        self.timeout = timeout
        self.max_attempts = max(1, max_attempts)
        self._headers = {"User-Agent": "EmberElectricityTransitionExplorer/1.0"}

    def _get_json(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        query = dict(params or {})
        query["api_key"] = self._api_key
        url = f"{self.base_url}/{path.lstrip('/')}"
        backoffs = (0.5, 1.5)
        last_exc: Exception | None = None

        for attempt in range(self.max_attempts):
            try:
                with httpx.Client(timeout=self.timeout, headers=self._headers) as client:
                    response = client.get(url, params=query)
                    response.raise_for_status()
                    payload = response.json()
                    if not isinstance(payload, dict):
                        raise ValueError(f"Unexpected non-object JSON payload from {path}")
                    return payload
            except (httpx.HTTPError, ValueError) as exc:
                last_exc = exc
                if attempt + 1 >= self.max_attempts:
                    break
                delay = backoffs[min(attempt, len(backoffs) - 1)]
                time.sleep(delay)

        assert last_exc is not None
        raise RuntimeError(sanitize_error(last_exc)) from None

    def get_available_generation_years(self) -> list[int]:
        payload = self._get_json("/options/electricity-generation/yearly/date")
        raw_options = payload.get("options", [])
        years = sorted({int(y) for y in raw_options if str(y).strip().isdigit()})
        return years

    def get_available_capacity_months(self) -> list[str]:
        payload = self._get_json("/options/installed-capacity/monthly/date")
        raw_options = payload.get("options", [])
        return sorted(str(item).strip() for item in raw_options if str(item).strip())

    def get_yearly_generation(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        payload = self._get_json(
            "/electricity-generation/yearly",
            params={"start_date": start_year, "end_date": end_year},
        )
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []

    def get_yearly_emissions(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        payload = self._get_json(
            "/power-sector-emissions/yearly",
            params={"start_date": start_year, "end_date": end_year},
        )
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []

    def get_yearly_carbon_intensity(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        payload = self._get_json(
            "/carbon-intensity/yearly",
            params={"start_date": start_year, "end_date": end_year},
        )
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []

    def get_yearly_demand(self, start_year: int, end_year: int) -> list[dict[str, Any]]:
        payload = self._get_json(
            "/electricity-demand/yearly",
            params={"start_date": start_year, "end_date": end_year},
        )
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []

    def get_monthly_capacity_snapshot(self, year_month: str) -> list[dict[str, Any]]:
        try:
            payload = self._get_json(
                "/installed-capacity/monthly",
                params={"start_date": year_month, "end_date": year_month},
            )
        except RuntimeError:
            return []
        rows = payload.get("data", [])
        return rows if isinstance(rows, list) else []


def _build_area_metadata_lookup(df: pd.DataFrame) -> dict[str, dict[str, str]]:
    meta_cols = [
        "ISO 3 code",
        "Area type",
        "Continent",
        "Ember region",
        "EU member",
        "OECD member",
        "G20 member",
        "G7 member",
        "ASEAN member",
    ]
    dedup = df.drop_duplicates(subset=["Area"], keep="last")
    lookup: dict[str, dict[str, str]] = {}
    for _, row in dedup.iterrows():
        area = str(row["Area"]).strip()
        if area:
            lookup[area] = {col: str(row[col]) for col in meta_cols}
    return lookup


def _build_monthly_capacity_map(rows: list[dict[str, Any]]) -> dict[tuple[str, str], str]:
    """Map monthly installed capacity snapshot rows into (Area, Source) -> GW strings."""
    direct: dict[tuple[str, str], float] = {}
    wind_parts: dict[str, float] = {}
    wind_direct_entities: set[str] = set()

    for row in rows:
        entity = str(row.get("entity") or "").strip()
        series = str(row.get("series") or "").strip()
        cap_val = _parse_float(row.get("capacity_gw"))
        if not entity or cap_val is None:
            continue
        if series in SOURCE_ROLE_MAP:
            direct[(entity, series)] = cap_val
            if series == "Wind":
                wind_direct_entities.add(entity)
        elif series in _WIND_CAPACITY_PARTS:
            wind_parts[entity] = wind_parts.get(entity, 0.0) + cap_val

    for entity, wind_sum in wind_parts.items():
        if entity not in wind_direct_entities:
            direct[(entity, "Wind")] = wind_sum

    return {key: _format_num(val, 2) for key, val in direct.items()}


def _build_year_incoming_rows(
    year: int,
    *,
    gen_rows: list[dict[str, Any]],
    em_rows: list[dict[str, Any]],
    ci_rows: list[dict[str, Any]],
    dem_rows: list[dict[str, Any]],
    cap_map: dict[tuple[str, str], str],
    area_meta_lookup: dict[str, dict[str, str]],
    existing_year_rows: dict[tuple[str, str], dict[str, str]],
) -> dict[tuple[str, str], dict[str, str]]:
    """Combine Ember API payloads for one year into exact 24-column raw CSV dicts."""
    gen_map: dict[tuple[str, str], dict[str, Any]] = {}
    em_map: dict[tuple[str, str], dict[str, Any]] = {}
    ci_map: dict[str, dict[str, Any]] = {}
    dem_map: dict[str, dict[str, Any]] = {}
    entity_info: dict[str, dict[str, Any]] = {}

    def _record_entity(item: dict[str, Any]) -> str:
        entity = str(item.get("entity") or "").strip()
        if entity and entity not in entity_info:
            entity_info[entity] = {
                "entity_code": str(item.get("entity_code") or "").strip(),
                "is_aggregate_entity": bool(item.get("is_aggregate_entity", False)),
            }
        return entity

    for row in gen_rows:
        entity = _record_entity(row)
        series = str(row.get("series") or "").strip()
        if entity and series in SOURCE_ROLE_MAP:
            gen_map[(entity, series)] = row

    for row in em_rows:
        entity = _record_entity(row)
        series = str(row.get("series") or "").strip()
        if entity and series in SOURCE_ROLE_MAP:
            em_map[(entity, series)] = row

    for row in ci_rows:
        entity = _record_entity(row)
        if entity:
            ci_map[entity] = row

    for row in dem_rows:
        entity = _record_entity(row)
        if entity:
            dem_map[entity] = row

    all_keys = sorted(set(gen_map.keys()) | set(em_map.keys()))
    year_str = str(year)
    incoming: dict[tuple[str, str], dict[str, str]] = {}

    for entity, series in all_keys:
        g_item = gen_map.get((entity, series), {})
        e_item = em_map.get((entity, series), {})
        existing = existing_year_rows.get((entity, series))

        meta = area_meta_lookup.get(entity)
        if meta is None:
            info = entity_info.get(entity, {})
            meta = {
                "ISO 3 code": info.get("entity_code", ""),
                "Area type": (
                    REGION_AREA_TYPE if info.get("is_aggregate_entity") else COUNTRY_AREA_TYPE
                ),
                "Continent": "",
                "Ember region": "",
                "EU member": "FALSE",
                "OECD member": "FALSE",
                "G20 member": "FALSE",
                "G7 member": "FALSE",
                "ASEAN member": "FALSE",
            }

        gen_val = _parse_float(g_item.get("generation_twh"))
        if gen_val is None and series == "Demand" and entity in dem_map:
            gen_val = _parse_float(dem_map[entity].get("demand_twh"))
        share_gen_val = _parse_float(g_item.get("share_of_generation_pct"))
        em_val = _parse_float(e_item.get("emissions_mtco2"))
        share_em_val = _parse_float(e_item.get("share_of_emissions_pct"))

        gen_changed = existing is None or _values_differ(
            existing.get("Generation (TWh)", ""), _format_num(gen_val, 4)
        )
        em_changed = existing is None or _values_differ(
            existing.get("Emissions (MtCO2e)", ""), _format_num(em_val, 4)
        )
        existing_intensity = (existing or {}).get("Emissions intensity (gCO2e/kWh)", "").strip()

        intensity_val: float | None = None
        if series == "Total generation" and entity in ci_map:
            intensity_val = _parse_float(ci_map[entity].get("emissions_intensity_gco2_per_kwh"))
        elif existing_intensity != "" and not gen_changed and not em_changed:
            # Avoid churning exact CSV per-fuel intensity with 2-dp derived API rounding
            intensity_val = _parse_float(existing_intensity)
        elif gen_val is not None and gen_val > 0 and em_val is not None:
            intensity_val = (em_val / gen_val) * 1000.0

        # Preserve existing CSV capacity when present; otherwise use monthly API snapshot
        existing_cap = (existing or {}).get("Capacity (GW)", "").strip()
        cap_str = existing_cap if existing_cap != "" else cap_map.get((entity, series), "")

        incoming[(entity, series)] = {
            "Area": entity,
            "ISO 3 code": meta["ISO 3 code"],
            "Year": year_str,
            "Area type": meta["Area type"],
            "Electricity source": series,
            "Is aggregated source": "TRUE" if _EXPECTED_AGG_MAP[series] else "FALSE",
            "Generation (TWh)": _format_num(gen_val, 4),
            "Generation YoY change (TWh)": (existing or {}).get("Generation YoY change (TWh)", ""),
            "Generation YoY change (%)": (existing or {}).get("Generation YoY change (%)", ""),
            "Share of generation (%)": _format_num(share_gen_val, 4),
            "Share of generation YoY change (% points)": (existing or {}).get(
                "Share of generation YoY change (% points)", ""
            ),
            "Capacity (GW)": cap_str,
            "Emissions (MtCO2e)": _format_num(em_val, 4),
            "Emissions YoY change (MtCO2e)": (existing or {}).get(
                "Emissions YoY change (MtCO2e)", ""
            ),
            "Emissions YoY change (%)": (existing or {}).get("Emissions YoY change (%)", ""),
            "Share of emissions (%)": _format_num(share_em_val, 4),
            "Emissions intensity (gCO2e/kWh)": _format_num(intensity_val, 2),
            "Continent": meta["Continent"],
            "Ember region": meta["Ember region"],
            "EU member": meta["EU member"],
            "OECD member": meta["OECD member"],
            "G20 member": meta["G20 member"],
            "G7 member": meta["G7 member"],
            "ASEAN member": meta["ASEAN member"],
        }

    return incoming


def _recompute_yoy_for_years(df: pd.DataFrame, target_years: set[int]) -> pd.DataFrame:
    """Recompute YoY delta columns strictly for target_years from year Y - 1."""
    if not target_years:
        return df

    out = df.copy()
    prev_years = {str(y - 1) for y in target_years}
    prev_lookup: dict[tuple[str, str, str], tuple[float | None, float | None, float | None]] = {}

    prev_subset = out.loc[out["Year"].isin(prev_years)]
    for _, row in prev_subset.iterrows():
        key = (str(row["Area"]), str(row["Year"]), str(row["Electricity source"]))
        prev_lookup[key] = (
            _parse_float(row["Generation (TWh)"]),
            _parse_float(row["Share of generation (%)"]),
            _parse_float(row["Emissions (MtCO2e)"]),
        )

    target_strs = {str(y) for y in target_years}
    target_indices = out.index[out["Year"].isin(target_strs)]

    for idx in target_indices:
        area = str(out.at[idx, "Area"])
        year_int = int(str(out.at[idx, "Year"]))
        source = str(out.at[idx, "Electricity source"])
        prev = prev_lookup.get((area, str(year_int - 1), source))
        if prev is None:
            continue
        prev_gen, prev_share, prev_em = prev

        cur_gen = _parse_float(out.at[idx, "Generation (TWh)"])
        if cur_gen is not None and prev_gen is not None:
            out.at[idx, "Generation YoY change (TWh)"] = _format_num(cur_gen - prev_gen, 2)
            if prev_gen != 0.0 and source != "Net imports":
                out.at[idx, "Generation YoY change (%)"] = _format_num(
                    ((cur_gen - prev_gen) / prev_gen) * 100.0, 2
                )
            else:
                out.at[idx, "Generation YoY change (%)"] = ""

        cur_share = _parse_float(out.at[idx, "Share of generation (%)"])
        if cur_share is not None and prev_share is not None:
            out.at[idx, "Share of generation YoY change (% points)"] = _format_num(
                cur_share - prev_share, 2
            )

        cur_em = _parse_float(out.at[idx, "Emissions (MtCO2e)"])
        if cur_em is not None and prev_em is not None:
            out.at[idx, "Emissions YoY change (MtCO2e)"] = _format_num(cur_em - prev_em, 2)
            if prev_em != 0.0 and source != "Net imports":
                out.at[idx, "Emissions YoY change (%)"] = _format_num(
                    ((cur_em - prev_em) / prev_em) * 100.0, 2
                )
            else:
                out.at[idx, "Emissions YoY change (%)"] = ""

    return out


def build_sync_status_response(
    settings: Settings,
    *,
    local_year_min: int | None = None,
    local_year_max: int | None = None,
) -> SyncStatus:
    """Build current SyncStatus combining persisted sync_state.json and live repo info."""
    active_csv, using_synced = resolve_active_csv_path(settings)
    state = read_sync_state(settings)
    configured = bool(settings.ember_api_key)

    base_sha: str | None = state.get("base_csv_sha256")
    if base_sha is None and settings.ember_csv_path.exists():
        base_sha = compute_file_provenance(
            settings.ember_csv_path, settings.ember_download_date
        ).sha256

    raw_status = state.get("status")
    if not configured:
        status: SyncStateLiteral = "not_configured"
    elif raw_status in {"idle", "up_to_date", "synced", "error"}:
        status = raw_status
    else:
        status = "idle"

    return SyncStatus(
        configured=configured,
        auto_sync_enabled=settings.auto_sync_enabled,
        interval_hours=settings.auto_sync_interval_hours,
        api_base_url=settings.ember_api_base_url,
        status=status,
        using_synced_dataset=using_synced,
        active_csv_name=active_csv.name,
        base_csv_sha256=base_sha,
        local_year_min=(
            local_year_min if local_year_min is not None else state.get("local_year_min")
        ),
        local_year_max=(
            local_year_max if local_year_max is not None else state.get("local_year_max")
        ),
        api_latest_year=state.get("api_latest_year"),
        api_available_years=[int(y) for y in state.get("api_available_years", [])],
        synced_years=[int(y) for y in state.get("synced_years", [])],
        rows_added=int(state.get("rows_added", 0)),
        rows_updated=int(state.get("rows_updated", 0)),
        last_checked_utc=state.get("last_checked_utc"),
        last_synced_utc=state.get("last_synced_utc"),
        last_error=state.get("last_error"),
    )


def sync_with_ember_api(
    settings: Settings,
    *,
    client: EmberApiClient | None = None,
    force: bool = False,
    check_only: bool = False,
) -> SyncStatus:
    """Sync baseline CSV with live Ember Data API into data/live_sync/ without touching raw CSV."""
    base_csv = settings.ember_csv_path
    synced_csv, _ = get_sync_paths(settings)
    base_prov = compute_file_provenance(base_csv, settings.ember_download_date)
    prev_state = read_sync_state(settings)

    active_csv, using_synced = resolve_active_csv_path(settings)
    working_df = pd.read_csv(
        active_csv,
        dtype=str,
        keep_default_na=False,
        encoding="utf-8-sig",
    )
    years_int = pd.to_numeric(working_df["Year"], errors="coerce").dropna().astype(int)
    local_min = int(years_int.min()) if len(years_int) else None
    local_max = int(years_int.max()) if len(years_int) else None

    if client is None and not settings.ember_api_key:
        state = {
            **prev_state,
            "status": "not_configured",
            "base_csv_sha256": base_prov.sha256,
            "local_year_min": local_min,
            "local_year_max": local_max,
            "last_checked_utc": _utc_now_iso(),
            "last_error": "EMBER_API_KEY is not configured.",
        }
        _write_sync_state(settings, state)
        return build_sync_status_response(
            settings, local_year_min=local_min, local_year_max=local_max
        )

    api_client = client or EmberApiClient(
        api_key=settings.ember_api_key or "",
        base_url=settings.ember_api_base_url,
    )
    checked_at = _utc_now_iso()

    try:
        api_years = api_client.get_available_generation_years()
        if not api_years:
            raise RuntimeError("Ember API returned no available generation years.")

        api_max_year = max(api_years)
        new_years = [y for y in api_years if local_max is None or y > local_max]

        if check_only:
            state = {
                **prev_state,
                "status": "up_to_date" if not new_years else "idle",
                "base_csv_sha256": base_prov.sha256,
                "local_year_min": local_min,
                "local_year_max": local_max,
                "api_latest_year": api_max_year,
                "api_available_years": api_years,
                "last_checked_utc": checked_at,
                "last_error": None,
            }
            _write_sync_state(settings, state)
            return build_sync_status_response(
                settings, local_year_min=local_min, local_year_max=local_max
            )

        target_years = sorted(set(new_years + [api_max_year]))
        area_meta_lookup = _build_area_metadata_lookup(working_df)
        cap_months = api_client.get_available_capacity_months()

        total_added = 0
        total_updated = 0
        changed_years: set[int] = set()
        compare_cols = (
            "Generation (TWh)",
            "Share of generation (%)",
            "Emissions (MtCO2e)",
            "Share of emissions (%)",
            "Emissions intensity (gCO2e/kWh)",
        )

        updated_df = working_df.copy()

        for yr in target_years:
            gen_rows = api_client.get_yearly_generation(yr, yr)
            em_rows = api_client.get_yearly_emissions(yr, yr)
            ci_rows = api_client.get_yearly_carbon_intensity(yr, yr)
            dem_rows = api_client.get_yearly_demand(yr, yr)

            yr_prefix = f"{yr}-"
            matching_months = [m for m in cap_months if m.startswith(yr_prefix)]
            cap_map: dict[tuple[str, str], str] = {}
            if matching_months:
                latest_ym = matching_months[-1][:7]
                cap_rows = api_client.get_monthly_capacity_snapshot(latest_ym)
                cap_map = _build_monthly_capacity_map(cap_rows)

            yr_str = str(yr)
            existing_slice = updated_df.loc[updated_df["Year"] == yr_str]
            existing_year_rows: dict[tuple[str, str], dict[str, str]] = {}
            for _, row in existing_slice.iterrows():
                existing_year_rows[(str(row["Area"]), str(row["Electricity source"]))] = {
                    col: str(row[col]) for col in RAW_COLUMNS
                }

            incoming = _build_year_incoming_rows(
                yr,
                gen_rows=gen_rows,
                em_rows=em_rows,
                ci_rows=ci_rows,
                dem_rows=dem_rows,
                cap_map=cap_map,
                area_meta_lookup=area_meta_lookup,
                existing_year_rows=existing_year_rows,
            )

            yr_added = 0
            yr_updated = 0
            merged_rows: dict[tuple[str, str], dict[str, str]] = dict(existing_year_rows)

            for key, new_row in incoming.items():
                old_row = existing_year_rows.get(key)
                if old_row is None:
                    merged_rows[key] = new_row
                    yr_added += 1
                    continue

                row_changed = any(
                    _values_differ(old_row.get(col, ""), new_row.get(col, ""))
                    for col in compare_cols
                )
                if row_changed:
                    # Non-destructive merge: only update columns that differ beyond 2-dp rounding
                    combined = dict(old_row)
                    for col in compare_cols:
                        if _values_differ(old_row.get(col, ""), new_row.get(col, "")):
                            combined[col] = new_row[col]
                    if combined.get("Capacity (GW)", "").strip() == "" and new_row.get(
                        "Capacity (GW)", ""
                    ):
                        combined["Capacity (GW)"] = new_row["Capacity (GW)"]
                    merged_rows[key] = combined
                    yr_updated += 1

            total_added += yr_added
            total_updated += yr_updated

            if yr in new_years or yr_added > 0 or yr_updated > 0 or force:
                changed_years.add(yr)
                other_years_df = updated_df.loc[updated_df["Year"] != yr_str]
                yr_df = pd.DataFrame(
                    [merged_rows[k] for k in sorted(merged_rows.keys())],
                    columns=list(RAW_COLUMNS),
                )
                updated_df = pd.concat([other_years_df, yr_df], ignore_index=True)

        if changed_years or force:
            updated_df = _recompute_yoy_for_years(updated_df, changed_years)
            updated_df["_year_sort"] = pd.to_numeric(updated_df["Year"], errors="coerce")
            updated_df = (
                updated_df.sort_values(
                    ["Area", "_year_sort", "Electricity source"],
                    kind="mergesort",
                )
                .drop(columns=["_year_sort"])
                .loc[:, list(RAW_COLUMNS)]
            )

            settings.live_sync_dir.mkdir(parents=True, exist_ok=True)
            tmp_csv = synced_csv.with_name(f"{synced_csv.name}.tmp")
            updated_df.to_csv(tmp_csv, index=False, encoding="utf-8")

            # Strict schema validation gate before atomic swap
            load_ember_csv(
                csv_path=tmp_csv,
                download_date=settings.ember_download_date,
                settings=settings,
            )
            os.replace(tmp_csv, synced_csv)

            years_after = pd.to_numeric(updated_df["Year"], errors="coerce").dropna().astype(int)
            local_min = int(years_after.min()) if len(years_after) else local_min
            local_max = int(years_after.max()) if len(years_after) else local_max
            prev_synced = {int(y) for y in prev_state.get("synced_years", [])}
            synced_years = sorted(prev_synced | changed_years)

            state = {
                "status": "synced",
                "base_csv_sha256": base_prov.sha256,
                "local_year_min": local_min,
                "local_year_max": local_max,
                "api_latest_year": api_max_year,
                "api_available_years": api_years,
                "synced_years": synced_years,
                "rows_added": total_added,
                "rows_updated": total_updated,
                "last_checked_utc": checked_at,
                "last_synced_utc": checked_at,
                "last_error": None,
            }
            _write_sync_state(settings, state)
        else:
            state = {
                **prev_state,
                "status": "up_to_date",
                "base_csv_sha256": base_prov.sha256,
                "local_year_min": local_min,
                "local_year_max": local_max,
                "api_latest_year": api_max_year,
                "api_available_years": api_years,
                "rows_added": 0,
                "rows_updated": 0,
                "last_checked_utc": checked_at,
                "last_error": None,
            }
            _write_sync_state(settings, state)

        return build_sync_status_response(
            settings, local_year_min=local_min, local_year_max=local_max
        )
    except Exception as exc:
        err_msg = sanitize_error(exc)
        state = {
            **prev_state,
            "status": "error",
            "base_csv_sha256": base_prov.sha256,
            "local_year_min": local_min,
            "local_year_max": local_max,
            "last_checked_utc": checked_at,
            "last_error": err_msg,
        }
        _write_sync_state(settings, state)
        return build_sync_status_response(
            settings, local_year_min=local_min, local_year_max=local_max
        )
