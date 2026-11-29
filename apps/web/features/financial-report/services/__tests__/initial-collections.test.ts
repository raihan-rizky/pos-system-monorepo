import { describe, expect, it, vi } from "vitest";
import { findInitialCollections } from "../initial-collections";

describe("findInitialCollections", () => {
  it("attributes an offline checkout to the captured payment date instead of the sync date", async () => {
    const captured = new Date("2026-11-29T16:59:59Z");
    const synced = new Date("2026-11-29T17:01:00Z");
    const bounds = { gte: new Date("2026-11-28T17:00:00Z"), lt: new Date("2026-11-29T17:00:00Z") };
    const findMany = vi.fn().mockResolvedValue([{
      id: "offline", invoiceDate: captured, createdAt: captured, status: "COMPLETED",
      paymentMethod: "CASH", total: 100, amountPaid: 100, change: 0,
      offlineSyncMetadata: { capturedAt: captured.toISOString() },
      payments: [{ method: "CASH", amount: 100, createdAt: synced }], debtPaymentLogs: [],
    }]);
    const client = { transaction: { findMany } } as unknown as Parameters<typeof findInitialCollections>[0];
    const rows = await findInitialCollections(client, "store-1", bounds);
    expect(rows[0].payments[0].createdAt).toEqual(captured);
    expect(findMany.mock.calls[0][0].where.OR).toContainEqual({ createdAt: bounds, paymentMethod: { not: "TEMPO" } });
  });

  it("loads all-time settlement amounts before the report filters collection dates", async () => {
    const bounds = { gte: new Date("2026-10-05T17:00:00Z"), lt: new Date("2026-10-06T17:00:00Z") };
    const findMany = vi.fn().mockResolvedValue([{
      id: "tx-tax", createdAt: new Date("2026-10-06T03:00:00Z"), status: "COMPLETED", paymentMethod: "CASH",
      total: "110000", amountPaid: "110000", change: "0", salesName: null, salesperson: null,
      payments: [{ method: "CASH", amount: "150000", createdAt: new Date("2026-10-06T03:00:00Z") }],
      debtPaymentLogs: [{ id: "next-day-settlement", amount: "10000", paymentMethod: "TRANSFER", createdAt: new Date("2026-10-07T03:00:00Z") }],
    }]);
    const client = { transaction: { findMany } } as unknown as Parameters<typeof findInitialCollections>[0];
    const rows = await findInitialCollections(client, "store-1", bounds);

    // Debt amounts must remain unfiltered even when their receipt falls outside
    // this report day; otherwise cumulative header payments become initial cash.
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        storeId: "store-1",
        OR: expect.arrayContaining([{ debtPaymentLogs: { some: { createdAt: bounds } } }]),
      }),
      select: expect.objectContaining({
        payments: {
          select: { method: true, amount: true, createdAt: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
        debtPaymentLogs: {
          select: { id: true, amount: true, paymentMethod: true, createdAt: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
      }),
    }));
    expect(rows[0]).toMatchObject({
      total: 110000, amountPaid: 110000, change: 0,
      payments: [{ method: "CASH", amount: 150000 }],
      debtPaymentLogs: [{ id: "next-day-settlement", amount: 10000 }],
    });
  });
});
