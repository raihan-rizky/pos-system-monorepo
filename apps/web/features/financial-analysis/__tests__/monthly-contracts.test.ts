import { describe, expect, it } from "vitest";
import { getMonthlyAnalysisRanges, parseGroundedFinding } from "../monthly-contracts";

describe("monthly financial analysis periods", () => {
  it("starts the new month at midnight in Jakarta", () => {
    expect(getMonthlyAnalysisRanges(new Date("2026-11-30T17:00:00Z"))).toEqual({
      current: { dateFrom: "2026-12-01", dateTo: "2026-12-01" },
      monthEnd: "2026-12-31",
      comparison: null,
    });
  });

  it("uses only closed days for a manual comparison", () => {
    expect(getMonthlyAnalysisRanges(new Date("2026-12-01T17:25:00Z"))).toEqual({
      current: { dateFrom: "2026-12-01", dateTo: "2026-12-02" },
      monthEnd: "2026-12-31",
      comparison: {
        current: { dateFrom: "2026-12-01", dateTo: "2026-12-01" },
        previous: { dateFrom: "2026-11-01", dateTo: "2026-11-01" },
      },
    });
  });

  it("compares the same number of calendar days when the prior month is shorter", () => {
    const range = getMonthlyAnalysisRanges(new Date("2026-03-31T05:00:00Z"));
    expect(range.current.dateTo).toBe("2026-03-31");
    expect(range.comparison?.current.dateTo).toBe("2026-03-28");
    expect(range.comparison?.previous.dateTo).toBe("2026-02-28");
  });
});

describe("grounded monthly findings", () => {
  it("extracts amounts only through known metric references", () => {
    expect(parseGroundedFinding("Omzet naik {{revenueChange}}.", ["revenueChange"])).toEqual([
      { text: "Omzet naik " }, { metric: "revenueChange" }, { text: "." },
    ]);
  });

  it.each([
    ["Omzet naik 25%.", ["revenueChange"]],
    ["Omzet naik ২৫%.", ["revenueChange"]],
    ["Omzet naik {{revenueChange}}.", ["revenue"]],
    ["Omzet {{revenue.", ["revenue"]],
  ])("rejects unsupported claims or malformed references in %s", (text, references) => {
    expect(() => parseGroundedFinding(text, references)).toThrow();
  });
});
