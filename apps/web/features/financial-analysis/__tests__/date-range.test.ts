import { describe, expect, it } from "vitest";
import { getCompletedFinancialWeeks, getPreviousFinancialRange, parseFinancialDateRange } from "../date-range";

describe("financial analysis dates", () => {
  it("starts a new set of seven completed weeks at Monday midnight in WIB", () => {
    expect(getCompletedFinancialWeeks(new Date("2026-01-04T17:00:00.000Z"))).toEqual([
      { dateFrom: "2025-11-17", dateTo: "2025-11-23" },
      { dateFrom: "2025-11-24", dateTo: "2025-11-30" },
      { dateFrom: "2025-12-01", dateTo: "2025-12-07" },
      { dateFrom: "2025-12-08", dateTo: "2025-12-14" },
      { dateFrom: "2025-12-15", dateTo: "2025-12-21" },
      { dateFrom: "2025-12-22", dateTo: "2025-12-28" },
      { dateFrom: "2025-12-29", dateTo: "2026-01-04" },
    ]);
    expect(getCompletedFinancialWeeks(new Date("2026-01-04T16:59:59.999Z")).at(-1)).toEqual({
      dateFrom: "2025-12-22", dateTo: "2025-12-28",
    });
  });

  it.each([
    [null, "2026-02-13"],
    ["2026-02-01", null],
    ["2026-02-1", "2026-02-13"],
    ["2026-02-01 ", "2026-02-13"],
    ["2026-02-29", "2026-03-01"],
    ["0999-01-01", "0999-01-02"],
    ["2026-02-12", "2026-02-11"],
    ["2024-01-01", "2025-01-01"],
  ])("rejects an invalid chart interval (%s through %s)", (dateFrom, dateTo) => {
    expect(parseFinancialDateRange(dateFrom, dateTo)).toBeNull();
  });

  it("accepts single-day intervals and up to 366 days inclusive", () => {
    expect(parseFinancialDateRange("2024-02-29", "2024-02-29")).toEqual({
      dateFrom: "2024-02-29", dateTo: "2024-02-29",
    });
    expect(parseFinancialDateRange("2024-01-01", "2024-12-31")).toEqual({
      dateFrom: "2024-01-01", dateTo: "2024-12-31",
    });
  });

  it("compares a selected interval with the adjacent interval of the same inclusive length", () => {
    expect(getPreviousFinancialRange({ dateFrom: "2026-01-01", dateTo: "2026-01-15" })).toEqual({
      dateFrom: "2025-12-17", dateTo: "2025-12-31",
    });
  });

  it("omits a previous interval whose dates the financial report cannot represent", () => {
    expect(getPreviousFinancialRange({ dateFrom: "1000-01-01", dateTo: "1000-01-04" })).toBeNull();
  });
});
