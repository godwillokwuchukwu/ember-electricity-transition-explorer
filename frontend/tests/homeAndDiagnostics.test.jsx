import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../src/api/client", () => ({
  fetchOverview: vi.fn(),
  fetchCapacity: vi.fn(),
  fetchMetadata: vi.fn(),
  fetchDatabaseStatus: vi.fn(),
  fetchDataQuality: vi.fn(),
  fetchIssueDetail: vi.fn(),
  fetchSyncStatus: vi.fn(),
  postSyncRefresh: vi.fn(),
  getExtractDownloadUrl: vi.fn(() => "/api/data-quality/extract?area_scope=countries&year=2024"),
}));

import * as api from "../src/api/client";
import ChartExplainer from "../src/components/ChartExplainer";
import ElectricityFlow3D from "../src/components/ElectricityFlow3D";
import HeroTurbine3D from "../src/components/HeroTurbine3D";
import AboutEmberView from "../src/views/AboutEmberView";
import DataQualityView from "../src/views/DataQualityView";
import HomeView from "../src/views/HomeView";

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchCapacity.mockResolvedValue({
    snapshot_by_fuel: [
      { source: "Solar", generation_twh: 2874.746, capacity_gw: 2391.47 },
      { source: "Wind", generation_twh: 2702.786, capacity_gw: 1291.23 },
    ],
  });
  api.fetchMetadata.mockResolvedValue({
    year_range: { min: 1985, max: 2025 },
    area_counts: { total: 224, countries: 209, regions: 15 },
    provisional_year: 2025,
    latest_reported_year: 2024,
  });
  api.fetchDatabaseStatus.mockResolvedValue({
    engine: "sqlite",
    db_file: "ember_electricity.db",
    db_exists: true,
    db_size_bytes: 28000000,
    electricity_records_count: 104169,
    saved_forecast_runs: 2,
    saved_ask_queries: 3,
    saved_sync_events: 1,
    recent_forecasts: [],
    recent_asks: [],
    recent_syncs: [],
  });
  api.fetchDataQuality.mockResolvedValue({
    validation: {
      coverage: {
        row_count: 104169,
        area_count: 224,
        country_count: 209,
        year_min: 1985,
        year_max: 2025,
      },
      issues_register: Array.from({ length: 20 }, (_, i) => ({ number: i + 1 })),
    },
  });
  api.fetchSyncStatus.mockResolvedValue({
    configured: true,
    auto_sync_enabled: true,
    interval_hours: 24,
    api_base_url: "https://api.ember-energy.org/v1",
    status: "up_to_date",
    using_synced_dataset: false,
    active_csv_name: "release_generation_yearly_global.csv",
    local_year_min: 1985,
    local_year_max: 2025,
    api_latest_year: 2025,
    api_available_years: [2024, 2025],
    synced_years: [],
    rows_added: 0,
    rows_updated: 0,
    last_checked_utc: "2026-12-22T12:00:00+00:00",
    last_synced_utc: null,
    last_error: null,
  });
  api.postSyncRefresh.mockResolvedValue({
    configured: true,
    auto_sync_enabled: true,
    interval_hours: 24,
    api_base_url: "https://api.ember-energy.org/v1",
    status: "synced",
    using_synced_dataset: true,
    active_csv_name: "ember_synced_global.csv",
    local_year_min: 1985,
    local_year_max: 2026,
    api_latest_year: 2026,
    api_available_years: [2024, 2025, 2026],
    synced_years: [2026],
    rows_added: 1811,
    rows_updated: 0,
    last_checked_utc: "2026-12-22T12:05:00+00:00",
    last_synced_utc: "2026-12-22T12:05:00+00:00",
    last_error: null,
  });
});

describe("Home landing page, ChartExplainer & 20-problem diagnostic lab", () => {
  it("ChartExplainer renders all four analyst storytelling blocks", () => {
    render(
      <ChartExplainer
        measures="Measures TWh."
        solves="Prevents double counting."
        shows="Solar grew."
        watchOuts="2025 is provisional."
      />
    );
    expect(screen.getByText(/What this chart measures/i)).toBeInTheDocument();
    expect(screen.getByText(/Problem \/ question solved/i)).toBeInTheDocument();
    expect(screen.getByText(/What the current data shows/i)).toBeInTheDocument();
    expect(screen.getByText(/How to read it safely/i)).toBeInTheDocument();
    expect(screen.getByText("Prevents double counting.")).toBeInTheDocument();
  });

  it("ElectricityFlow3D falls back gracefully without WebGL and switches stages", async () => {
    const user = userEvent.setup();
    const onNavigate = vi.fn();
    render(
      <ElectricityFlow3D
        overview={{ kpis: { total_generation_twh: 31984.5, renewables_share_pct: 33.7 } }}
        onNavigate={onNavigate}
      />
    );
    await user.click(screen.getByRole("tab", { name: /3\. Trade & Demand/i }));
    expect(screen.getByText(/Demand equals Total generation \+ Net imports/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Open Geography/i }));
    expect(onNavigate).toHaveBeenCalledWith("geography");
  });

  it("HeroTurbine3D falls back gracefully without WebGL", () => {
    render(<HeroTurbine3D paused={false} />);
    expect(
      screen.getByRole("img", { name: /rotating wind turbine with glowing cyan hub ring/i })
    ).toBeInTheDocument();
  });

  it("HomeView renders clean full-viewport hero with 4 live bento cards and developer credit", async () => {
    const user = userEvent.setup();
    api.fetchOverview.mockResolvedValue({
      year: 2025,
      kpis: {
        total_generation_twh: 31984.5,
        total_generation_yoy_twh: 863.8,
        renewables_share_pct: 33.7,
        coal_share_pct: 33.1,
        solar_share_pct: 9.0,
        wind_share_pct: 8.5,
        clean_share_pct: 42.1,
        clean_share_yoy_pp: 1.5,
        fossil_share_pct: 57.9,
        emissions_intensity_gco2e_per_kwh: 459,
      },
      trend: [
        { year: 2000, total_generation_twh: 15000 },
        { year: 2015, total_generation_twh: 24000 },
        { year: 2025, total_generation_twh: 31984.5 },
      ],
      fixed_panel_summary: { country_count: 95 },
    });

    const onNavigate = vi.fn();
    render(<HomeView onNavigate={onNavigate} />);
    expect(screen.getByText(/Global Electricity\./i)).toBeInTheDocument();
    expect(document.querySelector(".hero-light-studio-bg")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText(/31,985 TWh/i).length).toBeGreaterThanOrEqual(1));

    // Removed CTA and bottom button strips + manual pause/slide controls
    for (const label of [
      /Explore Overview/i,
      /^About Ember$/i,
      /20-Problem Diagnosis/i,
      /Ask 20 Questions/i,
      /^104,169 Verified Rows$/i,
      /^20 Diagnostic Checks$/i,
      /^20 Transition Questions$/i,
      /^Forecast Lab$/i,
      /Pause 3D/i,
      /Slide 02/i,
    ]) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }

    // Removed World Generation Trend sparkline card
    expect(screen.queryByText(/World Generation Trend/i)).not.toBeInTheDocument();

    // 4 Pinterest-style live bento cards with real Ember API data
    await waitFor(() => expect(screen.getByText(/2,875 TWh/i)).toBeInTheDocument());
    expect(screen.getByText(/2,391 GW/i)).toBeInTheDocument();
    expect(screen.getByText(/2,703 TWh/i)).toBeInTheDocument();
    expect(screen.getByText(/1,291 GW/i)).toBeInTheDocument();
    expect(screen.getByText("224")).toBeInTheDocument();
    expect(screen.getByText("104,169")).toBeInTheDocument();

    // Clicking each bento card navigates to the right module
    await user.click(screen.getByRole("button", { name: /Overview.*31,985 TWh/i }));
    expect(onNavigate).toHaveBeenCalledWith("overview");
    await user.click(screen.getByRole("button", { name: /Solar.*2,875 TWh/i }));
    expect(onNavigate).toHaveBeenCalledWith("mix");
    await user.click(screen.getByRole("button", { name: /Wind.*2,703 TWh/i }));
    expect(onNavigate).toHaveBeenCalledWith("capacity");
    await user.click(screen.getByRole("button", { name: /Report.*104,169/i }));
    expect(onNavigate).toHaveBeenCalledWith("quality");

    // Attribution bar displayed cleanly at bottom
    expect(screen.getByText(/Godwill Okwuchukwu Tochukwu/i)).toBeInTheDocument();
    expect(screen.getByText(/Independent · CC BY 4\.0/i)).toBeInTheDocument();
  });

  it("HomeView auto-rotates HUD telemetry slides on interval", async () => {
    vi.useFakeTimers();
    try {
      api.fetchOverview.mockResolvedValue({
        year: 2025,
        kpis: {
          total_generation_twh: 31984.5,
          total_generation_yoy_twh: 863.8,
          renewables_share_pct: 33.7,
          coal_share_pct: 33.1,
          solar_share_pct: 9.0,
          wind_share_pct: 8.5,
          clean_share_pct: 42.1,
          clean_share_yoy_pp: 1.5,
          fossil_share_pct: 57.9,
          emissions_intensity_gco2e_per_kwh: 459,
        },
        fixed_panel_summary: { country_count: 95 },
      });

      render(<HomeView onNavigate={vi.fn()} />);
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(screen.getByText(/Clean Share · World 2025\*/i)).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByText(/Wind & Solar Combined/i)).toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.getByText(/Lifecycle Intensity/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("AboutEmberView renders Ember mission, editorial illustration, live KPIs, and pillars", async () => {
    api.fetchOverview.mockResolvedValue({
      year: 2025,
      kpis: {
        total_generation_twh: 31984.5,
        renewables_share_pct: 33.7,
        coal_share_pct: 33.1,
        solar_share_pct: 9.0,
        wind_share_pct: 8.5,
        clean_share_pct: 42.1,
        fossil_share_pct: 57.9,
        emissions_intensity_gco2e_per_kwh: 459,
      },
      fixed_panel_summary: { country_count: 95 },
    });

    render(<AboutEmberView onNavigate={vi.fn()} />);
    expect(screen.getByText(/About Ember & How They Operate/i)).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /editorial illustration/i })).toHaveAttribute(
      "src",
      "/images/ember-transition-hero.jpg"
    );
    await waitFor(() => expect(screen.getByText(/31,985 TWh/i)).toBeInTheDocument());
    expect(screen.getByText(/224 countries and regions/i)).toBeInTheDocument();
    expect(screen.getByText(/Grids, Batteries & Clean Flexibility/i)).toBeInTheDocument();
  });

  it("DataQualityView opens clickable full diagnosis panel for an issue", async () => {
    const user = userEvent.setup();
    api.fetchDataQuality.mockResolvedValue({
      validation: {
        provenance: {
          file_name: "release_generation_yearly_global.csv",
          size_bytes: 15570520,
          sha256: "e8410351",
          download_date: "2026-12-21",
          loaded_at_utc: "2026-12-22T00:00:00+00:00",
        },
        dataset_url: "https://ember-energy.org/data/yearly-electricity-data/",
        methodology_url: "https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf",
        license: "CC BY 4.0",
        disclaimer: "Questions to investigate.",
        all_reconciliations_passed: true,
        coverage: {
          row_count: 104169,
          column_count: 24,
          area_count: 224,
          country_count: 209,
          region_count: 15,
          source_count: 17,
          year_min: 1985,
          year_max: 2025,
          duplicate_key_row_count: 0,
          capacity_fp_noise_count: 5345,
          sources_per_year: { "2024": { Coal: 200 } },
          null_rates_by_column: { capacity_gw: 27.1 },
        },
        reconciliation_checks: [],
        non_negativity_checks: [],
        yoy_reconciliation: { comparable_count: 100396, mismatch_count: 0, max_abs_diff: 0, passed: true },
        issues_register: [
          {
            number: 1,
            issue_id: "latest_year_coverage",
            issue_type: "Limitation",
            severity: "high",
            title: "Incomplete 2025 coverage",
            description: "Only 95 countries.",
            row_count: 1811,
          },
          {
            number: 7,
            issue_id: "capacity_falling_generation_rising",
            issue_type: "Anomaly",
            severity: "medium",
            title: "Japan Bioenergy divergence",
            description: "Capacity fell while generation rose.",
            row_count: 23,
          },
        ],
      },
      source_dimension: [{ source: "Coal", row_type: "fuel", expected_is_aggregated: false }],
      kpi_row_mapping: [{ kpi: "Total generation", source_row: "Total generation", unit: "TWh" }],
      extract_transformations: ["Rounded capacity_gw."],
      coverage: { area_scope: "countries", area_count: 224, country_count: 209, year_min: 1985, year_max: 2025 },
      units: {},
    });

    api.fetchIssueDetail.mockImplementation(async (num) => ({
      issue: {
        number: num,
        issue_id: num === 7 ? "capacity_falling_generation_rising" : "latest_year_coverage",
        issue_type: num === 7 ? "Anomaly" : "Limitation",
        severity: "high",
        title: num === 7 ? "Japan Bioenergy divergence" : "Incomplete 2025 coverage",
      },
      what_happens: num === 7 ? "Japan Bioenergy cap fell to 0.17 GW." : "95 countries in 2025.",
      why_it_matters: "Affects interpretation.",
      solution_implemented: "Flagged cleanly in Capacity view.",
      methodology_context: "Ember methodology context.",
      chart: {
        title: `Diagnostic chart #${num}`,
        subtitle: "Evidence",
        chart_type: "bar",
        x_key: "label",
        unit: "TWh",
        series: [{ key: "v", label: "Value", color: "#1c5d63" }],
        data: [{ label: "A", v: 10 }],
        story: {
          measures: "Diagnostic metric.",
          solves: "Explains the anomaly.",
          shows: "Clear gap.",
          watch_outs: "Check source scope.",
        },
      },
      table_caption: `Evidence #${num}`,
      table_columns: [{ key: "area", label: "Area" }],
      table_rows: [{ area: num === 7 ? "Japan" : "Iraq" }],
      coverage: { area_scope: "single_area", area_count: 1 },
      units: {},
    }));

    const onDataSynced = vi.fn();
    render(<DataQualityView onDataSynced={onDataSynced} />);
    await waitFor(() => expect(screen.getByText(/95 countries in 2025\./i)).toBeInTheDocument());
    expect(screen.getByText(/Live Ember API Sync/i)).toBeInTheDocument();
    expect(screen.getByText(/Up to date/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Sync with Ember API Now/i }));
    await waitFor(() => expect(api.postSyncRefresh).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onDataSynced).toHaveBeenCalledTimes(1));
    expect(screen.getByText(/\+1811 added/i)).toBeInTheDocument();
    await user.click(screen.getByText("Japan Bioenergy divergence"));
    await waitFor(() =>
      expect(screen.getByText(/Japan Bioenergy cap fell to 0\.17 GW\./i)).toBeInTheDocument()
    );
    expect(screen.getByText("Japan")).toBeInTheDocument();
  });
});
