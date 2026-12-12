import { describe, expect, it } from "vitest";
import { describeReceiptChange } from "../lib/receipt-change-description";
import { receiptItem, receiptSnapshot } from "./receipt-change-fixture";

describe("kategori perubahan nota", () => {
  it("membedakan perubahan jumlah dari perubahan harga meski total ikut naik", () => {
    const result = describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot, subtotal: 60000, total: 60000,
      items: [{ ...receiptItem, quantity: 3, subtotal: 60000 }],
    });
    expect(result.sections).toEqual(["products"]);
    expect(result.totalBefore).toBe(40000);
    expect(result.totalAfter).toBe(60000);
  });

  it("mengelompokkan harga tanpa menganggap barang baru", () => {
    const result = describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot, subtotal: 50000, total: 50000,
      items: [{ ...receiptItem, unitPrice: 25000, appliedUnitPrice: 25000, subtotal: 50000 }],
    });
    expect(result.sections).toEqual(["pricing"]);
  });

  it("mencatat setiap bagian pada revisi gabungan hanya satu kali", () => {
    const result = describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot, customerName: "Pelanggan berikutnya", note: "Dikirim besok",
      paymentMethod: "TRANSFER", amountPaid: 30000, discount: 5000,
      taxRate: 10, tax: 3500, total: 38500,
    });
    expect(result.sections).toEqual(["pricing", "payments", "customer", "note", "tax"]);
    expect(result.summary).toContain("Harga & diskon");
    expect(result.summary).toContain("Catatan");
  });

  it("menggunakan rincian nota untuk nomor, tanggal, dan Sales", () => {
    expect(describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot, invoiceNumber: "INV-BARU", invoiceDate: "2026-12-12T03:00:00Z", salesName: "Naya",
    }).sections).toEqual(["document"]);
  });

  it("menandai item yang ditambah dan dihapus tanpa duplikasi kategori", () => {
    const result = describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot,
      items: [{ ...receiptItem, productId: "lain", productName: "Buku" }],
    });
    expect(result.sections).toEqual(["products"]);
  });

  it("mengabaikan perubahan urutan item dan pembayaran yang isinya sama", () => {
    const second = { ...receiptItem, productId: "second", productName: "Stiker" };
    const payments = [{ method: "CASH", amount: 10000 }, { method: "TRANSFER", amount: 30000 }];
    expect(describeReceiptChange(
      { ...receiptSnapshot, items: [receiptItem, second], payments },
      { ...receiptSnapshot, items: [second, receiptItem], payments: [...payments].reverse() },
    ).sections).toEqual([]);
  });

  it("tidak menganggap penggantian ID baris dan lebar kolom sebagai revisi isi", () => {
    const printingReceipt = {
      number: "NT-PC-1", subcategory: "PERCETAKAN",
      document: { lines: [{ id: "line-1", name: "Poster", quantity: 1, price: 40000 }], columnWidths: [50, 20] },
    };
    expect(describeReceiptChange(
      { ...receiptSnapshot, printingReceipt },
      { ...receiptSnapshot, printingReceipt: { ...printingReceipt,
        document: { lines: [{ id: "new-id", name: "Poster", quantity: 1, price: 40000 }], columnWidths: [55, 15] },
      } },
    ).sections).toEqual([]);
  });

  it("mencatat baris percetakan tambahan sebagai produk dan rincian nota", () => {
    const printingReceipt = { number: "NT-PC-1", subcategory: "PERCETAKAN", document: { lines: [] } };
    expect(describeReceiptChange(
      { ...receiptSnapshot, printingReceipt },
      { ...receiptSnapshot, printingReceipt: { ...printingReceipt,
        document: { lines: [{ id: "line-1", name: "Poster", quantity: 1, price: 40000 }] },
      } },
    ).sections).toEqual(["products", "document"]);
  });

  it("menggolongkan pajak tanpa menyebut total turunan sebagai harga", () => {
    expect(describeReceiptChange(receiptSnapshot, {
      ...receiptSnapshot, tax: 4000, taxRate: 10, total: 44000,
    }).sections).toEqual(["tax"]);
  });

  it("tetap menggolongkan perubahan nilai total langsung", () => {
    expect(describeReceiptChange(receiptSnapshot, { ...receiptSnapshot, total: 42000 }).sections).toEqual(["pricing"]);
  });

  it("tidak menghilangkan perubahan dokumen yang belum mempunyai kategori khusus", () => {
    const printingReceipt = { number: "NT-PC-1", subcategory: "PERCETAKAN", document: { lines: [], deliveryInstruction: "Ambil" } };
    const result = describeReceiptChange(
      { ...receiptSnapshot, printingReceipt },
      { ...receiptSnapshot, printingReceipt: { ...printingReceipt, document: { lines: [], deliveryInstruction: "Kirim" } } },
    );
    expect(result.sections).toEqual(["document"]);
    expect(result.summary).toBe("Rincian nota");
  });
});
