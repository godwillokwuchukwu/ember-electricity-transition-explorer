"""Writers for machine-readable JSON and human-readable Markdown validation reports."""

from __future__ import annotations

from pathlib import Path

from .schemas import ValidationReport


def write_validation_report_json(report: ValidationReport, path: Path) -> Path:
    """Serialize ValidationReport to formatted JSON."""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
    return path


def write_validation_summary_md(report: ValidationReport, path: Path) -> Path:
    """Write a concise human-readable Markdown summary of the validation report."""
    path.parent.mkdir(parents=True, exist_ok=True)
    prov = report.provenance
    cov = report.coverage

    lines: list[str] = [
        "# Ember Yearly Electricity Data — Validation Summary",
        "",
        f"Generated: `{report.generated_at_utc}`  ",
        f"File: `{prov.get('file_name')}` ({prov.get('size_bytes'):,} bytes)  ",
        f"SHA-256: `{prov.get('sha256')}`  ",
        f"Download date: `{prov.get('download_date')}`  ",
        f"Licence: {report.license} · [Dataset page]({report.dataset_url}) · "
        f"[Methodology PDF]({report.methodology_url})",
        "",
        f"> {report.disclaimer}",
        "",
        "## Dataset overview",
        "",
        "| Metric | Value |",
        "| --- | --- |",
        f"| Rows / Columns | {cov.row_count:,} / {cov.column_count} |",
        f"| Country rows / Region rows | {cov.country_row_count:,} / {cov.region_row_count:,} |",
        f"| Areas (countries / regions) | "
        f"{cov.area_count} ({cov.country_count} / {cov.region_count}) |",
        f"| Electricity sources | {cov.source_count} |",
        f"| Years | {cov.year_min}–{cov.year_max} |",
        f"| Duplicate key rows | {cov.duplicate_key_row_count} |",
        f"| Capacity values rounded from FP noise | {cov.capacity_fp_noise_count:,} |",
        f"| All reconciliations passed | {report.all_reconciliations_passed} |",
        "",
        "## Reconciliation checks",
        "",
        "| Check | Unit | Checked | Exceptions | Max |diff| | Tolerance | Pass |",
        "| --- | --- | ---: | ---: | ---: | ---: | --- |",
    ]

    for chk in report.reconciliation_checks:
        md = f"{chk.max_abs_diff:.6f}" if chk.max_abs_diff is not None else "n/a"
        lines.append(
            f"| `{chk.check_id}` | {chk.unit} | {chk.checked_count:,} | "
            f"{chk.exception_count} | {md} | {chk.tolerance} | {'PASS' if chk.passed else 'FAIL'} |"
        )

    yoy = report.yoy_reconciliation
    yoy_md = f"{yoy.max_abs_diff:.6f}" if yoy.max_abs_diff is not None else "n/a"
    lines.extend(
        [
            "",
            "## Published YoY TWh reconciliation",
            "",
            f"- Comparable rows: **{yoy.comparable_count:,}**",
            f"- Mismatches (> {yoy.tolerance_twh} TWh): **{yoy.mismatch_count}**",
            f"- Max |diff|: **{yoy_md} TWh**",
            f"- Status: **{'PASS' if yoy.passed else 'FAIL'}**",
            "",
            "## Non-negativity checks",
            "",
        ]
    )
    for chk in report.non_negativity_checks:
        lines.append(
            f"- `{chk.check_id}`: checked {chk.checked_count:,}, "
            f"exceptions {chk.exception_count} (**{'PASS' if chk.passed else 'FAIL'}**)"
        )

    lines.extend(
        [
            "",
            "## Issues register (20 checks)",
            "",
            "| # | ID | Type | Severity | Count | Title |",
            "| ---: | --- | --- | --- | ---: | --- |",
        ]
    )
    for item in report.issues_register:
        cnt = f"{item.row_count:,}" if item.row_count is not None else (
            f"{item.area_count:,} areas" if item.area_count is not None else "—"
        )
        lines.append(
            f"| {item.number} | `{item.issue_id}` | {item.issue_type.value} | "
            f"{item.severity.value} | {cnt} | {item.title} |"
        )

    path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return path
