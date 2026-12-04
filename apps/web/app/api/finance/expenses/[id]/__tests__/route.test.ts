import { beforeEach, describe, expect, it, vi } from "vitest";

const requirePermissionMock = vi.hoisted(() => vi.fn());
const handleAuthErrorMock = vi.hoisted(() => vi.fn());
const expenseFindFirstMock = vi.hoisted(() => vi.fn());
const expenseUpdateMock = vi.hoisted(() => vi.fn());
const transactionFindFirstMock = vi.hoisted(() => vi.fn());
const activityCreateManyMock = vi.hoisted(() => vi.fn().mockResolvedValue({ count: 1 }));

vi.mock("@/lib/rbac/guard", () => ({
  requireRole: requirePermissionMock, requirePermission: requirePermissionMock,
  handleAuthError: handleAuthErrorMock,
}));

vi.mock("@pos/db", () => ({
  db: {
    expense: {
      findFirst: expenseFindFirstMock,
      update: expenseUpdateMock,
    },
    transaction: { findFirst: transactionFindFirstMock },
    $transaction: async (run: (tx: unknown) => unknown) => run({
      expense: { findFirst: expenseFindFirstMock, update: expenseUpdateMock },
      transaction: { findFirst: transactionFindFirstMock },
      transactionActivity: { createMany: activityCreateManyMock },
      $queryRaw: async () => [{ id: "expense-1" }],
    }),
  },
}));

import { DELETE, PATCH } from "../route";

describe("invoice-linked expenses", () => {
  const context = { params: Promise.resolve({ id: "expense-1" }) };
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({ id: "owner-1", storeId: "store-1" });
    handleAuthErrorMock.mockReturnValue(null);
    const expense = {
      id: "expense-1", deletedAt: null, shoppingRequestId: null, goodsPurchaseId: null, attachmentUrl: null,
      transactionId: "tx-1", category: "SUPPLIES", amount: 10000, changeAmount: 0,
      occurredAt: new Date("2026-06-30T17:00:00.000Z"), applicantName: "Lama", description: null,
    };
    expenseFindFirstMock.mockImplementation(async () => ({ ...expense }));
    expenseUpdateMock.mockImplementation(async ({ data }) => Object.assign(expense, data));
    transactionFindFirstMock.mockImplementation(async ({ where }) => ({ id: where.id, invoiceNumber: "INV-" + where.id }));
  });

  it("records a relink separately on the previous invoice and the new one", async () => {
    const response = await PATCH(new Request("http://localhost/api/finance/expenses/expense-1", {
      method: "PATCH",
      body: JSON.stringify({
        applicantName: "Baru", category: "SUPPLIES", amount: 30000, changeAmount: 0,
        occurredAt: "2026-07-01", transactionId: "tx-2",
      }),
    }), context);
    expect(response.status).toBe(200);
    const activity = activityCreateManyMock.mock.calls.flatMap(([args]) => args.data);
    expect(activity).toEqual([
      expect.objectContaining({ transactionId: "tx-1", kind: "transaction.expense-detached" }),
      expect.objectContaining({ transactionId: "tx-2", kind: "transaction.expense-attached" }),
    ]);
  });

  it("records a deletion only once while retaining the invoice reference", async () => {
    const remove = () => DELETE(new Request("http://localhost/api/finance/expenses/expense-1", { method: "DELETE" }), context);
    expect((await remove()).status).toBe(200);
    expect((await remove()).status).toBe(200);
    const activity = activityCreateManyMock.mock.calls.flatMap(([args]) => args.data);
    expect(activity).toEqual([expect.objectContaining({ transactionId: "tx-1", kind: "transaction.expense-removed" })]);
  });
});

describe("automatic expenses", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({ id: "owner-1", storeId: "store-1" });
    handleAuthErrorMock.mockReturnValue(null);
    expenseFindFirstMock.mockResolvedValue({
      id: "expense-1",
      deletedAt: null,
      shoppingRequestId: "request-1",
      goodsPurchaseId: "purchase-1",
    });
  });

  it("rejects editing an expense created from a goods purchase", async () => {
    const response = await PATCH(
      new Request("http://localhost/api/finance/expenses/expense-1", {
        method: "PATCH",
        body: JSON.stringify({
          applicantName: "Nama Baru",
          category: "SUPPLIES",
          amount: 10000,
          changeAmount: 0,
          occurredAt: "2026-07-01",
        }),
      }),
      { params: Promise.resolve({ id: "expense-1" }) },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        message: expect.stringContaining("Pembelian Barang"),
      }),
    );
    expect(expenseUpdateMock).not.toHaveBeenCalled();
  });

  it("rejects deleting an expense created from a goods purchase", async () => {
    const response = await DELETE(
      new Request("http://localhost/api/finance/expenses/expense-1", {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: "expense-1" }) },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual(
      expect.objectContaining({
        message: expect.stringContaining("Pembelian Barang"),
      }),
    );
    expect(expenseUpdateMock).not.toHaveBeenCalled();
  });
});
