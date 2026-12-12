import { randomUUID } from "node:crypto";
import { db, type Prisma } from "@pos/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listTransactionActivities } from "../../transaction-activity/server/read";
import { backfillReceiptChangeActivities } from "../server/backfill-activity";
import { captureReceiptSnapshot, recordReceiptChange } from "../server/receipt-change-audit";
import { receiptSnapshot } from "./receipt-change-fixture";

describe.runIf(process.env.RUN_TRANSACTION_ACTIVITY_POSTGRES === "1")("Perubahan nota dengan PostgreSQL", () => {
  const suffix = randomUUID();
  const store = `receipt-live-${suffix}`;
  const historyStore = `receipt-history-${suffix}`;
  const otherStore = `receipt-other-${suffix}`;
  const account = `receipt-owner-${suffix}`;
  const transaction = `receipt-invoice-${suffix}`;
  const stores = [store, historyStore, otherStore];
  const now = new Date("2026-12-12T03:00:00Z");

  beforeAll(async () => {
    if (!process.env.DATABASE_URL?.includes("receipt_preview_test")) {
      throw new Error("Tes hanya boleh memakai database receipt_preview_test yang terisolasi.");
    }
    await db.store.createMany({ data: stores.map(id => ({ id, name: "Toko contoh pengujian" })) });
    await db.user.create({ data: { id: account, name: "Pemilik contoh", username: account, role: "OWNER", storeId: store } });
    await db.transaction.create({ data: { id: transaction, storeId: store, invoiceNumber: `INV-${suffix}`, status: "COMPLETED", subtotal: 10000, total: 10000 } });
  }, 30_000);

  afterAll(async () => {
    if (!process.env.DATABASE_URL?.includes("receipt_preview_test")) return;
    await db.notification.deleteMany({ where: { storeId: { in: stores } } });
    await db.transactionReceiptChange.deleteMany({ where: { storeId: { in: stores } } });
    await db.transactionActivity.deleteMany({ where: { storeId: { in: stores } } });
    await db.transaction.deleteMany({ where: { id: transaction } });
    await db.user.deleteMany({ where: { id: account } });
    await db.store.deleteMany({ where: { id: { in: stores } } });
    await db.$disconnect();
  }, 30_000);

  it("membatalkan edit, audit, dan aktivitas sebagai satu transaksi", async () => {
    await expect(db.$transaction(async tx => {
      const before = await captureReceiptSnapshot(tx, store, transaction);
      await tx.transaction.update({ where: { id: transaction }, data: { note: "Perubahan dibatalkan", total: 12000 } });
      const audit = await recordReceiptChange(tx, { storeId: store, transactionId: transaction, actor: { id: account, role: "OWNER", name: "Pemilik contoh" }, before });
      expect(audit).not.toBeNull();
      expect(await tx.transactionActivity.count({ where: { storeId: store } })).toBe(1);
      throw new Error("batalkan pengujian");
    }, { timeout: 30_000 })).rejects.toThrow("batalkan pengujian");
    expect(await db.transactionReceiptChange.count({ where: { storeId: store } })).toBe(0);
    expect(await db.transactionActivity.count({ where: { storeId: store } })).toBe(0);
    expect(Number((await db.transaction.findUniqueOrThrow({ where: { id: transaction } })).total)).toBe(10000);
  }, 30_000);

  it("menghubungkan audit tepat dan memfilter kategori serta akses sebelum pagination", async () => {
    const audits = [];
    for (const [index, data] of [{ note: "Catatan contoh" }, { subtotal: 12000, total: 12000 }].entries()) {
      audits.push(await db.$transaction(async tx => {
        const before = await captureReceiptSnapshot(tx, store, transaction);
        await tx.transaction.update({ where: { id: transaction }, data });
        return recordReceiptChange(tx, { storeId: store, transactionId: transaction, actor: { id: account, role: index === 0 ? "OWNER" : "CASHIER", name: "Pengguna contoh" }, before });
      }, { timeout: 30_000 }));
    }
    const notes = await listTransactionActivities(store, { limit: 1, source: "receipt_change", section: "note" }, { allowReceiptChanges: true });
    expect(notes.data).toHaveLength(1);
    expect(notes.data[0]).toMatchObject({ receiptChangeId: audits[0]?.id, receiptChangeSections: ["note"], receiptTotalBefore: 10000, receiptTotalAfter: 10000, occurredAt: audits[0]?.createdAt.toISOString() });
    const pricing = await listTransactionActivities(store, { limit: 1, source: "receipt_change", section: "pricing" }, { allowReceiptChanges: true });
    expect(pricing.data).toHaveLength(1);
    expect(pricing.data[0]).toMatchObject({ receiptChangeId: audits[1]?.id, receiptTotalAfter: 12000 });
    expect((await listTransactionActivities(store, { limit: 25 })).data).toEqual([]);
    await expect(listTransactionActivities(store, { limit: 25, source: "receipt_change" })).rejects.toThrow("Owner");
    expect((await listTransactionActivities(otherStore, { limit: 25 }, { allowReceiptChanges: true })).data).toEqual([]);
    expect(await db.notification.count({ where: { storeId: store } })).toBe(0);
  }, 30_000);

  it("melakukan dry-run dan resume backfill tanpa duplikasi, perubahan waktu, atau notifikasi", async () => {
    const timestamp = new Date("2026-12-11T17:14:23.123Z");
    const before = { ...receiptSnapshot, invoiceNumber: `LAMA-${suffix}` } as unknown as Prisma.InputJsonValue;
    const after = { ...receiptSnapshot, invoiceNumber: `BARU-${suffix}`, note: "Catatan dari arsip" } as unknown as Prisma.InputJsonValue;
    const rows = [
      { id: `history-${suffix}-a`, createdAt: timestamp, storeId: historyStore },
      { id: `history-${suffix}-b`, createdAt: new Date("2026-10-12T03:00:00Z"), storeId: historyStore },
      { id: `history-${suffix}-c`, createdAt: timestamp, storeId: historyStore },
      { id: `history-${suffix}-d`, createdAt: timestamp, storeId: otherStore },
    ];
    await db.transactionReceiptChange.createMany({ data: rows.map(row => ({ ...row, transactionId: `removed-${suffix}`, invoiceNumber: `LAMA-${suffix}`, actorId: account, actorName: "Pengguna arsip contoh", before, after })) });
    const dry = await backfillReceiptChangeActivities(db, { now, storeId: historyStore });
    expect(dry).toMatchObject({ scanned: 3, eligible: 2, expired: 1, attempted: 0, complete: true });
    expect(await db.transactionActivity.count({ where: { storeId: historyStore } })).toBe(0);
    const first = await backfillReceiptChangeActivities(db, { now, storeId: historyStore, apply: true, batchSize: 1, maxBatches: 1 });
    expect(first).toMatchObject({ attempted: 1, complete: false, nextCursor: rows[0].id });
    const resumed = await backfillReceiptChangeActivities(db, { now, storeId: historyStore, apply: true, afterId: first.nextCursor! });
    expect(resumed).toMatchObject({ attempted: 1, expired: 1, complete: true });
    await backfillReceiptChangeActivities(db, { now, storeId: historyStore, apply: true });
    const events = await db.transactionActivity.findMany({ where: { storeId: historyStore } });
    expect(events).toHaveLength(2);
    expect(events.every(event => event.occurredAt.getTime() === timestamp.getTime() && event.activityDay === "2026-12-12")).toBe(true);
    for (const search of [`LAMA-${suffix}`, `BARU-${suffix}`]) {
      expect((await listTransactionActivities(historyStore, { limit: 25, search }, { now, allowReceiptChanges: true })).data).toHaveLength(2);
    }
    expect(await db.transactionActivity.count({ where: { storeId: otherStore } })).toBe(0);
    expect(await db.notification.count({ where: { storeId: { in: stores } } })).toBe(0);
  }, 30_000);
});
