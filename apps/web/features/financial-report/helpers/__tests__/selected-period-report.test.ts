import { describe, expect, it } from "vitest";
import { buildFinancialReport, type FinancialReportTransaction } from "../report-core";

const dateFrom = "2026-11-01";
const dateTo = "2026-11-29";
const start = new Date("2026-10-31T17:00:00Z");
const last = new Date("2026-11-29T16:59:59Z");
const after = new Date("2026-11-29T17:00:00Z");
const previous = new Date("2026-10-31T16:59:59Z");

function transaction(overrides: Partial<FinancialReportTransaction> = {}): FinancialReportTransaction {
  return {
    id: "period-nota", invoiceNumber: "N1", createdAt: start, status: "COMPLETED",
    paymentMethod: "CASH", total: 198, amountPaid: 198, discount: 20,
    items: [
      { productName: "A", quantity: 1, subtotal: 100, unitCost: 40 },
      { productName: "B", quantity: 1, subtotal: 100, unitCost: null },
    ],
    ...overrides,
  };
}

describe("selected dates in the financial report", () => {
  it("reconciles pre-tax sales and partial profit with the displayed period and trend", () => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [],
      transactions: [transaction({ tax: 18 })],
      manualIncome: [{ id: "manual", occurredAt: last, category: "ATK", amount: 10 }],
      inventoryLogs: [
        { type: "OUT", reason: "WASTE", quantity: 2, unitCost: 5, createdAt: last },
        { type: "OUT", reason: "USAGE", quantity: 1, unitCost: null, createdAt: start },
      ],
    });

    expect(report.summary).toMatchObject({ revenue: 190, grossProfit: 40, lossStokNet: 10 });
    expect(report.details).toMatchObject({
      sales: { invoiceNet: 180, tax: 18, discount: 20, manual: 10 },
      profit: { salesWithCost: 90, recordedCost: 40, salesWithoutCost: 90, missingStockCostCount: 1 },
    });
    expect(report.trend.points.reduce((total, point) => total + point.omzet, 0)).toBe(190);
    expect(report.trend.points.reduce((total, point) => total + point.labaKotor, 0)).toBe(40);
  });

  it("explains receipts by invoice date, while counting them by payment date", () => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [],
      transactions: [transaction()],
      collectionTransactions: [
        transaction({ payments: [{ method: "CASH", amount: 198, createdAt: start }] }),
        transaction({
          id: "old", createdAt: start, invoiceDate: previous, total: 30, amountPaid: 30,
          payments: [{ method: "CASH", amount: 30, createdAt: last }],
        }),
        transaction({
          id: "outside", total: 50, amountPaid: 50,
          payments: [{ method: "CASH", amount: 50, createdAt: after }],
        }),
      ],
      manualIncome: [{ id: "manual", occurredAt: last, category: "ATK", amount: 10 }],
    });
    expect(report.summary.collected).toBe(238);
    expect(report.details.collections).toMatchObject({
      periodInvoices: 198, earlierInvoices: 30, laterInvoices: 0, manualIncome: 10,
    });
  });

  it("keeps a settled DP in the historical closing balance until the payment date", () => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [], transactions: [],
      balanceTransactions: [
        transaction({
          id: "older-dp", createdAt: previous, invoiceDate: previous, total: 100, amountPaid: 100,
          payments: [{ method: "CASH", amount: 20, createdAt: previous }],
          debtPaymentLogs: [
            { id: "in", amount: 30, paymentMethod: "CASH", createdAt: last },
            { id: "out", amount: 50, paymentMethod: "CASH", createdAt: after },
          ],
        }),
        transaction({
          status: "DP", total: 80, amountPaid: 15,
          payments: [{ method: "CASH", amount: 15, createdAt: start }],
        }),
      ],
    });
    expect(report.summary.outstandingDp).toBe(115);
    expect(report.details.outstandingDp).toMatchObject({
      opening: 80, originated: 80, paid: 45, closing: 115, incompleteCount: 0,
    });
  });

  it("uses the effective date of manual receivable payments and exposes missing ledger history", () => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [], transactions: [], balanceTransactions: [],
      balanceManualReceivables: [
        {
          debtDate: new Date("2026-10-31T00:00:00Z"), amount: 100, amountPaid: 100,
          payments: [
            { amount: 60, method: "CASH", paidAt: new Date("2026-11-29T00:00:00Z"), createdAt: after },
            { amount: 40, method: "CASH", paidAt: new Date("2026-11-30T00:00:00Z"), createdAt: after },
          ],
        },
        { debtDate: new Date("2026-11-05T00:00:00Z"), amount: 20, amountPaid: 10, payments: [] },
      ],
    });
    expect(report.summary.receivableBalance).toBe(60);
    expect(report.details.receivables).toMatchObject({
      opening: 100, originated: 20, paid: 60, closing: 60, incompleteCount: 1,
    });
  });

  it("deducts a prepayment from new principal without moving its receipt into the selected period", () => {
    const report = buildFinancialReport({
      dateFrom, dateTo, shifts: [], transactions: [],
      balanceTransactions: [transaction({
        status: "DP", total: 100, amountPaid: 25,
        payments: [{ method: "CASH", amount: 25, createdAt: previous }],
      })],
    });
    expect(report.details.outstandingDp).toMatchObject({
      opening: 0, originated: 75, paid: 0, closing: 75, incompleteCount: 0,
    });
  });
});
