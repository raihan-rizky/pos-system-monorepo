import { describe, expect, it } from "vitest";
import { buildReceiptRevisionPreviewModel } from "../lib/receipt-preview-model";
import { compareReceiptSnapshots } from "../lib/receipt-comparison";
import { buildPrintingReceiptPresentation } from "../../printing-receipts/presentation";
import { receiptSnapshot as base, receiptItem as item } from "./receipt-change-fixture";
import type { ReceiptChangeRecord, ReceiptChangeSnapshot } from "../types";
import type { PrintingReceiptDocument } from "../../printing-receipts/types";

const revision = (before: ReceiptChangeSnapshot, after: ReceiptChangeSnapshot): ReceiptChangeRecord => ({
  id: "revision-exact", actorName: "Pemilik", createdAt: "2026-12-12T01:00:00Z", before, after,
});
const printingDocument: PrintingReceiptDocument = {
  customerName: "Pelanggan contoh", customerPhone: "", customerId: null, date: "2026-12-11", note: "Diambil sore",
  completionDate: "", completionTime: "", receiver: "", setter: "", signatory: "",
  lines: [{ id: "original-line", name: "Banner", material: "Flexi", quantity: 2, price: 20000, stockLink: null }],
};
const printingSnapshot = (document = printingDocument, subcategory = "SPANDUK"): ReceiptChangeSnapshot => ({
  ...base, printingReceipt: { number: "NT-SP-EXAMPLE", subcategory, document: document as unknown as NonNullable<ReceiptChangeSnapshot["printingReceipt"]>["document"] },
});

describe("model pratinjau struk historis", () => {
  it("mencocokkan isi baris percetakan yang tetap sama meski ID editor diganti", () => {
    const before = printingSnapshot();
    const after = printingSnapshot({ ...printingDocument, lines: [{ ...printingDocument.lines[0], id: "replacement-id" }] });
    expect(compareReceiptSnapshots(before, after)).toEqual([]);
  });

  it("menyertakan identitas bidang pada data lampiran percetakan", () => {
    const presentation = buildPrintingReceiptPresentation({
      id: "history", storeId: "store-a", number: "NT-EXAMPLE", revision: 1, subcategory: "PERCETAKAN",
      transactionId: "tx", createdAt: base.invoiceDate, updatedAt: base.invoiceDate, document: printingDocument,
    }, { total: base.total, amountPaid: base.amountPaid, status: base.status });
    const lines = presentation.appendixPages.flatMap(page => page.lines);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every(line => line.fieldKey === "supplemental-note")).toBe(true);
  });

  it("menggunakan nilai snapshot revisi terpilih tanpa mengubah sumbernya", () => {
    const record = revision(base, { ...base, note: "Kirim besok", total: 50000 });
    const original = structuredClone(record);
    const model = buildReceiptRevisionPreviewModel(record);
    expect(model.revisionId).toBe("revision-exact");
    expect(model.versions.before.snapshot).toEqual(base);
    expect(model.versions.after.snapshot).toEqual(record.after);
    expect(model.versions.before.available).toBe(true);
    expect(model.comparisonAvailable).toBe(true);
    expect(record).toEqual(original);
  });

  it("mengaitkan catatan sebelum dan sesudah ke bidang yang sama", () => {
    const model = buildReceiptRevisionPreviewModel(revision(base, { ...base, note: "Dikirim Sabtu sore" }));
    expect(model.changes).toEqual([expect.objectContaining({
      fieldKey: "note", before: "Ambil di toko", after: "Dikirim Sabtu sore", number: 1,
      beforeTargets: ["transaction:note"], afterTargets: ["transaction:note"], derived: false,
    })]);
  });

  it("mengikuti pasangan barang duplikat setelah urutannya berpindah", () => {
    const before = { ...base, items: [item, { ...item, quantity: 1, subtotal: 20000 }] };
    const after = { ...base, items: [{ ...item, quantity: 4, subtotal: 80000 }, item] };
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    expect(model.changes.find(change => change.fieldKey === "quantity")).toMatchObject({
      beforeTargets: ["item:1:quantity"], afterTargets: ["item:0:quantity"],
    });
    expect(model.changes.every(change => !change.afterTargets.includes("item:1:quantity"))).toBe(true);
  });

  it("tidak memasangkan baris ambigu dan tidak menandai sisi yang tidak memiliki barang", () => {
    const before = { ...base, items: [{ ...item, quantity: 1 }, { ...item, quantity: 2 }] };
    const after = { ...base, items: [{ ...item, quantity: 3 }, { ...item, quantity: 4 }] };
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    expect(model.changes.filter(change => change.kind === "removed").map(change => [change.beforeTargets, change.afterTargets])).toEqual([
      [["item:0"], []], [["item:1"], []],
    ]);
    expect(model.changes.filter(change => change.kind === "added").map(change => [change.beforeTargets, change.afterTargets])).toEqual([
      [[], ["item:0"]], [[], ["item:1"]],
    ]);
    expect(model.changeCount).toBe(4);
  });

  it("memisahkan perubahan harga dari total yang ikut berubah", () => {
    const after = { ...base, subtotal: 42000, total: 42000, items: [{ ...item, unitPrice: 21000, subtotal: 42000 }] };
    const model = buildReceiptRevisionPreviewModel(revision(base, after));
    expect(model.changeCount).toBe(1);
    expect(model.changes.find(change => change.fieldKey === "unitPrice")).toMatchObject({ derived: false, number: 1 });
    expect(model.changes.filter(change => change.derived)).toHaveLength(3);
    expect(model.changes.filter(change => change.derived).every(change => change.number === null)).toBe(true);
  });

  it("tetap menghitung perubahan total mandiri sebagai perubahan langsung", () => {
    const model = buildReceiptRevisionPreviewModel(revision(base, { ...base, total: 41000 }));
    expect(model.changeCount).toBe(1);
    expect(model.changes[0]).toMatchObject({ fieldKey: "total", derived: false, beforeTargets: ["totals:total"] });
  });

  it("menjaga rincian yang tidak tercetak tanpa memberi penanda pada bidang lain", () => {
    const model = buildReceiptRevisionPreviewModel(revision(base, { ...base, customerId: "different-customer" }));
    expect(model.changes).toEqual([expect.objectContaining({ fieldKey: "customerId", beforeTargets: [], afterTargets: [] })]);
    expect(model.changeCount).toBe(1);
  });

  it("tidak menebak nilai pada snapshot lama yang belum lengkap", () => {
    const incomplete = { ...base };
    delete (incomplete as Partial<ReceiptChangeSnapshot>).total;
    const model = buildReceiptRevisionPreviewModel(revision(incomplete, base));
    expect(model.versions.before).toMatchObject({ available: false, snapshot: null, issues: expect.arrayContaining(["total"]) });
    expect(model.versions.after).toMatchObject({ available: true, snapshot: base });
    expect(model.comparisonAvailable).toBe(false);
    expect(model.changes).toEqual([]);
  });

  it("mengadaptasi dokumen percetakan dan pembayaran dari snapshot yang sama", () => {
    const before = printingSnapshot();
    const after = { ...printingSnapshot({ ...printingDocument, note: "Kirim besok" }), amountPaid: 10000 };
    const record = revision(before, after);
    const original = structuredClone(record);
    const model = buildReceiptRevisionPreviewModel(record);
    expect(model.versions.after.printing?.receipt.document.note).toBe("Kirim besok");
    expect(model.versions.after.printing?.receipt.number).toBe("NT-SP-EXAMPLE");
    expect(model.versions.after.printing?.receipt.transactionId).toBeTruthy();
    expect(model.versions.after.printing?.payment).toMatchObject({ total: 40000, amountPaid: 10000, paymentMethod: "CASH" });
    expect(model.changes.find(change => change.fieldKey === "printingNote")).toMatchObject({ beforeTargets: ["printing:note"], afterTargets: ["printing:note"] });
    expect(record).toEqual(original);
  });

  it("memberi identitas penanda percetakan yang unik meski ID editor duplikat", () => {
    const line = printingDocument.lines[0];
    const before = printingSnapshot({ ...printingDocument, lines: [line, { ...line, name: "Poster", quantity: 1 }] });
    const after = printingSnapshot({ ...printingDocument, lines: [{ ...line, name: "Poster", quantity: 3 }, line] });
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    const ids = model.versions.before.printing?.receipt.document.lines.map(row => row.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(model.changes.find(change => change.fieldKey === "quantity")).toMatchObject({
      beforeTargets: ["printing:history-line-1-quantity"], afterTargets: ["printing:history-line-0-quantity"],
    });
  });

  it("menghubungkan catatan A5 yang dicetak di lampiran", () => {
    const before = printingSnapshot(printingDocument, "PERCETAKAN");
    const after = printingSnapshot({ ...printingDocument, note: "Kirim besok" }, "PERCETAKAN");
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    expect(model.changes.find(change => change.fieldKey === "printingNote")).toMatchObject({
      beforeTargets: ["printing-appendix:supplemental-note"], afterTargets: ["printing-appendix:supplemental-note"],
    });
  });

  it("mempertahankan sel percetakan yang memang belum diisi", () => {
    const blank = printingSnapshot({ ...printingDocument, lines: [{ ...printingDocument.lines[0], quantity: null, price: null }] });
    const model = buildReceiptRevisionPreviewModel(revision(blank, blank));
    expect(model.versions.before.available).toBe(true);
    expect(model.versions.before.printing?.receipt.document.lines[0]).toMatchObject({ quantity: null, price: null });
    expect(model.changeCount).toBe(0);
  });

  it("menolak format percetakan yang tidak dikenal tanpa mengganti bentuk notanya", () => {
    const unknown = printingSnapshot(printingDocument, "UNKNOWN");
    const model = buildReceiptRevisionPreviewModel(revision(unknown, base));
    expect(model.versions.before).toMatchObject({ format: "printing", available: false, printing: null, issues: ["printingReceipt.subcategory"] });
  });

  it("menangani lebar kolom historis yang tidak valid tanpa merusak versi lainnya", () => {
    const malformed = printingSnapshot({ ...printingDocument, columnWidths: "invalid" } as unknown as PrintingReceiptDocument);
    const model = buildReceiptRevisionPreviewModel(revision(malformed, printingSnapshot()));
    expect(model.versions.before).toMatchObject({ available: false, issues: ["printingReceipt.document.columnWidths"] });
    expect(model.versions.after.available).toBe(true);
    expect(model.comparisonAvailable).toBe(false);
  });

  it("menandai bidang percetakan yang tidak tersimpan tanpa mengisinya dari transaksi", () => {
    const document = { ...printingDocument };
    delete (document as Partial<PrintingReceiptDocument>).customerName;
    const model = buildReceiptRevisionPreviewModel(revision(printingSnapshot(document), printingSnapshot()));
    expect(model.versions.before).toMatchObject({ available: false, printing: null, issues: ["printingReceipt.document.customerName"] });
    expect(model.versions.after.printing?.receipt.document.customerName).toBe(printingDocument.customerName);
  });

  it("melaporkan perubahan dokumen tambahan yang belum punya bidang cetak", () => {
    const before = printingSnapshot({ ...printingDocument, deliveryInstructions: "Ambil sendiri" } as PrintingReceiptDocument);
    const after = printingSnapshot({ ...printingDocument, deliveryInstructions: "Kirim" } as PrintingReceiptDocument);
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    expect(model.versions.before.available).toBe(true);
    expect(model.unmappedDocumentChanges).toBe(true);
  });

  it("tidak melaporkan bidang tak dikenal ketika berpindah ke dokumen percetakan yang seluruhnya dikenali", () => {
    const model = buildReceiptRevisionPreviewModel(revision(base, printingSnapshot()));
    expect(model.versions.before).toMatchObject({ format: "regular", available: true });
    expect(model.versions.after).toMatchObject({ format: "printing", available: true });
    expect(model.changeCount).toBeGreaterThan(0);
    expect(model.unmappedDocumentChanges).toBe(false);
  });

  it("tidak menghitung pergantian ID editor dan lebar kolom sebagai perubahan isi", () => {
    const before = printingSnapshot();
    const after = printingSnapshot({ ...printingDocument, columnWidths: [30, 40], lines: [{ ...printingDocument.lines[0], id: "replacement-id" }] });
    const model = buildReceiptRevisionPreviewModel(revision(before, after));
    expect(model.comparisonAvailable).toBe(true);
    expect(model.changeCount).toBe(0);
    expect(model.unmappedDocumentChanges).toBe(false);
  });
});
