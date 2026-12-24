import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../src/api/client", () => ({
  ApiClientError: class ApiClientError extends Error {
    constructor({ status, errorCode, message, allowedValues }) {
      super(message);
      this.status = status;
      this.errorCode = errorCode;
      this.allowedValues = allowedValues;
    }
  },
  fetchDatabaseStatus: vi.fn(),
  postForecast: vi.fn(),
}));

import * as api from "../src/api/client";
import ForecastLabView from "../src/views/ForecastLabView";

const FILTERS = {
  countries: [{ area: "Germany", area_type: "Country or economy", first_year: 1989, last_year: 2025 }],
  regions: [{ area: "World", area_type: "Region", first_year: 2000, last_year: 2025 }],
  years: [2000, 2024, 2025],
};

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchDatabaseStatus.mockResolvedValue({
    engine: "sqlite",
    db_file: "ember_electricity.db",
    db_exists: true,
    db_size_bytes: 28000000,
    electricity_records_count: 104169,
    saved_forecast_runs: 1,
    saved_ask_queries: 0,
    saved_sync_events: 0,
    recent_forecasts: [],
    recent_asks: [],
    recent_syncs: [],
  });
});

describe("ForecastLabView", () => {
  it("renders forecast_ready state with disclaimer, model scorecard, and projection table", async () => {
    api.postForecast.mockResolvedValue({
      status: "forecast_ready",
      label: "Exploratory trend projection",
      area: "World",
      area_type: "Region",
      target: "total_generation",
      source_row: "Total generation",
      metric_unit: "TWh",
      engine_used: "statsmodels",
      interval_method: "statsmodels ETSModel prediction intervals",
      fitted_window_start: 2000,
      fitted_window_end: 2024,
      observations_used: 25,
      series_break_detected: false,
      include_provisional_2025: false,
      provisional_point: { year: 2025, value: 31984.5, used_in_fit: false, is_provisional: true },
      requested_horizon: 5,
      backtest_horizon: 5,
      origins_evaluated: 11,
      min_train_window: 10,
      selected_model: "AutoETS",
      best_baseline_model: "Drift",
      selection_margin_pct: 10,
      selection_reason: "Selected AutoETS beating Drift by +14.2%.",
      clipping_applied: false,
      clipped_points_count: 0,
      baselines: [
        { model_name: "Naive", role: "baseline", complexity_rank: 0, mae: 1200, mase: 1.5, mape: 4.5, origins_evaluated: 11, selected: false },
        { model_name: "Drift", role: "baseline", complexity_rank: 0, mae: 500, mase: 0.7, mape: 2.0, origins_evaluated: 11, selected: false },
      ],
      candidates: [
        { model_name: "AutoETS", role: "candidate", model_family: "Statistical", complexity_rank: 2, mae: 429, mase: 0.6, mape: 1.7, improvement_vs_best_baseline_pct: 14.2, origins_evaluated: 11, selected: true },
        { model_name: "RidgeLagML", role: "candidate", model_family: "Machine Learning", complexity_rank: 4, mae: 440, mase: 0.62, mape: 1.8, improvement_vs_best_baseline_pct: 12.0, origins_evaluated: 11, selected: false },
      ],
      compute_ms: 142.5,
      cache_hit: false,
      history: [{ year: 2024, value: 31120.8, used_in_fit: true, is_provisional: false }],
      forecast: [{ year: 2025, point: 31800, lo_80: 31000, hi_80: 32600, lo_95: 30500, hi_95: 33100, was_clipped: false }],
      explanation: "Across 11 origins, AutoETS beat Drift.",
      disclaimer: "Exploratory only.",
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        year_min: 2000,
        year_max: 2025,
        includes_provisional_year: true,
        provisional_year: 2025,
      },
      units: { total_generation: "TWh" },
    });

    render(<ForecastLabView filters={FILTERS} />);
    await waitFor(() => expect(screen.getByText(/Selected model: AutoETS/i)).toBeInTheDocument());
    expect(screen.getAllByText(/Exploratory trend projection/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/not modelled/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/2025 held out/i)).toBeInTheDocument();
    expect(screen.getByText(/Projected values/i)).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Family" })).toBeInTheDocument();
    expect(screen.getByText("Machine Learning")).toBeInTheDocument();
    expect(screen.getByText(/Model Research & Architecture Guide/i)).toBeInTheDocument();
    expect(screen.getByText(/143 ms/i)).toBeInTheDocument();
  });

  it("renders insufficient_evidence state with baselines and no projection table", async () => {
    api.postForecast.mockResolvedValue({
      status: "insufficient_evidence",
      label: "Exploratory trend projection",
      area: "World",
      area_type: "Region",
      target: "total_generation",
      source_row: "Total generation",
      metric_unit: "TWh",
      engine_used: "statsmodels",
      interval_method: "No forecast generated",
      fitted_window_start: 2000,
      fitted_window_end: 2024,
      observations_used: 25,
      series_break_detected: false,
      include_provisional_2025: false,
      requested_horizon: 5,
      backtest_horizon: 5,
      origins_evaluated: 11,
      min_train_window: 10,
      selected_model: null,
      best_baseline_model: "Naive",
      selection_margin_pct: 10,
      selection_reason: "No candidate beat Naive by 10%.",
      clipping_applied: false,
      clipped_points_count: 0,
      baselines: [
        { model_name: "Naive", role: "baseline", complexity_rank: 0, mae: 100, mase: 1.0, mape: 2.0, origins_evaluated: 11, selected: false },
      ],
      candidates: [
        { model_name: "Theta", role: "candidate", complexity_rank: 1, mae: 99, mase: 0.99, mape: 1.9, improvement_vs_best_baseline_pct: 1.0, origins_evaluated: 11, selected: false },
      ],
      history: [{ year: 2024, value: 100, used_in_fit: true, is_provisional: false }],
      forecast: [],
      explanation: "Simpler baselines outperformed candidates.",
      disclaimer: "Exploratory only.",
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        year_min: 2000,
        year_max: 2024,
        includes_provisional_year: false,
        provisional_year: 2025,
      },
      units: { total_generation: "TWh" },
    });

    render(<ForecastLabView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getByText(/Insufficient evidence for a useful forecast/i)).toBeInTheDocument()
    );
    expect(screen.queryByText(/Projected values/i)).not.toBeInTheDocument();
    expect(screen.getAllByText("Naive").length).toBeGreaterThanOrEqual(1);
  });

  it("renders structured refusal errors cleanly", async () => {
    api.postForecast.mockRejectedValue(
      new api.ApiClientError({
        status: 400,
        errorCode: "zero_heavy_series",
        message: "Series is zero-heavy.",
      })
    );

    render(<ForecastLabView filters={FILTERS} />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("zero_heavy_series"));
  });
});
