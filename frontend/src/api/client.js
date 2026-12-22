const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export class ApiClientError extends Error {
  constructor({ status, errorCode, message, allowedValues = null }) {
    super(message || `Request failed with status ${status}`);
    this.name = "ApiClientError";
    this.status = status;
    this.errorCode = errorCode || "request_error";
    this.allowedValues = allowedValues;
  }
}

export function buildQueryString(params = {}) {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === "") return;
    if (Array.isArray(value)) {
      const joined = value.filter((item) => item !== undefined && item !== null && item !== "").join(",");
      if (joined) qs.set(key, joined);
    } else {
      qs.set(key, String(value));
    }
  });
  const encoded = qs.toString();
  return encoded ? `?${encoded}` : "";
}

function assertShape(payload, requiredKeys, endpoint) {
  if (!payload || typeof payload !== "object") {
    throw new ApiClientError({
      status: 500,
      errorCode: "invalid_response_shape",
      message: `Expected JSON object from ${endpoint}.`,
    });
  }
  for (const key of requiredKeys) {
    if (!(key in payload)) {
      throw new ApiClientError({
        status: 500,
        errorCode: "invalid_response_shape",
        message: `Response from ${endpoint} is missing required field '${key}'.`,
      });
    }
  }
  return payload;
}

async function requestJson(path, params = {}, requiredKeys = [], signal = undefined) {
  const url = `${API_BASE}${path}${buildQueryString(params)}`;
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiClientError({
      status: 0,
      errorCode: "network_error",
      message: "Unable to reach the backend API. Ensure the FastAPI server is running.",
    });
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiClientError({
      status: response.status,
      errorCode: body?.error_code || `http_${response.status}`,
      message: body?.message || `API returned HTTP ${response.status}`,
      allowedValues: body?.allowed_values || null,
    });
  }

  return assertShape(body, requiredKeys, path);
}

export function fetchHealth(signal) {
  return requestJson("/api/health", {}, ["status", "dataset_loaded", "row_count"], signal);
}

export function fetchSyncStatus(signal) {
  return requestJson(
    "/api/sync/status",
    {},
    ["configured", "auto_sync_enabled", "status", "using_synced_dataset", "active_csv_name"],
    signal
  );
}

export async function postSyncRefresh({ force = false } = {}, signal) {
  const url = `${API_BASE}/api/sync/refresh${buildQueryString(force ? { force: true } : {})}`;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json" },
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiClientError({
      status: 0,
      errorCode: "network_error",
      message: "Unable to reach the backend API. Ensure the FastAPI server is running.",
    });
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiClientError({
      status: response.status,
      errorCode: body?.error_code || `http_${response.status}`,
      message: body?.message || `API returned HTTP ${response.status}`,
      allowedValues: body?.allowed_values || null,
    });
  }

  return assertShape(
    body,
    ["configured", "auto_sync_enabled", "status", "using_synced_dataset", "active_csv_name"],
    "/api/sync/refresh"
  );
}

export function fetchMetadata(signal) {
  return requestJson(
    "/api/metadata",
    {},
    ["provenance", "license", "source_dimension", "kpi_row_mapping"],
    signal
  );
}

export function fetchFilters(signal) {
  return requestJson(
    "/api/filters",
    {},
    ["countries", "regions", "years", "sources", "continents", "ember_regions"],
    signal
  );
}

export function fetchOverview(params, signal) {
  return requestJson(
    "/api/overview",
    params,
    ["area", "year", "kpis", "trend", "annotations", "coverage", "units"],
    signal
  );
}

export function fetchTimeseries(params, signal) {
  return requestJson(
    "/api/timeseries",
    params,
    ["mode", "stackable", "level_label", "points", "series_metadata", "coverage", "units"],
    signal
  );
}

export function fetchRankings(params, signal) {
  return requestJson(
    "/api/rankings",
    params,
    ["area_scope", "year", "items", "pagination", "coverage", "units"],
    signal
  );
}

export function fetchCapacity(params, signal) {
  return requestJson(
    "/api/capacity",
    params,
    ["area", "series", "snapshot_by_fuel", "missingness_summary", "coverage", "units"],
    signal
  );
}

export function fetchDataQuality(signal) {
  return requestJson(
    "/api/data-quality",
    {},
    ["validation", "source_dimension", "kpi_row_mapping", "extract_transformations", "coverage"],
    signal
  );
}

export function fetchIssueDetail(issueNumber, signal) {
  return requestJson(
    `/api/data-quality/issues/${issueNumber}`,
    {},
    [
      "issue",
      "what_happens",
      "why_it_matters",
      "solution_implemented",
      "chart",
      "table_columns",
      "table_rows",
      "coverage",
    ],
    signal
  );
}

export function getExtractDownloadUrl({ area_scope = "countries", year = 2024 }) {
  return `${API_BASE}/api/data-quality/extract${buildQueryString({ area_scope, year })}`;
}

export async function postForecast(payload, signal) {
  const url = `${API_BASE}/api/forecast`;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiClientError({
      status: 0,
      errorCode: "network_error",
      message: "Unable to reach the backend API. Ensure the FastAPI server is running.",
    });
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiClientError({
      status: response.status,
      errorCode: body?.error_code || `http_${response.status}`,
      message: body?.message || `API returned HTTP ${response.status}`,
      allowedValues: body?.allowed_values || null,
    });
  }

  return assertShape(
    body,
    ["status", "baselines", "candidates", "history", "forecast", "coverage", "units"],
    "/api/forecast"
  );
}

export function fetchAskPresets(signal) {
  return fetch(`${API_BASE}/api/ask-data/presets`, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  }).then(async (res) => {
    const body = await res.json();
    if (!res.ok) {
      throw new ApiClientError({
        status: res.status,
        errorCode: body?.error_code || `http_${res.status}`,
        message: body?.message || `API returned HTTP ${res.status}`,
      });
    }
    return body;
  });
}

export async function postAskData(payload, signal) {
  const url = `${API_BASE}/api/ask-data`;
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiClientError({
      status: 0,
      errorCode: "network_error",
      message: "Unable to reach the backend API. Ensure the FastAPI server is running.",
    });
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    throw new ApiClientError({
      status: response.status,
      errorCode: body?.error_code || `http_${response.status}`,
      message: body?.message || `API returned HTTP ${response.status}`,
      allowedValues: body?.allowed_values || null,
    });
  }

  return assertShape(
    body,
    ["status", "question_type", "answer_text", "calculation", "rows_used", "coverage", "units"],
    "/api/ask-data"
  );
}
