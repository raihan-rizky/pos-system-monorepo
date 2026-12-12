import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReceiptRevisionPreview } from "../components/ReceiptRevisionPreview";
import { ReceiptSnapshotSheet } from "../components/ReceiptSnapshotSheet";
import { PrintingReceiptView } from "../../printing-receipts/components/PrintingReceiptView";
import { buildReceiptRevisionPreviewModel } from "../lib/receipt-preview-model";
import { receiptChanges, receiptSnapshot } from "./receipt-change-fixture";
import type { ReceiptChangeRecord } from "../types";

const store = { name: "TOKO CONTOH", address: "Alamat toko contoh", phone: "000000" };
const close = () => undefined;
const render = (props: Partial<React.ComponentProps<typeof ReceiptRevisionPreview>> = {}) => renderToStaticMarkup(
  <ReceiptRevisionPreview changes={receiptChanges} initialChangeId="revision-1" onClose={close} store={store} {...props} />,
);

describe("pratinjau struk revisi", () => {
  it("membuka revisi yang diminta dan menampilkan faktur dari snapshot sesudahnya", () => {
    const html = render();
    expect(html).toContain("Pratinjau perubahan nota");
    expect(html).toContain("FAKTUR PENJUALAN");
    expect(html).toContain("TOKO CONTOH");
    expect(html).toContain("Ambil pukul 16.00");
    expect(html).toContain('value="revision-1" selected=""');
    expect(html).toContain('data-preview-side="after"');
    expect(html).toContain("Tandai perubahan");
    expect(html).not.toContain("Cetak Invoice");
    expect(html).not.toContain("Simpan perubahan");
  });

  it("memilih snapshot sebelum revisi tanpa mengambil nota terkini", () => {
    const html = render({ initialChangeId: "revision-2", initialSide: "before" });
    expect(html).toContain('data-preview-side="before"');
    expect(html).toContain('data-receipt-target="item:0:quantity">2');
    expect(html).toContain("Ambil pukul 16.00");
    expect(html).not.toContain('data-receipt-target="item:0:quantity">3');
  });

  it("menghubungkan ringkasan dengan target rincian yang tepat", () => {
    const html = render();
    expect(html).toContain('data-preview-change="transaction:note"');
    expect(html).toContain('data-receipt-target="transaction:note"');
    expect(html).toContain("Ambil di toko");
    expect(html).toContain("Sesudah");
    expect(html).toContain("Sebelum");
  });

  it("tidak mengganti ID revisi yang hilang dengan revisi terbaru", () => {
    const html = render({ initialChangeId: "missing" });
    expect(html).toContain("Revisi yang diminta tidak ditemukan");
    expect(html).not.toContain("FAKTUR PENJUALAN");
    expect(html).not.toContain('data-receipt-target="item:0:quantity"');
  });

  it("menjelaskan bila belum ada perubahan tersimpan", () => {
    const html = render({ changes: [], initialChangeId: undefined });
    expect(html).toContain("Belum ada perubahan nota yang tercatat");
    expect(html).not.toContain("FAKTUR PENJUALAN");
  });

  it("menunjukkan data historis yang belum lengkap tanpa menambalnya", () => {
    const missing = { ...receiptSnapshot, total: undefined } as unknown as typeof receiptSnapshot;
    const changes = [{ ...receiptChanges[0], before: missing }];
    const html = render({ changes, initialSide: "before" });
    expect(html).toContain("Pratinjau versi ini belum tersedia");
    expect(html).toContain("Data versi ini belum lengkap");
    expect(html).not.toContain("FAKTUR PENJUALAN");
    expect(render({ changes, initialSide: "after" })).toContain("FAKTUR PENJUALAN");
  });

  it("tetap menampilkan perubahan yang tidak memiliki tempat pada struk", () => {
    const changes = [{ ...receiptChanges[0], after: { ...receiptSnapshot, customerId: "different" } }];
    expect(render({ changes })).toContain("Rincian ini tidak tercetak pada struk");
  });

  it("memisahkan angka total yang ikut berubah dari perubahan langsung", () => {
    const html = render({ initialChangeId: "revision-2" });
    expect(html).toContain("Total yang ikut berubah");
    expect(html).toContain("Perubahan pada revisi ini");
  });

  it("membawa tautan rincian untuk revisi yang sedang dipratinjau", () => {
    const html = render({ fullRevisionHref: id => `/history/receipt-changes/tx?change=${id}` });
    expect(html).toContain('href="/history/receipt-changes/tx?change=revision-1"');
    expect(html).toContain("Buka rincian perubahan");
    expect(html).toContain("Tampilan toko mengikuti pengaturan saat ini");
  });
});

describe("lembar faktur historis", () => {
  it("menyajikan identitas dan nilai tersimpan dengan anchor per barang", () => {
    const html = renderToStaticMarkup(<ReceiptSnapshotSheet snapshot={receiptSnapshot} store={store} />);
    expect(html).toContain("INV/DEMO/0042");
    expect(html).toContain("Pelanggan contoh");
    expect(html).toContain('data-receipt-target="item:0:unitPrice"');
    expect(html).toContain('data-receipt-target="totals:total"');
    expect(html).toContain('data-receipt-target="payments:amountPaid"');
    expect(html).toContain("40.000");
    expect(html).toContain("Alamat toko contoh");
  });

  it("menjaga anchor baris yang dihapus dan ditambah, walau nama barang sama", () => {
    const snapshot = { ...receiptSnapshot, items: [...receiptSnapshot.items, ...receiptSnapshot.items] };
    const html = renderToStaticMarkup(<ReceiptSnapshotSheet snapshot={snapshot} store={store} />);
    expect(html).toContain('data-receipt-target="item:0"');
    expect(html).toContain('data-receipt-target="item:1"');
    expect(html).toContain('data-receipt-target="item:1:quantity"');
  });

  it("tidak mengarang alamat dan nomor telepon ketika identitas toko belum dimuat", () => {
    const html = renderToStaticMarkup(<ReceiptSnapshotSheet snapshot={receiptSnapshot} />);
    expect(html).toContain("Identitas toko belum dimuat");
    expect(html).not.toContain("0254");
  });

  it("menyediakan anchor lampiran percetakan tanpa mengaktifkan editor", () => {
    const printingReceipt = { number: "NT-CONTOH", subcategory: "PERCETAKAN", document: {
      customerName: "Contoh", customerPhone: "", customerId: null, date: "2026-12-12", note: "Keterangan lampiran",
      completionDate: "", completionTime: "", receiver: "", setter: "", signatory: "",
      lines: [{ id: "one", name: "Cetak contoh", material: "Kertas", quantity: 2, price: 20000, stockLink: null }],
    } };
    const snapshot = { ...receiptSnapshot, printingReceipt };
    const record: ReceiptChangeRecord = { ...receiptChanges[0], before: snapshot, after: snapshot };
    const printing = buildReceiptRevisionPreviewModel(record).versions.after.printing!;
    const html = renderToStaticMarkup(<PrintingReceiptView receipt={printing.receipt} transaction={printing.payment} />);
    expect(html).toContain('data-receipt-appendix-field="supplemental-note"');
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain("<input");
  });
});
