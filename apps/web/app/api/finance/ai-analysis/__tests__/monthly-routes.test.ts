import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(), generate: vi.fn(), review: vi.fn(), unread: vi.fn(), mark: vi.fn(), source: vi.fn(),
  fingerprint: vi.fn(), evidence: vi.fn(), archivedReceipt: vi.fn(), captureReceipts: vi.fn(),
}));
vi.mock("@/features/financial-analysis/services/authorization", () => ({ requireAnalysisAccess: mocks.access }));
vi.mock("@/features/financial-analysis/services/monthly-service", () => ({ generateMonthlyReview: mocks.generate }));
vi.mock("@/features/financial-analysis/services/monthly-evidence", () => ({ loadMonthlyEvidence: mocks.evidence }));
vi.mock("@/features/financial-analysis/services/monthly-receipts", () => ({ captureMonthlyReceipts: mocks.captureReceipts }));
vi.mock("@/features/financial-analysis/services/monthly-storage", () => ({
  findMonthlyReview: mocks.review, isMonthlyReviewUnread: mocks.unread, markMonthlyReviewRead: mocks.mark, findMonthlySource: mocks.source,
  findMonthlyHistoryPage: mocks.review,
  findMonthlyFingerprint: mocks.fingerprint, findArchivedReceipt: mocks.archivedReceipt,
}));
vi.mock("@/lib/rbac/guard", () => ({ handleAuthError: () => undefined }));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: () => null }));

const url = "http://localhost/api/finance/ai-analysis/monthly";
const id = "2b91fe6c-e31e-4c6c-b3e6-723912daa450";
const generatedAt = "2026-11-30T05:00:00.000Z";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.access.mockResolvedValue({ userId: "viewer", storeId: "authorized-store", canGenerate: false });
});

describe("monthly finance routes", () => {
  it("requires generation permission separately from read permission", async () => {
    const { POST } = await import("../monthly/route");
    const response = await POST(new Request(url, { method: "POST" }));
    expect(response.status).toBe(403);
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("returns only the public review from the authorized store", async () => {
    const { GET } = await import("../monthly/route");
    mocks.review.mockResolvedValue({ review: { id, generatedAt }, older: null, newer: null });
    mocks.unread.mockResolvedValue(true);
    const response = await GET(new Request(url + "?storeId=other"));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ review: { id, generatedAt }, older: null, newer: null, unread: true, canGenerate: false });
    expect(mocks.review).toHaveBeenCalledWith("authorized-store", undefined);
  });

  it("opens one archived revision with its own dates without marking the latest result read", async () => {
    const { GET } = await import("../monthly/route");
    const archived = { id, generatedAt, dateFrom: "2026-10-01", dateTo: "2026-10-31" };
    mocks.review.mockResolvedValue({ review: archived, older: null, newer: id });
    const response = await GET(new Request(url + "?revision=" + id + "&storeId=other"));
    expect(await response.json()).toEqual({ review: archived, older: null, newer: id, unread: false, canGenerate: false });
    expect(mocks.review).toHaveBeenCalledExactlyOnceWith("authorized-store", id);
    expect(mocks.unread).not.toHaveBeenCalled();
  });

  it("does not mark a newer generation read from an older version", async () => {
    const { PATCH } = await import("../monthly/route");
    mocks.review.mockResolvedValue({ review: { id, generatedAt }, older: null, newer: null });
    const response = await PATCH(new Request(url, {
      method: "PATCH", body: JSON.stringify({ id, generatedAt: "2026-11-29T05:00:00.000Z" }),
    }));
    expect(response.status).toBe(409);
    expect(mocks.mark).not.toHaveBeenCalled();
  });

  it("looks up source records by the authenticated store and exact saved revision", async () => {
    const { GET } = await import("../monthly/source/route");
    mocks.source.mockResolvedValue(null);
    const revisionId = "c4137f3a-c12c-431c-8b6b-ff40818f4c64";
    const params = new URLSearchParams({ id, generatedAt, revisionId, metric: "grossProfit", group: "1", offset: "25", storeId: "other" });
    const response = await GET(new Request(url + "/source?" + params));
    expect(response.status).toBe(404);
    expect(mocks.source).toHaveBeenCalledWith("authorized-store", { id, generatedAt, revisionId, metric: "grossProfit", group: 1, offset: 25 });
  });

  it("reports a newly available metric without triggering a new AI review", async () => {
    const { GET } = await import("../monthly/changes/route");
    const metric = { label: "Pelanggan bertransaksi", unit: "count", value: 2 };
    mocks.fingerprint.mockResolvedValue({ dateFrom: "2026-11-01", dateTo: "2026-11-30", fingerprints: {} });
    mocks.evidence.mockResolvedValue({ dateTo: "2026-11-30", metrics: { customerCount: metric },
      sources: { customerCount: { groups: [], breakdown: [], notes: [] } } });
    const params = new URLSearchParams({ id, generatedAt, revisionId: id, storeId: "other" });
    const response = await GET(new Request(url + "/changes?" + params));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await response.json()).changes).toEqual({ customerCount: { current: metric } });
    expect(mocks.fingerprint).toHaveBeenCalledWith("authorized-store", { id, generatedAt, revisionId: id });
    expect(mocks.generate).not.toHaveBeenCalled();
  });

  it("never opens a current receipt for an invoice outside the saved sources", async () => {
    const { GET } = await import("../monthly/receipt/route");
    mocks.archivedReceipt.mockResolvedValue(null);
    const params = new URLSearchParams({ id, generatedAt, invoiceId: "invoice-1", current: "1", storeId: "other" });
    const response = await GET(new Request(url + "/receipt?" + params));
    expect(response.status).toBe(404);
    expect(mocks.archivedReceipt).toHaveBeenCalledWith("authorized-store", expect.objectContaining({ id, generatedAt, invoiceId: "invoice-1" }));
    expect(mocks.captureReceipts).not.toHaveBeenCalled();
  });

  it("returns the archived receipt without looking up the live transaction", async () => {
    const { GET } = await import("../monthly/receipt/route");
    const receipt = { invoiceNumber: "INV-1", total: 22000 };
    mocks.archivedReceipt.mockResolvedValue({ receipt });
    const params = new URLSearchParams({ id, generatedAt, revisionId: id, invoiceId: "invoice-1" });
    const response = await GET(new Request(url + "/receipt?" + params));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ receipt, current: false });
    expect(mocks.captureReceipts).not.toHaveBeenCalled();
  });
});

it("rechecks sources from an archived automatic review using its saved comparison dates", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2027-01-03T01:00:00Z"));
    const { GET } = await import("../monthly/changes/route");
    const comparison = {
      current: { dateFrom: "2026-12-01", dateTo: "2026-12-02" },
      previous: { dateFrom: "2026-11-01", dateTo: "2026-11-02" },
    };
    mocks.fingerprint.mockResolvedValue({
      ...comparison.current, fingerprints: {}, comparison, hasComparison: true,
    });
    mocks.evidence.mockResolvedValue({ dateTo: "2026-12-02", metrics: {}, sources: {} });
    const params = new URLSearchParams({ id, generatedAt });

    expect((await GET(new Request(url + "/changes?" + params))).status).toBe(200);
    expect(mocks.evidence).toHaveBeenCalledWith("authorized-store",
      expect.objectContaining({ current: comparison.current, comparison }),
      new Date("2026-12-02T23:59:59.999+07:00"));
  } finally {
    vi.useRealTimers();
  }
});
