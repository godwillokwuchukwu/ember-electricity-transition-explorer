"""Unit tests for scripts/fetch_data.py (verify-only and non-overwrite guarantee)."""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

SCRIPT_PATH = Path(__file__).resolve().parents[2] / "scripts" / "fetch_data.py"


def _load_fetch_module():
    spec = importlib.util.spec_from_file_location("fetch_data", SCRIPT_PATH)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    sys.modules["fetch_data"] = mod
    spec.loader.exec_module(mod)
    return mod


def test_fetch_verify_only_prints_hash_and_size(synthetic_csv_path: Path, capsys) -> None:
    mod = _load_fetch_module()
    rc = mod.main(["--verify-only", "--output", str(synthetic_csv_path)])
    assert rc == 0
    out = capsys.readouterr().out
    assert "SHA-256:" in out
    assert "Size:" in out
    assert "CC BY 4.0" in out


def test_fetch_refuses_to_overwrite_existing_file(synthetic_csv_path: Path, capsys) -> None:
    mod = _load_fetch_module()
    before = synthetic_csv_path.read_bytes()
    rc = mod.main(
        ["--url", "https://example.invalid/data.csv", "--output", str(synthetic_csv_path)]
    )
    assert rc == 1
    assert "Refusing to overwrite" in capsys.readouterr().err
    assert synthetic_csv_path.read_bytes() == before
