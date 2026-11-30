import { describe, expect, it, vi } from "vitest";
import { createEmptyPrintingReceiptDocument } from "@/features/printing-receipts/domain";

const findMany = vi.hoisted(() => vi.fn());
vi.mock("@pos/db", () => ({ db: { transaction: { findMany } } }));

import { captureMonthlyReceipts } from "../services/monthly-receipts";

describe("monthly receipt snapshots", () => {
  it("keeps the official printing layout and payment details without stock links", async () => {
    const date = new Date("2026-11-30T05:00:00.000Z");
    findMany.mockResolvedValue([{
      id: "invoice-1", invoiceNumber: "PRINT-1", invoiceDate: date, transactionCategory: "PERCETAKAN",
      printingSubcategory: "SPANDUK", paymentMethod: "TRANSFER", status: "DP",
      subtotal: 100, discount: 0, tax: 0, total: 100, amountPaid: 30, change: 0,
      store: { name: "Toko" }, payments: [{ method: "TRANSFER" }], items: [],
      printingReceipt: {
        id: "sheet-1", number: "PRINT-1", subcategory: "SPANDUK", revision: 2, createdAt: date, updatedAt: date,
        document: { ...createEmptyPrintingReceiptDocument(date), customerId: "private-id", lines: [{ id: "line-1", name: "Spanduk", material: "Flexi", quantity: 1, price: 100,
          stockLink: { productId: "private-stock", quantity: 1, unit: "m" } }] },
      },
    }]);

    const result = await captureMonthlyReceipts("shop", ["invoice-1"]);

    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { storeId: "shop", id: { in: ["invoice-1"] } } }));
    expect(result["invoice-1"]).toMatchObject({
      amountPaid: 30, payments: [{ method: "TRANSFER" }],
      printing: { subcategory: "SPANDUK", number: "PRINT-1", document: { customerId: null,
        lines: [{ name: "Spanduk", material: "Flexi", stockLink: null }] } },
    });
    expect(JSON.stringify(result)).not.toContain("private-stock");
  });
});
