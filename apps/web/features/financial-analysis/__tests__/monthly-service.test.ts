import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_MONTHLY_AREAS, type CurrentMonthlyFindings } from "../monthly-contracts";

const mocks = vi.hoisted(() => ({
  evidence: vi.fn(), model: vi.fn(), previous: vi.fn(), previousWeekly: vi.fn(), claim: vi.fn(), save: vi.fn(), release: vi.fn(),
  claimRetry: vi.fn(), finishRetry: vi.fn(),
}));
vi.mock("@pos/db", () => ({ db: {} }));
vi.mock("../services/monthly-evidence", () => ({ loadMonthlyEvidence: mocks.evidence }));
vi.mock("../services/generate", () => ({ generateMonthlyFindings: mocks.model }));
vi.mock("../services/monthly-storage", () => ({
  findMonthlyReview: mocks.previous, saveMonthlySnapshot: mocks.save,
  claimMonthlySummaryRetry: mocks.claimRetry, finishMonthlySummaryRetry: mocks.finishRetry,
}));
vi.mock("../services/monthly-receipts", () => ({ captureMonthlyReceipts: async () => ({}) }));
vi.mock("../services/storage", () => ({
  claimFinancialAnalysis: mocks.claim, saveFinancialAnalysis: mocks.save, releaseFinancialAnalysis: mocks.release,
  findLatestWeeklyReview: mocks.previousWeekly,
}));

import { generateMonthlyReview, runMonthlySummaryRetries } from "../services/monthly-service";
const now = new Date("2026-11-30T05:00:00.000Z");
const findings = (): CurrentMonthlyFindings => ({
  conclusion: { status: "attention", text: "Cek catatan biaya dari {{grossProfit}}." },
  areas: Object.fromEntries(CURRENT_MONTHLY_AREAS.map(area => [area, { status: "stable", points: ["Lihat angka {{grossProfit}}.", "Periksa rincian dari {{grossProfit}}."] }])) as CurrentMonthlyFindings["areas"],
  advice: [],
});
const evidence = {
  metrics: { grossProfit: { value: 900, unit: "IDR", label: "Laba kotor parsial" } },
  sources: { grossProfit: { groups: [{ label: "Nota", rows: [{ id: "private-invoice-id", label: "Nota", date: "2026-11-15", value: 900 }] }], breakdown: [], notes: [] } },
  points: [{ dateFrom: "2026-11-01", dateTo: "2026-11-30", grossProfit: 900, netCash: null, receivables: null, payables: null }],
  dateTo: "2026-11-30", limitedAreas: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.claim.mockResolvedValue("token");
  mocks.release.mockResolvedValue(undefined);
  mocks.previous.mockResolvedValue(null);
  mocks.previousWeekly.mockResolvedValue(null);
  mocks.evidence.mockResolvedValue(evidence);
  mocks.model.mockImplementation(findings);
  mocks.save.mockResolvedValue({ id: "review", generatedAt: now.toISOString() });
});

describe("monthly analysis generation", () => {
  it("sends only aggregate evidence for the selected comparison, then saves the snapshot once", async () => {
    mocks.previous.mockResolvedValue({ version: 2, dateFrom: "2026-11-01", dateTo: "2026-11-29", findings: findings(), metrics: evidence.metrics });
    const result = await generateMonthlyReview("shop", { now });
    expect(mocks.model).toHaveBeenCalledTimes(1);
    expect(mocks.model.mock.calls[0][0]).toMatchObject({
      metrics: evidence.metrics, trend: evidence.points,
      comparison: { previous: { dateFrom: "2026-10-01", dateTo: "2026-10-29" } },
    });
    expect(mocks.model.mock.calls[0][0]).not.toHaveProperty("previous");
    expect(JSON.stringify(mocks.model.mock.calls[0][0])).not.toContain("private-invoice-id");
    expect(mocks.save).toHaveBeenCalledWith(
      { kind: "monthly", storeId: "shop", dateFrom: "2026-11-01", dateTo: "2026-11-30" },
      "token", expect.objectContaining({ version: 2, sources: evidence.sources, sourceFingerprints: expect.objectContaining({ grossProfit: expect.any(String) }) }),
    );
    expect(result).toMatchObject({ status: "saved", review: { version: 2, findings: { areas: { customers: { status: "stable" } } } } });
    expect(result.status === "saved" && result.review).not.toHaveProperty("sources");
  });

  it("saves the verified figures and schedules one retry five minutes after AI failure", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      mocks.model.mockRejectedValueOnce(new Error("provider failed"));
      await expect(generateMonthlyReview("shop", { now })).resolves.toMatchObject({
        status: "saved", review: { summaryStatus: "retrying", findings: null, metrics: evidence.metrics },
      });
      expect(mocks.save).toHaveBeenCalledWith(expect.anything(), "token", expect.objectContaining({
        findings: null, sources: evidence.sources, summaryRetry: { dueAt: "2026-11-30T05:05:00.000Z", limitedAreas: [] },
      }));
      expect(mocks.model).toHaveBeenCalledTimes(1);
      expect(mocks.release).toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not save a fallback for invalid evidence or a cancelled request", async () => {
    mocks.evidence.mockRejectedValueOnce(new Error("reconciliation failed"));
    await expect(generateMonthlyReview("shop", { now })).rejects.toThrow("reconciliation failed");
    const controller = new AbortController();
    mocks.model.mockImplementationOnce(() => {
      controller.abort();
      throw new Error("cancelled");
    });
    await expect(generateMonthlyReview("shop", { now, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("reports a persistence error even when AI generation already failed", async () => {
    mocks.model.mockRejectedValueOnce(new Error("provider failed"));
    mocks.save.mockRejectedValueOnce(new Error("save failed"));
    await expect(generateMonthlyReview("shop", { now })).rejects.toThrow("save failed");
    expect(mocks.release).toHaveBeenCalled();
  });

  it.each([true, false])("finishes the same revision after one claimed retry (AI success: %s)", async success => {
    const retry = {
      id: "review", revisionId: "revision", storeId: "shop", generatedAt: now,
      dateTo: evidence.dateTo, metrics: evidence.metrics, points: evidence.points, limitedAreas: [],
    };
    mocks.claimRetry.mockResolvedValueOnce(retry).mockResolvedValue(null);
    mocks.finishRetry.mockResolvedValue(true);
    if (!success) mocks.model.mockRejectedValueOnce(new Error("provider failed again"));
    await expect(runMonthlySummaryRetries()).resolves.toEqual({ saved: 1, skipped: 0, failed: 0 });
    expect(mocks.evidence).not.toHaveBeenCalled();
    expect(mocks.model).toHaveBeenCalledExactlyOnceWith({
      asOf: evidence.dateTo, metrics: evidence.metrics, trend: evidence.points, limitedAreas: [], comparison: null,
    });
    expect(mocks.finishRetry).toHaveBeenCalledExactlyOnceWith(retry, success
      ? { findings: findings() }
      : { findings: null, summaryStatus: "unavailable" });
  });

  it("skips a retry whose revision was superseded before the update", async () => {
    mocks.claimRetry.mockResolvedValueOnce({ ...evidence }).mockResolvedValue(null);
    mocks.finishRetry.mockResolvedValue(false);
    await expect(runMonthlySummaryRetries()).resolves.toEqual({ saved: 0, skipped: 1, failed: 0 });
  });

  it.each([
    {
      launch: "2026-12-02T17:25:00Z", currentFrom: "2026-12-01", through: "2026-12-02",
      previousFrom: "2026-11-01", previousThrough: "2026-11-02",
    },
    {
      launch: "2026-11-30T17:25:00Z", currentFrom: "2026-11-01", through: "2026-11-30",
      previousFrom: "2026-10-01", previousThrough: "2026-10-30",
    },
  ])("automatically analyzes the month through the day just closed at $launch", async ({
    launch, currentFrom, through, previousFrom, previousThrough,
  }) => {
    const comparison = {
      current: { dateFrom: currentFrom, dateTo: through },
      previous: { dateFrom: previousFrom, dateTo: previousThrough },
    };
    mocks.evidence.mockResolvedValueOnce({ ...evidence, dateTo: through });
    await expect(generateMonthlyReview("shop", { now: new Date(launch), automatic: true }))
      .resolves.toMatchObject({ status: "saved", review: { dateFrom: currentFrom, dateTo: through, comparison } });
    expect(mocks.evidence).toHaveBeenCalledWith("shop", expect.objectContaining({ current: comparison.current, comparison }),
      new Date(`${through}T23:59:59.999+07:00`));
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ dateFrom: currentFrom }), "token",
      expect.objectContaining({ dateTo: through, comparison }),
    );
  });

  it("refreshes the final month's total after closing even when the comparison was already capped", async () => {
    const comparison = {
      current: { dateFrom: "2026-12-01", dateTo: "2026-12-30" },
      previous: { dateFrom: "2026-11-01", dateTo: "2026-11-30" },
    };
    mocks.previous.mockResolvedValue({
      version: 2, dateFrom: "2026-12-01", dateTo: "2026-12-31", closedThrough: "2026-12-30", comparison,
    });
    mocks.evidence.mockResolvedValueOnce({ ...evidence, dateTo: "2026-12-31" });

    await expect(generateMonthlyReview("shop", { now: new Date("2026-12-31T17:25:00Z"), automatic: true }))
      .resolves.toMatchObject({ status: "saved", review: { dateTo: "2026-12-31", closedThrough: "2026-12-31", comparison } });
  });

  it("skips a rerun using the same closed-day comparison without replacing a newer manual review", async () => {
    mocks.previous.mockResolvedValue({
      version: 2, dateFrom: "2026-11-01", dateTo: "2026-11-30", closedThrough: "2026-11-29",
      comparison: {
        current: { dateFrom: "2026-11-01", dateTo: "2026-11-29" },
        previous: { dateFrom: "2026-10-01", dateTo: "2026-10-29" },
      },
    });
    await expect(generateMonthlyReview("shop", { now, automatic: true })).resolves.toEqual({ status: "skipped" });
    expect(mocks.model).not.toHaveBeenCalled();
  });
});
