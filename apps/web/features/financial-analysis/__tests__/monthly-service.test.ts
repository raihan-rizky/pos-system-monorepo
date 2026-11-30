import { beforeEach, describe, expect, it, vi } from "vitest";
import { CURRENT_MONTHLY_AREAS, type CurrentMonthlyFindings } from "../monthly-contracts";

const mocks = vi.hoisted(() => ({
  evidence: vi.fn(), model: vi.fn(), previous: vi.fn(), previousWeekly: vi.fn(), claim: vi.fn(), save: vi.fn(), release: vi.fn(),
}));
vi.mock("@pos/db", () => ({ db: {} }));
vi.mock("../services/monthly-evidence", () => ({ loadMonthlyEvidence: mocks.evidence }));
vi.mock("../services/generate", () => ({ generateMonthlyFindings: mocks.model }));
vi.mock("../services/monthly-storage", () => ({ findMonthlyReview: mocks.previous, saveMonthlySnapshot: mocks.save }));
vi.mock("../services/monthly-receipts", () => ({ captureMonthlyReceipts: async () => ({}) }));
vi.mock("../services/storage", () => ({
  claimFinancialAnalysis: mocks.claim, saveFinancialAnalysis: mocks.save, releaseFinancialAnalysis: mocks.release,
  findLatestWeeklyReview: mocks.previousWeekly,
}));

import { generateMonthlyReview } from "../services/monthly-service";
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
  it("sends only aggregate evidence and previous context, then saves the snapshot once", async () => {
    mocks.previous.mockResolvedValue({ version: 2, dateFrom: "2026-11-01", dateTo: "2026-11-29", findings: findings(), metrics: evidence.metrics });
    const result = await generateMonthlyReview("shop", { now });
    expect(mocks.model).toHaveBeenCalledTimes(1);
    expect(mocks.model.mock.calls[0][0]).toMatchObject({
      previous: { dateTo: "2026-11-29" }, metrics: evidence.metrics, trend: evidence.points,
      comparison: { previous: { dateFrom: "2026-10-01", dateTo: "2026-10-30" } },
    });
    expect(JSON.stringify(mocks.model.mock.calls[0][0])).not.toContain("private-invoice-id");
    expect(mocks.save).toHaveBeenCalledWith(
      { kind: "monthly", storeId: "shop", dateFrom: "2026-11-01", dateTo: "2026-11-30" },
      "token", expect.objectContaining({ version: 2, sources: evidence.sources, sourceFingerprints: expect.objectContaining({ grossProfit: expect.any(String) }) }),
    );
    expect(result).toMatchObject({ status: "saved", review: { version: 2, findings: { areas: { customers: { status: "stable" } } } } });
    expect(result.status === "saved" && result.review).not.toHaveProperty("sources");
  });

  it("keeps the previous result available when generation fails", async () => {
    mocks.model.mockRejectedValueOnce(new Error("provider failed"));
    await expect(generateMonthlyReview("shop", { now })).rejects.toThrow("provider failed");
    expect(mocks.save).not.toHaveBeenCalled();
    expect(mocks.release).toHaveBeenCalled();
  });

  it("skips an automatic refresh when a review already covers today", async () => {
    mocks.previous.mockResolvedValue({ version: 2, dateTo: "2026-11-30" });
    await expect(generateMonthlyReview("shop", { now, automatic: true })).resolves.toEqual({ status: "skipped" });
    expect(mocks.model).not.toHaveBeenCalled();
  });
});
