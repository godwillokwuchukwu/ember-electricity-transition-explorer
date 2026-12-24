#!/usr/bin/env sh
set -eu

CSV_PATH="${EMBER_CSV_PATH:-/app/data/release_generation_yearly_global.csv}"
mkdir -p "$(dirname "$CSV_PATH")" /app/data/cache /app/data/reports /app/data/live_sync

if [ ! -f "$CSV_PATH" ]; then
  echo "CSV not found at $CSV_PATH; fetching open CC BY 4.0 release via scripts/fetch_data.py..."
  python /app/scripts/fetch_data.py --output "$CSV_PATH"
fi

export PYTHONPATH="/app/backend${PYTHONPATH:+:$PYTHONPATH}"
exec uvicorn app.api.main:app --host 0.0.0.0 --port "${PORT:-8000}"
