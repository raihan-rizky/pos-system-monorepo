import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(), generate: vi.fn(), review: vi.fn(), unread: vi.fn(), mark: vi.fn(), source: vi.fn(),
}));
vi.mock("@/features/financial-analysis/services/authorization", () => ({ requireAnalysisAccess: mocks.access }));
vi.mock("@/features/financial-analysis/services/monthly-service", () => ({ generateMonthlyReview: mocks.generate }));
vi.mock("@/features/financial-analysis/services/monthly-storage", () => ({
  findMonthlyReview: mocks.review, isMonthlyReviewUnread: mocks.unread, markMonthlyReviewRead: mocks.mark, findMonthlySource: mocks.source,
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
    mocks.review.mockResolvedValue({ id, generatedAt });
    mocks.unread.mockResolvedValue(true);
    const response = await GET(new Request(url + "?storeId=other"));
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ review: { id, generatedAt }, unread: true, canGenerate: false });
    expect(mocks.review).toHaveBeenCalledWith("authorized-store", expect.stringMatching(/-01$/));
  });

  it("does not mark a newer generation read from an older version", async () => {
    const { PATCH } = await import("../monthly/route");
    mocks.review.mockResolvedValue({ id, generatedAt });
    const response = await PATCH(new Request(url, {
      method: "PATCH", body: JSON.stringify({ id, generatedAt: "2026-11-29T05:00:00.000Z" }),
    }));
    expect(response.status).toBe(409);
    expect(mocks.mark).not.toHaveBeenCalled();
  });

  it("looks up source records by the authenticated store and exact saved revision", async () => {
    const { GET } = await import("../monthly/source/route");
    mocks.source.mockResolvedValue(null);
    const params = new URLSearchParams({ id, generatedAt, metric: "grossProfit", group: "1", offset: "25", storeId: "other" });
    const response = await GET(new Request(url + "/source?" + params));
    expect(response.status).toBe(404);
    expect(mocks.source).toHaveBeenCalledWith("authorized-store", { id, generatedAt, metric: "grossProfit", group: 1, offset: 25 });
  });
});
