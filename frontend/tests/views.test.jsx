import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../src/api/client", () => ({
  fetchOverview: vi.fn(),
  fetchTimeseries: vi.fn(),
  fetchRankings: vi.fn(),
  fetchCapacity: vi.fn(),
  fetchDataQuality: vi.fn(),
  fetchDatabaseStatus: vi.fn().mockResolvedValue({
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
  }),
  fetchSyncStatus: vi.fn().mockResolvedValue({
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
    last_checked_utc: null,
    last_synced_utc: null,
    last_error: null,
  }),
  postSyncRefresh: vi.fn(),
  fetchIssueDetail: vi.fn().mockResolvedValue({
    issue: { number: 1, issue_id: "i1", issue_type: "Limitation", severity: "high", title: "Mock" },
    what_happens: "Mock",
    why_it_matters: "Mock",
    solution_implemented: "Mock",
    methodology_context: "Mock",
    chart: {
      title: "Mock",
      subtitle: "Mock",
      chart_type: "bar",
      x_key: "x",
      unit: "TWh",
      series: [],
      data: [],
      story: { measures: "m", solves: "s", shows: "sh", watch_outs: "w" },
    },
    table_caption: "Mock",
    table_columns: [],
    table_rows: [],
    coverage: { area_scope: "single_area", area_count: 1 },
    units: {},
  }),
  getExtractDownloadUrl: vi.fn(() => "/api/data-quality/extract?area_scope=countries&year=2024"),
}));

import * as api from "../src/api/client";
import CapacityView from "../src/views/CapacityView";
import DataQualityView from "../src/views/DataQualityView";
import GeographyView from "../src/views/GeographyView";
import MixExplorerView from "../src/views/MixExplorerView";
import OverviewView from "../src/views/OverviewView";

const FILTERS = {
  countries: [
    { area: "Japan", area_type: "Country or economy", iso3_code: "JPN", first_year: 2000, last_year: 2025 },
  ],
  regions: [
    { area: "World", area_type: "Region", iso3_code: null, first_year: 2000, last_year: 2025 },
  ],
  years: [2000, 2014, 2024, 2025],
  sources: [
    { source: "Total generation", row_type: "total" },
    { source: "Demand", row_type: "demand" },
  ],
  continents: ["Asia"],
  ember_regions: ["Asia"],
  membership_flags: [{ key: "g20_member", label: "G20 member (current membership)" }],
  latest_reported_year: 2024,
  provisional_year: 2025,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Core views", () => {
  it("OverviewView renders KPI definitions and provisional banner", async () => {
    api.fetchOverview.mockResolvedValue({
      area: "World",
      area_type: "Region",
      year: 2025,
      compare_year: 2024,
      last_observation_year: 2025,
      is_tiny_system: false,
      kpis: {
        total_generation_twh: 31984.5,
        total_generation_yoy_twh: 863.8,
        clean_share_pct: 42.1,
        clean_share_yoy_pp: 1.5,
        renewables_share_pct: 33.7,
        renewables_share_yoy_pp: 1.9,
        fossil_share_pct: 57.9,
        fossil_share_yoy_pp: -1.5,
        solar_share_pct: 9.0,
        wind_share_pct: 8.5,
        coal_share_pct: 33.1,
        emissions_mtco2e: 14680.0,
        emissions_yoy_mtco2e: -22.0,
        emissions_intensity_gco2e_per_kwh: 459,
        net_imports_twh: 0,
        demand_twh: 31984.5,
        definitions: {
          clean_share: "Clean = Renewables + Nuclear (includes Bioenergy).",
          renewables_share: "Renewables = Hydro + Wind + Solar + Bioenergy + Other renewables.",
          fossil_share: "Fossil = Coal + Gas + Other fossil.",
          emissions: "Modelled lifecycle estimates.",
          intensity: "Total emissions / total generation.",
        },
      },
      trend: [{ year: 2024, total_generation_twh: 31120.8, clean_share_pct: 40.6 }],
      annotations: [{ id: "a1", title: "Solar & wind", text: "Added 866 TWh.", year: 2025 }],
      fixed_panel_summary: {
        start_year: 2024,
        end_year: 2025,
        source: "Total generation",
        country_count: 95,
        start_generation_twh: 29900,
        end_generation_twh: 30797,
        generation_change_twh: 897,
        emissions_change_mtco2e: -10,
        start_intensity_gco2e_per_kwh: 470,
        end_intensity_gco2e_per_kwh: 458,
      },
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        year_min: 2000,
        year_max: 2025,
        selected_year: 2025,
        includes_provisional_year: true,
        provisional_year: 2025,
        provisional_banner: "2025 is provisional and incomplete.",
      },
      units: { generation: "TWh" },
    });

    const user = userEvent.setup();
    render(<OverviewView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getAllByText(/31,984\.5/).length).toBeGreaterThanOrEqual(1)
    );
    expect(screen.getByText(/95 shared countries/i)).toBeInTheDocument();

    // Primary KPIs flip on click to reveal formula & explanation
    const cleanFlipBtn = screen.getByRole("button", { name: /^Clean share:/i });
    expect(cleanFlipBtn).toHaveAttribute("aria-pressed", "false");
    await user.click(cleanFlipBtn);
    expect(cleanFlipBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByText(/Clean = Renewables \+ Nuclear/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/never summed across overlapping rows/i)).toBeInTheDocument();
    await user.click(cleanFlipBtn);
    expect(cleanFlipBtn).toHaveAttribute("aria-pressed", "false");

    // Note button starts collapsed and reveals the provisional coverage notice when clicked
    const noteBtn = screen.getByRole("button", { name: /^Note$/i });
    expect(noteBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/2025 is provisional and incomplete/i)).not.toBeInTheDocument();

    await user.click(noteBtn);
    expect(noteBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText(/2025 is provisional and incomplete/i).length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("button", { name: /^Close$/i }));
    expect(noteBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/2025 is provisional and incomplete/i)).not.toBeInTheDocument();

    // Filters dropdown starts collapsed, opens on click, and closes on Done
    const filtersBtn = screen.getByRole("button", { name: /Filters/i });
    expect(filtersBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: /Overview filters/i })).not.toBeInTheDocument();

    await user.click(filtersBtn);
    expect(filtersBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: /Overview filters/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Year/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Compare with/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Include fixed-panel country summary/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Done$/i }));
    expect(filtersBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("region", { name: /Overview filters/i })).not.toBeInTheDocument();
  });

  it("MixExplorerView displays stackability label and switches hierarchy modes", async () => {
    const user = userEvent.setup();
    api.fetchTimeseries.mockResolvedValue({
      mode: "mix_fuels",
      stackable: true,
      level_label: "Mutually exclusive fuels (9 fuels = Total generation)",
      metric: "generation_twh",
      areas: ["World"],
      sources: ["Coal", "Solar"],
      points: [{ year: 2024, Coal: 10000, Solar: 2200 }],
      series_metadata: [],
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        year_min: 2024,
        year_max: 2024,
        includes_provisional_year: false,
        provisional_year: 2025,
      },
      units: { generation_twh: "TWh" },
      notes: [],
    });

    render(<MixExplorerView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getByText(/Stackable \(non-overlapping\)/i)).toBeInTheDocument()
    );
    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.selectOptions(screen.getByLabelText(/hierarchy level/i), "mix_fossil_clean");
    await waitFor(() =>
      expect(api.fetchTimeseries).toHaveBeenCalledWith(
        expect.objectContaining({ mode: "mix_fossil_clean" }),
        expect.anything()
      )
    );
  });

  it("GeographyView separates countries vs regions and toggles tiny systems", async () => {
    const user = userEvent.setup();
    api.fetchRankings.mockImplementation(async (params) => ({
      area_scope: params.area_scope,
      year: 2024,
      source: params.source,
      metric: params.metric,
      sort_order: "desc",
      fixed_panel_applied: false,
      include_tiny_systems: params.include_tiny_systems,
      excluded_tiny_systems_count: params.include_tiny_systems ? 0 : 12,
      group_summary:
        params.area_scope === "countries"
          ? {
              country_count: 1,
              total_generation_twh: 1000,
              total_emissions_mtco2e: 450,
              group_intensity_gco2e_per_kwh: 450,
            }
          : null,
      items: [
        {
          rank: 1,
          area: params.area_scope === "countries" ? "Japan" : "World",
          area_type: params.area_scope === "countries" ? "Country or economy" : "Region",
          iso3_code: params.area_scope === "countries" ? "JPN" : null,
          last_observation_year: 2025,
          value: 1000,
          generation_twh: 1000,
          emissions_intensity_gco2e_per_kwh: 450,
          is_tiny_system: false,
        },
      ],
      pagination: { total_count: 1, limit: 25, offset: 0, returned_count: 1 },
      coverage: {
        area_scope: params.area_scope,
        area_count: 1,
        country_count: params.area_scope === "countries" ? 1 : 0,
        selected_year: 2024,
        includes_provisional_year: false,
        provisional_year: 2025,
      },
      units: { generation_twh: "TWh" },
      notes: [],
    }));

    api.fetchOverview.mockImplementation(async (params) => ({
      area: params.area,
      year: params.year,
      compare_year: params.year - 1,
      fixed_panel_applied: true,
      kpis: {
        total_generation_twh: 1000,
        total_generation_yoy_twh: 25,
        clean_share_pct: 36.2,
        renewables_share_pct: 25.1,
        fossil_share_pct: 63.8,
        solar_share_pct: 10.5,
        wind_share_pct: 1.2,
        coal_share_pct: 30.1,
        emissions_mtco2e: 450,
        emissions_intensity_gco2e_per_kwh: 450,
        net_imports_twh: 0,
        demand_twh: 1000,
      },
      trend: [],
      annotations: [{ title: "Grid mix", detail: "Illustrative test annotation." }],
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        country_count: 1,
        selected_year: params.year,
        includes_provisional_year: false,
        provisional_year: 2025,
        year_min: 2000,
        year_max: 2025,
      },
      units: {},
    }));

    render(<GeographyView filters={FILTERS} />);
    await waitFor(() => expect(screen.getAllByText("Japan").length).toBeGreaterThan(0));
    expect(screen.getByLabelText(/search country or region on map/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(api.fetchOverview).toHaveBeenCalledWith(
        expect.objectContaining({ area: "Japan" }),
        expect.anything()
      )
    );

    await user.click(screen.getByRole("button", { name: /Filters/i }));
    await user.click(screen.getByLabelText(/include tiny systems/i));
    await waitFor(() =>
      expect(api.fetchRankings).toHaveBeenCalledWith(
        expect.objectContaining({ include_tiny_systems: true }),
        expect.anything()
      )
    );

    await user.click(screen.getByRole("button", { name: /regions & groups/i }));
    await waitFor(() =>
      expect(screen.getAllByText(/No group total shown/i).length).toBeGreaterThan(0)
    );
    await waitFor(() =>
      expect(api.fetchRankings).toHaveBeenCalledWith(
        expect.objectContaining({ area_scope: "countries", limit: 250 }),
        expect.anything()
      )
    );
    await user.click(screen.getByRole("button", { name: /^Africa$/i }));
    await waitFor(() =>
      expect(api.fetchRankings).toHaveBeenCalledWith(
        expect.objectContaining({ area_scope: "countries", ember_region: "Africa" }),
        expect.anything()
      )
    );
  });

  it("CapacityView shows rough annual utilisation proxy disclaimer and flags >100%", async () => {
    api.fetchCapacity.mockResolvedValue({
      area: "Japan",
      area_type: "Country or economy",
      year_min: 2000,
      year_max: 2025,
      selected_year: 2014,
      sources: ["Bioenergy"],
      series: [],
      snapshot_by_fuel: [
        {
          year: 2014,
          source: "Bioenergy",
          row_type: "fuel",
          capacity_gw: 0.17,
          generation_twh: 23.628,
          utilisation_proxy_derived: 15.866,
          flag_impossible_cf: true,
          flag_gen_with_zero_cap: false,
          warning_message: "Exceeds annual maximum.",
        },
      ],
      missingness_summary: {
        missing_pct_pre_2000: 100,
        missing_pct_2000_2024: 5.2,
        missing_pct_2025: 12.0,
      },
      anomaly_counts: { impossible_cf_rows: 1, gen_with_zero_cap_rows: 0 },
      methodology_caveats: ["Not a verified capacity factor."],
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        selected_year: 2014,
        includes_provisional_year: false,
        provisional_year: 2025,
      },
      units: { capacity_gw: "GW", generation_twh: "TWh" },
    });

    const user = userEvent.setup();
    render(<CapacityView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getAllByText(/>100% proxy/i).length).toBeGreaterThanOrEqual(1)
    );
    expect(
      screen.getAllByText(/rough annual utilisation proxy/i).length
    ).toBeGreaterThanOrEqual(1);
    await user.click(screen.getByRole("button", { name: /Filters/i }));
    expect(screen.getByRole("region", { name: /Capacity filters/i })).toBeInTheDocument();
  });

  it("DataQualityView renders provenance, filters issues register, and documents extract", async () => {
    const user = userEvent.setup();
    api.fetchDataQuality.mockResolvedValue({
      validation: {
        provenance: {
          file_name: "release_generation_yearly_global.csv",
          size_bytes: 15570520,
          sha256: "e841035185215b4c",
          download_date: "2026-12-21",
          loaded_at_utc: "2026-12-22T00:00:00+00:00",
        },
        dataset_url: "https://ember-energy.org/data/yearly-electricity-data/",
        methodology_url: "https://files.ember-energy.org/public-downloads/ember_electricity_data_methodology.pdf",
        license: "CC BY 4.0",
        disclaimer: "Questions to investigate, not proof of an Ember error.",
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
        yoy_reconciliation: {
          comparable_count: 100396,
          mismatch_count: 0,
          max_abs_diff: 0,
          passed: true,
        },
        issues_register: [
          {
            number: 6,
            issue_id: "impossible_capacity_factor",
            issue_type: "Anomaly",
            severity: "high",
            title: "Impossible CF",
            description: "CF > 100%",
            row_count: 1025,
            metrics: {},
            examples: [],
          },
          {
            number: 16,
            issue_id: "misleading_is_aggregated_flag",
            issue_type: "User trap",
            severity: "high",
            title: "Net imports flag trap",
            description: "Marked FALSE",
            row_count: 5582,
            metrics: {},
            examples: [],
          },
        ],
      },
      source_dimension: [
        { source: "Coal", row_type: "fuel", expected_is_aggregated: false },
        { source: "Net imports", row_type: "trade", expected_is_aggregated: false },
      ],
      kpi_row_mapping: [
        { kpi: "Total generation", source_row: "Total generation", unit: "TWh" },
      ],
      extract_transformations: ["Rounded capacity_gw to 2 decimals."],
      coverage: {
        area_scope: "countries",
        area_count: 224,
        country_count: 209,
        year_min: 1985,
        year_max: 2025,
      },
      units: {},
    });

    render(<DataQualityView />);
    await waitFor(() => expect(screen.getByText(/Impossible CF/i)).toBeInTheDocument());
    expect(screen.getByText(/Rounded capacity_gw to 2 decimals/i)).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText(/filter by type/i), "User trap");
    expect(screen.queryByText(/Impossible CF/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Net imports flag trap/i)).toBeInTheDocument();
  });
});
