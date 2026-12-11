import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../route";
import { buildDefaultRolePermissions } from "@/features/rbac/helpers/rbac-core";
import { monthlyAnalysisReport, monthlyAnalysisReview } from "@/features/financial-report/__tests__/fixtures/monthly-analysis";

const mocks = vi.hoisted(() => ({
  user: vi.fn(), permissions: vi.fn(), freshPermissions: vi.fn(),
  query: vi.fn(), write: vi.fn(), report: vi.fn(), reconcile: vi.fn(),
}));
vi.mock("@pos/db", () => ({ db: { $queryRaw: mocks.query, $executeRaw: mocks.write } }));
vi.mock("@/lib/rbac/guard", async importOriginal => ({
  ...await importOriginal<typeof import("@/lib/rbac/guard")>(), getCurrentUser: mocks.user,
}));
vi.mock("@/features/rbac/helpers/rbac-server", () => ({
  getGlobalRolePermissions: mocks.permissions, getFreshGlobalRolePermissions: mocks.freshPermissions,
}));
vi.mock("@/features/financial-report/services/monthly-report", () => ({ getMonthlyFinancialReport: mocks.report }));
vi.mock("@/features/keuangan/services/giro-due-reconciliation", () => ({ reconcileDueGiro: mocks.reconcile }));
vi.mock("@/lib/logger", () => ({ getLogger: () => ({ error: vi.fn(), warn: vi.fn() }) }));

const session = { id: "reader", username: "reader", name: "Pengguna contoh", role: "ADMIN", storeId: "store-authorized", isActive: true };
const request = (extra = "") => new Request(`http://localhost/api/finance/report/monthly?year=2026&month=9${extra}`);
function savedRow() {
  const { id, revisionId, dateFrom, generatedAt, ...result } = monthlyAnalysisReview();
  return { id, revisionId, dateFrom, generatedAt: new Date(generatedAt), result };
}

describe("saved AI results in monthly financial exports", () => {
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-10-21T03:00:00Z")); vi.resetAllMocks();
    mocks.user.mockResolvedValue(session);
    mocks.permissions.mockResolvedValue(buildDefaultRolePermissions());
    mocks.freshPermissions.mockResolvedValue(buildDefaultRolePermissions());
    mocks.report.mockResolvedValue(monthlyAnalysisReport());
    mocks.query.mockResolvedValue([savedRow()]);
  });
  afterEach(() => vi.useRealTimers());

  it("returns the latest stored analysis for the session store and requested month only", async () => {
    const response = await GET(request("&storeId=another-store"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.aiAnalysis).toEqual({ status: "available", review: monthlyAnalysisReview() });
    expect(mocks.query).toHaveBeenCalledTimes(1);
    const [sql, ...parameters] = mocks.query.mock.calls[0];
    expect(parameters).toEqual(["store-authorized", "2026-09-01", false, "2026-09-01"]);
    expect(sql.join("?")).toMatch(/ORDER BY a\."dateFrom" DESC, a\."generatedAt" DESC\s+LIMIT 1/);
    expect(mocks.write).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("reports an empty month without falling back to another month", async () => {
    mocks.query.mockResolvedValue([]);
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).aiAnalysis).toEqual({ status: "missing" });
    expect(mocks.query.mock.calls[0].slice(1)).toEqual(["store-authorized", "2026-09-01", false, "2026-09-01"]);
  });

  it("keeps exporting the report when fresh AI read access was revoked", async () => {
    const permissions = buildDefaultRolePermissions();
    permissions.ADMIN.resources["chart-ai-insight"].read = false;
    mocks.freshPermissions.mockResolvedValue(permissions);
    const response = await GET(request());
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.aiAnalysis).toEqual({ status: "restricted" });
    expect(body.from).toBe("2026-09-01");
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it.each([false, true])("uses Sales permissions for Owner preview (AI allowed: %s)", async allowed => {
    const permissions = buildDefaultRolePermissions();
    permissions.SALES = structuredClone(permissions.ADMIN);
    permissions.SALES.resources["chart-ai-insight"].read = allowed;
    mocks.user.mockResolvedValue({ ...session, role: "OWNER" });
    mocks.permissions.mockResolvedValue(permissions);
    mocks.freshPermissions.mockResolvedValue(permissions);
    const response = await GET(request("&view=sales"));
    expect(response.status).toBe(200);
    expect((await response.json()).aiAnalysis).toEqual(allowed
      ? { status: "available", review: monthlyAnalysisReview() }
      : { status: "restricted" });
    expect(mocks.query).toHaveBeenCalledTimes(allowed ? 1 : 0);
  });

  it("does not load another store if the session scope changes during export", async () => {
    mocks.user.mockResolvedValueOnce(session).mockResolvedValue({ ...session, storeId: "other-store" });
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).aiAnalysis).toEqual({ status: "restricted" });
    expect(mocks.query).not.toHaveBeenCalled();
  });

  it.each(["permissions", "storage"])("reports unavailable AI without blocking the financial export on %s failure", async failure => {
    (failure === "permissions" ? mocks.freshPermissions : mocks.query).mockRejectedValue(new Error("Temporary failure"));
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).aiAnalysis).toEqual({ status: "unavailable" });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("keeps verified numbers when the latest saved narrative is still retrying", async () => {
    const row = savedRow();
    mocks.query.mockResolvedValue([{ ...row, result: { ...row.result, findings: null, summaryStatus: "retrying" } }]);
    const response = await GET(request());
    const analysis = (await response.json()).aiAnalysis;
    expect(analysis).toMatchObject({ status: "available", review: {
      findings: null, summaryStatus: "retrying", metrics: { netCash: { value: -750000.25 } },
    } });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it("does not read analysis when the monthly export itself is forbidden", async () => {
    const permissions = buildDefaultRolePermissions();
    permissions.ADMIN.resources["financial-report.export"].read = false;
    mocks.permissions.mockResolvedValue(permissions);
    expect((await GET(request())).status).toBe(403);
    expect(mocks.query).not.toHaveBeenCalled();
  });
});
