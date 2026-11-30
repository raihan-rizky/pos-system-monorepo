import { describe, expect, it, vi } from "vitest";
import { buildFinancialReport } from "../report-core";
import type { FinancialReportTransaction } from "../report-core";

describe("financial report evidence", () => {
  it("retains the same discounted sale and HPP amounts at invoice and line level", () => {
    const day = new Date("2026-11-23T05:00:00Z");
    const transaction: FinancialReportTransaction = {
      id: "invoice-one", invoiceNumber: "INV-001", createdAt: day, invoiceDate: day,
      status: "COMPLETED", paymentMethod: "CASH", total: 110, tax: 10,
      amountPaid: 110, change: 0, discount: 20,
      items: [
        { productId: "one", productName: "Kertas", quantity: 1, subtotal: 60, unitCost: 30 },
        { productId: "two", productName: "Penjilidan", quantity: 1, subtotal: 60, unitCost: null },
      ],
    };
    const onEvidence = vi.fn();
    const result = buildFinancialReport({
      dateFrom: "2026-11-01", dateTo: "2026-11-30", transactions: [transaction], shifts: [], onEvidence,
    });

    expect(result.summary).toMatchObject({ revenue: 100, grossProfit: 20 });
    expect(onEvidence).toHaveBeenCalledWith("invoice", {
      id: "invoice-one", label: "INV-001", date: "2026-11-23", amount: 100,
      receiptType: "UNKNOWN",
      lines: [{ label: "Kertas", revenue: 50, cost: 30 }, { label: "Penjilidan", revenue: 50, cost: null }],
    });
  });
});
