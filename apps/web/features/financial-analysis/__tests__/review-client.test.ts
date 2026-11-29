import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canReadFinancialChart, canReadWeeklyReview, fetchFinancialChartReview, fetchSavedChartShortcut,
  fetchWeeklyReview, markWeeklyReviewRead, weeklyReviewHref,
} from "../financial-analysis-client";

afterEach(() => vi.unstubAllGlobals());

const range = { dateFrom: "2026-11-01", dateTo: "2026-11-30" };
const review = {
  ...range, id: "chart-1", generatedAt: "2026-11-30T00:00:00.000Z", status: "stable", bullets: ["Laba stabil."],
};

describe("financial analysis client", () => {
  it("requires the scope of each source before asking the weekly endpoint", () => {
    const missingPayables = {
      canAccess: (page: string) => page === "/financial-report",
      canPerform: (resource: string, action: string) => resource !== "expense.payable" && action === "read",
    };
    expect(canReadFinancialChart(missingPayables)).toBe(true);
    expect(canReadWeeklyReview(missingPayables)).toBe(false);
    expect(canReadWeeklyReview({ ...missingPayables, canPerform: () => true })).toBe(true);
  });

  it("uses the exact selected date query and explicit Sales scope without sending report data", async () => {
    const fetch = vi.fn().mockImplementation(async () => Response.json({ analysis: review, canGenerate: true }));
    vi.stubGlobal("fetch", fetch);

    await fetchFinancialChartReview(range, { view: "sales" });
    await fetchFinancialChartReview(range, { method: "POST" });

    expect(fetch).toHaveBeenNthCalledWith(1, `/api/finance/ai-analysis/chart?dateFrom=${range.dateFrom}&dateTo=${range.dateTo}&view=sales`, expect.objectContaining({ method: "GET" }));
    expect(fetch).toHaveBeenNthCalledWith(2, `/api/finance/ai-analysis/chart?dateFrom=${range.dateFrom}&dateTo=${range.dateTo}`, expect.not.objectContaining({ body: expect.anything() }));
  });

  it("uses a chart shortcut only for a saved result matching both selected dates", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(Response.json({ analysis: review, canGenerate: true }))
      .mockResolvedValueOnce(Response.json({ analysis: { ...review, dateFrom: "2026-11-23" }, canGenerate: true }))
      .mockResolvedValueOnce(Response.json({ analysis: null, canGenerate: true })));

    await expect(fetchSavedChartShortcut(range)).resolves.toEqual(review);
    await expect(fetchSavedChartShortcut(range)).resolves.toBeNull();
    await expect(fetchSavedChartShortcut(range)).resolves.toBeNull();
  });

  it("reads and marks only the stored weekly item and links to the selected area", async () => {
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ review: null, unread: false }))
      .mockResolvedValueOnce(Response.json({ unread: false }));
    vi.stubGlobal("fetch", fetch);

    await fetchWeeklyReview();
    await markWeeklyReviewRead("review-1");

    expect(fetch).toHaveBeenNthCalledWith(1, "/api/finance/ai-analysis/weekly", expect.objectContaining({ method: "GET" }));
    expect(fetch).toHaveBeenNthCalledWith(2, "/api/finance/ai-analysis/weekly", expect.objectContaining({ method: "PATCH", body: '{"id":"review-1"}' }));
    expect(weeklyReviewHref("cashFlow")).toBe("/financial-report?analysis=weekly&area=cashFlow");
  });
});
