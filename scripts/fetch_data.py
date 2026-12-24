"""Optional helper to download or verify Ember's open Yearly Electricity Data CSV (CC BY 4.0).

Never overwrites an existing CSV file. Records SHA-256, byte size, and download date.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from datetime import UTC, datetime
from pathlib import Path

DEFAULT_OUTPUT = Path("data/release_generation_yearly_global.csv")
DEFAULT_DATASET_PAGE = "https://ember-energy.org/data/yearly-electricity-data/"
DEFAULT_CSV_URL = (
    "https://files.ember-energy.org/public-downloads/generation/outputs/"
    "release_generation_yearly_global.csv"
)


def compute_sha256_and_size(path: Path) -> tuple[str, int]:
    """Stream-hash a file on disk without modifying it."""
    digest = hashlib.sha256()
    total = 0
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            digest.update(chunk)
            total += len(chunk)
    return digest.hexdigest(), total


def write_provenance(
    output_path: Path,
    *,
    sha256: str,
    size_bytes: int,
    source_url: str,
    download_date: str,
) -> Path:
    """Write a sidecar provenance JSON file describing the downloaded CSV."""
    meta = {
        "file_name": output_path.name,
        "size_bytes": size_bytes,
        "sha256": sha256,
        "download_date": download_date,
        "source_url": source_url,
        "dataset_page": DEFAULT_DATASET_PAGE,
        "license": "CC BY 4.0",
        "attribution": "Data: Ember Yearly Electricity Data (CC BY 4.0). Ember revises releases.",
    }
    prov_path = output_path.with_suffix(output_path.suffix + ".provenance.json")
    prov_path.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    return prov_path


def download_csv(url: str, output_path: Path) -> Path:
    """Stream CSV download to a new file (refuses to overwrite existing files)."""
    if output_path.exists():
        raise FileExistsError(
            f"Refusing to overwrite existing file '{output_path}'. "
            "Move or delete it first, or run with --verify-only."
        )

    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".part")
    try:
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "EmberElectricityTransitionExplorer/1.0"},
        )
        with urllib.request.urlopen(req, timeout=60) as resp, tmp_path.open("wb") as out:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                out.write(chunk)
        tmp_path.replace(output_path)
    except Exception:
        if tmp_path.exists():
            tmp_path.unlink(missing_ok=True)
        raise

    sha256, size_bytes = compute_sha256_and_size(output_path)
    today = datetime.now(UTC).date().isoformat()
    return write_provenance(
        output_path,
        sha256=sha256,
        size_bytes=size_bytes,
        source_url=url,
        download_date=today,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Download or verify Ember's Yearly Electricity Data CSV (CC BY 4.0)."
    )
    parser.add_argument(
        "--url",
        default=os.getenv("EMBER_CSV_URL", DEFAULT_CSV_URL),
        help=(
            "Direct CSV download URL (check the current URL on Ember's dataset page). "
            "Defaults to EMBER_CSV_URL env var."
        ),
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Destination path for the CSV (default: data/release_generation_yearly_global.csv).",
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="Compute and print SHA-256 and byte size for an existing file without downloading.",
    )
    args = parser.parse_args(argv)

    if args.verify_only:
        if not args.output.exists():
            print(f"ERROR: File not found: {args.output}", file=sys.stderr)
            return 1
        sha256, size_bytes = compute_sha256_and_size(args.output)
        print(f"File: {args.output}")
        print(f"Size: {size_bytes:,} bytes")
        print(f"SHA-256: {sha256}")
        print(f"License: CC BY 4.0 ({DEFAULT_DATASET_PAGE})")
        return 0

    try:
        prov_path = download_csv(args.url, args.output)
    except FileExistsError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    except (OSError, urllib.error.URLError, TimeoutError) as exc:
        print(
            f"ERROR: Download failed ({exc}). Verify the current CSV URL on "
            f"{DEFAULT_DATASET_PAGE} and pass --url <URL>.",
            file=sys.stderr,
        )
        return 1

    meta = json.loads(prov_path.read_text(encoding="utf-8"))
    print("Downloaded Ember CSV successfully (CC BY 4.0).")
    print(f"File: {args.output} ({meta['size_bytes']:,} bytes)")
    print(f"SHA-256: {meta['sha256']}")
    print(f"Download date: {meta['download_date']}")
    print(f"Provenance saved to: {prov_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
