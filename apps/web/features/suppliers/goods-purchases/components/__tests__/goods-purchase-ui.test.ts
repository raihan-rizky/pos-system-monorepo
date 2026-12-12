import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function source(file: string) {
  return readFileSync(
    join(
      process.cwd(),
      "features/suppliers/goods-purchases/components",
      file,
    ),
    "utf8",
  );
}

const shell = readFileSync(
  join(
    process.cwd(),
    "features/suppliers/components/SupplierPageShell.tsx",
  ),
  "utf8",
);

describe("goods purchase supplier UI", () => {
  it("redirects the old purchase deep link into Daftar Belanja", () => {
    expect(shell).toContain('requestedTab === "goods-purchases") return "shopping"');
    expect(shell).toContain("ShoppingRequestList");
    expect(shell).not.toContain('onClick={() => setTab("goods-purchases")}');
  });

  it("requires an approved shopping list before showing item inputs", () => {
    const modal = source("GoodsPurchaseCreateModal.tsx");
    expect(modal).toContain("Pilih Daftar Belanja yang sudah disetujui");
    expect(modal).toContain("selectedRequest");
    expect(modal).toContain("approvedQty");
    expect(modal).toContain("Harga Produk Terbaru");
    expect(modal).toContain("Total pengeluaran");
    expect(modal).toContain("Ajukan Pembelian Barang");
    expect(modal).toContain(
      "Update HPP master ke harga ini saat pembelian disetujui",
    );
    expect(modal).toContain("LAMA");
    expect(modal).toContain("legacyConfirmed");
    expect(modal).toContain(
      "Saya paham ini Daftar Belanja lama, stok sudah berubah, dan expense lama akan diganti.",
    );
  });

  it("shows purchase detail fields", () => {
    const detail = source("GoodsPurchaseDetailModal.tsx");
    expect(detail).toContain("Daftar Belanja");
    expect(detail).toContain("Total pengeluaran");
    expect(detail).toContain("Alasan penolakan");
  });

  it("connects approved purchases to receiving history and comparison", () => {
    const comparison = source(
      "GoodsPurchaseReceivingComparisonModal.tsx",
    );

    expect(comparison).toContain("Dipesan");
    expect(comparison).toContain("Diterima");
    expect(comparison).toContain("Pending");
    expect(comparison).toContain("Sisa");
    expect(shell).toContain("initialGoodsPurchaseId");
    expect(shell).toContain(
      "/suppliers?tab=inbound-receipts&goodsPurchaseId=",
    );
  });

  it("adds a Penerimaan Barang tab for warehouse receipt work", () => {
    expect(shell).toContain('requestedTab === "inbound-receipts"');
    expect(shell).toContain("Penerimaan Barang");
    expect(shell).toContain("InboundReceiptTab");
  });

  it("reviews products individually and shows the pending counter", () => {
    const modal = source("GoodsPurchaseApprovalModal.tsx");
    expect(modal).toContain("Produk Belum Ada Aksi");
    expect(modal).toContain("Setujui");
    expect(modal).toContain("Edit");
    expect(modal).toContain("Hapus");
    expect(modal).toContain("Tambah Produk");
    expect(modal).toContain("useApproveGoodsPurchaseItem");
    expect(modal).toContain("useEditGoodsPurchaseItem");
    expect(modal).toContain("useRemoveGoodsPurchaseItem");
    expect(modal).toContain("useAddGoodsPurchaseItem");
  });

  it("confirms edits and removals of approved products", () => {
    const modal = source("GoodsPurchaseApprovalModal.tsx");
    expect(modal).toContain(
      "Barang ini sudah disetujui. Apakah ingin mengedit kembali?",
    );
    expect(modal).toContain(
      "Status akan kembali menjadi Belum Ada Aksi.",
    );
    expect(modal).toContain(
      "Produk yang sudah disetujui akan dihapus",
    );
  });

  it("handles the final approval result", () => {
    const modal = source("GoodsPurchaseApprovalModal.tsx");
    expect(modal).toContain("result.finalized");
  });

  it("gates owner decisions with separate permissions", () => {
    const list = readFileSync(
      join(process.cwd(), "features/suppliers/shopping-requests/components/ShoppingRequestList.tsx"),
      "utf8",
    );
    expect(list).toContain("supplier.goods_purchase.approve");
    expect(list).toContain("supplier.goods_purchase.reject");
    expect(list).toContain("canApprovePurchase");
    expect(list).toContain("canRejectPurchase");
  });

  it("lets an approver search and switch to a large unit in the same stock group", () => {
    const editor = source("GoodsPurchaseItemEditor.tsx");
    expect(editor).toContain("Cari produk atau SKU");
    expect(editor).toContain("item.stockGroupId");
    expect(editor).toContain("stockGroupId === item.stockGroupId");
    expect(editor).toContain("<optgroup");
  });
});
