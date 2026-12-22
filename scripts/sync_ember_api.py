"""CLI helper to sync the local Ember dataset overlay with the live Ember Data API."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.ingestion import sync_with_ember_api


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Sync Ember yearly electricity overlay with https://api.ember-energy.org/v1."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rewrite synced CSV overlay even when no row values changed.",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Only check available years on the Ember API without fetching rows.",
    )
    args = parser.parse_args()

    settings = get_settings()
    status = sync_with_ember_api(
        settings,
        force=args.force,
        check_only=args.check_only,
    )
    print(status.model_dump_json(indent=2))
    return 1 if status.status == "error" else 0


if __name__ == "__main__":
    raise SystemExit(main())
