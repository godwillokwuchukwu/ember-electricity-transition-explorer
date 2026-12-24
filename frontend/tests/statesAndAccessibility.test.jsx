import React from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import AccessibleDataTable from "../src/components/AccessibleDataTable";
import CoverageBanner from "../src/components/CoverageBanner";
import Layout from "../src/components/Layout";
import { EmptyState, ErrorState, LoadingState } from "../src/components/StateBlocks";

describe("States and accessibility primitives", () => {
  it("renders accessible loading, empty, and error states with retry", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();

    const { rerender } = render(<LoadingState message="Fetching metrics" />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Fetching metrics")).toBeInTheDocument();

    rerender(<EmptyState title="No rows matched" message="Change filters." />);
    expect(screen.getByText("No rows matched")).toBeInTheDocument();

    rerender(
      <ErrorState
        error={{ errorCode: "unknown_source", message: "Bad source", allowedValues: ["Coal"] }}
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("unknown_source");
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders provisional 2025, pre-2000, and differing-last-years warnings", () => {
    render(
      <CoverageBanner
        label="World (2025)"
        coverage={{
          area_scope: "countries",
          area_count: 95,
          country_count: 95,
          year_min: 1995,
          year_max: 2025,
          includes_provisional_year: true,
          provisional_year: 2025,
          provisional_banner: "2025 is provisional and incomplete.",
          pre_2000_warning: "Pre-2000 coverage is thin.",
          fixed_panel_applied: true,
          fixed_panel_country_count: 95,
          differing_last_years_warning: "Areas end in different years.",
        }}
      />
    );
    expect(screen.getByText(/2025 is provisional and incomplete/i)).toBeInTheDocument();
    expect(screen.getByText(/Pre-2000 coverage is thin/i)).toBeInTheDocument();
    expect(screen.getByText(/Areas end in different years/i)).toBeInTheDocument();
    expect(screen.getByText(/Fixed panel \(95 shared areas\)/i)).toBeInTheDocument();
  });

  it("renders AccessibleDataTable with em dash for nulls and toggles expansion", async () => {
    const user = userEvent.setup();
    render(
      <AccessibleDataTable
        caption="Sample table"
        columns={[
          { key: "year", label: "Year" },
          { key: "val", label: "Value", format: "number", decimals: 1, align: "right" },
        ]}
        rows={[
          { year: 2024, val: 12.3 },
          { year: 2025, val: null },
        ]}
      />
    );

    const toggle = screen.getByRole("button", { name: /show data table/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("12.3")).toBeInTheDocument();
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("supports keyboard navigation across Layout tabs and marks aria-current", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { rerender } = render(
      <Layout activeView="overview" onSelectView={onSelect} metadata={null}>
        <div>Body</div>
      </Layout>
    );

    expect(
      screen.getByRole("button", { name: /Ember Electricity Transition Explorer/i })
    ).toBeInTheDocument();

    const overviewBtn = screen.getByRole("button", { name: "Overview" });
    expect(overviewBtn).toHaveAttribute("aria-current", "page");

    const qualityBtn = screen.getByRole("button", { name: "Data Quality" });
    qualityBtn.focus();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith("quality");

    rerender(
      <Layout activeView="home" onSelectView={onSelect} metadata={null}>
        <div>Home body</div>
      </Layout>
    );
    expect(
      screen.getByRole("button", { name: /Ember Electricity Transition Explorer/i })
    ).toBeInTheDocument();
  });
});
