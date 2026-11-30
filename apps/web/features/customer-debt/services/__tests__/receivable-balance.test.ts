import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transactionFindMany: vi.fn(),
  receivableFindMany: vi.fn(),
}));

vi.mock("@pos/db", () => ({
  db: {
    transaction: { findMany: mocks.transactionFindMany },
    customerReceivable: { findMany: mocks.receivableFindMany },
  },
}));

import { loadReceivableBalance, loadReceivableBreakdown } from "../receivable-balance";

const debtDate = new Date("2026-11-10T03:00:00Z");
const payment = { amount: 50_000, method: "CASH", paidAt: debtDate, createdAt: debtDate };
const tempo = {
  status: "COMPLETED", invoiceDate: debtDate, createdAt: debtDate, paymentMethod: "TEMPO",
  total: 300_000, amountPaid: 100_000, payments: [],
  debtPaymentLogs: [{ amount: 100_000, paymentMethod: "CASH", createdAt: debtDate }],
};

describe("loadReceivableBalance", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.transactionFindMany.mockResolvedValue([
      tempo,
    ]);
    mocks.receivableFindMany.mockResolvedValue([
      { debtDate, amount: 200_000, amountPaid: 50_000, payments: [payment] },
    ]);
  });

  it("loads only the requested store through the Jakarta as-of date", async () => {
    await expect(loadReceivableBalance("store-1", "2026-11-11")).resolves.toBe(350000);

    expect(mocks.transactionFindMany).toHaveBeenCalledWith({
      where: {
        storeId: "store-1",
        status: { in: ["COMPLETED", "DP"] },
        paymentMethod: "TEMPO",
        invoiceDate: { lt: new Date("2026-11-12T00:00:00+07:00") },
      },
      select: expect.objectContaining({ payments: expect.any(Object), debtPaymentLogs: expect.any(Object) }),
    });
    expect(mocks.receivableFindMany).toHaveBeenCalledWith({
      where: { storeId: "store-1", debtDate: { lte: new Date("2026-11-11T00:00:00Z") } },
      select: expect.objectContaining({ payments: expect.any(Object) }),
    });
  });

  it("counts Tempo DP and uses only payments through the chosen day", async () => {
    const issue = new Date("2026-11-10T00:00Z");
    const later = new Date("2026-11-12T00:00Z");
    mocks.transactionFindMany.mockResolvedValue([
      { status: "DP", invoiceDate: issue, createdAt: issue, paymentMethod: "TEMPO",
        total: 100_000, amountPaid: 40_000, payments: [],
        debtPaymentLogs: [{ amount: 40_000, paymentMethod: "CASH", createdAt: later }] },
    ]);
    mocks.receivableFindMany.mockResolvedValue([
      { debtDate: issue, amount: 200_000, amountPaid: 50_000,
        payments: [{ amount: 50_000, method: "TRANSFER", paidAt: later, createdAt: later }] },
    ]);

    await expect(loadReceivableBalance("store-1", "2026-11-11")).resolves.toBe(300_000);
    await expect(loadReceivableBalance("store-1", "2026-11-12")).resolves.toBe(210_000);
  });

  it("flags a missing payment trail instead of applying undated amounts to a historical balance", async () => {
    mocks.receivableFindMany.mockResolvedValue([{ debtDate, amount: 200_000, amountPaid: 50_000, payments: [] }]);
    await expect(loadReceivableBreakdown("store-1", "2026-11-11")).resolves.toEqual({
      nota: 200_000, manual: 200_000, total: 400_000, incompleteCount: 1,
    });
  });

  it("rejects an invalid as-of date before querying", async () => {
    await expect(loadReceivableBalance("store-1", "2026-02-30")).rejects.toThrow(RangeError);
    expect(mocks.transactionFindMany).not.toHaveBeenCalled();
    expect(mocks.receivableFindMany).not.toHaveBeenCalled();
  });
});
