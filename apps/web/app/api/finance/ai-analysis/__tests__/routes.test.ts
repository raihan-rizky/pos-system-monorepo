import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildDefaultRolePermissions, normalizeRolePermissions } from "@/features/rbac/helpers/rbac-core";
import { GET as chartGet, POST as chartPost } from "../chart/route";
import { GET as weeklyGet, PATCH as weeklyPatch } from "../weekly/route";

const mock = vi.hoisted(() => ({
  user: vi.fn(), permissions: vi.fn(), getChart: vi.fn(), generateChart: vi.fn(),
  getWeekly: vi.fn(), hasRead: vi.fn(), markRead: vi.fn(),
}));

vi.mock("@/lib/rbac/guard", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/rbac/guard")>(),
  getCurrentUser: mock.user,
}));
vi.mock("@/features/rbac/helpers/rbac-server", () => ({ getFreshGlobalRolePermissions: mock.permissions }));
vi.mock("@/features/financial-analysis/services/storage", () => ({
  findChartReview: mock.getChart, findLatestWeeklyReview: mock.getWeekly,
  hasReadWeeklyReview: mock.hasRead, markWeeklyReviewRead: mock.markRead,
}));
vi.mock("@/features/financial-analysis/services/analysis-service", () => ({ generateSelectedChartReview: mock.generateChart }));
vi.mock("@/lib/rate-limit", () => ({ enforceRateLimit: () => null }));

const dates = { dateFrom: "2026-11-01", dateTo: "2026-11-30" };
const scope = `dateFrom=${dates.dateFrom}&dateTo=${dates.dateTo}`;
const reportUrl = `http://localhost/api/finance/ai-analysis/chart?${scope}`;
const weeklyUrl = "http://localhost/api/finance/ai-analysis/weekly";
const weeklyId = "51bd9c50-ad43-4b90-bae4-d2272815638d";

beforeEach(() => {
  vi.resetAllMocks();
  mock.user.mockResolvedValue({ id: "admin-1", role: "ADMIN", storeId: "store-1", isActive: true });
  mock.permissions.mockResolvedValue(buildDefaultRolePermissions());
  mock.hasRead.mockResolvedValue(false);
  mock.getChart.mockResolvedValue(null);
  mock.getWeekly.mockResolvedValue({ id: weeklyId });
});

describe("financial AI routes", () => {
  it("reads the exact dates in the authenticated store without calling the AI", async () => {
    const response = await chartGet(new Request(`${reportUrl}&storeId=other-store`));
    expect(await response.json()).toEqual({ analysis: null, canGenerate: true });
    expect(response.headers.get("cache-control")).toMatch(/no-store/);
    expect(mock.getChart).toHaveBeenCalledWith("store-1", dates);
    expect(mock.generateChart).not.toHaveBeenCalled();
  });

  it("denies missing session and a Sales preview before reading any saved values", async () => {
    mock.user.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: "owner-1", role: "OWNER", storeId: "store-1", isActive: true });
    expect((await chartGet(new Request(reportUrl))).status).toBe(401);
    expect((await chartGet(new Request(`${reportUrl}&view=sales`))).status).toBe(403);
    expect(mock.getChart).not.toHaveBeenCalled();
  });

  it("requires manual generation permission and strictly valid dates", async () => {
    mock.permissions.mockResolvedValueOnce(normalizeRolePermissions([
      { role: "ADMIN", scope: "resource", target: "chart-ai-insight", action: "create", allowed: false },
    ]));
    expect((await chartPost(new Request(reportUrl, { method: "POST" }))).status).toBe(403);
    const invalid = reportUrl.replace("2026-11-30", "2026-11-31");
    expect((await chartPost(new Request(invalid, { method: "POST" }))).status).toBe(422);
    expect(mock.generateChart).not.toHaveBeenCalled();
  });

  it("loads the new seven-day analysis through the scoped weekly endpoint", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-07T00:00:00Z"));
      expect((await weeklyGet(new Request(`${weeklyUrl}?scope=7d`))).status).toBe(200);
      expect(mock.getWeekly).toHaveBeenCalledWith("store-1", "2026-12-06", true);

      mock.user.mockResolvedValueOnce(null);
      expect((await weeklyGet(new Request(`${weeklyUrl}?scope=7d`))).status).toBe(401);
      expect(mock.getWeekly).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads and marks a weekly review for the authenticated user and store only", async () => {
    const response = await weeklyGet(new Request(weeklyUrl));
    expect(await response.json()).toEqual({ review: { id: weeklyId }, unread: true });
    expect(mock.getWeekly.mock.calls[0][0]).toBe("store-1");
    expect(mock.hasRead).toHaveBeenCalledWith(weeklyId, "admin-1");

    const mark = async (id: string) => weeklyPatch(new Request(weeklyUrl, {
      method: "PATCH",
      body: JSON.stringify({ id }),
    }));
    expect((await mark("43ffe463-ac9b-45f6-b6ad-5a625f22cb92")).status).toBe(404);
    expect(mock.markRead).not.toHaveBeenCalled();
    expect(await (await mark(weeklyId)).json()).toEqual({ unread: false });
    expect(mock.markRead).toHaveBeenCalledWith(weeklyId, "admin-1");
  });
});
