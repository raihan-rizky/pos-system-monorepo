import { describe, expect, it, vi } from "vitest";
import { cashReceived, getShiftCashSummary } from "../cash-summary";

const split = {
  status: "COMPLETED",
  paymentMethod: "CASH",
  total: 100_000,
  amountPaid: 110_000,
  change: 10_000,
  payments: [
    { method: "CASH", amount: 60_000 },
    { method: "TRANSFER", amount: 50_000 },
  ],
};
const dp = {
  status: "DP",
  paymentMethod: "CASH",
  total: 150_000,
  amountPaid: 40_000,
};
const legacy = {
  status: "COMPLETED",
  paymentMethod: "CASH",
  total: 80_000,
  amountPaid: 100_000,
};

describe("shift cash summary", () => {
  it("counts only net cash for split, DP, and legacy payments", () => {
    expect(cashReceived(split)).toBe(50_000);
    expect(cashReceived(dp)).toBe(40_000);
    expect(cashReceived(legacy)).toBe(80_000);
    expect(cashReceived({ ...legacy, paymentMethod: "TRANSFER" })).toBe(0);
  });

  it("limits the summary to this store and the shift's opening-to-close range", async () => {
    const openedAt = new Date("2026-06-22T00:00:00.000Z");
    const asOf = new Date("2026-06-22T05:00:00.000Z");
    const fixtures = [
      { ...split, storeId: "store-main", createdAt: new Date("2026-06-22T01:00:00.000Z") },
      { ...dp, storeId: "store-main", createdAt: new Date("2026-06-22T02:00:00.000Z") },
      { ...legacy, storeId: "store-main", createdAt: new Date("2026-06-22T03:00:00.000Z") },
      { ...legacy, storeId: "store-other", createdAt: new Date("2026-06-22T03:30:00.000Z") },
      { ...legacy, storeId: "store-main", createdAt: new Date("2026-06-22T05:01:00.000Z") },
      { ...legacy, status: "CANCELED", storeId: "store-main", createdAt: new Date("2026-06-22T04:00:00.000Z") },
    ];
    const findMany = vi.fn(async ({ where }: {
      where: {
        storeId: string;
        status: { in: string[] };
        createdAt: { gte: Date; lte: Date };
      };
    }) => fixtures.filter((row) =>
      row.storeId === where.storeId &&
      where.status.in.includes(row.status) &&
      row.createdAt >= where.createdAt.gte &&
      row.createdAt <= where.createdAt.lte
    ));
    const client = { transaction: { findMany } };

    const summary = await getShiftCashSummary(
      client as unknown as Parameters<typeof getShiftCashSummary>[0],
      { id: "shift-1", storeId: "store-main", openedAt, openingBalance: 100_000 },
      asOf,
    );

    expect(summary).toEqual({
      shiftId: "shift-1",
      openingBalance: 100_000,
      totalCashTransactions: 170_000,
      expectedBalance: 270_000,
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        storeId: "store-main",
        status: { in: ["COMPLETED", "DP"] },
        createdAt: { gte: openedAt, lte: asOf },
      },
      select: {
        total: true,
        amountPaid: true,
        status: true,
        paymentMethod: true,
        change: true,
        payments: { select: { method: true, amount: true } },
      },
    });
  });
});
