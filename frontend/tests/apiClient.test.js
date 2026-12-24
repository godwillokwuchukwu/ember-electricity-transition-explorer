import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { ApiClientError, buildQueryString, clearApiCache, fetchOverview } from "../src/api/client";
import { formatNumber, formatSigned } from "../src/api/formatters";

beforeEach(() => {
  clearApiCache();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("API client & formatters", () => {
  it("serializes query params cleanly and omits null/empty values", () => {
    const qs = buildQueryString({
      area: "World",
      year: 2025,
      empty: "",
      missing: null,
      undef: undefined,
      areas: ["China", "India"],
    });
    expect(qs).toBe("?area=World&year=2025&areas=China%2CIndia");
  });

  it("renders null/undefined numbers as em dash, never zero", () => {
    expect(formatNumber(null)).toBe("—");
    expect(formatNumber(undefined)).toBe("—");
    expect(formatNumber(Number.NaN)).toBe("—");
    expect(formatNumber(0, 1)).toBe("0.0");
    expect(formatSigned(null)).toBe("—");
    expect(formatSigned(12.3, 1)).toBe("+12.3");
    expect(formatSigned(-4.5, 1)).toBe("−4.5");
  });

  it("maps structured 400 error responses to ApiClientError", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        error_code: "unknown_area",
        message: "Unknown area 'Atlantis'.",
        allowed_values: ["World", "China"],
      }),
    });

    await expect(fetchOverview({ area: "Atlantis" })).rejects.toThrow(ApiClientError);
    try {
      await fetchOverview({ area: "Atlantis" });
    } catch (err) {
      expect(err.status).toBe(400);
      expect(err.errorCode).toBe("unknown_area");
      expect(err.allowedValues).toEqual(["World", "China"]);
    }
  });

  it("rejects responses missing required fields", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ area: "World" }),
    });

    await expect(fetchOverview({ area: "World" })).rejects.toMatchObject({
      errorCode: "invalid_response_shape",
    });
  });
});
