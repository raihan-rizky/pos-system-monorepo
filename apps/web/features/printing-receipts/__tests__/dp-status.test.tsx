import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PrintingReceiptView } from "../components/PrintingReceiptView";
import { buildPrintingReceiptPages, getPrintingReceiptPageFields, type PrintingReceiptPayment } from "../layout";
import type { PrintingReceipt, PrintingSubcategory } from "../types";

const makeReceipt = (subcategory: PrintingSubcategory, transactionId: string | null = "sale"): PrintingReceipt => ({
  id: "receipt-dp",
  storeId: "store",
  subcategory,
  number: "CT-20261202-000001",
  revision: 1,
  document: {
    customerName: "CV Sinar Media",
    customerPhone: "081234567890",
    customerId: null,
    date: "2026-12-02",
    note: "",
    completionDate: "",
    completionTime: "",
    receiver: "",
    setter: "",
    signatory: "",
    lines: [],
  },
  transactionId,
  createdAt: "2026-12-02T03:00:00.000Z",
  updatedAt: "2026-12-02T03:00:00.000Z",
});

const dpTransaction: PrintingReceiptPayment = {
  total: 450_000,
  amountPaid: 325_000,
  status: "DP",
  paymentMethod: "CASH",
  payments: [{ method: "CASH" }],
};

describe("status DP pada nota Percetakan", () => {
  it.each(["SPANDUK", "PERCETAKAN", "PLAT", "STEMPEL", "PRINT"] as const)("menampilkan status DP di header nota %s", subcategory => {
    const receipt = makeReceipt(subcategory);
    const page = buildPrintingReceiptPages(receipt)[0];
    const fields = getPrintingReceiptPageFields(receipt, page, dpTransaction);
    const statusField = fields.find(field => field.key === "paymentStatus");

    expect(statusField).toMatchObject({
      label: "Status pembayaran",
      value: "Status pembayaran: DP · Belum lunas",
      bold: true,
    });
    expect(statusField!.y + statusField!.height).toBeLessThanOrEqual(page.table.y);

    const html = renderToStaticMarkup(<PrintingReceiptView receipt={receipt} transaction={dpTransaction} />);
    expect(html).toContain('aria-label="Status pembayaran"');
    expect(html).toContain("Status pembayaran: DP · Belum lunas");
    expect(html).not.toContain('aria-label="Status nota: DP');
  });

  it("tidak memberi label DP pada nota lunas atau draft", () => {
    const completed = makeReceipt("PERCETAKAN");
    const completedFields = getPrintingReceiptPageFields(completed, buildPrintingReceiptPages(completed)[0], {
      ...dpTransaction,
      amountPaid: dpTransaction.total,
      status: "COMPLETED",
    });
    const draft = makeReceipt("PERCETAKAN", null);
    const draftFields = getPrintingReceiptPageFields(draft, buildPrintingReceiptPages(draft)[0]);

    expect(completedFields.some(field => field.key === "paymentStatus")).toBe(false);
    expect(draftFields.some(field => field.key === "paymentStatus")).toBe(false);
  });

  it("menghitung sisa pembayaran untuk badge DP di daftar nota", async () => {
    const presentationModule = await import("../presentation") as typeof import("../presentation") & {
      getPrintingReceiptListPaymentStatus?: (transaction: { status: string; total: number; amountPaid: number }) => { label: string; balance: number } | null;
    };
    const getListPaymentStatus = presentationModule.getPrintingReceiptListPaymentStatus;

    expect(getListPaymentStatus?.({ status: "DP", total: 450_000, amountPaid: 325_000 })).toEqual({ label: "DP", balance: 125_000 });
    expect(getListPaymentStatus?.({ status: "COMPLETED", total: 450_000, amountPaid: 450_000 })).toBeNull();
  });
});
