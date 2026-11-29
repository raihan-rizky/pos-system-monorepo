import { beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH } from "../route";

const requirePermissionMock = vi.hoisted(() => vi.fn());
const handleAuthErrorMock = vi.hoisted(() => vi.fn());
const shiftFindFirstMock = vi.hoisted(() => vi.fn());
const shiftUpdateMock = vi.hoisted(() => vi.fn());
const transactionFindManyMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rbac/guard", () => ({
  requirePermission: requirePermissionMock,
  handleAuthError: handleAuthErrorMock,
}));

vi.mock("@pos/db", () => ({
  db: {
    cashierShift: {
      findFirst: shiftFindFirstMock,
      update: shiftUpdateMock,
    },
    transaction: {
      findMany: transactionFindManyMock,
    },
  },
  Prisma: {},
}));

vi.mock("@/lib/logger", () => ({
  getLogger: () => ({ error: vi.fn() }),
}));

const openedAt = new Date("2026-06-22T00:00:00.000Z");
const closedAt = new Date("2026-06-22T05:00:00.000Z");

function makeClosedShift(overrides: Record<string, unknown> = {}) {
  return {
    id: "shift-1",
    cashierId: "cashier-1",
    storeId: "store-main",
    status: "CLOSED",
    openedAt,
    closedAt,
    openingBalance: 100000,
    closingBalance: 180000,
    expectedBalance: 190000,
    discrepancy: -10000,
    note: null,
    ...overrides,
  };
}

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/shifts/shift-1", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function patch(body: unknown) {
  return PATCH(makeRequest(body), { params: Promise.resolve({ id: "shift-1" }) });
}

describe("PATCH /api/shifts/[id]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    transactionFindManyMock.mockReset();
    requirePermissionMock.mockResolvedValue({ id: "cashier-1", storeId: "store-main" });
    handleAuthErrorMock.mockReturnValue(null);
    shiftFindFirstMock.mockResolvedValue(makeClosedShift());
    shiftUpdateMock.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
      ...makeClosedShift(),
      ...data,
    }));
    transactionFindManyMock.mockResolvedValue([]);
  });

  it("adjusts the stored historical cash snapshot when correcting the opening balance", async () => {
    transactionFindManyMock.mockResolvedValueOnce([
      { status: "COMPLETED", paymentMethod: "CASH", total: 900000, amountPaid: 900000 },
    ]);

    const response = await patch({ openingBalance: 110000 });

    expect(response.status).toBe(200);
    expect(shiftUpdateMock.mock.calls[0][0].data).toMatchObject({
      openingBalance: 110000,
      expectedBalance: 200000,
      discrepancy: -20000,
    });
    expect(transactionFindManyMock).not.toHaveBeenCalled();
  });

  it("preserves the expected balance when correcting only the physical closing cash", async () => {
    transactionFindManyMock.mockResolvedValueOnce([
      { status: "COMPLETED", paymentMethod: "CASH", total: 900000, amountPaid: 900000 },
    ]);

    const response = await patch({ closingBalance: 200000 });

    expect(response.status).toBe(200);
    expect(shiftUpdateMock.mock.calls[0][0].data).toMatchObject({
      closingBalance: 200000,
      expectedBalance: 190000,
      discrepancy: 10000,
    });
    expect(transactionFindManyMock).not.toHaveBeenCalled();
  });

  it("reconstructs a legacy expected balance from split cash within the stored close time", async () => {
    shiftFindFirstMock.mockResolvedValueOnce(makeClosedShift({ expectedBalance: null }));
    transactionFindManyMock.mockResolvedValueOnce([
      {
        status: "COMPLETED",
        paymentMethod: "CASH",
        total: 100000,
        amountPaid: 110000,
        change: 10000,
        payments: [
          { method: "CASH", amount: 60000 },
          { method: "TRANSFER", amount: 50000 },
        ],
      },
      {
        status: "DP",
        paymentMethod: "CASH",
        total: 150000,
        amountPaid: 40000,
        change: 0,
        payments: [],
      },
    ]);

    const response = await patch({ closingBalance: 180000 });

    expect(response.status).toBe(200);
    expect(shiftUpdateMock.mock.calls[0][0].data).toMatchObject({
      expectedBalance: 190000,
      discrepancy: -10000,
    });
    expect(transactionFindManyMock.mock.calls[0][0].where).toMatchObject({
      storeId: "store-main",
      status: { in: ["COMPLETED", "DP"] },
      createdAt: { gte: openedAt, lte: closedAt },
    });
  });

  it("does not recalculate cash for a note-only correction", async () => {
    shiftFindFirstMock.mockResolvedValueOnce(makeClosedShift({ expectedBalance: null }));

    const response = await patch({ note: "Pemeriksaan ulang" });

    expect(response.status).toBe(200);
    expect(shiftUpdateMock.mock.calls[0][0].data).toEqual({ note: "Pemeriksaan ulang" });
    expect(transactionFindManyMock).not.toHaveBeenCalled();
  });

  it("does not access shift or transaction data when shift.update is denied", async () => {
    requirePermissionMock.mockRejectedValueOnce(new Error("denied"));
    handleAuthErrorMock.mockReturnValueOnce(new Response(null, { status: 403 }));

    const response = await patch({ openingBalance: 110000 });

    expect(response.status).toBe(403);
    expect(requirePermissionMock).toHaveBeenCalledWith("shift", "update");
    expect(shiftFindFirstMock).not.toHaveBeenCalled();
    expect(transactionFindManyMock).not.toHaveBeenCalled();
    expect(shiftUpdateMock).not.toHaveBeenCalled();
  });
});
