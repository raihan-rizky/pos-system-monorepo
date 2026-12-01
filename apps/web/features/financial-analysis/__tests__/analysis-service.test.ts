import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateSelectedChartReview, runWeeklyFinancialAnalysis } from "../services/analysis-service";

const mocked = vi.hoisted(() => ({
  stores: vi.fn(), claim: vi.fn(), release: vi.fn(), save: vi.fn(), previous: vi.fn(),
  chartEvidence: vi.fn(), weeklyEvidence: vi.fn(), generateChart: vi.fn(), generateWeekly: vi.fn(),
}));

vi.mock("@pos/db", () => ({ db: { user: { findMany: mocked.stores } } }));
vi.mock("../services/evidence", () => ({
  loadChartEvidence: mocked.chartEvidence, loadWeeklyEvidence: mocked.weeklyEvidence,
}));
vi.mock("../services/generate", () => ({
  generateChartFinding: mocked.generateChart, generateWeeklyFindings: mocked.generateWeekly,
}));
vi.mock("../services/storage", () => ({
  claimFinancialAnalysis: mocked.claim,
  releaseFinancialAnalysis: mocked.release,
  saveFinancialAnalysis: mocked.save,
  findLatestWeeklyReview: mocked.previous,
}));

const dates = { dateFrom: "2026-11-23", dateTo: "2026-11-29" };
const finding = { status: "improving", bullets: ["Laba naik Rp4 juta."] };
const weekly = { conclusion: finding, areas: { profitability: finding, cashFlow: finding, balances: finding } };
const savedChart = { ...dates, ...finding, id: "analysis-1", generatedAt: "2026-11-30T00:00:00.000Z" };

beforeEach(() => {
  vi.resetAllMocks();
  mocked.claim.mockResolvedValue("lease");
  mocked.chartEvidence.mockResolvedValue({ hasData: true, data: { grossProfit: 32_000_000 } });
  mocked.generateChart.mockResolvedValue(finding);
  mocked.save.mockResolvedValue(savedChart);
  mocked.release.mockResolvedValue(undefined);
});

describe("financial analysis service", () => {
  it("saves one new result under a store-scoped, exact selected-period claim", async () => {
    const scope = { ...dates, storeId: "store-1", kind: "chart" };
    await expect(generateSelectedChartReview("store-1", dates)).resolves.toEqual({ status: "saved", analysis: savedChart });
    expect(mocked.claim).toHaveBeenCalledWith(scope, true);
    expect(mocked.chartEvidence).toHaveBeenCalledWith("store-1", dates);
    expect(mocked.generateChart).toHaveBeenCalledOnce();
    expect(mocked.save).toHaveBeenCalledWith(scope, "lease", { ...finding, scopeVersion: "customers" });
    expect(mocked.release).toHaveBeenCalledWith(scope, "lease");
  });

  it("does not call the provider while another request holds the claim", async () => {
    mocked.claim.mockResolvedValueOnce(null);
    await expect(generateSelectedChartReview("store-1", dates)).resolves.toEqual({ status: "skipped" });
    expect(mocked.chartEvidence).not.toHaveBeenCalled();
    expect(mocked.generateChart).not.toHaveBeenCalled();
    expect(mocked.save).not.toHaveBeenCalled();
  });

  it("skips empty evidence and leaves an earlier valid result alone on failure", async () => {
    mocked.chartEvidence.mockResolvedValueOnce({ hasData: false, data: {} });
    await expect(generateSelectedChartReview("store-1", dates)).resolves.toEqual({ status: "empty" });
    expect(mocked.generateChart).not.toHaveBeenCalled();
    mocked.generateChart.mockRejectedValueOnce(new Error("provider failure"));
    await expect(generateSelectedChartReview("store-1", dates)).rejects.toThrow("provider failure");
    expect(mocked.save).not.toHaveBeenCalled();
    expect(mocked.release).toHaveBeenCalledTimes(2);
  });

  it("does not save a response that arrives after cancellation", async () => {
    const controller = new AbortController();
    mocked.generateChart.mockImplementationOnce(async () => {
      controller.abort();
      return finding;
    });
    await expect(generateSelectedChartReview("store-1", dates, controller.signal)).rejects.toThrow();
    expect(mocked.save).not.toHaveBeenCalled();
    expect(mocked.release).toHaveBeenCalledOnce();
  });

  it("compares two completed seven-day windows and isolates failed stores", async () => {
    mocked.stores.mockResolvedValue([{ storeId: "failing" }, { storeId: "healthy" }, { storeId: "done" }, { storeId: null }]);
    mocked.claim.mockResolvedValueOnce("lease1").mockResolvedValueOnce("lease2").mockResolvedValueOnce(null);
    mocked.weeklyEvidence.mockRejectedValueOnce(new Error("cannot load"))
      .mockResolvedValueOnce({ hasData: true, points: [], data: { cashFlow: -8_000_000 } });
    mocked.generateWeekly.mockResolvedValueOnce(weekly);
    const current = { dateFrom: "2026-11-30", dateTo: "2026-12-06" };
    const previous = { dateFrom: "2026-11-23", dateTo: "2026-11-29" };

    await expect(runWeeklyFinancialAnalysis(new Date("2026-12-07T00:00:00Z"))).resolves.toEqual({ saved: 1, skipped: 1, failed: 1 });
    expect(mocked.weeklyEvidence).toHaveBeenCalledWith("healthy", [previous, current]);
    expect(mocked.previous).not.toHaveBeenCalled();
    expect(mocked.generateWeekly).toHaveBeenCalledWith({ cashFlow: -8_000_000 }, { current, previous });
    expect(mocked.save).toHaveBeenCalledWith({ ...current, kind: "weekly", storeId: "healthy" }, "lease2",
      { ...weekly, weeks: [], comparison: previous });
  });
});
