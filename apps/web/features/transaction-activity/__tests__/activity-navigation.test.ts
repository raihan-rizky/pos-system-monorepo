import { describe, expect, it } from "vitest";
import {
  buildActivityHistoryHref,
  buildReceiptChangeHref,
  createActivityNavigationState,
  parseActivityNavigation,
  resetActivityNavigation,
  updateActivityNavigation,
  validateActivityReturnTo,
  type ActivityNavigationState,
} from "../lib/activity-navigation";

const selected = (): ActivityNavigationState => ({
  filters: {
    search: "INV-012 & cetak", source: "receipt_change", kind: "receipt.changed", actor: "Nia & Rekan",
    dateFrom: "2026-12-01", dateTo: "2026-12-12", section: "pricing",
  },
  transactionId: "transaction-a", activityId: "activity-a",
});

describe("konteks navigasi aktivitas", () => {
  it("memulihkan seluruh filter dan pilihan dari URL setelah kembali atau memuat ulang", () => {
    const state = selected();
    const href = buildActivityHistoryHref(state);
    expect(href.startsWith("/history?tab=aktivitas&")).toBe(true);
    expect(parseActivityNavigation(new URLSearchParams(href.split("?")[1]))).toEqual(state);
    expect(validateActivityReturnTo(href)).toBe(href);
  });

  it("menghasilkan nilai awal baru tanpa berbagi objek filter yang dapat berubah", () => {
    const first = createActivityNavigationState();
    first.filters.actor = "Nia";
    expect(createActivityNavigationState().filters.actor).toBe("");
    expect(buildActivityHistoryHref(createActivityNavigationState())).toBe("/history?tab=aktivitas");
  });

  it("menghapus parameter asing tanpa membawa identitas toko, peran, atau cursor", () => {
    const value = "/history?tab=aktivitas&search=INV-01&storeId=foreign&role=Owner&cursor=old&next=https://example.test";
    expect(validateActivityReturnTo(value)).toBe("/history?tab=aktivitas&search=INV-01");
  });

  it.each([
    "https://example.test/history?tab=aktivitas", "//example.test/history?tab=aktivitas",
    "javascript:alert(1)", "/history/elsewhere?tab=aktivitas", "/settings?tab=aktivitas",
    "/history/../history?tab=aktivitas", "/%68istory?tab=aktivitas", "/history?tab=transaksi",
    "/history", "/history?tab=aktivitas#external", "/history?tab=aktivitas\\evil",
    "/history?tab=aktivitas&search=%5Cevil", "/history?tab=aktivitas&actor=%0Ahidden",
    "/history?tab=aktivitas&search=%00hidden", "/history?tab=aktivitas&tab=transaksi",
    "/history?tab=aktivitas&source=payment&source=receipt_change",
    "/history?tab=aktivitas&search=one&search=two", "/history?tab=aktivitas&source=unknown",
    "/history?tab=aktivitas&section=unknown", "/history?tab=aktivitas&source=payment&section=pricing",
    "/history?tab=aktivitas&transactionId=../foreign", "/history?tab=aktivitas&activityId=a%2Fb",
    "/history?tab=aktivitas&dateFrom=2026-02-30", "/history?tab=aktivitas&dateTo=12-12-2026",
    "/history?tab=aktivitas&dateFrom=2026-12-12&dateTo=2026-12-01",
    "/history?tab=aktivitas&search=" + "a".repeat(121),
    "/history?tab=aktivitas&actor=" + "a".repeat(101),
    "/history?tab=aktivitas&kind=" + "a".repeat(101),
    "/history?tab=aktivitas&unknown=" + "a".repeat(2048),
  ])("menolak konteks kembali yang tidak aman atau tidak valid: %s", (value) => {
    expect(validateActivityReturnTo(value)).toBeNull();
  });

  it("menolak nilai kembali yang bukan teks", () => {
    expect(validateActivityReturnTo(null)).toBeNull();
    expect(validateActivityReturnTo({ path: "/history?tab=aktivitas" })).toBeNull();
  });

  it("menormalkan spasi, sumber filter bagian, serta pilihan aktivitas tanpa transaksi", () => {
    const state = parseActivityNavigation(new URLSearchParams("tab=aktivitas&search=+INV-01+&actor=+Nia+&section=note&activityId=orphan"));
    expect(state).toEqual({
      ...createActivityNavigationState(),
      filters: { ...createActivityNavigationState().filters, search: "INV-01", actor: "Nia", source: "receipt_change", section: "note" },
    });
  });

  it("menerima tanggal kabisat yang sah dalam batas hari WIB", () => {
    expect(validateActivityReturnTo("/history?tab=aktivitas&dateFrom=2028-02-29&dateTo=2028-03-01"))
      .toBe("/history?tab=aktivitas&dateFrom=2028-02-29&dateTo=2028-03-01");
  });

  it("membersihkan jenis, bagian, dan pilihan saat sumber berganti", () => {
    const original = selected();
    expect(updateActivityNavigation(original, { source: "payment" })).toEqual({
      filters: { ...original.filters, source: "payment", kind: "", section: "" }, transactionId: "", activityId: "",
    });
    expect(updateActivityNavigation(original, { source: "" }).filters).toMatchObject({ source: "", kind: "", section: "" });
    expect(original).toEqual(selected());
  });

  it("mempertahankan filter lain saat bagian berubah dan membersihkan pilihan lama", () => {
    const original = selected();
    expect(updateActivityNavigation(original, { section: "note" })).toEqual({
      filters: { ...original.filters, section: "note" }, transactionId: "", activityId: "",
    });
    const payment = updateActivityNavigation(original, { source: "payment" });
    expect(updateActivityNavigation(payment, { section: "note" }).filters).toMatchObject({ source: "receipt_change", kind: "", section: "note" });
  });

  it("tidak menutup pilihan ketika nilai filter sebenarnya tidak berubah", () => {
    expect(updateActivityNavigation(selected(), { source: "receipt_change", actor: "Nia & Rekan" })).toEqual(selected());
  });

  it("menghapus seluruh filter dan pilihan pada reset", () => {
    expect(resetActivityNavigation(selected())).toEqual({
      filters: { search: "", source: "", kind: "", actor: "", dateFrom: "", dateTo: "", section: "" },
      transactionId: "", activityId: "",
    });
  });
});

describe("tautan revisi nota yang tepat", () => {
  it("membawa ID revisi asli dan konteks kembali yang telah divalidasi", () => {
    const returnTo = buildActivityHistoryHref(selected());
    const href = buildReceiptChangeHref({ transactionId: "transaction-a", receiptChangeId: "revision-exact", returnTo });
    const parsed = new URL(href!, "https://local.invalid");
    expect(parsed.pathname).toBe("/history/receipt-changes/transaction-a");
    expect(parsed.searchParams.get("change")).toBe("revision-exact");
    expect(parsed.searchParams.get("returnTo")).toBe(returnTo);
  });

  it.each([undefined, null, "", " ", "../revision", "revision/a", "a".repeat(121)])("tidak mengganti ID revisi yang hilang atau tidak sah dengan revisi terbaru: %s", receiptChangeId => {
    expect(buildReceiptChangeHref({ transactionId: "transaction-a", receiptChangeId })).toBeNull();
  });

  it("menolak ID transaksi yang tidak sah dan membuang return URL eksternal", () => {
    expect(buildReceiptChangeHref({ transactionId: "../foreign", receiptChangeId: "revision-a" })).toBeNull();
    expect(buildReceiptChangeHref({ transactionId: "transaction-a", receiptChangeId: "revision-a", returnTo: "https://example.test" }))
      .toBe("/history/receipt-changes/transaction-a?change=revision-a");
  });
});
