import { describe, expect, it, vi } from "vitest";
import { backfillReceiptChangeActivities, type ReceiptActivityBackfillClient } from "../server/backfill-activity";
import { receiptSnapshot } from "./receipt-change-fixture";

const now = new Date("2026-12-12T17:00:00Z");
const audit = (id: string, createdAt = new Date("2026-12-11T18:14:23.123Z")) => ({
  id, createdAt, storeId: "store-a", transactionId: "tx-removed", invoiceNumber: "INV-OLD",
  actorId: "owner-1", actorName: "Pemilik", before: { ...receiptSnapshot, invoiceNumber: "INV-OLD" },
  after: { ...receiptSnapshot, invoiceNumber: "INV-NEW", note: "Kirim besok" },
});

function fixture(rows: Array<ReturnType<typeof audit>>) {
  const events = new Map<string, Record<string, any>>();
  const findMany = vi.fn(async ({ where, take }: any) => rows.filter(row =>
    (!where.id || row.id > where.id.gt) && (!where.storeId || row.storeId === where.storeId) &&
    row.createdAt >= where.createdAt.gte && row.createdAt <= where.createdAt.lte,
  ).sort((a, b) => a.id.localeCompare(b.id)).slice(0, take));
  const createMany = vi.fn(async ({ data, skipDuplicates }: any) => {
    let count = 0;
    for (const event of data) {
      const key = `${event.storeId}:${event.eventKey}`;
      if (events.has(key) && skipDuplicates) continue;
      if (events.has(key)) throw new Error("Unique constraint");
      events.set(key, event); count += 1;
    }
    return { count };
  });
  const notify = vi.fn();
  const client = { transactionReceiptChange: { findMany }, transactionActivity: { createMany }, notification: { createMany: notify } };
  return { client: client as unknown as ReceiptActivityBackfillClient, events, findMany, createMany, notify };
}

describe("backfill aktivitas perubahan nota", () => {
  it("melaporkan kandidat tanpa menulis pada mode bawaan", async () => {
    const test = fixture([audit("r1")]);
    const result = await backfillReceiptChangeActivities(test.client, { now });
    expect(result).toMatchObject({ scanned: 1, eligible: 1, attempted: 0, complete: true });
    expect(test.createMany).not.toHaveBeenCalled();
    expect(test.notify).not.toHaveBeenCalled();
  });

  it("menjaga ID, pelaku, nomor lama/baru, dan waktu asli tanpa notifikasi", async () => {
    const row = audit("r1");
    const test = fixture([row]);
    await backfillReceiptChangeActivities(test.client, { now, apply: true });
    expect([...test.events.values()]).toEqual([expect.objectContaining({
      storeId: "store-a", transactionId: "tx-removed", eventKey: "receipt-change:r1", receiptChangeId: "r1",
      source: "receipt_change", kind: "receipt.changed", actorId: "owner-1", actorName: "Pemilik",
      invoiceNumber: "INV-NEW", previousValue: "INV-OLD", nextValue: "INV-NEW",
      receiptChangeSections: ["note", "document"], receiptTotalBefore: 40000, receiptTotalAfter: 40000,
      occurredAt: row.createdAt, activityDay: "2026-12-12", expiresAt: new Date("2027-02-11T18:14:23.123Z"),
    })]);
    expect(test.notify).not.toHaveBeenCalled();
  });

  it("aman dijalankan ulang tanpa menggandakan event", async () => {
    const test = fixture([audit("r1")]);
    await backfillReceiptChangeActivities(test.client, { now, apply: true });
    await backfillReceiptChangeActivities(test.client, { now, apply: true });
    expect(test.events.size).toBe(1);
    expect(test.createMany.mock.calls.every(([call]) => call.skipDuplicates)).toBe(true);
  });

  it("mengabaikan aktivitas kedaluwarsa tepat pada batas dua bulan WIB", async () => {
    const test = fixture([
      audit("expired", new Date("2026-10-12T17:00:00Z")),
      audit("retained", new Date("2026-10-12T17:00:00.001Z")),
      audit("future", new Date("2026-12-13T00:00:00Z")),
    ]);
    const result = await backfillReceiptChangeActivities(test.client, { now, apply: true });
    expect(result).toMatchObject({ scanned: 2, expired: 1, eligible: 1 });
    expect([...test.events.values()].map(event => event.receiptChangeId)).toEqual(["retained"]);
  });

  it.each([{}, { ...receiptSnapshot, total: null }, { ...receiptSnapshot, items: [null] }])("melewati snapshot tidak lengkap tanpa menebak nilai", async invalid => {
    const test = fixture([{ ...audit("r1"), before: invalid as any }]);
    const result = await backfillReceiptChangeActivities(test.client, { now, apply: true });
    expect(result).toMatchObject({ invalid: 1, eligible: 0, attempted: 0 });
    expect(test.events.size).toBe(0);
  });

  it("membatasi batch dan melanjutkan tepat setelah cursor toko yang sama", async () => {
    const test = fixture([audit("r1"), audit("r2"), audit("r3"), { ...audit("r4"), storeId: "store-b" }]);
    const first = await backfillReceiptChangeActivities(test.client, { now, apply: true, batchSize: 2, maxBatches: 1, storeId: "store-a" });
    expect(first).toMatchObject({ scanned: 2, attempted: 2, nextCursor: "r2", complete: false });
    const second = await backfillReceiptChangeActivities(test.client, { now, apply: true, batchSize: 2, maxBatches: 1, storeId: "store-a", afterId: first.nextCursor! });
    expect(second).toMatchObject({ scanned: 1, attempted: 1, complete: true, nextCursor: null });
    expect(test.events.size).toBe(3);
    expect(test.findMany.mock.calls.every(([call]) => call.take === 2)).toBe(true);
  });

  it("meneruskan kegagalan database agar job tidak melaporkan sukses", async () => {
    const test = fixture([audit("r1")]);
    test.createMany.mockRejectedValue(new Error("Database unavailable"));
    await expect(backfillReceiptChangeActivities(test.client, { now, apply: true })).rejects.toThrow("Database unavailable");
  });

  it.each([0, -1, 1001, 1.5])("menolak ukuran batch %s sebelum membaca", async batchSize => {
    const test = fixture([audit("r1")]);
    await expect(backfillReceiptChangeActivities(test.client, { now, batchSize })).rejects.toThrow();
    expect(test.findMany).not.toHaveBeenCalled();
  });
});
