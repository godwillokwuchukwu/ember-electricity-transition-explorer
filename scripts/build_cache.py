"""Build content-addressed Parquet caches and validation reports from the raw Ember CSV."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.config import get_settings
from app.ingestion import InMemoryEmberRepository
from app.validation import (
    write_validation_report_json,
    write_validation_summary_md,
)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Ingest Ember CSV, build Parquet cache, and write validation reports."
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Rebuild cache even if a matching SHA-256 cache exists.",
    )
    args = parser.parse_args()

    settings = get_settings()
    repo = InMemoryEmberRepository(settings=settings, use_cache=True, force_rebuild=args.force)
    prov = repo.get_provenance()
    report = repo.get_validation_report()

    json_path = write_validation_report_json(
        report, settings.report_dir / "validation_report.json"
    )
    md_path = write_validation_summary_md(
        report, settings.report_dir / "validation_summary.md"
    )

    cov = report.coverage
    print("=== Ember Cache & Validation Build ===")
    print(f"File: {prov.file_name} ({prov.size_bytes:,} bytes)")
    print(f"SHA-256: {prov.sha256}")
    print(f"Download date: {prov.download_date}")
    print(f"Rows / Cols: {cov.row_count:,} / {cov.column_count}")
    print(f"Areas: {cov.area_count} ({cov.country_count} countries, {cov.region_count} regions)")
    print(f"Years: {cov.year_min}-{cov.year_max}")
    print(f"Duplicate key rows: {cov.duplicate_key_row_count}")
    print(f"Capacity FP noise values rounded: {cov.capacity_fp_noise_count:,}")
    print(f"All reconciliations passed: {report.all_reconciliations_passed}")
    for chk in report.reconciliation_checks:
        print(
            f"  [{'PASS' if chk.passed else 'FAIL'}] {chk.check_id}: "
            f"checked={chk.checked_count:,}, exc={chk.exception_count}, "
            f"max_diff={chk.max_abs_diff}"
        )
    yoy = report.yoy_reconciliation
    print(
        f"  [{'PASS' if yoy.passed else 'FAIL'}] yoy_twh_reconciliation: "
        f"comparable={yoy.comparable_count:,}, mismatches={yoy.mismatch_count}, "
        f"max_diff={yoy.max_abs_diff}"
    )
    for chk in report.non_negativity_checks:
        print(
            f"  [{'PASS' if chk.passed else 'FAIL'}] {chk.check_id}: "
            f"checked={chk.checked_count:,}, exc={chk.exception_count}"
        )
    print(f"Issues register entries: {len(report.issues_register)}")
    print(f"Cache dir: {settings.cache_dir}")
    print(f"Validation JSON: {json_path}")
    print(f"Validation summary: {md_path}")
    return 0 if report.all_reconciliations_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
