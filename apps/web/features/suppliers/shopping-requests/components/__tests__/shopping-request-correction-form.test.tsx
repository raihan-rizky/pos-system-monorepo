import type { ReactElement } from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ values: [] as any[], index: 0 }));
const preview = vi.hoisted(() => vi.fn()); const save = vi.hoisted(() => vi.fn());
vi.mock("react", async () => ({ ...await vi.importActual<typeof import("react")>("react"), useEffect: () => {}, useRef: () => ({ current: null }), useState: (initial: any) => {
  const i = state.index++; if (!(i in state.values)) state.values[i] = typeof initial === "function" ? initial() : initial;
  return [state.values[i], (value: any) => { state.values[i] = typeof value === "function" ? value(state.values[i]) : value; }];
} }));
vi.mock("../../hooks/useShoppingRequestCorrection", () => ({ usePreviewCorrection: () => ({ mutateAsync: preview, isPending: false }), useSaveCorrection: () => ({ mutateAsync: save, isPending: false }) }));
vi.mock("@pos/ui", () => ({ Button: () => null, Modal: () => null }));
vi.mock("@/features/suppliers/components/SupplierSelector", () => ({ SupplierSelector: () => null }));
vi.mock("../ProductAutocomplete", () => ({ ProductAutocomplete: () => null }));
import { CorrectionImpact, ShoppingRequestCorrectionForm } from "../ShoppingRequestCorrectionModal";
import { InboundPaymentFields } from "@/features/inventory-management/components/InboundPaymentFields";
const editor = { requestId: "r1", purchaseId: "p1", totalAmount: "700.00", version: "v1", header: { name: "Kertas", number: "DB-1", businessDate: "2026-11-01", supplierId: null, requestedByName: "Rina", note: null }, items: [{ clientLineKey: "line1", requestItemId: "ri1", purchaseItemId: "pi1", productId: "pr1", productName: "Kertas A4", sku: "A4", unit: "rim", requestedQty: 10, approvedQty: 10, orderedQty: 10, unitPrice: "100.00", receipts: [{ receiptLineId: "receipt1", receivedQty: 7 }], catalogCostPrice: "100.00", catalogSalePrice: "120.00", catalogUpdatedAt: "2026-11-01T00:00:00Z" }], payment: { method: "TRANSFER" as const, dueDate: null, sources: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE" as const, amount: "700.00", paidAt: "2026-11-01" }], allocations: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE" as const, amount: "700.00", method: "TRANSFER" as const }] }, pendingReceipts: [] };
function nodes(node: unknown): ReactElement<any>[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== "object" || !("props" in node)) return [];
  const n = node as ReactElement<any>; return [n, ...nodes(n.props.children)];
}
function text(n: any): string { return typeof n === "string" ? n : Array.isArray(n) ? n.map(text).join("") : n?.props ? text(n.props.children) : ""; }
function render(data = editor, initialSection: "details" | "payment" = "details", onReload?: () => Promise<typeof editor>) { state.index = 0; return nodes(ShoppingRequestCorrectionForm({ editor: data, onClose: vi.fn(), initialSection, onReload })); }
function input(label: string) { return render().find(n => n.props["aria-label"] === label)!; }
function action(tree: ReactElement<any>[], label: string) {
  return tree.find(n => n.type === "button" && (n.props["aria-label"] ?? text(n)) === label)!;
}
async function submit() { await render().find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} }); }
beforeEach(() => { state.values = []; preview.mockReset(); save.mockReset(); preview.mockResolvedValue({ version: "v1", oldTotal: "700.00", newTotal: "500.00", paid: "700.00", overpaid: "200.00", stock: [{ productId: "pr1", baseDelta: -2, unit: "rim" }], affectedDates: ["2026-11-01"], changes: [{ field: "receivedQty", before: 7, after: 5 }] }); });

it.each(["Nama daftar", "Catatan"])("mempertahankan total pesanan saat mengubah %s pada penerimaan sebagian", async field => {
  const data = {
    ...editor, totalBasis: "ORDERED" as const, totalAmount: "1000.00",
    payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "1000.00", dueDate: null, note: null }] },
  };
  render(data).find(n => n.props["aria-label"] === field)!.props.onChange({ target: { value: "Kertas untuk toko" } });
  render(data).find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Perjelas data daftar" } });
  const tree = render(data);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.totalAmount).toBe(1000);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({
    payment: expect.objectContaining({ schedule: data.payment.schedule }),
  }));
});

it("menampilkan selisih jadwal tersimpan dan menyamakan satu baris setelah dipilih", async () => {
  const data = {
    ...editor,
    payment: { ...editor.payment, schedule: [{ method: "GIRO" as const, amount: "600.00", dueDate: "2026-12-12", note: "Cicilan" }] },
  };
  let tree = render(data);
  expect(tree.some(n => n.props["aria-label"] === "Selisih jadwal pembayaran" && /Kurang Rp.*100/.test(text(n)))).toBe(true);
  action(tree, "Samakan nominal jadwal").props.onClick();
  tree = render(data);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toEqual([
    { method: "GIRO", amount: 700, dueDate: "2026-12-12", note: "Cicilan" },
  ]);
  expect(preview).not.toHaveBeenCalled();
});

it("menerapkan selisih hanya ke jadwal yang dipilih setelah jumlah diterima berubah", () => {
  const data = {
    ...editor, totalBasis: "ORDERED" as const, totalAmount: "1000.00",
    payment: { ...editor.payment, schedule: [
      { method: "TRANSFER" as const, amount: "400.00", dueDate: null, note: null },
      { method: "GIRO" as const, amount: "600.00", dueDate: "2026-12-12", note: "Cicilan" },
    ] },
  };
  render(data).find(n => n.props["aria-label"] === "Diterima Kertas A4 penerimaan 1")!.props.onChange({ target: { value: "5" } });
  let tree = render(data);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.totalAmount).toBe(500);
  const choice = tree.find(n => n.props["aria-label"] === "Pilih jadwal yang disesuaikan")!;
  expect(choice.props.value).toBe("");
  choice.props.onChange({ target: { value: "1" } });
  action(render(data), "Terapkan selisih ke jadwal").props.onClick();
  tree = render(data);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toEqual([
    { method: "TRANSFER", amount: 400, dueDate: null, note: null },
    { method: "GIRO", amount: 100, dueDate: "2026-12-12", note: "Cicilan" },
  ]);
});
it("pintasan pembayaran menampilkan ringkasan tanpa mencampurkan formulir barang", () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  const tree = render(data, "payment");
  expect(tree.some(n => n.props["aria-label"] === "Nama daftar")).toBe(false);
  expect(tree.map(text).join(" ")).toContain("Ringkasan perubahan");
  expect(tree.some(n => n.type === InboundPaymentFields)).toBe(true);
});

it("menerima total setengah sen yang dibulatkan seperti server untuk jumlah pecahan", async () => {
  const data = { ...editor, totalAmount: "1.00", items: [{ ...editor.items[0], unitPrice: "2.00", receipts: [{ receiptLineId: "receipt1", receivedQty: 0.5 }] }], payment: { ...editor.payment, sources: [], allocations: [], schedule: [{ method: "TRANSFER" as const, amount: "1.01", dueDate: null, note: null }] } };
  let tree = render(data);
  tree.find(n => n.props["aria-label"] === "Harga beli Kertas A4")!.props.onChange({ target: { value: "2.01" } });
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Koreksi harga pecahan" } });
  tree = render(data);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(data);
  await tree.find(n => n.type === "button" && text(n) === "Lanjutkan tinjau dampak")!.props.onClick();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({ schedule: [{ method: "TRANSFER", amount: "1.01", dueDate: null, note: null }] }) }));
});

it("mempertahankan kunci retry saat kembali tanpa perubahan dan menggantinya hanya untuk draft baru", async () => {
  input("Alasan perubahan").props.onChange({ target: { value: "Periksa jadwal" } });
  await submit();
  const firstKey = preview.mock.calls[0][0].idempotencyKey;
  render().find(n => n.type === "button" && text(n) === "Kembali mengedit")!.props.onClick();
  await submit();
  expect(preview.mock.calls[1][0].idempotencyKey).toBe(firstKey);
  render().find(n => n.type === "button" && text(n) === "Kembali mengedit")!.props.onClick();
  input("Alasan perubahan").props.onChange({ target: { value: "Draft berubah" } });
  await submit();
  expect(preview.mock.calls[2][0].idempotencyKey).not.toBe(firstKey);
});

it("meminta konfirmasi pemuatan ulang data barang saat konflik pada editor lengkap", async () => {
  const latest = { ...editor, version: "v2", header: { ...editor.header, name: "Data terbaru" } };
  const reload = vi.fn().mockResolvedValue(latest);
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah. Muat ulang."), { status: 409 }));
  let tree = render(editor, "details", reload);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Perbaiki data" } });
  await render(editor, "details", reload).find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(editor, "details", reload);
  await tree.find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  expect(reload).not.toHaveBeenCalled();
  tree = render(editor, "details", reload);
  expect(tree.map(text).join(" ")).toMatch(/barang.*katalog.*dimuat ulang/i);
  await tree.find(n => n.type === "button" && text(n) === "Lanjut muat data terbaru")!.props.onClick();
  tree = render(editor, "details", reload);
  expect(tree.find(n => n.props["aria-label"] === "Nama daftar")!.props.value).toBe("Data terbaru");
  expect(tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.value).toBe("Perbaiki data");
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: "v2" }));
});
it("mempertahankan pilihan katalog jika pemuatan ulang gagal", async () => {
  const reload = vi.fn().mockRejectedValue(new Error("Koneksi terputus"));
  const form = () => render(editor, "details", reload);
  form().find(n => n.props["aria-label"] === "Harga beli Kertas A4")!.props.onChange({ target: { value: "90" } });
  form().find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Harga benar" } });
  await form().find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  form().find(n => n.props["aria-label"] === "Ubah HPP Kertas A4")!.props.onChange({ target: { checked: true } });
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah"), { status: 409 }));
  await form().find(n => n.type === "button" && text(n) === "Lanjutkan tinjau dampak")!.props.onClick();
  await form().find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  await form().find(n => n.type === "button" && text(n) === "Lanjut muat data terbaru")!.props.onClick();
  expect(form().map(text).join(" ")).toContain("Koneksi terputus");
  await form().find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  await form().find(n => n.type === "button" && text(n) === "Lanjutkan tinjau dampak")!.props.onClick();
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ catalog: [{ productId: "pr1", costPrice: "90", salePrice: null, expectedUpdatedAt: editor.items[0].catalogUpdatedAt }] }));
});
it("memperingatkan nilai pengeluaran historis yang tidak sama dengan total pembelian", () => {
  const data = { ...editor, expenseMismatch: true };
  expect(render(data, "payment").map(text).join(" ")).toMatch(/pengeluaran.*tidak sesuai.*laporan/i);
});
it("memuat data terbaru saat konflik tanpa membuang jadwal dan alasan yang sedang diedit", async () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  const latest = { ...data, version: "v2", payment: { ...data.payment, sources: [{ ...data.payment.sources[0], amount: "800.00" }], allocations: [{ ...data.payment.allocations[0], amount: "800.00" }] } };
  const reload = vi.fn().mockResolvedValue(latest);
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah. Muat ulang."), { status: 409 }));
  let tree = render(data, "payment", reload);
  tree.find(n => n.type === InboundPaymentFields)!.props.onChange([{ method: "TRANSFER", amount: 200, dueDate: null, note: null }, { method: "GIRO", amount: 500, dueDate: "2026-12-05", note: null }]);
  tree = render(data, "payment", reload);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Kesepakatan baru" } });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toMatchObject([{ amount: 200 }, { amount: 500, dueDate: "2026-12-05" }]);
  expect(tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.value).toBe("Kesepakatan baru");
  expect(tree.map(text).join(" ")).toMatch(/Transfer.*800/);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: "v2" }));
});
it("memuat jadwal terbaru saat pengguna belum mengubah jadwal yang lama", async () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  const latest = { ...data, version: "v2", payment: { ...data.payment, method: "GIRO" as const, dueDate: "2026-12-05", schedule: [{ method: "GIRO" as const, amount: "700.00", dueDate: "2026-12-05", note: null }] } };
  const reload = vi.fn().mockResolvedValue(latest);
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah. Muat ulang."), { status: 409 }));
  let tree = render(data, "payment", reload);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Periksa pembayaran" } });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toMatchObject([{ method: "GIRO", amount: 700, dueDate: "2026-12-05" }]);
  expect(tree.some(n => n.type === "button" && text(n) === "Gunakan kembali jadwal saya")).toBe(false);
});
it("menampilkan jadwal terbaru dan meminta pilihan sebelum menerapkan jadwal yang diedit bersamaan", async () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  const latest = { ...data, version: "v2", payment: { ...data.payment, method: "GIRO" as const, dueDate: "2026-12-10", schedule: [{ method: "GIRO" as const, amount: "700.00", dueDate: "2026-12-10", note: null }] } };
  const reload = vi.fn().mockResolvedValue(latest);
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah. Muat ulang."), { status: 409 }));
  let tree = render(data, "payment", reload);
  tree.find(n => n.type === InboundPaymentFields)!.props.onChange([{ method: "TRANSFER", amount: 200, dueDate: null, note: null }, { method: "GIRO", amount: 500, dueDate: "2026-12-05", note: null }]);
  tree = render(data, "payment", reload);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Kesepakatan baru" } });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toMatchObject([{ method: "GIRO", amount: 700, dueDate: "2026-12-10" }]);
  expect(tree.map(text).join(" ")).toContain("5 Desember 2026");
  tree.find(n => n.type === "button" && text(n) === "Gunakan kembali jadwal saya")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.payments).toMatchObject([{ method: "TRANSFER", amount: 200 }, { method: "GIRO", amount: 500, dueDate: "2026-12-05" }]);
});
it("meminta pilihan eksplisit sebelum menerapkan kembali koreksi pembayaran aktual setelah konflik", async () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  const latest = { ...data, version: "v2", payment: { ...data.payment, sources: [{ ...data.payment.sources[0], amount: "800.00" }], allocations: [{ ...data.payment.allocations[0], amount: "800.00" }] } };
  const reload = vi.fn().mockResolvedValue(latest);
  preview.mockRejectedValueOnce(Object.assign(new Error("Data berubah. Muat ulang."), { status: 409 }));
  let tree = render(data, "payment", reload);
  action(tree, "Ubah manual pembayaran tercatat 1").props.onClick();
  tree = render(data, "payment", reload);
  tree.find(n => n.props["aria-label"] === "Nominal pembayaran 1")!.props.onChange({ target: { value: "600" } });
  tree = render(data, "payment", reload);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Koreksi nominal" } });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  tree = render(data, "payment", reload);
  await tree.find(n => n.type === "button" && text(n) === "Muat data terbaru")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.map(text).join(" ")).toMatch(/Transfer.*800/);
  expect(tree.map(text).join(" ")).toContain("600");
  tree.find(n => n.type === "button" && text(n) === "Gunakan kembali koreksi saya")!.props.onClick();
  tree = render(data, "payment", reload);
  expect(tree.map(text).join(" ")).toMatch(/Transfer.*600/);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: "v2", payment: expect.objectContaining({ corrections: [expect.objectContaining({ amount: "600" })] }) }));
});
it("memakai total pembelian tersimpan saat hanya jadwal diubah pada penerimaan sebagian", async () => {
  const data = {
    ...editor, totalAmount: "8936156.00",
    items: [{ ...editor.items[0], orderedQty: 20, unitPrice: "446807.80", receipts: [{ receiptLineId: "receipt1", receivedQty: 10 }] }],
    payment: { ...editor.payment, sources: [], allocations: [], schedule: [
      { method: "TRANSFER" as const, amount: "4947500.00", dueDate: null, note: null },
      { method: "GIRO" as const, amount: "3988656.00", dueDate: "2026-12-05", note: null },
    ] },
    pendingReceipts: [{ id: "pending", status: "SUBMITTED", itemIds: ["pi1"] }],
  };
  let tree = render(data as unknown as typeof editor);
  expect(tree.find(n => n.type === InboundPaymentFields)!.props.totalAmount).toBe(8936156);
  expect(tree.map(text).join(" ")).toMatch(/penerimaan.*menunggu.*tetap dapat mengubah pembayaran/i);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Menyesuaikan pembayaran" } });
  tree = render(data as unknown as typeof editor);
  await tree.find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({ schedule: expect.arrayContaining([
    expect.objectContaining({ method: "TRANSFER", amount: "4947500.00" }),
    expect.objectContaining({ method: "GIRO", amount: "3988656.00", dueDate: "2026-12-05" }),
  ]) }) }));
});
it("mengedit nominal, tanggal, dan catatan beberapa jadwal pembayaran", async () => {
  const schedule = [{ method: "TRANSFER" as const, amount: "200.00", dueDate: null, note: "DP" }, { method: "GIRO" as const, amount: "500.00", dueDate: "2026-12-01", note: "Sisa" }];
  const data = { ...editor, payment: { ...editor.payment, schedule } };
  const fields = render(data).find(n => n.type === InboundPaymentFields);
  expect(fields).toBeDefined();
  expect(render(data).map(text).join(" ")).toMatch(/Transfer tercatat Rp\s*700\. Jadwal Transfer Rp\s*200\./i);
  fields!.props.onChange([{ method: "TRANSFER", amount: 200, dueDate: null, note: "DP" }, { method: "GIRO", amount: 500, dueDate: "2026-12-20", note: "Koreksi" }]);
  input("Alasan perubahan").props.onChange({ target: { value: "Jatuh tempo berubah" } });
  await submit();
  expect(preview.mock.calls[0][0].payment.schedule[1]).toEqual({ method: "GIRO", amount: "500.00", dueDate: "2026-12-20", note: "Koreksi" });
});
it("memisahkan kebutuhan, pesanan dan penerimaan serta mempertahankan pembayaran saat preview", async () => {
  input("Diterima Kertas A4 penerimaan 1").props.onChange({ target: { value: "5" } });
  input("Alasan perubahan").props.onChange({ target: { value: "Salah jumlah" } });
  await submit();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: "v1", reason: "Salah jumlah", items: [expect.objectContaining({ requestedQty: 10, orderedQty: 10, receipts: [{ receiptLineId: "receipt1", receivedQty: 5 }] })], payment: expect.objectContaining({ corrections: [], allocations: editor.payment.allocations }), catalog: [] }));
  const result = render();
  state.index = 0;
  const markup = renderToStaticMarkup(createElement(ShoppingRequestCorrectionForm, { editor, onClose: vi.fn() }));
  expect(markup.match(/Kelebihan pembayaran/g)).toHaveLength(1);
  expect(markup).toContain("1 November 2026");
  expect(save).not.toHaveBeenCalled();
  await result.find(n => n.type === "button" && text(n) === "Simpan perubahan")!.props.onClick();
  expect(save).toHaveBeenCalledWith({ ...preview.mock.calls[0][0], expectedPreviewVersion: "v1" });
});
it("menanyakan HPP dan harga jual secara terpisah setelah harga beli berubah", async () => {
  input("Harga beli Kertas A4").props.onChange({ target: { value: "90" } });
  input("Alasan perubahan").props.onChange({ target: { value: "Harga benar" } });
  await submit();
  expect(preview).not.toHaveBeenCalled();
  expect(render().some(n => n.type === "input" && n.props.type === "checkbox" && n.props["aria-label"] === "Ubah HPP Kertas A4")).toBe(true);
  input("Ubah HPP Kertas A4").props.onChange({ target: { checked: true } });
  await render().find(n => n.type === "button" && text(n) === "Lanjutkan tinjau dampak")!.props.onClick();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ catalog: [{ productId: "pr1", costPrice: "90", salePrice: null, expectedUpdatedAt: editor.items[0].catalogUpdatedAt }] }));
});
it("menghapus barang diterima dan tetap mengirim koreksi penerimaan melalui backend", async () => {
  render().find(n => n.type === "button" && text(n) === "Hapus barang")!.props.onClick();
  expect(render().map(text).join(" ")).not.toContain("Harga beli Kertas A4");
  expect(render().map(text).join(" ")).toContain("Tambah barang");
});
it("menggunakan satuan produk katalog saat mengganti barang", () => {
  expect(input("Satuan Kertas A4").props.readOnly).toBe(true);
  expect(render().map(text).join(" ")).toContain("Untuk mengganti produk atau satuan");
});
it("menahan penyimpanan ketika preview gagal dan mempertahankan alasan", async () => {
  preview.mockRejectedValueOnce(new Error("Stok tidak cukup. Muat ulang."));
  input("Alasan perubahan").props.onChange({ target: { value: "Salah jumlah" } }); await submit();
  expect(render().map(text).join(" ")).toContain("Stok tidak cukup");
  expect(input("Alasan perubahan").props.value).toBe("Salah jumlah");
  expect(render().some(n => n.type === "button" && text(n) === "Simpan perubahan")).toBe(false);
});

it("menamai barang dan kolom harga pada pratinjau dan riwayat", () => {
  const previewData = { version: "v1", oldTotal: "1000.00", newTotal: "700.00", paid: "1000.00", overpaid: "300.00", stock: [], affectedDates: [], changes: [
    { field: "barang.Kertas A4.unitPrice", before: "100.00", after: "70.00" },
    { field: "katalog.Kertas A4.HPP", before: "100.00", after: "70.00" },
    { field: "daftar.businessDate", before: "2026-11-01", after: "2026-11-02" },
  ] };
  const markup = renderToStaticMarkup(createElement(CorrectionImpact, { preview: previewData }));
  expect(markup).toContain("Kertas A4 · Harga beli");
  expect(markup).toContain("Kertas A4 · HPP");
  expect(markup).toContain("Tanggal usaha");
  expect(markup).toContain("100.00");
  expect(markup).toContain("70.00");
});

it("menampilkan jadwal campuran dan alokasi dengan kolom yang terbaca", () => {
  const markup = renderToStaticMarkup(createElement(CorrectionImpact, { preview: {
    version: "v2", oldTotal: "8936156.00", newTotal: "8816156.00", paid: "0.00", overpaid: "0.00", stock: [], affectedDates: ["2026-11-12", "2026-11-17"],
    changes: [
      { field: "pembayaran.metode", before: "TRANSFER", after: null },
      { field: "pembayaran.jadwal", before: [{ method: "TRANSFER", amount: "8936156.00", dueDate: null, note: null }], after: [
        { method: "TRANSFER", amount: "4947500.00", dueDate: null, note: null },
        { method: "GIRO", amount: "3868656.00", dueDate: "2026-12-05", note: "Sisa belanja" },
      ] },
      { field: "pembayaran.alokasi", before: [{ sourceKind: "TRANSFER_EXPENSE", paymentId: "internal-id", method: "TRANSFER", amount: "8936156.00" }], after: [] },
    ],
  } })).replaceAll("\u00a0", " ");
  expect(markup).toContain("Transfer + Giro");
  expect(markup).toContain("Nominal");
  expect(markup).toContain("4.947.500");
  expect(markup).toContain("3.868.656");
  expect(markup).toContain("5 Desember 2026");
  expect(markup).toContain("Sisa belanja");
  expect(markup).toContain("Pembayaran Transfer");
  expect(markup).not.toContain("Rincian perubahan:");
  expect(markup).not.toContain("TRANSFER_EXPENSE");
  expect(markup).not.toContain("internal-id");
});

it("tidak menebak metode campuran untuk riwayat lama yang tidak memiliki jadwal", () => {
  const markup = renderToStaticMarkup(createElement(CorrectionImpact, { preview: {
    version: "old", oldTotal: "100.00", newTotal: "100.00", paid: "0.00", overpaid: "0.00", stock: [], affectedDates: [],
    changes: [{ field: "pembayaran.metode", before: "TRANSFER", after: null }],
  } }));
  expect(markup).toContain("Belum ditentukan");
  expect(markup).not.toContain("Transfer + Giro");
});

it("menjelaskan jadwal kosong dan pembayaran nol secara terpisah", () => {
  const markup = renderToStaticMarkup(createElement(CorrectionImpact, { preview: {
    version: "empty", oldTotal: "0.00", newTotal: "0.00", paid: "0.00", overpaid: "0.00", stock: [], affectedDates: [], changes: [],
  } }));
  expect(markup).toContain("Belum ada pembayaran tercatat");
});

it("menolak total jadwal yang tidak sesuai tanpa mengirim preview dan mempertahankan alasan", async () => {
  const data = { ...editor, payment: { ...editor.payment, schedule: [{ method: "TRANSFER" as const, amount: "700.00", dueDate: null, note: null }] } };
  render(data).find(n => n.type === InboundPaymentFields)!.props.onChange([{ method: "TRANSFER", amount: 600, dueDate: null, note: null }]);
  input("Alasan perubahan").props.onChange({ target: { value: "Perbaiki rincian" } });
  await submit();
  expect(preview).not.toHaveBeenCalled();
  expect(render().map(text).join(" ")).toMatch(/total jadwal.*sesuai/i);
  expect(input("Alasan perubahan").props.value).toBe("Perbaiki rincian");
});

it("menolak pembagian yang menghabiskan nominal Giro dan mempertahankan isian", async () => {
  action(render(), "Ubah pembayaran tercatat 1").props.onClick();
  action(render(), "Transfer + Giro").props.onClick();
  input("Nominal Transfer pembayaran 1").props.onChange({ target: { value: "700" } });
  input("Alasan perubahan").props.onChange({ target: { value: "Perbaiki alokasi" } });
  await submit();
  expect(preview).not.toHaveBeenCalled();
  expect(render().map(text).join(" ")).toMatch(/nominal Transfer.*lebih kecil/i);
  expect(input("Nominal Transfer pembayaran 1").props.value).toBe("700");
});

it("mengulang simpan dengan payload dan kunci sama setelah gangguan jaringan", async () => {
  save.mockRejectedValueOnce(new Error("Koneksi terputus. Coba lagi."));
  input("Alasan perubahan").props.onChange({ target: { value: "Koreksi tanggal" } });
  await submit();
  const saveButton = () => render().find(n => n.type === "button" && text(n) === "Simpan perubahan")!;
  await saveButton().props.onClick();
  expect(render().map(text).join(" ")).toContain("Koneksi terputus");
  await saveButton().props.onClick();
  expect(save.mock.calls).toHaveLength(2);
  expect(save.mock.calls[1][0]).toEqual(save.mock.calls[0][0]);
});

it("mengikuti nominal dan metode Giro terjadwal tanpa mengubah baris jadwal", async () => {
  const data = { ...editor, totalAmount: "1000.20", payment: {
    ...editor.payment, schedule: [{ method: "GIRO" as const, amount: "1000.20", dueDate: "2026-12-24", note: null }],
  } };
  const tree = render(data, "payment");
  expect(action(tree, "Ubah manual pembayaran tercatat 1")).toBeDefined();
  expect(tree.map(text).join(" ")).toContain("Mengikuti rincian jadwal");
  expect(tree.map(text).join(" ")).not.toContain("Pakai saran jadwal");
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Giro untuk sisa" } });
  await render(data, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    schedule: [{ method: "GIRO", amount: "1000.20", dueDate: "2026-12-24", note: null }],
    allocations: [{ ...editor.payment.allocations[0], method: "GIRO", amount: "1000.20" }],
    corrections: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", amount: "1000.20", paidAt: "2026-11-01" }],
  }) }));
});

it("mengganti metode pembayaran tercatat tanpa menggandakan uang atau mengubah jadwal", async () => {
  const tree = render(editor, "payment");
  action(tree, "Ubah pembayaran tercatat 1").props.onClick();
  action(render(editor, "payment"), "Giro").props.onClick();
  render(editor, "payment").find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Bukti pembayaran Giro" } });
  await render(editor, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    method: "TRANSFER",
    allocations: [{ ...editor.payment.allocations[0], method: "GIRO" }],
    corrections: [],
  }) }));
});

it("langsung menampilkan nominal dan tanggal di satu form dan menyesuaikan alokasi saat nominal diubah", async () => {
  const collapsed = render();
  expect(collapsed.some(n => n.props["aria-label"] === "Nominal pembayaran 1")).toBe(false);
  action(collapsed, "Ubah pembayaran tercatat 1").props.onClick();
  expect(input("Nominal pembayaran 1").props.value).toBe("700.00");
  expect(input("Tanggal pembayaran 1").props.value).toBe("2026-11-01");
  expect(action(render(), "Transfer").props["aria-pressed"]).toBe(true);
  input("Nominal pembayaran 1").props.onChange({ target: { value: "625.50" } });
  input("Tanggal pembayaran 1").props.onChange({ target: { value: "2026-11-03" } });
  action(render(), "Selesai").props.onClick();
  expect(render().some(n => n.props["aria-label"] === "Nominal pembayaran 1")).toBe(false);
  input("Alasan perubahan").props.onChange({ target: { value: "Sesuai catatan" } });
  await submit();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    allocations: [{ ...editor.payment.allocations[0], amount: "625.50" }],
    corrections: [{ ...editor.payment.sources[0], amount: "625.50", paidAt: "2026-11-03" }],
  }) }));
});

it("menghitung bagian Giro dari total dikurangi nominal Transfer", async () => {
  action(render(), "Ubah pembayaran tercatat 1").props.onClick();
  action(render(), "Transfer + Giro").props.onClick();
  input("Nominal Transfer pembayaran 1").props.onChange({ target: { value: "200.23" } });
  expect(text(render().find(n => n.type === "output"))).toMatch(/499,77/);
  input("Nominal pembayaran 1").props.onChange({ target: { value: "680.20" } });
  expect(text(render().find(n => n.type === "output"))).toMatch(/479,97/);
  input("Alasan perubahan").props.onChange({ target: { value: "Bayar dengan dua metode" } });
  await submit();
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    allocations: [
      { ...editor.payment.allocations[0], amount: "200.23" },
      { ...editor.payment.allocations[0], method: "GIRO", amount: "479.97" },
    ],
  }) }));
});

afterEach(() => vi.useRealTimers());

const giroExample = {
  ...editor,
  totalAmount: "4581769.20",
  payment: {
    ...editor.payment,
    sources: [{ ...editor.payment.sources[0], amount: "4127720.00", paidAt: "2026-11-27" }],
    allocations: [{ ...editor.payment.allocations[0], amount: "4127720.00" }],
    schedule: [{ method: "GIRO" as const, amount: "4581769.20", dueDate: "2026-12-24", note: null }],
  },
};

it("mengikuti rincian jadwal untuk pembayaran tercatat tanpa dibatasi bulan jatuh tempo", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-01T04:00:00Z"));

  const tree = render(giroExample, "payment");
  expect(action(tree, "Ubah manual pembayaran tercatat 1")).toBeDefined();
  expect(tree.map(text).join(" ")).toMatch(/Mengikuti rincian jadwal.*4.127.720.*4.581.769,2/);
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Samakan nominal pembayaran dengan jadwal Giro" } });
  await render(giroExample, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    allocations: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", method: "GIRO", amount: "4581769.20" }],
    corrections: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", amount: "4581769.20", paidAt: "2026-11-27" }],
  }) }));
  expect(save).not.toHaveBeenCalled();
  await render(giroExample, "payment").find(n => n.type === "button" && text(n) === "Simpan perubahan")!.props.onClick();
  expect(save).toHaveBeenCalledWith({ ...preview.mock.calls[0][0], expectedPreviewVersion: "v1" });
});

it("memasangkan beberapa pembayaran dengan baris jadwal berurutan dan mempertahankan tanggal aktual", async () => {
  const multiPaymentExample = {
    ...editor,
    totalAmount: "1000.00",
    payment: {
      ...editor.payment,
      sources: [
        { ...editor.payment.sources[0], paymentId: "pay1", amount: "700.00", paidAt: "2026-10-10" },
        { ...editor.payment.sources[0], paymentId: "pay2", amount: "300.00", paidAt: "2026-10-20" },
      ],
      allocations: [
        { ...editor.payment.allocations[0], paymentId: "pay1", amount: "700.00" },
        { ...editor.payment.allocations[0], paymentId: "pay2", amount: "300.00" },
      ],
      schedule: [
        { method: "GIRO" as const, amount: "600.00", dueDate: "2027-02-15", note: null },
        { method: "TRANSFER" as const, amount: "400.00", dueDate: null, note: null },
      ],
    },
  };

  const tree = render(multiPaymentExample, "payment");
  expect(tree.map(text).join(" ")).toContain("Mengikuti rincian jadwal");
  tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Samakan pembayaran dengan rincian jadwal" } });
  await render(multiPaymentExample, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });

  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    allocations: [
      { paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", method: "GIRO", amount: "600.00" },
      { paymentId: "pay2", sourceKind: "TRANSFER_EXPENSE", method: "TRANSFER", amount: "400.00" },
    ],
    corrections: [
      { paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", amount: "600.00", paidAt: "2026-10-10" },
      { paymentId: "pay2", sourceKind: "TRANSFER_EXPENSE", amount: "400.00", paidAt: "2026-10-20" },
    ],
  }) }));
});

it("tetap mengikuti jadwal pada pembayaran lain saat satu baris diubah manual", () => {
  const multiPaymentExample = {
    ...editor,
    totalAmount: "1000.00",
    payment: {
      ...editor.payment,
      sources: [
        { ...editor.payment.sources[0], paymentId: "pay1", amount: "700.00", paidAt: "2026-10-10" },
        { ...editor.payment.sources[0], paymentId: "pay2", amount: "300.00", paidAt: "2026-10-20" },
      ],
      allocations: [
        { ...editor.payment.allocations[0], paymentId: "pay1", amount: "700.00" },
        { ...editor.payment.allocations[0], paymentId: "pay2", amount: "300.00" },
      ],
      schedule: [
        { method: "GIRO" as const, amount: "600.00", dueDate: "2027-02-15", note: null },
        { method: "TRANSFER" as const, amount: "400.00", dueDate: null, note: null },
      ],
    },
  };

  action(render(multiPaymentExample, "payment"), "Ubah manual pembayaran tercatat 1").props.onClick();
  const edited = render(multiPaymentExample, "payment");
  expect(edited.find(n => n.props["aria-label"] === "Nominal pembayaran 1")?.props.value).toBe("600.00");
  expect(action(edited, "Ubah manual pembayaran tercatat 2")).toBeDefined();
});

it.each(["2026-11-30T16:59:59Z", "2026-12-31T17:00:00Z"])(
  "mengikuti jadwal Giro di luar bulan jatuh temponya (%s)",
  async (now) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));

    const tree = render(giroExample, "payment");
    expect(action(tree, "Ubah manual pembayaran tercatat 1")).toBeDefined();
    expect(tree.map(text).join(" ")).toContain("Mengikuti rincian jadwal");
    tree.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Periksa catatan pembayaran" } });
    await render(giroExample, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
      allocations: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", method: "GIRO", amount: "4581769.20" }],
      corrections: [{ paymentId: "pay1", sourceKind: "TRANSFER_EXPENSE", amount: "4581769.20", paidAt: "2026-11-27" }],
    }) }));
  },
);

it("membuka koreksi manual dari draf Giro dan dapat kembali mengikuti jadwal", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T04:00:00Z"));

  const tree = render(giroExample, "payment");
  action(tree, "Ubah manual pembayaran tercatat 1").props.onClick();
  let edited = render(giroExample, "payment");
  expect(edited.find(n => n.props["aria-label"] === "Nominal pembayaran 1")?.props.value).toBe("4581769.20");
  expect(edited.find(n => n.props["aria-label"] === "Tanggal pembayaran 1")?.props.value).toBe("2026-11-27");
  action(edited, "Transfer").props.onClick();
  action(render(giroExample, "payment"), "Pakai rincian jadwal").props.onClick();
  edited = render(giroExample, "payment");
  expect(edited.some(n => n.props["aria-label"] === "Nominal pembayaran 1")).toBe(false);
  edited.find(n => n.props["aria-label"] === "Alasan perubahan")!.props.onChange({ target: { value: "Ikuti jadwal Giro" } });
  await render(giroExample, "payment").find(n => n.type === "form")!.props.onSubmit({ preventDefault() {} });
  expect(preview).toHaveBeenCalledWith(expect.objectContaining({ payment: expect.objectContaining({
    allocations: [{ ...giroExample.payment.allocations[0], method: "GIRO", amount: "4581769.20" }],
    corrections: [{ ...giroExample.payment.sources[0], amount: "4581769.20" }],
  }) }));
});

it("tetap mengikuti nominal jadwal saat tanggal Giro dipindah ke bulan depan", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T04:00:00Z"));
  render(giroExample, "payment").find(n => n.type === InboundPaymentFields)!.props.onChange([
    { method: "GIRO", amount: 4581769.20, dueDate: "2027-01-24", note: null },
  ]);

  const tree = render(giroExample, "payment");
  expect(action(tree, "Ubah manual pembayaran tercatat 1")).toBeDefined();
  expect(tree.map(text).join(" ")).toContain("Mengikuti rincian jadwal");
});

it.each([0, 2])("membiarkan koreksi manual bila jumlah pembayaran tercatat %s", (count) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T04:00:00Z"));
  const sources = Array.from({ length: count }, (_, i) => ({ ...giroExample.payment.sources[0], paymentId: `pay${i}` }));
  const allocations = sources.map(source => ({ ...giroExample.payment.allocations[0], paymentId: source.paymentId }));
  const tree = render({ ...giroExample, payment: { ...giroExample.payment, sources, allocations } }, "payment");
  expect(tree.map(text).join(" ")).not.toContain("Mengikuti rincian jadwal");
  expect(tree.filter(n => n.type === "button" && n.props["aria-label"]?.startsWith("Ubah pembayaran tercatat"))).toHaveLength(count);
});
