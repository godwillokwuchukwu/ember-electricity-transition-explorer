FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    EMBER_CSV_PATH=/app/data/release_generation_yearly_global.csv \
    EMBER_CACHE_DIR=/app/data/cache \
    EMBER_REPORT_DIR=/app/data/reports \
    EMBER_DB_PATH=/app/data/ember_electricity.db \
    EMBER_LIVE_SYNC_DIR=/app/data/live_sync \
    PORT=8000

WORKDIR /app

COPY backend/pyproject.toml /app/backend/pyproject.toml
COPY backend/app /app/backend/app
COPY scripts /app/scripts

RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir /app/backend "statsmodels>=0.14,<1.0" \
    && sed -i 's/\r$//' /app/scripts/docker_entrypoint.sh \
    && chmod +x /app/scripts/docker_entrypoint.sh \
    && mkdir -p /app/data/cache /app/data/reports /app/data/live_sync

EXPOSE 8000

ENTRYPOINT ["/app/scripts/docker_entrypoint.sh"]
