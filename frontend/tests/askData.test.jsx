import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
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
  fetchAskPresets: vi.fn(),
  postAskData: vi.fn(),
}));

import * as api from "../src/api/client";
import AskDataView from "../src/views/AskDataView";

const FILTERS = {
  countries: [{ area: "Germany", area_type: "Country or economy", first_year: 1989, last_year: 2025 }],
  regions: [{ area: "World", area_type: "Region", first_year: 2000, last_year: 2025 }],
  years: [2000, 2015, 2024, 2025],
  sources: [{ source: "Coal" }, { source: "Solar" }],
  provisional_year: 2025,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchAskPresets.mockResolvedValue([
    {
      id: "world_largest_growth",
      category: "quick",
      label: "Which source grew the most in World (2015→2025)?",
      question_type: "largest_source_change",
      defaults: { area: "World", start_year: 2015, end_year: 2025 },
    },
    {
      id: "q01_clean_vs_demand",
      number: 1,
      category: "deep_dive_20",
      group: "Transition & Mix",
      answerability: "answered",
      label: "Is clean generation growth keeping pace with demand?",
      guidance: "Compare absolute clean-generation gains with demand growth.",
      question_type: "clean_vs_demand_growth",
      defaults: { area: "World", start_year: 2015, end_year: 2024 },
    },
    {
      id: "q15_transition_inequality",
      number: 15,
      category: "deep_dive_20",
      group: "Data & Scope",
      answerability: "external_data_required",
      label: "How unequal is the transition across geographies?",
      guidance: "Population data is not present in this file.",
      question_type: "transition_inequality_per_capita",
      defaults: { end_year: 2024 },
    },
  ]);
});

describe("AskDataView", () => {
  it("renders answered result with calculation, rows used, and supporting rows", async () => {
    api.postAskData.mockResolvedValue({
      status: "answered",
      question_type: "largest_source_change",
      question_label: "Largest generation change by fuel",
      answer_text: "In World (2015→2025), Solar had the largest increase.",
      calculation: "change_twh = generation_twh(end_year) − generation_twh(start_year)",
      comparison_years: { start_year: 2015, end_year: 2025 },
      geography: { area: "World", area_scope: "single_area" },
      rows_used: { role: "fuel", sources: ["Solar", "Coal"], row_count: 18, area_scope: "single_area" },
      fixed_panel_used: false,
      supporting_rows: [{ source: "Solar", start_twh: 256, end_twh: 2800, change_twh: 2544 }],
      caveats: ["Descriptive change only."],
      coverage: {
        area_scope: "single_area",
        area_count: 1,
        year_min: 2015,
        year_max: 2025,
        includes_provisional_year: true,
        provisional_year: 2025,
      },
      units: { generation: "TWh" },
    });

    render(<AskDataView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getByText(/Solar had the largest increase/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/change_twh = generation_twh/i)).toBeInTheDocument();
    expect(screen.getByText("fuel")).toBeInTheDocument();
    expect(screen.getByText(/Supporting rows/i)).toBeInTheDocument();
  });

  it("renders unanswerable refusal card when clicking refusal demo button", async () => {
    const user = userEvent.setup();
    api.postAskData
      .mockResolvedValueOnce({
        status: "answered",
        question_type: "largest_source_change",
        question_label: "Largest generation change by fuel",
        answer_text: "Initial answer.",
        calculation: "calc",
        comparison_years: { start_year: 2015, end_year: 2025 },
        geography: { area: "World" },
        rows_used: { role: "fuel", sources: ["Coal"], row_count: 2, area_scope: "single_area" },
        supporting_rows: [],
        caveats: [],
        coverage: { area_scope: "single_area", area_count: 1, provisional_year: 2025 },
        units: {},
      })
      .mockResolvedValueOnce({
        status: "unanswerable",
        question_type: "free_text",
        question_label: "Question outside dataset scope",
        answer_text: "This question can't be answered from this dataset.",
        calculation: "No calculation performed.",
        comparison_years: { start_year: 2015, end_year: 2025 },
        geography: { area: "World" },
        rows_used: { role: "none", sources: [], row_count: 0, area_scope: "none" },
        missing_data_note: "Contains no causal evidence or policy drivers.",
        supporting_rows: [],
        caveats: [],
        coverage: { area_scope: "single_area", area_count: 0, provisional_year: 2025 },
        units: {},
      });

    render(<AskDataView filters={FILTERS} />);
    await waitFor(() => expect(screen.getByText("Initial answer.")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /Test refusal/i }));
    await waitFor(() =>
      expect(screen.getByText(/This question can't be answered from this dataset/i)).toBeInTheDocument()
    );
    expect(screen.getByText(/Contains no causal evidence/i)).toBeInTheDocument();
  });

  it("renders structured 400 API error cleanly", async () => {
    api.postAskData.mockRejectedValue(
      new api.ApiClientError({
        status: 400,
        errorCode: "invalid_year_range",
        message: "start_year cannot exceed end_year.",
      })
    );

    render(<AskDataView filters={FILTERS} />);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("invalid_year_range")
    );
  });

  it("filters and runs questions from the 20-question deck including external-data refusal", async () => {
    const user = userEvent.setup();
    api.postAskData
      .mockResolvedValueOnce({
        status: "answered",
        question_type: "largest_source_change",
        question_label: "Initial",
        answer_text: "Initial ready.",
        calculation: "calc",
        comparison_years: { start_year: 2015, end_year: 2025 },
        geography: { area: "World" },
        rows_used: { role: "fuel", sources: ["Solar"], row_count: 2, area_scope: "single_area" },
        supporting_rows: [],
        caveats: [],
        coverage: { area_scope: "single_area", area_count: 1, provisional_year: 2025 },
        units: {},
      })
      .mockResolvedValueOnce({
        status: "answered",
        question_type: "clean_vs_demand_growth",
        question_label: "Clean vs demand",
        answer_text: "Clean growth lagged demand.",
        calculation: "dc vs dd",
        comparison_years: { start_year: 2015, end_year: 2024 },
        geography: { area: "World" },
        rows_used: { role: "subtotal+demand", sources: ["Clean", "Demand"], row_count: 20, area_scope: "single_area" },
        supporting_rows: [],
        caveats: ["Clean includes Bioenergy."],
        coverage: { area_scope: "single_area", area_count: 1, provisional_year: 2025 },
        units: {},
      })
      .mockResolvedValueOnce({
        status: "unanswerable",
        question_type: "transition_inequality_per_capita",
        question_label: "Transition inequality",
        answer_text: "Population data is absent.",
        calculation: "none",
        comparison_years: { start_year: null, end_year: 2024 },
        geography: { area: null, area_scope: "regions" },
        rows_used: { role: "subtotal+demand", sources: ["Clean", "Demand"], row_count: 5, area_scope: "regions" },
        missing_data_note: "Join World Bank WDI population data.",
        supporting_rows: [],
        caveats: [],
        coverage: { area_scope: "regions", area_count: 5, provisional_year: 2025 },
        units: {},
      });

    render(<AskDataView filters={FILTERS} />);
    await waitFor(() => expect(screen.getByText("Initial ready.")).toBeInTheDocument());
    expect(screen.getByText(/20 Energy Transition Research Questions/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Q1.*Is clean generation growth/i }));
    await waitFor(() => expect(screen.getByText(/Clean growth lagged demand/i)).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: /Data & Scope \(1\)/i }));
    expect(screen.queryByRole("button", { name: /Q1.*Is clean generation growth/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Q15.*How unequal is the transition/i }));
    await waitFor(() =>
      expect(screen.getByText(/Join World Bank WDI population data/i)).toBeInTheDocument()
    );
  });
});
