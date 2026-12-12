import { beforeEach, describe, expect, it, vi } from "vitest";

const { findMany, groupBy } = vi.hoisted(() => ({ findMany: vi.fn(), groupBy: vi.fn() }));
vi.mock("@pos/db", () => ({ db: { transactionActivity: { findMany, groupBy } } }));

import { listTransactionActivities, parseActivityQuery } from "../server/read";

beforeEach(() => {
  findMany.mockReset().mockResolvedValue([]);
  groupBy.mockReset().mockResolvedValue([]);
});

describe("filter dan akses perubahan nota", () => {
  it.each(["products", "pricing", "payments", "customer", "note", "tax", "document"])(
    "membatasi bagian %s ke sumber perubahan nota", section => {
      expect(parseActivityQuery(new URLSearchParams({ section }))).toMatchObject({ source: "receipt_change", section });
    },
  );

  it("menolak bagian tidak dikenal dan sumber yang tidak sesuai", () => {
    expect(() => parseActivityQuery(new URLSearchParams({ section: "secret" }))).toThrow();
    expect(() => parseActivityQuery(new URLSearchParams({ source: "payment", section: "payments" }))).toThrow();
  });

  it("menolak filter audit tanpa akses Owner sebelum membaca database", async () => {
    await expect(listTransactionActivities("store-a", parseActivityQuery(new URLSearchParams({ source: "receipt_change" }))))
      .rejects.toThrow("Owner");
    await expect(listTransactionActivities("store-a", parseActivityQuery(new URLSearchParams({ section: "note" }))))
      .rejects.toThrow("Owner");
    expect(findMany).not.toHaveBeenCalled();
    expect(groupBy).not.toHaveBeenCalled();
  });

  it("menyembunyikan audit dari feed, hitungan tanggal, dan pilihan jenis secara default", async () => {
    await listTransactionActivities("store-a", { limit: 25 });
    for (const [query] of [...findMany.mock.calls, ...groupBy.mock.calls]) {
      expect(query.where).toMatchObject({ storeId: "store-a", source: { not: "receipt_change" } });
    }
    expect(groupBy).toHaveBeenCalledTimes(2);
  });

  it("tetap menyembunyikan audit saat timeline dilanjutkan dengan cursor", async () => {
    const cursor = Buffer.from(JSON.stringify(["2026-12-12T02:00:00.000Z", "event-z"])).toString("base64url");
    await listTransactionActivities("store-a", parseActivityQuery(new URLSearchParams({ cursor })), { transactionId: "tx-removed" });
    expect(findMany.mock.calls[0][0].where).toMatchObject({
      transactionId: "tx-removed", source: { not: "receipt_change" },
      OR: [{ occurredAt: { lt: new Date("2026-12-12T02:00:00Z") } }, { occurredAt: new Date("2026-12-12T02:00:00Z"), id: { lt: "event-z" } }],
    });
    expect(groupBy).not.toHaveBeenCalled();
  });

  it("memfilter sebelum paginasi dan mencari nomor nota sebelum maupun sesudah perubahan", async () => {
    const query = parseActivityQuery(new URLSearchParams({ source: "receipt_change", section: "document", search: "INV-OLD" }));
    await listTransactionActivities("store-a", query, { allowReceiptChanges: true });
    const filter = findMany.mock.calls[0][0];
    expect(filter).toMatchObject({
      take: 26,
      where: { storeId: "store-a", source: "receipt_change", receiptChangeSections: { has: "document" } },
    });
    expect(filter.where.AND[0].OR).toEqual(expect.arrayContaining([
      { source: "receipt_change", previousValue: { contains: "INV-OLD", mode: "insensitive" } },
      { source: "receipt_change", nextValue: { contains: "INV-OLD", mode: "insensitive" } },
    ]));
    expect(groupBy.mock.calls[0][0].where.receiptChangeSections).toEqual({ has: "document" });
  });

  it("mengirim ID revisi dan nominal JSON sebagai angka", async () => {
    findMany.mockResolvedValue([{
      id: "event", transactionId: "tx", source: "receipt_change", kind: "receipt.changed",
      occurredAt: new Date("2026-12-12T02:00:00Z"), expiresAt: new Date("2027-02-12T02:00:00Z"),
      receiptChangeId: "revision-2", receiptChangeSections: ["pricing"],
      receiptTotalBefore: { toString: () => "148000.50" }, receiptTotalAfter: { toString: () => "168000" },
    }]);
    const result = await listTransactionActivities("store-a", { limit: 25 }, { allowReceiptChanges: true });
    expect(result.data[0]).toMatchObject({
      receiptChangeId: "revision-2", receiptChangeSections: ["pricing"], receiptTotalBefore: 148000.5, receiptTotalAfter: 168000,
    });
    expect(findMany.mock.calls[0][0].select).toMatchObject({ receiptChangeId: true, receiptChangeSections: true, receiptTotalBefore: true, receiptTotalAfter: true });
  });
});
