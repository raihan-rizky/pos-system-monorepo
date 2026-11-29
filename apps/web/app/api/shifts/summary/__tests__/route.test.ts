import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "../route";

const requirePermissionMock = vi.hoisted(() => vi.fn());
const handleAuthErrorMock = vi.hoisted(() => vi.fn());
const shiftCountMock = vi.hoisted(() => vi.fn());
const shiftAggregateMock = vi.hoisted(() => vi.fn());
const shiftFindManyMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: requirePermissionMock,
  handleAuthError: handleAuthErrorMock,
}));

vi.mock("@pos/db", () => ({
  db: {
    cashierShift: {
      count: shiftCountMock,
      aggregate: shiftAggregateMock,
      findMany: shiftFindManyMock,
    },
  },
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ error: vi.fn() }),
}));

describe("/api/shifts/summary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({ id: "cashier-1", storeId: "store-7" });
    handleAuthErrorMock.mockReturnValue(null);
    shiftCountMock.mockResolvedValueOnce(12).mockResolvedValueOnce(2);
    shiftAggregateMock.mockResolvedValue({ _sum: { discrepancy: 3500 } });
    shiftFindManyMock.mockResolvedValue([]);
  });

  it("returns the existing store summary and averages closed shift time after stored pauses", async () => {
    shiftFindManyMock.mockResolvedValueOnce([
      {
        openedAt: new Date("2026-08-10T09:00:00.000Z"),
        closedAt: new Date("2026-08-10T10:00:00.000Z"),
        pausedAt: null,
        pausedDurationSeconds: 20 * 60,
      },
    ]);

    const response = await GET();
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({
      data: {
        totalShifts: 12,
        openShifts: 2,
        totalDiscrepancy: 3500,
        avgDurationMinutes: 40,
      },
    });
    expect(requirePermissionMock).toHaveBeenCalledWith("shift", "read");
    expect(shiftCountMock).toHaveBeenNthCalledWith(1, { where: { storeId: "store-7" } });
    expect(shiftCountMock).toHaveBeenNthCalledWith(2, {
      where: { storeId: "store-7", status: "OPEN" },
    });
    expect(shiftAggregateMock).toHaveBeenCalledWith({
      where: { storeId: "store-7", discrepancy: { not: null } },
      _sum: { discrepancy: true },
    });
    expect(shiftFindManyMock).toHaveBeenCalledWith({
      where: { storeId: "store-7", status: "CLOSED", closedAt: { not: null } },
      select: {
        openedAt: true,
        closedAt: true,
        pausedAt: true,
        pausedDurationSeconds: true,
      },
    });
  });

  it("keeps historical closed shifts without pause data at their elapsed duration", async () => {
    shiftFindManyMock.mockResolvedValueOnce([
      {
        openedAt: new Date("2026-08-10T09:00:00.000Z"),
        closedAt: new Date("2026-08-10T10:00:00.000Z"),
        pausedAt: null,
        pausedDurationSeconds: null,
      },
    ]);

    const response = await GET();
    const body = await response.json();

    expect(body.data.avgDurationMinutes).toBe(60);
  });
});
